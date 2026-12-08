import React from "react";

import type { AppRoute } from "@/lib/appRoute";
import type { PageViewMode } from "@/lib/pageViewModes";
import { useAppActions } from "@/store/AppContext";

// 独立页面视图按需加载；桌面主区与移动端内页共用同一份装配。
const TaskWorkspace = React.lazy(() => import("@/components/TaskWorkspace"));
const MindMapCenter = React.lazy(() => import("@/components/MindMapEditor"));
const FileManager = React.lazy(() => import("@/components/FileManager"));
const ShareManagementPage = React.lazy(() => import("@/components/ShareManagementPage"));
const PmWorkspace = React.lazy(() => import("@/components/PmWorkspace"));
const PluginsWorkspace = React.lazy(() => import("@/components/PluginsWorkspace"));
const TrashPage = React.lazy(() => import("@/features/trash/TrashPage"));
const WorkspaceIssues = React.lazy(() => import("@/components/issues/WorkspaceIssues"));

/**
 * 有独立页面的视图 → 组件。
 *
 * 从 MainViewHost 抽出，供桌面主区与移动端「底部 Tab / 内页栈」共同复用，
 * 避免两套装配表漂移（页面组件的 props 各不相同，switch 的穷举性由联合类型保证）。
 */
export default function PageViewContent({ view, route }: { view: PageViewMode; route: AppRoute }) {
  const actions = useAppActions();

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
