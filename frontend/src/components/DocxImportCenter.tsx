import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import {
  AlertTriangle,
  CheckCircle2,
  FileType2,
  Loader2,
  RotateCcw,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  cancelActiveDocxImport,
  dismissActiveDocxImport,
  retryActiveDocxImport,
  subscribeDocxImportProgress,
  type DocxImportUiState,
} from "@/lib/docxImportProgress";
import { formatImportBytes } from "@/lib/docxImportSafety";

// 存 editorImportUi ns 下的 key，渲染处用 t() 取译文。
const STAGE_LABEL_KEYS: Record<DocxImportUiState["stage"], string> = {
  read: "docxStageRead",
  preflight: "docxStagePreflight",
  parse: "docxStageParse",
  images: "docxStageImages",
  convert: "docxStageConvert",
  create: "docxStageCreate",
  upload: "docxStageUpload",
  save: "docxStageSave",
  verify: "docxStageVerify",
  complete: "docxStageComplete",
};

function stageLabelKey(state: DocxImportUiState): string {
  return STAGE_LABEL_KEYS[state.stage];
}

export default function DocxImportCenter() {
  const { t } = useTranslation();
  const [state, setState] = useState<DocxImportUiState | null>(null);

  useEffect(() => subscribeDocxImportProgress(setState), []);

  if (!state || typeof document === "undefined") return null;

  const running = state.status === "running";
  const failed = state.status === "error";
  const success = state.status === "success";
  const archive = state.metrics.archiveStats;

  return createPortal(
    <div className="fixed inset-0 z-[260] flex items-end justify-center bg-black/45 backdrop-blur-sm sm:items-center sm:p-4">
      <section
        role="dialog"
        aria-modal="true"
        aria-label={t("editorImportUi:docxDialogLabel")}
        className="w-full max-w-xl overflow-hidden rounded-t-2xl border border-app-border bg-app-elevated shadow-2xl sm:rounded-2xl"
        style={{ paddingBottom: "var(--safe-area-bottom)" }}
      >
        <header className="flex items-start justify-between gap-4 border-b border-app-border px-5 py-4">
          <div className="flex min-w-0 items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-500/10 text-blue-500">
              {running ? (
                <Loader2 size={20} className="animate-spin" />
              ) : failed ? (
                <AlertTriangle size={20} className="text-amber-500" />
              ) : (
                <CheckCircle2 size={20} className="text-emerald-500" />
              )}
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-tx-primary">
                {failed ? t("editorImportUi:docxImportFailedTitle") : success ? t("editorImportUi:docxImportDoneTitle") : t("editorImportUi:docxImportingTitle")}
              </h2>
              <p className="mt-1 truncate text-xs text-tx-tertiary" title={state.fileName}>
                {state.fileName} · {formatImportBytes(state.fileSize)}
              </p>
            </div>
          </div>
          {!running && (
            <button
              type="button"
              onClick={dismissActiveDocxImport}
              className="rounded-md p-1.5 text-tx-tertiary transition-colors hover:bg-app-hover hover:text-tx-primary"
              aria-label={t("editorImportUi:docxClose")}
            >
              <X size={17} />
            </button>
          )}
        </header>

        <div className="space-y-4 px-5 py-5">
          <div>
            <div className="mb-2 flex items-center justify-between text-xs">
              <span className="font-medium text-tx-secondary">{t(`editorImportUi:${stageLabelKey(state)}`)}</span>
              <span className="tabular-nums text-tx-tertiary">{Math.round(state.percent)}%</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-app-hover">
              <div
                className={`h-full rounded-full transition-[width] duration-300 ${failed ? "bg-amber-500" : success ? "bg-emerald-500" : "bg-accent-primary"}`}
                style={{ width: `${Math.max(2, Math.min(100, state.percent))}%` }}
              />
            </div>
            <p className="mt-2 text-sm leading-6 text-tx-secondary">{state.message}</p>
          </div>

          {failed && state.error && (
            <div className="rounded-xl border border-amber-500/25 bg-amber-500/8 px-4 py-3 text-sm leading-6 text-amber-700 dark:text-amber-300">
              {state.error}
            </div>
          )}

          <div className="grid grid-cols-2 gap-2 rounded-xl border border-app-border bg-app-surface/60 p-3 text-xs sm:grid-cols-4">
            <div>
              <div className="text-tx-tertiary">{t("editorImportUi:docxStatInternalFiles")}</div>
              <div className="mt-1 font-medium text-tx-secondary">{archive?.entryCount ?? "—"}</div>
            </div>
            <div>
              <div className="text-tx-tertiary">{t("editorImportUi:docxStatUncompressed")}</div>
              <div className="mt-1 font-medium text-tx-secondary">{archive ? formatImportBytes(archive.uncompressedBytes) : "—"}</div>
            </div>
            <div>
              <div className="text-tx-tertiary">{t("editorImportUi:docxStatImages")}</div>
              <div className="mt-1 font-medium text-tx-secondary">
                {state.metrics.uploadedImages ?? 0}/{state.metrics.imageCount ?? archive?.imageCount ?? 0}
              </div>
            </div>
            <div>
              <div className="text-tx-tertiary">{t("editorImportUi:docxStatContentChars")}</div>
              <div className="mt-1 font-medium text-tx-secondary">
                {state.metrics.contentChars?.toLocaleString() ?? "—"}
              </div>
            </div>
          </div>

          <div className="flex items-start gap-2 rounded-lg bg-app-hover/60 px-3 py-2 text-xs leading-5 text-tx-tertiary">
            <FileType2 size={14} className="mt-0.5 shrink-0" />
            <span>{t("editorImportUi:docxWorkerHint")}</span>
          </div>
        </div>

        <footer className="flex items-center justify-end gap-2 border-t border-app-border px-5 py-3">
          {running ? (
            <Button variant="outline" onClick={cancelActiveDocxImport}>
              {t("editorImportUi:docxCancelAndRollback")}
            </Button>
          ) : failed ? (
            <>
              <Button variant="ghost" onClick={dismissActiveDocxImport}>{t("editorImportUi:docxClose")}</Button>
              <Button onClick={retryActiveDocxImport} disabled={!state.canRetry}>
                <RotateCcw size={15} className="mr-1.5" />
                {t("editorImportUi:docxRetryWithOriginal")}
              </Button>
            </>
          ) : (
            <Button onClick={dismissActiveDocxImport}>{t("editorImportUi:docxDone")}</Button>
          )}
        </footer>
      </section>
    </div>,
    document.body,
  );
}
