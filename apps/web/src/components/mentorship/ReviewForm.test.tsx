import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "../planner/user-shim";
import { beforeEach, describe, expect, it, vi } from "vitest";

const apiFetch = vi.fn();
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), apiFetch: (...a: unknown[]) => apiFetch(...a) }));

import { ApiError } from "@/lib/api";
import { ReviewForm } from "./ReviewForm";

beforeEach(() => { apiFetch.mockReset(); });

describe("ReviewForm", () => {
  it("has an accessible star group, a public notice and requires stars and text", async () => {
    const user = userEvent;
    render(<ReviewForm bookingId="b1" />);
    expect(screen.getByRole("group", { name: /rating/i })).toBeInTheDocument();
    expect(screen.getAllByRole("radio")).toHaveLength(5);
    expect(screen.getByLabelText("1 star")).toBeInTheDocument();
    expect(screen.getByLabelText("5 stars")).toBeInTheDocument();
    expect(screen.getByText("Your review will be public on the mentor's profile")).toBeInTheDocument();
    const submit = screen.getByRole("button", { name: "Submit review" });
    expect(submit).toBeDisabled();
    await user.click(screen.getByLabelText("4 stars"));
    expect(submit).toBeDisabled();
    await user.type(screen.getByLabelText(/Your review/), "Very helpful");
    expect(screen.getByText("12/1000")).toBeInTheDocument();
    expect(submit).toBeEnabled();
  });
  it("posts {stars, body} and replaces the form with thanks", async () => {
    apiFetch.mockResolvedValue({ review: {} });
    const user = userEvent;
    render(<ReviewForm bookingId="b1" />);
    await user.click(screen.getByLabelText("4 stars"));
    await user.type(screen.getByLabelText(/Your review/), "Very helpful");
    await user.click(screen.getByRole("button", { name: "Submit review" }));
    await waitFor(() => expect(screen.getByText("Thanks — your review is public")).toBeInTheDocument());
    expect(apiFetch.mock.calls[0][0]).toBe("/bookings/b1/review");
    expect(JSON.parse(apiFetch.mock.calls[0][1].body)).toEqual({ stars: 4, body: "Very helpful" });
    expect(screen.queryByRole("button", { name: "Submit review" })).toBeNull();
  });
  it("shows already submitted on 409 already_reviewed", async () => {
    apiFetch.mockRejectedValue(new ApiError(409, "already_reviewed", "x"));
    const user = userEvent;
    render(<ReviewForm bookingId="b1" />);
    await user.click(screen.getByLabelText("2 stars"));
    await user.type(screen.getByLabelText(/Your review/), "ok");
    await user.click(screen.getByRole("button", { name: "Submit review" }));
    await waitFor(() => expect(screen.getByText(/already submitted/i)).toBeInTheDocument());
    expect(screen.queryByRole("button", { name: "Submit review" })).toBeNull();
  });
  it("shows an error on other failures", async () => {
    apiFetch.mockRejectedValue(new ApiError(500, "internal", "x"));
    const user = userEvent;
    render(<ReviewForm bookingId="b1" />);
    await user.click(screen.getByLabelText("2 stars"));
    await user.type(screen.getByLabelText(/Your review/), "ok");
    await user.click(screen.getByRole("button", { name: "Submit review" }));
    await waitFor(() => expect(screen.getByText(/couldn't submit/i)).toBeInTheDocument());
    expect(screen.getByRole("button", { name: "Submit review" })).toBeEnabled();
  });
});
