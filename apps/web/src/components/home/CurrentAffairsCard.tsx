import Link from "next/link";
import { ExamChips } from "@/components/affairs/ExamChips";
import { SourceBadge } from "@/components/affairs/SourceBadge";
import type { ArticleCard } from "@/lib/types";
import { HomeCard } from "./HomeCard";

export interface AffairsHome {
  articles: ArticleCard[];
  pickedForFocus: boolean;
}

/** Up to three of today's articles from `GET /affairs/home`; `data` is null when that request failed. */
export function CurrentAffairsCard({ data }: { data: AffairsHome | null }) {
  return (
    <HomeCard id="ca-heading" title="Today's current affairs">
      {data === null ? (
        <p role="alert" className="text-sm text-muted">We couldn&apos;t load today&apos;s articles. <Link href="/current-affairs" className="font-semibold text-primary underline">Open Current Affairs</Link></p>
      ) : data.articles.length === 0 ? (
        <p className="text-sm text-muted">No articles yet today</p>
      ) : (
        <>
          {data.pickedForFocus ? <p className="mb-2 text-xs font-semibold text-muted">Picked for your focus subjects</p> : null}
          <ul className="flex flex-col gap-3 text-sm">
            {data.articles.map((a) => (
              <li key={a.id} className="flex flex-col gap-1">
                <span className="font-semibold text-text">{a.title}</span>
                <span className="flex flex-wrap items-center gap-2 text-xs text-muted">
                  <SourceBadge source={a.source} />
                  <span>{a.readMinutes} min read</span>
                  <ExamChips gsPapers={a.gsPapers} examUse={[]} />
                  <Link href={`/current-affairs/${a.id}`} className="ml-auto font-semibold text-primary underline">
                    Read<span className="sr-only"> {a.title}</span>
                  </Link>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      <Link href="/current-affairs" className="mt-3 inline-block text-sm font-semibold text-primary underline">View all</Link>
    </HomeCard>
  );
}
