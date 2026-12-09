import Link from "next/link";
import { formatPeriod } from "@/lib/affairs-format";
import type { DigestSummary } from "@/lib/types";

export function DigestList({ digests }: { digests: DigestSummary[] }) {
  if (digests.length === 0) {
    return (
      <div className="rounded-card border border-border bg-surface p-8 text-center">
        <p className="font-semibold text-text">No digests yet</p>
        <p className="mt-1 text-sm text-muted">Weekly digests appear here once they are published.</p>
      </div>
    );
  }
  return (
    <ul className="flex flex-col gap-2">
      {digests.map((d) => (
        <li key={d.id} className="rounded-card border border-border bg-surface p-4">
          <Link href={`/current-affairs/digests/${d.id}`} className="font-bold text-text hover:underline">
            Weekly digest · {formatPeriod(d.periodStart, d.periodEnd)}
          </Link>
          <p className="text-sm text-muted">{d.articleCount} {d.articleCount === 1 ? "article" : "articles"}</p>
        </li>
      ))}
    </ul>
  );
}
