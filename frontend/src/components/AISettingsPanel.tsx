import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  Eye,
  EyeOff,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  Trash2,
  Zap,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useTranslation } from "react-i18next";
import { confirm } from "@/components/ui/confirm";
import PluginPromptPackSettingsSection from "@/components/settings/PluginPromptPackSettingsSection";
import McpSettings from "@/components/settings/McpSettings";
import {
  aiProfiles,
  emitAIProfilesChanged,
  type AIModelOption,
  type AIProfile,
  type AIProfileDraft,
} from "@/lib/aiProfiles";

interface ProviderPreset {
  id: string;
  nameKey: string;
  descKey: string;
  url: string;
  defaultModel: string;
  needsKey: boolean;
}

// nameKey/descKey 为 securitySettingsUi 命名空间下的 i18n key，由渲染处 t() 取译文
export const PROVIDER_PRESETS: ProviderPreset[] = [
  { id: "qwen", nameKey: "providerQwenName", descKey: "providerQwenDesc", url: "https://dashscope.aliyuncs.com/compatible-mode/v1", defaultModel: "qwen-plus", needsKey: true },
  { id: "openai", nameKey: "providerOpenaiName", descKey: "providerOpenaiDesc", url: "https://api.openai.com/v1", defaultModel: "gpt-4o-mini", needsKey: true },
  { id: "gemini", nameKey: "providerGeminiName", descKey: "providerGeminiDesc", url: "https://generativelanguage.googleapis.com/v1beta/openai", defaultModel: "gemini-2.0-flash", needsKey: true },
  { id: "deepseek", nameKey: "providerDeepseekName", descKey: "providerDeepseekDesc", url: "https://api.deepseek.com/v1", defaultModel: "deepseek-chat", needsKey: true },
  { id: "doubao", nameKey: "providerDoubaoName", descKey: "providerDoubaoDesc", url: "https://ark.cn-beijing.volces.com/api/v3", defaultModel: "doubao-1.5-pro-32k", needsKey: true },
  { id: "lmstudio", nameKey: "providerLmstudioName", descKey: "providerLmstudioDesc", url: "http://127.0.0.1:1234/v1", defaultModel: "", needsKey: false },
  { id: "ollama", nameKey: "providerOllamaName", descKey: "providerOllamaDesc", url: "http://localhost:11434/v1", defaultModel: "qwen2.5:7b", needsKey: false },
  { id: "custom", nameKey: "providerCustomName", descKey: "providerCustomDesc", url: "", defaultModel: "", needsKey: true },
];

const EMPTY_DRAFT: AIProfileDraft = {
  name: "",
  provider: "openai",
  apiUrl: "https://api.openai.com/v1",
  apiKey: "",
  model: "gpt-4o-mini",
};

const FIELD_CLASS = "w-full rounded-[8px] border border-app-border bg-app-bg px-2.5 py-1.5 text-[11.5px] text-tx-primary outline-none transition-colors placeholder:text-tx-tertiary focus:border-accent-primary/50 focus:ring-2 focus:ring-accent-primary/30";

// 文案统一走 securitySettingsUi 命名空间下的 i18n key，由组件内 t() 取译文
const COPY_KEYS = {
  title: "aiProfilesTitle",
  description: "aiProfilesDescription",
  profiles: "aiProfilesSaved",
  newProfile: "aiProfilesNew",
  profileName: "aiProfilesName",
  provider: "aiProfilesProvider",
  apiUrl: "aiProfilesApiUrl",
  apiKey: "aiProfilesApiKey",
  model: "aiProfilesModel",
  active: "aiProfilesActive",
  activate: "aiProfilesActivate",
  save: "aiProfilesSave",
  test: "aiProfilesSaveTest",
  delete: "common.delete",
  autoModels: "aiProfilesAutoModels",
  fetching: "aiProfilesFetching",
  fetchModels: "aiProfilesFetchModels",
  noModels: "aiProfilesNoModels",
  saved: "aiProfilesSavedMsg",
  activated: "aiProfilesActivatedMsg",
  testSuccess: "aiProfilesTestSuccess",
  deleteConfirm: "aiProfilesDeleteConfirm",
  atLeastOne: "aiProfilesAtLeastOne",
  loadFailed: "aiProfilesLoadFailed",
  nameRequired: "aiProfilesNameRequired",
  keyConfigured: "aiProfilesKeyConfigured",
  customModel: "aiProfilesCustomModel",
} as const;

function profileToDraft(profile: AIProfile): AIProfileDraft {
  return {
    name: profile.name,
    provider: profile.provider,
    apiUrl: profile.apiUrl,
    apiKey: profile.apiKey,
    model: profile.model,
  };
}

export default function AISettingsPanel() {
  const { t } = useTranslation();
  const copy = useMemo(() => {
    const out = {} as Record<keyof typeof COPY_KEYS, string>;
    (Object.keys(COPY_KEYS) as Array<keyof typeof COPY_KEYS>).forEach((key) => {
      const raw = COPY_KEYS[key];
      // 已带命名空间（如 common.delete）的原样使用，裸 key 默认挂 securitySettingsUi
      out[key] = raw.includes(".") ? t(raw) : t(`securitySettingsUi.${raw}`);
    });
    return out;
  }, [t]);
  const [profiles, setProfiles] = useState<AIProfile[]>([]);
  const [activeProfileId, setActiveProfileId] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<AIProfileDraft>(EMPTY_DRAFT);
  const [models, setModels] = useState<AIModelOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [activating, setActivating] = useState(false);
  const [loadingModels, setLoadingModels] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const [modelOpen, setModelOpen] = useState(false);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [modelError, setModelError] = useState("");
  const discoverySeq = useRef(0);

  const selectedProfile = profiles.find((profile) => profile.id === selectedId) || null;
  const preset = PROVIDER_PRESETS.find((item) => item.id === draft.provider) || PROVIDER_PRESETS[PROVIDER_PRESETS.length - 1];
  const needsKey = preset.needsKey;

  const loadProfiles = useCallback(async (preferredId?: string) => {
    setLoading(true);
    try {
      const result = await aiProfiles.list();
      setProfiles(result.profiles);
      setActiveProfileId(result.activeProfileId);
      const target = result.profiles.find((item) => item.id === preferredId)
        || result.profiles.find((item) => item.id === result.activeProfileId)
        || result.profiles[0];
      if (target) {
        setSelectedId(target.id);
        setDraft(profileToDraft(target));
      }
    } catch (error) {
      setMessage({ type: "error", text: (error as Error)?.message || copy.loadFailed });
    } finally {
      setLoading(false);
    }
  }, [copy.loadFailed]);

  useEffect(() => { void loadProfiles(); }, [loadProfiles]);

  const discoverModels = useCallback(async (silent = false) => {
    const seq = ++discoverySeq.current;
    if (!draft.apiUrl.trim()) {
      setModels([]);
      setModelError("");
      return;
    }
    if (needsKey && !draft.apiKey.trim() && !selectedProfile?.apiKeySet) {
      setModels([]);
      setModelError("");
      return;
    }

    setLoadingModels(true);
    if (!silent) setModelError("");
    try {
      const result = await aiProfiles.discoverModels(draft, selectedId || undefined);
      if (seq !== discoverySeq.current) return;
      setModels(result.models);
      setModelError(result.models.length === 0 ? copy.noModels : "");
      if (result.models.length > 0 && !draft.model) {
        setDraft((current) => ({ ...current, model: result.models[0].id }));
      }
    } catch (error) {
      if (seq !== discoverySeq.current) return;
      setModels([]);
      setModelError((error as Error)?.message || copy.noModels);
    } finally {
      if (seq === discoverySeq.current) setLoadingModels(false);
    }
  }, [copy.noModels, draft, needsKey, selectedId, selectedProfile?.apiKeySet]);

  useEffect(() => {
    const timer = window.setTimeout(() => void discoverModels(true), 700);
    return () => window.clearTimeout(timer);
  }, [draft.provider, draft.apiUrl, draft.apiKey, selectedId]); // eslint-disable-line react-hooks/exhaustive-deps

  const selectProfile = (profile: AIProfile) => {
    setSelectedId(profile.id);
    setDraft(profileToDraft(profile));
    setModels([]);
    setModelError("");
    setMessage(null);
    setModelOpen(false);
  };

  const startNew = () => {
    setSelectedId(null);
    setDraft({ ...EMPTY_DRAFT, name: profiles.length ? `AI ${profiles.length + 1}` : t("securitySettingsUi.aiProfilesDefaultName") });
    setModels([]);
    setModelError("");
    setMessage(null);
  };

  const changeProvider = (providerId: string) => {
    const next = PROVIDER_PRESETS.find((item) => item.id === providerId);
    if (!next) return;
    setDraft((current) => ({
      ...current,
      provider: providerId,
      apiUrl: next.url,
      apiKey: "",
      model: next.defaultModel,
    }));
    setModels([]);
    setModelError("");
  };

  const persistDraft = useCallback(async (activateNew = true) => {
    if (!draft.name.trim()) throw new Error(copy.nameRequired);
    return selectedId
      ? aiProfiles.update(selectedId, draft)
      : aiProfiles.create(draft, activateNew);
  }, [copy.nameRequired, draft, selectedId]);

  const saveProfile = async () => {
    setSaving(true);
    setMessage(null);
    try {
      const result = await persistDraft(true);
      await loadProfiles(result.profile.id);
      emitAIProfilesChanged(result.activeProfileId);
      setMessage({ type: "success", text: copy.saved });
    } catch (error) {
      setMessage({ type: "error", text: (error as Error)?.message || copy.loadFailed });
    } finally {
      setSaving(false);
    }
  };

  const testConnection = async () => {
    setTesting(true);
    setMessage(null);
    try {
      const saved = await persistDraft(true);
      let nextActiveId = saved.activeProfileId;
      if (saved.profile.id !== saved.activeProfileId) {
        const activated = await aiProfiles.activate(saved.profile.id);
        nextActiveId = activated.activeProfileId;
      }
      const result = await aiProfiles.test(saved.profile.id);
      await loadProfiles(saved.profile.id);
      emitAIProfilesChanged(nextActiveId);
      setMessage({
        type: result.success ? "success" : "error",
        text: result.message || result.error || (result.success ? copy.testSuccess : copy.loadFailed),
      });
    } catch (error) {
      setMessage({ type: "error", text: (error as Error)?.message || copy.loadFailed });
    } finally {
      setTesting(false);
    }
  };

  const activateProfile = async () => {
    if (!selectedId || selectedId === activeProfileId) return;
    setActivating(true);
    setMessage(null);
    try {
      const result = await aiProfiles.activate(selectedId);
      setActiveProfileId(result.activeProfileId);
      emitAIProfilesChanged(result.activeProfileId);
      setMessage({ type: "success", text: copy.activated });
    } catch (error) {
      setMessage({ type: "error", text: (error as Error)?.message || copy.loadFailed });
    } finally {
      setActivating(false);
    }
  };

  const deleteProfile = async () => {
    if (!selectedId) return;
    if (profiles.length <= 1) {
      setMessage({ type: "error", text: copy.atLeastOne });
      return;
    }
    const ok = await confirm({ title: copy.deleteConfirm, confirmText: copy.delete, danger: true });
    if (!ok) return;
    setSaving(true);
    try {
      const result = await aiProfiles.remove(selectedId);
      await loadProfiles(result.activeProfileId);
      emitAIProfilesChanged(result.activeProfileId);
    } catch (error) {
      setMessage({ type: "error", text: (error as Error)?.message || copy.loadFailed });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <div className="flex min-h-[320px] items-center justify-center text-tx-tertiary"><Loader2 className="animate-spin" size={22} /></div>;
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2.5">
        <div className="flex h-8 w-8 items-center justify-center rounded-[10px] border border-app-border bg-accent-primary/10 text-accent-primary">
          <Bot size={16} />
        </div>
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-tx-primary">{copy.title}</h3>
          <p className="mt-0.5 text-[11px] text-tx-tertiary">{copy.description}</p>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[220px_minmax(0,1fr)]">
        <aside className="rounded-[10px] border border-app-border bg-app-surface/60 p-2">
          <div className="mb-2 flex items-center justify-between px-1">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-tx-tertiary">{copy.profiles}</span>
            <button type="button" onClick={startNew} className="rounded-[6px] p-1.5 text-tx-tertiary transition-colors hover:bg-app-hover hover:text-accent-primary" title={copy.newProfile}>
              <Plus size={14} />
            </button>
          </div>
          <div className="max-h-[430px] space-y-1 overflow-auto">
            {profiles.map((profile) => {
              const active = profile.id === activeProfileId;
              const selected = profile.id === selectedId;
              return (
                <button
                  key={profile.id}
                  type="button"
                  onClick={() => selectProfile(profile)}
                  className={cn(
                    "w-full rounded-[8px] border px-2.5 py-2 text-left transition-colors",
                    selected
                      ? "border-accent-primary/30 bg-accent-primary/10"
                      : "border-transparent hover:bg-app-hover",
                  )}
                >
                  <div className="flex items-center gap-2">
                    <span className={cn("min-w-0 flex-1 truncate text-[11.5px] font-medium", selected ? "text-accent-primary" : "text-tx-primary")}>{profile.name}</span>
                    {active && <CheckCircle2 size={13} className="shrink-0 text-accent-primary" />}
                  </div>
                  <div className="mt-0.5 truncate text-[10px] text-tx-tertiary">{profile.model || profile.provider}</div>
                </button>
              );
            })}
            {selectedId === null && (
              <div className="rounded-[8px] border border-dashed border-accent-primary/40 bg-accent-primary/5 px-2.5 py-2 text-[11.5px] font-medium text-accent-primary">
                {copy.newProfile}
              </div>
            )}
          </div>
        </aside>

        <section className="space-y-4 rounded-[10px] border border-app-border bg-app-surface p-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1.5">
              <span className="text-[11px] font-medium text-tx-tertiary">{copy.profileName}</span>
              <input value={draft.name} onChange={(event) => setDraft((current) => ({ ...current, name: event.target.value }))} className={FIELD_CLASS} />
            </label>
            <label className="space-y-1.5">
              <span className="text-[11px] font-medium text-tx-tertiary">{copy.provider}</span>
              <div className="relative">
                <select value={draft.provider} onChange={(event) => changeProvider(event.target.value)} className={cn(FIELD_CLASS, "appearance-none pr-8")}>
                  {PROVIDER_PRESETS.map((item) => <option key={item.id} value={item.id}>{t(`securitySettingsUi.${item.nameKey}`)}</option>)}
                </select>
                <ChevronDown size={14} className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-tx-tertiary" />
              </div>
            </label>
          </div>

          <div className="flex items-center gap-2.5 rounded-[8px] border border-app-border bg-app-hover/50 px-2.5 py-2">
            <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] bg-accent-primary/10 text-accent-primary"><Zap size={13} /></div>
            <div className="min-w-0">
              <div className="text-[11.5px] font-medium text-tx-primary">{t(`securitySettingsUi.${preset.nameKey}`)}</div>
              <div className="truncate text-[10px] text-tx-tertiary">{t(`securitySettingsUi.${preset.descKey}`)}</div>
            </div>
            {selectedId === activeProfileId && selectedId !== null && (
              <span className="ml-auto shrink-0 rounded-full border border-accent-primary/30 bg-accent-primary/10 px-2 py-0.5 text-[10px] font-medium text-accent-primary">{copy.active}</span>
            )}
          </div>

          <label className="block space-y-1.5">
            <span className="text-[11px] font-medium text-tx-tertiary">{copy.apiUrl}</span>
            <input value={draft.apiUrl} onChange={(event) => setDraft((current) => ({ ...current, apiUrl: event.target.value }))} placeholder="https://api.example.com/v1" className={FIELD_CLASS} />
          </label>

          {needsKey && (
            <label className="block space-y-1.5">
              <span className="text-[11px] font-medium text-tx-tertiary">{copy.apiKey}</span>
              <div className="relative">
                <input type={showKey ? "text" : "password"} value={draft.apiKey} onChange={(event) => setDraft((current) => ({ ...current, apiKey: event.target.value }))} placeholder={selectedProfile?.apiKeySet ? copy.keyConfigured : "sk-..."} className={cn(FIELD_CLASS, "pr-9")} />
                <button type="button" onClick={() => setShowKey((value) => !value)} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-[6px] p-1 text-tx-tertiary transition-colors hover:bg-app-hover hover:text-tx-secondary">
                  {showKey ? <EyeOff size={14} /> : <Eye size={14} />}
                </button>
              </div>
            </label>
          )}

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-tx-tertiary">{copy.model}</span>
              <button type="button" onClick={() => void discoverModels(false)} disabled={loadingModels || !draft.apiUrl} className="inline-flex items-center gap-1 rounded-[6px] px-1 py-0.5 text-[10px] text-accent-primary transition-colors hover:bg-accent-primary/5 disabled:opacity-40">
                {loadingModels ? <Loader2 size={11} className="animate-spin" /> : <RefreshCw size={11} />}
                {copy.fetchModels}
              </button>
            </div>
            <div className="relative">
              <input value={draft.model} onChange={(event) => setDraft((current) => ({ ...current, model: event.target.value }))} onFocus={() => models.length > 0 && setModelOpen(true)} placeholder={preset.defaultModel || copy.customModel} className={cn(FIELD_CLASS, "pr-9")} />
              {models.length > 0 && <button type="button" onClick={() => setModelOpen((value) => !value)} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-[6px] p-1 text-tx-tertiary hover:bg-app-hover"><ChevronDown size={14} /></button>}
              {modelOpen && models.length > 0 && (
                <>
                  <button type="button" aria-label="close" className="fixed inset-0 z-40 cursor-default" onClick={() => setModelOpen(false)} />
                  <div className="absolute z-50 mt-1 max-h-60 w-full overflow-auto rounded-[8px] border border-app-border bg-app-elevated py-1 shadow-lg shadow-black/10">
                    {models.map((model) => (
                      <button key={model.id} type="button" onClick={() => { setDraft((current) => ({ ...current, model: model.id })); setModelOpen(false); }} className="flex w-full items-center justify-between px-2.5 py-1.5 text-left text-[11.5px] text-tx-secondary transition-colors hover:bg-accent-primary/5 hover:text-accent-primary">
                        <span className="truncate">{model.name}</span>
                        {draft.model === model.id && <Check size={13} className="shrink-0" />}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
            <div className="min-h-4 text-[10px]">
              {loadingModels ? <span className="text-tx-tertiary">{copy.fetching}</span>
                : modelError ? <span className="text-amber-600 dark:text-amber-400">{modelError}</span>
                : <span className="text-tx-tertiary">{copy.autoModels}</span>}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 border-t border-app-border pt-3.5">
            <button type="button" onClick={() => void saveProfile()} disabled={saving || testing} className="inline-flex items-center gap-1.5 rounded-[6px] bg-accent-primary px-3 py-1.5 text-[11.5px] font-medium text-white transition-colors hover:bg-accent-primary/90 disabled:opacity-50">
              {saving ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />}
              {copy.save}
            </button>
            <button type="button" onClick={() => void testConnection()} disabled={testing || saving || !draft.apiUrl} className="inline-flex items-center gap-1.5 rounded-[6px] border border-app-border px-3 py-1.5 text-[11.5px] font-medium text-tx-secondary transition-colors hover:border-accent-primary/30 hover:bg-accent-primary/5 hover:text-accent-primary disabled:opacity-50">
              {testing ? <Loader2 size={13} className="animate-spin" /> : <Bot size={13} />}
              {copy.test}
            </button>
            {selectedId && selectedId !== activeProfileId && (
              <button type="button" onClick={() => void activateProfile()} disabled={activating || testing} className="inline-flex items-center gap-1.5 rounded-[6px] border border-app-border px-3 py-1.5 text-[11.5px] font-medium text-tx-secondary transition-colors hover:border-accent-primary/30 hover:bg-accent-primary/5 hover:text-accent-primary disabled:opacity-50">
                {activating ? <Loader2 size={13} className="animate-spin" /> : <CheckCircle2 size={13} />}
                {copy.activate}
              </button>
            )}
            {selectedId && (
              <button type="button" onClick={() => void deleteProfile()} disabled={saving || testing} className="inline-flex items-center gap-1.5 rounded-[6px] border border-transparent px-2.5 py-1.5 text-[11.5px] font-medium text-tx-tertiary transition-colors hover:border-red-500/30 hover:bg-red-500/10 hover:text-red-500 disabled:opacity-50">
                <Trash2 size={13} />
                {copy.delete}
              </button>
            )}
            {message && (
              <span className={cn("ml-auto inline-flex items-center gap-1 text-[11px]", message.type === "success" ? "text-tx-secondary" : "text-red-500")}>
                {message.type === "success" ? <CheckCircle2 size={13} /> : <AlertCircle size={13} />}
                {message.text}
              </span>
            )}
          </div>
        </section>
      </div>
      {/* MCP 与 AI 配置同属「对外能力」：一边是模型服务的入站配置，一边是把知识库
          暴露给外部 AI 客户端的出站通道，放在同一面板里避免在两处来回切。 */}
      <McpSettings />
      <PluginPromptPackSettingsSection />
    </div>
  );
}
