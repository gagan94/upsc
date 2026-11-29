import { eq, sql } from 'drizzle-orm';
import type { Db } from '../db/db.module';
import { profiles, users } from '../db/schema';
import type { SeedContext } from './run-seed';
import { seedId } from './ids';

export const DEMO_USERS = [
  { email: 'student@example.com', name: 'Vinayaka', roles: ['student'] },
  { email: 'admin@example.com', name: 'Admin', roles: ['admin'] },
  { email: 'newstudent@example.com', name: 'New Student', roles: ['student'] },
  { email: 'mentor1@example.com', name: 'Ananya Sharma', roles: ['student', 'mentor'] },
  { email: 'mentor2@example.com', name: 'Rahul Menon', roles: ['student', 'mentor'] },
  { email: 'mentor3@example.com', name: 'Meera Iyer', roles: ['student', 'mentor'] },
  { email: 'student2@example.com', name: 'Second Student', roles: ['student'] },
  { email: 'applicant@example.com', name: 'Applicant One', roles: ['student'] },
] as const;

export async function seedIdentity(db: Db, ctx: SeedContext): Promise<void> {
  // Resolve every auth account first: if any is refused (e.g. not created by the seed), nothing is written.
  const subjects: string[] = [];
  for (const u of DEMO_USERS) {
    subjects.push((await ctx.authAdmin.ensureUser({ email: u.email, password: ctx.demoPassword, name: u.name })).subject);
  }
  for (const [n, u] of DEMO_USERS.entries()) {
    const subject = subjects[n];
    // A row may already exist (e.g. provisioned at first login) under a different id: update it in place.
    const [existing] = await db
      .select({ id: users.id })
      .from(users)
      .where(sql`lower(${users.email}) = ${u.email} or (${users.authProvider} = 'supabase' and ${users.authSubject} = ${subject})`);
    const id = existing?.id ?? seedId(`user:${u.email}`);
    const values = { authProvider: 'supabase', authSubject: subject, email: u.email, name: u.name, roles: [...u.roles] };
    await db.insert(users).values({ id, ...values }).onConflictDoUpdate({ target: users.id, set: values });
    await db
      .insert(profiles)
      .values({ userId: id, displayName: u.name })
      .onConflictDoUpdate({ target: profiles.userId, set: { displayName: u.name } });
  }
}
