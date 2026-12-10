import DOMPurify from 'dompurify';
import { getSupabaseClient, getSupabaseConfig } from './supabase';

export type LandingSectionId =
  | 'hero'
  | 'editorial'
  | 'capabilities'
  | 'guilds'
  | 'pricing'
  | 'security';

export interface LandingMetricItem {
  value: string;
  label: string;
}

export interface LandingCapabilityItem {
  index: string;
  title: string;
  description: string;
  detail: string;
  moduleId: string;
  span: 'lg:col-span-2' | 'lg:col-span-1';
}

export interface LandingPlanItem {
  name: string;
  audience: string;
  price: string;
  cadence: string;
  features: string[];
  highlighted: boolean;
}

export interface LandingSiteConfig {
  seoTitle: string;
  seoDescription: string;
  brandName: string;
  brandMark: string;
  heroBadge: string;
  heroTitle: string;
  heroSubtitle: string;
  heroPrimaryCta: string;
  heroSecondaryCta: string;
  heroImageUrl: string;
  heroHighlights: string[];
  metrics: LandingMetricItem[];
  editorialBadge: string;
  editorialTitle: string;
  editorialHtml: string;
  capabilitiesBadge: string;
  capabilitiesTitle: string;
  capabilitiesSubtitle: string;
  capabilities: LandingCapabilityItem[];
  pricingBadge: string;
  pricingTitle: string;
  pricingSubtitle: string;
  plans: LandingPlanItem[];
  securityCtaTitle: string;
  securityCtaSubtitle: string;
  securityCtaButton: string;
  footerTagline: string;
  sectionOrder: LandingSectionId[];
  visibleSections: Record<LandingSectionId, boolean>;
  updatedAt?: string;
}

export const LANDING_SECTION_LABELS: Record<LandingSectionId, string> = {
  hero: 'بخش اول (Hero) و شاخص‌های کلیدی',
  editorial: 'بخش محتوای ویژه و معرفی (ادیتور حرفه‌ای)',
  capabilities: 'بخش امکانات هسته حسابداری',
  guilds: 'بخش اصناف و تفکیک نقش‌های سازمانی',
  pricing: 'بخش بسته‌های اشتراک و تعرفه‌ها',
  security: 'بخش امنیت، آفلاین و فراخوان نهایی'
};

export const DEFAULT_SECTION_ORDER: LandingSectionId[] = [
  'hero',
  'editorial',
  'capabilities',
  'guilds',
  'pricing',
  'security'
];

export const DEFAULT_LANDING_SITE_CONFIG: LandingSiteConfig = {
  seoTitle: 'هابینو حسابداری | نرم‌افزار جامع حسابداری ابری و آفلاین',
  seoDescription:
    'صدور فاکتور رسمی، کنترل موجودی انبار با میانگین موزون، پیگیری چک‌های صیادی و اقساط، و صدور خودکار اسناد دفتر کل دوبل — حتی هنگام قطعی اینترنت.',
  brandName: 'هابینو حسابداری',
  brandMark: 'هـ',
  heroBadge: 'نرم‌افزار جامع حسابداری ابری · ویژه کسب‌وکارهای ایرانی',
  heroTitle: 'حسابداری دقیق، ساده و قابل‌اتکا برای مدیریت مالی کسب‌وکار شما',
  heroSubtitle:
    'صدور فاکتور رسمی، کنترل موجودی انبار با میانگین موزون، پیگیری چک‌های صیادی و اقساط، و صدور خودکار اسناد دفتر کل دوبل — حتی هنگام قطعی اینترنت.',
  heroPrimaryCta: 'شروع ۳۰ روزه رایگان',
  heroSecondaryCta: 'ورود به حساب سازمان',
  heroImageUrl: '',
  heroHighlights: [
    'ثبت خودکار اسناد دوبل',
    'کارکرد آفلاین روی موبایل و رایانه',
    'جداسازی کامل اطلاعات هر شرکت'
  ],
  metrics: [
    { value: '۹۰ ثانیه', label: 'زمان صدور فاکتور رسمی و ثبت سند' },
    { value: '۱۰۰٪ تراز', label: 'کنترل خودکار تعادل دفاتر دوبل' },
    { value: '۳۰ روز', label: 'دوره رایگان شروع بدون محدودیت هسته' },
    { value: '۲۴/۷ آفلاین', label: 'ثبت سند بدون نیاز به اینترنت پایدار' }
  ],
  editorialBadge: 'اطلاعیه و معرفی ساختاریافته',
  editorialTitle: 'چرا حسابداران حرفه‌ای هابینو را انتخاب می‌کنند؟',
  editorialHtml:
    '<p>هابینو حسابداری با ترکیب <strong>انضباط دفاتر دوبل</strong> و <strong>سرعت کارکرد روزمره</strong> طراحی شده است تا ثبت فاکتور، چک و انبار بدون خطای انسانی و ناترازی انجام شود.</p><ul><li>ثبت هم‌زمان سند حسابداری، کاردکس کالا و مانده طرف‌حساب با یک کلیک</li><li>پشتیبانی از میانبرهای کیبورد حرفه‌ای برای حسابداران و اپراتورهای فروش</li><li>همگام‌سازی امن ابری به همراه ادامه کار بدون اختلال در زمان قطعی اینترنت</li></ul>',
  capabilitiesBadge: 'امکانات هسته حسابداری',
  capabilitiesTitle: 'هر آنچه برای نظم مالی و حسابرسی دقیق نیاز دارید',
  capabilitiesSubtitle:
    'تمام ماژول‌ها مستقیماً به دفتر کل متصل‌اند؛ با ثبت یک فاکتور یا چک، حساب مشتری، موجودی انبار و ترازنامه هم‌زمان به‌روز می‌شوند.',
  capabilities: [
    {
      index: '۰۱',
      title: 'صدور فاکتور رسمی و فروش سریع',
      description:
        'صدور فاکتور فروش، برگشت از فروش و پیش‌فاکتور با محاسبه دقیق تخفیف، مالیات بر ارزش افزوده و چاپ استاندارد A4 و A5.',
      detail: 'ثبت هم‌زمان سند دفتر کل، کاردکس طرف‌حساب و خروج انبار',
      moduleId: 'invoices',
      span: 'lg:col-span-2'
    },
    {
      index: '۰۲',
      title: 'انبارداری و میانگین موزون واقعی',
      description:
        'کنترل موجودی ریالی و تعدادی کالا با محاسبه خودکار بهای تمام‌شده کالای فروش‌رفته (COGS) و جلوگیری از فروش منفی.',
      detail: 'کاردکس تعدادی · پشتیبانی از بارکد · افتتاحیه دوره',
      moduleId: 'inventory',
      span: 'lg:col-span-1'
    },
    {
      index: '۰۳',
      title: 'مدیریت چک صیادی و خزانه‌داری',
      description:
        'ثبت کامل چرخه چک‌های دریافتی و پرداختی، سررسید، خرج‌کرد، وصول یا برگشت با اتصال مستقیم به حساب‌های بانکی و صندوق.',
      detail: 'هشدار سررسید · تطبیق بانک · کنترل مانده نقد',
      moduleId: 'checks',
      span: 'lg:col-span-1'
    },
    {
      index: '۰۴',
      title: 'دفتر کل دوبل و صورت‌های مالی',
      description:
        'تولید خودکار اسناد حسابداری بر پایه کدینگ ۵رقمی استاندارد، تراز آزمایشی چندستونی، سود و زیان و ترازنامه لحظه‌ای.',
      detail: 'تراز خودکار بدهکار و بستانکار · بستن حساب‌های موقت',
      moduleId: 'reports',
      span: 'lg:col-span-2'
    },
    {
      index: '۰۵',
      title: 'فروش اقساطی و کاردکس تفصیلی اشخاص',
      description:
        'زمان‌بندی خودکار اقساط، رصد مطالبات معوق و مشاهده ریزگردش بدهی و بستانکاری مشتریان و تأمین‌کنندگان.',
      detail: 'صورتحساب چاپی طرف‌حساب · حساب تفصیلی شناور',
      moduleId: 'clients',
      span: 'lg:col-span-1'
    },
    {
      index: '۰۶',
      title: 'کارکرد آفلاین و همگام‌سازی ابری',
      description:
        'ادامه ثبت فاکتور و تراکنش حتی هنگام قطعی اینترنت روی موبایل و دسکتاپ با صف همگام‌سازی امن بین دستگاه‌ها.',
      detail: 'ذخیره محلی رمزنگاری‌شده · بازیابی ابری لحظه‌ای',
      moduleId: 'dashboard',
      span: 'lg:col-span-2'
    }
  ],
  pricingBadge: 'بسته‌های اشتراک',
  pricingTitle: 'شروع ۳۰ روزه رایگان، ارتقای ماژولار بر اساس نیاز',
  pricingSubtitle:
    'تمام شرکت‌های جدید با دسترسی کامل هسته حسابداری شروع می‌کنند و در صورت نیاز می‌توانند افزونه‌های تخصصی را جداگانه فعال نمایند.',
  plans: [
    {
      name: 'پایه (شروع رایگان)',
      audience: 'مناسب کسب‌وکارهای تازه‌تأسیس برای راه‌اندازی سریع حسابداری',
      price: '۳۰ روز رایگان',
      cadence: 'با تمام امکانات هسته حسابداری',
      features: [
        'صدور فاکتور رسمی و کاردکس طرف‌حساب',
        'تعریف کالا و خدمات با موجودی پایه',
        'ثبت دریافت، پرداخت و حساب‌های بانکی',
        'کارکرد آفلاین و خروجی نسخه پشتیبان'
      ],
      highlighted: false
    },
    {
      name: 'حرفه‌ای',
      audience: 'مناسب فروشگاه‌ها، کارگاه‌ها و دفاتر فنی و پیمانکاری',
      price: 'اشتراک سالانه / ماهانه',
      cadence: 'پرفروش‌ترین بسته کسب‌وکارهای فعال',
      features: [
        'تمام امکانات پایه به همراه همگام‌سازی ابری',
        'مدیریت کامل چک‌های صیادی و هشدار سررسید',
        'فروش اقساطی و پیگیری خودکار مطالبات',
        'مدیریت مالی پروژه‌ها و گزارش‌های تحلیلی'
      ],
      highlighted: true
    },
    {
      name: 'سازمانی',
      audience: 'مناسب شرکت‌ها و مجموعه‌های چندکاربره با تیم حسابداری',
      price: 'بسته کامل + افزونه دلخواه',
      cadence: 'انعطاف کامل برای تیم‌های مالی',
      features: [
        'دفاتر کل، معین و تفصیلی شناور پیشرفته',
        'تعریف نقش‌های سازمانی و گزارش ممیزی امنیتی',
        'ماژول حقوق و دستمزد و مدیریت سرمایه شرکا',
        'پشتیبانی اولویت‌دار و راهنمایی تخصصی استقرار'
      ],
      highlighted: false
    }
  ],
  securityCtaTitle: 'آماده شروع حسابداری منظم در شرکت خود هستید؟',
  securityCtaSubtitle:
    'هم‌اکنون وارد فضای کاری شوید، دوره ۳۰ روزه رایگان را فعال کنید و اولین فاکتور یا تراز افتتاحیه خود را ثبت نمایید.',
  securityCtaButton: 'ورود به نرم‌افزار حسابداری',
  footerTagline: 'نرم‌افزار جامع حسابداری ابری و آفلاین',
  sectionOrder: [...DEFAULT_SECTION_ORDER],
  visibleSections: {
    hero: true,
    editorial: false,
    capabilities: true,
    guilds: true,
    pricing: true,
    security: true
  }
};

export const LANDING_CONFIG_STORAGE_KEY = 'habino_landing_site_config_v1';
export const LANDING_CONFIG_CHANGE_EVENT = 'habino-landing-config-change';

export function isSafeMediaUrl(rawUrl?: string | null): boolean {
  const value = String(rawUrl || '').trim();
  if (!value) return true;
  if (value.startsWith('/') && !value.startsWith('//')) {
    return true;
  }
  if (/^https?:\/\//i.test(value)) {
    try {
      const parsed = new URL(value);
      return parsed.protocol === 'https:' || parsed.protocol === 'http:';
    } catch {
      return false;
    }
  }
  return /^data:image\/(?:png|jpeg|jpg|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/i.test(value);
}

export function isSafeLinkUrl(rawUrl?: string | null): boolean {
  const value = String(rawUrl || '').trim();
  if (!value) return false;
  if (value.startsWith('#') || (value.startsWith('/') && !value.startsWith('//'))) {
    return true;
  }
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'mailto:';
  } catch {
    return false;
  }
}

export function sanitizeLandingHtml(rawHtml: string): string {
  const input = String(rawHtml || '').slice(0, 40_000);
  if (!input.trim()) return '';

  if (typeof window !== 'undefined' && typeof DOMPurify?.sanitize === 'function') {
    const sanitized = DOMPurify.sanitize(input, {
      ALLOWED_TAGS: [
        'h2',
        'h3',
        'h4',
        'p',
        'br',
        'strong',
        'b',
        'em',
        'i',
        'u',
        's',
        'ul',
        'ol',
        'li',
        'blockquote',
        'a',
        'span',
        'hr',
        'code'
      ],
      ALLOWED_ATTR: ['href', 'target', 'rel', 'style', 'dir'],
      FORBID_TAGS: ['script', 'style', 'iframe', 'object', 'embed', 'form', 'input', 'svg', 'math'],
      ALLOW_DATA_ATTR: false
    });

    const container = document.createElement('div');
    container.innerHTML = sanitized;
    container.querySelectorAll('a').forEach(anchor => {
      const href = anchor.getAttribute('href') || '';
      if (!isSafeLinkUrl(href)) {
        anchor.removeAttribute('href');
      } else if (/^https?:\/\//i.test(href)) {
        anchor.setAttribute('rel', 'noopener noreferrer');
        if (anchor.getAttribute('target') === '_blank') {
          anchor.setAttribute('rel', 'noopener noreferrer');
        }
      }
    });
    return container.innerHTML;
  }

  // Fallback strip outside DOM
  return input
    .replace(/<\s*(script|style|iframe|object|embed|form|svg)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript\s*:/gi, '');
}

const cleanText = (val: unknown, fallback: string, maxLen = 400): string => {
  if (typeof val !== 'string') return fallback;
  const trimmed = val.trim();
  return trimmed ? trimmed.slice(0, maxLen) : fallback;
};

export function normalizeLandingSiteConfig(raw: any): LandingSiteConfig {
  const base = DEFAULT_LANDING_SITE_CONFIG;
  const src = raw && typeof raw === 'object' ? raw : {};

  const sectionOrderRaw = Array.isArray(src.sectionOrder) ? src.sectionOrder : base.sectionOrder;
  const seen = new Set<LandingSectionId>();
  const sectionOrder: LandingSectionId[] = [];
  for (const id of sectionOrderRaw) {
    if (DEFAULT_SECTION_ORDER.includes(id) && !seen.has(id)) {
      seen.add(id);
      sectionOrder.push(id);
    }
  }
  for (const fallbackId of DEFAULT_SECTION_ORDER) {
    if (!seen.has(fallbackId)) {
      sectionOrder.push(fallbackId);
    }
  }

  const visibleRaw = src.visibleSections && typeof src.visibleSections === 'object' ? src.visibleSections : {};
  const visibleSections: Record<LandingSectionId, boolean> = {
    hero: typeof visibleRaw.hero === 'boolean' ? visibleRaw.hero : base.visibleSections.hero,
    editorial: typeof visibleRaw.editorial === 'boolean' ? visibleRaw.editorial : base.visibleSections.editorial,
    capabilities:
      typeof visibleRaw.capabilities === 'boolean' ? visibleRaw.capabilities : base.visibleSections.capabilities,
    guilds: typeof visibleRaw.guilds === 'boolean' ? visibleRaw.guilds : base.visibleSections.guilds,
    pricing: typeof visibleRaw.pricing === 'boolean' ? visibleRaw.pricing : base.visibleSections.pricing,
    security: typeof visibleRaw.security === 'boolean' ? visibleRaw.security : base.visibleSections.security
  };

  const heroImageCandidate = typeof src.heroImageUrl === 'string' ? src.heroImageUrl.trim() : '';
  const heroImageUrl = isSafeMediaUrl(heroImageCandidate) && heroImageCandidate.length <= 250_000
    ? heroImageCandidate
    : '';

  const heroHighlights = Array.isArray(src.heroHighlights) && src.heroHighlights.length > 0
    ? src.heroHighlights
        .slice(0, 5)
        .map((item: unknown, idx: number) => cleanText(item, base.heroHighlights[idx] || 'امکان حسابداری', 120))
    : [...base.heroHighlights];

  const metrics: LandingMetricItem[] = Array.isArray(src.metrics) && src.metrics.length > 0
    ? src.metrics.slice(0, 4).map((m: any, idx: number) => ({
        value: cleanText(m?.value, base.metrics[idx]?.value || '—', 40),
        label: cleanText(m?.label, base.metrics[idx]?.label || '', 120)
      }))
    : base.metrics.map(item => ({ ...item }));

  const capabilities: LandingCapabilityItem[] =
    Array.isArray(src.capabilities) && src.capabilities.length > 0
      ? src.capabilities.slice(0, 8).map((c: any, idx: number) => ({
          index: cleanText(c?.index, base.capabilities[idx]?.index || `۰${idx + 1}`, 10),
          title: cleanText(c?.title, base.capabilities[idx]?.title || 'قابلیت', 140),
          description: cleanText(c?.description, base.capabilities[idx]?.description || '', 500),
          detail: cleanText(c?.detail, base.capabilities[idx]?.detail || '', 220),
          moduleId: cleanText(c?.moduleId, base.capabilities[idx]?.moduleId || 'dashboard', 40),
          span: c?.span === 'lg:col-span-2' || c?.span === 'lg:col-span-1'
            ? c.span
            : base.capabilities[idx]?.span || 'lg:col-span-1'
        }))
      : base.capabilities.map(item => ({ ...item }));

  const plans: LandingPlanItem[] =
    Array.isArray(src.plans) && src.plans.length > 0
      ? src.plans.slice(0, 4).map((p: any, idx: number) => ({
          name: cleanText(p?.name, base.plans[idx]?.name || 'بسته', 80),
          audience: cleanText(p?.audience, base.plans[idx]?.audience || '', 220),
          price: cleanText(p?.price, base.plans[idx]?.price || '', 80),
          cadence: cleanText(p?.cadence, base.plans[idx]?.cadence || '', 120),
          features: Array.isArray(p?.features)
            ? p.features
                .slice(0, 8)
                .map((f: unknown) => (typeof f === 'string' ? f.trim().slice(0, 160) : ''))
                .filter(Boolean)
            : [...(base.plans[idx]?.features || [])],
          highlighted: typeof p?.highlighted === 'boolean' ? p.highlighted : Boolean(base.plans[idx]?.highlighted)
        }))
      : base.plans.map(item => ({ ...item, features: [...item.features] }));

  return {
    seoTitle: cleanText(src.seoTitle, base.seoTitle, 160),
    seoDescription: cleanText(src.seoDescription, base.seoDescription, 320),
    brandName: cleanText(src.brandName, base.brandName, 80),
    brandMark: cleanText(src.brandMark, base.brandMark, 6),
    heroBadge: cleanText(src.heroBadge, base.heroBadge, 160),
    heroTitle: cleanText(src.heroTitle, base.heroTitle, 240),
    heroSubtitle: cleanText(src.heroSubtitle, base.heroSubtitle, 600),
    heroPrimaryCta: cleanText(src.heroPrimaryCta, base.heroPrimaryCta, 80),
    heroSecondaryCta: cleanText(src.heroSecondaryCta, base.heroSecondaryCta, 80),
    heroImageUrl,
    heroHighlights,
    metrics,
    editorialBadge: cleanText(src.editorialBadge, base.editorialBadge, 120),
    editorialTitle: cleanText(src.editorialTitle, base.editorialTitle, 200),
    editorialHtml: typeof src.editorialHtml === 'string'
      ? sanitizeLandingHtml(src.editorialHtml)
      : sanitizeLandingHtml(base.editorialHtml),
    capabilitiesBadge: cleanText(src.capabilitiesBadge, base.capabilitiesBadge, 120),
    capabilitiesTitle: cleanText(src.capabilitiesTitle, base.capabilitiesTitle, 220),
    capabilitiesSubtitle: cleanText(src.capabilitiesSubtitle, base.capabilitiesSubtitle, 500),
    capabilities,
    pricingBadge: cleanText(src.pricingBadge, base.pricingBadge, 120),
    pricingTitle: cleanText(src.pricingTitle, base.pricingTitle, 220),
    pricingSubtitle: cleanText(src.pricingSubtitle, base.pricingSubtitle, 500),
    plans,
    securityCtaTitle: cleanText(src.securityCtaTitle, base.securityCtaTitle, 200),
    securityCtaSubtitle: cleanText(src.securityCtaSubtitle, base.securityCtaSubtitle, 400),
    securityCtaButton: cleanText(src.securityCtaButton, base.securityCtaButton, 80),
    footerTagline: cleanText(src.footerTagline, base.footerTagline, 180),
    sectionOrder,
    visibleSections,
    updatedAt: typeof src.updatedAt === 'string' ? src.updatedAt : undefined
  };
}

export function loadLandingSiteConfig(): LandingSiteConfig {
  if (typeof window === 'undefined') return DEFAULT_LANDING_SITE_CONFIG;
  try {
    const raw = window.localStorage.getItem(LANDING_CONFIG_STORAGE_KEY);
    if (!raw) return DEFAULT_LANDING_SITE_CONFIG;
    return normalizeLandingSiteConfig(JSON.parse(raw));
  } catch {
    return DEFAULT_LANDING_SITE_CONFIG;
  }
}

export function persistLandingSiteConfigLocal(config: LandingSiteConfig): LandingSiteConfig {
  const normalized = normalizeLandingSiteConfig({
    ...config,
    updatedAt: new Date().toISOString()
  });
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(LANDING_CONFIG_STORAGE_KEY, JSON.stringify(normalized));
      window.dispatchEvent(new CustomEvent(LANDING_CONFIG_CHANGE_EVENT, { detail: normalized }));
    } catch {
      // Ignore storage quota errors
    }
  }
  return normalized;
}

export async function fetchPublicLandingSiteConfig(): Promise<LandingSiteConfig | null> {
  if (typeof window === 'undefined') return null;
  try {
    const response = await fetch('/api/public/landing-config', { method: 'GET' });
    if (!response.ok) return null;
    const data = await response.json();
    if (data?.success && data?.config) {
      const normalized = normalizeLandingSiteConfig(data.config);
      try {
        window.localStorage.setItem(LANDING_CONFIG_STORAGE_KEY, JSON.stringify(normalized));
        window.dispatchEvent(new CustomEvent(LANDING_CONFIG_CHANGE_EVENT, { detail: normalized }));
      } catch {
        // Ignore storage errors
      }
      return normalized;
    }
    return null;
  } catch {
    return null;
  }
}

export async function saveLandingSiteConfig(
  config: LandingSiteConfig
): Promise<{ success: boolean; savedToServer: boolean; message: string; config: LandingSiteConfig }> {
  const localSaved = persistLandingSiteConfigLocal(config);

  try {
    let accessToken = '';
    if (getSupabaseConfig().isConfigured) {
      const { data } = await getSupabaseClient().auth.getSession();
      accessToken = data?.session?.access_token || '';
    }

    if (!accessToken) {
      return {
        success: true,
        savedToServer: false,
        message: 'پیکربندی لندینگ روی این دستگاه ذخیره و اعمال شد. برای انتشار سراسری در سرور با نشست ابری بنیان‌گذار وارد شوید.',
        config: localSaved
      };
    }

    const response = await fetch('/api/admin/landing-config', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`
      },
      body: JSON.stringify({ config: localSaved })
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data?.success) {
      return {
        success: false,
        savedToServer: false,
        message: data?.error || 'ذخیره سرور انجام نشد؛ پیش‌نمایش محلی ذخیره شد.',
        config: localSaved
      };
    }

    const serverSaved = persistLandingSiteConfigLocal(data.config || localSaved);
    const savedToCloud = data.source !== 'local-fallback';
    return {
      success: true,
      savedToServer: savedToCloud,
      message: savedToCloud
        ? 'تغییرات سایت‌ساز در پایگاه داده ابری ذخیره و در لندینگ منتشر شد.'
        : `تغییرات فقط در کش محلی سرور ذخیره شد؛ پایگاه داده ابری در دسترس نبود.${data.warning ? ` علت: ${data.warning}` : ''}`,
      config: serverSaved
    };
  } catch (err) {
    return {
      success: false,
      savedToServer: false,
      message: err instanceof Error ? err.message : 'خطا در ارتباط با سرور برای ذخیره لندینگ.',
      config: localSaved
    };
  }
}
