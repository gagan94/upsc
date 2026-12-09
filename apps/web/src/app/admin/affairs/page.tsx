import { AffairsAdmin } from "@/components/admin/AffairsAdmin";
import { NodesError } from "@/components/admin/NodesError";
import { loadNodes } from "@/lib/admin-nodes";
import { serverApi } from "@/lib/server-api";
import type { AdminArticleItem, AdminArticleReport, AdminDigestRow, IngestLogRow } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function AffairsAdminPage() {
  const [queue, reports, digests, log, nodes] = await Promise.all([
    serverApi<{ items: AdminArticleItem[] }>("/admin/affairs/queue?status=needs_review"),
    serverApi<{ items: AdminArticleReport[] }>("/admin/affairs/queue?status=reports"),
    serverApi<{ digests: AdminDigestRow[] }>("/admin/affairs/digests"),
    serverApi<{ items: IngestLogRow[] }>("/admin/affairs/ingest-log"),
    loadNodes(),
  ]);
  if (nodes === null) return <NodesError />;
  return (
    <div>
      <h1 className="text-2xl font-bold">Current affairs</h1>
      <p className="mt-1 text-sm text-muted">Review auto-mapped articles, handle reports, publish weekly digests and watch the ingest log.</p>
      <AffairsAdmin queue={queue.items} reports={reports.items} digests={digests.digests} log={log.items} nodes={nodes} />
    </div>
  );
}
