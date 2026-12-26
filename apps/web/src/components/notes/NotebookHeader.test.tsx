import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "../planner/user-shim";
import { beforeEach, describe, expect, it, vi } from "vitest";

const apiFetch = vi.fn();
const push = vi.fn();
const refresh = vi.fn();
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), apiFetch: (...a: unknown[]) => apiFetch(...a) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh }) }));

import { ApiError } from "@/lib/api";
import type { Notebook } from "@/lib/types";
import { NotebookHeader } from "./NotebookHeader";

const nb = (o: Partial<Notebook> = {}): Notebook => ({ id: "nb1", name: "Ethics", kind: "custom", syllabusNodeId: null, noteCount: 3, ...o });

beforeEach(() => {
  apiFetch.mockReset();
  push.mockReset();
  refresh.mockReset();
});

describe("NotebookHeader", () => {
  it("shows the name and note count, and a way back", () => {
    render(<NotebookHeader notebook={nb({ noteCount: 1 })} />);
    expect(screen.getByRole("heading", { name: "Ethics" })).toBeInTheDocument();
    expect(screen.getByText("1 note")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "← All notes" })).toHaveAttribute("href", "/notes");
  });

  it("offers no rename or delete for subject and system notebooks", () => {
    render(<NotebookHeader notebook={nb({ kind: "subject", name: "Indian Polity" })} />);
    expect(screen.queryByRole("button", { name: "Rename" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Delete notebook" })).toBeNull();
  });

  it("renames a notebook and refreshes", async () => {
    apiFetch.mockResolvedValueOnce({});
    render(<NotebookHeader notebook={nb()} />);
    await userEvent.click(screen.getByRole("button", { name: "Rename" }));
    const field = screen.getByLabelText("Notebook name");
    await userEvent.clear(field);
    await userEvent.type(field, "Ethics cases");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(apiFetch).toHaveBeenCalledWith("/notebooks/nb1", { method: "PATCH", body: JSON.stringify({ name: "Ethics cases" }) });
  });

  it("says when the name is taken", async () => {
    apiFetch.mockRejectedValueOnce(new ApiError(409, "conflict", "x"));
    render(<NotebookHeader notebook={nb()} />);
    await userEvent.click(screen.getByRole("button", { name: "Rename" }));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/name may already exist/)).toBeInTheDocument();
  });

  it("confirms before deleting, tells where the notes go, then returns to the list", async () => {
    apiFetch.mockResolvedValueOnce(undefined);
    render(<NotebookHeader notebook={nb()} />);
    await userEvent.click(screen.getByRole("button", { name: "Delete notebook" }));
    expect(screen.getByText("Its notes are not deleted. They move to Unfiled.")).toBeInTheDocument();
    expect(apiFetch).not.toHaveBeenCalled();
    await userEvent.click(screen.getAllByRole("button", { name: "Delete notebook" })[1]);
    await waitFor(() => expect(push).toHaveBeenCalledWith("/notes"));
    expect(apiFetch).toHaveBeenCalledWith("/notebooks/nb1", { method: "DELETE" });
  });
});
