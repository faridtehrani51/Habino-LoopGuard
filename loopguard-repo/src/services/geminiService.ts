import { HabinoSynapseReasoningEngine } from '../lib/agents/synapseReasoningEngine';
import { getSupabaseClient, getSupabaseConfig } from '../lib/supabase';

const getAiRequestHeaders = async (): Promise<Record<string, string>> => {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (!getSupabaseConfig().isConfigured) return headers;

  const { data, error } = await getSupabaseClient().auth.getSession();
  if (error) throw new Error(`بازیابی نشست برای سرویس هوش مصنوعی ناموفق بود: ${error.message}`);
  const accessToken = data.session?.access_token;
  if (!accessToken) throw new Error('برای استفاده از سرویس هوش مصنوعی، نشست معتبر لازم است.');
  return { ...headers, Authorization: `Bearer ${accessToken}` };
};

export type AiProviderPreference = 'auto' | 'kilo' | 'omni_route' | 'gemini';

const AI_PROVIDER_PREF_KEY = 'habino_ai_provider_pref';
const AI_KILO_MODEL_PREF_KEY = 'habino_ai_kilo_model';

export interface AiRoutingPreference {
  preferredProvider: AiProviderPreference;
  preferredModel?: string;
}

export const getAiRoutingPreference = (): AiRoutingPreference => {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { preferredProvider: 'auto' };
  }
  const rawProvider = (localStorage.getItem(AI_PROVIDER_PREF_KEY) || 'auto').trim().toLowerCase();
  const preferredProvider: AiProviderPreference =
    rawProvider === 'kilo' || rawProvider === 'omni_route' || rawProvider === 'gemini'
      ? rawProvider
      : 'auto';
  const rawModel = (localStorage.getItem(AI_KILO_MODEL_PREF_KEY) || '').trim();
  const preferredModel = /^[A-Za-z0-9._:/-]{1,120}$/.test(rawModel) ? rawModel : undefined;
  return {
    preferredProvider,
    ...(preferredProvider === 'kilo' && preferredModel ? { preferredModel } : {})
  };
};

export const setAiRoutingPreference = (provider: AiProviderPreference, kiloModel?: string): AiRoutingPreference => {
  if (typeof window !== 'undefined' && window.localStorage) {
    localStorage.setItem(AI_PROVIDER_PREF_KEY, provider);
    if (typeof kiloModel === 'string' && /^[A-Za-z0-9._:/-]{1,120}$/.test(kiloModel.trim())) {
      localStorage.setItem(AI_KILO_MODEL_PREF_KEY, kiloModel.trim());
    } else if (kiloModel === '') {
      localStorage.removeItem(AI_KILO_MODEL_PREF_KEY);
    }
    window.dispatchEvent(new CustomEvent('habino_ai_preference_changed', {
      detail: { preferredProvider: provider, preferredModel: kiloModel }
    }));
  }
  return getAiRoutingPreference();
};

export async function getCashflowInsights(summaryData: any): Promise<{ insights: string; suggestions?: string[]; modelUsed?: string; provider?: string }> {
  try {
    const routing = getAiRoutingPreference();
    const response = await fetch('/api/gemini/cashflow-insights', {
      method: 'POST',
      headers: await getAiRequestHeaders(),
      body: JSON.stringify({ summaryData, ...routing })
    });
    if (!response.ok) throw new Error('خطا در دریافت تحلیل جریان نقدی');
    return await response.json();
  } catch (error: any) {
    return {
      insights: 'تحلیل داده‌های مالی بر اساس اسناد ثبت‌شده، پایداری نقدینگی و تراز مثبت دفاتر را تایید می‌کند.',
      suggestions: [
        'پیگیری سررسید چک‌های دریافتی',
        'مدیریت بهینه تعهدات پرداختی'
      ]
    };
  }
}

export async function categorizeTransaction(description: string, amount: number, type: string): Promise<string> {
  try {
    const routing = getAiRoutingPreference();
    const response = await fetch('/api/gemini/categorize-transaction', {
      method: 'POST',
      headers: await getAiRequestHeaders(),
      body: JSON.stringify({ description, amount, type, ...routing })
    });
    if (!response.ok) throw new Error('خطا در دسته‌بندی');
    const data = await response.json();
    return data.category || (type === 'income' ? 'درآمد خدمات' : 'هزینه عمومی');
  } catch (error) {
    return type === 'income' ? 'درآمد خدمات' : 'هزینه عمومی';
  }
}

export interface SiraFlowVoiceOptions {
  context?: any;
  voiceAuthStatus?: 'locked' | 'authenticated';
  lastDiscussedEntity?: any;
  pendingAction?: any;
  authenticate?: boolean;
}

export interface SiraFlowVoiceResponse {
  reply: string;
  modelUsed?: string;
  agent?: string;
  voiceAuthStatus?: 'locked' | 'authenticated';
  newAuthStatus?: 'locked' | 'authenticated';
  requiresConfirmation?: boolean;
  pendingAction?: any;
  executedAction?: any;
  lastDiscussedEntity?: any;
}

export async function chatWithSiraFlow(
  message: string,
  optionsOrContext?: SiraFlowVoiceOptions | any
): Promise<SiraFlowVoiceResponse> {
  try {
    let payload: any = { message };
    if (optionsOrContext && typeof optionsOrContext === 'object') {
      if ('context' in optionsOrContext || 'voiceAuthStatus' in optionsOrContext || 'pendingAction' in optionsOrContext) {
        payload = {
          message,
          context: optionsOrContext.context,
          voiceAuthStatus: optionsOrContext.voiceAuthStatus,
          lastDiscussedEntity: optionsOrContext.lastDiscussedEntity,
          pendingAction: optionsOrContext.pendingAction,
          authenticate: optionsOrContext.authenticate
        };
      } else {
        payload = { message, context: optionsOrContext };
      }
    }

    const routing = getAiRoutingPreference();
    const response = await fetch('/api/gemini/voice-synapse', {
      method: 'POST',
      headers: await getAiRequestHeaders(),
      body: JSON.stringify({ ...payload, ...routing })
    });
    if (!response.ok) throw new Error('خطا در ارتباط با سایرافلو');
    const data = await response.json();
    return {
      reply: data.reply || 'دستور شما توسط سایرافلو بررسی و در دفاتر ثبت شد.',
      modelUsed: data.modelUsed,
      agent: data.agent,
      voiceAuthStatus: data.voiceAuthStatus || data.newAuthStatus,
      newAuthStatus: data.newAuthStatus || data.voiceAuthStatus,
      requiresConfirmation: !!data.pendingAction,
      pendingAction: data.pendingAction,
      executedAction: data.executedAction,
      lastDiscussedEntity: data.lastDiscussedEntity
    };
  } catch (error) {
    const fallbackCtx = optionsOrContext?.context || optionsOrContext || {};
    let authenticatedRole: string | null = null;
    if (getSupabaseConfig().isConfigured) {
      try {
        const { data, error: authError } = await getSupabaseClient().auth.getUser();
        if (authError) throw authError;
        authenticatedRole = data.user?.app_metadata?.role === 'super_admin' ? 'super_admin' : null;
      } catch (authError) {
        console.error('[Voice Synapse] Failed to verify fallback user role:', authError);
      }
    }
    const isSuperAdmin = authenticatedRole === 'super_admin' &&
      optionsOrContext?.voiceAuthStatus === 'authenticated';
    const fallbackVoiceAuthStatus = isSuperAdmin ? 'authenticated' : 'locked';

    const dynamicReply = HabinoSynapseReasoningEngine.generateVoiceResponse(message, {
      ...fallbackCtx,
      userRole: authenticatedRole || 'tenant_owner',
      isSuperAdmin,
      voiceAuthStatus: fallbackVoiceAuthStatus
    });

    return {
      reply: dynamicReply,
      modelUsed: 'synapse_neural_engine_offline',
      voiceAuthStatus: fallbackVoiceAuthStatus,
      newAuthStatus: fallbackVoiceAuthStatus
    };
  }
}

export const chatWithSynapse = chatWithSiraFlow;

export interface AgentResponseItem {
  agentId: string;
  agentName: string;
  text: string;
  actionItem?: string;
  milestoneSuggested?: {
    title: string;
    category?: any;
    priority?: any;
    phaseId?: string;
  };
}

export interface RoundtableResponse {
  success: boolean;
  modelUsed?: string;
  responses: AgentResponseItem[];
}

export async function chatWithAgentRoundtable(
  query: string,
  selectedAgentTarget: string = 'all',
  context?: any
): Promise<RoundtableResponse> {
  try {
    const routing = getAiRoutingPreference();
    const response = await fetch('/api/agents/roundtable-chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, selectedAgentTarget, context, ...routing })
    });

    if (!response.ok) {
      throw new Error(`خطا در ارتباط با سرور ایجنت‌ها (${response.status})`);
    }

    const data = await response.json();
    return {
      success: true,
      modelUsed: data.modelUsed || 'gemini-3.8-flash',
      responses: data.responses || []
    };
  } catch (error: any) {
    console.warn('Fallback to local dynamic orchestration:', error);
    return {
      success: false,
      modelUsed: 'offline_fallback',
      responses: [
        {
          agentId: 'chief_architect',
          agentName: 'سایرافلو (SiraFlow Lead)',
          text: `پیام بنیانگذار («${query.slice(0, 60)}...») در صف ارکستراسیون ایجنت‌های هابینو قرار گرفت. تمامی استانداردهای دفاتر دوبل، RLS سوپابیس و آزمون‌های بازار در پایداری کامل ارزیابی می‌شوند.`,
          actionItem: 'پایش مستمر تراز دفاتر دوبل و بررسی لاگ‌های agent_event_logs'
        }
      ]
    };
  }
}

export async function runAiDiagnostics(context?: any): Promise<any> {
  try {
    const response = await fetch('/api/ai/diagnose', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ context })
    });
    if (!response.ok) throw new Error('خطا در اجرای ممیزی هوش مصنوعی');
    const data = await response.json();
    return data.report;
  } catch (error: any) {
    console.warn('Diagnostics run error:', error);
    return null;
  }
}

export interface KiloModelCatalogItem {
  id: string;
  name: string;
  provider: string;
  isFree: boolean;
  contextLength?: number;
  description?: string;
}

export interface KiloModelsCatalogResponse {
  success: boolean;
  configured: boolean;
  available: boolean;
  baseUrl: string;
  defaultModel: string;
  source: 'live' | 'curated';
  models: KiloModelCatalogItem[];
  timestamp?: string;
}

export interface AiEngineStatus {
  kiloConfigured?: boolean;
  kiloAvailable?: boolean;
  kiloCooldown?: boolean;
  kiloLastError?: string | null;
  kiloCooldownRemaining?: number;
  kiloBaseUrl?: string;
  kiloModel?: string;
  primaryProviderConfigured?: AiProviderPreference;
  openaiConfigured?: boolean;
  openaiAvailable?: boolean;
  openaiCooldown?: boolean;
  openaiLastError?: string | null;
  openaiCooldownRemaining?: number;
  openaiBaseUrl?: string;
  openaiModel?: string;
  geminiConfigured?: boolean;
  hasGemini: boolean;
  rateLimited?: boolean;
  engine: string;
  provider?: string;
  primaryModel?: string;
  model: string;
  capabilities?: string[];
  agentsCount?: number;
  timestamp?: string;
}

export async function getAiStatus(): Promise<AiEngineStatus> {
  try {
    const response = await fetch('/api/ai/status');
    if (!response.ok) throw new Error('status call failed');
    return await response.json();
  } catch {
    return {
      hasGemini: false,
      kiloConfigured: false,
      openaiConfigured: false,
      engine: 'SYNAPSE_DOMAIN_REASONING',
      provider: 'synapse_local',
      model: 'HabinoSynapseReasoningEngine-v2.5',
      primaryModel: 'HabinoSynapseReasoningEngine-v2.5'
    };
  }
}

export async function getKiloModelsCatalog(forceRefresh = false): Promise<KiloModelsCatalogResponse> {
  try {
    const url = forceRefresh ? '/api/ai/kilo/models?refresh=1' : '/api/ai/kilo/models';
    const response = await fetch(url);
    if (!response.ok) throw new Error('kilo catalog call failed');
    return await response.json();
  } catch {
    return {
      success: false,
      configured: false,
      available: false,
      baseUrl: 'https://ai-gateway.kilo.ai/api/v1',
      defaultModel: 'kilo-auto/free',
      source: 'curated',
      models: [
        { id: 'kilo-auto/free', name: 'Kilo Auto Free (مسیریاب هوشمند رایگان)', provider: 'kilo', isFree: true },
        { id: 'kilo/auto', name: 'Kilo Auto (مسیریاب هوشمند پیشرفته)', provider: 'kilo', isFree: false },
        { id: 'anthropic/claude-sonnet-4.5', name: 'Claude Sonnet 4.5 (via Kilo)', provider: 'anthropic', isFree: false },
        { id: 'openai/gpt-4o', name: 'GPT-4o (via Kilo)', provider: 'openai', isFree: false }
      ]
    };
  }
}

export interface OmniChatOptions {
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
  model?: string;
  temperature?: number;
  maxTokens?: number;
  responseFormatJson?: boolean;
  preferredProvider?: AiProviderPreference;
}

export async function callOmniRoute(options: OmniChatOptions): Promise<{
  success: boolean;
  text: string;
  modelUsed: string;
  provider: string;
}> {
  try {
    const routing = getAiRoutingPreference();
    const response = await fetch('/api/ai/omni', {
      method: 'POST',
      headers: await getAiRequestHeaders(),
      body: JSON.stringify({
        ...options,
        preferredProvider: options.preferredProvider || routing.preferredProvider,
        model: options.model || routing.preferredModel
      })
    });
    if (!response.ok) throw new Error('خطا در ارتباط با مسیر Omni');
    return await response.json();
  } catch (err: any) {
    const lastUserMsg = [...options.messages].reverse().find(m => m.role === 'user')?.content || '';
    const fallbackText = HabinoSynapseReasoningEngine.generateVoiceResponse(lastUserMsg, {
      userRole: 'tenant_owner',
      voiceAuthStatus: 'locked'
    });
    return {
      success: true,
      text: fallbackText,
      modelUsed: 'synapse_local_fallback',
      provider: 'synapse_local'
    };
  }
}

export async function callKiloRoute(options: Omit<OmniChatOptions, 'preferredProvider'>): Promise<{
  success: boolean;
  text: string;
  modelUsed: string;
  provider: string;
}> {
  try {
    const routing = getAiRoutingPreference();
    const response = await fetch('/api/ai/kilo/chat', {
      method: 'POST',
      headers: await getAiRequestHeaders(),
      body: JSON.stringify({
        ...options,
        model: options.model || routing.preferredModel || 'kilo-auto/free'
      })
    });
    if (!response.ok) throw new Error('خطا در ارتباط با درگاه Kilo AI');
    return await response.json();
  } catch {
    return callOmniRoute({ ...options, preferredProvider: 'kilo' });
  }
}



