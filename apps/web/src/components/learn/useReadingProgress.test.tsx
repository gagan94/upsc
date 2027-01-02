import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const apiFetch = vi.fn();
vi.mock("@/lib/api", () => ({ apiFetch: (...a: unknown[]) => apiFetch(...a) }));

import { useReadingProgress } from "./useReadingProgress";

beforeEach(() => {
  apiFetch.mockReset();
  apiFetch.mockResolvedValue({});
});

describe("useReadingProgress", () => {
  it("records the first section on opening", () => {
    renderHook(() => useReadingProgress("l1", false));
    expect(apiFetch).toHaveBeenCalledWith("/learn/lessons/l1/progress", { method: "PUT", body: '{"section":0}' });
  });

  it("records nothing for a finished lesson", () => {
    renderHook(() => useReadingProgress("l1", true));
    expect(apiFetch).not.toHaveBeenCalled();
  });
});
