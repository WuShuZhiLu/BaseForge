import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  FileText,
  FolderOpen,
  FolderSync,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  ShieldAlert,
  SkipForward,
  Trash2,
  XCircle,
} from "lucide-react";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { toast } from "@/lib/toast";
import { confirm } from "@/components/ui/confirm";
import { runFolderSyncOnce } from "@/lib/folderSyncRunner";
import {
  getFolderSyncPreferences,
  pushFolderSyncPreferences,
  sanitizeFolderSyncExcludePatterns,
  type FolderSyncPreferences,
} from "@/lib/folderSyncPreferences";
import type {
  FolderSyncConfig,
  FolderSyncIndexItem,
  FolderSyncLogItem,
  FolderSyncScanResult,
} from "@/lib/desktopBridge";

const FILE_TYPES = [".md", ".markdown", ".txt", ".html", ".htm", ".pdf", ".docx"];
const INTERVALS: Array<{ value: number | null; labelKey: string; count?: number }> = [
  { value: null, labelKey: "folderSyncUi.interval.manual" },
  { value: 10, labelKey: "folderSyncUi.interval.everyMinutes", count: 10 },
  { value: 30, labelKey: "folderSyncUi.interval.everyMinutes", count: 30 },
  { value: 60, labelKey: "folderSyncUi.interval.hourly" },
  { value: 360, labelKey: "folderSyncUi.interval.everyHours", count: 6 },
  { value: 1440, labelKey: "folderSyncUi.interval.daily" },
];

type NotebookOption = { id: string; label: string; scope: string };
type IndexFilter = "all" | "conflict" | "error" | "skipped" | "deleted";

function getFolderSync() {
  return (window as any).baseforgeDesktop?.folderSync as import("@/lib/desktopBridge").FolderSyncAPI | undefined;
}

function isDesktop(): boolean {
  return !!(window as any).baseforgeDesktop?.isDesktop && !!getFolderSync();
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function statusLabel(status: string): string {
  const labels: Record<string, string> = {
    new: "folderSyncUi.status.new",
    changed: "folderSyncUi.status.changed",
    renamed: "folderSyncUi.status.renamed",
    synced: "folderSyncUi.status.synced",
    unchanged: "folderSyncUi.status.unchanged",
    deleted: "folderSyncUi.status.deleted",
    skipped: "folderSyncUi.status.skipped",
    error: "folderSyncUi.status.error",
    conflict: "folderSyncUi.status.conflict",
  };
  return labels[status] || status;
}

function conflictPolicyLabel(policy: FolderSyncPreferences["conflictPolicy"]): string {
  if (policy === "copy") return "folderSyncUi.conflictPolicyLabel.copy";
  if (policy === "overwrite") return "folderSyncUi.conflictPolicyLabel.overwrite";
  if (policy === "detach") return "folderSyncUi.conflictPolicyLabel.detach";
  return "folderSyncUi.conflictPolicyLabel.protect";
}

function StatusIcon({ status }: { status: string }) {
  if (status === "conflict") return <ShieldAlert size={12} className="text-amber-500" />;
  if (status === "error" || status === "deleted") return <XCircle size={12} className={status === "error" ? "text-red-500" : "text-orange-500"} />;
  if (status === "skipped") return <SkipForward size={12} className="text-zinc-400" />;
  if (status === "new") return <Plus size={12} className="text-emerald-500" />;
  if (status === "changed" || status === "renamed") return <AlertTriangle size={12} className="text-amber-500" />;
  return <CheckCircle2 size={12} className="text-emerald-500" />;
}

function parsePatterns(value: string): string[] {
  return sanitizeFolderSyncExcludePatterns(value.split(/[\n,]/));
}

function ConfigCard({
  config,
  notebookOptions,
  busy,
  scanResult,
  onRun,
  onRemove,
  onSave,
  onOpenNote,
}: {
  config: FolderSyncConfig;
  notebookOptions: NotebookOption[];
  busy: boolean;
  scanResult: FolderSyncScanResult | null;
  onRun: () => Promise<void>;
  onRemove: () => Promise<void>;
  onSave: (basic: Partial<FolderSyncConfig>, preferences: FolderSyncPreferences) => Promise<void>;
  onOpenNote: (noteId: string) => void;
}) {
  const { t } = useTranslation();
  const configWithAdvanced = config as FolderSyncConfig & Partial<FolderSyncPreferences>;
  const [editing, setEditing] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [logs, setLogs] = useState<FolderSyncLogItem[]>([]);
  const [index, setIndex] = useState<FolderSyncIndexItem[]>([]);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [filter, setFilter] = useState<IndexFilter>("all");

  const [targetNotebookId, setTargetNotebookId] = useState(config.targetNotebookId || "");
  const [includeSubfolders, setIncludeSubfolders] = useState(config.includeSubfolders);
  const [fileTypes, setFileTypes] = useState(config.fileTypes);
  const [enabled, setEnabled] = useState(config.enabled);
  const [intervalMinutes, setIntervalMinutes] = useState<number | null>(config.intervalMinutes ?? null);
  const [preferences, setPreferences] = useState<FolderSyncPreferences>(() =>
    getFolderSyncPreferences(config.folderId, configWithAdvanced),
  );
  const [excludeText, setExcludeText] = useState(() => preferences.excludePatterns.join("\n"));

  useEffect(() => {
    setTargetNotebookId(config.targetNotebookId || "");
    setIncludeSubfolders(config.includeSubfolders);
    setFileTypes(config.fileTypes);
    setEnabled(config.enabled);
    setIntervalMinutes(config.intervalMinutes ?? null);
    const next = getFolderSyncPreferences(config.folderId, config as FolderSyncConfig & Partial<FolderSyncPreferences>);
    setPreferences(next);
    setExcludeText(next.excludePatterns.join("\n"));
  }, [config]);

  const stats = (scanResult?.ok ? scanResult : config.lastScanStats) as any;
  const targetLabel = notebookOptions.find((option) => option.id === config.targetNotebookId)?.label || t("folderSyncUi.card.targetNone");
  const intervalOption = INTERVALS.find((option) => option.value === (config.intervalMinutes ?? null));
  const intervalLabel = intervalOption ? t(intervalOption.labelKey, { count: intervalOption.count }) : t("folderSyncUi.interval.custom");

  const counts = useMemo(() => {
    const result: Record<IndexFilter, number> = { all: index.length, conflict: 0, error: 0, skipped: 0, deleted: 0 };
    for (const item of index) {
      if (item.status in result) result[item.status as IndexFilter] += 1;
    }
    return result;
  }, [index]);

  const filteredIndex = useMemo(
    () => filter === "all" ? index : index.filter((item) => item.status === filter),
    [filter, index],
  );

  const loadDetails = useCallback(async () => {
    const bridge = getFolderSync();
    if (!bridge) return;
    setDetailsLoading(true);
    try {
      const [nextIndex, nextLogs] = await Promise.all([
        bridge.getIndex(config.folderId),
        bridge.getLogs(config.folderId),
      ]);
      setIndex(Array.isArray(nextIndex) ? nextIndex : []);
      setLogs(Array.isArray(nextLogs) ? nextLogs : []);
    } finally {
      setDetailsLoading(false);
    }
  }, [config.folderId]);

  const toggleDetails = async () => {
    const next = !detailsOpen;
    setDetailsOpen(next);
    if (next) await loadDetails();
  };

  const save = async () => {
    const nextPreferences: FolderSyncPreferences = {
      ...preferences,
      excludePatterns: parsePatterns(excludeText),
    };
    await onSave({
      targetNotebookId: targetNotebookId || null,
      includeSubfolders,
      fileTypes,
      enabled: !!targetNotebookId && enabled,
      intervalMinutes,
    }, nextPreferences);
    setPreferences(nextPreferences);
    setExcludeText(nextPreferences.excludePatterns.join("\n"));
    setEditing(false);
  };

  return (
    <article className="overflow-hidden rounded-2xl border border-app-border bg-app-surface shadow-sm">
      <div className="p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <FolderOpen size={15} className="shrink-0 text-accent-primary" />
              <h4 className="truncate text-sm font-semibold text-tx-primary" title={config.folderPath}>{config.folderPath}</h4>
            </div>
            <p className="mt-1 truncate text-xs text-tx-tertiary">{t("folderSyncUi.card.target", { name: targetLabel })}</p>
            <div className="mt-2 flex flex-wrap gap-1.5 text-[10px]">
              <span className={cn("rounded-full px-2 py-0.5", config.enabled ? "bg-emerald-500/10 text-emerald-600" : "bg-zinc-500/10 text-zinc-500")}>{config.enabled ? t("folderSyncUi.card.enabled") : t("folderSyncUi.card.disabled")}</span>
              <span className="rounded-full bg-app-bg px-2 py-0.5 text-tx-tertiary">{intervalLabel}</span>
              <span className="rounded-full bg-amber-500/10 px-2 py-0.5 text-amber-600">{t("folderSyncUi.card.conflict", { policy: t(conflictPolicyLabel(preferences.conflictPolicy)) })}</span>
              <span className="rounded-full bg-sky-500/10 px-2 py-0.5 text-sky-600">{t("folderSyncUi.card.deletion", { policy: t(preferences.deletionPolicy === "keep" ? "folderSyncUi.deletionLabel.keep" : preferences.deletionPolicy === "trash" ? "folderSyncUi.deletionLabel.trash" : "folderSyncUi.deletionLabel.detach") })}</span>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button type="button" onClick={onRun} disabled={busy} className="rounded-lg p-2 text-accent-primary hover:bg-accent-primary/10 disabled:opacity-50" title={t("folderSyncUi.card.scanNow")}>
              {busy ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />}
            </button>
            <button type="button" onClick={() => setEditing((value) => !value)} className="rounded-lg p-2 text-tx-secondary hover:bg-app-hover" title={t("folderSyncUi.card.editConfig")}>
              {editing ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
            </button>
            <button type="button" onClick={onRemove} disabled={busy} className="rounded-lg p-2 text-tx-tertiary hover:bg-red-500/10 hover:text-red-500 disabled:opacity-50" title={t("folderSyncUi.card.removeFolder")}>
              <Trash2 size={15} />
            </button>
          </div>
        </div>

        {(config.lastScanAt || config.lastSyncedAt) && (
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[10px] text-tx-tertiary">
            {config.lastScanAt && <span><Clock size={10} className="mr-1 inline" />{t("folderSyncUi.card.lastScan", { time: new Date(config.lastScanAt).toLocaleString() })}</span>}
            {config.lastSyncedAt && <span><CheckCircle2 size={10} className="mr-1 inline" />{t("folderSyncUi.card.lastSync", { time: new Date(config.lastSyncedAt).toLocaleString() })}</span>}
          </div>
        )}

        {stats && (
          <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-6">
            {([
              ["folderSyncUi.stats.total", stats.total || 0],
              ["folderSyncUi.stats.added", stats.added || 0],
              ["folderSyncUi.stats.changed", stats.changed || 0],
              ["folderSyncUi.stats.deleted", stats.deleted || 0],
              ["folderSyncUi.stats.skipped", stats.skipped || 0],
              ["folderSyncUi.stats.errors", stats.errors || 0],
            ] as Array<[string, number]>).map(([labelKey, value]) => (
              <div key={labelKey} className="rounded-lg bg-app-bg px-2 py-1.5 text-center">
                <div className="text-sm font-semibold text-tx-primary">{value}</div>
                <div className="text-[10px] text-tx-tertiary">{t(labelKey)}</div>
              </div>
            ))}
          </div>
        )}

        <button type="button" onClick={toggleDetails} className="mt-3 flex items-center gap-1.5 text-xs text-tx-secondary hover:text-tx-primary">
          <FileText size={13} />{detailsOpen ? t("folderSyncUi.details.collapse") : t("folderSyncUi.details.expand")}
        </button>
      </div>

      {editing && (
        <div className="space-y-4 border-t border-app-border bg-app-bg/40 p-4">
          <div className="rounded-xl border border-amber-500/20 bg-amber-500/5 p-3 text-xs leading-5 text-amber-700 dark:text-amber-300">
            <div className="mb-1 flex items-center gap-2 font-medium"><ShieldAlert size={14} />{t("folderSyncUi.policyBanner.title")}</div>
            {t("folderSyncUi.policyBanner.body")}
          </div>

          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-tx-secondary">{t("folderSyncUi.form.targetNotebook")}</span>
            <select value={targetNotebookId} onChange={(event) => setTargetNotebookId(event.target.value)} className="w-full rounded-xl border border-app-border bg-app-surface px-3 py-2 text-sm text-tx-primary outline-none focus:ring-2 focus:ring-accent-primary/30">
              <option value="">{t("folderSyncUi.form.targetNotebookPlaceholder")}</option>
              {notebookOptions.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
            </select>
          </label>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-tx-secondary">{t("folderSyncUi.form.interval")}</span>
              <select value={intervalMinutes ?? ""} onChange={(event) => setIntervalMinutes(event.target.value ? Number(event.target.value) : null)} className="w-full rounded-xl border border-app-border bg-app-surface px-3 py-2 text-sm text-tx-primary">
                {INTERVALS.map((item) => <option key={String(item.value)} value={item.value ?? ""}>{t(item.labelKey, { count: item.count })}</option>)}
              </select>
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-tx-secondary">{t("folderSyncUi.form.conflictPolicy")}</span>
              <select value={preferences.conflictPolicy} onChange={(event) => setPreferences((current) => ({ ...current, conflictPolicy: event.target.value as FolderSyncPreferences["conflictPolicy"] }))} className="w-full rounded-xl border border-app-border bg-app-surface px-3 py-2 text-sm text-tx-primary">
                <option value="protect">{t("folderSyncUi.form.conflictPolicyOption.protect")}</option>
                <option value="copy">{t("folderSyncUi.form.conflictPolicyOption.copy")}</option>
                <option value="overwrite">{t("folderSyncUi.form.conflictPolicyOption.overwrite")}</option>
                <option value="detach">{t("folderSyncUi.form.conflictPolicyOption.detach")}</option>
              </select>
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-tx-secondary">{t("folderSyncUi.form.deletionPolicy")}</span>
              <select value={preferences.deletionPolicy} onChange={(event) => setPreferences((current) => ({ ...current, deletionPolicy: event.target.value as FolderSyncPreferences["deletionPolicy"] }))} className="w-full rounded-xl border border-app-border bg-app-surface px-3 py-2 text-sm text-tx-primary">
                <option value="keep">{t("folderSyncUi.form.deletionPolicyOption.keep")}</option>
                <option value="trash">{t("folderSyncUi.form.deletionPolicyOption.trash")}</option>
                <option value="detach">{t("folderSyncUi.form.deletionPolicyOption.detach")}</option>
              </select>
            </label>
            <div className="space-y-2 rounded-xl border border-app-border bg-app-surface p-3">
              <label className="flex cursor-pointer items-center gap-2 text-xs text-tx-secondary">
                <input type="checkbox" checked={includeSubfolders} onChange={(event) => setIncludeSubfolders(event.target.checked)} />{t("folderSyncUi.form.includeSubfolders")}
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-xs text-tx-secondary">
                <input type="checkbox" checked={preferences.extractAttachmentText} onChange={(event) => setPreferences((current) => ({ ...current, extractAttachmentText: event.target.checked }))} />{t("folderSyncUi.form.extractText")}
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-xs text-tx-secondary">
                <input type="checkbox" checked={enabled} disabled={!targetNotebookId} onChange={(event) => setEnabled(event.target.checked)} />{t("folderSyncUi.form.autoSync")}
              </label>
            </div>
          </div>

          <div>
            <div className="mb-2 text-xs font-medium text-tx-secondary">{t("folderSyncUi.form.fileTypes")}</div>
            <div className="flex flex-wrap gap-2">
              {FILE_TYPES.map((extension) => (
                <button key={extension} type="button" onClick={() => setFileTypes((current) => current.includes(extension) ? current.filter((item) => item !== extension) : [...current, extension])} className={cn("rounded-lg border px-2.5 py-1 text-xs", fileTypes.includes(extension) ? "border-accent-primary/40 bg-accent-primary/10 text-accent-primary" : "border-app-border text-tx-tertiary hover:text-tx-secondary")}>{extension}</button>
              ))}
            </div>
          </div>

          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-tx-secondary">{t("folderSyncUi.form.excludePatterns")}</span>
            <textarea value={excludeText} onChange={(event) => setExcludeText(event.target.value)} rows={4} placeholder={t("folderSyncUi.form.excludePlaceholder")} className="w-full resize-y rounded-xl border border-app-border bg-app-surface px-3 py-2 font-mono text-xs text-tx-primary outline-none focus:ring-2 focus:ring-accent-primary/30" />
            <span className="text-[10px] text-tx-tertiary">{t("folderSyncUi.form.excludeHint")}</span>
          </label>

          <button type="button" onClick={save} disabled={busy || !fileTypes.length} className="flex items-center gap-2 rounded-xl bg-accent-primary px-4 py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50">
            {busy ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}{t("folderSyncUi.form.save")}
          </button>
        </div>
      )}

      {detailsOpen && (
        <div className="space-y-4 border-t border-app-border p-4">
          {detailsLoading ? (
            <div className="flex items-center gap-2 py-4 text-sm text-tx-tertiary"><Loader2 size={14} className="animate-spin" />{t("folderSyncUi.details.loading")}</div>
          ) : (
            <>
              <div>
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <h5 className="text-xs font-semibold text-tx-secondary">{t("folderSyncUi.details.statusTitle", { count: index.length })}</h5>
                  <div className="flex flex-wrap gap-1">
                    {(["all", "conflict", "error", "skipped", "deleted"] as IndexFilter[]).map((item) => (
                      <button key={item} type="button" onClick={() => setFilter(item)} className={cn("rounded-md px-2 py-1 text-[10px]", filter === item ? "bg-accent-primary/10 text-accent-primary" : "text-tx-tertiary hover:bg-app-hover")}>{t(item === "all" ? "folderSyncUi.details.filterAll" : statusLabel(item))} {counts[item] || ""}</button>
                    ))}
                  </div>
                </div>
                <div className="max-h-64 overflow-y-auto rounded-xl border border-app-border">
                  {filteredIndex.length === 0 ? <p className="p-4 text-center text-xs text-tx-tertiary">{t("folderSyncUi.details.noMatch")}</p> : filteredIndex.map((item) => (
                    <div key={item.relativePath} className="group flex items-center gap-2 border-b border-app-border/60 px-3 py-2 text-xs last:border-0">
                      <StatusIcon status={item.status} />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-tx-secondary" title={item.relativePath}>{item.relativePath}</div>
                        {item.error && <div className="truncate text-[10px] text-red-500" title={item.error}>{item.error}</div>}
                      </div>
                      <span className="shrink-0 text-[10px] text-tx-tertiary">{t(statusLabel(item.status))}</span>
                      <span className="w-14 shrink-0 text-right text-[10px] text-tx-tertiary">{formatBytes(item.size || 0)}</span>
                      {item.noteId && (
                        <button type="button" onClick={() => onOpenNote(item.noteId!)} className="rounded p-1 text-accent-primary opacity-70 hover:bg-accent-primary/10 hover:opacity-100" title={t("folderSyncUi.details.openNote")}><ExternalLink size={11} /></button>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <h5 className="mb-2 text-xs font-semibold text-tx-secondary">{t("folderSyncUi.details.logs")}</h5>
                <div className="max-h-40 overflow-y-auto rounded-xl bg-app-bg p-2 font-mono text-[10px]">
                  {logs.length === 0 ? <p className="p-2 text-tx-tertiary">{t("folderSyncUi.details.noLogs")}</p> : logs.slice().reverse().slice(0, 30).map((log) => (
                    <div key={log.id} className="flex gap-2 py-1">
                      <span className="shrink-0 text-tx-tertiary">{new Date(log.createdAt).toLocaleTimeString()}</span>
                      <span className={cn("shrink-0", log.type.includes("failed") || log.type === "error" ? "text-red-500" : log.type.includes("warn") ? "text-amber-500" : "text-accent-primary")}>[{log.type}]</span>
                      <span className="break-all text-tx-secondary">{log.message}</span>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </article>
  );
}

export default function FolderSyncSettings() {
  const { t } = useTranslation();
  const [configs, setConfigs] = useState<FolderSyncConfig[]>([]);
  const [notebookOptions, setNotebookOptions] = useState<NotebookOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [lastScanResults, setLastScanResults] = useState<Record<string, FolderSyncScanResult>>({});

  const loadConfigs = useCallback(async () => {
    const bridge = getFolderSync();
    if (!bridge) return;
    try {
      setConfigs(await bridge.getConfigs());
    } catch (error) {
      console.warn("[FolderSyncSettings] unable to load configs", error);
    }
  }, []);

  const loadNotebookOptions = useCallback(async () => {
    const options: NotebookOption[] = [];
    const seen = new Set<string>();
    const add = (items: any[], scope: string) => {
      for (const notebook of items || []) {
        if (!notebook?.id || seen.has(notebook.id)) continue;
        seen.add(notebook.id);
        options.push({ id: notebook.id, label: `${scope} / ${notebook.name}`, scope });
      }
    };

    try {
      const personal = await api.getNotebooks("personal");
      add(personal, t("folderSyncUi.scope.personal"));
    } catch {
      try { add(await api.getNotebooks(), t("folderSyncUi.scope.current")); } catch { /* ignore */ }
    }
    try {
      const workspaces = await api.getWorkspaces();
      for (const workspace of workspaces) {
        try { add(await api.getNotebooks(workspace.id), workspace.name); } catch { /* one inaccessible workspace must not block others */ }
      }
    } catch { /* workspace list is optional */ }
    setNotebookOptions(options);
  }, [t]);

  const reload = useCallback(async () => {
    setLoading(true);
    await Promise.all([loadConfigs(), loadNotebookOptions()]);
    setLoading(false);
  }, [loadConfigs, loadNotebookOptions]);

  useEffect(() => { void reload(); }, [reload]);

  const selectFolder = async () => {
    const bridge = getFolderSync();
    if (!bridge) return;
    if (!notebookOptions.length) {
      toast.error(t("folderSyncUi.toast.noWritableNotebook"));
      return;
    }
    const selected = await bridge.selectFolder();
    if (selected.cancelled || !selected.path) return;
    if (configs.some((config) => config.folderPath === selected.path)) {
      toast.error(t("folderSyncUi.toast.alreadyConfigured"));
      return;
    }

    setBusyKey("create");
    try {
      const result = await bridge.saveConfig({
        folderPath: selected.path,
        targetNotebookId: notebookOptions[0].id,
        includeSubfolders: true,
        fileTypes: [".md", ".txt", ".html", ".pdf", ".docx"],
        enabled: false,
        intervalMinutes: null,
      });
      if (!result.ok) throw new Error((result as any).error || "创建同步配置失败");
      const preferences = getFolderSyncPreferences(result.config.folderId, result.config as any);
      await pushFolderSyncPreferences(bridge, result.config.folderId, preferences);
      await loadConfigs();
      toast.success(t("folderSyncUi.toast.created"));
    } catch (error: any) {
      toast.error(error?.message || t("folderSyncUi.toast.createFailed"));
    } finally {
      setBusyKey(null);
    }
  };

  const runNow = async (folderId: string) => {
    setBusyKey(`run:${folderId}`);
    try {
      const result = await runFolderSyncOnce(folderId, { reason: "manual" });
      if (result.scanResult?.ok) setLastScanResults((current) => ({ ...current, [folderId]: result.scanResult! }));
      if (!result.ok) throw new Error(result.error || "同步失败");
      const message = t("folderSyncUi.toast.syncDone", {
        imported: result.imported,
        updated: result.updated,
        deleted: result.deleted,
        detached: result.detached,
        skipped: result.skipped,
        conflicts: result.conflicts,
        failed: result.failed,
      });
      if (result.conflicts || result.failed) toast.warning(message);
      else toast.success(message);
      await loadConfigs();
    } catch (error: any) {
      toast.error(error?.message || t("folderSyncUi.toast.syncFailed"));
    } finally {
      setBusyKey(null);
    }
  };

  const save = async (folderId: string, basic: Partial<FolderSyncConfig>, preferences: FolderSyncPreferences) => {
    const bridge = getFolderSync();
    if (!bridge) return;
    setBusyKey(`save:${folderId}`);
    try {
      const result = await bridge.saveConfig({ folderId, ...basic });
      if (!result.ok) throw new Error((result as any).error || "保存失败");
      await pushFolderSyncPreferences(bridge, folderId, preferences);
      await loadConfigs();
      toast.success(t("folderSyncUi.toast.saved"));
    } catch (error: any) {
      toast.error(error?.message || t("folderSyncUi.toast.saveFailed"));
      throw error;
    } finally {
      setBusyKey(null);
    }
  };

  const remove = async (folderId: string) => {
    if (!await confirm({ title: t("folderSyncUi.confirmRemove.title"), description: t("folderSyncUi.confirmRemove.description"), danger: true })) return;
    const bridge = getFolderSync();
    if (!bridge) return;
    setBusyKey(`remove:${folderId}`);
    try {
      await bridge.removeConfig(folderId);
      await loadConfigs();
      toast.success(t("folderSyncUi.toast.removed"));
    } finally {
      setBusyKey(null);
    }
  };

  if (!isDesktop()) {
    return (
      <div className="flex flex-col items-center justify-center py-14 text-center text-tx-tertiary">
        <FolderSync size={34} className="mb-3 opacity-40" />
        <p className="text-sm font-medium text-tx-secondary">{t("folderSyncUi.desktopOnly.title")}</p>
        <p className="mt-1 text-xs">{t("folderSyncUi.desktopOnly.body")}</p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <FolderSync size={18} className="text-accent-primary" />
            <h3 className="text-lg font-bold text-tx-primary">{t("folderSyncUi.title")}</h3>
          </div>
          <p className="mt-1 max-w-2xl text-sm leading-6 text-tx-tertiary">{t("folderSyncUi.description")}</p>
        </div>
        <button type="button" onClick={selectFolder} disabled={busyKey === "create"} className="flex shrink-0 items-center justify-center gap-2 rounded-xl bg-accent-primary px-4 py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50">
          {busyKey === "create" ? <Loader2 size={15} className="animate-spin" /> : <Plus size={15} />}{t("folderSyncUi.addFolder")}
        </button>
      </div>

      <div className="rounded-xl border border-sky-500/20 bg-sky-500/5 p-3 text-xs leading-5 text-sky-700 dark:text-sky-300">
        {t("folderSyncUi.securityNote")}
      </div>

      {loading ? (
        <div className="flex items-center gap-2 py-10 text-sm text-tx-tertiary"><Loader2 size={16} className="animate-spin" />{t("folderSyncUi.loading")}</div>
      ) : configs.length === 0 ? (
        <div className="flex flex-col items-center rounded-2xl border border-dashed border-app-border py-12 text-center">
          <FolderOpen size={30} className="mb-3 text-tx-tertiary opacity-40" />
          <p className="text-sm font-medium text-tx-secondary">{t("folderSyncUi.emptyTitle")}</p>
          <p className="mt-1 text-xs text-tx-tertiary">{t("folderSyncUi.emptyBody")}</p>
        </div>
      ) : (
        <div className="space-y-3">
          {configs.map((config) => (
            <ConfigCard
              key={config.folderId}
              config={config}
              notebookOptions={notebookOptions}
              busy={busyKey?.includes(config.folderId) === true}
              scanResult={lastScanResults[config.folderId] || null}
              onRun={() => runNow(config.folderId)}
              onRemove={() => remove(config.folderId)}
              onSave={(basic, preferences) => save(config.folderId, basic, preferences)}
              onOpenNote={(noteId) => window.dispatchEvent(new CustomEvent("baseforge:open-note", { detail: { noteId } }))}
            />
          ))}
        </div>
      )}
    </div>
  );
}
