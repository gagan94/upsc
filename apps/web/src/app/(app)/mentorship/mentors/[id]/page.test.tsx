import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api";

const serverApi = vi.fn();
vi.mock("@/lib/server-api", () => ({ serverApi: (...a: unknown[]) => serverApi(...a) }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), apiFetch: vi.fn().mockResolvedValue({ slots: [], timezone: "Asia/Kolkata" }) }));

import MentorProfilePage from "./page";

const mentor = {
  id: "m1", name: "Asha Rao", headline: "Ex-IAS, Polity", expertiseTags: ["Polity", "Ethics"], languages: ["English", "Hindi"],
  sessionMinutes: 45, ratingAvg: 4.5, ratingCount: 2, nextSlot: null, isSample: true, bio: "Ten years of mentoring.",
  reviews: [{ stars: 5, body: "Great session", createdAt: "2026-12-08T13:00:00Z", studentFirstName: "Riya" }],
};
beforeEach(() => {
  serverApi.mockReset();
});

describe("MentorProfilePage", () => {
  it("shows bio, expertise, languages, session length, reviews and the sample badge; no meeting link or price", async () => {
    serverApi.mockResolvedValue({ mentor });
    render(await MentorProfilePage({ params: Promise.resolve({ id: "m1" }) }));
    expect(serverApi).toHaveBeenCalledWith("/mentors/m1");
    expect(screen.getByRole("heading", { name: "Asha Rao" })).toBeInTheDocument();
    expect(screen.getByText("Sample profile")).toBeInTheDocument();
    expect(screen.getByText("Ten years of mentoring.")).toBeInTheDocument();
    expect(screen.getByText("Polity")).toBeInTheDocument();
    expect(screen.getByText("English, Hindi")).toBeInTheDocument();
    expect(screen.getByText("45 minutes")).toBeInTheDocument();
    expect(screen.getByText("Great session")).toBeInTheDocument();
    expect(screen.queryByText(/meet\.|₹|price/i)).toBeNull();
  });
  it("404 calls notFound", async () => {
    serverApi.mockRejectedValue(new ApiError(404, "not_found", "nf"));
    await expect(MentorProfilePage({ params: Promise.resolve({ id: "x" }) })).rejects.toThrow("NEXT_NOT_FOUND");
  });
  it("other errors show the error panel", async () => {
    serverApi.mockRejectedValue(new ApiError(500, "internal", "boom"));
    render(await MentorProfilePage({ params: Promise.resolve({ id: "x" }) }));
    expect(screen.getByRole("alert")).toBeInTheDocument();
  });
});
