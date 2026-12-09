import { render, screen, waitFor, within } from "@testing-library/react";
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

  it("labels kinds", () => {
    render(<NotesOverview {...base} notes={[card("1"), card("2", { kind: "source_excerpt" })]} />);
    expect(screen.getAllByText("Typed · Personal notebook").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Source linked · Exact excerpt retained").length).toBeGreaterThan(0);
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

  it("search and sort push the right URL", async () => {
    const user = userEvent;
    render(<NotesOverview {...base} notes={[card("1")]} query={{ notebook: "nb-polity" }} />);
    await user.type(screen.getByLabelText("Search notes"), " fed ");
    await user.click(screen.getByRole("button", { name: "Search" }));
    expect(push).toHaveBeenLastCalledWith("/notes?notebook=nb-polity&q=fed");
    await user.selectOptions(screen.getByLabelText("Sort by"), "Title A–Z");
    expect(push).toHaveBeenLastCalledWith("/notes?notebook=nb-polity&sort=title");
  });

  it("New note posts the title and notebook and routes to the editor", async () => {
    apiFetch.mockResolvedValue({ note: { id: "new1" } });
    const user = userEvent;
    render(<NotesOverview {...base} notes={[card("1")]} />);
    await user.click(screen.getByRole("button", { name: "New note" }));
    const dialog = screen.getByRole("dialog", { name: "New note" });
    await user.type(within(dialog).getByLabelText("Title"), "Fresh");
    await user.click(within(dialog).getByRole("button", { name: "Create note" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/notes/new1"));
    expect(apiFetch.mock.calls[0][0]).toBe("/notes");
    expect(JSON.parse(apiFetch.mock.calls[0][1].body)).toEqual({ title: "Fresh", notebookId: "nb-unfiled" });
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
});
