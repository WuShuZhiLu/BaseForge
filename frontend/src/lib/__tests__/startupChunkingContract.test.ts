import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

function source(relativeUrl: string) {
  return readFileSync(new URL(relativeUrl, import.meta.url), "utf8");
}

describe("startup chunking contract", () => {
  it("keeps heavy workspace routes behind exact lazy aliases", () => {
    const config = source("../../../vite.config.ts");

    for (const runtime of [
      "LazySharedNoteViewRuntime.tsx",
      "LazyCommandPaletteRuntime.tsx",
      "LazySidebarRuntime.tsx",
      "LazyNavRailRuntime.tsx",
      "LazyNoteListRuntime.tsx",
      "LazyEditorSplitViewRuntime.tsx",
      "LazyTaskCenterRuntime.tsx",
      "LazyMindMapEditorRuntime.tsx",
      "LazyFileManagerRuntime.tsx",
      "LazyShareManagementPageRuntime.tsx",
      "LazyNotebookShareJoinViewRuntime.tsx",
    ]) {
      expect(config).toContain(runtime);
    }
  });

  it("does not combine first-screen UI with archive and Markdown export vendors", () => {
    const config = source("../../../vite.config.ts");

    // 分包名在 vite.config.ts 里用双引号书写，断言跟着配置的书写风格走。
    expect(config).toContain('"vendor-react"');
    expect(config).toContain('"vendor-ui"');
    expect(config).toContain('"vendor-markdown"');
    expect(config).toContain('"vendor-archive"');
    expect(config).not.toContain('"vendor-lib"');
  });

  it("keeps React runtime in its own chunk instead of merging into the editor vendor", () => {
    const config = source("../../../vite.config.ts");

    // react / react-dom / scheduler 必须最先匹配：否则 react-dom/client 会被
    // @tiptap 的正则吞进 vendor-tiptap，让首屏 createRoot 跟着编辑器一起加载。
    const reactRule = config.indexOf('"vendor-react"');
    const tiptapRule = config.indexOf('"vendor-tiptap"');
    expect(reactRule).toBeGreaterThan(-1);
    expect(tiptapRule).toBeGreaterThan(-1);
    expect(reactRule).toBeLessThan(tiptapRule);
  });

  it("loads the editor body through React.lazy", () => {
    const runtime = source("../../components/EditorPaneRuntime.tsx");

    expect(runtime).toContain('React.lazy(() => import("./FormatAwareEditorPane"))');
    expect(runtime).toContain('React.lazy(() => import("./NoteSplitDialog"))');
    expect(runtime).not.toContain('import FormatAwareEditorPane from "./FormatAwareEditorPane"');
  });

  it("keeps public sharing implementations outside the login chunk", () => {
    const sharedRuntime = source("../../components/LazySharedNoteViewRuntime.tsx");

    expect(sharedRuntime).toContain('React.lazy(() => import("./SharedNoteCommentDisplayRuntime"))');
  });

  it("loads command search only when the palette is open", () => {
    const runtime = source("../../components/common/LazyCommandPaletteRuntime.tsx");

    expect(runtime).toContain('React.lazy(() => import("./CommandPalette"))');
    expect(runtime).toContain("if (!props.open) return null");
  });

  it("does not statically import low-frequency feature centers from the entry module", () => {
    const main = source("../../main.tsx");
    const deferredMount = source("../../components/DeferredGlobalFeatureCentersMount.tsx");
    const deferredCenters = source("../../components/DeferredGlobalFeatureCenters.tsx");

    expect(main).toContain("<DeferredGlobalFeatureCentersMount />");
    expect(main).toContain('React.lazy(() => import("./App"))');
    expect(main).toContain('React.lazy(() => import("./components/PublicNotebookView"))');
    for (const staticImport of [
      'import EmbeddingIndexTaskCopyBridge from "./components/EmbeddingIndexTaskCopyBridge"',
      'import MarkdownExperienceBridge from "./components/MarkdownExperienceBridge"',
      'import MindMapAppearanceBridge from "./components/MindMapAppearanceBridge"',
      'import NoteImageExportCenter from "./components/NoteImageExportCenter"',
      'import DocxImportCenter from "./components/DocxImportCenter"',
    ]) {
      expect(main).not.toContain(staticImport);
    }
    expect(deferredMount).toContain('import("./DeferredGlobalFeatureCenters")');
    expect(deferredMount).toContain("baseforge:token-changed");
    for (const deferredImport of [
      'import MarkdownExperienceBridge from "./MarkdownExperienceBridge"',
      'import MindMapAppearanceBridge from "./MindMapAppearanceBridge"',
      'import NoteImageExportCenter from "./NoteImageExportCenter"',
      'import DocxImportCenter from "./DocxImportCenter"',
    ]) {
      expect(deferredCenters).toContain(deferredImport);
    }
  });
});
