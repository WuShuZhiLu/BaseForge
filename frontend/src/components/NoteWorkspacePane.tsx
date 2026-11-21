import React, { useCallback, useRef } from "react";

import { PhaseAPerfProfiler } from "@/components/PhaseAPerfProfiler";
import { useAdaptiveWindowLayout } from "@/hooks/useAdaptiveWindowLayout";
import { useEditorFocusLayout } from "@/hooks/useEditorFocusLayout";
import { resolveMediumNoteListWidth } from "@/lib/adaptiveWindowLayout";
import {
  DEFAULT_NOTELIST_WIDTH,
  MAX_NOTELIST_WIDTH,
  MIN_NOTELIST_WIDTH,
  useApp,
  useAppActions,
} from "@/store/AppContext";

const NoteList = React.lazy(() => import("@/components/NoteList"));
const EditorPane = React.lazy(() => import("@/components/EditorPane"));
const ToolPageHost = React.lazy(() => import("@/components/ToolPageHost"));
const EditorSplitView = React.lazy(() => import("@/components/EditorSplitView"));

/**
 * 笔记工作区：笔记列表 + 编辑器（DESIGN-AUDIT 2.1 S4，原样从 `App.tsx` 搬出）。
 *
 * 这是主区的**默认**外壳，5 个视图共用（notebook / favorites / all / search / tag）。
 * 搬迁刻意不改任何行为——自适应双栏、移动端逐级导航、工具页签换宿主、双栏对照，
 * 全部按原样保留；要动它们是另一件事，不要混在"把渲染树拆出去"里做。
 */
export default function NoteWorkspacePane() {
  const { state } = useApp();
  const { showNoteList: showDesktopNoteList } = useEditorFocusLayout();
  const adaptiveWindow = useAdaptiveWindowLayout();

  // medium（窄窗口未到移动断点）不再强制弹出笔记列表：与宽屏一致尊重
  // noteListCollapsed 布局偏好（用户实测反馈：缩小窗口时列表栏不该自己出现；
  // 需要时经知识树「所有笔记」行 / ⋯菜单布局模式切回三栏）。
  const mediumNoteWorkspace = adaptiveWindow.windowClass === "medium"
    && !state.editorFullscreen
    && !state.editorSplit;
  const persistentNoteList = showDesktopNoteList;
  const noteListWidth = mediumNoteWorkspace
    ? resolveMediumNoteListWidth(adaptiveWindow.width)
    : state.noteListWidth;

  return (
    <div
      className="flex-1 flex relative overflow-hidden"
      data-note-workspace-window={adaptiveWindow.windowClass}
      data-note-workspace-two-pane={mediumNoteWorkspace ? "true" : "false"}
      data-note-workspace-width={adaptiveWindow.width}
      data-note-workspace-height={adaptiveWindow.height}
    >
      {/*
        移动端与桌面端共用同一个 NoteList 实例。仅靠 CSS 隐藏两个独立实例会让
        隐藏列表也执行数据请求，导致一次 refreshNotes 产生重复的 /api/notes 调用。
      */}
      {(state.mobileView === "list" || persistentNoteList) && state.viewMode !== "favorites" && (
        <div
          className={`
            flex-col shrink-0 h-full
            ${mediumNoteWorkspace ? "border-r border-app-border" : "w-full md:w-[var(--note-list-width)]"}
            ${state.mobileView === "list" ? "flex" : "hidden"}
            ${showDesktopNoteList ? "md:flex" : "md:hidden"}
          `}
          style={mediumNoteWorkspace
            ? { width: `${noteListWidth}px` }
            : { "--note-list-width": `${noteListWidth}px` } as React.CSSProperties}
        >
          <PhaseAPerfProfiler id="NoteList"><NoteList /></PhaseAPerfProfiler>
        </div>
      )}

      {showDesktopNoteList && !mediumNoteWorkspace && <NoteListResizeHandle />}

      {/* 编辑器 — 移动端全屏覆盖 */}
      <div className={`
        flex flex-col min-w-0
        ${mediumNoteWorkspace
          ? "relative z-auto flex-1"
          : "absolute inset-0 z-20 md:static md:z-auto md:flex-1"}
        ${mediumNoteWorkspace || state.mobileView === "editor" ? "flex" : "hidden md:flex"}
      `}>
        <PhaseAPerfProfiler id="EditorPane">
          {/* 方案 B（B2）：不新增顶栏行——工具页签并入侧栏「打开的编辑器」面板，
              工具页签激活时编辑器列改挂工具页宿主（组件不改，只换容器）。 */}
          {state.activeToolTab ? (
            <ToolPageHost tool={state.activeToolTab} />
          ) : state.editorSplit ? (
            <EditorSplitView />
          ) : (
            <EditorPane />
          )}
        </PhaseAPerfProfiler>
      </div>
    </div>
  );
}

/** 笔记列表右缘拖拽把手（宽度上下限与 AppContext 的 SET_NOTELIST_WIDTH 共用同一组常量）。 */
function NoteListResizeHandle() {
  const { state } = useApp();
  const actions = useAppActions();
  const isDragging = useRef(false);
  const startX = useRef(0);
  const startWidth = useRef(0);

  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    isDragging.current = true;
    startX.current = e.clientX;
    startWidth.current = state.noteListWidth;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";

    const handleMouseMove = (ev: MouseEvent) => {
      if (!isDragging.current) return;
      const newWidth = startWidth.current + (ev.clientX - startX.current);
      actions.setNoteListWidth(Math.max(MIN_NOTELIST_WIDTH, Math.min(MAX_NOTELIST_WIDTH, newWidth)));
    };

    const handleMouseUp = () => {
      isDragging.current = false;
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    };

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
  }, [state.noteListWidth, actions]);

  if (state.noteListCollapsed) return null;

  return (
    <div
      onMouseDown={handleMouseDown}
      onDoubleClick={() => actions.setNoteListWidth(DEFAULT_NOTELIST_WIDTH)}
      className="hidden md:flex w-1 cursor-col-resize items-center justify-center hover:bg-accent-primary/30 active:bg-accent-primary/50 transition-colors shrink-0 group"
    >
      <div className="w-[2px] h-8 rounded-full bg-transparent group-hover:bg-accent-primary/60 transition-colors" />
    </div>
  );
}
