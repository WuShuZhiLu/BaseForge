import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { CURRENT_SCHEMA_VERSION, MIGRATIONS } from "../src/db/migrations";

/**
 * Schema 护栏（DESIGN-AUDIT 2.2 / 2.3）。
 *
 * 这套测试不做业务断言，只当"结构不许随手改"的闸门。
 *
 * 背景：库里 178 张表、139 条迁移，跑在装着真实用户数据的 SQLite 上。alpha 阶段
 * 的正确做法不是一次性大合并（风险极高、收益接近零），而是**冻结现状 + 加护栏**：
 * 让新增改动只能走一条路径，把真正的合并留到大版本。
 *
 * 下面两份清单是"历史债务快照"：
 *
 * - `DUAL_PATH_TABLES`：同一张表既在 `initSchema` 的基线里建，又在某个迁移里建。
 *   历史原因是 initSchema 早于 runMigrations 执行，两边都必须能独立建表。
 * - `INIT_SCHEMA_PROBED_COLUMNS`：`initSchema` 里的探测式补列（ALTER TABLE ... ADD
 *   COLUMN）。同上：有些迁移依赖这些列已存在，而 initSchema 先跑，只能在这里补。
 *
 * 维护规则：
 * - **想新增条目** —— 先想清楚。新表只在一个地方建（优先版本化迁移），新列只写在
 *   迁移里。确有必要新增，再来改清单并在 PR 里说明理由。
 * - **想删除条目** —— 说明你确实合并了两条路径，好事，直接改清单。
 *
 * 这个测试跑失败时，"测试失败"不是目的，提示你应该往哪个方向改才是。
 */

const DB_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../src/db");

/** 双路径建表的历史债务（16 张，2026-11 冻结）。新增会失败。 */
const DUAL_PATH_TABLES = [
  "ai_custom_prompts",
  "attachment_chunks",
  "attachment_embedding_queue",
  "attachment_shares",
  "habit_checkins",
  "habits",
  "notebook_members",
  "notebook_share_links",
  "pm_projects",
  "pm_work_items",
  "share_view_sessions",
  "user_ai_settings",
  "user_preferences",
  "version_attachment_refs",
  "version_gc_queue",
  "yjs_operation_receipts",
];

/** initSchema 里探测式补列的历史债务（16 条，2026-11 冻结）。新增会失败。 */
const INIT_SCHEMA_PROBED_COLUMNS = [
  "notebooks.workspaceId",
  "notes.isLocked",
  "notes.workspaceId",
  "tags.workspaceId",
  "users.displayName",
  "users.failedLoginAttempts",
  "users.isDisabled",
  "users.lastFailedLoginAt",
  "users.lastLoginAt",
  "users.lockedUntil",
  "users.mustChangePassword",
  "users.role",
  "users.tokenVersion",
  "users.twoFactorBackupCodes",
  "users.twoFactorEnabledAt",
  "users.twoFactorSecret",
];

/**
 * 去掉整行注释（SQL 的 `--` 与 JS 的 `//`）。
 *
 * 扫描是基于文本的，如果不剥掉注释，任何在注释里举例写 `ALTER TABLE x ADD COLUMN y`
 * 的人都会把护栏弄挂。行尾注释不需要处理：那种行本身带真语句。
 */
function stripLineComments(source: string): string {
  return source
    .split("\n")
    .filter((line) => !/^\s*--/.test(line) && !/^\s*\/\//.test(line))
    .join("\n");
}

/** 截出 initSchema 的函数体：从函数头到下一个顶层 function。 */
function readInitSchemaBody(): string {
  const source = fs.readFileSync(path.join(DB_DIR, "schema.ts"), "utf8");
  const start = source.indexOf("function initSchema(db: DatabaseSync) {");
  assert.ok(
    start >= 0,
    "在 schema.ts 里找不到 initSchema —— 函数被改名/移走了，请同步更新本护栏测试。",
  );
  const rest = source.slice(start + 10);
  const nextTopLevelFunction = rest.search(/\n(?:export )?(?:async )?function /);
  return stripLineComments(nextTopLevelFunction >= 0 ? rest.slice(0, nextTopLevelFunction) : rest);
}

function collect(source: string, pattern: RegExp): string[] {
  const found: string[] = [];
  for (const match of source.matchAll(pattern)) found.push(match[1]);
  return found;
}

test("迁移版本号唯一、为正整数，且 CURRENT_SCHEMA_VERSION 跟随最大值", () => {
  const versions = MIGRATIONS.map((migration) => migration.version);

  for (const migration of MIGRATIONS) {
    assert.ok(
      Number.isInteger(migration.version) && migration.version >= 1,
      `迁移 ${migration.name} 的版本号不是正整数：${migration.version}`,
    );
  }

  const owner = new Map<number, string>();
  for (const migration of MIGRATIONS) {
    const previous = owner.get(migration.version);
    assert.equal(
      previous,
      undefined,
      `版本号 ${migration.version} 被两条迁移占用：${previous} 与 ${migration.name}。` +
        "先注册的那条会写入 schema_migrations ledger，后注册的会被当成已应用而永久跳过。",
    );
    owner.set(migration.version, migration.name);
  }

  assert.equal(
    CURRENT_SCHEMA_VERSION,
    Math.max(...versions),
    "CURRENT_SCHEMA_VERSION 与 MIGRATIONS 的最大版本号不一致。它应当由数组推导，不要手写。",
  );
});

test("每条迁移的 name 唯一，便于从 schema_migrations ledger 反查", () => {
  const owner = new Map<string, number>();
  for (const migration of MIGRATIONS) {
    const previous = owner.get(migration.name);
    assert.equal(
      previous,
      undefined,
      `迁移名 ${migration.name} 重复（v${previous} 与 v${migration.version}）。`,
    );
    owner.set(migration.name, migration.version);
  }
});

test("initSchema 内部不允许对同一张表建两次", () => {
  const tables = collect(
    readInitSchemaBody(),
    /CREATE TABLE IF NOT EXISTS\s+"?([A-Za-z0-9_]+)"?/gi,
  );

  const seen = new Set<string>();
  const duplicated: string[] = [];
  for (const table of tables) {
    if (seen.has(table)) duplicated.push(table);
    else seen.add(table);
  }

  assert.deepEqual(
    duplicated,
    [],
    "initSchema 里同一张表被 CREATE 了多次。第二个 CREATE 带 IF NOT EXISTS 会静默跳过，" +
      "里面的列永远建不出来（pm_projects 的 typeConfig 就这么丢过）。请合并成一条。",
  );
});

test("双路径建表的清单被冻结，新增表只能在一处建", () => {
  const initTables = new Set(
    collect(readInitSchemaBody(), /CREATE TABLE IF NOT EXISTS\s+"?([A-Za-z0-9_]+)"?/gi),
  );

  const migrationFiles = fs
    .readdirSync(DB_DIR)
    .filter((file) => /Migration.*\.ts$/.test(file))
    .concat(["migrations.impl.ts", "migrations.ts"]);

  const migrationTables = new Set<string>();
  for (const file of migrationFiles) {
    const source = fs.readFileSync(path.join(DB_DIR, file), "utf8");
    for (const table of collect(source, /CREATE TABLE IF NOT EXISTS\s+"?([A-Za-z0-9_]+)"?/gi)) {
      migrationTables.add(table);
    }
  }

  const dualPath = [...initTables].filter((table) => migrationTables.has(table)).sort();

  assert.deepEqual(
    dualPath,
    DUAL_PATH_TABLES,
    "双路径建表清单发生了变化。\n" +
      "  • 多出来的表：新表请只写在版本化迁移里，不要再往 initSchema 基线里加。\n" +
      "  • 少掉的表：说明你合并掉了两条路径 —— 好事，把该表从 DUAL_PATH_TABLES 里删掉。",
  );
});

test("initSchema 里的探测式补列被冻结，新列只写在迁移里", () => {
  const body = readInitSchemaBody();
  const pattern = /ALTER TABLE\s+"?([A-Za-z0-9_]+)"?\s+ADD COLUMN\s+"?([A-Za-z0-9_]+)"?/gi;
  const pairs: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(body)) !== null) pairs.push(`${match[1]}.${match[2]}`);
  pairs.sort();

  assert.deepEqual(
    pairs,
    INIT_SCHEMA_PROBED_COLUMNS,
    "initSchema 里新增了探测式补列。\n" +
      "  initSchema 早于 runMigrations 执行，在这里补列意味着同一列有两条路径定义。" +
      "新列请写在版本化迁移里；只有当某个同样早于 runMigrations 的代码路径依赖该列时，" +
      "才需要在这里补，此时请把列加进 INIT_SCHEMA_PROBED_COLUMNS 并在 PR 里说明依赖原因。",
  );
});
