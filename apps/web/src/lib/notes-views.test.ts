import { describe, expect, it } from "vitest";
import { breadcrumbLine, excerptLine, formatUpdated, isNoteSort, lessonSectionLabel, notesQueryString, splitSnippet, stripExcerpts, topicPath } from "./notes-views";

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

describe("where a passage came from", () => {
  it("builds subject › topic from whatever is known", () => {
    expect(topicPath({ id: "s", title: "Indian Polity" }, { id: "t", title: "Preamble" })).toBe("Indian Polity › Preamble");
    expect(topicPath({ id: "s", title: "Indian Polity" }, null)).toBe("Indian Polity");
    expect(topicPath(null, null)).toBe("");
  });
  it("labels a lesson section by number and heading", () => {
    expect(lessonSectionLabel(1, "Compare and connect")).toBe("Section 2: Compare and connect");
    expect(lessonSectionLabel(0, null)).toBe("Section 1");
    expect(lessonSectionLabel(null, "Intro")).toBe("Intro");
    expect(lessonSectionLabel(null, null)).toBe("");
  });
  it("joins subject, topic, lesson and lesson section for a saved excerpt", () => {
    expect(
      excerptLine({ subject: { id: "s", title: "Indian Polity" }, topic: { id: "t", title: "Historical Background" }, lessonTitle: "The Company Rule", lessonSection: { index: 1, heading: "Compare and connect" } }),
    ).toBe("Indian Polity › Historical Background · The Company Rule · Section 2: Compare and connect");
    expect(excerptLine({ subject: null, topic: null, lessonTitle: "Lesson", lessonSection: { index: null, heading: null } })).toBe("Lesson");
  });
  it("does the same for a search hit, and is empty for a note hit with no source", () => {
    expect(
      breadcrumbLine({ subject: { id: "s", title: "Geography" }, topic: { id: "t", title: "Monsoon" }, lesson: { id: "l", title: "Monsoon basics", sectionHeading: "Onset", sectionIndex: 0 }, note: null, section: null }),
    ).toBe("Geography › Monsoon · Monsoon basics · Section 1: Onset");
    expect(breadcrumbLine({ subject: null, topic: null, lesson: null, note: { id: "n", title: "N" }, section: null })).toBe("");
  });
  it("strips saved-excerpt blocks from a doc and never returns an empty doc", () => {
    const doc = { type: "doc" as const, content: [{ type: "paragraph" }, { type: "sourceExcerpt", attrs: { sourceId: "x" } }] };
    expect(stripExcerpts(doc).content).toEqual([{ type: "paragraph" }]);
    expect(stripExcerpts({ type: "doc", content: [{ type: "sourceExcerpt", attrs: { sourceId: "x" } }] }).content).toEqual([{ type: "paragraph" }]);
  });
});
