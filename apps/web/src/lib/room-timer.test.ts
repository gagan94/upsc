import { describe, expect, it } from "vitest";
import { roomTimerLabel } from "./room-timer";

describe("roomTimerLabel", () => {
  const start = "2026-12-08T13:00:00Z";
  it("counts down before start", () => {
    expect(roomTimerLabel(start, Date.parse("2026-12-08T12:47:26Z"))).toBe("Starts in 12:34");
  });
  it("counts elapsed after start", () => {
    expect(roomTimerLabel(start, Date.parse("2026-12-08T13:05:09Z"))).toBe("Elapsed 05:09");
  });
  it("includes hours past an hour", () => {
    expect(roomTimerLabel(start, Date.parse("2026-12-08T14:01:01Z"))).toBe("Elapsed 1:01:01");
  });
});
