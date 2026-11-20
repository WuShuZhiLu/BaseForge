export interface EditorFocusLayoutInput {
  editorFullscreen: boolean;
  railVisible: boolean;
  sidebarCollapsed: boolean;
  noteListCollapsed: boolean;
}

export interface EditorFocusLayout {
  showRail: boolean;
  showSidebar: boolean;
  showNoteList: boolean;
  /** 侧栏把手（拖拽条 / 收起态展开按钮）是否挂载。全屏时不挂载，避免遮挡编辑器。 */
  showSidebarHandle: boolean;
}

export function resolveEditorFocusLayout(input: EditorFocusLayoutInput): EditorFocusLayout {
  if (input.editorFullscreen) {
    return {
      showRail: false,
      showSidebar: false,
      showNoteList: false,
      showSidebarHandle: false,
    };
  }

  return {
    showRail: input.railVisible,
    showSidebar: !input.sidebarCollapsed,
    showNoteList: !input.noteListCollapsed,
    showSidebarHandle: true,
  };
}
