import React, { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { AlertCircle, KeyRound, Loader2, ShieldCheck } from "lucide-react";
import { getDeviceId } from "@/lib/deviceId";
import { storeAuthTokens } from "@/lib/authSession";
import {
  clearTwoFactorLoginChallenge,
  readTwoFactorLoginChallenge,
  TWO_FACTOR_LOGIN_CHALLENGE_EVENT,
  type TwoFactorLoginChallenge,
} from "@/lib/twoFactorLoginChallenge";

function finishLoginNavigation(): void {
  try {
    const raw = new URLSearchParams(window.location.search).get("redirect");
    if (raw && /^\/[A-Za-z0-9_\-./?&=%#]*$/.test(raw) && !raw.startsWith("//")) {
      window.location.replace(raw);
      return;
    }
  } catch {
    /* fall through to a normal reload */
  }
  window.location.reload();
}

export default function TwoFactorLoginChallengeCenter() {
  const { t } = useTranslation();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [challenge, setChallenge] = useState<TwoFactorLoginChallenge | null>(() =>
    readTwoFactorLoginChallenge(),
  );
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const refreshChallenge = useCallback(() => {
    setChallenge(readTwoFactorLoginChallenge());
  }, []);

  useEffect(() => {
    window.addEventListener(TWO_FACTOR_LOGIN_CHALLENGE_EVENT, refreshChallenge);
    window.addEventListener("pageshow", refreshChallenge);
    document.addEventListener("visibilitychange", refreshChallenge);
    return () => {
      window.removeEventListener(TWO_FACTOR_LOGIN_CHALLENGE_EVENT, refreshChallenge);
      window.removeEventListener("pageshow", refreshChallenge);
      document.removeEventListener("visibilitychange", refreshChallenge);
    };
  }, [refreshChallenge]);

  useEffect(() => {
    if (!challenge) return;
    const delay = Math.max(0, challenge.expiresAt - Date.now());
    const expiryTimer = window.setTimeout(() => {
      clearTwoFactorLoginChallenge();
      window.location.reload();
    }, delay + 25);
    const focusTimer = window.setTimeout(() => inputRef.current?.focus(), 0);
    return () => {
      window.clearTimeout(expiryTimer);
      window.clearTimeout(focusTimer);
    };
  }, [challenge]);

  useEffect(() => {
    if (!challenge) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || loading) return;
      event.preventDefault();
      clearTwoFactorLoginChallenge();
      window.location.reload();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [challenge, loading]);

  const returnToPassword = useCallback(() => {
    if (loading) return;
    clearTwoFactorLoginChallenge();
    window.location.reload();
  }, [loading]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (loading) return;

    const current = readTwoFactorLoginChallenge();
    if (!current || !challenge || current.ticket !== challenge.ticket) {
      clearTwoFactorLoginChallenge();
      setError(t("signIn.errors.expired"));
      window.location.reload();
      return;
    }

    const normalizedCode = code.trim();
    if (!normalizedCode) {
      setError(t("signIn.errors.required"));
      inputRef.current?.focus();
      return;
    }

    setLoading(true);
    setError("");
    try {
      const response = await fetch(current.verifyUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({
          ticket: current.ticket,
          code: normalizedCode,
          deviceId: getDeviceId(),
        }),
      });
      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        if (data?.code === "TFA_TICKET_EXPIRED" || data?.code === "TFA_NOT_ENABLED") {
          clearTwoFactorLoginChallenge();
          setError(t("signIn.errors.expired"));
          window.setTimeout(() => window.location.reload(), 300);
          return;
        }
        if (data?.code === "TFA_INVALID_CODE") {
          setError(t("signIn.errors.invalid"));
          setCode("");
          window.setTimeout(() => inputRef.current?.focus(), 0);
          return;
        }
        setError(data?.error || t("signIn.errors.failed"));
        return;
      }

      if (!data?.token || !data?.user) {
        setError(t("signIn.errors.failed"));
        return;
      }

      storeAuthTokens({ token: data.token, refreshToken: data.refreshToken ?? null });
      clearTwoFactorLoginChallenge();
      finishLoginNavigation();
    } catch (requestError) {
      setError((requestError as Error)?.message || t("signIn.errors.failed"));
    } finally {
      setLoading(false);
    }
  };

  if (!challenge) return null;

  return (
    <div
      className="fixed inset-0 z-[500] flex items-center justify-center overflow-y-auto bg-zinc-950/55 px-4 py-8 backdrop-blur-sm"
      style={{
        paddingTop: "calc(var(--safe-area-top) + 24px)",
        paddingBottom: "calc(var(--safe-area-bottom) + 24px)",
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="two-factor-login-title"
      data-swipe-blocker="two-factor-login"
    >
      <div className="w-full max-w-[420px] rounded-2xl border border-zinc-200 bg-white p-6 shadow-2xl dark:border-zinc-800 dark:bg-zinc-900 sm:p-8">
        <div className="text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-indigo-500/10 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-400">
            <ShieldCheck size={25} />
          </div>
          <h1 id="two-factor-login-title" className="mt-4 text-xl font-bold text-zinc-900 dark:text-zinc-100">
            {t("signIn.title")}
          </h1>
          <p className="mt-2 text-sm leading-6 text-zinc-500 dark:text-zinc-400">
            {t("signIn.prompt")}
          </p>
          {challenge.username && (
            <p className="mt-2 truncate text-xs text-zinc-400 dark:text-zinc-500">
              {t("signIn.accountLabel")} <span className="font-medium text-zinc-600 dark:text-zinc-300">{challenge.username}</span>
            </p>
          )}
        </div>

        <form className="mt-6 space-y-4" onSubmit={handleSubmit}>
          <div className="space-y-1.5">
            <label htmlFor="two-factor-login-code" className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
              {t("signIn.codeLabel")}
            </label>
            <div className="relative">
              <KeyRound className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
              <input
                ref={inputRef}
                id="two-factor-login-code"
                type="text"
                value={code}
                onChange={(event) => setCode(event.target.value)}
                placeholder={t("signIn.codePlaceholder")}
                autoComplete="one-time-code"
                inputMode="text"
                spellCheck={false}
                autoCapitalize="none"
                className="block w-full rounded-xl border border-zinc-200 bg-zinc-50/70 py-2.5 pl-10 pr-3 text-sm text-zinc-900 outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/30 dark:border-zinc-700 dark:bg-zinc-800/60 dark:text-zinc-100"
              />
            </div>
            <p className="text-xs text-zinc-400 dark:text-zinc-500">{t("signIn.secureHint")}</p>
          </div>

          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-600 dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-400">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="flex w-full items-center justify-center rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 dark:hover:bg-indigo-500 dark:focus:ring-offset-zinc-900"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : t("signIn.verify")}
          </button>

          <button
            type="button"
            disabled={loading}
            onClick={returnToPassword}
            className="w-full py-1 text-xs text-zinc-500 transition hover:text-indigo-600 disabled:opacity-50 dark:text-zinc-400 dark:hover:text-indigo-400"
          >
            {t("signIn.back")}
          </button>
        </form>
      </div>
    </div>
  );
}
