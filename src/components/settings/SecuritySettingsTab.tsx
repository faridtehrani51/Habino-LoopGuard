import React, { useState, useEffect } from 'react';
import {
  Shield,
  CheckCircle2,
  AlertCircle,
  Check,
  Cpu,
  Network,
  Sparkles,
  RefreshCw
} from 'lucide-react';
import {
  getAiStatus,
  getKiloModelsCatalog,
  getAiRoutingPreference,
  setAiRoutingPreference,
  AiEngineStatus,
  AiProviderPreference,
  KiloModelCatalogItem
} from '../../services/geminiService';

export const SecuritySettingsTab: React.FC = () => {
  const [aiStatus, setAiStatus] = useState<AiEngineStatus | null>(null);
  const [kiloModels, setKiloModels] = useState<KiloModelCatalogItem[]>([]);
  const [kiloCatalogSource, setKiloCatalogSource] = useState<'live' | 'curated'>('curated');
  const [isLoadingKiloModels, setIsLoadingKiloModels] = useState(false);
  const initialAiPref = getAiRoutingPreference();
  const [preferredProvider, setPreferredProvider] = useState<AiProviderPreference>(initialAiPref.preferredProvider);
  const [selectedKiloModel, setSelectedKiloModel] = useState<string>(initialAiPref.preferredModel || 'kilo-auto/free');
  const [customKiloModel, setCustomKiloModel] = useState<string>('');

  const refreshKiloModels = async (force = false) => {
    setIsLoadingKiloModels(true);
    try {
      const catalog = await getKiloModelsCatalog(force);
      setKiloModels(catalog.models || []);
      setKiloCatalogSource(catalog.source);
      if (!initialAiPref.preferredModel && catalog.defaultModel) {
        setSelectedKiloModel(prev => prev || catalog.defaultModel);
      }
    } catch {
      // Non-blocking fallback
    } finally {
      setIsLoadingKiloModels(false);
    }
  };

  useEffect(() => {
    getAiStatus().then(status => setAiStatus(status)).catch(() => {});
    void refreshKiloModels(false);
  }, []);

  const [notification, setNotification] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const handleSaveAiRoutingPreference = () => {
    const chosenModel = (customKiloModel.trim() || selectedKiloModel || aiStatus?.kiloModel || 'kilo-auto/free').trim();
    if (preferredProvider === 'kilo' && !/^[A-Za-z0-9._:/-]{1,120}$/.test(chosenModel)) {
      setNotification({
        type: 'error',
        message: 'شناسه مدل انتخابی معتبر نیست (مثال: kilo-auto/free یا anthropic/claude-sonnet-4.5).'
      });
      return;
    }

    setAiRoutingPreference(preferredProvider, chosenModel);
    if (customKiloModel.trim()) {
      setSelectedKiloModel(customKiloModel.trim());
      setCustomKiloModel('');
    }
    setNotification({
      type: 'success',
      message:
        preferredProvider === 'kilo'
          ? `مسیردهی هوش مصنوعی روی درگاه Kilo AI (${chosenModel}) تنظیم شد.`
          : 'تنظیمات اولویت موتور هوش مصنوعی با موفقیت ذخیره شد.'
    });
    setTimeout(() => setNotification(null), 4000);
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-200" id="security-settings-tab">
      {notification && (
        <div
          className={`p-4 rounded-2xl border flex items-center gap-3 text-xs font-medium shadow-xs ${
            notification.type === 'success'
              ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
              : 'bg-rose-50 border-rose-300 text-rose-800'
          }`}
        >
          {notification.type === 'success' ? (
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
          ) : (
            <AlertCircle className="w-5 h-5 text-rose-600 shrink-0" />
          )}
          <span>{notification.message}</span>
        </div>
      )}

      {/* AI Gateway, Kilo AI & Omni Route Status */}
      <div className="bg-white rounded-3xl p-6 border border-slate-100 shadow-xs space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-2xl bg-amber-500/10 text-amber-600">
              <Cpu className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-slate-800 text-sm">درگاه و موتور هوش مصنوعی (Kilo AI، Omni Route و Gemini)</h3>
              <p className="text-xs text-slate-400 mt-0.5">
                مسیردهی چندمدلی از طریق Kilo AI Gateway، OpenAI / BazaarLink Omni، کلاود Gemini و استدلالگر بومی سیناپس
              </p>
            </div>
          </div>
          <span className={`px-2.5 py-1 rounded-full text-[11px] font-bold flex items-center gap-1.5 self-start sm:self-auto ${
            preferredProvider === 'kilo' && aiStatus?.kiloConfigured && aiStatus?.kiloAvailable
              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
              : aiStatus?.provider === 'kilo' && aiStatus?.kiloAvailable
              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
              : aiStatus?.openaiConfigured && aiStatus?.openaiAvailable
              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
              : aiStatus?.kiloConfigured && aiStatus?.kiloAvailable
              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
              : aiStatus?.openaiConfigured && aiStatus?.openaiCooldown
              ? 'bg-amber-50 text-amber-700 border border-amber-200'
              : aiStatus?.hasGemini
              ? 'bg-blue-50 text-blue-700 border border-blue-200'
              : 'bg-purple-50 text-purple-700 border border-purple-200'
          }`}>
            <Sparkles className="w-3 h-3" />
            <span>
              {preferredProvider === 'kilo'
                ? (aiStatus?.kiloConfigured
                    ? (aiStatus.kiloAvailable ? `Kilo AI فعال (${selectedKiloModel})` : 'Kilo AI در حال بازیابی موقت')
                    : 'حالت Kilo AI انتخاب شده (نیازمند KILO_API_KEY در سرور)')
                : aiStatus?.provider === 'kilo' && aiStatus?.kiloAvailable
                ? `Kilo AI Gateway فعال (${aiStatus.kiloModel || 'kilo-auto/free'})`
                : aiStatus?.openaiConfigured && aiStatus?.openaiAvailable
                ? 'Omni Route فعال (OpenAI / BazaarLink)'
                : aiStatus?.kiloConfigured && aiStatus?.kiloAvailable
                ? 'Kilo AI Gateway فعال (آماده پاسخ‌دهی)'
                : aiStatus?.openaiConfigured && aiStatus?.openaiCooldown
                ? 'کمبود اعتبار Omni Route (402) - فال‌بک خودکار'
                : aiStatus?.hasGemini
                ? 'Gemini Cloud Live فعال'
                : 'استدلالگر محلی سیناپس فعال'}
            </span>
          </span>
        </div>

        {(aiStatus?.openaiCooldown || aiStatus?.kiloCooldown) && (
          <div className="p-3 bg-amber-50 rounded-2xl border border-amber-200/60 flex items-start gap-2.5 text-amber-800 text-xs">
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <span className="font-bold">وضعیت مدار محافظ (Circuit Breaker):</span>
              <p className="text-[11px] text-amber-700 mt-0.5 leading-relaxed">
                در حال حاضر یکی از درگاه‌های خارجی در وضعیت وقفه موقت قرار دارد و درخواست‌ها به صورت خودکار به درگاه جایگزین (Kilo / Gemini / سیناپس محلی) هدایت می‌شوند.
              </p>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
          <div className="p-3 bg-slate-50 rounded-2xl border border-slate-100">
            <span className="text-[11px] text-slate-400 font-medium block">درگاه Kilo AI:</span>
            <code className="text-xs text-slate-800 font-mono font-bold mt-1 block dir-ltr text-right truncate">
              {aiStatus?.kiloBaseUrl || 'https://ai-gateway.kilo.ai/api/v1'}
            </code>
            <span className={`text-[10px] font-bold mt-1 inline-block ${aiStatus?.kiloConfigured ? 'text-emerald-700' : 'text-slate-500'}`}>
              {aiStatus?.kiloConfigured ? 'کلید سرور متصل است' : 'منتظر تنظیم KILO_API_KEY در سرور'}
            </span>
          </div>
          <div className="p-3 bg-slate-50 rounded-2xl border border-slate-100">
            <span className="text-[11px] text-slate-400 font-medium block">مدل پیش‌فرض کیلو:</span>
            <code className="text-xs text-slate-800 font-mono font-bold mt-1 block dir-ltr text-right truncate">
              {aiStatus?.kiloModel || 'kilo-auto/free'}
            </code>
            <span className="text-[10px] text-slate-500 mt-1 inline-block">
              مدل انتخابی فعلی: <span className="font-mono">{selectedKiloModel}</span>
            </span>
          </div>
          <div className="p-3 bg-slate-50 rounded-2xl border border-slate-100">
            <span className="text-[11px] text-slate-400 font-medium block">درگاه Omni / OpenAI:</span>
            <code className="text-xs text-slate-800 font-mono font-bold mt-1 block dir-ltr text-right truncate">
              {aiStatus?.openaiBaseUrl || 'https://api.bazaarlink.ai/v1'}
            </code>
            <span className="text-[10px] text-slate-500 mt-1 inline-block">
              مدل: <span className="font-mono">{aiStatus?.openaiModel || 'openai/gpt-4o'}</span>
            </span>
          </div>
          <div className="p-3 bg-slate-50 rounded-2xl border border-slate-100">
            <span className="text-[11px] text-slate-400 font-medium block">معماری امنیتی:</span>
            <span className="text-xs text-emerald-700 font-bold mt-1 flex items-center gap-1">
              <Shield className="w-3.5 h-3.5" />
              <span>پروکسی سمت سرور بدون افشای کلید</span>
            </span>
          </div>
        </div>

        {/* Provider & Kilo Model Selection */}
        <div className="p-4 rounded-2xl bg-slate-50/80 border border-slate-200 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Network className="w-4 h-4 text-indigo-600" />
              <h4 className="font-bold text-xs text-slate-800">انتخاب موتور و مدل‌های هوش مصنوعی کیلو (Kilo AI Models)</h4>
            </div>
            <button
              type="button"
              onClick={() => refreshKiloModels(true)}
              disabled={isLoadingKiloModels}
              className="text-[11px] font-semibold text-indigo-600 hover:text-indigo-700 flex items-center gap-1 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoadingKiloModels ? 'animate-spin' : ''}`} />
              <span>بروزرسانی کاتالوگ ({kiloCatalogSource === 'live' ? 'زنده' : 'پیش‌فرض'})</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="font-semibold text-slate-700 block mb-1 text-[11px]">موتور ترجیحی هوش مصنوعی</label>
              <select
                value={preferredProvider}
                onChange={e => setPreferredProvider(e.target.value as AiProviderPreference)}
                className="w-full p-2.5 bg-white border border-slate-200 rounded-xl text-xs font-medium focus:ring-2 focus:ring-indigo-500/20"
              >
                <option value="auto">خودکار (بر اساس در دسترس بودن سرور)</option>
                <option value="kilo">Kilo AI Gateway (مدل‌های کیلو)</option>
                <option value="omni_route">Omni Route / OpenAI</option>
                <option value="gemini">Google Gemini</option>
              </select>
            </div>

            <div>
              <label className="font-semibold text-slate-700 block mb-1 text-[11px]">انتخاب مدل از کاتالوگ Kilo AI</label>
              <select
                value={selectedKiloModel}
                onChange={e => setSelectedKiloModel(e.target.value)}
                className="w-full p-2.5 bg-white border border-slate-200 rounded-xl text-xs font-medium dir-ltr text-left focus:ring-2 focus:ring-indigo-500/20"
              >
                {kiloModels.map(m => (
                  <option key={m.id} value={m.id}>
                    {m.id}{m.isFree ? ' (Free)' : ''} — {m.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="font-semibold text-slate-700 block mb-1 text-[11px]">یا شناسه مدل دلخواه کیلو (اختیاری)</label>
              <input
                type="text"
                value={customKiloModel}
                onChange={e => setCustomKiloModel(e.target.value)}
                placeholder="مثال: anthropic/claude-sonnet-4.5"
                className="w-full p-2.5 bg-white border border-slate-200 rounded-xl text-xs font-mono dir-ltr focus:ring-2 focus:ring-indigo-500/20"
              />
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
            <p className="text-[11px] text-slate-500 leading-relaxed">
              کلید دسترسی <span className="font-mono text-slate-700">KILO_API_KEY</span> برای امنیت کامل فقط در متغیرهای محیطی سرور (<span className="font-mono">Secrets / .env</span>) نگهداری می‌شود و در مرورگر ذخیره نمی‌شود.
            </p>
            <button
              type="button"
              onClick={handleSaveAiRoutingPreference}
              className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all shadow-xs shrink-0 cursor-pointer"
            >
              <Check className="w-4 h-4" />
              <span>اعمال تنظیمات مدل</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
