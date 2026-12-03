import { ChevronDown } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * 侧栏区段的通用头部（DESIGN-AUDIT 2.1 S5d-6）。
 *
 * 「打开的编辑器」「收藏」两个区段原本各自抄了一份一模一样的头：可拖拽排序的容器、
 * 折叠箭头、标题、右侧动作、计数。三处只有标题与计数样式不同，抄三份的结果是
 * 改一次交互（比如加 hover 提示、改拖拽视觉）要改三遍，还漏过。
 *
 * 知识库区段不用这里：它的头有两套形态（全空间 / 库内聚焦），见 KbSectionHeader。
 */

export interface SectionHeaderProps {
  title: React.ReactNode;
  count: number;
  collapsed: boolean;
  /** 该区段正被拖动排序时整行变淡。 */
  dragging: boolean;
  /** 计数样式：徽章（编辑器/知识库）或纯数字（收藏）。 */
  countStyle?: "badge" | "plain";
  onToggle: () => void;
  onDragStart: (event: React.DragEvent) => void;
  onDragEnd: () => void;
  /** 折叠时整体不渲染（如「全部关闭」「取消全部收藏」）。 */
  actions?: React.ReactNode;
}

export default function SectionHeader({
  title,
  count,
  collapsed,
  dragging,
  countStyle = "badge",
  onToggle,
  onDragStart,
  onDragEnd,
  actions,
}: SectionHeaderProps) {
  return (
    <div
      draggable
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      className={cn(
        "flex w-full cursor-grab select-none items-center gap-1 px-2 py-1 active:cursor-grabbing",
        dragging && "opacity-40",
      )}
    >
      <button
        type="button"
        onClick={onToggle}
        className="flex min-w-0 flex-1 items-center gap-1.5 rounded px-0.5 py-0.5 text-left text-[12px] font-semibold tracking-wide text-tx-tertiary hover:text-tx-primary"
        aria-expanded={!collapsed}
      >
        <ChevronDown size={12} className={cn("shrink-0 transition-transform", collapsed && "-rotate-90")} />
        <span className="shrink-0">{title}</span>
      </button>
      {!collapsed && actions}
      {countStyle === "badge" ? (
        <span className="ml-1 rounded-full bg-app-hover px-1.5 text-[10px] tabular-nums text-tx-tertiary">{count}</span>
      ) : (
        <span className="pr-1 text-[11px] tabular-nums text-tx-tertiary">{count}</span>
      )}
    </div>
  );
}
