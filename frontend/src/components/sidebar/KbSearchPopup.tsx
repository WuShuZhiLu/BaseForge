import React from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown, Cloud, Search } from "lucide-react";
import { LiaThumbtackSolid } from "react-icons/lia";

import { cn } from "@/lib/utils";
import { docIconForFormat, knowledgeTreeIconFor } from "@/lib/knowledgeTreeIcons";
import { TAG_DOT_COLORS } from "@/lib/tagColors";
import { FILTER_SCOPE_OPTIONS } from "@/lib/sidebarTreeModel";
import type { KnowledgeTreeNode } from "@/lib/knowledgeTreeApi";
import type { FilterScope } from "@/lib/sidebarTreeModel";
import type { NoteListItem, Tag } from "@/types";

/**
 * 知识库搜索弹层（DESIGN-AUDIT 2.1 S5d-5）。
 *
 * 从 `SidebarDesktop.tsx` 的 header 里整块搬出的 206 行：范围胶囊（库内/全空间）、
 * 类型 chips（三列网格）、以及四类结果分区（标签 / 收藏 / 知识库文件夹 / 文档）。
 *
 * 组件只负责渲染与「点了哪个」，判定全部留在主文件：
 *   - 标签分区的展开是异步拉文档（tagDocsForSearch），所以只上抛 tagId；
 *   - 知识库命中要「展开子树 + 打开 Overview + 关弹层 + 清 query」四件事，
 *     上抛整个 node，由主文件按同一个顺序做，避免顺序散落在视图层。
 * 这样组件不持有任何 search state，也不 import api —— 搬出来不会把 IO 带进渲染层。
 */

export interface KbSearchPopupProps {
  popupRef: React.Ref<HTMLDivElement>;
  focusRoot: KnowledgeTreeNode | null;
  /** "kb" = 只看当前聚焦库；"all" = 全空间。 */
  searchScope: "kb" | "all";
  /** 范围胶囊：库内 / 全空间（只在聚焦库时出现）。 */
  onRangeChange: (range: "kb" | "all") => void;
  /** 类型 chips：全部/知识库/文件夹/文档/收藏/标签。 */
  onScopeChange: (scope: FilterScope) => void;
  scope: FilterScope;
  query: string;
  fetching: boolean;
  sections: { tags: boolean; favorite: boolean; tree: boolean; docs: boolean };
  matchedTags: Tag[];
  searchTagOpen: string | null;
  tagDocs: Record<string, NoteListItem[]>;
  favoriteSearchDocs: NoteListItem[];
  matchedTreeNodes: KnowledgeTreeNode[];
  plainSearchDocs: NoteListItem[];
  remoteLinkedNoteIds: ReadonlySet<string>;
  onToggleTag: (tagId: string) => void;
  onPickTreeNode: (node: KnowledgeTreeNode) => void;
  onOpenDoc: (noteId: string) => void;
}

export default function KbSearchPopup({
  popupRef,
  focusRoot,
  searchScope,
  onRangeChange,
  onScopeChange,
  scope,
  query,
  fetching,
  sections,
  matchedTags,
  searchTagOpen,
  tagDocs,
  favoriteSearchDocs,
  matchedTreeNodes,
  plainSearchDocs,
  remoteLinkedNoteIds,
  onToggleTag,
  onPickTreeNode,
  onOpenDoc,
}: KbSearchPopupProps) {
  const { t } = useTranslation();

  return (
  <div
    ref={popupRef}
    role="dialog"
    aria-label={t("sidebarNext.searchLabel", { defaultValue: "搜索知识库" })}
    className="absolute inset-x-1.5 top-full z-[60] mt-1 flex max-h-[min(460px,calc(100vh-88px))] flex-col overflow-hidden rounded-lg border border-app-border bg-app-elevated text-left shadow-[0_10px_28px_rgba(15,23,42,0.14)] dark:shadow-[0_10px_28px_rgba(0,0,0,0.5)]"
  >
    {/* 筛选条：类型 chips（三列网格，窄侧栏也全部可见、不折行错位） */}
    <div className="shrink-0 border-b border-app-border px-2 pb-2 pt-1.5">
        {focusRoot && (
          <div className="mb-1.5 flex items-center gap-1">
            <span className="mr-0.5 text-[10px] text-tx-tertiary">{t("sidebarShareUi.scopeLabel")}</span>
            <button
              type="button"
              onClick={() => onRangeChange("kb")}
              className={cn(
                "rounded-full px-2 py-0.5 text-[10.5px] leading-4 transition-colors",
                searchScope === "kb" ? "bg-accent-primary/15 font-medium text-accent-primary" : "text-tx-tertiary hover:bg-app-hover",
              )}
            >
              {t("sidebarShareUi.scopeInKb")}
            </button>
            <button
              type="button"
              onClick={() => onRangeChange("all")}
              className={cn(
                "rounded-full px-2 py-0.5 text-[10.5px] leading-4 transition-colors",
                searchScope === "all" ? "bg-accent-primary/15 font-medium text-accent-primary" : "text-tx-tertiary hover:bg-app-hover",
              )}
            >
              {t("sidebarShareUi.scopeAllSpaces")}
            </button>
          </div>
        )}
        <div className="grid grid-cols-3 gap-1 rounded-lg border border-app-border bg-app-surface p-1">
          {FILTER_SCOPE_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              aria-pressed={scope === opt.value}
              onClick={() => onScopeChange(opt.value)}
              className={cn(
                "flex h-7 items-center justify-center rounded-md text-[11.5px] leading-none transition-colors",
                scope === opt.value
                  ? "bg-app-elevated font-medium text-accent-primary shadow-[0_1px_2px_rgba(15,23,42,0.10)]"
                  : "text-tx-secondary hover:bg-app-hover hover:text-tx-primary",
              )}
            >
              {t(opt.labelKey)}
            </button>
          ))}
        </div>
    </div>

    {/* 结果区（滚动） */}
    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-1">
      {!query.trim() ? (
        <div className="flex flex-col items-center gap-1.5 px-3 py-7 text-center">
          <Search size={16} className="text-tx-tertiary opacity-60" />
          <p className="text-[11.5px] leading-relaxed text-tx-tertiary">
            {t("sidebarShareUi.searchHintEmpty")}
          </p>
        </div>
      ) : (
        <>
          {(sections.tags && matchedTags.length > 0) === false
            && (sections.favorite && favoriteSearchDocs.length > 0) === false
            && sections.tree === false
            && (sections.docs && plainSearchDocs.length > 0) === false && (
            <p className="px-2 py-6 text-center text-[11px] text-tx-tertiary">
              {fetching
                ? t("sidebarShareUi.searchingLabel")
                : scope === "notebook" ? t("sidebarShareUi.noMatchNotebook")
                  : scope === "folder" ? t("sidebarShareUi.noMatchFolder")
                    : scope === "document" ? t("sidebarShareUi.noMatchDocument")
                      : scope === "favorite" ? t("sidebarShareUi.noMatchFavorite")
                        : scope === "tag" ? t("sidebarShareUi.noMatchTag")
                          : t("sidebarShareUi.noMatchOverall")}
            </p>
          )}

        {sections.tags && matchedTags.length > 0 && (
          <>
            <p className="px-2 pb-1 pt-2 text-[10.5px] font-medium text-tx-tertiary">{t("sidebarShareUi.sectionTags")}</p>
            {matchedTags.map((tag) => {
              const tagOpen = searchTagOpen === tag.id;
              const docs = tagDocs[tag.id] ?? [];
              return (
                <React.Fragment key={tag.id}>
                  <button
                    type="button"
                    role="option"
                    onClick={() => onToggleTag(tag.id)}
                    className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-tx-primary hover:bg-app-hover"
                  >
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ background: tag.color || TAG_DOT_COLORS[0] }}
                    />
                    <span className="min-w-0 flex-1 truncate">{tag.name}</span>
                    <span className="shrink-0 text-[11px] tabular-nums text-tx-tertiary">{tag.noteCount ?? docs.length}</span>
                    <ChevronDown size={11} className={cn("shrink-0 text-tx-tertiary transition-transform", !tagOpen && "-rotate-90")} />
                  </button>
                  {tagOpen && docs.map((doc) => (
                    <button
                      key={doc.id}
                      type="button"
                      role="option"
                      onClick={() => void onOpenDoc(doc.id)}
                      className="flex w-full items-center gap-2 rounded-md py-1.5 pl-6 pr-2 text-left text-xs text-tx-secondary hover:bg-app-hover hover:text-tx-primary"
                    >
                      <span className="shrink-0 text-[13px] leading-none">{docIconForFormat(doc.contentFormat, doc.noteType)}</span>
                      <span className="min-w-0 flex-1 truncate">{doc.title}</span>
                    </button>
                  ))}
                </React.Fragment>
              );
            })}
          </>
        )}

        {sections.favorite && favoriteSearchDocs.length > 0 && (
          <>
            <p className="px-2 pb-1 pt-2 text-[10.5px] font-medium text-tx-tertiary">{t("sidebarShareUi.sectionFavorites")}</p>
            {favoriteSearchDocs.map((doc) => (
              <button
                key={`fav-${doc.id}`}
                type="button"
                role="option"
                onClick={() => void onOpenDoc(doc.id)}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-tx-primary hover:bg-app-hover"
              >
                <span className="shrink-0 text-[13px] leading-none">{docIconForFormat(doc.contentFormat, doc.noteType)}</span>
                <span className="min-w-0 flex-1 truncate" title={doc.title}>{doc.title}</span>
                <LiaThumbtackSolid size={10} className="shrink-0 text-amber-500" />
              </button>
            ))}
          </>
        )}

        {sections.tree && (
          <>
            <p className="px-2 pb-1 pt-2 text-[10.5px] font-medium text-tx-tertiary">{t("sidebarShareUi.sectionTree")}</p>
            {matchedTreeNodes.map((node) => (
              <button
                key={`tree-${node.id}`}
                type="button"
                role="option"
                onClick={() => onPickTreeNode(node)}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-tx-primary hover:bg-app-hover"
              >
                <span className="shrink-0 text-[13px] leading-none">{knowledgeTreeIconFor(node, node.parentId === null)}</span>
                <span className="min-w-0 flex-1 truncate" title={node.title}>{node.title}</span>
                {node.nodeType !== "folder" && remoteLinkedNoteIds.has(node.resourceId) && (
                  <span className="shrink-0 text-sky-500" title={t("sidebarShareUi.remoteFileTitle")} aria-label={t("sidebarShareUi.remoteFileAria")}>
                    <Cloud size={11} />
                  </span>
                )}
              </button>
            ))}
          </>
        )}

        {sections.docs && plainSearchDocs.length > 0 && (
          <>
            <p className="px-2 pb-1 pt-2 text-[10.5px] font-medium text-tx-tertiary">
              {focusRoot && searchScope === "kb" ? t("sidebarShareUi.docsInKbLabel") : scope === "favorite" ? t("sidebarShareUi.favoriteDocsLabel") : scope === "tag" ? t("sidebarShareUi.taggedDocsLabel") : t("sidebarShareUi.docsLabel")}
            </p>
            {plainSearchDocs.map((doc) => (
              <button
                key={doc.id}
                type="button"
                role="option"
                onClick={() => void onOpenDoc(doc.id)}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-tx-primary hover:bg-app-hover"
              >
                <span className="shrink-0 text-[13px] leading-none">{docIconForFormat(doc.contentFormat, doc.noteType)}</span>
                <span className="min-w-0 flex-1 truncate">{doc.title}</span>
                {remoteLinkedNoteIds.has(doc.id) && (
                  <span className="shrink-0 text-sky-500" title={t("sidebarShareUi.remoteFileTitle")} aria-label={t("sidebarShareUi.remoteFileAria")}>
                    <Cloud size={11} />
                  </span>
                )}
              </button>
            ))}
          </>
        )}
        </>
      )}
    </div>
  </div>
  );
}
