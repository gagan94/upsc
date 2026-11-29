// Neutral (no "use client"): used by the server workspace page and the client WorkspaceTabs.
export const WORKSPACE_VIEWS = ["availability", "upcoming", "log"] as const;
export type WorkspaceViewId = (typeof WORKSPACE_VIEWS)[number];

export function isWorkspaceView(v: string | undefined): v is WorkspaceViewId {
  return (WORKSPACE_VIEWS as readonly string[]).includes(v ?? "");
}
