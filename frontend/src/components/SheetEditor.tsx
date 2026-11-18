import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ArrowDownAZ,
  ArrowUpAZ,
  Columns3,
  Copy,
  Download,
  Eraser,
  Filter,
  Loader2,
  Minus,
  Plus,
  Rows3,
  Save,
  Table2,
  Trash2,
  Upload,
  X,
} from "lucide-react";

import SheetGrid, { resolveSheetSelectionBounds, type SheetSelection } from "@/components/SheetGrid";
import { getSheet, saveSheet } from "@/lib/sheetApi";
import { createSheetXlsx, parseSheetXlsx, XLSX_MIME } from "@/lib/sheetXlsx";
import {
  addSheetColumn,
  addSheetRow,
  deleteSheetColumn,
  deleteSheetRow,
  filterSheetRows,
  resizeSheetColumn,
  resizeSheetRow,
  setSheetCell,
  setSheetColumnAlignment,
  setSheetColumnType,
  sheetCellKey,
  sheetFromCsv,
  sheetToCsv,
  sortSheetRows,
  type SheetCellType,
  type SheetDataModel,
  type SheetTextAlign,
} from "@/lib/sheetModel";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";

interface SheetEditorProps {
  noteId: string;
  onRequestClose?: () => void;
}

export default function SheetEditor({ noteId, onRequestClose }: SheetEditorProps) {
  const { t } = useTranslation();
  const [title, setTitle] = useState(() => t("sheetUi.untitled"));
  const [data, setData] = useState<SheetDataModel | null>(null);
  const [canEdit, setCanEdit] = useState(false);
  const [updatedAt, setUpdatedAt] = useState("");
  const [selection, setSelection] = useState<SheetSelection>(null);
  const [filterQuery, setFilterQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [saveState, setSaveState] = useState<"saved" | "dirty" | "saving" | "conflict" | "error">("saved");
  const revisionRef = useRef(0);
  const updatedAtRef = useRef("");
  const dataRef = useRef<SheetDataModel | null>(null);
  const csvInputRef = useRef<HTMLInputElement>(null);
  const xlsxInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => { dataRef.current = data; }, [data]);
  useEffect(() => { updatedAtRef.current = updatedAt; }, [updatedAt]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const sheet = await getSheet(noteId);
      setTitle(sheet.title);
      setData(sheet.data);
      dataRef.current = sheet.data;
      setCanEdit(sheet.canEdit);
      setUpdatedAt(sheet.updatedAt);
      updatedAtRef.current = sheet.updatedAt;
      setSaveState("saved");
      setFilterQuery("");
      setSelection(sheet.data.rows[0] && sheet.data.columns[0]
        ? { rowId: sheet.data.rows[0].id, columnId: sheet.data.columns[0].id }
        : null);
    } catch (caughtError: unknown) {
      const error = caughtError as Error & { code?: string };
      toast.error(error?.message || t("sheetUi.toast.loadFailed"));
      setSaveState("error");
    } finally {
      setLoading(false);
    }
  }, [noteId, t]);

  useEffect(() => { void load(); }, [load]);

  const mutate = useCallback((recipe: (current: SheetDataModel) => SheetDataModel) => {
    if (!canEdit) return;
    setData((current) => {
      if (!current) return current;
      revisionRef.current += 1;
      setSaveState("dirty");
      return recipe(current);
    });
  }, [canEdit]);

  useEffect(() => {
    if (!canEdit || !data || saveState !== "dirty") return;
    const timer = window.setTimeout(async () => {
      const snapshot = dataRef.current;
      if (!snapshot) return;
      const revision = revisionRef.current;
      setSaveState("saving");
      try {
        const result = await saveSheet(noteId, snapshot, updatedAtRef.current);
        setUpdatedAt(result.updatedAt);
        updatedAtRef.current = result.updatedAt;
        if (revisionRef.current === revision) setSaveState("saved");
        else setSaveState("dirty");
      } catch (caughtError: unknown) {
      const error = caughtError as Error & { code?: string };
        if (error?.code === "SHEET_CONFLICT") {
          setSaveState("conflict");
          toast.error(t("sheetUi.toast.conflict"));
        } else {
          setSaveState("error");
          toast.error(error?.message || t("sheetUi.toast.saveFailed"));
        }
      }
    }, 500);
    return () => window.clearTimeout(timer);
  }, [canEdit, data, noteId, saveState, t]);

  const selectedRow = useMemo(
    () => selection && data?.rows.find((row) => row.id === selection.rowId),
    [data?.rows, selection],
  );
  const selectedColumn = useMemo(
    () => selection && data?.columns.find((column) => column.id === selection.columnId),
    [data?.columns, selection],
  );
  const visibleRows = useMemo(
    () => data ? filterSheetRows(data, selectedColumn?.id || null, filterQuery) : [],
    [data, filterQuery, selectedColumn?.id],
  );
  // 区域多选：anchor→focus 的矩形范围；单格选择也返回 1×1。
  const selectionBounds = useMemo(
    () => (data ? resolveSheetSelectionBounds(selection, data.rows, data.columns) : null),
    [data, selection],
  );
  const selectionSize = selectionBounds
    ? (selectionBounds.r2 - selectionBounds.r1 + 1) * (selectionBounds.c2 - selectionBounds.c1 + 1)
    : 0;

  const copySelection = useCallback(async () => {
    if (!data || !selectionBounds) return;
    const lines: string[] = [];
    for (let rowIndex = selectionBounds.r1; rowIndex <= selectionBounds.r2; rowIndex += 1) {
      const row = data.rows[rowIndex];
      if (!row) continue;
      const cells: string[] = [];
      for (let columnIndex = selectionBounds.c1; columnIndex <= selectionBounds.c2; columnIndex += 1) {
        const column = data.columns[columnIndex];
        if (!column) continue;
        cells.push(data.cells[sheetCellKey(row.id, column.id)] || "");
      }
      lines.push(cells.join("\t"));
    }
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      toast.success(t("sheetUi.toast.copied", { count: selectionSize }));
    } catch {
      toast.error(t("sheetUi.toast.copyFailed"));
    }
  }, [data, selectionBounds, selectionSize, t]);

  const clearSelection = useCallback(() => {
    if (!canEdit || !selectionBounds) return;
    mutate((current) => {
      let next = current;
      for (let rowIndex = selectionBounds.r1; rowIndex <= selectionBounds.r2; rowIndex += 1) {
        const row = current.rows[rowIndex];
        if (!row) continue;
        for (let columnIndex = selectionBounds.c1; columnIndex <= selectionBounds.c2; columnIndex += 1) {
          const column = current.columns[columnIndex];
          if (!column) continue;
          next = setSheetCell(next, row.id, column.id, "");
        }
      }
      return next;
    });
  }, [canEdit, selectionBounds, mutate]);

  const addRow = () => mutate((current) => {
    const next = addSheetRow(current);
    const row = next.rows[next.rows.length - 1];
    if (row && next.columns[0]) setSelection({ rowId: row.id, columnId: next.columns[0].id });
    return next;
  });
  const addColumn = () => mutate((current) => {
    const next = addSheetColumn(current);
    const column = next.columns[next.columns.length - 1];
    if (column && next.rows[0]) setSelection({ rowId: next.rows[0].id, columnId: column.id });
    return next;
  });

  const exportCsv = useCallback(() => {
    if (!data) return;
    const blob = new Blob([`\uFEFF${sheetToCsv(data)}`], { type: "text/csv;charset=utf-8" });
    const href = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = href;
    anchor.download = `${(title || t("sheetUi.untitled")).replace(/[\\/:*?"<>|]+/g, "_")}.csv`;
    anchor.click();
    URL.revokeObjectURL(href);
  }, [data, t, title]);

  const exportXlsx = useCallback(async () => {
    if (!data) return;
    try {
      const buffer = await createSheetXlsx(data, title || t("sheetUi.untitled"));
      const href = URL.createObjectURL(new Blob([buffer], { type: XLSX_MIME }));
      const anchor = document.createElement("a");
      anchor.href = href;
      anchor.download = `${(title || t("sheetUi.untitled")).replace(/[\\/:*?"<>|]+/g, "_")}.xlsx`;
      anchor.click();
      URL.revokeObjectURL(href);
    } catch (caughtError: unknown) {
      const error = caughtError as Error & { code?: string };
      toast.error(error?.message || t("sheetUi.toast.xlsxExportFailed"));
    }
  }, [data, t, title]);

  const importXlsx = useCallback(async (file: File | undefined) => {
    if (!file || !canEdit) return;
    try {
      const imported = await parseSheetXlsx(file);
      mutate(() => imported);
      setFilterQuery("");
      setSelection(imported.rows[0] && imported.columns[0]
        ? { rowId: imported.rows[0].id, columnId: imported.columns[0].id }
        : null);
      toast.success(t("sheetUi.toast.xlsxImported", { rows: imported.rows.length, columns: imported.columns.length }));
    } catch (caughtError: unknown) {
      const error = caughtError as Error & { code?: string };
      toast.error(error?.message || t("sheetUi.toast.xlsxImportFailed"));
    } finally {
      if (xlsxInputRef.current) xlsxInputRef.current.value = "";
    }
  }, [canEdit, mutate, t]);

  const importCsv = useCallback(async (file: File | undefined) => {
    if (!file || !canEdit) return;
    try {
      const imported = sheetFromCsv(await file.text());
      mutate(() => imported);
      setFilterQuery("");
      setSelection(imported.rows[0] && imported.columns[0]
        ? { rowId: imported.rows[0].id, columnId: imported.columns[0].id }
        : null);
      toast.success(t("sheetUi.toast.imported", { rows: imported.rows.length, columns: imported.columns.length }));
    } catch (caughtError: unknown) {
      const error = caughtError as Error & { code?: string };
      toast.error(error?.message || t("sheetUi.toast.csvImportFailed"));
    } finally {
      if (csvInputRef.current) csvInputRef.current.value = "";
    }
  }, [canEdit, mutate, t]);

  const statusLabel = saveState === "saving"
    ? t("sheetUi.status.saving")
    : saveState === "dirty"
      ? t("sheetUi.status.dirty")
      : saveState === "conflict"
        ? t("sheetUi.status.conflict")
        : saveState === "error"
          ? t("sheetUi.status.error")
          : t("sheetUi.status.saved");

  if (loading) {
    return <div className="flex flex-1 items-center justify-center text-tx-tertiary"><Loader2 className="mr-2 animate-spin" size={18} />{t("sheetUi.loading")}</div>;
  }
  if (!data) {
    return <div className="flex flex-1 flex-col items-center justify-center gap-3 text-tx-secondary"><Table2 size={28} /><span>{t("sheetUi.cannotOpen")}</span><button className="rounded-md border border-app-border px-3 py-1.5 text-sm" onClick={() => void load()}>{t("sheetUi.reload")}</button></div>;
  }

  return (
    <section className="flex min-h-0 flex-1 flex-col bg-app-bg" data-sheet-editor>
      <header className="flex min-h-12 items-center gap-2 border-b border-app-border px-3">
        <Table2 size={18} className="shrink-0 text-sky-500" />
        <div className="min-w-0 flex-1 truncate text-sm font-semibold text-tx-primary">{title}</div>
        <span className={cn("text-xs", saveState === "conflict" || saveState === "error" ? "text-red-500" : "text-tx-tertiary")}>
          {saveState === "saving" ? <Loader2 size={13} className="inline animate-spin" /> : <Save size={13} className="inline" />} {statusLabel}
        </span>
        {(saveState === "conflict" || saveState === "error") && (
          <button className="rounded-md border border-app-border px-2 py-1 text-xs text-tx-secondary hover:bg-app-hover" onClick={() => void load()}>{t("sheetUi.reload")}</button>
        )}
        {onRequestClose && <button className="rounded-md p-1.5 text-tx-tertiary hover:bg-app-hover" onClick={onRequestClose} aria-label={t("sheetUi.close")}><X size={17} /></button>}
      </header>

      <div className="flex flex-wrap items-center gap-1 border-b border-app-border bg-app-surface px-2 py-1.5">
        <button disabled={!canEdit} className="sheet-tool" onClick={addRow}><Rows3 size={14} />{t("sheetUi.toolbar.addRow")}</button>
        <button disabled={!canEdit} className="sheet-tool" onClick={addColumn}><Columns3 size={14} />{t("sheetUi.toolbar.addColumn")}</button>
        <span className="mx-1 h-5 w-px bg-app-border" />
        <button disabled={!canEdit || !selection || data.rows.length <= 1} className="sheet-tool" onClick={() => selection && mutate(d => deleteSheetRow(d, selection.rowId))}><Trash2 size={14} />{t("sheetUi.toolbar.deleteRow")}</button>
        <button disabled={!canEdit || !selection || data.columns.length <= 1} className="sheet-tool" onClick={() => selection && mutate(d => deleteSheetColumn(d, selection.columnId))}><Trash2 size={14} />{t("sheetUi.toolbar.deleteColumn")}</button>
        <button disabled={!selectionBounds} className="sheet-tool" onClick={() => void copySelection()}><Copy size={14} />{selectionSize > 1 ? t("sheetUi.toolbar.copySelectionCount", { count: selectionSize }) : t("sheetUi.toolbar.copySelection")}</button>
        <button disabled={!canEdit || !selectionBounds} className="sheet-tool" onClick={clearSelection}><Eraser size={14} />{t("sheetUi.toolbar.clearSelection")}</button>
        <span className="mx-1 h-5 w-px bg-app-border" />
        <button disabled={!canEdit || !selectedColumn} className="sheet-tool" onClick={() => selectedColumn && mutate(d => resizeSheetColumn(d, selectedColumn.id, selectedColumn.width - 16))}><Minus size={14} />{t("sheetUi.toolbar.columnWidth")}</button>
        <button disabled={!canEdit || !selectedColumn} className="sheet-tool" onClick={() => selectedColumn && mutate(d => resizeSheetColumn(d, selectedColumn.id, selectedColumn.width + 16))}><Plus size={14} />{t("sheetUi.toolbar.columnWidth")}</button>
        <button disabled={!canEdit || !selectedRow} className="sheet-tool" onClick={() => selectedRow && mutate(d => resizeSheetRow(d, selectedRow.id, selectedRow.height - 4))}><Minus size={14} />{t("sheetUi.toolbar.rowHeight")}</button>
        <button disabled={!canEdit || !selectedRow} className="sheet-tool" onClick={() => selectedRow && mutate(d => resizeSheetRow(d, selectedRow.id, selectedRow.height + 4))}><Plus size={14} />{t("sheetUi.toolbar.rowHeight")}</button>
        <span className="mx-1 h-5 w-px bg-app-border" />
        <button disabled={!canEdit || !selectedColumn} className="sheet-tool" onClick={() => selectedColumn && mutate(d => sortSheetRows(d, selectedColumn.id, "asc"))}><ArrowUpAZ size={14} />{t("sheetUi.toolbar.sortAsc")}</button>
        <button disabled={!canEdit || !selectedColumn} className="sheet-tool" onClick={() => selectedColumn && mutate(d => sortSheetRows(d, selectedColumn.id, "desc"))}><ArrowDownAZ size={14} />{t("sheetUi.toolbar.sortDesc")}</button>

        <select
          className="sheet-select"
          disabled={!canEdit || !selectedColumn}
          value={selectedColumn?.type || "text"}
          aria-label={t("sheetUi.columnType.label")}
          onChange={(event) => selectedColumn && mutate(d => setSheetColumnType(d, selectedColumn.id, event.target.value as SheetCellType))}
        >
          <option value="text">{t("sheetUi.columnType.text")}</option>
          <option value="number">{t("sheetUi.columnType.number")}</option>
          <option value="date">{t("sheetUi.columnType.date")}</option>
        </select>
        <select
          className="sheet-select"
          disabled={!canEdit || !selectedColumn}
          value={selectedColumn?.align || "left"}
          aria-label={t("sheetUi.align.label")}
          onChange={(event) => selectedColumn && mutate(d => setSheetColumnAlignment(d, selectedColumn.id, event.target.value as SheetTextAlign))}
        >
          <option value="left">{t("sheetUi.align.left")}</option>
          <option value="center">{t("sheetUi.align.center")}</option>
          <option value="right">{t("sheetUi.align.right")}</option>
        </select>

        <label className="sheet-filter">
          <Filter size={13} />
          <input
            value={filterQuery}
            onChange={(event) => setFilterQuery(event.target.value)}
            disabled={!selectedColumn}
            placeholder={selectedColumn ? t("sheetUi.filter.placeholderWithColumn", { column: selectedColumn.title }) : t("sheetUi.filter.placeholderNoColumn")}
            aria-label={t("sheetUi.filter.ariaLabel")}
          />
          {filterQuery && <button type="button" onClick={() => setFilterQuery("")} aria-label={t("sheetUi.filter.clear")}><X size={12} /></button>}
        </label>

        <span className="ml-auto flex items-center gap-1">
          <input
            ref={csvInputRef}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={(event) => void importCsv(event.target.files?.[0])}
          />
          <input
            ref={xlsxInputRef}
            type="file"
            accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            className="hidden"
            onChange={(event) => void importXlsx(event.target.files?.[0])}
          />
          <button disabled={!canEdit} className="sheet-tool" onClick={() => csvInputRef.current?.click()}><Upload size={14} />{t("sheetUi.toolbar.importCsv")}</button>
          <button disabled={!canEdit} className="sheet-tool" onClick={() => xlsxInputRef.current?.click()}><Upload size={14} />{t("sheetUi.toolbar.importXlsx")}</button>
          <button className="sheet-tool" onClick={exportCsv}><Download size={14} />{t("sheetUi.toolbar.exportCsv")}</button>
          <button className="sheet-tool" onClick={() => void exportXlsx()}><Download size={14} />{t("sheetUi.toolbar.exportXlsx")}</button>
        </span>
      </div>

      {filterQuery && (
        <div className="border-b border-app-border bg-app-surface/60 px-3 py-1 text-[11px] text-tx-tertiary">
          {t("sheetUi.filteredSummary", { visible: visibleRows.length, total: data.rows.length })}
        </div>
      )}

      <SheetGrid
        data={data}
        visibleRows={visibleRows}
        canEdit={canEdit}
        selection={selection}
        onSelect={setSelection}
        onChange={mutate}
        filterQuery={filterQuery}
      />
      <style>{`
        .sheet-tool { display:inline-flex;align-items:center;gap:4px;border-radius:6px;padding:5px 8px;font-size:12px;color:var(--text-secondary); }
        .sheet-tool:hover:not(:disabled) { background:var(--app-hover);color:var(--text-primary); }
        .sheet-tool:disabled { opacity:.35;cursor:not-allowed; }
        .sheet-select { min-height:28px;border:1px solid var(--app-border);border-radius:6px;background:var(--app-bg);padding:3px 6px;font-size:12px;color:var(--text-secondary);outline:none; }
        .sheet-select:disabled { opacity:.4; }
        .sheet-filter { display:flex;min-height:28px;min-width:180px;align-items:center;gap:5px;border:1px solid var(--app-border);border-radius:6px;background:var(--app-bg);padding:0 7px;color:var(--text-tertiary); }
        .sheet-filter input { min-width:0;flex:1;background:transparent;font-size:12px;color:var(--text-primary);outline:none; }
        .sheet-filter button { display:flex;align-items:center;justify-content:center;border-radius:4px;padding:2px; }
        .sheet-filter button:hover { background:var(--app-hover);color:var(--text-primary); }
      `}</style>
    </section>
  );
}
