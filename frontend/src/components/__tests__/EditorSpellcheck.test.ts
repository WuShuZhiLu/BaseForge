import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const frontendIndexSource = readFileSync(
  path.resolve(__dirname, "../../../index.html"),
  "utf8",
);

const tiptapEditorSource = readFileSync(
  path.resolve(__dirname, "../TiptapEditor.tsx"),
  "utf8",
);

describe("spellcheck", () => {
  it("disables spellcheck globally for every shared frontend client", () => {
    expect(frontendIndexSource).toContain(
      '<html lang="zh-CN" class="dark" spellcheck="false">',
    );
  });

  it("disables spellcheck for the rich text title and document body", () => {
    // 编辑器统一后 Markdown / 富文本共用同一 Tiptap 编辑器，spellcheck 只需覆盖这一处。
    expect(tiptapEditorSource).toContain("spellCheck={false}");
    expect(tiptapEditorSource).toContain('spellcheck: "false"');
  });
});
