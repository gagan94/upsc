import { drizzle } from 'drizzle-orm/node-postgres';
import { createPool } from '../db/db.module';
import * as schema from '../db/schema';
import { purgeAllExpired } from './trash';

async function main(): Promise<void> {
  if (!process.env.DATABASE_URL) throw new Error('Missing required environment variable: DATABASE_URL');
  const pool = createPool(process.env.DATABASE_URL);
  try {
    const n = await purgeAllExpired(drizzle(pool, { schema }));
    console.log(`Purged ${n} note(s) deleted more than 30 days ago.`);
  } finally {
    await pool.end();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
