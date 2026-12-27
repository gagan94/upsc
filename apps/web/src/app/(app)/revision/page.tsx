import { ErrorPanel } from "@/components/ErrorPanel";
import { RevisionOverview } from "@/components/revision/RevisionOverview";
import { loadOrNull } from "@/components/settings/SettingsPage";
import { cardsQuery, isCardFilter } from "@/lib/revision";
import { serverApi } from "@/lib/server-api";
import type { RevisionCard, RevisionOverview as Overview } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function RevisionPage({ searchParams }: { searchParams: Promise<{ filter?: string }> }) {
  const sp = await searchParams;
  const filter = isCardFilter(sp.filter) ? sp.filter : "today";
  const data = await loadOrNull(async () => {
    const overview = await serverApi<Overview>("/revision/overview");
    const list = await serverApi<{ cards: RevisionCard[]; total: number }>(`/revision/cards${cardsQuery(filter)}`);
    return { overview, ...list };
  });
  if (data === null) return <ErrorPanel embedded title="We couldn't load Revision" />;
  return <RevisionOverview key={filter} overview={data.overview} cards={data.cards} total={data.total} filter={filter} />;
}
