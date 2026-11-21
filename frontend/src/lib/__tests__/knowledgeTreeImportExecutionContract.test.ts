import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

function source(relativeUrl: string) {
  return readFileSync(new URL(relativeUrl, import.meta.url), "utf8");
}

/** Drop block and line comments so the no-new-Chinese rule ignores historical comments. */
function withoutComments(raw: string) {
  return raw.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
}

const importSource = source("../../components/knowledgeTreeImport.ts");
const extrasSource = source("../../components/knowledgeTreeCreateExtras.ts");

describe("knowledge tree import execution contract", () => {
  it("exports the single dispatcher and the notebook resolver", () => {
    expect(importSource).toContain(
      "export async function resolvePhysicalNotebookId(",
    );
    expect(importSource).toContain(
      "export async function importContentIntoKnowledgeTree(",
    );
  });

  it("routes all seven non-Yuque formats through the dispatcher", () => {
    const dispatcherStart = importSource.indexOf(
      "export async function importContentIntoKnowledgeTree(",
    );
    expect(dispatcherStart).toBeGreaterThan(-1);
    const dispatcherBody = importSource.slice(dispatcherStart);

    const formats = [
      "importMarkdownIntoKnowledgeTree",
      "importMarkdownZipIntoKnowledgeTree",
      "importWordIntoKnowledgeTree",
      "importWordOriginalIntoKnowledgeTree",
      "importExcelIntoKnowledgeTree",
      "importPdfIntoKnowledgeTree",
      "importWeChatArticleIntoKnowledgeTree",
    ];
    const calls = formats.flatMap((name) =>
      [...importSource.matchAll(new RegExp(`await ${name}\\(`, "g"))].map((match) => ({
        name,
        index: match.index ?? -1,
      })),
    );

    // Exactly one dispatch call per format, and every one of them sits in the dispatcher.
    expect(calls).toHaveLength(7);
    for (const call of calls) {
      expect(call.index).toBeGreaterThan(dispatcherStart);
      expect(dispatcherBody).toContain(`await ${call.name}(options)`);
    }
  });

  it("keeps the excel branch returning a sheet id only", () => {
    expect(importSource).toContain(
      "return { id: sheetNoteId } as unknown as LoadedNote;",
    );
  });

  it("exports the reusable create helpers", () => {
    expect(extrasSource).toContain(
      "export async function createKnowledgeBaseInKnowledgeTree(",
    );
    expect(extrasSource).toContain(
      "export async function createNoteFromTemplateInKnowledgeTree(",
    );
    expect(extrasSource).toContain('"knowledge-base-created-from-menu"');
    expect(extrasSource).toContain('"note-created-from-template"');
    expect(extrasSource).toContain("revealCreatedKnowledgeTreeNote(parentId, created.node.id)");
  });

  it("adds no hard-coded Chinese text to either module", () => {
    for (const raw of [importSource, extrasSource]) {
      expect(withoutComments(raw)).not.toMatch(/[\u4e00-\u9fff]/);
    }
  });
});
