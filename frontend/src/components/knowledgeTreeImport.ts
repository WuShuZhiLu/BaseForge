import i18n from "i18next";
import { choose, prompt as appPrompt } from "@/components/ui/confirm";
import type { KnowledgeTreeImportRequest } from "@/components/KnowledgeTreePanel";
import { api, getCurrentWorkspace } from "@/lib/api";
import { getSheet, saveSheet } from "@/lib/sheetApi";
import { parseWorkbookXlsx } from "@/lib/sheetXlsx";
import { knowledgeTreeApi, type KnowledgeTreeNode } from "@/lib/knowledgeTreeApi";
import {
  formatMarkdownImportFailures,
  importMarkdownFilesIntoKnowledgeTree,
  importMarkdownZipFilesIntoKnowledgeTree,
  markdownBatchImportedCount,
  pickMarkdownFiles,
  pickMarkdownZipFiles,
} from "@/lib/knowledgeTreeMarkdownDrop";
import { toast } from "@/lib/toast";

type LoadedNote = Awaited<ReturnType<typeof api.getNote>>;

export interface KnowledgeTreeImportOptions {
  parent: KnowledgeTreeNode | null;
  nodes: KnowledgeTreeNode[];
  fallbackNotebookId: string | null;
}

/** Resolve the physical notebook that owns a tree node (used by flows needing a notebookId, e.g. Yuque). */
export async function resolvePhysicalNotebookId({
  parent,
  nodes,
  fallbackNotebookId,
}: KnowledgeTreeImportOptions): Promise<string> {
  if (parent) {
    let cursor: KnowledgeTreeNode | undefined = parent;
    const byId = new Map(nodes.map((candidate) => [candidate.id, candidate]));
    const visited = new Set<string>();
    while (cursor && !visited.has(cursor.id)) {
      visited.add(cursor.id);
      if (cursor.resourceType === "notebook") return cursor.resourceId;
      cursor = cursor.parentId ? byId.get(cursor.parentId) : undefined;
    }
    if (parent.resourceType === "note") {
      return (await api.getNote(parent.resourceId)).notebookId;
    }
  }
  if (fallbackNotebookId) return fallbackNotebookId;
  const notebooks = await api.getNotebooks();
  if (notebooks[0]?.id) return notebooks[0].id;
  throw new Error("Create a folder before importing content");
}

async function moveImportedNote(
  noteId: string,
  notebookId: string,
  parent: KnowledgeTreeNode | null,
): Promise<void> {
  const targetParentId = parent?.id ?? null;
  if (targetParentId !== `notebook:${notebookId}`) {
    await knowledgeTreeApi.move(`note:${noteId}`, { parentId: targetParentId });
  }
}

export async function importWordIntoKnowledgeTree(
  options: KnowledgeTreeImportOptions,
): Promise<LoadedNote | null> {
  const notebookId = await resolvePhysicalNotebookId(options);
  const { pickDocxFile, importDocxAsNote } = await import("@/lib/wordNoteService");
  const file = await pickDocxFile();
  if (!file) return null;
  const toastId = toast.info(i18n.t("kbImportUi.importingWord"), 0);
  try {
    const result = await importDocxAsNote({ notebookId, file });
    await moveImportedNote(result.note.id, notebookId, options.parent);
    toast.dismiss(toastId);
    // 导入报告：复杂版式按最接近格式转换，逐项提示（过长截断，完整清单在 warnings 里）。
    const downgrades = result.downgrades || [];
    if (downgrades.length > 0) {
      const summary = downgrades
        .map((item) => `${item.detail}×${item.count}`)
        .join("、")
        .slice(0, 80);
      toast.info(i18n.t("kbImportUi.importedWithDowngrades", { summary }) + (summary.length >= 80 ? "…" : ""));
    } else {
      toast.success(i18n.t("kbImportUi.importSuccess"));
    }
    return result.note as LoadedNote;
  } catch (error) {
    toast.dismiss(toastId);
    throw error;
  }
}

/**
 * 导入 Word 原件（预览，不编辑）：走 contentFormat="docx" 专用链路，
 * 正文只存 { attachmentId }，打开笔记即用 DocxAttachmentPreview 渲染原件。
 */
/**
 * 导入 Excel 表格（.xlsx）：第一个工作表解析为轻量表格笔记。
 *
 * 必须走知识树 create({ nodeType: "sheet" }) 官方链路建节点——
 * notes 表的 INSERT/UPDATE 触发器同步树节点 nodeType 时不认 sheet
 * （只认 word/markdown），用 createNote+move 建出的树节点类型是 "note"，
 * 前端会当普通笔记打开而不是轻量表格。
 * 解析复用 SheetEditor 的 parseWorkbookXlsx，数据写入走 saveSheet（乐观锁）。
 */
export async function importExcelIntoKnowledgeTree(
  options: KnowledgeTreeImportOptions,
): Promise<LoadedNote | null> {
  const file = await pickExcelFile();
  if (!file) return null;
  const toastId = toast.info(i18n.t("kbImportUi.importingExcel"), 0);
  try {
    const workbook = await parseWorkbookXlsx(file);
    const sheet = workbook.sheets[0];
    if (!sheet) throw new Error("This XLSX file has no importable worksheet");
    const title = file.name.replace(/\.xlsx$/i, "").trim() || sheet.name || i18n.t("kbImportUi.excelTitleFallback");
    // 目标树节点：优先用 parent 本身；否则找 notebookId 对应的 notebook 节点
    const parent = options.parent
      ?? options.nodes.find((node) => node.resourceType === "notebook" && node.resourceId === options.fallbackNotebookId)
      ?? null;
    const created = await knowledgeTreeApi.create({
      parentId: parent?.id ?? null,
      nodeType: "sheet",
      title,
    });
    const sheetNoteId = created.resourceId;
    const document = await getSheet(sheetNoteId);
    await saveSheet(sheetNoteId, sheet.data, document.updatedAt);
    toast.dismiss(toastId);
    toast.success(i18n.t("kbImportUi.importSuccess"));
    // 调用方对 excel 分支只刷新树、不走笔记打开（sheet 用深链打开）
    return { id: sheetNoteId } as unknown as LoadedNote;
  } catch (error) {
    toast.dismiss(toastId);
    throw error;
  }
}

function pickExcelFile(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    input.style.display = "none";
    document.body.appendChild(input);
    let settled = false;
    const cleanup = () => {
      if (input.parentNode) input.parentNode.removeChild(input);
    };
    input.onchange = () => {
      settled = true;
      const file = input.files?.[0] || null;
      cleanup();
      resolve(file);
    };
    input.oncancel = () => {
      if (settled) return;
      cleanup();
      resolve(null);
    };
    input.click();
  });
}

export async function importWordOriginalIntoKnowledgeTree(
  options: KnowledgeTreeImportOptions,
): Promise<LoadedNote | null> {
  const notebookId = await resolvePhysicalNotebookId(options);
  const { pickDocxFile } = await import("@/lib/wordNoteService");
  const file = await pickDocxFile();
  if (!file) return null;
  const toastId = toast.info(i18n.t("kbImportUi.importingWordOriginal"), 0);
  try {
    const title = file.name.replace(/\.docx$/i, "").trim() || i18n.t("kbImportUi.wordTitleFallback");
    const note = await api.createNote({ title, notebookId, contentFormat: "docx" });
    const attachment = await api.attachments.upload(note.id, file);
    const updated = await api.updateNote(note.id, {
      content: JSON.stringify({ attachmentId: attachment.id }),
      contentText: "",
      version: note.version,
    });
    await moveImportedNote(note.id, notebookId, options.parent);
    toast.dismiss(toastId);
    toast.success(i18n.t("kbImportUi.importSuccess"));
    return (updated || note) as LoadedNote;
  } catch (error) {
    toast.dismiss(toastId);
    throw error;
  }
}

export async function importPdfIntoKnowledgeTree(
  options: KnowledgeTreeImportOptions,
): Promise<LoadedNote | null> {
  const notebookId = await resolvePhysicalNotebookId(options);
  const file = await pickPdfFile();
  if (!file) return null;
  const toastId = toast.info(i18n.t("kbImportUi.importingPdf"), 0);
  let noteId: string | null = null;
  try {
    const title = file.name.replace(/\.pdf$/i, "").trim() || i18n.t("kbImportUi.pdfTitleFallback");
    const workspaceId = getCurrentWorkspace();
    // 1) 建正文骨架（contentFormat="pdf"，内容 = 原件引用 + 批注层）
    const note = await api.createNote({
      title,
      notebookId,
      contentFormat: "pdf",
      ...(workspaceId && workspaceId !== "personal" ? { workspaceId } : {}),
    });
    noteId = note.id;
    // 2) 原件存附件
    const attachment = await api.attachments.upload(note.id, file);
    // 3) 回填原件引用。
    //    content / contentText 属于「必须带版本」的写入字段（noteSyncSafety 的
    //    isVersionedNoteMutation），漏传 version 会被拦成 VERSION_REQUIRED_CLIENT
    //    「缺少服务端版本，已阻止不安全保存」，导入随之失败并把半成品笔记丢进回收站。
    const withAttachment = await api.updateNote(note.id, {
      content: JSON.stringify({ attachmentId: attachment.id, annotations: [] }),
      contentText: "",
      version: note.version,
    });
    await moveImportedNote(note.id, notebookId, options.parent);
    toast.dismiss(toastId);
    toast.success(i18n.t("kbImportUi.importSuccess"));
    // 返回回填后的笔记：调用方拿它直接渲染 PDF 预览，不必等下次重新加载才有 attachmentId
    return (withAttachment || note) as LoadedNote;
  } catch (error) {
    toast.dismiss(toastId);
    // 失败回滚：把半成品笔记移入回收站（best-effort）
    if (noteId) {
      try { await api.updateNote(noteId, { isTrashed: 1 }); } catch { /* 尽力而为 */ }
    }
    throw error;
  }
}

function pickPdfFile(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".pdf,application/pdf";
    input.onchange = () => resolve(input.files?.[0] || null);
    input.oncancel = () => resolve(null);
    input.click();
  });
}

export async function importMarkdownIntoKnowledgeTree(
  options: KnowledgeTreeImportOptions,
): Promise<LoadedNote | null> {
  const files = await pickMarkdownFiles();
  if (files.length === 0) return null;

  // .txt 可选"保持纯文本"（默认仍转 Markdown；取消/关闭也按 Markdown 处理）
  const txtFiles = files.filter((file) => /\.txt$/i.test(file.name));
  const mdFiles = files.filter((file) => !/\.txt$/i.test(file.name));
  let keepTxtPlain = false;
  if (txtFiles.length > 0) {
    const choice = await choose({
      title: i18n.t("kbImportUi.txtDetectedTitle"),
      description: i18n.t("kbImportUi.txtDetectedDesc", { count: txtFiles.length }),
      choices: [
        { value: "markdown", label: i18n.t("kbImportUi.txtChoiceMarkdown") },
        { value: "plain", label: i18n.t("kbImportUi.txtChoicePlain") },
      ],
    });
    keepTxtPlain = choice === "plain";
  }

  const importedNotes: LoadedNote[] = [];
  if (mdFiles.length > 0 || (!keepTxtPlain && txtFiles.length > 0)) {
    const toastId = toast.info(i18n.t("kbImportUi.importingMarkdown", { count: mdFiles.length + (keepTxtPlain ? 0 : txtFiles.length) }), 0);
    let result: Awaited<ReturnType<typeof importMarkdownFilesIntoKnowledgeTree>>;
    try {
      result = await importMarkdownFilesIntoKnowledgeTree(
        keepTxtPlain ? mdFiles : files,
        options.parent?.id ?? null,
      );
    } finally {
      toast.dismiss(toastId);
    }
    if (result.imported.length === 0 && (mdFiles.length > 0 || !keepTxtPlain)) {
      throw new Error(
        result.failures.length > 0
          ? formatMarkdownImportFailures(result.failures)
          : "Failed to import Markdown files",
      );
    }
    if (result.failures.length > 0) {
      toast.warning(
        i18n.t("kbImportUi.markdownPartialFail", {
          success: result.imported.length,
          failed: result.failures.length,
          failures: formatMarkdownImportFailures(result.failures),
        }),
        8000,
      );
    }
    importedNotes.push(...(result.imported as LoadedNote[]));
  }

  if (keepTxtPlain && txtFiles.length > 0) {
    const plainNotes = await importPlainTextFiles(txtFiles, options);
    importedNotes.push(...plainNotes);
    toast.success(i18n.t("kbImportUi.plainTextImported", { count: plainNotes.length }));
  }

  if (importedNotes.length === 0) {
    throw new Error("No files to import");
  }
  return importedNotes[0];
}

/** .txt 保持纯文本：逐个建 plain 笔记（正文原样，服务端派生 contentText）。 */
async function importPlainTextFiles(
  files: File[],
  options: KnowledgeTreeImportOptions,
): Promise<LoadedNote[]> {
  const notebookId = await resolvePhysicalNotebookId(options);
  const notes: LoadedNote[] = [];
  for (const file of files) {
    const text = await file.text();
    const title = file.name.replace(/\.txt$/i, "").trim() || i18n.t("kbImportUi.plainTitleFallback");
    const note = await api.createNote({
      notebookId,
      title,
      content: text,
      contentFormat: "plain",
    });
    await moveImportedNote(note.id, notebookId, options.parent);
    notes.push(note as LoadedNote);
  }
  return notes;
}

export async function importMarkdownZipIntoKnowledgeTree(
  options: KnowledgeTreeImportOptions,
): Promise<LoadedNote | null> {
  const files = await pickMarkdownZipFiles();
  if (files.length === 0) return null;

  const toastId = toast.info(i18n.t("kbImportUi.importingMarkdownZip", { count: files.length }), 0);
  let result: Awaited<ReturnType<typeof importMarkdownZipFilesIntoKnowledgeTree>>;
  try {
    result = await importMarkdownZipFilesIntoKnowledgeTree(files, {
      parentId: options.parent?.id ?? null,
      targetNotebookId: options.parent?.resourceType === "notebook"
        ? options.parent.resourceId
        : undefined,
      workspaceId: options.parent
        ? options.parent.workspaceId || "personal"
        : getCurrentWorkspace(),
      targetLabel: options.parent?.title || i18n.t("kbImportUi.currentRootLabel"),
    });
  } finally {
    toast.dismiss(toastId);
  }

  if (result.cancelled) return null;
  const importedCount = markdownBatchImportedCount(result);
  if (importedCount === 0) {
    throw new Error(
      result.failures.length > 0
        ? formatMarkdownImportFailures(result.failures)
        : "Failed to import the Markdown attachment ZIP",
    );
  }
  if (result.failures.length > 0) {
    toast.warning(
      i18n.t("kbImportUi.markdownZipPartialFail", {
        imported: importedCount,
        failed: result.failures.length,
        failures: formatMarkdownImportFailures(result.failures),
      }),
      8000,
    );
  } else {
    toast.success(i18n.t("kbImportUi.markdownZipImported", { count: importedCount }));
  }
  return result.imported[0];
}

export async function importWeChatArticleIntoKnowledgeTree(
  options: KnowledgeTreeImportOptions,
): Promise<LoadedNote | null> {
  const raw = await appPrompt({
    title: i18n.t("kbImportUi.wechatImportTitle"),
    description: i18n.t("kbImportUi.wechatImportDesc"),
    placeholder: "https://mp.weixin.qq.com/s/...",
    confirmText: i18n.t("kbImportUi.wechatImportAction"),
    validate: (value) => {
      const url = value.trim();
      if (!url) return i18n.t("kbImportUi.wechatUrlRequired");
      return /^https:\/\/mp\.weixin\.qq\.com\/s[\/?]/.test(url) ? null : i18n.t("kbImportUi.wechatUrlUnsupported");
    },
  });
  if (raw == null) return null;
  const notebookId = await resolvePhysicalNotebookId(options);
  const toastId = toast.info(i18n.t("kbImportUi.importingArticle"), 0);
  try {
    const result = await api.urlImport(raw.trim(), notebookId);
    await moveImportedNote(result.noteId, notebookId, options.parent);
    const note = await api.getNote(result.noteId);
    toast.dismiss(toastId);
    toast.success(i18n.t("kbImportUi.articleImported", { title: result.title }));
    return note;
  } catch (error) {
    toast.dismiss(toastId);
    throw error;
  }
}

/**
 * Single dispatch for every import format except Yuque (Yuque needs a modal flow and a
 * physical notebookId obtained via resolvePhysicalNotebookId).
 *
 * Keep all import entry points (sidebar, desktop tree, mobile tree) routed through here so
 * a new format only has to be wired once. The excel branch still returns { id } only, because
 * callers open the generated sheet through its deep link instead of a note.
 */
export async function importContentIntoKnowledgeTree(
  kind: Exclude<KnowledgeTreeImportRequest["kind"], "yuque">,
  options: KnowledgeTreeImportOptions,
): Promise<LoadedNote | null> {
  return kind === "markdown"
    ? await importMarkdownIntoKnowledgeTree(options)
    : kind === "markdown-zip"
      ? await importMarkdownZipIntoKnowledgeTree(options)
      : kind === "word"
        ? await importWordIntoKnowledgeTree(options)
        : kind === "word-original"
          ? await importWordOriginalIntoKnowledgeTree(options)
          : kind === "excel"
            ? await importExcelIntoKnowledgeTree(options)
            : kind === "pdf"
              ? await importPdfIntoKnowledgeTree(options)
              : await importWeChatArticleIntoKnowledgeTree(options);
}

