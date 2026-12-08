import { useSyncExternalStore } from "react";

/**
 * 移动端底部 Tab 的活动页。
 *
 * 为什么不塞进 AppContext：底部 Tab 只是移动端表现层的「当前大区」，
 * 与桌面三分区、URL 路由（viewMode）是一一映射关系，不需要参与持久化。
 * 真正的导航真相仍是 viewMode / route；这里只负责记住用户最后一次点的大区，
 * 让「我的」这种没有 ViewMode 的页面也能稳定停留。
 */
export type MobileTab = "kb" | "files" | "shares" | "plugins" | "me";

let activeTab: MobileTab = "kb";
const listeners = new Set<() => void>();

export function getMobileTab(): MobileTab {
  return activeTab;
}

export function setMobileTab(tab: MobileTab): void {
  if (activeTab === tab) return;
  activeTab = tab;
  listeners.forEach((listener) => listener());
}

export function subscribeMobileTab(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useMobileTab(): MobileTab {
  return useSyncExternalStore(subscribeMobileTab, getMobileTab, getMobileTab);
}
