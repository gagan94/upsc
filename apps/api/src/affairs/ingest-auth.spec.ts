import { INGEST_SKEW_SECONDS, signIngest, verifyIngest } from './ingest-auth';

const secret = 's3cret';
const now = new Date('2026-12-09T10:00:00Z');
const ts = Math.floor(now.getTime() / 1000);
const body = Buffer.from('{"a":1}');
const check = (o: Partial<Parameters<typeof verifyIngest>[0]> = {}) =>
  verifyIngest({ secret, timestamp: String(ts), signature: signIngest(secret, ts, body), rawBody: body, now, ...o });

describe('verifyIngest', () => {
  it('accepts a correctly signed body', () => expect(check()).toEqual({ ok: true }));
  it('rejects an altered body', () => expect(check({ rawBody: Buffer.from('{"a":2}') })).toEqual({ ok: false, code: 'invalid_signature' }));
  it('rejects another secret', () => expect(check({ signature: signIngest('other', ts, body) })).toEqual({ ok: false, code: 'invalid_signature' }));
  it('rejects a stale or future timestamp', () => {
    const old = ts - INGEST_SKEW_SECONDS - 1;
    const fut = ts + INGEST_SKEW_SECONDS + 1;
    expect(check({ timestamp: String(old), signature: signIngest(secret, old, body) })).toEqual({ ok: false, code: 'stale_timestamp' });
    expect(check({ timestamp: String(fut), signature: signIngest(secret, fut, body) })).toEqual({ ok: false, code: 'stale_timestamp' });
  });
  it('rejects missing headers and a signature without the prefix', () => {
    expect(check({ timestamp: undefined })).toEqual({ ok: false, code: 'invalid_signature' });
    expect(check({ signature: undefined })).toEqual({ ok: false, code: 'invalid_signature' });
    expect(check({ signature: signIngest(secret, ts, body).slice(7) })).toEqual({ ok: false, code: 'invalid_signature' });
  });
});
