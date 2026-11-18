import { FileCode, FileText, Layers, Network, Paperclip, PenTool, Table, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { PanelSection } from "@/components/sidebar/SidebarPanelPrimitives";
import { TypeFilterPopover } from "@/components/sidebar/TypeFilterPopover";
import type { TrashItem } from "@/features/trash/trashTypes";
import {
  getRetentionDays,
  getTrashSetting,
  getTrashTimeFilter,
  getTrashTypeFilter,
  setRetentionDays,
  setTrashSetting,
  setTrashTimeFilter,
  setTrashTypeFilter as persistTrashTypeFilter,
  TRASH_RETENTION_OPTIONS,
  TRASH_TIME_META,
  TRASH_TYPE_META,
  trashTypeKey,
  type TrashTimeFilter,
  type TrashTypeFilterKey,
} from "@/features/trash/trashUi";
import { api, getCurrentWorkspace } from "@/lib/api";

/**
 * 回收站侧栏面板（DESIGN-AUDIT 2.1 S5b，从 `SidebarDesktop` 内联块搬出）。
 *
 * 职责 = 浏览 + 单条恢复/删除的**筛选条件**；清空、批量、列表本体只在主区完整工作区。
 *
 * 搬出来的收益不是"少几行"，而是**数据归属**：`trashItems`、三个筛选偏好原本挂在
 * 4263 行组件上，靠 `if (sidebarView !== "trash") return` 在 effect 里自我设防；
 * 现在面板只在激活时挂载，加载与监听自然跟着生命周期走，那些守卫条件全部消失。
 */
export default function TrashSidePanel() {
  const { t } = useTranslation();
  const [items, setItems] = useState<TrashItem[]>([]);
  // 与主区 TrashPage 同语义：偏好存在 localStorage，两处互相广播切换事件
  const [trashFilter, setTrashFilterState] = useState<TrashTypeFilterKey[]>(() => getTrashTypeFilter());
  const [retentionDays, setRetentionDaysState] = useState(() => getRetentionDays());
  const [timeFilter, setTimeFilterState] = useState<TrashTimeFilter>(() => getTrashTimeFilter());
  const [notifyExpiry, setNotifyExpiryState] = useState(() => getTrashSetting("notifyExpiry"));
  const [weeklySummary, setWeeklySummaryState] = useState(() => getTrashSetting("weeklySummary"));

  const setTrashTypeFilter = useCallback((keys: TrashTypeFilterKey[]) => {
    setTrashFilterState(keys);
    persistTrashTypeFilter(keys);
  }, []);

  // 进入面板即拉一次；回收站里的恢复/删除/清空由事件驱动刷新计数与类型分布
  useEffect(() => {
    const reload = () => {
      api.trash.list(getCurrentWorkspace()).then((r) => setItems(r.items)).catch(() => undefined);
    };
    reload();
    window.addEventListener("baseforge:storage-changed", reload);
    window.addEventListener("baseforge:knowledge-tree-changed", reload);
    window.addEventListener("baseforge:notes-changed", reload);
    return () => {
      window.removeEventListener("baseforge:storage-changed", reload);
      window.removeEventListener("baseforge:knowledge-tree-changed", reload);
      window.removeEventListener("baseforge:notes-changed", reload);
    };
  }, []);

  // 主区回收站页改了筛选/自动清理设置 → 侧栏跟着走
  useEffect(() => {
    const onFilter = () => {
      setTrashFilterState(getTrashTypeFilter());
      setTimeFilterState(getTrashTimeFilter());
    };
    const onSettings = () => {
      setRetentionDaysState(getRetentionDays());
      setNotifyExpiryState(getTrashSetting("notifyExpiry"));
      setWeeklySummaryState(getTrashSetting("weeklySummary"));
    };
    window.addEventListener("baseforge:trash-filter", onFilter);
    window.addEventListener("baseforge:trash-settings", onSettings);
    return () => {
      window.removeEventListener("baseforge:trash-filter", onFilter);
      window.removeEventListener("baseforge:trash-settings", onSettings);
    };
  }, []);

  return (
    <div className="sbx-view">
      <div className="flex h-12 shrink-0 items-center gap-1.5 border-b border-app-border pl-3 pr-2 text-xs">
        <span className="flex h-4 w-4 shrink-0 items-center justify-center text-tx-tertiary"><Trash2 size={13} /></span>
        <span className="min-w-0 truncate text-[12px] font-medium text-tx-primary">{t("sidebarShareUi.trashPanelTitle")}</span>
      </div>
      {/* 类型多选：与文件面板共用 TypeFilterPopover（触发行 + 两列勾选弹层） */}
      <TypeFilterPopover
        label={t("sidebarShareUi.typeSectionLabel")}
        items={(["all", ...TRASH_TYPE_META.map((meta) => meta.key)] as TrashTypeFilterKey[]).map((key) => ({
          key,
          label: key === "all" ? t("sidebarShareUi.allLabel") : (() => { const meta = TRASH_TYPE_META.find((m) => m.key === key); return meta ? t(meta.labelKey) : key; })(),
          count: key === "all" ? items.length : items.filter((item) => trashTypeKey(item.resourceType, item.contentFormat) === key).length,
          icon: <TrashTypeRowIcon typeKey={key} />,
        }))}
        selected={trashFilter}
        onChange={(keys) => setTrashTypeFilter(keys.length ? keys : ["all"])}
        multi
        totalCount={items.length}
      />
      <PanelSection label={t("sidebarShareUi.deletedTimeSectionLabel")}>
        <div className="flex flex-wrap gap-1 px-1">
          {TRASH_TIME_META.filter((meta) => meta.key !== "older" || retentionDays > 30).map((meta) => (
            <button
              key={meta.key}
              type="button"
              aria-pressed={timeFilter === meta.key}
              onClick={() => { setTimeFilterState(meta.key); setTrashTimeFilter(meta.key); }}
              className={`rounded-full border px-2 py-0.5 text-[11px] ${timeFilter === meta.key ? "border-[#b9cffc] bg-[#e8efff] text-accent-primary" : "border-app-border bg-app-bg text-tx-secondary hover:bg-app-hover"}`}
            >
              {t(meta.labelKey)}
            </button>
          ))}
        </div>
      </PanelSection>
      <PanelSection label={t("sidebarShareUi.autoCleanSectionLabel")}>
        <div className="flex h-8 items-center justify-between px-2 text-[12px] text-tx-secondary">
          <span>{t("sidebarShareUi.retentionLabel")}</span>
          <span className="flex gap-1">
            {TRASH_RETENTION_OPTIONS.map((days) => (
              <button
                key={days}
                type="button"
                aria-pressed={retentionDays === days}
                onClick={() => { setRetentionDaysState(days); setRetentionDays(days); }}
                className={`rounded-md border px-2 py-0.5 text-[11px] ${retentionDays === days ? "border-[#b9cffc] bg-[#e8efff] text-accent-primary" : "border-app-border bg-app-bg text-tx-secondary hover:bg-app-hover"}`}
              >
                {t("sidebarShareUi.retentionDays", { num: days })}
              </button>
            ))}
          </span>
        </div>
        <div className="flex h-8 items-center justify-between px-2 text-[12px] text-tx-secondary">
          <span>{t("sidebarShareUi.notifyExpiryLabel")}</span>
          <button
            type="button"
            aria-pressed={notifyExpiry}
            aria-label={t("sidebarShareUi.notifyExpiryLabel")}
            onClick={() => { const next = !notifyExpiry; setNotifyExpiryState(next); setTrashSetting("notifyExpiry", next); }}
            className={`relative h-[17px] w-[30px] rounded-full transition-colors ${notifyExpiry ? "bg-accent-primary" : "bg-app-border"}`}
          >
            <span className={`absolute top-0.5 h-3 w-3 rounded-full bg-white transition-all ${notifyExpiry ? "left-[15px]" : "left-0.5"}`} />
          </button>
        </div>
        <div className="flex h-8 items-center justify-between px-2 text-[12px] text-tx-secondary">
          <span>{t("sidebarShareUi.weeklySummaryLabel")}</span>
          <button
            type="button"
            aria-pressed={weeklySummary}
            aria-label={t("sidebarShareUi.weeklySummaryLabel")}
            onClick={() => { const next = !weeklySummary; setWeeklySummaryState(next); setTrashSetting("weeklySummary", next); }}
            className={`relative h-[17px] w-[30px] rounded-full transition-colors ${weeklySummary ? "bg-accent-primary" : "bg-app-border"}`}
          >
            <span className={`absolute top-0.5 h-3 w-3 rounded-full bg-white transition-all ${weeklySummary ? "left-[15px]" : "left-0.5"}`} />
          </button>
        </div>
      </PanelSection>
    </div>
  );
}

/** 回收站侧栏类型行的线性图标（与文件/插件行同一套 14px 线性图标语言）。 */
function TrashTypeRowIcon({ typeKey }: { typeKey: string }) {
  switch (typeKey) {
    case "all": return <Layers size={14} className="shrink-0" />;
    case "markdown": return <FileCode size={14} className="shrink-0" />;
    case "mindmap": return <Network size={14} className="shrink-0" />;
    case "board": return <PenTool size={14} className="shrink-0" />;
    case "sheet": return <Table size={14} className="shrink-0" />;
    case "attach": return <Paperclip size={14} className="shrink-0" />;
    default: return <FileText size={14} className="shrink-0" />;
  }
}
