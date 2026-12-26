import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const apiFetch = vi.fn();
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), apiFetch: (...a: unknown[]) => apiFetch(...a) }));

import { ApiError } from "@/lib/api";
import type { NoteDetail } from "@/lib/types";
import { AUTOSAVE_DELAY_MS, draftKey, useNoteAutosave, useSectionAutosave } from "./useNoteAutosave";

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
    act(() => result.current.update({ tags: ["x"], title: "AB" }));
    expect(result.current.status).toBe("dirty");
    expect(apiFetch).not.toHaveBeenCalled();
    await act(async () => {
      vi.advanceTimersByTime(AUTOSAVE_DELAY_MS);
    });
    expect(apiFetch).toHaveBeenCalledTimes(1);
    expect(apiFetch.mock.calls[0][0]).toBe("/notes/n1");
    expect(JSON.parse(apiFetch.mock.calls[0][1].body)).toEqual({ version: 1, title: "AB", tags: ["x"] });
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
    act(() => result.current.update({ tags: ["keep me"] }));
    await act(async () => {
      expect(await result.current.flush()).toBe(false);
    });
    expect(result.current.status).toBe("error");
    expect(result.current.unsynced).toBe(true);
    expect(JSON.parse(window.localStorage.getItem(draftKey("n1")) as string)).toEqual({ tags: ["keep me"] });
    await act(async () => {
      expect(await result.current.flush()).toBe(true);
    });
    expect(JSON.parse(apiFetch.mock.calls[1][1].body)).toEqual({ version: 1, tags: ["keep me"] });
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

describe("useSectionAutosave", () => {
  const savedSection = (version: number) => ({ section: { id: "s1", version } });

  it("saves to the section's own route with the section's version and text", async () => {
    apiFetch.mockResolvedValue(savedSection(4));
    const { result } = renderHook(() => useSectionAutosave("n1", "s1", 3));
    act(() => result.current.update({ doc: doc("hello") }));
    await act(async () => {
      expect(await result.current.flush()).toBe(true);
    });
    expect(apiFetch.mock.calls[0][0]).toBe("/notes/n1/sections/s1");
    expect(JSON.parse(apiFetch.mock.calls[0][1].body)).toEqual({ version: 3, doc: doc("hello") });
    act(() => result.current.update({ title: "Next" }));
    await act(async () => {
      await result.current.flush();
    });
    expect(JSON.parse(apiFetch.mock.calls[1][1].body)).toEqual({ version: 4, title: "Next" });
  });

  it("two sections save independently, each with its own version and draft", async () => {
    apiFetch.mockResolvedValue({ section: { version: 2 } });
    const a = renderHook(() => useSectionAutosave("n1", "sa", 1));
    const b = renderHook(() => useSectionAutosave("n1", "sb", 7));
    act(() => a.result.current.update({ title: "A" }));
    act(() => b.result.current.update({ title: "B" }));
    await act(async () => {
      await Promise.all([a.result.current.flush(), b.result.current.flush()]);
    });
    const sent = apiFetch.mock.calls.map((c) => [c[0], JSON.parse(c[1].body)]);
    expect(sent).toContainEqual(["/notes/n1/sections/sa", { version: 1, title: "A" }]);
    expect(sent).toContainEqual(["/notes/n1/sections/sb", { version: 7, title: "B" }]);
  });

  it("a stale section stops saving and exposes the server's current section", async () => {
    const current = { id: "s1", version: 9, title: "Theirs" };
    apiFetch.mockRejectedValueOnce(new ApiError(409, "version_conflict", "x", { current }));
    const { result } = renderHook(() => useSectionAutosave("n1", "s1", 1));
    act(() => result.current.update({ title: "Mine" }));
    await act(async () => {
      expect(await result.current.flush()).toBe(false);
    });
    expect(result.current.status).toBe("conflict");
    expect(result.current.conflict).toEqual(current);
  });
});
