import { render, screen, waitFor, within, fireEvent } from "@testing-library/react";
import userEvent from "../planner/user-shim";
import { beforeEach, describe, expect, it, vi } from "vitest";

const apiFetch = vi.fn();
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), apiFetch: (...a: unknown[]) => apiFetch(...a) }));

import { ApiError } from "@/lib/api";
import { AvailabilityEditor } from "./AvailabilityEditor";
import type { MentorOwnProfile } from "@/lib/types";

const profile: MentorOwnProfile = {
  headline: "Ex-IAS mentor",
  bio: "I help aspirants build discipline.",
  expertiseTags: ["Polity"],
  languages: ["English"],
  sessionMinutes: 45,
  meetingLink: "https://meet.example.com/a",
  timezone: "Asia/Kolkata",
  acceptsNew: true,
};
const availability = { rules: [{ id: "r1", weekday: 0, startMinute: 600, endMinute: 660 }], blocks: [{ id: "k1", date: "2099-01-05" }] };

beforeEach(() => {
  apiFetch.mockReset();
  apiFetch.mockResolvedValue({});
});

function day(name: string) {
  return screen.getByRole("group", { name });
}

describe("AvailabilityEditor", () => {
  it("renders windows as 12-hour IST labels per weekday", () => {
    render(<AvailabilityEditor profile={profile} availability={availability} />);
    expect(within(day("Monday")).getByLabelText("Start time")).toHaveDisplayValue("10:00 am");
    expect(within(day("Monday")).getByLabelText("End time")).toHaveDisplayValue("11:00 am");
    expect(screen.getByText("2099-01-05")).toBeInTheDocument();
    expect(screen.getByLabelText("Session length")).toHaveDisplayValue("45 minutes");
  });

  it("blocks save on overlapping windows with an inline error, allows touching windows", async () => {
    const user = userEvent;
    render(<AvailabilityEditor profile={profile} availability={availability} />);
    await user.click(within(day("Monday")).getByRole("button", { name: "Add window" }));
    const starts = within(day("Monday")).getAllByLabelText("Start time");
    const ends = within(day("Monday")).getAllByLabelText("End time");
    await user.selectOptions(starts[1], "10:30 am");
    await user.selectOptions(ends[1], "11:30 am");
    expect(within(day("Monday")).getByRole("alert")).toHaveTextContent(/overlap/i);
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    await user.selectOptions(starts[1], "11:00 am");
    expect(within(day("Monday")).queryByRole("alert")).toBeNull();
    expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
  });

  it("rejects a window whose end is not after its start", async () => {
    const user = userEvent;
    render(<AvailabilityEditor profile={profile} availability={availability} />);
    await user.selectOptions(within(day("Monday")).getByLabelText("End time"), "9:00 am");
    expect(within(day("Monday")).getByRole("alert")).toHaveTextContent(/after/i);
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  });

  it("saves exact PUT bodies for availability and the full profile", async () => {
    const user = userEvent;
    render(<AvailabilityEditor profile={profile} availability={availability} />);
    await user.click(within(day("Wednesday")).getByRole("button", { name: "Add window" }));
    await user.selectOptions(within(day("Wednesday")).getByLabelText("Start time"), "2:15 pm");
    await user.selectOptions(within(day("Wednesday")).getByLabelText("End time"), "4:15 pm");
    await user.selectOptions(screen.getByLabelText("Session length"), "60 minutes");
    await user.click(screen.getByRole("button", { name: "Remove block 2099-01-05" }));
    fireEvent.change(screen.getByLabelText("Block a date"), { target: { value: "2099-02-01" } });
    await user.click(screen.getByRole("button", { name: "Add date" }));
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.getByText("Availability saved")).toBeInTheDocument());
    const calls = apiFetch.mock.calls.map((c) => [c[0], c[1].method, JSON.parse(c[1].body)]);
    expect(calls).toContainEqual([
      "/mentor/availability",
      "PUT",
      {
        rules: [
          { weekday: 0, startMinute: 600, endMinute: 660 },
          { weekday: 2, startMinute: 855, endMinute: 975 },
        ],
        blocks: ["2099-02-01"],
      },
    ]);
    expect(calls).toContainEqual(["/mentor/profile", "PUT", { ...profile, sessionMinutes: 60 }]);
  });

  it("sends meetingLink null when empty, validates https", async () => {
    const user = userEvent;
    render(<AvailabilityEditor profile={profile} availability={availability} />);
    const link = screen.getByLabelText("Meeting link");
    fireEvent.change(link, { target: { value: "http://x.com" } });
    expect(screen.getByText(/https/i, { selector: "[role=alert]" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    fireEvent.change(link, { target: { value: "" } });
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.getByText("Availability saved")).toBeInTheDocument());
    const p = apiFetch.mock.calls.find((c) => c[0] === "/mentor/profile")!;
    expect(JSON.parse(p[1].body).meetingLink).toBeNull();
  });

  it("shows the server validation message", async () => {
    apiFetch.mockRejectedValue(new ApiError(400, "validation_failed", "rules: too many"));
    const user = userEvent;
    render(<AvailabilityEditor profile={profile} availability={availability} />);
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.getByText(/rules: too many/)).toBeInTheDocument());
    expect(screen.queryByText("Availability saved")).toBeNull();
  });
});
