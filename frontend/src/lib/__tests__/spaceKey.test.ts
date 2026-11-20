import { beforeEach, describe, expect, it, vi } from "vitest";

const identity = vi.hoisted(() => ({ username: null as string | null }));

vi.mock("@/lib/meCache", () => ({
  getCachedMe: () => (identity.username ? { id: "uid-1", username: identity.username } : null),
}));

import { fromSpaceSegment, LEGACY_PERSONAL_SPACE, toSpaceSegment } from "../spaceKey";

describe("spaceKey：空间 URL 段（用户名）与内部空间 ID 的换算", () => {
  beforeEach(() => {
    identity.username = null;
  });

  it("身份未就绪时个人空间暂时落回内部字面量（不让导航返回 null）", () => {
    expect(toSpaceSegment(LEGACY_PERSONAL_SPACE)).toBe(LEGACY_PERSONAL_SPACE);
    expect(fromSpaceSegment(LEGACY_PERSONAL_SPACE)).toBe(LEGACY_PERSONAL_SPACE);
  });

  it("用户名就绪后个人空间映射为 username", () => {
    identity.username = "admin";
    expect(toSpaceSegment(LEGACY_PERSONAL_SPACE)).toBe("admin");
  });

  it("团队空间 ID 原样返回", () => {
    identity.username = "admin";
    expect(toSpaceSegment("workspace-uuid")).toBe("workspace-uuid");
  });

  it("fromSpaceSegment：非 uuid 段一律归个人空间（身份未就绪也不把 username 当 workspaceId）", () => {
    // 身份未就绪：meCache 为空，也必须把 username 段归一到 personal，否则后端 403。
    expect(fromSpaceSegment("admin")).toBe(LEGACY_PERSONAL_SPACE);
    identity.username = "admin";
    expect(fromSpaceSegment(null)).toBeNull();
    expect(fromSpaceSegment("")).toBeNull();
    expect(fromSpaceSegment(LEGACY_PERSONAL_SPACE)).toBe(LEGACY_PERSONAL_SPACE);
    expect(fromSpaceSegment("admin")).toBe(LEGACY_PERSONAL_SPACE);
  });

  it("团队空间（uuid）段原样返回", () => {
    const WS = "0f0e4c1a-1111-4222-8333-444455556666";
    expect(fromSpaceSegment(WS)).toBe(WS);
  });
});
