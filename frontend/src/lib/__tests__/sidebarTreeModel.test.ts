import { describe, expect, it } from "vitest";

import type { KnowledgeTreeNode } from "@/lib/knowledgeTreeApi";
import {
  applyOptimisticMove,
  buildChildrenMap,
  buildRows,
  isAnyFolderExpanded,
  isRootNotebookNode,
  normalizeSectionOrder,
  subtreeHasMatch,
  type SectionId,
} from "@/lib/sidebarTreeModel";

/**
 * 树模型的单测（DESIGN-AUDIT 2.1 S5a）。
 *
 * 这三个函数决定"侧栏里哪一行出现在哪、拖完落到哪、搜索命中保不保留父级"，
 * 是 4263 行 SidebarDesktop 里**唯一可以脱离 React 验证**的正确性核心。
 * 搬迁前它们一条测试都没有——拖拽落点错了只能靠肉眼发现。
 */

let seq = 0;
function node(partial: Partial<KnowledgeTreeNode> & { id: string; title: string }): KnowledgeTreeNode {
  seq += 1;
  return {
    userId: "u1",
    workspaceId: null,
    scopeKey: "personal",
    parentId: null,
    nodeType: "note",
    resourceType: "note",
    resourceId: partial.id,
    sortOrder: seq,
    isExpanded: 0,
    isDeleted: 0,
    childCount: 0,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...partial,
    // access 与本模型的任何计算无关，测试里给一个占位即可
    access: { nodeId: partial.id, rolePreset: "owner", source: "owner", sourceNodeId: null, capabilities: {} } as never,
  } as KnowledgeTreeNode;
}

function folder(id: string, title: string, parentId: string | null = null, sortOrder = 0) {
  return node({ id, title, parentId, sortOrder, nodeType: "folder", resourceType: "notebook" });
}

describe("buildRows", () => {
  const nodes = [
    node({ id: "kb1", title: "知识库 A", nodeType: "folder", resourceType: "notebook", sortOrder: 0 }),
    node({ id: "f1", title: "文件夹 1", parentId: "kb1", nodeType: "folder", resourceType: "notebook", sortOrder: 0 }),
    node({ id: "n1", title: "文档 1", parentId: "f1", sortOrder: 0 }),
    // 文档 2 故意用更小的 sortOrder，验证父级内排序真的生效
    node({ id: "n2", title: "文档 2", parentId: "kb1", sortOrder: -1 }),
  ];

  it("折叠时只铺根层，展开后按 depth 逐层展开", () => {
    const collapsed = buildRows(nodes, new Set(), "", null);
    // 全折叠 = 只剩根层一行；库内的文档不会因为"在根下一层"就被放出来
    expect(collapsed.map((r) => [r.node.id, r.depth])).toEqual([["kb1", 0]]);
    // 有子节点但折叠 → hasChildren=true / expanded=false（决定折叠箭头）
    expect(collapsed[0].hasChildren).toBe(true);
    expect(collapsed[0].expanded).toBe(false);

    // 只展开库：库内按 sortOrder 排（n2 的 sortOrder=-1，排在 f1 之前）
    const halfOpen = buildRows(nodes, new Set(["kb1"]), "", null);
    expect(halfOpen.map((r) => [r.node.id, r.depth])).toEqual([
      ["kb1", 0],
      ["n2", 1],
      ["f1", 1],
    ]);

    const expanded = buildRows(nodes, new Set(["kb1", "f1"]), "", null);
    expect(expanded.map((r) => [r.node.id, r.depth])).toEqual([
      ["kb1", 0],
      ["n2", 1],
      ["f1", 1],
      ["n1", 2],
    ]);
    // 深层节点的祖先链完整（拖拽落点判定要用）
    expect(expanded[3].ancestorIds).toEqual(["kb1", "f1"]);
  });

  it("已删除节点不出现，也不占用 depth", () => {
    const withDeleted = [...nodes, node({ id: "x", title: "已删除", parentId: "kb1", isDeleted: 1 })];
    const rows = buildRows(withDeleted, new Set(["kb1", "f1"]), "", null);
    expect(rows.map((r) => r.node.id)).not.toContain("x");
  });

  it("搜索时忽略折叠态，命中节点与它的祖先链都显示", () => {
    // 深层命中也必须把父级带出来，否则结果会"凭空出现在根层"
    const rows = buildRows(nodes, new Set(), "文档 1", null);
    expect(rows.map((r) => [r.node.id, r.depth])).toEqual([
      ["kb1", 0],
      ["f1", 1],
      ["n1", 2],
    ]);
    // 搜索态下所有保留行都视为展开
    expect(rows.every((r) => r.expanded)).toBe(true);
  });

  it("搜索时无命中的分支整支消失", () => {
    const rows = buildRows(nodes, new Set(), "不存在的关键词", null);
    expect(rows).toEqual([]);
  });

  it("专注模式只铺该子树的子节点，且不重复渲染根行", () => {
    const rows = buildRows(nodes, new Set(["f1"]), "", "kb1");
    expect(rows[0].node.id).toBe("n2");
    expect(rows.every((r) => r.node.id !== "kb1")).toBe(true);
  });
});

describe("applyOptimisticMove", () => {
  const base = [
    folder("kb1", "知识库 A", null, 0),
    node({ id: "a", title: "A", parentId: "kb1", sortOrder: 0 }),
    node({ id: "b", title: "B", parentId: "kb1", sortOrder: 1 }),
    node({ id: "c", title: "C", parentId: "kb1", sortOrder: 2 }),
  ];
  const byId = (nodes: KnowledgeTreeNode[]) => new Map(nodes.map((n) => [n.id, n]));

  it("无锚点 = 落到目标父级末尾，并把兄弟按 0..n-1 重编号", () => {
    const next = byId(applyOptimisticMove(base, "c", "kb1", null));
    expect(next.get("c")!.sortOrder).toBe(2);
    expect([next.get("a")!.sortOrder, next.get("b")!.sortOrder, next.get("c")!.sortOrder]).toEqual([0, 1, 2]);

    // 把 a 拖到末尾
    const moved = byId(applyOptimisticMove(base, "a", "kb1", null));
    expect(moved.get("a")!.sortOrder).toBe(2);
    expect([moved.get("b")!.sortOrder, moved.get("c")!.sortOrder]).toEqual([0, 1]);
  });

  it("before / after 锚点决定插入位置", () => {
    const before = byId(applyOptimisticMove(base, "c", "kb1", { id: "a", position: "before" }));
    expect(before.get("c")!.sortOrder).toBe(0);
    expect(before.get("a")!.sortOrder).toBe(1);

    const after = byId(applyOptimisticMove(base, "a", "kb1", { id: "c", position: "after" }));
    expect(after.get("a")!.sortOrder).toBe(2);
  });

  it("换父级时同时改 parentId", () => {
    const nodes = [...base, folder("kb2", "知识库 B", null, 1)];
    const next = byId(applyOptimisticMove(nodes, "b", "kb2", null));
    expect(next.get("b")!.parentId).toBe("kb2");
    // 新父级下只有它一个，编号从 0 开始
    expect(next.get("b")!.sortOrder).toBe(0);
    // 原父级**不**跟着重编号（0, 2 留着空洞）。这不影响显示——树只按 sortOrder 值排序，
    // 后端 move 回来会重新编号。这条断言的意义是锁住"跨父级移动只动目标父级"这个语义，
    // 免得以后有人"顺手"把旧父级也重排一遍，反而与服务端锚点语义打架。
    expect([next.get("a")!.sortOrder, next.get("c")!.sortOrder]).toEqual([0, 2]);
  });

  it("锚点不存在（列表被并发改过）时退回末尾，不抛错", () => {
    const next = byId(applyOptimisticMove(base, "a", "kb1", { id: "已消失", position: "before" }));
    expect(next.get("a")!.sortOrder).toBe(2);
  });

  it("源节点不存在时原样返回（不产生新数组）", () => {
    expect(applyOptimisticMove(base, "不存在", "kb1", null)).toBe(base);
  });

  it("顺序没变时复用原对象（避免无意义重渲染）", () => {
    const same = applyOptimisticMove(base, "a", "kb1", { id: "b", position: "before" });
    expect(same[1]).toBe(base[1]);
  });
});

describe("subtreeHasMatch", () => {
  const children = buildChildrenMap([
    folder("kb1", "知识库"),
    folder("f1", "文件夹", "kb1"),
    node({ id: "deep", title: "深处的周报", parentId: "f1" }),
  ]);

  it("命中在深层子节点时返回 true（父级要保留）", () => {
    expect(subtreeHasMatch("kb1", children, "周报")).toBe(true);
  });

  it("无命中返回 false", () => {
    expect(subtreeHasMatch("kb1", children, "月报")).toBe(false);
  });

  it("忽略大小写与首尾空格", () => {
    const en = buildChildrenMap([folder("kb", "KB"), node({ id: "x", title: "Weekly Report", parentId: "kb" })]);
    expect(subtreeHasMatch("kb", en, "  weekly ")).toBe(true);
  });
});

describe("其他纯工具", () => {
  it("normalizeSectionOrder 过滤脏数据并补齐缺失区段（旧 localStorage 只有三个区段）", () => {
    // 旧数据没有 star：直接 indexOf 会得到 -1，落点被算到最上方
    expect(normalizeSectionOrder(["kb", "tags", "editors"] as SectionId[])).toEqual(["kb", "tags", "editors", "star"]);
    expect(normalizeSectionOrder(["star", "脏数据", "kb"] as SectionId[])).toEqual(["star", "kb", "tags", "editors"]);
    expect(normalizeSectionOrder([])).toEqual(["kb", "tags", "editors", "star"]);
  });

  it("isAnyFolderExpanded 只看未删除的文件夹", () => {
    const nodes = [folder("f1", "F"), node({ id: "n", title: "N" })];
    expect(isAnyFolderExpanded(nodes, new Set(["f1"]))).toBe(true);
    expect(isAnyFolderExpanded(nodes, new Set(["n"]))).toBe(false);
    expect(isAnyFolderExpanded([{ ...folder("f2", "F2"), isDeleted: 1 }], new Set(["f2"]))).toBe(false);
  });

  it("isRootNotebookNode 只认根层 notebook 资源（决定能不能被拖进别的库）", () => {
    expect(isRootNotebookNode(folder("kb1", "KB"))).toBe(true);
    expect(isRootNotebookNode(folder("f1", "F", "kb1"))).toBe(false);
    expect(isRootNotebookNode(node({ id: "n", title: "N" }))).toBe(false);
  });
});
