/**
 * 分享中心（原「分享管理」页）
 * ---------------------------------------------------------------------------
 * 把 5 条互不相通的分享通道收成一个列表：笔记 shares、附件 attachment_shares、
 * 稳定文件直链 file_shares、目录邀请链接 notebook_share_links、目录公开出版
 * notebook_publications。后三条此前没有任何管理界面，链接撤不掉。
 *
 * 左栏徽标数字来自后端 counts，而 counts 与列表同源（同一集合统计），因此
 * 「点进去的条数 = 徽标数」；页面不再自己按 status 分类计数。
 */
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  BookOpen,
  ChevronDown,
  Copy,
  ExternalLink,
  FileArchive,
  FileAudio,
  FileCode,
  FileSpreadsheet,
  FileText,
  FileType,
  FileVideo,
  Link2,
  Loader2,
  CheckSquare,
  Globe,
  Image as ImageIcon,
  Paperclip,
  Pencil,
  Plus,
  Power,
  PowerOff,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  Unlock,
  X,
  ArrowDownUp,
  MoreHorizontal,
  SlidersHorizontal,
} from "lucide-react";
import ShareModal from "@/components/ShareModal";
import SharesSidePanel from "@/components/sidebar/SharesSidePanel";
import MobileFilterSheet from "@/components/mobile/MobileFilterSheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { confirm } from "@/components/ui/confirm";
import { useApp } from "@/store/AppContext";
import { useTranslation } from "react-i18next";
import { useSiteSettings } from "@/hooks/useSiteSettings";
import { api } from "@/lib/api";
import { attachmentShareApi } from "@/lib/attachmentShareApi";
import type { ToolPageHeaderMode } from "@/lib/toolPage";
import { navigateToolPage } from "@/components/toolTabs";

/** 页签契约：页面自带标题行（分享中心 header），宿主顶栏无需重复渲染。 */
export const TOOL_PAGE_HEADER_MODE: ToolPageHeaderMode = "own";

import { copyText } from "@/lib/clipboard";
import {
  buildPublicWebUrl,
  resolvePublicWebOrigin,
  type PublicWebOriginOptions,
  type PublicWebOriginResolution,
} from "@/lib/publicWebOrigin";
import type { TFunction } from "i18next";
import {
  getShareCenterUiVersion,
  getShareGroup,
  getShareObjectKind,
  getShareQuick,
  getShareRisk,
  getShareSort,
  setShareCenterUi,
  shareQuickQuery,
  SHARE_QUICK_CHIPS,
  SHARE_SORT_OPTIONS,
  subscribeShareCenterUi,
  takeShareCenterFocus,
} from "@/features/shares/shareCenterUi";
import { compactShareToken, formatShareDate } from "@/lib/shareManagement";
import {
  formatShareLastSeen,
  SHARE_DEFAULT_EXPIRY_DAYS,
  shareCenterApi,
  shareExpiresInDays,
  shareStatusMeta,
  type ShareCenterBatchAction,
  type ShareCenterCounts,
  type ShareCenterItem,
  type ShareCenterResponse,
  type ShareCenterVisit,
} from "@/lib/shareCenter";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 50;
/** 选中项的主键：同一 id 只在其通道内唯一。 */
const itemKey = (item: Pick<ShareCenterItem, "channel" | "id">) => `${item.channel}|${item.id}`;

const IMAGE_EXT = ["jpg", "jpeg", "png", "gif", "webp", "avif", "bmp", "svg", "heic", "heif", "tif", "tiff", "ico"];
const VIDEO_EXT = ["mp4", "mov", "m4v", "webm", "mkv", "avi", "wmv"];
const AUDIO_EXT = ["mp3", "wav", "flac", "aac", "ogg", "m4a", "opus", "amr"];
const SHEET_EXT = ["xls", "xlsx", "csv", "ods"];
const DOC_EXT = ["doc", "docx", "rtf", "odt", "ppt", "pptx", "key", "pages", "numbers", "txt", "md", "markdown"];
const ARCHIVE_EXT = ["zip", "rar", "7z", "gz", "tgz", "tar", "bz2", "xz"];
const CODE_EXT = ["json", "js", "jsx", "ts", "tsx", "html", "css", "py", "go", "rs", "java", "sh", "yml", "yaml", "xml", "sql"];

/**
 * 对象图标：原型里图片、视频、PDF、目录、笔记各是一块不同底色的方图标，
 * 而不是所有「文件」都画成同一个回形针——分享出去的本来就什么类型都有。
 */
function shareObjectVisual(item: Pick<ShareCenterItem, "objectKind" | "title">): { Icon: typeof FileText; tone: string } {
  if (item.objectKind === "notebook") return { Icon: BookOpen, tone: "bg-emerald-500/12 text-emerald-600 dark:text-emerald-300" };
  if (item.objectKind === "note") return { Icon: FileText, tone: "bg-sky-500/12 text-sky-600 dark:text-sky-300" };
  const title = item.title || "";
  const dot = title.lastIndexOf(".");
  const ext = dot > 0 ? title.slice(dot + 1).toLowerCase() : "";
  if (IMAGE_EXT.includes(ext)) return { Icon: ImageIcon, tone: "bg-violet-500/12 text-violet-600 dark:text-violet-300" };
  if (VIDEO_EXT.includes(ext)) return { Icon: FileVideo, tone: "bg-indigo-500/12 text-indigo-600 dark:text-indigo-300" };
  if (AUDIO_EXT.includes(ext)) return { Icon: FileAudio, tone: "bg-teal-500/12 text-teal-600 dark:text-teal-300" };
  if (ext === "pdf") return { Icon: FileText, tone: "bg-orange-500/12 text-orange-600 dark:text-orange-300" };
  if (SHEET_EXT.includes(ext)) return { Icon: FileSpreadsheet, tone: "bg-green-500/12 text-green-600 dark:text-green-300" };
  if (DOC_EXT.includes(ext)) return { Icon: FileType, tone: "bg-blue-500/12 text-blue-600 dark:text-blue-300" };
  if (ARCHIVE_EXT.includes(ext)) return { Icon: FileArchive, tone: "bg-amber-500/12 text-amber-600 dark:text-amber-300" };
  if (CODE_EXT.includes(ext)) return { Icon: FileCode, tone: "bg-slate-500/12 text-slate-600 dark:text-slate-300" };
  return { Icon: Paperclip, tone: "bg-slate-500/10 text-tx-tertiary" };
}

/** 笔记/文件/目录标签：原型就是蓝/紫/绿三色底，比统一灰描边好认。 */
const KIND_CHIP_TONES: Record<ShareCenterItem["objectKind"], string> = {
  note: "bg-[#e8efff] text-[#2b5fd9] dark:bg-sky-500/15 dark:text-sky-300",
  file: "bg-[#f3e8ff] text-[#722ed1] dark:bg-violet-500/15 dark:text-violet-300",
  notebook: "bg-[#e6f7ed] text-[#1c7a3d] dark:bg-emerald-500/15 dark:text-emerald-300",
};

/** 从 UA 里抽「浏览器 · 系统」，抽不出就回「未知设备」——访问明细不展示原始 UA。 */
function describeUserAgent(ua: string | null, unknownLabel: string): string {
  if (!ua) return unknownLabel;
  const browser = /Edg\//.test(ua) ? "Edge"
    : /OPR\//.test(ua) ? "Opera"
      : /Chrome\//.test(ua) ? "Chrome"
        : /Safari\//.test(ua) ? "Safari"
          : /Firefox\//.test(ua) ? "Firefox"
            : "";
  const os = /Windows/.test(ua) ? "Windows"
    : /Mac OS X/.test(ua) ? "macOS"
      : /Android/.test(ua) ? "Android"
        : /iPhone|iPad/.test(ua) ? "iOS"
          : /Linux/.test(ua) ? "Linux"
            : "";
  if (browser && os) return `${browser} · ${os}`;
  return browser || os || unknownLabel;
}

/** 访问量：不计数通道显示「—」，有上限时显示「已用 / 上限」。 */
function shareViewsText(t: TFunction, item: ShareCenterItem): string {
  if (item.viewCount === null) return "—";
  return item.maxViews === null
    ? t("shareManage.views.count", { count: item.viewCount })
    : t("shareManage.views.countOf", { count: item.viewCount, max: item.maxViews });
}

/** 有效期：永久 / 已过期 N 天 / 今天到期 / N 天后到期。 */
function shareExpiryText(t: TFunction, expiresAt: string | null): string {
  if (!expiresAt) return t("shareManage.expiry.permanent");
  const at = Date.parse(expiresAt);
  if (!Number.isFinite(at)) return "—";
  const diffDays = Math.round((at - Date.now()) / 86_400_000);
  if (at <= Date.now()) {
    return diffDays <= 0 ? t("shareManage.expiry.expiredDays", { days: Math.abs(diffDays) || 1 }) : t("shareManage.expiry.expired");
  }
  if (diffDays <= 0) return t("shareManage.expiry.today");
  return t("shareManage.expiry.inDays", { days: diffDays });
}

function StatusBadge({ status, channel }: { status: ShareCenterItem["status"]; channel: ShareCenterItem["channel"] }) {
  const { t } = useTranslation();
  // 裸直链没有「有效期/停用」这些状态，它天生永久且不可撤销
  if (channel === "attachment_bare") {
    return <span className="inline-flex rounded-full border border-rose-500/30 bg-rose-500/10 px-2 py-0.5 text-xs font-medium text-rose-700 dark:text-rose-300">{t("shareManage.channel.bare")}</span>;
  }
  const meta = shareStatusMeta(status);
  return <span className={cn("inline-flex rounded-full border px-2 py-0.5 text-xs font-medium", meta.className)}>{t(`shareManage.status.${status}`)}</span>;
}

function IconAction({ label, onClick, danger = false, children }: {
  label: string;
  onClick: () => void;
  danger?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={(event) => {
        event.stopPropagation();
        onClick();
      }}
      className={cn(
        "inline-flex h-8 w-8 items-center justify-center rounded-lg border border-app-border bg-app-surface transition-colors hover:bg-app-hover",
        danger ? "text-rose-600 dark:text-rose-300" : "text-tx-secondary hover:text-tx-primary",
      )}
    >
      {children}
    </button>
  );
}

export default function ShareManagementPage() {
  const { t } = useTranslation();
  const { siteConfig } = useSiteSettings();
  const { state } = useApp();
  const [data, setData] = useState<ShareCenterResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [searchDraft, setSearchDraft] = useState("");
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Map<string, ShareCenterItem>>(new Map());
  /** 批量选择态：默认不显示勾选列，未进入时不占宽度（与文件右上角的「选择」同一交互） */
  const [selectionMode, setSelectionMode] = useState(false);
  const [detail, setDetail] = useState<ShareCenterItem | null>(null);
  const [editingNoteShare, setEditingNoteShare] = useState<ShareCenterItem | null>(null);
  const [creatingShare, setCreatingShare] = useState<{ noteId: string; title: string } | null>(null);
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  // 「⋯ 更多」菜单（单行工具栏）：刷新 / 状态筛选提示
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const moreMenuRef = useRef<HTMLDivElement>(null);
  const requestSequence = useRef(0);
  const sortMenuRef = useRef<HTMLDivElement>(null);

  // 排序菜单的外部点击关闭（原型是「排序：最近访问 ▾」的下拉）
  useEffect(() => {
    if (!sortMenuOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (sortMenuRef.current && !sortMenuRef.current.contains(event.target as Node)) setSortMenuOpen(false);
    };
    document.addEventListener("mousedown", handlePointerDown);
    return () => document.removeEventListener("mousedown", handlePointerDown);
  }, [sortMenuOpen]);

  // 更多菜单的外部点击关闭
  useEffect(() => {
    if (!moreMenuOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(event.target as Node)) setMoreMenuOpen(false);
    };
    document.addEventListener("mousedown", handlePointerDown);
    return () => document.removeEventListener("mousedown", handlePointerDown);
  }, [moreMenuOpen]);

  // Esc 退出多选
  useEffect(() => {
    if (!selectionMode) return;
    const handle = (event: KeyboardEvent) => {
      if (event.key === "Escape") { setSelected(new Map()); setSelectionMode(false); }
    };
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  }, [selectionMode]);

  // 分类与筛选放在共享 store：左侧栏点分类、主区换列表，两边看到的是同一份状态
  // （照 features/files/filesUi.ts 的 useSyncExternalStore 模式）。
  const uiVersion = useSyncExternalStore(subscribeShareCenterUi, getShareCenterUiVersion, getShareCenterUiVersion);
  const group = useMemo(() => getShareGroup(), [uiVersion]);
  const objectKind = useMemo(() => getShareObjectKind(), [uiVersion]);
  const risk = useMemo(() => getShareRisk(), [uiVersion]);
  const quick = useMemo(() => getShareQuick(), [uiVersion]);
  const sort = useMemo(() => getShareSort(), [uiVersion]);
  /** 排序方向固定：标题正序（A→Z），其余一律降序（最近/最新优先）。 */
  const order: "asc" | "desc" = sort === "title" ? "asc" : "desc";
  /** 主区标题跟着当前分类走（风险 > 对象类型 > 状态），与侧栏筛选保持一致。 */
  const scopeTitle = risk !== "all"
    ? t(`shareManage.risk.${risk}`)
    : objectKind !== "all"
      ? t(`shareManage.kind.${objectKind}`)
      : t(`shareManage.group.${group}`);

  const publicOrigin = resolvePublicWebOrigin({
    runtimeOrigin: siteConfig.publicWebOrigin,
    runtimeSource: siteConfig.publicWebOriginSource,
  });
  const originOptions = {
    runtimeOrigin: siteConfig.publicWebOrigin,
    runtimeSource: siteConfig.publicWebOriginSource,
  };

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setPage(1);
      setQuery(searchDraft.trim());
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchDraft]);

  const load = useCallback(async (silent = false) => {
    const sequence = ++requestSequence.current;
    if (!silent) setLoading(true);
    setError("");
    try {
      const response = await shareCenterApi.list({
        q: query || undefined,
        group: group === "all" ? undefined : group,
        objectKind: objectKind === "all" ? undefined : objectKind,
        risk: risk === "all" ? undefined : risk,
        ...shareQuickQuery(quick),
        sort,
        order,
        page,
        pageSize: PAGE_SIZE,
      });
      if (sequence === requestSequence.current) {
        setData(response);
        // 批量选择跨页保留；这里只用最新结果同步**已选中**的项（可能已被其它端改动），
        // 不能把本页所有项都并进选中集。
        setSelected((current) => {
          if (current.size === 0) return current;
          const fresh = new Map(response.items.map((item) => [itemKey(item), item]));
          const next = new Map(current);
          for (const key of current.keys()) {
            const updated = fresh.get(key);
            if (updated) next.set(key, updated);
          }
          return next;
        });
      }
    } catch (loadError: any) {
      if (sequence === requestSequence.current) {
        setError(loadError?.message || t("shareManage.list.loadFailed"));
      }
    } finally {
      if (sequence === requestSequence.current) {
        setLoading(false);
      }
    }
  }, [group, objectKind, order, page, query, quick, risk, sort, t]);

  useEffect(() => { void load(); }, [load]);

  // 其它页面（附件列表行内「分享」）会把「要看哪一条」寄存在共享 store：
  // 这里消费一次就打开同一抽屉，不另开一套对话框（原型落地顺序第 3 条）。
  useEffect(() => {
    const target = takeShareCenterFocus();
    if (!target) return;
    let cancelled = false;
    shareCenterApi.item(target.channel, target.objectId)
      .then((result) => {
        if (cancelled) return;
        if (result.item) setDetail(result.item);
        else toast.warning(t("shareManage.list.focusMissing"));
      })
      .catch((focusError: any) => {
        if (!cancelled) toast.error(focusError?.message || t("shareManage.list.focusFailed"));
      });
    return () => { cancelled = true; };
  }, [uiVersion, t]);
  // 分类 / 快捷筛选 / 排序变化后回到第一页；page 变化会再触发一次加载，请求序号保证只用最后一次结果。
  const filterKey = `${group}|${objectKind}|${risk}|${quick}|${sort}|${query}`;
  useEffect(() => { setPage(1); }, [filterKey]);
  useEffect(() => {
    const onWorkspaceChanged = () => {
      setPage(1);
      void load(true);
    };
    window.addEventListener("baseforge:workspace-changed", onWorkspaceChanged);
    return () => window.removeEventListener("baseforge:workspace-changed", onWorkspaceChanged);
  }, [load]);

  const counts: ShareCenterCounts = data?.counts || {
    total: 0,
    groups: { active: 0, attention: 0, disabled: 0 },
    statuses: { active: 0, disabled: 0, expired: 0, exhausted: 0, orphan: 0 },
    objects: { note: 0, file: 0, notebook: 0 },
    risks: { open_ended: 0, orphan: 0, unused: 0, bare: 0 },
  };
  const pageCount = Math.max(1, Math.ceil((data?.total || 0) / PAGE_SIZE));
  useEffect(() => {
    if (page > pageCount) setPage(pageCount);
  }, [page, pageCount]);

  const items = data?.items || [];
  /** 裸直链行不能停用/删除，全选与批量条都要把它们排除。 */
  const selectableItems = items.filter((item) => item.channel !== "attachment_bare");
  const shareUrl = (item: ShareCenterItem) => buildPublicWebUrl(item.urlPath, originOptions);

  const copyLink = async (item: ShareCenterItem) => {
    const ok = await copyText(shareUrl(item));
    if (ok) {
      toast.success(t("shareManage.toast.shareLinkCopied"));
    } else {
      toast.error(t("shareManage.toast.copyFailedManual"));
    }
  };

  const toggleSelected = (item: ShareCenterItem) => {
    setSelected((current) => {
      const next = new Map(current);
      const key = itemKey(item);
      if (next.has(key)) next.delete(key);
      else next.set(key, item);
      return next;
    });
  };

  const toggleSelectionMode = () => {
    if (selectionMode) setSelected(new Map());
    setSelectionMode(!selectionMode);
  };

  const targets = useMemo(
    () => Array.from(selected.values()).map((item) => ({ channel: item.channel, id: item.id })),
    [selected],
  );

  const runBatch = useCallback(async (action: ShareCenterBatchAction, list = targets, expiresAt?: string) => {
    if (list.length === 0) return;
    try {
      const result = await shareCenterApi.batch(action, list, expiresAt);
      const done = {
        disable: t("shareManage.list.batch.doneDisable"),
        delete: t("shareManage.list.batch.doneDelete"),
        expire: t("shareManage.list.batch.doneExpire"),
      }[action];
      if (result.failed > 0) {
        toast.warning(t("shareManage.list.batch.partial", { done, succeeded: result.succeeded, failed: result.failed }));
      } else {
        toast.success(t("shareManage.list.batch.all", { done, succeeded: result.succeeded }));
      }
      setSelected(new Map());
      setDetail(null);
      await load(true);
    } catch (batchError: any) {
      toast.error(batchError?.message || t("shareManage.list.batchFailed"));
    }
  }, [load, t, targets]);

  const batchDisable = async () => {
    if (!await confirm({
      title: t("shareManage.confirm.batchDisable.title", { count: targets.length }),
      description: t("shareManage.confirm.batchDisable.description"),
    })) return;
    await runBatch("disable");
  };

  const batchExpire = async () => {
    await runBatch("expire", targets, shareExpiresInDays(30));
  };

  const batchDelete = async () => {
    if (!await confirm({
      title: t("shareManage.confirm.batchDelete.title", { count: targets.length }),
      description: t("shareManage.confirm.batchDelete.description"),
      danger: true,
    })) return;
    await runBatch("delete");
  };

  const batchCopy = async () => {
    const links = Array.from(selected.values()).map((item) => shareUrl(item));
    if (links.length === 0) return;
    const ok = await copyText(links.join("\n"));
    if (ok) toast.success(t("shareManage.list.batch.copied", { count: links.length }));
    else toast.error(t("shareManage.toast.copyFailedManual"));
  };

  const enableShare = async (item: ShareCenterItem) => {
    // 重新启用只有笔记 / 附件两条通道有原端点，其余沿用各自对话框。
    if (item.channel === "note_share") {
      await api.updateShare(item.id, { isActive: 1 });
    } else if (item.channel === "attachment_share") {
      await attachmentShareApi.update(item.id, { isActive: true });
    } else {
      toast.info(t("shareManage.list.channelNoEnable"));
      return;
    }
    toast.success(t("shareManage.list.shareEnabled"));
    await load(true);
  };

  const toggleOne = async (item: ShareCenterItem) => {
    if (!item.isActive) {
      await enableShare(item);
      return;
    }
    if (!await confirm({
      title: t("shareManage.confirm.disableShare.title"),
      description: t("shareManage.confirm.disableShare.description"),
      danger: true,
    })) return;
    await runBatch("disable", [{ channel: item.channel, id: item.id }]);
  };

  const deleteOne = async (item: ShareCenterItem) => {
    if (!await confirm({
      title: t("shareManage.confirm.deleteShare.title"),
      description: t("shareManage.confirm.deleteShare.description"),
      danger: true,
    })) return;
    await runBatch("delete", [{ channel: item.channel, id: item.id }]);
  };

  const openOrigin = (item: ShareCenterItem) => {
    if (item.channel !== "note_share") return;
    if (item.objectMissing || item.objectTrashed) {
      toast.warning(item.objectMissing ? t("shareManage.list.originalMissing") : t("shareManage.list.originalTrashed"));
      return;
    }
    void (async () => {
      try {
        // 页签契约（P3）：不调 actions.setViewMode，改派发 baseforge:tool-page-navigate
        // 由 ToolPageHost 翻译为「关闭工具页签 + 打开笔记」。
        await api.getNote(item.objectId);
        navigateToolPage({ kind: "note", noteId: item.objectId });
      } catch (openError: any) {
        toast.error(openError?.message || t("shareManage.list.openOriginalFailed"));
      }
    })();
  };

  const openVisitorPage = (item: ShareCenterItem) => {
    window.open(shareUrl(item), "_blank", "noopener,noreferrer");
  };

  const renderAccess = (item: ShareCenterItem) => {
    if (item.channel === "attachment_bare") {
      return (
        <div className="min-w-0">
          <p className="inline-flex items-center gap-1 text-xs font-medium text-rose-600 dark:text-rose-300">
            <Unlock size={13} /> {t("shareManage.list.access.anyoneNoLogin")}
          </p>
          <p className="truncate text-tx-secondary">{t("shareManage.list.access.bareDesc")}</p>
          <p className="mt-0.5 truncate text-[11px] text-tx-tertiary">{t("shareManage.list.access.bareHint")}</p>
        </div>
      );
    }
    const openEnded = item.risks.includes("open_ended");
    const fine: string[] = [];
    if (item.hasPassword) fine.push(t("shareManage.list.access.hasPassword"));
    if (item.maxViews !== null) fine.push(t("shareManage.list.access.maxViews", { count: item.maxViews }));
    if (item.channel === "file_share") fine.push(t("shareManage.list.access.fileShareSource"));
    if (item.channel === "notebook_publication" && item.capabilities) {
      const caps = [
        item.capabilities.download ? t("shareManage.list.access.capDownloadAllowed") : t("shareManage.list.access.capDownloadDenied"),
        item.capabilities.comment ? t("shareManage.list.access.capCommentAllowed") : t("shareManage.list.access.capCommentDenied"),
        item.capabilities.reshare ? t("shareManage.list.access.capReshareAllowed") : t("shareManage.list.access.capReshareDenied"),
      ];
      fine.push(caps.join(" · "));
    }
    if (item.objectTrashed) fine.push(t("shareManage.list.access.trashed"));
    if (item.objectMissing) fine.push(t("shareManage.list.access.missing"));
    return (
      <div className="min-w-0">
        {openEnded && (
          <p className="inline-flex items-center gap-1 text-xs font-medium text-rose-600 dark:text-rose-300">
            <Unlock size={13} /> {t("shareManage.list.access.anyonePermanent")}
          </p>
        )}
        <p className="truncate text-tx-secondary">
          {openEnded
            ? t("shareManage.list.access.addPasswordHint")
            : `${t(`shareManage.access.${item.access}`)} · ${t(`shareManage.permission.${item.permission}`)}`}
        </p>
        {fine.length > 0 && <p className="mt-0.5 truncate text-[11px] text-tx-tertiary">{fine.join(" · ")}</p>}
      </div>
    );
  };

  const renderRowActions = (item: ShareCenterItem) => {
    // 裸直链只能看和复制：没有可停用/可删除的分享对象
    if (item.channel === "attachment_bare") {
      return (
        <div className="flex flex-wrap items-center justify-end gap-1.5">
          <IconAction label={t("shareManage.list.rowAction.copyBare")} onClick={() => void copyLink(item)}><Copy size={14} /></IconAction>
          <IconAction label={t("shareManage.list.rowAction.openBare")} onClick={() => openVisitorPage(item)}><ExternalLink size={14} /></IconAction>
        </div>
      );
    }
    return (
      <div className="flex flex-wrap items-center justify-end gap-1.5">
        <IconAction label={t("shareManage.list.rowAction.copyLink")} onClick={() => void copyLink(item)}><Copy size={14} /></IconAction>
        <IconAction label={t("shareManage.list.rowAction.openVisitor")} onClick={() => openVisitorPage(item)}><ExternalLink size={14} /></IconAction>
        {item.channel === "note_share" && (
          <>
            <IconAction label={t("shareManage.list.rowAction.openOrigin")} onClick={() => openOrigin(item)}><FileText size={14} /></IconAction>
            <IconAction label={t("shareManage.list.rowAction.editSettings")} onClick={() => setEditingNoteShare(item)}><Pencil size={14} /></IconAction>
          </>
        )}
        <IconAction label={item.isActive ? t("shareManage.list.rowAction.disable") : t("shareManage.list.rowAction.enable")} onClick={() => void toggleOne(item)}>
          {item.isActive ? <PowerOff size={14} /> : <Power size={14} />}
        </IconAction>
        <IconAction label={t("shareManage.list.rowAction.delete")} danger onClick={() => void deleteOne(item)}><Trash2 size={14} /></IconAction>
      </div>
    );
  };

  /** 抽屉里改完密码 / 上限后，列表与抽屉各自重拉一份（抽屉拿的是快照）。 */
  const refreshDetail = async () => {
    if (!detail) return;
    try {
      const result = await shareCenterApi.item(detail.channel, detail.objectId);
      if (result.item) setDetail(result.item);
    } catch {
      // 单条刷新失败不打断用户：列表那边已经弹过一次错
    }
  };

  // 原型是单个主按钮：分享必须有对象，直接开当前笔记的分享对话框。
  // 文件 / 目录的分享入口在它们自己的界面里（原型落地顺序第 3 条）。
  const shareActiveNote = () => {
    const note = state.activeNote;
    if (!note) {
      toast.info(t("shareManage.list.noActiveNote"));
      return;
    }
    setCreatingShare({ noteId: note.id, title: note.title || t("shareManage.list.unnamedNote") });
  };

  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-app-bg">
      <MobileFilterSheet
        open={mobileFiltersOpen}
        title={t("shareManage.filters.title", { defaultValue: "分享筛选" })}
        onClose={() => setMobileFiltersOpen(false)}
      >
        <SharesSidePanel />
      </MobileFilterSheet>
      {/* 顶栏单行（原型 toolbar-single-row-v1）：标题+徽章(左)；搜索/排序/选择/更多/新建分享(右)。
          多选时右端原地切换为批量操作，不再另起蓝条。 */}
      <header className="flex h-12 shrink-0 items-center gap-1.5 border-b border-app-border bg-app-surface/40 px-2 sm:gap-2 sm:px-4">
        <Link2 size={17} className="shrink-0 text-accent-primary" />
        <h1 className="shrink-0 text-[15px] font-semibold text-tx-primary">{scopeTitle}</h1>
        <span className="hidden shrink-0 rounded-full border border-app-border px-2 py-0.5 text-[10px] tabular-nums text-tx-tertiary sm:inline-flex">
          {t("shareManage.list.totalCount", { count: data?.total || 0 })}
        </span>
        <span className="flex-1" />
        <button
          type="button"
          onClick={() => setMobileFiltersOpen(true)}
          className="flex h-[30px] w-10 shrink-0 items-center justify-center rounded-md border border-app-border bg-app-bg text-tx-secondary md:hidden"
          title={t("shareManage.filters.title", { defaultValue: "筛选" })}
          aria-label={t("shareManage.filters.title", { defaultValue: "筛选" })}
        >
          <SlidersHorizontal size={14} />
        </button>
            {/* ── 常驻态：搜索 / 排序 / 选择 / 更多 ── */}
            <label className="relative block w-24 shrink-0 sm:w-[190px]">
              <Search size={13} className="pointer-events-none absolute left-2.5 top-2 text-tx-tertiary" />
              <Input
                aria-label={t("shareManage.list.searchAria")}
                value={searchDraft}
                onChange={(event) => setSearchDraft(event.target.value)}
                placeholder={t("common.search")}
                className="h-[30px] pl-7 pr-7 text-[11.5px]"
              />
              {searchDraft && (
                <button
                  type="button"
                  aria-label={t("shareManage.list.clearSearchAria")}
                  className="absolute right-2 top-1.5 text-tx-tertiary hover:text-tx-primary"
                  onClick={() => setSearchDraft("")}
                >
                  <X size={12} />
                </button>
              )}
            </label>
            <div ref={sortMenuRef} className="relative shrink-0">
              <button
                type="button"
                aria-haspopup="listbox"
                aria-expanded={sortMenuOpen}
                title={t("shareManage.list.sortTitle", { label: t(`shareManage.sort.${sort}`) })}
                onClick={() => setSortMenuOpen((value) => !value)}
                className="inline-flex h-[30px] w-10 items-center justify-center rounded-md border border-app-border bg-app-bg p-0 text-tx-secondary transition-colors hover:bg-app-hover hover:text-tx-primary"
              >
                <ArrowDownUp size={14} />
              </button>
              {sortMenuOpen && (
                <div role="listbox" className="absolute right-0 z-40 mt-1 w-32 overflow-hidden rounded-lg border border-app-border bg-app-elevated py-1 shadow-xl">
                  {SHARE_SORT_OPTIONS.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      role="option"
                      aria-selected={sort === option.value}
                      onClick={() => { setShareCenterUi({ sort: option.value }); setSortMenuOpen(false); }}
                      className={cn(
                        "flex w-full items-center px-2.5 py-1 text-left text-[11px] hover:bg-app-hover",
                        sort === option.value ? "text-accent-primary" : "text-tx-secondary",
                      )}
                    >
                      {t(`shareManage.sort.${option.value}`)}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={toggleSelectionMode}
              className="h-[30px] w-10 shrink-0 justify-center px-0"
              title={selectionMode ? t("shareManage.list.exitSelection") : t("shareManage.list.enterSelection")}
            >
              {selectionMode ? <X size={14} /> : <CheckSquare size={14} />}
            </Button>
            <div ref={moreMenuRef} className="relative shrink-0">
              <button
                type="button"
                title={t("shareManage.list.moreActions")}
                aria-haspopup="menu"
                aria-expanded={moreMenuOpen}
                onClick={() => setMoreMenuOpen((v) => !v)}
                className="inline-flex h-7 w-10 items-center justify-center rounded-md border border-app-border bg-app-bg text-tx-secondary transition-colors hover:bg-app-hover hover:text-tx-primary"
              >
                <MoreHorizontal size={14} />
              </button>
              {moreMenuOpen && (
                <div role="menu" className="absolute right-0 z-40 mt-1 w-44 overflow-hidden rounded-lg border border-app-border bg-app-elevated py-1 shadow-xl">
                  <button
                    type="button"
                    role="menuitem"
                    className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-xs text-tx-secondary hover:bg-app-hover hover:text-tx-primary"
                    onClick={() => { setMoreMenuOpen(false); void load(); }}
                  >
                    <RefreshCw size={13} className="shrink-0" /> {t("shareManage.action.refresh")}
                  </button>
                </div>
              )}
            </div>
      </header>

      {/* 批量操作栏：点击选择后出现 */}
      {selectionMode && (
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-app-border bg-accent-primary/5 px-4 py-1.5 text-xs text-tx-secondary">
          <span className="shrink-0 whitespace-nowrap">{t("common.selectedCount", { count: selected.size })}</span>
          <div className="flex-1" />
          <button
            className="inline-flex h-[30px] shrink-0 items-center justify-center rounded-md border border-app-border bg-app-bg px-2.5 text-xs text-tx-secondary transition-colors hover:bg-app-hover hover:text-tx-primary"
            disabled={selectableItems.length === 0}
            onClick={() => setSelected(new Map(selectableItems.map((item) => [itemKey(item), item])))}
          >
            {t("common.selectAll")}
          </button>
          <Button
            size="sm"
            variant="outline"
            className="h-[30px] shrink-0 px-2.5 text-xs"
            onClick={() => void batchDisable()}
          >
            {t("shareCenter.batchDisable")}
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-[30px] shrink-0 px-2.5 text-xs"
            onClick={() => void batchCopy()}
          >
            {t("shareCenter.batchCopyLinks")}
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-[30px] shrink-0 px-2.5 text-xs"
            onClick={() => setSelected(new Map())}
          >
            {t("common.clearSelection")}
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-[30px] shrink-0 px-2.5 text-xs text-rose-600 dark:text-rose-300"
            onClick={() => void batchDelete()}
          >
            {t("common.deleteSelected")}
          </Button>
        </div>
      )}

      <div className="min-h-0 min-w-0 flex-1 overflow-y-auto bg-app-bg">
        {loading ? (
          <div className="flex min-h-64 items-center justify-center text-sm text-tx-secondary">
            <Loader2 size={18} className="mr-2 animate-spin" />{t("shareManage.list.loading")}
          </div>
        ) : error ? (
          <div className="m-4 flex min-h-56 flex-col items-center justify-center rounded-xl border border-dashed border-rose-500/30 bg-rose-500/5 px-6 text-center">
            <p className="text-sm text-rose-700 dark:text-rose-300">{error}</p>
            <Button className="mt-3" variant="outline" onClick={() => void load()}>{t("shareManage.action.retry")}</Button>
          </div>
        ) : items.length === 0 ? (
          <div className="m-4 flex min-h-56 flex-col items-center justify-center rounded-xl border border-dashed border-app-border bg-app-surface px-6 text-center">
            <Link2 size={30} className="text-tx-tertiary" />
            <h2 className="mt-3 font-medium text-tx-primary">{t("shareManage.list.emptyTitle")}</h2>
            <p className="mt-1 max-w-md text-sm text-tx-secondary">
              {t("shareManage.list.emptyDesc")}
            </p>
          </div>
        ) : (
          <>
            <table className="w-full min-w-[880px] table-fixed text-left text-sm">
              <thead className="sticky top-0 z-10 bg-app-surface text-[11.5px] font-normal text-tx-secondary shadow-[inset_0_-1px_0_var(--app-border)]">
                <tr>
                  {selectionMode && (
                    <th className="w-9 px-3 py-2.5">
                      <input
                        type="checkbox"
                        aria-label={t("shareManage.list.selectAllPageAria")}
                        checked={selectableItems.length > 0 && selectableItems.every((item) => selected.has(itemKey(item)))}
                        onChange={(event) => setSelected((current) => {
                          const next = new Map(current);
                          if (event.target.checked) {
                            for (const item of selectableItems) next.set(itemKey(item), item);
                          } else {
                            for (const item of selectableItems) next.delete(itemKey(item));
                          }
                          return next;
                        })}
                      />
                    </th>
                  )}
                  <th className="w-[26%] px-2.5 py-2.5">{t("shareManage.list.column.object")}</th>
                  <th className="w-[9%] px-2.5 py-2.5">{t("shareManage.list.column.status")}</th>
                  <th className="w-[17%] px-2.5 py-2.5">{t("shareManage.list.column.access")}</th>
                  <th className="w-[13%] px-2.5 py-2.5">{t("shareManage.list.column.views")}</th>
                  <th className="w-[12%] px-2.5 py-2.5">{t("shareManage.list.column.expiry")}</th>
                  <th className="w-[210px] px-2.5 py-2.5 text-right">{t("shareManage.list.column.actions")}</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => {
                  const { Icon, tone } = shareObjectVisual(item);
                  const checked = selected.has(itemKey(item));
                  const lastSeen = formatShareLastSeen(item.lastSeenAt);
                  return (
                    <tr
                      key={itemKey(item)}
                      onClick={() => setDetail(item)}
                      className={cn(
                        "cursor-pointer align-top border-t border-app-border/70 transition-colors hover:bg-app-hover/40",
                        checked && "bg-accent-primary/[0.05]",
                      )}
                    >
                      {selectionMode && (
                        <td className="px-3 py-2.5" onClick={(event) => event.stopPropagation()}>
                          {item.channel === "attachment_bare" ? (
                            <span className="text-[11px] text-tx-tertiary" title={t("shareManage.list.bareNotSelectableTitle")}>—</span>
                          ) : (
                            <input type="checkbox" aria-label={t("shareManage.list.selectItemAria", { name: item.title || item.token })} checked={checked} onChange={() => toggleSelected(item)} />
                          )}
                        </td>
                      )}
                      <td className="px-2.5 py-2.5">
                        <div className="flex min-w-0 gap-2">
                          <span className={`mt-0.5 shrink-0 rounded-md p-1.5 ${tone}`}><Icon size={14} /></span>
                          <div className="min-w-0">
                            <p className="truncate font-medium text-tx-primary">
                              {item.title || t("shareManage.list.unnamed")}
                              <span className={`ml-1.5 rounded px-1 py-0.5 align-middle text-[10px] font-normal ${KIND_CHIP_TONES[item.objectKind]}`}>{t(`shareManage.kind.${item.objectKind}`)}</span>
                            </p>
                            <p className="mt-0.5 truncate text-[11px] text-tx-tertiary">
                              {item.objectPath} · {formatShareDate(item.createdAt)}{t("shareManage.list.createdSuffix")}
                              {item.channel === "file_share" || item.channel === "attachment_bare"
                                ? t("shareManage.list.stableLinkSuffix")
                                : ` · ${compactShareToken(item.token)}`}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-2.5 py-2.5"><StatusBadge status={item.status} channel={item.channel} /></td>
                      <td className="px-2.5 py-2.5">{renderAccess(item)}</td>
                      <td className="px-2.5 py-2.5">
                        <p className="tabular-nums text-tx-secondary">{shareViewsText(t, item)}</p>
                        <p className="mt-0.5 text-[11px] text-tx-tertiary">{item.viewCount === null
                          ? t("shareManage.list.channelNotCounted")
                          : lastSeen
                            ? t("shareManage.list.lastSeenAt", { time: lastSeen })
                            : t("shareManage.list.noVisits")}</p>
                      </td>
                      <td className="px-2.5 py-2.5">
                        <p className={cn("text-xs", !item.expiresAt ? "text-tx-tertiary" : "text-tx-secondary")}>{shareExpiryText(t, item.expiresAt)}</p>
                      </td>
                      <td className="px-2.5 py-2.5">{renderRowActions(item)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div className="flex flex-col gap-2 border-t border-app-border px-4 py-2.5 text-xs text-tx-tertiary sm:flex-row sm:items-center sm:justify-between">
              <span>
                {t("shareManage.list.footer.summary", { total: data?.total || 0, page, pages: pageCount })}
                {counts.risks.open_ended > 0 ? t("shareManage.list.footer.openEnded", { count: counts.risks.open_ended }) : ""}
              </span>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((value) => Math.max(1, value - 1))}>{t("shareManage.list.footer.prev")}</Button>
                <Button variant="outline" size="sm" disabled={page >= pageCount} onClick={() => setPage((value) => Math.min(pageCount, value + 1))}>{t("shareManage.list.footer.next")}</Button>
              </div>
            </div>
          </>
        )}
      </div>

      {detail && (
        <ShareDetailDrawer
          item={detail}
          publicOrigin={publicOrigin}
          originOptions={originOptions}
          onClose={() => setDetail(null)}
          onRefresh={load}
          onRefreshItem={refreshDetail}
          onEditNote={(item) => { setDetail(null); setEditingNoteShare(item); }}
        />
      )}

      {editingNoteShare && (
        <ShareModal
          noteId={editingNoteShare.objectId}
          noteTitle={editingNoteShare.title || t("shareManage.list.unnamedNote")}
          initialShareId={editingNoteShare.id}
          onClose={() => { setEditingNoteShare(null); void load(true); }}
        />
      )}

      {creatingShare && (
        <ShareModal
          noteId={creatingShare.noteId}
          noteTitle={creatingShare.title}
          onClose={() => { setCreatingShare(null); void load(true); }}
        />
      )}
    </div>
  );
}

function DetailRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 py-1.5 text-xs">
      <span className="shrink-0 text-tx-tertiary">{label}</span>
      <span className="min-w-0 text-right text-tx-secondary">{children}</span>
    </div>
  );
}

function ShareDetailDrawer({
  item,
  publicOrigin,
  originOptions,
  onClose,
  onRefresh,
  onRefreshItem,
  onEditNote,
}: {
  item: ShareCenterItem;
  publicOrigin: PublicWebOriginResolution;
  originOptions: PublicWebOriginOptions;
  onClose: () => void;
  onRefresh: (silent?: boolean) => Promise<void>;
  onRefreshItem: () => Promise<void>;
  onEditNote: (item: ShareCenterItem) => void;
}) {
  const { t } = useTranslation();
  const url = buildPublicWebUrl(item.urlPath, originOptions);
  const lastSeen = formatShareLastSeen(item.lastSeenAt);
  const meta = shareStatusMeta(item.status);
  type VisitsState = { total: number; visits: ShareCenterVisit[]; supported: boolean; failedAttempts: number };
  const [visits, setVisits] = useState<VisitsState | null>(null);
  /** 抽屉自带密码 / 会话上限编辑：原型里这两行带「设置」「限制」内联入口。 */
  const canEditSettings = item.channel === "note_share" || item.channel === "attachment_share";
  const [passwordEditing, setPasswordEditing] = useState(false);
  const [passwordDraft, setPasswordDraft] = useState("");
  const [maxViewsEditing, setMaxViewsEditing] = useState(false);
  const [maxViewsDraft, setMaxViewsDraft] = useState(item.maxViews === null ? "" : String(item.maxViews));
  const [savingSettings, setSavingSettings] = useState(false);

  // 访问明细只对笔记通道有会话表；其他通道后端回 supported=false，不编造数据。
  useEffect(() => {
    let cancelled = false;
    setVisits(null);
    shareCenterApi
      .visits(item.channel, item.id, 3)
      .then((result) => { if (!cancelled) setVisits(result); })
      .catch(() => { if (!cancelled) setVisits({ total: 0, visits: [], supported: false, failedAttempts: 0 }); });
    return () => { cancelled = true; };
  }, [item.channel, item.id]);

  /** 密码 / 会话上限在抽屉里就能改，不必再回各自的主界面。 */
  const patchSettings = async (
    patch: { password?: string | null; maxViews?: number | null },
    success: string,
  ) => {
    setSavingSettings(true);
    try {
      // 两边后端均支持 password / maxViews；password 变更会提 credentialVersion，旧访问令牌失效
      if (item.channel === "note_share") await api.updateShare(item.id, patch);
      else await attachmentShareApi.update(item.id, patch);
      toast.success(success);
      setPasswordEditing(false);
      setPasswordDraft("");
      setMaxViewsEditing(false);
      await onRefresh(true);
      await onRefreshItem();
    } catch (error: any) {
      toast.error(error?.message || t("shareManage.drawer.saveFailed"));
    } finally {
      setSavingSettings(false);
    }
  };

  const saveMaxViews = () => {
    const value = maxViewsDraft.trim() === "" ? null : Number(maxViewsDraft);
    if (value !== null && (!Number.isInteger(value) || value < 1)) {
      toast.error(t("shareManage.drawer.maxViews.invalid"));
      return;
    }
    void patchSettings(
      { maxViews: value },
      value === null ? t("shareManage.drawer.maxViews.removed") : t("shareManage.drawer.maxViews.setValue", { count: value }),
    );
  };

  const act = async (action: ShareCenterBatchAction, expiresAt?: string) => {
    try {
      const result = await shareCenterApi.batch(action, [{ channel: item.channel, id: item.id }], expiresAt);
      if (result.failed > 0) toast.warning(t("shareManage.drawer.shareGone"));
      else toast.success(action === "expire"
        ? t("shareManage.drawer.expiryUpdated")
        : action === "delete"
          ? t("shareManage.drawer.shareDeleted")
          : t("shareManage.drawer.shareDisabled"));
      await onRefresh(true);
    } catch (error: any) {
      toast.error(error?.message || t("shareManage.drawer.actionFailed"));
    }
  };

  const resetViews = async () => {
    if (!item.isActive) return;
    try {
      if (item.channel === "note_share") await api.updateShare(item.id, { resetViews: true });
      else await attachmentShareApi.update(item.id, { resetViews: true });
      toast.success(t("shareManage.drawer.viewsReset"));
      await onRefresh(true);
    } catch (error: any) {
      toast.error(error?.message || t("shareManage.drawer.resetFailed"));
    }
  };

  const rotateToken = async () => {
    if (!await confirm({
      title: t("shareManage.confirm.rotateLink.title"),
      description: t("shareManage.confirm.rotateLink.description"),
      danger: true,
    })) return;
    try {
      await api.updateShare(item.id, { rotateToken: true });
      toast.success(t("shareManage.drawer.linkRotated"));
      await onRefresh(true);
    } catch (error: any) {
      toast.error(error?.message || t("shareManage.drawer.rotateFailed"));
    }
  };

  const copyLink = async () => {
    const ok = await copyText(url);
    if (ok) toast.success(t("shareManage.toast.shareLinkCopied"));
    else toast.error(t("shareManage.toast.copyFailedManual"));
  };

  return (
    <aside className="absolute inset-y-0 right-0 z-30 flex w-[min(376px,100vw)] flex-col border-l border-app-border bg-app-elevated shadow-2xl">
      <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-app-border px-4">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-tx-primary">{t("shareManage.drawer.title", { title: item.title || t("shareManage.list.unnamedShare") })}</p>
        </div>
        <button type="button" aria-label={t("shareManage.drawer.closeAria")} onClick={onClose} className="shrink-0 rounded-md p-1 text-tx-tertiary hover:bg-app-hover hover:text-tx-primary">
          <X size={16} />
        </button>
      </header>

      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-4">
        {item.risks.includes("open_ended") && (
          <p className="rounded-lg border border-rose-500/30 bg-rose-500/[0.07] px-3 py-2 text-xs leading-5 text-rose-700 dark:text-rose-300">
            🔓 <b>{t("shareManage.drawer.riskBanner")}</b>：{t("shareManage.drawer.riskBannerRest", { days: SHARE_DEFAULT_EXPIRY_DAYS })}
          </p>
        )}
        {item.status === "orphan" && (
          <p className="rounded-lg border border-amber-500/30 bg-amber-500/[0.07] px-3 py-2 text-xs leading-5 text-amber-700 dark:text-amber-300">
            {t("shareManage.drawer.orphanBanner")}
          </p>
        )}

        <section className="space-y-2">
          <p className="text-[11px] font-medium uppercase tracking-wide text-tx-tertiary">{t("shareManage.drawer.sectionLink")}</p>
          <code className="block break-all rounded-lg bg-app-hover/60 px-3 py-2 text-[11px] text-tx-secondary">{url}</code>
          {publicOrigin.risk !== "none" && (
            <p className="text-[11px] leading-4 text-amber-600 dark:text-amber-300">{t(`shareManage.originRisk.${publicOrigin.risk}`)}</p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => void copyLink()}><Copy size={13} className="mr-1.5" />{t("shareManage.drawer.copy")}</Button>
            <Button size="sm" variant="outline" onClick={() => window.open(url, "_blank", "noopener,noreferrer")}><ExternalLink size={13} className="mr-1.5" />{t("shareManage.drawer.previewVisitor")}</Button>
          </div>
        </section>

        <section className="space-y-1">
          <p className="text-[11px] font-medium uppercase tracking-wide text-tx-tertiary">{t("shareManage.drawer.sectionAccessControl")}</p>
          <DetailRow label={t("shareManage.drawer.label.status")}><span className={cn("inline-flex rounded-full border px-2 py-0.5 text-[11px]", meta.className)}>{t(`shareManage.status.${item.status}`)}</span></DetailRow>
          <DetailRow label={t("shareManage.drawer.label.visibility")}>{t(`shareManage.access.${item.access}`)}</DetailRow>
          <DetailRow label={t("shareManage.drawer.label.permission")}>{t(`shareManage.permission.${item.permission}`)}</DetailRow>
          <DetailRow label={t("shareManage.drawer.label.password")}>
            {item.hasPassword ? (
              canEditSettings ? (
                <span className="inline-flex items-center gap-1.5">
                  {t("shareManage.drawer.password.set")}
                  <button
                    type="button"
                    disabled={savingSettings}
                    onClick={() => void patchSettings({ password: null }, t("shareManage.drawer.password.cleared"))}
                    className="text-accent-primary underline-offset-4 hover:underline disabled:opacity-50"
                  >
                    {t("shareManage.drawer.password.clear")}
                  </button>
                </span>
              ) : t("shareManage.drawer.password.set")
            ) : canEditSettings ? (
              <button
                type="button"
                onClick={() => { setPasswordDraft(""); setPasswordEditing(true); }}
                className="text-accent-primary underline-offset-4 hover:underline"
              >
                {t("shareManage.drawer.password.unsetAction")}
              </button>
            ) : (
              t("shareManage.drawer.password.unset")
            )}
          </DetailRow>
          {passwordEditing && canEditSettings && (
            <div className="flex items-center gap-1.5 py-1">
              <Input
                type="password"
                autoFocus
                value={passwordDraft}
                onChange={(event) => setPasswordDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") void patchSettings({ password: passwordDraft }, t("shareManage.drawer.password.saved"));
                  if (event.key === "Escape") setPasswordEditing(false);
                }}
                placeholder={t("shareManage.drawer.password.placeholder")}
                className="h-7 min-w-0 flex-1 text-xs"
                aria-label={t("shareManage.drawer.password.aria")}
              />
              <Button
                size="sm"
                variant="outline"
                className="h-7 shrink-0"
                disabled={savingSettings || passwordDraft.trim().length < 4}
                onClick={() => void patchSettings({ password: passwordDraft }, t("shareManage.drawer.password.saved"))}
              >
                {t("shareManage.action.save")}
              </Button>
              <Button size="sm" variant="ghost" className="h-7 shrink-0" onClick={() => setPasswordEditing(false)}>{t("shareManage.action.cancel")}</Button>
            </div>
          )}
          <DetailRow label={t("shareManage.drawer.label.expires")}>{shareExpiryText(t, item.expiresAt)}</DetailRow>
          <DetailRow label={t("shareManage.drawer.label.maxViews")}>
            {item.maxViews === null ? (
              canEditSettings ? (
                <button
                  type="button"
                  onClick={() => { setMaxViewsDraft(""); setMaxViewsEditing(true); }}
                  className="text-accent-primary underline-offset-4 hover:underline"
                >
                  {t("shareManage.drawer.maxViews.unlimitedAction")}
                </button>
              ) : t("shareManage.drawer.maxViews.unlimited")
            ) : (
              <span className="inline-flex items-center gap-1.5">
                {item.maxViews}
                {canEditSettings && (
                  <>
                    <button
                      type="button"
                      onClick={() => { setMaxViewsDraft(String(item.maxViews)); setMaxViewsEditing(true); }}
                      className="text-accent-primary underline-offset-4 hover:underline"
                    >
                      {t("shareManage.drawer.maxViews.edit")}
                    </button>
                    <button
                      type="button"
                      disabled={savingSettings}
                      onClick={() => void patchSettings({ maxViews: null }, t("shareManage.drawer.maxViews.removed"))}
                      className="text-accent-primary underline-offset-4 hover:underline disabled:opacity-50"
                    >
                      {t("shareManage.action.cancel")}
                    </button>
                  </>
                )}
              </span>
            )}
          </DetailRow>
          {maxViewsEditing && canEditSettings && (
            <div className="flex items-center gap-1.5 py-1">
              <Input
                type="number"
                min={1}
                autoFocus
                value={maxViewsDraft}
                onChange={(event) => setMaxViewsDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") saveMaxViews();
                  if (event.key === "Escape") setMaxViewsEditing(false);
                }}
                placeholder={t("shareManage.drawer.maxViews.placeholder")}
                className="h-7 min-w-0 flex-1 text-xs"
                aria-label={t("shareManage.drawer.maxViews.aria")}
              />
              <Button size="sm" variant="outline" className="h-7 shrink-0" disabled={savingSettings} onClick={saveMaxViews}>{t("shareManage.action.save")}</Button>
              <Button size="sm" variant="ghost" className="h-7 shrink-0" onClick={() => setMaxViewsEditing(false)}>{t("shareManage.action.cancel")}</Button>
            </div>
          )}
          <DetailRow label={t("shareManage.drawer.label.object")}>{item.objectPath}</DetailRow>
          {item.capabilities && (
            <DetailRow label={t("shareManage.drawer.label.capabilities")}>
              {[
                item.capabilities.download ? t("shareManage.drawer.capability.download") : null,
                item.capabilities.comment ? t("shareManage.drawer.capability.comment") : null,
                item.capabilities.edit ? t("shareManage.drawer.capability.edit") : null,
                item.capabilities.reshare ? t("shareManage.drawer.capability.reshare") : null,
              ].filter(Boolean).join(" · ") || t("shareManage.drawer.capability.browseOnly")}
            </DetailRow>
          )}
          <div className="flex flex-wrap gap-2 pt-2">
            <Button size="sm" variant="outline" onClick={() => void act("expire", shareExpiresInDays(SHARE_DEFAULT_EXPIRY_DAYS))}>{t("shareManage.drawer.expireInDays", { days: SHARE_DEFAULT_EXPIRY_DAYS })}</Button>
            <Button size="sm" variant="outline" onClick={() => void act("expire", shareExpiresInDays(30))}>{t("shareManage.drawer.expireInDays", { days: 30 })}</Button>
          </div>
          {item.channel === "note_share" ? (
            <button type="button" onClick={() => onEditNote(item)} className="mt-1 inline-flex items-center gap-1 text-xs text-accent-primary underline-offset-4 hover:underline">
              <Pencil size={12} /> {t("shareManage.drawer.editInDialog")}
            </button>
          ) : (
            <p className="pt-1 text-[11px] leading-4 text-tx-tertiary">
              {item.channel === "attachment_share"
                ? t("shareManage.drawer.hint.attachment")
                : item.channel === "notebook_invite"
                  ? t("shareManage.drawer.hint.notebookInvite")
                  : item.channel === "notebook_publication"
                    ? t("shareManage.drawer.hint.notebookPublication")
                    : t("shareManage.drawer.hint.fileShare")}
            </p>
          )}
        </section>

        <section className="space-y-1">
          <p className="text-[11px] font-medium uppercase tracking-wide text-tx-tertiary">
            {t("shareManage.drawer.visits.title")}{visits?.supported
              ? t("shareManage.drawer.visits.count", { shown: visits.visits.length, total: visits.total })
              : ""}
          </p>
          <DetailRow label={t("shareManage.drawer.label.views")}>{shareViewsText(t, item)}</DetailRow>
          <DetailRow label={t("shareManage.drawer.label.lastSeen")}>{lastSeen
            || (item.viewCount === null ? t("shareManage.drawer.notCounted") : t("shareManage.drawer.none"))}</DetailRow>
          <DetailRow label={t("shareManage.drawer.label.createdAt")}>{formatShareDate(item.createdAt)}</DetailRow>
          <DetailRow label={t("shareManage.drawer.label.updatedAt")}>{formatShareDate(item.updatedAt)}</DetailRow>
          {visits?.supported && visits.visits.length > 0 && (
            <ul className="mt-2 divide-y divide-app-border overflow-hidden rounded-lg border border-app-border">
              {visits.visits.map((visit) => (
                <li
                  key={`${visit.session}-${visit.lastSeenAt}`}
                  className="flex items-start justify-between gap-3 px-3 py-1.5 text-[11px]"
                >
                  <span className="shrink-0 text-tx-tertiary">{formatShareLastSeen(visit.lastSeenAt) || "—"}</span>
                  <span className="flex min-w-0 items-center gap-1 text-right text-tx-secondary">
                    <Globe size={11} className="shrink-0 text-tx-tertiary" />
                    <span className="min-w-0 truncate">
                      {describeUserAgent(visit.userAgent, t("shareManage.userAgent.unknown"))}
                      {visit.ipPrefix ? ` · IP ${visit.ipPrefix}` : ""}
                      <span className="ml-1.5 text-tx-tertiary">#{visit.session}</span>
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}
          {visits?.supported && visits.visits.length === 0 && (
            <p className="pt-1 text-[11px] text-tx-tertiary">{t("shareManage.drawer.visits.empty")}</p>
          )}
          {visits && !visits.supported && (
            <p className="pt-1 text-[11px] text-tx-tertiary">{t("shareManage.drawer.visits.unsupported")}</p>
          )}
          {/* 原型这一行在明细末尾：失败尝试次数（密码爆破会自动限频） */}
          <DetailRow label={t("shareManage.drawer.label.failedAttempts")}>
            <span className={visits && visits.failedAttempts > 0 ? "text-rose-600 dark:text-rose-300" : undefined}>
              {visits ? t("shareManage.drawer.visits.failedTimes", { count: visits.failedAttempts }) : "—"}
            </span>
            <span className="text-tx-tertiary">{t("shareManage.drawer.visits.rateLimitNote")}</span>
          </DetailRow>
        </section>

        {item.channel !== "attachment_bare" && (
          <section className="space-y-2 border-t border-app-border pt-4">
            <p className="text-[11px] font-medium uppercase tracking-wide text-tx-tertiary">{t("shareManage.drawer.sectionDanger")}</p>
            <div className="flex flex-wrap gap-2">
              {item.channel === "note_share" && (
                <>
                  <Button size="sm" variant="outline" onClick={() => void rotateToken()}><RefreshCw size={13} className="mr-1.5" />{t("shareManage.drawer.rotateLink")}</Button>
                  <Button size="sm" variant="outline" disabled={item.viewCount === null || item.viewCount === 0} onClick={() => void resetViews()}><RotateCcw size={13} className="mr-1.5" />{t("shareManage.drawer.resetViews")}</Button>
                </>
              )}
              {item.channel === "attachment_share" && (
                <Button size="sm" variant="outline" disabled={item.viewCount === null || item.viewCount === 0} onClick={() => void resetViews()}><RotateCcw size={13} className="mr-1.5" />{t("shareManage.drawer.resetViews")}</Button>
              )}
              {item.channel !== "note_share" && (
                <Button size="sm" variant="outline" onClick={() => void act("disable")}><PowerOff size={13} className="mr-1.5" />{t("shareManage.drawer.disable")}</Button>
              )}
              <Button size="sm" variant="outline" className="text-rose-600 dark:text-rose-300" onClick={() => void act("delete")}><Trash2 size={13} className="mr-1.5" />{t("shareManage.drawer.deleteShare")}</Button>
            </div>
          </section>
        )}
      </div>
    </aside>
  );
}
