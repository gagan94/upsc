import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { RecapActions } from "./RecapActions";

describe("RecapActions", () => {
  const lessons = [
    { id: "a", status: "completed" as const },
    { id: "b", status: "not_started" as const },
  ];
  it("links to the next unfinished lesson, practice and notes for the subject", () => {
    render(<RecapActions lessons={lessons} syllabusNodeId="node-1" />);
    expect(screen.getByRole("link", { name: "Continue learning" })).toHaveAttribute("href", "/learn/lessons/b");
    expect(screen.getByRole("link", { name: "Practise this subject" })).toHaveAttribute("href", "/prelims/new?subject=node-1");
    expect(screen.getByRole("link", { name: "Review my notes" })).toHaveAttribute("href", "/notes?subject=node-1");
  });
  it("drops Continue learning once every lesson is done", () => {
    render(<RecapActions lessons={[lessons[0]]} syllabusNodeId="node-1" />);
    expect(screen.queryByRole("link", { name: "Continue learning" })).toBeNull();
  });
});
