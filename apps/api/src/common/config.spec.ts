import { loadConfig } from './config';

const base = { DATABASE_URL: 'postgres://x', SUPABASE_URL: 'https://p.supabase.co' };

describe('loadConfig', () => {
  it('applies defaults', () => {
    const c = loadConfig(base);
    expect(c.port).toBe(4000);
    expect(c.webOrigin).toBe('http://localhost:3000');
    expect(c.production).toBe(false);
    expect(c.databaseUrl).toBe('postgres://x');
    expect(c.supabase.url).toBe('https://p.supabase.co');
  });

  it('throws naming DATABASE_URL when missing', () => {
    expect(() => loadConfig({ SUPABASE_URL: 'https://p.supabase.co' })).toThrow(/DATABASE_URL/);
  });

  it('throws naming SUPABASE_URL when missing', () => {
    expect(() => loadConfig({ DATABASE_URL: 'postgres://x' })).toThrow(/SUPABASE_URL/);
  });

  it('detects production', () => {
    expect(loadConfig({ ...base, NODE_ENV: 'production' }).production).toBe(true);
  });

  it('demoMode is false by default and true only for the exact string "true"', () => {
    expect(loadConfig(base).demoMode).toBe(false);
    expect(loadConfig({ ...base, DEMO_MODE: 'TRUE' }).demoMode).toBe(false);
    expect(loadConfig({ ...base, DEMO_MODE: '1' }).demoMode).toBe(false);
    expect(loadConfig({ ...base, DEMO_MODE: 'true' }).demoMode).toBe(true);
  });
});

describe('loadConfig ingest', () => {
  it('has safe defaults', () => {
    const c = loadConfig({ DATABASE_URL: 'postgres://x', SUPABASE_URL: 'https://p.supabase.co' });
    expect(c.ingest).toEqual({ secret: undefined, maxBytes: 1048576, markSample: false });
  });
  it('reads the secret and marks samples only for "true"', () => {
    const base = { DATABASE_URL: 'postgres://x', SUPABASE_URL: 'https://p.supabase.co', INGEST_SECRET: 's' };
    expect(loadConfig({ ...base, INGEST_MARK_SAMPLE: 'true' }).ingest).toMatchObject({ secret: 's', markSample: true });
    expect(loadConfig({ ...base, INGEST_MARK_SAMPLE: '1' }).ingest.markSample).toBe(false);
  });
});
