import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { extname, join } from "node:path";
import zhBase from "../locales/zh-CN.json";
import enBase from "../locales/en.json";
import {
  enAdditionalTranslations,
  zhCNAdditionalTranslations,
} from "../additionalTranslations";
import {
  enYoudaoTranslations,
  zhCNYoudaoTranslations,
} from "../youdaoTranslations";
import {
  enDownloadNetworkTranslations,
  zhCNDownloadNetworkTranslations,
} from "../downloadNetworkTranslations";
import {
  enMiCloudProgressTranslations,
  zhCNMiCloudProgressTranslations,
} from "../miCloudProgressTranslations";
import {
  enLargeDocumentTranslations,
  zhCNLargeDocumentTranslations,
} from "../largeDocumentTranslations";
import {
  enWorkspaceLayoutTranslations,
  zhCNWorkspaceLayoutTranslations,
} from "../workspaceLayoutTranslations";
import {
  enSecurityAddonTranslations,
  zhCNSecurityAddonTranslations,
} from "../securityAddonTranslations";
import {
  enEditorSplitTranslations,
  zhCNEditorSplitTranslations,
} from "../editorSplitTranslations";
import {
  enCoverageTranslations,
  zhCNCoverageTranslations,
} from "../coverageTranslations";
import { enWorkspaceIssuesTranslations, zhCNWorkspaceIssuesTranslations } from "../workspaceIssuesTranslations";
import { enVoiceTranslations, zhCNVoiceTranslations } from "../voiceTranslations";

type TranslationTree = Record<string, unknown>;

function merge(base: TranslationTree, patch: TranslationTree): TranslationTree {
  const result: TranslationTree = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    const current = result[key];
    if (
      value &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      current &&
      typeof current === "object" &&
      !Array.isArray(current)
    ) {
      result[key] = merge(current as TranslationTree, value as TranslationTree);
    } else {
      result[key] = value;
    }
  }
  return result;
}

function mergePatches(base: TranslationTree, ...patches: TranslationTree[]): TranslationTree {
  return patches.reduce((current, patch) => merge(current, patch), base);
}

function getPath(tree: TranslationTree, path: string): unknown {
  return path.split(".").reduce<unknown>((value, key) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
    return (value as TranslationTree)[key];
  }, tree);
}

function leafEntries(tree: unknown, prefix = ""): Array<[string, string]> {
  if (!tree || typeof tree !== "object" || Array.isArray(tree)) return [];
  const result: Array<[string, string]> = [];
  for (const [key, value] of Object.entries(tree as TranslationTree)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "string") result.push([path, value]);
    else result.push(...leafEntries(value, path));
  }
  return result.sort(([a], [b]) => a.localeCompare(b));
}

function interpolationNames(value: string): string[] {
  return Array.from(value.matchAll(/{{\s*([\w.-]+)\s*}}/g), (match) => match[1]).sort();
}

function sourceFiles(root: string): string[] {
  return readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    const path = join(root, entry.name);
    if (entry.isDirectory()) {
      return entry.name === "__tests__" || entry.name === "i18n" ? [] : sourceFiles(path);
    }
    return [".ts", ".tsx"].includes(extname(entry.name)) && !entry.name.includes(".test.")
      ? [path]
      : [];
  });
}

function literalTranslationKeys(root: string): string[] {
  const keys = new Set<string>();
  const callPattern = /\b(?:t|tr|i18n\.t)\(\s*["'`]([^"'`$]+)["'`]/g;
  for (const path of sourceFiles(root)) {
    const source = readFileSync(path, "utf8");
    if (!source.includes("react-i18next") && !/\bi18n\.t\(/.test(source)) continue;
    for (const match of source.matchAll(callPattern)) keys.add(match[1]);
  }
  return [...keys].sort();
}

const zhAdditionalPatch = zhCNAdditionalTranslations as unknown as TranslationTree;
const enAdditionalPatch = enAdditionalTranslations as unknown as TranslationTree;
const zhYoudaoPatch = zhCNYoudaoTranslations as unknown as TranslationTree;
const enYoudaoPatch = enYoudaoTranslations as unknown as TranslationTree;
const zhDownloadNetworkPatch = zhCNDownloadNetworkTranslations as unknown as TranslationTree;
const enDownloadNetworkPatch = enDownloadNetworkTranslations as unknown as TranslationTree;
const zhMiCloudPatch = zhCNMiCloudProgressTranslations as unknown as TranslationTree;
const enMiCloudPatch = enMiCloudProgressTranslations as unknown as TranslationTree;
const zhLargeDocumentPatch = zhCNLargeDocumentTranslations as unknown as TranslationTree;
const enLargeDocumentPatch = enLargeDocumentTranslations as unknown as TranslationTree;
const zhWorkspaceLayoutPatch = zhCNWorkspaceLayoutTranslations as unknown as TranslationTree;
const enWorkspaceLayoutPatch = enWorkspaceLayoutTranslations as unknown as TranslationTree;
const zhSecurityPatch = zhCNSecurityAddonTranslations as unknown as TranslationTree;
const enSecurityPatch = enSecurityAddonTranslations as unknown as TranslationTree;
const zhEditorSplitPatch = zhCNEditorSplitTranslations as unknown as TranslationTree;
const enEditorSplitPatch = enEditorSplitTranslations as unknown as TranslationTree;
const zhCoveragePatch = zhCNCoverageTranslations as unknown as TranslationTree;
const enCoveragePatch = enCoverageTranslations as unknown as TranslationTree;

const zh = mergePatches(
  zhBase as TranslationTree,
  zhAdditionalPatch,
  zhYoudaoPatch,
  zhDownloadNetworkPatch,
  zhMiCloudPatch,
  zhLargeDocumentPatch,
  zhWorkspaceLayoutPatch,
  zhSecurityPatch,
  zhEditorSplitPatch,
  zhCoveragePatch,
  zhCNWorkspaceIssuesTranslations,
  zhCNVoiceTranslations,
);
const en = mergePatches(
  enBase as TranslationTree,
  enAdditionalPatch,
  enYoudaoPatch,
  enDownloadNetworkPatch,
  enMiCloudPatch,
  enLargeDocumentPatch,
  enWorkspaceLayoutPatch,
  enSecurityPatch,
  enEditorSplitPatch,
  enCoveragePatch,
  enWorkspaceIssuesTranslations,
  enVoiceTranslations,
);

const criticalNamespaces = [
  "editorError",
  "workspaceMembers",
  "attachmentDetail",
  "settings.versionCompare",
  "dataManager.sync",
  "dataManager.desktopData",
] as const;

function expectPatchParity(
  zhPatch: TranslationTree,
  enPatch: TranslationTree,
  namespace: string,
) {
  const zhEntries = leafEntries(getPath(zhPatch, namespace));
  const enEntries = leafEntries(getPath(enPatch, namespace));

  expect(zhEntries.map(([path]) => path)).toEqual(enEntries.map(([path]) => path));

  const enByPath = new Map(enEntries);
  for (const [path, zhValue] of zhEntries) {
    const enValue = enByPath.get(path);
    expect(enValue, `${namespace}.${path} must exist in English`).toBeTypeOf("string");
    expect(interpolationNames(zhValue)).toEqual(interpolationNames(enValue!));
  }
}

describe("release i18n coverage", () => {
  it("keeps the complete runtime translation trees in parity", () => {
    const zhEntries = leafEntries(zh);
    const enEntries = leafEntries(en);
    const zhPaths = zhEntries.map(([path]) => path);
    const enPaths = enEntries.map(([path]) => path);

    expect(zhPaths.filter((path) => !enPaths.includes(path))).toEqual([]);
    expect(enPaths.filter((path) => !zhPaths.includes(path))).toEqual([]);

    const enByPath = new Map(enEntries);
    for (const [path, zhValue] of zhEntries) {
      expect(interpolationNames(zhValue), `${path} interpolation variables`).toEqual(
        interpolationNames(enByPath.get(path)!),
      );
    }

    expect(
      enEntries
        .filter(([path, value]) => path !== "language.zh" && /[\u3400-\u9fff]/u.test(value))
        .map(([path]) => path),
    ).toEqual([]);
  });

  it("prevents untranslated Chinese UI literals in protected critical flows", () => {
    // 已清完的单个文件（历史白名单，逐个核过）。
    const protectedFiles: readonly string[] = [
      "components/settings/MobileAccountSettings.tsx",
      "components/settings/MobileSyncSettings.tsx",
      "components/settings/ServerConnectionSettings.tsx",
      "components/SyncStatusBadge.tsx",
      "components/EncryptedNoteCreateDialog.tsx",
      "components/EncryptedBlockDialog.tsx",
      "components/EncryptedNotePane.tsx",
      "components/BackupWebDavBridge.tsx",
      "components/ShareModal.tsx",
      "components/CodeBlockView.tsx",
      // 批次 II 已清完（分享页 / 2FA / 更新提示）
      "components/SharedNoteView.tsx",
      "components/PublicNotebookView.tsx",
      "components/TwoFactorLoginChallengeCenter.tsx",
      "components/common/UpdateNotifier.tsx",
      "components/NotebookShareDialog.tsx",
      "components/ShareManagementPage.tsx",
    ];

    // 已清完的整个目录：批次 II/IV/V 每清完一个目录就加一行，覆盖范围即可被机械证明。
    // 不再靠往数组里手写文件（196 个文件靠手加必然漏，且无法证明"是不是都加完了"）。
    const protectedDirs: readonly string[] = [
      "components/settings/plugins",
    ];

    // 例外必须写理由，不许靠删条目绕过。
    const exempt = new Map<string, string>([
      [
        "components/AIChatPanel.tsx",
        "上游 1.5.1 的 AIChatPanel 仍含中文（任务确认对话框等聊天内容文案，非界面 chrome），待上游 i18n 后再纳入",
      ],
    ]);

    const uiFilesUnder = (dir: string): string[] => {
      const out: string[] = [];
      for (const entry of readdirSync(join(process.cwd(), "src", dir))) {
        const rel = `${dir}/${entry}`;
        if (statSync(join(process.cwd(), "src", rel)).isDirectory()) {
          if (entry === "__tests__") continue;
          out.push(...uiFilesUnder(rel));
          continue;
        }
        if (!/\.(ts|tsx)$/.test(entry) || /\.test\.(ts|tsx)$/.test(entry)) continue;
        out.push(rel);
      }
      return out;
    };

    const targets = [
      ...protectedFiles,
      ...protectedDirs.flatMap((dir) => uiFilesUnder(dir)),
    ].filter((path) => !exempt.has(path));

    expect(targets.length).toBeGreaterThanOrEqual(protectedFiles.length);
    for (const path of targets) {
      const source = readFileSync(join(process.cwd(), "src", path), "utf8");
      const withoutComments = source
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/^\s*\/\/.*$/gm, "")
        // 开发者日志不是 UI：console.* 的参数按 C 类放过（否则每清完一个文件，
        // 都会因为一行 console.error("…失败") 卡在护栏外，逼人删日志或翻成英文）
        .split("\n")
        .filter((line) => !/^\s*console\./.test(line))
        .join("\n");
      expect(withoutComments.match(/[\u3400-\u9fff]/u), path).toBeNull();
    }
  });

  it("keeps desktop data migration copy out of hardcoded JSX and messages", () => {
    const source = readFileSync(join(process.cwd(), "src/components/DataManager.tsx"), "utf8");
    const migrationSection = source.split("function DesktopDataSafetyCard")[1]?.split("export default function DataManager()")[0];
    expect(migrationSection).toBeTruthy();
    expect(migrationSection!.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "")).not.toMatch(/[\u3400-\u9fff]/u);
  });

  it("uses the active language in the note icon picker", () => {
    const source = readFileSync(join(process.cwd(), "src/components/NoteIconPickerModal.tsx"), "utf8");
    expect(source).toContain("useTranslation()");
    expect(source).toContain("[language]");
    expect(source).not.toContain('localStorage.getItem("i18nextLng")');
  });

  it("covers mobile account, sync status and verified server connection in both languages", () => {
    for (const namespace of ["mobileAccount", "mobileSync", "serverConnection", "syncBadge", "encryptedUi", "encryptedCreate", "encryptedBlock", "encryptedNote", "webdav", "codeToolbar", "shareUi", "editorOps", "editorToolbar", "desktopSafety", "knowledgeTreeUi"]) {
      const chinese = leafEntries(getPath(zh, namespace));
      const english = leafEntries(getPath(en, namespace));
      expect(chinese.map(([key]) => key)).toEqual(english.map(([key]) => key));
      expect(chinese.length).toBeGreaterThan(0);
      for (const [key, value] of chinese) {
        const englishValue = english.find(([name]) => name === key)?.[1];
        expect(englishValue, `${namespace}.${key}`).toBeTypeOf("string");
        expect(interpolationNames(value)).toEqual(interpolationNames(englishValue!));
      }
    }
  });

  it("defines every literal translation key used by the frontend", () => {
    // i18next 官方 "ns:key" 语法（如 t("editorImportUi:xxx")）在资源树里等价于 "ns.key"。
    const normalize = (key: string) => key.replace(":", ".");
    const keys = literalTranslationKeys(join(process.cwd(), "src"));
    expect(keys.filter((key) => getPath(zh, normalize(key)) === undefined)).toEqual([]);
    expect(keys.filter((key) => getPath(en, normalize(key)) === undefined)).toEqual([]);
  });

  it.each(criticalNamespaces)("keeps %s key and interpolation parity", (namespace) => {
    expectPatchParity(zhAdditionalPatch, enAdditionalPatch, namespace);
  });

  it("keeps Youdao import translation parity", () => {
    expectPatchParity(zhYoudaoPatch, enYoudaoPatch, "youdaoImport");
  });

  it("keeps download translation parity", () => {
    expectPatchParity(zhDownloadNetworkPatch, enDownloadNetworkPatch, "download");
  });

  it("keeps Mi Cloud progress translation parity", () => {
    expectPatchParity(zhMiCloudPatch, enMiCloudPatch, "miCloud");
  });

  it("keeps large-document translation parity", () => {
    expectPatchParity(zhLargeDocumentPatch, enLargeDocumentPatch, "markdown.largeDocument");
  });

  it("keeps workspace layout translation parity", () => {
    expectPatchParity(zhWorkspaceLayoutPatch, enWorkspaceLayoutPatch, "workspaceLayout");
  });

  it("keeps security settings addon translation parity", () => {
    expectPatchParity(zhSecurityPatch, enSecurityPatch, "securitySettings");
  });

  it("keeps editor split translation parity", () => {
    expectPatchParity(zhEditorSplitPatch, enEditorSplitPatch, "editorTabs");
  });

  it("keeps coverage translation parity", () => {
    expect(leafEntries(zhCoveragePatch).map(([path]) => path)).toEqual(
      leafEntries(enCoveragePatch).map(([path]) => path),
    );
  });

  it("defines the complete LAN discovery key set in both languages", () => {
    for (const key of [
      "lanDiscoveryTitle",
      "lanUnavailable",
      "lanNotFound",
      "lanRescan",
      "lanScanning",
      "lanUseThis",
    ]) {
      expect(getPath(zh, `server.${key}`), `zh-CN server.${key}`).toBeTypeOf("string");
      expect(getPath(en, `server.${key}`), `en server.${key}`).toBeTypeOf("string");
    }
  });

  it("patches the known sidebar locale drift in both directions", () => {
    for (const key of [
      "emptyTrash",
      "emptyTrashConfirmTitle",
      "emptyTrashConfirm",
      "emptyTrashSuccess",
      "emptyTrashSkipped",
      "emptyTrashEmpty",
      "emptyTrashFailed",
      "taskCount",
      "taskCount_plural",
    ]) {
      expect(getPath(zh, `sidebar.${key}`), `zh-CN sidebar.${key}`).toBeTypeOf("string");
      expect(getPath(en, `sidebar.${key}`), `en sidebar.${key}`).toBeTypeOf("string");
    }
  });

  it("defines realtime note deletion notices in both languages", () => {
    expect(getPath(zh, "noteList.noteMovedToTrash")).toBe("该笔记已被移入回收站");
    expect(getPath(en, "noteList.noteMovedToTrash")).toBe("This note was moved to Trash");
    expect(getPath(zh, "noteList.noteDeleted")).toBe("该笔记已被删除");
    expect(getPath(en, "noteList.noteDeleted")).toBe("This note was deleted");
  });
});
