import { useEffect, useMemo, useState, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import i18n from "i18next";
import type { TFunction } from "i18next";
import {
  ArrowLeftRight,
  Copy,
  Download,
  FileArchive,
  FileCode,
  FilePlus,
  FileText,
  FileType2,
  FolderInput,
  FolderPlus,
  Image as ImageIcon,
  Link2,
  LayoutTemplate,
  Lock,
  LockKeyhole,
  MoreHorizontal,
  Pencil,
  Plus,
  Printer,
  Search,
  SearchX,
  ShieldCheck,
  Share2,
  SplitSquareHorizontal,
  SplitSquareVertical,
  Star,
  StarOff,
  Trash2,
  Unlock,
  Upload,
} from "lucide-react";

import ContextMenu, { type ContextMenuItem } from "@/components/ContextMenu";
import {
  excludeNotebookFromSearch,
  includeNotebookInSearch,
  listSearchNotebookExclusions,
  resolveSearchNotebookExclusionStatus,
  type SearchNotebookExclusionStatus,
} from "@/lib/searchNotebookExclusions";
import { buildNoteContextMenuLayout } from "@/components/noteContextMenuLayout";
import {
  NOTEBOOK_COVERS,
  notebookCoverIcon,
  notebookCoverKey,
  notebookCoverValue,
  type NotebookCoverKey,
} from "@/lib/knowledgeTreeIcons";
import NotebookShareDialog from "@/components/NotebookShareDialog";
import ShareModal from "@/components/ShareModal";
import { confirm, prompt } from "@/components/ui/confirm";
import {
  importMarkdownIntoKnowledgeTree,
  importMarkdownZipIntoKnowledgeTree,
  importWeChatArticleIntoKnowledgeTree,
  importWordIntoKnowledgeTree,
} from "@/components/knowledgeTreeImport";
import type { ContextMenuState } from "@/hooks/useContextMenu";
import { api } from "@/lib/api";
import {
  exportSingleNote,
  exportSingleNoteAsPDF,
  exportNoteAsImage,
  type ExportProgress,
} from "@/lib/exportService";
import {
  NOTEBOOK_EXPORT_FORMAT_ITEMS,
  exportNotebookAsFormat,
  type NotebookExportFormat,
} from "@/lib/notebookFormatExport";
import type { KnowledgeTreeInlineCreateKind } from "@/lib/knowledgeTreeInlineCreate";
import { descendantNotebookResources } from "@/lib/knowledgeTreeDescendants";
import { knowledgeTreeApi, type KnowledgeTreeNode } from "@/lib/knowledgeTreeApi";
import {
  convertNoteContent,
  getNoteFormatConversionTarget,
  requestActiveNoteFormatConversion,
} from "@/lib/noteFormatConversion";
import { noteTemplatesApi } from "@/lib/noteTemplatesApi";
import { revealCreatedKnowledgeTreeNote } from "@/lib/knowledgeTreeCreateVisibility";
import { toast } from "@/lib/toast";
import { useApp, useAppActions } from "@/store/AppContext";
import type { Notebook } from "@/types";

type LoadedNote = Awaited<ReturnType<typeof api.getNote>>;
type NoteStatusPatch = Partial<Pick<LoadedNote, "isFavorite" | "isLocked">>;

export interface KnowledgeTreeNodeMenuProps {
  menu: ContextMenuState;
  menuRef: RefObject<HTMLDivElement | null>;
  node: KnowledgeTreeNode | null;
  nodes: KnowledgeTreeNode[];
  onClose: () => void;
  onOpen: (node: KnowledgeTreeNode) => void | Promise<void>;
  onSplit: (node: KnowledgeTreeNode, direction: "right" | "down") => void;
  onCreate: (node: KnowledgeTreeNode, kind: KnowledgeTreeInlineCreateKind) => void;
  onRename: (node: KnowledgeTreeNode) => void | Promise<void>;
  onMove: (node: KnowledgeTreeNode) => void;
  onPermissions: (node: KnowledgeTreeNode) => void;
  onPassword: (node: KnowledgeTreeNode) => void;
  isNodeUnlocked: (node: KnowledgeTreeNode) => boolean;
  onUnlockNode: (node: KnowledgeTreeNode) => void;
  onDelete: (node: KnowledgeTreeNode) => void | Promise<void>;
  onReload: () => void | Promise<void>;
  onNotePatched: (nodeId: string, patch: NoteStatusPatch) => void;
}

function separator(id: string): ContextMenuItem {
  return { id, label: "", separator: true };
}

function exportChildren(t: TFunction): ContextMenuItem[] {
  return [
    { id: "export_note_md", label: "Markdown", icon: <Download size={14} /> },
    { id: "export_note_md_zip", label: t("treeMenuUi.markdownZip"), icon: <Download size={14} /> },
    { id: "export_note_pdf", label: "PDF", icon: <Printer size={14} /> },
    { id: "export_note_png", label: "PNG", icon: <ImageIcon size={14} /> },
    { id: "export_note_jpg", label: "JPG", icon: <ImageIcon size={14} /> },
    { id: "export_note_word", label: "Word", icon: <FileType2 size={14} /> },
  ];
}

function createChildren(t: TFunction): ContextMenuItem[] {
  return [
    { id: "new_note", label: t("treeMenuUi.newDocument"), icon: <FilePlus size={14} /> },
    { id: "new_markdown", label: t("treeMenuUi.newMarkdownDocument"), icon: <FileCode size={14} /> },
    { id: "new_folder", label: t("treeMenuUi.newFolder"), icon: <FolderPlus size={14} /> },
  ];
}

function importChildren(t: TFunction): ContextMenuItem[] {
  return [
    { id: "import_markdown", label: "Markdown", icon: <FileCode size={14} /> },
    { id: "import_markdown_zip", label: t("treeMenuUi.markdownZip"), icon: <FileArchive size={14} /> },
    { id: "import_word", label: t("treeMenuUi.importWord"), icon: <FileType2 size={14} /> },
    { id: "import_url", label: t("treeMenuUi.importWechatArticle"), icon: <Link2 size={14} /> },
  ];
}

/** Shared by right-click, mobile long-press and the row's More button. */
export function buildKnowledgeTreeNodeMenuItems(
  node: KnowledgeTreeNode,
  note: LoadedNote | null,
  searchExclusionStatus: SearchNotebookExclusionStatus | null = null,
  t: TFunction = i18n.t,
): ContextMenuItem[] {
  const capabilities = node.access.capabilities;
  const isDocument = node.resourceType === "note";
  const isNotebook = node.resourceType === "notebook";
  const isOwned = !node.sharedRootId;

  if (isDocument) {
    const flags: ContextMenuItem[] = [];
    const management: ContextMenuItem[] = [];
    const more: ContextMenuItem[] = [];

    if (isOwned && capabilities.canEdit) {
      flags.push(
        {
          id: "toggle_favorite",
          label: note?.isFavorite === 1 ? t("treeMenuUi.unfavorite") : t("treeMenuUi.favorite"),
          icon: note?.isFavorite === 1 ? <StarOff size={14} /> : <Star size={14} />,
          disabled: !note,
        },
      );
      more.push(
        {
          id: "toggle_lock",
          label: note?.isLocked === 1 ? t("treeMenuUi.unlock") : t("treeMenuUi.lock"),
          icon: note?.isLocked === 1 ? <Unlock size={14} /> : <Lock size={14} />,
          disabled: !note,
        },
        {
          id: "convert_format",
          label: note?.contentFormat === "markdown"
            ? t("treeMenuUi.convertToRichText")
            : t("treeMenuUi.convertToMarkdown"),
          icon: <ArrowLeftRight size={14} />,
          disabled: !note || note.isLocked === 1,
        },
      );
    }

    if (capabilities.canEdit) {
      management.push({ id: "rename", label: t("treeMenuUi.rename"), icon: <Pencil size={14} /> });
    }
    if (capabilities.canMove && isOwned) {
      management.push({ id: "move", label: t("treeMenuUi.move"), icon: <FolderInput size={14} /> });
    }
    // 导出与复制/移动/分享同为一级动作（不再埋在“更多”里）。
    if (capabilities.canDownload) {
      management.push({
        id: "export_note",
        label: t("treeMenuUi.export"),
        icon: <Download size={14} />,
        children: exportChildren(t),
      });
    }
    if (isOwned || capabilities.canReshare) {
      management.push({ id: "share_note", label: t("treeMenuUi.share"), icon: <Share2 size={14} /> });
    }

    if (capabilities.canEdit) {
      more.push({
        id: "save_as_template",
        label: t("treeMenuUi.saveAsTemplate"),
        icon: <LayoutTemplate size={14} />,
        disabled: !note
          || note.isLocked === 1
          || (note.contentFormat !== "markdown" && note.contentFormat !== "tiptap-json"),
      });
    }
    if (capabilities.canManageMembers) {
      more.push({ id: "permissions", label: t("treeMenuUi.permissions"), icon: <ShieldCheck size={14} /> });
    }

    return buildNoteContextMenuLayout({
      open: { id: "open", label: t("treeMenuUi.open"), icon: <FileText size={14} /> },
      split: [
        {
          id: "split_right",
          label: t("treeMenuUi.splitRight"),
          icon: <SplitSquareHorizontal size={14} />,
        },
        {
          id: "split_down",
          label: t("treeMenuUi.splitDown"),
          icon: <SplitSquareVertical size={14} />,
        },
      ],
      duplicate: {
        id: "duplicate",
        label: t("treeMenuUi.duplicate"),
        icon: <Copy size={14} />,
        // 已经是连接（副本路径）的节点不能再复制：同一目录下再挂一条同样的路径没有意义。
        disabled: !capabilities.canCreate || !note || note.isLocked === 1 || note.isTrashed === 1
          || !!node.isReference,
      },
      create: capabilities.canCreate ? createChildren(t) : undefined,
      flags,
      management,
      more,
      trash: capabilities.canDelete ? {
        id: "delete",
        label: node.isReference ? t("treeMenuUi.deleteReference") : t("treeMenuUi.moveToTrash"),
        icon: <Trash2 size={14} />,
        danger: true,
        disabled: !note || note.isLocked === 1,
      } : undefined,
    }, t);
  }

  const items: ContextMenuItem[] = [];

  if (capabilities.canCreate) {
    items.push(
      { id: "create", label: t("treeMenuUi.create"), icon: <Plus size={14} />, children: createChildren(t) },
      { id: "import", label: t("treeMenuUi.import"), icon: <Upload size={14} />, children: importChildren(t) },
    );
  }

  const management: ContextMenuItem[] = [];
  // 知识库（根层 notebook）收藏：与文档收藏同一菜单语义，落 notebooks.isFavorite
  if (isNotebook && node.parentId === null && capabilities.canEdit) {
    management.push({
      id: "toggle_favorite",
      label: node.isFavorite === 1 ? t("treeMenuUi.unfavorite") : t("treeMenuUi.favorite"),
      icon: node.isFavorite === 1 ? <StarOff size={14} /> : <Star size={14} />,
    });
  }
  if (isNotebook && capabilities.canEdit) {
    management.push({ id: "change_icon", label: t("treeMenuUi.changeIcon"), icon: <MoreHorizontal size={14} /> });
  }
  if (isNotebook && capabilities.canManageMembers) {
    management.push({
      id: "folder_password",
      label: node.isPasswordProtected === 1 ? t("treeMenuUi.changePassword") : t("treeMenuUi.setPassword"),
      icon: <LockKeyhole size={14} />,
    });
  }
  if (capabilities.canEdit) {
    management.push({ id: "rename", label: t("treeMenuUi.rename"), icon: <Pencil size={14} /> });
  }
  // 文件夹/知识库也能复制：整棵子树（含子目录与文档）深拷贝到同级。
  if (isNotebook && !node.sharedRootId && capabilities.canCreate) {
    management.push({ id: "duplicate_folder", label: t("treeMenuUi.duplicate"), icon: <Copy size={14} /> });
  }
  if (capabilities.canMove && !node.sharedRootId) {
    management.push({ id: "move", label: t("treeMenuUi.move"), icon: <FolderInput size={14} /> });
  }
  if (isNotebook && (capabilities.canReshare || capabilities.canManageMembers)) {
    management.push({ id: "share", label: t("treeMenuUi.shareAndPublish"), icon: <Link2 size={14} /> });
  }
  if (capabilities.canManageMembers) {
    management.push({ id: "permissions", label: t("treeMenuUi.permissions"), icon: <ShieldCheck size={14} /> });
  }
  // 搜索范围是"每个用户自己的偏好"，不是内容变更：任何能看到该笔记本的用户
  // （包括只读共享成员）都可以把它从自己的全局搜索里排除。
  if (isNotebook) {
    if (!searchExclusionStatus) {
      management.push({
        id: "search_scope_loading",
        label: t("treeMenuUi.searchScopeLoading"),
        icon: <Search size={14} />,
        disabled: true,
      });
    } else if (searchExclusionStatus.kind === "direct") {
      management.push({
        id: "search_include",
        label: t("treeMenuUi.searchInclude"),
        icon: <Search size={14} />,
      });
    } else if (searchExclusionStatus.kind === "inherited") {
      management.push({
        id: "search_scope_inherited",
        label: t("treeMenuUi.searchScopeInherited"),
        icon: <SearchX size={14} />,
        disabled: true,
      });
    } else {
      management.push({
        id: "search_exclude",
        label: t("treeMenuUi.searchExclude"),
        icon: <SearchX size={14} />,
      });
    }
  }

  if (management.length) {
    if (items.length) items.push(separator("sep-manage"));
    items.push(...management);
  }

  if (capabilities.canDownload) {
    if (items.length) items.push(separator("sep-export"));
    if (isNotebook) {
      items.push({
        id: "export_folder",
        label: t("treeMenuUi.export"),
        icon: <Download size={14} />,
        children: NOTEBOOK_EXPORT_FORMAT_ITEMS.map((item) => ({
          id: `export_folder_${item.id}`,
          label: item.label,
        })),
      });
    }
  }

  if (capabilities.canDelete) {
    if (items.length) items.push(separator("sep-delete"));
    items.push({
      id: "delete",
      label: t("treeMenuUi.moveToTrash"),
      icon: <Trash2 size={14} />,
      danger: true,
    });
  }

  return items;
}

export default function KnowledgeTreeNodeMenu({
  menu,
  menuRef,
  node,
  nodes,
  onClose,
  onOpen,
  onSplit,
  onCreate,
  onRename,
  onMove,
  onPermissions,
  onPassword,
  isNodeUnlocked,
  onUnlockNode,
  onDelete,
  onReload,
  onNotePatched,
}: KnowledgeTreeNodeMenuProps) {
  const { state } = useApp();
  const actions = useAppActions();
  const { t } = useTranslation();
  const [note, setNote] = useState<LoadedNote | null>(null);
  const [shareNotebook, setShareNotebook] = useState<Notebook | null>(null);
  const [shareNote, setShareNote] = useState<{ id: string; title: string } | null>(null);
  const [iconPicker, setIconPicker] = useState<{ notebook: Notebook; top: number; left: number } | null>(null);

  useEffect(() => {
    if (!menu.isOpen || node?.resourceType !== "note") {
      setNote(null);
      return;
    }
    let cancelled = false;
    api.getNote(node.resourceId)
      .then((value) => { if (!cancelled) setNote(value); })
      .catch(() => { if (!cancelled) setNote(null); });
    return () => { cancelled = true; };
  }, [menu.isOpen, node?.id, node?.resourceId, node?.resourceType]);

  // 全局搜索排除状态：按当前节点加载，菜单打开时读取一次即可。
  const [searchExclusionStatus, setSearchExclusionStatus] = useState<SearchNotebookExclusionStatus | null>(null);
  useEffect(() => {
    if (!menu.isOpen || node?.resourceType !== "notebook") {
      setSearchExclusionStatus(null);
      return;
    }
    let cancelled = false;
    setSearchExclusionStatus(null);
    listSearchNotebookExclusions()
      .then((response) => {
        if (cancelled) return;
        setSearchExclusionStatus(resolveSearchNotebookExclusionStatus(
          node.resourceId,
          response.direct,
          state.notebooks,
        ));
      })
      .catch((error) => {
        if (cancelled) return;
        console.warn("[KnowledgeTreeNodeMenu] failed to load search exclusion status", error);
      });
    return () => { cancelled = true; };
  }, [menu.isOpen, node?.id, node?.resourceId, node?.resourceType, state.notebooks]);

  const items = useMemo(
    () => node ? buildKnowledgeTreeNodeMenuItems(node, note, searchExclusionStatus, t) : [],
    [node, note, searchExclusionStatus, t],
  );

  const openLoadedNote = (value: LoadedNote) => {
    actions.setActiveNote(value);
    actions.setSelectedNotebook(value.notebookId);
    actions.setSelectedTag(null);
    actions.setViewMode("notebook");
    actions.openNoteTab({
      id: value.id,
      title: value.title,
      notebookId: value.notebookId,
      workspaceId: value.workspaceId,
      contentFormat: value.contentFormat,
      isLocked: value.isLocked,
      isTrashed: value.isTrashed,
      updatedAt: value.updatedAt,
    });
    actions.setMobileView("editor");
    actions.setMobileSidebar(false);
  };

  const importWord = async () => {
    if (!node) return;
    const imported = await importWordIntoKnowledgeTree({
      parent: node,
      nodes,
      fallbackNotebookId: state.activeNote?.notebookId || state.selectedNotebookId,
    });
    if (!imported) return;
    revealCreatedKnowledgeTreeNote(node.id);
    openLoadedNote(imported);
    await onReload();
    actions.refreshNotes();
    actions.refreshNotebooks();
  };

  const importMarkdown = async () => {
    if (!node) return;
    const imported = await importMarkdownIntoKnowledgeTree({
      parent: node,
      nodes,
      fallbackNotebookId: state.activeNote?.notebookId || state.selectedNotebookId,
    });
    if (!imported) return;
    revealCreatedKnowledgeTreeNote(node.id);
    openLoadedNote(imported);
    await onReload();
    actions.refreshNotes();
    actions.refreshNotebooks();
  };

  const importMarkdownZip = async () => {
    if (!node) return;
    const imported = await importMarkdownZipIntoKnowledgeTree({
      parent: node,
      nodes,
      fallbackNotebookId: state.activeNote?.notebookId || state.selectedNotebookId,
    });
    if (!imported) return;
    revealCreatedKnowledgeTreeNote(node.id);
    openLoadedNote(imported);
    await onReload();
    actions.refreshNotes();
    actions.refreshNotebooks();
  };

  const importUrl = async () => {
    if (!node) return;
    const imported = await importWeChatArticleIntoKnowledgeTree({
      parent: node,
      nodes,
      fallbackNotebookId: state.activeNote?.notebookId || state.selectedNotebookId,
    });
    if (!imported) return;
    revealCreatedKnowledgeTreeNote(node.id);
    openLoadedNote(imported);
    await onReload();
    actions.refreshNotes();
    actions.refreshNotebooks();
  };

  const getNotebook = async (): Promise<Notebook> => {
    if (!node || node.resourceType !== "notebook") throw new Error("该节点不是目录");
    const cached = state.notebooks.find((candidate) => candidate.id === node.resourceId);
    if (cached) return cached;
    const rows = await api.getNotebooks();
    const found = rows.find((candidate) => candidate.id === node.resourceId);
    if (!found) throw new Error("目录资源不存在");
    return found;
  };

  const patchNote = async (patch: NoteStatusPatch) => {
    if (!node || node.resourceType !== "note") return;
    const current = note || await api.getNote(node.resourceId);
    await api.updateNote(current.id, patch as any);
    onNotePatched(node.id, patch);
    const next = { ...current, ...patch } as LoadedNote;
    setNote(next);
    actions.updateNoteInList({ id: current.id, ...patch } as any);
    if (patch.isLocked !== undefined) actions.updateNoteTab({ id: current.id, isLocked: patch.isLocked });
    if (state.activeNote?.id === current.id) actions.setActiveNote({ ...state.activeNote, ...patch } as any);
    actions.refreshNotes();
  };

  const duplicateCurrentNote = async () => {
    if (!node || node.resourceType !== "note") return;
    // 复制 = 连接：正文不复制，只多一条指向同一份内容的路径。
    const reference = await knowledgeTreeApi.createReference(node.resourceId, node.parentId || undefined);
    revealCreatedKnowledgeTreeNote(reference.parentId);
    actions.setSelectedKnowledgeTreeParent(reference.parentId);
    await onReload();
    actions.refreshNotes();
    toast.success(t("treeMenuUi.duplicateSuccess"));
  };

  const duplicateFolder = async () => {
    if (!node || node.resourceType !== "notebook") return;
    const toastId = toast.info(t("treeMenuUi.duplicating", { title: node.title }), 0);
    try {
      const result = await knowledgeTreeApi.duplicateFolder(node.id);
      toast.dismiss(toastId);
      const skipped = result.skippedNoteCount + result.skippedFileCount;
      toast.success(skipped > 0
        ? t("treeMenuUi.duplicatedWithSkipped", { title: result.title, count: skipped })
        : t("treeMenuUi.duplicated", { title: result.title }));
      revealCreatedKnowledgeTreeNote(node.parentId);
      await onReload();
      actions.refreshNotes();
      actions.refreshNotebooks();
      window.dispatchEvent(new CustomEvent("baseforge:knowledge-tree-changed", {
        detail: { reason: "notebook-duplicated", nodeId: result.nodeId },
      }));
    } catch (error) {
      toast.dismiss(toastId);
      throw error;
    }
  };

  const convertFormat = async () => {
    if (!node || node.resourceType !== "note") return;
    const current = note || await api.getNote(node.resourceId);
    const targetFormat = getNoteFormatConversionTarget(current.contentFormat);
    const targetLabel = targetFormat === "markdown" ? "Markdown" : t("treeMenuUi.richText");
    const accepted = await confirm({
      title: t("treeMenuUi.convertConfirmTitle", { target: targetLabel }),
      description: t("treeMenuUi.convertConfirmDescription"),
      confirmText: t("treeMenuUi.convertConfirmOk"),
    });
    if (!accepted) return;

    if (state.activeNote?.id === current.id) {
      requestActiveNoteFormatConversion({ noteId: current.id, targetFormat });
      return;
    }

    const converted = convertNoteContent(current.content, current.contentText, targetFormat);
    const updated = await api.updateNoteConfirmed(current.id, {
      ...converted,
      version: current.version,
      ...(targetFormat === "markdown" ? { syncToYjs: true } : {}),
    } as any);
    if (targetFormat === "tiptap-json") {
      try { await api.releaseYjsRoom(current.id); } catch { /* 下次打开时会重新建立房间 */ }
    }
    setNote(updated);
    actions.updateNoteInList({
      id: updated.id,
      contentText: updated.contentText,
      contentFormat: updated.contentFormat,
      updatedAt: updated.updatedAt,
      version: updated.version,
    });
    actions.updateNoteTab({
      id: updated.id,
      contentFormat: updated.contentFormat,
      updatedAt: updated.updatedAt,
    });
    await onReload();
    actions.refreshNotes();
    window.dispatchEvent(new CustomEvent("baseforge:knowledge-tree-changed", {
      detail: { reason: "note-format-converted", noteId: current.id },
    }));
    toast.success(t("treeMenuUi.convertSuccess", { target: targetLabel }));
  };

  const saveAsTemplate = async () => {
    if (!node || node.resourceType !== "note") return;
    const current = note || await api.getNote(node.resourceId);
    const name = await prompt({
      title: t("treeMenuUi.saveAsTemplate"),
      description: t("treeMenuUi.saveAsTemplateDescription"),
      defaultValue: current.title || node.title,
      confirmText: t("treeMenuUi.save"),
      validate: (value) => {
        const length = value.trim().length;
        if (length === 0) return t("treeMenuUi.templateNameEmpty");
        return length > 200 ? t("treeMenuUi.templateNameTooLong") : null;
      },
    });
    if (name == null) return;
    await noteTemplatesApi.createFromNote(current.id, name.trim());
    toast.success(t("treeMenuUi.templateSaved"));
  };

  const exportFolder = async (format: NotebookExportFormat) => {
    if (!node || node.resourceType !== "notebook") return;
    const { ids, names } = descendantNotebookResources(node, nodes);
    let toastId = toast.info(t("treeMenuUi.exporting", { title: node.title }), 0);
    const onProgress = (progress: ExportProgress) => {
      // 逐篇渲染/打包时把粘性提示换成当前进度，避免长目录导出“毫无反应”。
      if (progress.phase !== "converting" && progress.phase !== "packing") return;
      toast.dismiss(toastId);
      toastId = toast.info(progress.message, 0);
    };
    try {
      const ok = await exportNotebookAsFormat({
        notebookId: node.resourceId,
        notebookName: node.title,
        descendantNotebookIds: ids,
        descendantNotebookNames: names,
      }, format, onProgress);
      toast.dismiss(toastId);
      if (ok) {
        toast.success(t("treeMenuUi.exportDone"));
      } else {
        toast.error(t("treeMenuUi.exportFailed"));
      }
    } catch (error) {
      toast.dismiss(toastId);
      throw error;
    }
  };

  const exportNote = async (actionId: string) => {
    if (!node || node.resourceType !== "note") return;
    const noteId = node.resourceId;
    const toastId = toast.info(t("treeMenuUi.exporting", { title: node.title }), 0);
    try {
      if (actionId === "export_note_md" || actionId === "export_note_md_zip") {
        const ok = await exportSingleNote(noteId, {
          forceZip: actionId === "export_note_md_zip",
        });
        if (!ok) throw new Error("导出失败");
      } else if (actionId === "export_note_pdf") {
        const result = await exportSingleNoteAsPDF(noteId);
        if (!result.ok && result.mode !== "canceled") throw new Error((result as { error?: string }).error || "导出失败");
      } else if (actionId === "export_note_png" || actionId === "export_note_jpg") {
        const fresh = await api.getNote(noteId);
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
        const fresh = await api.getNote(noteId);
        const { exportNoteAsDocx, downloadDocxBlob } = await import("@/lib/wordNoteService");
        const blob = await exportNoteAsDocx(
          fresh.content || "",
          fresh.title || t("treeMenuUi.untitledNote"),
        );
        await downloadDocxBlob(blob, fresh.title || t("treeMenuUi.untitledNote"));
      } else if (actionId === "export_note_bfnote") {
        // EDITOR-UNIFICATION: 专有无损格式（Tiptap JSON 原文，不经 MD 往返）。
        const fresh = await api.getNote(noteId);
        const { exportBfnote } = await import("@/lib/bfnoteFormat");
        const ok = await exportBfnote(fresh, fresh.title || t("treeMenuUi.untitledNote"));
        if (!ok) throw new Error("导出失败");
      }
      toast.dismiss(toastId);
      toast.success(t("treeMenuUi.exportDone"));
    } catch (error) {
      toast.dismiss(toastId);
      throw error;
    }
  };

  const handleAction = async (actionId: string) => {
    if (actionId === "__context_menu_internal_close") {
      onClose();
      return;
    }
    if (!node) return;
    onClose();
    const protectedContentActions = new Set([
      "new_note",
      "new_markdown",
      "new_folder",
      "duplicate_folder",
      "import_markdown",
      "import_markdown_zip",
      "import_word",
      "import_url",
      "export_folder",
      "delete",
    ]);
    if (
      node.nodeType === "folder"
      && !isNodeUnlocked(node)
      && (protectedContentActions.has(actionId) || actionId.startsWith("export_folder_"))
    ) {
      onUnlockNode(node);
      return;
    }
    try {
      switch (actionId) {
        case "open": await onOpen(node); break;
        case "split_right": onSplit(node, "right"); break;
        case "split_down": onSplit(node, "down"); break;
        case "duplicate": await duplicateCurrentNote(); break;
        case "duplicate_folder": await duplicateFolder(); break;
        case "new_note": onCreate(node, "note"); break;
        case "new_markdown": onCreate(node, "markdown"); break;
        case "new_folder": onCreate(node, "folder"); break;
        case "import_markdown": await importMarkdown(); break;
        case "import_markdown_zip": await importMarkdownZip(); break;
        case "import_word": await importWord(); break;
        case "import_url": await importUrl(); break;
        case "toggle_favorite":
          if (node.resourceType === "notebook") {
            await knowledgeTreeApi.update(node.id, { isFavorite: node.isFavorite === 1 ? 0 : 1 });
            window.dispatchEvent(new CustomEvent("baseforge:knowledge-tree-changed"));
            toast.success(node.isFavorite === 1 ? t("treeMenuUi.unfavorited") : t("treeMenuUi.favorited"));
            break;
          }
          await patchNote({ isFavorite: note?.isFavorite === 1 ? 0 : 1 });
          break;
        case "toggle_lock": await patchNote({ isLocked: note?.isLocked === 1 ? 0 : 1 }); break;
        case "convert_format": await convertFormat(); break;
        case "save_as_template": await saveAsTemplate(); break;
        case "rename": await onRename(node); break;
        case "move": onMove(node); break;
        case "permissions": onPermissions(node); break;
        case "folder_password": onPassword(node); break;
        case "delete": await onDelete(node); break;
        case "share": setShareNotebook(await getNotebook()); break;
        case "share_note": setShareNote({ id: node.resourceId, title: node.title }); break;
        case "search_exclude":
          if (node.resourceType === "notebook") {
            await excludeNotebookFromSearch(node.resourceId);
            setSearchExclusionStatus({ kind: "direct", sourceNotebookId: node.resourceId });
            toast.success(t("treeMenuUi.searchExcludedToast", { title: node.title }));
          }
          break;
        case "search_include":
          if (node.resourceType === "notebook") {
            await includeNotebookInSearch(node.resourceId);
            const response = await listSearchNotebookExclusions();
            setSearchExclusionStatus(resolveSearchNotebookExclusionStatus(
              node.resourceId,
              response.direct,
              state.notebooks,
            ));
            toast.success(t("treeMenuUi.searchIncludedToast", { title: node.title }));
          }
          break;
        case "change_icon": {
          const notebook = await getNotebook();
          setIconPicker({ notebook, top: menu.y, left: menu.x });
          break;
        }
        default:
          if (actionId.startsWith("export_note_")) {
            await exportNote(actionId);
          } else if (actionId.startsWith("export_folder_")) {
            await exportFolder(actionId.slice("export_folder_".length) as NotebookExportFormat);
          }
          break;
      }
    } catch (error: any) {
      console.error("Knowledge tree context menu action failed:", error);
      toast.error(error?.message || t("treeMenuUi.actionFailed"));
      actions.refreshNotes();
      actions.refreshNotebooks();
    }
  };

  return (
    <>
      <ContextMenu
        isOpen={menu.isOpen && !!node}
        x={menu.x}
        y={menu.y}
        items={items}
        menuRef={menuRef}
        onAction={(actionId) => { void handleAction(actionId); }}
        header={node?.title}
      />
      {shareNotebook && <NotebookShareDialog notebook={shareNotebook} onClose={() => setShareNotebook(null)} />}
      {shareNote && (
        <ShareModal
          noteId={shareNote.id}
          noteTitle={shareNote.title}
          onClose={() => setShareNote(null)}
        />
      )}
      {iconPicker && (
        <>
          <div className="fixed inset-0 z-[55]" onClick={() => setIconPicker(null)} />
          <div
            className="fixed z-[60] flex gap-1 rounded-xl border border-app-border bg-app-elevated p-1.5 shadow-xl"
            // 菜单可能贴屏幕右/下边缘：把色板夹在视口内，避免小窗口下跑出屏幕
            style={{
              top: Math.max(8, Math.min(iconPicker.top, window.innerHeight - 48)),
              left: Math.max(8, Math.min(iconPicker.left, window.innerWidth - 180)),
            }}
          >
            {NOTEBOOK_COVERS.map((cover) => {
              const active = notebookCoverKey(iconPicker.notebook.icon) === cover.key;
              return (
                <button
                  key={cover.key}
                  type="button"
                  title={cover.label}
                  onClick={() => {
                    const key: NotebookCoverKey = cover.key;
                    const value = notebookCoverValue(key);
                    void (async () => {
                      try {
                        await api.updateNotebook(iconPicker.notebook.id, { icon: value });
                        actions.updateNotebook({ id: iconPicker.notebook.id, icon: value });
                        setIconPicker(null);
                        await onReload();
                        toast.success(t("treeMenuUi.coverUpdated"));
                      } catch (error: any) {
                        toast.error(error?.message || t("treeMenuUi.coverUpdateFailed"));
                      }
                    })();
                  }}
                  className={`flex h-7 w-7 items-center justify-center rounded-md hover:bg-app-hover ${active ? "bg-app-hover ring-1 ring-accent-primary" : ""}`}
                >
                  {notebookCoverIcon(notebookCoverValue(cover.key), 18)}
                </button>
              );
            })}
          </div>
        </>
      )}
    </>
  );
}
