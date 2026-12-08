import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const apiFetch = vi.fn();
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), apiFetch: (...a: unknown[]) => apiFetch(...a) }));

import { ApiError } from "@/lib/api";
import type { NoteDetail } from "@/lib/types";
import { AUTOSAVE_DELAY_MS, draftKey, useNoteAutosave } from "./useNoteAutosave";

const doc = (t: string) => ({ type: "doc" as const, content: [{ type: "paragraph", content: [{ type: "text", text: t }] }] });
const saved = (version: number) => ({ note: { id: "n1", version } });

beforeEach(() => {
  vi.useFakeTimers();
  apiFetch.mockReset();
  window.localStorage.clear();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("useNoteAutosave", () => {
  it("sends nothing when nothing changed", async () => {
    const { result } = renderHook(() => useNoteAutosave("n1", 1));
    await act(async () => {
      vi.advanceTimersByTime(AUTOSAVE_DELAY_MS * 2);
    });
    expect(apiFetch).not.toHaveBeenCalled();
    expect(result.current.status).toBe("saved");
    expect(await result.current.flush()).toBe(true);
  });

  it("debounces: several edits cause exactly one PATCH carrying the version and the latest values", async () => {
    apiFetch.mockResolvedValue(saved(2));
    const { result } = renderHook(() => useNoteAutosave("n1", 1));
    act(() => result.current.update({ title: "A" }));
    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    act(() => result.current.update({ doc: doc("x"), title: "AB" }));
    expect(result.current.status).toBe("dirty");
    expect(apiFetch).not.toHaveBeenCalled();
    await act(async () => {
      vi.advanceTimersByTime(AUTOSAVE_DELAY_MS);
    });
    expect(apiFetch).toHaveBeenCalledTimes(1);
    expect(apiFetch.mock.calls[0][0]).toBe("/notes/n1");
    expect(JSON.parse(apiFetch.mock.calls[0][1].body)).toEqual({ version: 1, title: "AB", doc: doc("x") });
    expect(result.current.status).toBe("saved");
  });

  it("uses the version from the previous response for the next save", async () => {
    apiFetch.mockResolvedValueOnce(saved(2)).mockResolvedValueOnce(saved(3));
    const { result } = renderHook(() => useNoteAutosave("n1", 1));
    act(() => result.current.update({ title: "A" }));
    await act(async () => {
      await result.current.flush();
    });
    act(() => result.current.update({ title: "B" }));
    await act(async () => {
      await result.current.flush();
    });
    expect(JSON.parse(apiFetch.mock.calls[1][1].body)).toEqual({ version: 2, title: "B" });
  });

  it("keeps changes made during a save and sends them afterwards", async () => {
    let release!: () => void;
    apiFetch.mockImplementationOnce(() => new Promise((r) => (release = () => r(saved(2))))).mockResolvedValueOnce(saved(3));
    const { result } = renderHook(() => useNoteAutosave("n1", 1));
    act(() => result.current.update({ title: "A" }));
    let first!: Promise<boolean>;
    act(() => {
      first = result.current.flush();
    });
    act(() => result.current.update({ title: "B" }));
    await act(async () => {
      release();
      await first;
    });
    expect(apiFetch).toHaveBeenCalledTimes(2);
    expect(JSON.parse(apiFetch.mock.calls[1][1].body)).toEqual({ version: 2, title: "B" });
    expect(result.current.status).toBe("saved");
  });

  it("on a failed save keeps the changes, stores a draft, and a retry sends them", async () => {
    apiFetch.mockRejectedValueOnce(new ApiError(0, "network_error", "x")).mockResolvedValueOnce(saved(2));
    const { result } = renderHook(() => useNoteAutosave("n1", 1));
    act(() => result.current.update({ doc: doc("keep me") }));
    await act(async () => {
      expect(await result.current.flush()).toBe(false);
    });
    expect(result.current.status).toBe("error");
    expect(result.current.unsynced).toBe(true);
    expect(JSON.parse(window.localStorage.getItem(draftKey("n1")) as string)).toEqual({ doc: doc("keep me") });
    await act(async () => {
      expect(await result.current.flush()).toBe(true);
    });
    expect(JSON.parse(apiFetch.mock.calls[1][1].body)).toEqual({ version: 1, doc: doc("keep me") });
    expect(result.current.status).toBe("saved");
    expect(window.localStorage.getItem(draftKey("n1"))).toBeNull();
  });

  it("on version_conflict exposes the current note, stops saving, and adopt resumes from its version", async () => {
    const current = { id: "n1", version: 5, title: "Theirs" } as NoteDetail;
    apiFetch.mockRejectedValueOnce(new ApiError(409, "version_conflict", "x", { current })).mockResolvedValueOnce(saved(6));
    const { result } = renderHook(() => useNoteAutosave("n1", 1));
    act(() => result.current.update({ title: "Mine" }));
    await act(async () => {
      expect(await result.current.flush()).toBe(false);
    });
    expect(result.current.status).toBe("conflict");
    expect(result.current.conflict).toEqual(current);
    act(() => result.current.update({ title: "Mine 2" }));
    await act(async () => {
      vi.advanceTimersByTime(AUTOSAVE_DELAY_MS * 2);
    });
    expect(apiFetch).toHaveBeenCalledTimes(1);
    act(() => result.current.adopt(current));
    expect(result.current.status).toBe("saved");
    expect(result.current.conflict).toBeNull();
    act(() => result.current.update({ title: "After" }));
    await act(async () => {
      await result.current.flush();
    });
    expect(JSON.parse(apiFetch.mock.calls[1][1].body)).toEqual({ version: 5, title: "After" });
  });
});
