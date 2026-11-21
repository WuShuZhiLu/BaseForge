import { useTranslation } from "react-i18next";
import { knowledgeTreeApi } from "@/lib/knowledgeTreeApi";

/**
 * 知识树的多选批量操作条（DESIGN-AUDIT 2.1 S5d-3）。
 *
 * 从 `SidebarDesktop.tsx` 里搬出的浮动条：选中 > 1 行时贴在面板底部，
 * 提供「取消」与「批量删除」。
 *
 * 为什么它值得单独成文件：批量删除有一个容易写错的语义——删完必须**清空选中**
 * 并广播 `knowledge-tree-changed`，否则树里会留下指向已删节点的选中态、其它面板
 * 也不刷新。这条语义由 `SidebarDesktopKbPanelBehavior` 的批量删除用例锁着。
 */

export interface KbBatchBarProps {
  /** 选中数量（> 1 才显示；单个走行级菜单）。 */
  count: number;
  selectedIds: string[];
  onClearSelection: () => void;
}

export default function KbBatchBar({ count, selectedIds, onClearSelection }: KbBatchBarProps) {
  const { t } = useTranslation();

  return (
    <div className="sticky bottom-0 z-20 mx-2 mb-2 flex items-center gap-2 rounded-lg border border-app-border bg-app-elevated px-2 py-1.5 shadow-md">
      <span className="text-[11px] text-tx-secondary">{t("common.selectedCount", { count })}</span>
      <span className="flex-1" />
      <button
        type="button"
        onClick={() => onClearSelection()}
        className="rounded px-1.5 py-0.5 text-[11px] text-tx-tertiary hover:bg-app-hover"
      >
        {t("common.cancel")}
      </button>
      <button
        type="button"
        onClick={() => {
          const ids = [...selectedIds];
          void (async () => {
            try {
              await knowledgeTreeApi.batchRemove(ids);
              onClearSelection();
              window.dispatchEvent(new CustomEvent("baseforge:knowledge-tree-changed"));
            } catch (error) {
              console.error("[KbBatchBar] batch remove failed:", error);
            }
          })();
        }}
        className="rounded px-1.5 py-0.5 text-[11px] text-accent-danger hover:bg-app-hover"
      >
        {t("common.delete")}
      </button>
    </div>
  );
}
