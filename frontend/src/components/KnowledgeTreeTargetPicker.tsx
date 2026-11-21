import { useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { BookOpen, Plus, Search, X } from "lucide-react";

export interface KnowledgeTreeTargetOption {
  id: string;
  title: string;
  canCreate: boolean;
  noteCount?: number;
}

export type KnowledgeTreeTargetPick =
  | { kind: "new" }
  | { kind: "notebook"; id: string };

export interface KnowledgeTreeTargetPickerProps {
  open: boolean;
  action: "create" | "import";
  formatLabel: string;
  targets: KnowledgeTreeTargetOption[];
  onPick: (target: KnowledgeTreeTargetPick) => void;
  onClose: () => void;
}

/**
 * Target picker shown at the tree root (no node selected): route a create/import action
 * to a concrete knowledge base, or create a new one. Create and import share this picker;
 * only the title changes with `action`.
 */
export function KnowledgeTreeTargetPicker({
  open,
  action,
  formatLabel,
  targets,
  onPick,
  onClose,
}: KnowledgeTreeTargetPickerProps) {
  const { t } = useTranslation();
  const titleId = useId();
  const searchRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (!open) {
      setQuery("");
      return;
    }
    setQuery("");
    searchRef.current?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  const title = action === "create"
    ? t("treeActionUi.targetCreateTitle", { format: formatLabel })
    : t("treeActionUi.targetImportTitle", { format: formatLabel });

  const filteredTargets = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return targets;
    return targets.filter((target) => target.title.toLowerCase().includes(needle));
  }, [query, targets]);

  if (!open || typeof document === "undefined") return null;

  const pick = (target: KnowledgeTreeTargetPick) => {
    onPick(target);
    onClose();
  };

  return createPortal(
    <div className="fixed inset-0 z-[260] flex items-center justify-center p-4">
      <button
        type="button"
        className="absolute inset-0 bg-black/40"
        aria-label={t("treeActionUi.targetClose")}
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="relative flex w-full max-w-[380px] flex-col overflow-hidden rounded-2xl border border-app-border bg-app-elevated shadow-2xl"
      >
        <div className="flex items-center gap-2 border-b border-app-border px-4 py-3">
          <h2 id={titleId} className="min-w-0 flex-1 truncate text-sm font-semibold text-tx-primary">
            {title}
          </h2>
          <span className="shrink-0 text-[11px] font-normal text-tx-tertiary">
            {t("treeActionUi.targetSub")}
          </span>
          <button
            type="button"
            aria-label={t("treeActionUi.targetClose")}
            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-tx-tertiary hover:bg-app-hover hover:text-tx-primary"
            onClick={onClose}
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>

        <div className="relative mx-3.5 mt-2.5">
          <Search
            size={13}
            aria-hidden="true"
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-tx-tertiary"
          />
          <input
            ref={searchRef}
            type="search"
            value={query}
            placeholder={t("treeActionUi.targetSearch")}
            aria-label={t("treeActionUi.targetSearch")}
            className="w-full rounded-lg border border-app-border bg-app-bg py-2 pl-8 pr-3 text-xs text-tx-primary outline-none placeholder:text-tx-tertiary focus:border-accent-primary"
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>

        <div className="max-h-[300px] overflow-y-auto p-2 pb-2.5">
          <button
            type="button"
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-accent-primary hover:bg-app-hover"
            onClick={() => pick({ kind: "new" })}
          >
            <Plus size={15} aria-hidden="true" />
            <span>{t("treeActionUi.targetNewKb")}</span>
            <span className="ml-auto text-[11px] font-normal text-tx-tertiary">
              {t("treeActionUi.targetNewKbHint")}
            </span>
          </button>

          <div className="my-1 border-t border-app-border" />

          {filteredTargets.map((target) => (
            <button
              key={target.id}
              type="button"
              disabled={!target.canCreate}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-tx-primary hover:bg-app-hover disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:bg-transparent"
              onClick={() => pick({ kind: "notebook", id: target.id })}
            >
              <BookOpen size={15} aria-hidden="true" className="shrink-0 text-accent-primary" />
              <span className="min-w-0 flex-1 truncate">{target.title}</span>
              <span className="shrink-0 text-[11px] text-tx-tertiary">
                {target.canCreate
                  ? typeof target.noteCount === "number"
                    ? t("common.noteCount", { count: target.noteCount })
                    : null
                  : t("treeActionUi.targetNoPermission")}
              </span>
            </button>
          ))}

          {filteredTargets.length === 0 && (
            <p className="px-2.5 py-3 text-xs text-tx-tertiary">
              {t("treeActionUi.targetEmpty")}
            </p>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
