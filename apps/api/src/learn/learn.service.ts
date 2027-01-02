import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, sql } from 'drizzle-orm';
import { EntitlementsService } from '../billing/entitlements.service';
import type { FeatureKey } from '../billing/feature-keys';
import { lessonSections } from '../catalog/lesson-text';
import { AppError } from '../common/errors';
import { DB, Db } from '../db/db.module';
import { activities, lessons, modules, subjects } from '../db/schema';
import { lessonProgress } from '../db/schema/learn';
import { loadLessonForSource } from '../notes/lesson-source';
import { startOfLocalDay } from '../revision/time';
import { lessonStates, NOT_STARTED, type LessonState } from './progress';

/** Published lessons of published modules and subjects: what counts towards progress. */
const PUBLISHED_LESSONS = sql`
  catalog.activities a
  JOIN catalog.lessons l ON l.activity_id = a.id
  JOIN catalog.modules m ON m.id = a.module_id AND m.status = 'published'
  JOIN catalog.subjects s ON s.id = m.subject_id AND s.status = 'published'`;

@Injectable()
export class LearnService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly entitlements: EntitlementsService,
  ) {}

  /** The lesson to pick up again, and how many lessons of each subject are done. */
  async summary(userId: string) {
    const counts = await this.db.execute(sql`
      SELECT s.id AS "subjectId",
             COUNT(*) FILTER (WHERE p.status = 'completed')::int AS completed,
             COUNT(p.activity_id)::int AS started,
             COUNT(*)::int AS total
      FROM ${PUBLISHED_LESSONS}
      LEFT JOIN learn.lesson_progress p ON p.activity_id = a.id AND p.user_id = ${userId}
      WHERE a.type = 'lesson' AND a.status = 'published'
      GROUP BY s.id
      ORDER BY s."order", s.title`);
    const recent = await this.db.execute(sql`
      SELECT a.id AS "lessonId", a.title, s.title AS subject, m.title AS module, p.progress_pct AS pct, p.last_section AS section
      FROM ${PUBLISHED_LESSONS}
      JOIN learn.lesson_progress p ON p.activity_id = a.id AND p.user_id = ${userId} AND p.status = 'in_progress'
      WHERE a.type = 'lesson' AND a.status = 'published'
      ORDER BY p.updated_at DESC
      LIMIT 1`);
    return { continue: recent.rows[0] ?? null, subjects: counts.rows };
  }

  /**
   * Records that the student reached a section. Progress only ever grows, and reading alone never shows 100%:
   * the last step is marking the lesson complete.
   */
  async read(userId: string, activityId: string, section: number): Promise<LessonState> {
    const total = await this.sectionCount(userId, activityId);
    if (section >= total) throw new AppError(400, 'validation_failed', 'section: this lesson has no such section');
    // One statement, so two devices reading at once cannot lose each other's sections.
    const seen = sql`(SELECT COALESCE(array_agg(DISTINCT x ORDER BY x), '{}') FROM unnest(learn.lesson_progress.sections_seen || ${section}::int) AS x)`;
    const [row] = await this.db
      .insert(lessonProgress)
      .values({ userId, activityId, sectionsSeen: [section], lastSection: section, progressPct: Math.round(100 / (total + 1)) })
      .onConflictDoUpdate({
        target: [lessonProgress.userId, lessonProgress.activityId],
        set: {
          sectionsSeen: seen,
          lastSection: section,
          progressPct: sql`GREATEST(learn.lesson_progress.progress_pct, LEAST(100, ROUND(100.0 * cardinality(${seen}) / ${total + 1})::int))`,
          updatedAt: new Date(),
        },
      })
      .returning();
    return { status: row.status, pct: row.progressPct, lastSection: row.lastSection };
  }

  async complete(userId: string, activityId: string): Promise<LessonState> {
    await this.sectionCount(userId, activityId);
    const now = new Date();
    const [row] = await this.db
      .insert(lessonProgress)
      .values({ userId, activityId, status: 'completed', progressPct: 100, completedAt: now })
      .onConflictDoUpdate({
        target: [lessonProgress.userId, lessonProgress.activityId],
        set: { status: 'completed', progressPct: 100, completedAt: sql`COALESCE(learn.lesson_progress.completed_at, ${now.toISOString()}::timestamptz)`, updatedAt: now },
      })
      .returning();
    return { status: row.status, pct: row.progressPct, lastSection: row.lastSection };
  }

  /** A module at a glance: each lesson's state and its revision cards, and where to go next. */
  async recap(userId: string, moduleId: string, tz: string, now = new Date()) {
    // "Due" means the same as on the Revision page: by the end of the student's day.
    const tomorrow = startOfLocalDay(now, tz, 1);
    const [m] = await this.db
      .select({ id: modules.id, title: modules.title, order: modules.order, subjectId: subjects.id, slug: subjects.slug, subjectTitle: subjects.title, node: subjects.syllabusNodeId })
      .from(modules)
      .innerJoin(subjects, and(eq(subjects.id, modules.subjectId), eq(subjects.status, 'published')))
      .where(and(eq(modules.id, moduleId), eq(modules.status, 'published')));
    if (!m) throw new AppError(404, 'not_found', 'Module not found');
    const rows = await this.lessonsOfSubject(m.subjectId);
    const mine = rows.filter((r) => r.moduleId === m.id);
    const states = await lessonStates(this.db, userId, mine.map((r) => r.id));
    const counts = await this.db.execute(sql`
      SELECT c.source_ref->>'parentId' AS "lessonId",
             COUNT(*)::int AS cards,
             COUNT(*) FILTER (WHERE cs.due_at < ${tomorrow.toISOString()}::timestamptz AND c.state <> 'suspended')::int AS due
      FROM revision.cards c
      LEFT JOIN revision.card_schedule cs ON cs.card_id = c.id
      WHERE c.user_id = ${userId} AND c.source_type = 'lesson' AND c.deleted_at IS NULL AND c.state <> 'archived'
      GROUP BY 1`);
    const byLesson = new Map((counts.rows as { lessonId: string; cards: number; due: number }[]).map((r) => [r.lessonId, r]));
    const list = mine.map((r) => {
      const s = states.get(r.id) ?? NOT_STARTED;
      const c = byLesson.get(r.id);
      return { id: r.id, title: r.title, status: s.status, pct: s.pct, cards: c?.cards ?? 0, due: c?.due ?? 0 };
    });
    const next = rows.find((r) => r.moduleOrder > m.order);
    return {
      module: { id: m.id, title: m.title },
      subject: { slug: m.slug, title: m.subjectTitle, syllabusNodeId: m.node },
      lessons: list,
      completed: list.filter((l) => l.status === 'completed').length,
      total: list.length,
      revision: { cards: list.reduce((n, l) => n + l.cards, 0), due: list.reduce((n, l) => n + l.due, 0) },
      nextModule: next ? { id: next.moduleId, title: next.moduleTitle, firstLessonId: next.id } : null,
    };
  }

  private lessonsOfSubject(subjectId: string) {
    return this.db
      .select({ id: activities.id, title: activities.title, moduleId: modules.id, moduleTitle: modules.title, moduleOrder: modules.order })
      .from(modules)
      .innerJoin(activities, and(eq(activities.moduleId, modules.id), eq(activities.type, 'lesson'), eq(activities.status, 'published')))
      .innerJoin(lessons, eq(lessons.activityId, activities.id))
      .where(and(eq(modules.subjectId, subjectId), eq(modules.status, 'published')))
      .orderBy(asc(modules.order), asc(activities.order));
  }

  /** 404 / 402 as for reading the lesson; returns how many sections it has (at least one). */
  private async sectionCount(userId: string, activityId: string): Promise<number> {
    const lesson = await loadLessonForSource(this.db, activityId);
    if (!lesson) throw new AppError(404, 'not_found', 'Lesson not found');
    const key = lesson.subject.entitlementKey;
    if (key && !(await this.entitlements.check(userId, key as FeatureKey, 0)).allowed)
      throw new AppError(402, 'entitlement_required', 'This lesson is not part of your plan');
    return Math.max(1, lessonSections(lesson.blocks).length);
  }
}
