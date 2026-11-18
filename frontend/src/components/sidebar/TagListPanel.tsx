import React from "react";
import { useTranslation } from "react-i18next";
import { Check, ChevronDown, Cloud, Ellipsis, X } from "lucide-react";

import { cn } from "@/lib/utils";
import { docIconForFormat } from "@/lib/knowledgeTreeIcons";
import { TAG_DOT_COLORS } from "@/lib/tagColors";
import type { RenamingState, RowMenuState, TagNodeRow } from "@/components/sidebar/sidebarPanelTypes";

/**
 * 标签面板（DESIGN-AUDIT 2.1 S5d-2）。
 *
 * 从 `SidebarDesktop.tsx` 的 tags 区段整块搬出：标签行 + 展开后的文档行 + 行内重命名。
 * 结构上与知识树同构（折叠箭头 / 标题 / ⋯ / 重命名三元组），但数据源是 tags + 每标签的
 * 文档列表，不参与树拖拽，因此独立成组件、独立演进。
 *
 * 重命名沿用同一份 `renaming` 状态（kind: "tag"），输入框 ref 也共用——同一时刻只会
 * 有一行处于重命名态，共用 ref 是为了保持「进入重命名即聚焦」的行为一致。
 */

export interface TagListPanelProps {
  tagsLoading: boolean;
  tagRows: TagNodeRow[];
  renaming: RenamingState;
  renameInputRef: React.Ref<HTMLInputElement>;
  remoteLinkedNoteIds: ReadonlySet<string>;
  onToggleTag: (tagId: string) => void;
  onRenameChange: (value: string) => void;
  onRenameCommit: () => void;
  onRenameCancel: () => void;
  onOpenNote: (noteId: string) => void;
  onOpenRowMenu: (state: RowMenuState) => void;
}

export default function TagListPanel({
  tagsLoading,
  tagRows,
  renaming,
  renameInputRef,
  remoteLinkedNoteIds,
  onToggleTag,
  onRenameChange,
  onRenameCommit,
  onRenameCancel,
  onOpenNote,
  onOpenRowMenu,
}: TagListPanelProps) {
  const { t } = useTranslation();

  return (
    <div className="pb-2 pl-2.5 pr-1">
      {tagsLoading ? (
        <p className="px-2 py-2 text-[11px] text-tx-tertiary">{t("sidebarShareUi.loadingLabel")}</p>
      ) : tagRows.length === 0 ? (
        <p className="px-2 py-2 text-[11px] text-tx-tertiary">{t("sidebarShareUi.emptyNoTags")}</p>
      ) : (
        tagRows.map(({ tag, expanded: tagOpen, docs }) => {
          const isRenaming = renaming?.kind === "tag" && renaming.id === tag.id;
          return (
            <React.Fragment key={tag.id}>
              <div
                className="group flex h-8 items-center gap-1 rounded-md pr-1 text-xs text-tx-primary hover:bg-app-hover"
                style={{ paddingLeft: 2 }}
              >
                <button
                  type="button"
                  onClick={() => onToggleTag(tag.id)}
                  aria-label={tagOpen ? t("sidebarShareUi.collapseAria") : t("sidebarShareUi.expandAria")}
                  className={cn(
                    "flex h-5 w-5 shrink-0 items-center justify-center rounded text-tx-tertiary hover:text-tx-primary",
                    docs.length === 0 && "invisible",
                  )}
                >
                  <ChevronDown size={13} className={cn("transition-transform", !tagOpen && "-rotate-90")} />
                </button>
                {isRenaming ? (
                  <>
                    <input
                      ref={renameInputRef}
                      value={renaming.value}
                      onChange={(e) => onRenameChange(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") { e.preventDefault(); void onRenameCommit(); }
                        if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onRenameCancel(); }
                      }}
                      onBlur={() => void onRenameCommit()}
                      className="no-focus-ring h-[26px] min-w-0 flex-1 rounded-lg border border-accent-primary bg-app-bg px-2 text-[12px] text-tx-primary outline-none transition-colors"
                      autoFocus
                    />
                    {/* 确认/取消按钮 onMouseDown 阻止默认，避免 input 先失焦触发 onBlur 提交 */}
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={onRenameCommit}
                      title={t("sidebarShareUi.confirmTitle")}
                      aria-label={t("sidebarShareUi.confirmRenameAria")}
                      className="flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-md text-accent-primary transition-colors hover:bg-app-hover"
                    >
                      <Check size={13} />
                    </button>
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={onRenameCancel}
                      title={t("sidebarShareUi.cancelTitle")}
                      aria-label={t("sidebarShareUi.cancelRenameAria")}
                      className="flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-md text-tx-tertiary transition-colors hover:bg-app-hover hover:text-tx-primary"
                    >
                      <X size={13} />
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => docs.length > 0 && onToggleTag(tag.id)}
                    className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                  >
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ background: tag.color || TAG_DOT_COLORS[0] }}
                    />
                    <span className="min-w-0 flex-1 truncate">{tag.name}</span>
                    <span className="shrink-0 text-[11px] tabular-nums text-tx-tertiary">{tag.noteCount ?? docs.length}</span>
                  </button>
                )}
                {!isRenaming && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenRowMenu({ kind: "tag-group", tagId: tag.id, x: e.clientX, y: e.clientY });
                    }}
                    title={t("sidebarNext.more", { defaultValue: "更多操作" })}
                    className="hidden h-5 w-5 items-center justify-center rounded text-tx-tertiary hover:bg-app-hover hover:text-tx-primary group-hover:flex"
                  >
                    <Ellipsis size={15} strokeWidth={2} />
                  </button>
                )}
              </div>
              {tagOpen && docs.map((doc) => (
                <div
                  key={`${tag.id}-${doc.id}`}
                  className="group flex h-8 items-center gap-1 rounded-md pr-1 text-xs text-tx-primary hover:bg-app-hover"
                  style={{ paddingLeft: 18 }}
                >
                  <span className="w-5 shrink-0" />
                  <button
                    type="button"
                    onClick={() => { void onOpenNote(doc.id); }}
                    className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                  >
                    <span className="shrink-0 text-[13px] leading-none">{docIconForFormat(doc.contentFormat, doc.noteType)}</span>
                    <span className="min-w-0 flex-1 truncate">{doc.title}</span>
                    {remoteLinkedNoteIds.has(doc.id) && (
                      <span className="shrink-0 text-sky-500" title={t("sidebarShareUi.remoteFileTitle")} aria-label={t("sidebarShareUi.remoteFileAria")}>
                        <Cloud size={11} />
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenRowMenu({ kind: "tag-doc", tagId: tag.id, docId: doc.id, x: e.clientX, y: e.clientY });
                    }}
                    title={t("sidebarNext.more", { defaultValue: "更多操作" })}
                    className="hidden h-5 w-5 items-center justify-center rounded text-tx-tertiary hover:bg-app-hover hover:text-tx-primary group-hover:flex"
                  >
                    <Ellipsis size={15} strokeWidth={2} />
                  </button>
                </div>
              ))}
            </React.Fragment>
          );
        })
      )}
    </div>
  );
}
