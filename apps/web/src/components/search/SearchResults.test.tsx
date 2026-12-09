import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const apiFetch = vi.fn();
const replace = vi.fn();
vi.mock("@/lib/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/api")>()),
  apiFetch: (...a: unknown[]) => apiFetch(...a),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, push: vi.fn() }),
}));

import { SearchResults } from "./SearchResults";

const body = (o: object = {}) => ({
  results: [
    {
      type: "note",
      id: "n1",
      title: "Federalism",
      context: "Notebook · Polity",
      snippet: "a <<federal>> <script>x</script>",
      href: "/notes/n1",
    },
    {
      type: "lesson",
      id: "l1",
      title: "Locked lesson",
      context: "Economy",
      snippet: "",
      href: "/learn",
      locked: true,
    },
    {
      type: "question",
      id: "q1",
      title: "Which article",
      context: "Prelims",
      snippet: "",
      href: "/practice",
      isSample: true,
    },
  ],
  counts: { notes: 1, lessons: 1, questions: 1 },
  nextCursor: null,
  suggestions: [],
  ...o,
});

beforeEach(() => {
  apiFetch.mockReset();
  replace.mockReset();
  apiFetch.mockResolvedValue(body());
});

describe("SearchResults", () => {
  it("renders rows with chips, counts, disabled News/Forum and inert snippets", async () => {
    const { container } = render(
      <SearchResults initialQuery="fed" initialType="all" onAskAi={() => {}} />,
    );
    expect(await screen.findByText("Locked lesson")).toBeInTheDocument();
    expect(screen.getByText("Locked")).toBeInTheDocument();
    expect(screen.getByText("Sample")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "All (3)" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /News/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: /Forum/ })).toBeDisabled();
    expect(container.querySelector("mark")?.textContent).toBe("federal");
    expect(container.querySelector("script")).toBeNull();
    expect(
      screen.getByRole("link", { name: "Open Federalism" }),
    ).toHaveAttribute("href", "/notes/n1");
  });

  it("Notes tab re-requests with type=notes", async () => {
    render(
      <SearchResults initialQuery="fed" initialType="all" onAskAi={() => {}} />,
    );
    await screen.findByText("Federalism");
    fireEvent.click(screen.getByRole("tab", { name: /Notes/ }));
    await waitFor(() =>
      expect(apiFetch).toHaveBeenLastCalledWith("/search?q=fed&type=notes"),
    );
    expect(replace).toHaveBeenCalledWith("/search?q=fed&type=notes");
  });

  it("empty state shows suggestions and Ask AI with the query", async () => {
    apiFetch.mockResolvedValue(body({ results: [], suggestions: ["polity"] }));
    const onAskAi = vi.fn();
    render(
      <SearchResults initialQuery="zzzz" initialType="all" onAskAi={onAskAi} />,
    );
    expect(await screen.findByText(/No results for/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "polity" })).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Browse syllabus" }),
    ).toHaveAttribute("href", "/learn");
    fireEvent.click(screen.getByRole("button", { name: /Ask AI about/ }));
    expect(onAskAi).toHaveBeenCalledWith("zzzz");
  });

  it("a 1-character query shows a hint and does not request", () => {
    render(
      <SearchResults initialQuery="a" initialType="all" onAskAi={() => {}} />,
    );
    expect(screen.getByText(/at least 2 characters/)).toBeInTheDocument();
    expect(apiFetch).not.toHaveBeenCalled();
  });
});
