import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const apiFetch = vi.fn();
vi.mock("@/lib/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/api")>()),
  apiFetch: (...a: unknown[]) => apiFetch(...a),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/home",
}));
vi.mock("./study/SessionBar", () => ({ SessionBar: () => null }));
vi.mock("./UserMenu", () => ({ UserMenu: () => null }));

import { TopBar } from "./TopBar";

const user = { id: "u" } as never;
const renderBar = () =>
  render(
    <TopBar
      user={user}
      navOpen={false}
      onToggleNav={() => {}}
      onAskAi={() => {}}
    />,
  );

beforeEach(() => {
  apiFetch.mockReset();
  apiFetch.mockResolvedValue({ recent: [] });
});

describe("TopBar search", () => {
  it.each([
    ["Meta+K", { key: "k", metaKey: true }],
    ["Ctrl+K", { key: "k", ctrlKey: true }],
    ["/", { key: "/" }],
  ])("%s opens the palette and Escape returns focus", (_n, ev) => {
    renderBar();
    fireEvent.keyDown(document, ev);
    expect(screen.getByRole("dialog", { name: "Search" })).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole("combobox"), { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Search" })).toBeNull();
    expect(screen.getByRole("button", { name: "Search" })).toHaveFocus();
  });

  it("/ is ignored while typing in an input", () => {
    renderBar();
    const input = document.createElement("input");
    document.body.appendChild(input);
    input.focus();
    fireEvent.keyDown(input, { key: "/" });
    expect(screen.queryByRole("dialog", { name: "Search" })).toBeNull();
    input.remove();
  });

  it("clicking the search box opens the palette", () => {
    renderBar();
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    expect(screen.getByRole("dialog", { name: "Search" })).toBeInTheDocument();
  });
});
