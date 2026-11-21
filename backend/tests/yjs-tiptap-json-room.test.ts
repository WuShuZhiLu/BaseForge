import assert from "node:assert/strict";
import test from "node:test";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import * as Y from "yjs";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "baseforge-yjs-rich-"));
process.env.DB_PATH = path.join(tmpDir, "test.db");

import { getDb } from "../src/db/schema";
import { yDestroyDoc, yJoin } from "../src/services/yjs";

const USER_ID = "user-yjs-rich";
const NOTEBOOK_ID = "notebook-yjs-rich";
const NOTE_ID = "note-yjs-rich";

const RICH_DOC = {
  type: "doc",
  content: [
    { type: "paragraph", content: [{ type: "text", text: "富文本正文" }] },
  ],
};

function resetDb(contentFormat: "markdown" | "tiptap-json", content: string) {
  try { yDestroyDoc(NOTE_ID); } catch { /* room may not exist */ }
  const db = getDb();
  db.prepare("DELETE FROM note_versions").run();
  db.prepare("DELETE FROM yjs_operation_receipts").run();
  db.prepare("DELETE FROM note_yupdates").run();
  db.prepare("DELETE FROM note_ysnapshots").run();
  db.prepare("DELETE FROM notes").run();
  db.prepare("DELETE FROM notebooks").run();
  db.prepare("DELETE FROM users").run();

  db.prepare("INSERT INTO users (id, username, passwordHash) VALUES (?, ?, ?)")
    .run(USER_ID, USER_ID, "hash");
  db.prepare("INSERT INTO notebooks (id, userId, name) VALUES (?, ?, ?)")
    .run(NOTEBOOK_ID, USER_ID, "Notebook");
  db.prepare(
    `INSERT INTO notes (id, userId, notebookId, title, content, contentText, contentFormat)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(NOTE_ID, USER_ID, NOTEBOOK_ID, "Rich", content, "富文本正文", contentFormat);
}

/** 从服务端房间状态还原一个客户端 Y.Doc */
function joinRoom(): Y.Doc {
  const joined = yJoin(NOTE_ID, USER_ID);
  const doc = new Y.Doc();
  Y.applyUpdate(doc, new Uint8Array(Buffer.from(joined.stateBase64, "base64")));
  return doc;
}

test("tiptap-json room does not seed Y.Text with markdown or plain text", () => {
  resetDb("tiptap-json", JSON.stringify(RICH_DOC));

  const doc = joinRoom();
  // 服务端不应创建任何共享类型做播种（JSON→XmlFragment 需要前端 schema，
  // 降级成纯文本则会丢格式），播种完全交给客户端。
  assert.equal(doc.share.size, 0);
  doc.destroy();
});

test("tiptap-json room keeps client-seeded XmlFragment content across joins", () => {
  resetDb("tiptap-json", JSON.stringify(RICH_DOC));

  // 模拟客户端播种：把文档写进 XmlFragment("content")
  const client = joinRoom();
  const before = Y.encodeStateVector(client);
  client.getXmlFragment("content").insert(0, [new Y.XmlElement("paragraph")]);
  const update = Y.encodeStateAsUpdate(client, before);
  client.destroy();

  // 服务端接受更新（走与 ws 相同的入口语义：应用 update 到房间）
  const joined = yJoin(NOTE_ID, USER_ID);
  const server = new Y.Doc();
  Y.applyUpdate(server, new Uint8Array(Buffer.from(joined.stateBase64, "base64")));
  Y.applyUpdate(server, update);
  const fullState = Buffer.from(Y.encodeStateAsUpdate(server)).toString("base64");
  server.destroy();

  const reader = new Y.Doc();
  Y.applyUpdate(reader, new Uint8Array(Buffer.from(fullState, "base64")));
  // 房间里只有一个 "content" 共享类型，且是 XmlFragment（Y.Text 若被创建会在这里冲突抛错）
  assert.equal(reader.getXmlFragment("content").length, 1);
  reader.destroy();
});

test("markdown room still seeds Y.Text from note content", () => {
  resetDb("markdown", "# 标题\n\n正文段落");

  const doc = joinRoom();
  assert.match(doc.getText("content").toString(), /标题/);
  doc.destroy();
});
