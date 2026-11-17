import React from "react";
import { Menu } from "lucide-react";

import { MainPaneFallback } from "@/components/ChunkFallback";
import NoteWorkspacePane from "@/components/NoteWorkspacePane";
import { useSiteSettings } from "@/hooks/useSiteSettings";
import { KB_ROOT_APP_PATH, moduleAppPath } from "@/lib/appRoute";
import { getCurrentWorkspace } from "@/lib/api";
import { replaceAppPathState } from "@/lib/appPathNavigation";
import { resolveMainScreen, type MainScreen } from "@/lib/mainViewResolver";
import { PAGE_VIEW_SHELL_CLASS } from "@/lib/pageShellLayout";
import type { PageViewMode } from "@/lib/pageViewModes";
import { useApp, useAppActions } from "@/store/AppContext";

// 路由级视图按需加载：这些页面只在切到对应视图时才需要，默认笔记视图不引用它们。
// 默认导出与原先的 default import 完全一致，组件内部与 UI 不做任何改动。
const TaskWorkspace = React.lazy(() => import("@/components/TaskWorkspace"));
const MindMapCenter = React.lazy(() => import("@/components/MindMapEditor"));
const SheetEditor = React.lazy(() => import("@/components/SheetEditor"));
const FileManager = React.lazy(() => import("@/components/FileManager"));
const ShareManagementPage = React.lazy(() => import("@/components/ShareManagementPage"));
const KbDetailPage = React.lazy(() => import("@/components/kb/KbDetailPage"));
const NoteUnavailablePage = React.lazy(() => import("@/components/NoteUnavailablePage"));
const PmWorkspace = React.lazy(() => import("@/components/PmWorkspace"));
const PluginsWorkspace = React.lazy(() => import("@/components/PluginsWorkspace"));
const TrashPage = React.lazy(() => import("@/features/trash/TrashPage"));
const WorkspaceIssues = React.lazy(() => import("@/components/issues/WorkspaceIssues"));

/**
 * 主区宿主（DESIGN-AUDIT 2.1 S4）。
 *
 * 把 `App.tsx` 里那棵 11 层三元表达式树换成「纯解析 + 2 种外壳」：
 * - 该渲染哪个屏，由 `resolveMainScreen()` 纯函数决定（可单测，见 `lib/mainViewResolver`）；
 * - 外壳只剩两种：`PageViewShell`（单页视图，统一挂一条移动端顶栏）与 `NoteWorkspacePane`。
 *
 * 收益：`<MobileTopBar />` 从重复 11 处降到 1 处，外壳类名从 5 种漂移写法收敛到 1 个常量；
 * 以后新增视图只要在注册表里声明 `shell` 并在 `PAGE_VIEW_MODES` 加一项（护栏测试会强制两者一致）。
 *
 * 放在本组件里的 `<Suspense>` 只包主区，不牵动侧栏与全局浮层——切换视图时布局外壳保持挂载，
 * 不会整页闪烁。兜底用主区骨架：延迟 140ms 才出现，本地缓存命中时无感。
 */
export default function MainViewHost() {
  const { state } = useApp();
  const screen = resolveMainScreen({
    route: state.route,
    viewMode: state.viewMode,
    hasActiveNote: Boolean(state.activeNote),
    noteLoadError: state.noteLoadError,
  });

  return (
    <React.Suspense fallback={<MainPaneFallback />}>
      {screen.screen === "note-workspace" ? (
        <NoteWorkspacePane />
      ) : (
        <PageViewShell>{renderScreen(screen)}</PageViewShell>
      )}
    </React.Suspense>
  );
}

/** 单页视图外壳：撑满主区 + 顶部一条仅移动端可见的导航栏（打开抽屉 / 站点标题）。 */
function PageViewShell({ children }: { children: React.ReactNode }) {
  return (
    <div className={PAGE_VIEW_SHELL_CLASS}>
      <MobileTopBar />
      {children}
    </div>
  );
}

/** 回到知识库根（关表格 / 关导图 / 文档不可用返回共用同一落点）。 */
function backToKbRoot() {
  replaceAppPathState(moduleAppPath("notebook", getCurrentWorkspace()) ?? KB_ROOT_APP_PATH);
}

function renderScreen(screen: Exclude<MainScreen, { screen: "note-workspace" }>): React.ReactElement {
  switch (screen.screen) {
    case "sheet":
      return <SheetEditor noteId={screen.sheetId} onRequestClose={backToKbRoot} />;
    case "note-unavailable":
      return (
        <NoteUnavailablePage
          status={screen.status}
          onBack={backToKbRoot}
          onRetry={() => window.location.reload()}
        />
      );
    case "kb":
      /* 库 Overview：/kb/:space/:kbId（侧栏单击库根行进入；点文档/页签回编辑器，
         本页为虚拟页，不计入文档数、不落 notes 记录） */
      return <KbDetailPage kbId={screen.kbId} />;
    case "page":
      return <ViewPage view={screen.view} />;
  }
}

/**
 * 有独立页面的 8 个视图 → 各自组件。
 *
 * 这里保持一个显式 switch 而不是往注册表里塞 ReactNode 工厂：注册表是**数据**
 * （侧栏面板 / 外壳 / 徽章 / 路径），页面组件的 props 各不相同（问题页要 issueId、
 * 导图要 documentMode 与关闭回调），把 props 拼装混进注册表会让它同时变成"视图装配表"，
 * 反而更难读。switch 的穷举性由 `PageViewMode` 联合类型保证——少写一个分支编译不过。
 */
function ViewPage({ view }: { view: PageViewMode }): React.ReactElement {
  const { state } = useApp();
  const actions = useAppActions();
  const route = state.route;

  switch (view) {
    case "trash":
      return <TrashPage />;
    case "issues":
      return <WorkspaceIssues issueId={route.kind === "issue" ? route.issueId : null} />;
    case "tasks":
      return <TaskWorkspace hideSidebar />;
    case "mindmaps":
      return (
        <MindMapCenter
          documentMode={route.kind === "mindmap" && route.mindMapId !== null}
          routeMindMapId={route.kind === "mindmap" && route.mindMapId !== null ? route.mindMapId : undefined}
          onRequestClose={() => actions.setViewMode("all")}
        />
      );
    case "files":
      return <FileManager />;
    case "shares":
      return <ShareManagementPage />;
    case "projects":
      return <PmWorkspace />;
    case "plugins":
      return <PluginsWorkspace />;
  }
}

/** 移动端主区顶栏：抽屉入口 + 站点标题。仅 `md` 以下显示。 */
function MobileTopBar() {
  const actions = useAppActions();
  const { siteConfig } = useSiteSettings();
  return (
    <header className="flex items-center px-4 py-3 border-b border-app-border bg-app-surface/50 md:hidden" style={{ paddingTop: 'calc(var(--safe-area-top) + 4px)' }}>
      <button
        onClick={() => actions.setMobileSidebar(true)}
        className="p-2 -ml-2 rounded-lg text-tx-secondary hover:bg-app-hover active:bg-app-active"
      >
        <Menu size={24} />
      </button>
      <span className="ml-3 text-sm font-semibold text-tx-primary">{siteConfig.title}</span>
    </header>
  );
}
