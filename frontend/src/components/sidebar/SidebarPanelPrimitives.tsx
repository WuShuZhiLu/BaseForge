import { Circle } from "lucide-react";
import type { ReactNode } from "react";

/**
 * 侧栏面板的公共积木（DESIGN-AUDIT 2.1 S5b）。
 *
 * 从 `SidebarDesktop.tsx` 里搬出来的两个小东西——原本它们定义在 4263 行组件文件的顶部，
 * 被回收站/文件/分享等多个面板共用。S5b 把面板拆成独立组件后，这些积木必须能被
 * 各方 import，不能再藏在主文件作用域里。
 */

/** 面板内分区标题：统一的小圆点装饰 + 12px/600 标签（所有分区同一个符号，不做区分）。 */
export function PanelSection({ label, extra, children }: {
  label: string;
  extra?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="border-b border-app-border px-2 py-1.5">
      <div className="flex items-center justify-between pl-1 pr-1 pb-1">
        <span className="flex min-w-0 items-center gap-1.5">
          <Circle size={6} aria-hidden className="shrink-0 fill-current text-tx-tertiary" />
          <span className="min-w-0 truncate text-[12px] font-medium text-tx-tertiary">{label}</span>
        </span>
        {extra}
      </div>
      {children}
    </div>
  );
}
