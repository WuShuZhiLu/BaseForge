/**
 * tiptapMarkdownBridge 单测（EDITOR-UNIFICATION 第 8 节验收判据 3/4/7）
 *
 * 覆盖：
 *   - 必保语义（GFM）round-trip 无损
 *   - 降级项按文档第 4 节处理（不静默消失）
 *   - 空文档不塌缩
 *   - parse 侧结构还原（表格/任务列表/span style）
 */
import { describe, expect, it } from "vitest";
import { jsonToMarkdown, markdownToJson } from "@/lib/tiptapMarkdownBridge";

describe("tiptapMarkdownBridge · 必保语义 round-trip", () => {
  it("GFM 常用语法往返不丢正文", () => {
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
      "- [x] 完成项",
      "- [ ] 待办项",
      "",
      "```js",
      "const a = 1;",
      "```",
    ].join("\n");

    const json = markdownToJson(source);
    const md = jsonToMarkdown(json);
    for (const token of [
      "标题",
      "粗体",
      "斜体",
      "删除线",
      "inline code",
      "https://example.com",
      "引用一行",
      "有序一",
      "有序二",
      "const a = 1;",
    ]) {
      expect(md, `round-trip 丢失: ${token}`).toContain(token);
    }
    // 任务勾选状态必须保留（第 4 节硬约束）
    expect(md).toMatch(/- \[x\]\s*完成项/);
    expect(md).toMatch(/- \[ \]\s*待办项/);
  });

  it("代码块内容原样保留", () => {
    const source = "```ts\nfunction hello(name: string) {\n  return `hi ${name}`;\n}\n```";
    const md = jsonToMarkdown(markdownToJson(source));
    expect(md).toContain("function hello(name: string)");
    expect(md).toContain("return `hi ${name}`;");
  });
});

describe("tiptapMarkdownBridge · parse 侧结构还原", () => {
  it("GFM 表格 → table 节点", () => {
    const json = markdownToJson("| A | B |\n|---|---|\n| 1 | 2 |");
    const table = (json.content || []).find((b: any) => b.type === "table");
    expect(table).toBeTruthy();
    expect((table.content || []).length).toBeGreaterThanOrEqual(2);
  });

  it("任务列表 → taskList + checked 状态", () => {
    const json = markdownToJson("- [x] done\n- [ ] todo");
    const taskList = (json.content || []).find((b: any) => b.type === "taskList");
    expect(taskList).toBeTruthy();
    const items = taskList.content || [];
    expect(items[0].attrs?.checked).toBe(true);
    expect(items[1].attrs?.checked).toBe(false);
  });

  it("inline <span style> → textStyle mark", () => {
    const json = markdownToJson('普通 <span style="font-size:24px;color:#3b82f6">大蓝</span>');
    const para = (json.content || []).find((b: any) => b.type === "paragraph");
    const styled = (para.content || []).find((c: any) =>
      c?.marks?.some((m: any) => m.type === "textStyle"),
    );
    expect(styled).toBeTruthy();
    expect(styled.text).toContain("大蓝");
  });

  it("标题级别 H4-H6 保留", () => {
    const json = markdownToJson("#### H4\n\n##### H5\n\n###### H6");
    const levels = (json.content || [])
      .filter((b: any) => b.type === "heading")
      .map((b: any) => b.attrs?.level);
    expect(levels).toEqual([4, 5, 6]);
  });
});

describe("tiptapMarkdownBridge · 降级项不静默消失", () => {
  it("数学公式保留 latex 源码", () => {
    const json = {
      type: "doc",
      content: [
        { type: "paragraph", content: [
          { type: "text", text: "公式 " },
          { type: "mathInline", attrs: { latex: "E=mc^2" } },
        ] },
      ],
    };
    expect(jsonToMarkdown(json)).toContain("E=mc^2");
  });

  it("视频退化为链接而非消失", () => {
    const json = {
      type: "doc",
      content: [{ type: "video", attrs: { src: "https://x/v.mp4", originalUrl: "https://x/watch" } }],
    };
    expect(jsonToMarkdown(json)).toContain("https://x/watch");
  });

  it("块嵌入退化为 ![[href]]", () => {
    const json = {
      type: "doc",
      content: [{ type: "blockEmbed", attrs: { href: "note:abc" } }],
    };
    expect(jsonToMarkdown(json)).toContain("![[note:abc]]");
  });

  it("空 JSON / 空字符串不塌缩", () => {
    expect(markdownToJson("").type).toBe("doc");
    expect(jsonToMarkdown("")).toBe("");
    expect(jsonToMarkdown(null)).toBe("");
  });
});
