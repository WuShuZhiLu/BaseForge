#!/usr/bin/env node
/**
 * 「这条中文是哪来的？」定位器。
 *
 * 用法（在 frontend 下）：
 *   npm run i18n:where -- "分享范围"
 *   npm run i18n:where -- "已收藏" --locale      # 只在译文资源里找 key
 *   npm run i18n:where -- "Scope" --key share   # 按 key 片段找
 *
 * 它做三件事：
 *   1. 在源码里找这串中文出现在哪个文件哪一行（= 还没 i18n 的硬编码）；
 *   2. 在 zh-CN 资源里找哪个 key 的值包含它（= 已接 i18n，问题可能在英文缺译或渲染处）；
 *   3. 对命中的 key 打印英文值，方便判断是"缺英文"还是"英文没生效"。
 *
 * 这样界面上看到一处中文，复制过来一查就知道是 A 类硬编码、缺译、还是数据本身。
 */

import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SRC = join(root, "frontend", "src");

const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith("--")));
const terms = args.filter((a) => !a.startsWith("--"));
const term = terms[0];

if (!term) {
  console.error("用法: npm run i18n:where -- \"要查的中文或 key 片段\" [--locale] [--key]");
  process.exit(1);
}

const onlyLocale = flags.has("--locale");
const keyMode = flags.has("--key");
const CJK = /[\u3400-\u9fff]/u;

function walk(dir, acc = []) {
  for (const entry of readdirSync(dir)) {
    if (["node_modules", "dist", "__tests__", "locales"].includes(entry)) continue;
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

function flatten(node, prefix = "", out = []) {
  for (const [key, value] of Object.entries(node)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === "object") flatten(value, path, out);
    else out.push([path, String(value)]);
  }
  return out;
}

const zh = flatten(JSON.parse(readFileSync(join(SRC, "i18n/locales/zh-CN.json"), "utf8")));
const en = new Map(flatten(JSON.parse(readFileSync(join(SRC, "i18n/locales/en.json"), "utf8"))));

let hits = 0;

if (!onlyLocale) {
  console.log(`\n【源码】含「${term}」的位置（还没接 i18n 的硬编码）`);
  for (const abs of walk(SRC)) {
    const rel = relative(join(root, "frontend"), abs).replaceAll("\\", "/");
    if (rel.startsWith("src/i18n/")) continue;
    const lines = readFileSync(abs, "utf8").split("\n");
    lines.forEach((line, index) => {
      const matched = keyMode ? line.includes(term) : line.includes(term);
      if (!matched) return;
      // 纯注释行不算欠账，但标出来，避免误导
      const trimmed = line.trim();
      const isComment = trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*");
      console.log(`  ${rel}:${index + 1}${isComment ? "（注释）" : ""}  ${trimmed.slice(0, 110)}`);
      hits += 1;
    });
  }
  if (!hits) console.log("  （无）");
}

console.log(`\n【译文资源】值里包含「${term}」的 key`);
let localeHits = 0;
for (const [path, value] of zh) {
  const matched = keyMode ? path.includes(term) : value.includes(term);
  if (!matched) continue;
  const english = en.get(path);
  const marker = english === undefined ? "❌ 英文缺失" : CJK.test(english) ? "⚠️ 英文里还有中文" : "✅";
  console.log(`  ${path}  ${marker}\n    zh: ${value.slice(0, 100)}\n    en: ${String(english ?? "—").slice(0, 100)}`);
  localeHits += 1;
}
if (!localeHits) console.log("  （无）");

console.log(
  `\n结论提示：源码有命中 = 硬编码（A 类，需接 t()）；只有资源命中 = 已接 i18n，` +
  `若英文界面仍显示中文，看 English 那一行是「缺失」还是「含中文」，或渲染处仍在用 zh 常量。`,
);
process.exit(hits + localeHits === 0 ? 2 : 0);
