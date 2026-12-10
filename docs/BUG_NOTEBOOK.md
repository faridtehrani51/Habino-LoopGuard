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
