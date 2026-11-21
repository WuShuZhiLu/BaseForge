import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const read = (relative: string) =>
  readFileSync(path.resolve(__dirname, relative), "utf8")
    // 剥注释再扫：文档注释里会引用被删掉的标识符来说明"为什么删"，那不是代码
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");

const sidebar = read("../../components/SidebarDesktop.tsx");

/**
 * S5b 的护栏：把 5 个侧栏面板从 4263 行主组件里拆出去之后，防止三件事回潮——
 * ① 主文件又长回去；② 面板重新在主文件里内联；③ 拆面板时清掉的死状态被人"恢复"。
 */
describe("sidebar panel split (2.1 S5b)", () => {
  it("SidebarDesktop 行数不超过 3200（S5b 落地时 3114，拆分前 4263）", () => {
    const lines = sidebar.split("\n").length;
    expect(lines).toBeLessThanOrEqual(3200);
  });

  it("5 个面板都通过独立组件挂载，而不是在主文件里内联 JSX", () => {
    for (const [view, component] of [
      ["trash", "TrashSidePanel"],
      ["files", "FilesSidePanel"],
      ["plugins", "PluginsSidePanel"],
      ["projects", "ProjectsSidePanel"],
      ["shares", "SharesSidePanel"],
    ] as const) {
      expect(sidebar, `${view} 面板应挂组件`).toContain(`<${component} />`);
      expect(sidebar, `${view} 面板应受 sidebarView 控制`).toContain(`sidebarView === "${view}"`);
      const file = read(`../../components/sidebar/${component}.tsx`);
      expect(file, `${component} 应有默认导出`).toContain(`export default function ${component}`);
    }
  });

  it("拆分时清掉的死状态不得复活", () => {
    // fileItems：曾经每进一次文件面板就拉 100 条，但没有一处渲染它
    expect(sidebar).not.toContain("fileItems");
    // uploadOpen：setUploadOpen(true) 全仓不存在，侧栏那个上传对话框永远打不开
    expect(sidebar).not.toContain("uploadOpen");
    // builtinDisabled：读出来、挂了监听更新，但从未被读
    expect(sidebar).not.toContain("builtinDisabled");
  });

  it("面板不得自己判断显隐（显隐只由外壳的 sidebarView 决定）", () => {
    // 只有插件面板例外：它读 viewMode 是为了"点一下把主区切到插件"，不是判断显隐
    for (const component of ["TrashSidePanel", "FilesSidePanel", "ProjectsSidePanel", "SharesSidePanel"]) {
      const file = read(`../../components/sidebar/${component}.tsx`);
      expect(file, `${component} 不该读 viewMode`).not.toContain("state.viewMode");
      expect(file, `${component} 不该读 sidebarPanelFor`).not.toContain("sidebarPanelFor");
    }
  });
});
