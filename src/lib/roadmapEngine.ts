export type MilestoneStatus = 'completed' | 'in_progress' | 'planned' | 'under_review';
export type MilestonePriority = 'P0' | 'P1' | 'P2';
export type MilestoneCategory =
  | 'architecture'
  | 'multitenancy'
  | 'ai_siraflow'
  | 'smart_contracts'
  | 'decentralized_id'
  | 'accounting_ledger'
  | 'open_api'
  | 'pwa_devops'
  | 'bazaar_market';

export interface ArchitectureDecisionRecord {
  id: string;
  code: string;
  title: string;
  status: 'accepted' | 'implemented' | 'under_evaluation';
  context: string;
  decision: string;
  consequences: string;
  technicalOwner: string;
  updatedAt: string;
}

export interface Milestone {
  id: string;
  phaseId: string;
  phaseTitle: string;
  day: number;
  targetQuarter: string;
  title: string;
  description: string;
  status: MilestoneStatus;
  category: MilestoneCategory;
  priority: MilestonePriority;
  complexity: 'low' | 'medium' | 'high' | 'epic';
  riskLevel: 'low' | 'medium' | 'high';
  kpiMetric: string;
  technicalRationale: string;
  adrRef?: string;
  techStack: string[];
  dependencies: string[];
  assigneeRole: string;
  progressPercent: number;
}

export interface RoadmapPhase {
  id: string;
  number: number;
  title: string;
  tagline: string;
  status: 'completed' | 'active' | 'future';
  targetTimeline: string;
  badge: string;
}

export const V1_RELEASE_PHASE_IDS = ['phase-1', 'phase-bazaar'] as const;
export const FUTURE_ACCOUNTING_PHASE_IDS = [
  'phase-future-addons',
  'phase-future-accounting',
  'phase-future-scale'
] as const;

export const ROADMAP_PHASES: RoadmapPhase[] = [
  // =========================================================================
  // V1.0 — اولین نسخه عرضه به بازار هابینو حسابداری
  // =========================================================================
  {
    id: 'phase-1',
    number: 1,
    title: 'فاز ۱ (V1.0): هسته حسابداری دوبل، دفاتر، چک، اقساط، حقوق و انبار پایه',
    tagline: 'تثبیت هسته دوبل، طرف‌حساب اجباری، تراز آزمایشی، چک صیادی، اقساط دوسطحی، قرارداد و فیش حقوقی و ایزولاسیون RLS',
    status: 'completed',
    targetTimeline: 'نسخه اول عرضه به بازار (V1.0)',
    badge: 'هسته پایدار V1.0'
  },
  {
    id: 'phase-bazaar',
    number: 2,
    title: 'فاز ۲ (V1.0): آمادگی انتشار بازار، مودیان، چاپ A4/حرارتی و تجربه کاربری',
    tagline: 'چاپ بدون لایه اضافه و فیش حرارتی ۸۰/۵۸mm، سامانه مودیان، پرداخت درون‌برنامه‌ای کافه‌بازار، صف آفلاین و کنترل کیفیت ۳ نقش',
    status: 'active',
    targetTimeline: 'عرضه به بازار (V1.0)',
    badge: 'آماده عرضه بازار (P0)'
  },

  // =========================================================================
  // FUTURE — نقشه راه آینده هابینو حسابداری (ماژولار و افزونه‌محور)
  // =========================================================================
  {
    id: 'phase-future-addons',
    number: 3,
    title: 'فاز ۳ (آینده): افزونه‌های هوشمند فروش، OCR اسناد مالی و اتوماسیون حسابداری',
    tagline: 'افزونه‌های قابل خرید مجزا بدون جهش سطح: پارسر OCR فاکتور و ثبت دفتر کل، دستیار فروش SMB، بهینه‌ساز خرید و ارکستراتور جریان کاری',
    status: 'future',
    targetTimeline: 'نقشه راه آینده (فاز اول پس از عرضه)',
    badge: 'افزونه‌های هوشمند'
  },
  {
    id: 'phase-future-accounting',
    number: 4,
    title: 'فاز ۴ (آینده): ماژول‌های تخصصی حسابداری و بسته‌های اصناف پیشرفته',
    tagline: 'انبارداری چندانباره، محاسبه حرفه‌ای متریال تولید (BOM) و بهای تمام‌شده، اتصال POS و چاپگر دوم و بسته‌های تخصصی اصناف',
    status: 'future',
    targetTimeline: 'نقشه راه آینده (توسعه تخصصی)',
    badge: 'تخصصی‌سازی اصناف'
  },
  {
    id: 'phase-future-scale',
    number: 5,
    title: 'فاز ۵ (آینده): حسابداری چندارزی منطقه‌ای و استقرار محلی/شبکه داخلی دفتر',
    tagline: 'پشتیبانی چندارزی با دقت اعشار ۰/۲/۳ رقمی و تقویم سه‌گانه در کنار نسخه نصب محلی و شبکه داخلی دفتر حسابداری',
    status: 'future',
    targetTimeline: 'نقشه راه آینده (مقیاس و استقرار)',
    badge: 'گسترش استقرار'
  }
];

export const INITIAL_ADRS: ArchitectureDecisionRecord[] = [
  {
    id: 'adr-001',
    code: 'ADR-001',
    title: 'ایزولاسیون داده‌های مالی چندمستأجری با RLS و کلید tenant_id',
    status: 'implemented',
    context: 'حساب‌های مالی، اسناد، چک‌ها، طرف‌حساب‌ها و تنظیمات هر کسب‌وکار باید به‌صورت مطلق از سایر مستأجران جدا باشند.',
    decision: 'اعمال سیاست‌های سخت‌گیرانه Row-Level Security روی تمام جداول مالی و ذخیره تنظیمات ابری بر اساس tenant_id.',
    consequences: 'نشت داده میان مستأجران به صفر رسید و هر تغییر ساختاری با آزمون‌های خودکار ایزولاسیون بررسی می‌شود.',
    technicalOwner: 'معمار پایگاه داده و امنیت هابینو حسابداری',
    updatedAt: '1405/08/10'
  },
  {
    id: 'adr-002',
    code: 'ADR-002',
    title: 'اصول ۹‌گانه ثبت اتمیک اسناد مالی، طرف‌حساب اجباری و حذف آبشاری',
    status: 'implemented',
    context: 'هرگونه ثبت جزئی یا ویرایش/حذف غیراتمیک فاکتور و سند باعث ترازنشدن دفتر کل، مانده طرف‌حساب یا ایجاد رکورد یتیم می‌شود.',
    decision: 'الزام وجود طرف‌حساب در تمام اسناد مالی، ثبت هم‌زمان در جدول اسناد/دفتر کل/اشخاص، برچسب‌بودن پروژه و حذف/ویرایش آبشاری.',
    consequences: 'تراز دوطرفه و شش‌ستونی همیشه برقرار است و گزارش سود و زیان، کارتکس بانک و اقساط هم‌خوان هستند.',
    technicalOwner: 'هسته حسابداری دوبل هابینو',
    updatedAt: '1405/08/14'
  },
  {
    id: 'adr-003',
    code: 'ADR-003',
    title: 'معماری آفلاین-فرست (Outbox) و همگام‌سازی ابری با گارد نشست و نسخه',
    status: 'implemented',
    context: 'اختلال اینترنت نباید ثبت فاکتور، وصول چک یا دریافت وجه فروشگاه‌ها را متوقف کند و کش قدیمی پس از ریست فکتوری نباید به ابر برگردد.',
    decision: 'نگهداری صف آفلاین مقاوم (Outbox) در IndexedDB با بررسی نشست معتبر، بازآوری توکن و گارد تطابق نسخه پس از ریست.',
    consequences: 'عملکرد روان در زمان قطعی اینترنت و جلوگیری کامل از بازگشت داده‌های حذف‌شده در دستگاه‌های متعدد.',
    technicalOwner: 'تیم همگام‌سازی و زیرساخت ابری',
    updatedAt: '1405/08/18'
  },
  {
    id: 'adr-004',
    code: 'ADR-004',
    title: 'چاپ تمیز A4 با Portal اختصاصی و فیش‌پرینتر حرارتی (ESC/POS ۸۰/۵۸mm)',
    status: 'implemented',
    context: 'رندر چاپ داخل ظروف اسکرول یا لایه‌های مودال باعث افتادن لایه سفید یا بریدگی جدول در چاپ فاکتور، فیش حقوقی و کارتکس می‌شد.',
    decision: 'انتقال خروجی چاپ به `#habino-print-portal` زیر `body` با قوانین `@page` بدون حاشیه مزاحم و ارائه قالب حرارتی ۸۰ و ۵۸ میلی‌متری.',
    consequences: 'چاپ بدون خطا و تمیز برای فاکتور، کاردکس حساب/بانک، گزارش تراکنش، قرارداد کار و فیش حقوقی تکی و گروهی.',
    technicalOwner: 'تیم تجربه کاربری و چاپ هابینو حسابداری',
    updatedAt: '1405/09/10'
  },
  {
    id: 'adr-005',
    code: 'ADR-005',
    title: 'انضباط ۳ نقش واقعی و پاکیزگی محیط عملیاتی مستأجران',
    status: 'implemented',
    context: 'اختلاط ابزارهای مدیریتی یا تست در محیط حسابداری مستأجران یا فعال‌شدن صف نوشتن در نقش پشتیبان خطر امنیت و خطای عملیاتی دارد.',
    decision: 'جداسازی قطعی ۳ نقش: سوپرادمین (صرفاً کنسول مدیریت `/admin`), پشتیبان در پنجره ۳۰ دقیقه‌ای فقط‌خواندنی (بدون صف نوشتن)، و مستأجر مستقل.',
    consequences: 'سایدبار و صفحه کار مستأجر تمیز و سبک ماند و ابزارهای مدیریتی منحصراً در کنسول مدیریت قرار گرفت.',
    technicalOwner: 'تیم امنیت و کنترل دسترسی هابینو',
    updatedAt: '1405/09/12'
  },
  {
    id: 'adr-006',
    code: 'ADR-006',
    title: 'آمادگی عرضه V1.0 در کافه‌بازار، پرداخت IAP و صورتحساب سامانه مودیان',
    status: 'implemented',
    context: 'ورود کسب‌وکارها و فروشگاه‌ها در نسخه اول نیازمند نصب سریع موبایل، ورود OTP، پرداخت ریالی معتبر و انطباق مالیاتی مودیان است.',
    decision: 'پکیجینگ PWA/TWA، تایید سرورساید خرید کافه‌بازار و ثبت سند دوبل کارمزد/مالیات، تولید شناسه ۲۲ رقمی مودیان و ورود پیامکی.',
    consequences: 'کاهش زمان شروع به کار تا صدور اولین فاکتور به زیر ۳ دقیقه و آمادگی کامل برای عرضه تجاری V1.0.',
    technicalOwner: 'تیم عرضه و فین‌تک هابینو حسابداری',
    updatedAt: '1405/09/15'
  },
  {
    id: 'adr-007',
    code: 'ADR-007',
    title: 'جداسازی ماژول‌های تخصصی آینده (چندانباره، متریال تولید و افزونه‌های هوشمند) از هسته V1.0',
    status: 'accepted',
    context: 'اضافه‌کردن محاسبه‌گر ساده متریال یا انبارداری پیچیده در نسخه اول بدون منطق کامل صنعتی باعث پیچیدگی فرم‌ها و ریسک خطای بهای تمام‌شده می‌شود.',
    decision: 'قفل‌کردن دامنه V1.0 روی هسته حسابداری و عرضه ماژول‌های پیشرفته (چندانباره، BOM حرفه‌ای، OCR و دستیار فروش) به‌صورت افزونه مستقل در نقشه راه آینده.',
    consequences: 'پایداری ۱۰۰٪ نسخه اول و امکان ارتقای ماژولار هر کسب‌وکار مطابق نیاز واقعی بدون شلوغ‌شدن محیط پایه.',
    technicalOwner: 'شورای معماری محصول هابینو حسابداری',
    updatedAt: '1405/09/18'
  },
  {
    id: 'adr-008',
    code: 'ADR-008',
    title: 'اصلاح استاندارد پیش‌فرض‌های RBAC، تفویض مجوز با تأیید کارفرما، پنهان‌سازی مطلق منو و داشبوردهای شخصی‌سازی‌شده',
    status: 'accepted',
    context: 'پیش‌فرض‌های اولیه نقش‌ها (دسترسی صندوق‌دار به موجودی انبار و بانک، دسترسی انباردار به فاکتور مالی، و نبود مجوز سود/دفتر کل برای حسابرس) با اصل تفکیک وظایف سازگار نبود و منوها و ویجت‌های سود داشبورد بر اساس مجوز واقعی کاربر فیلتر نمی‌شدند.',
    decision: 'تنظیم خط مبنای ایمن برای ۵ نقش مستأجر با قابلیت اعطا و سفارشی‌سازی نهایی توسط کارفرما (tenant_owner)، اتصال صددرصدی سایدبار به مجوز واقعی بدون رندر آیتم غیرمجاز (Zero Visual Leak)، و ارائه کاتالوگ ویجت/نمودار داشبورد اختصاصی و شخصی‌سازی‌شده برای هر نقش.',
    consequences: 'تضمین کنترل داخلی، حذف کامل نشت دیداری ارقام سود و خزانه کل به پرسنل اجرایی، و حفظ انعطاف کسب‌وکار با تأیید آگاهانه کارفرما.',
    technicalOwner: 'شورای امنیت، کنترل دسترسی و تجربه کاربری هابینو',
    updatedAt: '1405/09/16'
  },
  {
    id: 'adr-009',
    code: 'ADR-009',
    title: 'تجربه کاربری نقش‌محور شیفت فروش، انحصار تجاری Hub به مالک، انتخاب تسویه در فاکتور سریع و پروفایل سلف‌سرویس کاربر',
    status: 'accepted',
    context: 'صندوق‌داران و فروشندگان به مشاهده ریز فروش روزانه خود و انتخاب سریع نوع تسویه (نقد/بانک/نسیه/چک) در فاکتور نیاز دارند، در حالی که فروشگاه ماژولار نباید در منوی پرسنل غیرمالک نمایش یابد و همه کارکنان باید بتوانند پروفایل و تصویر خود را ایمن تکمیل کنند.',
    decision: 'اتصال خوشامدگویی داشبورد به ماتریس زمان و نقش، انحصار ماژول hub به tenant_owner، ثبت شناسه صادرکننده فاکتور برای ویجت «فروش امروز من»، اتصال انتخابگر paymentMethod و bankAccountId به فرم فاکتور سریع بدون تغییر هسته، و ارائه مسیر سروری PUT /api/auth/my-profile با ذخیره تصویر بهینه.',
    consequences: 'کاهش خطای ثبت صندوق/بانک، حفظ محرمانگی کامل تجاری و مالی در محیط کارکنان و امکان تکمیل پروفایل برای تمام نقش‌ها بدون اعطای مجوز تنظیمات.',
    technicalOwner: 'شورای معماری محصول، پرداخت و RBAC هابینو',
    updatedAt: '1405/09/17'
  }
];

export const INITIAL_ROADMAP_MILESTONES: Milestone[] = [
  {
    id: 'm-fut-attendance-pwa',
    phaseId: 'phase-future-addons',
    phaseTitle: 'فاز آینده پس از V1.1: کیوسک حضوروغیاب PWA',
    day: 180,
    targetQuarter: 'پس از انتشار V1.1',
    title: 'کیوسک حضوروغیاب PWA برای حضور و غیاب',
    description: 'جایگزین اقتصادی موبایل/تبلت به جای سخت‌افزار اختصاصی؛ API attendance_events به حقوق و دستمزد، QR چرخشی/پین، عکس اختیاری، صف IndexedDB آفلاین، توکن دستگاهی قابل ابطال و ایزوله tenant_id. سخت‌افزار ESP32 در موج دوم باقی می‌ماند.',
    status: 'planned',
    category: 'pwa_devops',
    priority: 'P2',
    complexity: 'high',
    riskLevel: 'medium',
    kpiMetric: 'آماده‌سازی طراحی PWA حضوروغیاب پس از انتشار V1.1',
    technicalRationale: 'انتشار سریع کیوسک حضوروغیاب مبتنی بر PWA بدون ورود به اسکوپ نسخه 1.1.',
    adrRef: 'ADR-FUTURE-ATTENDANCE-PWA',
    techStack: ['PWA', 'IndexedDB', 'attendance_events', 'Supabase'],
    dependencies: [],
    assigneeRole: 'معمار محصول و سیستم حضور و غیاب',
    progressPercent: 0
  },
  // =========================================================================
  // V1.0 — فاز ۱: هسته حسابداری دوبل
  // =========================================================================
  {
    id: 'm-101',
    phaseId: 'phase-1',
    phaseTitle: 'فاز ۱ (V1.0): هسته حسابداری دوبل و ایزولاسیون مستأجران',
    day: 1,
    targetQuarter: 'V1.0',
    title: 'زیرساخت چندمستأجری و ایزولاسیون کامل داده‌های مالی (RLS)',
    description: 'تثبیت tenant_id در تمامی جداول مالی، انبار و تنظیمات ظاهری ابری به همراه سیاست‌های تفکیک دسترسی و آزمون‌های خودکار ایزولاسیون.',
    status: 'completed',
    category: 'multitenancy',
    priority: 'P0',
    complexity: 'high',
    riskLevel: 'high',
    kpiMetric: 'نفوذناپذیری داده میان مستأجران (Zero Cross-Tenant Leakage)',
    technicalRationale: 'تضمین امنیت و تفکیک مطلق حساب‌های مالی کسب‌وکارها در نسخه اول.',
    adrRef: 'ADR-001',
    techStack: ['PostgreSQL RLS', 'Supabase Auth', 'TypeScript'],
    dependencies: [],
    assigneeRole: 'معمار پایگاه داده و امنیت',
    progressPercent: 100
  },
  {
    id: 'm-102',
    phaseId: 'phase-1',
    phaseTitle: 'فاز ۱ (V1.0): هسته حسابداری دوبل و ایزولاسیون مستأجران',
    day: 4,
    targetQuarter: 'V1.0',
    title: 'هسته دوبل دفاتر کل، روزنامه، تفصیلی و تراز آزمایشی',
    description: 'ثبت اتمیک اسناد مالی با رعایت اصول ۹‌گانه (طرف‌حساب اجباری، پروژه به‌عنوان برچسب، ویرایش و حذف آبشاری) و تراز شش‌ستونی لحظه‌ای.',
    status: 'completed',
    category: 'accounting_ledger',
    priority: 'P0',
    complexity: 'epic',
    riskLevel: 'medium',
    kpiMetric: 'موازنه ۱۰۰٪ بدهکار/بستانکار و صفر رکورد یتیم در کل دفاتر',
    technicalRationale: 'ستون فقرات دقت ریاضی و صحت مالی کل نرم‌افزار در عرضه V1.0.',
    adrRef: 'ADR-002',
    techStack: ['Accounting Kernel', 'Double-Entry Ledger', 'Trial Balance'],
    dependencies: ['m-101'],
    assigneeRole: 'معمار هسته حسابداری',
    progressPercent: 100
  },
  {
    id: 'm-103',
    phaseId: 'phase-1',
    phaseTitle: 'فاز ۱ (V1.0): هسته حسابداری دوبل و ایزولاسیون مستأجران',
    day: 8,
    targetQuarter: 'V1.0',
    title: 'چک‌های صیادی، اقساط دوسطحی و گزارش تفصیلی اقساط',
    description: 'مدیریت کامل چک‌های دریافتی/پرداختی، لیست قراردادهای اقساطی بر اساس نام خریدار با ورود به ریز اقساط و چاپ گزارش تفصیلی اقساط.',
    status: 'completed',
    category: 'accounting_ledger',
    priority: 'P0',
    complexity: 'medium',
    riskLevel: 'low',
    kpiMetric: 'محاسبه دقیق کارمزد ماهانه/بهره رأس و تطابق مانده اقساط با دفتر کل',
    technicalRationale: 'پوشش دقیق فروش اقساطی و اسناد تجاری در معاملات اصناف.',
    adrRef: 'ADR-002',
    techStack: ['Installments Engine', 'Sayad Checks', 'Jalali Calendar'],
    dependencies: ['m-102'],
    assigneeRole: 'مهندس ماژول‌های مالی',
    progressPercent: 100
  },
  {
    id: 'm-104',
    phaseId: 'phase-1',
    phaseTitle: 'فاز ۱ (V1.0): هسته حسابداری دوبل و ایزولاسیون مستأجران',
    day: 12,
    targetQuarter: 'V1.0',
    title: 'صف آفلاین (Outbox)، همگام‌سازی ابری و گارد ریست فکتوری',
    description: 'ثبت روان اسناد در قطعی اینترنت، همگام‌سازی ترتیب‌دار با سرور و جلوگیری از بازگشت کش قدیمی در دستگاه‌های دیگر پس از ریست فکتوری.',
    status: 'completed',
    category: 'pwa_devops',
    priority: 'P0',
    complexity: 'high',
    riskLevel: 'medium',
    kpiMetric: 'عملکرد کامل آفلاین و همگام‌سازی بدون تکرار یا نشت داده',
    technicalRationale: 'پایداری عملیات فروشگاه‌ها و دفاتر در شرایط ناپایداری شبکه.',
    adrRef: 'ADR-003',
    techStack: ['IndexedDB Outbox', 'Cloud Sync Engine', 'OCC Versioning'],
    dependencies: ['m-101', 'm-102'],
    assigneeRole: 'مهندس زیرساخت و همگام‌سازی',
    progressPercent: 100
  },
  {
    id: 'm-105',
    phaseId: 'phase-1',
    phaseTitle: 'فاز ۱ (V1.0): هسته حسابداری دوبل و ایزولاسیون مستأجران',
    day: 16,
    targetQuarter: 'V1.0',
    title: 'حقوق و دستمزد، قرارداد کار با امضای دیجیتال و فیش تکی/گروهی',
    description: 'ثبت پرسنل و قرارداد کار همراه با بوم امضای دیجیتال، محاسبه حقوق و کسورات قانونی، و چاپ تکی یا انتخابی/گروهی فیش حقوقی از پورتال چاپ.',
    status: 'completed',
    category: 'accounting_ledger',
    priority: 'P1',
    complexity: 'high',
    riskLevel: 'low',
    kpiMetric: 'تراز سند حقوق و دستمزد و چاپ تمیز قرارداد و فیش‌ها در صفحات مجزا',
    technicalRationale: 'تکمیل چرخه هزینه‌های پرسنلی در کسب‌وکارها و شرکت‌ها.',
    adrRef: 'ADR-004',
    techStack: ['Payroll Engine', 'PhysicalSignatureCanvas', 'Print Portal'],
    dependencies: ['m-102'],
    assigneeRole: 'توسعه‌دهنده ماژول حقوق و چاپ',
    progressPercent: 100
  },
  {
    id: 'm-106',
    phaseId: 'phase-1',
    phaseTitle: 'فاز ۱ (V1.0): هسته حسابداری دوبل و ایزولاسیون مستأجران',
    day: 20,
    targetQuarter: 'V1.0',
    title: 'انبارداری پایه، کارتکس صندوق/بانک، تراکنش‌ها و لوگوی رسمی بانک‌ها',
    description: 'مدیریت کالا و بارکد با پذیرش ارقام فارسی، کارتکس دقیق بانک و صندوق، دسته‌بندی شفاف تراکنش‌ها با گزارش چاپی و نمایش لوگوی رسمی بانک‌ها.',
    status: 'completed',
    category: 'accounting_ledger',
    priority: 'P0',
    complexity: 'medium',
    riskLevel: 'low',
    kpiMetric: 'صفر خطای ورودی عددی فارسی و تطابق موجودی کالا و بانک با اسناد کل',
    technicalRationale: 'پوشش نیازهای روزمره فروشگاهی، خزانه و گزارش‌گیری شفاف مدیران.',
    adrRef: 'ADR-002',
    techStack: ['Inventory Lifecycle', 'BankLogo Registry', 'Cardex Reports'],
    dependencies: ['m-102'],
    assigneeRole: 'توسعه‌دهنده هسته عملیاتی',
    progressPercent: 100
  },

  // =========================================================================
  // V1.0 — فاز ۲: آمادگی عرضه به بازار، مودیان، چاپ و UX
  // =========================================================================
  {
    id: 'm-baz-01',
    phaseId: 'phase-bazaar',
    phaseTitle: 'فاز ۲ (V1.0): آمادگی انتشار بازار، مودیان، چاپ و تجربه کاربری',
    day: 22,
    targetQuarter: 'V1.0',
    title: 'پکیجینگ PWA/TWA موبایل، آیکون نصبی سرمه‌ای بانکی شب و استانداردهای انتشار V1.0',
    description: 'پیکربندی مانیفست، favicon چندرزولوشنه و آیکون‌های نصبی ۱۹۲/۲۵۶/۵۱۲ و ویندوز با طرح بدون نوشته «سرمه‌ای بانکی شب»، کش سرویس‌ورکر v8 و کانتینر اندرویدی کافه‌بازار.',
    status: 'completed',
    category: 'pwa_devops',
    priority: 'P0',
    complexity: 'high',
    riskLevel: 'medium',
    kpiMetric: 'تأیید چک‌لیست فنی کافه‌بازار و نمایش صحیح آیکون نصبی در ویندوز و موبایل',
    technicalRationale: 'تضمین تجربه نصب سریع، ظاهر یکپارچه برند و بدون خطا برای خریداران نسخه اول.',
    adrRef: 'ADR-006',
    techStack: ['PWA Manifest', 'Android TWA', 'Service Worker v8'],
    dependencies: ['m-104'],
    assigneeRole: 'مهندس DevOps و موبایل',
    progressPercent: 100
  },
  {
    id: 'm-baz-02',
    phaseId: 'phase-bazaar',
    phaseTitle: 'فاز ۲ (V1.0): آمادگی انتشار بازار، مودیان، چاپ و تجربه کاربری',
    day: 24,
    targetQuarter: 'V1.0',
    title: 'مدیریت اشتراک سطوح سه‌گانه و پرداخت درون‌برنامه‌ای بازار (IAP)',
    description: 'پیاده‌سازی دوره ۳۰ روزه رایگان (سطح ۱)، پلن‌های کارگاهی/سازمانی (سطح ۲ و ۳)، خرید مجزای افزونه‌ها و اتصال به درگاه کافه‌بازار.',
    status: 'completed',
    category: 'bazaar_market',
    priority: 'P0',
    complexity: 'high',
    riskLevel: 'high',
    kpiMetric: 'فعال‌سازی آنی لایسنس پس از خرید موفق و تفکیک دقیق دسترسی ماژول‌ها',
    technicalRationale: 'زیرساخت درآمدزایی و مدیریت شفاف اشتراک مستأجران در V1.0.',
    adrRef: 'ADR-006',
    techStack: ['SecurityGate', 'License Entitlements', 'Bazaar IAP'],
    dependencies: ['m-baz-01'],
    assigneeRole: 'مهندس فین‌تک و لایسنس',
    progressPercent: 100
  },
  {
    id: 'm-baz-03',
    phaseId: 'phase-bazaar',
    phaseTitle: 'فاز ۲ (V1.0): آمادگی انتشار بازار، مودیان، چاپ و تجربه کاربری',
    day: 25,
    targetQuarter: 'V1.0',
    title: 'انضباط ۳ نقش واقعی و ورود سریع اصناف (OTP و کنترل دسترسی)',
    description: 'تفکیک کامل فضای کار مستأجر از ابزارهای زیرساختی کنسول `/admin`، پنجره ۳۰ دقیقه‌ای فقط‌خواندنی پشتیبان با رضایت کاربر و ورود سریع با موبایل.',
    status: 'completed',
    category: 'multitenancy',
    priority: 'P0',
    complexity: 'medium',
    riskLevel: 'low',
    kpiMetric: 'عبور ۱۰۰٪ از آزمون‌های امنیتی ۳ نقش و پاکیزگی محیط مستأجران',
    technicalRationale: 'امنیت عملیاتی و تجربه ساده برای حسابداران و صاحبان کسب‌وکار.',
    adrRef: 'ADR-005',
    techStack: ['Role Gates', 'OTP Auth', 'Consent Audit'],
    dependencies: ['m-101'],
    assigneeRole: 'مهندس امنیت و احراز هویت',
    progressPercent: 100
  },
  {
    id: 'm-baz-04',
    phaseId: 'phase-bazaar',
    phaseTitle: 'فاز ۲ (V1.0): آمادگی انتشار بازار، مودیان، چاپ و تجربه کاربری',
    day: 26,
    targetQuarter: 'V1.0',
    title: 'چاپ فاکتور A4 بدون لایه اضافه و درایور فیش‌پرینتر حرارتی ۸۰/۵۸mm',
    description: 'رفع لایه سفید چاپ، حذف برچسب‌های زائد بالای فاکتور، پرینت تمیز از طریق پورتال بدنه و پشتیبانی مستقیم از چاپگر حرارتی بلوتوث/USB.',
    status: 'completed',
    category: 'accounting_ledger',
    priority: 'P0',
    complexity: 'medium',
    riskLevel: 'low',
    kpiMetric: 'خروجی چاپ شفاف و بدون بریدگی در کاغذ A4 و فیش حرارتی ۸۰/۵۸mm',
    technicalRationale: 'نیاز فوری فروشگاه‌ها و شرکت‌ها به فاکتور رسمی و فیش صندوق.',
    adrRef: 'ADR-004',
    techStack: ['Print Portal', 'ESC/POS Driver', 'Web Bluetooth'],
    dependencies: ['m-102'],
    assigneeRole: 'توسعه‌دهنده چاپ و سخت‌افزار',
    progressPercent: 100
  },
  {
    id: 'm-baz-05',
    phaseId: 'phase-bazaar',
    phaseTitle: 'فاز ۲ (V1.0): آمادگی انتشار بازار، مودیان، چاپ و تجربه کاربری',
    day: 27,
    targetQuarter: 'V1.0',
    title: 'موتور صدور صورتحساب الکترونیکی سامانه مودیان (الگوی ۱ و ۲)',
    description: 'تولید شناسه ۲۲ رقمی مالیاتی با الگوریتم ورهوف، تفکیک مالیات بر ارزش افزوده و تولید خروجی استاندارد برای ارسال به کارپوشه مودیان.',
    status: 'completed',
    category: 'accounting_ledger',
    priority: 'P0',
    complexity: 'epic',
    riskLevel: 'low',
    kpiMetric: 'تولید کد مالیاتی معتبر ۱۰۰٪ بدون خطای چکسام',
    technicalRationale: 'انطباق قانونی اصناف و شرکت‌ها با الزامات سامانه مودیان.',
    adrRef: 'ADR-006',
    techStack: ['Verhoeff Algorithm', 'Taxpayer Schema', 'VAT Engine'],
    dependencies: ['m-102'],
    assigneeRole: 'متخصص حسابداری مالیاتی',
    progressPercent: 100
  },
  {
    id: 'm-edge-01',
    phaseId: 'phase-bazaar',
    phaseTitle: 'فاز ۲ (V1.0): آمادگی انتشار بازار، مودیان، چاپ و تجربه کاربری',
    day: 28,
    targetQuarter: 'V1.0',
    title: 'تایید سرورساید خرید اشتراک و ثبت اتوماتیک سند دوبل کافه‌بازار',
    description: 'اعتبارسنجی رمزنگاری خریدهای بازار در سمت سرور و ثبت خودکار سند دوبل تفکیک درآمد، کارمزد و مالیات در دفاتر کل.',
    status: 'completed',
    category: 'multitenancy',
    priority: 'P1',
    complexity: 'high',
    riskLevel: 'low',
    kpiMetric: 'جلوگیری از خرید تکراری/جعلی و تراز صفر اسناد اشتراک',
    technicalRationale: 'شفافیت کامل مالی فروش اشتراک‌ها و امنیت پرداخت.',
    adrRef: 'ADR-006',
    techStack: ['Supabase Edge Functions', 'RSA-SHA256', 'Double-Entry'],
    dependencies: ['m-baz-02'],
    assigneeRole: 'مهندس امنیت و بک‌اند',
    progressPercent: 100
  },
  {
    id: 'm-custom-1788965058006',
    phaseId: 'phase-bazaar',
    phaseTitle: 'فاز ۲ (V1.0): آمادگی انتشار بازار، مودیان، چاپ و تجربه کاربری',
    day: 28,
    targetQuarter: 'V1.0',
    title: 'ناوبری استاندارد فرم‌ها (Enter/Shift+Enter)، منوی کشویی رو به جلو و ابزارهای پرکاربرد',
    description: 'اسکرول واحد در سمت راست صفحه، منوی بازشو خودجمع‌شونده، ابزارهای پرکاربرد داشبورد (Alt+1..6) و پرش استاندارد Enter در کل فرم‌های حسابداری.',
    status: 'completed',
    category: 'bazaar_market',
    priority: 'P0',
    complexity: 'medium',
    riskLevel: 'low',
    kpiMetric: 'تایید ۱۰۰٪ تست‌های رگرسیون UI و مرورگر Playwright در تم روز و شب',
    technicalRationale: 'افزایش سرعت تایپ و ثبت اسناد توسط حسابداران و صندوق‌داران.',
    adrRef: 'ADR-004',
    techStack: ['useFormEnterNavigation', 'ModalPortal', 'Frequent Tools'],
    dependencies: ['m-baz-03'],
    assigneeRole: 'مهندس تجربه کاربری و QA',
    progressPercent: 100
  },
  {
    id: 'm-baz-06',
    phaseId: 'phase-bazaar',
    phaseTitle: 'فاز ۲ (V1.0): آمادگی انتشار بازار، مودیان، چاپ و تجربه کاربری',
    day: 29,
    targetQuarter: 'V1.0',
    title: 'تکمیل اسکنر بارکد کالا و شناسه صیاد چک با دوربین موبایل',
    description: 'اسکن سریع بارکد ۱ بعدی کالا در فاکتور و انبار به همراه خواندن بارکد دوبعدی چک‌های صیادی و درج خودکار شناسه ۱۶ رقمی.',
    status: 'completed',
    category: 'accounting_ledger',
    priority: 'P1',
    complexity: 'medium',
    riskLevel: 'low',
    kpiMetric: 'خواندن بارکد زیر ۲۰۰ میلی‌ثانیه روی مرورگر موبایل بدون نیاز به سخت‌افزار اضافه',
    technicalRationale: 'تسهیل ثبت کالا و چک در فروشگاه‌ها و کارگاه‌ها با دوربین گوشی.',
    adrRef: 'ADR-006',
    techStack: ['Barcode Detection API', 'ZXing Scanner'],
    dependencies: ['m-103', 'm-106'],
    assigneeRole: 'مهندس پردازش تصویر وب',
    progressPercent: 100
  },
  {
    id: 'm-baz-07',
    phaseId: 'phase-bazaar',
    phaseTitle: 'فاز ۲ (V1.0): آمادگی انتشار بازار، مودیان، چاپ و تجربه کاربری',
    day: 29,
    targetQuarter: 'V1.0',
    title: 'همگام‌سازی یکپارچه تم، لوگو و تنظیمات ظاهری شرکت در ابر',
    description: 'ذخیره تنظیمات شرکت، رنگ و تم پیش‌فرض و چیدمان نمودارها در سطح مستأجر با پوشش کامل آزمون‌های بازگشت تنظیمات ابری.',
    status: 'completed',
    category: 'multitenancy',
    priority: 'P0',
    complexity: 'medium',
    riskLevel: 'low',
    kpiMetric: 'حفظ یکنواختی تم روز/شب و تنظیمات برند در تغییر دستگاه',
    technicalRationale: 'ثبات ظاهری محیط حسابداری و جلوگیری از پرش تم میان صفحات.',
    adrRef: 'ADR-001',
    techStack: ['CompanySettings Mapper', 'CSS Variables'],
    dependencies: ['m-101'],
    assigneeRole: 'مهندس فرانت‌اند',
    progressPercent: 100
  },
  {
    id: 'm-baz-08',
    phaseId: 'phase-bazaar',
    phaseTitle: 'فاز ۲ (V1.0): آمادگی انتشار بازار، مودیان، چاپ و تجربه کاربری',
    day: 30,
    targetQuarter: 'V1.0',
    title: 'راهنمای شروع کار یک‌صفحه‌ای و جریان ثبت سند افتتاحیه تراز',
    description: 'راهنمای جمع‌وجور بدون اسکرول برای راه‌اندازی سریع سرمایه اولیه، مانده بانک/صندوق و بدهی/طلب افتتاحیه با رعایت کدهای ۳۰۱۰۱ تا ۲۰۶۰۵.',
    status: 'completed',
    category: 'bazaar_market',
    priority: 'P0',
    complexity: 'low',
    riskLevel: 'low',
    kpiMetric: 'ثبت کامل حساب‌های افتتاحیه در اولین ورود بدون سردرگمی کاربر',
    technicalRationale: 'شروع صحیح سال مالی و تراز اولیه کسب‌وکارهای تازه وارد.',
    adrRef: 'ADR-002',
    techStack: ['TenantWorkflowWelcomeModal', 'Opening Balance Engine'],
    dependencies: ['m-102'],
    assigneeRole: 'طراح محصول حسابداری',
    progressPercent: 100
  },
  {
    id: 'm-baz-09',
    phaseId: 'phase-bazaar',
    phaseTitle: 'فاز ۲ (V1.0): آمادگی انتشار بازار، مودیان، چاپ و تجربه کاربری',
    day: 30,
    targetQuarter: 'V1.0',
    title: 'میز کار پشتیبانی، بسته‌های تشخیصی ریموت و تست سراسری انتشار (Verify Release)',
    description: 'پایپ‌لاین یکپارچه `npm run verify:release` شامل تست هسته دوبل، امنیت RLS، رگرسیون UI و تست مرورگر واقعی Playwright پیش از هر انتشار.',
    status: 'completed',
    category: 'pwa_devops',
    priority: 'P0',
    complexity: 'high',
    riskLevel: 'low',
    kpiMetric: 'پاس‌شدن ۱۰۰٪ آزمون‌های هسته، امنیت، UI و E2E در هر بیلد تولیدی',
    technicalRationale: 'جلوگیری قطعی از بازگشت باگ‌های مالی و رابط کاربری در نسخه‌های جدید.',
    adrRef: 'ADR-005',
    techStack: ['Playwright E2E', 'RLS Audit Suite', 'Resolved Issues Ledger'],
    dependencies: ['m-baz-03'],
    assigneeRole: 'تیم تضمین کیفیت و استقرار',
    progressPercent: 100
  },
  {
    id: 'm-baz-10',
    phaseId: 'phase-bazaar',
    phaseTitle: 'فاز ۲ (V1.0): آمادگی انتشار بازار، مودیان، چاپ و تجربه کاربری',
    day: 31,
    targetQuarter: 'V1.0',
    title: 'منوی «مالی و حسابداری»، بستن سال مالی، زنگوله سررسید و سایدبار جمع‌شونده',
    description: 'بازسازی منوی مالی با سند دستی درون‌صفحه‌ای، ویزارد بستن سال مالی با همگام‌سازی Outbox، زنگوله یادآور نقش‌محور، داشبورد اختصاصی صندوقدار/مالک و سایدبار قفل‌شونده با هاور بدون پرش.',
    status: 'completed',
    category: 'accounting_ledger',
    priority: 'P0',
    complexity: 'high',
    riskLevel: 'low',
    kpiMetric: 'پاس‌شدن ۱۰۰٪ آزمون‌های UI، هسته بستن سال و تست‌های تعاملی مرورگر',
    technicalRationale: 'ارتقای چشمگیر سرعت عملیات حسابداران و هم‌ترازی حرفه‌ای تجربه کاربری پیش از عرضه V1.0.',
    adrRef: 'ADR-004',
    techStack: ['Flyout Navigation', 'Fiscal Closing Engine', 'NotificationBellPopover', 'Hover Sidebar'],
    dependencies: ['m-custom-1788965058006'],
    assigneeRole: 'تیم رابط کاربری و هسته مالی',
    progressPercent: 100
  },
  {
    id: 'm-baz-11',
    phaseId: 'phase-bazaar',
    phaseTitle: 'فاز ۲ (V1.0): آمادگی انتشار بازار، مودیان، چاپ و تجربه کاربری',
    day: 32,
    targetQuarter: 'V1.0',
    title: 'تکمیل جریان اولین فاکتور، یک‌فرمی‌شدن طرف‌حساب، تعمیم راهنما و قفل سرور AI/نقشه',
    description: 'افزودن ثبت سریع کالا و قیمت‌گذاری از روی اولین فاکتور با SearchableInventorySelect، یک‌فرمی‌شدن کامل ثبت سریع طرف‌حساب/تراکنش، تعمیم باکس راهنمای FieldHelpTooltip به ۱۰ ماژول، لیست انبار/تراز حسابدار در داشبورد و قفل امنیتی مسیرهای AI و نقشه.',
    status: 'completed',
    category: 'bazaar_market',
    priority: 'P0',
    complexity: 'medium',
    riskLevel: 'low',
    kpiMetric: 'حذف اصطکاک ثبت کالا/طرف‌حساب زیر ۲ ثانیه و کنترل کامل سهمیه/احراز هویت سرور',
    technicalRationale: 'جمع‌بندی موارد نهایی مصوب جلسه مشاور ارشد پیش از قفل نهایی عرضه نسخه اول.',
    adrRef: 'ADR-005',
    techStack: ['FieldHelpTooltip', 'SearchableInventorySelect', 'Fast Invoice-Item Flow', 'Server Quota & JWT Guard'],
    dependencies: ['m-baz-10'],
    assigneeRole: 'تیم توسعه فرانت‌اند و امنیت سرور',
    progressPercent: 100
  },

  // =========================================================================
  // FUTURE — نقشه راه آینده هابینو حسابداری
  // =========================================================================
  {
    id: 'm-fut-101',
    phaseId: 'phase-future-addons',
    phaseTitle: 'فاز ۳ (آینده): افزونه‌های هوشمند فروش، OCR اسناد مالی و اتوماسیون',
    day: 45,
    targetQuarter: 'آینده - گام ۱',
    title: 'افزونه پارسر و اتوماسیون اسناد و صورتحساب‌های مالی (OCR هوشمند)',
    description: 'استخراج خودکار ردیف‌ها، طرف‌حساب و مالیات از تصویر یا PDF فاکتورهای خرید و هزینه‌ها با پیش‌نمایش دقیق و تزریق تاییدشده به دفتر کل.',
    status: 'planned',
    category: 'ai_siraflow',
    priority: 'P0',
    complexity: 'epic',
    riskLevel: 'medium',
    kpiMetric: 'دقت استخراج بالای ۹۵٪ اقلام فاکتور و کاهش ۸۰٪ زمان ورود دستی سند',
    technicalRationale: 'اولین افزونه پرفروش هابینو حسابداری برای حذف تایپ دستی فاکتورهای خرید.',
    adrRef: 'ADR-007',
    techStack: ['Vision OCR Parser', 'Atomic Ledger Adapter', 'Schema Validator'],
    dependencies: ['m-102'],
    assigneeRole: 'تیم هوش مصنوعی و اتوماسیون اسناد',
    progressPercent: 0
  },
  {
    id: 'm-fut-102',
    phaseId: 'phase-future-addons',
    phaseTitle: 'فاز ۳ (آینده): افزونه‌های هوشمند فروش، OCR اسناد مالی و اتوماسیون',
    day: 55,
    targetQuarter: 'آینده - گام ۱',
    title: 'افزونه دستیار هوشمند فروش و پشتیبانی SMB متصل به حسابداری',
    description: 'پاسخگویی هوشمند به استعلام قیمت و موجودی مشتریان، رزرو کالا و تبدیل مستقیم سفارش تاییدشده به پیش‌فاکتور یا فاکتور در هسته هابینو.',
    status: 'planned',
    category: 'ai_siraflow',
    priority: 'P1',
    complexity: 'high',
    riskLevel: 'medium',
    kpiMetric: 'تبدیل خودکار سفارش به پیش‌فاکتور تراز شده با موجودی لحظه‌ای انبار',
    technicalRationale: 'ایجاد جریان درآمدی تکرارشونده از طریق افزونه‌های ماژولار مصوب بنیانگذار.',
    adrRef: 'ADR-007',
    techStack: ['Inventory Connector', 'Order-to-Invoice Bridge'],
    dependencies: ['m-106'],
    assigneeRole: 'مهندس افزونه‌های فروش',
    progressPercent: 0
  },
  {
    id: 'm-fut-103',
    phaseId: 'phase-future-addons',
    phaseTitle: 'فاز ۳ (آینده): افزونه‌های هوشمند فروش، OCR اسناد مالی و اتوماسیون',
    day: 65,
    targetQuarter: 'آینده - گام ۲',
    title: 'افزونه بهینه‌سازی سبد خرید و تدارکات چندتأمینی متصل به انبار',
    description: 'تحلیل کمبود موجودی، مقایسه قیمت تأمین‌کنندگان طرف حساب و صدور خودکار سفارش خرید و سند بدهی متناظر در حسابداری.',
    status: 'planned',
    category: 'accounting_ledger',
    priority: 'P2',
    complexity: 'high',
    riskLevel: 'low',
    kpiMetric: 'کاهش هزینه تدارکات فروشگاه‌ها و جلوگیری از توقف فروش بر اثر کسری کالا',
    technicalRationale: 'پیوند هوشمند بین بخش بازرگانی/خرید و حسابداری بهای تمام‌شده.',
    adrRef: 'ADR-007',
    techStack: ['Reorder Optimizer', 'Supplier Price Matrix'],
    dependencies: ['m-106'],
    assigneeRole: 'تحلیلگر زنجیره تامین و مالی',
    progressPercent: 0
  },
  {
    id: 'm-fut-104',
    phaseId: 'phase-future-addons',
    phaseTitle: 'فاز ۳ (آینده): افزونه‌های هوشمند فروش، OCR اسناد مالی و اتوماسیون',
    day: 75,
    targetQuarter: 'آینده - گام ۲',
    title: 'توسعه دستیار صوتی پیشرفته سیناپس و ارکستراتور جریان کاری مالی',
    description: 'گسترش دستورات صوتی با تایید صریح کاربر برای اسناد ترکیبی، یادآوری سررسید چک‌ها و طراحی اتوماسیون‌های مالی کشیدن-و-رهاکردن.',
    status: 'planned',
    category: 'ai_siraflow',
    priority: 'P1',
    complexity: 'high',
    riskLevel: 'medium',
    kpiMetric: 'حفظ ۱۰۰٪ قید تایید صریح در عملیات نوشتنی و پاسخ سریع گزارش‌های صوتی',
    technicalRationale: 'تسریع کار حسابداران و مدیران بدون نوشتن فرمول یا گزارش پیچیده.',
    adrRef: 'ADR-002',
    techStack: ['Synapse Voice Protocol', 'Workflow Rule Engine'],
    dependencies: ['m-fut-101'],
    assigneeRole: 'تیم هوش صوتی سیناپس',
    progressPercent: 0
  },
  {
    id: 'm-fut-201',
    phaseId: 'phase-future-accounting',
    phaseTitle: 'فاز ۴ (آینده): ماژول‌های تخصصی حسابداری و بسته‌های اصناف پیشرفته',
    day: 85,
    targetQuarter: 'آینده - گام ۳',
    title: 'انبارداری چندانباره و کاردکس حواله انتقال بین انبارها',
    description: 'تعریف انبارهای مجزا (اصلی، شعبه، ضایعات، امانی)، ثبت سند انتقال بین‌انباری بدون مغایرت ارزش ریالی و کنترل نقطه سفارش هر انبار.',
    status: 'completed',
    category: 'accounting_ledger',
    priority: 'P1',
    complexity: 'epic',
    riskLevel: 'medium',
    kpiMetric: 'تطابق ۱۰۰٪ جمع موجودی انبارهای تفکیکی با حساب کل موجودی کالا',
    technicalRationale: 'نیاز اصلی شرکت‌های پخش و فروشگاه‌های دارای چند شعبه یا انبار.',
    adrRef: 'ADR-007',
    techStack: ['Multi-Warehouse Ledger', 'Stock Transfer Engine'],
    dependencies: ['m-106'],
    assigneeRole: 'معمار ماژول انبار پیشرفته',
    progressPercent: 100
  },
  {
    id: 'm-fut-202',
    phaseId: 'phase-future-accounting',
    phaseTitle: 'فاز ۴ (آینده): ماژول‌های تخصصی حسابداری و بسته‌های اصناف پیشرفته',
    day: 95,
    targetQuarter: 'آینده - گام ۳',
    title: 'افزونه حرفه‌ای محاسبه متریال تولید، فرمول ساخت (BOM) و بهای تمام‌شده صنعتی',
    description: 'تعریف درخت محصول چندسطحی (BOM)، مصرف مواد اولیه از انبار، تخصیص دستمزد و سربار تولید و محاسبه دقیق بهای تمام‌شده هر بچ تولیدی.',
    status: 'planned',
    category: 'accounting_ledger',
    priority: 'P1',
    complexity: 'epic',
    riskLevel: 'high',
    kpiMetric: 'تراز دقیق مصرف مواد اولیه با بهای تمام‌شده کالای ساخته‌شده در دفتر کل',
    technicalRationale: 'اجرای تعهد معماری مبنی بر ارائه ماژول تولید به‌صورت حرفه‌ای و کامل نه ابزار ناقص.',
    adrRef: 'ADR-007',
    techStack: ['BOM Engine', 'WIP & Cost Accounting'],
    dependencies: ['m-fut-201'],
    assigneeRole: 'تحلیلگر حسابداری صنعتی',
    progressPercent: 0
  },
  {
    id: 'm-fut-203',
    phaseId: 'phase-future-accounting',
    phaseTitle: 'فاز ۴ (آینده): ماژول‌های تخصصی حسابداری و بسته‌های اصناف پیشرفته',
    day: 105,
    targetQuarter: 'آینده - گام ۴',
    title: 'بسته‌های تخصصی اصناف (رستوران، داروخانه، طلا و فروشگاه زنجیره‌ای) + چاپگر دوم',
    description: 'قالب‌های آماده صندوق سریع، مدیریت تاریخ انقضا/سری ساخت، عیار و اجرت، و ارسال هم‌زمان فیش سفارش به چاپگر حرارتی دوم (آشپزخانه/انبار).',
    status: 'planned',
    category: 'bazaar_market',
    priority: 'P1',
    complexity: 'high',
    riskLevel: 'low',
    kpiMetric: 'راه‌اندازی اختصاصی هر صنف در کمتر از ۵ دقیقه با اتصال چند پرینتر حرارتی',
    technicalRationale: 'گسترش سهم بازار در اصناف تخصصی با حفظ سادگی هسته پایه.',
    adrRef: 'ADR-007',
    techStack: ['Vertical Guild Packs', 'Dual Thermal Printer Queue'],
    dependencies: ['m-baz-04'],
    assigneeRole: 'تیم محصول و سخت‌افزار اصناف',
    progressPercent: 0
  },
  {
    id: 'm-fut-204',
    phaseId: 'phase-future-accounting',
    phaseTitle: 'فاز ۴ (آینده): ماژول‌های تخصصی حسابداری و بسته‌های اصناف پیشرفته',
    day: 108,
    targetQuarter: 'نسخه V1.1',
    title: 'تفکیک فروش اقساطی از ماژول مستقل قراردادهای وام و تسهیلات (دریافتی / پرداختی)',
    description: 'ارائه دو زیربخش مجزا در اقساط و تسهیلات با دفترچه قسط مستقل برای وام‌های بانکی/صندوقی (تفکیک اصل وام و سود تسهیلات) بدون آسیب به اقساط فاکتورمحور V1.0.',
    status: 'completed',
    category: 'accounting_ledger',
    priority: 'P1',
    complexity: 'high',
    riskLevel: 'medium',
    kpiMetric: 'تطابق ۱۰۰٪ سند دریافت وام، بازپرداخت اصل و هزینه مالی در تراز کل',
    technicalRationale: 'اجرای مصوبه جلسه مشاور ارشد و بنیان‌گذار برای تفکیک تسهیلات بانکی از فروش اقساطی.',
    adrRef: 'ADR-002',
    techStack: ['Loan Amortization Engine', 'Atomic Ledger Sync'],
    dependencies: ['m-103'],
    assigneeRole: 'مهندس ماژول‌های مالی',
    progressPercent: 100
  },
  {
    id: 'm-fut-205',
    phaseId: 'phase-future-accounting',
    phaseTitle: 'فاز ۴ (آینده): ماژول‌های تخصصی حسابداری و بسته‌های اصناف پیشرفته',
    day: 112,
    targetQuarter: 'نسخه V1.1',
    title: 'انبارگردانی رسمی با سند تعدیل کسری/اضافات، تیپ قیمتی فروش و یادداشت/@اشاره سند',
    description: 'فرآیند رسمی شمارش انبار و صدور سند خودکار تعدیل موجودی، تعریف چند تیپ قیمتی فروش (همکار/مصرف‌کننده/عمده) و بخش یادداشت داخلی با @اشاره کاربران روی اسناد.',
    status: 'completed',
    category: 'accounting_ledger',
    priority: 'P1',
    complexity: 'high',
    riskLevel: 'medium',
    kpiMetric: 'ثبت اتمیک سند تعدیل انبارگردانی بدون برهم‌زدن کارتکس و همکاری تیمی روی اسناد',
    technicalRationale: 'تکمیل بسته رقابتی نسخه V1.1 مطابق مصوبه جلسه بررسی رقیب.',
    adrRef: 'ADR-007',
    techStack: ['Stocktake Reconciliation', 'Price Tiers', 'Tenant Notes & Mentions'],
    dependencies: ['m-fut-201'],
    assigneeRole: 'تیم محصول و هسته عملیات',
    progressPercent: 100
  },
  {
    id: 'm-fut-206',
    phaseId: 'phase-future-accounting',
    phaseTitle: 'فاز ۴ (آینده): ماژول‌های تخصصی حسابداری و بسته‌های اصناف پیشرفته',
    day: 113,
    targetQuarter: 'نسخه V1.1',
    title: 'اصلاح پیش‌فرض‌های RBAC نقش‌ها، اعطای مجوز با تأیید کارفرما و پنهان‌سازی مطلق منوها',
    description: 'اصلاح ماتریس دسترسی صندوق‌دار، انباردار، حسابدار و حسابرس طبق تفکیک وظایف، فعال‌سازی سفارشی‌سازی مجوز هر نقش/کاربر با تأیید کارفرما و اتصال سایدبار/اعلان‌ها به مجوز واقعی (Zero Visual Leak).',
    status: 'completed',
    category: 'multitenancy',
    priority: 'P0',
    complexity: 'high',
    riskLevel: 'medium',
    kpiMetric: 'صفر دسترسی غیرمجاز بین فروش، انبار و خزانه و عدم رندر منوهای فاقد مجوز',
    technicalRationale: 'اجرای مصوبه جلسه ۱۶ آذر بنیان‌گذار و مشاور ارشد برای حاکمیت کامل کارفرما و کنترل داخلی.',
    adrRef: 'ADR-008',
    techStack: ['HabinoAuthEngine', 'UserManagementView', 'Tenant RLS Audit'],
    dependencies: ['m-baz-03'],
    assigneeRole: 'تیم امنیت و کنترل دسترسی',
    progressPercent: 100
  },
  {
    id: 'm-fut-207',
    phaseId: 'phase-future-accounting',
    phaseTitle: 'فاز ۴ (آینده): ماژول‌های تخصصی حسابداری و بسته‌های اصناف پیشرفته',
    day: 114,
    targetQuarter: 'نسخه V1.1',
    title: 'داشبورد، نمودارها و مانیتورهای اختصاصی و شخصی‌سازی‌شده برای هر نقش',
    description: 'حذف کامل نمایش سود، بهای تمام‌شده و خزانه کل برای نقش‌های فاقد مجوز، ارائه ویجت‌ها و نمودارهای عملیاتی اختصاصی هر نقش و امکان شخصی‌سازی چیدمان داشبورد با تایید کارفرما.',
    status: 'completed',
    category: 'bazaar_market',
    priority: 'P1',
    complexity: 'medium',
    riskLevel: 'low',
    kpiMetric: 'جداسازی ۱۰۰٪ ویجت‌های مالی از نمای انباردار و صندوق‌دار در تست مرورگر',
    technicalRationale: 'تکمیل تجربه کاربری اختصاصی هر نقش و حفظ محرمانگی داده‌های سود کسب‌وکار.',
    adrRef: 'ADR-008',
    techStack: ['Dashboard Widgets Registry', 'Role-Scoped Analytics', 'ModalPortal'],
    dependencies: ['m-fut-206'],
    assigneeRole: 'تیم رابط کاربری و تحلیل مالی',
    progressPercent: 100
  },
  {
    id: 'm-fut-208',
    phaseId: 'phase-future-accounting',
    phaseTitle: 'فاز ۴ (آینده): ماژول‌های تخصصی حسابداری و بسته‌های اصناف پیشرفته',
    day: 114,
    targetQuarter: 'نسخه V1.1',
    title: 'خوشامدگویی زمان/نقش‌محور، Hub انحصاری مالک، ویجت «فروش امروز من» و پالایش ناوبری حسابرس',
    description: 'جایگزینی پیام ثابت خوشامدگویی با پیام اوقات و نقش‌محور همراه آواتار، حذف کامل مرکز افزونه‌ها و فروشگاه ماژولار از منوی غیرمالک، ثبت صادرکننده فاکتور برای نمایش ریز «فروش امروز من» بدون نشت سود و مخفی‌سازی عملیات نوشتنی منوی مالی برای حسابرس.',
    status: 'completed',
    category: 'bazaar_market',
    priority: 'P1',
    complexity: 'medium',
    riskLevel: 'low',
    kpiMetric: 'تفکیک ۱۰۰٪ فروش روزانه هر فروشنده/صندوق‌دار و صفر دسترسی دیداری غیرمالک به Hub',
    technicalRationale: 'اجرای مصوبه جلسه ۱۷ آذر بنیان‌گذار و مشاور ارشد برای شخصی‌سازی عملیاتی و تمرکز محیط کاری نقش‌ها.',
    adrRef: 'ADR-009',
    techStack: ['Role/Time Greeting', 'Invoice Attribution', 'Zero Visual Leak'],
    dependencies: ['m-fut-206', 'm-fut-207'],
    assigneeRole: 'تیم محصول و کنترل دسترسی',
    progressPercent: 100
  },
  {
    id: 'm-fut-209',
    phaseId: 'phase-future-accounting',
    phaseTitle: 'فاز ۴ (آینده): ماژول‌های تخصصی حسابداری و بسته‌های اصناف پیشرفته',
    day: 115,
    targetQuarter: 'نسخه V1.1',
    title: 'انتخاب نوع تسویه در فاکتورنویسی سریع و تکمیل سلف‌سرویس پروفایل و آواتار کاربر',
    description: 'افزودن انتخابگر نوع تسویه حساب (نقدی/بانکی/نسیه/چک) و حساب بانکی مقصد در فرم فاکتورنویسی سریع مطابق قوانین چک صیادی و حسابداری، همراه با مودال و مسیر امن سروری تکمیل پروفایل و بارگذاری آواتار فشرده برای تمام نقش‌ها.',
    status: 'completed',
    category: 'accounting_ledger',
    priority: 'P1',
    complexity: 'medium',
    riskLevel: 'medium',
    kpiMetric: 'هدایت دقیق تسویه نقد به صندوق ۱۰۱۰۱ و کارتخوان به بانک منتخب ۱۰۱۰۲ و آپلود ایمن آواتار برای همه نقش‌ها',
    technicalRationale: 'کاهش خطای ثبت دریافتی‌ها در صندوق سریع و تکمیل هویت کاربری پرسنل با رعایت قفل هسته حسابداری.',
    adrRef: 'ADR-009',
    techStack: ['Quick Invoice Settlement', 'PUT /api/auth/my-profile', 'Supabase Storage'],
    dependencies: ['m-fut-208'],
    assigneeRole: 'تیم پرداخت، فاکتور و احراز هویت',
    progressPercent: 100
  },
  {
    id: 'm-fut-210',
    phaseId: 'phase-future-accounting',
    phaseTitle: 'فاز ۴ (آینده): ماژول‌های تخصصی حسابداری و بسته‌های اصناف پیشرفته',
    day: 116,
    targetQuarter: 'نسخه V1.1',
    title: 'تنظیمات اختصاصی کاربر مستأجر («تنظیمات من»)، TOTP واقعی و قفل اضطراری PIN',
    description: 'ارتقای UserProfilePage به ۴ تب اختصاصی با FORCE RLS در user_personal_settings، MFA واقعی Supabase TOTP، قفل اضطراری PIN خودکار و همگام‌سازی کامل توکن‌های --habino-*.',
    status: 'completed',
    category: 'multitenancy',
    priority: 'P1',
    complexity: 'medium',
    riskLevel: 'low',
    kpiMetric: 'جداسازی کامل تنظیمات شخصی از تنظیمات سازمانی و صفر نوشتن در نشست فقط‌خواندنی',
    technicalRationale: 'پرامپت ۱۷ تکمیل و در RESOLVED_ISSUES_LEDGER ثبت شد.',
    adrRef: 'ADR-009',
    techStack: ['UserProfilePage', 'user_personal_settings', 'Supabase TOTP'],
    dependencies: ['m-fut-209'],
    assigneeRole: 'تیم امنیت و تجربه کاربری',
    progressPercent: 100
  },
  {
    id: 'm-fut-211',
    phaseId: 'phase-future-accounting',
    phaseTitle: 'فاز ۴ (آینده): ماژول‌های تخصصی حسابداری و بسته‌های اصناف پیشرفته',
    day: 117,
    targetQuarter: 'نسخه V1.1',
    title: 'الگوی یکپارچه Skeleton UI و بازطراحی ۴حالته نشانگر صف آفلاین (Outbox)',
    description: 'افزودن SkeletonUI.tsx با پشتیبانی prefers-reduced-motion و بازطراحی OutboxSyncBadge روی ModalPortal با شمارنده دقیق، حالت خطا/تعارض کلیک‌پذیر و حذف انیمیشن‌های مزاحم.',
    status: 'completed',
    category: 'pwa_devops',
    priority: 'P1',
    complexity: 'low',
    riskLevel: 'low',
    kpiMetric: 'دسترس‌پذیری role="status" + aria-live="polite" و صفر تغییر در منطق صف آفلاین',
    technicalRationale: 'پرامپت ۱۸ تکمیل و در RESOLVED_ISSUES_LEDGER ثبت شد.',
    adrRef: 'ADR-003',
    techStack: ['SkeletonUI', 'OutboxSyncBadge', 'ModalPortal'],
    dependencies: ['m-104'],
    assigneeRole: 'تیم رابط کاربری و PWA',
    progressPercent: 100
  },
  {
    id: 'm-fut-212',
    phaseId: 'phase-future-accounting',
    phaseTitle: 'فاز ۴ (آینده): ماژول‌های تخصصی حسابداری و بسته‌های اصناف پیشرفته',
    day: 118,
    targetQuarter: 'نسخه V1.1',
    title: 'پیش‌نمایش و برش تعاملی تصویر پروفایل (AvatarCropModal)',
    description: 'ساخت مودال بدون وابستگی با HTML5 Canvas، قفل لبه clampCropOffset، چرخ ماوس غیرفعال‌نشده (passive: false)، چرخش ۹۰° و نردبان فشرده‌سازی EXIF-aware WebP/JPEG متصل به پروفایل و ورود.',
    status: 'completed',
    category: 'pwa_devops',
    priority: 'P2',
    complexity: 'low',
    riskLevel: 'low',
    kpiMetric: 'صفر وابستگی جدید، قفل کامل در نشست فقط‌خواندنی و صفر یافته در LoopGuard',
    technicalRationale: 'پرامپت ۱۹ تکمیل و در RESOLVED_ISSUES_LEDGER ثبت شد.',
    adrRef: 'ADR-009',
    techStack: ['HTML5 Canvas', 'Pointer Events', 'ModalPortal'],
    dependencies: ['m-fut-210'],
    assigneeRole: 'تیم تجربه کاربری',
    progressPercent: 100
  },
  {
    id: 'm-fut-213',
    phaseId: 'phase-future-accounting',
    phaseTitle: 'فاز ۴ (آینده): ماژول‌های تخصصی حسابداری و بسته‌های اصناف پیشرفته',
    day: 119,
    targetQuarter: 'نسخه V1.1',
    title: 'بازطراحی مینیمال/لیستی صندوق و بانک و ارتقای Habino LoopGuard (Audits #11–#13)',
    description: 'تبدیل کارت‌های سنگین Banks.tsx به فهرست فشرده و مقیاس‌پذیر با سوییچ نمای کارتی، مرتب‌سازی، نوار خلاصه یکپارچه، ConfirmDialog در PayrollStudio/AssistantTrainingDocModal و افزودن Audits #11–#13 به Habino LoopGuard.',
    status: 'completed',
    category: 'accounting_ledger',
    priority: 'P1',
    complexity: 'medium',
    riskLevel: 'low',
    kpiMetric: 'صفر یافته LoopGuard روی Banks/AvatarCropModal/BankLogo/index.css و صفر حذف بدون تأیید در کل مخزن',
    technicalRationale: 'پرامپت ۲۰ تکمیل و در RESOLVED_ISSUES_LEDGER ثبت شد.',
    adrRef: 'ADR-005',
    techStack: ['Minimal Ledger List', 'Habino LoopGuard', 'ConfirmDialog'],
    dependencies: ['m-106'],
    assigneeRole: 'تیم رابط کاربری و تضمین کیفیت',
    progressPercent: 100
  },
  {
    id: 'm-fut-214',
    phaseId: 'phase-future-accounting',
    phaseTitle: 'فاز ۴ (آینده): ماژول‌های تخصصی حسابداری و بسته‌های اصناف پیشرفته',
    day: 120,
    targetQuarter: 'نسخه V1.1',
    title: 'معماری Hub & Spoke ماژول مالی و حسابداری (پرامپت ۱۵)',
    description: 'LedgerHubView، LedgerSubpageHeader، LedgerViewId و نام‌گذاری یکدست فعال‌اند؛ تفکیک فیزیکی زیرکامپوننت‌های جداگانه از Ledger.tsx در صف تأیید باقی مانده است.',
    status: 'in_progress',
    category: 'accounting_ledger',
    priority: 'P1',
    complexity: 'medium',
    riskLevel: 'medium',
    kpiMetric: 'تفکیک کامل فایل‌های manual/journal/ledger بدون تغییر در هسته دوبل',
    technicalRationale: 'حفظ پایداری هسته حسابداری تا صدور تأیید نهایی برای جابه‌جایی کدهای Ledger.tsx.',
    adrRef: 'ADR-002',
    techStack: ['LedgerHubView', 'LedgerSubpageHeader', 'React'],
    dependencies: ['m-102'],
    assigneeRole: 'تیم معماری رابط مالی',
    progressPercent: 70
  },
  {
    id: 'm-fut-215',
    phaseId: 'phase-future-accounting',
    phaseTitle: 'فاز ۴ (آینده): ماژول‌های تخصصی حسابداری و بسته‌های اصناف پیشرفته',
    day: 121,
    targetQuarter: 'نسخه V1.1',
    title: 'خصوصی‌سازی کانال‌های CRM، RPCهای اتمیک و همگام‌سازی تم TenantCrm (پرامپت ۱۶)',
    description: 'مایگریشن‌های 20270101/20270102، crm_channel_members با FORCE RLS، RPCهای اتمیک، CrmMemberPicker و تست test:crm-referrals فعال‌اند؛ یکدست‌سازی کلاس‌های قدیمی در TenantCrm.tsx باقی مانده است.',
    status: 'in_progress',
    category: 'multitenancy',
    priority: 'P1',
    complexity: 'medium',
    riskLevel: 'low',
    kpiMetric: 'حذف ۱۰۰٪ کلاس‌های ثابت روشن/قدیمی از TenantCrm.tsx و صفر نشت بین اعضا',
    technicalRationale: 'امنیت و منطق دیتابیس تکمیل شده؛ تنها موج همگام‌سازی توکن‌های بصری باقی است.',
    adrRef: 'ADR-001',
    techStack: ['crm_channel_members', 'CrmMemberPicker', 'FORCE RLS'],
    dependencies: ['m-101'],
    assigneeRole: 'تیم امنیت و رابط کاربری',
    progressPercent: 80
  },
  {
    id: 'm-fut-216',
    phaseId: 'phase-future-accounting',
    phaseTitle: 'فاز ۴ (آینده): ماژول‌های تخصصی حسابداری و بسته‌های اصناف پیشرفته',
    day: 122,
    targetQuarter: 'نسخه V1.1 - موج ۱A',
    title: 'موتور عیب‌یابی مستقل، توقف خودترمیمی و اصلاح فرمول‌های P0/P1 (پرامپت ۲۱)',
    description: 'پیاده‌سازی ۵ محور مصوب بنیان‌گذار (قرارداد CoA با statementSection، اوراکل مستقل loans_vs_gl، توقف خودترمیمی مخرب، fuzzing چندسندی، هشدار غیرخاموش Watchdog) و رفع انحراف‌های فرمولی. باقی‌مانده (payrollEngine سال‌محور، فقط‌خواندنی‌کردن selfHealTenantLedger و تفکیک بدهی بلندمدت در financialAccountingEngine) به پرامپت ۲۵ منتقل شد.',
    status: 'in_progress',
    category: 'accounting_ledger',
    priority: 'P0',
    complexity: 'epic',
    riskLevel: 'high',
    kpiMetric: 'صفر اثر سود روی اصل وام 40501، صفر خودترمیمی خودکار و عبور ۱۰۰٪ از fuzzing چندسندی',
    technicalRationale: 'رفع ریشه‌ای نقاط کور کشف‌شده پس از BUG-LOAN-CLIENT-LEDGER-01 و ممیزی استانداردهای ایران و IFRS.',
    adrRef: 'ADR-002',
    techStack: ['AccountPostingContract', 'Independent Audit Oracle', 'Habino LoopGuard'],
    dependencies: ['m-102'],
    assigneeRole: 'معمار هسته مالی و QA',
    progressPercent: 60
  },
  {
    id: 'm-fut-217',
    phaseId: 'phase-future-accounting',
    phaseTitle: 'فاز ۴ (آینده): ماژول‌های تخصصی حسابداری و بسته‌های اصناف پیشرفته',
    day: 123,
    targetQuarter: 'نسخه V1.1 - موج ۱B',
    title: 'صداقت تولیدی، اصلاح CP1256 دیسکت بیمه و مهاجرت localStorage به ابر (پرامپت ۲۲)',
    description: 'اصلاح بایت‌های معیوب CP1256_TABLE (ك/ف/ق) در ssoDbfEngine، حذف چک‌های هاردکد passed: true از DiagnosticModule، برچسب شبیه‌ساز TSP و Math.round، bazaarFixtures و مایگریشن SQL با اصلاح DROP POLICY و COALESCE.',
    status: 'completed',
    category: 'multitenancy',
    priority: 'P0',
    complexity: 'high',
    riskLevel: 'medium',
    kpiMetric: 'صفر خطای بایتی DBF، صفر چک جعلی و صفر داده تجاری وابسته صرفاً به localStorage',
    technicalRationale: 'حذف ریسک ازدست‌رفتن داده و تضمین صداقت وضعیت سرویس‌ها پیش از عرضه تجاری.',
    adrRef: 'ADR-001',
    techStack: ['Windows-1256 DBF', 'Supabase FORCE RLS', 'Offline Outbox'],
    dependencies: ['m-fut-216'],
    assigneeRole: 'تیم بک‌اند و هسته (برش‌محور)',
    progressPercent: 100
  },
  {
    id: 'm-fut-218',
    phaseId: 'phase-future-accounting',
    phaseTitle: 'فاز ۴ (آینده): ماژول‌های تخصصی حسابداری و بسته‌های اصناف پیشرفته',
    day: 124,
    targetQuarter: 'نسخه V1.2 - موج ۲',
    title: 'هم‌ترازی رقابتی: مغایرت بانکی، ماده ۱۶۹/ارزش افزوده، استهلاک و جریان وجوه نقد (پرامپت ۲۳)',
    description: 'ساخت ۴ موتور مستقل Pure TypeScript تکمیل و تست شده است؛ اتصال به UI و store.tsx به پرامپت تجمیعی ۲۵ منتقل شد.',
    status: 'in_progress',
    category: 'accounting_ledger',
    priority: 'P1',
    complexity: 'epic',
    riskLevel: 'medium',
    kpiMetric: 'اختلاف صفر ریال در مغایرت بانکی، تطبیق ارزش افزوده با 20301 و تساوی تغییر نقد با 101xx',
    technicalRationale: 'پر کردن شکاف‌های اصلی رقابتی هابینو در برابر سپیدار، محک و Xero.',
    adrRef: 'ADR-002',
    techStack: ['Bank Reconciliation', 'Tax Reporting 169', 'Fixed Assets', 'Cash Flow IAS 7'],
    dependencies: ['m-fut-216'],
    assigneeRole: 'تیم موتورهای محاسباتی (۴ برش مستقل)',
    progressPercent: 50
  },
  {
    id: 'm-fut-219',
    phaseId: 'phase-future-accounting',
    phaseTitle: 'فاز ۴ (آینده): ماژول‌های تخصصی حسابداری و بسته‌های اصناف پیشرفته',
    day: 125,
    targetQuarter: 'نسخه V1.2 - موج ۳',
    title: 'یکدست‌سازی توکن‌های تم و تفکیک فایل‌های سنگین رابط کاربری (پرامپت ۲۴)',
    description: 'صرفاً ۳ کامپوننت کوچک تزئینی استخراج شده است؛ تفکیک واقعی Invoices/PayrollStudio/Settings/Installments و پاک‌سازی تم TenantCrm به پرامپت تجمیعی ۲۵ منتقل شد.',
    status: 'in_progress',
    category: 'pwa_devops',
    priority: 'P2',
    complexity: 'high',
    riskLevel: 'low',
    kpiMetric: 'صفر خطا در scan-ui --strict، نگهداری آسان زیرکامپوننت‌ها و تم یکدست در تمام پالت‌ها',
    technicalRationale: 'کاهش بدهی فنی رابط کاربری و ارتقای کیفیت تجربه بصری در تم روشن/تیره/رنگی.',
    adrRef: 'ADR-005',
    techStack: ['Theme Tokens', 'Component Decomposition', 'Habino LoopGuard'],
    dependencies: ['m-fut-214', 'm-fut-215'],
    assigneeRole: 'تیم رابط کاربری',
    progressPercent: 10
  },
  {
    id: 'm-fut-220',
    phaseId: 'phase-future-accounting',
    phaseTitle: 'فاز ۴ (آینده): ماژول‌های تخصصی حسابداری و بسته‌های اصناف پیشرفته',
    day: 126,
    targetQuarter: 'نسخه V1.2 - دور تجمیعی',
    title: 'پرونده اقساط با ریز محاسبات، پرونده وام با ریز اقساط و فرم قرارداد، و تجمیع باقی‌مانده‌ها (پرامپت ۲۵)',
    description: 'تجمیع تمام باقی‌مانده‌های واقعی ۲۱/۲۳/۲۴/۱۵/۱۶ (payrollEngine سال‌محور، selfHealTenantLedger فقط‌خواندنی، financialAccountingEngine، اتصال UI ۴ موتور، تفکیک فایل‌های سنگین و تم) به‌همراه پرونده کامل اقساط فروش، پرونده کامل وام با ریز محاسبات قراردادی/مؤثر و فرم رسمی قرارداد وام قابل ذخیره و چاپ.',
    status: 'planned',
    category: 'accounting_ledger',
    priority: 'P0',
    complexity: 'epic',
    riskLevel: 'medium',
    kpiMetric: 'پرونده اقساط/وام قابل چاپ و CSV با ریز محاسبات کامل، فرم قرارداد ذخیره‌شده در پرونده، صفر خودترمیمی مخرب و عبور ۱۰۰٪ از test-prompt25-consolidated',
    technicalRationale: 'جمع‌بندی واحد و بدون تکرار نیازهای جدید بنیان‌گذار و شکاف‌های باقی‌مانده پس از ممیزی ادغام.',
    adrRef: 'ADR-002',
    techStack: ['Installment Dossier', 'Loan Contract Form', 'PhysicalSignatureCanvas', 'Theme Tokens'],
    dependencies: ['m-fut-216', 'm-fut-217', 'm-fut-218'],
    assigneeRole: 'تیم هسته و رابط مالی (برش تجمیعی)',
    progressPercent: 0
  },
  {
    id: 'm-601',
    phaseId: 'phase-future-scale',
    phaseTitle: 'فاز ۵ (آینده): حسابداری چندارزی منطقه‌ای و استقرار محلی دفتر',
    day: 114,
    targetQuarter: 'آینده - گام ۵',
    title: 'زیرساخت پایه MENA، Currency Provider و پروفایل انطباق کشورها',
    description: 'تعریف IHabinoDataProvider با پیاده‌سازی ابری، ارزهای منطقه‌ای با دقت ۰/۲/۳ رقم و پروفایل‌های تقویم/مالیات؛ بدون تغییر در محاسبات دوبل نسخه ایران.',
    status: 'completed',
    category: 'architecture',
    priority: 'P1',
    complexity: 'medium',
    riskLevel: 'low',
    kpiMetric: 'حفظ رفتار ایران و پشتیبانی type-safe از ۸ پروفایل منطقه‌ای بدون نرخ VAT تأییدنشده',
    technicalRationale: 'ایجاد لایه سازگاری برای بازارهای همسایه پیش از افزودن تسعیر و استقرار محلی.',
    techStack: ['IHabinoDataProvider', 'Currency Precision', 'Country Compliance Profiles'],
    dependencies: ['m-102'],
    assigneeRole: 'معمار زیرساخت منطقه‌ای',
    progressPercent: 100
  },
  {
    id: 'm-fut-301',
    phaseId: 'phase-future-scale',
    phaseTitle: 'فاز ۵ (آینده): حسابداری چندارزی منطقه‌ای و استقرار محلی دفتر',
    day: 115,
    targetQuarter: 'آینده - گام ۵',
    title: 'حسابداری چندارزی، تسعیر ارز و انطباق تقویمی و مالیاتی منطقه‌ای',
    description: 'پشتیبانی از نرخ تبدیل ارز و سند خودکار سود/زیان تسعیر ارز، دقت اعشار ۰/۲/۳ رقمی، تقویم شمسی/میلادی/هجری و بسته مالیاتی منطقه‌ای.',
    status: 'planned',
    category: 'accounting_ledger',
    priority: 'P2',
    complexity: 'epic',
    riskLevel: 'medium',
    kpiMetric: 'صفر خطای گردکردن در تراز شش‌ستونی چندارزی برای ارزهای ۰ تا ۳ رقم اعشار',
    technicalRationale: 'آماده‌سازی هسته حسابداری برای کسب‌وکارهای بازرگانی ارزی و بازارهای همسایه.',
    adrRef: 'ADR-002',
    techStack: ['Multi-Currency Ledger', 'FX Revaluation Engine', 'i18n'],
    dependencies: ['m-102', 'm-601'],
    assigneeRole: 'معمار حسابداری بین‌الملل',
    progressPercent: 0
  },
  {
    id: 'm-602',
    phaseId: 'phase-future-scale',
    phaseTitle: 'فاز ۵ (آینده): حسابداری چندارزی منطقه‌ای و استقرار محلی دفتر',
    day: 116,
    targetQuarter: 'آینده - گام ۵',
    title: 'ارائه‌دهنده محلی SQLite و همگام‌سازی ترکیبی LAN',
    description: 'تکمیل پیاده‌سازی runtimeهای local_sqlite و hybrid_lan روی قرارداد داده مشترک، با حفظ جداسازی tenant و صف همگام‌سازی اختیاری.',
    status: 'in_progress',
    category: 'architecture',
    priority: 'P2',
    complexity: 'epic',
    riskLevel: 'high',
    kpiMetric: 'سازگاری داده و tenant در runtime محلی و LAN بدون تغییر در موتور مالی',
    technicalRationale: 'توسعه گام بعدی پس از ایجاد قرارداد داده و آداپتور ابری.',
    techStack: ['SQLite Data Provider', 'Hybrid LAN Bridge', 'Tenant Isolation'],
    dependencies: ['m-601'],
    assigneeRole: 'معمار زیرساخت و شبکه داخلی',
    progressPercent: 10
  },
  {
    id: 'm-fut-302',
    phaseId: 'phase-future-scale',
    phaseTitle: 'فاز ۵ (آینده): حسابداری چندارزی منطقه‌ای و استقرار محلی دفتر',
    day: 125,
    targetQuarter: 'آینده - گام ۵',
    title: 'نسخه استقرار محلی و شبکه داخلی دفتر حسابداری با همگام‌سازی اختیاری ابری',
    description: 'امکان میزبانی چندکاربره روی سرور داخلی شرکت یا کارگاه برای محیط‌های حساس یا کم‌دسترس به اینترنت همراه با پل همگام‌سازی ابری.',
    status: 'planned',
    category: 'architecture',
    priority: 'P2',
    complexity: 'epic',
    riskLevel: 'high',
    kpiMetric: 'یکپارچگی ۱۰۰٪ هسته حسابداری و مهاجرت بدون اختلاف تراز بین نسخه ابری و شبکه داخلی',
    technicalRationale: 'پاسخ به نیاز شرکت‌های صنعتی و حسابداری با چند کاربر در شبکه داخلی.',
    adrRef: 'ADR-003',
    techStack: ['StorageAdapter', 'On-Premise Sync Bridge', 'Encrypted Backup'],
    dependencies: ['m-104', 'm-602'],
    assigneeRole: 'معمار زیرساخت و شبکه داخلی',
    progressPercent: 0
  }
];

export const ROADMAP_STORAGE_KEY = 'habino_accounting_roadmap_v7';
export const ADR_STORAGE_KEY = 'habino_accounting_adrs_v7';

export function getStoredRoadmapMilestones(): Milestone[] {
  try {
    const raw = localStorage.getItem(ROADMAP_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const missingInitialMilestones = INITIAL_ROADMAP_MILESTONES.filter(
          initItem => !parsed.some((m: Milestone) => m.id === initItem.id)
        );
        if (missingInitialMilestones.length > 0) {
          const merged = [...parsed, ...missingInitialMilestones];
          saveStoredRoadmapMilestones(merged);
          return merged;
        }
        return parsed;
      }
    }
  } catch (e) {
    console.error('Error reading roadmap from storage:', e);
  }
  return INITIAL_ROADMAP_MILESTONES;
}

export function saveStoredRoadmapMilestones(milestones: Milestone[]): void {
  try {
    localStorage.setItem(ROADMAP_STORAGE_KEY, JSON.stringify(milestones));
  } catch (e) {
    console.error('Error saving roadmap to storage:', e);
  }
}

export function addCustomMilestone(data: {
  title: string;
  phaseId: string;
  category: MilestoneCategory;
  priority: MilestonePriority;
  complexity: 'low' | 'medium' | 'high' | 'epic';
  description: string;
  rationale: string;
  kpiTarget: string;
  techStack: string[];
  assignee: string;
}): Milestone {
  const current = getStoredRoadmapMilestones();
  const phase = ROADMAP_PHASES.find(p => p.id === data.phaseId) || ROADMAP_PHASES[ROADMAP_PHASES.length - 1];
  const newMilestone: Milestone = {
    id: `m-custom-${Date.now()}`,
    phaseId: data.phaseId,
    phaseTitle: phase.title,
    day: Math.max(30, ...current.map(m => m.day)) + 1,
    targetQuarter: V1_RELEASE_PHASE_IDS.includes(data.phaseId as (typeof V1_RELEASE_PHASE_IDS)[number]) ? 'V1.0' : 'آینده',
    title: data.title,
    description: data.description,
    status: 'planned',
    category: data.category,
    priority: data.priority,
    complexity: data.complexity,
    riskLevel: 'medium',
    kpiMetric: data.kpiTarget,
    technicalRationale: data.rationale,
    techStack: data.techStack,
    dependencies: [],
    assigneeRole: data.assignee,
    progressPercent: 0
  };
  const updated = [newMilestone, ...current];
  saveStoredRoadmapMilestones(updated);
  return newMilestone;
}

export const addCustomRoadmapMilestone = addCustomMilestone;

export function getStoredADRs(): ArchitectureDecisionRecord[] {
  try {
    const raw = localStorage.getItem(ADR_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const missingAdrs = INITIAL_ADRS.filter(
          initAdr => !parsed.some((a: ArchitectureDecisionRecord) => a.code === initAdr.code)
        );
        if (missingAdrs.length > 0) {
          const merged = [...parsed, ...missingAdrs];
          saveStoredADRs(merged);
          return merged;
        }
        return parsed;
      }
    }
  } catch (e) {
    console.error('Error reading ADRs from storage:', e);
  }
  return INITIAL_ADRS;
}

export function saveStoredADRs(adrs: ArchitectureDecisionRecord[]): void {
  try {
    localStorage.setItem(ADR_STORAGE_KEY, JSON.stringify(adrs));
  } catch (e) {
    console.error('Error saving ADRs to storage:', e);
  }
}

// Backward compatibility alias for legacy imports
export const ROADMAP_30_DAYS = INITIAL_ROADMAP_MILESTONES.slice(0, 9);

// ==============================================================================
// NEXT-STEP ENGINE & RECOMMENDATIONS ARCHITECTURE (HABINO ACCOUNTING)
// ==============================================================================

export interface ProposedNextStep {
  milestone: Milestone;
  urgencyScore: number; // 1-100
  reasoning: string;
  impactArea: string;
  estimatedEffortDays: number;
  blockerRisk: 'high' | 'medium' | 'low';
}

export interface NextStepAnalysis {
  immediateNextStep: Milestone | null;
  immediateRationale: string;
  proposedNextSteps: ProposedNextStep[];
  currentSprintMilestones: Milestone[];
  completedCount: number;
  totalCount: number;
  overallProgressPercent: number;
  currentPhaseIndex: number;
  currentPhase: RoadmapPhase;
  criticalPathMilestones: Milestone[];
}

export function calculateNextStepAnalysis(milestones: Milestone[]): NextStepAnalysis {
  const totalCount = milestones.length;
  const completedCount = milestones.filter(m => m.status === 'completed').length;
  const currentSprintMilestones = milestones.filter(m => m.status === 'in_progress');

  const overallProgressPercent =
    totalCount > 0
      ? Math.round(
          milestones.reduce((acc, m) => acc + (m.progressPercent || (m.status === 'completed' ? 100 : 0)), 0) /
            totalCount
        )
      : 0;

  const activePhase = ROADMAP_PHASES.find(p => p.status === 'active') || ROADMAP_PHASES[1] || ROADMAP_PHASES[0];
  const activePhaseIdx = ROADMAP_PHASES.findIndex(p => p.id === activePhase.id);

  const uncompleted = milestones.filter(m => m.status !== 'completed');

  const scoreMilestone = (m: Milestone): number => {
    let score = 50;
    if (m.priority === 'P0') score += 35;
    if (m.priority === 'P1') score += 20;
    if (m.priority === 'P2') score += 5;
    if (m.phaseId === 'phase-bazaar' || m.phaseId === 'phase-1') score += 25;
    if (m.status === 'in_progress') score += 15;
    if (m.status === 'planned') score += 10;
    if (m.riskLevel === 'high') score -= 5;
    return Math.min(100, Math.max(10, score));
  };

  let immediateNextStep: Milestone | null = null;
  let immediateRationale = '';

  const urgentInProgress = currentSprintMilestones.find(m => m.priority === 'P0');
  if (urgentInProgress) {
    immediateNextStep = urgentInProgress;
    immediateRationale = `مایلستون «${urgentInProgress.title}» به‌عنوان اولویت مسدودکننده P0 در حال اجراست و تکمیل آن پیش‌نیاز مستقیم عرضه پایدار است.`;
  } else if (currentSprintMilestones.length > 0) {
    immediateNextStep = currentSprintMilestones[0];
    immediateRationale = `تکمیل تسک فعال «${immediateNextStep.title}» با پیشرفت فعلی ${immediateNextStep.progressPercent}% در اولویت اول تیم فنی حسابداری قرار دارد.`;
  } else {
    const nextP0 =
      uncompleted.find(m => m.phaseId === 'phase-bazaar' && m.priority === 'P0') ||
      uncompleted.find(m => m.priority === 'P0') ||
      uncompleted[0] ||
      null;

    if (nextP0) {
      immediateNextStep = nextP0;
      immediateRationale = `پس از تثبیت گام‌های پیشین، مایلستون «${nextP0.title}» بیشترین اثر مستقیم را بر تکمیل و توسعه هابینو حسابداری دارد.`;
    }
  }

  const candidatePool = milestones.filter(
    m => m.status !== 'completed' && m.status !== 'in_progress' && (!immediateNextStep || m.id !== immediateNextStep.id)
  );

  const finalCandidates =
    candidatePool.length > 0
      ? candidatePool
      : uncompleted.filter(m => !immediateNextStep || m.id !== immediateNextStep.id);

  const candidates = [...finalCandidates].sort((a, b) => scoreMilestone(b) - scoreMilestone(a)).slice(0, 4);

  const proposedNextSteps: ProposedNextStep[] = candidates.map(m => {
    let reason = '';
    let impact = 'هسته حسابداری';
    let effort = 3;

    if (m.phaseId === 'phase-bazaar') {
      impact = 'عرضه نسخه اول V1.0';
      reason = 'تکمیل چک‌لیست انتشار نسخه اول هابینو حسابداری و ارتقای تجربه کاربری واقعی.';
      effort = 2;
    } else if (m.phaseId === 'phase-future-addons') {
      impact = 'افزونه‌های هوشمند حسابداری';
      reason = 'افزونه ماژولار بدون ایجاد ریسک برای هسته پایه حسابداری V1.0.';
      effort = 4;
    } else if (m.phaseId === 'phase-future-accounting') {
      impact = 'ماژول‌های تخصصی اصناف و تولید';
      reason = 'گسترش قابلیت‌های چندانباره، BOM تولید و چاپگرهای تخصصی برای مشتریان پیشرفته.';
      effort = 5;
    } else if (m.category === 'accounting_ledger') {
      impact = 'هسته دوبل و دقت دفاتر';
      reason = 'حفظ تراز دوطرفه و شش‌ستونی و هم‌خوانی کامل با قوانین ۹‌گانه ثبت اسناد.';
      effort = 2;
    } else {
      impact = 'زیرساخت و مقیاس حسابداری';
      reason = 'توسعه پایدار استقرار چندشعبه‌ای و چندارزی روی هسته واحد حسابداری.';
      effort = 4;
    }

    return {
      milestone: m,
      urgencyScore: scoreMilestone(m),
      reasoning: reason,
      impactArea: impact,
      estimatedEffortDays: effort,
      blockerRisk: m.riskLevel
    };
  });

  const criticalPathMilestones = milestones.filter(m => m.priority === 'P0').sort((a, b) => a.day - b.day);

  return {
    immediateNextStep,
    immediateRationale:
      immediateRationale || 'نسخه اول هابینو حسابداری (V1.0) پایدار است و مسیر توسعه گام‌های آینده آماده اجراست.',
    proposedNextSteps,
    currentSprintMilestones,
    completedCount,
    totalCount,
    overallProgressPercent,
    currentPhaseIndex: activePhaseIdx,
    currentPhase: activePhase,
    criticalPathMilestones
  };
}

export function adoptProposedNextStep(milestoneId: string, currentMilestones?: Milestone[]): Milestone[] {
  const current = currentMilestones && currentMilestones.length > 0 ? currentMilestones : getStoredRoadmapMilestones();
  const updated = current.map(m => {
    if (m.id === milestoneId) {
      return {
        ...m,
        status: 'in_progress' as MilestoneStatus,
        progressPercent: Math.max(25, m.progressPercent || 0)
      };
    }
    return m;
  });
  saveStoredRoadmapMilestones(updated);
  return updated;
}

export function updateMilestoneStatus(
  milestoneId: string,
  status: MilestoneStatus,
  progress?: number,
  currentMilestones?: Milestone[]
): Milestone[] {
  const current = currentMilestones && currentMilestones.length > 0 ? currentMilestones : getStoredRoadmapMilestones();
  const updated = current.map(m => {
    if (m.id === milestoneId) {
      const calculatedProgress =
        progress !== undefined
          ? progress
          : status === 'completed'
            ? 100
            : status === 'in_progress'
              ? Math.max(25, m.progressPercent || 0)
              : status === 'planned'
                ? 0
                : m.progressPercent;
      return {
        ...m,
        status,
        progressPercent: calculatedProgress
      };
    }
    return m;
  });
  saveStoredRoadmapMilestones(updated);
  return updated;
}
