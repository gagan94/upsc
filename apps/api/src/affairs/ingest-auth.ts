import { createHmac, timingSafeEqual } from 'crypto';

export const INGEST_SKEW_SECONDS = 300;

export function signIngest(secret: string, timestamp: number, rawBody: string | Buffer): string {
  const mac = createHmac('sha256', secret).update(`${timestamp}.`).update(rawBody).digest('hex');
  return `sha256=${mac}`;
}

export type IngestVerdict = { ok: true } | { ok: false; code: 'invalid_signature' | 'stale_timestamp' };

export function verifyIngest(input: {
  secret: string;
  timestamp: string | undefined;
  signature: string | undefined;
  rawBody: Buffer;
  now: Date;
}): IngestVerdict {
  const { timestamp, signature } = input;
  if (!timestamp || !signature || !/^\d{1,12}$/.test(timestamp) || !signature.startsWith('sha256=')) {
    return { ok: false, code: 'invalid_signature' };
  }
  const ts = Number(timestamp);
  if (Math.abs(Math.floor(input.now.getTime() / 1000) - ts) > INGEST_SKEW_SECONDS) {
    return { ok: false, code: 'stale_timestamp' };
  }
  const expected = Buffer.from(signIngest(input.secret, ts, input.rawBody));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
    return { ok: false, code: 'invalid_signature' };
  }
  return { ok: true };
}
