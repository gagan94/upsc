import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "../planner/user-shim";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const apiFetch = vi.fn();
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), apiFetch: (...a: unknown[]) => apiFetch(...a) }));

import { SlotPicker } from "./SlotPicker";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-08T04:00:00Z")); // 8 Dec 09:30 IST
  apiFetch.mockReset();
  apiFetch.mockResolvedValue({
    timezone: "Asia/Kolkata",
    slots: [
      { start: "2026-12-09T13:00:00Z", end: "2026-12-09T13:45:00Z" },
      { start: "2026-12-09T14:00:00Z", end: "2026-12-09T14:45:00Z" },
      { start: "2026-12-12T04:00:00Z", end: "2026-12-12T04:45:00Z" },
    ],
  });
});
afterEach(() => vi.useRealTimers());

describe("SlotPicker", () => {
  it("fetches the 14-day window, disables dates without slots, lists the day's slots", async () => {
    const onSelect = vi.fn();
    render(<SlotPicker mentorId="m1" onSelect={onSelect} selected={null} reloadKey={0} />);
    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/mentors/m1/slots?from=2026-12-08&to=2026-12-21"));
    const d9 = await screen.findByRole("button", { name: /\b9 Dec/ });
    expect(d9).toBeEnabled();
    expect(screen.getByRole("button", { name: /10 Dec/ })).toBeDisabled();
    const user = userEvent;
    await user.click(d9);
    await user.click(screen.getByRole("button", { name: "6:30 pm" }));
    expect(onSelect).toHaveBeenCalledWith({ start: "2026-12-09T13:00:00Z", end: "2026-12-09T13:45:00Z" });
    expect(screen.getByRole("button", { name: "7:30 pm" })).toBeInTheDocument();
  });

  it("pages the strip by 7 days", async () => {
    render(<SlotPicker mentorId="m1" onSelect={vi.fn()} selected={null} reloadKey={0} />);
    await screen.findByRole("button", { name: /\b9 Dec/ });
    const user = userEvent;
    expect(screen.queryByRole("button", { name: /\b16 Dec/ })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Next 7 days" }));
    expect(screen.getByRole("button", { name: /\b16 Dec/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /\b9 Dec/ })).toBeNull();
  });

  it("shows empty message when no slots", async () => {
    apiFetch.mockResolvedValue({ timezone: "Asia/Kolkata", slots: [] });
    render(<SlotPicker mentorId="m1" onSelect={vi.fn()} selected={null} reloadKey={0} />);
    expect(await screen.findByText(/No open slots/)).toBeInTheDocument();
  });
});
