import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { card } from "@/components/affairs/fixtures";
import { CurrentAffairsCard } from "./CurrentAffairsCard";

describe("CurrentAffairsCard", () => {
  it("renders items with read links and the focus label only when picked", () => {
    const { rerender } = render(<CurrentAffairsCard data={{ articles: [card("1"), card("2"), card("3")], pickedForFocus: true }} />);
    expect(screen.getAllByRole("listitem")).toHaveLength(3);
    expect(screen.getByRole("link", { name: "Read Article 1" })).toHaveAttribute("href", "/current-affairs/1");
    expect(screen.getByText("Picked for your focus subjects")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "View all" })).toHaveAttribute("href", "/current-affairs");
    rerender(<CurrentAffairsCard data={{ articles: [card("1")], pickedForFocus: false }} />);
    expect(screen.queryByText("Picked for your focus subjects")).toBeNull();
  });
  it("shows empty and error states", () => {
    const { rerender } = render(<CurrentAffairsCard data={{ articles: [], pickedForFocus: false }} />);
    expect(screen.getByText("No articles yet today")).toBeInTheDocument();
    rerender(<CurrentAffairsCard data={null} />);
    expect(screen.getByRole("alert")).toHaveTextContent(/couldn't load/);
  });
});
