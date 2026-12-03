import ts from "typescript";

/**
 * 「界面上会出现的中文」静态扫描（I18N-GOVERNANCE 护栏的唯一判据）。
 *
 * 为什么不是"源码里有中文就报"：源码里的中文有一大半根本不上屏——解析词表、
 * 预置数据、格式模板、内部标识、日志与错误消息。把它们算成欠账，会逼着以后
 * 的批次去改不该改的东西，真正该改的 UI 文案反而被稀释。
 *
 * 所以这里按 AST 只认**会渲染**的位置：
 *   1. JSX 文本节点（`<div>保存</div>`）
 *   2. JSX 属性里的中文字符串：title / aria-label / placeholder / alt / label
 *   3. 用户可见的调用参数：toast.* / alert / confirm / setXxxError / notify
 *   4. `t("key", { defaultValue: "中文" })` —— key 缺英文时会原样上屏
 *   5. 对象属性名为 label/text/title/desc/placeholder… 的中文字面量（菜单/选项常量表）
 *
 * 明确不算：注释（AST 里本来就没有）、console.*、throw new Error、裸字符串数组
 * （词表/预置内容）、className、事件名、路由路径。
 */

/** 只认这些属性名上的中文——它们会直接显示或被读屏朗读。 */
const UI_ATTRS = new Set([
  "title",
  "aria-label",
  "ariaLabel",
  "aria-description",
  "placeholder",
  "alt",
  "label",
]);

/** 属性名为这些时，字面量通常是给用户看的文案（常量表 / 选项 / 空状态）。 */
const UI_COPY_PROPS = new Set([
  "label",
  "text",
  "title",
  "desc",
  "description",
  "name",
  "placeholder",
  "hint",
  "empty",
  "emptyText",
  "unit",
  "ariaLabel",
]);

/** 这些调用的第一个字符串参数会上屏。 */
const UI_CALLS = new Set([
  "alert",
  "confirm",
  "notify",
  "toast.error",
  "toast.success",
  "toast.info",
  "toast.warning",
  "toast.loading",
  "toast.message",
  "message.error",
  "message.success",
  "message.info",
  "message.warning",
]);

/** `setError` / `setSaveError` / `setPasswordError` 这类 setter 的入参会上屏。 */
const UI_SETTER = /^set[A-Za-z]*(Error|Notice|Hint|Message)$/;

const CJK = /[\u3400-\u9fff]/u;

export interface UiChineseHit {
  /** 1-based 行号 */
  line: number;
  /** 命中位置的简短说明，用于失败信息里指路 */
  reason: string;
}

function lineOf(sourceFile: ts.SourceFile, node: ts.Node): number {
  return sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1;
}

function textOf(node: ts.Node, sourceFile: ts.SourceFile): string {
  return node.getText(sourceFile);
}

function containsCjk(node: ts.Node, sourceFile: ts.SourceFile): boolean {
  return CJK.test(textOf(node, sourceFile));
}

function callName(node: ts.CallExpression, sourceFile: ts.SourceFile): string {
  const target = node.expression;
  if (ts.isIdentifier(target)) return target.text;
  if (ts.isPropertyAccessExpression(target)) {
    const left = ts.isIdentifier(target.expression) ? target.expression.text : "";
    return left ? `${left}.${target.name.text}` : target.name.text;
  }
  return "";
}

/**
 * 扫一个文件里所有"会显示在界面上"的中文。
 *
 * 返回按行去重后的命中列表——同一行多个字面量只算一行，避免格式对齐影响计数。
 */
export function scanUiChinese(fileName: string, source: string): UiChineseHit[] {
  const sourceFile = ts.createSourceFile(
    fileName,
    source,
    ts.ScriptTarget.Latest,
    /* setParentNodes */ true,
    fileName.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );

  const hits: UiChineseHit[] = [];
  const push = (node: ts.Node, reason: string) => {
    hits.push({ line: lineOf(sourceFile, node), reason });
  };

  const visit = (node: ts.Node): void => {
    // 1. JSX 文本：<div>保存</div>
    if (ts.isJsxText(node) && containsCjk(node, sourceFile)) {
      push(node, "JSX 文本");
    }

    // 2. JSX 属性：title="保存" / aria-label={"关闭"}
    if (ts.isJsxAttribute(node) && node.initializer) {
      const attrName = node.name.getText(sourceFile);
      if (UI_ATTRS.has(attrName) && containsCjk(node.initializer, sourceFile)) {
        push(node, `属性 ${attrName}`);
      }
    }

    // 3/5. 字符串字面量按"父亲是谁"判定
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      if (!containsCjk(node, sourceFile)) {
        // 无中文不必继续
      } else if (ts.isPropertyAssignment(node.parent) && UI_COPY_PROPS.has(node.parent.name.getText(sourceFile))) {
        push(node, `常量字段 ${node.parent.name.getText(sourceFile)}`);
      }
    }

    // 4. t("key", { defaultValue: "中文" })
    if (ts.isPropertyAssignment(node) && node.name.getText(sourceFile) === "defaultValue") {
      const owner = node.parent;
      if (ts.isObjectLiteralExpression(owner)) {
        const call = owner.parent;
        if (ts.isCallExpression(call) && containsCjk(node.initializer, sourceFile)) {
          push(node, "中文 defaultValue");
        }
      }
    }

    // 3. toast/alert/confirm/setXxxError 的参数
    if (ts.isCallExpression(node)) {
      const name = callName(node, sourceFile);
      const isUiCall = UI_CALLS.has(name) || UI_SETTER.test(name);
      if (isUiCall) {
        for (const arg of node.arguments) {
          if (containsCjk(arg, sourceFile)) {
            push(arg, `调用 ${name}(…)`);
            break;
          }
        }
      }
    }

    ts.forEachChild(node, visit);
  };

  visit(sourceFile);

  const seen = new Set<number>();
  return hits
    .filter((hit) => (seen.has(hit.line) ? false : (seen.add(hit.line), true)))
    .sort((a, b) => a.line - b.line);
}

/** 台账/护栏用的标量：一个文件有多少行"会显示的中文"。 */
export function countUiChineseLines(fileName: string, source: string): number {
  return scanUiChinese(fileName, source).length;
}
