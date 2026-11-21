import { Cloud, Star } from "lucide-react";
import { useTranslation } from "react-i18next";

import { api } from "@/lib/api";
import { confirm } from "@/components/ui/confirm";
import { knowledgeTreeApi, type KnowledgeTreeNode } from "@/lib/knowledgeTreeApi";
import { docIconForFormat, knowledgeTreeIconFor } from "@/lib/knowledgeTreeIcons";
import type { NoteListItem, Notebook } from "@/types";

/**
 * 「收藏」面板（DESIGN-AUDIT 2.1 S5d-8）。
 *
 * 从 `SidebarDesktop.tsx` 的 star 区段搬出的收藏列表：知识库行 + 文档行，
 * 以及「取消全部收藏」（带确认框与批量并发写）。
 *
 * 收藏区段的数据过滤（跟随聚焦库、聚焦时不重复列库）留在主文件——它依赖 docRootMap
 * 和聚焦态，属于主文件的领域知识；本组件只接收「已经筛好的」两个列表。
 * 取消收藏的写操作在这里完成，成功后只上抛 `onChanged` 让主文件刷新与广播。
 */

export interface DesktopFavoritesPanelProps {
  kbs: KnowledgeTreeNode[];
  docs: NoteListItem[];
  notebooks: Notebook[];
  remoteLinkedNoteIds: ReadonlySet<string>;
  starTotal: number;
  onOpenKb: (resourceId: string) => void;
  onOpenNote: (noteId: string) => void;
  onChanged: () => void;
}

export default function DesktopFavoritesPanel({
  kbs,
  docs,
  notebooks,
  remoteLinkedNoteIds,
  starTotal,
  onOpenKb,
  onOpenNote,
  onChanged,
}: DesktopFavoritesPanelProps) {
  const { t } = useTranslation();
  if (starTotal === 0) {
    return (
      <div className="pb-1">
        <p className="px-6 py-1 text-xs text-tx-tertiary">{t("sidebarShareUi.emptyNoFavorites")}</p>
      </div>
    );
  }

  return (
    <div className="pb-1">
      {kbs.map((kb) => (
        <div
          key={`kb-${kb.id}`}
          className="sbx-row group"
          onClick={() => onOpenKb(kb.resourceId)}
        >
          <span className="sbx-ico"><span className="text-[13px] leading-none">{knowledgeTreeIconFor(kb, true)}</span></span>
          <span className="min-w-0 flex-1">
            <div className="truncate text-xs text-tx-primary">{kb.title}</div>
            <div className="sbx-sub">{t("sidebarShareUi.kbTypeLabel")}</div>
          </span>
          <span className="sbx-acts">
            <button
              type="button"
              title={t("sidebarShareUi.unfavoriteTitle")}
              onClick={(e) => {
                e.stopPropagation();
                knowledgeTreeApi.update(kb.id, { isFavorite: 0 })
                  .then(() => window.dispatchEvent(new CustomEvent("baseforge:knowledge-tree-changed")))
                  .catch(() => undefined);
              }}
              className="sbx-btn"
            >
              <Star size={12} className="text-amber-400" fill="currentColor" />
            </button>
          </span>
        </div>
      ))}
      {docs.map((doc) => (
        <div
          key={doc.id}
          className="sbx-row group"
          onClick={() => onOpenNote(doc.id)}
        >
          <span className="sbx-ico"><span className="text-[13px] leading-none">{docIconForFormat(doc.contentFormat, doc.noteType)}</span></span>
          <span className="min-w-0 flex-1">
            <div className="truncate text-xs text-tx-primary">
              {doc.title}
              {remoteLinkedNoteIds.has(doc.id) && (
                <span className="ml-1 inline-flex align-[-1px] text-sky-500" title={t("sidebarShareUi.remoteFileTitle")} aria-label={t("sidebarShareUi.remoteFileAria")}>
                  <Cloud size={11} />
                </span>
              )}
            </div>
            <div className="sbx-sub">{notebooks.find((nb) => nb.id === doc.notebookId)?.name ?? ""}</div>
          </span>
          <span className="sbx-acts">
            <button
              type="button"
              title={t("sidebarShareUi.unfavoriteTitle")}
              onClick={(e) => {
                e.stopPropagation();
                api.updateNote(doc.id, { isFavorite: 0 } as never).then(() => onChanged()).catch(() => undefined);
              }}
              className="sbx-btn"
            >
              <Star size={12} className="text-amber-400" fill="currentColor" />
            </button>
          </span>
        </div>
      ))}
    </div>
  );
}

/** 「取消全部收藏」动作按钮（放在区段头的动作位）。 */
export function ClearAllFavoritesButton({
  starTotal,
  focusRootResourceId,
  kbs,
  docs,
  onChanged,
}: {
  starTotal: number;
  focusRootResourceId: string | null;
  kbs: KnowledgeTreeNode[];
  docs: NoteListItem[];
  onChanged: () => void;
}) {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      title={t("sidebarShareUi.clearAllFavoritesTitle", { num: starTotal })}
      className="flex h-[22px] w-[22px] items-center justify-center rounded text-tx-tertiary hover:bg-app-active hover:text-accent-danger"
      onClick={async () => {
        if (starTotal === 0) return;
        const ok = await confirm({
          title: t("sidebarShareUi.clearAllFavoritesConfirmTitle"),
          description: focusRootResourceId
            ? t("sidebarShareUi.clearAllFavoritesConfirmDescFocused", { num: starTotal })
            : t("sidebarShareUi.clearAllFavoritesConfirmDesc", { num: starTotal }),
          confirmText: t("sidebarShareUi.clearAllFavoritesConfirmText"),
        });
        if (!ok) return;
        Promise.all([
          ...docs.map((doc) => api.updateNote(doc.id, { isFavorite: 0 } as never)),
          ...kbs.map((kb) => knowledgeTreeApi.update(kb.id, { isFavorite: 0 })),
        ])
          .then(() => {
            onChanged();
            window.dispatchEvent(new CustomEvent("baseforge:knowledge-tree-changed"));
          })
          .catch(() => undefined);
      }}
    >
      <Star size={13} />
    </button>
  );
}
