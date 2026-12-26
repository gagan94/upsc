import { sql } from 'drizzle-orm';
import type { Db } from '../db/db.module';

export interface SubjectRef {
  id: string;
  slug: string;
  title: string;
  /** The subject's own syllabus node. */
  syllabusNodeId: string;
}

/**
 * The subject a syllabus node belongs to: the subject whose node is the node itself or its nearest ancestor.
 * Null for nodes above subject level (exam, paper) and for unknown ids.
 */
export async function subjectOfNode(db: Db, nodeId: string): Promise<SubjectRef | null> {
  return (await subjectsOfNodes(db, [nodeId])).get(nodeId) ?? null;
}

/** Batch version of {@link subjectOfNode}: a map from node id to its subject (nodes without one are absent). */
export async function subjectsOfNodes(db: Db, nodeIds: string[]): Promise<Map<string, SubjectRef>> {
  const ids = [...new Set(nodeIds)];
  const out = new Map<string, SubjectRef>();
  if (!ids.length) return out;
  const result = await db.execute(sql`
    SELECT DISTINCT ON (n.id)
           n.id AS "nodeId", s.id AS "id", s.slug AS "slug", s.title AS "title", s.syllabus_node_id AS "syllabusNodeId"
    FROM catalog.syllabus_nodes n
    JOIN catalog.syllabus_nodes sn ON n.path = sn.path OR n.path LIKE sn.path || '/%'
    JOIN catalog.subjects s ON s.syllabus_node_id = sn.id
    WHERE n.id IN (${sql.join(ids.map((i) => sql`${i}::uuid`), sql`, `)})
    ORDER BY n.id, length(sn.path) DESC
  `);
  for (const r of result.rows as unknown as (SubjectRef & { nodeId: string })[]) {
    out.set(r.nodeId, { id: r.id, slug: r.slug, title: r.title, syllabusNodeId: r.syllabusNodeId });
  }
  return out;
}

