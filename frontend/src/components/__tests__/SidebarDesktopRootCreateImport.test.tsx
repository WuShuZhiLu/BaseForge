// @vitest-environment jsdom

/**
 * 侧栏「新建 / 导入」的两条路径（原型 docs/prototypes/create-import-menu.html）：
 *
 *   根路径（未选中节点）—— 先选类型，再选目标知识库（或新建一个）；
 *                         ＋ 与 ⬇ 各开一份完整清单，选择层标题带类型名。
 *   选中节点           —— 直接出清单，不弹目标选择层。
 *   行菜单「新建 / 导入」—— 打开的也是同一份清单。
 *
 * 断言只看「用户点下去会调用什么」，IO 层（api / knowledgeTreeApi / 导入执行器）全部 spy。
 */

import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { nodes, importSpy, resolveNotebookSpy, createSpy } = vi.hoisted(() => {
  const base = {
    userId: "u1",
    workspaceId: null,
    scopeKey: "personal",
    sortOrder: 0,
    isDeleted: 0,
    deletedAt: null,
    createdAt: "2026-11-17 00:00:00",
    updatedAt: "2026-11-17 00:00:00",
    icon: null,
    access: {
      capabilities: {
        canRead: true, canCreate: true, canMove: true, canDelete: true, canRename: true, canShare: true,
      },
      inherited: true,
    },
    isPinned: 0,
    isFavorite: 0,
    isLocked: 0,
    contentFormat: "tiptap-json",
    colorMark: null,
    childCount: 0,
    isExpanded: 0,
  };
  return {
    createSpy: vi.fn().mockResolvedValue({ id: "doc-new", title: "新建文档" }),
    importSpy: vi.fn().mockResolvedValue(null),
    resolveNotebookSpy: vi.fn().mockResolvedValue("nb-1"),
    nodes: [
      { ...base, id: "kb-1", parentId: null, nodeType: "folder", resourceType: "notebook", resourceId: "nb-1", title: "知识库甲" },
      { ...base, id: "doc-a", parentId: "kb-1", nodeType: "document", resourceType: "note", resourceId: "note-a", title: "甲文档" },
      { ...base, id: "kb-2", parentId: null, nodeType: "folder", resourceType: "notebook", resourceId: "nb-2", title: "知识库乙" },
    ],
  };
});

vi.mock("@/lib/knowledgeTreeApi", async () => {
  const actual = await vi.importActual<typeof import("@/lib/knowledgeTreeApi")>("@/lib/knowledgeTreeApi");
  return {
    ...actual,
    knowledgeTreeApi: {
      ...actual.knowledgeTreeApi,
      list: vi.fn().mockResolvedValue({ nodes }),
      listShared: vi.fn().mockResolvedValue({ nodes: [] }),
      create: createSpy,
      batchRemove: vi.fn().mockResolvedValue(undefined),
      move: vi.fn().mockResolvedValue(undefined),
      update: vi.fn().mockResolvedValue(undefined),
      remove: vi.fn().mockResolvedValue(undefined),
    },
  };
});

// 导入执行器：断言「parent 是用户选中的库、fallbackNotebookId 为 null」。
vi.mock("@/components/knowledgeTreeImport", async () => {
  const actual = await vi.importActual<typeof import("@/components/knowledgeTreeImport")>(
    "@/components/knowledgeTreeImport",
  );
  return {
    ...actual,
    importContentIntoKnowledgeTree: importSpy,
    resolvePhysicalNotebookId: resolveNotebookSpy,
  };
});

vi.mock("@/components/knowledgeTreeCreateExtras", () => ({
  createSheetInKnowledgeTree: vi.fn().mockResolvedValue(undefined),
  createKnowledgeBaseInKnowledgeTree: vi.fn().mockResolvedValue({ id: "kb-new", title: "新建知识库" }),
  createNoteFromTemplateInKnowledgeTree: vi.fn().mockResolvedValue({ noteId: "note-new", node: { id: "doc-new" } }),
}));

vi.mock("@/components/NoteTemplatePickerDialog", () => ({ default: () => null }));

vi.mock("@/store/AppContext", async () => {
  const actual = await vi.importActual<typeof import("@/store/AppContext")>("@/store/AppContext");
  const actions = new Proxy({}, { get: () => vi.fn() });
  const state = {
    viewMode: "all",
    sidebarWidth: 260,
    activeNote: null,
    openNoteTabs: [],
    route: { kind: "root" },
    selectedNotebookId: null,
    notebooks: [],
    tags: [],
  };
  return { ...actual, useApp: () => ({ state, actions }), useAppActions: () => actions };
});

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    getCurrentWorkspace: () => "ws-1",
    setCurrentWorkspace: vi.fn(),
    api: new Proxy({}, { get: () => vi.fn().mockResolvedValue([]) }),
  };
});

vi.mock("@/lib/toast", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), dismiss: vi.fn() },
}));

vi.mock("@/components/ui/confirm", () => ({
  confirm: vi.fn().mockResolvedValue(true),
  prompt: vi.fn().mockResolvedValue(null),
  choose: vi.fn().mockResolvedValue(null),
}));

vi.mock("@/components/YuqueImport", () => ({ default: () => null }));

import i18n from "@/i18n";
import {
  KNOWLEDGE_CREATE_MENU_ITEMS,
  KNOWLEDGE_IMPORT_MENU_ITEMS,
} from "@/lib/knowledgeTreeActionMenuItems";
import SidebarDesktop from "@/components/SidebarDesktop";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** 清单文案直接从共享清单取（组件里不许再有一份 items，测试也不另抄一份）。 */
const CREATE_LABELS = KNOWLEDGE_CREATE_MENU_ITEMS.map((item) => i18n.t(item.labelKey));
const IMPORT_LABELS = KNOWLEDGE_IMPORT_MENU_ITEMS.map((item) => i18n.t(item.labelKey));
const MARKDOWN_LABEL = i18n.t("kbDetailUi.createMarkdown");
const PDF_LABEL = i18n.t("treeCreateUi.importPdf");

let host: HTMLDivElement;
let root: Root;

async function flush(times = 8) {
  await act(async () => {
    for (let i = 0; i < times; i += 1) {
      await Promise.resolve();
    }
  });
}

function click(target: Element) {
  return act(async () => {
    target.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  });
}

function headButton(label: string): HTMLElement {
  const hit = [...host.querySelectorAll<HTMLElement>(`button[aria-label="${label}"]`)]
    .find((button) => !button.closest("[data-next-row]"));
  if (!hit) throw new Error(`区段头没有「${label}」按钮`);
  return hit;
}

function menuText(): string {
  return document.querySelector('[role="menu"]')?.textContent ?? "";
}

function menuItem(label: string): HTMLElement {
  const scope = document.querySelectorAll<HTMLElement>('[role="menu"] [role="menuitem"]');
  const hit = [...scope].find((el) => (el.textContent ?? "").includes(label));
  if (!hit) throw new Error(`菜单里没有「${label}」，现有：${menuText()}`);
  return hit;
}

function picker(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[role="dialog"]');
}

/** Esc = 关闭当前弹出层（原型规则），也避免两个菜单同时挂着干扰断言。 */
async function closeMenus() {
  await act(async () => {
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  });
  await flush(2);
}

async function openRowMenu(nodeId: string) {
  const row = host.querySelector(`[data-next-row="${nodeId}"]`);
  if (!row) throw new Error(`未找到行：${nodeId}`);
  const buttons = [...row.querySelectorAll<HTMLElement>("button")];
  await click(buttons[buttons.length - 1]);
  await flush(2);
}

beforeEach(async () => {
  localStorage.clear();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root.render(<SidebarDesktop />);
  });
  await flush();
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.clearAllMocks();
});

describe("根路径：先选类型，再选目标知识库", () => {
  it("＋ → 8 项新建清单 → Markdown → 标题带类型名 → 选库后按该库创建", async () => {
    await click(headButton("新建"));
    await flush(2);

    for (const label of CREATE_LABELS) expect(menuText()).toContain(label);

    await click(menuItem(MARKDOWN_LABEL));
    await flush(2);

    const dialog = picker();
    expect(dialog, "根路径点类型后应弹出目标知识库选择层").toBeTruthy();
    expect(dialog!.textContent).toContain(MARKDOWN_LABEL);

    const target = [...dialog!.querySelectorAll<HTMLElement>("button")]
      .find((el) => (el.textContent ?? "").includes("知识库甲"));
    expect(target, "选择层应列出根层知识库").toBeTruthy();
    await click(target!);
    await flush(6);

    // 延迟创建：选库后先出占位行 + 命名输入框，确认提交时才发创建请求
    expect(createSpy).not.toHaveBeenCalled();
    const input = host.querySelector<HTMLInputElement>('[data-next-row="temp-create-1"] input');
    expect(input, "选库后应立即出现占位命名输入框").toBeTruthy();
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(input!, "导入说明");
      input!.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const confirm = host.querySelector<HTMLElement>('[data-next-row="temp-create-1"] [aria-label="确认重命名"]');
    expect(confirm, "占位行应有确认重命名按钮").toBeTruthy();
    await click(confirm!);
    await flush(2);

    expect(createSpy).toHaveBeenCalledTimes(1);
    expect(createSpy.mock.calls[0][0]).toMatchObject({ parentId: "kb-1", nodeType: "markdown", title: "导入说明" });
  });

  it("⬇ → 8 项导入清单 → PDF → 选库后以该库节点为 parent 导入（且无兜底库）", async () => {
    await click(headButton("导入"));
    await flush(2);

    for (const label of IMPORT_LABELS) expect(menuText()).toContain(label);

    await click(menuItem(PDF_LABEL));
    await flush(2);

    const dialog = picker();
    expect(dialog, "根路径点导入格式后应弹出目标知识库选择层").toBeTruthy();
    expect(dialog!.textContent).toContain(PDF_LABEL);

    const target = [...dialog!.querySelectorAll<HTMLElement>("button")]
      .find((el) => (el.textContent ?? "").includes("知识库甲"));
    await click(target!);
    await flush(6);

    expect(importSpy).toHaveBeenCalledTimes(1);
    const [kind, options] = importSpy.mock.calls[0];
    expect(kind).toBe("pdf");
    expect(options.parent).toMatchObject({ id: "kb-1", resourceType: "notebook" });
    expect(options.fallbackNotebookId).toBeNull();
  });
});

describe("选中节点：直接出清单，不弹目标选择层", () => {
  async function selectKbRoot() {
    const row = host.querySelector('[data-next-row="kb-1"]');
    if (!row) throw new Error("未找到知识库根行");
    const title = [...row.querySelectorAll<HTMLElement>("button")]
      .find((button) => (button.textContent ?? "").trim().length > 0);
    if (!title) throw new Error("知识库根行没有标题按钮");
    await click(title);
    await flush(2);
  }

  it("＋ 直接列出新建格式；⬇ 直接列出导入格式", async () => {
    await selectKbRoot();

    await click(headButton("新建"));
    await flush(2);
    expect(menuText()).toContain(MARKDOWN_LABEL);
    expect(picker()).toBeNull();
    await closeMenus();

    await click(headButton("导入"));
    await flush(2);
    expect(menuText()).toContain(PDF_LABEL);
    expect(picker()).toBeNull();
  });

  it("在选中库下新建 Markdown：直接以该库为 parent，不再选目标", async () => {
    await selectKbRoot();

    await click(headButton("新建"));
    await flush(2);
    await click(menuItem(MARKDOWN_LABEL));
    await flush(6);

    expect(picker()).toBeNull();
    // 延迟创建：直接以选中库为 parent 出占位行，确认提交时才发创建请求
    expect(createSpy).not.toHaveBeenCalled();
    const input = host.querySelector<HTMLInputElement>('[data-next-row="temp-create-1"] input');
    expect(input, "选中库下新建应立即出现占位命名输入框").toBeTruthy();
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(input!, "库内文档");
      input!.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const confirm = host.querySelector<HTMLElement>('[data-next-row="temp-create-1"] [aria-label="确认重命名"]');
    expect(confirm, "占位行应有确认重命名按钮").toBeTruthy();
    await click(confirm!);
    await flush(2);

    expect(createSpy).toHaveBeenCalledTimes(1);
    expect(createSpy.mock.calls[0][0]).toMatchObject({ parentId: "kb-1", nodeType: "markdown", title: "库内文档" });
  });
});

describe("行菜单：新建 / 导入打开同一份清单", () => {
  it("行菜单「新建」→ 新建清单；「导入」→ 导入清单", async () => {
    await openRowMenu("kb-1");
    await click(menuItem(i18n.t("kbRowMenuUi.createNew")));
    await flush(2);
    expect(menuText()).toContain(MARKDOWN_LABEL);

    // 关掉菜单再开第二个入口（Esc 是弹层统一的关闭方式）
    await closeMenus();

    await openRowMenu("kb-1");
    await click(menuItem(i18n.t("treeMenuUi.import")));
    await flush(2);
    expect(menuText()).toContain(PDF_LABEL);
  });
});
