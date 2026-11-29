import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "../planner/user-shim";
import { beforeEach, describe, expect, it, vi } from "vitest";

const apiFetch = vi.fn();
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), apiFetch: (...a: unknown[]) => apiFetch(...a) }));

import { ApiError } from "@/lib/api";
import { FeedbackPanel } from "./FeedbackPanel";

const fb = {
  wentWell: "Clear structure", improve: "Add examples", nextAction: "Write 2 answers", publishedAt: "2026-12-08T14:00:00Z",
  tasks: [
    { id: "t1", title: "Practise ethics case", dueDate: "2026-12-10", added: false },
    { id: "t2", title: "Read ARC report", dueDate: null, added: true },
  ],
};
beforeEach(() => { apiFetch.mockReset(); });

describe("FeedbackPanel", () => {
  it("shows the awaiting state for null feedback", () => {
    render(<FeedbackPanel bookingId="b1" feedback={null} canAdd />);
    expect(screen.getByText("Awaiting mentor feedback")).toBeInTheDocument();
  });
  it("shows the three sections and tasks, with initially added ones flagged", () => {
    render(<FeedbackPanel bookingId="b1" feedback={fb} canAdd />);
    expect(screen.getByText("Clear structure")).toBeInTheDocument();
    expect(screen.getByText("Add examples")).toBeInTheDocument();
    expect(screen.getByText("Write 2 answers")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /Add to planner/ })).toHaveLength(1);
    expect(screen.getByRole("button", { name: /Added/ })).toBeDisabled();
  });
  it("adds a task once and flips to Added", async () => {
    apiFetch.mockResolvedValue({ task: {} });
    const user = userEvent;
    render(<FeedbackPanel bookingId="b1" feedback={fb} canAdd />);
    await user.click(screen.getByRole("button", { name: /Add to planner/ }));
    await waitFor(() => expect(screen.getAllByRole("button", { name: /Added/ })).toHaveLength(2));
    expect(apiFetch).toHaveBeenCalledTimes(1);
    expect(apiFetch.mock.calls[0][0]).toBe("/bookings/b1/feedback/tasks/t1/add");
    expect(apiFetch.mock.calls[0][1].method).toBe("POST");
  });
  it("treats 409 conflict as already added", async () => {
    apiFetch.mockRejectedValue(new ApiError(409, "conflict", "c"));
    const user = userEvent;
    render(<FeedbackPanel bookingId="b1" feedback={fb} canAdd />);
    await user.click(screen.getByRole("button", { name: /Add to planner/ }));
    await waitFor(() => expect(screen.getAllByRole("button", { name: /Added/ })).toHaveLength(2));
  });
  it("shows an error on other failures and keeps the button", async () => {
    apiFetch.mockRejectedValue(new ApiError(500, "internal", "x"));
    const user = userEvent;
    render(<FeedbackPanel bookingId="b1" feedback={fb} canAdd />);
    await user.click(screen.getByRole("button", { name: /Add to planner/ }));
    await waitFor(() => expect(screen.getByText(/couldn't add/i)).toBeInTheDocument());
    expect(screen.getByRole("button", { name: /Add to planner/ })).toBeEnabled();
  });
  it("is read-only without canAdd", () => {
    render(<FeedbackPanel bookingId="b1" feedback={fb} canAdd={false} />);
    expect(screen.getByText("Practise ethics case")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });
});
