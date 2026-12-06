import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { uploadMultipart } from "../sync-release-assets.mjs";

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.off("error", reject);
      resolve(server.address().port);
    });
  });
}

test("uploadMultipart 流式发送完整文件与 multipart 字段", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "baseforge-upload-"));
  const file = path.join(dir, "BaseForge-test.bin");
  const payload = Buffer.alloc(1024 * 1024 + 123, 0x5a);
  fs.writeFileSync(file, payload);

  let headers = {};
  let body = Buffer.alloc(0);
  const server = http.createServer((req, res) => {
    headers = req.headers;
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      body = Buffer.concat(chunks);
      res.writeHead(201, { "Content-Type": "application/json" });
      res.end("{}");
    });
  });

  try {
    const port = await listen(server);
    const result = await uploadMultipart({
      url: `http://127.0.0.1:${port}/api/v1/repos/o/r/releases/1/assets?name=BaseForge-test.bin`,
      headers: { Authorization: "token test-token" },
      file,
      field: "attachment",
      filename: "BaseForge-test.bin",
    });

    assert.equal(result.status, 201);
    assert.match(headers["content-type"], /^multipart\/form-data; boundary=/);
    assert.equal(Number(headers["content-length"]), body.length);

    const text = body.toString("latin1");
    assert.match(text, /name="attachment"; filename="BaseForge-test\.bin"/);
    assert.ok(body.indexOf(payload) >= 0, "上传 body 必须包含完整文件内容");
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("uploadMultipart 把服务端非 2xx 响应原样返回，由调用方决定是否重试", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "baseforge-upload-"));
  const file = path.join(dir, "asset.bin");
  fs.writeFileSync(file, Buffer.from("hello"));

  const server = http.createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      res.writeHead(413, { "Content-Type": "text/html" });
      res.end("<html>too large</html>");
    });
  });

  try {
    const port = await listen(server);
    const result = await uploadMultipart({
      url: `http://127.0.0.1:${port}/upload`,
      headers: {},
      file,
      field: "attachment",
      filename: "asset.bin",
    });

    assert.equal(result.status, 413);
    assert.match(result.body, /too large/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
