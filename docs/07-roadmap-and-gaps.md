# مرز نسخه ۱.۱، موج دوم و شکاف‌های واقعی کد (`docs/07-roadmap-and-gaps.md`)

> این سند بدون پیش‌داوری، وضعیت واقعی هر قابلیت را بر اساس سورس‌کد موجود در سه دسته **«موجود در کد»**، **«ناقص / دارای شکاف»** و **«موکول‌شده به موج دوم»** تفکیک می‌کند.

---

## ۱. ماتریس تطبیق وضعیت واقعی نسخه ۱.۱

| حوزه / قابلیت | وضعیت واقعی | شواهد در سورس‌کد | شکاف یا اقدام موردنیاز |
|---|---|---|---|
| پشته وب و سرور | موجود در کد | `React 19.3.1` + `Vite 8.3.4` + `Express 4.21.2` (`server.ts`) + `Supabase` | در مستندات محصولی به‌جای `Next.js` باید `React+Vite+Express` ثبت شود |
| نسخه بسته (`package.json`) | هم‌تراز شده | `package.json` دارای `"version": "2.0.0"` است | هماهنگی برچسب انتشار گیت با `v1.1.0-rc1` در زمان تگ |
| حسابداری دوبل و تراز اتمیک | موجود در کد | `20261202_fix_invoice_atomic_balance_rule.sql`، `NUMERIC(18,2)` (صفر `FLOAT`) | اجرای `Live PostgreSQL replay` روی دیتابیس خالی |
| کدینگ حساب‌ها (`CoA`) | ناقص / دارای شکاف | `src/lib/chartOfAccountsData.ts` (گروه‌های ۱–۹) در برابر `Ledger.tsx` (کد ۵رقمی معین) | یکسان‌سازی شماره‌گذاری و افزودن `account_key` (فاز ۲ پرامپت ۱۲) |
| حقوق و دستمزد و فایل بیمه `SSO` | موجود (ارسال برخط تأییدنشده) | `src/lib/payrollEngine.ts`، `src/lib/ssoDbfEngine.ts` | هیچ مسیر `/api/sso/*` برای ارسال مستقیم به سرور بیمه در `server.ts` وجود ندارد |
| اقساط و وام مستقل | موجود در کد | `20261216_independent_loan_contracts.sql`، `loanScheduleEngine.ts`، `atomicTransactionWrapper.ts` | — |
| چندانباری و درخت کالا | موجود (رابط `POS` ساده) | `20261217_inventory_warehouses_and_document_notes.sql`، `SearchableInventorySelect.tsx` | نبود گرید تصویری `POS`، مجازی‌سازی لیست بزرگ ۱۰٬۰۰۰ کالا و پرش الفبایی (فاز ۲ پرامپت ۱۲) |
| کاربران سازمانی و `RBAC` | موجود در کد | `20261218_owner_approved_rbac.sql` (`FORCE RLS`)، مسیرهای `/api/auth/tenant-users/*` | — |
| قانون دسترسی ۳۰ دقیقه‌ای فقط‌خواندنی | **بسته و تأیید شده** | `20261223_support_access_30_minutes.sql` + `server.ts` + `test:security` | تأیید نهایی روی `Live Staging` پس از تامین متغیرهای محیطی |
| لاگ ممیزی (`Audit Log v2`) | **موجود در کد** | `20261224_audit_log_v2.sql` + `test:schema-drift` | مستندسازی سیاست retention در محیط عملیاتی |
| ایندکس‌های `tenant_id` | **موجود در کد** | `20261220_missing_tenant_id_indexes.sql` (`71` مایگریشن، `52` جدول با RLS در `test:schema-drift`) | اجرای replay زنده PostgreSQL پس از تامین `DATABASE_URL` |
| مالی داخلی هابینو و وب‌هوک درگاه | ناقص / دارای شکاف | پاک‌سازی رشته `whsec_` انجام شده؛ نبود `Habino-as-a-Tenant`، `commission_ledger` و وب‌هوک `HMAC` زنده | منوط به امضای قرارداد و دریافت اعتبارنامه واقعی (فاز ۳ پرامپت ۱۲ / `V1.2`) |
| قفل اضطراری و حالت حریم خصوصی | **موجود در کد** | `Alt+L`/`Alt+H`، قفل PIN کوتاه و `EmergencyLockPinCard.tsx` (پرامپت‌های ۱۲ و ۱۷) | — |
| تنظیمات من، TOTP واقعی، Skeleton UI، آواتار و بازطراحی بانک | **تکمیل و پاک‌سازی شده** | پرامپت‌های `08`، `09`، `17`، `18`، `19` و `20` در `RESOLVED_ISSUES_LEDGER.md` و `roadmapEngine.ts` (`m-fut-208..213`) | — |
| معماری Hub & Spoke مالی و CRM خصوصی | **فعال (بخش جزئی باقی)** | `LedgerHubView`/`LedgerSubpageHeader` (۷۰٪ — پرامپت ۱۵) و `20270101`/`20270102` + `CrmMemberPicker` (۸۰٪ — پرامپت ۱۶) | تفکیک فیزیکی زیرکامپوننت‌های `Ledger.tsx` و پاک‌سازی ۱۰۵ خط کلاس قدیمی `TenantCrm.tsx` |
| صفحه «اخبار و بازار» (تفکیک `RSS`/نرخ) | ناموجود در `server.ts` | پرامپت‌های ۱۱ و ۱۳ برای فاز `v1.1.5` | نیازمند تثبیت پایلوت پیش از اجرا |
| فونت محلی `Vazirmatn` | ایمپورت‌شده در کد | `@fontsource/vazirmatn` در `package.json` و `src/main.tsx` ایمپورت شده است | تأیید وضعیت `document.fonts` در خروجی نهایی `Playwright` |
| آزمون‌های `Live Staging` (`RLS/JWT`) | **مسدود محیطی** | نبود `DATABASE_URL`، `SUPABASE_DB_URL`، `TEST_API_BASE_URL` و `TEST_JWT_*` در `.env` | اجرا در محیط `Staging` واقعی پیش از انتشار |
| ممیزی `Habino LoopGuard` (`scan-ui`) | **فعال (Audits #11–#13)** | `0` یافته روی `Banks`/`AvatarCropModal`/`BankLogo`/`index.css` و `0` حذف بدون تأیید در کل مخزن | اصلاح تدریجی هشدارهای باقی‌مانده توکن‌های تم و ۱۰ پنجره قدیمی در موج‌های بعدی |

---

## ۲. اقلام موکول‌شده به موج دوم (`Wave 2`)

بر اساس بررسی فایل‌های `src/lib/roadmapEngine.ts` (شامل شناسه‌های `m-fut-attendance-pwa`، `m-fut-202` و `m-fut-203`)، `HABINO_KNOWLEDGE_BASE.md` و نبود جداول/مسیرهای اجرایی در `supabase/migrations/` و `server.ts`، موارد زیر **در نسخه ۱.۱ پیاده‌سازی نشده‌اند** و در محدوده موج دوم قرار دارند:

- **ماژول‌های تخصصی اصناف:** داروخانه، رستوران، نانوایی و قنادی (`m-fut-203` در `src/lib/roadmapEngine.ts`)
- **تولید و بهای تمام‌شده پیشرفته (`BOM` / `WIP` / سربار):** (`m-fut-202` در `src/lib/roadmapEngine.ts`)
- **سخت‌افزار حضوروغیاب `ESP32`:** در `HABINO_KNOWLEDGE_BASE.md` صریحاً به آینده موکول شده است
- **کیوسک `PWA` حضوروغیاب و جدول `attendance_events`:** شناسه `m-fut-attendance-pwa` در `src/lib/roadmapEngine.ts` ثبت شده است؛ تا فریز پایلوت RC1 مسدود است
- **حسابداری دولتی:** در کدها و مایگریشن‌های فعلی وجود ندارد (`«موکول‌شده به موج دوم»`)
- **صفحه کنترل سایرافلو (`SiraFlow Control Plane`):** کتابخانه‌های `src/lib/siraflowOrchestrator.ts` و `src/lib/siraflowStore.tsx` (تحلیل `RFP`، مناقصه کور و پیش‌نویس قرارداد هوشمند) در مخزن وجود دارند، اما صفحه کنترل عملیاتی مجزای `SiraFlow` با قفل‌های ۳۰ دقیقه‌ای دیتابیسی روی مستأجران تأیید نشده است

---

## ۳. جمع‌بندی ریسک‌های کلیدی پیش از عرضه (به‌روزشده ۱۴۰۵/۱۰/۰۲)

1. **عدم اثبات `Live RLS` / بازپخش مایگریشن‌ها:** محیط فعلی فاقد `DATABASE_URL` و `TEST_JWT_*` است (تنها مانع پرامپت `10`).
2. **فازهای آینده قراردادی و پایلوت:** `Habino-as-a-Tenant`/وب‌هوک `HMAC` (`V1.2`)، `account_key`/کاتالوگ ۱۰٬۰۰۰ کالا و اخبار/نرخ بازار (`v1.1.5`) و کیوسک حضوروغیاب (`v1.1.6`).
3. **باقیمانده کوچک معماری و تم:** تفکیک فیزیکی زیربخش‌های `Ledger.tsx` (پرامپت ۱۵)، پاک‌سازی کلاس‌های قدیمی `TenantCrm.tsx` (پرامپت ۱۶) و موج‌های بعدی هم‌راستاسازی توکن‌های `--habino-*` کشف‌شده توسط `Habino LoopGuard`.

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
