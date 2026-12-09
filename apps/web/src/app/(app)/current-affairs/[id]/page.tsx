import { notFound } from "next/navigation";
import { Reader } from "@/components/affairs/Reader";
import { ErrorPanel } from "@/components/ErrorPanel";
import { ApiError } from "@/lib/api";
import { serverApi } from "@/lib/server-api";
import type { ArticleDetail, ArticleRelated } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function ArticlePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const path = `/affairs/articles/${encodeURIComponent(id)}`;
  try {
    const { article } = await serverApi<{ article: ArticleDetail }>(path);
    const related = article.retracted ? null : await serverApi<ArticleRelated>(`${path}/related`).catch(() => null);
    return <Reader key={article.id} article={article} related={related} />;
  } catch (e) {
    if (e instanceof ApiError && (e.status === 404 || e.status === 400)) notFound();
    return <ErrorPanel embedded title="We couldn't load this article" />;
  }
}
