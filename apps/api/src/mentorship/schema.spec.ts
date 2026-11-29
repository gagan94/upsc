import { newId } from '../db/ids';
import type { Db } from '../db/db.module';
import { availabilityRules, bookings, mentorApplications, mentorProfiles, users } from '../db/schema';
import { createTestDb } from '../../test/db';

jest.setTimeout(30000);

describe('mentorship schema', () => {
  let db: Db;
  let close: () => Promise<void>;
  beforeAll(async () => {
    ({ db, close } = await createTestDb());
  });
  afterAll(async () => {
    await close();
  });

  const mkUser = async (tag: string): Promise<string> => {
    const id = newId();
    await db.insert(users).values({ id, authSubject: `s-${id}`, email: `${tag}-${id}@example.com`, name: tag });
    return id;
  };
  const payload = { fullName: 'A', headline: 'h', background: 'b', expertiseTags: [], languages: [], bio: 'x', credentials: [] };

  it('rejects two bookings with the same mentor and start', async () => {
    const mentor = await mkUser('mentor');
    const s1 = await mkUser('s1');
    const s2 = await mkUser('s2');
    await db.insert(mentorProfiles).values({ userId: mentor, headline: 'h', bio: 'b', expertiseTags: [], languages: [], approvedAt: new Date() });
    const startAt = new Date('2026-12-01T05:00:00Z');
    const endAt = new Date('2026-12-01T05:30:00Z');
    await db.insert(bookings).values({ id: newId(), studentId: s1, mentorId: mentor, startAt, endAt, goal: 'g' });
    await expect(
      db.insert(bookings).values({ id: newId(), studentId: s2, mentorId: mentor, startAt, endAt, goal: 'g' }),
    ).rejects.toThrow();
  });

  it('allows one open application per user but a new draft after approval', async () => {
    const u = await mkUser('applicant');
    await db.insert(mentorApplications).values({ id: newId(), userId: u, payload, status: 'draft' });
    await expect(db.insert(mentorApplications).values({ id: newId(), userId: u, payload, status: 'submitted' })).rejects.toThrow();
    const v = await mkUser('applicant2');
    await db.insert(mentorApplications).values({ id: newId(), userId: v, payload, status: 'approved' });
    await db.insert(mentorApplications).values({ id: newId(), userId: v, payload, status: 'draft' });
  });

  it('rejects an availability rule with start == end', async () => {
    const mentor = await mkUser('mentor2');
    await db.insert(mentorProfiles).values({ userId: mentor, headline: 'h', bio: 'b', expertiseTags: [], languages: [], approvedAt: new Date() });
    await expect(
      db.insert(availabilityRules).values({ id: newId(), mentorId: mentor, weekday: 0, startMinute: 600, endMinute: 600 }),
    ).rejects.toThrow();
    await db.insert(availabilityRules).values({ id: newId(), mentorId: mentor, weekday: 0, startMinute: 600, endMinute: 1440 });
  });
});
