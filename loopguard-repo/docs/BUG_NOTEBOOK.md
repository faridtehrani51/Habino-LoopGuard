# دفترچه باگ‌های نسخه و تست‌های ضدبازگشت

تاریخ ثبت اصلاحات: 2026-12-08

### BUG-APP-THEME-01 — بازگشت انتخاب پالت تم به هدر داشبورد
- **علت ریشه‌ای:** کنترل انتخاب `themePreset` در هدر `App` دوباره اضافه شده بود؛ مرجع تغییر پالت باید صفحه تنظیمات باشد.
- **فایل‌های اصلاح‌شده:** `src/App.tsx`.
- **تاریخ رفع:** 2026-12-08.
- **تست رگرسیون:** `scripts/test-appearance-cloud-regressions.ts` — کنترل نبود انتخاب پالت در هدر.

### BUG-INVOICE-THEME-01 — اثرگذاری تم نرم‌افزار بر رنگ فاکتور
- **علت ریشه‌ای:** قواعد بازنویسی سراسری تم در `src/index.css` رنگ پس‌زمینه، متن و حاشیه کلاس‌های قالب را تغییر می‌دادند.
- **فایل‌های اصلاح‌شده:** `src/index.css`، `src/components/InvoicePreview.tsx`، `src/types.ts`.
- **تاریخ رفع:** 2026-12-08.
- **تست رگرسیون:** `scripts/test-appearance-cloud-regressions.ts` — ایزولاسیون DOM و استفاده از `design.primaryColor`/`design.accentColor`.

### BUG-INVOICE-STUDIO-01 — استودیوی شناور، پیش‌نمایش تکراری و ابزارهای موازی
- **علت ریشه‌ای:** تنظیمات و پیش‌نمایش در تب‌های جدا، با بنر و اکشن‌های تکراری و بدون ویرایش هم‌زمان نمایش داده می‌شدند.
- **فایل‌های اصلاح‌شده:** `src/components/InvoiceSettingsModal.tsx`، `src/components/InvoicePreview.tsx`، `src/components/Settings.tsx`، `src/lib/imageAssets.ts`.
- **تاریخ رفع:** 2026-12-08.
- **تست رگرسیون:** `scripts/test-appearance-cloud-regressions.ts` — نمای تمام‌صفحه Split View، پیش‌نمایش واقعی و نوار اقدام واحد.

### BUG-DASHBOARD-SCROLL-01 — دو اسکرول‌بار و حرکت جداگانه منو
- **علت ریشه‌ای:** ارتفاع دسکتاپ ثابت و `overflow-y-auto` داخلیِ منو و محتوای پنل، اسکرول تودرتو ایجاد می‌کرد.
- **فایل‌های اصلاح‌شده:** `src/App.tsx`، `src/components/HabinoAdminPanel.tsx`.
- **تاریخ رفع:** 2026-12-08.
- **تست رگرسیون:** `scripts/test-appearance-cloud-regressions.ts` — نبود ارتفاع ثابت/اسکرول داخلی دسکتاپ و حفظ اسکرول Drawer موبایل.

### BUG-ADMIN-APPEARANCE-01 — کنتراست راهنما و ناهماهنگی تم پنل مدیریت
- **علت ریشه‌ای:** کلاس‌های تیره/رنگی هاردکدشده و نبود اتکای یکپارچه منوهای `/admin` به توکن‌های روز/شب.
- **فایل‌های اصلاح‌شده:** `src/components/TenantWorkflowWelcomeModal.tsx`، `src/components/HabinoAdminPanel.tsx`، `src/components/admin/LandingSiteBuilder.tsx`، `src/components/admin/TutorialsTab.tsx`، `src/index.css`.
- **تاریخ رفع:** 2026-12-08.
- **تست رگرسیون:** `scripts/test-appearance-cloud-regressions.ts` و تست‌های نقش/امنیت در `npm run verify:release`.

### BUG-CLOUD-APPEARANCE-01 — وضعیت ذخیره محلی مبهم و Pull ناقص تنظیمات فاکتور
- **علت ریشه‌ای:** ذخیره و بازیابی ابریِ تنظیمات فاکتور، لوگو/مهر/امضا و `theme_preset` به ستون‌های رسمی و بازخورد روشن تنظیمات متصل نبود.
- **فایل‌های اصلاح‌شده:** `src/components/Settings.tsx`، `src/lib/companySettingsMapper.ts`، `src/lib/supabaseSyncEngine.ts`، `server.ts`، `supabase/migrations/20261210_cloud_appearance_and_landing_config.sql`.
- **تاریخ رفع:** 2026-12-08.
- **تست رگرسیون:** `scripts/test-appearance-cloud-regressions.ts` — تطبیق ستون‌ها، Pull کامل، وضعیت ذخیره ابری/محلی و پیکربندی لندینگ.

### BUG-UI-PORTAL-PRINT-01 — لایه‌بندی فرم‌ها و برش/آلودگی چاپ در پوستهٔ Workspace
- **علت ریشه‌ای:** `z-10` روی محتوای اصلی stacking context ایجاد می‌کرد و پنجره‌ها/پیش‌نمایش‌های داخل ماژول از هدر و منو عبور نمی‌کردند؛ چند چاپ نیز از درخت اپلیکیشن یا ظرف اسکرول چاپ می‌شد.
- **فایل‌های اصلاح‌شده:** `src/App.tsx`، `src/components/common/ModalPortal.tsx`، فرم‌ها و پیش‌نمایش‌های فاکتور، چک، طرف‌حساب، تراکنش، انبار، پروژه، بانک، حقوق و `src/lib/printPortal.ts`/`src/index.css`.
- **تاریخ رفع:** 2026-12-10.
- **تست رگرسیون:** `scripts/test-ui-regressions.ts` و تست‌های چاپ/صورتحساب در `npm run verify:release`.

### BUG-INSTALLMENTS-UI-01 — فرمول دستی و قفل ورودی عددی اقساط در موبایل
- **علت ریشه‌ای:** بهره و کارمزد تجمیعی به‌جای نرخ ماهانه دریافت می‌شد و ورودی `number` همراه با تبدیل آنی، پاک‌کردن و ویرایش مقدار در موبایل را مختل می‌کرد.
- **فایل‌های اصلاح‌شده:** `src/components/Installments.tsx`، `src/lib/installmentCalculations.ts`، `src/lib/currencyUtils.ts`؛ جریان ثبت اتمیک دفتر کل بدون تغییر ماند.
- **تاریخ رفع:** 2026-12-10.
- **تست رگرسیون:** `scripts/test-ui-regressions.ts` و آزمون سرشکن‌کردن خرده‌مبلغ قسط آخر در `scripts/test-core-accounting-regressions.ts`.

### BUG-TRANSACTION-FORM-01 — دسته‌بندی آزاد و انتخاب غیرضروری حساب مقابل
- **علت ریشه‌ای:** فرم ثبت هم‌زمان عنوان دسته‌بندی متنی و انتخاب معین را از کاربر می‌خواست، حتی وقتی ماهیت حساب معین استاندارد و یکتا داشت.
- **فایل‌های اصلاح‌شده:** `src/components/Transactions.tsx`؛ مقدار دسته‌بندی از عنوان ماهیت می‌آید و انتخاب معین فقط برای درآمد/هزینه باقی است.
- **تاریخ رفع:** 2026-12-10.
- **تست رگرسیون:** `scripts/test-ui-regressions.ts`.

### BUG-WORKSPACE-HOVER-01 — محوشدن متن هنگام هاور در تم‌های Workspace
- **علت ریشه‌ای:** پس‌زمینه‌های خاکستری Tailwind در هاور به رنگ ثابت اعمال می‌شدند و با سطح/متن تم شب و تم‌های سفارشی کنتراست نداشتند.
- **فایل‌های اصلاح‌شده:** `src/index.css` — نگاشت کلاس‌های خنثی hover به توکن پویا `--habino-surface-hover`.
- **تاریخ رفع:** 2026-12-10.
- **تست رگرسیون:** `scripts/test-ui-regressions.ts`.

### BUG-MODAL-FOCUS-01 — خروج فوکوس از مودال با صفحه‌کلید
- **تاریخ کشف / رفع:** 2026-12-10 / 2026-12-10.
- **علت ریشه‌ای:** `ModalPortal` فقط Escape را مدیریت می‌کرد؛ فوکوس اولیه، محدودسازی Tab و بازگردانی فوکوس به کنترل آغازگر وجود نداشت.
- **فایل‌های اصلاح‌شده:** `src/components/common/ModalPortal.tsx`، `src/components/Checks.tsx`.
- **روش رفع:** فوکوس اولیه، چرخه‌ی Tab/Shift+Tab، بازگردانی فوکوس و معنای دسترس‌پذیر dialog اضافه شد.
- **تست افزوده‌شده:** `scripts/test-ui-regressions.ts` و `scripts/test-browser-e2e.ts` — overlay، پورتال، z-index، چرخه و بازگردانی فوکوس.
- **وضعیت نهایی:** رفع شد؛ تست‌های UI و مرورگر موفق‌اند.

### BUG-ADMIN-GUILD-UI-01 — حذف ناخواسته‌ی استراتژی اصناف از کنترل‌پلین
- **تاریخ کشف / رفع:** 2026-12-10 / 2026-12-10.
- **علت ریشه‌ای:** بازطراحی منوی `/admin` تب و نمای استراتژی اصناف را حذف می‌کرد، برخلاف الزام نگهداری ماژول‌های پلتفرم.
- **فایل‌های اصلاح‌شده:** `src/components/HabinoAdminPanel.tsx`، `scripts/test-browser-e2e.ts`.
- **روش رفع:** نمایش ماژول در بخش ممیزی/زیرساخت و حفظ همان گیت موجود `canViewInfraAndAudit`.
- **تست افزوده‌شده:** `scripts/test-browser-e2e.ts` — حضور استراتژی در کنترل‌پلین و دسترسی نقش بنیان‌گذار.
- **وضعیت نهایی:** رفع شد؛ منطق نقش و دامنه‌ی دسترسی تغییر نکرد.

### BUG-SUPPORT-DIRECTORY-UI-01 — دایرکتوری ناقص در میز کار پشتیبانی
- **تاریخ کشف / رفع:** 2026-12-10 / 2026-12-10.
- **علت ریشه‌ای:** پوسته‌ی مدیریت callbackهای دایرکتوری را می‌فرستاد، اما کامپوننت پشتیبانی آن‌ها را نمی‌پذیرفت یا نمای دایرکتوری یکپارچه نداشت.
- **فایل‌های اصلاح‌شده:** `src/components/SupportMessagingCenter.tsx`، `scripts/test-support-ticket-workspace.ts`، `scripts/test-browser-e2e.ts`.
- **روش رفع:** دایرکتوری خلاصه‌ی غیرمالی با جستجو و صفحه‌بندی افزوده شد؛ اکشن‌های ویرایش و لایسنس فقط در صورت ارائه‌ی callback مجاز رندر می‌شوند.
- **تست افزوده‌شده:** `scripts/test-support-ticket-workspace.ts` و `scripts/test-browser-e2e.ts` — دایرکتوری، نمایش واکنش‌گرا و گیت اکشن‌ها.
- **وضعیت نهایی:** رفع شد؛ جریان تیکت و مجوزهای قبلی حفظ شدند.

### BUG-TRANSACTION-CATEGORY-UI-01 — نامشخص‌بودن بصری دسته‌بندی حساب
- **تاریخ کشف / رفع:** 2026-12-10 / 2026-12-10.
- **علت ریشه‌ای:** انتخابگر موجودِ ماهیت تراکنش، دسته‌بندی مشتق‌شده را با عنوانی که صریحاً «دسته‌بندی حساب» را نشان دهد معرفی نمی‌کرد.
- **فایل‌های اصلاح‌شده:** `src/components/Transactions.tsx`، `scripts/test-ui-regressions.ts`، `scripts/test-browser-e2e.ts`.
- **روش رفع:** عنوان همان انتخابگر موجود روشن شد؛ فیلد داده، دسته‌بندی مشتق‌شده و محاسبات ثبت تغییر نکردند.
- **تست افزوده‌شده:** تست‌های UI و مرورگر — وجود دسته‌بندی، فیلد طرف‌حساب، تایپ موبایل و چیدمان بدون سرریز.
- **وضعیت نهایی:** رفع شد؛ منطق تراکنش بدون تغییر ماند.

### BUG-ADMIN-LICENSE-UPSELL-01 — نمایش CTA خرید مستأجر در مدیریت لایسنس
- **تاریخ کشف / رفع:** 2026-12-10 / 2026-12-10.
- **علت ریشه‌ای:** نمای مدیریت، دکمه‌های فروشگاه افزونه و ارتقای پلنِ مخصوص مستأجر را نیز نمایش می‌داد.
- **فایل‌های اصلاح‌شده:** `src/components/LicenseManager.tsx`، `scripts/test-browser-e2e.ts`.
- **روش رفع:** CTAهای خرید فقط از نمایی که با `adminMode` مشخص شده پنهان شدند؛ ابزار صدور لایسنس مدیریت حفظ شد.
- **تست افزوده‌شده:** `scripts/test-browser-e2e.ts` — نبود CTAهای خرید مستأجر در پنل مدیریت.
- **وضعیت نهایی:** رفع شد؛ مسیر صدور و قواعد لایسنس تغییر نکردند.

### BUG-UI-E2E-BUILD-01 — اجرای تست مرورگر با خروجی production قدیمی
- **تاریخ کشف / رفع:** 2026-12-10 / 2026-12-10.
- **علت ریشه‌ای:** تست فقط وجود `dist` را بررسی می‌کرد؛ فایل‌های hash‌شده‌ی HTML قدیمی به خطای MIME و صفحه‌ی خالی منجر می‌شدند.
- **فایل اصلاح‌شده:** `scripts/test-browser-e2e.ts`.
- **روش رفع:** ساخت client و server تازه پیش از هر اجرای تست مرورگر.
- **تست افزوده‌شده:** خود `scripts/test-browser-e2e.ts` — اجرای کامل روی خروجی production تازه‌ساخته‌شده.
- **وضعیت نهایی:** رفع شد؛ همه‌ی جریان‌های مرورگر موفق‌اند.

### BUG-BANK-LOGO-01 — نبود نشان یکنواخت برای حساب بانکی
- **Root Cause:** نماهای بانکی و انتخاب حساب از نشان عمومی یا متن تنها استفاده می‌کردند؛ نگاشت مشترک نام بانک به Asset وجود نداشت.
- **فایل‌های اصلاح‌شده:** `src/lib/bankLogos.ts`، `src/components/common/BankLogo.tsx`، `public/assets/banks/`، `Banks.tsx`، `Dashboard.tsx`، `Checks.tsx`، `Transactions.tsx`، `Installments.tsx`، `EquityCapitalManagement.tsx`، `Ledger.tsx`.
- **تاریخ رفع:** 2026-12-11.
- **تست افزوده‌شده:** `scripts/test-ui-regressions.ts` — `BankLogoRegression.test` برای نگاشت لوگوها، Asset صحیح، Placeholder ناشناخته، تم‌ها و Dark Mode.
- **وضعیت:** لوگوهای موجود فعال‌اند؛ برای «بانک اقتصاد نوین» Assetی در بسته موجود نبود و Placeholder نمایش داده می‌شود.

### BUG-EXPENSE-CHART-01 — نمودار تک‌رنگ و بدون جمع هزینه
- **Root Cause:** رنگ نمودار بر اساس ترتیب دسته‌ها تکرار می‌شد و جمع هزینه در مرکز دونات نمایش داده نمی‌شد.
- **فایل‌های اصلاح‌شده:** `src/lib/expenseChartAppearance.ts`، `src/components/Dashboard.tsx`، `scripts/test-ui-regressions.ts`.
- **تاریخ رفع:** 2026-12-11.
- **تست افزوده‌شده:** `scripts/test-ui-regressions.ts` — `ExpenseChartRegression.test` برای رنگ دسته‌ها، یکتایی رنگ‌ها، درصدها، Legend، جمع مرکز و حالت‌های تم.
- **قید حفظ‌شده:** منبع داده و محاسبات مالی/حسابداری تغییر نکردند.
