import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Hono } from "hono";
import type { DatabaseSync } from "node:sqlite";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "baseforge-invite-registration-"));
process.env.DB_PATH = path.join(tmpDir, "test.db");
process.env.ELECTRON_USER_DATA = tmpDir;
process.env.JWT_SECRET = "invite-registration-test-secret";

const adminId = "invite-admin";

let db: DatabaseSync;
let closeDb: () => void;
let app: Hono;
let adminToken: string;

function json(body: unknown, headers: Record<string, string> = {}) {
  return {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  };
}

async function register(username: string, inviteCode?: string) {
  return app.request("/api/auth/register", json({
    username,
    password: "password123",
    ...(inviteCode ? { inviteCode } : {}),
  }));
}

test.before(async () => {
  const [schema, authRoute, usersRoute, authSecurity] = await Promise.all([
    import("../src/db/schema"),
    import("../src/routes/auth"),
    import("../src/routes/users"),
    import("../src/lib/auth-security"),
  ]);

  db = schema.getDb();
  closeDb = schema.closeDb;

  app = new Hono();
  app.use("/api/*", async (c, next) => {
    const uid = c.req.header("X-Test-User") || "";
    if (uid) c.req.raw.headers.set("X-User-Id", uid);
    await next();
  });
  app.route("/api/auth", authRoute.default);
  app.route("/api/users", usersRoute.default);

  db.prepare(
    "INSERT INTO users (id, username, passwordHash, role, tokenVersion) VALUES (?, ?, ?, ?, 0)",
  ).run(adminId, "invite_admin", "x", "admin");

  adminToken = authSecurity.signLoginToken({
    userId: adminId,
    username: "invite_admin",
    tokenVersion: 0,
  });
});

test.after(() => {
  closeDb?.();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test("邀请码模式：无码拒绝、有码注册、单次码不能复用", async () => {
  const update = await app.request("/api/auth/register/config", {
    method: "PUT",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ registrationMode: "invite" }),
  });
  assert.equal(update.status, 200);
  assert.equal((await update.json() as any).registrationMode, "invite");

  const config = await app.request("/api/auth/register/config");
  assert.equal((await config.json() as any).registrationMode, "invite");

  const noCode = await register("invite_no_code");
  assert.equal(noCode.status, 400);
  assert.equal((await noCode.json() as any).code, "INVITE_REQUIRED");

  const create = await app.request("/api/users/registration-invites", {
    ...json({ label: "single use", maxUses: 1 }),
    headers: { "Content-Type": "application/json", "X-Test-User": adminId },
  });
  assert.equal(create.status, 201);
  const invite = await create.json() as { id: string; code: string };
  assert.match(invite.code, /^bfi_/);

  const first = await register("invite_first", invite.code);
  assert.equal(first.status, 201);

  const reused = await register("invite_reused", invite.code);
  assert.equal(reused.status, 400);
  assert.equal((await reused.json() as any).code, "INVITE_INVALID");

  const row = db
    .prepare("SELECT useCount, maxUses FROM registration_invites WHERE id = ?")
    .get(invite.id) as { useCount: number; maxUses: number };
  assert.equal(row.useCount, 1);
  assert.equal(row.maxUses, 1);
});

test("多用途邀请码按次数消耗，撤销后立即失效", async () => {
  const create = await app.request("/api/users/registration-invites", {
    ...json({ label: "two uses", maxUses: 2 }),
    headers: { "Content-Type": "application/json", "X-Test-User": adminId },
  });
  const invite = await create.json() as { id: string; code: string };

  assert.equal((await register("invite_multi_1", invite.code)).status, 201);
  assert.equal((await register("invite_multi_2", invite.code)).status, 201);
  const third = await register("invite_multi_3", invite.code);
  assert.equal(third.status, 400);

  const create2 = await app.request("/api/users/registration-invites", {
    ...json({ label: "revoked", maxUses: 5 }),
    headers: { "Content-Type": "application/json", "X-Test-User": adminId },
  });
  const invite2 = await create2.json() as { id: string; code: string };
  const revoke = await app.request(`/api/users/registration-invites/${invite2.id}`, {
    method: "DELETE",
    headers: { "X-Test-User": adminId },
  });
  assert.equal(revoke.status, 200);

  const afterRevoke = await register("invite_revoked", invite2.code);
  assert.equal(afterRevoke.status, 400);
  assert.equal((await afterRevoke.json() as any).code, "INVITE_INVALID");
});

test("关闭注册后即使有邀请码也不能注册", async () => {
  await app.request("/api/auth/register/config", {
    method: "PUT",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ registrationMode: "closed" }),
  });
  const create = await app.request("/api/users/registration-invites", {
    ...json({ label: "closed", maxUses: 1 }),
    headers: { "Content-Type": "application/json", "X-Test-User": adminId },
  });
  const invite = await create.json() as { code: string };
  const response = await register("invite_closed", invite.code);
  assert.equal(response.status, 403);
  assert.equal((await response.json() as any).code, "REGISTRATION_CLOSED");
});
