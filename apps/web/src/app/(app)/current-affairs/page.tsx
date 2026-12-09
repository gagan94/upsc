import { AffairsTabs } from "@/components/affairs/AffairsTabs";
import { ArchiveView } from "@/components/affairs/ArchiveView";
import { DigestList } from "@/components/affairs/DigestList";
import { FeedFilters } from "@/components/affairs/FeedFilters";
import { FeedList } from "@/components/affairs/FeedList";
import { ErrorPanel } from "@/components/ErrorPanel";
import { loadOrNull } from "@/components/settings/SettingsPage";
import { affairsQueryString, feedApiPath, parseAffairsQuery } from "@/lib/affairs-views";
import { serverApi } from "@/lib/server-api";
import type { DigestSummary, FeedResponse } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function CurrentAffairsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const query = parseAffairsQuery(await searchParams);
  if (query.tab === "digests") {
    const digests = await loadOrNull<{ digests: DigestSummary[] }>(() => serverApi("/affairs/digests"));
    return (
      <div className="flex flex-col gap-4">
        <h1 className="text-2xl font-bold text-text">Current Affairs</h1>
        <AffairsTabs active="digests" />
        {digests === null ? <ErrorPanel embedded title="We couldn't load digests" /> : <DigestList digests={digests.digests} />}
      </div>
    );
  }
  const feed = await loadOrNull<FeedResponse>(() => serverApi<FeedResponse>(feedApiPath(query)));
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-bold text-text">Current Affairs</h1>
      <AffairsTabs active={query.tab} />
      {feed === null ? (
        <ErrorPanel embedded title="We couldn't load current affairs" />
      ) : (
        <>
          <FeedFilters query={query} showDate={query.tab === "today"} />
          {query.tab === "archive" ? (
            <ArchiveView key={affairsQueryString(query)} initial={feed} query={query} />
          ) : (
            <FeedList key={affairsQueryString(query)} initial={feed} query={query} />
          )}
        </>
      )}
    </div>
  );
}
