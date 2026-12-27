import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { RevisionTrends } from "./RevisionTrends";

const days = (n: number) => Array.from({ length: n }, (_, i) => ({ date: `2026-12-${String(i + 1).padStart(2, "0")}`, count: i % 3 }));
const base = { days: 30, minReviews: 20, timeMs: 600_000, streak: 4, hardest: [], byDay: days(30) };
const schedule = { days: days(14), total: 9 };

describe("RevisionTrends", () => {
  it("withholds the numbers until there are enough reviews", () => {
    render(<RevisionTrends trends={{ ...base, enough: false, reviews: 8, retention: null }} schedule={schedule} />);
    expect(screen.getByText("Not enough reviews yet")).toBeInTheDocument();
    expect(screen.getByText(/after 20 reviews/)).toHaveTextContent("You have done 8");
    expect(screen.queryByText("Remembered")).toBeNull();
    expect(screen.getByText("9 cards due. Overdue cards count on today.")).toBeInTheDocument();
  });
  it("shows retention, streak and the subjects forgotten most", () => {
    render(<RevisionTrends trends={{ ...base, enough: true, reviews: 40, retention: 82, hardest: [{ id: "s", title: "Economy", forgot: 6 }] }} schedule={schedule} />);
    expect(screen.getByText("82%")).toBeInTheDocument();
    expect(screen.getByText("4 days")).toBeInTheDocument();
    expect(screen.getByText("10 min")).toBeInTheDocument();
    expect(screen.getByText("Economy")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: /^Reviews per day:/ })).toBeInTheDocument();
  });
});
