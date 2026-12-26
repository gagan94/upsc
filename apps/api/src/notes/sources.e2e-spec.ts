import { INestApplication } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import request from 'supertest';
import { createTestApp } from '../../test/app';
import { signTestToken, TEST_JWT_SECRET, TEST_SUPABASE_URL } from '../../test/tokens';
import { blockText } from '../catalog/lesson-text';
import type { Db } from '../db/db.module';
import { activities, lessons, modules, planEntitlements, plans, subjects, syllabusNodes } from '../db/schema';
import { noteSections, noteSources, searchUnits } from '../db/schema/notes';
import { seedBilling } from '../seed/seed-billing';
import { seedCatalog } from '../seed/seed-catalog';
import type { SeedContext } from '../seed/run-seed';
import { reindexLesson } from '../catalog/lesson-index';

jest.setTimeout(60000);

describe('saving from a lesson', () => {
  let app: INestApplication;
  let db: Db;
  let close: () => Promise<void>;
  let lessonId: string;
  let subjectId: string;
  let topic: { id: string; title: string };

  const BLOCKS = [
    { type: 'heading', level: 2, text: 'Making of the Constitution' },
    { type: 'paragraph', text: 'The Constituent Assembly framed the Constitution between December 1946 and November 1949.' },
    { type: 'paragraph', text: 'Dr B. R. Ambedkar chaired the Drafting Committee.' },
    { type: 'heading', level: 2, text: 'Features' },
    { type: 'paragraph', text: 'India is a federal republic with a parliamentary system.' },
    { type: 'list', style: 'bullet', title: 'Key points', items: ['Adopted in 1949', 'In force 1950'] },
  ];

  beforeAll(async () => {
    ({ app, db, close } = await createTestApp({ config: { supabase: { url: TEST_SUPABASE_URL, jwtSecret: TEST_JWT_SECRET } } }));
    await seedBilling(db, {} as SeedContext);
    await seedCatalog(db, {} as SeedContext);
    const [l] = await db
      .select({ id: lessons.activityId, subjectId: subjects.id, topicId: activities.syllabusNodeId })
      .from(lessons)
      .innerJoin(activities, eq(activities.id, lessons.activityId))
      .innerJoin(modules, eq(modules.id, activities.moduleId))
      .innerJoin(subjects, eq(subjects.id, modules.subjectId))
      .where(eq(activities.status, 'published'))
      .limit(1);
    lessonId = l.id;
    subjectId = l.subjectId;
    [topic] = await db
      .select({ id: syllabusNodes.id, title: syllabusNodes.title })
      .from(syllabusNodes)
      .where(eq(syllabusNodes.id, l.topicId as string));
    await setBody(BLOCKS);
  });
  afterAll(() => close());

  const setBody = async (blocks: unknown[]) => {
    await db.update(lessons).set({ bodyBlocks: blocks }).where(eq(lessons.activityId, lessonId));
    await reindexLesson(db, lessonId);
  };
  const call = async (method: 'get' | 'post' | 'patch' | 'delete', path: string, sub?: string, body?: object) => {
    let r = request(app.getHttpServer())[method](`/api/v1${path}`);
    if (sub) r = r.set('Authorization', `Bearer ${await signTestToken({ sub, email: `${sub}@example.com` })}`);
    return body ? r.send(body) : r;
  };
  const quoteOf = (block: number, from = 0, to?: number) => {
    const text = blockText(BLOCKS[block]);
    const end = to ?? text.length;
    return { blockId: String(block), start: from, end, quote: text.slice(from, end) };
  };
  const save = (sub: string, body: { source?: object; target?: object; section?: object; comment?: string; tags?: string[] }) =>
    call('post', '/notes/from-source', sub, {
      source: { type: 'lesson', activityId: lessonId, ...quoteOf(1) },
      target: { newNote: { title: 'From lesson' } },
      section: { newSection: { title: 'Basics' } },
      ...body,
    });
  const note = async (sub: string, id: string) => (await call('get', `/notes/${id}`, sub)).body.note;

  it('401 without a token, 400 on a malformed body, 404 for an unknown lesson', async () => {
    expect((await call('post', '/notes/from-source', undefined, {})).status).toBe(401);
    expect((await call('get', `/notes/save-targets?sourceType=lesson&sourceId=${lessonId}`)).status).toBe(401);
    expect((await call('post', '/notes/from-source', 'f-1', { source: {} })).status).toBe(400);
    expect((await save('f-1', { source: { type: 'lesson', activityId: '00000000-0000-4000-8000-000000000000', ...quoteOf(1) } })).status).toBe(404);
  });

  it('saves into a NEW note and NEW section with topic, subject, lesson and lesson section stored', async () => {
    const r = await save('f-2', { comment: 'Remember the dates' });
    expect(r.status).toBe(201);
    const n = await note('f-2', r.body.note.id);
    expect(n.sections).toHaveLength(1);
    expect(n.sourceCount).toBe(1);
    expect(n.topic).toMatchObject({ id: topic.id });
    expect(n.sections[0].title).toBe('Basics');
    expect(r.body.openUrl).toBe(`/notes/${r.body.note.id}?section=${r.body.section.id}&source=${r.body.source.id}`);
    const ex = n.sections[0].excerpts[0];
    expect(ex).toMatchObject({
      quote: blockText(BLOCKS[1]),
      status: 'ok',
      lessonTitle: expect.any(String),
      topic: { id: topic.id, title: topic.title },
      lessonSection: { index: 0, heading: 'Making of the Constitution' },
    });
    expect(ex.subject.title).toBeTruthy();
    // the excerpt block, then the comment, sit in the section body; the quote text itself is not copied into the doc
    const types = n.sections[0].doc.content.map((c: { type: string }) => c.type);
    expect(types.slice(0, 2)).toEqual(['sourceExcerpt', 'paragraph']);
    expect(JSON.stringify(n.sections[0].doc)).not.toContain('Constituent');
    expect(n.sections[0].version).toBeGreaterThan(1);
  });

  it('saves into an EXISTING note and a CHOSEN existing section, and a NEW section of an existing note', async () => {
    const first = (await save('f-3', {})).body;
    const noteId = first.note.id as string;
    const s2 = (await call('post', `/notes/${noteId}/sections`, 'f-3', { title: 'Second' })).body.section;
    const into = await save('f-3', { source: { type: 'lesson', activityId: lessonId, ...quoteOf(4) }, target: { noteId }, section: { sectionId: s2.id } });
    expect(into.status).toBe(201);
    expect(into.body.section.id).toBe(s2.id);
    const withNew = await save('f-3', {
      source: { type: 'lesson', activityId: lessonId, ...quoteOf(2) },
      target: { noteId },
      section: { newSection: { title: 'Third' } },
    });
    expect(withNew.status).toBe(201);
    const n = await note('f-3', noteId);
    expect(n.sections.map((s: { title: string }) => s.title)).toEqual(['Basics', 'Second', 'Third']);
    expect(n.sections.map((s: { excerpts: unknown[] }) => s.excerpts.length)).toEqual([1, 1, 1]);
    expect(n.sections[2].topic).toMatchObject({ id: topic.id });
    expect(n.sourceCount).toBe(3);
  });

  it('rejects a section id from another note, a new note with an existing section, and a trashed note', async () => {
    const a = (await save('f-4', {})).body;
    const b = (await save('f-4', {})).body;
    const bad = await save('f-4', { target: { noteId: a.note.id }, section: { sectionId: b.section.id } });
    expect(bad.status).toBe(404);
    expect((await save('f-4', { section: { sectionId: a.section.id } })).status).toBe(400);
    await call('delete', `/notes/${a.note.id}`, 'f-4');
    expect((await save('f-4', { target: { noteId: a.note.id }, section: { sectionId: a.section.id } })).status).toBe(404);
  });

  it('verifies the quote on the server: forged or wrong-block text is 422, text that moved slightly is fixed once', async () => {
    const forged = await save('f-5', { source: { type: 'lesson', activityId: lessonId, blockId: '1', start: 0, end: 20, quote: 'Not in the lesson at all' } });
    expect(forged.status).toBe(422);
    expect(forged.body.error.code).toBe('quote_mismatch');
    expect((await save('f-5', { source: { type: 'lesson', activityId: lessonId, blockId: '99', start: 0, end: 3, quote: 'abc' } })).status).toBe(422);
    // wrong offsets but the text occurs exactly once: accepted with corrected offsets
    const q = 'Drafting Committee';
    const text = blockText(BLOCKS[2]);
    const fixed = await save('f-5', { source: { type: 'lesson', activityId: lessonId, blockId: '2', start: 0, end: q.length, quote: q } });
    expect(fixed.status).toBe(201);
    const [row] = await db.select().from(noteSources).where(eq(noteSources.id, fixed.body.source.id));
    expect(row.anchor).toMatchObject({ start: text.indexOf(q), end: text.indexOf(q) + q.length });
    // text that occurs more than once is ambiguous
    const twice = await save('f-5', { source: { type: 'lesson', activityId: lessonId, blockId: '1', start: 0, end: 7, quote: 'Constit' } });
    expect(twice.status).toBe(422);
    expect((await save('f-5', { source: { type: 'lesson', activityId: lessonId, ...quoteOf(1), quote: '   ' } })).status).toBe(422);
  });

  it('allows up to 1000 words and refuses 1001', async () => {
    const big = Array.from({ length: 1001 }, (_, i) => `w${i}`).join(' ');
    await setBody([...BLOCKS, { type: 'paragraph', text: big }]);
    try {
      const over = await save('f-6', {
        source: { type: 'lesson', activityId: lessonId, blockId: String(BLOCKS.length), start: 0, end: big.length, quote: big },
      });
      expect(over.status).toBe(422);
      expect(over.body.error.code).toBe('quote_too_long');
      const ok = big.split(' ').slice(0, 1000).join(' ');
      const fine = await save('f-6', { source: { type: 'lesson', activityId: lessonId, blockId: String(BLOCKS.length), start: 0, end: ok.length, quote: ok } });
      expect(fine.status).toBe(201);
    } finally {
      await setBody(BLOCKS);
    }
  });

  it('refuses the same passage twice in one section (409 with a link) but allows it in another section', async () => {
    const first = (await save('f-7', {})).body;
    const dup = await save('f-7', { target: { noteId: first.note.id }, section: { sectionId: first.section.id } });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('already_saved');
    expect(dup.body.error.openUrl).toContain(`/notes/${first.note.id}?section=${first.section.id}`);
    const other = await save('f-7', { target: { noteId: first.note.id }, section: { newSection: { title: 'Again' } } });
    expect(other.status).toBe(201);
  });

  it('keeps every excerpt when two are saved into one section at the same moment', async () => {
    const first = (await save('f-8', {})).body;
    const results = await Promise.all(
      [2, 4, 5].map((b) =>
        save('f-8', {
          source: { type: 'lesson', activityId: lessonId, ...quoteOf(b) },
          target: { noteId: first.note.id },
          section: { sectionId: first.section.id },
        }),
      ),
    );
    expect(results.map((r) => r.status)).toEqual([201, 201, 201]);
    const n = await note('f-8', first.note.id);
    expect(n.sections[0].excerpts).toHaveLength(4);
    const blocks = n.sections[0].doc.content.filter((c: { type: string }) => c.type === 'sourceExcerpt');
    expect(blocks).toHaveLength(4);
  });

  it('makes every saved word searchable with where it came from', async () => {
    const r = (await save('f-9', {})).body;
    const s = await call('get', '/search?q=constituent&type=notes', 'f-9');
    expect(s.body.results).toHaveLength(1);
    const hit = s.body.results[0].hits[0];
    expect(hit.kind).toBe('excerpt');
    expect(hit.breadcrumb).toMatchObject({
      topic: { id: topic.id },
      lesson: { id: lessonId, sectionHeading: 'Making of the Constitution' },
      note: { id: r.note.id },
      section: { id: r.section.id },
    });
    expect((await call('get', '/search?q=constituent&type=notes', 'f-10')).body.results).toEqual([]);
  });

  it('suggests the section with the lesson topic, else the last used section; lists recents and linked notes', async () => {
    const empty = await call('get', `/notes/save-targets?sourceType=lesson&sourceId=${lessonId}`, 'f-11');
    expect(empty.status).toBe(200);
    expect(empty.body.suggested).toBeNull();
    expect(empty.body.lesson).toMatchObject({ id: lessonId, topic: { id: topic.id } });
    const a = (await save('f-11', { target: { newNote: { title: 'Alpha' } }, section: { newSection: { title: 'A1' } } })).body;
    const plain = (await call('post', '/notes', 'f-11', { title: 'Plain, no topic' })).body.note;
    const r = await call('get', `/notes/save-targets?sourceType=lesson&sourceId=${lessonId}`, 'f-11');
    expect(r.body.suggested).toEqual({ noteId: a.note.id, sectionId: a.section.id });
    expect(r.body.recentNotes.map((n: { title: string }) => n.title)).toEqual(['Plain, no topic', 'Alpha']);
    expect(r.body.notesLinkedToThisLesson.map((n: { id: string }) => n.id)).toEqual([a.note.id]);
    expect(r.body.recentNotes[1].sections[0]).toMatchObject({ title: 'A1', topic: { id: topic.id } });
    const found = await call('get', `/notes/save-targets?sourceType=lesson&sourceId=${lessonId}&q=plain`, 'f-11');
    expect(found.body.recentNotes.map((n: { id: string }) => n.id)).toEqual([plain.id]);
    // another user sees none of this
    expect((await call('get', `/notes/save-targets?sourceType=lesson&sourceId=${lessonId}`, 'f-12')).body.recentNotes).toEqual([]);
  });

  it('check marks an excerpt changed when the lesson text changed, and resolve keeps or updates it', async () => {
    const r = (await save('f-13', {})).body;
    const sid = r.source.id as string;
    expect((await call('post', `/notes/${r.note.id}/sources/${sid}/check`, 'f-13')).body.source.status).toBe('ok');
    const edited = BLOCKS.map((b, i) => (i === 1 ? { ...b, text: 'The Constituent Assembly met for nearly three years.' } : b));
    await setBody(edited);
    try {
      const checked = await call('post', `/notes/${r.note.id}/sources/${sid}/check`, 'f-13');
      expect(checked.body.source.status).toBe('changed');
      expect(checked.body.current.text).toBe('The Constituent Assembly met for nearly three years.');
      const upd = await call('post', `/notes/${r.note.id}/sources/${sid}/resolve`, 'f-13', { action: 'update' });
      expect(upd.status).toBe(200);
      expect(upd.body.source).toMatchObject({ status: 'ok', quote: 'The Constituent Assembly met for nearly three years.' });
      const [row] = await db.select().from(noteSources).where(eq(noteSources.id, sid));
      expect((row.previous as { quote: string }).quote).toBe(blockText(BLOCKS[1]));
      expect((await call('get', '/search?q=nearly&type=notes', 'f-13')).body.results).toHaveLength(1);
      expect((await call('get', '/search?q=1946&type=notes', 'f-13')).body.results).toEqual([]);
      // an up-to-date excerpt cannot be "resolved"
      expect((await call('post', `/notes/${r.note.id}/sources/${sid}/resolve`, 'f-13', { action: 'keep' })).status).toBe(409);
      // change again, then keep the user's own words
      await setBody(edited.map((b, i) => (i === 1 ? { ...b, text: 'Completely different text.' } : b)));
      expect((await call('post', `/notes/${r.note.id}/sources/${sid}/check`, 'f-13')).body.source.status).toBe('changed');
      const kept = await call('post', `/notes/${r.note.id}/sources/${sid}/resolve`, 'f-13', { action: 'keep' });
      expect(kept.body.source).toMatchObject({ status: 'ok', quote: 'The Constituent Assembly met for nearly three years.' });
    } finally {
      await setBody(BLOCKS);
    }
  });

  it('check follows text that moved to another block, and reports an unpublished lesson as unavailable', async () => {
    const r = (await save('f-14', {})).body;
    await setBody([{ type: 'paragraph', text: 'New first block' }, ...BLOCKS]);
    try {
      const moved = await call('post', `/notes/${r.note.id}/sources/${r.source.id}/check`, 'f-14');
      expect(moved.body.source.status).toBe('ok');
      const [row] = await db.select().from(noteSources).where(eq(noteSources.id, r.source.id));
      expect(row.anchor.blockId).toBe('2');
    } finally {
      await setBody(BLOCKS);
    }
    await db.update(activities).set({ status: 'draft' }).where(eq(activities.id, lessonId));
    try {
      const gone = await call('post', `/notes/${r.note.id}/sources/${r.source.id}/check`, 'f-14');
      expect(gone.body.source.status).toBe('unavailable');
      expect((await call('post', `/notes/${r.note.id}/sources/${r.source.id}/resolve`, 'f-14', { action: 'update' })).status).toBe(409);
      expect((await call('post', `/notes/${r.note.id}/sources/${r.source.id}/resolve`, 'f-14', { action: 'keep' })).body.source.status).toBe('unavailable');
      // the quote the user saved stays readable and searchable
      expect((await call('get', '/search?q=constituent&type=notes', 'f-14')).body.results).toHaveLength(1);
      // an unpublished lesson can no longer be saved from
      expect((await save('f-14', {})).status).toBe(404);
    } finally {
      await db.update(activities).set({ status: 'published' }).where(eq(activities.id, lessonId));
    }
  });

  it('removing a saved excerpt removes its block, its stored passage and its search pieces', async () => {
    const r = (await save('f-15', { comment: 'my words stay' })).body;
    const before = (await note('f-15', r.note.id)).sections[0];
    expect((await call('get', `/notes/${r.note.id}/sources`, 'f-15')).body.sources).toHaveLength(1);
    const del = await call('delete', `/notes/${r.note.id}/sources/${r.source.id}`, 'f-15');
    expect(del.status).toBe(204);
    const after = (await note('f-15', r.note.id)).sections[0];
    expect(after.excerpts).toEqual([]);
    expect(after.doc.content.some((c: { type: string }) => c.type === 'sourceExcerpt')).toBe(false);
    expect(JSON.stringify(after.doc)).toContain('my words stay');
    expect(after.version).toBe(before.version + 1);
    expect(await db.select().from(searchUnits).where(eq(searchUnits.sourceId, r.source.id))).toEqual([]);
    expect((await call('get', '/search?q=constituent&type=notes', 'f-15')).body.results).toEqual([]);
  });

  it('removing the block in the editor removes the stored passage; the editor cannot invent one', async () => {
    const r = (await save('f-16', {})).body;
    const sec = (await note('f-16', r.note.id)).sections[0];
    const noBlock = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'only my text' }] }] };
    const upd = await call('patch', `/notes/${r.note.id}/sections/${sec.id}`, 'f-16', { version: sec.version, doc: noBlock });
    expect(upd.status).toBe(200);
    expect(upd.body.section.excerpts).toEqual([]);
    expect(await db.select().from(noteSources).where(eq(noteSources.id, r.source.id))).toEqual([]);
  });

  it('duplicating a note copies its excerpts with new ids; trash and permanent delete remove them', async () => {
    const r = (await save('f-17', {})).body;
    const copy = (await call('post', `/notes/${r.note.id}/duplicate`, 'f-17')).body.note;
    expect(copy.sections[0].excerpts).toHaveLength(1);
    expect(copy.sections[0].excerpts[0].id).not.toBe(r.source.id);
    expect(copy.sections[0].excerpts[0].quote).toBe(blockText(BLOCKS[1]));
    expect(JSON.stringify(copy.sections[0].doc)).toContain(copy.sections[0].excerpts[0].id);
    await call('delete', `/notes/${copy.id}`, 'f-17');
    await call('delete', `/notes/${copy.id}/permanent`, 'f-17');
    expect(await db.select().from(noteSources).where(eq(noteSources.noteId, copy.id))).toEqual([]);
    expect(await db.select().from(noteSections).where(eq(noteSections.noteId, copy.id))).toEqual([]);
  });

  it("user B gets 404 on user A's note and excerpts, and cannot save into them", async () => {
    const r = (await save('iso-a', {})).body;
    for (const [m, p, b] of [
      ['get', `/notes/${r.note.id}/sources`],
      ['post', `/notes/${r.note.id}/sources/${r.source.id}/check`],
      ['post', `/notes/${r.note.id}/sources/${r.source.id}/resolve`, { action: 'keep' }],
      ['delete', `/notes/${r.note.id}/sources/${r.source.id}`],
    ] as const) {
      expect([m, p, (await call(m, p, 'iso-b', b)).status]).toEqual([m, p, 404]);
    }
    const into = await save('iso-b', { target: { noteId: r.note.id }, section: { sectionId: r.section.id } });
    expect(into.status).toBe(404);
    expect((await call('get', `/notes/${r.note.id}/sources`, 'iso-a')).body.sources).toHaveLength(1);
    expect((await call('get', '/notes/not-a-uuid/sources', 'iso-a')).status).toBe(404);
  });

  it('402 when notes.basic is off, and 402 for a lesson of a subject outside the plan', async () => {
    const [free] = await db.select().from(plans).where(eq(plans.key, 'free'));
    await db.update(planEntitlements).set({ enabled: false }).where(eq(planEntitlements.planId, free.id));
    try {
      expect((await save('f-18', {})).status).toBe(402);
    } finally {
      await db.update(planEntitlements).set({ enabled: true }).where(eq(planEntitlements.planId, free.id));
    }
    await db.update(subjects).set({ entitlementKey: 'learn.content.premium' }).where(eq(subjects.id, subjectId));
    await db.update(planEntitlements).set({ enabled: false }).where(and(eq(planEntitlements.planId, free.id), eq(planEntitlements.featureKey, 'learn.content.premium')));
    try {
      const r = await save('f-19', {});
      expect(r.status).toBe(402);
      expect((await call('get', `/notes/save-targets?sourceType=lesson&sourceId=${lessonId}`, 'f-19')).status).toBe(402);
    } finally {
      await db.update(subjects).set({ entitlementKey: null }).where(eq(subjects.id, subjectId));
      await db.update(planEntitlements).set({ enabled: true }).where(and(eq(planEntitlements.planId, free.id), eq(planEntitlements.featureKey, 'learn.content.premium')));
    }
  });
});
