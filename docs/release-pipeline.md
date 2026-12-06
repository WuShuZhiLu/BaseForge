# 发布链路设计（BaseForge）

> 目标：一次打 tag，桌面端与 Docker 产物都在 **GitHub Actions** 上构建；
> GitHub 是唯一权威发布点。Gitea 在私有机器上，通过 **阿里云 FRP** 暴露，
> 由 Gitea runner 用本地代理从 GitHub 拉取 Release 资产，再写入 Gitea 内网地址。
>
> ⛔ **方向铁律：GitHub 是唯一主仓**，Gitea / Gitee 只做镜像与分发。
> Gitea 的 push mirror 是单向强制覆盖；若以 Gitea 为主仓，GitHub 侧只是被覆盖的镜像，
> 外部在 GitHub 提的 issue / PR 就会失去可工作的分支基础。协作、打 tag、发布一律以 GitHub 为准。

## 1. 平台与职责

| 产物 | 在哪里构建 | 说明 |
|---|---|---|
| Windows 安装包（未签名） | GitHub `windows-latest` | Full + Lite |
| macOS 安装包 | GitHub `macos-latest` | Full + Lite，x64 / arm64 |
| Linux AppImage / deb | GitHub `ubuntu-latest` | Full + Lite |
| Docker 多架构镜像 | GitHub `ubuntu-24.04` + `ubuntu-24.04-arm` | 原生 amd64 / arm64，不用 QEMU；推 GHCR |
| Release 资产同步 | Gitea runner（私有机器） | 通过本地代理拉 GitHub，写入 Gitea 内网地址 |

- **GitHub 不需要任何代理**：它自己下载自己的 Release、自己拉 Docker Hub、自己推 GHCR。
- **Gitea 不需要被 GitHub 直连**：Gitea 在私有机器上，GitHub 只发一个很小的
  `workflow_dispatch` 请求（经 FRP/Cloudflare，请求体只有几百字节）。
- **Gitea runner 需要代理访问 GitHub**：容器设置 `HTTPS_PROXY`，脚本用 `curl --proxy`
  下载 GitHub API / 资产；Node `fetch` 默认不读代理环境变量，所以不能只设环境变量。
- **上传必须走 Gitea 内网地址**：`GITEA_INTERNAL_URL`（如 `http://gitea_latest:3000`），
  不经过 Cloudflare / FRP，因此没有 100MB 请求体限制。
- Docker 基础镜像默认 `node:22-alpine`（Docker Hub）。需要私有 mirror 时通过
  `vars.DOCKER_BASE_IMAGE` 覆盖；认证是可选项，不写死任何厂商 mirror。

> Gitea 侧请把 `[actions] WORKFLOW_DIRS` 收窄为 `.gitea/workflows`，
> 避免它去执行 `.github/workflows/` 里的 GitHub 专用 workflow（Windows / macOS
> runner 不存在，会永久等待）。

## 2. 代码与 tag 流向

```
开发者 push / tag
      │
      ▼
GitHub（主仓，唯一真相；issue / PR / review 都在这里）
      │  仓库镜像（托管平台侧配置，不在本仓库 workflow 内）
      ├──────────────► Gitea（私有机器，FRP 暴露；代码 / tag / Release 资产）
      └──────────────► Gitee（镜像仓：只做代码与 Release 分发，可选）
```

- 方向只有 **GitHub → Gitea / Gitee**，任何反向合并都不存在；
- **tag 只往 GitHub 推**。本地 `origin` 指向 GitHub，`gitea` 指向 Gitea；
  不要为了图省事把 tag 推到 `gitea`，否则 Gitea 的 push mirror 可能反向覆盖 GitHub；
- Gitea 侧不再运行 Docker 构建；Docker 由 GitHub 的 `docker.yml` 完成；
- Gitea 侧只保留 `sync-release.yml`，负责把 GitHub Release 资产镜像到 Gitea。

## 3. Workflow 一览

| 平台 | workflow | 触发 | 产出 |
|---|---|---|---|
| GitHub | `release.yml` | tag `v*.*.*` / 手动 | 建 draft GitHub Release → 构建 win/mac/linux + MCP → 校验 → 生成 `SHA256SUMS.txt` → GitHub 转正式 → dispatch Gitea 同步 |
| GitHub | `docker.yml` | tag `v*.*.*` / 手动 | 原生 amd64 + arm64 构建 → 合并 manifest → 推 GHCR `vX.Y.Z` / `latest`；可选额外 registry |
| GitHub | `ci-gate.yml` | PR、`develop` push、手动 | backend/frontend 类型检查 + 全量测试 + 发布脚本契约测试 |
| GitHub | `republish-release.yml` | 手动 | 复用一次构建的 artifacts 重新发布，然后 dispatch Gitea 同步 |
| Gitea | `sync-release.yml` | GitHub dispatch / 手动 | 代理拉 GitHub 资产 → 内网上传 Gitea（draft）→ 校验齐全 → Gitea 转正式 |

### 3.1 产物矩阵

一次 tag 产出下列资产，全部落在同一个 GitHub Release 下：

| 平台 | Full（含本地后端/数据库） | Lite（只连远程，无本地库） |
|---|---|---|
| Windows | `BaseForge-<v>-setup.exe`、`-portable.exe`（未签名） | `BaseForge-<v>-lite-setup.exe`、`-lite-portable.exe` |
| macOS | `BaseForge-<v>-x64/-arm64.dmg` | `BaseForge-<v>-lite-x64/-arm64.dmg` |
| Linux | `BaseForge-<v>-x64.AppImage`、`.deb` | `BaseForge-<v>-lite.AppImage`、`-lite.deb` |
| 更新元数据 | `latest.yml`、`latest-mac.yml`、`latest-linux.yml` | `latest-lite*.yml` |
| 校验和 | `SHA256SUMS.txt` | — |
| MCP | `baseforge-mcp.mjs` 单文件 | — |
| Docker | `ghcr.io/<owner>/<repo>:vX.Y.Z` 与 `:latest`（稳定版） | — |

Lite 产物名统一是 `BaseForge-<v>-lite-*`（`-lite` 在版本号之后），来自
`electron/builder.lite.base.config.js` 的 `artifactName`；`assert-release-matrix.mjs`
按同一命名断言，两边不一致会让 publish 直接失败。

`publish` 在转正式前跑两道校验：`assert-release-matrix.mjs`（六套产物齐全 +
元数据没有 full/Lite 互相污染）与 `verify-release-update-assets.mjs local`
（元数据版本与引用资产一致）。

### 3.2 Release 正文

正文由 `scripts/build-release-notes.mjs` 从 `CHANGELOG.md` / `CHANGELOG.en.md`
的对应版本段落生成，不手写、也不用 `--generate-notes`。

- 顶部语言链接，中文在前；中文与英文完整展开、不折叠；
- 条目里的短 hash 与 `#123` 转成指向 GitHub 主仓的可点链接；
- 正文不放下载表：GitHub Release 页面底部的 Assets 列表已经按真实文件自动生成；
- Gitea 复用 GitHub Release 的 `body`，两端发布说明天然一致。

## 4. Gitea 资产同步

同步脚本：`scripts/sync-release-assets.mjs`。它跑在 Gitea runner 上，不再由 GitHub 托管。

### 4.1 行为

1. 调 GitHub API 取 tag 对应的 Release 与资产列表（公开仓可匿名，私有仓用 `GITHUB_TOKEN`）；
2. Gitea 侧按 tag 查 Release：存在则复用，不存在则创建 **draft**；
3. 逐个资产下载并立即上传；按「文件名 + 大小」判定，已存在跳过；
4. 传完且指定 `--publish` 时，先核对资产齐全，再把 Gitea Release `draft=false`；
5. 失败可原样重跑，只补缺失资产；不会重建已经上传的资产。

### 4.2 代理下载

Gitea runner 容器里，Node `fetch` **不会**自动读 `HTTP_PROXY` / `HTTPS_PROXY`；
只设代理环境变量，仍然会 `getaddrinfo EAI_AGAIN api.github.com`。

脚本的处理方式：

- 检测到 `HTTPS_PROXY` / `HTTP_PROXY` / `ALL_PROXY` 时，GitHub API 和资产下载改用
  `curl --proxy <proxy>`；
- 没检测到代理时，保持原来的 Node `fetch` / `https` 直连；
- Gitea API 和上传始终走 `GITEA_URL`，不受代理影响。

所以 Gitea runner 只需要能访问代理地址：

```text
Gitea runner 容器 ──► 本地代理 ──► GitHub
Gitea runner 容器 ──► Gitea 内网地址（上传，不经过 Cloudflare/FRP）
```

代理地址必须是**容器能访问到的地址**：

- 代理在局域网另一台机器：`http://192.168.3.110:12334` 这类地址可以直接用；
- 代理在 Gitea 宿主机 `127.0.0.1:7890`：容器里的 `127.0.0.1` 是容器自己，
  要改成宿主机的局域网 IP，或给 runner 容器加 `host.docker.internal` 映射；
- 代理需要认证：把 `http://user:pass@host:port` 存到 Gitea Secret，不要写进 workflow 明文。

### 4.3 内网上传

Gitea 的内网地址由 `GITEA_INTERNAL_URL` 指定，默认 `http://gitea_latest:3000`。
要求：

- 从 Gitea runner 容器能访问到该地址；
- 不要填公网 `https://git.betheone.cc.cd` 或 FRP 的 `112.124.50.194:8418`，
  否则上传会重新经过 Cloudflare/FRP，大资产仍然 413；
- 如果 runner 和 Gitea 不在同一个 Docker 网络，填宿主机的局域网 IP + Gitea 端口。

可以先在 runner 容器里验证：

```bash
docker exec -it <act_runner容器> curl -fsS http://gitea_latest:3000/api/v1/version
# 或
docker exec -it <act_runner容器> curl -fsS http://<宿主机局域网IP>:3000/api/v1/version
```

### 4.4 为什么不在 GitHub 上直接同步

GitHub 托管 runner 无法稳定访问私有机器；如果让 GitHub 直连 Gitea，需要
SSH 隧道 / VPN / 独立公网入口，都会增加部署复杂度。让 Gitea 自己拉取更符合拓扑：

- GitHub 只负责构建和权威发布；
- Gitea runner 在私有机器上，天然能访问本地代理和 Gitea 内网；
- 大资产不需要经过 Cloudflare / FRP；
- 凭据（GitHub 读 token、Gitea 写 token）只放在 Gitea Secrets。

## 5. Secrets / Variables

**GitHub 仓库（构建 + 触发同步）**

| 名称 | 类型 | 用途 |
|---|---|---|
| `GITEA_URL` | Variable | Gitea 公网根地址（只用于 dispatch，小请求） |
| `GITEA_REPO` | Variable | Gitea 镜像仓 `owner/repo` |
| `GITEA_DEFAULT_BRANCH` | Variable | 可选，默认 `main`；dispatch 的 workflow 所在分支 |
| `GITEA_DISPATCH_TOKEN` | Secret | 仅够触发 Gitea workflow 的窄 token |
| `DOCKER_BASE_IMAGE` | Variable | 可选，覆盖基础镜像，默认 `node:22-alpine` |
| `DOCKER_BASE_IMAGE_USERNAME` | Variable | 可选，私有基础镜像 registry 用户名 |
| `DOCKER_BASE_IMAGE_PASSWORD` | Secret | 可选，私有基础镜像 registry 密码 |
| `DOCKER_EXTRA_IMAGES` | Variable | 可选，额外镜像仓库，逗号分隔完整镜像名 |
| `DOCKER_EXTRA_USERS` | Variable | 可选，与额外仓库按序号对应；免登录写 `anon` |
| `DOCKER_EXTRA_TOKENS` | Secret | 可选，与额外仓库按序号对应 |
| `APPLE_*` | Secret | macOS 公证 / 签名（可选） |
| `SIGNING_ENABLED` | Variable | Windows 签名开关（默认未签名直发） |

**Gitea 仓库（同步侧）**

| 名称 | 类型 | 用途 |
|---|---|---|
| `GH_MIRROR_REPO` | Variable | GitHub 主仓 `owner/repo` |
| `GH_MIRROR_TOKEN` | Secret | 读 GitHub Release（public_repo / Contents: read） |
| `RELEASE_SYNC_TOKEN` | Secret | 写 Gitea Release（write:repository） |
| `GITEA_INTERNAL_URL` | Variable | 可选，Gitea 内网地址；默认 `http://gitea_latest:3000` |
| `SYNC_HTTPS_PROXY` | Secret | Gitea runner 访问 GitHub 的代理，如 `http://192.168.3.110:12334` |
| `SYNC_NO_PROXY` | Variable | 可选，默认 `localhost,127.0.0.1,gitea_latest` |

> `SYNC_HTTPS_PROXY` 是给 Gitea runner 用的，不是给 GitHub 用的。GitHub Actions
> 本身不需要代理。

## 6. 一次发版的完整顺序

### 6.0 分支模型

```
develop ──► feat/*       开 PR 回 develop，ci-gate 跑全量测试
   │
   └──────► release/*    版本号与 CHANGELOG 在这里定稿
                │  测试通过后合入 main
                ▼
              main       合入后在 main 上打 tag → 推 GitHub → 触发 release.yml + docker.yml
```

- `ci-gate` 的触发：任意 PR，以及 `develop` 的直接 push；`main` / `release/*` 通过 PR 检查，不再重复跑 post-merge；
- tag 只在 main 上打，且在合入 main 之后；
- 打 tag 前必须完成两件事：根 `package.json` 的 `version` 改成目标版本、
  `CHANGELOG.md` 把 `## Unreleased` 改名为 `## vX.Y.Z - 日期`。

### 6.1 操作步骤

1. 确认版本号与 CHANGELOG；
2. 在 main 上打 tag 并推 GitHub：
   ```bash
   git tag vX.Y.Z
   git push origin vX.Y.Z     # origin = GitHub，不是 gitea
   ```
3. GitHub 并行触发：
   - `release.yml`：版本校验 → draft Release → 构建 Windows / macOS / Linux / MCP →
     汇总资产 → 校验 → `SHA256SUMS.txt` → GitHub Release 转正式；
   - `docker.yml`：原生 amd64 / arm64 构建 → 合并 manifest → 推 GHCR。
4. `release.yml` 的 `publish` 成功后用 `GITEA_DISPATCH_TOKEN` 触发 Gitea 的
   `sync-release.yml`（tag + publish=true）；
5. Gitea runner：
   - 通过本地代理拉取 GitHub Release 资产；
   - 写入 Gitea 内网地址（draft）；
   - 校验齐全 → Gitea Release 转正式。
6. 检查 GitHub Release、Gitea Release 资产数量与大小一致；Docker 镜像在 GHCR 可见。

> 手动补跑：
> - Gitea 同步：Gitea → Actions → `Sync Release Assets` → Run workflow → 填 tag；
> - Docker：GitHub Actions → `Docker Image` → Run workflow → 填 tag；
> - 两者都幂等，不会重复上传已存在资产。

## 7. 已知限制

- **Gitea runner 必须能访问代理**：如果代理只监听宿主机 `127.0.0.1`，
  容器需要改用宿主机局域网 IP 或 `host.docker.internal`；否则同步会在
  `api.github.com` 解析阶段失败。
- **act_runner 自身也可能需要代理**：如果 `actions/checkout` 首次拉取失败，
  给 act_runner 容器也设置 `HTTP_PROXY` / `HTTPS_PROXY`，或在 Gitea 侧预缓存 action。
- **上传必须用内网地址**：`GITEA_INTERNAL_URL` 填公网域名/FRP 地址会重新遇到
  Cloudflare 100MB 请求体限制。如果内网直连 Gitea 仍报 413，检查 Gitea
  `app.ini` 的 `[attachment] MAX_SIZE` 和反代的 `client_max_body_size`。
- **Gitea runner 容器 DNS**：不要再加 `--dns 223.5.5.5` 之类覆盖 Docker DNS 的配置，
  否则可能解析不到 `gitea_latest`；GitHub 的 DNS 由代理负责。
- **GHCR 包默认私有**：公开仓的 GHCR 包也需要在 GitHub → Packages 里把 visibility
  改成 public，匿名用户才能 `docker pull`；或者把 Docker Hub 配成额外 registry。
- **额外 registry 的大 layer**：通过 Cloudflare 的 registry 仍可能遇到 100MB 单请求限制；
  大镜像建议直连 registry 或用独立入口。
- **Gitee 单附件 100MB**：默认链路不处理 Gitee；需要时单独配置。
- **NAS 包（fpk / upk）暂无 CI**：脚本在 `scripts/fpk`、`scripts/upk`，尚未接入 workflow。
