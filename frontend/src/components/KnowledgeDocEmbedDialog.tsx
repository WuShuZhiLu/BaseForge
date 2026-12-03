import React, { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { Loader2, PenTool, Plus, Search, Table2, Waypoints, X } from "lucide-react";
import { knowledgeTreeApi } from "@/lib/knowledgeTreeApi";

/**
 * 文档嵌入选择对话框（斜杠命令「嵌入轻量表格」/「嵌入画板」/「嵌入导图」触发）。
 * 列出知识树中对应的文档节点，选择后由 EditorPane 以
 * ![[sheet:id]] / ![[board:id]] / ![[mindmap:id]] wiki 引用插入当前笔记。
 *
 * 画板与导图额外提供「新建空白文档」：直接创建一个匿名文档（isUnlisted=1）
 * 并插入引用。匿名文档不进知识树，只存在于宿主笔记的嵌入块里。
 */

export type KnowledgeDocEmbedKind = "sheet" | "board" | "mindmap";

interface Props {
  open: boolean;
  kind: KnowledgeDocEmbedKind;
  onClose: () => void;
  onInsert: (id: string, title: string) => boolean;
  /** 新建匿名文档并返回 id/title；返回 null 表示失败或取消。 */
  onCreate?: () => Promise<{ id: string; title: string } | null>;
}

interface EmbedListItem {
  id: string;
  resourceId: string;
  title: string;
  nodeType?: string | null;
  resourceType?: string | null;
  contentFormat?: string | null;
  isDeleted?: number | null;
}

const CONFIG: Record<KnowledgeDocEmbedKind, {
  Icon: typeof Table2;
  iconClass: string;
  dialogTitle: string;
  searchPlaceholder: string;
  emptyHint: string;
  untitled: string;
  matches: (node: EmbedListItem) => boolean;
}> = {
  sheet: {
    Icon: Table2,
    iconClass: "text-sky-500",
    dialogTitle: "knowledgeDocEmbedUi.sheetTitle",
    searchPlaceholder: "knowledgeDocEmbedUi.sheetSearch",
    emptyHint: "knowledgeDocEmbedUi.sheetEmpty",
    untitled: "knowledgeDocEmbedUi.sheetUntitled",
    matches: (node) => node.nodeType === "sheet" || node.resourceType === "sheet",
  },
  board: {
    Icon: PenTool,
    iconClass: "text-teal-500",
    dialogTitle: "knowledgeDocEmbedUi.boardTitle",
    searchPlaceholder: "knowledgeDocEmbedUi.boardSearch",
    emptyHint: "knowledgeDocEmbedUi.boardEmpty",
    untitled: "knowledgeDocEmbedUi.boardUntitled",
    matches: (node) => node.contentFormat === "board",
  },
  mindmap: {
    Icon: Waypoints,
    iconClass: "text-violet-500",
    dialogTitle: "knowledgeDocEmbedUi.mindmapTitle",
    searchPlaceholder: "knowledgeDocEmbedUi.mindmapSearch",
    emptyHint: "knowledgeDocEmbedUi.mindmapEmpty",
    untitled: "knowledgeDocEmbedUi.mindmapUntitled",
    matches: (node) => node.contentFormat === "mindmap",
  },
};

export default function KnowledgeDocEmbedDialog({ open, kind, onClose, onInsert, onCreate }: Props) {
  const { t } = useTranslation();
  const config = CONFIG[kind];
  const [items, setItems] = useState<EmbedListItem[]>([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    let alive = true;
    setError("");
    setQuery("");
    setItems([]);
    setCreating(false);
    setLoading(true);
    knowledgeTreeApi
      .list()
      .then((result) => {
        if (!alive) return;
        const matched = ((result.nodes || []) as EmbedListItem[]).filter(
          (node) => config.matches(node) && !node.isDeleted,
        );
        setItems(matched);
      })
      .catch(() => {
        if (alive) setError(t("knowledgeDocEmbedUi.listFailed"));
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [open, config]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter((item) => (item.title || "").toLowerCase().includes(q));
  }, [items, query]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const { Icon, iconClass } = config;

  return createPortal(
    <div className="fixed inset-0 z-[95] flex items-center justify-center bg-black/40 p-4" onMouseDown={onClose}>
      <div
        className="flex max-h-[70vh] w-full max-w-md flex-col overflow-hidden rounded-xl border border-app-border bg-app-surface shadow-2xl"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="flex items-center gap-2 border-b border-app-border px-4 py-3">
          <Icon size={15} className={iconClass} />
          <span className="mr-auto text-sm font-medium text-tx-primary">{t(config.dialogTitle)}</span>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("common.close")}
            className="flex h-7 w-7 items-center justify-center rounded-md text-tx-tertiary hover:bg-app-hover hover:text-tx-primary"
          >
            <X size={15} />
          </button>
        </div>
        <div className="border-b border-app-border px-3 py-2">
          <div className="flex items-center gap-2 rounded-lg bg-app-hover/60 px-2.5 py-1.5">
            <Search size={14} className="shrink-0 text-tx-tertiary" />
            <input
              autoFocus
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t(config.searchPlaceholder)}
              className="min-w-0 flex-1 bg-transparent text-xs text-tx-primary outline-none placeholder:text-tx-tertiary"
            />
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-2">
          {onCreate && (
            <button
              type="button"
              disabled={creating}
              className="mb-1 flex w-full items-center gap-2 rounded-lg border border-dashed border-app-border px-2.5 py-2 text-left text-xs font-medium text-accent-primary transition-colors hover:bg-app-hover disabled:opacity-50"
              onClick={async () => {
                setCreating(true);
                try {
                  const created = await onCreate();
                  if (created && onInsert(created.id, created.title)) onClose();
                } finally {
                  setCreating(false);
                }
              }}
            >
              {creating ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />}
              {t("knowledgeDocEmbedUi.createAndInsert", {
                kind: kind === "board"
                  ? t("knowledgeDocEmbedUi.kindBoard")
                  : kind === "mindmap"
                    ? t("knowledgeDocEmbedUi.kindMindmap")
                    : t("knowledgeDocEmbedUi.kindDocument"),
              })}
              <span className="ml-auto text-[10px] font-normal text-tx-tertiary">{t("knowledgeDocEmbedUi.anonymous")}</span>
            </button>
          )}
          {loading ? (
            <div className="flex h-28 items-center justify-center gap-2 text-xs text-tx-tertiary">
              <Loader2 size={14} className="animate-spin" />
              {t("common.loading")}
            </div>
          ) : error ? (
            <div className="p-3 text-xs text-amber-600">{error}</div>
          ) : filtered.length === 0 ? (
            <div className="p-4 text-center text-xs text-tx-tertiary">{t(config.emptyHint)}</div>
          ) : (
            filtered.map((item) => (
              <button
                key={item.id}
                type="button"
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-tx-primary transition-colors hover:bg-app-hover"
                onClick={() => {
                  if (onInsert(item.resourceId, item.title || t(config.untitled))) onClose();
                }}
              >
                <Icon size={13} className={`shrink-0 ${iconClass}`} />
                <span className="min-w-0 flex-1 truncate">{item.title || t(config.untitled)}</span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
