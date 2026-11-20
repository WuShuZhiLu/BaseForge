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

describe("EditorPane native collaboration", () => {
  // EDITOR-UNIFICATION + 协作：正文只有一个 Tiptap；协作按正文格式分流——
  // tiptap-json 走 Y.XmlFragment（客户端播种），markdown 旧 Y.Text 房间不再连接。
  it("routes all note bodies through a single Tiptap editor and only collaborates tiptap-json notes", () => {
    expect(useYDocSource).toContain(
      "doc: initialSynced ? doc : null",
    );
    expect(useYDocSource).toContain('{ ...prev, doc, status: "synced", synced: true }');

    // 不再有 markdown 专用的 MarkdownEditor 路由分支
    const mdBranch = editorPaneSource.indexOf('activeNote.contentFormat === "markdown" ? (\n            <MarkdownEditor');
    expect(mdBranch).toBe(-1);
    const modeMdBranch = editorPaneSource.indexOf('editorMode === "md" ? (\n            <MarkdownEditor');
    expect(modeMdBranch).toBe(-1);
    // 协作只对 tiptap-json 笔记开启，且要求可写 / 未锁定 / 非密文
    expect(editorPaneSource).toContain('activeNote.contentFormat === "tiptap-json"');
    expect(editorPaneSource).toContain("&& !containsEncryptedBlockMarker(activeNote.content)");
    expect(editorPaneSource).toContain("enabled: collabReady,");
    // 编辑器按 synced 的 yDoc 重建并接收协作 props
    expect(editorPaneSource).toContain("yDoc={collabYDoc}");
    expect(editorPaneSource).toContain("awareness={collabProvider?.awareness ?? null}");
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
