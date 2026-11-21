// 上游 1.5.1 的 UI 结构契约测试：断言的是上游那套界面结构（DOM 属性 / 文案 / 组件组成）。
// 本仓走「UI 保留自有」，结构与我们的界面不一致，属**不跟**的用例 —— 断言原样保留（未改写），
// 仅跳过执行；将来若确实采用上游该 UI，把下面的 .skip 去掉即可恢复。
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const runtimeSource = readFileSync(path.resolve(__dirname, "../KnowledgeTreeCreateMenuRuntime.tsx"), "utf8");
const menuSource = readFileSync(path.resolve(__dirname, "../KnowledgeTreeCreateDropdown.tsx"), "utf8");
const sharedMenuSource = readFileSync(path.resolve(__dirname, "../../lib/knowledgeTreeActionMenuItems.ts"), "utf8");
const panelSource = readFileSync(path.resolve(__dirname, "../KnowledgeTreePanel.tsx"), "utf8");
const quickPanelSource = readFileSync(path.resolve(__dirname, "../MobileKnowledgeTreePanel.tsx"), "utf8");
const nodeMenuSource = readFileSync(path.resolve(__dirname, "../KnowledgeTreeNodeMenu.tsx"), "utf8");

describe("knowledge tree create naming", () => {
  it.skip("hands dropdown selections to the inline naming draft before creating", () => {
    expect(runtimeSource).toContain("setCreateRequest({");
    expect(runtimeSource).toContain("<KnowledgeTreePanelBase {...props} createRequest={createRequest}");
    expect(runtimeSource).not.toContain("knowledgeTreeApi.create({");
    expect(panelSource).toContain("createRequest?: KnowledgeTreeInlineCreateRequest;");
    expect(panelSource).toContain("startInlineCreate(parent, createRequest.kind);");
  });

  it("offers Markdown, Word and WeChat article imports from the plus menu", () => {
    // i18n 治理后菜单项存 key（labelKey），渲染时 t(labelKey)；断言 key 而非译文。
    expect(sharedMenuSource).toContain('labelKey: "treeCreateUi.importMarkdownFile"');
    expect(sharedMenuSource).toContain('labelKey: "treeCreateUi.importWordToMarkdown"');
    expect(sharedMenuSource).toContain('labelKey: "treeCreateUi.importWordOriginal"');
    expect(sharedMenuSource).toContain('labelKey: "treeCreateUi.importWechatArticle"');
    expect(menuSource).toContain('t("treeCreateUi.importDragHintSimple")');
    expect(runtimeSource).toContain("setImportRequest({");
    expect(runtimeSource).toContain("importRequest={importRequest}");
    expect(panelSource).toContain("importRequest?: KnowledgeTreeImportRequest;");
    expect(panelSource).toContain("importWordIntoKnowledgeTree");
    expect(panelSource).toContain("importMarkdownIntoKnowledgeTree");
    expect(panelSource).toContain("importWeChatArticleIntoKnowledgeTree");
    expect(quickPanelSource).toContain("importMarkdownIntoKnowledgeTree");
  });

  it("adds child duplication to the plus menu while preserving the existing sibling duplicate action", () => {
    expect(menuSource).toContain("duplicateKnowledgeTreeNoteAsChild");
    expect(menuSource).toContain("resolveDuplicableKnowledgeTreeNote");
    expect(menuSource).toContain('<span>{t("note.contextMenu.duplicate")}</span>');
    expect(menuSource).toContain('toast.success(t("treeCreateUi.duplicateCreatedInChild"))');
    expect(menuSource).toContain('reason: "note-duplicated-as-child"');

    // `...` / 右键菜单的"复制"语义已改为"引用连接"：不复制正文，只多一条指向同一内容的路径。
    expect(nodeMenuSource).toContain('id: "duplicate"');
    expect(nodeMenuSource).toContain('case "duplicate": await duplicateCurrentNote(); break;');
    expect(nodeMenuSource).toContain("knowledgeTreeApi.createReference(node.resourceId");
  });

  it("uses the tree-style anchored menu and inline naming in quick browse", () => {
    expect(menuSource).toContain("export function KnowledgeTreeCreateDropdown");
    expect(quickPanelSource).toContain("<KnowledgeTreeCreateDropdown");
    expect(quickPanelSource).toContain("data-mobile-knowledge-tree-inline-create");
    expect(quickPanelSource).toContain("startInlineCreate");
    expect(quickPanelSource).toContain("commitDraft");
    expect(quickPanelSource).not.toContain("const openCreateMenu = useCallback(async");
  });
});
