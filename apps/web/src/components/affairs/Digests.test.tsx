import { render, screen } from "@testing-library/react";
import userEvent from "../planner/user-shim";
import { beforeEach, describe, expect, it, vi } from "vitest";

const push = vi.fn();
const apiFetch = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), apiFetch: (...a: unknown[]) => apiFetch(...a) }));

import { ArchiveView } from "./ArchiveView";
import { DigestList } from "./DigestList";
import { DigestView } from "./DigestView";
import { card } from "./fixtures";

beforeEach(() => {
  push.mockReset();
  apiFetch.mockReset();
});

describe("ArchiveView", () => {
  it("groups cards by IST date and re-requests when the month changes", async () => {
    const articles = [
      card("1", { publishedAt: "2026-12-14T03:00:00Z" }),
      card("2", { publishedAt: "2026-12-14T01:00:00Z" }),
      card("3", { publishedAt: "2026-12-13T03:00:00Z" }),
    ];
    render(<ArchiveView initial={{ articles, nextCursor: null }} query={{ tab: "archive" }} />);
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual(["Mon 14 Dec", "Sun 13 Dec"]);
    await userEvent.type(screen.getByLabelText("Month"), "2026-11");
    expect(push).toHaveBeenLastCalledWith("/current-affairs?tab=archive&from=2026-11-01&to=2026-11-30");
  });
});

describe("DigestList", () => {
  it("lists digests with counts and an empty state", () => {
    const { rerender } = render(<DigestList digests={[{ id: "d1", title: "t", periodStart: "2026-09-28", periodEnd: "2026-10-04", articleCount: 7 }]} />);
    expect(screen.getByRole("link", { name: /28 Sep–04 Oct/ })).toHaveAttribute("href", "/current-affairs/digests/d1");
    expect(screen.getByText("7 articles")).toBeInTheDocument();
    rerender(<DigestList digests={[]} />);
    expect(screen.getByText("No digests yet")).toBeInTheDocument();
  });
});

describe("DigestView", () => {
  it("groups under GS headings and keeps every article", () => {
    render(
      <DigestView
        data={{
          digest: { id: "d1", title: "t", periodStart: "2026-09-28", periodEnd: "2026-10-04" },
          groups: [
            { key: "GS2", title: "GS II", articles: [card("1"), card("2")] },
            { key: "GS3", title: "GS III", articles: [card("3")] },
          ],
        }}
      />,
    );
    expect(screen.getByRole("heading", { name: "GS II" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "GS III" })).toBeInTheDocument();
    expect(screen.getAllByRole("article")).toHaveLength(3);
  });
});
