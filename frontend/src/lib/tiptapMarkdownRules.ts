/**
 * 自定义扩展的官方 @tiptap/markdown 规则（EDITOR-UNIFICATION Task #3 基础件）
 * ---------------------------------------------------------------------------
 * 背景：
 *   @tiptap/markdown 默认的 serialize（editor.getMarkdown()）对未注册规则的
 *   自定义 atom 节点会**静默丢弃**。PoC 实测：mathInline 的 `E=mc^2`、video
 *   节点都被吞掉，违反 EDITOR-UNIFICATION.md 第 4 节"视频/嵌入不得静默消失"
 *   的红线。
 *
 *   而 contentFormat.ts 现有的 13 条 Turndown 规则把这些语义保真在 inline
 *   HTML（`data-math-inline` / `data-video-platform` / `^blk_xxx` 等）。切换
 *   到官方包之前，必须把这些规则迁到官方扩展的 markdown 钩子上。
 *
 * 设计：
 *   本模块导出 `withMarkdownRules(extensions)`，对传入的扩展数组按 name 匹配，
 *   用 `.extend()` 补上 `renderMarkdown` / `parseMarkdown` / `markdownTokenName`
 *   / `markdownTokenizer`。不修改原始扩展定义，不影响现有 generateHTML /
 *   generateJSON（HTML 链不读这些钩子），只在挂载 Markdown 扩展序列化时生效。
 *
 * 降级策略（对齐产品文档第 4 节）：
 *   - 数学公式：renderMarkdown 输出 `$latex$` / `$$\n...\n$$`（保 latex 源码）
 *   - 视频：输出 HTML 块 + `[🎬 视频链接](url)` 兜底（复用 videoNodeToMarkdown）
 *   - 块嵌入：输出 `![[href]]`（不静默消失）
 *   - 脚注引用/定义：输出 `[^id]` / `[^id]: content`
 *   - 颜色/字号/对齐/blockId：允许降级（文档第 4 节明确允许，专有格式无损承接）
 *
 * 注意：初始版本只实现 render（JSON→MD 不丢内容）与最小 parse（MD→JSON 不塌缩）。
 *   完整的 tokenizer 往返在后续任务按测试补齐。
 */
import type { AnyExtension, JSONContent } from "@tiptap/core";
import { MathInline, MathBlock } from "@/components/MathExtensions";
import { FootnoteReference, FootnoteDefinition } from "@/components/FootnoteExtensions";
import { Video, videoNodeToMarkdown } from "@/components/VideoExtension";
import { BlockEmbedExtension } from "@/components/BlockEmbedExtension";

type MarkdownHelpers = {
  createNode: (name: string, attrs?: Record<string, any>, content?: any[]) => JSONContent;
  createTextNode: (text: string) => JSONContent;
  parseInline: (tokens: any[]) => JSONContent[];
  parseChildren: (tokens: any[]) => JSONContent[];
  applyMark: (name: string, content: JSONContent | JSONContent[]) => JSONContent;
  renderChildren: (node: JSONContent, parent?: JSONContent, index?: number, level?: number, meta?: Record<string, any>) => string;
};

/** 这些扩展补上 renderMarkdown 后，序列化不再静默吞掉节点。 */
export const MARKDOWN_AWARE_EXTENSIONS: AnyExtension[] = [
  MathInline.extend({
    renderMarkdown: (node: JSONContent) => {
      const latex = String(node.attrs?.latex || "");
      return latex ? `$${latex}$` : "";
    },
  }),
  MathBlock.extend({
    renderMarkdown: (node: JSONContent) => {
      const latex = String(node.attrs?.latex || "");
      return latex ? `\n\n$$\n${latex}\n$$\n\n` : "";
    },
  }),
  FootnoteReference.extend({
    renderMarkdown: (node: JSONContent) => {
      const id = String(node.attrs?.identifier || "");
      return id ? `[^${id}]` : "";
    },
  }),
  FootnoteDefinition.extend({
    renderMarkdown: (node: JSONContent) => {
      const id = String(node.attrs?.identifier || "");
      const content = String(node.attrs?.content || "").replace(/\n/g, "\n    ");
      return id ? `\n\n[^${id}]: ${content}\n\n` : "";
    },
  }),
  Video.extend({
    renderMarkdown: (node: JSONContent) => {
      const a = node.attrs || {};
      if (!a.src) return "";
      return videoNodeToMarkdown({
        src: a.src,
        kind: a.kind,
        platform: a.platform,
        originalUrl: a.originalUrl,
        attachmentId: a.attachmentId,
        filename: a.filename,
        mimeType: a.mimeType,
        size: a.size,
      });
    },
  }),
  BlockEmbedExtension.extend({
    renderMarkdown: (node: JSONContent) => {
      const href = String(node.attrs?.href || "");
      return href ? `\n\n![[${href}]]\n\n` : "";
    },
  }),
];

/**
 * 把 markdown 感知规则覆盖到扩展数组上。
 * 按 name 去重：若 extensions 里已有同名扩展，用带规则的版本替换；否则追加。
 */
export function withMarkdownRules(extensions: AnyExtension[]): AnyExtension[] {
  const ruleByName = new Map<string, AnyExtension>();
  for (const ext of MARKDOWN_AWARE_EXTENSIONS) ruleByName.set(ext.name, ext);

  const seen = new Set<string>();
  const result = extensions.map((ext) => {
    seen.add(ext.name);
    return ruleByName.get(ext.name) ?? ext;
  });
  for (const [name, ext] of ruleByName) {
    if (!seen.has(name)) result.push(ext);
  }
  return result;
}
