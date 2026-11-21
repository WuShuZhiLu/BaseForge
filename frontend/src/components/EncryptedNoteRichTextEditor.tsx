import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
// 加密笔记编辑器会自建 schema，必须在创建前装好图片变换属性与 NodeView 守卫。
import "@/lib/editorSchemaPatches";

/** Deliberately independent of normal note editors, uploads, Yjs and diagnostic snapshots. */
export default function EncryptedNoteRichTextEditor({ initialContent, editable, onChange }: {
  initialContent: string; editable: boolean; onChange: (content: string) => void;
}) {
  const { t } = useTranslation();
  const editor = useEditor({
    extensions: [StarterKit.configure({ link: false, underline: false })],
    content: JSON.parse(initialContent),
    editable,
    onUpdate: ({ editor }) => onChange(JSON.stringify(editor.getJSON())),
    editorProps: {
      attributes: { class: "prose dark:prose-invert max-w-none min-h-64 p-4 outline-none", "aria-label": t("encryptedNote.richTextBody") },
      handleDrop: (_view, event) => { if (event.dataTransfer?.files.length) { event.preventDefault(); return true; } return false; },
      handlePaste: (_view, event) => { if (event.clipboardData?.files.length) { event.preventDefault(); return true; } return false; },
    },
  });
  useEffect(() => { editor?.setEditable(editable, false); }, [editor, editable]);
  return <div className="flex-1 overflow-auto">
    <div className="flex gap-2 border-b border-app-border px-4 py-2">
      <button type="button" disabled={!editable} onClick={() => editor?.chain().focus().toggleBold().run()}>{t("tiptap.bold")}</button>
      <button type="button" disabled={!editable} onClick={() => editor?.chain().focus().toggleItalic().run()}>{t("tiptap.italic")}</button>
      <button type="button" disabled={!editable} onClick={() => editor?.chain().focus().toggleBulletList().run()}>{t("encryptedNote.bulletList")}</button>
    </div>
    <EditorContent editor={editor} />
  </div>;
}
