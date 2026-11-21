/**
 * .bfnote 专有无损格式单测（EDITOR-UNIFICATION 验收判据 5）
 * 重点：content.json 必须是 Tiptap JSON 原文，不经 Markdown 往返，
 * 颜色/字号/分栏/blockId/视频等降级语义 100% 保留。
 */
import { describe, expect, it, vi } from "vitest";
import type { Note } from "@/types";
import {
  BFNOTE_FORMAT_VERSION,
  buildBfnoteBundle,
  serializeBfnote,
  parseBfnote,
} from "@/lib/bfnoteFormat";

function makeNote(content: string): Note {
  return {
    id: "note-1",
    userId: "u1",
    notebookId: "nb1",
    workspaceId: null,
    title: "测试笔记",
    content,
    contentText: "",
    contentFormat: "tiptap-json",
    isPinned: 0,
    isFavorite: 0,
    isLocked: 0,
    isArchived: 0,
    isTrashed: 0,
    isUnlisted: 0,
    trashedAt: null,
    version: 1,
    sortOrder: 0,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-02T00:00:00.000Z",
    tags: [{ id: "t1", userId: "u1", name: "标签A", color: "#fff", createdAt: "" }],
  } as Note;
}

/** 含富文本降级语义的 Tiptap JSON：高亮色、字号色、对齐、blockId、视频、分栏 */
const RICH_JSON = JSON.stringify({
  type: "doc",
  content: [
    {
      type: "heading",
      attrs: { level: 2, blockId: "blk_abc12345" },
      content: [
        {
          type: "text",
          text: "彩色标题",
          marks: [{ type: "textStyle", attrs: { fontSize: "24px", color: "#ef4444" } }],
        },
      ],
    },
    {
      type: "paragraph",
      attrs: { textAlign: "center" },
      content: [
        { type: "text", text: "高亮", marks: [{ type: "highlight", attrs: { color: "#ffd700" } }] },
      ],
    },
    {
      type: "video",
      attrs: { src: "https://example.com/embed", originalUrl: "https://example.com/watch", kind: "iframe" },
    },
    {
      type: "columns",
      content: [{ type: "column", content: [{ type: "paragraph", content: [{ type: "text", text: "分栏左" }] }] }],
    },
  ],
});

describe("bfnote 无损往返", () => {
  it("content.json 与原文逐字一致（不经 Markdown 往返）", async () => {
    const note = makeNote(RICH_JSON);
    const bundle = await buildBfnoteBundle(note);
    expect(bundle.content).toBe(RICH_JSON);
  });

  it("serialize → parse 后 content 与 manifest/meta 完整还原", async () => {
    const note = makeNote(RICH_JSON);
    const blob = await serializeBfnote(await buildBfnoteBundle(note));
    const parsed = await parseBfnote(blob);

    expect(parsed.manifest.format).toBe("baseforge-note");
    expect(parsed.manifest.version).toBe(BFNOTE_FORMAT_VERSION);
    expect(parsed.manifest.title).toBe("测试笔记");
    expect(parsed.meta.tags).toContain("标签A");
    // 富文本语义无损
    expect(parsed.content).toBe(RICH_JSON);
    for (const token of ["blk_abc12345", "#ef4444", "#ffd700", "textAlign", "video", "columns"]) {
      expect(parsed.content, `丢失语义: ${token}`).toContain(token);
    }
  });

  it("拒绝非 bfnote 与过高版本", async () => {
    const { default: JSZip } = await import("jszip");
    const badZip = new JSZip();
    badZip.file("manifest.json", JSON.stringify({ format: "other", version: 1 }));
    badZip.file("content.json", "{}");
    await expect(parseBfnote(await badZip.generateAsync({ type: "blob" }))).rejects.toThrow(/Unsupported/);

    const futureZip = new JSZip();
    futureZip.file("manifest.json", JSON.stringify({ format: "baseforge-note", version: 999 }));
    futureZip.file("content.json", "{}");
    await expect(parseBfnote(await futureZip.generateAsync({ type: "blob" }))).rejects.toThrow(/newer/);
  });

  it("content 大小校验不通过时报错（完整性粗校验）", async () => {
    const { default: JSZip } = await import("jszip");
    const z = new JSZip();
    z.file("manifest.json", JSON.stringify({ format: "baseforge-note", version: 1, contentBytes: 99999 }));
    z.file("content.json", "{}");
    await expect(parseBfnote(await z.generateAsync({ type: "blob" }))).rejects.toThrow(/size mismatch/);
  });

  it("导入链路：readBfnoteFile → convertToTiptapJson 保持 JSON 原文（不经 MD 往返）", async () => {
    const note = makeNote(RICH_JSON);
    const blob = await serializeBfnote(await buildBfnoteBundle(note));
    const file = new File([blob], "测试笔记.bfnote", { type: "application/zip" });
    const { readBfnoteFile } = await import("@/lib/importService");
    const { convertToTiptapJson } = await import("@/lib/importService.base");

    const info = await readBfnoteFile(file);
    expect(info.source).toBe("bfnote");
    expect(info.contentFormat).toBe("tiptap-json");
    // 关键：转换器对 bfnote 原样返回，绝不走 markdown→HTML→JSON
    expect(convertToTiptapJson(info)).toBe(RICH_JSON);
  });

  it("附件 URL 下载失败时保留原引用，不静默删除（第 4 节红线）", async () => {
    const contentWithAttachment = JSON.stringify({
      type: "doc",
      content: [{ type: "image", attrs: { src: "/api/attachments/missing-id" } }],
    });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 404 }));
    try {
      const bundle = await buildBfnoteBundle(makeNote(contentWithAttachment));
      expect(bundle.mediaFailed).toBe(1);
      expect(bundle.content).toContain("/api/attachments/missing-id");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
