import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import {
  LEGACY_SIDEBAR_WIDTH_STORAGE_KEY,
  SIDEBAR_DEFAULT_WIDTH,
  SIDEBAR_MAX_WIDTH,
  SIDEBAR_MIN_WIDTH,
  SIDEBAR_WIDTH_STORAGE_KEY,
  type SidebarWidthStorage,
  clampSidebarWidth,
  readSavedSidebarWidth,
} from "@/lib/sidebarWidth";

/**
 * 侧栏宽度「单一真相源」护栏（DESIGN-AUDIT 2.9）。
 *
 * 收敛前的实际后果不是"两个把手重叠"，而是：
 * 拖 App.tsx 的把手 → 侧栏宽度纹丝不动（没有任何元素用那个值），
 * 唯一效果是把 SearchCenter 的搜索框偏移改错，且错位值写进 localStorage 刷新后仍在。
 *
 * 所以这里盯两件事：
 * 1. 存储 key 只能出现在 `lib/sidebarWidth.ts` —— 谁再写一份，就会再长出第二套真相；
 * 2. `SidebarDesktop` 不得再自己持有宽度 state 或自带把手，宽度必须来自 AppContext。
 */

const SRC = path.resolve(__dirname, "../../");
const HOME_FILE = path.join(SRC, "lib/sidebarWidth.ts");

function collectSource(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === "__tests__") continue;
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) collectSource(full, out);
    else if (/\.tsx?$/.test(entry) && !/\.test\.tsx?$/.test(entry)) out.push(full);
  }
  return out;
}

/** 剥注释：本模块的注释里就写着旧 key 的名字，不剥会自打自脸。 */
function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .filter((line) => !/^\s*\/\//.test(line))
    .join("\n");
}

function scan(pattern: RegExp, options: { skipHome?: boolean } = {}): string[] {
  const hits: string[] = [];
  for (const file of collectSource(SRC)) {
    if (options.skipHome !== false && file === HOME_FILE) continue;
    const lines = stripComments(readFileSync(file, "utf8")).split("\n");
    lines.forEach((line, index) => {
      if (pattern.test(line)) {
        hits.push(`${path.relative(SRC, file).replace(/\\/g, "/")}:${index + 1}  ${line.trim()}`);
      }
    });
  }
  return hits;
}

function createFakeStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  const storage: SidebarWidthStorage & { dump: () => Record<string, string> } = {
    getItem: (key: string) => (map.has(key) ? map.get(key)! : null),
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
    dump: () => Object.fromEntries(map),
  };
  return storage;
}

describe("侧栏宽度的单一真相源（源码层面）", () => {
  it("当前 key 只能定义在 lib/sidebarWidth.ts", () => {
    const hits = scan(/['"]baseforge-sidebar-width['"]/);
    expect(hits, `改用 @/lib/sidebarWidth 的 SIDEBAR_WIDTH_STORAGE_KEY：\n${hits.join("\n")}`).toEqual([]);
  });

  it("旧 key 只能在 lib/sidebarWidth.ts 出现（迁移用）", () => {
    const hits = scan(/['"]baseforge-next-sidebar-width['"]/);
    expect(hits, `旧 key 只允许出现在迁移入口，其余一律用 state.sidebarWidth：\n${hits.join("\n")}`).toEqual([]);
  });

  it("SidebarDesktop 不再持有宽度 state，也不再有第二个把手", () => {
    const source = stripComments(readFileSync(path.join(SRC, "components/SidebarDesktop.tsx"), "utf8"));
    expect(source).not.toMatch(/setSidebarWidth/);
    expect(source).not.toMatch(/role="separator"/);
    // 宽度必须是 AppContext 的值 -> aside 的 width
    expect(source).toMatch(/const sidebarWidth = state\.sidebarWidth/);
    expect(source).toMatch(/style=\{\{ width: sidebarWidth \}\}/);
  });

  it("上限是 420（产品拍板，不取 480）", () => {
    expect(SIDEBAR_MAX_WIDTH).toBe(420);
    expect(SIDEBAR_MIN_WIDTH).toBe(200);
    expect(SIDEBAR_DEFAULT_WIDTH).toBe(260);
  });

  it("clamp 语义：拖拽与 SET_SIDEBAR_WIDTH 共用同一套边界", () => {
    expect(clampSidebarWidth(500)).toBe(420);
    expect(clampSidebarWidth(100)).toBe(200);
    expect(clampSidebarWidth(300)).toBe(300);
  });
});

describe("侧栏宽度读取与旧 key 迁移", () => {
  it("空存储回默认宽度，且不写入垃圾 key", () => {
    const storage = createFakeStorage();
    expect(readSavedSidebarWidth(storage)).toBe(SIDEBAR_DEFAULT_WIDTH);
    expect(storage.dump()).toEqual({});
  });

  it("主 key 在范围内直接使用", () => {
    const storage = createFakeStorage({ [SIDEBAR_WIDTH_STORAGE_KEY]: "340" });
    expect(readSavedSidebarWidth(storage)).toBe(340);
  });

  it("主 key 遗留超限值（旧上限 480 写入的 460）压到 420，而不是丢弃回默认", () => {
    const storage = createFakeStorage({ [SIDEBAR_WIDTH_STORAGE_KEY]: "460" });
    expect(readSavedSidebarWidth(storage)).toBe(420);
    expect(storage.getItem(SIDEBAR_WIDTH_STORAGE_KEY)).toBe("420");
  });

  it("主 key 缺失时把旧 key 迁入并清除旧 key", () => {
    const storage = createFakeStorage({ [LEGACY_SIDEBAR_WIDTH_STORAGE_KEY]: "380" });
    expect(readSavedSidebarWidth(storage)).toBe(380);
    expect(storage.getItem(SIDEBAR_WIDTH_STORAGE_KEY)).toBe("380");
    expect(storage.getItem(LEGACY_SIDEBAR_WIDTH_STORAGE_KEY)).toBeNull();
  });

  it("旧 key 超过 420 时迁移值被压到上限", () => {
    const storage = createFakeStorage({ [LEGACY_SIDEBAR_WIDTH_STORAGE_KEY]: "480" });
    expect(readSavedSidebarWidth(storage)).toBe(420);
    expect(storage.getItem(SIDEBAR_WIDTH_STORAGE_KEY)).toBe("420");
  });

  it("旧 key 非法：回默认，但旧 key 必须被清掉", () => {
    const storage = createFakeStorage({ [LEGACY_SIDEBAR_WIDTH_STORAGE_KEY]: "abc" });
    expect(readSavedSidebarWidth(storage)).toBe(SIDEBAR_DEFAULT_WIDTH);
    expect(storage.dump()).toEqual({});
  });

  it("主 key 与旧 key 同时存在：以主 key 为准，旧 key 仍然清掉", () => {
    const storage = createFakeStorage({
      [SIDEBAR_WIDTH_STORAGE_KEY]: "300",
      [LEGACY_SIDEBAR_WIDTH_STORAGE_KEY]: "400",
    });
    expect(readSavedSidebarWidth(storage)).toBe(300);
    expect(storage.getItem(LEGACY_SIDEBAR_WIDTH_STORAGE_KEY)).toBeNull();
  });

  it("存储抛错时降级为默认宽度，不抛给渲染层", () => {
    const broken: SidebarWidthStorage = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
      removeItem: () => {
        throw new Error("blocked");
      },
    };
    expect(readSavedSidebarWidth(broken)).toBe(SIDEBAR_DEFAULT_WIDTH);
  });
});
