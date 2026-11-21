import {
  normalizeTiptapAttachmentSources,
  reportTransientNoteImageSource,
} from "@/lib/noteContentPersistence";
import { repairTiptapJson } from "@/lib/tiptapSchemaRepair";
import { detectFormat as detectContentFormat, markdownToHtml as mdToFullHtml } from "@/lib/contentFormat";
import { markdownToSimpleHtml } from "@/lib/importService";

/**
 * 编辑器内容的解析与序列化（纯函数）。
 *
 * 从 TiptapEditor.tsx 抽出：这些函数是"编辑器内部 JSON/HTML 世界"和
 * "持久化字符串"之间的转换层，不依赖任何 React 状态。
 * 抽出来的好处是能被单独测试，并且主文件只剩组件逻辑。
 */

/**
 * 把附件信息渲染成一段「可粘附进 Tiptap 内容」的 HTML 链接。
 *
 * 形态：
 *   <a href="/api/attachments/<id>" download="<filename>"
 *      data-attachment="1" data-size="<bytes>"
 *      target="_blank" rel="noopener noreferrer">📎 filename (大小)</a>
 *
 * 设计点：
 *   - 用相对 URL：与图片一致，避免把 lite 模式下的远端 host 写进 notes.content；
 *     渲染端 / 分享页可以由 resolveAttachmentUrl 自动补 origin。
 *   - download 属性 + 后端 Content-Disposition 双保险，浏览器点击触发下载。
 *   - data-attachment="1" 给将来"换成自定义节点视图"留个抓手（识别一段链接是否
 *     源自附件上传），不影响导出/分享/SSR。
 *   - filename 通过 escapeHtml 双重转义；data-size 是纯数字。
 */
export function buildAttachmentLinkHtml(filename: string, url: string, size: number): string {
  const safeName = escapeHtml(filename || "attachment");
  const safeUrl = escapeHtml(url);
  const sizeLabel = formatBytes(size);
  // 加 \u00a0(NBSP) + 一个普通空格，避免后续 typing 紧贴链接末尾导致光标卡在 mark 边界
  return `<a href="${safeUrl}" download="${safeName}" data-attachment="1" data-size="${size}" target="_blank" rel="noopener noreferrer">📎 ${safeName} (${sizeLabel})</a>&nbsp;`;
}

export function escapeHtml(s: string): string {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(kb < 10 ? 1 : 0)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(mb < 10 ? 1 : 0)} MB`;
  const gb = mb / 1024;
  return `${gb.toFixed(gb < 10 ? 2 : 1)} GB`;
}

/**
 * 检测粘贴的多行纯文本是否看起来像代码/命令，而非中文自然语言段落。
 *
 * 策略：计算"中文字符密度"——如果文本中中文字符占比较高，说明是自然语言文本，
 * 不应自动包成 codeBlock。同时检测一些代码特征（缩进、大括号、分号结尾等）。
 *
 * 用例对比：
 *   - 代码：`const x = 1;\nif (x) {\n  return;\n}`       → true（无中文，有代码特征）
 *   - 运维文档：`#查看raid信息\nyum install megacli -y\n通过命令...` → false（中文占比高）
 *   - shell 命令：`ls -la\ncd /tmp\nmkdir test`           → true（无中文，命令格式）
 */
export function looksLikeCode(text: string): boolean {
  // 统计中文字符数量（CJK统一汉字 + 扩展）
  const cjkChars = text.match(/[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]/g);
  const cjkCount = cjkChars ? cjkChars.length : 0;
  // 统计非空白可见字符总数
  const visibleChars = text.replace(/\s/g, "").length;
  if (visibleChars === 0) return false;

  const cjkRatio = cjkCount / visibleChars;

  // 如果中文字符占比 > 20%，大概率是自然语言文本而非代码
  if (cjkRatio > 0.2) return false;

  // 如果中文字符占比 > 8% 且没有明显的代码特征，也不当做代码
  if (cjkRatio > 0.08) {
    const lines = text.split("\n");
    let codeSignals = 0;
    for (const line of lines) {
      const trimmed = line.trimEnd();
      // 缩进（至少2空格或tab开头）
      if (/^(\s{2,}|\t)/.test(line) && trimmed.length > 0) codeSignals++;
      // 行尾分号、大括号
      if (/[;{}]\s*$/.test(trimmed)) codeSignals++;
      // 赋值语句
      if (/[=!<>]=|=>|->/.test(trimmed)) codeSignals++;
      // 函数调用 xxx(...)
      if (/\w+\(.*\)\s*[;{]?\s*$/.test(trimmed)) codeSignals++;
    }
    // 如果代码特征不够多，不当做代码
    if (codeSignals < lines.length * 0.3) return false;
  }

  return true;
}

/**
 * 检测粘贴的文本是否包含 Markdown 格式标记
 * 通过匹配多种 Markdown 语法特征来判断
 */
export function looksLikeMarkdown(text: string): boolean {
  // 短路：图片 / 链接 Markdown 语法在自然文本里几乎不会自然出现，一旦
  // 命中立刻判定为 Markdown。这是为了配合 AI 写作助手的"格式化"路径：
  // 若用户只选了一段含链接的短文本，AI 输出依然可能是单段，按下方累计
  // 评分仅 1~2 分（链接 +1、粗体 +1）拿不到 3 分阈值，就会被当纯文本
  // 插入 → 链接 URL 被吞掉。这条短路把这种情况兜住。
  if (/!\[[^\]]*\]\([^)\s]+(?:\s+"[^"]*")?\)/.test(text)) return true;  // 图片 ![](url)
  if (/(?<!!)\[[^\]]+\]\([^)\s]+(?:\s+"[^"]*")?\)/.test(text)) return true;  // 链接 [](url)

  const lines = text.split("\n");
  let score = 0;

  for (const line of lines) {
    const trimmed = line.trim();
    // 标题：# ## ###
    if (/^#{1,6}\s+.+/.test(trimmed)) score += 2;
    // 代码块开始/结束：``` 或 ~~~
    else if (/^(`{3,}|~{3,})/.test(trimmed)) score += 2;
    // 表格行：| xxx | xxx |
    else if (/^\|.+\|$/.test(trimmed)) score += 2;
    // 表格分隔行：|---|---|
    else if (/^\|[\s:]*-{2,}[\s:]*\|/.test(trimmed)) score += 3;
    // 无序列表：- xxx 或 * xxx（排除分隔线）
    else if (/^[-*+]\s+(?!\[[ xX]\])/.test(trimmed) && !/^[-*_]{3,}$/.test(trimmed)) score += 1;
    // 有序列表：1. xxx
    else if (/^\d+\.\s+/.test(trimmed)) score += 1;
    // 引用块：> xxx
    else if (/^>\s+/.test(trimmed)) score += 1;
    // 粗体：**xxx**
    else if (/\*\*.+?\*\*/.test(trimmed)) score += 1;
    // 行内代码：`xxx`
    else if (/`.+?`/.test(trimmed)) score += 0.5;
    // 链接：[xxx](url)
    else if (/\[.+?\]\(.+?\)/.test(trimmed)) score += 1;
    // 任务列表：- [x] 或 - [ ]
    else if (/^[-*]\s+\[[ xX]\]\s+/.test(trimmed)) score += 2;
    // 水平线：--- *** ___
    else if (/^(---|\*\*\*|___)$/.test(trimmed)) score += 1;
  }

  // 得分阈值：至少需要 3 分才认为是 Markdown 内容
  // 单独的一行粗体或行内代码不应触发转换
  return score >= 3;
}

/**
 * 解析笔记内容为 Tiptap 可用的 doc 结构
 *
 * 输入可能是：
 *   1) Tiptap ProseMirror JSON 字符串（老笔记 / Tiptap 保存的）
 *   2) HTML 字符串（极少，历史导入路径）
 *   3) Markdown 字符串（MD 编辑器保存的 → 切回富文本时）
 *   4) 纯文本 / 空
 *
 * 关键点：
 *   - MD 分支必须先转 HTML 再交给 Tiptap，否则标题/列表/代码块等结构
 *     全部塌缩成一段纯文本 → 用户切回富文本后修改/保存时实际丢失了结构。
 *   - MD → HTML 优先用 `contentFormat.markdownToHtml`（基于 @lezer/markdown + GFM），
 *     覆盖表格、任务列表、删除线、setext 标题、嵌套列表、块级 HTML 等；
 *     失败时才降级到 `markdownToSimpleHtml`（逐行扫描，功能更弱但更宽松）。
 *     此前一律走 simpleHtml → GFM 表格 / 删除线等切到 RTE 后会丢失结构。
 *   - MD 识别与 contentFormat.detectFormat 保持一致：JSON 合法 + 含 Tiptap
 *     文档特征才认 tiptap-json，否则一律按 MD 处理（原先兜底只保留纯文本，
 *     是"切到富文本内容丢失"的直接原因）。
 */
export function isEmptyParagraphNode(node: any): boolean {
  return node?.type === "paragraph" && (!Array.isArray(node.content) || node.content.length === 0);
}

export function isImageParagraphNode(node: any): boolean {
  if (!node) return false;
  if (node.type === "image") return true;
  if (node.type !== "paragraph" || !Array.isArray(node.content)) return false;

  const firstMeaningfulChild = node.content.find((child: any) => {
    if (child?.type !== "text") return true;
    return String(child.text ?? "").trim() !== "";
  });

  return firstMeaningfulChild?.type === "image";
}

export function removeEmptyParagraphsBeforeImages(doc: any): any {
  if (!doc || doc.type !== "doc" || !Array.isArray(doc.content)) return doc;

  let changed = false;
  const cleaned: any[] = [];
  for (const node of doc.content) {
    if (isImageParagraphNode(node)) {
      while (cleaned.length > 0 && isEmptyParagraphNode(cleaned[cleaned.length - 1])) {
        cleaned.pop();
        changed = true;
      }
    }
    cleaned.push(node);
  }

  return changed ? { ...doc, content: cleaned.length > 0 ? cleaned : [{ type: "paragraph" }] } : doc;
}

export function parseContent(content: string): any {
  if (!content || content === "{}") {
    return { type: "doc", content: [{ type: "paragraph" }] };
  }
  if (typeof content !== "string") return content;

  const trimmed = content.trim();

  // 1) Tiptap JSON：宽松尝试 parse，成功且长得像 doc 才接受
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed);
      if (
        parsed &&
        typeof parsed === "object" &&
        !Array.isArray(parsed) &&
        (parsed.type === "doc" ||
          (typeof parsed.type === "string" && Array.isArray(parsed.content)))
      ) {
        // 历史脏 JSON 修复：早期导入路径可能写入了 schema 不合法的 doc
        // （典型：表格 content 不满足 contentMatch）。直接喂给 setContent
        // 不会立刻报错，但任何后续 transaction 都会触发 contentMatchAt 崩溃。
        // 这里走一遍 headless Editor 的 schema fixup 兜底，~10-20ms 切笔记
        // 时一次开销，用户无感。详见 tiptapSchemaRepair.ts 顶部注释。
        let persistentDocument = parsed;
        try {
          persistentDocument = normalizeTiptapAttachmentSources(parsed);
        } catch (error) {
          // 无可靠 attachmentId 的历史 blob 仍允许打开以便诊断，但后续保存边界会拒绝覆盖。
          reportTransientNoteImageSource(error, { operation: "parseTiptapContent" });
        }
        return removeEmptyParagraphsBeforeImages(repairTiptapJson(persistentDocument));
      }
      // 是合法 JSON 但不是 Tiptap doc → 当 MD / 纯文本继续往下走
    } catch {
      /* 不是合法 JSON，继续下一分支 */
    }
  }

  // 2) HTML 字符串：Tiptap 直接能吃
  if (/^<\w/.test(trimmed)) {
    return content;
  }

  // 3) Markdown / 纯文本 → 转 HTML 再交给 Tiptap
  //
  //   首选 contentFormat.markdownToHtml：与 MarkdownEditor 同源的 @lezer/markdown + GFM
  //   解析器，覆盖标题 / 列表 / 任务列表 / 表格 / 引用 / 代码块 / 水平线 / 链接 / 图片 /
  //   删除线 / 内嵌 HTML 等全部语法，且格式识别与 detectFormat 保持一致。
  //
  //   降级到 importService.markdownToSimpleHtml：只覆盖少数基本语法，且对复杂嵌套
  //   结构容易塌缩。当 mdToFullHtml 抛错（理论上不会）或返回空时才走它。
  try {
    // detectFormat 能把 "{ foo" 这种以 { 开头但不是 JSON 的内容识别为 md；
    // empty/html 也会在这里被分类。html 已经在上面处理过，empty 就直接返回空 doc。
    const fmt = detectContentFormat(content);
    if (fmt === "empty") {
      return { type: "doc", content: [{ type: "paragraph" }] };
    }
    // md / html 两种都尝试用完整 parser（html 走 markdownToHtml 时会被当作块级 HTML
    // 原样传递，兼容）。Tiptap 随后会 parseHTML。
    const html = mdToFullHtml(content);
    if (html && html.trim()) return html;
  } catch (err) {
    console.warn("[TiptapEditor] markdownToHtml(full) failed, falling back to simpleHtml:", err);
  }

  try {
    const html = markdownToSimpleHtml(content);
    if (html && html.trim()) return html;
  } catch (err) {
    console.warn("[TiptapEditor] markdownToSimpleHtml failed, fallback to text:", err);
  }

  // 兜底：纯文本段落
  return {
    type: "doc",
    content: [{ type: "paragraph", content: [{ type: "text", text: content }] }],
  };
}
