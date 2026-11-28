import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ReviewList } from "./ReviewList";

describe("ReviewList", () => {
  it("renders stars, body, first name and date", () => {
    render(<ReviewList reviews={[{ stars: 4, body: "Very helpful", createdAt: "2026-12-08T13:00:00Z", studentFirstName: "Riya" }]} />);
    expect(screen.getByLabelText("4 out of 5 stars")).toBeInTheDocument();
    expect(screen.getByText("Very helpful")).toBeInTheDocument();
    expect(screen.getByText(/Riya/)).toBeInTheDocument();
    expect(screen.getByText(/8 Dec 2026/)).toBeInTheDocument();
  });
  it("shows empty state", () => {
    render(<ReviewList reviews={[]} />);
    expect(screen.getByText("No reviews yet.")).toBeInTheDocument();
  });
});
