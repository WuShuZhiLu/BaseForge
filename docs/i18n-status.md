# i18n 进度与「漏网中文」定位方法

> 维护：开发 agent。数字由 `npm run i18n:audit` / `npm run i18n:ledger` 生成，可复现。
> 判据：只统计**会显示在界面上**的中文（AST 判定，见 `frontend/src/i18n/uiChineseScan.ts`）；
> 注释、console、throw、解析词表不算；**移动端本期不做**（见 `i18nScope.ts`）。

## 怎么看（给产品/Reviewer）

界面上看到一条中文，复制它，在 `frontend` 目录下执行：

```
npm run i18n:where -- "你看到的那条中文"
```

输出分两段，直接对应三种原因：

| 输出 | 含义 | 处理 |
|---|---|---|
| 源码里有命中，且不是注释 | 这条根本没接 i18n | 归入 A 类，接 `t()` |
| 只有译文命中，且 English 标 `✅` | 已接 i18n，英文没问题 | 可能你看到的是**用户数据/后端返回**，不是界面文案 |
| 只有译文命中，但标 `❌ 英文缺失` 或 `⚠️ 英文里还有中文` | 资源本身的英文有问题 | 补/改 `en.json` 对应 key |

如果三处都搜不到，把那条中文发我，我用 `rg` 全仓（含 backend 与插件）再定位——那种通常是后端 message 或插件数据。

## 已完成（按提交顺序）

| 批次 | 内容 | 关键提交 |
|---|---|---|
| I | 唯一错误文案入口 `lib/errorMessages.ts` + 护栏 + 台账脚本 | `5fe892430` |
| III | 后端错误码映射 63 条（认证/权限/校验/不存在/冲突/限流/备份/分享/上传） | `08e200a2f` |
| II | 访客面：分享页、分享对话框/管理页、2FA、更新提示 | `2b5bc5dc7` |
| — | 护栏判据改为「会上屏的中文」+ 文件级基线 | `c38cbf768` |
| IV-1 | 文件面板、文件管理、编辑器、编辑面板、知识树、笔记列表、PM、插件工作台 | `448342171` |
| IV-2 | 设置（同步/冲突/MCP）、树行菜单、快捷键全链路、KB 详情、任务迁移、数据管理、笔记迁移 | `4c4cee55f` |

护栏基线趋势：**6,250（原始口径）→ 3,526（上屏口径）→ 2,779 → 2,257 → 1,712 → 1,363 → 598**。

- 2026-11-18 第 4 轮（405 key）：SettingsModal/更新中心/NoteList/树创建/图片弹窗/数据迁移/文件工具；
  拆除 legacySettingsI18nBridge；契约测试从"断言中文串"改为"断言 key"。
- 2026-11-18 第 5 轮（~980 key，48 文件）：编辑器/导入导出/侧栏/分享/附件/设置/安全/PM/任务/杂项；
  remoteImage 提为顶层 ns；护栏测试支持 i18next `ns:key` 语法。
  刻意保留：SettingsModal SETTING_TAB_KEYWORDS（搜索词表）、移动端（OUT 范围）、注释/console/throw。

## 仍在欠账（桌面端）

剩余约 598 行，集中在 <8 行/文件的长尾（约 300 个文件）+ 少量中项（详见 docs/i18n-audit.csv 的 ui_chinese_lines 列）。
已知漏网：lib/knowledgeTreeAutoLock.ts FOLDER_AUTO_LOCK_OPTIONS（label 中文，FolderAutoLockSettings 渲染）。
进入收益递减区：继续清需按 CSV 逐文件过，建议换英文界面实际走查 + `npm run i18n:where -- "中文"` 定位后点杀。

## 两条约定

1. **新代码不许再硬编码中文 UI**：`i18nHardcodeLedger` 会拦住基线之外的文件。
2. 文案一律进 `zh-CN.json` / `en.json` 主资源（不新建 `*Translations.ts` 补丁层）；
   组件里不写中文 `defaultValue`（它会让「key 必须存在」的断言失效）。
