import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "../planner/user-shim";
import { beforeEach, describe, expect, it, vi } from "vitest";

const apiFetch = vi.fn();
const push = vi.fn();
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), apiFetch: (...a: unknown[]) => apiFetch(...a) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

import { ApiError } from "@/lib/api";
import { BookingForm } from "./BookingForm";

const slot = { start: "2026-12-08T13:00:00Z", end: "2026-12-08T13:45:00Z" };
beforeEach(() => { apiFetch.mockReset(); push.mockReset(); });

describe("BookingForm", () => {
  it("blocks submit under 10 chars, shows a counter and the summary", async () => {
    const user = userEvent;
    render(<BookingForm mentorId="m1" mentorName="Asha Rao" slot={slot} onSlotTaken={vi.fn()} />);
    const btn = screen.getByRole("button", { name: "Confirm booking" });
    expect(btn).toBeDisabled();
    await user.type(screen.getByLabelText(/Session goal/), "short");
    expect(screen.getByText("5/300")).toBeInTheDocument();
    expect(btn).toBeDisabled();
    await user.type(screen.getByLabelText(/Session goal/), " enough text");
    expect(btn).toBeEnabled();
    expect(screen.getByText("Review and confirm")).toBeInTheDocument();
    expect(screen.getByText("Asha Rao")).toBeInTheDocument();
    expect(screen.getByText("Tue 8 Dec, 6:30 pm IST")).toBeInTheDocument();
  });

  it("posts the booking and routes to sessions", async () => {
    apiFetch.mockResolvedValue({ booking: {} });
    const user = userEvent;
    render(<BookingForm mentorId="m1" mentorName="Asha Rao" slot={slot} onSlotTaken={vi.fn()} />);
    await user.type(screen.getByLabelText(/Session goal/), "Polity answer writing");
    await user.click(screen.getByRole("button", { name: "Confirm booking" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/mentorship?tab=sessions&booked=1"));
    const [path, init] = apiFetch.mock.calls[0];
    expect(path).toBe("/bookings");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({ mentorId: "m1", start: slot.start, goal: "Polity answer writing" });
  });

  it("calls onSlotTaken on 409 slot_taken", async () => {
    apiFetch.mockRejectedValue(new ApiError(409, "slot_taken", "taken"));
    const onSlotTaken = vi.fn();
    const user = userEvent;
    render(<BookingForm mentorId="m1" mentorName="A" slot={slot} onSlotTaken={onSlotTaken} />);
    await user.type(screen.getByLabelText(/Session goal/), "Polity answer writing");
    await user.click(screen.getByRole("button", { name: "Confirm booking" }));
    await waitFor(() => expect(onSlotTaken).toHaveBeenCalled());
    expect(push).not.toHaveBeenCalled();
  });

  it("shows a generic error on other failures", async () => {
    apiFetch.mockRejectedValue(new ApiError(500, "internal", "boom"));
    const user = userEvent;
    render(<BookingForm mentorId="m1" mentorName="A" slot={slot} onSlotTaken={vi.fn()} />);
    await user.type(screen.getByLabelText(/Session goal/), "Polity answer writing");
    await user.click(screen.getByRole("button", { name: "Confirm booking" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/couldn't book/i);
  });
});
