import React, { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { AlertTriangle, Database, Loader2, Power, RefreshCw, ShieldCheck } from "lucide-react";
import OriginalAISettingsPanel from "./AISettingsPanel";
import EmbeddingSettingsPanel from "./EmbeddingSettingsPanel";
import { getReliableAIStatus, setReliableAIEnabled, type ReliableStatus } from "@/lib/aiReliable";
import { cn } from "@/lib/utils";

export default function AISettingsReliabilityShell() {
  const { t } = useTranslation();
  const [status, setStatus] = useState<ReliableStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const refresh = useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setError("");
    }
    try {
      setStatus(await getReliableAIStatus());
    } catch (reason) {
      if (!silent) setError((reason as Error)?.message || t("securitySettingsUi.reliableStatusLoadFailed"));
    } finally {
      if (!silent) setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void refresh();
    const handleSettingsChanged = () => void refresh();
    window.addEventListener("baseforge:ai-settings-changed", handleSettingsChanged);
    window.addEventListener("baseforge:ai-profiles-changed", handleSettingsChanged);
    return () => {
      window.removeEventListener("baseforge:ai-settings-changed", handleSettingsChanged);
      window.removeEventListener("baseforge:ai-profiles-changed", handleSettingsChanged);
    };
  }, [refresh]);

  const queuedJobs = (status?.index.pending || 0) + (status?.index.processing || 0);
  useEffect(() => {
    if (queuedJobs <= 0) return;
    const timer = window.setInterval(() => void refresh(true), 5_000);
    return () => window.clearInterval(timer);
  }, [queuedJobs, refresh]);

  const vectorEngineText = loading
    ? t("securitySettingsUi.reliableReading")
    : !status?.index.configured
      ? t("securitySettingsUi.reliableNotConfigured")
      : status.index.vectorAvailable
        ? status.index.vectorDimension
          ? t("securitySettingsUi.reliableVectorReady", { dimension: status.index.vectorDimension })
          : t("securitySettingsUi.reliableVectorReadyNoDim")
        : queuedJobs > 0
          ? t("securitySettingsUi.reliableVectorInitializing", { num: queuedJobs })
          : status.index.failed > 0
            ? t("securitySettingsUi.reliableVectorFailed", { num: status.index.failed })
            : t("securitySettingsUi.reliableKeywordOnly");
  const vectorEngineTone = status?.index.vectorAvailable
    ? "text-emerald-600 dark:text-emerald-400"
    : queuedJobs > 0
      ? "text-blue-600 dark:text-blue-400"
      : status?.index.failed
        ? "text-red-600 dark:text-red-400"
        : "text-amber-600 dark:text-amber-400";

  const toggle = async () => {
    if (!status || saving) return;
    setSaving(true);
    setError("");
    try {
      const next = await setReliableAIEnabled(!status.enabled);
      setStatus(next);
      window.dispatchEvent(new CustomEvent("baseforge:ai-manual-enabled-changed", {
        detail: { enabled: next.enabled },
      }));
    } catch (reason) {
      setError((reason as Error)?.message || t("securitySettingsUi.reliableToggleFailed"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <section className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex flex-wrap items-start gap-3">
          <div className={cn(
            "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl",
            status?.enabled
              ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
              : "bg-zinc-500/10 text-zinc-500",
          )}>
            <Power size={19} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{t("securitySettingsUi.reliableTitle")}</h3>
              {status && (
                <span className={cn(
                  "rounded-full px-2 py-0.5 text-[11px] font-medium",
                  status.enabled
                    ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                    : "bg-zinc-500/10 text-zinc-500",
                )}>
                  {status.enabled ? t("securitySettingsUi.reliableEnabled") : t("securitySettingsUi.reliableDisabled")}
                </span>
              )}
            </div>
            <p className="mt-1 text-xs leading-5 text-zinc-500 dark:text-zinc-400">
              {t("securitySettingsUi.reliableDesc")}
            </p>
          </div>
          <button
            type="button"
            disabled={loading || saving || !status}
            onClick={() => void toggle()}
            className={cn(
              "relative h-7 w-12 shrink-0 rounded-full transition disabled:cursor-not-allowed disabled:opacity-50",
              status?.enabled ? "bg-emerald-500" : "bg-zinc-300 dark:bg-zinc-700",
            )}
            aria-label={status?.enabled ? t("securitySettingsUi.reliableDisableAria") : t("securitySettingsUi.reliableEnableAria")}
          >
            <span className={cn(
              "absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-all",
              status?.enabled ? "left-6" : "left-1",
            )} />
          </button>
        </div>

        <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          <div className="rounded-xl bg-zinc-50 p-3 dark:bg-zinc-800/60">
            <div className="flex items-center gap-1.5 text-[11px] text-zinc-500"><ShieldCheck size={12} />{t("securitySettingsUi.reliableChatModel")}</div>
            <div className="mt-1 truncate text-xs font-medium text-zinc-900 dark:text-zinc-100">
              {loading ? t("securitySettingsUi.reliableReading") : `${status?.provider || t("securitySettingsUi.reliableNotConfigured")} / ${status?.model || t("securitySettingsUi.reliableModelNotSelected")}`}
            </div>
          </div>
          <div className="rounded-xl bg-zinc-50 p-3 dark:bg-zinc-800/60">
            <div className="flex items-center gap-1.5 text-[11px] text-zinc-500"><Database size={12} />{t("securitySettingsUi.reliableEmbeddingModel")}</div>
            <div className="mt-1 truncate text-xs font-medium text-zinc-900 dark:text-zinc-100">
              {loading ? t("securitySettingsUi.reliableReading") : status?.embeddingModel || t("securitySettingsUi.reliableEmbeddingFallback")}
            </div>
          </div>
          <div className="rounded-xl bg-zinc-50 p-3 dark:bg-zinc-800/60">
            <div className="flex items-center gap-1.5 text-[11px] text-zinc-500"><RefreshCw size={12} />{t("securitySettingsUi.reliableKbIndex")}</div>
            <div className={cn(
              "mt-1 truncate text-xs font-medium",
              status?.index.stale ? "text-amber-600 dark:text-amber-400" : "text-emerald-600 dark:text-emerald-400",
            )}>
              {loading ? t("securitySettingsUi.reliableReading") : status?.index.stale
                ? t("securitySettingsUi.reliableIndexPending", { num: queuedJobs, failed: status.index.failed })
                : t("securitySettingsUi.reliableIndexedCount", { indexed: status?.index.indexedNotes || 0, total: status?.index.totalNotes || 0 })}
            </div>
          </div>
          <div className="rounded-xl bg-zinc-50 p-3 dark:bg-zinc-800/60">
            <div className="flex items-center gap-1.5 text-[11px] text-zinc-500"><Database size={12} />{t("securitySettingsUi.reliableVectorEngine")}</div>
            <div className={cn("mt-1 truncate text-xs font-medium", vectorEngineTone)}>
              {vectorEngineText}
            </div>
          </div>
        </div>

        {(saving || error) && (
          <div className={cn(
            "mt-3 flex items-center gap-2 rounded-xl border px-3 py-2 text-xs",
            error
              ? "border-red-300 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-950/30 dark:text-red-300"
              : "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-800 dark:bg-blue-950/30 dark:text-blue-300",
          )}>
            {saving ? <Loader2 size={14} className="animate-spin" /> : <AlertTriangle size={14} />}
            {saving ? t("securitySettingsUi.reliableSwitching") : error}
          </div>
        )}
      </section>

      <div className={cn(!status?.enabled && "rounded-2xl ring-1 ring-zinc-200 opacity-80 dark:ring-zinc-800")}>
        <OriginalAISettingsPanel />
      </div>

      <div className={cn("baseforge-embedding-settings", !status?.enabled && "rounded-2xl ring-1 ring-zinc-200 opacity-80 dark:ring-zinc-800")}>
        <style>{`.baseforge-embedding-settings > section > div.mt-5.grid > div:nth-child(4) { display: none; }`}</style>
        {status?.index.configured && !status.index.vectorAvailable && queuedJobs > 0 && (
          <div className="mb-3 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-xs leading-5 text-blue-700 dark:border-blue-800 dark:bg-blue-950/30 dark:text-blue-300">
            {t("securitySettingsUi.reliableVectorInitNote")}
          </div>
        )}
        <EmbeddingSettingsPanel />
      </div>
    </div>
  );
}
