import { registerDraftBeforeClearHook, saveDraft, type NoteDraft } from "./draftStorage";

type IdleWindow = Window & {
  requestIdleCallback?: (callback: () => void, options?: { timeout?: number }) => number;
  cancelIdleCallback?: (handle: number) => void;
};

const pending = new Map<string, NoteDraft>();
let idleHandle: number | null = null;
let timeoutHandle: ReturnType<typeof setTimeout> | null = null;
let listenersInstalled = false;

function cancelScheduledFlush(): void {
  const idleWindow = typeof window === "undefined" ? null : window as IdleWindow;
  if (idleHandle !== null) {
    idleWindow?.cancelIdleCallback?.(idleHandle);
    idleHandle = null;
  }
  if (timeoutHandle !== null) {
    clearTimeout(timeoutHandle);
    timeoutHandle = null;
  }
}

function scheduleFlush(): void {
  if (idleHandle !== null || timeoutHandle !== null) return;

  const idleWindow = window as IdleWindow;
  if (typeof idleWindow.requestIdleCallback === "function") {
    idleHandle = idleWindow.requestIdleCallback(() => {
      idleHandle = null;
      flushScheduledDrafts();
    }, { timeout: 1_500 });
    return;
  }

  timeoutHandle = setTimeout(() => {
    timeoutHandle = null;
    flushScheduledDrafts();
  }, 300);
}

function installListeners(): void {
  if (listenersInstalled || typeof window === "undefined") return;
  listenersInstalled = true;

  window.addEventListener("pagehide", flushScheduledDrafts);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushScheduledDrafts();
  });
  window.addEventListener("baseforge:draft-cleared", (event) => {
    const noteId = (event as CustomEvent<{ noteId?: string }>).detail?.noteId;
    if (noteId) cancelScheduledDraft(noteId);
  });
}

/**
 * 把草稿落盘从输入热路径移到空闲时段。
 * 同一笔记只保留最新快照；页面隐藏或卸载时同步 flush，保证崩溃恢复窗口不变。
 */
export function scheduleDraftSave(draft: NoteDraft): void {
  if (!draft.noteId) return;
  pending.set(draft.noteId, draft);
  installListeners();
  scheduleFlush();
}

export function cancelScheduledDraft(noteId: string): void {
  pending.delete(noteId);
  if (pending.size === 0) cancelScheduledFlush();
}

export function flushScheduledDrafts(): void {
  cancelScheduledFlush();
  while (pending.size > 0) {
    const next = pending.entries().next();
    if (next.done) break;
    const [noteId, draft] = next.value;
    pending.delete(noteId);
    try {
      saveDraft(draft);
    } catch (error) {
      console.warn("[draftPersistence] flush failed:", error);
    }
  }
}

if (typeof window !== "undefined") {
  registerDraftBeforeClearHook(flushScheduledDrafts);
}
