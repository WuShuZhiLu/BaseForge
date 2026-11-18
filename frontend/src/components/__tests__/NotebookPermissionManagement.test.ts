import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const source = readFileSync(path.resolve(__dirname, "../NotebookShareDialog.tsx"), "utf8");
const userPickerSource = readFileSync(
  path.resolve(__dirname, "../UserPickerCombobox.tsx"),
  "utf8",
);
const apiSource = readFileSync(
  path.resolve(__dirname, "../../lib/notebookPermissionManagementApi.ts"),
  "utf8",
);

describe("Notebook permission management", () => {
  it("uses a collaborator-first permission management hierarchy", () => {
    expect(source).toContain('type View = "overview" | "scope" | "permissions"');
    // 断言 i18n key 而不是中文：文案属于资源文件，源码里出现中文由
    // i18nHardcodeLedger 那条护栏统一拦截，不要在这里重复锁死某个译法。
    expect(source).toContain('t("shareManage.dialog.title.overview")');
    expect(source).toContain('t("shareManage.dialog.title.scope")');
    expect(source).toContain('t("shareManage.dialog.allCollaborators")');
    expect(source).toContain('t("shareManage.dialog.addCollaborator")');
    expect(source).toContain('t("shareManage.dialog.title.permissions")');
  });

  it("supports search, selection and batch collaborator operations", () => {
    expect(source).toContain("memberSearch");
    expect(source).toContain("toggleVisibleMembers");
    expect(source).toContain("batchSetRole");
    expect(source).toContain("batchRemove");
  });

  it("uses the same searchable dropdown picker for collaborators and explicit rules", () => {
    expect(source).toContain('import UserPickerCombobox from "@/components/UserPickerCombobox"');
    expect(source).toContain("memberSelectedUser");
    expect(source).toContain('idPrefix="notebook-member-user"');
    expect(source).toContain('disabledUserLabels={memberDisabledUserLabels}');
    expect(source).toContain("aclSelectedUser");
    expect(source).toContain('idPrefix="notebook-acl-user"');
    expect(source).toContain('disabledUserLabels={aclDisabledUserLabels}');
    expect(source).not.toContain('searchUsers("acl")');
    expect(userPickerSource).toContain('role="combobox"');
    expect(userPickerSource).toContain('role="listbox"');
    expect(userPickerSource).toContain('event.key === "ArrowDown"');
    expect(userPickerSource).toContain('event.key === "ArrowUp"');
    expect(userPickerSource).toContain('t("shareCenter.userPicker.loading")');
    expect(userPickerSource).toContain('t("shareCenter.userPicker.empty")');
  });

  it("prevents selecting the current user, an existing collaborator or explicit rule", () => {
    expect(source).toContain('labels[member.userId] = t("shareManage.dialog.memberDisabled.alreadyCollaborator")');
    expect(source).toContain('labels[me.id] = t("shareManage.dialog.memberDisabled.self")');
    expect(source).toContain('labels[entry.userId] = t("shareManage.dialog.memberDisabled.hasOverride")');
    expect(userPickerSource).toContain("disabledUserLabels[user.id]");
  });

  it("supports owner transfer without exposing it for workspace notebooks", () => {
    expect(source).toContain("!notebook.workspaceId");
    expect(source).toContain("notebookPermissionManagementApi.transferOwnership");
    expect(source).toContain('t("shareManage.dialog.owner.transfer")');
    expect(apiSource).toContain("transferOwnership(");
    expect(apiSource).toContain("/transfer-owner");
  });

  it("loads an explicit permission summary instead of guessing the owner", () => {
    expect(source).toContain("notebookPermissionManagementApi.getSummary");
    expect(apiSource).toContain("/permission-summary");
  });

  it("keeps invitation, publication, comments and ACL capabilities reachable", () => {
    expect(source).toContain('t("shareManage.dialog.invite.title")');
    expect(source).toContain('t("shareManage.dialog.publish.title")');
    expect(source).toContain('t("shareManage.dialog.comments.title")');
    expect(source).toContain('t("shareManage.dialog.inherit.title")');
    expect(source).toContain("notebookPublicationApi.setPermissionOverride");
  });
});
