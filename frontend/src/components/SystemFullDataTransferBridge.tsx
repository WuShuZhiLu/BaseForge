import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import {
  AlertTriangle,
  CheckCircle2,
  DatabaseBackup,
  Download,
  FileArchive,
  Image,
  Loader2,
  PackageCheck,
  ShieldCheck,
  Upload,
} from "lucide-react";
import { api, getBaseUrl, withSudo } from "@/lib/api";
import { confirm as confirmDialog, prompt as promptDialog } from "@/components/ui/confirm";
import { toast } from "@/lib/toast";
import { runFullBackupJob } from "@/lib/fullBackupJobClient";

const MAX_ARCHIVE_BYTES = 500 * 1024 * 1024;
const HOST_ATTR = "data-baseforge-full-data-transfer-host";

type Operation = "export" | "import" | null;
type Notice = { type: "success" | "error" | "info"; text: string } | null;

type BackupUploadResult = {
  filename: string;
  size: number;
  type: "full" | "db-only";
};

type RestorePreview = {
  tables: Array<{ name: string; willClear: number; willInsert: number }>;
  files: { attachments: number; fonts: number; plugins: number };
  schemaVersion: number;
};

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

async function isZipFile(file: File): Promise<boolean> {
  if (!/\.zip$/i.test(file.name)) return false;
  try {
    const bytes = new Uint8Array(await file.slice(0, 4).arrayBuffer());
    return bytes.length >= 2 && bytes[0] === 0x50 && bytes[1] === 0x4b;
  } catch {
    return false;
  }
}

function extractDownloadFilename(response: Response, fallback: string): string {
  const disposition = response.headers.get("Content-Disposition") || "";
  const utf8 = disposition.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
  if (utf8) {
    try { return decodeURIComponent(utf8); } catch { /* use regular filename */ }
  }
  return disposition.match(/filename="?([^";]+)"?/i)?.[1] || fallback;
}

async function downloadBackup(
  filename: string,
  downloadToken?: string,
  knownSize?: number,
): Promise<{ filename: string; size: number; completed: boolean }> {
  if (downloadToken) {
    const anchor = document.createElement("a");
    anchor.href = `${getBaseUrl()}/backups/full-download/${encodeURIComponent(downloadToken)}`;
    anchor.download = filename;
    anchor.rel = "noopener";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    return { filename, size: knownSize || 0, completed: false };
  }

  const token = localStorage.getItem("baseforge-token");
  const response = await fetch(`${getBaseUrl()}/backups/${encodeURIComponent(filename)}/download`, {
    method: "GET",
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new Error(body || `下载完整备份失败（HTTP ${response.status}）`);
  }

  const blob = await response.blob();
  const downloadName = extractDownloadFilename(response, filename);
  const url = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = downloadName;
    anchor.rel = "noopener";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return { filename: downloadName, size: blob.size, completed: true };
}

function findLegacyTransferSections(): {
  host: HTMLElement;
  exportSection: HTMLElement;
  importSection: HTMLElement;
} | null {
  const existing = document.querySelector<HTMLElement>(`[${HOST_ATTR}]`);
  if (existing?.isConnected) {
    const exportSection = existing.dataset.exportSectionId
      ? document.getElementById(existing.dataset.exportSectionId)
      : null;
    const importSection = existing.dataset.importSectionId
      ? document.getElementById(existing.dataset.importSectionId)
      : null;
    if (exportSection && importSection) return { host: existing, exportSection, importSection };
  }

  const input = document.querySelector<HTMLInputElement>(
    'input[type="file"][accept*=".data"][accept*=".sqlite"]',
  );
  if (!input) return null;

  const importSection = input.closest<HTMLElement>(".pt-3.border-t");
  const exportSection = importSection?.previousElementSibling instanceof HTMLElement
    ? importSection.previousElementSibling
    : null;
  const parent = importSection?.parentElement;
  if (!importSection || !exportSection || !parent) return null;

  if (!exportSection.id) exportSection.id = `baseforge-legacy-data-export-${Date.now()}`;
  if (!importSection.id) importSection.id = `baseforge-legacy-data-import-${Date.now()}`;

  exportSection.dataset.baseforgeOriginalDisplay = exportSection.style.display;
  importSection.dataset.baseforgeOriginalDisplay = importSection.style.display;
  exportSection.style.display = "none";
  importSection.style.display = "none";

  const host = document.createElement("div");
  host.setAttribute(HOST_ATTR, "true");
  host.dataset.exportSectionId = exportSection.id;
  host.dataset.importSectionId = importSection.id;
  parent.insertBefore(host, exportSection);
  return { host, exportSection, importSection };
}

function restoreLegacySections(binding: ReturnType<typeof findLegacyTransferSections>): void {
  if (!binding) return;
  binding.exportSection.style.display = binding.exportSection.dataset.baseforgeOriginalDisplay || "";
  binding.importSection.style.display = binding.importSection.dataset.baseforgeOriginalDisplay || "";
  delete binding.exportSection.dataset.baseforgeOriginalDisplay;
  delete binding.importSection.dataset.baseforgeOriginalDisplay;
  binding.host.remove();
}

function useTransferHost(): HTMLElement | null {
  const [host, setHost] = useState<HTMLElement | null>(null);
  const bindingRef = useRef<ReturnType<typeof findLegacyTransferSections>>(null);

  useEffect(() => {
    let frame = 0;
    const scan = () => {
      frame = 0;
      if (bindingRef.current?.host.isConnected) {
        bindingRef.current.exportSection.style.display = "none";
        bindingRef.current.importSection.style.display = "none";
        return;
      }
      bindingRef.current = findLegacyTransferSections();
      setHost(bindingRef.current?.host || null);
    };
    const schedule = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(scan);
    };

    scan();
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      if (frame) window.cancelAnimationFrame(frame);
      restoreLegacySections(bindingRef.current);
      bindingRef.current = null;
    };
  }, []);

  return host;
}

function NoticeBox({ notice }: { notice: Notice }) {
  if (!notice) return null;
  const styles = notice.type === "success"
    ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/50 dark:bg-emerald-500/10 dark:text-emerald-300"
    : notice.type === "error"
      ? "border-red-200 bg-red-50 text-red-600 dark:border-red-900/50 dark:bg-red-500/10 dark:text-red-300"
      : "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-900/50 dark:bg-blue-500/10 dark:text-blue-300";
  return (
    <div className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs leading-5 ${styles}`}>
      {notice.type === "success" ? <CheckCircle2 size={14} className="mt-0.5 shrink-0" /> : <AlertTriangle size={14} className="mt-0.5 shrink-0" />}
      <span className="break-all">{notice.text}</span>
    </div>
  );
}

function FullDataTransferPanel() {
  const { t } = useTranslation();
  const [busy, setBusy] = useState<Operation>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [notice, setNotice] = useState<Notice>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const sudoTokenRef = useRef<string | null>(null);

  const askPassword = useCallback(() => promptDialog({
    title: t("systemTransferUi.verifyAdminTitle"),
    description: t("systemTransferUi.verifyAdminDesc"),
    type: "password",
    placeholder: t("systemTransferUi.adminPasswordPlaceholder"),
    confirmText: t("systemTransferUi.verify"),
    cancelText: t("common.cancel"),
    danger: true,
  }), [t]);

  const handleExport = useCallback(async () => {
    setBusy("export");
    setNotice({ type: "info", text: t("systemTransferUi.exportSnapshotProgress") });
    try {
      const out = await withSudo(
        (sudoToken) => runFullBackupJob(
          api.backup.fullJobs,
          sudoToken,
          t("systemTransferUi.exportReason"),
          { onStatus: (text) => setNotice({ type: "info", text }) },
        ),
        askPassword,
        sudoTokenRef.current,
      );
      if (!out) {
        setNotice(null);
        return;
      }
      sudoTokenRef.current = out.sudoToken;
      const downloaded = await downloadBackup(
        out.result.filename,
        out.result.downloadToken,
        out.result.size,
      );
      const size = formatBytes(downloaded.size);
      const text = downloaded.completed
        ? t("systemTransferUi.exportDone", { filename: downloaded.filename, size })
        : t("systemTransferUi.exportStarted", { filename: downloaded.filename, size });
      setNotice({ type: downloaded.completed ? "success" : "info", text });
      toast.success(text, 5000);
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
      setNotice({ type: "error", text: t("systemTransferUi.exportFailed", { error: text }) });
    } finally {
      setBusy(null);
    }
  }, [askPassword, t]);

  const handleFileSelected = useCallback(async (file: File | null | undefined) => {
    setNotice(null);
    if (!file) return;
    if (file.size <= 0 || file.size > MAX_ARCHIVE_BYTES) {
      setSelectedFile(null);
      setNotice({ type: "error", text: t("systemTransferUi.invalidSize", { size: formatBytes(MAX_ARCHIVE_BYTES) }) });
      return;
    }
    if (!(await isZipFile(file))) {
      setSelectedFile(null);
      setNotice({ type: "error", text: t("systemTransferUi.notZip") });
      return;
    }
    setSelectedFile(file);
  }, [t]);

  const handleImport = useCallback(async () => {
    if (!selectedFile) return;
    const firstConfirm = await confirmDialog({
      title: t("systemTransferUi.importConfirmTitle"),
      description:
        t("systemTransferUi.importConfirmFile", { name: selectedFile.name }) + "\n" +
        t("systemTransferUi.importConfirmSize", { size: formatBytes(selectedFile.size) }) + "\n\n" +
        t("systemTransferUi.importConfirmDesc"),
      confirmText: t("systemTransferUi.uploadAndPrecheck"),
      cancelText: t("common.cancel"),
      danger: true,
    });
    if (!firstConfirm) return;

    setBusy("import");
    setNotice({ type: "info", text: t("systemTransferUi.uploadingProgress") });
    try {
      const uploaded = await withSudo(
        (sudoToken) => api.backup.upload(selectedFile, sudoToken, t("systemTransferUi.importReason")),
        askPassword,
        sudoTokenRef.current,
      );
      if (!uploaded) {
        setNotice(null);
        return;
      }
      sudoTokenRef.current = uploaded.sudoToken;
      const imported = uploaded.result as BackupUploadResult;
      if (imported.type !== "full") throw new Error("所选文件不是完整备份包");

      const previewResult = await api.backup.restore(imported.filename, true);
      if (!previewResult.success || !previewResult.dryRun) {
        throw new Error(previewResult.error || "完整备份预检失败");
      }
      const preview = previewResult.dryRun as RestorePreview;
      const totalClear = preview.tables.reduce((sum, row) => sum + row.willClear, 0);
      const totalInsert = preview.tables.reduce((sum, row) => sum + row.willInsert, 0);

      const restoreConfirmed = await confirmDialog({
        title: t("systemTransferUi.overwriteTitle"),
        description:
          t("systemTransferUi.overwriteBackup", { name: imported.filename }) + "\n" +
          t("systemTransferUi.overwriteDb", { clear: totalClear.toLocaleString(), insert: totalInsert.toLocaleString() }) + "\n" +
          t("systemTransferUi.overwriteFiles", { attachments: preview.files.attachments, fonts: preview.files.fonts, plugins: preview.files.plugins }) + "\n" +
          t("systemTransferUi.overwriteSchema", { version: preview.schemaVersion }) + "\n\n" +
          t("systemTransferUi.overwriteDesc"),
        confirmText: t("systemTransferUi.autoBackupAndRestore"),
        cancelText: t("systemTransferUi.notNow"),
        danger: true,
      });
      if (!restoreConfirmed) {
        setNotice({ type: "info", text: t("systemTransferUi.importedNotRestored", { name: imported.filename }) });
        return;
      }

      setNotice({ type: "info", text: t("systemTransferUi.safetyBackupProgress") });
      const safety = await withSudo(
        (sudoToken) => runFullBackupJob(
          api.backup.fullJobs,
          sudoToken,
          t("systemTransferUi.safetyBackupReason", { name: imported.filename }),
          { onStatus: (text) => setNotice({ type: "info", text }) },
        ),
        askPassword,
        sudoTokenRef.current,
      );
      if (!safety) {
        setNotice(null);
        return;
      }
      sudoTokenRef.current = safety.sudoToken;

      setNotice({ type: "info", text: t("systemTransferUi.restoringProgress") });
      const restored = await withSudo(
        (sudoToken) => api.backup.restore(imported.filename, false, sudoToken),
        askPassword,
        sudoTokenRef.current,
      );
      if (!restored) {
        setNotice({ type: "info", text: t("systemTransferUi.restoreCancelled", { name: safety.result.filename }) });
        return;
      }
      sudoTokenRef.current = restored.sudoToken;
      if (!restored.result.success) {
        throw new Error(restored.result.error || "完整数据恢复失败");
      }

      const successText = t("systemTransferUi.restoreDone", { name: safety.result.filename });
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      setNotice({ type: "success", text: successText });
      toast.success(successText, 8000);
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
      setNotice({ type: "error", text: t("systemTransferUi.importFailed", { error: text }) });
    } finally {
      setBusy(null);
    }
  }, [askPassword, selectedFile, t]);

  return (
    <div className="space-y-4">
      <div className="border-t border-zinc-200 pt-3 dark:border-zinc-700">
        <div className="mb-2 flex items-center gap-2">
          <DatabaseBackup size={14} className="text-violet-500" />
          <span className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">{t("systemTransferUi.exportTitle")}</span>
          <span className="ml-auto rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300">{t("systemTransferUi.recommended")}</span>
        </div>
        <p className="mb-2 text-xs leading-5 text-zinc-500 dark:text-zinc-400">
          {t("systemTransferUi.exportDesc")}
        </p>
        <div className="mb-2 grid grid-cols-2 gap-2 text-[11px] text-zinc-500 sm:grid-cols-4 dark:text-zinc-400">
          <span className="inline-flex items-center gap-1 rounded-md bg-white px-2 py-1.5 dark:bg-zinc-900"><DatabaseBackup size={12} /> {t("systemTransferUi.chipDatabase")}</span>
          <span className="inline-flex items-center gap-1 rounded-md bg-white px-2 py-1.5 dark:bg-zinc-900"><Image size={12} /> {t("systemTransferUi.chipImages")}</span>
          <span className="inline-flex items-center gap-1 rounded-md bg-white px-2 py-1.5 dark:bg-zinc-900"><PackageCheck size={12} /> {t("systemTransferUi.chipFontsPlugins")}</span>
          <span className="inline-flex items-center gap-1 rounded-md bg-white px-2 py-1.5 dark:bg-zinc-900"><ShieldCheck size={12} /> {t("systemTransferUi.chipAccounts")}</span>
        </div>
        <button
          type="button"
          onClick={() => void handleExport()}
          disabled={busy !== null}
          className="flex w-full items-center justify-center rounded-lg bg-violet-600 px-3 py-2 text-sm font-medium text-white shadow-sm transition-colors hover:bg-violet-700 disabled:cursor-wait disabled:opacity-55"
        >
          {busy === "export" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
          {busy === "export" ? t("systemTransferUi.generatingBackup") : t("systemTransferUi.downloadZip")}
        </button>
      </div>

      <div className="border-t border-zinc-200 pt-3 dark:border-zinc-700">
        <div className="mb-2 flex items-center gap-2">
          <FileArchive size={14} className="text-amber-500" />
          <span className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">{t("systemTransferUi.importTitle")}</span>
        </div>
        <p className="mb-2 text-xs leading-5 text-zinc-500 dark:text-zinc-400">
          {t("systemTransferUi.importDesc")}
        </p>
        <input
          ref={fileInputRef}
          type="file"
          accept=".zip,application/zip"
          className="hidden"
          onChange={(event) => void handleFileSelected(event.target.files?.[0])}
        />
        {!selectedFile ? (
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={busy !== null}
            className="flex w-full items-center justify-center rounded-lg border border-dashed border-zinc-300 px-3 py-2 text-sm font-medium text-zinc-600 transition-colors hover:border-amber-400 hover:text-amber-600 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-400"
          >
            <Upload className="mr-2 h-4 w-4" />
            {t("systemTransferUi.selectZip")}
          </button>
        ) : (
          <div className="space-y-2">
            <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900/50 dark:bg-amber-500/10 dark:text-amber-200">
              <FileArchive size={14} className="shrink-0" />
              <span className="min-w-0 flex-1 truncate" title={selectedFile.name}>{selectedFile.name}</span>
              <span className="shrink-0 tabular-nums">{formatBytes(selectedFile.size)}</span>
              <button type="button" className="shrink-0 underline" onClick={() => { setSelectedFile(null); if (fileInputRef.current) fileInputRef.current.value = ""; }}>{t("systemTransferUi.reselect")}</button>
            </div>
            <button
              type="button"
              onClick={() => void handleImport()}
              disabled={busy !== null}
              className="flex w-full items-center justify-center rounded-lg bg-amber-600 px-3 py-2 text-sm font-medium text-white shadow-sm transition-colors hover:bg-amber-700 disabled:cursor-wait disabled:opacity-55"
            >
              {busy === "import" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <AlertTriangle className="mr-2 h-4 w-4" />}
              {busy === "import" ? t("systemTransferUi.checkingOrRestoring") : t("systemTransferUi.precheckAndRestore")}
            </button>
          </div>
        )}
      </div>

      <NoticeBox notice={notice} />
      <p className="text-[11px] leading-5 text-zinc-400 dark:text-zinc-500">
        {t("systemTransferUi.footerNote")}
      </p>
    </div>
  );
}

export default function SystemFullDataTransferBridge() {
  const host = useTransferHost();
  return host ? createPortal(<FullDataTransferPanel />, host) : null;
}
