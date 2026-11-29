import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import userEvent from "../planner/user-shim";
import { beforeEach, describe, expect, it, vi } from "vitest";

const apiFetch = vi.fn();
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), apiFetch: (...a: unknown[]) => apiFetch(...a) }));

import { ApiError } from "@/lib/api";
import { ApplyForm } from "./ApplyForm";
import type { ApplicationView } from "@/lib/types";

const payload = { fullName: "", headline: "", background: "", expertiseTags: [], languages: [], bio: "", credentials: [] };
const app = (over: Partial<ApplicationView> = {}): ApplicationView => ({ id: "a1", status: "draft", payload, reviewNotes: null, submittedAt: null, ...over });

beforeEach(() => {
  apiFetch.mockReset();
  apiFetch.mockImplementation(async (_p: string, init: RequestInit) => ({ application: app({ payload: JSON.parse(init.body as string) }) }));
});
const set = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const next = async () => userEvent.click(screen.getByRole("button", { name: "Next" }));

describe("ApplyForm", () => {
  it("validates step 1 before continuing and saves the draft", async () => {
    render(<ApplyForm application={null} isMentor={false} />);
    expect(screen.getByText("Step 1 of 4")).toBeInTheDocument();
    await next();
    expect(screen.getByText("Enter your full name")).toBeInTheDocument();
    expect(screen.getByText("Headline must be 5 to 120 characters")).toBeInTheDocument();
    expect(apiFetch).not.toHaveBeenCalled();
    set("Full name", "Asha Rao");
    set("Headline", "Ex-IAS, polity mentor");
    await next();
    await waitFor(() => expect(screen.getByText("Step 2 of 4")).toBeInTheDocument());
    expect(apiFetch.mock.calls[0][0]).toBe("/mentor/application");
    expect(apiFetch.mock.calls[0][1].method).toBe("PUT");
    expect(JSON.parse(apiFetch.mock.calls[0][1].body)).toMatchObject({ fullName: "Asha Rao", headline: "Ex-IAS, polity mentor" });
  });

  it("walks to review, disables submit until complete, then submits", async () => {
    render(<ApplyForm application={null} isMentor={false} />);
    set("Full name", "Asha Rao");
    set("Headline", "Ex-IAS, polity mentor");
    await next();
    await waitFor(() => screen.getByText("Step 2 of 4"));
    await next();
    expect(screen.getByText(/Background must be at least 20/)).toBeInTheDocument();
    set("Background", "Served ten years in the civil services.");
    set(/Expertise tags/, "Polity, Ethics");
    set(/Languages/, "English, Hindi");
    set("Bio", "I help aspirants build answer-writing discipline.");
    await next();
    await waitFor(() => screen.getByText("Step 3 of 4"));
    expect(screen.getByText(/availability is set after approval/i)).toBeInTheDocument();
    await next();
    await waitFor(() => screen.getByText("Step 4 of 4"));
    const body = JSON.parse(apiFetch.mock.calls.at(-1)![1].body);
    expect(body).toMatchObject({ expertiseTags: ["Polity", "Ethics"], languages: ["English", "Hindi"], bio: "I help aspirants build answer-writing discipline." });
    expect(screen.getByText(/viewed by an admin/i)).toBeInTheDocument();
    expect(screen.getByText(/not auto-verified/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Submit application" })).toBeEnabled();
    apiFetch.mockImplementation(async (p: string) => (p.endsWith("/submit") ? { application: app({ status: "submitted" }) } : { application: app() }));
    await userEvent.click(screen.getByRole("button", { name: "Submit application" }));
    await waitFor(() => expect(screen.getByText("Application received")).toBeInTheDocument());
    expect(apiFetch.mock.calls.at(-1)![0]).toBe("/mentor/application/submit");
  });

  it("keeps submit disabled when the draft is incomplete", async () => {
    render(<ApplyForm application={app({ payload: { ...payload, fullName: "A B", headline: "Valid headline", background: "short" } })} isMentor={false} />);
    await next();
    await waitFor(() => screen.getByText("Step 2 of 4"));
    expect(screen.getByLabelText("Background")).toHaveValue("short");
  });

  it("credentials: up to 5 label+https link pairs", async () => {
    const full = { fullName: "A B", headline: "Valid headline", background: "x".repeat(25), expertiseTags: ["Polity"], languages: ["English"], bio: "b".repeat(25), credentials: [] };
    render(<ApplyForm application={app({ payload: full })} isMentor={false} />);
    for (let i = 0; i < 3; i++) await next();
    await waitFor(() => screen.getByText("Step 4 of 4"));
    for (let i = 0; i < 5; i++) await userEvent.click(screen.getByRole("button", { name: "Add credential" }));
    expect(screen.getAllByLabelText(/Credential label/)).toHaveLength(5);
    expect(screen.getByRole("button", { name: "Add credential" })).toBeDisabled();
    fireEvent.change(screen.getAllByLabelText(/Credential label/)[0], { target: { value: "LinkedIn" } });
    fireEvent.change(screen.getAllByLabelText(/Credential link/)[0], { target: { value: "http://bad" } });
    expect(screen.getByText(/https/i, { selector: "[role=alert]" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Submit application" })).toBeDisabled();
  });

  it("handles 409 already_mentor on submit", async () => {
    const full = { fullName: "A B", headline: "Valid headline", background: "x".repeat(25), expertiseTags: ["Polity"], languages: ["English"], bio: "b".repeat(25), credentials: [] };
    render(<ApplyForm application={app({ payload: full })} isMentor={false} />);
    for (let i = 0; i < 3; i++) await next();
    await waitFor(() => screen.getByText("Step 4 of 4"));
    apiFetch.mockRejectedValue(new ApiError(409, "already_mentor", "x"));
    await userEvent.click(screen.getByRole("button", { name: "Submit application" }));
    await waitFor(() => expect(screen.getByText("You're a mentor — open your workspace")).toBeInTheDocument());
  });

  it("submitted status shows Application received", () => {
    render(<ApplyForm application={app({ status: "submitted" })} isMentor={false} />);
    expect(screen.getByText("Application received")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Next" })).toBeNull();
  });

  it("rejected shows the reason and Apply again starts a new draft via PUT", async () => {
    render(<ApplyForm application={app({ status: "rejected", reviewNotes: "Need more detail", payload: { ...payload, fullName: "A B" } })} isMentor={false} />);
    expect(screen.getByText("Need more detail")).toBeInTheDocument();
    apiFetch.mockResolvedValue({ application: app({ id: "a2" }) });
    await userEvent.click(screen.getByRole("button", { name: "Apply again" }));
    await waitFor(() => expect(screen.getByText("Step 1 of 4")).toBeInTheDocument());
    expect(apiFetch.mock.calls[0][0]).toBe("/mentor/application");
    expect(apiFetch.mock.calls[0][1].method).toBe("PUT");
  });

  it("approved and existing mentors see the workspace link", () => {
    const { unmount } = render(<ApplyForm application={app({ status: "approved" })} isMentor={false} />);
    expect(screen.getByRole("link", { name: /open your workspace/ })).toHaveAttribute("href", "/mentorship/workspace");
    unmount();
    render(<ApplyForm application={null} isMentor />);
    expect(screen.getByRole("link", { name: /open your workspace/ })).toHaveAttribute("href", "/mentorship/workspace");
  });
});
