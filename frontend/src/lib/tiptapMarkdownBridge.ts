/**
 * 官方 Tiptap Markdown 桥接层（EDITOR-UNIFICATION）
 * ---------------------------------------------------------------------------
 * 用 @tiptap/markdown 替换自研的 generateHTML+Turndown / @lezer+generateJSON
 * 转换链，作为未来唯一的 parse/serialize 引擎。
 *
 * 设计要点（对齐 EDITOR-UNIFICATION.md 第 2/3/4 节）：
 *   - 真相源是 Tiptap JSON；Markdown 只是交换格式。
 *   - jsonToMarkdown 走完整生产扩展集 + withMarkdownRules，保证红线节点
 *     （数学/视频/块嵌入/脚注）不静默消失。
 *   - markdownToJson 走官方 parse，完整扩展集能还原 GFM 表格、任务列表、
 *     inline <span style> → textStyle 等结构。
 *   - 降级行为符合第 4 节：颜色/字号/对齐/blockId 在 MD 中允许丢失，
 *     这些语义由 .bfnote 专有格式无损承接（见专有格式任务）。
 *
 * 本模块独立于 contentFormat.ts，不改动现有调用方；迁移是逐函数、可回滚的。
 * contentFormat.ts 导入本模块不会形成循环（本模块只依赖 contentFormat 的
 * getTiptapExtensions，contentFormat 不反向导入本模块）。
 */
import { Editor } from "@tiptap/core";
import { Markdown } from "@tiptap/markdown";
import { getTiptapExtensions } from "@/lib/contentFormat";
import { withMarkdownRules } from "@/lib/tiptapMarkdownRules";

let _cachedExtensions: any[] | null = null;
function getBridgeExtensions(): any[] {
  if (!_cachedExtensions) {
    _cachedExtensions = [...withMarkdownRules(getTiptapExtensions() as any[]), Markdown];
  }
  return _cachedExtensions;
}

/**
 * Tiptap JSON（对象或 JSON 字符串）→ Markdown。
 * 失败时返回空串（与旧 tiptapJsonToMarkdown 行为一致）。
 */
export function jsonToMarkdown(jsonOrString: unknown): string {
  try {
    const data =
      typeof jsonOrString === "string" ? JSON.parse(jsonOrString) : jsonOrString;
    if (!data || typeof data !== "object") return "";
    const editor = new Editor({
      extensions: getBridgeExtensions(),
      content: data,
      contentType: "json",
    });
    const out = editor.getMarkdown();
    editor.destroy();
    return out.trim();
  } catch (err) {
    console.warn("[markdownBridge] jsonToMarkdown failed:", err);
    return "";
  }
}

/**
 * Markdown → Tiptap JSON 对象。
 * 失败时返回一个空的 doc（与旧 markdownToTiptapJSON 行为一致）。
 */
export function markdownToJson(md: string): any {
  try {
    const editor = new Editor({
      extensions: getBridgeExtensions(),
      content: md || "<p></p>",
      contentType: "markdown",
    });
    const json = editor.getJSON();
    editor.destroy();
    return json;
  } catch (err) {
    console.warn("[markdownBridge] markdownToJson failed:", err);
    return { type: "doc", content: [{ type: "paragraph" }] };
  }
}

/**
 * Markdown → Tiptap JSON 字符串。
 */
export function markdownToJsonString(md: string): string {
  return JSON.stringify(markdownToJson(md));
}
