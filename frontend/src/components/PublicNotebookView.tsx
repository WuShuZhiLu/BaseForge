import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  BookOpen,
  BrainCircuit,
  ChevronRight,
  FileText,
  Globe2,
  KeyRound,
  ListTree,
  Loader2,
  LockKeyhole,
  MessageCircle,
  Search,
  Send,
  ShieldCheck,
  Table2,
  UserPlus,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import PublicKnowledgeResourceRenderer from "@/components/PublicKnowledgeResourceRenderer";
import { cn } from "@/lib/utils";
import { toast } from "@/lib/toast";
import { navigateToAppPath } from "@/lib/appPathNavigation";
import {
  notebookPublicationApi,
  type PublicComment,
  type PublicKnowledgeResourceContent,
  type PublicKnowledgeResourceSummary,
  type PublicNotebookIndexItem,
  type PublicNotebookInfo,
  type PublicNotebookNode,
} from "@/lib/notebookPublicationApi";

interface PublicNotebookViewProps {
  token?: string;
}

interface OutlineItem {
  id: string;
  level: number;
  text: string;
}

function publicationAccessKey(token: string): string {
  return `baseforge-public-notebook:${token}`;
}

function hasLoginToken(): boolean {
  try {
    return !!localStorage.getItem("baseforge-token");
  } catch {
    return false;
  }
}

function ResourceIcon({ type }: { type: PublicKnowledgeResourceSummary["resourceType"] }) {
  if (type === "mindmap") return <BrainCircuit size={13} className="shrink-0" />;
  if (type === "sheet") return <Table2 size={13} className="shrink-0" />;
  return <FileText size={13} className="shrink-0" />;
}

/** 资源类型只存 i18n key，渲染处再 t()，避免模块顶层把中文固化下来。 */
function resourceLabelKey(type: PublicKnowledgeResourceSummary["resourceType"]): string {
  if (type === "mindmap") return "sharePublic.resourceMindmap";
  if (type === "sheet") return "sharePublic.resourceSheet";
  return "sharePublic.resourceDoc";
}

function PublicNotebookIndex() {
  const { t } = useTranslation();
  const [items, setItems] = useState<PublicNotebookIndexItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    notebookPublicationApi.getPublicIndex()
      .then(setItems)
      .catch((err: any) => setError(err?.message || t("sharePublic.publicSpaceLoadFailed")))
      .finally(() => setLoading(false));
  }, [t]);

  return (
    <div className="min-h-screen overflow-y-auto bg-app-bg text-tx-primary">
      <header className="sticky top-0 z-10 border-b border-app-border bg-app-surface/90 backdrop-blur-xl">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent-primary/10 text-accent-primary">
              <Globe2 size={20} />
            </div>
            <div>
              <h1 className="text-base font-semibold">{t("sharePublic.publicSpace")}</h1>
              <p className="text-xs text-tx-tertiary">{t("sharePublic.publicSpaceSubtitle")}</p>
            </div>
          </div>
          {hasLoginToken() && (
            <Button variant="outline" onClick={() => navigateToAppPath("/kb")}>{t("sharePublic.backToWorkspace")}</Button>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-5 py-8">
        {loading ? (
          <div className="flex min-h-[40vh] items-center justify-center gap-2 text-sm text-tx-secondary">
            <Loader2 size={17} className="animate-spin" /> {t("sharePublic.loadingPublicSpace")}
          </div>
        ) : error ? (
          <div className="rounded-2xl border border-red-300/50 bg-red-500/5 p-6 text-sm text-red-600 dark:text-red-300">{error}</div>
        ) : items.length === 0 ? (
          <div className="flex min-h-[45vh] flex-col items-center justify-center rounded-2xl border border-dashed border-app-border bg-app-surface/40 text-center">
            <Globe2 size={34} className="mb-3 text-tx-tertiary" />
            <h2 className="font-medium">{t("sharePublic.noPublicNotebooks")}</h2>
            <p className="mt-1 text-sm text-tx-tertiary">{t("sharePublic.noPublicNotebooksHint")}</p>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {items.map((item) => (
              <button
                key={item.token}
                type="button"
                onClick={() => navigateToAppPath(`/public/${item.token}`)}
                className="group rounded-2xl border border-app-border bg-app-surface p-5 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-accent-primary/40 hover:shadow-md"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-app-hover text-xl">{item.icon || "📚"}</div>
                  <span className="rounded-full bg-emerald-500/10 px-2 py-1 text-[10px] font-medium text-emerald-600 dark:text-emerald-300">{t("sharePublic.publicBadge")}</span>
                </div>
                <h2 className="mt-4 truncate text-base font-semibold group-hover:text-accent-primary">{item.name}</h2>
                <p className="mt-1 text-xs text-tx-tertiary">
                  {t("sharePublic.notebookBy", { name: item.ownerDisplayName || item.ownerUsername })}
                </p>
                <div className="mt-4 flex items-center justify-between text-xs text-tx-secondary">
                  <span>{item.permission === "write" ? t("sharePublic.permEditAfterLogin") : item.permission === "comment" ? t("sharePublic.permComment") : t("sharePublic.permReadOnly")}</span>
                  <ChevronRight size={14} className="transition-transform group-hover:translate-x-1" />
                </div>
              </button>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}

export default function PublicNotebookView({ token }: PublicNotebookViewProps) {
  return token ? <PublicNotebookReader token={token} /> : <PublicNotebookIndex />;
}

function PublicNotebookReader({ token }: { token: string }) {
  const { t, i18n } = useTranslation();
  /** 日期格式化跟随界面语言，不再硬编码 zh-CN */
  const locale = i18n.resolvedLanguage || i18n.language;
  const [info, setInfo] = useState<PublicNotebookInfo | null>(null);
  const [notebooks, setNotebooks] = useState<PublicNotebookNode[]>([]);
  const [resources, setResources] = useState<PublicKnowledgeResourceSummary[]>([]);
  const [activeNodeId, setActiveNodeId] = useState("");
  const [activeResource, setActiveResource] = useState<PublicKnowledgeResourceContent | null>(null);
  const [accessToken, setAccessToken] = useState(() => {
    try { return sessionStorage.getItem(publicationAccessKey(token)) || ""; } catch { return ""; }
  });
  const [secret, setSecret] = useState("");
  const [needsSecret, setNeedsSecret] = useState(false);
  const [loading, setLoading] = useState(true);
  const [resourceLoading, setResourceLoading] = useState(false);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [outline, setOutline] = useState<OutlineItem[]>([]);
  const [comments, setComments] = useState<PublicComment[]>([]);
  const [nickname, setNickname] = useState(() => {
    try { return localStorage.getItem("baseforge-public-nickname") || ""; } catch { return ""; }
  });
  const [commentText, setCommentText] = useState("");
  const [commentWebsite, setCommentWebsite] = useState("");
  const [commenting, setCommenting] = useState(false);
  const [joining, setJoining] = useState(false);
  const contentRef = useRef<HTMLDivElement | null>(null);

  const loadTree = useCallback(async (nextInfo: PublicNotebookInfo, nextAccessToken: string) => {
    try {
      const tree = await notebookPublicationApi.getPublicTree(token, nextAccessToken || undefined);
      const unified = tree.resources && tree.resources.length > 0
        ? tree.resources.filter((resource) => resource.resourceType !== "notebook")
        : tree.notes.map((note) => ({
            nodeId: `note:${note.id}`,
            parentNodeId: `notebook:${note.notebookId}`,
            resourceType: "note" as const,
            resourceId: note.id,
            notebookId: note.notebookId,
            title: note.title,
            contentText: note.contentText || "",
            contentFormat: note.contentFormat || null,
            updatedAt: note.updatedAt,
            sortOrder: 0,
            depth: 1,
          }));
      setNotebooks(tree.notebooks);
      setResources(unified);
      setNeedsSecret(false);
      setActiveNodeId((current) => current && unified.some((resource) => resource.nodeId === current)
        ? current
        : unified[0]?.nodeId || "");
    } catch (err: any) {
      if (err?.status === 401 && nextInfo.needSecret) {
        setNeedsSecret(true);
        return;
      }
      throw err;
    }
  }, [token]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    notebookPublicationApi.getPublicInfo(token)
      .then(async (nextInfo) => {
        if (cancelled) return;
        setInfo(nextInfo);
        await loadTree(nextInfo, accessToken);
      })
      .catch((err: any) => {
        if (!cancelled) setError(err?.message || t("sharePublic.publicNotebookUnavailable"));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [token, accessToken, loadTree, t]);

  useEffect(() => {
    if (!activeNodeId || needsSecret) {
      setActiveResource(null);
      setComments([]);
      return;
    }
    let cancelled = false;
    setResourceLoading(true);
    notebookPublicationApi.getPublicResource(token, activeNodeId, accessToken || undefined)
      .then(async (resource) => {
        if (cancelled) return;
        setActiveResource(resource);
        const canComment = resource.resourceType !== "mindmap"
          && info
          && (info.allowComment || info.permission !== "read");
        const nextComments = canComment
          ? await notebookPublicationApi.getComments(token, resource.resourceId, accessToken || undefined).catch(() => [])
          : [];
        if (!cancelled) setComments(nextComments);
      })
      .catch((err: any) => {
        if (!cancelled) {
          setActiveResource(null);
          setComments([]);
          toast.error(err?.message || t("sharePublic.contentLoadFailed"));
        }
      })
      .finally(() => {
        if (!cancelled) setResourceLoading(false);
      });
    return () => { cancelled = true; };
  }, [token, activeNodeId, accessToken, needsSecret, info, t]);

  useEffect(() => {
    const host = contentRef.current;
    if (!host || !activeResource || activeResource.resourceType !== "note") {
      setOutline([]);
      return;
    }
    const timer = window.setTimeout(() => {
      const headings = Array.from(host.querySelectorAll<HTMLHeadingElement>("h1,h2,h3,h4,h5,h6"));
      setOutline(headings.map((heading, index) => {
        const id = heading.id || `public-heading-${index}`;
        heading.id = id;
        return { id, level: Number(heading.tagName.slice(1)) || 1, text: heading.textContent?.trim() || t("sharePublic.untitledHeading") };
      }));
    }, 80);
    return () => window.clearTimeout(timer);
  }, [activeResource, t]);

  const filteredResources = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    return keyword
      ? resources.filter((resource) =>
          `${resource.title} ${resource.contentText || ""}`.toLowerCase().includes(keyword))
      : resources;
  }, [resources, query]);

  const resourcesByNotebook = useMemo(() => {
    const grouped = new Map<string, PublicKnowledgeResourceSummary[]>();
    for (const resource of filteredResources) {
      if (!resource.notebookId) continue;
      const list = grouped.get(resource.notebookId) || [];
      list.push(resource);
      grouped.set(resource.notebookId, list);
    }
    return grouped;
  }, [filteredResources]);

  const verifySecret = async () => {
    if (!info || !secret.trim()) return;
    try {
      const result = await notebookPublicationApi.verifyPublicSecret(token, secret.trim());
      setAccessToken(result.accessToken);
      try { sessionStorage.setItem(publicationAccessKey(token), result.accessToken); } catch { /* ignore */ }
      setSecret("");
      await loadTree(info, result.accessToken);
    } catch (err: any) {
      toast.error(err?.message || t("sharePublic.verifyFailed"));
    }
  };

  const submitComment = async () => {
    if (!activeResource || activeResource.resourceType === "mindmap" || !nickname.trim() || !commentText.trim()) return;
    setCommenting(true);
    try {
      const created = await notebookPublicationApi.addComment(
        token,
        activeResource.resourceId,
        { nickname: nickname.trim(), content: commentText.trim(), _hp: commentWebsite },
        accessToken || undefined,
      );
      setComments((current) => [...current, created]);
      setCommentText("");
      try { localStorage.setItem("baseforge-public-nickname", nickname.trim()); } catch { /* ignore */ }
    } catch (err: any) {
      toast.error(err?.message || t("sharePublic.commentFailed"));
    } finally {
      setCommenting(false);
    }
  };

  const join = async () => {
    if (!hasLoginToken()) {
      window.location.assign(`/login?redirect=${encodeURIComponent(`/public/${token}`)}`);
      return;
    }
    setJoining(true);
    try {
      await notebookPublicationApi.joinPublication(token, accessToken || undefined);
      toast.success(
        info?.permission === "write" && info.allowEdit
          ? t("sharePublic.joinedEditable")
          : t("sharePublic.joined"),
      );
      navigateToAppPath("/kb");
    } catch (err: any) {
      toast.error(err?.message || t("sharePublic.joinFailed"));
    } finally {
      setJoining(false);
    }
  };

  if (loading) {
    return <div className="flex min-h-screen items-center justify-center gap-2 bg-app-bg text-sm text-tx-secondary"><Loader2 size={17} className="animate-spin" />{t("sharePublic.loadingNotebook")}</div>;
  }

  if (error || !info) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-app-bg px-5 text-tx-primary">
        <div className="max-w-md rounded-2xl border border-app-border bg-app-surface p-6 text-center">
          <LockKeyhole size={30} className="mx-auto mb-3 text-tx-tertiary" />
          <h1 className="font-semibold">{t("sharePublic.cannotAccessNotebook")}</h1>
          <p className="mt-2 text-sm text-tx-secondary">{error || t("sharePublic.publicationGone")}</p>
          <Button variant="outline" className="mt-5" onClick={() => navigateToAppPath("/public")}>{t("sharePublic.backToPublicSpace")}</Button>
        </div>
      </div>
    );
  }

  if (needsSecret) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-app-bg px-4 text-tx-primary">
        <div className="w-full max-w-sm rounded-2xl border border-app-border bg-app-surface p-6 shadow-xl">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-primary/10 text-accent-primary">
            {info.accessMode === "code" ? <KeyRound size={22} /> : <LockKeyhole size={22} />}
          </div>
          <h1 className="mt-4 text-center text-lg font-semibold">{info.icon || "📚"} {info.name}</h1>
          <p className="mt-1 text-center text-sm text-tx-tertiary">{t("sharePublic.enterSecretHint", { label: info.secretLabel || t("sharePublic.accessCredential") })}</p>
          <Input
            type={info.accessMode === "password" ? "password" : "text"}
            value={secret}
            onChange={(event) => setSecret(event.target.value)}
            onKeyDown={(event) => { if (event.key === "Enter") void verifySecret(); }}
            placeholder={info.accessMode === "code" ? t("sharePublic.enterAccessCode") : t("sharePublic.enterAccessPassword")}
            className="mt-5"
            autoFocus
          />
          <Button className="mt-3 w-full" onClick={verifySecret} disabled={!secret.trim()}>{t("sharePublic.verifyAndEnter")}</Button>
          <button className="mt-4 w-full text-center text-xs text-tx-tertiary hover:text-accent-primary" onClick={() => navigateToAppPath("/public")}>{t("sharePublic.backToPublicSpace")}</button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen min-h-0 bg-app-bg text-tx-primary">
      <aside className="hidden w-[280px] shrink-0 flex-col border-r border-app-border bg-app-surface md:flex">
        <div className="border-b border-app-border p-4">
          <button className="flex min-w-0 items-center gap-3 text-left" onClick={() => navigateToAppPath("/public")}>
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-app-hover text-xl">{info.icon || "📚"}</div>
            <div className="min-w-0"><div className="truncate text-sm font-semibold">{info.name}</div><div className="truncate text-[11px] text-tx-tertiary">{t("sharePublic.ownerPublicNotebook", { name: info.ownerDisplayName || info.ownerUsername })}</div></div>
          </button>
          <div className="relative mt-4">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-tx-tertiary" />
            <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("sharePublic.searchPlaceholder")} className="h-9 pl-9 text-xs" />
          </div>
        </div>
        <div className="flex-1 overflow-y-auto p-2">
          {notebooks.map((notebook) => {
            const children = resourcesByNotebook.get(notebook.id) || [];
            if (query.trim() && children.length === 0) return null;
            return (
              <div key={notebook.id} className="mb-1">
                <div className="flex items-center gap-1.5 px-2 py-1.5 text-xs font-medium text-tx-secondary" style={{ paddingLeft: `${8 + notebook.depth * 14}px` }}><span>{notebook.icon || "📁"}</span><span className="truncate">{notebook.name}</span></div>
                {children.map((resource) => (
                  <button
                    key={resource.nodeId}
                    type="button"
                    onClick={() => setActiveNodeId(resource.nodeId)}
                    className={cn("mb-0.5 flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-xs transition", activeNodeId === resource.nodeId ? "bg-accent-primary/10 text-accent-primary" : "text-tx-secondary hover:bg-app-hover hover:text-tx-primary")}
                    style={{ paddingLeft: `${22 + notebook.depth * 14}px` }}
                    title={t(resourceLabelKey(resource.resourceType))}
                  >
                    <ResourceIcon type={resource.resourceType} />
                    <span className="truncate">{resource.title || t("sharePublic.untitledContent")}</span>
                  </button>
                ))}
              </div>
            );
          })}
        </div>
        <div className="border-t border-app-border p-3">
          <Button variant="outline" className="w-full" onClick={join} disabled={joining}>
            {joining ? <Loader2 size={14} className="mr-1 animate-spin" /> : <UserPlus size={14} className="mr-1" />}
            {info.permission === "write" && info.allowEdit ? t("sharePublic.joinAndEdit") : t("sharePublic.joinSharedNotebook")}
          </Button>
        </div>
      </aside>

      <main className="min-w-0 flex-1 overflow-y-auto">
        <header className="sticky top-0 z-10 border-b border-app-border bg-app-surface/90 px-4 py-3 backdrop-blur-xl md:hidden">
          <div className="flex items-center justify-between gap-3">
            <button className="flex min-w-0 items-center gap-2" onClick={() => navigateToAppPath("/public")}><BookOpen size={17} className="text-accent-primary" /><span className="truncate text-sm font-semibold">{info.name}</span></button>
            <Button size="sm" variant="outline" onClick={join}><UserPlus size={13} className="mr-1" />{t("sharePublic.join")}</Button>
          </div>
          <select className="mt-3 h-9 w-full rounded-lg border border-app-border bg-app-bg px-3 text-xs" value={activeNodeId} onChange={(event) => setActiveNodeId(event.target.value)}>
            {filteredResources.map((resource) => <option key={resource.nodeId} value={resource.nodeId}>[{t(resourceLabelKey(resource.resourceType))}] {resource.title || t("sharePublic.untitledContent")}</option>)}
          </select>
        </header>

        <div className="mx-auto grid max-w-[1180px] grid-cols-1 gap-8 px-5 py-8 lg:grid-cols-[minmax(0,1fr)_220px]">
          <article className="min-w-0">
            {resourceLoading ? (
              <div className="flex min-h-[50vh] items-center justify-center gap-2 text-sm text-tx-secondary"><Loader2 size={16} className="animate-spin" />{t("sharePublic.loadingResource")}</div>
            ) : !activeResource ? (
              <div className="flex min-h-[50vh] flex-col items-center justify-center text-center text-tx-tertiary"><FileText size={32} className="mb-3" /><p className="text-sm">{t("sharePublic.noPublicContent")}</p></div>
            ) : (
              <>
                <div className="mb-7 border-b border-app-border pb-5">
                  <div className="mb-2 flex flex-wrap items-center gap-2 text-[11px] text-tx-tertiary">
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-1 text-emerald-600 dark:text-emerald-300"><ShieldCheck size={11} />{t("sharePublic.published")}</span>
                    <span>{t(resourceLabelKey(activeResource.resourceType))}</span>
                    <span>{t("sharePublic.updatedAt", { date: new Date(activeResource.updatedAt).toLocaleString(locale) })}</span>
                    {!activeResource.allowDownload && activeResource.resourceType === "note" && <span>· {t("sharePublic.attachmentDownloadDisabled")}</span>}
                  </div>
                  <h1 className="text-3xl font-bold leading-tight">{activeResource.title || t("sharePublic.untitledContent")}</h1>
                </div>
                <div ref={contentRef} className="public-notebook-content min-h-[240px]">
                  <PublicKnowledgeResourceRenderer resource={activeResource} />
                </div>

                {activeResource.resourceType !== "mindmap" && (activeResource.allowComment || info.permission !== "read") && (
                  <section className="mt-12 border-t border-app-border pt-7">
                    <h2 className="flex items-center gap-2 text-sm font-semibold"><MessageCircle size={16} className="text-accent-primary" />{t("sharePublic.comments")} {comments.length > 0 ? `(${comments.length})` : ""}</h2>
                    <div className="mt-4 space-y-3">
                      {comments.map((comment) => (
                        <div key={comment.id} className="rounded-xl border border-app-border bg-app-surface p-3">
                          <div className="flex items-center justify-between gap-3 text-xs"><span className="font-medium">{comment.nickname}</span><span className="text-tx-tertiary">{new Date(comment.createdAt).toLocaleString(locale)}</span></div>
                          <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-tx-secondary">{comment.content}</p>
                        </div>
                      ))}
                    </div>
                    <div className="mt-4 grid gap-2 sm:grid-cols-[160px_1fr_auto]">
                      <Input value={nickname} onChange={(event) => setNickname(event.target.value)} placeholder={t("sharePublic.yourNickname")} maxLength={32} />
                      <input
                        type="text"
                        value={commentWebsite}
                        onChange={(event) => setCommentWebsite(event.target.value)}
                        tabIndex={-1}
                        autoComplete="off"
                        aria-hidden="true"
                        className="absolute -left-[10000px] h-px w-px opacity-0"
                        name="website"
                      />
                      <Input value={commentText} onChange={(event) => setCommentText(event.target.value)} placeholder={t("sharePublic.writeComment")} maxLength={1000} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void submitComment(); } }} />
                      <Button onClick={submitComment} disabled={commenting || !nickname.trim() || !commentText.trim()}>{commenting ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}</Button>
                    </div>
                  </section>
                )}
              </>
            )}
          </article>

          <aside className="hidden lg:block">
            <div className="sticky top-8 rounded-xl border border-app-border bg-app-surface p-3">
              <div className="mb-2 flex items-center gap-2 px-1 text-xs font-semibold text-tx-secondary"><ListTree size={14} />{t("sharePublic.pageOutline")}</div>
              {outline.length === 0 ? <p className="px-1 py-2 text-xs text-tx-tertiary">{activeResource?.resourceType === "note" ? t("sharePublic.noHeadings") : t("sharePublic.dedicatedReadOnlyView")}</p> : (
                <div className="space-y-0.5">
                  {outline.map((item) => <button key={item.id} type="button" onClick={() => document.getElementById(item.id)?.scrollIntoView({ behavior: "smooth", block: "start" })} className="block w-full truncate rounded-md px-2 py-1.5 text-left text-xs text-tx-secondary hover:bg-app-hover hover:text-tx-primary" style={{ paddingLeft: `${8 + (item.level - 1) * 10}px` }}>{item.text}</button>)}
                </div>
              )}
            </div>
          </aside>
        </div>
      </main>
    </div>
  );
}
