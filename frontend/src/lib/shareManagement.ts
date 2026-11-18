import i18n from "i18next";

import type {
  ShareEffectiveStatus,
  ShareManagementItem,
  ShareManagementResponse,
  SharePermission,
} from "@/types";

const EMPTY_SHARE_STATS = {
  total: 0,
  active: 0,
  disabled: 0,
  expired: 0,
  exhausted: 0,
};

function deriveShareStatus(item: Partial<ShareManagementItem>): ShareEffectiveStatus {
  if (item.effectiveStatus) return item.effectiveStatus;
  if (!item.isActive) return "disabled";
  if (item.expiresAt && new Date(item.expiresAt).getTime() <= Date.now()) return "expired";
  if (item.maxViews != null && (item.viewCount || 0) >= item.maxViews) return "exhausted";
  return "active";
}

export function normalizeShareManagementResponse(
  value: unknown,
  fallbackPage = 1,
  fallbackPageSize = 20,
): ShareManagementResponse {
  const record = value && typeof value === "object" && !Array.isArray(value)
    ? value as Partial<ShareManagementResponse>
    : null;
  const rawItems = Array.isArray(value)
    ? value
    : Array.isArray(record?.items) ? record.items : [];
  const items = rawItems.filter((item): item is ShareManagementItem => !!item && typeof item === "object");
  const derivedStats = items.reduce((stats, item) => {
    stats.total += 1;
    stats[deriveShareStatus(item)] += 1;
    return stats;
  }, { ...EMPTY_SHARE_STATS });

  return {
    items,
    total: typeof record?.total === "number" ? record.total : items.length,
    page: typeof record?.page === "number" ? record.page : fallbackPage,
    pageSize: typeof record?.pageSize === "number" ? record.pageSize : fallbackPageSize,
    stats: record?.stats || derivedStats,
  };
}

export function sharePermissionLabel(permission: SharePermission): string {
  if (permission === "comment") return i18n.t("shareCenter.permission.comment");
  if (permission === "edit") return i18n.t("shareCenter.permission.edit");
  if (permission === "edit_auth") return i18n.t("shareCenter.permission.edit_auth");
  return i18n.t("shareCenter.permission.view");
}

export function shareStatusMeta(status: ShareEffectiveStatus): { label: string; className: string } {
  switch (status) {
    case "disabled":
      return { label: i18n.t("shareCenter.status.disabled"), className: "border-zinc-400/30 bg-zinc-500/10 text-zinc-600 dark:text-zinc-300" };
    case "expired":
      return { label: i18n.t("shareCenter.status.expired"), className: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300" };
    case "exhausted":
      return { label: i18n.t("shareCenter.status.exhausted"), className: "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300" };
    default:
      return { label: i18n.t("shareCenter.status.normal"), className: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" };
  }
}

export function formatShareDate(value: string | null | undefined): string {
  if (!value) return i18n.t("shareCenter.expiry.unlimited");
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "—";
  return new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

export function compactShareToken(token: string): string {
  if (token.length <= 14) return token;
  return `${token.slice(0, 7)}…${token.slice(-5)}`;
}
