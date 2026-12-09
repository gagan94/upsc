import { describe, expect, it } from "vitest";
import { AFFAIRS_TABS, isAffairsTab } from "./affairs-tabs";
import { formatArticleDate, gsLabel, istDay, sourceLabel } from "./affairs-format";

describe("affairs helpers", () => {
  it("formats IST dates", () => {
    expect(formatArticleDate("2026-12-14T20:00:00Z")).toBe("Tue 15 Dec");
    expect(istDay("2026-12-14T20:00:00Z")).toBe("2026-12-15");
  });
  it("labels", () => {
    expect(gsLabel("GS2")).toBe("GS II");
    expect(gsLabel("Prelims")).toBe("Prelims");
    expect(sourceLabel("the_hindu")).toBe("The Hindu");
    expect(sourceLabel("other")).toBe("other");
  });
  it("tab ids round-trip", () => {
    for (const t of AFFAIRS_TABS) expect(isAffairsTab(t)).toBe(true);
    expect(isAffairsTab("x")).toBe(false);
  });
});
