// @vitest-environment jsdom

import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import i18n from "@/i18n";
import KbDetailPage from "@/components/kb/KbDetailPage";
import { knowledgeTreeApi } from "@/lib/knowledgeTreeApi";
import { KNOWLEDGE_CREATE_MENU_ITEMS } from "@/lib/knowledgeTreeActionMenuItems";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true;

const KB_NODE_ID = "kb-node-1";

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    api: {
      ...actual.api,
      getNotebooks: vi.fn(async () => [{ id: "nb-1", title: "Knowledge base", icon: null, description: "" }]),
      getRemoteNoteLinks: vi.fn(async () => ({ links: [] })),
      getNote: vi.fn(),
      updateNotebook: vi.fn(async () => ({})),
    },
    getCurrentWorkspace: () => "personal",
  };
});

vi.mock("@/lib/knowledgeTreeApi", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/knowledgeTreeApi")>();
  return {
    ...actual,
    knowledgeTreeApi: {
      ...actual.knowledgeTreeApi,
      list: vi.fn(async () => ({
        nodes: [
          {
            id: "kb-node-1",
            userId: "u1",
            workspaceId: "personal",
            scopeKey: "personal",
            parentId: null,
            nodeType: "folder",
            resourceType: "notebook",
            resourceId: "nb-1",
            title: "Knowledge base",
            icon: null,
            isFavorite: 0,
            sortOrder: 0,
            isExpanded: 0,
            isDeleted: 0,
            childCount: 0,
            createdAt: "2026-01-01 00:00:00",
            updatedAt: "2026-01-01 00:00:00",
            access: { canRead: true, canWrite: true, canDelete: true, canShare: true },
          },
        ],
      })),
      stats: vi.fn(async () => ({ docCount: 0, charCount: 0, updatedAt: "2026-01-01 00:00:00", contributors: [] })),
      create: vi.fn(async () => ({
        id: "created-node-1",
        title: "untitled",
        resourceId: "created-node-1",
        nodeType: "folder",
        resourceType: "notebook",
      })),
      update: vi.fn(async () => ({})),
      remove: vi.fn(async () => undefined),
    },
  };
});

vi.mock("@/lib/appPathNavigation", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/appPathNavigation")>();
  return {
    ...actual,
    pushAppPathState: vi.fn(),
    resolveCurrentAppPathname: () => "/",
  };
});

vi.mock("@/lib/toast", () => ({
  toast: {
    info: vi.fn(),
    success: vi.fn(),
    warning: vi.fn(),
    error: vi.fn(),
    dismiss: vi.fn(),
  },
}));

function flush() {
  return new Promise<void>((resolve) => setTimeout(resolve, 0));
}

function findButtonByText(text: string): HTMLButtonElement | null {
  const match = Array.from(document.body.querySelectorAll("button"))
    .find((button) => button.textContent?.trim() === text);
  return (match as HTMLButtonElement | undefined) ?? null;
}

function menuItemLabels(): string[] {
  return Array.from(document.body.querySelectorAll<HTMLElement>('[role="menu"] [role="menuitem"]'))
    .map((item) => item.textContent?.trim() ?? "");
}

describe("KbDetailPage create/import entries", () => {
  let root: Root | null = null;

  beforeAll(async () => {
    await i18n.changeLanguage("zh-CN");
  });

  afterEach(() => {
    if (root) act(() => root?.unmount());
    root = null;
    document.body.innerHTML = "";
    vi.clearAllMocks();
  });

  async function renderPage() {
    const host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root?.render(<KbDetailPage kbId="nb-1" />);
    });
    await act(async () => { await flush(); });
    await act(async () => { await flush(); });
  }

  it("renders the shared create list with all eight items", async () => {
    await renderPage();

    const createButton = findButtonByText(i18n.t("kbDetailUi.create"));
    expect(createButton).not.toBeNull();
    await act(async () => { createButton?.click(); });

    const labels = menuItemLabels();
    expect(labels).toHaveLength(KNOWLEDGE_CREATE_MENU_ITEMS.length);
    for (const item of KNOWLEDGE_CREATE_MENU_ITEMS) {
      expect(labels).toContain(i18n.t(item.labelKey));
    }
    expect(labels).toContain(i18n.t("kbDetailUi.createSheet"));
    expect(labels).toContain(i18n.t("treeCreateUi.createFromTemplate"));
  });

  it("creates a folder under the knowledge base node", async () => {
    await renderPage();

    const createButton = findButtonByText(i18n.t("kbDetailUi.create"));
    await act(async () => { createButton?.click(); });

    const folderItem = Array.from(document.body.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'))
      .find((item) => item.textContent?.trim() === i18n.t("kbDetailUi.createFolder"));
    expect(folderItem).not.toBeUndefined();
    await act(async () => { folderItem?.click(); await flush(); });

    expect(knowledgeTreeApi.create).toHaveBeenCalledWith({
      parentId: KB_NODE_ID,
      nodeType: "folder",
      title: expect.any(String),
    });
  });

  it("opens the same list restricted to the eight import formats without creating anything", async () => {
    await renderPage();

    const importButton = findButtonByText(i18n.t("treeMenuUi.import"));
    expect(importButton).not.toBeNull();
    await act(async () => { importButton?.click(); });

    const labels = menuItemLabels();
    expect(labels).toHaveLength(8);
    expect(labels).toContain(i18n.t("treeCreateUi.importMarkdownFile"));
    expect(labels).toContain(i18n.t("treeUi.importFromYuque"));
    expect(labels).not.toContain(i18n.t("kbDetailUi.createFolder"));
    expect(knowledgeTreeApi.create).not.toHaveBeenCalled();
  });
});
