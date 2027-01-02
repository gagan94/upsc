import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const apiFetch = vi.fn();
const push = vi.fn();
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), apiFetch: (...a: unknown[]) => apiFetch(...a) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh: vi.fn() }) }));

import { ApiError } from "@/lib/api";
import { readQueue } from "@/lib/revision";
import type { RevisionSession, SessionCard } from "@/lib/types";
import { SessionPlayer, openCards } from "./SessionPlayer";

const card = (id: string, front: string, over: Partial<SessionCard> = {}): SessionCard =>
  ({ id, type: "qa", front, back: `${front} answer`, state: "new", isSample: false, tags: [], createdBy: "user", subject: { id: "s", title: "Polity" }, topic: null, source: null, dueAt: null, intervalDays: 0, reps: 0, lapses: 0, lastReviewedAt: null, createdAt: "", updatedAt: "", answeredAt: null, rating: null, ...over }) as SessionCard;
const session = (cards: SessionCard[], over: Partial<RevisionSession> = {}): RevisionSession => ({
  id: "sess-1",
  source: "due",
  status: "active",
  startedAt: "2026-12-20T00:00:00Z",
  total: cards.length,
  answered: cards.filter((c) => c.answeredAt).length,
  remaining: cards.filter((c) => !c.answeredAt).length,
  currentCardId: cards.find((c) => !c.answeredAt)?.id ?? null,
  cards,
  ...over,
});
const rateWith = async (label: RegExp) => {
  fireEvent.click(screen.getByRole("button", { name: "Show answer" }));
  fireEvent.click(screen.getByRole("button", { name: label }));
};

beforeEach(() => {
  apiFetch.mockReset();
  push.mockReset();
  localStorage.clear();
});

describe("openCards", () => {
  it("skips answered cards and starts at the server's current card", () => {
    const s = session([card("a", "A", { answeredAt: "x" }), card("b", "B"), card("c", "C")], { currentCardId: "c" });
    expect(openCards(s, []).map((c) => c.id)).toEqual(["c", "b"]);
  });
  it("hides cards whose answer is waiting on this device, but keeps ones rated Forgot", () => {
    const s = session([card("a", "A"), card("b", "B")]);
    expect(openCards(s, [{ cardId: "a", rating: "good", clientSeq: 1, timeMs: 1 }]).map((c) => c.id)).toEqual(["b"]);
    expect(openCards(s, [{ cardId: "a", rating: "again", clientSeq: 1, timeMs: 1 }]).map((c) => c.id)).toEqual(["a", "b"]);
  });
});

describe("SessionPlayer", () => {
  it("hides the answer until asked, then rates and moves on", async () => {
    apiFetch.mockResolvedValue({});
    render(<SessionPlayer session={session([card("a", "Q one"), card("b", "Q two")])} />);
    expect(screen.getByText("Q one")).toBeInTheDocument();
    expect(screen.queryByText("Q one answer")).toBeNull();
    expect(screen.queryByRole("button", { name: /Remembered/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show answer" }));
    expect(screen.getByText("Q one answer")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Remembered/ }));
    await waitFor(() => expect(screen.getByText("Q two")).toBeInTheDocument());
    const [path, init] = apiFetch.mock.calls[0];
    expect(path).toBe("/revision/sessions/sess-1/answer");
    expect(JSON.parse(init.body)).toMatchObject({ cardId: "a", rating: "good" });
    expect(screen.getByText("Card 2 of 2")).toBeInTheDocument();
  });

  it("works from the keyboard: space shows, 1 to 4 rate", async () => {
    apiFetch.mockResolvedValue({});
    render(<SessionPlayer session={session([card("a", "Q one"), card("b", "Q two")])} />);
    fireEvent.keyDown(window, { key: " " });
    expect(screen.getByText("Q one answer")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "4" });
    await waitFor(() => expect(screen.getByText("Q two")).toBeInTheDocument());
    expect(JSON.parse(apiFetch.mock.calls[0][1].body)).toMatchObject({ cardId: "a", rating: "easy" });
    fireEvent.keyDown(window, { key: "1" }); // answer not shown yet: ignored
    expect(apiFetch).toHaveBeenCalledTimes(1);
  });

  it("brings a card rated Forgot back at the end, and goes to the recap after the last one", async () => {
    apiFetch.mockResolvedValue({});
    render(<SessionPlayer session={session([card("a", "Q one"), card("b", "Q two")])} />);
    await rateWith(/Forgot/);
    await waitFor(() => expect(screen.getByText("Q two")).toBeInTheDocument());
    await rateWith(/Remembered/);
    await waitFor(() => expect(screen.getByText("Q one")).toBeInTheDocument());
    await rateWith(/Remembered/);
    await waitFor(() => expect(push).toHaveBeenCalledWith("/revision/session/sess-1/recap"));
    const seqs = apiFetch.mock.calls.map((c) => JSON.parse(c[1].body).clientSeq);
    expect(new Set(seqs).size).toBe(3);
  });

  it("lets a card go after a second Forgot, so the session can always end", async () => {
    apiFetch.mockResolvedValue({});
    render(<SessionPlayer session={session([card("a", "Q one")])} />);
    await rateWith(/Forgot/);
    await waitFor(() => expect(screen.getByRole("button", { name: "Show answer" })).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "Show answer" }));
    expect(screen.getByRole("button", { name: /Forgot/ })).toHaveTextContent("Try it another day");
    fireEvent.click(screen.getByRole("button", { name: /Forgot/ }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/revision/session/sess-1/recap"));
  });

  it("counts a Forgot from before a reload", async () => {
    apiFetch.mockResolvedValue({});
    render(<SessionPlayer session={session([card("a", "Q one", { forgot: 1 })])} />);
    await rateWith(/Forgot/);
    await waitFor(() => expect(push).toHaveBeenCalledWith("/revision/session/sess-1/recap"));
  });

  it("goes to the results even when the last card is rated while an earlier answer is still sending", async () => {
    let release = () => {};
    apiFetch.mockImplementationOnce(() => new Promise((r) => (release = () => r({})))).mockResolvedValue({});
    render(<SessionPlayer session={session([card("a", "Q one"), card("b", "Q two")])} />);
    await rateWith(/Remembered/);
    await waitFor(() => expect(screen.getByText("Q two")).toBeInTheDocument());
    await rateWith(/Remembered/);
    expect(push).not.toHaveBeenCalled();
    release();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/revision/session/sess-1/recap"));
    expect(apiFetch).toHaveBeenCalledTimes(2);
  });

  it("does not claim to be offline while answers are simply on their way", async () => {
    apiFetch.mockImplementation(() => new Promise(() => {}));
    render(<SessionPlayer session={session([card("a", "Q one")])} />);
    await rateWith(/Remembered/);
    expect(await screen.findByRole("heading", { name: "Saving your answers…" })).toBeInTheDocument();
    expect(screen.queryByText(/Waiting for a connection/)).toBeNull();
    expect(screen.queryByText(/back online/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("can be ended early from the pause dialog", async () => {
    apiFetch.mockResolvedValue({});
    render(<SessionPlayer session={session([card("a", "Q one"), card("b", "Q two")])} />);
    fireEvent.click(screen.getByRole("link", { name: /Pause/ }));
    fireEvent.click(screen.getByRole("button", { name: "End session" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/revision/session/sess-1/recap"));
    expect(apiFetch).toHaveBeenCalledWith("/revision/sessions/sess-1/finish", { method: "POST" });
  });

  it("keeps answers on the device when the network is down, in order, and sends them later", async () => {
    apiFetch.mockRejectedValue(new ApiError(0, "network_error", "down"));
    render(<SessionPlayer session={session([card("a", "Q one"), card("b", "Q two"), card("c", "Q three")])} />);
    await rateWith(/Remembered/);
    await waitFor(() => expect(screen.getByText("Q two")).toBeInTheDocument());
    await rateWith(/Easy/);
    await waitFor(() => expect(screen.getByText("Q three")).toBeInTheDocument());
    expect(screen.getByText(/Saved on this device/)).toBeInTheDocument();
    expect(readQueue("sess-1").map((q) => q.cardId)).toEqual(["a", "b"]);
    expect(push).not.toHaveBeenCalled();

    apiFetch.mockResolvedValue({});
    apiFetch.mockClear();
    fireEvent(window, new Event("online"));
    await waitFor(() => expect(readQueue("sess-1")).toEqual([]));
    expect(apiFetch.mock.calls.map((c) => JSON.parse(c[1].body).cardId)).toEqual(["a", "b"]);
    expect(screen.queryByText(/Saved on this device/)).toBeNull();
  });

  it("sends answers left on the device by an earlier visit when the page opens", async () => {
    localStorage.setItem("revision-queue:sess-1", JSON.stringify([{ cardId: "a", rating: "good", clientSeq: 5, timeMs: 100 }]));
    apiFetch.mockResolvedValue({});
    render(<SessionPlayer session={session([card("a", "Q one"), card("b", "Q two")])} />);
    expect(screen.getByText("Q two")).toBeInTheDocument();
    await waitFor(() => expect(readQueue("sess-1")).toEqual([]));
    expect(JSON.parse(apiFetch.mock.calls[0][1].body)).toMatchObject({ cardId: "a", clientSeq: 5 });
  });

  it("drops an answer the server rejects instead of blocking the ones behind it", async () => {
    apiFetch.mockRejectedValueOnce(new ApiError(409, "already_answered", "done")).mockResolvedValue({});
    render(<SessionPlayer session={session([card("a", "Q one"), card("b", "Q two")])} />);
    await rateWith(/Remembered/);
    await waitFor(() => expect(screen.getByText("Q two")).toBeInTheDocument());
    await rateWith(/Remembered/);
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(readQueue("sess-1")).toEqual([]);
  });

  it("offers Open source for a card that came from a note", async () => {
    const withSource = card("a", "Q one", { source: { type: "note_section", ref: { id: "sec1", parentId: "n1" }, label: "My note", text: "t" } });
    render(<SessionPlayer session={session([withSource])} />);
    fireEvent.click(screen.getByRole("button", { name: "Show answer" }));
    expect(screen.getByRole("link", { name: "Open source" })).toHaveAttribute("href", "/notes/n1?section=sec1");
  });

  it("shows a paused session with a Resume button", async () => {
    apiFetch.mockResolvedValue({});
    render(<SessionPlayer session={session([card("a", "Q one")], { status: "paused" })} />);
    expect(screen.getByText("Session paused")).toBeInTheDocument();
    expect(screen.queryByText("Q one")).toBeNull();
    expect(screen.getByRole("button", { name: "Resume" })).toBeInTheDocument();
  });

  it("pauses and returns to Revision", async () => {
    apiFetch.mockResolvedValue({});
    render(<SessionPlayer session={session([card("a", "Q one")])} />);
    fireEvent.click(screen.getByText(/← Pause/));
    fireEvent.click(await screen.findByRole("button", { name: "Pause" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/revision"));
    expect(apiFetch).toHaveBeenCalledWith("/revision/sessions/sess-1/pause", { method: "POST" });
  });
});
