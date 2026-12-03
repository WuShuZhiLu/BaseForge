import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MainPaneFallback, WorkspaceShellFallback } from "@/components/ChunkFallback";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** 与组件内 SKELETON_DELAY_MS 保持一致；改动那边必须同步这里。 */
const DELAY_MS = 140;

describe("ChunkFallback", () => {
  let container: HTMLDivElement;
  let root: Root | null = null;

  beforeEach(() => {
    vi.useFakeTimers();
    container = document.createElement("div");
    document.body.appendChild(container);
  });

  afterEach(() => {
    if (root) act(() => root?.unmount());
    root = null;
    document.body.innerHTML = "";
    vi.useRealTimers();
  });

  function render(node: React.ReactNode) {
    act(() => {
      root = createRoot(container);
      root.render(node);
    });
  }

  function elapse(ms: number) {
    act(() => {
      vi.advanceTimersByTime(ms);
    });
  }

  it("renders nothing before the delay so cached chunks never flash", () => {
    render(<MainPaneFallback />);

    expect(container.innerHTML).toBe("");
    elapse(DELAY_MS - 1);
    expect(container.innerHTML).toBe("");
  });

  it("paints the main-pane skeleton once the delay has elapsed", () => {
    render(<MainPaneFallback />);
    elapse(DELAY_MS);

    const shell = container.firstElementChild as HTMLElement;
    expect(shell).not.toBeNull();
    expect(shell.getAttribute("aria-busy")).toBe("true");
    // 必须自己吃掉剩余宽度，否则 chunk 到位时会触发一次主区重排
    expect(shell.className).toContain("flex-1");
    expect(shell.className).toContain("min-w-0");
  });

  it("lays out the workspace skeleton in the same three columns as AppLayout", () => {
    render(<WorkspaceShellFallback />);
    elapse(DELAY_MS);

    const shell = container.firstElementChild as HTMLElement;
    expect(shell.className).toContain("h-[100dvh]");
    expect(shell.className).toContain("w-screen");

    const [rail, sidebar, main] = Array.from(shell.children) as HTMLElement[];
    expect(rail.className).toContain("w-12");
    expect(sidebar.className).toContain("w-[260px]");
    expect(main.className).toContain("flex-1");
  });

  it("hides decorative blocks from assistive tech", () => {
    render(<WorkspaceShellFallback />);
    elapse(DELAY_MS);

    const shell = container.firstElementChild as HTMLElement;
    // 外层只声明忙碌，不朗读中间那堆灰块
    expect(shell.getAttribute("aria-busy")).toBe("true");
    for (const child of Array.from(shell.children) as HTMLElement[]) {
      expect(child.getAttribute("aria-hidden")).toBe("true");
    }
  });

  it("cancels the pending timer when unmounted early", () => {
    render(<MainPaneFallback />);
    act(() => root?.unmount());
    root = null;

    // 卸载后再推进时间：若 cleanup 漏了，会 setState on unmounted 并留下游离 DOM
    elapse(DELAY_MS * 2);
    expect(container.innerHTML).toBe("");
  });
});
