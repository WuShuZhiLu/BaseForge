import { useTranslation } from "react-i18next";
import { X, XCircle } from "lucide-react";

import { cn } from "@/lib/utils";
import { docIconForFormat } from "@/lib/knowledgeTreeIcons";
import type { OpenNoteTab } from "@/store/AppContext";

/**
 * 「打开的编辑器」面板（DESIGN-AUDIT 2.1 S5d-7）。
 *
 * 从 `SidebarDesktop.tsx` 的 editors 区段搬出的页签列表。关闭按钮里有一处容易漏的语义：
 * 关掉当前激活页签时要**切到相邻页签**（右侧优先、否则左侧），没有相邻页签才清空编辑区——
 * 只调 closeNoteTab 会让编辑区停在已关闭的文档上。这段判定跟着组件走，避免拆完变成两处实现。
 */

export interface OpenEditorsPanelProps {
  tabs: OpenNoteTab[];
  activeNoteId: string | null;
  onOpenTab: (noteId: string) => void;
  onCloseTab: (tab: OpenNoteTab, closingActive: boolean) => void;
}

export default function OpenEditorsPanel({ tabs, activeNoteId, onOpenTab, onCloseTab }: OpenEditorsPanelProps) {
  const { t } = useTranslation();

  return (
    <div className="pb-2 pl-2.5 pr-1">
      {tabs.length === 0 ? (
        <p className="px-2 py-2 text-[11px] text-tx-tertiary">没有打开的编辑器</p>
      ) : (
        tabs.map((tab) => {
          const isActive = tab.id === activeNoteId;
          return (
            <div
              key={tab.id}
              className={cn(
                "group flex h-8 items-center gap-1.5 rounded-md px-1 text-xs",
                isActive ? "bg-app-active text-tx-primary" : "text-tx-primary hover:bg-app-hover",
              )}
            >
              <span className="shrink-0 text-[13px] leading-none">{docIconForFormat(tab.contentFormat)}</span>
              <button
                type="button"
                onClick={() => onOpenTab(tab.id)}
                className="min-w-0 flex-1 truncate text-left"
              >
                {tab.title}
              </button>
              <button
                type="button"
                onClick={() => onCloseTab(tab, tab.id === activeNoteId)}
                title={t("sidebarNext.close", { defaultValue: "关闭" })}
                className="hidden h-5 w-5 shrink-0 items-center justify-center rounded text-tx-tertiary hover:bg-app-hover hover:text-tx-primary group-hover:flex"
              >
                <X size={11} />
              </button>
            </div>
          );
        })
      )}
    </div>
  );
}

/** 「全部关闭」动作按钮（放在区段头的动作位）。 */
export function CloseAllTabsButton({ onCloseAll, title }: { onCloseAll: () => void; title: string }) {
  return (
    <button
      type="button"
      onClick={onCloseAll}
      title={title}
      className="flex h-[22px] w-[22px] items-center justify-center rounded text-tx-tertiary hover:bg-app-active hover:text-tx-primary"
    >
      <XCircle size={13} />
    </button>
  );
}
