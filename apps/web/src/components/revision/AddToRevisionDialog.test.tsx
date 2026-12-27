import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const apiFetch = vi.fn();
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), apiFetch: (...a: unknown[]) => apiFetch(...a) }));

import { ApiError } from "@/lib/api";
import { AddToRevisionDialog } from "./AddToRevisionDialog";

const proposal = (over: object = {}) => ({
  source: { label: "Polity", text: "t" },
  drafts: [
    { key: "k:qa", type: "qa", front: "Recall: Federalism", back: "Power is shared.", existingCardId: null },
    { key: "k:c1", type: "cloze", front: "India has _____ states.", back: "28", existingCardId: "c-old" },
  ],
  ...over,
});
const choices = [{ label: "Federalism", source: { type: "note_section" as const, id: "sec-1" } }];

beforeEach(() => apiFetch.mockReset());

describe("AddToRevisionDialog", () => {
  it("proposes cards, keeps the one that already exists unticked, and saves only the chosen with edits", async () => {
    apiFetch.mockResolvedValueOnce(proposal()).mockResolvedValueOnce({ created: [{}], existing: [] });
    render(<AddToRevisionDialog open onClose={() => {}} choices={choices} />);
    await screen.findByText("Already a card");
    expect(apiFetch.mock.calls[0][0]).toBe("/revision/from-source");
    expect(screen.getByRole("checkbox", { name: /Fill the blank/ })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Back of Question card"), { target: { value: "Power is divided between Centre and states." } });
    fireEvent.click(screen.getByRole("button", { name: "Save 1 card" }));
    await screen.findByText("1 card saved");
    const body = JSON.parse(apiFetch.mock.calls[1][1].body);
    expect(body).toEqual({ source: { type: "note_section", id: "sec-1" }, drafts: [{ key: "k:qa", back: "Power is divided between Centre and states." }] });
    expect(screen.getByRole("link", { name: "Open Revision" })).toHaveAttribute("href", "/revision");
  });

  it("can start today", async () => {
    apiFetch.mockResolvedValueOnce(proposal()).mockResolvedValueOnce({ created: [{}], existing: [] });
    render(<AddToRevisionDialog open onClose={() => {}} choices={choices} />);
    await screen.findByText("Already a card");
    fireEvent.click(screen.getByLabelText("Start today instead of tomorrow"));
    fireEvent.click(screen.getByRole("button", { name: "Save 1 card" }));
    await waitFor(() => expect(apiFetch).toHaveBeenCalledTimes(2));
    expect(JSON.parse(apiFetch.mock.calls[1][1].body).startDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("cannot save with a card unticked or its words cleared", async () => {
    apiFetch.mockResolvedValueOnce(proposal());
    render(<AddToRevisionDialog open onClose={() => {}} choices={choices} />);
    await screen.findByText("Already a card");
    fireEvent.change(screen.getByLabelText("Front of Question card"), { target: { value: "  " } });
    expect(screen.getByRole("button", { name: "Save 1 card" })).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox", { name: /Question/ }));
    expect(screen.getByRole("button", { name: "Save cards" })).toBeDisabled();
  });

  it("explains an empty section", async () => {
    apiFetch.mockRejectedValueOnce(new ApiError(422, "empty_source", "x"));
    render(<AddToRevisionDialog open onClose={() => {}} choices={choices} />);
    expect(await screen.findByText("This section has no text yet. Write something first.")).toBeInTheDocument();
  });

  it("loads again when another section is chosen", async () => {
    apiFetch.mockResolvedValue(proposal({ drafts: [] }));
    const two = [...choices, { label: "Secularism", source: { type: "note_section" as const, id: "sec-2" } }];
    render(<AddToRevisionDialog open onClose={() => {}} choices={two} />);
    await waitFor(() => expect(apiFetch).toHaveBeenCalledTimes(1));
    fireEvent.change(screen.getByLabelText("Add cards from"), { target: { value: "1" } });
    await waitFor(() => expect(apiFetch).toHaveBeenCalledTimes(2));
    expect(JSON.parse(apiFetch.mock.calls[1][1].body).id).toBe("sec-2");
  });
});
