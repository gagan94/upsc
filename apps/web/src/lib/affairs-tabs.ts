// Neutral (no "use client"): shared by server pages and client components.
export const AFFAIRS_TABS = ["today", "saved", "archive", "digests"] as const;
export type AffairsTab = (typeof AFFAIRS_TABS)[number];
export const AFFAIRS_TAB_LABEL: Record<AffairsTab, string> = { today: "Today", saved: "Saved", archive: "Archive", digests: "Digests" };

export function isAffairsTab(v: string | undefined | null): v is AffairsTab {
  return AFFAIRS_TABS.some((t) => t === v);
}
