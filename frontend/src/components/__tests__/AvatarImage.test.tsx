import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AvatarImage } from "@/components/ui/avatar-image";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

describe("AvatarImage", () => {
  let root: Root | null = null;
  let container: HTMLDivElement | null = null;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root?.unmount());
    container?.remove();
    root = null;
    container = null;
  });

  it("无 src 时不渲染 img，直接显示 fallback", () => {
    act(() => root!.render(<AvatarImage src={null} fallback="A" />));
    expect(container!.querySelector("img")).toBeNull();
    expect(container!.textContent).toBe("A");
  });

  it("加载失败后 img 消失并回退到 fallback", () => {
    act(() => root!.render(<AvatarImage src="/api/auth/avatar-file/u1?v=1" fallback="B" />));
    const img = container!.querySelector("img");
    expect(img).not.toBeNull();

    act(() => {
      img!.dispatchEvent(new Event("error", { bubbles: true }));
    });

    expect(container!.querySelector("img")).toBeNull();
    expect(container!.textContent).toBe("B");
  });
});
