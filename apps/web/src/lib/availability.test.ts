import { describe, expect, it } from "vitest";
import { MINUTE_OPTIONS, findOverlap, formatMinute, todayIST } from "./availability";
import { isWorkspaceView } from "./workspace-views";

describe("availability helpers", () => {
  it("offers 15-minute steps 0..1440", () => {
    expect(MINUTE_OPTIONS[0]).toBe(0);
    expect(MINUTE_OPTIONS[1]).toBe(15);
    expect(MINUTE_OPTIONS.at(-1)).toBe(1440);
    expect(MINUTE_OPTIONS).toHaveLength(97);
  });
  it("formats 12-hour labels", () => {
    expect(formatMinute(0)).toBe("12:00 am");
    expect(formatMinute(570)).toBe("9:30 am");
    expect(formatMinute(720)).toBe("12:00 pm");
    expect(formatMinute(1065)).toBe("5:45 pm");
    expect(formatMinute(1440)).toBe("12:00 am (midnight)");
  });
  it("detects overlap within a weekday but not touching windows", () => {
    expect(findOverlap([{ weekday: 0, startMinute: 600, endMinute: 660 }, { weekday: 0, startMinute: 660, endMinute: 720 }])).toBeNull();
    expect(findOverlap([{ weekday: 1, startMinute: 600, endMinute: 660 }, { weekday: 2, startMinute: 600, endMinute: 660 }])).toBeNull();
    expect(findOverlap([{ weekday: 3, startMinute: 600, endMinute: 700 }, { weekday: 3, startMinute: 660, endMinute: 720 }])).toBe(3);
    expect(findOverlap([{ weekday: 3, startMinute: 600, endMinute: 700 }, { weekday: 3, startMinute: 620, endMinute: 640 }])).toBe(3);
  });
  it("todayIST is the IST calendar date", () => {
    expect(todayIST(new Date("2026-12-01T20:00:00Z"))).toBe("2026-12-02");
    expect(todayIST(new Date("2026-12-01T10:00:00Z"))).toBe("2026-12-01");
  });
  it("validates workspace views", () => {
    expect(isWorkspaceView("log")).toBe(true);
    expect(isWorkspaceView("nope")).toBe(false);
    expect(isWorkspaceView(undefined)).toBe(false);
  });
});
