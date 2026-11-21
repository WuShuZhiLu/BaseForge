import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Node, mergeAttributes, nodeInputRule } from "@tiptap/core";
import { NodeViewWrapper, ReactNodeViewRenderer } from "@tiptap/react";
import { AlertTriangle, Loader2, Quote } from "lucide-react";
import { api } from "@/lib/api";
import { openInternalNoteLink } from "@/lib/blockNavigation";
import { useLazyNodeView } from "@/hooks/useLazyNodeView";
import MindMapEmbedCard, { parseMindMapEmbedHref } from "@/components/MindMapEmbedCard";
import SheetEmbedCard, { parseSheetEmbedHref } from "@/components/SheetEmbedCard";
import BoardEmbedCard from "@/components/BoardEmbedCard";
import { parseBoardEmbedHref } from "@/lib/boardEmbed";

// A stable reference to an independent mind map is stored in the same atom infrastructure as
// existing note blocks. No mindmap JSON is copied into the note, and deleting the atom is safe.
const EMBED_RE = /!\[\[((?:note:[0-9a-f-]{36}#blk:[A-Za-z0-9_-]+|mindmap:[0-9a-f-]{36}|sheet:[0-9a-f-]{36}|board:[0-9a-f-]{36}))\]\]\s$/i;

function BlockEmbedCard({ href }: { href: string }) {
  const { t } = useTranslation();
  const [state, setState] = useState<{ loading: boolean; data: any; error: boolean }>({ loading: true, data: null, error: false });
  useEffect(() => {
    let alive = true;
    setState({ loading: true, data: null, error: false });
    api.resolveNoteLink(href).then(
      (data) => alive && setState({ loading: false, data, error: !data.block }),
      () => alive && setState({ loading: false, data: null, error: true }),
    );
    return () => { alive = false; };
  }, [href]);
  if (state.loading) return <div className="flex items-center gap-2 p-3 text-xs text-tx-tertiary"><Loader2 size={14} className="animate-spin" />{t("blockEmbedUi.loading")}</div>;
  if (state.error || !state.data?.block) return <div className="flex items-center gap-2 p-3 text-xs text-amber-600"><AlertTriangle size={14} />{t("blockEmbedUi.sourceMissing")}</div>;
  return (
    <button type="button" onClick={() => openInternalNoteLink(href)} className="block w-full rounded-xl border border-app-border bg-app-surface p-3 text-left hover:bg-app-hover/60">
      <div className="mb-2 flex items-center gap-2 text-xs text-tx-tertiary"><Quote size={13} />{state.data.note.title} · {state.data.block.blockType}</div>
      <div className="whitespace-pre-wrap text-sm leading-6 text-tx-primary">{state.data.block.plainText || t("blockEmbedUi.emptyBlock")}</div>
    </button>
  );
}

function BlockEmbedNodeView({ node, selected }: any) {
  const { t } = useTranslation();
  const {
    lazyEnabled,
    requiresInteraction,
    shouldRenderHeavyContent,
    observeRef,
    requestRender,
  } = useLazyNodeView<HTMLDivElement>({
    forceMount: selected,
    rootMargin: "1000px 0px",
    manualInLightweight: true,
  });
  const mindMapId = parseMindMapEmbedHref(node.attrs.href || "");
  const sheetId = parseSheetEmbedHref(node.attrs.href || "");
  const boardId = parseBoardEmbedHref(node.attrs.href || "");
  return (
    <NodeViewWrapper
      ref={observeRef}
      className="my-3"
      data-drag-handle
      data-baseforge-block-embed={node.attrs.href}
      data-block-embed-runtime-state={shouldRenderHeavyContent ? "mounted" : "deferred"}
      style={{
        minHeight: shouldRenderHeavyContent ? undefined : 96,
        contentVisibility: lazyEnabled ? "auto" : undefined,
        containIntrinsicSize: lazyEnabled ? "auto 120px" : undefined,
      }}
    >
      {shouldRenderHeavyContent ? (mindMapId
        ? <MindMapEmbedCard href={`mindmap:${mindMapId}`} />
        : sheetId
        ? <SheetEmbedCard href={`sheet:${sheetId}`} />
        : boardId
        ? <BoardEmbedCard href={`board:${boardId}`} />
        : <BlockEmbedCard href={node.attrs.href} />
      ) : (
        <button
          type="button"
          contentEditable={false}
          onMouseDown={(event) => { event.preventDefault(); event.stopPropagation(); }}
          onClick={(event) => { event.preventDefault(); event.stopPropagation(); requestRender(); }}
          className="flex min-h-24 w-full flex-col items-center justify-center gap-1 rounded-xl border border-app-border bg-app-hover/30 p-3 text-xs text-tx-tertiary"
        >
          <span>{t("blockEmbedUi.pending", { kind: mindMapId ? t("blockEmbedUi.kindMindMap") : boardId ? t("blockEmbedUi.kindBoard") : t("blockEmbedUi.kindBlock") })}</span>
          <span>{requiresInteraction ? t("blockEmbedUi.clickToLoad") : t("blockEmbedUi.autoLoad")}</span>
        </button>
      )}
    </NodeViewWrapper>
  );
}

export const BlockEmbedExtension = Node.create({
  name: "blockEmbed",
  group: "block",
  atom: true,
  selectable: true,
  draggable: true,
  addAttributes() {
    return { href: { default: "" } };
  },
  parseHTML() {
    return [{ tag: "div[data-baseforge-block-embed]", getAttrs: (node) => ({ href: (node as HTMLElement).getAttribute("data-baseforge-block-embed") || "" }) }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes(HTMLAttributes, { "data-baseforge-block-embed": HTMLAttributes.href }), parseMindMapEmbedHref(HTMLAttributes.href || "") ? "思维导图" : parseBoardEmbedHref(HTMLAttributes.href || "") ? "画板" : parseSheetEmbedHref(HTMLAttributes.href || "") ? "轻量表格" : "引用块"];
  },
  addNodeView() { return ReactNodeViewRenderer(BlockEmbedNodeView); },
  addInputRules() {
    return [nodeInputRule({ find: EMBED_RE, type: this.type, getAttributes: (match) => ({ href: match[1] }) })];
  },
});

export { BlockEmbedCard };
