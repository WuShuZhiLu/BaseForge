import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  AlertTriangle,
  CheckCircle2,
  GitCompare,
  History,
  Loader2,
  Merge,
  RotateCcw,
} from "lucide-react";
import {
  fetchConflictDetail,
  fetchConflicts,
  fetchResolvedConflicts,
  forkConflict,
  reopenConflict,
  resolveConflict,
  SYNC_CONFLICT_ENTITY_TYPES,
  type ConflictDetail,
  type ConflictSummary,
  type ResolvedConflictSummary,
} from "@/lib/syncLocalApi";
import { buildAutomaticConflictMerge } from "@/lib/syncConflictAutoMerge";
import { confirm } from "@/components/ui/confirm";
import { isProtectedNotePayload } from "@/lib/encryptedNotes/blockDocument";

const HISTORY_PAGE_SIZE = 20;
const ENTITY_TYPE_LABELS: Record<string, string> = {
  notebook: "conflictUi.entity.notebook",
  note: "conflictUi.entity.note",
  tag: "conflictUi.entity.tag",
  note_tag: "conflictUi.entity.noteTag",
  favorite: "conflictUi.entity.favorite",
  attachment: "conflictUi.entity.attachment",
  task: "conflictUi.entity.task",
  task_reminder: "conflictUi.entity.taskReminder",
  mindmap: "conflictUi.entity.mindmap",
};

/**
 * 冲突中心（Phase 5 + Phase 7）。
 *
 * 设计前提：正文冲突绝不能自动生成大量"xxx 冲突副本"污染知识树。
 * 因此两个版本都留在冲突台账里，由用户在这里显式选择：
 *
 *   保留本机 / 保留服务器 / 手动合并
 *
 * 另外提供"另存为新笔记"作为出口——只有用户主动点击才会产生新条目。
 * 解决后三方内容仍然保留，选错了还能回来取。
 */
export function ConflictCenter({
  deviceId,
  onResolved,
}: {
  deviceId: string | null;
  onResolved?: () => void;
}) {
  const { t } = useTranslation();
  const entityLabel = (value: string) => (ENTITY_TYPE_LABELS[value] ? t(ENTITY_TYPE_LABELS[value]) : value);
  const [items, setItems] = useState<ConflictSummary[]>([]);
  const [historyItems, setHistoryItems] = useState<ResolvedConflictSummary[]>([]);
  const [historyTotal, setHistoryTotal] = useState(0);
  const [historyEntityType, setHistoryEntityType] = useState("");
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyLoadingMore, setHistoryLoadingMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<ConflictDetail | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const [result, history] = await Promise.all([
        fetchConflicts(),
        fetchResolvedConflicts({
          limit: HISTORY_PAGE_SIZE,
          offset: 0,
          entityType: historyEntityType || undefined,
        }),
      ]);
      setItems(result.items);
      setHistoryItems(history.items);
      setHistoryTotal(history.total);
      const availableIds = new Set(result.items.map((item) => item.id));
      setSelectedIds((current) => new Set(
        [...current].filter((id) => availableIds.has(id)),
      ));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [historyEntityType]);

  useEffect(() => { void reload(); }, [reload]);

  const openDetail = async (id: string) => {
    setError(null);
    try {
      setSelected(await fetchConflictDetail(id));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleResolve = async (
    id: string,
    resolution: "keep-local" | "keep-remote",
  ) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    setWarning(null);
    try {
      await resolveConflict(id, { resolution, deviceId: deviceId ?? undefined });
      setSelected(null);
      await reload();
      onResolved?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleManualResolve = async (id: string, mergedPayload: Record<string, unknown>) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    setWarning(null);
    try {
      await resolveConflict(id,{resolution:"manual",mergedPayload,deviceId:deviceId ?? undefined});
      setSelected(null);
      await reload();
      onResolved?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally { setBusy(false); }
  };

  const handleFork = async (id: string, side: "local" | "remote") => {
    setBusy(true);
    setError(null);
    setNotice(null);
    setWarning(null);
    try {
      await forkConflict(id, side, deviceId ?? undefined);
      await reload();
      onResolved?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const allSelected = items.length > 0 && items.every((item) => selectedIds.has(item.id));

  const toggleAll = () => {
    setSelectedIds(allSelected ? new Set() : new Set(items.map((item) => item.id)));
  };

  const toggleItem = (id: string) => {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleBulkResolve = async (resolution: "keep-local" | "keep-remote") => {
    const targets = items.filter((item) => selectedIds.has(item.id));
    if (targets.length === 0) return;

    const sourceLabel = resolution === "keep-local" ? t("conflictUi.source.local") : t("conflictUi.source.remote");
    const ok = await confirm({
      title: t("conflictUi.confirmBulk.title", { count: targets.length, source: sourceLabel }),
      description: t("conflictUi.confirmBulk.description"),
      confirmText: t("conflictUi.confirmBulk.confirm", { source: sourceLabel }),
    });
    if (!ok) return;

    setBusy(true);
    setError(null);
    setNotice(null);
    setWarning(null);
    const failed: string[] = [];
    let resolvedCount = 0;

    try {
      for (const item of targets) {
        try {
          await resolveConflict(item.id, {
            resolution,
            deviceId: deviceId ?? undefined,
          });
          resolvedCount += 1;
        } catch (reason) {
          const title = item.localTitle || item.remoteTitle || item.entityId;
          const message = reason instanceof Error ? reason.message : String(reason);
          failed.push(`${title}：${message}`);
        }
      }

      setSelected(null);
      await reload();
      if (resolvedCount > 0) onResolved?.();
      if (failed.length > 0) {
        setError(t("conflictUi.bulkPartialError", { resolved: resolvedCount, failed: failed.length, detail: failed.join("；") }));
      } else {
        setNotice(t("conflictUi.bulkDone", { count: resolvedCount, source: sourceLabel }));
      }
    } finally {
      setBusy(false);
    }
  };

  const handleAutomaticMerge = async () => {
    const targets = items.filter((item) => selectedIds.has(item.id));
    if (targets.length === 0) return;

    const ok = await confirm({
      title: t("conflictUi.confirmMerge.title", { count: targets.length }),
      description: t("conflictUi.confirmMerge.description"),
      confirmText: t("conflictUi.confirmMerge.confirm"),
    });
    if (!ok) return;

    setBusy(true);
    setError(null);
    setNotice(null);
    setWarning(null);
    const blocked: string[] = [];
    const failed: string[] = [];
    let mergedCount = 0;

    try {
      for (const item of targets) {
        const title = item.localTitle || item.remoteTitle || item.entityId;
        try {
          const detail = await fetchConflictDetail(item.id);
          const merged = buildAutomaticConflictMerge(detail);
          if (!merged.ok) {
            const reason = merged.reason === "missing-base"
              ? t("conflictUi.mergeReason.missingBase")
              : merged.reason === "encrypted-content"
                ? t("conflictUi.mergeReason.encrypted")
                : merged.reason === "missing-side"
                  ? t("conflictUi.mergeReason.missingSide")
                  : t("conflictUi.mergeReason.overlap", { fields: merged.conflictFields.join("、") });
            blocked.push(`${title}（${reason}）`);
            continue;
          }

          await resolveConflict(item.id, {
            resolution: "manual",
            mergedPayload: merged.payload,
            deviceId: deviceId ?? undefined,
          });
          mergedCount += 1;
        } catch (reason) {
          const message = reason instanceof Error ? reason.message : String(reason);
          failed.push(`${title}：${message}`);
        }
      }

      setSelected(null);
      await reload();
      if (mergedCount > 0) onResolved?.();

      if (blocked.length > 0) {
        const sample = blocked.slice(0, 3).join("；");
        const more = blocked.length > 3 ? t("conflictUi.mergeBlockedMore", { count: blocked.length - 3 }) : "";
        setWarning(t("conflictUi.mergeBlocked", { merged: mergedCount, blocked: blocked.length, sample, more }));
      } else if (failed.length === 0) {
        setNotice(t("conflictUi.mergeDone", { count: mergedCount }));
      }

      if (failed.length > 0) {
        setError(t("conflictUi.mergeFailed", { count: failed.length, detail: failed.join("；") }));
      }
    } finally {
      setBusy(false);
    }
  };

  const handleReopen = async (item: ResolvedConflictSummary) => {
    const title = item.localTitle || item.remoteTitle || item.entityId;
    const ok = await confirm({
      title: t("conflictUi.reopen.title", { title }),
      description: t("conflictUi.reopen.description"),
      confirmText: t("conflictUi.reopen.confirm"),
    });
    if (!ok) return;

    setBusy(true);
    setError(null);
    setNotice(null);
    setWarning(null);
    try {
      const result = await reopenConflict(item.id);
      setSelected(null);
      await reload();
      setNotice(result.message);
      onResolved?.();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy(false);
    }
  };

  const handleLoadMoreHistory = async () => {
    if (historyLoadingMore || historyItems.length >= historyTotal) return;
    setHistoryLoadingMore(true);
    setError(null);
    try {
      const history = await fetchResolvedConflicts({
        limit: HISTORY_PAGE_SIZE,
        offset: historyItems.length,
        entityType: historyEntityType || undefined,
      });
      setHistoryItems((current) => {
        const byId = new Map(current.map((item) => [item.id, item]));
        for (const item of history.items) byId.set(item.id, item);
        return [...byId.values()];
      });
      setHistoryTotal(history.total);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setHistoryLoadingMore(false);
    }
  };

  if (loading) {
    return (
      <section className="space-y-2">
        <h3 className="text-sm font-medium">{t("conflictUi.title")}</h3>
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          {t("conflictUi.checking")}
        </div>
      </section>
    );
  }

  return (
    <section className="space-y-3">
      <h3 className="flex items-center gap-2 text-sm font-medium">
        <GitCompare className="h-4 w-4" />
        {t("conflictUi.heading", { count: items.length })}
      </h3>
      {items.length === 0 ? (
        <p className="text-xs text-muted-foreground">{t("conflictUi.empty")}</p>
      ) : (
        <>
      <p className="text-xs text-muted-foreground">
        {t("conflictUi.hint")}
      </p>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/30 p-2 text-xs">
        <label className="flex cursor-pointer items-center gap-2">
          <input
            type="checkbox"
            checked={allSelected}
            disabled={busy}
            onChange={toggleAll}
            className="h-3.5 w-3.5 accent-primary"
            aria-label={t("conflictUi.selectAllAria")}
          />
          <span>{t("conflictUi.selectionSummary", { action: allSelected ? t("conflictUi.clearAll") : t("conflictUi.selectAll"), count: selectedIds.size })}</span>
        </label>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busy || selectedIds.size === 0}
            onClick={() => { void handleAutomaticMerge(); }}
            className="inline-flex items-center gap-1 rounded bg-primary px-2.5 py-1.5 text-primary-foreground disabled:opacity-50"
            title={t("conflictUi.autoMergeTitle")}
          >
            <Merge className="h-3.5 w-3.5" />
            {busy ? t("conflictUi.processing") : t("conflictUi.autoMerge")}
          </button>
          <button
            type="button"
            disabled={busy || selectedIds.size === 0}
            onClick={() => { void handleBulkResolve("keep-local"); }}
            className="rounded border px-2.5 py-1.5 hover:bg-accent disabled:opacity-50"
          >
            {busy ? t("conflictUi.processing") : t("conflictUi.keepLocalAll")}
          </button>
          <button
            type="button"
            disabled={busy || selectedIds.size === 0}
            onClick={() => { void handleBulkResolve("keep-remote"); }}
            className="rounded border px-2.5 py-1.5 hover:bg-accent disabled:opacity-50"
          >
            {busy ? t("conflictUi.processing") : t("conflictUi.keepRemoteAll")}
          </button>
        </div>
      </div>

      <ul className="space-y-2">
        {items.map((item) => (
          <li key={item.id} className="rounded-md border p-3 text-xs">
            <div className="flex items-start justify-between gap-2">
              <div className="flex min-w-0 items-start gap-2">
                <input
                  type="checkbox"
                  checked={selectedIds.has(item.id)}
                  disabled={busy}
                  onChange={() => toggleItem(item.id)}
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-primary"
                  aria-label={t("conflictUi.selectItemAria", { title: item.localTitle || item.remoteTitle || item.entityId })}
                />
                <div className="min-w-0">
                  <p className="truncate font-medium">
                    {item.localTitle || item.remoteTitle || item.entityId}
                  </p>
                  <p className="mt-0.5 text-muted-foreground">
                    {t("conflictUi.itemMeta", { type: entityLabel(item.entityType), local: item.localVersion ?? "?", remote: item.remoteVersion ?? "?" })}
                    {item.diffFields.length > 0
                      ? t("conflictUi.itemDiff", { fields: item.diffFields.slice(0, 4).join("、") })
                      : ""}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => { void openDetail(item.id); }}
                className="shrink-0 rounded border px-2 py-1 hover:bg-accent"
              >
                {t("conflictUi.view")}
              </button>
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => { void handleResolve(item.id, "keep-local"); }}
                className="rounded border px-2 py-1 hover:bg-accent disabled:opacity-50"
              >
                {t("conflictUi.keepLocal")}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => { void handleResolve(item.id, "keep-remote"); }}
                className="rounded border px-2 py-1 hover:bg-accent disabled:opacity-50"
              >
                {t("conflictUi.keepRemote")}
              </button>
              <button type="button" disabled={busy}
                onClick={() => { void openDetail(item.id); }}
                className="inline-flex items-center gap-1 rounded border px-2 py-1 hover:bg-accent disabled:opacity-50">
                <Merge className="h-3.5 w-3.5" />{t("conflictUi.manualMerge")}
              </button>
              {item.entityType === "note" ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => { void handleFork(item.id, "remote"); }}
                  className="rounded border px-2 py-1 text-muted-foreground hover:bg-accent disabled:opacity-50"
                  title={t("conflictUi.forkTitle")}
                >
                  {t("conflictUi.fork")}
                </button>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
        </>
      )}

      {warning ? (
        <p className="flex items-start gap-2 text-xs text-amber-600">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {warning}
        </p>
      ) : null}

      {error ? (
        <p className="flex items-start gap-2 text-xs text-destructive">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {error}
        </p>
      ) : null}

      {notice ? (
        <p className="flex items-start gap-2 text-xs text-emerald-600">
          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {notice}
        </p>
      ) : null}

      {historyTotal > 0 || historyEntityType !== "" || historyOpen ? (
        <ResolvedConflictHistory
          items={historyItems}
          total={historyTotal}
          entityType={historyEntityType}
          open={historyOpen}
          busy={busy}
          loadingMore={historyLoadingMore}
          onToggle={() => setHistoryOpen((value) => !value)}
          onEntityTypeChange={setHistoryEntityType}
          onLoadMore={() => { void handleLoadMoreHistory(); }}
          onView={(id) => { void openDetail(id); }}
          onReopen={(item) => { void handleReopen(item); }}
        />
      ) : null}

      {selected ? (
        <ConflictDiff detail={selected} busy={busy} onClose={() => setSelected(null)}
          onManual={(payload) => handleManualResolve(selected.id,payload)} />
      ) : null}
    </section>
  );
}

function ResolvedConflictHistory({
  items,
  total,
  entityType,
  open,
  busy,
  loadingMore,
  onToggle,
  onEntityTypeChange,
  onLoadMore,
  onView,
  onReopen,
}: {
  items: ResolvedConflictSummary[];
  total: number;
  entityType: string;
  open: boolean;
  busy: boolean;
  loadingMore: boolean;
  onToggle: () => void;
  onEntityTypeChange: (entityType: string) => void;
  onLoadMore: () => void;
  onView: (id: string) => void;
  onReopen: (item: ResolvedConflictSummary) => void;
}) {
  const { t } = useTranslation();
  const entityLabel = (value: string) => (ENTITY_TYPE_LABELS[value] ? t(ENTITY_TYPE_LABELS[value]) : value);
  const formatResolvedAt = (value: string) => {
    const parsed = new Date(value.includes("T") ? value : `${value.replace(" ", "T")}Z`);
    return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleString();
  };

  return (
    <section className="space-y-2 border-t pt-3">
      <button
        type="button"
        onClick={onToggle}
        className="flex items-center gap-2 text-xs font-medium text-muted-foreground hover:text-foreground"
      >
        <History className="h-3.5 w-3.5" />
        {t("conflictUi.history.heading", { total })}
        <span>{open ? t("conflictUi.history.collapse") : t("conflictUi.history.expand")}</span>
      </button>
      {open ? (
        <>
          <p className="text-xs text-muted-foreground">
            {t("conflictUi.history.hint")}
          </p>
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <span>{t("conflictUi.history.typeLabel")}</span>
            <select
              aria-label={t("conflictUi.history.typeFilterAria")}
              value={entityType}
              disabled={busy || loadingMore}
              onChange={(event) => onEntityTypeChange(event.target.value)}
              className="rounded border bg-background px-2 py-1 text-foreground outline-none focus:ring-2 focus:ring-ring"
            >
              <option value="">{t("conflictUi.history.allTypes")}</option>
              {SYNC_CONFLICT_ENTITY_TYPES.map((value) => (
                <option key={value} value={value}>{entityLabel(value)}</option>
              ))}
            </select>
          </label>
          {items.length === 0 ? (
            <p className="rounded-md border border-dashed p-3 text-xs text-muted-foreground">
              {t("conflictUi.history.empty")}
            </p>
          ) : null}
          <ul className="space-y-2">
            {items.map((item) => (
              <li key={item.id} className="rounded-md border border-dashed p-3 text-xs">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate font-medium">
                      {item.localTitle || item.remoteTitle || item.entityId}
                    </p>
                    <p className="mt-0.5 text-muted-foreground">
                      {t("conflictUi.history.resolvedAt", { type: entityLabel(item.entityType), time: formatResolvedAt(item.resolvedAt) })}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onView(item.id)}
                      className="rounded border px-2 py-1 hover:bg-accent disabled:opacity-50"
                    >
                      {t("conflictUi.history.view")}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onReopen(item)}
                      className="inline-flex items-center gap-1 rounded border px-2 py-1 hover:bg-accent disabled:opacity-50"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />{t("conflictUi.reopen.confirm")}
                    </button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
          {items.length < total ? (
            <button
              type="button"
              disabled={busy || loadingMore}
              onClick={onLoadMore}
              className="inline-flex items-center gap-1 rounded border px-2.5 py-1.5 text-xs hover:bg-accent disabled:opacity-50"
            >
              {loadingMore ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              {loadingMore ? t("conflictUi.history.loadingMore") : t("conflictUi.history.loadMore", { shown: items.length, total })}
            </button>
          ) : null}
        </>
      ) : null}
    </section>
  );
}

/**
 * 差异对照。
 *
 * 只对比字段级差异并展示两侧取值。正文这类大字段做截断预览——
 * 完整逐字符 diff 属于编辑器职责，在设置页里渲染大正文只会拖慢页面。
 */
function ConflictDiff({
  detail,
  busy,
  onClose,
  onManual,
}: {
  detail: ConflictDetail;
  busy: boolean;
  onClose: () => void;
  onManual: (payload:Record<string,unknown>) => Promise<void>;
}) {
  const { t } = useTranslation();
  const [editing,setEditing] = useState(false);
  const [draft,setDraft] = useState("");
  const [draftError,setDraftError] = useState<string|null>(null);
  const encrypted = detail.entityType === "note" && [detail.base, detail.local, detail.remote].some(isProtectedNotePayload);
  const preview = (value: unknown): string => {
    if (value === undefined || value === null) return "—";
    const text = typeof value === "string" ? value : JSON.stringify(value);
    return text.length > 200 ? `${text.slice(0, 200)}…` : text;
  };

  const beginManual = () => {
    setDraft(JSON.stringify({...detail.remote,...detail.local},null,2));
    setDraftError(null);
    setEditing(true);
  };

  const submitManual = async () => {
    try {
      const payload = JSON.parse(draft) as unknown;
      if (!payload || Array.isArray(payload) || typeof payload !== "object") {
        throw new Error("合并结果必须是 JSON 对象");
      }
      setDraftError(null);
      await onManual(payload as Record<string,unknown>);
    } catch (reason) {
      setDraftError(reason instanceof Error ? reason.message : t("conflictUi.diff.invalidJson"));
    }
  };

  return (
    <div className="rounded-md border bg-muted/30 p-3 text-xs">
      <div className="flex items-center justify-between">
        <p className="font-medium">{t("conflictUi.diff.title")}</p>
        <button type="button" onClick={onClose} className="text-muted-foreground hover:text-foreground">
          {t("conflictUi.diff.collapse")}
        </button>
      </div>

      {encrypted ? (
        <div className="mt-2 grid grid-cols-2 gap-3">
          <div><p className="font-medium">{t("conflictUi.diff.local")}</p><p className="mt-1">{String(detail.local?.title || t("conflictUi.diff.encryptedTitle"))}</p><p className="text-muted-foreground">{t("conflictUi.diff.encryptedBody")}</p></div>
          <div><p className="font-medium">{t("conflictUi.diff.remote")}</p><p className="mt-1">{String(detail.remote?.title || t("conflictUi.diff.encryptedTitle"))}</p><p className="text-muted-foreground">{t("conflictUi.diff.encryptedBody")}</p></div>
        </div>
      ) : detail.diffFields.length === 0 ? (
        <p className="mt-2 text-muted-foreground">{t("conflictUi.diff.same")}</p>
      ) : (
        <table className="mt-2 w-full table-fixed border-collapse">
          <thead>
            <tr className="text-left text-muted-foreground">
              <th className="w-1/5 py-1">{t("conflictUi.diff.field")}</th>
              <th className="w-2/5 py-1">{t("conflictUi.diff.local")}</th>
              <th className="w-2/5 py-1">{t("conflictUi.diff.remote")}</th>
            </tr>
          </thead>
          <tbody>
            {detail.diffFields.map((field) => (
              <tr key={field} className="border-t align-top">
                <td className="py-1 font-mono">{field}</td>
                <td className="py-1 break-words">{preview(detail.local?.[field])}</td>
                <td className="py-1 break-words">{preview(detail.remote?.[field])}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {detail.status === "resolved" ? (
        <p className="mt-3 border-t pt-3 text-muted-foreground">
          {t("conflictUi.diff.resolvedNote")}
        </p>
      ) : encrypted ? (
        <p className="mt-3 border-t pt-3 text-muted-foreground">
          {t("conflictUi.diff.encryptedNote")}
        </p>
      ) : editing ? (
        <div className="mt-3 space-y-2 border-t pt-3">
          <p className="font-medium">{t("conflictUi.diff.editTitle")}</p>
          <p className="text-muted-foreground">{t("conflictUi.diff.editHint")}</p>
          <textarea value={draft} onChange={(event) => setDraft(event.target.value)} spellCheck={false}
            className="min-h-56 w-full resize-y rounded border bg-background p-2 font-mono text-xs outline-none focus:ring-2 focus:ring-ring" />
          {draftError ? <p className="text-destructive">{draftError}</p> : null}
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={() => { void submitManual(); }}
              className="rounded bg-primary px-2.5 py-1.5 text-primary-foreground disabled:opacity-50">
              {busy ? t("conflictUi.diff.saving") : t("conflictUi.diff.save")}
            </button>
            <button type="button" disabled={busy} onClick={() => setEditing(false)} className="rounded border px-2.5 py-1.5">{t("conflictUi.diff.cancel")}</button>
          </div>
        </div>
      ) : (
        <button type="button" onClick={beginManual}
          className="mt-3 inline-flex items-center gap-1 rounded border px-2.5 py-1.5 hover:bg-accent">
          <Merge className="h-3.5 w-3.5" />{t("conflictUi.diff.manualEdit")}
        </button>
      )}
    </div>
  );
}
