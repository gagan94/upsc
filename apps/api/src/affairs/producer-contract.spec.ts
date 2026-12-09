import { join } from 'path';
import { pathToFileURL } from 'url';
import { ingestSchema } from './ingest.service';
import { signIngest } from './ingest-auth';

// Keeps scripts/mock-news-producer.mjs in step with the API's ingestion contract.
describe('mock news producer contract', () => {
  // A real dynamic import (not jest's require shim) so the plain-ESM script loads as Node would.
  const nativeImport = new Function('u', 'return import(u)') as (u: string) => Promise<any>;
  const load = () => nativeImport(pathToFileURL(join(__dirname, '../../../../scripts/mock-news-producer.mjs')).href);

  it('signs exactly like signIngest', async () => {
    const p = await load();
    expect(p.signIngest('secret', 1700000000, '{"x":1}')).toBe(signIngest('secret', 1700000000, '{"x":1}'));
  });

  it('builds payloads the ingest schema accepts', async () => {
    const p = await load();
    for (let i = 0; i < 3; i++) {
      const parsed = ingestSchema.safeParse(p.buildArticle({ source: 'the_hindu', index: i, date: '20261209' }));
      expect(parsed.success).toBe(true);
    }
  });
});
