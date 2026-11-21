import React, { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Table2, ExternalLink, Loader2, AlertTriangle } from "lucide-react";
import SheetGrid from "@/components/SheetGrid";
import { getSheet, saveSheet } from "@/lib/sheetApi";
import { normalizeSheetData, type SheetDataModel } from "@/lib/sheetModel";
import { pushSheetAppPath } from "@/lib/sheetDeepLink";

/**
 * 轻量表格嵌入卡片（阶段 2 · 表格块 ⇆ 表格文档互通，方案 A）。
 *
 * 语法：![[sheet:<uuid>]]（与 ![[mindmap:id]] / ![[note:…#blk:…]] 同属
 * BlockEmbedExtension 的 wiki 嵌入管线，markdown 往返天然保真）。
 * 数据单一来源：表格文档本身（getSheet）。块内可编辑（onChange →
 * saveSheet 乐观锁）；删除表格文档后显示占位。
 */

export function parseSheetEmbedHref(href: string): string | null {
  const match = /^sheet:([0-9a-f-]{36})$/i.exec((href || "").trim());
  return match ? match[1] : null;
}

export function buildSheetEmbedMarkdown(id: string): string | null {
  const normalized = parseSheetEmbedHref(`sheet:${id}`);
  return normalized ? `![[sheet:${normalized}]]` : null;
}

export default function SheetEmbedCard({ href }: { href: string }) {
  const { t } = useTranslation();
  const sheetId = parseSheetEmbedHref(href);
  const [data, setData] = useState<SheetDataModel | null>(null);
  const [title, setTitle] = useState<string>(() => t("sheetUi.untitled"));
  const [canEdit, setCanEdit] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>("");

  const load = useCallback(async () => {
    if (!sheetId) return;
    setLoading(true);
    setError("");
    try {
      const doc = await getSheet(sheetId);
      setData(normalizeSheetData(doc.data));
      setCanEdit(Boolean(doc.canEdit));
      setUpdatedAt(doc.updatedAt ?? null);
      setTitle(doc.title || t("sheetUi.untitled"));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [sheetId, t]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleChange = useCallback(
    (recipe: (data: SheetDataModel) => SheetDataModel) => {
      if (!sheetId || !data) return;
      const next = recipe(data);
      setData(next);
      if (!updatedAt) return;
      void saveSheet(sheetId, next, updatedAt)
        .then((saved) => {
          setUpdatedAt(saved.updatedAt ?? null);
        })
        .catch(() => {
          setError(t("sheetUi.saveFailedReopen"));
        });
    },
    [data, sheetId, updatedAt, t],
  );

  if (!sheetId) {
    return (
      <div className="flex items-center gap-2 p-3 text-xs text-amber-600">
        <AlertTriangle size={14} />
        {t("sheetUi.invalidEmbed")}
      </div>
    );
  }

  return (
    <div
      data-sheet-embed=""
      data-sheet-id={sheetId}
      className="embed-block-wrapper min-w-0 max-w-full"
      onKeyDown={(event) => event.stopPropagation()}
    >
      <div className="embed-block-toolbar" contentEditable={false}>
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <Table2 size={14} className="embed-block-icon" />
          <span className="embed-block-title">{title}</span>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            contentEditable={false}
            className="embed-block-tool-btn"
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              pushSheetAppPath(sheetId);
            }}
            title={t("sheetUi.openEditor")}
          >
            <ExternalLink size={12} />
            {t("common.open")}
          </button>
        </div>
      </div>
      {loading ? (
        <div className="flex h-24 items-center justify-center gap-2 text-xs text-tx-tertiary">
          <Loader2 size={14} className="animate-spin" />
          {t("sheetUi.loading")}
        </div>
      ) : error || !data ? (
        <div className="flex h-24 items-center justify-center gap-2 text-xs text-tx-tertiary">
          <AlertTriangle size={14} className="text-amber-500" />
          {error || t("sheetUi.embedMissing")}
        </div>
      ) : (
        <div className="max-h-[420px] overflow-auto">
          <SheetGrid data={data} canEdit={canEdit} onChange={handleChange} />
        </div>
      )}
    </div>
  );
}
