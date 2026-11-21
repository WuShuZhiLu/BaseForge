/**
 * 知识库 Overview（主区虚拟页）：route.kind === "kb"（/kb/:space/:kbId）。
 *
 * v2 定稿（proto-kb-single-tree-v2 / DESIGN-KB-SINGLE-TREE §2.3）：
 * - 侧栏单击库根行 = 展开子树 + 进入本页；本页不是 notes 记录、不计入文档数
 * - 统计 = 子树内文档数 / 字数（contentText 长度）/ 最近更新时间
 * - 目录带时间戳与虚线引导线：点文件夹 = 目录内展开 + 侧栏树 reveal（不离开 Overview）；
 *   点文档 = 打开编辑器（kbNoteAppPath / sheet 深链）
 * - 头部动作区 = 收藏 / 分享 / 新建 / 导入 / 更多（定位、导出）
 * - 空库 = 空态引导新建第一篇文档
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { FaStar, FaRegStar } from "react-icons/fa";
import { Bold, ChevronRight, Cloud, Code as CodeIcon, Download, Italic, Link as LinkIcon, List, ListOrdered, MoreHorizontal, NotebookPen, Palette, Pencil, Plus, Strikethrough, Trash2, X } from "lucide-react";

import { getCurrentWorkspace } from "@/lib/api";
import {
  knowledgeTreeApi,
  type KnowledgeNodeStats,
  type KnowledgeTreeNode,
} from "@/lib/knowledgeTreeApi";
import { api } from "@/lib/api";
import { pushAppPathState, resolveCurrentAppPathname } from "@/lib/appPathNavigation";
import { kbNoteAppPath, routeSegmentMatches } from "@/lib/appRoute";
import { pushSheetAppPath } from "@/lib/sheetDeepLink";
import { toast } from "@/lib/toast";
import {
  knowledgeTreeIconFor,
  notebookCoverIcon,
  notebookCoverKey,
  notebookCoverValue,
  NOTEBOOK_COVERS,
  referenceNodeIcon,
  type NotebookCoverKey,
} from "@/lib/knowledgeTreeIcons";
import { defaultInlineCreateTitle, type KnowledgeTreeInlineCreateKind } from "@/lib/knowledgeTreeInlineCreate";
import type { KnowledgeImportMenuKind } from "@/lib/knowledgeTreeActionMenuItems";
import { useRemoteLinkedNoteIds } from "@/lib/remoteNoteSync";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import NotebookShareDialog from "@/components/NotebookShareDialog";
import { KnowledgeTreeCreateDropdown } from "@/components/KnowledgeTreeCreateMenuRuntime";
import NoteTemplatePickerDialog from "@/components/NoteTemplatePickerDialog";
import YuqueImport from "@/components/YuqueImport";
import { createNoteFromTemplateInKnowledgeTree, createSheetInKnowledgeTree } from "@/components/knowledgeTreeCreateExtras";
import { importContentIntoKnowledgeTree } from "@/components/knowledgeTreeImport";
import type { Notebook } from "@/types";

const fmtTs = (ts: string) => {
  if (!ts) return "";
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return "";
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
};

const isFolderNode = (node: KnowledgeTreeNode) => node.nodeType === "folder";

/** 头部/空态打开的是同一份共享清单（新建段 / 导入段）。 */
type CreateImportMenuMode = "create" | "import";

export default function KbDetailPage({ kbId }: { kbId: string }) {
  const { t } = useTranslation();
  const [nodes, setNodes] = useState<KnowledgeTreeNode[] | null>(null);
  const [notebooks, setNotebooks] = useState<Notebook[] | null>(null);
  // 统计走服务端聚合（文档数/字数/最近更新/贡献者）：不再全量拉 notes 本地累加。
  const [stats, setStats] = useState<KnowledgeNodeStats | null>(null);
  /** 远程投影笔记：目录行加云朵角标，和侧栏树保持同一识别方式 */
  const remoteLinkedNoteIds = useRemoteLinkedNoteIds();
  const [tocOpen, setTocOpen] = useState<Set<string>>(() => new Set());
  const [creating, setCreating] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  /** 「更多 → 封面颜色」是否展开色板（内联展开，避免窄窗口飞出屏幕） */
  const [coverOpen, setCoverOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement | null>(null);
  // 新建 / 导入共用一份清单与同一个锚定菜单
  const [menuState, setMenuState] = useState<{ mode: CreateImportMenuMode; anchor: DOMRect } | null>(null);
  const [templatePicker, setTemplatePicker] = useState<{ parentId: string | null } | null>(null);
  // Yuque 导入模态：null = 关闭；非 null = 目标笔记本 id
  const [yuqueImportNotebookId, setYuqueImportNotebookId] = useState<string | null>(null);
  // 目录行内命名（新建后的“先建后改名”）
  const [renamingNodeId, setRenamingNodeId] = useState<string | null>(null);
  const [renamingValue, setRenamingValue] = useState<string | null>(null);
  // 重命名（标题行内 input）与总览编辑（简介弹窗）
  const [renaming, setRenaming] = useState<string | null>(null);
  const [descEditing, setDescEditing] = useState(false);
  const [descDraft, setDescDraft] = useState("");
  const descTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [descriptionExpanded, setDescriptionExpanded] = useState(false);
  const [descOverflow, setDescOverflow] = useState(false);
  const descDisplayRef = useRef<HTMLDivElement | null>(null);

  const load = useCallback(() => {
    let cancelled = false;
    knowledgeTreeApi.list()
      .then((res) => { if (!cancelled) setNodes(res.nodes); })
      .catch(() => { if (!cancelled) setNodes([]); });
    api.getNotebooks()
      .then((items) => { if (!cancelled) setNotebooks(items); })
      .catch(() => { if (!cancelled) setNotebooks([]); });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => load(), [load]);

  // 树在侧栏被增删改后同步刷新（同一事件驱动）
  useEffect(() => {
    const onChange = () => load();
    window.addEventListener("baseforge:knowledge-tree-changed", onChange);
    return () => window.removeEventListener("baseforge:knowledge-tree-changed", onChange);
  }, [load]);

  const kbNode = useMemo(
    () => nodes?.find((n) => routeSegmentMatches(n.resourceId, kbId) && n.resourceType === "notebook" && !n.isDeleted) ?? null,
    [nodes, kbId],
  );

  // URL 里的 kbId 可能是 8 位短段（appRoute.toKbSegment），这里按前缀匹配。
  const notebook = notebooks?.find((nb) => routeSegmentMatches(nb.id, kbId)) ?? null;
  /** 接口调用与本地比较必须用完整 id；URL 段只用于定位。 */
  const resolvedKbId = notebook?.id ?? kbNode?.resourceId ?? kbId;
  const description = notebook?.description ?? "";

  // 简介是否超 2 行（折叠态下 clientHeight 被裁剪，用 scrollHeight 比较）。
  // 必须放在早退 return 之前：hooks 数量在所有分支下要一致。
  useEffect(() => {
    const element = descDisplayRef.current;
    if (!element || descriptionExpanded) { setDescOverflow(false); return; }
    setDescOverflow(element.scrollHeight > element.clientHeight + 1);
  }, [description, descriptionExpanded]);

  const childrenMap = useMemo(() => {
    const map = new Map<string | null, KnowledgeTreeNode[]>();
    for (const node of nodes ?? []) {
      if (node.isDeleted) continue;
      const arr = map.get(node.parentId) ?? [];
      arr.push(node);
      map.set(node.parentId, arr);
    }
    for (const arr of map.values()) {
      arr.sort((a, b) => a.sortOrder - b.sortOrder);
    }
    return map;
  }, [nodes]);

  // 目录时间戳 = 子树内该节点及子孙的最大 updatedAt（节点自身的 updatedAt 由触发器随笔记更新）
  const subtreeUpdatedAt = useMemo(() => {
    const map = new Map<string, string>();
    if (!kbNode) return map;
    const walk = (id: string): string => {
      let latest = "";
      for (const child of childrenMap.get(id) ?? []) {
        const childLatest = isFolderNode(child) ? walk(child.id) : child.updatedAt;
        if (childLatest > latest) latest = childLatest;
        map.set(child.id, childLatest);
      }
      return latest;
    };
    walk(kbNode.id);
    return map;
  }, [kbNode, childrenMap]);

  // 统计：优先服务端聚合（含字数/贡献者）；接口不可用时回落到树数据本地计数
  const localStats = useMemo(() => {
    if (!kbNode) return null;
    let docCount = 0;
    let updatedAt = kbNode.updatedAt;
    const walk = (id: string) => {
      for (const child of childrenMap.get(id) ?? []) {
        if (child.updatedAt > updatedAt) updatedAt = child.updatedAt;
        if (isFolderNode(child)) { walk(child.id); continue; }
        docCount += 1;
      }
    };
    walk(kbNode.id);
    return { docCount, updatedAt };
  }, [kbNode, childrenMap]);

  const kbNodeId = kbNode?.id ?? null;
  useEffect(() => {
    if (!kbNodeId) { setStats(null); return; }
    let cancelled = false;
    knowledgeTreeApi.stats(kbNodeId)
      .then((res) => { if (!cancelled) setStats(res); })
      .catch(() => { if (!cancelled) setStats(null); });
    return () => { cancelled = true; };
  }, [kbNodeId]);

  const openDoc = useCallback((node: KnowledgeTreeNode) => {
    const ws = getCurrentWorkspace();
    // 表格走深链；导图归一后是笔记文档（contentFormat="mindmap"），直接当笔记打开
    if (node.noteType === "sheet") {
      pushSheetAppPath(node.resourceId);
      return;
    }
    if (node.resourceType === "file") {
      toast.info(t("kbDetailUi.openFileInSidebar"));
      return;
    }
    // 聚焦态以地址栏为准（state.route 异步回灌会读到旧值），?tree=focus 一并保留
    const focusedNow = new URLSearchParams(window.location.search).get("tree") === "focus";
    pushAppPathState(`${kbNoteAppPath(ws, kbId, node.resourceId)}${focusedNow ? "?tree=focus" : ""}`);
  }, [kbId, t]);

  // 收藏/取消收藏知识库（树节点的 isFavorite，与侧栏收藏区共用一份数据）
  const toggleFavorite = useCallback(async () => {
    if (!kbNode) return;
    const next = kbNode.isFavorite === 1 ? 0 : 1;
    try {
      await knowledgeTreeApi.update(kbNode.id, { isFavorite: next });
      window.dispatchEvent(new CustomEvent("baseforge:knowledge-tree-changed"));
    } catch (err) {
      console.error("[KbDetailPage] toggle favorite failed:", err);
      toast.error(next === 1 ? t("kbDetailUi.favoriteFailed") : t("kbDetailUi.unfavoriteFailed"));
    }
  }, [kbNode, t]);

  // 目录点文件夹：目录内展开 + 侧栏树 reveal（不离开 Overview）
  const toggleToc = useCallback((id: string) => {
    setTocOpen((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  // 按类型新建：先建后改名——创建后目录行进入行内命名态（Esc 保留默认名）
  const createDocOfKind = useCallback(async (kind: KnowledgeTreeInlineCreateKind, parentId: string | null) => {
    setMenuState(null);
    if (!kbNode || !parentId || creating) return;
    setCreating(true);
    try {
      const created = await knowledgeTreeApi.create({
        parentId,
        nodeType: kind,
        title: defaultInlineCreateTitle(kind),
      });
      window.dispatchEvent(new CustomEvent("baseforge:knowledge-tree-changed"));
      setTocOpen((current) => new Set(current).add(parentId));
      // 先建后改名：留在总览，目录行进入行内命名态（编辑器等改完自己点开）
      setRenamingNodeId(created.id);
      setRenamingValue(created.title);
    } catch (err) {
      console.error("[KbDetailPage] create doc failed:", err);
      toast.error(t("kbDetailUi.createFailed"));
    } finally {
      setCreating(false);
    }
  }, [kbNode, creating, t]);

  /** 头部「新建 / 导入」与空库态 CTA 共用：以按钮位置为锚点打开共享菜单。 */
  const openCreateImportMenu = useCallback((mode: CreateImportMenuMode, event: React.MouseEvent<HTMLElement>) => {
    setMenuState({ mode, anchor: event.currentTarget.getBoundingClientRect() });
  }, []);

  const handleMenuCreate = useCallback((parentId: string | null, kind: KnowledgeTreeInlineCreateKind) => {
    setMenuState(null);
    // 表格直连表格编辑器（标题输入后跳 /sheets/:id），其余留在总览行内命名
    if (kind === "sheet") { void createSheetInKnowledgeTree(parentId); return; }
    void createDocOfKind(kind, parentId);
  }, [createDocOfKind]);

  const handleMenuImport = useCallback(async (parentId: string | null, kind: KnowledgeImportMenuKind) => {
    setMenuState(null);
    if (!kbNode) return;
    // Yuque 走模态流程，需要物理 notebookId
    if (kind === "yuque") {
      setYuqueImportNotebookId(kbNode.resourceId);
      return;
    }
    const parent = parentId ? (nodes ?? []).find((node) => node.id === parentId) ?? kbNode : kbNode;
    try {
      const imported = await importContentIntoKnowledgeTree(kind, {
        parent,
        nodes: nodes ?? [],
        fallbackNotebookId: null,
      });
      window.dispatchEvent(new CustomEvent("baseforge:knowledge-tree-changed"));
      if (!imported) return;
      // excel 导入产出轻量表格，走深链；其余直接打开导入的笔记
      if (kind === "excel") pushSheetAppPath(imported.id);
      else pushAppPathState(kbNoteAppPath(getCurrentWorkspace(), kbId, imported.id));
    } catch (err) {
      console.error("[KbDetailPage] import failed:", err);
      toast.error((err as Error)?.message || t("sidebarShellUi.importFailed"));
    }
  }, [kbNode, nodes, kbId, t]);

  const handleTemplateCreate = useCallback(async (templateId: string) => {
    const parentId = templatePicker?.parentId ?? kbNode?.id ?? null;
    const created = await createNoteFromTemplateInKnowledgeTree(parentId, templateId);
    pushAppPathState(kbNoteAppPath(getCurrentWorkspace(), kbId, created.noteId));
  }, [templatePicker?.parentId, kbNode?.id, kbId]);

  // 目录行内命名提交：Esc / 清空 = 保留默认名
  const commitNodeRename = useCallback(async () => {
    const nodeId = renamingNodeId;
    const title = renamingValue?.trim();
    setRenamingNodeId(null);
    setRenamingValue(null);
    if (!nodeId || !title) return;
    try {
      await knowledgeTreeApi.update(nodeId, { title });
      window.dispatchEvent(new CustomEvent("baseforge:knowledge-tree-changed"));
    } catch (err) {
      console.error("[KbDetailPage] rename node failed:", err);
      toast.error(t("kbDetailUi.renameFailed"));
    }
  }, [renamingNodeId, renamingValue, t]);

  // 换封面：把色键（cover:<key>）写进 notebooks.icon，侧栏与总览同步生效
  const updateCover = useCallback(async (key: NotebookCoverKey) => {
    const value = notebookCoverValue(key);
    try {
      await api.updateNotebook(resolvedKbId, { icon: value });
      setNotebooks((current) => (current ?? []).map((nb) => (nb.id === resolvedKbId ? { ...nb, icon: value } : nb)));
      window.dispatchEvent(new CustomEvent("baseforge:knowledge-tree-changed"));
    } catch (err) {
      console.error("[KbDetailPage] update cover failed:", err);
      toast.error(t("kbDetailUi.coverFailed"));
    }
  }, [kbId, t]);

  // 行内重命名：提交后由树变更事件刷新侧栏与本页标题
  const commitRename = useCallback(async () => {
    if (!kbNode || renaming === null) return;
    const title = renaming.trim();
    setRenaming(null);
    if (!title || title === kbNode.title) return;
    try {
      await knowledgeTreeApi.update(kbNode.id, { title });
      window.dispatchEvent(new CustomEvent("baseforge:knowledge-tree-changed"));
    } catch (err) {
      console.error("[KbDetailPage] rename kb failed:", err);
      toast.error(t("kbDetailUi.renameFailed"));
    }
  }, [kbNode, renaming, t]);

  // 删除知识库：删除后退出 Overview（去掉 ?tree= 进入态，与侧栏 exitKb 同语义）
  const deleteKb = useCallback(async () => {
    if (!kbNode) return;
    try {
      await knowledgeTreeApi.remove(kbNode.id, "subtree");
      window.dispatchEvent(new CustomEvent("baseforge:knowledge-tree-changed"));
      const params = new URLSearchParams(window.location.search);
      params.delete("tree");
      const qs = params.toString();
      pushAppPathState(`${resolveCurrentAppPathname()}${qs ? `?${qs}` : ""}`);
    } catch (err) {
      console.error("[KbDetailPage] delete kb failed:", err);
      toast.error(t("kbDetailUi.deleteFailed"));
    }
  }, [kbNode, t]);

  // 编辑总览：保存知识库描述（notebooks.description）
  const commitDescription = useCallback(async () => {
    const trimmed = descDraft.trim();
    setDescEditing(false);
    setDescriptionExpanded(false);
    try {
      await api.updateNotebook(resolvedKbId, { description: trimmed });
      setNotebooks((current) => (current ?? []).map((nb) => (nb.id === resolvedKbId ? { ...nb, description: trimmed } : nb)));
    } catch (err) {
      console.error("[KbDetailPage] update description failed:", err);
      toast.error(t("kbDetailUi.descriptionFailed"));
    }
  }, [descDraft, resolvedKbId, t]);

  // 简介编辑工具条：把选中文本包上 Markdown 标记（加粗/斜体/删除线/链接/代码）
  const wrapDescSelection = useCallback((before: string, after = before, placeholder = "") => {
    const textarea = descTextareaRef.current;
    if (!textarea) return;
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const value = descDraft;
    const selected = value.slice(start, end) || placeholder;
    const next = `${value.slice(0, start)}${before}${selected}${after}${value.slice(end)}`;
    setDescDraft(next);
    requestAnimationFrame(() => {
      textarea.focus();
      textarea.setSelectionRange(start + before.length, start + before.length + selected.length);
    });
  }, [descDraft]);

  // 列表：给选中的每一行加前缀（"- " / "1. "），再按一次去掉
  const toggleDescListPrefix = useCallback((ordered: boolean) => {
    const textarea = descTextareaRef.current;
    if (!textarea) return;
    const value = descDraft;
    const start = value.lastIndexOf("\n", textarea.selectionStart - 1) + 1;
    const end = value.indexOf("\n", textarea.selectionEnd);
    const stop = end === -1 ? value.length : end;
    const block = value.slice(start, stop);
    const prefix = ordered ? "1. " : "- ";
    const lines = block.split("\n");
    const allListed = lines.every((line) => line.startsWith(prefix));
    const nextBlock = lines
      .map((line, index) => (allListed ? line.slice(prefix.length) : `${ordered ? `${index + 1}. ` : prefix}${line}`))
      .join("\n");
    setDescDraft(`${value.slice(0, start)}${nextBlock}${value.slice(stop)}`);
    requestAnimationFrame(() => {
      textarea.focus();
      textarea.setSelectionRange(start, start + nextBlock.length);
    });
  }, [descDraft]);

  // 点击「更多」菜单外任意位置关闭（新建/导入菜单自行管理外部关闭）
  useEffect(() => {
    if (!moreOpen) return;
    const onDown = (event: MouseEvent) => {
      if (moreRef.current && !moreRef.current.contains(event.target as Node)) { setMoreOpen(false); setCoverOpen(false); }
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [moreOpen]);

  const revealNode = useCallback((nodeId: string) => {
    window.dispatchEvent(new CustomEvent("baseforge:kb-reveal-node", { detail: { nodeId } }));
  }, []);

  const renderTocRows = (parentId: string, depth: number): React.ReactNode => {
    const children = childrenMap.get(parentId) ?? [];
    return children.map((node) => {
      const ts = fmtTs(subtreeUpdatedAt.get(node.id) ?? node.updatedAt);
      const indent = { paddingLeft: depth * 24 };
      if (isFolderNode(node)) {
        const hasKids = (childrenMap.get(node.id) ?? []).length > 0;
        const open = tocOpen.has(node.id);
        return (
          <React.Fragment key={node.id}>
            <div
              role="button"
              tabIndex={0}
              onClick={() => { toggleToc(node.id); if (!open) revealNode(node.id); }}
              onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { toggleToc(node.id); if (!open) revealNode(node.id); } }}
              className="group flex h-9 w-full cursor-pointer select-none items-center gap-2 rounded-md pr-2 text-left text-[13.5px] text-tx-primary hover:bg-app-hover"
              style={indent}
            >
              <span className={`flex w-4 shrink-0 items-center justify-center text-tx-tertiary ${hasKids ? "" : "opacity-0"}`}>
                <ChevronRight size={12} className={`transition-transform ${open ? "rotate-90" : ""}`} />
              </span>
              <span className="shrink-0">{knowledgeTreeIconFor(node, false, 13)}</span>
              {renamingNodeId === node.id ? (
                <input
                  autoFocus
                  value={renamingValue ?? ""}
                  onClick={(event) => event.stopPropagation()}
                  onChange={(event) => setRenamingValue(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") void commitNodeRename();
                    if (event.key === "Escape") { setRenamingNodeId(null); setRenamingValue(null); }
                  }}
                  onBlur={() => void commitNodeRename()}
                  className="min-w-0 flex-1 rounded-md border border-app-border bg-app-bg px-1.5 py-0.5 text-[13.5px] text-tx-primary outline-none no-focus-ring focus:border-accent-primary"
                />
              ) : (
                <span className="max-w-[70%] shrink-0 truncate whitespace-nowrap font-medium">{node.title}</span>
              )}
              {/* 虚线引导线：标题与时间之间的视线通道 */}
              <span className="mx-2 h-0 min-w-4 flex-1 border-t border-dashed border-app-border" />
              <span className="shrink-0 text-[11.5px] tabular-nums text-tx-tertiary">{ts}</span>
            </div>
            {open && hasKids && renderTocRows(node.id, depth + 1)}
          </React.Fragment>
        );
      }
      const icon = <span className="shrink-0">{knowledgeTreeIconFor(node, false, 13)}</span>;
      return (
        <div
          key={node.id}
          role="button"
          tabIndex={0}
          onClick={() => openDoc(node)}
          onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") openDoc(node); }}
          className="group flex h-9 w-full cursor-pointer select-none items-center gap-2 rounded-md pr-2 text-left text-[13.5px] text-tx-primary hover:bg-app-hover"
          style={indent}
        >
          <span className="w-4 shrink-0" />
          {icon}
          {renamingNodeId === node.id ? (
            <input
              autoFocus
              value={renamingValue ?? ""}
              onClick={(event) => event.stopPropagation()}
              onChange={(event) => setRenamingValue(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") void commitNodeRename();
                if (event.key === "Escape") { setRenamingNodeId(null); setRenamingValue(null); }
              }}
              onBlur={() => void commitNodeRename()}
              className="min-w-0 flex-1 rounded-md border border-app-border bg-app-bg px-1.5 py-0.5 text-[13.5px] text-tx-primary outline-none no-focus-ring focus:border-accent-primary"
            />
          ) : (
            <>
              <span className="max-w-[70%] shrink-0 truncate whitespace-nowrap">{node.title}</span>
              {node.isReference && (
                <span className="ml-1 inline-flex shrink-0 align-[-1px]" title={t("kbDetailUi.referencePathTitle")}>
                  {referenceNodeIcon(10)}
                </span>
              )}
              {remoteLinkedNoteIds.has(node.resourceId) && (
                <span
                  className="ml-1 inline-flex shrink-0 align-[-1px] text-sky-500"
                  title={t("kbDetailUi.remoteNoteTitle")}
                  aria-label={t("kbDetailUi.remoteNoteAria")}
                >
                  <Cloud size={10} />
                </span>
              )}
            </>
          )}
          <span className="mx-2 h-0 min-w-4 flex-1 border-t border-dashed border-app-border" />
          <span className="shrink-0 text-[11.5px] tabular-nums text-tx-tertiary">{ts}</span>
        </div>
      );
    });
  };

  if (nodes === null) {
    return (
      <div className="flex flex-1 items-center justify-center text-[12px] text-tx-tertiary">
        {t("kbDetailUi.loading")}
      </div>
    );
  }

  if (!kbNode) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 text-tx-tertiary">
        <span className="text-[28px] leading-none opacity-40">📗</span>
        <p className="text-[13px]">{t("kbDetailUi.notFound")}</p>
      </div>
    );
  }

  // 统计展示：服务端优先，本地树数据兜底（接口不可用时字数显示为 —）
  const docCount = stats?.docCount ?? localStats?.docCount ?? 0;
  const charCount = stats?.charCount ?? null;
  const updatedAt = stats?.updatedAt || localStats?.updatedAt || "";
  const contributors = stats?.contributors ?? [];
  const isEmpty = docCount === 0;
  const avatarColors = ["#2563eb", "#0891b2", "#7c3aed"];
  const isFavorite = kbNode.isFavorite === 1;
  // 当前生效封面（与侧栏同一规则：自选优先，默认蓝色）
  const coverKey = notebookCoverKey(kbNode.icon);

  return (
    <div className="flex-1 overflow-y-auto bg-app-bg dark:bg-app-surface">
      <div className="mx-auto max-w-3xl px-10 pb-24 pt-12">
        {/* 头部：图标 / 标题 / 统计 / 动作区（收藏 / 分享 / 新建 / 更多） */}
        <div className="flex items-start gap-4">
          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-app-hover">
            <span className="leading-none">{notebookCoverIcon(kbNode.icon, 28)}</span>
          </div>
          <div className="min-w-0 flex-1">
            {renaming !== null ? (
              <input
                autoFocus
                value={renaming}
                onChange={(event) => setRenaming(event.target.value)}
                onBlur={() => void commitRename()}
                onKeyDown={(event) => {
                  if (event.key === "Enter") void commitRename();
                  if (event.key === "Escape") setRenaming(null);
                }}
                className="w-full rounded-md border border-app-border bg-app-bg px-2 py-0.5 text-[20px] font-semibold text-tx-primary outline-none no-focus-ring focus:border-accent-primary"
              />
            ) : (
              <h1 className="truncate text-[22px] font-semibold text-tx-primary">{kbNode.title}</h1>
            )}
            <p className="mt-1.5 text-[12.5px] text-tx-tertiary">
              <b className="text-tx-secondary">{docCount}</b> {t("kbDetailUi.docCountUnit")}
              {charCount !== null && (
                <>
                  {" "}
                  <span className="mx-1 text-app-border">·</span>{" "}
                  <b className="text-tx-secondary">{charCount}</b> {t("kbDetailUi.charCountUnit")}
                </>
              )}
              <span className="mx-1 text-app-border">·</span>{" "}
              {t("kbDetailUi.updatedAt", { time: fmtTs(updatedAt) || "—" })}
            </p>
            {contributors.length > 0 && (
              <div className="mt-3 flex items-center gap-2 text-[12px] text-tx-tertiary">
                <div className="flex items-center">
                  {contributors.map((contributor, index) => (
                    <span
                      key={contributor.userId}
                      title={t("kbDetailUi.contributorTitle", {
                        name: contributor.displayName || contributor.username,
                        count: contributor.docCount,
                      })}
                      className="flex h-6 w-6 items-center justify-center rounded-full border-2 border-app-bg text-[10px] font-medium text-white"
                      style={{
                        marginLeft: index === 0 ? 0 : -7,
                        background: avatarColors[index % avatarColors.length],
                      }}
                    >
                      {(contributor.displayName || contributor.username).slice(0, 1).toUpperCase()}
                    </span>
                  ))}
                </div>
                <span>
                  {t(
                    contributors.length > 1 ? "kbDetailUi.contributorsMultiple" : "kbDetailUi.contributorsSingle",
                    { count: contributors.length },
                  )}
                </span>
              </div>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => void toggleFavorite()}
              className={`flex items-center gap-1.5 rounded-full border border-app-border bg-app-elevated px-3.5 py-1.5 text-[12.5px] hover:bg-app-hover ${isFavorite ? "text-amber-500" : "text-tx-secondary"}`}
            >
              {isFavorite ? <FaStar size={12} /> : <FaRegStar size={12} />}
              {isFavorite ? t("kbDetailUi.favorited") : t("kbDetailUi.favorite")}
            </button>
            <button
              type="button"
              onClick={() => setSharing(true)}
              className="rounded-full border border-app-border bg-app-elevated px-3.5 py-1.5 text-[12.5px] text-tx-secondary hover:bg-app-hover"
            >
              {t("kbDetailUi.share")}
            </button>
            <button
              type="button"
              onClick={(event) => openCreateImportMenu("create", event)}
              disabled={creating}
              className="flex items-center gap-1.5 rounded-full bg-accent-primary px-4 py-1.5 text-[12.5px] font-medium text-white hover:opacity-90 disabled:opacity-60"
            >
              <Plus size={14} />
              {t("kbDetailUi.create")}
            </button>
            <button
              type="button"
              onClick={(event) => openCreateImportMenu("import", event)}
              className="flex items-center gap-1.5 rounded-full border border-app-border bg-app-elevated px-3.5 py-1.5 text-[12.5px] text-tx-secondary hover:bg-app-hover"
            >
              <Download size={14} />
              {t("treeMenuUi.import")}
            </button>
            <div className="relative" ref={moreRef}>
              <button
                type="button"
                onClick={() => { setMoreOpen((open) => !open); setCoverOpen(false); }}
                className="flex h-8 w-8 items-center justify-center rounded-full border border-app-border bg-app-elevated text-tx-secondary hover:bg-app-hover"
                aria-label={t("kbDetailUi.moreActions")}
              >
                <MoreHorizontal size={14} />
              </button>
              {moreOpen && (
                <div className="absolute right-0 top-9 z-10 w-52 rounded-xl border border-app-border bg-app-bg p-1 shadow-lg">
                  <button
                    type="button"
                    onClick={() => { setMoreOpen(false); setRenaming(kbNode.title); }}
                    className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px] text-tx-primary hover:bg-app-hover"
                  >
                    <Pencil size={13} className="text-tx-tertiary" />
                    {t("kbDetailUi.rename")}
                  </button>
                  <button
                    type="button"
                    onClick={() => { setMoreOpen(false); setDescDraft(notebook?.description ?? ""); setDescEditing(true); }}
                    className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px] text-tx-primary hover:bg-app-hover"
                  >
                    <NotebookPen size={13} className="text-tx-tertiary" />
                    {t("kbDetailUi.editOverview")}
                  </button>
                  <div>
                    <button
                      type="button"
                      onClick={() => setCoverOpen((open) => !open)}
                      className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px] text-tx-primary hover:bg-app-hover"
                    >
                      <Palette size={13} className="text-tx-tertiary" />
                      <span className="min-w-0 flex-1">{t("kbDetailUi.coverColor")}</span>
                      <span className="shrink-0 leading-none">{notebookCoverIcon(kbNode.icon, 13)}</span>
                      <ChevronRight size={12} className={`shrink-0 text-tx-tertiary transition-transform ${coverOpen ? "rotate-90" : ""}`} />
                    </button>
                    {/* 颜色条直接展开在菜单内：不再做右侧飞出层，窗口窄时不会跑到屏幕外 */}
                    {coverOpen && (
                      <div className="flex items-center gap-1.5 px-2 pb-1.5 pt-0.5">
                        {NOTEBOOK_COVERS.map((cover) => (
                          <button
                            key={cover.key}
                            type="button"
                            title={cover.label}
                            onClick={() => void updateCover(cover.key)}
                            className={`flex h-7 w-7 items-center justify-center rounded-md hover:bg-app-hover ${coverKey === cover.key ? "bg-app-hover ring-1 ring-accent-primary" : ""}`}
                          >
                            {notebookCoverIcon(notebookCoverValue(cover.key), 16)}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => { setMoreOpen(false); void deleteKb(); }}
                    className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px] text-red-600 hover:bg-red-500/10 dark:text-red-400"
                  >
                    <Trash2 size={13} />
                    {t("kbDetailUi.deleteKb")}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* 库简介（notebooks.description，Markdown）：点击或经"更多 → 编辑总览"在原位编辑 */}
        {descEditing ? (
          <div className="mt-5">
            {/* 语雀式总览编辑卡：工具条在卡内顶部，编辑区无边框，底部为动作区 */}
            <div className="rounded-xl border border-app-border bg-app-elevated transition-colors focus-within:border-accent-primary/60">
              <div className="flex items-center gap-0.5 px-2.5 pt-2">
                <button type="button" title={t("kbDetailUi.bold")} onMouseDown={(event) => event.preventDefault()} onClick={() => wrapDescSelection("**", "**", t("kbDetailUi.placeholderBold"))}
                  className="flex h-7 w-7 items-center justify-center rounded-md text-tx-secondary hover:bg-app-hover"><Bold size={14} /></button>
                <button type="button" title={t("kbDetailUi.italic")} onMouseDown={(event) => event.preventDefault()} onClick={() => wrapDescSelection("*", "*", t("kbDetailUi.placeholderItalic"))}
                  className="flex h-7 w-7 items-center justify-center rounded-md text-tx-secondary hover:bg-app-hover"><Italic size={14} /></button>
                <button type="button" title={t("kbDetailUi.strikethrough")} onMouseDown={(event) => event.preventDefault()} onClick={() => wrapDescSelection("~~", "~~", t("kbDetailUi.placeholderStrikethrough"))}
                  className="flex h-7 w-7 items-center justify-center rounded-md text-tx-secondary hover:bg-app-hover"><Strikethrough size={14} /></button>
                <span className="mx-1 h-4 w-px bg-app-border" />
                <button type="button" title={t("kbDetailUi.orderedList")} onMouseDown={(event) => event.preventDefault()} onClick={() => toggleDescListPrefix(true)}
                  className="flex h-7 w-7 items-center justify-center rounded-md text-tx-secondary hover:bg-app-hover"><ListOrdered size={14} /></button>
                <button type="button" title={t("kbDetailUi.bulletList")} onMouseDown={(event) => event.preventDefault()} onClick={() => toggleDescListPrefix(false)}
                  className="flex h-7 w-7 items-center justify-center rounded-md text-tx-secondary hover:bg-app-hover"><List size={14} /></button>
                <span className="mx-1 h-4 w-px bg-app-border" />
                <button type="button" title={t("kbDetailUi.link")} onMouseDown={(event) => event.preventDefault()} onClick={() => wrapDescSelection("[", "](https://)", t("kbDetailUi.placeholderLink"))}
                  className="flex h-7 w-7 items-center justify-center rounded-md text-tx-secondary hover:bg-app-hover"><LinkIcon size={14} /></button>
                <button type="button" title={t("kbDetailUi.code")} onMouseDown={(event) => event.preventDefault()} onClick={() => wrapDescSelection("`", "`", t("kbDetailUi.placeholderCode"))}
                  className="flex h-7 w-7 items-center justify-center rounded-md text-tx-secondary hover:bg-app-hover"><CodeIcon size={14} /></button>
              </div>
              <textarea
                ref={descTextareaRef}
                autoFocus
                value={descDraft}
                onChange={(event) => setDescDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) void commitDescription();
                  if (event.key === "Escape") setDescEditing(false);
                }}
                rows={4}
                placeholder={t("kbDetailUi.descriptionPlaceholder")}
                className="w-full resize-none border-0 bg-transparent px-4 pb-2 pt-1.5 text-[13.5px] leading-relaxed text-tx-primary outline-none no-focus-ring focus:ring-0"
              />
              <div className="flex items-center justify-end gap-3 border-t border-app-border/60 px-3 py-2">
                <span className="mr-auto text-[11px] text-tx-tertiary">{t("kbDetailUi.saveHint")}</span>
                <button
                  type="button"
                  onClick={() => setDescEditing(false)}
                  className="text-[12px] text-tx-tertiary hover:text-tx-secondary"
                >
                  {t("kbDetailUi.cancel")}
                </button>
                <button
                  type="button"
                  onClick={() => void commitDescription()}
                  className="rounded-full bg-accent-primary px-3.5 py-1 text-[12px] font-medium text-white hover:opacity-90"
                >
                  {t("kbDetailUi.save")}
                </button>
              </div>
            </div>
          </div>
        ) : description ? (
          <div className="mt-5">
            {/* 纯展示；编辑入口在“更多 → 编辑总览”。超 2 行折叠，按钮仅在真正溢出时出现 */}
            <div
              ref={descDisplayRef}
              className={`text-[13px] leading-relaxed text-tx-secondary [&_a]:text-accent-primary [&_a]:underline [&_code]:rounded [&_code]:bg-app-hover [&_code]:px-1 [&_code]:text-[12px] ${descriptionExpanded ? "" : "line-clamp-2"}`}
            >
              <ReactMarkdown remarkPlugins={[remarkGfm]}>
                {/* 单个换行预处理为 Markdown 硬换行（行尾两空格），保留编辑时的手动分行 */}
                {description.replace(/(?<!\n)\n(?!\n)/gu, "  \n")}
              </ReactMarkdown>
            </div>
            {(descOverflow || descriptionExpanded) && (
              <button
                type="button"
                onClick={() => setDescriptionExpanded((expanded) => !expanded)}
                className="mt-0.5 text-[12px] text-accent-primary hover:opacity-80"
              >
                {descriptionExpanded ? t("kbDetailUi.collapse") : t("kbDetailUi.expand")}
              </button>
            )}
          </div>
        ) : null}

        {isEmpty ? (
          <div className="mt-14 rounded-xl border-[1.5px] border-dashed border-app-border bg-app-elevated px-6 py-12 text-center">
            <span className="mx-auto block leading-none opacity-40">{notebookCoverIcon(kbNode.icon, 30)}</span>
            <h3 className="mt-3 text-[15px] font-medium text-tx-primary">{t("kbDetailUi.emptyTitle")}</h3>
            <p className="mt-1 text-[12.5px] text-tx-tertiary">{t("kbDetailUi.emptyHint")}</p>
            <div className="mt-5 flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={(event) => openCreateImportMenu("create", event)}
                disabled={creating}
                className="flex items-center gap-1.5 rounded-full bg-accent-primary px-4 py-1.5 text-[12.5px] font-medium text-white hover:opacity-90 disabled:opacity-60"
              >
                <Plus size={14} />
                {t("kbDetailUi.create")}
              </button>
              <button
                type="button"
                onClick={(event) => openCreateImportMenu("import", event)}
                className="flex items-center gap-1.5 rounded-full border border-app-border bg-app-elevated px-4 py-1.5 text-[12.5px] text-tx-secondary hover:bg-app-hover"
              >
                <Download size={14} />
                {t("treeMenuUi.import")}
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="mb-2 mt-9 flex items-baseline gap-2.5">
              <h3 className="text-[12px] font-semibold text-tx-secondary">{t("kbDetailUi.tocTitle")}</h3>
              <span className="rounded-full bg-app-panel px-2 py-0.5 text-[11px] text-tx-tertiary">
                {t("kbDetailUi.tocCount", { count: docCount })}
              </span>
              <span className="text-[11.5px] text-tx-tertiary">{t("kbDetailUi.tocHint")}</span>
            </div>
            <div className="pb-4">
              {renderTocRows(kbNode.id, 0)}
            </div>
          </>
        )}
      </div>

      {sharing && notebook && (
        <NotebookShareDialog notebook={notebook} onClose={() => setSharing(false)} />
      )}

      {/* 新建 / 导入：与侧栏同一份清单、同一个锚定菜单（parentId 恒为本库节点） */}
      <KnowledgeTreeCreateDropdown
        menu={menuState?.mode === "create" ? { parentId: kbNode.id, anchor: menuState.anchor } : null}
        onClose={() => setMenuState(null)}
        onCreate={handleMenuCreate}
        onCreateFromTemplate={(parentId) => {
          setMenuState(null);
          setTemplatePicker({ parentId });
        }}
        onImport={(parentId, kind) => void handleMenuImport(parentId, kind)}
      />
      {/* 导入入口：同一个菜单组件，只列导入段（无二级 flyout） */}
      <KnowledgeTreeCreateDropdown
        mode="import"
        menu={menuState?.mode === "import" ? { parentId: kbNode.id, anchor: menuState.anchor } : null}
        onClose={() => setMenuState(null)}
        onImport={(parentId, kind) => void handleMenuImport(parentId, kind)}
      />
      <NoteTemplatePickerDialog
        open={Boolean(templatePicker)}
        onClose={() => setTemplatePicker(null)}
        onCreate={handleTemplateCreate}
      />
      {yuqueImportNotebookId !== null && (
        <div
          className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/40 p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setYuqueImportNotebookId(null);
          }}
        >
          <div className="max-h-[82vh] w-full max-w-lg overflow-y-auto rounded-xl border border-app-border bg-app-elevated p-5 shadow-2xl">
            <div className="mb-3 flex items-center justify-between gap-3">
              <span className="text-sm font-medium text-tx-primary">{t("treeUi.importFromYuque")}</span>
              <button
                type="button"
                onClick={() => setYuqueImportNotebookId(null)}
                className="rounded-md p-1 text-tx-tertiary hover:bg-app-hover hover:text-tx-primary"
                aria-label={t("common.close")}
              >
                <X size={16} />
              </button>
            </div>
            <YuqueImport defaultNotebookId={yuqueImportNotebookId ?? undefined} />
          </div>
        </div>
      )}
    </div>
  );
}
