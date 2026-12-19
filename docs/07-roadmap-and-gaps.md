# مرز نسخه ۱.۱، موج دوم و شکاف‌های واقعی کد (`docs/07-roadmap-and-gaps.md`)

> این سند بدون پیش‌داوری، وضعیت واقعی هر قابلیت را بر اساس سورس‌کد موجود در سه دسته **«موجود در کد»**، **«ناقص / دارای شکاف»** و **«موکول‌شده به موج دوم»** تفکیک می‌کند.

---

## ۱. ماتریس تطبیق وضعیت واقعی نسخه ۱.۱

| حوزه / قابلیت | وضعیت واقعی | شواهد در سورس‌کد | شکاف یا اقدام موردنیاز |
|---|---|---|---|
| پشته وب و سرور | اختلاف با فرض اولیه | `React 19.3.1` + `Vite 8.3.4` + `Express 4.21.2` (`server.ts`) + `Supabase` | در مستندات محصولی به‌جای `Next.js` باید `React+Vite+Express` ثبت شود |
| نسخه بسته (`package.json`) | شکاف برچسب‌گذاری | `package.json` دارای `"version": "1.0.0"` است | هماهنگ‌سازی با هدف انتشار `v1.1.0-rc1` |
| حسابداری دوبل و تراز اتمیک | موجود در کد | `20261202_fix_invoice_atomic_balance_rule.sql`، `NUMERIC(18,2)` (صفر `FLOAT`) | اجرای `Live PostgreSQL replay` روی دیتابیس خالی |
| کدینگ حساب‌ها (`CoA`) | ناقص / دارای شکاف | `src/lib/chartOfAccountsData.ts` (گروه‌های ۱–۹) در برابر `Ledger.tsx` (کد ۵رقمی معین) | یکسان‌سازی شماره‌گذاری و افزودن `account_key` |
| حقوق و دستمزد و فایل بیمه `SSO` | موجود (ارسال برخط تأییدنشده) | `src/lib/payrollEngine.ts`، `src/lib/ssoDbfEngine.ts` | هیچ مسیر `/api/sso/*` برای ارسال مستقیم به سرور بیمه در `server.ts` وجود ندارد |
| اقساط و وام مستقل | موجود در کد | `20261216_independent_loan_contracts.sql`، `loanScheduleEngine.ts`، `atomicTransactionWrapper.ts` | — |
| چندانباری و درخت کالا | موجود (رابط `POS` ساده) | `20261217_inventory_warehouses_and_document_notes.sql`، `SearchableInventorySelect.tsx` | نبود گرید تصویری `POS`، مجازی‌سازی لیست بزرگ، پرش الفبایی و انتخاب چندتایی |
| کاربران سازمانی و `RBAC` | موجود در کد | `20261218_owner_approved_rbac.sql` (`FORCE RLS`)، مسیرهای `/api/auth/tenant-users/*` | — |
| قانون دسترسی ۳۰ دقیقه‌ای فقط‌خواندنی | ناقص / دارای شکاف | `server.ts:4567` اجازه `1440` دقیقه می‌دهد؛ `rpc_sync_support_access_consent` سقف `30m` را چک نمی‌کند | بستن بازه `24h` و اجبار `<= 30m` و `READ ONLY` در دیتابیس |
| لاگ ممیزی (`Audit Log v2`) | ناقص / دارای شکاف | `system_audit_events` `append-only` است (`20261025_system_audit_events.sql`) | نبود `ip`، `user_agent`، `request_id`، `ticket_id`، `changes`، `summary_fa` و قید `action` حروف بزرگ بدون نقطه |
| ایندکس‌های `tenant_id` | ناقص / دارای شکاف | هشدار ۱۳ جدول در `test-migrations-and-schema-drift.ts` (۱۲ جدول فاقد ایندکس صریح + `company_settings` با `UNIQUE`) | افزودن مایگریشن ایندکس‌گذاری |
| مالی داخلی هابینو و وب‌هوک درگاه | ناقص / دارای شکاف | `POST /api/admin/licenses/issue*` (`founder`/`billing`)، نبود `commission_ledger` و نبود مسیر `HMAC` زنده در `server.ts` | پیاده‌سازی `Habino-as-a-Tenant`، وب‌هوک امضاشده و حذف صدور دستی خارج از فرآیند مجاز |
| قفل اضطراری و حالت حریم خصوصی | ناموجود در کد | جست‌وجوی `Alt+L`، `Alt+H`، `privacyMode` بی‌نتیجه است | طراحی و پیاده‌سازی در فاز بعدی در صورت تصویب |
| صفحه «اخبار و بازار» (تفکیک `RSS`/نرخ) | ناموجود در `server.ts` | هیچ مسیر `rss_sources` یا آداپتور نرخ کش‌شده سمت سرور در `server.ts` دیده نشد | نیازمند پیاده‌سازی طبق پرامپت اختصاصی در پوشه `dev-prompts/` |
| فونت محلی `Vazirmatn` | ایمپورت‌شده در کد | `@fontsource/vazirmatn` در `package.json` و `src/main.tsx` ایمپورت شده است | تأیید وضعیت `document.fonts` در خروجی نهایی `Playwright` |
| آزمون‌های `Live Staging` (`RLS/JWT`) | تأییدنشده در محیط فعلی | نبود `DATABASE_URL`، `SUPABASE_DB_URL`، `TEST_API_BASE_URL` و توکن‌های نقش | اجرا در محیط `Staging` واقعی پیش از انتشار |

---

## ۲. اقلام موکول‌شده به موج دوم (`Wave 2`)

بر اساس بررسی فایل‌های `src/lib/roadmapEngine.ts` (شامل شناسه‌های `m-fut-attendance-pwa`، `m-fut-202` و `m-fut-203`)، `HABINO_KNOWLEDGE_BASE.md` و نبود جداول/مسیرهای اجرایی در `supabase/migrations/` و `server.ts`، موارد زیر **در نسخه ۱.۱ پیاده‌سازی نشده‌اند** و در محدوده موج دوم قرار دارند:

- **ماژول‌های تخصصی اصناف:** داروخانه، رستوران، نانوایی و قنادی (`m-fut-203` در `src/lib/roadmapEngine.ts`)
- **تولید و بهای تمام‌شده پیشرفته (`BOM` / `WIP` / سربار):** (`m-fut-202` در `src/lib/roadmapEngine.ts`)
- **سخت‌افزار حضوروغیاب `ESP32`:** در `HABINO_KNOWLEDGE_BASE.md` صریحاً به آینده موکول شده است
- **کیوسک `PWA` حضوروغیاب و جدول `attendance_events`:** شناسه `m-fut-attendance-pwa` در `src/lib/roadmapEngine.ts` ثبت شده است؛ جدول `attendance_events` در اسکیمای فعلی و مایگریشن‌ها وجود ندارد
- **حسابداری دولتی:** در کدها و مایگریشن‌های فعلی وجود ندارد (`«موکول‌شده به موج دوم»`)
- **صفحه کنترل سایرافلو (`SiraFlow Control Plane`):** کتابخانه‌های `src/lib/siraflowOrchestrator.ts` و `src/lib/siraflowStore.tsx` (تحلیل `RFP`، مناقصه کور و پیش‌نویس قرارداد هوشمند) در مخزن وجود دارند، اما صفحه کنترل عملیاتی مجزای `SiraFlow` با قفل‌های ۳۰ دقیقه‌ای دیتابیسی روی مستأجران تأیید نشده است

---

## ۳. جمع‌بندی ریسک‌های کلیدی پیش از عرضه

1. **عدم اثبات `Live RLS` / بازپخش مایگریشن‌ها:** محیط فعلی فاقد `DATABASE_URL` و `TEST_JWT_*` است.
2. **شکاف بازه ۲۴ ساعته در دسترسی پشتیبانی (`server.ts:4567`):** در تضاد با قاعده حداکثر ۳۰ دقیقه فقط‌خواندنی است.
3. **مسیرهای صدور مستقیم لایسنس (`server.ts:4824` و `4873`):** نبود `Habino-as-a-Tenant` و وب‌هوک `HMAC` زنده درگاه پرداخت.
4. **دوگانگی کدینگ حساب‌ها (`chartOfAccountsData.ts` در برابر `Ledger.tsx`):** نبود `account_key` یکتا.
5. **نبود فیلدهای `Audit Log v2` و ۱۲ ایندکس صریح `tenant_id`.**

---

### منابع بررسی‌شده
- `src/lib/roadmapEngine.ts` (بخش‌های `m-fut-attendance-pwa`، `m-fut-202`، `m-fut-203`)
- `src/lib/siraflowOrchestrator.ts`، `src/lib/siraflowStore.tsx`
- `src/lib/chartOfAccountsData.ts`، `src/components/Ledger.tsx`
- `src/components/SearchableInventorySelect.tsx`
- `src/main.tsx`، `package.json`
- `server.ts`
- `supabase/migrations/`
- `scripts/test-migrations-and-schema-drift.ts`
