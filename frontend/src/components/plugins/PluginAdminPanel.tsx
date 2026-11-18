/**
 * 插件中心的全局能力分区（仅管理员）
 * ---------------------------------------------------------------------------
 * 原先是单个「管理」分组面板；按最新信息架构拆成几块，供工作区分组组合：
 * - usePluginUpdateCheck + PluginUpdatesResult：「检查更新」触发与结果区
 *   （触发按钮挂在主区「管理」分组的社区插件区头部，结果也展示在该分区内）；
 * - PluginPackageInstallSection：「安装插件包」按钮 + 安装确认弹窗（同上，社区插件区头部）；
 * - PluginConfigPanel：「执行边界」「Registry 来源与国内镜像」「开发者模式」
 *   等配置类内容（挂在主区「配置」分组）。
 * 单插件的配置（设置项/连接/Actions）在插件详情页的「设置与运行」分区，不在这里。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import JSZip from "jszip";
import { Code2, Loader2, PackagePlus, ShieldCheck } from "lucide-react";
import {
  pluginApi,
  type PluginUpdate,
  type RegistrySource,
} from "@/lib/pluginApi";
import { getPluginRuntimePresentation } from "@/lib/pluginRuntimePresentation";
import { alert, confirm } from "@/components/ui/confirm";
import { PluginRuntimePolicySettings } from "@/components/settings/plugins/PluginRuntimePolicySettings";
import { ExternalHostList } from "@/components/plugins/ExternalHostList";

type PendingManifest = {
  id?: string;
  name?: string;
  version?: string;
  runtime?: string;
  executionMode?: string;
  permissions?: string[];
  permissionConfig?: { externalFetchHosts?: string[] };
};

type PendingPackage = { file: File; manifest: PendingManifest; nodeRuntimeConfirmationRequired: boolean };

const FIELD = "w-full rounded-md border border-app-border bg-transparent px-2 py-1.5 text-xs text-tx-primary";
const BUTTON = "rounded-md border border-app-border bg-app-surface px-2.5 py-1 text-[11.5px] text-tx-primary transition-colors hover:bg-app-hover disabled:opacity-50";

function Panel({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <div
      className="mt-2.5 rounded-[10px] border border-app-border bg-app-surface p-3.5"
      data-plugin-admin-panel={title}
    >
      <h3 className="text-[12.5px] font-semibold text-tx-primary">{title}</h3>
      {description && <p className="mt-1 text-[11px] leading-relaxed text-tx-tertiary">{description}</p>}
      {children}
    </div>
  );
}

// 值为 securitySettingsUi 命名空间下的 i18n key，由渲染处 t() 取译文
const PERMISSION_LABELS: Record<string, string> = {
  "notes:read": "pluginPermNotesRead", "notes:write": "pluginPermNotesWrite",
  "notebooks:read": "pluginPermNotebooksRead", "notebooks:write": "pluginPermNotebooksWrite",
  "tags:read": "pluginPermTagsRead", "tags:write": "pluginPermTagsWrite",
  "tasks:read": "pluginPermTasksRead", "tasks:write": "pluginPermTasksWrite",
  "attachments:read": "pluginPermAttachmentsRead", "attachments:write": "pluginPermAttachmentsWrite",
  "plugin-storage:read": "pluginPermStorageRead", "plugin-storage:write": "pluginPermStorageWrite",
  "capture:write": "pluginPermCaptureWrite",
  "external:fetch": "pluginPermExternalFetch", "secrets:use": "pluginPermSecretsUse",
  "mindmaps:read": "pluginPermMindmapsRead", "mindmaps:write": "pluginPermMindmapsWrite",
};

/**
 * 「检查更新」触发逻辑：签名 Registry 的版本比对，管理员人工确认权限/Runtime 变化。
 * 状态上提给调用方，让触发按钮（社区插件区头部）与结果区（同分区内）共享。
 */
export function usePluginUpdateCheck() {
  const { t } = useTranslation();
  const [updates, setUpdates] = useState<PluginUpdate[] | null>(null);
  const [updateSource, setUpdateSource] = useState("official-v2");
  const [checking, setChecking] = useState(false);

  const check = useCallback(async () => {
    setChecking(true);
    try {
      setUpdates(await pluginApi.checkUpdates(updateSource));
    } catch (error) {
      void alert({ title: t("securitySettingsUi.pluginCheckUpdateFailed"), description: error instanceof Error ? error.message : String(error) });
    } finally {
      setChecking(false);
    }
  }, [updateSource, t]);

  return { updates, updateSource, setUpdateSource, checking, check };
}

/** 「检查更新」结果区：仅在检查过一次后显示；可改更新源后再次点「检查更新」复核 */
export function PluginUpdatesResult({ updates, updateSource, onSourceChange }: {
  updates: PluginUpdate[] | null;
  updateSource: string;
  onSourceChange: (value: string) => void;
}) {
  const { t } = useTranslation();
  if (updates === null) return null;
  return (
    <div className="rounded-[10px] border border-app-border bg-app-surface px-3 py-2.5" data-plugin-updates-result>
      <label className="flex items-center gap-2 text-[11px] text-tx-tertiary">
        {t("securitySettingsUi.pluginUpdateSource")}
        <input
          value={updateSource}
          onChange={(event) => onSourceChange(event.target.value)}
          placeholder="V2 Registry Source ID"
          className={`${FIELD} max-w-56`}
        />
      </label>
      {updates.length ? (
        <div className="mt-2 space-y-1.5">
          {updates.map((update) => (
            <div key={update.pluginId} className="rounded-md border border-app-border/60 bg-app-bg px-2.5 py-2 text-[11px] text-tx-secondary">
              <div className="font-mono text-tx-primary">{update.pluginId}</div>
              <div className="mt-0.5">{update.currentVersion} → {update.availableVersion}</div>
              {update.permissionDiff.added.length > 0 && (
                <div className="mt-0.5 text-amber-600">{t("securitySettingsUi.pluginUpdatesAddedPermissions", { list: update.permissionDiff.added.join("、") })}</div>
              )}
              <div className="mt-0.5 text-tx-tertiary">{update.confirmationRequired ? t("securitySettingsUi.pluginUpdatesNeedConfirm") : t("securitySettingsUi.pluginUpdatesAutoEligible")}</div>
            </div>
          ))}
        </div>
      ) : (
        <p className="mt-2 text-[11px] text-tx-tertiary">{t("securitySettingsUi.pluginUpdatesNone")}</p>
      )}
    </div>
  );
}

/** 「安装插件包」紧凑操作：按钮 + 安装确认弹窗（挂在社区插件区头部，与市场安装走同一套校验） */
export function PluginPackageInstallSection({ onInstalled }: {
  /** 安装成功后的回调：刷新工作区列表并跳到「管理」列表 */
  onInstalled: () => Promise<void>;
}) {
  const [pending, setPending] = useState<PendingPackage | null>(null);
  const [installing, setInstalling] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const { t } = useTranslation();

  const choosePackage = async (file?: File) => {
    if (!file) return;
    try {
      const zip = await JSZip.loadAsync(file);
      const manifestFile = zip.file("manifest.json");
      if (!manifestFile) throw new Error("插件包缺少 manifest.json");
      setPending({
        file,
        manifest: JSON.parse(await manifestFile.async("string")) as PendingManifest,
        nodeRuntimeConfirmationRequired: false,
      });
    } catch (error) {
      void alert({ title: t("securitySettingsUi.pluginPackageUnreadable"), description: error instanceof Error ? error.message : String(error) });
    }
  };

  const install = async () => {
    if (!pending) return;
    setInstalling(true);
    try {
      await pluginApi.install(pending.file, pending.nodeRuntimeConfirmationRequired);
      setPending(null);
      if (inputRef.current) inputRef.current.value = "";
      await onInstalled();
    } catch (error) {
      const coded = error as Error & { code?: string; confirmNodeRuntimeAllowed?: boolean };
      if (coded.code === "PLUGIN_NODE_RUNTIME_CONFIRMATION_REQUIRED" && coded.confirmNodeRuntimeAllowed) {
        setPending((current) => (current ? { ...current, nodeRuntimeConfirmationRequired: true } : current));
      } else {
        void alert({ title: t("securitySettingsUi.pluginInstallFailed"), description: coded.message || String(error) });
      }
    } finally {
      setInstalling(false);
    }
  };

  const pendingRuntime = pending ? getPluginRuntimePresentation(pending.manifest) : null;

  return (
    <>
      <div className="inline-flex shrink-0">
        <input
          ref={inputRef}
          type="file"
          accept=".baseforge-plugin"
          className="hidden"
          onChange={(event) => void choosePackage(event.target.files?.[0])}
        />
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-app-border bg-transparent px-3 text-xs text-tx-primary transition-colors hover:bg-app-hover"
        >
          <PackagePlus size={14} />{t("securitySettingsUi.pluginInstallPackage")}
        </button>
      </div>

      {pending && pendingRuntime && (
        <div className="fixed inset-0 z-[10001] flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-lg space-y-4 rounded-2xl bg-app-surface p-5 shadow-2xl">
            <div>
              <h3 className="text-lg font-bold text-tx-primary">{t("securitySettingsUi.pluginInstallDialogTitle", { name: pending.manifest.name || t("securitySettingsUi.pluginCommunityFallback") })}</h3>
              <p className="mt-1 font-mono text-xs text-tx-tertiary">{pending.manifest.id} · v{pending.manifest.version}</p>
            </div>
            {pendingRuntime.declarative ? (
              <div className="rounded-lg border border-emerald-200/70 bg-emerald-50 p-3 text-sm text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/20 dark:text-emerald-300">
                <div className="flex gap-2">
                  <ShieldCheck className="mt-0.5 shrink-0" size={16} />
                  <span>{t("securitySettingsUi.pluginInstallDeclarativeNotice")}</span>
                </div>
              </div>
            ) : (
              <div className="rounded-lg border border-amber-300/60 bg-amber-50 p-3 text-sm text-amber-800 dark:bg-amber-950/20 dark:text-amber-300">
                <span>
                  {pending.nodeRuntimeConfirmationRequired
                    ? t("securitySettingsUi.pluginInstallNodeRiskNotice")
                    : t("securitySettingsUi.pluginInstallCommunityNotice")}
                </span>
              </div>
            )}
            <div>
              <h4 className="mb-2 text-sm font-semibold text-tx-primary">{t("securitySettingsUi.pluginPermBoundary")}</h4>
              <ul className="space-y-1 text-sm text-tx-secondary">
                {pending.manifest.permissions?.length ? pending.manifest.permissions.map((permission) => (
                  <li key={permission}>✓ {PERMISSION_LABELS[permission] ? t(`securitySettingsUi.${PERMISSION_LABELS[permission]}`) : permission}</li>
                )) : (
                  <li className="text-tx-tertiary">
                    {pendingRuntime.declarative ? t("securitySettingsUi.pluginPermDeclarativeNone") : t("securitySettingsUi.pluginPermNone")}
                  </li>
                )}
              </ul>
              {/* external:fetch 的具体域名来自 manifest.permissionConfig.externalFetchHosts */}
              <ExternalHostList
                hosts={pending.manifest.permissionConfig?.externalFetchHosts || []}
                className="mt-2 pl-0"
              />
            </div>
            <p className="text-xs text-tx-tertiary">
              {pendingRuntime.declarative
                ? t("securitySettingsUi.pluginInstallFooterDeclarative")
                : pending.nodeRuntimeConfirmationRequired
                  ? t("securitySettingsUi.pluginInstallFooterNodeConfirm")
                  : t("securitySettingsUi.pluginInstallFooterDefault")}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => { setPending(null); if (inputRef.current) inputRef.current.value = ""; }}
                className={BUTTON}
              >
                {t("common.cancel")}
              </button>
              <button
                type="button"
                disabled={installing}
                onClick={() => void install()}
                className="rounded-md bg-accent-primary px-3 py-2 text-sm text-white disabled:opacity-50"
              >
                {installing
                  ? t("securitySettingsUi.pluginInstallVerifying")
                  : pendingRuntime.declarative
                    ? t("securitySettingsUi.pluginInstallDeclarativeButton")
                    : pending.nodeRuntimeConfirmationRequired
                      ? t("securitySettingsUi.pluginInstallNodeConfirmButton")
                      : t("securitySettingsUi.pluginInstallContinueButton")}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

/** 「配置」分组面板：执行边界、Registry 来源与国内镜像、开发者模式（仅管理员） */
export function PluginConfigPanel({ isAdmin, onInstalled }: {
  isAdmin: boolean;
  /** 开发插件加载成功后的回调：刷新工作区列表并跳到「管理」列表 */
  onInstalled: () => Promise<void>;
}) {
  const [sources, setSources] = useState<RegistrySource[]>([]);
  const [newSourceName, setNewSourceName] = useState("");
  const [newSourceUrl, setNewSourceUrl] = useState("");
  const [newSourceKeyId, setNewSourceKeyId] = useState("");
  const [newSourcePublicKey, setNewSourcePublicKey] = useState("");
  const [developerMode, setDeveloperMode] = useState(false);
  const [developerModeAvailable, setDeveloperModeAvailable] = useState(false);
  const [devDirectory, setDevDirectory] = useState("");
  const [busy, setBusy] = useState(false);
  const { t } = useTranslation();

  useEffect(() => {
    void pluginApi.registrySources().then(setSources).catch(() => setSources([]));
    void pluginApi.getDeveloperMode()
      .then((value) => { setDeveloperMode(value.enabled); setDeveloperModeAvailable(value.available); })
      .catch(() => undefined);
  }, []);

  if (!isAdmin) {
    return (
      <div className="mt-2.5 flex flex-col items-center justify-center rounded-[10px] border border-app-border bg-app-surface px-4 py-12 text-center">
        <span className="mb-2.5 flex h-9 w-9 items-center justify-center rounded-full bg-app-hover text-tx-tertiary">
          <ShieldCheck size={17} />
        </span>
        <p className="text-[12.5px] text-tx-primary">{t("securitySettingsUi.pluginConfigAdminOnly")}</p>
        <p className="mt-1 text-[11px] text-tx-tertiary">{t("securitySettingsUi.pluginConfigAdminOnlyDesc")}</p>
      </div>
    );
  }

  const loadDevelopment = async () => {
    setBusy(true);
    try {
      try {
        await pluginApi.loadDevelopment(devDirectory);
      } catch (error) {
        const coded = error as Error & { code?: string; confirmNodeRuntimeAllowed?: boolean };
        if (coded.code !== "PLUGIN_NODE_RUNTIME_CONFIRMATION_REQUIRED" || !coded.confirmNodeRuntimeAllowed) throw error;
        const confirmed = await confirm({
          title: t("securitySettingsUi.pluginDevTrustTitle"),
          description: t("securitySettingsUi.pluginDevTrustDesc"),
          confirmText: t("securitySettingsUi.pluginDevTrustConfirm"),
          danger: true,
        });
        if (!confirmed) return;
        await pluginApi.loadDevelopment(devDirectory, true);
      }
      await onInstalled();
    } catch (error) {
      void alert({ title: t("securitySettingsUi.pluginDevLoadFailed"), description: error instanceof Error ? error.message : String(error) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <Panel title={t("securitySettingsUi.pluginExecBoundary")}>
        <div className="mt-3">
          <PluginRuntimePolicySettings />
        </div>
      </Panel>

      <Panel
        title={t("securitySettingsUi.pluginRegistrySources")}
        description={t("securitySettingsUi.pluginRegistrySourcesDesc")}
      >
        <div className="mt-3 space-y-1">
          {sources.map((source) => (
            <div key={source.id} className="rounded bg-app-hover px-2 py-1.5 text-[11px] text-tx-secondary">
              <div className="truncate">{source.name} · {source.indexUrl}</div>
              <div className="mt-0.5 text-tx-tertiary">
                {source.official ? t("securitySettingsUi.pluginRegistryBuiltInTrust") : `Pinned key: ${source.registryKeyId}`}
              </div>
            </div>
          ))}
        </div>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          <input value={newSourceName} onChange={(event) => setNewSourceName(event.target.value)} placeholder={t("securitySettingsUi.pluginMirrorNamePlaceholder")} className={FIELD} />
          <input value={newSourceUrl} onChange={(event) => setNewSourceUrl(event.target.value)} placeholder="https://mirror.example/v2/index.json" className={FIELD} />
          <input value={newSourceKeyId} onChange={(event) => setNewSourceKeyId(event.target.value)} placeholder="Registry Key ID" className={FIELD} />
          <textarea
            value={newSourcePublicKey}
            onChange={(event) => setNewSourcePublicKey(event.target.value)}
            placeholder="-----BEGIN PUBLIC KEY-----"
            className="min-h-20 rounded-md border border-app-border bg-transparent px-2 py-1.5 font-mono text-xs text-tx-primary"
          />
        </div>
        <button
          type="button"
          className={`mt-2 ${BUTTON}`}
          onClick={async () => {
            const id = `mirror-${Date.now().toString(36)}`;
            const updated = await pluginApi.setRegistrySource({
              id,
              name: newSourceName || "Custom Registry",
              indexUrl: newSourceUrl,
              registryKeyId: newSourceKeyId,
              registryPublicKey: newSourcePublicKey,
            });
            setSources(updated);
            setNewSourceName("");
            setNewSourceUrl("");
            setNewSourceKeyId("");
            setNewSourcePublicKey("");
          }}
        >
          {t("securitySettingsUi.pluginAddCustomSource")}
        </button>
      </Panel>

      <Panel title={t("securitySettingsUi.pluginDeveloperMode")} description={t("securitySettingsUi.pluginDeveloperModeDesc")}>
        {developerModeAvailable ? (
          <>
            <label className="mt-3 flex items-center justify-between gap-3 text-xs text-tx-secondary">
              <span className="inline-flex items-center gap-1.5"><Code2 size={13} />{t("securitySettingsUi.pluginDevLoadToggle")}</span>
              <input
                type="checkbox"
                checked={developerMode}
                onChange={async (event) => {
                  const enabled = event.target.checked;
                  await pluginApi.setDeveloperMode(enabled);
                  setDeveloperMode(enabled);
                }}
              />
            </label>
            {developerMode && (
              <div className="mt-2 flex gap-2">
                <input
                  value={devDirectory}
                  onChange={(event) => setDevDirectory(event.target.value)}
                  placeholder="D:\\Projects\\my-plugin"
                  className={FIELD}
                />
                <button type="button" disabled={busy || !devDirectory.trim()} onClick={() => void loadDevelopment()} className={`shrink-0 ${BUTTON}`}>
                  {busy ? <Loader2 size={13} className="animate-spin" /> : "Validate & Load"}
                </button>
              </div>
            )}
          </>
        ) : (
          <p className="mt-3 text-xs text-tx-tertiary">{t("securitySettingsUi.pluginDevModeUnavailable")}</p>
        )}
      </Panel>
    </div>
  );
}
