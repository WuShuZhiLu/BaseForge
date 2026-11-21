import type { AppRoute } from "@/lib/appRoute";
import { isPageViewMode, type PageViewMode } from "@/lib/pageViewModes";
import type { ViewMode } from "@/types";

/**
 * 主区该渲染什么（DESIGN-AUDIT 2.1 S4）。
 *
 * 此前 `App.tsx` 里是一棵 11 层的三元表达式树：`isSheetView ? … : viewMode === "trash" ? … :
 * viewMode === "issues" ? …`，每层自己写一份外壳类名（出现 5 种细微差异）并各自挂一个
 * `<MobileTopBar />`（同一个组件重复挂 11 次）。这里把"该渲染哪个屏"抽成纯函数，
 * 副作用只剩一处：按 2 种外壳渲染。
 *
 * 判定顺序严格照抄原三元树，**顺序本身是行为**：
 * 1. sheet 占满主区（URL 命中 /sheets/:id 且当前没有别的文档、没切到其它视图）；
 * 2. `viewMode` 里有独立页面的视图优先于路由判定——原实现里 `viewMode === "files"` 等分支
 *    排在 `route.kind === "note"` 之前，也就是"切到文件模块时，URL 里残留的笔记加载失败
 *    不该把用户弹到状态页"；
 * 3. 文档打不开（不存在/无权限/加载失败）：保留 URL 不跳转，主区给状态页；
 * 4. 库概览虚拟页 `/kb/:space/:kbId`；
 * 5. 兜底：笔记工作区（NoteList + 编辑器）。
 */
export type MainScreen =
  | { screen: "sheet"; sheetId: string }
  | { screen: "page"; view: PageViewMode }
  | { screen: "note-unavailable"; status: number | undefined }
  | { screen: "kb"; kbId: string }
  | { screen: "note-workspace" };

export interface MainScreenInput {
  route: AppRoute;
  viewMode: ViewMode;
  /** `state.activeNote !== null` */
  hasActiveNote: boolean;
  /** `state.noteLoadError` */
  noteLoadError: { noteId: string; status?: number; message?: string } | null;
}

export function resolveMainScreen(input: MainScreenInput): MainScreen {
  const { route, viewMode, hasActiveNote, noteLoadError } = input;

  // 1) 表格占满主区
  if (route.kind === "sheet" && viewMode === "all" && !hasActiveNote) {
    return { screen: "sheet", sheetId: route.sheetId };
  }

  // 2) 有独立页面的视图
  if (isPageViewMode(viewMode)) {
    return { screen: "page", view: viewMode };
  }

  // 3) 文档打不开
  if (route.kind === "note" && noteLoadError) {
    return { screen: "note-unavailable", status: noteLoadError.status };
  }

  // 4) 库概览
  if (route.kind === "kb") {
    return { screen: "kb", kbId: route.kbId };
  }

  // 5) 笔记工作区
  return { screen: "note-workspace" };
}
