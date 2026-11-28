import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "../planner/user-shim";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MentorCard } from "@/lib/types";

const apiFetch = vi.fn();
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), apiFetch: (...a: unknown[]) => apiFetch(...a) }));

import { MentorDirectory } from "./MentorDirectory";

const card = (id: string, o: Partial<MentorCard> = {}): MentorCard => ({ id, name: `Mentor ${id}`, headline: "h", expertiseTags: ["Polity"], languages: ["English"], sessionMinutes: 45, ratingAvg: null, ratingCount: 0, nextSlot: null, isSample: false, ...o });

beforeEach(() => {
  apiFetch.mockReset();
});

describe("MentorDirectory", () => {
  it("loads, builds option lists, filters with the exact query and loads more by cursor", async () => {
    apiFetch.mockImplementation(async (p: string) => {
      if (p === "/mentors") return { mentors: [card("1", { expertiseTags: ["Polity", "Ethics"], languages: ["Hindi"] })], nextCursor: "cur1" };
      if (p === "/mentors?cursor=cur1") return { mentors: [card("2")], nextCursor: null };
      return { mentors: [], nextCursor: null };
    });
    const user = userEvent;
    render(<MentorDirectory />);
    expect(await screen.findByText("Mentor 1")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Load more" }));
    expect(await screen.findByText("Mentor 2")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Load more" })).toBeNull();

    await user.selectOptions(screen.getByLabelText("Expertise"), "Ethics");
    await waitFor(() => expect(apiFetch).toHaveBeenLastCalledWith("/mentors?expertise=Ethics"));
    await user.selectOptions(screen.getByLabelText("Language"), "Hindi");
    await waitFor(() => expect(apiFetch).toHaveBeenLastCalledWith("/mentors?expertise=Ethics&language=Hindi"));
    await user.type(screen.getByLabelText("Search mentors"), "asha");
    await user.click(screen.getByRole("button", { name: "Search" }));
    await waitFor(() => expect(apiFetch).toHaveBeenLastCalledWith("/mentors?q=asha&expertise=Ethics&language=Hindi"));
    expect(await screen.findByText(/No mentors match/)).toBeInTheDocument();
  });

  it("shows an error with retry", async () => {
    apiFetch.mockRejectedValueOnce(new Error("x")).mockResolvedValueOnce({ mentors: [card("1")], nextCursor: null });
    const user = userEvent;
    render(<MentorDirectory />);
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Mentor 1")).toBeInTheDocument();
  });
});
