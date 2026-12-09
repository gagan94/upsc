"use client";

import { useState } from "react";
import { Tabs } from "@/components/ui/Tabs";
import { tabId, tabPanelId } from "@/components/ui/Tabs";
import type { AdminArticleItem, AdminArticleReport, AdminDigestRow, IngestLogRow, SyllabusNode } from "@/lib/types";
import { DigestAdmin } from "./DigestAdmin";
import { IngestLog } from "./IngestLog";
import { ReportsList } from "./ReportsList";
import { ReviewQueue } from "./ReviewQueue";

const PREFIX = "affairs-admin";

export function AffairsAdmin({ queue, reports, digests, log, nodes }: { queue: AdminArticleItem[]; reports: AdminArticleReport[]; digests: AdminDigestRow[]; log: IngestLogRow[]; nodes: SyllabusNode[] }) {
  const [tab, setTab] = useState("review");
  return (
    <div className="mt-4">
      <Tabs
        label="Affairs admin sections"
        idPrefix={PREFIX}
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "review", label: `Needs review (${queue.length})` },
          { id: "reports", label: `Reports (${reports.length})` },
          { id: "digests", label: "Digests" },
          { id: "log", label: "Ingest log" },
        ]}
      />
      <div role="tabpanel" id={tabPanelId(PREFIX, tab)} aria-labelledby={tabId(PREFIX, tab)}>
        {tab === "review" ? <ReviewQueue items={queue} nodes={nodes} /> : null}
        {tab === "reports" ? <ReportsList reports={reports} /> : null}
        {tab === "digests" ? <DigestAdmin digests={digests} /> : null}
        {tab === "log" ? <IngestLog rows={log} /> : null}
      </div>
    </div>
  );
}
