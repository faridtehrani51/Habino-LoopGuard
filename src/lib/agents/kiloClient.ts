/**
 * Habino AI - Kilo AI Gateway Client
 * انطباق کامل با درگاه OpenAI-compatible سرویس Kilo AI
 * پیش‌فرض Base URL: https://ai-gateway.kilo.ai/api/v1
 * پیش‌فرض مدل: kilo-auto/free
 */

import OpenAI from 'openai';

export interface KiloModelInfo {
  id: string;
  name: string;
  provider: string;
  isFree: boolean;
  contextLength?: number;
  description?: string;
}

export const DEFAULT_KILO_BASE_URL = 'https://ai-gateway.kilo.ai/api/v1';
export const DEFAULT_KILO_MODEL = 'kilo-auto/free';

export const CURATED_KILO_MODELS: KiloModelInfo[] = [
  {
    id: 'kilo-auto/free',
    name: 'Kilo Auto Free (مسیریاب هوشمند رایگان)',
    provider: 'kilo',
    isFree: true,
    contextLength: 256000,
    description: 'انتخاب خودکار بهترین مدل رایگان فعال روی درگاه کیلو'
  },
  {
    id: 'kilo/auto',
    name: 'Kilo Auto (مسیریاب هوشمند پیشرفته)',
    provider: 'kilo',
    isFree: false,
    contextLength: 256000,
    description: 'مسیریابی هوشمند بین مدل‌های برتر متناسب با پیچیدگی درخواست'
  },
  {
    id: 'anthropic/claude-sonnet-4.5',
    name: 'Claude Sonnet 4.5 (via Kilo)',
    provider: 'anthropic',
    isFree: false,
    contextLength: 200000,
    description: 'دقت تحلیلی بالا برای گزارش‌های مالی، کد و استدلال پیچیده'
  },
  {
    id: 'openai/gpt-4o',
    name: 'GPT-4o (via Kilo)',
    provider: 'openai',
    isFree: false,
    contextLength: 128000,
    description: 'مدل چندمنظوره سریع و دقیق با پشتیبانی قوی از زبان فارسی'
  },
  {
    id: 'google/gemini-2.5-pro',
    name: 'Gemini 2.5 Pro (via Kilo)',
    provider: 'google',
    isFree: false,
    contextLength: 1000000,
    description: 'پنجره متنی بسیار بزرگ برای تحلیل دفتر کل و اسناد حجیم'
  },
  {
    id: 'google/gemini-2.5-flash',
    name: 'Gemini 2.5 Flash (via Kilo)',
    provider: 'google',
    isFree: false,
    contextLength: 1000000,
    description: 'پاسخ‌دهی سریع و کم‌هزینه برای چت صوتی و دسته‌بندی تراکنش‌ها'
  },
  {
    id: 'deepseek/deepseek-chat',
    name: 'DeepSeek V3 (via Kilo)',
    provider: 'deepseek',
    isFree: false,
    contextLength: 128000,
    description: 'استدلال ریاضی و حسابداری با هزینه اقتصادی'
  },
  {
    id: 'qwen/qwen3-coder',
    name: 'Qwen3 Coder (via Kilo)',
    provider: 'qwen',
    isFree: false,
    contextLength: 256000,
    description: 'بهینه برای تحلیل ساختاریافته JSON و عیب‌یابی فنی'
  }
];

let kiloClientInstance: OpenAI | null = null;
let lastUsedKiloKey = '';
let lastUsedKiloBaseUrl = '';
let kiloCooldownUntil = 0;
let kiloLastErrorReason: 'insufficient_credits' | 'rate_limit' | 'auth_error' | 'network_error' | null = null;

let cachedKiloCatalog: { models: KiloModelInfo[]; fetchedAt: number; source: 'live' | 'curated' } | null = null;
const KILO_CATALOG_TTL_MS = 10 * 60 * 1000;

export function isValidKiloModelId(model: unknown): model is string {
  return typeof model === 'string' && /^[A-Za-z0-9._:/-]{1,120}$/.test(model.trim());
}

function isSafeGatewayUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function getKiloApiKey(): string {
  return (
    process.env.KILO_API_KEY ||
    process.env.KILOCODE_API_KEY ||
    process.env.KILO_GATEWAY_API_KEY ||
    ''
  ).trim();
}

export function getKiloBaseUrl(): string {
  const raw = (
    process.env.KILO_BASE_URL ||
    process.env.KILO_AI_GATEWAY_URL ||
    DEFAULT_KILO_BASE_URL
  ).trim();
  const normalized = raw.replace(/\/+$/, '');
  if (!normalized || normalized.includes(' ') || normalized.startsWith('#') || !isSafeGatewayUrl(normalized)) {
    return DEFAULT_KILO_BASE_URL;
  }
  return normalized;
}

export function getKiloDefaultModel(): string {
  const raw = (process.env.KILO_MODEL || DEFAULT_KILO_MODEL).trim();
  return isValidKiloModelId(raw) ? raw : DEFAULT_KILO_MODEL;
}

export function isKiloConfigured(): boolean {
  return Boolean(getKiloApiKey());
}

export function isKiloAvailable(): boolean {
  if (!isKiloConfigured()) return false;
  return Date.now() >= kiloCooldownUntil;
}

export function getKiloAccountStatus(): {
  isConfigured: boolean;
  isAvailable: boolean;
  cooldownActive: boolean;
  cooldownRemainingSeconds: number;
  lastErrorReason: 'insufficient_credits' | 'rate_limit' | 'auth_error' | 'network_error' | null;
} {
  const isConfigured = isKiloConfigured();
  const now = Date.now();
  const cooldownRemainingSeconds = Math.max(0, Math.ceil((kiloCooldownUntil - now) / 1000));
  return {
    isConfigured,
    isAvailable: isConfigured && cooldownRemainingSeconds === 0,
    cooldownActive: cooldownRemainingSeconds > 0,
    cooldownRemainingSeconds,
    lastErrorReason: kiloLastErrorReason
  };
}

export function getKiloClient(): OpenAI | null {
  const apiKey = getKiloApiKey();
  const baseURL = getKiloBaseUrl();

  if (!apiKey) {
    return null;
  }

  if (!kiloClientInstance || apiKey !== lastUsedKiloKey || baseURL !== lastUsedKiloBaseUrl) {
    lastUsedKiloKey = apiKey;
    lastUsedKiloBaseUrl = baseURL;
    kiloClientInstance = new OpenAI({
      apiKey,
      baseURL,
      timeout: 30000,
      maxRetries: 1,
      defaultHeaders: {
        'X-Title': 'Habino Accounting'
      }
    });
  }

  return kiloClientInstance;
}

export interface KiloMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface KiloGenerateOptions {
  messages: KiloMessage[];
  model?: string;
  temperature?: number;
  maxTokens?: number;
  responseFormatJson?: boolean;
}

export interface KiloGenerateResult {
  text: string;
  modelUsed: string;
  provider: 'kilo';
  finishReason?: string;
  usage?: {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
  };
}

export async function generateKiloContent(
  options: KiloGenerateOptions
): Promise<KiloGenerateResult | null> {
  if (Date.now() < kiloCooldownUntil) {
    return null;
  }

  const client = getKiloClient();
  if (!client) {
    return null;
  }

  const defaultModel = getKiloDefaultModel();
  const requestedModel = isValidKiloModelId(options.model) ? options.model.trim() : defaultModel;

  const candidateModels = [
    requestedModel,
    defaultModel,
    'kilo-auto/free',
    'kilo/auto'
  ]
    .filter((m): m is string => isValidKiloModelId(m))
    .filter((m, idx, arr) => arr.indexOf(m) === idx);

  for (const model of candidateModels) {
    try {
      const response = await client.chat.completions.create({
        model,
        messages: options.messages as any,
        temperature: options.temperature ?? 0.7,
        max_tokens: options.maxTokens ?? 2048,
        ...(options.responseFormatJson ? { response_format: { type: 'json_object' } } : {})
      });

      const choice = response.choices?.[0];
      const content = choice?.message?.content || '';

      if (content) {
        kiloLastErrorReason = null;
        return {
          text: content,
          modelUsed: model,
          provider: 'kilo',
          finishReason: choice?.finish_reason || 'stop',
          usage: {
            promptTokens: response.usage?.prompt_tokens,
            completionTokens: response.usage?.completion_tokens,
            totalTokens: response.usage?.total_tokens
          }
        };
      }
    } catch (err: any) {
      const status = Number(err?.status || err?.statusCode || 0);
      const errMsg = String(err?.message || '');

      const isInsufficientCredits =
        status === 402 ||
        errMsg.includes('402') ||
        errMsg.toLowerCase().includes('insufficient credits') ||
        errMsg.toLowerCase().includes('top up') ||
        errMsg.toLowerCase().includes('billing');

      if (isInsufficientCredits) {
        kiloLastErrorReason = 'insufficient_credits';
        kiloCooldownUntil = Date.now() + 120000;
        console.info('[Kilo AI] Notice: Kilo account requires credits. Engaging fallback provider.');
        break;
      }

      const isAuthError =
        status === 401 ||
        status === 403 ||
        errMsg.includes('401') ||
        errMsg.toLowerCase().includes('invalid api') ||
        errMsg.toLowerCase().includes('unauthorized');

      if (isAuthError) {
        kiloLastErrorReason = 'auth_error';
        kiloCooldownUntil = Date.now() + 120000;
        console.info('[Kilo AI] Notice: Kilo API authentication failed. Engaging fallback provider.');
        break;
      }

      const isRateLimit = status === 429 || errMsg.includes('429') || errMsg.toLowerCase().includes('rate limit');
      if (isRateLimit) {
        kiloLastErrorReason = 'rate_limit';
        kiloCooldownUntil = Date.now() + 30000;
        console.info('[Kilo AI] Notice: Kilo rate limit reached. Engaging fallback provider for 30s.');
        break;
      }

      const isConnectionError =
        status === 0 ||
        errMsg.toLowerCase().includes('connection error') ||
        errMsg.toLowerCase().includes('failed to fetch') ||
        errMsg.toLowerCase().includes('enotfound') ||
        errMsg.toLowerCase().includes('econnrefused') ||
        errMsg.toLowerCase().includes('timeout') ||
        errMsg.toLowerCase().includes('network');

      if (isConnectionError) {
        kiloLastErrorReason = 'network_error';
        kiloCooldownUntil = Date.now() + 120000;
        console.info('[Kilo AI] Notice: Kilo gateway temporarily unreachable. Engaging fallback provider.');
        break;
      }

      console.info(`[Kilo AI] Model ${model} unavailable (status ${status || 0}). Trying fallback model...`);
    }
  }

  return null;
}

export async function fetchKiloModelsCatalog(forceRefresh = false): Promise<{
  models: KiloModelInfo[];
  source: 'live' | 'curated';
}> {
  if (!forceRefresh && cachedKiloCatalog && Date.now() - cachedKiloCatalog.fetchedAt < KILO_CATALOG_TTL_MS) {
    return {
      models: cachedKiloCatalog.models,
      source: cachedKiloCatalog.source
    };
  }

  const baseUrl = getKiloBaseUrl();
  const apiKey = getKiloApiKey();

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(`${baseUrl}/models`, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {})
      },
      signal: controller.signal
    });
    clearTimeout(timer);

    if (res.ok) {
      const payload = await res.json();
      const rawList: any[] = Array.isArray(payload?.data) ? payload.data : [];
      const mapped = new Map<string, KiloModelInfo>();

      for (const curated of CURATED_KILO_MODELS) {
        mapped.set(curated.id, curated);
      }

      for (const item of rawList) {
        const id = typeof item?.id === 'string' ? item.id.trim() : '';
        if (!isValidKiloModelId(id)) continue;

        const promptPrice = Number(item?.pricing?.prompt ?? NaN);
        const completionPrice = Number(item?.pricing?.completion ?? NaN);
        const isFree =
          id.includes(':free') ||
          id === 'kilo-auto/free' ||
          (Number.isFinite(promptPrice) && Number.isFinite(completionPrice) && promptPrice === 0 && completionPrice === 0);

        const existing = mapped.get(id);
        mapped.set(id, {
          id,
          name: (typeof item?.name === 'string' && item.name.trim()) ? item.name.trim() : (existing?.name || id),
          provider: id.includes('/') ? id.split('/')[0] : (existing?.provider || 'kilo'),
          isFree,
          contextLength: Number.isFinite(Number(item?.context_length)) ? Number(item.context_length) : existing?.contextLength,
          description: existing?.description
        });
      }

      const models = Array.from(mapped.values()).slice(0, 120);
      cachedKiloCatalog = { models, fetchedAt: Date.now(), source: 'live' };
      return { models, source: 'live' };
    }
  } catch {
    // Non-blocking fallback to curated list
  }

  cachedKiloCatalog = { models: CURATED_KILO_MODELS, fetchedAt: Date.now(), source: 'curated' };
  return { models: CURATED_KILO_MODELS, source: 'curated' };
}
