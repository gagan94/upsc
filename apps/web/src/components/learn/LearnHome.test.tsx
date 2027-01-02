import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { LearnProgress, SubjectSummary } from "@/lib/types";
import { LearnHome } from "./LearnHome";

const subject = (id: string, title: string): SubjectSummary => ({ id, slug: id, title, gsPaper: "GS I", syllabusNodeId: `n-${id}`, moduleCount: 1, lessonCount: 2 });
const subjects = [subject("a", "Polity"), subject("b", "History"), subject("c", "Geography")];
const progress: LearnProgress = {
  continue: { lessonId: "l3", title: "Preamble", subject: "Polity", module: "Making", pct: 40, section: 1 },
  subjects: [
    { subjectId: "a", completed: 1, started: 2, total: 2 },
    { subjectId: "b", completed: 2, started: 2, total: 2 },
    { subjectId: "c", completed: 0, started: 0, total: 2 },
  ],
};
const titles = () => screen.getAllByRole("article").map((a) => a.querySelector("h2")!.textContent);

describe("LearnHome", () => {
  it("offers to continue where the student stopped and shows each subject's progress", () => {
    render(<LearnHome subjects={subjects} progress={progress} />);
    expect(screen.getByRole("link", { name: "Resume reading" })).toHaveAttribute("href", "/learn/lessons/l3?section=1");
    expect(screen.getByText("1 of 2 lessons done")).toBeInTheDocument();
  });

  it("asks to finish a lesson that is fully read but not marked complete", () => {
    render(<LearnHome subjects={subjects} progress={{ ...progress, continue: { ...progress.continue!, pct: 100 } }} />);
    expect(screen.getByRole("link", { name: "Finish lesson" })).toHaveAttribute("href", "/learn/lessons/l3?section=1");
  });

  it("filters subjects by how far the student is", () => {
    render(<LearnHome subjects={subjects} progress={progress} />);
    fireEvent.click(screen.getByRole("radio", { name: "In progress" }));
    expect(titles()).toEqual(["Polity"]);
    fireEvent.click(screen.getByRole("radio", { name: "Completed" }));
    expect(titles()).toEqual(["History"]);
    fireEvent.click(screen.getByRole("radio", { name: "Not started" }));
    expect(titles()).toEqual(["Geography"]);
  });

  it("searches subjects by name and narrows them by GS paper", () => {
    const list = [{ ...subjects[0], gsPaper: "GS II" }, subjects[1], subjects[2]];
    render(<LearnHome subjects={list} progress={progress} />);
    fireEvent.change(screen.getByLabelText("Search subjects"), { target: { value: " hist " } });
    expect(titles()).toEqual(["History"]);
    fireEvent.change(screen.getByLabelText("Search subjects"), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("GS paper"), { target: { value: "GS II" } });
    expect(titles()).toEqual(["Polity"]);
  });

  it("without progress it still lists every subject, with no filters or continue card", () => {
    render(<LearnHome subjects={subjects} progress={null} />);
    expect(titles()).toHaveLength(3);
    expect(screen.queryByRole("radiogroup")).toBeNull();
    expect(screen.queryByRole("link", { name: "Resume reading" })).toBeNull();
  });
});
