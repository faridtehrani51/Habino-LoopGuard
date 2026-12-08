import React, { useEffect, useState } from 'react';
import { useAccounting } from '../lib/store';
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

interface HabinoLandingPageProps {
  onEnterAccounting: (module?: string, viewMode?: 'desktop' | 'classic') => void;
  onOpenLogin: () => void;
}

type GuildCategory = 'all' | 'retail' | 'service' | 'project';

export const HabinoLandingPage: React.FC<HabinoLandingPageProps> = ({
  onEnterAccounting,
  onOpenLogin
}) => {
  const { currentUser, activeTenant } = useAccounting();

  const [landingTheme, setLandingTheme] = useState<'light' | 'dark'>(() => {
    const preference = localStorage.getItem('habino_desktop_theme') || localStorage.getItem('habino_landing_theme');
    if (preference === 'dark' || preference === 'light') return preference;
    return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [navScrolled, setNavScrolled] = useState(false);
  const [activeGuild, setActiveGuild] = useState<GuildCategory>('all');

  const isDark = landingTheme === 'dark';

  const toggleTheme = () => {
    const nextTheme = isDark ? 'light' : 'dark';
    setLandingTheme(nextTheme);
    localStorage.setItem('habino_desktop_theme', nextTheme);
    localStorage.setItem('habino_landing_theme', nextTheme);
    document.documentElement.classList.toggle('dark', nextTheme === 'dark');
    document.documentElement.dataset.theme = nextTheme;
    document.documentElement.style.colorScheme = nextTheme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', nextTheme === 'dark' ? '#0B111E' : '#F8FAFC');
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

    const previousBodyOverflow = document.body.style.overflow;
    const previousOverscrollBehaviorY = document.documentElement.style.overscrollBehaviorY;
    const syncMobileScrollLock = () => {
      const shouldLockScroll = window.innerWidth < 1024;
      document.body.style.overflow = shouldLockScroll ? 'hidden' : previousBodyOverflow;
      document.documentElement.style.overscrollBehaviorY = shouldLockScroll
        ? 'none'
        : previousOverscrollBehaviorY;
    };

    syncMobileScrollLock();
    window.addEventListener('resize', syncMobileScrollLock);
    return () => {
      window.removeEventListener('resize', syncMobileScrollLock);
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

  const capabilities = [
    {
      index: '۰۱',
      title: 'صدور فاکتور رسمی و فروش سریع',
      description: 'صدور فاکتور فروش، برگشت از فروش و پیش‌فاکتور با محاسبه دقیق تخفیف، مالیات بر ارزش افزوده و چاپ استاندارد A4 و A5.',
      detail: 'ثبت هم‌زمان سند دفتر کل، کاردکس طرف‌حساب و خروج انبار',
      icon: FileText,
      moduleId: 'invoices',
      span: 'lg:col-span-2'
    },
    {
      index: '۰۲',
      title: 'انبارداری و میانگین موزون واقعی',
      description: 'کنترل موجودی ریالی و تعدادی کالا با محاسبه خودکار بهای تمام‌شده کالای فروش‌رفته (COGS) و جلوگیری از فروش منفی.',
      detail: 'کاردکس تعدادی · پشتیبانی از بارکد · افتتاحیه دوره',
      icon: Package,
      moduleId: 'inventory',
      span: 'lg:col-span-1'
    },
    {
      index: '۰۳',
      title: 'مدیریت چک صیادی و خزانه‌داری',
      description: 'ثبت کامل چرخه چک‌های دریافتی و پرداختی، سررسید، خرج‌کرد، وصول یا برگشت با اتصال مستقیم به حساب‌های بانکی و صندوق.',
      detail: 'هشدار سررسید · تطبیق بانک · کنترل مانده نقد',
      icon: CreditCard,
      moduleId: 'checks',
      span: 'lg:col-span-1'
    },
    {
      index: '۰۴',
      title: 'دفتر کل دوبل و صورت‌های مالی',
      description: 'تولید خودکار اسناد حسابداری بر پایه کدینگ ۵رقمی استاندارد، تراز آزمایشی چندستونی، سود و زیان و ترازنامه لحظه‌ای.',
      detail: 'تراز خودکار بدهکار و بستانکار · بستن حساب‌های موقت',
      icon: BookOpen,
      moduleId: 'reports',
      span: 'lg:col-span-2'
    },
    {
      index: '۰۵',
      title: 'فروش اقساطی و کاردکس تفصیلی اشخاص',
      description: 'زمان‌بندی خودکار اقساط، رصد مطالبات معوق و مشاهده ریزگردش بدهی و بستانکاری مشتریان و تأمین‌کنندگان.',
      detail: 'صورتحساب چاپی طرف‌حساب · حساب تفصیلی شناور',
      icon: Users,
      moduleId: 'clients',
      span: 'lg:col-span-1'
    },
    {
      index: '۰۶',
      title: 'کارکرد آفلاین و همگام‌سازی ابری',
      description: 'ادامه ثبت فاکتور و تراکنش حتی هنگام قطعی اینترنت روی موبایل و دسکتاپ با صف همگام‌سازی امن بین دستگاه‌ها.',
      detail: 'ذخیره محلی رمزنگاری‌شده · بازیابی ابری لحظه‌ای',
      icon: RefreshCw,
      moduleId: 'dashboard',
      span: 'lg:col-span-2'
    }
  ];

  const guildHighlights: Record<GuildCategory, {
    label: string;
    summary: string;
    items: Array<{ title: string; subtitle: string; focus: string }>;
  }> = {
    all: {
      label: 'همه کسب‌وکارها',
      summary: 'ساختار حسابداری هابینو متناسب با نوع فعالیت کسب‌وکار شما چیده می‌شود تا فقط ابزارهای مورد نیازتان را ببینید.',
      items: [
        { title: 'فروشگاه‌ها و پخش کالا', subtitle: 'لوازم خانگی، آرایشی، موبایل، پوشاک و داروخانه', focus: 'تمرکز بر فاکتور سریع، بارکد و انبار دقیق' },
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

  const plans = [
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
  ];

  const heroMetrics = [
    { value: '۹۰ ثانیه', label: 'زمان صدور فاکتور رسمی و ثبت سند' },
    { value: '۱۰۰٪ تراز', label: 'کنترل خودکار تعادل دفاتر دوبل' },
    { value: '۳۰ روز', label: 'دوره رایگان شروع بدون محدودیت هسته' },
    { value: '۲۴/۷ آفلاین', label: 'ثبت سند بدون نیاز به اینترنت پایدار' }
  ];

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
            className="flex items-center gap-2.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span className="w-9 h-9 rounded-xl bg-[#1e877d] text-white font-black text-lg flex items-center justify-center">
              هـ
            </span>
            <span className={`text-lg font-black tracking-tight ${isDark ? 'text-white' : 'text-[#172b33]'}`}>
              هابینو حسابداری
            </span>
          </button>

          {/* Zone 2: 4 clean text navigation links */}
          <nav className={`hidden lg:flex items-center gap-7 text-sm font-medium ${isDark ? 'text-[#b7d0ce]' : 'text-[#4c646c]'}`}>
            <button
              type="button"
              onClick={() => scrollToSection('capabilities')}
              className="whitespace-nowrap shrink-0 hover:text-[#2aa99d] hover:underline underline-offset-8 transition-colors cursor-pointer"
            >
              امکانات حسابداری
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('guilds')}
              className="whitespace-nowrap shrink-0 hover:text-[#2aa99d] hover:underline underline-offset-8 transition-colors cursor-pointer"
            >
              اصناف و نقش‌ها
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('pricing')}
              className="whitespace-nowrap shrink-0 hover:text-[#2aa99d] hover:underline underline-offset-8 transition-colors cursor-pointer"
            >
              تعرفه‌ها
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('security')}
              className="whitespace-nowrap shrink-0 hover:text-[#2aa99d] hover:underline underline-offset-8 transition-colors cursor-pointer"
            >
              امنیت و آفلاین
            </button>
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
            <span className="font-black text-lg">هابینو حسابداری</span>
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
              className="w-full py-3.5 px-4 rounded-xl bg-[#1e877d] hover:bg-[#187067] text-white text-sm font-bold text-center"
            >
              {currentUser ? 'بازگشت به میزکار مالی' : 'ورود به پنل حسابداری'}
            </button>
            <button
              type="button"
              onClick={() => {
                onOpenLogin();
                setMobileMenuOpen(false);
              }}
              className="w-full py-3 px-4 rounded-xl border border-slate-700 bg-slate-900 text-slate-100 text-sm font-semibold text-center"
            >
              {currentUser ? `حساب کاربری: ${currentUser.fullName}` : 'ورود یا ثبت‌نام حساب کاربری'}
            </button>
            <div className="pt-4 border-t border-slate-800 flex flex-col gap-2 text-sm text-slate-200">
              <button type="button" onClick={() => scrollToSection('capabilities')} className="text-right py-2">
                امکانات حسابداری
              </button>
              <button type="button" onClick={() => scrollToSection('guilds')} className="text-right py-2">
                اصناف و نقش‌ها
              </button>
              <button type="button" onClick={() => scrollToSection('pricing')} className="text-right py-2">
                تعرفه‌ها
              </button>
              <button type="button" onClick={() => scrollToSection('security')} className="text-right py-2">
                امنیت و کارکرد آفلاین
              </button>
            </div>
          </div>

          <p className="text-center text-xs text-slate-400 pt-4 border-t border-slate-800">
            نرم‌افزار جامع حسابداری ابری هابینو
          </p>
        </div>
      )}

      {/* 1. HERO SECTION */}
      <section id="hero" className="pt-28 pb-14 px-4 sm:px-6 lg:px-8">
        <div className="max-w-7xl mx-auto">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-center text-right space-y-6">
              <p className={`text-xs font-semibold ${isDark ? 'text-[#67cfc4]' : 'text-[#1e877d]'}`}>
                نرم‌افزار جامع حسابداری ابری · ویژه کسب‌وکارهای ایرانی
              </p>

              <h1
                className={`font-black leading-[1.2] tracking-tight text-balance ${
                  isDark ? 'text-white' : 'text-[#172b33]'
                }`}
                style={{ fontSize: 'clamp(2.1rem, 3.8vw, 3.35rem)' }}
              >
                حسابداری دقیق، ساده و قابل‌اتکا برای مدیریت مالی کسب‌وکار شما
              </h1>

              <p className={`text-base sm:text-lg leading-8 max-w-2xl ${isDark ? 'text-[#b7d0ce]' : 'text-[#4c646c]'}`}>
                صدور فاکتور رسمی، کنترل موجودی انبار با میانگین موزون، پیگیری چک‌های صیادی و اقساط، و صدور خودکار اسناد دفتر کل دوبل — حتی هنگام قطعی اینترنت.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => onEnterAccounting('dashboard', 'classic')}
                  className="px-6 py-3.5 rounded-xl bg-[#1e877d] hover:bg-[#187067] text-white text-sm font-bold inline-flex items-center gap-2 transition-colors cursor-pointer"
                >
                  <span>{currentUser ? 'بازگشت به میزکار مالی' : 'شروع ۳۰ روزه رایگان'}</span>
                  <ArrowLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => currentUser
                    ? onEnterAccounting('dashboard', 'classic')
                    : onOpenLogin()}
                  className={`px-5 py-3.5 rounded-xl border text-sm font-semibold transition-colors cursor-pointer ${
                    isDark
                      ? 'border-[#23454c] bg-[#122329] text-[#e7f3f1] hover:bg-[#193038]'
                      : 'border-[#dce8e7] bg-white text-[#172b33] hover:bg-slate-50'
                  }`}
                >
                  {currentUser && activeTenant
                    ? `بازگشت به میزکار مالی · ${activeTenant.name}`
                    : 'ورود به حساب سازمان'}
                </button>
              </div>

              <div className={`flex flex-wrap items-center gap-x-3 gap-y-1 text-xs pt-2 ${isDark ? 'text-[#8fb0ae]' : 'text-[#5a727a]'}`}>
                <span>ثبت خودکار اسناد دوبل</span>
                <span aria-hidden="true">·</span>
                <span>کارکرد آفلاین روی موبایل و رایانه</span>
                <span aria-hidden="true">·</span>
                <span>جداسازی کامل اطلاعات هر شرکت</span>
              </div>
            </div>

            <div className="lg:col-span-6">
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
              <div key={metric.label} className="p-5 text-right">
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

      {/* 2. CORE ACCOUNTING CAPABILITIES (Asymmetric Bento) */}
      <section id="capabilities" className="py-16 px-4 sm:px-6 lg:px-8">
        <div className="max-w-7xl mx-auto space-y-10">
          <div className="max-w-2xl space-y-2 text-right">
            <p className={`text-xs font-semibold ${isDark ? 'text-[#67cfc4]' : 'text-[#1e877d]'}`}>
              امکانات هسته حسابداری
            </p>
            <h2 className={`text-2xl sm:text-4xl font-black tracking-tight text-balance ${isDark ? 'text-white' : 'text-[#172b33]'}`}>
              هر آنچه برای نظم مالی و حسابرسی دقیق نیاز دارید
            </h2>
            <p className={`text-sm sm:text-base leading-7 ${isDark ? 'text-[#b7d0ce]' : 'text-[#4c646c]'}`}>
              تمام ماژول‌ها مستقیماً به دفتر کل متصل‌اند؛ با ثبت یک فاکتور یا چک، حساب مشتری، موجودی انبار و ترازنامه هم‌زمان به‌روز می‌شوند.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {capabilities.map(item => {
              const Icon = item.icon;
              return (
                <div
                  key={item.index}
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

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="section-divider" />
      </div>

      {/* 3. INDUSTRIES & TEAM ROLES */}
      <section id="guilds" className="py-16 px-4 sm:px-6 lg:px-8">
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

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="section-divider" />
      </div>

      {/* 4. PRICING TIERS */}
      <section id="pricing" className="py-16 px-4 sm:px-6 lg:px-8">
        <div className="max-w-7xl mx-auto space-y-10">
          <div className="max-w-2xl space-y-2 text-right">
            <p className={`text-xs font-semibold ${isDark ? 'text-[#67cfc4]' : 'text-[#1e877d]'}`}>
              بسته‌های اشتراک
            </p>
            <h2 className={`text-2xl sm:text-4xl font-black tracking-tight text-balance ${isDark ? 'text-white' : 'text-[#172b33]'}`}>
              شروع ۳۰ روزه رایگان، ارتقای ماژولار بر اساس نیاز
            </h2>
            <p className={`text-sm sm:text-base leading-7 ${isDark ? 'text-[#b7d0ce]' : 'text-[#4c646c]'}`}>
              تمام شرکت‌های جدید با دسترسی کامل هسته حسابداری شروع می‌کنند و در صورت نیاز می‌توانند افزونه‌های تخصصی را جداگانه فعال نمایند.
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
                  className={`w-full py-3 px-4 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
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

      {/* 5. SECURITY & FINAL CONVERSION */}
      <section id="security" className="py-16 px-4 sm:px-6 lg:px-8">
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
                آماده شروع حسابداری منظم در شرکت خود هستید؟
              </h2>
              <p className={`text-sm sm:text-base leading-7 ${isDark ? 'text-[#b7d0ce]' : 'text-[#4c646c]'}`}>
                هم‌اکنون وارد فضای کاری شوید، دوره ۳۰ روزه رایگان را فعال کنید و اولین فاکتور یا تراز افتتاحیه خود را ثبت نمایید.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onEnterAccounting('dashboard', 'classic')}
              className="px-7 py-3.5 rounded-xl bg-[#1e877d] hover:bg-[#187067] text-white text-sm font-bold whitespace-nowrap shrink-0 inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <span>{currentUser ? 'بازگشت به میزکار مالی' : 'ورود به نرم‌افزار حسابداری'}</span>
              <ArrowLeft className="w-4 h-4" />
            </button>
          </div>
        </div>
      </section>

      {/* Quiet Footer */}
      <footer className={`border-t py-8 px-4 sm:px-6 lg:px-8 ${isDark ? 'border-[#23454c] bg-[#0b161a]' : 'border-[#dce8e7] bg-white'}`}>
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4 text-xs">
          <div className="flex items-center gap-2">
            <Building2 className="w-4 h-4 text-[#1e877d]" />
            <span className={`font-bold ${isDark ? 'text-white' : 'text-[#172b33]'}`}>هابینو حسابداری</span>
            <span aria-hidden="true" className="text-slate-400">·</span>
            <span className={isDark ? 'text-[#8fb0ae]' : 'text-[#5a727a]'}>
              نرم‌افزار جامع حسابداری ابری و آفلاین
            </span>
          </div>
          <div className={`flex items-center gap-5 ${isDark ? 'text-[#8fb0ae]' : 'text-[#5a727a]'}`}>
            <button type="button" onClick={() => scrollToSection('capabilities')} className="hover:underline cursor-pointer">
              امکانات
            </button>
            <button type="button" onClick={() => scrollToSection('pricing')} className="hover:underline cursor-pointer">
              تعرفه‌ها
            </button>
            <button
              type="button"
              onClick={() => currentUser
                ? onEnterAccounting('dashboard', 'classic')
                : onOpenLogin()}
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
