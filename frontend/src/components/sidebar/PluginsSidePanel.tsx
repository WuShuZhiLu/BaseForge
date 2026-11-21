import { LayoutGrid, Puzzle, SlidersHorizontal, Store } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { PanelSection } from "@/components/sidebar/SidebarPanelPrimitives";
import { api } from "@/lib/api";
import { loadPluginCounts, peekPluginCounts, PLUGIN_COUNTS_EVENT, type PluginCounts } from "@/lib/pluginCounts";
import { cn } from "@/lib/utils";
import { BUILTIN_PLUGINS } from "@/plugins/builtin/registry";
import { useApp, useAppActions } from "@/store/AppContext";

type PluginGroupKey = "builtin" | "installed" | "catalog" | "config";

/**
 * 插件侧栏面板（DESIGN-AUDIT 2.1 S5b，从 `SidebarDesktop` 内联块搬出）。
 *
 * 方案 B：侧栏**只做入口**，不列插件——插件启用后在 Rail 徽章里直接打开，这里只负责"去哪找"。
 *
 * 搬出时顺带删掉一个死状态：`builtinDisabled`（读 `getDisabledBuiltinPlugins()`、还挂了
 * `baseforge:builtin-plugins-changed` 监听去更新），全仓**从未被读**。插件启停的可见性
 * 由 `isRailViewVisible` 在 Rail 那边判定，侧栏这里本来就不需要这份数据。
 */
export default function PluginsSidePanel() {
  const { t } = useTranslation();
  const { state } = useApp();
  const actions = useAppActions();
  const [group, setGroup] = useState<PluginGroupKey>("builtin");
  const [plugins, setPlugins] = useState<Array<{ id: string; name: string; description?: string; version: string; status: string; source?: string }>>([]);
  // 入口上的计数（市场条目数 / 可用更新数），带 5 分钟缓存的轻量请求
  const [counts, setCounts] = useState<PluginCounts | null>(() => peekPluginCounts());

  // 外部（插件工作区）请求切分组 → 侧栏跟随
  useEffect(() => {
    const onGroup = (event: Event) => {
      const next = (event as CustomEvent<{ group?: PluginGroupKey }>).detail?.group;
      if (next) setGroup(next);
    };
    window.addEventListener("baseforge:plugin-group", onGroup);
    return () => window.removeEventListener("baseforge:plugin-group", onGroup);
  }, []);

  // 进入面板取一次计数，并跟随刷新事件更新
  useEffect(() => {
    let alive = true;
    const onCounts = (event: Event) => {
      const detail = (event as CustomEvent<PluginCounts>).detail;
      if (alive && detail) setCounts(detail);
    };
    window.addEventListener(PLUGIN_COUNTS_EVENT, onCounts);
    void loadPluginCounts().then((next) => { if (alive) setCounts(next); }).catch(() => undefined);
    return () => {
      alive = false;
      window.removeEventListener(PLUGIN_COUNTS_EVENT, onCounts);
    };
  }, []);

  // 已安装条目数只用于"管理"行的角标，不需要完整列表——列表在主区插件工作区
  useEffect(() => {
    let alive = true;
    api.plugins.list()
      .then((list) => { if (alive) setPlugins(list); })
      .catch(() => undefined);
    return () => { alive = false; };
  }, []);

  const entries = [
    { group: t("pluginsUi.groupBrowse"), key: "catalog" as const, icon: Store, label: t("pluginsUi.entryMarket"), hint: counts?.catalog ? String(counts.catalog) : "" },
    { group: t("pluginsUi.groupInstalled"), key: "installed" as const, icon: LayoutGrid, label: t("pluginsUi.entryManage"), hint: String(BUILTIN_PLUGINS.length + plugins.length) },
    { group: t("pluginsUi.groupSettings"), key: "config" as const, icon: SlidersHorizontal, label: t("pluginsUi.entryConfig"), hint: "" },
  ];

  return (
    <div className="sbx-view">
      <div className="flex h-12 shrink-0 items-center gap-1.5 border-b border-app-border pl-3 pr-2 text-xs">
        <span className="flex h-4 w-4 shrink-0 items-center justify-center text-tx-tertiary"><Puzzle size={13} /></span>
        <span className="min-w-0 truncate text-[12px] font-medium text-tx-primary">{t("pluginsUi.panelTitle")}</span>
      </div>
      {/* 结构与文件/回收站同源：PanelSection（12px/600 标签 + 底边线）+ 每行独立描边条 */}
      {entries.map((entry) => {
        const Icon = entry.icon;
        const active = group === entry.key;
        return (
          <PanelSection key={entry.key} label={entry.group}>
            <div className="space-y-0.5">
              <div
                className={cn(
                  "flex h-8 w-full cursor-pointer items-center gap-2 rounded-md px-2 text-[12px] transition-colors",
                  active
                    ? "bg-[#e8efff] font-medium text-accent-primary dark:bg-accent-primary/15"
                    : "text-tx-secondary hover:bg-app-hover",
                )}
                title={entry.label}
                onClick={() => {
                  setGroup(entry.key);
                  window.dispatchEvent(new CustomEvent("baseforge:plugin-group", { detail: { group: entry.key } }));
                  if (state.viewMode !== "plugins") actions.setViewMode("plugins");
                }}
              >
                <Icon size={14} className={active ? "shrink-0 text-accent-primary" : "shrink-0 text-tx-tertiary"} />
                <span className="min-w-0 flex-1 truncate">{entry.label}</span>
                {entry.hint && (
                  <span className={cn("shrink-0 text-[10px] tabular-nums", active ? "text-accent-primary/80" : "text-tx-tertiary")}>
                    {entry.hint}
                  </span>
                )}
              </div>
            </div>
          </PanelSection>
        );
      })}
    </div>
  );
}
