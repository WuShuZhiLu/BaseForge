#!/usr/bin/env node
/**
 * Release 资产跨仓同步：GitHub Release → Gitea / Gitee。
 *
 * 设计要点（与 docs/release-pipeline.md 一致）：
 *  - GitHub 是主仓与权威发布点：负责 Windows / macOS / iOS 构建（需要 Windows/macOS runner，
 *    Gitea act_runner 做不到），构建产物先发到 GitHub Release（draft，资产齐全后才转正式）；
 *  - 再由本脚本把已转正的 GitHub 资产搬到 Gitea（镜像仓）与 Gitee（镜像仓）：Gitea 默认也先建草稿，
 *    `--publish` 时先校验资产齐全，再把 Gitea Release 转正式；Gitee 没有草稿语义，
 *    所以放在 targets 里最后处理（`gitea,gitee`）；
 *  - 幂等：目标端 release 已存在则复用，资产按「文件名 + 大小」判定，已存在跳过；
 *  - 可重入：每次执行都是「补齐缺口」，失败后重跑即可，不需要重建；
 *  - Gitee 单附件上限 100MB，超限直接报错并列出文件（不静默截断）。
 *
 * 用法：
 *   node scripts/sync-release-assets.mjs --tag <TAG> --targets gitea,gitee --publish
 *   node scripts/sync-release-assets.mjs --targets gitea --dry-run     # tag 自动推断
 *
 * tag 解析顺序（不写死版本，发版不用改脚本）：
 *   --tag 参数 > 环境变量 RELEASE_TAG / GITHUB_REF_NAME（refs/tags/ 前缀自动剥离）
 *   > git describe --tags --abbrev=0 > 根 package.json 的 version
 *
 * 环境变量：
 *   GITHUB_TOKEN          读取 GitHub Release（私有仓库必需；公开仓可省略）
 *   GITHUB_REPO           owner/repo，默认从 package.json repository 推断
 *   GITEA_URL             Gitea 内网地址（如 http://gitea_latest:3000），避免走公网反代
 *   GITEA_UPLOAD_URL      可选，资产上传专用地址；默认与 GITEA_URL 相同
 *   GITEA_TOKEN           需要 repo 写权限
 *   GITEA_REPO            Gitea 镜像仓 owner/repo
 *   HTTPS_PROXY           可选，Gitea runner 访问 GitHub 的代理。设置后 GitHub API
 *                         与资产下载走 curl --proxy，因为 Node fetch 默认不读代理环境变量。
 *   GITEE_TOKEN           access_token
 *   GITEE_REPO            owner/repo
 */
import { execSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import os from "node:os";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { pathToFileURL } from "node:url";

const GITEE_MAX_ASSET_BYTES = 100 * 1024 * 1024;

function parseArgs(argv) {
  const args = { tag: "", targets: ["gitea"], dryRun: false, publish: false, assetDir: "" };
  for (let i = 0; i < argv.length; i += 1) {
    const item = argv[i];
    if (item === "--tag") args.tag = argv[++i] || "";
    else if (item === "--targets") args.targets = (argv[++i] || "").split(",").map((s) => s.trim()).filter(Boolean);
    else if (item === "--asset-dir") args.assetDir = argv[++i] || "";
    else if (item === "--dry-run") args.dryRun = true;
    else if (item === "--publish") args.publish = true;
    else if (item === "--help" || item === "-h") {
      console.log("用法: node scripts/sync-release-assets.mjs --tag <vX.Y.Z> [--targets gitea,gitee] [--publish] [--asset-dir <dir>] [--dry-run]");
      console.log("  --publish    资产上传并校验齐全后，把 Gitea Release 从 draft 转为正式");
      console.log("  --asset-dir  复用已下载的资产目录（分步执行 Gitea / Gitee 时避免重复下载）");
      process.exit(0);
    }
  }
  return args;
}

function requireEnv(name, { optional = false } = {}) {
  const value = process.env[name];
  if (!value && !optional) {
    console.error(`[sync] 缺少环境变量 ${name}`);
    process.exit(2);
  }
  return value || "";
}

function repoFromPackageJson() {
  try {
    const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
    const raw = typeof pkg.repository === "string" ? pkg.repository : pkg.repository?.url || "";
    const match = raw.match(/github\.com[/:]([^/]+)\/([^/.]+)/);
    if (match) return `${match[1]}/${match[2]}`;
  } catch {
    /* ignore */
  }
  return "";
}

/** 版本号不写死：tag 依次从参数/CI 环境/git/package.json 推断。 */
function resolveTag(explicit) {
  const strip = (value) => value.replace(/^refs\/tags\//, "").trim();
  if (explicit) return strip(explicit);
  const fromEnv = process.env.RELEASE_TAG || process.env.GITHUB_REF_NAME;
  if (fromEnv) return strip(fromEnv);
  try {
    const described = execSync("git describe --tags --abbrev=0", { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    if (described) return strip(described);
  } catch {
    /* 没有 tag 时回退到 package.json */
  }
  try {
    const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
    if (pkg.version) return `v${pkg.version}`;
  } catch {
    /* ignore */
  }
  return "";
}

function humanSize(bytes) {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

const GH_FETCH_ATTEMPTS = 4;

function errorCode(error) {
  let current = error;
  while (current && typeof current === "object") {
    if (typeof current.code === "string") return current.code;
    current = current.cause;
  }
  return "";
}

/** 代理地址：优先 HTTPS_PROXY，兼容大小写与 ALL_PROXY。 */
export function proxyUrl() {
  return (
    process.env.HTTPS_PROXY ||
    process.env.https_proxy ||
    process.env.HTTP_PROXY ||
    process.env.http_proxy ||
    process.env.ALL_PROXY ||
    process.env.all_proxy ||
    ""
  );
}

function isRetryableNetworkError(error) {
  const code = errorCode(error);
  if (["EAI_AGAIN", "ENOTFOUND", "ECONNRESET", "ETIMEDOUT", "ECONNREFUSED", "EPIPE"].includes(code)) return true;
  return /fetch failed|network|socket hang up/i.test(String(error?.message || error));
}

async function ghFetch(url, token, init = {}) {
  let lastError;
  for (let attempt = 1; attempt <= GH_FETCH_ATTEMPTS; attempt += 1) {
    try {
      const headers = {
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        ...(init.headers || {}),
      };
      // 公开仓可以不带 token；私有仓才需要 Authorization。
      if (token) headers.Authorization = `Bearer ${token}`;
      const response = await fetch(url, { ...init, headers });
      if (response.ok) return response;

      const detail = await response.text().catch(() => "");
      const retryable = response.status === 429 || response.status >= 500;
      if (retryable && attempt < GH_FETCH_ATTEMPTS) {
        console.warn(`[sync] GitHub ${response.status}，第 ${attempt}/${GH_FETCH_ATTEMPTS} 次失败，准备重试`);
        await new Promise((resolve) => setTimeout(resolve, attempt * 2000));
        continue;
      }
      throw new Error(`GitHub ${init.method || "GET"} ${url} -> ${response.status} ${detail}`);
    } catch (error) {
      lastError = error;
      if (attempt === GH_FETCH_ATTEMPTS || !isRetryableNetworkError(error)) throw error;
      console.warn(`[sync] GitHub 网络错误（${errorCode(error) || error?.message || error}），第 ${attempt}/${GH_FETCH_ATTEMPTS} 次失败，准备重试`);
      await new Promise((resolve) => setTimeout(resolve, attempt * 2000));
    }
  }
  throw lastError;
}

function curlError(result, action, url) {
  let detail = String(result.stderr || "").trim();
  const proxy = proxyUrl();
  if (proxy) detail = detail.split(proxy).join("[proxy]");
  if (detail.length > 500) detail = detail.slice(0, 500);
  return new Error(`${action}失败（curl exit ${result.status}）${detail ? `：${detail}` : ""}${url ? ` ${url}` : ""}`);
}

/** 走 curl + HTTP(S) 代理取 JSON；用于 Gitea runner 的 GitHub API 请求。 */
export function curlJson(url, token) {
  const proxy = proxyUrl();
  const args = [
    "-fsSL",
    "--retry", "3",
    "--retry-delay", "2",
    "--connect-timeout", "15",
    "--max-time", "120",
  ];
  if (proxy) args.push("--proxy", proxy);
  if (token) args.push("-H", `Authorization: Bearer ${token}`);
  args.push("-H", "Accept: application/vnd.github+json", "-H", "X-GitHub-Api-Version: 2022-11-28", url);
  const result = spawnSync("curl", args, { encoding: "utf8", maxBuffer: 20 * 1024 * 1024 });
  if (result.error) throw result.error;
  if (result.status !== 0) throw curlError(result, "GitHub API 请求", url);
  try {
    return JSON.parse(result.stdout);
  } catch (error) {
    throw new Error(`GitHub API 返回不是合法 JSON：${error.message}`);
  }
}

/** 走 curl + HTTP(S) 代理下载资产；curl 会在跨域重定向时自动去掉 Authorization。 */
export function curlDownload(url, token, target) {
  const proxy = proxyUrl();
  const args = [
    "-fsSL",
    "--retry", "3",
    "--retry-delay", "2",
    "--connect-timeout", "15",
    "--speed-limit", "1024",
    "--speed-time", "120",
    "--output", target,
  ];
  if (proxy) args.push("--proxy", proxy);
  if (token) args.push("-H", `Authorization: Bearer ${token}`);
  args.push("-H", "Accept: application/octet-stream", "-H", "User-Agent: baseforge-release-sync", url);
  const result = spawnSync("curl", args, { encoding: "utf8" });
  if (result.error) throw result.error;
  if (result.status !== 0) throw curlError(result, "下载", url);
}

/** 取 GitHub Release + 资产列表；资产下载走 API（私有仓库不能用浏览器直链）。 */
async function fetchGithubRelease(repo, tag, token) {
  const url = `https://api.github.com/repos/${repo}/releases/tags/${tag}`;
  let release;
  if (proxyUrl()) {
    release = curlJson(url, token);
  } else {
    const res = await ghFetch(url, token);
    release = await res.json();
  }
  return {
    tag,
    name: release.name || tag,
    body: release.body || "",
    assets: (release.assets || []).map((asset) => ({
      name: asset.name,
      size: asset.size,
      url: asset.url,
      contentType: asset.content_type || "application/octet-stream",
    })),
  };
}

const DOWNLOAD_ATTEMPTS = 3;
const DOWNLOAD_STALL_TIMEOUT_MS = 120_000;
const DOWNLOAD_MAX_REDIRECTS = 5;

/**
 * 打开 GitHub asset 下载流。
 *
 * 不用全局 fetch：undici 默认 bodyTimeout=300s，100MB+ 资产在网络抖动时
 * 会直接 BodyTimeoutError。这里用 https 流，只在「120s 没收到任何数据」时
 * 主动断开，交给上层重试；有数据就继续，不限制总时长。
 */
function openDownloadStream(url, headers, redirects = 0) {
  return new Promise((resolve, reject) => {
    if (redirects > DOWNLOAD_MAX_REDIRECTS) {
      reject(new Error(`下载重定向过多: ${url}`));
      return;
    }
    const parsed = new URL(url);
    const mod = parsed.protocol === "http:" ? http : https;
    const req = mod.get(parsed, { headers }, (res) => {
      const status = res.statusCode || 0;
      if (status >= 300 && status < 400 && res.headers.location) {
        res.resume();
        const nextUrl = new URL(res.headers.location, parsed).toString();
        const nextHeaders = { ...headers };
        // GitHub 的 asset API 会 302 到带签名的对象存储，不要把 token 带过去。
        if (new URL(nextUrl).host !== parsed.host) delete nextHeaders.Authorization;
        resolve(openDownloadStream(nextUrl, nextHeaders, redirects + 1));
        return;
      }
      if (status !== 200) {
        res.resume();
        reject(new Error(`下载失败 HTTP ${status}: ${url}`));
        return;
      }
      resolve(res);
    });
    req.setTimeout(DOWNLOAD_STALL_TIMEOUT_MS, () => {
      req.destroy(new Error(`下载超时（${DOWNLOAD_STALL_TIMEOUT_MS / 1000}s 无数据）: ${url}`));
    });
    req.on("error", reject);
  });
}

async function downloadAsset(asset, token, dir) {
  const target = path.join(dir, asset.name);
  let lastError;
  for (let attempt = 1; attempt <= DOWNLOAD_ATTEMPTS; attempt += 1) {
    try {
      await fs.promises.rm(target, { force: true });
      if (proxyUrl()) {
        curlDownload(asset.url, token, target);
      } else {
        const headers = {
          Accept: "application/octet-stream",
          "X-GitHub-Api-Version": "2022-11-28",
          "User-Agent": "baseforge-release-sync",
        };
        if (token) headers.Authorization = `Bearer ${token}`;
        const res = await openDownloadStream(asset.url, headers);
        await pipeline(res, fs.createWriteStream(target));
      }
      const stat = fs.statSync(target);
      if (stat.size !== asset.size) {
        throw new Error(`下载不完整: ${asset.name} (${stat.size}/${asset.size})`);
      }
      if (attempt > 1) console.log(`[sync] ${asset.name} 第 ${attempt} 次下载成功`);
      return target;
    } catch (error) {
      lastError = error;
      await fs.promises.rm(target, { force: true });
      console.warn(`[sync] 下载 ${asset.name} 失败（${attempt}/${DOWNLOAD_ATTEMPTS}）：${error instanceof Error ? error.message : error}`);
      if (attempt < DOWNLOAD_ATTEMPTS) {
        await new Promise((resolve) => setTimeout(resolve, attempt * 2000));
      }
    }
  }
  throw lastError;
}

async function fetchGiteaRelease({ baseUrl, token, repo, tag }) {
  const headers = { Authorization: `token ${token}` };
  const res = await fetch(`${baseUrl}/api/v1/repos/${repo}/releases/tags/${encodeURIComponent(tag)}`, { headers });
  if (res.ok) return res.json();
  // 草稿状态的 Release 不一定能从 tags 端点取到；回退到列表里按 tag 匹配。
  const listRes = await fetch(`${baseUrl}/api/v1/repos/${repo}/releases?limit=100`, { headers });
  if (!listRes.ok) return null;
  const list = await listRes.json();
  return Array.isArray(list) ? list.find((item) => item.tag_name === tag) || null : null;
}

async function createGiteaRelease({ baseUrl, token, repo, tag, name, body, dryRun }) {
  const headers = { Authorization: `token ${token}`, "Content-Type": "application/json" };
  const existing = await fetchGiteaRelease({ baseUrl, token, repo, tag });
  if (existing) {
    console.log(`[gitea] release 已存在 #${existing.id}（draft=${existing.draft === true}），复用`);
    return {
      id: existing.id,
      draft: existing.draft === true,
      assets: (existing.assets || []).map((a) => ({ name: a.name, size: a.size })),
    };
  }
  if (dryRun) {
    console.log(`[gitea] (dry-run) 将创建 draft release ${tag}`);
    return { id: 0, draft: true, assets: [] };
  }
  // 先建草稿：等所有资产上传并校验齐全后，再由 --publish 转正式。
  const res = await fetch(`${baseUrl}/api/v1/repos/${repo}/releases`, {
    method: "POST",
    headers,
    body: JSON.stringify({ tag_name: tag, name, body, draft: true, prerelease: tag.includes("-") }),
  });
  if (!res.ok) throw new Error(`[gitea] 创建 release 失败: ${res.status} ${await res.text()}`);
  const release = await res.json();
  console.log(`[gitea] draft release 创建成功 #${release.id}`);
  return { id: release.id, draft: true, assets: [] };
}

/** 上传完成后核对：GitHub 侧每个资产都必须在 Gitea Release 里存在且大小一致。 */
async function verifyGiteaAssets({ baseUrl, token, repo, tag, expected, dryRun }) {
  if (dryRun) {
    console.log(`[gitea] (dry-run) 将校验 ${expected.length} 个资产齐全`);
    return;
  }
  const release = await fetchGiteaRelease({ baseUrl, token, repo, tag });
  if (!release) throw new Error(`[gitea] 校验失败：release ${tag} 不存在`);
  const assets = (release.assets || []).map((a) => ({ name: a.name, size: a.size }));
  const missing = expected.filter((item) => !assets.some((asset) => asset.name === item.name && asset.size === item.size));
  if (missing.length > 0) {
    throw new Error(`[gitea] 资产不齐全：${missing.map((item) => item.name).join(", ")}`);
  }
  console.log(`[gitea] 资产校验通过（${expected.length} 个）`);
}

/** 门禁通过后把 Gitea Release 从草稿转为正式。 */
async function publishGiteaRelease({ baseUrl, token, repo, tag, dryRun }) {
  if (dryRun) {
    console.log(`[gitea] (dry-run) 将把 ${tag} 转为正式 Release`);
    return;
  }
  const release = await fetchGiteaRelease({ baseUrl, token, repo, tag });
  if (!release) throw new Error(`[gitea] 发布失败：release ${tag} 不存在`);
  if (release.draft !== true) {
    console.log(`[gitea] release ${tag} 已是正式状态，无需重复发布`);
    return;
  }
  const res = await fetch(`${baseUrl}/api/v1/repos/${repo}/releases/${release.id}`, {
    method: "PATCH",
    headers: { Authorization: `token ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ draft: false }),
  });
  if (!res.ok) throw new Error(`[gitea] 转正式失败: ${res.status} ${await res.text()}`);
  console.log(`[gitea] release ${tag} 已转为正式`);
}

/**
 * 流式 multipart 上传：不把整个资产读进内存，也不受 fetch/undici 默认
 * body/header 超时限制。大资产（100MB+）走 SSH 隧道时尤其需要。
 */
export function uploadMultipart({ url, headers, file, field, filename }) {
  return new Promise((resolve, reject) => {
    let stat;
    try {
      stat = fs.statSync(file);
    } catch (error) {
      reject(error);
      return;
    }

    const parsed = new URL(url);
    const mod = parsed.protocol === "http:" ? http : https;
    const boundary = `----BaseForge${Date.now().toString(16)}${Math.random().toString(16).slice(2)}`;
    const safeName = String(filename).replace(/[\r\n"]/g, "_");
    const head = Buffer.from(
      `--${boundary}\r\n` +
        `Content-Disposition: form-data; name="${field}"; filename="${safeName}"\r\n` +
        "Content-Type: application/octet-stream\r\n\r\n",
    );
    const tail = Buffer.from(`\r\n--${boundary}--\r\n`);

    let settled = false;
    let stream = null;
    const req = mod.request(parsed, {
      method: "POST",
      headers: {
        ...headers,
        "Content-Type": `multipart/form-data; boundary=${boundary}`,
        "Content-Length": head.length + stat.size + tail.length,
      },
    });

    const fail = (error) => {
      if (settled) return;
      settled = true;
      if (stream) stream.destroy();
      req.destroy();
      reject(error);
    };

    req.setTimeout(30 * 60 * 1000, () => fail(new Error("上传超时（30 分钟无响应）")));
    req.on("error", fail);
    req.on("response", (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("error", fail);
      res.on("end", () => {
        if (settled) return;
        settled = true;
        if (stream) stream.destroy();
        req.destroy();
        resolve({
          status: res.statusCode || 0,
          body: Buffer.concat(chunks).toString("utf8"),
        });
      });
    });

    req.write(head);
    stream = fs.createReadStream(file);
    stream.on("error", fail);
    stream.on("end", () => {
      if (settled) return;
      req.end(tail);
    });
    stream.pipe(req, { end: false });
  });
}

async function uploadGiteaAsset({ uploadBaseUrl, token, repo, releaseId, file, existing, dryRun }) {
  const name = path.basename(file);
  const size = fs.statSync(file).size;
  if (existing.some((a) => a.name === name && a.size === size)) {
    console.log(`[gitea] 跳过已存在资产 ${name}`);
    return;
  }
  if (dryRun) {
    console.log(`[gitea] (dry-run) 将上传 ${name} (${humanSize(size)})`);
    return;
  }

  const url = `${uploadBaseUrl}/api/v1/repos/${repo}/releases/${releaseId}/assets?name=${encodeURIComponent(name)}`;
  let lastError;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const result = await uploadMultipart({
        url,
        headers: {
          Authorization: `token ${token}`,
          "User-Agent": "baseforge-release-sync",
        },
        file,
        field: "attachment",
        filename: name,
      });
      if (result.status < 200 || result.status >= 300) {
        let message = `[gitea] 上传 ${name} 失败: ${result.status} ${result.body.slice(0, 500)}`;
        if (result.status === 413) {
          message += "（请求体超过反向代理上限；请把 GITEA_URL / GITEA_UPLOAD_URL 指向 Gitea 内网地址，如 http://gitea_latest:3000）";
        }
        const error = new Error(message);
        if (result.status >= 400 && result.status < 500) error.nonRetryable = true;
        throw error;
      }
      console.log(`[gitea] 已上传 ${name} (${humanSize(size)})`);
      return;
    } catch (error) {
      lastError = error;
      if (error?.nonRetryable || attempt === 3) throw error;
      console.warn(`[gitea] 上传 ${name} 失败（${attempt}/3），重试...`);
      await new Promise((resolve) => setTimeout(resolve, attempt * 2000));
    }
  }
  throw lastError;
}

async function createGiteeRelease({ baseUrl, token, repo, tag, name, body, dryRun }) {
  const qs = `access_token=${encodeURIComponent(token)}`;
  const headers = { "Content-Type": "application/json;charset=UTF-8" };
  const existing = await fetch(`${baseUrl}/api/v5/repos/${repo}/releases/tags/${encodeURIComponent(tag)}?${qs}`);
  if (existing.ok) {
    const release = await existing.json();
    console.log(`[gitee] release 已存在 #${release.id}，复用`);
    return { id: release.id, assets: (release.assets || []).map((a) => ({ name: a.name, size: a.size })) };
  }
  if (dryRun) {
    console.log(`[gitee] (dry-run) 将创建 release ${tag}`);
    return { id: 0, assets: [] };
  }
  const res = await fetch(`${baseUrl}/api/v5/repos/${repo}/releases?${qs}`, {
    method: "POST",
    headers,
    body: JSON.stringify({ tag_name: tag, name, body, prerelease: tag.includes("-"), target_commitish: "main" }),
  });
  if (!res.ok) throw new Error(`[gitee] 创建 release 失败: ${res.status} ${await res.text()}`);
  const release = await res.json();
  console.log(`[gitee] release 创建成功 #${release.id}`);
  return { id: release.id, assets: [] };
}

async function uploadGiteeAsset({ baseUrl, token, repo, releaseId, file, existing, dryRun }) {
  const name = path.basename(file);
  const size = fs.statSync(file).size;
  if (size > GITEE_MAX_ASSET_BYTES) {
    throw new Error(`[gitee] ${name} 大小 ${humanSize(size)} 超过 Gitee 单附件 100MB 限制，需要分卷或改用外链`);
  }
  if (existing.some((a) => a.name === name && a.size === size)) {
    console.log(`[gitee] 跳过已存在资产 ${name}`);
    return;
  }
  if (dryRun) {
    console.log(`[gitee] (dry-run) 将上传 ${name} (${humanSize(size)})`);
    return;
  }
  const form = new FormData();
  form.append("file", new Blob([fs.readFileSync(file)]), name);
  const res = await fetch(`${baseUrl}/api/v5/repos/${repo}/releases/${releaseId}/attach_files?access_token=${encodeURIComponent(token)}`, {
    method: "POST",
    body: form,
  });
  if (!res.ok) throw new Error(`[gitee] 上传 ${name} 失败: ${res.status} ${await res.text()}`);
  console.log(`[gitee] 已上传 ${name} (${humanSize(size)})`);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const tag = resolveTag(args.tag);
  if (!tag) {
    console.error("[sync] 无法确定 tag：请传 --tag，或设置 RELEASE_TAG，或先打 git tag");
    process.exit(2);
  }
  args.tag = tag;
  // 公开仓的 Release 可匿名读取；私有仓仍需 GITHUB_TOKEN。
  const githubToken = requireEnv("GITHUB_TOKEN", { optional: true });
  const githubRepo = process.env.GITHUB_REPO || repoFromPackageJson();
  if (!githubRepo) {
    console.error("[sync] 无法推断 GITHUB_REPO，请显式设置环境变量");
    process.exit(2);
  }

  console.log(`[sync] 源 GitHub ${githubRepo} tag=${args.tag} → 目标 ${args.targets.join(",")}`);
  const release = await fetchGithubRelease(githubRepo, args.tag, githubToken);
  if (!release.assets.length) {
    console.error("[sync] GitHub Release 没有任何资产，终止");
    process.exit(1);
  }
  console.log(`[sync] 资产 ${release.assets.length} 个：${release.assets.map((a) => `${a.name}(${humanSize(a.size)})`).join(", ")}`);

  const reuseDir = args.assetDir ? path.resolve(args.assetDir) : "";
  const tmpDir = reuseDir || fs.mkdtempSync(path.join(os.tmpdir(), "baseforge-release-"));
  fs.mkdirSync(tmpDir, { recursive: true });

  // Gitea 先建/复用草稿 release，后面每下载完一个资产就立刻上传：
  // 这样失败重跑时已上传的资产会被跳过，不会每次从头下载全部 26 个。
  let giteaState = null;
  let giteaCreds = null;
  if (args.targets.includes("gitea")) {
    const baseUrl = requireEnv("GITEA_URL").replace(/\/+$/, "");
    const uploadBaseUrl = (process.env.GITEA_UPLOAD_URL || baseUrl).replace(/\/+$/, "");
    const token = requireEnv("GITEA_TOKEN");
    const repo = requireEnv("GITEA_REPO");
    // API 元数据走 GITEA_URL；资产上传可单独走 GITEA_UPLOAD_URL（SSH 隧道 / 内网）。
    giteaCreds = { baseUrl, uploadBaseUrl, token, repo };
    giteaState = await createGiteaRelease({ baseUrl, token, repo, tag: release.tag, name: release.name, body: release.body, dryRun: args.dryRun });
  }

  const giteaOnly = args.targets.length === 1 && args.targets[0] === "gitea";
  const files = [];
  for (const asset of release.assets) {
    if (giteaOnly && giteaState?.assets.some((a) => a.name === asset.name && a.size === asset.size)) {
      console.log(`[sync] Gitea 已有资产，跳过下载 ${asset.name}`);
      continue;
    }
    const cached = path.join(tmpDir, asset.name);
    let file;
    if (fs.existsSync(cached) && fs.statSync(cached).size === asset.size) {
      console.log(`[sync] 复用已下载资产 ${asset.name}`);
      file = cached;
    } else {
      console.log(`[sync] 下载 ${asset.name} (${humanSize(asset.size)})`);
      file = await downloadAsset(asset, githubToken, tmpDir);
      console.log(`[sync] 已下载 ${asset.name}`);
    }
    files.push(file);

    if (giteaState && giteaCreds) {
      await uploadGiteaAsset({
        ...giteaCreds,
        releaseId: giteaState.id,
        file,
        existing: giteaState.assets,
        dryRun: args.dryRun,
      });
      giteaState.assets.push({ name: asset.name, size: asset.size });
    }
  }
  console.log(`[sync] 资产目录 ${tmpDir}`);

  let failed = false;
  for (const target of args.targets) {
    try {
      if (target === "gitea") {
        if (!giteaCreds) throw new Error("[gitea] 缺少同步凭据");
        if (args.publish) {
          await verifyGiteaAssets({ baseUrl: giteaCreds.baseUrl, token: giteaCreds.token, repo: giteaCreds.repo, tag: release.tag, expected: release.assets, dryRun: args.dryRun });
          await publishGiteaRelease({ baseUrl: giteaCreds.baseUrl, token: giteaCreds.token, repo: giteaCreds.repo, tag: release.tag, dryRun: args.dryRun });
        } else {
          console.log("[gitea] 未指定 --publish，Release 保持草稿（资产可重跑补齐）");
        }
      } else if (target === "gitee") {
        const baseUrl = (process.env.GITEE_URL || "https://gitee.com").replace(/\/+$/, "");
        const token = requireEnv("GITEE_TOKEN");
        const repo = requireEnv("GITEE_REPO");
        const state = await createGiteeRelease({ baseUrl, token, repo, tag: release.tag, name: release.name, body: release.body, dryRun: args.dryRun });
        for (const file of files) await uploadGiteeAsset({ baseUrl, token, repo, releaseId: state.id, file, existing: state.assets, dryRun: args.dryRun });
      } else {
        console.warn(`[sync] 未知目标 ${target}，跳过`);
      }
      console.log(`[sync] ${target} 完成`);
    } catch (error) {
      failed = true;
      console.error(`[sync] ${target} 失败：${error instanceof Error ? error.message : error}`);
    }
  }

  if (!reuseDir) fs.rmSync(tmpDir, { recursive: true, force: true });
  if (failed) process.exit(1);
  console.log("[sync] 全部目标同步完成");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error("[sync] 未捕获错误：", error);
    process.exit(1);
  });
}
