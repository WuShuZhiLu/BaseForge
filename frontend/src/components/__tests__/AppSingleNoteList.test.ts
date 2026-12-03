import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// 主区已拆到 NoteWorkspacePane（DESIGN-AUDIT 2.1 S4），"只有一个 NoteList 实例"
// 这条不变式跟着实现搬过去。
const appSource = readFileSync(path.resolve(__dirname, "../NoteWorkspacePane.tsx"), "utf8");

describe("note list mounting (NoteWorkspacePane)", () => {
  it("mounts a single responsive NoteList so one refresh produces one list request", () => {
    const noteListInstances = appSource.match(/<NoteList\s*\/>/g) || [];
    expect(noteListInstances).toHaveLength(1);
  });
});
