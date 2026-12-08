import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useTheme } from "next-themes";
import { Cloud, Globe, LogOut, RefreshCw, Settings } from "lucide-react";
import { useTranslation } from "react-i18next";

import SettingsModal from "@/components/SettingsModal";
import { broadcastLogout, getServerUrl } from "@/lib/api";
import { fetchMe, getCachedMe, type MeInfo } from "@/lib/meCache";
import { useApp } from "@/store/AppContext";
import { cn } from "@/lib/utils";

const SYNC_LABEL: Record<string, string> = {
  synced: "已同步",
  syncing: "同步中",
  offline: "离线",
  error: "同步异常",
  idle: "待同步",
};

/**
 * 移动端「我的」Tab：账号、外观、同步与数据、设置、退出登录。
 *
 * 外观/同步/服务器都读取现有真相（next-themes / syncStatus / serverUrl），
 * 不新建第二套设置状态；需要更多选项时进入同一个 SettingsModal。
 */
export default function MobileMePage() {
  const { t } = useTranslation();
  const { state } = useApp();
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  const [me, setMe] = useState<MeInfo | null>(() => getCachedMe());
  const [showSettings, setShowSettings] = useState(false);

  useEffect(() => setMounted(true), []);
  useEffect(() => {
    let cancelled = false;
    fetchMe()
      .then((info) => { if (!cancelled) setMe(info); })
      .catch(() => { /* 未登录/离线时保留缓存值 */ });
    return () => { cancelled = true; };
  }, []);

  const displayName = me?.displayName || me?.username || t("mobileMe.unknownUser", { defaultValue: "未登录" });
  const email = me?.email || "";
  const avatarText = displayName.slice(0, 1).toUpperCase();

  const serverText = useMemo(() => {
    const server = getServerUrl();
    if (server) return server;
    if (typeof window !== "undefined") return window.location.origin;
    return "";
  }, []);

  const handleLogout = useCallback(async () => {
    await broadcastLogout("user_logout");
    window.location.reload();
  }, []);

  const syncText = SYNC_LABEL[state.syncStatus] || state.syncStatus;

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-app-bg">
      <header
        className="shrink-0 border-b border-app-border px-4 pb-3"
        style={{ paddingTop: "calc(var(--safe-area-top) + 12px)" }}
      >
        <h1 className="text-xl font-semibold text-tx-primary">{t("mobileTabs.me", { defaultValue: "我的" })}</h1>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
        <div className="flex items-center gap-3 rounded-2xl border border-app-border bg-app-surface p-4">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-accent-primary/12 text-base font-semibold text-accent-primary">
            {avatarText}
          </span>
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-semibold text-tx-primary">{displayName}</div>
            {email && <div className="truncate text-xs text-tx-tertiary">{email}</div>}
          </div>
          <button
            type="button"
            onClick={() => setShowSettings(true)}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-tx-tertiary hover:bg-app-hover"
            aria-label={t("settings.title", { defaultValue: "设置" })}
          >
            <Settings size={18} />
          </button>
        </div>

        <section className="mt-4">
          <h2 className="px-1 text-xs font-semibold text-tx-tertiary">{t("mobileMe.appearance", { defaultValue: "外观" })}</h2>
          <div className="mt-1.5 rounded-xl border border-app-border bg-app-surface px-4 py-3">
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm text-tx-primary">{t("mobileMe.theme", { defaultValue: "主题" })}</span>
              <div className="flex items-center gap-1 rounded-lg bg-app-hover p-1">
                {[
                  { key: "light", label: t("theme.light", { defaultValue: "浅色" }) },
                  { key: "dark", label: t("theme.dark", { defaultValue: "深色" }) },
                ].map((option) => (
                  <button
                    key={option.key}
                    type="button"
                    onClick={() => setTheme(option.key)}
                    aria-pressed={mounted && theme === option.key}
                    className={cn(
                      "rounded-md px-3 py-1 text-xs transition-colors",
                      mounted && theme === option.key
                        ? "bg-app-bg text-tx-primary shadow-sm"
                        : "text-tx-tertiary",
                    )}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section className="mt-4">
          <h2 className="px-1 text-xs font-semibold text-tx-tertiary">{t("mobileMe.syncSection", { defaultValue: "同步与数据" })}</h2>
          <div className="mt-1.5 divide-y divide-app-border rounded-xl border border-app-border bg-app-surface">
            <div className="flex items-center gap-3 px-4 py-3">
              <RefreshCw size={16} className="shrink-0 text-accent-primary" />
              <span className="min-w-0 flex-1">
                <span className="block text-sm text-tx-primary">{t("mobileMe.syncStatus", { defaultValue: "同步状态" })}</span>
                <span className="block text-xs text-tx-tertiary">
                  {syncText}
                  {state.lastSyncedAt ? ` · ${new Date(state.lastSyncedAt).toLocaleString()}` : ""}
                </span>
              </span>
            </div>
            <div className="flex items-center gap-3 px-4 py-3">
              <Cloud size={16} className="shrink-0 text-tx-tertiary" />
              <span className="min-w-0 flex-1">
                <span className="block text-sm text-tx-primary">{t("mobileMe.offline", { defaultValue: "离线可用" })}</span>
                <span className="block text-xs text-tx-tertiary">{t("mobileMe.offlineHint", { defaultValue: "最近文档已缓存到本机" })}</span>
              </span>
            </div>
            <button
              type="button"
              onClick={() => setShowSettings(true)}
              className="flex w-full items-center gap-3 px-4 py-3 text-left"
            >
              <Globe size={16} className="shrink-0 text-tx-tertiary" />
              <span className="min-w-0 flex-1">
                <span className="block text-sm text-tx-primary">{t("mobileMe.server", { defaultValue: "服务器" })}</span>
                <span className="block truncate text-xs text-tx-tertiary">{serverText}</span>
              </span>
            </button>
          </div>
        </section>

        <section className="mt-4">
          <h2 className="px-1 text-xs font-semibold text-tx-tertiary">{t("mobileMe.more", { defaultValue: "更多" })}</h2>
          <div className="mt-1.5 divide-y divide-app-border rounded-xl border border-app-border bg-app-surface">
            <button
              type="button"
              onClick={() => setShowSettings(true)}
              className="flex w-full items-center gap-3 px-4 py-3 text-left"
            >
              <Settings size={16} className="shrink-0 text-tx-tertiary" />
              <span className="min-w-0 flex-1">
                <span className="block text-sm text-tx-primary">{t("settings.title", { defaultValue: "设置" })}</span>
                <span className="block text-xs text-tx-tertiary">{t("mobileMe.settingsHint", { defaultValue: "编辑器、通知、快捷键" })}</span>
              </span>
            </button>
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="flex w-full items-center gap-3 px-4 py-3 text-left text-accent-danger"
            >
              <LogOut size={16} className="shrink-0" />
              <span className="text-sm">{t("sidebar.logout", { defaultValue: "退出登录" })}</span>
            </button>
          </div>
        </section>
      </div>

      {showSettings && <SettingsModal onClose={() => setShowSettings(false)} />}
    </div>
  );
}
