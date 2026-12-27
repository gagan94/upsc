import { ErrorPanel } from "@/components/ErrorPanel";
import { RevisionTrends } from "@/components/revision/RevisionTrends";
import { loadOrNull } from "@/components/settings/SettingsPage";
import { serverApi } from "@/lib/server-api";
import type { RevisionSchedule, RevisionTrends as Trends } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function TrendsPage() {
  const data = await loadOrNull(async () => ({
    trends: await serverApi<Trends>("/revision/trends?days=30"),
    schedule: await serverApi<RevisionSchedule>("/revision/schedule?days=14"),
  }));
  if (data === null) return <ErrorPanel embedded title="We couldn't load your trends" />;
  return <RevisionTrends trends={data.trends} schedule={data.schedule} />;
}
