import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const apiFetch = vi.fn();
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), apiFetch: (...a: unknown[]) => apiFetch(...a) }));

import type { RevisionCard } from "@/lib/types";
import { CardEditorDialog } from "./CardEditorDialog";

const card = (o: Partial<RevisionCard> = {}): RevisionCard =>
  ({ id: "c1", type: "qa", front: "Q?", back: "A.", state: "review", isSample: false, tags: [], createdBy: "rule", subject: null, topic: null, source: { type: "note_section", ref: { id: "s1", parentId: "n1" }, label: "My note › Sec", text: "t" }, dueAt: "2099-01-01T00:00:00Z", intervalDays: 3, reps: 2, lapses: 0, lastReviewedAt: null, createdAt: "", updatedAt: "", ...o }) as RevisionCard;
const setup = (c: RevisionCard = card()) => {
  const onSaved = vi.fn();
  const onChanged = vi.fn();
  render(<CardEditorDialog open onClose={() => {}} card={c} onSaved={onSaved} onChanged={onChanged} />);
  return { onSaved, onChanged };
};

beforeEach(() => apiFetch.mockReset());

describe("CardEditorDialog (existing card)", () => {
  it("shows where the card came from and a link to the source", async () => {
    apiFetch.mockResolvedValue({ status: "ok", openUrl: "/notes/n1?section=s1", current: null });
    setup();
    expect(screen.getByText("My note › Sec")).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: "Open source" })).toHaveAttribute("href", "/notes/n1?section=s1");
    expect(screen.queryByText(/has changed/)).toBeNull();
  });

  it("when the source changed, offers update or keep and clears the banner", async () => {
    apiFetch.mockResolvedValueOnce({ status: "changed", openUrl: "/x", current: { text: "New text", label: "l" } });
    const { onChanged } = setup();
    await screen.findByText("The source has changed since this card was made.");
    expect(screen.getByText("Now: New text")).toBeInTheDocument();
    apiFetch.mockResolvedValueOnce({ card: card({ back: "New text" }) });
    fireEvent.click(screen.getByRole("button", { name: "Update card from source" }));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(apiFetch).toHaveBeenLastCalledWith("/revision/cards/c1/refresh-source", { method: "POST", body: JSON.stringify({ mode: "update" }) });
    expect(screen.queryByText(/has changed/)).toBeNull();
    expect((screen.getByLabelText("Answer") as HTMLTextAreaElement).value).toBe("New text");
  });

  it("when the source is gone, says so and hides the link", async () => {
    apiFetch.mockResolvedValue({ status: "unavailable", openUrl: null, current: null });
    setup();
    await screen.findByText(/Source unavailable/);
    expect(screen.queryByRole("link", { name: "Open source" })).toBeNull();
  });

  it("saves changed words and closes", async () => {
    apiFetch.mockResolvedValueOnce({ status: "ok", openUrl: null, current: null });
    const { onSaved } = setup();
    fireEvent.change(screen.getByLabelText("Answer"), { target: { value: "My words" } });
    apiFetch.mockResolvedValueOnce({ card: card({ back: "My words" }) });
    fireEvent.click(screen.getByRole("button", { name: "Save card" }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(apiFetch).toHaveBeenLastCalledWith("/revision/cards/c1", expect.objectContaining({ method: "PATCH" }));
  });

  it("pauses a card, and the button turns into Resume", async () => {
    apiFetch.mockResolvedValueOnce({ status: "ok", openUrl: null, current: null });
    setup();
    apiFetch.mockResolvedValueOnce({ card: card({ state: "suspended", dueAt: null }) });
    fireEvent.click(screen.getByRole("button", { name: "Pause card" }));
    expect(await screen.findByRole("button", { name: "Resume card" })).toBeInTheDocument();
    expect(apiFetch).toHaveBeenLastCalledWith("/revision/cards/c1/suspend", { method: "POST" });
    expect(screen.queryByLabelText("Show again on")).toBeNull();
  });

  it("asks before deleting, then deletes and tells the list", async () => {
    apiFetch.mockResolvedValueOnce({ status: "ok", openUrl: null, current: null });
    const { onChanged } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(apiFetch).toHaveBeenCalledTimes(1);
    apiFetch.mockResolvedValueOnce(undefined);
    fireEvent.click(screen.getByRole("button", { name: "Yes, delete" }));
    await waitFor(() => expect(onChanged).toHaveBeenCalledWith(null));
    expect(apiFetch).toHaveBeenLastCalledWith("/revision/cards/c1", { method: "DELETE" });
  });

  it("moves the card to a chosen day", async () => {
    apiFetch.mockResolvedValueOnce({ status: "ok", openUrl: null, current: null });
    setup();
    expect(screen.getByRole("button", { name: "Move" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Show again on"), { target: { value: "2099-03-04" } });
    apiFetch.mockResolvedValueOnce({ card: card() });
    fireEvent.click(screen.getByRole("button", { name: "Move" }));
    await waitFor(() => expect(apiFetch).toHaveBeenLastCalledWith("/revision/cards/c1/reschedule", { method: "POST", body: JSON.stringify({ date: "2099-03-04" }) }));
  });
});
