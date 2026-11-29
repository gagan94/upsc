import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "../planner/user-shim";
import { beforeEach, describe, expect, it, vi } from "vitest";

const apiFetch = vi.fn();
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), apiFetch: (...a: unknown[]) => apiFetch(...a) }));

import { MentorLog } from "./MentorLog";
import { MentorUpcoming } from "./MentorUpcoming";
import type { BookingView } from "@/lib/types";

const mk = (id: string, published: boolean, name: string): BookingView => ({
  id,
  status: "completed",
  startAt: "2026-12-08T13:00:00Z",
  endAt: "2026-12-08T13:45:00Z",
  goal: `Goal ${name}`,
  mentor: { id: "m", name: "Me", headline: "h", isSample: false },
  student: { id: `s-${id}`, name },
  feedbackPublished: published,
  reviewed: false,
  roomOpensAt: "2026-12-08T12:50:00Z",
});

beforeEach(() => {
  apiFetch.mockReset();
});

describe("MentorLog", () => {
  it("shows Write feedback only for sessions without feedback", () => {
    render(<MentorLog bookings={[mk("b1", false, "Ravi"), mk("b2", true, "Sita")]} />);
    expect(screen.getByText("Ravi")).toBeInTheDocument();
    expect(screen.getByText("Goal Sita")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Write feedback" })).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: "View feedback" })).toHaveLength(1);
  });
  it("shows an empty state", () => {
    render(<MentorLog bookings={[]} />);
    expect(screen.getByText(/No completed sessions yet/)).toBeInTheDocument();
  });
  it("publishing flips the row to View feedback without a reload", async () => {
    apiFetch.mockResolvedValue({ feedback: {} });
    const user = userEvent;
    render(<MentorLog bookings={[mk("b1", false, "Ravi")]} />);
    await user.click(screen.getByRole("button", { name: "Write feedback" }));
    const { fireEvent } = await import("@testing-library/react");
    fireEvent.change(screen.getByLabelText("What went well"), { target: { value: "a" } });
    fireEvent.change(screen.getByLabelText("What to improve"), { target: { value: "b" } });
    fireEvent.change(screen.getByLabelText("Next action"), { target: { value: "c" } });
    await user.click(screen.getByRole("button", { name: "Publish feedback" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "View feedback" })).toBeInTheDocument());
    expect(screen.queryByRole("button", { name: "Write feedback" })).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
  it("View feedback fetches and shows it read-only", async () => {
    apiFetch.mockResolvedValue({ feedback: { wentWell: "Clear intro", improve: "More data", nextAction: "Redo Q2", tasks: [{ id: "t", title: "Read ch 3", dueDate: null, added: false }], publishedAt: "2026-12-09T00:00:00Z" } });
    const user = userEvent;
    render(<MentorLog bookings={[mk("b2", true, "Sita")]} />);
    await user.click(screen.getByRole("button", { name: "View feedback" }));
    await waitFor(() => expect(screen.getByText("Clear intro")).toBeInTheDocument());
    expect(apiFetch.mock.calls[0][0]).toBe("/bookings/b2/feedback");
    expect(screen.getByText("Read ch 3")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Add to planner/ })).toBeNull();
  });
});

describe("MentorUpcoming", () => {
  it("lists student, IST time, goal and a join link", () => {
    render(<MentorUpcoming bookings={[{ ...mk("b9", false, "Ravi"), status: "confirmed" }]} />);
    expect(screen.getByText("Ravi")).toBeInTheDocument();
    expect(screen.getByText(/6:30 pm IST/)).toBeInTheDocument();
    expect(screen.getByText("Goal Ravi")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Join session" })).toHaveAttribute("href", "/mentorship/room/b9");
  });
  it("shows an empty state", () => {
    render(<MentorUpcoming bookings={[]} />);
    expect(screen.getByText(/No upcoming sessions/)).toBeInTheDocument();
  });
});
