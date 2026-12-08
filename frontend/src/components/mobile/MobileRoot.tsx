import React, { useEffect } from "react";
import { ChevronLeft } from "lucide-react";
import { useTranslation } from "react-i18next";

import MobileKbHome from "@/components/mobile/MobileKbHome";
import MobileMePage from "@/components/mobile/MobileMePage";
import MobileTabBar from "@/components/mobile/MobileTabBar";
import MobileTagsPage from "@/components/mobile/MobileTagsPage";
import NoteWorkspacePane from "@/components/NoteWorkspacePane";
import PageViewContent from "@/components/PageViewContent";
import { getMobileTab, setMobileTab, useMobileTab, type MobileTab } from "@/lib/mobileTab";
import { KB_ROOT_APP_PATH, moduleAppPath } from "@/lib/appRoute";
import { pushAppPathState } from "@/lib/appPathNavigation";
import { getCurrentWorkspace } from "@/lib/api";
import { useApp } from "@/store/AppContext";
import type { ViewMode } from "@/types";
import { cn } from "@/lib/utils";

const NoteList = React.lazy(() => import("@/components/NoteList"));
const SheetEditor = React.lazy(() => import("@/components/SheetEditor"));
const KbDetailPage = React.lazy(() => import("@/components/kb/KbDetailPage"));
const NoteUnavailablePage = React.lazy(() => import("@/components/NoteUnavailablePage"));

const TAB_BAR_SPACE = "pb-[calc(54px+var(--safe-area-bottom))]";
const TAB_VIEWS = new Set<ViewMode>(["notebook", "all", "files", "shares", "plugins"]);

/**
 * 移动端整屏外壳：底部 5 Tab + 内页栈。
 *
 * 只做「当前该渲染什么」的装配，不复制业务逻辑：
 * 知识库首页、文件/分享/插件工作区、回收站/收藏/标签等内页全部复用现有组件，
 * 编辑器仍是桌面同一个 NoteWorkspacePane（移动端逐级导航由 mobileView 控制）。
 */
export default function MobileRoot() {
  const { state } = useApp();
  const tab = useMobileTab();
  const { t } = useTranslation();

  // viewMode 是导航真相；Tab 只是它的移动端镜像。
  // 「我的」没有对应 ViewMode，因此仅在用户显式切到模块/知识库时才让位。
  useEffect(() => {
    if (state.viewMode === "files") setMobileTab("files");
    else if (state.viewMode === "shares") setMobileTab("shares");
    else if (state.viewMode === "plugins") setMobileTab("plugins");
    else if (getMobileTab() !== "me" && state.mobileView === "list") setMobileTab("kb");
  }, [state.viewMode, state.mobileView]);

  // 表格与库总览是资源路由，优先于「笔记工作区」；否则会被 mobileView=editor 吞掉。
  if (state.route.kind === "sheet") {
    return (
      <SafeTop>
        <SheetEditor noteId={state.route.sheetId} onRequestClose={backToKbRoot} />
      </SafeTop>
    );
  }
  if (state.route.kind === "kb") {
    return (
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <PushBackBar title={t("kb.overview", { defaultValue: "知识库总览" })} onBack={backToKbRoot} />
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <KbDetailPage kbId={state.route.kbId} />
        </div>
      </div>
    );
  }
  if (state.noteLoadError) {
    return (
      <SafeTop>
        <NoteUnavailablePage
          status={state.noteLoadError.status}
          onBack={backToKbRoot}
          onRetry={() => window.location.reload()}
        />
      </SafeTop>
    );
  }

  if (state.mobileView === "editor" || state.activeToolTab) {
    return (
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <NoteWorkspacePane />
      </div>
    );
  }

  // 与原型一致：只有 5 个 Tab 的根页面显示底栏；搜索 / 收藏 / 标签 / 回收站 / 编辑器等
  // 都是 push 内页，让出底栏并由自己的返回按钮处理。
  const hideTabBar = tab !== "me" && !TAB_VIEWS.has(state.viewMode);

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-app-bg">
      <div className={cn("flex min-h-0 min-w-0 flex-1 flex-col", !hideTabBar && TAB_BAR_SPACE)}>
        {renderTabContent(tab, state.viewMode, state.selectedTagIds.length)}
      </div>
      {!hideTabBar && <MobileTabBar />}
    </div>
  );
}

function renderTabContent(tab: MobileTab, viewMode: ViewMode, selectedTagCount: number): React.ReactElement {
  if (tab === "me") return <MobileMePage />;

  if (tab === "files") return <SafeTop><PageViewContent view="files" route={{ kind: "module", viewMode: "files", space: null, url: "/files" }} /></SafeTop>;
  if (tab === "shares") return <SafeTop><PageViewContent view="shares" route={{ kind: "module", viewMode: "shares", space: null, url: "/shares" }} /></SafeTop>;
  if (tab === "plugins") return <SafeTop><PageViewContent view="plugins" route={{ kind: "module", viewMode: "plugins", space: null, url: "/plugins" }} /></SafeTop>;

  // 知识库大区
  if (viewMode === "trash") {
    return <SafeTop><PageViewContent view="trash" route={{ kind: "module", viewMode: "trash", space: null, url: "/trash" }} /></SafeTop>;
  }
  if (viewMode === "issues" || viewMode === "tasks" || viewMode === "mindmaps" || viewMode === "projects") {
    return <SafeTop><PageViewContent view={viewMode} route={{ kind: "module", viewMode, space: null, url: `/${viewMode}` }} /></SafeTop>;
  }
  if (viewMode === "favorites") {
    return (
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <NoteList />
      </div>
    );
  }
  if (viewMode === "tag") {
    return selectedTagCount === 0
      ? <MobileTagsPage />
      : (
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <NoteList />
        </div>
      );
  }
  return <MobileKbHome />;
}

/** 复用桌面页面时补上刘海/状态栏避让（这些页面自己的标题行只按桌面高度设计）。 */
function SafeTop({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col" style={{ paddingTop: "var(--safe-area-top)" }}>
      {children}
    </div>
  );
}

/** 桌面页面没有移动端返回入口时，补一条极简返回条。 */
function PushBackBar({ title, onBack }: { title: string; onBack: () => void }) {
  const { t } = useTranslation();
  return (
    <div
      className="flex shrink-0 items-center gap-1 border-b border-app-border bg-app-bg px-2 pb-1.5"
      style={{ paddingTop: "calc(var(--safe-area-top) + 6px)" }}
    >
      <button
        type="button"
        onClick={onBack}
        className="flex h-8 w-8 items-center justify-center rounded-lg text-tx-secondary hover:bg-app-hover"
        aria-label={t("common.back", { defaultValue: "返回" })}
      >
        <ChevronLeft size={19} />
      </button>
      <span className="min-w-0 flex-1 truncate text-sm font-semibold text-tx-primary">{title}</span>
    </div>
  );
}

/** 移动端回到知识库根：与桌面 backToKbRoot 同一落点。 */
function backToKbRoot() {
  pushAppPathState(moduleAppPath("notebook", getCurrentWorkspace()) ?? KB_ROOT_APP_PATH);
}
