import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MAX_TAGS, TagInput } from "./TagInput";

describe("TagInput", () => {
  it("adds on Enter and on comma, trims, and ignores duplicates and blanks", () => {
    const onChange = vi.fn();
    render(<TagInput tags={["a"]} onChange={onChange} />);
    const input = screen.getByLabelText("Tags");
    fireEvent.change(input, { target: { value: " polity " } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onChange).toHaveBeenLastCalledWith(["a", "polity"]);
    fireEvent.change(input, { target: { value: "env," } });
    expect(onChange).toHaveBeenLastCalledWith(["a", "env"]);
    onChange.mockClear();
    fireEvent.change(input, { target: { value: "a" } });
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.change(input, { target: { value: "   " } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onChange).not.toHaveBeenCalled();
  });

  it("removes a tag", () => {
    const onChange = vi.fn();
    render(<TagInput tags={["a", "b"]} onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: "Remove tag a" }));
    expect(onChange).toHaveBeenCalledWith(["b"]);
  });

  it("refuses an 11th tag", () => {
    const tags = Array.from({ length: MAX_TAGS }, (_, i) => `t${i}`);
    render(<TagInput tags={tags} onChange={vi.fn()} />);
    expect(screen.getByLabelText("Tags")).toBeDisabled();
    expect(screen.getByText("10/10 tags")).toBeInTheDocument();
  });
});
