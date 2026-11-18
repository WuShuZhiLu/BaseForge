import React, { useCallback } from "react";
import type { Editor } from "@tiptap/react";
import { useTranslation } from "react-i18next";
import {
  AlignCenter, AlignLeft, AlignRight, Bold, BookOpen, BrainCircuit,
  CheckSquare, ChevronDown, ChevronUp, ClipboardPlus, Code, ExternalLink,
  Film, FolderSearch, Heading1, Heading2, Heading3, Heading4, Heading5, Heading6,
  ImagePlus, Indent, Italic, Link as LinkIcon, List, ListOrdered, Lock, Mic, Minus,
  Outdent, Paintbrush, Paperclip, Plus, Quote, Redo, Sigma, Sparkles,
  Strikethrough, Trash2, Underline as UnderlineIcon, Undo, Workflow,
} from "lucide-react";
import type { ActiveListType } from "@/lib/activeListType";
import {
  normalizeAdjacentLists,
  toggleBulletListSmart,
  toggleHeadingSmart,
  toggleOrderedListSmart,
} from "@/lib/tiptapEditorCommands";
import { nextFootnoteIdentifier } from "@/components/FootnoteExtensions";
import { cn } from "@/lib/utils";
import { EditorToolbarPortal } from "@/components/CollapsibleEditorToolbar";
import { TableGridPicker } from "@/components/TableGridPicker";
import { ToolbarButton, ToolbarDivider } from "./ToolbarPrimitives";
import { ColorPopover, FontSizePopover } from "./ToolbarPopovers";

/**
 * 编辑器格式工具栏（移动端 compact 条 + 桌面端展开条）。
 *
 * 从 TiptapEditor.tsx 的主 return 里整块抽出。抽出的目的不是拆文件本身，
 * 而是把"每次编辑器状态变化都要重建 400+ 行 JSX"的开销从主组件剥离：
 * 这个组件用 React.memo 包住，主组件因气泡/浮层状态重渲染时，只要下面这些
 * props 引用不变，整块工具栏的 reconcile 会被直接跳过。
 *
 * 因此：**所有回调 prop 必须由父级用 useCallback 提供**，不要在父级内联箭头函数
 * 传进来，否则 memo 形同虚设。
 *
 * 结构约束（不要改）：
 * - DOM 层级与 class 必须和抽取前逐字一致：工具栏是 sticky + portal 宿主，
 *   任何一层包裹变化都会改变滚动时的层级/裁切行为；
 * - compact 条永远留在编辑器内，不进 portal；
 * - 展开/折叠只切换同一容器的 flex-nowrap / flex-wrap，不换 DOM 结构。
 */
export interface EditorFormatToolbarProps {
  editor: Editor;
  /** 笔记是否在回收站：只影响两个按钮的可用态，故只传布尔值而不是整个 note 对象，
   *  避免父级 note 引用变化让 memo 失效。 */
  noteIsTrashed: boolean;
  editable: boolean;
  isGuest: boolean;
  iconSize: number;
  activeListType: ActiveListType;
  formatPainterArmed: boolean;
  desktopToolbarSlot: HTMLSpanElement | null;
  toolbarShadow: boolean;
  toolbarExpanded: boolean;
  setToolbarExpanded: React.Dispatch<React.SetStateAction<boolean>>;
  mobileToolbarExpanded: boolean;
  setMobileToolbarExpanded: React.Dispatch<React.SetStateAction<boolean>>;
  outlineToolbarRef: React.Ref<HTMLDivElement>;
  toolbarButtonsRef: React.Ref<HTMLDivElement>;
  handleImageUpload: () => void;
  handleVideoUpload: () => void;
  handleAttachmentUpload: () => void;
  handleImageUrlInsert: () => void;
  handleVideoUrlInsert: () => void;
  insertEncryptedRegion: () => void;
  openAIAssistant: () => void;
  openAttachmentLibrary: () => void;
  openLinkEditor: (range?: { from: number; to: number }) => void;
  openSlashInsert: () => void;
  openTaskCapture: () => void;
  openVoiceRecorder: () => void;
  toggleFormatPainter: () => void;
}

export const EditorFormatToolbar = React.memo(function EditorFormatToolbar({
  editor,
  noteIsTrashed,
  editable,
  isGuest,
  iconSize,
  activeListType,
  formatPainterArmed,
  desktopToolbarSlot,
  toolbarShadow,
  toolbarExpanded,
  setToolbarExpanded,
  mobileToolbarExpanded,
  setMobileToolbarExpanded,
  outlineToolbarRef,
  toolbarButtonsRef,
  handleImageUpload,
  handleVideoUpload,
  handleAttachmentUpload,
  handleImageUrlInsert,
  handleVideoUrlInsert,
  insertEncryptedRegion,
  openAIAssistant,
  openAttachmentLibrary,
  openLinkEditor,
  openSlashInsert,
  openTaskCapture,
  openVoiceRecorder,
  toggleFormatPainter,
}: EditorFormatToolbarProps) {
  const { t } = useTranslation();

  // 插入类命令只依赖 editor 实例，放在组件内部实现：
  // 一来 props 少四项，二来 useCallback 保证引用恒定，让 memo 真正生效。
  const insertTable = useCallback((rows: number, cols: number) => {
    editor.chain().focus().insertTable({ rows, cols, withHeaderRow: true }).run();
  }, [editor]);

  const insertMermaid = useCallback(() => {
    editor
      .chain()
      .focus()
      .insertContent({
        type: "codeBlock",
        attrs: { language: "mermaid" },
        content: [{ type: "text", text: "graph TD\n  A[开始] --> B[结束]" }],
      })
      .run();
  }, [editor]);

  const insertMath = useCallback(() => {
    editor.chain().focus().insertContent({ type: "mathBlock", attrs: { latex: "" } }).run();
  }, [editor]);

  const insertFootnote = useCallback(() => {
    const id = nextFootnoteIdentifier(editor);
    editor.chain().focus().insertContent({ type: "footnoteReference", attrs: { identifier: id } }).run();
    const docEnd = editor.state.doc.content.size;
    editor
      .chain()
      .focus()
      .insertContentAt(docEnd, {
        type: "footnoteDefinition",
        attrs: { identifier: id, content: "" },
      })
      .run();
  }, [editor]);
  return (
    <>
        <div
          data-mobile-editor-toolbar="compact"
          className={cn(
            "md:hidden sticky top-0 z-20 flex flex-nowrap items-center gap-0.5 overflow-x-auto touch-pan-x border-b border-app-border bg-app-surface/95 px-2 py-1.5 backdrop-blur transition-shadow duration-200 supports-[backdrop-filter]:bg-app-surface/70",
            toolbarShadow && "shadow-[0_2px_8px_-2px_rgba(0,0,0,0.08)] dark:shadow-[0_2px_8px_-2px_rgba(0,0,0,0.4)]",
          )}
        >
          <ToolbarButton compact onClick={() => editor.chain().focus().undo().run()} disabled={!editor.can().undo()} title={t('tiptap.undo')}>
            <Undo size={16} />
          </ToolbarButton>
          <ToolbarButton compact onClick={() => editor.chain().focus().redo().run()} disabled={!editor.can().redo()} title={t('tiptap.redo')}>
            <Redo size={16} />
          </ToolbarButton>
          <ToolbarDivider />
          <ToolbarButton compact onClick={() => toggleHeadingSmart(editor, 1)} isActive={editor.isActive("heading", { level: 1 })} title={t('tiptap.heading1')}>
            <Heading1 size={16} />
          </ToolbarButton>
          <ToolbarButton compact onClick={() => toggleHeadingSmart(editor, 2)} isActive={editor.isActive("heading", { level: 2 })} title={t('tiptap.heading2')}>
            <Heading2 size={16} />
          </ToolbarButton>
          <ToolbarButton compact onClick={() => editor.chain().focus().toggleBold().run()} isActive={editor.isActive("bold")} title={t('tiptap.bold')}>
            <Bold size={16} />
          </ToolbarButton>
          <ToolbarButton
            compact
            onClick={() => editor.chain().focus().toggleFirstLineIndent().run()}
            isActive={editor.isActive("paragraph", { firstLineIndent: 2 })}
            disabled={!editor.isActive("paragraph")}
            title={t("tiptap.firstLineIndent2", { defaultValue: "首行缩进 2 字符" })}
          >
            <span className="text-[10px] font-semibold leading-none">{t("editorImportUi:firstLineIndentShort")}</span>
          </ToolbarButton>
          <ToolbarButton compact onClick={() => toggleBulletListSmart(editor)} isActive={activeListType === "bulletList"} title={t('tiptap.bulletList')}>
            <List size={16} />
          </ToolbarButton>
          <ToolbarButton compact onClick={handleImageUpload} title={t('tiptap.insertImage')}>
            <ImagePlus size={16} />
          </ToolbarButton>
          <ToolbarButton compact onClick={handleVideoUpload} title={t('tiptap.uploadLocalVideo')}>
            <Film size={16} />
          </ToolbarButton>
          <ToolbarButton compact className="ml-auto" onClick={() => setMobileToolbarExpanded((value) => !value)} isActive={mobileToolbarExpanded} title={t('tiptap.moreMenu')}>
            <ChevronDown size={16} className={cn("transition-transform", mobileToolbarExpanded && "rotate-180")} />
          </ToolbarButton>
        </div>
        {/* 桌面格式工具栏：分屏宿主接管时整块 portal 到全宽位置（内部结构不变）；
            没有宿主就原地渲染，行为与之前完全一致。compact（移动端）永远留在原地。 */}
        <EditorToolbarPortal target={desktopToolbarSlot}>
        <div
          ref={outlineToolbarRef}
          data-mobile-editor-toolbar="expanded"
          className={cn(
            "z-30 flex items-center border-b border-app-border bg-app-elevated px-3 py-2 transition-shadow duration-200 md:sticky md:top-0 md:z-20 md:touch-auto md:bg-app-surface/95 md:px-4 md:backdrop-blur md:supports-[backdrop-filter]:bg-app-surface/70",
            // 折叠/展开保持同一行高：展开只是在下方追加第二行（内边距不随状态变化）
            mobileToolbarExpanded
              ? "flex max-md:max-h-[38vh] max-md:shadow-xl"
              : "hidden md:flex",
            toolbarShadow && "shadow-[0_2px_8px_-2px_rgba(0,0,0,0.08)] dark:shadow-[0_2px_8px_-2px_rgba(0,0,0,0.4)]",
          )}
        >
        {/* 按钮容器：负责移动端横向滚动 / 桌面折叠单行裁剪 / 展开两行换行；折叠按钮为其兄弟节点，永不被裁切 */}
        <div ref={toolbarButtonsRef} className={cn(
          "flex flex-1 items-center gap-0.5 editor-toolbar-scroll-fade hide-scrollbar [&>*]:shrink-0",
          mobileToolbarExpanded
            ? "max-md:flex-wrap max-md:overflow-y-auto"
            : "max-md:flex-nowrap max-md:overflow-x-auto max-md:touch-pan-x",
          toolbarExpanded
            ? "md:flex-wrap md:overflow-visible"
            : "md:flex-nowrap md:overflow-hidden",
        )}>
        <ToolbarButton onClick={openSlashInsert} title={t('editorImportUi:insertBlock')}>
          <Plus size={iconSize} className="text-accent-primary" />
        </ToolbarButton>
        <ToolbarDivider />
        <ToolbarButton onClick={() => editor.chain().focus().undo().run()} disabled={!editor.can().undo()} title={t('tiptap.undo')}>
          <Undo size={iconSize} />
        </ToolbarButton>
        <ToolbarButton onClick={() => editor.chain().focus().redo().run()} disabled={!editor.can().redo()} title={t('tiptap.redo')}>
          <Redo size={iconSize} />
        </ToolbarButton>

        <ToolbarDivider />

        <ToolbarButton
          onClick={() => toggleHeadingSmart(editor, 1)}
          isActive={editor.isActive("heading", { level: 1 })}
          title={t('tiptap.heading1')}
        >
          <Heading1 size={iconSize} />
        </ToolbarButton>
        <ToolbarButton
          onClick={() => toggleHeadingSmart(editor, 2)}
          isActive={editor.isActive("heading", { level: 2 })}
          title={t('tiptap.heading2')}
        >
          <Heading2 size={iconSize} />
        </ToolbarButton>
        <ToolbarButton
          onClick={() => toggleHeadingSmart(editor, 3)}
          isActive={editor.isActive("heading", { level: 3 })}
          title={t('tiptap.heading3')}
        >
          <Heading3 size={iconSize} />
        </ToolbarButton>
        <ToolbarButton
          onClick={() => toggleHeadingSmart(editor, 4)}
          isActive={editor.isActive("heading", { level: 4 })}
          title={t('tiptap.heading4')}
        >
          <Heading4 size={iconSize} />
        </ToolbarButton>
        <ToolbarButton
          onClick={() => toggleHeadingSmart(editor, 5)}
          isActive={editor.isActive("heading", { level: 5 })}
          title={t('tiptap.heading5')}
        >
          <Heading5 size={iconSize} />
        </ToolbarButton>
        <ToolbarButton
          onClick={() => toggleHeadingSmart(editor, 6)}
          isActive={editor.isActive("heading", { level: 6 })}
          title={t('tiptap.heading6')}
        >
          <Heading6 size={iconSize} />
        </ToolbarButton>

        <ToolbarDivider />

        <ToolbarButton
          onClick={() => editor.chain().focus().toggleBold().run()}
          isActive={editor.isActive("bold")}
          title={t('tiptap.bold')}
        >
          <Bold size={iconSize} />
        </ToolbarButton>
        <ToolbarButton
          onClick={() => editor.chain().focus().toggleItalic().run()}
          isActive={editor.isActive("italic")}
          title={t('tiptap.italic')}
        >
          <Italic size={iconSize} />
        </ToolbarButton>
        <ToolbarButton
          onClick={() => editor.chain().focus().toggleUnderline().run()}
          isActive={editor.isActive("underline")}
          title={t('tiptap.underline')}
        >
          <UnderlineIcon size={iconSize} />
        </ToolbarButton>
        <ToolbarButton
          onClick={() => editor.chain().focus().toggleStrike().run()}
          isActive={editor.isActive("strike")}
          title={t('tiptap.strikethrough')}
        >
          <Strikethrough size={iconSize} />
        </ToolbarButton>
        <FontSizePopover editor={editor} iconSize={iconSize} />
        <ColorPopover editor={editor} iconSize={iconSize} />
        <ToolbarButton
          onClick={toggleFormatPainter}
          isActive={formatPainterArmed}
          disabled={!editable || isGuest}
          title={formatPainterArmed
            ? t("editorImportUi:formatPainterCancel")
            : t("editorImportUi:formatPainter")}
        >
          <Paintbrush size={iconSize} />
        </ToolbarButton>
        <ToolbarButton
          onClick={openLinkEditor}
          isActive={editor.isActive("link")}
          title={t('tiptap.link')}
        >
          <LinkIcon size={iconSize} />
        </ToolbarButton>
        <ToolbarButton
          onClick={() => editor.chain().focus().toggleCode().run()}
          isActive={editor.isActive("code")}
          title={t('tiptap.inlineCode')}
        >
          <Code size={iconSize} />
        </ToolbarButton>

        <ToolbarDivider />

        <ToolbarButton
          onClick={() => toggleBulletListSmart(editor)}
          isActive={activeListType === "bulletList"}
          title={t('tiptap.bulletList')}
        >
          <List size={iconSize} />
        </ToolbarButton>
        <ToolbarButton
          onClick={() => toggleOrderedListSmart(editor)}
          isActive={activeListType === "orderedList"}
          title={t('tiptap.orderedList')}
        >
          <ListOrdered size={iconSize} />
        </ToolbarButton>
        <ToolbarButton
          onClick={() => editor.chain().focus().toggleTaskList().run()}
          isActive={activeListType === "taskList"}
          title={t('tiptap.taskList')}
        >
          <CheckSquare size={iconSize} />
        </ToolbarButton>

        <ToolbarDivider />

        <ToolbarButton
          onClick={() => editor.chain().focus().toggleBlockquote().run()}
          isActive={editor.isActive("blockquote")}
          title={t('tiptap.blockquote')}
        >
          <Quote size={iconSize} />
        </ToolbarButton>
        {/* 加密内容入口（桌面）：紧跟在「引用」右侧。 */}
        {!isGuest && !noteIsTrashed && (
          <ToolbarButton
            compact
            className="shrink-0 hidden md:flex"
            onClick={insertEncryptedRegion}
            disabled={!editable}
            title={t("encryptedBlock:insert")}
          >
            <Lock size={iconSize} />
          </ToolbarButton>
        )}

        <ToolbarButton
          onClick={() => editor.chain().focus().setHorizontalRule().run()}
          title={t('tiptap.horizontalRule')}
        >
          <Minus size={iconSize} />
        </ToolbarButton>
        <ToolbarButton onClick={handleImageUpload} title={t('tiptap.insertImage')}>
          <ImagePlus size={iconSize} />
        </ToolbarButton>
        <ToolbarButton onClick={handleVideoUpload} title={t('tiptap.uploadLocalVideo')}>
          <Film size={iconSize} />
        </ToolbarButton>
        <ToolbarButton onClick={handleImageUrlInsert} title={t('tiptap.insertImageUrl')}>
          <ExternalLink size={iconSize} />
        </ToolbarButton>
        <ToolbarButton onClick={handleVideoUrlInsert} title={t('tiptap.insertVideoLink')}>
          <ExternalLink size={iconSize} />
        </ToolbarButton>
        <ToolbarButton
          onClick={handleAttachmentUpload}
          title={t("tiptap.uploadAndInsertAttachment", { defaultValue: "上传新附件" })}
        >
          <Paperclip size={iconSize} />
        </ToolbarButton>
        <ToolbarButton
          onClick={openAttachmentLibrary}
          title={t("tiptap.insertExistingAttachment", { defaultValue: "从文件插入" })}
        >
          <FolderSearch size={iconSize} />
        </ToolbarButton>
        <ToolbarButton
          onClick={openVoiceRecorder}
          title={t("voice.record", { defaultValue: "录音" })}
          disabled={!editable || isGuest || !!noteIsTrashed}
        >
          <Mic size={iconSize} />
        </ToolbarButton>
        <TableGridPicker iconSize={iconSize} onPick={insertTable} />

        <ToolbarDivider />

        <ToolbarButton onClick={insertMermaid} title={t('tiptap.insertMermaid')}>
          <Workflow size={iconSize} />
        </ToolbarButton>
        <ToolbarButton
          onClick={() => window.dispatchEvent(new CustomEvent("baseforge:open-mindmap-insert"))}
          title={t('tiptap.insertMindMap')}
        >
          <BrainCircuit size={iconSize} />
        </ToolbarButton>
        <ToolbarButton onClick={insertMath} title={t('tiptap.insertMath')}>
          <Sigma size={iconSize} />
        </ToolbarButton>
        <ToolbarButton onClick={insertFootnote} title={t('tiptap.insertFootnote')}>
          <BookOpen size={iconSize} />
        </ToolbarButton>

        <ToolbarDivider />

        <ToolbarButton
          onClick={() => {
            // Code blocks own their indentation even when nested in a list item.
            // Route them through changeIndent before list commands can move the surrounding item.
            if (editor.isActive("codeBlock")) {
              (editor.chain().focus() as any).changeIndent(1).run();
              return;
            }
            if (editor.isActive("taskList")) {
              if (editor.chain().focus().sinkListItem("taskItem").run()) return;
            } else if (editor.isActive("bulletList") || editor.isActive("orderedList")) {
              if (editor.chain().focus().sinkListItem("listItem").run()) {
                normalizeAdjacentLists(editor);
                return;
              }
            }
            (editor.chain().focus() as any).changeIndent(1).run();
          }}
          title={t('tiptap.indent')}
        >
          <Indent size={iconSize} />
        </ToolbarButton>
        <ToolbarButton
          onClick={() => {
            // Code blocks own their indentation even when nested in a list item.
            // Route them through changeIndent before list commands can move the surrounding item.
            if (editor.isActive("codeBlock")) {
              (editor.chain().focus() as any).changeIndent(-1).run();
              return;
            }
            if (editor.isActive("taskList")) {
              if (editor.chain().focus().liftListItem("taskItem").run()) return;
            } else if (editor.isActive("bulletList") || editor.isActive("orderedList")) {
              if (editor.chain().focus().liftListItem("listItem").run()) {
                normalizeAdjacentLists(editor);
                return;
              }
            }
            (editor.chain().focus() as any).changeIndent(-1).run();
          }}
            title={t('tiptap.outdent')}
          >
            <Outdent size={iconSize} />
          </ToolbarButton>
          {/* 首行缩进 2 字符：扩展（FirstLineIndentExtension）本就随 TextStyleKit 注册，
              之前只差这个工具栏入口，导致该功能"看不到"。 */}
          <ToolbarButton
            className="max-md:hidden"
            onClick={() => editor.chain().focus().toggleFirstLineIndent().run()}
            isActive={editor.isActive("paragraph", { firstLineIndent: 2 })}
            disabled={!editor.isActive("paragraph")}
            title={t("tiptap.firstLineIndent2", { defaultValue: "首行缩进 2 字符" })}
          >
            <span className="text-[10px] font-semibold leading-none">{t("editorImportUi:firstLineIndentShort")}</span>
          </ToolbarButton>

        <ToolbarDivider />

        <ToolbarButton
          onClick={() => editor.chain().focus().setTextAlign('left').run()}
          isActive={editor.isActive({ textAlign: 'left' })}
          title={t('tiptap.alignLeft')}
        >
          <AlignLeft size={iconSize} />
        </ToolbarButton>
        <ToolbarButton
          onClick={() => editor.chain().focus().setTextAlign('center').run()}
          isActive={editor.isActive({ textAlign: 'center' })}
          title={t('tiptap.alignCenter')}
        >
          <AlignCenter size={iconSize} />
        </ToolbarButton>
        <ToolbarButton
          onClick={() => editor.chain().focus().setTextAlign('right').run()}
          isActive={editor.isActive({ textAlign: 'right' })}
          title={t('tiptap.alignRight')}
        >
          <AlignRight size={iconSize} />
        </ToolbarButton>

        {/* 表格操作按钮（仅在光标在表格内时显示） */}
        {editor.isActive('table') && (
          <>
            <ToolbarDivider />
            <ToolbarButton
              onClick={() => editor.chain().focus().addRowAfter().run()}
              title={t('tiptap.addRowAfter')}
            >
              <span className="text-[10px] font-bold leading-none">{t("editorImportUi:tableAddRow")}</span>
            </ToolbarButton>
            <ToolbarButton
              onClick={() => editor.chain().focus().deleteRow().run()}
              title={t('tiptap.deleteRow')}
            >
              <span className="text-[10px] font-bold leading-none text-red-500">{t("editorImportUi:tableDeleteRow")}</span>
            </ToolbarButton>
            <ToolbarButton
              onClick={() => editor.chain().focus().addColumnAfter().run()}
              title={t('tiptap.addColumnAfter')}
            >
              <span className="text-[10px] font-bold leading-none">{t("editorImportUi:tableAddColumn")}</span>
            </ToolbarButton>
            <ToolbarButton
              onClick={() => editor.chain().focus().deleteColumn().run()}
              title={t('tiptap.deleteColumn')}
            >
              <span className="text-[10px] font-bold leading-none text-red-500">{t("editorImportUi:tableDeleteColumn")}</span>
            </ToolbarButton>
            <ToolbarButton
              onClick={() => editor.chain().focus().deleteTable().run()}
              title={t('tiptap.deleteTable')}
            >
              <Trash2 size={iconSize - 2} className="text-red-500" />
            </ToolbarButton>
          </>
        )}

        {!isGuest && (
          <>
            <ToolbarDivider />
            <ToolbarButton
              onClick={openTaskCapture}
              title={t("tasks.quickCaptureToInbox", { defaultValue: "快速捕获到收集箱" })}
            >
              <ClipboardPlus size={iconSize} className="text-blue-500" />
            </ToolbarButton>
            <ToolbarButton onClick={openAIAssistant} title={t('tiptap.aiAssistant')}>
              <Sparkles size={iconSize} className="text-violet-500" />
            </ToolbarButton>
          </>
        )}

        </div>

        {/* 折叠/展开按钮（桌面）：常驻在工具栏右端（不再只在溢出时才出现——
            用户反馈"折叠展开按钮没了"，而且它本来就是右端唯一的控件）。
            工具栏按钮容器单行放不下时点它换成两行换行展示；窗口够宽时
            容器内的自动收起逻辑会把展开态复位。 */}
        <ToolbarButton
          compact
          className={cn("ml-auto shrink-0 hidden md:flex", toolbarExpanded ? "self-start" : "self-center")}
          onClick={() => setToolbarExpanded((v) => !v)}
          title={toolbarExpanded ? t("tiptap.collapseToolbar") : t("tiptap.expandToolbar")}
          isActive={toolbarExpanded}
        >
          {toolbarExpanded ? <ChevronUp size={iconSize} /> : <ChevronDown size={iconSize} />}
        </ToolbarButton>
      </div>
        </EditorToolbarPortal>
      {/* 折叠态已移除：改为同容器内 flex-nowrap/flex-wrap 切换 */}
    </>
  );
});
