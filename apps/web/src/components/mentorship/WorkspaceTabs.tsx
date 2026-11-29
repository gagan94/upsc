"use client";

import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { Tabs, tabId, tabPanelId } from "@/components/ui/Tabs";
import type { WorkspaceViewId } from "@/lib/workspace-views";

const TABS = [
  { id: "upcoming", label: "Upcoming" },
  { id: "log", label: "Session log" },
  { id: "availability", label: "Availability" },
];
const PREFIX = "workspace";

export function WorkspaceTabs({ view, children }: { view: WorkspaceViewId; children: ReactNode }) {
  const router = useRouter();
  return (
    <div className="flex flex-col gap-4">
      <Tabs label="Workspace sections" tabs={TABS} value={view} idPrefix={PREFIX} onChange={(id) => router.push(`/mentorship/workspace?view=${id}`)} />
      <div role="tabpanel" id={tabPanelId(PREFIX, view)} aria-labelledby={tabId(PREFIX, view)}>
        {children}
      </div>
    </div>
  );
}
