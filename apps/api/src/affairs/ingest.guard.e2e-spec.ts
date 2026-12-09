import { Controller, Get, INestApplication, UseGuards } from '@nestjs/common';
import request from 'supertest';
import { createTestApp } from '../../test/app';
import { signTestToken, TEST_JWT_SECRET, TEST_SUPABASE_URL } from '../../test/tokens';
import type { Db } from '../db/db.module';
import { ingestLog } from '../db/schema';
import { IngestAuthGuard } from './ingest.guard';
import { signIngest } from './ingest-auth';

jest.setTimeout(60000);

@Controller('ingest-test')
@UseGuards(IngestAuthGuard)
class PingController {
  @Get('ping')
  ping() {
    return { ok: true };
  }
}

const SECRET = 'test-ingest-secret';

describe('IngestAuthGuard', () => {
  let app: INestApplication;
  let db: Db;
  let close: () => Promise<void>;
  const make = async (ingest = { secret: SECRET as string | undefined, maxBytes: 1048576, markSample: true }) => {
    ({ app, db, close } = await createTestApp({
      config: { supabase: { url: TEST_SUPABASE_URL, jwtSecret: TEST_JWT_SECRET }, ingest },
      controllers: [PingController],
    }));
  };
  afterEach(() => close());
  const rejected = async () => (await db.select().from(ingestLog)).filter((r) => r.result === 'rejected');
  const ts = () => Math.floor(Date.now() / 1000);

  it('accepts a signed request', async () => {
    await make();
    const t = ts();
    await request(app.getHttpServer()).get('/api/v1/ingest-test/ping').set('X-Ingest-Timestamp', String(t)).set('X-Ingest-Signature', signIngest(SECRET, t, '')).expect(200);
  });

  it.each([
    ['wrong secret', (t: number) => ({ 'X-Ingest-Timestamp': String(t), 'X-Ingest-Signature': signIngest('nope', t, '') }), 'invalid_signature'],
    ['stale timestamp', (t: number) => ({ 'X-Ingest-Timestamp': String(t - 400), 'X-Ingest-Signature': signIngest(SECRET, t - 400, '') }), 'stale_timestamp'],
    ['future timestamp', (t: number) => ({ 'X-Ingest-Timestamp': String(t + 400), 'X-Ingest-Signature': signIngest(SECRET, t + 400, '') }), 'stale_timestamp'],
    ['missing headers', () => ({}), 'invalid_signature'],
  ])('401 and one rejected log row for %s', async (_n, headers, code) => {
    await make();
    const res = await request(app.getHttpServer()).get('/api/v1/ingest-test/ping').set(headers(ts()) as Record<string, string>);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe(code);
    expect(await rejected()).toHaveLength(1);
  });

  it('a user JWT alone is not enough', async () => {
    await make();
    const token = await signTestToken({ sub: 'u1' });
    await request(app.getHttpServer()).get('/api/v1/ingest-test/ping').set('Authorization', `Bearer ${token}`).expect(401);
  });

  it('503 when no secret is configured', async () => {
    await make({ secret: undefined, maxBytes: 1048576, markSample: true });
    const res = await request(app.getHttpServer()).get('/api/v1/ingest-test/ping');
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('ingest_disabled');
  });

  it('413 when the body exceeds the cap', async () => {
    await make({ secret: SECRET, maxBytes: 50, markSample: true });
    const body = JSON.stringify({ pad: 'x'.repeat(200) });
    const t = ts();
    const res = await request(app.getHttpServer())
      .get('/api/v1/ingest-test/ping')
      .set('Content-Type', 'application/json')
      .set('X-Ingest-Timestamp', String(t))
      .set('X-Ingest-Signature', signIngest(SECRET, t, body))
      .send(body);
    expect(res.status).toBe(413);
  });
});
