import { render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import userEvent from "../planner/user-shim";

const redirect = vi.fn((url: string) => {
  throw new Error(`NEXT_REDIRECT:${url}`);
});
vi.mock("next/navigation", () => ({ redirect: (u: string) => redirect(u), usePathname: () => "/admin/mentors" }));
const serverApi = vi.fn();
vi.mock("@/lib/server-api", () => ({ serverApi: (p: string) => serverApi(p) }));
const apiFetch = vi.fn();
vi.mock("@/lib/api", async () => {
  class ApiError extends Error {
    status: number;
    code: string;
    constructor(status: number, code: string, message: string) {
      super(message);
      this.status = status;
      this.code = code;
    }
  }
  return { ApiError, apiFetch: (p: string, init?: RequestInit) => apiFetch(p, init) };
});

import { ApiError } from "@/lib/api";
import MentorsPage from "@/app/admin/mentors/page";
import { MentorApplicationsTable } from "./MentorApplicationsTable";
import { ReviewsRemoval } from "./ReviewsRemoval";
import type { AdminApplicationView } from "@/lib/types";

const app = (n: number, extra: Partial<AdminApplicationView> = {}): AdminApplicationView => ({
  id: `app${n}`,
  userId: `u${n}`,
  applicantName: `Applicant ${n}`,
  applicantEmail: `a${n}@x.co`,
  status: "submitted",
  reviewNotes: null,
  submittedAt: "2026-11-01T00:00:00Z",
  payload: {
    fullName: `Applicant ${n}`,
    headline: `Headline ${n} text`,
    background: `Background ${n} long enough`,
    expertiseTags: ["Polity", "Ethics"],
    languages: ["English"],
    bio: `Bio ${n} long enough text`,
    credentials: [
      { label: "LinkedIn", link: "https://linkedin.com/in/x" },
      { label: "Odd", link: "javascript:alert(1)" },
    ],
  },
  ...extra,
});

beforeEach(() => {
  serverApi.mockReset();
  apiFetch.mockReset();
  redirect.mockClear();
});

describe("mentors page", () => {
  it("fetches only submitted applications", async () => {
    serverApi.mockResolvedValue({ applications: [app(1)] });
    render(await MentorsPage());
    expect(serverApi).toHaveBeenCalledWith("/admin/mentors/applications?status=submitted");
    expect(screen.getByText("Applicant 1")).toBeInTheDocument();
    expect(screen.getByText(/grants the mentor role and publishes the profile immediately/i)).toBeInTheDocument();
  });
  it("redirects non-admins", async () => {
    serverApi.mockRejectedValue(new ApiError(403, "forbidden", "no"));
    await expect(MentorsPage()).rejects.toThrow("NEXT_REDIRECT:/admin/questions");
  });
});

describe("MentorApplicationsTable", () => {
  it("expands a row showing payload and safe credential links", async () => {
    const u = userEvent;
    render(<MentorApplicationsTable initialApplications={[app(1)]} />);
    await u.click(screen.getByRole("button", { name: /Applicant 1/ }));
    expect(screen.getByText("a1@x.co")).toBeInTheDocument();
    expect(screen.getByText("Headline 1 text")).toBeInTheDocument();
    const link = screen.getByRole("link", { name: "LinkedIn" });
    expect(link).toHaveAttribute("href", "https://linkedin.com/in/x");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(screen.queryByRole("link", { name: "Odd" })).toBeNull();
    expect(screen.getByText(/javascript:alert\(1\)/)).toBeInTheDocument();
  });

  it("filters by status and never sends an empty status", async () => {
    const u = userEvent;
    apiFetch.mockResolvedValue({ applications: [app(2, { status: "approved" })] });
    render(<MentorApplicationsTable initialApplications={[app(1)]} />);
    await u.selectOptions(screen.getByLabelText("Status"), "approved");
    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/admin/mentors/applications?status=approved", undefined));
    expect(await screen.findByText("Applicant 2")).toBeInTheDocument();
    expect(screen.queryByText("Applicant 1")).toBeNull();
    expect(screen.queryByRole("option", { name: "All" })).toBeNull();
  });

  it("approve posts once and removes the row from the submitted filter", async () => {
    const u = userEvent;
    let resolve!: (v: unknown) => void;
    apiFetch.mockReturnValue(new Promise((r) => (resolve = r)));
    render(<MentorApplicationsTable initialApplications={[app(1)]} />);
    await u.click(screen.getByRole("button", { name: /Applicant 1/ }));
    const btn = screen.getByRole("button", { name: "Approve" });
    await u.click(btn);
    await u.click(btn);
    expect(apiFetch).toHaveBeenCalledTimes(1);
    expect(apiFetch.mock.calls[0][0]).toBe("/admin/mentors/applications/app1/approve");
    expect(apiFetch.mock.calls[0][1].method).toBe("POST");
    resolve({ ok: true });
    await waitFor(() => expect(screen.queryByText("Applicant 1")).toBeNull());
    expect(screen.getByRole("status")).toHaveTextContent("Applicant 1 approved.");
  });

  it("reject requires a reason of 1-500 chars and posts it", async () => {
    const u = userEvent;
    apiFetch.mockResolvedValue({ ok: true });
    render(<MentorApplicationsTable initialApplications={[app(1)]} />);
    await u.click(screen.getByRole("button", { name: /Applicant 1/ }));
    await u.click(screen.getByRole("button", { name: "Reject" }));
    const dialog = screen.getByRole("dialog");
    await u.click(within(dialog).getByRole("button", { name: "Reject application" }));
    expect(apiFetch).not.toHaveBeenCalled();
    expect(within(dialog).getByRole("alert")).toBeInTheDocument();
    await u.type(within(dialog).getByLabelText(/Reason/), "Not enough experience");
    await u.click(within(dialog).getByRole("button", { name: "Reject application" }));
    await waitFor(() => expect(apiFetch).toHaveBeenCalledTimes(1));
    expect(apiFetch.mock.calls[0][0]).toBe("/admin/mentors/applications/app1/reject");
    expect(JSON.parse(apiFetch.mock.calls[0][1].body)).toEqual({ reason: "Not enough experience" });
    await waitFor(() => expect(screen.queryByText("Applicant 1")).toBeNull());
    expect(screen.getByRole("status")).toHaveTextContent("Applicant 1 rejected.");
  });

  it("shows 409 invalid_state errors and keeps the row", async () => {
    const u = userEvent;
    apiFetch.mockRejectedValue(new ApiError(409, "invalid_state", "Application is not submitted"));
    render(<MentorApplicationsTable initialApplications={[app(1)]} />);
    await u.click(screen.getByRole("button", { name: /Applicant 1/ }));
    await u.click(screen.getByRole("button", { name: "Approve" }));
    expect(await screen.findByText("Application is not submitted")).toBeInTheDocument();
    expect(screen.getAllByText("Applicant 1").length).toBeGreaterThan(0);
  });

  it("shows an empty state", () => {
    render(<MentorApplicationsTable initialApplications={[]} />);
    expect(screen.getByText(/No submitted applications/)).toBeInTheDocument();
  });
});

describe("ReviewsRemoval", () => {
  it("confirms, deletes and shows success", async () => {
    const u = userEvent;
    apiFetch.mockResolvedValue(undefined);
    render(<ReviewsRemoval />);
    await u.type(screen.getByLabelText("Booking id"), " b-123 ");
    await u.click(screen.getByRole("button", { name: "Remove" }));
    expect(apiFetch).not.toHaveBeenCalled();
    await u.click(screen.getByRole("button", { name: "Confirm remove" }));
    await waitFor(() => expect(apiFetch).toHaveBeenCalledTimes(1));
    expect(apiFetch.mock.calls[0][0]).toBe("/admin/mentors/reviews/b-123");
    expect(apiFetch.mock.calls[0][1].method).toBe("DELETE");
    expect(await screen.findByText(/Review removed/)).toBeInTheDocument();
  });
  it("shows 404 message", async () => {
    const u = userEvent;
    apiFetch.mockRejectedValue(new ApiError(404, "not_found", "Review not found"));
    render(<ReviewsRemoval />);
    await u.type(screen.getByLabelText("Booking id"), "zzz");
    await u.click(screen.getByRole("button", { name: "Remove" }));
    await u.click(screen.getByRole("button", { name: "Confirm remove" }));
    expect(await screen.findByText("Review not found")).toBeInTheDocument();
  });
});
