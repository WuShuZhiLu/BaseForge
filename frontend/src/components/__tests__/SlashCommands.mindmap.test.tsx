// @vitest-environment jsdom

import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { describe, expect, it, vi } from "vitest";
import { getDefaultSlashCommands } from "@/components/SlashCommands";

describe("mind map foolproof insertion command", () => {
  it("exposes a searchable /思维导图 command and opens the picker without requiring an ID", () => {
    // 本地实现把 label 走 i18n（t("slash.mindmap")），上游是硬编码中文；
    // 桩函数按真实 zh-CN 文案解析，断言语义保持一致。
    const slashLabels: Record<string, string> = {
      "slash.mindmap": "思维导图",
      "slash.mindmapDesc": "选择已有脑图或新建后插入",
    };
    const commands = getDefaultSlashCommands((key) => slashLabels[key] ?? key);
    const item = commands.find((command) => command.id === "mindmap");

    expect(item).toBeTruthy();
    expect(item?.label).toBe("思维导图");
    expect(item?.keywords).toEqual(expect.arrayContaining(["脑图", "思维导图", "mindmap"]));

    const handler = vi.fn();
    window.addEventListener("baseforge:open-mindmap-insert", handler, { once: true });

    item?.action({} as unknown as Editor);

    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("keeps the Mermaid code template under a distinct command", () => {
    const commands = getDefaultSlashCommands((key) => {
      if (key === "slash.mermaidMindMap") return "Mermaid 脑图（代码块）";
      if (key === "slash.mermaidMindMapSample") return "mindmap\n  root((中心主题))\n    主题一";
      return key;
    });
    const item = commands.find((command) => command.id === "mermaidMindMap");
    const editor = new Editor({ extensions: [StarterKit], content: "<p>正文</p>" });
    try {
      expect(item?.label).toBe("Mermaid 脑图（代码块）");
      item?.action(editor);
      const document = editor.getJSON() as { content?: Array<{ type?: string; attrs?: { language?: string }; content?: Array<{ text?: string }> }> };
      expect(document.content?.some((node) =>
        node.type === "codeBlock" && node.attrs?.language === "mermaid" && node.content?.[0]?.text?.startsWith("mindmap"),
      )).toBe(true);
    } finally {
      editor.destroy();
    }
  });
});
