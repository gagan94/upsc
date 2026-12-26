import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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
  subjects: [],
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

  describe("word search v2", () => {
    const crumb = { subject: { id: "s1", title: "Indian Polity" }, topic: { id: "t1", title: "Preamble" }, lesson: null, note: { id: "n1", title: "Polity notes" }, section: { id: "a", title: "Basics" } };
    const withHits = () =>
      body({
        results: [
          {
            type: "note",
            id: "n1",
            title: "Polity notes",
            context: "",
            snippet: "",
            href: "/notes/n1",
            hits: [
              { id: "u1", kind: "excerpt", snippet: "the <<federal>> structure", href: "/notes/n1?section=a&unit=u1", breadcrumb: crumb },
              { id: "u2", kind: "section_text", snippet: "<script>x</script> <<federal>> idea", href: "/notes/n1?section=a&unit=u2", breadcrumb: { ...crumb, section: { id: "b", title: "More" } } },
            ],
          },
        ],
        counts: { notes: 1, lessons: 0, questions: 0 },
        subjects: [
          { id: "s1", title: "Indian Polity", notes: 1, lessons: 0, count: 1 },
          { id: "s2", title: "Geography", notes: 0, lessons: 2, count: 2 },
        ],
      });

    it("shows each hit with where it comes from, linking to the exact place, and never injects HTML", async () => {
      apiFetch.mockResolvedValue(withHits());
      const { container } = render(<SearchResults initialQuery="federal" initialType="all" onAskAi={() => {}} />);
      await screen.findByText("Polity notes");
      expect(screen.getAllByText("Indian Polity › Preamble")).toHaveLength(2);
      expect(screen.getByText("Polity notes › Basics")).toBeInTheDocument();
      expect(screen.getByText("Polity notes › More")).toBeInTheDocument();
      const links = screen.getAllByRole("link", { name: "Open match in Polity notes" });
      expect(links.map((l) => l.getAttribute("href"))).toEqual(["/notes/n1?section=a&unit=u1", "/notes/n1?section=a&unit=u2"]);
      expect(container.querySelectorAll("mark")).toHaveLength(2);
      expect(container.querySelector("script")).toBeNull();
    });

    it("shows subject chips with counts, and choosing one re-searches with that subject and keeps the chips", async () => {
      apiFetch.mockResolvedValueOnce(withHits()).mockResolvedValueOnce(body({ subjects: [{ id: "s2", title: "Geography", notes: 0, lessons: 2, count: 2 }] }));
      render(<SearchResults initialQuery="federal" initialType="all" onAskAi={() => {}} />);
      const group = await screen.findByRole("group", { name: "Filter by subject" });
      expect(screen.getByRole("button", { name: "All subjects" })).toHaveAttribute("aria-pressed", "true");
      fireEvent.click(within(group).getByRole("button", { name: "Geography (2)" }));
      await waitFor(() => expect(apiFetch).toHaveBeenLastCalledWith("/search?q=federal&type=all&subject=s2"));
      expect(replace).toHaveBeenLastCalledWith("/search?q=federal&subject=s2");
      expect(within(group).getByRole("button", { name: "Geography (2)" })).toHaveAttribute("aria-pressed", "true");
      expect(within(group).getByRole("button", { name: "Indian Polity (1)" })).toBeInTheDocument();
      fireEvent.click(within(group).getByRole("button", { name: "All subjects" }));
      await waitFor(() => expect(apiFetch).toHaveBeenLastCalledWith("/search?q=federal&type=all"));
    });

    it("starts filtered when the page URL carries a subject, and the load-more request keeps it", async () => {
      apiFetch.mockResolvedValueOnce(body({ nextCursor: "c1" })).mockResolvedValueOnce(body());
      render(<SearchResults initialQuery="fed" initialType="notes" initialSubject="s1" onAskAi={() => {}} />);
      await screen.findByRole("button", { name: "Show more" });
      expect(apiFetch).toHaveBeenNthCalledWith(1, "/search?q=fed&type=notes&subject=s1");
      fireEvent.click(screen.getByRole("button", { name: "Show more" }));
      await waitFor(() => expect(apiFetch).toHaveBeenNthCalledWith(2, "/search?q=fed&type=notes&subject=s1&cursor=c1"));
    });

    it("has no subject chips when the server sends none, or on the Questions tab", async () => {
      apiFetch.mockResolvedValueOnce(body());
      const { unmount } = render(<SearchResults initialQuery="fed" initialType="all" onAskAi={() => {}} />);
      await screen.findByText("Federalism");
      expect(screen.queryByRole("group", { name: "Filter by subject" })).toBeNull();
      unmount();
      apiFetch.mockResolvedValueOnce(withHits());
      render(<SearchResults initialQuery="fed" initialType="questions" onAskAi={() => {}} />);
      await screen.findByText("Polity notes");
      expect(screen.queryByRole("group", { name: "Filter by subject" })).toBeNull();
    });
  });
});
