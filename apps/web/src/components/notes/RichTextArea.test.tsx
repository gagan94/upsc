import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "../planner/user-shim";
import { describe, expect, it, vi } from "vitest";
import type { NoteDoc } from "@/lib/types";
import { excerpt } from "./fixtures";
import { RichTextArea } from "./RichTextArea";

const doc: NoteDoc = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "<img src=x onerror=alert(1)> plain" }] }] };

describe("RichTextArea", () => {
  it("renders the toolbar and the document as text, never as HTML", async () => {
    const { container } = render(<RichTextArea initialDoc={doc} onChange={vi.fn()} />);
    await waitFor(() => expect(screen.getByRole("textbox", { name: "Note body" })).toBeInTheDocument());
    for (const name of ["Heading", "Bullet list", "Numbered list", "Quote", "Bold", "Italic", "Highlight"]) {
      expect(screen.getByRole("button", { name })).toBeInTheDocument();
    }
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByRole("textbox", { name: "Note body" })).toHaveTextContent("<img src=x onerror=alert(1)> plain");
  });

  const withExcerpt: NoteDoc = {
    type: "doc",
    content: [
      { type: "paragraph", content: [{ type: "text", text: "my words" }] },
      { type: "sourceExcerpt", attrs: { sourceId: "x1" } },
      { type: "paragraph" },
    ],
  };

  it("shows a saved excerpt as a read-only card with its source line, from the server's data", async () => {
    render(<RichTextArea initialDoc={withExcerpt} excerpts={[excerpt("x1")]} onChange={vi.fn()} />);
    const card = await screen.findByTestId("source-excerpt");
    expect(card).toHaveTextContent("The Preamble secures justice, liberty, equality and fraternity.");
    expect(card).toHaveTextContent("Indian Polity › Historical Background · The Company Rule · Section 2: Compare and connect");
    expect(screen.getByRole("link", { name: "Open in lesson" })).toHaveAttribute("href", expect.stringMatching(/^\/learn\/lessons\/.+\?block=\d+$/));
  });

  it("shows a placeholder, not a quote, for an excerpt the server did not send", async () => {
    render(<RichTextArea initialDoc={withExcerpt} excerpts={[]} onChange={vi.fn()} />);
    expect(await screen.findByText("This saved excerpt is not available.")).toBeInTheDocument();
    expect(screen.queryByTestId("source-excerpt")).toBeNull();
  });

  it("marks the excerpt a deep link points at, and passes its id up when the user reviews it", async () => {
    const onReview = vi.fn();
    render(<RichTextArea initialDoc={withExcerpt} excerpts={[excerpt("x1", { status: "changed" })]} highlightedExcerptId="x1" onReviewExcerpt={onReview} onChange={vi.fn()} />);
    const card = await screen.findByTestId("source-excerpt");
    expect(card).toHaveAttribute("data-highlighted", "true");
    expect(card).toHaveTextContent("Source changed");
    await userEvent.click(screen.getByRole("button", { name: "Review" }));
    expect(onReview).toHaveBeenCalledWith("x1");
  });

  it("Remove takes the block out of the document, which is how the saved passage gets deleted on save", async () => {
    const onChange = vi.fn();
    render(<RichTextArea initialDoc={withExcerpt} excerpts={[excerpt("x1")]} onChange={onChange} />);
    await userEvent.click(await screen.findByRole("button", { name: "Remove" }));
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    const last = onChange.mock.calls[onChange.mock.calls.length - 1][0] as NoteDoc;
    expect(last.content.some((n) => n.type === "sourceExcerpt")).toBe(false);
    expect(screen.queryByTestId("source-excerpt")).toBeNull();
  });

  it("round-trips the excerpt block as only its id", async () => {
    const onChange = vi.fn();
    render(<RichTextArea initialDoc={withExcerpt} excerpts={[excerpt("x1")]} onChange={onChange} />);
    await userEvent.click(await screen.findByRole("button", { name: "Heading" }));
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    const json = onChange.mock.calls[onChange.mock.calls.length - 1][0] as NoteDoc;
    expect(json.content.find((n) => n.type === "sourceExcerpt")).toEqual({ type: "sourceExcerpt", attrs: { sourceId: "x1" } });
    expect(JSON.stringify(json)).not.toContain("Preamble");
  });
});
