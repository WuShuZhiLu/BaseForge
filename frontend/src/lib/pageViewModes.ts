import type { ViewMode } from "@/types";

/**
 * 有**独立主区页面**的视图清单（`VIEW_REGISTRY[id].shell === "page"`）。
 *
 * 为什么单独放一个不 import 任何东西的常量，而不是直接 `VIEW_REGISTRY[id].shell === "page"`：
 * `lib/viewRegistry.tsx` 会连带引入 lucide 图标与插件注册表，而主区解析发生在首屏入口
 * chunk 里——为了判断"这 8 个视图有独立页面"把整张注册表拖进首屏不值得。
 *
 * 于是这里退化成"清单 + 护栏"：
 * - 本文件是唯一的**运行时**清单；
 * - `lib/__tests__/viewRegistry.test.tsx` 里有一条双向冻结测试，保证
 *   `PAGE_VIEW_MODES` 与注册表里的 `shell === "page"` **完全等价**（多一个少一个都红）。
 *
 * 现有 8 个：回收站、问题、待办、思维导图、文件、分享中心、项目管理、插件。
 * 其余 5 个（notebook / favorites / all / search / tag）共用「笔记工作区」外壳。
 */
export const PAGE_VIEW_MODES = [
  "trash",
  "issues",
  "tasks",
  "mindmaps",
  "files",
  "shares",
  "projects",
  "plugins",
] as const;

export type PageViewMode = (typeof PAGE_VIEW_MODES)[number];

const PAGE_VIEW_MODE_SET: ReadonlySet<string> = new Set(PAGE_VIEW_MODES);

export function isPageViewMode(view: ViewMode): view is PageViewMode {
  return PAGE_VIEW_MODE_SET.has(view);
}
