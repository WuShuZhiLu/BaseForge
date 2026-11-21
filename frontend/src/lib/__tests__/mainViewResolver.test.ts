import { describe, expect, it } from "vitest";

import { HOME_ROUTE, type AppRoute } from "@/lib/appRoute";
import { resolveMainScreen } from "@/lib/mainViewResolver";
import { PAGE_VIEW_MODES, isPageViewMode } from "@/lib/pageViewModes";
import type { ViewMode } from "@/types";

const ALL_VIEW_MODES: ViewMode[] = [
  "notebook", "favorites", "trash", "all", "search", "tag",
  "tasks", "mindmaps", "files", "shares", "issues", "projects", "plugins",
];

function route(overrides: Partial<AppRoute> = {}): AppRoute {
  return { ...HOME_ROUTE, ...overrides } as AppRoute;
}

function resolve(patch: {
  route?: AppRoute;
  viewMode?: ViewMode;
  hasActiveNote?: boolean;
  noteLoadError?: { noteId: string; status?: number } | null;
} = {}) {
  return resolveMainScreen({
    route: patch.route ?? route(),
    viewMode: patch.viewMode ?? "all",
    hasActiveNote: patch.hasActiveNote ?? false,
    noteLoadError: patch.noteLoadError ?? null,
  });
}

describe("resolveMainScreen", () => {
  it("把 8 个有独立页面的视图送到 page 屏，其余 5 个落笔记工作区", () => {
    for (const viewMode of ALL_VIEW_MODES) {
      const screen = resolve({ viewMode });
      if (isPageViewMode(viewMode)) {
        expect(screen, `${viewMode} 应有独立页面`).toEqual({ screen: "page", view: viewMode });
      } else {
        expect(screen, `${viewMode} 应落笔记工作区`).toEqual({ screen: "note-workspace" });
      }
    }
    // 清单本身也要对：多一个少一个都会让上面这段"自己验证自己"
    expect([...PAGE_VIEW_MODES].sort()).toEqual(
      ["files", "issues", "mindmaps", "plugins", "projects", "shares", "tasks", "trash"],
    );
  });

  it("表格路由在「未打开别的文档且停在默认视图」时占满主区", () => {
    const screen = resolve({
      route: route({ kind: "sheet", sheetId: "sheet-1", url: "/sheets/sheet-1" }),
      viewMode: "all",
      hasActiveNote: false,
    });
    expect(screen).toEqual({ screen: "sheet", sheetId: "sheet-1" });
  });

  it("表格路由不抢主区：已打开别的文档，或已切到其它视图", () => {
    const sheetRoute = route({ kind: "sheet", sheetId: "sheet-1", url: "/sheets/sheet-1" });
    // 点知识树里的另一篇笔记 → 编辑器优先，不被 /sheets/:id 锁死
    expect(resolve({ route: sheetRoute, viewMode: "all", hasActiveNote: true }))
      .toEqual({ screen: "note-workspace" });
    // 切到文件模块 → 文件页优先
    expect(resolve({ route: sheetRoute, viewMode: "files", hasActiveNote: false }))
      .toEqual({ screen: "page", view: "files" });
  });

  it("单页视图优先于路由判定（切走模块后，残留的失败笔记不该把用户弹到状态页）", () => {
    const failedNote = route({ kind: "note", noteId: "n1", url: "/notes/n1" });
    expect(resolve({
      route: failedNote,
      viewMode: "files",
      noteLoadError: { noteId: "n1", status: 404 },
    })).toEqual({ screen: "page", view: "files" });
  });

  it("文档打不开时给状态页并带出状态码", () => {
    expect(resolve({
      route: route({ kind: "note", noteId: "n1", url: "/notes/n1" }),
      viewMode: "notebook",
      noteLoadError: { noteId: "n1", status: 403 },
    })).toEqual({ screen: "note-unavailable", status: 403 });
  });

  it("库概览走 kb 屏，状态码/库 id 都从路由取", () => {
    expect(resolve({
      route: route({ kind: "kb", space: "personal", kbId: "kb-9", url: "/kb/personal/kb-9" }),
      viewMode: "all",
    })).toEqual({ screen: "kb", kbId: "kb-9" });
  });

  it("没有 noteLoadError 的笔记路由落笔记工作区", () => {
    expect(resolve({
      route: route({ kind: "note", noteId: "n1", url: "/notes/n1" }),
      viewMode: "notebook",
    })).toEqual({ screen: "note-workspace" });
  });
});
