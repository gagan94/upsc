import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { RevisionOverview } from "@/lib/types";
import { RevisionCard } from "./RevisionCard";

const ov = (o: Partial<RevisionOverview> = {}): RevisionOverview => ({
  today: { due: 9, overdue: 2, newCards: 3, toReview: 9, doneToday: 4 },
  limits: { dailyReviewLimit: 30, newLimit: 10, reviewsLeft: 26, newLeft: 7 },
  scheduled: { total: 30, upcoming: 21 },
  mistakes: { total: 0, due: 0 },
  subjects: [],
  items: [],
  resume: null,
  ...o,
});

describe("Home RevisionCard", () => {
  it("shows what is due and links to Revision", () => {
    render(<RevisionCard overview={ov()} />);
    expect(screen.getByText("9 cards to review today")).toBeInTheDocument();
    expect(screen.getByText("2 overdue · 4 done today")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Start revising" })).toHaveAttribute("href", "/revision");
  });
  it("continues a session in progress", () => {
    render(<RevisionCard overview={ov({ resume: { id: "s1", status: "active", total: 5, answered: 2 } })} />);
    expect(screen.getByRole("link", { name: "Continue session" })).toHaveAttribute("href", "/revision/session/s1");
  });
  it("says so when there is nothing left, and when there are no cards", () => {
    const { rerender } = render(<RevisionCard overview={ov({ today: { due: 0, overdue: 0, newCards: 0, toReview: 0, doneToday: 5 } })} />);
    expect(screen.getByText("All caught up today")).toBeInTheDocument();
    rerender(<RevisionCard overview={ov({ scheduled: { total: 0, upcoming: 0 } })} />);
    expect(screen.getByText("No revision cards yet.")).toBeInTheDocument();
  });
  it("falls back to the sample card without an overview", () => {
    render(<RevisionCard overview={null} />);
    expect(screen.getByText("Revision and feedback")).toBeInTheDocument();
  });
});
