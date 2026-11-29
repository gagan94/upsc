"use client";

import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { Tabs, tabId, tabPanelId } from "@/components/ui/Tabs";
import type { MentorshipTabId } from "@/lib/mentorship-tabs";

const TABS = [
  { id: "sessions", label: "My sessions" },
  { id: "mentors", label: "Find mentors" },
  { id: "history", label: "History" },
  { id: "apply", label: "Become a mentor" },
];
const PREFIX = "mentorship";

/** URL-driven tab bar (`?tab=`); the active tab's content renders as the tab panel. */
export function MentorshipTabs({ tab, children }: { tab: MentorshipTabId; children: ReactNode }) {
  const router = useRouter();
  return (
    <div className="flex flex-col gap-4">
      <Tabs label="Mentorship sections" tabs={TABS} value={tab} idPrefix={PREFIX} onChange={(id) => router.push(`/mentorship?tab=${id}`)} />
      <div role="tabpanel" id={tabPanelId(PREFIX, tab)} aria-labelledby={tabId(PREFIX, tab)}>
        {children}
      </div>
    </div>
  );
}
