import { drizzle } from 'drizzle-orm/node-postgres';
import { reindexAllLessons } from '../catalog/lesson-index';
import { createPool } from '../db/db.module';
import * as schema from '../db/schema';
import { reindexAll } from './search-indexer';

/** Rebuilds every search piece (notes and lessons). Safe to run any time; run it once after the notes v2 migrations. */
async function main(): Promise<void> {
  if (!process.env.DATABASE_URL) throw new Error('Missing required environment variable: DATABASE_URL');
  const pool = createPool(process.env.DATABASE_URL);
  try {
    const db = drizzle(pool, { schema });
    const lessons = await reindexAllLessons(db);
    const notes = await reindexAll(db);
    console.log(`Reindexed ${notes} note(s) and ${lessons} lesson(s).`);
  } finally {
    await pool.end();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
