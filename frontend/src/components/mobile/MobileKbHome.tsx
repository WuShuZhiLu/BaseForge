import React, { useCallback, useMemo, useState } from "react";
import { Bell, Clock3, Search, Star, Tag, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";

import KnowledgeTreePanel from "@/components/KnowledgeTreePanel";
import { toast } from "@/lib/toast";
import { api, getCurrentWorkspace } from "@/lib/api";
import { OPEN_NOTIFICATIONS_EVENT } from "@/lib/workspaceIssueNavigation";
import { moduleAppPath } from "@/lib/appRoute";
import { pushAppPathState } from "@/lib/appPathNavigation";
import { useApp, useAppActions } from "@/store/AppContext";
import WorkspaceSwitcher from "@/components/WorkspaceSwitcher";
import type { NoteListItem } from "@/types";

function formatRecentTime(value: string): string {
  const timestamp = new Date(value).getTime();
  if (!Number.isFinite(timestamp)) return "";
  const diff = Date.now() - timestamp;
  const minute = 60_000;
  if (diff < minute) return "刚刚";
  if (diff < 60 * minute) return `${Math.floor(diff / minute)} 分钟前`;
  if (diff < 24 * 60 * minute) return `${Math.floor(diff / (60 * minute))} 小时前`;
  return new Date(timestamp).toLocaleDateString();
}

/**
 * 知识库 Tab 首页（移动端）。
 *
 * 对齐原型：工作区 + 通知 → 搜索 → 收藏/标签/回收站一行入口 →
 * 可折叠知识树（复用桌面同一个 KnowledgeTreePanel，行点击是展开/折叠而非钻取）→ 最近更新。
 */
export default function MobileKbHome() {
  const { t } = useTranslation();
  const { state } = useApp();
  const actions = useAppActions();
  const [openingId, setOpeningId] = useState<string | null>(null);

  const recentNotes = useMemo(() => {
    return [...state.notes]
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
      .slice(0, 5);
  }, [state.notes]);

  const openSearch = useCallback(() => {
    actions.setSearchQuery("");
    actions.setViewMode("search");
    actions.setMobileView("list");
  }, [actions]);

  const openFavorites = useCallback(() => {
    actions.setActiveNote(null);
    actions.clearSelectedTags();
    actions.setViewMode("favorites");
    actions.setMobileView("list");
    const path = moduleAppPath("favorites", getCurrentWorkspace());
    if (path) pushAppPathState(path);
  }, [actions]);

  const openTags = useCallback(() => {
    actions.setActiveNote(null);
    actions.clearSelectedTags();
    actions.setViewMode("tag");
    actions.setMobileView("list");
  }, [actions]);

  const openTrash = useCallback(() => {
    actions.setActiveNote(null);
    actions.clearSelectedTags();
    actions.setViewMode("trash");
    actions.setMobileView("list");
    const path = moduleAppPath("trash", getCurrentWorkspace());
    if (path) pushAppPathState(path);
  }, [actions]);

  const openNote = useCallback(async (note: NoteListItem) => {
    if (openingId) return;
    setOpeningId(note.id);
    try {
      const full = await api.getNote(note.id);
      actions.setActiveNote(full);
      actions.setSelectedNotebook(full.notebookId);
      actions.setViewMode("notebook");
      actions.setMobileView("editor");
      actions.openNoteTab({
        id: full.id,
        title: full.title,
        notebookId: full.notebookId,
        workspaceId: full.workspaceId,
        contentFormat: full.contentFormat,
        isLocked: full.isLocked,
        isTrashed: full.isTrashed,
        updatedAt: full.updatedAt,
      });
    } catch (error: any) {
      toast.error(error?.message || t("mobileKb.openNoteFailed", { defaultValue: "打开文档失败" }));
    } finally {
      setOpeningId(null);
    }
  }, [actions, openingId, t]);

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-app-bg">
      <header
        className="flex shrink-0 items-center justify-between gap-2 border-b border-app-border px-3 pb-2"
        style={{ paddingTop: "calc(var(--safe-area-top) + 8px)" }}
      >
        <div className="min-w-0 flex-1">
          <WorkspaceSwitcher />
        </div>
        <button
          type="button"
          onClick={() => window.dispatchEvent(new Event(OPEN_NOTIFICATIONS_EVENT))}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-tx-secondary hover:bg-app-hover"
          aria-label={t("sidebar.notifications", { defaultValue: "通知" })}
        >
          <Bell size={19} />
        </button>
      </header>

      <div className="flex min-h-0 flex-1 flex-col">
        <div className="shrink-0 px-4 pt-3">
          <h1 className="text-xl font-semibold text-tx-primary">{t("mobileTabs.kb", { defaultValue: "知识库" })}</h1>

          <button
            type="button"
            onClick={openSearch}
            className="mt-3 flex h-10 w-full items-center gap-2 rounded-xl border border-app-border bg-app-surface px-3 text-left text-sm text-tx-tertiary"
            aria-label={t("mobileKb.searchPlaceholder", { defaultValue: "搜索文档、知识库、标签" })}
          >
            <Search size={16} className="shrink-0" />
            <span className="truncate">{t("mobileKb.searchPlaceholder", { defaultValue: "搜索文档、知识库、标签" })}</span>
          </button>

          <div className="mt-3 flex items-center gap-2">
            <button
              type="button"
              onClick={openFavorites}
              className="flex h-8 items-center gap-1.5 rounded-full border border-app-border bg-app-surface px-3 text-xs text-tx-secondary"
            >
              <Star size={14} className="text-amber-500" />
              {t("sidebar.favorites", { defaultValue: "收藏" })}
            </button>
            <button
              type="button"
              onClick={openTags}
              className="flex h-8 items-center gap-1.5 rounded-full border border-app-border bg-app-surface px-3 text-xs text-tx-secondary"
            >
              <Tag size={14} className="text-accent-primary" />
              {t("mobileKb.tags", { defaultValue: "标签" })}
            </button>
            <button
              type="button"
              onClick={openTrash}
              className="flex h-8 items-center gap-1.5 rounded-full border border-app-border bg-app-surface px-3 text-xs text-tx-secondary"
            >
              <Trash2 size={14} className="text-tx-tertiary" />
              {t("sidebar.trash", { defaultValue: "回收站" })}
            </button>
          </div>
        </div>

        <div className="mt-3 flex shrink-0 items-center justify-between px-4">
          <h2 className="text-sm font-semibold text-tx-primary">{t("mobileKb.allDocs", { defaultValue: "全部文档" })}</h2>
        </div>

        <div className="mt-1 flex min-h-0 flex-1 flex-col px-2">
          <KnowledgeTreePanel variant="mobile" />
        </div>

        {recentNotes.length > 0 && (
          <section className="shrink-0 border-t border-app-border bg-app-surface/40 px-4 py-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-tx-secondary">
              <Clock3 size={13} />
              {t("mobileKb.recent", { defaultValue: "最近更新" })}
            </div>
            <div className="mt-1 max-h-[132px] overflow-y-auto">
              {recentNotes.map((note) => (
                <button
                  key={note.id}
                  type="button"
                  disabled={openingId === note.id}
                  onClick={() => void openNote(note)}
                  className="flex w-full items-center gap-2 rounded-lg px-1 py-1.5 text-left disabled:opacity-60"
                >
                  <span className="min-w-0 flex-1 truncate text-xs text-tx-primary">{note.title || t("noteList.untitled", { defaultValue: "无标题" })}</span>
                  <span className="shrink-0 text-[10px] text-tx-tertiary">{formatRecentTime(note.updatedAt)}</span>
                </button>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
