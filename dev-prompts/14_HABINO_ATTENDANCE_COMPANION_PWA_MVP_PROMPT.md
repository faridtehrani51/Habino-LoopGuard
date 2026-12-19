# پرامپت شماره ۱۴ — افزونه مستقل «هابینو حضور» (`Habino Attendance Companion PWA` — MVP)

> **وضعیت اجرای واقعی در مخزن:** کد اجرایی حضور فعال نشده است؛ فقط رودمپ و مرزبندی مستندات موجود است. این پرامپت اکنون پرامپت تجمیع نهایی همه بخش‌های تکمیل‌نشده پرامپت‌های ۸ تا ۱۴ نیز هست.

> **زمان‌بندی و مجوز اجرا:** **فقط پس از فریز و پایداری پایلوت `v1.1.0-rc1`** (فاز `v1.1.6`، به‌صورت افزونه ماژولار مستقل `Add-on` پشت `SecurityGate`).  
> **پشته فنی واقعی:** `React + Vite (Standalone PWA) + Express (server.ts) + Supabase/PostgreSQL (RLS)`. **هیچ `Next.js` یا اپ نیتیو `Android/iOS` در این فاز ساخته نمی‌شود.**  
> **قانون طلایی جداسازی:** این اپ همراه **هیچ دسترسی مالی** ندارد و هیچ سندی به‌طور مستقیم در `accounting_entries`، `invoices`، `transactions` یا `payroll` ثبت نمی‌کند. صرفاً رویدادهای عملیاتی تردد (`attendance_events`) را جمع‌آوری می‌کند تا پس از **بازبینی و تأیید سرپرست/مالک** وارد پیش‌نویس حقوق (`src/lib/payrollEngine.ts`) شوند.

---

## ۱. دامنه و خط قرمزهای غیرقابل‌مذاکره

### در محدوده `MVP`
1. **اپ `PWA` مستقل و سبک** (مثلاً باندل/ساب‌روت مجزا مانند `attend.habino.ir` یا صفحه مستقل با `manifest` جدا) مناسب گوشی اندروید ارزان‌قیمت روی میز منشی یا گوشی سرپرست پروژه.
2. **دو حالت عملیاتی:**
   - **حالت میز منشی (ثبت فردی):** ورود/خروج با `PIN` اختصاصی یا اسکن `QR` چرخشی + **عکسبرداری اختیاری (`opt-in`)** فوق‌فشرده با دوربین گوشی.
   - **حالت سرپرست پروژه (ثبت گروهی):** انتخاب شعبه/پروژه و ثبت سریع ورود/خروج تیم با صف آفلاین برای کارگاه‌های بدون آنتن + **تأیید هویت سرپرست با سنسور اثر انگشت/بیومتریک گوشی (`WebAuthn` / `Platform Authenticator`) در صورت پشتیبانی مرورگر و دستگاه**، و در غیر این صورت استفاده از `PIN` و/یا **عکسبرداری ساده با دوربین**.
3. **اتصال صرفاً با توکن دستگاهی قابل‌ابطال:** هیچ `user JWT` یا نشست حسابداری روی گوشی کیوسک نگهداری نمی‌شود.
4. **صف آفلاین `IndexedDB` + همگام‌سازی `idempotent`** برای قطع و وصل اینترنت.
5. **مرور و تأیید در هابینو اصلی (سمت مالک/اداری)** پیش از انتقال به پیش‌نویس `src/lib/payrollEngine.ts`.

### قید فنی مهم درباره سنسور اثر انگشت گوشی (`WebAuthn`)
- مرورگر (`PWA`) **هرگز** به الگوی خام اثر انگشت دسترسی ندارد و روی **گوشی مشترک میز منشی (`desk_kiosk`)** نمی‌تواند تشخیص دهد کدام کارمند انگشت زده است (سیستم‌عامل فقط تأیید می‌کند یکی از اثرانگشت‌های قفل گوشی باز شده است).
- بنابراین در این `MVP`:
  - **سنسور اثر انگشت گوشی (`WebAuthn`)** فقط به‌صورت **اختیاری (`opt-in` در صورت پشتیبانی دستگاه)** برای **تأیید هویت مالک گوشی/سرپرست پروژه (`supervisor_batch`)** پیش از ارسال لیست تیم استفاده می‌شود.
  - **برای شناسایی فردبه‌فرد پرسنل روی گوشی مشترک (`desk_kiosk`) یا گوشی‌های فاقد سنسور اثر انگشت**، روش استاندارد و قطعی **`PIN` / `QR` چرخشی + عکسبرداری فشرده با دوربین** است (با ثبت صریح `auth_method`: `webauthn_photo` / `pin_photo` / `qr_photo` / `photo_only`).

### خارج از محدوده (ممنوع در این فاز)
- سخت‌افزار اختصاصی `ESP32`، حسگر اثرانگشت خارجی، تشخیص چهره بیومتریک سمت سرور، و قفل خودکار با دوربین.
- اتصال مستقیم به دفتر کل دوبل یا صدور خودکار فیش حقوقی بدون تأیید انسانی.
- ذخیره دائمی عکس یا موقعیت مکانی پیوسته (`background GPS tracking`).
- تغییر در کدهای تثبیت‌شده حسابداری، فاکتور، اقساط، چک یا ۲۰ باگ رفع‌شده نسخه ۱.۱.

---

## ۲. مدل داده و مایگریشن افزایشی (`supabase/migrations/20261222_attendance_companion_pwa.sql`)

همه جداول با `ENABLE ROW LEVEL SECURITY`، ایندکس `tenant_id` و سازگاری کامل با `RLS`:

1. **`public.attendance_devices` (دستگاه‌های جفت‌شده):**
   - `id UUID PK`, `tenant_id VARCHAR(100) NOT NULL`, `label TEXT NOT NULL` (مثلاً «میز منشی دفتر مرکزی» یا «سرپرست پروژه شمال»), `mode VARCHAR(20) CHECK (mode IN ('desk_kiosk', 'supervisor_batch'))`, `project_id UUID REFERENCES projects(id) ON DELETE SET NULL`, `token_hash TEXT UNIQUE NOT NULL` (**فقط هش `SHA-256` توکن؛ هرگز متن خام ذخیره نشود**), `status VARCHAR(20) CHECK (status IN ('active', 'revoked'))`, `paired_by UUID`, `last_seen_at TIMESTAMPTZ`, `revoked_at TIMESTAMPTZ`, `created_at TIMESTAMPTZ`.
2. **`public.attendance_employees` (فهرست حداقلی پرسنل مجاز برای دستگاه):**
   - نگاشت حداقلی از پرسنل مستأجر به این افزونه (نام نمایشی، کد پرسنلی، **`pin_hash`** نمک‌دار، وضعیت فعال/غیرفعال، شعبه/پروژه مجاز). **بدون اطلاعات حقوق، کد ملی یا حساب بانکی روی دستگاه!**
   - در صورت وجود جدول/ساختار پرسنل در سیستم حقوق، از کلید مرجع آن استفاده شود؛ در غیر این صورت بدون شکستن `payrollEngine.ts` یک کلید نگاشت `payroll_employee_ref` نگه داشته شود.
3. **`public.attendance_events` (رویدادهای تردد — `append-only` برای دستگاه):**
   - `id UUID PK`, `tenant_id VARCHAR(100) NOT NULL`, `device_id UUID REFERENCES attendance_devices(id)`, `employee_id UUID REFERENCES attendance_employees(id)`, `project_id UUID NULL`, `event_type VARCHAR(20) CHECK (event_type IN ('clock_in', 'clock_out', 'break_start', 'break_end'))`, `auth_method VARCHAR(30) CHECK (auth_method IN ('pin', 'qr', 'pin_photo', 'qr_photo', 'webauthn', 'webauthn_photo', 'photo_only')) DEFAULT 'pin'`, `idempotency_key VARCHAR(120) NOT NULL` (**قید `UNIQUE (tenant_id, idempotency_key)`**), `device_time TIMESTAMPTZ NOT NULL`, `server_received_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`, `clock_drift_seconds INT` (محاسبه‌شده در سرور: تفاوت `server_received_at` و `device_time` برای کشف دستکاری ساعت گوشی), `is_offline_sync BOOLEAN DEFAULT FALSE`, `recorded_by_mode VARCHAR(20)`, `photo_object_path TEXT NULL`, `photo_expires_at TIMESTAMPTZ NULL`, `review_status VARCHAR(20) CHECK (review_status IN ('pending', 'approved', 'rejected', 'flagged')) DEFAULT 'pending'`, `reviewed_by UUID NULL`, `reviewed_at TIMESTAMPTZ NULL`, `review_note TEXT NULL`.
4. **جدول خلاصه دوره برای انتقال کنترل‌شده به حقوق (`public.attendance_period_summaries`):**
   - نگهداری جمع روزها/ساعات/اضافه‌کاری/تأخیر تأییدشده برای یک بازه زمانی (شمسی) جهت تزریق اختیاری و دستی/تأییدشده به پیش‌نویس `payrollEngine.ts`.

### سیاست‌های امنیتی و `RLS`
- دستگاه جفت‌شده (`device token`) **هرگز** حق دسترسی مستقیم به جداول `Supabase` با `anon/authenticated` ندارد؛ صرفاً از مسیرهای کنترل‌شده `Express` (`server.ts`) عبور می‌کند و سرور با `token_hash` اعتبارسنجی کرده و تنها عملیات محدود همان `tenant_id` و همان `device_id` را انجام می‌دهد.
- ابطال دستگاه (`status = 'revoked'`) بلافاصله دسترسی بعدی آن را با HTTP `401/403` مسدود می‌کند.
- مدیریت دستگاه‌ها، `PIN`ها و بازبینی/تأیید ترددها در اپ اصلی هابینو **منحصراً** برای نقش `tenant_owner` یا نقش دارای مجوز `accounting:manage_payroll` (و در `Audit Log v2`) مجاز است.

---

## ۳. لایه سرور (`Express` در `server.ts`)

| مسیر | احراز هویت | کاربرد و کنترل امنیتی |
|---|---|---|
| `POST /api/attendance/devices/pair` | `tenant_owner` / `manage_payroll` | ساخت کد جفت‌سازی یک‌بارمصرف کوتاه‌عمر (مثلاً `10` دقیقه) |
| `POST /api/attendance/devices/activate` | کد جفت‌سازی معتبر | صدور یک‌باره `device_token` با آنتروپی بالا (ذخیره صرفاً `SHA-256` آن در DB) و برگرداندن فهرست حداقلی نام پرسنل فعال همان دستگاه |
| `POST /api/attendance/devices/:id/revoke` | `tenant_owner` / `manage_payroll` | ابطال فوری دستگاه + ثبت در `Audit Log v2` |
| `GET /api/attendance/device/roster` | `Bearer <device_token>` | دریافت صرفاً لیست حداقلی پرسنل فعال مجاز برای همان دستگاه (بدون حقوق/کد ملی/بانک/PIN) |
| `POST /api/attendance/events` | `Bearer <device_token>` | دریافت تکی یا دسته‌ای (`batch`) رویدادها با `idempotency_key`، اعتبارسنجی `pin_hash` یا `QR` چرخشی کوتاه‌عمر (مثلاً `TOTP`/`HMAC` ۳۰–۶۰ ثانیه‌ای)، محاسبه `clock_drift_seconds` و پرچم‌گذاری خودکار `flagged` در اختلاف ساعت غیرعادی (مثلاً `> 10` دقیقه در حالت آنلاین) |
| `POST /api/attendance/events/photo-upload` | `Bearer <device_token>` | آپلود اختیاری تصویر فوق‌فشرده (`<= 30KB` JPEG/WebP) با اعتبارسنجی MIME/سایز و تعیین `photo_expires_at` (مثلاً `30` تا `60` روز) + جاب پاک‌سازی دوره‌ای |
| `GET /api/attendance/review` | `tenant_owner` / `manage_payroll` | لیست ترددها، فیلتر `flagged`/`pending`/پروژه/بازه شمسی و نمایش وضعیت همگام‌سازی |
| `PATCH /api/attendance/events/:id/review` | `tenant_owner` / `manage_payroll` | تأیید/رد/اصلاح یادداشت‌دار رویداد تردد (بدون حذف فیزیکی) + ثبت در `Audit Log v2` |
| `POST /api/attendance/periods/export-to-payroll-draft` | `tenant_owner` / `manage_payroll` | تولید خلاصه فقط‌تأییدشده (`approved`) برای پیش‌نویس `payrollEngine.ts` (هیچ سند مالی/حسابداری صادر نمی‌کند!) |

- **Rate Limit:** محدودیت سخت نرخ درخواست روی `activate` و حدس `PIN` (قفل موقت دستگاه/کارمند پس از چند تلاش ناموفق پیاپی) جهت جلوگیری از `brute-force`.
- **ایزولاسیون کامل:** هیچ مسیری تحت `/api/attendance/*` اجازه خواندن یا نوشتن روی `invoices`، `clients`، `bank_accounts`، `accounting_entries` یا `loan_contracts` را ندارد.

---

## ۴. رابط کاربری دوگانه (`PWA` همراه + تب مدیریت در اپ اصلی)

### الف) اپ همراه سبک (`attendance-app/` یا روت ایزوله با `manifest` جدا)
- **قابل نصب روی اندروید ارزان‌قیمت (`Add to Home Screen`)**، `RTL` کامل، فونت محلی `Vazirmatn`، دکمه‌های بزرگ لمسی (`>= 48×48px`)، نمایش واضح وضعیت آنلاین/آفلاین و تعداد رکوردهای در صف ارسال.
- **صفحه جفت‌سازی:** ورود کد کوتاه‌مدت یا اسکن QR جفت‌سازی تولیدشده در اپ اصلی.
- **حالت میز منشی (`desk_kiosk`):** صفحه تمام‌صفحه بدون منوهای اضافی؛ انتخاب نوع (`ورود`/`خروج`) + ورود `PIN` یا اسکن `QR` چرخشی + **عکسبرداری اختیاری `opt-in` با دوربین گوشی** (ذخیره روش `pin_photo` / `qr_photo`) + بازخورد صوتی/بصری فوری («ثبت شد — در انتظار همگام‌سازی» در حالت آفلاین).
- **حالت سرپرست پروژه (`supervisor_batch`):** لیست فشرده تیم پروژه، ثبت گروهی ورود/خروج با یک لمس؛ در صورت وجود پشتیبانی مرورگر/سخت‌افزار (`PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()`)، **تأیید اثر انگشت گوشی (`WebAuthn`)** پیش از ثبت، و **در غیر این صورت Fallback خودکار به `PIN` و/یا عکسبرداری ساده با دوربین**؛ کارکرد ۱۰۰٪ آفلاین با `IndexedDB` و ارسال خودکار `batch` پس از اتصال شبکه.

### ب) بخش مدیریت درون اپ اصلی هابینو (دروازه افزونه `SecurityGate` — زیرمنوی حقوق/منابع انسانی)
- مدیریت دستگاه‌های فعال و دکمه **«ابطال فوری دستگاه»**.
- مدیریت `PIN` پرسنل مجاز و تولید `QR` جفت‌سازی.
- صف بازبینی ترددها (به‌ویژه موارد `flagged` با اختلاف ساعت گوشی یا تردد تکراری).
- دکمه **«ارسال ترددهای تأییدشده به پیش‌نویس حقوق»** (همراه با پیش‌نمایش دقیق قبل از انتقال).

---

## ۵. معیارهای قبولی و تست‌های اجباری (`PASS/FAIL`)

1. **امنیت و ایزولاسیون `device_token` (`P0`):**
   - با `device_token` هیچ دسترسی به `/api/supabase/data/*`، `/api/auth/*`، `/api/admin/*` یا داده‌های مستأجر `B` ممکن نباشد (`401/403`).
   - پس از `revoke` دستگاه، فراخوانی بعدی `POST /api/attendance/events` بلافاصله `401/403` بگیرد.
   - حدس مکرر `PIN` اشتباه → قفل موقت و ثبت در `Audit Log v2`.
2. **Idempotency و آفلاین (`P0`):**
   - ارسال مجدد همان `batch` با `idempotency_key` یکسان → صفر رکورد تکراری.
   - قطع شبکه، ثبت `5` تردد در `IndexedDB`، رفرش صفحه، اتصال شبکه → همگام‌سازی کامل بدون از دست رفتن رکورد.
3. **ضد دستکاری ساعت گوشی (`P1`):**
   - ارسال `device_time` با اختلاف غیرعادی نسبت به ساعت سرور → ذخیره هر دو مقدار، محاسبه `clock_drift_seconds` و علامت‌گذاری `flagged`.
4. **دوربین، Fallback بیومتریک و حریم خصوصی عکس (`P1`):**
   - رد فایل غیرتصویری یا بزرگ‌تر از `30KB`؛ ثبت `photo_expires_at` و اثبات پاک‌سازی عکس‌های منقضی‌شده.
   - در حالت `supervisor_batch`: با پشتیبانی `WebAuthn` تأیید اثر انگشت گوشی انجام و `auth_method` صحیح ثبت شود؛ در گوشی/مرورگر فاقد سنسور یا بدون مجوز بیومتریک، Fallback خودکار و بی‌خطا به `PIN` و/یا عکسبرداری دوربین کار کند.
   - کارکرد کامل افزونه در حالت بدون دوربین (`opt-out`).
5. **مرز حقوق و حسابداری (`P0`):**
   - هیچ رکوردی در `accounting_entries` یا فیش قطعی حقوق بدون تأیید انسانی (`approved`) و دکمه صریح انتقال به پیش‌نویس ایجاد نشود.
6. **آزمون رگرسیون کامل:**
   - تست `RTL` و لمس `>= 48px` روی موبایل `390×844`، `Axe` بدون خطای `critical/serious`.
   - `npm run typecheck && npm run lint && npm run build && npm run verify:release`.

---

## ۶. قالب گزارش تحویل
- لیست فایل‌های جدید/ویرایشی، نام دقیق مایگریشن و تأیید صفر بودن تغییر در هسته حسابداری.
- جدول `PASS/FAIL` برای همه ۶ محور تست بالا + نام هر تست رگرسیون افزوده‌شده به چرخه CI.
- به‌روزرسانی وضعیت `m-fut-attendance-pwa` در `src/lib/roadmapEngine.ts` و `HABINO_KNOWLEDGE_BASE.md` پس از انتشار موفق.

---

## ۷. پرامپت تجمیع نهایی بخش‌های تکمیل‌نشده پرامپت‌های ۸ تا ۱۴

این بخش، فقط مانده‌های واقعی و دارای مانع شناخته‌شده را نگه می‌دارد؛ بخش‌های دارای کد فعال نباید دوباره تکرار شوند.

### A. مانده‌های پیش‌نیاز محیطی و Live
- اجرای واقعی replay مایگریشن روی `DATABASE_URL` یا `SUPABASE_DB_URL` و انتشار نتیجه `0 errors / 0 warnings`.
- اجرای credentialed `test:api-negative-rbac` روی Staging با JWTهای نقش‌های مجاز و مستأجر B.
- بازبینی واقعی بازیابی بکاپ Supabase و ثبت گذار زمان/نتیجه بدون افشای راز.
- بازبینی ۳ نقش روی محیط زنده: سوپرادمین، پشتیبان ۳۰ دقیقهای فقط‌خواندنی و کارفرمای مستقل مستأجر.

### B. مانده‌های فاز V1.1.5
- پیاده‌سازی جدول‌ها و UI کامل پک `system_announcements`، `ad_campaigns`، `rss_sources`، `market_rate_sources` و `market_rates_cache`.
- پیاده‌سازی آداپتورهای SSRF-safe نرخ بازار، allowlist، cache/single-flight/circuit breaker و حالت‌های `live/cached/stale/unavailable`.
- توسعه صفحه «اخبار، بازار و پیشنهادها» و اتصال فقط‌خواندنی به NotificationBell/Dashboard.
- پیاده‌سازی و تست کامل `account_key`، `rpc_clone_starter_pack_to_tenant`، `rpc_lazy_add_catalog_item_to_tenant` و انتخابگر سه‌لایه کالا روی پایلوت تثبیت‌شده.
- تکمیل بنچمارک واقعی ۱۰٬۰۰۰ قلم کالا و زمان باز شدن کمتر از 100ms پس از پایلوت.

### C. مانده‌های فاز V1.2 و قرارداد
- فعال‌سازی `Habino-as-a-Tenant`، `gateway_webhook` امضاشده، `system_campaign` و `pilot_comp` فقط پس از امضای قرارداد و دریافت اعتبارنامه واقعی.
- مسدودسازی ثبت دستی مبلغ/تخفیف/کمیسیون در API برای همه نقش‌ها، حتی سوپرادمین.
- پیاده‌سازی دفاتر کمیسیون و بایگانی مالی پشتیبانی.

### D. مانده‌های اکیداً مسدود تا پایلوت RC1
- تمام جداول، سرورها، PWA و UI پرامپت ۱۴ حضوروغیاب.
- اجرای مستقیم تردد به حقوق/دفتر کل؛ انتقال فقط از طریق پیش‌نویس تأییدشده انسانی مجاز است.
- افزودن BOM/WIP، حسابداری دولتی، ESP32 و اصناف موج دوم ممنوع می‌ماند.

### E. مانده‌های کوچک مرزی
- تکمیل پوشش‌های پشت سر گذاشته‌شده Auto-Repro با اسکرین‌شات/Trace واقعی در شکست Playwright.
- تکمیل آزمون‌های چشمی PNG برای A4/A5/80mm، اگر CI تصاویری را تولید کند.
- تکمیل سیاست retention برای ستون‌های Audit Log v2 و مستندسازی آن در اپلیکیشن.
