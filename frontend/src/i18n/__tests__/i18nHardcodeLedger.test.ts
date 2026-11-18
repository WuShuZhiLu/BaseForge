import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * 「不许新增中文 UI 硬编码」护栏（I18N-GOVERNANCE 批次 I）。
 *
 * 判据：文件 → 当前 UI 中文行数。**不在基线里的文件必须是 0 行**，
 * 在基线里的文件不得超过记录值。所以：
 *   - 新建组件写中文 UI → 直接红（这是本条护栏存在的唯一理由）；
 *   - 老文件继续堆中文 → 超基线，红；
 *   - 清掉一些 → 允许（基线在每批次收尾用 `npm run i18n:ledger` 收紧）。
 *
 * 口径必须和 `scripts/i18n-audit.mjs` 一致，否则基线永远对不上：
 *   剥块注释与整行 `//` 注释；放过 `console.*` 与 `throw new Error(...)`（C 类，
 *   不进 UI）；放过整个 `src/i18n/`（译文资源本来就该是中文）。
 *
 * 基线不是"白名单"：它记录的是**存量欠账**，每批次只能变小。改基线必须是一次
 * 可审阅的 diff（`npm run i18n:ledger`），不要手改单个数字来绕过。
 */

const CJK = /[\u3400-\u9fff]/u;
const SKIP_DIRS = new Set(["__tests__", "node_modules", "dist", "locales"]);

/** UI 中文行数：剥注释、剔 console 与 throw 之后，仍含中文的行数。 */
function uiChineseLines(source: string): number {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .split("\n")
    .filter((line) => !/^\s*console\./.test(line) && !/\bthrow\s+new\s+\w*Error\b/.test(line))
    .filter((line) => CJK.test(line)).length;
}

function sourceFiles(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (SKIP_DIRS.has(entry)) continue;
    // 译文资源与补丁：中文是数据，不是硬编码
    if (entry === "i18n") continue;
    const abs = join(dir, entry);
    if (statSync(abs).isDirectory()) {
      sourceFiles(abs, acc);
      continue;
    }
    if (!/\.(ts|tsx)$/.test(entry) || /\.test\.(ts|tsx)$/.test(entry)) continue;
    acc.push(abs);
  }
  return acc;
}

const root = process.cwd();
const ledger = JSON.parse(
  readFileSync(join(root, "src/i18n/legacyHardcodedUi.json"), "utf8"),
) as Record<string, number>;

const rows = sourceFiles(join(root, "src")).map((abs) => ({
  file: abs.slice(root.length + 1).replaceAll("\\", "/").replace(/^src\//, ""),
  chineseLines: uiChineseLines(readFileSync(abs, "utf8")),
}));

describe("i18n 硬编码护栏：文件级基线", () => {
  it("基线之外的文件不得含中文 UI 文案", () => {
    const offenders = rows
      .filter((row) => row.chineseLines > 0 && ledger[row.file] === undefined)
      .sort((a, b) => b.chineseLines - a.chineseLines);

    const preview = offenders
      .slice(0, 10)
      .map((row) => `  ${row.file}  ${row.chineseLines} 行`)
      .join("\n");
    expect(
      offenders.length,
      `有 ${offenders.length} 个文件在基线之外却含中文 UI 文案（新代码必须走 t()）：\n${preview}\n` +
        `正确做法：文案写成 t("domain.key")，并在 src/i18n/ 的补丁文件里同时补中英两份。\n` +
        `如果确认是误报（例如第三方数据），先把它加进 docs/i18n-audit.csv 的评估，不要直接扩基线。`,
    ).toBe(0);
  });

  it("基线内的文件只能减少，不能增加", () => {
    const regressed = rows
      .filter((row) => ledger[row.file] !== undefined && row.chineseLines > ledger[row.file])
      .sort((a, b) => b.chineseLines - ledger[b.file] - (a.chineseLines - ledger[a.file]))
      .map((row) => `  ${row.file}  ${ledger[row.file]} → ${row.chineseLines} 行`);

    expect(
      regressed.length,
      `有 ${regressed.length} 个文件的中文 UI 文案比基线更多：\n${regressed.slice(0, 10).join("\n")}\n` +
        `要么把新增文案接上 t()，要么在批次收尾时用 \`npm run i18n:ledger\` 重新生成基线（只允许变小）。`,
    ).toBe(0);
  });

  it("基线总量持续下降（防止为了过测试把基线做大）", () => {
    const currentTotal = rows.reduce((sum, row) => sum + row.chineseLines, 0);
    const ledgerTotal = Object.values(ledger).reduce((sum, value) => sum + value, 0);
    expect(currentTotal).toBeLessThanOrEqual(ledgerTotal);
  });
});
