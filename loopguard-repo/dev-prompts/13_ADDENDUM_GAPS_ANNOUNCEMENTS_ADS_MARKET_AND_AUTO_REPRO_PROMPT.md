# پرامپت مکمل شماره ۱۳ — بستن شکاف‌های باقی‌مانده (قفل ۳۰ دقیقه `server.ts`، Auto-Repro Bundle، اطلاعیه‌ها/تبلیغات و ماژول کامل نرخ‌های روز بازار)

> **وضعیت اجرای واقعی در مخزن:** قفل ۳۰ دقیقه، فونت محلی و اسکن کلیدهای وب‌هوک فعال شدند؛ Auto-Repro/Flaky Quarantine پیش‌بسته‌شده موجود است و پک اخبار/بازار/تبلیغات همچنان منتظر پایلوت RC1 است؛ همه مانده‌ها در پرامپت تجمیع ۱۴ آمده‌اند.)

> **نقش و جایگاه:** این فایل **مکمل بدون تکرار** پرامپت‌های `10`، `11` و `12` است. هیچ موردی که قبلاً در پرامپت `12` (کدینگ `account_key`، کاتالوگ `Clone-on-Select`/`Lazy Add`، انتخابگر سه‌لایه فاکتور، `Audit Log v2`، `Alt+L`/`Alt+H`، `Habino-as-a-Tenant` و `docs/`) پوشش داده شده اینجا تکرار نمی‌شود.
>
> **پشته واقعی مخزن (خط قرمز انطباق):** `React 19.3.1 + Vite 8.3.4 (SPA/PWA) + Express 4.21.2 (server.ts) + Supabase/PostgreSQL`. **هیچ `Next.js` یا `src/app/` وجود ندارد.**

---

## بخش الف — اصلاحات ریزِ جاافتاده در فاز `v1.1.0-rc1` (P0 / P1)

### ۱. بستن شکاف واقعی ۲۴ ساعته دسترسی پشتیبانی (`P0`)
- **شاهد واقعی:** در `server.ts:4567` شرط مدت رضایت به‌شکل `(Math.abs(durationMinutes - 30) > 1 && Math.abs(durationMinutes - 1440) > 1)` نوشته شده و علاوه بر `30` دقیقه، بازه `1440` دقیقه‌ای (۲۴ ساعته) را هم می‌پذیرد؛ همچنین `supabase/migrations/20261208_support_access_consent_sync.sql` سقف `30` دقیقه را در سطح دیتابیس چک نمی‌کند.
- **اقدام:**
  - حذف شاخه `1440` از `POST /api/support/access-consent` در `server.ts` و رد صریح هر مدت خارج از سقف `30` دقیقه با HTTP `400`.
  - مایگریشن افزایشی روی `public.rpc_sync_support_access_consent` جهت اجبار `p_support_access_granted_until <= p_support_access_updated_at + INTERVAL '30 minutes'` و `<= clock_timestamp() + INTERVAL '30 minutes'`.
  - حفظ امکان لغو فوری توسط `tenant_owner`.

### ۲. بهداشت تست‌های پذیرش و فونت محلی `Vazirmatn` (`P1/P2`)
- **شاهد واقعی:**
  - `src/components/AutomatedAcceptanceSuite.tsx:648` یک رشته ثابت شبیه کلید وب‌هوک (پیشوند `whsec_`) دارد؛ آن را با تولید تصادفی/پویا در زمان اجرای تست (`crypto.randomUUID()` یا مقدار ساختگی بدون پیشوند حساس) جایگزین کنید تا اسکنرهای راز بدون خطای کاذب سبز شوند.
  - `@fontsource/vazirmatn` در `src/main.tsx` ایمپورت شده است (پس ادعای «فقط CDN» دیگر صحیح نیست). صرفاً واردسازی وزن‌های `400.css`, `500.css`, `700.css`, `900.css` و تأیید `Vazirmatn loaded: true` در `npm run test:browser-e2e` انجام شود.
  - توجه برای مایگریشن ایندکس‌ها (`20261220_missing_tenant_id_indexes.sql`): `company_settings` هم‌اکنون قید `UNIQUE` روی `tenant_id` دارد؛ تمرکز اصلی روی ۱۲ جدول دیگر است (برای صفر شدن هشدار regex می‌توان ایندکس صریح یا بهبود regex در `scripts/test-migrations-and-schema-drift.ts` را اعمال کرد).

### ۳. بسته بازتولید خودکار باگ (`Auto-Repro Bundle`) (`P1`)
- **وضعیت فعلی:** در `scripts/` وجود ندارد.
- **اقدام:**
  - توسعه سبک `scripts/qa-flaky-reporter.ts` و `scripts/test-browser-e2e.ts` تا هنگام `FAIL` شدن هر تست مرورگر/E2E یک فایل JSON در `artifacts/qa-repro/<timestamp>-<test>.json` ذخیره کند شامل: `testName`، `severity` (`P0`/`P1`/`P2`)، `tenantId` (فقط مصنوعی)، خطاهای کنسول/شبکه (سانسورشده بدون هدر `Authorization` یا توکن)، مسیر اسکرین‌شات/Trace.
  - اتصال خروجی به گزارش خلاصه `qa:report` بدون شکستن قرارداد `scripts/qa-flaky-quarantine.json`.

### معیار قبولی بخش الف
- ارسال مدت `1440` دقیقه به `POST /api/support/access-consent` → HTTP `400`.
- فراخوانی مستقیم `rpc_sync_support_access_consent` با انقضای `> 30m` → خطای PostgreSQL.
- `grep` برای پیشوند کلیدهای حساس در `src/` → صفر نتیجه.
- در صورت خطای مصنوعی در یک تست Playwright، تولید خودکار `artifacts/qa-repro/*.json` بدون هیچ توکن/راز.

---

## بخش ب — پک تجمیعی هاب «اخبار، بازار، اطلاعیه‌ها و پیشنهادها» — فاز `v1.1.5` (Additive)

> **زمان‌بندی معماری:** پس از پایداری پایلوت `v1.1.0-rc1` اجرا شود تا به چرخه حسابداری هسته هیچ ریسکی وارد نکند. **هیچ بخشی از این پک نباید در اسناد مالی، فاکتور، دفتر کل، حقوق و بیمه، صف آفلاین یا حالت قفل اضطراری (`Alt+L`) ظاهر شود یا اثری بگذارد.**

### ۱. مایگریشن افزایشی `supabase/migrations/20261221_announcements_ads_and_market_rates.sql`
تمام جداول جدید با `ENABLE ROW LEVEL SECURITY` و ایندکس مناسب ایجاد شوند:
- **`public.system_announcements`:** `id`, `title`, `body`, `type` (`greeting|condolence|technical|news`), `priority`, `target_business_types TEXT[]`, `target_plans TEXT[]`, `starts_at`, `ends_at`, `is_active`, `created_by`, `created_at` + جدول وضعیت کاربر **`public.system_announcement_reads`** (`announcement_id`, `user_id`, `tenant_id`, `read_at`, `dismissed_at`, کلید یکتای ترکیبی).
- **`public.ad_campaigns`:** `id`, `title`, `body`, `image_url`, `target_url`, `placement` (`news_page|dashboard_box`), `is_third_party BOOLEAN`, `allowed_plans TEXT[]`, `starts_at`, `ends_at`, `is_active`, `impressions_count`, `clicks_count` (فقط شمارنده تجمیعی؛ صفر داده مالی مستأجر).
- **`public.rss_sources`:** مطابق دقیق مشخصات پرامپت `11` (اتصال به اصناف `retail|service|corporate`، واکشی امن فقط سمت سرور).
- **`public.market_rate_sources`:** `id`, `source_key` (یکتا), `title`, `category` (`fx|gold|coin|stock_ir|stock_global`), `endpoint_url`, `is_enabled`, `refresh_interval_seconds`, `timeout_ms`, `display_order`, `updated_by`, `updated_at`.
- **`public.market_rates_cache`:** `id`, `source_id REFERENCES market_rate_sources(id) ON DELETE CASCADE`, `symbol`, `title_fa`, `price NUMERIC(18, 4)`, `unit`, `change_value NUMERIC(18, 4)`, `change_percent NUMERIC(8, 4)`, `source_name`, `fetched_at TIMESTAMPTZ`, `status` (`fresh|stale|error`), `raw_error_summary TEXT` (بدون افشای کلید/توکن)، قید `UNIQUE (source_id, symbol)`.
- **سیاست‌های RLS:**
  - خواندن `market_rates_cache`، `system_announcements` فعال و `ad_campaigns` مجاز برای پلن کاربر: فقط `authenticated` (فقط‌خواندنی).
  - ایجاد/ویرایش/حذف `market_rate_sources`، `rss_sources`، `system_announcements` و `ad_campaigns`: **منحصراً `super_admin`** (و ثبت `before`/`after` بدون secret در `Audit Log v2`).

### ۲. لایه سرور (`server.ts` + آداپتورهای جدید در `src/lib/marketAdapters/`)
- الگوی آداپتور مجزا برای هر دسته: `fx`, `gold`, `coin`, `stock_ir`, `stock_global` تا قطع یک منبع بقیه را متوقف نکند.
- حفاظت کامل **SSRF / XXE / XSS**: فقط `https://`، تطبیق دقیق با allowlist مصوب `super_admin`، مسدودسازی `127.0.0.0/8`, `localhost`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `169.254.0.0/16`, `::1`, `fc00::/7`، تایم‌اوت `3–5s`، حداکثر `1` retry، `single-flight` کش و fallback به آخرین مقدار معتبر با وضعیت `stale` (بدون عدد جعلی!).
- مسیرهای جدید `Express`:
  - فقط‌خواندنی کاربر: `GET /api/market/rates`، `GET /api/market/news`، `GET /api/announcements/active`، `POST /api/announcements/:id/dismiss`، `GET /api/ads/active`، `POST /api/ads/:id/event` (`impression|click`).
  - مدیریت `super_admin`: `CRUD` روی `/api/admin/market/rate-sources`، `/api/admin/market/rss-sources`، `/api/admin/announcements`، `/api/admin/ads` و **`POST /api/admin/market/rate-sources/:id/test`** (تست اتصال فقط سمت سرور).

### ۳. رابط کاربری (RTL، غیرمزاحم و سازگار با `Alt+L` / `Alt+H`)
- صفحه داخلی جدید **«اخبار، بازار و پیشنهادها»** (مثلاً `src/components/MarketNewsHub.tsx`):
  - ۳ بخش کاملاً تفکیک‌شده: (۱) اطلاعیه‌ها و اخبار رسمی هابینو + اخبار `RSS` صنف‌محور، (۲) تابلوی نرخ‌های روز با برچسب صریح **«صرفاً اطلاع‌رسانی، بدون تأثیر روی اسناد مالی»**، نمایش `source_name`، `fetched_at`، وضعیت `fresh`/`stale`/`error` و درصد تغییر با **رنگ + آیکون جهت + عدد**، (۳) باکس پیشنهاد/تبلیغ با برچسب واضح **«تبلیغ»** (مخفی در پلن‌های فاقد تبلیغ شخص ثالث).
- اتصال `system_announcements` به `NotificationBellPopover` (فقط‌خواندنی برای مستأجر؛ غیرفعال برای `super_admin` خارج از مستأجر).
- **ویجت اختیاری داشبورد** (`Dashboard.tsx`): کارت فشرده، قابل بستن/خاموش‌کردن (حداکثر ۵–۸ نماد کلیدی) با لینک به صفحه کامل.
- **پنل مدیریت در `/admin`:** مدیریت فعال/غیرفعال‌سازی، ترتیب نمایش، بازه بروزرسانی، وضعیت سلامت آخرین واکشی و دکمه تست اتصال سمت سرور.
- **خط قرمز UX:** عدم نمایش ویجت/بنر/تبلیغ در فاکتور، اسناد دوبل، حقوق و بیمه، و در حالت `Alt+L`؛ ماسک/مخفی‌سازی کامل مبالغ بازار و تبلیغات در `Alt+H`.

### معیار قبولی و تست‌های بخش ب
1. **RLS/RBAC منفی:** کاربر عادی و `tenant_owner` نتوانند `market_rate_sources`، `rss_sources`، `system_announcements` یا `ad_campaigns` را ویرایش کنند (`401/403`)؛ صفر کلید API در باندل کلاینت.
2. **SSRF/XXE/XSS:** آدرس‌های `127.0.0.1`، `localhost`، `169.254.169.254`، `http://` و دامنه‌های خارج از allowlist مسدود شوند؛ payloadهای `<script>` / `onerror=` در RSS خنثی شوند.
3. **`stale` fallback:** قطع/تایم‌اوت یک منبع باعث کرش صفحه یا حذف آخرین مقدار معتبر نشود و برچسب `stale` نمایش یابد.
4. **ایزولاسیون مالی و حریم خصوصی:** صفر نوشتن روی `invoices`/`transactions`/`accounting_entries`/`OfflineOutboxQueue`؛ مخفی در فاکتور/حقوق/`Alt+L`؛ ماسک/مخفی در `Alt+H`.
5. **اجرای کامل دروازه تأیید:** `npm run typecheck && npm run lint && npm run build && npm run verify:release` و ثبت گزارش `PASS/FAIL` هر تست.

---

## بخش پ — تأیید عدم نیاز به تغییر در اسناد موج دوم (ثبت‌شده)
موارد زیر هم‌اکنون در `src/lib/roadmapEngine.ts` (`m-fut-attendance-pwa`، `m-fut-202`، `m-fut-203`) و `HABINO_KNOWLEDGE_BASE.md` ثبت شده‌اند و **نباید کد اجرایی برای آن‌ها در `V1.1` / `V1.1.5` نوشته شود**:
- کیوسک حضوروغیاب `PWA` (`attendance_events`، QR/PIN چرخشی، صف `IndexedDB`، توکن دستگاهی `tenant_id`)
- سخت‌افزار اختصاصی `ESP32`
- محاسبه خط تولید (`BOM`، `WIP`، سربار و ضایعات)
- حسابداری دولتی و اصناف تخصصی (داروخانه، رستوران، قنادی)
- **تنها افزودنی پیشنهادی در متن رودمپ:** ذکر صریح «تشخیص حضور هوشمند با دوربین برای قفل خودکار (پردازش ۱۰۰٪ محلی روی دستگاه، بدون ارسال/ذخیره تصویر، `opt-in`)» و «سایرافلو دولایه (کنترل‌پلین/دیتاپلین)» در کنار موارد بالا در `HABINO_KNOWLEDGE_BASE.md` (در صورت نبود متن دقیق آن).
