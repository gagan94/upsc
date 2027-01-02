import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "../planner/user-shim";
import { beforeEach, describe, expect, it, vi } from "vitest";

const apiFetch = vi.fn();
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), apiFetch: (...a: unknown[]) => apiFetch(...a) }));

// Reading progress has its own test; here it would take the queued API replies.
vi.mock("@/components/learn/useReadingProgress", () => ({ useReadingProgress: vi.fn() }));

import type { LessonDetail } from "@/lib/types";
import { LessonReader } from "./LessonReader";

const lesson = (o: Partial<LessonDetail> = {}): LessonDetail => ({
  id: "lesson-1",
  title: "The Company Rule",
  summary: "s",
  subject: { id: "s1", slug: "indian-polity", title: "Indian Polity" },
  module: { id: "m1", title: "Historical Background" },
  topic: { id: "t1", title: "Making of the Constitution" },
  blocks: [
    { index: 0, type: "heading", level: 2, text: "Making of the Constitution" },
    { index: 1, type: "paragraph", text: "The Constituent Assembly framed the Constitution between December 1946 and November 1949." },
    { index: 2, type: "paragraph", text: "Dr B. R. Ambedkar chaired the Drafting Committee." },
    { index: 3, type: "heading", level: 2, text: "Adoption" },
    { index: 4, type: "list", style: "bullet", title: "Key points", items: ["Adopted 26 November 1949", "Enforced 26 January 1950"] },
  ],
  sections: [
    { index: 0, heading: "Making of the Constitution" },
    { index: 1, heading: "Adoption" },
  ],
  previous: null,
  next: { id: "lesson-2", title: "Preamble" },
  ...o,
});

const targets = {
  lesson: { id: "lesson-1", title: "The Company Rule", topic: { id: "t1", title: "Making of the Constitution" }, subject: { id: "s1", title: "Indian Polity" } },
  recentNotes: [],
  notesLinkedToThisLesson: [],
  suggested: null,
};

/** Fakes a browser selection of `text` inside the element, from character `from` to `to` of its text. */
function select(el: Element, from: number, to: number) {
  const node = el.firstChild as Text;
  const range = document.createRange();
  range.setStart(node, from);
  range.setEnd(node, to);
  const sel = window.getSelection()!;
  sel.removeAllRanges();
  sel.addRange(range);
  act(() => {
    document.dispatchEvent(new Event("selectionchange"));
  });
}

beforeEach(() => {
  apiFetch.mockReset();
  apiFetch.mockResolvedValue(targets);
  window.getSelection()?.removeAllRanges();
});

describe("LessonReader", () => {
  it("shows the lesson with its blocks, a breadcrumb back to the subject, and Previous/Next", () => {
    render(<LessonReader lesson={lesson()} />);
    expect(screen.getByRole("heading", { level: 1, name: "The Company Rule" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Indian Polity" })).toHaveAttribute("href", "/learn/indian-polity");
    expect(screen.getByRole("heading", { level: 2, name: "Adoption" })).toHaveAttribute("id", "section-1");
    expect(screen.getByText("Key points")).toBeInTheDocument();
    expect(screen.getByText("Enforced 26 January 1950")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Preamble →" })).toHaveAttribute("href", "/learn/lessons/lesson-2");
    expect(screen.queryByRole("link", { name: /← (?!Back)/ })).toBeNull();
  });

  it("shows how far the student has read, a contents list and the way back to the module", () => {
    render(<LessonReader lesson={lesson({ progress: { status: "in_progress", pct: 33, lastSection: 1 } })} />);
    expect(screen.getByRole("progressbar", { name: "Lesson progress" })).toHaveAttribute("aria-valuenow", "33");
    expect(screen.getByText("33% read · Section 2 of 2")).toBeInTheDocument();
    const contents = screen.getByRole("navigation", { name: "Contents" });
    expect(within(contents).getByRole("link", { name: "Adoption" })).toHaveAttribute("href", "#section-1");
    expect(screen.getByRole("link", { name: "← Back to module" })).toHaveAttribute("href", "/learn/indian-polity#module-m1");
  });

  it("renders text as text, never as HTML", () => {
    const { container } = render(<LessonReader lesson={lesson({ blocks: [{ index: 0, type: "paragraph", text: "<img src=x onerror=alert(1)> hi" }] })} />);
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByText(/<img src=x/)).toBeInTheDocument();
  });

  it("tapping Save beside a paragraph opens Save to notes with the whole paragraph from that block", async () => {
    apiFetch.mockResolvedValueOnce(targets).mockResolvedValueOnce({
      note: { id: "n1", title: "The Company Rule" },
      section: { id: "a", title: "Making", version: 2 },
      source: { id: "x1" },
      openUrl: "/notes/n1?section=a&source=x1",
    });
    render(<LessonReader lesson={lesson()} />);
    await userEvent.click(screen.getByRole("button", { name: "Save paragraph 3 to notes" }));
    const dialog = await screen.findByRole("dialog", { name: "Save to notes" });
    expect(within(dialog).getByText("Dr B. R. Ambedkar chaired the Drafting Committee.")).toBeInTheDocument();
    expect(apiFetch).toHaveBeenCalledWith("/notes/save-targets?sourceType=lesson&sourceId=lesson-1");
    const save = within(dialog).getByRole("button", { name: "Save to notes" });
    await waitFor(() => expect(save).toBeEnabled());
    await userEvent.click(save);
    expect(await within(dialog).findByRole("link", { name: "Open note" })).toBeInTheDocument();
    const body = JSON.parse(apiFetch.mock.calls.find((c) => c[0] === "/notes/from-source")![1].body);
    expect(body.source).toEqual({ type: "lesson", activityId: "lesson-1", blockId: "2", start: 0, end: 49, quote: "Dr B. R. Ambedkar chaired the Drafting Committee." });
    await userEvent.click(within(dialog).getByRole("button", { name: "Done" }));
    expect(await screen.findByRole("link", { name: "Open note" })).toHaveAttribute("href", "/notes/n1?section=a&source=x1");
  });

  it("selecting text offers Save to notes with that text and its offsets inside the block", async () => {
    render(<LessonReader lesson={lesson()} />);
    const p = screen.getByText(/Constituent Assembly framed/);
    select(p, 4, 24); // "Constituent Assembly"
    const bar = await screen.findByRole("region", { name: "Save selection" });
    expect(bar).toHaveTextContent("Constituent Assembly");
    await userEvent.click(within(bar).getByRole("button", { name: "Save to notes" }));
    await screen.findByRole("dialog", { name: "Save to notes" });
    apiFetch.mockResolvedValueOnce({ note: { id: "n", title: "T" }, section: { id: "s", title: "S", version: 1 }, source: { id: "x" }, openUrl: "/notes/n" });
    const save = screen.getByRole("button", { name: "Save to notes", hidden: false });
    await waitFor(() => expect(save).toBeEnabled());
    await userEvent.click(save);
    await waitFor(() => expect(apiFetch.mock.calls.some((c) => c[0] === "/notes/from-source")).toBe(true));
    const body = JSON.parse(apiFetch.mock.calls.find((c) => c[0] === "/notes/from-source")![1].body);
    expect(body.source).toMatchObject({ blockId: "1", start: 4, end: 24, quote: "Constituent Assembly" });
  });

  it("asks the user to stay inside one paragraph when the selection spans two", async () => {
    render(<LessonReader lesson={lesson()} />);
    const a = screen.getByText(/Constituent Assembly framed/).firstChild as Text;
    const b = screen.getByText(/Dr B\. R\. Ambedkar/).firstChild as Text;
    const range = document.createRange();
    range.setStart(a, 0);
    range.setEnd(b, 5);
    const sel = window.getSelection()!;
    sel.removeAllRanges();
    sel.addRange(range);
    act(() => {
      document.dispatchEvent(new Event("selectionchange"));
    });
    expect(await screen.findByText("Select text inside one paragraph or list.")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Save selection" })).toBeNull();
  });

  it("ignores a selection outside the lesson text, and clearing the selection hides the bar", async () => {
    render(
      <>
        <p>outside text</p>
        <LessonReader lesson={lesson()} />
      </>,
    );
    select(screen.getByText("outside text"), 0, 7);
    expect(screen.queryByRole("region", { name: "Save selection" })).toBeNull();
    select(screen.getByText(/Dr B\. R\. Ambedkar/), 0, 5);
    await screen.findByRole("region", { name: "Save selection" });
    window.getSelection()!.removeAllRanges();
    act(() => {
      document.dispatchEvent(new Event("selectionchange"));
    });
    await waitFor(() => expect(screen.queryByRole("region", { name: "Save selection" })).toBeNull());
  });

  it("marks the block a saved passage points at", () => {
    render(<LessonReader lesson={lesson()} focusBlock={2} />);
    expect(document.getElementById("block-2")).toHaveClass("ring-2");
    expect(document.getElementById("block-1")).not.toHaveClass("ring-2");
  });

  it("scrolls to the section a search result points at", () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    render(<LessonReader lesson={lesson()} focusSection={1} />);
    expect(scroll).toHaveBeenCalled();
    expect(scroll.mock.instances[0]).toBe(document.getElementById("section-1"));
  });

  it("does not offer Save beside a block with no text", () => {
    render(<LessonReader lesson={lesson({ blocks: [{ index: 0, type: "image" }, { index: 1, type: "paragraph", text: "Words" }] })} />);
    expect(screen.queryByRole("button", { name: "Save paragraph 1 to notes" })).toBeNull();
    expect(screen.getByRole("button", { name: "Save paragraph 2 to notes" })).toBeInTheDocument();
  });
});
