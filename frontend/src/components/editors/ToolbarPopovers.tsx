import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Eraser, Palette, Type } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import { COLOR_PRESETS, FONT_SIZE_PRESETS, HIGHLIGHT_PRESETS } from "@/components/FontSizeExtension";

/**
 * 工具栏浮层组件（字号 / 颜色）。
 *
 * 从 TiptapEditor.tsx 抽出：这两个组件完全自治——只依赖 editor 实例的命令 API
 * 与自己的开合状态，不参与编辑器主体的渲染。放在单独文件里既能裁掉主文件的
 * 体积，也方便后续把工具栏整块变成 memo 组件时复用。
 *
 * 交互契约（不要改）：
 * - 弹层用 fixed 定位 + portal，绕过工具栏 overflow-x-auto 的裁剪；
 * - 根节点 onMouseDown preventDefault，避免点按钮时编辑器失焦丢选区。
 */

export interface FontSizePopoverProps {
  editor: any;
  iconSize?: number;
  /** 仅用于气泡菜单，UI 紧凑一些 */
  compact?: boolean;
}
export function FontSizePopover({ editor, iconSize = 15, compact = false }: FontSizePopoverProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [custom, setCustom] = useState("");
  const ref = useRef<HTMLDivElement | null>(null);
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const popRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const currentSize: string | null = editor.getAttributes("textStyle")?.fontSize || null;

  // 打开时基于按钮位置计算弹层坐标（fixed 定位，避免被工具栏 overflow-x-auto 裁切）
  useEffect(() => {
    if (!open || !btnRef.current) return;
    const update = () => {
      const btnEl = btnRef.current;
      if (!btnEl) return;
      const r = btnEl.getBoundingClientRect();
      const POP_W = 176; // w-44
      let left = r.left;
      if (left + POP_W > window.innerWidth - 8) left = window.innerWidth - POP_W - 8;
      if (left < 8) left = 8;
      setPos({ top: r.bottom + 4, left });
    };
    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [open]);

  // 点击外部关闭（同时考虑按钮和弹层两个区域）
  useEffect(() => {
    if (!open) return;
    const onInteract = (e: MouseEvent) => {
      const t = e.target as Node;
      if (ref.current?.contains(t)) return;
      if (popRef.current?.contains(t)) return;
      if ((t as Element)?.closest?.('[data-popover]')) return;
      setOpen(false);
    };
    document.addEventListener("mousedown", onInteract, true);
    return () => document.removeEventListener("mousedown", onInteract, true);
  }, [open]);

  const apply = (size: string) => {
    if (!size) return;
    editor.chain().focus().setFontSize(size).run();
    setOpen(false);
  };
  const clear = () => {
    editor.chain().focus().unsetFontSize().run();
    setOpen(false);
  };
  const applyCustom = () => {
    const raw = custom.trim();
    if (!raw) return;
    // 用户只输了数字 → 默认 px
    const size = /^\d+(\.\d+)?$/.test(raw) ? `${raw}px` : raw;
    apply(size);
    setCustom("");
  };

  const btnSize = compact ? 14 : iconSize;
  return (
    <div ref={ref} className="relative" onMouseDown={(e) => e.preventDefault()}>
      <button
        ref={btnRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        title={currentSize ? t("editorImportUi:fontSizeTitle", { size: currentSize }) : t("editorImportUi:fontSizeLabel")}
        className={cn(
          "p-1.5 rounded-md transition-colors flex items-center gap-0.5",
          currentSize
            ? "bg-accent-primary/20 text-accent-primary"
            : "text-tx-secondary hover:bg-app-hover hover:text-tx-primary",
        )}
      >
        <Type size={btnSize} />
        <ChevronDown size={10} className="opacity-60" />
      </button>
      {open && createPortal(
        <div
          ref={popRef}
          style={{ position: "fixed", top: pos.top, left: pos.left }}
          className="z-[100] w-52 p-2 rounded-lg shadow-lg bg-app-elevated border border-app-border"
          data-popover=""
          onMouseDown={(e) => e.preventDefault()}
        >
          <div className="text-[11px] text-tx-tertiary px-1 pb-1">{t("editorImportUi:presets")}</div>
          <div className="grid grid-cols-2 gap-1">
            {FONT_SIZE_PRESETS.map((p) => (
              <button
                key={p.key}
                type="button"
                onClick={() => apply(p.value)}
                className={cn(
                  "px-2 py-1 rounded text-left hover:bg-app-hover flex items-baseline gap-1.5",
                  currentSize === p.value && "bg-accent-primary/15 text-accent-primary",
                )}
              >
                {/* 弹层内统一字号，避免 24px"超大"撑破布局；预览效果在编辑区呈现 */}
                <span className="text-[13px] font-medium leading-tight">{t(p.labelKey)}</span>
                <span className="text-[10px] text-tx-tertiary">{p.value}</span>
              </button>
            ))}
          </div>
          <div className="text-[11px] text-tx-tertiary px-1 pt-2 pb-1">{t("editorImportUi:customSize")}</div>
          <div className="flex gap-1">
            <input
              type="text"
              inputMode="numeric"
              placeholder={t("editorImportUi:sizePlaceholder")}
              value={custom}
              onChange={(e) => setCustom(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  applyCustom();
                }
              }}
              // 阻止冒泡到弹层根 div 的 onMouseDown preventDefault，
              // 否则浏览器认为 mousedown 默认行为被取消，input 不会获得 focus，
              // 表现为"输入框打不进字"。
              onMouseDown={(e) => e.stopPropagation()}
              className="flex-1 px-2 py-1 text-xs rounded border border-app-border bg-app-surface focus:outline-none focus:ring-1 focus:ring-accent-primary"
            />
            <button
              type="button"
              onClick={applyCustom}
              className="px-2 py-1 text-xs rounded bg-accent-primary text-white hover:opacity-90"
            >
              <Check size={12} />
            </button>
          </div>
          <div className="border-t border-app-border my-2" />
          <button
            type="button"
            onClick={clear}
            className="w-full px-2 py-1 text-xs rounded text-tx-secondary hover:bg-app-hover flex items-center gap-1"
          >
            <Eraser size={12} />
            {t("editorImportUi:clearFontSize")}
          </button>
        </div>,
        document.body,
      )}
    </div>
  );
}

export interface ColorPopoverProps {
  editor: any;
  iconSize?: number;
  compact?: boolean;
}

export function ColorPopover({ editor, iconSize = 15, compact = false }: ColorPopoverProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"fg" | "bg">("fg");
  const ref = useRef<HTMLDivElement | null>(null);
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const popRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const fgColor: string | null = editor.getAttributes("textStyle")?.color || null;
  const bgColor: string | null = editor.getAttributes("highlight")?.color || null;
  const isActive = !!fgColor || !!bgColor;

  // 打开时基于按钮位置计算弹层坐标（fixed 定位，绕过工具栏 overflow-x-auto 裁切）
  useEffect(() => {
    if (!open || !btnRef.current) return;
    const update = () => {
      const btnEl = btnRef.current;
      if (!btnEl) return;
      const r = btnEl.getBoundingClientRect();
      const POP_W = 224; // w-56
      let left = r.left;
      if (left + POP_W > window.innerWidth - 8) left = window.innerWidth - POP_W - 8;
      if (left < 8) left = 8;
      setPos({ top: r.bottom + 4, left });
    };
    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onInteract = (e: MouseEvent) => {
      const t = e.target as Node;
      if (ref.current?.contains(t)) return;
      if (popRef.current?.contains(t)) return;
      if ((t as Element)?.closest?.('[data-popover]')) return;
      setOpen(false);
    };
    document.addEventListener("mousedown", onInteract, true);
    return () => document.removeEventListener("mousedown", onInteract, true);
  }, [open]);

  const applyColor = (c: string) => {
    if (tab === "fg") editor.chain().focus().setColor(c).run();
    else editor.chain().focus().setHighlight({ color: c }).run();
  };
  const clearColor = () => {
    if (tab === "fg") editor.chain().focus().unsetColor().run();
    else editor.chain().focus().unsetHighlight().run();
  };

  const swatches = tab === "fg" ? COLOR_PRESETS : HIGHLIGHT_PRESETS;
  const current = tab === "fg" ? fgColor : bgColor;
  const btnSize = compact ? 14 : iconSize;

  return (
    <div ref={ref} className="relative" onMouseDown={(e) => e.preventDefault()}>
      <button
        ref={btnRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        title={isActive
          ? `${t("editorImportUi:colorLabel")}: ${fgColor || ""} ${bgColor ? `${t("editorImportUi:colorBgLabel")}: ${bgColor}` : ""}`.trim()
          : t("editorImportUi:colorLabel")}
        className={cn(
          "p-1.5 rounded-md transition-colors flex items-center gap-0.5",
          isActive
            ? "bg-accent-primary/20 text-accent-primary"
            : "text-tx-secondary hover:bg-app-hover hover:text-tx-primary",
        )}
      >
        <span className="relative inline-flex items-center">
          <Palette size={btnSize} />
          {/* 当前色提示横条 */}
          <span
            className="absolute -bottom-0.5 left-0 right-0 h-0.5 rounded-full"
            style={{ background: fgColor || "transparent" }}
          />
        </span>
        <ChevronDown size={10} className="opacity-60" />
      </button>
      {open && createPortal(
        <div
          ref={popRef}
          style={{ position: "fixed", top: pos.top, left: pos.left }}
          className="z-[100] w-56 p-2 rounded-lg shadow-lg bg-app-elevated border border-app-border"
          data-popover=""
          onMouseDown={(e) => e.preventDefault()}
        >
          {/* Tab */}
          <div className="flex gap-1 mb-2 p-0.5 rounded bg-app-surface">
            <button
              type="button"
              onClick={() => setTab("fg")}
              className={cn(
                "flex-1 px-2 py-1 text-xs rounded transition-colors",
                tab === "fg" ? "bg-app-elevated shadow-sm" : "text-tx-tertiary hover:text-tx-primary",
              )}
            >
              {t("editorImportUi:tabText")}
            </button>
            <button
              type="button"
              onClick={() => setTab("bg")}
              className={cn(
                "flex-1 px-2 py-1 text-xs rounded transition-colors",
                tab === "bg" ? "bg-app-elevated shadow-sm" : "text-tx-tertiary hover:text-tx-primary",
              )}
            >
              {t("editorImportUi:tabBackground")}
            </button>
          </div>
          {/* Swatches */}
          <div className="grid grid-cols-6 gap-1.5">
            {swatches.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => applyColor(c)}
                title={c}
                className={cn(
                  "w-7 h-7 rounded border transition-transform hover:scale-110",
                  current?.toLowerCase() === c.toLowerCase()
                    ? "border-accent-primary ring-2 ring-accent-primary/40"
                    : "border-app-border",
                )}
                style={{ background: c }}
              />
            ))}
          </div>
          {/* 自定义颜色 */}
          <div className="flex items-center gap-2 mt-2">
            <button
              type="button"
              onClick={() => { const el = document.querySelector<HTMLInputElement>('input[type="color"]'); el?.click(); }}
              className="flex items-center gap-1.5 px-2 py-1 text-xs rounded border border-app-border hover:bg-app-hover"
            >
              <input
                type="color"
                value={current || (tab === "fg" ? "#ef4444" : "#fef9c3")}
                onChange={(e) => applyColor(e.target.value)}
                className="sr-only"
              />
              <Palette size={12} className="text-tx-secondary" />
            </button>
            <button
              type="button"
              onClick={clearColor}
              className="ml-auto px-2 py-1 text-xs rounded text-tx-secondary hover:bg-app-hover flex items-center gap-1"
            >
              <Eraser size={12} />
              {t("editorImportUi:clearLabel")}
            </button>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
