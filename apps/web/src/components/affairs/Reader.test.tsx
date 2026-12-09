import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "../planner/user-shim";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const apiFetch = vi.fn();
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), apiFetch: (...a: unknown[]) => apiFetch(...a) }));

import { ApiError } from "@/lib/api";
import { detail } from "./fixtures";
import { Reader } from "./Reader";

beforeEach(() => {
  apiFetch.mockReset();
  apiFetch.mockImplementation(async (path: string) => {
    if (path.startsWith("/notes?")) return { notes: [{ id: "n9", title: "My note" }] };
    if (path === "/notebooks") return { notebooks: [{ id: "nb1", name: "Polity", kind: "subject", syllabusNodeId: "n1", noteCount: 0 }] };
    return undefined;
  });
});
afterEach(() => vi.useRealTimers());

function select(text: string) {
  const node = screen.getByText(/The Finance Commission/).firstChild!;
  const start = node.textContent!.indexOf(text);
  const range = document.createRange();
  range.setStart(node, start);
  range.setEnd(node, start + text.length);
  const sel = window.getSelection()!;
  sel.removeAllRanges();
  sel.addRange(range);
  act(() => {
    document.dispatchEvent(new Event("selectionchange"));
  });
}

describe("Reader", () => {
  it("renders sections, hides the publisher link for a sample and disables Explain", () => {
    render(<Reader article={detail("1", { isSample: true, url: null })} related={null} />);
    for (const h of ["Overview", "Read the analysis", "UPSC connection", "Exam relevance"]) expect(screen.getByRole("heading", { name: h })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Open publisher source" })).toBeNull();
    expect(screen.getByText(/Sample article — illustrative text, not published by The Hindu/)).toBeInTheDocument();
    const explain = screen.getByRole("button", { name: "Explain with AI" });
    expect(explain).toBeDisabled();
    expect(explain).toHaveAttribute("title", "Coming with Ask AI");
  });

  it("shows the publisher link when there is a url", () => {
    render(<Reader article={detail("1")} related={null} />);
    expect(screen.getByRole("link", { name: "Open publisher source" })).toHaveAttribute("href", "https://example.com/a");
  });

  it("selecting text shows the toolbar and Save passage posts the exact quote", async () => {
    apiFetch.mockImplementation(async (path: string) => {
      if (path.startsWith("/notes?")) return { notes: [] };
      if (path === "/notebooks") return { notebooks: [] };
      if (path === "/notes/from-source") return { note: { id: "note1" }, duplicate: false };
    });
    render(<Reader article={detail("1")} related={null} />);
    select("Finance Commission");
    expect(await screen.findByRole("toolbar", { name: "Selection actions" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Save passage" }));
    await userEvent.click(await screen.findByRole("button", { name: "Save passage", hidden: false }));
    const call = apiFetch.mock.calls.find((c) => c[0] === "/notes/from-source")!;
    expect(JSON.parse(call[1].body)).toMatchObject({
      sourceType: "article",
      sourceId: "1",
      mode: "passage",
      anchor: { blockId: "b1", start: 4, end: 22 },
      quote: "Finance Commission",
      target: { new: {} },
    });
    expect(await screen.findByRole("link", { name: "Open" })).toHaveAttribute("href", "/notes/note1");
  });

  it("maps quote_not_in_source to a message and offers the full-reference fallback", async () => {
    apiFetch.mockImplementation(async (path: string) => {
      if (path.startsWith("/notes?")) return { notes: [] };
      if (path === "/notebooks") return { notebooks: [] };
      throw new ApiError(422, "quote_not_in_source", "x");
    });
    render(<Reader article={detail("1")} related={null} />);
    select("Finance");
    await userEvent.click(await screen.findByRole("button", { name: "Save passage" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(dialog.querySelectorAll("button")[dialog.querySelectorAll("button").length - 1]);
    expect(await screen.findByText(/no longer matches the article/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save full reference" })).toBeInTheDocument();
  });

  it("shows the already-saved message for duplicates", async () => {
    apiFetch.mockImplementation(async (path: string) => {
      if (path.startsWith("/notes?")) return { notes: [] };
      if (path === "/notebooks") return { notebooks: [] };
      return { note: { id: "n7" }, duplicate: true };
    });
    render(<Reader article={detail("1")} related={null} />);
    await userEvent.click(screen.getByRole("button", { name: "Add to Notes" }));
    await userEvent.click(await screen.findByRole("button", { name: "Save reference" }));
    expect(await screen.findByText("Already saved")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open note" })).toHaveAttribute("href", "/notes/n7");
  });

  it("keyboard Save selection works with a programmatic selection", async () => {
    render(<Reader article={detail("1")} related={null} />);
    select("share of states");
    await userEvent.click(screen.getByRole("button", { name: "Save selection" }));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    expect(screen.getByText("share of states")).toBeInTheDocument();
  });

  it("Highlight posts once and renders a mark", async () => {
    apiFetch.mockImplementation(async (path: string) => {
      if (path.endsWith("/highlights")) return { highlight: { id: "h1", blockId: "b1", start: 4, end: 22, quote: "Finance Commission" } };
    });
    const { container } = render(<Reader article={detail("1")} related={null} />);
    select("Finance Commission");
    await userEvent.click(await screen.findByRole("button", { name: "Highlight" }));
    await waitFor(() => expect(container.querySelector("mark")?.textContent).toBe("Finance Commission"));
    expect(apiFetch.mock.calls.filter((c) => String(c[0]).endsWith("/highlights"))).toHaveLength(1);
  });

  it("Mark as read posts and toggles", async () => {
    render(<Reader article={detail("1")} related={null} />);
    await userEvent.click(screen.getByRole("button", { name: "Mark as read" }));
    expect(apiFetch).toHaveBeenCalledWith("/affairs/articles/1/read", { method: "POST" });
    expect(await screen.findByRole("button", { name: "Mark as unread" })).toBeInTheDocument();
  });

  it("Add to planner posts and confirms", async () => {
    apiFetch.mockResolvedValue({ duplicate: false });
    render(<Reader article={detail("1")} related={null} />);
    await userEvent.click(screen.getByRole("button", { name: "More" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Add to planner" }));
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(apiFetch).toHaveBeenCalledWith("/affairs/articles/1/add-to-planner", { method: "POST", body: "{}" });
    expect(await screen.findByText("Added to your planner")).toBeInTheDocument();
  });

  it("sends a report", async () => {
    apiFetch.mockResolvedValue(undefined);
    render(<Reader article={detail("1")} related={null} />);
    await userEvent.click(screen.getByRole("button", { name: "More" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Report incorrect mapping" }));
    await userEvent.type(screen.getByLabelText("What looks wrong?"), "Wrong subject");
    await userEvent.click(screen.getByRole("button", { name: "Send report" }));
    expect(JSON.parse(apiFetch.mock.calls.at(-1)![1].body)).toEqual({ kind: "mapping", message: "Wrong subject" });
  });

  it("retracted view has no body or save actions", () => {
    render(<Reader article={detail("1", { retracted: true, status: "retracted", bodyAvailable: false, blocks: null, bookmarked: true, state: { readAt: null, bookmarkedAt: "2026-12-01T00:00:00Z", lastPosition: null, highlights: [] } })} related={null} />);
    expect(screen.getByText(/withdrawn by the source/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remove from saved" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add to Notes" })).toBeNull();
    expect(screen.queryByText(/Finance Commission/)).toBeNull();
  });

  it("body unavailable shows the brief and the publisher link only", () => {
    render(<Reader article={detail("1", { bodyAvailable: false, blocks: null })} related={null} />);
    expect(screen.getByText(/full text isn't available/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save selection" })).toBeNull();
    expect(screen.getByRole("link", { name: "Open publisher source" })).toBeInTheDocument();
  });
});

describe("read tracking", () => {
  function scrollTo(fraction: number) {
    Object.defineProperty(document.documentElement, "scrollHeight", { configurable: true, value: 1000 });
    Object.defineProperty(window, "innerHeight", { configurable: true, value: 500 });
    Object.defineProperty(window, "scrollY", { configurable: true, value: fraction * 1000 - 500 });
    fireEvent.scroll(window);
  }
  it("marks read once, only after both thresholds", async () => {
    vi.useFakeTimers();
    apiFetch.mockResolvedValue(undefined);
    render(<Reader article={detail("1", { readMinutes: 1 })} related={null} />);
    scrollTo(0.9);
    await act(async () => { await vi.advanceTimersByTimeAsync(20_000); });
    expect(apiFetch.mock.calls.some((c) => String(c[0]).endsWith("/read"))).toBe(false);
    await act(async () => { await vi.advanceTimersByTimeAsync(20_000); });
    expect(apiFetch.mock.calls.filter((c) => String(c[0]).endsWith("/read"))).toHaveLength(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(apiFetch.mock.calls.filter((c) => String(c[0]).endsWith("/read"))).toHaveLength(1);
  });
  it("does not mark read when not scrolled far enough", async () => {
    vi.useFakeTimers();
    apiFetch.mockResolvedValue(undefined);
    render(<Reader article={detail("1", { readMinutes: 1 })} related={null} />);
    scrollTo(0.5);
    await act(async () => { await vi.advanceTimersByTimeAsync(120_000); });
    expect(apiFetch.mock.calls.some((c) => String(c[0]).endsWith("/read"))).toBe(false);
  });
});
