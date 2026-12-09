import { sql } from 'drizzle-orm';
import { newId } from '../db/ids';
import type { Db } from '../db/db.module';
import { articles, noteSources, notebooks, userNotes, userArticleState, users } from '../db/schema';
import { createTestDb } from '../../test/db';

jest.setTimeout(30000);

describe('affairs and note_sources schema', () => {
  let db: Db;
  let close: () => Promise<void>;
  beforeAll(async () => {
    ({ db, close } = await createTestDb());
  });
  afterAll(async () => close());

  const mkArticle = async (over: Partial<typeof articles.$inferInsert> = {}) => {
    const id = newId();
    await db.insert(articles).values({ id, source: 'pib', sourceArticleId: `s-${id}`, title: 'Finance Commission report', publishedAt: new Date(), ...over });
    return id;
  };
  const mkUser = async () => {
    const id = newId();
    await db.insert(users).values({ id, authSubject: `s-${id}`, email: `${id}@example.com`, name: 'u' });
    return id;
  };

  it('rejects a duplicate (source, source_article_id)', async () => {
    await mkArticle({ sourceArticleId: 'dup-1' });
    await expect(mkArticle({ sourceArticleId: 'dup-1' })).rejects.toThrow();
    await expect(mkArticle({ source: 'the_hindu', sourceArticleId: 'dup-1' })).resolves.toBeDefined();
  });

  it('full-text search works on PGlite', async () => {
    await mkArticle({ title: 'Inter-State Council meets', summary: 'federal cooperation' });
    const r = await db.execute(sql`select id from affairs.articles where to_tsvector('english', title || ' ' || summary || ' ' || coalesce(body_text,'')) @@ websearch_to_tsquery('english','federal cooperation')`);
    expect(r.rows.length).toBeGreaterThan(0);
  });

  it('highlights default to an empty list', async () => {
    const userId = await mkUser();
    const articleId = await mkArticle();
    await db.insert(userArticleState).values({ userId, articleId });
    const [row] = await db.select().from(userArticleState);
    expect(row.highlights).toEqual([]);
  });

  it('rejects a duplicate note source for the same note, source and anchor', async () => {
    const userId = await mkUser();
    const nb = newId();
    await db.insert(notebooks).values({ id: nb, userId, name: 'N', kind: 'custom' });
    const noteId = newId();
    await db.insert(userNotes).values({ id: noteId, userId, notebookId: nb, title: 't', bodyDoc: { type: 'doc', content: [] }, kind: 'source_excerpt' });
    const sourceId = await mkArticle();
    const row = { noteId, sourceId, anchorHash: 'b1:0:10', snapshot: { title: 't', source: 'pib', publishedAt: '2026-01-01T00:00:00Z', url: null, isSample: true } };
    await db.insert(noteSources).values({ id: newId(), ...row });
    await expect(db.insert(noteSources).values({ id: newId(), ...row })).rejects.toThrow();
    await expect(db.insert(noteSources).values({ id: newId(), ...row, anchorHash: 'ref' })).resolves.toBeDefined();
  });
});
