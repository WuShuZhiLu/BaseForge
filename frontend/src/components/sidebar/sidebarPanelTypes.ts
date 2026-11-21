/**
 * 侧栏面板共用的状态类型（DESIGN-AUDIT 2.1 S5d）。
 *
 * 这两个类型原本内联在 `SidebarDesktop.tsx` 里，只有该文件自己用；S5d 把知识树
 * 行列表与行级菜单拆成独立组件后，两边都要引用同一份形状，所以提到这里，
 * 避免各拆各的、形状漂移。
 */
import type { NoteListItem, Tag } from "@/types";
import type { KnowledgeTreeInlineCreateKind } from "@/lib/knowledgeTreeInlineCreate";

/** 行内重命名：isNew = 刚新建、正处于「先建后改名」流程（清空名字等于撤销创建）。
 *  createDraft = 延迟创建流程：占位节点已插入本地树，确认提交时才真正发创建请求。 */
export type RenamingState = {
  kind: "kb" | "tag";
  id: string;
  value: string;
  isNew?: boolean;
  createDraft?: { parentId: string | null; kind: KnowledgeTreeInlineCreateKind };
} | null;

/** 标签区段的一行：标签本体 + 是否展开 + 该标签下的文档。 */
export interface TagNodeRow {
  tag: Tag;
  expanded: boolean;
  docs: NoteListItem[];
}

/** 行级/区段级菜单的锚点与目标。 */
export interface RowMenuState {
  kind: "kb-folder" | "kb-note" | "tag-group" | "tag-doc" | "sec-kb";
  nodeId?: string;
  tagId?: string;
  docId?: string;
  x: number;
  y: number;
}
