import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import {
  Columns2,
  FileCode,
  FileDigit,
  FilePlus2,
  FileText,
  Loader2,
  Maximize2,
  Minimize2,
  PenTool,
  Puzzle,
  Search as SearchIcon,
  Waypoints,
  X,
} from "lucide-react";
import { useApp, useAppActions } from "@/store/AppContext";
import { api } from "@/lib/api";
import { openInternalNoteLink } from "@/lib/blockNavigation";
import { toast } from "@/lib/toast";
import { highlightTextNode, sanitizeSearchHtml } from "@/lib/searchHighlight";
import {
  detectShortcutPlatform,
  detectShortcutSurface,
  formatShortcutForCommand,
  isShortcutAllowedInTarget,
  shortcutMatchesEvent,
} from "@/lib/shortcutRegistry";
import type { SearchResult } from "@/types";
import SearchCenter from "@/components/SearchCenter";
import MobileDrawerUxBridge from "@/components/MobileDrawerUxBridge";
import { pluginApi } from "@/lib/pluginApi";
import { alert } from "@/components/ui/confirm";

export interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
}

interface WorkspaceCommand {
  id: string;
  /** 静态命令用 i18n 键；插件命令的标题/分类来自插件清单，用 labelText 直接给出译文 */
  labelKey?: string;
  labelText?: string;
  descriptionKey?: string;
  descriptionText?: string;
  keywords: string[];
  shortcut?: string;
  icon: React.ReactNode;
  run: () => void;
}

/**
 * Cmd-K global note search and workspace commands.
 *
 * The unified content tree is now the only everyday navigation hierarchy, so
 * the former manage/focus command for restoring a middle note-list column is
 * intentionally absent.
 */
export default function CommandPalette({ open, onClose }: CommandPaletteProps) {
  const { t } = useTranslation();
  const { state } = useApp();
  const actions = useAppActions();
  const shortcutPlatform = detectShortcutPlatform();
  const shortcutSurface = detectShortcutSurface();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);
  const [pluginContributions, setPluginContributions] = useState<Array<{ pluginId: string; commands?: Array<{ id: string; title: string; action: string; category?: string }>; menus?: Array<{ location: string; command: string }> }>>([]);

  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const workspaceCommands = useMemo<WorkspaceCommand[]>(() => {
    const commands: WorkspaceCommand[] = [];

    if (state.activeNote) {
      commands.push({
        id: "toggle-editor-fullscreen",
        labelKey: state.editorFullscreen
          ? "commandPaletteUi.editorFullscreenExit"
          : "commandPaletteUi.editorFullscreenEnter",
        descriptionKey: state.editorFullscreen
          ? "commandPaletteUi.editorFullscreenExitDesc"
          : "commandPaletteUi.editorFullscreenEnterDesc",
        keywords: ["全屏", "专注", "编辑器", "fullscreen"],
        icon: state.editorFullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />,
        run: actions.toggleEditorFullscreen,
      });

      commands.push(
        {
          id: "split-right",
          labelKey: "commandPaletteUi.splitRight",
          descriptionKey: "commandPaletteUi.splitRightDesc",
          keywords: ["分屏", "右侧", "左右", "split"],
          icon: <Columns2 size={16} />,
          run: () => actions.splitEditor({ noteId: state.activeNote!.id, direction: "right" }),
        },
        {
          id: "split-down",
          labelKey: "commandPaletteUi.splitDown",
          descriptionKey: "commandPaletteUi.splitDownDesc",
          keywords: ["分屏", "下方", "上下", "split"],
          icon: <Columns2 size={16} className="rotate-90" />,
          run: () => actions.splitEditor({ noteId: state.activeNote!.id, direction: "down" }),
        },
      );
    }

    if (state.editorSplit) {
      commands.push({
        id: "close-split",
        labelKey: "commandPaletteUi.closeSplit",
        descriptionKey: "commandPaletteUi.closeSplitDesc",
        keywords: ["分屏", "关闭", "split"],
        icon: <X size={16} />,
        run: actions.closeEditorSplit,
      });
    }

    // 新建文档命令：plain/board/mindmap 等内容格式齐备后一并补齐（目标 = 当前选中的笔记本）
    const targetNotebookId = state.selectedNotebookId || state.notebooks[0]?.id || null;
    if (targetNotebookId) {
      const createDoc = async (
        labelKey: string,
        payload: { title: string; content: string; contentFormat: string },
      ) => {
        try {
          const note = await api.createNote({ notebookId: targetNotebookId, ...payload });
          actions.refreshNotes();
          openInternalNoteLink(`note:${note.id}`);
          toast.success(t("commandPaletteUi.created", { name: t(labelKey) }));
        } catch (error) {
          toast.error(error instanceof Error ? error.message : t("commandPaletteUi.createFailed"));
        }
      };
      commands.push(
        {
          id: "create-note-rich",
          labelKey: "commandPaletteUi.createNote",
          descriptionKey: "commandPaletteUi.createInNotebook",
          keywords: ["新建", "文档", "富文本", "create"],
          icon: <FilePlus2 size={16} />,
          run: () => { void createDoc("commandPaletteUi.docLabelRich", { title: t("commandPaletteUi.untitledNoteTitle"), content: "{}", contentFormat: "tiptap-json" }); },
        },
        {
          id: "create-note-markdown",
          labelKey: "commandPaletteUi.createMarkdown",
          descriptionKey: "commandPaletteUi.createInNotebook",
          keywords: ["新建", "markdown", "create"],
          icon: <FileCode size={16} />,
          run: () => { void createDoc("commandPaletteUi.docLabelMarkdown", { title: t("commandPaletteUi.untitledNoteTitle"), content: t("commandPaletteUi.untitledMarkdownContent"), contentFormat: "markdown" }); },
        },
        {
          id: "create-note-plain",
          labelKey: "commandPaletteUi.createPlain",
          descriptionKey: "commandPaletteUi.createPlainDesc",
          keywords: ["新建", "纯文本", "txt", "plain", "create"],
          icon: <FileDigit size={16} />,
          run: () => { void createDoc("commandPaletteUi.docLabelPlain", { title: t("commandPaletteUi.untitledPlainTitle"), content: "", contentFormat: "plain" }); },
        },
        {
          id: "create-note-board",
          labelKey: "commandPaletteUi.createBoard",
          descriptionKey: "commandPaletteUi.createBoardDesc",
          keywords: ["新建", "画板", "白板", "board", "create"],
          icon: <PenTool size={16} />,
          run: () => { void createDoc("commandPaletteUi.docLabelBoard", { title: t("commandPaletteUi.untitledBoardTitle"), content: '{"type":"excalidraw","version":2,"elements":[],"appState":{},"files":{}}', contentFormat: "board" }); },
        },
        {
          id: "create-note-mindmap",
          labelKey: "commandPaletteUi.createMindmap",
          descriptionKey: "commandPaletteUi.createMindmapDesc",
          keywords: ["新建", "导图", "思维导图", "mindmap", "create"],
          icon: <Waypoints size={16} />,
          run: () => { void createDoc("commandPaletteUi.docLabelMindmap", { title: t("commandPaletteUi.untitledMindmapTitle"), content: JSON.stringify({ root: { id: "root", text: t("commandPaletteUi.untitledMindmapTitle"), children: [] } }), contentFormat: "mindmap" }); },
        },
      );
    }

    const declared = pluginContributions.flatMap((contribution) => {
      const paletteIds = new Set((contribution.menus || []).filter((menu) => menu.location === "commandPalette").map((menu) => menu.command));
      return (contribution.commands || []).filter((command) => paletteIds.has(command.id)).map((command): WorkspaceCommand => ({
        id: command.id,
        labelText: command.title,
        descriptionText: command.category
          ? t("commandPaletteUi.pluginWithCategory", { category: command.category })
          : t("commandPaletteUi.pluginById", { pluginId: contribution.pluginId }),
        keywords: ["插件", contribution.pluginId, command.category || ""], icon: <Puzzle size={16} />,
        run: () => { void pluginApi.execute(contribution.pluginId, command.action, state.activeNote ? { noteId: state.activeNote.id } : {}).catch((error) => { void alert({ title: t("commandPaletteUi.pluginCommandFailed"), description: error instanceof Error ? error.message : String(error) }); }); },
      }));
    });
    return [...commands, ...declared].map((command) => {
      const shortcut = formatShortcutForCommand(command.id, shortcutPlatform, shortcutSurface);
      return shortcut ? { ...command, shortcut } : command;
    });
  }, [
    actions,
    state.activeNote,
    state.editorFullscreen,
    state.editorSplit,
    state.selectedNotebookId,
    state.notebooks,
    pluginContributions,
    shortcutPlatform,
    shortcutSurface,
    t,
  ]);

  const normalizedQuery = query.trim();
  const commandQuery = normalizedQuery.startsWith(">")
    ? normalizedQuery.slice(1).trim().toLowerCase()
    : normalizedQuery.toLowerCase();
  const commandOnly = normalizedQuery.startsWith(">");

  const visibleCommands = useMemo(() => {
    if (!commandQuery) return workspaceCommands;
    return workspaceCommands.filter((command) => {
      const label = command.labelKey ? t(command.labelKey) : command.labelText ?? "";
      const description = command.descriptionKey ? t(command.descriptionKey) : command.descriptionText ?? "";
      const haystack = [label, description, ...command.keywords].join(" ").toLowerCase();
      return haystack.includes(commandQuery);
    });
  }, [commandQuery, workspaceCommands, t]);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setResults([]);
    setActiveIdx(0);
    requestAnimationFrame(() => inputRef.current?.focus());
    void pluginApi.contributions().then((rows) => setPluginContributions(rows as typeof pluginContributions)).catch(() => setPluginContributions([]));
  }, [open]);

  useEffect(() => {
    if (open) return;
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    abortRef.current?.abort();
    abortRef.current = null;
  }, [open]);

  useEffect(() => {
    if (!open) return;
    if (debounceRef.current) clearTimeout(debounceRef.current);

    if (!normalizedQuery || commandOnly) {
      setResults([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    debounceRef.current = setTimeout(async () => {
      debounceRef.current = null;
      const request = new AbortController();
      abortRef.current?.abort();
      abortRef.current = request;
      try {
        const rows = await api.search(normalizedQuery);
        if (request.signal.aborted) return;
        setResults(rows);
        setActiveIdx(0);
      } catch (error) {
        if (request.signal.aborted) return;
        console.warn("[CommandPalette] search failed:", error);
        setResults([]);
      } finally {
        if (!request.signal.aborted) setLoading(false);
      }
    }, 200);
  }, [commandOnly, normalizedQuery, open]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        shortcutMatchesEvent("command-palette", event, shortcutPlatform, shortcutSurface)
        && isShortcutAllowedInTarget("command-palette", event.target)
      ) {
        event.preventDefault();
        if (!open) window.dispatchEvent(new CustomEvent("baseforge:open-command-palette"));
      } else if (open && event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose, open, shortcutPlatform, shortcutSurface]);

  const jumpTo = useCallback(async (id: string) => {
    try {
      const note = await api.getNote(id);
      if (note) {
        actions.setActiveNote(note);
        actions.setSelectedNotebook(note.notebookId || null);
        actions.setViewMode("all");
        actions.setMobileView("editor");
        actions.setMobileSidebar(false);
      }
    } catch (error) {
      console.error("[CommandPalette] open note failed:", error);
    } finally {
      onClose();
    }
  }, [actions, onClose]);

  const runCommand = useCallback((command: WorkspaceCommand) => {
    command.run();
    onClose();
  }, [onClose]);

  const onInputKeyDown = useCallback((event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter" && commandOnly && visibleCommands[0]) {
      event.preventDefault();
      runCommand(visibleCommands[0]);
      return;
    }
    if (!results.length) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIdx((index) => Math.min(index + 1, results.length - 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIdx((index) => Math.max(index - 1, 0));
    } else if (event.key === "Enter") {
      event.preventDefault();
      const result = results[activeIdx];
      if (result) void jumpTo(result.id);
    }
  }, [activeIdx, commandOnly, jumpTo, results, runCommand, visibleCommands]);

  useEffect(() => {
    const element = listRef.current?.querySelector<HTMLElement>(`[data-idx="${activeIdx}"]`);
    element?.scrollIntoView({ block: "nearest" });
  }, [activeIdx, results]);

  const paletteBody = useMemo(() => {
    if (!open) return null;
    const showEmptySearch = normalizedQuery && !commandOnly && results.length === 0 && !loading;
    return (
      <div
        className="fixed inset-0 z-[200] flex items-start justify-center px-4 pt-[15vh]"
        onClick={(event) => {
          if (event.target === event.currentTarget) onClose();
        }}
      >
        <div className="fixed inset-0 bg-black/40 backdrop-blur-sm" aria-hidden />
        <div
          className="relative w-full max-w-[640px] overflow-hidden rounded-xl border border-app-border bg-app-elevated shadow-2xl"
          role="dialog"
          aria-modal="true"
          aria-label={t("commandPaletteUi.dialogLabel")}
          onClick={(event) => event.stopPropagation()}
        >
          <div className="flex items-center gap-2 border-b border-app-border px-4 py-3">
            <SearchIcon size={18} className="shrink-0 text-tx-tertiary" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={onInputKeyDown}
              placeholder={t("commandPaletteUi.placeholder")}
              className="flex-1 bg-transparent text-sm text-tx-primary outline-none placeholder:text-tx-tertiary"
              autoComplete="off"
              spellCheck={false}
            />
            {loading && <Loader2 size={16} className="animate-spin text-tx-tertiary" />}
            <kbd className="hidden h-5 items-center rounded border border-app-border px-1.5 text-[10px] text-tx-tertiary sm:inline-flex">
              Esc
            </kbd>
          </div>

          <div ref={listRef} className="max-h-[56vh] overflow-y-auto py-1">
            {visibleCommands.length > 0 && (
              <section aria-label={t("commandPaletteUi.commandsSection")}>
                <div className="px-4 pb-1 pt-2 text-[10px] font-medium uppercase tracking-wide text-tx-tertiary">
                  {t("commandPaletteUi.commandsSection")}
                </div>
                {visibleCommands.map((command) => (
                  <button
                    key={command.id}
                    type="button"
                    onClick={() => runCommand(command)}
                    className="flex w-full items-center gap-3 px-4 py-2 text-left transition-colors hover:bg-app-hover"
                  >
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-app-hover text-tx-secondary">
                      {command.icon}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm text-tx-primary">
                        {command.labelKey ? t(command.labelKey) : command.labelText}
                      </span>
                      <span className="block truncate text-xs text-tx-tertiary">
                        {command.descriptionKey ? t(command.descriptionKey) : command.descriptionText}
                      </span>
                    </span>
                    {command.shortcut && (
                      <kbd className="hidden shrink-0 rounded border border-app-border px-1.5 py-0.5 text-[10px] text-tx-tertiary sm:inline-flex">
                        {command.shortcut}
                      </kbd>
                    )}
                  </button>
                ))}
              </section>
            )}

            {!commandOnly && results.length > 0 && (
              <div className="mt-1 border-t border-app-border px-4 pb-1 pt-2 text-[10px] font-medium uppercase tracking-wide text-tx-tertiary">
                {t("commandPaletteUi.searchResults")}
              </div>
            )}

            {showEmptySearch && visibleCommands.length === 0 && (
              <div className="px-4 py-6 text-center text-sm text-tx-tertiary">
                {t("commandPaletteUi.noResults", { query })}
              </div>
            )}

            {!normalizedQuery && (
              <div className="border-t border-app-border px-4 py-3 text-center text-xs text-tx-tertiary">
                {t("commandPaletteUi.searchHint")}
              </div>
            )}

            {results.map((result, index) => {
              const active = index === activeIdx;
              const snippetHtml = result.snippetHtml || result.snippet;
              return (
                <button
                  key={result.id}
                  data-idx={index}
                  type="button"
                  onMouseEnter={() => setActiveIdx(index)}
                  onClick={() => void jumpTo(result.id)}
                  className={[
                    "flex w-full items-start gap-3 px-4 py-2 text-left transition-colors",
                    active ? "bg-app-hover" : "hover:bg-app-hover/60",
                  ].join(" ")}
                >
                  <FileText size={16} className="mt-0.5 shrink-0 text-tx-tertiary" />
                  <div className="min-w-0 flex-1">
                    <div className="search-result-html truncate text-sm text-tx-primary">
                      {result.titleHtml ? (
                        <span dangerouslySetInnerHTML={{ __html: sanitizeSearchHtml(result.titleHtml) }} />
                      ) : (
                        highlightTextNode(result.title || t("commandPaletteUi.untitled"), query)
                      )}
                    </div>
                    {snippetHtml && (
                      <div
                        className="search-result-html mt-0.5 truncate text-xs text-tx-tertiary"
                        dangerouslySetInnerHTML={{ __html: sanitizeSearchHtml(snippetHtml) }}
                      />
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  }, [
    activeIdx,
    commandOnly,
    jumpTo,
    loading,
    normalizedQuery,
    onClose,
    onInputKeyDown,
    open,
    query,
    results,
    runCommand,
    t,
    visibleCommands,
  ]);

  return (
    <>
      <MobileDrawerUxBridge />
      <SearchCenter />
      {typeof document !== "undefined" && paletteBody ? createPortal(paletteBody, document.body) : null}
    </>
  );
}
