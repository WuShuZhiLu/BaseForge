import React, { useCallback } from "react";
import { FolderOpen, Layers, Link2, Puzzle, User } from "lucide-react";
import { useTranslation } from "react-i18next";

import { pushAppPathState } from "@/lib/appPathNavigation";
import { moduleAppPath, VIEW_MODE_APP_PATHS } from "@/lib/appRoute";
import { getCurrentWorkspace } from "@/lib/api";
import { getMobileTab, setMobileTab, useMobileTab, type MobileTab } from "@/lib/mobileTab";
import { useApp, useAppActions } from "@/store/AppContext";
import { cn } from "@/lib/utils";

interface TabItem {
  key: MobileTab;
  icon: React.ReactNode;
  label: string;
}

function kbRootPath(): string {
  return moduleAppPath("notebook", getCurrentWorkspace()) ?? "/kb";
}

/**
 * 移动端底部 5 Tab（知识库 / 文件 / 分享 / 插件 / 我的）。
 *
 * 与桌面 Rail 的核心徽章一一对应；点击只切 viewMode + 写 URL，
 * 不复制任何业务逻辑。知识库回到当前空间的树根（真实位置由路由记忆负责）。
 */
export default function MobileTabBar() {
  const { t } = useTranslation();
  const { state } = useApp();
  const actions = useAppActions();
  const activeTab = useMobileTab();

  const handleSelect = useCallback((tab: MobileTab) => {
    if (tab === getMobileTab()) return;
    setMobileTab(tab);
    actions.setActiveToolTab(null);
    actions.setMobileSidebar(false);

    if (tab === "me") {
      actions.setActiveNote(null);
      actions.setViewMode("notebook");
      actions.setMobileView("list");
      pushAppPathState(kbRootPath());
      return;
    }

    if (tab === "kb") {
      // 知识库 Tab 落在「首页/知识树」，不恢复上一篇打开的文档；
      // 否则 URL 会被路由所有者写回笔记路径，刷新后又跳进编辑器。
      actions.setActiveNote(null);
      actions.clearSelectedTags();
      actions.setViewMode("notebook");
      actions.setMobileView("list");
      pushAppPathState(kbRootPath());
      return;
    }

    const path = VIEW_MODE_APP_PATHS[tab];
    actions.setViewMode(tab);
    actions.setMobileView("list");
    if (path) pushAppPathState(path);
  }, [actions]);

  const items: TabItem[] = [
    { key: "kb", icon: <Layers size={22} />, label: t("mobileTabs.kb", { defaultValue: "知识库" }) },
    { key: "files", icon: <FolderOpen size={22} />, label: t("mobileTabs.files", { defaultValue: "文件" }) },
    { key: "shares", icon: <Link2 size={22} />, label: t("mobileTabs.shares", { defaultValue: "分享" }) },
    { key: "plugins", icon: <Puzzle size={22} />, label: t("mobileTabs.plugins", { defaultValue: "插件" }) },
    { key: "me", icon: <User size={22} />, label: t("mobileTabs.me", { defaultValue: "我的" }) },
  ];

  // 搜索是全屏浮层、编辑器是逐级导航的内页，二者都临时让出底部 Tab。
  if (state.viewMode === "search") return null;

  return (
    <nav
      className="md:hidden fixed inset-x-0 bottom-0 z-30 border-t border-app-border bg-app-surface/95 backdrop-blur-xl"
      style={{ paddingBottom: "var(--safe-area-bottom)" }}
      aria-label={t("mobileTabs.aria", { defaultValue: "主导航" })}
    >
      <div className="grid h-[54px] grid-cols-5">
        {items.map((item) => {
          const active = activeTab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => handleSelect(item.key)}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex flex-col items-center justify-center gap-0.5 transition-colors touch-manipulation",
                active ? "text-accent-primary" : "text-tx-tertiary",
              )}
            >
              {item.icon}
              <span className="text-[10px] leading-none">{item.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
