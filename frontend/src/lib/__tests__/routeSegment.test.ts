import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/meCache", () => ({ getCachedMe: () => null }));

import {
  kbNoteAppPath,
  kbOverviewAppPath,
  parseAppRoute,
  routeSegmentMatches,
  toKbSegment,
  toNoteSegment,
} from "../appRoute";

const KB_ID = "8c14e3f3-a7d5-4c9c-a498-1bfde97b1afd";
const NOTE_ID = "6896a890-06ec-4366-895e-373c31ceaadf";

describe("URL 短段：知识库 8 位、笔记 12 位", () => {
  it("UUID 取前缀；非 UUID 保持完整", () => {
    expect(toKbSegment(KB_ID)).toBe("8c14e3f3");
    expect(toNoteSegment(NOTE_ID)).toBe("6896a89006ec");
    expect(toKbSegment("onboarding-v1-abc")).toBe("onboarding-v1-abc");
    expect(toNoteSegment("onboarding-v1-abc")).toBe("onboarding-v1-abc");
  });

  it("routeSegmentMatches：完整相等或前缀匹配，空段不匹配", () => {
    expect(routeSegmentMatches(KB_ID, KB_ID)).toBe(true);
    expect(routeSegmentMatches(KB_ID, "8c14e3f3")).toBe(true);
    expect(routeSegmentMatches(KB_ID, "8c14e3f4")).toBe(false);
    expect(routeSegmentMatches(KB_ID, "")).toBe(false);
    expect(routeSegmentMatches(KB_ID, null)).toBe(false);
  });

  it("写侧路径使用短段（团队空间保持原 id）", () => {
    expect(kbNoteAppPath("ws-1", KB_ID, NOTE_ID)).toBe(`/kb/ws-1/8c14e3f3/notes/6896a89006ec`);
    expect(kbOverviewAppPath("ws-1", KB_ID)).toBe(`/kb/ws-1/8c14e3f3`);
  });

  it("读侧解析短段路径", () => {
    const route = parseAppRoute(`/kb/admin/8c14e3f3/notes/6896a89006ec`);
    expect(route.kind).toBe("note");
    if (route.kind === "note") {
      expect(route.space).toBe("admin");
      expect(route.kbId).toBe("8c14e3f3");
      expect(route.noteId).toBe("6896a89006ec");
    }
  });
});
