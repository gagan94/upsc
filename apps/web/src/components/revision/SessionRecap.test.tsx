import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { SessionRecap as Recap } from "@/lib/types";
import { SessionRecap } from "./SessionRecap";

const recap = (reviewed: number): Recap => ({
  session: { id: "s", status: "finished", source: "due", startedAt: "2027-01-02T10:00:00Z", endedAt: "2027-01-02T10:01:00Z" },
  reviewed,
  ratings: { again: 0, hard: 0, good: reviewed, easy: 0 },
  timeMs: 0,
  nextDueAt: null,
  difficult: [],
});

describe("SessionRecap", () => {
  it("does not congratulate a session ended before any card was rated", () => {
    render(<SessionRecap recap={recap(0)} />);
    expect(screen.getByRole("heading", { level: 1, name: "Session ended" })).toBeInTheDocument();
    expect(screen.getByText(/No cards were rated/)).toBeInTheDocument();
    expect(screen.queryByText("0 cards revised")).toBeNull();
  });

  it("sums up a session with ratings", () => {
    render(<SessionRecap recap={recap(2)} />);
    expect(screen.getByRole("heading", { level: 1, name: "Nice work" })).toBeInTheDocument();
    expect(screen.getByText("2 cards revised")).toBeInTheDocument();
  });
});
