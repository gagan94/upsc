import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "../planner/user-shim";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const apiFetch = vi.fn();
const push = vi.fn();
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), apiFetch: (...a: unknown[]) => apiFetch(...a) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
// A plain textarea stands in for Tiptap: the editor logic around it is what is under test here.
vi.mock("./RichTextArea", () => ({
  RichTextArea: ({
    initialDoc,
    onChange,
    onBlur,
    label,
    excerpts,
    onReviewExcerpt,
  }: {
    initialDoc: { content: { content?: { text: string }[] }[] };
    onChange: (d: unknown) => void;
    onBlur?: () => void;
    label?: string;
    excerpts?: { id: string; quote: string }[];
    onReviewExcerpt?: (id: string) => void;
  }) => (
    <div>
      <textarea
        aria-label={label ?? "Note body"}
        defaultValue={initialDoc.content[0]?.content?.[0]?.text ?? ""}
        onChange={(e) => onChange({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: e.target.value }] }] })}
        onBlur={onBlur}
      />
      {(excerpts ?? []).map((x) => (
        <button key={x.id} type="button" onClick={() => onReviewExcerpt?.(x.id)}>
          Review {x.quote.slice(0, 12)}
        </button>
      ))}
    </div>
  ),
}));

import { ApiError } from "@/lib/api";
import type { NoteDetail, NoteSection } from "@/lib/types";
import { doc, excerpt, noteDetail, notebooks, section } from "./fixtures";
import { NoteEditor } from "./NoteEditor";
import { AUTOSAVE_DELAY_MS } from "./useNoteAutosave";

const note = (o: Partial<NoteDetail> = {}) => noteDetail(o);
const bodyOf = (i: number) => JSON.parse(apiFetch.mock.calls[i][1].body);
const two = () => note({ sections: [section("s1", { title: "Basics", position: 0 }), section("s2", { title: "Powers", position: 1, doc: doc("second") })] });
const savedSection = (id: string, version: number, o: Partial<NoteSection> = {}) => ({ section: section(id, { version, ...o }) });

beforeEach(() => {
  apiFetch.mockReset();
  push.mockReset();
  window.localStorage.clear();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("NoteEditor for a brand new note", () => {
  it("puts the cursor in the title with the placeholder name selected", () => {
    render(<NoteEditor note={note({ title: "Untitled note" })} notebooks={notebooks} isNew />);
    const title = screen.getByLabelText("Title") as HTMLInputElement;
    expect(title).toHaveFocus();
    expect(title.selectionEnd).toBe("Untitled note".length);
  });

  it("does not grab focus for an existing note", () => {
    render(<NoteEditor note={note()} notebooks={notebooks} />);
    expect(screen.getByLabelText("Title")).not.toHaveFocus();
  });
});

describe("NoteEditor", () => {
  it("shows the saved state and sends nothing until something changes", () => {
    render(<NoteEditor note={note()} notebooks={notebooks} />);
    expect(screen.getAllByRole("status")[0]).toHaveTextContent("Autosave on · Saved");
    expect(apiFetch).not.toHaveBeenCalled();
  });

  it("has no type label, no download and no export, and 'Add to revision' is available", () => {
    render(<NoteEditor note={note()} notebooks={notebooks} />);
    for (const w of [/download/i, /export/i, /handwritten/i, /source-linked/i, /^typed$/i]) expect(screen.queryByText(w)).toBeNull();
    expect(screen.getByRole("button", { name: "Add to revision" })).toBeEnabled();
  });

  it("saves the note title after the delay with the note version, then shows Saved", async () => {
    vi.useFakeTimers();
    apiFetch.mockResolvedValue({ note: note({ version: 2 }) });
    render(<NoteEditor note={note()} notebooks={notebooks} />);
    await act(async () => {
      fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Federalism v2" } });
    });
    expect(screen.getAllByRole("status")[0]).toHaveTextContent("Unsaved changes");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS);
    });
    expect(apiFetch).toHaveBeenCalledTimes(1);
    expect(apiFetch.mock.calls[0][0]).toBe("/notes/n1");
    expect(bodyOf(0)).toEqual({ version: 1, title: "Federalism v2" });
    expect(screen.getAllByRole("status")[0]).toHaveTextContent("Autosave on · Saved");
  });

  it("saves a section's text to that section on blur, with the section's version", async () => {
    apiFetch.mockResolvedValue(savedSection("s1", 2));
    render(<NoteEditor note={note()} notebooks={notebooks} />);
    const body = screen.getByLabelText("Section 1 text");
    fireEvent.change(body, { target: { value: "hello world" } });
    fireEvent.blur(body);
    await waitFor(() => expect(apiFetch).toHaveBeenCalledTimes(1));
    expect(apiFetch.mock.calls[0][0]).toBe("/notes/n1/sections/s1");
    expect(bodyOf(0).version).toBe(1);
    expect(bodyOf(0).doc.content[0].content[0].text).toBe("hello world");
  });

  it("sections save independently: editing one never sends the other", async () => {
    apiFetch.mockResolvedValue(savedSection("s2", 6));
    render(<NoteEditor note={note({ sections: [section("s1", { version: 3 }), section("s2", { version: 5, position: 1 })] })} notebooks={notebooks} />);
    const second = screen.getByLabelText("Section 2 text");
    fireEvent.change(second, { target: { value: "only me" } });
    fireEvent.blur(second);
    await waitFor(() => expect(apiFetch).toHaveBeenCalledTimes(1));
    expect(apiFetch.mock.calls[0][0]).toBe("/notes/n1/sections/s2");
    expect(bodyOf(0).version).toBe(5);
  });

  it("renames a section through its own autosave", async () => {
    apiFetch.mockResolvedValue(savedSection("s1", 2, { title: "Renamed" }));
    render(<NoteEditor note={note()} notebooks={notebooks} />);
    const t = screen.getByLabelText("Section 1 title");
    fireEvent.change(t, { target: { value: "Renamed" } });
    fireEvent.blur(t);
    await waitFor(() => expect(apiFetch).toHaveBeenCalledTimes(1));
    expect(bodyOf(0)).toEqual({ version: 1, title: "Renamed" });
    // the outline follows the typed title
    expect(within(screen.getByRole("navigation", { name: "Sections" })).getByText("1. Renamed")).toBeInTheDocument();
  });

  it("shows a retry state when saving fails and the Retry button resends", async () => {
    apiFetch.mockRejectedValueOnce(new ApiError(0, "network_error", "x")).mockResolvedValueOnce(savedSection("s1", 2));
    render(<NoteEditor note={note()} notebooks={notebooks} />);
    const body = screen.getByLabelText("Section 1 text");
    fireEvent.change(body, { target: { value: "unsaved" } });
    fireEvent.blur(body);
    await waitFor(() => expect(screen.getByText(/Not saved — check your connection/)).toBeInTheDocument());
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(screen.queryByText(/Not saved/)).toBeNull());
    expect(apiFetch).toHaveBeenCalledTimes(2);
  });

  describe("conflicts", () => {
    const theirs = () => section("s1", { version: 4, title: "Their title", doc: doc("their text"), excerpts: [excerpt("x1")] });

    it("section conflict: banner, Load latest replaces that section and continues from the server version", async () => {
      apiFetch.mockRejectedValueOnce(new ApiError(409, "version_conflict", "x", { current: theirs() })).mockResolvedValueOnce(savedSection("s1", 5));
      render(<NoteEditor note={note()} notebooks={notebooks} />);
      const body = screen.getByLabelText("Section 1 text");
      fireEvent.change(body, { target: { value: "mine" } });
      fireEvent.blur(body);
      expect(await screen.findByText("This section changed elsewhere")).toBeInTheDocument();
      await userEvent.click(screen.getByRole("button", { name: "Load latest" }));
      expect(screen.queryByText("This section changed elsewhere")).toBeNull();
      expect(screen.getByLabelText("Section 1 text")).toHaveValue("their text");
      expect(screen.getByLabelText("Section 1 title")).toHaveValue("Their title");
      fireEvent.change(screen.getByLabelText("Section 1 text"), { target: { value: "after" } });
      fireEvent.blur(screen.getByLabelText("Section 1 text"));
      await waitFor(() => expect(apiFetch).toHaveBeenCalledTimes(2));
      expect(bodyOf(1).version).toBe(4);
    });

    it("a conflict in one section leaves the other section saving normally", async () => {
      apiFetch.mockImplementation((path: string) =>
        path.endsWith("/s1") ? Promise.reject(new ApiError(409, "version_conflict", "x", { current: theirs() })) : Promise.resolve(savedSection("s2", 2)),
      );
      render(<NoteEditor note={two()} notebooks={notebooks} />);
      fireEvent.change(screen.getByLabelText("Section 1 text"), { target: { value: "a" } });
      fireEvent.blur(screen.getByLabelText("Section 1 text"));
      await screen.findByText("This section changed elsewhere");
      fireEvent.change(screen.getByLabelText("Section 2 text"), { target: { value: "b" } });
      fireEvent.blur(screen.getByLabelText("Section 2 text"));
      await waitFor(() => expect(apiFetch.mock.calls.some((c) => c[0] === "/notes/n1/sections/s2")).toBe(true));
      expect(screen.getAllByText("This section changed elsewhere")).toHaveLength(1);
    });

    it("Keep my version as a new section creates it next to this one and fills it without saved-excerpt blocks", async () => {
      apiFetch
        .mockRejectedValueOnce(new ApiError(409, "version_conflict", "x", { current: theirs() }))
        .mockResolvedValueOnce({ section: section("copy1", { title: "Basics (my version)", position: 1 }) })
        .mockResolvedValueOnce({ section: section("copy1", { version: 2, title: "Basics (my version)", position: 1 }) })
        .mockResolvedValueOnce({ note: note({ sections: [section("s1"), section("copy1", { position: 1 })] }) });
      render(<NoteEditor note={note()} notebooks={notebooks} />);
      fireEvent.change(screen.getByLabelText("Section 1 text"), { target: { value: "my edit" } });
      fireEvent.blur(screen.getByLabelText("Section 1 text"));
      await screen.findByText("This section changed elsewhere");
      await userEvent.click(screen.getByRole("button", { name: "Keep my version as a new section" }));
      expect(await screen.findByRole("link", { name: "Open the copy" })).toHaveAttribute("href", "#section-copy1");
      expect(apiFetch.mock.calls[1][0]).toBe("/notes/n1/sections");
      expect(bodyOf(1)).toEqual({ title: "Basics (my version)", afterSectionId: "s1" });
      expect(apiFetch.mock.calls[2][0]).toBe("/notes/n1/sections/copy1");
      expect(bodyOf(2).doc.content[0].content[0].text).toBe("my edit");
      await waitFor(() => expect(screen.getByLabelText("Section 2 title")).toBeInTheDocument());
    });

    it("note conflict: Load latest replaces title, tags and notebook", async () => {
      apiFetch.mockRejectedValueOnce(new ApiError(409, "version_conflict", "x", { current: note({ version: 4, title: "Their title", tags: ["theirs"] }) })).mockResolvedValueOnce({ note: note({ version: 5 }) });
      render(<NoteEditor note={note()} notebooks={notebooks} />);
      fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Mine" } });
      fireEvent.blur(screen.getByLabelText("Title"));
      expect(await screen.findByText("This note changed elsewhere")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Keep my version as a copy" })).toBeNull();
      await userEvent.click(screen.getByRole("button", { name: "Load latest" }));
      expect(screen.getByLabelText("Title")).toHaveValue("Their title");
      fireEvent.change(screen.getByLabelText("Title"), { target: { value: "After" } });
      fireEvent.blur(screen.getByLabelText("Title"));
      await waitFor(() => expect(apiFetch).toHaveBeenCalledTimes(2));
      expect(bodyOf(1)).toEqual({ version: 4, title: "After" });
    });
  });

  it("leaving with unsaved section text asks first; Keep editing stays, Leave goes", async () => {
    apiFetch.mockImplementation(() => new Promise(() => undefined));
    render(<NoteEditor note={note()} notebooks={notebooks} />);
    fireEvent.change(screen.getByLabelText("Section 1 text"), { target: { value: "Changed" } });
    await userEvent.click(screen.getByRole("button", { name: "← Back to notes" }));
    expect(screen.getByRole("dialog", { name: "Leave with unsaved changes?" })).toBeInTheDocument();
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

  it("warns on browser close only while something is unsaved, in the note or in any section", () => {
    render(<NoteEditor note={two()} notebooks={notebooks} />);
    const quiet = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(quiet);
    expect(quiet.defaultPrevented).toBe(false);
    fireEvent.change(screen.getByLabelText("Section 2 text"), { target: { value: "x" } });
    const loud = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(loud);
    expect(loud.defaultPrevented).toBe(true);
  });

  it("moves to another notebook and edits tags through the note's autosave", async () => {
    apiFetch.mockResolvedValue({ note: note({ version: 2 }) });
    render(<NoteEditor note={note()} notebooks={notebooks} />);
    await userEvent.selectOptions(screen.getByLabelText("Notebook"), "Unfiled");
    fireEvent.change(screen.getByLabelText("Tags"), { target: { value: "extra," } });
    fireEvent.blur(screen.getByLabelText("Title"));
    await waitFor(() => expect(apiFetch).toHaveBeenCalled());
    expect(bodyOf(0)).toEqual({ version: 1, notebookId: "nb-unfiled", tags: ["polity", "extra"] });
  });

  it("Delete note moves it to trash and returns to the list; Duplicate shows an error when it fails", async () => {
    apiFetch.mockResolvedValueOnce(undefined);
    render(<NoteEditor note={note()} notebooks={notebooks} />);
    await userEvent.click(screen.getByRole("button", { name: "Delete note" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/notes"));
    expect(apiFetch).toHaveBeenCalledWith("/notes/n1", { method: "DELETE" });
    apiFetch.mockRejectedValue(new Error("x"));
    await userEvent.click(screen.getByRole("button", { name: "Duplicate" }));
    expect(await screen.findByText("We couldn't duplicate this note.")).toBeInTheDocument();
  });

  describe("sections", () => {
    it("lists every section in the outline with its topic", () => {
      const topic = { id: "t1", title: "Historical Background", subject: { id: "sub", title: "Indian Polity" } };
      render(<NoteEditor note={note({ sections: [section("s1", { title: "Basics", topic }), section("s2", { title: "Powers", position: 1 })] })} notebooks={notebooks} />);
      const nav = screen.getByRole("navigation", { name: "Sections" });
      expect(within(nav).getByText("1. Basics")).toBeInTheDocument();
      expect(within(nav).getByText("2. Powers")).toBeInTheDocument();
      expect(within(nav).getByText("Indian Polity › Historical Background")).toBeInTheDocument();
    });

    it("adds a section at the end", async () => {
      apiFetch.mockResolvedValueOnce({ section: section("s9", { title: "Section 2", position: 1 }) });
      render(<NoteEditor note={note()} notebooks={notebooks} />);
      await userEvent.click(screen.getByRole("button", { name: "Add section" }));
      expect(await screen.findByLabelText("Section 2 title")).toHaveValue("Section 2");
      expect(apiFetch).toHaveBeenCalledWith("/notes/n1/sections", { method: "POST", body: "{}" });
    });

    it("does not offer to add a 51st section", () => {
      const many = Array.from({ length: 50 }, (_, i) => section(`s${i}`, { position: i }));
      render(<NoteEditor note={note({ sections: many })} notebooks={notebooks} />);
      expect(screen.getByRole("button", { name: "Add section" })).toBeDisabled();
    });

    it("deletes a section with an Undo that brings it back in place", async () => {
      apiFetch.mockResolvedValueOnce(undefined).mockResolvedValueOnce({ section: section("s1", { title: "Basics", position: 0 }) });
      render(<NoteEditor note={two()} notebooks={notebooks} />);
      await userEvent.click(screen.getByRole("button", { name: "Delete section 1" }));
      expect(await screen.findByText("Section “Basics” deleted.")).toBeInTheDocument();
      expect(screen.queryByLabelText("Section 2 title")).toBeNull();
      expect(apiFetch).toHaveBeenCalledWith("/notes/n1/sections/s1", { method: "DELETE" });
      await userEvent.click(screen.getByRole("button", { name: "Undo" }));
      await waitFor(() => expect(screen.getByLabelText("Section 2 title")).toHaveValue("Powers"));
      expect(screen.getByLabelText("Section 1 title")).toHaveValue("Basics");
      expect(screen.queryByText(/deleted\./)).toBeNull();
    });

    it("cannot delete the only section", () => {
      render(<NoteEditor note={note()} notebooks={notebooks} />);
      expect(screen.getByRole("button", { name: "Delete section 1" })).toBeDisabled();
    });

    it("moves a section down by sending the new order", async () => {
      apiFetch.mockResolvedValueOnce({ sections: [] });
      render(<NoteEditor note={two()} notebooks={notebooks} />);
      expect(screen.getByRole("button", { name: "Move section 1 up" })).toBeDisabled();
      expect(screen.getByRole("button", { name: "Move section 2 down" })).toBeDisabled();
      await userEvent.click(screen.getByRole("button", { name: "Move section 1 down" }));
      await waitFor(() => expect(screen.getByLabelText("Section 1 title")).toHaveValue("Powers"));
      expect(apiFetch.mock.calls[0][0]).toBe("/notes/n1/sections/order");
      expect(bodyOf(0)).toEqual({ order: ["s2", "s1"] });
    });

    it("highlights the section a search result points at", () => {
      render(<NoteEditor note={two()} notebooks={notebooks} focusSectionId="s2" />);
      expect(screen.getByRole("region", { name: "Section 2" })).toHaveAttribute("data-highlighted", "true");
      expect(screen.getByRole("region", { name: "Section 1" })).not.toHaveAttribute("data-highlighted");
    });
  });

  it("lists linked sources by lesson", () => {
    render(
      <NoteEditor
        note={note({ sections: [section("s1", { excerpts: [excerpt("x1"), excerpt("x2", { quote: "Another passage." })] })] })}
        notebooks={notebooks}
      />,
    );
    const linked = screen.getByRole("region", { name: "Linked sources" });
    expect(within(linked).getByText("The Company Rule · 2 saved passages")).toBeInTheDocument();
  });

  it("opens the source dialog for an excerpt and shows 'matches the lesson' when it is up to date", async () => {
    apiFetch.mockResolvedValueOnce({ source: excerpt("x1"), current: { text: null } });
    render(<NoteEditor note={note({ sections: [section("s1", { excerpts: [excerpt("x1")] })] })} notebooks={notebooks} />);
    await userEvent.click(screen.getByRole("button", { name: /^Review The Preamble/ }));
    expect(await screen.findByText("This text matches the lesson.")).toBeInTheDocument();
    expect(apiFetch.mock.calls[0][0]).toBe("/notes/n1/sources/x1/check");
  });
});
