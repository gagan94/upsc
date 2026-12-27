import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, sql, SQL } from 'drizzle-orm';
import { DB, Db } from '../db/db.module';
import { questions, syllabusNodes } from '../db/schema';
import { recentSearches } from '../db/schema/notes';
import { parseWordQuery, unitHeadline, unitMatches, unitRank, type WordQuery } from '../notes/word-query';

export type SearchType = 'notes' | 'lessons' | 'questions';

export interface Ref {
  id: string;
  title: string;
}
/** Where a piece of text comes from: subject → topic → lesson section, and where it sits in the user's notes. */
export interface Breadcrumb {
  subject: Ref | null;
  topic: Ref | null;
  lesson: { id: string; title: string; sectionHeading: string | null; sectionIndex: number | null } | null;
  note: Ref | null;
  section: Ref | null;
}
export interface SearchHit {
  id: string;
  kind: 'note_title' | 'section_title' | 'section_text' | 'excerpt' | 'lesson_text';
  /** Plain text with `<<` / `>>` around matched words (never HTML). */
  snippet: string;
  href: string;
  breadcrumb: Breadcrumb;
}
export interface SearchResult {
  type: 'note' | 'lesson' | 'question';
  id: string;
  title: string;
  context: string;
  /** Snippet of the best hit. */
  snippet: string;
  href: string;
  locked?: boolean;
  isSample?: boolean;
  /** Up to 3 best pieces of this note or lesson, best first. */
  hits?: SearchHit[];
  breadcrumb?: Breadcrumb;
}
export interface SubjectCount {
  id: string;
  title: string;
  notes: number;
  lessons: number;
  count: number;
}
export interface SearchFilters {
  /** Syllabus node id of a subject. */
  subject?: string;
  /** Syllabus node id of a topic. */
  topic?: string;
}
export interface SearchResponse {
  results: SearchResult[];
  counts: { notes: number; lessons: number; questions: number };
  subjects: SubjectCount[];
  nextOffset: number | null;
  suggestions: string[];
}

const ALL_TOP = 5;
const HITS_PER_ITEM = 3;
const RECENT_KEEP = 10;

type Row = Record<string, unknown>;
const rowsOf = (r: unknown): Row[] => (r as { rows: Row[] }).rows;
const str = (v: unknown): string | null => (v == null ? null : String(v));
const ref = (id: unknown, title: unknown): Ref | null => (id == null ? null : { id: String(id), title: String(title ?? '') });

@Injectable()
export class SearchService {
  constructor(@Inject(DB) private readonly db: Db) {}

  // ---- notes -------------------------------------------------------------------------------------------------

  /** Pieces of the user's live notes that match, with the optional subject/topic filter. */
  private noteHits(userId: string, wq: WordQuery, f: SearchFilters, withFilters = true): SQL {
    const filters: SQL[] = [];
    if (withFilters && f.subject) filters.push(sql`and u.subject_node_id = ${f.subject}`);
    if (withFilters && f.topic) filters.push(sql`and u.topic_node_id = ${f.topic}`);
    return sql`
      from notes.search_units u
      join notes.notes n on n.id = u.note_id and n.deleted_at is null
      where u.user_id = ${userId} and ${unitMatches(sql`u.text`, wq)} ${sql.join(filters, sql` `)}`;
  }

  private async notes(userId: string, wq: WordQuery, f: SearchFilters, limit: number, offset: number): Promise<SearchResult[]> {
    const ids = rowsOf(
      await this.db.execute(sql`
        select u.note_id as id, max(${unitRank(sql`u.text`, wq)}) as rank, n.updated_at
        ${this.noteHits(userId, wq, f)}
        group by u.note_id, n.updated_at
        order by rank desc, n.updated_at desc, u.note_id
        limit ${limit} offset ${offset}`),
    ).map((r) => String(r.id));
    if (!ids.length) return [];
    const rows = rowsOf(
      await this.db.execute(sql`
        select * from (
          select u.id as unit_id, u.note_id, u.unit_kind, u.section_id, u.lesson_activity_id, u.lesson_section_heading, u.lesson_section_index,
                 n.title as note_title, nb.name as notebook, sec.title as section_title,
                 u.subject_node_id, sn.title as subject_title, u.topic_node_id, tn.title as topic_title, src.lesson_title,
                 ${unitHeadline(sql`u.text`, wq)} as snippet,
                 row_number() over (partition by u.note_id order by ${unitRank(sql`u.text`, wq)} desc, u.position, u.id) as rn,
                 ${unitRank(sql`u.text`, wq)} as rank
          from notes.search_units u
          join notes.notes n on n.id = u.note_id and n.deleted_at is null
          join notes.notebooks nb on nb.id = n.notebook_id
          left join notes.note_sections sec on sec.id = u.section_id
          left join notes.note_sources src on src.id = u.source_id
          left join catalog.syllabus_nodes sn on sn.id = u.subject_node_id
          left join catalog.syllabus_nodes tn on tn.id = u.topic_node_id
          where u.user_id = ${userId} and u.note_id in (${sql.join(
            ids.map((i) => sql`${i}::uuid`),
            sql`, `,
          )}) and ${unitMatches(sql`u.text`, wq)}
            ${f.subject ? sql`and u.subject_node_id = ${f.subject}` : sql``} ${f.topic ? sql`and u.topic_node_id = ${f.topic}` : sql``}
        ) h where rn <= ${HITS_PER_ITEM} order by rn`),
    );
    return ids.map((noteId) => {
      const mine = rows.filter((r) => r.note_id === noteId).sort((a, b) => Number(a.rn) - Number(b.rn));
      const hits: SearchHit[] = mine.map((r) => {
        const kind = r.unit_kind as SearchHit['kind'];
        return {
          id: String(r.unit_id),
          kind,
          snippet: String(r.snippet),
          href: kind === 'note_title' ? `/notes/${noteId}` : `/notes/${noteId}?section=${r.section_id}&unit=${r.unit_id}`,
          breadcrumb: {
            subject: ref(r.subject_node_id, r.subject_title),
            topic: ref(r.topic_node_id, r.topic_title),
            lesson:
              r.lesson_activity_id == null
                ? null
                : {
                    id: String(r.lesson_activity_id),
                    title: String(r.lesson_title ?? ''),
                    sectionHeading: str(r.lesson_section_heading),
                    sectionIndex: r.lesson_section_index == null ? null : Number(r.lesson_section_index),
                  },
            note: { id: noteId, title: String(r.note_title) },
            section: r.section_id == null ? null : { id: String(r.section_id), title: String(r.section_title ?? '') },
          },
        };
      });
      const best = hits[0];
      const first = mine[0];
      return {
        type: 'note',
        id: noteId,
        title: String(first.note_title),
        context: `Note · ${first.notebook}`,
        snippet: best.snippet,
        href: best.href,
        hits,
        breadcrumb: best.breadcrumb,
      };
    });
  }

  private async countNotes(userId: string, wq: WordQuery, f: SearchFilters): Promise<number> {
    const [r] = rowsOf(await this.db.execute(sql`select count(distinct u.note_id) as c ${this.noteHits(userId, wq, f)}`));
    return Number(r?.c ?? 0);
  }

  // ---- lessons -----------------------------------------------------------------------------------------------

  /**
   * Pieces of published lessons that match. A subject tied to an entitlement key is shown locked, so only its summary and
   * section headings can match: the body text of a locked lesson never appears in results.
   */
  private lessonHits(wq: WordQuery, f: SearchFilters, withFilters = true): SQL {
    const filters: SQL[] = [];
    if (withFilters && f.subject) filters.push(sql`and s.syllabus_node_id = ${f.subject}`);
    if (withFilters && f.topic) filters.push(sql`and a.syllabus_node_id = ${f.topic}`);
    return sql`
      from catalog.lesson_search_units lu
      join catalog.activities a on a.id = lu.activity_id and a.type = 'lesson' and a.status = 'published'
      join catalog.modules m on m.id = a.module_id
      join catalog.subjects s on s.id = m.subject_id and s.status = 'published'
      where ${unitMatches(sql`lu.text`, wq)}
        and (s.entitlement_key is null or lu.section_index is null or lu.text = lu.section_heading)
        ${sql.join(filters, sql` `)}`;
  }

  private async lessons(wq: WordQuery, f: SearchFilters, limit: number, offset: number): Promise<SearchResult[]> {
    const ids = rowsOf(
      await this.db.execute(sql`
        select lu.activity_id as id, max(${unitRank(sql`lu.text`, wq)}) as rank
        ${this.lessonHits(wq, f)}
        group by lu.activity_id
        order by rank desc, lu.activity_id
        limit ${limit} offset ${offset}`),
    ).map((r) => String(r.id));
    if (!ids.length) return [];
    const rows = rowsOf(
      await this.db.execute(sql`
        select * from (
          select lu.id as unit_id, lu.activity_id, lu.section_index, lu.section_heading, a.title as lesson_title,
                 s.title as subject_title, s.syllabus_node_id as subject_node_id, s.entitlement_key, l.verification_status,
                 a.syllabus_node_id as topic_node_id, tn.title as topic_title,
                 ${unitHeadline(sql`lu.text`, wq)} as snippet,
                 row_number() over (partition by lu.activity_id order by ${unitRank(sql`lu.text`, wq)} desc, lu.position) as rn
          from catalog.lesson_search_units lu
          join catalog.activities a on a.id = lu.activity_id and a.type = 'lesson' and a.status = 'published'
          join catalog.lessons l on l.activity_id = a.id
          join catalog.modules m on m.id = a.module_id
          join catalog.subjects s on s.id = m.subject_id and s.status = 'published'
          left join catalog.syllabus_nodes tn on tn.id = a.syllabus_node_id
          where ${unitMatches(sql`lu.text`, wq)}
            and (s.entitlement_key is null or lu.section_index is null or lu.text = lu.section_heading)
            and lu.activity_id in (${sql.join(
              ids.map((i) => sql`${i}::uuid`),
              sql`, `,
            )})
        ) h where rn <= ${HITS_PER_ITEM} order by rn`),
    );
    return ids.map((id) => {
      const mine = rows.filter((r) => r.activity_id === id).sort((a, b) => Number(a.rn) - Number(b.rn));
      const first = mine[0];
      const hits: SearchHit[] = mine.map((r) => ({
        id: String(r.unit_id),
        kind: 'lesson_text',
        snippet: String(r.snippet),
        href: `/learn/lessons/${id}${r.section_index == null ? '' : `?section=${Number(r.section_index)}`}`,
        breadcrumb: {
          subject: ref(r.subject_node_id, r.subject_title),
          topic: ref(r.topic_node_id, r.topic_title),
          lesson: {
            id,
            title: String(r.lesson_title),
            sectionHeading: str(r.section_heading),
            sectionIndex: r.section_index == null ? null : Number(r.section_index),
          },
          note: null,
          section: null,
        },
      }));
      return {
        type: 'lesson',
        id,
        title: String(first.lesson_title),
        context: `Lesson · ${first.subject_title}`,
        snippet: hits[0].snippet,
        href: `/learn/lessons/${id}`,
        // Conservative: a subject tied to an entitlement key is shown with a lock chip.
        locked: first.entitlement_key != null,
        isSample: first.verification_status === 'platform_sample',
        hits,
        breadcrumb: hits[0].breadcrumb,
      } as SearchResult;
    });
  }

  private async countLessons(wq: WordQuery, f: SearchFilters): Promise<number> {
    const [r] = rowsOf(await this.db.execute(sql`select count(distinct lu.activity_id) as c ${this.lessonHits(wq, f)}`));
    return Number(r?.c ?? 0);
  }

  // ---- questions ---------------------------------------------------------------------------------------------

  private questionsWhere(wq: WordQuery): SQL {
    return and(eq(questions.status, 'published'), unitMatches(sql`${questions.stem}`, wq)) as SQL;
  }

  private async questions(wq: WordQuery, limit: number, offset: number): Promise<SearchResult[]> {
    // Only the stem and labels are selected: answer, options and explanations never leave the database here.
    const rows = await this.db
      .select({
        id: questions.id,
        verification: questions.verificationStatus,
        gsPaper: questions.gsPaper,
        snippet: unitHeadline(sql`${questions.stem}`, wq),
        stem: questions.stem,
      })
      .from(questions)
      .where(this.questionsWhere(wq))
      .orderBy(desc(unitRank(sql`${questions.stem}`, wq)), asc(questions.id))
      .limit(limit)
      .offset(offset);
    return rows.map((r) => {
      const sample = r.verification === 'platform_sample';
      return {
        type: 'question',
        id: r.id,
        title: r.stem.length > 120 ? `${r.stem.slice(0, 117)}…` : r.stem,
        context: sample ? 'Question · Sample question' : `Question · ${r.gsPaper}`,
        snippet: r.snippet as string,
        href: '/prelims',
        isSample: sample,
      } as SearchResult;
    });
  }

  private async countQuestions(wq: WordQuery): Promise<number> {
    const [r] = await this.db
      .select({ c: sql<number>`count(*)` })
      .from(questions)
      .where(this.questionsWhere(wq));
    return Number(r?.c ?? 0);
  }

  // ---- all ---------------------------------------------------------------------------------------------------

  /** How many notes and lessons match in each subject. Ignores the subject/topic filter so every chip stays visible. */
  private async subjectCounts(userId: string, wq: WordQuery): Promise<SubjectCount[]> {
    const noteRows = rowsOf(
      await this.db.execute(sql`
        select u.subject_node_id as id, sn.title, count(distinct u.note_id) as c
        from notes.search_units u
        join notes.notes n on n.id = u.note_id and n.deleted_at is null
        join catalog.syllabus_nodes sn on sn.id = u.subject_node_id
        where u.user_id = ${userId} and ${unitMatches(sql`u.text`, wq)}
        group by u.subject_node_id, sn.title`),
    );
    const lessonRows = rowsOf(
      await this.db.execute(sql`
        select s.syllabus_node_id as id, s.title, count(distinct lu.activity_id) as c
        ${this.lessonHits(wq, {}, false)} and s.syllabus_node_id is not null
        group by s.syllabus_node_id, s.title`),
    );
    const by = new Map<string, SubjectCount>();
    const at = (id: string, title: string): SubjectCount => {
      let x = by.get(id);
      if (!x) by.set(id, (x = { id, title, notes: 0, lessons: 0, count: 0 }));
      return x;
    };
    for (const r of noteRows) at(String(r.id), String(r.title)).notes = Number(r.c);
    for (const r of lessonRows) at(String(r.id), String(r.title)).lessons = Number(r.c);
    for (const x of by.values()) x.count = x.notes + x.lessons;
    return [...by.values()].sort((a, b) => b.count - a.count || a.title.localeCompare(b.title));
  }

  async search(userId: string, q: string, type: 'all' | SearchType, limit: number, offset: number, filters: SearchFilters = {}): Promise<SearchResponse> {
    const wq = parseWordQuery(q);
    if (!wq)
      return { results: [], counts: { notes: 0, lessons: 0, questions: 0 }, subjects: [], nextOffset: null, suggestions: await this.suggestions(userId) };
    // Questions have no subject or topic of their own, so a subject/topic filter leaves them out.
    const filtered = !!(filters.subject || filters.topic);
    const counts = {
      notes: await this.countNotes(userId, wq, filters),
      lessons: await this.countLessons(wq, filters),
      questions: filtered ? 0 : await this.countQuestions(wq),
    };
    let results: SearchResult[] = [];
    let nextOffset: number | null = null;
    if (type === 'all') {
      results = [
        ...(await this.notes(userId, wq, filters, ALL_TOP, 0)),
        ...(await this.lessons(wq, filters, ALL_TOP, 0)),
        ...(filtered ? [] : await this.questions(wq, ALL_TOP, 0)),
      ];
    } else {
      const total = counts[type];
      results =
        type === 'notes'
          ? await this.notes(userId, wq, filters, limit, offset)
          : type === 'lessons'
            ? await this.lessons(wq, filters, limit, offset)
            : filtered
              ? []
              : await this.questions(wq, limit, offset);
      nextOffset = offset + limit < total ? offset + limit : null;
    }
    const total = counts.notes + counts.lessons + counts.questions;
    if (total > 0 && offset === 0 && !filtered) await this.remember(userId, q);
    return {
      results,
      counts,
      subjects: total > 0 || offset === 0 ? await this.subjectCounts(userId, wq) : [],
      nextOffset,
      suggestions: total === 0 ? await this.suggestions(userId) : [],
    };
  }

  private async remember(userId: string, q: string): Promise<void> {
    const key = q.toLowerCase();
    await this.db
      .insert(recentSearches)
      .values({ userId, q: key })
      .onConflictDoUpdate({ target: [recentSearches.userId, recentSearches.q], set: { createdAt: new Date() } });
    await this.db.execute(sql`
      delete from notes.recent_searches
      where user_id = ${userId}
        and q not in (select q from notes.recent_searches where user_id = ${userId} order by created_at desc limit ${RECENT_KEEP})`);
  }

  async recent(userId: string): Promise<string[]> {
    const rows = await this.db
      .select({ q: recentSearches.q })
      .from(recentSearches)
      .where(eq(recentSearches.userId, userId))
      .orderBy(desc(recentSearches.createdAt))
      .limit(RECENT_KEEP);
    return rows.map((r) => r.q);
  }

  async clearRecent(userId: string): Promise<void> {
    await this.db.delete(recentSearches).where(eq(recentSearches.userId, userId));
  }

  /** Up to 3 ideas for an empty result: the user's latest searches, then Prelims subject titles. */
  private async suggestions(userId: string): Promise<string[]> {
    const out = (await this.recent(userId)).slice(0, 3);
    if (out.length < 3) {
      const titles = await this.db
        .select({ title: syllabusNodes.title })
        .from(syllabusNodes)
        .where(and(eq(syllabusNodes.level, 3), eq(syllabusNodes.examStage, 'prelims')))
        .orderBy(asc(syllabusNodes.order));
      for (const t of titles) {
        if (out.length >= 3) break;
        if (!out.includes(t.title)) out.push(t.title);
      }
    }
    return out;
  }
}
