import {
  readMarkdownFromZipWithMeta as readMarkdownFromZipWithMetaBase,
  readMarkdownFiles as readMarkdownFilesBase,
  importNotes as importNotesBase,
} from "./importService.base";
import type {
  ImportFileInfo,
  ImportOptions,
  ImportProgress,
  ImportTargetContentFormat,
  ZipImportMeta,
} from "./importService.base";
import {
  requestRoundTripImportReview,
  submitRoundTripPackage,
  type RoundTripImportStrategy,
} from "./roundTripImportReview";
import { requestRoundTripPermissionReview } from "./roundTripPermissionReview";
import { normalizeImportedHtmlContent } from "./singleFileHtmlImport";
import i18n from "i18next";

export {
  tiptapExtensions,
  MAX_PDF_SIZE,
  PDF_NO_TEXT_LAYER_FLAG,
  PDF_TOO_LARGE_FLAG,
  deriveNotebookNameFromFile,
  markdownToSimpleHtml,
  convertToTiptapJson,
  extractPlainText,
  importMarkdownAsNote,
} from "./importService.base";
export type {
  ImportFileInfo,
  ImportOptions,
  ImportProgress,
  ImportTargetContentFormat,
  ZipImportMeta,
  ImportMarkdownAsNoteResult,
} from "./importService.base";

type RoundTripImportFile = ImportFileInfo & {
  __baseforgeRoundTripPackage?: File;
  __baseforgePackageVersion?: number;
  __baseforgePackageKind?: string;
};

export interface PackageManifestPreview {
  format?: string;
  formatVersion?: number;
  packageKind?: string;
  app?: string;
  exportedAt?: string;
  counts?: {
    notebooks?: number;
    notes?: number;
    attachments?: number;
  };
}

const HTML_IMPORT_SOURCES = new Set(["html", "xiaomi", "oppo", "vivo", "oneplus"]);

export function parseRoundTripPackageManifest(source: string): PackageManifestPreview | null {
  let manifest: PackageManifestPreview;
  try {
    manifest = JSON.parse(source) as PackageManifestPreview;
  } catch {
    return null;
  }
  // 兼容 Nowen 时代导出的历史数据包；新导出始终使用 baseforge-package。
  if (manifest?.format !== "baseforge-package" && manifest?.format !== "nowen-package") return null;
  if (![1, 2].includes(Number(manifest.formatVersion))) {
    throw new Error(`Unsupported BaseForge package version: ${String(manifest.formatVersion ?? "unknown")}`);
  }
  return manifest;
}

async function readRoundTripManifest(file: File): Promise<PackageManifestPreview | null> {
  let source: string;
  try {
    const JSZip = (await import("jszip")).default;
    const zip = await JSZip.loadAsync(file);
    const entry = zip.file("manifest.json");
    if (!entry) return null;
    source = await entry.async("string");
  } catch {
    return null;
  }
  return parseRoundTripPackageManifest(source);
}

export function createRoundTripPackageImportFile(
  file: File,
  manifest: PackageManifestPreview,
): ImportFileInfo {
  const title = file.name.replace(/(?:\.baseforge)?\.zip$/i, "") || i18n.t("dataManager.importMethodBaseForge");
  return {
    name: file.name,
    title,
    content: "",
    size: file.size,
    selected: true,
    source: "baseforge-package",
    __baseforgeRoundTripPackage: file,
    __baseforgePackageVersion: Number(manifest.formatVersion),
    __baseforgePackageKind: manifest.packageKind || "baseforge",
  } as RoundTripImportFile;
}

/**
 * Browser-saved HTML (especially SingleFile) needs a DOM-aware preprocessing pass before the
 * generic importer sees it. The base reader still owns file validation/title/source detection;
 * this wrapper only narrows the document to its article root and de-duplicates embedded images.
 */
/**
 * EDITOR-UNIFICATION (.bfnote): 读取单个 BaseForge 专有无损笔记文件。
 * 直接采用 content.json 的 Tiptap JSON 原文（不经 Markdown parse），
 * 以 source="bfnote" 标记，交由 convertToTiptapJson 原样返回。
 */
export async function readBfnoteFile(file: File): Promise<ImportFileInfo> {
  const { parseBfnote } = await import("@/lib/bfnoteFormat");
  const bundle = await parseBfnote(file);
  return {
    name: file.name,
    title: bundle.meta.title || file.name.replace(/\.bfnote$/i, "") || "未命名笔记",
    content: bundle.content,
    size: file.size,
    selected: true,
    source: "bfnote",
    contentFormat: "tiptap-json",
    createdAt: bundle.meta.createdAt,
    updatedAt: bundle.meta.updatedAt,
  };
}

export async function readMarkdownFiles(files: FileList | File[]): Promise<ImportFileInfo[]> {
  const fileInfos = await readMarkdownFilesBase(files);
  return fileInfos.map((fileInfo) => {
    if (!HTML_IMPORT_SOURCES.has(String(fileInfo.source || ""))) return fileInfo;
    return {
      ...fileInfo,
      content: normalizeImportedHtmlContent(fileInfo.content),
    };
  });
}

/**
 * BaseForge 自己导出的 Markdown ZIP 和旧版数据包都携带 round-trip manifest。
 * 这类包不能再走“逐个 Markdown 文件推断目录”的旧链路，否则空目录、普通附件、
 * 排序和稳定 ID 映射都会丢失。这里只返回一个包级占位项，正式导入交给服务端事务。
 */
export async function readMarkdownFromZipWithMeta(
  file: File,
): Promise<{ files: ImportFileInfo[]; meta: ZipImportMeta | null }> {
  const manifest = await readRoundTripManifest(file);
  if (!manifest) return readMarkdownFromZipWithMetaBase(file);

  const packageEntry = createRoundTripPackageImportFile(file, manifest);
  const meta = {
    version: String(manifest.formatVersion || ""),
    app: "baseforge",
    exportedAt: manifest.exportedAt,
    totalNotes: manifest.counts?.notes,
    notebooks: [],
  } as ZipImportMeta;
  return { files: [packageEntry], meta };
}

export async function readMarkdownFromZip(file: File): Promise<ImportFileInfo[]> {
  return (await readMarkdownFromZipWithMeta(file)).files;
}

function targetLabel(workspaceId?: string): string {
  if (!workspaceId || workspaceId === "personal") return i18n.t("roundTripUi.personalSpace");
  return i18n.t("roundTripUi.selectedWorkspace");
}

/**
 * Round-trip package import is atomic. Copy remains the safe default; merge reuses exact sibling
 * folders; sync only updates stable source mappings that have no local edits.
 */
export async function importNotes(
  fileInfos: ImportFileInfo[],
  notebookId?: string,
  onProgress?: (progress: ImportProgress) => void,
  options?: ImportOptions,
): Promise<{ success: boolean; count: number }> {
  const selected = fileInfos.filter((item) => item.selected) as RoundTripImportFile[];
  const packageItems = selected.filter((item) => item.__baseforgeRoundTripPackage instanceof File);
  if (!packageItems.length) return importNotesBase(fileInfos, notebookId, onProgress, options);
  if (packageItems.length !== 1 || selected.length !== 1) {
    onProgress?.({ phase: "error", current: 0, total: selected.length, message: i18n.t("roundTripUi.packageMustImportAlone") });
    return { success: false, count: 0 };
  }

  const file = packageItems[0].__baseforgeRoundTripPackage!;
  const submitOptionsFor = (strategy: RoundTripImportStrategy) => ({
    workspaceId: options?.workspaceId,
    targetNotebookId: strategy === "sync" ? undefined : notebookId || undefined,
    fallbackNotebookName: strategy === "sync" ? undefined : i18n.t("note.baseforgeFallbackNotebookName"),
  });
  try {
    onProgress?.({ phase: "reading", current: 0, total: 1, message: i18n.t("roundTripUi.verifyingPackage") });
    const copyPreview = await submitRoundTripPackage(file, {
      ...submitOptionsFor("copy"),
      dryRun: true,
      strategy: "copy",
    });
    const decision = await requestRoundTripImportReview(copyPreview, {
      fileName: file.name,
      targetLabel: options?.targetLabel || targetLabel(options?.workspaceId),
      source: "shared-import",
      initialStrategy: "copy",
      loadPreview: (strategy) => submitRoundTripPackage(file, {
        ...submitOptionsFor(strategy),
        dryRun: true,
        strategy,
      }),
    });
    if (!decision.accepted) {
      onProgress?.({ phase: "error", current: 0, total: 1, message: i18n.t("roundTripUi.importCancelled") });
      return { success: false, count: 0 };
    }

    const selectedPreview = decision.strategy === "copy"
      ? copyPreview
      : await submitRoundTripPackage(file, {
          ...submitOptionsFor(decision.strategy),
          dryRun: true,
          strategy: decision.strategy,
        });
    const permissionDecision = await requestRoundTripPermissionReview(selectedPreview.package?.permissions);
    const conflicts = Array.isArray(selectedPreview?.conflicts) ? selectedPreview.conflicts.length : 0;
    onProgress?.({
      phase: "uploading",
      current: 0,
      total: 1,
      message: decision.strategy === "sync"
        ? conflicts
          ? i18n.t("roundTripUi.importingSyncConflicts", { count: conflicts })
          : i18n.t("roundTripUi.importingSync")
        : decision.strategy === "merge"
          ? conflicts
            ? i18n.t("roundTripUi.importingMergeConflicts", { count: conflicts })
            : i18n.t("roundTripUi.importingMerge")
          : conflicts > 0
            ? i18n.t("roundTripUi.importingCopies", { count: conflicts })
            : i18n.t("roundTripUi.importingRestore"),
    });
    const result = await submitRoundTripPackage(file, {
      ...submitOptionsFor(decision.strategy),
      dryRun: false,
      strategy: decision.strategy,
      applyPermissions: permissionDecision.applyPermissions,
      permissionMappings: permissionDecision.permissionMappings,
    });

    const createdNotes = Number(result?.counts?.notes || 0);
    const updatedNotes = Number(result?.counts?.updatedNotes || 0);
    const affectedCount = createdNotes + updatedNotes;
    const warningCount = Array.isArray(result?.warnings) ? result.warnings.length : 0;
    const mergedCount = Number(result?.counts?.mergedNotebooks || 0);
    const renamedCount = Number(result?.counts?.renamedNotes || 0);
    const unchangedCount = Number(result?.counts?.unchangedNotes || 0);
    const localConflictCount = Number(result?.counts?.localConflicts || 0);

    onProgress?.({
      phase: "done",
      current: affectedCount,
      total: affectedCount,
      message: decision.strategy === "sync"
        ? localConflictCount
          ? i18n.t("roundTripUi.syncDoneWithLocal", {
              created: createdNotes,
              updated: updatedNotes,
              unchanged: unchangedCount,
              local: localConflictCount,
            })
          : i18n.t("roundTripUi.syncDone", {
              created: createdNotes,
              updated: updatedNotes,
              unchanged: unchangedCount,
            })
        : decision.strategy === "merge"
          ? renamedCount
            ? i18n.t("roundTripUi.mergeDoneRenamed", {
                notes: createdNotes,
                folders: mergedCount,
                renamed: renamedCount,
              })
            : i18n.t("roundTripUi.mergeDone", { notes: createdNotes, folders: mergedCount })
          : warningCount > 0
            ? i18n.t("roundTripUi.copyDoneWarnings", { notes: createdNotes, warnings: warningCount })
            : i18n.t("roundTripUi.copyDone", { notes: createdNotes }),
    });
    return { success: true, count: decision.strategy === "sync" ? affectedCount : createdNotes };
  } catch (error) {
    onProgress?.({
      phase: "error",
      current: 0,
      total: 1,
      message: i18n.t("dataManager.importFailed", { error: error instanceof Error ? error.message : String(error) }),
    });
    return { success: false, count: 0 };
  }
}
