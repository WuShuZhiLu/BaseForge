import { beforeEach, describe, expect, it } from "vitest";
import { clearAllDrafts, saveDraft } from "../draftStorage";
import { flushScheduledDrafts, scheduleDraftSave } from "../draftPersistenceScheduler";

function makeLargeTiptapContent(paragraphs: number): string {
  return JSON.stringify({
    type: "doc",
    content: Array.from({ length: paragraphs }, (_, index) => ({
      type: "paragraph",
      attrs: { blockId: `blk_${String(index).padStart(6, "0")}` },
      content: [{
        type: "text",
        text: `第 ${index} 段，用于测量草稿写入成本。The quick brown fox jumps over the lazy dog.`,
      }],
    })),
  });
}

describe("draft storage write cost", () => {
  beforeEach(() => {
    localStorage.clear();
    clearAllDrafts();
  });

  it("records the synchronous cost of saving a large draft", () => {
    const content = makeLargeTiptapContent(5_000);
    const samples: number[] = [];

    for (let index = 0; index < 5; index += 1) {
      const startedAt = performance.now();
      saveDraft({
        noteId: "perf-note",
        editorMode: "tiptap",
        content,
        contentText: "草稿成本测量",
        title: "性能基线",
        baseVersion: 1,
        savedAt: Date.now(),
      });
      samples.push(performance.now() - startedAt);
    }

    const average = samples.reduce((total, value) => total + value, 0) / samples.length;
    console.log(
      `[draftStorage] content=${(content.length / 1024 / 1024).toFixed(2)}MiB `
      + `samples=${samples.map((value) => value.toFixed(1)).join("/")}ms `
      + `average=${average.toFixed(1)}ms`,
    );

    expect(samples.every((value) => Number.isFinite(value) && value >= 0)).toBe(true);
  });

  it("keeps the input-path scheduling cost far below the write cost", () => {
    const content = makeLargeTiptapContent(5_000);
    const iterations = 100;

    flushScheduledDrafts();
    const startedAt = performance.now();
    for (let index = 0; index < iterations; index += 1) {
      scheduleDraftSave({
        noteId: "perf-note",
        editorMode: "tiptap",
        content,
        contentText: "草稿成本测量",
        title: "性能基线",
        baseVersion: 1,
        savedAt: Date.now(),
      });
    }
    const scheduleAverage = (performance.now() - startedAt) / iterations;

    const flushStartedAt = performance.now();
    flushScheduledDrafts();
    const flushCost = performance.now() - flushStartedAt;

    console.log(
      `[draftStorage] schedule=${scheduleAverage.toFixed(3)}ms/次 `
      + `flush=${flushCost.toFixed(1)}ms（已移出输入路径）`,
    );

    expect(scheduleAverage).toBeLessThan(1);
  });
});
