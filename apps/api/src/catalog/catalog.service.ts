import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { EntitlementsService } from '../billing/entitlements.service';
import type { FeatureKey } from '../billing/feature-keys';
import { AppError } from '../common/errors';
import { DB, Db } from '../db/db.module';
import { activities, lessons, modules, subjects, syllabusNodes } from '../db/schema';
import { lessonStates, NOT_STARTED, type LessonState } from '../learn/progress';
import { loadLessonForSource } from '../notes/lesson-source';
import { lessonSections } from './lesson-text';

export interface SubjectSummary {
  id: string;
  slug: string;
  title: string;
  gsPaper: string;
  /** The catalog.syllabus_nodes id this subject maps to — use it wherever an API expects `subjectNodeId`. */
  syllabusNodeId: string;
  moduleCount: number;
  lessonCount: number;
}

export interface SyllabusNodeSummary {
  id: string;
  slug: string;
  title: string;
  paper: string;
  examStage: string;
  level: number;
  parentId: string | null;
}

export interface PlanSubject {
  slug: string;
  title: string;
  syllabusNodeId: string;
}

@Injectable()
export class CatalogService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly entitlements: EntitlementsService,
  ) {}

  /** Published subjects with module/lesson counts, in a single aggregate query. */
  async listSubjects(): Promise<SubjectSummary[]> {
    const result = await this.db.execute(sql`
      SELECT s.id, s.slug, s.title, s.gs_paper AS "gsPaper", s.syllabus_node_id AS "syllabusNodeId",
             COUNT(DISTINCT m.id)::int AS "moduleCount",
             COUNT(DISTINCT l.activity_id)::int AS "lessonCount"
      FROM catalog.subjects s
      LEFT JOIN catalog.modules m ON m.subject_id = s.id AND m.status = 'published'
      LEFT JOIN catalog.activities a
        ON a.module_id = m.id AND a.type = 'lesson' AND a.status = 'published'
      LEFT JOIN catalog.lessons l ON l.activity_id = a.id
      WHERE s.status = 'published'
      GROUP BY s.id
      ORDER BY s."order", s.title
    `);
    return result.rows as unknown as SubjectSummary[];
  }

  /** Published subjects (slug, title, syllabus node), in catalog order; optionally only the given slugs. */
  async findBySlugs(slugs?: string[]): Promise<PlanSubject[]> {
    const rows = await this.db
      .select({ slug: subjects.slug, title: subjects.title, syllabusNodeId: subjects.syllabusNodeId })
      .from(subjects)
      .where(slugs ? and(eq(subjects.status, 'published'), inArray(subjects.slug, slugs)) : eq(subjects.status, 'published'))
      .orderBy(asc(subjects.order), asc(subjects.title));
    return rows;
  }

  /** All published syllabus nodes (for admin pickers), ordered by stage, level, order, title. */
  async listPublishedSyllabusNodes(): Promise<SyllabusNodeSummary[]> {
    return this.db
      .select({
        id: syllabusNodes.id,
        slug: syllabusNodes.slug,
        title: syllabusNodes.title,
        paper: syllabusNodes.paper,
        examStage: syllabusNodes.examStage,
        level: syllabusNodes.level,
        parentId: syllabusNodes.parentId,
      })
      .from(syllabusNodes)
      .where(eq(syllabusNodes.status, 'published'))
      .orderBy(asc(syllabusNodes.examStage), asc(syllabusNodes.level), asc(syllabusNodes.order), asc(syllabusNodes.title));
  }

  /** A published subject with its published modules and lessons (titles only), or 404. */
  async subjectDetail(slug: string, userId: string) {
    const [s] = await this.db
      .select({
        id: subjects.id,
        slug: subjects.slug,
        title: subjects.title,
        description: subjects.description,
        gsPaper: subjects.gsPaper,
        entitlementKey: subjects.entitlementKey,
      })
      .from(subjects)
      .where(and(eq(subjects.slug, slug), eq(subjects.status, 'published')));
    if (!s) throw new AppError(404, 'not_found', 'Subject not found');
    const locked = await this.isLocked(userId, s.entitlementKey);
    const rows = await this.db
      .select({
        moduleId: modules.id,
        moduleTitle: modules.title,
        moduleSummary: modules.summary,
        id: activities.id,
        title: activities.title,
        estMinutes: activities.estMinutes,
      })
      .from(modules)
      .innerJoin(activities, and(eq(activities.moduleId, modules.id), eq(activities.type, 'lesson'), eq(activities.status, 'published')))
      .innerJoin(lessons, eq(lessons.activityId, activities.id))
      .where(and(eq(modules.subjectId, s.id), eq(modules.status, 'published')))
      .orderBy(asc(modules.order), asc(activities.order));
    const states = await lessonStates(this.db, userId, rows.map((r) => r.id));
    const mods: { id: string; title: string; summary: string; lessons: ({ id: string; title: string; estMinutes: number | null } & LessonState)[] }[] = [];
    for (const r of rows) {
      let m = mods.find((x) => x.id === r.moduleId);
      if (!m) mods.push((m = { id: r.moduleId, title: r.moduleTitle, summary: r.moduleSummary, lessons: [] }));
      m.lessons.push({ id: r.id, title: r.title, estMinutes: r.estMinutes, ...(states.get(r.id) ?? NOT_STARTED) });
    }
    return { subject: { id: s.id, slug: s.slug, title: s.title, description: s.description, gsPaper: s.gsPaper, locked }, modules: mods };
  }

  /** One published lesson to read: its blocks (with their index, which saved passages point at) and where it sits. 404 / 402 as for saving. */
  async lessonDetail(activityId: string, userId: string) {
    const lesson = await loadLessonForSource(this.db, activityId);
    if (!lesson) throw new AppError(404, 'not_found', 'Lesson not found');
    if (await this.isLocked(userId, lesson.subject.entitlementKey)) throw new AppError(402, 'entitlement_required', 'This lesson is not part of your plan');
    const [row] = await this.db.select({ summary: lessons.summary }).from(lessons).where(eq(lessons.activityId, activityId));
    // Neighbouring lessons of the same module, for Previous / Next.
    const [me] = await this.db.select({ moduleId: activities.moduleId, order: activities.order }).from(activities).where(eq(activities.id, activityId));
    const siblings = await this.db
      .select({ id: activities.id, title: activities.title })
      .from(activities)
      .innerJoin(lessons, eq(lessons.activityId, activities.id))
      .where(and(eq(activities.moduleId, me.moduleId), eq(activities.type, 'lesson'), eq(activities.status, 'published')))
      .orderBy(asc(activities.order));
    const at = siblings.findIndex((x) => x.id === activityId);
    const state = (await lessonStates(this.db, userId, [activityId])).get(activityId) ?? NOT_STARTED;
    return {
      lesson: {
        id: lesson.id,
        title: lesson.title,
        summary: row?.summary ?? '',
        subject: { id: lesson.subject.syllabusNodeId, slug: lesson.subject.slug, title: lesson.subject.title },
        module: lesson.module,
        topic: lesson.topic,
        progress: state,
        blocks: lesson.blocks.map((b, index) => ({ ...(b as object), index })),
        sections: lessonSections(lesson.blocks).map((s) => ({ index: s.index, heading: s.heading })),
        previous: at > 0 ? siblings[at - 1] : null,
        next: at >= 0 && at < siblings.length - 1 ? siblings[at + 1] : null,
      },
    };
  }

  private async isLocked(userId: string, key: string | null): Promise<boolean> {
    if (!key) return false;
    const r = await this.entitlements.check(userId, key as FeatureKey, 0);
    return !r.allowed;
  }
}
