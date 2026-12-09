import { and, eq } from 'drizzle-orm';
import type { Db } from '../db/db.module';
import { planEntitlements } from '../db/schema';
import { createTestDb } from '../../test/db';
import { freePlanId, seedBilling } from './seed-billing';

jest.setTimeout(30000);

describe('seedBilling', () => {
  let db: Db;
  let close: () => Promise<void>;
  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    await seedBilling(db, {} as never);
  });
  afterAll(async () => {
    await close();
  });

  it.each(['mentorship.book', 'mentor.apply', 'notes.basic'])('free plan enables %s without a limit', async (key) => {
    const [row] = await db
      .select()
      .from(planEntitlements)
      .where(and(eq(planEntitlements.planId, freePlanId()), eq(planEntitlements.featureKey, key)));
    expect(row).toBeDefined();
    expect(row.enabled).toBe(true);
    expect(row.limitValue).toBeNull();
  });
});
