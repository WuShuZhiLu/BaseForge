import {
  ChevronsDownUp,
  ChevronsUpDown,
  Columns2,
  Copy,
  Download,
  FileArchive,
  FilePlus2,
  FileText,
  FileType2,
  FolderInput,
  Image as ImageIcon,
  Locate,
  Pencil,
  Printer,
  Share2,
  Trash2,
  Upload,
} from "lucide-react";
import React from "react";
import { useTranslation } from "react-i18next";

import { MenuItem, MenuLabel, MenuSeparator, MenuSurface } from "@/components/ui/menu";
import { NOTEBOOK_EXPORT_FORMAT_ITEMS, type NotebookExportFormat } from "@/lib/notebookFormatExport";
import type { KnowledgeTreeNode } from "@/lib/knowledgeTreeApi";
import type { NoteListItem, Notebook, Tag } from "@/types";
import type { RowMenuState } from "@/components/sidebar/sidebarPanelTypes";

/**
 * 行级 ⋮ 菜单（DESIGN-AUDIT 2.1 S5d-9）。
 *
 * 知识树/标签行右键（⋯）弹出的五种菜单合一：区段（全展开/全折叠）、文件夹、文档、
 * 标签组、标签下的文档。原本是 `SidebarDesktop` 里 134 行嵌套三层的 IIFE，
 * 与 40 多个 state 混在一起，改一项动作要在三层 IIFE 里找。
 *
 * 组件只负责「渲染哪些项、点了调谁」；所有动作回调由主文件提供，弹层定位（翻转）
 * 也留在主文件——它依赖窗口尺寸，属于容器的事。
 */

export interface KbRowMenuProps {
  rowMenu: RowMenuState;
  nodes: KnowledgeTreeNode[];
  tags: Tag[];
  tagDocs: Record<string, NoteListItem[]>;
  notebooks: Notebook[];
  menuRef: React.Ref<HTMLDivElement>;
  style: React.CSSProperties;
  onClose: () => void;
  onExpandAll: () => void;
  onCollapseAll: () => void;
  onCreateUnder: (parentId: string) => void;
  /** 目录行一级「导入」：直接展开导入格式菜单，落点就是该知识库。 */
  onImportUnder: (node: KnowledgeTreeNode, anchor: DOMRect) => void;
  onDuplicateFolder: (node: KnowledgeTreeNode) => void;
  onDuplicateNote: (node: KnowledgeTreeNode) => void;
  onMoveNode: (nodeId: string) => void;
  onExportFolder: (node: KnowledgeTreeNode, format: NotebookExportFormat) => void;
  onExportNote: (node: KnowledgeTreeNode, actionId: string) => void;
  onShareNotebook: (notebook: Notebook) => void;
  onShareNote: (note: { id: string; title: string }) => void;
  onRename: (target: { kind: "kb" | "tag"; id: string; value: string }) => void;
  onDeleteNode: (nodeId: string) => void;
  onDeleteTag: (tagId: string) => void;
  onLocateDoc: (title: string) => void;
  onSplitOpen: (noteId: string) => void;
}

export default function KbRowMenu({
  rowMenu,
  nodes,
  tags,
  tagDocs,
  notebooks,
  menuRef,
  style,
  onClose,
  onExpandAll,
  onCollapseAll,
  onCreateUnder,
  onImportUnder,
  onDuplicateFolder,
  onDuplicateNote,
  onMoveNode,
  onExportFolder,
  onExportNote,
  onShareNotebook,
  onShareNote,
  onRename,
  onDeleteNode,
  onDeleteTag,
  onLocateDoc,
  onSplitOpen,
}: KbRowMenuProps) {
  const { t } = useTranslation();
  /** 每个动作都先关菜单再执行，避免浮层挡在结果上方。 */
  const act = (fn: () => void) => () => {
    onClose();
    fn();
  };

  return (
    <MenuSurface ref={menuRef} className="fixed z-[100]" style={style}>
      {rowMenu.kind === "sec-kb" && (
        <>
          <MenuLabel>{t("sidebarNext.knowledgeBase")}</MenuLabel>
          <MenuItem icon={ChevronsUpDown} label={t("treeUi.toggleExpandAll")} onClick={act(onExpandAll)} />
          <MenuItem icon={ChevronsDownUp} label={t("sidebar.panelCollapseAll")} onClick={act(onCollapseAll)} />
        </>
      )}

      {rowMenu.kind === "kb-folder" && (() => {
        const node = nodes.find((n) => n.id === rowMenu.nodeId);
        if (!node) return null;
        const notebook = notebooks.find((nb) => nb.id === node.resourceId);
        return (
          <>
            {/* 与区块头 ＋ 同一个菜单：列出全部新建格式，不再另写一套简化版。
                清单由上层共享弹层渲染，本行只负责分发。 */}
            <MenuItem
              icon={FilePlus2}
              label={t("kbRowMenuUi.createNew")}
              ariaHasPopup
              onClick={act(() => onCreateUnder(node.id))}
            />
            {/* 导入与新建并列：从目录行直接导入到该库，不用先进新建再点导入。 */}
            <MenuItem
              icon={Upload}
              label={t("treeMenuUi.import")}
              ariaHasPopup
              onClick={act(() => onImportUnder(node, new DOMRect(rowMenu.x, rowMenu.y, 0, 0)))}
            />
            <MenuSeparator />
            {/* 与文档菜单对齐：复制 / 移动 / 导出 / 分享 都是目录的一级动作 */}
            <MenuItem icon={Copy} label={t("treeMenuUi.duplicate")} onClick={act(() => onDuplicateFolder(node))} />
            <MenuItem icon={FolderInput} label={t("kbRowMenuUi.moveTo")} onClick={act(() => onMoveNode(node.id))} />
            <MenuItem
              icon={Download}
              label={t("treeMenuUi.export")}
              children={NOTEBOOK_EXPORT_FORMAT_ITEMS.map((item) => ({
                id: `export_folder_${item.id}`,
                label: item.label,
                onClick: () => { onClose(); onExportFolder(node, item.id); },
              }))}
            />
            {notebook && (
              <MenuItem icon={Share2} label={t("treeMenuUi.shareAndPublish")} onClick={act(() => onShareNotebook(notebook))} />
            )}
            <MenuSeparator />
            <MenuItem icon={Pencil} label={t("treeMenuUi.rename")} hint="F2" onClick={act(() => onRename({ kind: "kb", id: node.id, value: node.title }))} />
            <MenuItem icon={Trash2} label={t("common.delete")} hint="Del" danger onClick={act(() => onDeleteNode(node.id))} />
          </>
        );
      })()}

      {rowMenu.kind === "kb-note" && (() => {
        const node = nodes.find((n) => n.id === rowMenu.nodeId);
        if (!node) return null;
        return (
          <>
            {/* 分屏入口：从侧栏直接打开第二篇文档（点哪栏哪栏成为主编辑栏） */}
            <MenuItem
              icon={Columns2}
              label={t("treeMenuUi.splitRight")}
              onClick={act(() => onSplitOpen(node.resourceId))}
            />
            <MenuSeparator />
            {/* 语雀式文档菜单：复制 / 移动 / 导出 / 分享 都在一级。
                文件节点（resourceType=file）不参与这三类文档动作。 */}
            {node.resourceType === "note" && !node.isReference && (
              <MenuItem icon={Copy} label={t("treeMenuUi.duplicate")} onClick={act(() => onDuplicateNote(node))} />
            )}
            <MenuItem icon={FolderInput} label={t("kbRowMenuUi.moveTo")} onClick={act(() => onMoveNode(node.id))} />
            {node.resourceType === "note" && (
              <>
                <MenuItem
                  icon={Download}
                  label={t("treeMenuUi.export")}
                  children={[
                    { id: "export_note_md", label: "Markdown", icon: FileText, onClick: () => { onClose(); onExportNote(node, "export_note_md"); } },
                    { id: "export_note_md_zip", label: t("treeMenuUi.markdownZip"), icon: FileArchive, onClick: () => { onClose(); onExportNote(node, "export_note_md_zip"); } },
                    { id: "export_note_bfnote", label: t("treeMenuUi.baseforgeLossless"), icon: FileArchive, onClick: () => { onClose(); onExportNote(node, "export_note_bfnote"); } },
                    { id: "export_note_pdf", label: "PDF", icon: Printer, onClick: () => { onClose(); onExportNote(node, "export_note_pdf"); } },
                    { id: "export_note_png", label: "PNG", icon: ImageIcon, onClick: () => { onClose(); onExportNote(node, "export_note_png"); } },
                    { id: "export_note_jpg", label: "JPG", icon: ImageIcon, onClick: () => { onClose(); onExportNote(node, "export_note_jpg"); } },
                    { id: "export_note_word", label: "Word", icon: FileType2, onClick: () => { onClose(); onExportNote(node, "export_note_word"); } },
                  ]}
                />
                <MenuItem icon={Share2} label={t("treeMenuUi.share")} onClick={act(() => onShareNote({ id: node.resourceId, title: node.title }))} />
              </>
            )}
            <MenuSeparator />
            <MenuItem icon={Pencil} label={t("treeMenuUi.rename")} hint="F2" onClick={act(() => onRename({ kind: "kb", id: node.id, value: node.title }))} />
            <MenuSeparator />
            <MenuItem
              icon={Trash2}
              label={t(node.isReference ? "treeMenuUi.deleteReference" : "common.delete")}
              hint="Del"
              danger
              onClick={act(() => onDeleteNode(node.id))}
            />
          </>
        );
      })()}

      {rowMenu.kind === "tag-group" && (() => {
        const tag = tags.find((tg) => tg.id === rowMenu.tagId);
        if (!tag) return null;
        return (
          <>
            <MenuItem icon={Pencil} label={t("treeMenuUi.rename")} onClick={act(() => onRename({ kind: "tag", id: tag.id, value: tag.name }))} />
            <MenuSeparator />
            <MenuItem icon={Trash2} label={t("sidebar.deleteTagTitle")} danger onClick={act(() => onDeleteTag(tag.id))} />
          </>
        );
      })()}

      {rowMenu.kind === "tag-doc" && (() => {
        const doc = (tagDocs[rowMenu.tagId ?? ""] ?? []).find((d) => d.id === rowMenu.docId);
        if (!doc) return null;
        return (
          <>
            <MenuItem icon={Locate} label={t("kbRowMenuUi.locateInTree")} onClick={act(() => onLocateDoc(doc.title))} />
            <MenuItem icon={Pencil} label={t("treeMenuUi.rename")} hint="F2" onClick={act(() => onRename({ kind: "kb", id: doc.id, value: doc.title }))} />
            <MenuSeparator />
            <MenuItem icon={Trash2} label={t("common.delete")} hint="Del" danger onClick={act(() => onDeleteNode(doc.id))} />
          </>
        );
      })()}
    </MenuSurface>
  );
}
