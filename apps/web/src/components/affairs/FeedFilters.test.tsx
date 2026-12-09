import { render, screen } from "@testing-library/react";
import userEvent from "../planner/user-shim";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { affairsQueryString, feedApiPath, parseAffairsQuery } from "@/lib/affairs-views";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

import { FeedFilters } from "./FeedFilters";

beforeEach(() => push.mockReset());

describe("affairs query", () => {
  it("round-trips through the URL", () => {
    const q = parseAffairsQuery({ tab: "saved", source: "the_hindu", gs: "GS2", exam: "prelims", q: "finance", bogus: "x" });
    expect(affairsQueryString(q)).toBe("?tab=saved&source=the_hindu&gs=GS2&exam=prelims&q=finance");
    expect(feedApiPath(q)).toBe("/affairs/articles?tab=saved&source=the_hindu&gs=GS2&exam=prelims&q=finance");
    expect(parseAffairsQuery({ source: "evil", gs: "GS9", q: "a" })).toEqual({ tab: "today" });
    expect(feedApiPath({ tab: "today" })).toBe("/affairs/articles?tab=today");
  });
});

describe("FeedFilters", () => {
  it("shows active filters and Clear filters restores plain Today", async () => {
    render(<FeedFilters query={{ tab: "today", source: "the_hindu", gs: "GS2", exam: "prelims" }} />);
    expect(screen.getByRole("radio", { name: "The Hindu" })).toBeChecked();
    expect(screen.getByLabelText("GS paper")).toHaveValue("GS2");
    await userEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(push).toHaveBeenCalledWith("/current-affairs");
  });

  it("changing a filter pushes the URL", async () => {
    render(<FeedFilters query={{ tab: "today" }} />);
    await userEvent.click(screen.getByRole("radio", { name: "PIB" }));
    expect(push).toHaveBeenCalledWith("/current-affairs?source=pib");
    await userEvent.selectOptions(screen.getByLabelText("GS paper"), "GS3");
    expect(push).toHaveBeenLastCalledWith("/current-affairs?gs=GS3");
  });

  it("submits the search text", async () => {
    render(<FeedFilters query={{ tab: "saved" }} />);
    await userEvent.type(screen.getByLabelText("Search news"), "finance");
    await userEvent.click(screen.getByRole("button", { name: "Search" }));
    expect(push).toHaveBeenCalledWith("/current-affairs?tab=saved&q=finance");
  });
});
