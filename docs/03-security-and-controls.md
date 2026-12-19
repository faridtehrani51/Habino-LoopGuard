# امنیت، کنترل‌های داخلی و `Audit Log` (`docs/03-security-and-controls.md`)

> این سند کنترل‌های امنیتی واقعی، مدل تهدید، وضعیت قوانین ۳۰ دقیقه‌ای، `HMAC` / `Idempotency`، لاگ ممیزی و هشدارهای `P0` مشاهده‌شده در سورس‌کد را ثبت می‌کند. **هیچ مقدار واقعی از کلیدها، توکن‌ها یا فایل‌های `.env` در این سند درج نشده است.**

---

## ۱. مدل تهدید و مرزهای اعتماد

1. **مرز کلاینت در برابر سرور:** مرورگر صرفاً کلید عمومی `Supabase` (`anon`) و نشست `JWT` کاربر را دارد. عملیات مدیریتی، تغییر مجوزها، ریست فکتوری، صدور لایسنس و همگام‌سازی حساس از `server.ts` عبور می‌کنند.
2. **مرز مستأجر در برابر مستأجر (`A vs B`):** هر درخواست مستأجری باید به `tenant_id` موجود در `app_metadata` و سیاست‌های `RLS` مقید باشد.
3. **مرز اپراتور پلتفرم در برابر دفاتر مالی مستأجر:** اپراتورهای `super_admin` / `hubino_support` بدون رضایت فعال مالک نباید به داده‌های مالی مستأجر دسترسی نوشتنی داشته باشند.
4. **مرز حسابداری خود پلتفرم (ممنوعیت مداخله دستی):** طبق قواعد محصول، صدور لایسنس/تخفیف نباید به‌صورت دستی توسط افراد حتی سوپرادمین انجام شود — وضعیت واقعی این کنترل در بخش ۶ ثبت شده است.

---

## ۲. استفاده سمت سرور از `SUPABASE_SERVICE_ROLE_KEY`

جست‌وجوی `SUPABASE_SERVICE_ROLE_KEY` در `server.ts` و `src/`:
- در `src/` **هیچ ارجاعی** به `SUPABASE_SERVICE_ROLE_KEY` یافت نشد.
- در `server.ts` تنها در ۳ نقطه دیده می‌شود:
  - خط `233`: خواندن `process.env.SUPABASE_SERVICE_ROLE_KEY` در سمت سرور و ساخت کلاینت سرویس
  - خط `2457`: استفاده از `process.env.SUPABASE_SERVICE_ROLE_KEY || ctx.serviceKey`
  - خط `2575`: بازگرداندن کد خطای غیرحساس `'SUPABASE_SERVICE_ROLE_KEY_OR_RPC_UNAVAILABLE'` (بدون افشای مقدار)
- وضعیت کلید واقعی و چرخش آن در کنسول `Supabase` / `Secret Manager`: خارج از مخزن است (`«تأییدنشده / نیازمند بررسی»`).

---

## ۳. وضعیت قاعده دسترسی ۳۰ دقیقه‌ای فقط‌خواندنی

- **مکانیزم موجود:**
  - مسیر `POST /api/support/access-consent` در `server.ts` (خط `4533`) تنها به `user.app_metadata?.role === 'tenant_owner'` با تطابق `tenant_id` اجازه تغییر رضایت می‌دهد.
  - تابع `public.rpc_sync_support_access_consent` (`supabase/migrations/20261208_support_access_consent_sync.sql`) فقط برای `service_role` مجاز است (`REVOKE ALL ... FROM PUBLIC, anon, authenticated`)، از تغییر قدیمی (`stale consent update`) جلوگیری می‌کند و برای رضایت فعال نیاز به `p_support_access_granted_until` غیرتهی دارد.
- **شکاف‌های واقعی مشاهده‌شده در کد:**
  1. در `server.ts` حدود خط `4567` شرط مدت رضایت به‌شکل `(Math.abs(durationMinutes - 30) > 1 && Math.abs(durationMinutes - 1440) > 1)` نوشته شده است؛ یعنی علاوه بر **۳۰ دقیقه**، بازه **۲۴ ساعته (`1440` دقیقه)** نیز پذیرفته می‌شود.
  2. تابع دیتابیسی `rpc_sync_support_access_consent` قید `expires_at <= updated_at + INTERVAL '30 minutes'` را در سطح `PostgreSQL` اجبار نمی‌کند.
  3. توکن/نشست مشاهده فقط‌خواندنی با اجبار `READ ONLY` در سطح تراکنش `PostgreSQL` در کدهای بررسی‌شده دیده نشد (`«تأییدنشده / نیازمند بررسی»`).

---

## ۴. وضعیت `HMAC` وب‌هوک و `Idempotency`

- **Idempotency (پیاده‌سازی‌شده در لایه کلاینت/تراکنش):**
  - در `src/lib/atomicTransactionWrapper.ts` کلیدهای یکتاسازی عملیات مالی شامل `loanInstallmentPaymentKey`، `loanEarlySettlementKey`، پیشوند `LATE-PEN-` و `installmentPaymentId` پیاده‌سازی شده‌اند (مرتبط با `src/components/Installments.tsx`).
  - در لایه `server.ts` مکانیزم عمومی `Idempotency-Key` هدرمحور برای تمام `POST /api/*`ها مشاهده نشد (`«تأییدنشده / نیازمند بررسی»`).
- **وب‌هوک‌های امضاشده `HMAC`:**
  - در `server.ts` **هیچ مسیر زنده وب‌هوک پرداخت امضاشده با `HMAC`** (برای کافه‌بازار یا درگاه بانکی) یافت نشد. فقط مسیر `POST /api/bazaar/verify-edge` (خط `6465`) وجود دارد.
  - منطق کامل‌تر وب‌هوک کافه‌بازار در کتابخانه `src/lib/bazaarLedgerWebhookEngine.ts` موجود است، اما به مسیر زنده `Express` متصل نشده است.
  - **هشدار داده آزمایشی:** در فایل `src/components/AutomatedAcceptanceSuite.tsx` (حدود خط `648`) یک رشته تست ثابت با پیشوند `whsec_` برای محاسبه نمونه `calculateWebhookHmacSignature` داخل آزمون پذیرش سمت کلاینت قرار دارد (مقدار واقعی آن عمداً در این مستند درج نمی‌شود). این مقدار مربوط به کلید تولیدی سرور نیست، اما از نظر بهداشت کد و جلوگیری از هشدار اسکنرها بهتر است به متغیر/تولید تصادفی در محیط تست منتقل شود.

---

## ۵. وضعیت `Audit Log` (`system_audit_events`)

- **نقاط قوت موجود در دیتابیس (`supabase/migrations/20261025_system_audit_events.sql`):**
  - جدول `public.system_audit_events` به‌صورت **فقط‌افزودنی (`append-only`)** طراحی شده و مجوز `UPDATE` و `DELETE` از `authenticated` و حتی `service_role` سلب (`REVOKE`) شده است.
  - مسیرهای `POST /api/system-audit/events` (`server.ts:5459`) و `GET /api/system-audit/events` (`server.ts:5538`) وجود دارند.
- **شکاف‌های نسخه `Audit Log v2`:**
  - در مدل `SystemAuditEvent` (`src/lib/systemAuditService.ts`) فیلدهای `ip`، `user_agent`، `request_id`، `ticket_id`، `changes` (مقایسه `before`/`after`) و `summary_fa` هنوز وجود ندارند.
  - قید `CHECK (action ~ '^[A-Z0-9_]{1,64}$')` روی ستون `action` قرار دارد که نام‌گذاری‌های نقطه‌دار و حروف کوچک (مانند `support.access.grant`) را نمی‌پذیرد.

---

## ۶. سیاست‌های امنیتی انتشار و هشدارهای `P0` / پرریسک

| شناسه / مورد | مسیر فایل | شرح ریسک واقعی | سطح ریسک |
|---|---|---|---|
| صدور دستی لایسنس و افزونه | `server.ts:4824` (`POST /api/admin/licenses/issue`) و `server.ts:4873` (`POST /api/admin/licenses/issue-addon`) | هر دو مسیر همچنان به `adminTier`های `founder` و `billing` اجازه صدور مستقیم لایسنس/افزونه می‌دهند؛ جداسازی کامل از جریان وب‌هوک درگاه و نبود `Habino-as-a-Tenant` هنوز تکمیل نشده است | بالا (`P0` در کنترل مالی داخلی) |
| پذیرش بازه ۲۴ ساعته رضایت پشتیبانی | `server.ts:4567` و `supabase/migrations/20261208_support_access_consent_sync.sql` | علاوه بر ۳۰ دقیقه، بازه `1440` دقیقه‌ای نیز در `server.ts` مجاز است و دیتابیس سقف ۳۰ دقیقه را اجبار نمی‌کند | بالا |
| قفل اضطراری و حالت حریم خصوصی | ناموجود در `src/` | میان‌برهای `Alt+L`، `Alt+H` و `privacyMode` در سورس‌کد پیاده‌سازی نشده‌اند | متوسط / شکاف محصول |
| رشته تست ثابت شبیه کلید وب‌هوک | `src/components/AutomatedAcceptanceSuite.tsx:648` | نام متغیر/آرگومان کلید امضای نمونه در سوئیت پذیرش (دارای مقدار ثابت تستی با پیشوند `whsec_`) | کم تا متوسط (بهداشت مخزن) |
| نبود آزمون `Live RLS / JWT` | `scripts/test-api-negative-rbac.ts` و `scripts/test-migrations-and-schema-drift.ts` | در محیط فاقد `DATABASE_URL` و `TEST_JWT_*` اثبات زنده ایزولاسیون مستأجر `A vs B` ممکن نیست | بالا (`P0` پیش از انتشار عمومی) |

---

## ۷. وضعیت `Live` اسکن رازها در مخزن

در بررسی‌های استاتیک پیشین و این مستندسازی، هیچ کلید واقعی `SUPABASE_SERVICE_ROLE_KEY` در کدهای `src/`، `server.ts`، `scripts/`، `supabase/` یا `.github/` مشاهده نشد. تنها مورد دارای پیشوند شبیه راز، رشته آزمایشی ذکرشده در `src/components/AutomatedAcceptanceSuite.tsx:648` است.

---

### منابع بررسی‌شده
- `server.ts` (خطوط `233`، `2457`، `2575`، `4533–4575`، `4824–4890`، `5459`، `5538`، `6465`)
- `supabase/migrations/20261025_system_audit_events.sql`
- `supabase/migrations/20261208_support_access_consent_sync.sql`
- `src/lib/systemAuditService.ts`
- `src/lib/atomicTransactionWrapper.ts`
- `src/lib/bazaarLedgerWebhookEngine.ts`
- `src/components/AutomatedAcceptanceSuite.tsx` (خطوط `642–658`)
