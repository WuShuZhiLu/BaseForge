import { ChevronsDownUp, ChevronsUpDown, RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";

import { MenuItem, MenuLabel, MenuSeparator, MenuSurface } from "@/components/ui/menu";
import { KNOWLEDGE_TREE_SORT_OPTIONS, type KnowledgeTreeSortMode } from "@/lib/knowledgeTreeSort";

/**
 * 面板头部的 ⋮ 菜单（DESIGN-AUDIT 2.1 S5d-10）。
 *
 * 两个面板各有一个「更多」：
 *   - 知识库：排序方式（四种）+ 折叠/展开全部 + 刷新；
 *   - 标签：展开/折叠全部标签文档 + 刷新。
 *
 * 原本是主文件里两段各自带遮罩层的浮层代码。抽出来之后，「点遮罩关闭 + 每个动作执行
 * 完关闭」这套壳只写一次；主文件只留一个 openMenu 坐标 state 与各自的动作回调。
 */

export interface PanelMoreMenuProps {
  /** 菜单左上角坐标（由调用方按按钮 rect 算）。 */
  at: { x: number; y: number };
  onClose: () => void;
}

export function KbMoreMenu({
  at,
  onClose,
  sortMode,
  anyFolderExpanded,
  onSortChange,
  onToggleFolders,
  onReload,
}: PanelMoreMenuProps & {
  sortMode: KnowledgeTreeSortMode;
  anyFolderExpanded: boolean;
  onSortChange: (mode: KnowledgeTreeSortMode) => void;
  onToggleFolders: () => void;
  onReload: () => void;
}) {
  const { t } = useTranslation();
  const act = (fn: () => void) => () => {
    fn();
    onClose();
  };

  return (
    <>
      <div className="fixed inset-0 z-[95]" onPointerDown={onClose} />
      <MenuSurface className="fixed z-[100] w-[188px]" style={{ left: at.x, top: at.y }}>
        <MenuLabel>{t("treeUi.sortSection")}</MenuLabel>
        {KNOWLEDGE_TREE_SORT_OPTIONS.map((option) => (
          <MenuItem
            key={option.value}
            label={option.label}
            checked={sortMode === option.value}
            onClick={act(() => onSortChange(option.value))}
          />
        ))}
        <MenuSeparator />
        <MenuItem
          icon={anyFolderExpanded ? ChevronsDownUp : ChevronsUpDown}
          label={anyFolderExpanded ? t("sidebarNext.collapseAll") : t("sidebarNext.expandAll")}
          onClick={act(onToggleFolders)}
        />
        <MenuItem icon={RefreshCw} label={t("sidebar.panelRefresh")} onClick={act(onReload)} />
      </MenuSurface>
    </>
  );
}

export function TagsMoreMenu({
  at,
  onClose,
  anyTagExpanded,
  onToggleTagDocs,
  onReload,
}: PanelMoreMenuProps & {
  anyTagExpanded: boolean;
  onToggleTagDocs: () => void;
  onReload: () => void;
}) {
  const { t } = useTranslation();
  const act = (fn: () => void) => () => {
    fn();
    onClose();
  };

  return (
    <>
      <div className="fixed inset-0 z-[95]" onPointerDown={onClose} />
      <MenuSurface className="fixed z-[100] w-[188px]" style={{ left: at.x, top: at.y }}>
        <MenuLabel>{t("sidebarNext.tags")}</MenuLabel>
        <MenuItem
          icon={anyTagExpanded ? ChevronsDownUp : ChevronsUpDown}
          label={anyTagExpanded ? t("sidebarNext.foldAllTags") : t("sidebarNext.expandAllTags")}
          onClick={act(onToggleTagDocs)}
        />
        <MenuItem icon={RefreshCw} label={t("sidebar.panelRefresh")} onClick={act(onReload)} />
      </MenuSurface>
    </>
  );
}
