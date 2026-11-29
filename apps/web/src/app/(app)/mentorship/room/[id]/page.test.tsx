import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api";

const serverApi = vi.fn();
vi.mock("@/lib/server-api", () => ({ serverApi: (...a: unknown[]) => serverApi(...a) }));
vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
  useRouter: () => ({ push: vi.fn() }),
}));

import RoomPage from "./page";

const booking = {
  id: "b1", status: "confirmed", startAt: "2026-12-08T13:00:00Z", endAt: "2026-12-08T13:45:00Z", goal: "g",
  mentor: { id: "m1", name: "Asha Rao", headline: "h", isSample: false }, student: { id: "s1", name: "Riya" },
  feedbackPublished: false, reviewed: false, roomOpensAt: "2026-12-08T12:50:00Z",
};
const room = { booking, video: { kind: "placeholder", meetingLink: null, message: "m" }, canEnd: true, now: "2026-12-08T13:01:00Z" };
beforeEach(() => { serverApi.mockReset(); });
const route = (impl: { room: () => unknown }) =>
  serverApi.mockImplementation(async (p: string) => (p === "/me" ? { user: { id: "s1" } } : impl.room()));

describe("RoomPage", () => {
  it("renders the room", async () => {
    route({ room: () => room });
    render(await RoomPage({ params: Promise.resolve({ id: "b1" }) }));
    expect(serverApi).toHaveBeenCalledWith("/bookings/b1/room");
    expect(screen.getByText("Live video is coming soon")).toBeInTheDocument();
  });
  it("shows opens-at on room_not_open with a link back", async () => {
    route({ room: () => { throw new ApiError(409, "room_not_open", "no", { opensAt: "2026-12-08T12:50:00Z" }); } });
    render(await RoomPage({ params: Promise.resolve({ id: "b1" }) }));
    expect(screen.getByText("This session opens at Tue 8 Dec, 6:20 pm IST")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Back to mentorship/ })).toHaveAttribute("href", "/mentorship");
  });
  it("404 calls notFound", async () => {
    route({ room: () => { throw new ApiError(404, "not_found", "nf"); } });
    await expect(RoomPage({ params: Promise.resolve({ id: "x" }) })).rejects.toThrow("NEXT_NOT_FOUND");
  });
  it("other errors show the error panel", async () => {
    route({ room: () => { throw new ApiError(500, "internal", "b"); } });
    render(await RoomPage({ params: Promise.resolve({ id: "x" }) }));
    expect(screen.getByRole("alert")).toBeInTheDocument();
  });
});
