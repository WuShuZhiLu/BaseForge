import React from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { useTranslation } from "react-i18next";

/**
 * 移动端筛选底部弹层。
 *
 * 筛选控件不另写一套：直接把桌面侧栏的筛选面板（FilesSidePanel / SharesSidePanel /
 * TrashSidePanel）放进来——它们读写的是同一个共享 store，桌面与移动端看到的
 * 永远是同一份筛选状态。
 */
export default function MobileFilterSheet({
  open,
  title,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const { t } = useTranslation();
  if (!open) return null;

  return createPortal(
    <div className="fixed inset-0 z-[120] md:hidden">
      <button
        type="button"
        aria-label={t("common.close", { defaultValue: "关闭" })}
        className="absolute inset-0 bg-black/40 backdrop-blur-[2px]"
        onClick={onClose}
      />
      <div
        className="absolute inset-x-0 bottom-0 flex max-h-[82dvh] flex-col overflow-hidden rounded-t-2xl border-t border-app-border bg-app-elevated shadow-2xl"
        style={{ paddingBottom: "var(--safe-area-bottom)" }}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="flex shrink-0 items-center justify-center pt-2">
          <span className="h-1 w-9 rounded-full bg-app-border" aria-hidden />
        </div>
        <div className="flex shrink-0 items-center justify-between px-4 py-2">
          <h2 className="text-sm font-semibold text-tx-primary">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-tx-tertiary hover:bg-app-hover"
            aria-label={t("common.close", { defaultValue: "关闭" })}
          >
            <X size={16} />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-2">{children}</div>
      </div>
    </div>,
    document.body,
  );
}
