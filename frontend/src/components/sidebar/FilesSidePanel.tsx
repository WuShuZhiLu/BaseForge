import {
  Archive,
  Cloud,
  Film,
  FileQuestion,
  FileText,
  FolderOpen,
  Globe,
  Image,
  Inbox,
  Layers,
  Music,
  Plus,
  Server,
  Sparkles,
  Upload,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";

import { PanelSection } from "@/components/sidebar/SidebarPanelPrimitives";
import { TypeFilterPopover } from "@/components/sidebar/TypeFilterPopover";
import {
  FILE_REMOTE_TYPE_CHIPS,
  FILE_SHARE_OPTIONS,
  FILE_TYPE_CHIPS,
  getFilesCategory,
  getFilesGroupMode,
  getFilesRemoteSourceId,
  getFilesRemoteTime,
  getFilesRemoteTypes,
  getFilesShare,
  getFilesSource,
  getFilesTime,
  getFilesTypes,
  getFilesUiVersion,
  getFilesViewMode,
  setFilesUi,
  subscribeFilesUi,
  type FilesGroupMode,
  type FilesSource,
  type FilesViewMode,
} from "@/features/files/filesUi";
import { api } from "@/lib/api";
import type { FileStats } from "@/types";

/**
 * 文件侧栏面板（DESIGN-AUDIT 2.1 S5b，从 `SidebarDesktop` 内联块搬出）。
 *
 * 侧栏只负责**筛选条件与来源选择**；列表与批量操作在主区 FileManager。
 *
 * 搬出时清掉两处死代码（原样保留会继续骗人）：
 * - `fileItems`：每进一次文件面板就 `api.files.list({ pageSize: 100 })` 拉 100 条，
 *   但**没有任何地方渲染它**（面板按设计不列文件）。属于纯浪费的请求，已删；
 * - `uploadOpen` + 侧栏的 `FileUploadDialog`：`setUploadOpen(true)` 全仓不存在，
 *   这个对话框永远打不开。上传入口在 FileManager 里是真实可用的，侧栏这一份是死的，已删。
 */
export default function FilesSidePanel() {
  const { t } = useTranslation();
  // 面板读的是模块级 filesUi store（与主区 FileManager 共用），订阅版本号以获得重渲染
  const filesUiVersion = useSyncExternalStore(subscribeFilesUi, getFilesUiVersion);
  void filesUiVersion;

  const [fileStats, setFileStats] = useState<FileStats | null>(null);
  const [remoteSources, setRemoteSources] = useState<Array<{ id: string; name: string; type: string }>>([]);

  /**
   * 「存储」列表加载：页面隐藏 / 后端重启会让 fetch 被 abort，
   * 这种瞬时失败不能当成「没有远程存储」——保留上一次结果并短暂重试，
   * 否则会出现主区有源、侧栏空空的割裂状态。
   */
  const remoteSourcesAttemptRef = useRef(0);
  const loadRemoteSourcesRef = useRef<(() => void) | null>(null);
  const loadRemoteSources = useCallback(() => {
    const attempt = remoteSourcesAttemptRef.current;
    api.getRemoteFileSources()
      .then((r) => {
        remoteSourcesAttemptRef.current = 0;
        setRemoteSources(r.sources.map((src) => ({ id: src.id, name: src.name, type: src.type })));
      })
      .catch(() => {
        if (attempt >= 3) return; // 连续失败就停：等下次回到前台再试
        remoteSourcesAttemptRef.current = attempt + 1;
        window.setTimeout(() => loadRemoteSourcesRef.current?.(), 400 * (attempt + 1));
      });
  }, []);
  loadRemoteSourcesRef.current = loadRemoteSources;

  // 进入面板：拉一次统计与存储列表，并跟随"存储增删"事件刷新
  useEffect(() => {
    const reloadStats = () => {
      api.files.stats().then((s) => setFileStats(s)).catch(() => undefined);
    };
    reloadStats();
    loadRemoteSources();
    const onStorageChanged = () => reloadStats();
    const onRemoteSourcesChanged = () => loadRemoteSources();
    window.addEventListener("baseforge:storage-changed", onStorageChanged);
    window.addEventListener("baseforge:knowledge-tree-changed", onStorageChanged);
    window.addEventListener("baseforge:notes-changed", onStorageChanged);
    window.addEventListener("baseforge:remote-sources-changed", onRemoteSourcesChanged);
    return () => {
      window.removeEventListener("baseforge:storage-changed", onStorageChanged);
      window.removeEventListener("baseforge:knowledge-tree-changed", onStorageChanged);
      window.removeEventListener("baseforge:notes-changed", onStorageChanged);
      window.removeEventListener("baseforge:remote-sources-changed", onRemoteSourcesChanged);
    };
  }, [loadRemoteSources]);

  // 页面隐藏时进行中的请求会被 abort；回到前台补拉一次，避免侧栏一直停在空态
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") loadRemoteSources();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [loadRemoteSources]);

  return (
      <div className="sbx-view">
        <div className="flex h-12 shrink-0 items-center gap-1.5 border-b border-app-border pl-[13px] pr-2 text-xs">
          <Inbox size={14} className="mx-[1px] shrink-0 text-tx-tertiary" />
          <span className="min-w-0 truncate text-[12px] font-medium text-tx-primary">{t("filesUi.sideTitle")}</span>
        </div>
        {/* 来源：统一文件池（本地附件 + 原图床文件）+ 远程文件（认证模型不同，保持独立入口） */}
        <PanelSection label={t("filesUi.sourceLabel")}>
          <div className="space-y-0.5">
            {([["all", FolderOpen, "sourceAll"], ["remote", Cloud, "sourceRemote"]] as Array<[FilesSource, typeof FolderOpen, string]>).map(([key, Icon, labelKey]) => (
              <button
                key={key}
                type="button"
                aria-pressed={getFilesSource() === key}
                onClick={() => setFilesUi({ source: key })}
                className={`flex h-8 w-full items-center gap-2 rounded-md px-2 text-[12px] transition-colors ${getFilesSource() === key ? "bg-[#e8efff] font-medium text-accent-primary dark:bg-accent-primary/15" : "text-tx-secondary hover:bg-app-hover"}`}
              >
                <Icon size={14} className="shrink-0 opacity-80" />
                <span className="min-w-0 flex-1 truncate text-left">{t(`filesUi.${labelKey}`)}</span>
                {/* 角标：统一文件总数（远程文件的条目数由面板自管，不在此统计） */}
                {key === "all" && fileStats && (
                  <span className="tabular-nums text-tx-tertiary">{fileStats.total}</span>
                )}
              </button>
            ))}
          </div>
        </PanelSection>
        {getFilesSource() !== "remote" && (<>
        <PanelSection label={t("filesUi.categoryLabel")}>
          <div className="space-y-0.5">
            {([[ "all", Layers, "categoryAll"], ["myUploads", Upload, "categoryMyUploads"], ["referenced", FileText, "categoryReferenced"], ["unreferenced", Sparkles, "categoryUnreferenced"]] as Array<[string, typeof Layers, string]>).map(([key, Icon, labelKey]) => (
              <button
                key={key}
                type="button"
                aria-pressed={getFilesCategory() === key}
                onClick={() => setFilesUi({ category: key })}
                className={`flex h-8 w-full items-center gap-2 rounded-md px-2 text-[12px] transition-colors ${getFilesCategory() === key ? "bg-[#e8efff] font-medium text-accent-primary dark:bg-accent-primary/15" : "text-tx-secondary hover:bg-app-hover"}`}
                title={key === "referenced" ? t("filesUi.referencedHint") : key === "unreferenced" ? t("filesUi.unreferencedHint") : undefined}
              >
                <Icon size={14} className="shrink-0 opacity-80" />
                <span className="min-w-0 flex-1 truncate text-left">{t(`filesUi.${labelKey}`)}</span>
                {fileStats && <span className="ml-auto tabular-nums text-tx-tertiary">{
                  key === "all" ? fileStats.total
                  : key === "myUploads" ? fileStats.myUploads?.total ?? 0
                  : key === "referenced" ? fileStats.referenced?.count ?? 0
                  : fileStats.unreferenced?.count ?? 0}</span>}
              </button>
            ))}
          </div>
        </PanelSection>
        {/* 类型筛选：与回收站同一套「触发行 + 两列勾选弹层」（TypeFilterPopover），多选 */}
        <TypeFilterPopover
          label={t("filesUi.typeLabel")}
          items={FILE_TYPE_CHIPS.map((chip) => ({
            key: chip.key,
            label: t(chip.label),
            count: !fileStats ? undefined
              : chip.key === "all" ? fileStats.total
              : chip.key === "image" ? fileStats.images.count
              : chip.key === "video" ? fileStats.videos?.count ?? 0
              : chip.key === "audio" ? fileStats.audios?.count ?? 0
              : chip.key === "doc" ? fileStats.documents?.count ?? 0
              : fileStats.others?.count ?? 0,
            icon: chip.key === "all" ? <Layers size={12} />
              : chip.key === "image" ? <Image size={12} />
              : chip.key === "video" ? <Film size={12} />
              : chip.key === "audio" ? <Music size={12} />
              : chip.key === "doc" ? <FileText size={12} />
              : <FileQuestion size={12} />,
          }))}
          selected={getFilesTypes()}
          onChange={(keys) => setFilesUi({ types: keys })}
          multi
          totalCount={fileStats?.total}
        />
        {/* 分享状态：只看生效中（未关闭且未过期）的只读分享链接。 */}
        <PanelSection label={t("filesUi.shareStatusLabel")}>
          <div className="flex flex-wrap gap-1 px-1">
            {FILE_SHARE_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                aria-pressed={getFilesShare() === opt.value}
                onClick={() => setFilesUi({ share: opt.value })}
                className={`rounded-full border px-2 py-0.5 text-[11px] ${getFilesShare() === opt.value ? "border-[#b9cffc] bg-[#e8efff] text-accent-primary" : "border-app-border bg-app-bg text-tx-secondary hover:bg-app-hover"}`}
                title={opt.value === "shared" && fileStats ? t("filesUi.sharedCountHint", { num: fileStats.shared?.count ?? 0 }) : undefined}
              >{t(opt.label)}</button>
            ))}
          </div>
        </PanelSection>
        <PanelSection label={t("filesUi.timeLabel")}>
          <div className="flex flex-wrap gap-1 px-1">
            {([["all", "timeAll"], ["today", "timeToday"], ["week", "timeWeek"], ["month", "timeMonth"]] as Array<[string, string]>).map(([key, labelKey]) => (
              <button
                key={key}
                type="button"
                aria-pressed={getFilesTime() === key}
                onClick={() => setFilesUi({ time: key })}
                className={`rounded-full border px-2 py-0.5 text-[11px] ${getFilesTime() === key ? "border-[#b9cffc] bg-[#e8efff] text-accent-primary" : "border-app-border bg-app-bg text-tx-secondary hover:bg-app-hover"}`}
              >{t(`filesUi.${labelKey}`)}</button>
            ))}
          </div>
        </PanelSection>
        <PanelSection label={t("filesUi.displayLabel")}>
          <div className="grid grid-cols-2 gap-1 px-1">
            {([[ "list", "viewList"], ["grid", "viewGrid"]] as Array<[FilesViewMode, string]>).map(([mode, labelKey]) => (
              <button
                key={mode}
                type="button"
                aria-pressed={getFilesViewMode() === mode}
                onClick={() => setFilesUi({ view: mode })}
                className={`rounded-md border px-2 py-1 text-[11px] transition-colors ${getFilesViewMode() === mode ? "border-[#b9cffc] bg-[#e8efff] text-accent-primary" : "border-app-border bg-app-bg text-tx-secondary hover:bg-app-hover"}`}
              >{t(`filesUi.${labelKey}`)}</button>
            ))}
          </div>
          <div className="mt-1 grid grid-cols-3 gap-1 px-1">
            {([[ "flat", "groupFlat"], ["notebook", "groupNotebook"], ["folder", "groupFolder"]] as Array<[FilesGroupMode, string]>).map(([mode, labelKey]) => (
              <button
                key={mode}
                type="button"
                aria-pressed={getFilesGroupMode() === mode}
                onClick={() => setFilesUi({ group: mode })}
                className={`rounded-md border px-1 py-1 text-[11px] transition-colors ${getFilesGroupMode() === mode ? "border-[#b9cffc] bg-[#e8efff] text-accent-primary" : "border-app-border bg-app-bg text-tx-secondary hover:bg-app-hover"}`}
              >{t(`filesUi.${labelKey}`)}</button>
            ))}
          </div>
        </PanelSection>
        </>)}
        {getFilesSource() === "remote" && (<>
        {/* 存储：与「来源」同一套选中模型（radio 行 + 高亮），不再是一组无归属的筛选块。
            远程文件的筛选维度按此排列：存储 → 类型 → 排序 → 修改时间，与本地视图同构。 */}
        <PanelSection
          label={t("filesUi.storageLabel")}
          extra={(
            <button
              type="button"
              className="text-[11px] text-accent-primary hover:underline"
              onClick={() => window.dispatchEvent(new Event("baseforge:remote-open-manager"))}
            >
              {t("filesUi.manage")}
            </button>
          )}
        >
          <div className="space-y-0.5">
            {remoteSources.length === 0 ? (
              <p className="px-1 py-1 text-[11px] leading-4 text-tx-tertiary">{t("filesUi.emptyRemoteHint")}</p>
            ) : null}
            {remoteSources.map((source) => {
              const active = getFilesRemoteSourceId() === source.id;
              const Icon = source.type === "smb" ? Server : source.type === "webdav" ? Globe : Cloud;
              return (
                <button
                  key={source.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setFilesUi({ remoteSourceId: source.id })}
                  className={`flex h-8 w-full items-center gap-2 rounded-md px-2 text-[12px] transition-colors ${active ? "bg-[#e8efff] font-medium text-accent-primary dark:bg-accent-primary/15" : "text-tx-secondary hover:bg-app-hover"}`}
                  title={source.type === "smb" ? t("filesUi.smbSourceHint") : source.type === "webdav" ? t("filesUi.sourceType.webdav") : t("filesUi.sourceType.baidu")}
                >
                  <Icon size={14} className="shrink-0 opacity-80" />
                  <span className="min-w-0 flex-1 truncate text-left">{source.name}</span>
                  <span className="shrink-0 text-[10px] uppercase text-tx-tertiary">
                    {source.type === "smb" ? "smb" : source.type === "webdav" ? "dav" : "pan"}
                  </span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => window.dispatchEvent(new Event("baseforge:remote-open-manager"))}
              className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-[12px] text-tx-tertiary hover:bg-app-hover hover:text-accent-primary"
            >
              <Plus size={14} className="shrink-0 opacity-80" />
              <span className="min-w-0 flex-1 truncate text-left">{t("filesUi.addStorage")}</span>
            </button>
          </div>
        </PanelSection>
        <TypeFilterPopover
          label={t("filesUi.typeLabel")}
          // 首项显式给「全部」：TypeFilterPopover 把 items[0] 当重置项，
          // 不给的话「文档」会被当成全部，导致默认锁定且取消不掉。
          items={[
            { key: "all", label: t("filesUi.timeAll"), icon: <Layers size={12} /> },
            ...FILE_REMOTE_TYPE_CHIPS.map((chip) => ({
              key: chip.key,
              label: t(chip.label),
              icon: chip.key === "doc" ? <FileText size={12} />
                : chip.key === "image" ? <Image size={12} />
                : chip.key === "archive" ? <Archive size={12} />
                : <FileQuestion size={12} />,
            })),
          ]}
          selected={getFilesRemoteTypes().length ? getFilesRemoteTypes() : ["all"]}
          onChange={(keys) => setFilesUi({ remoteTypes: keys.filter((k) => k !== "all") })}
          multi
        />
        {/* 排序不放侧栏：主区工具栏右端已有排序入口，避免两处重复 */}
        <PanelSection label={t("filesUi.modifiedTimeLabel")}>
          <div className="flex flex-wrap gap-1 px-1">
            {([["all", "timeAll"], ["today", "timeToday"], ["week", "timeWeek"], ["month", "timeMonth"], ["older", "timeOlder"]] as Array<[string, string]>).map(([key, labelKey]) => (
              <button
                key={key}
                type="button"
                aria-pressed={getFilesRemoteTime() === key}
                onClick={() => setFilesUi({ remoteTime: key })}
                className={`rounded-full border px-2 py-0.5 text-[11px] ${getFilesRemoteTime() === key ? "border-[#b9cffc] bg-[#e8efff] text-accent-primary" : "border-app-border bg-app-bg text-tx-secondary hover:bg-app-hover"}`}
              >{t(`filesUi.${labelKey}`)}</button>
            ))}
          </div>
        </PanelSection>
        </>)}
      </div>
  );
}
