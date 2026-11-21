import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  containsEncryptedBlockMarker,
  isEncryptedNoteFormat,
  isProtectedNotePayload,
} from "../src/lib/encryptedNotes";

/**
 * 加密判定「单一入口」护栏（DESIGN-AUDIT 2.6 收敛）。
 *
 * 背景：加密保护靠"内容长什么样"来识别 —— 整篇加密看 `contentFormat` 前缀，
 * 分块加密看围栏语言标记。这套识别逻辑一旦被复制到调用处，就会变成一堆互不
 * 一致的副本：
 *
 *   - `yjs.ts` 的三处判据只写了 `/nowen-encrypted/i`，漏掉了 v0.2.0 改名窗口的
 *     `baseforge-encrypted-*`。结果是 baseforge 围栏的密文可以被塞进协作 Y.Text；
 *   - `shares.ts` 写的是 `/^encrypted-note/`，只挡 v1，`encrypted-history-v2`
 *     之类的版本格式会被放过去，复制出来的新笔记必然打不开（objectId 不匹配）。
 *
 * 所以这里把「只允许从 lib/encryptedNotes.ts 调用」写成可执行的约束，而不是靠
 * 代码评审记得住。
 *
 * 允许例外的三类写法（不在此测试的管辖内）：
 *  - SQL 里的 `LIKE 'encrypted-%'`：数据库触发器只能用 SQL 表达，没法调 TS 函数；
 *  - `contentFormat === "encrypted-note-v1"` 这类**精确**比较：它不是在猜"是不是
 *    加密"，而是在锁定具体协议版本；
 *  - 本测试文件自己。
 */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = path.join(ROOT, "src");
/** 唯一允许出现判据实现在这里。 */
const HOME = path.join(SRC, "lib", "encryptedNotes.ts");

/** 递归收集 src 下的 .ts（跳过测试文件）。 */
function collectTs(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name === "__tests__") continue;
      collectTs(full, out);
    } else if (/\.ts$/.test(entry.name) && !/\.test\.ts$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

/** 剥掉整行注释和块注释，避免注释里举例时误报。 */
function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .filter((line) => !/^\s*\/\//.test(line))
    .join("\n");
}

interface Hit {
  file: string;
  line: number;
  text: string;
}

function scan(pattern: RegExp, allow?: (file: string) => boolean): Hit[] {
  const hits: Hit[] = [];
  for (const file of collectTs(SRC)) {
    if (file === HOME) continue;
    if (allow?.(file)) continue;
    const lines = stripComments(fs.readFileSync(file, "utf8")).split("\n");
    lines.forEach((line, index) => {
      if (pattern.test(line)) {
        hits.push({
          file: path.relative(ROOT, file).replace(/\\/g, "/"),
          line: index + 1,
          text: line.trim(),
        });
      }
    });
  }
  return hits;
}

const report = (hits: Hit[]) =>
  hits.map((hit) => `  ${hit.file}:${hit.line}  ${hit.text}`).join("\n");

test("标记正则不得出现在 lib/encryptedNotes.ts 之外", () => {
  // `-encrypted/i` 只会出现在正则字面量里；SQL 里的 'nowen-encrypted' 带引号，不会命中。
  const hits = scan(/-encrypted\/i/);
  assert.deepEqual(
    hits,
    [],
    "检测到复制出去的加密标记正则：\n" +
      report(hits) +
      "\n改用 lib/encryptedNotes.ts 的 containsEncryptedBlockMarker()。",
  );
});

test("contentFormat 前缀判断不得在模块外手写", () => {
  const hits = scan(/startsWith\(\s*["']encrypted-["']\s*\)/);
  assert.deepEqual(
    hits,
    [],
    "检测到手写的 contentFormat 前缀判断：\n" +
      report(hits) +
      "\n改用 isEncryptedNoteFormat()。",
  );
});

test("isProtectedNotePayload 是协作/同步准入的唯一判据", () => {
  // 准入层（协作房间、冲突合并、写保护）必须用复合判据，不能只用前缀判断 ——
  // 只看 contentFormat 会漏掉"普通笔记里嵌了加密块"这种最常见的情况。
  const source = stripComments(fs.readFileSync(path.join(SRC, "lib", "encryptedBlockWrites.ts"), "utf8"));
  assert.match(
    source,
    /isProtectedNotePayload\(note\)/,
    "assertEncryptedBlockCollaborationAllowed 必须用 isProtectedNotePayload 判断，" +
      "否则分块加密的笔记会被允许进入协作。",
  );
});

test("三个判据的语义与边界", () => {
  // 整篇加密：结构化前缀，两个版本都认，非字符串一律 false。
  assert.equal(isEncryptedNoteFormat("encrypted-note-v1"), true);
  assert.equal(isEncryptedNoteFormat("encrypted-note-v2"), true);
  assert.equal(isEncryptedNoteFormat("encrypted-history-v2"), true);
  assert.equal(isEncryptedNoteFormat("tiptap-json"), false);
  assert.equal(isEncryptedNoteFormat("ENCRYPTED-NOTE-V1"), false, "前缀判断区分大小写，格式值由服务端写入，不做模糊匹配");
  assert.equal(isEncryptedNoteFormat(null), false);
  assert.equal(isEncryptedNoteFormat(undefined), false);

  // 标记嗅探：两个历史命名都认，大小写不敏感，非字符串一律 false。
  assert.equal(containsEncryptedBlockMarker("```nowen-encrypted-v1\n{}"), true);
  assert.equal(containsEncryptedBlockMarker("```baseforge-encrypted-v1\n{}"), true);
  assert.equal(containsEncryptedBlockMarker("```NOWEN-ENCRYPTED-V1\n{}"), true);
  assert.equal(containsEncryptedBlockMarker("普通正文 nowen 与 encrypted 分开出现"), false);
  assert.equal(containsEncryptedBlockMarker(null), false);

  // 复合判据：整篇 / 分块 / 都不是。
  assert.equal(isProtectedNotePayload({ contentFormat: "encrypted-note-v1", content: "{}" }), true);
  assert.equal(
    isProtectedNotePayload({ contentFormat: "markdown", content: "正文\n```nowen-encrypted-v1\nnot-json\n```" }),
    true,
    "结构解析失败（密文损坏）时必须由标记嗅探兜底，否则损坏的密文会被当普通文本改写",
  );
  assert.equal(
    isProtectedNotePayload({
      contentFormat: "tiptap-json",
      content: JSON.stringify({
        type: "doc",
        content: [
          { type: "paragraph", content: [{ type: "text", text: "hello" }] },
        ],
      }),
    }),
    false,
  );
  assert.equal(isProtectedNotePayload(null), false);
});
