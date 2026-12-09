import { INestApplication } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import { signTestToken } from '../../test/tokens';
import type { Db } from '../db/db.module';
import { newId } from '../db/ids';
import { articleSyllabusMap, articles, syllabusNodes, userArticleState, users } from '../db/schema';

export type Verb = 'get' | 'post' | 'patch' | 'put' | 'delete';

export const caller = (app: INestApplication) => async (method: Verb, path: string, sub?: string, body?: object): Promise<request.Response> => {
  let r = request(app.getHttpServer())[method](`/api/v1${path}`);
  if (sub) r = r.set('Authorization', `Bearer ${await signTestToken({ sub, email: `${sub}@example.com` })}`);
  return body ? r.send(body) : r;
};

export const userIdOf = async (db: Db, sub: string) => (await db.select().from(users).where(eq(users.authSubject, sub)))[0].id;

export async function addArticle(db: Db, over: Partial<typeof articles.$inferInsert> & { slug?: string } = {}): Promise<string> {
  const id = newId();
  const { slug, ...rest } = over;
  const blocks = [
    { id: 'b1', type: 'paragraph' as const, text: 'The Finance Commission recommends transfers to states.' },
    { id: 'b2', type: 'paragraph' as const, text: 'Federal sharing of taxes is a constitutional design.' },
  ];
  await db.insert(articles).values({
    id,
    source: 'pib',
    sourceArticleId: `a-${id}`,
    title: 'Finance Commission report',
    publishedAt: new Date(),
    summary: 'About transfers',
    brief: 'About transfers',
    bodyBlocks: blocks,
    bodyText: blocks.map((b) => b.text).join('\n\n'),
    redistributionAllowed: true,
    status: 'published',
    gsPapers: ['GS2'],
    examUse: ['mains'],
    isSample: true,
    verificationStatus: 'platform_sample',
    ...rest,
  });
  if (slug) {
    const [n] = await db.select().from(syllabusNodes).where(eq(syllabusNodes.slug, slug));
    await db.update(articles).set({ subjectIds: [n.id] }).where(eq(articles.id, id));
    await db.insert(articleSyllabusMap).values({ articleId: id, syllabusNodeId: n.id, examUse: 'mains', confidence: 1, origin: 'rule' });
  }
  return id;
}

export const setState = (db: Db, userId: string, articleId: string, v: Partial<typeof userArticleState.$inferInsert>) =>
  db.insert(userArticleState).values({ userId, articleId, ...v }).onConflictDoUpdate({ target: [userArticleState.userId, userArticleState.articleId], set: v });
