# دفتر ثبت باگ‌های حل‌شده و قیدهای ضدبازگشت هابینو (`/RESOLVED_ISSUES_LEDGER.md`)

> **هدف:** جلوگیری از دوباره‌کاری و بازگشت باگ‌ها در سشن‌های موازی ایجنت‌ها.  
> **قانون ثبت:** هر مورد فقط پس از رفع قطعی و داشتن تست رگرسیون خودکار در `npm run verify:release` در ۴ تا ۵ خط کوتاه ثبت می‌شود.

---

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

### `BUG-INV-FAC-01` — ناپایداری ورود اعداد فاکتور و تراکم انتخابگر/فرم در موبایل
- **ریشه دقیق:** فیلدهای عددی HTML و چیدمان متراکم ردیف‌ها، پیش‌نویس تایپ و نام قلم انبار را در دسترس نگه نمی‌داشتند.
- **فایل‌ها و قید ممنوعه:** `src/components/Invoices.tsx` — ورودی عددی از نوع `number` و نمایش کد داخلی در فهرست کالا ممنوع؛ منطق اتمیک و محاسبات هسته و ساختار `Invoice`/`InvoiceItem` تغییر نکنند.
- **تست رگرسیون:** `scripts/test-core-accounting-regressions.ts` (Phase 8 — `npm run test:core-accounting`; تأییدشده در `npm run verify:release`).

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
