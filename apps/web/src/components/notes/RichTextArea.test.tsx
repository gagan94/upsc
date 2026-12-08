import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { NoteDoc } from "@/lib/types";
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
});
