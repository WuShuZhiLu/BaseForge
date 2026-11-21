/**
 * 测试环境统一初始化 i18n 并锁定中文（vitest setupFiles）。
 *
 * 为什么需要：组件通过 `react-i18next` 的 useTranslation 取文案，而 i18n 实例是在
 * `main.tsx` 里 import `@/i18n` 才初始化的。测试不加载 main.tsx，于是 t(...) 直接回显 key，断言中文文案的测试全部失败——每接一个组件就要改一批测试。
 *
 * 做法：
 *   1. 先把检测器读的 storage key 设成 zh-CN（jsdom 的 navigator 是 en-US）；
 *   2. 再 import `@/i18n` 完成初始化。
 * 对 `vi.mock("react-i18next")` 的测试做兜底：初始化失败不影响该测试继续跑
 * （它们本来就用 mock 的 t，断言的是 key）。
 */
// 部分套件（src/lib/encryptedNotes/*）标了 `@vitest-environment node`，没有 localStorage，
// 也不渲染 UI —— 这类文件跳过初始化即可，不影响它们的断言。
if (typeof localStorage !== "undefined") {
  localStorage.setItem("i18nextLng", "zh-CN");

  try {
    const { default: i18n } = await import("@/i18n");
    await i18n.changeLanguage("zh-CN");
  } catch (error) {
    // 该测试文件 mock 了 react-i18next，真实实例初始化会失败——属于预期，忽略即可
    void error;
  }
}
