// Neutral (no "use client") so both the server mentorship page and the client MentorshipTabs can use the real value.
export const MENTORSHIP_TABS = ["sessions", "mentors", "history", "apply"] as const;
export type MentorshipTabId = (typeof MENTORSHIP_TABS)[number];

export function isMentorshipTab(v: string | undefined): v is MentorshipTabId {
  return (MENTORSHIP_TABS as readonly string[]).includes(v ?? "");
}
