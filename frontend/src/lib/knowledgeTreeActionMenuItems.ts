import type { KnowledgeTreeInlineCreateKind } from "./knowledgeTreeInlineCreate";

/**
 * 知识树「新建 / 导入」菜单的唯一清单。
 *
 * 侧栏、知识库 Overview、移动端、内嵌面板共用本清单；组件只负责图标与点击分发，
 * 不得再各自维护一份 items（文案/顺序/是否含表格或文件夹由此处拍板）。
 */

export type KnowledgeCreateMenuId =
  | "note"
  | "markdown"
  | "plain"
  | "mindmap"
  | "board"
  | "sheet"
  | "folder"
  | "template";

export interface KnowledgeCreateMenuItem {
  id: KnowledgeCreateMenuId;
  labelKey: string;
  /** 模板项走独立的模板选择流程，没有 inline create kind。 */
  kind?: KnowledgeTreeInlineCreateKind;
}

/** 原型顺序：富文本 → Markdown → 纯文本 → 导图 → 画板 → 表格 → 文件夹 → 模板。 */
export const KNOWLEDGE_CREATE_MENU_ITEMS: readonly KnowledgeCreateMenuItem[] = [
  { id: "note", labelKey: "kbDetailUi.createRichText", kind: "note" },
  { id: "markdown", labelKey: "kbDetailUi.createMarkdown", kind: "markdown" },
  { id: "plain", labelKey: "kbDetailUi.createPlain", kind: "plain" },
  { id: "mindmap", labelKey: "kbDetailUi.createMindmap", kind: "mindmap" },
  { id: "board", labelKey: "kbDetailUi.createBoard", kind: "board" },
  { id: "sheet", labelKey: "kbDetailUi.createSheet", kind: "sheet" },
  { id: "folder", labelKey: "kbDetailUi.createFolder", kind: "folder" },
  { id: "template", labelKey: "treeCreateUi.createFromTemplate" },
];

export type KnowledgeImportMenuKind =
  | "markdown"
  | "markdown-zip"
  | "word"
  | "word-original"
  | "excel"
  | "pdf"
  | "wechat"
  | "yuque";

export interface KnowledgeImportMenuItem {
  kind: KnowledgeImportMenuKind;
  labelKey: string;
}

/** 导入格式的平铺清单（无二级 flyout）。 */
export const KNOWLEDGE_IMPORT_MENU_ITEMS: readonly KnowledgeImportMenuItem[] = [
  { kind: "markdown", labelKey: "treeCreateUi.importMarkdownFile" },
  { kind: "markdown-zip", labelKey: "treeCreateUi.importMarkdownZip" },
  { kind: "word", labelKey: "treeCreateUi.importWordToMarkdown" },
  { kind: "word-original", labelKey: "treeCreateUi.importWordOriginal" },
  { kind: "excel", labelKey: "treeCreateUi.importExcel" },
  { kind: "pdf", labelKey: "treeCreateUi.importPdf" },
  { kind: "wechat", labelKey: "treeCreateUi.importWechatArticle" },
  { kind: "yuque", labelKey: "treeUi.importFromYuque" },
];

/** 菜单宽度（原型 232px），定位与列表宽度共用。 */
export const CREATE_MENU_WIDTH = 232;
