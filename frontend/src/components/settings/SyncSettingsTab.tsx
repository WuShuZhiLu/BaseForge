/**
 * 同步设置 Tab 容器（Phase 7 接线）。
 *
 * 把「同步设置」与「冲突中心」组合成设置页的一个入口。
 * 单独拆一个容器而不是直接塞进 SettingsModal，原因：
 * - deviceId 需要在两个子组件间共享（冲突解决要标记是哪台设备的选择）；
 * - Sync V2 关闭时整个区域都不该渲染，判定逻辑集中在这里更清楚；
 * - SettingsModal 已经很长，不该继续堆同步相关状态。
 */

import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Capacitor } from "@capacitor/core";
import { AlertTriangle, CheckCircle2, Download, FolderInput, Loader2 } from "lucide-react";

import { ConflictCenter } from "@/components/settings/ConflictCenter";
import { SyncSettingsPanel } from "@/components/settings/SyncSettingsPanel";
import ServerConnectionSettings from "@/components/settings/ServerConnectionSettings";
import {
  SyncV2DisabledError,
  fetchSyncDiagnostics,
  copySyncScopeToPersonal,
  exportSyncScope,
  fetchSyncScopes,
  type SyncScopeStatus,
} from "@/lib/syncLocalApi";
import {
  getAppInfo,
  getLiteMigrationProgress,
  startLiteMigration,
  type LiteMigrationProgress,
} from "@/lib/desktopBridge";
import { getServerUrl } from "@/lib/api";
import { getAccessToken } from "@/lib/authSession";
import { isAndroidNativeRuntime } from "@/lib/mobileLocalMode";
import MobileSyncSettings from "./MobileSyncSettings";

export default function SyncSettingsTab() {
  return <SyncSettingsContent mobile={isAndroidNativeRuntime()} />;
}

function SyncSettingsContent({ mobile }: { mobile: boolean }) {
  const { t } = useTranslation();
  const [deviceId, setDeviceId] = useState<string | null>(null);
  const [disabled, setDisabled] = useState(false);
  const [browserServer, setBrowserServer] = useState(false);
  const [checkingRuntime, setCheckingRuntime] = useState(!mobile);
  const [reloadKey, setReloadKey] = useState(0);
  const [legacyLite, setLegacyLite] = useState(false);
  const [migration, setMigration] = useState<LiteMigrationProgress | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const appInfo = await getAppInfo();
        if (!mobile && !appInfo && !Capacitor.isNativePlatform()) {
          if (!cancelled) setBrowserServer(true);
          return;
        }
        const completedThisSession = sessionStorage.getItem("baseforge-lite-migration-complete-this-session") === "1";
        if (appInfo?.mode === "lite" && (appInfo.runtime !== "local" || completedThisSession)) {
          const result = await getLiteMigrationProgress();
          if (!cancelled) {
            setLegacyLite(true);
            setMigration(result.progress || { stage:"pending" });
          }
          return;
        }
        const diag = await fetchSyncDiagnostics();
        if (!cancelled) setDeviceId(diag.deviceId ?? null);
      } catch (error) {
        // Flag 关闭是默认状态，不是错误：安静地不渲染同步 UI。
        if (!cancelled && error instanceof SyncV2DisabledError) setDisabled(true);
      } finally {
        if (!cancelled) setCheckingRuntime(false);
      }
    })();
    return () => { cancelled = true; };
  }, [reloadKey, mobile]);

  if (checkingRuntime) return <p className="text-sm text-muted-foreground">{t("securitySettingsUi.syncReading")}</p>;
  if (browserServer) return <p className="text-sm text-muted-foreground">
    {t("securitySettingsUi.syncBrowserDirect")}
  </p>;

  if (legacyLite) {
    return <LiteMigrationWizard progress={migration} onProgress={setMigration} />;
  }

  if (disabled) {
    return (
      <div className="space-y-8">
        <ServerConnectionSettings />
        <p className="text-sm text-muted-foreground">{t("securitySettingsUi.syncDisabledNote")}</p>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <ServerConnectionSettings />
      {mobile ? <MobileSyncSettings /> : <SyncSettingsPanel />}
      <WorkspaceScopePanel />
      {/* 冲突解决后刷新 deviceId 与诊断，避免显示已处理的冲突数 */}
      <ConflictCenter
        deviceId={deviceId}
        onResolved={() => setReloadKey((n) => n + 1)}
      />
    </div>
  );
}

// 值为 securitySettingsUi 命名空间下的 i18n key，由渲染处 t() 取译文
const MIGRATION_LABEL: Record<LiteMigrationProgress["stage"], string> = {
  pending:"migrationPending",auth_required:"migrationAuthRequired",preparing:"migrationPreparing",
  downloading:"migrationDownloading",applying:"migrationApplying",attachments:"migrationAttachments",
  verifying:"migrationVerifying",switching:"migrationSwitching",complete:"migrationComplete",failed:"migrationFailed",
};

function LiteMigrationWizard({progress,onProgress}:{
  progress: LiteMigrationProgress | null;
  onProgress: (value:LiteMigrationProgress) => void;
}) {
  const { t } = useTranslation();
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState<string|null>(null);
  const stage = progress?.stage || "pending";
  const running = busy || ["preparing","downloading","applying","attachments","verifying","switching"].includes(stage);

  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(async () => {
      const result = await getLiteMigrationProgress();
      if (result.progress) onProgress(result.progress);
    },1500);
    return () => window.clearInterval(timer);
  },[running,onProgress]);

  const start = async () => {
    const token = getAccessToken();
    if (!token) { setError(t("securitySettingsUi.migrationNeedLogin")); return; }
    setBusy(true);setError(null);
    try {
      const result = await startLiteMigration(getServerUrl(),token);
      if (result.progress) onProgress(result.progress);
      if (result.progress?.stage === "complete") {
        sessionStorage.setItem("baseforge-lite-migration-complete-this-session","1");
      }
      if (!result.ok) setError(result.progress?.error || result.error || t("securitySettingsUi.migrationIncomplete"));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally { setBusy(false); }
  };

  return <section className="space-y-4 rounded-lg border p-4">
    <div>
      <h3 className="font-medium">{t("securitySettingsUi.migrationTitle")}</h3>
      <p className="mt-1 text-sm text-muted-foreground">
        {t("securitySettingsUi.migrationDesc")}
      </p>
    </div>
    <div className="rounded-md bg-muted/50 p-3 text-sm">
      <div className="flex items-center gap-2">
        {stage === "complete" ? <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          : running ? <Loader2 className="h-4 w-4 animate-spin" />
            : <AlertTriangle className="h-4 w-4 text-amber-600" />}
        <span>{t(`securitySettingsUi.${MIGRATION_LABEL[stage]}`)}</span>
      </div>
      {progress ? <p className="mt-2 text-xs text-muted-foreground">
        {t("securitySettingsUi.migrationProgress", { downloaded: progress.downloaded || 0, applied: progress.applied || 0 })}
        {stage === "attachments" ? t("securitySettingsUi.migrationAttachmentsProgress", { done: progress.attachmentsDone || 0, pending: progress.attachmentsPending || 0 }) : ""}
      </p> : null}
    </div>
    {(error || progress?.error) ? <p className="text-sm text-destructive">{error || progress?.error}</p> : null}
    {stage === "complete" ? <p className="text-sm text-emerald-700">{t("securitySettingsUi.migrationCompleteNote")}</p>
      : <button type="button" disabled={running} onClick={() => { void start(); }}
          className="inline-flex items-center gap-2 rounded-md bg-primary px-3 py-2 text-sm text-primary-foreground disabled:opacity-50">
          {running ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          {stage === "failed" || stage === "auth_required" ? t("securitySettingsUi.migrationRetry") : t("securitySettingsUi.migrationStart")}
        </button>}
  </section>;
}

function WorkspaceScopePanel() {
  const { t } = useTranslation();
  const [items, setItems] = useState<SyncScopeStatus[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      setItems((await fetchSyncScopes()).items.filter((item) => item.workspaceId));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void reload(); }, [reload]);

  const download = async (scope: SyncScopeStatus) => {
    setBusy(scope.scopeKey);
    setError(null);
    try {
      const payload = await exportSyncScope(scope.scopeKey);
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `baseforge-${scope.workspaceName || scope.workspaceId}-recovery.json`;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy(null);
    }
  };

  const copy = async (scope: SyncScopeStatus) => {
    setBusy(scope.scopeKey);
    setError(null);
    try {
      await copySyncScopeToPersonal(scope.scopeKey);
      await reload();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy(null);
    }
  };

  if (loading) {
    return <div className="flex items-center gap-2 text-xs text-muted-foreground">
      <Loader2 className="h-3.5 w-3.5 animate-spin" />{t("securitySettingsUi.syncScopeLoading")}
    </div>;
  }
  if (items.length === 0) return null;

  return (
    <section className="space-y-3">
      <h3 className="text-sm font-medium">{t("securitySettingsUi.syncWorkspaceTitle")}</h3>
      <div className="space-y-2">
        {items.map((scope) => (
          <div key={scope.scopeKey} className="rounded-md border p-3 text-xs">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-medium">{scope.workspaceName || scope.workspaceId}</p>
                <p className="mt-1 text-muted-foreground">
                  {scope.role || t("securitySettingsUi.syncRoleMember")} · {t("securitySettingsUi.syncPendingMutations", { num: scope.pendingMutations })} · {t("securitySettingsUi.syncConflicts", { num: scope.conflictCount })}
                </p>
              </div>
              <span className={scope.accessStatus === "access_revoked"
                ? "text-destructive"
                : scope.accessStatus === "replan_required"
                  ? "text-amber-600"
                  : "text-emerald-600"}
              >
                {scope.accessStatus === "access_revoked" ? t("securitySettingsUi.syncAccessRevoked")
                  : scope.accessStatus === "replan_required" ? t("securitySettingsUi.syncReplanning") : t("securitySettingsUi.syncing")}
              </span>
            </div>
            {scope.accessStatus === "access_revoked" ? (
              <div className="mt-3 space-y-2">
                <p className="flex gap-2 text-muted-foreground">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                  {t("securitySettingsUi.syncRevokedNote")}
                </p>
                <div className="flex flex-wrap gap-2">
                  <button type="button" disabled={busy === scope.scopeKey}
                    onClick={() => { void download(scope); }}
                    className="inline-flex items-center gap-1 rounded border px-2 py-1 hover:bg-accent disabled:opacity-50">
                    <Download className="h-3.5 w-3.5" />{t("securitySettingsUi.syncExportCopy")}
                  </button>
                  <button type="button" disabled={busy === scope.scopeKey}
                    onClick={() => { void copy(scope); }}
                    className="inline-flex items-center gap-1 rounded border px-2 py-1 hover:bg-accent disabled:opacity-50">
                    <FolderInput className="h-3.5 w-3.5" />{t("securitySettingsUi.syncCopyToPersonal")}
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        ))}
      </div>
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
    </section>
  );
}
