import React, { useMemo, useState } from "react";
import { ArrowLeft, Search, Tag } from "lucide-react";
import { useTranslation } from "react-i18next";

import { pushAppPathState } from "@/lib/appPathNavigation";
import { moduleAppPath } from "@/lib/appRoute";
import { getCurrentWorkspace } from "@/lib/api";
import { useApp, useAppActions } from "@/store/AppContext";

/**
 * 移动端标签选择内页（知识库 → 标签）。
 *
 * 与桌面共用 `state.tags` 与 `selectedTagIds`；选中后交给 NoteList 的 tag 视图，
 * 不另建一套标签筛选逻辑。
 */
export default function MobileTagsPage() {
  const { t } = useTranslation();
  const { state } = useApp();
  const actions = useAppActions();
  const [query, setQuery] = useState("");

  const tags = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    if (!keyword) return state.tags;
    return state.tags.filter((tag) => tag.name.toLowerCase().includes(keyword));
  }, [query, state.tags]);

  const goBack = () => {
    actions.setActiveNote(null);
    actions.clearSelectedTags();
    actions.setViewMode("notebook");
    actions.setMobileView("list");
    pushAppPathState(moduleAppPath("notebook", getCurrentWorkspace()) ?? "/kb");
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-app-bg">
      <header
        className="flex shrink-0 items-center gap-2 border-b border-app-border px-2 pb-2"
        style={{ paddingTop: "calc(var(--safe-area-top) + 8px)" }}
      >
        <button
          type="button"
          onClick={goBack}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-tx-secondary hover:bg-app-hover"
          aria-label={t("common.back", { defaultValue: "返回" })}
        >
          <ArrowLeft size={19} />
        </button>
        <h1 className="min-w-0 flex-1 truncate text-base font-semibold text-tx-primary">
          {t("mobileKb.tags", { defaultValue: "标签" })}
        </h1>
      </header>

      <div className="shrink-0 px-4 py-2">
        <label className="flex h-9 items-center gap-2 rounded-lg border border-app-border bg-app-surface px-2.5">
          <Search size={14} className="shrink-0 text-tx-tertiary" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("mobileKb.searchTags", { defaultValue: "搜索标签" })}
            className="min-w-0 flex-1 bg-transparent text-sm text-tx-primary outline-none placeholder:text-tx-tertiary"
            autoComplete="off"
          />
        </label>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-4">
        {tags.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 text-sm text-tx-tertiary">
            <Tag size={22} className="mb-2" />
            {t("mobileKb.noTags", { defaultValue: "没有匹配的标签" })}
          </div>
        ) : (
          tags.map((tag) => (
            <button
              key={tag.id}
              type="button"
              onClick={() => {
                actions.setSelectedTags([tag.id]);
                actions.setViewMode("tag");
                actions.setMobileView("list");
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2 py-2.5 text-left hover:bg-app-hover"
            >
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: tag.color }} />
              <span className="min-w-0 flex-1 truncate text-sm text-tx-primary">{tag.name}</span>
            </button>
          ))
        )}
      </div>
    </div>
  );
}
