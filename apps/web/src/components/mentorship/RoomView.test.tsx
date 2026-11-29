import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "../planner/user-shim";
import { beforeEach, describe, expect, it, vi } from "vitest";

const apiFetch = vi.fn();
const push = vi.fn();
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), apiFetch: (...a: unknown[]) => apiFetch(...a) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

import { RoomView } from "./RoomView";
import type { RoomView as RoomData } from "@/lib/types";

const room = (over: Partial<RoomData> = {}, link: string | null = "https://meet.example/abc"): RoomData => ({
  booking: {
    id: "b1", status: "confirmed", startAt: "2026-12-08T13:00:00Z", endAt: "2026-12-08T13:45:00Z", goal: "Polity",
    mentor: { id: "m1", name: "Asha Rao", headline: "h", isSample: true }, student: { id: "s1", name: "Riya Sen" },
    feedbackPublished: false, reviewed: false, roomOpensAt: "2026-12-08T12:50:00Z",
  },
  video: { kind: "placeholder", meetingLink: link, message: "Use your mentor's meeting link." },
  canEnd: true,
  now: "2026-12-08T13:05:00Z",
  ...over,
});
beforeEach(() => { apiFetch.mockReset(); push.mockReset(); });

describe("RoomView", () => {
  it("shows header, timer from server now, placeholder panel and a safe meeting link", () => {
    render(<RoomView room={room()} role="student" />);
    expect(screen.getByText(/Asha Rao/)).toBeInTheDocument();
    expect(screen.getByText(/Riya Sen/)).toBeInTheDocument();
    expect(screen.getByText("Tue 8 Dec, 6:30 pm IST")).toBeInTheDocument();
    expect(screen.getByText(/Elapsed 05:0\d/)).toBeInTheDocument();
    expect(screen.getByText("Live video is coming soon")).toBeInTheDocument();
    expect(screen.getByText("Use your mentor's meeting link.")).toBeInTheDocument();
    const link = screen.getByRole("link", { name: "Join via meeting link" });
    expect(link).toHaveAttribute("href", "https://meet.example/abc");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link.getAttribute("rel")).toContain("noopener");
  });
  it("disables the join button with a hint when there is no link", () => {
    render(<RoomView room={room({}, null)} role="student" />);
    expect(screen.getByRole("button", { name: "Join via meeting link" })).toBeDisabled();
    expect(screen.getByText(/meeting link isn't available/i)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Join via meeting link" })).toBeNull();
  });
  it("renders a safe fallback for an unknown video kind", () => {
    const r = room();
    (r.video as { kind: string }).kind = "livekit";
    render(<RoomView room={r} role="student" />);
    expect(screen.getByText(/isn't supported yet/i)).toBeInTheDocument();
  });
  it("counts down before start", () => {
    render(<RoomView room={room({ now: "2026-12-08T12:55:00Z" })} role="student" />);
    expect(screen.getByText(/Starts in 0[45]:\d\d/)).toBeInTheDocument();
  });
  it("hides End session when canEnd is false", () => {
    render(<RoomView room={room({ canEnd: false, now: "2026-12-08T12:55:00Z" })} role="student" />);
    expect(screen.queryByRole("button", { name: "End session" })).toBeNull();
  });
  it("shows End session once the ticking clock passes the start, even if the room was opened earlier", () => {
    vi.useFakeTimers();
    try {
      render(<RoomView room={room({ canEnd: false, now: "2026-12-08T12:59:58Z" })} role="student" />);
      expect(screen.queryByRole("button", { name: "End session" })).toBeNull();
      act(() => {
        vi.advanceTimersByTime(3000);
      });
      expect(screen.getByRole("button", { name: "End session" })).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
  it("confirms then posts once and routes the student to the session page", async () => {
    apiFetch.mockResolvedValue({ booking: {} });
    const user = userEvent;
    render(<RoomView room={room()} role="student" />);
    await user.click(screen.getByRole("button", { name: "End session" }));
    expect(apiFetch).not.toHaveBeenCalled();
    const confirm = screen.getByRole("button", { name: "End session now" });
    await user.click(confirm);
    await user.click(confirm);
    await waitFor(() => expect(push).toHaveBeenCalledWith("/mentorship/sessions/b1"));
    expect(apiFetch).toHaveBeenCalledTimes(1);
    expect(apiFetch.mock.calls[0][0]).toBe("/bookings/b1/end");
    expect(apiFetch.mock.calls[0][1].method).toBe("POST");
  });
  it("routes the mentor to the workspace log", async () => {
    apiFetch.mockResolvedValue({ booking: {} });
    const user = userEvent;
    render(<RoomView room={room()} role="mentor" />);
    await user.click(screen.getByRole("button", { name: "End session" }));
    await user.click(screen.getByRole("button", { name: "End session now" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/mentorship/workspace?view=log"));
  });
  it("shows an error when ending fails", async () => {
    apiFetch.mockRejectedValue(new Error("boom"));
    const user = userEvent;
    render(<RoomView room={room()} role="student" />);
    await user.click(screen.getByRole("button", { name: "End session" }));
    await user.click(screen.getByRole("button", { name: "End session now" }));
    await waitFor(() => expect(screen.getByText(/couldn't end the session/i)).toBeInTheDocument());
    expect(push).not.toHaveBeenCalled();
  });
});
