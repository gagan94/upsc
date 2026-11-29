import { INestApplication } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import { createTestApp } from '../../test/app';
import { signTestToken, TEST_JWT_SECRET, TEST_SUPABASE_URL } from '../../test/tokens';
import type { Db } from '../db/db.module';
import { users } from '../db/schema';
import { mentorProfiles } from '../db/schema/mentorship';
import type { SeedContext } from '../seed/run-seed';
import { seedBilling } from '../seed/seed-billing';

jest.setTimeout(30000);

const COMPLETE = {
  fullName: 'Asha Rao',
  headline: 'Ex-IAS, GS and Ethics mentor',
  background: 'Cleared UPSC CSE in 2019 with AIR 42; mentoring since.',
  expertiseTags: ['GS2', 'Ethics'],
  languages: ['English', 'Hindi'],
  bio: 'I help aspirants build answer-writing discipline and a sustainable plan.',
};

describe('mentor applications', () => {
  let app: INestApplication;
  let db: Db;
  let close: () => Promise<void>;

  beforeAll(async () => {
    ({ app, db, close } = await createTestApp({
      config: { supabase: { url: TEST_SUPABASE_URL, jwtSecret: TEST_JWT_SECRET } },
    }));
    await seedBilling(db, {} as SeedContext);
  });
  afterAll(() => close());

  const call = async (method: 'get' | 'post' | 'put', path: string, sub?: string, body?: object) => {
    let r = request(app.getHttpServer())[method](`/api/v1${path}`);
    if (sub) r = r.set('Authorization', `Bearer ${await signTestToken({ sub, email: `${sub}@example.com` })}`);
    return body ? r.send(body) : r;
  };
  const makeAdmin = async (sub: string) => {
    await call('get', '/me', sub);
    await db.update(users).set({ roles: ['student', 'admin'] }).where(eq(users.authSubject, sub));
  };
  const userId = async (sub: string) =>
    (await db.select({ id: users.id }).from(users).where(eq(users.authSubject, sub)))[0].id;
  const submitted = async (sub: string) => {
    expect((await call('put', '/mentor/application', sub, COMPLETE)).status).toBe(200);
    const r = await call('post', '/mentor/application/submit', sub);
    expect(r.status).toBe(200);
    return r.body.application as { id: string; status: string };
  };

  it('401 unauthenticated', async () => {
    expect((await call('get', '/mentor/application')).status).toBe(401);
  });

  it('no application yet returns null', async () => {
    const r = await call('get', '/mentor/application', 'm-none');
    expect(r.status).toBe(200);
    expect(r.body.application).toBeNull();
  });

  it('draft save then submit with missing bio is 400; complete submit works; second submit 409', async () => {
    const { bio: _bio, ...noBio } = COMPLETE;
    const d = await call('put', '/mentor/application', 'm-a', noBio);
    expect(d.status).toBe(200);
    expect(d.body.application.status).toBe('draft');
    expect((await call('post', '/mentor/application/submit', 'm-a')).status).toBe(400);
    expect((await call('put', '/mentor/application', 'm-a', { bio: COMPLETE.bio })).status).toBe(200);
    const s = await call('post', '/mentor/application/submit', 'm-a');
    expect(s.status).toBe(200);
    expect(s.body.application.status).toBe('submitted');
    expect(s.body.application.submittedAt).toEqual(expect.any(String));
    expect((await call('post', '/mentor/application/submit', 'm-a')).status).toBe(409);
    const mine = await call('get', '/mentor/application', 'm-a');
    expect(mine.body.application.payload.fullName).toBe('Asha Rao');
  });

  it('admin lists applications; student gets 403 on admin routes', async () => {
    await makeAdmin('adm-1');
    const app1 = await submitted('m-list');
    const list = await call('get', '/admin/mentors/applications?status=submitted', 'adm-1');
    expect(list.status).toBe(200);
    const row = list.body.applications.find((a: { id: string }) => a.id === app1.id);
    expect(row).toMatchObject({ status: 'submitted', applicantEmail: 'm-list@example.com' });
    expect(row.payload.fullName).toBe('Asha Rao');
    expect((await call('get', '/admin/mentors/applications', 'm-list')).status).toBe(403);
    expect((await call('post', `/admin/mentors/applications/${app1.id}/approve`, 'm-list')).status).toBe(403);
    expect((await call('post', `/admin/mentors/applications/${app1.id}/reject`, 'm-list', { reason: 'x' })).status).toBe(403);
  });

  it('unfiltered admin list never returns drafts', async () => {
    await makeAdmin('adm-d');
    expect((await call('put', '/mentor/application', 'm-draftonly', COMPLETE)).status).toBe(200);
    const list = await call('get', '/admin/mentors/applications', 'adm-d');
    expect(list.status).toBe(200);
    expect(list.body.applications.some((a: { status: string }) => a.status === 'draft')).toBe(false);
  });

  it('approve grants mentor immediately, creates a profile, and is idempotent', async () => {
    await makeAdmin('adm-2');
    const a = await submitted('m-appr');
    const r = await call('post', `/admin/mentors/applications/${a.id}/approve`, 'adm-2');
    expect(r.status).toBe(200);
    expect((await call('get', '/mentor/application', 'm-appr')).body.application.status).toBe('approved');
    const me = await call('get', '/me', 'm-appr');
    expect(me.body.user.roles).toContain('mentor');
    const uid = await userId('m-appr');
    const prof = await db.select().from(mentorProfiles).where(eq(mentorProfiles.userId, uid));
    expect(prof).toHaveLength(1);
    expect(prof[0]).toMatchObject({ headline: COMPLETE.headline, bio: COMPLETE.bio, expertiseTags: COMPLETE.expertiseTags });
    expect((await call('post', `/admin/mentors/applications/${a.id}/approve`, 'adm-2')).status).toBe(200);
    const roles = (await db.select({ r: users.roles }).from(users).where(eq(users.id, uid)))[0].r;
    expect(roles.filter((x) => x === 'mentor')).toHaveLength(1);
    // an existing mentor cannot start a new application
    expect((await call('put', '/mentor/application', 'm-appr', COMPLETE)).status).toBe(409);
  });

  it('approve/reject on a draft is 409; unknown id is 404', async () => {
    await makeAdmin('adm-3');
    await call('put', '/mentor/application', 'm-draft', COMPLETE);
    const id = (await call('get', '/mentor/application', 'm-draft')).body.application.id;
    expect((await call('post', `/admin/mentors/applications/${id}/approve`, 'adm-3')).body.error.code).toBe('invalid_state');
    expect((await call('post', `/admin/mentors/applications/${id}/reject`, 'adm-3', { reason: 'no' })).status).toBe(409);
    expect((await call('post', `/admin/mentors/applications/00000000-0000-7000-8000-000000000000/approve`, 'adm-3')).status).toBe(404);
  });

  it('reject needs a reason; rejected applicant can re-apply', async () => {
    await makeAdmin('adm-4');
    const a = await submitted('m-rej');
    expect((await call('post', `/admin/mentors/applications/${a.id}/reject`, 'adm-4', {})).status).toBe(400);
    expect((await call('post', `/admin/mentors/applications/${a.id}/reject`, 'adm-4', { reason: '' })).status).toBe(400);
    expect((await call('post', `/admin/mentors/applications/${a.id}/reject`, 'adm-4', { reason: 'Need more detail' })).status).toBe(200);
    const mine = await call('get', '/mentor/application', 'm-rej');
    expect(mine.body.application).toMatchObject({ status: 'rejected', reviewNotes: 'Need more detail' });
    const again = await call('put', '/mentor/application', 'm-rej', { bio: `${COMPLETE.bio} Updated.` });
    expect(again.status).toBe(200);
    expect(again.body.application.status).toBe('draft');
    expect(again.body.application.id).not.toBe(a.id);
    expect((await call('post', '/mentor/application/submit', 'm-rej')).status).toBe(200);
  });

  it("user B cannot read user A's application", async () => {
    await call('put', '/mentor/application', 'm-priv-a', COMPLETE);
    const b = await call('get', '/mentor/application', 'm-priv-b');
    expect(b.body.application).toBeNull();
  });
});
