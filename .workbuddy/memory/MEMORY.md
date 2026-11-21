# 项目长期记忆 · BaseForge

## 协作角色分工（用户明确，2026-11-17）

- **我 = 产品经理**：只为产品整体考虑，做产品判断、写产品规则与文档。**开发与代码修改不是我的工作，我一律不碰代码。**
- 用户会把 `docs/product/DESIGN-AUDIT.md` 交给开发 agent，由开发 agent 对齐第一批、第二批等条目并执行。
- 我的产物是"开发 agent 能直接照着做"的产品规则，不是泛泛建议；写完文档即交付，不越界实现。
- 原则：README / 文档是计划，代码是现实；二者分开更新，冲突时以代码为准。

## 产品边界

- 见 `docs/product/MAINTENANCE-SCOPE.md`：功能冻结、进入维护期。核心只做优化体验 / 修 bug / 清 nowen 残留；应用内 AI 对话与问答已移除，保留 MCP 与 AI 辅助。
- 待办 / 任务中心、PM（含 Git）**已彻底删除（连代码带数据）**，2026-11-18 用户拍板，见 `docs/product/TASK-MODULE-REMOVAL.md`。根因：0.1.0 只做"默认关闭"（localStorage 种子），0.2.1 的 285 键改名把它复活，故改硬删除。广场/论坛仍是插件范畴；云盘已被远程文件（WebDAV/SMB）替代；**移动端暂时不管，没有精力**（用户 2026-11-17 确认，不再排期）。
- 教训（可复用）：**已决定不要的功能，不要用"默认关闭"软开关实现**——挡不住改名/清缓存/flag 波动。"不再出现"的唯一可靠保证是不存在。

## 已定产品决策

- **插件双层信任模型**（2026-11-17 用户提出方向，我落成规则）：管理员可安装服务端深度插件（node-action，完整能力，显式信任 + 审计 + 可一键停用）；普通用户只安装客户端插件（declarative / sandbox-js，能力受限，仅影响自己）。用产品分层化解 node-action 无 fs 隔离的风险，不做完美沙箱。详见 `docs/product/DESIGN-AUDIT.md`。

## 文档体系

- `docs/product/MAINTENANCE-SCOPE.md` — 唯一现行产品边界来源。
- `docs/product/DESIGN-AUDIT.md` — 设计审查清单（23 条带代码证据的问题，分三批）+ 已定产品决策。交开发 agent 对齐执行。
- `docs/product/I18N-GOVERNANCE.md` — 国际化硬编码治理专项（统计基线/分类处置/护栏/五批优先级）。
- `docs/product/TASK-MODULE-REMOVAL.md` — 待办/PM 模块硬删除规格（前后端清单/删表顺序/误伤红线/验收）。
- 已 git 删除 5 份扩张期失实文档（base-notes-fork-requirements、kb-block-core-plan/todo、impl-brief-01-sidebar、HANDOVER-pm-and-remote-files），可从 git 历史恢复。
