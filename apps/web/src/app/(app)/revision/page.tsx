import { ErrorPanel } from "@/components/ErrorPanel";
import { RevisionOverview } from "@/components/revision/RevisionOverview";
import { loadOrNull } from "@/components/settings/SettingsPage";
import { cardsQuery, isCardFilter } from "@/lib/revision";
import { serverApi } from "@/lib/server-api";
import type { RevisionCard, RevisionOverview as Overview } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function RevisionPage({ searchParams }: { searchParams: Promise<{ filter?: string; q?: string; type?: string; subject?: string }> }) {
  const sp = await searchParams;
  const filter = isCardFilter(sp.filter) ? sp.filter : "today";
  const type = ["qa", "cloze", "mistake"].includes(sp.type ?? "") ? sp.type : undefined;
  const subject = /^[0-9a-f-]{36}$/i.test(sp.subject ?? "") ? sp.subject : undefined;
  const query = { q: sp.q?.trim().slice(0, 100) || undefined, type, subject };
  const data = await loadOrNull(async () => {
    const overview = await serverApi<Overview>("/revision/overview");
    const list = await serverApi<{ cards: RevisionCard[]; total: number; nextCursor: string | null }>(`/revision/cards${cardsQuery(filter, query)}`);
    return { overview, ...list };
  });
  if (data === null) return <ErrorPanel embedded title="We couldn't load Revision" />;
  return <RevisionOverview key={`${filter}|${query.q ?? ""}|${type ?? ""}|${subject ?? ""}`} overview={data.overview} cards={data.cards} total={data.total} nextCursor={data.nextCursor} filter={filter} query={query} />;
}
