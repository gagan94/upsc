import { describe, expect, it } from "vitest";
import { dayKeyIst, groupSlotsByDay, stripDays, slotTimeLabel } from "./slot-days";

describe("slot-days", () => {
  it("builds 14 consecutive IST days from today", () => {
    const days = stripDays(new Date("2026-12-08T20:00:00Z")); // 9 Dec 01:30 IST
    expect(days).toHaveLength(14);
    expect(days[0]).toBe("2026-12-09");
    expect(days[13]).toBe("2026-12-22");
  });
  it("keys a slot by its IST date", () => {
    expect(dayKeyIst("2026-12-08T19:00:00Z")).toBe("2026-12-09");
  });
  it("groups slots by IST day", () => {
    const g = groupSlotsByDay([{ start: "2026-12-08T13:00:00Z", end: "x" }, { start: "2026-12-08T19:00:00Z", end: "y" }]);
    expect([...g.keys()]).toEqual(["2026-12-08", "2026-12-09"]);
  });
  it("labels a slot time in IST", () => {
    expect(slotTimeLabel("2026-12-08T13:00:00Z")).toBe("6:30 pm");
  });
});
