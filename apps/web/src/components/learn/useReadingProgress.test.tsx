import { renderHook, waitFor } from "@testing-library/react";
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

  it("hands back what the server says the progress now is", async () => {
    apiFetch.mockResolvedValue({ progress: { status: "in_progress", pct: 50, lastSection: 0 } });
    const { result } = renderHook(() => useReadingProgress("l1", false));
    await waitFor(() => expect(result.current?.pct).toBe(50));
  });

  it("records nothing for a finished lesson", () => {
    renderHook(() => useReadingProgress("l1", true));
    expect(apiFetch).not.toHaveBeenCalled();
  });
});
