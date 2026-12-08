import React from "react";

import { MainPaneFallback } from "@/components/ChunkFallback";
import NoteWorkspacePane from "@/components/NoteWorkspacePane";
import PageViewContent from "@/components/PageViewContent";
import { useMobileViewport } from "@/hooks/useMobileViewport";
import { KB_ROOT_APP_PATH, moduleAppPath } from "@/lib/appRoute";
import { getCurrentWorkspace } from "@/lib/api";
import { replaceAppPathState } from "@/lib/appPathNavigation";
import { resolveMainScreen, type MainScreen } from "@/lib/mainViewResolver";
import { PAGE_VIEW_SHELL_CLASS } from "@/lib/pageShellLayout";
import { useApp } from "@/store/AppContext";

const SheetEditor = React.lazy(() => import("@/components/SheetEditor"));
const KbDetailPage = React.lazy(() => import("@/components/kb/KbDetailPage"));
const NoteUnavailablePage = React.lazy(() => import("@/components/NoteUnavailablePage"));
// 移动端整屏外壳按需加载：桌面端首屏不应该为底部 Tab / 移动树买单。
const MobileRoot = React.lazy(() => import("@/components/mobile/MobileRoot"));

/**
 * 主区宿主（DESIGN-AUDIT 2.1 S4）。
 *
 * 桌面端：`resolveMainScreen()` 纯函数决定该渲染哪个屏，外壳只剩
 * `PageViewShell`（单页视图）与 `NoteWorkspacePane`（笔记工作区）两种。
 *
 * 移动端（< 768px）：整屏交给 `MobileRoot`——底部 5 Tab + 内页栈，
 * 与桌面共用同一套 viewMode / route / 页面组件，只重写表现层。
 */
export default function MainViewHost() {
  const { state } = useApp();
  const isMobile = useMobileViewport();

  if (isMobile) {
    return (
      <React.Suspense fallback={<MainPaneFallback />}>
        <MobileRoot />
      </React.Suspense>
    );
  }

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
        <PageViewShell>{renderScreen(screen, state.route)}</PageViewShell>
      )}
    </React.Suspense>
  );
}

/** 单页视图外壳：撑满主区（桌面端由页面自己的标题行负责，不再叠加移动端顶栏）。 */
function PageViewShell({ children }: { children: React.ReactNode }) {
  return <div className={PAGE_VIEW_SHELL_CLASS}>{children}</div>;
}

/** 回到知识库根（关表格 / 文档不可用返回共用同一落点）。 */
function backToKbRoot() {
  replaceAppPathState(moduleAppPath("notebook", getCurrentWorkspace()) ?? KB_ROOT_APP_PATH);
}

function renderScreen(
  screen: Exclude<MainScreen, { screen: "note-workspace" }>,
  route: MainScreenInputRoute,
): React.ReactElement {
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
      return <KbDetailPage kbId={screen.kbId} />;
    case "page":
      return <PageViewContent view={screen.view} route={route} />;
  }
}

type MainScreenInputRoute = React.ComponentProps<typeof PageViewContent>["route"];
