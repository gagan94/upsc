import { Inject, Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { DB, Db } from '../db/db.module';
import { noteSources } from '../db/schema/notes';

const norm = (s: string): string => s.replace(/\s+/g, ' ').trim().toLowerCase();

/** Keeps note sources honest when an article is corrected or withdrawn. */
@Injectable()
export class SourcesService {
  constructor(@Inject(DB) private readonly db: Db) {}

  /** A correction: sources whose saved quote no longer occurs in the article are marked `changed` (the quote is kept). */
  async markChanged(articleId: string, newBodyText: string | null): Promise<number> {
    const rows = await this.db.select().from(noteSources).where(and(eq(noteSources.sourceId, articleId), eq(noteSources.status, 'ok')));
    const hay = norm(newBodyText ?? '');
    let n = 0;
    for (const r of rows) {
      if (r.quote && !hay.includes(norm(r.quote))) {
        await this.db.update(noteSources).set({ status: 'changed' }).where(eq(noteSources.id, r.id));
        n++;
      }
    }
    return n;
  }

  /** A withdrawal: every source of the article becomes `unavailable`; quotes stay. */
  async markUnavailable(articleId: string): Promise<void> {
    await this.db.update(noteSources).set({ status: 'unavailable' }).where(eq(noteSources.sourceId, articleId));
  }
}
