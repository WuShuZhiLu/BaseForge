/**
 * 用户头像 URL 生成。
 *
 * 后端 users.avatarUrl 存的是带 `?v=<ms>` 的版本化路径，但没有 token，
 * 直接当 <img src> 会 401。这里统一转成 avatar-file 地址。
 */
import { api } from "@/lib/api";

/** 从后端存的 avatarUrl 中取版本号（`?v=`），无则 null */
export function avatarVersionOf(avatarUrl: string | null | undefined): string | null {
  if (!avatarUrl) return null;
  const match = /[?&]v=([^&]+)/.exec(avatarUrl);
  return match ? decodeURIComponent(match[1]) : null;
}

/**
 * 用户头像的可用 src：无 userId 或后端无头像时返回 null（避免无谓的 404 请求）。
 */
export function userAvatarSrc(
  userId: string | null | undefined,
  avatarUrl: string | null | undefined,
): string | null {
  if (!userId || !avatarUrl) return null;
  return api.avatarFileUrl(userId, avatarVersionOf(avatarUrl));
}
