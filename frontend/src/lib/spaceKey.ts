import { getCachedMe } from "./meCache";

/**
 * 空间 URL 段的编码/解码。
 *
 * 个人空间在内部状态（localStorage workspaceId、后端过滤）里仍是字面量
 * "personal"；而 URL 里用当前登录用户的 username（账号唯一），便于阅读与
 * 区分多账号。两层之间的换算只在这里做，避免各调用点各拼一套。
 */

/** 内部个人空间字面量（URL 里不再出现）。 */
export const LEGACY_PERSONAL_SPACE = "personal";

/** 团队空间的内部 id 是 uuid；URL 里非 uuid 的空间段只可能是用户名。 */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 当前登录用户名；身份未就绪时返回 null（写侧暂时落回内部字面量，登录后由 reconcile 补正）。 */
export function currentSpaceName(): string | null {
  const cached = getCachedMe();
  const username = cached?.username?.trim();
  return username ? username : null;
}

/** 内部空间 ID → URL 段：个人空间用 username；团队空间仍是 workspace id。 */
export function toSpaceSegment(workspaceId: string): string {
  if (workspaceId !== LEGACY_PERSONAL_SPACE) return workspaceId;
  return currentSpaceName() ?? LEGACY_PERSONAL_SPACE;
}

/**
 * URL 段 → 内部空间 ID。
 *
 * 团队空间 id 是 uuid，所以**非 uuid 的空间段一律视为个人空间**——不能依赖
 * 身份缓存已就绪：首帧 meCache 为空时若把 username 当 workspaceId 传后端，
 * 会直接 403（notebooks/notes/tags 全空）。
 */
export function fromSpaceSegment(segment: string | null | undefined): string | null {
  if (!segment) return null;
  if (segment === LEGACY_PERSONAL_SPACE) return LEGACY_PERSONAL_SPACE;
  if (!UUID_RE.test(segment)) return LEGACY_PERSONAL_SPACE;
  return segment;
}
