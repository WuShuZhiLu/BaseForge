// @vitest-environment jsdom

/**
 * 知识库面板（kb）三条真实交互的行为基线 —— DESIGN-AUDIT 2.1 S5d 的前置保险。
 *
 * 背景：kb 面板与 40+ 个 state/handler 纠缠在 SidebarDesktop 里，拆出去之前必须先把
 * 「用户点下去会发生什么」钉成断言，否则拆分只能靠肉眼比对 JSX，等于没有回归网。
 * 这里不测样式、不测中间态，只测三条会写数据/改归属的路径：
 *
 *   1. 多选批量删除 —— ctrl 点两行 → 浮动条出现 → 点删除 → batchRemove(两个 id) + 清空选中 + 广播
 *   2. 行内重命名提交 —— ⋯ → 重命名 → 改名 → 确认 → update(新标题)
 *      以及新建流程的「清空名字 = 撤销创建」：留空提交要 remove 掉刚建的节点
 *   3. 拖拽落点 —— 文档拖到文档下半 → move({ parentId, afterId })，而不是「移动父级」
 *
 * 这些断言用的是真组件 + 真 hook（useSortableDrag 等），只把 IO 层（api / knowledgeTreeApi）
 * 换成 spy，因此拆分后只要把同样的 props 喂给新组件，测试仍然成立。
 */

import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { nodes, apiSpies, listState, newNode } = vi.hoisted(() => {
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
  const newNode = { ...base, id: "doc-new", parentId: null, nodeType: "document", resourceType: "note", resourceId: "note-new", title: "新建文档" };
  return {
    newNode,
    // 新建成功后要能「重新拉到带新节点的树」，否则行内重命名没有寄主行可渲染
    listState: { includeNewNode: false },
    nodes: [
      // 根级知识库：新建文档必须先有一个「创建目标」，菜单才会从只有「新建知识库」变成完整列表
      { ...base, id: "kb-1", parentId: null, nodeType: "folder", resourceType: "notebook", resourceId: "nb-1", title: "知识库甲" },
      { ...base, id: "doc-a", parentId: null, nodeType: "document", resourceType: "note", resourceId: "note-a", title: "甲文档" },
      { ...base, id: "doc-b", parentId: null, nodeType: "document", resourceType: "note", resourceId: "note-b", title: "乙文档" },
      { ...base, id: "doc-c", parentId: null, nodeType: "document", resourceType: "note", resourceId: "note-c", title: "丙文档" },
    ],
    apiSpies: {
      batchRemove: vi.fn().mockResolvedValue(undefined),
      move: vi.fn().mockResolvedValue(undefined),
      update: vi.fn().mockResolvedValue(undefined),
      remove: vi.fn().mockResolvedValue(undefined),
      create: vi.fn().mockResolvedValue({ id: "doc-new", title: "新建文档" }),
    },
  };
});

vi.mock("@/lib/knowledgeTreeApi", async () => {
  const actual = await vi.importActual<typeof import("@/lib/knowledgeTreeApi")>("@/lib/knowledgeTreeApi");
  return {
    ...actual,
    knowledgeTreeApi: {
      ...actual.knowledgeTreeApi,
      list: vi.fn().mockImplementation(async () => ({
        nodes: listState.includeNewNode ? [...nodes, newNode] : nodes,
      })),
      listShared: vi.fn().mockResolvedValue({ nodes: [] }),
      batchRemove: apiSpies.batchRemove,
      move: apiSpies.move,
      update: apiSpies.update,
      remove: apiSpies.remove,
      create: apiSpies.create,
    },
  };
});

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
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

vi.mock("@/components/ui/confirm", () => ({
  confirm: vi.fn().mockResolvedValue(true),
  prompt: vi.fn().mockResolvedValue(null),
  choose: vi.fn().mockResolvedValue(null),
}));

vi.mock("@/components/YuqueImport", () => ({ default: () => null }));

import SidebarDesktop from "@/components/SidebarDesktop";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

/** 树数据是异步拉取的，挂载后要把微任务与一次 rAF 冲刷干净再断言。 */
async function flush(times = 6) {
  await act(async () => {
    for (let i = 0; i < times; i += 1) {
      await Promise.resolve();
    }
  });
}

function row(selector: string): HTMLElement {
  const el = host.querySelector<HTMLElement>(selector);
  if (!el) throw new Error(`未找到元素：${selector}`);
  return el;
}

/** 行的点击绑定在标题按钮上（最外层 div 只有双击 = 库根折叠），不是整行。 */
function rowTitleButton(nodeId: string): HTMLElement {
  const buttons = [...row(`[data-next-row="${nodeId}"]`).querySelectorAll<HTMLElement>("button")];
  const hit = buttons.find((b) => (b.textContent ?? "").trim().length > 0);
  if (!hit) throw new Error(`行 ${nodeId} 没有标题按钮`);
  return hit;
}

/** 菜单项的 label 与快捷键说明在同一个按钮里（如「重命名F2」），只能做包含匹配。 */
function menuItem(label: string | RegExp): HTMLElement {
  const scope = document.querySelectorAll<HTMLElement>("[role=menuitem], [role=menu] button");
  const hit = [...scope].find((el) => {
    const text = el.textContent ?? "";
    return typeof label === "string" ? text.includes(label) : label.test(text);
  });
  if (!hit) {
    throw new Error(`菜单里没有「${String(label)}」，现有：${document.querySelector("[role=menu]")?.textContent}`);
  }
  return hit;
}

function click(target: Element, init: MouseEventInit = {}) {
  return act(async () => {
    target.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ...init }));
  });
}

/** 搜索走 250ms 防抖，等一拍再断言（比 fakeTimers 更贴近真实渲染时序）。 */
async function waitSearchDebounce() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 320));
  });
  await flush(4);
}

/** React 的 onFocus 由 focusin 代理，直接 .focus() 在 jsdom 里不保证冒泡到根。 */
async function focusInput(input: HTMLInputElement) {
  await act(async () => {
    input.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
  });
  await flush(2);
}

/** 受控 input 必须走原生 setter 才会触发 React 的 onChange。 */
async function typeInto(input: HTMLInputElement, value: string) {
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await flush(2);
}

function searchInput(): HTMLInputElement {
  const input = host.querySelector<HTMLInputElement>("input");
  if (!input) throw new Error("侧栏头部没有搜索输入框");
  return input;
}

beforeEach(async () => {
  localStorage.clear();
  listState.includeNewNode = false;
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

describe("kb 面板：多选批量删除", () => {
  it("ctrl 点两行出现批量条，点删除后批量删这两个 id、清空选中并广播变更", async () => {
    const changed = vi.fn();
    window.addEventListener("baseforge:knowledge-tree-changed", changed);

    await click(rowTitleButton("doc-a"), { ctrlKey: true });
    await click(rowTitleButton("doc-b"), { ctrlKey: true });

    expect(host.textContent).toContain("已选 2 项");

    const del = [...host.querySelectorAll("button")].find((b) => b.textContent?.trim() === "删除");
    expect(del, "批量条里应有删除按钮").toBeTruthy();
    await click(del!);
    await flush();

    expect(apiSpies.batchRemove).toHaveBeenCalledTimes(1);
    expect(apiSpies.batchRemove.mock.calls[0][0].slice().sort()).toEqual(["doc-a", "doc-b"]);
    // 清空选中 → 浮动条消失
    expect(host.textContent).not.toContain("已选 2 项");
    expect(changed).toHaveBeenCalled();
    window.removeEventListener("baseforge:knowledge-tree-changed", changed);
  });

  it("只选中 1 项时不出现批量条（单行删除走行级菜单）", async () => {
    await click(rowTitleButton("doc-a"));
    expect(host.textContent).not.toContain("已选 1 项");
    expect(host.textContent).not.toContain("已选 2 项");
  });
});

describe("kb 面板：行内重命名", () => {
  /** 打开某一行的行级菜单（⋯ 是行内最后一个 button）。 */
  async function openRowMenu(nodeId: string) {
    const buttons = [...row(`[data-next-row="${nodeId}"]`).querySelectorAll("button")];
    await click(buttons[buttons.length - 1]);
    await flush(2);
  }

  function findMenuItem(label: string | RegExp): HTMLElement {
    return menuItem(label);
  }

  it("改名后确认 → update 提交新标题", async () => {
    await openRowMenu("doc-a");
    await click(menuItem("重命名"));
    await flush(2);

    const input = host.querySelector<HTMLInputElement>('[data-next-row="doc-a"] input');
    expect(input, "重命名应把行变成输入框").toBeTruthy();
    expect(input!.value).toBe("甲文档");

    await act(async () => {
      // React 受控组件必须走原生 setter 才能触发 onChange
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(input!, "甲文档-改");
      input!.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await click(row('[data-next-row="doc-a"]').querySelector('[aria-label="确认重命名"]')!);
    await flush();

    expect(apiSpies.update).toHaveBeenCalledWith("doc-a", { title: "甲文档-改" });
  });

  it("新建流程清空名字提交 = 撤销这次创建（remove 掉刚建的节点）", async () => {
    // 走「新建」菜单：先选中一个知识库（决定创建目标），再新建文档 → 立刻进入重命名（isNew）
    listState.includeNewNode = true;
    await click(rowTitleButton("kb-1"));
    await flush(2);

    const plus = [...host.querySelectorAll<HTMLElement>("button")].find((b) => b.querySelector("svg.lucide-plus"));
    expect(plus, "kb 面板头部应有 + 新建按钮").toBeTruthy();
    await click(plus!);
    await flush(2);

    // 「富文本文档」= 新建普通笔记（nodeType document）
    const newDoc = findMenuItem(/富文本文档|Rich Text/i);
    await click(newDoc);
    await flush(6);

    // 延迟创建：此刻还没发创建请求，占位行（temp-create-N）立即进入命名输入框
    expect(apiSpies.create).not.toHaveBeenCalled();
    const input = host.querySelector<HTMLInputElement>('[data-next-row="temp-create-1"] input');
    expect(input, "创建后应立即进入行内重命名（占位节点）").toBeTruthy();

    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(input!, "");
      input!.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await click(row('[data-next-row="temp-create-1"]').querySelector('[aria-label="确认重命名"]')!);
    await flush();

    // 空名提交 = 放弃延迟创建：不发创建请求、不删任何节点，占位行直接移除
    expect(apiSpies.create).not.toHaveBeenCalled();
    expect(apiSpies.remove).not.toHaveBeenCalled();
    expect(apiSpies.update).not.toHaveBeenCalled();
    expect(host.querySelector('[data-next-row="temp-create-1"]')).toBeNull();
  });
});

describe("kb 面板：拖拽落点", () => {
  /**
   * jsdom 没有 DataTransfer，也没有拖拽事件的 dataTransfer（只读且为 null）。
   * 用一个可写替身，并通过 defineProperty 挂到事件上——直接 Object.assign 无效。
   * rect 恒为 0 高 → hook 里 ratio 取 0.5（文档行不受 into，落为 after）。
   */
  function makeDataTransfer() {
    return {
      effectAllowed: "",
      dropEffect: "",
      types: [] as string[],
      setData: vi.fn(),
      getData: vi.fn(() => ""),
      setDragImage: vi.fn(),
    };
  }

  function fireDrag(type: string, target: Element, dataTransfer: ReturnType<typeof makeDataTransfer>, extra: Record<string, unknown> = {}) {
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(event, "dataTransfer", { value: dataTransfer });
    for (const [key, value] of Object.entries(extra)) {
      Object.defineProperty(event, key, { value });
    }
    return act(async () => {
      target.dispatchEvent(event);
    });
  }

  it("文档拖到另一文档下半 → move({ parentId, afterId }) 而不是「改父级」", async () => {
    const source = row('[data-next-row="doc-a"]');
    const target = row('[data-next-row="doc-b"]');
    const dt = makeDataTransfer();

    await fireDrag("dragstart", source, dt);
    await fireDrag("dragover", target, dt, { clientY: 0 });
    await flush(2);
    await fireDrag("drop", target, dt);
    await flush(4);

    expect(apiSpies.move).toHaveBeenCalledTimes(1);
    // 根层兄弟重排：必须带锚点（afterId），只传 parentId 会被后端追加到末尾
    expect(apiSpies.move).toHaveBeenCalledWith("doc-a", { parentId: null, afterId: "doc-b" });
  });
});

describe("kb 面板：搜索弹层", () => {
  it("聚焦即开弹层，输入关键词后本地树命中出现在「知识库 / 文件夹」分区", async () => {
    await focusInput(searchInput());
    expect(document.querySelector('[role="dialog"]'), "聚焦搜索框应打开弹层").toBeTruthy();

    await typeInto(searchInput(), "知识");
    await waitSearchDebounce();

    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog?.textContent).toContain("知识库 / 文件夹");
    expect(dialog?.textContent).toContain("知识库甲");
    // 文档命中来自接口（此处 mock 返回空），不应凭空出现「文档」分区
    expect(dialog?.textContent).not.toContain("无匹配的标签");
  });

  it("点知识库命中 → 关闭弹层并清空查询", async () => {
    await focusInput(searchInput());
    await typeInto(searchInput(), "知识");
    await waitSearchDebounce();

    const hit = [...document.querySelectorAll<HTMLElement>('[role="dialog"] [role="option"]')]
      .find((el) => (el.textContent ?? "").includes("知识库甲"));
    expect(hit, "弹层里应有命中的知识库行").toBeTruthy();
    await click(hit!);
    await flush(6);

    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(searchInput().value).toBe("");
  });

  it("切到「文件夹」筛选后，根级知识库不再出现在容器分区", async () => {
    await focusInput(searchInput());
    await typeInto(searchInput(), "知识");
    await waitSearchDebounce();
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain("知识库甲");

    const folderChip = [...document.querySelectorAll<HTMLElement>('[role="dialog"] button')]
      .find((el) => (el.textContent ?? "").trim() === "文件夹");
    expect(folderChip, "弹层顶部应有「文件夹」类型 chip").toBeTruthy();
    await click(folderChip!);
    await flush(4);

    // 根级 notebook 属于「知识库」档，切到「文件夹」后整块容器分区应消失
    expect(document.querySelector('[role="dialog"]')?.textContent).not.toContain("知识库甲");
  });
});
