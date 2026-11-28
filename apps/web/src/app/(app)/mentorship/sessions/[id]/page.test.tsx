import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api";

const serverApi = vi.fn();
vi.mock("@/lib/server-api", () => ({ serverApi: (...a: unknown[]) => serverApi(...a) }));
vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
  useRouter: () => ({ push: vi.fn() }),
}));

import SessionPage from "./page";

const mk = (over = {}) => ({
  id: "b1", status: "completed", startAt: "2026-12-08T13:00:00Z", endAt: "2026-12-08T13:45:00Z", goal: "Polity answers",
  mentor: { id: "m1", name: "Asha Rao", headline: "h", isSample: false }, student: { id: "s1", name: "Riya" },
  feedbackPublished: true, reviewed: false, roomOpensAt: "2026-12-08T12:50:00Z", ...over,
});
const feedback = { wentWell: "Clear", improve: "Examples", nextAction: "Write", tasks: [], publishedAt: "x" };
function setup(booking: unknown, fb: unknown = { feedback }, me = "s1") {
  serverApi.mockImplementation(async (p: string) => {
    if (p === "/me") return { user: { id: me } };
    if (p === "/bookings/b1") return { booking };
    if (p === "/bookings/b1/feedback") return fb;
    throw new Error("unexpected " + p);
  });
}
const render_ = async () => render(await SessionPage({ params: Promise.resolve({ id: "b1" }) }));
beforeEach(() => { serverApi.mockReset(); });

describe("SessionPage", () => {
  it("student, completed, not reviewed: summary, feedback and review form", async () => {
    setup(mk());
    await render_();
    expect(screen.getByText("Asha Rao")).toBeInTheDocument();
    expect(screen.getByText("Polity answers")).toBeInTheDocument();
    expect(screen.getByText("Clear")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Submit review" })).toBeInTheDocument();
  });
  it("hides the review form when already reviewed", async () => {
    setup(mk({ reviewed: true }));
    await render_();
    expect(screen.queryByRole("button", { name: "Submit review" })).toBeNull();
  });
  it("shows awaiting feedback when null", async () => {
    setup(mk(), { feedback: null });
    await render_();
    expect(screen.getByText("Awaiting mentor feedback")).toBeInTheDocument();
  });
  it("confirmed booking shows neither feedback nor review, and a room link", async () => {
    setup(mk({ status: "confirmed", feedbackPublished: false }));
    await render_();
    expect(screen.getByText("Feedback and reviews open after the session ends")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /room/i })).toHaveAttribute("href", "/mentorship/room/b1");
    expect(screen.queryByRole("button", { name: "Submit review" })).toBeNull();
    expect(serverApi).not.toHaveBeenCalledWith("/bookings/b1/feedback");
  });
  it("mentor viewer sees feedback read-only without review form", async () => {
    setup(mk({ reviewed: false }), { feedback: { ...feedback, tasks: [{ id: "t", title: "Task A", dueDate: null, added: false }] } }, "m1");
    await render_();
    expect(screen.getByText("Task A")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });
  it("404 calls notFound", async () => {
    serverApi.mockImplementation(async (p: string) => {
      if (p === "/me") return { user: { id: "s1" } };
      throw new ApiError(404, "not_found", "nf");
    });
    await expect(SessionPage({ params: Promise.resolve({ id: "b1" }) })).rejects.toThrow("NEXT_NOT_FOUND");
  });
  it("other errors show the error panel", async () => {
    serverApi.mockRejectedValue(new ApiError(500, "internal", "b"));
    await render_();
    expect(screen.getByRole("alert")).toBeInTheDocument();
  });
});
