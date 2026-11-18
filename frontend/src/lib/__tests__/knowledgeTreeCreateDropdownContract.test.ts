import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

function source(relativeUrl: string) {
  return readFileSync(new URL(relativeUrl, import.meta.url), "utf8");
}

describe("knowledge tree create dropdown contract", () => {
  it("uses an anchored menu instead of the global confirm dialog", () => {
    const runtime = source("../../components/KnowledgeTreeCreateMenuRuntime.tsx");

    expect(runtime).toContain('role="menu"');
    expect(runtime).toContain("createPortal(");
    // i18n 治理后菜单项存 key（labelKey），断言 key 而非中文译文。
    expect(runtime).toContain('labelKey: "treeCreateUi.importMarkdownFile"');
    expect(runtime).toContain('labelKey: "treeCreateUi.importMarkdownZip"');
    expect(runtime).toContain('labelKey: "treeMenuUi.newFolder"');
    expect(runtime).not.toContain("choose({");
    expect(runtime).not.toContain("prompt({");
  });

  it("anchors both the root and row plus buttons to the same menu", () => {
    const runtime = source("../../components/KnowledgeTreeCreateMenuRuntime.tsx");

    expect(runtime).toContain('button.setAttribute(CREATE_SCOPE_ATTR, "root")');
    expect(runtime).toContain('button.setAttribute(CREATE_SCOPE_ATTR, "node")');
    expect(runtime).toContain('button.setAttribute("aria-haspopup", "menu")');
    expect(runtime).toContain("button.getBoundingClientRect()");
  });
});
