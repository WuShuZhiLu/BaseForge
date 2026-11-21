import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// 工具栏已从 TiptapEditor.tsx 抽成独立的 EditorFormatToolbar 组件，
// 契约改为扫这个文件。
const source = readFileSync(path.resolve(__dirname, "../editors/EditorFormatToolbar.tsx"), "utf8");
const editorSource = readFileSync(path.resolve(__dirname, "../TiptapEditor.tsx"), "utf8");

describe("rich-text mind map toolbar routing", () => {
  it("opens the native picker instead of inserting a Mermaid code block", () => {
    const toolbarStart = source.indexOf('<ToolbarButton onClick={insertMermaid}');
    const toolbarEnd = source.indexOf('<ToolbarButton onClick={insertMath}', toolbarStart);
    const toolbar = source.slice(toolbarStart, toolbarEnd);

    expect(toolbarStart).toBeGreaterThanOrEqual(0);
    expect(toolbarEnd).toBeGreaterThan(toolbarStart);
    expect(toolbar).toContain('baseforge:open-mindmap-insert');
    expect(toolbar).toContain('title={t(\'tiptap.insertMindMap\')}');
    expect(toolbar).not.toContain('onClick={insertMindMap}');
  });

  it("no longer keeps the dead mind map template helper in the editor body", () => {
    expect(editorSource).not.toContain("const insertMindMap = () =>");
  });
});
