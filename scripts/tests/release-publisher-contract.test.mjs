import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const {
  assertCompleteMacReleaseAssets,
  findMissingMacReleaseAssets,
  requiredMacReleaseAssets,
} = require("../lib/release-platform-assets.cjs");

const __filename = fileURLToPath(import.meta.url);
const rootDir = path.resolve(path.dirname(__filename), "../..");

async function readRepoFile(relativePath) {
  return readFile(path.join(rootDir, relativePath), "utf8");
}

test("tag 构建工作流不让 electron-builder 直接发布 GitHub Release", async () => {
  const workflow = await readRepoFile(".github/workflows/release.yml");
  assert.match(workflow, /node-version:\s*["']22["']/);
  assert.match(workflow, /permissions:\s*\n\s*contents:\s*read\s*\n\s*actions:\s*read/);
  // 不固定次数：每多一个构建目标（如 Lite 的 mac / linux）都会多一次调用，
  // 但每一次都必须显式关掉 electron-builder 的内置发布能力。
  const builderCommands = workflow
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.includes("electron-builder") && line.includes("--config"));
  assert.ok(builderCommands.length >= 5, `至少应有 5 条 electron-builder 构建命令，实际 ${builderCommands.length}`);
  for (const command of builderCommands) {
    assert.match(command, /--publish never/, `构建命令缺少 --publish never：${command}`);
  }
  assert.equal((workflow.match(/--publish never/g) || []).length, builderCommands.length);
  assert.doesNotMatch(workflow, /--publish always/);
  assert.doesNotMatch(workflow, /GH_TOKEN:/);
});

test("tag 构建工作流不再包含 SignPath 签名链路", async () => {
  const workflow = await readRepoFile(".github/workflows/release.yml");
  assert.doesNotMatch(workflow, /signpath\/github-action-submit-signing-request/);
  assert.doesNotMatch(workflow, /SIGNPATH_API_TOKEN/);
  assert.doesNotMatch(workflow, /baseforge-win-signed/);
  // Windows 未签名产物经本地校验后直接作为发布资产。
  assert.match(workflow, /name: baseforge-win$/m);
  assert.match(workflow, /verify-release-update-assets\.mjs local --dir windows-release/);
});

test("本地发布守卫在正式校验前汇总完整 CI macOS 产物", async () => {
  const releaseGuard = await readRepoFile("scripts/release.sh");
  assert.match(releaseGuard, /baseforge-mac/);
  assert.match(releaseGuard, /gh run download/);
  assert.match(releaseGuard, /gh release upload/);
  assert.match(releaseGuard, /--clobber/);
  assert.match(releaseGuard, /release_has_complete_mac_assets/);
  assert.match(releaseGuard, /latest-mac\.yml/);
  assert.match(releaseGuard, /failed to collect complete CI macOS assets; keeping \$\{TAG\} as draft/);
});

test("完整桌面 Release 会写明四个平台支持情况", async () => {
  const releaseGuard = await readRepoFile("scripts/release.sh");
  assert.match(releaseGuard, /ensure_desktop_platform_notes/);
  assert.match(releaseGuard, /### 桌面端支持/);
  assert.match(releaseGuard, /Windows x64/);
  assert.match(releaseGuard, /macOS Intel x64/);
  assert.match(releaseGuard, /macOS Apple Silicon arm64/);
  assert.match(releaseGuard, /Linux x64/);
});

test("完整桌面 Release 的远端校验会阻止 macOS 平台整体缺失", async () => {
  const verifier = await readRepoFile("scripts/verify-release-update-assets.mjs");
  assert.match(verifier, /assertCompleteMacReleaseAssets/);
  assert.match(verifier, /byName\.has\("latest\.yml"\) && byName\.has\("latest-linux\.yml"\)/);
  assert.match(verifier, /remote Release \$\{tag\} macOS assets/);
});

test("macOS 发版资产只含两架构 dmg 与更新元数据，无 zip", () => {
  const version = "1.4.16";
  const required = requiredMacReleaseAssets(version);
  assert.deepEqual(required, [
    "BaseForge-1.4.16-x64.dmg",
    "BaseForge-1.4.16-arm64.dmg",
    "latest-mac.yml",
  ]);
  assert.ok(required.every((name) => !name.endsWith(".zip")));
  assert.deepEqual(findMissingMacReleaseAssets(required, version), []);
  assert.doesNotThrow(() => assertCompleteMacReleaseAssets(required, version));
});

test("Windows Node ZIP 使用 PowerShell Expand-Archive 解压", async () => {
  const fetchNode = await readRepoFile("scripts/fetch-node.mjs");
  assert.match(fetchNode, /process\.platform === "win32"/);
  assert.match(fetchNode, /powershell\.exe/);
  assert.match(fetchNode, /Expand-Archive/);
});
