import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "../planner/user-shim";
import { beforeEach, describe, expect, it, vi } from "vitest";

const apiFetch = vi.fn();
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), apiFetch: (...a: unknown[]) => apiFetch(...a) }));

import { card } from "./fixtures";
import { TrashList } from "./TrashList";

beforeEach(() => {
  apiFetch.mockReset();
});

const trashed = (id: string) => card(id, { deletedAt: "2026-12-05T10:00:00Z" });

describe("TrashList", () => {
  it("shows the 30-day notice and an empty state", () => {
    render(<TrashList notes={[]} />);
    expect(screen.getByText(/kept for 30 days/)).toBeInTheDocument();
    expect(screen.getByText("Trash is empty.")).toBeInTheDocument();
  });

  it("restores a note", async () => {
    apiFetch.mockResolvedValue({ note: {} });
    const user = userEvent;
    render(<TrashList notes={[trashed("1"), trashed("2")]} />);
    await user.click(screen.getByRole("button", { name: "Restore Note 1" }));
    await waitFor(() => expect(screen.queryByText("Note 1")).toBeNull());
    expect(apiFetch).toHaveBeenCalledWith("/notes/1/restore", { method: "POST" });
    expect(screen.getByText("Note 2")).toBeInTheDocument();
  });

  it("asks for confirmation before deleting forever, and cancel does nothing", async () => {
    apiFetch.mockResolvedValue(undefined);
    const user = userEvent;
    render(<TrashList notes={[trashed("1")]} />);
    await user.click(screen.getByRole("button", { name: "Delete Note 1 forever" }));
    const dialog = screen.getByRole("dialog", { name: "Delete forever?" });
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(apiFetch).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Delete Note 1 forever" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete forever" }));
    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/notes/1/permanent", { method: "DELETE" }));
    await waitFor(() => expect(screen.getByText("Trash is empty.")).toBeInTheDocument());
  });

  it("shows an error when restore fails and keeps the note", async () => {
    apiFetch.mockRejectedValue(new Error("x"));
    const user = userEvent;
    render(<TrashList notes={[trashed("1")]} />);
    await user.click(screen.getByRole("button", { name: "Restore Note 1" }));
    await waitFor(() => expect(screen.getByText("We couldn't restore that note.")).toBeInTheDocument());
    expect(screen.getByText("Note 1")).toBeInTheDocument();
  });
});
