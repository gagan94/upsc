import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "../planner/user-shim";
import { beforeEach, describe, expect, it, vi } from "vitest";

const apiFetch = vi.fn();
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), apiFetch: (...a: unknown[]) => apiFetch(...a) }));

import { ApiError } from "@/lib/api";
import { SaveToNotesDialog, type SourceSelection } from "./SaveToNotesDialog";

const selection: SourceSelection = { activityId: "lesson-1", blockId: "1", start: 0, end: 30, quote: "The Constituent Assembly framed the Constitution." };
const topic = { id: "t1", title: "Historical Background" };
const targets = (o: object = {}) => ({
  lesson: { id: "lesson-1", title: "The Company Rule", topic, subject: { id: "s1", title: "Indian Polity" } },
  recentNotes: [
    { id: "n1", title: "Polity notes", updatedAt: "2026-12-08T10:00:00Z", sections: [{ id: "a", title: "Basics", topic: null }, { id: "b", title: "Reforms", topic }] },
    { id: "n2", title: "Other", updatedAt: "2026-12-07T10:00:00Z", sections: [{ id: "c", title: "Only section", topic: null }] },
  ],
  notesLinkedToThisLesson: [],
  suggested: null,
  ...o,
});
const saved = { note: { id: "n1", title: "Polity notes" }, section: { id: "b", title: "Reforms", version: 3 }, source: { id: "x1" }, openUrl: "/notes/n1?section=b&source=x1" };
const setup = (props: Partial<React.ComponentProps<typeof SaveToNotesDialog>> = {}) => {
  const onClose = vi.fn();
  const onSaved = vi.fn();
  render(<SaveToNotesDialog open onClose={onClose} onSaved={onSaved} selection={selection} {...props} />);
  return { onClose, onSaved };
};
const clickSave = async () => {
  const button = await screen.findByRole("button", { name: "Save to notes" });
  await waitFor(() => expect(button).toBeEnabled());
  await userEvent.click(button);
};
const bodyOfSave = () => JSON.parse(apiFetch.mock.calls.find((c) => c[0] === "/notes/from-source")![1].body);

beforeEach(() => {
  apiFetch.mockReset();
});

describe("SaveToNotesDialog", () => {
  it("shows the passage, where it is from and how many words, without ever treating it as HTML", async () => {
    apiFetch.mockResolvedValue(targets());
    const { container } = render(<SaveToNotesDialog open onClose={() => undefined} selection={{ ...selection, quote: "<img src=x onerror=alert(1)> seven words are enough here" }} />);
    expect(await screen.findByText(/Indian Polity › Historical Background · The Company Rule · 8 words/)).toBeInTheDocument();
    expect(container.ownerDocument.querySelector("img")).toBeNull();
    expect(apiFetch).toHaveBeenCalledWith("/notes/save-targets?sourceType=lesson&sourceId=lesson-1");
  });

  it("starts on a new note named after the lesson when nothing is suggested, and saves to a new note and section", async () => {
    apiFetch.mockResolvedValueOnce(targets()).mockResolvedValueOnce(saved);
    const { onSaved } = setup();
    await waitFor(() => expect(screen.getByLabelText("New note title")).toHaveValue("The Company Rule"));
    expect(screen.getByLabelText("Section name")).toHaveValue("Historical Background");
    await clickSave();
    expect(await screen.findByText(/Saved to/)).toBeInTheDocument();
    expect(bodyOfSave()).toEqual({
      source: { type: "lesson", ...selection },
      target: { newNote: { title: "The Company Rule" } },
      section: { newSection: { title: "Historical Background" } },
    });
    expect(onSaved).toHaveBeenCalledWith(saved);
    expect(screen.getByRole("link", { name: "Open note" })).toHaveAttribute("href", "/notes/n1?section=b&source=x1");
  });

  it("preselects the suggested note and section, and saves into the chosen existing section with a comment and tags", async () => {
    apiFetch.mockResolvedValueOnce(targets({ suggested: { noteId: "n1", sectionId: "b" } })).mockResolvedValueOnce(saved);
    setup();
    const sections = await screen.findByRole("list", { name: "Sections" });
    expect(within(sections).getByRole("radio", { name: /Reforms/ })).toBeChecked();
    fireEvent.change(screen.getByLabelText("Add a comment (optional)"), { target: { value: "Remember" } });
    fireEvent.change(screen.getByLabelText("Tags"), { target: { value: "polity," } });
    await clickSave();
    await screen.findByText(/Saved to/);
    expect(bodyOfSave()).toMatchObject({ target: { noteId: "n1" }, section: { sectionId: "b" }, comment: "Remember", tags: ["polity"] });
  });

  it("lets the user pick another note, then another section, or a new section in it", async () => {
    apiFetch.mockResolvedValueOnce(targets()).mockResolvedValueOnce(saved);
    setup();
    await userEvent.click(await screen.findByRole("radio", { name: "Other" }));
    const sections = screen.getByRole("list", { name: "Sections" });
    expect(within(sections).getByRole("radio", { name: /Only section/ })).toBeChecked();
    await userEvent.click(within(sections).getByRole("radio", { name: /New section/ }));
    fireEvent.change(screen.getByLabelText("New section name"), { target: { value: "Extra" } });
    await clickSave();
    await screen.findByText(/Saved to/);
    expect(bodyOfSave()).toMatchObject({ target: { noteId: "n2" }, section: { newSection: { title: "Extra" } } });
  });

  it("marks notes that already hold passages from this lesson", async () => {
    apiFetch.mockResolvedValue(targets({ notesLinkedToThisLesson: [targets().recentNotes[0]] }));
    setup();
    expect(await screen.findByText("Already has passages from this lesson")).toBeInTheDocument();
    expect(screen.getAllByRole("radio", { name: /Polity notes/ })).toHaveLength(1);
  });

  it("searches the user's notes by title as they type", async () => {
    apiFetch.mockResolvedValueOnce(targets()).mockResolvedValueOnce(targets({ recentNotes: [] }));
    setup();
    await screen.findByRole("radio", { name: "Other" });
    fireEvent.change(screen.getByLabelText("Search your notes"), { target: { value: "zzz" } });
    await waitFor(() => expect(apiFetch).toHaveBeenLastCalledWith("/notes/save-targets?sourceType=lesson&sourceId=lesson-1&q=zzz"));
    await waitFor(() => expect(screen.queryByRole("radio", { name: "Other" })).toBeNull());
  });

  it("refuses more than 1000 words before calling the server", async () => {
    apiFetch.mockResolvedValue(targets());
    setup({ selection: { ...selection, quote: Array.from({ length: 1001 }, (_, i) => `w${i}`).join(" ") } });
    expect(await screen.findByText(/That is 1001 words/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save to notes" })).toBeDisabled();
  });

  it.each([
    [new ApiError(422, "quote_mismatch", "x"), /select the passage again/],
    [new ApiError(422, "quote_too_long", "x"), /at most 1000 words/],
    [new ApiError(402, "entitlement_required", "x"), /isn't part of your plan/],
    [new ApiError(409, "limit_reached", "x"), /most sections allowed/],
    [new ApiError(500, "internal", "x"), /couldn't save this/],
  ])("explains a failed save (%#)", async (err, text) => {
    apiFetch.mockResolvedValueOnce(targets()).mockRejectedValueOnce(err);
    setup();
    await clickSave();
    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save to notes" })).toBeEnabled();
  });

  it("says the passage is already saved and links to it", async () => {
    apiFetch.mockResolvedValueOnce(targets()).mockRejectedValueOnce(new ApiError(409, "already_saved", "x", { openUrl: "/notes/n1?section=a&source=x0" }));
    setup();
    await clickSave();
    expect(await screen.findByText(/already saved in that section/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open it" })).toHaveAttribute("href", "/notes/n1?section=a&source=x0");
  });

  it("shows an error when the notes cannot be loaded, and cannot save", async () => {
    apiFetch.mockRejectedValue(new ApiError(0, "network_error", "x"));
    setup();
    expect(await screen.findByText(/couldn't load your notes/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save to notes" })).toBeDisabled();
  });

  it("renders nothing and loads nothing while closed", () => {
    render(<SaveToNotesDialog open={false} onClose={() => undefined} selection={selection} />);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(apiFetch).not.toHaveBeenCalled();
  });
});
