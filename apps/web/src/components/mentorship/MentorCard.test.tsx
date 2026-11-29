import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { MentorCard as Card } from "@/lib/types";
import { MentorCard } from "./MentorCard";

const base: Card = { id: "m1", name: "Asha Rao", headline: "Ex-IAS, Polity", expertiseTags: ["Polity"], languages: ["English", "Hindi"], sessionMinutes: 45, ratingAvg: 4.5, ratingCount: 12, nextSlot: "2026-12-08T13:00:00Z", isSample: true };

describe("MentorCard", () => {
  it("shows ratings, next slot in IST, sample badge and profile link", () => {
    render(<MentorCard mentor={base} />);
    expect(screen.getByText("★ 4.5 · 12 ratings")).toBeInTheDocument();
    expect(screen.getByText("Next available Tue 8 Dec, 6:30 pm IST")).toBeInTheDocument();
    expect(screen.getByText("Sample profile")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /View profile/ })).toHaveAttribute("href", "/mentorship/mentors/m1");
    expect(screen.getByText("Polity")).toBeInTheDocument();
    expect(screen.getByText("English, Hindi")).toBeInTheDocument();
  });
  it("shows New mentor for zero ratings and No open slots", () => {
    render(<MentorCard mentor={{ ...base, ratingAvg: null, ratingCount: 0, nextSlot: null, isSample: false }} />);
    expect(screen.getByText("New mentor · No ratings yet")).toBeInTheDocument();
    expect(screen.getByText("No open slots")).toBeInTheDocument();
    expect(screen.queryByText("Sample profile")).toBeNull();
  });
});
