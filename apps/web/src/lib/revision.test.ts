import { describe, expect, it } from "vitest";
import { cardsQuery, dueLabel, formatDuration, isCardFilter, plural, RATINGS, readQueue, writeQueue } from "./revision";

const NOW = new Date("2026-12-20T05:00:00Z"); // 10:30 on 20 Dec in India

describe("revision helpers", () => {
  it("labels the four ratings with the design's words and keys 1 to 4", () => {
    expect(RATINGS.map((r) => [r.key, r.label, r.rating])).toEqual([
      ["1", "Forgot", "again"],
      ["2", "Partly", "hard"],
      ["3", "Remembered", "good"],
      ["4", "Easy", "easy"],
    ]);
  });

  it("builds the card list query for each filter chip", () => {
    expect(cardsQuery("today")).toBe("?due=today");
    expect(cardsQuery("all")).toBe("");
    expect(cardsQuery("overdue", { q: "fed rel", type: "cloze", subject: "s1", cursor: "25" })).toBe("?due=overdue&q=fed+rel&type=cloze&subject=s1&cursor=25");
    expect(isCardFilter("upcoming")).toBe(true);
    expect(isCardFilter("x")).toBe(false);
    expect(isCardFilter(undefined)).toBe(false);
  });

  it("says when a card is due, by the user's calendar day", () => {
    expect(dueLabel("2026-12-19T18:30:00Z", NOW)).toBe("Today"); // start of 20 Dec in India
    expect(dueLabel("2026-12-20T18:30:00Z", NOW)).toBe("Tomorrow");
    expect(dueLabel("2026-12-25T18:30:00Z", NOW)).toBe("In 6 days");
    expect(dueLabel("2026-12-18T18:30:00Z", NOW)).toBe("1 day overdue");
    expect(dueLabel("2026-12-14T18:30:00Z", NOW)).toBe("5 days overdue");
    expect(dueLabel(null, NOW)).toBe("Not scheduled");
  });

  it("formats counts and durations", () => {
    expect(plural(1, "card")).toBe("1 card");
    expect(plural(0, "card")).toBe("0 cards");
    expect(formatDuration(45_000)).toBe("45 s");
    expect(formatDuration(12 * 60_000)).toBe("12 min");
    expect(formatDuration(65 * 60_000)).toBe("1 h 05 min");
    expect(formatDuration(-5)).toBe("0 s");
  });

  it("keeps queued answers per session, drops junk, and clears when empty", () => {
    const store = new Map<string, string>();
    const s = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) };
    expect(readQueue("a", s)).toEqual([]);
    writeQueue("a", [{ cardId: "c1", rating: "good", clientSeq: 1, timeMs: 900 }], s);
    expect(readQueue("a", s)).toHaveLength(1);
    expect(readQueue("b", s)).toEqual([]);
    store.set("revision-queue:a", JSON.stringify([{ cardId: "c1", rating: "good", clientSeq: 1, timeMs: 1 }, { nope: true }, null]));
    expect(readQueue("a", s)).toHaveLength(1);
    store.set("revision-queue:a", "{not json");
    expect(readQueue("a", s)).toEqual([]);
    writeQueue("a", [{ cardId: "c1", rating: "good", clientSeq: 1, timeMs: 1 }], s);
    writeQueue("a", [], s);
    expect(store.has("revision-queue:a")).toBe(false);
  });

  it("does not throw when storage is full", () => {
    expect(() =>
      writeQueue("a", [{ cardId: "c", rating: "good", clientSeq: 1, timeMs: 1 }], {
        setItem: () => {
          throw new Error("quota");
        },
        removeItem: () => undefined,
      }),
    ).not.toThrow();
  });
});
