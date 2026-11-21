import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import i18n from "i18next";
import { Loader2 } from "lucide-react";
import type { PmWorkItemLog } from "@/types";
import { api } from "@/lib/api";

/** 活动流字段 → 展示名（含 M3 特殊记录）；值为 pmUi 命名空间下的 i18n key */
const FIELD_LABELS: Record<string, string> = {
  __created__: "pmUi.fieldCreated",
  title: "pmUi.fieldTitle",
  description: "pmUi.fieldDescription",
  status: "pmUi.fieldStatus",
  priority: "pmUi.fieldPriority",
  dueDate: "pmUi.fieldDueDate",
  type: "pmUi.fieldType",
  tags: "pmUi.tags",
  noteId: "pmUi.fieldNoteId",
  gitRepo: "pmUi.fieldGitRepo",
  gitBranch: "pmUi.fieldGitBranch",
  gitIssue: "pmUi.fieldGitIssue",
  gitIssueState: "pmUi.fieldGitIssueState",
  parentId: "pmUi.fieldParentId",
  noteLinked: "pmUi.fieldNoteLinked",
  noteUnlinked: "pmUi.fieldNoteUnlinked",
};

/** 状态 → i18n key（pmUi.status.*） */
const STATUS_LABELS: Record<string, string> = {
  todo: "pmUi.status.todo",
  doing: "pmUi.status.doing",
  review: "pmUi.status.review",
  done: "pmUi.status.done",
  canceled: "pmUi.status.canceled",
};

/** 优先级 → i18n key（pmUi.priority.*） */
const PRIORITY_LABELS: Record<string, string> = {
  urgent: "pmUi.priority.urgent",
  high: "pmUi.priority.high",
  medium: "pmUi.priority.medium",
  low: "pmUi.priority.low",
};

/** 值翻译：状态/优先级显示人话，其余原样（null → 空）。 */
function displayValue(field: string, value: string | null): string {
  if (value === null) return i18n.t("pmUi.valueEmpty");
  if (field === "status") return STATUS_LABELS[value] ? i18n.t(STATUS_LABELS[value]) : value;
  if (field === "priority") return PRIORITY_LABELS[value] ? i18n.t(PRIORITY_LABELS[value]) : value;
  if (field === "tags") {
    try {
      const parsed = JSON.parse(value) as string[];
      return Array.isArray(parsed) ? parsed.join("、") : value;
    } catch {
      return value;
    }
  }
  return value;
}

/** 工单类型/状态等 key 在 label 里出现时用括号原样保留，便于排查。 */
function formatLogLine(field: string, oldValue: string | null, newValue: string | null): string {
  if (field === "__created__") return i18n.t("pmUi.logCreated", { name: newValue ?? "" });
  const label = FIELD_LABELS[field] ? i18n.t(FIELD_LABELS[field]) : field;
  return i18n.t("pmUi.logChange", {
    field: label,
    before: displayValue(field, oldValue),
    after: displayValue(field, newValue),
  });
}

/** 活动流时间线（M3 B9）：item详情抽屉内的字段级变更历史。 */
export default function PmActivityTimeline({ itemId }: { itemId: string }) {
  const { t } = useTranslation();
  const [logs, setLogs] = useState<PmWorkItemLog[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    setLogs(null);
    setError("");
    api
      .listPmItemLogs(itemId)
      .then((res) => {
        if (alive) setLogs(res.logs);
      })
      .catch((err: unknown) => {
        if (alive) setError(err instanceof Error ? err.message : i18n.t("pmUi.activityLoadFailed"));
      });
    return () => {
      alive = false;
    };
  }, [itemId]);

  return (
    <div className="mt-3 rounded-lg border border-zinc-200 p-2 dark:border-zinc-700">
      <p className="flex items-center gap-1 text-[11px] font-medium text-tx-secondary">{t("pmUi.activityTitle")}</p>
      {error ? (
        <p className="mt-1.5 text-[11px] text-red-500">{error}</p>
      ) : logs === null ? (
        <p className="mt-1.5 flex items-center gap-1 text-[11px] text-zinc-400">
          <Loader2 size={11} className="animate-spin" /> {t("pmUi.activityLoading")}
        </p>
      ) : logs.length === 0 ? (
        <p className="mt-1.5 text-[11px] text-zinc-400">{t("pmUi.activityEmpty")}</p>
      ) : (
        <div className="mt-2 space-y-2">
          {logs.map((log, index) => (
            <div key={`${log.createdAt}-${index}`} className="flex gap-2">
              <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-zinc-300 dark:bg-zinc-600" />
              <div className="min-w-0 flex-1">
                <p className="break-words text-[11px] leading-4 text-tx-secondary">{formatLogLine(log.field, log.oldValue, log.newValue)}</p>
                <p className="text-[9px] text-zinc-400">{new Date(log.createdAt).toLocaleString()}</p>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
