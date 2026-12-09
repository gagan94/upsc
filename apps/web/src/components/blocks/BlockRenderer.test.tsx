import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { selectionToAnchor, quoteMatches } from "@/lib/selection-anchor";
import { BlockRenderer } from "./BlockRenderer";
import type { Block } from "@/lib/types";

const blocks: Block[] = [
  { id: "b1", type: "heading", level: 2, text: "Heading" },
  { id: "b2", type: "paragraph", text: "The Finance Commission devolves taxes." },
  { id: "b3", type: "list", items: ["alpha", "beta"] },
  { id: "b4", type: "quote", text: "A quote" },
];

describe("BlockRenderer", () => {
  it("renders block types with ids", () => {
    const { container } = render(<BlockRenderer blocks={blocks} />);
    expect(container.querySelector("h2[data-block-id=b1]")?.textContent).toBe("Heading");
    expect(container.querySelector("p[data-block-id=b2]")).not.toBeNull();
    expect(container.querySelectorAll("ul[data-block-id=b3] li")).toHaveLength(2);
    expect(container.querySelector("blockquote[data-block-id=b4]")).not.toBeNull();
    expect(container.querySelector("ul[data-block-id=b3]")?.textContent).toBe("alpha\nbeta");
  });

  it("wraps a highlight in mark and drops a stale one", () => {
    const { container } = render(
      <BlockRenderer
        blocks={blocks}
        highlights={[
          { id: "h1", blockId: "b2", start: 4, end: 20, quote: "Finance Commissi" },
          { id: "h2", blockId: "b2", start: 0, end: 3, quote: "xxx" },
        ]}
      />,
    );
    const marks = container.querySelectorAll("mark");
    expect(marks).toHaveLength(1);
    expect(marks[0].textContent).toBe("Finance Commissi");
    expect(container.querySelector("p")?.textContent).toBe("The Finance Commission devolves taxes.");
  });

  it("highlights inside a list item using block offsets", () => {
    const { container } = render(<BlockRenderer blocks={blocks} highlights={[{ id: "h", blockId: "b3", start: 6, end: 10, quote: "beta" }]} />);
    expect(container.querySelector("li:nth-child(2) mark")?.textContent).toBe("beta");
  });

  it("escapes markup in text", () => {
    const { container } = render(<BlockRenderer blocks={[{ id: "b1", type: "paragraph", text: "<script>alert(1)</script>" }]} />);
    expect(container.querySelector("script")).toBeNull();
    expect(container.textContent).toContain("<script>");
  });
});

describe("selectionToAnchor", () => {
  function setup() {
    const { container } = render(<BlockRenderer blocks={blocks} />);
    return container.firstElementChild as HTMLElement;
  }
  it("returns offsets within a paragraph", () => {
    const root = setup();
    const text = root.querySelector("p")!.firstChild!;
    const range = document.createRange();
    range.setStart(text, 4);
    range.setEnd(text, 20);
    const sel = window.getSelection()!;
    sel.removeAllRanges();
    sel.addRange(range);
    const a = selectionToAnchor(sel, root);
    expect(a).toEqual({ blockId: "b2", start: 4, end: 20, quote: "Finance Commissi", clipped: false });
    expect(quoteMatches("The Finance Commission devolves taxes.", a!)).toBe(true);
  });
  it("returns null outside the root and flags multi-block selections", () => {
    const root = setup();
    const outside = document.createElement("p");
    outside.textContent = "outside";
    document.body.appendChild(outside);
    const sel = window.getSelection()!;
    const r1 = document.createRange();
    r1.selectNodeContents(outside);
    sel.removeAllRanges();
    sel.addRange(r1);
    expect(selectionToAnchor(sel, root)).toBeNull();
    const r2 = document.createRange();
    r2.setStart(root.querySelector("p")!.firstChild!, 4);
    r2.setEnd(root.querySelector("blockquote")!.firstChild!, 3);
    sel.removeAllRanges();
    sel.addRange(r2);
    const a = selectionToAnchor(sel, root);
    expect(a?.clipped).toBe(true);
    expect(a?.blockId).toBe("b2");
    expect(a?.quote).toBe("Finance Commission devolves taxes.");
  });
});
