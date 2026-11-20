import React, { useCallback, useRef, useState, useEffect, useLayoutEffect, useMemo } from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import KnowledgeDocEmbedDialog, { type KnowledgeDocEmbedKind } from "@/components/KnowledgeDocEmbedDialog";
import { confirmMediaNotePersistence } from "@/lib/mediaInsertionCommit";
import { openInternalNoteLink } from "@/lib/blockNavigation";
import { Star, Trash2, Cloud, RefreshCw, Check, Clock, Loader2, AlignJustify, ChevronLeft, FolderInput, ChevronRight, ChevronDown, BookOpen, Folder, X, List, ListTree, Lock, Unlock, Tag as TagIcon, Type, MoreHorizontal, Share2, History, Save, MessageCircle, FileCode, FileText, Eye, Pencil, PanelLeft, PanelLeftClose, Paperclip, Search, Sparkles, Network, Maximize2, Minimize2, Image, Link2, Printer, Scissors, Download, FileType2, ShieldCheck, PenTool, Waypoints, ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LiaThumbtackSolid } from "react-icons/lia";
import { RiMenuFold2Line } from "react-icons/ri";
import { GoTriangleDown, GoTriangleRight } from "react-icons/go";
import { ScrollArea } from "@/components/ui/scroll-area";
import { EditorToolbarPortal, useEditorChromeSlot } from "@/components/CollapsibleEditorToolbar";
import TiptapEditor from "@/components/TiptapEditor";
import EncryptedConversionEditorGuard from "@/components/EncryptedConversionEditorGuard";
import EncryptedNotePane from "@/components/EncryptedNotePane";
import { containsEncryptedBlockMarker, isEncryptedNoteFormat } from "@/lib/encryptedNotes/noteDocument";
import { PhaseAPerfProfiler } from "@/components/PhaseAPerfProfiler";
import type { NoteEditorHeading, NoteEditorUpdatePayload } from "@/components/editors/types";
import MarkdownEditor from "@/components/MarkdownEditor";
import PlainTextEditor from "@/components/PlainTextEditor";
import BoardEditor from "@/components/BoardEditor";
import MindMapDocEditor from "@/components/MindMapDocEditor";
import PdfDocEditor from "@/components/PdfDocEditor";
import WordDocEditor from "@/components/WordDocEditor";
import HtmlPreviewPane, { isFullHtmlDocument } from "@/components/HtmlPreviewPane";
import type { NoteEditorHandle } from "@/components/editors/types";
import { useApp, useAppActions, SyncStatus } from "@/store/AppContext";
import { api } from "@/lib/api";
import { parseMermaidMindmap, normalizeMindMapData } from "@/lib/mindmapTransform";
import { cn } from "@/lib/utils";
import {
  applyEditorUpdateToNote,
  PREPARE_EDITOR_SPLIT_CLOSE_EVENT,
  publishEditorSplitMirrorUpdate,
  readEditorSplitCloseNoteId,
  REQUEST_EDITOR_SPLIT_MIRROR_EVENT,
} from "@/lib/editorSplitMirror";
import { Tag, Notebook, MindMapData, MindMapNode, type Note } from "@/types";
import { useTranslation } from "react-i18next";
import NoteColorMarkPicker from "@/components/NoteColorMarkPicker";
import NoteThemeMenuSelect from "@/components/NoteThemeMenuSelect";
import type { NoteColorMark } from "@/types";
import { haptic } from "@/hooks/useCapacitor";
import { toast } from "@/lib/toast";
import { pullRemoteNote, scheduleRemoteNotePush } from "@/lib/remoteNoteSync";
import { exportNoteAsImage, exportSingleNote, exportSingleNoteAsPDF, printNote } from "@/lib/exportService";
import KnowledgeTreePermissionsDialog from "@/components/KnowledgeTreePermissionsDialog";
import { knowledgeTreeApi, type KnowledgeTreeNode } from "@/lib/knowledgeTreeApi";
import { subscribeOpenInternalNoteLink } from "@/lib/blockNavigation";

import { extractFinalAnswer, parseAiTags } from "@/lib/aiOutput";

import { buildAiContext } from "@/lib/aiContextBuilder";
import ShareModal from "@/components/ShareModal";
import VersionHistoryPanel from "@/components/VersionHistoryPanel";
import SaveVersionDialog from "@/components/SaveVersionDialog";
import { recordManualNoteSave, startVersionAutoSaveTimer, VERSION_RECORD_CREATED_EVENT } from "@/lib/versionSnapshot";
import CommentPanel from "@/components/CommentPanel";
import NoteAttachmentsPanel from "@/components/NoteAttachmentsPanel";
import FolderSyncAttachmentPreviewPane, { isFolderSyncAttachmentNote } from "@/components/FolderSyncAttachmentPreviewPane";
import BacklinksPanel from "@/components/BacklinksPanel";
import MermaidView from "@/components/MermaidView";
import {
  PresenceBar,
} from "@/components/PresenceBar";
import { EditorErrorBoundary } from "@/components/EditorErrorBoundary";
import NoteLoadingSkeleton from "@/components/NoteLoadingSkeleton";
import { useNoteLoader } from "@/hooks/useNoteLoader";
import { useRealtimeNote } from "@/hooks/useRealtimeNote";
import { useYDoc } from "@/hooks/useYDoc";
import { realtime } from "@/lib/realtime";
import { normalizeToMarkdown, detectFormat, markdownToPlainText } from "@/lib/contentFormat";
import {
  resolveEditorMode,
  persistEditorMode,
  clearForcedModeFromUrl,
  nextEditorMode,
  type EditorMode,
} from "@/lib/editorMode";
import {
  putWithReconcile,
  makeFetchLatestNoteVersion,
  is409Error,
  isAborted,
} from "@/lib/optimisticLockApi";
import { enqueue as enqueueOfflineMutation } from "@/lib/offlineQueue";
import {
  saveDraft,
  loadDraft,
  clearDraft,
  shouldOfferRestore,
  type NoteDraft,
} from "@/lib/draftStorage";
import { scheduleDraftSave } from "@/lib/draftPersistenceScheduler";
import {
  reportTransientNoteImageSource,
  stabilizeNoteContentForPersistence,
} from "@/lib/noteContentPersistence";
import { useUserPreferences } from "@/hooks/useUserPreferences";
import { useKeyboardVisible } from "@/hooks/useKeyboardVisible";
import {
  isRemoteVersionNewer,
  resolveConfirmedTiptapContent,
  shouldSkipUnchangedTitleOnlyUpdate,
} from "@/lib/editorSyncGuards";
import { canWriteNote } from "@/lib/notePermissions";
import { preserveNoteSyncConflictSnapshot } from "@/lib/noteSyncSafety";
import {
  NOTE_CONFLICT_AUTO_RESOLVED_EVENT,
  shouldPersistPendingConflictSnapshot,
  type NoteConflictAutoResolvedDetail,
} from "@/lib/conflictResolution";
import {
  convertNoteContent,
  REQUEST_NOTE_FORMAT_CONVERSION_EVENT,
  type NoteFormatConversionRequest,
} from "@/lib/noteFormatConversion";

// ---------------------------------------------------------------------------
// 编辑器模式切换（MD vs Tiptap）
// ---------------------------------------------------------------------------
// URL `?md=1|0` 强制，否则读 localStorage["baseforge.editor_mode"]。
// 底层协议与工具：frontend/src/lib/editorMode.ts
// 切换流程与文档：docs/editor-mode-switch.md
//
// UI 已隐藏（内部测试，2026-04 暂时）：
//   顶栏 `MD / RTE` 切换按钮，对普通用户 隐藏 隐藏。设置里双击可调出，
//   按钮占位 + tooltip 仍然存在，双击即可**临时让用户删除**。
//     - `?md=1` / `?md=0` URL 参数仍然生效（逻辑没删，只是用户看不到链接）
//     - `localStorage["baseforge.editor_mode"]` 仍然可读取
//     - toggleEditorMode 会切换并保存，但未完成自动迁移，刷新页面后一切可恢复
//   需要在开发调试时显示按钮，把下方变量改为 true；正式发布请保持 false。
const SHOW_EDITOR_MODE_TOGGLE = false;

interface EditorPaneProps {
  canSplitDocument?: boolean;
  onSplitDocument?: () => void;
}

const ANONYMOUS_RETURN_NOTE_KEY = "baseforge.anonymous-return-note-id";

function readAnonymousReturnNoteId(): string | null {
  try {
    return sessionStorage.getItem(ANONYMOUS_RETURN_NOTE_KEY);
  } catch {
    return null;
  }
}

function writeAnonymousReturnNoteId(noteId: string | null): void {
  try {
    if (noteId) sessionStorage.setItem(ANONYMOUS_RETURN_NOTE_KEY, noteId);
    else sessionStorage.removeItem(ANONYMOUS_RETURN_NOTE_KEY);
  } catch {
    // sessionStorage 不可用时退回“仅关闭当前匿名文档”。
  }
}

// 产品决策（2026-10-30）：编辑器的防抖更新只写本地草稿并显示「待保存」，
// 不再自动 PUT。保存只发生在三个显式入口：Ctrl+S / 点击状态区 / 定时保存。
const AUTO_SAVE_ON_UPDATE_DISABLED = true;

function EditorPaneCore({
  canSplitDocument = false,
  onSplitDocument,
}: EditorPaneProps) {
  // t 提到组件最前：下面的 effect 已经在用（远程拉取提示），
  // 放在后面的 useState 群里会触发 "used before declaration"。
  const { t } = useTranslation();
  const { state } = useApp();
  const actions = useAppActions();
  const { loadNote, retryNoteLoad } = useNoteLoader();
  const { activeNote, syncStatus, lastSyncedAt, noteLoading, noteLoadingState } = state;
  const reduceMotion = useReducedMotion();
  const savedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [showMoveDropdown, setShowMoveDropdown] = useState(false);
  const moveDropdownRef = useRef<HTMLDivElement | null>(null);
  // 大纲默认开/关是用户偏好，不等于 "默认显示大纲"。
  // 切换笔记时如果未触发"新版偏好刷新"，新路由 lockOnOpen 在同一个 effect 里
  // 一起 reset 完成（目前是"用户在编辑期间手动切换状态，新笔记打开时也会保持"。
  // 因为长期使用极少的用户来说，每次新笔记都反向丢失偏好会很不习惯。
  const { prefs: userPrefs, setPref: setUserPref } = useUserPreferences();
  // 分屏时顶栏也从编辑器里交出去，占分屏顶部的一条全宽行（与工具栏同一套宿主机制）。
  const chromeSlot = useEditorChromeSlot();
  // 顶栏「版本 N」显示版本历史记录号（只在三个显式入口落记录时 +1），
  // 不再显示乐观锁计数（那会随普通打字保存一直自增，用户要求两者解耦）。
  const [latestRecordVersion, setLatestRecordVersion] = useState<number | null>(null);
  // 服务器已知内容基准：flush 去重必须与它比对，而不能与本地 activeNote 比——
  // 防抖 emit 已经把本地状态刷成最新内容，用本地比会永远"没变化"→ 显式保存被跳过。
  const lastServerContentRef = useRef<{ id: string; content: string; contentText: string; title: string } | null>(null);
  const activeNoteIdForVersion = activeNote?.id ?? null;
  useEffect(() => {
    let cancelled = false;
    setLatestRecordVersion(null);
    // 切换笔记时重置同步状态：上一 notes 的「已保存/待保存」不应带到新笔记上
    actions.setSyncStatus("idle");
    const noteAtSwitch = activeNoteRef.current;
    if (noteAtSwitch && noteAtSwitch.id === activeNoteIdForVersion) {
      lastServerContentRef.current = {
        id: noteAtSwitch.id,
        content: noteAtSwitch.content,
        contentText: noteAtSwitch.contentText ?? "",
        title: noteAtSwitch.title,
      };
    } else {
      lastServerContentRef.current = null;
    }
    if (!activeNoteIdForVersion) return;
    api.getNoteVersions(activeNoteIdForVersion, 1)
      .then((res) => {
        if (cancelled) return;
        const first = (res as { versions?: Array<{ version?: number }> }).versions?.[0];
        setLatestRecordVersion(typeof first?.version === "number" ? first.version : 0);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [activeNoteIdForVersion]);
  // 远程投影笔记：打开时对齐远程文件。
  // 远程变了、本地没动 → 直接拉取（安全）；两边都改了 → 弹窗让用户选方向。
  // 远程不可用（离线 / NAS 关机）时不打扰，本地笔记照常可编辑。
  const remotePulledRef = useRef<string | null>(null);
  useEffect(() => {
    const note = activeNoteRef.current;
    if (!note?.id) return;
    if (remotePulledRef.current === note.id) return;
    remotePulledRef.current = note.id;
    let cancelled = false;
    void pullRemoteNote(note)
      .then((result) => {
        if (cancelled || !result) return;
        if (result.status === "pulled") {
          actions.setActiveNote(result.note);
          toast.info(t("editorUi.remotePulled"));
        } else {
          toast.success(t("editorUi.remotePushed"));
        }
      })
      .catch((error) => {
        console.warn("[editor] remote note pull skipped:", error);
      });
    return () => { cancelled = true; };
  }, [activeNoteIdForVersion, actions, t]);
  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<{ noteId: string; version: number }>).detail;
      if (detail?.noteId === activeNoteIdForVersion && typeof detail.version === "number") {
        setLatestRecordVersion(detail.version);
      }
    };
    window.addEventListener(VERSION_RECORD_CREATED_EVENT, handler);
    return () => window.removeEventListener(VERSION_RECORD_CREATED_EVENT, handler);
  }, [activeNoteIdForVersion]);
  const [showOutline, setShowOutline] = useState<boolean>(() => userPrefs.outlineDefaultOpen);
  // 大纲总开关（会话级）：false = mini 刻度条 + 悬浮/钉住；true = 连 mini 一并隐藏、完全无痕，
  // 仅经 ⋯ 菜单「显示大纲」唤回。切笔记不重置（隐藏是明确意图）。
  const [outlineHidden, setOutlineHidden] = useState(false);
  // 大纲浮层的挂载宿主（note-theme-surface 本体）：portal 进去才能继承笔记主题色，
  // 并与正文共用同一张「纸」——否则退化成贴在纸上的一块灰卡片。
  const [editorSurfaceEl, setEditorSurfaceEl] = useState<HTMLDivElement | null>(null);
  // 视图级只读：除了 DB 的 isLocked，还有用户偏好带来的"会话锁"。
  // 新笔记打开时如果启用了 lockOnOpen 偏好，就把当前笔记 id 加入集合，
  // 编辑器变为只读，用户需要点解锁按钮移除，从而恢复编辑能力。
  // 下一次打开新笔记时再次按偏好应用，不影响其它笔记。
  // 这样做的好处是：不污染笔记的 isLocked 字段，也不会触发协作广播 / 权限检查。
  const [viewLockedIds, setViewLockedIds] = useState<Set<string>>(() => new Set());
  // 用 ref 让 yDoc/snapshot/flushToLocal 等长驻闭包引用最新值。
  // 否则可能读到旧值，导致偏好刚关之后还会往"已锁定的笔记"写 / 写 yDoc。
  const viewLockedIdsRef = useRef(viewLockedIds);
  viewLockedIdsRef.current = viewLockedIds;
  const [headings, setHeadings] = useState<NoteEditorHeading[]>([]);
  const scrollToRef = useRef<((pos: number) => void) | null>(null);
  const handleEditorReady = useCallback((scrollTo: (pos: number) => void) => {
    scrollToRef.current = scrollTo;
  }, []);
  const { visible: keyboardVisible } = useKeyboardVisible();

  /**
   * 当前视图级有效锁定状态：DB 的 isLocked **加** 用户偏好带来的"会话锁"。
   *
   * 它影响所有"只读即禁用"判断：编辑器 editable、删除按钮、AI 写作、移动到回收站。
   * Y.Doc 协作笔记优先，但收藏等元素仍然走 isLocked
   * 判断。会话锁也应阻止用户在"被保护笔记"上偷偷 pin / 收藏。
   */
  const isViewLocked = !!activeNote && viewLockedIds.has(activeNote.id);
  const isTrashed = !!activeNote?.isTrashed;
  const noteSwitchPending = !!noteLoadingState.pendingNoteId;
  const effectiveLocked = !!activeNote?.isLocked || isViewLocked || isTrashed || noteSwitchPending;
  const canEditActiveNote = canWriteNote(activeNote);
  // 大纲只属于「富文本 / Markdown」类文档：board / mindmap / pdf / plain 没有标题层级，
  // 不渲染右缘刻度条与面板，也不显示顶栏/⋯ 菜单里的大纲开关（否则是空面板 + 假入口）。
  const noteFormat = activeNote?.contentFormat ?? "tiptap-json";
  const outlineSupported = !["board", "mindmap", "pdf", "docx", "plain"].includes(noteFormat);
  // 大纲宿主开关：全屏专注、用户隐藏（outlineHidden）或文档类型不支持时整体不渲染（连 mini 刻度条都没有）。
  const showDesktopOutlineHost = !state.editorFullscreen && !outlineHidden && outlineSupported;

  // 布局模式切换（原悬浮按钮已删除，入口移到 ⋯ More 菜单）。
  // 复用 NoteWorkspaceLayoutController 的自动折叠/持久化逻辑：
  // 切换 noteListCollapsed 时它会自动记录用户偏好，无需在此 persist。
  const currentLayout: "standard" | "three-column" | "focus" = state.editorFullscreen
    ? "focus"
    : state.noteListCollapsed
      ? "standard"
      : "three-column";
  const selectLayout = (mode: "standard" | "three-column" | "focus") => {
    if (mode === "focus") {
      if (!state.editorFullscreen) actions.setEditorFullscreen(true);
    } else {
      if (state.editorFullscreen) actions.setEditorFullscreen(false);
      const wantCollapsed = mode === "standard";
      if (state.noteListCollapsed !== wantCollapsed) actions.toggleNoteListCollapsed();
    }
    setShowDesktopMoreMenu(false);
  };
  const compactMobileEditing = keyboardVisible && canEditActiveNote && !effectiveLocked;

  /** 匿名文档没有知识树/页签入口，记录来源笔记以便“返回”。 */
  useEffect(() => subscribeOpenInternalNoteLink(async ({ noteId }) => {
    const sourceNoteId = activeNoteRef.current?.id ?? null;
    await loadNote({
      noteId,
      summary: { title: t("editor.noteLoading"), notebookId: "" },
      request: () => api.getNote(noteId),
      onSuccess: (target) => {
        if (target.isUnlisted === 1 && sourceNoteId && sourceNoteId !== target.id) {
          writeAnonymousReturnNoteId(sourceNoteId);
        } else if (target.isUnlisted !== 1) {
          writeAnonymousReturnNoteId(null);
        }
        actions.setActiveNote(target);
      },
    });
  }), [actions, loadNote, t]);

  const exitAnonymousNote = useCallback(() => {
    const returnNoteId = readAnonymousReturnNoteId();
    writeAnonymousReturnNoteId(null);
    if (!returnNoteId) {
      actions.setActiveNote(null);
      return;
    }
    void loadNote({
      noteId: returnNoteId,
      summary: { title: t("editor.noteLoading"), notebookId: "" },
      request: () => api.getNote(returnNoteId),
      onSuccess: (note) => actions.setActiveNote(note),
      onError: () => actions.setActiveNote(null),
    });
  }, [actions, loadNote, t]);

  // �бʼ�ʱ��ƫ��Ӧ��"�򿪼�����"��
  // ����ֻ�� activeNote.id �仯ʱ��һ�Σ������� prefs.lockOnOpen���������û���
  // �������ѿ��شӿ��е��أ������̰ѵ�ǰ�ʼǵĻỰ��Ҳ�����������"�Ҹջ��ڿ���
  // �ܱ����ʼǱ�͵͵������"����ֱ�ۡ����صı仯ֻӰ��"�´δ��±ʼ�ʱ"�ĳ�ֵ��
  useEffect(() => {
    const id = activeNote?.id;
    if (!id) return;
    if (userPrefs.lockOnOpen) {
      setViewLockedIds((prev) => {
        if (prev.has(id)) return prev;
        const next = new Set(prev);
        next.add(id);
        return next;
      });
    }
    // 大纲默认开关：每次打开笔记时按当前偏好刷新一次，保证用户设置生效。
    // 偏好更新后第一次打开笔记才生效，中途手动切换大纲仍然在当前笔记
    // 保持，直到再次打开笔记时偏好覆盖。这是大多数用户期望的行为。
    setShowOutline(userPrefs.outlineDefaultOpen);
    // 这里 disable react-hooks/exhaustive-deps：lockOnOpen / outlineDefaultOpen
    // 变化不应该触发重新应用，否则用户随时调整偏好时会造成意外抖动 / 强制展开。
    // 当前打开的笔记，只有切换笔记、大纲只有在"打开笔记"时才生效。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeNote?.id]);

  const toggleEditorFullscreen = useCallback(() => {
    actions.setEditorFullscreen(!state.editorFullscreen);
  }, [actions, state.editorFullscreen]);

  const [showMobileMenu, setShowMobileMenu] = useState(false);
  const [showDesktopMoreMenu, setShowDesktopMoreMenu] = useState(false);
  // 导出三级菜单（桌面端更多菜单内的级联子菜单）
  const [exportSubmenuOpen, setExportSubmenuOpen] = useState(false);
  const [exportSubmenuPos, setExportSubmenuPos] = useState<{ top: number; left: number } | null>(null);
  const exportTriggerRef = useRef<HTMLButtonElement>(null);
  const exportCloseTimer = useRef<number | null>(null);
  // 成员与权限对话框（当前笔记对应的知识树节点）
  const [permissionsNode, setPermissionsNode] = useState<KnowledgeTreeNode | null>(null);
  const [showMobileMoveMenu, setShowMobileMoveMenu] = useState(false);
  const [showMobileOutline, setShowMobileOutline] = useState(false);
  const [showShareModal, setShowShareModal] = useState(false);
  const [showVersionHistory, setShowVersionHistory] = useState(false);
  // 恢复历史版本时自增，作为编辑器 key 的一部分强制重挂载（编辑器不会响应 note.content 变化）
  const [contentRevision, setContentRevision] = useState(0);
  const [showSaveVersionDialog, setShowSaveVersionDialog] = useState(false);
  const [showCommentPanel, setShowCommentPanel] = useState(false);
  const [showAttachmentsPanel, setShowAttachmentsPanel] = useState(false);
  const [showBacklinksPanel, setShowBacklinksPanel] = useState(false);
  const [backlinksCount, setBacklinksCount] = useState<number | null>(null);
  const [backlinksLoading, setBacklinksLoading] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const mobileMenuRef = useRef<HTMLDivElement | null>(null);
  const desktopMoreMenuRef = useRef<HTMLDivElement | null>(null);
  const exportSubmenuRef = useRef<HTMLDivElement | null>(null);

  // 纯 HTML 预览模式：当
  // 笔记内容被保存为 HTML 格式（如 clipper 导入）时自动进入只读预览，
  // 用户需要手动切换到 Tiptap 编辑器（会有格式丢失风险）。
  const [htmlPreviewMode, setHtmlPreviewMode] = useState(
    // 首帧即判定：HTML 笔记第一帧就渲染预览，避免先挂载 Tiptap 触发未授权 <img> 请求
    () => !!activeNote && detectFormat(activeNote.content) === "html",
  );
  // 切换笔记的第一帧：内容尚未被切换效果归位，此期间 HTML 笔记仍按预览渲染
  const previewInitializedNoteIdRef = useRef(activeNote?.id);
  const isPendingHtmlNoteSwitch = previewInitializedNoteIdRef.current !== activeNote?.id
    && !!activeNote && detectFormat(activeNote.content) === "html";
  const shouldRenderHtmlPreview = htmlPreviewMode || isPendingHtmlNoteSwitch;
  const [showHtmlEditWarning, setShowHtmlEditWarning] = useState(false);
  // 记住当前笔记的原始格式是否为 HTML。
  // 切换到编辑模式后，内容会被 normalize 为 Markdown，此时 detectFormat 返回 "md"。
  // 如果仅靠 detectFormat 判断，切换按钮会消失，用户无法切回预览模式。
  // 所以需要单独记录，让按钮始终可见。
  const [noteIsHtml, setNoteIsHtml] = useState(false);
  // 全新只读模式：当笔记是完整 HTML 文档（含 <!DOCTYPE ...>）时，不支持编辑，只显示预览按钮。
  const [noteIsFullHtmlDoc, setNoteIsFullHtmlDoc] = useState(false);

  // 编辑器模式（MD / Tiptap）：初始值来自 URL / localStorage，可随时切换。
  const [editorMode, setEditorMode] = useState<EditorMode>(() => resolveEditorMode());
  /**
   * 当前编辑器（Tiptap 或 Markdown）暴露的命令式方法。
   * EditorPane 只需要"命令 flush"等极简方法，切换编辑器、切换笔记、判断当前
   * 粘贴行为等仍然走 onUpdate 回调。
   */
  const editorHandleRef = useRef<NoteEditorHandle | null>(null);

  const handleToggleHtmlPreviewMode = useCallback(async () => {
    if (htmlPreviewMode) {
      setShowHtmlEditWarning(true);
      return;
    }

    try { await editorHandleRef.current?.flushSave(); } catch {}
    setHtmlPreviewMode(true);
  }, [htmlPreviewMode]);

  /** 用于在编辑器模式切换时，防止用户连点导致重复 PUT / mount 竞态。 */
  const modeSwitchInflightRef = useRef<boolean>(false);
  const [modeSwitching, setModeSwitching] = useState(false);

  /**
   * ���һ�� handleUpdate ������ PUT Promise��
   *
   * ��;���༭��ģʽ�л�ʱ�� RTE �� debounce �պ��� 500ms ǰ fire ���� PUT ����;�У�
   * ��ʹ�л�ʱ `discardPending()` ���˱��� timer Ҳ�޷���ֹ������ڷɵ�����
   * �����ǽ�����Ҫ��һ�δ�ͬ version ��"�淶�� PUT"�����߲�������ɣ�
   *   - �ȵ��� bump version=N+1�����ߴ��� version=N �� 409
   *   - 409 reconcile �������� version �ط�"����"�����ܰ� notes.content д��
   *     �� Tiptap JSON��ȡ���ڵ�����򣩣������л��ɹ�������
   *
   * �����toggleEditorMode ����ʱ await �� promise���� in-flight �� handleUpdate
   * ���꣨handleUpdate ���Ѿ����� 409/���� version����֮�����ǵĹ淶�� PUT �õ�
   * ����"������û�� in-flight"�İ汾�ţ����԰�ȫ������
   */
  const saveInflightRef = useRef<Promise<void> | null>(null);

  // EDITOR-UNIFICATION (6.1): 记录「当前这篇 markdown 笔记本次保存是否升级为
  // tiptap-json」。首帧为 null；handleUpdate 里判定后写入，sendOnce 与成功回写
  // 共用，笔记切换时重置，避免提示/格式迁移串到别的笔记。
  const mdUpgradeRef = useRef<{ noteId: string; active: boolean } | null>(null);

  /**
   * �л� MD ? Tiptap��
   *
   * ����Э��� `docs/editor-mode-switch.md`�����ɲ��裺
   *   1) ���������ȥ�� / Эͬδ sync ʱ�ܾ�
   *   2) ��¼ preSwitchNote ���գ�ʧ�ܻع��ã�
   *   3) await saveInflightRef����ֹ�� handleUpdate ���� PUT��
   *   4) ȡ��ǰ�༭�� snapshot
   *   5) flush / discardPending��������
   *   6) MD��RTE���� yDoc ���� activeNote
   *   7) RTE��MD��normalizeToMarkdown + �淶�� PUT�����ֹ��� / syncToYjs��
   *   8) ʧ�ܻع� preSwitchNote���ɹ����ύ�����ã�persistEditorMode / clearForcedModeFromUrl / setEditorMode��
   *   9) MD��RTE��releaseYjsRoom
   */
  const toggleEditorMode = useCallback(async () => {
    if (modeSwitchInflightRef.current) return;

    // �� ��ڣ�CRDT δ sync ʱ�ı��� + �������ڣ�D4/UX6+UX7��
    // ------------------------------------------------------------------
    // collabReady=true ��ʾ�ѷ��� y:join �� synced=false ��������˻�û������
    // state �㲥��������ʱ yDoc.getText("content") �����ǿմ��� IDB �¾ɻ��档
    // MD��RTE ��ݴ˻��� activeNote �� �û�������뱻����Ϊ�ա�
    //
    // ���� collabSynced �� provider/WS �쳣��Զ���� false����ֹ�л�����û�
    // ������ MD ģʽ�������û��������� 10+ ���ӣ�����˸�Ϊ"���ε��ǿ���л�"��
    //   1st click��toast ���� + ��¼ʱ�������ֹ�л�
    //   3s �� 2nd click����Ϊ�û�����л������У��û��е����ܶ��ֵķ��գ�
    //   > 3s��ʱ������ڣ�������һ�ξ�������
    // i18n �İ����ֲ��䣬���ھ����İ���׷��"�ٴε����ǿ���л�"��
    if (collabReadyRef.current && !collabSyncedRef.current) {
      const now = Date.now();
      const last = lastUnsyncedClickAtRef.current;
      if (last && now - last < 3000) {
        // 2nd click in window �� ���У�ͬʱ���ʱ�����������
        console.warn(
          "[EditorPane] toggleEditorMode: user forced mode switch while CRDT not synced; " +
          "content may be incomplete if yDoc is stale",
        );
        lastUnsyncedClickAtRef.current = 0;
        // �䵽������������
      } else {
        lastUnsyncedClickAtRef.current = now;
        try {
          toast.warning(
            `${t("editor.modeSwitch.syncingToast")}，${t("editor.modeSwitch.forceHint")}。`,
            4000,
          );
        } catch { /* ignore */ }
        return;
      }
    } else {
      // ��ͬ����δ����Эͬ �� �������ʱ���
      lastUnsyncedClickAtRef.current = 0;
    }

    modeSwitchInflightRef.current = true;
    setModeSwitching(true);

    // �� �л�ǰ���գ�ʧ��ʱ�ع���D5��
    const preSwitchNote = activeNoteRef.current
      ? { ...activeNoteRef.current }
      : null;

    const fromMode = editorMode;
    const next: EditorMode = nextEditorMode(fromMode);

    try {
      // �� �ȴ� handleUpdate ����; PUT��D6�������� 2��
      //    ���ȵĺ�����淶�� PUT(v=N) �� debounce PUT(v=N) ������409 reconcile ʱ
      //    �ȵ��� bump v �󣬺����طŰѾ����ݸ��ǻ�����
      if (saveInflightRef.current) {
        try {
          await saveInflightRef.current;
        } catch {
          /* handleUpdate �ڲ��Ѵ���������ֻ�Ǵ��л� */
        }
      }

      // �� ȡ��ǰ�༭�����ݿ��գ�ͬ�������������� flushSave ���첽 PUT��
      let snapshot: { content: string; contentText: string } | null = null;
      try {
        snapshot = editorHandleRef.current?.getSnapshot?.() ?? null;
      } catch (err) {
        console.warn("[EditorPane] getSnapshot before switch failed:", err);
      }

      // �� ������ѡ�� flush ����
      //    - MD��RTE��flushSave ���� �ڲ� PUT ���� markdown�������� notes.content һ�£��޸�����
      //    - RTE��MD��discardPending ���� ���� Tiptap JSON PUT ��淶�� PUT ��̬
      try {
        if (fromMode === "md") {
          editorHandleRef.current?.flushSave();
        } else {
          editorHandleRef.current?.discardPending?.();
        }
      } catch (err) {
        console.warn("[EditorPane] flush/discard before switch failed:", err);
      }

      // �� MD��RTE��CRDT Ư�ƶ��� ���� �� yDoc ������ markdown ���� activeNote
      //    MD ������������ yText �activeNote.content ֻ�ڴ򿪱ʼ�ʱ����һ�Σ�
      //    �����TiptapEditor mount ʱ parseContent ���þ� note.content ��ʼ����
      if (fromMode === "md") {
        syncActiveNoteFromYDoc();
      }

      // �� RTE��MD��normalizeToMarkdown + �淶�� PUT
      //    ʧ��ʱ rollback + return�������� 4��
      if (fromMode === "tiptap") {
        const ok = await normalizeAndPersistOnSwitchRteToMd(snapshot, preSwitchNote);
        if (!ok) return;
      }

      // �� �������ύ
      //    ���и����÷��� setEditorMode ���棨avoid React18 "setState during render"��
      persistEditorMode(next);
      clearForcedModeFromUrl();
      setEditorMode(next);

      // ��״̬���������ɱ༭���� saving/error �İ���Ӧ��Խ���±༭��
      if (savedTimerRef.current) {
        clearTimeout(savedTimerRef.current);
        savedTimerRef.current = null;
      }
      actions.setSyncStatus("idle");

      try {
        toast.success(
          next === "md"
            ? t("editor.modeSwitch.successToMd")
            : t("editor.modeSwitch.successToTiptap"),
        );
      } catch { /* toast ������Ҳû��ϵ */ }

      // �� MD��RTE���ͷŷ���� y room�������� 3��
      //    ʧ�ܽ���¼��־����syncToYjs ���ƻ����´��л� MD ǰ����״̬��
      if (next === "tiptap" && preSwitchNote) {
        try {
          await api.releaseYjsRoom(preSwitchNote.id);
        } catch (err) {
          console.warn("[EditorPane] releaseYjsRoom after MD��RTE switch failed:", err);
        }
      }
    } finally {
      modeSwitchInflightRef.current = false;
      setModeSwitching(false);
    }
  // toggleEditorMode deps
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editorMode, actions, t]);
  // ---------------------------------------------------------------------------
  // toggleEditorMode ���ڲ��ӹ��̣����������Ȧ���Ӷȣ��� A1��
  // ---------------------------------------------------------------------------

  /**
   * MD��RTE ǰ���� yDoc ��ȡ���� markdown ���� activeNote��
   *
   * ֻ��ȡ ref���������հ�������˲���Ҫ useCallback��Ҳ��������ӵ�
   * toggleEditorMode �� deps �
   */
  function syncActiveNoteFromYDoc() {
    const yDocNow = collabYDocRef.current;
    const note = activeNoteRef.current;
    if (!yDocNow || !note || note.isLocked || viewLockedIdsRef.current.has(note.id)) return;
    try {
      const latestMd = yDocNow.getText("content").toString();
      if (latestMd && latestMd !== note.content) {
        actions.setActiveNote({
          ...note,
          content: latestMd,
          contentText: latestMd,
        });
      }
    } catch (err) {
      console.warn("[EditorPane] sync yDoc before switch failed:", err);
    }
  }

  /**
   * RTE��MD���� Tiptap JSON �淶��Ϊ markdown�������Ȼ��� activeNote��
   * �� PUT �ط���ˣ����ֹ��� + syncToYjs����
   *
   * ���� true ��ʾ�ɹ������� PUT�����Լ����ƽ� setEditorMode����
   * ���� false ��ʾ�淶�� PUT ʧ�ܲ�����ɻع���toggleEditorMode Ӧ��ǰ return����
   */
  async function normalizeAndPersistOnSwitchRteToMd(
    snapshot: { content: string; contentText: string } | null,
    preSwitchNote: ReturnType<typeof Object.assign> | null,
  ): Promise<boolean> {
    const note = activeNoteRef.current;
    if (!snapshot || !note || note.isLocked || viewLockedIdsRef.current.has(note.id)) return true;

    // snapshot.content ͨ���� Tiptap JSON �ַ���������ʶ��һ�¡�
    const fmt = detectFormat(snapshot.content);
    let normalizedMd = snapshot.content;
    let normalizedText = snapshot.contentText;
    if (fmt === "tiptap-json" || fmt === "html") {
      try {
        const md = normalizeToMarkdown(snapshot.content, snapshot.contentText);
        if (md) {
          normalizedMd = md;
          normalizedText = markdownToPlainText(md) || snapshot.contentText;
        }
      } catch (err) {
        console.warn("[EditorPane] normalize RTE��MD content failed:", err);
      }
    }

    // �����Ȼ������ MD �༭�� mount ʱ�����淶���������
    // ����ʹ���� PUT ʧ�ܣ�Ҳ�������Ա��� markdown ��Ⱦ��
    const needUpdate =
      normalizedMd !== note.content || normalizedText !== note.contentText;
    if (!needUpdate) return true;

    actions.setActiveNote({
      ...note,
      content: normalizedMd,
      contentText: normalizedText,
    });

    const noteId = note.id;
    const initialVersion = note.version;

    // syncToYjs=true �÷������ REST �ɹ���� yText ͬ���滻Ϊ��� markdown��
    // ��֤�´��л� MD ʱ y:join �õ��� state �� notes.content һ�¡�
    const sendNormalizePut = (version: number) =>
      api.updateNote(noteId, {
        content: normalizedMd,
        contentText: normalizedText,
        contentFormat: note.contentFormat,
        version,
        syncToYjs: true,
        writeSource: "manual-save",
      } as any);

    try {
      actions.setSyncStatus("saving");
      const updated = await sendNormalizePut(initialVersion);

      // ���� version / updatedAt��������� handleUpdate ���� 409
      if (updated && activeNoteRef.current?.id === noteId) {
        actions.setActiveNote({
          ...activeNoteRef.current,
          content: normalizedMd,
          contentText: normalizedText,
          version: updated.version,
          updatedAt: updated.updatedAt,
        });
        actions.updateNoteInList({
          id: updated.id,
          title: updated.title,
          contentText: updated.contentText,
          updatedAt: updated.updatedAt,
        });
        actions.setSyncStatus("saved");
        actions.setLastSynced(new Date().toISOString());
      }
      return true;
    } catch (err) {
      // Abort���бʼǣ��� idle ����������Ϊ�ɼ����л�
      if (isAborted(err)) {
        actions.setSyncStatus("idle");
        return true;
      }
      if (is409Error(err)) {
        try {
          saveDraft({
            noteId,
            editorMode: "md",
            content: normalizedMd,
            contentText: normalizedText,
            title: note.title,
            baseVersion: typeof (err as any)?.currentVersion === "number" ? (err as any).currentVersion : initialVersion,
            savedAt: Date.now(),
          });
        } catch { /* ignore */ }
      }
      console.warn("[EditorPane] normalize PUT on mode switch failed:", err);
      actions.setSyncStatus("error");

      // �ع� activeNote�����Ȿ�� content �ѱ� normalizedMd ���ǵ� editorMode û��
      // ������ Tiptap �� markdown �� JSON ���� �� �༭���Ӿ����ң�
      if (preSwitchNote && activeNoteRef.current?.id === (preSwitchNote as any).id) {
        actions.setActiveNote(preSwitchNote as any);
      }
      try { toast.error(t("editor.modeSwitch.failRollback")); } catch { /* ignore */ }
      return false;
    }
  }

  /**
   * �л��ʼǣ�activeNote.id �仯��ǰ��Ҳ�ѵ�ǰ�༭���� debounce ����ˢһ�Σ�
   * ��ֹ"д��һ������ �� 500ms �ڶ���"��
   */
  const lastActiveIdRef = useRef<string | null>(activeNote?.id ?? null);
  const skipNextSwitchFlushForNoteIdRef = useRef<string | null>(null);
  useEffect(() => {
    const prevId = lastActiveIdRef.current;
    const nextId = activeNote?.id ?? null;
    if (prevId && prevId !== nextId) {
      if (skipNextSwitchFlushForNoteIdRef.current === prevId) {
        skipNextSwitchFlushForNoteIdRef.current = null;
      } else {
        try { editorHandleRef.current?.flushSave(); } catch { /* ignore */ }
      }
      // 版本记录收敛：切走笔记不再触发会话结束快照（只有 Ctrl+S/已同步/定时保存落记录）
    }
    lastActiveIdRef.current = nextId;
  }, [activeNote?.id]);

  // ������ P2-5: ��ǰ�༭��ģʽ ref���� handleUpdate ͬ��д�ݸ��ã� ������������������������������
  const editorModeRef = useRef<EditorMode>(editorMode);
  useEffect(() => { editorModeRef.current = editorMode; }, [editorMode]);

  // ������ P1-3: ҳ�汻ж�� / ����ʱǿ�ưѵ�ǰ�༭������д�뱾�زݸ� + ���߶��� ������������
  // �����������ƶ��� webview ��ϵͳ���ա�ˢ�¡��� Tab���е���̨��ɱ��
  // ���������첽 PUT��pagehide �� fetch �ᱻ��ֹ����ֻ��д localStorage ͬ�����̣�
  //   1) saveDraft д���زݸ壨�´δ�ͬ�ʼǿɻָ���
  //   2) enqueue д���߶��У��´ν� app �Զ� flush��
  useEffect(() => {
    const flushToLocal = () => {
      const note = activeNoteRef.current;
      if (!note || note.isLocked || viewLockedIdsRef.current.has(note.id)) return;
      let snap: { content: string; contentText: string } | null = null;
      try {
        snap = editorHandleRef.current?.getSnapshot?.() ?? null;
      } catch { /* ignore */ }
      if (!snap || typeof snap.content !== "string") return;
      if (snap.content === note.content) return;
      // 1) �ݸ壨ͬ����������������
      try {
        saveDraft({
          noteId: note.id,
          editorMode: editorModeRef.current,
          content: snap.content,
          contentText: snap.contentText || "",
          title: note.title,
          baseVersion: note.version,
          savedAt: Date.now(),
        });
      } catch { /* ignore */ }
      // 2) ���߶��У��´����� flush��
      // 在线重载、热更新和切后台会触发此路径；常规保存失败会自行入队，
      // 因此在线时只保留草稿，避免将旧版本快照留待下次自动重放。
      if (navigator.onLine) return;

      try {
        enqueueOfflineMutation({
          type: "updateNote",
          noteId: note.id,
          url: `/notes/${note.id}`,
          method: "PUT",
          body: {
            title: note.title,
            content: snap.content,
            contentText: snap.contentText,
            contentFormat: note.contentFormat,
            version: note.version,
          },
        });
      } catch { /* ignore */ }
    };

    const onPageHide = () => flushToLocal();
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") flushToLocal();
    };
    // beforeunload ������������ر�/ˢ��ʱ�������ƶ��˲�һ���ɿ�������� pagehide
    const onBeforeUnload = () => flushToLocal();

    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, []);

  // ʹ�� ref ׷�����µ� activeNote������ handleUpdate �հ����ù���
  const activeNoteRef = useRef(activeNote);
  activeNoteRef.current = activeNote;
  const syncStatusRef = useRef(syncStatus);
  syncStatusRef.current = syncStatus;

  const convertActiveNoteFormat = useCallback(async ({
    noteId,
    targetFormat,
  }: NoteFormatConversionRequest) => {
    const initialNote = activeNoteRef.current;
    if (!initialNote || initialNote.id !== noteId || modeSwitchInflightRef.current) return;
    if (initialNote.isLocked || viewLockedIdsRef.current.has(noteId)) {
      toast.warning(t("editorUi.unlockBeforeConvert"));
      return;
    }

    modeSwitchInflightRef.current = true;
    setModeSwitching(true);
    let snapshot: { content: string; contentText: string } | null = null;

    try {
      snapshot = editorHandleRef.current?.getSnapshot?.() ?? {
        content: initialNote.content,
        contentText: initialNote.contentText,
      };
      editorHandleRef.current?.discardPending?.();

      if (saveInflightRef.current) {
        try { await saveInflightRef.current; } catch { /* 使用当前编辑器快照继续转换 */ }
      }
      if (activeNoteRef.current?.id !== noteId) return;

      const persisted = await api.getNote(noteId);
      const converted = convertNoteContent(
        snapshot.content,
        snapshot.contentText,
        targetFormat,
      );
      actions.setSyncStatus("saving");
      const updated = await api.updateNoteConfirmed(noteId, {
        ...converted,
        version: persisted.version,
        ...(targetFormat === "markdown" ? { syncToYjs: true } : {}),
        writeSource: "manual-save",
      } as any);

      activeNoteRef.current = updated;
      actions.setActiveNote(updated);
      actions.updateNoteInList({
        id: updated.id,
        contentText: updated.contentText,
        contentFormat: updated.contentFormat,
        updatedAt: updated.updatedAt,
        version: updated.version,
      });
      actions.updateNoteTab({
        id: updated.id,
        contentFormat: updated.contentFormat,
        updatedAt: updated.updatedAt,
      });

      const nextMode: EditorMode = targetFormat === "markdown" ? "md" : "tiptap";
      persistEditorMode(nextMode);
      clearForcedModeFromUrl();
      setEditorMode(nextMode);
      editorModeRef.current = nextMode;
      try { clearDraft(noteId); } catch { /* ignore */ }

      if (targetFormat === "tiptap-json") {
        try { await api.releaseYjsRoom(noteId); } catch { /* 下次打开时会重新建立房间 */ }
      }

      actions.setSyncStatus("saved");
      actions.setLastSynced(new Date().toISOString());
      actions.refreshNotes();
      window.dispatchEvent(new CustomEvent("baseforge:knowledge-tree-changed", {
        detail: { reason: "note-format-converted", noteId },
      }));
      toast.success(targetFormat === "markdown" ? t("editorUi.convertedToMarkdown") : t("editorUi.convertedToRichText"));
    } catch (error) {
      console.error("[EditorPane] convert note format failed:", error);
      const current = activeNoteRef.current;
      if (snapshot && current?.id === noteId) {
        const restored = {
          ...current,
          content: snapshot.content,
          contentText: snapshot.contentText,
        };
        activeNoteRef.current = restored;
        actions.setActiveNote(restored);
        try {
          saveDraft({
            noteId,
            editorMode: editorModeRef.current,
            content: snapshot.content,
            contentText: snapshot.contentText,
            title: restored.title,
            baseVersion: restored.version,
            savedAt: Date.now(),
          });
        } catch { /* ignore */ }
      }
      actions.setSyncStatus("error");
      toast.error(t("editorUi.convertFailed"));
    } finally {
      modeSwitchInflightRef.current = false;
      setModeSwitching(false);
    }
  }, [actions, t]);

  useEffect(() => {
    const handleRequest = (event: Event) => {
      const detail = (event as CustomEvent<NoteFormatConversionRequest>).detail;
      if (!detail?.noteId || !detail.targetFormat) return;
      void convertActiveNoteFormat(detail);
    };
    window.addEventListener(REQUEST_NOTE_FORMAT_CONVERSION_EVENT, handleRequest);
    return () => window.removeEventListener(REQUEST_NOTE_FORMAT_CONVERSION_EVENT, handleRequest);
  }, [convertActiveNoteFormat]);



  // ---------------------------------------------------------------------------
  // Phase 2: ʵʱЭ�� ���� Presence / ���� / Զ�̸�����ʾ
  // ---------------------------------------------------------------------------
  /** Զ�̸��º���������˱�����ͬһƪ�ʼǣ���ʾ�û����¼��� / ������ͻ */
  const lastAutoAppliedRemoteRef = useRef<string>("");
  /** Զ��ɾ����� */
  const [remoteDelete, setRemoteDelete] = useState<{ actorUserId?: string; trashed?: boolean } | null>(null);

  // ������ P2-5: δ����ݸ�ָ���ʾ ����������������������������
  // �򿪱ʼ�ʱ����������� baseVersion <= server.version �� savedAt > server.updatedAt
  // �Ĳݸ壬�򵯳��ָ���ʾ�������������ϴ����� / �����˳������½��롣
  const [pendingDraft, setPendingDraft] = useState<NoteDraft | null>(null);
  // handleUpdate ������Ŷ��壬������ ref ����"ʹ��δ��ʼ������"
  const handleUpdateRef = useRef<
    | ((data: { content?: string; contentText?: string; title: string }) => Promise<void>)
    | null
  >(null);
  const handleEditorUpdate = useCallback(async (data: NoteEditorUpdatePayload) => {
    await handleUpdateRef.current?.(data);
  }, []);

  const handleLocalMirrorUpdate = useCallback((data: NoteEditorUpdatePayload) => {
    const current = activeNoteRef.current;
    if (!current || (data._noteId && data._noteId !== current.id)) return;
    publishEditorSplitMirrorUpdate(current.id, data);
  }, []);

  const persistPendingConflictSnapshot = useCallback((detail: NoteConflictAutoResolvedDetail): boolean => {
    const current = activeNoteRef.current;
    if (!current || current.id !== detail.note.id) return false;

    const editorHandle = editorHandleRef.current;
    if (editorHandle) {
      let snapshot: ReturnType<NonNullable<NoteEditorHandle["getSnapshot"]>> = null;
      try {
        snapshot = editorHandle.getSnapshot?.() ?? null;
      } catch {
        return false;
      }
      if (!snapshot) return false;

      const snapshotTitle = snapshot.title ?? current.title;
      if (shouldPersistPendingConflictSnapshot(snapshot, current.title, detail)) {
        preserveNoteSyncConflictSnapshot(current.id, {
          version: current.version,
          title: snapshotTitle,
          content: snapshot.content,
          contentText: snapshot.contentText,
          contentFormat: current.contentFormat,
        }, current.version, detail.note);
        editorHandle.discardPending?.();
        const localNote = {
          ...current,
          title: snapshotTitle,
          content: snapshot.content,
          contentText: snapshot.contentText,
        };
        activeNoteRef.current = localNote;
        actions.setActiveNote(localNote);
        return false;
      }
      editorHandle.discardPending?.();
    }

    activeNoteRef.current = detail.note;
    actions.setActiveNote(detail.note);
    return true;
  }, [actions]);

  useEffect(() => {
    const handleAutoResolvedConflict = (event: Event) => {
      const detail = (event as CustomEvent<NoteConflictAutoResolvedDetail>).detail;
      if (!detail?.note || !detail.resolvedLocal) return;
      persistPendingConflictSnapshot(detail);
    };
    window.addEventListener(NOTE_CONFLICT_AUTO_RESOLVED_EVENT, handleAutoResolvedConflict);
    return () => window.removeEventListener(NOTE_CONFLICT_AUTO_RESOLVED_EVENT, handleAutoResolvedConflict);
  }, [persistPendingConflictSnapshot]);

  useEffect(() => {
    const prepareSplitClose = (event: Event) => {
      const noteId = readEditorSplitCloseNoteId(event);
      const current = activeNoteRef.current;
      if (!current || (noteId && current.id !== noteId)) return;

      persistCurrentEditorSnapshotDraft();
      try {
        const snapshot = editorHandleRef.current?.getSnapshot?.();
        if (snapshot && typeof snapshot.content === "string") {
          const next = {
            ...current,
            title: snapshot.title ?? current.title,
            content: snapshot.content,
            contentText: snapshot.contentText,
          };
          activeNoteRef.current = next;
          actions.setActiveNote(next);
        }
      } catch {
        /* flushSave below remains the fallback when a snapshot is unavailable. */
      }

      try { editorHandleRef.current?.flushSave(); } catch { /* ignore */ }
    };

    const publishRequestedMirror = (event: Event) => {
      const noteId = readEditorSplitCloseNoteId(event);
      const current = activeNoteRef.current;
      if (!noteId || !current || current.id !== noteId) return;
      const snapshot = editorHandleRef.current?.getSnapshot?.();
      if (!snapshot) return;
      publishEditorSplitMirrorUpdate(noteId, {
        title: snapshot.title ?? current.title,
        content: snapshot.content,
        contentText: snapshot.contentText,
        _noteId: noteId,
      });
    };

    window.addEventListener(PREPARE_EDITOR_SPLIT_CLOSE_EVENT, prepareSplitClose);
    window.addEventListener(REQUEST_EDITOR_SPLIT_MIRROR_EVENT, publishRequestedMirror);
    return () => {
      window.removeEventListener(PREPARE_EDITOR_SPLIT_CLOSE_EVENT, prepareSplitClose);
      window.removeEventListener(REQUEST_EDITOR_SPLIT_MIRROR_EVENT, publishRequestedMirror);
    };
  }, [actions]);

  // �л��ʼ�ʱ��Ȿ�زݸ�
  useEffect(() => {
    setPendingDraft(null);
    // �����ʼǣ������򱾻Ựƫ�����������ݸ�ָ���ʾ������Ȼ���뼴ֻ����
    // û��"�ָ�δ��������"�����壬���������û�����Ϊ��ʧЧ��
    if (!activeNote || activeNote.isLocked || viewLockedIdsRef.current.has(activeNote.id)) return;
    let draft: NoteDraft | null = null;
    try { draft = loadDraft(activeNote.id); } catch { draft = null; }
    if (!draft) return;
    if (
      shouldOfferRestore(
        draft,
        activeNote.version,
        activeNote.updatedAt,
        activeNote.content,
        activeNote.title,
      )
    ) {
      setPendingDraft(draft);
    } else {
      // ʵ��������һ�£������˸��£� �� ֱ������ݸ�����´λ���ʾ
      try { clearDraft(activeNote.id); } catch { /* ignore */ }
    }
  }, [activeNote?.id, activeNote?.version, activeNote?.updatedAt]);

  /** �ָ��ݸ壺�ѱ��زݸ�����д�� activeNote���ñ༭������װ�ز����� PUT */
  const handleRestoreDraft = useCallback(async () => {
    const draft = pendingDraft;
    const note = activeNoteRef.current;
    if (!draft || !note || draft.noteId !== note.id) return;
    setPendingDraft(null);
    // ֱ�ӰѲݸ�д�� activeNote���༭�����ȡ note.content ����װ��
    actions.setActiveNote({
      ...note,
      content: draft.content,
      contentText: draft.contentText,
      title: draft.title,
    });
    // �����������棨������ putWithReconcile ·�������Զ�������ͻ��
    try {
      await handleUpdateRef.current?.({
        title: draft.title,
        content: draft.content,
        contentText: draft.contentText,
      });
    try { toast.success(t("editor.draftRestored")); } catch {}
    } catch {
      // handleUpdate �ڲ��Ѵ�������
    }
  }, [pendingDraft, actions, t]);

  /** �����ݸ� */
  const handleDiscardDraft = useCallback(() => {
    const draft = pendingDraft;
    if (!draft) return;
    setPendingDraft(null);
    try { clearDraft(draft.noteId); } catch { /* ignore */ }
  }, [pendingDraft]);

  // ---------------------------------------------------------------------------
  // ��ǰ��¼�û���Ϣ
  // ---------------------------------------------------------------------------
  // selfUser ͬʱ������������
  //   1) useRealtimeNote �� selfUserId������"�Լ���"presence / note:updated ������
  //   2) Phase 3 Y.js CRDT �� awareness����ʾ������������ɫ��
  // ��˱����� useRealtimeNote ֮ǰ������������ʱ��������TDZ��������
  /** ��ǰ��¼�û���Ϣ������ awareness ��ʾ������������ɫ */
  const [selfUser, setSelfUser] = useState<{ userId: string; username: string } | null>(() => {
    try {
      const cachedId = localStorage.getItem("baseforge-self-userid");
      const cachedName = localStorage.getItem("baseforge-self-username");
      if (cachedId && cachedName) return { userId: cachedId, username: cachedName };
    } catch {}
    return null;
  });
  useEffect(() => {
    if (selfUser) return;
    let cancelled = false;
    api.getMe()
      .then((me: any) => {
        if (cancelled || !me?.id) return;
        try {
          localStorage.setItem("baseforge-self-userid", me.id);
          localStorage.setItem("baseforge-self-username", me.username || me.id);
        } catch {}
        setSelfUser({ userId: me.id, username: me.username || me.id });
      })
      .catch(() => { /* δ��¼/����ʧ�ܾ�Ĭ */ });
    return () => { cancelled = true; };
  }, [selfUser]);

  function getCurrentEditorSnapshot(): { content: string; contentText: string; title?: string } | null {
    try {
      const snap = editorHandleRef.current?.getSnapshot?.();
      return snap && typeof snap.content === "string" ? snap : null;
    } catch {
      return null;
    }
  }

  function persistCurrentEditorSnapshotDraft(): void {
    const current = activeNoteRef.current;
    if (!current || current.isLocked || viewLockedIdsRef.current.has(current.id)) return;
    const snapshot = getCurrentEditorSnapshot();
    if (!snapshot) return;
    const title = snapshot.title ?? current.title;
    if (
      snapshot.content === current.content
      && snapshot.contentText === current.contentText
      && title === current.title
    ) return;
    try {
      saveDraft({
        noteId: current.id,
        editorMode: editorModeRef.current,
        content: snapshot.content,
        contentText: snapshot.contentText,
        title,
        baseVersion: current.version,
        savedAt: Date.now(),
      });
    } catch {
      /* Local storage may be unavailable; flushSave still attempts the server write. */
    }
  }

  function hasLocalUnsavedChanges(): boolean {
    const cur = activeNoteRef.current;
    if (!cur) return false;
    if (syncStatusRef.current === "saving" || !!saveInflightRef.current) return true;
    const snap = getCurrentEditorSnapshot();
    if (!snap) return false;
    return snap.content !== cur.content
      || snap.contentText !== cur.contentText
      || (snap.title ?? cur.title) !== cur.title;
  }

  function getCollabMarkdownSnapshot(): string | null {
    const yDoc = collabYDocRef.current;
    if (!yDoc) return null;
    try {
      return yDoc.getText("content").toString();
    } catch {
      return null;
    }
  }

  function writeMarkdownToCollabYDoc(markdown: string) {
    const yDoc = collabYDocRef.current;
    if (!yDoc) return;
    const yText = yDoc.getText("content");
    yDoc.transact(() => {
      yText.delete(0, yText.length);
      if (markdown) yText.insert(0, markdown);
    });
  }

  function logSkippedRemoteApply(reason: string, noteId: string, remoteVersion: number) {
    const local = activeNoteRef.current;
    const yText = getCollabMarkdownSnapshot();
    console.warn("[EditorPane] skip active note remote refresh", {
      reason,
      noteId,
      localVersion: local?.version,
      remoteVersion,
      collabSynced: collabSyncedRef.current,
      yTextLength: yText?.length ?? null,
      providerStatus: collabProviderRef.current?.getStatus?.() ?? null,
    });
  }

  function applyFetchedRemoteNote(fresh: Note) {
    actions.setActiveNote(fresh);
    actions.updateNoteInList({
      id: fresh.id,
      title: fresh.title,
      contentText: fresh.contentText,
      updatedAt: fresh.updatedAt,
      version: fresh.version,
      isPinned: fresh.isPinned,
      isFavorite: fresh.isFavorite,
      isLocked: fresh.isLocked,
      isTrashed: fresh.isTrashed,
      notebookId: fresh.notebookId,
      workspaceId: fresh.workspaceId,
    } as any);
    actions.updateNoteTab({
      id: fresh.id,
      title: fresh.title,
      updatedAt: fresh.updatedAt,
      contentFormat: fresh.contentFormat,
      isLocked: fresh.isLocked,
      isTrashed: fresh.isTrashed,
      notebookId: fresh.notebookId,
    });
    actions.setLastSynced(new Date().toISOString());
  }

  async function applyRemoteNoteUpdate(msg: {
    noteId: string;
    version: number;
    updatedAt?: string;
    title?: string;
    contentText?: string;
    actorUserId?: string;
  }) {
    const cur = activeNoteRef.current;
    if (!isRemoteVersionNewer(cur, msg)) return;

    actions.updateNoteInList({
      id: msg.noteId,
      title: msg.title,
      contentText: msg.contentText,
      updatedAt: msg.updatedAt,
      version: msg.version,
    } as any);

    const applyKey = `${msg.noteId}:${msg.version}`;
    if (lastAutoAppliedRemoteRef.current === applyKey) return;

    try {
      const collabDoc = collabYDocRef.current;
      const beforeYText = getCollabMarkdownSnapshot();
      if (collabDoc && (!collabSyncedRef.current || beforeYText === "")) {
        try { collabProviderRef.current?.requestResync?.(); } catch { /* ignore */ }
      }

      const fresh = await api.getNote(msg.noteId);
      const latest = activeNoteRef.current;
      if (!latest || latest.id !== msg.noteId) return;
      if (latest.version >= fresh.version) return;

      const freshMarkdown = normalizeToMarkdown(fresh.content, fresh.contentText);
      const currentYText = getCollabMarkdownSnapshot();
      const yTextAlreadyFresh = currentYText !== null && currentYText === freshMarkdown;
      if (!yTextAlreadyFresh && hasLocalUnsavedChanges()) {
        logSkippedRemoteApply("local-unsaved", msg.noteId, fresh.version);
        return;
      }

      if (collabDoc && !yTextAlreadyFresh) {
        writeMarkdownToCollabYDoc(freshMarkdown);
      }

      lastAutoAppliedRemoteRef.current = applyKey;
      applyFetchedRemoteNote(fresh);
    } catch (e) {
      console.warn("[EditorPane] auto apply remote note failed:", e);
    }
  }

  async function checkActiveNoteRemoteVersion(reason: string) {
    const cur = activeNoteRef.current;
    if (!cur) return;
    try {
      const slim = await api.getNoteSlim(cur.id);
      const latest = activeNoteRef.current;
      if (!latest || latest.id !== cur.id) return;
      if (typeof slim.version === "number" && slim.version > latest.version) {
        await applyRemoteNoteUpdate({
          noteId: cur.id,
          version: slim.version,
          updatedAt: slim.updatedAt,
          title: slim.title,
          contentText: slim.contentText,
        });
      }
    } catch (e) {
      console.warn(`[EditorPane] active note version check failed (${reason}):`, e);
    }
  }

  const { presenceUsers, isConnected, setEditing: rtSetEditing } = useRealtimeNote({
    noteId: activeNote?.id ?? null,
    // ��ʽ���� selfUserId��EditorPane ������ selfUser��localStorage ���� + /api/me����
    // ֱ�Ӵ���ȥ������ hook �ڲ�"selfUserId Ϊ null ������"���µ�����ʾ
    // ���Լ��༭ʱ�� "XX ���ڱ༭ / XX �����˱ʼ�"����
    selfUserId: selfUser?.userId ?? null,
    onRemoteUpdate: (msg) => {
      void applyRemoteNoteUpdate(msg);
    },
    onRemoteDelete: (msg) => {
      const cur = activeNoteRef.current;
      if (!cur || cur.id !== msg.noteId) return;
      setRemoteDelete({ actorUserId: msg.actorUserId, trashed: msg.trashed });
    },
  });

  useEffect(() => {
    realtime.connect();
    const offListUpdated = realtime.on("note:list-updated", (msg: any) => {
      const note = msg?.note;
      if (!note?.id) return;
      actions.updateNoteInList({
        id: note.id,
        title: note.title,
        contentText: note.contentText,
        updatedAt: note.updatedAt,
        version: note.version,
        isPinned: note.isPinned,
        isFavorite: note.isFavorite,
        isLocked: note.isLocked,
        isTrashed: note.isTrashed,
        notebookId: note.notebookId,
        workspaceId: note.workspaceId,
      } as any);
      actions.updateNoteTab({
        id: note.id,
        title: note.title,
        updatedAt: note.updatedAt,
        contentFormat: note.contentFormat,
        isLocked: note.isLocked,
        isTrashed: note.isTrashed,
        notebookId: note.notebookId,
      });

      const cur = activeNoteRef.current;
      if (!isRemoteVersionNewer(cur, { noteId: note.id, version: note.version })) return;
      void applyRemoteNoteUpdate({
        noteId: note.id,
        version: note.version,
        updatedAt: note.updatedAt,
        title: note.title,
        contentText: note.contentText,
        actorUserId: msg?.actorUserId,
      });
    });
    return () => {
      offListUpdated();
    };
    // applyRemoteNoteUpdate 内部读取 ref；这里保持一次订阅，避免保存过程反复重订阅。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actions]);

  // �ƶ��˺�̨�ָ� / ����ָ� / WebSocket ����ʱ���ܴ���ʵʱ��Ϣ������һ�ε�ǰ�ʼǰ汾��
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") void checkActiveNoteRemoteVersion("visible");
    };
    const onOnline = () => void checkActiveNoteRemoteVersion("online");
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", onOnline);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", onOnline);
    };
    // checkActiveNoteRemoteVersion �Ǻ����������ڲ��� ref������Ҫ��Ϊ���������ذ�
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (isConnected) void checkActiveNoteRemoteVersion("ws-open");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isConnected, activeNote?.id]);

  // ---------------------------------------------------------------------------
  // Phase 3: Y.js CRDT Эͬ
  // ---------------------------------------------------------------------------

  /**
   * Phase 3 ����������
   *   - ʹ�� Markdown �༭����Tiptap JSON �޷�����ӳ�䵽 Y.Text��
   *   - �ʼ�δ����������ֱ̬��ֻ��������Эͬ��
   *   - ��֪��ǰ�û���Ϣ����Ϊ awareness ���ݣ�
   *   - �� activeNote
   *
   * ע�����˳�����Ҳ���á�������ֻһ�� client��y-collab �൱�ڿղ������������
   * ����������־û��������������Զ��ϲ���
   */
  // EDITOR-UNIFICATION (docs/product/EDITOR-UNIFICATION.md 6.2):
  // 编辑器统一后所有正文都由单一 Tiptap + REST PUT 保存。原 CodeMirror/Markdown
  // 编辑器走 Y.Text("content") 协作，本次统一暂不接协作（推迟到独立任务），故
  // 前端不再建立 Yjs 房间；旧笔记的 content 读时 parse 成 JSON 编辑，首次保存
  // 显式升级为 tiptap-json（见 handleUpdate）。注意保留 useYDoc 调用位置与结构，
  // 仅将 enabled 置 false，方便后续协作任务重新接入。
  const collabReady = false;
  const { doc: collabYDoc, provider: collabProvider, synced: collabSynced } = useYDoc({
    noteId: null,
    user: selfUser,
    enabled: collabReady,
  });

  /**
   * collabYDoc �� ref ����
   *
   * ������`toggleEditorMode`��������������壩��Ҫ���л�ǰ�� yDoc ��ȡ����
   * markdown ���� activeNote�������е� RTE ��������ٺ�������롣����
   * `toggleEditorMode` �������� `collabYDoc` ֮ǰ������ collabYDoc ֱ��д��
   * useCallback �ıհ��� deps����� TDZ������ render ʱ deps ������ֵ������
   * useYDoc ֮ǰ��collabYDoc ������ʱ������������ ref ��ӷ��ʼ��ɹ�ܡ�
   */
  const collabYDocRef = useRef<typeof collabYDoc>(null);
  collabYDocRef.current = collabYDoc;
  const collabProviderRef = useRef<typeof collabProvider>(null);
  collabProviderRef.current = collabProvider;

  /**
   * CRDT synced ״̬�� ref ����
   *
   * ��;��
   *   - toggleEditorMode ��Ҫ���л�ǰ�ж�"CRDT �Ƿ�����ɳ��� sync"��δ synced ʱ
   *     yDoc.getText("content") �����������ǿմ�����û�յ������ y:sync����
   *     ��ʱóȻ�е� RTE ��ѿ����ݵ����������ݻ��� activeNote���û��������ȫ����
   *   - ͬ���� ref ����ֱ������ collabSynced����� toggleEditorMode useCallback
   *     �� TDZ ���⣨����˳������ toggleEditorMode����
   *   - collabReadyRef ��������"û���� CRDT (MD��RTE ���� CRDT ģʽ)"��"���õ�δ sync"��
   */
  const collabSyncedRef = useRef<boolean>(false);
  collabSyncedRef.current = collabSynced;
  const collabReadyRef = useRef<boolean>(false);
  collabReadyRef.current = collabReady;

  /**
   * UX7 �������ڣ���¼�ϴ�"δ sync ʱ�����л�"��ʱ�����
   * ��һ�ε����toast ����+��¼ʱ�������ֹ�л���
   * 3 ���ڵڶ��ε������Ϊ�û�����л������У��ƹ� UX6 ��������
   * ���� 3 �룺ʱ������ڣ���Ϊ��һ��"��һ�ε��"��
   * �� ref �棬����Ⱦ render ѭ����
   */
  const lastUnsyncedClickAtRef = useRef<number>(0);

  // �л��ʼ�ʱ��պ��
  useEffect(() => {
    setRemoteDelete(null);
  }, [activeNote?.id]);

  // ���� �л��ʼ�ʱ�Զ���� HTML ��ʽ������Ԥ��ģʽ ����
  // ����ʼ����ݸ�ʽΪ "html"���Զ����� HTML Ԥ����������˵�����༭����
  useEffect(() => {
    if (!activeNote) return;
    previewInitializedNoteIdRef.current = activeNote.id;
    const fmt = detectFormat(activeNote.content);
    const isHtml = fmt === "html";
    const isFullDoc = isHtml && isFullHtmlDocument(activeNote.content);
    setHtmlPreviewMode(isHtml);
    setNoteIsHtml(isHtml);
    setNoteIsFullHtmlDoc(isFullDoc);
  }, [activeNote?.id]); // ֻ���л��ʼ�ʱ��⣬�༭�����в����Զ��л�

  // BACKLINKS-02: 切换笔记时加载反向链接数量
  useEffect(() => {
    if (!activeNote?.id) {
      setBacklinksCount(null);
      return;
    }
    let cancelled = false;
    setBacklinksLoading(true);
    api.getBacklinks(activeNote.id)
      .then((data) => {
        if (!cancelled) {
          setBacklinksCount(data.backlinks.length);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setBacklinksCount(null);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setBacklinksLoading(false);
        }
      });
    return () => { cancelled = true; };
  }, [activeNote?.id]);

  /** �� presence �з����û��������ں����ʾ�� */
  const findUsername = useCallback(
    (userId?: string) => {
      if (!userId) return undefined;
      const match = presenceUsers.find((u) => u.userId === userId);
      return match?.username;
    },
    [presenceUsers],
  );

  /** �û�ȷ��Զ��ɾ����ʾ����յ�ǰ�ʼǲ����б��Ƴ� */
  const handleAckRemoteDelete = useCallback(() => {
    const cur = activeNoteRef.current;
    if (cur) {
      actions.setActiveNote(null);
      actions.removeNoteFromList(cur.id);
      actions.removeNoteTab(cur.id);
      // ����վ��refreshNotes ������ӻ�"����վ"��ͼ
      actions.refreshNotes();
    }
    setRemoteDelete(null);
  }, [actions]);

  /** �༭̬�㲥��handleUpdate ����ʱ��ʱ�� editing=true��500ms ���Զ�ȡ�� */
  const editingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flagEditing = useCallback(() => {
    rtSetEditing(true);
    if (editingTimerRef.current) clearTimeout(editingTimerRef.current);
    editingTimerRef.current = setTimeout(() => {
      rtSetEditing(false);
      editingTimerRef.current = null;
    }, 1500);
  }, [rtSetEditing]);
  // ���ж��ʱ����
  useEffect(() => {
    return () => {
      if (editingTimerRef.current) clearTimeout(editingTimerRef.current);
    };
  }, []);

  // ����ж��ǰ���� flush��ˢ�¡��رձ�ǩ��
  useEffect(() => {
    const flushLifecycleSave = () => {
      persistCurrentEditorSnapshotDraft();
      try { editorHandleRef.current?.flushSave(); } catch { /* ignore */ }
    };
    window.addEventListener("beforeunload", flushLifecycleSave);
    window.addEventListener("pagehide", flushLifecycleSave);
    return () => {
      window.removeEventListener("beforeunload", flushLifecycleSave);
      window.removeEventListener("pagehide", flushLifecycleSave);
    };
  }, []);

  // NoteList/SidebarMobile �������л� activeNote ǰ�������¼������� Tiptap �յ��� note.id ��
  // ������ɱʼǵ� debounce�������л�ǰ 500ms �ڵı༭û����⡣
  useEffect(() => {
    const onBeforeNoteSwitch = () => {
      const noteId = activeNoteRef.current?.id ?? null;
      if (noteId && skipNextSwitchFlushForNoteIdRef.current === noteId) {
        skipNextSwitchFlushForNoteIdRef.current = null;
        return;
      }
      persistCurrentEditorSnapshotDraft();
      try { editorHandleRef.current?.flushSave(); } catch { /* ignore */ }
    };
    window.addEventListener("baseforge:before-note-switch", onBeforeNoteSwitch);
    return () => window.removeEventListener("baseforge:before-note-switch", onBeforeNoteSwitch);
  }, []);

  // Delete ��ɾ���ʼǿ�ݼ������ڱ༭��δ�۽�ʱ��Ч��
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Delete" && activeNote
          && !activeNote.isLocked
          && !viewLockedIdsRef.current.has(activeNote.id)) {
        // ��齹���Ƿ��ڱ༭���ڲ�������ڱ༭���ڣ�Delete ��Ӧ������ɾ�����֣�
        const activeEl = document.activeElement;
        const isInEditor = activeEl?.closest(".ProseMirror, .cm-editor") || activeEl?.tagName === "INPUT" || activeEl?.tagName === "TEXTAREA";
        if (!isInEditor) {
          e.preventDefault();
          setShowDeleteConfirm(true);
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [activeNote]);

  // ����ⲿ�ر��ƶ��˲˵�
  useEffect(() => {
    if (!showMobileMenu) return;
    const handler = (e: MouseEvent) => {
      if (mobileMenuRef.current && !mobileMenuRef.current.contains(e.target as Node)) {
        setShowMobileMenu(false);
        setShowMobileMoveMenu(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [showMobileMenu]);

  useEffect(() => {
    if (!showDesktopMoreMenu) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      // 导出级联子菜单用 portal 渲染在菜单之外，需一并视为“菜单内部”，
      // 否则点击子菜单按钮会先触发 mousedown 把整个菜单关掉，导致 onClick 不执行。
      const insideExportSubmenu = !!exportSubmenuRef.current && exportSubmenuRef.current.contains(target);
      if (
        desktopMoreMenuRef.current
        && !desktopMoreMenuRef.current.contains(target)
        && !insideExportSubmenu
      ) {
        setShowDesktopMoreMenu(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setShowDesktopMoreMenu(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [showDesktopMoreMenu]);

  const handleUpdate = useCallback(async (data: NoteEditorUpdatePayload) => {
    const currentNote = activeNoteRef.current;
    if (!currentNote || currentNote.isLocked || viewLockedIdsRef.current.has(currentNote.id)) return;

    if (typeof data.content === "string") {
      try {
        const content = stabilizeNoteContentForPersistence(data.content, currentNote.contentFormat);
        if (content !== data.content) data = { ...data, content };
      } catch (error) {
        reportTransientNoteImageSource(error, {
          operation: "handleEditorUpdate",
          noteId: currentNote.id,
        });
        return;
      }
    }

    // P0: 如果调度时的 noteId 与当前 activeNote 不一致，说明已切换笔记，跳过保存
    if (data._noteId && data._noteId !== currentNote.id) {
      console.warn("[handleUpdate] noteId mismatch, skipping save", { scheduled: data._noteId, current: currentNote.id });
      return;
    }

    if (shouldSkipUnchangedTitleOnlyUpdate(currentNote.title, data)) {
      return;
    }

    // Keep the app state on the editor's latest local snapshot. The duplicate split pane uses
    // this state as its live read-only mirror, and a remounted primary editor must never
    // initialize from the last server acknowledgement while a newer save is still in flight.
    const localNote = applyEditorUpdateToNote(currentNote, data);
    if (localNote !== currentNote) {
      activeNoteRef.current = localNote;
      actions.setActiveNote(localNote);
    }

    // P0: 空内容防护已移至后端（notes.ts suspicious_empty_update 拦截）。
    // 前端不拦截空内容保存，因为：
    //   1. Tiptap 空文档 JSON 不是空字符串，前端 guard 实际上不拦截 RTE 模式
    //   2. Markdown 空文档是空字符串，前端 guard 会错误拦截用户主动清空
    //   3. 后端 guard 同时检查 content 和 contentText，更准确

    // ������ P2-5: ���زݸ�˫���� ����������������������������
    // ÿ�� onUpdate fire ��**ͬ��**дһ�ݲݸ嵽 localStorage��ֻҪ�����κλ���
    // ��PUT ʧ�� / fetch ���� / ҳ�汻ɱ�����ˣ��´δ�ͬһ�ʼ����ܴӲݸ�ָ���
    if (data.content !== undefined) {
      try {
        scheduleDraftSave({
          noteId: currentNote.id,
          editorMode: editorModeRef.current,
          content: data.content,
          contentText: data.contentText || "",
          title: data.title,
          baseVersion: currentNote.version,
          savedAt: Date.now(),
        });
      } catch { /* ignore quota 等失败 */ }
    }

    // Phase 2: �㲥"�����ڱ༭"��1.5s �������������Զ�ȡ����
    // 产品决策（2026-10-30）：普通编辑不再自动 PUT——内容只进本地草稿并显示「待保存」；
    // 版本记录只来自三个显式入口（Ctrl+S / 点击状态区 / 定时保存），它们经编辑器
    // flushSave 带上 _flush 标记才会真正 PUT + 落记录。
    if (AUTO_SAVE_ON_UPDATE_DISABLED && data._flush !== true) {
      try { flagEditing(); } catch {}
      actions.setSyncStatus("pending");
      return;
    }

    // 与"服务器已知内容"比对（不能与本地 activeNote 比：防抖 emit 已把本地刷成最新）。
    // 挂载初始化 emit / 空按 Ctrl+S 都算一致 → 静默忽略，不显示待保存。
    const serverSnap = lastServerContentRef.current;
    const unchanged = !!serverSnap && serverSnap.id === currentNote.id
      && (data.content === undefined || data.content === serverSnap.content)
      && (data.contentText === undefined || data.contentText === serverSnap.contentText)
      && (data.title === undefined || data.title === serverSnap.title);

    // 产品决策（2026-10-30）：普通编辑不再自动 PUT——内容只进本地草稿并显示「待保存」；
    // 版本记录只来自三个显式入口（Ctrl+S / 点击状态区 / 定时保存），它们经编辑器
    // flushSave 带上 _flush 标记才会真正 PUT + 落记录。
    if (AUTO_SAVE_ON_UPDATE_DISABLED && data._flush !== true) {
      try { flagEditing(); } catch {}
      if (!unchanged) actions.setSyncStatus("pending");
      return;
    }

    // 显式保存（_flush）但内容与当前一致：不发 PUT（否则服务器乐观锁会空转 +1，
    // 之后真正修改时的版本记录号会把这些"空按"的次数叠上去，表现为版本号跳变）。
    if (AUTO_SAVE_ON_UPDATE_DISABLED && unchanged) {
      actions.setSyncStatus("idle");
      return;
    }

    try { flagEditing(); } catch {}
    actions.setSyncStatus("saving");

    // ��װ��С�����Ա� 409 ���� server ���ص� currentVersion �ط�һ�Ρ�
    //
    // P0-4: 409 �ط�ʱ���ȴӱ༭�������� snapshot ���¹��� payload��
    //   ������ԭʵ�� sendOnce ��Զ���ó��ν��� handleUpdate ʱ�� data �հ���
    //   �� data �� 500ms ǰ debounce ʱ�̵����ݡ���� 409 �ȴ� + �ط��ڼ��û�
    //   �������֣��طžͻ���"��ʱ������"���Ƿ�������°汾����һ�ε� debounce
    //   PUT �ֻ��� 409������ͬ����ʱ�����ݸ���һ�Σ��� �û��о�"�Ҹ��õ���
    //   ������ / �༭���Զ�����"��
    //
    //   �ķ���ÿ�� sendOnce ����ʱ�����׷� + 409 �طţ������ȳ��Դ�
    //   editorHandleRef ȡһ������ snapshot���õ��򸲸� content/contentText��
    //   �׷�ʱ snapshot �� data ����һ�£�����룩�������ÿɺ��ԣ��ط�ʱ
    //   ��ȷ�����͵���"�û����������ڱ༭���￴��������"��
    //
    //   ���� data.content !== undefined������ CRDT-only ������ʱ�Ÿ��ǣ�
    //   CRDT ģʽ data ���� content���� yjs ͨ��д�أ�������������͵͵����
    // EDITOR-UNIFICATION (6.1): markdown 笔记由 Tiptap 编辑后，content 已是 JSON
    // 字符串。首次保存必须把 contentFormat 一并改成 tiptap-json，否则后端会按
    // markdown 规则稳定化这段 JSON -> 数据损坏。只在首次编辑时升级，只读不碰库。
    const isMdNote = currentNote.contentFormat === "markdown";
    const contentIsJson = typeof data.content === "string"
      && detectFormat(data.content) === "tiptap-json";
    if (isMdNote && contentIsJson) {
      mdUpgradeRef.current = { noteId: currentNote.id, active: true };
    } else if (mdUpgradeRef.current?.noteId !== currentNote.id) {
      mdUpgradeRef.current = null;
    }
    const upgradingThisSave = isMdNote && contentIsJson;

    let attemptCount = 0;
    // ʵ�ʷ��͵����һ�� payload�������� 409 �طű��������� snapshot����
    // �·� setActiveNote ���� content ʱ���������ǳ�ʼ data������ activeNote
    // ��������ʵ�洢���ݲ�һ�¡�
    let lastSentData: { content?: string; contentText?: string; title: string } = data;
    const sendOnce = (version: number) => {
      attemptCount++;
      let effectiveData = data;
      if (data.content !== undefined && attemptCount > 1) {
        try {
          const snap = editorHandleRef.current?.getSnapshot?.();
          if (snap && typeof snap.content === "string") {
            effectiveData = {
              title: data.title,
              content: snap.content,
              contentText: snap.contentText,
            };
          }
        } catch {
          /* getSnapshot ʧ��ʱ���˵�ԭ data������������ */
        }
      }
      lastSentData = effectiveData;
      // P0-#2 �޸���CRDT ģʽ�� content δ�� �� ֻͬ�� meta��title����
      // ���� REST PUT ������ yjs ��д notes.content ������̬����
      const payload: any = { title: effectiveData.title, version };
      payload.writeSource = "live-autosave";
      // EDITOR-UNIFICATION (6.1): 首次编辑 markdown 笔记时，content 与
      // contentFormat 必须在同一次 PUT 里提交，保证后端按 tiptap-json 稳定化。
      payload.contentFormat = upgradingThisSave ? "tiptap-json" : currentNote.contentFormat;
      if (effectiveData.content !== undefined) payload.content = effectiveData.content;
      if (effectiveData.contentText !== undefined) payload.contentText = effectiveData.contentText;
      return api.updateNote(currentNote.id, payload);
    };

    // �ѱ��� PUT ע��Ϊ "inflight"���� toggleEditorMode ���л�ǰ await��
    // ���л�����"���������� REST PUT"�����漰 yjs update ����
    //
    // ������ε���ʱ�����ֱ�Ӹ��� ref����һ�ε� handleUpdate Ҳ���� await ���
    // inflight ���������� FIFO ���У�toggleEditorMode ֻ����"�л��㵱�»�δ���
    // ����һ�� PUT"��
    const inflight = (async () => {
    try {
      // �ֹ�����ͻ reconcile������˷��� { status: 409, currentVersion: N }��
      // ������һ���Ļ������� activeNote.version ��Զͣ���ھ�ֵ��֮��ÿ�� debounce
      // �Զ����涼���ٴ� 409���γ�"409 �籩"�������־���ܿ�����ʮ������ 409����
      //
      // putWithReconcile �Ĳ��ԣ��� toggleEditorMode �Ĺ淶�� PUT ����ͬһ��ʵ�֣���
      //   1) ��ѡ�� err.currentVersion �ط�һ�Σ�
      //   2) �����û�����汾��ʱ�ٶ����� fetchLatestVersion��GET /notes/:id����
      //   3) �ڼ��бʼǣ�onAbort���� abort �طţ���ֹ�Ѿɱʼ�����д���±ʼǡ�
      let updated;
      if (data.content !== undefined) {
        // ���ı������� 409 ʱ�����١������� version ä�طž����ġ�������Ḳ��
        // PC/Web �ձ�������ݡ�����ĳ���ȡԶ�����°棬�������زݸ壬�������ͻ�����
        try {
          updated = await sendOnce(currentNote.version);
        } catch (err: any) {
          if (!is409Error(err)) throw err;
          if (activeNoteRef.current?.id !== currentNote.id) return;
          let latestVersion = typeof err?.currentVersion === "number" ? err.currentVersion : undefined;
          try {
            const fresh = await api.getNote(currentNote.id);
            latestVersion = fresh.version;
            actions.updateNoteInList({
              id: fresh.id,
              title: fresh.title,
              contentText: fresh.contentText,
              updatedAt: fresh.updatedAt,
              version: fresh.version,
            } as any);
          } catch {
            /* ��ȫ��ʧ��Ҳ�������زݸ壬�Ժ����û����� */
          }
          const snap = getCurrentEditorSnapshot();
          if (snap) {
            try {
              saveDraft({
                noteId: currentNote.id,
                editorMode: editorModeRef.current,
                content: snap.content,
                contentText: snap.contentText,
                title: data.title,
                baseVersion: latestVersion ?? currentNote.version,
                savedAt: Date.now(),
              });
            } catch { /* ignore */ }
          }
          actions.setSyncStatus("error");
          return;
        }
      } else {
        updated = await putWithReconcile({
          initialVersion: currentNote.version,
          send: sendOnce,
          fetchLatestVersion: makeFetchLatestNoteVersion(currentNote.id),
          onAbort: () => activeNoteRef.current?.id !== currentNote.id,
        });
      }

      // 附件插入后必须由正文真正落库来确认：上传成功只是中间态，
      // 这里把"确认已保存"回传给媒体面板，避免"上传成功但正文没这段"的假成功。
      if (updated && typeof data.content === "string") {
        const committedContent = typeof updated.content === "string" ? updated.content : data.content;
        confirmMediaNotePersistence(
          currentNote.id,
          committedContent,
          (updated as Note & { __offlineQueued?: boolean }).__offlineQueued ? "queued" : "saved",
        );
      }

      // 远程投影笔记：本地保存成功后写回远程文件（1.2s 内合并；失败会明确提示，绝不静默）
      if (updated && typeof data.content === "string") {
        scheduleRemoteNotePush(currentNote.id, data.content);
      }

      // ���ڱ���ıʼ����ǵ�ǰ����ʼ�ʱ����״̬����ֹ�����л�ʱ���Ǵ���ʼǣ�
      if (activeNoteRef.current?.id === updated.id) {
        // �ؼ�������Ѹձ���� content / contentText Ҳ��� activeNote��
        //
        // ������Ϊʲô֮ǰֻ����Ԫ���ݣ����������� content ������� activeNote
        // ���ñ仯 �� TiptapEditor �� useEffect([note.content]) ���� setContent
        // �� ���/���뱻��ϡ�����֮ǰֻ���� version/updatedAt/title��
        //
        // ������"�л��༭�� (MD ? RTE)"������������ bug��
        //   - MD �༭������ �� activeNote.content ���Ǿ� Tiptap JSON��δˢ�£�
        //   - �е� Tiptap �� TiptapEditor �� note.content �� �������Ǿ� JSON
        //     �� �û��� MD �����������޸���ȫ"��ʧ"
        //   - ����ͬ��
        // ����Ϊ"�����л��Ͷ����ݡ������޸�Ҳ�����"��
        //
        // ����취������������༭����ͨ�� lastEmittedContentRef ������
        // �Ƚ� note.content �Ƿ�����Լ��ϴ��ɳ�ȥ���Ƿݣ��Ǿ����� setContent��
        // �����궶�������ǣ�������һ���༭����汾�ָ���������ͬ����
        //
        // P1-5: content �ֶ�������"ʵ�ʷ��͸�����˵���һ��"��lastSentData��
        // ������ 409 �ط�ʱȡ������ snapshot���������Ǳհ���ĳ�ʼ data��
        // ��һ����"�ֹ���д����"���� PUT �ڼ��û��������֣��༭����ǰ snapshot
        // �� lastSentData ������ȡ�����ʱ����**���� activeNote.content ����**
        // ���������û��������ݣ���ֻ����Ԫ���ݣ���һ�� debounce �Զ������
        // �Ѻ�����������ȥ���������Ա����� activeNote ���û��˵��Ծɵİ汾��
        // �������� TiptapEditor effect ���ؽ��༭�� DOM ����������ˡ�
        let nextContent = activeNoteRef.current.content;
        let nextContentText = activeNoteRef.current.contentText;
        let preserveLocalEditor = false;
        if (lastSentData.content !== undefined) {
          let editorSnap: { content: string; contentText: string } | null = null;
          try {
            const snap = editorHandleRef.current?.getSnapshot?.();
            if (snap && typeof snap.content === "string") editorSnap = snap as any;
          } catch { /* ignore */ }
          const confirmed = resolveConfirmedTiptapContent({
            serverContent: typeof updated.content === "string" ? updated.content : undefined,
            serverContentText: typeof updated.contentText === "string" ? updated.contentText : undefined,
            sentContent: lastSentData.content,
            sentContentText: lastSentData.contentText,
            editorSnapshot: editorSnap,
            fallbackContentText: activeNoteRef.current.contentText,
          });
          nextContent = confirmed.content;
          nextContentText = confirmed.contentText;
          preserveLocalEditor = confirmed.preserveLocalEditor;
        }
        const activeNoteForAck = activeNoteRef.current;
        if (!activeNoteForAck) return;
        if (data._saveGeneration && lastSentData.content !== undefined) {
          editorHandleRef.current?.acknowledgeSave?.({
            noteId: updated.id,
            version: updated.version,
            content: nextContent,
            saveGeneration: data._saveGeneration,
            preserveLocalEditor,
          });
        }
        // EDITOR-UNIFICATION (6.1): 升级成功后同步本地 contentFormat，
        // 否则界面仍按 markdown 路由，下一次编辑会重复触发升级。
        const didUpgrade = mdUpgradeRef.current?.noteId === currentNote.id
          && mdUpgradeRef.current.active;
        const savedFormat = didUpgrade ? "tiptap-json" : currentNote.contentFormat;
        actions.setActiveNote({
          ...activeNoteForAck,
          version: updated.version,
          updatedAt: updated.updatedAt,
          title: data.title,
          content: nextContent,
          contentText: nextContentText,
          contentFormat: savedFormat,
        });
        actions.updateNoteInList({ id: updated.id, title: updated.title, contentText: updated.contentText, updatedAt: updated.updatedAt, contentFormat: savedFormat });
        actions.updateNoteTab({
          id: updated.id,
          title: updated.title,
          updatedAt: updated.updatedAt,
          contentFormat: savedFormat,
          isLocked: currentNote.isLocked,
          isTrashed: currentNote.isTrashed,
        });
        if (didUpgrade) {
          mdUpgradeRef.current = null;
          try { toast.info(t("editorUi.mdAutoUpgradedToRichText")); } catch { /* ignore */ }
        }
        actions.setSyncStatus("saved");
        actions.setLastSynced(new Date().toISOString());
        // PUT 成功 → 服务器已知内容前移（flush 去重的新基准）
        lastServerContentRef.current = {
          id: currentNote.id,
          content: updated.content ?? lastSentData.content ?? "",
          contentText: updated.contentText ?? lastSentData.contentText ?? "",
          title: updated.title,
        };
        // 2���ָ� idle
        if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
        savedTimerRef.current = setTimeout(() => actions.setSyncStatus("idle"), 2000);

        // P2-5: ����ɹ� �� ������زݸ�
        try { clearDraft(currentNote.id); } catch { /* ignore */ }
      }
    } catch (err) {
      // �бʼ��жϣ�putWithReconcile �ڲ����Ϊ aborted�����������Ĵ���
      if (isAborted(err)) return;
      console.warn("[EditorPane] save failed:", err);

      // ������ P0-1 ������ӣ����� / ����˲��ɴ�ʹ save �״�ʱ�� ����������������������������
      // �ѱ༭����ǰ���� snapshot �������߶��У�������ָ����Զ� flush��
      // ��һ��ʹ�û�"�������¼������������"������Ϊ saveInflight ��������
      // ������������ �� ��ʹ api.ts ����������δ���� handleOfflineEnqueue
      // ������ fetch ���� 4xx ������ retryable �����У�Ҳ���ṩһ��������
      try {
        const snap = editorHandleRef.current?.getSnapshot?.();
        if (snap && typeof snap.content === "string") {
          enqueueOfflineMutation({
            type: "updateNote",
            noteId: currentNote.id,
            url: `/notes/${currentNote.id}`,
            method: "PUT",
            body: {
              title: data.title,
              content: snap.content,
              contentText: snap.contentText,
              contentFormat: upgradingThisSave ? "tiptap-json" : currentNote.contentFormat,
              version: currentNote.version,
            },
          });
        }
      } catch (queueErr) {
        console.warn("[EditorPane] enqueue offline fallback failed:", queueErr);
      }

      actions.setSyncStatus("error");
    }
    })();

    saveInflightRef.current = inflight;
    try {
      await inflight;
    } finally {
      // ֻ���"�Լ�"ע����Ƿݣ����ڼ������� PUT ע���� promise����������
      if (saveInflightRef.current === inflight) {
        saveInflightRef.current = null;
      }
    }
  }, [actions, flagEditing]);

  // ���� handleUpdateRef ����ָ������ handleUpdate���� P2-5 �ݸ�ָ����ã�
  useEffect(() => {
    handleUpdateRef.current = handleUpdate;
  }, [handleUpdate]);

  // �ֶ�����ͬ�������±��浱ǰ�༭������
  const handleManualSync = useCallback(async () => {
    const currentNote = activeNoteRef.current;
    if (!currentNote || syncStatus === "saving") return;

    // 状态区点击 = 显式保存入口之一：先把编辑器 pending 的防抖更新 flush 成 PUT
    //（flushSave 带 _flush 标记，绕过"普通编辑不自动 PUT"的门），等在途请求落盘。
    try {
      editorHandleRef.current?.flushSave();
      const inflight = saveInflightRef.current;
      if (inflight) {
        await Promise.race([inflight.catch(() => {}), new Promise((r) => setTimeout(r, 5000))]);
      }
    } catch { /* PUT 失败也继续：后续手动同步与记录按服务端内容幂等 */ }

    // Manual sync must submit what is visible in the editor. In CRDT mode the live
    // Markdown resides in CodeMirror/Y.Doc and activeNote.content can still be the
    // previous server acknowledgement, which used to overwrite the second edit.
    const snapshot = editorHandleRef.current?.getSnapshot?.();
    editorHandleRef.current?.discardPending?.();
    const title = snapshot?.title ?? currentNote.title;
    const content = snapshot?.content ?? currentNote.content;
    const contentText = snapshot?.contentText ?? currentNote.contentText;
    // EDITOR-UNIFICATION (6.1): 手动同步同样承担首次编辑升级。
    const manualUpgrading = currentNote.contentFormat === "markdown"
      && typeof content === "string"
      && detectFormat(content) === "tiptap-json";
    const manualFormat = manualUpgrading ? "tiptap-json" : currentNote.contentFormat;

    actions.setSyncStatus("saving");
    try {
      // GET flushes an active server-side Y.Doc first and gives this explicit save the
      // current optimistic-lock version. If the Y update already arrived, avoid a
      // redundant PUT/version bump; otherwise persist the editor snapshot and align Y.Doc.
      const persisted = await api.getNote(currentNote.id);
      const alreadyPersisted = persisted.title === title
        && persisted.content === content
        && persisted.contentText === contentText
        && persisted.contentFormat === manualFormat;
      const updated = alreadyPersisted
        ? persisted
        : await api.updateNoteConfirmed(currentNote.id, {
          title,
          content,
          contentText,
          contentFormat: manualFormat,
          version: persisted.version,
          // 升级后的 JSON 笔记不再走 markdown 的 Y.Text 同步。
          syncToYjs: !manualUpgrading,
          writeSource: "manual-save",
        } as any);
      activeNoteRef.current = updated;
      actions.setActiveNote(updated);
      actions.updateNoteInList({
        id: updated.id,
        title: updated.title,
        contentText: updated.contentText,
        updatedAt: updated.updatedAt,
        version: updated.version,
      });
      actions.updateNoteTab({
        id: updated.id,
        title: updated.title,
        updatedAt: updated.updatedAt,
        contentFormat: updated.contentFormat,
        isLocked: updated.isLocked,
        isTrashed: updated.isTrashed,
      });
      actions.setSyncStatus("saved");
      actions.setLastSynced(new Date().toISOString());
      // 版本记录入口①：手动同步成功 → 落一条 manual 版本记录。
      // fire-and-forget；后端幂等（内容与最近一条版本一致时 created:false），不弹提示。
      void recordManualNoteSave(updated.id).catch((e) => {
        console.warn("[EditorPane] manual sync version record failed:", e);
      });
      if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
      savedTimerRef.current = setTimeout(() => actions.setSyncStatus("idle"), 2000);
    } catch (error) {
      console.warn("[EditorPane] manual sync failed:", error);
      actions.setSyncStatus("error");
    }
  }, [syncStatus, actions]);

  // 版本记录入口②：Ctrl+S / Cmd+S —— flush 待存编辑后落一条 manual 版本记录。
  // 普通防抖自动保存（PUT /notes）不落版本；后端按内容 hash 幂等，内容无变化不产生记录。
  const saveAndRecordManualVersion = useCallback(async (noteId: string) => {
    try {
      editorHandleRef.current?.flushSave();
      const inflight = saveInflightRef.current;
      if (inflight) {
        // flushSave 是同步触发的异步 PUT；等它在途请求落盘（上限 5s 防挂死），
        // 保证快照记录的是用户按 Ctrl+S 时刻的编辑内容。
        await Promise.race([inflight.catch(() => {}), new Promise((r) => setTimeout(r, 5000))]);
      }
    } catch { /* PUT 失败也继续：快照按服务端内容幂等，内容无变化不会落记录 */ }
    try {
      await recordManualNoteSave(noteId);
    } catch (e) {
      console.warn("[EditorPane] Ctrl+S version record failed:", e);
    }
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "s")) return;
      const note = activeNoteRef.current;
      if (!note || note.isTrashed) return;
      e.preventDefault();
      void saveAndRecordManualVersion(note.id);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [saveAndRecordManualVersion]);

  // 版本记录入口③：定时保存 —— 间隔读用户偏好 versionAutoSaveIntervalMinutes（默认 5 分钟）。
  // 到点先 flush 待存编辑再调快照端点（source=auto；内容无变化后端不落）。
  // 无激活文档 / 离线 / flush 失败时跳过本轮；卸载时清理定时器。
  useEffect(() => {
    return startVersionAutoSaveTimer({
      getActiveNoteId: () => activeNoteRef.current?.id ?? null,
      flushPendingSave: async () => {
        if (!navigator.onLine) return false;
        try {
          editorHandleRef.current?.flushSave();
          const inflight = saveInflightRef.current;
          if (inflight) {
            await Promise.race([inflight.catch(() => {}), new Promise((r) => setTimeout(r, 5000))]);
          }
          return true;
        } catch {
          return false;
        }
      },
    });
  }, []);

  const toggleFavorite = useCallback(async () => {
    if (!activeNote || activeNote.isTrashed) return;
    haptic.light();
    const updated = await api.updateNote(activeNote.id, { isFavorite: activeNote.isFavorite ? 0 : 1 } as any);
    actions.setActiveNote(updated);
    actions.updateNoteInList({ id: updated.id, isFavorite: updated.isFavorite });
  }, [activeNote, actions]);

  // 笔记色标：写入后同步列表/Tab/知识树三处视图。
  const setNoteColorMark = useCallback(async (colorMark: NoteColorMark | null) => {
    if (!activeNote || activeNote.isTrashed || !canWriteNote(activeNote)) return;
    haptic.light();
    const updated = await api.updateNote(activeNote.id, { colorMark });
    const nextColor = updated.colorMark ?? colorMark;
    actions.setActiveNote({ ...updated, colorMark: nextColor });
    actions.updateNoteInList({ id: updated.id, colorMark: nextColor });
    actions.updateNoteTab({ id: updated.id, colorMark: nextColor } as unknown as { id: string });
    try {
      window.dispatchEvent(new CustomEvent("baseforge:knowledge-tree-changed", { detail: { reason: "note-color-mark-changed" } }));
    } catch { /* 通知失败不阻断编辑。 */ }
  }, [activeNote, actions]);

  const toggleLock = useCallback(async () => {
    if (!activeNote || activeNote.isTrashed) return;
    haptic.medium();
    // ���Ƚ��"�Ự��"���û�ƫ��"�򿪼�����"��ɵ���ʱֻ������
    //   - ���ﱾ�� isLocked=1���Ǿ������߼��� DB��
    //   - ���� isLocked=0 �����Ự��ƫ����ס��ֻ�Ƴ����ؼ��ϼ��ɣ���д��ˣ�
    //     ����һ��"��ʱ����"�����ó־û�Ϊ�ñʼǵĿ�״̬��
    if (!activeNote.isLocked && viewLockedIds.has(activeNote.id)) {
      setViewLockedIds((prev) => {
        if (!prev.has(activeNote.id)) return prev;
        const next = new Set(prev);
        next.delete(activeNote.id);
        return next;
      });
      return;
    }
    const updated = await api.updateNote(activeNote.id, { isLocked: activeNote.isLocked ? 0 : 1 } as any);
    actions.setActiveNote(updated);
    actions.updateNoteInList({ id: updated.id, isLocked: updated.isLocked });
    actions.updateNoteTab({ id: updated.id, isLocked: updated.isLocked, updatedAt: updated.updatedAt });
    // ���հѿ����е� 1�����������Ͳ����ٶ���ά�ֱ��ػỰ�����������Ѿ����ǡ�
    // ���ѿ����е� 0����������ͬʱ������Ự�ĻỰ��������У�����֤ UI һ�ν�����λ��
    if (!updated.isLocked) {
      setViewLockedIds((prev) => {
        if (!prev.has(activeNote.id)) return prev;
        const next = new Set(prev);
        next.delete(activeNote.id);
        return next;
      });
    }
  }, [activeNote, actions, viewLockedIds]);

    // NOTE-IMAGE-EXPORT-01: 导出笔记为图片
  const handleExportNoteImage = useCallback(async (format: "png" | "jpg") => {
    if (!activeNote) return;
    const toastId = toast.info(t("note.exportImageExporting"), 0);
    try {
      const ok = await exportNoteAsImage(
        {
          id: activeNote.id,
          title: activeNote.title,
          content: activeNote.content,
          contentText: activeNote.contentText,
          contentFormat: activeNote.contentFormat,
          updatedAt: activeNote.updatedAt,
        },
        { format }
      );
      toast.dismiss(toastId);
      ok ? toast.success(t("note.exportImageSuccess")) : toast.error(t("note.exportImageFailed"));
    } catch {
      toast.dismiss(toastId);
      toast.error(t("note.exportImageFailed"));
    }
  }, [activeNote, t]);

  const handlePrintNote = useCallback(async () => {
    if (!activeNote) return;
    haptic.medium();
    try {
      const snapshot = editorHandleRef.current?.getSnapshot?.();
      const result = await printNote({
        title: activeNote.title,
        content: snapshot?.content ?? activeNote.content,
        contentText: snapshot?.contentText ?? activeNote.contentText,
        contentFormat: activeNote.contentFormat,
        createdAt: activeNote.createdAt,
        updatedAt: activeNote.updatedAt,
      });
      if (!result.ok) toast.error(t("note.printFailed"));
    } catch {
      toast.error(t("note.printFailed"));
    }
  }, [activeNote, t]);

  const handleExportMarkdown = useCallback(async (forceZip: boolean) => {
    if (!activeNote) return;
    const toastId = toast.info(t("export.exportingNote", { name: activeNote.title || t("common.untitledNote") }), 0);
    try {
      const ok = await exportSingleNote(activeNote.id, { forceZip });
      toast.dismiss(toastId);
      ok ? toast.success(t("export.exportComplete")) : toast.error(t("export.exportFailed", { error: "" }));
    } catch (err: any) {
      toast.dismiss(toastId);
      toast.error(err?.message || t("export.exportFailed", { error: String(err) }));
    }
  }, [activeNote, t]);

  const handleExportPDF = useCallback(async () => {
    if (!activeNote) return;
    const toastId = toast.info(t("export.exportingNote", { name: activeNote.title || t("common.untitledNote") }), 0);
    try {
      const res = await exportSingleNoteAsPDF(activeNote.id);
      toast.dismiss(toastId);
      if (res.ok && (res.mode === "desktop" || res.mode === "web")) {
        toast.success(t("export.exportComplete"));
      } else if (!res.ok && res.mode !== "canceled") {
        toast.error(t("export.exportFailed", { error: (res as { error?: string }).error || "" }));
      }
    } catch (err: any) {
      toast.dismiss(toastId);
      toast.error(err?.message || t("export.exportFailed", { error: String(err) }));
    }
  }, [activeNote, t]);

  const handleExportWord = useCallback(async () => {
    if (!activeNote) return;
    const toastId = toast.info(t("export.exportingNote", { name: activeNote.title || t("common.untitledNote") }), 0);
    try {
      const { exportNoteAsDocx, downloadDocxBlob } = await import("@/lib/wordNoteService");
      const title = activeNote.title || t("common.untitledNote");
      const blob = await exportNoteAsDocx(activeNote.content || "", title);
      await downloadDocxBlob(blob, title);
      toast.dismiss(toastId);
      toast.success(t("export.exportComplete"));
    } catch (err: any) {
      toast.dismiss(toastId);
      toast.error(err?.message || t("export.exportFailed", { error: String(err) }));
    }
  }, [activeNote, t]);

  // 主菜单关闭时一并收起导出子菜单
  useEffect(() => {
    if (!showDesktopMoreMenu) {
      setExportSubmenuOpen(false);
      setExportSubmenuPos(null);
      if (exportCloseTimer.current) {
        window.clearTimeout(exportCloseTimer.current);
        exportCloseTimer.current = null;
      }
    }
  }, [showDesktopMoreMenu]);

  // 导出级联子菜单：悬停/点击展开，移出后延迟收起
  const openExportSubmenu = useCallback(() => {
    if (exportCloseTimer.current) {
      window.clearTimeout(exportCloseTimer.current);
      exportCloseTimer.current = null;
    }
    const btn = exportTriggerRef.current;
    if (!btn) return;
    const r = btn.getBoundingClientRect();
    // 子菜单出现在主菜单左侧（主菜单本身已在屏幕右侧）
    setExportSubmenuPos({ top: r.top, left: Math.max(8, r.left - 8 - 256) });
    setExportSubmenuOpen(true);
  }, []);

  const scheduleCloseExportSubmenu = useCallback(() => {
    if (exportCloseTimer.current) window.clearTimeout(exportCloseTimer.current);
    exportCloseTimer.current = window.setTimeout(() => {
      setExportSubmenuOpen(false);
      setExportSubmenuPos(null);
    }, 160);
  }, []);

  const cancelCloseExportSubmenu = useCallback(() => {
    if (exportCloseTimer.current) {
      window.clearTimeout(exportCloseTimer.current);
      exportCloseTimer.current = null;
    }
  }, []);

  const closeAllMenus = useCallback(() => {
    setExportSubmenuOpen(false);
    setExportSubmenuPos(null);
    setShowDesktopMoreMenu(false);
  }, []);

  // 打开当前笔记的「成员与权限」
  const openPermissionsForCurrentNote = useCallback(async () => {
    if (!activeNote) return;
    setShowDesktopMoreMenu(false);
    const toastId = toast.info(t("editorUi.loadingPermissions"), 0);
    try {
      const [owned, shared] = await Promise.all([
        knowledgeTreeApi.list(),
        knowledgeTreeApi.listShared(),
      ]);
      const nodes = [...(owned?.nodes ?? []), ...(shared?.nodes ?? [])];
      const found = nodes.find(
        (n) => n.resourceType === "note" && n.resourceId === activeNote.id && n.isDeleted !== 1,
      );
      toast.dismiss(toastId);
      if (!found) {
        toast.error(t("editorUi.knowledgeNodeNotFound"));
        return;
      }
      setPermissionsNode(found);
    } catch (e: any) {
      toast.dismiss(toastId);
      toast.error(e?.message || t("editorUi.readPermissionsFailed"));
    }
  }, [activeNote, t]);

const moveToTrash = useCallback(async () => {
    // ������������Ự�����ʼǲ�����������վ������"�������ʼ�"����ɾ��
    if (!activeNote || activeNote.isLocked || activeNote.isTrashed || viewLockedIdsRef.current.has(activeNote.id)) return;
    haptic.heavy();
    const noteId = activeNote.id;
    const currentTabIndex = state.openNoteTabs.findIndex((tab) => tab.id === noteId);
    const nextTab = currentTabIndex >= 0
      ? state.openNoteTabs[currentTabIndex + 1] || state.openNoteTabs[currentTabIndex - 1] || null
      : null;
    actions.setActiveNote(null);
    actions.removeNoteFromList(noteId);
    actions.removeNoteTab(noteId);
    if (nextTab) {
      void loadNote({
        noteId: nextTab.id,
        summary: {
          title: nextTab.title || t("editorTabs.noTitle"),
          notebookId: nextTab.notebookId,
          contentFormat: nextTab.contentFormat,
        },
        request: () => api.getNote(nextTab.id),
        onSuccess: (nextNote) => {
          actions.setActiveNote(nextNote);
          actions.openNoteTab({
            id: nextNote.id,
            title: nextNote.title,
            notebookId: nextNote.notebookId,
            workspaceId: nextNote.workspaceId,
            contentFormat: nextNote.contentFormat,
            isLocked: nextNote.isLocked,
            isTrashed: nextNote.isTrashed,
            updatedAt: nextNote.updatedAt,
          });
        },
      });
    }
    api.updateNote(noteId, { isTrashed: 1 } as any)
      .then(() => {
        actions.refreshNotebooks();
        // ˢ���б�������ǰ����"����վ"��ͼ�������ʼ���Ҫ�������֣�
        // ������ͼҲ������һ�£���֤������һ�¡�
        actions.refreshNotes();
      })
      .catch(console.error);
  }, [activeNote, actions, loadNote, state.openNoteTabs, t]);

  // BLOCK-LINKS-JUMP-01: 打开笔记回调（用于笔记引用跳转）
  const handleOpenNote = useCallback(async (noteId: string) => {
    await loadNote({
      noteId,
      summary: { title: t("editor.noteLoading"), notebookId: "" },
      request: () => api.getNote(noteId),
      onSuccess: (note) => actions.setActiveNote(note),
    });
  }, [actions, loadNote, t]);

  const handleTagsChange = useCallback((tags: Tag[]) => {
    if (!activeNote) return;
    actions.setActiveNote({ ...activeNote, tags });
    api.getTags().then(actions.setTags).catch(console.error);
  }, [activeNote, actions]);
  const handleOpenNoteRef = useRef(handleOpenNote);
  handleOpenNoteRef.current = handleOpenNote;
  const handleEditorOpenNote = useCallback((noteId: string) => handleOpenNoteRef.current(noteId), []);
  const handleTagsChangeRef = useRef(handleTagsChange);
  handleTagsChangeRef.current = handleTagsChange;
  const handleEditorTagsChange = useCallback((tags: Tag[]) => handleTagsChangeRef.current(tags), []);

  // AI ���ɱ���
  const [aiTitleLoading, setAiTitleLoading] = useState(false);
  const handleAITitle = useCallback(async () => {
    if (!activeNote || !activeNote.contentText || aiTitleLoading) return;
    setAiTitleLoading(true);
    try {
      // 1) �Ȱѱ༭���� pending �� debounce �Ķ� flush ��ȥ�����⣺
      //    - AI ���ڹ��ڵ� contentText ���ɱ���
      //    - �Ժ� updateNote �� version ��󱻺�˷��� 409 "Version conflict"
      //      ���±�������Ĭʧ�ܣ�֮ǰֻ console.error���û��������κη�������
      try { editorHandleRef.current?.flushSave(); } catch { /* ignore */ }

      // 2) AI ����
      const titleCtx = buildAiContext({ action: "title", title: activeNote.title, contentText: activeNote.contentText, maxInputTokens: 1500 });
      if (titleCtx.notice) toast.info(titleCtx.notice);
      const rawTitle = await api.aiChat("title", titleCtx.promptText);
      const cleaned = extractFinalAnswer(rawTitle).replace(/^["‘’“”'']+|["‘’“”'']+$/g, "").trim()
      if (!cleaned) {
      toast.error(t("editor.aiTitleFailed"));
        return;
      }

      // 3) д����⣺���ֹ�����ͻ��һ�������ԡ�
      //    MD �༭�� debounce ��Ȼ�� flush���� AI �����ʱ���û��Կ��ܼ�������
      //    �� ���� �� version ������������� 409�������������±ʼ����� version ���ԡ�
      const doUpdate = async (version: number) =>
        api.updateNote(activeNote.id, { title: cleaned, contentFormat: activeNote.contentFormat, version } as any);

      let updated;
      try {
        updated = await doUpdate(activeNote.version);
      } catch (err: any) {
        if (is409Error(err)) {
          actions.setSyncStatus("error");
          toast.error(t("editor.versionConflict"));
          return;
        }
        throw err;
      }

      // 4) ͬ��ǰ��״̬��MarkdownEditor ���ж����� [note.title] effect
      //    ��ѷ��ܿ� title input �� DOM ֵˢ�³��±��⡣
      actions.setActiveNote(updated);
      actions.updateNoteInList({ id: updated.id, title: updated.title, updatedAt: updated.updatedAt });
      actions.updateNoteTab({
        id: updated.id,
        title: updated.title,
        updatedAt: updated.updatedAt,
        contentFormat: updated.contentFormat,
        isLocked: updated.isLocked,
        isTrashed: updated.isTrashed,
      });
      toast.success(t("editor.aiTitleApplied"));
    } catch (e: any) {
      console.error("AI title error:", e);
      toast.error(e?.message || t("editor.aiTitleFailed"));
    } finally {
      setAiTitleLoading(false);
    }
  }, [activeNote, actions, aiTitleLoading, t]);

  // AI �Ƽ���ǩ
  const [aiTagsLoading, setAiTagsLoading] = useState(false);
  const handleAITags = useCallback(async () => {
    if (!activeNote || !activeNote.contentText || aiTagsLoading) return;
    setAiTagsLoading(true);
    try {
      const tagsCtx = buildAiContext({ action: "tags", title: activeNote.title, contentText: activeNote.contentText, maxInputTokens: 1800 });
      if (tagsCtx.notice) toast.info(tagsCtx.notice);
      const raw = await api.aiChat("tags", tagsCtx.promptText);
      const tagNames = parseAiTags(raw, 5);
      if (tagNames.length === 0) {
        toast.error(t("editor.aiTagsFailed"));
        setAiTagsLoading(false);
        return;
      }
      for (const name of tagNames) {
        // ����Ƿ��Ѵ���
        const existing = state.tags.find(t => t.name === name);
        let tagId: string;
        if (existing) {
          tagId = existing.id;
        } else {
          const newTag = await api.createTag({ name });
          tagId = newTag.id;
        }
        // ����Ƿ��ѹ���
        const noteTags = activeNote.tags || [];
        if (!noteTags.find(t => t.id === tagId)) {
          await api.addTagToNote(activeNote.id, tagId);
        }
      }
      // ���»�ȡ�ʼǺͱ�ǩ
      const updatedNote = await api.getNote(activeNote.id);
      actions.setActiveNote(updatedNote);
      api.getTags().then(actions.setTags).catch(console.error);
    } catch (e: any) { console.error("AI tags error:", e); toast.error(e?.message || t("editor.aiTagsFailed")); }
    setAiTagsLoading(false);
  }, [activeNote, actions, state.tags, aiTagsLoading]);

  // AI �ܽ�
  const [aiSummaryLoading, setAiSummaryLoading] = useState(false);
  const [aiSummaryResult, setAiSummaryResult] = useState("");
  const [showSummaryDialog, setShowSummaryDialog] = useState(false);

  const handleAISummary = useCallback(async () => {
    if (!activeNote || aiSummaryLoading) return;
    const snap = editorHandleRef.current?.getSnapshot?.();
    const text = (snap?.contentText || activeNote.contentText || "").trim();
    if (!text) {
      toast.error(t("editor.aiSummaryEmptyContent"));
      return;
    }
    setAiSummaryLoading(true);
    setAiSummaryResult("");
    setShowSummaryDialog(true);
    try {
      const summaryCtx = buildAiContext({ action: "summarize", title: activeNote.title, contentText: text, maxInputTokens: 1800 });
      if (summaryCtx.notice) toast.info(summaryCtx.notice);
      let result: string;
      if (summaryCtx.strategy === "chunked" && summaryCtx.chunks && summaryCtx.chunks.length > 1) {
        const partials: string[] = [];
        for (const chunk of summaryCtx.chunks) {
          const partial = await api.aiChat("summarize", chunk.text);
          partials.push(partial.trim());
        }
        result = await api.aiChat("summarize", partials.join("\n\n---\n\n"));
      } else {
        result = await api.aiChat("summarize", summaryCtx.promptText);
      }
      result = extractFinalAnswer(result)
      if (!result.trim()) {
      toast.error(t("editor.aiSummaryEmptyResult"));
        setShowSummaryDialog(false);
        return;
      }
      setAiSummaryResult(result.trim());
    } catch (e: any) {
      console.error("AI summary error:", e);
      toast.error(e?.message || t("editorUi.aiSummaryFailed"));
      setShowSummaryDialog(false);
    } finally {
      setAiSummaryLoading(false);
    }
  }, [activeNote, aiSummaryLoading, t]);

  const handleSummaryCopy = useCallback(async () => {
    if (!aiSummaryResult) return;
    try {
      await navigator.clipboard.writeText(aiSummaryResult);
      toast.success(t("editor.aiSummaryCopied"));
    } catch {
      toast.error(t("editorUi.copyFailed"));
    }
  }, [aiSummaryResult, t]);

  const handleSummaryAppend = useCallback(async () => {
    if (!activeNote || !aiSummaryResult) return;
      const md = "\n\n## " + t("editorUi.aiSummaryHeading") + "\n\n" + aiSummaryResult + "\n";
    const appended = editorHandleRef.current?.appendMarkdown?.(md);
    if (!appended) {
      // �༭����֧�� appendMarkdown��fallback ��������
      try {
        await navigator.clipboard.writeText(aiSummaryResult);
      toast.success(t("editor.aiSummaryCopied"));
      } catch {
      toast.error(t("editorUi.appendFailed"));
      }
      return;
    }
    // ��������
    try { editorHandleRef.current?.flushSave(); } catch { /* ignore */ }
      toast.success(t("editor.aiSummaryAppended"));
    setShowSummaryDialog(false);
  }, [activeNote, aiSummaryResult, t]);

  // AI ���� Mermaid
  const [aiMermaidLoading, setAiMermaidLoading] = useState(false);
  const [aiMermaidResult, setAiMermaidResult] = useState("");
  const [aiMermaidType, setAiMermaidType] = useState<"mermaid_mindmap" | "mermaid_flowchart">("mermaid_mindmap");
  const [showMermaidDialog, setShowMermaidDialog] = useState(false);
  const [embedPickerKind, setEmbedPickerKind] = useState<KnowledgeDocEmbedKind | null>(null);

  // 斜杠命令「嵌入轻量表格/思维导图/画板」→ 插块即匿名：直接创建 isUnlisted=1
  // 文档并插入，不再弹选择对话框。事件先经 state 中转，实际创建在下方
  // pendingAnonEmbed 副作用里执行（那里能拿到最新的笔记/锁状态）。
  const [pendingAnonEmbed, setPendingAnonEmbed] = useState<KnowledgeDocEmbedKind | null>(null);
  // 防重入：创建期间再次触发（连点/双击）直接丢弃，避免重复建匿名文档。
  const anonEmbedInFlightRef = useRef(false);

  useEffect(() => {
    const openMindMapInsert = () => setPendingAnonEmbed("mindmap");
    const openSheetEmbedPicker = () => setPendingAnonEmbed("sheet");
    const openBoardEmbedPicker = () => setPendingAnonEmbed("board");
    window.addEventListener("baseforge:open-mindmap-insert", openMindMapInsert);
    window.addEventListener("baseforge:open-sheet-embed-picker", openSheetEmbedPicker);
    window.addEventListener("baseforge:open-board-embed-picker", openBoardEmbedPicker);
    return () => {
      window.removeEventListener("baseforge:open-mindmap-insert", openMindMapInsert);
      window.removeEventListener("baseforge:open-sheet-embed-picker", openSheetEmbedPicker);
      window.removeEventListener("baseforge:open-board-embed-picker", openBoardEmbedPicker);
    };
  }, []);

  useEffect(() => {
    if (!pendingAnonEmbed) return;
    const kind = pendingAnonEmbed;
    // 先清标记再执行；本副作用刻意不挂 cleanup 取消异步——cleanup 会随下面
    // 的 setPendingAnonEmbed(null) 立即执行，把进行中的创建一并取消，导致
    // 三类嵌入全部静默失败（实测 bug）。笔记切换的防护由创建完成后的
    // activeNoteRef 比对承担。
    setPendingAnonEmbed(null);
    if (anonEmbedInFlightRef.current) return;
    // 与下方文档嵌入选择对话框相同的编辑资格守卫。
    if (!activeNote || activeNoteRef.current?.id !== activeNote.id || effectiveLocked || isTrashed || noteIsFullHtmlDoc || !canEditActiveNote) return;
    if (!activeNote.notebookId) {
      // 匿名文档需要笔记本作用域；缺归属时退回选择对话框（仅引用已有文档路径）。
      setEmbedPickerKind(kind);
      return;
    }
    const kindLabel = kind === "board"
      ? t("editorUi.kindBoard")
      : kind === "mindmap"
        ? t("editorUi.kindMindMap")
        : t("editorUi.kindSheet");
    const notebookId = activeNote.notebookId;
    const hostNoteId = activeNote.id;
    anonEmbedInFlightRef.current = true;
    void (async () => {
      try {
        // 插块即匿名：新建 isUnlisted=1 文档，仅以嵌入块形式存在。
        // sheet → 后端落 note_type='sheet' + sheets 数据表（与知识树创建同构）。
        const created = await api.createNote({
          title: kindLabel,
          contentFormat: kind,
          notebookId,
          isUnlisted: 1,
        });
        // 创建期间切换了笔记：放弃插入，避免把块写进另一篇笔记。
        if (activeNoteRef.current?.id !== hostNoteId) return;
        const markdown = `\n\n![[${kind}:${created.id}]]\n\n`;
        const editorHandle = editorHandleRef.current;
        const insertedAtCursor = editorHandle?.insertMarkdownAtCursor?.(markdown) === true;
        const inserted = insertedAtCursor || editorHandle?.appendMarkdown?.(markdown) === true;
        if (inserted) {
          editorHandle?.flushSave?.();
          toast.success(t("editorUi.anonymousInserted", { kind: kindLabel }));
        } else {
          toast.error(t("editorUi.anonymousInsertFailed", { kind: kindLabel }));
        }
      } catch (error) {
        toast.error(error instanceof Error ? error.message : t("editorUi.createDocFailed"));
      } finally {
        anonEmbedInFlightRef.current = false;
      }
    })();
  }, [pendingAnonEmbed, activeNote, effectiveLocked, isTrashed, noteIsFullHtmlDoc, canEditActiveNote, t]);

  const handleAIMermaid = useCallback(async (type: "mermaid_mindmap" | "mermaid_flowchart") => {
    if (!activeNote || aiMermaidLoading) return;
    const snap = editorHandleRef.current?.getSnapshot?.();
    const text = (snap?.contentText || activeNote.contentText || "").trim();
    if (!text) {
      toast.error(t("editor.aiSummaryEmptyContent"));
      return;
    }
    setAiMermaidLoading(true);
    setAiMermaidResult("");
    setAiMermaidType(type);
    setShowMermaidDialog(true);
    try {
      const mermaidCtx = buildAiContext({ action: type, title: activeNote.title, contentText: text, maxInputTokens: 3000 });
      if (mermaidCtx.notice) toast.info(mermaidCtx.notice);
      let result = await api.aiChat(type, mermaidCtx.promptText)
      // ��ϴ��ȥ��Χ��
      result = result.replace(/^```mermaid\s*/i, "").replace(/^```\s*/i, "").replace(/\s*```\s*$/, "").trim();
      // 从 AI 返回文本中提取 mermaid 源码（AI 可能返回思考过程 + 源码）
      const mindmapMatch = result.match(/^(mindmap[\s\S]*)/m);
      const flowchartMatch = result.match(/^(flowchart\s+TD[\s\S]*)/m);
      if (mindmapMatch) {
        result = mindmapMatch[1].trimEnd();
      } else if (flowchartMatch) {
        result = flowchartMatch[1].trimEnd();
      }
      // Sanitize: strip chars that break Mermaid mindmap parsing
      result = result.replace(/^(\s*\S+\s+)(.*?)(\s*)$/gm, (_m: string, prefix: string, body: string, tail: string) => {
        return prefix + body.replace(/[[\]{}:|]/g, " ") + tail;
      });
      if (!result) {
      toast.error(t("editor.aiSummaryEmptyResult"));
        setShowMermaidDialog(false);
        return;
      }
      setAiMermaidResult(result);
    } catch (e: any) {
      console.error("AI mermaid error:", e);
      toast.error(e?.message || t("editorUi.aiGenerateFailed"));
      setShowMermaidDialog(false);
    } finally {
      setAiMermaidLoading(false);
    }
  }, [activeNote, aiMermaidLoading, t]);

  const handleMermaidInsert = useCallback(() => {
    if (!activeNote || !aiMermaidResult) return;
    const md = "\n\n```mermaid\n" + aiMermaidResult + "\n```\n";
    const appended = editorHandleRef.current?.appendMarkdown?.(md);
    if (!appended) {
      try {
        navigator.clipboard.writeText("```mermaid\n" + aiMermaidResult + "\n```");
      toast.success(t("editor.aiSummaryCopied"));
    } catch { toast.error(t("editorUi.copyFailed")); }
      return;
    }
    try { editorHandleRef.current?.flushSave(); } catch {}
      toast.success(t("editorUi.noteInserted"));
    setShowMermaidDialog(false);
  }, [activeNote, aiMermaidResult, t]);
  /** 将 Mermaid mindmap 源码解析为 MindMapData */
  const parseMermaidToMindMap = useCallback((source: string): MindMapData | null => {
    try {
      const data = parseMermaidMindmap(source);
      return normalizeMindMapData(data);
    } catch {
      return null;
    }
  }, []);

  const [mermaidSavingMindMap, setMermaidSavingMindMap] = useState(false);
  const handleMermaidSaveAsMindMap = useCallback(async () => {
    if (!aiMermaidResult) return;
    const data = parseMermaidToMindMap(aiMermaidResult);
    if (!data) {
      toast.error(t("editorUi.mermaidToMindMapFailed"));
      return;
    }
    setMermaidSavingMindMap(true);
    try {
      const title = data.root.text.slice(0, 50) || t("editorUi.aiGeneratedMindMapTitle");
      const created = await api.createMindMap({ title, data: JSON.stringify(data) });
      toast.success(t("editorUi.savedAsMindMap"));
      setShowMermaidDialog(false);
      // 导图已归一为知识库文档：作为笔记打开（不再跳独立导图模块）。
      openInternalNoteLink(`note:${created.id}`);
    } catch (e: any) {
      console.error("Save mindmap error:", e);
      toast.error(e?.message || t("editorUi.saveFailed"));
    } finally {
      setMermaidSavingMindMap(false);
    }
  }, [aiMermaidResult, parseMermaidToMindMap, t]);

  const handleMoveToNotebook = useCallback(async (notebookId: string) => {
    if (!activeNote || notebookId === activeNote.notebookId) return;
    // ���� try/catch����˶Կ繤�����ƶ��᷵�� 400 CROSS_WORKSPACE_MOVE_FORBIDDEN��
    // ���������ð�ݳ� "Uncaught (in promise)" ����������ʶ������������ȷ��ʾ��
    try {
      const updated = await api.updateNote(activeNote.id, { notebookId } as any);
      actions.setActiveNote(updated);
      actions.updateNoteInList({ id: updated.id, notebookId: updated.notebookId });
      actions.updateNoteTab({ id: updated.id, notebookId: updated.notebookId, updatedAt: updated.updatedAt });
      setShowMoveDropdown(false);
      actions.refreshNotebooks();
    } catch (e: any) {
      const msg = String(e?.message || "");
      if (/CROSS_WORKSPACE_MOVE_FORBIDDEN/.test(msg)) {
      toast.error(t("editorUi.moveAcrossWorkspaceBlocked"));
      } else {
      toast.error(msg || t("editorUi.moveFailed"));
      }
      setShowMoveDropdown(false);
    }
  }, [activeNote, actions, t]);

  // ---- P3��AI �Զ����ཨ�� ----
  // ���"AI �������"��һ�� /ai/classify���� top-3 ������Ⱦ����������ڡ�
  // ��������ڼ䰴ť disabled��ʧ��ʱ�� toast ��ʾ���������û���ѡ��
  // ÿ�� activeNote �仯��ս��飬���⿴����һ���ʼǵľɽ����
  const [aiSuggestions, setAiSuggestions] = useState<{
    notebookId: string;
    notebookName: string;
    path: string;
    confidence: number;
    reason: string;
  }[] | null>(null);
  const [aiClassifyLoading, setAiClassifyLoading] = useState(false);

  useEffect(() => {
    setAiSuggestions(null);
  }, [activeNote?.id]);

  const handleAiClassify = useCallback(async () => {
    if (!activeNote || aiClassifyLoading) return;
    setAiClassifyLoading(true);
    try {
      const res = await api.aiClassify({ noteId: activeNote.id });
      // ���˵�"���ǵ�ǰ�ʼǱ�"�Ľ��顪��û������
      const filtered = res.suggestions.filter(
        (s) => s.notebookId !== activeNote.notebookId,
      );
      setAiSuggestions(filtered);
      if (filtered.length === 0) {
      toast.info(t("editor.aiClassifyNoSuggestion"));
      }
    } catch (e: any) {
      toast.error(e?.message || t("editor.aiClassifyFailed"));
    } finally {
      setAiClassifyLoading(false);
    }
  }, [activeNote, aiClassifyLoading, t]);

  // ���������������ȫһ�µıʼǱ���
  //
  // ��"�ƶ����ʼǱ�"�ĺ�ѡ�����ϸ�������**��ǰ�ʼ����ڵ� workspace**��
  // ��� PUT /notes/:id ��ǿ��Դ/Ŀ��ͬ workspace��������ǰ���� guard����
  // �û������������Ǹɾ���ͬ�ռ���������㵽��Ȼ�ᱻ 400 �ܾ��ıʼǱ���
  // workspaceId ��һ��undefined/"" ������ null��= ���˿ռ䣩��
  const notebookTree = useMemo(() => {
    const srcWs = (activeNote?.workspaceId || null) as string | null;
    const sameWsNotebooks = activeNote
      ? state.notebooks.filter((nb) => (nb.workspaceId || null) === srcWs)
      : state.notebooks;
    return buildTree(sameWsNotebooks);
  }, [state.notebooks, activeNote]);
  // ��ǰ�ʼ������ʼǱ�������·�������м��
  const currentPath = useMemo(
    () => findPathById(state.notebooks, activeNote?.notebookId),
    [state.notebooks, activeNote?.notebookId]
  );

  // ���� �ʼǼ����йǼ��� ����
  // �ڵ���ʼ��б������ݻ�û����ǰ��ʾ����̬
  if (noteLoading && !activeNote) {
    return (
      <NoteLoadingSkeleton
        state={noteLoadingState}
        onRetry={() => { void retryNoteLoad(); }}
        onBack={() => actions.setMobileView("list")}
        loadingLabel={t("editor.noteLoading")}
        errorTitle={t("noteList.loadErrorTitle")}
        errorDescription={t("noteList.loadErrorDesc")}
        retryLabel={t("noteList.retryLoad")}
      />
    );
  }

  if (!activeNote) {
    return (
      <div className="flex-1 flex flex-col bg-app-bg transition-colors relative">
        {/* ����˿�̬��ҲҪ����"չ���ʼ��б�"��ڣ�����һ���۵�+��ѡ�бʼǣ�������Ļ
            ��ֻʣ NavRailMobile���û��Ҳ����κλص��б��ķ�ʽ��ͼƬ�������� bug����
            ���ɾ��Զ�λ�����Ͻǣ������ƻ�ԭ�����еĿ�̬�Ӿ��� */}
        {/* 移除"展开笔记列表"悬浮按钮，用户可通过侧栏/快捷键恢复 */}
        {/* �ƶ��ˣ��������ذ�ť + ��ʾ��
            ������ԭ��̬�� `hidden md:flex` �����ݲ��������ƶ����е� editor ��ͼ��
            ���� activeNote ʱ��ĻһƬ�հף��û��Ҳ����ص��б�����ڣ�ϵͳ���ؼ�
            ��Ȼ�ܴ��� onBackToList���������û�/���Ƶ��������²���ֱ�ۣ���������
            ����"��ʼ�û��Ӧ"�����ﲹһ���ƶ��˿ɼ��ķ���������İ�����Ϊ���ס� */}
        <header data-adaptive-editor-empty-header className="flex items-center gap-2 px-3 py-2 border-b border-app-border bg-app-surface/50 md:hidden" style={{ paddingTop: 'calc(var(--safe-area-top) + 8px)' }}>
          <button
            data-adaptive-editor-back
            onClick={() => actions.setMobileView("list")}
            className="flex items-center text-accent-primary py-1.5 px-1.5 -ml-1.5 rounded-lg active:bg-app-hover"
          >
            <ChevronLeft size={24} />
            <span className="text-sm font-medium">{t('editor.back')}</span>
          </button>
        </header>
        <div className="flex-1 flex items-center justify-center px-6">
          {/* �����ԭ�п�̬�������Ӿ����䣩 */}
          <div className="text-center hidden md:flex flex-col items-center">
            <div className="relative mb-6">
              <div className="w-20 h-20 rounded-2xl bg-accent-primary/5 border border-accent-primary/10 flex items-center justify-center">
                <svg width="36" height="36" viewBox="0 0 24 24" fill="none" className="text-accent-primary/30">
                  <path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                  <polyline points="14,2 14,8 20,8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                  <line x1="8" y1="13" x2="16" y2="13" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
                  <line x1="8" y1="17" x2="12" y2="17" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
                </svg>
              </div>
              <div className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-accent-primary/10 border border-accent-primary/15 flex items-center justify-center">
                <span className="text-accent-primary/50 text-xs">?</span>
              </div>
            </div>
            <p className="text-tx-secondary text-sm font-medium mb-1">{t('editor.selectNote')}</p>
            <p className="text-tx-tertiary text-xs max-w-[220px] leading-relaxed">{t('editor.orCreateNew')}</p>
            <div className="flex items-center gap-3 mt-5">
              <kbd className="px-2 py-1 rounded-md bg-app-hover border border-app-border text-[10px] text-tx-tertiary font-mono">Alt+N</kbd>
<span className="text-[10px] text-tx-tertiary">{t("editor.newNoteShortcut")}</span>
            </div>
          </div>
          {/* �ƶ��˼򻯿�̬�������� header ����ṩ�����ɵ㽻���� */}
          <div className="text-center md:hidden flex flex-col items-center">
            <div className="w-16 h-16 rounded-2xl bg-accent-primary/5 border border-accent-primary/10 flex items-center justify-center mb-4">
              <svg width="28" height="28" viewBox="0 0 24 24" fill="none" className="text-accent-primary/30">
                <path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                <polyline points="14,2 14,8 20,8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
            </div>
            <p className="text-tx-secondary text-sm font-medium mb-1">{t('editor.selectNote')}</p>
            <p className="text-tx-tertiary text-xs max-w-[240px] leading-relaxed">{t('editor.orCreateNew')}</p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <motion.div
      key={activeNote.id}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: reduceMotion ? 0 : 0.15 }}
      className="flex-1 flex flex-col bg-app-bg overflow-hidden transition-colors relative"
    >
      {/* �ʼ��л� loading ���� */}
      <AnimatePresence>
        {noteLoading && (
          <motion.div
            key={`note-loading-${noteLoadingState.requestId}`}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reduceMotion ? 0 : 0.14, ease: "easeOut" }}
            className="absolute inset-0 z-50"
          >
            <NoteLoadingSkeleton
              mode="overlay"
              state={noteLoadingState}
              onRetry={() => { void retryNoteLoad(); }}
              onBack={() => actions.setMobileView("list")}
              loadingLabel={t("editor.noteLoading")}
              errorTitle={t("noteList.loadErrorTitle")}
              errorDescription={t("noteList.loadErrorDesc")}
              retryLabel={t("noteList.retryLoad")}
            />
          </motion.div>
        )}
      </AnimatePresence>
      {/* Mobile Editor Header �� iOS ���˫�нṹ
          �� 1 �У����� + ���м���ʼǱ�·����+ ͬ��״̬
          �� 2 �У���ǰ�ʼǱ��⣨�ضϣ�+ �ղ� + ����
          ˵����
            - С���������ޣ�ԭ��һ���� 5 ��ͼ�갴ť�Ѽ�ѹ���ҿ������ʼǱ�·������⣻
            - ��/�ö�����Ƶ���أ�Ų�� ? �˵����˵����ﷴӳ��ǰ״̬��
            - Presence ͷ����С�����岻���ƶ��˲���Ⱦ������˱����� */}
      <header
        data-mobile-editor-compact={compactMobileEditing ? "true" : "false"}
        className={cn("flex flex-col border-b border-app-border bg-app-surface/50 md:hidden", compactMobileEditing && "shadow-sm")}
        style={{ paddingTop: 'var(--safe-area-top)' }}
      >
        {/* �� 1 �У����� + ���м + ͬ�� */}
        <div className={cn("flex min-w-0 items-center gap-2 px-3 pt-2 pb-1", compactMobileEditing && "hidden")}>
          <button
            data-adaptive-editor-back
            onClick={() => actions.setMobileView("list")}
            className="flex items-center text-accent-primary py-1 px-1 -ml-1 rounded-lg active:bg-app-hover shrink-0"
            aria-label={t('editor.back')}
          >
            <ChevronLeft size={22} />
          </button>
          {/* ���м������·�������һ�μӴ�ǿ���������ɹ�������ضϳ� "..."
              �������"�ƶ����ʼǱ�"�˵�������������м�ɵ��������һ�£� */}
          <button
            onClick={() => { setShowMobileMenu(true); setShowMobileMoveMenu(true); }}
            className="flex-1 min-w-0 flex items-center gap-1 text-xs text-tx-tertiary active:bg-app-hover rounded-md px-1.5 py-1 overflow-hidden"
            title={t('editor.moveToNotebook')}
          >
            {currentPath.length > 0 ? (
              <span className="flex min-w-0 items-center gap-1 overflow-hidden">
                {currentPath.map((nb, idx) => {
                  const isLast = idx === currentPath.length - 1;
                  return (
                    <React.Fragment key={nb.id}>
                      {idx > 0 && <ChevronRight size={10} className="text-tx-tertiary/60 shrink-0" />}
                      <span className={cn("flex min-w-0 items-center gap-0.5", isLast ? "text-tx-secondary font-medium" : "shrink-0")}>
                        <NotebookLineIcon depth={idx} size={12} />
                        <span className={cn("truncate", isLast ? "max-w-[120px]" : "max-w-[64px]")}>{nb.name}</span>
                      </span>
                    </React.Fragment>
                  );
                })}
              </span>
            ) : (
              <NotebookLineIcon depth={0} size={12} />
            )}
          </button>
          <div className="shrink-0">
            <SyncIndicator syncStatus={syncStatus} lastSyncedAt={lastSyncedAt} onManualSync={handleManualSync} />
          </div>
        </div>
        {/* �� 2 �У����� + �ղ� + ���� */}
        <div className={cn("flex items-center gap-1", compactMobileEditing ? "px-2 py-1" : "px-3 pb-2 pt-0.5")}>
          {compactMobileEditing && (
            <button
              data-adaptive-editor-back
              onClick={() => actions.setMobileView("list")}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-accent-primary active:bg-app-hover"
              aria-label={t('editor.back')}
            >
              <ChevronLeft size={22} />
            </button>
          )}
          <div className="flex-1 min-w-0 flex items-center gap-1.5">
            {/* ��/�ö� ״̬���£�ֻ��ʾ�Ѽ���״̬��δ���ռλ��
                ע�⣺isLocked / isPinned �� SQLite ���� 0/1��ֱ�� `value && <Icon/>`
                �� value=0 ʱ��·��������� 0��React ��� 0 ���ı���Ⱦ��������
                ���������������ʽ�����жϣ�����ҳ��������� "0"�� */}
            {/* ����ǰ����ͼ�꣺���������ó�ɫ��ʾ���־�������
                ֻ�ǻỰ����ƫ�á��򿪼���������ɣ��ø�ǳ�Ļ�ɫ����������״̬�� */}
            {activeNote.isLocked
              ? <Lock size={13} className="text-orange-500 shrink-0" />
              : isViewLocked
                ? <Lock size={13} className="text-tx-tertiary shrink-0" />
                : null}
            <span className="truncate text-sm font-semibold text-tx-primary">
              {activeNote.title || t('editor.untitled')}
            </span>
            {activeNote.isUnlisted === 1 && (
              <button
                type="button"
                onClick={exitAnonymousNote}
                title={t("editorUi.backToSourceNote")}
                className="shrink-0 rounded-md bg-app-hover px-1.5 py-0.5 text-[11px] font-medium text-tx-secondary active:bg-app-active"
              >
                {t("editorUi.back")}
              </button>
            )}
          </div>
          {/* ���� / �������ƶ��˹̶���������ť��࣬���ֳ�������ȶ��ɼ��� */}
          <Button
            variant="ghost" size="icon" className={cn("h-8 w-8 shrink-0", compactMobileEditing && "hidden")}
            onClick={toggleLock}
            disabled={isTrashed}
            aria-label={effectiveLocked ? t('editor.unlockTooltip') : t('editor.lockTooltip')}
            title={isTrashed ? t('editor.trashTooltip') : effectiveLocked ? t('editor.unlockTooltip') : t('editor.lockTooltip')}
          >
            {effectiveLocked
              ? <Lock size={17} className="text-orange-500" />
              : <Unlock size={17} className="text-tx-tertiary" />}
          </Button>
          {/* �����������滻�����ƶ��˸�Ƶ�������ᵽ��������������
              ͨ���Զ����¼� 'baseforge:open-search' ���� TiptapEditor �ڲ��� SearchReplacePanel��
              ����� TiptapEditor ���ڲ� state �������ⲿ����������ӿڸɾ��� */}
          <Button
            variant="ghost" size="icon" className={cn("h-8 w-8 shrink-0", compactMobileEditing && "hidden")}
            onClick={() => window.dispatchEvent(new CustomEvent('baseforge:open-search'))}
            aria-label={t('editor.searchInNote')}
          >
            <Search size={17} />
          </Button>
          <Button variant="ghost" size="icon" className={cn("h-8 w-8 shrink-0", compactMobileEditing && "hidden")} onClick={toggleFavorite}
            disabled={isTrashed}
            aria-label={activeNote.isFavorite ? t('editor.unfavoriteTooltip') : t('editor.favoriteTooltip')}>
            <Star size={17} className={cn(activeNote.isFavorite && "text-amber-400 fill-amber-400")} />
          </Button>
          {/* ���������ť */}
          <div className="relative shrink-0" ref={mobileMenuRef}>
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8"
              onClick={() => {
                const nextOpen = !showMobileMenu;
                if (nextOpen) window.dispatchEvent(new CustomEvent('baseforge:close-search'));
                setShowMobileMenu(nextOpen);
                setShowMobileMoveMenu(false);
              }}
            >
              <MoreHorizontal size={16} />
            </Button>
            {/* ������������˵� */}
            <AnimatePresence>
              {showMobileMenu && (
                <motion.div
                  initial={{ opacity: 0, scale: 0.95, y: -4 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.95, y: -4 }}
                  transition={{ duration: 0.12 }}
                  className="absolute top-full right-0 mt-1 w-56 max-h-[calc(100vh-9rem)] bg-app-elevated border border-app-border rounded-lg shadow-xl z-50 py-1 overflow-x-hidden overflow-y-auto overscroll-contain"
                  style={{
                    maxHeight: "calc(100dvh - 9rem - env(safe-area-inset-bottom, 0px))",
                    WebkitOverflowScrolling: "touch",
                  }}
                >
                  {/* �ö� / ȡ���ö� */}
                  <button
                    onClick={() => {
                      window.dispatchEvent(new CustomEvent('baseforge:open-search'));
                      setShowMobileMenu(false);
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-tx-secondary active:bg-app-hover transition-colors"
                  >
                    <Search size={15} className="text-tx-tertiary" />
                    <span>{t('editor.searchInNote')}</span>
                  </button>
                  <button
                    onClick={() => { toggleFavorite(); setShowMobileMenu(false); }}
                    disabled={isTrashed}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-tx-secondary active:bg-app-hover transition-colors disabled:opacity-40"
                  >
                    <Star size={15} className={cn(activeNote.isFavorite ? "text-amber-400 fill-amber-400" : "text-tx-tertiary")} />
                    <span>{activeNote.isFavorite ? t('editor.unfavoriteTooltip') : t('editor.favoriteTooltip')}</span>
                  </button>
                  <button
                    onClick={() => { toggleLock(); setShowMobileMenu(false); }}
                    disabled={isTrashed}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-tx-secondary active:bg-app-hover transition-colors disabled:opacity-40"
                  >
                    {effectiveLocked ? <Lock size={15} className="text-orange-500" /> : <Unlock size={15} className="text-tx-tertiary" />}
                    <span>{effectiveLocked ? t('editor.unlockTooltip') : t('editor.lockTooltip')}</span>
                  </button>
                  <div className="h-px bg-app-border mx-2 my-0.5" />
                  {/* �ƶ��ʼǱ� */}
                  <button
                    onClick={() => setShowMobileMoveMenu(!showMobileMoveMenu)}
                    disabled={isTrashed}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-tx-secondary active:bg-app-hover transition-colors disabled:opacity-40"
                  >
                    <FolderInput size={15} className="text-tx-tertiary" />
                    <span className="flex-1 text-left">{t('editor.moveToNotebook')}</span>
                    <ChevronRight size={14} className="text-tx-tertiary" />
                  </button>
                  {/* �ƶ��ʼǱ��Ӳ˵� */}
                  <AnimatePresence>
                    {showMobileMoveMenu && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: "auto", opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.15 }}
                        className="overflow-hidden border-t border-b border-app-border bg-app-bg/50"
                      >
                        <div className="max-h-56 overflow-auto py-1 px-1">
                          {notebookTree.map((nb) => (
                            <MoveTreeItem
                              key={nb.id}
                              notebook={nb}
                              depth={0}
                              currentId={activeNote.notebookId}
                              onSelect={(id) => {
                                handleMoveToNotebook(id);
                                setShowMobileMenu(false);
                                setShowMobileMoveMenu(false);
                              }}
                            />
                          ))}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                  {/* ��� */}
                  <button
                    onClick={() => {
                      setShowMobileOutline(true);
                      setShowMobileMenu(false);
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-tx-secondary active:bg-app-hover transition-colors"
                  >
                    <ListTree size={15} className="text-tx-tertiary" />
                    <span>{t('editor.showOutline')}</span>
                  </button>
                  <div className="h-px bg-app-border mx-2 my-0.5" />
                  {/* AI ���ɱ��� */}
                  <button
                    onClick={() => {
                      handleAITitle();
                      setShowMobileMenu(false);
                    }}
                    disabled={aiTitleLoading || !activeNote.contentText || effectiveLocked}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-tx-secondary active:bg-app-hover transition-colors disabled:opacity-40"
                  >
                    {aiTitleLoading ? <Loader2 size={15} className="animate-spin text-violet-500" /> : <Type size={15} className="text-violet-500" />}
                    <span>{t('editor.aiGenerateTitle')}</span>
                  </button>
                  {/* AI �Ƽ���ǩ */}
                  <button
                    onClick={() => {
                      handleAITags();
                      setShowMobileMenu(false);
                    }}
                    disabled={aiTagsLoading || !activeNote.contentText || effectiveLocked}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-tx-secondary active:bg-app-hover transition-colors disabled:opacity-40"
                  >
                    {aiTagsLoading ? <Loader2 size={15} className="animate-spin text-violet-500" /> : <TagIcon size={15} className="text-violet-500" />}
                    <span>{t('editor.aiSuggestTags')}</span>
                  </button>
                  {/* AI �ܽ� */}
                  <button
                    onClick={() => {
                      handleAISummary();
                      setShowMobileMenu(false);
                    }}
                    disabled={aiSummaryLoading || !activeNote.contentText || effectiveLocked}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-tx-secondary active:bg-app-hover transition-colors disabled:opacity-40"
                  >
                    {aiSummaryLoading ? <Loader2 size={15} className="animate-spin text-violet-500" /> : <Sparkles size={15} className="text-violet-500" />}
                    <span>{t('editor.aiSummary')}</span>
                  </button>
                  <div className="h-px bg-app-border mx-2 my-0.5" />
                  {/* ���� */}
                  <button
                    onClick={() => {
                      setShowShareModal(true);
                      setShowMobileMenu(false);
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-tx-secondary active:bg-app-hover transition-colors"
                  >
                    <Share2 size={15} className="text-emerald-500" />
                    <span>{t('editor.shareNote')}</span>
                  </button>
                  {/* �汾��ʷ */}
                  <button
                    onClick={() => {
                      setShowVersionHistory(true);
                      setShowMobileMenu(false);
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-tx-secondary active:bg-app-hover transition-colors"
                  >
                    <History size={15} className="text-violet-500" />
                    <span>{t('editor.versionHistory')}</span>
                  </button>
                  {/* 保存版本（手动备份） */}
                  <button
                    onClick={() => {
                      setShowSaveVersionDialog(true);
                      setShowMobileMenu(false);
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-tx-secondary active:bg-app-hover transition-colors"
                  >
                    <Save size={15} className="text-violet-500" />
                    <span>{t('editor.saveVersion')}</span>
                  </button>
                  {/* ���� */}
                  <button
                    onClick={() => {
                      setShowCommentPanel(true);
                      setShowMobileMenu(false);
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-tx-secondary active:bg-app-hover transition-colors"
                  >
                    <MessageCircle size={15} className="text-blue-500" />
                    <span>{t('editor.noteComments')}</span>
                  </button>
                  {/* 反向链接 BACKLINKS-02 */}
                  <button
                    onClick={() => {
                      setShowBacklinksPanel(true);
                      setShowMobileMenu(false);
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-tx-secondary active:bg-app-hover transition-colors"
                  >
                    <Link2 size={15} className="text-emerald-500" />
                    <span>{t("editorUi.backlinks")}</span>
                    {!backlinksLoading && backlinksCount !== null && backlinksCount > 0 && (
                      <span className="ml-auto text-xs text-tx-tertiary">{backlinksCount}</span>
                    )}
                  </button>
                  {/* ����Ŀ¼ */}
                  <button
                    onClick={() => {
                      setShowAttachmentsPanel(true);
                      setShowMobileMenu(false);
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-tx-secondary active:bg-app-hover transition-colors"
                  >
                    <Paperclip size={15} className="text-amber-500" />
                    <span>{t('editor.attachments')}</span>
                  </button>
                  {canSplitDocument && onSplitDocument && (
                    <button
                      onClick={() => {
                        onSplitDocument();
                        setShowMobileMenu(false);
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-tx-secondary active:bg-app-hover transition-colors"
                    >
                      <Scissors size={15} className="text-accent-primary" />
                      <span>{t("editorUi.splitDocument")}</span>
                    </button>
                  )}
                  {/* HTML Ԥ�� / �༭�л����� HTML Ƭ�αʼ���ʾ����ȫ��¡��֧�ֱ༭�� */}
                  {noteIsHtml && !noteIsFullHtmlDoc && (
                    <>
                      <div className="h-px bg-app-border mx-2 my-0.5" />
                      <button
                        onClick={async () => {
                          setShowMobileMenu(false);
                          await handleToggleHtmlPreviewMode();
                        }}
                        className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-tx-secondary active:bg-app-hover transition-colors"
                      >
                        {htmlPreviewMode ? <Pencil size={15} className="text-amber-500" /> : <Eye size={15} className="text-blue-500" />}
                        <span>{htmlPreviewMode ? t("editor.htmlPreview.switchToEdit") : t("editor.htmlPreview.switchToPreview")}</span>
                      </button>
                    </>
                  )}
                  <div className="h-px bg-app-border mx-2 my-0.5" />
                  <button
                    onClick={() => { setShowMobileMenu(false); handleExportMarkdown(false); }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-tx-secondary active:bg-app-hover transition-colors"
                  >
                    <Download size={15} className="text-tx-tertiary" />
                    <span>{t("noteList.exportAsMarkdown")}</span>
                  </button>
                  <button
                    onClick={() => { setShowMobileMenu(false); handleExportMarkdown(true); }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-tx-secondary active:bg-app-hover transition-colors"
                  >
                    <Download size={15} className="text-tx-tertiary" />
                    <span>{t("noteList.exportAsMarkdownZip")}</span>
                  </button>
                  <button
                    onClick={() => { setShowMobileMenu(false); handleExportPDF(); }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-tx-secondary active:bg-app-hover transition-colors"
                  >
                    <FileText size={15} className="text-tx-tertiary" />
                    <span>{t("noteList.exportAsPDF")}</span>
                  </button>
                  <button
                    onClick={() => { setShowMobileMenu(false); handlePrintNote(); }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-tx-secondary active:bg-app-hover transition-colors"
                  >
                    <Printer size={15} className="text-tx-tertiary" />
                    <span>{t("note.print")}</span>
                  </button>
                  {/* NOTE-IMAGE-EXPORT-01: 导出为图片 */}
                  <button
                    onClick={() => { setShowMobileMenu(false); handleExportNoteImage("png"); }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-tx-secondary active:bg-app-hover transition-colors"
                  >
                    <Image size={15} className="text-tx-tertiary" />
                    <span>{t("note.exportAsPng")}</span>
                  </button>
                  <button
                    onClick={() => { setShowMobileMenu(false); handleExportNoteImage("jpg"); }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-tx-secondary active:bg-app-hover transition-colors"
                  >
                    <Image size={15} className="text-tx-tertiary" />
                    <span>{t("note.exportAsJpg")}</span>
                  </button>
                  <button
                    onClick={() => { setShowMobileMenu(false); handleExportWord(); }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-tx-secondary active:bg-app-hover transition-colors"
                  >
                    <FileType2 size={15} className="text-tx-tertiary" />
                    <span>{t("noteList.exportAsWord")}</span>
                  </button>
                  <div className="h-px bg-app-border mx-2 my-0.5" />
                  {/* ɾ���ʼ� */}
                  <button
                    onClick={() => {
                      moveToTrash();
                      setShowMobileMenu(false);
                    }}
                    disabled={effectiveLocked}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-red-500 active:bg-red-50 dark:active:bg-red-900/20 transition-colors disabled:opacity-40"
                  >
                    <Trash2 size={15} />
                    <span>{t('editor.trashTooltip')}</span>
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </header>

      {/* Mobile Outline Panel (ȫ������) */}
      <AnimatePresence>
        {showMobileOutline && (
          <motion.div
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: "spring", damping: 25, stiffness: 300 }}
            className="fixed inset-0 z-40 bg-app-surface flex flex-col md:hidden"
            style={{ paddingTop: 'var(--safe-area-top)' }}
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-app-border">
              <div className="flex items-center gap-1.5 text-sm font-semibold text-tx-primary">
                <ListTree size={16} className="text-accent-primary" />
                <span>{t('editor.outline')}</span>
              </div>
              <button
                onClick={() => setShowMobileOutline(false)}
                className="p-1.5 rounded-md hover:bg-app-hover text-tx-secondary transition-colors"
              >
                <X size={18} />
              </button>
            </div>
            <ScrollArea className="flex-1">
              <div className="py-2 px-2">
                {headings.length === 0 ? (
                  <div className="px-3 py-12 text-center">
                    <p className="text-sm text-tx-tertiary">{t('editor.noHeadings')}</p>
                    <p className="text-xs text-tx-tertiary mt-1">{t('editor.noHeadingsHint')}</p>
                  </div>
                ) : (
                  headings.map((h) => (
                    <button
                      key={h.id}
                      onClick={() => {
                        scrollToRef.current?.(h.pos);
                        setShowMobileOutline(false);
                      }}
                      className={cn(
                        "w-full text-left px-4 py-2.5 text-sm transition-colors active:bg-app-hover rounded-lg",
                        h.level === 1 && "font-medium text-tx-primary",
                        h.level === 2 && "text-tx-secondary",
                        h.level === 3 && "text-tx-tertiary",
                      )}
                      style={{ paddingLeft: `${(h.level - 1) * 16 + 16}px` }}
                    >
                      <span className={cn(
                        "inline-block w-2 h-2 rounded-full mr-2.5 shrink-0 align-middle",
                        h.level === 1 && "bg-accent-primary",
                        h.level === 2 && "bg-accent-primary/50",
                        h.level === 3 && "bg-tx-tertiary/50",
                      )} />
                      {h.text || t('editor.untitled')}
                    </button>
                  ))
                )}
              </div>
            </ScrollArea>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Desktop Editor Header（分屏时由宿主 portal 到全宽位置：顶栏 + 工具栏各一条，都在内容分栏之上） */}
      <EditorToolbarPortal target={chromeSlot}>
      <div className="hidden md:flex h-12 shrink-0 min-w-0 items-center justify-between gap-3 px-4 border-b border-app-border bg-app-surface/30 transition-colors">
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          {/* �ʼ��б����۵�ʱ���������ṩ��չ������ť��δ�۵�ʱ���ء�
              ����������м��࣬�����ڡ���˭���б���ס�ˡ������֪��һ�ۿ����� */}
          {/* 移除"展开笔记列表"按钮，用户可通过侧栏/快捷键恢复 */}
          <div className="relative shrink min-w-0 max-w-[300px]">
          <button
            onClick={() => setShowMoveDropdown(!showMoveDropdown)}
            className="flex h-7 min-w-0 max-w-full items-center gap-1 overflow-hidden rounded-lg px-2 text-[12.5px] text-tx-secondary transition-colors hover:bg-app-hover hover:text-tx-primary"
            title={t('editor.moveToNotebook')}
          >
            {currentPath.length > 0 ? (
              <span className="flex min-w-0 items-center gap-1 overflow-hidden">
                {currentPath.map((nb, idx) => {
                  const isLast = idx === currentPath.length - 1;
                  // ĩ�������������ضϣ�min-w-0 + ���� shrink-0�����м�α��ֽ��ղ�����
                  // ֮ǰ���жζ��� shrink-0 + truncate������ truncate ʧЧ�������� emoji/��ͷ�Ӿ��ص�
                  return (
                    <React.Fragment key={nb.id}>
                      {idx > 0 && <ChevronRight size={11} className="text-tx-tertiary/60 shrink-0" />}
                      <span
                        className={cn(
                          "flex items-center gap-1",
                          isLast ? "min-w-0 text-tx-secondary font-medium" : "shrink-0"
                        )}
                      >
                        <NotebookLineIcon depth={idx} size={12} />
                        <span className={cn("truncate", isLast ? "max-w-[180px]" : "max-w-[120px]")}>
                          {nb.name}
                        </span>
                      </span>
                    </React.Fragment>
                  );
                })}
              </span>
            ) : (
              <NotebookLineIcon depth={0} size={12} />
            )}
            <ChevronDown size={12} className="shrink-0 ml-0.5" />
          </button>
          {showMoveDropdown && (
            <>
              <div className="fixed inset-0 z-40" onClick={() => setShowMoveDropdown(false)} />
              <div
                ref={moveDropdownRef}
                        className="absolute top-full left-0 mt-1 w-72 bg-white dark:bg-zinc-950 border border-app-border rounded-lg shadow-xl z-50 py-1 max-h-96 overflow-auto"
                style={{ animation: "contextMenuIn 0.12s ease-out" }}
              >
                {/* ���� P3��AI ������� ����
                    ���ڶ�������λ�ã����������� �� չʾ���� �� ������ƶ���
                    ���鲻����"ȫ���ʼǱ�"��ѡ�б����û����ֶ��߹��档 */}
                <div className="px-2 pt-1 pb-0.5">
                  <button
                    onClick={handleAiClassify}
                    disabled={aiClassifyLoading}
                    className="w-full flex items-center gap-2 px-2 py-1.5 text-xs rounded-md text-violet-600 dark:text-violet-400 hover:bg-violet-50 dark:hover:bg-violet-500/10 disabled:opacity-50 disabled:cursor-wait transition-colors"
                    title={t('editor.aiClassifyTip') || "���ڱʼ������Ƽ�Ŀ��ʼǱ�"}
                  >
                    {aiClassifyLoading ? (
                      <Loader2 size={12} className="animate-spin" />
                    ) : (
                      <Sparkles size={12} />
                    )}
                    <span className="flex-1 text-left">
                      {aiClassifyLoading
                        ? (t('editor.aiClassifyLoading') || "AI ���ڷ�����")
                        : (t('editor.aiClassifyAction') || "AI �������")}
                    </span>
                  </button>
                  {aiSuggestions && aiSuggestions.length > 0 && (
                    <div className="mt-1 pl-1 border-l-2 border-violet-200 dark:border-violet-500/30 ml-1.5 flex flex-col gap-0.5">
                      {aiSuggestions.map((s) => (
                        <button
                          key={s.notebookId}
                          onClick={() => handleMoveToNotebook(s.notebookId)}
                          className="group w-full flex items-start gap-2 px-2 py-1.5 text-xs rounded-md hover:bg-violet-50 dark:hover:bg-violet-500/10 transition-colors text-left"
                          title={s.reason || s.path}
                        >
                          <FolderInput size={11} className="mt-0.5 shrink-0 text-violet-500" />
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate text-tx-primary group-hover:text-violet-600 dark:group-hover:text-violet-400">
                                {s.path}
                              </span>
                              <span className="shrink-0 text-[10px] text-violet-500/80 font-mono">
                                {Math.round(s.confidence * 100)}%
                              </span>
                            </div>
                            {s.reason && (
                              <div className="text-[10px] text-tx-tertiary truncate mt-0.5">
                                {s.reason}
                              </div>
                            )}
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="px-3 py-1.5 mt-1 text-[10px] font-medium text-tx-tertiary border-t border-b border-app-border">
                  {t('editor.moveToLabel')}
                </div>
                <div className="px-1 pb-1 pt-1">
                  {notebookTree.map((nb) => (
                    <MoveTreeItem
                      key={nb.id}
                      notebook={nb}
                      depth={0}
                      currentId={activeNote.notebookId}
                      onSelect={handleMoveToNotebook}
                    />
                  ))}
                </div>
              </div>
            </>
          )}
          </div>
          {/* 台头标题（桌面端）：紧跟面包屑右侧，与版本/更新时间同行。
              必须在左区 div 内部（不作为 header 的独立 flex 子元素，
              否则会被 flex 推到右上角）。左区是 items-center，标题用
              items-baseline 与元信息基线对齐。 */}
          <span className="flex min-w-0 items-baseline gap-2 ml-1">
            <span
              className="min-w-0 flex-1 truncate text-base font-normal text-tx-primary"
              title={activeNote.title || t('editor.untitled')}
            >
              {activeNote.title || t('editor.untitled')}
            </span>
          </span>
          {collabYDoc && (
            <span
              className="inline-flex shrink-0 items-center gap-1 rounded border border-accent-primary/20 bg-accent-primary/5 px-1.5 py-0.5 text-[10px] font-medium text-accent-primary"
              title={t("editorUi.liveCollab")}
            >
              <span className="h-1.5 w-1.5 rounded-full bg-accent-primary animate-pulse" />
              Live
            </span>
          )}
          {activeNote.contentFormat === "markdown" ? (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-mono font-medium text-emerald-500" title={t('note.format.markdown')}>
              <FileCode size={11} />
              {t('note.format.markdownShort')}
            </span>
          ) : activeNote.contentFormat === "board" ? (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-teal-500/10 px-1.5 py-0.5 text-[10px] font-mono font-medium text-teal-600" title={t("editorUi.boardDoc")}>
              <PenTool size={11} />
              {t("editorUi.board")}
            </span>
          ) : activeNote.contentFormat === "mindmap" ? (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-violet-500/10 px-1.5 py-0.5 text-[10px] font-mono font-medium text-violet-500" title={t("editorUi.mindMapDoc")}>
              <Waypoints size={11} />
              {t("editorUi.mindMapShort")}
            </span>
          ) : activeNote.contentFormat === "pdf" ? (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-red-500/10 px-1.5 py-0.5 text-[10px] font-mono font-medium text-red-500" title={t("editorUi.pdfDoc")}>
              <FileText size={11} />
              PDF
            </span>
          ) : (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-app-hover px-1.5 py-0.5 text-[10px] font-mono text-tx-tertiary" title={t('note.format.richText')}>
              <FileText size={11} />
              {t('note.format.richTextShort')}
            </span>
          )}
          {activeNote.isUnlisted === 1 && (
            <button
              type="button"
              onClick={exitAnonymousNote}
              title={t("editorUi.backToSourceNote")}
              className="inline-flex shrink-0 items-center gap-1 rounded-md bg-app-hover px-1.5 py-0.5 text-[10px] font-medium text-tx-secondary transition-colors hover:bg-app-active hover:text-tx-primary"
            >
              <ArrowLeft size={11} />
              {t("editorUi.back")}
            </button>
          )}
          <button
            type="button"
            onClick={() => { setShowVersionHistory(true); }}
            className="shrink-0 whitespace-nowrap text-[11px] text-tx-tertiary hover:text-accent-primary hover:underline cursor-pointer bg-transparent border-none p-0"
            title={t('editor.versionHistory')}
          >
            {/* 顶栏只显示版本记录号（随三个显式入口落记录而 +1），点击打开版本历史面板 */}
            {t('tiptap.version')}{latestRecordVersion ?? 0}
          </button>
        </div>

        {/* Sync Indicator + Grouped Actions */}
        <div className="flex shrink-0 items-center gap-1.5">
          {/* ͬ��״̬ */}
          <SyncIndicator
            syncStatus={syncStatus}
            lastSyncedAt={lastSyncedAt}
            onManualSync={handleManualSync}
          />

          <div className="h-4 w-px shrink-0 bg-app-border" />

          {/* �༭������ */}
          <div className="flex shrink-0 items-center gap-0.5 bg-app-hover/50 rounded-lg px-1 py-0.5">
            <Button
              variant="ghost" size="icon" className="h-7 w-7 rounded-md"
              onClick={toggleLock}
              title={effectiveLocked ? t('editor.unlockTooltip') : t('editor.lockTooltip')}
            >
              {effectiveLocked
                ? <Lock size={14} className={activeNote.isLocked ? "text-orange-500" : "text-tx-tertiary"} />
                : <Unlock size={14} />}
            </Button>
            <Button
              variant="ghost" size="icon" className="h-7 w-7 rounded-md"
              onClick={toggleFavorite}
              title={activeNote.isFavorite ? t('editor.unfavoriteTooltip') : t('editor.favoriteTooltip')}
            >
              <Star size={14} className={cn(activeNote.isFavorite && "text-amber-400 fill-amber-400")} />
            </Button>
          </div>

          {/* ���� */}
          <Button
            variant="ghost" size="icon" className="h-7 w-7 shrink-0"
            onClick={() => setShowShareModal(true)}
            title={t('editor.shareNote')}
          >
            <Share2 size={14} className="text-emerald-500" />
          </Button>

          {noteIsHtml && (
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7 shrink-0"
              onClick={handleToggleHtmlPreviewMode}
              title={htmlPreviewMode ? t("editor.htmlPreview.switchToEditTooltip") : t("editor.htmlPreview.switchToPreviewTooltip")}
              aria-label={htmlPreviewMode ? t("editor.htmlPreview.switchToEdit") : t("editor.htmlPreview.switchToPreview")}
            >
              {htmlPreviewMode
                ? <Pencil size={14} className="text-amber-500" />
                : <Eye size={14} className="text-blue-500" />}
            </Button>
          )}

          {/* 大纲显示/隐藏（桌面顶栏）：点亮 = mini 刻度条 + 悬浮浮出；钉住由面板内图钉控制。
              仅富文本/Markdown 文档有此入口（其它类型没有标题层级）。 */}
          {!state.editorFullscreen && outlineSupported && (
            <Button
              variant="ghost" size="icon" className="h-7 w-7 shrink-0"
              onClick={() => setOutlineHidden((hidden) => !hidden)}
              title={outlineHidden ? t('editor.showOutline') : t('editor.hideOutline')}
              aria-pressed={!outlineHidden}
            >
              <ListTree
                size={14}
                className={cn(outlineHidden ? "text-tx-tertiary" : "text-accent-primary")}
              />
            </Button>
          )}

          {/* 全屏 */}
          <Button
            variant="ghost" size="icon" className="h-7 w-7 shrink-0"
            onClick={toggleEditorFullscreen}
            title={state.editorFullscreen ? t("editorUi.exitFullscreen") : t("editorUi.enterFullscreen")}
            aria-label={state.editorFullscreen ? t("editorUi.exitFullscreen") : t("editorUi.enterFullscreen")}
          >
            {state.editorFullscreen
              ? <Minimize2 size={14} className="text-accent-primary" />
              : <Maximize2 size={14} />}
          </Button>

          {/* �༭��ģʽ�л���MD / Tiptap�� */}
          {/*
            ����Ѷ���ͨ�û����أ����ļ����� SHOW_EDITOR_MODE_TOGGLE ע�ͣ���
            URL `?md=1|0` ��Ȼ��Ч��toggleEditorMode ����Э�鱣�����·���

            disabled ������
              - �� modeSwitching�������л��У��������롣
            ���� collabSynced��
              ���ڰ汾���� `collabReady && !collabSynced` ʱ���ð�ť + ��ʾ"Эͬ
              ����ͬ����"tooltip����ʵ�ⷢ�ֲ��ֻ����� collabSynced ���ɿ���ͣ����
              false������ realtime δ��ͨ��provider ��̬�������� y:sync ��ʧ����
              ���°�ť���û����޷��л� RTE ���� ���Ǳ�"���ж���"�����ص��������⡣
              �����ı���������� `toggleEditorMode` ��ͷ�����Ϸ� �� ��ڣ���
                if (collabReadyRef.current && !collabSyncedRef.current) {
                  toast.error(...); return;
                }
              ��ť���ֿɵ������ CRDT ��δ sync ֻ�� toast ��ִ���л���sync ��ɺ�
              �ٵ㼴��˳���л�����Զ��������"��ť����"����״̬��
          */}
          {SHOW_EDITOR_MODE_TOGGLE && (
            <button
              onClick={toggleEditorMode}
              disabled={modeSwitching}
              title={
                modeSwitching
                  ? t("editor.modeSwitch.switching")
                  : editorMode === "md"
                  ? t("editor.modeSwitch.toTiptap")
                  : t("editor.modeSwitch.toMd")
              }
              className={cn(
                "flex items-center gap-1 h-7 px-1.5 rounded-md text-[10px] font-mono font-medium transition-colors border",
                editorMode === "md"
                  ? "bg-accent-primary/10 text-accent-primary border-accent-primary/30 hover:bg-accent-primary/15"
                  : "bg-app-hover text-tx-tertiary border-app-border hover:text-tx-secondary hover:bg-app-active",
                modeSwitching && "opacity-50 cursor-not-allowed"
              )}
            >
              <FileCode size={12} />
              <span>{editorMode === "md" ? "MD" : "RTE"}</span>
            </button>
          )}

          {/* 大纲切换已移至 ⋯ More 二级菜单（移除操作按钮组的 ListTree 按钮） */}

          <div data-editor-more-menu="desktop" className="relative shrink-0" ref={desktopMoreMenuRef}>
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              onClick={() => setShowDesktopMoreMenu((open) => !open)}
              title={t("tiptap.moreMenu")}
              aria-label={t("tiptap.moreMenu")}
            >
              <MoreHorizontal size={14} />
            </Button>
            <AnimatePresence>
              {showDesktopMoreMenu && (
                <motion.div
                  initial={{ opacity: 0, scale: 0.96, y: -4 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.96, y: -4 }}
                  transition={{ duration: 0.12 }}
                  className="absolute right-0 top-full z-50 mt-1 w-72 overflow-y-auto max-h-[80vh] rounded-lg border border-app-border bg-app-elevated py-1 shadow-xl"
                >
                  <div className="px-3 py-2 border-b border-app-border">
                    <div className="flex items-center justify-between gap-2 text-[11px] text-tx-tertiary">
                      <span>{activeNote.contentFormat === "markdown" ? t('note.format.markdown') : t('note.format.richText')}</span>
                      {noteIsHtml && <span className="rounded bg-blue-500/10 px-1.5 py-0.5 text-blue-500">HTML</span>}
                    </div>
                    <div className="mt-1">
                      <PresenceBar users={presenceUsers} isConnected={isConnected} />
                    </div>
                  </div>

                  <button
                    onClick={() => { setShowMoveDropdown(true); setShowDesktopMoreMenu(false); }}
                    disabled={isTrashed}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-tx-secondary hover:bg-app-hover transition-colors disabled:opacity-40"
                  >
                    <FolderInput size={15} className="text-tx-tertiary" />
                    <span>{t('editor.moveToNotebook')}</span>
                  </button>
                  <button
                    onClick={() => { setShowAttachmentsPanel(true); setShowDesktopMoreMenu(false); }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-tx-secondary hover:bg-app-hover transition-colors"
                  >
                    <Paperclip size={15} className="text-amber-500" />
                    <span>{t('editor.attachments')}</span>
                  </button>
                  {canSplitDocument && onSplitDocument && (
                    <button
                      onClick={() => { onSplitDocument(); setShowDesktopMoreMenu(false); }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-tx-secondary hover:bg-app-hover transition-colors"
                    >
                      <Scissors size={15} className="text-accent-primary" />
                      <span>{t("editorUi.splitDocument")}</span>
                    </button>
                  )}
                  {/* 「在右侧分屏打开」只在知识树节点 / 笔记列表的右键菜单里：
                      文档自己的 ⋯ 里做「给自己分屏」没有语义，已移除 */}

                  {/* 布局模式切换（原悬浮按钮已删除，入口移到此处） */}
                  <div className="px-3 py-2">
                    <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-medium text-tx-tertiary">
                      <PanelLeftClose size={13} />
                      <span>{t("editorUi.layoutMode")}</span>
                    </div>
                    <div className="grid grid-cols-3 gap-1">
                      <button
                        type="button"
                        onClick={() => selectLayout("standard")}
                        className={cn(
                          "rounded-md px-2 py-1.5 text-xs transition-colors",
                          currentLayout === "standard"
                            ? "bg-accent-primary/10 text-accent-primary"
                            : "text-tx-secondary hover:bg-app-hover",
                        )}
                      >
                        {t("editorUi.layoutStandard")}
                      </button>
                      <button
                        type="button"
                        onClick={() => selectLayout("three-column")}
                        className={cn(
                          "rounded-md px-2 py-1.5 text-xs transition-colors",
                          currentLayout === "three-column"
                            ? "bg-accent-primary/10 text-accent-primary"
                            : "text-tx-secondary hover:bg-app-hover",
                        )}
                      >
                        {t("editorUi.layoutThreeColumn")}
                      </button>
                      <button
                        type="button"
                        onClick={() => selectLayout("focus")}
                        className={cn(
                          "rounded-md px-2 py-1.5 text-xs transition-colors",
                          currentLayout === "focus"
                            ? "bg-accent-primary/10 text-accent-primary"
                            : "text-tx-secondary hover:bg-app-hover",
                        )}
                      >
                        {t("editorUi.layoutFocus")}
                      </button>
                    </div>
                  </div>

                  {/* 外观：笔记主题 + 色标（原头部内联控件已删除，入口移到此处） */}
                  <div className="h-px bg-app-border mx-2 my-0.5" />
                  <NoteThemeMenuSelect noteId={activeNote.id} disabled={!canWriteNote(activeNote)} />
                  <NoteColorMarkPicker
                    inline
                    value={activeNote.colorMark}
                    disabled={effectiveLocked || activeNote.isTrashed === 1 || !canWriteNote(activeNote)}
                    onChange={setNoteColorMark}
                  />

                  <div className="h-px bg-app-border mx-2 my-0.5" />
                  <button
                    onClick={() => { setShowVersionHistory(true); setShowDesktopMoreMenu(false); }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-tx-secondary hover:bg-app-hover transition-colors"
                  >
                    <History size={15} className="text-violet-500" />
                    <span>{t('editor.versionHistory')}</span>
                  </button>
                  <button
                    onClick={() => { setShowSaveVersionDialog(true); setShowDesktopMoreMenu(false); }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-tx-secondary hover:bg-app-hover transition-colors"
                  >
                    <Save size={15} className="text-violet-500" />
                    <span>{t('editor.saveVersion')}</span>
                  </button>
                  <button
                    onClick={() => { setShowCommentPanel(true); setShowDesktopMoreMenu(false); }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-tx-secondary hover:bg-app-hover transition-colors"
                  >
                    <MessageCircle size={15} className="text-blue-500" />
                    <span>{t('editor.noteComments')}</span>
                  </button>
                  {/* 大纲总开关：隐藏 = 连右缘 mini 刻度条一并消失（完全无痕）；
                      显示 = mini + 悬浮浮出，钉住由面板内图钉控制。仅富文本/Markdown。 */}
                  {outlineSupported && (
                    <button
                      onClick={() => {
                        setOutlineHidden((hidden) => !hidden);
                        setShowDesktopMoreMenu(false);
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-tx-secondary hover:bg-app-hover transition-colors"
                    >
                      <ListTree size={15} className="text-tx-tertiary" />
                      <span>{outlineHidden ? t('editor.showOutline') : t('editor.hideOutline')}</span>
                    </button>
                  )}
                  {/* 反向链接 BACKLINKS-02 */}
                  <button
                    onClick={() => {
                      setShowBacklinksPanel(true);
                      setShowDesktopMoreMenu(false);
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-tx-secondary hover:bg-app-hover transition-colors"
                  >
                    <Link2 size={15} className="text-emerald-500" />
                    <span>{t("editorUi.backlinks")}</span>
                    {!backlinksLoading && backlinksCount !== null && backlinksCount > 0 && (
                      <span className="ml-auto text-xs text-tx-tertiary">{backlinksCount}</span>
                    )}
                  </button>

                  <div className="h-px bg-app-border mx-2 my-0.5" />
                  {/* 成员与权限 */}
                  <button
                    onClick={openPermissionsForCurrentNote}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-tx-secondary hover:bg-app-hover transition-colors"
                  >
                    <ShieldCheck size={15} className="text-tx-tertiary" />
                    <span>{t("editorUi.membersAndPermissions")}</span>
                  </button>

                  <div className="h-px bg-app-border mx-2 my-0.5" />
                  {/* 导出（三级级联子菜单：悬停/点击展开格式列表） */}
                  <button
                    ref={exportTriggerRef}
                    type="button"
                    onClick={openExportSubmenu}
                    onMouseEnter={openExportSubmenu}
                    onMouseLeave={scheduleCloseExportSubmenu}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-tx-secondary hover:bg-app-hover transition-colors"
                  >
                    <Download size={15} className="text-tx-tertiary" />
                    <span>{t("editorUi.exportMenu")}</span>
                    <ChevronLeft size={14} className="ml-auto text-tx-tertiary" />
                  </button>

                  {noteIsHtml && (
                    <>
                      <div className="h-px bg-app-border mx-2 my-0.5" />
                      <button
                        onClick={async () => {
                          setShowDesktopMoreMenu(false);
                          await handleToggleHtmlPreviewMode();
                        }}
                        className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-tx-secondary hover:bg-app-hover transition-colors"
                      >
                        {htmlPreviewMode ? <Pencil size={15} className="text-amber-500" /> : <Eye size={15} className="text-blue-500" />}
                        <span>{htmlPreviewMode ? t("editor.htmlPreview.switchToEdit") : t("editor.htmlPreview.switchToPreview")}</span>
                      </button>
                    </>
                  )}

                  <div className="h-px bg-app-border mx-2 my-0.5" />
                  <button
                    onClick={() => { handleAISummary(); setShowDesktopMoreMenu(false); }}
                    disabled={aiSummaryLoading || !activeNote.contentText || effectiveLocked}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-tx-secondary hover:bg-app-hover transition-colors disabled:opacity-40"
                  >
                    {aiSummaryLoading ? <Loader2 size={15} className="animate-spin text-violet-500" /> : <Sparkles size={15} className="text-violet-500" />}
                    <span>{t('editor.aiSummary')}</span>
                  </button>
                  <button
                    onClick={() => { handleAIMermaid("mermaid_mindmap"); setShowDesktopMoreMenu(false); }}
                    disabled={aiMermaidLoading || !activeNote.contentText || effectiveLocked}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-tx-secondary hover:bg-app-hover transition-colors disabled:opacity-40"
                  >
                    {aiMermaidLoading ? <Loader2 size={15} className="animate-spin text-violet-500" /> : <Network size={15} className="text-violet-500" />}
                    <span>{t('editor.aiGenMindMap')}</span>
                  </button>
                  {/* AI 生成标题 */}
                  <button
                    onClick={() => {
                      handleAITitle();
                      setShowDesktopMoreMenu(false);
                    }}
                    disabled={aiTitleLoading || !activeNote.contentText || effectiveLocked}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-tx-secondary hover:bg-app-hover transition-colors disabled:opacity-40"
                  >
                    {aiTitleLoading ? <Loader2 size={15} className="animate-spin text-violet-500" /> : <Type size={15} className="text-violet-500" />}
                    <span>{t('editor.aiGenerateTitle')}</span>
                  </button>
                  {/* AI 推荐标签 */}
                  <button
                    onClick={() => {
                      handleAITags();
                      setShowDesktopMoreMenu(false);
                    }}
                    disabled={aiTagsLoading || !activeNote.contentText || effectiveLocked}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-tx-secondary hover:bg-app-hover transition-colors disabled:opacity-40"
                  >
                    {aiTagsLoading ? <Loader2 size={15} className="animate-spin text-violet-500" /> : <TagIcon size={15} className="text-violet-500" />}
                    <span>{t('editor.aiSuggestTags')}</span>
                  </button>

                  <div className="h-px bg-app-border mx-2 my-0.5" />
                  <button
                    onClick={() => { moveToTrash(); setShowDesktopMoreMenu(false); }}
                    disabled={effectiveLocked}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors disabled:opacity-40"
                  >
                    <Trash2 size={15} />
                    <span>{t('editor.trashTooltip')}</span>
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

        </div>
      </div>
      </EditorToolbarPortal>

      
      {/* Editor (HTML 预览 / MD / Tiptap 三模式共用) + Outline */}
      <div className="flex-1 flex overflow-hidden relative">
        <div
          ref={setEditorSurfaceEl}
          className="note-theme-surface flex-1 overflow-hidden relative"
          data-note-id={activeNote.id}
          // 只有「钉住」才让正文让位（不覆盖）；悬浮态按约定覆盖正文。
          data-outline-open={showDesktopOutlineHost && showOutline ? "true" : "false"}
        >
          {/* Phase 2: ʵʱЭ����������� / Զ�̸��� / Զ��ɾ�������� absolute ���㣬��ռ�ĵ���������ҳ�涶�� */}
          {false && pendingDraft ? (
            <div
              className="absolute top-2 left-2 right-2 z-30 px-3 py-2 rounded-md bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-100 shadow-sm flex items-center justify-between gap-2"
              role="alert"
            >
              <div className="text-sm leading-snug">
{t("editor.draftFound")}
                <span className="ml-2 opacity-70">
                  ({new Date(pendingDraft?.savedAt ?? Date.now()).toLocaleString()})
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <Button
                  size="sm"
                  variant="default"
                  className="h-7 px-2 text-xs"
                  onClick={handleRestoreDraft}
                >
{t("editor.draftRestore")}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 px-2 text-xs"
                  onClick={handleDiscardDraft}
                >
{t("editor.draftDiscard")}
                </Button>
              </div>
            </div>
          ) : null}
          {/* ErrorBoundary �������ֱ༭�����бʼ�Ϊ key���������Զ����ã�
              �ײ㻹�ܴ� console �� [EditorErrorBoundary] ��־�� window.__lastDirtyDoc */}
          <EditorErrorBoundary resetKey={activeNote.id}>
          {/* 文件夹同步的 PDF / DOCX 笔记默认直接显示原文件，并隐藏内部同步元数据。 */}
          {isFolderSyncAttachmentNote(activeNote.content) ? (
            <FolderSyncAttachmentPreviewPane
              key={`folder-sync-attachment-${activeNote.id}-${activeNote.version}`}
              noteId={activeNote.id}
              revision={activeNote.version}
              content={activeNote.content}
              onOpenAttachmentDirectory={() => setShowAttachmentsPanel(true)}
            />
          ) : activeNote.contentFormat === "board" ? (
            <BoardEditor
              key={`board-${activeNote.id}-r${contentRevision}`}
              ref={editorHandleRef}
              note={activeNote}
              onUpdate={handleUpdate}
              editable={canEditActiveNote && !effectiveLocked && !modeSwitching}
            />
          ) : activeNote.contentFormat === "mindmap" ? (
            // 导图文档：MindMapCenter 嵌入模式自管保存（/api/mindmaps 门面，乐观锁）。
            <MindMapDocEditor
              key={`mindmap-${activeNote.id}-r${contentRevision}`}
              ref={editorHandleRef}
              note={activeNote}
              onUpdate={handleUpdate}
              editable={canEditActiveNote && !effectiveLocked && !modeSwitching}
            />
          ) : activeNote.contentFormat === "pdf" ? (
            // PDF 文档：原件预览（pdfjs）+ 页码锚定批注层，正文走通用笔记保存。
            <PdfDocEditor
              key={`pdf-${activeNote.id}-r${contentRevision}`}
              ref={editorHandleRef}
              note={activeNote}
              onUpdate={handleUpdate}
              editable={canEditActiveNote && !effectiveLocked && !modeSwitching}
            />
          ) : activeNote.contentFormat === "docx" ? (
            // Word 原件预览：DocxAttachmentPreview（IR 渲染），只读不编辑，可下载原件。
            <WordDocEditor
              key={`docx-${activeNote.id}-r${contentRevision}`}
              ref={editorHandleRef}
              note={activeNote}
              onUpdate={handleUpdate}
              editable={canEditActiveNote && !effectiveLocked && !modeSwitching}
            />
          ) : activeNote.contentFormat === "plain" ? (
            <PlainTextEditor
              key={`plain-${activeNote.id}-r${contentRevision}`}
              ref={editorHandleRef}
              note={activeNote}
              onUpdate={handleUpdate}
              editable={canEditActiveNote && !effectiveLocked && !modeSwitching}
            />
          ) : shouldRenderHtmlPreview ? (
            <HtmlPreviewPane
              key={`html-${activeNote.id}-r${contentRevision}`}
              ref={editorHandleRef}
              note={activeNote}
              onUpdate={handleUpdate}
              onLocalUpdate={handleLocalMirrorUpdate}
              onTagsChange={handleTagsChange}
              onHeadingsChange={setHeadings}
              onEditorReady={handleEditorReady}
              editable={false}
            />
          ) : (
            <PhaseAPerfProfiler>
              <TiptapEditor
                key={`tiptap-${activeNote.id}-r${contentRevision}`}
                ref={editorHandleRef}
                note={activeNote}
                onUpdate={handleEditorUpdate}
                onTagsChange={handleEditorTagsChange}
                onHeadingsChange={setHeadings}
                onEditorReady={handleEditorReady}
                onOpenNote={handleEditorOpenNote}
                editable={canEditActiveNote && !effectiveLocked && !modeSwitching}
                searchQuery={state.searchQuery}
              />
            </PhaseAPerfProfiler>
          )}
          </EditorErrorBoundary>
          {/*
            UX1/UX2���༭���л��� overlay��
            - ���ڵ�ǰ�༭���Ϸ����赲���� / �Ӿ���ʾ"�л���"��
            - AnimatePresence �ý�������ƽ��������"��"һ�£�
            - pointer-events-auto �����ص��Ҳ��ֹ Tiptap/CM6 ��ѡ�����ƻ���
          */}
          <AnimatePresence>
            {modeSwitching && (
              <motion.div
                key="editor-mode-switching-overlay"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.15 }}
                className="absolute inset-0 z-20 flex items-center justify-center bg-app-bg/60 backdrop-blur-sm pointer-events-auto"
              >
                <div className="flex items-center gap-2 px-4 py-2 rounded-lg bg-app-elevated border border-app-border shadow-sm text-sm text-tx-secondary">
                  <Loader2 size={14} className="animate-spin text-accent-primary" />
                  <span>{t("editor.modeSwitch.switchingLabel")}</span>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      {/* �������� */}
      {showShareModal && (
        <ShareModal
          noteId={activeNote.id}
          noteTitle={activeNote.title}
          onClose={() => setShowShareModal(false)}
        />
      )}

      {/* �汾��ʷ */}
      {showVersionHistory && (
        <VersionHistoryPanel
          noteId={activeNote.id}
          noteTitle={activeNote.title}
          onRestore={(updated) => {
            try { editorHandleRef.current?.discardPending?.(); } catch { /* ignore */ }
            try { clearDraft(updated.id); } catch { /* ignore */ }
            skipNextSwitchFlushForNoteIdRef.current = updated.id;
            // 编辑器只在 mount 时读 note.content，恢复版本后必须重挂载才能显示新内容
            setContentRevision((v) => v + 1);
            actions.setActiveNote(updated);
            actions.updateNoteInList({
              id: updated.id,
              title: updated.title,
              contentText: updated.contentText,
              updatedAt: updated.updatedAt,
              version: updated.version,
              isPinned: updated.isPinned,
              isTrashed: updated.isTrashed,
              notebookId: updated.notebookId,
              workspaceId: updated.workspaceId,
            });
            actions.updateNoteTab({
              id: updated.id,
              title: updated.title,
              notebookId: updated.notebookId,
              workspaceId: updated.workspaceId,
              contentFormat: updated.contentFormat,
              isLocked: updated.isLocked,
              isTrashed: updated.isTrashed,
              updatedAt: updated.updatedAt,
            });
            actions.setSyncStatus("saved");
            actions.setLastSynced(new Date().toISOString());
          }}
          ensureSaved={async () => { try { await editorHandleRef.current?.flushSave(); } catch { /* ignore */ } }}
          onClose={() => setShowVersionHistory(false)}
        />
      )}

        {/* 保存版本弹窗（编辑器「保存版本…」菜单入口；与版本历史面板共用组件） */}
        {activeNote && (
          <SaveVersionDialog
            open={showSaveVersionDialog}
            noteId={activeNote.id}
            ensureSaved={async () => { try { await editorHandleRef.current?.flushSave(); } catch { /* ignore */ } }}
            onClose={() => setShowSaveVersionDialog(false)}
          />
        )}

      {/* 导出级联子菜单（三级菜单）：通过 portal 渲染到 body，避免被主菜单 overflow 裁切 */}
      {exportSubmenuOpen && exportSubmenuPos && createPortal(
        <div
          ref={exportSubmenuRef}
          role="menu"
          className="fixed z-[60] w-64 rounded-lg border border-app-border bg-app-elevated py-1 shadow-xl"
          style={{ top: exportSubmenuPos.top, left: exportSubmenuPos.left }}
          onMouseEnter={cancelCloseExportSubmenu}
          onMouseLeave={scheduleCloseExportSubmenu}
        >
          <button
            role="menuitem"
            onClick={() => { handleExportMarkdown(false); closeAllMenus(); }}
            className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-tx-secondary hover:bg-app-hover transition-colors"
          >
            <Download size={15} className="text-tx-tertiary" />
            <span>{t("noteList.exportAsMarkdown")}</span>
          </button>
          <button
            role="menuitem"
            onClick={() => { handleExportMarkdown(true); closeAllMenus(); }}
            className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-tx-secondary hover:bg-app-hover transition-colors"
          >
            <Download size={15} className="text-tx-tertiary" />
            <span>{t("noteList.exportAsMarkdownZip")}</span>
          </button>
          <button
            role="menuitem"
            onClick={() => { handleExportPDF(); closeAllMenus(); }}
            className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-tx-secondary hover:bg-app-hover transition-colors"
          >
            <FileText size={15} className="text-tx-tertiary" />
            <span>{t("noteList.exportAsPDF")}</span>
          </button>
          <button
            role="menuitem"
            onClick={() => { handlePrintNote(); closeAllMenus(); }}
            className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-tx-secondary hover:bg-app-hover transition-colors"
          >
            <Printer size={15} className="text-tx-tertiary" />
            <span>{t("note.print")}</span>
          </button>
          <button
            role="menuitem"
            onClick={() => { handleExportNoteImage("png"); closeAllMenus(); }}
            className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-tx-secondary hover:bg-app-hover transition-colors"
          >
            <Image size={15} className="text-tx-tertiary" />
            <span>{t("note.exportAsPng")}</span>
          </button>
          <button
            role="menuitem"
            onClick={() => { handleExportNoteImage("jpg"); closeAllMenus(); }}
            className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-tx-secondary hover:bg-app-hover transition-colors"
          >
            <Image size={15} className="text-tx-tertiary" />
            <span>{t("note.exportAsJpg")}</span>
          </button>
          <button
            role="menuitem"
            onClick={() => { handleExportWord(); closeAllMenus(); }}
            className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-tx-secondary hover:bg-app-hover transition-colors"
          >
            <FileType2 size={15} className="text-tx-tertiary" />
            <span>{t("noteList.exportAsWord")}</span>
          </button>
        </div>,
        document.body,
      )}

      {/* 成员与权限对话框 */}
      {permissionsNode && (
        <KnowledgeTreePermissionsDialog
          node={permissionsNode}
          onClose={() => setPermissionsNode(null)}
          onChanged={() => { actions.refreshNotes(); }}
        />
      )}

      {/* ������� */}
      {showCommentPanel && (
        <CommentPanel
          noteId={activeNote.id}
          noteTitle={activeNote.title}
          onClose={() => setShowCommentPanel(false)}
        />
      )}

      {/* 反向链接 BACKLINKS-02 */}
      {showBacklinksPanel && (
        <BacklinksPanel
          noteId={activeNote.id}
          noteTitle={activeNote.title}
          onClose={() => setShowBacklinksPanel(false)}
        />
      )}

      {/* ����Ŀ¼��� */}
      {showAttachmentsPanel && (
        <NoteAttachmentsPanel
          noteId={activeNote.id}
          noteTitle={activeNote.title}
          onClose={() => setShowAttachmentsPanel(false)}
        />
      )}

      {/* Delete ��ɾ��ȷ�ϵ��� */}
      <AnimatePresence>
        {showDeleteConfirm && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm"
            onClick={() => setShowDeleteConfirm(false)}
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-app-surface border border-app-border rounded-xl shadow-2xl p-6 max-w-sm mx-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center gap-3 mb-3">
                <div className="w-10 h-10 rounded-full bg-red-500/10 flex items-center justify-center">
                  <Trash2 size={18} className="text-red-500" />
                </div>
                <h3 className="text-base font-semibold text-tx-primary">{t('sidebar.deleteNoteTitle')}</h3>
              </div>
              <p className="text-sm text-tx-secondary mb-5">{t('sidebar.deleteNoteConfirm')}</p>
              <div className="flex justify-end gap-2">
                <button
                  onClick={() => setShowDeleteConfirm(false)}
                  className="px-4 py-2 text-sm rounded-lg bg-app-hover text-tx-secondary hover:bg-app-active transition-colors"
                >
                  {t('common.cancel')}
                </button>
                <button
                  onClick={() => {
                    setShowDeleteConfirm(false);
                    moveToTrash();
                  }}
                  className="px-4 py-2 text-sm rounded-lg bg-red-500 text-white hover:bg-red-600 transition-colors"
                >
                  {t('sidebar.confirmDeleteNote')}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>


      {/* AI �ܽᵯ�� */}
      <AnimatePresence>
        {showSummaryDialog && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4"
            onClick={() => { if (!aiSummaryLoading) setShowSummaryDialog(false); }}
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="bg-app-surface border border-app-border rounded-xl shadow-2xl w-full max-w-lg max-h-[80vh] flex flex-col"
            >
              {/* ������ */}
              <div className="flex items-center justify-between px-5 py-3.5 border-b border-app-border">
                <div className="flex items-center gap-2">
                  <Sparkles size={16} className="text-violet-500" />
<h3 className="text-sm font-semibold text-tx-primary">{t("editor.aiSummaryTitle")}</h3>
                </div>
                <button
                  onClick={() => { if (!aiSummaryLoading) setShowSummaryDialog(false); }}
                  className="p-1 rounded hover:bg-app-hover text-tx-secondary transition-colors"
                >
                  <X size={16} />
                </button>
              </div>
              {/* ������ */}
              <div className="flex-1 overflow-y-auto px-5 py-4">
                {aiSummaryLoading ? (
                  <div className="flex flex-col items-center justify-center py-10 gap-3">
                    <Loader2 size={24} className="animate-spin text-violet-500" />
                    <span className="text-sm text-tx-secondary">{t("editor.aiSummaryGenerating")}</span>
                  </div>
                ) : (
                  <div className="text-sm text-tx-primary whitespace-pre-wrap leading-relaxed">
                    {aiSummaryResult}
                  </div>
                )}
              </div>
              {/* ������ */}
              {!aiSummaryLoading && aiSummaryResult && (
                <div className="flex items-center justify-between gap-2 px-5 py-3 border-t border-app-border">
                  <div className="flex items-center gap-2">
                    <Button variant="outline" size="sm" onClick={handleSummaryCopy}>
                      {t("editor.aiSummaryCopy")}
                    </Button>
                    <Button variant="outline" size="sm" onClick={handleSummaryAppend}>
                      {t("editor.aiSummaryAppend")}
                    </Button>
                    <Button variant="outline" size="sm" onClick={handleAISummary}>
                      {t("editor.aiSummaryRegenerate")}
                    </Button>
                  </div>
                  <Button variant="ghost" size="sm" onClick={() => setShowSummaryDialog(false)}>
                    {t("editor.aiSummaryClose")}
                  </Button>
                </div>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* AI Mermaid Ԥ������ */}
      <AnimatePresence>
        {showMermaidDialog && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4"
            onClick={() => { if (!aiMermaidLoading) setShowMermaidDialog(false); }}
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="bg-app-surface border border-app-border rounded-xl shadow-2xl w-full max-w-2xl max-h-[85vh] flex flex-col"
            >
              <div className="flex items-center justify-between px-5 py-3.5 border-b border-app-border">
                <div className="flex items-center gap-2">
                  <Network size={16} className="text-violet-500" />
                  <h3 className="text-sm font-semibold text-tx-primary">{aiMermaidType === "mermaid_mindmap" ? t("editorUi.aiMindMapTitle") : t("editorUi.aiFlowchartTitle")}</h3>
                </div>
                <button onClick={() => { if (!aiMermaidLoading) setShowMermaidDialog(false); }} className="p-1 rounded hover:bg-app-hover text-tx-secondary transition-colors">
                  <X size={16} />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto px-5 py-4">
                {aiMermaidLoading ? (
                  <div className="flex flex-col items-center justify-center py-10 gap-3">
                    <Loader2 size={24} className="animate-spin text-violet-500" />
                    <span className="text-sm text-tx-secondary">{t("editorUi.generating")}</span>
                  </div>
                ) : aiMermaidResult ? (
                  <div className="rounded-lg border border-app-border overflow-hidden">
                    <MermaidView source={aiMermaidResult} debounceMs={0} />
                  </div>
                ) : null}
              </div>
              {!aiMermaidLoading && aiMermaidResult && (
                <div className="flex items-center justify-between gap-2 px-5 py-3 border-t border-app-border">
                  <div className="flex items-center gap-2">
                    <Button variant="outline" size="sm" onClick={() => { navigator.clipboard.writeText(aiMermaidResult); toast.success(t("editorUi.copied")); }}>
                      {t("editorUi.copySource")}
                    </Button>
                    <Button variant="outline" size="sm" onClick={handleMermaidInsert}>
                      {t("editorUi.insertIntoNote")}
                    </Button>
                    {aiMermaidType === "mermaid_mindmap" && (
                      <Button variant="outline" size="sm" onClick={handleMermaidSaveAsMindMap} disabled={mermaidSavingMindMap}>
                        {mermaidSavingMindMap ? t("editorUi.savingShort") : t("editorUi.saveAsMindMap")}
                      </Button>
                    )}
                    <Button variant="outline" size="sm" onClick={() => handleAIMermaid(aiMermaidType)}>
                      {t("editorUi.regenerate")}
                    </Button>
                  </div>
                  <Button variant="ghost" size="sm" onClick={() => setShowMermaidDialog(false)}>{t("editorUi.close")}</Button>
                </div>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
      {/* HTML Ԥ�� �� �༭ģʽ�л�ȷ�ϵ��� */}
      {/* 思维导图插入复用泛化的文档嵌入选择对话框 */}
      {/* 文档嵌入选择对话框：匿名创建的回退路径（笔记无笔记本归属）与「引用已有文档」入口 */}
      <KnowledgeDocEmbedDialog
        open={embedPickerKind !== null && !!activeNote && !effectiveLocked && !isTrashed && !noteIsFullHtmlDoc && canEditActiveNote}
        kind={embedPickerKind ?? "sheet"}
        onClose={() => setEmbedPickerKind(null)}
        onCreate={(embedPickerKind === "board" || embedPickerKind === "mindmap") && activeNote?.notebookId ? async () => {
          if (!activeNote || activeNoteRef.current?.id !== activeNote.id || effectiveLocked || isTrashed || noteIsFullHtmlDoc || !canEditActiveNote) return null;
          const kind = embedPickerKind;
          try {
            // 画板/导图插块即匿名：新建 isUnlisted=1 文档，仅以嵌入块形式存在。
            const created = await api.createNote({
              title: kind === "board" ? t("editorUi.kindBoard") : t("editorUi.kindMindMap"),
              contentFormat: kind === "board" ? "board" : "mindmap",
              notebookId: activeNote.notebookId,
              isUnlisted: 1,
            });
            return { id: created.id, title: created.title || (kind === "board" ? t("editorUi.kindBoard") : t("editorUi.kindMindMap")) };
          } catch (error) {
            toast.error(error instanceof Error ? error.message : t("editorUi.createDocFailed"));
            return null;
          }
        } : undefined}
        onInsert={(docId, docTitle) => {
          if (!activeNote || activeNoteRef.current?.id !== activeNote.id || effectiveLocked || isTrashed || noteIsFullHtmlDoc || !canEditActiveNote) return false;
          const kind = embedPickerKind;
          const markdown = `\n\n![[${kind}:${docId}]]\n\n`;
          const editorHandle = editorHandleRef.current;
          const insertedAtCursor = editorHandle?.insertMarkdownAtCursor?.(markdown) === true;
          const inserted = insertedAtCursor || editorHandle?.appendMarkdown?.(markdown) === true;
          if (inserted) {
            editorHandle?.flushSave?.();
            toast.success(kind === "board" ? t("editorUi.boardInserted") : t("editorUi.sheetEmbedded"));
          }
          return inserted;
        }}
      />
      <AnimatePresence>
        {showHtmlEditWarning && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm"
            onClick={() => setShowHtmlEditWarning(false)}
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-app-surface border border-app-border rounded-xl shadow-2xl p-6 max-w-sm mx-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center gap-3 mb-3">
                <div className="w-10 h-10 rounded-full bg-amber-500/10 flex items-center justify-center">
                  <Pencil size={18} className="text-amber-500" />
                </div>
                <h3 className="text-base font-semibold text-tx-primary">
                  {t("editor.htmlPreview.editWarningTitle")}
                </h3>
              </div>
              <p className="text-sm text-tx-secondary mb-5">
                {t("editor.htmlPreview.editWarningMessage")}
              </p>
              <div className="flex justify-end gap-2">
                <button
                  onClick={() => setShowHtmlEditWarning(false)}
                  className="px-4 py-2 text-sm rounded-lg bg-app-hover text-tx-secondary hover:bg-app-active transition-colors"
                >
                  {t("editor.htmlPreview.editWarningCancel")}
                </button>
                <button
                  onClick={() => {
                    setShowHtmlEditWarning(false);
                    setHtmlPreviewMode(false);
                  }}
                  className="px-4 py-2 text-sm rounded-lg bg-amber-500 text-white hover:bg-amber-600 transition-colors"
                >
                  {t("editor.htmlPreview.editWarningConfirm")}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 大纲（Yuque 式）：portal 进笔记纸面——mini 刻度条常驻右缘，悬停浮出，钉住时纸张让出右侧留白。 */}
      {showDesktopOutlineHost && editorSurfaceEl && createPortal(
        <OutlinePanel
          headings={headings}
          pinned={showOutline}
          onPinChange={setShowOutline}
          onHide={() => setOutlineHidden(true)}
          onSelect={(pos) => scrollToRef.current?.(pos)}
        />,
        editorSurfaceEl,
      )}
      </div>
    </motion.div>
  );
}

/* ===== 大纲（Yuque 式三态）===== */

/* 图钉：LiaThumbtackSolid（用户指定）；钉住=品牌色（激活语义，一眼可辨）、悬浮=浅灰 */
function UprightPinGlyph({ pinned }: { pinned: boolean }) {
  return (
    <LiaThumbtackSolid
      size={16}
      className={cn("shrink-0 transition-colors", pinned ? "text-accent-primary" : "text-tx-tertiary/80")}
      aria-hidden="true"
    />
  );
}

/* 折叠全部：RiMenuFold2Line（用户指定），大小与图钉统一；颜色跟随钉住态同深浅 */
function CollapseAllGlyph({ pinned }: { pinned: boolean }) {
  return (
    <RiMenuFold2Line
      size={16}
      className={cn("shrink-0", pinned ? "text-tx-secondary" : "text-tx-tertiary/80")}
      aria-hidden="true"
    />
  );
}

/* ===== 大纲三态说明 =====
 * 悬浮态：悬停期间常驻，离开即收回 mini。
 * 钉住态：面板常驻（showOutline 用户偏好 = 「进入笔记默认钉住」）。
 * 面板头：大纲 + 图钉（固定/悬浮切换）+ 全部折叠/展开。
 * 条目：▼ 折叠箭头（有子级的标题才显示），当前标题左侧竖线 + 品牌色。 */

/* 条目折叠箭头：GoTriangleDown/Right（用户指定，展开朝下 / 收起朝右） */
function RowCaretGlyph({ open }: { open: boolean }) {
  return open
    ? <GoTriangleDown size={14} aria-hidden="true" />
    : <GoTriangleRight size={14} aria-hidden="true" />;
}

interface OutlineNode {
  h: NoteEditorHeading;
  children: OutlineNode[];
}

function buildOutlineTree(headings: NoteEditorHeading[]): OutlineNode[] {
  const roots: OutlineNode[] = [];
  const stack: OutlineNode[] = [];
  for (const h of headings) {
    const node: OutlineNode = { h, children: [] };
    while (stack.length > 0 && stack[stack.length - 1].h.level >= h.level) stack.pop();
    if (stack.length > 0) stack[stack.length - 1].children.push(node);
    else roots.push(node);
    stack.push(node);
  }
  return roots;
}

function OutlinePanel({
  headings,
  pinned,
  onPinChange,
  onHide,
  onSelect,
}: {
  headings: NoteEditorHeading[];
  pinned: boolean;
  onPinChange: (pinned: boolean) => void;
  onHide: () => void;
  onSelect: (pos: number) => void;
}) {
  const { t } = useTranslation();
  const [hoverOpen, setHoverOpen] = useState(false);
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(() => new Set());
  const [activeId, setActiveId] = useState<string | null>(null);
  const [spineHeight, setSpineHeight] = useState(0);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const expanded = pinned || hoverOpen;

  // 面板顶部 = 编辑器工具栏底边：工具栏是滚动区内的 sticky 整宽条，
  // 大纲必须从它下方开始（绝不允许占据工具栏那一行）。
  // 工具栏可能折成两三行、也可能由不同组件各自渲染，因此扫描表面内所有
  // sticky 顶部元素取最大底边，而不是只认某个 data 属性。
  const [panelTop, setPanelTop] = useState(0);
  useLayoutEffect(() => {
    const panel = surfaceRef.current;
    const surface = panel?.parentElement;
    if (!surface) return;
    const measure = () => {
      const surfaceRect = surface.getBoundingClientRect();
      let bottom = surfaceRect.top;
      surface
        .querySelectorAll<HTMLElement>(".sticky, [class*=\"sticky\"], [data-mobile-editor-toolbar], [data-markdown-mobile-toolbar]")
        .forEach((el) => {
          const position = getComputedStyle(el).position;
          if (position !== "sticky" && position !== "fixed") return;
          const rect = el.getBoundingClientRect();
          if (rect.top > surfaceRect.top + 8) return;
          bottom = Math.max(bottom, rect.bottom);
        });
      setPanelTop(Math.max(0, Math.round(bottom - surfaceRect.top)));
    };
    measure();
    const observed = Array.from(
      surface.querySelectorAll<HTMLElement>(".sticky, [class*=\"sticky\"], [data-mobile-editor-toolbar], [data-markdown-mobile-toolbar]"),
    );
    const observer = new ResizeObserver(measure);
    observed.forEach((el) => observer.observe(el));
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [expanded]);

  const tree = useMemo(() => buildOutlineTree(headings), [headings]);

  // 树脊线：第一条目顶（内容层 pt-1 = 4px）→ 最后一条目底；画在滚动内容层随列表滚动
  const SPINE_TOP_IN_CONTENT = 4;
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const measure = () => {
      const panel = surfaceRef.current;
      const content = list.querySelector<HTMLElement>("[data-outline-content]");
      const rows = list.querySelectorAll<HTMLElement>("[data-outline-row]");
      if (!panel || !content || rows.length === 0) {
        setSpineHeight(0);
        return;
      }
      const last = rows[rows.length - 1];
      // 脊线：第一条目顶 → 最后一条目底（绿线）
      setSpineHeight(Math.max(0, last.offsetTop + last.offsetHeight - SPINE_TOP_IN_CONTENT));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(list);
    return () => observer.disconnect();
  }, [tree, collapsedIds, expanded, headings]);
  const parentIds = useMemo(() => {
    const ids: string[] = [];
    const walk = (nodes: OutlineNode[]) => {
      for (const n of nodes) {
        if (n.children.length > 0) ids.push(n.h.id);
        walk(n.children);
      }
    };
    walk(tree);
    return ids;
  }, [tree]);
  const allCollapsed = parentIds.length > 0 && parentIds.every((id) => collapsedIds.has(id));

  const cancelHide = useCallback(() => {
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);
  const scheduleHide = useCallback(() => {
    cancelHide();
    hideTimerRef.current = setTimeout(() => setHoverOpen(false), 160);
  }, [cancelHide]);

  // 当前标题跟随：在编辑器表面容器上捕获滚动（滚动事件不冒泡，捕获阶段可从祖先接住），
  // 取视口顶部以上最近的标题为当前项。DOM h1-h6 顺序 == headings 文档顺序，
  // 数量对不上（特殊视图/异步渲染）时不高亮，仅影响跟随不影响跳转。
  const surfaceRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const host = surfaceRef.current;
    const surface = host?.parentElement;
    if (!surface) return;
    let raf = 0;
    const sync = () => {
      raf = 0;
      if (headings.length === 0) { setActiveId(null); return; }
      const els = surface.querySelectorAll<HTMLElement>("h1,h2,h3,h4,h5,h6");
      if (els.length !== headings.length) { setActiveId(null); return; }
      let current: string | null = null;
      els.forEach((el, i) => {
        if (el.getBoundingClientRect().top <= 130) current = headings[i].id;
      });
      setActiveId(current ?? headings[0].id);
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(sync);
    };
    surface.addEventListener("scroll", onScroll, true);
    sync();
    return () => {
      surface.removeEventListener("scroll", onScroll, true);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [headings]);

  const toggleCollapse = useCallback((id: string) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const toggleAllCollapse = useCallback(() => {
    setCollapsedIds(allCollapsed ? new Set() : new Set(parentIds));
  }, [allCollapsed, parentIds]);

  // 眼睛 = 彻底隐藏：连右缘 mini 刻度条一并消失（由父级 outlineHidden 承接），仅 ⋯ 菜单可唤回。
  const hideOutline = useCallback(() => {
    cancelHide();
    setHoverOpen(false);
    onHide();
  }, [cancelHide, onHide]);

  const renderNodes = (nodes: OutlineNode[], depth: number): React.ReactNode =>
    nodes.map((node) => {
      const { h } = node;
      const hasKids = node.children.length > 0;
      const isOpen = !collapsedIds.has(h.id);
      const isActive = activeId === h.id;
      return (
        <React.Fragment key={h.id}>
          <div
            data-outline-row
            {...(hasKids ? { "data-outline-toggle": "" } : {})}
            className={cn(
              "group/o relative flex items-center rounded-md py-[6px] pr-1 transition-colors",
              !isActive && "hover:bg-app-hover/60",
            )}
          >
            {/* ▼ 贴着条目文字左侧、随层级缩进；与文字同为 flex 子项，严格同行居中 */}
            {hasKids ? (
              <button
                type="button"
                onClick={() => toggleCollapse(h.id)}
                className="flex-none w-3.5 h-[18px] flex items-center justify-center rounded text-tx-tertiary hover:text-tx-secondary transition-colors"
                style={{ marginLeft: `${depth * 16 + 6}px` }}
                title={isOpen ? t('editor.outlineCollapse') : t('editor.outlineExpand')}
              >
                {isOpen
                  ? <RowCaretGlyph open />
                  : <RowCaretGlyph open={false} />}
              </button>
            ) : (
              <span
                className="flex-none w-3.5"
                style={{ marginLeft: `${depth * 16 + 6}px` }}
              />
            )}
            {isActive && (
              <span
                className="flex-none h-3.5 w-[3px] rounded-full bg-accent-primary"
                style={{ marginLeft: "6px" }}
              />
            )}
            <button
              type="button"
              onClick={() => onSelect(h.pos)}
              title={h.text}
              className={cn(
                "flex-1 min-w-0 text-left text-[13.5px] leading-[19px] truncate transition-colors",
                isActive
                  ? "text-tx-primary font-medium"
                  : "text-tx-secondary group-hover/o:text-tx-primary group-hover/o:font-medium",
              )}
            >
              {h.text || t('editor.untitled')}
            </button>
          </div>
          {hasKids && isOpen && renderNodes(node.children, depth + 1)}
        </React.Fragment>
      );
    });

  const showMini = !expanded && headings.length > 0;

  return (
    <>
      {/* mini 态：右缘结构刻度条（无卡片感，只有一列短横线） */}
      {showMini && (
        <div
          className="absolute right-1.5 top-1/2 -translate-y-1/2 z-30 hidden md:flex flex-col items-end cursor-pointer py-5 px-2"
          onMouseEnter={() => { cancelHide(); setHoverOpen(true); }}
          title={t('editor.outline')}
        >
          <div className="flex flex-col items-end gap-[10px]">
            {headings.map((h) => (
              <span
                key={h.id}
                onClick={(e) => { e.stopPropagation(); onSelect(h.pos); }}
                className={cn(
                  "block h-[3px] rounded-full transition-all",
                  // 右缘对齐：所有刻度的右端在同一条竖线上，层级越深越短（向左收）
                  h.level === 1 ? "w-5" : h.level === 2 ? "w-3" : "w-2",
                  activeId === h.id
                    ? "bg-accent-primary"
                    : "bg-tx-tertiary hover:bg-accent-primary",
                )}
              />
            ))}
          </div>
        </div>
      )}

      {/* 浮出 / 钉住态：轻浮层（半透明 + blur + 软阴影），不占布局宽度 */}
      {/* 浮出 / 钉住态：工具栏下方的右侧窄列（240px）。
          · 钉住：正文列已让位（data-outline-open），列里只有文字，无底色；
          · 悬浮：盖在正文之上，需要不透明纸色才能读，左侧一条极淡竖线分隔。 */}
      {expanded && (
        <div
          ref={surfaceRef}
          className="group/outline absolute right-0 z-30 hidden md:flex w-[280px] flex-col pt-4 pb-3 pl-4 pr-3"
          style={{
            top: panelTop,
            bottom: 0,
            // 语雀式通高纸色竖条：右侧整条都是纸面，任何内容都不会漏进这条留白。
            background: "var(--note-theme-surface, var(--color-bg))",
          }}
          onMouseEnter={cancelHide}
          onMouseLeave={() => { if (!pinned) scheduleHide(); }}
        >
          {/* 头部：标题与操作居中成组（对齐 Yuque） */}
          <div className="group/head flex items-center justify-start gap-1.5 pt-1 pb-3 pl-6">
            <span className="text-[13.5px] font-semibold text-tx-primary select-none">{t('editor.outline')}</span>
            <button
              type="button"
              onClick={() => {
                // 取消钉住时鼠标多半还在面板上：转入悬浮态自然过渡，移开才收回 mini
                if (pinned) setHoverOpen(true);
                onPinChange(!pinned);
              }}
              title={pinned ? t('editor.outlineUnpin') : t('editor.outlinePin')}
              className="p-1 rounded-md text-tx-tertiary/80 hover:bg-app-hover hover:text-tx-secondary transition-colors"
            >
              <UprightPinGlyph pinned={pinned} />
            </button>
            <button
              type="button"
              onClick={toggleAllCollapse}
              disabled={parentIds.length === 0}
              title={allCollapsed ? t('editor.outlineExpandAll') : t('editor.outlineCollapseAll')}
              aria-label={allCollapsed ? t('editor.outlineExpandAll') : t('editor.outlineCollapseAll')}
              className="p-1 rounded-md text-tx-tertiary/80 hover:bg-app-hover hover:text-tx-secondary disabled:opacity-40 disabled:pointer-events-none transition-colors"
            >
              <CollapseAllGlyph pinned={pinned} />
            </button>
          </div>
          <div ref={listRef} className="flex flex-col flex-1 min-h-0">
          <ScrollArea className="flex-1 min-h-0">
            <div data-outline-content className="relative pr-1 pb-2 pt-1">
            {/* 树脊线：第一条目顶 → 最后一条目底（绿线范围），随列表滚动 */}
            <div
              className="absolute left-[2px] top-1 w-[2px] bg-app-border"
              style={{ height: spineHeight }}
            />
              {headings.length === 0 ? (
                <div className="px-3 py-6 text-center">
                  <p className="text-[11px] text-tx-tertiary">{t('editor.noHeadings')}</p>
                  <p className="text-[10px] text-tx-tertiary mt-1">{t('editor.noHeadingsHint')}</p>
                </div>
              ) : (
                renderNodes(tree, 0)
              )}
            </div>
          </ScrollArea>
          </div>
        </div>
      )}
    </>
  );
}

/* ===== �ʼǱ����������� SidebarMobile.tsx �� buildTree ��ȫһ�£� ===== */
function buildTree(notebooks: Notebook[]): Notebook[] {
  const map = new Map<string, Notebook>();
  const roots: Notebook[] = [];
  notebooks.forEach((nb) => map.set(nb.id, { ...nb, children: [] }));
  notebooks.forEach((nb) => {
    const node = map.get(nb.id)!;
    if (nb.parentId && map.has(nb.parentId)) {
      map.get(nb.parentId)!.children!.push(node);
    } else {
      roots.push(node);
    }
  });
  // �� sortOrder �ȶ�����ȷ����ק�����˳��������ӳ�� UI
  const byOrder = (a: Notebook, b: Notebook) =>
    (a.sortOrder ?? 0) - (b.sortOrder ?? 0);
  const sortRecursive = (list: Notebook[]) => {
    list.sort(byOrder);
    list.forEach((n) => {
      if (n.children && n.children.length > 0) sortRecursive(n.children);
    });
  };
  sortRecursive(roots);
  return roots;
}

/* �Ӹ���ָ�� id ������·���������������������мչʾ */
function findPathById(notebooks: Notebook[], id: string | null | undefined): Notebook[] {
  if (!id) return [];
  const byId = new Map(notebooks.map((n) => [n.id, n]));
  const path: Notebook[] = [];
  let cursor: string | null | undefined = id;
  const visited = new Set<string>();
  while (cursor) {
    if (visited.has(cursor)) break;
    visited.add(cursor);
    const nb = byId.get(cursor);
    if (!nb) break;
    path.unshift(nb);
    cursor = nb.parentId ?? null;
  }
  return path;
}

/* 编辑区“移动到”面包屑与目标树的节点图标：与侧边栏知识树同风格——
   根层笔记本用 BookOpen（紫），子级文件夹用 Folder（琥珀），不再渲染 emoji。 */
function NotebookLineIcon({ depth, size = 14 }: { depth: number; size?: number }) {
  return depth <= 0
    ? <BookOpen size={size} className="shrink-0 text-violet-500" />
    : <Folder size={size} className="shrink-0 text-amber-500" />;
}

/* ===== �༭������"�ƶ��ʼǱ�"������Ŀ��������Ŀ¼�ṹ����һ�£� ===== */
function MoveTreeItem({
  notebook, depth, currentId, onSelect,
}: {
  notebook: Notebook;
  depth: number;
  currentId: string;
  onSelect: (id: string) => void;
}) {
  const hasChildren = !!notebook.children && notebook.children.length > 0;
  // Ĭ��չ�����������������а�����ǰ�ʼǣ���չ���������۵�
  const containsCurrent = useMemo(() => {
    const stack: Notebook[] = [notebook];
    while (stack.length) {
      const n = stack.pop()!;
      if (n.id === currentId) return true;
      if (n.children) stack.push(...n.children);
    }
    return false;
  }, [notebook, currentId]);
  const [expanded, setExpanded] = useState(containsCurrent || depth === 0);
  const isCurrent = notebook.id === currentId;
  const { t } = useTranslation();

  return (
    <div>
      <button
        disabled={isCurrent}
        onClick={() => !isCurrent && onSelect(notebook.id)}
        className={cn(
          "w-full flex items-center gap-1.5 px-2 py-1.5 rounded-md text-sm transition-colors",
          isCurrent
            ? "opacity-40 cursor-not-allowed text-tx-tertiary"
            : "text-tx-secondary hover:bg-app-hover hover:text-tx-primary"
        )}
        style={{ paddingLeft: `${depth * 14 + 8}px` }}
      >
        {hasChildren ? (
          <span
            onClick={(e) => { e.stopPropagation(); setExpanded(!expanded); }}
            className="w-4 h-4 flex items-center justify-center shrink-0 cursor-pointer hover:text-tx-primary"
          >
            {expanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          </span>
        ) : (
          <span className="w-4 h-4 shrink-0" />
        )}
        <NotebookLineIcon depth={depth} size={14} />
        <span className="truncate flex-1 text-left">{notebook.name}</span>
        {isCurrent && (
          <span className="ml-auto text-[10px] text-tx-tertiary shrink-0">{t('common.current')}</span>
        )}
      </button>
      {hasChildren && expanded && notebook.children!.map((child) => (
        <MoveTreeItem
          key={child.id}
          notebook={child}
          depth={depth + 1}
          currentId={currentId}
          onSelect={onSelect}
        />
      ))}
    </div>
  );
}

/* ===== ͬ��״ָ̬ʾ�� ===== */
function SyncIndicator({
  syncStatus,
  lastSyncedAt,
  onManualSync,
}: {
  syncStatus: SyncStatus;
  lastSyncedAt: string | null;
  onManualSync: () => void;
}) {
  const { t } = useTranslation();
  // 失败、排队和离线状态继续保留在同步状态机中，但不再主动展示为失败提示。
  // 手动同步入口仍保持可见，真正冲突继续走独立的冲突处理流程。
  const displayStatus: SyncStatus =
    syncStatus === "saved"
      ? "idle" // 显式保存完成后与空闲态同展示（已同步 · 时间）；「待保存」只在有未保存改动时出现
      : syncStatus === "error" || syncStatus === "queued" || syncStatus === "offline"
      ? "idle"
      : syncStatus;
  const formatFullTime = (ts: string) => {
    try { return new Date(ts).toLocaleString(); } catch { return ts; }
  };

    const getTooltip = () => {
    switch (displayStatus) {
      case "saving": return t('editor.saving');
      case "pending":
        return t('editor.pendingSaveTooltip');
      default:
        if (lastSyncedAt) {
          const diff = Date.now() - new Date(lastSyncedAt).getTime();
          if (diff < 10_000) return t('editor.justSaved');
          if (diff < 60_000) return t('editor.savedSecondsAgo', { count: Math.floor(diff / 1000) });
          if (diff < 3600_000) return t('editor.savedMinutesAgo', { count: Math.floor(diff / 60_000) });
          return t('editor.savedHoursAgo', { count: Math.floor(diff / 3600_000) });
        }
        return t('editor.clickToSync');
    }
  };

  return (
    <button
      onClick={onManualSync}
      disabled={syncStatus === "saving" || syncStatus === "offline"}
      title={getTooltip()}
      className="flex shrink-0 items-center gap-1.5 whitespace-nowrap px-2 py-1 rounded-md text-[11px] transition-colors hover:bg-app-hover group"
    >
      <AnimatePresence mode="wait">
        {displayStatus === "saving" && (
          <motion.div
            key="saving"
            initial={{ opacity: 0, scale: 0.5 }}
            animate={{ opacity: 1, scale: 1, rotate: 360 }}
            exit={{ opacity: 0, scale: 0.5 }}
            transition={{ rotate: { repeat: Infinity, duration: 1, ease: "linear" }, opacity: { duration: 0.15 } }}
          >
            <RefreshCw size={13} className="text-accent-primary" />
          </motion.div>
        )}
        {displayStatus === "pending" && (
          <motion.div
            key="pending"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
          >
            <Clock size={13} className="text-amber-500" />
          </motion.div>
        )}
        {displayStatus === "idle" && (
          <motion.div
            key="idle"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
          >
            <Cloud size={13} className="text-tx-tertiary group-hover:text-tx-secondary transition-colors" />
          </motion.div>
        )}
      </AnimatePresence>

      <span className={cn(
        "hidden whitespace-nowrap sm:inline transition-colors",
        displayStatus === "saving" && "text-accent-primary",
        displayStatus === "pending" && "text-amber-500",
        displayStatus === "idle" && "text-tx-tertiary group-hover:text-tx-secondary",
      )}>
        {displayStatus === "saving" && t('editor.savingStatus')}
        {displayStatus === "pending" && t('editor.pendingSave')}
        {displayStatus === "idle" && (
          lastSyncedAt
            ? <>{t('editor.synced')}<span className="ml-1 opacity-70">· {new Date(lastSyncedAt).toLocaleTimeString()}</span></>
            : t('editor.sync')
        )}
      </span>
    </button>
  );
}

/**
 * 加密笔记走独立编辑器（服务端零知识，客户端 Worker 加解密）；
 * 普通笔记保持原有编辑链路，仅在转换闸门包裹下渲染。
 */
export default function EditorPane(props: EditorPaneProps) {
  const { state } = useApp();
  const activeNote = state.activeNote;
  if (activeNote && isEncryptedNoteFormat(activeNote.contentFormat)) {
    return <EncryptedNotePane key={activeNote.id} note={activeNote} />;
  }
  return (
    <EncryptedConversionEditorGuard noteId={activeNote?.id ?? null}>
      <EditorPaneCore {...props} />
    </EncryptedConversionEditorGuard>
  );
}
