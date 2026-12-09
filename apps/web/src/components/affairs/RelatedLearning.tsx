import Link from "next/link";
import type { ArticleRelated } from "@/lib/types";

export function RelatedLearning({ related }: { related: ArticleRelated | null }) {
  if (!related) return null;
  const { lessons, practice, notes } = related;
  if (!lessons.length && !practice.length && !notes.length) return null;
  const link = "font-semibold text-primary underline";
  return (
    <section aria-labelledby="related-learning" className="rounded-card border border-border bg-surface p-4">
      <h2 id="related-learning" className="text-lg font-bold text-text">Related learning</h2>
      <div className="mt-2 grid gap-3 text-sm sm:grid-cols-3">
        {lessons.length ? (
          <div>
            <h3 className="font-semibold text-text">Lessons</h3>
            <ul>{lessons.map((l) => <li key={l.id}><Link href={l.href} className={link}>{l.title}</Link></li>)}</ul>
          </div>
        ) : null}
        {practice.length ? (
          <div>
            <h3 className="font-semibold text-text">Practice</h3>
            <ul>{practice.map((p) => <li key={p.subjectId}><Link href={p.href} className={link}>Practice MCQs · {p.title}</Link> <span className="text-muted">({p.questionCount})</span></li>)}</ul>
          </div>
        ) : null}
        {notes.length ? (
          <div>
            <h3 className="font-semibold text-text">My notes</h3>
            <ul>{notes.map((n) => <li key={n.id}><Link href={`/notes/${n.id}`} className={link}>{n.title || "Untitled"}</Link></li>)}</ul>
          </div>
        ) : null}
      </div>
    </section>
  );
}
