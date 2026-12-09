import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "../planner/user-shim";
import { beforeEach, describe, expect, it, vi } from "vitest";

const apiFetch = vi.fn();
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), apiFetch: (...a: unknown[]) => apiFetch(...a) }));

import { card, detail } from "./fixtures";
import { FeedList } from "./FeedList";

beforeEach(() => apiFetch.mockReset());
const q = { tab: "today" as const };

describe("FeedList", () => {
  it("renders badges and links", () => {
    render(<FeedList initial={{ articles: [card("1", { isSample: true, mappingPending: true })], nextCursor: null }} query={q} />);
    expect(screen.getByText("Sample article")).toBeInTheDocument();
    expect(screen.getByText("Mapping pending")).toBeInTheDocument();
    expect(screen.getByText("GS II")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Read Article 1" })).toHaveAttribute("href", "/current-affairs/1");
  });

  it("bookmarks optimistically and rolls back on error", async () => {
    apiFetch.mockResolvedValueOnce(undefined);
    render(<FeedList initial={{ articles: [card("1")], nextCursor: null }} query={q} />);
    await userEvent.click(screen.getByRole("button", { name: /bookmark Article 1/ }));
    expect(screen.getByRole("button", { name: /remove bookmark/ })).toHaveAttribute("aria-pressed", "true");
    expect(apiFetch).toHaveBeenCalledWith("/affairs/articles/1/bookmark", { method: "POST" });

    apiFetch.mockRejectedValueOnce(new Error("x"));
    await userEvent.click(screen.getByRole("button", { name: /remove bookmark/ }));
    await waitFor(() => expect(screen.getByText(/couldn't update your bookmark/)).toBeInTheDocument());
    expect(screen.getByRole("button", { name: /remove bookmark/ })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText(/couldn't update your bookmark/)).toBeInTheDocument();
  });

  it("Preview opens the overview panel without navigating", async () => {
    apiFetch.mockResolvedValueOnce({ article: detail("1") });
    render(<FeedList initial={{ articles: [card("1")], nextCursor: null }} query={q} />);
    await userEvent.click(screen.getByRole("button", { name: /Preview/ }));
    expect(await screen.findByText("Overview text")).toBeInTheDocument();
    expect(screen.getByText("Prelims point")).toBeInTheDocument();
    expect(screen.getByText("Mains angle")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Read full article" })).toHaveAttribute("href", "/current-affairs/1");
  });

  it("shows the fell-back notice", () => {
    render(<FeedList initial={{ articles: [card("1")], nextCursor: null, date: "2026-12-13", fellBack: true }} query={q} />);
    expect(screen.getByText(/No articles yet for today — showing Sun 13 Dec/)).toBeInTheDocument();
  });

  it("shows the withdrawn banner and no Read button for a retracted saved article", () => {
    render(<FeedList initial={{ articles: [card("1", { retracted: true, bookmarked: true })], nextCursor: null }} query={{ tab: "saved" }} />);
    expect(screen.getByText("This article was withdrawn by the source.")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Read/ })).toBeNull();
  });

  it("shows tab empty states", () => {
    render(<FeedList initial={{ articles: [], nextCursor: null }} query={{ tab: "saved" }} />);
    expect(screen.getByText("Bookmark articles to find them here")).toBeInTheDocument();
  });

  it("Load more appends and keeps the list when page 2 fails", async () => {
    apiFetch.mockResolvedValueOnce({ articles: [card("2")], nextCursor: "c2" });
    render(<FeedList initial={{ articles: [card("1")], nextCursor: "c1" }} query={q} />);
    await userEvent.click(screen.getByRole("button", { name: "Load more" }));
    expect(await screen.findByRole("link", { name: "Article 2" })).toBeInTheDocument();
    expect(apiFetch.mock.calls[0][0]).toContain("cursor=c1");
    apiFetch.mockRejectedValueOnce(new Error("x"));
    await userEvent.click(screen.getByRole("button", { name: "Load more" }));
    expect(await screen.findByText("We couldn't load more articles.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Article 1" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Article 2" })).toBeInTheDocument();
  });
});
