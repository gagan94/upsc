import { readFileSync } from 'fs';
import { join } from 'path';
import { asc, eq, sql } from 'drizzle-orm';
import { createTestDb } from '../../test/db';
import { subjectOfNode } from '../catalog/syllabus';
import type { Db } from '../db/db.module';
import { newId } from '../db/ids';
import { notebooks, noteSections, noteSources, searchUnits, syllabusNodes, userNotes, users } from '../db/schema';
import { seedCatalog } from '../seed/seed-catalog';
import type { SeedContext } from '../seed/run-seed';
import { reindexAll, reindexNote, reindexSection } from './search-indexer';

jest.setTimeout(60000);

describe('search index', () => {
  let db: Db;
  let close: () => Promise<void>;
  let topic: { id: string; title: string };
  let subjectNodeId: string;

  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    await seedCatalog(db, {} as SeedContext);
    [topic] = await db.select({ id: syllabusNodes.id, title: syllabusNodes.title }).from(syllabusNodes).where(eq(syllabusNodes.level, 5)).limit(1);
    subjectNodeId = (await subjectOfNode(db, topic.id))!.syllabusNodeId;
  });
  afterAll(() => close());

  const mkNote = async (opts: { title?: string; noteTopic?: string | null; sectionTitle?: string; text?: string; sectionTopic?: string | null } = {}) => {
    const userId = newId();
    await db.insert(users).values({ id: userId, authSubject: `s-${userId}`, email: `${userId}@example.com`, name: 'u' });
    const notebookId = newId();
    await db.insert(notebooks).values({ id: notebookId, userId, name: 'Unfiled', kind: 'system' });
    const noteId = newId();
    await db.insert(userNotes).values({ id: noteId, userId, notebookId, title: opts.title ?? 'Federalism', syllabusNodeId: opts.noteTopic ?? null });
    const sectionId = newId();
    await db.insert(noteSections).values({
      id: sectionId,
      noteId,
      title: opts.sectionTitle ?? 'Section 1',
      position: 0,
      bodyDoc: { type: 'doc', content: [{ type: 'paragraph' }] },
      bodyText: opts.text ?? 'Union and States share power\nCooperative federalism',
      syllabusNodeId: opts.sectionTopic ?? null,
    });
    return { userId, noteId, sectionId };
  };
  const units = (sectionId: string) => db.select().from(searchUnits).where(eq(searchUnits.sectionId, sectionId)).orderBy(asc(searchUnits.position));

  it("makes one piece per line of the user's own text and skips generated section names", async () => {
    const { sectionId } = await mkNote();
    await reindexSection(db, sectionId);
    const rows = await units(sectionId);
    expect(rows.map((r) => [r.unitKind, r.text])).toEqual([
      ['section_text', 'Union and States share power'],
      ['section_text', 'Cooperative federalism'],
    ]);
  });

  it('indexes a section title the user chose', async () => {
    const { sectionId } = await mkNote({ sectionTitle: 'Causes of the revolt' });
    await reindexSection(db, sectionId);
    expect((await units(sectionId))[0]).toMatchObject({ unitKind: 'section_title', text: 'Causes of the revolt' });
  });

  it('is idempotent: reindexing twice leaves the same pieces', async () => {
    const { sectionId } = await mkNote();
    await reindexSection(db, sectionId);
    await reindexSection(db, sectionId);
    expect(await units(sectionId)).toHaveLength(2);
  });

  it('takes subject and topic from the section topic, else the note topic', async () => {
    const own = await mkNote({ noteTopic: null, sectionTopic: topic.id });
    await reindexSection(db, own.sectionId);
    expect((await units(own.sectionId))[0]).toMatchObject({ topicNodeId: topic.id, subjectNodeId });
    const inherited = await mkNote({ noteTopic: topic.id });
    await reindexSection(db, inherited.sectionId);
    expect((await units(inherited.sectionId))[0]).toMatchObject({ topicNodeId: topic.id, subjectNodeId });
    const none = await mkNote();
    await reindexSection(db, none.sectionId);
    expect((await units(none.sectionId))[0]).toMatchObject({ topicNodeId: null, subjectNodeId: null });
  });

  it('indexes saved excerpts with where they came from', async () => {
    const { userId, noteId, sectionId } = await mkNote({ text: '' });
    const sourceId = newId();
    const lessonId = newId();
    await db.insert(noteSources).values({
      id: sourceId,
      userId,
      noteId,
      sectionId,
      sourceType: 'lesson',
      sourceId: lessonId,
      anchor: { blockId: 'b1', start: 0, end: 10 },
      quote: 'The Preamble declares India a sovereign republic',
      quoteHash: 'h',
      sourceTextHash: 'h2',
      lessonTitle: 'Preamble',
      subjectNodeId,
      topicNodeId: topic.id,
      lessonSectionIndex: 2,
      lessonSectionHeading: 'Key words',
    });
    await reindexSection(db, sectionId);
    const [row] = await units(sectionId);
    expect(row).toMatchObject({
      unitKind: 'excerpt',
      sourceId,
      lessonActivityId: lessonId,
      lessonSectionHeading: 'Key words',
      lessonSectionIndex: 2,
      subjectNodeId,
      topicNodeId: topic.id,
    });
  });

  it('keeps no pieces for a deleted section, and a note title piece comes back with reindexNote', async () => {
    const { noteId, sectionId } = await mkNote();
    await reindexNote(db, noteId);
    expect((await db.select().from(searchUnits).where(eq(searchUnits.noteId, noteId))).map((r) => r.unitKind).sort()).toEqual([
      'note_title',
      'section_text',
      'section_text',
    ]);
    await db.update(noteSections).set({ deletedAt: new Date() }).where(eq(noteSections.id, sectionId));
    await reindexSection(db, sectionId);
    expect(await units(sectionId)).toEqual([]);
  });

  it('rebuilds everything from scratch (repair command)', async () => {
    const { noteId } = await mkNote();
    await db.delete(searchUnits).where(eq(searchUnits.noteId, noteId));
    expect(await reindexAll(db)).toBeGreaterThan(0);
    expect((await db.select().from(searchUnits).where(eq(searchUnits.noteId, noteId))).length).toBe(3);
  });

  it('deleting a note removes its sections, sources and pieces', async () => {
    const { noteId, sectionId } = await mkNote();
    await reindexNote(db, noteId);
    await db.delete(userNotes).where(eq(userNotes.id, noteId));
    expect(await units(sectionId)).toEqual([]);
    expect(await db.select().from(noteSections).where(eq(noteSections.noteId, noteId))).toEqual([]);
  });
});

describe('0014 backfill migration', () => {
  let db: Db;
  let close: () => Promise<void>;
  beforeAll(async () => {
    ({ db, close } = await createTestDb());
  });
  afterAll(() => close());

  const runBackfill = async () => {
    const file = readFileSync(join(__dirname, '../../drizzle/0014_backfill_sections.sql'), 'utf8');
    for (const stmt of file.split('--> statement-breakpoint')) await db.execute(sql.raw(stmt));
  };

  it('turns an old single-body note into one section with search pieces, and is safe to run twice', async () => {
    const userId = newId();
    await db.insert(users).values({ id: userId, authSubject: `s-${userId}`, email: `${userId}@example.com`, name: 'u' });
    const notebookId = newId();
    await db.insert(notebooks).values({ id: notebookId, userId, name: 'Unfiled', kind: 'system' });
    const noteId = newId();
    const body = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Old body line one' }] }] } as never;
    await db
      .insert(userNotes)
      .values({ id: noteId, userId, notebookId, title: 'Legacy', bodyDoc: body, bodyText: 'Old body line one\nSecond line', sectionCount: 0 });
    await runBackfill();
    await runBackfill();
    const sections = await db.select().from(noteSections).where(eq(noteSections.noteId, noteId));
    expect(sections).toHaveLength(1);
    expect(sections[0]).toMatchObject({ title: 'Notes', position: 0, bodyText: 'Old body line one\nSecond line' });
    const units = await db.select().from(searchUnits).where(eq(searchUnits.noteId, noteId));
    expect(units.map((u) => [u.unitKind, u.text]).sort()).toEqual([
      ['note_title', 'Legacy'],
      ['section_text', 'Old body line one'],
      ['section_text', 'Second line'],
    ]);
    const [n] = await db.select().from(userNotes).where(eq(userNotes.id, noteId));
    expect(n).toMatchObject({ sectionCount: 1, preview: 'Old body line one Second line' });
  });
});
