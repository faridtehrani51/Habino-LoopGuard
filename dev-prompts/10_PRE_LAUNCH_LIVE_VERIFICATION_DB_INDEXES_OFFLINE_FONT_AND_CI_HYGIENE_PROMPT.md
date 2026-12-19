# پرامپت شماره ۱۰ — دروازه نهایی پیش‌عرضه V1.1: راستی‌آزمایی زنده Staging/DB، ایندکس‌های `tenant_id`، فونت آفلاین و بهداشت مخزن

> **وضعیت اجرای واقعی در مخزن:** اسکن اسرار، بهداشت فایل، ایندکس‌های ایستا، مایگریشن ۳۰ دقیقه‌ای و فونت محلی فعال شدند؛ تست‌های Live Postgres/Staging، بازیابی بکاپ واقعی و بازبینی سه نقش روی Staging در پرامپت تجمیع ۱۴ باقی مانده‌اند.

> **مخاطب:** تیم توسعه و معمار نرم‌افزار هابینو  
> **پیش‌نیاز:** تکمیل و ثبت پرامپت‌های `08` (`BUG-PROMPT08-ROLE-CASHIER-PROFILE-01`) و `09` (`BUG-PROMPT09-QA-EDGECASES-AND-HARDENING-01`) در `/RESOLVED_ISSUES_LEDGER.md`.  
> **دامنه مجاز (Strict V1.1 Scope):** **هیچ** تغییر رفتاری در هسته حسابداری دوبل، فرمول‌های مالی، حقوق و دستمزد، اقساط، چک یا ماژول‌های موج دوم (`BOM/WIP`، دولتی، `ESP32`، رستوران/داروخانه/کافه) مجاز نیست. این پرامپت صرفاً روی **بستن شکاف‌های زنده Staging/CI، ایندکس‌های دیتابیس، لود آفلاین فونت، کاهش ریسک افشای کلید و بهداشت مخزن** تمرکز دارد.

---

## اولویت P0 — امنیت زنده، چرخش کلید و مسدودسازی همیشگی فایل‌های حساس

1. **ممنوعیت دائمی فایل‌های متفرقه و دارای کلید در گیت:**
   - هرگز فایل‌های زیر را دوباره به مخزن/اسنپ‌شات اضافه نکنید:
     - `github.copilot-chat-*.vsix` و هر `*.vsix`
     - `habino-accounting.code-workspace`
     - `update_*.py`
     - `supabase_logs*.json` و `supabase/.temp/`
     - هر اسکریپت موقت `scripts/*.mjs` حاوی JWT یا URL ثابت پروژه
   - یک چک **pre-commit / CI secret scan** (یا اسکریپت سبک مبتنی بر `SEC-P0-SECRETS-01` + `gitleaks` در GitHub Actions) فعال کنید که پیش از هر Push/PR الگوهای `eyJhbGciOi`، `sb_secret_`، `sk-proj-`، `sk-or-`، `AIzaSy`، `ghp_`، `postgres://` را مسدود کند.

2. **اتصال واقعی متغیرها از Secret Manager (بدون `.env` محلی در کد/CI):**
   - پس از چرخش نهایی کلیدهای `SUPABASE_SERVICE_ROLE_KEY`، `GEMINI_API_KEY`، `OPENAI_API_KEY` و `OMNIRUTE_API_KEY` در پنل‌های مربوطه:
     - متغیرها را فقط در Secret Manager محیط استقرار و GitHub Actions Secrets قرار دهید.
     - سلامت `/api/health`، ورود کاربران عادی، همگام‌سازی ابری و رد شدن کلیدهای قدیمی را تأیید و در گزارش تحویل (بدون چاپ هیچ مقداری از کلیدها) ثبت کنید.

---

## اولویت P1 — بازپخش زنده Postgres، ایندکس‌های `tenant_id` و تست منفی JWT روی Staging

3. **رفع ۱۳ هشدار ایندکس `tenant_id` در `npm run test:schema-drift`:**
   - یک مایگریشن **افزایشی و idempotent** جدید (مثلاً `supabase/migrations/20261220_missing_tenant_id_indexes.sql`) ایجاد کنید که فقط `CREATE INDEX IF NOT EXISTS` (با بررسی وجود جدول/ستون در بلوک `DO $$`) روی این ۱۳ جدول اضافه کند:
     1. `company_settings`
     2. `clients`
     3. `bank_accounts`
     4. `inventory_items`
     5. `projects`
     6. `installments`
     7. `licenses`
     8. `backups`
     9. `platform_licenses`
     10. `support_messages`
     11. `support_conversation_reads`
     12. `equity_company_profiles`
     13. `warehouse_inventory_operations`
   - **معیار قبولی:** خروجی `npm run test:schema-drift` باید `0 errors` و `0 warnings` باشد و `40+` جدول دارای RLS تأیید شوند.

4. **اجرای زنده Replay مایگریشن‌ها روی دیتابیس خالی Postgres:**
   - روی یک دیتابیس موقت/خالی Staging، متغیر `DATABASE_URL` یا `SUPABASE_DB_URL` را تنظیم و `npm run test:schema-drift` را با `psql` اجرا کنید.
   - تمام خطاهای احتمالی ترتیب اجرا (`IF EXISTS` / وابستگی FK / تفاوت `public.`) را بدون دستکاری مایگریشن‌های قدیمی ثبت‌شده، با مایگریشن تکمیلی امن برطرف کنید.

5. **اجرای زنده تست‌های منفی JWT نقش‌ها و ایزولاسیون مستأجر B در برابر A:**
   - روی محیط Staging با داده‌های آزمایشی ایزوله، متغیرهای زیر را در محیط CI/shell ست کنید و `npm run test:api-negative-rbac` را اجرا کنید:
     - `TEST_API_BASE_URL`
     - `TEST_TENANT_A_ID` و `TEST_TENANT_B_ID`
     - `TEST_JWT_CASHIER`، `TEST_JWT_INVENTORY`، `TEST_JWT_AUDITOR`، `TEST_JWT_SUPPORT` (بدون رضایت‌نامه فعال)، `TEST_JWT_TENANT_B`
   - **معیار قبولی:** تمام ۶ پروب credentialed باید HTTP `401`/`403` بگیرند و هیچ سطر/اطلاعاتی از مستأجر A به B نشت نکند.
   - پیش‌بررسی `Bearer` ۴۰۱ ابتدای `handleFactoryResetPurge` و `PATCH /api/auth/tenant-role-permissions` در `server.ts` را به هیچ وجه حذف نکنید.

---

## اولویت P2 — فونت آفلاین PWA، بازنگری UI/Print و پاکسازی هشدارهای بیلد

6. **باندل محلی فونت `Vazirmatn` برای پایداری آفلاین و چاپ PDF:**
   - در حال حاضر `index.html` فونت `Vazirmatn` را فقط از CDN گوگل می‌خواند و در تست آفلاین/محیط محدود `hasVazirmatn: false` گزارش می‌شود.
   - وزن‌های ضروری (`400`, `500`, `700`, `900`) را به‌صورت `woff2` محلی (`public/fonts/` یا `@fontsource/vazirmatn`) اضافه کنید تا PWA، محیط آفلاین و خروجی `page.pdf()` همیشه با فونت فارسی یکسان رندر شوند.
   - **معیار قبولی:** در `npm run test:browser-e2e` مقدار `Vazirmatn loaded: true` گزارش شود و PNGهای `artifacts/qa-print/invoice-{a4,a5_portrait,thermal_80}.png` را بررسی چشمی کنید.

7. **بهینه‌سازی سبک هشدارهای بیلد Vite (اختیاری — بدون ریسک):**
   - هشدار `[INEFFECTIVE_DYNAMIC_IMPORT]` مربوط به `src/lib/systemAuditService.ts` و `src/lib/supabaseSyncEngine.ts` را در صورت امکان تمیز کنید و از نبود رگرسیون در تست‌ها مطمئن شوید.
   - از تقسیم‌بندی تهاجمی چانک‌ها که ترتیب بارگذاری یا Service Worker PWA را به هم می‌زند پرهیز کنید.

8. **بازبینی نهایی ۳ نقش واقعی روی محیط Staging:**
   - (۱) **سوپرادمین خارج از جلسه مشاهده:** عدم دسترسی به داده مالی و تنظیمات مستأجران و غیرفعال بودن اعلان‌های مستأجر.
   - (۲) **پشتیبان در پنجره ۳۰ دقیقه‌ای فقط‌خواندنی:** عدم امکان ثبت/ویرایش/صف آفلاین.
   - (۳) **مالک و صندوقدار مستأجر مستقل:** بررسی نهایی لود داشبورد، فروش امروز من، فاکتور سریع، تسویه، چاپ حرارتی/A4/A5 و پروفایل کاربر.

---

## قیدهای غیرقابل‌نقض و خروجی مورد انتظار

- از ویرایش یا تضعیف تست‌های `Axe`، سرریز افقی موبایل، `test:api-negative-rbac`، `test:schema-drift` یا قفل‌های هسته در `RESOLVED_ISSUES_LEDGER.md` اکیداً خودداری کنید.
- **چرخه تأیید اجباری پیش از تحویل:**
```bash
npm run typecheck
npm run lint
npm run build
npm run verify:release
```
- **قالب گزارش تحویل تیم توسعه:**
  - وضعیت دقیق هر بند (بسته در Staging / باقی‌مانده) — **بدون چاپ هیچ کلید یا URL دارای رمز**.
  - خروجی واقعی `test:schema-drift` (با `DATABASE_URL`)، `test:api-negative-rbac` (با `TEST_JWT_*`) و `verify:release`.
  - لینک یا خلاصه ثبت باگ‌های احتمالی رفع‌شده در `/RESOLVED_ISSUES_LEDGER.md`.
