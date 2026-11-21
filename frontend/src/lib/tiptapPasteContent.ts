import { saveAs } from "file-saver";
import { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { isAndroidNative, saveImageToGallery } from "@/lib/nativeImageSave";

/** wiki 双链 `[[note:<uuid>#blk:<id>|<alias>]]` 的解析正则 */
export const NOTE_WIKI_LINK_RE = /\[\[note:([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})(?:#blk:([a-zA-Z0-9_-]+))?(?:\|((?:\\\]|[^\]])*))?\]\]/g;


/**
 * 粘贴路径上的纯函数集合。
 *
 * 全部从 TiptapEditor.tsx 抽出：这些函数不持有任何 React 状态，只做 DOM 片段
 * 的清洗与修补（Word/RTF/网页复制、图片急救、wiki 双链识别）。抽出来后
 * 主文件只保留组件逻辑，也方便针对粘贴行为写纯函数单测。
 */

export function appendImageExtension(filename: string, mimeType: string): string {
  if (/\.[a-z0-9]{2,5}$/i.test(filename)) return filename;
  const ext = mimeType.includes("jpeg") || mimeType.includes("jpg")
    ? "jpg"
    : mimeType.includes("webp") ? "webp" : "png";
  return `${filename}.${ext}`;
}

export async function saveImageBlobSource(src: string, filename: string): Promise<void> {
  const resp = await fetch(src);
  if (!resp.ok) throw new Error(`fetch failed: ${resp.status}`);
  const blob = await resp.blob();
  const mimeType = blob.type || "image/png";
  const fileName = appendImageExtension(filename, mimeType);
  if (isAndroidNative()) {
    await saveImageToGallery({ blob, fileName, mimeType });
    return;
  }
  saveAs(blob, fileName);
}

export function parsePastedWikiNoteLinks(text: string, fallbackTitle: string): HTMLDivElement | null {
  NOTE_WIKI_LINK_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  let lastIndex = 0;
  let found = false;
  const wrapper = document.createElement("div");

  while ((match = NOTE_WIKI_LINK_RE.exec(text)) !== null) {
    found = true;
    if (match.index > lastIndex) {
      wrapper.appendChild(document.createTextNode(text.slice(lastIndex, match.index)));
    }

    const [, noteId, blockId, rawTitle] = match;
    const title = (rawTitle || fallbackTitle).replace(/\\]/g, "]");
    const anchor = document.createElement("a");
    anchor.setAttribute("href", blockId ? `note:${noteId}#blk:${blockId}` : `note:${noteId}`);
    anchor.setAttribute("rel", `noopener noreferrer nofollow baseforge-title-${rawTitle ? "alias" : "auto"}`);
    anchor.textContent = title || fallbackTitle;
    wrapper.appendChild(anchor);
    lastIndex = match.index + match[0].length;
  }

  if (!found) return null;
  if (lastIndex < text.length) {
    wrapper.appendChild(document.createTextNode(text.slice(lastIndex)));
  }
  return wrapper;
}

// ---------------------------------------------------------------------------
// ProseMirror 防御性补丁：避免 "Position X out of range" RangeError 导致崩溃
// ---------------------------------------------------------------------------
// 背景：
//   ProseMirror 的 DOMObserver 在某些情况下（如中文 IME composition、React
//   NodeView 的 DOM 结构与 PM 文档树短暂不一致、inputRule 引起的节点类型转换
//   等）会调用 Node.resolve(pos) 解析一个越界（常为负数）的位置，直接抛出
//   未被捕获的 RangeError，导致整个编辑器崩溃、页面显示异常。
//
// 思路：
//   覆盖 Node.prototype.resolve，对越界位置钳制到 [0, content.size] 范围内
//   再调用原实现。对于绝大多数场景：
//     - 合法位置：行为完全不变（走原 resolve 路径）。
//     - 越界位置：返回一个合法端点的 ResolvedPos，而不是抛错崩溃。
//
//   这与 PM 的设计哲学兼容：它会在下一次事务中通过 DOMObserver 重新同步 DOM
//   与文档树，通常一瞬即恢复一致；而崩溃后编辑器无法继续操作，用户必须刷新。
//
// 这是全局一次性补丁，使用 Symbol 防重复应用。
// ---------------------------------------------------------------------------
const RESOLVE_PATCHED = Symbol.for("baseforge.pm.resolve.patched");
if (!(ProseMirrorNode.prototype as any)[RESOLVE_PATCHED]) {
  const originalResolve = ProseMirrorNode.prototype.resolve;
  ProseMirrorNode.prototype.resolve = function patchedResolve(pos: number) {
    const size = this.content.size;
    if (pos < 0 || pos > size) {
      // 位置越界：钳制到合法范围，避免抛 RangeError 崩溃。
      // 记录一次警告方便排查，但不中断用户输入。
      if (typeof console !== "undefined" && console.warn) {
        console.warn(
          `[PM Patch] resolve() called with out-of-range position ${pos} (valid: 0..${size}); clamped.`
        );
      }
      const clamped = Math.max(0, Math.min(size, pos));
      return originalResolve.call(this, clamped);
    }
    return originalResolve.call(this, pos);
  };
  (ProseMirrorNode.prototype as any)[RESOLVE_PATCHED] = true;
}

// ---------------------------------------------------------------------------
// 粘贴 HTML 归一化：把"伪多行段落"拆成真正的多个 <p>
// ---------------------------------------------------------------------------
// 很多来源（微信/QQ/钉钉/飞书网页复制、Word、部分浏览器富文本）在 clipboard
// 的 text/html 里会把多行文本序列化成：
//     <p>行1<br>行2<br>行3</p>          ← 同一段落内多个 <br>
//     <div>行1</div><div>行2</div>       ← 多个 <div> 当段落
// 这种结构粘到 Tiptap 后 ProseMirror 会解析成**一个 paragraph 节点里多个
// hardBreak**，视觉上是多行，但块级操作（toggleHeading / setParagraph /
// blockquote）会把**整段**转换，就出现"只选一行却整段变标题"的 bug。
//
// 这里在粘贴进入 PM DOMParser 之前，把顶层的 <br> 拆成段落边界、把 <div>
// 统一升级为 <p>，让 PM 看到的是真正的多段落结构。
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// rescuePastedImages：从论坛 / 懒加载页面复制 HTML 时，<img src> 经常是
// 1×1 占位图（如 Discuz 的 static/image/common/none.gif），真正的图片地址
// 藏在 file / zoomfile / data-src / data-original / data-lazy-src 等自定义
// 属性里。这里把这些属性值"救"回到 src，并尝试把相对路径补成绝对 URL，
// 避免粘贴后图片完全消失或显示成 1×1 透明块。
//
// 选择第一个非空的"看起来像真正图片地址"的属性值；若 src 已经是绝对的
// http(s)/data:/blob: URL 则保留不动（不覆盖用户原本就正常的图）。
//
// 返回值：{ total, rescued, failed }
//   total   - 处理到的 <img> 总数
//   rescued - 从 data-src / file / srcset 等候选属性救回真实地址的 <img> 数
//   failed  - 仍然没有可用 src 的 <img>（通常是原网页图片还没加载完就被复制）
// ---------------------------------------------------------------------------
export type RescueStats = { total: number; rescued: number; failed: number };
export function rescuePastedImages(root: Element): RescueStats {
  const stats: RescueStats = { total: 0, rescued: 0, failed: 0 };
  // 1) 先扫一遍找出本片段内"任意一个绝对 URL 的 origin"，作为相对路径的 base。
  //    优先用 <a href>/<link href>/已经是绝对地址的 <img src>，因为 Discuz
  //    复制过来的 HTML 往往带有指向源站的链接（如附件下载链接）。
  let pasteBaseOrigin: string | null = null;
  const pickOrigin = (raw: string | null) => {
    if (pasteBaseOrigin || !raw) return;
    if (!/^https?:\/\//i.test(raw)) return;
    try {
      pasteBaseOrigin = new URL(raw).origin;
    } catch {
      /* ignore malformed */
    }
  };
  root.querySelectorAll("a[href]").forEach((a) => pickOrigin(a.getAttribute("href")));
  root.querySelectorAll("img").forEach((img) => {
    pickOrigin(img.getAttribute("src"));
    pickOrigin(img.getAttribute("file"));
    pickOrigin(img.getAttribute("zoomfile"));
    pickOrigin(img.getAttribute("data-src"));
    pickOrigin(img.getAttribute("data-original"));
  });

  // 2) 占位图特征：Discuz/typecho/常见 lazyload 库都用极小的 gif/png 占位，
  //    或干脆 src 为空、为 about:blank。命中即视为"需要救援"。
  const isPlaceholderSrc = (src: string | null): boolean => {
    if (!src) return true;
    const s = src.trim();
    if (!s || s === "about:blank") return true;
    // data:image/gif;base64,R0lGODlh...（1×1 透明 gif/png 占位）
    if (/^data:image\/(gif|png);base64,/i.test(s) && s.length < 200) return true;
    // Discuz 标准占位
    if (/\/none\.gif(\?|$)/i.test(s)) return true;
    if (/\/(blank|placeholder|spacer|grey|loading)\.(gif|png|svg)(\?|$)/i.test(s)) return true;
    return false;
  };

  // 3) 把相对/协议相对路径补成绝对 URL（找不到 base 则保持原样，让浏览器自行决定）
  const toAbsolute = (url: string): string => {
    const u = url.trim();
    if (!u) return u;
    if (/^(https?:|data:|blob:)/i.test(u)) return u;
    if (u.startsWith("//")) return `https:${u}`;
    if (!pasteBaseOrigin) return u;
    if (u.startsWith("/")) return `${pasteBaseOrigin}${u}`;
    return `${pasteBaseOrigin}/${u.replace(/^\.?\//, "")}`;
  };

  // 从 srcset 字符串中挑一个 URL（优先最高分辨率）。
  //   "url1 1x, url2 2x"  → url2
  //   "url1 320w, url2 1280w" → url2
  //   "url1"              → url1
  const pickFromSrcset = (raw: string | null): string | null => {
    if (!raw) return null;
    const entries = raw
      .split(",")
      .map((e) => e.trim())
      .filter(Boolean)
      .map((e) => {
        // 允许 URL 内含空格（罕见）；取最后一段做 descriptor
        const m = e.match(/^(\S+)(?:\s+(\S+))?$/);
        if (!m) return null;
        const url = m[1];
        const desc = (m[2] || "").toLowerCase();
        let weight = 0;
        if (desc.endsWith("w")) weight = parseFloat(desc);
        else if (desc.endsWith("x")) weight = parseFloat(desc) * 1000; // 粗略统一量纲
        else weight = 0;
        return { url, weight };
      })
      .filter((x): x is { url: string; weight: number } => !!x);
    if (entries.length === 0) return null;
    entries.sort((a, b) => b.weight - a.weight);
    return entries[0].url;
  };

  // 4) 救援每一个 <img>：按优先级挑一个有效的真实地址覆盖到 src
  root.querySelectorAll("img").forEach((img) => {
    stats.total += 1;
    const currentSrc = img.getAttribute("src");
    // src 已经是合法且非占位的远端/data URL → 不动
    //   注意：file:// 不算合法（浏览器出于安全限制不会加载），
    //   Word 复制过来的 <img src="file:///C:/Users/.../clip_image001.png"> 必须走救援流程。
    if (currentSrc && /^(https?:|data:|blob:)/i.test(currentSrc) && !isPlaceholderSrc(currentSrc)) {
      return;
    }
    // 候选属性顺序：Discuz 的 zoomfile（点击放大原图）> file > 通用 lazyload 属性
    // 覆盖主流懒加载库与站点：lazysizes、lozad、jQuery.lazyload、微信公众号、
    // CSDN、简书、掘金、知乎、博客园、Medium 等
    const candidates = [
      "zoomfile",
      "file",
      "data-src",
      "data-original",
      "data-lazy-src",
      "data-actualsrc",
      "data-echo",
      "data-raw-src",
      "data-original-src",
      "data-src-large",
      "data-src-hd",
      "data-hires",
      "data-full",
      "data-url",
      "data-href",
    ];
    let picked: string | null = null;
    for (const attr of candidates) {
      const v = img.getAttribute(attr);
      if (v && v.trim()) {
        picked = v.trim();
        break;
      }
    }
    // 从 data-srcset / srcset 挑最大尺寸
    if (!picked) {
      picked = pickFromSrcset(img.getAttribute("data-srcset"))
        || pickFromSrcset(img.getAttribute("srcset"));
    }
    // 从父层 <picture> 的 <source srcset> 挑最大尺寸
    if (!picked) {
      const picture = img.closest("picture");
      if (picture) {
        const sources = Array.from(picture.querySelectorAll("source"));
        for (const s of sources) {
          const url = pickFromSrcset(s.getAttribute("srcset"))
            || pickFromSrcset(s.getAttribute("data-srcset"));
          if (url) {
            picked = url;
            break;
          }
        }
      }
    }
    // 候选都没有，但当前 src 是相对路径（非占位）→ 也尝试补全
    if (!picked && currentSrc && !isPlaceholderSrc(currentSrc)) {
      picked = currentSrc;
    }
    if (!picked) {
      // 救不回来，记一笔（常见来源：
      //   a) 懒加载网页图片未加载完；
      //   b) Word/WPS 复制而来 —— HTML 里 <img src="file:///..."> 浏览器无法加载）
      // 从片段中移除该 <img>，避免最终笔记里出现破图图标。
      stats.failed += 1;
      img.remove();
      return;
    }
    const abs = toAbsolute(picked);
    if (abs && /^(https?:|data:|blob:)/i.test(abs)) {
      img.setAttribute("src", abs);
      // 顺手清掉 file:// 的 data-* 与 srcset，避免干扰下游
      img.removeAttribute("srcset");
      stats.rescued += 1;
    } else {
      stats.failed += 1;
      img.remove();
    }
  });

  // 5) Discuz 把 <img> 包在 <ignore_js_op> 里（一个 Discuz 自造标签，
  //    PM schema 认不出会被丢，连带 <img> 一起丢）。这里把它替换为 <span>。
  root.querySelectorAll("ignore_js_op").forEach((el) => {
    const span = el.ownerDocument.createElement("span");
    while (el.firstChild) span.appendChild(el.firstChild);
    el.replaceWith(span);
  });

  return stats;
}

// ---------------------------------------------------------------------------
// isWordLikeHtml：判断剪贴板 HTML 是否来自 Microsoft Word / WPS / Outlook
// ---------------------------------------------------------------------------
// Office 系产品在写剪贴板 HTML 时有非常稳定的"指纹"：
//   - <html xmlns:o="urn:schemas-microsoft-com:office:office"> 等 Office 命名空间
//   - CSS class 带 Mso 前缀（MsoNormal、MsoListParagraph 等）
//   - 专有标签：<o:p>、<v:shape>、<v:imagedata>
//   - 注释 "ProgId" 指示 MS Office HTML
//   - <img src="file:///..."> 指向 Word 临时目录的本地图片（复制到其他程序后不可访问）
//
// 识别这些来源是为了在图片丢失时给出**更有针对性**的提示，告诉用户
// "Word 粘贴带不过来图片，请改用导入 Word 文档"。
// ---------------------------------------------------------------------------
export function isWordLikeHtml(html: string): boolean {
  if (!html) return false;
  const head = html.slice(0, 4096); // 指纹基本都在头部，避免扫全量大块
  return (
    /xmlns:o="urn:schemas-microsoft-com:office/i.test(head) ||
    /xmlns:w="urn:schemas-microsoft-com:office:word/i.test(head) ||
    /<meta[^>]+content=["']?[^"']*Microsoft[^"']*Word/i.test(head) ||
    /ProgId["']?\s*=?\s*["']?Word\.Document/i.test(head) ||
    /class=["'][^"']*Mso[A-Z]/i.test(html) ||
    /<o:p[\s>/]/i.test(html) ||
    /<v:imagedata\b/i.test(html) ||
    /<v:shape\b/i.test(html)
  );
}

// ---------------------------------------------------------------------------
// extractImagesFromRtf：从 Word/WPS 粘贴的 RTF 里提取内联图片。
//
// 背景：Word 全选复制时，text/html 里的 <img> src 通常是 "file:///C:/Users/
// .../clip_image001.png" 等本地路径（浏览器出于安全限制无法加载），而真正
// 的图像二进制放在同时携带的 text/rtf 中，以 \pngblip 或 \jpegblip 开头、
// 后跟一大段十六进制字符、以 `}` 结束。腾讯文档 / Google Docs 粘贴能保留
// 图片就是因为它们解析了 RTF 通道。
//
// 返回顺序的 data URL 数组，与 HTML 里 <img> 出现顺序一一对应。
// ---------------------------------------------------------------------------
export function hexToBase64(hex: string): string {
  // hex 字符串转 Uint8Array 再转 base64。采用分块 String.fromCharCode
  // 避免一次性 apply 超大数组栈溢出。
  const clean = hex.replace(/[^0-9a-fA-F]/g, "");
  const len = Math.floor(clean.length / 2);
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = parseInt(clean.substr(i * 2, 2), 16);
  }
  let binary = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode.apply(
      null,
      Array.from(bytes.subarray(i, i + CHUNK))
    );
  }
  return btoa(binary);
}

export function extractImagesFromRtf(rtf: string): string[] {
  const result: string[] = [];
  if (!rtf || rtf.length === 0) return result;
  // 以 \pict 块为单位扫描（Word 每张图都包在 {\pict ... } 里）。
  // 正则说明：
  //   \{\\\*?\\?pict      匹配 "{\pict" 或 "{\*\pict"（兼容部分写法）
  //   [\s\S]*?            非贪婪匹配块内内容
  //   (\\pngblip|\\jpegblip)   图片格式标识
  //   ([\s\S]*?)          捕获十六进制（含空白和换行）
  //   \}                  块结束
  // 用简化版：直接定位 \pngblip / \jpegblip，然后往后读十六进制直到遇到
  // 非 hex（通常是 `}` 或控制字）。这样对嵌套 {} 容忍度更高。
  const re = /\\(pngblip|jpegblip)[^}]*?([0-9a-fA-F\s]{32,})/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(rtf)) !== null) {
    const format = m[1] === "pngblip" ? "png" : "jpeg";
    const hex = m[2];
    try {
      const b64 = hexToBase64(hex);
      if (b64.length > 0) {
        result.push(`data:image/${format};base64,${b64}`);
      }
    } catch {
      /* 单张图损坏不影响其他 */
    }
  }
  return result;
}

// 把 HTML 里的占位 <img>（file:///、v:imagedata、空 src 等）按出现顺序
// 替换成从 RTF 提取出来的 data URL。返回替换后的 HTML。
// 若 rtfImages 数量少于 HTML 里的 <img>，多出来的 <img> 保持原样（让后续
// rescue 流程去清理 / 标记为 failed）。
export function mergeRtfImagesIntoHtml(html: string, rtfImages: string[]): string {
  if (!rtfImages.length || !html) return html;
  try {
    const doc = new DOMParser().parseFromString(
      `<div id="__root">${html}</div>`,
      "text/html"
    );
    const root = doc.getElementById("__root");
    if (!root) return html;
    // Word 有时会用 <v:imagedata src="file://..."/>（VML）承载图片占位，
    // 这些节点本身不是 <img>；但它们通常被 <img> 包裹或与 <img> 成对出现。
    // 这里只按顺序替换普通 <img> 的 src，已能覆盖 Word 的主流情况。
    const imgs = Array.from(root.querySelectorAll("img"));
    let cursor = 0;
    for (const img of imgs) {
      if (cursor >= rtfImages.length) break;
      const src = img.getAttribute("src") || "";
      // 只替换"显然无法加载"的占位：file:///、空、vml 协议等。
      // 若 src 已经是 http/https/data/blob，保留不动。
      const needReplace =
        !src ||
        /^file:\/\//i.test(src) ||
        /^about:/i.test(src) ||
        src.trim().length === 0;
      if (needReplace) {
        img.setAttribute("src", rtfImages[cursor]);
        cursor += 1;
      }
    }
    return root.innerHTML;
  } catch {
    return html;
  }
}

export function normalizePastedHtmlForBlocks(html: string): { html: string; imageStats: RescueStats; isWordSource: boolean } {
  const empty: RescueStats = { total: 0, rescued: 0, failed: 0 };
  if (!html) return { html, imageStats: empty, isWordSource: false };
  const isWordSource = isWordLikeHtml(html);
  try {
    const doc = new DOMParser().parseFromString(`<div id="__root">${html}</div>`, "text/html");
    const root = doc.getElementById("__root");
    if (!root) return { html, imageStats: empty, isWordSource };

    // 0) 先抢救图片：把 Discuz / 懒加载站点中藏在 file/zoomfile/data-src
    //    等属性里的"真正图片地址"提升到 src，并补全相对路径，
    //    避免后续 PM DOMParser 把"src 是占位 / 空 / 相对路径"的 <img> 节点丢掉。
    const imageStats = rescuePastedImages(root);

    // 1) 顶层 <div> 直接替换为 <p>（保留内部内联内容）
    //    注意只处理"直接子节点层"，不递归改动引用/表格内的 <div>。
    Array.from(root.children).forEach((child) => {
      if (child.tagName === "DIV") {
        const p = doc.createElement("p");
        while (child.firstChild) p.appendChild(child.firstChild);
        child.replaceWith(p);
      }
    });

    // 2) 递归遍历 block 元素内部：<p>/<h1..h6>/<li>/<blockquote> 里若出现顶层 <br>，
    //    就按 <br> 切成多个同类型的兄弟节点（对 <p> 最常见，对标题也适用）。
    const splitByTopLevelBr = (el: Element) => {
      const brs = Array.from(el.children).filter((c) => c.tagName === "BR");
      if (brs.length === 0) return;
      const parent = el.parentNode;
      if (!parent) return;
      // 收集每一段内容（按 <br> 切分的内联片段）
      const groups: Node[][] = [[]];
      Array.from(el.childNodes).forEach((n) => {
        if (n.nodeType === 1 && (n as Element).tagName === "BR") {
          groups.push([]);
        } else {
          groups[groups.length - 1].push(n);
        }
      });
      // 丢掉完全空白的首/尾段，中间空段保留为空段落（符合用户视觉预期）
      while (groups.length && isWhitespaceGroup(groups[0])) groups.shift();
      while (groups.length && isWhitespaceGroup(groups[groups.length - 1])) groups.pop();
      if (groups.length <= 1) return; // 没有实际切分效果
      const frag = doc.createDocumentFragment();
      groups.forEach((nodes) => {
        const clone = doc.createElement(el.tagName.toLowerCase());
        // 拷贝属性（保留 class/style 等）
        Array.from(el.attributes).forEach((a) => clone.setAttribute(a.name, a.value));
        nodes.forEach((n) => clone.appendChild(n));
        frag.appendChild(clone);
      });
      parent.replaceChild(frag, el);
    };

    const isWhitespaceGroup = (nodes: Node[]) =>
      nodes.every((n) => n.nodeType === 3 && !(n.nodeValue || "").trim());

    // 只拆顶层 block：<p> <h1..h6>，避免破坏列表/表格/代码块内部结构
    const topBlocks = Array.from(root.querySelectorAll(":scope > p, :scope > h1, :scope > h2, :scope > h3, :scope > h4, :scope > h5, :scope > h6"));
    topBlocks.forEach(splitByTopLevelBr);

    return { html: root.innerHTML, imageStats, isWordSource };
  } catch (e) {
    // 异常时不阻塞粘贴流程，返回原 HTML
    if (typeof console !== "undefined") console.warn("[normalizePastedHtmlForBlocks] failed:", e);
    return { html, imageStats: empty, isWordSource };
  }
}
