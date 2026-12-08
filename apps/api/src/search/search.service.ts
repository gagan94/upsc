import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, isNull, sql, SQL } from 'drizzle-orm';
import { DB, Db } from '../db/db.module';
import { activities, lessons, modules, questions, subjects, syllabusNodes } from '../db/schema';
import { notebooks, recentSearches, userNotes } from '../db/schema/notes';

export type SearchType = 'notes' | 'lessons' | 'questions';

export interface SearchResult {
  type: 'note' | 'lesson' | 'question';
  id: string;
  title: string;
  context: string;
  /** Plain text with `<<` / `>>` around matched words (never HTML). */
  snippet: string;
  href: string;
  locked?: boolean;
  isSample?: boolean;
}

export interface SearchResponse {
  results: SearchResult[];
  counts: { notes: number; lessons: number; questions: number };
  nextOffset: number | null;
  suggestions: string[];
}

const ALL_TOP = 5;
const HEADLINE = 'StartSel=<<, StopSel=>>, MaxWords=25, MinWords=10, MaxFragments=1';
const RECENT_KEEP = 10;

@Injectable()
export class SearchService {
  constructor(@Inject(DB) private readonly db: Db) {}

  private tsq(q: string): SQL {
    return sql`websearch_to_tsquery('english', ${q})`;
  }

  private notesWhere(userId: string, q: string): SQL {
    return and(
      eq(userNotes.userId, userId),
      isNull(userNotes.deletedAt),
      sql`to_tsvector('english', ${userNotes.title} || ' ' || ${userNotes.bodyText}) @@ ${this.tsq(q)}`,
    ) as SQL;
  }
  private lessonsDoc = sql`to_tsvector('english', ${activities.title} || ' ' || ${lessons.summary})`;
  private lessonsWhere(q: string): SQL {
    return and(eq(activities.type, 'lesson'), eq(activities.status, 'published'), eq(subjects.status, 'published'), sql`${this.lessonsDoc} @@ ${this.tsq(q)}`) as SQL;
  }
  private questionsWhere(q: string): SQL {
    return and(eq(questions.status, 'published'), sql`to_tsvector('english', ${questions.stem}) @@ ${this.tsq(q)}`) as SQL;
  }

  private async notes(userId: string, q: string, limit: number, offset: number): Promise<SearchResult[]> {
    const rows = await this.db
      .select({
        id: userNotes.id,
        title: userNotes.title,
        notebook: notebooks.name,
        snippet: sql<string>`ts_headline('english', ${userNotes.bodyText}, ${this.tsq(q)}, ${HEADLINE})`,
      })
      .from(userNotes)
      .innerJoin(notebooks, eq(notebooks.id, userNotes.notebookId))
      .where(this.notesWhere(userId, q))
      .orderBy(
        desc(sql`ts_rank(to_tsvector('english', ${userNotes.title} || ' ' || ${userNotes.bodyText}), ${this.tsq(q)})`),
        desc(userNotes.updatedAt),
        asc(userNotes.id),
      )
      .limit(limit)
      .offset(offset);
    return rows.map((r) => ({ type: 'note', id: r.id, title: r.title, context: `Note · ${r.notebook}`, snippet: r.snippet, href: `/notes/${r.id}` }));
  }

  private async lessons(q: string, limit: number, offset: number): Promise<SearchResult[]> {
    const rows = await this.db
      .select({
        id: activities.id,
        title: activities.title,
        subject: subjects.title,
        entitlementKey: subjects.entitlementKey,
        sample: lessons.verificationStatus,
        snippet: sql<string>`ts_headline('english', ${lessons.summary}, ${this.tsq(q)}, ${HEADLINE})`,
      })
      .from(activities)
      .innerJoin(lessons, eq(lessons.activityId, activities.id))
      .innerJoin(modules, eq(modules.id, activities.moduleId))
      .innerJoin(subjects, eq(subjects.id, modules.subjectId))
      .where(this.lessonsWhere(q))
      .orderBy(desc(sql`ts_rank(${this.lessonsDoc}, ${this.tsq(q)})`), asc(activities.id))
      .limit(limit)
      .offset(offset);
    return rows.map((r) => ({
      type: 'lesson',
      id: r.id,
      title: r.title,
      context: `Lesson · ${r.subject}`,
      snippet: r.snippet,
      href: '/learn',
      // Conservative: a subject tied to an entitlement key is shown with a lock chip.
      locked: r.entitlementKey != null,
      isSample: r.sample === 'platform_sample',
    }));
  }

  private async questions(q: string, limit: number, offset: number): Promise<SearchResult[]> {
    // Only the stem and labels are selected: answer, options and explanations never leave the database here.
    const rows = await this.db
      .select({
        id: questions.id,
        verification: questions.verificationStatus,
        gsPaper: questions.gsPaper,
        snippet: sql<string>`ts_headline('english', ${questions.stem}, ${this.tsq(q)}, ${HEADLINE})`,
        stem: questions.stem,
      })
      .from(questions)
      .where(this.questionsWhere(q))
      .orderBy(desc(sql`ts_rank(to_tsvector('english', ${questions.stem}), ${this.tsq(q)})`), asc(questions.id))
      .limit(limit)
      .offset(offset);
    return rows.map((r) => {
      const sample = r.verification === 'platform_sample';
      return {
        type: 'question',
        id: r.id,
        title: r.stem.length > 120 ? `${r.stem.slice(0, 117)}…` : r.stem,
        context: sample ? 'Question · Sample question' : `Question · ${r.gsPaper}`,
        snippet: r.snippet,
        href: '/prelims',
        isSample: sample,
      } as SearchResult;
    });
  }

  private async count(table: SearchType, userId: string, q: string): Promise<number> {
    const n = (rows: { c: number }[]) => Number(rows[0]?.c ?? 0);
    if (table === 'notes') return n(await this.db.select({ c: sql<number>`count(*)` }).from(userNotes).where(this.notesWhere(userId, q)));
    if (table === 'lessons') {
      return n(
        await this.db
          .select({ c: sql<number>`count(*)` })
          .from(activities)
          .innerJoin(lessons, eq(lessons.activityId, activities.id))
          .innerJoin(modules, eq(modules.id, activities.moduleId))
          .innerJoin(subjects, eq(subjects.id, modules.subjectId))
          .where(this.lessonsWhere(q)),
      );
    }
    return n(await this.db.select({ c: sql<number>`count(*)` }).from(questions).where(this.questionsWhere(q)));
  }

  async search(userId: string, q: string, type: 'all' | SearchType, limit: number, offset: number): Promise<SearchResponse> {
    const counts = {
      notes: await this.count('notes', userId, q),
      lessons: await this.count('lessons', userId, q),
      questions: await this.count('questions', userId, q),
    };
    let results: SearchResult[] = [];
    let nextOffset: number | null = null;
    if (type === 'all') {
      results = [
        ...(await this.notes(userId, q, ALL_TOP, 0)),
        ...(await this.lessons(q, ALL_TOP, 0)),
        ...(await this.questions(q, ALL_TOP, 0)),
      ];
    } else {
      const total = counts[type];
      results =
        type === 'notes' ? await this.notes(userId, q, limit, offset) : type === 'lessons' ? await this.lessons(q, limit, offset) : await this.questions(q, limit, offset);
      nextOffset = offset + limit < total ? offset + limit : null;
    }
    const total = counts.notes + counts.lessons + counts.questions;
    if (total > 0 && offset === 0) await this.remember(userId, q);
    return { results, counts, nextOffset, suggestions: total === 0 ? await this.suggestions(userId) : [] };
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
