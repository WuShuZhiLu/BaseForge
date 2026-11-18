#!/usr/bin/env node
/**
 * i18n 硬编码台账（I18N-GOVERNANCE 批次 I）。
 *
 * 口径与文档 1.1 一致：扫 frontend/src 全部 .ts/.tsx，排除 i18n 译文资源与测试文件，
 * 中文判据为 [\u3400-\u9fff]（含扩展 A 区）。注释先剥掉——1.8 万行命中里 58% 是注释，
 * 不剥会把"注释多"误判成"没改"。
 *
 * 产出：
 *   - docs/i18n-audit.csv：执行台账（按批次 + 中文行数排序），批次 II–V 照表做；
 *   - `--write-ledger`：额外写 frontend/src/i18n/legacyHardcodedUi.json，
 *     作为「不许新增硬编码」护栏的基线（文件 → 当前 UI 中文行数）。
 *
 * 用法：
 *   cd frontend && npm run i18n:audit            # 只出 CSV
 *   cd frontend && npm run i18n:audit -- --write-ledger   # 顺带刷新护栏基线
 *
 * 注意：台账口径会**剔掉注释、console.* 与 throw new Error 的中文**——这三类不进 UI。
 * 护栏基线必须和护栏测试用同一口径，否则永远对不上。
 */

import { readFileSync, readdirSync, statSync, writeFileSync, mkdirSync } from "node:fs";
import { join, resolve, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { countUiChineseLines } from "../frontend/src/i18n/uiChineseScan.ts";
import { isOutOfI18nScope } from "../frontend/src/i18n/i18nScope.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SRC = join(root, "frontend", "src");
const OUT = join(root, "docs", "i18n-audit.csv");

const CJK = /[\u3400-\u9fff]/u;
const CJK_GLOBAL = /[\u3400-\u9fff]/gu;
const SKIP_DIRS = new Set(["node_modules", "dist", "__tests__", "locales"]);

/** 访客（未登录）能看到的入口，最伤完成度，排在前面。 */
const GUEST_VISIBLE = /(Share|Public|Login|Auth|TwoFactor|Invite|UpdateNotifier)/i;
/** 后端错误文案链路（批次 III）。 */
const ERROR_CHAIN = /(httpError|errorMessages|api\.impl)/;
/** 核心工作区（批次 IV）。 */
const CORE_WORKSPACE = /(components\/sidebar\/|components\/settings\/|PluginsWorkspace|PmWorkspace|NotebookShareDialog|KnowledgeTree)/;

function walk(dir, acc = []) {
  for (const entry of readdirSync(dir)) {
    if (SKIP_DIRS.has(entry)) continue;
    const abs = join(dir, entry);
    if (statSync(abs).isDirectory()) {
      walk(abs, acc);
      continue;
    }
    if (!/\.(ts|tsx)$/.test(entry)) continue;
    if (/\.test\.(ts|tsx)$/.test(entry)) continue;
    if (entry.endsWith("Translations.ts")) continue;
    acc.push(abs);
  }
  return acc;
}

function stripComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

const MODULE_TABLE = /^(?:export )?const [A-Z][A-Z0-9_]*\s*(?::[^=]+)?=\s*[[{]/;

function analyse(abs) {
  const rel = relative(join(root, "frontend"), abs).replaceAll("\\", "/");
  const source = stripComments(readFileSync(abs, "utf8"));
  // 开发者内部字符串不是 UI：console 日志与 throw 的错误消息按 C 类放过
  const uiLines = source
    .split("\n")
    .filter((line) => !/^\s*console\./.test(line) && !/\bthrow\s+new\s+\w*Error\b/.test(line));
  const lines = uiLines;
  const chineseLines = lines.filter((line) => CJK.test(line)).length;
  if (chineseLines === 0) return null;

  const cjkChars = (source.match(CJK_GLOBAL) ?? []).length;
  // 真正会上屏的中文（AST 判定），与护栏基线同一判据
  const uiChineseLines = countUiChineseLines(abs, readFileSync(abs, "utf8"));
  const hasI18n = /useTranslation|\bi18n\.|\bt\(/.test(source);
  const defaultValues = lines.filter((line) => {
    const at = line.indexOf("defaultValue");
    return at >= 0 && CJK.test(line.slice(at));
  }).length;
  const moduleTables = lines.filter((line, index) =>
    MODULE_TABLE.test(line) && CJK.test(lines.slice(index, index + 8).join("\n")),
  ).length;

  const guestVisible = GUEST_VISIBLE.test(rel);
  let batch = "V";
  // 移动端本期不做（产品边界）：单独标 OUT，避免被后续批次当成任务
  if (isOutOfI18nScope(rel)) batch = "OUT";
  else if (guestVisible) batch = "II";
  else if (ERROR_CHAIN.test(rel)) batch = "III";
  else if (CORE_WORKSPACE.test(rel)) batch = "IV";

  return {
    file: rel.replace(/^src\//, ""),
    chineseLines,
    uiChineseLines,
    cjkChars,
    totalLines: lines.length,
    hasI18n: hasI18n ? "yes" : "no",
    mixed: hasI18n ? "mixed" : "pure",
    chineseDefaultValues: defaultValues,
    moduleLevelTables: moduleTables,
    guestVisible: guestVisible ? "yes" : "no",
    batch,
  };
}

const rows = walk(SRC)
  .map(analyse)
  .filter(Boolean)
  .sort((a, b) => (a.batch === b.batch ? b.uiChineseLines - a.uiChineseLines : a.batch.localeCompare(b.batch)));

const header = [
  "batch",
  "file",
  "chinese_lines",
  "ui_chinese_lines",
  "cjk_chars",
  "total_lines",
  "has_i18n",
  "kind",
  "chinese_default_values",
  "module_level_tables",
  "guest_visible",
];
const csv = [
  header.join(","),
  ...rows.map((row) =>
    [
      row.batch,
      row.file,
      row.chineseLines,
      row.uiChineseLines,
      row.cjkChars,
      row.totalLines,
      row.hasI18n,
      row.mixed,
      row.chineseDefaultValues,
      row.moduleLevelTables,
      row.guestVisible,
    ].join(","),
  ),
].join("\n");

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, `${csv}\n`, "utf8");

// 护栏基线：只有"确实还有中文 UI"的文件才进基线；已清完的文件不在里面，
// 一旦有人再往这些文件写中文，测试会以「不在基线里」直接失败。
if (process.argv.includes("--write-ledger")) {
  const ledger = Object.fromEntries(
    rows
      .filter((row) => row.chineseLines > 0)
      .map((row) => [row.file, row.chineseLines])
      .sort(([a], [b]) => a.localeCompare(b)),
  );
  const ledgerPath = join(root, "frontend", "src", "i18n", "legacyHardcodedUi.json");
  writeFileSync(ledgerPath, `${JSON.stringify(ledger, null, 2)}\n`, "utf8");
  console.log(`护栏基线已更新 ${relative(root, ledgerPath)}（${Object.keys(ledger).length} 个文件）`);
}

const byBatch = rows.reduce((acc, row) => {
  const slot = (acc[row.batch] ??= { files: 0, lines: 0 });
  slot.files += 1;
  slot.lines += row.uiChineseLines;
  return acc;
}, {});
const mixedCount = rows.filter((row) => row.mixed === "mixed").length;
const pureCount = rows.length - mixedCount;
const dvTotal = rows.reduce((n, row) => n + row.chineseDefaultValues, 0);
const tableTotal = rows.reduce((n, row) => n + row.moduleLevelTables, 0);

console.log(`台账已写入 ${relative(root, OUT)}`);
console.log(`含中文文件 ${rows.length} 个（纯硬编码 ${pureCount} / 混血 ${mixedCount}），共 ${rows.reduce((n, r) => n + r.chineseLines, 0)} 行`);
console.log(`其中会显示在界面上的：${rows.reduce((n, r) => n + r.uiChineseLines, 0)} 行（护栏口径）`);
console.log(`中文 defaultValue ${dvTotal} 处；模块级中文常量表 ${tableTotal} 处`);
for (const batch of Object.keys(byBatch).sort()) {
  const slot = byBatch[batch];
  console.log(`  批次 ${batch}: ${slot.files} 文件 / ${slot.lines} 行`);
}
