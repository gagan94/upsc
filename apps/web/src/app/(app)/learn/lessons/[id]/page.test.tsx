import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api";

const serverApi = vi.fn();
vi.mock("@/lib/server-api", () => ({ serverApi: (...a: unknown[]) => serverApi(...a) }));
const redirect = vi.fn((url: string) => {
  throw new Error(`NEXT_REDIRECT:${url}`);
});
const notFound = vi.fn(() => {
  throw new Error("NEXT_NOT_FOUND");
});
vi.mock("next/navigation", () => ({ redirect: (u: string) => redirect(u), notFound: () => notFound() }));
vi.mock("@/components/learn/LessonReader", () => ({
  LessonReader: (p: { lesson: { title: string }; focusSection?: number; focusBlock?: number }) => (
    <div>
      reader:{p.lesson.title}:{String(p.focusSection)}:{String(p.focusBlock)}
    </div>
  ),
}));

import LessonPage from "./page";

const props = (sp: object = {}) => ({ params: Promise.resolve({ id: "l1" }), searchParams: Promise.resolve(sp) });
beforeEach(() => {
  serverApi.mockReset();
  redirect.mockClear();
  notFound.mockClear();
});

describe("LessonPage", () => {
  it("loads the lesson and passes the section and block from the URL (digits only)", async () => {
    serverApi.mockResolvedValue({ lesson: { id: "l1", title: "T" } });
    render(await LessonPage(props({ section: "2", block: "x" })));
    expect(serverApi).toHaveBeenCalledWith("/learn/lessons/l1");
    expect(screen.getByText("reader:T:2:undefined")).toBeInTheDocument();
  });
  it("sends a signed-out user to login, and a missing lesson to not-found", async () => {
    serverApi.mockRejectedValueOnce(new ApiError(401, "unauthorized", "x"));
    await expect(LessonPage(props())).rejects.toThrow("NEXT_REDIRECT:/login");
    serverApi.mockRejectedValueOnce(new ApiError(404, "not_found", "x"));
    await expect(LessonPage(props())).rejects.toThrow("NEXT_NOT_FOUND");
  });
  it("says so when the lesson is not part of the plan", async () => {
    serverApi.mockRejectedValue(new ApiError(402, "entitlement_required", "x"));
    render(await LessonPage(props()));
    expect(screen.getByText("This lesson is not part of your plan")).toBeInTheDocument();
  });
  it("shows an error with retry when the load fails", async () => {
    serverApi.mockRejectedValue(new ApiError(500, "internal", "x"));
    render(await LessonPage(props()));
    expect(screen.getByRole("link", { name: "Try again" })).toHaveAttribute("href", "/learn/lessons/l1");
  });
});
