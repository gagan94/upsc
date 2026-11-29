import { and, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import type { Db } from '../db/db.module';
import { preparationProfiles, tasks, users } from '../db/schema';
import {
  availabilityBlocks,
  availabilityRules,
  bookings,
  feedbackTaskAdds,
  mentorApplications,
  mentorFeedback,
  mentorProfiles,
  mentorReviews,
  type ApplicationPayload,
  type SuggestedTask,
} from '../db/schema/mentorship';
import { seedId } from './ids';
import type { SeedContext } from './run-seed';
import { STUDENT_EMAIL } from './seed-planner';

const IST_OFFSET_MIN = 330;
const GRID_START_MINUTE = 18 * 60; // 18:00 IST
/** Seeded PAST bookings sit 5 min off the 15-minute grid so they can never collide with a real booking's start. */
const PAST_OFFSET_MINUTE = 5;
const GRID_END_MINUTE = 21 * 60;
const SAMPLE_LINK = 'https://meet.example.com/sample-room';
export const APPLICANT_EMAIL = 'applicant@example.com';
const STUDENT2_EMAIL = 'student2@example.com';

interface MentorSeed {
  key: number;
  email: string;
  headline: string;
  bio: string;
  tags: string[];
  sessionMinutes: number;
  meetingLink: string | null;
  sundayMorning: boolean;
}

const MENTORS: MentorSeed[] = [
  {
    key: 1,
    email: 'mentor1@example.com',
    headline: 'Polity and governance mentor',
    bio: 'Sample profile for demonstration only. Ananya walks through Indian Polity answers and Constitution-based reasoning.',
    tags: ['Polity', 'GS2'],
    sessionMinutes: 30,
    meetingLink: SAMPLE_LINK,
    sundayMorning: false,
  },
  {
    key: 2,
    email: 'mentor2@example.com',
    headline: 'Economy mentor for Prelims and Mains',
    bio: 'Sample profile for demonstration only. Rahul helps with Economy concepts, Budget and Survey reading.',
    tags: ['Economy', 'GS3'],
    sessionMinutes: 45,
    meetingLink: null,
    sundayMorning: false,
  },
  {
    key: 3,
    email: 'mentor3@example.com',
    headline: 'Essay and ethics mentor',
    bio: 'Sample profile for demonstration only. Meera reviews essay structure and ethics case-study answers.',
    tags: ['Essay', 'Ethics', 'GS4'],
    sessionMinutes: 60,
    meetingLink: null,
    sundayMorning: true,
  },
];

interface BookingSeed {
  key: string;
  mentor: number;
  /** Days before `now` (completed) or null for the starting-soon booking. */
  daysAgo: number | null;
  goal: string;
  review?: { stars: number; body: string };
  feedback: boolean;
}

const BOOKINGS: BookingSeed[] = [
  { key: 'soon', mentor: 1, daysAgo: null, goal: 'Review my Polity answer-writing approach', feedback: false },
  {
    key: 'm1-a', mentor: 1, daysAgo: 3, goal: 'Federalism answer structure', feedback: true,
    review: { stars: 5, body: 'Clear, practical advice on structuring answers. Sample review.' },
  },
  {
    key: 'm1-b', mentor: 1, daysAgo: 10, goal: 'Parliament and committees revision plan', feedback: true,
    review: { stars: 4, body: 'Helpful session; I left with a concrete revision plan. Sample review.' },
  },
  {
    key: 'm2-a', mentor: 2, daysAgo: 17, goal: 'Economy: inflation and monetary policy', feedback: true,
    review: { stars: 5, body: 'Made monetary policy click with good examples. Sample review.' },
  },
  { key: 'm3-a', mentor: 3, daysAgo: 6, goal: 'Essay structure feedback', feedback: false },
];

const bookingId = (key: string): string => seedId(`mentor-booking:${key}`);

export function mentorshipIds(): { mentorEmails: string[]; bookings: string[] } {
  return { mentorEmails: MENTORS.map((m) => m.email), bookings: BOOKINGS.map((b) => bookingId(b.key)) };
}

/** 18:05 IST (off the booking grid) on the IST day that is `dayOffset` days from `now`'s IST day, never a Sunday (moved a day earlier). */
function pastGridStart(now: Date, daysAgo: number): Date {
  const ist = new Date(now.getTime() + IST_OFFSET_MIN * 60_000);
  const mk = (off: number) => Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() - off, 0, GRID_START_MINUTE + PAST_OFFSET_MINUTE);
  let off = daysAgo;
  if (new Date(mk(off)).getUTCDay() === 0) off += 1;
  return new Date(mk(off) - IST_OFFSET_MIN * 60_000);
}

export async function seedMentorship(db: Db, ctx: SeedContext): Promise<void> {
  const now = ctx.now ?? new Date();
  const emails = [...MENTORS.map((m) => m.email), STUDENT_EMAIL, STUDENT2_EMAIL, APPLICANT_EMAIL];
  const found = await db.select({ id: users.id, email: users.email }).from(users).where(inArray(sql`lower(${users.email})`, emails));
  const idByEmail = new Map(found.map((u) => [u.email.toLowerCase(), u.id]));
  for (const e of emails) {
    if (!idByEmail.has(e)) throw new Error(`${e}: user not found; run seed-identity first`);
  }
  const uid = (email: string): string => idByEmail.get(email) as string;
  const student = uid(STUDENT_EMAIL);
  const mentorById = new Map(MENTORS.map((m) => [m.key, m]));

  await db.transaction(async (tx) => {
    // New demo accounts skip the onboarding wizard (same mechanism as the seeded student).
    for (const email of emails.filter((e) => e !== STUDENT_EMAIL)) {
      const v = { onboardingStatus: 'completed', onboardingStep: 5, updatedAt: now };
      await tx
        .insert(preparationProfiles)
        .values({ userId: uid(email), ...v })
        .onConflictDoUpdate({ target: preparationProfiles.userId, set: v });
    }

    // Reset one-time rehearsal data on seed-owned bookings (feedback tasks, and feedback/reviews the seed does not define).
    const seededIds = BOOKINGS.map((b) => bookingId(b.key));
    const adds = await tx.select({ taskId: feedbackTaskAdds.taskId }).from(feedbackTaskAdds).where(inArray(feedbackTaskAdds.bookingId, seededIds));
    await tx.delete(feedbackTaskAdds).where(inArray(feedbackTaskAdds.bookingId, seededIds));
    if (adds.length) {
      await tx
        .update(tasks)
        .set({ deletedAt: now, updatedAt: now })
        .where(and(inArray(tasks.id, adds.map((a) => a.taskId)), isNull(tasks.deletedAt)));
    }
    const noFeedback = BOOKINGS.filter((b) => !b.feedback).map((b) => bookingId(b.key));
    const noReview = BOOKINGS.filter((b) => !b.review).map((b) => bookingId(b.key));
    await tx.delete(mentorFeedback).where(inArray(mentorFeedback.bookingId, noFeedback));
    await tx.delete(mentorReviews).where(inArray(mentorReviews.bookingId, noReview));

    for (const m of MENTORS) {
      const userId = uid(m.email);
      const values = {
        headline: m.headline,
        bio: m.bio,
        expertiseTags: m.tags,
        languages: ['English'],
        sessionMinutes: m.sessionMinutes,
        meetingLink: m.meetingLink,
        timezone: 'Asia/Kolkata',
        acceptsNew: true,
        isSample: true,
      };
      await tx
        .insert(mentorProfiles)
        .values({ userId, ...values, approvedAt: now })
        .onConflictDoUpdate({ target: mentorProfiles.userId, set: values });

      const rules = [0, 1, 2, 3, 4, 5].map((weekday) => ({
        id: seedId(`mentor-rule:${m.key}:${weekday}`),
        mentorId: userId,
        weekday,
        startMinute: GRID_START_MINUTE,
        endMinute: GRID_END_MINUTE,
      }));
      if (m.sundayMorning) {
        rules.push({ id: seedId(`mentor-rule:${m.key}:6`), mentorId: userId, weekday: 6, startMinute: 10 * 60, endMinute: 12 * 60 });
      }
      for (const r of rules) {
        await tx.insert(availabilityRules).values(r).onConflictDoUpdate({
          target: availabilityRules.id,
          set: { weekday: r.weekday, startMinute: r.startMinute, endMinute: r.endMinute },
        });
      }
    }

    // One blocked future date for mentor1 (IST date 10 days out).
    const blockDate = new Date(now.getTime() + 10 * 86_400_000 + IST_OFFSET_MIN * 60_000).toISOString().slice(0, 10);
    await tx
      .insert(availabilityBlocks)
      .values({ id: seedId('mentor-block:1'), mentorId: uid('mentor1@example.com'), blockDate })
      .onConflictDoUpdate({ target: availabilityBlocks.id, set: { blockDate } });

    // Move rows first so a moved slot never collides with another seeded row's old time (mentor, start) unique key.
    for (const b of BOOKINGS) {
      const m = mentorById.get(b.mentor) as MentorSeed;
      const mentorId = uid(m.email);
      const startAt = b.daysAgo === null ? new Date(now.getTime() + 5 * 60_000) : pastGridStart(now, b.daysAgo);
      const endAt = new Date(startAt.getTime() + m.sessionMinutes * 60_000);
      const completed = b.daysAgo !== null;
      const values = {
        studentId: student,
        mentorId,
        startAt,
        endAt,
        goal: b.goal,
        status: completed ? ('completed' as const) : ('confirmed' as const),
        completedAt: completed ? new Date(endAt.getTime() + 10 * 60_000) : null,
      };
      const id = bookingId(b.key);
      await tx.insert(bookings).values({ id, ...values }).onConflictDoUpdate({ target: bookings.id, set: values });

      if (b.feedback) {
        const tasks: SuggestedTask[] = [
          { id: seedId(`mentor-task:${b.key}:1`), title: 'Rewrite one answer using the suggested structure', dueDate: null },
          { id: seedId(`mentor-task:${b.key}:2`), title: 'Practise five related questions', dueDate: null },
        ];
        const fb = {
          wentWell: 'Good grasp of the core concepts. Sample feedback.',
          improve: 'Tighten the introduction and add one current example.',
          nextAction: 'Apply the structure to two more answers this week.',
          tasks,
          publishedAt: completed ? new Date(endAt.getTime() + 30 * 60_000) : now,
        };
        await tx.insert(mentorFeedback).values({ bookingId: id, ...fb }).onConflictDoUpdate({ target: mentorFeedback.bookingId, set: fb });
      }
      if (b.review) {
        const rv = { studentId: student, mentorId, stars: b.review.stars, body: b.review.body, status: 'visible' as const };
        await tx.insert(mentorReviews).values({ bookingId: id, ...rv }).onConflictDoUpdate({ target: mentorReviews.bookingId, set: rv });
      }
    }

    const payload: ApplicationPayload = {
      fullName: 'Applicant One',
      headline: 'GS mentor for Geography and Environment',
      background: 'Sample applicant background for the admin approval demo.',
      expertiseTags: ['Geography', 'Environment'],
      languages: ['English', 'Hindi'],
      bio: 'Sample application used to demonstrate admin approval. Not a real mentor.',
      credentials: [{ label: 'Sample credential', link: 'https://example.com/sample-credential' }],
    };
    // The applicant goes back to "pending": one submitted application, no mentor profile, student-only role.
    const applicant = uid(APPLICANT_EMAIL);
    const applicationId = seedId('mentor-application:applicant');
    await tx.delete(mentorApplications).where(and(eq(mentorApplications.userId, applicant), ne(mentorApplications.id, applicationId)));
    const pending = { payload, status: 'submitted' as const, submittedAt: now, reviewNotes: null, reviewedBy: null, reviewedAt: null, updatedAt: now };
    await tx
      .insert(mentorApplications)
      .values({ id: applicationId, userId: applicant, ...pending })
      .onConflictDoUpdate({ target: mentorApplications.id, set: pending });
    const [referenced] = await tx.select({ id: bookings.id }).from(bookings).where(eq(bookings.mentorId, applicant)).limit(1);
    if (!referenced) {
      await tx.delete(availabilityRules).where(eq(availabilityRules.mentorId, applicant));
      await tx.delete(availabilityBlocks).where(eq(availabilityBlocks.mentorId, applicant));
      await tx.delete(mentorProfiles).where(eq(mentorProfiles.userId, applicant));
      await tx.update(users).set({ roles: ['student'] }).where(eq(users.id, applicant));
    }
  });
}
