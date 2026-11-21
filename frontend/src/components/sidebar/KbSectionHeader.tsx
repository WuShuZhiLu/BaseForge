import { ChevronDown, Download, Ellipsis, Plus, X } from "lucide-react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";
import { knowledgeTreeIconFor } from "@/lib/knowledgeTreeIcons";
import type { KnowledgeTreeNode } from "@/lib/knowledgeTreeApi";

/**
 * 知识库面板的区段头（DESIGN-AUDIT 2.1 S5d-4）。
 *
 * 两套形态，二选一：
 *   - 全空间：「知识库 ⌄ ＋ ⬇ ⋯ N」——折叠、新建、导入、更多菜单、文档计数；
 *   - 库内聚焦：「封面图标 库名 ＋ ⬇ N ×」——点库名回 Overview、× 退出库内树空间。
 *
 * 「＋」/「⬇」的目标不是常量，得算：选中文件夹/知识库 = 它自己，选中文档 = 其父级，
 * 什么都没选 = 根级（根级两类菜单都会先让用户选目标知识库）。这段判定跟着头部一起搬，
 * 否则主文件里会留一个只被头部调用的计算函数。
 */

export interface KbSectionHeaderProps {
  focusRoot: KnowledgeTreeNode | null;
  focusRootId: string | null;
  nodes: KnowledgeTreeNode[];
  selectedNodeIds: Set<string>;
  collapsed: boolean;
  /** 区段正被拖动排序时整行变淡。 */
  dragging: boolean;
  docCount: number;
  docCountMap: Map<string, number>;
  onDragStart: (event: React.DragEvent) => void;
  onDragEnd: () => void;
  onToggleSection: () => void;
  onCreate: (parentId: string | null, anchor: DOMRect) => void;
  onImport: (parentId: string | null, anchor: DOMRect) => void;
  onOpenMore: (x: number, y: number) => void;
  onExitFocus: () => void;
  onOpenKbOverview: (resourceId: string) => void;
}

export default function KbSectionHeader({
  focusRoot,
  focusRootId,
  nodes,
  selectedNodeIds,
  collapsed,
  dragging,
  docCount,
  docCountMap,
  onDragStart,
  onDragEnd,
  onToggleSection,
  onCreate,
  onImport,
  onOpenMore,
  onExitFocus,
  onOpenKbOverview,
}: KbSectionHeaderProps) {
  const { t } = useTranslation();

  const anchorOf = (event: React.MouseEvent) => {
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    return new DOMRect(rect.left, rect.top, rect.width, rect.height);
  };

  // 创建/导入目标：文件夹/知识库 = 其下；文档 = 其父级；多选取第一个可定位的。
  // 打开文档会顺带设置 selectedKnowledgeTreeParentId，不算数，所以只看选中集。
  const resolveTarget = (): string | null => {
    const selectedNode = [...selectedNodeIds]
      .map((id) => nodes.find((x) => x.id === id && !x.isDeleted))
      .find(Boolean);
    return focusRootId
      ?? (selectedNode
        ? selectedNode.nodeType === "folder" ? selectedNode.id : selectedNode.parentId
        : null);
  };

  if (focusRoot) {
    return (
      <div
        draggable
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        className={cn(
          "flex w-full cursor-grab select-none items-center gap-1 px-2 py-1 active:cursor-grabbing",
          dragging && "opacity-40",
        )}
      >
        <span className="shrink-0 text-[13px] leading-none">{knowledgeTreeIconFor(focusRoot, true)}</span>
        <button
          type="button"
          onClick={() => onOpenKbOverview(focusRoot.resourceId)}
          title={t("sidebarNext.openKbOverview")}
          className="min-w-0 flex-1 truncate rounded px-0.5 py-0.5 text-left text-[12px] font-semibold text-accent-primary hover:bg-app-hover"
        >
          {focusRoot.title}
        </button>
        {!collapsed && (
          <>
            <button
              type="button"
              onClick={(e) => onCreate(focusRoot.id, anchorOf(e))}
              title={t("treeMenuUi.create")}
              aria-label={t("treeMenuUi.create")}
              className="flex h-[22px] w-[22px] items-center justify-center rounded text-tx-tertiary hover:bg-app-active hover:text-tx-primary"
            >
              <Plus size={13} />
            </button>
            <button
              type="button"
              onClick={(e) => onImport(focusRoot.id, anchorOf(e))}
              title={t("treeMenuUi.import")}
              aria-label={t("treeMenuUi.import")}
              className="flex h-[22px] w-[22px] items-center justify-center rounded text-tx-tertiary hover:bg-app-active hover:text-tx-primary"
            >
              <Download size={13} />
            </button>
            <span className="rounded-full bg-app-hover px-1.5 text-[10px] tabular-nums text-tx-tertiary">{docCountMap.get(focusRoot.id) ?? 0}</span>
            <button
              type="button"
              onClick={onExitFocus}
              title={t("sidebarNext.focusExit")}
              className="flex h-[22px] w-[22px] items-center justify-center rounded text-tx-tertiary hover:bg-app-active hover:text-tx-primary"
            >
              <X size={13} />
            </button>
          </>
        )}
      </div>
    );
  }

  return (
    <div
      draggable
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      className={cn(
        "flex w-full cursor-grab select-none items-center gap-1 px-2 py-1 active:cursor-grabbing",
        dragging && "opacity-40",
      )}
    >
      <button
        type="button"
        onClick={onToggleSection}
        className="flex min-w-0 flex-1 items-center gap-1.5 rounded px-0.5 py-0.5 text-left text-[12px] font-semibold tracking-wide text-tx-tertiary hover:text-tx-primary"
        aria-expanded={!collapsed}
      >
        <ChevronDown size={12} className={cn("shrink-0 transition-transform", collapsed && "-rotate-90")} />
        <span className="shrink-0">{t("sidebarNext.knowledgeBase")}</span>
      </button>
      {!collapsed && (
        <>
          <button
            type="button"
            onClick={(e) => onCreate(resolveTarget(), anchorOf(e))}
            title={t("treeMenuUi.create")}
            aria-label={t("treeMenuUi.create")}
            className="flex h-[22px] w-[22px] items-center justify-center rounded text-tx-tertiary hover:bg-app-active hover:text-tx-primary"
          >
            <Plus size={13} />
          </button>
          <button
            type="button"
            onClick={(e) => onImport(resolveTarget(), anchorOf(e))}
            title={t("treeMenuUi.import")}
            aria-label={t("treeMenuUi.import")}
            className="flex h-[22px] w-[22px] items-center justify-center rounded text-tx-tertiary hover:bg-app-active hover:text-tx-primary"
          >
            <Download size={13} />
          </button>
          <button
            type="button"
            onClick={(e) => {
              const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
              onOpenMore(rect.left, rect.bottom + 4);
            }}
            title={t("sidebarNext.more")}
            className="flex h-[22px] w-[22px] items-center justify-center rounded text-tx-tertiary hover:bg-app-active hover:text-tx-primary"
          >
            <Ellipsis size={15} strokeWidth={2} />
          </button>
        </>
      )}
      <span className="ml-1 rounded-full bg-app-hover px-1.5 text-[10px] tabular-nums text-tx-tertiary">{docCount}</span>
    </div>
  );
}
