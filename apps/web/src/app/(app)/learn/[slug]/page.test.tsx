import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api";

const serverApi = vi.fn();
vi.mock("@/lib/server-api", () => ({ serverApi: (...a: unknown[]) => serverApi(...a) }));
vi.mock("next/navigation", () => ({
  redirect: (u: string) => {
    throw new Error(`NEXT_REDIRECT:${u}`);
  },
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));

import SubjectPage from "./page";

const data = (locked = false) => ({
  subject: { id: "s", slug: "indian-polity", title: "Indian Polity", description: "How India is governed", gsPaper: "GS II", locked },
  modules: [{ id: "m1", title: "Constitution", summary: "Basics", lessons: [{ id: "l1", title: "Making of the Constitution", estMinutes: 8 }] }],
});
const props = { params: Promise.resolve({ slug: "indian-polity" }) };
beforeEach(() => serverApi.mockReset());

describe("SubjectPage", () => {
  it("lists modules and links each lesson to the reader", async () => {
    serverApi.mockResolvedValue(data());
    render(await SubjectPage(props));
    expect(serverApi).toHaveBeenCalledWith("/learn/subjects/indian-polity");
    expect(screen.getByRole("heading", { level: 1, name: "Indian Polity" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Making of the Constitution" })).toHaveAttribute("href", "/learn/lessons/l1");
    expect(screen.getByText("8 min")).toBeInTheDocument();
  });
  it("shows locked lessons without links", async () => {
    serverApi.mockResolvedValue(data(true));
    render(await SubjectPage(props));
    expect(screen.queryByRole("link", { name: /Making of the Constitution/ })).toBeNull();
    expect(screen.getByText("Locked")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /^Start:/ })).toBeNull();
  });
  it("not-found for an unknown subject, retry on a server error", async () => {
    serverApi.mockRejectedValueOnce(new ApiError(404, "not_found", "x"));
    await expect(SubjectPage(props)).rejects.toThrow("NEXT_NOT_FOUND");
    serverApi.mockRejectedValueOnce(new ApiError(500, "internal", "x"));
    render(await SubjectPage(props));
    expect(screen.getByRole("link", { name: "Try again" })).toHaveAttribute("href", "/learn/indian-polity");
  });
});
