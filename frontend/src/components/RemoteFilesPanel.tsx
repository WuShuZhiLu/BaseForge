/**
 * 远程文件 —— 文件里的「远程」来源视图（内核能力，非插件）。
 *
 * 布局：顶栏 / 工具条 / 面包屑 / 文件列表 / 右侧文本编辑器，全部与本地「文件」视图同一套
 * 节奏（h-12 顶栏带 32px 图标方块与状态徽章、h-10 工具条：搜索 + 分割线 + 统计 + 排序、
 * 列表带表头与复选框），这样两个来源切换时不会像换了个产品。
 *
 * 存储（源）不在这里切换，统一放侧栏「存储」分组（filesUi 的 remoteSourceId），
 * 与侧栏「来源」的选择模型一致；本面板只负责当前源的文件浏览与编辑。
 *
 * 所有远程操作走后端 /api/remote-files 代理：凭据只在服务端加密存储，前端永不见明文。
 * 支持源（按常用顺序）：WebDAV、SMB、百度网盘（直连，建议改用 OpenList + WebDAV）。
 */
import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { alert, confirm } from "@/components/ui/confirm";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MenuItem, MenuSurface } from "@/components/ui/menu";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import {
  AlertTriangle,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Cloud,
  Download,
  FileText,
  GitCompare,
  Folder,
  FolderPlus,
  Loader2,
  NotebookPen,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Search,
  Settings2,
  Square,
  Trash2,
  X,
  ArrowDownUp,
  MoreHorizontal,
  Settings,
} from "lucide-react";

import { api, getCurrentWorkspace } from "@/lib/api";
import { navigateToAppPath } from "@/lib/appPathNavigation";
import { toSpaceSegment } from "@/lib/spaceKey";
import { invalidateRemoteNoteLinks, setRemoteNoteLinksCache } from "@/lib/remoteNoteSync";
import RemoteLinkDialog, { rememberRemoteLinkNotebook, type RemoteLinkTarget } from "@/components/RemoteLinkDialog";
import { markdownToTiptapJSON, normalizeToMarkdown } from "@/lib/contentFormat";
import { isEncryptedNoteFormat } from "@/lib/encryptedNotes/noteDocument";
import {
  FILE_REMOTE_SORT_OPTIONS,
  filterSortRemoteEntries,
  getFilesRemoteSort,
  getFilesRemoteSourceId,
  getFilesRemoteTime,
  getFilesRemoteTypes,
  getFilesUiVersion,
  setFilesUi,
  subscribeFilesUi,
  type FilesRemoteSortKey,
} from "@/features/files/filesUi";
import type { RemoteFileEntry, RemoteNoteLink, RemoteRoot, RemoteSourcePublic } from "@/types";

type SourceType = "webdav" | "baidu" | "smb";

/** 类型顺序按实际使用频率排；百度网盘直连不再开放新增，已配置的源仍可查看编辑 */
const SOURCE_TYPE_ORDER: SourceType[] = ["webdav", "smb"];

const SOURCE_TYPE_LABEL_KEY: Record<SourceType, string> = {
  webdav: "filesUi.sourceType.webdav",
  smb: "filesUi.sourceType.smb",
  baidu: "filesUi.sourceType.baidu",
};

/** 远程排序项 → 文案 key（选项常量在 features/files/filesUi，仅映射不复制文案） */
const REMOTE_SORT_LABEL_KEY: Record<FilesRemoteSortKey, string> = {
  name_asc: "filesUi.sort.nameAsc",
  name_desc: "filesUi.sort.nameDesc",
  modified_desc: "filesUi.sort.modifiedDesc",
  size_desc: "filesUi.sort.sizeDesc",
};

interface SourceDraft {
  id?: string;
  type: SourceType;
  name: string;
  baseUrl: string;
  username: string;
  /** WebDAV/SMB 密码；百度网盘源时忽略 */
  password: string;
  /** 百度网盘 access_token；WebDAV/SMB 源时忽略 */
  accessToken: string;
  /** SMB 主机（IP 或主机名），共享由「浏览共享」列出后选择，不手填 */
  smbHost: string;
  /** SMB 共享名（可多选：一个设备上文件分散在几个共享时不用配多遍） */
  smbShares: string[];
  /** SMB 域/工作组（可选） */
  domain: string;
  rootPath: string;
  /** WebDAV 多根目录（有值即多根模式：路径第一段是 name） */
  rootPaths: RemoteRoot[];
  /** 百度 OAuth：API Key */
  clientId: string;
  /** 百度 OAuth：Secret Key（仅表单内，保存时加密上传） */
  clientSecret: string;
  /** 百度 OAuth：refresh_token（换令牌后自动填入） */
  refreshToken: string;
  /** 百度 OAuth：access_token 过期时间（换令牌后自动填入） */
  tokenExpiresAt: string;
  /** 授权码输入（临时，不保存） */
  oauthCode: string;
}

const emptyDraft = (type: SourceType = "webdav"): SourceDraft => ({
  type,
  name: "",
  baseUrl: "",
  username: "",
  password: "",
  accessToken: "",
  domain: "",
  rootPath: "",
  rootPaths: [],
  smbHost: "",
  smbShares: [],
  clientId: "",
  clientSecret: "",
  refreshToken: "",
  tokenExpiresAt: "",
  oauthCode: "",
});

/** 浏览态路径（相对 baseUrl）→ 远端绝对路径（以 / 开头） */
function toRemoteRootPath(raw: string): string {
  const rel = String(raw ?? "").replace(/^\/+|\/+$/g, "");
  return rel ? `/${rel}` : "/";
}

/** 追加一个根目录：别名取末段，重名自动加序号 */
function appendRoot(list: RemoteRoot[], remotePath: string): RemoteRoot[] {
  if (list.some((root) => root.path === remotePath)) return list;
  const base = remotePath === "/" ? "根目录" : remotePath.split("/").filter(Boolean).pop() || "目录";
  let name = base;
  for (let seq = 2; list.some((root) => root.name === name); seq += 1) name = `${base}-${seq}`;
  return [...list, { name, path: remotePath }];
}

/**
 * 目录列表会话缓存：同一存储的同一路径复用结果——回根目录、来回切目录都直接秒开；
 * 显式刷新与增删改会强制重拉。超过 TTL 后先展示旧内容，再后台静默刷新（SWR）。
 */
const REMOTE_DIR_CACHE_TTL_MS = 30_000;
const REMOTE_DIR_CACHE_MAX = 60;
const remoteDirCache = new Map<string, { entries: RemoteFileEntry[]; at: number }>();

function dirCacheKey(sourceId: string, path: string): string {
  return `${sourceId}\u0000${path}`;
}

function rememberDir(key: string, entries: RemoteFileEntry[]): void {
  remoteDirCache.delete(key);
  remoteDirCache.set(key, { entries, at: Date.now() });
  while (remoteDirCache.size > REMOTE_DIR_CACHE_MAX) {
    const oldest = remoteDirCache.keys().next().value;
    if (oldest === undefined) break;
    remoteDirCache.delete(oldest);
  }
}

const TEXT_EXTS = new Set([
  "md", "markdown", "txt", "json", "csv", "log", "yml", "yaml", "html", "htm", "css", "js", "ts",
  "py", "sh", "bat", "ini", "toml", "xml", "sql", "conf",
]);

/** 与后端 isProbablyTextFile 同口径：文本类扩展名才可导入为笔记 */
function isTextFileName(name: string): boolean {
  const ext = name.includes(".") ? name.split(".").pop()!.toLowerCase() : "";
  return ext === "" || TEXT_EXTS.has(ext);
}

/** PDF / Word（docx）原件可链接进知识库；doc 老格式与表格演示文稿暂不支持 */
function remoteDocKind(name: string): "pdf" | "docx" | null {
  const ext = name.includes(".") ? name.split(".").pop()!.toLowerCase() : "";
  if (ext === "pdf") return "pdf";
  if (ext === "docx") return "docx";
  return null;
}

/** 取远程二进制原件为 File（链接 PDF / Word 时用） */
async function fetchRemoteFileAsFile(sourceId: string, entry: RemoteFileEntry): Promise<File> {
  const res = await api.readRemoteFileBase64(sourceId, entry.path);
  const bytes = Uint8Array.from(atob(res.contentBase64), (ch) => ch.charCodeAt(0));
  return new File([bytes], entry.name, { type: "application/octet-stream" });
}

/** FNV-1a 32bit 字符串哈希（同步三态对比用，碰撞概率对单用户可接受） */
function fnvHash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0") + ":" + s.length.toString(16);
}

/**
 * 目标知识库里已占用标题 → 加 (2)(3) 后缀。
 *
 * 远程目录里不同子目录可以有同名文件（README.md 到处都是），
 * 链接进同一个知识库后如果都叫「README」，靠标题就分不出谁是谁了。
 */
function uniqueNoteTitle(base: string, used: Set<string>): string {
  if (!used.has(base)) return base;
  for (let index = 2; index < 100; index += 1) {
    const candidate = `${base} (${index})`;
    if (!used.has(candidate)) return candidate;
  }
  return `${base} (${Date.now().toString(36)})`;
}

function formatSize(bytes: number): string {
  if (!bytes) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function formatTime(iso: string | null): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString();
  } catch {
    return "—";
  }
}

const BS = String.fromCharCode(92);

/** 跳到知识库里的某条笔记（远程投影笔记的落点）：/kb/:space/:kb/notes/:noteId */
function navigateToNote(noteId: string, notebookId?: string): void {
  const space = toSpaceSegment(getCurrentWorkspace());
  if (!notebookId) {
    navigateToAppPath(`/kb/${encodeURIComponent(space)}`);
    return;
  }
  // 链接映射刚变过：让编辑器侧的缓存失效，打开时才会按新基线判断三态
  invalidateRemoteNoteLinks();
  navigateToAppPath(
    `/kb/${encodeURIComponent(space)}/${encodeURIComponent(notebookId)}/notes/${encodeURIComponent(noteId)}`,
  );
}

/** 编辑已有源时把 UNC / smb:// 地址拆回主机与共享名（历史数据只有 baseUrl） */
function splitSmbBaseUrl(baseUrl: string): { host: string; share: string } {
  const raw = String(baseUrl || "").trim();
  const smb = raw.match(/^smb:\/\/([^/:?#]+)(?::\d+)?\/(.+)$/i);
  if (smb) return { host: smb[1], share: smb[2].split(/[\\/]/).filter(Boolean)[0] || "" };
  const parts = raw.replace(/^\\+/, "").split(/[\\/]/).filter(Boolean);
  return { host: parts[0] || "", share: parts[1] || "" };
}

/** 类型选择：项目统一下拉浮层（不用原生 select） */
function TypeSelect({ value, onChange }: { value: SourceType; onChange: (value: SourceType) => void }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <div className="relative shrink-0">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex h-7 items-center gap-1 rounded-md border border-app-border bg-app-bg px-2 text-[11.5px] text-tx-secondary hover:bg-app-hover"
      >
        <span className="whitespace-nowrap font-medium text-tx-primary">{t(SOURCE_TYPE_LABEL_KEY[value])}</span>
        <ChevronDown size={12} className={cn("shrink-0 transition-transform", open && "rotate-180")} />
      </button>
      {open ? (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <MenuSurface className="absolute left-0 top-full z-50 mt-1 w-52">
            {SOURCE_TYPE_ORDER.map((type) => (
              <MenuItem
                key={type}
                label={t(SOURCE_TYPE_LABEL_KEY[type])}
                checked={type === value}
                onClick={() => { onChange(type); setOpen(false); }}
              />
            ))}
          </MenuSurface>
        </>
      ) : null}
    </div>
  );
}

function Overlay({ onClose, children }: { onClose: () => void; children: React.ReactNode }) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {children}
    </div>
  );
}

/** ============ 源管理对话框 ============ */
function SourceManager(props: {
  sources: RemoteSourcePublic[];
  onClose: () => void;
  onChanged: () => void;
}) {
  const { sources, onClose, onChanged } = props;
  const { t } = useTranslation();
  const [draft, setDraft] = useState<SourceDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [testState, setTestState] = useState<Record<string, string>>({});
  const [shareOptions, setShareOptions] = useState<Array<{ name: string; comment: string }>>([]);
  const [sharesLoading, setSharesLoading] = useState(false);
  const [browsed, setBrowsed] = useState(false);
  /** WebDAV 目录浏览：连接后逐层浏览，选根路径 */
  const [webdavBrowsed, setWebdavBrowsed] = useState(false);
  const [webdavBrowsePath, setWebdavBrowsePath] = useState("");
  const [webdavEntries, setWebdavEntries] = useState<RemoteFileEntry[]>([]);
  const [webdavLoading, setWebdavLoading] = useState(false);
  /** 手动添加根目录的输入框 */
  const [rootInput, setRootInput] = useState("");

  /**
   * 「连接」= SMB 添加流程的主按钮：一次动作同时完成连通性验证与共享枚举。
   * 失败时按网络不可达 / 认证失败 / 协议不兼容分类给出可操作的提示。
   */
  const browseShares = useCallback(async () => {
    if (!draft) return;
    const host = draft.smbHost.trim();
    if (!host) { setError(t("filesUi.sourceManager.errorSmbHost")); return; }
    setSharesLoading(true);
    setError("");
    setNotice(t("filesUi.sourceManager.noticeConnectingShares"));
    try {
      const res = await api.listSmbShares({
        host,
        username: draft.username.trim(),
        password: draft.password,
        domain: draft.domain.trim(),
        ...(draft.id ? { sourceId: draft.id } : {}),
      });
      setShareOptions(res.shares);
      setBrowsed(true);
      // 已保存过共享的源：新枚举结果里保留原选择；否则默认全选（用户说「一个或多个」，
      // 全选最省事，不想用的再点掉）
      setDraft((cur) => {
        if (!cur) return cur;
        const names = res.shares.map((share) => share.name);
        const kept = cur.smbShares.filter((name) => names.includes(name));
        return { ...cur, smbShares: kept.length ? kept : names };
      });
      setNotice(res.shares.length
        ? t("filesUi.sourceManager.noticeSharesFound", { count: res.shares.length })
        : t("filesUi.sourceManager.noticeSharesEmpty"));
    } catch (err: any) {
      setShareOptions([]);
      setBrowsed(false);
      setNotice("");
      setError(err?.message || t("filesUi.sourceManager.errorConnect"));
    } finally {
      setSharesLoading(false);
    }
  }, [draft, t]);

  /** WebDAV「连接」：验证连通性并列出指定路径的直接子项（逐层浏览选根路径） */
  const browseWebdav = useCallback(async (path: string) => {
    if (!draft) return;
    if (draft.type !== "webdav") return;
    if (!draft.baseUrl.trim() && !draft.id) { setError(t("filesUi.sourceManager.errorBaseUrl")); return; }
    setWebdavLoading(true);
    setError("");
    setNotice(t("filesUi.sourceManager.noticeConnectingDirs"));
    try {
      const res = await api.listWebdavDir({
        baseUrl: draft.baseUrl.trim(),
        username: draft.username.trim(),
        password: draft.password,
        path,
        ...(draft.id ? { sourceId: draft.id } : {}),
      });
      setWebdavEntries(res.entries);
      setWebdavBrowsePath(res.path);
      setWebdavBrowsed(true);
      setNotice(res.entries.length
        ? t("filesUi.sourceManager.noticeDirsFound")
        : t("filesUi.sourceManager.noticeDirEmpty"));
    } catch (err: any) {
      setWebdavBrowsed(false);
      setWebdavEntries([]);
      setNotice("");
      setError(err?.message || t("filesUi.sourceManager.errorConnect"));
    } finally {
      setWebdavLoading(false);
    }
  }, [draft, t]);

  const browseWebdavParent = useCallback(() => {
    if (!webdavBrowsePath) return;
    const parts = webdavBrowsePath.split("/").filter(Boolean);
    parts.pop();
    void browseWebdav(parts.join("/"));
  }, [webdavBrowsePath, browseWebdav]);

  /** WebDAV 根目录多选：已选则移除，未选则追加 */
  const toggleWebdavRoot = useCallback((path: string) => {
    const remotePath = toRemoteRootPath(path);
    setDraft((cur) => {
      if (!cur) return cur;
      return cur.rootPaths.some((root) => root.path === remotePath)
        ? { ...cur, rootPaths: cur.rootPaths.filter((root) => root.path !== remotePath) }
        : { ...cur, rootPaths: appendRoot(cur.rootPaths, remotePath) };
    });
  }, []);

  /** 浏览结果里的子目录（只有目录能当根） */
  const webdavFolders = useMemo(() => webdavEntries.filter((entry) => entry.isFolder), [webdavEntries]);

  const rootSelected = useCallback(
    (path: string) => Boolean(draft?.rootPaths.some((root) => root.path === toRemoteRootPath(path))),
    [draft],
  );

  const addRootFromInput = useCallback(() => {
    const raw = rootInput.trim();
    if (!raw) return;
    setDraft((cur) => (cur ? { ...cur, rootPaths: appendRoot(cur.rootPaths, toRemoteRootPath(raw)) } : cur));
    setRootInput("");
  }, [rootInput]);

  /** 共享多选的可选项：已保存但远端已列举不到的共享也要显示（否则用户无法取消它） */
  const shareChoices = useMemo(() => {
    const listed = new Set(shareOptions.map((share) => share.name));
    const missing = (draft?.smbShares ?? [])
      .filter((name) => !listed.has(name))
      .map((name) => ({ name, comment: t("filesUi.sourceManager.shareMissing") }));
    return [...shareOptions, ...missing];
  }, [shareOptions, draft?.smbShares, t]);

  const toggleShare = useCallback((name: string) => {
    setDraft((cur) => {
      if (!cur) return cur;
      return {
        ...cur,
        smbShares: cur.smbShares.includes(name)
          ? cur.smbShares.filter((item) => item !== name)
          : [...cur.smbShares, name],
      };
    });
  }, []);

  const save = useCallback(async () => {
    if (!draft) return;
    if (!draft.name.trim()) { setError(t("filesUi.sourceManager.errorName")); return; }
    if (draft.type === "smb" && (draft.smbShares.length === 0 || !draft.smbHost.trim())) {
      setError(t("filesUi.sourceManager.errorSelectShare"));
      return;
    }
    if (draft.type === "webdav" && !/^https?:\/\//i.test(draft.baseUrl.trim())) {
      setError(t("filesUi.sourceManager.errorWebdavUrl"));
      return;
    }
    setBusy(true);
    setError("");
    try {
      await api.saveRemoteFileSource({
        id: draft.id,
        type: draft.type,
        name: draft.name.trim(),
        baseUrl: draft.type === "smb" ? "" : draft.baseUrl.trim(),
        // SMB 只传主机 + 共享列表，由后端决定落库形态（单共享沿用历史 UNC）
        ...(draft.type === "smb" ? { host: draft.smbHost.trim(), shares: draft.smbShares } : {}),
        username: draft.username,
        rootPath: draft.type === "webdav" && draft.rootPaths.length > 0 ? "" : draft.rootPath,
        ...(draft.type === "webdav" && draft.rootPaths.length > 0 ? { rootPaths: draft.rootPaths } : {}),
        ...(draft.domain ? { domain: draft.domain } : {}),
        ...(draft.password ? { password: draft.password } : {}),
        ...(draft.accessToken ? { accessToken: draft.accessToken } : {}),
        ...(draft.clientId ? { clientId: draft.clientId } : {}),
        ...(draft.clientSecret ? { clientSecret: draft.clientSecret } : {}),
        ...(draft.refreshToken ? { refreshToken: draft.refreshToken } : {}),
        ...(draft.tokenExpiresAt ? { tokenExpiresAt: draft.tokenExpiresAt } : {}),
      });
      setDraft(null);
      setNotice("");
      onChanged();
    } catch (err: any) {
      setError(err?.message || t("filesUi.sourceManager.errorSave"));
    } finally {
      setBusy(false);
    }
  }, [draft, onChanged, t]);

  /** 百度 OAuth：打开授权页（oob，授权码由用户复制） */
  const openBaiduAuthorize = useCallback(async () => {
    if (!draft?.clientId) { setError(t("filesUi.sourceManager.errorApiKey")); return; }
    try {
      const res = await api.getBaiduAuthorizeUrl(draft.clientId);
      window.open(res.url, "_blank");
    } catch (err: any) {
      setError(err?.message || t("filesUi.sourceManager.errorAuthorizeUrl"));
    }
  }, [draft, t]);

  /** 百度 OAuth：授权码换令牌，自动填入表单 */
  const exchangeBaiduCode = useCallback(async () => {
    if (!draft) return;
    if (!draft.oauthCode.trim() || !draft.clientId || !draft.clientSecret) {
      setError(t("filesUi.sourceManager.errorExchangeRequired"));
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await api.exchangeBaiduToken(draft.oauthCode.trim(), draft.clientId, draft.clientSecret);
      setDraft({
        ...draft,
        accessToken: res.accessToken,
        refreshToken: res.refreshToken,
        tokenExpiresAt: new Date(Date.now() + res.expiresIn * 1000).toISOString(),
        oauthCode: "",
      });
      setNotice(t("filesUi.sourceManager.noticeTokenFilled"));
    } catch (err: any) {
      setError(err?.message || t("filesUi.sourceManager.errorExchange"));
    } finally {
      setBusy(false);
    }
  }, [draft, t]);

  const removeSource = useCallback(async (source: RemoteSourcePublic) => {
    const ok = await confirm({
      title: t("filesUi.sourceManager.deleteTitle", { name: source.name }),
      description: t("filesUi.sourceManager.deleteDesc"),
      confirmText: t("filesUi.delete"),
    });
    if (!ok) return;
    try {
      await api.deleteRemoteFileSource(source.id);
      onChanged();
    } catch (err: any) {
      setError(err?.message || t("filesUi.sourceManager.errorDelete"));
    }
  }, [onChanged, t]);

  /** 源级健康检查：用已保存凭据探测连通性 */
  const testSource = useCallback(async (source: RemoteSourcePublic) => {
    setTestState((prev) => ({ ...prev, [source.id]: t("filesUi.sourceManager.testTesting") }));
    try {
      const res = await api.testRemoteSourceById(source.id);
      setTestState((prev) => ({ ...prev, [source.id]: t("filesUi.sourceManager.testOk", { latency: res.latencyMs }) }));
    } catch (err: any) {
      setTestState((prev) => ({ ...prev, [source.id]: err?.message || t("filesUi.sourceManager.errorConnect") }));
    }
  }, [t]);

  const editSource = useCallback((source: RemoteSourcePublic) => {
    const legacy = source.type === "smb" ? splitSmbBaseUrl(source.baseUrl) : { host: "", share: "" };
    setDraft({
      id: source.id,
      type: source.type,
      name: source.name,
      baseUrl: source.baseUrl,
      username: source.username,
      password: "",
      accessToken: "",
      domain: source.domain || "",
      rootPath: source.rootPath,
      rootPaths: source.rootPaths || [],
      smbHost: source.host || legacy.host,
      smbShares: source.shares && source.shares.length > 0 ? source.shares : (legacy.share ? [legacy.share] : []),
      clientId: source.clientId || "",
      clientSecret: "",
      refreshToken: "",
      tokenExpiresAt: "",
      oauthCode: "",
    });
    setShareOptions([]);
    setBrowsed(false);
    setNotice("");
    setError("");
  }, []);

  const sourceSubtitle = (source: RemoteSourcePublic) => {
    if (source.type === "baidu") return t("filesUi.sourceManager.baiduSubtitle");
    if (source.type === "smb") {
      if (source.host) return t("filesUi.sourceManager.shareCount", { host: source.host, count: source.shares?.length ?? 0 });
      return source.baseUrl;
    }
    return source.rootPaths && source.rootPaths.length > 0
      ? t("filesUi.sourceManager.rootCountSubtitle", { baseUrl: source.baseUrl, count: source.rootPaths.length })
      : source.baseUrl;
  };

  return (
    <Overlay onClose={onClose}>
      <div className="flex max-h-[82vh] w-[600px] flex-col overflow-hidden rounded-xl border border-app-border bg-app-elevated shadow-2xl">
        <div className="flex h-12 shrink-0 items-center gap-2 border-b border-app-border px-4">
          <Settings2 size={15} className="text-accent-primary" />
          <span className="text-[13px] font-semibold text-tx-primary">{t("filesUi.storageManagerTitle")}</span>
          <span className="flex-1" />
          <button
            type="button"
            className="rounded p-1 text-tx-tertiary hover:bg-app-hover hover:text-tx-secondary"
            onClick={onClose}
            aria-label={t("filesUi.close")}
          >
            <X size={15} />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
          {sources.length === 0 && !draft ? (
            <p className="py-6 text-center text-xs text-tx-tertiary">{t("filesUi.sourceManager.emptySources")}</p>
          ) : null}

          {sources.map((source) => (
            <div
              key={source.id}
              className="mb-1.5 flex items-center gap-2 rounded-lg border border-app-border px-3 py-2 hover:bg-app-hover/40"
            >
              <span className="shrink-0 rounded-md bg-app-hover px-1.5 py-0.5 text-[10px] font-medium text-tx-tertiary">
                {source.type === "smb"
                  ? t("filesUi.sourceType.smb")
                  : source.type === "webdav"
                    ? t("filesUi.sourceType.webdav")
                    : t("filesUi.sourceType.baiduShort")}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-medium text-tx-primary">{source.name}</p>
                <p className="truncate text-[10.5px] text-tx-tertiary">
                  {sourceSubtitle(source)}
                  {source.rootPath ? t("filesUi.sourceManager.rootPathSuffix", { path: source.rootPath }) : ""}
                </p>
                {source.credentialState === "unreadable" ? (
                  <p className="flex items-center gap-1 text-[10.5px] text-amber-600 dark:text-amber-400">
                    <AlertTriangle size={11} /> {t("filesUi.credentialUnreadable")}
                  </p>
                ) : null}
                {testState[source.id] ? (
                  <p className="truncate text-[10.5px] text-emerald-500">{testState[source.id]}</p>
                ) : null}
              </div>
              <button
                type="button"
                title={t("filesUi.sourceManager.testConnect")}
                className="rounded p-1 text-tx-tertiary hover:bg-app-hover hover:text-tx-secondary"
                onClick={() => void testSource(source)}
              >
                <RefreshCw size={13} />
              </button>
              <button
                type="button"
                title={t("filesUi.edit")}
                className="rounded p-1 text-tx-tertiary hover:bg-app-hover hover:text-tx-secondary"
                onClick={() => editSource(source)}
              >
                <Pencil size={13} />
              </button>
              <button
                type="button"
                title={t("filesUi.delete")}
                className="rounded p-1 text-tx-tertiary hover:bg-red-50 hover:text-red-500 dark:hover:bg-red-900/30"
                onClick={() => void removeSource(source)}
              >
                <Trash2 size={13} />
              </button>
            </div>
          ))}

          {draft ? (
            <div className="mt-3 space-y-2 rounded-lg border border-app-border p-3">
              <div className="flex items-center gap-2">
                <TypeSelect
                  value={draft.type}
                  onChange={(type) => {
                    if (type === draft.type) return;
                    // 类型不可变：切类型即当新建，丢掉旧源的 id/地址/凭据与浏览结果，避免串类型
                    setDraft({ ...emptyDraft(type), name: draft.name, username: draft.username });
                    setShareOptions([]);
                    setBrowsed(false);
                    setWebdavBrowsed(false);
                    setWebdavBrowsePath("");
                    setWebdavEntries([]);
                    setError("");
                    setNotice("");
                  }}
                />
                <Input
                  className="h-7 min-w-0 flex-1 text-xs"
                  placeholder={t("filesUi.sourceManager.placeholderName")}
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                />
              </div>

              {draft.type === "smb" ? (
                <>
                  <div className="flex gap-2">
                    <Input
                      className="h-7 min-w-0 flex-1 text-xs"
                      placeholder={t("filesUi.sourceManager.placeholderHost")}
                      value={draft.smbHost}
                      onChange={(e) => setDraft({ ...draft, smbHost: e.target.value })}
                    />
                  </div>
                  <div className="flex gap-2">
                    <Input
                      className="h-7 min-w-0 flex-1 text-xs"
                      placeholder={t("filesUi.sourceManager.placeholderUsername")}
                      value={draft.username}
                      onChange={(e) => setDraft({ ...draft, username: e.target.value })}
                    />
                    <Input
                      type="password"
                      className="h-7 min-w-0 flex-1 text-xs"
                      placeholder={t(draft.id ? "filesUi.sourceManager.placeholderPasswordKeep" : "filesUi.sourceManager.placeholderPassword")}
                      value={draft.password}
                      onChange={(e) => setDraft({ ...draft, password: e.target.value })}
                    />
                    <Input
                      className="h-7 w-24 shrink-0 text-xs"
                      placeholder={t("filesUi.sourceManager.placeholderDomain")}
                      value={draft.domain}
                      onChange={(e) => setDraft({ ...draft, domain: e.target.value })}
                    />
                  </div>

                  {/* 共享多选：一个设备上的文件可能分散在几个共享，全都挂到一个源里。
                      已保存但远端已删除的共享也列入，方便直接取消勾选。 */}
                  {shareChoices.length > 0 ? (
                    <div className="rounded-md border border-app-border">
                      <div className="flex items-center justify-between border-b border-app-border px-2 py-1 text-[10.5px] text-tx-tertiary">
                        <span>{t("filesUi.sourceManager.sharesLabel")}</span>
                        <span className="tabular-nums">{t("filesUi.sourceManager.sharesSelected", { selected: draft.smbShares.length, total: shareChoices.length })}</span>
                      </div>
                      <div className="max-h-40 overflow-y-auto p-1">
                        {shareChoices.map((share) => {
                          const checked = draft.smbShares.includes(share.name);
                          return (
                            <button
                              key={share.name}
                              type="button"
                              onClick={() => toggleShare(share.name)}
                              className={cn(
                                "flex w-full items-center gap-2 rounded px-1.5 py-1 text-left text-[11.5px] hover:bg-app-hover",
                                checked ? "text-tx-primary" : "text-tx-secondary",
                              )}
                            >
                              {checked ? <CheckSquare size={13} className="shrink-0 text-accent-primary" /> : <Square size={13} className="shrink-0 text-tx-tertiary" />}
                              <span className="min-w-0 flex-1 truncate">{share.name}</span>
                              {share.comment ? <span className="max-w-[45%] truncate text-[10px] text-tx-tertiary">{share.comment}</span> : null}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ) : null}

                  <details className="rounded border border-app-border px-2 py-1 text-[11px]">
                    <summary className="cursor-pointer select-none text-tx-tertiary">{t("filesUi.sourceManager.advancedShareRoot")}</summary>
                    <div className="mt-1.5">
                      <Input
                        className="h-7 w-full text-xs"
                        placeholder={t("filesUi.sourceManager.placeholderShareRoot")}
                        value={draft.rootPath}
                        onChange={(e) => setDraft({ ...draft, rootPath: e.target.value })}
                      />
                    </div>
                  </details>
                </>
              ) : draft.type === "webdav" ? (
                <>
                  <Input
                    className="h-7 w-full text-xs"
                    placeholder={t("filesUi.sourceManager.placeholderBaseUrl")}
                    value={draft.baseUrl}
                    onChange={(e) => setDraft({ ...draft, baseUrl: e.target.value })}
                  />
                  <div className="flex gap-2">
                    <Input
                      className="h-7 min-w-0 flex-1 text-xs"
                      placeholder={t("filesUi.sourceManager.placeholderUsername")}
                      value={draft.username}
                      onChange={(e) => setDraft({ ...draft, username: e.target.value })}
                    />
                    <Input
                      type="password"
                      className="h-7 min-w-0 flex-1 text-xs"
                      placeholder={t(draft.id ? "filesUi.sourceManager.placeholderPasswordKeep" : "filesUi.sourceManager.placeholderPassword")}
                      value={draft.password}
                      onChange={(e) => setDraft({ ...draft, password: e.target.value })}
                    />
                  </div>

                  {/* 目录浏览：连接后逐层浏览，勾选要挂载的目录（可多选） */}
                  {webdavBrowsed ? (
                    <div className="rounded-md border border-app-border">
                      <div className="flex items-center justify-between border-b border-app-border px-2 py-1 text-[10.5px] text-tx-tertiary">
                        <button
                          type="button"
                          className="truncate hover:text-accent-primary"
                          onClick={() => browseWebdavParent()}
                        >
                          {webdavBrowsePath || t("filesUi.rootCrumb")}
                        </button>
                        <span className="shrink-0 tabular-nums">{t("filesUi.sourceManager.rootSelectedCount", { count: draft.rootPaths.length })}</span>
                      </div>
                      <div className="max-h-40 overflow-y-auto p-1">
                        {/* 服务器根不需要作为挂载项：不选任何根时源本身就指向服务器根，
                            再勾一个「根目录」只会多一层虚拟目录。只在子目录里给「选当前目录」。 */}
                        {webdavBrowsePath ? (
                          <button
                            type="button"
                            onClick={() => toggleWebdavRoot(webdavBrowsePath)}
                            className="flex w-full items-center gap-2 rounded px-1.5 py-1 text-left text-[11.5px] text-tx-secondary hover:bg-app-hover hover:text-tx-primary"
                          >
                            {rootSelected(webdavBrowsePath) ? <CheckSquare size={13} className="shrink-0 text-accent-primary" /> : <Square size={13} className="shrink-0 text-tx-tertiary" />}
                            <Folder size={13} className="shrink-0 text-amber-500" />
                            <span className="min-w-0 flex-1 truncate">{t("filesUi.sourceManager.rootPickCurrent", { path: webdavBrowsePath })}</span>
                          </button>
                        ) : null}
                        {webdavFolders.length === 0 ? (
                          <p className="px-1.5 py-2 text-[11px] text-tx-tertiary">{t("filesUi.sourceManager.rootNoSubfolder")}</p>
                        ) : (
                          webdavFolders.map((folder) => {
                            const checked = rootSelected(folder.path);
                            return (
                              <div
                                key={folder.path}
                                className="flex items-center gap-2 rounded px-1.5 py-1 text-[11.5px] hover:bg-app-hover"
                              >
                                <button
                                  type="button"
                                  className="shrink-0"
                                  onClick={() => toggleWebdavRoot(folder.path)}
                                >
                                  {checked ? <CheckSquare size={13} className="text-accent-primary" /> : <Square size={13} className="text-tx-tertiary" />}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => browseWebdav(folder.path)}
                                  className="flex min-w-0 flex-1 items-center gap-2 text-left text-tx-secondary hover:text-tx-primary"
                                >
                                  <Folder size={13} className="shrink-0 text-amber-500" />
                                  <span className="min-w-0 flex-1 truncate">{folder.name}</span>
                                </button>
                              </div>
                            );
                          })
                        )}
                      </div>
                    </div>
                  ) : null}

                  <details className="rounded border border-app-border px-2 py-1 text-[11px]">
                    <summary className="cursor-pointer select-none truncate text-tx-tertiary">
                      {draft.rootPaths.length > 0
                        ? t("filesUi.sourceManager.advancedRootsSelected", { count: draft.rootPaths.length })
                        : t("filesUi.sourceManager.advancedRoots")}
                    </summary>
                    <div className="mt-1.5 space-y-1.5">
                      {draft.rootPaths.map((root) => (
                        <div key={root.path} className="flex items-center gap-2 rounded px-1 py-0.5 text-[11.5px] hover:bg-app-hover">
                          <span className="shrink-0 text-tx-primary">{root.name}</span>
                          <span className="min-w-0 flex-1 truncate text-[10.5px] text-tx-tertiary">{root.path}</span>
                          <button
                            type="button"
                            className="shrink-0 text-tx-tertiary hover:text-red-500"
                            onClick={() => setDraft({ ...draft, rootPaths: draft.rootPaths.filter((item) => item.path !== root.path) })}
                          >
                            <X size={12} />
                          </button>
                        </div>
                      ))}
                      <div className="flex gap-1.5">
                        <Input
                          className="h-7 min-w-0 flex-1 text-xs"
                          placeholder={t("filesUi.sourceManager.placeholderManualRoot")}
                          value={rootInput}
                          onChange={(e) => setRootInput(e.target.value)}
                          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addRootFromInput(); } }}
                        />
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 shrink-0 px-2 text-[11px]"
                          onClick={addRootFromInput}
                        >
                          {t("filesUi.add")}
                        </Button>
                      </div>
                    </div>
                  </details>
                </>
              ) : (
                <>
                  <div className="rounded-md border border-amber-300/60 bg-amber-50 px-2 py-1.5 text-[10.5px] leading-4 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
                    {t("filesUi.sourceManager.baiduNoticePrefix")}
                    <a className="mx-1 underline underline-offset-2" href="https://github.com/OpenListTeam/OpenList" target="_blank" rel="noreferrer">OpenList</a>
                    {t("filesUi.sourceManager.baiduNoticeSuffix")}
                  </div>
                  <Input
                    type="password"
                    className="h-7 w-full text-xs"
                    placeholder={t(draft.id ? "filesUi.sourceManager.placeholderAccessTokenKeep" : "filesUi.sourceManager.placeholderAccessToken")}
                    value={draft.accessToken}
                    onChange={(e) => setDraft({ ...draft, accessToken: e.target.value })}
                  />
                  <details className="rounded border border-app-border px-2 py-1 text-[11px]">
                    <summary className="cursor-pointer select-none text-tx-tertiary">{t("filesUi.sourceManager.credentialsSummary")}</summary>
                    <div className="mt-1.5 space-y-1.5">
                      <div className="flex gap-2">
                        <Input
                          className="h-7 min-w-0 flex-1 text-xs"
                          placeholder={t("filesUi.sourceManager.placeholderClientId")}
                          value={draft.clientId}
                          onChange={(e) => setDraft({ ...draft, clientId: e.target.value })}
                        />
                        <Input
                          type="password"
                          className="h-7 min-w-0 flex-1 text-xs"
                          placeholder={t("filesUi.sourceManager.placeholderClientSecret")}
                          value={draft.clientSecret}
                          onChange={(e) => setDraft({ ...draft, clientSecret: e.target.value })}
                        />
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 shrink-0 px-2 text-[11px]"
                          disabled={busy || !draft.clientId}
                          onClick={() => void openBaiduAuthorize()}
                        >
                          {t("filesUi.sourceManager.openAuthorize")}
                        </Button>
                        <Input
                          className="h-7 min-w-0 flex-1 text-xs"
                          placeholder={t("filesUi.sourceManager.placeholderOauthCode")}
                          value={draft.oauthCode}
                          onChange={(e) => setDraft({ ...draft, oauthCode: e.target.value })}
                        />
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 shrink-0 px-2 text-[11px]"
                          disabled={busy}
                          onClick={() => void exchangeBaiduCode()}
                        >
                          {t("filesUi.sourceManager.exchangeToken")}
                        </Button>
                      </div>
                    </div>
                  </details>
                </>
              )}

              {error ? <p className="break-words text-[11px] text-red-500">{error}</p> : null}
              {notice ? (
                <p className={cn("break-words text-[11px]", notice === "连接成功" ? "text-emerald-600" : "text-tx-tertiary")}>
                  {notice}
                </p>
              ) : null}

              <div className="flex items-center gap-2 pt-1">
                {draft.type === "smb" || draft.type === "webdav" ? (
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 shrink-0 whitespace-nowrap px-3 text-[11.5px]"
                    disabled={busy || sharesLoading || webdavLoading}
                    onClick={() => void (draft.type === "smb" ? browseShares() : browseWebdav(""))}
                  >
                    {sharesLoading || webdavLoading ? <Loader2 size={12} className="mr-1 animate-spin" /> : null}
                    {sharesLoading || webdavLoading ? t("filesUi.sourceManager.connecting") : t("filesUi.sourceManager.connect")}
                  </Button>
                ) : null}
                <Button
                  size="sm"
                  className="h-7 shrink-0 whitespace-nowrap px-3 text-[11.5px]"
                  disabled={busy || !draft.name.trim() || (draft.type === "smb" && !browsed && draft.smbShares.length === 0) || (draft.type === "webdav" && !webdavBrowsed && !draft.id)}
                  onClick={() => void save()}
                >
                  {t("filesUi.save")}
                </Button>
                <span className="min-w-0 flex-1" />
                <button
                  type="button"
                  className="shrink-0 whitespace-nowrap text-[11.5px] text-tx-tertiary hover:text-tx-secondary"
                  onClick={() => { setDraft(null); setError(""); setNotice(""); setShareOptions([]); setBrowsed(false); setWebdavBrowsed(false); setWebdavBrowsePath(""); setWebdavEntries([]); }}
                >
                  {t("filesUi.cancel")}
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              className="mt-2 flex w-full items-center justify-center gap-1 rounded-lg border border-dashed border-app-border py-2 text-xs text-tx-tertiary hover:border-accent-primary hover:text-accent-primary"
              onClick={() => { setDraft(emptyDraft()); setShareOptions([]); setBrowsed(false); setWebdavBrowsed(false); setWebdavBrowsePath(""); setWebdavEntries([]); setError(""); setNotice(""); }}
            >
              <Plus size={13} /> {t("filesUi.addStorage")}
            </button>
          )}
        </div>
      </div>
    </Overlay>
  );
}

/** ============ 主区中心 ============ */
export default function RemoteFilesPanel() {
  const { t } = useTranslation();
  const [sources, setSources] = useState<RemoteSourcePublic[]>([]);
  const [activeId, setActiveId] = useState("");
  const [managerOpen, setManagerOpen] = useState(false);

  const [cwd, setCwd] = useState("");
  const [remoteQuery, setRemoteQuery] = useState("");
  const [entries, setEntries] = useState<RemoteFileEntry[]>([]);
  const [listLoading, setListLoading] = useState(false);
  const [listError, setListError] = useState("");
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [renameTarget, setRenameTarget] = useState<RemoteFileEntry | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  /** 多选模式：勾选框只在多选模式下显示（与本地文件视图同语义） */
  const [selectionMode, setSelectionMode] = useState(false);
  /** 「⋯ 更多」菜单（单行工具栏）：新建文件夹/刷新/管理存储 */
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const moreMenuRef = useRef<HTMLDivElement>(null);
  /** 列目录请求序号：只让最后一次请求写 state（快速切目录时旧响应作废） */
  const listSeqRef = useRef(0);
  /** 源列表的即时快照：loadList 里判断是否 SMB（避免把 sources 变成 callback 依赖） */
  const sourcesRef = useRef<RemoteSourcePublic[]>([]);
  /** 源配置签名：增删改源后目录缓存必须作废（路径语义可能已变） */
  const sourceSigRef = useRef<string | null>(null);
  const [batchBusy, setBatchBusy] = useState(false);
  const [sortOpen, setSortOpen] = useState(false);

  const [openPath, setOpenPath] = useState("");
  const [editorText, setEditorText] = useState("");
  const [editorLoading, setEditorLoading] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [actionMsg, setActionMsg] = useState("");
  const [links, setLinks] = useState<RemoteNoteLink[]>([]);
  /** 待链接到知识库的远程文件（null = 弹窗关闭） */
  const [linkTargets, setLinkTargets] = useState<RemoteFileEntry[] | null>(null);
  const [linkBusy, setLinkBusy] = useState(false);
  const [diffDlg, setDiffDlg] = useState<{
    entry: RemoteFileEntry;
    link: RemoteNoteLink;
    remoteContent: string;
    noteMarkdown: string;
    remoteChanged: boolean;
    noteChanged: boolean;
    busy: boolean;
  } | null>(null);

  const loadLinks = useCallback(() => {
    api.getRemoteNoteLinks()
      .then((r) => {
        setLinks(r.links);
        // 同步给 knowledge 侧的「远程来源」标记，连接/移动后图标能立刻更新
        setRemoteNoteLinksCache(r.links);
      })
      .catch(() => setLinks([]));
  }, []);

  const linkForEntry = useCallback(
    (entry: RemoteFileEntry) => (activeId ? links.find((l) => l.sourceId === activeId && l.remotePath === entry.path) : undefined),
    [activeId, links],
  );

  const flash = useCallback((msg: string) => {
    setActionMsg(msg);
    window.setTimeout(() => setActionMsg((cur) => (cur === msg ? "" : cur)), 4000);
  }, []);

  /**
   * 链接到知识库（第一步）：把待链接的文件放进弹窗，由用户选目标知识库。
   *
   * 语义：远程文件**不导入副本**，而是在选定的知识库里出现为一条普通笔记
   * （正文是远程内容的本地缓存），之后在编辑器里改完保存会自动写回远程
   * （见 lib/remoteNoteSync.ts）。已链接的文件走快捷路径直接跳笔记，不重复建。
   */
  const requestLink = useCallback((entries: RemoteFileEntry[]) => {
    const linkable = entries.filter((entry) => !entry.isFolder && (isTextFileName(entry.name) || remoteDocKind(entry.name)));
    if (linkable.length === 0) {
      flash(t("filesUi.link.noLinkable"));
      return;
    }
    const skipped = entries.length - linkable.length;
    if (skipped > 0) flash(t("filesUi.link.skipped", { count: skipped }));
    setLinkTargets(linkable);
  }, [flash, t]);

  /**
   * 链接到知识库（第二步）：批量落库。
   *
   * 三种情况分开计：
   *   - 未链接 → 读远程内容建笔记 + 建同步映射（笔记归属目标库，不是游离笔记）；
   *   - 已链接但笔记在别的库 → 移动过去，不重建（同步基线保留，笔记内容不丢）；
   *   - 已链接且就在目标库 → 跳过。
   * 单项/批量操作完成后都留在远程列表，只在顶部给出汇总提示——不自动跳去笔记，
   * 避免把用户从远程浏览上下文里踢走（要看笔记可点行尾「在知识库打开」）。
   */
  const performLink = useCallback(async (target: RemoteLinkTarget) => {
    if (!activeId || !linkTargets || linkTargets.length === 0) return;
    setLinkBusy(true);
    rememberRemoteLinkNotebook(target.notebookId);

    // 目标库已有标题 → 重名加后缀（远程目录里 README.md 这类同名文件很常见）
    const usedTitles = new Set<string>();
    try {
      const existingNotes = await api.getNotes({ notebookId: target.notebookId });
      for (const note of existingNotes) {
        if (!note.isTrashed) usedTitles.add((note.title || "").trim());
      }
    } catch {
      /* 拿不到列表就当作空库，重名由用户自己整理 */
    }

    let created = 0;
    let moved = 0;
    let skipped = 0;
    let failed = 0;

    for (const entry of linkTargets) {
      const linked = links.find((item) => item.sourceId === activeId && item.remotePath === entry.path);
      try {
        if (linked) {
          const note = await api.getNote(linked.noteId);
          if (note.notebookId === target.notebookId) {
            skipped += 1;
            continue;
          }
          await api.updateNote(linked.noteId, { notebookId: target.notebookId });
          moved += 1;
          continue;
        }

        const docKind = remoteDocKind(entry.name);
        if (docKind === "pdf") {
          // PDF：建 contentFormat=pdf 的笔记 + 原件挂附件（同 importPdfIntoKnowledgeTree 流程）。
          // PDF 是批注型笔记不走 markdown 同步，映射基线用空串，仅保证「已链接」判定可用。
          const file = await fetchRemoteFileAsFile(activeId, entry);
          const baseTitle = entry.name.replace(/\.pdf$/i, "").trim() || "PDF 文档";
          const title = uniqueNoteTitle(baseTitle, usedTitles);
          usedTitles.add(title);
          const note = await api.createNote({ title, notebookId: target.notebookId, contentFormat: "pdf" });
          const attachment = await api.attachments.upload(note.id, file);
          await api.updateNote(note.id, {
            content: JSON.stringify({ attachmentId: attachment.id, annotations: [] }),
            contentText: "",
            version: note.version,
          });
          try {
            await api.linkRemoteNote({
              sourceId: activeId, remotePath: entry.path, noteId: note.id,
              title, baseRemoteHash: fnvHash(""), baseNoteHash: fnvHash(""),
            });
          } catch { /* 映射失败不影响笔记可用 */ }
          created += 1;
          continue;
        }
        if (docKind === "docx") {
          // Word（docx）：复用完整 docx 导入管线（IR 优先 / mammoth 兜底，图片自动传附件）
          const file = await fetchRemoteFileAsFile(activeId, entry);
          const { importDocxAsNoteSafe } = await import("@/lib/docxImportService");
          const result = await importDocxAsNoteSafe({ file, notebookId: target.notebookId });
          try {
            await api.linkRemoteNote({
              sourceId: activeId, remotePath: entry.path, noteId: result.note.id,
              title: result.note.title || entry.name, baseRemoteHash: fnvHash(""), baseNoteHash: fnvHash(""),
            });
          } catch { /* 映射失败不影响笔记可用 */ }
          created += 1;
          continue;
        }
        const res = await api.readRemoteFile(activeId, entry.path);
        const json = markdownToTiptapJSON(res.content);
        const baseTitle = entry.name.replace(/\.[^.]+$/, "") || "未命名";
        const title = uniqueNoteTitle(baseTitle, usedTitles);
        usedTitles.add(title);
        const note = await api.createNote({
          title,
          // 关键：不传 notebookId 会变成不属于任何知识库的游离笔记，知识树里根本看不到
          notebookId: target.notebookId,
          content: JSON.stringify(json),
          contentText: res.content.replace(/[#*`>\-|_\[\]()]/g, "").replace(/\n{2,}/g, "\n").trim(),
        });
        // 建立同步映射：基线 = 打开时远程内容与笔记 markdown
        const baseRemoteHash = fnvHash(res.content);
        const baseNoteHash = fnvHash(normalizeToMarkdown(JSON.stringify(json)) || "");
        try {
          await api.linkRemoteNote({
            sourceId: activeId,
            remotePath: entry.path,
            noteId: note.id,
            title,
            baseRemoteHash,
            baseNoteHash,
          });
        } catch {
          /* 映射失败不影响笔记可用，正文已经落在本地了 */
        }
        created += 1;
      } catch {
        failed += 1;
      }
    }

    void loadLinks();
    invalidateRemoteNoteLinks();
    setLinkBusy(false);
    setLinkTargets(null);
    setSelected(new Set());

    const parts: string[] = [];
    if (created) parts.push(t("filesUi.link.created", { count: created }));
    if (moved) parts.push(t("filesUi.link.moved", { count: moved }));
    if (skipped) parts.push(t("filesUi.link.alreadyThere", { count: skipped }));
    if (failed) parts.push(t("filesUi.link.failed", { count: failed }));
    flash(parts.length
      ? t("filesUi.link.summary", { name: target.notebookName, parts: parts.join(t("filesUi.link.listSeparator")) })
      : t("filesUi.link.nothingToDo"));
  }, [activeId, flash, linkTargets, links, loadLinks, t]);

  /** 远程文件 → 本地附件（走文件存储管线：holder note + hash 去重） */
  const saveToLocal = useCallback(async (entry: RemoteFileEntry) => {
    if (!activeId) return;
    try {
      const res = await api.uploadRemoteFileToLocal(activeId, entry.path, entry.name);
      flash(res.deduplicated
        ? t("filesUi.local.exists", { name: res.filename })
        : t("filesUi.local.saved", { name: res.filename }));
    } catch (err: any) {
      flash(err?.message || t("filesUi.local.saveFailed"));
    }
  }, [activeId, flash, t]);

  const activeSource = sources.find((s) => s.id === activeId) || null;
  sourcesRef.current = sources;

  // 侧栏共享 store：类型 chips / 排序 / 时间 / 当前存储都由它驱动
  const filesUiVersion = useSyncExternalStore(subscribeFilesUi, getFilesUiVersion);
  void filesUiVersion;
  const remoteTypes = getFilesRemoteTypes();
  const remoteSort = getFilesRemoteSort();
  const storeSourceId = getFilesRemoteSourceId();
  // 文件夹始终置顶且不受类型过滤影响；类型/搜索/排序只作用于文件条目。
  const displayedEntries = filterSortRemoteEntries(entries, remoteQuery, remoteTypes, remoteSort, getFilesRemoteTime());

  const reloadSourcesRef = useRef<(() => Promise<void>) | null>(null);
  const sourcesAttemptRef = useRef(0);

  const reloadSources = useCallback(async () => {
    const attempt = sourcesAttemptRef.current;
    try {
      const res = await api.getRemoteFileSources();
      sourcesAttemptRef.current = 0;
      // 源配置变了（增删改、换根/换共享）→ 旧目录缓存不能再用
      const sig = res.sources
        .map((s) => [s.id, s.baseUrl, s.rootPath, JSON.stringify(s.rootPaths ?? []), JSON.stringify(s.shares ?? [])].join(":"))
        .join("|");
      if (sourceSigRef.current !== null && sourceSigRef.current !== sig) remoteDirCache.clear();
      sourceSigRef.current = sig;
      setSources(res.sources);
      setActiveId((prev) => {
        if (prev && res.sources.some((s) => s.id === prev)) return prev;
        if (storeSourceId && res.sources.some((s) => s.id === storeSourceId)) return storeSourceId;
        return res.sources[0]?.id || "";
      });
    } catch {
      // 页面隐藏 / 后端重启会 abort 请求：保留上一次已知的源，不要显示成「没有远程存储」
      if (attempt >= 3) return;
      sourcesAttemptRef.current = attempt + 1;
      window.setTimeout(() => { void reloadSourcesRef.current?.(); }, 400 * (attempt + 1));
    }
    // storeSourceId 只在首次解析时读取，之后由本面板回写，不应成为依赖
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  reloadSourcesRef.current = reloadSources;

  // 主区确定当前存储后回写 store，让侧栏「存储」高亮跟上（首次自动选中第一个源）
  useEffect(() => {
    if (!activeId) return;
    if (!sources.some((source) => source.id === activeId)) return;
    if (activeId === getFilesRemoteSourceId()) return;
    setFilesUi({ remoteSourceId: activeId });
  }, [activeId, sources]);

  // 「⋯ 更多」菜单外部点击关闭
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
      if (event.key === "Escape") { setSelected(new Set()); setSelectionMode(false); }
    };
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  }, [selectionMode]);

  useEffect(() => { void reloadSources(); }, [reloadSources]);

  // 页面隐藏导致的 abort 不该把面板打成空态：回到前台补拉一次源列表
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") void reloadSources();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [reloadSources]);

  // 侧栏「存储」切换 → 主区跟随（同一份 localStorage 状态）
  useEffect(() => {
    if (storeSourceId && storeSourceId !== activeId && sources.some((s) => s.id === storeSourceId)) {
      setActiveId(storeSourceId);
      setCwd("");
      setOpenPath("");
      setEditorText("");
      setSelected(new Set());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storeSourceId, sources]);

  useEffect(() => { loadLinks(); }, [loadLinks, activeId]);

  // 侧栏「存储」里的「＋ 添加存储」/「管理」广播这里打开配置对话框
  useEffect(() => {
    const open = () => setManagerOpen(true);
    window.addEventListener("baseforge:remote-open-manager", open);
    return () => window.removeEventListener("baseforge:remote-open-manager", open);
  }, []);

  const loadList = useCallback(async (sourceId: string, path: string, opts?: { force?: boolean; revalidate?: boolean }) => {
    if (!sourceId) { setEntries([]); return; }
    const key = dirCacheKey(sourceId, path);
    // 只认最后一次请求：用户快速切目录时，旧响应不能覆盖新目录
    const seq = ++listSeqRef.current;
    const isCurrent = () => seq === listSeqRef.current;

    const cached = opts?.force ? undefined : remoteDirCache.get(key);
    if (cached) {
      setEntries(cached.entries);
      setListError("");
      // TTL 内直接用缓存，连后台刷新都省掉
      if (Date.now() - cached.at < REMOTE_DIR_CACHE_TTL_MS) { setListLoading(false); return; }
    }
    const sourceType = sourcesRef.current.find((source) => source.id === sourceId)?.type;
    // SMB 首屏：先只取名称/类型（readdir 约 20ms），再后台补逐条 stat（约 350ms/200 条）。
    // 显式刷新（revalidate）不用快速路径：刷新本来就要等一次完整结果（含远端复核）。
    const fastFirst = !cached && !opts?.revalidate && sourceType === "smb";

    setListLoading(!cached);
    setListError("");
    try {
      if (fastFirst) {
        const quick = await api.listRemoteFiles(sourceId, path, { fast: true });
        if (!isCurrent()) return;
        setEntries(quick.entries);
        setListLoading(false);
        void api.listRemoteFiles(sourceId, path).then((full) => {
          if (!isCurrent()) return;
          setEntries(full.entries);
          rememberDir(key, full.entries);
        }).catch(() => {
          // 详情补齐失败就保留快速列表，用户可手动刷新
        });
        return;
      }
      const res = await api.listRemoteFiles(sourceId, path, opts?.revalidate ? { revalidate: true } : undefined);
      if (!isCurrent()) return;
      setEntries(res.entries);
      rememberDir(key, res.entries);
      // 刷新可能把已删除的共享/根从后端配置里剔掉了，同步侧栏「存储」与配置列表
      if (opts?.revalidate) void reloadSources();
    } catch (err: any) {
      if (!isCurrent()) return;
      setListError(err?.message || t("filesUi.list.loadFailed"));
      if (!cached) setEntries([]);
    } finally {
      if (isCurrent()) setListLoading(false);
    }
  }, [reloadSources, t]);

  useEffect(() => {
    if (activeId) void loadList(activeId, cwd);
  }, [activeId, cwd, loadList]);

  useEffect(() => { setSelected(new Set()); }, [activeId, cwd]);

  const openFile = useCallback(async (entry: RemoteFileEntry) => {
    if (!activeId) return;
    setOpenPath(entry.path);
    setEditorLoading(true);
    setDirty(false);
    setEditorText("");
    try {
      const res = await api.readRemoteFile(activeId, entry.path);
      setEditorText(res.content);
    } catch (err: any) {
      setEditorText("");
      void alert({ title: t("filesUi.editor.readFailedTitle"), description: err?.message || t("filesUi.editor.readFailed") });
      setOpenPath("");
    } finally {
      setEditorLoading(false);
    }
  }, [activeId, t]);

  const saveFile = useCallback(async () => {
    if (!activeId || !openPath) return;
    setSaving(true);
    try {
      await api.writeRemoteFile(activeId, openPath, editorText);
      setDirty(false);
      void loadList(activeId, cwd, { force: true });
    } catch (err: any) {
      void alert({ title: t("filesUi.editor.writeFailedTitle"), description: err?.message || t("filesUi.editor.writeFailed") });
    } finally {
      setSaving(false);
    }
  }, [activeId, openPath, editorText, cwd, loadList, t]);

  /** 打开对比弹层：拉远程内容与笔记内容，计算三态 */
  const openDiff = useCallback(async (entry: RemoteFileEntry, link: RemoteNoteLink) => {
    if (!activeId) return;
    setDiffDlg({ entry, link, remoteContent: "", noteMarkdown: "", remoteChanged: false, noteChanged: false, busy: true });
    try {
      const [remote, note] = await Promise.all([
        api.readRemoteFile(activeId, entry.path),
        api.getNote(link.noteId),
      ]);
      // 加密笔记保护：信封内容不可 round-trip 对比，覆盖会破坏加密结构
      if (isEncryptedNoteFormat(note.contentFormat)) {
        flash(t("filesUi.diff.encrypted"));
        setDiffDlg(null);
        return;
      }
      const noteMarkdown = normalizeToMarkdown(note.content) || "";
      const remoteHash = fnvHash(remote.content);
      const noteHash = fnvHash(noteMarkdown);
      setDiffDlg({
        entry,
        link,
        remoteContent: remote.content,
        noteMarkdown,
        remoteChanged: remoteHash !== link.baseRemoteHash,
        noteChanged: noteHash !== link.baseNoteHash,
        busy: false,
      });
    } catch (err: any) {
      flash(err?.message || t("filesUi.diff.compareFailed"));
      setDiffDlg(null);
    }
  }, [activeId, flash, t]);

  /** 远程 → 笔记（覆盖本地笔记内容） */
  const syncFromRemote = useCallback(async () => {
    if (!diffDlg || !activeId) return;
    setDiffDlg({ ...diffDlg, busy: true });
    try {
      const json = markdownToTiptapJSON(diffDlg.remoteContent);
      await api.updateNote(diffDlg.link.noteId, { content: JSON.stringify(json) });
      const baseNoteHash = fnvHash(normalizeToMarkdown(JSON.stringify(json)) || "");
      const res = await api.updateRemoteNoteLinkSync({
        sourceId: activeId,
        remotePath: diffDlg.entry.path,
        baseRemoteHash: fnvHash(diffDlg.remoteContent),
        baseNoteHash,
      });
      setLinks((prev) => prev.map((l) => (l.sourceId === activeId && l.remotePath === diffDlg.entry.path ? res.link : l)));
      setDiffDlg(null);
      flash(t("filesUi.diff.overwrittenNote", { name: diffDlg.link.title || diffDlg.entry.name }));
    } catch (err: any) {
      flash(err?.message || t("filesUi.diff.syncFailed"));
      setDiffDlg((d) => (d ? { ...d, busy: false } : d));
    }
  }, [diffDlg, activeId, flash, t]);

  /** 笔记 → 远程（覆盖远程文件） */
  const syncFromNote = useCallback(async () => {
    if (!diffDlg || !activeId) return;
    setDiffDlg({ ...diffDlg, busy: true });
    try {
      await api.writeRemoteFile(activeId, diffDlg.entry.path, diffDlg.noteMarkdown);
      const res = await api.updateRemoteNoteLinkSync({
        sourceId: activeId,
        remotePath: diffDlg.entry.path,
        baseRemoteHash: fnvHash(diffDlg.noteMarkdown),
        baseNoteHash: diffDlg.link.baseNoteHash,
      });
      setLinks((prev) => prev.map((l) => (l.sourceId === activeId && l.remotePath === diffDlg.entry.path ? res.link : l)));
      setDiffDlg(null);
      flash(t("filesUi.diff.wroteBack", { name: diffDlg.link.title || diffDlg.entry.name }));
    } catch (err: any) {
      flash(err?.message || t("filesUi.diff.syncFailed"));
      setDiffDlg((d) => (d ? { ...d, busy: false } : d));
    }
  }, [diffDlg, activeId, flash, t]);

  /** 解除链接映射 */
  const unlinkNote = useCallback(async (entry: RemoteFileEntry, link: RemoteNoteLink) => {
    if (!activeId) return;
    try {
      await api.deleteRemoteNoteLink(activeId, entry.path);
      setLinks((prev) => prev.filter((l) => !(l.sourceId === activeId && l.remotePath === entry.path)));
      flash(t("filesUi.diff.unlinked"));
    } catch (err: any) {
      flash(err?.message || t("filesUi.diff.unlinkFailed"));
    }
  }, [activeId, flash, t]);

  const createFolder = useCallback(async () => {
    const name = newFolderName.trim();
    if (!activeId || !name) return;
    try {
      await api.mkdirRemoteFile(activeId, cwd ? `${cwd}/${name}` : name);
      setNewFolderOpen(false);
      setNewFolderName("");
      void loadList(activeId, cwd, { force: true });
    } catch (err: any) {
      void alert({ title: t("filesUi.crud.newFolderFailedTitle"), description: err?.message || t("filesUi.crud.newFolderFailed") });
    }
  }, [activeId, cwd, newFolderName, loadList, t]);

  const removeEntry = useCallback(async (entry: RemoteFileEntry) => {
    if (!activeId) return;
    const ok = await confirm({
      title: t(entry.isFolder ? "filesUi.crud.deleteFolderTitle" : "filesUi.crud.deleteFileTitle", { name: entry.name }),
      description: t("filesUi.crud.deleteDesc"),
      confirmText: t("filesUi.delete"),
      danger: true,
    });
    if (!ok) return;
    try {
      await api.deleteRemoteFile(activeId, entry.path);
      if (openPath === entry.path || openPath.startsWith(`${entry.path}/`)) {
        setOpenPath("");
        setEditorText("");
        setDirty(false);
      }
      void loadList(activeId, cwd, { force: true });
    } catch (err: any) {
      void alert({ title: t("filesUi.crud.deleteFailedTitle"), description: err?.message || t("filesUi.crud.deleteFailed") });
    }
  }, [activeId, cwd, openPath, loadList, t]);

  const submitRename = useCallback(async () => {
    const newName = renameValue.trim();
    if (!activeId || !renameTarget || !newName || newName === renameTarget.name) {
      setRenameTarget(null);
      return;
    }
    try {
      await api.renameRemoteFile(activeId, renameTarget.path, newName);
      setRenameTarget(null);
      void loadList(activeId, cwd, { force: true });
    } catch (err: any) {
      void alert({ title: t("filesUi.crud.renameFailedTitle"), description: err?.message || t("filesUi.crud.renameFailed") });
    }
  }, [activeId, renameTarget, renameValue, loadList, t]);

  /** Shift 连选锚点：上次点选条目在 displayedEntries 中的下标 */
  const lastSelectIndexRef = useRef(-1);
  const toggleSelect = useCallback((path: string, event?: { shiftKey?: boolean }) => {
    const index = displayedEntries.findIndex((entry) => entry.path === path);
    // Shift 连选：从上次点选到当前条目整段选中
    if (event?.shiftKey && lastSelectIndexRef.current >= 0) {
      const from = Math.min(lastSelectIndexRef.current, index);
      const to = Math.max(lastSelectIndexRef.current, index);
      setSelected((prev) => {
        const next = new Set(prev);
        for (let i = from; i <= to; i++) {
          if (displayedEntries[i]) next.add(displayedEntries[i].path);
        }
        return next;
      });
      return;
    }
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
    lastSelectIndexRef.current = index;
  }, [displayedEntries]);

  const selectedEntries = useMemo(
    () => displayedEntries.filter((entry) => selected.has(entry.path)),
    [displayedEntries, selected],
  );

  const handleBatchLocal = useCallback(async () => {
    if (!activeId || selectedEntries.length === 0) return;
    setBatchBusy(true);
    let ok = 0;
    for (const entry of selectedEntries) {
      if (entry.isFolder) continue;
      try {
        await api.uploadRemoteFileToLocal(activeId, entry.path, entry.name);
        ok += 1;
      } catch { /* 单个失败继续 */ }
    }
    setBatchBusy(false);
    setSelected(new Set());
    flash(t("filesUi.local.batchSaved", { count: ok }));
  }, [activeId, selectedEntries, flash, t]);

  const handleBatchDelete = useCallback(async () => {
    if (!activeId || selectedEntries.length === 0) return;
    const ok = await confirm({
      title: t("filesUi.crud.batchDeleteTitle", { count: selectedEntries.length }),
      description: t("filesUi.crud.batchDeleteDesc"),
      confirmText: t("filesUi.delete"),
      danger: true,
    });
    if (!ok) return;
    setBatchBusy(true);
    let done = 0;
    for (const entry of selectedEntries) {
      try {
        await api.deleteRemoteFile(activeId, entry.path);
        done += 1;
      } catch { /* 单个失败继续 */ }
    }
    setBatchBusy(false);
    setSelected(new Set());
    void loadList(activeId, cwd, { force: true });
    flash(t("filesUi.crud.batchDeleted", { count: done }));
  }, [activeId, selectedEntries, cwd, loadList, flash, t]);

  const crumbs = cwd ? cwd.split("/") : [];
  const currentSortLabel = t(REMOTE_SORT_LABEL_KEY[remoteSort]);
  const credentialBroken = activeSource?.credentialState === "unreadable";

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* 顶栏单行：标题+存储徽章+面包屑(左)；多选时右端为批量操作，否则为搜索/新建/排序/刷新/选择/配置 */}
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-app-border bg-app-surface/40 px-4">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent-primary/10 text-accent-primary">
          <Cloud size={18} />
        </div>
        <div className="flex min-w-0 items-center gap-2">
          <h2 className="whitespace-nowrap text-[15px] font-semibold text-tx-primary">{t("filesUi.title")}</h2>
          <div
            className={cn(
              "hidden items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] sm:flex",
              credentialBroken
                ? "border-amber-300/60 text-amber-600 dark:border-amber-500/30 dark:text-amber-400"
                : "border-app-border text-tx-tertiary",
            )}
            title={credentialBroken ? t("filesUi.credentialBrokenHint") : activeSource?.name || t("filesUi.noStorageSelected")}
          >
            <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", credentialBroken ? "bg-amber-500" : activeSource ? "bg-emerald-500" : "bg-tx-tertiary")} />
            <span className="max-w-[160px] truncate font-medium">{activeSource ? activeSource.name : t("filesUi.noStorageConfigured")}</span>
          </div>
        </div>
        {/* 面包屑：仅在进入子目录后出现（根目录时存储徽章已表达位置） */}
        {crumbs.length > 0 ? (
          <div className="flex min-w-0 items-center">
            <ChevronRight size={12} className="shrink-0 text-app-border" />
            {/* 根目录：回到来源根（多根/多共享模式下是挂载根列表）。没有它一旦进入
                多根来源的第一段（如 Workspace）就再也回不到根，面包屑也无处可点。 */}
            <button
              type="button"
              title={t("filesUi.backToRoot")}
              className="max-w-[120px] shrink-0 truncate rounded px-1.5 py-0.5 text-xs text-tx-secondary transition-colors hover:bg-app-hover hover:text-accent-primary"
              onClick={() => { setCwd(""); setOpenPath(""); }}
            >
              {t("filesUi.rootCrumb")}
            </button>
            {crumbs.map((part, index) => {
              const isLast = index === crumbs.length - 1;
              return (
                <React.Fragment key={`${index}-${part}`}>
                  <ChevronRight size={12} className="shrink-0 text-app-border" />
                  <button
                    type="button"
                    className={cn(
                      "max-w-[160px] truncate rounded px-1.5 py-0.5 text-xs transition-colors hover:bg-app-hover hover:text-accent-primary",
                      isLast ? "font-semibold text-tx-primary" : "text-tx-secondary",
                    )}
                    onClick={() => { setCwd(crumbs.slice(0, index + 1).join("/")); setOpenPath(""); }}
                  >
                    {part}
                  </button>
                </React.Fragment>
              );
            })}
          </div>
        ) : null}
        {actionMsg ? <span className="max-w-[200px] truncate text-[11px] text-emerald-500">{actionMsg}</span> : null}
        <span className="flex-1" />
        <>
          <label className="relative block w-[210px] shrink-0">
              <Search size={13} className="pointer-events-none absolute left-2.5 top-2 text-tx-tertiary" />
              <Input
                placeholder={t("common.search")}
                value={remoteQuery}
                onChange={(e) => setRemoteQuery(e.target.value)}
                className="h-[30px] pl-7 pr-7 text-[11.5px]"
              />
              {remoteQuery ? (
                <button
                  type="button"
                  className="absolute right-2 top-1.5 text-tx-tertiary hover:text-tx-primary"
                  onClick={() => setRemoteQuery("")}
                >
                  <X size={12} />
                </button>
              ) : null}
            </label>
            {newFolderOpen ? (
              <span className="flex shrink-0 items-center gap-1">
                <input
                  autoFocus
                  className="h-7 w-32 rounded-md border border-app-border bg-transparent px-1.5 text-xs"
                  placeholder={t("filesUi.newFolderPlaceholder")}
                  value={newFolderName}
                  onChange={(e) => setNewFolderName(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") void createFolder(); if (e.key === "Escape") setNewFolderOpen(false); }}
                />
                <button type="button" className="text-xs text-accent-primary" onClick={() => void createFolder()}>{t("filesUi.confirmAction")}</button>
                <button type="button" className="text-xs text-tx-tertiary" onClick={() => setNewFolderOpen(false)}>{t("filesUi.cancel")}</button>
              </span>
            ) : null}
            <div className="relative shrink-0">
              <button
                type="button"
                aria-haspopup="listbox"
                aria-expanded={sortOpen}
                title={t("filesUi.sortTitle", { label: currentSortLabel })}
                onClick={() => setSortOpen((v) => !v)}
                className="inline-flex h-[30px] w-10 items-center justify-center rounded-md border border-app-border bg-app-bg p-0 text-tx-secondary transition-colors hover:bg-app-hover hover:text-tx-primary"
              >
                <ArrowDownUp size={13} />
              </button>
              {sortOpen ? (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setSortOpen(false)} />
                  <MenuSurface className="absolute right-0 top-full z-50 mt-1 w-36">
                    {FILE_REMOTE_SORT_OPTIONS.map((option) => (
                      <MenuItem
                        key={option.value}
                        label={t(REMOTE_SORT_LABEL_KEY[option.value])}
                        checked={option.value === remoteSort}
                        onClick={() => { setFilesUi({ remoteSort: option.value as FilesRemoteSortKey }); setSortOpen(false); }}
                      />
                    ))}
                  </MenuSurface>
                </>
              ) : null}
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={() => { setSelectionMode((v) => !v); setSelected(new Set()); }}
              className="h-[30px] w-10 shrink-0 justify-center px-0"
              title={selectionMode ? t("filesUi.exitSelection") : t("filesUi.enterSelection")}
            >
              {selectionMode ? <X size={14} /> : <CheckSquare size={14} />}
            </Button>
            {/* 更多：新建文件夹 / 刷新 / 管理存储 */}
            <div ref={moreMenuRef} className="relative shrink-0">
              <button
                type="button"
                title={t("filesUi.moreActions")}
                aria-haspopup="menu"
                aria-expanded={moreMenuOpen}
                onClick={() => setMoreMenuOpen((v) => !v)}
                className="inline-flex h-7 w-10 items-center justify-center rounded-md border border-app-border bg-app-bg text-tx-secondary transition-colors hover:bg-app-hover hover:text-tx-primary"
              >
                <MoreHorizontal size={14} />
              </button>
              {moreMenuOpen && (
                <div role="menu" className="absolute right-0 z-40 mt-1 w-44 overflow-hidden rounded-lg border border-app-border bg-app-elevated py-1 shadow-xl">
                  {newFolderOpen ? (
                    <div className="flex items-center gap-1 px-2 py-1.5">
                      <input
                        autoFocus
                        className="h-7 w-28 rounded-md border border-app-border bg-transparent px-1.5 text-xs"
                        placeholder={t("filesUi.newFolderPlaceholder")}
                        value={newFolderName}
                        onChange={(e) => setNewFolderName(e.target.value)}
                        onKeyDown={(e) => { if (e.key === "Enter") void createFolder(); if (e.key === "Escape") setNewFolderOpen(false); }}
                      />
                      <button type="button" className="text-xs text-accent-primary" onClick={() => void createFolder()}>{t("filesUi.confirmAction")}</button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      role="menuitem"
                      className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-xs text-tx-secondary hover:bg-app-hover hover:text-tx-primary"
                      onClick={() => { setNewFolderOpen(true); setNewFolderName(""); }}
                    >
                      <FolderPlus size={13} className="shrink-0" /> {t("filesUi.newFolder")}
                    </button>
                  )}
                  <button
                    type="button"
                    role="menuitem"
                    className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-xs text-tx-secondary hover:bg-app-hover hover:text-tx-primary"
                    onClick={() => { setMoreMenuOpen(false); activeId && void loadList(activeId, cwd, { force: true, revalidate: true }); }}
                  >
                    <RefreshCw size={13} className="shrink-0" /> {t("filesUi.refresh")}
                  </button>
                  <div className="my-1 h-px bg-app-border" />
                  <button
                    type="button"
                    role="menuitem"
                    className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-xs text-tx-secondary hover:bg-app-hover hover:text-tx-primary"
                    onClick={() => { setMoreMenuOpen(false); setManagerOpen(true); }}
                  >
                    <Settings size={13} className="shrink-0" /> {t("filesUi.manageStorage")}
                  </button>
                </div>
              )}
            </div>
            <span className="hidden lg:block w-px h-4 bg-app-border shrink-0" />
            <Button size="sm" className="h-[30px] w-[98px] shrink-0 justify-center px-0" onClick={() => setManagerOpen(true)}>
              <Plus size={14} className="mr-1" /> {t("filesUi.configStorage")}
            </Button>
          </>
      </div>

      {/* 批量操作栏：点击选择后出现 */}
      {selectionMode && (
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-app-border bg-accent-primary/5 px-4 py-1.5">
          <span className="shrink-0 whitespace-nowrap text-xs text-tx-secondary">
            {t("common.selectedCount", { count: selected.size })}
          </span>
          <div className="flex-1" />
          <Button
            size="sm"
            variant="outline"
            className="h-[30px] shrink-0 px-2.5 text-xs"
            onClick={() => setSelected(new Set(entries.filter((e) => !e.isFolder).map((e) => e.path)))}
          >
            {t("common.selectAll")}
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-[30px] shrink-0 px-2.5 text-xs"
            disabled={batchBusy || linkBusy}
            onClick={() => requestLink(selectedEntries)}
          >
            {t("common.linkToKnowledge")}
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-[30px] shrink-0 px-2.5 text-xs"
            disabled={batchBusy || linkBusy}
            onClick={() => void handleBatchLocal()}
          >
            {t("common.importToLocal")}
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-[30px] shrink-0 px-2.5 text-xs"
            onClick={() => setSelected(new Set())}
          >
            {t("common.clearSelection")}
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-[30px] shrink-0 px-2.5 text-xs text-accent-danger"
            disabled={batchBusy}
            onClick={() => void handleBatchDelete()}
          >
            {t("common.deleteSelected")}
          </Button>
        </div>
      )}

      {sources.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 text-sm text-tx-tertiary">
          <Cloud size={32} className="opacity-40" />
          <p>{t("filesUi.emptySources")}</p>
          <Button size="sm" onClick={() => setManagerOpen(true)}>{t("filesUi.addStorageShort")}</Button>
        </div>
      ) : (
        <>
          <div className="flex min-h-0 flex-1">
            {/* 文件浏览器 */}
            <div className="flex min-h-0 min-w-0 flex-1 flex-col">
              {/* 表头：列宽与行一致 */}
              <div className="flex h-7 shrink-0 items-center gap-2 border-b border-app-border px-4 text-[10.5px] text-tx-tertiary">
                <span className={cn("shrink-0", selectionMode ? "w-4" : "w-[13px]")} />
                <span className="min-w-0 flex-1">{t("filesUi.table.name")}</span>
                <span className="w-16 shrink-0 text-right">{t("filesUi.table.size")}</span>
                <span className="hidden w-36 shrink-0 text-right md:block">{t("filesUi.table.modified")}</span>
                <span className="w-[104px] shrink-0" />
              </div>

              {/* 条目列表：加载中保留上一屏条目（淡出 + 禁点），只有首屏无内容时才显示
                  「加载中…」。否则切目录/点根目录时整块列表会先闪成空文案再闪回来。 */}
              <div
                className={cn(
                  "min-h-0 flex-1 overflow-y-auto px-2 py-1 transition-opacity",
                  listLoading && entries.length > 0 && "pointer-events-none opacity-50",
                )}
              >
                {listLoading && entries.length === 0 ? (
                  <p className="py-8 text-center text-xs text-tx-tertiary">{t("filesUi.list.loading")}</p>
                ) : listError ? (
                  <p className="break-words px-4 py-8 text-center text-xs text-red-400">{listError}</p>
                ) : entries.length === 0 ? (
                  <p className="py-8 text-center text-xs text-tx-tertiary">{t("filesUi.list.empty")}</p>
                ) : displayedEntries.length === 0 ? (
                  <p className="py-8 text-center text-xs text-tx-tertiary">{t("filesUi.list.noMatch")}</p>
                ) : (
                  displayedEntries.map((entry) => {
                    const checked = selected.has(entry.path);
                    const linked = linkForEntry(entry);
                    return (
                      <div
                        key={entry.path}
                        className={cn(
                          "group flex items-center gap-2 rounded-md px-2 py-1.5 text-xs hover:bg-app-hover",
                          openPath === entry.path && "bg-app-hover",
                        )}
                      >
                        {selectionMode ? (
                          <button
                            type="button"
                            aria-label={checked ? t("filesUi.deselect") : t("filesUi.select")}
                            className="shrink-0 text-tx-tertiary hover:text-accent-primary"
                            onClick={(e) => toggleSelect(entry.path, e)}
                          >
                            {checked ? <CheckSquare size={13} className="text-accent-primary" /> : <Square size={13} />}
                          </button>
                        ) : (
                          <span className="w-[13px] shrink-0" />
                        )}
                        {entry.isFolder ? (
                          <Folder size={14} className="shrink-0 text-amber-500" />
                        ) : (
                          <FileText size={14} className="shrink-0 text-sky-500" />
                        )}
                        <button
                          type="button"
                          className="min-w-0 flex-1 truncate text-left"
                          onClick={() => (entry.isFolder
                            ? (setCwd(entry.path), setOpenPath(""))
                            : void openFile(entry))}
                        >
                          {entry.name}
                          {linked ? <span className="ml-1 text-[10px] text-sky-400">{t("filesUi.list.linked")}</span> : null}
                        </button>
                        <span className="w-16 shrink-0 text-right text-[10px] text-tx-tertiary">
                          {entry.isFolder ? "—" : entry.metaPending ? "…" : formatSize(entry.size)}
                        </span>
                        <span className="hidden w-36 shrink-0 truncate text-right text-[10px] text-tx-tertiary md:block">
                          {entry.metaPending ? "…" : formatTime(entry.modifiedAt)}
                        </span>
                        <span className="flex w-[104px] shrink-0 items-center justify-end opacity-0 transition-opacity group-hover:opacity-100">
                          {!entry.isFolder && linked ? (
                            <button
                              type="button"
                              title={t("filesUi.link.diffHint")}
                              className="rounded p-1 text-sky-400 hover:text-sky-300"
                              onClick={() => void openDiff(entry, linked)}
                            >
                              <GitCompare size={12} />
                            </button>
                          ) : null}
                          {!entry.isFolder ? (
                            <button
                              type="button"
                              title={linked
                                ? t("filesUi.link.openInKb", { title: linked.title })
                                : isTextFileName(entry.name)
                                  ? t("filesUi.link.linkHint")
                                  : t("filesUi.link.linkUnsupported")}
                              className={cn(
                                "rounded p-1 hover:text-accent-primary disabled:opacity-40",
                                linked ? "text-sky-400" : "text-tx-tertiary",
                              )}
                              disabled={!linked && !isTextFileName(entry.name) && !remoteDocKind(entry.name)}
                              onClick={() => {
                                if (linked) {
                                  // 跳笔记必须带容器的知识库 id，否则只会落到 /kb/:space 列表页
                                  void api.getNote(linked.noteId)
                                    .then((note) => navigateToNote(linked.noteId, note.notebookId || undefined))
                                    .catch(() => flash(t("filesUi.link.notInKb")));
                                  return;
                                }
                                requestLink([entry]);
                              }}
                            >
                              <NotebookPen size={12} />
                            </button>
                          ) : null}
                          {!entry.isFolder ? (
                            <button
                              type="button"
                              title={t("filesUi.editor.saveToLocal")}
                              className="rounded p-1 text-tx-tertiary hover:text-accent-primary"
                              onClick={() => void saveToLocal(entry)}
                            >
                              <Download size={12} />
                            </button>
                          ) : null}
                          <button
                            type="button"
                            title={t("filesUi.rename")}
                            className="rounded p-1 text-tx-tertiary hover:text-accent-primary"
                            onClick={() => { setRenameTarget(entry); setRenameValue(entry.name); }}
                          >
                            <Pencil size={12} />
                          </button>
                          <button
                            type="button"
                            title={t("filesUi.delete")}
                            className="rounded p-1 text-tx-tertiary hover:text-red-500"
                            onClick={() => void removeEntry(entry)}
                          >
                            <Trash2 size={12} />
                          </button>
                        </span>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* 编辑器：打开文本文件才出现，关闭按钮或清空 openPath 后整个面板收起 */}
            {openPath ? (
              <div className="flex min-h-0 w-[42%] shrink-0 flex-col border-l border-app-border">
                <div className="flex h-9 shrink-0 items-center gap-2 border-b border-app-border px-3 text-xs">
                  <FileText size={13} className="shrink-0 text-sky-500" />
                  <span className="min-w-0 flex-1 truncate text-tx-primary">{openPath}</span>
                  {dirty ? <span className="shrink-0 text-[10px] text-amber-500">{t("filesUi.editor.unsaved")}</span> : null}
                  <Button
                    size="sm"
                    className="h-7 shrink-0 px-2 text-[11px]"
                    disabled={saving || !dirty}
                    onClick={() => void saveFile()}
                  >
                    <Save size={11} className="mr-1" /> {saving ? t("filesUi.editor.saving") : t("filesUi.editor.writeBack")}
                  </Button>
                  <button
                    type="button"
                    title={t("filesUi.close")}
                    className="shrink-0 rounded p-1 text-tx-tertiary hover:text-tx-secondary"
                    onClick={() => { setOpenPath(""); setEditorText(""); setDirty(false); }}
                  >
                    <X size={13} />
                  </button>
                </div>
                {editorLoading ? (
                  <p className="flex-1 py-8 text-center text-xs text-tx-tertiary">{t("filesUi.editor.reading")}</p>
                ) : (
                  <textarea
                    className="min-h-0 flex-1 resize-none bg-transparent p-3 font-mono text-xs leading-5 outline-none"
                    spellCheck={false}
                    value={editorText}
                    onChange={(e) => { setEditorText(e.target.value); setDirty(true); }}
                  />
                )}
              </div>
            ) : null}
          </div>
        </>
      )}

      {diffDlg ? (
        <Overlay onClose={() => setDiffDlg(null)}>
          <div className="w-[430px] rounded-xl border border-app-border bg-app-elevated p-4 shadow-2xl">
            <p className="text-xs font-semibold text-tx-primary">
              {t("filesUi.diff.title", { name: diffDlg.entry.name })}
            </p>
            <div className="mt-2 space-y-1 text-[11px] leading-5 text-tx-tertiary">
              <p>{t("filesUi.diff.remoteLabel", { state: diffDlg.remoteChanged ? t("filesUi.diff.changed") : t("filesUi.diff.unchanged") })}</p>
              <p>{t("filesUi.diff.noteLabel", { state: diffDlg.noteChanged ? t("filesUi.diff.changed") : t("filesUi.diff.unchanged") })}</p>
              <p>
                {t("filesUi.diff.statusLabel", {
                  status: diffDlg.remoteChanged && diffDlg.noteChanged
                    ? t("filesUi.diff.bothChanged")
                    : diffDlg.remoteChanged
                      ? t("filesUi.diff.remoteChanged")
                      : diffDlg.noteChanged
                        ? t("filesUi.diff.noteChanged")
                        : t("filesUi.diff.same"),
                })}
                {t("filesUi.diff.lastSync", { time: new Date(diffDlg.link.syncedAt).toLocaleString() })}
              </p>
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
              {diffDlg.remoteChanged ? (
                <Button size="sm" className="h-7 px-3 text-[11.5px]" disabled={diffDlg.busy} onClick={() => void syncFromRemote()}>
                  {t("filesUi.diff.remoteToNote")}
                </Button>
              ) : null}
              {diffDlg.noteChanged ? (
                <Button size="sm" variant="outline" className="h-7 px-3 text-[11.5px]" disabled={diffDlg.busy} onClick={() => void syncFromNote()}>
                  {t("filesUi.diff.noteToRemote")}
                </Button>
              ) : null}
              <button
                type="button"
                disabled={diffDlg.busy}
                className="text-[11px] text-tx-tertiary hover:text-red-500"
                onClick={() => { void unlinkNote(diffDlg.entry, diffDlg.link); setDiffDlg(null); }}
              >
                {t("filesUi.diff.unlink")}
              </button>
              <Button size="sm" variant="outline" className="h-7 px-3 text-[11.5px]" disabled={diffDlg.busy} onClick={() => setDiffDlg(null)}>
                {t("filesUi.close")}
              </Button>
            </div>
          </div>
        </Overlay>
      ) : null}

      {renameTarget ? (
        <Overlay onClose={() => setRenameTarget(null)}>
          <div className="w-80 rounded-xl border border-app-border bg-app-elevated p-4 shadow-2xl">
            <p className="mb-2 text-xs font-semibold">{t("filesUi.rename")}</p>
            <input
              autoFocus
              className="h-8 w-full rounded border border-app-border bg-transparent px-2 text-xs"
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") void submitRename(); if (e.key === "Escape") setRenameTarget(null); }}
            />
            <div className="mt-3 flex justify-end gap-2">
              <Button size="sm" variant="outline" className="h-7 px-3 text-[11.5px]" onClick={() => setRenameTarget(null)}>
                {t("filesUi.cancel")}
              </Button>
              <Button size="sm" className="h-7 px-3 text-[11.5px]" onClick={() => void submitRename()}>
                {t("filesUi.confirmAction")}
              </Button>
            </div>
          </div>
        </Overlay>
      ) : null}

      {managerOpen ? (
        <SourceManager
          sources={sources}
          onClose={() => setManagerOpen(false)}
          onChanged={() => {
            void reloadSources();
            // 侧栏「存储」列表读的是自己的快照，广播让它跟着重载
            window.dispatchEvent(new Event("baseforge:remote-sources-changed"));
          }}
        />
      ) : null}

      <RemoteLinkDialog
        open={linkTargets !== null}
        count={linkTargets?.length ?? 0}
        busy={linkBusy}
        onClose={() => { if (!linkBusy) setLinkTargets(null); }}
        onConfirm={(target) => { void performLink(target); }}
      />
    </div>
  );
}
