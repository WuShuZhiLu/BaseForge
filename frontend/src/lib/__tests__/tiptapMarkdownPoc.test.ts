/**
 * @tiptap/markdown 官方包能力 PoC（EDITOR-UNIFICATION Task #2）
 *
 * 目的：在改动 contentFormat.ts 之前，先验证官方 Markdown 扩展的
 * parse / serialize 往返是否满足产品文档第 4 节的降级规则：
 *
 *   - GFM 常用语法（标题/加粗/斜体/删除线/行内码/代码块/引用/列表/链接/图片/表格/任务列表）无损
 *   - generateJSON(contentType:'markdown') 能把 md 解析为 Tiptap JSON
 *   - editor.getMarkdown() 能把 Tiptap JSON 序列化回 md
 *
 * 该文件只测官方包本身，不依赖任何业务转换函数，作为技术基线。
 */
import { describe, expect, it } from "vitest";
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import Underline from "@tiptap/extension-underline";
import Highlight from "@tiptap/extension-highlight";
import TaskList from "@tiptap/extension-task-list";
import TaskItem from "@tiptap/extension-task-item";
import { Table, TableHeader, TableCell } from "@tiptap/extension-table";
import { TableRowWithHeight } from "@/components/extensions/TableRowResizable";
import { Markdown } from "@tiptap/markdown";
import {
  MathInline,
  MathBlock,
} from "@/components/MathExtensions";
import { FootnoteReference, FootnoteDefinition } from "@/components/FootnoteExtensions";
import { Video } from "@/components/VideoExtension";
import { BlockEmbedExtension } from "@/components/BlockEmbedExtension";
import { withMarkdownRules } from "@/lib/tiptapMarkdownRules";

function makeEditor(
  content: string,
  contentType: "json" | "markdown" = "markdown",
  withCustomRules = false,
) {
  const baseExtensions: any[] = [
    StarterKit.configure({ underline: false }),
    Underline,
    Highlight.configure({ multicolor: true }),
    TaskList,
    TaskItem.configure({ nested: true }),
    Table.configure({ resizable: false }),
    TableRowWithHeight,
    TableHeader,
    TableCell,
  ];
  const custom = withCustomRules
    ? withMarkdownRules([
        MathInline,
        MathBlock,
        FootnoteReference,
        FootnoteDefinition,
        Video,
        BlockEmbedExtension,
      ] as any[])
    : [];
  return new Editor({
    extensions: [...baseExtensions, ...custom, Markdown] as any,
    content,
    contentType,
  });
}

describe("@tiptap/markdown PoC", () => {
  it("parse: markdown → Tiptap JSON 通过 contentType:'markdown'", () => {
    const editor = makeEditor("# 标题\n\n**粗体** 和 *斜体* 与 ~~删除~~ 及 `行内码`\n");
    const json = editor.getJSON();
    const texts: string[] = [];
    const walk = (n: any) => {
      if (n.type === "text") texts.push(n.text);
      n.content?.forEach(walk);
    };
    walk(json);
    const joined = texts.join("");
    expect(joined).toContain("标题");
    expect(joined).toContain("粗体");
    expect(joined).toContain("斜体");
    editor.destroy();
  });

  it("serialize: Tiptap JSON → markdown 通过 editor.getMarkdown()", () => {
    const editor = makeEditor("## 二级标题\n\n- [x] 完成项\n- [ ] 待办项\n");
    const md = editor.getMarkdown();
    expect(md).toMatch(/^##\s+二级标题/m);
    expect(md).toMatch(/- \[x\]\s*完成项/);
    expect(md).toMatch(/- \[ \]\s*待办项/);
    editor.destroy();
  });

  it("round-trip: GFM 常用语法往返不丢正文", () => {
    const source = [
      "# 标题",
      "",
      "一段 **粗体**、*斜体*、~~删除线~~、`inline code` 和 [链接](https://example.com)。",
      "",
      "> 引用一行",
      "",
      "1. 有序一",
      "2. 有序二",
      "",
      "- 无序一",
      "- 无序二",
      "",
      "```js",
      "const a = 1;",
      "```",
      "",
      "| A | B |",
      "| --- | --- |",
      "| 1 | 2 |",
    ].join("\n");

    const editor = makeEditor(source);
    const md = editor.getMarkdown();
    editor.destroy();

    // 正文性内容必须保留（不要求格式标记逐字一致）
    for (const token of [
      "标题",
      "粗体",
      "斜体",
      "删除线",
      "inline code",
      "链接",
      "https://example.com",
      "引用一行",
      "有序一",
      "有序二",
      "无序一",
      "无序二",
      "const a = 1;",
      // 表格官方序列化器会按列宽补空格（| A   | B   |），只校验语义单元格
      "| 1",
    ]) {
      expect(md, `round-trip 丢失: ${token}`).toContain(token);
    }
  });

  it("降级：多色高亮 / blockId 等自定义节点在无规则时不应静默丢失正文", () => {
    const source = "普通 **文字** 与 <mark data-color=\"#ff0000\">红色高亮</mark>。";
    const editor = makeEditor(source);
    const md = editor.getMarkdown();
    editor.destroy();
    // 即便高亮颜色降级，正文文字必须保留（第 4 节硬约束）
    expect(md).toContain("红色高亮");
    expect(md).toContain("文字");
  });

  it("空 markdown 不应产生结构塌缩", () => {
    const editor = makeEditor("");
    const json = editor.getJSON();
    expect(json.type).toBe("doc");
    expect(Array.isArray(json.content)).toBe(true);
    editor.destroy();
  });

  it("红线：补规则后数学公式不再静默消失", () => {
    const json = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            { type: "text", text: "公式 " },
            { type: "mathInline", attrs: { latex: "E=mc^2" } },
          ],
        },
      ],
    };
    const editor = makeEditor(json as any, "json", true);
    const md = editor.getMarkdown();
    editor.destroy();
    expect(md).toContain("E=mc^2");
  });

  it("红线：补规则后视频退化为链接而非静默消失", () => {
    const json = {
      type: "doc",
      content: [
        {
          type: "video",
          attrs: { src: "https://example.com/v.mp4", originalUrl: "https://example.com/watch" },
        },
      ],
    };
    const editor = makeEditor(json as any, "json", true);
    const md = editor.getMarkdown();
    editor.destroy();
    expect(md).toContain("https://example.com/watch");
  });

  it("红线：补规则后块嵌入退化为 ![[href]] 而非静默消失", () => {
    const json = {
      type: "doc",
      content: [{ type: "blockEmbed", attrs: { href: "note:abc-123" } }],
    };
    const editor = makeEditor(json as any, "json", true);
    const md = editor.getMarkdown();
    editor.destroy();
    expect(md).toContain("![[note:abc-123]]");
  });
});
