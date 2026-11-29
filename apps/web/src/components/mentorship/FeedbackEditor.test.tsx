import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import userEvent from "../planner/user-shim";
import { beforeEach, describe, expect, it, vi } from "vitest";

const apiFetch = vi.fn();
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), apiFetch: (...a: unknown[]) => apiFetch(...a) }));

import { ApiError } from "@/lib/api";
import { FeedbackEditor } from "./FeedbackEditor";

beforeEach(() => {
  apiFetch.mockReset();
});

function fill() {
  fireEvent.change(screen.getByLabelText("What went well"), { target: { value: "Good structure" } });
  fireEvent.change(screen.getByLabelText("What to improve"), { target: { value: "Add examples" } });
  fireEvent.change(screen.getByLabelText("Next action"), { target: { value: "Write 2 answers" } });
}

describe("FeedbackEditor", () => {
  it("requires all three fields and says feedback is private", async () => {
    render(<FeedbackEditor bookingId="b1" onClose={vi.fn()} onPublished={vi.fn()} />);
    expect(screen.getByText("Private to the student")).toBeInTheDocument();
    const publish = screen.getByRole("button", { name: "Publish feedback" });
    expect(publish).toBeDisabled();
    fireEvent.change(screen.getByLabelText("What went well"), { target: { value: "x" } });
    fireEvent.change(screen.getByLabelText("What to improve"), { target: { value: "y" } });
    expect(publish).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Next action"), { target: { value: "z" } });
    expect(publish).toBeEnabled();
    expect(screen.getByText("1/2000", { selector: "[data-counter=wentWell]" })).toBeInTheDocument();
  });

  it("caps suggested tasks at 8", async () => {
    const user = userEvent;
    render(<FeedbackEditor bookingId="b1" onClose={vi.fn()} onPublished={vi.fn()} />);
    for (let i = 0; i < 8; i++) await user.click(screen.getByRole("button", { name: "Add suggested task" }));
    expect(screen.getAllByLabelText(/Task title/)).toHaveLength(8);
    expect(screen.getByRole("button", { name: "Add suggested task" })).toBeDisabled();
  });

  it("posts {wentWell, improve, nextAction, tasks} and reports published", async () => {
    apiFetch.mockResolvedValue({ feedback: {} });
    const onPublished = vi.fn();
    const user = userEvent;
    render(<FeedbackEditor bookingId="b1" onClose={vi.fn()} onPublished={onPublished} />);
    fill();
    await user.click(screen.getByRole("button", { name: "Add suggested task" }));
    await user.click(screen.getByRole("button", { name: "Add suggested task" }));
    fireEvent.change(screen.getAllByLabelText(/Task title/)[0], { target: { value: "Read Laxmikanth ch 5" } });
    fireEvent.change(screen.getAllByLabelText(/Due date/)[0], { target: { value: "2099-03-01" } });
    await user.click(screen.getByRole("button", { name: "Publish feedback" }));
    await waitFor(() => expect(onPublished).toHaveBeenCalled());
    expect(apiFetch.mock.calls[0][0]).toBe("/mentor/bookings/b1/feedback");
    expect(apiFetch.mock.calls[0][1].method).toBe("POST");
    // empty-title tasks are dropped
    expect(JSON.parse(apiFetch.mock.calls[0][1].body)).toEqual({
      wentWell: "Good structure",
      improve: "Add examples",
      nextAction: "Write 2 answers",
      tasks: [{ title: "Read Laxmikanth ch 5", dueDate: "2099-03-01" }],
    });
  });

  it("guards double submit", async () => {
    let resolve!: (v: unknown) => void;
    apiFetch.mockReturnValue(new Promise((r) => (resolve = r)));
    const user = userEvent;
    render(<FeedbackEditor bookingId="b1" onClose={vi.fn()} onPublished={vi.fn()} />);
    fill();
    const publish = screen.getByRole("button", { name: "Publish feedback" });
    await user.click(publish);
    await user.click(publish);
    expect(apiFetch).toHaveBeenCalledTimes(1);
    resolve({});
  });

  it("treats 409 already_published as published and says so", async () => {
    apiFetch.mockRejectedValue(new ApiError(409, "already_published", "x"));
    const onPublished = vi.fn();
    const user = userEvent;
    render(<FeedbackEditor bookingId="b1" onClose={vi.fn()} onPublished={onPublished} />);
    fill();
    await user.click(screen.getByRole("button", { name: "Publish feedback" }));
    await waitFor(() => expect(onPublished).toHaveBeenCalled());
  });

  it("shows an error on other failures and stays open", async () => {
    apiFetch.mockImplementation(async () => { throw new ApiError(500, "internal", "x"); });
    const onPublished = vi.fn();
    const user = userEvent;
    render(<FeedbackEditor bookingId="b1" onClose={vi.fn()} onPublished={onPublished} />);
    fill();
    await user.click(screen.getByRole("button", { name: "Publish feedback" }));
    await waitFor(() => expect(screen.getByText(/couldn't publish/i)).toBeInTheDocument());
    expect(onPublished).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Publish feedback" })).toBeEnabled();
  });
});
