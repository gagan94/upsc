import { eq } from 'drizzle-orm';
import { createTestDb } from '../../test/db';
import type { Db } from '../db/db.module';
import { activities, lessons, modules, subjects, syllabusNodes } from '../db/schema';
import { FakeAuthAdmin } from '../seed/auth-admin';
import { seedCatalog } from '../seed/seed-catalog';
import { subjectOfNode, subjectsOfNodes } from './syllabus';

jest.setTimeout(60000);

describe('lesson topics', () => {
  let db: Db;
  let close: () => Promise<void>;
  const ctx = { demoPassword: 'x', authAdmin: new FakeAuthAdmin() };

  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    await seedCatalog(db, ctx);
  });
  afterAll(() => close());

  it('gives every seeded lesson a topic node (level 5) under a unit (level 4) under its subject node', async () => {
    const rows = await db
      .select({ a: activities, m: modules, s: subjects })
      .from(lessons)
      .innerJoin(activities, eq(activities.id, lessons.activityId))
      .innerJoin(modules, eq(modules.id, activities.moduleId))
      .innerJoin(subjects, eq(subjects.id, modules.subjectId));
    expect(rows.length).toBeGreaterThanOrEqual(15);
    for (const { a, m, s } of rows) {
      expect(a.syllabusNodeId).not.toBeNull();
      const [topic] = await db.select().from(syllabusNodes).where(eq(syllabusNodes.id, a.syllabusNodeId as string));
      expect(topic.level).toBe(5);
      expect(topic.status).toBe('sample');
      expect(topic.title).toBe(a.title);
      const [unit] = await db.select().from(syllabusNodes).where(eq(syllabusNodes.id, topic.parentId as string));
      expect(unit.level).toBe(4);
      expect(unit.title).toBe(m.title);
      expect(unit.parentId).toBe(s.syllabusNodeId);
    }
  });

  it('seeding twice changes nothing', async () => {
    const before = await db.select().from(syllabusNodes);
    await seedCatalog(db, ctx);
    const after = await db.select().from(syllabusNodes);
    expect(after).toHaveLength(before.length);
  });

  it('resolves the subject of a topic, a unit and a subject node; null above subject level', async () => {
    const [row] = await db
      .select({ a: activities, s: subjects })
      .from(lessons)
      .innerJoin(activities, eq(activities.id, lessons.activityId))
      .innerJoin(modules, eq(modules.id, activities.moduleId))
      .innerJoin(subjects, eq(subjects.id, modules.subjectId))
      .limit(1);
    const topicId = row.a.syllabusNodeId as string;
    const [topic] = await db.select().from(syllabusNodes).where(eq(syllabusNodes.id, topicId));
    expect((await subjectOfNode(db, topicId))?.slug).toBe(row.s.slug);
    expect((await subjectOfNode(db, topic.parentId as string))?.slug).toBe(row.s.slug);
    expect((await subjectOfNode(db, row.s.syllabusNodeId))?.slug).toBe(row.s.slug);
    const [paper] = await db.select().from(syllabusNodes).where(eq(syllabusNodes.slug, 'prelims-gs-1'));
    expect(await subjectOfNode(db, paper.id)).toBeNull();
    expect(await subjectOfNode(db, '00000000-0000-7000-8000-000000000000')).toBeNull();
  });

  it('resolves many nodes at once', async () => {
    const all = await db.select({ id: activities.syllabusNodeId }).from(activities);
    const ids = all.map((r) => r.id).filter((x): x is string => !!x);
    const map = await subjectsOfNodes(db, ids);
    expect(map.size).toBe(new Set(ids).size);
    for (const v of map.values()) expect(v.title.length).toBeGreaterThan(0);
  });
});
