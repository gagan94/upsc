import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const serverApi = vi.fn();
vi.mock("@/lib/server-api", () => ({ serverApi: (...a: unknown[]) => serverApi(...a) }));
vi.mock("next/navigation", () => ({
  redirect: (u: string) => {
    throw new Error(`NEXT_REDIRECT:${u}`);
  },
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), apiFetch: vi.fn() }));

import WorkspacePage from "./page";

let roles = ["student", "mentor"];
const profile = { headline: "Hdl ok", bio: "b".repeat(25), expertiseTags: ["Polity"], languages: ["English"], sessionMinutes: 45, meetingLink: null, timezone: "Asia/Kolkata", acceptsNew: true };
beforeEach(() => {
  roles = ["student", "mentor"];
  serverApi.mockReset();
  serverApi.mockImplementation(async (p: string) => {
    if (p === "/me") return { user: { roles } };
    if (p === "/mentor/profile") return { profile };
    if (p === "/mentor/availability") return { rules: [], blocks: [] };
    if (p.startsWith("/mentor/bookings")) return { bookings: [] };
    throw new Error(p);
  });
});

describe("WorkspacePage", () => {
  it("redirects non-mentors to /mentorship", async () => {
    roles = ["student"];
    await expect(WorkspacePage({ searchParams: Promise.resolve({}) })).rejects.toThrow("NEXT_REDIRECT:/mentorship");
  });
  it("defaults to upcoming", async () => {
    render(await WorkspacePage({ searchParams: Promise.resolve({}) }));
    expect(serverApi).toHaveBeenCalledWith("/mentor/bookings?status=upcoming");
    expect(screen.getByRole("tab", { name: "Upcoming" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText(/No upcoming sessions/)).toBeInTheDocument();
  });
  it("log view fetches history", async () => {
    render(await WorkspacePage({ searchParams: Promise.resolve({ view: "log" }) }));
    expect(serverApi).toHaveBeenCalledWith("/mentor/bookings?status=history");
    expect(screen.getByText(/No completed sessions yet/)).toBeInTheDocument();
  });
  it("availability view loads profile and availability", async () => {
    render(await WorkspacePage({ searchParams: Promise.resolve({ view: "availability" }) }));
    expect(serverApi).toHaveBeenCalledWith("/mentor/profile");
    expect(serverApi).toHaveBeenCalledWith("/mentor/availability");
    expect(screen.getByLabelText("Session length")).toBeInTheDocument();
  });
});
