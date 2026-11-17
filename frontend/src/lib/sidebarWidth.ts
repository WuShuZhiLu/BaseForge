/**
 * 侧栏宽度的唯一真相源（DESIGN-AUDIT 2.9）。
 *
 * 背景：此前有两套并存实现——`SidebarDesktop` 内部 local state（`baseforge-next-sidebar-width`，上限 420）
 * 与 `App.tsx` 的 `SidebarResizeHandle`（AppContext + `baseforge-sidebar-width`，上限 480）。
 * 前者真正决定 `aside` 宽度，后者没有任何元素使用，于是「拖 App.tsx 的把手侧栏纹丝不动，
 * 只把 SearchCenter 的搜索框偏移改错，且错位值写进 localStorage 刷新后仍在」。
 *
 * 现在收口为：**AppContext 一套 + 一个把手（App.tsx）**。本模块集中三件事，避免再次散落：
 * 1. 宽度上下限（min 200 / max 420 / default 260）；
 * 2. 存储 key（唯一 key + 仅用于迁移的旧 key）；
 * 3. 读取与一次性迁移策略（含 clamp 语义）。
 */

export const SIDEBAR_DEFAULT_WIDTH = 260;
export const SIDEBAR_MIN_WIDTH = 200;
/** 上限 420：主区编辑是核心价值，少占 60px（产品拍板，不取 480）。 */
export const SIDEBAR_MAX_WIDTH = 420;

/** 侧栏宽度唯一存储 key。 */
export const SIDEBAR_WIDTH_STORAGE_KEY = "baseforge-sidebar-width";
/** 2.9 之前 `SidebarDesktop` 自带那套 local state 用过的 key，只用于迁移，迁完即删。 */
export const LEGACY_SIDEBAR_WIDTH_STORAGE_KEY = "baseforge-next-sidebar-width";

/** localStorage 的最小子集，便于单测注入假存储。 */
export type SidebarWidthStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function clampSidebarWidth(width: number): number {
  return Math.max(SIDEBAR_MIN_WIDTH, Math.min(SIDEBAR_MAX_WIDTH, width));
}

/**
 * 读取侧栏宽度，顺带完成旧 key 的一次性迁移。只在 AppContext 初始化时调用一次。
 *
 * 两个容易踩的点，都按"用户少受影响"优先处理：
 * - **主 key 也要 clamp**：旧上限是 480，历史值可能是 460。若判为"非法"回落到默认 260，
 *   这些用户的侧栏会一次跳掉 200px；clamp 到 420 只是变窄 60px。
 * - **旧 key 一律清除**：即使数值非法也删掉，不留残值给下一个人误读。
 */
export function readSavedSidebarWidth(storage: SidebarWidthStorage): number {
  try {
    // 旧 key 无论能否用上都先清掉：它已是死数据，留着就是"两套真相"的种子。
    const legacyRaw = storage.getItem(LEGACY_SIDEBAR_WIDTH_STORAGE_KEY);
    const legacy = Number(legacyRaw);
    if (legacyRaw !== null) storage.removeItem(LEGACY_SIDEBAR_WIDTH_STORAGE_KEY);

    const saved = Number(storage.getItem(SIDEBAR_WIDTH_STORAGE_KEY));
    if (Number.isFinite(saved) && saved > 0) {
      const clamped = clampSidebarWidth(saved);
      if (clamped !== saved) storage.setItem(SIDEBAR_WIDTH_STORAGE_KEY, String(clamped));
      return clamped;
    }

    if (Number.isFinite(legacy) && legacy > 0) {
      const clamped = clampSidebarWidth(legacy);
      storage.setItem(SIDEBAR_WIDTH_STORAGE_KEY, String(clamped));
      return clamped;
    }
  } catch {
    // localStorage 不可用（隐私模式 / 配额满）时按默认宽度走，不影响渲染。
  }
  return SIDEBAR_DEFAULT_WIDTH;
}
