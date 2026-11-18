import { Check, CheckCircle2, Circle, Play, Plus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { api } from "@/lib/api";
import type { PmProject, PmWorkItem, PmWorkItemStatus } from "@/types";

/**
 * 项目侧栏面板（DESIGN-AUDIT 2.1 S5b）。
 *
 * 原本是 `SidebarDesktop.tsx` 底部的独立组件，但和 4263 行的主组件同处一个文件——
 * 拆面板时一并搬出来，主文件不再为一个侧栏面板背 211 行。
 */
export default function ProjectsSidePanel() {
  const { t } = useTranslation();
  const [projects, setProjects] = useState<PmProject[]>([]);
  const [activeId, setActiveId] = useState("");
  const [items, setItems] = useState<PmWorkItem[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [collapsed, setCollapsed] = useState<Set<PmWorkItemStatus>>(() => new Set(["done"]));

  const loadCounts = useCallback(async (list: PmProject[]) => {
    const entries = await Promise.all(
      list.map((p) =>
        api
          .listPmWorkItems(p.id)
          .then((r) => [p.id, r.items.filter((i) => i.status !== "done" && i.status !== "canceled").length] as const)
          .catch(() => [p.id, 0] as const),
      ),
    );
    setCounts(Object.fromEntries(entries));
  }, []);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.listPmProjects();
      setProjects(res.projects);
      setActiveId((prev) => (prev && res.projects.some((p) => p.id === prev) ? prev : res.projects[0]?.id || ""));
      void loadCounts(res.projects);
    } catch {
      setProjects([]);
    } finally {
      setLoading(false);
    }
  }, [loadCounts]);

  useEffect(() => { void reload(); }, [reload]);

  const loadItems = useCallback(async (projectId: string) => {
    if (!projectId) { setItems([]); return; }
    try {
      const res = await api.listPmWorkItems(projectId);
      setItems(res.items);
    } catch {
      setItems([]);
    }
  }, []);

  useEffect(() => { void loadItems(activeId); }, [activeId, loadItems]);

  const quickStatus = useCallback(
    async (id: string, status: PmWorkItemStatus) => {
      await api.updatePmWorkItem(id, { status });
      await loadItems(activeId);
      void loadCounts(projects);
    },
    [activeId, loadItems, loadCounts, projects],
  );

  const activeProject = projects.find((p) => p.id === activeId) || null;
  const byStatus = (st: PmWorkItemStatus) => items.filter((i) => i.status === st);
  const isOverdue = (item: PmWorkItem) =>
    !!item.dueDate && new Date(item.dueDate) < new Date(new Date().toDateString()) && item.status !== "done" && item.status !== "canceled";

  const GROUPS: Array<{ key: PmWorkItemStatus; labelKey: string; tint: string; color: string }> = [
    { key: "todo", labelKey: "sidebarShareUi.pmGroupTodo", tint: "#FEF3C7", color: "#F59E0B" },
    { key: "doing", labelKey: "sidebarShareUi.pmGroupDoing", tint: "#DBEAFE", color: "#2563EB" },
    { key: "review", labelKey: "sidebarShareUi.pmGroupReview", tint: "#EDE9FE", color: "#8B5CF6" },
    { key: "done", labelKey: "sidebarShareUi.pmGroupDone", tint: "#D1FAE5", color: "#10B981" },
  ];
  const GROUP_ICONS: Partial<Record<PmWorkItemStatus, React.ReactNode>> = {
    todo: <Circle size={12} />,
    doing: <Play size={12} />,
    review: <CheckCircle2 size={12} />,
    done: <Check size={12} />,
  };

  const toggleGroup = (key: PmWorkItemStatus) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  return (
    <div className="sbx-view flex min-h-0 flex-col">
      <div className="sbx-view-head">
        <span>{t("sidebarShareUi.projectsPanelTitle")}</span>
        <span className="flex-1" />
        <button type="button" title={t("sidebarShareUi.refreshTitle")} className="sbx-btn" onClick={() => void reload()}>↻</button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {loading ? (
          <p className="sbx-view-empty">{t("sidebarShareUi.loadingLabel")}</p>
        ) : projects.length === 0 ? (
          <p className="sbx-view-empty">{t("sidebarShareUi.emptyNoProjects")}</p>
        ) : (
          <>
            {/* 项目选择：色块 + 名称 + 未完成计数 + 选中态 */}
            <div className="px-2 pt-2">
              {projects.map((p) => {
                const on = p.id === activeId;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setActiveId(p.id)}
                    className={`mb-0.5 flex w-full items-center gap-2 rounded-lg border px-2 py-1.5 text-left transition-colors ${
                      on ? "border-accent-primary/40 bg-accent-primary/10" : "border-transparent hover:bg-app-hover"}`}
                  >
                    <span className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ backgroundColor: p.color || "#6b7280" }} />
                    <span className={`min-w-0 flex-1 truncate text-[12px] ${on ? "font-semibold text-accent-primary" : "text-tx-primary"}`}>{p.name}</span>
                    <span
                      className={`shrink-0 rounded-full px-1.5 text-[10px] tabular-nums ${
                        on ? "bg-white text-accent-primary" : "bg-app-hover text-tx-tertiary"}`}
                    >
                      {counts[p.id] ?? 0}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* 状态分组导航：彩色图标底 + 组名 + 计数右对齐；点击折叠/展开 */}
            {activeProject
              ? GROUPS.map((group) => {
                  const list = byStatus(group.key);
                  const isCollapsed = collapsed.has(group.key);
                  return (
                    <div key={group.key} className="mb-0.5">
                      <button
                        type="button"
                        className={`flex w-full items-center gap-2 px-2.5 py-1 text-left ${isCollapsed ? "" : "text-tx-primary"}`}
                        onClick={() => toggleGroup(group.key)}
                      >
                        <span
                          className="flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-md"
                          style={{ backgroundColor: group.tint, color: group.color }}
                        >
                          {GROUP_ICONS[group.key]}
                        </span>
                        <span className="min-w-0 flex-1 truncate text-[12px]">{t(group.labelKey)}</span>
                        <span className={`shrink-0 text-[11px] tabular-nums ${isCollapsed ? "text-tx-tertiary" : "font-semibold text-accent-primary"}`}>{list.length}</span>
                      </button>
                      {!isCollapsed ? (
                        <div className="pb-1">
                          {list.length === 0 ? (
                            <p className="px-3 pb-1 pt-0.5 text-[10px] text-zinc-400">{t("sidebarShareUi.emptyGroupShort")}</p>
                          ) : (
                            list.map((item) => (
                              <div key={item.id} className="sbx-row group flex items-center gap-1.5 rounded-md py-1 pl-4 pr-1.5">
                                <span className="w-[30px] shrink-0 font-mono text-[9.5px] text-zinc-400">#{item.itemNo ?? "—"}</span>
                                <span
                                  className={`min-w-0 flex-1 truncate text-[11px] ${item.status === "done" ? "text-zinc-400 line-through" : ""}`}
                                  title={item.title}
                                >
                                  {item.title}
                                </span>
                                {isOverdue(item) ? <span className="shrink-0 text-[9.5px] text-red-500">{t("sidebarShareUi.overdueLabel")}</span> : null}
                                <span className="hidden shrink-0 items-center gap-0.5 group-hover:flex">
                                  {item.status !== "done" && item.status !== "canceled" ? (
                                    <button
                                      type="button"
                                      title={t("sidebarShareUi.markDoneTitle")}
                                      className="rounded p-0.5 text-emerald-500 hover:bg-app-hover"
                                      onClick={() => void quickStatus(item.id, "done")}
                                    >
                                      <Check size={11} />
                                    </button>
                                  ) : null}
                                </span>
                              </div>
                            ))
                          )}
                        </div>
                      ) : null}
                    </div>
                  );
                })
              : null}
          </>
        )}
      </div>

      {/* 底部动作：新建走事件通知主区表单（模块内动作，不跨模块切换） */}
      <div className="border-t border-app-border px-2 py-1.5">
        <button
          type="button"
          className="mb-0.5 flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[11.5px] font-medium text-accent-primary hover:bg-app-hover"
          onClick={() => {
            window.dispatchEvent(new CustomEvent("baseforge:pm-new-item"));
          }}
        >
          <Plus size={12} /> {t("sidebarShareUi.newWorkItem")}
        </button>
        <button
          type="button"
          className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[11.5px] text-tx-secondary hover:bg-app-hover"
          onClick={() => {
            window.dispatchEvent(new CustomEvent("baseforge:pm-new-project"));
          }}
        >
          <Plus size={12} /> {t("sidebarShareUi.newProject")}
        </button>
      </div>
    </div>
  );
}

/** 分享中心侧栏面板（核心模块 shares）：五通道统计速览 + 最近分享链接，点击进主区管理 */
