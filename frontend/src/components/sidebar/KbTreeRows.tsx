import React from "react";
import { useTranslation } from "react-i18next";
import { Check, ChevronDown, Cloud, Ellipsis, Focus, Link2, X } from "lucide-react";

import { cn } from "@/lib/utils";
import { knowledgeTreeIconFor } from "@/lib/knowledgeTreeIcons";
import type { KnowledgeTreeNode } from "@/lib/knowledgeTreeApi";
import type { FlatRow } from "@/lib/sidebarTreeModel";
import type { SortableDragState } from "@/hooks/useSortableDrag";
import type { RenamingState, RowMenuState } from "@/components/sidebar/sidebarPanelTypes";

/**
 * 知识库树的行列表（DESIGN-AUDIT 2.1 S5d）。
 *
 * 从 `SidebarDesktop.tsx` 的 kb 区段里整块搬出来的纯渲染层：加载态、空态、
 * 行列表（展开箭头 / 标题 / 行内重命名 / 聚焦按钮 / ⋯ 菜单入口）。
 *
 * 为什么单独成文件：这块是知识树唯一「每行都渲染」的热路径，改一次标题、加一个
 * 角标都要在 3000 行文件里找；搬出来后它只依赖 props，不再碰 SidebarDesktop 的
 * 40 多个 state，用 5 条真交互测试（SidebarDesktopKbPanelBehavior）就能兜住回归。
 *
 * 注意：容器上的 `treeRootRef` 与 `treeDrag.getContainerProps()` 必须一起搬——
 * 行的 ctrl/shift 范围选是靠 `treeRootRef` 里 `[data-next-row]` 的 DOM 顺序算区间，
 * 落点判定也依赖同一容器，拆开就会「范围选只选中一行」。
 */

function fileIconFor(node: KnowledgeTreeNode, isRoot = false) {
  // 与总览页共用一套 emoji 图标（见 knowledgeTreeIcons.ts），两处类型视觉一致
  return <span className="shrink-0 text-[13px] leading-none">{knowledgeTreeIconFor(node, isRoot)}</span>;
}

export interface KbTreeRowsProps {
  loading: boolean;
  rows: FlatRow[];
  searching: boolean;
  focusRoot: KnowledgeTreeNode | null;
  focusRootId: string | null;
  selectedNodeIds: Set<string>;
  renaming: RenamingState;
  flashId: string | null;
  docCountMap: Map<string, number>;
  remoteLinkedNoteIds: ReadonlySet<string>;
  treeDrag: SortableDragState<FlatRow>;
  treeRootRef: React.Ref<HTMLDivElement>;
  renameInputRef: React.Ref<HTMLInputElement>;
  onRowClick: (event: React.MouseEvent, node: KnowledgeTreeNode) => void;
  onToggleNode: (node: KnowledgeTreeNode) => void;
  onRenameChange: (value: string) => void;
  onRenameCommit: () => void;
  onRenameCancel: () => void;
  onFocusKb: (resourceId: string) => void;
  onOpenRowMenu: (state: RowMenuState) => void;
}

export default function KbTreeRows({
  loading,
  rows,
  searching,
  focusRoot,
  focusRootId,
  selectedNodeIds,
  renaming,
  flashId,
  docCountMap,
  remoteLinkedNoteIds,
  treeDrag,
  treeRootRef,
  renameInputRef,
  onRowClick,
  onToggleNode,
  onRenameChange,
  onRenameCommit,
  onRenameCancel,
  onFocusKb,
  onOpenRowMenu,
}: KbTreeRowsProps) {
  const { t } = useTranslation();

  return (
    <div className="pb-2 pl-2.5 pr-1">
      {loading ? (
        <p className="px-2 py-2 text-[11px] text-tx-tertiary">{t("sidebarShareUi.loadingLabel")}</p>
      ) : rows.length === 0 ? (
        <div className="px-2 py-2 text-[11px] text-tx-tertiary">
          <p>
            {searching
              ? t("sidebarNext.noMatch", { defaultValue: "无匹配的文件夹或笔记" })
              : focusRoot
                ? t("sidebarNext.emptyKb", { defaultValue: "这个知识库还没有内容" })
                : t("sidebarNext.empty", { defaultValue: "暂无内容" })}
          </p>
        </div>
      ) : (
        // 空白区 = 根层末尾（行上的 dragOver/drop 已 stopPropagation，不会冒泡到这里）
        <div
          ref={treeRootRef}
          {...treeDrag.getContainerProps()}
        >
          {rows.map((row) => {
            const { node, depth, hasChildren, expanded: isExpanded } = row;
            const isFolder = node.nodeType === "folder";
            const isKbRoot = node.parentId === null && node.resourceType === "notebook";
            const isSelected = selectedNodeIds.has(node.id);
            const isFlash = flashId === node.id;
            const isRenaming = renaming?.kind === "kb" && renaming.id === node.id;
            return (
              <div
                key={node.id}
                {...treeDrag.getDragProps(row)}
                onDoubleClick={() => {
                  // 双击库根 = 折叠/展开（Overview 导航只跟单击）
                  if (isKbRoot) onToggleNode(node);
                }}
                className={cn(
                  "group flex h-8 items-center gap-1 rounded-md pr-1 text-xs transition-colors",
                  // 重命名时不要蓝色选中底：会和输入框边框叠成一坨蓝色
                  isSelected && !isRenaming ? "bg-accent-primary/20 font-medium text-tx-primary" : "text-tx-primary hover:bg-app-hover",
                  // 选中标（左侧内阴影）；放在落点视觉之前，让落点阴影在悬停时覆盖它
                  isSelected && "shadow-[inset_2px_0_0_var(--color-accent-primary)]",
                  isFlash && "animate-pulse bg-accent-primary/25",
                  // 拿起半透明 / 上·下内阴影 / 拖入高亮
                  treeDrag.visualFor(node.id),
                )}
                style={{ paddingLeft: 2 + depth * 16 }}
                data-next-row={node.id}
              >
                <button
                  type="button"
                  onClick={() => hasChildren && onToggleNode(node)}
                  aria-label={isExpanded ? t("sidebarShareUi.collapseAria") : t("sidebarShareUi.expandAria")}
                  className={cn(
                    "flex h-5 w-5 shrink-0 items-center justify-center rounded text-tx-tertiary hover:text-tx-primary",
                    !hasChildren && "invisible",
                  )}
                >
                  <ChevronDown size={13} className={cn("transition-transform", !isExpanded && "-rotate-90")} />
                </button>

                {isRenaming ? (
                  <>
                    <input
                      ref={renameInputRef}
                      value={renaming.value}
                      onChange={(e) => onRenameChange(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") { e.preventDefault(); void onRenameCommit(); }
                        if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onRenameCancel(); }
                      }}
                      onBlur={() => void onRenameCommit()}
                      className="no-focus-ring h-[26px] min-w-0 flex-1 rounded-lg border border-accent-primary bg-app-bg px-2 text-[12px] text-tx-primary outline-none transition-colors"
                      autoFocus
                    />
                    {/* 确认/取消按钮 onMouseDown 阻止默认，避免 input 先失焦触发 onBlur 提交 */}
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={onRenameCommit}
                      title={t("sidebarShareUi.confirmTitle")}
                      aria-label={t("sidebarShareUi.confirmRenameAria")}
                      className="flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-md text-accent-primary transition-colors hover:bg-app-hover"
                    >
                      <Check size={13} />
                    </button>
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={onRenameCancel}
                      title={t("sidebarShareUi.cancelTitle")}
                      aria-label={t("sidebarShareUi.cancelRenameAria")}
                      className="flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-md text-tx-tertiary transition-colors hover:bg-app-hover hover:text-tx-primary"
                    >
                      <X size={13} />
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={(event) => onRowClick(event, node)}
                    className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                  >
                    {fileIconFor(node, !focusRootId && depth === 0)}
                    <span className="min-w-0 flex-1 truncate">{node.title}</span>
                    {/* 复制 = 连接：同一篇文档的额外路径带一个链标，提示正文只有一份 */}
                    {node.isReference && (
                      <span className="shrink-0 text-tx-tertiary" title={t("sidebarShareUi.referencePathTitle")}>
                        <Link2 size={10} />
                      </span>
                    )}
                    {!isFolder && remoteLinkedNoteIds.has(node.resourceId) && (
                      <span className="shrink-0 text-sky-500" title={t("sidebarShareUi.remoteFileTitle")} aria-label={t("sidebarShareUi.remoteFileAria")}>
                        <Cloud size={11} />
                      </span>
                    )}
                    {isFolder && (
                      <span className="shrink-0 text-[11px] tabular-nums text-tx-tertiary">
                        {docCountMap.get(node.id) ?? 0}
                      </span>
                    )}
                  </button>
                )}

                {!isRenaming && (
                  <>
                    {isKbRoot && (
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); onFocusKb(node.resourceId); }}
                        title={t("sidebarShareUi.focusKbTitle")}
                        className={cn(
                          "h-5 w-5 shrink-0 items-center justify-center rounded text-tx-tertiary hover:bg-app-hover hover:text-accent-primary group-hover:flex",
                          isSelected && "flex",
                        )}
                      >
                        <Focus size={11} />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenRowMenu({
                          kind: isFolder ? "kb-folder" : "kb-note",
                          nodeId: node.id,
                          x: e.clientX,
                          y: e.clientY,
                        });
                      }}
                      title={t("sidebarNext.more", { defaultValue: "更多操作" })}
                      className="hidden h-5 w-5 items-center justify-center rounded text-tx-tertiary hover:bg-app-hover hover:text-tx-primary group-hover:flex"
                    >
                      <Ellipsis size={15} strokeWidth={2} />
                    </button>
                  </>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
