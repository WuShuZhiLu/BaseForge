import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

function source(relativeUrl: string) {
  return readFileSync(new URL(relativeUrl, import.meta.url), "utf8");
}

describe("knowledge tree create dropdown contract", () => {
  it("uses an anchored menu instead of the global confirm dialog", () => {
    const runtime = source("../../components/KnowledgeTreeCreateMenuRuntime.tsx");
    const shared = source("../knowledgeTreeActionMenuItems.ts");

    expect(runtime).toContain('role="menu"');
    expect(runtime).toContain("createPortal(");
    // i18n 治理后清单项存 key（labelKey），断言 key 而非中文译文。
    expect(shared).toContain('labelKey: "treeCreateUi.importMarkdownFile"');
    expect(shared).toContain('labelKey: "treeCreateUi.importMarkdownZip"');
    expect(shared).toContain('labelKey: "kbDetailUi.createFolder"');
    // runtime 只消费共享清单，不再自带一份 items。
    expect(runtime).toContain("KNOWLEDGE_CREATE_MENU_ITEMS");
    expect(runtime).toContain("KNOWLEDGE_IMPORT_MENU_ITEMS");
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
