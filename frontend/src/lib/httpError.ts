import { resolveErrorMessage } from "./errorMessages";

/**
 * Backwards-compatible interpretation of error responses from the backend.
 * Never discard the server's stable code or cross-platform request ID.
 */
export type HttpRequestError = Error & {
  code?: string;
  status: number;
  requestId?: string;
  retryable: boolean;
  currentVersion?: number;
  manifest?: Record<string, unknown>;
  /** 后端原文（恒为中文），切语言后可重新走 `describeError` 取值。 */
  backendMessage: string;
};

export function createHttpRequestError(response: Response, payload: unknown, fallback: string): HttpRequestError {
  const record = payload !== null && typeof payload === "object" && !Array.isArray(payload)
    ? payload as Record<string, unknown>
    : null;
  const code = typeof record?.code === "string" && record.code ? record.code : undefined;
  // Server header wins over JSON: it remains accessible on older error payloads.
  const headerId = response.headers.get("X-Request-Id");
  const bodyId = typeof record?.requestId === "string" ? record.requestId : null;
  const requestId = headerId || bodyId;
  const backendMessage = typeof record?.error === "string" && record.error ? record.error : fallback;
  // 统一入口：message 直接给"当前语言可展示"的文案，173 处 toast.error(err.message)
  // 无需改动即可不再向英文用户泄漏中文；原文另存 backendMessage 供切语言后重取。
  const error = new Error(
    resolveErrorMessage({ code, backendMessage, requestId, status: response.status }),
  ) as HttpRequestError;
  error.name = "HttpRequestError";
  error.status = response.status;
  error.backendMessage = backendMessage;
  if (code) error.code = code;
  if (requestId) error.requestId = requestId;
  error.retryable = typeof record?.retryable === "boolean"
    ? record.retryable
    : (response.status === 408 || response.status === 425 || response.status === 429 || response.status >= 500);
  if (typeof record?.currentVersion === "number") error.currentVersion = record.currentVersion;
  if (record?.manifest && typeof record.manifest === "object" && !Array.isArray(record.manifest)) {
    error.manifest = record.manifest as Record<string, unknown>;
  }
  return error;
}

/**
 * Avoid leaking signed URLs, query tokens, URL credentials or share capabilities
 * in exception messages and in diagnostic bundles.
 */
export function safeDiagnosticRequestTarget(rawUrl: string): string {
  try {
    const url = new URL(rawUrl, typeof window !== "undefined" ? window.location.origin : "http://localhost");
    const safePath = url.pathname.replace(
      /\/(share|public|notebook-share|plugin-inbound|invite)\/[^/]+/gi,
      "/$1/[redacted]",
    );
    return url.origin + safePath;
  } catch {
    return "(invalid request URL)";
  }
}
