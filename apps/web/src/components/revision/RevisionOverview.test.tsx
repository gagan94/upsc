import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const apiFetch = vi.fn();
const push = vi.fn();
const refresh = vi.fn();
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), apiFetch: (...a: unknown[]) => apiFetch(...a) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh }) }));

import type { RevisionCard, RevisionOverview as Overview } from "@/lib/types";
import { RevisionOverview } from "./RevisionOverview";
import { SessionRecap } from "./SessionRecap";

const card = (id: string, front: string): RevisionCard =>
  ({ id, type: "qa", front, back: "b", state: "new", isSample: id === "s", tags: [], createdBy: "user", subject: { id: "sub", title: "Polity" }, topic: null, source: null, dueAt: "2026-12-19T18:30:00Z", intervalDays: 0, reps: 0, lapses: 0, lastReviewedAt: null, createdAt: "", updatedAt: "" }) as RevisionCard;
const overview = (o: Partial<Overview> = {}): Overview => ({
  today: { due: 12, overdue: 2, newCards: 4, toReview: 12, doneToday: 3 },
  limits: { dailyReviewLimit: 30, newLimit: 10, reviewsLeft: 27, newLeft: 6 },
  scheduled: { total: 40, upcoming: 28 },
  mistakes: { total: 5, due: 2 },
  subjects: [{ id: "sub", title: "Polity", total: 20, due: 7 }],
  items: [],
  resume: null,
  ...o,
});

beforeEach(() => {
  apiFetch.mockReset();
  push.mockReset();
  refresh.mockReset();
});

describe("RevisionOverview", () => {
  it("shows today's numbers and the card list with a Sample label", () => {
    render(<RevisionOverview overview={overview()} cards={[card("s", "Sample card")]} total={1} filter="today" />);
    expect(screen.getByText("12 cards to review")).toBeInTheDocument();
    expect(screen.getByText(/2 overdue · 4 new · 3 done today/)).toBeInTheDocument();
    expect(screen.getByText(/Question · Polity · .+ · Sample/)).toBeInTheDocument();
  });

  it("starts a session for due cards and goes to it", async () => {
    apiFetch.mockResolvedValue({ session: { id: "sess-9" } });
    render(<RevisionOverview overview={overview()} cards={[]} total={0} filter="today" />);
    fireEvent.click(screen.getAllByRole("button", { name: "Start revising" })[0]);
    fireEvent.click(screen.getAllByRole("button", { name: "Start" })[0]);
    await waitFor(() => expect(push).toHaveBeenCalledWith("/revision/session/sess-9"));
    expect(JSON.parse(apiFetch.mock.calls[0][1].body)).toEqual({ source: "due", size: 10 });
  });

  it("starts a subject session from the subject row", async () => {
    apiFetch.mockResolvedValue({ session: { id: "sess-2" } });
    render(<RevisionOverview overview={overview()} cards={[]} total={0} filter="today" />);
    fireEvent.click(screen.getByRole("button", { name: "Revise Polity" }));
    fireEvent.click(screen.getAllByRole("button", { name: "Start" })[0]);
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(JSON.parse(apiFetch.mock.calls[0][1].body)).toEqual({ source: "subject", subjectNodeId: "sub", size: 10 });
  });

  it("says so when a filter has no cards", () => {
    render(<RevisionOverview overview={overview()} cards={[]} total={0} filter="today" />);
    expect(screen.getByText("Nothing due today.")).toBeInTheDocument();
  });

  it("offers Continue for a paused session", () => {
    render(<RevisionOverview overview={overview({ resume: { id: "p1", status: "paused", total: 10, answered: 4 } })} cards={[]} total={0} filter="today" />);
    expect(screen.getByRole("link", { name: "Continue" })).toHaveAttribute("href", "/revision/session/p1");
    expect(screen.getByText("4 of 10 done")).toBeInTheDocument();
  });

  it("with no cards at all, invites the student to make one", () => {
    render(<RevisionOverview overview={overview({ scheduled: { total: 0, upcoming: 0 }, today: { due: 0, overdue: 0, newCards: 0, toReview: 0, doneToday: 0 }, mistakes: { total: 0, due: 0 }, subjects: [] })} cards={[]} total={0} filter="today" />);
    expect(screen.getByText("No cards yet")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open my notes" })).toHaveAttribute("href", "/notes");
  });

  it("adds the mistakes the student already has", async () => {
    apiFetch.mockResolvedValue({ created: 3, total: 5 });
    render(<RevisionOverview overview={overview()} cards={[]} total={0} filter="today" />);
    fireEvent.click(screen.getByRole("button", { name: "Add my mistakes" }));
    await waitFor(() => expect(screen.getByText(/Added 3 mistake cards/)).toBeInTheDocument());
    expect(refresh).toHaveBeenCalled();
  });

  it("switches the filter", () => {
    render(<RevisionOverview overview={overview()} cards={[]} total={0} filter="today" />);
    fireEvent.click(screen.getByRole("button", { name: "Overdue" }));
    expect(push).toHaveBeenCalledWith("/revision?filter=overdue");
    fireEvent.click(screen.getByRole("button", { name: "Due today" }));
    expect(push).toHaveBeenCalledWith("/revision");
  });

  it("searches all cards, not just the chosen chip", () => {
    render(<RevisionOverview overview={overview()} cards={[]} total={0} filter="today" />);
    expect(screen.queryByRole("button", { name: "Search" })).toBeNull();
    fireEvent.change(screen.getByLabelText("Search cards"), { target: { value: " indus " } });
    fireEvent.submit(screen.getByRole("search"));
    expect(push).toHaveBeenLastCalledWith("/revision?filter=all&q=indus");
  });

  it("clears a search back to every card", () => {
    render(<RevisionOverview overview={overview()} cards={[]} total={0} filter="all" query={{ q: "indus" }} />);
    fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect(push).toHaveBeenLastCalledWith("/revision?filter=all");
  });

  it("says the day is done after the last card, and offers to show every card", () => {
    render(<RevisionOverview overview={overview({ today: { due: 0, overdue: 0, newCards: 0, toReview: 0, doneToday: 2 }, scheduled: { total: 2, upcoming: 2 } })} cards={[]} total={0} filter="today" />);
    expect(screen.getByText("Done for today")).toBeInTheDocument();
    expect(screen.getByText(/2 cards revised today/)).toBeInTheDocument();
    expect(screen.queryByText("0 cards to review")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show all cards" }));
    expect(push).toHaveBeenLastCalledWith("/revision?filter=all");
  });

  it("searches and filters by type and subject through the address", () => {
    render(<RevisionOverview overview={overview()} cards={[]} total={0} filter="overdue" query={{}} />);
    fireEvent.change(screen.getByLabelText("Search cards"), { target: { value: "federal" } });
    fireEvent.submit(screen.getByRole("search"));
    expect(push).toHaveBeenLastCalledWith("/revision?filter=all&q=federal");
    fireEvent.change(screen.getByLabelText("Card type"), { target: { value: "cloze" } });
    expect(push).toHaveBeenLastCalledWith("/revision?filter=overdue&type=cloze");
    fireEvent.change(screen.getByLabelText("Subject", { selector: "select" }), { target: { value: "sub" } });
    expect(push).toHaveBeenLastCalledWith("/revision?filter=overdue&subject=sub");
  });

  it("shows more cards on request", async () => {
    apiFetch.mockResolvedValue({ cards: [card("z", "Second page card")], nextCursor: null });
    render(<RevisionOverview overview={overview()} cards={[card("a", "First card")]} total={2} nextCursor="25" filter="all" query={{ q: "x" }} />);
    expect(screen.getByText("Showing 1 of 2")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show more" }));
    await screen.findByText("Second page card");
    expect(apiFetch.mock.calls[0][0]).toBe("/revision/cards?q=x&cursor=25");
    expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
  });

  it("starts a session from bookmarked questions", async () => {
    apiFetch.mockImplementation(async (path: string) => (path === "/notes" ? { notes: [{ id: "n1", title: "Polity note" }, { id: "n2", title: "Economy note" }] } : { session: { id: "s7" } }));
    render(<RevisionOverview overview={overview()} cards={[]} total={0} filter="today" />);
    fireEvent.click(screen.getAllByRole("button", { name: "Start revising" })[0]);
    fireEvent.change(screen.getByLabelText("What to revise"), { target: { value: "bookmarked" } });
    fireEvent.click(screen.getAllByRole("button", { name: "Start" })[0]);
    await waitFor(() => expect(push).toHaveBeenCalledWith("/revision/session/s7"));
    expect(JSON.parse(apiFetch.mock.calls.at(-1)![1].body)).toEqual({ source: "bookmarked", size: 10 });

  });

  it("starts a session from selected notes", async () => {
    apiFetch.mockImplementation(async (path: string) => (path === "/notes" ? { notes: [{ id: "n1", title: "Polity note" }, { id: "n2", title: "Economy note" }] } : { session: { id: "s7" } }));
    render(<RevisionOverview overview={overview()} cards={[]} total={0} filter="today" />);
    fireEvent.click(screen.getAllByRole("button", { name: "Start revising" })[0]);
    fireEvent.change(screen.getByLabelText("What to revise"), { target: { value: "notes" } });
    expect(await screen.findByLabelText("Polity note")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Start" })).toBeDisabled();
    fireEvent.click(screen.getByLabelText("Polity note"));
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(JSON.parse(apiFetch.mock.calls.at(-1)![1].body)).toEqual({ source: "notes", noteIds: ["n1"], size: 10 });
  });

  it("creates a card from the editor", async () => {
    apiFetch.mockResolvedValue({ card: card("n", "x") });
    render(<RevisionOverview overview={overview()} cards={[]} total={0} filter="today" />);
    fireEvent.click(screen.getByRole("button", { name: "New card" }));
    expect(screen.getByRole("button", { name: "Add card" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Question"), { target: { value: "Who chaired the Drafting Committee?" } });
    fireEvent.change(screen.getByLabelText("Answer"), { target: { value: "Dr B. R. Ambedkar" } });
    fireEvent.click(screen.getByRole("button", { name: "Add card" }));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(apiFetch.mock.calls[0][0]).toBe("/revision/cards");
    expect(JSON.parse(apiFetch.mock.calls[0][1].body)).toMatchObject({ type: "qa", front: "Who chaired the Drafting Committee?", back: "Dr B. R. Ambedkar" });
  });
});

describe("SessionRecap", () => {
  it("shows counts, time, next date and the cards that were hard", () => {
    render(
      <SessionRecap
        now={new Date("2026-12-20T05:00:00Z")}
        recap={{
          session: { id: "x", status: "finished", source: "due", startedAt: "", endedAt: "" },
          reviewed: 8,
          ratings: { again: 2, hard: 1, good: 4, easy: 1 },
          timeMs: 7 * 60_000,
          nextDueAt: "2026-12-20T18:30:00Z",
          difficult: [card("d", "A hard one")],
        }}
      />,
    );
    expect(screen.getByText("8 cards revised")).toBeInTheDocument();
    expect(screen.getByText(/7 min · Next cards come back tomorrow/)).toBeInTheDocument();
    expect(screen.getByText("A hard one")).toBeInTheDocument();
    expect(screen.getByText("Forgot").previousSibling).toHaveTextContent("2");
  });
});
