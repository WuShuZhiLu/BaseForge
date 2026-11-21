# 待办 / 项目管理模块移除规格（TASK-MODULE-REMOVAL）

> 状态：**已定决策，交开发 agent 执行**。2026-11-18 用户拍板。
> 决策：**连代码带数据一起删干净**——不是默认关闭、不是隐藏入口，是从产品与数据库中彻底移除「待办 / 任务中心」与「项目管理（PM，含 Git 集成）」两个内置插件。
> 本文是给开发 agent 的删除执行规格，精确到删什么、不删什么、按什么顺序删。产品经理不实现代码。

---

## 0. 为什么是硬删除，而不是"默认关闭"

这是本次决策的核心，写在这里防止开发"按老路子又做一个开关"：

- 0.1.0 起，这两个模块就不是被删除，而是被**默认关闭**：`registry.ts` 用一次性 localStorage 种子（`baseforge-builtin-plugins-disabled` + `baseforge-builtin-plugins-defaults-seeded-v2`）把它们塞进停用集合。
- 0.2.1 把 285 个 localStorage 键从 `nowen-*` 改成 `baseforge-*`（commit `9c4bf7e9`），11-13 又加回填（`7bdefa627`）。改名 + 回填 + 清缓存任一环节波动，停用集合丢一项，徽章与主界面就复活——**0.3.0 预备期截图里它又出现了，正是这条链**。
- 结论：一个已决定不要的功能，用"软开关"实现是错的。软开关挡不住改名、缓存清理、feature flag 波动。**唯一可靠的"不再出现"是不存在。**

> 数据代价已由用户知情并接受：删除后任务、清单、提醒、习惯打卡、时间块、项目/工作项及其附件全部不可恢复。这是用户明确选择。

---

## 1. 删除范围总览（体量）

| 层 | 体量 |
|---|---|
| 前端 `components/tasks/` | 80 文件 / 15,993 行 |
| 前端 `components/pm/` | 7 文件 / 1,025 行 |
| 前端 `plugins/builtin/` | 2 文件 / 385 行 |
| 前端散落组件（数据桥 / 全局桥 / 设置） | 6 文件 / 3,718 行 |
| 前端 `lib/` task/pm 命名文件 | ~25 文件 / 5,035 行 |
| 后端任务/PM 路由 + 服务 | ~6,496 行 |
| 数据库表 | ~20 张（SQLite + Postgres 双套） |

---

## 2. 前端删除清单

### 2.1 视图与导航（约 13 文件 / 40+ 处）

| 位置 | 处理 |
|---|---|
| `lib/viewRegistry.tsx:129-144`（tasks）、`:196-210`（projects） | 删两个 `VIEW_REGISTRY` 条目；同步删 `SidebarPanelId` 的 `"projects"`(`:43`)、`sidebarPluginPanel?: "tasks"`(`:64`)、`featureGate` 联合类型的 `"tasks"`(`:57`)、`RAIL_VIEW_FOR_PANEL.projects`(`:256`)、`:262` 注释里的 tasks 说明 |
| `lib/appRoute.ts:28-37,56-62` | 删 `MODULE_APP_PATHS` / `VIEW_MODE_APP_PATHS` 里的 tasks、projects 路径 |
| `lib/appRoute.ts:106-108` | `TOOL_TAB_KEYS` 只删 `"tasks"`，shares/files/trash 保留 |
| `lib/pageViewModes.ts:15,18-27` | 删 `PAGE_VIEW_MODES` 的 tasks、projects；同步改 `lib/__tests__/viewRegistry.test.tsx` 的双向冻结测试 |
| `components/toolTabs.tsx:18-23` | 删 `TOOL_TAB_META` 的 tasks 项；清理顶部 `CheckSquare` 未用 import |
| `components/MainViewHost.tsx:17,24,116-117,130-131` | 删 TaskWorkspace / PmWorkspace 的 lazy import 与两个 `case` 分支 |
| `components/ToolPageHost.tsx:4,92-93` | 删 TaskWorkspace 工具页渲染 |
| `App.tsx:31,546-550,612` | 删 `useReminderNotifier` import、`handleOpenTaskNotification`、任务通知深链分支 |
| `NavRailDesktop.tsx:502-510` | 删 tasks 独有的"插件详情"右键菜单特判；`:631` 的 `pluginDetail` 通用查找机制保留（删 tasks 后自然不可达） |
| `SidebarDesktop.tsx:69,94,230-232,249-250,264-266,1931-1955,1992-2001` | 删 TasksMiniPanel / PmMiniPanel / ProjectsSidePanel import、`openPluginPanel` 的 `"tasks"` 特判、tasks/pm 侧栏顶块特判、projects 侧栏视图；通用面板框架保留 |
| `store/AppContext.tsx:73-76` | `ToolTabKey` 只删 `"tasks"` |
| `components/PluginsWorkspace.tsx:85,138-139` | 删 `tasks:read/tasks:write` 权限标签与 tasks/pm 图标映射 |

### 2.2 功能组件（整目录删）

- `components/tasks/` **整目录**（80 文件）删除
- `components/pm/` **整目录**（7 文件）删除
- `components/automation/TaskDigestSettings.tsx`（116 行）删除；并从 `SettingsModal.tsx:21,1692` 与 `AutomationCenter.tsx:5,48` 删掉 import 与渲染行（两个宿主文件本身保留）
- `components/TaskDataTransferBridgeV2.tsx`（挂载于 `DeferredGlobalFeatureCenters.tsx:6,32`）与 `TaskDataTransferBridge.tsx`（V1，已是死代码）删除，同步删挂载
- `components/tasks/TaskQuickCaptureBridge.tsx`（挂载于 `SidebarSearchExperienceBridge.tsx:7,319`）删除，同步删挂载；**快捷键 Ctrl/⌘+Shift+A 一并失效**（绑定在该组件 `:164-184`），无需单独处理
- `plugins/builtin/registry.ts`：删 `BuiltinPluginId` 的 `"tasks" | "pm"`、两个 `BUILTIN_PLUGINS` 定义、seed 机制整段。**删完后确认是否还有任何内置插件**——若这两个是全部，则整个 registry 的"内置插件"概念与相关 localStorage 键一并移除，不留空壳
- `plugins/builtin/MiniPanels.tsx`：删待办 / 项目迷你面板；若两个都是全部则整文件删除并清理引用

### 2.3 `lib/` 与类型、i18n

- `lib/` 下 task/pm 命名文件约 25 个全部删除（taskDataTransfer*、taskAttachmentClient、taskAttachmentExportFallback、taskDayPlanApi、taskDigestApi、taskInboxApi、taskMetadataApi、taskTimePlanningApi、taskNotifications*、taskOffline*、taskUpdateSafetyBridge、taskLayout、pmUiStore、mobileLocalAdvancedTaskBridge 等）
- `lib/api.impl.ts` 中约 169 行 task/pm API 方法删除
- `types/index.ts`：`Pm*`(301-390)、`Task*/Habit*`(590-780) 类型区删除；删除前 grep 确认无其他模块引用
- `zh-CN.json` / `en.json`：删 `"tasks"`(zh:1714-2075)、`"habits"`(zh:2076-2115)、`"stats"`(zh:2116-2199) 三大专属命名空间及各 ~60 行散落 key；**注意 `slash.taskList/taskListDesc` 是通用 Slash 命令，不能删**（见第 5 节）
- `i18n/additionalTranslations.ts:6-7,105,287` 的 taskCount / tasks 条目删除
- 测试：tasks 目录 `__tests__/` 23 个 + `TaskWorkspaceQuickAddIntegration.test.tsx`、`pmWorkspaceRenderSmoke.test.tsx` 随组件删除

---

## 3. 后端删除清单

### 3.1 路由（全部任务/PM 专属，共 ~5,500 行）

`backend/src/routes/` 下删除：
`tasks.ts`(997)、`task-metadata.ts`(614)、`task-calendar.ts`(472)、`task-reminders.ts`(400)、`task-inbox.ts`(342)、`task-time-blocks.ts`(306)、`task-day-plans.ts`(285)、`task-attachments.ts`(228)、`task-templates.ts`(206)、`task-digest.ts`(198)、`task-dependencies.ts`(144)、`task-projects.ts`(123)、`habits.ts`(465)、`pm.ts`(180)、`pm-git.ts`(244)、`automation-scanner.ts`(126)

### 3.2 服务 / 仓储 / runtime

- 服务：`services/calendar-export.ts`(700)、`services/pm-git/` 整目录（5 文件 / 466 行）
- 仓储：`repositories/` 下 pmRepository、taskAttachmentsRepository、taskCalendarFeedsRepository、taskDependenciesRepository、taskProjectsRepository、taskRemindersRepository、taskTemplatesRepository（7 个）
- 工具：`lib/task-attachment-policy.ts`、`lib/taskDateSql.ts`
- runtime bootstrap：`runtime/task-inbox-migration-bootstrap.ts`、`task-metadata-migration-bootstrap.ts`、`task-time-planning-migration-bootstrap.ts`、`task-stats-hardening.ts`（4 个）

### 3.3 `index.ts` 挂载与调度（逐条删）

import：`:3` task-stats-hardening、`:21` tasksRouter、`:29-35` task-* 与 habits、`:56` pmRouter、`:58` pmGitRouter、`:64` taskDigestRouter + dispatchScheduledTaskDigests、`:107` startCalendarExportScheduler、`:179` buildIcsForToken
ICS 订阅端点：`:177-212`（无 JWT 的公开端点，**优先删，这是对外暴露面**）
附件下载：`:375-376`
路由挂载：`:564-565`、`:590-591`、`:597`、`:616-651`（含 618-641 recent 特判）
定时器：`:658-659`、`:678-695` 提醒扫描、`:929-933` + `:1012` 摘要、`:940-942` 日历导出

### 3.4 其他后端文件

- `routes/user-preferences.ts:5-8,20,24,28,32`：只删 4 个 task import 与 4 条 route，**文件本身保留**（通用用户偏好）
- `db/migrations.ts` / `migrations.impl.ts`：删任务/PM 迁移的 import 与注册条目（见 4.2）

---

## 4. 数据库删除清单（最后做，最危险）

### 4.1 专属表（~20 张，SQLite + Postgres 双套都要处理）

SQLite：`tasks`(schema.ts:355-373)、`pm_projects`(:462-474)、`pm_work_items`(:477-500)、`habits`(:572)、`habit_checkins`(:587)、`task_attachments`(:908-921)、`task_activity_events`(migrations.ts:105-124)、`task_reminders`/`task_projects`/`task_templates`/`task_dependencies`/`task_calendar_feeds`(migrations.impl.ts:1355/1377/1436/1479/1519)、`task_day_plans`(taskDayPlansMigration.ts:6)、`task_inbox_items`(taskInboxMigration.ts:16)、`task_labels`/`task_label_links`/`task_saved_views`(taskMetadataMigration.ts:14/36/48)、`task_time_blocks`(taskTimePlanningMigration.ts:11)、`pm_work_item_logs`/`pm_item_notes`(pmM3Migration.ts:27/40)

Postgres：`db/postgres/schema.base.sql:497-614`（task_projects/tasks/task_templates/task_reminders/task_dependencies/task_attachments/task_calendar_feeds）、`schema.sql:26-147,258-319`（task_activity_events 等 11 张 + pm 4 张）、`postgres/migrations/0056-task-reminder-timezone-offset.sql`

迁移文件（删注册 + 删文件）：`pmMigration.ts`、`pmTagsMigration.ts`、`pmItemNoMigration.ts`、`pmM3Migration.ts`、`taskDayPlansMigration.ts`、`taskInboxMigration.ts`、`taskMetadataMigration.ts`、`taskReminderTimezoneMigration.ts`、`taskTimePlanningMigration.ts`

### 4.2 执行顺序（有硬依赖，不能乱）

1. **先 DROP 触发器**：`syncPersonalEntitiesMigration.ts:146` 与 `workspaceExpr():109` 建在 `task_reminders` 上的同步触发器 SQL 引用了 `tasks` 表。若只删 `tasks` 留下 `task_reminders` + 触发器，后续 reminder 写入会报 `no such table: tasks`。必须同批删。
2. **再删表**：`task_attachments.taskId → tasks ON DELETE CASCADE`、`pm_work_items.projectId → pm_projects ON DELETE CASCADE` 等子表先于父表；所有跨模块外键都是"任务表 → notes/users"单向，**删表不会碰到 notes**（`tasks.noteId → notes ON DELETE SET NULL`，方向反了，安全）。
3. **处理孤儿附件**：`task_attachments.path` 指向 `data/attachments/` 下的文件，删表后成孤儿，按现有清理策略处理。
4. **迁移注册清理**：从 `migrations.ts` 列表移除条目只影响**新库**（不再建表）；**老库的表和数据不会自动消失**——若要连存量一起清，需另写一条 DROP 迁移（上线前明确：这条迁移是否随版本自动执行。产品建议：**随版本执行**，因为用户要的就是"数据一起删干净"）。
5. **同步历史残留**：`sync_changes_v2` / `sync_outbox` 里已记录的任务实体事件不会自动清除，`syncPersonalEntitiesMigration.ts:274-280` 的 `hasTasks/hasReminders` 守卫会在表不存在时 early-return（安全），但历史事件行需单独评估是否清理。

### 4.3 数据安全确认（删前必须逐条打勾）

- [ ] `notes` 表无任何任务列/外键反向依赖（已核实：无）
- [ ] `notes_fts` 只索引笔记，任务内容本就不在其中（已核实：无独立任务 FTS）
- [ ] `task_reminders` 触发器与 `tasks` 同批清（4.2 第 1 条）
- [ ] 老库 DROP 迁移已写好并测试过升级路径（新库 / 老库 / 空库三条）
- [ ] 孤儿附件文件处理策略已定

---

## 5. 红线：明确不能删的共用能力（误伤清单）

这些名字里带 task / 待办 / 项目，但**与任务中心无关**，删了会破坏核心功能：

| 能力 | 位置 | 为什么不能删 |
|---|---|---|
| Tiptap `TaskList` / `TaskItem` 扩展 | `TiptapEditor.tsx:35-36,1101-1106`、`contentFormat.ts:34-35,185`、`exportServiceCore.ts:12-13,70`、`importService.base.ts:14-15,85` | 笔记里的 Markdown `- [ ]` 复选框是通用编辑器能力 |
| Markdown 任务解析 / GFM 渲染 | `lib/markdownTasks.ts`、`lib/gfmTaskChecked.ts`、`MarkdownPreview.tsx:26`、各 Markdown 编辑器 | 同上，纯文本笔记的复选框 |
| Slash 命令 `taskList/taskListDesc` | `zh-CN.json:733-734,802` 及 en.json 对应、`MarkdownSlashMenu.tsx`、`markdownCommands.ts` | 通用插入命令，上下文是 heading/bulletList |
| MCP 块类型 `taskItem` | `baseforge-mcp/src/index.ts:272`、`api-client.ts:262` | 编辑器块类型，不是任务实体 |
| 通知 / 站内信 | `routes/notifications.ts`、`workspace-issues.ts`、`services/notificationListing.ts`、`workspaceIssues.ts`、前端 `components/issues/`、对应表 | 操作 notifications / workspace_issues 表，与 tasks 无外键关系 |
| 评论系统 | `share_comments` 表、`noteCommentManagement.ts`、`shareCommentsRepository.ts`、前端 Comment* 组件 | 笔记分享评论，独立能力 |
| 全局搜索 FTS | `notes_fts` 与 `notes_ai/ad/au` 触发器（schema.ts:549-551,610-627） | 只索引笔记，任务内容从不在其中 |
| webhook / email 投递 | `services/webhook.ts`、`routes/webhooks.ts`、`services/email.ts` | 通用能力，TaskDigest 只是生产者之一 |
| 思维导图 todo marker / 示例文本 | `MindMapEditor.tsx:602,963,1999` | 通用脑图能力 |
| 笔记模板"项目计划" | `zh-CN.json:2518` 附近 | 通用笔记模板 |
| 通用工具页签机制 | `AppContext.tsx`/`appRoute.ts`/`toolTabs.tsx` 的 shares/files/trash | 只删 tasks 一项，机制保留 |
| 视图注册表通用框架 | `viewRegistry.tsx` 的 `featureGate` / `railViews` / `pluginDetail` 等 | 只删 tasks/projects 条目与 tasks 右键特判 |

> 一句话给开发：**删的是"任务中心这个产品"，不是名字里带 task 的所有代码。**

---

## 6. 插件系统契约与文档

- `backend/src/plugins/capabilityCatalog.generated.ts:124-130,842-948`、`hostApiContract.generated.ts:309-374`：删 tasks:read/write 权限与 tasks.create/get/list/update 方法契约
- 生成源 `packages/baseforge-plugin-sdk/`：删 `host-api-contract.json` / `capability-catalog.json` 的 10 处 task 条目、`src/hostApi.generated.ts`、`src/mock.generated.ts` 对应内容；**改生成源后重新生成，不要手改 generated 文件**
- `packages/create-baseforge-plugin/bin/create-baseforge-plugin.mjs`、`docs/plugins/SPEC.md`、`DEV.md`：删 task 相关示例
- `examples/plugins/task-digest/` 整目录删除
- `docs/` 下过程文档（`plugin-pm.md`、`plugin-pm-analysis.md`、`plugin-pm-m3-design.md`、`tutorials/tasks.md` 等）：按文档治理约定，一次性分析类保留作历史记录但标"已移除模块"，用户教程类删除或改写

---

## 7. 执行顺序与验收

**总顺序**：前端 UI/路由 → 后端路由/服务/调度 → 插件契约 → 数据表（4.2 顺序）→ 文档。理由：先断用户入口避免继续产生新数据，数据最后删且可回滚到"代码已删、数据还在"的中间态。

**验收判据**：

1. 全新库启动后无任何 task_*/pm_*/habits 表，无任何任务/项目导航入口、快捷键、i18n 文案。
2. 老库按升级路径升级后启动成功，任务数据已清除，笔记 / 附件 / 分享 / 通知 / 评论 / 搜索全部正常。
3. 笔记里输入 `- [ ]` 仍能渲染复选框（红线第 1 条）。
4. 全仓 grep `nowen-encrypted` 之外的 task 残留，逐项对照第 5 节红线确认"留下的都是通用能力"。
5. 前端测试 / 后端测试 / build / bundle 预算全部通过，bundle 体积应**下降**（少两个 workspace）。
6. 插件 SDK 重新生成后无 tasks 权限与方法。

---

## 8. 本次决策记录

- **决策**：连代码带数据一起删干净（用户 2026-11-18 明确选择，知情接受数据不可恢复）。
- **否决的选项**：① 强制隐藏但保留代码（不符合用户选择）；② 只修默认关闭可靠性（软开关，已被证明会复发）。
- **回归根因**：0.1.0 从未删除，只做默认关闭；0.2.1 localStorage 大改名把它放了出来。本文档用硬删除根治，不用开关。
