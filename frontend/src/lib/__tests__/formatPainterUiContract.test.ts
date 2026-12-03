import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const source = readFileSync(resolve(__dirname, "../../components/TiptapEditor.tsx"), "utf8");
// 桌面/移动工具栏已抽成独立组件；格式刷按钮同时出现在工具栏与选区气泡里，
// 因此这个契约要跨两个文件统计。
const toolbarSource = readFileSync(resolve(__dirname, "../../components/editors/EditorFormatToolbar.tsx"), "utf8");
const uiSource = `${source}\n${toolbarSource}`;

describe("format painter UI contract", () => {
  it("integrates one-shot capture and target selection into the rich-text editor", () => {
    expect(source).toContain("captureTextFormat");
    expect(source).toContain("applyCapturedTextFormat");
    expect(source).toContain("formatPainterArmed");
    expect(source).toContain('editor.on("selectionUpdate"');
    expect(source).toContain('event.key === "Escape"');
  });

  it("exposes the action in the full toolbar and text-selection bubble", () => {
    expect(uiSource.match(/<Paintbrush size=/g)?.length).toBeGreaterThanOrEqual(2);
    expect(uiSource).toContain("toggleFormatPainter");
    expect(uiSource).toContain("data-format-painter-active");
  });
});
