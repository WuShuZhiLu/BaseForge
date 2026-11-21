import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { reportPanelCount } from "@/lib/sidebarPanelCounts";
import {
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsDown,
  ChevronsUp,
  CircleAlert,
  Cloud,
  CloudDownload,
  Folder,
  Loader2,
  LockKeyhole,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Search,
  SplitSquareHorizontal,
  SplitSquareVertical,
  Star,
  Trash2,
  TreePine,
  X,
} from "lucide-react";

import FolderPasswordDialog from "@/components/FolderPasswordDialog";
import NoteColorMarkBar from "@/components/NoteColorMarkBar";
import {
  KnowledgeTreeBatchMovePanel,
  KnowledgeTreeBatchToolbar,
} from "@/components/KnowledgeTreeBatchActions";
import KnowledgeTreeDropdownMenu from "@/components/KnowledgeTreeDropdownMenu";
import KnowledgeSearchScopeMenuButton from "@/components/KnowledgeSearchScopeMenuButton";
import KnowledgeSearchScopeSwitch from "@/components/KnowledgeSearchScopeSwitch";
import YuqueImport from "@/components/YuqueImport";
import KnowledgeTreeNodeMenu from "@/components/KnowledgeTreeNodeMenu";
import KnowledgeTreePermissionsDialog from "@/components/KnowledgeTreePermissionsDialog";
import {
  importMarkdownIntoKnowledgeTree,
  importMarkdownZipIntoKnowledgeTree,
  importWeChatArticleIntoKnowledgeTree,
  importPdfIntoKnowledgeTree,
  importExcelIntoKnowledgeTree,
  importWordIntoKnowledgeTree,
  importWordOriginalIntoKnowledgeTree,
} from "@/components/knowledgeTreeImport";
import { choose, confirm, prompt } from "@/components/ui/confirm";
import { useContextMenu } from "@/hooks/useContextMenu";
import { api } from "@/lib/api";
import { affectedKnowledgeNoteIds } from "@/lib/knowledgeTreeDeleteReconcile";
import { useSidebarTextStyle } from "@/hooks/useSidebarTextStyle";
import { isActiveKnowledgeTreeDocument } from "@/lib/knowledgeTreeModel";
import { useRemoteLinkedNoteIds } from "@/lib/remoteNoteSync";
import { useMobileSidebarControlsCollapsed } from "@/hooks/useMobileSidebarControlsCollapsed";
import {
  knowledgeTreeRangeSelection,
  topLevelSelectedKnowledgeNodes,
} from "@/lib/knowledgeTreeMultiSelect";
import {
  defaultInlineCreateTitle,
  normalizeInlineCreateTitle,
  type KnowledgeTreeInlineCreateKind,
  type KnowledgeTreeInlineDraft,
} from "@/lib/knowledgeTreeInlineCreate";
import {
  loadMobileKnowledgeTreeRecentEntries,
  saveMobileKnowledgeTreeRecentEntries,
  upsertMobileKnowledgeTreeRecentEntry,
} from "@/lib/mobileKnowledgeTree";
import {
  knowledgeTreeApi,
  type KnowledgeTreeNode,
} from "@/lib/knowledgeTreeApi";
import { loadKnowledgeTreeOnEntry } from "@/lib/knowledgeTreeInitialLoad";
import { noteTemplatesApi } from "@/lib/noteTemplatesApi";
import { getCurrentMindMapAppId, pushMindMapAppPath, subscribeMindMapAppPath } from "@/lib/mindMapDeepLink";
import { pushSheetAppPath } from "@/lib/sheetDeepLink";
import {
  getKnowledgeTreeExpansionScope,
  getKnowledgeTreeExpansionSnapshot,
  initializeKnowledgeTreeExpansion,
  saveKnowledgeTreeExpansion,
  subscribeKnowledgeTreeExpansion,
} from "@/lib/knowledgeTreeExpansion";
import {
  forgetUnlockedFolder,
  hideLockedFolderDescendants,
  isFolderUnlocked,
  KNOWLEDGE_TREE_PASSWORD_SESSION_CHANGED_EVENT,
  loadUnlockedFolderIds,
  rememberUnlockedFolder,
} from "@/lib/knowledgeTreePassword";
import {
  buildFirstLevelNoteCounts,
  countOwnedNotes,
} from "@/lib/knowledgeTreeStats";
import { toast } from "@/lib/toast";
import {
  compareKnowledgeTreeFolderPriority,
  KNOWLEDGE_TREE_SORT_OPTIONS,
  loadKnowledgeTreeSortMode,
  planKnowledgeTreeSiblingReorder,
  resolveKnowledgeTreeDropPlacement,
  saveKnowledgeTreeSortMode,
  type KnowledgeTreeDropPlacement,
  type KnowledgeTreeSiblingDropPlacement,
} from "@/lib/knowledgeTreeSort";
import {
  detectNoteWorkspaceSurface,
  usesThreeColumnFolderNavigation,
  type NoteWorkspaceLayoutMode,
} from "@/lib/noteWorkspaceLayout";
import {
  KNOWLEDGE_TREE_OPEN_FOLDER_EVENT,
  type KnowledgeTreeOpenFolderDetail,
} from "@/lib/threeColumnFolderContents";
import { cn } from "@/lib/utils";
import {
  filterKnowledgeTreeNodes,
  isSharedRoot,
} from "@/lib/sharedKnowledgeTree";
import {
  KNOWLEDGE_TREE_CLEAR_SEARCH_EVENT,
  revealCreatedKnowledgeTreeNote,
  type KnowledgeTreeClearSearchDetail,
} from "@/lib/knowledgeTreeCreateVisibility";
import { useApp, useAppActions } from "@/store/AppContext";
import { NodeIcon, NodeKindIcon } from "@/lib/nodeIcons";

export const FOCUS_KNOWLEDGE_TREE_EVENT = "baseforge:focus-knowledge-tree";
export const KNOWLEDGE_TREE_CHANGED_EVENT = "baseforge:knowledge-tree-changed";
const DESKTOP_COMPACT_TOOLBAR_WIDTH = 280;

/** 排序选项的展示文案由 lib 里的常量提供中文 label，渲染处改用 key 取翻译。 */
const TREE_SORT_LABEL_KEYS: Record<string, string> = {
  manual: "treeUi.sortManual",
  "title-asc": "treeUi.sortTitleAsc",
  "title-desc": "treeUi.sortTitleDesc",
  "updated-desc": "treeUi.sortUpdatedDesc",
  "created-desc": "treeUi.sortCreatedDesc",
};

function buildChildren(nodes: KnowledgeTreeNode[]) {
  const result = new Map<string | null, KnowledgeTreeNode[]>();
  for (const node of nodes) {
    const siblings = result.get(node.parentId) || [];
    siblings.push(node);
    result.set(node.parentId, siblings);
  }
  for (const siblings of result.values()) {
    siblings.sort((a, b) => (
      compareKnowledgeTreeFolderPriority(a, b)
      || a.sortOrder - b.sortOrder
      || a.title.localeCompare(b.title)
      || a.id.localeCompare(b.id)
    ));
  }
  return result;
}

function nodeIcon(node: KnowledgeTreeNode) {
  return <NodeIcon node={node} size={15} />;
}

function draftIcon(kind: KnowledgeTreeInlineCreateKind) {
  return <NodeKindIcon kind={kind} size={15} />;
}

function descendantsOf(nodeId: string, children: Map<string | null, KnowledgeTreeNode[]>) {
  const result = new Set<string>();
  const visit = (parentId: string) => {
    for (const child of children.get(parentId) || []) {
      if (result.has(child.id)) continue;
      result.add(child.id);
      visit(child.id);
    }
  };
  visit(nodeId);
  return result;
}

function emitTreeChanged(reason: string) {
  window.dispatchEvent(new CustomEvent(KNOWLEDGE_TREE_CHANGED_EVENT, { detail: { reason } }));
}

function useActiveSidebarSurface(variant: "desktop" | "mobile") {
  const mediaQuery = variant === "desktop" ? "(min-width: 768px)" : "(max-width: 767px)";
  const [active, setActive] = useState(() =>
    typeof window === "undefined" ? variant === "desktop" : window.matchMedia(mediaQuery).matches,
  );

  useEffect(() => {
    const media = window.matchMedia(mediaQuery);
    const update = () => setActive(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [mediaQuery]);

  return active;
}

function MovePanel({
  node,
  nodes,
  children,
  onMoved,
  onClose,
}: {
  node: KnowledgeTreeNode;
  nodes: KnowledgeTreeNode[];
  children: Map<string | null, KnowledgeTreeNode[]>;
  onMoved: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const blocked = useMemo(() => {
    const result = descendantsOf(node.id, children);
    result.add(node.id);
    return result;
  }, [children, node.id]);
  const candidates = nodes.filter((candidate) =>
    !blocked.has(candidate.id)
    && candidate.access.capabilities.canCreate
    && (node.sharedRootId
      ? candidate.sharedRootId === node.sharedRootId
      : !candidate.sharedRootId),
  );
  const allowRoot = !node.sharedRootId;

  const move = async (parentId: string | null) => {
    if ((node.parentId ?? null) === parentId) {
      onClose();
      return;
    }
    try {
      await knowledgeTreeApi.move(node.id, { parentId });
      emitTreeChanged("node-moved");
      toast.success(t("treeUi.moved"));
      onMoved();
      onClose();
    } catch (error: any) {
      toast.error(error?.message || t("treeUi.moveFailed"));
    }
  };

  return (
    <div className="absolute inset-0 z-[220] flex flex-col bg-app-sidebar">
      <header className="flex h-11 items-center gap-2 border-b border-app-border px-3">
        <Folder size={16} className="text-amber-500" />
        <div className="min-w-0 flex-1 truncate text-sm font-semibold text-tx-primary">{t("treeUi.movePanelTitle", { title: node.title })}</div>
        <button type="button" onClick={onClose} className="rounded-md p-1.5 text-tx-tertiary hover:bg-app-hover" aria-label={t("treeUi.closeMovePanel")}><X size={16} /></button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {allowRoot && (
          <button
            type="button"
            disabled={node.parentId === null}
            onClick={() => void move(null)}
            className="mb-1 flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm text-tx-secondary hover:bg-app-hover hover:text-tx-primary disabled:cursor-not-allowed disabled:opacity-40"
          >
            <TreePine size={14} className="text-accent-primary" /><span className="truncate">{t("treeUi.rootFolder")}</span>
          </button>
        )}
        {candidates.map((candidate) => (
          <button key={candidate.id} type="button" onClick={() => void move(candidate.id)} className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm text-tx-secondary hover:bg-app-hover hover:text-tx-primary">
            {nodeIcon(candidate)}<span className="truncate">{candidate.title}</span>
          </button>
        ))}
        {candidates.length === 0 && node.parentId === null && <p className="py-10 text-center text-xs text-tx-tertiary">{t("treeUi.noMoveTargets")}</p>}
      </div>
    </div>
  );
}

export interface KnowledgeTreePanelProps {
  variant?: "desktop" | "mobile";
  className?: string;
  createRequest?: KnowledgeTreeInlineCreateRequest;
  importRequest?: KnowledgeTreeImportRequest;
  templateCreateRequest?: KnowledgeTreeTemplateCreateRequest;
  showAllNotesToolbar?: boolean;
  layoutMode?: NoteWorkspaceLayoutMode;
}

export interface KnowledgeTreeInlineCreateRequest {
  requestId: number;
  parentId: string | null;
  kind: KnowledgeTreeInlineCreateKind;
}

export interface KnowledgeTreeImportRequest {
  requestId: number;
  parentId: string | null;
  kind: "markdown" | "markdown-zip" | "word" | "word-original" | "excel" | "pdf" | "wechat" | "yuque";
}

export interface KnowledgeTreeTemplateCreateRequest {
  requestId: number;
  parentId: string | null;
  templateId: string;
  onCompleted: () => void;
  onFailed: (error: Error) => void;
}

export function KnowledgeTreePanel({
  variant = "desktop",
  className,
  createRequest,
  importRequest,
  templateCreateRequest,
  showAllNotesToolbar = true,
  /** 面板框架（侧栏面板容器）挂载时置 true：隐藏内部动作组（展开/收起、＋、刷新），
   *  避免与面板头的 ＋ / ⋯ 重复；功能入口保留在面板头（⋯ 里有全部展开/全部折叠/刷新）。 */
  layoutMode = "standard",
}: KnowledgeTreePanelProps) {
  const { state } = useApp();
  const { t } = useTranslation();
  const actions = useAppActions();
  const threeColumnFolderNavigation = usesThreeColumnFolderNavigation({
    mode: layoutMode,
    noteListCollapsed: state.noteListCollapsed,
    desktopSurface: variant === "desktop",
  });
  const [workspaceSurface] = useState(() => detectNoteWorkspaceSurface());
  const surfaceActive = useActiveSidebarSurface(variant);
  const rootRef = useRef<HTMLElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const draftInputRef = useRef<HTMLInputElement>(null);
  const handledCreateRequestRef = useRef<number | null>(null);
  const handledImportRequestRef = useRef<number | null>(null);
  const handledTemplateCreateRequestRef = useRef<number | null>(null);
  const mobileActionsButtonRef = useRef<HTMLButtonElement>(null);
  const [nodes, setNodes] = useState<KnowledgeTreeNode[]>([]);
  // 当前打开的导图（用于树里的激活态判定，见 isActiveKnowledgeTreeDocument）。
  const activeMindMapId = useSyncExternalStore(subscribeMindMapAppPath, getCurrentMindMapAppId, () => null);
  // 移动端侧栏控件折叠（与 SidebarMobile 的折叠按钮联动）。
  const mobileControlsCollapsed = useMobileSidebarControlsCollapsed()[0];
  const controlsCollapsed = variant === "mobile" && mobileControlsCollapsed;
  const [sidebarTextStyle] = useSidebarTextStyle();
  const classicText = sidebarTextStyle === "classic";
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sharedLoadError, setSharedLoadError] = useState<string | null>(null);
  const [query, setQuery] = useState(() => state.viewMode === "search" ? state.searchQuery : "");
  const [draft, setDraft] = useState<KnowledgeTreeInlineDraft | null>(null);
  const [permissionsNode, setPermissionsNode] = useState<KnowledgeTreeNode | null>(null);
  const [movingNode, setMovingNode] = useState<KnowledgeTreeNode | null>(null);
  const [batchMoving, setBatchMoving] = useState(false);
  const [selectedNodeIds, setSelectedNodeIds] = useState<Set<string>>(() => new Set());
  const [multiSelectMode, setMultiSelectMode] = useState(false);
  const [unlockedFolderIds, setUnlockedFolderIds] = useState<Set<string>>(() => loadUnlockedFolderIds());
  const [passwordDialog, setPasswordDialog] = useState<{ node: KnowledgeTreeNode; mode: "unlock" | "manage" } | null>(null);
  const [yuqueImportNotebookId, setYuqueImportNotebookId] = useState<string | null>(null);
  const [pendingFolderAction, setPendingFolderAction] = useState<{
    nodeId: string;
    action: "select" | "toggle";
  } | null>(null);
  const [mobileActionsOpen, setMobileActionsOpen] = useState(false);
  const [compactDesktopToolbar, setCompactDesktopToolbar] = useState(false);
  // B-4 浏览所有导图：导图归一后是 contentFormat="mindmap" 的笔记节点，按格式过滤展示。
  const [mindmapBrowseOpen, setMindmapBrowseOpen] = useState(false);
  const [treeDropTarget, setTreeDropTarget] = useState<{
    nodeId: string;
    placement: KnowledgeTreeDropPlacement;
  } | null>(null);
  const draggedTreeNodeIdRef = useRef<string | null>(null);
  const selectionAnchorRef = useRef<string | null>(null);
  const { menu, menuRef, openMenu, openMenuAt, closeMenu } = useContextMenu();
  const longPressRef = useRef<{ timer: ReturnType<typeof setTimeout>; x: number; y: number } | null>(null);
  const menuNode = menu.targetId ? nodes.find((candidate) => candidate.id === menu.targetId) || null : null;
  const expansionScope = getKnowledgeTreeExpansionScope();
  const subscribeExpansion = useCallback(
    (listener: () => void) => subscribeKnowledgeTreeExpansion(expansionScope, listener),
    [expansionScope],
  );
  const readExpansion = useCallback(
    () => getKnowledgeTreeExpansionSnapshot(expansionScope),
    [expansionScope],
  );
  const expansionSnapshot = useSyncExternalStore(subscribeExpansion, readExpansion, readExpansion);
  const expanded = useMemo(() => new Set(expansionSnapshot.expandedNodeIds), [expansionSnapshot]);

  const setNodeExpanded = useCallback((nodeId: string, opening: boolean) => {
    const next = new Set(getKnowledgeTreeExpansionSnapshot(expansionScope).expandedNodeIds);
    if (opening) next.add(nodeId); else next.delete(nodeId);
    saveKnowledgeTreeExpansion(expansionScope, next);
  }, [expansionScope]);

  const reload = useCallback(async (onEntry = false) => {
    const requestExpansionScope = getKnowledgeTreeExpansionScope();
    setLoading(true);
    setError(null);
    try {
      const load = async () => {
        const [ownedResult, sharedResult] = await Promise.allSettled([
          knowledgeTreeApi.list(),
          knowledgeTreeApi.listShared(),
        ]);
        if (ownedResult.status === "rejected") throw ownedResult.reason;
        return [ownedResult.value, sharedResult] as const;
      };
      const [owned, sharedResult] = onEntry ? await loadKnowledgeTreeOnEntry(load) : await load();
      const shared = sharedResult.status === "fulfilled" ? sharedResult.value.nodes : [];
      setSharedLoadError(
        sharedResult.status === "rejected"
          ? sharedResult.reason?.message || t("treeUi.sharedLoadFailed")
          : null,
      );
      const merged = Array.from(
        new Map([...owned.nodes, ...shared].map((node) => [node.id, node])).values(),
      );
      if (requestExpansionScope !== getKnowledgeTreeExpansionScope()) return;
      const expandableNodeIds = new Set(
        merged
          .filter((node) => node.nodeType === "folder" || node.childCount > 0)
          .map((node) => node.id),
      );
      setNodes(merged);
      // 知识库默认全折叠：服务端的 isExpanded 只作为节点元数据，
      // 不再用于首次展开，避免每次打开应用都自动摊开根层文件夹。
      initializeKnowledgeTreeExpansion(
        requestExpansionScope,
        [],
        expandableNodeIds,
        sharedResult.status === "fulfilled",
      );
    } catch (requestError: any) {
      setError(requestError?.message || t("treeUi.treeLoadFailed"));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    if (surfaceActive) void reload(true);
  }, [reload, surfaceActive]);

  useEffect(() => {
    if (variant !== "desktop" || workspaceSurface === "web") {
      setCompactDesktopToolbar(false);
      return;
    }
    const root = rootRef.current;
    if (!root || typeof ResizeObserver === "undefined") return;
    const update = (width: number) => {
      if (width > 0) setCompactDesktopToolbar(width < DESKTOP_COMPACT_TOOLBAR_WIDTH);
    };
    update(root.getBoundingClientRect().width);
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) update(entry.contentRect.width);
    });
    observer.observe(root);
    return () => observer.disconnect();
  }, [variant, workspaceSurface]);

  useEffect(() => {
    if (!surfaceActive) return;
    const refresh = () => void reload();
    window.addEventListener("baseforge:workspace-changed", refresh);
    window.addEventListener(KNOWLEDGE_TREE_CHANGED_EVENT, refresh);
    return () => {
      window.removeEventListener("baseforge:workspace-changed", refresh);
      window.removeEventListener(KNOWLEDGE_TREE_CHANGED_EVENT, refresh);
    };
  }, [reload, surfaceActive]);

  useEffect(() => {
    const syncUnlockedFolders = () => setUnlockedFolderIds(loadUnlockedFolderIds());
    window.addEventListener(KNOWLEDGE_TREE_PASSWORD_SESSION_CHANGED_EVENT, syncUnlockedFolders);
    return () => window.removeEventListener(KNOWLEDGE_TREE_PASSWORD_SESSION_CHANGED_EVENT, syncUnlockedFolders);
  }, []);

  useEffect(() => {
    if (!surfaceActive) return;
    const focus = (event: Event) => {
      const nextQuery = (event as CustomEvent<{ query?: string }>).detail?.query;
      if (typeof nextQuery === "string") setQuery(nextQuery);
      requestAnimationFrame(() => searchRef.current?.focus());
    };
    window.addEventListener(FOCUS_KNOWLEDGE_TREE_EVENT, focus);
    return () => window.removeEventListener(FOCUS_KNOWLEDGE_TREE_EVENT, focus);
  }, [surfaceActive]);

  useEffect(() => {
    if (!surfaceActive) return;
    const revealCreatedNote = (event: Event) => {
      const parentId = (event as CustomEvent<KnowledgeTreeClearSearchDetail>).detail?.parentId;
      // 全文搜索由全局 searchQuery 管理，不能把它当作目录树临时筛选清空。
      if (state.viewMode !== "search") setQuery("");
      if (typeof parentId === "string") setNodeExpanded(parentId, true);
    };
    window.addEventListener(KNOWLEDGE_TREE_CLEAR_SEARCH_EVENT, revealCreatedNote);
    return () => window.removeEventListener(KNOWLEDGE_TREE_CLEAR_SEARCH_EVENT, revealCreatedNote);
  }, [setNodeExpanded, state.viewMode, surfaceActive]);

  useEffect(() => {
    if (!draft) return;
    requestAnimationFrame(() => {
      draftInputRef.current?.focus({ preventScroll: true });
      draftInputRef.current?.scrollIntoView({ block: "nearest" });
      draftInputRef.current?.select();
    });
  }, [draft?.kind, draft?.parentId]);

  const visibleNodes = useMemo(
    () => hideLockedFolderDescendants(nodes, unlockedFolderIds),
    [nodes, unlockedFolderIds],
  );
  const allChildren = useMemo(() => buildChildren(nodes), [nodes]);
  const selectedNodes = useMemo(
    () => visibleNodes.filter((node) => selectedNodeIds.has(node.id)),
    [selectedNodeIds, visibleNodes],
  );
  const topLevelSelectedNodes = useMemo(
    () => topLevelSelectedKnowledgeNodes(nodes, selectedNodeIds),
    [nodes, selectedNodeIds],
  );
  const canBatchMove = selectedNodes.length > 0 && selectedNodes.every((node) => (
    node.access.capabilities.canMove
    && !isSharedRoot(node)
    && node.scopeKey === selectedNodes[0].scopeKey
    && (node.sharedRootId || null) === (selectedNodes[0].sharedRootId || null)
  ));
  const firstLevelNoteCounts = useMemo(() => buildFirstLevelNoteCounts(visibleNodes), [visibleNodes]);
  const filteredNodes = useMemo(() => filterKnowledgeTreeNodes(visibleNodes, query), [visibleNodes, query]);
  const mindmapNodes = useMemo(() => nodes.filter((node) => node.contentFormat === "mindmap"), [nodes]);
  const children = useMemo(() => buildChildren(filteredNodes), [filteredNodes]);
  const effectiveExpanded = query.trim() ? new Set(filteredNodes.map((node) => node.id)) : expanded;
  const expandableFolderIds = visibleNodes.filter((node) => (
    node.nodeType === "folder"
    && (children.get(node.id)?.length || 0) > 0
  )).map((node) => node.id);
  const hasExpandedFolders = !query.trim() && expandableFolderIds.some((id) => expanded.has(id));
  const toggleAllLabel = hasExpandedFolders ? t("treeUi.toggleCollapseAll") : t("treeUi.toggleExpandAll");

  const clearSelection = useCallback(() => {
    selectionAnchorRef.current = null;
    setBatchMoving(false);
    setSelectedNodeIds(new Set());
    setMultiSelectMode(false);
  }, []);

  useEffect(() => {
    const availableIds = new Set(visibleNodes.map((node) => node.id));
    setSelectedNodeIds((current) => {
      const next = new Set([...current].filter((nodeId) => availableIds.has(nodeId)));
      return next.size === current.size ? current : next;
    });
  }, [visibleNodes]);

  useEffect(() => {
    if (!surfaceActive || (selectedNodeIds.size === 0 && !multiSelectMode)) return;
    const exitSelection = (event: KeyboardEvent) => {
      if (event.key === "Escape") clearSelection();
    };
    window.addEventListener("keydown", exitSelection);
    return () => window.removeEventListener("keydown", exitSelection);
  }, [clearSelection, multiSelectMode, selectedNodeIds.size, surfaceActive]);

  // Selecting or restoring an active note must not override the user's folder disclosure choices.
  const activateNote = useCallback((
    note: Awaited<ReturnType<typeof api.getNote>>,
    treeParentId?: string | null,
  ) => {
    actions.setActiveNote(note);
    actions.setSelectedNotebook(note.notebookId);
    actions.setSelectedKnowledgeTreeParent(treeParentId);
    actions.setViewMode("notebook");
    actions.openNoteTab({
      id: note.id,
      title: note.title,
      notebookId: note.notebookId,
      workspaceId: note.workspaceId,
      contentFormat: note.contentFormat,
      isLocked: note.isLocked,
      isTrashed: note.isTrashed,
      updatedAt: note.updatedAt,
    });
    actions.setMobileView("editor");
    if (variant === "mobile") actions.setMobileSidebar(false);
  }, [actions, variant]);

  const rememberOpened = useCallback((nodeId: string) => {
    const next = upsertMobileKnowledgeTreeRecentEntry(loadMobileKnowledgeTreeRecentEntries(), nodeId);
    saveMobileKnowledgeTreeRecentEntries(next);
  }, []);

  const toggle = async (node: KnowledgeTreeNode) => {
    const opening = !getKnowledgeTreeExpansionSnapshot(expansionScope).expandedNodeIds.includes(node.id);
    setNodeExpanded(node.id, opening);
    if (!node.sharedRootId) {
      try { await knowledgeTreeApi.update(node.id, { isExpanded: opening }); } catch { /* local navigation remains usable */ }
    }
  };

  const toggleAll = useCallback(() => {
    const expanding = !hasExpandedFolders;
    const targetIds = new Set(expandableFolderIds);
    const changedOwnedFolders = nodes.filter((node) => (
      node.nodeType === "folder"
      && targetIds.has(node.id)
      && !node.sharedRootId
    ));
    saveKnowledgeTreeExpansion(expansionScope, expanding ? targetIds : []);
    void Promise.allSettled(
      changedOwnedFolders.map((node) => knowledgeTreeApi.update(node.id, { isExpanded: expanding })),
    );
  }, [expandableFolderIds, expansionScope, hasExpandedFolders, nodes]);

  const runMobileTreeAction = useCallback((value: string) => {
    setMobileActionsOpen(false);
    if (value.startsWith("sort:")) {
      const mode = value.slice("sort:".length);
      const option = KNOWLEDGE_TREE_SORT_OPTIONS.find((candidate) => candidate.value === mode);
      if (option) saveKnowledgeTreeSortMode(option.value);
    } else if (value === "toggle") {
      toggleAll();
    } else if (value === "refresh") {
      void reload();
    } else if (value === "browse-mindmaps") {
      setMindmapBrowseOpen((current) => !current);
    } else if (value === "multi-select") {
      setMultiSelectMode(true);
      setSelectedNodeIds(new Set());
      selectionAnchorRef.current = null;
    }
  }, [reload, toggleAll]);

  const selectFolder = useCallback((node: KnowledgeTreeNode) => {
    if (node.resourceType !== "notebook") return;
    actions.setSelectedNotebook(node.resourceId);
    actions.setSelectedKnowledgeTreeParent(node.id);
    actions.clearSelectedTags();
    actions.setSearchQuery("");
    actions.setViewMode("notebook");
    actions.setMobileView("list");
    if (variant === "mobile") actions.setMobileSidebar(false);
  }, [actions, variant]);

  const openDocument = async (node: KnowledgeTreeNode) => {
    closeMenu();
    if (node.nodeType === "folder") {
      if (!isFolderUnlocked(node, unlockedFolderIds)) {
        if (threeColumnFolderNavigation) {
          setPendingFolderAction({ nodeId: node.id, action: "select" });
        } else {
          setPendingFolderAction({ nodeId: node.id, action: "toggle" });
        }
        setPasswordDialog({ node, mode: "unlock" });
        return;
      }
      if (threeColumnFolderNavigation) selectFolder(node);
      else await toggle(node);
      return;
    }
    if (node.noteType === "sheet") {
      pushSheetAppPath(node.resourceId);
      return;
    }
    // 导图归一后是 resourceType="note" 的文档节点，直接按笔记打开（EditorPane 导图分支）。
    if (node.resourceType !== "note") return;
    rememberOpened(node.id);
    try {
      activateNote(await api.getNote(node.resourceId), node.parentId);
    } catch (requestError: any) {
      toast.error(requestError?.message || t("treeUi.openDocumentFailed"));
    }
  };

  const handleNodeSelection = (event: React.MouseEvent, node: KnowledgeTreeNode) => {
    if (multiSelectMode || event.ctrlKey || event.metaKey) {
      event.preventDefault();
      setSelectedNodeIds((current) => {
        const next = new Set(current);
        if (next.has(node.id)) next.delete(node.id); else next.add(node.id);
        return next;
      });
      selectionAnchorRef.current = node.id;
      return;
    }
    if (event.shiftKey) {
      event.preventDefault();
      const renderedIds = Array.from(
        rootRef.current?.querySelectorAll<HTMLElement>("[data-knowledge-tree-select-id]") || [],
      ).map((element) => element.dataset.knowledgeTreeSelectId || "").filter(Boolean);
      setSelectedNodeIds(knowledgeTreeRangeSelection(renderedIds, selectionAnchorRef.current, node.id));
      if (!selectionAnchorRef.current) selectionAnchorRef.current = node.id;
      return;
    }
    setSelectedNodeIds(new Set([node.id]));
    selectionAnchorRef.current = node.id;
    void openDocument(node);
  };

  const removeSelected = async () => {
    if (topLevelSelectedNodes.length === 0) return;
    const selectedCount = selectedNodeIds.size;
    const includesFolder = topLevelSelectedNodes.some((node) => node.nodeType === "folder");
    const accepted = await confirm({
      title: t("treeUi.batchTrashTitle", { count: selectedNodeIds.size }),
      description: includesFolder ? t("treeUi.batchTrashDescWithFolder") : t("treeUi.batchTrashDesc"),
      danger: true,
      confirmText: t("common.delete"),
    });
    if (!accepted) return;
    try {
      const result = await knowledgeTreeApi.batchRemove(topLevelSelectedNodes.map((node) => node.id));
      const deletedNoteIds = affectedKnowledgeNoteIds(nodes, result.affectedNodeIds);
      for (const noteId of deletedNoteIds) {
        actions.removeNoteFromList(noteId);
        actions.removeNoteTab(noteId);
      }
      if (state.activeNote && deletedNoteIds.includes(state.activeNote.id)) actions.setActiveNote(null);
      clearSelection();
      emitTreeChanged("nodes-batch-deleted");
      actions.refreshNotebooks();
      actions.refreshNotes();
      toast.success(t("treeUi.batchTrashDone", { count: selectedCount }));
    } catch (requestError: any) {
      toast.error(requestError?.message || t("treeUi.batchTrashFailed"));
    }
  };

  useEffect(() => {
    if (!surfaceActive || !threeColumnFolderNavigation) return;
    const openRequestedFolder = (event: Event) => {
      const detail = (event as CustomEvent<KnowledgeTreeOpenFolderDetail>).detail;
      const requestedNode = detail?.node
        || nodes.find((node) => node.id === (detail as any)?.nodeId);
      if (!requestedNode || requestedNode.nodeType !== "folder") return;
      void openDocument(requestedNode);
    };
    window.addEventListener(KNOWLEDGE_TREE_OPEN_FOLDER_EVENT, openRequestedFolder);
    return () => window.removeEventListener(KNOWLEDGE_TREE_OPEN_FOLDER_EVENT, openRequestedFolder);
  }, [nodes, surfaceActive, threeColumnFolderNavigation, openDocument]);

  const toggleDisclosure = async (node: KnowledgeTreeNode) => {
    closeMenu();
    if (node.nodeType === "folder" && !isFolderUnlocked(node, unlockedFolderIds)) {
      setPendingFolderAction({ nodeId: node.id, action: "toggle" });
      setPasswordDialog({ node, mode: "unlock" });
      return;
    }
    await toggle(node);
  };

  const openSplit = (node: KnowledgeTreeNode, direction: "right" | "down") => {
    if (node.resourceType !== "note") return;
    rememberOpened(node.id);
    actions.splitEditor({ noteId: node.resourceId, direction });
    closeMenu();
  };

  const patchNoteStatus = useCallback((
    nodeId: string,
    patch: Partial<Pick<KnowledgeTreeNode, "isFavorite" | "isLocked">>,
  ) => {
    setNodes((current) => current.map((node) => (
      node.id === nodeId ? { ...node, ...patch } : node
    )));
  }, []);

  const startInlineCreate = useCallback((parent: KnowledgeTreeNode | null, kind: KnowledgeTreeInlineCreateKind) => {
    if (parent && !parent.access.capabilities.canCreate) return;
    if (parent && !isFolderUnlocked(parent, unlockedFolderIds)) {
      setPendingFolderAction(null);
      setPasswordDialog({ node: parent, mode: "unlock" });
      return;
    }
    closeMenu();
    setQuery("");
    if (parent) {
      setNodeExpanded(parent.id, true);
      if (!parent.sharedRootId) void knowledgeTreeApi.update(parent.id, { isExpanded: true }).catch(() => {});
    }
    setDraft({
      parentId: parent?.id || null,
      kind,
      title: defaultInlineCreateTitle(kind),
      saving: false,
      error: null,
    });
  }, [closeMenu, setNodeExpanded, unlockedFolderIds]);

  /**
   * 面板框架（A 侧）：侧栏面板头的 ＋ → 派发 baseforge:sidebar-panel-action { panelId:"tree", action:"new" }。
   * 这里监听并复用本面板既有的「新建根文件夹」入口（startInlineCreate(null,"folder")），
   * 与树自身工具栏的 ＋ 行为完全一致——不新增创建 UI。
   */
  useEffect(() => {
    if (variant === "mobile") return;
    const onPanelAction = (event: Event) => {
      const detail = (event as CustomEvent<{ panelId?: string; action?: string }>).detail;
      if (detail?.panelId !== "tree" || detail?.action !== "new") return;
      startInlineCreate(null, "folder");
    };
    window.addEventListener("baseforge:sidebar-panel-action", onPanelAction);
    // 面板框架刷新协议：面板头 ⋯ → 刷新
    const onPanelRefresh = (event: Event) => {
      const detail = (event as CustomEvent<{ panelId?: string }>).detail;
      if (detail?.panelId !== "tree") return;
      void reload();
    };
    window.addEventListener("baseforge:sidebar-panel-refresh", onPanelRefresh);
    return () => {
      window.removeEventListener("baseforge:sidebar-panel-action", onPanelAction);
      window.removeEventListener("baseforge:sidebar-panel-refresh", onPanelRefresh);
    };
  }, [startInlineCreate, variant, reload]);

  useEffect(() => {
    if (!createRequest || handledCreateRequestRef.current === createRequest.requestId) return;
    const parent = createRequest.parentId
      ? nodes.find((node) => node.id === createRequest.parentId) || null
      : null;
    if (createRequest.parentId && !parent) return;
    handledCreateRequestRef.current = createRequest.requestId;
    startInlineCreate(parent, createRequest.kind);
  }, [createRequest, nodes, startInlineCreate]);

  useEffect(() => {
    if (!importRequest || handledImportRequestRef.current === importRequest.requestId) return;
    const parent = importRequest.parentId
      ? nodes.find((node) => node.id === importRequest.parentId) || null
      : null;
    if (importRequest.parentId && !parent) return;
    handledImportRequestRef.current = importRequest.requestId;

    // Yuque 导入走弹模态流程（不依赖父节点类型：folder 也可触发，目标笔记本用 fallback）
    if (importRequest.kind === "yuque") {
      setYuqueImportNotebookId(
        state.activeNote?.notebookId || state.selectedNotebookId || state.notebooks[0]?.id || null,
      );
      return;
    }

    if (parent && !isFolderUnlocked(parent, unlockedFolderIds)) {
      setPendingFolderAction(null);
      setPasswordDialog({ node: parent, mode: "unlock" });
      return;
    }

    const runImport = async () => {
      try {
        const options = {
          parent,
          nodes,
          fallbackNotebookId: state.activeNote?.notebookId || state.selectedNotebookId || state.notebooks[0]?.id || null,
        };
        const imported = importRequest.kind === "markdown"
          ? await importMarkdownIntoKnowledgeTree(options)
          : importRequest.kind === "markdown-zip"
            ? await importMarkdownZipIntoKnowledgeTree(options)
            : importRequest.kind === "word"
              ? await importWordIntoKnowledgeTree(options)
              : importRequest.kind === "word-original"
                ? await importWordOriginalIntoKnowledgeTree(options)
                : importRequest.kind === "excel"
                  ? await importExcelIntoKnowledgeTree(options)
                  : importRequest.kind === "pdf"
                  ? await importPdfIntoKnowledgeTree(options)
                  : importRequest.kind === "wechat"
                    ? await importWeChatArticleIntoKnowledgeTree(options)
                    : null;
        if (!imported) return;
        revealCreatedKnowledgeTreeNote(parent?.id || null);
        // sheet 笔记走深链打开；excel 导入后直接打开生成的表格
        if (importRequest.kind === "excel") pushSheetAppPath(imported.id);
        else activateNote(imported, parent?.id || null);
        emitTreeChanged("node-imported-plus-menu");
        actions.refreshNotes();
        actions.refreshNotebooks();
      } catch (requestError: any) {
        toast.error(requestError?.message || t("treeUi.importFailed"));
      }
    };
    void runImport();
  }, [actions, activateNote, importRequest, nodes, state.activeNote?.notebookId, state.notebooks, state.selectedNotebookId, t, unlockedFolderIds]);

  useEffect(() => {
    if (!templateCreateRequest
      || handledTemplateCreateRequestRef.current === templateCreateRequest.requestId) return;
    const parent = templateCreateRequest.parentId
      ? nodes.find((node) => node.id === templateCreateRequest.parentId) || null
      : null;
    handledTemplateCreateRequestRef.current = templateCreateRequest.requestId;
    if (templateCreateRequest.parentId && !parent) {
      templateCreateRequest.onFailed(new Error(t("treeUi.templateParentMissing")));
      return;
    }
    if (parent && !parent.access.capabilities.canCreate) {
      templateCreateRequest.onFailed(new Error(t("treeUi.templateNoPermission")));
      return;
    }
    if (parent && !isFolderUnlocked(parent, unlockedFolderIds)) {
      setPendingFolderAction(null);
      setPasswordDialog({ node: parent, mode: "unlock" });
      templateCreateRequest.onFailed(new Error(t("treeUi.templateFolderLocked")));
      return;
    }

    const runCreate = async () => {
      try {
        const result = await noteTemplatesApi.createNote(
          templateCreateRequest.templateId,
          templateCreateRequest.parentId,
        );
        revealCreatedKnowledgeTreeNote(templateCreateRequest.parentId);
        if (templateCreateRequest.parentId) {
          setNodeExpanded(templateCreateRequest.parentId, true);
          if (!parent?.sharedRootId) {
            void knowledgeTreeApi.update(templateCreateRequest.parentId, { isExpanded: true }).catch(() => {});
          }
        }
        emitTreeChanged("node-created-from-template");
        await reload();
        actions.refreshNotebooks();
        actions.refreshNotes();
        try {
          activateNote(await api.getNote(result.noteId), templateCreateRequest.parentId);
        } catch (openError: any) {
          toast.error(openError?.message || t("treeUi.createdButOpenFailed"));
        }
        toast.success(t("treeUi.templateNoteCreated"));
        templateCreateRequest.onCompleted();
      } catch (requestError: any) {
        templateCreateRequest.onFailed(
          requestError instanceof Error ? requestError : new Error(t("treeUi.templateCreateFailed")),
        );
      }
    };
    void runCreate();
  }, [
    actions,
    activateNote,
    nodes,
    reload,
    setNodeExpanded,
    t,
    templateCreateRequest,
    unlockedFolderIds,
  ]);

  const commitDraft = async () => {
    if (!draft || draft.saving) return;
    const title = normalizeInlineCreateTitle(draft.title);
    if (!title) {
      setDraft((current) => current ? { ...current, error: t("treeUi.nameRequired") } : null);
      requestAnimationFrame(() => draftInputRef.current?.focus());
      return;
    }

    const snapshot = { ...draft, title };
    setDraft((current) => current ? { ...current, title, saving: true, error: null } : null);

    let created: KnowledgeTreeNode;
    try {
      created = await knowledgeTreeApi.create({
        parentId: snapshot.parentId,
        nodeType: snapshot.kind,
        title,
      });
    } catch (requestError: any) {
      setDraft((current) => current ? {
        ...current,
        saving: false,
        error: requestError?.message || t("treeUi.createFailed"),
      } : null);
      requestAnimationFrame(() => draftInputRef.current?.focus());
      return;
    }

    setDraft(null);
    if (snapshot.parentId) setNodeExpanded(snapshot.parentId, true);
    if (snapshot.kind !== "folder") revealCreatedKnowledgeTreeNote(snapshot.parentId);
    emitTreeChanged("node-created-inline");
    await reload();
    actions.refreshNotebooks();
    actions.refreshNotes();

    if (snapshot.kind === "folder") {
      toast.success(t("treeUi.folderCreated"));
      return;
    }
    // 建完自动打开：表格走深链；导图归一后是笔记文档，走通用笔记打开。
    if (snapshot.kind === "sheet") {
      pushSheetAppPath(created.resourceId);
      return;
    }

    try {
      activateNote(await api.getNote(created.resourceId), snapshot.parentId);
    } catch (requestError: any) {
      toast.error(requestError?.message || t("treeUi.createdButOpenFailed"));
    }
  };

  const rename = async (node: KnowledgeTreeNode) => {
    closeMenu();
    const title = await prompt({ title: t("treeUi.renameTitle"), defaultValue: node.title, confirmText: t("common.save") });
    if (title == null || !title.trim() || title.trim() === node.title) return;
    try {
      await knowledgeTreeApi.update(node.id, { title: title.trim() });
      emitTreeChanged("node-renamed");
      await reload();
      actions.refreshNotebooks();
      toast.success(t("treeUi.renamed"));
    } catch (requestError: any) {
      toast.error(requestError?.message || t("treeUi.renameFailed"));
    }
  };

  const remove = async (node: KnowledgeTreeNode) => {
    closeMenu();
    const hasChildren = node.childCount > 0 || (allChildren.get(node.id)?.length || 0) > 0;
    let mode: "subtree" | "promote" = "subtree";
    if (hasChildren) {
      const choice = await choose({
        title: t("treeUi.deleteNodeTitle"),
        description: t("treeUi.deleteNodeDesc", { title: node.title }),
        danger: true,
        choices: [
          { value: "subtree", label: t("treeUi.deleteSubtree"), variant: "destructive" },
          { value: "promote", label: t("treeUi.deletePromote"), variant: "outline" },
        ],
      });
      if (choice !== "subtree" && choice !== "promote") return;
      mode = choice;
    } else {
      const ok = await confirm({ title: t("treeUi.trashConfirmTitle"), description: node.title, danger: true, confirmText: t("common.delete") });
      if (!ok) return;
    }
    try {
      const deleted = await knowledgeTreeApi.remove(node.id, mode);
      const deletedNoteIds = affectedKnowledgeNoteIds(nodes, deleted.affectedNodeIds);
      for (const noteId of deletedNoteIds) {
        actions.removeNoteFromList(noteId);
        actions.removeNoteTab(noteId);
      }
      if (state.activeNote && deletedNoteIds.includes(state.activeNote.id)) {
        actions.setActiveNote(null);
      }
      emitTreeChanged("node-deleted");
      await reload();
      actions.refreshNotebooks();
      actions.refreshNotes();
      toast.success(t("treeUi.trashed"));
    } catch (requestError: any) {
      toast.error(requestError?.message || t("treeUi.deleteFailed"));
    }
  };

  const canReorderWithTarget = (sourceId: string, target: KnowledgeTreeNode) => {
    const source = nodes.find((node) => node.id === sourceId);
    return Boolean(
      source
      && source.id !== target.id
      && source.access.capabilities.canMove
      && target.access.capabilities.canMove
      && (source.parentId ?? null) === (target.parentId ?? null)
      && Boolean(source.sharedRootId) === Boolean(target.sharedRootId)
      && (!source.sharedRootId || source.sharedRootId === target.sharedRootId)
      && compareKnowledgeTreeFolderPriority(source, target) === 0,
    );
  };

  const canMoveIntoTarget = (sourceId: string, target: KnowledgeTreeNode) => {
    const source = nodes.find((node) => node.id === sourceId);
    if (
      !source
      || source.id === target.id
      || (source.parentId ?? null) === target.id
      || !source.access.capabilities.canMove
      || isSharedRoot(source)
      || (!target.access.capabilities.canCreate && !target.access.capabilities.canMove)
      || source.scopeKey !== target.scopeKey
      || (source.workspaceId ?? null) !== (target.workspaceId ?? null)
      || (source.sharedRootId ?? null) !== (target.sharedRootId ?? null)
      || !isFolderUnlocked(target, unlockedFolderIds)
      || target.nodeType !== "folder"
    ) return false;
    return !descendantsOf(source.id, allChildren).has(target.id);
  };

  // 根层落点：树空白区拖放 = 移到当前空间根层；共享根内容只能在其共享根内移动。
  const canDropIntoRoot = (sourceId: string) => {
    const source = nodes.find((node) => node.id === sourceId);
    return Boolean(
      source
      && source.access.capabilities.canMove
      && !isSharedRoot(source)
      && !source.sharedRootId,
    );
  };

  const dropToRoot = async (sourceId: string) => {
    if (!canDropIntoRoot(sourceId)) {
      toast.error(t("treeUi.cannotMoveToRoot"));
      return;
    }
    try {
      await knowledgeTreeApi.move(sourceId, { parentId: null });
      await reload();
      emitTreeChanged("node-moved");
      actions.refreshNotebooks();
      actions.refreshNotes();
      toast.success(t("treeUi.movedToRoot"));
    } catch (requestError) {
      toast.error((requestError as Error)?.message || t("treeUi.moveFailed"));
    }
  };

  const canDropWithTarget = (
    sourceId: string,
    target: KnowledgeTreeNode,
    placement: KnowledgeTreeDropPlacement,
  ) => placement === "inside"
    ? canMoveIntoTarget(sourceId, target)
    : currentSortMode === "manual" && canReorderWithTarget(sourceId, target);

  const dropReorder = async (
    sourceId: string,
    target: KnowledgeTreeNode,
    placement: KnowledgeTreeSiblingDropPlacement,
  ) => {
    if (!sourceId || sourceId === target.id) return;
    const source = nodes.find((node) => node.id === sourceId);
    if (!source) return;
    if ((source.parentId ?? null) !== (target.parentId ?? null)) {
      toast.error(t("treeUi.reorderSameLevelOnly"));
      return;
    }
    if (!canReorderWithTarget(sourceId, target)) {
      toast.error(t("treeUi.reorderGrouped"));
      return;
    }
    const plan = planKnowledgeTreeSiblingReorder(nodes, sourceId, target.id, placement);
    if (!plan) return;
    setNodes(plan.nodes);
    try {
      await knowledgeTreeApi.reorder(plan.items);
      emitTreeChanged("node-reordered");
      actions.refreshNotebooks();
      actions.refreshNotes();
      toast.success(t("treeUi.reorderDone"));
    } catch (requestError: any) {
      void reload();
      toast.error(requestError?.message || t("treeUi.reorderFailed"));
    }
  };

  const dropIntoNode = async (sourceId: string, target: KnowledgeTreeNode) => {
    if (!canMoveIntoTarget(sourceId, target)) {
      toast.error(t("treeUi.cannotMoveToNode"));
      return;
    }
    try {
      await knowledgeTreeApi.move(sourceId, { parentId: target.id });
      setNodeExpanded(target.id, true);
      await reload();
      emitTreeChanged("node-moved");
      actions.refreshNotebooks();
      actions.refreshNotes();
      toast.success(t("treeUi.moved"));
    } catch (requestError: any) {
      toast.error(requestError?.message || t("treeUi.moveFailed"));
    }
  };

  const cancelLongPress = () => {
    if (!longPressRef.current) return;
    clearTimeout(longPressRef.current.timer);
    longPressRef.current = null;
  };

  const beginLongPress = (event: React.TouchEvent, node: KnowledgeTreeNode) => {
    const touch = event.touches[0];
    if (!touch) return;
    cancelLongPress();
    const x = touch.clientX;
    const y = touch.clientY;
    const timer = setTimeout(() => {
      openMenuAt(x, y, node.id, "knowledge-node");
      longPressRef.current = null;
    }, 600);
    longPressRef.current = { timer, x, y };
  };

  const moveLongPress = (event: React.TouchEvent) => {
    const current = longPressRef.current;
    const touch = event.touches[0];
    if (!current || !touch) return;
    const dx = touch.clientX - current.x;
    const dy = touch.clientY - current.y;
    if (dx * dx + dy * dy > 100) cancelLongPress();
  };

  const treeIndent = variant === "mobile" ? 12 : 16;
  const treeInset = variant === "mobile" ? 0 : 2;
  // 远程投影文档：树节点上标出来，否则不知道哪些文档的保存会写回远程
  const remoteLinkedNoteIds = useRemoteLinkedNoteIds();

  const renderDraft = (depth: number) => {
    if (!draft) return null;
    return (
      <div
        key={`inline-create:${draft.parentId ?? "root"}`}
        className={cn(
          "rounded-md bg-accent-primary/5",
          draft.error && "bg-red-500/5",
        )}
        style={{ paddingLeft: `${depth * treeIndent + treeInset}px` }}
        data-knowledge-tree-inline-create=""
      >
        <div className="flex min-w-0 items-center py-0.5">
          <span className="flex h-7 w-5 shrink-0 items-center justify-center" />
          <span className="mr-1.5 shrink-0">{draftIcon(draft.kind)}</span>
          <input
            ref={draftInputRef}
            value={draft.title}
            disabled={draft.saving}
            onChange={(event) => setDraft((current) => current ? { ...current, title: event.target.value, error: null } : null)}
            onKeyDown={(event) => {
              if (event.key === "Escape" && !draft.saving) {
                event.preventDefault();
                setDraft(null);
                return;
              }
              if (event.key === "Enter" && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229) {
                event.preventDefault();
                void commitDraft();
              }
            }}
            className={cn(
              "min-w-0 flex-1 rounded border bg-app-bg px-1.5 py-1 text-xs text-tx-primary outline-none",
              draft.error ? "border-red-500" : "border-accent-primary/60 focus:border-accent-primary",
            )}
            aria-label={t("treeUi.newContentName")}
          />
          <button
            type="button"
            disabled={draft.saving}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => void commitDraft()}
            className="ml-1 flex h-6 w-6 shrink-0 items-center justify-center rounded text-accent-primary hover:bg-accent-primary/10 disabled:opacity-50"
            title={t("treeUi.confirmCreate")}
            aria-label={t("treeUi.confirmCreate")}
          >
            {draft.saving ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}
          </button>
          <button
            type="button"
            disabled={draft.saving}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => setDraft(null)}
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-tx-tertiary hover:bg-app-hover hover:text-tx-primary disabled:opacity-50"
            title={t("treeUi.cancelCreate")}
            aria-label={t("treeUi.cancelCreate")}
          >
            <X size={13} />
          </button>
        </div>
        {draft.error && <p className="pb-1 pl-7 pr-2 text-[10px] text-red-500">{draft.error}</p>}
      </div>
    );
  };

  const renderNode = (node: KnowledgeTreeNode, depth: number): React.ReactNode => {
    const childNodes = children.get(node.id) || [];
    const hasChildren = childNodes.length > 0 || node.childCount > 0 || draft?.parentId === node.id;
    const isExpanded = effectiveExpanded.has(node.id);
    const active = (
      isActiveKnowledgeTreeDocument(node, state.viewMode, state.activeNote?.id, activeMindMapId)
      || (
        threeColumnFolderNavigation
        && node.resourceType === "notebook"
        && state.viewMode === "notebook"
        && state.selectedNotebookId === node.resourceId
      )
    );
    const selected = selectedNodeIds.has(node.id);
    const actionVisibility = multiSelectMode ? "hidden" : variant === "mobile" ? "flex" : "hidden group-hover:flex";
    const firstLevelNoteCount = depth === 0 && node.nodeType === "folder" && !node.sharedRootId && isFolderUnlocked(node, unlockedFolderIds)
      ? firstLevelNoteCounts.get(node.id) ?? 0
      : null;
    return (
      <div key={node.id}>
        <div
          className={cn(
            "group relative flex min-w-0 items-center text-tx-secondary hover:bg-app-hover hover:text-tx-primary",
            variant === "mobile" ? "rounded-sm" : "rounded-md",
            active && "bg-app-active text-tx-primary",
            selected && "bg-accent-primary/10 text-tx-primary ring-1 ring-inset ring-accent-primary/25",
            treeDropTarget?.nodeId === node.id && treeDropTarget.placement === "inside"
              // 落点用虚线描边 + 轻底色，与选中态（实线 ring）区分，避免拖拽时误以为在选中
              && "bg-accent-primary/10 text-tx-primary outline outline-1 outline-dashed -outline-offset-2 outline-accent-primary/60",
          )}
          style={{
            paddingLeft: `${depth * treeIndent + treeInset}px`,
            // 落点阴影与侧边栏区段拖拽一致：上/下半区内阴影表达 before/after。
            boxShadow:
              treeDropTarget?.nodeId === node.id && treeDropTarget.placement === "before"
                ? "inset 0 14px 18px -12px rgba(59,130,246,0.55)"
                : treeDropTarget?.nodeId === node.id && treeDropTarget.placement === "after"
                  ? "inset 0 -14px 18px -12px rgba(59,130,246,0.55)"
                  : undefined,
          }}
          draggable={!query.trim() && node.access.capabilities.canMove && !isSharedRoot(node)}
          onDragStart={(event) => {
            draggedTreeNodeIdRef.current = node.id;
            event.dataTransfer.effectAllowed = "move";
            event.dataTransfer.setData("application/x-baseforge-tree-node", node.id);
          }}
          onDragOver={(event) => {
            if (!event.dataTransfer.types.includes("application/x-baseforge-tree-node")) return;
            event.preventDefault();
            event.stopPropagation();
            const sourceId = event.dataTransfer.getData("application/x-baseforge-tree-node") || draggedTreeNodeIdRef.current || "";
            const rect = event.currentTarget.getBoundingClientRect();
            const placement = resolveKnowledgeTreeDropPlacement(event.clientY, rect.top, rect.height);
            if (!canDropWithTarget(sourceId, node, placement)) {
              event.dataTransfer.dropEffect = "none";
              setTreeDropTarget(null);
              return;
            }
            event.dataTransfer.dropEffect = "move";
            setTreeDropTarget((current) => (
              current?.nodeId === node.id && current.placement === placement
                ? current
                : { nodeId: node.id, placement }
            ));
          }}
          onDragLeave={() => setTreeDropTarget((current) => (current?.nodeId === node.id ? null : current))}
          onDrop={(event) => {
            if (!event.dataTransfer.types.includes("application/x-baseforge-tree-node")) return;
            event.preventDefault();
            event.stopPropagation();
            const sourceId = event.dataTransfer.getData("application/x-baseforge-tree-node") || draggedTreeNodeIdRef.current || "";
            const rect = event.currentTarget.getBoundingClientRect();
            const placement = resolveKnowledgeTreeDropPlacement(event.clientY, rect.top, rect.height);
            setTreeDropTarget(null);
            draggedTreeNodeIdRef.current = null;
            if (!canDropWithTarget(sourceId, node, placement)) return;
            if (placement === "inside") {
              void dropIntoNode(sourceId, node);
            } else {
              void dropReorder(sourceId, node, placement);
            }
          }}
          onDragEnd={() => {
            draggedTreeNodeIdRef.current = null;
            setTreeDropTarget(null);
          }}
          onContextMenu={(event) => openMenu(event, node.id, "knowledge-node")}
          onTouchStart={(event) => beginLongPress(event, node)}
          onTouchMove={moveLongPress}
          onTouchEnd={cancelLongPress}
          onTouchCancel={cancelLongPress}
          data-knowledge-tree-node-id={node.id}
          data-knowledge-tree-select-id={node.id}
          data-knowledge-tree-drop-placement={treeDropTarget?.nodeId === node.id ? treeDropTarget.placement : undefined}
          aria-selected={selected}
        >
          <NoteColorMarkBar value={node.colorMark} />
          <button
            type="button"
            onClick={() => hasChildren && void toggleDisclosure(node)}
            className={cn(
              "flex shrink-0 items-center justify-center text-tx-tertiary",
              variant === "mobile" ? "h-6 w-4" : "h-7 w-5",
            )}
            aria-label={isExpanded ? t("treeUi.collapse") : t("treeUi.expand")}
          >
            {hasChildren ? (isExpanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />) : null}
          </button>
          <button
            type="button"
            onClick={(event) => handleNodeSelection(event, node)}
            className={cn(
              "flex min-w-0 flex-1 items-center text-left",
              variant === "mobile" ? "gap-1 py-0.5 text-[11px] leading-4" : "gap-1.5 py-1.5 text-xs",
            )}
            title={node.title}
          >
            {multiSelectMode && (
              <span className={cn(
                "flex h-4 w-4 shrink-0 items-center justify-center rounded border",
                selected ? "border-accent-primary bg-accent-primary text-white" : "border-app-border bg-app-bg",
              )}>
                {selected && <Check size={11} />}
              </span>
            )}
          {nodeIcon(node)}
          <span className={cn("min-w-0 flex-1 truncate", classicText && "text-xs")}>{node.title}</span>
            {node.resourceType === "note" && remoteLinkedNoteIds.has(node.resourceId) && (
              <span
                className="flex shrink-0 items-center text-sky-500"
                title={t("treeUi.remoteFileTitle")}
                aria-label={t("treeUi.remoteFileAria")}
              >
                <Cloud size={11} aria-hidden="true" />
              </span>
            )}
            {node.nodeType === "folder" && node.isPasswordProtected === 1 && (
              <LockKeyhole size={11} className="shrink-0 text-tx-tertiary" aria-label={t("treeUi.passwordProtected")} />
            )}
            {firstLevelNoteCount !== null && (
              <span
                className="min-w-4 shrink-0 rounded-full bg-app-hover px-1.5 text-center text-[10px] leading-4 tabular-nums text-tx-tertiary transition-opacity [@media(hover:hover)]:group-hover:opacity-0"
                aria-label={t("treeUi.folderNoteCount", { title: node.title, count: firstLevelNoteCount })}
                data-knowledge-tree-first-level-note-count=""
              >
                {firstLevelNoteCount}
              </span>
            )}
            {node.resourceType === "note" && node.isFavorite === 1 && (
              <span
                className="flex shrink-0 items-center text-amber-400"
                title={t("treeUi.favorited")}
                aria-label={t("treeUi.favorited")}
              >
                <Star size={11} className="fill-current" aria-hidden="true" />
              </span>
            )}
            {isSharedRoot(node) && <span className="rounded bg-accent-primary/10 px-1 text-[9px] text-accent-primary">{t("treeUi.shared")}</span>}
            {node.access.source === "inherited" && <span className="rounded bg-app-active px-1 text-[9px] text-tx-tertiary">{t("treeUi.inherited")}</span>}
          </button>
          {node.access.capabilities.canCreate && isFolderUnlocked(node, unlockedFolderIds) && (
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                startInlineCreate(node, "note");
              }}
              className={cn("h-6 w-6 items-center justify-center rounded text-tx-tertiary hover:bg-app-active", actionVisibility)}
              title={t("treeUi.newDocument")}
              aria-label={t("treeUi.newDocumentIn", { title: node.title })}
            >
              <Plus size={13} />
            </button>
          )}
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              const rect = event.currentTarget.getBoundingClientRect();
              openMenuAt(rect.right, rect.bottom + 4, node.id, "knowledge-node");
            }}
            className={cn("h-6 w-6 items-center justify-center rounded text-tx-tertiary hover:bg-app-active", actionVisibility)}
            title={t("treeUi.more")}
          ><MoreHorizontal size={14} /></button>
        </div>
        {isExpanded && (
          <>
            {childNodes.map((child) => renderNode(child, depth + 1))}
            {draft?.parentId === node.id && renderDraft(depth + 1)}
          </>
        )}
      </div>
    );
  };

  const rootNodes = children.get(null) || [];
  const ownedRoots = rootNodes.filter((node) => !node.sharedRootId);
  const sharedRoots = rootNodes.filter((node) => Boolean(node.sharedRootId));
  const ownedNoteCount = countOwnedNotes(nodes);

  // 面板框架：把当前空间笔记数上报给面板头（侧栏「文档树」标题后的计数）
  useEffect(() => {
    reportPanelCount("tree", ownedNoteCount);
  }, [ownedNoteCount]);
  const currentSortMode = loadKnowledgeTreeSortMode();
  const hasRootDraft = draft?.parentId === null;
  const compactToolbar = variant === "mobile"
    || workspaceSurface === "web"
    || compactDesktopToolbar;

  useEffect(() => {
    if (!compactToolbar) setMobileActionsOpen(false);
  }, [compactToolbar]);

  const openFullTextSearch = useCallback(() => {
    actions.setSearchQuery(query.trim());
    actions.setViewMode("search");
    actions.setMobileSidebar(false);
    actions.setMobileView("list");
  }, [actions, query]);

  const changeSearchScope = useCallback((scope: "tree" | "content") => {
    if (scope === "content") {
      openFullTextSearch();
      return;
    }
    actions.setSearchQuery("");
    actions.setViewMode(state.selectedNotebookId ? "notebook" : "all");
  }, [actions, openFullTextSearch, state.selectedNotebookId]);

  const searchScope = state.viewMode === "search" ? "content" : "tree";

  useEffect(() => {
    if (!surfaceActive || searchScope !== "content") return;
    if (searchRef.current && document.activeElement === searchRef.current) return;
    setQuery((current) => current === state.searchQuery ? current : state.searchQuery);
  }, [searchScope, state.searchQuery, surfaceActive]);

  useEffect(() => {
    if (!surfaceActive || searchScope !== "content") return;
    const keyword = query.trim();
    if (keyword === state.searchQuery) return;
    const timer = window.setTimeout(() => actions.setSearchQuery(keyword), 180);
    return () => window.clearTimeout(timer);
  }, [actions, query, searchScope, state.searchQuery, surfaceActive]);

  const compactActionButtons = (
    <>
      <button
        type="button"
        onClick={() => startInlineCreate(null, "folder")}
        className={cn(
          "flex h-8 shrink-0 items-center justify-center rounded-md text-tx-tertiary hover:bg-app-bg hover:text-tx-primary",
          variant === "mobile" ? "w-8" : showAllNotesToolbar ? "w-7" : "w-6",
        )}
        title={t("treeUi.newRootFolder")}
      >
        <Plus size={variant === "mobile" ? 15 : 14} />
      </button>
      <button
        ref={mobileActionsButtonRef}
        type="button"
        onClick={() => setMobileActionsOpen((current) => !current)}
        className={cn(
          "flex h-8 shrink-0 items-center justify-center rounded-md text-tx-tertiary hover:bg-app-bg hover:text-tx-primary",
          variant === "mobile" ? "w-8" : showAllNotesToolbar ? "w-7" : "w-6",
        )}
        title={t("treeUi.moreTreeActions")}
        aria-label={t("treeUi.moreTreeActions")}
        aria-haspopup="menu"
        aria-expanded={mobileActionsOpen}
      >
        <MoreHorizontal size={15} />
      </button>
    </>
  );

  return (
    <section
      ref={rootRef}
      className={cn("relative flex min-h-0 min-w-0 flex-1 flex-col", className)}
      data-baseforge-knowledge-tree="embedded"
      data-knowledge-tree-variant={variant}
      data-knowledge-tree-compact-toolbar={compactToolbar ? "true" : "false"}
      data-sidebar-surface-active={surfaceActive ? "true" : "false"}
    >
      <div className={cn(
        "flex",
        controlsCollapsed && "hidden",
        variant === "mobile"
          ? "flex-col items-stretch gap-0.5 px-3 pb-1.5 pt-2"
          : compactToolbar
            ? "flex-col items-stretch gap-0.5 px-2 pb-1.5"
          : "items-center gap-0.5 px-2 pb-1.5",
      )}>
        <div className={compactToolbar
          ? cn("flex w-full items-center", showAllNotesToolbar ? "gap-2" : "gap-0")
          : "contents"}
        >
          <div className={cn(
            "flex min-w-0 items-center border border-app-border bg-app-bg",
            variant === "mobile"
              ? "w-full gap-1.5 rounded-lg px-2 py-1.5 shadow-sm"
              : compactToolbar
                ? "flex-1 gap-1.5 rounded-md px-1.5 py-1 shadow-sm"
              : "flex-1 gap-1.5 rounded-md px-1.5 py-1",
          )}>
            {!compactToolbar && (
              <KnowledgeSearchScopeSwitch
                scope={searchScope}
                compact
                onChange={changeSearchScope}
              />
            )}
            <Search size={variant === "mobile" ? 14 : 13} className="shrink-0 text-tx-tertiary" />
            <input
              ref={searchRef}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={searchScope === "content"
                ? t("treeUi.searchContentPlaceholder")
                : variant === "mobile" ? t("treeUi.searchMobilePlaceholder") : compactToolbar ? t("treeUi.searchFilterPlaceholder") : t("treeUi.searchFilterTreePlaceholder")}
              aria-label={searchScope === "content" ? t("treeUi.searchContentLabel") : t("treeUi.filterTreeLabel")}
              title={searchScope === "content" ? t("treeUi.searchContentLabel") : t("treeUi.filterTreeTitle")}
              className="min-w-0 flex-1 bg-transparent text-xs text-tx-primary outline-none placeholder:text-tx-tertiary"
              data-knowledge-tree-search=""
              data-search-scope={searchScope}
            />
            {query && <button type="button" onClick={() => setQuery("")} className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-tx-tertiary hover:bg-app-hover hover:text-tx-primary" aria-label={t("treeUi.clearFilter")}><X size={variant === "mobile" ? 15 : 12} /></button>}
            {compactToolbar && (
              <KnowledgeSearchScopeMenuButton
                scope={searchScope}
                onChange={changeSearchScope}
              />
            )}
          </div>
          {compactToolbar && !showAllNotesToolbar && compactActionButtons}
        </div>
        {compactToolbar && showAllNotesToolbar ? (
          <div className={cn(
            "grid w-full rounded-lg border border-app-border/70 bg-app-hover/40 px-0.5",
            variant === "mobile"
              ? "grid-cols-[minmax(0,1fr)_2rem_2rem]"
              : "grid-cols-[minmax(0,1fr)_1.75rem_1.75rem]",
          )}>
            <span
              className="min-w-0 border-r border-app-border/70 pr-0.5"
              data-knowledge-tree-all-notes-host="mobile-toolbar"
            />
            {compactActionButtons}
          </div>
        ) : !compactToolbar ? (
          <div className="contents">
            <button
              type="button"
              onClick={toggleAll}
              disabled={Boolean(query.trim()) || expandableFolderIds.length === 0}
              className="flex h-7 w-6 shrink-0 items-center justify-center rounded-md text-tx-tertiary hover:bg-app-hover hover:text-tx-primary disabled:cursor-default disabled:opacity-35 disabled:hover:bg-transparent disabled:hover:text-tx-tertiary"
              title={query.trim() ? t("treeUi.clearFilterToToggle") : toggleAllLabel}
              aria-label={toggleAllLabel}
            >
              {hasExpandedFolders ? <ChevronsUp size={14} /> : <ChevronsDown size={14} />}
            </button>
            <button
              type="button"
              onClick={() => startInlineCreate(null, "folder")}
              className="flex h-7 w-6 shrink-0 items-center justify-center rounded-md text-tx-tertiary hover:bg-app-hover hover:text-tx-primary"
              title={t("treeUi.newRootFolder")}
            >
              <Plus size={14} />
            </button>
            <button
              type="button"
              onClick={() => void reload()}
              disabled={loading}
              className="flex h-7 w-6 shrink-0 items-center justify-center rounded-md text-tx-tertiary hover:bg-app-hover hover:text-tx-primary disabled:opacity-50"
              title={t("treeUi.refreshTree")}
            >
              <RefreshCw size={13} className={loading ? "animate-spin" : undefined} />
            </button>
          </div>
        ) : null}
      </div>

      {compactToolbar && (
        <KnowledgeTreeDropdownMenu
          open={mobileActionsOpen}
          anchor={mobileActionsButtonRef.current}
          ariaLabel={t("treeUi.treeActions")}
          items={[
            ...KNOWLEDGE_TREE_SORT_OPTIONS.map((option, index) => ({
              value: `sort:${option.value}`,
              label: t(TREE_SORT_LABEL_KEYS[option.value]),
              checked: currentSortMode === option.value,
              sectionLabel: index === 0 ? t("treeUi.sortSection") : undefined,
            })),
            {
              value: "toggle",
              label: toggleAllLabel,
              disabled: Boolean(query.trim()) || expandableFolderIds.length === 0,
              separatorBefore: true,
            },
            { value: "refresh", label: t("treeUi.refreshFolder") },
            { value: "browse-mindmaps", label: t("treeUi.browseMindmaps"), checked: mindmapBrowseOpen, separatorBefore: true },
            ...(variant === "mobile" ? [{ value: "multi-select", label: t("treeUi.multiSelect"), separatorBefore: true }] : []),
          ]}
          onSelect={runMobileTreeAction}
          onClose={() => setMobileActionsOpen(false)}
        />
      )}

      {(selectedNodeIds.size > 1 || multiSelectMode) && (
        <KnowledgeTreeBatchToolbar
          count={selectedNodeIds.size}
          canMove={canBatchMove}
          canDelete={selectedNodes.length > 0 && selectedNodes.every((node) => node.access.capabilities.canDelete)}
          onMove={() => setBatchMoving(true)}
          onDelete={() => void removeSelected()}
          onClear={clearSelection}
        />
      )}

      <div
        className="relative min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain px-1 pb-3"
        data-swipe-blocker="knowledge-tree-scroll"
        onDragOver={(event) => {
          // 行内 dragover 已 preventDefault/stopPropagation；只有空白区才走到这里作根层落点。
          if (event.defaultPrevented) return;
          if (!event.dataTransfer.types.includes("application/x-baseforge-tree-node")) return;
          const sourceId = draggedTreeNodeIdRef.current || "";
          if (!sourceId || !canDropIntoRoot(sourceId)) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = "move";
        }}
        onDrop={(event) => {
          if (event.defaultPrevented) return;
          if (!event.dataTransfer.types.includes("application/x-baseforge-tree-node")) return;
          const sourceId = event.dataTransfer.getData("application/x-baseforge-tree-node") || draggedTreeNodeIdRef.current || "";
          if (!sourceId || !canDropIntoRoot(sourceId)) return;
          event.preventDefault();
          setTreeDropTarget(null);
          draggedTreeNodeIdRef.current = null;
          void dropToRoot(sourceId);
        }}
        onClick={(event) => {
          const target = event.target as HTMLElement;
          if (!target.closest("[data-knowledge-tree-select-id]")) clearSelection();
        }}
      >
        {mindmapBrowseOpen ? (
          <div data-knowledge-tree-mindmap-browse="">
            {mindmapNodes.length === 0 ? (
              <div className="flex flex-col items-center py-14 text-center">
                <TreePine size={28} className="mb-2 text-tx-tertiary/40" />
                <p className="text-xs text-tx-secondary">{t("treeUi.noMindmaps")}</p>
                <p className="mt-1 max-w-[230px] text-[10px] leading-relaxed text-tx-tertiary">{t("treeUi.noMindmapsHint")}</p>
              </div>
            ) : (
              mindmapNodes.map((node) => (
                <button
                  key={node.id}
                  type="button"
                  onClick={() => void openDocument(node)}
                  className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-app-hover"
                >
                  <NodeIcon node={node} size={15} />
                  <span className="min-w-0 flex-1 truncate text-xs text-tx-secondary">{node.title || t("treeUi.untitledMindmap")}</span>
                </button>
              ))
            )}
          </div>
        ) : loading && nodes.length === 0 ? (
          <div className="flex justify-center py-14"><Loader2 size={20} className="animate-spin text-tx-tertiary" /></div>
        ) : error ? (
          <div role="status" className="mx-2 mt-4 rounded-xl border border-app-border bg-app-surface/70 px-4 py-5 text-center shadow-sm">
            <span className="mx-auto flex h-9 w-9 items-center justify-center rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400">
              <CircleAlert size={18} aria-hidden="true" />
            </span>
            <p className="mt-3 text-sm font-medium text-tx-primary">{t("treeUi.loadErrorTitle")}</p>
            <p className="mx-auto mt-1 max-w-[250px] text-[11px] leading-relaxed text-tx-tertiary">
              {t("treeUi.loadErrorDesc")}
            </p>
            <button
              type="button"
              onClick={() => void reload()}
              className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-accent-primary px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-accent-primary/90"
            >
              <RefreshCw size={12} aria-hidden="true" />
              {t("treeUi.reload")}
            </button>
            <details className="mx-auto mt-3 max-w-[250px] text-left text-[10px] text-tx-tertiary">
              <summary className="cursor-pointer select-none text-center hover:text-tx-secondary">{t("treeUi.viewErrorDetails")}</summary>
              <p className="mt-1.5 break-words rounded-md bg-app-bg px-2 py-1.5 leading-relaxed">{error}</p>
            </details>
          </div>
        ) : filteredNodes.length === 0 && !sharedLoadError && !draft ? (
          <div className="flex flex-col items-center py-14 text-center">
            <TreePine size={28} className="mb-2 text-tx-tertiary/40" />
            <p className="text-xs text-tx-secondary">{query ? t("treeUi.noMatches") : t("treeUi.empty")}</p>
            {!query && <p className="mt-1 max-w-[230px] text-[10px] leading-relaxed text-tx-tertiary">{t("treeUi.emptyHint")}</p>}
          </div>
        ) : (
          <>
            {(ownedRoots.length > 0 || hasRootDraft) && (
              <div data-knowledge-tree-section="owned">
                <div className="flex items-center justify-between px-2 pb-1 pt-1 text-[10px] font-semibold uppercase tracking-wider text-tx-tertiary">
                  <span>{t("treeUi.currentSpace")}</span>
                  {variant !== "mobile" && (
                    <span
                      className="min-w-4 rounded-full bg-app-hover px-1.5 text-center leading-4"
                      aria-label={t("treeUi.currentSpaceNoteCount", { count: ownedNoteCount })}
                      data-knowledge-tree-notebook-count=""
                    >
                      {ownedNoteCount}
                    </span>
                  )}
                </div>
                {ownedRoots.map((node) => renderNode(node, 0))}
                {hasRootDraft && renderDraft(0)}
              </div>
            )}
            {sharedRoots.length > 0 && (
              <div className={cn("mt-2 border-t border-app-border pt-2", ownedRoots.length === 0 && !hasRootDraft && "mt-0 border-t-0 pt-0")} data-knowledge-tree-section="shared">
                <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-tx-tertiary">{t("treeUi.sharedWithMe")}</div>
                {sharedRoots.map((node) => renderNode(node, 0))}
              </div>
            )}
            {sharedLoadError && (
              <div className="mx-2 mt-2 flex items-center justify-between gap-2 rounded-md border border-amber-500/20 bg-amber-500/5 px-2.5 py-2 text-[10px] text-amber-600 dark:text-amber-400">
                <span className="min-w-0 flex-1 truncate" title={sharedLoadError}>{t("treeUi.sharedLoadFailed")}</span>
                <button type="button" onClick={() => void reload()} className="shrink-0 underline underline-offset-2">{t("treeUi.retry")}</button>
              </div>
            )}
          </>
        )}
        {permissionsNode && (
          <KnowledgeTreePermissionsDialog
            node={permissionsNode}
            onChanged={emitTreeChanged}
            onClose={() => setPermissionsNode(null)}
          />
        )}
        {passwordDialog && (
          <FolderPasswordDialog
            node={passwordDialog.node}
            mode={passwordDialog.mode}
            onClose={() => {
              setPasswordDialog(null);
              setPendingFolderAction(null);
            }}
            onUnlocked={(nodeId, unlockToken) => {
              setUnlockedFolderIds(rememberUnlockedFolder(nodeId, unlockToken));
              const pendingAction = pendingFolderAction?.nodeId === nodeId
                ? pendingFolderAction.action
                : null;
              setPendingFolderAction(null);
              const target = nodes.find((node) => node.id === nodeId);
              if (pendingAction === "select" && target) {
                selectFolder(target);
              } else if (pendingAction === "toggle") {
                setNodeExpanded(nodeId, true);
                if (target && !target.sharedRootId) {
                  void knowledgeTreeApi.update(nodeId, { isExpanded: true }).catch(() => undefined);
                }
              }
            }}
            onChanged={(nodeId, isPasswordProtected) => {
              setUnlockedFolderIds(forgetUnlockedFolder(nodeId));
              if (isPasswordProtected) {
                setNodeExpanded(nodeId, false);
              }
              setNodes((current) => current.map((node) => (
                node.id === nodeId
                  ? { ...node, isPasswordProtected: isPasswordProtected ? 1 : 0, ...(isPasswordProtected ? { isExpanded: 0 } : {}) }
                  : node
              )));
              emitTreeChanged("folder-password-changed");
            }}
          />
        )}
        {movingNode && <MovePanel node={movingNode} nodes={visibleNodes.filter((node) => isFolderUnlocked(node, unlockedFolderIds))} children={allChildren} onMoved={() => void reload()} onClose={() => setMovingNode(null)} />}
        {batchMoving && (
          <KnowledgeTreeBatchMovePanel
            selectedNodes={selectedNodes}
            nodes={visibleNodes}
            targetNodes={visibleNodes.filter((node) => isFolderUnlocked(node, unlockedFolderIds))}
            onMoved={() => {
              clearSelection();
              emitTreeChanged("nodes-batch-moved");
            }}
            onClose={() => setBatchMoving(false)}
          />
        )}
      </div>
      <KnowledgeTreeNodeMenu
        menu={menu}
        menuRef={menuRef}
        node={menuNode}
        nodes={visibleNodes.filter((node) => isFolderUnlocked(node, unlockedFolderIds))}
        onClose={closeMenu}
        onOpen={openDocument}
        onSplit={openSplit}
        onCreate={startInlineCreate}
        onRename={rename}
        onMove={setMovingNode}
        onPassword={(node) => {
          setPendingFolderAction(null);
          setPasswordDialog({ node, mode: "manage" });
        }}
        isNodeUnlocked={(node) => isFolderUnlocked(node, unlockedFolderIds)}
        onUnlockNode={(node) => {
          setPendingFolderAction(null);
          setPasswordDialog({ node, mode: "unlock" });
        }}
        onPermissions={setPermissionsNode}
        onDelete={remove}
        onReload={reload}
        onNotePatched={patchNoteStatus}
      />

      {/* 知识树触发的 Yuque 导入面板：目标笔记本由 fallback 解析（folder/null 时后端自动建"Yuque 导入"） */}
      {yuqueImportNotebookId !== null && (
        <div
          className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/40 p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setYuqueImportNotebookId(null);
          }}
        >
          <div className="w-full max-w-lg max-h-[82vh] overflow-y-auto rounded-xl border border-app-border bg-app-elevated p-5 shadow-2xl">
            <div className="mb-3 flex items-center justify-between gap-3">
              <span className="text-sm font-medium text-tx-primary">{t("treeUi.importFromYuque")}</span>
              <button
                type="button"
                onClick={() => setYuqueImportNotebookId(null)}
                className="rounded-md p-1 text-tx-tertiary hover:bg-app-hover hover:text-tx-primary"
                aria-label="close"
              >
                <X size={16} />
              </button>
            </div>
            <YuqueImport defaultNotebookId={yuqueImportNotebookId ?? undefined} />
          </div>
        </div>
      )}
    </section>
  );
}

export default KnowledgeTreePanel;
