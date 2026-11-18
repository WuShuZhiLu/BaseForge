import { BookOpen, Circle, EyeOff, FileText, Ghost, Layers, Magnet, Paperclip, Unlock } from "lucide-react";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";

import { PublicOriginRiskControl } from "@/components/PublicOriginRiskControl";
import { PanelSection } from "@/components/sidebar/SidebarPanelPrimitives";
import {
  getShareCenterUiVersion,
  getShareGroup,
  getShareObjectKind,
  getShareQuick,
  getShareRisk,
  SHARE_QUICK_CHIPS,
  setShareCenterUi,
  subscribeShareCenterUi,
} from "@/features/shares/shareCenterUi";
import {
  shareCenterApi,
  shareRiskLabel,
  type ShareCenterCounts,
  type ShareCenterObjectKind,
  type ShareCenterRisk,
} from "@/lib/shareCenter";
import { useAppActions } from "@/store/AppContext";

/**
 * 分享中心侧栏面板（DESIGN-AUDIT 2.1 S5b）。
 *
 * 原本是 `SidebarDesktop.tsx` 底部的独立组件，与主组件同处一个文件。搬出后主文件
 * 只负责"该显示哪个面板"。
 */
function ShareCategoryRow({ active, icon, label, count, tone, onClick }: {
  active: boolean;
  icon: React.ReactNode;
  label: string;
  count: number;
  tone?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`flex h-8 w-full items-center gap-1.5 rounded-md px-2 text-[12px] transition-colors ${active
        ? "bg-[#e8efff] font-medium text-accent-primary dark:bg-accent-primary/15"
        : "text-tx-secondary hover:bg-app-hover"}`}
    >
      {/* 原型每一行都带图标：状态用彩点、对象类型与风险用图形图标 */}
      <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center opacity-90">{icon}</span>
      <span className="min-w-0 flex-1 truncate text-left">{label}</span>
      <span className={`shrink-0 tabular-nums text-[10.5px] ${tone || "text-tx-tertiary"}`}>{count}</span>
    </button>
  );
}

/** 状态用彩点（原型 🟢 / ⏳ / ⛔ 的语义），其余分组用图形图标。 */
function shareDot(className: string) {
  return <Circle size={7} className={`fill-current ${className}`} />;
}

/**
 * 分享中心侧栏（原型 share-redesign-v1 ① 的左栏）
 * ---------------------------------------------------------------------------
 * 三组分类是「导航」不是「叠加筛选」：点一项会把其它两维复位（见 pick），
 * 所以永远不会出现三行同时高亮、列表却空掉的自相矛盾状态。
 * 每行徽标 = 点它之后看到的条数（后端按同一集合统计），因此「条数 = 徽标数」。
 * 主区不重复渲染分类，两侧共用 features/shares/shareCenterUi 里的筛选状态。
 */
export default function SharesSidePanel() {
  const { t } = useTranslation();
  const actions = useAppActions();
  const [counts, setCounts] = useState<ShareCenterCounts | null>(null);
  const [bareCount, setBareCount] = useState(0);
  const [loading, setLoading] = useState(true);

  const uiVersion = useSyncExternalStore(subscribeShareCenterUi, getShareCenterUiVersion, getShareCenterUiVersion);
  const group = useMemo(() => getShareGroup(), [uiVersion]);
  const objectKind = useMemo(() => getShareObjectKind(), [uiVersion]);
  const risk = useMemo(() => getShareRisk(), [uiVersion]);
  const quick = useMemo(() => getShareQuick(), [uiVersion]);

  const reload = useCallback(() => {
    setLoading(true);
    // 计数与主区同源：不在这里按 status 自己统计
    shareCenterApi
      .list({ pageSize: 1 })
      .then((response) => {
        setCounts(response.counts);
        setBareCount(response.bareAttachmentUrls.count);
      })
      .catch(() => setCounts(null))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => { reload(); }, [reload]);
  useEffect(() => {
    const onChange = () => reload();
    window.addEventListener("baseforge:workspace-changed", onChange);
    return () => window.removeEventListener("baseforge:workspace-changed", onChange);
  }, [reload]);

  /**
   * 分类是导航，不是叠加筛选：点一项就把其它两维复位。
   * 否则「目录/知识库 + 无密码且永久」会叠出空列表，而左栏还有三个高亮。
   */
  const pick = (patch: Parameters<typeof setShareCenterUi>[0]) => {
    setShareCenterUi({ group: "all", objectKind: "all", risk: "all", ...patch });
  };

  return (
    <div className="sbx-view">
      <PanelSection label={t("sidebarShareUi.statusSectionLabel")}>
        <div className="space-y-0.5">
          <ShareCategoryRow active={group === "all"} icon={<Layers size={12} />} label={t("sidebarShareUi.allLabel")} count={counts?.total ?? 0} onClick={() => pick({ group: "all" })} />
          <ShareCategoryRow active={group === "active"} icon={shareDot("text-emerald-500")} label={t("sidebarShareUi.groupActive")} count={counts?.groups.active ?? 0} onClick={() => pick({ group: "active" })} />
          <ShareCategoryRow active={group === "attention"} icon={shareDot("text-amber-500")} label={t("sidebarShareUi.groupAttention")} count={counts?.groups.attention ?? 0}
            tone={(counts?.groups.attention ?? 0) > 0 ? "text-amber-600 dark:text-amber-300" : undefined}
            onClick={() => pick({ group: "attention" })} />
          <ShareCategoryRow active={group === "disabled"} icon={shareDot("text-tx-tertiary")} label={t("sidebarShareUi.groupDisabled")} count={counts?.groups.disabled ?? 0} onClick={() => pick({ group: "disabled" })} />
        </div>
      </PanelSection>

      <PanelSection label={t("sidebarShareUi.settingsSectionLabel")}>
        <div className="space-y-0.5">
          {SHARE_QUICK_CHIPS.map((chip) => (
            <button
              key={chip.key}
              type="button"
              aria-pressed={quick === chip.key}
              onClick={() => setShareCenterUi({ quick: quick === chip.key && chip.key !== "all" ? "all" : chip.key })}
              className={`flex h-8 w-full items-center gap-2 rounded-md px-2 text-[12px] transition-colors ${quick === chip.key ? "bg-[#e8efff] font-medium text-accent-primary dark:bg-accent-primary/15" : "text-tx-secondary hover:bg-app-hover"}`}
            >
              <span className="min-w-0 flex-1 truncate text-left">{chip.label}</span>
            </button>
          ))}
        </div>
      </PanelSection>

      <PanelSection label={t("sidebarShareUi.objectTypeSectionLabel")}>
        <div className="space-y-1">
          {([["note", "sidebarShareUi.objectNote", <FileText key="note" size={12} />], ["file", "sidebarShareUi.objectFile", <Paperclip key="file" size={12} />], ["notebook", "sidebarShareUi.objectNotebook", <BookOpen key="notebook" size={12} />]] as Array<[ShareCenterObjectKind, string, React.ReactNode]>).map(([kind, labelKey, icon]) => (
            <ShareCategoryRow
              key={kind}
              active={objectKind === kind}
              icon={icon}
              label={t(labelKey)}
              count={counts?.objects[kind] ?? 0}
              onClick={() => pick({ objectKind: objectKind === kind ? "all" : kind })}
            />
          ))}
        </div>
      </PanelSection>

      <PanelSection label={t("sidebarShareUi.riskSectionLabel")}>
        <div className="space-y-0.5">
          {(["open_ended", "orphan", "unused"] as ShareCenterRisk[]).map((value) => (
            <ShareCategoryRow
              key={value}
              active={risk === value}
              icon={value === "open_ended" ? <Unlock size={12} /> : value === "orphan" ? <Ghost size={12} /> : <EyeOff size={12} />}
              label={shareRiskLabel(value)}
              count={counts?.risks[value] ?? 0}
              tone={value === "unused" ? undefined : (counts?.risks[value] ?? 0) > 0 ? "text-rose-600 dark:text-rose-300" : undefined}
              onClick={() => pick({ risk: risk === value ? "all" : value })}
            />
          ))}
          {/* 裸直链也在同一个列表里：点它只是把风险维度切到 bare（其它维度由 pick 复位） */}
          <ShareCategoryRow
            active={risk === "bare"}
            icon={<Magnet size={12} />}
            label={shareRiskLabel("bare")}
            count={counts?.risks.bare ?? bareCount}
            tone="text-rose-600 dark:text-rose-300"
            onClick={() => pick({ risk: risk === "bare" ? "all" : "bare" })}
          />
        </div>
      </PanelSection>

      <div className="border-b border-app-border px-2 py-1.5">
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/[0.08] p-2.5 text-[11px] leading-5 text-amber-800 dark:text-amber-200">
          <p className="flex items-center gap-1.5 font-medium"><Magnet size={12} className="shrink-0" />{t("sidebarShareUi.bareLinkNoticeTitle")}</p>
          <p className="mt-1">
            {t("sidebarShareUi.bareLinkNoticeBody1")} <code>/api/attachments/&lt;id&gt;</code> {t("sidebarShareUi.bareLinkNoticeBody2")}
          </p>
          <button type="button" onClick={() => actions.openToolTab("files")} className="mt-1 text-accent-primary underline-offset-4 hover:underline">
            {/* 数字与上方徽标同一个表达式，两处永远一致 */}
            {t("sidebarShareUi.bareLinkViewFiles", { num: counts?.risks.bare ?? bareCount })} →
          </button>
        </div>
      </div>

      <div className="px-2 py-1.5">
        <PublicOriginRiskControl variant="box" />
      </div>

      {loading && (
        <div className="sbx-foot-row">
          <span className="sbx-foot-tip">{t("sidebarShareUi.loadingLabel")}</span>
        </div>
      )}
    </div>
  );
}
