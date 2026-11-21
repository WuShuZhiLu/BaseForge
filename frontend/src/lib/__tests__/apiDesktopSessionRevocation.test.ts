import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "@/lib/api";

describe("桌面端会话失效处理", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    localStorage.clear();
    delete (window as any).baseforgeDesktop;
  });

  it("收到 401 后先清除主进程本地认证缓存，避免刷新后重新注入失效 token", async () => {
    let finishClearLocalAuth!: () => void;
    const clearLocalAuth = vi.fn(() => new Promise<{ ok: boolean }>((resolve) => {
      finishClearLocalAuth = () => resolve({ ok: true });
    }));
    (window as any).baseforgeDesktop = {
      isDesktop: true,
      clearLocalAuth,
    };
    localStorage.setItem("baseforge-token", "expired-desktop-token");
    // jsdom 不实现真实页面导航；本用例只验证 reload 前的凭据清理时序。
    vi.spyOn(console, "error").mockImplementation(() => {});

    vi.stubGlobal("fetch", vi.fn(async () => new Response(
      JSON.stringify({ error: "Token 无效或已过期", code: "TOKEN_INVALID" }),
      {
        status: 401,
        headers: { "Content-Type": "application/json" },
      },
    )));

    let requestSettled = false;
    const requestResult = api.getMe().then(
      (value) => ({ value, error: null }),
      (error: Error) => ({ value: null, error }),
    );
    void requestResult.then(() => { requestSettled = true; });

    await vi.waitFor(() => expect(clearLocalAuth).toHaveBeenCalledTimes(1));
    await Promise.resolve();
    expect(requestSettled).toBe(false);

    finishClearLocalAuth();
    const result = await requestResult;

    // 文案已走 errorMessages 映射（英文界面不出现中文），这里断言稳定的 code 与后端原文，
    // 不再锁死某个语言的展示文案。
    expect(result.error).toMatchObject({ code: "TOKEN_INVALID", backendMessage: "Token 无效或已过期" });
    expect(localStorage.getItem("baseforge-token")).toBeNull();
  });

  it("匿名请求收到 401 时不触发会话清理和页面刷新链路", async () => {
    const clearLocalAuth = vi.fn(async () => ({ ok: true }));
    (window as any).baseforgeDesktop = {
      isDesktop: true,
      clearLocalAuth,
    };
    vi.stubGlobal("fetch", vi.fn(async () => new Response(
      JSON.stringify({ error: "未授权", code: "UNAUTHENTICATED" }),
      {
        status: 401,
        headers: { "Content-Type": "application/json" },
      },
    )));

    await expect(api.getMe()).rejects.toMatchObject({ code: "UNAUTHENTICATED", backendMessage: "未授权" });

    expect(clearLocalAuth).not.toHaveBeenCalled();
    expect(localStorage.getItem("baseforge-token")).toBeNull();
  });
});
