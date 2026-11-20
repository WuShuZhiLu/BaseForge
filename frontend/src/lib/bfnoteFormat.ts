/**
 * BaseForge 专有无损笔记格式 .bfnote（EDITOR-UNIFICATION 第 5 节）
 * ---------------------------------------------------------------------------
 * 本质：Tiptap JSON 原文 + 媒体资源，打成一个 ZIP。不经 Markdown 往返，
 * 因此颜色/字号/分栏/blockId/视频等降级语义 100% 保留。
 *
 * 文件结构（对齐文档 5.1）：
 *   manifest.json  格式版本、导出时间、标题、BaseForge 版本、校验信息
 *   content.json   Tiptap JSON 原文（唯一真相，不经过 MD）
 *   meta.json      标题、标签、创建/修改时间、contentFormat
 *   assets/        媒体文件（本实现把远程/附件媒体内联为 data URI 存于
 *                  content.json，assets/ 保留为空目录占位；导入端对 data URI
 *                  原样放行，同样满足无损与自包含，见文档 5.2）
 *
 * 媒体策略：对 content 里 `/api/attachments/<id>` 的图片/视频，下载并转为
 * data URI（复用 exportServiceCore 的 resolveAttachmentUrl / attachmentFetchOptions
 * 同源逻辑），保证脱离旧数据库仍能还原。data: / http(s): 的外链原样保留。
 */
import JSZip from "jszip";
import { saveAs } from "file-saver";
import type { Note } from "@/types";
import { resolveAttachmentUrl } from "@/lib/api";

/** 与 exportServiceCore.attachmentFetchOptions 同源：下载附件需带 Bearer/凭证。 */
function attachmentFetchOptions(): RequestInit {
  const token = typeof localStorage !== "undefined" ? localStorage.getItem("baseforge-token") : null;
  return {
    credentials: "include",
    ...(token ? { headers: { Authorization: `Bearer ${token}` } } : {}),
  };
}

export const BFNOTE_FORMAT_VERSION = 1;
const APP_VERSION = "0.2.1"; // 与 frontend/package.json 对齐；避免为版本引入构建期依赖

/** manifest.json 的内容 */
export interface BfnoteManifest {
  format: "baseforge-note";
  version: number;
  exportedAt: string;
  title: string;
  appVersion: string;
  /** content.json 的字节长度，用于完整性粗校验 */
  contentBytes: number;
}

/** meta.json 的内容 */
export interface BfnoteMeta {
  title: string;
  tags: string[];
  createdAt: string;
  updatedAt: string;
  /** 原始 contentFormat（导出时通常是 tiptap-json） */
  contentFormat: string;
}

export interface BfnoteBundle {
  manifest: BfnoteManifest;
  meta: BfnoteMeta;
  /** Tiptap JSON 原文（已把附件媒体内联为 data URI） */
  content: string;
  /** 内联媒体数量 */
  mediaInlined: number;
  /** 内联失败的媒体数（静默降级为原 URL，不阻断导出） */
  mediaFailed: number;
}

const ATTACHMENT_RE = /\/api\/attachments\/([^/"'\\?\s)]+)/g;

function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(
      null,
      bytes.subarray(i, i + chunk) as unknown as number[],
    );
  }
  return btoa(binary);
}

/**
 * 把 content 里的 /api/attachments/<id> 媒体内联为 data URI。
 * 用 JSON.stringify 后的字符串替换，再 JSON.parse 回对象，保持结构不变。
 */
export async function inlineAttachmentMedia(contentJson: string): Promise<{
  content: string;
  inlined: number;
  failed: number;
}> {
  const matches = Array.from(contentJson.matchAll(ATTACHMENT_RE));
  if (matches.length === 0) return { content: contentJson, inlined: 0, failed: 0 };

  const cache = new Map<string, string>();
  let inlined = 0;
  let failed = 0;
  let out = contentJson;

  for (const m of matches) {
    const id = m[1];
    if (cache.has(id)) continue;
    try {
      const absUrl = resolveAttachmentUrl(`/api/attachments/${id}`);
      const res = await fetch(absUrl, attachmentFetchOptions());
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const mime = (res.headers.get("content-type") || "application/octet-stream")
        .split(";")[0]
        .trim() || "application/octet-stream";
      const buf = await res.arrayBuffer();
      if (buf.byteLength === 0) throw new Error("empty body");
      const dataUri = `data:${mime};base64,${arrayBufferToBase64(buf)}`;
      cache.set(id, dataUri);
    } catch {
      failed++;
      // 失败保留原 URL，绝不静默删除媒体引用（文档第 4 节红线）
      cache.set(id, `/api/attachments/${id}`);
    }
  }

  for (const [id, dataUri] of cache) {
    if (dataUri === `/api/attachments/${id}`) continue;
    // JSON 字符串里 /api/attachments/<id> 可能出现多次，全部替换
    out = out.split(`/api/attachments/${id}`).join(dataUri);
    inlined++;
  }
  return { content: out, inlined, failed };
}

/** 从 Note 构建 .bfnote 包内容（不落盘，便于测试） */
export async function buildBfnoteBundle(note: Note): Promise<BfnoteBundle> {
  // 统一以 Tiptap JSON 原文为准；若笔记仍是存量 markdown 文本，
  // 这里不强行转换（导出端用调用方保证 JSON，见 exportBfnote 的前置）。
  const rawContent = note.content || "{}";
  const media = await inlineAttachmentMedia(rawContent);
  const content = media.content;

  const manifest: BfnoteManifest = {
    format: "baseforge-note",
    version: BFNOTE_FORMAT_VERSION,
    exportedAt: new Date().toISOString(),
    title: note.title || "无标题笔记",
    appVersion: APP_VERSION,
    contentBytes: new TextEncoder().encode(content).byteLength,
  };
  const meta: BfnoteMeta = {
    title: note.title || "无标题笔记",
    tags: (note.tags || []).map((tag) => (typeof tag === "string" ? tag : (tag as any).name)).filter(Boolean),
    createdAt: note.createdAt,
    updatedAt: note.updatedAt,
    contentFormat: note.contentFormat || "tiptap-json",
  };
  return { manifest, meta, content, mediaInlined: media.inlined, mediaFailed: media.failed };
}

/** 把 bundle 序列化为 .bfnote（ZIP）Blob */
export async function serializeBfnote(bundle: BfnoteBundle): Promise<Blob> {
  const zip = new JSZip();
  zip.file("manifest.json", JSON.stringify(bundle.manifest, null, 2));
  zip.file("content.json", bundle.content);
  zip.file("meta.json", JSON.stringify(bundle.meta, null, 2));
  zip.folder("assets"); // 空目录占位；媒体已内联为 data URI
  return await zip.generateAsync({ type: "blob", compression: "DEFLATE" });
}

/** 下载单篇笔记为 .bfnote */
export async function exportBfnote(note: Note, filenameBase?: string): Promise<boolean> {
  try {
    const bundle = await buildBfnoteBundle(note);
    const blob = await serializeBfnote(bundle);
    const safe = (filenameBase || note.title || "note")
      .replace(/[\\/:*?"<>|]/g, "_")
      .slice(0, 120) || "note";
    saveAs(blob, `${safe}.bfnote`);
    return true;
  } catch (error) {
    console.error("[bfnote] export failed:", error);
    return false;
  }
}

/** 解析一个 .bfnote 文件，返回 bundle（导入端入口，不经 Markdown parse） */
export async function parseBfnote(blob: Blob): Promise<BfnoteBundle> {
  const zip = await JSZip.loadAsync(blob);
  const manifestFile = zip.file("manifest.json");
  const contentFile = zip.file("content.json");
  const metaFile = zip.file("meta.json");
  if (!manifestFile || !contentFile) {
    throw new Error("Invalid .bfnote: missing manifest.json or content.json");
  }

  const manifest = JSON.parse(await manifestFile.async("string")) as BfnoteManifest;
  if (manifest.format !== "baseforge-note") {
    throw new Error(`Unsupported bfnote format: ${manifest.format}`);
  }
  if (manifest.version > BFNOTE_FORMAT_VERSION) {
    throw new Error(`bfnote version ${manifest.version} is newer than supported ${BFNOTE_FORMAT_VERSION}`);
  }

  const content = await contentFile.async("string");
  // 完整性粗校验：content.json 字节数与 manifest 记录一致
  const actualBytes = new TextEncoder().encode(content).byteLength;
  if (manifest.contentBytes != null && actualBytes !== manifest.contentBytes) {
    throw new Error(`bfnote content size mismatch: expected ${manifest.contentBytes}, got ${actualBytes}`);
  }

  const meta = metaFile
    ? (JSON.parse(await metaFile.async("string")) as BfnoteMeta)
    : {
        title: manifest.title,
        tags: [],
        createdAt: manifest.exportedAt,
        updatedAt: manifest.exportedAt,
        contentFormat: "tiptap-json",
      };

  // content 必须是合法 Tiptap JSON（JSON → MD 往返被禁止，这里直接采用原文）
  JSON.parse(content);
  return { manifest, meta, content, mediaInlined: 0, mediaFailed: 0 };
}
