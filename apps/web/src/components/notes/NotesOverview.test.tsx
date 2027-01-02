import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "../planner/user-shim";
import { beforeEach, describe, expect, it, vi } from "vitest";

const apiFetch = vi.fn();
const push = vi.fn();
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), apiFetch: (...a: unknown[]) => apiFetch(...a) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

import { card, notebooks } from "./fixtures";
import { NotesOverview } from "./NotesOverview";

beforeEach(() => {
  apiFetch.mockReset();
  push.mockReset();
});

const base = { notebooks, nextCursor: null, query: {} };

describe("NotesOverview", () => {
  it("renders notes with notebook, tags and the continue-editing card", () => {
    render(<NotesOverview {...base} notes={[card("1", { tags: ["polity"] }), card("2")]} />);
    expect(screen.getByRole("heading", { name: "Continue editing" })).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "Note 1" }).length).toBeGreaterThan(0);
    expect(screen.getByRole("link", { name: "polity" })).toHaveAttribute("href", "/notes?tag=polity");
    expect(screen.getByRole("navigation", { name: "Notebooks" })).toBeInTheDocument();
  });

  it("shows snippet markers as <mark> and never injects HTML", () => {
    const { container } = render(<NotesOverview {...base} notes={[card("1", { snippet: "see <<federalism>> and <script>x</script>" })]} query={{ q: "federalism" }} />);
    const mark = container.querySelector("mark");
    expect(mark?.textContent).toBe("federalism");
    expect(container.querySelector("script")).toBeNull();
    expect(screen.getByText(/<script>x<\/script>/)).toBeInTheDocument();
  });

  it("does not show Continue editing when filtered, and shows the filtered empty state", () => {
    render(<NotesOverview {...base} notes={[]} query={{ q: "zzz", tag: "t" }} />);
    expect(screen.queryByRole("heading", { name: "Continue editing" })).toBeNull();
    expect(screen.getByText("No notes match these filters")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Clear filters" })).toHaveAttribute("href", "/notes");
  });

  it("shows the first-run empty state", () => {
    render(<NotesOverview {...base} notes={[]} />);
    expect(screen.getByText("No notes yet")).toBeInTheDocument();
  });

  it("searches on Enter, sorts, and clears the search", () => {
    render(<NotesOverview {...base} notes={[card("1")]} query={{ notebook: "nb-polity" }} />);
    const box = screen.getByRole("searchbox", { name: "Search notes" });
    expect(screen.queryByRole("button", { name: "Search" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Clear search" })).toBeNull();
    fireEvent.change(box, { target: { value: " fed " } });
    fireEvent.submit(box.closest("form")!);
    expect(push).toHaveBeenLastCalledWith("/notes?notebook=nb-polity&q=fed");
    fireEvent.change(screen.getByRole("combobox", { name: "Sort by" }), { target: { value: "title" } });
    expect(push).toHaveBeenLastCalledWith("/notes?notebook=nb-polity&sort=title");
  });

  it("the clear button empties the box and drops the search from the list", () => {
    render(<NotesOverview {...base} notes={[]} query={{ q: "fed", tag: "t" }} />);
    fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect(screen.getByRole("searchbox", { name: "Search notes" })).toHaveValue("");
    expect(push).toHaveBeenLastCalledWith("/notes?tag=t");
  });

  it("New note creates a blank note at once and opens it ready to title", async () => {
    apiFetch.mockResolvedValue({ note: { id: "new1" } });
    render(<NotesOverview {...base} notes={[card("1")]} />);
    await userEvent.click(screen.getByRole("button", { name: "New note" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/notes/new1?new=1"));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(apiFetch.mock.calls[0][0]).toBe("/notes");
    expect(JSON.parse(apiFetch.mock.calls[0][1].body)).toEqual({ notebookId: "nb-unfiled" });
  });

  it("New note inside a notebook goes into that notebook, and says so if it fails", async () => {
    apiFetch.mockRejectedValue(new Error("boom"));
    render(<NotesOverview {...base} notes={[card("1")]} query={{ notebook: "nb-polity" }} />);
    await userEvent.click(screen.getByRole("button", { name: "New note" }));
    expect(await screen.findByText("We couldn't create the note. Please try again.")).toBeInTheDocument();
    expect(JSON.parse(apiFetch.mock.calls[0][1].body)).toEqual({ notebookId: "nb-polity" });
  });

  it("New notebook is a link until used; Escape closes it and Enter creates it", async () => {
    apiFetch.mockImplementation(async (p: string) => (p.startsWith("/notes") ? { notes: [], nextCursor: null } : { notebooks }));
    render(<NotesOverview {...base} notes={[card("1")]} />);
    expect(screen.queryByRole("textbox", { name: "New notebook" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "New notebook" }));
    const name = screen.getByRole("textbox", { name: "New notebook" });
    expect(name).toHaveFocus();
    fireEvent.keyDown(name, { key: "Escape" });
    expect(screen.queryByRole("textbox", { name: "New notebook" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "New notebook" }));
    fireEvent.change(screen.getByRole("textbox", { name: "New notebook" }), { target: { value: " Essays " } });
    fireEvent.submit(screen.getByRole("textbox", { name: "New notebook" }).closest("form")!);
    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/notebooks", { method: "POST", body: JSON.stringify({ name: "Essays" }) }));
    await waitFor(() => expect(screen.queryByRole("textbox", { name: "New notebook" })).toBeNull());
  });

  it("delete shows Undo and Undo restores the note in place", async () => {
    apiFetch.mockResolvedValue(undefined);
    const user = userEvent;
    render(<NotesOverview {...base} notes={[card("1"), card("2")]} />);
    await user.click(screen.getByRole("button", { name: "Delete Note 1" }));
    await waitFor(() => expect(screen.getByText("Note deleted")).toBeInTheDocument());
    expect(apiFetch).toHaveBeenCalledWith("/notes/1", { method: "DELETE" });
    expect(screen.queryByRole("button", { name: "Delete Note 1" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Delete Note 1" })).toBeInTheDocument());
    expect(apiFetch).toHaveBeenLastCalledWith("/notes/1/restore", { method: "POST" });
    const rows = screen.getAllByRole("listitem").filter((li) => li.querySelector('input[type="checkbox"]'));
    expect(rows[0]).toHaveTextContent("Note 1");
  });

  it("shows an error and keeps the note when delete fails", async () => {
    apiFetch.mockRejectedValue(new Error("boom"));
    const user = userEvent;
    render(<NotesOverview {...base} notes={[card("1")]} />);
    await user.click(screen.getByRole("button", { name: "Delete Note 1" }));
    await waitFor(() => expect(screen.getByText("We couldn't delete that note.")).toBeInTheDocument());
    expect(screen.getByRole("button", { name: "Delete Note 1" })).toBeInTheDocument();
  });

  it("bulk move posts the selected ids and reloads", async () => {
    apiFetch.mockImplementation(async (p: string) => {
      if (p === "/notes/bulk") return { updated: 2 };
      if (p.startsWith("/notes")) return { notes: [card("1"), card("2")], nextCursor: null };
      return { notebooks };
    });
    const user = userEvent;
    render(<NotesOverview {...base} notes={[card("1"), card("2")]} />);
    await user.click(screen.getByLabelText("Select Note 1"));
    await user.click(screen.getByLabelText("Select Note 2"));
    expect(screen.getByText("2 selected")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Move" })).toBeDisabled();
    await user.selectOptions(screen.getByLabelText("Move to"), "Unfiled");
    await user.click(screen.getByRole("button", { name: "Move" }));
    await waitFor(() => expect(apiFetch.mock.calls.some((c) => c[0] === "/notes/bulk")).toBe(true));
    const call = apiFetch.mock.calls.find((c) => c[0] === "/notes/bulk")!;
    expect(JSON.parse(call[1].body)).toEqual({ ids: ["1", "2"], action: "move", notebookId: "nb-unfiled" });
    await waitFor(() => expect(screen.queryByText("2 selected")).toBeNull());
  });

  it("Load more appends the next page using the cursor", async () => {
    apiFetch.mockResolvedValue({ notes: [card("3")], nextCursor: null });
    const user = userEvent;
    render(<NotesOverview {...base} notes={[card("1")]} nextCursor="25" />);
    await user.click(screen.getByRole("button", { name: "Load more" }));
    await waitFor(() => expect(screen.getByLabelText("Select Note 3")).toBeInTheDocument());
    expect(apiFetch).toHaveBeenCalledWith("/notes?cursor=25");
    expect(screen.queryByRole("button", { name: "Load more" })).toBeNull();
  });

  describe("notes v2", () => {
    it("shows every note with its subject and topic, section count and saved passages, and no type label or download", () => {
      render(
        <NotesOverview
          {...base}
          notes={[
            card("1", { subject: { id: "s", title: "Indian Polity" }, topic: { id: "t", title: "Preamble", subject: { id: "s", title: "Indian Polity" } }, sectionCount: 3, sourceCount: 2 }),
            card("2", { sectionCount: 1, sourceCount: 0 }),
          ]}
        />,
      );
      const row = screen.getAllByRole("listitem").find((li) => li.textContent?.includes("Note 1"))!;
      expect(within(row).getByText("Indian Polity › Preamble")).toBeInTheDocument();
      expect(within(row).getByText("3 sections")).toBeInTheDocument();
      expect(within(row).getByText("2 saved passages")).toBeInTheDocument();
      const plain = screen.getAllByRole("listitem").find((li) => li.textContent?.includes("Note 2"))!;
      expect(within(plain).queryByText(/section/)).toBeNull();
      expect(within(plain).queryByText(/saved passage/)).toBeNull();
      for (const w of [/download/i, /export/i, /handwritten/i, /source-linked/i]) expect(screen.queryByText(w)).toBeNull();
    });

    it("notebook links open the notebook page", () => {
      render(<NotesOverview {...base} notes={[card("1")]} />);
      expect(within(screen.getByRole("navigation", { name: "Notebooks" })).getByRole("link", { name: /Indian Polity/ })).toHaveAttribute("href", "/notes/notebooks/nb-polity");
    });

    it("the Filters dialog applies notebook, subject, tag and saved-passages to the URL", async () => {
      render(<NotesOverview {...base} notes={[card("1")]} />);
      await userEvent.click(screen.getByRole("button", { name: "Filters" }));
      const dialog = screen.getByRole("dialog", { name: "Filter notes" });
      await userEvent.selectOptions(within(dialog).getByLabelText("Subject"), "Indian Polity");
      await userEvent.type(within(dialog).getByLabelText("Tag"), "polity");
      await userEvent.click(within(dialog).getByLabelText(/saved passages from lessons/));
      await userEvent.click(within(dialog).getByRole("button", { name: "Apply filters" }));
      expect(push).toHaveBeenCalledWith("/notes?subject=n1&tag=polity&hasSources=true");
    });

    it("shows the chosen filters and a way to clear them", () => {
      render(<NotesOverview {...base} notes={[]} query={{ subject: "n1", hasSources: true }} />);
      expect(screen.getByText("Subject: Indian Polity")).toBeInTheDocument();
      expect(screen.getByText("With saved passages")).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "Clear filters" })).toHaveAttribute("href", "/notes");
      expect(screen.getByText("No notes match these filters")).toBeInTheDocument();
    });

    it("compact (notebook page) has no page title, rail or continue card, and keeps its own path in links", async () => {
      render(<NotesOverview {...base} notes={[card("1", { tags: ["polity"] })]} query={{ notebook: "nb-polity" }} compact basePath="/notes/notebooks/nb-polity" />);
      expect(screen.queryByRole("heading", { name: "Notes" })).toBeNull();
      expect(screen.queryByRole("navigation", { name: "Notebooks" })).toBeNull();
      expect(screen.queryByRole("heading", { name: "Continue editing" })).toBeNull();
      expect(screen.getByRole("link", { name: "polity" })).toHaveAttribute("href", "/notes/notebooks/nb-polity?tag=polity");
      await userEvent.click(screen.getByRole("button", { name: "Filters" }));
      await userEvent.type(screen.getByLabelText("Tag"), "x");
      await userEvent.click(screen.getByRole("button", { name: "Apply filters" }));
      expect(push).toHaveBeenCalledWith("/notes/notebooks/nb-polity?tag=x");
    });
  });
});
