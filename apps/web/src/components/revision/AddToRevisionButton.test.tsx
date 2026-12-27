import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const apiFetch = vi.fn();
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), apiFetch: (...a: unknown[]) => apiFetch(...a) }));

import { AddToRevisionButton } from "./AddToRevisionButton";

beforeEach(() => apiFetch.mockReset());

describe("AddToRevisionButton", () => {
  it("shows nothing when there is nothing to make cards from", () => {
    const { container } = render(<AddToRevisionButton choices={[]} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("runs beforeOpen (for example saving a note) and then opens the suggestions for the source", async () => {
    const order: string[] = [];
    apiFetch.mockImplementation(async () => {
      order.push("fetch");
      return { source: { label: "l", text: "t" }, drafts: [] };
    });
    render(<AddToRevisionButton label="Save & add" beforeOpen={async () => void order.push("saved")} choices={[{ label: "This question", source: { type: "question", id: "q1" } }]} />);
    fireEvent.click(screen.getByRole("button", { name: "Save & add" }));
    await waitFor(() => expect(apiFetch).toHaveBeenCalled());
    expect(order).toEqual(["saved", "fetch"]);
    expect(JSON.parse(apiFetch.mock.calls[0][1].body)).toEqual({ type: "question", id: "q1" });
    expect(screen.getByRole("dialog", { name: "Add to revision" })).toBeInTheDocument();
  });
});
