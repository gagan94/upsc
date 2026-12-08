import { describe, expect, it } from "vitest";
import { formatUpdated, isNoteSort, notesQueryString, splitSnippet } from "./notes-views";

describe("notes-views", () => {
  it("builds a stable query string and omits defaults", () => {
    expect(notesQueryString({})).toBe("");
    expect(notesQueryString({ sort: "updated" })).toBe("");
    expect(notesQueryString({ q: "a b", notebook: "n1", tag: "x", sort: "title" })).toBe("?notebook=n1&tag=x&q=a+b&sort=title");
    expect(notesQueryString({ deleted: true, cursor: "25" })).toBe("?deleted=true&cursor=25");
  });
  it("recognises sorts", () => {
    expect(isNoteSort("title")).toBe(true);
    expect(isNoteSort("nope")).toBe(false);
    expect(isNoteSort(undefined)).toBe(false);
  });
  it("splits snippets on markers without producing HTML", () => {
    expect(splitSnippet("a <<b>> c <<d>>")).toEqual([
      { text: "a ", mark: false },
      { text: "b", mark: true },
      { text: " c ", mark: false },
      { text: "d", mark: true },
    ]);
    expect(splitSnippet("<script>x</script>")).toEqual([{ text: "<script>x</script>", mark: false }]);
    expect(splitSnippet("")).toEqual([]);
  });
  it("formats dates in IST", () => {
    expect(formatUpdated("2026-12-08T20:00:00Z")).toBe("9 Dec");
    expect(formatUpdated("nope")).toBe("");
  });
});
