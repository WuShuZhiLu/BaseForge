import React, { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { Loader2, Search, ShieldCheck, Trash2, UserPlus, X } from "lucide-react";

import { confirm } from "@/components/ui/confirm";
import { api } from "@/lib/api";
import {
  knowledgeTreeApi,
  type EffectiveKnowledgeAccess,
  type KnowledgeAccessMode,
  type KnowledgePermissionRow,
  type KnowledgeRolePreset,
  type KnowledgeTreeNode,
} from "@/lib/knowledgeTreeApi";
import { toast } from "@/lib/toast";
import type { UserPublicInfo } from "@/types";

const ROLE_LABELS: Record<KnowledgeRolePreset, string> = {
  readonly: "kbPermUi.roleReadonly",
  editor: "kbPermUi.roleEditor",
  maintainer: "kbPermUi.roleMaintainer",
  admin: "kbPermUi.roleAdmin",
  deny: "kbPermUi.roleDeny",
};

const ROLE_DESCRIPTIONS: Record<KnowledgeRolePreset, string> = {
  readonly: "kbPermUi.roleReadonlyDesc",
  editor: "kbPermUi.roleEditorDesc",
  maintainer: "kbPermUi.roleMaintainerDesc",
  admin: "kbPermUi.roleAdminDesc",
  deny: "kbPermUi.roleDenyDesc",
};

const ROLE_OPTIONS: KnowledgeRolePreset[] = [
  "readonly",
  "editor",
  "maintainer",
  "admin",
  "deny",
];

interface Props {
  node: KnowledgeTreeNode;
  onClose: () => void;
  onChanged: (reason: string) => void;
}

function memberName(row: KnowledgePermissionRow, fallback: string): string {
  return row.displayName || row.username || row.email || fallback;
}

function userName(user: UserPublicInfo): string {
  return user.displayName || user.username;
}

export default function KnowledgeTreePermissionsDialog({ node, onClose, onChanged }: Props) {
  const { t } = useTranslation();
  const [rows, setRows] = useState<KnowledgePermissionRow[]>([]);
  const [inheritsFromParent, setInheritsFromParent] = useState<string | null>(null);
  const [accessMode, setAccessMode] = useState<KnowledgeAccessMode>("inherit");
  const [isExplicit, setIsExplicit] = useState(false);
  const [currentUser, setCurrentUser] = useState<{ id: string; username: string } | null>(null);
  const [currentUserAccess, setCurrentUserAccess] = useState<EffectiveKnowledgeAccess | null>(null);
  const [loading, setLoading] = useState(true);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [memberSearch, setMemberSearch] = useState("");

  const [showAddMember, setShowAddMember] = useState(false);
  const [userQuery, setUserQuery] = useState("");
  const [userCandidates, setUserCandidates] = useState<UserPublicInfo[]>([]);
  const [selectedUser, setSelectedUser] = useState<UserPublicInfo | null>(null);
  const [candidateLoading, setCandidateLoading] = useState(false);
  const [candidateOpen, setCandidateOpen] = useState(false);
  const [activeCandidateIndex, setActiveCandidateIndex] = useState(-1);
  const [focusUserPicker, setFocusUserPicker] = useState(false);
  const [role, setRole] = useState<KnowledgeRolePreset>("readonly");

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const [response, me] = await Promise.all([
        knowledgeTreeApi.getPermissions(node.id),
        api.getMe(),
      ]);
      setRows(response.direct);
      setInheritsFromParent(response.inheritsFromParent);
      setAccessMode(response.accessMode);
      setIsExplicit(response.isExplicit === true);
      setCurrentUserAccess(response.currentUserAccess);
      setCurrentUser({ id: me.id, username: me.username });
      if (response.currentUserAccess.source === "owner" && !response.currentUserAccess.capabilities.canManageMembers) {
        console.error("[KnowledgeTreePermissionsDialog] owner access invariant violated", {
          nodeId: node.id,
          access: response.currentUserAccess,
        });
      }
    } catch (error: any) {
      setCurrentUserAccess(null);
      toast.error(error?.message || t("kbPermUi.error.loadPermissions"));
    } finally {
      setLoading(false);
    }
  }, [node.id, t]);

  useEffect(() => { void reload(); }, [reload]);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [onClose]);

  useEffect(() => {
    if (!showAddMember || selectedUser || !candidateOpen) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setCandidateLoading(true);
      api.searchUsers(userQuery.trim() || undefined)
        .then((users) => {
          if (cancelled) return;
          setUserCandidates(users.filter((user) => (
            user.id !== currentUser?.id && !rows.some((row) => row.userId === user.id)
          )));
        })
        .catch((error: any) => {
          if (!cancelled) toast.error(error?.message || t("kbPermUi.error.loadUsers"));
        })
        .finally(() => { if (!cancelled) setCandidateLoading(false); });
    }, userQuery.trim() ? 250 : 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [candidateOpen, currentUser?.id, rows, selectedUser, showAddMember, userQuery, t]);

  const filteredRows = useMemo(() => {
    const query = memberSearch.trim().toLocaleLowerCase();
    if (!query) return rows;
    return rows.filter((row) => [
      row.displayName,
      row.username,
      row.email,
      t(ROLE_LABELS[row.rolePreset]),
    ].some((value) => value?.toLocaleLowerCase().includes(query)));
  }, [memberSearch, rows, t]);

  const allowRows = useMemo(
    () => rows.filter((row) => row.rolePreset !== "deny"),
    [rows],
  );
  const denyRows = useMemo(
    () => rows.filter((row) => row.rolePreset === "deny"),
    [rows],
  );
  const canManageMembers = currentUserAccess?.capabilities.canManageMembers === true;
  const managementDisabled = loading || savingKey !== null || !canManageMembers;

  const ensureCanManageMembers = () => {
    if (canManageMembers) return true;
    toast.error(t("kbPermUi.error.noManagePermission"));
    return false;
  };

  const changeAccessMode = async (nextMode: KnowledgeAccessMode) => {
    if (!ensureCanManageMembers() || nextMode === accessMode || savingKey) return;
    if (nextMode === "inherit") {
      const accepted = await confirm({
        title: t("kbPermUi.confirm.restoreInheritTitle"),
        description: inheritsFromParent
          ? t("kbPermUi.confirm.restoreInheritDescParent")
          : t("kbPermUi.confirm.restoreInheritDescWorkspace"),
        confirmText: t("kbPermUi.confirm.restoreInheritAction"),
      });
      if (!accepted) return;
    }

    setSavingKey("access-mode");
    try {
      await knowledgeTreeApi.setAccessMode(node.id, nextMode);
      await reload();
      onChanged("permission-access-mode-updated");
      toast.success(nextMode === "restricted" ? t("kbPermUi.toast.setRestricted") : t("kbPermUi.toast.restoredInherit"));
    } catch (error: any) {
      toast.error(error?.message || t("kbPermUi.error.updateAccessMode"));
    } finally {
      setSavingKey(null);
    }
  };

  const addMember = async () => {
    if (!currentUser || !ensureCanManageMembers()) return;
    if (!selectedUser || savingKey) return;
    setSavingKey("add");
    try {
      await knowledgeTreeApi.setPermission(node.id, selectedUser.id, role);
      setSelectedUser(null);
      setUserQuery("");
      setUserCandidates([]);
      setCandidateOpen(false);
      setFocusUserPicker(false);
      setShowAddMember(false);
      await reload();
      onChanged(role === "deny" ? "permission-denied" : "permission-updated");
      toast.success(role === "deny" ? t("kbPermUi.toast.memberDenied") : t("kbPermUi.toast.memberPermissionUpdated"));
    } catch (error: any) {
      toast.error(error?.message || t("kbPermUi.error.updatePermission"));
    } finally {
      setSavingKey(null);
    }
  };

  const updateMemberRole = async (row: KnowledgePermissionRow, nextRole: KnowledgeRolePreset) => {
    if (!ensureCanManageMembers() || row.rolePreset === nextRole || savingKey) return;
    if (row.userId === currentUser?.id) { toast.error(t("kbPermUi.error.cannotModifySelf")); return; }
    setSavingKey(row.userId);
    try {
      await knowledgeTreeApi.setPermission(node.id, row.userId, nextRole);
      await reload();
      onChanged(nextRole === "deny" ? "permission-denied" : "permission-role-updated");
      toast.success(nextRole === "deny" ? t("kbPermUi.toast.memberDenied") : t("kbPermUi.toast.memberRoleUpdated"));
    } catch (error: any) {
      toast.error(error?.message || t("kbPermUi.error.updatePermission"));
    } finally {
      setSavingKey(null);
    }
  };

  const removeRule = async (row: KnowledgePermissionRow) => {
    if (!ensureCanManageMembers() || savingKey) return;
    if (row.userId === currentUser?.id) { toast.error(t("kbPermUi.error.cannotModifySelf")); return; }
    const name = memberName(row, t("kbPermUi.unknownMember"));
    const removesLastAutomaticAllow =
      row.rolePreset !== "deny"
      && accessMode === "restricted"
      && !isExplicit
      && allowRows.length === 1;
    const accepted = await confirm({
      title: row.rolePreset === "deny"
        ? t("kbPermUi.confirm.cancelDenyTitle")
        : (removesLastAutomaticAllow ? t("kbPermUi.confirm.restoreInheritTitle") : t("kbPermUi.confirm.removeRuleTitle")),
      description: row.rolePreset === "deny"
        ? t("kbPermUi.confirm.removeRuleDescDeny", { name })
        : (removesLastAutomaticAllow
          ? t("kbPermUi.confirm.removeRuleDescRestore", { name })
          : t("kbPermUi.confirm.removeRuleDescDefault", { name })),
      confirmText: row.rolePreset === "deny" ? t("kbPermUi.confirm.cancelDeny") : t("kbPermUi.confirm.removeRule"),
      danger: row.rolePreset !== "deny" && !removesLastAutomaticAllow,
    });
    if (!accepted) return;

    setSavingKey(row.userId);
    try {
      await knowledgeTreeApi.clearPermission(node.id, row.userId);
      await reload();
      onChanged("permission-rule-removed");
      toast.success(row.rolePreset === "deny" ? t("kbPermUi.toast.denyCancelled") : t("kbPermUi.toast.ruleRemoved"));
    } catch (error: any) {
      toast.error(error?.message || t("kbPermUi.error.generic"));
    } finally {
      setSavingKey(null);
    }
  };

  const policyTitle = accessMode === "restricted"
    ? t("kbPermUi.policyRestrictedTitle")
    : (inheritsFromParent ? t("kbPermUi.policyInheritParentTitle") : t("kbPermUi.policyInheritWorkspaceTitle"));
  const policyDescription = accessMode === "restricted"
    ? (allowRows.length === 0
      ? t("kbPermUi.policyRestrictedDescEmpty")
      : t("kbPermUi.policyRestrictedDesc"))
    : (inheritsFromParent
      ? t("kbPermUi.policyInheritParentDesc")
      : t("kbPermUi.policyInheritWorkspaceDesc")
    );

  return createPortal(
    <div
      className="fixed inset-0 z-[500] flex items-end justify-center bg-black/45 backdrop-blur-[2px] sm:items-center sm:p-4"
      onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}
      data-knowledge-tree-permissions-dialog="true"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="knowledge-tree-permissions-title"
        className="flex h-[100dvh] w-full flex-col overflow-hidden border-app-border bg-app-surface shadow-2xl sm:h-auto sm:max-h-[88vh] sm:max-w-[760px] sm:rounded-2xl sm:border"
      >
        <header className="flex shrink-0 items-start gap-3 border-b border-app-border px-4 py-4 sm:px-6 sm:py-5">
          <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent-primary/10 text-accent-primary">
            <ShieldCheck size={19} />
          </div>
          <div className="min-w-0 flex-1">
            <h2 id="knowledge-tree-permissions-title" className="text-lg font-semibold text-tx-primary">{t("kbPermUi.title")}</h2>
            <p className="mt-0.5 truncate text-xs text-tx-tertiary">{node.title} · {t("kbPermUi.subtitleSuffix")}</p>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-2 text-tx-tertiary hover:bg-app-hover hover:text-tx-primary" aria-label={t("kbPermUi.closeLabel")}>
            <X size={19} />
          </button>
        </header>

        <main className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
          {!loading && currentUserAccess && !canManageMembers && (
            <div className="mb-4 rounded-xl border border-amber-500/30 bg-amber-500/[0.08] px-4 py-3 text-xs leading-5 text-amber-700 dark:text-amber-300" role="status">
              {t("kbPermUi.noManageNotice")}
            </div>
          )}

          <section className={`rounded-xl border px-4 py-4 ${accessMode === "restricted" ? "border-amber-500/30 bg-amber-500/[0.06]" : "border-app-border bg-app-hover/25"}`}>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-sm font-semibold text-tx-primary">
                  <ShieldCheck size={16} className={accessMode === "restricted" ? "text-amber-500" : "text-accent-primary"} />
                  {policyTitle}
                </div>
                <p className="mt-1 pl-6 text-xs leading-5 text-tx-tertiary">{policyDescription}</p>
              </div>
              <div className="flex shrink-0 rounded-lg border border-app-border bg-app-bg p-1">
                <button
                  type="button"
                  disabled={managementDisabled}
                  onClick={() => void changeAccessMode("inherit")}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-40 ${accessMode === "inherit" ? "bg-app-surface text-tx-primary shadow-sm" : "text-tx-tertiary hover:text-tx-primary"}`}
                >
                  {t("kbPermUi.inheritPermission")}
                </button>
                <button
                  type="button"
                  disabled={managementDisabled}
                  onClick={() => void changeAccessMode("restricted")}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-40 ${accessMode === "restricted" ? "bg-amber-500/15 text-amber-600 dark:text-amber-400" : "text-tx-tertiary hover:text-tx-primary"}`}
                >
                  {t("kbPermUi.onlySpecifiedMembers")}
                </button>
              </div>
            </div>
          </section>

          <section className="mt-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold text-tx-primary">{t("kbPermUi.memberRules")}</h3>
                <span className="rounded-full bg-app-hover px-2 py-0.5 text-[11px] text-tx-tertiary">{t("kbPermUi.ruleCounts", { allowed: allowRows.length, denied: denyRows.length })}</span>
              </div>
              <button
                type="button"
                disabled={!currentUser || managementDisabled}
                onClick={() => {
                  if (!ensureCanManageMembers()) return;
                  setShowAddMember((current) => !current);
                  setSelectedUser(null);
                  setUserQuery("");
                  setUserCandidates([]);
                  setCandidateOpen(true);
                }}
                className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm font-medium text-accent-primary hover:bg-accent-primary/10 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <UserPlus size={16} />{t("kbPermUi.addMember")}
              </button>
            </div>

            {showAddMember && (
              <div className="mt-3 rounded-xl border border-accent-primary/25 bg-accent-primary/[0.04] p-3">
                <div className="flex flex-col gap-2 sm:flex-row">
                  <div className="relative min-w-0 flex-1">
                    {selectedUser ? (
                      <div className="flex h-10 items-center gap-2 rounded-lg border border-accent-primary bg-app-bg px-3">
                        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent-primary/10 text-xs font-semibold text-accent-primary">
                          {userName(selectedUser).slice(0, 1).toLocaleUpperCase()}
                        </div>
                        <span className="min-w-0 flex-1 truncate text-sm text-tx-primary">{userName(selectedUser)}</span>
                        <button type="button" onClick={() => { setSelectedUser(null); setCandidateOpen(true); }} className="rounded p-1 text-tx-tertiary hover:bg-app-hover">
                          <X size={14} />
                        </button>
                      </div>
                    ) : (
                      <div className="flex h-10 items-center gap-2 rounded-lg border border-app-border bg-app-bg px-3 focus-within:border-accent-primary focus-within:ring-2 focus-within:ring-accent-primary/15">
                        <Search size={15} className="text-tx-tertiary" />
                        <input
                          value={userQuery}
                          disabled={!canManageMembers}
                          onChange={(event) => { setUserQuery(event.target.value); setActiveCandidateIndex(-1); setCandidateOpen(true); }}
                          onFocus={() => setCandidateOpen(true)}
                          onKeyDown={(event) => {
                            if (event.key === "ArrowDown") { event.preventDefault(); setActiveCandidateIndex((index) => Math.min(index + 1, userCandidates.length - 1)); }
                            if (event.key === "ArrowUp") { event.preventDefault(); setActiveCandidateIndex((index) => Math.max(index - 1, -1)); }
                            if (event.key === "Escape") { event.stopPropagation(); setCandidateOpen(false); }
                            if (event.key === "Enter" && activeCandidateIndex >= 0) { event.preventDefault(); const candidate = userCandidates[activeCandidateIndex]; if (candidate) { setSelectedUser(candidate); setCandidateOpen(false); } }
                          }}
                          aria-activedescendant={activeCandidateIndex >= 0 ? `knowledge-user-candidate-${activeCandidateIndex}` : undefined}
                          autoFocus={focusUserPicker}
                          placeholder={t("kbPermUi.searchUserPlaceholder")}
                          className="min-w-0 flex-1 bg-transparent text-sm text-tx-primary outline-none placeholder:text-tx-tertiary disabled:cursor-not-allowed"
                        />
                        {candidateLoading && <Loader2 size={15} className="animate-spin text-tx-tertiary" />}
                      </div>
                    )}
                    {!selectedUser && candidateOpen && canManageMembers && (
                      <div role="listbox" className="absolute left-0 right-0 top-11 z-20 max-h-56 overflow-y-auto rounded-xl border border-app-border bg-app-surface py-1 shadow-xl">
                        {candidateLoading && userCandidates.length === 0 ? (
                          <div className="flex items-center justify-center gap-2 px-3 py-6 text-sm text-tx-tertiary"><Loader2 size={16} className="animate-spin" />{t("kbPermUi.loading")}</div>
                        ) : userCandidates.length === 0 ? (
                          <div className="px-3 py-6 text-center text-sm text-tx-tertiary">{t("kbPermUi.noCandidates")}</div>
                        ) : userCandidates.map((user) => (
                          <button
                            key={user.id}
                            id={`knowledge-user-candidate-${userCandidates.indexOf(user)}`}
                            role="option"
                            aria-selected={userCandidates.indexOf(user) === activeCandidateIndex}
                            type="button"
                            onMouseDown={(event) => event.preventDefault()}
                            onClick={() => { setSelectedUser(user); setCandidateOpen(false); }}
                            className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-app-hover"
                          >
                            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent-primary/10 text-xs font-semibold text-accent-primary">
                              {userName(user).slice(0, 1).toLocaleUpperCase()}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="truncate text-sm font-medium text-tx-primary">{userName(user)}</div>
                              <div className="truncate text-xs text-tx-tertiary">@{user.username}</div>
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  <select
                    value={role}
                    disabled={managementDisabled}
                    onChange={(event) => setRole(event.target.value as KnowledgeRolePreset)}
                    className="h-10 rounded-lg border border-app-border bg-app-bg px-3 text-sm text-tx-primary disabled:cursor-not-allowed disabled:opacity-40 sm:w-36"
                  >
                    {ROLE_OPTIONS.map((preset) => <option key={preset} value={preset}>{t(ROLE_LABELS[preset])}</option>)}
                  </select>
                  <button type="button" disabled={!selectedUser || managementDisabled} onClick={() => void addMember()} className="flex h-10 min-w-20 items-center justify-center rounded-lg bg-accent-primary px-4 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-40">
                    {savingKey === "add" ? <Loader2 size={16} className="animate-spin" /> : t("kbPermUi.add")}
                  </button>
                </div>
                <p className={`mt-2 text-xs ${role === "deny" ? "text-red-500" : "text-tx-tertiary"}`}>{t("kbPermUi.roleHint", { label: t(ROLE_LABELS[role]), description: t(ROLE_DESCRIPTIONS[role]) })}</p>
              </div>
            )}

            <div className="mt-3 overflow-hidden rounded-xl border border-app-border">
              <div className="flex h-11 items-center gap-2 border-b border-app-border px-3 sm:px-4">
                <Search size={15} className="text-tx-tertiary" />
                <input value={memberSearch} onChange={(event) => setMemberSearch(event.target.value)} placeholder={t("kbPermUi.searchRulePlaceholder")} className="min-w-0 flex-1 bg-transparent text-sm text-tx-primary outline-none placeholder:text-tx-tertiary" />
                {memberSearch && <button type="button" onClick={() => setMemberSearch("")} className="rounded p-1 text-tx-tertiary hover:bg-app-hover"><X size={14} /></button>}
              </div>

              {loading ? (
                <div className="flex justify-center py-14"><Loader2 size={20} className="animate-spin text-tx-tertiary" /></div>
              ) : filteredRows.length === 0 ? (
                <div className="px-4 py-14 text-center text-sm text-tx-tertiary">
                  {rows.length === 0 ? t("kbPermUi.emptyRules") : t("kbPermUi.noMatchingRules")}
                </div>
              ) : filteredRows.map((row) => {
                const isCurrentUser = row.userId === currentUser?.id;
                const isDenied = row.rolePreset === "deny";
                return (
                  <div key={row.userId} className={`flex flex-wrap items-center gap-3 border-b border-app-border px-3 py-3 last:border-b-0 sm:flex-nowrap sm:px-4 ${isDenied ? "bg-red-500/[0.03]" : ""}`}>
                    <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${isDenied ? "bg-red-500/10 text-red-500" : "bg-accent-primary/10 text-accent-primary"}`}>
                      {memberName(row, t("kbPermUi.unknownMember")).slice(0, 1).toLocaleUpperCase()}
                    </div>
                    <div className="min-w-0 flex-1 basis-[calc(100%-52px)] sm:basis-auto">
                      <div className="flex items-center gap-2 truncate text-sm font-medium text-tx-primary">
                        <span className="truncate">{memberName(row, t("kbPermUi.unknownMember"))}</span>
                        {isDenied && <span className="rounded bg-red-500/10 px-1.5 py-0.5 text-[10px] font-normal text-red-500">{t("kbPermUi.roleDeny")}</span>}
                        {isCurrentUser && <span className="rounded bg-app-hover px-1.5 py-0.5 text-[10px] font-normal text-tx-tertiary">{t("kbPermUi.yourself")}</span>}
                      </div>
                      <div className="mt-0.5 truncate text-xs text-tx-tertiary">{row.email || `@${row.username}`} · {t(ROLE_DESCRIPTIONS[row.rolePreset])}</div>
                    </div>
                    <select
                      value={row.rolePreset}
                      disabled={managementDisabled || isCurrentUser}
                      onChange={(event) => void updateMemberRole(row, event.target.value as KnowledgeRolePreset)}
                      className={`ml-12 h-9 rounded-lg border bg-app-bg px-2 text-xs disabled:cursor-not-allowed disabled:opacity-40 sm:ml-0 sm:w-32 ${isDenied ? "border-red-500/30 text-red-500" : "border-app-border text-tx-primary"}`}
                    >
                      {ROLE_OPTIONS.map((preset) => <option key={preset} value={preset}>{t(ROLE_LABELS[preset])}</option>)}
                    </select>
                    <button
                      type="button"
                      disabled={managementDisabled || isCurrentUser}
                      onClick={() => void removeRule(row)}
                      className="rounded-lg p-2 text-tx-tertiary hover:bg-red-500/10 hover:text-red-500 disabled:cursor-not-allowed disabled:opacity-40"
                      aria-label={t("kbPermUi.removeRuleAria", { name: memberName(row, t("kbPermUi.unknownMember")) })}
                    >
                      {savingKey === row.userId ? <Loader2 size={15} className="animate-spin" /> : <Trash2 size={15} />}
                    </button>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="mt-4 grid grid-cols-2 gap-2 text-xs text-tx-tertiary sm:grid-cols-5">
            {ROLE_OPTIONS.map((preset) => (
              <div key={preset} className={`rounded-lg px-3 py-2 ${preset === "deny" ? "bg-red-500/[0.06]" : "bg-app-hover/40"}`}>
                <div className={`font-medium ${preset === "deny" ? "text-red-500" : "text-tx-secondary"}`}>{t(ROLE_LABELS[preset])}</div>
                <div className="mt-0.5 leading-4">{t(ROLE_DESCRIPTIONS[preset])}</div>
              </div>
            ))}
          </section>
        </main>
      </div>
    </div>,
    document.body,
  );
}
