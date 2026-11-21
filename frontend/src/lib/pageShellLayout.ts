/**
 * 「单页视图」主区外壳（DESIGN-AUDIT 2.1 S4）。
 *
 * S4 之前，11 处单页视图各写了一份外壳类名，实际出现 5 种写法：
 *   `flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden`   ← sheet / 回收站 / 问题 / 库概览 / 文档不可用
 *   `flex-1 min-w-0 overflow-hidden flex flex-col`            ← 待办（TASK_VIEW_SHELL_CLASS）
 *   `flex-1 flex min-w-0 flex-col`                            ← 分享中心
 *   `flex-1 flex min-h-0 min-w-0 flex-col overflow-hidden`    ← 项目管理 / 插件
 *   `flex-1 flex flex-col`                                    ← 思维导图 / 文件
 * 差异是逐个复制时的漂移，不是设计意图。这里取并集统一：
 *
 * - `flex-1`：撑满主区剩余宽度；
 * - `min-w-0`：表格/长路径可横向收缩，不把主区撑宽（否则 Rail 与侧栏被挤出视口）；
 * - `min-h-0`：内容高于视口时由**内部**滚动，不把整页撑出第二根滚动条；
 * - `overflow-hidden`：双滚动条与"内容漏到侧栏上面"的防线。
 *
 * 改这里等于改 11 处页面外壳，动之前先想清楚。
 */
export const PAGE_VIEW_SHELL_CLASS = "flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden";
