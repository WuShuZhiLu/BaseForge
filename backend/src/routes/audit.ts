/**
 * 审计日志 API
 *
 * - GET  /api/audit             — 查询审计日志
 * - GET  /api/audit/stats       — 审计统计
 * - POST /api/audit/cleanup     — 清理过期日志
 */

import { Hono, type Context } from "hono";
import { getDb } from "../db/schema.js";
import { verifySudoFromRequest } from "../lib/auth-security.js";
import { requireAdmin } from "../middleware/acl.js";
import { initAuditTables, auditLogger, logAudit } from "../services/audit.js";
import type { AuditCategory, AuditLevel } from "../services/audit.js";

const auditRouter = new Hono();

// 审计日志包含全站用户的操作时间线、资源 ID、备份/Token 元数据，
// 只能给系统管理员看；普通登录用户和普通 API Token 都不允许访问。
auditRouter.use("*", requireAdmin);

function requireCleanupSudo(c: Context): Response | null {
  const userId = c.req.header("X-User-Id") || "";
  const row = getDb()
    .prepare("SELECT tokenVersion FROM users WHERE id = ?")
    .get(userId) as { tokenVersion: number } | undefined;
  const result = verifySudoFromRequest(c, userId, row?.tokenVersion ?? 0);
  if (!result.ok) {
    return c.json({ error: result.message, code: result.code }, result.status as 401 | 403);
  }
  return null;
}

let tablesReady = false;
function ensureTables() {
  if (!tablesReady) {
    initAuditTables();
    tablesReady = true;
  }
}

// ===== GET /api/audit =====
auditRouter.get("/", (c) => {
  ensureTables();
  const query = c.req.query();

  const result = auditLogger.query({
    userId: query.userId,
    category: query.category as AuditCategory | undefined,
    level: query.level as AuditLevel | undefined,
    targetType: query.targetType,
    targetId: query.targetId,
    dateFrom: query.dateFrom,
    dateTo: query.dateTo,
    limit: query.limit ? parseInt(query.limit) : 50,
    offset: query.offset ? parseInt(query.offset) : 0,
  });

  return c.json(result);
});

// ===== GET /api/audit/stats =====
auditRouter.get("/stats", (c) => {
  ensureTables();
  const db = getDb();

  const total = (db.prepare("SELECT COUNT(*) as c FROM audit_logs").get() as any).c;

  const byCategory = db.prepare(`
    SELECT category, COUNT(*) as count FROM audit_logs
    GROUP BY category ORDER BY count DESC
  `).all();

  const byLevel = db.prepare(`
    SELECT level, COUNT(*) as count FROM audit_logs
    GROUP BY level
  `).all();

  const recent = db.prepare(`
    SELECT * FROM audit_logs ORDER BY createdAt DESC LIMIT 10
  `).all();

  // 今日统计
  const today = new Date().toISOString().slice(0, 10);
  const todayCount = (db.prepare(
    "SELECT COUNT(*) as c FROM audit_logs WHERE createdAt >= ?"
  ).get(today) as any).c;

  return c.json({ total, todayCount, byCategory, byLevel, recent });
});

// ===== POST /api/audit/cleanup =====
auditRouter.post("/cleanup", async (c) => {
  ensureTables();
  const denied = requireCleanupSudo(c);
  if (denied) return denied;

  const body = await c.req.json().catch(() => ({})) as { retentionDays?: number };
  const requested = Number(body.retentionDays);
  const days = Number.isFinite(requested)
    ? Math.min(3650, Math.max(1, Math.floor(requested)))
    : 90;
  const deleted = auditLogger.cleanup(days);
  // 清理动作本身也要留痕；这条记录的时间最新，不会被本次 retention 命中。
  logAudit(
    c.req.header("X-User-Id") || "",
    "system",
    "audit_cleanup",
    { retentionDays: days, deleted },
    { targetType: "audit", targetId: "" },
  );
  return c.json({ success: true, deleted, retentionDays: days });
});

export default auditRouter;
