import React, { useEffect, useState } from "react";
import { AlertTriangle, ExternalLink, FilePlus2, Loader2, PenTool, RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { api } from "@/lib/api";
import { openInternalNoteLink } from "@/lib/blockNavigation";
import { resolveAppAppearanceMode } from "@/lib/appAppearance";
import { parseBoardEmbedHref } from "@/lib/boardEmbed";
import { toast } from "@/lib/toast";
import type { Note } from "@/types";

/**
 * 画板嵌入卡片（![[board:<noteId>]]）。
 *
 * 只读：把场景 JSON 导出成 SVG 预览，点击"打开"进入画板文档编辑。
 * Excalidraw 体积大，这里动态 import BoardCanvas，普通笔记不受影响。
 */

type PreviewState =
  | { status: "loading" }
  | { status: "ready"; svg: string }
  | { status: "empty" }
  | { status: "error" };

export default function BoardEmbedCard({ href }: { href: string }) {
  const { t } = useTranslation();
  const boardId = parseBoardEmbedHref(href);
  const [note, setNote] = useState<Note | null>(null);
  const [loadError, setLoadError] = useState("");
  const [revision, setRevision] = useState(0);
  const [isDark, setIsDark] = useState(() => resolveAppAppearanceMode() === "dark");
  const [preview, setPreview] = useState<PreviewState>({ status: "loading" });
  const [promoting, setPromoting] = useState(false);
  const [promoteTitle, setPromoteTitle] = useState("");
  const [upgrading, setUpgrading] = useState(false);

  useEffect(() => {
    const root = document.documentElement;
    const sync = () => setIsDark(resolveAppAppearanceMode(root) === "dark");
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(root, { attributes: true, attributeFilter: ["class", "data-theme"] });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!boardId) return;
    let alive = true;
    setLoadError("");
    setNote(null);
    api.getNote(boardId)
      .then((loaded) => {
        if (!alive) return;
        if (loaded.contentFormat !== "board") {
          setLoadError(t("boardEmbedUi.notBoardNote"));
          return;
        }
        setNote(loaded);
      })
      .catch(() => {
        if (alive) setLoadError(t("boardEmbedUi.accessDenied"));
      });
    return () => { alive = false; };
  }, [boardId, revision, t]);

  useEffect(() => {
    if (!note) return;
    let alive = true;
    setPreview({ status: "loading" });
    import("@/components/BoardCanvas")
      .then((module) => module.renderBoardSceneToSvg(note.content || "", isDark))
      .then((svg) => {
        if (!alive) return;
        setPreview(svg ? { status: "ready", svg } : { status: "empty" });
      })
      .catch(() => {
        if (alive) setPreview({ status: "error" });
      });
    return () => { alive = false; };
  }, [note, isDark, revision]);

  if (!boardId) {
    return (
      <div className="flex items-center gap-2 p-3 text-xs text-amber-600">
        <AlertTriangle size={14} />
        {t("boardEmbedUi.invalidEmbedLink")}
      </div>
    );
  }

  const openBoard = () => {
    if (note) openInternalNoteLink(`note:${note.id}`);
  };

  const startPromote = () => {
    if (!note) return;
    setPromoteTitle(note.title && note.title !== "画板" ? note.title : "");
    setPromoting(true);
  };

  const confirmPromote = async () => {
    if (!note || upgrading) return;
    setUpgrading(true);
    try {
      const updated = await api.promoteNote(note.id, { title: promoteTitle.trim() || t("boardEmbedUi.untitledBoard") });
      setNote(updated);
      setPromoting(false);
      toast.success(t("boardEmbedUi.promoted"));
      window.dispatchEvent(new CustomEvent("baseforge:knowledge-tree-changed", {
        detail: { reason: "anonymous-doc-promoted", noteId: note.id },
      }));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("boardEmbedUi.promoteFailed"));
    } finally {
      setUpgrading(false);
    }
  };

  return (
    <div
      data-baseforge-board-embed={boardId}
      className="embed-block-wrapper min-w-0 max-w-full"
    >
      <div className="embed-block-toolbar" contentEditable={false}>
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <PenTool size={14} className="embed-block-icon" />
          <span className="embed-block-title">{note?.title || t("boardEmbedUi.board")}</span>
          {note?.isUnlisted === 1 ? (
            <span
              className="embed-block-kind is-anonymous"
              title={t("boardEmbedUi.anonymousTitle")}
            >
              {t("boardEmbedUi.anonymous")}
            </span>
          ) : note ? (
            <span
              className="embed-block-kind"
              title={t("boardEmbedUi.referenceTitle")}
            >
              {t("boardEmbedUi.reference")}
            </span>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          {note?.isUnlisted === 1 && !promoting && (
            <button
              type="button"
              contentEditable={false}
              className="embed-block-tool-btn"
              onClick={(event) => { event.preventDefault(); startPromote(); }}
              title={t("boardEmbedUi.promoteTitleHint")}
            >
              <FilePlus2 size={12} />
              {t("boardEmbedUi.promote")}
            </button>
          )}
          <button
            type="button"
            contentEditable={false}
            className="embed-block-tool-btn"
            onClick={(event) => { event.preventDefault(); setRevision((value) => value + 1); }}
            title={t("boardEmbedUi.refreshPreview")}
          >
            <RefreshCw size={12} />
          </button>
          <button
            type="button"
            contentEditable={false}
            disabled={!note}
            className="embed-block-tool-btn"
            onClick={(event) => { event.preventDefault(); openBoard(); }}
            title={t("boardEmbedUi.openBoard")}
          >
            <ExternalLink size={12} />
            {t("common.open")}
          </button>
        </div>
      </div>

      {promoting && (
        <div className="flex items-center gap-2 border-b border-app-border bg-app-hover/40 px-3 py-2">
          <input
            autoFocus
            value={promoteTitle}
            onChange={(event) => setPromoteTitle(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") { event.preventDefault(); void confirmPromote(); }
              if (event.key === "Escape") { event.preventDefault(); setPromoting(false); }
            }}
            placeholder={t("boardEmbedUi.docNamePlaceholder")}
            className="min-w-0 flex-1 rounded-md border border-app-border bg-app-surface px-2 py-1 text-xs text-tx-primary outline-none focus:border-accent-primary"
          />
          <button
            type="button"
            disabled={upgrading}
            className="rounded-md bg-accent-primary px-2 py-1 text-[11px] text-white disabled:opacity-50"
            onClick={(event) => { event.preventDefault(); void confirmPromote(); }}
          >
            {upgrading ? t("boardEmbedUi.processing") : t("common.confirm")}
          </button>
          <button
            type="button"
            className="rounded-md px-2 py-1 text-[11px] text-tx-secondary hover:bg-app-hover"
            onClick={(event) => { event.preventDefault(); setPromoting(false); }}
          >
            {t("common.cancel")}
          </button>
        </div>
      )}

      {loadError ? (
        <div className="flex h-24 items-center justify-center gap-2 px-3 text-xs text-amber-600">
          <AlertTriangle size={14} />
          {loadError}
        </div>
      ) : !note || preview.status === "loading" ? (
        <div className="flex h-24 items-center justify-center gap-2 text-xs text-tx-tertiary">
          <Loader2 size={14} className="animate-spin" />
          {t("boardEmbedUi.loadingPreview")}
        </div>
      ) : preview.status === "error" ? (
        <div className="flex h-24 items-center justify-center gap-2 px-3 text-xs text-amber-600">
          <AlertTriangle size={14} />
          {t("boardEmbedUi.previewRenderFailed")}
        </div>
      ) : preview.status === "empty" ? (
        <div className="flex h-24 items-center justify-center text-xs text-tx-tertiary">
          {t("boardEmbedUi.emptyBoard")}
        </div>
      ) : (
        <div
          className="board-embed-preview max-h-[380px] overflow-auto p-2 [&_svg]:h-auto [&_svg]:max-w-full"
          aria-label={t("boardEmbedUi.readOnlyPreview")}
          dangerouslySetInnerHTML={{ __html: preview.svg }}
        />
      )}
    </div>
  );
}
