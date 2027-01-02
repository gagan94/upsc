import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { SubjectDetail } from "@/lib/types";
import { SubjectOutline } from "./SubjectOutline";

const data = (over: Partial<SubjectDetail["subject"]> = {}): SubjectDetail => ({
  subject: { id: "s", slug: "polity", title: "Polity", description: "d", gsPaper: "GS II", locked: false, ...over },
  modules: [
    { id: "m1", title: "Making", summary: "", lessons: [{ id: "a", title: "One", estMinutes: 5, status: "completed", pct: 100 }, { id: "b", title: "Two", estMinutes: 5, status: "completed", pct: 100 }] },
    { id: "m2", title: "Rights", summary: "", lessons: [{ id: "c", title: "Three", estMinutes: 5, status: "not_started", pct: 0 }, { id: "d", title: "Four", estMinutes: 5, status: "in_progress", pct: 33 }] },
  ],
});

describe("SubjectOutline", () => {
  it("offers the lesson in progress first", () => {
    render(<SubjectOutline data={data()} />);
    expect(screen.getByRole("link", { name: "Resume: Four" })).toHaveAttribute("href", "/learn/lessons/d");
  });

  it("offers the first unfinished lesson when none is in progress", () => {
    const x = data();
    x.modules[1].lessons[1].status = "not_started";
    render(<SubjectOutline data={x} />);
    expect(screen.getByRole("link", { name: "Start: Three" })).toHaveAttribute("href", "/learn/lessons/c");
  });

  it("shows progress for the subject and for each module, with a list to jump between modules", () => {
    render(<SubjectOutline data={data()} />);
    expect(screen.getByRole("progressbar", { name: "Polity progress" })).toHaveAttribute("aria-valuenow", "50");
    expect(screen.getByRole("progressbar", { name: "Making progress" })).toHaveAttribute("aria-valuenow", "100");
    const nav = screen.getByRole("navigation", { name: "All modules" });
    expect(within(nav).getByRole("link", { name: /Rights/ })).toHaveAttribute("href", "#module-m2");
    expect(within(nav).getByText("0 of 2 done")).toBeInTheDocument();
  });

  it("offers nothing to start and no lesson links when the subject is locked", () => {
    render(<SubjectOutline data={data({ locked: true })} />);
    expect(screen.queryByRole("link", { name: /^(Resume|Start):/ })).toBeNull();
    expect(screen.queryByRole("link", { name: "One" })).toBeNull();
  });
});
