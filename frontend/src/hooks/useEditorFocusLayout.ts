import { useRailMode } from "@/hooks/useRailMode";
import { resolveEditorFocusLayout, type EditorFocusLayout } from "@/lib/editorFocusLayout";
import { useApp } from "@/store/AppContext";

export interface EditorFocusLayoutState extends EditorFocusLayout {
  /** Rail 是否渲染（含"侧栏折叠时强制显示 Rail"的死局保护）。 */
  railVisible: boolean;
}

/**
 * 「编辑区专注布局」的唯一读取入口：Rail / 侧栏 / 笔记列表该不该显示。
 *
 * 抽取原因：`App.tsx` 需要 `showRail` / `showSidebar`，`NoteWorkspacePane` 需要
 * `showNoteList`，两边都得先算同一个 `railVisible`——包括那条容易被忘掉的规则：
 * **侧栏折叠时必须强制显示 Rail**（否则用户既无 Rail 又无侧栏，找不到任何导航入口）。
 * 与其在两处各写一遍这个表达式，不如一处给出。
 */
export function useEditorFocusLayout(): EditorFocusLayoutState {
  const { state } = useApp();
  const [railMode] = useRailMode();
  const railVisible = railMode !== "hidden" || state.sidebarCollapsed;
  return {
    ...resolveEditorFocusLayout({
      editorFullscreen: state.editorFullscreen,
      railVisible,
      sidebarCollapsed: state.sidebarCollapsed,
      noteListCollapsed: state.noteListCollapsed,
    }),
    railVisible,
  };
}
