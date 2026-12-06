import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

async function readRepoFile(relativePath) {
  return readFile(path.join(rootDir, relativePath), "utf8");
}

test("GitHub Release 先建 draft、校验资产后才转正", async () => {
  const workflow = await readRepoFile(".github/workflows/release.yml");
  assert.match(workflow, /prepare-release:/);
  assert.match(workflow, /gh release create "\$TAG" "\$\{ARGS\[@\]\}"/);
  assert.match(workflow, /--draft --notes-file \/tmp\/release-notes\.md/);
  assert.match(workflow, /draft:\s*false/);
  // publish 必须等全部构建产物就绪（含 MCP 单文件），所以只校验依赖里包含这几项。
  const publishNeeds = workflow.match(/publish:[\s\S]*?needs:\s*\[([^\]]+)\]/)?.[1] || "";
  for (const dep of ["version-guard", "prepare-release", "build", "build-mcp"]) {
    assert.ok(publishNeeds.includes(dep), `publish 缺少依赖 ${dep}（当前：${publishNeeds}）`);
  }
  assert.match(workflow, /verify-release-update-assets\.mjs local/);
  assert.match(workflow, /assert-release-matrix\.mjs/);
});

test("GitHub Release 只汇总明确的三个平台 artifact，不用通配符", async () => {
  const workflow = await readRepoFile(".github/workflows/release.yml");
  assert.match(workflow, /name:\s*baseforge-win$/m);
  assert.match(workflow, /name:\s*baseforge-mac$/m);
  assert.match(workflow, /name:\s*baseforge-linux$/m);
  assert.doesNotMatch(workflow, /pattern:\s*baseforge-\*/);
});

test("GitHub 发布后 dispatch Gitea 同步并开启 publish", async () => {
  const workflow = await readRepoFile(".github/workflows/release.yml");
  assert.match(workflow, /dispatch-gitea:/);
  assert.match(workflow, /dispatch-gitea-workflow\.mjs/);
  assert.match(workflow, /--workflow sync-release\.yml/);
  assert.match(workflow, /--input "publish=true"/);
});

test("Gitea 同步在私有 runner 上拉 GitHub，并用内网地址上传", async () => {
  const workflow = await readRepoFile(".gitea/workflows/sync-release.yml");
  assert.match(workflow, /publish:/);
  assert.match(workflow, /ARGS\+=\(--publish\)/);
  // 必须上传到 Gitea 内网地址，不能走公网 Cloudflare/FRP，否则大资产 413。
  assert.match(workflow, /GITEA_URL:\s*\$\{\{\s*vars\.GITEA_INTERNAL_URL\s*\}\}/);
  assert.doesNotMatch(workflow, /GITEA_URL:\s*\$\{\{\s*github\.server_url\s*\}\}/);
  // Gitea runner 在私有机器上，通过本地代理访问 GitHub。
  assert.match(workflow, /HTTPS_PROXY:\s*\$\{\{\s*secrets\.SYNC_HTTPS_PROXY\s*\}\}/);
  assert.match(workflow, /container:\s*node:22-bookworm/);
  // 不要再覆盖容器 DNS：代理负责 GitHub，Docker DNS 负责内网 Gitea 容器名。
  assert.doesNotMatch(workflow, /--dns\s+223\.5\.5\.5/);
  assert.doesNotMatch(workflow, /--targets gitee/);
});

test("同步脚本创建草稿、校验齐全后才转正，并支持代理下载", async () => {
  const script = await readRepoFile("scripts/sync-release-assets.mjs");
  assert.match(script, /draft:\s*true/);
  assert.match(script, /async function verifyGiteaAssets/);
  assert.match(script, /async function publishGiteaRelease/);
  assert.match(script, /body:\s*JSON\.stringify\(\{\s*draft:\s*false\s*\}\)/);
  assert.match(script, /args\.publish/);
  // Node fetch 不读代理环境变量；脚本检测到 HTTPS_PROXY 后改用 curl。
  assert.match(script, /function proxyUrl/);
  assert.match(script, /function curlJson/);
  assert.match(script, /function curlDownload/);
  assert.match(script, /HTTPS_PROXY/);
  // 大资产流式上传，避免整文件读入内存。
  assert.match(script, /export function uploadMultipart/);
  assert.match(script, /fs\.createReadStream\(file\)/);
  assert.match(script, /GITEA_UPLOAD_URL/);
});

test("Release 正文只有单一来源（CHANGELOG），Gitea 不再单独维护", async () => {
  await assert.rejects(
    readRepoFile(".gitea/workflows/release.yml"),
    /ENOENT/,
    "Gitea 侧不应再有独立的 Release 正文 workflow，否则两端正文取决于谁先建 Release",
  );
  const workflow = await readRepoFile(".github/workflows/release.yml");
  assert.match(workflow, /build-release-notes\.mjs/);
  assert.match(workflow, /--notes-file \/tmp\/release-notes\.md/);
  assert.doesNotMatch(workflow, /--generate-notes/);
  // 正文由 publish 阶段生成后随 Release 发布；产物交给 Release 页面的 Assets 列表
  assert.match(workflow, /body_path:\s*release-notes\.md/);
  assert.doesNotMatch(workflow, /--assets/);
});

test("Gitea 侧不再运行 Docker 构建", async () => {
  await assert.rejects(readRepoFile(".gitea/workflows/docker-image.yml"), /ENOENT/);
});

test("Docker 镜像在 GitHub 上原生双架构构建并合并 manifest", async () => {
  const workflow = await readRepoFile(".github/workflows/docker.yml");
  assert.match(workflow, /ubuntu-24\.04-arm/);
  assert.match(workflow, /ubuntu-24\.04/);
  assert.match(workflow, /docker\/build-push-action@v6/);
  assert.match(workflow, /push-by-digest=true/);
  assert.match(workflow, /docker buildx imagetools create/);
  // 默认 Docker Hub 基础镜像；mirror 仅作为可选变量，不写死飞牛
  assert.match(workflow, /node:22-alpine/);
  assert.match(workflow, /DOCKER_BASE_IMAGE/);
  assert.doesNotMatch(workflow, /docker\.fnnas\.com/);
  assert.doesNotMatch(workflow, /DOCKER_MIRROR_PASSWORD/);
});

test("publish 阶段生成 SHA256SUMS 并随 Release 发布", async () => {
  const workflow = await readRepoFile(".github/workflows/release.yml");
  assert.match(workflow, /sha256sum > SHA256SUMS\.txt/);
  // 校验和必须在发布步骤之前生成，否则不会进入 release-assets/*
  const checksumAt = workflow.indexOf("Generate SHA256SUMS");
  const publishAt = workflow.indexOf("Publish GitHub Release");
  assert.ok(checksumAt > 0 && publishAt > checksumAt, "SHA256SUMS 必须在上传 Release 之前生成");
});

test("资产矩阵断言与 electron-builder 的 Lite 命名保持一致", async () => {
  const script = await readRepoFile("scripts/assert-release-matrix.mjs");
  // Lite 产物统一为 BaseForge-<version>-lite-*，与 full 的版本在前规则一致
  assert.doesNotMatch(script, /BaseForge-Lite-\$\{version\}/);
  assert.match(script, /`BaseForge-\$\{version\}-lite-setup\.exe`/);
  assert.match(script, /`BaseForge-\$\{version\}-lite-portable\.exe`/);
  // macOS 只发 dmg（无 zip 压缩包）
  assert.match(script, /`BaseForge-\$\{version\}-lite-\$\{arch\}\.dmg`/);
  assert.doesNotMatch(script, /\["dmg",\s*"zip"\]/);
});

test("Gitea dispatch 脚本只接受 workflow_dispatch 输入且不打印 token", async () => {
  const script = await readRepoFile("scripts/dispatch-gitea-workflow.mjs");
  assert.match(script, /actions\/workflows\/\$\{encodeURIComponent\(workflow\)\}\/dispatches/);
  assert.match(script, /JSON\.stringify\(\{\s*ref,\s*inputs\s*\}\)/);
  assert.doesNotMatch(script, /console\.log\(.*token/i);
});
