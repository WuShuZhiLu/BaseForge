import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Check,
  Copy,
  Edit3,
  FolderTree,
  Key,
  Loader2,
  Plus,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { api, getBaseUrl } from "@/lib/api";
import { confirm } from "@/components/ui/confirm";
import { toast } from "@/lib/toast";
import TokenUsageStats from "@/components/TokenUsageStats";

type ResourceMode = "unrestricted" | "restricted";
type ResourcePermission = "read" | "write";

interface NotebookResource {
  notebookId: string;
  notebookName?: string | null;
  permission: ResourcePermission;
  includeDescendants: boolean;
}

interface NotebookOption {
  id: string;
  name: string;
  parentId: string | null;
  workspaceId: string | null;
  canWrite: boolean;
}

interface ApiTokenListItem {
  id: string;
  name: string;
  scopes: string[];
  resourceMode: ResourceMode;
  notebookResources: NotebookResource[];
  expiresAt: string | null;
  lastUsedAt: string | null;
  lastUsedIp: string | null;
  createdAt: string;
  revokedAt: string | null;
}

interface TokenFormValue {
  name: string;
  scopes: string[];
  expiresInDays: number | null;
  resourceMode: ResourceMode;
  notebookResources: NotebookResource[];
}

async function tokenJson<T>(path: string, init?: RequestInit): Promise<T> {
  const token = localStorage.getItem("baseforge-token");
  const response = await fetch(`${getBaseUrl()}${path}`, {
    ...init,
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init?.headers || {}),
    },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body?.error || `HTTP ${response.status}`);
  return body as T;
}

function formatDate(value: string | null, neverLabel: string): string {
  if (!value) return neverLabel;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString();
}

const SCOPE_LABEL_KEYS: Record<string, string> = {
  "notes:read": "tokenUi.scope.notesRead",
  "notes:write": "tokenUi.scope.notesWrite",
  "notebooks:read": "tokenUi.scope.notebooksRead",
  "notebooks:write": "tokenUi.scope.notebooksWrite",
  "attachments:write": "tokenUi.scope.attachmentsWrite",
  "tags:read": "tokenUi.scope.tagsRead",
  "tags:write": "tokenUi.scope.tagsWrite",
  "export:import": "tokenUi.scope.exportImport",
  "remote_files:read": "tokenUi.scope.remoteFilesRead",
  "remote_files:write": "tokenUi.scope.remoteFilesWrite",
  "shares:read": "tokenUi.scope.sharesRead",
  "shares:write": "tokenUi.scope.sharesWrite",
  "tasks:read": "tokenUi.scope.tasksRead",
  "tasks:write": "tokenUi.scope.tasksWrite",
};

function scopeLabelKey(scope: string): string | null {
  return SCOPE_LABEL_KEYS[scope] || null;
}

export default function TokenManagement(): JSX.Element {
  const { t } = useTranslation();
  const [tokens, setTokens] = useState<ApiTokenListItem[]>([]);
  const [availableScopes, setAvailableScopes] = useState<string[]>([]);
  const [notebooks, setNotebooks] = useState<NotebookOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [editing, setEditing] = useState<ApiTokenListItem | null>(null);
  const [created, setCreated] = useState<{ name: string; token: string } | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const result = await api.tokens.list() as any;
      setTokens(result.tokens || []);
      setAvailableScopes(result.availableScopes || []);
    } catch (error: any) {
      toast.error(error?.message || t("tokenUi.loadFailed"));
    } finally {
      setLoading(false);
    }
  }, [t]);

  const loadNotebooks = useCallback(async () => {
    try {
      const result = await tokenJson<{ notebooks: NotebookOption[] }>("/tokens/notebook-options");
      setNotebooks(result.notebooks || []);
    } catch (error: any) {
      toast.error(error?.message || t("tokenUi.loadNotebooksFailed"));
    }
  }, [t]);

  useEffect(() => { void reload(); }, [reload]);
  useEffect(() => {
    if (showCreate || editing) void loadNotebooks();
  }, [showCreate, editing, loadNotebooks]);

  const revoke = async (item: ApiTokenListItem) => {
    const ok = await confirm({
      title: t("tokenUi.revokeConfirmTitle"),
      description: t("tokenUi.revokeConfirmDesc", { name: item.name }),
      confirmText: t("tokenUi.revokeConfirmAction"),
      cancelText: t("common.cancel"),
      danger: true,
    });
    if (!ok) return;
    try {
      await api.tokens.revoke(item.id);
      toast.success(t("tokenUi.revokeSuccess"));
      await reload();
    } catch (error: any) {
      toast.error(error?.message || t("tokenUi.revokeFailed"));
    }
  };

  return (
    <div className="space-y-6 pb-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">{t("tokenUi.title")}</h2>
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
            {t("tokenUi.subtitle")}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreate(true)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-indigo-700"
        >
          <Plus className="h-4 w-4" />{t("tokenUi.create")}
        </button>
      </div>

      <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/5 dark:text-amber-200">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
        <span>{t("tokenUi.restrictedBanner")}</span>
      </div>

      {tokens.length > 0 && <TokenUsageStats />}

      {loading ? (
        <div className="flex justify-center py-12 text-sm text-zinc-500"><Loader2 className="mr-2 h-4 w-4 animate-spin" />{t("tokenUi.loading")}</div>
      ) : tokens.length === 0 ? (
        <div className="rounded-xl border border-dashed border-zinc-300 p-10 text-center dark:border-zinc-700">
          <Key className="mx-auto h-8 w-8 text-zinc-400" />
          <p className="mt-3 text-sm font-medium text-zinc-700 dark:text-zinc-200">{t("tokenUi.emptyTitle")}</p>
          <p className="mt-1 text-xs text-zinc-500">{t("tokenUi.emptyDesc")}</p>
        </div>
      ) : (
        <div className="space-y-3">
          {tokens.map((item) => (
            <TokenRow key={item.id} item={item} onEdit={() => setEditing(item)} onRevoke={() => void revoke(item)} />
          ))}
        </div>
      )}

      {showCreate && (
        <TokenDialog
          title={t("tokenUi.createDialogTitle")}
          availableScopes={availableScopes}
          notebooks={notebooks}
          initial={{
            name: "",
            scopes: ["notes:read", "notebooks:read"].filter((scope) => availableScopes.includes(scope)),
            expiresInDays: 90,
            resourceMode: "restricted",
            notebookResources: [],
          }}
          onClose={() => setShowCreate(false)}
          onSubmit={async (value) => {
            const result = await tokenJson<{ name: string; token: string }>("/tokens", {
              method: "POST",
              body: JSON.stringify(value),
            });
            setShowCreate(false);
            setCreated(result);
            await reload();
          }}
        />
      )}

      {editing && (
        <TokenDialog
          title={t("tokenUi.editResourceScopeTitle", { name: editing.name })}
          resourceOnly
          availableScopes={availableScopes}
          notebooks={notebooks}
          initial={{
            name: editing.name,
            scopes: editing.scopes,
            expiresInDays: null,
            resourceMode: editing.resourceMode,
            notebookResources: editing.notebookResources || [],
          }}
          onClose={() => setEditing(null)}
          onSubmit={async (value) => {
            await tokenJson(`/tokens/${encodeURIComponent(editing.id)}/resources`, {
              method: "PATCH",
              body: JSON.stringify({
                resourceMode: value.resourceMode,
                notebookResources: value.notebookResources,
              }),
            });
            toast.success(t("tokenUi.resourceUpdated"));
            setEditing(null);
            await reload();
          }}
        />
      )}

      {created && <CreatedTokenDialog value={created} onClose={() => setCreated(null)} />}
    </div>
  );
}

function TokenRow({
  item,
  onEdit,
  onRevoke,
}: {
  item: ApiTokenListItem;
  onEdit: () => void;
  onRevoke: () => void;
}) {
  const { t } = useTranslation();
  const revoked = Boolean(item.revokedAt);
  const expired = Boolean(item.expiresAt && Date.parse(item.expiresAt) < Date.now());
  const active = !revoked && !expired;
  return (
    <div className={`rounded-xl border p-4 ${active ? "border-zinc-200 bg-white dark:border-zinc-700 dark:bg-zinc-900/40" : "border-zinc-200 bg-zinc-50 opacity-70 dark:border-zinc-800 dark:bg-zinc-900/20"}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <Key className="h-4 w-4 text-indigo-500" />
            <span className="font-medium text-zinc-900 dark:text-zinc-100">{item.name}</span>
            <span className={`rounded-full px-2 py-0.5 text-[11px] ${active ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300" : "bg-zinc-200 text-zinc-600 dark:bg-zinc-700 dark:text-zinc-300"}`}>
              {revoked ? t("tokenUi.statusRevoked") : expired ? t("tokenUi.statusExpired") : t("tokenUi.statusActive")}
            </span>
            <span className={`rounded-full px-2 py-0.5 text-[11px] ${item.resourceMode === "restricted" ? "bg-indigo-100 text-indigo-700 dark:bg-indigo-500/10 dark:text-indigo-300" : "bg-amber-100 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300"}`}>
              {item.resourceMode === "restricted" ? t("tokenUi.modeRestricted") : t("tokenUi.modeUnrestricted")}
            </span>
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {item.scopes.map((scope) => {
              const key = scopeLabelKey(scope);
              return <span key={scope} className="rounded bg-zinc-100 px-2 py-1 text-[11px] text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">{key ? t(key) : scope}</span>;
            })}
          </div>
          {item.resourceMode === "restricted" && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {(item.notebookResources || []).length === 0 ? (
                <span className="text-xs text-red-500">{t("tokenUi.emptyWhitelistInline")}</span>
              ) : item.notebookResources.map((resource) => (
                <span key={resource.notebookId} className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2 py-1 text-[11px] text-indigo-700 dark:border-indigo-500/30 dark:bg-indigo-500/10 dark:text-indigo-200">
                  <FolderTree className="h-3 w-3" />
                  {resource.notebookName || resource.notebookId}
                  · {resource.permission === "write" ? t("tokenUi.permissionReadWrite") : t("tokenUi.permissionReadOnly")}
                  {resource.includeDescendants ? t("tokenUi.includeDescendantsSuffix") : ""}
                </span>
              ))}
            </div>
          )}
          <div className="mt-3 text-[11px] text-zinc-400">
            {t("tokenUi.rowMeta", {
              created: formatDate(item.createdAt, t("tokenUi.neverExpires")),
              expires: formatDate(item.expiresAt, t("tokenUi.neverExpires")),
              lastUsed: item.lastUsedAt ? formatDate(item.lastUsedAt, t("tokenUi.neverExpires")) : "—",
            })}
            {item.lastUsedIp ? ` · ${item.lastUsedIp}` : ""}
          </div>
        </div>
        {!revoked && (
          <div className="flex shrink-0 items-center gap-2">
            <button type="button" onClick={onEdit} className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 px-2.5 py-1.5 text-xs text-zinc-600 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800">
              <Edit3 className="h-3.5 w-3.5" />{t("tokenUi.actionAuthorize")}
            </button>
            <button type="button" onClick={onRevoke} className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-2.5 py-1.5 text-xs text-red-600 hover:bg-red-50 dark:border-red-500/30 dark:text-red-400 dark:hover:bg-red-500/10">
              <Trash2 className="h-3.5 w-3.5" />{t("tokenUi.actionRevoke")}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function TokenDialog({
  title,
  initial,
  availableScopes,
  notebooks,
  resourceOnly = false,
  onClose,
  onSubmit,
}: {
  title: string;
  initial: TokenFormValue;
  availableScopes: string[];
  notebooks: NotebookOption[];
  resourceOnly?: boolean;
  onClose: () => void;
  onSubmit: (value: TokenFormValue) => Promise<void>;
}) {
  const { t } = useTranslation();
  const [value, setValue] = useState<TokenFormValue>(initial);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const selected = useMemo(() => new Map(value.notebookResources.map((resource) => [resource.notebookId, resource])), [value.notebookResources]);

  const toggleNotebook = (option: NotebookOption) => {
    const current = selected.get(option.id);
    setValue((previous) => ({
      ...previous,
      notebookResources: current
        ? previous.notebookResources.filter((resource) => resource.notebookId !== option.id)
        : [...previous.notebookResources, {
            notebookId: option.id,
            notebookName: option.name,
            permission: option.canWrite ? "write" : "read",
            includeDescendants: false,
          }],
    }));
  };

  const patchResource = (notebookId: string, patch: Partial<NotebookResource>) => {
    setValue((previous) => ({
      ...previous,
      notebookResources: previous.notebookResources.map((resource) => resource.notebookId === notebookId ? { ...resource, ...patch } : resource),
    }));
  };

  const submit = async () => {
    setError("");
    if (!resourceOnly && !value.name.trim()) return setError(t("tokenUi.errorNameRequired"));
    if (!resourceOnly && value.scopes.length === 0) return setError(t("tokenUi.errorScopeRequired"));
    setSubmitting(true);
    try {
      await onSubmit({ ...value, name: value.name.trim() });
    } catch (submitError: any) {
      setError(submitError?.message || t("tokenUi.errorSaveFailed"));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <DialogShell title={title} onClose={onClose}>
      <div className="space-y-5">
        {!resourceOnly && (
          <>
            <label className="block">
              <span className="mb-1.5 block text-xs font-medium text-zinc-700 dark:text-zinc-300">{t("tokenUi.fieldName")}</span>
              <input value={value.name} onChange={(event) => setValue({ ...value, name: event.target.value })} maxLength={64} autoFocus className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-400 dark:border-zinc-700 dark:bg-zinc-900" placeholder={t("tokenUi.namePlaceholder")} />
            </label>
            <div>
              <span className="mb-2 block text-xs font-medium text-zinc-700 dark:text-zinc-300">{t("tokenUi.scopesLabel")}</span>
              <div className="grid grid-cols-2 gap-2">
                {availableScopes.map((scope) => {
                  const checked = value.scopes.includes(scope);
                  const key = scopeLabelKey(scope);
                  return <button key={scope} type="button" onClick={() => setValue({ ...value, scopes: checked ? value.scopes.filter((item) => item !== scope) : [...value.scopes, scope] })} className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-left text-xs ${checked ? "border-indigo-400 bg-indigo-50 text-indigo-700 dark:bg-indigo-500/10 dark:text-indigo-200" : "border-zinc-200 text-zinc-600 dark:border-zinc-700 dark:text-zinc-300"}`}>
                    <span className={`flex h-4 w-4 items-center justify-center rounded border ${checked ? "border-indigo-600 bg-indigo-600 text-white" : "border-zinc-300"}`}>{checked && <Check className="h-3 w-3" />}</span>
                    {key ? t(key) : scope}
                  </button>;
                })}
              </div>
            </div>
          </>
        )}

        <div>
          <span className="mb-2 block text-xs font-medium text-zinc-700 dark:text-zinc-300">{t("tokenUi.resourceScopeLabel")}</span>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => setValue({ ...value, resourceMode: "restricted" })} className={`rounded-lg border p-3 text-left ${value.resourceMode === "restricted" ? "border-indigo-400 bg-indigo-50 dark:bg-indigo-500/10" : "border-zinc-200 dark:border-zinc-700"}`}>
              <ShieldCheck className="mb-1 h-4 w-4 text-indigo-500" /><div className="text-sm font-medium">{t("tokenUi.modeRestricted")}</div><div className="mt-1 text-[11px] text-zinc-500">{t("tokenUi.restrictedHint")}</div>
            </button>
            <button type="button" onClick={() => setValue({ ...value, resourceMode: "unrestricted" })} className={`rounded-lg border p-3 text-left ${value.resourceMode === "unrestricted" ? "border-amber-400 bg-amber-50 dark:bg-amber-500/10" : "border-zinc-200 dark:border-zinc-700"}`}>
              <Key className="mb-1 h-4 w-4 text-amber-500" /><div className="text-sm font-medium">{t("tokenUi.modeUnrestricted")}</div><div className="mt-1 text-[11px] text-zinc-500">{t("tokenUi.unrestrictedHint")}</div>
            </button>
          </div>
        </div>

        {value.resourceMode === "restricted" && (
          <div>
            <div className="mb-2 flex items-center justify-between"><span className="text-xs font-medium text-zinc-700 dark:text-zinc-300">{t("tokenUi.whitelistLabel")}</span><span className="text-[11px] text-zinc-400">{t("tokenUi.whitelistSelected", { count: value.notebookResources.length })}</span></div>
            <div className="max-h-64 space-y-2 overflow-y-auto rounded-xl border border-zinc-200 p-2 dark:border-zinc-700">
              {notebooks.length === 0 ? <div className="py-6 text-center text-xs text-zinc-500">{t("tokenUi.whitelistEmpty")}</div> : notebooks.map((option) => {
                const resource = selected.get(option.id);
                return (
                  <div key={option.id} className={`rounded-lg border p-2.5 ${resource ? "border-indigo-300 bg-indigo-50/60 dark:border-indigo-500/40 dark:bg-indigo-500/5" : "border-zinc-200 dark:border-zinc-800"}`}>
                    <div className="flex items-center gap-2">
                      <button type="button" onClick={() => toggleNotebook(option)} className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${resource ? "border-indigo-600 bg-indigo-600 text-white" : "border-zinc-300 dark:border-zinc-600"}`}>{resource && <Check className="h-3 w-3" />}</button>
                      <span className="min-w-0 flex-1 truncate text-xs font-medium text-zinc-700 dark:text-zinc-200">{option.name}</span>
                      {resource && <select value={resource.permission} onChange={(event) => patchResource(option.id, { permission: event.target.value as ResourcePermission })} className="rounded border border-zinc-200 bg-white px-2 py-1 text-[11px] dark:border-zinc-700 dark:bg-zinc-900">
                        <option value="read">{t("tokenUi.permissionReadOnly")}</option>
                        {option.canWrite && <option value="write">{t("tokenUi.permissionReadWrite")}</option>}
                      </select>}
                    </div>
                    {resource && <label className="mt-2 flex items-center gap-2 pl-6 text-[11px] text-zinc-500"><input type="checkbox" checked={resource.includeDescendants} onChange={(event) => patchResource(option.id, { includeDescendants: event.target.checked })} />{t("tokenUi.autoIncludeDescendants")}</label>}
                  </div>
                );
              })}
            </div>
            {value.notebookResources.length === 0 && <p className="mt-2 flex items-center gap-1 text-[11px] text-red-500"><AlertTriangle className="h-3 w-3" />{t("tokenUi.emptyWhitelistWarning")}</p>}
          </div>
        )}

        {!resourceOnly && (
          <div>
            <span className="mb-2 block text-xs font-medium text-zinc-700 dark:text-zinc-300">{t("tokenUi.expiresLabel")}</span>
            <div className="flex flex-wrap gap-2">{[30, 90, 180, 365].map((days) => <button key={days} type="button" onClick={() => setValue({ ...value, expiresInDays: days })} className={`rounded-lg border px-3 py-1.5 text-xs ${value.expiresInDays === days ? "border-indigo-400 bg-indigo-50 text-indigo-700 dark:bg-indigo-500/10 dark:text-indigo-200" : "border-zinc-200 dark:border-zinc-700"}`}>{t("tokenUi.expiresInDays", { days })}</button>)}<button type="button" onClick={() => setValue({ ...value, expiresInDays: null })} className={`rounded-lg border px-3 py-1.5 text-xs ${value.expiresInDays === null ? "border-amber-400 bg-amber-50 text-amber-700 dark:bg-amber-500/10" : "border-zinc-200 dark:border-zinc-700"}`}>{t("tokenUi.neverExpires")}</button></div>
          </div>
        )}

        {error && <div className="rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-red-600 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">{error}</div>}
      </div>
      <div className="mt-6 flex justify-end gap-2 border-t border-zinc-200 pt-4 dark:border-zinc-800">
        <button type="button" onClick={onClose} disabled={submitting} className="rounded-lg px-4 py-2 text-sm text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800">{t("common.cancel")}</button>
        <button type="button" onClick={() => void submit()} disabled={submitting} className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50">{submitting && <Loader2 className="h-4 w-4 animate-spin" />}{t("tokenUi.save")}</button>
      </div>
    </DialogShell>
  );
}

function CreatedTokenDialog({ value, onClose }: { value: { name: string; token: string }; onClose: () => void }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(value.token);
    setCopied(true);
    toast.success(t("tokenUi.copied"));
  };
  return <DialogShell title={t("tokenUi.createdDialogTitle", { name: value.name })} onClose={onClose}>
    <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/5 dark:text-amber-200">{t("tokenUi.createdSecretHint")}</div>
    <div className="mt-4 flex items-center gap-2 rounded-xl border border-zinc-200 bg-zinc-50 p-3 dark:border-zinc-700 dark:bg-zinc-900"><code className="min-w-0 flex-1 break-all text-xs">{value.token}</code><button type="button" onClick={() => void copy()} className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-indigo-600 px-3 py-2 text-xs text-white">{copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}{t("tokenUi.copy")}</button></div>
    <div className="mt-5 flex justify-end"><button type="button" onClick={onClose} className="rounded-lg bg-zinc-900 px-4 py-2 text-sm text-white dark:bg-zinc-100 dark:text-zinc-900">{t("tokenUi.savedClose")}</button></div>
  </DialogShell>;
}

function DialogShell({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-zinc-200 bg-white p-5 shadow-2xl dark:border-zinc-700 dark:bg-zinc-950">
      <div className="mb-5 flex items-center justify-between gap-3"><div className="flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-indigo-500" /><h3 className="font-semibold text-zinc-900 dark:text-zinc-100">{title}</h3></div><button type="button" onClick={onClose} className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800"><X className="h-4 w-4" /></button></div>
      {children}
    </div>
  </div>;
}
