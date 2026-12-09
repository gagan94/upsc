import { CanActivate, ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { createHash } from 'crypto';
import { APP_CONFIG, AppConfig } from '../common/config';
import { AppError } from '../common/errors';
import { DB, Db } from '../db/db.module';
import { newId } from '../db/ids';
import { ingestLog } from '../db/schema';
import { verifyIngest } from './ingest-auth';

/** HMAC guard for the news service. No user auth: a user JWT alone never passes. */
@Injectable()
export class IngestAuthGuard implements CanActivate {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(DB) private readonly db: Db,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest();
    const { secret, maxBytes } = this.config.ingest;
    if (!secret) throw new AppError(503, 'ingest_disabled', 'Ingestion is not configured');
    const raw: Buffer = Buffer.isBuffer(req.rawBody) ? req.rawBody : Buffer.alloc(0);
    if (raw.length > maxBytes) throw new AppError(413, 'payload_too_large', 'Payload too large');
    const verdict = verifyIngest({
      secret,
      timestamp: req.headers['x-ingest-timestamp'],
      signature: req.headers['x-ingest-signature'],
      rawBody: raw,
      now: new Date(),
    });
    if (verdict.ok) return true;
    await this.db.insert(ingestLog).values({
      id: newId(),
      idempotencyKey: 'unsigned',
      payloadHash: createHash('sha256').update(raw).digest('hex'),
      result: 'rejected',
      error: verdict.code,
    });
    throw new AppError(401, verdict.code, verdict.code === 'stale_timestamp' ? 'Timestamp outside the allowed window' : 'Invalid signature');
  }
}
