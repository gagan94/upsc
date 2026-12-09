import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const apiFetch = vi.fn();
const push = vi.fn();
vi.mock("@/lib/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/api")>()),
  apiFetch: (...a: unknown[]) => apiFetch(...a),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
}));

import { SearchPalette } from "./SearchPalette";

const res = (o: object = {}) => ({
  results: [
    {
      type: "note",
      id: "n1",
      title: "Federalism notes",
      context: "Polity",
      snippet: "about <<federal>> <script>x</script>",
      href: "/notes/n1",
    },
    {
      type: "lesson",
      id: "l1",
      title: "Federal structure",
      context: "Polity",
      snippet: "",
      href: "/learn",
    },
  ],
  counts: { notes: 1, lessons: 1, questions: 0, news: 0 },
  nextCursor: null,
  suggestions: [],
  ...o,
});

beforeEach(() => {
  vi.useFakeTimers();
  apiFetch.mockReset();
  push.mockReset();
  apiFetch.mockImplementation(async (path: string) =>
    path.startsWith("/search/recent") ? { recent: ["polity"] } : res(),
  );
});
afterEach(() => vi.useRealTimers());

const flush = () =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(300);
  });
const type = (v: string) =>
  fireEvent.change(screen.getByRole("combobox"), { target: { value: v } });

describe("SearchPalette", () => {
  it("shows recent searches when empty and clears them", async () => {
    render(<SearchPalette open onClose={() => {}} onAskAi={() => {}} />);
    await flush();
    expect(screen.getByRole("button", { name: "polity" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(apiFetch).toHaveBeenCalledWith("/search/recent", {
      method: "DELETE",
    });
    expect(screen.queryByRole("button", { name: "polity" })).toBeNull();
  });

  it("debounces typing into one request and renders options with inert snippets", async () => {
    const { container } = render(
      <SearchPalette open onClose={() => {}} onAskAi={() => {}} />,
    );
    await flush();
    apiFetch.mockClear();
    type("fe");
    type("fed");
    type("fede");
    await flush();
    const searches = apiFetch.mock.calls.filter((c) =>
      String(c[0]).startsWith("/search?"),
    );
    expect(searches).toHaveLength(1);
    expect(searches[0][0]).toBe("/search?q=fede&type=all");
    expect(screen.getAllByRole("option")).toHaveLength(2);
    expect(container.querySelector("mark")?.textContent).toBe("federal");
    expect(container.querySelector("script")).toBeNull();
  });

  it("arrow keys move and Enter opens the result", async () => {
    const onClose = vi.fn();
    render(<SearchPalette open onClose={onClose} onAskAi={() => {}} />);
    await flush();
    type("fed");
    await flush();
    const box = screen.getByRole("combobox");
    fireEvent.keyDown(box, { key: "ArrowDown" });
    expect(screen.getAllByRole("option")[1]).toHaveAttribute(
      "aria-selected",
      "true",
    );
    fireEvent.keyDown(box, { key: "Enter" });
    expect(push).toHaveBeenCalledWith("/learn");
    expect(onClose).toHaveBeenCalled();
  });

  it("Escape closes; a 1-character query shows a hint and makes no request", async () => {
    const onClose = vi.fn();
    render(<SearchPalette open onClose={onClose} onAskAi={() => {}} />);
    await flush();
    apiFetch.mockClear();
    type("a");
    await flush();
    expect(screen.getByText(/at least 2 characters/)).toBeInTheDocument();
    expect(apiFetch).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByRole("combobox"), { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });

  it("Ask AI passes the query", async () => {
    const onAskAi = vi.fn();
    render(<SearchPalette open onClose={() => {}} onAskAi={onAskAi} />);
    await flush();
    type("federalism");
    await flush();
    fireEvent.click(screen.getByRole("button", { name: /Ask AI about/ }));
    expect(onAskAi).toHaveBeenCalledWith("federalism");
  });
});
