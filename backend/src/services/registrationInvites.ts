import crypto from "node:crypto";
import { v4 as uuid } from "uuid";
import { getDb } from "../db/schema.js";

export type RegistrationMode = "open" | "invite" | "closed";

const MODE_KEY = "auth_registration_mode";
const LEGACY_OPEN_KEY = "auth_allow_registration";
const INVITE_PREFIX = "bfi_";
const MAX_USES_LIMIT = 1000;
const MAX_LABEL_LENGTH = 100;

export class RegistrationInviteError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status: 400 | 404 | 409 = 400,
  ) {
    super(message);
    this.name = "RegistrationInviteError";
  }
}

export interface RegistrationInviteRow {
  id: string;
  codePrefix: string;
  label: string;
  createdBy: string | null;
  maxUses: number;
  useCount: number;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
  lastUsedAt: string | null;
}

export interface CreatedRegistrationInvite extends RegistrationInviteRow {
  /** 明文只在创建时返回一次。 */
  code: string;
}

function normalizeMode(value: unknown): RegistrationMode | null {
  return value === "open" || value === "invite" || value === "closed" ? value : null;
}

/**
 * 注册模式优先读新键；旧部署只有 auth_allow_registration，按旧语义映射。
 * 默认 open，保持升级前行为。
 */
export function getRegistrationMode(): RegistrationMode {
  const db = getDb();
  const modeRow = db
    .prepare("SELECT value FROM system_settings WHERE key = ?")
    .get(MODE_KEY) as { value: string } | undefined;
  if (modeRow) {
    const mode = normalizeMode(modeRow.value);
    if (mode) return mode;
  }

  const legacyRow = db
    .prepare("SELECT value FROM system_settings WHERE key = ?")
    .get(LEGACY_OPEN_KEY) as { value: string } | undefined;
  if (legacyRow) {
    return legacyRow.value === "1" || legacyRow.value === "true" ? "open" : "closed";
  }
  return "open";
}

export function setRegistrationMode(mode: RegistrationMode): void {
  const normalized = normalizeMode(mode);
  if (!normalized) {
    throw new RegistrationInviteError("注册模式无效", "INVALID_REGISTRATION_MODE");
  }
  const db = getDb();
  const upsert = (key: string, value: string) => {
    db.prepare(
      `INSERT INTO system_settings (key, value, updatedAt)
       VALUES (?, ?, datetime('now'))
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updatedAt = datetime('now')`,
    ).run(key, value);
  };
  upsert(MODE_KEY, normalized);
  // 旧版客户端只认识 allowRegistration；invite 模式不能让旧客户端误以为可以无码注册。
  upsert(LEGACY_OPEN_KEY, normalized === "open" ? "1" : "0");
}

function hashInviteCode(code: string): string {
  return crypto.createHash("sha256").update(code).digest("hex");
}

function generateInviteCode(): string {
  return `${INVITE_PREFIX}${crypto.randomBytes(18).toString("base64url")}`;
}

function normalizeExpiry(raw: unknown): string | null {
  if (raw === undefined || raw === null || raw === "") return null;
  const timestamp = Date.parse(String(raw));
  if (Number.isNaN(timestamp)) {
    throw new RegistrationInviteError("过期时间格式不正确", "INVALID_INVITE_EXPIRY");
  }
  if (timestamp <= Date.now()) {
    throw new RegistrationInviteError("过期时间必须晚于当前时间", "INVALID_INVITE_EXPIRY");
  }
  // SQLite datetime('now') 使用 "YYYY-MM-DD HH:MM:SS"，统一格式才能做字符串比较。
  return new Date(timestamp).toISOString().slice(0, 19).replace("T", " ");
}

function selectInvite(id: string): RegistrationInviteRow {
  const row = getDb()
    .prepare(
      `SELECT id, codePrefix, label, createdBy, maxUses, useCount,
              expiresAt, revokedAt, createdAt, lastUsedAt
       FROM registration_invites WHERE id = ?`,
    )
    .get(id) as RegistrationInviteRow | undefined;
  if (!row) throw new RegistrationInviteError("邀请码不存在", "INVITE_NOT_FOUND", 404);
  return row;
}

export function createRegistrationInvite(input: {
  createdBy: string;
  label?: string;
  maxUses?: number;
  expiresAt?: string | null;
}): CreatedRegistrationInvite {
  const rawUses = Number(input.maxUses ?? 1);
  const maxUses = Number.isFinite(rawUses)
    ? Math.min(MAX_USES_LIMIT, Math.max(1, Math.floor(rawUses)))
    : 1;
  const label = String(input.label || "").trim().slice(0, MAX_LABEL_LENGTH);
  const expiresAt = normalizeExpiry(input.expiresAt);
  const code = generateInviteCode();
  const id = uuid();

  getDb()
    .prepare(
      `INSERT INTO registration_invites
        (id, codeHash, codePrefix, label, createdBy, maxUses, expiresAt)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(id, hashInviteCode(code), code.slice(0, 12), label, input.createdBy, maxUses, expiresAt);

  return { ...selectInvite(id), code };
}

export function listRegistrationInvites(): RegistrationInviteRow[] {
  return getDb()
    .prepare(
      `SELECT id, codePrefix, label, createdBy, maxUses, useCount,
              expiresAt, revokedAt, createdAt, lastUsedAt
       FROM registration_invites
       ORDER BY revokedAt IS NOT NULL, createdAt DESC`,
    )
    .all() as unknown as RegistrationInviteRow[];
}

export function revokeRegistrationInvite(id: string): boolean {
  const result = getDb()
    .prepare("UPDATE registration_invites SET revokedAt = datetime('now') WHERE id = ? AND revokedAt IS NULL")
    .run(id);
  return result.changes === 1;
}

/** 登记前检查：只返回可用邀请码的 id，不返回任何敏感字段。 */
export function findUsableRegistrationInvite(code: string): { id: string } | null {
  const value = code.trim();
  if (!value || value.length < 8 || value.length > 128) return null;
  const row = getDb()
    .prepare(
      `SELECT id FROM registration_invites
       WHERE codeHash = ?
         AND revokedAt IS NULL
         AND useCount < maxUses
         AND (expiresAt IS NULL OR expiresAt > datetime('now'))`,
    )
    .get(hashInviteCode(value)) as { id: string } | undefined;
  return row || null;
}

/**
 * 原子占用一次邀请码名额。
 * 调用方必须把它和用户 INSERT 放在同一个事务里；返回 false 表示并发下已被用完/撤销。
 */
export function consumeRegistrationInvite(id: string): boolean {
  const result = getDb()
    .prepare(
      `UPDATE registration_invites
       SET useCount = useCount + 1, lastUsedAt = datetime('now')
       WHERE id = ?
         AND revokedAt IS NULL
         AND useCount < maxUses
         AND (expiresAt IS NULL OR expiresAt > datetime('now'))`,
    )
    .run(id);
  return result.changes === 1;
}
