import {
  ClipboardList,
  FolderOpen,
  Layers,
  Link2,
  ListTodo,
  Trash2,
} from "lucide-react";
import type { ReactNode } from "react";

import { moduleAppPath } from "@/lib/appRoute";
import { buildMindMapAppPath } from "@/lib/mindMapDeepLink";
import { isBuiltinPluginEnabled, type BuiltinPluginId } from "@/plugins/builtin/registry";
import type { ViewMode, WorkspaceFeatures } from "@/types";

/**
 * 视图注册表（DESIGN-AUDIT 2.1）。
 *
 * 此前"当前在哪个模块"有三套身份各说各话：
 * - `ViewMode`（13 值，`types/index.ts`）——主区与路由用；
 * - `SidebarView`（6 值，曾是 `SidebarDesktop` 的组件内局部类型）——侧栏面板用；
 * - `activeView`（无类型约束的 string，曾是 `NavRailDesktop` 的 local state）——Rail 高亮用。
 *
 * 三套之间靠**四张手写映射表** + **一条 window 事件总线**（`baseforge:sidebar-view`）对齐，
 * 漏一处就出现"能点进去但主区渲染错""刷新后高亮错位"。本模块把这件事收敛成一张表：
 *
 * - **唯一 ID 就是 `ViewMode`**。不新造第四套词表——它已经是路由、状态、持久化共用的词表。
 * - 每条定义声明：侧栏显示哪个面板（`sidebar`）、主区外壳（`shell`）、Rail 徽章（`rail`，不填即不显示）、
 *   自己的路径（`appPath`，委托给既有的 `moduleAppPath` / `buildMindMapAppPath`，不复制路径拼装逻辑）。
 *
 * 注意两条真实约束，写在这里防止后来者"简化"：
 * 1. **主区与侧栏可以不同步**（语雀式）：点「插件」只切侧栏、主区不动。所以 `viewMode` 与
 *    `sidebarPanel` 是两个值，靠 `sidebar` 字段 + `openView()` 一次性设置，不能合成一个。
 * 2. **`appPath` 允许为 null**：`all`（首页）、`search`（`/search?q=`）、`tag`（`/tags/:id`）
 *    的地址由查询参数或资源子路径表达，没有独立的模块路径。硬造一个路径会让路由往返测试失去意义。
 */

/**
 * 侧栏面板 id —— 只列**真实存在**的面板（`SidebarDesktop` 里能渲染出来的那几个）。
 * 视图到面板是多对一：favorites/all/search/tag/issues 都落回知识库面板。
 * 刻意不放 `none`：侧栏空着等于一根空柱子，真要隐藏应该走 `sidebarCollapsed`。
 */
export type SidebarPanelId = "kb" | "trash" | "files" | "shares" | "plugins" | "projects";

/** 主区外壳：文档工作区（NoteList + 编辑器）还是单块页面。 */
export type ViewShell = "note-workspace" | "page";

export interface ViewRailDefinition {
  /** 分组：核心徽章（上组）/ 「插件」徽章（下组固定首位）/ 插件徽章（下组可排序） */
  group: "core" | "plugin-head" | "plugin";
  /** 组内默认顺序（用户自定义顺序优先，缺失项按此顺序追加在末尾） */
  order: number;
  titleKey: string;
  titleDefault: string;
  icon: (size: number) => ReactNode;
  /** 插件徽章的门控：内置插件启停 + 工作区 feature flag 双条件 */
  featureGate?: { pluginId: BuiltinPluginId; workspaceFeature: "tasks" | "notes" };
}

export interface ViewDefinition {
  id: ViewMode;
  sidebar: SidebarPanelId;
  /** 侧栏切回知识库面板时，额外打开的插件迷你面板（如「待办」） */
  sidebarPluginPanel?: "tasks";
  shell: ViewShell;
  /** URL 是否带 :space 段（模块 → 空间 → 内容） */
  spaceScoped: boolean;
  /** 该视图的模块路径；`null` 表示由查询参数/资源子路径表达，没有独立模块路径。 */
  appPath: (space: string | null) => string | null;
  rail?: ViewRailDefinition;
}

const modulePath = (mode: ViewMode, space: string | null) => moduleAppPath(mode, space);

/**
 * 13 个视图的唯一定义表。`Record<ViewMode, …>` 保证漏一个就编译不过。
 */
export const VIEW_REGISTRY: Record<ViewMode, ViewDefinition> = {
  notebook: {
    id: "notebook",
    sidebar: "kb",
    shell: "note-workspace",
    spaceScoped: true,
    appPath: (space) => modulePath("notebook", space),
    rail: {
      group: "core",
      order: 0,
      titleKey: "sidebarNext.nav.kb",
      titleDefault: "知识库",
      icon: (size) => <Layers size={size} strokeWidth={2} />,
    },
  },
  favorites: {
    id: "favorites",
    sidebar: "kb",
    shell: "note-workspace",
    spaceScoped: true,
    appPath: (space) => modulePath("favorites", space),
    // 收藏已并入知识库侧栏面板区段（功能太少），不设独立导航徽章
  },
  trash: {
    id: "trash",
    sidebar: "trash",
    shell: "page",
    spaceScoped: true,
    appPath: (space) => modulePath("trash", space),
    rail: {
      group: "core",
      order: 1,
      titleKey: "sidebarNext.nav.trash",
      titleDefault: "回收站",
      icon: (size) => <Trash2 size={size} strokeWidth={2} />,
    },
  },
  all: {
    id: "all",
    sidebar: "kb",
    shell: "note-workspace",
    spaceScoped: false,
    appPath: () => null,
  },
  search: {
    id: "search",
    sidebar: "kb",
    shell: "note-workspace",
    spaceScoped: false,
    appPath: () => null,
  },
  tasks: {
    id: "tasks",
    sidebar: "kb",
    sidebarPluginPanel: "tasks",
    shell: "page",
    spaceScoped: false,
    appPath: (space) => modulePath("tasks", space),
    rail: {
      group: "plugin",
      order: 1,
      titleKey: "sidebarNext.nav.tasks",
      titleDefault: "待办事项",
      icon: (size) => <ListTodo size={size} strokeWidth={2} />,
      featureGate: { pluginId: "tasks", workspaceFeature: "tasks" },
    },
  },
  tag: {
    id: "tag",
    sidebar: "kb",
    shell: "note-workspace",
    spaceScoped: false,
    appPath: () => null,
  },
  mindmaps: {
    id: "mindmaps",
    sidebar: "kb",
    shell: "page",
    spaceScoped: false,
    appPath: () => buildMindMapAppPath(),
  },
  files: {
    id: "files",
    sidebar: "files",
    shell: "page",
    spaceScoped: false,
    appPath: (space) => modulePath("files", space),
    rail: {
      group: "core",
      order: 2,
      titleKey: "sidebarNext.nav.files",
      titleDefault: "文件",
      icon: (size) => <FolderOpen size={size} strokeWidth={2} />,
    },
  },
  shares: {
    id: "shares",
    sidebar: "shares",
    shell: "page",
    spaceScoped: false,
    appPath: (space) => modulePath("shares", space),
    rail: {
      group: "core",
      order: 3,
      titleKey: "sidebarNext.nav.shares",
      titleDefault: "分享中心",
      icon: (size) => <Link2 size={size} strokeWidth={2} />,
    },
  },
  issues: {
    id: "issues",
    // 问题页没有自己的侧栏面板，落回知识库面板（不渲染 = 空柱子）
    sidebar: "kb",
    shell: "page",
    spaceScoped: true,
    appPath: (space) => modulePath("issues", space),
    // 无 Rail 徽章：由通知中心/站内信深链进入
  },
  projects: {
    id: "projects",
    sidebar: "projects",
    shell: "page",
    spaceScoped: false,
    appPath: (space) => modulePath("projects", space),
    rail: {
      group: "plugin",
      order: 2,
      titleKey: "sidebarNext.nav.projects",
      titleDefault: "项目管理",
      icon: (size) => <ClipboardList size={size} strokeWidth={2} />,
      featureGate: { pluginId: "pm", workspaceFeature: "notes" },
    },
  },
  plugins: {
    id: "plugins",
    sidebar: "plugins",
    shell: "page",
    spaceScoped: false,
    appPath: (space) => modulePath("plugins", space),
    rail: {
      group: "plugin-head",
      order: 0,
      titleKey: "sidebarNext.nav.plugins",
      titleDefault: "插件",
      icon: (size) => (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <rect x="4" y="4" width="7" height="7" rx="1.5" />
          <rect x="13" y="4" width="7" height="7" rx="1.5" />
          <rect x="4" y="13" width="7" height="7" rx="1.5" />
          <rect x="14.5" y="14.5" width="7" height="7" rx="1.5" />
        </svg>
      ),
    },
  },
};

/** 无参便捷读取（`VIEW_REGISTRY` 已是 Record，这里只是让调用点更短）。 */
export function getViewDefinition(id: ViewMode): ViewDefinition {
  return VIEW_REGISTRY[id];
}

/** 该视图下侧栏应显示的面板。 */
export function sidebarPanelFor(id: ViewMode): SidebarPanelId {
  return VIEW_REGISTRY[id].sidebar;
}

/** 该视图的模块路径（`null` = 无独立模块路径）。 */
export function viewAppPath(id: ViewMode, space: string | null): string | null {
  return VIEW_REGISTRY[id].appPath(space);
}

/** 侧栏面板 → 该面板对应的 Rail 徽章（每个面板恰好一个带徽章的视图）。 */
const RAIL_VIEW_FOR_PANEL: Record<SidebarPanelId, ViewMode> = {
  kb: "notebook",
  trash: "trash",
  files: "files",
  shares: "shares",
  plugins: "plugins",
  projects: "projects",
};

/**
 * Rail 应该高亮哪个徽章。
 *
 * 有自己徽章的视图直接高亮自己（含 tasks）；没有徽章的视图（favorites / all / search / tag /
 * issues / mindmaps）高亮它侧栏面板所属的那个徽章——所以首页状态高亮"知识库"，而不是全灭。
 * 这条规则替代了原来"9 个 else if + activeView local state"的手工同步。
 */
export function railHighlightFor(id: ViewMode): ViewMode {
  const def = VIEW_REGISTRY[id];
  if (def.rail) return id;
  return RAIL_VIEW_FOR_PANEL[def.sidebar];
}

/** 某个分组下的 Rail 徽章，已按默认顺序排好。 */
export function railViews(group: ViewRailDefinition["group"]): Array<ViewDefinition & { rail: ViewRailDefinition }> {
  return (Object.values(VIEW_REGISTRY) as ViewDefinition[])
    .filter((def): def is ViewDefinition & { rail: ViewRailDefinition } => def.rail?.group === group)
    .sort((a, b) => a.rail.order - b.rail.order);
}

/**
 * 插件徽章是否可见：内置插件启停 + 工作区 feature flag 双条件。
 * 门控逻辑只有这一份（Rail 渲染、插件折叠菜单、右键添加徽章三处共用）。
 *
 * 语义照抄原 `NavRailDesktop.isPluginNavVisible`，**不要改成 fail-closed**：
 * `features` 未就绪（null）时是"先显示"，否则启动瞬间徽章会闪一下消失。
 */
export function isRailViewVisible(def: ViewDefinition, features: WorkspaceFeatures | null): boolean {
  const gate = def.rail?.featureGate;
  if (!gate) return true;
  if (!isBuiltinPluginEnabled(gate.pluginId)) return false;
  if (features && features[gate.workspaceFeature] === false) return false;
  return true;
}
