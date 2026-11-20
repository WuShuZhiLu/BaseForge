import { describe, expect, it } from "vitest";

import {
  KNOWLEDGE_CREATE_MENU_ITEMS,
  KNOWLEDGE_IMPORT_MENU_ITEMS,
} from "../knowledgeTreeActionMenuItems";

describe("knowledge tree action menu items", () => {
  it("keeps the create items in prototype order", () => {
    expect(KNOWLEDGE_CREATE_MENU_ITEMS.map((item) => item.id)).toEqual([
      "note",
      "markdown",
      "plain",
      "mindmap",
      "board",
      "sheet",
      "folder",
      "template",
    ]);
  });

  it("keeps the import kinds in prototype order", () => {
    expect(KNOWLEDGE_IMPORT_MENU_ITEMS.map((item) => item.kind)).toEqual([
      "markdown",
      "markdown-zip",
      "word",
      "word-original",
      "excel",
      "pdf",
      "wechat",
      "yuque",
    ]);
  });

  it("uses a unique non-empty label key per item", () => {
    const labelKeys = [
      ...KNOWLEDGE_CREATE_MENU_ITEMS.map((item) => item.labelKey),
      ...KNOWLEDGE_IMPORT_MENU_ITEMS.map((item) => item.labelKey),
    ];
    expect(labelKeys.every((key) => key.trim().length > 0)).toBe(true);
    expect(new Set(labelKeys).size).toBe(labelKeys.length);
  });
});
