import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import {
  AlertTriangle,
  Edit3,
  ExternalLink,
  FilePlus2,
  Maximize2,
  Minimize2,
  Network,
  RefreshCw,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { api } from "@/lib/api";
import { openInternalNoteLink } from "@/lib/blockNavigation";
import { toast } from "@/lib/toast";
import type { MindMap } from "@/types";
import {
  buildMindMapSnapshot,
  mindMapSnapshotToSvg,
  parseMindMapSnapshotData,
  type MindMapSnapshot,
} from "@/lib/mindMapSnapshot";
import {
  DOCUMENT_MINDMAP_CHANGED_EVENT,
  invalidateDocumentMindMapCache,
  loadDocumentMindMap,
  type DocumentMindMapChangedDetail,
} from "@/lib/documentMindMapRuntime";

const EmbeddedMindMapEditor = lazy(() => import("./MindMapEditor"));

/** A document holds only an ID; the original mind map remains the single source of truth. */
const MINDMAP_HREF = /^mindmap:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

export function parseMindMapEmbedHref(href: string): string | null {
  return MINDMAP_HREF.exec(href)?.[1].toLowerCase() || null;
}

export function buildMindMapEmbedMarkdown(id: string): string | null {
  const normalized = parseMindMapEmbedHref(`mindmap:${id}`);
  return normalized ? `![[mindmap:${normalized}]]` : null;
}

function snapshotHeight(snapshot: MindMapSnapshot, fullscreen = false): number {
  if (fullscreen) return Math.max(480, Math.min(1200, snapshot.bounds.height));
  const ratio = snapshot.bounds.height / Math.max(1, snapshot.bounds.width);
  return Math.max(180, Math.min(340, Math.round(760 * ratio)));
}

function SnapshotSurface({
  snapshot,
  title,
  scale,
  fullscreen = false,
}: {
  snapshot: MindMapSnapshot;
  title: string;
  scale: number;
  fullscreen?: boolean;
}) {
  const svg = useMemo(
    () => mindMapSnapshotToSvg(snapshot, { title }),
    [snapshot, title],
  );
  const height = snapshotHeight(snapshot, fullscreen);
  return (
    <div
      className={fullscreen ? "h-full w-full overflow-auto overscroll-contain" : "w-full overflow-auto"}
      data-baseforge-mindmap-static-host="true"
    >
      <div
        className="mx-auto"
        style={{
          width: fullscreen ? `${Math.max(100, Math.round(scale * 100))}%` : `${Math.round(scale * 100)}%`,
          minWidth: fullscreen ? "100%" : "70%",
          height: fullscreen ? "100%" : `${Math.max(140, Math.round(height * scale))}px`,
        }}
        dangerouslySetInnerHTML={{ __html: svg }}
      />
    </div>
  );
}

export default function MindMapEmbedCard({ href }: { href: string }) {
  const { t } = useTranslation();
  const mapId = parseMindMapEmbedHref(href);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(typeof IntersectionObserver === "undefined");
  const [map, setMap] = useState<MindMap | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [cacheState, setCacheState] = useState<{ source: "network" | "cache"; cachedAt?: number }>({ source: "network" });
  const [revision, setRevision] = useState(0);
  const [scale, setScale] = useState(1);
  const [fullscreen, setFullscreen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [promoting, setPromoting] = useState(false);
  const [promoteTitle, setPromoteTitle] = useState("");
  const [upgrading, setUpgrading] = useState(false);

  useEffect(() => {
    setVisible(typeof IntersectionObserver === "undefined");
    setMap(null);
    setError(false);
    setCacheState({ source: "network" });
    setScale(1);
    setFullscreen(false);
    setEditing(false);
    if (!mapId || typeof IntersectionObserver === "undefined") return;
    const host = hostRef.current;
    if (!host) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setVisible(true);
        observer.disconnect();
      }
    }, { rootMargin: "600px 0px" });
    observer.observe(host);
    return () => observer.disconnect();
  }, [mapId]);

  useEffect(() => {
    if (!mapId || !visible) return;
    let alive = true;
    setLoading(true);
    setError(false);
    loadDocumentMindMap(mapId, { fetcher: (id) => api.getMindMap(id) }).then((result) => {
      if (!alive) return;
      const data = parseMindMapSnapshotData(result.map.data);
      if (!data) {
        setMap(null);
        setError(true);
        return;
      }
      setMap(result.map as MindMap);
      setCacheState({ source: result.source, cachedAt: result.cachedAt });
    }).catch(() => {
      if (alive) {
        setMap(null);
        setError(true);
        setCacheState({ source: "network" });
      }
    }).finally(() => {
      if (alive) setLoading(false);
    });
    return () => { alive = false; };
  }, [mapId, visible, revision]);

  useEffect(() => {
    if (!visible) return;
    const refresh = () => setRevision((current) => current + 1);
    const onMindMapChanged = (event: Event) => {
      const detail = (event as CustomEvent<DocumentMindMapChangedDetail>).detail;
      if (!mapId || detail?.id !== mapId) return;
      if (detail.kind === "deleted") {
        void invalidateDocumentMindMapCache(mapId);
        setMap(null);
        setError(true);
        setCacheState({ source: "network" });
        return;
      }
      refresh();
    };
    window.addEventListener("focus", refresh);
    window.addEventListener(DOCUMENT_MINDMAP_CHANGED_EVENT, onMindMapChanged as EventListener);
    return () => {
      window.removeEventListener("focus", refresh);
      window.removeEventListener(DOCUMENT_MINDMAP_CHANGED_EVENT, onMindMapChanged as EventListener);
    };
  }, [mapId, visible]);

  useEffect(() => {
    if (!fullscreen) return;
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setFullscreen(false);
    };
    window.addEventListener("keydown", onEscape);
    return () => window.removeEventListener("keydown", onEscape);
  }, [fullscreen]);


  useEffect(() => {
    if (!editing) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setEditing(false);
    };
    const onWorkspaceChanged = () => setEditing(false);
    window.addEventListener("keydown", onEscape);
    window.addEventListener("baseforge:workspace-changed", onWorkspaceChanged);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onEscape);
      window.removeEventListener("baseforge:workspace-changed", onWorkspaceChanged);
    };
  }, [editing]);

  const snapshot = useMemo(() => {
    if (!map) return null;
    const data = parseMindMapSnapshotData(map.data);
    if (!data) return null;
    try {
      return buildMindMapSnapshot(data);
    } catch {
      return null;
    }
  }, [map]);

  const openEditor = () => {
    if (!map) return;
    // 导图归一后就是知识库文档：作为笔记打开（不再走 /mindmaps/:id 深链）。
    openInternalNoteLink(`note:${map.id}`);
  };

  const startPromote = () => {
    if (!map) return;
    setPromoteTitle(map.title && map.title !== "思维导图" ? map.title : "");
    setPromoting(true);
  };

  const confirmPromote = async () => {
    if (!map || upgrading) return;
    setUpgrading(true);
    try {
      const updated = await api.promoteNote(map.id, { title: promoteTitle.trim() || t("mindMapEmbedUi.untitledMap") });
      setMap({ ...map, title: updated.title || map.title, isUnlisted: 0 });
      setPromoting(false);
      toast.success(t("mindMapEmbedUi.toast.promoted"));
      window.dispatchEvent(new CustomEvent("baseforge:knowledge-tree-changed", {
        detail: { reason: "anonymous-doc-promoted", noteId: map.id },
      }));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("mindMapEmbedUi.toast.promoteFailed"));
    } finally {
      setUpgrading(false);
    }
  };


  const openEmbeddedEditor = () => {
    if (!map || map.canEdit !== true) return;
    setFullscreen(false);
    setEditing(true);
  };

  const toolbar = (
    <div className="flex items-center gap-0.5">
      <button
        type="button"
        aria-label={t("mindMapEmbedUi.zoomOutAria")}
        title={t("mindMapEmbedUi.zoomOut")}
        disabled={!snapshot}
        onClick={() => setScale((value) => Math.max(0.7, Math.round((value - 0.1) * 10) / 10))}
        className="embed-block-tool-btn"
      >
        <ZoomOut size={14} />
      </button>
      <button
        type="button"
        aria-label={t("mindMapEmbedUi.zoomInAria")}
        title={t("mindMapEmbedUi.zoomIn")}
        disabled={!snapshot}
        onClick={() => setScale((value) => Math.min(1.8, Math.round((value + 0.1) * 10) / 10))}
        className="embed-block-tool-btn"
      >
        <ZoomIn size={14} />
      </button>
      <button
        type="button"
        aria-label={t(fullscreen ? "mindMapEmbedUi.exitFullscreenAria" : "mindMapEmbedUi.enterFullscreenAria")}
        title={t(fullscreen ? "mindMapEmbedUi.exitFullscreen" : "mindMapEmbedUi.enterFullscreen")}
        disabled={!snapshot}
        onClick={() => setFullscreen((value) => !value)}
        className="embed-block-tool-btn"
      >
        {fullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
      </button>
      <button
        type="button"
        aria-label={t("mindMapEmbedUi.refreshAria")}
        title={t("mindMapEmbedUi.refresh")}
        onClick={() => setRevision((value) => value + 1)}
        className="embed-block-tool-btn"
      >
        <RefreshCw size={14} />
      </button>
      {map?.canEdit === true && (
        <button
          type="button"
          onClick={openEmbeddedEditor}
          className="embed-block-tool-btn"
        >
          <Edit3 size={12} />{t("mindMapEmbedUi.editInDoc")}
        </button>
      )}
      {map && (
        <button
          type="button"
          onClick={openEditor}
          className="embed-block-tool-btn"
        >
          <ExternalLink size={12} />{t("mindMapEmbedUi.openEditor")}
        </button>
      )}
    </div>
  );

  const body = !mapId || error
    ? <p role="status" className="flex items-center gap-2 text-sm text-tx-tertiary"><AlertTriangle size={15} />{t("mindMapEmbedUi.errorBody")}</p>
    : loading || !visible
      ? <p className="text-sm text-tx-tertiary">{t("mindMapEmbedUi.loading")}</p>
      : snapshot
        ? (
          <>
            <SnapshotSurface snapshot={snapshot} title={map?.title || t("mindMapEmbedUi.defaultTitle")} scale={scale} />
            {snapshot.truncated && (
              <p className="mt-2 text-xs text-amber-600">{t("mindMapEmbedUi.truncatedHint")}</p>
            )}
          </>
        )
        : <p className="text-sm text-tx-tertiary">{t("mindMapEmbedUi.emptyPreview")}</p>;

  return (
    <>
      <div
        ref={hostRef}
        contentEditable={false}
        data-baseforge-mindmap-embed={mapId || "invalid"}
        className="embed-block-wrapper min-w-0 max-w-full"
      >
        <div className="embed-block-toolbar">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <Network size={14} className="embed-block-icon" />
            <span className="embed-block-title">{map?.title || t("mindMapEmbedUi.defaultTitle")}</span>
            {cacheState.source === "cache" && (
              <span
                className="embed-block-kind is-anonymous"
                title={`${t("mindMapEmbedUi.offlineSnapshotTitle")}${cacheState.cachedAt ? ` · ${t("mindMapEmbedUi.cachedAtTitle", { time: new Date(cacheState.cachedAt).toLocaleString() })}` : ""}`}
              >
                {t("mindMapEmbedUi.offlineSnapshot")}
              </span>
            )}
            {map?.isUnlisted === 1 ? (
              <span
                className="embed-block-kind is-anonymous"
                title={t("mindMapEmbedUi.anonymousTitle")}
              >
                {t("mindMapEmbedUi.anonymous")}
              </span>
            ) : map ? (
              <span
                className="embed-block-kind"
                title={t("mindMapEmbedUi.referenceTitle")}
              >
                {t("mindMapEmbedUi.reference")}
              </span>
            ) : null}
          </div>
          <div className="flex min-w-0 flex-wrap items-center justify-end gap-0.5">
            {map?.isUnlisted === 1 && !promoting && (
              <button
                type="button"
                onClick={startPromote}
                title={t("mindMapEmbedUi.promoteTitle")}
                className="embed-block-tool-btn"
              >
                <FilePlus2 size={12} />
                {t("mindMapEmbedUi.promote")}
              </button>
            )}
            {toolbar}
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
              placeholder={t("mindMapEmbedUi.docNamePlaceholder")}
              className="min-w-0 flex-1 rounded-md border border-app-border bg-app-surface px-2 py-1 text-xs text-tx-primary outline-none focus:border-accent-primary"
            />
            <button
              type="button"
              disabled={upgrading}
              className="rounded-md bg-accent-primary px-2 py-1 text-[11px] text-white disabled:opacity-50"
              onClick={() => { void confirmPromote(); }}
            >
              {upgrading ? t("mindMapEmbedUi.processing") : t("mindMapEmbedUi.confirm")}
            </button>
            <button
              type="button"
              className="rounded-md px-2 py-1 text-[11px] text-tx-secondary hover:bg-app-hover"
              onClick={() => setPromoting(false)}
            >
              {t("mindMapEmbedUi.cancel")}
            </button>
          </div>
        )}
        <div className="min-h-24 max-h-[380px] overflow-auto px-3 py-3" aria-label={t("mindMapEmbedUi.previewAria")}>
          {body}
        </div>
      </div>
      {editing && mapId && typeof document !== "undefined" && createPortal(
        <div
          className="fixed inset-0 z-[10030] flex items-center justify-center bg-black/45 p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={t("mindMapEmbedUi.editDialogAria")}
          data-document-mindmap-editor-dialog="true"
        >
          <div className="h-full w-full overflow-hidden bg-app-bg shadow-2xl sm:h-[min(88vh,900px)] sm:max-w-[1500px] sm:rounded-2xl sm:border sm:border-app-border">
            <Suspense
              fallback={
                <div className="flex h-full items-center justify-center text-sm text-tx-tertiary">
                  {t("mindMapEmbedUi.loadingEditor")}
                </div>
              }
            >
              <EmbeddedMindMapEditor
                embeddedMode
                embeddedMindMapId={mapId}
                onRequestClose={() => {
                  setEditing(false);
                  setRevision((value) => value + 1);
                }}
                onSaved={(updated) => {
                  setMap(updated);
                  setCacheState({ source: "network" });
                }}
              />
            </Suspense>
          </div>
        </div>,
        document.body,
      )}
      {fullscreen && snapshot && typeof document !== "undefined" && createPortal(
        <div className="fixed inset-0 z-[10020] flex flex-col bg-app-bg/95 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label={t("mindMapEmbedUi.fullscreenAria")}>
          <div className="flex items-center justify-between gap-3 border-b border-app-border bg-app-surface px-4 py-3 shadow-sm">
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold text-tx-primary">{map?.title || t("mindMapEmbedUi.defaultTitle")}</div>
              <div className="text-[11px] text-tx-tertiary">{t("mindMapEmbedUi.readonlyHint")}</div>
            </div>
            <div className="flex items-center gap-2">
              {toolbar}
              <button type="button" onClick={() => setFullscreen(false)} className="rounded-lg border border-app-border px-3 py-1.5 text-xs text-tx-primary hover:bg-app-hover">
                {t("mindMapEmbedUi.done")}
              </button>
            </div>
          </div>
          <div className="min-h-0 flex-1 p-3 sm:p-5">
            <SnapshotSurface snapshot={snapshot} title={map?.title || t("mindMapEmbedUi.defaultTitle")} scale={scale} fullscreen />
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
