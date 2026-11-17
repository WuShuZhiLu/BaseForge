import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import {
  containsEncryptedBlockMarker,
  isEncryptedNoteFormat,
} from "@/lib/encryptedNotes/noteDocument";
import { isProtectedNotePayload } from "@/lib/encryptedNotes/blockDocument";

/**
 * 加密判定「单一入口」护栏（DESIGN-AUDIT 2.6 收敛）。
 *
 * 与后端 backend/tests/encrypted-detection-single-entry.test.ts 一一对应：
 * 前端同样不允许在调用处手写 `startsWith("encrypted-")` 或抄标记正则。
 * 复制出去的每一份，都是将来把「从内容猜」换成「结构化标志位」时要逐个排查的
 * 地雷 —— 漏一个就是明文被当密文写坏，或者密文被当正文改写。
 *
 * 允许的例外（不在管辖内）：
 * - SQL 片段里的 `LIKE 'encrypted-%'`（nativeStorageGuards 等，SQLite 触发器只能用 SQL）；
 * - 与具体协议版本的**精确**比较（`=== "encrypted-note-v1"`），那是在锁版本而不是猜状态；
 * - 定义判据的模块本身。
 */

const SRC = path.resolve(__dirname, "../../");

/** 判据实现所在地：只有这里可以出现前缀判断与标记正则。 */
const HOME_FILES = [path.join(SRC, "lib/encryptedNotes/noteDocument.ts")];

function collectSource(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === "__tests__") continue;
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) collectSource(full, out);
    else if (/\.tsx?$/.test(entry) && !/\.test\.tsx?$/.test(entry)) out.push(full);
  }
  return out;
}

/** 剥掉块注释与整行注释，避免注释里举例时误报。 */
function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .filter((line) => !/^\s*\/\//.test(line))
    .join("\n");
}

function scan(pattern: RegExp): string[] {
  const hits: string[] = [];
  for (const file of collectSource(SRC)) {
    if (HOME_FILES.includes(file)) continue;
    const lines = stripComments(readFileSync(file, "utf8")).split("\n");
    lines.forEach((line, index) => {
      if (pattern.test(line)) {
        hits.push(`${path.relative(SRC, file).replace(/\\/g, "/")}:${index + 1}  ${line.trim()}`);
      }
    });
  }
  return hits;
}

describe("加密判定的单一入口", () => {
  it("标记正则只出现在 noteDocument.ts", () => {
    const hits = scan(/-encrypted\/i/);
    expect(hits, `改用 containsEncryptedBlockMarker()：\n${hits.join("\n")}`).toEqual([]);
  });

  it("contentFormat 前缀判断只出现在 noteDocument.ts", () => {
    const hits = scan(/startsWith\(\s*["']encrypted-["']\s*\)/);
    expect(hits, `改用 isEncryptedNoteFormat()：\n${hits.join("\n")}`).toEqual([]);
  });

  it("三个判据的语义与边界", () => {
    expect(isEncryptedNoteFormat("encrypted-note-v1")).toBe(true);
    expect(isEncryptedNoteFormat("encrypted-note-v2")).toBe(true);
    expect(isEncryptedNoteFormat("encrypted-history-v2")).toBe(true);
    expect(isEncryptedNoteFormat("tiptap-json")).toBe(false);
    // 前缀判断区分大小写：格式值由服务端写入，不做模糊匹配。
    expect(isEncryptedNoteFormat("ENCRYPTED-NOTE-V1")).toBe(false);
    expect(isEncryptedNoteFormat(null)).toBe(false);

    // 两个历史命名都认，大小写不敏感。
    expect(containsEncryptedBlockMarker("```nowen-encrypted-v1\n{}")).toBe(true);
    expect(containsEncryptedBlockMarker("```baseforge-encrypted-v1\n{}")).toBe(true);
    expect(containsEncryptedBlockMarker("NOWEN-ENCRYPTED")).toBe(true);
    expect(containsEncryptedBlockMarker("nowen 与 encrypted 分开出现")).toBe(false);
    expect(containsEncryptedBlockMarker(undefined)).toBe(false);

    expect(isProtectedNotePayload({ contentFormat: "encrypted-note-v1", content: "{}" })).toBe(true);
    expect(
      isProtectedNotePayload({ contentFormat: "markdown", content: "正文\n```nowen-encrypted-v1\nnot-json\n```" }),
    ).toBe(true);
    expect(
      isProtectedNotePayload({
        contentFormat: "tiptap-json",
        content: JSON.stringify({
          type: "doc",
          content: [{ type: "paragraph", content: [{ type: "text", text: "hello" }] }],
        }),
      }),
    ).toBe(false);
    expect(isProtectedNotePayload(null)).toBe(false);
  });
});
