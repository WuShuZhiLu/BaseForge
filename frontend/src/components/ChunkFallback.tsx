import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

/**
 * 懒加载 chunk 的挂载骨架。
 *
 * 背景：路由级视图与工作区组件都已改成 React.lazy（见 App.tsx），但 Suspense
 * 的 fallback 一直是 null —— chunk 未就绪时主区就是一片空白，弱网下看起来
 * 像"卡死/白屏"。这里补两个骨架：主内容区骨架、整页工作区骨架。
 *
 * 两条不变式（改之前先想清楚）：
 *
 * 1) **延迟出现**。本地缓存命中时 chunk 往往几十毫秒就绪，立刻画骨架会闪一下，
 *    比留白更难看。统一等 SKELETON_DELAY_MS 再渲染，短于该时长的加载完全无
 *    视觉变化。
 * 2) **静默**。不出现 spinner、进度条或文案（与启动系统的静默约定一致），只有
 *    中性灰块呼吸。骨架对语义层隐藏（aria-hidden），只在外层标记 aria-busy。
 *
 * 布局约束：两个骨架的外层尺寸必须和真实容器一致（主区 flex-1 / 整页
 * h-[100dvh] w-screen），否则 chunk 到位时会发生一次全屏重排。
 */

/** chunk 命中缓存时的加载耗时普遍 < 100ms，取 140ms 作为"确实在等网络"的判据。 */
const SKELETON_DELAY_MS = 140;

/** 延迟挂载：delayMs 内返回 false，期间父级拿到 null，不产生任何 DOM。 */
function useDelayedMount(delayMs: number = SKELETON_DELAY_MS): boolean {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setVisible(true), delayMs);
    return () => window.clearTimeout(timer);
  }, [delayMs]);
  return visible;
}

/** 骨架块的基础样式：呼吸动画 + 尊重"减少动态效果"偏好。 */
const BLOCK = "rounded bg-app-hover animate-pulse motion-reduce:animate-none";

/** 正文行宽节奏：参差比等宽更像文字，等宽看起来像表格。 */
const PARA_ONE = ["100%", "92%", "78%", "96%", "68%"];
const PARA_TWO = ["88%", "74%", "56%"];
const RAIL_ITEMS = [0, 1, 2, 3, 4];
const SIDEBAR_ROWS = [72, 88, 64, 80, 56, 76, 68];

function BodySkeleton() {
  return (
    <div className="mx-auto w-full max-w-4xl space-y-6">
      <div className="space-y-2">
        <div className={cn(BLOCK, "h-7 w-3/5")} />
        <div className={cn(BLOCK, "h-3 w-40 opacity-70")} />
      </div>
      <div className="space-y-3">
        {PARA_ONE.map((width, index) => (
          <div key={`p1-${index}`} className={cn(BLOCK, "h-4")} style={{ width }} />
        ))}
      </div>
      <div className="space-y-3 pt-2">
        {PARA_TWO.map((width, index) => (
          <div key={`p2-${index}`} className={cn(BLOCK, "h-4 opacity-80")} style={{ width }} />
        ))}
      </div>
    </div>
  );
}

/**
 * 主内容区骨架（App.tsx 里包路由级视图的那个 Suspense）。
 *
 * 只占据主内容区：侧栏、列表、浮层仍按原样挂载，所以这个骨架出现在它们的
 * 右侧，视觉上就是"内容正在进来"。
 */
export function MainPaneFallback() {
  const visible = useDelayedMount();
  if (!visible) return null;

  return (
    <div
      className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-app-bg"
      aria-busy="true"
    >
      <div className="flex min-h-14 shrink-0 items-center gap-3 border-b border-app-border px-3 md:px-6">
        <div className={cn(BLOCK, "h-5 w-28")} />
      </div>
      <div className="flex-1 overflow-hidden px-4 py-8 md:px-8" aria-hidden="true">
        <BodySkeleton />
      </div>
    </div>
  );
}

/**
 * 整页工作区骨架（App.tsx 里包 AppLayout 的那个 Suspense）。
 *
 * 三栏比例对齐真实布局：Rail 48px（icon 模式的 w-12）/ 侧栏 260px
 * （DEFAULT_SIDEBAR_WIDTH）/ 主区自适应。移动端（md 以下）只有主区，
 * 与真实布局一样隐藏 Rail 与侧栏。
 *
 * 侧栏宽度刻意写死 260 而不读 localStorage：骨架最多活几百毫秒，为它引入
 * 一次存储读取和一条隐式依赖不划算；真要精确对齐，等 chunk 到位后真布局
 * 自己会按用户拖拽宽度渲染。
 */
export function WorkspaceShellFallback() {
  const visible = useDelayedMount();
  if (!visible) return null;

  return (
    <div
      className="flex h-[100dvh] w-screen overflow-hidden bg-app-bg"
      aria-busy="true"
    >
      <div
        className="hidden w-12 shrink-0 flex-col items-center gap-3 border-r border-app-border py-3 md:flex"
        aria-hidden="true"
      >
        <div className={cn(BLOCK, "h-8 w-8")} />
        {RAIL_ITEMS.map((index) => (
          <div key={`rail-${index}`} className={cn(BLOCK, "h-8 w-8 opacity-60")} />
        ))}
      </div>

      <div
        className="hidden w-[260px] shrink-0 flex-col gap-2 border-r border-app-border p-3 md:flex"
        aria-hidden="true"
      >
        <div className={cn(BLOCK, "h-8 w-full")} />
        <div className="mt-1.5 h-px w-full bg-app-border" />
        {SIDEBAR_ROWS.map((width, index) => (
          <div
            key={`sb-${index}`}
            className={cn(BLOCK, "h-4 opacity-70")}
            style={{ width: `${width}%` }}
          />
        ))}
      </div>

      <div className="flex min-w-0 flex-1 flex-col" aria-hidden="true">
        <div className="flex min-h-14 shrink-0 items-center gap-3 border-b border-app-border px-3 md:px-6">
          <div className={cn(BLOCK, "h-5 w-32")} />
        </div>
        <div className="flex-1 overflow-hidden px-4 py-8 md:px-8">
          <BodySkeleton />
        </div>
      </div>
    </div>
  );
}
