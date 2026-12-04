import type { DatabaseSync } from "node:sqlite";
import type { Migration } from "./migrations.impl.js";

export const REGISTRATION_INVITES_SCHEMA_VERSION = 143;

/**
 * 注册邀请码。
 *
 * 只存 code 的 SHA-256，不存明文；管理员创建时返回一次明文，之后只能看到前缀。
 * 这样即使数据库/备份泄露，也不能直接拿邀请码注册。
 */
export function ensureRegistrationInvitesSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS registration_invites (
      id TEXT PRIMARY KEY,
      codeHash TEXT NOT NULL UNIQUE,
      codePrefix TEXT NOT NULL,
      label TEXT NOT NULL DEFAULT '',
      createdBy TEXT,
      maxUses INTEGER NOT NULL DEFAULT 1,
      useCount INTEGER NOT NULL DEFAULT 0,
      expiresAt TEXT,
      revokedAt TEXT,
      createdAt TEXT NOT NULL DEFAULT (datetime('now')),
      lastUsedAt TEXT,
      FOREIGN KEY (createdBy) REFERENCES users(id) ON DELETE SET NULL
    );
    CREATE INDEX IF NOT EXISTS idx_registration_invites_active
      ON registration_invites(revokedAt, expiresAt);
  `);
}

export const registrationInvitesMigration: Migration = {
  version: REGISTRATION_INVITES_SCHEMA_VERSION,
  name: "registration-invites",
  up: ensureRegistrationInvitesSchema,
};
