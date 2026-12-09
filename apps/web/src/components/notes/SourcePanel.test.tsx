import { render, screen } from "@testing-library/react";
import userEvent from "../planner/user-shim";
import { beforeEach, describe, expect, it, vi } from "vitest";

const apiFetch = vi.fn();
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), apiFetch: (...a: unknown[]) => apiFetch(...a) }));

import type { NoteSource } from "@/lib/types";
import { SourcePanel } from "./SourcePanel";

const src = (o: Partial<NoteSource> = {}): NoteSource => ({
  id: "s1",
  sourceType: "article",
  sourceId: "a1",
  anchor: { blockId: "b1", start: 0, end: 5 },
  quote: "Exact quote",
  snapshot: { title: "Finance Commission", source: "the_hindu", publishedAt: "2026-12-14T03:00:00Z", url: null, isSample: true },
  status: "ok",
  capturedAt: "2026-12-14T04:00:00Z",
  ...o,
});

beforeEach(() => apiFetch.mockReset());

describe("SourcePanel", () => {
  it("renders an ok source with quote and article link", () => {
    render(<SourcePanel noteId="n1" sources={[src()]} />);
    expect(screen.getByText("Exact quote")).toBeInTheDocument();
    expect(screen.getByText("Sample article")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open article" })).toHaveAttribute("href", "/current-affairs/a1");
  });
  it("changed shows the notice with the original quote and Keep posts once", async () => {
    apiFetch.mockResolvedValue(undefined);
    render(<SourcePanel noteId="n1" sources={[src({ status: "changed" })]} />);
    expect(screen.getByText("Source changed")).toBeInTheDocument();
    expect(screen.getByText("Exact quote")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Keep" }));
    expect(apiFetch).toHaveBeenCalledTimes(1);
    expect(apiFetch).toHaveBeenCalledWith("/notes/n1/sources/s1/keep", { method: "POST" });
    expect(screen.queryByText("Source changed")).toBeNull();
  });
  it("unavailable hides the article link", () => {
    render(<SourcePanel noteId="n1" sources={[src({ status: "unavailable" })]} />);
    expect(screen.getByText("Source unavailable — your excerpt is kept")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Open article" })).toBeNull();
  });
  it("shows a quote with markup as text", () => {
    const { container } = render(<SourcePanel noteId="n1" sources={[src({ quote: "<img src=x onerror=alert(1)>" })]} />);
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByText("<img src=x onerror=alert(1)>")).toBeInTheDocument();
  });
  it("renders nothing without sources", () => {
    const { container } = render(<SourcePanel noteId="n1" sources={[]} />);
    expect(container).toBeEmptyDOMElement();
  });
});
