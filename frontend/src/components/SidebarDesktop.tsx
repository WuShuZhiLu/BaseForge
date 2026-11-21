/**
 * SidebarDesktop —— 原型 r15 侧栏的 React 实现（批次 A+B+C）
 *
 * 视觉与交互事实源：docs/product/base-notes-current.backup-20261017-r15.html
 * 规格：docs/product/impl-brief-01-sidebar.md
 *
 * 与旧 SidebarMobile 并存：旧 SidebarMobile 已从 App.tsx 摘除，本组件为当前唯一生效侧栏。
 * 范围：头部（位置/搜索/筛选）+ 三面板（知识库/标签/打开的编辑器）
 *      + 知识树嵌套/折叠/搜索/筛选 + 专注模式 + 行级菜单
 *      + 拖拽 + 面板沉底 + 区段拖拽排序。
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  Ellipsis,
  Home,
  Link2,
  ListTodo,
  Plus,
  Search,
  Sparkles,
  KanbanSquare,
  Users,
  X,
} from "lucide-react";
import { useTranslation } from "react-i18next";

import { useApp, useAppActions } from "@/store/AppContext";
import { SplitView } from "@/components/ui/split-view";
import { confirm } from "@/components/ui/confirm";
import { api, getCurrentWorkspace, setCurrentWorkspace } from "@/lib/api";
import { cn } from "@/lib/utils";
import {
  knowledgeTreeApi,
  type KnowledgeTreeNode,
} from "@/lib/knowledgeTreeApi";
import {
  FILTER_SCOPE_VALUES,
  SECTION_DRAG_TYPE,
  SECTION_IDS,
  SECTION_ORDER_KEY,
  applyOptimisticMove,
  buildChildrenMap,
  buildRows,
  isAnyFolderExpanded,
  isRootNotebookNode,
  normalizeSectionOrder,
  type ExpandedSet,
  type FilterScope,
  type SectionId,
} from "@/lib/sidebarTreeModel";
import { descendantNotebookResources } from "@/lib/knowledgeTreeDescendants";
import { useRemoteLinkedNoteIds } from "@/lib/remoteNoteSync";
import {
  exportNoteAsImage,
  exportSingleNote,
  exportSingleNoteAsPDF,
} from "@/lib/exportService";
import {
  exportNotebookAsFormat,
  type NotebookExportFormat,
} from "@/lib/notebookFormatExport";
import { KnowledgeTreeBatchMovePanel } from "@/components/KnowledgeTreeBatchActions";
import NotebookShareDialog from "@/components/NotebookShareDialog";
import ShareModal from "@/components/ShareModal";
import type { NoteListItem, Notebook, Tag, Workspace } from "@/types";
import { BUILTIN_PLUGINS, isBuiltinPluginEnabled } from "@/plugins/builtin/registry";
import { TasksMiniPanel, PmMiniPanel } from "@/plugins/builtin/MiniPanels";
import { KnowledgeTreeCreateDropdown, type KnowledgeTreeCreateMenuState } from "@/components/KnowledgeTreeCreateMenuRuntime";
import { importContentIntoKnowledgeTree, resolvePhysicalNotebookId } from "@/components/knowledgeTreeImport";
import {
  createKnowledgeBaseInKnowledgeTree,
  createNoteFromTemplateInKnowledgeTree,
  createSheetInKnowledgeTree,
} from "@/components/knowledgeTreeCreateExtras";
import { KnowledgeTreeTargetPicker, type KnowledgeTreeTargetOption, type KnowledgeTreeTargetPick } from "@/components/KnowledgeTreeTargetPicker";
import NoteTemplatePickerDialog from "@/components/NoteTemplatePickerDialog";
import {
  KNOWLEDGE_CREATE_MENU_ITEMS,
  KNOWLEDGE_IMPORT_MENU_ITEMS,
} from "@/lib/knowledgeTreeActionMenuItems";
import type { KnowledgeTreeInlineCreateKind } from "@/lib/knowledgeTreeInlineCreate";
import type { KnowledgeTreeImportRequest } from "@/components/KnowledgeTreePanel";
import YuqueImport from "@/components/YuqueImport";
import { toast } from "@/lib/toast";
import {
  KNOWLEDGE_TREE_SORT_CHANGED_EVENT,
  loadKnowledgeTreeSortMode,
  saveKnowledgeTreeSortMode,
  type KnowledgeTreeSortMode,
} from "@/lib/knowledgeTreeSort";
import { pushAppPathState, replaceAppPathState, resolveCurrentAppPathname, hasInAppForwardNavigationOccurred } from "@/lib/appPathNavigation";
import { kbNoteAppPath, kbOverviewAppPath, KB_ROOT_APP_PATH, moduleAppPath, routeSegmentMatches, toKbSegment, toNoteSegment } from "@/lib/appRoute";
import { realtime } from "@/lib/realtime";
import { sidebarPanelFor, type SidebarPanelId } from "@/lib/viewRegistry";
import { pushSheetAppPath } from "@/lib/sheetDeepLink";
import FilesSidePanel from "@/components/sidebar/FilesSidePanel";
import ProjectsSidePanel from "@/components/sidebar/ProjectsSidePanel";
import SharesSidePanel from "@/components/sidebar/SharesSidePanel";
import SidebarSpaceDialogs, { type SpaceDialogKind } from "@/components/sidebar/SidebarSpaceDialogs";
import PluginsSidePanel from "@/components/sidebar/PluginsSidePanel";
import TrashSidePanel from "@/components/sidebar/TrashSidePanel";
import KbBatchBar from "@/components/sidebar/KbBatchBar";
import KbSearchPopup from "@/components/sidebar/KbSearchPopup";
import KbRowMenu from "@/components/sidebar/KbRowMenu";
import { KbMoreMenu, TagsMoreMenu } from "@/components/sidebar/PanelMoreMenu";
import SectionHeader from "@/components/sidebar/SectionHeader";
import OpenEditorsPanel, { CloseAllTabsButton } from "@/components/sidebar/DesktopOpenEditorsPanel";
import DesktopFavoritesPanel, { ClearAllFavoritesButton } from "@/components/sidebar/DesktopFavoritesPanel";
import KbSectionHeader from "@/components/sidebar/KbSectionHeader";
import KbTreeRows from "@/components/sidebar/KbTreeRows";
import TagListPanel from "@/components/sidebar/TagListPanel";
import type { RenamingState, RowMenuState, TagNodeRow } from "@/components/sidebar/sidebarPanelTypes";
import { getNextTabAfterClose, useTabNoteOpener } from "@/hooks/useTabNoteOpener";
import { useNoteLoader } from "@/hooks/useNoteLoader";
import { useSortableDrag } from "@/hooks/useSortableDrag";

// 侧栏宽度不在这里维护（DESIGN-AUDIT 2.9）：唯一真相源是 AppContext 的 state.sidebarWidth，
// 拖拽把手也只有一个，在 App.tsx 的 SidebarResizeHandle。此处曾有一套 local state + 自带把手，
// 导致「拖 App.tsx 的把手侧栏纹丝不动、只把 SearchCenter 的搜索框偏移改错」，已删除。

// 树的数据模型（FilterScope / SectionId / buildRows / applyOptimisticMove 等）已搬到
// lib/sidebarTreeModel.ts（DESIGN-AUDIT 2.1 S5a）：纯函数出库后可单测，此前树的行序与
// 拖拽落点正确性一条测试都没有。本文件只保留会返回 JSX 的那几个工具。

/** 新建菜单可创建的节点类型（与创建菜单运行时的 kind 一致，复用行内新建的同名联合类型）。 */
type CreateNodeKind = KnowledgeTreeInlineCreateKind;

/**
 * 延迟创建的占位节点：本地先渲染命名输入框，确认提交时才发创建请求。
 * 只填树渲染（行构建/图标/折叠）用得到的字段。
 */
function buildCreatePlaceholderNode(tempId: string, parentId: string | null, kind: CreateNodeKind, title: string): KnowledgeTreeNode {
  return {
    id: tempId,
    userId: "",
    workspaceId: null,
    scopeKey: "",
    parentId,
    nodeType: kind === "folder" ? "folder" : "note",
    resourceType: kind === "folder" ? "notebook" : "note",
    resourceId: "",
    title,
    icon: null,
    contentFormat: null,
    colorMark: null,
    noteType: kind,
    sortOrder: Number.MAX_SAFE_INTEGER,
    isExpanded: 0,
    isDeleted: 0,
    childCount: 0,
    createdAt: "",
    updatedAt: "",
    access: {
      nodeId: tempId,
      rolePreset: "editor",
      capabilities: {
        canView: true, canComment: true, canCreate: true, canEdit: true, canDelete: true,
        canMove: true, canDownload: true, canReshare: true, canManageMembers: false,
      },
      source: "direct",
      sourceNodeId: null,
    },
  };
}

export default function SidebarDesktop() {
  const { t } = useTranslation();
  const { state } = useApp();
  const actions = useAppActions();

  const [nodes, setNodes] = useState<KnowledgeTreeNode[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState<FilterScope>("all");
  // 搜索筛选 scope ⇄ URL（?scope=all|notebook|document|folder|favorite|tag）：
  // 与 ?q= 同款握手（回灌置标记让写侧让位）。遗留值 note/folder 中 note 已并入 document。
  const applyingRouteScopeRef = useRef(false);
  const scopeRef = useRef(scope);
  scopeRef.current = scope;
  // 回灌只由 route 变化驱动（不得依赖 scope 本身——否则用户改 scope 后会被
  // URL 旧值弹回，形成「切不回全部」的死锁）。
  useEffect(() => {
    const routeScope = state.route.scope;
    const normalized: FilterScope | null =
      routeScope === "note" || routeScope === "document" ? "document"
        : FILTER_SCOPE_VALUES.includes(routeScope as FilterScope) ? (routeScope as FilterScope)
          : null;
    if (!normalized || normalized === scopeRef.current) return;
    applyingRouteScopeRef.current = true;
    setScope(normalized);
  }, [state.route]);
  useEffect(() => {
    if (applyingRouteScopeRef.current) {
      applyingRouteScopeRef.current = false;
      return;
    }
    const params = new URLSearchParams(window.location.search);
    const current = params.get("scope") ?? "all";
    if (current === scope) return;
    if (scope === "all") params.delete("scope");
    else params.set("scope", scope);
    const qs = params.toString();
    replaceAppPathState(`${resolveCurrentAppPathname()}${qs ? `?${qs}` : ""}`);
  }, [scope]);
  const [spaceOpen, setSpaceOpen] = useState(false);
  const [expanded, setExpanded] = useState<ExpandedSet>(() => new Set());

  // 标签树状态
  const [tags, setTags] = useState<Tag[]>([]);
  const [tagDocs, setTagDocs] = useState<Record<string, NoteListItem[]>>({});
  const [tagsExpanded, setTagsExpanded] = useState<ExpandedSet>(() => new Set());
  const [tagsLoading, setTagsLoading] = useState(true);

  // 专注模式（=知识库「进入态」）：面板显示库列表 ⇄ 该库目录树的两级态。
  // 唯一真相是 URL（/kb/:id[.../notes/:n]）：进入/退出只写 URL，由此处的
  // route 派生 effect 回灌本地 state；刷新/前进/后退天然恢复，无需 localStorage。
  const [focusRootId, setFocusRootId] = useState<string | null>(null);

  // 搜索结果弹层（搜当前空间标签+文档）
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchDocs, setSearchDocs] = useState<NoteListItem[]>([]);
  const [searchFetching, setSearching] = useState(false);
  // 搜索范围：进入知识库后默认「库内」，可切「全空间」；未进入恒为全空间
  const [searchScope, setSearchScope] = useState<"kb" | "all">("all");
  const [searchTagOpen, setSearchTagOpen] = useState<string | null>(null);

  // 行级菜单
  const [rowMenu, setRowMenu] = useState<RowMenuState | null>(null);
  // 行菜单里的“移动 / 分享”入口状态（侧栏内置面板/弹窗，无需离开当前页）。
  const [moveNodeId, setMoveNodeId] = useState<string | null>(null);
  const [shareNote, setShareNote] = useState<{ id: string; title: string } | null>(null);
  const [shareNotebook, setShareNotebook] = useState<Notebook | null>(null);

  // 重命名（行内 input）。isNew = 刚新建、正处于"先建后改名"流程：
  // 这种情况下取消/清空名字要真正把节点删掉，否则"取消"只是个装饰按钮。
  const [renaming, setRenaming] = useState<RenamingState>(null);
  // 延迟创建的占位节点（tempId + 完整节点）：reload 全量覆盖时据此保回占位行
  const createDraftRef = useRef<{ tempId: string; placeholder: KnowledgeTreeNode } | null>(null);
  const createTempSeqRef = useRef(0);

  // 区段折叠 + 排序（折叠状态持久化）
  const SECTION_COLLAPSED_KEY = "baseforge-next-sidebar-sections-collapsed";
  const [collapsedSections, setCollapsedSections] = useState<Set<SectionId>>(() => {
    try {
      const saved = localStorage.getItem(SECTION_COLLAPSED_KEY);
      if (saved) return new Set((saved.split(",") as SectionId[]).filter(Boolean));
    } catch { /* ignore */ }
    return new Set();
  });
  useEffect(() => {
    try { localStorage.setItem(SECTION_COLLAPSED_KEY, Array.from(collapsedSections).join(",")); } catch { /* ignore */ }
  }, [collapsedSections]);
  const [sectionOrder, setSectionOrder] = useState<SectionId[]>(() => {
    try {
      const saved = localStorage.getItem(SECTION_ORDER_KEY);
      // 旧数据只有三个区段（收藏是后加的），补齐交给归一化，不要在这里写死排列。
      if (saved) return normalizeSectionOrder(saved.split(",") as SectionId[]);
    } catch { /* ignore */ }
    return ["kb", "tags", "editors", "star"];
  });

  // 定位高亮
  const [flashId, setFlashId] = useState<string | null>(null);

  // 侧栏宽度：读 AppContext 的单一真相源（DESIGN-AUDIT 2.9），本组件不再持有 local state。
  const sidebarWidth = state.sidebarWidth;

  // 空间列表（头部位置按钮弹出）
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [currentWs, setCurrentWs] = useState<string>(() => getCurrentWorkspace());

  // ===== 侧栏面板（DESIGN-AUDIT 2.1）：从主区 viewMode 推导，不再自己存状态 =====
  // 此前这里是 local state + 事件总线 + 三张手写映射表 + 一个"挂载早于路由恢复"的兜底 ref，
  // 四处只要有一处不同步就出现"刷新后侧栏停在旧面板"。实际上侧栏面板从来只由主区视图决定
  // （rail 点击同时改两者），唯一例外是插件迷你面板——它压过推导值，所以单独留一个 override。
  // 侧栏内嵌打开的插件面板（runtimeId / "tasks"），null = 未打开
  const [openPluginPanel, setOpenPluginPanel] = useState<string | null>(null);
  const sidebarView: SidebarPanelId = openPluginPanel ? "kb" : sidebarPanelFor(state.viewMode);

  // 收藏 / 回收站 / 文件数据
  const [starDocs, setStarDocs] = useState<NoteListItem[]>([]);
  /** 远程投影笔记（正文读写远程文件）：树行/搜索结果上打个云朵角标区分 */
  const remoteLinkedNoteIds = useRemoteLinkedNoteIds();
  // 插件列表（后端 GET /plugins）
  // 插件面板入口上的计数（市场条目数 / 可用更新数），带 5 分钟缓存的轻量请求
  // 空间浮层：创建/加入/成员管理互斥，用一个值表达（原先是三个 boolean）
  const [spaceDialog, setSpaceDialog] = useState<SpaceDialogKind>(null);
  // 知识库面板：＋ 新建菜单（复用旧版 KnowledgeTreeCreateDropdown）与 ⋮ 更多菜单（排序/折叠/刷新）
  const [createMenuState, setCreateMenuState] = useState<KnowledgeTreeCreateMenuState | null>(null);
  // 区段头的「导入」菜单：与新建菜单分开挂载（只列导入项），互不干扰锚点。
  // 触发点：区段头 ⬇、行菜单「导入」。
  const [importMenuState, setImportMenuState] = useState<KnowledgeTreeCreateMenuState | null>(null);
  // 根级（parentId === null）先选类型、再选目标知识库：记录待执行的动作与所选类型名。
  const [pickerState, setPickerState] = useState<{
    action: "create" | "import";
    id: string;
    formatLabel: string;
    anchor: DOMRect;
  } | null>(null);
  // 「从模板新建」的模板选择对话框（模板项没有 inline create kind，单独走）。
  const [templatePicker, setTemplatePicker] = useState<{ parentId: string | null } | null>(null);
  // Yuque 导入模态：null = 关闭；非 null = 目标笔记本 id（fallback 由 YuqueImport 处理）
  const [yuqueImportNotebookId, setYuqueImportNotebookId] = useState<string | null>(null);
  const [sortMode, setSortMode] = useState<KnowledgeTreeSortMode>(() => loadKnowledgeTreeSortMode());
  const [kbMoreOpen, setKbMoreOpen] = useState<{ x: number; y: number } | null>(null);
  const [tagsMoreOpen, setTagsMoreOpen] = useState<{ x: number; y: number } | null>(null);
  // 独立插件模块（待办）：界面与知识库无关，侧栏只显示插件自己的顶块与内容
  const standalonePluginPanel = openPluginPanel === "tasks";
  // 知识树统一选中系统：单选/ctrl 多选/shift 范围选；点空白清空
  const [selectedNodeIds, setSelectedNodeIds] = useState<Set<string>>(() => {
    try {
      const saved = localStorage.getItem("baseforge-next-sidebar-selection");
      const parsed = saved ? (JSON.parse(saved) as string[]) : [];
      return new Set(Array.isArray(parsed) ? parsed : []);
    } catch {
      return new Set();
    }
  });
  const selectionAnchorRef = useRef<string | null>(null);


  // 待办视图自带迷你面板；离开待办就收起（其他视图的迷你面板由插件 UI 自行打开）
  useEffect(() => {
    setOpenPluginPanel(state.viewMode === "tasks" ? "tasks" : null);
  }, [state.viewMode]);




  // 插件工作区「打开侧栏面板」按钮 → 打开对应迷你面板（面板本身压过推导值，侧栏自然落回知识库）
  useEffect(() => {
    const onOpenPanel = (event: Event) => {
      const id = (event as CustomEvent<{ id: string }>).detail?.id;
      if (!id) return;
      setOpenPluginPanel(id);
    };
    window.addEventListener("baseforge:open-plugin-panel", onOpenPanel);
    return () => window.removeEventListener("baseforge:open-plugin-panel", onOpenPanel);
  }, []);


  // 侧栏面板由 viewMode 推导后，"PM 主区激活时侧栏跟随""三区联动"这两个同步 effect
  // 和它们各自的映射表都成了恒等变换（推导值一定等于表里的值），一并删除。

  // 统一打开链路：页签/知识树/搜索/收藏的笔记打开共用 openNoteFromTab（协调器 + 404 自愈）
  const openNoteFromTab = useTabNoteOpener();
  const { loadNote, cancelNoteLoad } = useNoteLoader();

  // 收藏区段数据：收藏已并入知识库面板区段（不再是独立视图），挂载与笔记变更时刷新
  const reloadStar = useCallback(() => {
    api.getNotes({ isFavorite: "1" }).then((items) => setStarDocs(items)).catch(() => undefined);
  }, []);
  useEffect(() => {
    reloadStar();
    const onKbChanged = () => reloadStar();
    // baseforge:notes-changed = api.updateNote 在收藏状态变化时广播（菜单/编辑器/列表都能触发）
    const onNotesChanged = () => reloadStar();
    window.addEventListener("baseforge:knowledge-tree-changed", onKbChanged);
    window.addEventListener("baseforge:notes-changed", onNotesChanged);
    return () => {
      window.removeEventListener("baseforge:knowledge-tree-changed", onKbChanged);
      window.removeEventListener("baseforge:notes-changed", onNotesChanged);
    };
  }, [reloadStar]);


  // 主区工作区切分组（如安装后跳「已安装」）时，侧栏分类跟着高亮，两边只有一套分组


  // 排序模式：保存并广播（本组件监听变化重排），与其他消费方共享
  const applySortMode = useCallback((mode: KnowledgeTreeSortMode) => {
    setSortMode(mode);
    saveKnowledgeTreeSortMode(mode);
  }, []);

  useEffect(() => {
    const onSortChanged = (event: Event) => {
      const mode = (event as CustomEvent<{ mode: KnowledgeTreeSortMode }>).detail?.mode;
      if (mode) setSortMode(mode);
    };
    window.addEventListener(KNOWLEDGE_TREE_SORT_CHANGED_EVENT, onSortChanged);
    return () => window.removeEventListener(KNOWLEDGE_TREE_SORT_CHANGED_EVENT, onSortChanged);
  }, []);

  /** 延迟创建：先乐观插入占位节点立刻显示命名输入框，确认提交时才发创建请求（commitRename）。 */
  const beginCreateDraft = useCallback((parentId: string | null, kind: CreateNodeKind) => {
    // 上一个 draft 尚未提交/取消时直接覆盖会让其占位行无人认领（幽灵行），
    // 先移除旧占位行并丢弃旧 draft，再开新 draft
    const previous = createDraftRef.current;
    if (previous) {
      createDraftRef.current = null;
      setNodes((cur) => cur.filter((n) => n.id !== previous.tempId));
    }
    const titleKeys: Record<string, string> = {
      folder: "sidebarShellUi.newFolder", note: "sidebarShellUi.newDocument", markdown: "sidebarShellUi.newMarkdown",
      mindmap: "sidebarShellUi.newMindmap", sheet: "sidebarShellUi.newSheet", plain: "sidebarShellUi.newPlainText", board: "sidebarShellUi.newBoard",
    };
    // 根级新建的 folder 即知识库（新建菜单根级只有「新建知识库」一项），默认名不能是「新建文件夹」
    const title = kind === "folder" && parentId === null ? t("sidebarShellUi.newKnowledgeBase") : t(titleKeys[kind]);
    const tempId = `temp-create-${++createTempSeqRef.current}`;
    const placeholder = buildCreatePlaceholderNode(tempId, parentId, kind, title);
    createDraftRef.current = { tempId, placeholder };
    setNodes((cur) => [...cur, placeholder]);
    if (parentId) setExpanded((cur) => new Set(cur).add(parentId));
    setRenaming({ kind: "kb", id: tempId, value: title, isNew: true, createDraft: { parentId, kind } });
  }, [t]);

  /** + 新建菜单的统一创建入口（复用旧版节点创建语义） */
  const handleCreate = useCallback((parentId: string | null, kind: CreateNodeKind) => {
    setCreateMenuState(null);
    beginCreateDraft(parentId, kind);
  }, [beginCreateDraft]);

  // 知识树「导入」：与 KnowledgeTreePanel 的导入 effect 同一套实现（文件选择器 + 入库 + 刷新）。
  // 目标永远明确：调用方给的就是用户选中的节点（或目标弹层选出的库），不再兜底到「第一个库」。
  const handleImport = useCallback(async (parent: KnowledgeTreeNode | null, importKind: KnowledgeTreeImportRequest["kind"]) => {
    setCreateMenuState(null);
    setImportMenuState(null);
    const options = { parent, nodes, fallbackNotebookId: null };
    try {
      // Yuque 走模态流程（只需物理 notebookId，与文件选择器无关）
      if (importKind === "yuque") {
        setYuqueImportNotebookId(await resolvePhysicalNotebookId(options));
        return;
      }
      const imported = await importContentIntoKnowledgeTree(importKind, options);
      if (!imported) return;
      if (parent) setExpanded((cur) => new Set(cur).add(parent.id));
      window.dispatchEvent(new CustomEvent("baseforge:knowledge-tree-changed"));
      // sheet 笔记走深链打开；excel 导入后直接打开生成的表格
      if (importKind === "excel") pushSheetAppPath(imported.id);
      else void openNoteFromTab(imported.id);
      actions.refreshNotes();
      actions.refreshNotebooks();
    } catch (error) {
      toast.error((error as Error)?.message || t("sidebarShellUi.importFailed"));
    }
  }, [nodes, openNoteFromTab, actions, t]);

  /** 打开目标选择弹层（根路径：先选类型，再选目标知识库）。 */
  const openPicker = useCallback((action: "create" | "import", id: string, anchor: DOMRect) => {
    const labelKey = action === "create"
      ? KNOWLEDGE_CREATE_MENU_ITEMS.find((item) => item.id === id)?.labelKey
      : KNOWLEDGE_IMPORT_MENU_ITEMS.find((item) => item.kind === id)?.labelKey;
    if (!labelKey) return;
    setPickerState({ action, id, formatLabel: t(labelKey), anchor });
    if (action === "create") setCreateMenuState(null);
    else setImportMenuState(null);
  }, [t]);

  /** 在明确的目标节点上执行新建/导入（目标弹层选完库、或行菜单直接指定节点）。 */
  const runAction = useCallback((action: "create" | "import", id: string, node: KnowledgeTreeNode) => {
    if (action === "import") {
      void handleImport(node, id as KnowledgeTreeImportRequest["kind"]);
      return;
    }
    if (id === "template") {
      setTemplatePicker({ parentId: node.id });
      return;
    }
    if (id === "sheet") {
      void createSheetInKnowledgeTree(node.id);
      return;
    }
    const item = KNOWLEDGE_CREATE_MENU_ITEMS.find((entry) => entry.id === id);
    if (!item?.kind) return;
    void handleCreate(node.id, item.kind);
  }, [handleCreate, handleImport]);

  /** 目标弹层选定：新建知识库（先建后继续），或落到选中的库。 */
  const handlePickTarget = useCallback(async (target: KnowledgeTreeTargetPick) => {
    const pending = pickerState;
    if (!pending) return;
    setPickerState(null);
    if (target.kind === "notebook") {
      const node = nodes.find((candidate) => candidate.id === target.id && !candidate.isDeleted);
      if (node) runAction(pending.action, pending.id, node);
      return;
    }
    try {
      const kb = await createKnowledgeBaseInKnowledgeTree();
      setExpanded((cur) => new Set(cur).add(kb.id));
      // 「新建知识库 + 文件夹」= 只建库，直接进入行内重命名（不再建一个空文件夹）
      if (pending.action === "create" && pending.id === "folder") {
        setRenaming({ kind: "kb", id: kb.id, value: kb.title, isNew: true });
        return;
      }
      runAction(pending.action, pending.id, kb);
    } catch (error) {
      toast.error((error as Error)?.message || t("kbDetailUi.createFailed"));
    }
  }, [pickerState, nodes, runAction, t]);

  const spaceRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const searchContainerRef = useRef<HTMLDivElement>(null);
  const searchPopupRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const renameInputRef = useRef<HTMLInputElement>(null);
  const treeRootRef = useRef<HTMLDivElement>(null);
  const panelScrollRef = useRef<HTMLDivElement>(null);

  // ---- 数据加载 ----
  // 并发 reload 的序号：只认最新一次请求的结果，避免早发出的旧响应后到、
  // 把刚拖好的顺序又盖回旧顺序（拖拽后多路 baseforge:knowledge-tree-changed 会同时触发 reload）。
  const reloadSeqRef = useRef(0);
  const reload = useCallback(async () => {
    const seq = ++reloadSeqRef.current;
    try {
      const response = await knowledgeTreeApi.list();
      if (seq !== reloadSeqRef.current) return;
      const loaded = Array.isArray(response?.nodes) ? response.nodes : [];
      // 延迟创建进行中：全量覆盖会把占位行冲掉，保回占位直到 commit/cancel
      const draft = createDraftRef.current;
      setNodes(draft && !loaded.some((n) => n.id === draft.tempId) ? [...loaded, draft.placeholder] : loaded);
    } catch (error) {
      console.error("[SidebarDesktop] knowledge tree load failed:", error);
    } finally {
      if (seq === reloadSeqRef.current) setLoading(false);
    }
  }, []);

  const reloadTags = useCallback(async () => {
    try {
      const tagList = await api.getTags();
      setTags(tagList);
      // 拉每个标签的文档（并行）
      const results = await Promise.all(
        tagList.map(async (tag) => {
          try {
            const docs = await api.getNotesWithTag(tag.id);
            return [tag.id, docs] as const;
          } catch {
            return [tag.id, [] as NoteListItem[]] as const;
          }
        }),
      );
      setTagDocs(Object.fromEntries(results));
    } catch (error) {
      console.error("[SidebarDesktop] tags load failed:", error);
    } finally {
      setTagsLoading(false);
    }
  }, []);

  // 空间列表（头像/名称）：工作区资料被改动后由 workspace:updated 重新拉取，
  // 否则浮层里仍是挂载时的旧快照（头像上传/移除后不刷新）。
  const loadWorkspaces = useCallback(async () => {
    try {
      setWorkspaces(await api.getWorkspaces());
    } catch {
      // 保持现有列表：空间浮层已有兜底文案
    }
  }, []);

  useEffect(() => {
    void reload();
    void reloadTags();
    void loadWorkspaces();
    const onChange = () => void reload();
    const onTagChange = () => void reloadTags();
    const onWsChange = () => setCurrentWs(getCurrentWorkspace());
    window.addEventListener("baseforge:knowledge-tree-changed", onChange);
    window.addEventListener("baseforge:workspace-changed", onChange);
    window.addEventListener("baseforge:workspace-changed", onWsChange);
    window.addEventListener("baseforge:tags-changed", onTagChange);
    return () => {
      window.removeEventListener("baseforge:knowledge-tree-changed", onChange);
      window.removeEventListener("baseforge:workspace-changed", onChange);
      window.removeEventListener("baseforge:workspace-changed", onWsChange);
      window.removeEventListener("baseforge:tags-changed", onTagChange);
    };
  }, [reload, reloadTags, loadWorkspaces]);

  // 工作区资料（头像/名称）变更：后端在头像上传/移除后广播 workspace:updated。
  // 只刷新空间列表快照，不当作切空间（baseforge:workspace-changed 才走切换语义）。
  useEffect(() => realtime.on("workspace:updated", () => void loadWorkspaces()), [loadWorkspaces]);

  // 树默认全部折叠：不自动展开任何知识库。此前首次加载会把所有根层知识库
  // 一次性展开（v2 的「根层默认展开」），进来就是一大片展开状态，很吵；
  // 现在只在你点开某个库时展开它（单击根行/双击/深链回灌各自即时展开）。

  const switchSpace = useCallback((workspaceId: string) => {
    setCurrentWorkspace(workspaceId);
    setCurrentWs(workspaceId);
    window.dispatchEvent(new CustomEvent("baseforge:workspace-changed", { detail: { workspaceId } }));
    // 旧空间的文档不属于新空间：切空间即收起，避免笔记路径被写进新空间的 URL。
    actions.setActiveNote(null);
    actions.setMobileView("list");
    // 空间真相归 URL：带空间域的路径上切空间 = 改写 URL 空间段，内容层级
    // 落到新空间的同模块根（读侧回灌其余状态；旧空间的库/文档不跨空间携带）。
    const route = state.route;
    let target: string | null = null;
    if (route.kind === "kb" || route.kind === "note" || route.kind === "home") {
      target = moduleAppPath("notebook", workspaceId);
    } else if (route.kind === "module" && route.space) {
      target = moduleAppPath(route.viewMode, workspaceId);
    } else if (route.kind === "issue") {
      target = moduleAppPath("issues", workspaceId);
    }
    if (target) pushAppPathState(target);
  }, [actions, state.route]);

  // ---- 标签默认展开：BLE（首个），其余折叠 —— 原型 r15 的默认态是首个展开 ----
  // AppContext.tags 变化（TagInput 增删标签会 setTags）时同步标签面板
  useEffect(() => {
    void reloadTags();
  }, [state.tags, reloadTags]);

  useEffect(() => {
    if (!tags.length) return;
    setTagsExpanded((current) => {
      if (current.size > 0) return current;
      const next: ExpandedSet = new Set();
      if (tags[0]) next.add(tags[0].id);
      return next;
    });
  }, [tags]);

  // ---- 浮层关闭 ----
  useEffect(() => {
    if (!spaceOpen && !rowMenu && !searchOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!spaceRef.current?.contains(target)) setSpaceOpen(false);
      if (!menuRef.current?.contains(target)) setRowMenu(null);
      // 搜索弹层（portal 挂 body）：点弹层与搜索框之外关闭
      if (!searchPopupRef.current?.contains(target) && !searchContainerRef.current?.contains(target)) setSearchOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      // Esc 优先退专注（brief 4.5），其次关菜单/浮层，最后清空搜索
      if (rowMenu) { setRowMenu(null); return; }
      if (spaceOpen) { setSpaceOpen(false); return; }
      if (focusRootId) { exitKb(); return; }
      if (searchOpen) { setSearchOpen(false); return; }
      if (query) { setQuery(""); return; }
      if (renaming) setRenaming(null);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [spaceOpen, rowMenu, focusRootId, query, renaming, searchOpen]);

  // ---- 重命名 input 自动聚焦 ----
  // 全选只在进入重命名时执行一次：onChange 每次按键都生成新 renaming 对象，
  // 若 effect 依赖整个 renaming，会每次输入都重跑 select()（输入一字即全选被覆盖）。
  const renameSelectKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (!renaming) {
      renameSelectKeyRef.current = null;
      return;
    }
    const key = `${renaming.kind}:${renaming.id}`;
    if (renameSelectKeyRef.current === key) return;
    renameSelectKeyRef.current = key;
    requestAnimationFrame(() => renameInputRef.current?.select());
  }, [renaming]);

  // ---- 搜索弹层：防抖搜当前空间文档 + 本地过滤标签 ----
  useEffect(() => {
    const keyword = query.trim();
    if (!keyword) {
      setSearchOpen(false);
      setSearchDocs([]);
      return;
    }
    setSearchOpen(true);
    setSearching(true);
    // 在途请求作废标记：快速连续输入时旧响应不能覆盖新结果
    let stale = false;
    const timer = setTimeout(() => {
      api.searchNotes(keyword, 20)
        .then((items) => { if (!stale) setSearchDocs(items as NoteListItem[]); })
        .catch(() => { if (!stale) setSearchDocs([]); })
        .finally(() => { if (!stale) setSearching(false); });
    }, 250);
    return () => { stale = true; clearTimeout(timer); };
  }, [query]);

  // ---- 搜索面板 ----
  // 面板以 absolute 悬在头部下方、四边距 6px：宽度天然等于侧栏宽，不会越过侧栏压到编辑区。
  // （之前用 absolute + 定宽/portal 测距，既溢宽又多一层 JS，已移除）

  // ---- 搜索状态 ⇄ URL（?q= 叠加在当前路径上，replace 不污染历史）----
  // 写侧：与搜索请求同防抖节奏，停止输入 250ms 后 URL 稳定为 /当前路径?q=词；
  // 清空 → 移除 ?q=。lastUrlQRef 防止「URL 回灌 → 写侧 → 再回灌」的乒乓，
  // 并避免首帧把直开链接 ?q= 剥掉。AI/外部工具直达入口：/search?q=…。
  // ---- 搜索状态 ⇄ URL 握手 ----
  // 读侧（URL → 搜索框）：仅在 state.route 变化时运行；?q= 与本地不同才回灌，
  // 回灌前置 applyingRouteQRef 标记，写侧见标记即让位（防 StrictMode 双跑与
  // 「回灌覆盖用户输入」两个时序坑）。
  // 写侧（搜索框 → URL）：仅响应用户输入（标记未置位）；与 URL 现值对比相等
  // 则跳过（首帧直开 /search?q=x 时 URL 已正确，不剥 q）。
  const queryRef = useRef(query);
  queryRef.current = query;
  const applyingRouteQRef = useRef(false);
  useEffect(() => {
    if (!("q" in state.route)) return;
    const routeQ = (state.route as { q?: string }).q ?? "";
    if (routeQ === queryRef.current.trim()) return;
    applyingRouteQRef.current = true;
    setQuery(routeQ);
    setSearchOpen(Boolean(routeQ.trim()));
  }, [state.route]);
  useEffect(() => {
    if (applyingRouteQRef.current) {
      applyingRouteQRef.current = false;
      return;
    }
    const keyword = query.trim();
    const currentQ = new URLSearchParams(window.location.search).get("q") ?? "";
    if (keyword === currentQ) return;
    const base = resolveCurrentAppPathname();
    replaceAppPathState(keyword ? `${base}?q=${encodeURIComponent(keyword)}` : base);
  }, [query]);

  const matchedTags = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    if (!keyword) return [];
    return tags.filter((tag) => tag.name.toLowerCase().includes(keyword)).slice(0, 8);
  }, [tags, query]);

  const openSearchDoc = useCallback(async (docId: string) => {
    // 统一走协调器链路（此前裸 getNote + setActiveNote 绕过加载协调器与页签治理）
    setSearchOpen(false);
    setQuery("");
    await openNoteFromTab(docId);
  }, [openNoteFromTab]);

  // 标签文档懒加载（弹层内展开标签时拉一次）
  const tagDocsForSearch = useCallback(async (tagId: string) => {
    const cached = tagDocs[tagId];
    if (cached) return cached;
    try {
      const docs = await api.getNotesWithTag(tagId);
      setTagDocs((cur) => ({ ...cur, [tagId]: docs }));
      return docs;
    } catch {
      return [];
    }
  }, [tagDocs]);

  const childrenMap = useMemo(() => buildChildrenMap(nodes, sortMode), [nodes, sortMode]);

  // 文档计数预计算：避免每次 render 对每个文件夹 O(N) 遍历（大树下显著卡顿）
  const docCountMap = useMemo(() => {
    const counts = new Map<string, number>();
    const byParent = childrenMap;
    const count = (id: string) => {
      const cached = counts.get(id);
      if (cached !== undefined) return cached;
      let total = 0;
      for (const child of byParent.get(id) ?? []) {
        if (child.isDeleted) continue;
        if (child.nodeType !== "folder") total += 1;
        total += count(child.id);
      }
      counts.set(id, total);
      return total;
    };
    for (const node of nodes) {
      if (node.nodeType === "folder") count(node.id);
    }
    return counts;
  }, [nodes, childrenMap]);

  /** 根路径目标弹层的选项：根层知识库（未删除），权限随节点走。 */
  const rootTargets = useMemo<KnowledgeTreeTargetOption[]>(
    () => nodes
      .filter((node) => !node.isDeleted && node.parentId === null && node.resourceType === "notebook")
      .map((node) => ({
        id: node.id,
        title: node.title,
        canCreate: node.access?.capabilities?.canCreate !== false,
        noteCount: docCountMap.get(node.id) ?? 0,
      })),
    [nodes, docCountMap],
  );

  /** 文档 resourceId -> 根层知识库 resourceId（notebook id，URL 外名层用 notebook 实体 id，
   *  不用树节点 id——URL 表达「哪个库」，不表达「树里哪个格子」）。
   *  同时反查：notebook resourceId -> 树节点 id（URL 回灌侧栏聚焦态用）。 */
  const docRootMap = useMemo(() => {
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const map = new Map<string, string>();
    // URL 里的短段索引：URL 存的是短段（appRoute.toKbSegment/toNoteSegment），
    // 树里是完整 id，回灌时两种都要能查到。
    const mapBySegment = new Map<string, string>();
    const kbNodeByResourceId = new Map<string, string>();
    const kbNodeBySegment = new Map<string, string>();
    // 根节点自身先登记：空库（无任何文档）也要能回灌聚焦态，否则进入空库时
    // 反查落空 → focusRootId 被清成 null → 界面自动弹回列表（无法在库内新建）。
    for (const node of nodes) {
      if (!node.isDeleted && node.resourceType === "notebook" && node.parentId === null) {
        kbNodeByResourceId.set(node.resourceId, node.id);
        kbNodeBySegment.set(toKbSegment(node.resourceId), node.id);
      }
    }
    for (const node of nodes) {
      if (node.isDeleted || node.nodeType === "folder") continue;
      let cursor: KnowledgeTreeNode | undefined = node;
      while (cursor?.parentId) cursor = byId.get(cursor.parentId);
      if (!cursor) continue;
      map.set(node.resourceId, cursor.resourceId);
      mapBySegment.set(toNoteSegment(node.resourceId), cursor.resourceId);
      if (cursor.resourceType === "notebook") {
        kbNodeByResourceId.set(cursor.resourceId, cursor.id);
        kbNodeBySegment.set(toKbSegment(cursor.resourceId), cursor.id);
      }
    }
    return { docRoot: map, docRootBySegment: mapBySegment, kbNodeByResourceId, kbNodeBySegment };
  }, [nodes]);

  // 深链规范化（对齐语雀：文档 URL 始终携带知识库层级）：裸 /notes/:n 入口
  // （刷新/外链/登录回跳——本次加载未发生应用内前进导航）且文档归属库已知时，
  // replace 成 /kb/:k/notes/:n。popstate 回退与退出库写入的裸路径发生在导航之后
  // （标记已置位），不重写，不破坏后退链。
  useEffect(() => {
    if (loading || hasInAppForwardNavigationOccurred()) return;
    const route = state.route;
    if (route.kind !== "note" || route.kbId) return;
    const root = docRootMap.docRoot.get(route.noteId) ?? docRootMap.docRootBySegment.get(route.noteId);
    if (!root) return;
    replaceAppPathState(kbNoteAppPath(getCurrentWorkspace(), root, route.noteId));
  }, [state.route, docRootMap, loading]);

  // 进入态 ⇄ URL：route 是唯一真相，这里只做「读侧回灌」到本地 state。
  // URL 里的 kbId 是 notebook id（resourceId），侧栏聚焦态用树节点 id，经反查转换；
  // 树未加载时不动（等反查就绪），避免把刷新恢复的进入态先清后设。
  // 进入/退出动作一律写 URL（openKbOverview/focusKb/exitKb），不直接 setFocusRootId。
  const routeKbId = state.route.kind === "kb"
    ? state.route.kbId
    : state.route.kind === "note" ? state.route.kbId ?? null : null;

  // 进入态兜底：URL 里的库（notebook id）被删除/不存在/无权限时自动退回列表态。
  // 必须等树加载完成（loading=false）再判定——刷新恢复时 nodes 未到，会误判
  // 「库不存在」把刚解析好的 /kb URL 推回知识库根。
  //（依赖 routeKbId，必须放在其声明之后——TDZ。）
  useEffect(() => {
    if (loading || !routeKbId) return;
    if (!nodes.some((n) => routeSegmentMatches(n.resourceId, routeKbId) && n.resourceType === "notebook" && !n.isDeleted)) {
      const ws = getCurrentWorkspace();
      // 聚焦态以地址栏为准：?tree=focus 一并保留（无 kbId 时聚焦读侧会自行回退全空间单树）
      const focusedNow = new URLSearchParams(window.location.search).get("tree") === "focus";
      const target = state.activeNote
        ? `${kbNoteAppPath(ws, null, state.activeNote.id)}${focusedNow ? "?tree=focus" : ""}`
        : moduleAppPath("notebook", ws) ?? KB_ROOT_APP_PATH;
      pushAppPathState(target);
    }
  }, [nodes, routeKbId, state.activeNote, loading]);

  // 库内树空间（聚焦）⇄ URL：?tree=focus 叠加在当前 kb 路径上
  // （/kb/:space/:kbId[/:kbId/notes/:n]?tree=focus）。route 是唯一真相，这里只做
  // 读侧回灌：聚焦目标 = URL 里的 kbId（notebook id → 树节点 id 反查）；
  // 无参数或无 kbId = 全空间单树。树未加载时不动（等反查就绪）。
  const routeTreeFocus = state.route.tree === "focus";
  useEffect(() => {
    if (routeKbId && loading) return;
    if (!routeTreeFocus || !routeKbId) {
      setFocusRootId((cur) => (cur === null ? cur : null));
      return;
    }
    setFocusRootId(docRootMap.kbNodeByResourceId.get(routeKbId) ?? docRootMap.kbNodeBySegment.get(routeKbId) ?? null);
  }, [routeTreeFocus, routeKbId, docRootMap, loading]);

  /** 打开库 Overview：写 URL /kb/:space/:kbId（主区渲染 KbDetailPage，侧栏树不动）；聚焦态保留 ?tree=focus。 */
  const openKbOverview = useCallback((kbResourceId: string) => {
    // 聚焦态以地址栏为准：?tree=focus 一并保留（无 kbId 时聚焦读侧会自行回退全空间单树）
    const focusedNow = new URLSearchParams(window.location.search).get("tree") === "focus";
    const target = `${kbOverviewAppPath(getCurrentWorkspace(), kbResourceId)}${focusedNow ? "?tree=focus" : ""}`;
    if (resolveCurrentAppPathname() === target) return;
    pushAppPathState(target);
  }, []);

  /** 聚焦知识库（库内树空间）：该库 Overview 路径叠加 ?tree=focus，侧栏只渲染该库子树。 */
  const focusKb = useCallback((kbResourceId: string) => {
    const params = new URLSearchParams(window.location.search);
    params.set("tree", "focus");
    pushAppPathState(`${kbOverviewAppPath(getCurrentWorkspace(), kbResourceId)}?${params.toString()}`);
  }, []);

  /** 退出库内树空间（回全空间单树）：剥离 ?tree=focus，路径与主区保持不变。 */
  const exitKb = useCallback(() => {
    const params = new URLSearchParams(window.location.search);
    if (!params.has("tree")) return;
    params.delete("tree");
    const qs = params.toString();
    pushAppPathState(`${resolveCurrentAppPathname()}${qs ? `?${qs}` : ""}`);
  }, []);

  // 搜索范围跟随进入态：进入某库时默认库内，退出回到全空间
  useEffect(() => {
    setSearchScope(focusRootId ? "kb" : "all");
  }, [focusRootId]);

  const rows = useMemo(
    // 头部筛选（scope）只作用于搜索弹层，知识树始终展示全部节点类型
    () => buildRows(nodes, expanded, query, focusRootId),
    [nodes, expanded, query, focusRootId],
  );

  // 搜索结果范围过滤：进入知识库后默认只显示该库命中的文档（弹层胶囊可切全空间）。
  // docRoot 存的是根库 resourceId，聚焦态是节点 id——用聚焦根的 resourceId 对齐。
  const focusRootResourceId = useMemo(
    () => (focusRootId ? nodes.find((n) => n.id === focusRootId)?.resourceId ?? null : null),
    [nodes, focusRootId],
  );
  const visibleSearchDocs = useMemo(() => {
    if (searchScope !== "kb" || !focusRootResourceId) return searchDocs;
    return searchDocs.filter((doc) => docRootMap.docRoot.get(doc.id) === focusRootResourceId);
  }, [searchDocs, searchScope, focusRootResourceId, docRootMap]);

  // 收藏区段跟随聚焦范围：聚焦某个库时只保留该库内的收藏
  const visibleStarDocs = useMemo(() => {
    if (!focusRootResourceId) return starDocs;
    return starDocs.filter((doc) => docRootMap.docRoot.get(doc.id) === focusRootResourceId);
  }, [starDocs, focusRootResourceId, docRootMap]);

  // 收藏区段的知识库条目：只在全空间（未聚焦）时显示；聚焦某库时该库自身就在眼前，
  // 再列一条"知识库"收藏是冗余，直接隐藏（文档收藏仍按聚焦范围过滤）
  const visibleStarKbs = useMemo(() => {
    if (focusRootResourceId) return [];
    return nodes.filter(
      (n) => !n.isDeleted && n.parentId === null && n.resourceType === "notebook" && n.isFavorite === 1,
    );
  }, [nodes, focusRootResourceId]);

  // 收藏模块：当前笔记不在（可见）收藏中时，自动落到第一条收藏（避免编辑器停留在无关笔记）。
  // 走协调器（缓存优先 + 意图守卫）但保持原语义：只预载 activeNote，不切视图、不开页签。
  useEffect(() => {
    if (state.viewMode !== "favorites" || visibleStarDocs.length === 0) return;
    const activeId = state.activeNote?.id;
    if (activeId && visibleStarDocs.some((d) => d.id === activeId)) return;
    const first = visibleStarDocs[0];
    void loadNote({
      noteId: first.id,
      summary: { title: first.title ?? "", notebookId: first.notebookId ?? "", contentFormat: first.contentFormat },
      request: () => api.getNote(first.id),
      onSuccess: (note) => actions.setActiveNote(note),
    }).then((result) => {
      // 收藏列表可能是陈旧数据（笔记已删）：404 静默收场，不弹错误浮层
      if (result?.status === "error" && (result.error as { status?: number } | undefined)?.status === 404) {
        cancelNoteLoad();
      }
    });
  }, [state.viewMode, state.activeNote?.id, visibleStarDocs, loadNote, cancelNoteLoad, actions]);

  // 搜索结果分类（头部筛选控制分区显隐与文档集合）：标签 / 收藏 / 知识库·文件夹 / 文档。
  // 收藏与文档互斥展示，避免同一篇文档在弹层里出现两次。
  // favorite/tag 筛选 = 只在已收藏/已加标签的文档里搜（树节点自带 isFavorite；
  // 有标签文档集合由标签面板已加载的 tagDocs 汇总）。
  const taggedDocIds = useMemo(() => {
    const set = new Set<string>();
    for (const docs of Object.values(tagDocs)) {
      for (const doc of docs) set.add(doc.id);
    }
    return set;
  }, [tagDocs]);
  const favoriteSearchDocs = useMemo(
    () => (scope === "tag" ? [] : visibleSearchDocs.filter((doc) => doc.isFavorite === 1)),
    [visibleSearchDocs, scope],
  );
  const plainSearchDocs = useMemo(() => {
    let docs = visibleSearchDocs.filter((doc) => doc.isFavorite !== 1);
    if (scope === "favorite") docs = visibleSearchDocs.filter((doc) => doc.isFavorite === 1);
    else if (scope === "tag") docs = docs.filter((doc) => taggedDocIds.has(doc.id));
    return docs;
  }, [visibleSearchDocs, scope, taggedDocIds]);
  // 知识库/文件夹：本地树节点匹配（文档走接口搜索，这里只匹配容器节点）。
  // 筛选 scope：知识库=仅根层库，文件夹=仅非根层文件夹，文档/收藏/标签=不显示容器。
  const matchedTreeNodes = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    if (!keyword) return [];
    if (scope === "document" || scope === "favorite" || scope === "tag") return [];
    return nodes
      .filter((n) => {
        if (n.isDeleted) return false;
        if (scope === "notebook") return n.nodeType === "folder" && n.parentId === null && n.resourceType === "notebook";
        if (scope === "folder") return n.nodeType === "folder" && !(n.parentId === null && n.resourceType === "notebook");
        return n.nodeType === "folder" || (n.parentId === null && n.resourceType === "notebook");
      })
      .filter((n) => n.title.toLowerCase().includes(keyword))
      .slice(0, 8);
  }, [nodes, query, scope]);
  // 弹层分区显隐（随筛选 scope）：全部=四类都看；单档=只看对应类
  const searchSections = useMemo(() => ({
    tags: scope === "all" || scope === "tag",
    favorite: scope === "all" || scope === "favorite",
    tree: matchedTreeNodes.length > 0,
    docs: scope !== "notebook" && scope !== "folder",
  }), [scope, matchedTreeNodes.length]);

  /** 搜索结果点文件夹：展开到该节点并关闭弹层（不改变聚焦态）。 */
  const revealTreeNode = useCallback((nodeId: string) => {
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const ancestors: string[] = [];
    let cursor: KnowledgeTreeNode | undefined = byId.get(nodeId);
    while (cursor) {
      ancestors.push(cursor.id);
      cursor = cursor.parentId ? byId.get(cursor.parentId) : undefined;
    }
    setExpanded((current) => {
      const next = new Set(current);
      for (const id of ancestors) next.add(id);
      return next;
    });
    setSearchOpen(false);
    setQuery("");
  }, [nodes]);

  // 主区 Overview 目录点文件夹 → 侧栏树展开到该节点并选中（不离开 Overview）。
  const revealNodeFromOverview = useCallback((nodeId: string) => {
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const ancestors: string[] = [];
    let cursor: KnowledgeTreeNode | undefined = byId.get(nodeId);
    while (cursor) {
      ancestors.push(cursor.id);
      cursor = cursor.parentId ? byId.get(cursor.parentId) : undefined;
    }
    setExpanded((current) => {
      const next = new Set(current);
      for (const id of ancestors) next.add(id);
      return next;
    });
    setSelectedNodeIds(new Set([nodeId]));
    selectionAnchorRef.current = nodeId;
  }, [nodes]);

  useEffect(() => {
    const onReveal = (event: Event) => {
      const nodeId = (event as CustomEvent<{ nodeId?: string }>).detail?.nodeId;
      if (nodeId) revealNodeFromOverview(nodeId);
    };
    window.addEventListener("baseforge:kb-reveal-node", onReveal);
    return () => window.removeEventListener("baseforge:kb-reveal-node", onReveal);
  }, [revealNodeFromOverview]);

  const searching = query.trim().length > 0;
  const docCount = useMemo(
    () => nodes.filter((node) => !node.isDeleted && node.nodeType !== "folder").length,
    [nodes],
  );

  const toggleNode = useCallback((node: KnowledgeTreeNode, force?: boolean) => {
    setExpanded((current) => {
      const next = new Set(current);
      const shouldExpand = force ?? !next.has(node.id);
      if (shouldExpand) next.add(node.id);
      else next.delete(node.id);
      return next;
    });
    if (!node.sharedRootId) {
      const willExpand = force ?? !expanded.has(node.id);
      void knowledgeTreeApi.update(node.id, { isExpanded: willExpand }).catch(() => undefined);
    }
  }, [expanded]);

  const toggleTag = useCallback((tagId: string) => {
    setTagsExpanded((current) => {
      const next = new Set(current);
      if (next.has(tagId)) {
        next.delete(tagId);
        // 折叠：URL 退出标签态，回常规路径
        pushAppPathState(state.activeNote ? `/notes/${encodeURIComponent(state.activeNote.id)}` : "/");
      } else {
        next.add(tagId);
        // 展开：URL 跟随（/tags/:tagId），刷新/直开可恢复该标签展开
        pushAppPathState(`/tags/${encodeURIComponent(tagId)}`);
      }
      return next;
    });
  }, [state.activeNote]);

  // 标签回灌：route.kind==="tag" 时确保该标签展开（URL 直达 / 刷新恢复）
  useEffect(() => {
    if (state.route.kind !== "tag") return;
    const tagId = state.route.tagId;
    setTagsExpanded((current) => (current.has(tagId) ? current : new Set(current).add(tagId)));
  }, [state.route]);

  /** "折叠全部文件夹"按钮：专注模式下只碰专注子树内的文件夹（brief 4.5） */
  const toggleAllFolders = useCallback(() => {
    const inFocus = (node: KnowledgeTreeNode) => {
      if (!focusRootId) return true;
      // 专注根自身 + 其子树内
      return node.id === focusRootId || isDescendant(node.id, focusRootId, childrenMap);
    };
    // 全部文件夹含 lv1 根层知识库：收起=全收，展开=全开（专注根保持展开）
    const folderIds = nodes
      .filter(
        (node) =>
          !node.isDeleted &&
          node.nodeType === "folder" &&
          inFocus(node) &&
          (!focusRootId || node.id !== focusRootId),
      )
      .map((node) => node.id);
    const anyExpanded = folderIds.some((id) => expanded.has(id));
    setExpanded((current) => {
      const next = new Set(current);
      for (const id of folderIds) {
        if (anyExpanded) next.delete(id);
        else next.add(id);
      }
      if (focusRootId) next.add(focusRootId);
      return next;
    });
  }, [nodes, expanded, focusRootId, childrenMap]);

  const toggleAllTagDocs = useCallback(() => {
    const anyExpanded = tags.some((tag) => tagsExpanded.has(tag.id));
    setTagsExpanded(() => {
      const next: ExpandedSet = new Set();
      if (!anyExpanded) {
        for (const tag of tags) next.add(tag.id);
      }
      return next;
    });
  }, [tags, tagsExpanded]);

  function isDescendant(nodeId: string, ancestorId: string, children: Map<string | null, KnowledgeTreeNode[]>): boolean {
    const stack = [...(children.get(ancestorId) ?? [])];
    while (stack.length) {
      const cur = stack.pop()!;
      if (cur.id === nodeId) return true;
      stack.push(...(children.get(cur.id) ?? []));
    }
    return false;
  }

  /** 单选知识库/文件夹（同步主区筛选） */
  const selectFolder = useCallback((node: KnowledgeTreeNode) => {
    // 只同步主区筛选所需的两个 state（reducer 已幂等），减少全 App 重渲染
    if (node.resourceType === "notebook") actions.setSelectedNotebook(node.resourceId);
    actions.setSelectedKnowledgeTreeParent(node.id);
  }, [actions]);

  const openNode = useCallback(async (node: KnowledgeTreeNode) => {
    if (node.nodeType === "folder") {
      selectFolder(node);
      return;
    }
    // 表格走深链；导图归一后是笔记文档（contentFormat="mindmap"），直接当笔记打开
    if (node.noteType === "sheet") {
      pushSheetAppPath(node.resourceId);
      return;
    }
    // 统一走协调器链路（此前裸 getNote + setActiveNote 绕过加载协调器与页签治理）
    actions.setSelectedKnowledgeTreeParent(node.parentId);
    // URL 必须跟随这篇文档「自己所属的库」，而不是上一个库（否则 A 库路径 + B 库文档，
    // 切库连续点文档时 URL 错乱、聚焦态也跟着错）。?tree=focus 一并保留。
    const ws = getCurrentWorkspace();
    const rootKb = docRootMap.docRoot.get(node.resourceId) ?? null;
    if (rootKb) {
      // 聚焦态以地址栏为准：state.route 是异步回灌的，刚点完聚焦立刻点文档会读到旧值，
      // 导致写 URL 时把 ?tree=focus 丢掉（切走再回来聚焦就没了）。
      const focusedNow = new URLSearchParams(window.location.search).get("tree") === "focus";
      const target = `${kbNoteAppPath(ws, rootKb, node.resourceId)}${focusedNow ? "?tree=focus" : ""}`;
      if (`${resolveCurrentAppPathname()}${window.location.search}` !== target) pushAppPathState(target);
    }
    await openNoteFromTab(node.resourceId);
  }, [actions, openNoteFromTab, selectFolder, docRootMap]);

  /** 统一行点击：ctrl/meta=多选切换，shift=范围选，普通=单选 */
  const handleRowClick = useCallback((event: React.MouseEvent, node: KnowledgeTreeNode) => {
    const renderedIds = Array.from(
      treeRootRef.current?.querySelectorAll<HTMLElement>("[data-next-row]") || [],
    ).map((el) => el.dataset.nextRow || "").filter(Boolean);

    if (event.ctrlKey || event.metaKey) {
      event.preventDefault();
      setSelectedNodeIds((current) => {
        const next = new Set(current);
        if (next.has(node.id)) next.delete(node.id);
        else next.add(node.id);
        return next;
      });
      selectionAnchorRef.current = node.id;
      return;
    }
    if (event.shiftKey) {
      event.preventDefault();
      const anchor = selectionAnchorRef.current;
      if (!anchor) {
        setSelectedNodeIds(new Set([node.id]));
        selectionAnchorRef.current = node.id;
        return;
      }
      const from = renderedIds.indexOf(anchor);
      const to = renderedIds.indexOf(node.id);
      if (from < 0 || to < 0) { setSelectedNodeIds(new Set([node.id])); return; }
      const [lo, hi] = from <= to ? [from, to] : [to, from];
      setSelectedNodeIds(new Set(renderedIds.slice(lo, hi + 1)));
      return;
    }
    // 普通点击：单选
    setSelectedNodeIds(new Set([node.id]));
    selectionAnchorRef.current = node.id;
    if (node.nodeType === "folder") {
      selectFolder(node);
      if (node.parentId === null && node.resourceType === "notebook") {
        // 库根行：展开子树 + 主区 Overview（折叠交给双击/箭头，不跟随单击）
        setExpanded((cur) => (cur.has(node.id) ? cur : new Set(cur).add(node.id)));
        openKbOverview(node.resourceId);
        return;
      }
      // 文件夹：选中 + 展开/折叠（主区不动）
      toggleNode(node);
      return;
    }
    void openNode(node);
  }, [selectFolder, openNode, openKbOverview, toggleNode]);

  const clearSelection = useCallback(() => {
    setSelectedNodeIds(new Set());
    selectionAnchorRef.current = null;
  }, []);

  // 选中态持久化：刷新后恢复（避免回退到旧版 isActive 视觉）
  useEffect(() => {
    try {
      localStorage.setItem("baseforge-next-sidebar-selection", JSON.stringify([...selectedNodeIds]));
    } catch { /* storage failures are non-fatal */ }
  }, [selectedNodeIds]);

  // Esc 清空选中（仅焦点不在输入框/弹窗内时，避免关弹窗误清）
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || selectedNodeIds.size === 0) return;
      const active = document.activeElement;
      if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) return;
      // 有浮层/对话框打开时（role=dialog 存在）交给浮层处理 Esc
      if (document.querySelector("[role=dialog], [role=menu]")) return;
      clearSelection();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [selectedNodeIds.size, clearSelection]);



  const activeNoteId = state.activeNote?.id ?? null;
  const openTabs = state.openNoteTabs;

  // ---- 区段折叠/排序 ----
  const toggleSection = useCallback((id: SectionId) => {
    setCollapsedSections((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  useEffect(() => {
    try { localStorage.setItem(SECTION_ORDER_KEY, sectionOrder.join(",")); } catch { /* ignore */ }
  }, [sectionOrder]);

  // 渲染兜底：顺序数组保证恰好包含全部四个区段（localStorage 脏数据/未来增删区段时不丢面板）
  const safeOrder = useMemo<SectionId[]>(() => normalizeSectionOrder(sectionOrder), [sectionOrder]);

  // ---- 区段排序（pointer 实现而非 HTML5 DnD：区段头按下拖动，松手时按当前指针位置落位） ----
  // 拖拽视觉反馈：正在拖拽的区段 id（HTML5 DnD）
  const [reorderActive, setReorderActive] = useState<SectionId | null>(null);

  // ---- 区段排序：HTML5 DnD（原生拖影），从区段头空白处启动；button 上按下不启动 ----
  const onSectionDragStart = useCallback((id: SectionId) => (event: React.DragEvent) => {
    event.dataTransfer.setData("text/plain", id);
    // 专用类型：让区段拖拽和知识树行拖拽（也用 text/plain）互相区分，
    // 否则拖一行文档经过别的区段头会被当成区段排序。
    event.dataTransfer.setData(SECTION_DRAG_TYPE, id);
    event.dataTransfer.effectAllowed = "move";
    setReorderActive(id);
  }, []);

  const onSectionDragEnd = useCallback(() => {
    setReorderActive(null);
    setSectionDropHint(null);
  }, []);

  // 指示线方向：dropTarget = { id, after }
  const [sectionDropHint, setSectionDropHint] = useState<{ id: SectionId; after: boolean } | null>(null);

  const onSectionDragOver = useCallback((id: SectionId) => (event: React.DragEvent) => {
    // 仅响应区段排序拖拽（专用 dataTransfer 类型；知识树行拖拽不带它）
    if (!event.dataTransfer.types.includes(SECTION_DRAG_TYPE)) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = "move";
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    setSectionDropHint({ id, after: event.clientY > rect.top + rect.height / 2 });
  }, []);

  const onSectionDrop = useCallback((id: SectionId) => (event: React.DragEvent) => {
    // drop 阶段读得到 dataTransfer 值：空值 = 不是区段排序拖拽（知识树行拖拽不带该类型）
    const from = event.dataTransfer.getData(SECTION_DRAG_TYPE) as SectionId;
    if (!SECTION_IDS.includes(from)) return;
    event.preventDefault();
    event.stopPropagation();
    setReorderActive(null);
    setSectionDropHint(null);
    if (from === id) return;
    // 落点在目标区段下半部 = 插到它后面；上半部 = 插到它前面（拖到文字下方=排到下面）
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const after = event.clientY > rect.top + rect.height / 2;
    setSectionOrder((current) => {
      // 必须在归一化后的顺序上算下标：持久化的旧顺序可能没有 star，
      // 直接 indexOf 会拿到 -1，插入位被算成 0（表现为"拖到收藏下面却跑到最上方"）。
      const base = normalizeSectionOrder(current);
      const next = base.filter((section) => section !== from);
      const idx = next.indexOf(id);
      if (idx < 0) return base;
      next.splice(after ? idx + 1 : idx, 0, from);
      return next;
    });
  }, []);

  // 拖拽预演：不重排渲染（内容与 DOM 永不消失），只把 drop 意图存进 hint，
  // 由目标板块的"上/下半内阴影高亮"表达落点；松手时 onSectionDrop 一次性提交顺序。
  // （旧 previewOrder 重排渲染会在换位时移除被拖板块 DOM，导致原生拖影中断、面板闪没。）

  // ---- 面板高度：交给 SplitView（尺寸和恒等于容器高度，折叠份额按比例分给其它组）----
  const [sectionHeights, setSectionHeights] = useState<Partial<Record<SectionId, number>>>(() => {
    try {
      const saved = localStorage.getItem("baseforge-next-sidebar-section-heights");
      if (saved) return JSON.parse(saved) as Partial<Record<SectionId, number>>;
    } catch { /* ignore */ }
    return {};
  });

  useEffect(() => {
    try { localStorage.setItem("baseforge-next-sidebar-section-heights", JSON.stringify(sectionHeights)); } catch { /* ignore */ }
  }, [sectionHeights]);

  // ---- kb 树拖拽：拿起 / 落点判定 / 落点视觉统一交给 useSortableDrag ----
  const treeDrag = useSortableDrag(rows, {
    getId: (row) => row.node.id,
    // 只有文件夹能接受"拖入内部"，文档行只在上下两半判定前/后。
    // 例外：根级知识库自己拖过来时只做根层前后排序，不接受"放入"（否则会从根列表消失）。
    canDropInto: (row, source) => {
      if (row.node.nodeType !== "folder") return false;
      if (source && isRootNotebookNode(source.node)) return false;
      return true;
    },
    // 禁止移入自身子树（target 在 source 子树内则整行都不接）；
    // 根级知识库只能在根层内重排：落点必须是根层节点，且不能是"放入"。
    canDrop: (source, target, position) => {
      if (isRootNotebookNode(source.node)) {
        return position !== "into" && (target.node.parentId ?? null) === null;
      }
      return !isDescendant(target.node.id, source.node.id, childrenMap);
    },
    // 行内重命名时不可拿起（知识库根也要能拖，只在落点上限制）
    canDrag: (row) => !(renaming?.kind === "kb" && renaming.id === row.node.id),
    onDrop: ({ sourceId, targetId, position }) => {
      const target = targetId ? rows.find((row) => row.node.id === targetId)?.node : undefined;
      void (async () => {
        try {
          if (target && position === "into") {
            // 移入文件夹
            await knowledgeTreeApi.move(sourceId, { parentId: target.id });
            // 折叠文件夹自动展开
            setExpanded((cur) => new Set(cur).add(target.id));
            // 本地先按同一套规则摆好（追加到该父级末尾），再交给 reload 收敛
            reloadSeqRef.current += 1;
            setNodes((cur) => applyOptimisticMove(cur, sourceId, target.id, null));
          } else if (target) {
            // 前/后插入：交给后端按锚点重排兄弟 sortOrder（只传 parentId 会被追加到末尾）
            const parentId = target.parentId ?? null;
            const anchorPosition = position === "before" ? "before" : "after";
            await knowledgeTreeApi.move(sourceId, {
              parentId,
              ...(position === "before" ? { beforeId: target.id } : { afterId: target.id }),
            });
            // 作废拖拽期间已在飞的 reload，再本地摆好新顺序（两边顺序一致，reload 回来不跳）
            reloadSeqRef.current += 1;
            setNodes((cur) => applyOptimisticMove(cur, sourceId, parentId, { id: target.id, position: anchorPosition }));
          } else {
            // 空白区 = 移到根层末尾
            await knowledgeTreeApi.move(sourceId, { parentId: null });
            reloadSeqRef.current += 1;
            setNodes((cur) => applyOptimisticMove(cur, sourceId, null, null));
          }
          window.dispatchEvent(new CustomEvent("baseforge:knowledge-tree-changed"));
        } catch (error) {
          console.error("[SidebarDesktop] drop move failed:", error);
        }
      })();
    },
  });

  // ---- 行级菜单动作 ----
  const commitRename = useCallback(async () => {
    if (!renaming) return;
    const { kind, id, value, isNew } = renaming;
    const trimmed = value.trim();
    setRenaming(null);
    // 延迟创建流程：此刻才真正发创建请求（此前只渲染了本地占位行）。
    // 成功后用返回节点替换占位（乐观插入），后台 reload 收敛；留空/失败则移除占位。
    if (renaming.createDraft) {
      const { parentId, kind: createKind } = renaming.createDraft;
      const draft = createDraftRef.current;
      createDraftRef.current = null;
      const dropPlaceholder = () => setNodes((cur) => (draft ? cur.filter((n) => n.id !== draft.tempId) : cur));
      if (!trimmed) { dropPlaceholder(); return; }
      try {
        const created = await knowledgeTreeApi.create({ parentId, nodeType: createKind, title: trimmed });
        setNodes((cur) => cur.map((n) => (n.id === draft?.tempId ? created : n)));
        window.dispatchEvent(new CustomEvent("baseforge:knowledge-tree-changed"));
        if (parentId) setExpanded((cur) => new Set(cur).add(parentId));
        void reload();
      } catch (error) {
        dropPlaceholder();
        console.error("[SidebarDesktop] create node failed:", error);
      }
      return;
    }
    if (!trimmed) {
      // 新建流程里留空 = 放弃这次创建（删掉刚建的节点）；普通重命名留空 = 保持原名
      if (isNew) {
        try {
          await knowledgeTreeApi.remove(id, "subtree");
          window.dispatchEvent(new CustomEvent("baseforge:knowledge-tree-changed"));
        } catch (error) {
          console.error("[SidebarDesktop] discard new node failed:", error);
        }
      }
      return;
    }
    try {
      if (kind === "kb") {
        await knowledgeTreeApi.update(id, { title: trimmed });
        window.dispatchEvent(new CustomEvent("baseforge:knowledge-tree-changed"));
      } else {
        await api.updateTag(id, { name: trimmed });
        void reloadTags();
      }
    } catch (error) {
      console.error("[SidebarDesktop] rename failed:", error);
    }
  }, [renaming, reloadTags, reload]);

  /** 取消重命名：新建流程下等同于撤销这次创建（删除刚建的节点），否则仅退出改名。 */
  const cancelRename = useCallback(() => {
    const current = renaming;
    setRenaming(null);
    // 延迟创建流程：还没发过创建请求，直接丢弃本地占位行即可
    if (current?.createDraft) {
      const draft = createDraftRef.current;
      createDraftRef.current = null;
      setNodes((cur) => (draft ? cur.filter((n) => n.id !== draft.tempId) : cur));
      return;
    }
    if (!current?.isNew) return;
    void knowledgeTreeApi.remove(current.id, "subtree")
      .then(() => window.dispatchEvent(new CustomEvent("baseforge:knowledge-tree-changed")))
      .catch((error) => console.error("[SidebarDesktop] discard new node failed:", error));
  }, [renaming]);

  const deleteNode = useCallback(async (nodeId: string) => {
    try {
      await knowledgeTreeApi.remove(nodeId, "subtree");
      window.dispatchEvent(new CustomEvent("baseforge:knowledge-tree-changed"));
      if (focusRootId === nodeId) exitKb();
    } catch (error) {
      console.error("[SidebarDesktop] delete node failed:", error);
    }
  }, [focusRootId]);

  /** 复制文档 = 连接：正文、附件、标签都不复制，只多一条指向同一份内容的路径。 */
  const duplicateNoteNode = useCallback(async (node: KnowledgeTreeNode) => {
    if (node.resourceType !== "note") return;
    try {
      const reference = await knowledgeTreeApi.createReference(node.resourceId, node.parentId || undefined);
      if (reference.parentId) setExpanded((cur) => new Set(cur).add(reference.parentId!));
      await reload();
      actions.refreshNotes();
      toast.success(t("sidebarShellUi.copyNoteDone"));
    } catch (error) {
      console.error("[SidebarDesktop] copy note reference failed:", error);
      toast.error(error instanceof Error ? error.message : t("sidebarShellUi.copyFailed"));
    }
  }, [actions, reload, t]);

  /** 复制文件夹/知识库：整棵子树（子目录、文档、附件）深拷贝到同级。 */
  const duplicateFolderNode = useCallback(async (node: KnowledgeTreeNode) => {
    if (node.resourceType !== "notebook") return;
    const toastId = toast.info(t("sidebarShellUi.copyingFolder", { name: node.title }), 0);
    try {
      const result = await knowledgeTreeApi.duplicateFolder(node.id);
      toast.dismiss(toastId);
      const skipped = result.skippedNoteCount + result.skippedFileCount;
      toast.success(skipped > 0
        ? t("sidebarShellUi.copiedWithSkipped", { title: result.title, count: skipped })
        : t("sidebarShellUi.copiedAs", { title: result.title }));
      if (node.parentId) setExpanded((cur) => new Set(cur).add(node.parentId!));
      await reload();
      actions.refreshNotes();
      actions.refreshNotebooks();
    } catch (error) {
      toast.dismiss(toastId);
      console.error("[SidebarDesktop] duplicate folder failed:", error);
      toast.error(error instanceof Error ? error.message : t("sidebarShellUi.copyFolderFailed"));
    }
  }, [actions, reload, t]);

  /** 导出单篇文档：与知识库面板同一套格式。 */
  const exportNoteNode = useCallback(async (node: KnowledgeTreeNode, actionId: string) => {
    if (node.resourceType !== "note") return;
    const toastId = toast.info(t("sidebarShellUi.exporting", { name: node.title }), 0);
    try {
      if (actionId === "export_note_md" || actionId === "export_note_md_zip") {
        const ok = await exportSingleNote(node.resourceId, { forceZip: actionId === "export_note_md_zip" });
        if (!ok) throw new Error("导出失败");
      } else if (actionId === "export_note_pdf") {
        const result = await exportSingleNoteAsPDF(node.resourceId);
        if (!result.ok && result.mode !== "canceled") {
          throw new Error((result as { error?: string }).error || "导出失败");
        }
      } else if (actionId === "export_note_png" || actionId === "export_note_jpg") {
        const fresh = await api.getNote(node.resourceId);
        const ok = await exportNoteAsImage({
          id: fresh.id,
          title: fresh.title,
          content: fresh.content,
          contentText: fresh.contentText,
          contentFormat: fresh.contentFormat,
          updatedAt: fresh.updatedAt,
        }, { format: actionId.endsWith("png") ? "png" : "jpg" });
        if (!ok) throw new Error("导出失败");
      } else if (actionId === "export_note_word") {
        const fresh = await api.getNote(node.resourceId);
        const { exportNoteAsDocx, downloadDocxBlob } = await import("@/lib/wordNoteService");
        const blob = await exportNoteAsDocx(fresh.content || "", fresh.title || t("sidebarShellUi.untitledNote"));
        await downloadDocxBlob(blob, fresh.title || t("sidebarShellUi.untitledNote"));
      } else if (actionId === "export_note_bfnote") {
        const fresh = await api.getNote(node.resourceId);
        const { exportBfnote } = await import("@/lib/bfnoteFormat");
        const ok = await exportBfnote(fresh, fresh.title || t("sidebarShellUi.untitledNote"));
        if (!ok) throw new Error("导出失败");
      }
      toast.dismiss(toastId);
      toast.success(t("sidebarShellUi.exportDone"));
    } catch (error) {
      toast.dismiss(toastId);
      console.error("[SidebarDesktop] export note failed:", error);
      toast.error(error instanceof Error ? error.message : t("sidebarShellUi.exportFailed"));
    }
  }, [t]);

  /** 导出目录（含子目录）：与文档一致，可选 Markdown / PDF / PNG / JPG / Word。 */
  const exportFolderNode = useCallback(async (node: KnowledgeTreeNode, format: NotebookExportFormat) => {
    if (node.resourceType !== "notebook") return;
    const { ids, names } = descendantNotebookResources(node, nodes);
    let toastId = toast.info(t("sidebarShellUi.exporting", { name: node.title }), 0);
    try {
      const ok = await exportNotebookAsFormat({
        notebookId: node.resourceId,
        notebookName: node.title,
        descendantNotebookIds: ids,
        descendantNotebookNames: names,
      }, format, (progress) => {
        // 逐篇渲染/打包时把粘性提示换成当前进度，避免长目录导出“毫无反应”。
        if (progress.phase !== "converting" && progress.phase !== "packing") return;
        toast.dismiss(toastId);
        toastId = toast.info(progress.message, 0);
      });
      toast.dismiss(toastId);
      if (ok) {
        toast.success(t("sidebarShellUi.exportDone"));
      } else {
        toast.error(t("sidebarShellUi.exportFailed"));
      }
    } catch (error) {
      toast.dismiss(toastId);
      console.error("[SidebarDesktop] export folder failed:", error);
      toast.error(error instanceof Error ? error.message : t("sidebarShellUi.exportFailed"));
    }
  }, [nodes, t]);

  // 选中节点的键盘快捷键：F2 重命名 / Delete 删除（与行菜单右侧提示一致）。
  // 必须放在 deleteNode 声明之后——依赖数组在渲染期求值，提前引用即 TDZ。
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "F2" && event.key !== "Delete") return;
      if (selectedNodeIds.size !== 1) return;
      const active = document.activeElement;
      if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) return;
      if ((active as HTMLElement | null)?.isContentEditable) return;
      // 浮层/对话框打开时不抢键（菜单内的 Delete 属于菜单自身语义）
      if (document.querySelector("[role=dialog], [role=menu]")) return;
      const nodeId = [...selectedNodeIds][0];
      const node = nodes.find((n) => n.id === nodeId && !n.isDeleted);
      if (!node) return;
      if (event.key === "F2") {
        event.preventDefault();
        setRenaming({ kind: "kb", id: node.id, value: node.title });
        return;
      }
      event.preventDefault();
      void (async () => {
        const ok = await confirm({
          title: t("sidebarShellUi.deleteTitle", { name: node.title }),
          description: node.nodeType === "folder"
            ? t("sidebarShellUi.deleteFolderDesc")
            : t("sidebarShellUi.deleteNoteDesc"),
          confirmText: t("sidebarShellUi.delete"),
          danger: true,
        });
        if (ok) await deleteNode(node.id);
      })();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [selectedNodeIds, nodes, deleteNode, t]);

  const deleteTag = useCallback(async (tagId: string) => {
    try {
      await api.deleteTag(tagId);
      void reloadTags();
    } catch (error) {
      console.error("[SidebarDesktop] delete tag failed:", error);
    }
  }, [reloadTags]);

  /** 标签文档"定位"：退专注 → 展开祖先 → 滚动 + 高亮闪烁 1.6s */
  const locateDoc = useCallback(async (title: string) => {
    const hit = nodes.find((n) => !n.isDeleted && n.nodeType !== "folder" && n.title === title);
    if (!hit) { setRowMenu(null); return; }
    if (focusRootId && !isDescendant(hit.id, focusRootId, childrenMap) && hit.id !== focusRootId) {
      exitKb();
    }
    // 展开全部祖先
    setExpanded((current) => {
      const next = new Set(current);
      const chain: string[] = [];
      let cursor: KnowledgeTreeNode | undefined = hit;
      const byId = new Map(nodes.map((n) => [n.id, n]));
      while (cursor?.parentId) {
        chain.push(cursor.parentId);
        cursor = byId.get(cursor.parentId);
      }
      for (const id of chain) next.add(id);
      return next;
    });
    // 等渲染后滚动 + 闪烁
    requestAnimationFrame(() => {
      const el = treeRootRef.current?.querySelector(`[data-next-row="${hit.id}"]`);
      el?.scrollIntoView({ block: "center" });
      setFlashId(hit.id);
      setTimeout(() => setFlashId(null), 1600);
    });
    setRowMenu(null);
  }, [nodes, focusRootId, childrenMap]);

  /**
   * 打开的文档 → 侧栏选中同步（VS Code 式定位）：页签切换 / 命令面板 / 列表打开文档时，
   * 自动退出专注、展开祖先、选中对应节点并滚动到位，避免"编辑器显示 b、侧栏还选着 a"。
   */
  const revealNoteById = useCallback((noteId: string) => {
    const hit = nodes.find((n) => !n.isDeleted && n.nodeType !== "folder" && n.resourceId === noteId);
    if (!hit) return;
    if (focusRootId && hit.id !== focusRootId && !isDescendant(hit.id, focusRootId, childrenMap)) {
      setFocusRootId(null);
    }
    setExpanded((current) => {
      const next = new Set(current);
      const byId = new Map(nodes.map((n) => [n.id, n]));
      let cursor: KnowledgeTreeNode | undefined = hit;
      while (cursor?.parentId) {
        next.add(cursor.parentId);
        cursor = byId.get(cursor.parentId);
      }
      return next;
    });
    setSelectedNodeIds(new Set([hit.id]));
    requestAnimationFrame(() => {
      const el = treeRootRef.current?.querySelector(`[data-next-row="${hit.id}"]`);
      el?.scrollIntoView({ block: "center" });
    });
  }, [nodes, focusRootId, childrenMap]);

  // activeNote 变化（页签切换 / 命令面板 / 侧栏打开）时把选中与滚动定位同步过去；
  // lastRevealedIdRef 防止同一文档重复触发（避免与用户手动多选打架）。
  const lastRevealedIdRef = useRef<string | null>(null);
  useEffect(() => {
    const id = state.activeNote?.id ?? null;
    if (!id || lastRevealedIdRef.current === id) return;
    lastRevealedIdRef.current = id;
    revealNoteById(id);
  }, [state.activeNote?.id, revealNoteById]);

  // ---- 菜单渲染位置修正（底部越界上翻） ----
  const menuStyle = useMemo(() => {
    if (!rowMenu) return {};
    const menuH = 160; // 估算
    const flip = rowMenu.y + menuH > window.innerHeight;
    return {
      left: Math.min(rowMenu.x, window.innerWidth - 190),
      top: flip ? Math.max(8, rowMenu.y - menuH) : rowMenu.y,
    } as React.CSSProperties;
  }, [rowMenu]);

  // ---- 标签树行 ----
  const tagRows = useMemo<TagNodeRow[]>(() => {
    let rows = tags.map((tag) => ({
      tag,
      expanded: tagsExpanded.has(tag.id),
      docs: tagDocs[tag.id] ?? [],
    }));
    // 专注模式：标签只显示属于当前知识库的文档，空标签组隐藏
    if (focusRootResourceId) {
      rows = rows
        .map((row) => ({
          ...row,
          docs: row.docs.filter((doc) => docRootMap.docRoot.get(doc.id) === focusRootResourceId),
        }))
        .filter((row) => row.docs.length > 0);
    }
    return rows;
  }, [tags, tagsExpanded, tagDocs, focusRootResourceId, docRootMap]);

  const focusRoot = focusRootId ? nodes.find((n) => n.id === focusRootId) ?? null : null;
  // 收藏区段总数（文档 + 知识库）
  const starTotal = visibleStarDocs.length + visibleStarKbs.length;

  // ---- 区段渲染顺序 ----
  const sectionMap: Record<SectionId, React.ReactNode> = {
    kb: (
      <section key="kb" className="shrink-0" data-next-section="kb">
        <KbSectionHeader
          focusRoot={focusRoot}
          focusRootId={focusRootId}
          nodes={nodes}
          selectedNodeIds={selectedNodeIds}
          collapsed={collapsedSections.has("kb")}
          dragging={reorderActive === "kb"}
          docCount={docCount}
          docCountMap={docCountMap}
          onDragStart={onSectionDragStart("kb")}
          onDragEnd={onSectionDragEnd}
          onToggleSection={() => toggleSection("kb")}
          onCreate={(parentId, anchor) => setCreateMenuState({ parentId, anchor })}
          onImport={(parentId, anchor) => setImportMenuState({ parentId, anchor })}
          onOpenMore={(x, y) => setKbMoreOpen({ x, y })}
          onExitFocus={exitKb}
          onOpenKbOverview={openKbOverview}
        />

        {!collapsedSections.has("kb") && (
          <KbTreeRows
            loading={loading}
            rows={rows}
            searching={searching}
            focusRoot={focusRoot}
            focusRootId={focusRootId}
            selectedNodeIds={selectedNodeIds}
            renaming={renaming}
            flashId={flashId}
            docCountMap={docCountMap}
            remoteLinkedNoteIds={remoteLinkedNoteIds}
            treeDrag={treeDrag}
            treeRootRef={treeRootRef}
            renameInputRef={renameInputRef}
            onRowClick={handleRowClick}
            onToggleNode={toggleNode}
            onRenameChange={(value) => setRenaming((current) => (current ? { ...current, value } : current))}
            onRenameCommit={commitRename}
            onRenameCancel={cancelRename}
            onFocusKb={focusKb}
            onOpenRowMenu={setRowMenu}
          />
        )}
      </section>
    ),
    tags: (
      <section key="tags" className="shrink-0" data-next-section="tags">
        <div
          draggable
          onDragStart={onSectionDragStart("tags")}
          onDragEnd={onSectionDragEnd}
          className={cn(
            "flex w-full cursor-grab select-none items-center gap-1 px-2 py-1 active:cursor-grabbing",
            reorderActive === "tags" && "opacity-40",
          )}
        >
          <button
            type="button"
            onClick={() => toggleSection("tags")}
            className="flex min-w-0 flex-1 items-center gap-1.5 rounded px-0.5 py-0.5 text-left text-[12px] font-semibold tracking-wide text-tx-tertiary hover:text-tx-primary"
            aria-expanded={!collapsedSections.has("tags")}
          >
            <ChevronDown size={12} className={cn("shrink-0 transition-transform", collapsedSections.has("tags") && "-rotate-90")} />
            <span className="shrink-0">{t("sidebarNext.tags")}</span>
          </button>
          {!collapsedSections.has("tags") && (
            <>
              <button
                type="button"
                onClick={(e) => {
                  const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                  setTagsMoreOpen({ x: rect.left, y: rect.bottom + 4 });
                }}
                title={t("sidebarNext.more")}
                className="flex h-[22px] w-[22px] items-center justify-center rounded text-tx-tertiary hover:bg-app-active hover:text-tx-primary"
              >
                <Ellipsis size={15} strokeWidth={2} />
              </button>
            </>
          )}
          <span className="ml-1 rounded-full bg-app-hover px-1.5 text-[10px] tabular-nums text-tx-tertiary">{tagRows.length}</span>
        </div>

        {!collapsedSections.has("tags") && (
          <TagListPanel
            tagsLoading={tagsLoading}
            tagRows={tagRows}
            renaming={renaming}
            renameInputRef={renameInputRef}
            remoteLinkedNoteIds={remoteLinkedNoteIds}
            onToggleTag={toggleTag}
            onRenameChange={(value) => setRenaming((current) => (current ? { ...current, value } : current))}
            onRenameCommit={commitRename}
            onRenameCancel={cancelRename}
            onOpenNote={openNoteFromTab}
            onOpenRowMenu={setRowMenu}
          />
        )}
      </section>
    ),
    editors: (
      <section key="editors" className="shrink-0" data-next-section="editors">
        <SectionHeader
          title={t("sidebarNext.openEditors")}
          count={openTabs.length}
          collapsed={collapsedSections.has("editors")}
          dragging={reorderActive === "editors"}
          onToggle={() => toggleSection("editors")}
          onDragStart={onSectionDragStart("editors")}
          onDragEnd={onSectionDragEnd}
          actions={openTabs.length > 0
            ? <CloseAllTabsButton onCloseAll={() => actions.clearNoteTabs()} title={t("sidebarNext.closeAll")} />
            : undefined}
        />
        {!collapsedSections.has("editors") && (
          <OpenEditorsPanel
            tabs={openTabs}
            activeNoteId={activeNoteId}
            onOpenTab={(noteId) => void openNoteFromTab(noteId)}
            onCloseTab={(tab, closingActive) => {
              const nextTab = closingActive ? getNextTabAfterClose(openTabs, tab.id) : null;
              actions.closeNoteTab(tab.id);
              if (!closingActive) return;
              // 关闭激活文档：切到相邻页签（右侧优先），无页签则清空编辑区
              if (nextTab) void openNoteFromTab(nextTab.id);
              else actions.setActiveNote(null);
            }}
          />
        )}
      </section>
    ),
    star: (
      <section key="star" className="shrink-0" data-next-section="star">
        <SectionHeader
          title={t("sidebarShellUi.favorites")}
          count={starTotal}
          collapsed={collapsedSections.has("star")}
          dragging={reorderActive === "star"}
          countStyle="plain"
          onToggle={() => toggleSection("star")}
          onDragStart={onSectionDragStart("star")}
          onDragEnd={onSectionDragEnd}
          actions={<ClearAllFavoritesButton
            starTotal={starTotal}
            focusRootResourceId={focusRootResourceId}
            kbs={visibleStarKbs}
            docs={visibleStarDocs}
            onChanged={reloadStar}
          />}
        />
        {!collapsedSections.has("star") && (
          <DesktopFavoritesPanel
            kbs={visibleStarKbs}
            docs={visibleStarDocs}
            notebooks={state.notebooks ?? []}
            remoteLinkedNoteIds={remoteLinkedNoteIds}
            starTotal={starTotal}
            onOpenKb={openKbOverview}
            onOpenNote={(noteId) => void openNoteFromTab(noteId)}
            onChanged={reloadStar}
          />
        )}
      </section>
    ),
  };

  const activeWorkspace = workspaces.find((w) => w.id === currentWs);
  const canManageActiveWorkspace = Boolean(
    activeWorkspace && (activeWorkspace.role === "owner" || activeWorkspace.role === "admin"),
  );

  return (
    <aside
      className="relative flex h-full min-w-0 flex-col overflow-hidden border-r border-app-border bg-app-surface text-tx-primary"
      style={{ width: sidebarWidth }}
      data-next-sidebar=""
    >
      {/* ===== 头部：位置 + 搜索 —— 仅知识库视图显示；模块视图有自己的面板头 ===== */}
      <header
        className="relative flex h-12 shrink-0 items-center gap-1.5 border-b border-app-border px-2"
        style={sidebarView === "kb" && !standalonePluginPanel ? undefined : { display: "none" }}
      >
        <div ref={spaceRef} className="relative shrink-0">
          <button
            type="button"
            onClick={() => setSpaceOpen((v) => !v)}
            aria-expanded={spaceOpen}
            title={t("sidebarNext.switchSpace")}
            className="flex h-8 max-w-[104px] items-center gap-1.5 rounded-md px-1.5 text-xs font-medium text-tx-primary transition-colors hover:bg-app-hover"
          >
            {activeWorkspace?.avatarUrl ? (
              <img
                key={activeWorkspace.avatarUrl}
                src={api.workspaceAvatarFileUrl(activeWorkspace.id, activeWorkspace.updatedAt)}
                alt=""
                className="h-5 w-5 shrink-0 rounded-md object-cover"
              />
            ) : (
              <Home size={14} className="shrink-0 text-tx-tertiary" />
            )}
            <span className="min-w-0 truncate">
              {currentWs && currentWs !== "personal"
                ? workspaces.find((w) => w.id === currentWs)?.name ?? t("sidebarShellUi.teamSpace")
                : t("sidebarShellUi.personalSpace")}
            </span>
            <ChevronDown
              size={11}
              className={cn("shrink-0 text-tx-tertiary transition-transform", spaceOpen && "rotate-180")}
            />
          </button>

          {spaceOpen && (
            <div className="absolute left-0 top-full z-50 mt-1 w-56 rounded-lg border border-app-border bg-app-elevated p-1 shadow-lg">
              <button
                type="button"
                onClick={() => { switchSpace("personal"); setSpaceOpen(false); }}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-app-hover"
              >
                <Home size={13} className="shrink-0 text-tx-tertiary" />
                <span className="flex-1">{t("sidebarShellUi.personalSpace")}</span>
                {(!currentWs || currentWs === "personal") && <Check size={12} className="text-accent-primary" />}
              </button>
              {workspaces.filter((w) => w.id !== "personal").map((w) => (
                <button
                  key={w.id}
                  type="button"
                  onClick={() => { switchSpace(w.id); setSpaceOpen(false); }}
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-app-hover"
                >
                  {w.avatarUrl ? (
                    <img
                      key={w.avatarUrl}
                      src={api.workspaceAvatarFileUrl(w.id, w.updatedAt)}
                      alt=""
                      className="h-4 w-4 shrink-0 rounded object-cover"
                    />
                  ) : (
                    <Users size={13} className="shrink-0 text-tx-tertiary" />
                  )}
                  <span className="flex-1">{w.name}</span>
                  {currentWs === w.id && <Check size={12} className="text-accent-primary" />}
                </button>
              ))}
              <button
                type="button"
                onClick={() => { setSpaceOpen(false); setSpaceDialog("create"); }}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-app-hover"
              >
                <Plus size={13} className="shrink-0 text-tx-tertiary" />
                <span className="flex-1">{t("sidebarShellUi.createSpace")}</span>
              </button>
              {canManageActiveWorkspace && (
                <button
                  type="button"
                  onClick={() => { setSpaceOpen(false); setSpaceDialog("manage"); }}
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-app-hover"
                >
                  <Users size={13} className="shrink-0 text-tx-tertiary" />
                  <span className="flex-1">{t("sidebarShellUi.manageSpace")}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => { setSpaceOpen(false); setSpaceDialog("join"); }}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-app-hover"
              >
                <Plus size={13} className="shrink-0 text-tx-tertiary" />
                <span className="flex-1">{t("sidebarShellUi.joinSpace")}</span>
              </button>
            </div>
          )}
        </div>

        {/* 搜索：照抄原型 .sb-search（26px 高、透明边框、聚焦实底+accent 边框）；仅知识库视图有语义 */}
        <div
          ref={searchContainerRef}
          hidden={sidebarView !== "kb"}
          className={cn(
            "relative flex h-[26px] min-w-0 flex-1 items-center gap-1.5 rounded-md border border-transparent px-2",
            "bg-[rgba(17,24,39,0.05)] hover:bg-[rgba(17,24,39,0.08)] dark:bg-[rgba(255,255,255,0.06)] dark:hover:bg-[rgba(255,255,255,0.09)]",
            "transition-[background-color,border-color] duration-150 focus-within:border-accent-primary focus-within:bg-app-bg dark:focus-within:bg-app-bg",
          )}
        >
          <Search size={12} className="shrink-0 opacity-75" />
          <input
            ref={searchRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onFocus={() => setSearchOpen(true)}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                // Esc 优先退专注，其次清空搜索（brief 4.5）
                if (focusRootId) exitKb();
                else setQuery("");
              }
            }}
            placeholder={focusRoot
              ? t("sidebarShellUi.searchInKbNamed", { name: focusRoot.title })
              : t("sidebarNext.searchPlaceholder")}
            aria-label={t("sidebarNext.searchLabel")}
            className="no-focus-ring min-w-0 flex-1 bg-transparent text-xs text-tx-primary outline-none placeholder:text-tx-tertiary"
          />
        </div>

      {/* ===== 搜索结果面板：贴边悬于树之上（宽度 = 侧栏，绝不越界压编辑区）。
          类型筛选（全部/知识库/文档/文件夹/收藏/标签）内嵌在面板顶部，不占头部按钮。 ===== */}
      {sidebarView === "kb" && searchOpen && (
        <KbSearchPopup
          popupRef={searchPopupRef}
          focusRoot={focusRoot}
          searchScope={searchScope}
          onRangeChange={setSearchScope}
          scope={scope}
          onScopeChange={setScope}
          query={query}
          fetching={searchFetching}
          sections={searchSections}
          matchedTags={matchedTags}
          searchTagOpen={searchTagOpen}
          tagDocs={tagDocs}
          favoriteSearchDocs={favoriteSearchDocs}
          matchedTreeNodes={matchedTreeNodes}
          plainSearchDocs={plainSearchDocs}
          remoteLinkedNoteIds={remoteLinkedNoteIds}
          onToggleTag={(tagId) => {
            if (searchTagOpen === tagId) { setSearchTagOpen(null); return; }
            setSearchTagOpen(tagId);
            void tagDocsForSearch(tagId);
          }}
          onPickTreeNode={(node) => {
            if (node.nodeType === "folder") {
              revealTreeNode(node.id);
              return;
            }
            // 知识库命中：展开子树 + 打开 Overview + 关弹层 + 清查询
            setExpanded((current) => new Set(current).add(node.id));
            openKbOverview(node.resourceId);
            setSearchOpen(false);
            setQuery("");
          }}
          onOpenDoc={(noteId) => void openSearchDoc(noteId)}
        />
      )}
      </header>

      {/* ===== 三面板容器（kb 固定置顶；其余区段头 HTML5 拖拽排序；折叠在原位收起；面板高度可拖拽） ===== */}
      <div
        ref={panelScrollRef}
        className="flex min-h-0 flex-1 flex-col overflow-y-auto"
        onClick={(event) => {
          // 点侧栏空白（非行/按钮/面板头）= 清空选中
          const target = event.target as HTMLElement;
          if (target.closest("[data-next-row], button, input, .sbx-row, .sbx-view")) return;
          clearSelection();
          // 聚焦态（库内树空间）点空白只清选中，不退出聚焦
          if (focusRootId) return;
          // 空白点击代表「不针对任何库」：库 Overview 的 URL 要退回空间根，
          // 否则主区还显示着某个库，与"什么都没选"的状态自相矛盾。
          if (state.route.kind === "kb") {
            const ws = getCurrentWorkspace();
            pushAppPathState(moduleAppPath("notebook", ws) ?? KB_ROOT_APP_PATH);
          }
        }}
      >
        {/* 多选浮动工具条：批量删除（知识树内） */}
        {openPluginPanel === null && sidebarView === "kb" && selectedNodeIds.size > 1 && (
          <KbBatchBar
            count={selectedNodeIds.size}
            selectedIds={[...selectedNodeIds]}
            onClearSelection={clearSelection}
          />
        )}

      {/* 内置插件的侧栏面板：模块切换归导航栏（Rail）管，侧栏不放"返回知识库"这类跨模块入口。
          待办/日记/AI 界面独立：顶块 = 插件模块顶块（与文件/回收站同规格），KB 树不渲染。 */}
        {openPluginPanel && (
          <div className="shrink-0">
            {(() => {
              const def = BUILTIN_PLUGINS.find((p) => p.id === openPluginPanel);
              if (!def || !isBuiltinPluginEnabled(def.id)) return null;
              const standalone = def.id === "tasks";
              const PanelIcon = def.id === "tasks" ? ListTodo : Sparkles;
              return (
                <>
                  {standalone ? (
                    <div className="flex h-12 shrink-0 items-center gap-1.5 border-b border-app-border pl-3 pr-2 text-xs">
                      <span className="flex h-4 w-4 shrink-0 items-center justify-center text-tx-tertiary"><PanelIcon size={13} /></span>
                      <span className="min-w-0 truncate text-[12px] font-medium text-tx-primary">{t(def.sidebarPanel.titleKey)}</span>
                    </div>
                  ) : (
                    <div className="mx-2 mb-1 mt-2 flex items-center gap-1 rounded-md bg-accent-primary/10 px-2 py-1">
                      <span className="min-w-0 flex-1 truncate text-[11px] font-medium text-accent-primary">{t(def.sidebarPanel.titleKey)}</span>
                    </div>
                  )}
                  {def.id === "tasks" && <TasksMiniPanel />}
                  {def.id === "pm" && <PmMiniPanel />}
                </>
              );
            })()}
          </div>
        )}
        {sidebarView === "kb" && !openPluginPanel && (
          <SplitView
            itemIds={safeOrder as string[]}
            sizes={sectionHeights as Record<string, number>}
            onSizesChange={(next) => setSectionHeights(next as Partial<Record<SectionId, number>>)}
            collapsedIds={collapsedSections as ReadonlySet<string>}
            renderItem={(id) => {
              const sectionId = id as SectionId;
              // 拖拽视觉：被拖板块整块半透明（=被拿起）；
              // 目标板块按指针在上/下半显示上/下内阴影（=落点预示，阴影随上下移动）
              const isDraggingThis = reorderActive === sectionId;
              const isDropTarget = reorderActive && sectionDropHint?.id === sectionId;
              const shadowClass = isDropTarget
                ? sectionDropHint.after
                  ? "shadow-[inset_0_-14px_18px_-12px_rgba(59,130,246,0.55)]"
                  : "shadow-[inset_0_14px_18px_-12px_rgba(59,130,246,0.55)]"
                : undefined;
              return (
                <div
                  onDragOver={onSectionDragOver(sectionId)}
                  onDrop={onSectionDrop(sectionId)}
                  className={cn("h-full min-h-0 overflow-y-auto", shadowClass, isDraggingThis && "opacity-40")}
                >
                  {sectionMap[sectionId]}
                </div>
              );
            }}
          />
        )}

        {/* ===== 回收站视图 =====
             面板头 h-12：与主区回收站页的筛选行同一节奏，横线贯通对齐。
             职责 = 浏览 + 单条恢复/删除；清空、批量、筛选只在主区完整工作区。 */}
        {sidebarView === "trash" && <TrashSidePanel />}

        {/* ===== 项目管理视图 ===== */}
        {sidebarView === "projects" && (
          <div>
            <div className="flex h-12 shrink-0 items-center gap-1.5 border-b border-app-border pl-3 pr-2 text-xs">
              <span className="flex h-4 w-4 shrink-0 items-center justify-center text-tx-tertiary"><KanbanSquare size={13} /></span>
              <span className="min-w-0 truncate text-[12px] font-medium text-tx-primary">{t("sidebarShellUi.projectManagement")}</span>
            </div>
            <ProjectsSidePanel />
          </div>
        )}

        {/* ===== 分享中心视图 ===== */}
        {sidebarView === "shares" && (
          <div>
            <div className="flex h-12 shrink-0 items-center gap-1.5 border-b border-app-border pl-3 pr-2 text-xs">
              <span className="flex h-4 w-4 shrink-0 items-center justify-center text-tx-tertiary"><Link2 size={13} /></span>
              <span className="min-w-0 truncate text-[12px] font-medium text-tx-primary">{t("sidebarNext.nav.shares")}</span>
            </div>
            <SharesSidePanel />
          </div>
        )}

        {/* ===== 文件视图 =====
             侧栏 = 来源选择 + 该来源的筛选/设置；列表与批量在主区。 */}
        {sidebarView === "files" && <FilesSidePanel />}

        {/* ===== 插件视图（方案 B：侧栏只做入口，不列插件） ===== */}
        {sidebarView === "plugins" && <PluginsSidePanel />}
      </div>

      {/* 调宽把手不在这里：全站只有 App.tsx 的 SidebarResizeHandle 一个（DESIGN-AUDIT 2.9）。 */}

      {/* ===== 知识库 + 新建菜单（复用旧版 KnowledgeTreeCreateDropdown） ===== */}
      {createMenuState && (
        <KnowledgeTreeCreateDropdown
          menu={createMenuState}
          onClose={() => setCreateMenuState(null)}
          onCreate={(parentId, kind) => void handleCreate(parentId, kind)}
          onCreateSheet={(parentId) => {
            setCreateMenuState(null);
            void createSheetInKnowledgeTree(parentId);
          }}
          onCreateFromTemplate={(parentId) => {
            setCreateMenuState(null);
            setTemplatePicker({ parentId });
          }}
          onRequiresTarget={(action, id) => openPicker(action, id, createMenuState.anchor)}
        />
      )}

      {/* 区段头「导入」/ 行菜单「导入」：只列导入项的同一菜单（锚点/定位/关闭行为一致） */}
      {importMenuState && (
        <KnowledgeTreeCreateDropdown
          mode="import"
          menu={importMenuState}
          onClose={() => setImportMenuState(null)}
          onImport={(parentId, importKind) => {
            setImportMenuState(null);
            void handleImport(
              parentId ? nodes.find((node) => node.id === parentId && !node.isDeleted) ?? null : null,
              importKind,
            );
          }}
          onRequiresTarget={(action, id) => openPicker(action, id, importMenuState.anchor)}
        />
      )}

      {/* 根路径：先选类型、再选目标知识库（新建与导入共用一套弹层） */}
      <KnowledgeTreeTargetPicker
        open={Boolean(pickerState)}
        action={pickerState?.action ?? "create"}
        formatLabel={pickerState?.formatLabel ?? ""}
        targets={rootTargets}
        onPick={(target) => void handlePickTarget(target)}
        onClose={() => setPickerState(null)}
      />

      {/* 从模板新建：模板选择对话框 */}
      <NoteTemplatePickerDialog
        open={Boolean(templatePicker)}
        onClose={() => setTemplatePicker(null)}
        onCreate={async (templateId) => {
          try {
            const result = await createNoteFromTemplateInKnowledgeTree(templatePicker?.parentId ?? null, templateId);
            void openNoteFromTab(result.noteId);
          } catch (error) {
            toast.error(t("treeUi.templateCreateFailed"));
            // 继续抛给对话框：它保持打开并显示行内错误，而不是「看起来成功」地关掉
            throw error;
          }
        }}
      />

      {/* 知识树触发的 Yuque 导入面板（与 KnowledgeTreePanel 同款） */}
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

      {/* ===== 知识库 ⋮ 更多菜单（排序/折叠全部/刷新） ===== */}
      {kbMoreOpen && (
        <KbMoreMenu
          at={kbMoreOpen}
          onClose={() => setKbMoreOpen(null)}
          sortMode={sortMode}
          anyFolderExpanded={isAnyFolderExpanded(nodes, expanded)}
          onSortChange={applySortMode}
          onToggleFolders={toggleAllFolders}
          onReload={() => void reload()}
        />
      )}

      {/* ===== 标签 ⋮ 更多菜单（折叠全部/刷新） ===== */}
      {tagsMoreOpen && (
        <TagsMoreMenu
          at={tagsMoreOpen}
          onClose={() => setTagsMoreOpen(null)}
          anyTagExpanded={tags.some((tg) => tagsExpanded.has(tg.id))}
          onToggleTagDocs={toggleAllTagDocs}
          onReload={() => void reloadTags()}
        />
      )}

      {/* ===== 空间浮层：创建 / 加入 / 成员管理 ===== */}
      <SidebarSpaceDialogs
        dialog={spaceDialog}
        workspaceId={activeWorkspace?.id ?? null}
        onClose={() => setSpaceDialog(null)}
        onSpacesChanged={() => { api.getWorkspaces().then((list) => setWorkspaces(list)).catch(() => undefined); }}
        onCreatedWorkspace={switchSpace}
      />

      {/* ===== 行级 ⋮ 菜单（fixed 挂 body 语义，此处挂 aside 根部 fixed 等价） ===== */}
      {rowMenu && (
        <KbRowMenu
          rowMenu={rowMenu}
          nodes={nodes}
          tags={tags}
          tagDocs={tagDocs}
          notebooks={state.notebooks ?? []}
          menuRef={menuRef}
          style={menuStyle}
          onClose={() => setRowMenu(null)}
          onExpandAll={expandAllFolders}
          onCollapseAll={collapseAllFolders}
          onCreateUnder={(parentId) => setCreateMenuState({ parentId, anchor: new DOMRect(rowMenu.x, rowMenu.y, 0, 0) })}
          onImportUnder={(_node, anchor) => setImportMenuState({ parentId: _node.id, anchor })}
          onDuplicateFolder={(node) => void duplicateFolderNode(node)}
          onDuplicateNote={(node) => void duplicateNoteNode(node)}
          onMoveNode={setMoveNodeId}
          onExportFolder={(node, format) => void exportFolderNode(node, format)}
          onExportNote={(node, actionId) => void exportNoteNode(node, actionId)}
          onShareNotebook={setShareNotebook}
          onShareNote={setShareNote}
          onRename={setRenaming}
          onDeleteNode={(nodeId) => void deleteNode(nodeId)}
          onDeleteTag={(tagId) => void deleteTag(tagId)}
          onLocateDoc={(title) => void locateDoc(title)}
          onSplitOpen={(noteId) => actions.splitEditor({ noteId, direction: "right" })}
        />
      )}

      {/* ===== 行菜单触发的移动面板（侧栏内直接选目标目录，支持文档与文件夹） ===== */}
      {moveNodeId && (() => {
        const target = nodes.find((node) => node.id === moveNodeId && !node.isDeleted);
        if (!target) return null;
        return (
          <KnowledgeTreeBatchMovePanel
            selectedNodes={[target]}
            nodes={nodes}
            targetNodes={nodes}
            onMoved={() => { setMoveNodeId(null); void reload(); }}
            onClose={() => setMoveNodeId(null)}
          />
        );
      })()}

      {/* ===== 行菜单触发的分享弹窗 ===== */}
      {shareNote && (
        <ShareModal
          noteId={shareNote.id}
          noteTitle={shareNote.title}
          onClose={() => setShareNote(null)}
        />
      )}
      {shareNotebook && (
        <NotebookShareDialog notebook={shareNotebook} onClose={() => setShareNotebook(null)} />
      )}
    </aside>
  );

  function expandAllFolders() {
    setExpanded((current) => {
      const next = new Set(current);
      for (const node of nodes) {
        if (!node.isDeleted && node.nodeType === "folder") next.add(node.id);
      }
      return next;
    });
  }

  function collapseAllFolders() {
    setExpanded((current) => {
      const next = new Set(current);
      for (const node of nodes) {
        if (!node.isDeleted && node.nodeType === "folder" && node.parentId !== null) next.delete(node.id);
      }
      // 专注根保持展开
      if (focusRootId) next.add(focusRootId);
      return next;
    });
  }
}

/** 侧栏开关：保留导出兼容既有引用（当前无调用方）。 */
export const NEXT_SIDEBAR_ENABLED_KEY = "baseforge-next-sidebar-enabled";

export function isNextSidebarEnabled(): boolean {
  try {
    return localStorage.getItem(NEXT_SIDEBAR_ENABLED_KEY) === "1";
  } catch {
    return false;
  }
}


/** 项目管理侧栏面板（官方插件 pm · 视觉重设计）：项目选择 + 状态分组导航 + 工单速览快改 */
