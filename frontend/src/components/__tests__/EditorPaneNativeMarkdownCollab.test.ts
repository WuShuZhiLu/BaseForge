import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const editorPaneSource = readFileSync(
  path.resolve(__dirname, "../EditorPane.tsx"),
  "utf8",
);
const useYDocSource = readFileSync(
  path.resolve(__dirname, "../../hooks/useYDoc.ts"),
  "utf8",
);

describe("EditorPane native Markdown collaboration", () => {
  // EDITOR-UNIFICATION: 编辑器统一后 markdown 笔记改用单一 Tiptap（REST PUT）。
  // 协作推迟到独立任务（文档 6.2），前端不再建立 Yjs 房间；仍保留 useYDoc 结构
  // 以便后续重新接入。此断言确保「读时 parse + 首次编辑升级」不被旧的双轨回退。
  it("routes all note bodies through a single Tiptap editor (no CodeMirror/Y.Text branch)", () => {
    expect(useYDocSource).toContain(
      "doc: initialSynced ? doc : null",
    );
    expect(useYDocSource).toContain('{ ...prev, doc, status: "synced", synced: true }');

    // 不再有 markdown 专用的 MarkdownEditor 路由分支
    const mdBranch = editorPaneSource.indexOf('activeNote.contentFormat === "markdown" ? (\n            <MarkdownEditor');
    expect(mdBranch).toBe(-1);
    const modeMdBranch = editorPaneSource.indexOf('editorMode === "md" ? (\n            <MarkdownEditor');
    expect(modeMdBranch).toBe(-1);
    // 协作开关关闭，但 useYDoc 调用结构保留
    expect(editorPaneSource).toContain("const collabReady = false;");
    expect(editorPaneSource).toContain("enabled: collabReady,");
  });
  it("renders clipped HTML in preview on the first frame and while switching notes", () => {
    expect(editorPaneSource).toContain('() => !!activeNote && detectFormat(activeNote.content) === "html"');
    expect(editorPaneSource).toContain("const isPendingHtmlNoteSwitch =");
    expect(editorPaneSource).toContain("const shouldRenderHtmlPreview = htmlPreviewMode || isPendingHtmlNoteSwitch;");
    const previewCondition = editorPaneSource.indexOf(") : shouldRenderHtmlPreview ? (");
    const previewComponent = editorPaneSource.indexOf("<HtmlPreviewPane", previewCondition);
    const fallbackTiptap = editorPaneSource.indexOf("<TiptapEditor", previewCondition);
    expect(previewCondition).toBeGreaterThan(-1);
    expect(previewComponent).toBeGreaterThan(previewCondition);
    expect(fallbackTiptap).toBeGreaterThan(previewComponent);
  });

});
