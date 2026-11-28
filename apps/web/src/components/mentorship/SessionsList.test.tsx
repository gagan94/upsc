import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { BookingView } from "@/lib/types";
import { SessionsList } from "./SessionsList";

const booking = (o: Partial<BookingView> = {}): BookingView => ({
  id: "b1",
  status: "confirmed",
  startAt: "2026-12-08T13:00:00Z",
  endAt: "2026-12-08T13:45:00Z",
  goal: "Polity answer writing",
  mentor: { id: "m1", name: "Asha Rao", headline: "Ex-IAS", isSample: true },
  student: { id: "s1", name: "Stu" },
  feedbackPublished: false,
  reviewed: false,
  roomOpensAt: "2026-12-08T12:50:00Z",
  ...o,
});

describe("SessionsList (upcoming)", () => {
  it("shows the empty state linking to the mentors tab", () => {
    render(<SessionsList bookings={[]} mode="upcoming" />);
    expect(screen.getByText(/No sessions yet/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Find a mentor" })).toHaveAttribute("href", "/mentorship?tab=mentors");
  });

  it("renders a card per booking with IST time, goal, join and details links", () => {
    render(<SessionsList bookings={[booking(), booking({ id: "b2", mentor: { id: "m2", name: "Ravi K", headline: "h", isSample: false } })]} mode="upcoming" />);
    expect(screen.getByText("Asha Rao")).toBeInTheDocument();
    expect(screen.getAllByText("Tue 8 Dec, 6:30 pm IST")).toHaveLength(2);
    expect(screen.getAllByText("Polity answer writing")).toHaveLength(2);
    const joins = screen.getAllByRole("link", { name: "Join session" });
    expect(joins[0]).toHaveAttribute("href", "/mentorship/room/b1");
    expect(joins[1]).toHaveAttribute("href", "/mentorship/room/b2");
    expect(screen.getAllByRole("link", { name: "View details" })[0]).toHaveAttribute("href", "/mentorship/sessions/b1");
    expect(screen.getByText("Sample profile")).toBeInTheDocument();
  });
});

describe("SessionsList (history)", () => {
  it("shows empty history", () => {
    render(<SessionsList bookings={[]} mode="history" />);
    expect(screen.getByText(/No completed sessions yet/)).toBeInTheDocument();
  });

  it("shows feedback and rating badges", () => {
    render(
      <SessionsList
        mode="history"
        bookings={[
          booking({ id: "h1", status: "completed", feedbackPublished: true, reviewed: true }),
          booking({ id: "h2", status: "completed", feedbackPublished: false, reviewed: false }),
        ]}
      />,
    );
    expect(screen.getByText("Feedback available")).toBeInTheDocument();
    expect(screen.getByText("Awaiting feedback")).toBeInTheDocument();
    expect(screen.getAllByText("Rate this session")).toHaveLength(1);
    expect(screen.queryByRole("link", { name: "Join session" })).toBeNull();
    expect(screen.getAllByRole("link", { name: "View details" })[1]).toHaveAttribute("href", "/mentorship/sessions/h2");
  });
});
