import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import {
  BrainCircuit, CloudDownload, FileArchive, FileCode, FileSpreadsheet, Files, FileText, FileType,
  FileType2, Folder, LayoutTemplate, Link2, Lock, PenTool, Table2, type LucideIcon,
} from "lucide-react";
import { FaBook } from "react-icons/fa";

import NoteTemplatePickerDialog from "@/components/NoteTemplatePickerDialog";
import EncryptedNoteCreateDialog from "@/components/EncryptedNoteCreateDialog";
import { createSheetInKnowledgeTree } from "@/components/knowledgeTreeCreateExtras";
import KnowledgeTreePanelBase, {
  FOCUS_KNOWLEDGE_TREE_EVENT,
  KNOWLEDGE_TREE_CHANGED_EVENT,
  type KnowledgeTreeImportRequest,
  type KnowledgeTreeInlineCreateRequest,
  type KnowledgeTreePanelProps,
  type KnowledgeTreeTemplateCreateRequest,
} from "./KnowledgeTreePanel";
import { type KnowledgeTreeInlineCreateKind } from "@/lib/knowledgeTreeInlineCreate";
import {
  CREATE_MENU_WIDTH,
  KNOWLEDGE_CREATE_MENU_ITEMS,
  KNOWLEDGE_IMPORT_MENU_ITEMS,
  type KnowledgeCreateMenuId,
  type KnowledgeImportMenuKind,
} from "@/lib/knowledgeTreeActionMenuItems";
import {
  loadNoteWorkspaceLayoutMode,
  NOTE_WORKSPACE_LAYOUT_CHANGED_EVENT,
  NOTE_WORKSPACE_LAYOUT_STORAGE_KEY,
  type NoteWorkspaceLayoutMode,
} from "@/lib/noteWorkspaceLayout";
import { cn } from "@/lib/utils";
import { useApp, useAppActions } from "@/store/AppContext";

export { FOCUS_KNOWLEDGE_TREE_EVENT, KNOWLEDGE_TREE_CHANGED_EVENT };
export type { KnowledgeTreePanelProps };

const CREATE_SCOPE_ATTR = "data-baseforge-create-scope";
const ALL_NOTES_HOST_ATTR = "data-knowledge-tree-all-notes-host";
/** 图标属视觉，留在组件内；清单本身来自 lib/knowledgeTreeActionMenuItems。 */
const CREATE_ITEM_ICONS: Record<KnowledgeCreateMenuId, LucideIcon> = {
  note: FileText,
  markdown: FileCode,
  plain: Files,
  mindmap: BrainCircuit,
  board: PenTool,
  sheet: Table2,
  folder: Folder,
  template: LayoutTemplate,
};

const IMPORT_ITEM_ICONS: Record<KnowledgeImportMenuKind, LucideIcon> = {
  markdown: FileCode,
  "markdown-zip": FileArchive,
  word: FileType2,
  "word-original": FileType2,
  excel: FileSpreadsheet,
  pdf: FileType,
  wechat: Link2,
  yuque: CloudDownload,
};

function createItemIconClass(id: KnowledgeCreateMenuId): string {
  if (id === "markdown") return "text-emerald-500";
  if (id === "board") return "text-teal-500";
  if (id === "sheet") return "text-sky-500";
  if (id === "folder") return "text-amber-500";
  if (id === "template") return "text-violet-500";
  return "text-accent-primary";
}

function importItemIconClass(kind: KnowledgeImportMenuKind): string {
  if (kind === "markdown") return "text-emerald-500";
  if (kind === "markdown-zip") return "text-amber-500";
  if (kind === "word") return "text-violet-500";
  if (kind === "pdf") return "text-red-500";
  return "text-sky-500";
}

export interface KnowledgeTreeCreateMenuState {
  parentId: string | null;
  anchor: DOMRect;
}

interface KnowledgeTreeCreateDropdownProps {
  menu: KnowledgeTreeCreateMenuState | null;
  onClose: () => void;
  /** 「import」时跳过新建段，主弹层直接列出导入格式。 */
  mode?: "create" | "import";
  onCreate?: (parentId: string | null, kind: KnowledgeTreeInlineCreateKind) => void;
  onCreateFromTemplate?: (parentId: string | null) => void;
  onImport?: (parentId: string | null, kind: KnowledgeImportMenuKind) => void;
  /** 新建轻量表格：由调用方建 sheet 节点并跳转。 */
  onCreateSheet?: (parentId: string | null) => void;
  /** 新建加密笔记：由调用方弹出密码设置对话框。 */
  onCreateEncrypted?: (parentId: string | null) => void;
  /**
   * 根路径（parentId === null）没有明确目标时，列出完整清单并只回调所选类型，
   * 由调用方先让用户选目标知识库，再执行创建/导入。
   */
  onRequiresTarget?: (action: "create" | "import", id: string) => void;
  /**
   * 移动端/内嵌面板：create 弹层底部保留一条「导入」入口，
   * 点击关闭本弹层并请调用方打开同级导入弹层（不再有嵌套 flyout）。
   */
  onRequestImportMenu?: (parentId: string | null) => void;
}

/** 导入格式列表：平铺展示，无二级 flyout。 */
function ImportMenuItems({ onPick }: { onPick: (kind: KnowledgeImportMenuKind) => void }) {
  const { t } = useTranslation();
  return (
    <>
      {KNOWLEDGE_IMPORT_MENU_ITEMS.map((item) => {
        const Icon = IMPORT_ITEM_ICONS[item.kind];
        return (
          <button
            key={item.kind}
            type="button"
            role="menuitem"
            className="flex h-8 w-full items-center gap-2.5 rounded-lg px-2 text-left text-tx-primary transition-colors hover:bg-app-hover focus:bg-app-hover focus:outline-none"
            onClick={() => onPick(item.kind)}
          >
            <Icon size={14} className={cn("shrink-0", importItemIconClass(item.kind))} />
            <span className="min-w-0 flex-1 truncate whitespace-nowrap">{t(item.labelKey)}</span>
          </button>
        );
      })}
    </>
  );
}

function markCreateButtons(root: HTMLElement): void {
  for (const button of root.querySelectorAll<HTMLButtonElement>('button[title="新建根文件夹"]')) {
    button.setAttribute(CREATE_SCOPE_ATTR, "root");
    button.title = "新建";
    button.setAttribute("aria-label", "在根目录新建");
    button.setAttribute("aria-haspopup", "menu");
  }
  for (const button of root.querySelectorAll<HTMLButtonElement>('button[title="新建文档"]')) {
    button.setAttribute(CREATE_SCOPE_ATTR, "node");
    button.title = "新建";
    const row = button.closest<HTMLElement>("[data-knowledge-tree-node-id]");
    const title = row?.querySelector<HTMLButtonElement>('button[title]:not([data-baseforge-create-scope])')?.title;
    button.setAttribute("aria-label", title ? `在“${title}”下新建` : "在当前节点下新建");
    button.setAttribute("aria-haspopup", "menu");
  }
}

function ensureAllNotesHost(root: HTMLElement): HTMLElement | null {
  const panel = root.querySelector<HTMLElement>('[data-baseforge-knowledge-tree="embedded"]');
  if (!panel) return null;
  const scroll = panel.querySelector<HTMLElement>('[data-swipe-blocker="knowledge-tree-scroll"]');
  if (!scroll || scroll.parentElement !== panel) return null;

  const mobileToolbarHost = panel.querySelector<HTMLElement>(
    `[${ALL_NOTES_HOST_ATTR}="mobile-toolbar"]`,
  );
  if (mobileToolbarHost) {
    for (const host of panel.querySelectorAll<HTMLElement>(`[${ALL_NOTES_HOST_ATTR}]`)) {
      if (host !== mobileToolbarHost) host.remove();
    }
    return mobileToolbarHost;
  }

  let host = panel.querySelector<HTMLElement>(`[${ALL_NOTES_HOST_ATTR}]`);
  if (!host) {
    host = document.createElement("div");
    host.setAttribute(ALL_NOTES_HOST_ATTR, "");
    host.className = "shrink-0 px-2 pb-1.5";
    panel.insertBefore(host, scroll);
  }
  return host;
}

function AllNotesEntry({
  variant,
  compact,
}: {
  variant: "desktop" | "mobile";
  compact: boolean;
}) {
  const { state } = useApp();
  const { t } = useTranslation();
  const actions = useAppActions();
  const active = state.viewMode === "all"
    && state.selectedNotebookId === null
    && state.selectedTagIds.length === 0;
  const allNotesCount = useMemo(() => {
    const countedNotebooks = state.notebooks.filter(
      (notebook) => typeof notebook.noteCount === "number",
    );
    if (countedNotebooks.length === state.notebooks.length) {
      return countedNotebooks.reduce(
        (total, notebook) => total + Math.max(0, notebook.noteCount || 0),
        0,
      );
    }
    return active ? state.notes.length : null;
  }, [active, state.notebooks, state.notes.length]);

  const openAllNotes = useCallback(() => {
    actions.setSelectedNotebook(null);
    actions.clearSelectedTags();
    actions.setSearchQuery("");
    actions.setViewMode("all");
    actions.setMobileView("list");
    if (variant === "desktop" && state.noteListCollapsed) {
      actions.toggleNoteListCollapsed();
    }
    if (variant === "mobile") actions.setMobileSidebar(false);
  }, [actions, state.noteListCollapsed, variant]);

  return (
    <button
      type="button"
      onClick={openAllNotes}
      className={cn(
        "group flex w-full items-center text-left font-medium transition-colors",
        compact
          ? "h-8 gap-1.5 rounded-md px-2 text-[11px]"
          : "h-9 gap-2 rounded-lg border px-2.5 text-xs",
        active
          ? compact
            ? "bg-accent-primary/10 text-accent-primary"
            : "border-accent-primary/15 bg-accent-primary/10 text-accent-primary"
          : compact
            ? "text-tx-secondary hover:bg-app-bg hover:text-tx-primary"
            : "border-transparent text-tx-secondary hover:bg-app-hover hover:text-tx-primary",
      )}
      aria-current={active ? "page" : undefined}
      aria-label={allNotesCount === null ? t("treeCreateUi.viewAllNotes") : t("treeCreateUi.viewAllNotesWithCount", { count: allNotesCount })}
      data-knowledge-tree-all-notes=""
    >
      <Files size={compact ? 14 : 15} className="shrink-0 text-accent-primary" aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate">{t("noteList.allNotes")}</span>
      {!compact && allNotesCount !== null && (
        <span
          className={cn(
            "shrink-0 rounded-full text-center tabular-nums",
            compact
              ? "min-w-4 px-1 text-[9px] leading-4"
              : "min-w-6 px-1.5 text-[10px] leading-5",
            active ? "bg-accent-primary/10 text-accent-primary" : "bg-app-hover text-tx-tertiary",
          )}
          data-knowledge-tree-all-notes-count=""
        >
          {allNotesCount}
        </span>
      )}
    </button>
  );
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
  mode = "create",
  onCreate,
  onCreateFromTemplate,
  onImport,
  onCreateSheet,
  onCreateEncrypted,
  onRequiresTarget,
  onRequestImportMenu,
}: KnowledgeTreeCreateDropdownProps) {
  const { t } = useTranslation();
  const menuRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<React.CSSProperties | null>(null);

  useLayoutEffect(() => {
    if (!menu || !menuRef.current) {
      setPosition(null);
      return;
    }
    setPosition(menuPosition(menu.anchor, menuRef.current.scrollHeight));
  }, [menu]);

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

  /** 根路径没有目标节点时只回传所选类型，由调用方先选知识库；否则直接执行。 */
  const pickCreate = (id: KnowledgeCreateMenuId) => {
    const parentId = menu?.parentId ?? null;
    if (onRequiresTarget && parentId === null) {
      onRequiresTarget("create", id);
      return;
    }
    if (id === "template") {
      onCreateFromTemplate?.(parentId);
      return;
    }
    const item = KNOWLEDGE_CREATE_MENU_ITEMS.find((entry) => entry.id === id);
    if (!item?.kind) return;
    if (item.kind === "sheet" && onCreateSheet) {
      onCreateSheet(parentId);
      return;
    }
    onCreate?.(parentId, item.kind);
  };

  const pickImport = (kind: KnowledgeImportMenuKind) => {
    const parentId = menu?.parentId ?? null;
    if (onRequiresTarget && parentId === null) {
      onRequiresTarget("import", kind);
      return;
    }
    onImport?.(parentId, kind);
  };

  if (!menu || typeof document === "undefined") return null;
  // 根级默认只给「新建知识库」；调用方声明 onRequiresTarget（先选类型再选目标）时列完整清单。
  const showCreateList = menu.parentId !== null || Boolean(onRequiresTarget);
  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      aria-label={mode === "import" ? t("treeMenuUi.import") : menu.parentId ? t("sidebarNext.createUnder") : t("sidebarNext.createAtRoot")}
      className="fixed z-[420] overflow-y-auto overscroll-contain rounded-xl border border-app-border bg-app-elevated p-1.5 text-[12.5px] shadow-[0_12px_32px_rgba(15,23,42,0.14)]"
      style={position || { left: 8, top: 8, width: CREATE_MENU_WIDTH, visibility: "hidden" }}
      onPointerDown={(event) => event.stopPropagation()}
    >
      {mode === "import" ? (
        /* 导入入口：平铺列出导入格式，无二级 flyout */
        <>
          <div className="px-2 pb-1 pt-1 text-[10.5px] font-medium uppercase tracking-[0.08em] text-tx-tertiary">{t("treeMenuUi.import")}</div>
          <ImportMenuItems onPick={pickImport} />
        </>
      ) : !showCreateList ? (
        /* 根级（未选中任何节点）：只能新建知识库 */
        <>
          <div className="px-2 pb-1 pt-1 text-[10.5px] font-medium uppercase tracking-[0.08em] text-tx-tertiary">{t("treeUi.rootFolder")}</div>
          <button
            type="button"
            role="menuitem"
            className="flex h-8 w-full items-center gap-2.5 rounded-lg px-2 text-left text-tx-primary transition-colors hover:bg-app-hover focus:bg-app-hover focus:outline-none"
            onClick={() => onCreate?.(null, "folder")}
          >
            <FaBook size={13} className="shrink-0 text-accent-primary" />
            <span className="min-w-0 flex-1 truncate">{t("sidebarNext.newKnowledgeBase")}</span>
          </button>
        </>
      ) : (<>
      <div className="px-2 pb-1 pt-1 text-[10.5px] font-medium uppercase tracking-[0.08em] text-tx-tertiary">
        {menu.parentId ? t("sidebarNext.createUnder") : t("sidebarNext.createAtRoot")}
      </div>
      {KNOWLEDGE_CREATE_MENU_ITEMS.map((item) => {
        const Icon = CREATE_ITEM_ICONS[item.id];
        return (
          <button
            key={item.id}
            type="button"
            role="menuitem"
            className="flex h-8 w-full items-center gap-2 rounded-lg px-2 text-left text-tx-primary transition-colors hover:bg-app-hover focus:bg-app-hover focus:outline-none"
            onClick={() => pickCreate(item.id)}
          >
            <Icon size={14} className={createItemIconClass(item.id)} />
            <span>{t(item.labelKey)}</span>
          </button>
        );
      })}
      {onCreateEncrypted && (
        <button
          type="button"
          role="menuitem"
          className="flex h-8 w-full items-center gap-2 rounded-lg px-2 text-left text-tx-primary transition-colors hover:bg-app-hover focus:bg-app-hover focus:outline-none"
          onClick={() => onCreateEncrypted(menu.parentId)}
        >
          <Lock size={14} className="text-accent-primary" />
          <span>{t("encryptedNote.ariaNote")}</span>
        </button>
      )}
      {onRequestImportMenu && (
        <>
          <div className="my-1 border-t border-app-border" />
          {/* 平级入口：关闭本弹层，由调用方打开同级导入弹层；不再嵌套 flyout */}
          <button
            type="button"
            role="menuitem"
            className="flex h-8 w-full items-center gap-2 rounded-lg px-2 text-left text-tx-primary transition-colors hover:bg-app-hover focus:bg-app-hover focus:outline-none"
            onClick={() => onRequestImportMenu(menu.parentId)}
          >
            <CloudDownload size={14} className="text-sky-500" />
            <span>{t("treeMenuUi.import")}</span>
          </button>
        </>
      )}
      <div className="mt-1 flex items-start gap-1.5 border-t border-app-border px-2 pb-1 pt-2">
        <span className="mt-[1px] shrink-0 text-[10.5px] leading-4 text-tx-tertiary">ⓘ</span>
        <p className="min-w-0 text-[10.5px] leading-4 text-tx-tertiary">
          {t("treeCreateUi.importDragHint")}
        </p>
      </div>
      </>)}
    </div>,
    document.body,
  );
}

export function KnowledgeTreePanel(props: KnowledgeTreePanelProps) {
  const { state } = useApp();
  const rootRef = useRef<HTMLDivElement>(null);
  const requestCounterRef = useRef(0);
  const [createMenu, setCreateMenu] = useState<KnowledgeTreeCreateMenuState | null>(null);
  // 同级导入弹层：由新建弹层底部的「导入」入口打开，锚点沿用新建菜单（无嵌套 flyout）。
  const [importMenu, setImportMenu] = useState<KnowledgeTreeCreateMenuState | null>(null);
  const [createRequest, setCreateRequest] = useState<KnowledgeTreeInlineCreateRequest | undefined>();
  const [importRequest, setImportRequest] = useState<KnowledgeTreeImportRequest | undefined>();
  const [templateCreateRequest, setTemplateCreateRequest] = useState<KnowledgeTreeTemplateCreateRequest | undefined>();
  const [templatePicker, setTemplatePicker] = useState<{ parentId: string | null } | null>(null);
  const [encryptedParent, setEncryptedParent] = useState<{ parentId: string | null } | null>(null);
  const [allNotesHost, setAllNotesHost] = useState<HTMLElement | null>(null);
  const [layoutMode, setLayoutMode] = useState<NoteWorkspaceLayoutMode>(() =>
    loadNoteWorkspaceLayoutMode(state.noteListCollapsed),
  );
  const variant = props.variant ?? "desktop";
  const showAllNotesEntry = variant === "mobile"
    || (layoutMode === "three-column" && !state.editorFullscreen);

  useEffect(() => {
    const updateFromPreference = (event: Event) => {
      const mode = (event as CustomEvent<NoteWorkspaceLayoutMode>).detail;
      if (mode === "standard" || mode === "three-column") setLayoutMode(mode);
    };
    const updateFromStorage = (event: StorageEvent) => {
      if (event.key !== NOTE_WORKSPACE_LAYOUT_STORAGE_KEY) return;
      setLayoutMode(loadNoteWorkspaceLayoutMode(state.noteListCollapsed));
    };
    window.addEventListener(NOTE_WORKSPACE_LAYOUT_CHANGED_EVENT, updateFromPreference);
    window.addEventListener("storage", updateFromStorage);
    return () => {
      window.removeEventListener(NOTE_WORKSPACE_LAYOUT_CHANGED_EVENT, updateFromPreference);
      window.removeEventListener("storage", updateFromStorage);
    };
  }, [state.noteListCollapsed]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const syncRuntimeEnhancements = () => {
      markCreateButtons(root);
      if (!showAllNotesEntry) {
        for (const host of root.querySelectorAll<HTMLElement>(`[${ALL_NOTES_HOST_ATTR}]`)) {
          // The compact toolbar host belongs to React. Removing it directly leaves
          // React's virtual tree out of sync, so a later three-column switch can
          // only recreate "All notes" in the fallback position.
          if (host.getAttribute(ALL_NOTES_HOST_ATTR) !== "mobile-toolbar") host.remove();
        }
      }
      const host = showAllNotesEntry ? ensureAllNotesHost(root) : null;
      setAllNotesHost((current) => current === host ? current : host);
    };
    syncRuntimeEnhancements();
    const observer = new MutationObserver(syncRuntimeEnhancements);
    observer.observe(root, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [showAllNotesEntry]);

  const requestInlineCreate = useCallback((
    parentId: string | null,
    kind: KnowledgeTreeInlineCreateKind,
  ) => {
    setCreateMenu(null);
    requestCounterRef.current += 1;
    setCreateRequest({
      requestId: requestCounterRef.current,
      parentId,
      kind,
    });
  }, []);

  const requestImport = useCallback((
    parentId: string | null,
    kind: KnowledgeTreeImportRequest["kind"],
  ) => {
    setCreateMenu(null);
    setImportMenu(null);
    requestCounterRef.current += 1;
    setImportRequest({
      requestId: requestCounterRef.current,
      parentId,
      kind,
    });
  }, []);

  /** 新建弹层底部「导入」：关掉新建弹层，在同一锚点打开导入弹层。 */
  const openImportMenu = useCallback((parentId: string | null) => {
    const anchor = createMenu?.anchor;
    setCreateMenu(null);
    if (anchor) setImportMenu({ parentId, anchor });
  }, [createMenu]);

  const openTemplatePicker = useCallback((parentId: string | null) => {
    setCreateMenu(null);
    setTemplatePicker({ parentId });
  }, []);

  const requestTemplateCreate = useCallback((templateId: string): Promise<void> => {
    const parentId = templatePicker?.parentId ?? null;
    requestCounterRef.current += 1;
    return new Promise<void>((resolve, reject) => {
      setTemplateCreateRequest({
        requestId: requestCounterRef.current,
        parentId,
        templateId,
        onCompleted: resolve,
        onFailed: reject,
      });
    });
  }, [templatePicker?.parentId]);

  const handleClickCapture = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const button = target.closest<HTMLButtonElement>(`button[${CREATE_SCOPE_ATTR}]`);
    if (!button || !rootRef.current?.contains(button)) return;

    event.preventDefault();
    event.stopPropagation();
    const scope = button.getAttribute(CREATE_SCOPE_ATTR);
    const parentId = scope === "node"
      ? button.closest<HTMLElement>("[data-knowledge-tree-node-id]")?.dataset.knowledgeTreeNodeId || null
      : null;
    const anchor = button.getBoundingClientRect();
    setCreateMenu((current) => current?.parentId === parentId ? null : { parentId, anchor });
  }, []);

  return (
    <>
      <div ref={rootRef} className="contents" onClickCapture={handleClickCapture}>
        <KnowledgeTreePanelBase
          {...props}
          createRequest={createRequest}
          importRequest={importRequest}
          templateCreateRequest={templateCreateRequest}
          showAllNotesToolbar={showAllNotesEntry}
          layoutMode={layoutMode}
        />
      </div>
      {allNotesHost && createPortal(
        <AllNotesEntry
          variant={variant}
          compact={allNotesHost.getAttribute(ALL_NOTES_HOST_ATTR) === "mobile-toolbar"}
        />,
        allNotesHost,
      )}
      <KnowledgeTreeCreateDropdown
        menu={createMenu}
        onClose={() => setCreateMenu(null)}
        onCreate={requestInlineCreate}
        onCreateFromTemplate={openTemplatePicker}
        onImport={requestImport}
        onCreateSheet={(parentId) => {
          setCreateMenu(null);
          void createSheetInKnowledgeTree(parentId);
        }}
        onCreateEncrypted={(parentId) => {
          setCreateMenu(null);
          setEncryptedParent({ parentId });
        }}
        onRequestImportMenu={openImportMenu}
      />
      <KnowledgeTreeCreateDropdown
        mode="import"
        menu={importMenu}
        onClose={() => setImportMenu(null)}
        onImport={requestImport}
      />
      <NoteTemplatePickerDialog
        open={Boolean(templatePicker)}
        onClose={() => setTemplatePicker(null)}
        onCreate={requestTemplateCreate}
      />
      {encryptedParent && (
        <EncryptedNoteCreateDialog
          parentId={encryptedParent.parentId}
          onClose={() => setEncryptedParent(null)}
        />
      )}
    </>
  );
}

export default KnowledgeTreePanel;
