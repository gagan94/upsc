import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api";

const serverApi = vi.fn();
vi.mock("@/lib/server-api", () => ({ serverApi: (...a: unknown[]) => serverApi(...a) }));
vi.mock("next/navigation", () => ({
  redirect: (u: string) => {
    throw new Error(`NEXT_REDIRECT:${u}`);
  },
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => "/mentorship",
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), apiFetch: vi.fn().mockResolvedValue({ mentors: [], nextCursor: null }) }));

import MentorshipPage from "./page";

const booking = {
  id: "b1",
  status: "confirmed",
  startAt: "2026-12-08T13:00:00Z",
  endAt: "2026-12-08T13:45:00Z",
  goal: "Polity",
  mentor: { id: "m1", name: "Asha Rao", headline: "h", isSample: true },
  student: { id: "s1", name: "S" },
  feedbackPublished: false,
  reviewed: false,
  roomOpensAt: "2026-12-08T12:50:00Z",
};
let roles = ["student"];
beforeEach(() => {
  roles = ["student"];
  serverApi.mockReset();
  serverApi.mockImplementation(async (p: string) => {
    if (p === "/me") return { user: { roles } };
    if (p.startsWith("/bookings")) return { bookings: [booking] };
    throw new Error(p);
  });
});

describe("MentorshipPage", () => {
  it("renders sessions by default with four tabs", async () => {
    render(await MentorshipPage({ searchParams: Promise.resolve({}) }));
    expect(screen.getAllByRole("tab")).toHaveLength(4);
    expect(screen.getByRole("tab", { name: "My sessions" })).toHaveAttribute("aria-selected", "true");
    expect(serverApi).toHaveBeenCalledWith("/bookings?status=upcoming");
    expect(screen.getByText("Asha Rao")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Mentor workspace" })).toBeNull();
  });

  it("history tab fetches history", async () => {
    render(await MentorshipPage({ searchParams: Promise.resolve({ tab: "history" }) }));
    expect(serverApi).toHaveBeenCalledWith("/bookings?status=history");
  });

  it("mentors tab renders the directory without fetching bookings", async () => {
    render(await MentorshipPage({ searchParams: Promise.resolve({ tab: "mentors" }) }));
    expect(screen.getByRole("search")).toBeInTheDocument();
    expect(serverApi).not.toHaveBeenCalledWith(expect.stringContaining("/bookings"));
  });

  it("apply tab renders the application form (no placeholder)", async () => {
    serverApi.mockImplementation(async (p: string) => {
      if (p === "/me") return { user: { roles } };
      if (p === "/mentor/application") return { application: null };
      throw new Error(p);
    });
    render(await MentorshipPage({ searchParams: Promise.resolve({ tab: "apply" }) }));
    expect(screen.getByText("Step 1 of 4")).toBeInTheDocument();
    expect(screen.queryByTestId("apply-tab-placeholder")).toBeNull();
  });

  it("shows a dismissible success banner after booking", async () => {
    render(await MentorshipPage({ searchParams: Promise.resolve({ tab: "sessions", booked: "1" }) }));
    expect(screen.getByRole("status")).toHaveTextContent("Session booked");
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByText(/Session booked/)).toBeNull();
  });

  it("shows the workspace link to mentors", async () => {
    roles = ["student", "mentor"];
    render(await MentorshipPage({ searchParams: Promise.resolve({}) }));
    expect(screen.getByRole("link", { name: "Mentor workspace" })).toHaveAttribute("href", "/mentorship/workspace");
  });

  it("shows the error panel on API failure", async () => {
    serverApi.mockImplementation(async (p: string) => {
      if (p === "/me") return { user: { roles } };
      throw new ApiError(500, "internal", "boom");
    });
    render(await MentorshipPage({ searchParams: Promise.resolve({}) }));
    expect(screen.getByRole("alert")).toBeInTheDocument();
  });
});
