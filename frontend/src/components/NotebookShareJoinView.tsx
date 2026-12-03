import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { toast } from "@/lib/toast";

interface NotebookShareJoinViewProps {
  token: string;
}

type ShareInfo = Awaited<ReturnType<typeof api.getNotebookShareInfo>>;

export default function NotebookShareJoinView({ token }: NotebookShareJoinViewProps) {
  const { t } = useTranslation();
  const [info, setInfo] = useState<ShareInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [joining, setJoining] = useState(false);
  const [needsLogin, setNeedsLogin] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    const hasToken = !!localStorage.getItem("baseforge-token");
    if (!hasToken) {
      setNeedsLogin(true);
      setLoading(false);
      return;
    }
    api.getNotebookShareInfo(token)
      .then((data) => {
        if (!cancelled) setInfo(data);
      })
      .catch((err: any) => {
        if (cancelled) return;
        if (err?.status === 401) setNeedsLogin(true);
        else setError(err?.message || t("sidebarShareUi.shareLinkUnavailable"));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  const join = async () => {
    setJoining(true);
    try {
      await api.joinNotebookShareLink(token);
      toast.success(t("sidebarShareUi.joinedNotebook"));
      window.location.assign("/");
    } catch (err: any) {
      if (err?.status === 401) {
        setNeedsLogin(true);
      } else {
        toast.error(err?.message || t("sidebarShareUi.joinFailed"));
      }
    } finally {
      setJoining(false);
    }
  };

  const loginUrl = `/login?redirect=${encodeURIComponent(`/notebook-share/${token}`)}`;

  return (
    <div className="min-h-screen bg-app-bg text-tx-primary flex items-center justify-center px-4">
      <div className="w-full max-w-sm border border-app-border bg-app-surface rounded-lg p-5 shadow-sm">
        <div className="text-sm text-tx-tertiary mb-2">{t("sidebarShareUi.sharedNotebookLabel")}</div>
        {loading ? (
          <div className="text-sm text-tx-secondary">{t("sidebarShareUi.loadingLabel")}</div>
        ) : needsLogin ? (
          <>
            <h1 className="text-lg font-semibold mb-2">{t("sidebarShareUi.loginRequiredTitle")}</h1>
            <p className="text-sm text-tx-secondary mb-4">{t("sidebarShareUi.loginRequiredDesc")}</p>
            <Button className="w-full" onClick={() => window.location.assign(loginUrl)}>
              {t("sidebarShareUi.goLogin")}
            </Button>
          </>
        ) : error ? (
          <>
            <h1 className="text-lg font-semibold mb-2">{t("sidebarShareUi.linkUnavailableTitle")}</h1>
            <p className="text-sm text-tx-secondary">{error}</p>
          </>
        ) : info ? (
          <>
            <h1 className="text-lg font-semibold mb-1 truncate">
              {info.icon || "📒"} {info.name}
            </h1>
            <p className="text-sm text-tx-secondary mb-4">
              {t("sidebarShareUi.sharedToYou", {
                owner: info.ownerDisplayName || info.ownerUsername,
                role: info.role === "editor" ? t("sidebarShareUi.roleEditable") : t("sidebarShareUi.roleReadonly"),
              })}
            </p>
            <Button className="w-full" onClick={join} disabled={joining}>
              {joining ? t("sidebarShareUi.joining") : t("sidebarShareUi.joinNotebookButton")}
            </Button>
          </>
        ) : null}
      </div>
    </div>
  );
}
