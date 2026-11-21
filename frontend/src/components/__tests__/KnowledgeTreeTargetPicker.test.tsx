// @vitest-environment jsdom

import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

import i18n from "@/i18n";
import {
  KnowledgeTreeTargetPicker,
  type KnowledgeTreeTargetOption,
} from "@/components/KnowledgeTreeTargetPicker";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true;

const targets: KnowledgeTreeTargetOption[] = [
  { id: "nb-1", title: "Alpha 知识库", canCreate: true, noteCount: 3 },
  { id: "nb-2", title: "Beta 知识库", canCreate: false },
];

function findButton(text: string): HTMLButtonElement | null {
  const match = Array.from(document.body.querySelectorAll("button"))
    .find((button) => button.textContent?.includes(text));
  return (match as HTMLButtonElement | undefined) ?? null;
}

function setSearchValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("KnowledgeTreeTargetPicker", () => {
  let root: Root | null = null;

  afterEach(() => {
    if (root) act(() => root?.unmount());
    root = null;
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  async function renderPicker(overrides: Partial<React.ComponentProps<typeof KnowledgeTreeTargetPicker>> = {}) {
    const host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    const props = {
      open: true,
      action: "import" as const,
      formatLabel: "Markdown 文件",
      targets,
      onPick: vi.fn(),
      onClose: vi.fn(),
      ...overrides,
    };
    await act(async () => {
      root?.render(<KnowledgeTreeTargetPicker {...props} />);
    });
    return props;
  }

  it("renders an accessible dialog whose title carries the format label", async () => {
    await renderPicker();

    const dialog = document.body.querySelector('[role="dialog"]');
    expect(dialog).not.toBeNull();
    expect(dialog?.getAttribute("aria-modal")).toBe("true");

    const heading = document.getElementById(dialog?.getAttribute("aria-labelledby") || "");
    expect(heading).not.toBeNull();
    expect(heading?.textContent).toBe(
      i18n.t("treeActionUi.targetImportTitle", { format: "Markdown 文件" }),
    );
    expect(heading?.textContent).toContain("Markdown 文件");
    expect(heading?.textContent).not.toContain("treeActionUi");
  });

  it("uses the create title when action is create", async () => {
    await renderPicker({ action: "create" });

    const heading = document.body.querySelector('[role="dialog"] h2');
    expect(heading?.textContent).toBe(
      i18n.t("treeActionUi.targetCreateTitle", { format: "Markdown 文件" }),
    );
    expect(heading?.textContent).toContain("Markdown 文件");
  });

  it("filters knowledge bases by search while keeping the new knowledge base row", async () => {
    await renderPicker();

    const input = document.body.querySelector<HTMLInputElement>(
      `input[placeholder="${i18n.t("treeActionUi.targetSearch")}"]`,
    );
    expect(input).not.toBeNull();

    await act(async () => {
      setSearchValue(input as HTMLInputElement, "beta");
    });

    expect(findButton("Alpha 知识库")).toBeNull();
    expect(findButton("Beta 知识库")).not.toBeNull();
    expect(findButton(i18n.t("treeActionUi.targetNewKb"))).not.toBeNull();
  });

  it("shows the empty state when no knowledge base matches", async () => {
    await renderPicker();

    const input = document.body.querySelector<HTMLInputElement>(
      `input[placeholder="${i18n.t("treeActionUi.targetSearch")}"]`,
    );
    await act(async () => {
      setSearchValue(input as HTMLInputElement, "zzz");
    });

    expect(document.body.textContent).toContain(i18n.t("treeActionUi.targetEmpty"));
    expect(findButton(i18n.t("treeActionUi.targetNewKb"))).not.toBeNull();
  });

  it("disables targets without create permission", async () => {
    await renderPicker();

    const beta = findButton("Beta 知识库");
    expect(beta).not.toBeNull();
    expect(beta?.disabled).toBe(true);
    expect(beta?.textContent).toContain(i18n.t("treeActionUi.targetNoPermission"));

    const alpha = findButton("Alpha 知识库");
    expect(alpha?.disabled).toBe(false);
  });

  it("calls onClose on Escape", async () => {
    const props = await renderPicker();

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });

    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it("calls onClose when the backdrop is clicked", async () => {
    const props = await renderPicker();

    const backdrop = document.body.querySelector<HTMLButtonElement>(
      `button[aria-label="${i18n.t("treeActionUi.targetClose")}"]`,
    );
    await act(async () => {
      backdrop?.click();
    });

    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it("emits the new-knowledge-base payload", async () => {
    const props = await renderPicker();

    const newRow = findButton(i18n.t("treeActionUi.targetNewKb"));
    await act(async () => {
      newRow?.click();
    });

    expect(props.onPick).toHaveBeenCalledWith({ kind: "new" });
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it("emits the notebook payload with the selected id", async () => {
    const props = await renderPicker();

    const alpha = findButton("Alpha 知识库");
    await act(async () => {
      alpha?.click();
    });

    expect(props.onPick).toHaveBeenCalledWith({ kind: "notebook", id: "nb-1" });
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });
});
