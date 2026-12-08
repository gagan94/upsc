import { sql } from 'drizzle-orm';
import { newId } from '../db/ids';
import type { Db } from '../db/db.module';
import { notebooks, userNotes, users } from '../db/schema';
import { createTestDb } from '../../test/db';

jest.setTimeout(30000);

describe('notes schema', () => {
  let db: Db;
  let close: () => Promise<void>;
  beforeAll(async () => {
    ({ db, close } = await createTestDb());
  });
  afterAll(async () => {
    await close();
  });

  const mkUser = async (tag: string): Promise<string> => {
    const id = newId();
    await db.insert(users).values({ id, authSubject: `s-${id}`, email: `${tag}-${id}@example.com`, name: tag });
    return id;
  };
  const mkNotebook = async (userId: string, name: string): Promise<string> => {
    const id = newId();
    await db.insert(notebooks).values({ id, userId, name, kind: 'custom' });
    return id;
  };

  it('rejects a duplicate notebook name for one user but allows it for another', async () => {
    const a = await mkUser('a');
    const b = await mkUser('b');
    await mkNotebook(a, 'Polity');
    await expect(mkNotebook(a, 'Polity')).rejects.toThrow();
    await expect(mkNotebook(b, 'Polity')).resolves.toBeTruthy();
  });

  it('defaults a note to version 1 with no tags and finds it by full-text search', async () => {
    const u = await mkUser('c');
    const nb = await mkNotebook(u, 'Unfiled');
    const id = newId();
    await db.insert(userNotes).values({
      id,
      userId: u,
      notebookId: nb,
      title: 'Federalism notes',
      bodyDoc: { type: 'doc', content: [] },
      bodyText: 'Union and states share power',
    });
    const [row] = await db.select().from(userNotes);
    expect(row.version).toBe(1);
    expect(row.tags).toEqual([]);
    expect(row.kind).toBe('typed');
    const hits = await db.execute(
      sql`select id from notes.notes where to_tsvector('english', title || ' ' || body_text) @@ websearch_to_tsquery('english', 'federalism')`,
    );
    expect(hits.rows).toHaveLength(1);
  });
});
