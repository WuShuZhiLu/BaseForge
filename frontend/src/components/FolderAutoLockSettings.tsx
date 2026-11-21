import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Clock3, LockKeyhole, Monitor, Smartphone } from "lucide-react";

import {
  useUserPreferences,
  type FolderAutoLockMinutes,
} from "@/hooks/useUserPreferences";
import {
  FOLDER_AUTO_LOCK_OPTIONS,
  FOLDER_BACKGROUND_LOCK_DELAY_MS,
} from "@/lib/knowledgeTreeAutoLock";
import {
  clearFolderUnlockTokens,
  KNOWLEDGE_TREE_PASSWORD_SESSION_CHANGED_EVENT,
  loadUnlockedFolderIds,
} from "@/lib/knowledgeTreePassword";
import { toast } from "@/lib/toast";

export default function FolderAutoLockSettings() {
  const { t } = useTranslation();
  const { prefs, setPref } = useUserPreferences();
  const [unlockedCount, setUnlockedCount] = useState(() => loadUnlockedFolderIds().size);

  useEffect(() => {
    const sync = () => setUnlockedCount(loadUnlockedFolderIds().size);
    window.addEventListener(KNOWLEDGE_TREE_PASSWORD_SESSION_CHANGED_EVENT, sync);
    return () => window.removeEventListener(KNOWLEDGE_TREE_PASSWORD_SESSION_CHANGED_EVENT, sync);
  }, []);

  const lockNow = () => {
    clearFolderUnlockTokens({ reason: "manual", broadcast: true });
    toast.success(t("securitySettingsUi.folderAutoLockLockedAll"));
  };

  return (
    <section className="space-y-4">
      <div className="flex items-center gap-2">
        <LockKeyhole className="h-4 w-4 text-indigo-500" />
        <h3 className="text-lg font-bold text-zinc-900 dark:text-zinc-100">{t("securitySettingsUi.folderAutoLockTitle")}</h3>
      </div>
      <p className="max-w-2xl text-sm leading-6 text-zinc-500 dark:text-zinc-400">
        {t("securitySettingsUi.folderAutoLockDesc")}
      </p>

      <div className="max-w-2xl space-y-4 rounded-xl border border-zinc-200 bg-zinc-50/60 p-4 dark:border-zinc-700 dark:bg-zinc-800/40">
        <label className="block space-y-2">
          <span className="flex items-center gap-2 text-sm font-medium text-zinc-800 dark:text-zinc-200">
            <Clock3 size={15} />{t("securitySettingsUi.folderAutoLockIdleLabel")}
          </span>
          <select
            value={prefs.folderAutoLockMinutes}
            onChange={(event) => setPref(
              "folderAutoLockMinutes",
              Number(event.target.value) as FolderAutoLockMinutes,
            )}
            className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-800 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
          >
            {FOLDER_AUTO_LOCK_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
          <span className="block text-xs leading-5 text-zinc-500 dark:text-zinc-400">
            {t("securitySettingsUi.folderAutoLockIdleHint")}
          </span>
        </label>

        <button
          type="button"
          role="switch"
          aria-checked={prefs.folderLockOnBackground}
          onClick={() => setPref("folderLockOnBackground", !prefs.folderLockOnBackground)}
          className="flex w-full items-center justify-between gap-4 rounded-lg border border-zinc-200 bg-white px-3 py-3 text-left dark:border-zinc-700 dark:bg-zinc-900"
        >
          <span className="min-w-0">
            <span className="flex items-center gap-2 text-sm font-medium text-zinc-800 dark:text-zinc-200">
              <Monitor size={15} /><Smartphone size={14} />{t("securitySettingsUi.folderAutoLockBackgroundLabel")}
            </span>
            <span className="mt-1 block text-xs leading-5 text-zinc-500 dark:text-zinc-400">
              {t("securitySettingsUi.folderAutoLockBackgroundHint", { num: FOLDER_BACKGROUND_LOCK_DELAY_MS / 60000 })}
            </span>
          </span>
          <span className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${
            prefs.folderLockOnBackground ? "bg-indigo-600" : "bg-zinc-300 dark:bg-zinc-600"
          }`}>
            <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${
              prefs.folderLockOnBackground ? "translate-x-5" : "translate-x-0.5"
            }`} />
          </span>
        </button>

        <div className="flex flex-col gap-3 rounded-lg border border-zinc-200 bg-white px-3 py-3 sm:flex-row sm:items-center sm:justify-between dark:border-zinc-700 dark:bg-zinc-900">
          <div>
            <div className="text-sm font-medium text-zinc-800 dark:text-zinc-200">
              {t("securitySettingsUi.folderAutoLockUnlockedCount", { num: unlockedCount })}
            </div>
            <div className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              {t("securitySettingsUi.folderAutoLockSyncNote")}
            </div>
          </div>
          <button
            type="button"
            onClick={lockNow}
            disabled={unlockedCount === 0}
            className="shrink-0 rounded-lg bg-zinc-900 px-3 py-2 text-xs font-medium text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40 dark:bg-zinc-100 dark:text-zinc-900"
          >
            {t("securitySettingsUi.folderAutoLockLockAllNow")}
          </button>
        </div>
      </div>
    </section>
  );
}
