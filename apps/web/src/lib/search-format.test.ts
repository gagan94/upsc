import { describe, expect, it } from "vitest";
describe("subject and topic scope", () => {
  it("adds subject and topic to the API and page paths only when set", async () => {
    const { searchApiPath, searchPagePath } = await import("./search-format");
    expect(searchApiPath("fed", "all")).toBe("/search?q=fed&type=all");
    expect(searchApiPath("fed", "notes", "c1", { subject: "s1", topic: "t1" })).toBe("/search?q=fed&type=notes&subject=s1&topic=t1&cursor=c1");
    expect(searchPagePath("fed", "all", { subject: "s1" })).toBe("/search?q=fed&subject=s1");
    expect(searchPagePath("fed")).toBe("/search?q=fed");
  });
});
