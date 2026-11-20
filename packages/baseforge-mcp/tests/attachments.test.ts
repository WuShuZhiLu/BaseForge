import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { BaseForgeApiClient } from "../src/api-client.js";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

test("MCP uploadAttachment sends multipart data without JSON content type", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "baseforge-mcp-"));
  const filePath = path.join(dir, "图片.png");
  await writeFile(filePath, Buffer.from("png-bytes"));

  const calls: Array<{ url: string; init: RequestInit }> = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init || {} });
    return jsonResponse({
      id: "att-1",
      url: "/api/attachments/att-1",
      mimeType: "image/png",
      size: 9,
      filename: "图片.png",
      category: "image",
    }, 201);
  }) as typeof fetch;

  try {
    const client = new BaseForgeApiClient({
      baseUrl: "http://example.test",
      apiToken: "nkn_test",
    });

    const result = await client.uploadAttachment({
      filePath,
      noteId: "note-1",
      mimeType: "image/png",
    });

    assert.equal(result.id, "att-1");
    assert.equal(calls[0].url, "http://example.test/api/attachments");
    assert.equal(calls[0].init.method, "POST");
    assert.equal((calls[0].init.headers as Record<string, string>).Authorization, "Bearer nkn_test");
    assert.equal((calls[0].init.headers as Record<string, string>)["Content-Type"], undefined);
    assert.ok(calls[0].init.body instanceof FormData);
  } finally {
    globalThis.fetch = originalFetch;
    await rm(dir, { recursive: true, force: true });
  }
});

test("MCP attachToNote appends markdown link with current note version", async () => {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init || {} });
    if (String(url).endsWith("/api/files/att-1")) {
      return jsonResponse({ id: "att-1", filename: "截图.png", mimeType: "image/png", category: "image" });
    }
    if (String(url).endsWith("/api/notes/note-1") && (init?.method || "GET") === "GET") {
      return jsonResponse({ id: "note-1", content: "正文", contentFormat: "markdown", version: 7 });
    }
    return jsonResponse({ id: "note-1", version: 8 });
  }) as typeof fetch;

  try {
    const client = new BaseForgeApiClient({
      baseUrl: "http://example.test",
      apiToken: "nkn_test",
    });

    await client.attachToNote({
      noteId: "note-1",
      attachmentId: "att-1",
      alt: "截图",
      mode: "append",
    });

    const update = calls[2];
    assert.equal(update.url, "http://example.test/api/notes/note-1");
    assert.equal(update.init.method, "PUT");
    const body = JSON.parse(String(update.init.body));
    assert.equal(body.version, 7);
    assert.equal(body.contentFormat, "markdown");
    assert.equal(body.content, "正文\n\n![截图](/api/attachments/att-1)");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("MCP attachToNote appends an image node when the note is tiptap-json", async () => {
  // 编辑器统一后 markdown 笔记首次编辑即升级为 tiptap-json，附件插入不能因此失败。
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const originalFetch = globalThis.fetch;
  const existingDoc = {
    type: "doc",
    content: [{ type: "paragraph", content: [{ type: "text", text: "正文" }] }],
  };
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init || {} });
    if (String(url).endsWith("/api/files/att-1")) {
      return jsonResponse({ id: "att-1", filename: "截图.png", mimeType: "image/png", category: "image" });
    }
    if (String(url).endsWith("/api/notes/note-1") && (init?.method || "GET") === "GET") {
      return jsonResponse({
        id: "note-1",
        content: JSON.stringify(existingDoc),
        contentFormat: "tiptap-json",
        version: 7,
      });
    }
    return jsonResponse({ id: "note-1", version: 8 });
  }) as typeof fetch;

  try {
    const client = new BaseForgeApiClient({
      baseUrl: "http://example.test",
      apiToken: "nkn_test",
    });

    await client.attachToNote({ noteId: "note-1", attachmentId: "att-1", alt: "截图" });

    const update = calls[2];
    const body = JSON.parse(String(update.init.body));
    assert.equal(body.version, 7);
    assert.equal(body.contentFormat, "tiptap-json");
    assert.equal(body.contentText, undefined);
    const doc = JSON.parse(body.content);
    assert.equal(doc.type, "doc");
    assert.equal(doc.content.length, 2);
    // 原有正文原样保留，图片作为标准 image 节点追加在末尾。
    assert.deepEqual(doc.content[0], existingDoc.content[0]);
    assert.equal(doc.content[1].type, "image");
    assert.equal(doc.content[1].attrs.src, "/api/attachments/att-1");
    assert.equal(doc.content[1].attrs.alt, "截图");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("MCP attachToNote rejects replace_marker on tiptap-json notes", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL | Request) => {
    if (String(url).endsWith("/api/files/att-1")) {
      return jsonResponse({ id: "att-1", filename: "a.pdf", mimeType: "application/pdf", category: "document" });
    }
    return jsonResponse({ id: "note-1", content: '{"type":"doc","content":[]}', contentFormat: "tiptap-json", version: 3 });
  }) as typeof fetch;

  try {
    const client = new BaseForgeApiClient({ baseUrl: "http://example.test", apiToken: "nkn_test" });
    await assert.rejects(
      () => client.attachToNote({ noteId: "note-1", attachmentId: "att-1", mode: "replace_marker", marker: "X" }),
      /replace_marker/,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("MCP server registers attachment tools", async () => {
  const source = await readFile(path.resolve("src/index.ts"), "utf8");

  assert.match(source, /baseforge_upload_attachment/);
  assert.match(source, /baseforge_list_attachments/);
  assert.match(source, /baseforge_attach_to_note/);
});
