import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { FileText, FileCode, FileType2, CloudDownload, Lock, Table2 } from "lucide-react";
import {
  cancelNewNoteTitleFocus,
  requestNewNoteTitleFocus,
} from "@/lib/noteTitleFocus";
import EncryptedNoteCreateDialog from "@/components/EncryptedNoteCreateDialog";

export type NoteType = "normal" | "markdown" | "word" | "yuque";

export interface CreateNoteMenuProps {
  onPick: (type: NoteType) => void | Promise<void>;
  onClose: () => void;
  anchorRef: React.RefObject<HTMLElement | null>;
  /** 加密笔记归属的知识树父节点；为空表示建在根级。 */
  encryptedParentId?: string | null;
  /** 新建轻量表格：由调用方负责创建知识树 sheet 节点并跳转。 */
  onCreateSheet?: () => void | Promise<void>;
}

/**
 * 新建笔记下拉菜单
 *
 * 复用组件：顶部工具栏 "+" 和树形列表笔记本行内 "+" 共用。
 * 菜单项：
 *   - 新建笔记（富文本编辑器）
 *   - 新建 Markdown 笔记（原生 Markdown 编辑器）
 *   - 导入 Word 文档（.docx 转可编辑笔记）
 */
export default function CreateNoteMenu({ onPick, onClose, anchorRef, encryptedParentId = null, onCreateSheet }: CreateNoteMenuProps) {
  const { t } = useTranslation();
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const [encryptedParent, setEncryptedParent] = useState<{ parentId: string | null } | null>(null);

  useEffect(() => {
    const compute = () => {
      const el = anchorRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const left = Math.max(4, Math.min(window.innerWidth - 220, rect.right - 200));
      const top = Math.min(window.innerHeight - 8, rect.bottom + 4);
      setPos({ top, left });
    };
    compute();
    window.addEventListener("resize", compute);
    window.addEventListener("scroll", compute, true);
    return () => {
      window.removeEventListener("resize", compute);
      window.removeEventListener("scroll", compute, true);
    };
  }, [anchorRef]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  if (!pos) return null;

  const items: Array<{ id: NoteType | "encrypted" | "sheet"; labelKey: string; descKey: string; icon: React.ReactNode }> = [
    {
      id: "normal" as NoteType,
      labelKey: "sidebarShareUi.newNote",
      descKey: "sidebarShareUi.newNoteDesc",
      icon: <FileText size={14} />,
    },
    {
      id: "markdown" as NoteType,
      labelKey: "sidebarShareUi.newMarkdownNote",
      descKey: "sidebarShareUi.newMarkdownNoteDesc",
      icon: <FileCode size={14} />,
    },
    {
      id: "sheet" as const,
      labelKey: "sidebarShareUi.newSheet",
      descKey: "sidebarShareUi.newSheetDesc",
      icon: <Table2 size={14} />,
    },
    {
      id: "word" as NoteType,
      labelKey: "sidebarShareUi.importWord",
      descKey: "sidebarShareUi.importWordDesc",
      icon: <FileType2 size={14} />,
    },
    {
      id: "yuque" as NoteType,
      labelKey: "sidebarShareUi.importYuque",
      descKey: "sidebarShareUi.importYuqueDesc",
      icon: <CloudDownload size={14} />,
    },
    {
      id: "encrypted",
      labelKey: "sidebarShareUi.newEncryptedNote",
      descKey: "sidebarShareUi.newEncryptedNoteDesc",
      icon: <Lock size={14} />,
    },
  ];

  return (
    <>
      {createPortal(
    <div
      onMouseDown={(e) => { if (e.target === e.currentTarget) { e.preventDefault(); onClose(); } }}
      onContextMenu={(e) => { e.preventDefault(); onClose(); }}
      style={{ position: "fixed", inset: 0, zIndex: 9998, background: "transparent" }}
    >
      <div
        role="menu"
        className="rounded-lg border border-app-border bg-app-elevated shadow-xl py-1"
        style={{
          position: "fixed", top: pos.top, left: pos.left, width: 200, zIndex: 9999,
          animation: "contextMenuIn 0.12s ease-out",
        }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        {items.map((it) => (
          <button
            key={it.id}
            type="button"
            role="menuitem"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (it.id === "sheet") {
                onClose();
                void Promise.resolve(onCreateSheet?.()).catch((err) => {
                  console.error("Failed to create sheet:", err);
                });
                return;
              }
              if (it.id === "encrypted") {
                onClose();
                setEncryptedParent({ parentId: encryptedParentId ?? null });
                return;
              }
              const focusRequestId =
                it.id === "word" || it.id === "yuque" ? null : requestNewNoteTitleFocus();
              onClose();
              void Promise.resolve(onPick(it.id)).catch((err) => {
                if (focusRequestId !== null) cancelNewNoteTitleFocus(focusRequestId);
                console.error("Failed to handle create note menu pick:", err);
              });
            }}
            className="w-full flex items-start gap-2 px-3 py-2 text-left text-tx-secondary hover:bg-app-hover hover:text-tx-primary transition-colors"
          >
            <span className="mt-0.5 shrink-0 text-tx-tertiary">{it.icon}</span>
            <span className="flex-1 min-w-0">
              <span className="block text-xs font-medium truncate">{t(it.labelKey)}</span>
              <span className="block text-[10px] text-tx-tertiary truncate">{t(it.descKey)}</span>
            </span>
          </button>
        ))}
      </div>
    </div>,
    document.body,
      )}
      {encryptedParent && (
        <EncryptedNoteCreateDialog parentId={encryptedParent.parentId} onClose={() => setEncryptedParent(null)} />
      )}
    </>
  );
}
