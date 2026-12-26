import { INestApplication } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import { createTestApp } from '../../test/app';
import { signTestToken, TEST_JWT_SECRET, TEST_SUPABASE_URL } from '../../test/tokens';
import { users } from '../db/schema';
import { noteSections, userNotes } from '../db/schema/notes';
import { noteDocSchema } from '../notes/doc';
import { FakeAuthAdmin } from './auth-admin';
import { runSeed } from './run-seed';
import { loadNotes, noteSeedId } from './seed-notes';

jest.setTimeout(60000);

describe('seedNotes', () => {
  let app: INestApplication;
  let db: Awaited<ReturnType<typeof createTestApp>>['db'];
  let close: () => Promise<void>;
  const authAdmin = new FakeAuthAdmin();
  const NOW = new Date('2026-10-30T06:00:00Z');
  const opts = { demoPassword: 'test-password-1', authAdmin, now: NOW };

  beforeAll(async () => {
    ({ app, db, close } = await createTestApp({ config: { supabase: { url: TEST_SUPABASE_URL, jwtSecret: TEST_JWT_SECRET } } }));
  });
  afterAll(() => close());

  const api = async (path: string, email: string) => {
    const [u] = await db.select().from(users).where(eq(users.email, email));
    const token = await signTestToken({ sub: u.authSubject, email });
    return request(app.getHttpServer()).get(`/api/v1${path}`).set('Authorization', `Bearer ${token}`);
  };

  it('seeds 6 notes and 8 notebooks idempotently, every doc valid and tagged sample', async () => {
    const first = await runSeed(db, opts);
    expect(first).toMatchObject({ notes: 6, notebooks: 8 });
    expect(await runSeed(db, opts)).toEqual(first);
    const rows = await db.select().from(userNotes);
    expect(rows).toHaveLength(6);
    for (const r of rows) {
      expect(r.tags).toContain('sample');
      expect(r.sectionCount).toBe(1);
      expect(r.preview.length).toBeGreaterThan(0);
      const secs = await db.select().from(noteSections).where(eq(noteSections.noteId, r.id));
      expect(secs).toHaveLength(1);
      expect(noteDocSchema.safeParse(secs[0].bodyDoc).success).toBe(true);
      expect(secs[0].bodyText.length).toBeGreaterThan(0);
    }
  });

  it('puts one note in the trash, deleted 3 days before now', async () => {
    const [row] = await db.select().from(userNotes).where(eq(userNotes.id, noteSeedId('old-scratch-note')));
    expect(row.deletedAt?.getTime()).toBe(NOW.getTime() - 3 * 86_400_000);
    expect(rows(await (await api('/notes', 'student@example.com')).body.notes)).toBe(5);
    // (the trash list itself is not called here: the pinned clock is old, so the 30-day purge would remove it)
    expect((await db.select().from(userNotes)).filter((r) => r.deletedAt).length).toBe(1);
  });

  it('keeps a note the student has edited when re-seeded', async () => {
    const id = noteSeedId('monsoon-basics');
    await db.update(userNotes).set({ title: 'My own title', version: 2 }).where(eq(userNotes.id, id));
    await runSeed(db, opts);
    const [row] = await db.select().from(userNotes).where(eq(userNotes.id, id));
    expect(row.title).toBe('My own title');
    expect(row.version).toBe(2);
  });

  it('is searchable by its owner only', async () => {
    const mine = await api('/search?q=federalism&type=notes', 'student@example.com');
    expect(mine.body.results.map((r: { id: string }) => r.id)).toContain(noteSeedId('federalism-notes'));
    const theirs = await api('/search?q=federalism&type=notes', 'student2@example.com');
    expect(theirs.body.results).toEqual([]);
  });

  it('creates notes for the demo student only', async () => {
    const owners = new Set((await db.select({ u: userNotes.userId }).from(userNotes)).map((r) => r.u));
    expect(owners.size).toBe(1);
    expect(loadNotes()).toHaveLength(6);
  });
});

const rows = (x: unknown[]): number => x.length;
