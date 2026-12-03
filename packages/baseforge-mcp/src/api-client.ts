/**
 * BaseForge API 客户端
 * 封装对 BaseForge 后端 REST API 的调用
 */

import { readFile } from "node:fs/promises";
import path from "node:path";

export interface BaseForgeApiConfig {
  baseUrl: string;   // 例如 http://localhost:3001
  apiToken: string;  // Personal API Token（nkn_xxx）
}
export interface AttachmentUploadResult {
  id: string;
  url: string;
  mimeType: string;
  size: number;
  filename: string;
  category: "image" | "file";
  createdAt?: string;
  deduplicated?: boolean;
}

export interface AttachmentListResult {
  items: any[];
  total: number;
  page: number;
  pageSize: number;
}

export class BaseForgeApiClient {
  private baseUrl: string;
  private apiToken: string;

  constructor(config: BaseForgeApiConfig) {
    this.baseUrl = config.baseUrl.replace(/\/+$/, "");
    this.apiToken = config.apiToken;
  }

  /** 发送带认证的 API 请求 */
  private async request<T = any>(
    path: string,
    options: {
      method?: string;
      body?: any;
      query?: Record<string, string | number | boolean | undefined | null>;
    } = {}
  ): Promise<T> {
    const url = this.buildUrl(path, options.query);

    const headers: Record<string, string> = {
      "Authorization": `Bearer ${this.apiToken}`,
    };
    if (options.body) {
      headers["Content-Type"] = "application/json";
    }

    const res = await fetch(url, {
      method: options.method || "GET",
      headers,
      body: options.body ? JSON.stringify(options.body) : undefined,
    });

    if (!res.ok) {
      const err = await res.text();
      throw new Error(`API 请求失败 (${res.status}): ${err}`);
    }

    return res.json() as Promise<T>;
  }

  private buildUrl(pathname: string, query?: Record<string, string | number | boolean | undefined | null>): string {
    let url = `${this.baseUrl}${pathname}`;
    if (query) {
      const params = new URLSearchParams();
      for (const [key, value] of Object.entries(query)) {
        if (value !== undefined && value !== null && value !== "") {
          params.set(key, String(value));
        }
      }
      const qs = params.toString();
      if (qs) url += `?${qs}`;
    }
    return url;
  }

  private async multipartRequest<T = any>(
    pathname: string,
    form: FormData,
    query?: Record<string, string | number | boolean | undefined | null>,
  ): Promise<T> {
    const url = this.buildUrl(pathname, query);
    const headers: Record<string, string> = {
      "Authorization": `Bearer ${this.apiToken}`,
    };

    const res = await fetch(url, {
      method: "POST",
      headers,
      body: form,
    });

    if (!res.ok) {
      const err = await res.text();
      throw new Error(`API 上传失败 (${res.status}): ${err}`);
    }
    return res.json() as Promise<T>;
  }

  private inferMimeType(filename: string): string {
    const ext = path.extname(filename).toLowerCase();
    switch (ext) {
      case ".png": return "image/png";
      case ".jpg":
      case ".jpeg": return "image/jpeg";
      case ".gif": return "image/gif";
      case ".webp": return "image/webp";
      case ".svg": return "image/svg+xml";
      case ".pdf": return "application/pdf";
      case ".txt":
      case ".md": return "text/plain";
      case ".json": return "application/json";
      case ".csv": return "text/csv";
      case ".html":
      case ".htm": return "text/html";
      case ".docx": return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
      case ".xlsx": return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
      case ".pptx": return "application/vnd.openxmlformats-officedocument.presentationml.presentation";
      case ".zip": return "application/zip";
      default: return "application/octet-stream";
    }
  }

  private buildAttachmentMarkdown(file: any, alt?: string): string {
    const id = file.id;
    const filename = file.filename || id;
    const mimeType = String(file.mimeType || "").toLowerCase();
    const isImage = file.category === "image" || mimeType.startsWith("image/");
    const label = alt || filename || id;
    if (isImage) {
      return `![${label}](/api/attachments/${id})`;
    }
    return `[${label}](/api/attachments/${id}?download=1)`;
  }

  // ==================== 笔记本 ====================

  /** 获取所有笔记本 */
  async listNotebooks(): Promise<any[]> {
    return this.request("/api/notebooks");
  }

  /** 创建笔记本 */
  async createNotebook(params: {
    name: string;
    parentId?: string;
    icon?: string;
    color?: string;
  }): Promise<any> {
    return this.request("/api/notebooks", { method: "POST", body: params });
  }

  /** 更新笔记本 */
  async updateNotebook(id: string, params: {
    name?: string;
    icon?: string;
    color?: string;
    parentId?: string;
  }): Promise<any> {
    return this.request(`/api/notebooks/${id}`, { method: "PUT", body: params });
  }

  /** 删除笔记本 */
  async deleteNotebook(id: string): Promise<any> {
    return this.request(`/api/notebooks/${id}`, { method: "DELETE" });
  }

  // ==================== 笔记 ====================

  /** 获取笔记列表 */
  async listNotes(params?: {
    notebookId?: string;
    isFavorite?: string;
    isTrashed?: string;
    tagId?: string;
    search?: string;
    dateFrom?: string;
    dateTo?: string;
  }): Promise<any[]> {
    return this.request("/api/notes", { query: params });
  }

  /** 获取单个笔记（完整内容） */
  async getNote(id: string): Promise<any> {
    return this.request(`/api/notes/${id}`);
  }

  /** 创建笔记 */
  async createNote(params: {
    notebookId: string;
    title?: string;
    content?: string;
    contentText?: string;
    contentFormat?: "markdown" | "tiptap-json" | "html";
  }): Promise<any> {
    return this.request("/api/notes", { method: "POST", body: params });
  }

  /** 更新笔记 */
  async updateNote(id: string, params: {
    title?: string;
    content?: string;
    contentText?: string;
    contentFormat?: "markdown" | "tiptap-json" | "html";
    notebookId?: string;
    isPinned?: number;
    isFavorite?: number;
    isLocked?: number;
    isTrashed?: number;
    version?: number;
    syncToYjs?: boolean;
    writeSource?: "mcp";
  }): Promise<any> {
    return this.request(`/api/notes/${id}`, { method: "PUT", body: params });
  }

  /** 删除笔记（永久） */
  async deleteNote(id: string): Promise<any> {
    return this.request(`/api/notes/${id}`, { method: "DELETE" });
  }

  // ==================== 通用块 / 双链 ====================

  async listNoteBlocks(noteId: string, limit = 500): Promise<any[]> {
    const result = await this.request<{ blocks: any[] }>(`/api/blocks/note/${noteId}`, { query: { limit } });
    return result.blocks || [];
  }

  async getBlock(noteId: string, blockId: string): Promise<any> {
    return this.request(`/api/blocks/${noteId}/${blockId}`);
  }

  async searchBlocks(query: string, params: { notebookId?: string; limit?: number } = {}): Promise<any[]> {
    return this.request("/api/blocks/search", { query: { q: query, notebookId: params.notebookId, limit: params.limit } });
  }

  async resolveInternalLink(link: string): Promise<any> {
    return this.request("/api/blocks/resolve", { query: { link } });
  }

  async getBacklinks(noteId: string, limit = 100): Promise<any[]> {
    const result = await this.request<{ backlinks: any[] }>(`/api/notes/${noteId}/backlinks`, { query: { limit } });
    return result.backlinks || [];
  }

  async getBlockBacklinks(noteId: string, blockId: string): Promise<any[]> {
    const result = await this.request<{ backlinks: any[] }>(`/api/blocks/${noteId}/${blockId}/backlinks`);
    return result.backlinks || [];
  }

  async createBlock(noteId: string, params: {
    blockType?: "heading" | "paragraph" | "listItem" | "taskItem" | "blockquote" | "codeBlock";
    text?: string;
    afterBlockId?: string;
    expectedNoteVersion: number;
    operationId: string;
  }): Promise<any> {
    return this.request(`/api/blocks/${noteId}`, { method: "POST", body: params });
  }

  async updateBlock(noteId: string, blockId: string, params: {
    text: string;
    expectedNoteVersion: number;
    operationId: string;
  }): Promise<any> {
    return this.request(`/api/blocks/${noteId}/${blockId}`, { method: "PUT", body: params });
  }

  async deleteBlock(noteId: string, blockId: string, params: {
    expectedNoteVersion: number;
    operationId: string;
  }): Promise<any> {
    return this.request(`/api/blocks/${noteId}/${blockId}`, { method: "DELETE", body: params });
  }

  async moveBlock(noteId: string, blockId: string, params: {
    targetBlockId: string;
    position?: "before" | "after";
    expectedNoteVersion: number;
    operationId: string;
  }): Promise<any> {
    return this.request(`/api/blocks/${noteId}/${blockId}/move`, { method: "POST", body: params });
  }

  // ==================== 标签 ====================

  /** 获取所有标签 */
  async listTags(): Promise<any[]> {
    return this.request("/api/tags");
  }

  /** 创建标签 */
  async createTag(params: { name: string; color?: string }): Promise<any> {
    return this.request("/api/tags", { method: "POST", body: params });
  }

  /** 给笔记添加标签 */
  async addTagToNote(noteId: string, tagId: string): Promise<any> {
    return this.request(`/api/tags/note/${noteId}/tag/${tagId}`, { method: "POST" });
  }

  /** 移除笔记标签 */
  async removeTagFromNote(noteId: string, tagId: string): Promise<any> {
    return this.request(`/api/tags/note/${noteId}/tag/${tagId}`, { method: "DELETE" });
  }

  // ==================== 搜索 ====================

  /** 全文搜索笔记 */
  async search(q: string): Promise<any[]> {
    return this.request("/api/search", { query: { q } });
  }

  // ==================== 附件 / 文件 ====================

  /** 上传附件；传 noteId 时绑定笔记，否则上传到文件管理。 */
  async uploadAttachment(params: {
    filePath: string;
    noteId?: string;
    filename?: string;
    mimeType?: string;
    workspaceId?: string;
    folderId?: string;
  }): Promise<AttachmentUploadResult> {
    const filename = params.filename || path.basename(params.filePath);
    const mimeType = params.mimeType || this.inferMimeType(filename);
    const bytes = await readFile(params.filePath);
    const form = new FormData();
    form.append("file", new Blob([new Uint8Array(bytes)], { type: mimeType }), filename);

    if (params.noteId) {
      form.append("noteId", params.noteId);
      return this.multipartRequest<AttachmentUploadResult>("/api/attachments", form);
    }

    if (params.folderId) {
      form.append("folderId", params.folderId);
    }
    return this.multipartRequest<AttachmentUploadResult>("/api/files/upload", form, {
      workspaceId: params.workspaceId,
    });
  }

  /** 列出文件管理中的附件。 */
  async listAttachments(params?: {
    category?: "all" | "image" | "file";
    filter?: "unreferenced" | "myUploads";
    myUploadsRef?: "referenced" | "unreferenced";
    mime?: string;
    noteId?: string;
    notebookId?: string;
    folderId?: string;
    q?: string;
    page?: number;
    pageSize?: number;
    workspaceId?: string;
  }): Promise<AttachmentListResult> {
    return this.request("/api/files", { query: params });
  }

  /** 获取单个文件详情。 */
  async getAttachmentFile(id: string): Promise<any> {
    return this.request(`/api/files/${id}`);
  }

  /** 把已上传附件作为引用插入笔记（markdown 或 tiptap-json 两种格式都支持）。 */
  async attachToNote(params: {
    noteId: string;
    attachmentId: string;
    alt?: string;
    mode?: "append" | "prepend" | "replace_marker";
    marker?: string;
  }): Promise<any> {
    const file = await this.getAttachmentFile(params.attachmentId);
    const note = await this.getNote(params.noteId);
    const contentFormat = note.contentFormat || "markdown";
    const mode = params.mode || "append";

    if (contentFormat === "tiptap-json") {
      // 编辑器统一后，markdown 笔记首次编辑保存即升级为 tiptap-json。
      // 附件插入必须支持这种格式，否则升级后的笔记再插附件会直接失败。
      if (mode === "replace_marker") {
        throw new Error("tiptap-json 笔记不支持 replace_marker（marker 是 Markdown 概念），请改用 append 或 prepend");
      }
      const doc = this.parseTiptapDocument(note.content);
      const node = this.buildAttachmentNode(file, params.alt);
      if (mode === "prepend") doc.content.unshift(node);
      else doc.content.push(node);
      // contentText 由服务端从正文派生（notes.ts），这里不提交，避免把 JSON 写进搜索索引。
      return this.updateNote(params.noteId, {
        content: JSON.stringify(doc),
        contentFormat: "tiptap-json",
        version: note.version || 1,
      });
    }

    if (contentFormat !== "markdown") {
      throw new Error(`当前笔记内容格式为 ${contentFormat}，暂不支持插入附件`);
    }

    const markdown = this.buildAttachmentMarkdown(file, params.alt);
    const current = typeof note.content === "string" ? note.content : "";
    let nextContent: string;
    if (mode === "prepend") {
      nextContent = current ? `${markdown}\n\n${current}` : markdown;
    } else if (mode === "replace_marker") {
      const marker = params.marker || "";
      if (!marker) throw new Error("replace_marker 模式必须提供 marker");
      if (!current.includes(marker)) throw new Error(`笔记内容中找不到 marker: ${marker}`);
      nextContent = current.replace(marker, markdown);
    } else {
      nextContent = current ? `${current}\n\n${markdown}` : markdown;
    }

    return this.updateNote(params.noteId, {
      content: nextContent,
      contentText: nextContent,
      contentFormat: "markdown",
      version: note.version || 1,
    });
  }

  /** 解析 tiptap-json 正文；非法或空内容按空文档处理，避免整篇被丢弃。 */
  private parseTiptapDocument(raw: unknown): { type: "doc"; content: any[] } {
    try {
      const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
      if (parsed && parsed.type === "doc" && Array.isArray(parsed.content)) {
        return { type: "doc", content: parsed.content };
      }
    } catch {
      /* fall through */
    }
    return { type: "doc", content: [{ type: "paragraph" }] };
  }

  /** 构造与前端 image / link 节点属性兼容的附件节点。 */
  private buildAttachmentNode(file: any, alt?: string): any {
    const id = file.id;
    const filename = file.filename || id;
    const mimeType = String(file.mimeType || "").toLowerCase();
    const isImage = file.category === "image" || mimeType.startsWith("image/");
    const label = alt || filename || id;
    if (isImage) {
      return {
        type: "image",
        attrs: {
          src: `/api/attachments/${id}`,
          alt: label,
          title: null,
          width: null,
          height: null,
        },
      };
    }
    return {
      type: "paragraph",
      content: [{
        type: "text",
        text: label,
        marks: [{ type: "link", attrs: { href: `/api/attachments/${id}?download=1`, target: "_blank" } }],
      }],
    };
  }

  // ==================== 远程文件（内核能力） ====================

  /** 列出远程源配置（凭据始终由服务端掩码） */
  listRemoteSources(): Promise<any> {
    return this.request("/api/remote-files/sources");
  }

  /** 新建或更新远程源；body 带 id 时为更新 */
  saveRemoteSource(params: Record<string, unknown>): Promise<any> {
    return this.request("/api/remote-files/sources", { method: "POST", body: params });
  }

  deleteRemoteSource(sourceId: string): Promise<any> {
    return this.request(`/api/remote-files/sources/${encodeURIComponent(sourceId)}`, { method: "DELETE" });
  }

  testRemoteSource(sourceId: string): Promise<any> {
    return this.request(`/api/remote-files/sources/${encodeURIComponent(sourceId)}/test`, {
      method: "POST", body: {},
    });
  }

  /** 远程文件操作：list / read / write / mkdir / delete / rename / save-attachment */
  remoteFileOp(
    sourceId: string,
    op: "list" | "read" | "write" | "mkdir" | "delete" | "rename" | "save-attachment",
    params: Record<string, unknown>,
  ): Promise<any> {
    return this.request(`/api/remote-files/sources/${encodeURIComponent(sourceId)}/${op}`, {
      method: "POST", body: params,
    });
  }

  listRemoteLinks(): Promise<any> {
    return this.request("/api/remote-files/links");
  }

  manageRemoteLink(action: "create" | "update" | "delete", params: Record<string, unknown>): Promise<any> {
    const path = action === "create"
      ? "/api/remote-files/links"
      : `/api/remote-files/links/${action}`;
    return this.request(path, { method: "POST", body: params });
  }

  // ==================== 导出与分享 ====================

  /** 导出笔记（后端返回全量；工具侧按 notebookId 过滤，避免跨知识库泄露） */
  exportNotes(workspaceId?: string): Promise<any[]> {
    return this.request("/api/export/notes", { query: { workspaceId } });
  }

  listShares(): Promise<any[]> {
    return this.request("/api/shares");
  }

  createShare(params: {
    noteId: string;
    permission?: "view" | "comment" | "edit" | "edit_auth";
    password?: string;
    expiresAt?: string | null;
    maxViews?: number;
  }): Promise<any> {
    return this.request("/api/shares", { method: "POST", body: params });
  }

  updateShare(id: string, params: Record<string, unknown>): Promise<any> {
    return this.request(`/api/shares/${encodeURIComponent(id)}`, { method: "PUT", body: params });
  }

  deleteShare(id: string): Promise<any> {
    return this.request(`/api/shares/${encodeURIComponent(id)}`, { method: "DELETE" });
  }

  // ==================== 插件 ====================

  /** 获取已加载的插件列表 */
  async listPlugins(): Promise<any[]> {
    return this.request("/api/plugins");
  }

  /** 执行插件 */
  async executePlugin(name: string, params: Record<string, any>): Promise<any> {
    return this.request("/api/plugins/" + name + "/execute", {
      method: "POST",
      body: params,
    });
  }

  // ==================== Webhook ====================

  /** 获取 Webhook 列表 */
  async listWebhooks(): Promise<any[]> {
    return this.request("/api/webhooks");
  }

  /** 创建 Webhook */
  async createWebhook(params: { url: string; events?: string[]; description?: string }): Promise<any> {
    return this.request("/api/webhooks", { method: "POST", body: params });
  }

  // ==================== 审计日志 ====================

  /** 查询审计日志 */
  async queryAuditLogs(params?: Record<string, string>): Promise<any> {
    return this.request("/api/audit", { query: params });
  }

  /** 审计统计 */
  async getAuditStats(): Promise<any> {
    return this.request("/api/audit/stats");
  }

  // ==================== 备份 ====================

  /** 获取备份列表 */
  async listBackups(): Promise<any[]> {
    return this.request("/api/backups");
  }

  /** 创建备份 */
  async createBackup(type: string = "db-only"): Promise<any> {
    return this.request("/api/backups", { method: "POST", body: { type } });
  }
}
