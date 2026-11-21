import { useState } from "react";
import { useTranslation } from "react-i18next";
import { readEncryptedBlock, ENCRYPTED_BLOCK_LANGUAGE } from "@/lib/encryptedNotes/blockDocument";
import EncryptedBlockDialog from "./EncryptedBlockDialog";

type Commit = (source: string) => void | Promise<void>;
export default function EncryptedBlockCard({ source, onCommit, onEdit, language = ENCRYPTED_BLOCK_LANGUAGE }: { source: string; language?: string; onCommit?: Commit; onEdit?: () => void }) {
  const { t } = useTranslation();
  // Freeze the source and its write guard for this session. Remote edits cannot retarget a private draft.
  const [session, setSession] = useState<{ source: string; commit?: Commit } | null>(null);
  const [error, setError] = useState("");
  let valid = false;
  try { readEncryptedBlock(source, language); valid = true; } catch { /* unsupported regions stay opaque */ }
  return <div contentEditable={false} className="my-2 rounded-lg border border-app-border bg-app-surface p-3" aria-label={t("encryptedBlock.lockedArea")}>
    <button type="button" aria-label={t("encryptedBlock.unlockContent")} disabled={!valid} className="w-full text-left text-sm text-accent-primary" onClick={() => {
      try { setError(""); if (onEdit) onEdit(); else setSession({ source, commit: onCommit }); }
      catch { setError(t("encryptedBlock.contentUpdated")); }
    }}>🔒 {t("encryptedBlock.encryptedContent")}</button>
    {!valid && <p role="alert">{t("encryptedBlock.unsupportedContent")}</p>}
    {error && <p role="alert">{error}</p>}
    {session && <EncryptedBlockDialog source={session.source} onCommit={session.commit ? async (next) => { await session.commit!(next); setSession(null); } : undefined} onClose={() => setSession(null)} />}
  </div>;
}
