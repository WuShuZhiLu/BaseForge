import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  AlertTriangle,
  ArrowLeft,
  ChevronRight,
  Copy,
  Crown,
  Link2,
  LockKeyhole,
  MessageCircle,
  RefreshCw,
  RotateCcw,
  Search,
  Settings2,
  ShieldCheck,
  Trash2,
  Unlink,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { confirm } from "@/components/ui/confirm";
import UserPickerCombobox from "@/components/UserPickerCombobox";
import { api } from "@/lib/api";
import { AvatarImage } from "@/components/ui/avatar-image";
import { userAvatarSrc } from "@/lib/avatarUrl";
import { copyText } from "@/lib/clipboard";
import { buildPublicWebUrl } from "@/lib/publicWebOrigin";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import {
  notebookPermissionManagementApi,
  type NotebookPermissionSummary,
} from "@/lib/notebookPermissionManagementApi";
import {
  notebookPublicationApi,
  type ManagedPublicationComment,
  type NotebookDirectoryPermission,
  type NotebookPermissionOverride,
  type NotebookPublication,
  type NotebookPublicationAccessMode,
  type NotebookPublicationPermission,
} from "@/lib/notebookPublicationApi";
import type { Notebook, NotebookMember, NotebookShareLink, User, UserPublicInfo } from "@/types";

interface Props {
  notebook: Notebook;
  onClose: () => void;
}

type View = "overview" | "scope" | "permissions";
type MemberRole = "viewer" | "editor";

type PublicationDraft = {
  accessMode: NotebookPublicationAccessMode;
  permission: NotebookPublicationPermission;
  secret: string;
  expiresAt: string;
  allowDownload: boolean;
  allowComment: boolean;
  allowEdit: boolean;
  allowReshare: boolean;
};

const bool = (value: number | boolean | undefined) => value === 1 || value === true;

function toLocalDateTime(value: string | null | undefined): string {
  if (!value) return "";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 16);
}

function memberName(member: Pick<NotebookMember, "displayName" | "username" | "userId">): string {
  return member.displayName || member.username || member.userId;
}

function memberSourceKey(member: NotebookMember): string {
  if (member.source === "invite_link") return "shareManage.dialog.memberSource.invite";
  if (member.source === "publication") return "shareManage.dialog.memberSource.publication";
  return "shareManage.dialog.memberSource.direct";
}

function Avatar({ member }: { member: NotebookMember }) {
  const name = memberName(member);
  return (
    <AvatarImage
      src={userAvatarSrc(member.userId, member.avatarUrl)}
      fallback={name.slice(0, 1).toUpperCase()}
      className="h-10 w-10 shrink-0 rounded-md object-cover"
      fallbackClassName="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-accent-primary/10 text-sm font-semibold text-accent-primary"
    />
  );
}

function CapabilityToggle({
  checked,
  disabled,
  label,
  onChange,
}: {
  checked: boolean;
  disabled?: boolean;
  label: string;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className={cn(
      "flex items-center gap-2 rounded-lg border border-app-border p-3 text-xs",
      disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer",
    )}>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      {label}
    </label>
  );
}

export default function NotebookShareDialog({ notebook, onClose }: Props) {
  const { t } = useTranslation();
  const [view, setView] = useState<View>("overview");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [me, setMe] = useState<User | null>(null);
  const [summary, setSummary] = useState<NotebookPermissionSummary | null>(null);
  const [members, setMembers] = useState<NotebookMember[]>([]);
  const [invite, setInvite] = useState<NotebookShareLink | null>(null);
  const [publication, setPublication] = useState<NotebookPublication | null>(null);
  const [comments, setComments] = useState<ManagedPublicationComment[]>([]);
  const [overrides, setOverrides] = useState<NotebookPermissionOverride[]>([]);
  const [inheritsFromParent, setInheritsFromParent] = useState<string | null>(null);

  const [memberSearch, setMemberSearch] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [showAddMember, setShowAddMember] = useState(false);
  const [memberSelectedUser, setMemberSelectedUser] = useState<UserPublicInfo | null>(null);
  const [newMemberRole, setNewMemberRole] = useState<MemberRole>("viewer");

  const [transferOpen, setTransferOpen] = useState(false);
  const [transferTargetId, setTransferTargetId] = useState("");

  const [inviteRole, setInviteRole] = useState<MemberRole>("viewer");
  const [inviteMaxUses, setInviteMaxUses] = useState("");
  const [inviteExpiresAt, setInviteExpiresAt] = useState("");

  const [publicationDraft, setPublicationDraft] = useState<PublicationDraft>({
    accessMode: "link",
    permission: "read",
    secret: "",
    expiresAt: "",
    allowDownload: true,
    allowComment: false,
    allowEdit: false,
    allowReshare: false,
  });

  const [aclSelectedUser, setAclSelectedUser] = useState<UserPublicInfo | null>(null);
  const [aclPermission, setAclPermission] = useState<NotebookDirectoryPermission>("read");
  const [aclAllowDownload, setAclAllowDownload] = useState(true);
  const [aclAllowReshare, setAclAllowReshare] = useState(false);

  const owner = useMemo(() => members.find((member) => member.role === "owner") || null, [members]);
  const collaborators = useMemo(() => members.filter((member) => member.role !== "owner"), [members]);
  const filteredCollaborators = useMemo(() => {
    const keyword = memberSearch.trim().toLowerCase();
    if (!keyword) return collaborators;
    return collaborators.filter((member) =>
      [member.displayName, member.username, member.email]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(keyword)),
    );
  }, [collaborators, memberSearch]);

  const inviteUrl = useMemo(
    () => invite?.token ? buildPublicWebUrl(`/notebook-share/${invite.token}`) : "",
    [invite?.token],
  );
  const publicationUrl = useMemo(
    () => publication?.token && bool(publication.isActive)
      ? buildPublicWebUrl(`/public/${publication.token}`)
      : "",
    [publication?.token, publication?.isActive],
  );

  const publicationActive = Boolean(publication && bool(publication.isActive));
  const scopeMode: "private" | "invite" | "public" = publicationActive
    ? "public"
    : invite
      ? "invite"
      : "private";
  const scopeTitle = scopeMode === "public"
    ? t("shareManage.dialog.scopeTitle.public")
    : scopeMode === "invite"
      ? t("shareManage.dialog.scopeTitle.invite")
      : t("shareManage.dialog.scopeTitle.private");
  const scopeDescription = scopeMode === "public"
    ? publication?.permission === "write"
      ? t("shareManage.dialog.scopeDesc.publicEdit")
      : publication?.permission === "comment"
        ? t("shareManage.dialog.scopeDesc.publicComment")
        : t("shareManage.dialog.scopeDesc.publicView")
    : scopeMode === "invite"
      ? invite?.role === "editor"
        ? t("shareManage.dialog.scopeDesc.inviteEdit")
        : t("shareManage.dialog.scopeDesc.inviteView")
      : t("shareManage.dialog.scopeDesc.private");
  const copyUrl = publicationUrl || inviteUrl;
  const canTransfer = !notebook.workspaceId && owner?.userId === me?.id && collaborators.length > 0;
  const memberDisabledUserLabels = useMemo(() => {
    const labels: Record<string, string> = {};
    members.forEach((member) => { labels[member.userId] = t("shareManage.dialog.memberDisabled.alreadyCollaborator"); });
    if (me?.id) labels[me.id] = t("shareManage.dialog.memberDisabled.self");
    return labels;
  }, [me?.id, members, t]);
  const aclDisabledUserLabels = useMemo(() => {
    const labels: Record<string, string> = {};
    if (me?.id) labels[me.id] = t("shareManage.dialog.memberDisabled.self");
    overrides.forEach((entry) => { labels[entry.userId] = t("shareManage.dialog.memberDisabled.hasOverride"); });
    return labels;
  }, [me?.id, overrides, t]);

  function applyInvite(next: NotebookShareLink | null) {
    setInvite(next);
    if (!next) return;
    setInviteRole(next.role);
    setInviteMaxUses(next.maxUses ? String(next.maxUses) : "");
    setInviteExpiresAt(toLocalDateTime(next.expiresAt));
  }

  function applyPublication(next: NotebookPublication | null) {
    setPublication(next);
    if (!next) return;
    setPublicationDraft({
      accessMode: next.accessMode,
      permission: next.permission,
      secret: "",
      expiresAt: toLocalDateTime(next.expiresAt),
      allowDownload: bool(next.allowDownload),
      allowComment: bool(next.allowComment),
      allowEdit: bool(next.allowEdit),
      allowReshare: bool(next.allowReshare),
    });
  }

  async function reload() {
    const [nextMe, nextSummary, nextInvite, nextPublication, nextOverrides] = await Promise.all([
      api.getMe(),
      notebookPermissionManagementApi.getSummary(notebook.id),
      api.getNotebookShareLink(notebook.id),
      notebookPublicationApi.getPublication(notebook.id),
      notebookPublicationApi.getPermissionOverrides(notebook.id),
    ]);
    setMe(nextMe);
    setSummary(nextSummary);
    setMembers(nextSummary.members);
    applyInvite(nextInvite);
    applyPublication(nextPublication);
    setOverrides(nextOverrides.direct);
    setInheritsFromParent(nextOverrides.inheritsFromParent);
    setSelectedIds(new Set());
  }

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    reload()
      .catch((error: any) => !cancelled && toast.error(error?.message || t("shareManage.toast.loadPermissionsFailed")))
      .finally(() => !cancelled && setLoading(false));
    return () => { cancelled = true; };
  }, [notebook.id]);

  async function copyLink(value: string) {
    if (!value) {
      toast.warning(t("shareManage.toast.linkAccessRequired"));
      return;
    }
    if (await copyText(value)) toast.success(t("shareManage.toast.linkCopied"));
    else toast.error(t("shareManage.toast.copyFailed"));
  }

  async function addMember() {
    if (!memberSelectedUser || saving) return;
    setSaving(true);
    try {
      await api.addNotebookMember(notebook.id, { userId: memberSelectedUser.id, role: newMemberRole });
      setShowAddMember(false);
      setMemberSelectedUser(null);
      toast.success(t("shareManage.toast.memberAdded"));
      await reload();
    } catch (error: any) {
      toast.error(error?.message || t("shareManage.toast.memberAddFailed"));
    } finally {
      setSaving(false);
    }
  }

  async function setMemberRole(member: NotebookMember, role: MemberRole) {
    try {
      await api.updateNotebookMember(notebook.id, member.userId, { role });
      toast.success(t("shareManage.toast.memberRoleUpdated"));
      await reload();
    } catch (error: any) {
      toast.error(error?.message || t("shareManage.toast.permissionUpdateFailed"));
    }
  }

  async function removeMember(member: NotebookMember) {
    if (!await confirm({
      title: t("shareManage.confirm.removeMember.title", { name: memberName(member) }),
      description: t("shareManage.confirm.removeMember.description"),
      danger: true,
    })) return;
    try {
      await api.removeNotebookMember(notebook.id, member.userId);
      toast.success(t("shareManage.toast.memberRemoved"));
      await reload();
    } catch (error: any) {
      toast.error(error?.message || t("shareManage.toast.memberRemoveFailed"));
    }
  }

  function toggleMember(userId: string) {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(userId)) next.delete(userId);
      else next.add(userId);
      return next;
    });
  }

  function toggleVisibleMembers() {
    const visibleIds = filteredCollaborators.map((member) => member.userId);
    const allSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedIds.has(id));
    setSelectedIds((current) => {
      const next = new Set(current);
      visibleIds.forEach((id) => allSelected ? next.delete(id) : next.add(id));
      return next;
    });
  }

  async function batchSetRole(role: MemberRole) {
    const targets = collaborators.filter((member) => selectedIds.has(member.userId));
    if (targets.length === 0) return;
    setSaving(true);
    try {
      await Promise.all(targets.map((member) =>
        api.updateNotebookMember(notebook.id, member.userId, { role }),
      ));
      toast.success(t("shareManage.toast.membersRoleUpdated", { count: targets.length }));
      await reload();
    } catch (error: any) {
      toast.error(error?.message || t("shareManage.toast.batchUpdateFailed"));
    } finally {
      setSaving(false);
    }
  }

  async function batchRemove() {
    const targets = collaborators.filter((member) => selectedIds.has(member.userId));
    if (targets.length === 0) return;
    if (!await confirm({
      title: t("shareManage.confirm.removeMembers.title", { count: targets.length }),
      description: t("shareManage.confirm.removeMembers.description"),
      danger: true,
    })) return;
    setSaving(true);
    try {
      await Promise.all(targets.map((member) => api.removeNotebookMember(notebook.id, member.userId)));
      toast.success(t("shareManage.toast.membersRemoved"));
      await reload();
    } catch (error: any) {
      toast.error(error?.message || t("shareManage.toast.batchRemoveFailed"));
    } finally {
      setSaving(false);
    }
  }

  function openTransfer() {
    if (!collaborators[0]) return;
    setTransferTargetId(collaborators[0].userId);
    setTransferOpen(true);
  }

  async function transferOwnership() {
    const target = collaborators.find((member) => member.userId === transferTargetId);
    if (!target) return;
    setSaving(true);
    try {
      const result = await notebookPermissionManagementApi.transferOwnership(notebook.id, target.userId);
      setTransferOpen(false);
      toast.success(t("shareManage.toast.ownershipTransferred", { name: memberName(target) }));
      if (result.detachedFromParent) {
        toast.info(t("shareManage.toast.ownershipDetached"));
      }
      await reload();
    } catch (error: any) {
      toast.error(error?.message || t("shareManage.toast.ownershipTransferFailed"));
    } finally {
      setSaving(false);
    }
  }

  async function saveInvite() {
    const maxUses = inviteMaxUses.trim() ? Number(inviteMaxUses) : null;
    if (maxUses !== null && (!Number.isInteger(maxUses) || maxUses < 1)) {
      toast.error(t("shareManage.toast.maxUsesInvalid"));
      return;
    }
    setSaving(true);
    try {
      const input = {
        role: inviteRole,
        maxUses,
        expiresAt: inviteExpiresAt ? new Date(inviteExpiresAt).toISOString() : null,
      };
      const next = invite
        ? await api.updateNotebookShareLink(notebook.id, input)
        : await api.createNotebookShareLink(notebook.id, input);
      applyInvite(next);
      toast.success(invite ? t("shareManage.toast.inviteSaved") : t("shareManage.toast.inviteEnabled"));
    } catch (error: any) {
      toast.error(error?.message || t("shareManage.toast.inviteSaveFailed"));
    } finally {
      setSaving(false);
    }
  }

  async function rotateInvite() {
    if (!await confirm({
      title: t("shareManage.confirm.rotateInvite.title"),
      description: t("shareManage.confirm.rotateInvite.description"),
    })) return;
    applyInvite(await api.updateNotebookShareLink(notebook.id, { rotateToken: true }));
    toast.success(t("shareManage.toast.inviteRotated"));
  }

  async function resetInviteUses() {
    applyInvite(await api.updateNotebookShareLink(notebook.id, { resetUses: true }));
    toast.success(t("shareManage.toast.inviteUsesReset"));
  }

  async function revokeInvite() {
    if (!await confirm({
      title: t("shareManage.confirm.revokeInvite.title"),
      description: t("shareManage.confirm.revokeInvite.description"),
      danger: true,
    })) return;
    await api.deleteNotebookShareLink(notebook.id);
    applyInvite(null);
    toast.success(t("shareManage.toast.inviteClosed"));
    await reload();
  }

  async function savePublication() {
    if (
      (publicationDraft.accessMode === "code" || publicationDraft.accessMode === "password") &&
      !publication?.hasSecret &&
      !publicationDraft.secret.trim()
    ) {
      toast.error(t("shareManage.toast.credentialRequired"));
      return;
    }
    setSaving(true);
    try {
      const next = await notebookPublicationApi.savePublication(notebook.id, {
        accessMode: publicationDraft.accessMode,
        permission: publicationDraft.permission,
        secret: publicationDraft.secret.trim() || undefined,
        expiresAt: publicationDraft.expiresAt
          ? new Date(publicationDraft.expiresAt).toISOString()
          : null,
        allowDownload: publicationDraft.allowDownload,
        allowComment: publicationDraft.allowComment,
        allowEdit: publicationDraft.allowEdit,
        allowReshare: publicationDraft.allowReshare,
      });
      applyPublication(next);
      toast.success(t("shareManage.toast.publicationSaved"));
    } catch (error: any) {
      toast.error(error?.message || t("shareManage.toast.publicationSaveFailed"));
    } finally {
      setSaving(false);
    }
  }

  async function revokePublication() {
    if (!await confirm({
      title: t("shareManage.confirm.revokePublication.title"),
      description: t("shareManage.confirm.revokePublication.description"),
      danger: true,
    })) return;
    await notebookPublicationApi.revokePublication(notebook.id);
    setPublication((current) => current ? { ...current, isActive: 0 } : current);
    setComments([]);
    toast.success(t("shareManage.toast.publicationClosed"));
    await reload();
  }

  async function setPrivateScope() {
    if (scopeMode === "private") return;
    if (!await confirm({
      title: t("shareManage.confirm.privateScope.title"),
      description: t("shareManage.confirm.privateScope.description"),
    })) return;
    setSaving(true);
    try {
      if (invite) await api.deleteNotebookShareLink(notebook.id);
      if (publicationActive) await notebookPublicationApi.revokePublication(notebook.id);
      applyInvite(null);
      setPublication((current) => current ? { ...current, isActive: 0 } : null);
      toast.success(t("shareManage.toast.privateOnly"));
      await reload();
    } catch (error: any) {
      toast.error(error?.message || t("shareManage.toast.scopeUpdateFailed"));
    } finally {
      setSaving(false);
    }
  }

  async function loadComments() {
    if (!publicationActive) return setComments([]);
    try {
      setComments(await notebookPublicationApi.getManagedComments(notebook.id));
    } catch (error: any) {
      toast.error(error?.message || t("shareManage.toast.commentsLoadFailed"));
    }
  }

  async function moderateComment(
    comment: ManagedPublicationComment,
    input: { isResolved?: boolean; isHidden?: boolean },
  ) {
    await notebookPublicationApi.moderateComment(notebook.id, comment.id, input);
    await loadComments();
  }

  async function deleteComment(comment: ManagedPublicationComment) {
    if (!await confirm({
      title: t("shareManage.confirm.deleteComment.title"),
      description: t("shareManage.confirm.deleteComment.description"),
      danger: true,
    })) return;
    await notebookPublicationApi.deleteManagedComment(notebook.id, comment.id);
    await loadComments();
  }

  async function addOverride() {
    if (!aclSelectedUser || saving) return;
    setSaving(true);
    try {
      await notebookPublicationApi.setPermissionOverride(notebook.id, aclSelectedUser.id, {
        permission: aclPermission,
        allowDownload: aclAllowDownload,
        allowReshare: aclAllowReshare,
      });
      setAclSelectedUser(null);
      toast.success(t("shareManage.toast.overrideAdded"));
      await reload();
    } catch (error: any) {
      toast.error(error?.message || t("shareManage.toast.overrideAddFailed"));
    } finally {
      setSaving(false);
    }
  }

  async function updateOverride(entry: NotebookPermissionOverride, permission: NotebookDirectoryPermission) {
    try {
      await notebookPublicationApi.setPermissionOverride(notebook.id, entry.userId, {
        permission,
        allowDownload: bool(entry.allowDownload),
        allowReshare: bool(entry.allowReshare),
      });
      await reload();
    } catch (error: any) {
      toast.error(error?.message || t("shareManage.toast.permissionUpdateFailed"));
    }
  }

  async function removeOverride(userId: string) {
    await notebookPublicationApi.removePermissionOverride(notebook.id, userId);
    await reload();
  }

  const headerTitle = view === "overview"
    ? t("shareManage.dialog.title.overview")
    : view === "scope"
      ? t("shareManage.dialog.title.scope")
      : t("shareManage.dialog.title.permissions");

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/45 px-3 py-5 backdrop-blur-sm">
      <div className="relative flex max-h-[94vh] w-full max-w-[760px] flex-col overflow-hidden rounded-2xl border border-app-border bg-app-surface shadow-2xl">
        <header className="flex items-center justify-between px-6 py-5">
          <div className="flex min-w-0 items-center gap-2.5">
            {view !== "overview" && (
              <button onClick={() => setView("overview")} className="rounded-lg p-1.5 text-tx-secondary hover:bg-app-hover" aria-label={t("shareManage.dialog.back")}>
                <ArrowLeft size={18} />
              </button>
            )}
            <div className="min-w-0">
              <h2 className="text-xl font-semibold text-tx-primary">{headerTitle}</h2>
              <p className="mt-0.5 truncate text-xs text-tx-tertiary">
                {notebook.icon} {notebook.name} · {t("shareManage.dialog.subtitleSuffix")}
              </p>
            </div>
          </div>
          <button onClick={onClose} className="rounded-lg p-2 text-tx-secondary hover:bg-app-hover" aria-label={t("shareManage.dialog.close")}>
            <X size={20} />
          </button>
        </header>

        <main className="min-h-0 flex-1 overflow-y-auto px-6 pb-6">
          {loading ? (
            <div className="py-24 text-center text-sm text-tx-tertiary">{t("shareManage.dialog.loading")}</div>
          ) : view === "overview" ? (
            <div className="space-y-7">
              <section>
                <div className="mb-3 flex items-center justify-between">
                  <h3 className="text-base font-medium text-tx-secondary">{t("shareManage.dialog.sectionShareScope")}</h3>
                  <button onClick={() => copyLink(copyUrl)} className="flex items-center gap-1.5 text-sm font-medium text-accent-primary">
                    <Link2 size={17} />{t("shareManage.dialog.copyLink")}
                  </button>
                </div>
                <button onClick={() => setView("scope")} className="flex w-full items-center gap-3 rounded-lg border border-app-border bg-app-hover/35 px-4 py-3 text-left hover:bg-app-hover">
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-app-surface text-tx-secondary shadow-sm">
                    {scopeMode === "private" ? <LockKeyhole size={18} /> : scopeMode === "invite" ? <Users size={18} /> : <ShieldCheck size={18} />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-tx-primary">{scopeTitle}</div>
                    <div className="mt-0.5 truncate text-xs text-tx-tertiary">{scopeDescription}</div>
                  </div>
                  <ChevronRight size={18} className="text-tx-tertiary" />
                </button>
              </section>

              <section>
                <div className="mb-3 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <h3 className="text-base font-medium text-tx-secondary">{t("shareManage.dialog.allCollaborators")}</h3>
                    <span className="rounded-full bg-app-hover px-2 py-0.5 text-[11px] text-tx-tertiary">{members.length}</span>
                  </div>
                  <button
                    onClick={() => {
                      setMemberSelectedUser(null);
                      setShowAddMember((current) => !current);
                    }}
                    className="flex items-center gap-1 text-sm font-medium text-accent-primary"
                  >
                    <UserPlus size={17} />{t("shareManage.dialog.addCollaborator")}
                  </button>
                </div>

                {showAddMember && (
                  <div className="mb-3 rounded-xl border border-accent-primary/25 bg-accent-primary/[0.04] p-3">
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <div className="min-w-0 flex-1">
                        <UserPickerCombobox
                          value={memberSelectedUser}
                          onChange={setMemberSelectedUser}
                          disabledUserLabels={memberDisabledUserLabels}
                          placeholder={t("shareManage.dialog.searchUserPlaceholder")}
                          autoFocus
                          idPrefix="notebook-member-user"
                        />
                      </div>
                      <select value={newMemberRole} onChange={(event) => setNewMemberRole(event.target.value as MemberRole)} className="h-10 rounded-lg border border-app-border bg-app-bg px-3 text-sm sm:w-28">
                        <option value="viewer">{t("shareManage.memberRole.viewer")}</option>
                        <option value="editor">{t("shareManage.memberRole.editor")}</option>
                      </select>
                      <Button disabled={!memberSelectedUser || saving} onClick={() => void addMember()}>
                        {saving ? t("shareManage.action.adding") : t("shareManage.action.add")}
                      </Button>
                    </div>
                  </div>
                )}

                <div className="overflow-hidden rounded-xl border border-app-border">
                  <div className="flex h-12 items-center gap-3 border-b border-app-border px-4">
                    <input
                      type="checkbox"
                      checked={filteredCollaborators.length > 0 && filteredCollaborators.every((member) => selectedIds.has(member.userId))}
                      onChange={toggleVisibleMembers}
                      aria-label={t("shareManage.dialog.selectAllCollaboratorsAria")}
                    />
                    <span className="text-sm font-medium text-tx-primary">{t("shareManage.dialog.selectAll")}</span>
                    <div className="ml-auto flex w-52 items-center gap-2 rounded-lg bg-app-hover/50 px-2.5 py-1.5">
                      <Search size={15} className="text-tx-tertiary" />
                      <input value={memberSearch} onChange={(event) => setMemberSearch(event.target.value)} placeholder={t("shareManage.dialog.searchCollaboratorPlaceholder")} className="min-w-0 flex-1 bg-transparent text-xs outline-none" />
                    </div>
                  </div>

                  {selectedIds.size > 0 && (
                    <div className="flex flex-wrap items-center gap-2 border-b border-app-border bg-accent-primary/[0.04] px-4 py-2">
                      <span className="mr-auto text-xs text-tx-secondary">{t("shareManage.dialog.selectedMembers", { count: selectedIds.size })}</span>
                      <Button size="sm" variant="outline" disabled={saving} onClick={() => batchSetRole("viewer")}>{t("shareManage.dialog.setViewer")}</Button>
                      <Button size="sm" variant="outline" disabled={saving} onClick={() => batchSetRole("editor")}>{t("shareManage.dialog.setEditor")}</Button>
                      <Button size="sm" variant="outline" disabled={saving} className="text-red-500" onClick={batchRemove}>{t("shareManage.action.remove")}</Button>
                    </div>
                  )}

                  {owner && (
                    <div>
                      <div className="px-4 pb-1 pt-4 text-xs text-tx-tertiary">{t("shareManage.dialog.owner.label")}</div>
                      <div className="flex items-center gap-3 px-4 py-3">
                        <input type="checkbox" disabled aria-label={t("shareManage.dialog.owner.lockedAria")} />
                        <Avatar member={owner} />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="truncate text-sm font-medium text-tx-primary">{memberName(owner)}</span>
                            {owner.userId === me?.id && <span className="text-xs text-tx-tertiary">{t("shareManage.dialog.owner.me")}</span>}
                            <span className="rounded border border-accent-primary/35 bg-accent-primary/5 px-1.5 py-0.5 text-[11px] text-accent-primary">{t("shareManage.dialog.owner.badge")}</span>
                          </div>
                          <div className="mt-0.5 text-xs text-tx-tertiary">{t("shareManage.dialog.owner.desc")}</div>
                        </div>
                        {canTransfer ? (
                          <button onClick={openTransfer} className="shrink-0 text-sm font-medium text-accent-primary">{t("shareManage.dialog.owner.transfer")}</button>
                        ) : (
                          <span className="shrink-0 text-xs text-tx-tertiary">{t("shareManage.dialog.owner.canManage")}</span>
                        )}
                      </div>
                    </div>
                  )}

                  <div className="px-4 pb-1 pt-3 text-xs text-tx-tertiary">{t("shareManage.dialog.collaborators.label")}</div>
                  {filteredCollaborators.length === 0 ? (
                    <div className="px-4 py-10 text-center text-sm text-tx-tertiary">
                      {collaborators.length === 0 ? t("shareManage.dialog.collaborators.emptyNone") : t("shareManage.dialog.collaborators.emptyNoMatch")}
                    </div>
                  ) : filteredCollaborators.map((member) => (
                    <div key={member.userId} className="flex items-center gap-3 border-t border-app-border px-4 py-3">
                      <input type="checkbox" checked={selectedIds.has(member.userId)} onChange={() => toggleMember(member.userId)} aria-label={t("shareManage.dialog.selectMemberAria", { name: memberName(member) })} />
                      <Avatar member={member} />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium text-tx-primary">{memberName(member)}</div>
                        <div className="mt-0.5 truncate text-xs text-tx-tertiary">{t(memberSourceKey(member))}{member.email ? ` · ${member.email}` : ""}</div>
                      </div>
                      <select value={member.role} onChange={(event) => setMemberRole(member, event.target.value as MemberRole)} className="h-8 rounded-md border border-app-border bg-app-bg px-2 text-xs">
                        <option value="viewer">{t("shareManage.memberRole.viewer")}</option>
                        <option value="editor">{t("shareManage.memberRole.editor")}</option>
                      </select>
                      <button onClick={() => removeMember(member)} className="rounded-md p-1.5 text-tx-tertiary hover:bg-red-500/10 hover:text-red-500" title={t("shareManage.dialog.removeCollaborator")}><Trash2 size={15} /></button>
                    </div>
                  ))}
                </div>
              </section>

              <button onClick={() => setView("permissions")} className="flex w-full items-center gap-3 rounded-xl px-2 py-3 text-left hover:bg-app-hover">
                <Settings2 size={20} className="text-tx-secondary" />
                <div className="flex-1">
                  <div className="text-base font-medium text-tx-primary">{t("shareManage.dialog.permissionEntry")}</div>
                  <div className="mt-0.5 text-xs text-tx-tertiary">{t("shareManage.dialog.permissionEntryDesc")}</div>
                </div>
                <ChevronRight size={18} className="text-tx-tertiary" />
              </button>
            </div>
          ) : view === "scope" ? (
            <div className="space-y-4">
              <section className={cn("rounded-xl border p-4", scopeMode === "private" ? "border-accent-primary bg-accent-primary/[0.04]" : "border-app-border")}>
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-app-hover"><LockKeyhole size={19} /></div>
                  <div className="min-w-0 flex-1">
                    <h3 className="text-sm font-semibold">{t("shareManage.dialog.privateCard.title")}</h3>
                    <p className="mt-1 text-xs text-tx-tertiary">{t("shareManage.dialog.privateCard.desc")}</p>
                  </div>
                  {scopeMode !== "private" && <Button size="sm" variant="outline" onClick={setPrivateScope} disabled={saving}>{t("shareManage.dialog.privateCard.useThis")}</Button>}
                </div>
              </section>

              <section className={cn("rounded-xl border p-4", scopeMode === "invite" ? "border-accent-primary bg-accent-primary/[0.04]" : "border-app-border")}>
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-app-hover"><Users size={19} /></div>
                  <div><h3 className="text-sm font-semibold">{t("shareManage.dialog.invite.title")}</h3><p className="mt-1 text-xs text-tx-tertiary">{t("shareManage.dialog.invite.desc")}</p></div>
                </div>
                <div className="mt-4 grid gap-3 sm:grid-cols-3">
                  <label className="space-y-1"><span className="text-xs text-tx-secondary">{t("shareManage.dialog.invite.role")}</span><select value={inviteRole} onChange={(event) => setInviteRole(event.target.value as MemberRole)} className="h-9 w-full rounded-lg border border-app-border bg-app-bg px-2 text-sm"><option value="viewer">{t("shareManage.memberRole.viewer")}</option><option value="editor">{t("shareManage.memberRole.editor")}</option></select></label>
                  <label className="space-y-1"><span className="text-xs text-tx-secondary">{t("shareManage.dialog.invite.maxUses")}</span><Input type="number" min={1} value={inviteMaxUses} onChange={(event) => setInviteMaxUses(event.target.value)} placeholder={t("shareManage.dialog.invite.maxUsesPlaceholder")} className="h-9" /></label>
                  <label className="space-y-1"><span className="text-xs text-tx-secondary">{t("shareManage.dialog.invite.expires")}</span><Input type="datetime-local" value={inviteExpiresAt} onChange={(event) => setInviteExpiresAt(event.target.value)} className="h-9" /></label>
                </div>
                {invite && <div className="mt-3"><div className="flex gap-2"><Input readOnly value={inviteUrl} className="h-9 text-xs" /><Button variant="outline" onClick={() => copyLink(inviteUrl)}><Copy size={14} className="mr-1" />{t("shareManage.action.copy")}</Button></div><p className="mt-1 text-[11px] text-tx-tertiary">{invite.maxUses
                  ? t("shareManage.dialog.invite.usedWithMax", { used: invite.useCount || 0, max: invite.maxUses })
                  : t("shareManage.dialog.invite.used", { used: invite.useCount || 0 })}</p></div>}
                <div className="mt-3 flex flex-wrap justify-end gap-2">
                  {invite && <><Button variant="outline" onClick={resetInviteUses}><RotateCcw size={13} className="mr-1" />{t("shareManage.dialog.invite.reset")}</Button><Button variant="outline" onClick={rotateInvite}><RefreshCw size={13} className="mr-1" />{t("shareManage.dialog.invite.rotate")}</Button><Button variant="outline" className="text-red-500" onClick={revokeInvite}><Unlink size={13} className="mr-1" />{t("shareManage.dialog.invite.close")}</Button></>}
                  <Button onClick={saveInvite} disabled={saving}>{invite ? t("shareManage.dialog.invite.saveExisting") : t("shareManage.dialog.invite.enable")}</Button>
                </div>
              </section>

              <section className={cn("rounded-xl border p-4", scopeMode === "public" ? "border-accent-primary bg-accent-primary/[0.04]" : "border-app-border")}>
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-app-hover"><ShieldCheck size={19} /></div>
                  <div><h3 className="text-sm font-semibold">{t("shareManage.dialog.publish.title")}</h3><p className="mt-1 text-xs text-tx-tertiary">{t("shareManage.dialog.publish.desc")}</p></div>
                </div>
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <label className="space-y-1"><span className="text-xs text-tx-secondary">{t("shareManage.dialog.publish.accessMode")}</span><select value={publicationDraft.accessMode} onChange={(event) => setPublicationDraft((draft) => ({ ...draft, accessMode: event.target.value as NotebookPublicationAccessMode }))} className="h-10 w-full rounded-lg border border-app-border bg-app-bg px-3 text-sm"><option value="public">{t("shareManage.dialog.publish.accessAnyone")}</option><option value="link">{t("shareManage.dialog.publish.accessLink")}</option><option value="code">{t("shareManage.dialog.publish.accessCode")}</option><option value="password">{t("shareManage.dialog.publish.accessPassword")}</option></select></label>
                  <label className="space-y-1"><span className="text-xs text-tx-secondary">{t("shareManage.dialog.publish.basePermission")}</span><select value={publicationDraft.permission} onChange={(event) => { const permission = event.target.value as NotebookPublicationPermission; setPublicationDraft((draft) => ({ ...draft, permission, allowComment: permission !== "read", allowEdit: permission === "write" })); }} className="h-10 w-full rounded-lg border border-app-border bg-app-bg px-3 text-sm"><option value="read">{t("shareManage.dialog.publish.permRead")}</option><option value="comment">{t("shareManage.dialog.publish.permComment")}</option><option value="write">{t("shareManage.dialog.publish.permWrite")}</option></select></label>
                </div>
                {(publicationDraft.accessMode === "code" || publicationDraft.accessMode === "password") && <label className="mt-3 block space-y-1"><span className="text-xs text-tx-secondary">{publicationDraft.accessMode === "code" ? t("shareManage.dialog.publish.secretCode") : t("shareManage.dialog.publish.secretPassword")}</span><Input type={publicationDraft.accessMode === "password" ? "password" : "text"} value={publicationDraft.secret} onChange={(event) => setPublicationDraft((draft) => ({ ...draft, secret: event.target.value }))} placeholder={publication?.hasSecret ? t("shareManage.dialog.publish.secretKeepPlaceholder") : t("shareManage.dialog.publish.secretSetPlaceholder")} /></label>}
                <label className="mt-3 block space-y-1"><span className="text-xs text-tx-secondary">{t("shareManage.dialog.publish.expires")}</span><Input type="datetime-local" value={publicationDraft.expiresAt} onChange={(event) => setPublicationDraft((draft) => ({ ...draft, expiresAt: event.target.value }))} /></label>
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  <CapabilityToggle checked={publicationDraft.allowDownload} label={t("shareManage.dialog.publish.allowDownload")} onChange={(checked) => setPublicationDraft((draft) => ({ ...draft, allowDownload: checked }))} />
                  <CapabilityToggle checked={publicationDraft.allowComment} label={t("shareManage.dialog.publish.allowComment")} onChange={(checked) => setPublicationDraft((draft) => ({ ...draft, allowComment: checked }))} />
                  <CapabilityToggle checked={publicationDraft.allowEdit} disabled={publicationDraft.permission !== "write"} label={t("shareManage.dialog.publish.allowEdit")} onChange={(checked) => setPublicationDraft((draft) => ({ ...draft, allowEdit: checked }))} />
                  <CapabilityToggle checked={publicationDraft.allowReshare} label={t("shareManage.dialog.publish.allowReshare")} onChange={(checked) => setPublicationDraft((draft) => ({ ...draft, allowReshare: checked }))} />
                </div>
                {publicationUrl && <div className="mt-3 flex gap-2"><Input readOnly value={publicationUrl} className="text-xs" /><Button variant="outline" onClick={() => copyLink(publicationUrl)}><Copy size={14} className="mr-1" />{t("shareManage.action.copy")}</Button></div>}
                <div className="mt-4 flex justify-end gap-2">{publicationActive && <Button variant="outline" className="text-red-500" onClick={revokePublication}>{t("shareManage.dialog.publish.revoke")}</Button>}<Button onClick={savePublication} disabled={saving}>{publicationActive ? t("shareManage.dialog.publish.saveExisting") : t("shareManage.dialog.publish.enable")}</Button></div>
              </section>

              {publicationActive && (
                <section>
                  <div className="mb-2 flex items-center justify-between"><div className="flex items-center gap-2 text-sm font-semibold"><MessageCircle size={15} />{t("shareManage.dialog.comments.title")}</div><Button size="sm" variant="ghost" onClick={loadComments}><RefreshCw size={13} /></Button></div>
                  <div className="divide-y divide-app-border overflow-hidden rounded-xl border border-app-border">
                    {comments.length === 0 ? <div className="p-6 text-center text-sm text-tx-tertiary">{t("shareManage.dialog.comments.empty")}</div> : comments.map((comment) => (
                      <div key={comment.id} className={cn("p-3", bool(comment.isHidden) && "opacity-60")}>
                        <div className="flex items-center justify-between gap-3"><div className="text-xs font-medium">{comment.nickname} · {comment.noteTitle}</div><div className="text-[10px] text-tx-tertiary">{new Date(comment.createdAt).toLocaleString()}</div></div>
                        <p className="mt-1 whitespace-pre-wrap text-sm">{comment.content}</p>
                        <div className="mt-2 flex gap-2"><Button size="sm" variant="outline" onClick={() => moderateComment(comment, { isResolved: !bool(comment.isResolved) })}>{bool(comment.isResolved) ? t("shareManage.dialog.comments.unresolve") : t("shareManage.dialog.comments.resolve")}</Button><Button size="sm" variant="outline" onClick={() => moderateComment(comment, { isHidden: !bool(comment.isHidden) })}>{bool(comment.isHidden) ? t("shareManage.dialog.comments.restore") : t("shareManage.dialog.comments.hide")}</Button><Button size="sm" variant="outline" className="text-red-500" onClick={() => deleteComment(comment)}><Trash2 size={13} /></Button></div>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </div>
          ) : (
            <div className="space-y-5">
              <section className="rounded-xl border border-app-border bg-app-hover/20 p-4">
                <div className="flex items-start gap-3"><AlertTriangle size={18} className="mt-0.5 shrink-0 text-amber-500" /><div><h3 className="text-sm font-semibold">{t("shareManage.dialog.inherit.title")}</h3><p className="mt-1 text-xs leading-5 text-tx-tertiary">{t("shareManage.dialog.inherit.base")}{inheritsFromParent ? t("shareManage.dialog.inherit.hasParent") : t("shareManage.dialog.inherit.isRoot")}</p></div></div>
              </section>
              <section>
                <div className="grid gap-2 sm:grid-cols-[140px_1fr_auto]">
                  <select value={aclPermission} onChange={(event) => setAclPermission(event.target.value as NotebookDirectoryPermission)} className="h-10 rounded-lg border border-app-border bg-app-bg px-2 text-sm">
                    <option value="none">{t("shareManage.dialog.acl.none")}</option>
                    <option value="read">{t("shareManage.dialog.acl.read")}</option>
                    <option value="comment">{t("shareManage.dialog.acl.comment")}</option>
                    <option value="write">{t("shareManage.dialog.acl.write")}</option>
                    <option value="manage">{t("shareManage.dialog.acl.manage")}</option>
                  </select>
                  <UserPickerCombobox
                    value={aclSelectedUser}
                    onChange={setAclSelectedUser}
                    disabledUserLabels={aclDisabledUserLabels}
                    placeholder={t("shareManage.dialog.acl.searchPlaceholder")}
                    idPrefix="notebook-acl-user"
                  />
                  <Button disabled={!aclSelectedUser || saving} onClick={() => void addOverride()}>
                    {saving ? t("shareManage.action.adding") : t("shareManage.action.add")}
                  </Button>
                </div>
                <div className="mt-2 flex gap-4 text-xs"><label className="flex items-center gap-1.5"><input type="checkbox" checked={aclAllowDownload} onChange={(event) => setAclAllowDownload(event.target.checked)} />{t("shareManage.dialog.acl.allowDownload")}</label><label className="flex items-center gap-1.5"><input type="checkbox" checked={aclAllowReshare} onChange={(event) => setAclAllowReshare(event.target.checked)} />{t("shareManage.dialog.acl.allowReshare")}</label></div>
              </section>
              <section>
                <div className="mb-2 text-sm font-semibold">{t("shareManage.dialog.acl.rulesTitle")}</div>
                <div className="divide-y divide-app-border overflow-hidden rounded-xl border border-app-border">
                  {overrides.length === 0 ? <div className="p-8 text-center text-sm text-tx-tertiary">{t("shareManage.dialog.acl.empty")}</div> : overrides.map((entry) => (
                    <div key={entry.userId} className="flex items-center gap-3 px-3 py-3"><div className="min-w-0 flex-1"><div className="truncate text-sm">{entry.displayName || entry.username}</div><div className="text-[11px] text-tx-tertiary">{bool(entry.allowDownload) ? t("shareManage.dialog.acl.downloadable") : t("shareManage.dialog.acl.notDownloadable")} · {bool(entry.allowReshare) ? t("shareManage.dialog.acl.reshareable") : t("shareManage.dialog.acl.notReshareable")}</div></div><select value={entry.permission} onChange={(event) => updateOverride(entry, event.target.value as NotebookDirectoryPermission)} className="h-8 rounded border border-app-border bg-app-bg px-2 text-xs"><option value="none">{t("shareManage.dialog.acl.none")}</option><option value="read">{t("shareManage.dialog.acl.read")}</option><option value="comment">{t("shareManage.dialog.acl.comment")}</option><option value="write">{t("shareManage.dialog.acl.write")}</option><option value="manage">{t("shareManage.dialog.acl.manage")}</option></select><button onClick={() => removeOverride(entry.userId)} className="rounded p-1.5 text-red-500 hover:bg-red-500/10"><Trash2 size={14} /></button></div>
                  ))}
                </div>
              </section>
            </div>
          )}
        </main>

        {transferOpen && (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/45 px-5 backdrop-blur-sm">
            <div className="w-full max-w-md rounded-2xl border border-app-border bg-app-surface p-5 shadow-2xl">
              <div className="flex items-start gap-3"><div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/10 text-amber-600"><Crown size={20} /></div><div><h3 className="text-base font-semibold">{t("shareManage.dialog.transfer.title")}</h3><p className="mt-1 text-xs leading-5 text-tx-tertiary">{t("shareManage.dialog.transfer.desc")}</p></div></div>
              <label className="mt-4 block space-y-1.5"><span className="text-xs text-tx-secondary">{t("shareManage.dialog.transfer.target")}</span><select value={transferTargetId} onChange={(event) => setTransferTargetId(event.target.value)} className="h-10 w-full rounded-lg border border-app-border bg-app-bg px-3 text-sm">{collaborators.map((member) => <option key={member.userId} value={member.userId}>{memberName(member)}</option>)}</select></label>
              <div className="mt-5 flex justify-end gap-2"><Button variant="outline" onClick={() => setTransferOpen(false)} disabled={saving}>{t("shareManage.action.cancel")}</Button><Button onClick={transferOwnership} disabled={!transferTargetId || saving} className="bg-amber-600 hover:bg-amber-700">{saving ? t("shareManage.dialog.transfer.submitting") : t("shareManage.dialog.transfer.confirm")}</Button></div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
