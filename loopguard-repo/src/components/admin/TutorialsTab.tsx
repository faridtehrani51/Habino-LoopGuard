import React, { useState } from 'react';
import {
  BookOpen,
  HelpCircle,
  Video,
  FileText,
  CheckCircle2,
  Mic,
  Camera,
  Cpu,
  Brain,
  CreditCard,
  TrendingUp,
  ShieldCheck,
  Search,
  ExternalLink,
  ChevronDown,
  ChevronUp,
  AlertTriangle,
  Layers,
  Sparkles
} from 'lucide-react';

interface TutorialItem {
  id: string;
  category: 'accounting' | 'voice_synapse' | 'ocr' | 'checks' | 'cfo' | 'security';
  title: string;
  duration: string;
  summary: string;
  badge: string;
  steps: string[];
  keyRules?: string[];
  sampleEntry?: {
    debit: string;
    credit: string;
    tag?: string;
  };
}

export const TutorialsTab: React.FC = () => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [expandedTutorialId, setExpandedTutorialId] = useState<string | null>('tut-1');

  const categories = [
    { id: 'all', label: 'همه آموزش‌ها' },
    { id: 'accounting', label: 'قوانین ۹‌گانه و دفاتر دوبل' },
    { id: 'voice_synapse', label: 'هوش صوتی سیناپس (SiraFlow)' },
    { id: 'ocr', label: 'خط لوله OCR و اسناد' },
    { id: 'checks', label: 'چک‌های صیادی و اقساط' },
    { id: 'cfo', label: 'تحلیل نقدینگی و CFO' },
    { id: 'security', label: 'امنیت و چندمستأجری' }
  ];

  const tutorials: TutorialItem[] = [
    {
      id: 'tut-1',
      category: 'accounting',
      title: 'قوانین ۹‌گانه ثبت اسناد مالی و دفتر کل در هابینو',
      duration: '۵ دقیقه مطالعه',
      summary: 'اصول اتمیک ثبت، اصلاح و حذف اسناد حسابداری بدون باقی ماندن رکوردهای یتیم.',
      badge: 'قوانین هسته (Core Rules)',
      steps: [
        '۱. مخاطب (طرف حساب) همیشه اجباری است و سند بدون انتخاب مخاطب هرگز ثبت نمی‌شود.',
        '۲. ثبت سند به صورت اتمیک در جدول اسناد، دفتر کل و حساب اشخاص اعمال می‌گردد.',
        '۳. پروژه صرفاً برچسب (Tag) تحلیلی است و حساب مجزای دفتر کل ندارد.',
        '۴. حذف و ویرایش اسناد باید به صورت آبشاری (Cascade) و بدون باقی گذاشتن رکورد یتیم انجام گیرد.',
        '۵. پیش‌پرداخت پروژه در حساب کارفرما با برچسب پروژه ثبت و در دفتر کل منعکس می‌شود.',
        '۶. سود پروژه پس از بستن، به حساب سود سیستم منتقل شده و دوباره در دوره محاسبه نمی‌شود.'
      ],
      keyRules: [
        'هیچ سندی بدون مخاطب ثبت نشود',
        'مبالغ بدهکار و بستانکار در اسناد دوبل باید کاملاً متوازن باشند',
        'ویرایش سند ابتدا نسخه قبلی را کاملاً حذف کرده و نسخه جدید را با همان UUID می‌سازد'
      ],
      sampleEntry: {
        debit: 'بانک / صندوق / اسناد دریافتنی',
        credit: 'کارفرما (مخاطب انتخاب‌شده)',
        tag: 'پروژه تجاری آلفا'
      }
    },
    {
      id: 'tut-2',
      category: 'voice_synapse',
      title: 'کار با هوش صوتی سیناپس (SiraFlow) و احراز هویت صوتی',
      duration: '۴ دقیقه',
      summary: 'نحوه مکالمه بلادرنگ، پروتکل تایید صوتی دوبل و شنود پیوسته بدون قطع نشست.',
      badge: 'پروتکل صوتی (Voice Protocol)',
      steps: [
        '۱. جهت دسترسی به ابزارهای مالی حساس، عبارت رمز «سیناپس، مدیریت وارد شد» را بیان کنید.',
        '۲. ابزارهای خواندنی (مانند گزارش نقدینگی، سود یا فاکتورها) مستقیماً به صورت خلاصه صوتی بیان می‌شوند.',
        '۳. ابزارهای نوشتنی یا اسناد بالای ۱۰ میلیون تومان نیازمند تایید صوتی صریح «بله، تایید است ثبت کن» هستند.',
        '۴. قابلیت شنود پیوسته (Hot-Mic) را می‌توانید برای تعامل پشت‌سرهم بدون کلیک فعال نمایید.',
        '۵. در هر لحظه می‌توانید با صحبت کردن پاسخ گوینده را قطع کنید (Barge-in Enabled).'
      ],
      keyRules: [
        'خلاصه‌گویی حداکثر در ۳۰ ثانیه برای پاسخ‌های صوتی',
        'قفل خودکار ابزارها در صورت عدم فعالیت پس از ۵ دقیقه',
        'حفظ موجودیت قبلی (Context State) در حافظه کوتاه‌مدت مدل'
      ]
    },
    {
      id: 'tut-3',
      category: 'ocr',
      title: 'اتوماسیون اسناد و صورتحساب‌ها با خط لوله OCR',
      duration: '۶ دقیقه',
      summary: 'تبدیل تصویر و PDF فاکتورهای کاغذی به اسناد دوبل با کادربندی ارقام و تایید صوتی.',
      badge: 'بینایی ماشین و هوش مصنوعی',
      steps: [
        '۱. تصویر فاکتور خرید یا رسید بانکی را در ماژول OCR بارگذاری فرمایید.',
        '۲. سیستم با Bounding Boxes ارقام مبلغ، مالیات، شماره فاکتور و نام فروشنده را کادربندی می‌کند.',
        '۳. برای مبالغ بالای ۱۰ میلیون تومان، هوش صوتی سیناپس تاییدیه دوبل دریافت می‌نماید.',
        '۴. پس از تایید، سند به صورت خودکار در دفتر روزنامه و حساب تفصیلی طرف‌حساب ثبت می‌شود.'
      ],
      keyRules: [
        'شناسایی دقیق نرخ‌های ارزش افزوده ۱۰٪',
        'تطبیق خودکار شناسه ملی و کد اقتصادی طرف‌حساب',
        'امکان ویرایش دستی اقلام استخراج‌شده قبل از ثبت نهایی'
      ]
    },
    {
      id: 'tut-4',
      category: 'checks',
      title: 'مدیریت چک‌های صیادی و اقساط متصل به فاکتور',
      duration: '۵ دقیقه',
      summary: 'روال وصول چک، سررسیدها و به‌روزرسانی زنجیره‌ای اقساط در ماژول‌های حسابداری.',
      badge: 'اسناد دریافتنی و پرداختنی',
      steps: [
        '۱. در هنگام صدور فاکتور، می‌توانید روش پرداخت را به صورت اقساطی یا چکی تعیین نمایید.',
        '۲. چک‌های صیادی ثبت‌شده با شماره صیاد ۱۶ رقمی و تاریخ سررسید شمسی پایش می‌شوند.',
        '۳. با تغییر وضعیت چک به «پاس‌شده»، وضعیت قسط متصل به فاکتور نیز خودکار «تسویه‌شده» می‌گردد.',
        '۴. در صورت برگشت چک، اخطار آنی در داشبورد پیش‌بینی نقدینگی و جریان وجوه نقد صادر می‌شود.'
      ],
      keyRules: [
        'محاسبه دقیق تراز وجوه نقد با احتساب چک‌های در جریان وصول',
        'پشتیبانی کامل از تقویم جلالی/شمسی بدون باگ تاریخ',
        'انعکاس سند پاس‌شدن چک در دفتر کل به صورت بدهکار بانک و بستانکار اسناد دریافتنی'
      ]
    },
    {
      id: 'tut-5',
      category: 'cfo',
      title: 'داشبورد پیش‌بینی جریان وجوه نقد و سلامت مالی (CFO Analytics)',
      duration: '۷ دقیقه',
      summary: 'فرمول‌های نقدینگی (Liquidity)، کارایی سود، نسبت جاری و فاصله تا نقطه سربه‌سر.',
      badge: 'هوش محاسباتی و تحلیل',
      steps: [
        '۱. نسبت جاری نقدینگی: تقسیم دارایی‌های جاری بر بدهی‌های جاری (اگر زیر ۱.۲ باشد هشدار بحران نقدینگی صادر می‌شود).',
        '۲. تراز پیش‌بینی‌شده ۱۵ روزه: موجودی فعلی نقد + چک‌های ورودی سررسید شده - چک‌های خروجی.',
        '۳. ترازنامه متوازن: Assets = Liabilities + Equity (در صورت عدم تساوی، هشدار ناترازی اعلام می‌شود).',
        '۴. تحلیل نقطه سربه‌سر (Break-even): محاسبه حداقل درآمد ماهیانه برای پوشش کامل هزینه‌های ثابت و متغیر.'
      ],
      keyRules: [
        'عدم نیاز به محاسبات دستی توسط کاربر؛ هسته تحلیلی سیناپس خودکار نمودارها را رسم می‌کند',
        'امکان تفکیک گزارشات بر اساس ارزهای تومان، ریال و دلار'
      ]
    },
    {
      id: 'tut-6',
      category: 'security',
      title: 'معماری چندمستأجری (Multi-Tenant) و سطوح دسترسی کاربران',
      duration: '۴ دقیقه',
      summary: 'ایزولاسیون کامل داده‌های هر شرکت با Row-Level Security و نقش‌های پنج‌گانه.',
      badge: 'امنیت و RLS',
      steps: [
        '۱. هر شرکت در پلتفرم دارای یک tenant_id اختصاصی و کاملاً ایزوله در پایگاه داده است.',
        '۲. نقش سوپر ادمین (Super Admin) حاکمیت کامل بر ممیزی سیستم، کدهای هسته و لاگ‌ها دارد.',
        '۳. نقش‌های مستأجر شامل: مدیر شرکت، حسابدار ارشد، صندوق‌دار، انباردار و حسابرس ناظر است.',
        '۴. کاربران سطح صندوق‌دار و انباردار اجازه مشاهده سود خالص، ترازنامه یا تغییر تنظیمات را ندارند.'
      ],
      keyRules: [
        'پشتیبان‌گیری رمزنگاری‌شده روزانه به صورت JSON و دیتابیس ابری',
        'امکان تغییر رمز عبور و تنظیم زمان قفل خودکار نشست در تب امنیت'
      ]
    }
  ];

  const filteredTutorials = tutorials.filter(t => {
    const matchesCat = selectedCategory === 'all' || t.category === selectedCategory;
    const matchesSearch =
      searchQuery.trim() === '' ||
      t.title.includes(searchQuery) ||
      t.summary.includes(searchQuery) ||
      t.badge.includes(searchQuery);
    return matchesCat && matchesSearch;
  });

  return (
    <div className="space-y-6 animate-in fade-in duration-200" id="tutorials-settings-tab">
      {/* Search & Header Banner */}
      <div className="bg-[var(--habino-accent)] text-[var(--habino-accent-contrast)] rounded-3xl p-6 relative overflow-hidden shadow-xl">
        <div className="absolute -top-12 -right-12 w-48 h-48 bg-[var(--habino-surface-secondary)] rounded-full blur-2xl pointer-events-none" />
        <div className="absolute -bottom-12 -left-12 w-48 h-48 bg-[var(--habino-accent-contrast)]/10 rounded-full blur-2xl pointer-events-none" />

        <div className="relative z-10 flex flex-col md:flex-row items-center justify-between gap-5">
          <div className="space-y-2 text-center sm:text-right">
            <div className="flex items-center justify-center sm:justify-start gap-2">
              <div className="p-2 rounded-xl bg-[var(--habino-accent-contrast)]/10 text-[var(--habino-accent-contrast)] border border-[var(--habino-accent-contrast)]/20">
                  <BookOpen className="w-5 h-5" />
              </div>
              <h3 className="text-lg font-bold text-[var(--habino-accent-contrast)]">پایگاه دانش و مرکز آموزش‌های جامع هابینو</h3>
            </div>
            <p className="text-xs text-[var(--habino-accent-contrast)]/90 max-w-xl leading-relaxed">
              راهنماهای تعاملی و کاربردی تسلط بر قوانین ۹‌گانه حسابداری، هوش صوتی سیناپس، خط لوله OCR و تحلیل‌های مالی CFO
            </p>
          </div>

          {/* Quick Search */}
          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-[var(--habino-ink-muted)] absolute right-3 top-3" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="جستجو در سرفصل‌های آموزشی..."
              className="w-full pr-9 pl-4 py-2 bg-[var(--habino-surface-secondary)] border border-[var(--habino-border)] rounded-xl text-xs text-[var(--habino-ink)] placeholder-[var(--habino-ink-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--habino-accent)]"
            />
          </div>
        </div>
      </div>

      {/* Category Pills Filter */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
        {categories.map(c => (
          <button
            key={c.id}
            onClick={() => setSelectedCategory(c.id)}
            className={`px-3 py-1.5 rounded-xl text-xs font-medium whitespace-nowrap transition-all cursor-pointer ${
              selectedCategory === c.id
                ? 'bg-[var(--habino-accent)] text-[var(--habino-accent-contrast)] shadow-xs'
                : 'bg-[var(--habino-surface)] hover:bg-[var(--habino-surface-secondary)] text-[var(--habino-ink)] border border-[var(--habino-border)]'
            }`}
          >
            {c.label}
          </button>
        ))}
      </div>

      {/* Tutorials Cards List */}
      <div className="space-y-4">
        {filteredTutorials.length === 0 ? (
          <div className="p-8 text-center bg-[var(--habino-surface)] rounded-3xl border border-[var(--habino-border)]">
            <HelpCircle className="w-10 h-10 text-[var(--habino-ink-muted)] mx-auto mb-2" />
            <p className="text-xs text-[var(--habino-ink-muted)] font-medium">موردی متناسب با جستجوی شما یافت نشد.</p>
          </div>
        ) : (
          filteredTutorials.map(tut => {
            const isExpanded = expandedTutorialId === tut.id;
            return (
              <div
                key={tut.id}
                className="bg-[var(--habino-surface)] border border-[var(--habino-border)] rounded-3xl p-5 shadow-2xs transition-all hover:border-[var(--habino-border)]"
              >
                <div
                  className="flex items-start justify-between gap-4 cursor-pointer"
                  onClick={() => setExpandedTutorialId(isExpanded ? null : tut.id)}
                >
                  <div className="space-y-1.5 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[10px] px-2.5 py-0.5 rounded-full bg-[var(--habino-surface-secondary)] text-[var(--habino-ink)] font-bold border border-[var(--habino-border)]">
                        {tut.badge}
                      </span>
                      <span className="text-[11px] text-[var(--habino-ink-muted)] font-medium">
                        ⏱️ {tut.duration}
                      </span>
                    </div>
                    <h4 className="font-bold text-sm text-[var(--habino-ink)] flex items-center gap-2">
                      <span>{tut.title}</span>
                    </h4>
                    <p className="text-xs text-[var(--habino-ink-muted)] leading-relaxed">{tut.summary}</p>
                  </div>

                  <button
                    type="button"
                    className="p-2 rounded-xl bg-[var(--habino-surface-secondary)] text-[var(--habino-ink-muted)] hover:bg-[var(--habino-canvas)] hover:text-[var(--habino-ink)] transition-colors shrink-0"
                  >
                    {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                  </button>
                </div>

                {/* Expanded Detailed Step-by-Step Guide */}
                {isExpanded && (
                  <div className="mt-5 pt-4 border-t border-[var(--habino-border)] space-y-4 animate-in fade-in duration-200">
                    <div className="space-y-2">
                      <h5 className="font-bold text-xs text-[var(--habino-ink)] flex items-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4 text-[var(--habino-ink)]" />
                        <span>مراحل گام‌به‌گام پیاده‌سازی و اجرا:</span>
                      </h5>
                      <div className="space-y-2 bg-[var(--habino-canvas)] p-4 rounded-2xl border border-[var(--habino-border)]">
                        {tut.steps.map((st, idx) => (
                          <div key={idx} className="flex items-start gap-2 text-xs text-[var(--habino-ink)] leading-relaxed">
                            <span className="w-1.5 h-1.5 rounded-full bg-[var(--habino-surface-secondary)] mt-2 shrink-0" />
                            <span>{st}</span>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Key Rules Card */}
                    {tut.keyRules && (
                      <div className="p-3.5 bg-[var(--habino-surface-secondary)] border border-[var(--habino-border)] rounded-2xl text-[var(--habino-ink)] space-y-1.5">
                        <div className="flex items-center gap-1.5 font-bold text-xs text-[var(--habino-ink)]">
                          <AlertTriangle className="w-4 h-4 text-[var(--habino-ink)]" />
                          <span>قوانین طلایی غیرقابل تغییر:</span>
                        </div>
                        <ul className="text-xs space-y-1 text-[var(--habino-ink)] list-disc list-inside">
                          {tut.keyRules.map((kr, idx) => (
                            <li key={idx}>{kr}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {/* Sample Accounting Ledger Entry */}
                    {tut.sampleEntry && (
                      <div className="p-4 bg-[var(--habino-surface)] text-[var(--habino-ink)] rounded-2xl space-y-2 font-mono text-xs">
                        <div className="text-[var(--habino-ink-muted)] text-[11px] font-sans flex items-center gap-1.5">
                          <FileText className="w-3.5 h-3.5 text-[var(--habino-ink-muted)]" />
                          <span>نمونه سند استاندارد در دفتر کل:</span>
                        </div>
                        <div className="text-[var(--habino-ink-muted)]">بدهکار: {tut.sampleEntry.debit}</div>
                        <div className="text-[var(--habino-ink-muted)]">بستانکار: {tut.sampleEntry.credit}</div>
                        {tut.sampleEntry.tag && (
                          <div className="text-[var(--habino-ink-muted)] text-[11px]">برچسب پروژه: {tut.sampleEntry.tag}</div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
