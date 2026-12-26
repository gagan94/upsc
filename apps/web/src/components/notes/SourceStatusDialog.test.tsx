import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "../planner/user-shim";
import { beforeEach, describe, expect, it, vi } from "vitest";

const apiFetch = vi.fn();
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), apiFetch: (...a: unknown[]) => apiFetch(...a) }));

import { ApiError } from "@/lib/api";
import { excerpt } from "./fixtures";
import { SourceStatusDialog } from "./SourceStatusDialog";

const setup = (source = excerpt("x1", { status: "changed" })) => {
  const onClose = vi.fn();
  const onResolved = vi.fn();
  render(<SourceStatusDialog noteId="n1" source={source} onClose={onClose} onResolved={onResolved} />);
  return { onClose, onResolved };
};

beforeEach(() => {
  apiFetch.mockReset();
});

describe("SourceStatusDialog", () => {
  it("renders nothing without a source and does not call the API", () => {
    render(<SourceStatusDialog noteId="n1" source={null} onClose={() => undefined} onResolved={() => undefined} />);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(apiFetch).not.toHaveBeenCalled();
  });

  it("changed: shows both texts; Update asks the server to update and reports the new excerpt", async () => {
    const updated = excerpt("x1", { quote: "New lesson text." });
    apiFetch
      .mockResolvedValueOnce({ source: excerpt("x1", { status: "changed" }), current: { text: "New lesson text." } })
      .mockResolvedValueOnce({ source: updated });
    const { onResolved, onClose } = setup();
    expect(await screen.findByText("In the lesson now")).toBeInTheDocument();
    expect(screen.getByText("Your saved text")).toBeInTheDocument();
    expect(screen.getAllByText("New lesson text.")).toHaveLength(1);
    await userEvent.click(screen.getByRole("button", { name: "Update to the lesson's text" }));
    await waitFor(() => expect(onResolved).toHaveBeenCalledWith(updated));
    expect(apiFetch.mock.calls[1]).toEqual(["/notes/n1/sources/x1/resolve", { method: "POST", body: JSON.stringify({ action: "update" }) }]);
    expect(onClose).toHaveBeenCalled();
  });

  it("changed: Keep my text sends keep", async () => {
    apiFetch.mockResolvedValueOnce({ source: excerpt("x1", { status: "changed" }), current: { text: "x" } }).mockResolvedValueOnce({ source: excerpt("x1") });
    setup();
    await userEvent.click(await screen.findByRole("button", { name: "Keep my text" }));
    await waitFor(() => expect(apiFetch).toHaveBeenCalledTimes(2));
    expect(JSON.parse(apiFetch.mock.calls[1][1].body)).toEqual({ action: "keep" });
  });

  it("unavailable: says the lesson is gone and only offers to keep the text", async () => {
    apiFetch.mockResolvedValueOnce({ source: excerpt("x1", { status: "unavailable" }), current: { text: null } });
    setup(excerpt("x1", { status: "unavailable" }));
    expect(await screen.findByText(/no longer available/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Update to the lesson/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Keep my text" })).toBeInTheDocument();
  });

  it("up to date: tells the user and tells the page when the status was stale", async () => {
    const fresh = excerpt("x1");
    apiFetch.mockResolvedValueOnce({ source: fresh, current: { text: null } });
    const { onResolved } = setup(excerpt("x1", { status: "changed" }));
    expect(await screen.findByText("This text matches the lesson.")).toBeInTheDocument();
    expect(onResolved).toHaveBeenCalledWith(fresh);
    expect(screen.queryByRole("button", { name: "Keep my text" })).toBeNull();
  });

  it("shows an error when the check fails and when the update fails", async () => {
    apiFetch.mockRejectedValueOnce(new ApiError(0, "network_error", "x"));
    setup();
    expect(await screen.findByText(/couldn't check the lesson/)).toBeInTheDocument();
  });

  it("an update that fails keeps the dialog open with a message", async () => {
    apiFetch.mockResolvedValueOnce({ source: excerpt("x1", { status: "changed" }), current: { text: "t" } }).mockRejectedValueOnce(new ApiError(500, "x", "x"));
    const { onClose } = setup();
    await userEvent.click(await screen.findByRole("button", { name: "Keep my text" }));
    expect(await screen.findByText(/couldn't update this saved text/)).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });
});
