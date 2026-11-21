import { afterEach, beforeEach, describe, expect, it } from "vitest";
import i18n from "@/i18n";
import {
  CORE_ERROR_CODES,
  bindErrorTranslator,
  describeError,
  hasErrorText,
  isEnglishUi,
  resolveErrorMessage,
  type ErrorTranslator,
} from "@/lib/errorMessages";

/**
 * 唯一错误入口的判定表（I18N-GOVERNANCE 2.2）。
 *
 * 这里锁的是四条分支，缺一条就会在某个界面把中文兜给英文用户：
 *   code 有译文 → 译文；中文界面 → 后端原文；英文界面 + 纯英文原文 → 透传；
 *   英文界面 + 中文原文 / 无原文 → generic（+ requestId）。
 */
describe("errorMessages", () => {
  const original = i18n.language;

  // 应用里由 i18n/index.ts 绑定；单测显式绑定，避免依赖模块加载顺序
  beforeEach(() => {
    bindErrorTranslator(i18n as unknown as ErrorTranslator);
  });

  afterEach(async () => {
    await i18n.changeLanguage(original);
  });

  it("code 有译文时优先用译文，不看后端 message", async () => {
    await i18n.changeLanguage("en");
    expect(resolveErrorMessage({ code: "UNAUTHENTICATED", backendMessage: "未授权" })).toBe(
      i18n.t("errors.UNAUTHENTICATED"),
    );
  });

  it("中文界面回退后端原文（信息量最大）", async () => {
    await i18n.changeLanguage("zh-CN");
    expect(resolveErrorMessage({ code: "SOMETHING_UNMAPPED", backendMessage: "备份不存在" })).toBe("备份不存在");
  });

  it("英文界面绝不留中文：未映射 code + 中文原文 → 通用英文 + requestId", async () => {
    await i18n.changeLanguage("en");
    const text = resolveErrorMessage({
      code: "SOMETHING_UNMAPPED",
      backendMessage: "备份不存在",
      requestId: "req-42",
    });
    expect(text).toContain("req-42");
    expect(text).not.toMatch(/[\u3400-\u9fff]/u);
  });

  it("英文界面透传本身是英文的后端原文（不丢信息）", async () => {
    await i18n.changeLanguage("en");
    expect(resolveErrorMessage({ backendMessage: "Upstream gateway timeout" })).toBe("Upstream gateway timeout");
  });

  it("describeError 认得 HttpRequestError 的 code/requestId/backendMessage", async () => {
    await i18n.changeLanguage("en");
    const error = Object.assign(new Error("未授权"), { code: "FORBIDDEN", requestId: "req-7", status: 403 });
    expect(describeError(error)).toBe(i18n.t("errors.FORBIDDEN"));
  });

  it("语言切换即时生效（不在模块加载时求值）", async () => {
    await i18n.changeLanguage("en");
    expect(isEnglishUi()).toBe(true);
    const english = resolveErrorMessage({ backendMessage: "中文原文" });
    await i18n.changeLanguage("zh-CN");
    expect(isEnglishUi()).toBe(false);
    expect(resolveErrorMessage({ backendMessage: "中文原文" })).toBe("中文原文");
    expect(english).not.toBe("中文原文");
  });

  it("CORE_ERROR_CODES 里每个 code 都有中英两份译文，且英文不含中文", async () => {
    for (const code of CORE_ERROR_CODES) {
      expect(hasErrorText(code), `${code} 缺中文译文`).toBe(true);
      await i18n.changeLanguage("en");
      const english = i18n.t(`errors.${code}`) as string;
      expect(english, `${code} 英文译文不应等于 key`).not.toBe(`errors.${code}`);
      expect(english, `${code} 英文译文含中文`).not.toMatch(/[\u3400-\u9fff]/u);
      await i18n.changeLanguage("zh-CN");
      expect((i18n.t(`errors.${code}`) as string)).toMatch(/[\u3400-\u9fff]/u);
    }
  });

  it("hasErrorText 只对已建译文的 code 为真", () => {
    expect(hasErrorText("UNAUTHENTICATED")).toBe(true);
    expect(hasErrorText("NO_SUCH_CODE_XYZ")).toBe(false);
    expect(hasErrorText(null)).toBe(false);
  });
});
