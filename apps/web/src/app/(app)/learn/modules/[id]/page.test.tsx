import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api";

const serverApi = vi.fn();
vi.mock("@/lib/server-api", () => ({ serverApi: (...a: unknown[]) => serverApi(...a) }));
const apiFetch = vi.fn();
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), apiFetch: (...a: unknown[]) => apiFetch(...a) }));
const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
  redirect: (u: string) => {
    throw new Error(`NEXT_REDIRECT:${u}`);
  },
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));

import RecapPage from "./page";

const recap = {
  module: { id: "m1", title: "Making" },
  subject: { slug: "polity", title: "Polity" },
  lessons: [
    { id: "l1", title: "One", status: "completed", pct: 100, cards: 2, due: 1 },
    { id: "l2", title: "Two", status: "not_started", pct: 0, cards: 0, due: 0 },
  ],
  completed: 1,
  total: 2,
  revision: { cards: 2, due: 1 },
  nextModule: { id: "m2", title: "Rights", firstLessonId: "l3" },
};
const props = { params: Promise.resolve({ id: "m1" }) };

beforeEach(() => {
  serverApi.mockReset();
  apiFetch.mockReset();
  push.mockReset();
});

describe("module recap", () => {
  it("shows lessons done and revision due separately, and starts a session for a lesson's cards", async () => {
    serverApi.mockResolvedValue(recap);
    apiFetch.mockResolvedValue({ session: { id: "sess-1" } });
    render(await RecapPage(props));
    expect(serverApi).toHaveBeenCalledWith("/learn/modules/m1/recap");
    expect(screen.getByText("1 of 2 lessons done")).toBeInTheDocument();
    expect(screen.getByText("1 card due now · 2 cards in total")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Next module: Rights/ })).toHaveAttribute("href", "/learn/lessons/l3");
    fireEvent.click(screen.getByRole("button", { name: "Revise One (1 due)" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/revision/session/sess-1"));
    expect(JSON.parse(apiFetch.mock.calls[0][1].body)).toMatchObject({ source: "lesson", activityId: "l1" });
  });

  it("not found for an unknown module", async () => {
    serverApi.mockRejectedValue(new ApiError(404, "not_found", "no"));
    await expect(RecapPage(props)).rejects.toThrow("NEXT_NOT_FOUND");
  });
});
