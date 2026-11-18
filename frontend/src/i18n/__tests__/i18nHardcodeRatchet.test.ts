import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * i18n 硬编码护栏（I18N-GOVERNANCE 批次 I）。
 *
 * 这里护的是**存量不再变多**，不是"存量已经清完"：两条预算按当前实测值锁定，
 * 清一批就下调一批；只增不减即失败。
 *
 * 为什么用预算而不是直接禁止：
 *   - 中文 defaultValue 现存 386 处（52 个文件），一刀切会让整条 CI 直接红掉，
 *     谁都不会去修 386 处，护栏等于被关掉；
 *   - 预算式护栏能立刻拦住"新增中文 defaultValue / 新增模块级中文常量表"这两个
 *     最常见的复发动作，同时允许批次 II–V 逐步把预算打到 0。
 *
 * 预算降下来之后不要忘了改这两个常量——它们是唯一允许放大的地方，
 * 改大等于自己把护栏拆了，commit 里必须写清理由。
 */

/** 当前实测：中文 `defaultValue` 处数（见 scripts/i18n-audit.mjs 台账）。 */
const CHINESE_DEFAULT_VALUE_BUDGET = 383;

/** 当前实测：模块级中文常量表数量（`const XXX = [...]` 里写死中文 label）。 */
const MODULE_LEVEL_CHINESE_TABLE_BUDGET = 96;

const CJK = /[\u3400-\u9fff]/u;
const SKIP_DIRS = new Set(["__tests__", "node_modules", "dist", "locales"]);

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
}

function sourceFiles(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (SKIP_DIRS.has(entry)) continue;
    const abs = join(dir, entry);
    if (statSync(abs).isDirectory()) {
      sourceFiles(abs, acc);
      continue;
    }
    if (!/\.(ts|tsx)$/.test(entry)) continue;
    if (/\.test\.(ts|tsx)$/.test(entry)) continue;
    // 译文资源本身就该是中文，不参与扫描
    if (entry.endsWith("Translations.ts")) continue;
    acc.push(abs);
  }
  return acc;
}

const files = sourceFiles(join(process.cwd(), "src"));

describe("i18n 硬编码护栏：中文 defaultValue", () => {
  it("中文 defaultValue 不超过预算（不许新增）", () => {
    const offenders: Array<{ file: string; line: number; text: string }> = [];
    for (const file of files) {
      const lines = stripComments(readFileSync(file, "utf8")).split("\n");
      lines.forEach((line, index) => {
        const at = line.indexOf("defaultValue");
        if (at < 0) return;
        // 只看 defaultValue 之后同一行：跨行的 defaultValue 极少，且会被下一条兜住
        if (CJK.test(line.slice(at))) {
          offenders.push({ file: file.slice(process.cwd().length + 1), line: index + 1, text: line.trim().slice(0, 120) });
        }
      });
    }

    const preview = offenders
      .slice(0, 10)
      .map((item) => `  ${item.file}:${item.line}  ${item.text}`)
      .join("\n");
    expect(
      offenders.length,
      `中文 defaultValue 超预算：${offenders.length} > ${CHINESE_DEFAULT_VALUE_BUDGET}。\n` +
        `正确写法是 t("key")——key 必须在中英两份资源里都存在；中文 defaultValue 会让英文用户读到中文，\n` +
        `而「t() key 必须定义」那条断言对它无效（有 defaultValue 时 t() 永不返回 key）。\n` +
        `前 10 处：\n${preview}`,
    ).toBeLessThanOrEqual(CHINESE_DEFAULT_VALUE_BUDGET);
  });
});

describe("i18n 硬编码护栏：模块级中文常量表", () => {
  it("顶层常量表里的中文 label 不超过预算（不许新增）", () => {
    // 这类常量在模块加载时只求值一次：组件即使 useTranslation，切语言也不会重算。
    // 用户看到的"明明接了 i18n 还是不切换"，主要就是它。正确写法是常量存 key。
    const tableStart = /^(?:export )?const [A-Z][A-Z0-9_]*\s*(?::[^=]+)?=\s*[[{]/;
    const offenders: Array<{ file: string; line: number }> = [];

    for (const file of files) {
      const lines = stripComments(readFileSync(file, "utf8")).split("\n");
      lines.forEach((line, index) => {
        if (!tableStart.test(line)) return;
        const block = lines.slice(index, index + 8).join("\n");
        if (CJK.test(block)) {
          offenders.push({ file: file.slice(process.cwd().length + 1), line: index + 1 });
        }
      });
    }

    const preview = offenders
      .slice(0, 10)
      .map((item) => `  ${item.file}:${item.line}`)
      .join("\n");
    expect(
      offenders.length,
      `模块级中文常量表超预算：${offenders.length} > ${MODULE_LEVEL_CHINESE_TABLE_BUDGET}。\n` +
        `常量表请存 i18n key（labelKey: "knowledgeTree.newFolder"），渲染处 t(item.labelKey)；\n` +
        `不要在模块顶层写已翻译字符串，也不要在顶层调 i18n.t()（同样不会随语言重算）。\n` +
        `前 10 处：\n${preview}`,
    ).toBeLessThanOrEqual(MODULE_LEVEL_CHINESE_TABLE_BUDGET);
  });
});
