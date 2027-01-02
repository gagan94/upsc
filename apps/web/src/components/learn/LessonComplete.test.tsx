import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const apiFetch = vi.fn();
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), apiFetch: (...a: unknown[]) => apiFetch(...a) }));

import { LessonComplete } from "./LessonComplete";

const choices = [{ label: "Paragraph 2", source: { type: "lesson" as const, id: "l1", blockId: "1" } }];
const props = { lessonId: "l1", moduleId: "m1", next: { id: "l2", title: "Preamble" }, done: false, choices };
const paths = () => apiFetch.mock.calls.map((c) => c[0]);

beforeEach(() => {
  apiFetch.mockReset();
  apiFetch.mockImplementation(async (path: string) => (path === "/revision/from-source" ? { source: { label: "l", text: "t" }, drafts: [] } : {}));
});

describe("LessonComplete", () => {
  it("marks the lesson complete and, with the toggle on, opens the revision suggestions", async () => {
    render(<LessonComplete {...props} />);
    expect(screen.getByRole("checkbox", { name: "Add to revision" })).toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "Mark complete" }));
    await waitFor(() => expect(paths()).toContain("/revision/from-source"));
    expect(paths()[0]).toBe("/learn/lessons/l1/complete");
    expect(screen.getByText("Lesson complete")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Next lesson: Preamble" })).toHaveAttribute("href", "/learn/lessons/l2");
    expect(screen.getByRole("link", { name: "Module recap" })).toHaveAttribute("href", "/learn/modules/m1");
  });

  it("with the toggle off it only marks the lesson complete", async () => {
    render(<LessonComplete {...props} />);
    fireEvent.click(screen.getByRole("checkbox", { name: "Add to revision" }));
    fireEvent.click(screen.getByRole("button", { name: "Mark complete" }));
    await screen.findByText("Lesson complete");
    expect(paths()).not.toContain("/revision/from-source");
  });

  it("shows how much of the module is done and offers practice", async () => {
    apiFetch.mockImplementation(async (path: string) => (path === "/learn/modules/m1/recap" ? { completed: 2, total: 4, subject: { syllabusNodeId: "node-1" } } : {}));
    render(<LessonComplete {...props} done choices={[]} />);
    expect(await screen.findByText("2 of 4 lessons in this module done")).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "Module progress" })).toHaveAttribute("aria-valuenow", "50");
    expect(screen.getByRole("link", { name: "Practise this subject" })).toHaveAttribute("href", "/prelims/new?subject=node-1");
  });

  it("says so and stays unfinished when saving fails", async () => {
    apiFetch.mockRejectedValue(new Error("offline"));
    render(<LessonComplete {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "Mark complete" }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Mark complete" })).toBeEnabled();
  });

  it("a finished lesson still offers Add to revision", () => {
    render(<LessonComplete {...props} done />);
    expect(screen.getByText("Lesson complete")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add to revision" })).toBeInTheDocument();
  });
});
