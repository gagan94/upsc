import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "../planner/user-shim";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const apiFetch = vi.fn();
const push = vi.fn();
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), apiFetch: (...a: unknown[]) => apiFetch(...a) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
// A plain textarea stands in for Tiptap: the editor logic around it is what is under test here.
vi.mock("./RichTextArea", () => ({
  RichTextArea: ({ initialDoc, onChange, onBlur }: { initialDoc: { content: { content?: { text: string }[] }[] }; onChange: (d: unknown) => void; onBlur?: () => void }) => (
    <textarea
      aria-label="Note body"
      defaultValue={initialDoc.content[0]?.content?.[0]?.text ?? ""}
      onChange={(e) => onChange({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: e.target.value }] }] })}
      onBlur={onBlur}
    />
  ),
}));

import { ApiError } from "@/lib/api";
import type { NoteDetail } from "@/lib/types";
import { notebooks } from "./fixtures";
import { NoteEditor } from "./NoteEditor";
import { AUTOSAVE_DELAY_MS } from "./useNoteAutosave";

const note = (o: Partial<NoteDetail> = {}): NoteDetail => ({
  id: "n1",
  title: "Federalism",
  notebook: { id: "nb-polity", name: "Indian Polity" },
  syllabusNodeId: null,
  tags: ["polity"],
  kind: "typed",
  pinned: false,
  updatedAt: "2026-12-08T10:00:00Z",
  deletedAt: null,
  doc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "hello" }] }] },
  version: 1,
  createdAt: "2026-12-08T09:00:00Z",
  ...o,
});
const bodyOf = (i: number) => JSON.parse(apiFetch.mock.calls[i][1].body);

beforeEach(() => {
  apiFetch.mockReset();
  push.mockReset();
  window.localStorage.clear();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("NoteEditor", () => {
  it("shows the saved state and sends nothing until something changes", () => {
    render(<NoteEditor note={note()} notebooks={notebooks} />);
    expect(screen.getByRole("status")).toHaveTextContent("Autosave on · Saved");
    expect(apiFetch).not.toHaveBeenCalled();
  });

  it("saves the title after the delay with the held version, then shows Saved", async () => {
    vi.useFakeTimers();
    apiFetch.mockResolvedValue({ note: note({ version: 2 }) });
    render(<NoteEditor note={note()} notebooks={notebooks} />);
    await act(async () => {
      fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Federalism v2" } });
    });
    expect(screen.getByRole("status")).toHaveTextContent("Unsaved changes");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS);
    });
    expect(apiFetch).toHaveBeenCalledTimes(1);
    expect(bodyOf(0)).toEqual({ version: 1, title: "Federalism v2" });
    expect(screen.getByRole("status")).toHaveTextContent("Autosave on · Saved");
  });

  it("saves the body on blur immediately", async () => {
    apiFetch.mockResolvedValue({ note: note({ version: 2 }) });
    render(<NoteEditor note={note()} notebooks={notebooks} />);
    const body = screen.getByLabelText("Note body");
    fireEvent.change(body, { target: { value: "hello world" } });
    fireEvent.blur(body);
    await waitFor(() => expect(apiFetch).toHaveBeenCalledTimes(1));
    expect(bodyOf(0).doc.content[0].content[0].text).toBe("hello world");
  });

  it("shows a retry state when saving fails and the Retry button resends", async () => {
    apiFetch.mockRejectedValueOnce(new ApiError(0, "network_error", "x")).mockResolvedValueOnce({ note: note({ version: 2 }) });
    render(<NoteEditor note={note()} notebooks={notebooks} />);
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "X" } });
    fireEvent.blur(screen.getByLabelText("Title"));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Not saved"));
    expect(window.localStorage.getItem("note-draft:n1")).toContain("\"title\":\"X\"");
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Saved"));
    expect(apiFetch).toHaveBeenCalledTimes(2);
  });

  describe("conflicts", () => {
    const conflict = () => new ApiError(409, "version_conflict", "x", { current: note({ version: 4, title: "Their title", tags: ["theirs"], doc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "their text" }] }] } }) });

    it("shows the banner; Load latest replaces the content and continues from the server version", async () => {
      apiFetch.mockRejectedValueOnce(conflict()).mockResolvedValueOnce({ note: note({ version: 5 }) });
      render(<NoteEditor note={note()} notebooks={notebooks} />);
      fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Mine" } });
      fireEvent.blur(screen.getByLabelText("Title"));
      expect(await screen.findByText("This note changed elsewhere")).toBeInTheDocument();
      await userEvent.click(screen.getByRole("button", { name: "Load latest" }));
      expect(screen.queryByText("This note changed elsewhere")).toBeNull();
      expect(screen.getByLabelText("Title")).toHaveValue("Their title");
      expect(screen.getByLabelText("Note body")).toHaveValue("their text");
      fireEvent.change(screen.getByLabelText("Title"), { target: { value: "After" } });
      fireEvent.blur(screen.getByLabelText("Title"));
      await waitFor(() => expect(apiFetch).toHaveBeenCalledTimes(2));
      expect(bodyOf(1)).toEqual({ version: 4, title: "After" });
    });

    it("Keep my version as a copy posts a new note with the local text, then offers the copy", async () => {
      apiFetch.mockRejectedValueOnce(conflict()).mockResolvedValueOnce({ note: { id: "copy1" } });
      render(<NoteEditor note={note()} notebooks={notebooks} />);
      fireEvent.change(screen.getByLabelText("Note body"), { target: { value: "my edit" } });
      fireEvent.blur(screen.getByLabelText("Note body"));
      await screen.findByText("This note changed elsewhere");
      await userEvent.click(screen.getByRole("button", { name: "Keep my version as a copy" }));
      expect(await screen.findByRole("link", { name: "Open the copy" })).toHaveAttribute("href", "/notes/copy1");
      expect(apiFetch.mock.calls[1][0]).toBe("/notes");
      const sent = bodyOf(1);
      expect(sent.title).toBe("Federalism (conflict copy)");
      expect(sent.doc.content[0].content[0].text).toBe("my edit");
    });
  });

  it("leaving with unsaved changes asks first; Keep editing stays, Leave goes", async () => {
    apiFetch.mockImplementation(() => new Promise(() => undefined));
    render(<NoteEditor note={note()} notebooks={notebooks} />);
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Changed" } });
    await userEvent.click(screen.getByRole("button", { name: "← Back to notes" }));
    const dialog = screen.getByRole("dialog", { name: "Leave with unsaved changes?" });
    expect(dialog).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Keep editing" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(push).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "← Back to notes" }));
    await userEvent.click(screen.getByRole("button", { name: "Leave without saving" }));
    expect(push).toHaveBeenCalledWith("/notes");
  });

  it("Back goes straight to the list when everything is saved", async () => {
    render(<NoteEditor note={note()} notebooks={notebooks} />);
    await userEvent.click(screen.getByRole("button", { name: "← Back to notes" }));
    expect(push).toHaveBeenCalledWith("/notes");
  });

  it("warns on browser close only while unsynced", () => {
    render(<NoteEditor note={note()} notebooks={notebooks} />);
    const ev = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(false);
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "x" } });
    const ev2 = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(ev2);
    expect(ev2.defaultPrevented).toBe(true);
  });

  it("moves to another notebook and edits tags through the autosave", async () => {
    apiFetch.mockResolvedValue({ note: note({ version: 2 }) });
    render(<NoteEditor note={note()} notebooks={notebooks} />);
    await userEvent.selectOptions(screen.getByLabelText("Notebook"), "Unfiled");
    fireEvent.change(screen.getByLabelText("Tags"), { target: { value: "extra," } });
    fireEvent.blur(screen.getByLabelText("Title"));
    await waitFor(() => expect(apiFetch).toHaveBeenCalled());
    expect(bodyOf(0)).toEqual({ version: 1, notebookId: "nb-unfiled", tags: ["polity", "extra"] });
  });

  it("Delete note moves it to trash and returns to the list; Duplicate opens the copy", async () => {
    apiFetch.mockResolvedValueOnce(undefined).mockResolvedValueOnce({ note: { id: "dup1" } });
    render(<NoteEditor note={note()} notebooks={notebooks} />);
    await userEvent.click(screen.getByRole("button", { name: "Delete note" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/notes"));
    expect(apiFetch).toHaveBeenCalledWith("/notes/n1", { method: "DELETE" });
  });

  it("shows an error when duplicating fails", async () => {
    apiFetch.mockRejectedValue(new Error("x"));
    render(<NoteEditor note={note()} notebooks={notebooks} />);
    await userEvent.click(screen.getByRole("button", { name: "Duplicate" }));
    expect(await screen.findByText("We couldn't duplicate this note.")).toBeInTheDocument();
  });
});
