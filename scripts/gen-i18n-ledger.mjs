#!/usr/bin/env node
/**
 * 生成/刷新 i18n 护栏基线：只统计「会显示在界面上的中文」。
 *
 * 判据在 frontend/src/i18n/uiChineseScan.ts（AST 级），这里只负责遍历与落盘，
 * 保证台账脚本和护栏测试用的是同一份实现，不会出现"两套口径各说各话"。
 *
 * 用法：cd frontend && npm run i18n:ledger
 */

import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { countUiChineseLines } from "../frontend/src/i18n/uiChineseScan.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SRC = join(root, "frontend", "src");
const LEDGER = join(SRC, "i18n", "legacyHardcodedUi.json");

const SKIP_DIRS = new Set(["__tests__", "node_modules", "dist", "locales", "i18n"]);

function walk(dir, acc = []) {
  for (const entry of readdirSync(dir)) {
    if (SKIP_DIRS.has(entry)) continue;
    const abs = join(dir, entry);
    if (statSync(abs).isDirectory()) {
      walk(abs, acc);
      continue;
    }
    if (!/\.(ts|tsx)$/.test(entry) || /\.test\.(ts|tsx)$/.test(entry)) continue;
    acc.push(abs);
  }
  return acc;
}

const ledger = {};
for (const abs of walk(SRC)) {
  const rel = abs.slice(SRC.length + 1).replaceAll("\\", "/");
  const count = countUiChineseLines(abs, readFileSync(abs, "utf8"));
  if (count > 0) ledger[rel] = count;
}

const sorted = Object.fromEntries(Object.entries(ledger).sort(([a], [b]) => a.localeCompare(b)));
writeFileSync(LEDGER, `${JSON.stringify(sorted, null, 2)}\n`, "utf8");

const total = Object.values(sorted).reduce((sum, n) => sum + n, 0);
console.log(`护栏基线已更新：${Object.keys(sorted).length} 个文件 / ${total} 行 UI 中文`);
const top = Object.entries(sorted).sort(([, a], [, b]) => b - a).slice(0, 10);
for (const [file, count] of top) console.log(`  ${String(count).padStart(4)}  ${file}`);
