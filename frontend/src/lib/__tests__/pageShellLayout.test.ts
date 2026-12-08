import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { PAGE_VIEW_SHELL_CLASS } from "@/lib/pageShellLayout";
import { PAGE_VIEW_MODES } from "@/lib/pageViewModes";
import { VIEW_REGISTRY } from "@/lib/viewRegistry";
import type { ViewMode } from "@/types";

/**
 * S4 把 11 处单页外壳的 5 种漂移写法收敛成一个常量，代价是"一处改动影响 11 个页面"。
 * 这两条测试是那份代价的护栏：常量本身必须保留四条 Flexbox 不变式；而
 * `PAGE_VIEW_MODES`（运行时清单，进首屏 chunk）必须与注册表里的 `shell` 完全等价。
 */
describe("page shell layout", () => {
  it("保留四条不变式：撑满 / 可横向收缩 / 可纵向收缩 / 不外溢", () => {
    const classes = PAGE_VIEW_SHELL_CLASS.split(/\s+/);
    expect(classes).toContain("flex-1");
    expect(classes).toContain("min-w-0");
    expect(classes).toContain("min-h-0");
    expect(classes).toContain("overflow-hidden");
    expect(classes).toContain("flex-col");
    expect(classes).toContain("flex");
  });

  it("PAGE_VIEW_MODES 与注册表 shell === \"page\" 双向等价（多一个少一个都红）", () => {
    const registryPageViews = (Object.keys(VIEW_REGISTRY) as ViewMode[])
      .filter((id) => VIEW_REGISTRY[id].shell === "page")
      .sort();
    expect([...PAGE_VIEW_MODES].sort()).toEqual(registryPageViews);
  });

  it("清单里没有重复项", () => {
    expect(new Set(PAGE_VIEW_MODES).size).toBe(PAGE_VIEW_MODES.length);
  });

  it("App 不再自己拼主区外壳类名，外壳只剩 MainViewHost 一处", () => {
    // 剥掉注释再扫：文档注释里会引用 `<MobileTopBar />` 来说明"只挂一次"，那不是代码。
    const read = (p: string) =>
      readFileSync(path.resolve(__dirname, p), "utf8")
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/^\s*\/\/.*$/gm, "");
    const app = read("../../App.tsx");
    // 主区已委托给 MainViewHost：App 里不该再出现主区外壳类名或重复的移动端顶栏
    expect(app).not.toContain("flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden");
    expect(app).not.toContain("<MobileTopBar />");
    expect(app).toContain("<MainViewHost />");
    // 移动端整屏外壳已迁到 MobileRoot（底部 Tab + 内页栈），MainViewHost 只负责
    // 桌面主区与移动端分流；两者各自保留唯一一份外壳入口。
    const host = read("../../components/MainViewHost.tsx");
    expect(host).toContain("PAGE_VIEW_SHELL_CLASS");
    expect(host).toContain("<MobileRoot />");
    const mobileRoot = read("../../components/mobile/MobileRoot.tsx");
    expect(mobileRoot.match(/<MobileTabBar \/>/g) ?? []).toHaveLength(1);
  });
});
