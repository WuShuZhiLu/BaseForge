import MembersPanel from "@/components/MembersPanel";
import { CreateWorkspaceDialog, JoinWorkspaceDialog } from "@/components/WorkspaceSwitcher";

/** 空间相关浮层：创建 / 加入 / 成员管理。null = 都没打开。 */
export type SpaceDialogKind = "create" | "join" | "manage" | null;

/**
 * 空间对话框组（DESIGN-AUDIT 2.1 S5c，从 `SidebarDesktop` 搬出）。
 *
 * 三个对话框原本各占一个 `useState<boolean>`（`createOpen` / `joinOpen` / `manageOpen`），
 * 三者互斥却用三个状态表达。这里收成一个 `SpaceDialogKind`：同一时刻只可能开一个，
 * 打开哪个就是一个值，不必在三处互相 `setXxx(false)` 复位。
 *
 * 工作区列表仍归 `SidebarDesktop`（空间菜单要用它渲染），所以这里不维护第二份列表：
 * 变更后通过 `onSpacesChanged` 让外壳重拉；新建成功后还要切到新空间，走 `onCreatedWorkspace`。
 */
export default function SidebarSpaceDialogs({
  dialog,
  workspaceId,
  onClose,
  onSpacesChanged,
  onCreatedWorkspace,
}: {
  dialog: SpaceDialogKind;
  /** 成员管理需要的工作区 id；为 null 时该对话框不渲染 */
  workspaceId: string | null;
  onClose: () => void;
  onSpacesChanged: () => void;
  onCreatedWorkspace: (workspaceId: string) => void;
}) {
  if (dialog === "create") {
    return (
      <CreateWorkspaceDialog
        onClose={onClose}
        onCreated={(workspace) => {
          onClose();
          onSpacesChanged();
          onCreatedWorkspace(workspace.id);
        }}
      />
    );
  }

  if (dialog === "join") {
    return (
      <JoinWorkspaceDialog
        onClose={onClose}
        onJoined={() => {
          onClose();
          onSpacesChanged();
        }}
      />
    );
  }

  if (dialog === "manage" && workspaceId) {
    return (
      <MembersPanel
        workspaceId={workspaceId}
        onClose={() => {
          onClose();
          onSpacesChanged();
        }}
      />
    );
  }

  return null;
}
