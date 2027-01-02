import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/db/schema/index.ts',
  out: './drizzle',
  schemaFilter: ['identity', 'billing', 'catalog', 'planner', 'practice', 'mentorship', 'notes', 'revision', 'learn'],
  dbCredentials: { url: process.env.DATABASE_URL ?? '' },
});
