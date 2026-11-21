/**
 * i18n 治理的**范围**定义（与"判据"分开：判据在 uiChineseScan.ts）。
 *
 * 移动端本期不参与 —— 产品已定"桌面端全部收口后再统一移植"。现在动移动端等于做两遍，
 * 而且移动端复用桌面组件时 key 设计还要跟着改。所以：
 *   - 不统计进台账，也不算欠账；
 *   - 护栏不检查，agent 不要接这些文件的活。
 *
 * 等桌面端收口（基线归零）后，把这里的规则删掉、按目录补 key 即可——那时是纯移植，
 * 不会再有"边改边设计"的冲突。
 */
// 覆盖三类命名：MobileXxx.tsx（移动端组件）、XxxMobile.tsx（如 NavRailMobile）、
// mobileXxx.ts（移动端运行时）；`mobile/` 目录整目录排除。
const MOBILE_PATH = /(^|\/)(mobile|Mobile)[^/]*\.[cm]?[tj]sx?$|(^|\/)[^/]*Mobile[^/]*\.[cm]?[tj]sx?$|(^|\/)mobile\//i;

/** 是否在 i18n 治理范围之外（当前只有移动端）。 */
export function isOutOfI18nScope(relativePath: string): boolean {
  return MOBILE_PATH.test(relativePath.replaceAll("\\", "/"));
}
