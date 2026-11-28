import { describe, expect, it } from "vitest";
import { buildMentorsQuery, optionsFromCards } from "./mentor-directory";
import type { MentorCard } from "./types";

const card = (o: Partial<MentorCard>): MentorCard => ({
  id: "m", name: "N", headline: "h", expertiseTags: [], languages: [], sessionMinutes: 45,
  ratingAvg: null, ratingCount: 0, nextSlot: null, isSample: false, ...o,
});

describe("buildMentorsQuery", () => {
  it("is empty with no filters", () => {
    expect(buildMentorsQuery({ q: "", expertise: "", language: "" })).toBe("/mentors");
  });
  it("includes only set params, encoded, plus cursor", () => {
    expect(buildMentorsQuery({ q: " polity & law ", expertise: "Ethics", language: "Hindi" }, "c 1")).toBe(
      "/mentors?q=polity+%26+law&expertise=Ethics&language=Hindi&cursor=c+1",
    );
  });
});

describe("optionsFromCards", () => {
  it("unions and sorts tags and languages", () => {
    const o = optionsFromCards([card({ expertiseTags: ["Polity", "Ethics"], languages: ["Hindi"] }), card({ expertiseTags: ["Ethics", "CSAT"], languages: ["English", "Hindi"] })]);
    expect(o.expertise).toEqual(["CSAT", "Ethics", "Polity"]);
    expect(o.languages).toEqual(["English", "Hindi"]);
  });
});
