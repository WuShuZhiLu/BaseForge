/**
 * 后端错误文案的唯一映射入口（I18N-GOVERNANCE 2.2）。
 *
 * 背景：后端不做 i18n（没有语言包、没有 Accept-Language），错误只保证 `code` 稳定，
 * `message` 恒为中文。若前端把 `message` 直接塞进 toast，英文界面就必然出中文——
 * 这正是"切了英文还看到中文报错"的主来源。
 *
 * 规则（唯一真相，别在调用点重写）：
 *   1. `code` 能映射到 `errors.<CODE>` → 用当前语言的译文；
 *   2. 中文界面 → 回退后端 `message`（中文，可读，信息量最大）；
 *   3. 英文界面 → 后端 message 本身不含中文才透传，否则回退 `errors.generic`，
 *      并附 requestId（`errors.reference`）方便报障。**绝不把中文兜给英文用户。**
 *
 * 为什么要"透传英文 message"这一条：部分后端路径（网关注入、第三方 SDK）本来
 * 就给英文文案，一刀切换成 generic 会白丢信息。
 *
 * 语言在调用时读取，不在模块加载时求值——否则切语言后文案不会变，
 * 那正是 I18N-GOVERNANCE A2 列出的那类"接了 i18n 仍不切换"的坑。
 *
 * 为什么用"绑定"而不是直接 `import i18n`：`httpError` 被 api 层广泛引用，
 * 而 25 个组件测试用 `vi.mock("react-i18next")` 只提供 `useTranslation`；
 * 一旦 lib 层静态 import i18n，这些测试会在 `initReactI18next` 上直接炸掉。
 * 绑定由 `i18n/index.ts` 在初始化末尾完成，未绑定时退化为"只回后端原文"，
 * 不会凭空造文案，也不会在测试环境里产生语言抖动。
 */

/** 与 i18n 护栏测试同口径（含扩展 A 区，避免生僻字漏检）。 */
const CJK_PATTERN = /[\u3400-\u9fff]/u;

const GENERIC_KEY = "errors.generic";
const REFERENCE_KEY = "errors.reference";

/**
 * 批次 III 的覆盖清单：认证/权限/校验/不存在/冲突/限流/备份/分享/上传。
 *
 * 放进这里等于承诺"这个词有中英两份译文"——`errorMessages.test.ts` 会逐个验。
 * 后端共 402 个不同 code、870 次出现，不追求全覆盖：长尾一律走 `errors.generic`
 * （英文界面不会漏中文），等真实用户报障时再往里加，避免为了覆盖率写 400 条
 * 没人会读的文案。
 */
export const CORE_ERROR_CODES = [
  "UNAUTHENTICATED",
  "UNAUTHORIZED",
  "LOGIN_REQUIRED",
  "INTERACTIVE_LOGIN_REQUIRED",
  "ACCOUNT_DISABLED",
  "ACCOUNT_LOCKED",
  "TOKEN_INVALID",
  "TOKEN_REVOKED",
  "SESSION_EXPIRED",
  "SESSION_REVOKED",
  "REFRESH_TOKEN_INVALID",
  "SUDO_PASSWORD_WRONG",
  "FORBIDDEN",
  "SCOPE_FORBIDDEN",
  "RESOURCE_FORBIDDEN",
  "KNOWLEDGE_CAPABILITY_FORBIDDEN",
  "NOTEBOOK_FORBIDDEN",
  "WORKSPACE_REQUIRED",
  "DEMO_LOCKED",
  "BAD_REQUEST",
  "INVALID_PAYLOAD",
  "INVALID_BODY",
  "INVALID_DATE_RANGE",
  "INVALID_REPEAT_RULE",
  "INVALID_SIGNATURE",
  "NOT_FOUND",
  "NOTE_NOT_FOUND",
  "NOTEBOOK_NOT_FOUND",
  "BLOCK_NOT_FOUND",
  "FILE_NOT_FOUND",
  "USER_NOT_FOUND",
  "TASK_NOT_FOUND",
  "JOB_NOT_FOUND",
  "BACKUP_NOT_FOUND",
  "BACKUP_JOB_NOT_FOUND",
  "PLUGIN_NOT_FOUND",
  "VERSION_CONFLICT",
  "NOTE_LOCKED",
  "NOTEBOOK_TRASHED",
  "FILE_EXISTS",
  "RATE_LIMITED",
  "SHARE_LINK_USE_LIMIT",
  "SHARE_VIEW_LIMIT",
  "SHARE_TOKEN_REQUIRED",
  "SHARE_CREDENTIAL_RATE_LIMIT",
  "SHARE_NOT_FOUND",
  "FILE_SHARE_FAILED",
  "FILE_TOO_LARGE",
  "UNSUPPORTED_FILE_TYPE",
  "EMPTY_EXPORT_FILE",
  "NO_FILE",
  "UPLOAD_TOO_LARGE",
  "QUOTA_EXCEEDED",
  "WEBHOOK_PAYLOAD_TOO_LARGE",
  "BACKUP_INVALID_FORMAT",
  "BACKUP_RESTORE_VALIDATION_FAILED",
  "FEATURE_DISABLED",
  "SUBDOCUMENTS_DISABLED",
  "SERVER_ERROR",
  "INTERNAL",
  "NETWORK_ERROR",
] as const;

/** i18n 实例在本模块需要的最小面（只用于解耦，避免 lib 层依赖 react-i18next）。 */
export interface ErrorTranslator {
  language: string;
  exists(key: string): boolean;
  t(key: string, options?: Record<string, unknown>): string;
}

let boundTranslator: ErrorTranslator | null = null;

/** 由 `i18n/index.ts` 在初始化末尾调用。传 null 可解绑（测试用）。 */
export function bindErrorTranslator(translator: ErrorTranslator | null): void {
  boundTranslator = translator;
}

export interface ErrorDisplayInput {
  /** 后端稳定错误码，如 `UNAUTHENTICATED`。 */
  code?: string | null;
  /** 后端原始中文 message（或前端兜底文案）。 */
  backendMessage?: string | null;
  /** 便于报障的请求编号。 */
  requestId?: string | null;
  /** HTTP 状态码，保留给后续按状态分段（当前不参与判定）。 */
  status?: number | null;
}

export interface ErrorLike extends Error {
  code?: string;
  requestId?: string;
  status?: number;
  /** `httpError` 保留的后端原文，切语言后可重新取值。 */
  backendMessage?: string;
}

/** 当前界面语言；未绑定时为 null（此时不做语言判断，只回后端原文）。 */
function currentLanguage(): string | null {
  return boundTranslator?.language || null;
}

/** 当前界面语言是否为英文（`en` / `en-US` / `en-GB` 均算）；未绑定视为非英文。 */
export function isEnglishUi(): boolean {
  return (currentLanguage() ?? "").toLowerCase().startsWith("en");
}

/** code 是否有对应译文。没有译文的 code 走兜底，不要硬编默认值。 */
export function hasErrorText(code: string | null | undefined): boolean {
  const trimmed = code?.trim();
  return !!trimmed && !!boundTranslator?.exists(`errors.${trimmed}`);
}

function translate(key: string, options?: Record<string, unknown>): string {
  return boundTranslator?.t(key, options) ?? "";
}

/**
 * 唯一的"错误 → 用户可见文案"函数。
 *
 * 调用方拿到的永远是**当前语言**的可直接展示字符串，不需要自己判断语言、
 * 也不需要自己在 code 和 message 之间做选择。
 */
export function resolveErrorMessage(input: ErrorDisplayInput = {}): string {
  const backend = input.backendMessage?.trim() ?? "";
  // 未绑定 i18n（单测 / 无 UI 环境）：只回原文，不臆造文案
  if (!boundTranslator) return backend;

  const code = input.code?.trim();
  if (code && boundTranslator.exists(`errors.${code}`)) {
    return translate(`errors.${code}`);
  }

  if (!isEnglishUi()) {
    // 中文界面：后端中文 message 信息量最大，优先；没有才用通用文案
    return backend || translate(GENERIC_KEY);
  }

  // 英文界面：只有"本身是英文"的后端文案才允许透传
  if (backend && !CJK_PATTERN.test(backend)) {
    return backend;
  }

  const generic = translate(GENERIC_KEY);
  const reference = input.requestId?.trim();
  return reference ? `${generic} (${translate(REFERENCE_KEY, { id: reference })})` : generic;
}

/**
 * 把任意异常对象转成可展示文案。
 *
 * 认 `code` / `requestId` / `backendMessage`（`HttpRequestError` 三者都带）；
 * 非 Error 的裸值按消息处理，避免调用点各写一遍 typeof 判断。
 */
export function describeError(error: unknown): string {
  if (error === null || error === undefined) return resolveErrorMessage({});
  if (typeof error === "string") return resolveErrorMessage({ backendMessage: error });
  if (typeof error !== "object") return resolveErrorMessage({ backendMessage: String(error) });

  const candidate = error as Partial<ErrorLike>;
  return resolveErrorMessage({
    code: candidate.code,
    backendMessage: candidate.backendMessage ?? candidate.message,
    requestId: candidate.requestId,
    status: candidate.status,
  });
}
