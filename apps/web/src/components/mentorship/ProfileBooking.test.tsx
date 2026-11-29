import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "../planner/user-shim";
import { beforeEach, describe, expect, it, vi } from "vitest";

const apiFetch = vi.fn();
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), apiFetch: (...a: unknown[]) => apiFetch(...a) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

import { ApiError } from "@/lib/api";
import { ProfileBooking } from "./ProfileBooking";

beforeEach(() => {
  apiFetch.mockReset();
});

describe("ProfileBooking", () => {
  it("on 409 shows 'Slot just taken' and re-fetches the slots", async () => {
    const future = new Date(Date.now() + 2 * 86400_000);
    const slot = { start: future.toISOString(), end: new Date(future.getTime() + 45 * 60000).toISOString() };
    apiFetch.mockImplementation(async (p: string, init?: RequestInit) => {
      if (p.startsWith("/mentors/m1/slots")) return { timezone: "Asia/Kolkata", slots: [slot] };
      if (p === "/bookings" && init?.method === "POST") throw new ApiError(409, "slot_taken", "taken");
      throw new Error(p);
    });
    const user = userEvent;
    render(<ProfileBooking mentorId="m1" mentorName="Asha" />);
    const dayBtns = await screen.findAllByRole("button", { name: /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun) \d/ });
    await user.click(dayBtns.find((b) => !(b as HTMLButtonElement).disabled)!);
    await user.click(await screen.findByRole("button", { name: /(am|pm)$/ }));
    await user.type(screen.getByLabelText(/Session goal/), "Polity answer writing");
    const before = apiFetch.mock.calls.filter((c) => String(c[0]).includes("/slots")).length;
    await user.click(screen.getByRole("button", { name: "Confirm booking" }));
    expect(await screen.findByText("Slot just taken — pick another time")).toBeInTheDocument();
    await waitFor(() => expect(apiFetch.mock.calls.filter((c) => String(c[0]).includes("/slots")).length).toBe(before + 1));
    expect(screen.queryByRole("button", { name: "Confirm booking" })).toBeNull();
  });
});
