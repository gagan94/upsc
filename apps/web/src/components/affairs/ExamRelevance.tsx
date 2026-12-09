import type { ArticleDetail } from "@/lib/types";

export function ExamRelevance({ syllabus }: { syllabus: ArticleDetail["syllabus"] }) {
  return (
    <section aria-labelledby="exam-relevance" className="rounded-card border border-border bg-surface p-4">
      <h2 id="exam-relevance" className="text-lg font-bold text-text">Exam relevance</h2>
      {syllabus.length === 0 ? (
        <p className="mt-1 text-sm text-muted">Syllabus mapping is pending for this article.</p>
      ) : (
        <ul className="mt-2 space-y-1 text-sm text-text">
          {syllabus.map((s) => (
            <li key={s.nodeId}>
              <span className="font-semibold">{s.title}</span> · {s.examUse === "prelims" ? "Prelims" : s.examUse === "mains" ? "Mains" : s.examUse}
              <span className="text-muted"> · {s.origin === "keyword" ? "auto-mapped" : s.origin} ({Math.round(s.confidence * 100)}% match)</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
