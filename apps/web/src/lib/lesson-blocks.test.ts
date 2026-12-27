import { describe, expect, it } from "vitest";
import { blockText, sectionOfEachBlock } from "./lesson-blocks";

describe("lesson blocks", () => {
  it("builds block text the way the server does: lists are title and items on separate lines", () => {
    expect(blockText({ type: "paragraph", text: "  Hello  " })).toBe("Hello");
    expect(blockText({ type: "list", title: "Key points", items: ["a", " ", "b"] })).toBe("Key points\na\nb");
    expect(blockText({ type: "list", items: ["a"] })).toBe("a");
    expect(blockText({ type: "image" })).toBe("");
  });
  it("numbers lesson sections: each heading starts one, text before the first heading is section 0", () => {
    expect(sectionOfEachBlock([{ type: "heading" }, { type: "paragraph" }, { type: "heading" }, { type: "list" }])).toEqual([0, 0, 1, 1]);
    expect(sectionOfEachBlock([{ type: "paragraph" }, { type: "heading" }, { type: "paragraph" }])).toEqual([0, 1, 1]);
    expect(sectionOfEachBlock([])).toEqual([]);
  });
});
