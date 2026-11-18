import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { BrainCircuit, Copy, FileArchive, FileCode, FileSpreadsheet, FileText, FileType, FileType2, Folder, LayoutTemplate, Link2, Table2, PenTool } from "lucide-react";
import type { KnowledgeTreeInlineCreateKind } from "@/lib/knowledgeTreeInlineCreate";
import { duplicateKnowledgeTreeNoteAsChild, resolveDuplicableKnowledgeTreeNote } from "@/lib/knowledgeTreeDuplicateAsChild";
import { revealCreatedKnowledgeTreeNote } from "@/lib/knowledgeTreeCreateVisibility";
import { toast } from "@/lib/toast";

const KNOWLEDGE_TREE_CHANGED_EVENT = "baseforge:knowledge-tree-changed";

const CREATE_MENU_WIDTH = 232;

const CREATE_ITEMS = [
  { kind: "note", labelKey: "kbDetailUi.createRichText", icon: FileText },
  { kind: "markdown", labelKey: "treeMenuUi.newMarkdownDocument", icon: FileCode },
  { kind: "mindmap", labelKey: "kbDetailUi.createMindmap", icon: BrainCircuit },
  { kind: "sheet", labelKey: "kbDetailUi.createSheet", icon: Table2 },
  { kind: "board", labelKey: "kbDetailUi.createBoard", icon: PenTool },
] as const;
const FOLDER_CREATE_ITEM = { kind: "folder", labelKey: "treeMenuUi.newFolder" } as const;

const IMPORT_ITEMS = [
  { kind: "markdown", labelKey: "treeCreateUi.importMarkdownFile", icon: FileCode },
  { kind: "markdown-zip", labelKey: "treeCreateUi.importMarkdownZip", icon: FileArchive },
  { kind: "word", labelKey: "treeCreateUi.importWordToMarkdown", icon: FileType2 },
  { kind: "word-original", labelKey: "treeCreateUi.importWordOriginal", icon: FileType2 },
  { kind: "excel", labelKey: "treeCreateUi.importExcel", icon: FileSpreadsheet },
  { kind: "pdf", labelKey: "treeCreateUi.importPdf", icon: FileType },
  { kind: "wechat", labelKey: "treeCreateUi.importWechatArticle", icon: Link2 },
] as const;

export interface KnowledgeTreeCreateMenuState {
  parentId: string | null;
  anchor: DOMRect;
}

type ImportKind = (typeof IMPORT_ITEMS)[number]["kind"];

interface KnowledgeTreeCreateDropdownProps {
  menu: KnowledgeTreeCreateMenuState | null;
  onClose: () => void;
  onCreate: (parentId: string | null, kind: KnowledgeTreeInlineCreateKind) => void;
  onCreateFromTemplate: (parentId: string | null) => void;
  onCreateEncrypted?: (parentId: string | null) => void;
  onImport: (parentId: string | null, kind: ImportKind) => void;
}

function menuPosition(anchor: DOMRect, menuHeight: number): React.CSSProperties {
  const viewportWidth = typeof window === "undefined" ? 1024 : window.innerWidth;
  const viewportHeight = typeof window === "undefined" ? 768 : window.innerHeight;
  const maxHeight = Math.max(0, viewportHeight - 16);
  const measuredHeight = Math.min(menuHeight, maxHeight);
  const below = anchor.bottom + 6;
  const top = below + measuredHeight <= viewportHeight - 8
    ? below
    : Math.max(8, anchor.top - measuredHeight - 6);
  const left = Math.min(
    Math.max(8, anchor.right - CREATE_MENU_WIDTH),
    Math.max(8, viewportWidth - CREATE_MENU_WIDTH - 8),
  );
  return { top, left, width: CREATE_MENU_WIDTH, maxHeight };
}

export function KnowledgeTreeCreateDropdown({
  menu,
  onClose,
  onCreate,
  onCreateFromTemplate,
  onCreateEncrypted,
  onImport,
}: KnowledgeTreeCreateDropdownProps) {
  const { t } = useTranslation();
  const menuRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<React.CSSProperties | null>(null);
  const [canDuplicateAsChild, setCanDuplicateAsChild] = useState(false);
  const [duplicating, setDuplicating] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setCanDuplicateAsChild(false);
    const sourceNodeId = menu?.parentId;
    if (!sourceNodeId) return () => { cancelled = true; };

    void resolveDuplicableKnowledgeTreeNote(sourceNodeId)
      .then((source) => {
        if (!cancelled) setCanDuplicateAsChild(Boolean(source));
      })
      .catch(() => {
        if (!cancelled) setCanDuplicateAsChild(false);
      });

    return () => { cancelled = true; };
  }, [menu?.parentId]);

  useLayoutEffect(() => {
    if (!menu || !menuRef.current) {
      setPosition(null);
      return;
    }
    setPosition(menuPosition(menu.anchor, menuRef.current.scrollHeight));
  }, [menu, canDuplicateAsChild]);

  useEffect(() => {
    if (!menu) return;
    const closeFromPointer = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Node && menuRef.current?.contains(target)) return;
      onClose();
    };
    const closeFromKeyboard = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      onClose();
    };
    window.addEventListener("pointerdown", closeFromPointer, true);
    window.addEventListener("keydown", closeFromKeyboard, true);
    window.addEventListener("resize", onClose);
    window.addEventListener("scroll", onClose, true);
    return () => {
      window.removeEventListener("pointerdown", closeFromPointer, true);
      window.removeEventListener("keydown", closeFromKeyboard, true);
      window.removeEventListener("resize", onClose);
      window.removeEventListener("scroll", onClose, true);
    };
  }, [menu, onClose]);

  const duplicateAsChild = useCallback(async () => {
    const sourceNodeId = menu?.parentId;
    if (!sourceNodeId || duplicating) return;
    setDuplicating(true);
    onClose();
    try {
      const duplicated = await duplicateKnowledgeTreeNoteAsChild(sourceNodeId);
      revealCreatedKnowledgeTreeNote(sourceNodeId, duplicated.treeNodeId);
      window.dispatchEvent(new CustomEvent(KNOWLEDGE_TREE_CHANGED_EVENT, {
        detail: { reason: "note-duplicated-as-child", parentId: sourceNodeId },
      }));
      toast.success(t("treeCreateUi.duplicateCreatedInChild"));
    } catch (caughtError: unknown) {
      const error = caughtError as Error & { code?: string };
      toast.error(error?.message || t("noteListUi.duplicateFailed"));
    } finally {
      setDuplicating(false);
    }
  }, [duplicating, menu?.parentId, onClose, t]);

  if (!menu || typeof document === "undefined") return null;
  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      aria-label={menu.parentId ? t("treeCreateUi.createUnderOrDuplicate") : t("sidebarNext.createAtRoot")}
      className="fixed z-[420] overflow-y-auto overscroll-contain rounded-lg border border-app-border bg-app-bg p-1 shadow-xl"
      style={position || { left: 8, top: 8, width: CREATE_MENU_WIDTH, visibility: "hidden" }}
      onPointerDown={(event) => event.stopPropagation()}
    >
      {CREATE_ITEMS.map((item) => {
        const Icon = item.icon;
        return (
          <button
            key={item.kind}
            type="button"
            role="menuitem"
            className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs text-tx-secondary transition-colors hover:bg-app-hover hover:text-tx-primary focus:bg-app-hover focus:text-tx-primary focus:outline-none"
            onClick={() => onCreate(menu.parentId, item.kind)}
          >
            <Icon
              size={15}
              className={item.kind === "markdown" ? "text-emerald-500" : "text-accent-primary"}
            />
            <span>{t(item.labelKey)}</span>
          </button>
        );
      })}
      {onCreateEncrypted && <button type="button" role="menuitem" className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs text-tx-secondary hover:bg-app-hover" onClick={() => onCreateEncrypted(menu.parentId)}>
        <FileText size={15} /><span>{t("encryptedNote.ariaNote")}</span>
      </button>}
      <button
        type="button"
        role="menuitem"
        className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs text-tx-secondary transition-colors hover:bg-app-hover hover:text-tx-primary focus:bg-app-hover focus:text-tx-primary focus:outline-none"
        onClick={() => onCreateFromTemplate(menu.parentId)}
      >
        <LayoutTemplate size={15} className="text-violet-500" />
        <span>{t("treeCreateUi.createFromTemplate")}</span>
      </button>
      <button
        type="button"
        role="menuitem"
        className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs text-tx-secondary transition-colors hover:bg-app-hover hover:text-tx-primary focus:bg-app-hover focus:text-tx-primary focus:outline-none"
        onClick={() => onCreate(menu.parentId, FOLDER_CREATE_ITEM.kind)}
      >
        <Folder size={15} className="text-amber-500" />
        <span>{t(FOLDER_CREATE_ITEM.labelKey)}</span>
      </button>
      {canDuplicateAsChild && menu.parentId && (
        <button
          type="button"
          role="menuitem"
          disabled={duplicating}
          className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs text-tx-secondary transition-colors hover:bg-app-hover hover:text-tx-primary focus:bg-app-hover focus:text-tx-primary focus:outline-none disabled:cursor-wait disabled:opacity-50"
          onClick={() => { void duplicateAsChild(); }}
        >
          <Copy size={15} className="text-sky-500" />
          <span>{t("note.contextMenu.duplicate")}</span>
        </button>
      )}
      <div className="my-1 border-t border-app-border" />
      {IMPORT_ITEMS.map((item) => {
        const Icon = item.icon;
        return (
          <button
            key={item.kind}
            type="button"
            role="menuitem"
            className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs text-tx-secondary transition-colors hover:bg-app-hover hover:text-tx-primary focus:bg-app-hover focus:text-tx-primary focus:outline-none"
            onClick={() => onImport(menu.parentId, item.kind)}
          >
            <Icon
              size={15}
              className={item.kind === "markdown"
                ? "text-emerald-500"
                : item.kind === "markdown-zip"
                  ? "text-amber-500"
                  : item.kind === "word"
                    ? "text-violet-500"
                    : item.kind === "pdf"
                      ? "text-red-500"
                      : "text-sky-500"}
            />
            <span>{t(item.labelKey)}</span>
          </button>
        );
      })}
      <p className="border-t border-app-border px-2.5 pb-1 pt-2 text-[10px] text-tx-tertiary">
        {t("treeCreateUi.importDragHintSimple")}
      </p>
    </div>,
    document.body,
  );
}
