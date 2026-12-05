import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Hono } from "hono";
import type { DatabaseSync } from "node:sqlite";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "baseforge-security-authorization-"));
process.env.DB_PATH = path.join(tmpDir, "test.db");
process.env.ELECTRON_USER_DATA = tmpDir;
process.env.JWT_SECRET = "security-authorization-test-secret";
process.env.BASEFORGE_TRUSTED_PROXY_IPS = "127.0.0.1,::1";

const adminId = "security-admin";
const userId = "security-user";

let db: DatabaseSync;
let closeDb: () => void;
let app: Hono;
let signSudoToken: typeof import("../src/lib/auth-security").signSudoToken;

function headersFor(uid: string, extra: Record<string, string> = {}) {
  return { "X-Test-User": uid, ...extra };
}

test.before(async () => {
  const [schema, auditRoute, settingsRoute, fontsRoute, authSecurity] = await Promise.all([
    import("../src/db/schema"),
    import("../src/routes/audit"),
    import("../src/routes/settings"),
    import("../src/routes/fonts"),
    import("../src/lib/auth-security"),
  ]);

  db = schema.getDb();
  closeDb = schema.closeDb;
  signSudoToken = authSecurity.signSudoToken;

  app = new Hono();
  app.use("/api/*", async (c, next) => {
    const uid = c.req.header("X-Test-User") || "";
    if (uid) c.req.raw.headers.set("X-User-Id", uid);
    await next();
  });
  app.route("/api/audit", auditRoute.default);
  app.route("/api/settings", settingsRoute.default);
  app.route("/api/fonts", fontsRoute.default);
  app.get("/ip", (c) => c.text(authSecurity.extractClientIp(c)));

  db.prepare(
    "INSERT INTO users (id, username, passwordHash, role, tokenVersion) VALUES (?, ?, ?, ?, 0)",
  ).run(adminId, "security_admin", "x", "admin");
  db.prepare(
    "INSERT INTO users (id, username, passwordHash, role, tokenVersion) VALUES (?, ?, ?, ?, 0)",
  ).run(userId, "security_user", "x", "user");
});

test.after(() => {
  closeDb?.();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test("审计日志只允许管理员读取", async () => {
  const denied = await app.request("/api/audit", { headers: headersFor(userId) });
  assert.equal(denied.status, 403);

  const allowed = await app.request("/api/audit", { headers: headersFor(adminId) });
  assert.equal(allowed.status, 200);
});

test("审计清理需要管理员和 sudo", async () => {
  const normal = await app.request("/api/audit/cleanup", {
    method: "POST",
    headers: headersFor(userId, { "Content-Type": "application/json" }),
    body: JSON.stringify({ retentionDays: 99999 }),
  });
  assert.equal(normal.status, 403);

  const noSudo = await app.request("/api/audit/cleanup", {
    method: "POST",
    headers: headersFor(adminId, { "Content-Type": "application/json" }),
    body: JSON.stringify({ retentionDays: 99999 }),
  });
  assert.equal(noSudo.status, 403);

  const sudo = signSudoToken(adminId, 0);
  const allowed = await app.request("/api/audit/cleanup", {
    method: "POST",
    headers: headersFor(adminId, {
      "Content-Type": "application/json",
      "X-Sudo-Token": sudo,
    }),
    body: JSON.stringify({ retentionDays: 99999 }),
  });
  assert.equal(allowed.status, 200);
  const payload = await allowed.json() as { deleted: number; retentionDays: number };
  assert.equal(payload.deleted, 0);
  assert.equal(payload.retentionDays, 3650);
});

test("全站编辑器字体只允许管理员修改", async () => {
  const denied = await app.request("/api/settings", {
    method: "PUT",
    headers: headersFor(userId, { "Content-Type": "application/json" }),
    body: JSON.stringify({ editor_font_family: "" }),
  });
  assert.equal(denied.status, 403);

  const allowed = await app.request("/api/settings", {
    method: "PUT",
    headers: headersFor(adminId, { "Content-Type": "application/json" }),
    body: JSON.stringify({ editor_font_family: "__serif" }),
  });
  assert.equal(allowed.status, 200);
  const payload = await allowed.json() as { editor_font_family: string };
  assert.equal(payload.editor_font_family, "__serif");

  const invalid = await app.request("/api/settings", {
    method: "PUT",
    headers: headersFor(adminId, { "Content-Type": "application/json" }),
    body: JSON.stringify({ editor_font_family: "not-a-real-font" }),
  });
  assert.equal(invalid.status, 400);
});

test("字体上传和删除只允许管理员", async () => {
  const uploadDenied = await app.request("/api/fonts/upload", {
    method: "POST",
    headers: headersFor(userId),
  });
  assert.equal(uploadDenied.status, 403);

  const deleteDenied = await app.request("/api/fonts/not-a-font", {
    method: "DELETE",
    headers: headersFor(userId),
  });
  assert.equal(deleteDenied.status, 403);
});

test("转发头按反向代理链取最后一个地址", async () => {
  const response = await app.request("/ip", {
    headers: { "X-Forwarded-For": "203.0.113.9, 198.51.100.7" },
  });
  assert.equal(await response.text(), "198.51.100.7");
});
