# دفتر ثبت باگ‌های حل‌شده و قیدهای ضدبازگشت هابینو (`/RESOLVED_ISSUES_LEDGER.md`)

> **هدف:** جلوگیری از دوباره‌کاری و بازگشت باگ‌ها در سشن‌های موازی ایجنت‌ها.  
> **قانون ثبت:** هر مورد فقط پس از رفع قطعی و داشتن تست رگرسیون خودکار در `npm run verify:release` در ۴ تا ۵ خط کوتاه ثبت می‌شود.

---

### `BUG-PROMPT08-EXECUTION-STATUS-01` — تکمیل تجربه نقش‌محور و تسویه پرامپت ۸
- **ریشه دقیق:** خوشامدگویی نقش‌محور، انحصار Hub، فروش امروز من، انواع تسویه، مخفی‌سازی Ledger برای حسابرس و پروفایل آواتار در کد موجود بود اما وضعیت فعال‌شده مستند نبود.
- **فایل‌ها و قید ممنوعه:** `src/lib/timeGreeting.ts`، `src/App.tsx`، `src/components/Dashboard.tsx`، `src/components/Invoices.tsx`، `src/components/LoginModal.tsx`، `server.ts` — منطق حسابداری هسته و تراز دوبل دست‌نخورده می‌ماند.
- **تست رگرسیون:** تست‌های UI، امنیت، حسابداری و دروازه کامل `npm run verify:release`.

### `BUG-PROMPT10-13-CI-HARDENING-01` — بهبود CI، اسکن راز، فونت و ایندکس پرامپت‌های ۱۰ و ۱۳
- **ریشه دقیق:** workflow Secret Scan نداشت، ایندکس‌ها و فونت محلی تکمیل بودند یا شکاف‌های ۳۰ دقیقه و کلید وب‌هوک وجود داشت.
- **فایل‌ها و قید ممنوعه:** `.github/workflows/habino-verify.yml`، `scripts/run-security-and-rls-tests.ts`، `src/main.tsx`، `index.html`، مایگریشن‌های ۲۰۲۶۱۲۲۰ و ۲۰۲۶۱۲۲۳.
- **تست رگرسیون:** `test:schema-drift`، `test:security` و `npm run verify:release`.

### `BUG-PROMPT12-EMERGENCY-PRIVACY-AUDITV2-01` — غیرفعال بودن قفل اضطراری، حریم خصوصی و فیلدهای ممیزی
- **ریشه دقیق:** پرامپت فاز ۱ قفل `Alt+L`/`Alt+H` و افزودن ستون‌های Audit Log v2 را در کد و اسکیما نداشت و پرونده‌های ممنوع هنوز در ریشه وجود داشتند.
- **فایل‌ها و قید ممنوعه:** `src/App.tsx`، `src/index.css`، `src/components/Dashboard.tsx`، `supabase/migrations/20261224_audit_log_v2.sql`، `.github/workflows/habino-verify.yml` — قفل باید DOM را جایگزین کند، هاردکد پین ممنوع و فیلدهای ممیزی append-only بمانند.
- **تست رگرسیون:** `test:ui-regressions` و `test:schema-drift` به همراه `npm run verify:release` قفل میانبرها، ستون‌های Audit v2 و پاکسازی اسرار را پوشش می‌دهند.

### `BUG-PROMPT13-SUPPORT-30M-01` — بازگشایی ۲۴ ساعته رضایت پشتیبانی و کلیدهای وب‌هوک نمادین
- **ریشه دقیق:** مسیر `POST /api/support/access-consent` و UI اجازه ۱۴۴۰ دقیقه را می‌پذیرفتند و `AutomatedAcceptanceSuite`/کامپوننت‌های تجاری رشته‌های `whsec_*` ثابت داشتند.
- **فایل‌ها و قید ممنوعه:** `server.ts`، `src/components/Settings.tsx`، `src/main.tsx`، `index.html`، `supabase/migrations/20261223_support_access_30_minutes.sql` — مدت پشتیبانی فقط ۳۰ دقیقه و فونت فقط باندل محلی بماند؛ هیچ کلید وب‌هوک ثابت نادیده گرفته نشود.
- **تست رگرسیون:** اسکن راز در `scripts/run-security-and-rls-tests.ts`، ممیزی `test:schema-drift` و عبور کامل `npm run verify:release`.

### `BUG-RESET-01` — باقی‌ماندن حساب تفصیلی شناور پس از ریست فکتوری کامل
- **ریشه دقیق:** کلید محلی `habino_floating_tafsili_accounts` و سوابق سهامداری/دارایی ثابت هنگام ریست فکتوری مستأجر در `store.tsx` پاک نمی‌شدند و کامپوننت نمایش تفصیلی رویداد ریست را گوش نمی‌داد.
- **فایل‌ها و قید ممنوعه:** `src/lib/floatingTafsiliEngine.ts`، `src/lib/store.tsx`، `src/components/FloatingTafsiliView.tsx` — در `clearSavedFloatingTafsiliForTenant` هرگز آرایه کل مستأجران را overwrite نکنید؛ فیلتر همیشه بر اساس `tenantId` باشد.
- **تست رگرسیون:** `scripts/test-core-accounting-regressions.ts` (Phase 6 — `npm run test:core-accounting`).

### `BUG-MAP-01` — دریافت صرفاً مختصات بدون آدرس متنی در بخش نقشه آدرس
- **ریشه دقیق:** مسیر نقشه سرور بدون کلید Google Maps آدرس تفکیک‌شده (استان، شهر، خیابان، کدپستی) برنمی‌گرداند و فالبک محلی/رایگان نداشت.
- **فایل‌ها و قید ممنوعه:** `server.ts` (`/api/maps/reverse-geocode` و `/api/maps/search`)، `src/components/common/OnlineAddressMapPickerDialog.tsx` — فالبک OpenStreetMap Nominatim و ارسال توکن معتبر در درخواست نقشه نباید حذف شود.
- **تست رگرسیون:** `scripts/test-core-accounting-regressions.ts` (Phase 6 — `npm run test:core-accounting`).

### `BUG-CLI-01` — شکست حذف طرف‌حساب، تداخل RLS و انباشت صف آفلاین
- **ریشه دقیق:** سیاست‌های ناامن یا سهل‌انگار RLS روی `clients`، عدم پاک‌سازی رکوردهای معادل `originalId` در ابری/IndexedDB و تکرار بی‌پایان خطای احراز هویت در صف آفلاین.
- **فایل‌ها و قید ممنوعه:** `supabase/migrations/20261203_clients_rls_and_delete_hardening.sql`، `server.ts`، `src/lib/supabaseSyncEngine.ts`، `src/lib/offlineOutboxQueue.ts`، `src/lib/indexedDbEngine.ts` — هرگز در مایگریشن‌ها `USING (true)` یا policy عمومی anon برنگردانید و خطاهای احراز هویت را بدون افزایش `attempts` در صف نچرخانید.
- **تست رگرسیون:** `scripts/test-core-accounting-regressions.ts` (Phase 5)، `scripts/test-cross-tenant-isolation.ts`، `scripts/run-security-and-rls-tests.ts`.

### `BUG-INV-01` — ثبت تکراری کالا، نپذیرفتن ارقام فارسی/عربی و ناهمگامی ابری انبار در موبایل
- **ریشه دقیق:** استفاده از `type="number"` (رد اعداد فارسی/عربی)، نبود قفل ارسال هم‌زمان، نبود بررسی تکراری مستأجرمحور روی کد/بارکد و نبود پل همگام‌سازی/tombstone اختصاصی برای `inventory_items`.
- **فایل‌ها و قید ممنوعه:** `src/lib/inventoryInputUtils.ts`، `src/lib/inventoryLifecycle.ts`، `src/components/Inventory.tsx`، `src/components/StockInBarcodeModal.tsx`، `src/components/BarcodeScannerStudio.tsx`، `src/lib/store.tsx`، `src/lib/supabaseSyncEngine.ts`، `src/lib/offlineOutboxQueue.ts`، `src/lib/offlineOutboxOrdering.ts`، `src/components/OutboxSyncBadge.tsx`، `server.ts` — هرگز از `<input type="number">` در فرم‌های انبار/بارکد استفاده نکنید و حذف کالا را با `method: 'DELETE'` جایگزین tombstone نکنید.
- **تست رگرسیون:** `scripts/test-core-accounting-regressions.ts` (Phase 1 — `npm run test:core-accounting`).

### `BUG-SEC-01` — نشت راهنمای راه‌اندازی یا مودال زیرساختی در محیط مستأجران (`SEC-CLEAN-TENANT-UI-01`)
- **ریشه دقیق:** وجود فایل‌ها یا ارجاعات موازی مثل `TutorialsTab.tsx`، `BazaarOnboardingModal.tsx` یا `showSqlModal` در محیط تنظیمات/کامپوننت‌های مستأجر.
- **فایل‌ها و قید ممنوعه:** `src/components/Settings.tsx`، `src/components/admin/*` — ابزارهای SQL، راهنمای راه‌اندازی زیرساختی و مدیریت مستأجران منحصراً در پنل `/admin` نگهداری شوند و هیچ فایلی با نام `TutorialsTab.tsx` یا `BazaarOnboardingModal.tsx` در `src/components/` قرار نگیرد.
- **تست رگرسیون:** `scripts/run-security-and-rls-tests.ts` (`SEC-CLEAN-TENANT-UI-01` — `npm run test:security`).

### `BUG-MOB-01` — شکست کوچک‌نمایی دو انگشتی (Pinch-out) و اسکرول صفحه زیرین هنگام بازبودن منو
- **ریشه دقیق:** نبود `minimum-scale` و قید `touch-action` مناسب در سند پایه، قفل‌نشدن `overscrollBehaviorY` صفحه هنگام بازبودن منوی موبایل و استفاده از `touch-none` بدون پیشوند `md:` در میزکار.
- **فایل‌ها و قید ممنوعه:** `index.html`، `src/index.css`، `src/App.tsx`، `src/components/HabinoLandingPage.tsx`، `src/components/HabinoDesktop.tsx` — در `index.html` هرگز `user-scalable=no` قرار ندهید، `minimum-scale=0.5` و `touch-action: pan-x pan-y pinch-zoom` را حذف نکنید، و `overscroll-contain` را از منوی موبایل برندارید.
- **تست رگرسیون:** `scripts/test-core-accounting-regressions.ts` (Phase 7 — `npm run test:core-accounting`).

### `BUG-MOB-02` — دیده‌نشدن نام مخاطب در موبایل و بهم‌ریختگی/بریدگی هدر کارت حساب تفصیلی
- **ریشه دقیق:** چیدمان تک‌خطی سطر طرف‌حساب‌ها نام را در موبایل له می‌کرد و هدر افقی کارت حساب تفصیلی در عرض موبایل دکمه‌های چاپ، بزرگ‌نمایی و بستن را از کادر بیرون می‌انداخت.
- **فایل‌ها و قید ممنوعه:** `src/components/Clients.tsx`، `src/components/ClientStatementModal.tsx` — سطر موبایل طرف‌حساب باید `flex-col` با نمایش کامل `client.name` (`break-words`) بماند و هدر کارت حساب تفصیلی در موبایل باید به‌صورت `flex-col sm:flex-row` با حفظ دکمه‌های چاپ، تمام‌صفحه و بستن چیده شود.
- **تست رگرسیون:** `scripts/test-core-accounting-regressions.ts` (Phase 7 — `npm run test:core-accounting`).

### `BUG-INV-FAC-01` — قفل‌شدن ورودی تعداد کالا، شلوغی لیست انبار و فرم صدور فاکتور
- **ریشه دقیق:** استفاده از `<input type="number">` با تبدیل آنی `Number()`، نمایش کد داخلی `invItem.code` در لیست بازشو و قرارگیری فیلدهای پیشرفته سند و ردیف در نمای اصلی فرم صدور فاکتور.
- **فایل‌ها و قید ممنوعه:** `src/components/Invoices.tsx` — هرگز `<input type="number">` به فرم فاکتور/برگشت برنگردانید، `invItem.code` را در `<option>` انبار نمایش ندهید، دکمه‌های `+`/`−` و پیش‌نویس متنی `itemNumberDrafts` را حفظ کنید و بخش `تنظیمات تکمیلی سند` را جمع‌شونده نگه دارید.
- **تست رگرسیون:** `scripts/test-core-accounting-regressions.ts` (Phase 8 — `npm run test:core-accounting`).

### `BUG-OCC-INV-01` — رد اشتباه به‌روزرسانی هم‌زمان در ثبت اتمیک فاکتور
- **ریشه دقیق:** تریگر، نسخهٔ برابر را پیش از رسیدن به منطق افزایش نسخه رد می‌کرد؛ RPC فاکتور نسخهٔ برابر با رکورد موجود ارسال می‌کرد.
- **فایل‌ها و قید ممنوعه:** `supabase/migrations/20261205_fix_equal_version_occ_updates.sql` — نسخهٔ قدیمی‌تر همچنان باید رد شود و اتمیک‌بودن ثبت و rollback حفظ گردد.
- **تست رگرسیون:** `scripts/test-core-accounting-regressions.ts` (آزمون منطق تریگر OCC — `npm run test:core-accounting`؛ تأیید نهایی با `npm run verify:release`).

### `BUG-AUTH-SYNC-01` — نمایش اتصال ابری بدون نشست معتبر و توقف ارسال فاکتور
- **ریشه دقیق:** وضعیت اتصال از نشست جدا بود، پیش‌بررسی صف نشست خام را می‌خواند و مسیر فاکتور توکن منقضی را تازه‌سازی/تلاش مجدد نمی‌کرد.
- **فایل‌ها و قید ممنوعه:** `src/lib/store.tsx`، `src/lib/supabaseAuth.ts`، `src/lib/supabaseSyncEngine.ts`، `src/lib/offlineOutboxQueue.ts` و نشانگرهای احراز هویت — RLS و گیت مستأجر حفظ شود؛ bypass فقط loopback توسعه، بدون کاهش شمارندهٔ تلاش یا ابزار زیرساختی در محیط مستأجر.
- **تست رگرسیون:** `scripts/test-core-accounting-regressions.ts` (Phase 9 — `npm run test:core-accounting`؛ تأیید `npm run verify:release`).

### `BUG-RESET-MULTIENV-01` — بازگشت داده‌های قدیمی پس از ریست در همگام‌سازی چنددستگاهی
- **ریشه دقیق:** نبود نشانگر ابری یکنواخت و گارد پیش از همگام‌سازی باعث می‌شد کش یا صف آفلاین قدیمی دستگاه دیگر دوباره به ابر ارسال شود.
- **فایل‌ها و قید ممنوعه:** `server.ts`، `src/lib/store.tsx`، `src/lib/offlineOutboxQueue.ts` و `src/components/DataSourceSyncBadge.tsx` — نسخهٔ محلی فقط پس از پاکسازی/تأیید پایدار جلو برود؛ داده و صف tenantهای دیگر دست‌نخورده بمانند.
- **تست رگرسیون:** `scripts/test-core-accounting-regressions.ts` (Phase 10، در `npm run verify:release`) و `scripts/test-factory-reset-pipeline.ts`.

### `BUG-INV-DESIGN-01` — مچاله‌شدن پیش‌نمایش فاکتور، تکرار مشخصات و ابهام در جمع مالیات
- **ریشه دقیق:** عرض شیت از viewport موبایل قفل می‌شد، مشخصات صادرکننده تکرار می‌شد و جمع نهایی به نمایش ستون مالیات وابسته بود.
- **فایل‌ها و قید ممنوعه:** `InvoicePreview.tsx`، `PublicInvoiceView.tsx`، `Invoices.tsx`، خروجی CSV/ESC-POS و عناوین انبار — عرض پایه کاغذ و چاپ A4/A5، محاسبات مالی هسته و عناوین رسمی اسناد حفظ شوند.
- **تست رگرسیون:** `scripts/test-core-accounting-regressions.ts` (Phase 11 — `npm run verify:release`).

### `BUG-INV-FIN-SYNC-01` — صفرشدن مبلغ فاکتور و محوشدن مالیات در بازیابی ابری
- **ریشه دقیق:** ستون‌های قدیمی با مقدار پیش‌فرض صفر، به‌علت اولویت نادرست `??` مقادیر مالی canonical را می‌پوشاندند و نمایش فاکتور بدون تطبیق با اقلام بود.
- **فایل‌ها و قید ممنوعه:** `calculations.ts`، `supabaseSyncEngine.ts`، `server.ts`، `InvoicePreview.tsx`، `PublicInvoiceView.tsx`، `Invoices.tsx` — ثبت اتمیک و محاسبات دفتر کل دست‌نخورده بمانند؛ `showTaxColumn` نباید مالیات رسمی یا جمع کل را پنهان کند.
- **تست رگرسیون:** `scripts/test-core-accounting-regressions.ts` (Phase 12 — `npm run verify:release`).

### `BUG-MOB-DOC-01` — نمایش تکراری فاکتور موبایل و ثبت دوباره شماره سند
- **ریشه دقیق:** شناسه‌های محلی غیراستاندارد با UUID ابری یکی نمی‌شدند و ارسال سریع/شماره‌گذاری مبتنی بر تعداد، مسیر ثبت تکراری باز می‌گذاشت.
- **فایل‌ها و قید ممنوعه:** `accountingKernel.ts`، `invoiceSync.ts`، `store.tsx`، `supabaseSyncEngine.ts`، `Invoices.tsx`، `atomicTransactionWrapper.ts` — کلید Canonical همیشه مستأجرمحور باشد و ادغام بین مستأجرها ممنوع است.
- **تست رگرسیون:** `scripts/test-core-accounting-regressions.ts` (UUID v4، ادغام فاکتور/دفترکل، و جلوگیری از شماره تکراری — `npm run verify:release`).

### `BUG-BANK-PARTNER-01` — شکست افزودن شریک از فرم مانده اولیه صندوق و بانک
- **ریشه دقیق:** نام خالی بی‌هشدار برمی‌گشت، Enter فرم اصلی را ثبت می‌کرد، و کد تفصیلی به tenant فعال محلی وابسته بود؛ بازخورد محلی/چیدمان موبایل نیز ناکافی بود.
- **فایل‌ها و قید ممنوعه:** `Banks.tsx`، `floatingTafsiliEngine.ts`، `Clients.tsx`، `EquityCapitalManagement.tsx` — کدها باید صریحاً tenant-scoped و یکتا باشند؛ برای tenant دیگری رکورد را ویرایش یا حذف نکنید.
- **تست رگرسیون:** `scripts/test-core-accounting-regressions.ts` (Phase 13: تولید کد tenant-scoped، ذخیره و نمایش فوری شریک، و قراردادهای ورودی/موبایل — `npm run verify:release`).

### `BUG-INV-STOCK-SYNC-01` — بازگشت موجودی قدیمی پس از فروش کالا
- **ریشه دقیق:** موجودی محاسبه‌شدهٔ فاکتور در snapshot محلی/IndexedDB و Supabase پایدار نمی‌شد و ادغام ابر، مقدار مثبت قدیمی را بر کاهش یا صفر محلی ترجیح می‌داد.
- **فایل‌ها و قید ممنوعه:** `store.tsx`، `invoiceSync.ts`، `supabaseSyncEngine.ts`، `Invoices.tsx` — موجودی باید قبل از سند فاکتور sync شود، outbox و timestamp حفظ شوند و فروش نتواند موجودی منفی ایجاد کند.
- **تست رگرسیون:** `scripts/test-core-accounting-regressions.ts` (فروش ۵۰٬۰۰۰٬۰۰۰ به ۳۸٬۵۰۰٬۰۰۰، COGS برابر ۱۱٬۵۰۰٬۰۰۰، بازخوانی LocalStorage و ادغام موجودی ابری — `npm run verify:release`).

### `BUG-INV-OPENING-01` — ابهام ارزش کل و نبود سند افتتاحیهٔ کالای انبار
- **ریشه دقیق:** فرم قیمت را فقط بهای واحد فرض می‌کرد و ثبت موجودی اول دوره به دفتر کل/تفصیلی شریک متصل نبود.
- **فایل‌ها و قید ممنوعه:** `Inventory.tsx`، `accountingKernel.ts`، `store.tsx` — بهای واحد و ارزش کل صریح بمانند؛ منشأهای ۳۰۱۰۱/۳۰۱۰۲ با تفصیلی شریک و ۳۰۱۰۳ به‌عنوان مانده انتقالی ثبت شوند.
- **تست رگرسیون:** `scripts/test-core-accounting-regressions.ts` (تراز افتتاحیه برای هر سه منشأ و همگام‌سازی سرمایهٔ ۳۰۱۰۱ — `npm run verify:release`).

### `AUTO-FAULT-01` — استقرار موتور عیب‌یابی اتوماتیک ۴لایه و توسعه پنل تشخیصی
- **دامنه و معماری:** ترکیب آزمون چسبانندگی همگام‌سازی ابری موبایل/دسکتاپ، موتور فازی فرمول‌ها با Seed تکرارپذیر، ممیزی عرضی ۲۰گانه (`#18` تا `#20`) و تاریخچه بدون PII پایشگر روی عملیات انبار، و ماتریس ۳ نقش/Viewport.
- **فایل‌ها و قید ممنوعه:** `src/lib/autonomousFaultDetectionEngine.ts`، `src/components/AutonomousFaultEnginePanel.tsx`، `DiagnosticModule.tsx`، `AccountingVerificationStudio.tsx`، `crossModuleReconciliationEngine.ts`، `crossModuleWatchdog.ts`، `store.tsx`، `.github/workflows/habino-verify.yml` — تاریخچه Watchdog هرگز نباید نام یا مبلغ مستأجر ذخیره کند و ابزار عیب‌یابی منحصراً در کنسول سوپرادمین بماند.
- **تست رگرسیون:** `scripts/test-autonomous-fault-engine.ts` (`npm run test:fault-engine` و `npm run verify:release`).

### `BUG-RESET-UUID-01` — توقف پروب ریست با شناسه‌های مستعار و تکرار همگام‌سازی بوت
- **ریشه دقیق:** `tenant-main` و `all` به ستون‌های UUID جدول `tenants` می‌رسیدند؛ شکست پروب مستقیم نیز پاسخ موفق سرور را بی‌اعتبار می‌کرد.
- **فایل‌ها و قید ممنوعه:** `store.tsx`، `server.ts`، `reportGenerationService.ts` — هر کوئری شناسه‌ای فقط پس از `isValidUuid`؛ هرگز برای شناسه نامعتبر از `tenant-main` به‌عنوان fallback ابری استفاده نشود.
- **تست رگرسیون:** `scripts/test-factory-reset-pipeline.ts`، `scripts/test-autonomous-fault-engine.ts` و `npm run verify:release` (همه موفق).

### `BUG-REPORT-BRAND-01` — هشدار کاذب نشست سوپرادمین و نشت نام پلتفرم در CSV طرف‌حساب‌ها
- **ریشه دقیق:** شناسه‌های مستعار پس از حذف مستأجر دمو نام تأییدشده نداشتند؛ نشست `all` سوپرادمین شبیه مغایرت مستأجر دیده می‌شد و نام فایل خروجی ثابت بود.
- **فایل‌ها و قید ممنوعه:** `reportGenerationService.ts`، `multiTenantIsolationTestEngine.ts`، `exportUtils.ts`، `Clients.tsx` — هشدار واقعی حفظ شود؛ رخداد تستی نتیجه امنیتی داشته باشد اما در کنسول واقعی لاگ نشود.
- **تست رگرسیون:** سناریو ۹ در `scripts/test-cross-tenant-isolation.ts` (`npm run test:tenant-isolation`؛ تأیید موفق در `npm run verify:release`).

### `BUG-AUTH-ACC-01` — ناهماهنگی دامنه بازیابی رمز، ذخیره متنی رمز در کلاینت و بازیابی ناقص claims
- **ریشه دقیق:** پیوند بازیابی رمز/دعوت به دامنه `supabase.co` یا `localhost` روی میزبان عمومی هدایت می‌شد، تغییر رمز در `localStorage` می‌ماند و حساب‌های قدیمی یا مالک تاییدشده بدون `claims`/پروفایل متناظر بازیابی نمی‌شدند.
- **فایل‌ها و قید ممنوعه:** `server.ts`، `LoginModal.tsx`، `SecuritySettingsTab.tsx`، `App.tsx`، `store.tsx` — هرگز رمز را در `localStorage` ذخیره نکنید (`signInWithPassword` + `updateUser` در Supabase)، تطابق نقش در `/api/auth/profile` و گیت دامنه بازگشت حفظ شود.
- **تست رگرسیون:** `SEC-AUTH-RECOVERY-ORIGIN-01`، `SEC-AUTH-PASSWORD-SYNC-01`، `SEC-AUTH-OWNER-PROFILE-RECOVERY-01` و `SEC-AUTH-LEGACY-CLAIMS-01` در `scripts/run-security-and-rls-tests.ts`.

### `BUG-LIC-PERSIST-01` — تداخل لایسنس فعال با دوره آزمایشی و پاک‌شدن اشتراک در ورود/خروج یا ریست فکتوری
- **ریشه دقیق:** فیلدهای `trialEndsAt`/`trialDaysRemaining` متادیتای لایسنس را می‌پوشاندند، صدور لایسنس پلتفرم در هر دو مسیر فاقد `issued_by` و تطبیق سرور نبود و ریست فکتوری اشتراک محلی/ابری را پاک می‌کرد.
- **فایل‌ها و قید ممنوعه:** `supabase/migrations/20261128_fix_license_persistence_and_reset_guard.sql`، `server.ts`، `store.tsx`، `LicenseManager.tsx`، `licenseEngine.ts`، `UpgradeModal.tsx` — اشتراک همیشه با `platform_licenses` تطبیق داده شود و در ریست فکتوری با `licensePreserved: true` مصون بماند.
- **تست رگرسیون:** `SEC-PLATFORM-LICENSE-ISSUANCE-01`، `SEC-LICENSE-PERSISTENCE-01` و `SEC-FACTORY-RESET-LICENSE-GUARD-01` در `scripts/run-security-and-rls-tests.ts`.

### `BUG-SUP-NAV-01` — بن‌بست گیت امنیتی و فعال‌بودن صف نوشتن در مشاهده ۳۰ دقیقه‌ای فقط‌خواندنی
- **ریشه دقیق:** اپراتور پشتیبانی در حالت مشاهده فقط‌خواندنی مسیر بازگشت مستقیم به `/admin` و دسترسی `admin_panel` نداشت و نشانگر/صف آفلاین در حالت فقط‌خواندنی فعال می‌ماند.
- **فایل‌ها و قید ممنوعه:** `authEngine.ts`، `PlatformImpersonationBanner.tsx`، `SecurityGates.tsx`، `App.tsx`، `HabinoDesktop.tsx`، `offlineOutboxQueue.ts`، `OfflineIndicator.tsx` — در `readOnly` هرگز صف نوشتن/همگام‌سازی فعال نشود و دکمه بازگشت به میزکار پشتیبانی حذف نگردد.
- **تست رگرسیون:** `SEC-READONLY-OUTBOX-01` و `SEC-SUPPORT-NAV-RETURN-01` در `scripts/run-security-and-rls-tests.ts`.

### `BUG-SUP-WS-01` — خرابی بایگانی تیکت، اختلاط صف و گفتگو، کشوی باریک مستأجر و نبود Copilot پشتیبانی
- **ریشه دقیق:** دکمه بایگانی با `UPDATE` مستقیم روی جدول دارای RLS شکست می‌خورد، لیست و گفتگو در یک صفحه شلوغ و کشوی پرونده مستأجر به‌صورت ستون باریک رندر می‌شد، یادداشت تماس جدا بود و پاسخ AI خط اول فالبک صوتی و نبود ارجاع انسانی داشت.
- **فایل‌ها و قید ممنوعه:** `supabase/migrations/20261207_support_ticket_workspace.sql`، `supportMessagingService.ts`، `SupportMessagingCenter.tsx`، `HabinoAdminPanel.tsx`، `server.ts` — تغییر وضعیت تیکت فقط از RPCهای نقش‌محدود (`REVOKE UPDATE ON support_conversations`)، کشو فقط با `createPortal`، ابزار پشتیبانی/Copilot فقط در شاخه `isSupport` و بدون ارسال اسناد مالی به LLM باشد.
- **تست رگرسیون:** `scripts/test-support-ticket-workspace.ts` (`npm run test:support-workspace`) و `SEC-SUPPORT-07` تا `SEC-SUPPORT-14` در `scripts/run-security-and-rls-tests.ts`.

### `BUG-SUP-CONSENT-01` — ناهماهنگی مجوز ۳۰ دقیقه‌ای پشتیبانی و اختلاط لاگ امنیتی مستأجر با لاگ فنی هابینو
- **ریشه دقیق:** رضایت بین `tenants.metadata` و `company_settings.metadata` اتمیک همگام نمی‌شد و رویدادهای امنیتی مستأجر (چه کسی چه کاری) با خطاهای فنی/همگام‌سازی هابینو مخلوط بودند و هویت عامل در سرور غنی‌سازی نمی‌شد.
- **فایل‌ها و قید ممنوعه:** `supabase/migrations/20261208_support_access_consent_sync.sql`، `server.ts`، `systemAuditService.ts`، `clientDiagnosticsBundle.ts`، `SystemAuditLogPanel.tsx`، `Settings.tsx`، `HabinoAdminPanel.tsx` — `tenant_security` بدون رضایت فعال برای پشتیبانی قفل بماند و `habino_technical` بدون PII (`actorName`/`actorEmail`/`resourceId`/نام شرکت) فقط برای کارشناس مجاز و مستقل از رضایت ارائه شود.
- **تست رگرسیون:** `SEC-AUDIT-CONSENT-01`، `SEC-SUPPORT-CONSENT-MIRROR-01`، `SEC-SUPPORT-AUDIT-READ-01`، `SEC-SUPPORT-AUDIT-EXPORT-01`، `SEC-SUPPORT-TECHNICAL-AUDIT-01` و `SEC-AUDIT-SCOPE-SEPARATION-01` در `scripts/run-security-and-rls-tests.ts`.

### `BUG-SUP-CHAT-01` — یک‌طرفه‌ماندن گفتگو و ندیدن سابقه یا پاسخ پشتیبان در سمت مستأجر
- **ریشه دقیق:** مستأجر می‌توانست تیکت بسازد اما خواندن مستقیم جدول با شناسه کلاینت، سیاست‌های `SELECT` و انتشار Realtime پیام‌ها باعث می‌شد تاریخچه یا پاسخ پشتیبان در پنل مستأجر دیده نشود.
- **فایل‌ها و قید ممنوعه:** `supabase/migrations/20261209_support_tenant_read_rpcs.sql`، `supportMessagingService.ts`، `SupportMessagingCenter.tsx` — خواندن گفتگوها و پیام‌های مستأجر فقط از RPCهای `rpc_list_my_support_conversations` و `rpc_list_my_support_messages` مبتنی بر `current_tenant_id()` انجام شود، جدول در `supabase_realtime` بماند و فالبک ۵ ثانیه‌ای/تازه‌سازی دستی حفظ گردد.
- **تست رگرسیون:** `SEC-SUPPORT-ROUNDTRIP-01` و `SEC-SUPPORT-07` در `scripts/run-security-and-rls-tests.ts`.

### `BUG-ADMIN-APPEARANCE-SYNC-01` — اسکرول تودرتو، تم ناهماهنگ ادمین و از‌دست‌رفتن تنظیمات ابری
- **ریشه دقیق:** پوسته‌های مالی/ادمین، مودال راهنما و تنظیمات ابری لندینگ/فاکتور مسیرهای ذخیره و تم یکپارچه نداشتند؛ پیام ذخیره نیز می‌توانست فالبک محلی را به‌اشتباه ابری نشان دهد.
- **فایل‌ها و قید ممنوعه:** `App.tsx`، `HabinoAdminPanel.tsx`، `TenantWorkflowWelcomeModal.tsx`، `server.ts`، `supabaseSyncEngine.ts`، `store.tsx` و مایگریشن appearance — RLS مستأجر، مشاهدهٔ فقط‌خواندنی پشتیبانی و منع صف‌کردن رضایت پشتیبانی حفظ شود.
- **تست رگرسیون:** `scripts/test-appearance-cloud-regressions.ts` (`npm run test:appearance-cloud` و `npm run verify:release`).

### `BUG-UI-FINANCIAL-FORMS-01` — بازگشت لایه‌بندی مودال، چاپ، اقساط، تراکنش و هاور
- **ریشه دقیق:** `z-10` پوسته stacking context می‌ساخت، پنجره‌ها و چاپ‌ها در درخت/ظرف اسکرول می‌ماندند، ورودی‌های عددی و کارمزد اقساط با UX موبایل و فرمول ماهانه سازگار نبودند، و کلاس‌های hover خنثی رنگ ثابت داشتند.
- **فایل‌ها و قید ممنوعه:** `src/App.tsx`، `src/components/common/ModalPortal.tsx`، اجزای مالی/چاپ، `src/lib/installmentCalculations.ts`، `src/lib/printPortal.ts`، `src/index.css` — منطق اتمیک و دوبل دفتر کل و مرزبندی نقش‌های سوپرادمین، پشتیبان فقط‌خواندنی و مستأجر تغییر نکند.
- **تست رگرسیون:** `scripts/test-ui-regressions.ts`، `scripts/test-core-accounting-regressions.ts` و اجرای موفق `npm run verify:release`.

### `FEAT-UX-E2E-01` — «ابزارهای پرکاربرد من»، ناوبری Enter در فرم‌ها، چاپگر حرارتی ۸۰/۵۸mm و تست E2E مرورگر
- **دامنه و استاندارد:** افزودن بخش قابل‌سنجاق «ابزارهای پرکاربرد من» (سقف ۶ مورد + میانبر `Alt+1..6`، بدون عنوان «گلچین» و با فیلتر نقش فقط‌خواندنی)، پرش استاندارد `Enter` / `Shift+Enter` و ثبت `Ctrl+Enter` بدون مداخله در `Space`، پشتیبانی کاغذ حرارتی ۸۰/۵۸mm و دکمه «چاپ دوم (فیش حرارتی)»، اصلاح لندینگ به فروشگاه‌های عمومی و اجرای خودکار تست واقعی مرورگر در `Playwright`.
- **فایل‌ها و قید ممنوعه:** `src/lib/frequentTools.ts`، `src/hooks/useFormEnterNavigation.ts`، `src/App.tsx`، `src/components/Dashboard.tsx`، `src/components/InvoicePreview.tsx`، `src/components/InvoiceSettingsModal.tsx`، `src/components/Settings.tsx`، `src/components/HabinoLandingPage.tsx`، `scripts/test-browser-e2e.ts` — هرگز در نسخه پایه چندانباره یا محاسبه‌گر متریال تولید اضافه نشود و Space در ورودی متنی رهگیری نگردد.
- **تست رگرسیون:** `scripts/test-browser-e2e.ts` (`npm run test:browser-e2e` و `npm run verify:release`).

### `BUG-UI-MODAL-FOCUS-01` — خروج فوکوس از مودال با صفحه‌کلید
- **ریشه دقیق:** پورتال مشترک مودال، فوکوس اولیه و مهار Tab در محدودهٔ گفتگو را مدیریت نمی‌کرد.
- **فایل‌ها و قید ممنوعه:** `src/components/common/ModalPortal.tsx`، `src/components/Checks.tsx` — فقط رفتار نمایشی/دسترس‌پذیری تغییر کند؛ منطق فرم و تراکنش دست‌نخورده بماند.
- **تست رگرسیون:** `scripts/test-ui-regressions.ts` و `scripts/test-browser-e2e.ts`؛ اجرای موفق `npm run verify:release`.

### `BUG-UI-ADMIN-GUILD-01` — حذف ناخواستهٔ استراتژی اصناف از کنترل‌پلین
- **ریشه دقیق:** بازطراحی پنل مدیریت مسیر بصری ابزار راهبرد اصناف را حذف کرده بود.
- **فایل اصلاح‌شده:** `src/components/HabinoAdminPanel.tsx` — ابزار فقط زیر گیت دسترسی قبلی کنسول مدیریت نمایش داده می‌شود.
- **تست رگرسیون:** `scripts/test-browser-e2e.ts`؛ اجرای موفق `npm run verify:release`.

### `BUG-UI-SUPPORT-DIRECTORY-01` — دایرکتوری ناقص در میز کار پشتیبانی
- **ریشه دقیق:** پنل پشتیبانی دایرکتوری قابل جستجو/صفحه‌بندی و دسترسی یکپارچه به اطلاعات مستأجر را نداشت.
- **فایل‌ها و قید ممنوعه:** `src/components/SupportMessagingCenter.tsx`، `src/components/HabinoAdminPanel.tsx` — عملیات مدیریتی همچنان از گیت‌های نقش و مجوز پیشین تبعیت کند.
- **تست رگرسیون:** `scripts/test-support-ticket-workspace.ts`، `scripts/test-browser-e2e.ts` و ممیزی `SEC-SUPPORT-14`؛ اجرای موفق `npm run verify:release`.

### `BUG-UI-TRANSACTION-CATEGORY-01` — نامشخص‌بودن بصری دسته‌بندی حساب
- **ریشه دقیق:** برچسب انتخاب موجود، ماهیت آن به‌عنوان دسته‌بندی حساب را روشن نمی‌کرد.
- **فایل اصلاح‌شده:** `src/components/Transactions.tsx` — فقط عنوان فیلد موجود روشن شد؛ state و محاسبات تغییر نکردند.
- **تست رگرسیون:** `scripts/test-ui-regressions.ts`؛ اجرای موفق `npm run verify:release`.

### `BUG-UI-ADMIN-LICENSE-01` — نمایش CTA خرید مستأجر در مدیریت لایسنس
- **ریشه دقیق:** نمای ادمین CTAهای خرید مخصوص مستأجر را هم نشان می‌داد.
- **فایل اصلاح‌شده:** `src/components/LicenseManager.tsx` — فقط CTAهای نمای ادمین پنهان شدند و ابزار صدور مجوز حفظ شد.
- **تست رگرسیون:** `scripts/test-browser-e2e.ts`؛ اجرای موفق `npm run verify:release`.

### `BUG-QA-STALE-DIST-01` — اجرای E2E با خروجی production قدیمی
- **ریشه دقیق:** وجود پوشهٔ `dist` به‌اشتباه به‌عنوان نشانهٔ معتبر بودن خروجی ساخته‌شده تلقی می‌شد.
- **فایل اصلاح‌شده:** `scripts/test-browser-e2e.ts` — پیش از آزمون مرورگر، خروجی client و server تازه ساخته می‌شود.
- **تست رگرسیون:** `npm run test:browser-e2e`؛ اجرای موفق `npm run verify:release`.

### `BUG-UI-NAV-CARDEX-01` — ناوبری آکاردئونی، ابزارهای پرکاربرد سایدبار و شفافیت کارتکس
- **ریشه دقیق:** ابزارهای سنجاق‌شده بیرون داشبورد نمایش داده می‌شدند، زیرمنوها ارتفاع/اسکرول سایدبار را تغییر می‌دادند و CSS کارتکس به والد خارج از `ModalPortal` وابسته بود.
- **فایل‌ها و قید ممنوعه:** `src/App.tsx`، `src/components/Dashboard.tsx`، `src/components/Banks.tsx`، `src/index.css`، `src/hooks/useAccountingShortcuts.ts` — گیت‌های سه نقش و منطق اتمیک/دوبل دفتر کل، به‌ویژه `accountingKernel.ts`، دست‌نخورده بمانند.
- **تست رگرسیون:** `scripts/test-ui-regressions.ts` و `scripts/test-browser-e2e.ts`؛ `npm run verify:release` با بیلد تولیدی، E2E و ممیزی عرضی موفق اجرا شد.

### `BUG-UI-SCROLL-FLYOUT-01` — اسکرول دوگانه دسکتاپ، جهت اسکرول RTL و فلای‌اوت بدون دکمه برگشت
- **ریشه دقیق:** `overflow-y-auto` روی کانتینرهای داخلی دو نوار اسکرول می‌ساخت، جهت `rtl` سند اسکرول مرورگر را به سمت چپ می‌برد و تغییر بخش صفحه موقعیت اسکرول را صفر نمی‌کرد.
- **فایل‌ها و قید ممنوعه:** `src/index.css` (`html { direction: ltr }` و `body { direction: rtl }`)، `src/App.tsx` — در دسکتاپ (`lg:`) `<main>` و سایدبار `overflow-visible` بمانند، هنگام تغییر تب `window.scrollTo({ top: 0, left: 0, behavior: 'auto' })` اجرا شود و Flyoutهای گزارش/تنظیمات/استودیو بدون دکمه بازگشت با تاخیر ۱۳۵ms خروج ماوس (و تپ بیرون/والد در لمسی) بسته شوند.
- **تست رگرسیون:** `scripts/test-ui-regressions.ts` و `scripts/test-browser-e2e.ts` (سناریوی دسکتاپ و لمسی موبایل — `npm run verify:release`).

### `BUG-UI-TENANT-CLEANUP-01` — نشت ابزارهای مهندسی/لندینگ در فضای مستأجر، اسکرول راهنما و لوگوی متنی `هـ`
- **ریشه دقیق:** آیتم‌های زیرساختی/تست/DID و لینک «صفحه معرفی و تعرفه‌ها» در منو/هدر مستأجر دیده می‌شدند، دکمه شخصی‌سازی داشبورد متن ثابت داشت، مودال راهنما در `1366×768` اسکرول می‌خورد و حرف `هـ` جای لوگوی رسمی بود؛ لوگوی صفحه معرفی نیز باید ورودی تصویر معتبر داشته باشد.
- **فایل‌ها و قید ممنوعه:** `src/App.tsx`، `src/components/HabinoAdminPanel.tsx`، `src/components/Dashboard.tsx`، `src/components/HabinoLandingPage.tsx`، `src/components/TenantWorkflowWelcomeModal.tsx`، `src/components/common/HabinoBrandLogo.tsx`، `index.html`، `public/manifest.json` — ماژول‌های `did_protocol`/`open_commerce`/تست/لندینگ منحصراً در `/admin` بمانند، ابزارهای پرکاربرد فقط در داشبورد با Tooltip هاور باشد، مودال راهنما در `max-w-4xl` بدون `overflow-y-auto` (با حفظ کدهای `30101`/`30103`/`30201`/`20601..20605`/`DOC-OPN-`) جا بگیرد و لوگو از `/assets/habino-logo*.png` با `src` معتبر خوانده شود.
- **تست رگرسیون:** `scripts/test-ui-regressions.ts` و `scripts/test-browser-e2e.ts` (`npm run verify:release`).

### `BUG-UI-INVOICE-MINIMAL-01` — شلوغی دکمه‌های همگام‌سازی ابر، اسکرول تب‌ها و انتخاب‌گر «الگوی صنف» در فاکتور
- **ریشه دقیق:** دکمه‌های دستی همگام‌سازی ابری در هدر فاکتور/انبار/اشخاص و ستون «قالب سند» ظاهر را شلوغ می‌کردند، هم‌ردیفی جستجو با تب‌ها اسکرول افقی می‌ساخت و انتخاب‌گر `الگوی صنف` در فرم هر سند تکرار می‌شد.
- **فایل‌ها و قید ممنوعه:** `src/components/Invoices.tsx`، `src/components/Clients.tsx`، `src/components/Inventory.tsx` — دکمه‌های دستی همگام‌سازی، ستون `<th ...>قالب سند</th>` و انتخاب‌گر `الگوی صنف` برنگردند (صنف فقط از `settings.guild || settings.guildType` مشتق شود)، نوار تب‌های فاکتور `overflow-x-auto` نداشته باشد و پیام `نیازمند ورود مجدد برای همگام‌سازی ابری` حفظ گردد.
- **تست رگرسیون:** `scripts/test-ui-regressions.ts`، `scripts/test-core-accounting-regressions.ts` و `scripts/test-browser-e2e.ts` (`npm run verify:release`).

### `BUG-UI-INST-TX-PAYROLL-PRINT-01` — جدول تخت اقساط، نبود گزارش اقساط، چاپ تراکنش، قرارداد با امضا و فیش حقوقی مستقل
- **ریشه دقیق:** اقساط فاقد لیست قراردادمحور و گزارش تفصیلی بود، تراکنش‌ها قابلیت چاپ نداشتند و ماژول حقوق از `window.print()` خام، پیش‌نمایش غیرمستقل فیش و نبود فرم قرارداد امضادار رنج می‌برد.
- **فایل‌ها و قید ممنوعه:** `src/components/Installments.tsx`، `src/components/Reports.tsx`، `src/components/Transactions.tsx`، `src/components/PayrollStudio.tsx`، `src/App.tsx` — اقساط بر پایه `installmentContracts` دوسطحی و تب `installments` در گزارش‌ها حفظ شوند، چاپ اقساط، گزارش/رسید تراکنش‌ها، قرارداد کار با `PhysicalSignatureCanvas` و فیش تکی/گروهی (`breakAfter: 'page'`) منحصراً از `printElementInPortal` استفاده کنند و `window.print()` مستقیم برنگردد.
- **تست رگرسیون:** `scripts/test-ui-regressions.ts` و `scripts/test-browser-e2e.ts` (`npm run verify:release`).

### `BUG-FIN-CARDEX-INST-01` — اختلاف مانده پایه در کارتکس بانک پس از وصول قسط و ردیابی ۲۱گانه عیب‌یاب
- **ریشه دقیق:** پرداخت قسط بانکی در کلید تفصیلی/فراداده (`tafsiliCode`/`cashAccountId`) و fallback ستون `account_id` ناقص بازخوانی می‌شد و عیب‌یاب عرضی چک `bank_cardex_parity` را پوشش نمی‌داد.
- **فایل‌ها و قید ممنوعه:** `src/lib/bankCardexEngine.ts`، `src/lib/atomicTransactionWrapper.ts`، `src/lib/crossModuleReconciliationEngine.ts`، `src/lib/autonomousFaultDetectionEngine.ts`، `scripts/audit-cross-module-drift.ts` — آرتیکل وصول قسط بانکی همواره `tafsiliType: 'bank_fund'` بگیرد و ۲۱ کنترل عرضی بدون تکرار ردیف کارتکس برقرار بماند.
- **تست رگرسیون:** `scripts/test-core-accounting-regressions.ts`، `scripts/test-autonomous-fault-engine.ts` (`l1_installment_bank_payment_cardex_sync_roundtrip`) و `scripts/audit-cross-module-drift.ts` (`npm run verify:release`).

### `BUG-SYNC-INST-OUTBOX-01` — خطای FK `destination_account_id` و رد وضعیت `'partially_paid'` در همگام‌سازی فاکتور اقساطی
- **ریشه دقیق:** `buildSupabaseTransactionRow` کد کل `'10201'` (`toAccount`) را به UUID جعلی در `destination_account_id` می‌نگاشت، `adaptiveUpsert` ستون `destination_account_id` را تهی نمی‌کرد، و `HabinoConflictResolutionEngine` هنگام تعارض OCC با ردیف خام Supabase وضعیت غیرمجاز `'partially_paid'` (مسدودشده در تریگر `prevent_posted_invoice_financial_edits`) می‌ساخت.
- **فایل‌ها و قید ممنوعه:** `src/lib/supabaseSyncEngine.ts`، `src/lib/conflictResolutionEngine.ts`، `server.ts`، `supabase/migrations/20261213_allow_installment_plan_sync_on_posted_invoices.sql` — کد حساب ۳تا۶رقمی هرگز به `account_id`/`destination_account_id` نگاشت نشود (`destination_account_id` فقط برای `transfer` با شناسه غیرکد)، ادغام OCC فاکتور هرگز `'partially_paid'` تولید نکند و پیش از تشخیص تعارض `normalizeSupabaseInvoiceRow` اجرا شود.
- **تست رگرسیون:** `scripts/test-core-accounting-regressions.ts` و `scripts/test-autonomous-fault-engine.ts` (`npm run verify:release`).

### `BUG-UI-COLLAPSED-LABELS-01` — باقی‌ماندن عنوان گروه‌های منو در حالت جمع‌شده
- **ریشه دقیق:** عنوان‌های «عملیات حسابداری»، «افزونه‌ها و اشتراک» و «تنظیمات و نگهداری» کنار آیکون‌ها در سایدبار جمع‌شده ظاهر می‌شدند.
- **فایل‌ها و قید ممنوعه:** `src/App.tsx` — عنوان گروه‌ها فقط در حالت باز نمایش داده شوند و آیکون‌ها/دسترسی آیتم‌ها در حالت جمع‌شده حفظ شوند.
- **تست رگرسیون:** `scripts/test-ui-regressions.ts` (شرط نمایش هر سه عنوان) در `npm run verify:release`.

### `BUG-UI-CLIENT-QUICK-CREATE-01` — الزام فیلدهای اضافی در ثبت سریع طرف‌حساب
- **ریشه دقیق:** فرم ثبت سریع طرف‌حساب، شماره موبایل و نوع شخصیت را در کنار نام اجباری می‌کرد و رفتار آن با افزودن سریع طرف‌حساب از فاکتور هم‌راستا نبود.
- **فایل‌ها و قید ممنوعه:** `src/components/Clients.tsx`، `src/components/Invoices.tsx` — نام/عنوان تنها فیلد اجباری ثبت سریع باشد، جزئیات تکمیلی در بخش اختیاری بمانند و فرم فاکتور فقط نام را ارسال کند.
- **تست رگرسیون:** `scripts/test-ui-regressions.ts` (فرم و payload ثبت سریع) در `npm run verify:release`.

### `BUG-UI-DASHBOARD-DUPLICATE-ACTIONS-01` — تکرار اقدام‌های صدور فاکتور و ثبت چک در داشبورد
- **ریشه دقیق:** دکمه‌های صدور فاکتور جدید و ثبت چک صیادی در کنار ویدجت «ابزارهای پرکاربرد من» اقدام‌های تکراری ایجاد می‌کردند.
- **فایل‌ها و قید ممنوعه:** `src/components/Dashboard.tsx` — دو دکمهٔ تکراری حذف و ویدجت ابزارهای پرکاربرد حفظ شود.
- **تست رگرسیون:** `scripts/test-ui-regressions.ts` (عدم بازگشت متن دو دکمه) در `npm run verify:release`.

### `BUG-UI-CONTEXTUAL-HELP-01` — نبود راهنمای زمینه‌ای در فرم‌های اصلی
- **ریشه دقیق:** کاربر در فرم‌های انبار، طرف‌حساب، دفتر کل و فاکتور راهنمای کوتاه و در دسترس برای فیلدها نداشت.
- **فایل‌ها و قید ممنوعه:** `FieldHelpTooltip.tsx` و ماژول‌های `Inventory`، `Clients`، `Banks`، `Checks`، `Installments`، `Transactions`، `EquityCapitalManagement`، `PayrollStudio`، `Settings`، `Dashboard`، `Ledger` و `Invoices` — متن راهنمای ایستا کنار فیلد قرار گیرد؛ هشدار/خطا، مقدار زنده و پیام‌های `role="alert"` هرگز به Tooltip منتقل یا پنهان نشوند.
- **تست رگرسیون:** `scripts/test-ui-regressions.ts` (Portal، hover/touch، Escape، جلوگیری از انتشار کلیک و حضور در ۱۰ ماژول)؛ `npm run test:ui-regressions` موفق است و این تست در `npm run verify:release` اجرا می‌شود.

### `BUG-UI-LEDGER-NAV-01` — اعمال‌نشدن انتخاب زیرتب دفتر کل از منوی مالی
- **ریشه دقیق:** `Ledger` مقدار `initialSubTab` را فقط هنگام mount می‌خواند؛ انتخاب زیرتب بعدی از Flyout در رابط داخلی دفتر کل منعکس نمی‌شد.
- **فایل‌ها و قید ممنوعه:** `src/App.tsx`، `src/components/Ledger.tsx` — وضعیت منو و تب داخلی همگام بماند و گیت دسترسی OCR/تأیید سوپرادمین حفظ شود؛ منطق ثبت مالی تغییر نکند.
- **تست رگرسیون:** `scripts/test-browser-e2e.ts` (انتخاب کدینگ و روزنامه از Flyout) در `npm run verify:release`.

### `BUG-UI-MANUAL-JOURNAL-PAGE-01` — پوشاندن سایدبار و اسکرول فرم ثبت سند دستی
- **ریشه دقیق:** فرم ثبت سند به‌شکل مودال تمام‌صفحه روی منو می‌افتاد و چیدمان بلند آن در اندازه‌های رایج به اسکرول عمودی نیاز داشت.
- **فایل‌ها و قید ممنوعه:** `src/components/Ledger.tsx` — فرم در محدوده محتوای اصلی نمایش داده شود، منوی سراسری و بازگشت به دفتر کل در دسترس بماند و محاسبات/ثبت اتمیک سند دست‌نخورده باشد.
- **تست رگرسیون:** `scripts/test-browser-e2e.ts` (عدم نیاز به اسکرول در 1366×768 و 390×844، بازگشت و ناوبری سایدبار) در `npm run verify:release`.

### `BUG-UI-SIDEBAR-AUTO-COLLAPSE-01` — تأخیر جمع‌شدن سایدبار خودکار هنگام ورود به محتوا
- **ریشه دقیق:** جمع‌شدن فقط با تایمر خروج از منو انجام می‌شد و ورود ماوس به محتوای اصلی تایمر را فوراً به جمع‌شدن تبدیل نمی‌کرد.
- **فایل‌ها و قید ممنوعه:** `src/App.tsx` — حالت خودکار با ورود نشانگر به محتوای اصلی فوراً جمع شود؛ حالت قفل‌شده و مهلت عبور به Flyout حفظ شود.
- **تست رگرسیون:** `scripts/test-browser-e2e.ts` (جمع‌شدن خودکار حداکثر در 100ms پس از ورود به محتوا) در `npm run verify:release`.

### `BUG-UI-NAV-ICON-01` — نماد نامتناسب انبار و حقوق و دستمزد در سایدبار
- **ریشه دقیق:** منوی انبار از آیکون آچار و منوی حقوق و دستمزد از آیکون ماشین‌حساب استفاده می‌کرد که با معنای ماژول‌ها تطبیق نداشت.
- **فایل‌ها و قید ممنوعه:** `src/App.tsx`، `scripts/test-ui-regressions.ts` — برای انبار `Warehouse` و برای حقوق و دستمزد `HandCoins` حفظ شود؛ شناسه و گیت دسترسی ماژول‌ها تغییر نکند.
- **تست رگرسیون:** `scripts/test-ui-regressions.ts` (آیکون‌های انبار و حقوق) در `npm run verify:release`.

### `BUG-FIN-CLOSING-01` — نداشتن مسیر ذخیره‌سازی محلی و صف ابری در بستن سال مالی
- **ریشه دقیق:** متد `closeFiscalYear` آرتیکل‌های سند اختتامیه و افتتاحیه تولیدی `HabinoAtomicTransactionWrapper.atomicCloseFiscalYear` را فقط در حافظه می‌گذاشت و در LocalStorage/IndexedDB و صف `offlineOutbox` ثبت نمی‌کرد؛ رابط کاربری مستقلی نیز در ماژول مالی وجود نداشت.
- **فایل‌ها و قید ممنوعه:** `src/lib/store.tsx`، `src/components/Ledger.tsx`، `src/App.tsx` — بستن سال باید همیشه از `await addAccountingEntries(generatedEntries)` عبور کند، انتخاب طرف‌حساب سیستمی/مالک و تیک تایید اجباری بماند و در حالت `impersonationSession.readOnly` غیرفعال باشد.
- **تست رگرسیون:** `scripts/test-core-accounting-regressions.ts` (سناریوی `atomicCloseFiscalYear` و همگام‌سازی `offlineOutbox`) و `scripts/test-ui-regressions.ts` در `npm run verify:release`.

### `BUG-UI-ALERTS-DASH-01` — دسترسی یکنواخت داشبورد و نبود اعلان سررسید نقش‌محور در هدر
- **ریشه دقیق:** زنگوله یادآور چک‌های صیادی، اقساط و کسری موجودی با تفکیک دسترسی ماژول‌ها وجود نداشت و داشبورد بر اساس نقش کاربر اولویت‌بندی نمی‌شد.
- **فایل‌ها و قید ممنوعه:** `src/components/common/NotificationBellPopover.tsx`، `src/App.tsx`، `src/components/Dashboard.tsx` — اعلان‌ها فقط خواندنی و مقید به `canShowNavModule` باشند، برای `super_admin` خارج از مستأجر نمایش داده نشوند و دکمه‌های تکراری داشبورد برنگردند.
- **تست رگرسیون:** `scripts/test-ui-regressions.ts` (`NotificationBellPopover`، `smartNotifications` و `نمای اختصاصی: صندوقدار`) در `npm run verify:release`.

### `BUG-UI-PWA-LOGO-01` — کوچکی و ناهمخوانی لوگوی نصبی/میانبر ویندوز با نشان سرمه‌ای بانکی شب
- **ریشه دقیق:** آیکون‌های نصبی PWA، میانبر دسکتاپ و `favicon.ico` دارای حاشیه کوچک یا برچسب متنی بودند و کش سرویس‌ورکر نسخه قبل را نگه می‌داشت.
- **فایل‌ها و قید ممنوعه:** `public/icon.svg`، `public/favicon.ico`، `public/assets/habino-logo*.png`، `public/assets/habino-apple-touch-icon.png`، `public/manifest.json`، `public/sw.js`، `index.html`، `vite.config.ts` — لوگوی نصبی ویندوز/PWA همواره نسخه بدون نوشته «سرمه‌ای بانکی شب» با سایز `192/256/512/maskable` و چندرزولوشنه `favicon.ico` بماند.
- **تست رگرسیون:** `scripts/test-ui-regressions.ts` (وجود فایل‌های آیکون `192/256/512/maskable/apple-touch-icon/favicon.ico`) در `npm run verify:release`.

### `BUG-UI-FAST-ENTRY-01` — اصطکاک ثبت اولین فاکتور/طرف‌حساب، نبود پنل نقش انبار/حسابدار و ناتمامی راهنمای فیلدها
- **ریشه دقیق:** در اولین فاکتور جستجوی آنی و `+ تعریف سریع در انبار`/ثبت قیمت پیش‌فرض فروش نبود، در `Clients.tsx` تماس/جزئیات روی تک‌فرم نبود، `Transactions.tsx` ثبت سریع نداشت، داشبورد لیست ۵ کالای انبار و کارت تراز/مطالبات/بدهی‌های حسابدار را نداشت و `FieldHelpTooltip` فقط در چند فایل بود.
- **فایل‌ها و قید ممنوعه:** `src/components/SearchableInventorySelect.tsx`، `src/components/Invoices.tsx`، `src/components/Clients.tsx`، `src/components/Transactions.tsx`، `src/components/Dashboard.tsx` و تمام فرم‌های با `FieldHelpTooltip` — کد کالا (`code`) در انتخاب‌گر انبار فاکتور نمایش داده نشود، فروش کالای فیزیکی با موجودی صفر/ناکافی مسدود بماند، `sellPrice > 0` قبلی با فاکتور جدید بازنویسی نشود و `FieldHelpTooltip` هرگز جای `role="alert"` ننشیند.
- **تست رگرسیون:** `scripts/test-ui-regressions.ts` (حضور `FieldHelpTooltip` در ۱۰ ماژول، `SearchableInventorySelect`، `persistDefaultSellPrices` و `Transactions`) و `scripts/test-core-accounting-regressions.ts` (Phase 8) در `npm run verify:release`.

### `BUG-SEC-MAP-AI-01` — نبود قفل افزونه/سهمیه ماهانه نقشه و احراز نشست/نقش JWT در مسیرهای هوش مصنوعی سرور
- **ریشه دقیق:** اندپوینت‌های `/api/maps/*` سهمیه ماهانه مستأجر و گارد افزونه `addon_geo_mapping` نداشتند و ۴ مسیر هوش مصنوعی در `server.ts` احراز نشست و استخراج نقش `super_admin` از JWT را یکپارچه اعمال نمی‌کردند.
- **فایل‌ها و قید ممنوعه:** `server.ts` (`enforceMapAddonAndQuota` و `requireAuthenticatedAiUser`) — پاسخ‌های `cached: true` نقشه سهمیه مصرف نکنند، نبود افزونه `403 ADDON_REQUIRED` و عبور از سقف ماهانه `429 MAP_QUOTA_EXCEEDED` برگرداند، و وضعیت `voiceAuthStatus` در `/api/gemini/voice-synapse` منحصراً از `auth.role === 'super_admin'` (JWT) تعیین شود.
- **تست رگرسیون:** `scripts/run-security-and-rls-tests.ts` و `scripts/test-license-entitlements.ts` در `npm run verify:release`.

### `BUG-SYNC-INST-POSTED-LOCK-01` — گیرکردن فاکتور تقسیط‌شده در صف آفلاین با خطای قفل سند ثبت‌شده
- **ریشه دقیق:** تریگر `20261215` هنگام نبود برنامه اقساط در سند قبلی، از `jsonb_typeof(...) = 'object'` مقدار SQL `NULL` می‌گرفت؛ در نتیجه شرط اتصال یک‌باره برنامه وارد نمی‌شد و سند ثبت‌شده قفل می‌ماند. همچنین خطای RLS برای همه جدول‌ها به‌اشتباه به جدول طرف‌حساب‌ها نسبت داده می‌شد.
- **فایل‌ها و قید ممنوعه:** `supabase/migrations/20261215_harden_installment_plan_sync_on_posted_invoices.sql`، `src/lib/supabaseSyncEngine.ts`، `src/lib/offlineOutboxQueue.ts`، `src/lib/store.tsx` — در `syncInvoice` برای فاکتورهای ثبت‌شده و دارای `installmentPlan` سرصفحه `notes`/`terms` و `items` بعد از الحاق حفظ شود، `MISSING_INSTALLMENT_SYNC_MIGRATION` به‌عنوان خطای نیازمند مایگریشن علامت بخورد و دستکاری مستقیم مالی سند ثبت‌شده همچنان قفل بماند.
- **تست رگرسیون:** `scripts/test-core-accounting-regressions.ts` (رفتار `COALESCE` در تریگر و تشخیص RLS اختصاصی جدول؛ `npm run verify:release`).

### `BUG-SYNC-OUTBOX-DEADLOCK-01` — قفل‌شدن صف آفلاین در «تلاش ۰ از ۵» پس از ریست فکتوری و تقسیط فاکتور
- **ریشه دقیق:** در `performAutoBootSync` شاخه `resetCheckOnly` منتظر `current.fullSync` می‌ماند در حالی که `fullSync` در ادامه `await offlineOutbox.flushQueue()` را صدا می‌زد (بن‌بست ناهمگام و ماندن `isFlushing=true`)؛ همچنین `flushQueue` بلوک `try/finally` نداشت، ردِ `beforeTenantFlush` بدون پیام خطا برمی‌گشت و مسیرهای ثبت/تقسیط برای `tenant-main` غیر-UUID صف ابری می‌ساختند.
- **فایل‌ها و قید ممنوعه:** `src/lib/store.tsx`، `src/lib/offlineOutboxQueue.ts`، `src/components/OutboxSyncBadge.tsx` — `resetCheckOnly` هرگز نباید به `current.fullSync` گره بخورد، `isFlushing` باید در `finally` آزاد شود، صف ابری فقط با `isValidUuid(currentTenant)` ساخته شود و `beforeTenantFlush` دلیل توقف را روی آیتم و در پاسخ «ارسال مجدد» نمایش دهد (قیدهای `BUG-RESET-UUID-01` و `BUG-RESET-MULTIENV-01` حفظ شوند).
- **تست رگرسیون:** Phase 14 در `scripts/test-core-accounting-regressions.ts` (`npm run verify:release` و ممیزی ۲۱گانه موفق).

### `BUG-UI-LEDGER-SCROLL-01` — فاصلهٔ زیاد تا جدول دفتر کل و نبود کنترل اسکرول افقی قابل‌مشاهده
- **ریشه دقیق:** انتخاب دفتر کل فقط موقعیت صفحه را بازنشانی می‌کرد، جدول پایین محتوای خلاصه می‌ماند و نوارهای overlay سیستم‌عامل همیشه دیده نمی‌شدند؛ شرح‌های چندخطی نیز ارتفاع ردیف‌ها را زیاد می‌کردند.
- **فایل‌ها و قید ممنوعه:** `src/App.tsx`، `src/components/Ledger.tsx`، `src/index.css` — جدول هنگام انتخاب نزدیک ابتدای دید قرار گیرد، پیمایش افقی با لغزندهٔ قابل‌دسترسی و لمس/درگ کار کند، ستون‌های شرح/شماره/حساب تک‌خطی بمانند و منطق ثبت مالی تغییر نکند.
- **تست رگرسیون:** `scripts/test-ui-regressions.ts` و `scripts/test-browser-e2e.ts`؛ اجرای موفق `npm run verify:release`.

### `BUG-LOAN-CONTRACT-01` — نبود قرارداد وام مستقل از فاکتور فروش اقساطی
- **ریشه دقیق:** چرخه اقساط فقط به فاکتور فروش متصل بود و دریافت/پرداخت وام، برنامه اصل و سود و تسویه مستقل را مدل نمی‌کرد.
- **فایل‌ها و قید ممنوعه:** `src/lib/loanScheduleEngine.ts`، `src/lib/atomicTransactionWrapper.ts`، `src/components/Installments.tsx`، `src/lib/store.tsx`، `src/lib/supabaseSyncEngine.ts` و مایگریشن `20261216_independent_loan_contracts.sql` — طرف‌حساب اجباری، شناسه واقعی بانک، ثبت دوبل، idempotency و صف آفلاین حفظ شوند.
- **تست رگرسیون:** `scripts/test-core-accounting-regressions.ts` (زمان‌بندی اصل/سود، ثبت وام، تراز ثبت/پرداخت و جلوگیری از پرداخت تکراری)؛ اجرای موفق `npm run verify:release`.

### `BUG-INV-MULTI-WH-01` — نبود صورت‌جلسه رسمی انبارگردانی و موجودی تفکیکی انبارها
- **ریشه دقیق:** موجودی کالا فقط به‌صورت تجمیعی نگهداری می‌شد و شمارش، اضافات/کسری مالی و انتقال داخلی قابل‌ردیابی نبود.
- **فایل‌ها و قید ممنوعه:** `src/lib/warehouseInventory.ts`، `src/components/Inventory.tsx`، `src/lib/store.tsx`، `src/lib/supabaseSyncEngine.ts` و مایگریشن `20261217_inventory_warehouses_and_document_notes.sql` — RLS مستأجر، طرف‌حساب شمارش، تراز سند، جلوگیری از موجودی منفی و قید `BUG-INV-STOCK-SYNC-01` حفظ شوند.
- **تست رگرسیون:** `scripts/test-core-accounting-regressions.ts` (کسری/اضافه، انتقال و ترتیب صف) و `SEC-WAREHOUSE-ATOMIC-01`؛ اجرای موفق `npm run verify:release`.

### `BUG-INV-PRICE-TIER-01` — نادیده‌گرفتن سطح قیمت طرف‌حساب هنگام افزودن کالا با بارکد
- **ریشه دقیق:** اسکن بارکد مستقیماً `sellPrice` را می‌خواند و قیمت همکار/عمده را که در انتخاب عادی کالا اعمال می‌شد نادیده می‌گرفت.
- **فایل‌ها و قید ممنوعه:** `src/components/Invoices.tsx`، `src/components/Clients.tsx`، `src/lib/inventoryPricing.ts` — فروش از قیمت سطح طرف‌حساب استفاده کند، خرید همچنان از بهای خرید استفاده کند و قیمت دستی/محاسبات فاکتور تغییر نکند.
- **تست رگرسیون:** `scripts/test-ui-regressions.ts` (قیمت مسیر بارکد) و `scripts/test-core-accounting-regressions.ts` (قیمت‌های سطحی)؛ اجرای موفق `npm run verify:release`.

### `BUG-DOC-NOTES-01` — نبود یادداشت و اشاره داخلی ایزوله‌شده روی اسناد
- **ریشه دقیق:** فاکتور و سند حسابداری یادداشت پیگیری داخلی نداشتند و اشاره به همکار نمی‌توانست اعلان محدود به مستأجر بسازد.
- **فایل‌ها و قید ممنوعه:** `src/components/DocumentNotesPanel.tsx`، `src/App.tsx`، `src/components/InvoicePreview.tsx`، `src/components/Ledger.tsx` و مایگریشن `20261217_inventory_warehouses_and_document_notes.sql` — RLS و عضویت همان مستأجر، پلن/افزونه، ممنوعیت نوشتن در نشست فقط‌خواندنی و اعلان فقط‌خواندنی حفظ شوند.
- **تست رگرسیون:** `scripts/run-security-and-rls-tests.ts` (`SEC-DOCUMENT-NOTES-01` و `SEC-DOCUMENT-NOTE-ASSIGNEE-01`)؛ اجرای موفق `npm run verify:release`.

### `BUG-SYNC-EQUITY-RLS-01` — خطای RLS 42501 جدول سهامداری/دارایی ثابت، قفل `due_date` سند ثبت‌شده و بازیابی خودکار صف
- **ریشه دقیق:** پالیسی‌های قدیمی `equity_*`/`fixed_assets` تنها `current_tenant_id()` را می‌پذیرفتند، `syncInvoice` فیلد `due_date` سند ثبت‌شده را تغییر می‌داد، و آیتم‌های متوقف‌شده با خطای نشست/RLS پس از ورود مجدد خودکار بازنشانی نمی‌شدند.
- **فایل‌ها و قید ممنوعه:** `supabase/migrations/20261218_harden_equity_rls_and_factory_reset.sql`، `server.ts` (`/api/supabase/data/sync-equity`)، `src/lib/supabaseSyncEngine.ts`، `src/lib/offlineOutboxQueue.ts`، `src/lib/store.tsx`، `src/components/OutboxSyncBadge.tsx` — هرگز `20261112_equity_capital_management.sql` دستکاری نشود و پیش از هر flush پس از ورود `retryAuthDeferredItems` اجرا گردد.
- **تست رگرسیون:** Phase 15 در `scripts/test-core-accounting-regressions.ts` و `SEC-EQUITY-RLS-20261218` در `scripts/run-security-and-rls-tests.ts` (`npm run verify:release`).

### `BUG-RESET-PROMPT4-WH-SYNC-01` — جاماندن جداول قرارداد وام/انبار در ریست فکتوری و ناهماهنگی موجودی انبار پیش‌فرض
- **ریشه دقیق:** پاکسازی محلی و ابری ریست فکتوری داده‌های `loan_contracts`، `document_notes`، `warehouse_inventory_operations` و گروه‌ها/انبارها را پوشش نمی‌داد و تغییرات فاکتور/انبار موجودی `habino_warehouses_*` را به‌روز نمی‌کردند.
- **فایل‌ها و قید ممنوعه:** `src/lib/store.tsx` (`syncDefaultWarehouseBalancesLocally`)، `src/components/Inventory.tsx`، `server.ts` (`handleFactoryResetPurge`) و `supabase/migrations/20261218_harden_equity_rls_and_factory_reset.sql` — در ریست با حفظ کالا موجودی انبارها با کالاها همگام بماند و در ریست کامل همه جداول/کلیدهای محلی مستأجر پاک شوند.
- **تست رگرسیون:** Phase 15 در `scripts/test-core-accounting-regressions.ts` و `SEC-EQUITY-RLS-20261218` (`npm run verify:release`).

### `BUG-UI-INVOICE-TEMPLATES-01` — یکسانی ساختاری قالب‌های فاکتور، افزودن ۲ قالب جدید و کنتراست تم شب
- **ریشه دقیق:** قالب‌های پیش‌نمایش و عمومی تنها رنگ‌بندی سطحی را تغییر می‌دادند، بخش‌های تنظیمات فاکتور به رنگ‌های روشن ثابت قفل بود و حالت hover منوی کناری در تم شب با تغییر فوری کلاس ناهماهنگی رنگی داشت.
- **فایل‌ها و قید ممنوعه:** `src/types.ts`، `src/components/InvoicePreview.tsx`، `src/components/PublicInvoiceView.tsx`، `src/components/InvoiceSettingsModal.tsx`، `src/components/common/InvoiceTemplateThumbnail.tsx`، `src/components/Invoices.tsx`، `src/components/Settings.tsx`، `src/index.css` — ۹ قالب شامل `ledger` و `studio` با ساختار مجزا، تم روشن/شب و جداسازی چاپ سفید فاکتور حفظ شوند.
- **تست رگرسیون:** `scripts/test-ui-regressions.ts` و `scripts/test-browser-e2e.ts` (کنتراست WCAG AA دسکتاپ/تاریک و رندر ۹ قالب؛ `npm run verify:release`).

### `BUG-RBAC-DASHBOARD-01` — نشت خلاصه‌های مالی نقش‌محور و نبود چیدمان/کاتالوگ داشبورد قابل مدیریت
- **ریشه دقیق:** نمایش و ترتیب ویجت‌ها یک‌پارچه با مجوزهای مؤثر کاربر، الگوی مالک و ترجیحات شخصی کنترل نمی‌شد.
- **فایل‌ها و قید ممنوعه:** `Dashboard.tsx`، `dashboardWidgetsEngine.ts`، `authEngine.ts`، `server.ts`، `store.tsx` و مایگریشن `20261218_owner_approved_rbac.sql` — الگوی نقش فقط به‌دست مالک همان مستأجر تغییر کند و هیچ ویجت/قالبی نتواند مجوز پایه را دور بزند.
- **تست رگرسیون:** `test-ui-regressions.ts`، `test-browser-e2e.ts` و `run-security-and-rls-tests.ts`؛ اجرای موفق `npm run verify:release`.

### `BUG-PROMPT08-ROLE-CASHIER-PROFILE-01` — کامل‌نشدن تجربه نقش‌محور، فروش کاربری، تسویه فاکتور و پروفایل سلف‌سرویس
- **ریشه دقیق:** Hub از چند مسیر و نقش‌های غیرمالک مخفی نبود، خوشامدگویی نقش‌محور/اتریبیوشن فروش کامل نبود و UI تسویه و پروفایل آواتار مسیر یکپارچه نداشت.
- **فایل‌ها و قید ممنوعه:** `src/lib/timeGreeting.ts`، `src/lib/authEngine.ts`، `src/App.tsx`، `src/components/Dashboard.tsx`، `src/components/Invoices.tsx`، `src/components/LoginModal.tsx`، `server.ts`، `supabase/migrations/20261218_tenant_user_profile_fields.sql` — هسته مالی و فرمول‌های فاکتور تغییر نکند؛ Hub فقط مالک؛ تسویه و آواتار tenant-scoped و امن بمانند.
- **تست رگرسیون:** `npm run typecheck && npm run lint && npm run build && npm run verify:release`؛ اجرای موفق در 17 Dec 2026.

### `BUG-PROMPT09-QA-EDGECASES-AND-HARDENING-01` — تکمیل پوشش مرزی پرامپت ۹، حذف اسکریپت‌های دارای کلید، سخت‌سازی ۴۰۱ و رفع Axe/موبایل
- **ریشه دقیق:** فایل‌های متفرقه و ۶ اسکریپت `scripts/*.mjs` حاوی JWT، نبود پوشش تسویه زودهنگام/جریمه/چک برگشتی وام و حقوق وسط ماه، بررسی ۴۰۰ پیش از ۴۰۱ در دو مسیر `server.ts`، کنتراست ناکافی `#ea580c`/`#059669` در حالت روز و سرریز افقی ۸۵px تولتیپ داشبورد موبایل در پرامپت ۹ شناسایی شدند.
- **فایل‌ها و قید ممنوعه:** `src/lib/loanScheduleEngine.ts`، `src/lib/atomicTransactionWrapper.ts`، `src/lib/ssoDbfEngine.ts`، `src/lib/payrollEngine.ts`، `server.ts`، `src/index.css`، `src/components/Dashboard.tsx`، `src/components/common/NotificationBellPopover.tsx`، `scripts/test-api-negative-rbac.ts`، `scripts/test-migrations-and-schema-drift.ts`، `scripts/qa-flaky-reporter.ts`، `scripts/test-browser-e2e.ts` — کلیدها هرگز در کد ثبت نشوند و پیش‌بررسی `Bearer` قبل از ولیدیشن بدنه حفظ شود.
- **تست رگرسیون:** Phase 16 در `test-core-accounting-regressions.ts`، Suites 11–12 در `test-accounting-formulas-exhaustive.ts`، `test:schema-drift`، `test:api-negative-rbac`، `test:browser-e2e` (PDF A4/A5/80mm، Axe روز/شب/موبایل، آفلاین/آنلاین)، `audit:system` و `qa:report` — همه با exit 0 در 18 Dec 2026.

### `FEAT-PROMPT17-PERSONAL-SETTINGS-01` — تنظیمات اختصاصی کاربر مستأجر («تنظیمات من»)، TOTP واقعی و قفل اضطراری PIN
- **ریشه دقیق:** تنظیمات شخصی کاربران مستأجر فاقد آیتم مستقل سایدبار و جدول ایزوله ابری بود و کنترل‌های امنیتی با رنگ‌های ثابت و پراکنده نگهداری می‌شدند؛ همچنین باز کردن قفل اضطراری باید با پین کوتاه مطابق الگوی ویندوز بدون نیاز به کلیک تأیید عمل می‌کرد.
- **فایل‌ها و قید ممنوعه:** `src/components/UserProfilePage.tsx`، `src/components/EmergencyLockPinCard.tsx`، `src/lib/userPersonalSettings.ts`، `src/App.tsx`، `server.ts`، `supabase/migrations/20270103_user_personal_settings.sql`، `supabase/migrations/20270104_ensure_user_avatars_bucket.sql` — `FORCE RLS` فقط-مالک-حساب (`user_id::text = auth.uid()::text`)، مسدودسازی نوشتن در حالت مشاهده فقط‌خواندنی پشتیبان، حذف کلید جعلی 2FA و یکدستی توکن‌های `--habino-*` حفظ شوند.
- **تست رگرسیون:** `scripts/test-ui-regressions.ts` (`lockPinMatched`، `currentPinVerified`، `lastAutoMfaAttemptRef`، `resolveAvatarSignedUrl` و نبود کلاس‌های ثابت) و `scripts/run-security-and-rls-tests.ts` (`npm run test:security`).

### `FEAT-PROMPT18-SKELETON-OUTBOX-UX-01` — الگوی بارگیری Skeleton UI و بازطراحی ۴حالته نشانگر صف آفلاین
- **ریشه دقیق:** در `App.tsx` و `TenantCrm.tsx` متن ساده/اسپینر جایگزین اسکلت نبود و `OutboxSyncBadge.tsx` از `animate-bounce`/`animate-ping`، رنگ‌های روشن ثابت و `createPortal` خام بدون نمایش شمارنده دقیق یا اقدام مستقیم خطا/تعارض استفاده می‌کرد.
- **فایل‌ها و قید ممنوعه:** `src/components/common/SkeletonUI.tsx`، `src/components/OutboxSyncBadge.tsx`، `src/components/TenantCrm.tsx`، `src/App.tsx`، `src/index.css` — منطق `offlineOutboxQueue.ts`، RLS/RPCها و پنهان‌بودن نشانگر در جلسه فقط‌خواندنی پشتیبان تغییر نکند؛ `prefers-reduced-motion` و `role="status"` با `aria-live="polite"` حفظ شوند.
- **تست رگرسیون:** `scripts/test-ui-regressions.ts` (اعتبارسنجی `SkeletonUI.tsx` و نبود خطای پورتال/اسکرول) و `npm run test:security` (ممیزی `SEC-READONLY-OUTBOX-01`).

### `FEAT-PROMPT19-AVATAR-CROP-01` — پیش‌نمایش و برش تعاملی آواتار با قفل لبه و فشرده‌سازی امن
- **ریشه دقیق:** انتخاب آواتار بدون پیش‌نمایش مرکز تصویر را می‌برید؛ در نسخه اولیه `AvatarCropModal` نیز رویداد `onWheel` غیرفعال (`passive`)، نبود clamp لبه هنگام درگ/زوم/چرخش و قفل‌شدن پیش‌نمایش در خطای آپلود شناسایی شد.
- **فایل‌ها و قید ممنوعه:** `src/components/common/AvatarCropModal.tsx`، `src/components/UserProfilePage.tsx`، `src/components/LoginModal.tsx` — منطق مشترک `256×256` با `createImageBitmap` EXIF-aware و نردبان WebP/JPEG، قفل `clampCropOffset`، لیسنر `wheel` با `{ passive: false }`، تفکیک `loadError`/`submitError` و مسدودسازی در حالت فقط‌خواندنی حفظ شوند.
- **تست رگرسیون:** `scripts/test-ui-regressions.ts` (تطبیق `AvatarCropModal` در دو مسیر، `clampCropOffset` در pan/geometry/wheel/slider، `passive: false` و `loadError`/`submitError`) با `0` یافته در `Habino LoopGuard`.

### `FEAT-PROMPT20-BANKS-MINIMAL-LOOPGUARD-01` — بازطراحی لیستی/مینیمال صندوق و بانک و ارتقای `Habino LoopGuard` (Audits #11–#13)
- **ریشه دقیق:** بخش صندوق و بانک با کارت‌های بزرگ/سنگین و کلاس‌های قدیمی ناهماهنگ بود و اسکنر `Habino LoopGuard` فاقد تشخیص انحراف توکن‌های مینیمال، `confirm()`/`createPortal` خام و حذف مخرب بدون دیالوگ تأیید بود؛ همچنین `AssistantTrainingDocModal.tsx` دو `confirm()` بومی، `PayrollStudio.tsx` حذف پرسنل بدون تأیید و `ai-engineering-loop/tsconfig.json` فایل‌های JSX یتیم داشت.
- **فایل‌ها و قید ممنوعه:** `src/components/Banks.tsx`، `src/components/common/BankLogo.tsx`، `src/index.css`، `src/components/AssistantTrainingDocModal.tsx`، `src/components/PayrollStudio.tsx`، `ai-engineering-loop/src/uiAudits.ts`، `ai-engineering-loop/src/test.ts`، `ai-engineering-loop/tsconfig.json` — نمای پیش‌فرض لیستی فشرده (`data-banks-view="list"`) با سوییچ کارتی فشرده، مرتب‌سازی، نوار خلاصه تک‌سطحی و تمام سلکتورهای تست کارتکس (`#banks-module .habino-bank-card` و `.bank-card-action`) و `box-shadow: none` حفظ شوند.
- **تست رگرسیون:** `scripts/test-ui-regressions.ts`، `npm --prefix ai-engineering-loop test`، `npx tsc --noEmit -p ai-engineering-loop/tsconfig.json`، `scan-ui` (`0` یافته روی `Banks`/`AvatarCropModal`/`BankLogo`/`index.css` و `0` `ui-unconfirmed-destructive-delete` در کل مخزن) و `npm run test:security` (78/78).

### `BUG-LOAN-CLIENT-LEDGER-01` — ناپدیدشدن وام و تسهیلات از حساب تفصیلی طرف‌حساب و خطای قسط وام ۰٪
- **ریشه دقیق:** کدهای معین وام (`10404`، `20503`، `40501`) در `CLIENT_CONTROL_ACCOUNT_CODES` نبودند و `getTransactionPartyBalanceDelta` برای تراکنش‌های وام صفر برمی‌گرداند؛ بنابراین کنار فاکتور فروش، وام در کارت حساب تفصیلی/مانده طرف‌حساب/تراز دفتر کل دیده نمی‌شد و پرداخت قسط وام بدون سود (۰٪) آرتیکل صفر می‌ساخت و خطای invariant می‌داد.
- **فایل‌ها و قید ممنوعه:** `src/lib/clientLedger.ts`، `src/lib/transactionAccounting.ts`، `src/components/Transactions.tsx`، `src/components/ClientStatementModal.tsx`، `src/lib/supabaseSyncEngine.ts`، `src/lib/atomicTransactionWrapper.ts` — هرگز `10404`/`20503`/`40501` را از `CLIENT_CONTROL_ACCOUNT_CODES` حذف نکنید، آرتیکل بهره صفر نسازید و در `reconcileLedgerAndOpeningBalances` از کل مجموعه کنترل اشخاص استفاده کنید.
- **تست رگرسیون:** Phase 17 در `scripts/test-core-accounting-regressions.ts` (`npm run test:core-accounting`، `npm run test:tenant-isolation`، `npm run test:fault-engine`، `npm run test:ui-regressions` و `npm run test:security` — همگی موفق).
