import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "../planner/user-shim";
import { beforeEach, describe, expect, it, vi } from "vitest";

const apiFetch = vi.fn();
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), apiFetch: (...a: unknown[]) => apiFetch(...a) }));

import { ApiError } from "@/lib/api";
import { TopicPicker } from "./TopicPicker";

const topics = [
  { id: "t1", title: "Preamble", unit: { id: "u1", title: "Constitution" }, subject: { id: "s1", title: "Indian Polity" } },
  { id: "t2", title: "Monsoon", unit: { id: "u2", title: "Climate" }, subject: { id: "s2", title: "Geography" } },
];

beforeEach(() => {
  apiFetch.mockReset();
});

describe("TopicPicker", () => {
  it("shows None, and the note's topic as the fallback when the section has none", () => {
    const { rerender } = render(<TopicPicker value={null} onChange={vi.fn()} />);
    expect(screen.getByText("None")).toBeInTheDocument();
    rerender(<TopicPicker value={null} onChange={vi.fn()} inheritedFrom={{ id: "t1", title: "Preamble", subject: { id: "s1", title: "Indian Polity" } }} />);
    expect(screen.getByText("Uses the note's topic: Indian Polity › Preamble")).toBeInTheDocument();
  });

  it("loads topics when opened and picks one with its subject", async () => {
    apiFetch.mockResolvedValue({ topics });
    const onChange = vi.fn();
    render(<TopicPicker value={null} onChange={onChange} />);
    await userEvent.click(screen.getByRole("button", { name: "Choose topic" }));
    expect(await screen.findByText("Preamble")).toBeInTheDocument();
    expect(screen.getByText("Indian Polity › Constitution")).toBeInTheDocument();
    expect(apiFetch).toHaveBeenCalledWith("/notes/topics");
    await userEvent.click(screen.getByText("Monsoon"));
    expect(onChange).toHaveBeenCalledWith({ id: "t2", title: "Monsoon", subject: { id: "s2", title: "Geography" } });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("searches as the user types and says when nothing matches", async () => {
    apiFetch.mockResolvedValueOnce({ topics }).mockResolvedValueOnce({ topics: [] });
    render(<TopicPicker value={null} onChange={vi.fn()} />);
    await userEvent.click(screen.getByRole("button", { name: "Choose topic" }));
    await screen.findByText("Preamble");
    fireEvent.change(screen.getByLabelText("Search topics"), { target: { value: "zzz" } });
    await waitFor(() => expect(apiFetch).toHaveBeenLastCalledWith("/notes/topics?q=zzz"));
    expect(await screen.findByText("No topics match.")).toBeInTheDocument();
  });

  it("changes and clears a chosen topic", async () => {
    const onChange = vi.fn();
    render(<TopicPicker value={{ id: "t1", title: "Preamble", subject: { id: "s1", title: "Indian Polity" } }} onChange={onChange} />);
    expect(screen.getByText("Indian Polity › Preamble")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Clear topic" }));
    expect(onChange).toHaveBeenCalledWith(null);
    expect(screen.getByRole("button", { name: "Change topic" })).toBeInTheDocument();
  });

  it("shows an error when topics cannot be loaded", async () => {
    apiFetch.mockRejectedValue(new ApiError(0, "network_error", "x"));
    render(<TopicPicker value={null} onChange={vi.fn()} />);
    await userEvent.click(screen.getByRole("button", { name: "Choose topic" }));
    expect(await screen.findByText(/load topics/)).toBeInTheDocument();
  });
});
