import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import i18n from "i18next";
import { api } from "@/lib/api";
import { getOfflineQueueStorageKey } from "@/lib/offlineQueue";
import { inspectBrowserConversionCopies, type BrowserConversionCopies, type EncryptionConversionPreflight } from "@/lib/encryptedNotes/conversionPreflight";
import { Button } from "./ui/button";

// 值为 securitySettingsUi 命名空间下的 i18n key，由渲染处 t() 取译文
const labels: Record<string, string> = {
  history: "convLabelHistory", blocks: "convLabelBlocks", collaboration: "convLabelCollaboration",
  search: "convLabelSearch", embeddings: "convLabelEmbeddings", sync: "convLabelSync",
  attachments: "convLabelAttachments", sharing: "convLabelSharing", templates: "convLabelTemplates",
  links: "convLabelLinks", imports: "convLabelImports", folderSync: "convLabelFolderSync",
  embeddedData: "convLabelEmbeddedData", aiReferences: "convLabelAiReferences",
};
const blockers: Record<string, string> = {
  conversion_not_enabled: "convBlockerNotEnabled",
  unsupported_format: "convBlockerUnsupportedFormat", shared_workspace: "convBlockerSharedWorkspace",
  note_unavailable: "convBlockerNoteUnavailable", active_collaboration: "convBlockerActiveCollaboration",
  audit_incomplete: "convBlockerAuditIncomplete",
};
const presence = (value: boolean | null) => value === null
  ? i18n.t("securitySettingsUi.convPresenceUnknown")
  : value
    ? i18n.t("securitySettingsUi.convPresencePresent")
    : i18n.t("securitySettingsUi.convPresenceAbsent");

export default function EncryptedNoteConversionPreflight({ noteId, onClose }: { noteId: string; onClose: () => void }) {
  const { t } = useTranslation();
  const headingId = useId();
  const panel = useRef<HTMLDivElement>(null);
  const close = useRef(onClose); close.current = onClose;
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [result, setResult] = useState<{ noteId: string; scope: string; server: EncryptionConversionPreflight; browser: BrowserConversionCopies } | null>(null);

  useEffect(() => {
    let cancelled = false;
    const scope = getOfflineQueueStorageKey();
    setLoading(true); setError(false); setResult(null);
    void Promise.all([api.getEncryptionConversionPreflight(noteId), api.getMe()])
      .then(async ([server, user]) => {
        if (cancelled || scope !== getOfflineQueueStorageKey() || server.noteId !== noteId) return;
        const browser = await inspectBrowserConversionCopies(noteId, user.id);
        if (!cancelled && scope === getOfflineQueueStorageKey()) setResult({ noteId, scope, server, browser });
      })
      .catch(() => { if (!cancelled) setError(true); })
      .finally(() => { if (!cancelled) setLoading(false); });
    const invalidate = () => { cancelled = true; setResult(null); close.current(); };
    const storageChanged = (event: StorageEvent) => {
      if (event.key === null || event.key === "baseforge-token" || event.key === "baseforge-server-url") invalidate();
    };
    window.addEventListener("baseforge:token-changed", invalidate);
    window.addEventListener("baseforge:server-url-changed", invalidate);
    window.addEventListener("storage", storageChanged);
    return () => {
      cancelled = true;
      window.removeEventListener("baseforge:token-changed", invalidate);
      window.removeEventListener("baseforge:server-url-changed", invalidate);
      window.removeEventListener("storage", storageChanged);
    };
  }, [noteId, revision]);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    panel.current?.focus();
    return () => { previous?.focus(); };
  }, []);
  const visible = result?.noteId === noteId && result.scope === getOfflineQueueStorageKey() ? result : null;

  return <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-3" onClick={(event) => { if (event.target === event.currentTarget) close.current(); }}>
    <div ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={headingId}
      className="w-full max-w-xl max-h-[85dvh] overflow-y-auto rounded-xl border border-app-border bg-app-elevated p-5 text-sm text-tx-primary shadow-xl"
      onKeyDown={(event) => {
        if (event.key === "Escape") { event.stopPropagation(); close.current(); }
        if (event.key === "Tab") {
          const buttons = panel.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)");
          if (!buttons?.length) return;
          const first = buttons[0]; const last = buttons[buttons.length - 1];
          if (event.shiftKey && (document.activeElement === first || document.activeElement === panel.current)) { event.preventDefault(); last.focus(); }
          else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
        }
      }}>
      <h2 id={headingId} className="text-base font-semibold">{t("securitySettingsUi.convTitle")}</h2>
      <p className="mt-2 text-tx-secondary">{t("securitySettingsUi.convIntro")}</p>
      {loading && <p role="status" className="mt-4">{t("securitySettingsUi.convChecking")}</p>}
      {error && <p role="alert" className="mt-4 text-red-500">{t("securitySettingsUi.convCheckFailed")}</p>}
      {visible && <>
        <p className="mt-4 text-tx-secondary">{t("securitySettingsUi.convServerVersion", { version: visible.server.version })}</p>
        <dl className="mt-2 grid grid-cols-[1fr_auto] gap-x-4 gap-y-1">
          <dt>{t("securitySettingsUi.convPreviewText")}</dt><dd>{presence(visible.server.previewPresent)}</dd>
          {visible.server.copies.map((copy) => <span key={copy.kind} className="contents"><dt>{labels[copy.kind] ? t(`securitySettingsUi.${labels[copy.kind]}`) : t("securitySettingsUi.convOtherStorage")}</dt><dd>{copy.records}{!copy.complete && t("securitySettingsUi.convIncomplete")}</dd></span>)}
          <dt>{t("securitySettingsUi.convPendingAudit")}</dt><dd>{t("securitySettingsUi.convAuditKinds", { num: visible.server.unreviewed.length })}</dd>
          <dt>{t("securitySettingsUi.convActiveCollaborators")}</dt><dd>{visible.server.activeCollaborators}</dd>
        </dl>
        <p className="mt-4 font-medium">{t("securitySettingsUi.convCurrentBrowser")}</p>
        <dl className="mt-2 grid grid-cols-[1fr_auto] gap-x-4 gap-y-1">
          <dt>{t("securitySettingsUi.convLocalDrafts")}</dt><dd>{presence(visible.browser.draft)}</dd>
          <dt>{t("securitySettingsUi.convPendingSync")}</dt><dd>{visible.browser.queue ?? presence(null)}</dd>
          <dt>{t("securitySettingsUi.convOfflineCache")}</dt><dd>{presence(visible.browser.cache)}</dd>
          <dt>{t("securitySettingsUi.convCollabDb")}</dt><dd>{presence(visible.browser.collaboration)}</dd>
        </dl>
        <ul className="mt-4 list-disc space-y-1 pl-5 text-amber-600">
          {visible.server.blockers.map((blocker) => <li key={blocker}>{blockers[blocker] ? t(`securitySettingsUi.${blockers[blocker]}`) : (labels[blocker] ? `${t(`securitySettingsUi.${labels[blocker]}`)}${t("securitySettingsUi.convNeedsSeparateHandling")}` : t("securitySettingsUi.convPendingAuditNotice"))}</li>)}
        </ul>
      </>}
      <p className="mt-4 text-tx-secondary">{t("securitySettingsUi.convNotProof")}</p>
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <Button variant="outline" disabled={loading} onClick={() => setRevision((value) => value + 1)}>{t("securitySettingsUi.convRecheck")}</Button>
        <Button disabled>{t("securitySettingsUi.convNotAvailable")}</Button>
        <Button variant="outline" onClick={() => close.current()}>{t("common.close")}</Button>
      </div>
    </div>
  </div>;
}
