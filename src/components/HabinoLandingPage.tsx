import React, { useEffect, useState } from 'react';
import { useAccounting } from '../lib/store';
import { HabinoBrandLogo } from './common/HabinoBrandLogo';
import {
  ArrowLeft,
  BookOpen,
  Building2,
  Calculator,
  Check,
  CreditCard,
  FileText,
  Lock,
  LogIn,
  Menu,
  Moon,
  Package,
  RefreshCw,
  ShieldCheck,
  Sun,
  Users,
  Wallet,
  X
} from 'lucide-react';
import {
  DEFAULT_LANDING_SITE_CONFIG,
  fetchPublicLandingSiteConfig,
  isSafeMediaUrl,
  LANDING_CONFIG_CHANGE_EVENT,
  LANDING_CONFIG_STORAGE_KEY,
  LandingSectionId,
  LandingSiteConfig,
  loadLandingSiteConfig,
  normalizeLandingSiteConfig,
  sanitizeLandingHtml
} from '../lib/landingSiteConfig';

interface HabinoLandingPageProps {
  onEnterAccounting: (module?: string, viewMode?: 'desktop' | 'classic') => void;
  onOpenLogin: () => void;
  previewConfig?: LandingSiteConfig;
}

type GuildCategory = 'all' | 'retail' | 'service' | 'project';

const CAPABILITY_ICON_MAP: Record<string, React.ComponentType<{ className?: string }>> = {
  invoices: FileText,
  inventory: Package,
  checks: CreditCard,
  reports: BookOpen,
  clients: Users,
  dashboard: RefreshCw
};

export const HabinoLandingPage: React.FC<HabinoLandingPageProps> = ({
  onEnterAccounting,
  onOpenLogin,
  previewConfig
}) => {
  const { currentUser, activeTenant } = useAccounting();

  const [siteConfig, setSiteConfig] = useState<LandingSiteConfig>(() =>
    previewConfig ? normalizeLandingSiteConfig(previewConfig) : loadLandingSiteConfig()
  );

  const [landingTheme, setLandingTheme] = useState<'light' | 'dark'>(() => {
    const preference = localStorage.getItem('habino_desktop_theme') || localStorage.getItem('habino_landing_theme');
    if (preference === 'dark' || preference === 'light') return preference;
    return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [navScrolled, setNavScrolled] = useState(false);
  const [activeGuild, setActiveGuild] = useState<GuildCategory>('all');

  const isDark = landingTheme === 'dark';

  useEffect(() => {
    if (previewConfig) {
      setSiteConfig(normalizeLandingSiteConfig(previewConfig));
      return;
    }

    let cancelled = false;
    setSiteConfig(loadLandingSiteConfig());

    void fetchPublicLandingSiteConfig().then(serverConfig => {
      if (!cancelled && serverConfig) {
        setSiteConfig(serverConfig);
      }
    });

    const handleConfigChange = (event: Event) => {
      const detail = (event as CustomEvent<LandingSiteConfig>).detail;
      if (detail) {
        setSiteConfig(normalizeLandingSiteConfig(detail));
      } else {
        setSiteConfig(loadLandingSiteConfig());
      }
    };

    const handleStorage = (event: StorageEvent) => {
      if (event.key === LANDING_CONFIG_STORAGE_KEY) {
        setSiteConfig(loadLandingSiteConfig());
      }
    };

    window.addEventListener(LANDING_CONFIG_CHANGE_EVENT, handleConfigChange);
    window.addEventListener('storage', handleStorage);
    return () => {
      cancelled = true;
      window.removeEventListener(LANDING_CONFIG_CHANGE_EVENT, handleConfigChange);
      window.removeEventListener('storage', handleStorage);
    };
  }, [previewConfig]);

  useEffect(() => {
    if (previewConfig || typeof document === 'undefined') return;
    const prevTitle = document.title;
    const metaDesc = document.querySelector('meta[name="description"]');
    const prevDesc = metaDesc?.getAttribute('content') || '';

    if (siteConfig.seoTitle) {
      document.title = siteConfig.seoTitle;
    }
    if (metaDesc && siteConfig.seoDescription) {
      metaDesc.setAttribute('content', siteConfig.seoDescription);
    }

    return () => {
      document.title = prevTitle;
      if (metaDesc) {
        metaDesc.setAttribute('content', prevDesc);
      }
    };
  }, [previewConfig, siteConfig.seoTitle, siteConfig.seoDescription]);

  const toggleTheme = () => {
    const nextTheme = isDark ? 'light' : 'dark';
    setLandingTheme(nextTheme);
    localStorage.setItem('habino_desktop_theme', nextTheme);
    localStorage.setItem('habino_landing_theme', nextTheme);
    document.documentElement.classList.toggle('dark', nextTheme === 'dark');
    document.documentElement.dataset.theme = nextTheme;
    document.documentElement.style.colorScheme = nextTheme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', nextTheme === 'dark' ? '#0B111E' : '#FFFFFF');
    window.dispatchEvent(new CustomEvent('habino-theme-change', { detail: nextTheme }));
  };

  useEffect(() => {
    const syncTheme = () => {
      const preference = localStorage.getItem('habino_desktop_theme') || localStorage.getItem('habino_landing_theme');
      setLandingTheme(preference === 'dark' || preference === 'light'
        ? preference
        : document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');
    };
    const observer = new MutationObserver(syncTheme);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    window.addEventListener('habino-theme-change', syncTheme);
    return () => {
      observer.disconnect();
      window.removeEventListener('habino-theme-change', syncTheme);
    };
  }, []);

  useEffect(() => {
    const handleScroll = () => setNavScrolled(window.scrollY > 24);
    window.addEventListener('scroll', handleScroll);
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  useEffect(() => {
    if (!mobileMenuOpen) return;

    const previousHtmlOverflow = document.documentElement.style.overflow;
    const previousBodyOverflow = document.body.style.overflow;
    const previousOverscrollBehaviorY = document.documentElement.style.overscrollBehaviorY;
    const syncMobileScrollLock = () => {
      const shouldLockScroll = window.innerWidth < 1024;
      document.documentElement.style.overflow = shouldLockScroll ? 'hidden' : previousHtmlOverflow;
      document.body.style.overflow = shouldLockScroll ? 'hidden' : previousBodyOverflow;
      document.documentElement.style.overscrollBehaviorY = shouldLockScroll
        ? 'none'
        : previousOverscrollBehaviorY;
    };

    const handleEscapeKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMobileMenuOpen(false);
      }
    };

    syncMobileScrollLock();
    window.addEventListener('resize', syncMobileScrollLock);
    document.addEventListener('keydown', handleEscapeKey);
    return () => {
      window.removeEventListener('resize', syncMobileScrollLock);
      document.removeEventListener('keydown', handleEscapeKey);
      document.documentElement.style.overflow = previousHtmlOverflow;
      document.body.style.overflow = previousBodyOverflow;
      document.documentElement.style.overscrollBehaviorY = previousOverscrollBehaviorY;
    };
  }, [mobileMenuOpen]);

  const scrollToSection = (id: string) => {
    const target = document.getElementById(id);
    if (target) {
      target.scrollIntoView({ behavior: 'smooth' });
    }
    setMobileMenuOpen(false);
  };

  const capabilities = siteConfig.capabilities.map(item => ({
    ...item,
    icon: CAPABILITY_ICON_MAP[item.moduleId] || FileText
  }));

  const guildHighlights: Record<GuildCategory, {
    label: string;
    summary: string;
    items: Array<{ title: string; subtitle: string; focus: string }>;
  }> = {
    all: {
      label: 'همه کسب‌وکارها',
      summary: 'ساختار حسابداری هابینو متناسب با نوع فعالیت کسب‌وکار شما چیده می‌شود تا فقط ابزارهای مورد نیازتان را ببینید.',
      items: [
        { title: 'فروشگاه‌ها و پخش کالا', subtitle: 'لوازم خانگی، آرایشی، موبایل، پوشاک و فروشگاه‌های عمومی', focus: 'تمرکز بر فاکتور سریع، بارکد، فیش حرارتی و انبار دقیق' },
        { title: 'کسب‌وکارهای خدماتی', subtitle: 'کلینیک‌ها، آموزشگاه‌ها، دفاتر مشاوره و تعمیرگاه‌ها', focus: 'تمرکز بر خدمات بدون انبار، اقساط و وصول مطالبات' },
        { title: 'شرکت‌های فنی و پروژه‌ای', subtitle: 'پیمانکاری، تأسیسات، شبکه و دوربین مداربسته', focus: 'تمرکز بر برچسب پروژه، پیش‌دریافت و سود هر پروژه' }
      ]
    },
    retail: {
      label: 'فروشگاهی و بازرگانی',
      summary: 'مناسب واحدهای خرده‌فروشی و عمده‌فروشی با گردش بالای کالا و نیاز به کنترل موجودی و سود ناخالص.',
      items: [
        { title: 'فروش سریع با بارکد', subtitle: 'درج فوری کالا در فاکتور بدون تایپ تکراری', focus: 'کاهش زمان صدور فاکتور' },
        { title: 'کاردکس و قیمت تمام‌شده دقیق', subtitle: 'محاسبه میانگین موزون پس از هر خرید و فروش', focus: 'جلوگیری از کسری یا مغایرت انبار' },
        { title: 'تسویه ترکیبی نقد، کارت و چک', subtitle: 'ثبت هم‌زمان دریافت نقدی، پوز بانکی و چک صیادی', focus: 'انطباق صندوق در پایان روز' }
      ]
    },
    service: {
      label: 'خدماتی و مطب‌ها',
      summary: 'محیط ساده و بدون شلوغی انبار کالایی، ویژه ارائه‌دهندگان خدمات تخصصی و کلینیک‌ها.',
      items: [
        { title: 'تعریف تعرفه خدمات', subtitle: 'صدور صورتحساب خدمات بدون نیاز به موجودی انبار', focus: 'صورتحساب شفاف برای مراجعه‌کننده' },
        { title: 'مدیریت اقساط و تعهدات', subtitle: 'تقسیط قراردادها با محاسبه مانده سررسیدشده', focus: 'پیگیری منظم مطالبات' },
        { title: 'حساب جداگانه شرکا و تنخواه', subtitle: 'تفکیک هزینه‌های جاری از برداشت یا سرمایه شرکا', focus: 'شفافیت کامل در پایان ماه' }
      ]
    },
    project: {
      label: 'فنی و پروژه‌ای',
      summary: 'طراحی‌شده برای دفاتر فنی، نصاب‌ها و پیمانکاران برای تفکیک درآمد و هزینه هر قرارداد.',
      items: [
        { title: 'گزارش سود و زیان هر پروژه', subtitle: 'اتصال فاکتورها و مخارج مستقیم به برچسب پروژه', focus: 'تشخیص پروژه‌های سودده' },
        { title: 'پیش‌دریافت و صورت‌وضعیت', subtitle: 'مدیریت دریافت‌های مرحله‌ای و تسویه نهایی کارفرما', focus: 'کنترل جریان نقد پروژه' },
        { title: 'تجهیزات مصرفی و ابزار', subtitle: 'ثبت خروج کالا به پروژه به قیمت خرید واقعی', focus: 'محاسبه بهای تمام‌شده دقیق قرارداد' }
      ]
    }
  };

  const roles = [
    { title: 'مالک و مدیر کسب‌وکار', scope: 'دسترسی کامل به گزارش سود و زیان، مانده نقدینگی، تنظیمات و مجوزهای تیم' },
    { title: 'حسابدار', scope: 'ثبت و بررسی اسناد دفتر کل، تراز آزمایشی، تطبیق بانک و گزارش‌های فصلی' },
    { title: 'صندوقدار و فروش', scope: 'صدور فاکتور فروش، دریافت وجه و ثبت چک بدون دسترسی به تغییرات ساختاری' },
    { title: 'مسئول انبار', scope: 'مدیریت ورود و خروج کالا، شمارش دوره‌ای و کنترل موجودی بدون تغییر ارقام مالی' },
    { title: 'حسابرس و ناظر', scope: 'مشاهده فقط‌خواندنی اسناد، کاردکس‌ها و گزارش ممیزی بدون امکان ویرایش' }
  ];

  const plans = siteConfig.plans.length > 0 ? siteConfig.plans : DEFAULT_LANDING_SITE_CONFIG.plans;
  const heroMetrics = siteConfig.metrics.length > 0 ? siteConfig.metrics : DEFAULT_LANDING_SITE_CONFIG.metrics;
  const safeHeroImageUrl = siteConfig.heroImageUrl && isSafeMediaUrl(siteConfig.heroImageUrl)
    ? siteConfig.heroImageUrl
    : '';
  const sanitizedEditorialHtml = sanitizeLandingHtml(siteConfig.editorialHtml);
  const firstVisibleSectionId = siteConfig.sectionOrder.find(id => siteConfig.visibleSections[id]) || 'hero';

  const selectedGuild = guildHighlights[activeGuild];

  return (
    <div
      className={`min-h-screen font-sans overflow-x-hidden transition-colors duration-200 ${
        isDark ? 'dark bg-[#0b111e] text-[#f8fafc]' : 'bg-[#f8fafc] text-[#0f172a]'
      }`}
      data-habino-landing="true"
      dir="rtl"
    >
      {/* Top Bar Contract: 3 clean single-row zones */}
      <header
        className={`fixed inset-x-0 top-0 z-50 transition-colors duration-200 ${
          navScrolled
            ? isDark
              ? 'bg-[#0b161a]/95 backdrop-blur-md border-b border-[#23454c]'
              : 'bg-white/95 backdrop-blur-md border-b border-[#dce8e7]'
            : isDark
              ? 'bg-[#0b161a]/85 backdrop-blur-sm border-b border-[#23454c]/60'
              : 'bg-[#f6f9f9]/90 backdrop-blur-sm border-b border-[#dce8e7]/70'
        }`}
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line Brand Wordmark */}
          <button
            type="button"
            onClick={() => scrollToSection('hero')}
            className="flex items-center gap-4 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <HabinoBrandLogo className="h-14 w-14" variant="raster" />
            <span className={`text-lg font-black tracking-tight ${isDark ? 'text-white' : 'text-[#172b33]'}`}>
              {siteConfig.brandName}
            </span>
          </button>

          {/* Zone 2: Clean text navigation links aligned with visible CMS sections */}
          <nav className={`hidden lg:flex items-center gap-7 text-sm font-medium ${isDark ? 'text-[#b7d0ce]' : 'text-[#4c646c]'}`}>
            {siteConfig.visibleSections.editorial && (
              <button
                type="button"
                onClick={() => scrollToSection('editorial')}
                className="whitespace-nowrap shrink-0 hover:text-[#2aa99d] hover:underline underline-offset-8 transition-colors cursor-pointer"
              >
                معرفی ویژه
              </button>
            )}
            {siteConfig.visibleSections.capabilities && (
              <button
                type="button"
                onClick={() => scrollToSection('capabilities')}
                className="whitespace-nowrap shrink-0 hover:text-[#2aa99d] hover:underline underline-offset-8 transition-colors cursor-pointer"
              >
                امکانات حسابداری
              </button>
            )}
            {siteConfig.visibleSections.guilds && (
              <button
                type="button"
                onClick={() => scrollToSection('guilds')}
                className="whitespace-nowrap shrink-0 hover:text-[#2aa99d] hover:underline underline-offset-8 transition-colors cursor-pointer"
              >
                اصناف و نقش‌ها
              </button>
            )}
            {siteConfig.visibleSections.pricing && (
              <button
                type="button"
                onClick={() => scrollToSection('pricing')}
                className="whitespace-nowrap shrink-0 hover:text-[#2aa99d] hover:underline underline-offset-8 transition-colors cursor-pointer"
              >
                تعرفه‌ها
              </button>
            )}
            {siteConfig.visibleSections.security && (
              <button
                type="button"
                onClick={() => scrollToSection('security')}
                className="whitespace-nowrap shrink-0 hover:text-[#2aa99d] hover:underline underline-offset-8 transition-colors cursor-pointer"
              >
                امنیت و آفلاین
              </button>
            )}
          </nav>

          {/* Zone 3: Theme, Sign in & Single Primary Action */}
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={isDark ? 'تغییر به حالت روشن' : 'تغییر به حالت تاریک'}
              className={`h-10 w-10 rounded-xl border flex items-center justify-center transition-colors cursor-pointer ${
                isDark
                  ? 'border-[#23454c] bg-[#122329] text-[#d4bd70] hover:bg-[#193038]'
                  : 'border-[#dce8e7] bg-white text-[#4c646c] hover:bg-slate-50'
              }`}
            >
              {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={onOpenLogin}
              className={`hidden sm:inline-flex items-center gap-2 h-10 px-4 rounded-xl border text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                isDark
                  ? 'border-[#23454c] bg-[#122329] text-[#e7f3f1] hover:bg-[#193038]'
                  : 'border-[#dce8e7] bg-white text-[#172b33] hover:bg-slate-50'
              }`}
            >
              <LogIn className="w-3.5 h-3.5 text-[#2aa99d]" />
              <span className="max-w-36 truncate">
                {currentUser ? currentUser.fullName : 'ورود / ثبت‌نام'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => onEnterAccounting('dashboard', 'classic')}
              className="h-10 px-4 rounded-xl bg-[#1e877d] hover:bg-[#187067] text-white text-xs font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer inline-flex items-center gap-1.5"
            >
              <span>{currentUser ? 'بازگشت به میزکار مالی' : 'ورود به حسابداری'}</span>
              <ArrowLeft className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="منوی موبایل"
              className={`lg:hidden h-10 w-10 rounded-xl border flex items-center justify-center ${
                isDark ? 'border-[#23454c] bg-[#122329] text-[#e7f3f1]' : 'border-[#dce8e7] bg-white text-[#172b33]'
              }`}
            >
              <Menu className="w-5 h-5" />
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Drawer Navigation */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 overflow-y-auto overscroll-contain touch-pan-y-pinch-zoom bg-slate-950/85 backdrop-blur-md lg:hidden p-6 flex flex-col justify-between text-white">
          <div className="flex items-center justify-between pb-4 border-b border-slate-800">
            <span className="font-black text-lg">{siteConfig.brandName}</span>
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              aria-label="بستن منو"
              className="h-10 w-10 rounded-xl border border-slate-700 bg-slate-900 flex items-center justify-center"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="space-y-3 my-auto">
            <button
              type="button"
              onClick={() => {
                onEnterAccounting('dashboard', 'classic');
                setMobileMenuOpen(false);
              }}
              className="w-full py-2 px-4 rounded-lg bg-[#1e877d] hover:bg-[#187067] text-white text-xs font-semibold text-center"
            >
              {currentUser ? 'بازگشت به میزکار مالی' : 'ورود به پنل حسابداری'}
            </button>
            <button
              type="button"
              onClick={() => {
                onOpenLogin();
                setMobileMenuOpen(false);
              }}
              className="w-full py-2 px-4 rounded-lg border border-slate-700 bg-slate-900 text-slate-100 text-xs font-semibold text-center"
            >
              {currentUser ? `حساب کاربری: ${currentUser.fullName}` : 'ورود یا ثبت‌نام حساب کاربری'}
            </button>
            <div className="pt-4 border-t border-slate-800 flex flex-col gap-2 text-sm text-slate-200">
              {siteConfig.visibleSections.editorial && (
                <button type="button" onClick={() => scrollToSection('editorial')} className="text-right py-2">
                  معرفی ویژه
                </button>
              )}
              {siteConfig.visibleSections.capabilities && (
                <button type="button" onClick={() => scrollToSection('capabilities')} className="text-right py-2">
                  امکانات حسابداری
                </button>
              )}
              {siteConfig.visibleSections.guilds && (
                <button type="button" onClick={() => scrollToSection('guilds')} className="text-right py-2">
                  اصناف و نقش‌ها
                </button>
              )}
              {siteConfig.visibleSections.pricing && (
                <button type="button" onClick={() => scrollToSection('pricing')} className="text-right py-2">
                  تعرفه‌ها
                </button>
              )}
              {siteConfig.visibleSections.security && (
                <button type="button" onClick={() => scrollToSection('security')} className="text-right py-2">
                  امنیت و کارکرد آفلاین
                </button>
              )}
            </div>
          </div>

          <p className="text-center text-xs text-slate-400 pt-4 border-t border-slate-800">
            {siteConfig.footerTagline}
          </p>
        </div>
      )}

      {/* Dynamic CMS Section Stack */}
      {siteConfig.sectionOrder.map(sectionId => {
        if (!siteConfig.visibleSections[sectionId]) return null;
        const isFirst = sectionId === firstVisibleSectionId;

        if (sectionId === 'hero') {
          return (
            <section
              key="hero"
              id="hero"
              className={`${isFirst ? 'pt-28' : 'pt-14'} pb-14 px-4 sm:px-6 lg:px-8`}
            >
              <div className="max-w-7xl mx-auto">
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
                  <div className="lg:col-span-6 flex flex-col justify-center text-right space-y-6">
                    <p className={`text-xs font-semibold ${isDark ? 'text-[#67cfc4]' : 'text-[#1e877d]'}`}>
                      {siteConfig.heroBadge}
                    </p>

                    <h1
                      className={`font-black leading-[1.2] tracking-tight text-balance ${
                        isDark ? 'text-white' : 'text-[#172b33]'
                      }`}
                      style={{ fontSize: 'clamp(2.1rem, 3.8vw, 3.35rem)' }}
                    >
                      {siteConfig.heroTitle}
                    </h1>

                    <p className={`text-base sm:text-lg leading-8 max-w-2xl ${isDark ? 'text-[#b7d0ce]' : 'text-[#4c646c]'}`}>
                      {siteConfig.heroSubtitle}
                    </p>

                    <div className="flex flex-wrap items-center gap-3 pt-1">
                      <button
                        type="button"
                        data-hero-cta="true"
                        onClick={() => onEnterAccounting('dashboard', 'classic')}
                        className="px-6 py-3.5 rounded-xl bg-[#1e877d] hover:bg-[#187067] text-white text-sm font-bold inline-flex items-center gap-2 transition-colors cursor-pointer"
                      >
                        <span>{currentUser ? 'بازگشت به میزکار مالی' : siteConfig.heroPrimaryCta}</span>
                        <ArrowLeft className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        data-hero-cta="true"
                        onClick={() => (currentUser ? onEnterAccounting('dashboard', 'classic') : onOpenLogin())}
                        className={`px-5 py-3.5 rounded-xl border text-sm font-semibold transition-colors cursor-pointer ${
                          isDark
                            ? 'border-[#23454c] bg-[#122329] text-[#e7f3f1] hover:bg-[#193038]'
                            : 'border-[#dce8e7] bg-white text-[#172b33] hover:bg-slate-50'
                        }`}
                      >
                        {currentUser && activeTenant
                          ? `بازگشت به میزکار مالی · ${activeTenant.name}`
                          : siteConfig.heroSecondaryCta}
                      </button>
                    </div>

                    {siteConfig.heroHighlights.length > 0 && (
                      <div className={`flex flex-wrap items-center gap-x-3 gap-y-1 text-xs pt-2 ${isDark ? 'text-[#8fb0ae]' : 'text-[#5a727a]'}`}>
                        {siteConfig.heroHighlights.map((highlight, idx) => (
                          <React.Fragment key={`${highlight}-${idx}`}>
                            {idx > 0 && <span aria-hidden="true">·</span>}
                            <span>{highlight}</span>
                          </React.Fragment>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="lg:col-span-6">
                    {safeHeroImageUrl ? (
                      <div className={`h-full min-h-[280px] overflow-hidden rounded-2xl border p-2 ${
                        isDark ? 'border-[#1e293b] bg-[#111827]' : 'border-[#e2e8f0] bg-white'
                      }`}>
                        <img
                          src={safeHeroImageUrl}
                          alt={siteConfig.heroTitle}
                          className="h-full max-h-[380px] w-full rounded-xl object-cover"
                        />
                      </div>
                    ) : (
                      <div className={`h-full min-h-[280px] rounded-2xl border p-4 sm:p-6 ${
                        isDark ? 'border-[#1e293b] bg-[#111827]' : 'border-[#e2e8f0] bg-white'
                      }`}>
                        <div className="flex h-full flex-col gap-5">
                          <div className="flex items-center justify-between gap-3">
                            <div className="flex items-center gap-2.5">
                              <span className={`flex h-9 w-9 items-center justify-center rounded-xl ${
                                isDark ? 'bg-[#f59e0b] text-[#0b111e]' : 'bg-[#ea580c] text-white'
                              }`}>
                                <Calculator className="h-4 w-4" />
                              </span>
                              <div>
                                <p className={`text-sm font-bold ${isDark ? 'text-[#f8fafc]' : 'text-[#0f172a]'}`}>
                                  میزکار مالی
                                </p>
                                <p className={`text-[10px] ${isDark ? 'text-[#94a3b8]' : 'text-[#64748b]'}`}>
                                  نمای کلی کسب‌وکار
                                </p>
                              </div>
                            </div>
                            <span className={`rounded-full border px-2.5 py-1 text-[10px] font-semibold ${
                              isDark
                                ? 'border-[#1e293b] bg-[#162032] text-[#cbd5e1]'
                                : 'border-[#e2e8f0] bg-[#f8fafc] text-[#475569]'
                            }`}>
                              به‌روز
                            </span>
                          </div>

                          <div className="grid grid-cols-2 gap-3">
                            {[
                              { label: 'فروش این ماه', amount: '۲۴۸,۵۰۰,۰۰۰' },
                              { label: 'مانده نقد', amount: '۸۶,۲۰۰,۰۰۰' }
                            ].map(metric => (
                              <div
                                key={metric.label}
                                className={`rounded-xl border p-3 ${
                                  isDark ? 'border-[#1e293b] bg-[#162032]' : 'border-[#e2e8f0] bg-[#f8fafc]'
                                }`}
                              >
                                <p className={`text-[10px] ${isDark ? 'text-[#94a3b8]' : 'text-[#64748b]'}`}>
                                  {metric.label}
                                </p>
                                <p className={`mt-1 truncate text-sm font-black tabular-nums ${
                                  isDark ? 'text-[#f8fafc]' : 'text-[#0f172a]'
                                }`}>
                                  {metric.amount}
                                </p>
                              </div>
                            ))}
                          </div>

                          <div className={`flex h-28 min-h-24 flex-1 items-end gap-3 rounded-xl border px-5 pb-3 pt-5 ${
                            isDark ? 'border-[#1e293b] bg-[#0b111e]' : 'border-[#e2e8f0] bg-[#f8fafc]'
                          }`}>
                            {[38, 57, 44, 75, 61, 88, 70, 96, 78, 100].map((height, index) => (
                              <span
                                key={index}
                                className={`flex-1 rounded-t-sm ${
                                  index % 3 === 1
                                    ? isDark ? 'bg-[#38bdf8]' : 'bg-[#0284c7]'
                                    : isDark ? 'bg-[#f59e0b]' : 'bg-[#ea580c]'
                                }`}
                                style={{ height: `${height}%` }}
                                aria-hidden="true"
                              />
                            ))}
                          </div>

                          <div className={`flex items-center justify-between text-[10px] ${
                            isDark ? 'text-[#94a3b8]' : 'text-[#64748b]'
                          }`}>
                            <span>جریان نقدی ماهانه</span>
                            <span className="flex items-center gap-3">
                              <span className="flex items-center gap-1">
                                <i className={`h-2 w-2 rounded-full ${isDark ? 'bg-[#f59e0b]' : 'bg-[#ea580c]'}`} />
                                ورودی
                              </span>
                              <span className="flex items-center gap-1">
                                <i className={`h-2 w-2 rounded-full ${isDark ? 'bg-[#38bdf8]' : 'bg-[#0284c7]'}`} />
                                خروجی
                              </span>
                            </span>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* 4-column quantitative & capability strip below Hero */}
                <div
                  className={`mt-10 grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x lg:divide-x-reverse rounded-2xl border ${
                    isDark
                      ? 'border-[#23454c] bg-[#122329] divide-[#23454c]'
                      : 'border-[#dce8e7] bg-white divide-[#dce8e7]'
                  }`}
                >
                  {heroMetrics.map(metric => (
                    <div key={`${metric.value}-${metric.label}`} className="p-5 text-right">
                      <div className={`text-xl sm:text-2xl font-black tabular-nums ${isDark ? 'text-[#5fd3c6]' : 'text-[#1e877d]'}`}>
                        {metric.value}
                      </div>
                      <div className={`text-xs mt-1 leading-6 ${isDark ? 'text-[#b7d0ce]' : 'text-[#5a727a]'}`}>
                        {metric.label}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </section>
          );
        }

        if (sectionId === 'editorial') {
          return (
            <section
              key="editorial"
              id="editorial"
              className={`${isFirst ? 'pt-28' : 'py-12'} pb-12 px-4 sm:px-6 lg:px-8`}
            >
              <div className="max-w-7xl mx-auto">
                <div
                  className={`rounded-2xl border p-6 sm:p-10 space-y-5 text-right ${
                    isDark ? 'border-[#23454c] bg-[#122329]' : 'border-[#dce8e7] bg-white'
                  }`}
                >
                  <div className="space-y-2 max-w-3xl">
                    <p className={`text-xs font-semibold ${isDark ? 'text-[#67cfc4]' : 'text-[#1e877d]'}`}>
                      {siteConfig.editorialBadge}
                    </p>
                    <h2 className={`text-2xl sm:text-3xl font-black tracking-tight ${isDark ? 'text-white' : 'text-[#172b33]'}`}>
                      {siteConfig.editorialTitle}
                    </h2>
                  </div>
                  <div
                    className={`prose prose-sm sm:prose-base max-w-none leading-8 [&_h2]:font-black [&_h2]:text-xl [&_h2]:mt-5 [&_h2]:mb-2 [&_h3]:font-bold [&_h3]:text-lg [&_h3]:mt-4 [&_h3]:mb-2 [&_ul]:list-disc [&_ul]:pr-6 [&_ol]:list-decimal [&_ol]:pr-6 [&_blockquote]:border-r-4 [&_blockquote]:border-[#1e877d] [&_blockquote]:pr-4 [&_a]:text-[#1e877d] [&_a]:underline ${
                      isDark ? 'text-[#d0e4e2] [&_h2]:text-white [&_h3]:text-white [&_strong]:text-white [&_a]:text-[#5fd3c6]' : 'text-[#314a52] [&_h2]:text-[#172b33] [&_h3]:text-[#172b33]'
                    }`}
                    dangerouslySetInnerHTML={{ __html: sanitizedEditorialHtml }}
                  />
                </div>
              </div>
            </section>
          );
        }

        if (sectionId === 'capabilities') {
          return (
            <section
              key="capabilities"
              id="capabilities"
              className={`${isFirst ? 'pt-28' : 'py-16'} pb-16 px-4 sm:px-6 lg:px-8`}
            >
              <div className="max-w-7xl mx-auto space-y-10">
                <div className="max-w-2xl space-y-2 text-right">
                  <p className={`text-xs font-semibold ${isDark ? 'text-[#67cfc4]' : 'text-[#1e877d]'}`}>
                    {siteConfig.capabilitiesBadge}
                  </p>
                  <h2 className={`text-2xl sm:text-4xl font-black tracking-tight text-balance ${isDark ? 'text-white' : 'text-[#172b33]'}`}>
                    {siteConfig.capabilitiesTitle}
                  </h2>
                  <p className={`text-sm sm:text-base leading-7 ${isDark ? 'text-[#b7d0ce]' : 'text-[#4c646c]'}`}>
                    {siteConfig.capabilitiesSubtitle}
                  </p>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                  {capabilities.map(item => {
                    const Icon = item.icon;
                    return (
                      <div
                        key={`${item.index}-${item.title}`}
                        className={`${item.span} rounded-2xl border p-6 flex flex-col justify-between gap-6 transition-colors ${
                          isDark
                            ? 'border-[#23454c] bg-[#122329] hover:border-[#2aa99d]/60'
                            : 'border-[#dce8e7] bg-white hover:border-[#2aa99d]/70'
                        }`}
                      >
                        <div className="space-y-3 text-right">
                          <div className="flex items-center justify-between">
                            <span className={`text-xs font-mono tabular-nums ${isDark ? 'text-[#67cfc4]' : 'text-[#1e877d]'}`}>
                              {item.index}.
                            </span>
                            <Icon className={`w-5 h-5 ${isDark ? 'text-[#8fb0ae]' : 'text-[#5a727a]'}`} />
                          </div>
                          <h3 className={`text-lg font-bold ${isDark ? 'text-white' : 'text-[#172b33]'}`}>
                            {item.title}
                          </h3>
                          <p className={`text-sm leading-7 ${isDark ? 'text-[#b7d0ce]' : 'text-[#4c646c]'}`}>
                            {item.description}
                          </p>
                        </div>

                        <div className={`pt-4 border-t flex items-center justify-between gap-4 text-xs ${
                          isDark ? 'border-[#23454c] text-[#8fb0ae]' : 'border-[#edf2f1] text-[#5a727a]'
                        }`}>
                          <span>{item.detail}</span>
                          <button
                            type="button"
                            onClick={() => onEnterAccounting(item.moduleId, 'classic')}
                            className={`font-bold whitespace-nowrap shrink-0 hover:underline cursor-pointer ${
                              isDark ? 'text-[#5fd3c6]' : 'text-[#1e877d]'
                            }`}
                          >
                            باز کردن بخش
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </section>
          );
        }

        if (sectionId === 'guilds') {
          return (
            <section
              key="guilds"
              id="guilds"
              className={`${isFirst ? 'pt-28' : 'py-16'} pb-16 px-4 sm:px-6 lg:px-8`}
            >
              <div className="max-w-7xl mx-auto space-y-12">
                <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
                  <div className="max-w-2xl space-y-2 text-right">
                    <p className={`text-xs font-semibold ${isDark ? 'text-[#67cfc4]' : 'text-[#1e877d]'}`}>
                      متناسب با ساختار کسب‌وکار و تیم شما
                    </p>
                    <h2 className={`text-2xl sm:text-4xl font-black tracking-tight text-balance ${isDark ? 'text-white' : 'text-[#172b33]'}`}>
                      پیکربندی اختصاصی برای اصناف و تفکیک نقش‌های سازمانی
                    </h2>
                  </div>

                  <div
                    className={`inline-flex flex-wrap items-center gap-1 p-1 rounded-xl border ${
                      isDark ? 'border-[#23454c] bg-[#122329]' : 'border-[#dce8e7] bg-white'
                    }`}
                    role="tablist"
                    aria-label="فیلتر اصناف"
                  >
                    {(Object.keys(guildHighlights) as GuildCategory[]).map(key => {
                      const isActive = activeGuild === key;
                      return (
                        <button
                          key={key}
                          type="button"
                          role="tab"
                          aria-selected={isActive}
                          onClick={() => setActiveGuild(key)}
                          className={`px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                            isActive
                              ? 'bg-[#1e877d] text-white'
                              : isDark
                                ? 'text-[#b7d0ce] hover:text-white'
                                : 'text-[#4c646c] hover:text-[#172b33]'
                          }`}
                        >
                          {guildHighlights[key].label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <p className={`text-sm sm:text-base max-w-3xl leading-7 ${isDark ? 'text-[#b7d0ce]' : 'text-[#4c646c]'}`}>
                  {selectedGuild.summary}
                </p>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                  {selectedGuild.items.map(card => (
                    <div
                      key={card.title}
                      className={`rounded-2xl border p-6 space-y-3 text-right ${
                        isDark ? 'border-[#23454c] bg-[#122329]' : 'border-[#dce8e7] bg-white'
                      }`}
                    >
                      <div className={`text-xs font-semibold ${isDark ? 'text-[#d4bd70]' : 'text-[#967b2f]'}`}>
                        {card.focus}
                      </div>
                      <h3 className={`text-base font-bold ${isDark ? 'text-white' : 'text-[#172b33]'}`}>
                        {card.title}
                      </h3>
                      <p className={`text-sm leading-7 ${isDark ? 'text-[#b7d0ce]' : 'text-[#5a727a]'}`}>
                        {card.subtitle}
                      </p>
                    </div>
                  ))}
                </div>

                {/* Team Role Matrix */}
                <div
                  className={`rounded-2xl border overflow-hidden ${
                    isDark ? 'border-[#23454c] bg-[#122329]' : 'border-[#dce8e7] bg-white'
                  }`}
                >
                  <div className={`px-6 py-4 border-b flex items-center justify-between ${isDark ? 'border-[#23454c]' : 'border-[#dce8e7]'}`}>
                    <h3 className={`text-base font-bold ${isDark ? 'text-white' : 'text-[#172b33]'}`}>
                      سطوح دسترسی استاندارد اعضای سازمان
                    </h3>
                    <span className={`text-xs ${isDark ? 'text-[#8fb0ae]' : 'text-[#5a727a]'}`}>
                      دعوت همکاران با ایمیل و تفکیک وظایف
                    </span>
                  </div>
                  <div className={`divide-y ${isDark ? 'divide-[#23454c]' : 'divide-[#edf2f1]'}`}>
                    {roles.map(role => (
                      <div key={role.title} className="px-6 py-4 grid grid-cols-1 md:grid-cols-12 gap-2 items-center text-right">
                        <div className={`md:col-span-4 text-sm font-bold ${isDark ? 'text-white' : 'text-[#172b33]'}`}>
                          {role.title}
                        </div>
                        <div className={`md:col-span-8 text-sm ${isDark ? 'text-[#b7d0ce]' : 'text-[#4c646c]'}`}>
                          {role.scope}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </section>
          );
        }

        if (sectionId === 'pricing') {
          return (
            <section
              key="pricing"
              id="pricing"
              className={`${isFirst ? 'pt-28' : 'py-16'} pb-16 px-4 sm:px-6 lg:px-8`}
            >
              <div className="max-w-7xl mx-auto space-y-10">
                <div className="max-w-2xl space-y-2 text-right">
                  <p className={`text-xs font-semibold ${isDark ? 'text-[#67cfc4]' : 'text-[#1e877d]'}`}>
                    {siteConfig.pricingBadge}
                  </p>
                  <h2 className={`text-2xl sm:text-4xl font-black tracking-tight text-balance ${isDark ? 'text-white' : 'text-[#172b33]'}`}>
                    {siteConfig.pricingTitle}
                  </h2>
                  <p className={`text-sm sm:text-base leading-7 ${isDark ? 'text-[#b7d0ce]' : 'text-[#4c646c]'}`}>
                    {siteConfig.pricingSubtitle}
                  </p>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                  {plans.map(plan => (
                    <div
                      key={plan.name}
                      className={`rounded-2xl border p-6 flex flex-col justify-between gap-6 text-right ${
                        plan.highlighted
                          ? isDark
                            ? 'border-[#2aa99d] bg-[#142b31]'
                            : 'border-[#1e877d] bg-white'
                          : isDark
                            ? 'border-[#23454c] bg-[#122329]'
                            : 'border-[#dce8e7] bg-white'
                      }`}
                    >
                      <div className="space-y-4">
                        <div className="space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <h3 className={`text-lg font-bold ${isDark ? 'text-white' : 'text-[#172b33]'}`}>
                              {plan.name}
                            </h3>
                            {plan.highlighted && (
                              <span className={`text-xs font-bold ${isDark ? 'text-[#5fd3c6]' : 'text-[#1e877d]'}`}>
                                پیشنهاد اصلی
                              </span>
                            )}
                          </div>
                          <p className={`text-xs leading-6 ${isDark ? 'text-[#8fb0ae]' : 'text-[#5a727a]'}`}>
                            {plan.audience}
                          </p>
                        </div>

                        <div className={`py-4 border-y ${isDark ? 'border-[#23454c]' : 'border-[#edf2f1]'}`}>
                          <div className={`text-xl font-black ${isDark ? 'text-white' : 'text-[#172b33]'}`}>
                            {plan.price}
                          </div>
                          <div className={`text-xs mt-1 ${isDark ? 'text-[#8fb0ae]' : 'text-[#5a727a]'}`}>
                            {plan.cadence}
                          </div>
                        </div>

                        <ul className="space-y-2.5 text-sm">
                          {plan.features.map(feature => (
                            <li key={feature} className="flex items-start gap-2.5">
                              <Check className={`w-4 h-4 shrink-0 mt-1 ${isDark ? 'text-[#5fd3c6]' : 'text-[#1e877d]'}`} />
                              <span className={isDark ? 'text-[#d0e4e2]' : 'text-[#314a52]'}>{feature}</span>
                            </li>
                          ))}
                        </ul>
                      </div>

                      <button
                        type="button"
                        onClick={() => onEnterAccounting('dashboard', 'classic')}
                        className={`w-full py-2 px-4 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                          plan.highlighted
                            ? 'bg-[#1e877d] hover:bg-[#187067] text-white'
                            : isDark
                              ? 'border border-[#23454c] bg-[#162d34] hover:bg-[#1c3942] text-white'
                              : 'border border-[#dce8e7] bg-[#f6f9f9] hover:bg-[#eaf2f1] text-[#172b33]'
                        }`}
                      >
                        {currentUser ? 'بازگشت به میزکار مالی' : 'شروع استفاده از هابینو'}
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </section>
          );
        }

        if (sectionId === 'security') {
          return (
            <section
              key="security"
              id="security"
              className={`${isFirst ? 'pt-28' : 'py-16'} pb-16 px-4 sm:px-6 lg:px-8`}
            >
              <div className="max-w-7xl mx-auto space-y-10">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                  <div className={`rounded-2xl border p-6 space-y-2 text-right ${isDark ? 'border-[#23454c] bg-[#122329]' : 'border-[#dce8e7] bg-white'}`}>
                    <Lock className={`w-5 h-5 ${isDark ? 'text-[#5fd3c6]' : 'text-[#1e877d]'}`} />
                    <h3 className={`text-base font-bold ${isDark ? 'text-white' : 'text-[#172b33]'}`}>
                      محرمانگی و ایزوله‌سازی اطلاعات
                    </h3>
                    <p className={`text-sm leading-7 ${isDark ? 'text-[#b7d0ce]' : 'text-[#4c646c]'}`}>
                      داده‌های هر شرکت در فضای مستقل نگهداری می‌شود و دسترسی پشتیبانی فقط با مجوز زمان‌دار و ثبت‌شده توسط مالک امکان‌پذیر است.
                    </p>
                  </div>

                  <div className={`rounded-2xl border p-6 space-y-2 text-right ${isDark ? 'border-[#23454c] bg-[#122329]' : 'border-[#dce8e7] bg-white'}`}>
                    <ShieldCheck className={`w-5 h-5 ${isDark ? 'text-[#5fd3c6]' : 'text-[#1e877d]'}`} />
                    <h3 className={`text-base font-bold ${isDark ? 'text-white' : 'text-[#172b33]'}`}>
                      کنترل تراز و صحت اسناد
                    </h3>
                    <p className={`text-sm leading-7 ${isDark ? 'text-[#b7d0ce]' : 'text-[#4c646c]'}`}>
                      ثبت فاکتور، تغییر موجودی و صدور آرتیکل‌های دفتر کل به‌صورت یکپارچه انجام می‌شود تا هیچ سند نیمه‌کاره یا ناترازی ثبت نشود.
                    </p>
                  </div>

                  <div className={`rounded-2xl border p-6 space-y-2 text-right ${isDark ? 'border-[#23454c] bg-[#122329]' : 'border-[#dce8e7] bg-white'}`}>
                    <Wallet className={`w-5 h-5 ${isDark ? 'text-[#5fd3c6]' : 'text-[#1e877d]'}`} />
                    <h3 className={`text-base font-bold ${isDark ? 'text-white' : 'text-[#172b33]'}`}>
                      نسخه پشتیبان و مالکیت داده
                    </h3>
                    <p className={`text-sm leading-7 ${isDark ? 'text-[#b7d0ce]' : 'text-[#4c646c]'}`}>
                      در هر زمان می‌توانید از تمام اسناد، فاکتورها، مخاطبان و صورت‌های مالی خود نسخه پشتیبان کامل و خروجی استاندارد تهیه کنید.
                    </p>
                  </div>
                </div>

                <div
                  className={`rounded-2xl border p-8 sm:p-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6 ${
                    isDark ? 'border-[#23454c] bg-[#122329]' : 'border-[#dce8e7] bg-white'
                  }`}
                >
                  <div className="space-y-2 text-right max-w-2xl">
                    <h2 className={`text-xl sm:text-3xl font-black ${isDark ? 'text-white' : 'text-[#172b33]'}`}>
                      {siteConfig.securityCtaTitle}
                    </h2>
                    <p className={`text-sm sm:text-base leading-7 ${isDark ? 'text-[#b7d0ce]' : 'text-[#4c646c]'}`}>
                      {siteConfig.securityCtaSubtitle}
                    </p>
                  </div>
                  <button
                    type="button"
                    data-hero-cta="true"
                    onClick={() => onEnterAccounting('dashboard', 'classic')}
                    className="px-7 py-3.5 rounded-xl bg-[#1e877d] hover:bg-[#187067] text-white text-sm font-bold whitespace-nowrap shrink-0 inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <span>{currentUser ? 'بازگشت به میزکار مالی' : siteConfig.securityCtaButton}</span>
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </section>
          );
        }

        return null;
      })}

      {/* Quiet Footer */}
      <footer className={`border-t py-8 px-4 sm:px-6 lg:px-8 ${isDark ? 'border-[#23454c] bg-[#0b161a]' : 'border-[#dce8e7] bg-white'}`}>
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4 text-xs">
          <div className="flex items-center gap-2">
            <Building2 className="w-4 h-4 text-[#1e877d]" />
            <HabinoBrandLogo className="h-10 w-10" variant="raster" />
            <span className={`font-bold ${isDark ? 'text-white' : 'text-[#172b33]'}`}>{siteConfig.brandName}</span>
            <span aria-hidden="true" className="text-slate-400">·</span>
            <span className={isDark ? 'text-[#8fb0ae]' : 'text-[#5a727a]'}>
              {siteConfig.footerTagline}
            </span>
          </div>
          <div className={`flex items-center gap-5 ${isDark ? 'text-[#8fb0ae]' : 'text-[#5a727a]'}`}>
            {siteConfig.visibleSections.capabilities && (
              <button type="button" onClick={() => scrollToSection('capabilities')} className="hover:underline cursor-pointer">
                امکانات
              </button>
            )}
            {siteConfig.visibleSections.pricing && (
              <button type="button" onClick={() => scrollToSection('pricing')} className="hover:underline cursor-pointer">
                تعرفه‌ها
              </button>
            )}
            <button
              type="button"
              onClick={() => (currentUser ? onEnterAccounting('dashboard', 'classic') : onOpenLogin())}
              className="hover:underline cursor-pointer"
            >
              {currentUser ? 'بازگشت به میزکار مالی' : 'ورود کاربران'}
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
};

export default HabinoLandingPage;
