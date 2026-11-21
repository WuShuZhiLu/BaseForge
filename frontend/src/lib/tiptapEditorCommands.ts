import type { Editor } from "@tiptap/react";
import {
  DOMParser as ProseMirrorDOMParser,
  Fragment,
  Node as ProseMirrorNode,
  Schema,
} from "@tiptap/pm/model";
import { TextSelection } from "@tiptap/pm/state";
import { canJoin } from "@tiptap/pm/transform";
import type { EditorView } from "@tiptap/pm/view";
import { isEditorDocumentMutable } from "@/lib/codeBlockPermissions";

export function createPlainTextParagraphContainer(text: string): HTMLDivElement {
  const root = document.createElement("div");
  const lines = text.replace(/\r\n?/g, "\n").split("\n");

  for (const line of lines) {
    const paragraph = document.createElement("p");
    if (line.length > 0) {
      paragraph.textContent = line;
    } else {
      paragraph.appendChild(document.createElement("br"));
    }
    root.appendChild(paragraph);
  }

  return root;
}

export function insertPlainTextPreservingParagraphs(view: EditorView, text: string): boolean {
  if (!text) return true;

  if (!/[\r\n]/.test(text)) {
    view.dispatch(view.state.tr.insertText(text));
    return true;
  }

  const parser = ProseMirrorDOMParser.fromSchema(view.state.schema);
  const slice = parser.parseSlice(createPlainTextParagraphContainer(text));
  view.dispatch(view.state.tr.replaceSelection(slice).scrollIntoView());
  return true;
}

export function createPlainTextParagraphNodes(schema: Schema, text: string): ProseMirrorNode[] {
  const paragraphType = schema.nodes.paragraph;
  if (!paragraphType) return [];

  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  return lines.map((line) =>
    line.length > 0
      ? paragraphType.create(null, schema.text(line))
      : paragraphType.create(),
  );
}

export function replaceCodeBlockWithPlainText(
  editor: Editor,
  pos: number,
  node: ProseMirrorNode,
): boolean {
  // `editable: false` only blocks DOM input. Programmatic NodeView transactions
  // still reach EditorView.dispatch, so the command itself must enforce read-only.
  if (!isEditorDocumentMutable(editor)) return false;

  const view = editor.view;
  const paragraphs = createPlainTextParagraphNodes(view.state.schema, node.textContent);
  if (paragraphs.length === 0) return false;

  const fragment = Fragment.fromArray(paragraphs);
  const tr = view.state.tr.replaceWith(pos, pos + node.nodeSize, fragment);
  const lastParagraph = paragraphs[paragraphs.length - 1];
  const caretPos = Math.max(pos, pos + fragment.size - lastParagraph.nodeSize + lastParagraph.content.size + 1);
  tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(caretPos, tr.doc.content.size)), -1));
  view.dispatch(tr.scrollIntoView());
  view.focus();
  return true;
}

export function insertCodeBlockNewline(view: EditorView): boolean {
  const { state } = view;
  const { selection } = state;
  if (selection.$from.parent.type.name !== "codeBlock") return false;
  if (selection.$to.parent.type.name !== "codeBlock") return false;

  const tr = state.tr.insertText("\n", selection.from, selection.to);
  view.dispatch(tr.scrollIntoView());
  view.focus();
  return true;
}

export function isAllowedRemoteImageUrl(raw: string): boolean {
  try {
    const url = new URL(raw.trim());
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function attrsEqual(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  return JSON.stringify(a || {}) === JSON.stringify(b || {});
}

export function findAdjacentListJoinPositions(doc: any): number[] {
  const positions: number[] = [];

  const scanChildren = (parent: any, contentStart: number) => {
    if (!parent?.content || parent.childCount === 0) return;

    let offset = contentStart;
    let previous: any = null;
    for (let index = 0; index < parent.childCount; index += 1) {
      const child = parent.child(index);
      const isJoinableList =
        child.type.name === "orderedList" || child.type.name === "bulletList";

      if (
        previous &&
        isJoinableList &&
        previous.type.name === child.type.name &&
        attrsEqual(previous.attrs, child.attrs) &&
        canJoin(doc, offset)
      ) {
        positions.push(offset);
      }

      scanChildren(child, offset + 1);
      previous = child;
      offset += child.nodeSize;
    }
  };

  scanChildren(doc, 0);

  return positions;
}

export function normalizeAdjacentLists(editor: Editor): boolean {
  if (!editor || editor.isDestroyed) return false;

  const positions = findAdjacentListJoinPositions(editor.state.doc);
  if (positions.length === 0) return false;

  let tr = editor.state.tr;
  for (const pos of positions.sort((a, b) => b - a)) {
    tr = tr.join(pos);
  }
  editor.view.dispatch(tr);
  return true;
}

export function toggleOrderedListSmart(editor: Editor): boolean {
  const ok = editor.chain().focus().toggleOrderedList().run();
  if (ok) normalizeAdjacentLists(editor);
  return ok;
}

export function toggleBulletListSmart(editor: Editor): boolean {
  const ok = editor.chain().focus().toggleBulletList().run();
  if (ok) normalizeAdjacentLists(editor);
  return ok;
}


// ---------------------------------------------------------------------------
// 智能 toggleHeading：先把当前段落里的 hardBreak 拆成独立段落，再 toggle
// ---------------------------------------------------------------------------
// 对应用户场景：老数据里已经存在"一个 <p> + 多个 <br>"的伪多行段落。
// 若用户只选中其中几个字点 H1，期望只把这一行转成标题，而不是整段。
//
// 策略：
//   1) 找到选区所覆盖的 paragraph 节点范围；
//   2) 对这些 paragraph 里的 hardBreak，从后往前遍历（避免位置偏移问题），
//      在 hardBreak 处执行 split（把前后切成两个 paragraph），并删除 hardBreak
//      自身；
//   3) split 完成后，用户光标会自然落到他原本选中的那一行对应的新段落里；
//   4) 最后调用标准 toggleHeading，只影响该段。
//
// 如果原段落里没有 hardBreak，直接走标准 toggleHeading（无性能损失）。
// ---------------------------------------------------------------------------
export function toggleHeadingSmart(editor: any, level: 1 | 2 | 3 | 4 | 5 | 6) {
  if (!editor || editor.isDestroyed) return;
  try {
    const { state } = editor;
    const hardBreakType = state.schema.nodes.hardBreak;
    if (!hardBreakType) {
      editor.chain().focus().toggleHeading({ level }).run();
      return;
    }
    const { from, to } = state.selection;

    // 找出选区覆盖的"块级文本节点"（paragraph / heading）的位置区间
    const blocks: Array<{ from: number; to: number }> = [];
    state.doc.nodesBetween(from, to, (node: any, pos: number) => {
      if (node.type.name === "paragraph" || node.type.name === "heading") {
        blocks.push({ from: pos, to: pos + node.nodeSize });
        return false; // 不再深入（hardBreak 在叶子内部）
      }
      return true;
    });
    if (blocks.length === 0) {
      editor.chain().focus().toggleHeading({ level }).run();
      return;
    }

    // 收集所有需要拆的 hardBreak 绝对位置（倒序处理）
    const breakPositions: number[] = [];
    blocks.forEach((b) => {
      state.doc.nodesBetween(b.from, b.to, (node: any, pos: number) => {
        if (node.type === hardBreakType) breakPositions.push(pos);
      });
    });

    if (breakPositions.length === 0) {
      editor.chain().focus().toggleHeading({ level }).run();
      return;
    }

    // 倒序拆分：在每个 hardBreak 处 split paragraph 并删除 hardBreak。
    // tr.delete(pos, pos+1) + tr.split(pos) 会把 hardBreak 所在位置切成两个段落。
    const tr = state.tr;
    // 在未应用中间事务时，同一份 doc 上所有位置仍相对稳定；倒序保证前面位置不被影响。
    breakPositions.sort((a, b) => b - a);
    breakPositions.forEach((pos) => {
      // 删除 hardBreak（1 个位置），然后在原位置 split 到 paragraph 层
      tr.delete(pos, pos + 1);
      tr.split(pos);
    });
    editor.view.dispatch(tr);

    // split 后再触发 toggleHeading：此时光标所在段落就是单行
    editor.chain().focus().toggleHeading({ level }).run();
  } catch (e) {
    if (typeof console !== "undefined") console.warn("[toggleHeadingSmart] fallback:", e);
    editor.chain().focus().toggleHeading({ level }).run();
  }
}
