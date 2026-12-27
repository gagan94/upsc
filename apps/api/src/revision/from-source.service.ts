import { Inject, Injectable } from '@nestjs/common';
import { and, eq, isNull } from 'drizzle-orm';
import { subjectsOfNodes } from '../catalog/syllabus';
import { EntitlementsService } from '../billing/entitlements.service';
import type { FeatureKey } from '../billing/feature-keys';
import { AppError } from '../common/errors';
import { DB, Db } from '../db/db.module';
import { mistakeEntries, questions, syllabusNodes, userNotes, noteSections, noteSources } from '../db/schema';
import { cards, type CardSourceRef, type CardSourceSnapshot, CARD_SOURCE_TYPES } from '../db/schema/revision';
import { blockAt, loadLessonForSource, sectionOfBlock } from '../notes/lesson-source';
import { CardsService, MAX_CARDS, MAX_SIDE, type CardView } from './cards.service';
import { questionCardText } from './question-card';
import { draftsFromText, sha256, type DraftCard } from './suggester';

export interface SourceInput {
  type: (typeof CARD_SOURCE_TYPES)[number];
  id: string;
  /** Lesson block index, for `lesson` sources. */
  blockId?: string;
}
export interface Loaded {
  sourceType: (typeof CARD_SOURCE_TYPES)[number];
  sourceRef: CardSourceRef;
  snapshot: CardSourceSnapshot;
  subjectNodeId: string | null;
  topicNodeId: string | null;
  drafts: DraftCard[];
}
export interface DraftView extends DraftCard {
  /** A live card already made from this exact passage, if any. */
  existingCardId: string | null;
}

const line = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join(' · ');
const trail = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join(' › ');
const generated = /^Section \d+$/;

@Injectable()
export class FromSourceService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly cardsService: CardsService,
    private readonly entitlements: EntitlementsService,
  ) {}

  /** Reads the source (404 when it is missing or not the caller's) and applies the rules that propose cards from it. */
  async load(userId: string, input: SourceInput): Promise<Loaded> {
    const missing = () => new AppError(404, 'not_found', 'Source not found');
    switch (input.type) {
      case 'note_source': {
        const [r] = await this.db
          .select({ s: noteSources })
          .from(noteSources)
          .innerJoin(userNotes, eq(userNotes.id, noteSources.noteId))
          .where(and(eq(noteSources.id, input.id), eq(noteSources.userId, userId), isNull(userNotes.deletedAt)));
        if (!r) throw missing();
        const s = r.s;
        const recall = s.lessonSectionHeading ?? s.topicTitle ?? s.lessonTitle;
        return {
          sourceType: 'note_source',
          sourceRef: { id: s.id, parentId: s.noteId, anchor: s.anchor as unknown as Record<string, unknown> },
          snapshot: { text: s.quote, label: trail(s.subjectTitle, s.topicTitle) + (s.lessonTitle ? ` · ${s.lessonTitle}` : ''), textHash: s.quoteHash },
          subjectNodeId: s.subjectNodeId,
          topicNodeId: s.topicNodeId,
          drafts: draftsFromText({ text: s.quote, keyBase: `note_source:${s.id}`, prompt: `What do you remember about “${recall}”?` }),
        };
      }
      case 'note_section': {
        const [r] = await this.db
          .select({ sec: noteSections, note: userNotes })
          .from(noteSections)
          .innerJoin(userNotes, eq(userNotes.id, noteSections.noteId))
          .where(and(eq(noteSections.id, input.id), eq(userNotes.userId, userId), isNull(userNotes.deletedAt), isNull(noteSections.deletedAt)));
        if (!r) throw missing();
        const text = r.sec.bodyText.trim();
        if (!text) throw new AppError(422, 'empty_source', 'This section has no text yet');
        const topic = r.sec.syllabusNodeId ?? r.note.syllabusNodeId;
        const subject = topic ? (await subjectsOfNodes(this.db, [topic])).get(topic) : null;
        const title = generated.test(r.sec.title) ? r.note.title : r.sec.title;
        return {
          sourceType: 'note_section',
          sourceRef: { id: r.sec.id, parentId: r.note.id },
          snapshot: { text, label: trail(r.note.title, r.sec.title), textHash: sha256(text) },
          subjectNodeId: subject?.syllabusNodeId ?? null,
          topicNodeId: topic ?? null,
          drafts: draftsFromText({ text, keyBase: `note_section:${r.sec.id}`, prompt: `Recall: ${title}` }),
        };
      }
      case 'lesson': {
        if (!input.blockId || !/^\d{1,5}$/.test(input.blockId)) throw new AppError(400, 'validation_failed', 'blockId: choose a paragraph of the lesson');
        const lesson = await loadLessonForSource(this.db, input.id);
        if (!lesson) throw missing();
        if (lesson.subject.entitlementKey) {
          const ok = await this.entitlements.check(userId, lesson.subject.entitlementKey as FeatureKey, 0);
          if (!ok.allowed) throw new AppError(402, 'entitlement_required', 'This lesson is not part of your plan');
        }
        const block = blockAt(lesson, input.blockId);
        if (!block || !block.text.trim()) throw missing();
        const sec = sectionOfBlock(lesson, block.index);
        return {
          sourceType: 'lesson',
          sourceRef: { id: lesson.id, parentId: lesson.id, anchor: { blockId: input.blockId } },
          snapshot: { text: block.text, label: line(trail(lesson.subject.title, lesson.topic?.title), lesson.title), textHash: sha256(block.text) },
          subjectNodeId: lesson.subject.syllabusNodeId,
          topicNodeId: lesson.topic?.id ?? null,
          drafts: draftsFromText({
            text: block.text,
            keyBase: `lesson:${lesson.id}:${block.index}`,
            prompt: `Recall: ${sec?.heading ?? lesson.topic?.title ?? lesson.title}`,
          }),
        };
      }
      case 'question':
      case 'mistake': {
        const [q] = await this.db
          .select()
          .from(questions)
          .where(and(eq(questions.id, input.id), eq(questions.status, 'published')));
        if (!q) throw missing();
        if (input.type === 'mistake') {
          const [m] = await this.db
            .select()
            .from(mistakeEntries)
            .where(and(eq(mistakeEntries.userId, userId), eq(mistakeEntries.questionId, input.id)));
          if (!m) throw missing();
        }
        const text = questionCardText(q);
        const [n] = await this.db.select({ title: syllabusNodes.title }).from(syllabusNodes).where(eq(syllabusNodes.id, q.subjectNodeId));
        return {
          sourceType: input.type,
          sourceRef: { id: q.id, parentId: q.id },
          snapshot: { text: q.stem, label: line(n?.title, q.topic, q.pyqYear ? `PYQ ${q.pyqYear}` : null), textHash: sha256(q.stem) },
          subjectNodeId: q.subjectNodeId,
          topicNodeId: null,
          drafts: [{ key: `${input.type}:${q.id}`, type: input.type === 'mistake' ? 'mistake' : 'qa', ...text }],
        };
      }
    }
  }

  private async existing(ex: Db, userId: string, keys: string[]): Promise<Map<string, string>> {
    if (!keys.length) return new Map();
    const rows = await ex
      .select({ id: cards.id, key: cards.sourceKey })
      .from(cards)
      .where(and(eq(cards.userId, userId), isNull(cards.deletedAt)));
    const want = new Set(keys);
    return new Map(rows.filter((r) => r.key && want.has(r.key)).map((r) => [r.key!, r.id]));
  }

  /** Proposed cards for a source. Nothing is saved: the student confirms (and may edit) the ones they want. */
  async drafts(userId: string, input: SourceInput): Promise<{ source: { type: Loaded['sourceType']; label: string; text: string }; drafts: DraftView[] }> {
    const l = await this.load(userId, input);
    const have = await this.existing(
      this.db,
      userId,
      l.drafts.map((d) => d.key),
    );
    return {
      source: { type: l.sourceType, label: l.snapshot.label, text: l.snapshot.text },
      drafts: l.drafts.map((d) => ({ ...d, existingCardId: have.get(d.key) ?? null })),
    };
  }

  /**
   * Saves the chosen drafts as cards. Only drafts the source really produces can be confirmed (so a card always points at a real
   * passage the student owns); the wording may be edited. A passage that already has a card is not duplicated.
   */
  async confirm(
    userId: string,
    tz: string,
    input: { source: SourceInput; drafts: { key: string; front?: string; back?: string; tags?: string[] }[]; startDate?: string },
  ): Promise<{ created: CardView[]; existing: CardView[] }> {
    const l = await this.load(userId, input.source);
    const byKey = new Map(l.drafts.map((d) => [d.key, d]));
    for (const d of input.drafts) if (!byKey.has(d.key)) throw new AppError(400, 'invalid_draft', 'That card does not come from this source');
    const created: string[] = [];
    const existing: string[] = [];
    await this.db.transaction(async (tx) => {
      const t = tx as unknown as Db;
      if ((await this.cardsService.count(t, userId)) + input.drafts.length > MAX_CARDS)
        throw new AppError(409, 'limit_reached', `You can keep at most ${MAX_CARDS} cards`);
      const have = await this.existing(
        t,
        userId,
        input.drafts.map((d) => d.key),
      );
      for (const d of input.drafts) {
        const mine = have.get(d.key);
        if (mine) {
          existing.push(mine);
          continue;
        }
        const base = byKey.get(d.key)!;
        const front = (d.front ?? base.front).trim();
        const back = (d.back ?? base.back).trim();
        if (!front || !back || front.length > MAX_SIDE || back.length > MAX_SIDE)
          throw new AppError(400, 'validation_failed', `Each side needs 1 to ${MAX_SIDE} characters`);
        created.push(
          await this.cardsService.insert(t, userId, tz, {
            type: base.type,
            front,
            back,
            tags: d.tags ?? [],
            subjectNodeId: l.subjectNodeId,
            topicNodeId: l.topicNodeId,
            startDate: input.startDate,
            sourceType: l.sourceType,
            sourceRef: l.sourceRef,
            sourceKey: base.key,
            sourceSnapshot: l.snapshot,
            createdBy: front === base.front && back === base.back ? 'rule' : 'user',
          }),
        );
      }
    });
    const view = async (ids: string[]) => {
      const out: CardView[] = [];
      for (const id of ids) out.push(await this.cardsService.get(userId, id));
      return out;
    };
    return { created: await view(created), existing: await view(existing) };
  }

  private sourceInput(c: typeof cards.$inferSelect): SourceInput | null {
    if (!c.sourceType || !c.sourceRef) return null;
    const blockId = c.sourceType === 'lesson' ? String((c.sourceRef.anchor as { blockId?: string } | undefined)?.blockId ?? '') : undefined;
    return { type: c.sourceType, id: c.sourceRef.id, ...(blockId ? { blockId } : {}) };
  }

  private openUrl(c: typeof cards.$inferSelect): string | null {
    const r = c.sourceRef;
    if (!c.sourceType || !r) return null;
    switch (c.sourceType) {
      case 'note_source':
        return r.parentId ? `/notes/${r.parentId}?source=${r.id}` : null;
      case 'note_section':
        return r.parentId ? `/notes/${r.parentId}?section=${r.id}` : null;
      case 'lesson':
        return `/learn/lessons/${r.id}?block=${(r.anchor as { blockId?: string } | undefined)?.blockId ?? 0}`;
      case 'mistake':
        return '/prelims?tab=mistakes';
      default:
        return null;
    }
  }

  private async ownCard(userId: string, cardId: string) {
    const [c] = await this.db
      .select()
      .from(cards)
      .where(and(eq(cards.id, cardId), eq(cards.userId, userId), isNull(cards.deletedAt)));
    if (!c) throw new AppError(404, 'not_found', 'Card not found');
    return c;
  }

  /**
   * Whether the passage a card came from is still there and still says the same. `changed` and `unavailable` are shown to the
   * student, who decides; the card keeps its own words either way.
   */
  async status(
    userId: string,
    cardId: string,
  ): Promise<{ status: 'none' | 'ok' | 'changed' | 'unavailable'; openUrl: string | null; current: { text: string; label: string } | null }> {
    const c = await this.ownCard(userId, cardId);
    const input = this.sourceInput(c);
    if (!input || !c.sourceSnapshot) return { status: 'none', openUrl: null, current: null };
    try {
      const l = await this.load(userId, input);
      const same = l.snapshot.textHash === c.sourceSnapshot.textHash;
      return { status: same ? 'ok' : 'changed', openUrl: this.openUrl(c), current: same ? null : { text: l.snapshot.text, label: l.snapshot.label } };
    } catch (e) {
      if (e instanceof AppError && (e.getStatus() === 404 || e.getStatus() === 402 || e.getStatus() === 422))
        return { status: 'unavailable', openUrl: null, current: null };
      throw e;
    }
  }

  /** `update` copies the current passage into the card (and, for a card nobody edited, its words); `keep` just accepts the card as it is. */
  async refresh(userId: string, cardId: string, mode: 'update' | 'keep'): Promise<void> {
    const c = await this.ownCard(userId, cardId);
    const input = this.sourceInput(c);
    if (!input) throw new AppError(409, 'no_source', 'This card has no source');
    const l = await this.load(userId, input).catch(() => {
      throw new AppError(409, 'source_unavailable', 'The source is not available anymore');
    });
    const draft = c.sourceKey && c.createdBy === 'rule' ? l.drafts.find((d) => d.key === c.sourceKey) : undefined;
    const snapshot = mode === 'update' ? l.snapshot : { ...c.sourceSnapshot!, textHash: l.snapshot.textHash };
    await this.db
      .update(cards)
      .set({ sourceSnapshot: snapshot, ...(mode === 'update' && draft ? { front: draft.front, back: draft.back } : {}), updatedAt: new Date() })
      .where(eq(cards.id, c.id));
  }
}
