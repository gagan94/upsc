import { describe, expect, it } from "vitest";
import { MENTORSHIP_TABS, isMentorshipTab } from "./mentorship-tabs";
import { formatSessionTime, starsLabel } from "./mentorship-format";

describe("mentorship tabs", () => {
  it("round-trips every tab id and rejects others", () => {
    for (const t of MENTORSHIP_TABS) expect(isMentorshipTab(t)).toBe(true);
    expect(isMentorshipTab("nope")).toBe(false);
    expect(isMentorshipTab(undefined)).toBe(false);
  });
});

describe("formatSessionTime", () => {
  it("renders IST", () => {
    const s = formatSessionTime("2026-12-08T13:00:00Z");
    expect(s).toContain("6:30 pm");
    expect(s).toContain("IST");
    expect(s).toBe("Tue 8 Dec, 6:30 pm IST");
  });
});

describe("starsLabel", () => {
  it("handles none and some", () => {
    expect(starsLabel(null, 0)).toBe("New mentor · No ratings yet");
    expect(starsLabel(4.5, 12)).toBe("★ 4.5 · 12 ratings");
    expect(starsLabel(5, 1)).toBe("★ 5.0 · 1 rating");
  });
});
