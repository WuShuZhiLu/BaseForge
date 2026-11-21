import { prompt } from "@/components/ui/confirm";
import i18n from "@/i18n";
import { knowledgeTreeApi, type KnowledgeTreeNode } from "@/lib/knowledgeTreeApi";
import { revealCreatedKnowledgeTreeNote } from "@/lib/knowledgeTreeCreateVisibility";
import { noteTemplatesApi } from "@/lib/noteTemplatesApi";
import { pushSheetAppPath } from "@/lib/sheetDeepLink";
import { emitKnowledgeTreeRefresh } from "@/lib/workspaceRefreshBridge";
import { toast } from "@/lib/toast";

/**
 * 从知识树创建轻量表格：弹出标题输入 → 建 sheet 节点 → 跳到 /sheets/:id。
 * 供知识树「新建」下拉与移动端知识树复用，与 NoteList 的创建行为保持一致。
 */
export async function createSheetInKnowledgeTree(parentId: string | null): Promise<void> {
  try {
    const entered = await prompt({
      title: i18n.t("noteListUi.newSheetTitle"),
      defaultValue: i18n.t("noteListUi.newSheetDefaultTitle"),
      confirmText: i18n.t("noteListUi.createAction"),
    });
    if (!entered?.trim()) return;

    const node = await knowledgeTreeApi.create({
      parentId,
      nodeType: "sheet",
      title: entered.trim(),
    });

    revealCreatedKnowledgeTreeNote(parentId);
    emitKnowledgeTreeRefresh("sheet-created-from-knowledge-tree");
    pushSheetAppPath(node.resourceId);
  } catch (error: any) {
    console.error("Failed to create sheet from knowledge tree:", error);
    toast.error(error?.message || i18n.t("noteListUi.createSheetFailed"));
  }
}

/**
 * Create a knowledge base (root-level folder) for the "create first, then continue" path of
 * the shared create/import menu. Returns the created node so callers can target it right away.
 */
export async function createKnowledgeBaseInKnowledgeTree(): Promise<KnowledgeTreeNode> {
  const node = await knowledgeTreeApi.create({
    parentId: null,
    nodeType: "folder",
    title: i18n.t("sidebarNext.newKnowledgeBase"),
  });
  emitKnowledgeTreeRefresh("knowledge-base-created-from-menu");
  return node;
}

/**
 * Create a note from a template under parentId. Errors are thrown to the caller (it owns the toast).
 */
export async function createNoteFromTemplateInKnowledgeTree(
  parentId: string | null,
  templateId: string,
): Promise<{ noteId: string; node: KnowledgeTreeNode }> {
  const created = await noteTemplatesApi.createNote(templateId, parentId);
  revealCreatedKnowledgeTreeNote(parentId, created.node.id);
  emitKnowledgeTreeRefresh("note-created-from-template");
  return created;
}
