import type { KnowledgeTreeNode } from "@/lib/knowledgeTreeApi";
import type { KnowledgeTreeSortMode } from "@/lib/knowledgeTreeSort";

/**
 * 侧栏知识树的**数据模型**（DESIGN-AUDIT 2.1 S5a）。
 *
 * 这些函数原本躺在 `SidebarDesktop.tsx`（4263 行）的第 192–382 行，与 64 个 `useState` 混在
 * 一起。它们本身**零 React 依赖、零闭包捕获**，只是"给定节点数组，算出该显示哪些行"——
 * 搬出来后可以直接单测，而在此之前树的行序与拖拽落点正确性**一条测试都没有**。
 *
 * 边界：这里只放纯数据计算。任何返回 JSX 的东西（`fileIconFor` / `trashTypeIcon` /
 * `PanelSection`）都不进本文件。
 */

/** 搜索筛选范围（头部漏斗）：限制搜索结果的类型；收藏/标签 = 只在已收藏/已加标签的文档里搜 */
export type FilterScope = "all" | "notebook" | "document" | "folder" | "favorite" | "tag";
export const FILTER_SCOPE_VALUES: FilterScope[] = ["all", "notebook", "document", "folder", "favorite", "tag"];
/** 搜索结果面板内置的类型筛选（chips） */
/** label 存 i18n key，渲染处 t(label)。 */
export const FILTER_SCOPE_OPTIONS: Array<{ value: FilterScope; labelKey: string }> = [
  { value: "all", labelKey: "sidebarShareUi.scopeAll" },
  { value: "notebook", labelKey: "sidebarShareUi.scopeNotebook" },
  { value: "document", labelKey: "sidebarShareUi.scopeDocument" },
  { value: "folder", labelKey: "sidebarShareUi.scopeFolder" },
  { value: "favorite", labelKey: "sidebarShareUi.scopeFavorite" },
  { value: "tag", labelKey: "sidebarShareUi.scopeTag" },
];

/** 区段顺序（可拖拽排序，持久化到 localStorage）。收藏作为知识库面板的一个区段（功能太少，不设独立面板） */
export type SectionId = "kb" | "tags" | "editors" | "star";
export const SECTION_ORDER_KEY = "baseforge-next-sidebar-sections";
/** 区段排序拖拽专用 dataTransfer 类型：与知识树行拖拽（text/plain）区分，互不误触。 */
export const SECTION_DRAG_TYPE = "application/x-baseforge-sidebar-section";
/** 区段全集（同时也是缺失区段的补位顺序）。 */
export const SECTION_IDS: SectionId[] = ["kb", "tags", "editors", "star"];

/**
 * 区段顺序归一化：过滤脏数据、补齐缺失区段。
 * 归一是必须的——localStorage 里的旧顺序只有三个区段（收藏是后加的），
 * 直接拿它算插入下标会 indexOf("star") === -1，落点被算成 0（跑到最上方）。
 */
export function normalizeSectionOrder(order: readonly SectionId[]): SectionId[] {
  const valid = order.filter((id) => SECTION_IDS.includes(id));
  for (const id of SECTION_IDS) if (!valid.includes(id)) valid.push(id);
  return valid;
}

export type ExpandedSet = Set<string>;

export interface FlatRow {
  node: KnowledgeTreeNode;
  depth: number;
  hasChildren: boolean;
  expanded: boolean;
  ancestorIds: string[];
}

/** 折叠全部按钮的图标态：全部折叠中（可展开）↔ 全部展开中（可折叠） */
export function isAnyFolderExpanded(nodes: KnowledgeTreeNode[], expanded: ExpandedSet): boolean {
  return nodes.some(
    (n) => !n.isDeleted && n.nodeType === "folder" && expanded.has(n.id),
  );
}

export function buildChildrenMap(nodes: KnowledgeTreeNode[], sortMode?: KnowledgeTreeSortMode) {
  const children = new Map<string | null, KnowledgeTreeNode[]>();
  for (const node of nodes) {
    const key = node.parentId ?? null;
    const list = children.get(key);
    if (list) list.push(node);
    else children.set(key, [node]);
  }
  for (const list of children.values()) {
    const byManual = (a: KnowledgeTreeNode, b: KnowledgeTreeNode) =>
      a.sortOrder - b.sortOrder || a.title.localeCompare(b.title);
    switch (sortMode) {
      case "title-asc": list.sort((a, b) => a.title.localeCompare(b.title)); break;
      case "title-desc": list.sort((a, b) => b.title.localeCompare(a.title)); break;
      case "updated-desc": list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)); break;
      case "created-desc": list.sort((a, b) => b.createdAt.localeCompare(a.createdAt)); break;
      default: list.sort(byManual);
    }
  }
  return children;
}

/** 根级知识库节点（无父级 + notebook 资源）：只能在根层内重排，不能被拖入其它库/文件夹。 */
export function isRootNotebookNode(node: KnowledgeTreeNode): boolean {
  return node.parentId === null && node.resourceType === "notebook";
}

/**
 * 拖拽落点的本地乐观重排：与后端 move 的锚点语义保持一致——
 * 把源节点挂到目标父级下，再把该父级兄弟按 0..n-1 重新编号（无锚点 = 落到末尾）。
 *
 * 为什么要本地先算：松手到 reload 回来之间有一次网络往返，树在这段时间里仍然
 * 按旧顺序渲染（拖拽期间不做预演重排），表现为"松手后先弹回旧位置、稍后再跳到新位置"。
 * 本地按同一套规则先摆好，reload 回来的服务端顺序与之一致，就不会再跳。
 */
export function applyOptimisticMove(
  nodes: KnowledgeTreeNode[],
  sourceId: string,
  parentId: string | null,
  anchor: { id: string; position: "before" | "after" } | null,
): KnowledgeTreeNode[] {
  const source = nodes.find((node) => node.id === sourceId);
  if (!source) return nodes;
  const siblings = nodes
    .filter((node) => !node.isDeleted && node.id !== sourceId && (node.parentId ?? null) === parentId)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.title.localeCompare(b.title));
  const anchorIndex = anchor ? siblings.findIndex((node) => node.id === anchor.id) : -1;
  const insertIndex = anchor && anchorIndex >= 0
    ? (anchor.position === "before" ? anchorIndex : anchorIndex + 1)
    : siblings.length;
  const ordered = [
    ...siblings.slice(0, insertIndex),
    source,
    ...siblings.slice(insertIndex),
  ];
  const nextSort = new Map(ordered.map((node, index) => [node.id, index] as const));
  return nodes.map((node) => {
    const sortOrder = nextSort.get(node.id);
    const nextParentId = node.id === sourceId ? parentId : node.parentId;
    if (sortOrder === undefined) {
      return nextParentId === node.parentId ? node : { ...node, parentId: nextParentId };
    }
    if (sortOrder === node.sortOrder && nextParentId === node.parentId) return node;
    return { ...node, parentId: nextParentId, sortOrder };
  });
}

/**
 * 可见性引擎（brief 4.3）。头部筛选（FilterScope）只作用于搜索弹层，不再生效于树。
 * @param focusRootId 专注模式根节点 id；非空时只遍历该子树。
 */
export function buildRows(
  nodes: KnowledgeTreeNode[],
  expanded: ExpandedSet,
  query: string,
  focusRootId: string | null,
): FlatRow[] {
  const children = buildChildrenMap(nodes);
  const keyword = query.trim().toLowerCase();
  const searching = keyword.length > 0;

  const matchesKeyword = (node: KnowledgeTreeNode): boolean =>
    !searching || node.title.toLowerCase().includes(keyword);

  const rows: FlatRow[] = [];

  const walk = (parentId: string | null, depth: number, ancestorIds: string[]) => {
    const list = children.get(parentId) ?? [];
    for (const node of list) {
      if (node.isDeleted) continue;
      const kids = children.get(node.id) ?? [];
      const hasChildren = kids.length > 0;
      const isExpanded = expanded.has(node.id);

      if (searching) {
        // 搜索：忽略折叠态，自身或后代命中即显示，路径自动展开
        const subtreeHit = matchesKeyword(node);
        const descendantHit = subtreeHasMatch(node.id, children, keyword);
        if (!subtreeHit && !descendantHit) continue;
        rows.push({ node, depth, hasChildren, expanded: true, ancestorIds });
        walk(node.id, depth + 1, [...ancestorIds, node.id]);
        continue;
      }

      rows.push({ node, depth, hasChildren, expanded: isExpanded, ancestorIds });
      if (isExpanded) walk(node.id, depth + 1, [...ancestorIds, node.id]);
    }
  };

  if (focusRootId) {
    const focusRoot = nodes.find((n) => n.id === focusRootId && !n.isDeleted);
    if (focusRoot) {
      // 进入态不重复渲染库根行（顶部横幅已显示库名 + 返回），直接铺开子节点，
      // depth 从 0 起——否则会出现「← 某库」与「⌄ 某库」两行同一个库。
      walk(focusRoot.id, 0, [focusRoot.id]);
    }
  } else {
    walk(null, 0, []);
  }

  return rows;
}

/** 子树内是否存在关键词匹配节点（用于搜索命中路径保留）。 */
export function subtreeHasMatch(
  nodeId: string,
  children: Map<string | null, KnowledgeTreeNode[]>,
  keyword: string,
): boolean {
  const k = keyword.trim().toLowerCase();
  const stack = [...(children.get(nodeId) ?? [])];
  while (stack.length) {
    const cur = stack.pop()!;
    if (cur.isDeleted) continue;
    if (k && cur.title.toLowerCase().includes(k)) return true;
    stack.push(...(children.get(cur.id) ?? []));
  }
  return false;
}
