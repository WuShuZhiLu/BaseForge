// AttachmentPdfPreview.tsx —— PDF 附件预览
//
// Electron 默认关闭内置 PDF Viewer，且 Chromium 会阻止 sandbox iframe 加载 PDF 插件。
// 因此前端统一使用项目已有的 pdfjs-dist 绘制，避免网页端与桌面端行为不一致。
import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { AlertCircle, ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import { cn } from "@/lib/utils";
import { pdfjsAssetUrl } from "@/lib/pdfjsAssets";

interface Props {
  url: string;
  filename: string;
  /** 容器高度类，与其他子组件 API 保持一致 */
  heightClass?: string;
  /**
   * 受控页码（1 起始）。传入后翻页由外部驱动（PDF 文档编辑器的批注跳页用）；
   * 不传则组件内部自管页码。用户点击翻页按钮时通过 onPageChange 上报。
   */
  page?: number;
  onPageChange?: (page: number) => void;
}

/** 给 url 加 inline=1，告诉后端走 inline 渲染而不是 attachment 下载 */
function toInlineUrl(url: string): string {
  if (!url) return url;
  // 已经带了 inline 参数就别重复加
  if (/[?&]inline=1\b/.test(url)) return url;
  const hashIndex = url.indexOf("#");
  const base = hashIndex >= 0 ? url.slice(0, hashIndex) : url;
  const hash = hashIndex >= 0 ? url.slice(hashIndex) : "";
  return base + (base.includes("?") ? "&" : "?") + "inline=1" + hash;
}

export default function AttachmentPdfPreview({ url, filename, heightClass, page, onPageChange }: Props) {
  const { t } = useTranslation();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const documentRef = useRef<PDFDocumentProxy | null>(null);
  const [document, setDocument] = useState<PDFDocumentProxy | null>(null);
  const [internalPage, setInternalPage] = useState(1);
  const pageNumber = page ?? internalPage;
  const [loading, setLoading] = useState(true);
  const [rendering, setRendering] = useState(false);
  const [error, setError] = useState("");

  const changePage = (next: number) => {
    const clamped = next;
    if (page === undefined) setInternalPage(clamped);
    onPageChange?.(clamped);
  };

  useEffect(() => {
    let cancelled = false;
    let loadingTask: PDFDocumentLoadingTask | null = null;
    let loadedDocument: PDFDocumentProxy | null = null;

    setDocument(null);
    setInternalPage(1);
    setLoading(true);
    setError("");

    void (async () => {
      try {
        const response = await fetch(toInlineUrl(url));
        if (!response.ok) throw new Error(`HTTP ${response.status}`);

        const [pdfjs, workerModule] = await Promise.all([
          import("pdfjs-dist/legacy/build/pdf.mjs"),
          import("pdfjs-dist/legacy/build/pdf.worker.mjs?url"),
        ]);
        if (!pdfjs.GlobalWorkerOptions.workerSrc) {
          pdfjs.GlobalWorkerOptions.workerSrc = workerModule.default;
        }

        const nextLoadingTask = pdfjs.getDocument({
          data: new Uint8Array(await response.arrayBuffer()),
          isEvalSupported: false,
          useSystemFonts: true,
          // CJK 字符映射与非内嵌标准字体：缺失会导致中文丢字、部分页渲染失败空白
          cMapUrl: pdfjsAssetUrl("cmaps"),
          cMapPacked: true,
          standardFontDataUrl: pdfjsAssetUrl("standard_fonts"),
        });
        loadingTask = nextLoadingTask;
        const nextDocument = await nextLoadingTask.promise;
        loadedDocument = nextDocument;
        if (cancelled) {
          await nextDocument.destroy();
          return;
        }
        documentRef.current = nextDocument;
        setDocument(nextDocument);
      } catch (reason) {
        if (loadingTask && !loadedDocument) {
          const failedTask = loadingTask;
          loadingTask = null;
          void failedTask.destroy().catch(() => {});
        }
        if (!cancelled) {
          console.error("[AttachmentPdfPreview] load failed:", reason);
          setError(t("attachmentPreviewUi.pdfLoadFailed"));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
      if (loadedDocument) {
        if (documentRef.current === loadedDocument) {
          documentRef.current = null;
          void loadedDocument.destroy().catch(() => {});
        }
      } else if (loadingTask) {
        void loadingTask.destroy().catch(() => {});
      }
    };
  }, [url]);

  useEffect(() => {
    if (!document) return;
    let cancelled = false;
    let renderTask: RenderTask | null = null;

    setRendering(true);
    void document
      .getPage(pageNumber)
      .then((page) => {
        if (cancelled || !canvasRef.current) return;
        const canvas = canvasRef.current;
        const context = canvas.getContext("2d", { alpha: false });
        if (!context) throw new Error("Canvas 2D context unavailable");

        const viewport = page.getViewport({ scale: 1.25 });
        const outputScale = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.ceil(viewport.width * outputScale);
        canvas.height = Math.ceil(viewport.height * outputScale);
        canvas.style.width = `${Math.ceil(viewport.width)}px`;
        canvas.style.height = "";

        renderTask = page.render({
          canvasContext: context,
          viewport,
          transform: outputScale === 1 ? undefined : [outputScale, 0, 0, outputScale, 0, 0],
        });
        return renderTask.promise;
      })
      .catch((reason) => {
        if (!cancelled && reason?.name !== "RenderingCancelledException") {
          console.error("[AttachmentPdfPreview] render failed:", reason);
          setError(t("attachmentPreviewUi.pdfRenderFailed"));
          setDocument(null);
          if (documentRef.current === document) {
            documentRef.current = null;
            void document.destroy().catch(() => {});
          }
        }
      })
      .finally(() => {
        if (!cancelled) setRendering(false);
      });

    return () => {
      cancelled = true;
      renderTask?.cancel();
    };
  }, [document, pageNumber]);

  const minHeight = heightClass ?? "min-h-[60vh]";

  if (loading) {
    return (
      <div className={cn("flex items-center justify-center text-tx-tertiary", minHeight)}>
        <Loader2 size={16} className="mr-2 animate-spin" />
        {t("attachmentPreviewUi.loadingPdf")}
      </div>
    );
  }

  if (error || !document) {
    return (
      <div className={cn("flex flex-col items-center justify-center gap-2 px-6 text-center text-tx-tertiary", minHeight)}>
        <AlertCircle size={20} />
        <span className="text-xs">{error || t("attachmentPreviewUi.pdfUnavailable")}</span>
        <a className="text-xs text-accent-primary hover:underline" href={url} download={filename}>
          {t("xlsxPreview.download")}
        </a>
      </div>
    );
  }

  return (
    <div className="flex w-full flex-col bg-zinc-950/5" aria-label={filename || t("attachmentPreviewUi.pdfPreviewLabel")}>
      <div className="flex h-10 shrink-0 items-center justify-center gap-3 border-b border-app-border bg-app-surface">
        <button
          type="button"
          aria-label={t("pdfUi.toolbar.prevPage")}
          disabled={pageNumber <= 1 || rendering}
          onClick={() => changePage(Math.max(1, pageNumber - 1))}
          className="rounded p-1 text-tx-secondary hover:bg-app-hover disabled:cursor-not-allowed disabled:opacity-40"
        >
          <ChevronLeft size={16} />
        </button>
        <span className="min-w-16 text-center text-xs text-tx-secondary">
          {pageNumber} / {document.numPages}
        </span>
        <button
          type="button"
          aria-label={t("pdfUi.toolbar.nextPage")}
          disabled={pageNumber >= document.numPages || rendering}
          onClick={() => changePage(Math.min(document.numPages, pageNumber + 1))}
          className="rounded p-1 text-tx-secondary hover:bg-app-hover disabled:cursor-not-allowed disabled:opacity-40"
        >
          <ChevronRight size={16} />
        </button>
      </div>
      <div className={cn("relative flex items-start justify-center overflow-auto p-3", minHeight)}>
        {rendering && (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-app-bg/60 text-tx-tertiary">
            <Loader2 size={16} className="animate-spin" />
          </div>
        )}
        <canvas ref={canvasRef} className="h-auto max-w-full bg-white shadow-sm" />
      </div>
    </div>
  );
}
