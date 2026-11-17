import { describe, expect, it, vi } from "vitest";

// 内置插件启停读 localStorage、默认关闭（见 plugins/builtin/registry 的 v2 播种逻辑），
// 会随测试环境漂移。这里只验证"feature flag 门控"这一段逻辑，把插件启停固定为开。
vi.mock("@/plugins/builtin/registry", () => ({
  isBuiltinPluginEnabled: () => true,
}));

import { parseAppRoute } from "@/lib/appRoute";
import {
  VIEW_REGISTRY,
  getViewDefinition,
  isRailViewVisible,
  railHighlightFor,
  railViews,
  sidebarPanelFor,
  viewAppPath,
} from "@/lib/viewRegistry";
import type { ViewMode } from "@/types";

/**
 * 视图注册表护栏（DESIGN-AUDIT 2.1）。
 *
 * 注册表存在的唯一理由：让"当前在哪个模块"只有一份定义。所以这里盯的是**完整性**与**一致性**，
 * 不是实现细节：
 * 1. 13 个 `ViewMode` 必须一一对应，漏一个/多一个都红；
 * 2. 每个视图的路径喂回 `parseAppRoute` 必须回到自己——这条直接杀掉
 *    "刷新后高亮错位""导航能点进去但主区渲染错"的根因（手工映射表写错时的典型症状）；
 * 3. Rail 徽章分组与组内序号唯一，避免两个徽章抢同一位置。
 */

/** `ViewMode` 全集：故意在这里再写一遍，作为"注册表漏项"的独立对照。 */
const ALL_VIEW_MODES: ViewMode[] = [
  "notebook",
  "favorites",
  "trash",
  "all",
  "search",
  "tasks",
  "tag",
  "mindmaps",
  "files",
  "shares",
  "issues",
  "projects",
  "plugins",
];

const PERSONAL = "personal";

describe("视图注册表的完整性", () => {
  it("每个 ViewMode 都有且只有一条定义", () => {
    expect(Object.keys(VIEW_REGISTRY).sort()).toEqual([...ALL_VIEW_MODES].sort());
  });

  it("定义里的 id 与它的 key 一致", () => {
    for (const [key, def] of Object.entries(VIEW_REGISTRY)) {
      expect(def.id, `注册表 ${key} 的 id 写错`).toBe(key);
    }
  });

  it("每条定义的侧栏面板都是合法值", () => {
    const allowed = new Set(["kb", "trash", "files", "shares", "plugins", "projects"]);
    for (const id of ALL_VIEW_MODES) {
      expect(allowed.has(sidebarPanelFor(id)), `视图 ${id} 的 sidebar 非法`).toBe(true);
    }
  });

  it("插件迷你面板只挂在 tasks 上", () => {
    expect(getViewDefinition("tasks").sidebarPluginPanel).toBe("tasks");
    const withPanel = ALL_VIEW_MODES.filter((id) => getViewDefinition(id).sidebarPluginPanel);
    expect(withPanel).toEqual(["tasks"]);
  });
});

describe("路径与路由往返（防高亮错位）", () => {
  /** 每个视图的期望解析结果：视图 → 往返后应命中的 route kind 与字段。 */
  const ROUND_TRIP: Array<{ id: ViewMode; kind: string; viewMode?: ViewMode; space?: string | null }> = [
    { id: "notebook", kind: "home", space: PERSONAL },
    { id: "favorites", kind: "module", viewMode: "favorites", space: PERSONAL },
    { id: "trash", kind: "module", viewMode: "trash", space: PERSONAL },
    { id: "issues", kind: "module", viewMode: "issues", space: PERSONAL },
    { id: "files", kind: "module", viewMode: "files", space: null },
    { id: "shares", kind: "module", viewMode: "shares", space: null },
    { id: "projects", kind: "module", viewMode: "projects", space: null },
    { id: "tasks", kind: "module", viewMode: "tasks", space: null },
    { id: "plugins", kind: "module", viewMode: "plugins", space: null },
    { id: "mindmaps", kind: "mindmap" },
  ];

  it.each(ROUND_TRIP)("$id 的路径能解析回自己", ({ id, kind, viewMode, space }) => {
    const path = viewAppPath(id, PERSONAL);
    expect(path, `${id} 应能生成路径`).toBeTruthy();
    const route = parseAppRoute(path!, new URLSearchParams());
    expect(route.kind, `${id} → ${path} 解析成了 ${route.kind}`).toBe(kind);
    if (viewMode) expect(route).toMatchObject({ kind: "module", viewMode });
    if (space !== undefined) expect((route as { space?: string | null }).space ?? null).toBe(space);
  });

  it("没有独立模块路径的视图必须返回 null（不硬造路径）", () => {
    for (const id of ["all", "search", "tag"] as ViewMode[]) {
      expect(viewAppPath(id, PERSONAL), `${id} 不该有模块路径`).toBeNull();
    }
  });

  it("带空间段的视图在 space 未知时不猜路径", () => {
    for (const id of ALL_VIEW_MODES) {
      const def = getViewDefinition(id);
      if (!def.spaceScoped) continue;
      expect(def.appPath(null), `${id} 是空间域视图，space 未知时应返回 null`).toBeNull();
    }
    // 无空间归属的模块必须能在 space 未知时给出路径（刷新 /files 时不依赖空间上下文）
    expect(viewAppPath("files", null)).toBe("/files");
  });
});

describe("Rail 徽章分组", () => {
  it("核心组顺序固定：知识库 / 回收站 / 文件 / 分享中心", () => {
    expect(railViews("core").map((def) => def.id)).toEqual(["notebook", "trash", "files", "shares"]);
  });

  it("「插件」徽章固定在下组首位", () => {
    const head = railViews("plugin-head");
    expect(head.map((def) => def.id)).toEqual(["plugins"]);
  });

  it("插件组只剩待办与项目管理（收藏已并入知识库面板区段，不出徽章）", () => {
    expect(railViews("plugin").map((def) => def.id)).toEqual(["tasks", "projects"]);
  });

  it("每个分组内的 order 唯一", () => {
    for (const group of ["core", "plugin-head", "plugin"] as const) {
      const orders = railViews(group).map((def) => def.rail.order);
      expect(new Set(orders).size, `${group} 组 order 重复`).toBe(orders.length);
    }
  });

  it("Rail 高亮：自己的徽章优先，否则回落到侧栏面板所属徽章", () => {
    // 自带徽章的视图
    for (const id of ["notebook", "trash", "files", "shares", "tasks", "projects", "plugins"] as ViewMode[]) {
      expect(railHighlightFor(id), `${id} 应高亮自己`).toBe(id);
    }
    // 无徽章视图 → 侧栏面板所属徽章（首页/搜索/标签/收藏都落知识库，不能全灭）
    for (const id of ["favorites", "all", "search", "tag", "issues", "mindmaps"] as ViewMode[]) {
      expect(railHighlightFor(id), `${id} 应高亮知识库`).toBe("notebook");
    }
  });

  it("带 featureGate 的徽章在 features 未就绪时先显示（不做 fail-closed 闪隐）", () => {
    const tasks = getViewDefinition("tasks");
    expect(isRailViewVisible(tasks, null)).toBe(true);
    expect(isRailViewVisible(tasks, { notes: true, tasks: false, mindmaps: true, files: true, favorites: true })).toBe(false);
    // 无门控的徽章永远可见
    expect(isRailViewVisible(getViewDefinition("files"), null)).toBe(true);
  });
});
