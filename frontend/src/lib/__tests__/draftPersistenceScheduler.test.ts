import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/draftStorage", () => ({
  saveDraft: vi.fn(),
  registerDraftBeforeClearHook: vi.fn(),
}));

import { registerDraftBeforeClearHook, saveDraft, type NoteDraft } from "@/lib/draftStorage";
import {
  flushScheduledDrafts,
  scheduleDraftSave,
} from "../draftPersistenceScheduler";

const saveDraftMock = vi.mocked(saveDraft);

function draft(noteId: string, content: string): NoteDraft {
  return {
    noteId,
    editorMode: "tiptap",
    content,
    contentText: content,
    title: noteId,
    baseVersion: 1,
    savedAt: 1,
  };
}

describe("draft persistence scheduler", () => {
  beforeEach(() => {
    flushScheduledDrafts();
    saveDraftMock.mockClear();
    vi.useFakeTimers();
    vi.stubGlobal("requestIdleCallback", undefined);
  });

  afterEach(() => {
    flushScheduledDrafts();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("coalesces multiple snapshots for the same note and saves only the latest", () => {
    scheduleDraftSave(draft("note-a", "first"));
    scheduleDraftSave(draft("note-a", "second"));

    expect(saveDraftMock).not.toHaveBeenCalled();

    vi.advanceTimersByTime(300);

    expect(saveDraftMock).toHaveBeenCalledTimes(1);
    expect(saveDraftMock.mock.calls[0][0].content).toBe("second");
  });

  it("flushes all pending notes synchronously when the page is hidden", () => {
    scheduleDraftSave(draft("note-a", "a"));
    scheduleDraftSave(draft("note-b", "b"));

    flushScheduledDrafts();

    expect(saveDraftMock).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(1_000);
    expect(saveDraftMock).toHaveBeenCalledTimes(2);
  });

  it("drops a pending snapshot when the draft is explicitly discarded", () => {
    scheduleDraftSave(draft("note-a", "stale"));
    window.dispatchEvent(new CustomEvent("baseforge:draft-cleared", { detail: { noteId: "note-a" } }));

    vi.advanceTimersByTime(1_000);

    expect(saveDraftMock).not.toHaveBeenCalled();
  });

  it("flushes the latest snapshot before a normal clear reads storage", () => {
    const hook = vi.mocked(registerDraftBeforeClearHook).mock.calls.at(-1)?.[0];
    expect(typeof hook).toBe("function");

    scheduleDraftSave(draft("note-a", "newer-than-ack"));
    hook?.();

    expect(saveDraftMock).toHaveBeenCalledTimes(1);
    expect(saveDraftMock.mock.calls[0][0].content).toBe("newer-than-ack");
  });
});
