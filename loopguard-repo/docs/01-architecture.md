# معماری کلان و جریان داده (`docs/01-architecture.md`)

> این سند معماری واقعی پلتفرم هابینو (`habino-accounting`) را بر اساس ساختار فعلی مخزن مستند می‌کند.

---

## ۱. تطبیق پشته فنی واقعی با مفروضات اولیه

| لایه | مفروض متداول در مستندات محصول | واقعیت موجود در سورس‌کد |
|---|---|---|
| فریم‌ورک وب | `Next.js` | **`React` `^19.3.1` + `Vite` `^8.3.4` (`SPA` + `PWA`)** — هیچ `Next.js` یا `src/app/` وجود ندارد |
| لایه سرور / `API` | `Next.js Route Handlers` | **`Express` `^4.21.2`** در فایل تک‌نقطه‌ای `server.ts` (خروجی بیلد: `dist/server.cjs` با `esbuild`) |
| لایه داده و احراز هویت | `Supabase/PostgreSQL` | **`Supabase/PostgreSQL`** (`@supabase/supabase-js` `^2.117.3`) با `RLS` و `JSONB` |
| استایل‌دهی و فونت | `Tailwind CSS` + `Vazirmatn` | `Tailwind CSS` `^4.3.3` + `@fontsource/vazirmatn` `^5.3.0` (واردشده در `src/main.tsx`) |
| تایپ‌اسکریپت و تست | `TypeScript` + `Playwright` | `TypeScript` (`tsc --noEmit`) + اسکریپت‌های `tsx scripts/*.ts` + `Playwright` `^1.65.2` + `@axe-core/playwright` `^4.14.1` |

---

## ۲. ساختار سطح بالای پوشه‌های مخزن

```text
/
├── src/
│   ├── main.tsx                 # نقطه ورود React، واردسازی @fontsource/vazirmatn و ثبت Service Worker
│   ├── App.tsx                  # پوسته اصلی برنامه، مسیریابی داخلی، سایدبار و ماژول‌ها
│   ├── index.css                # استایل‌های Tailwind CSS و توکن‌های رنگی/تم
│   ├── types.ts                 # تعاریف مرکزی TypeScript (شامل UserRole، UserPermission و مدل‌های مالی)
│   ├── components/              # ۸۷+ کامپوننت ماژولار رابط کاربری
│   │   ├── admin/               # کامپوننت‌های مدیریت پلتفرم (LandingSiteBuilder.tsx, TutorialsTab.tsx)
│   │   ├── common/              # کامپوننت‌های مشترک (از جمله تولتیپ و عناصر UI)
│   │   └── settings/            # اجزای تنظیمات
│   └── lib/                     # ۱۱۷+ موتور منطق کسب‌وکار، همگام‌سازی، حسابداری، حقوق، وام و امنیت
│       └── agents/              # موتورهای پایش، تحلیل و همگرایی ایجنت‌ها
├── server.ts                    # سرور Express: APIهای /api/*، گیت‌های احراز هویت، اتصال service_role و تحویل SPA
├── supabase_master_production_migration.sql   # اسکیمای پایه تولید
├── supabase/
│   └── migrations/              # ۵۷ فایل مایگریشن افزایشی (از 20260924 تا 20261219)
├── scripts/                     # ۲۲ اسکریپت تست، ممیزی، گزارش Flaky و بررسی دریفت اسکیما
├── .github/workflows/
│   └── habino-verify.yml        # پایپ‌لاین CI روی push/pull_request با اجرای npm run verify:release
├── package.json                 # اسکریپت‌های توسعه، بیلد، تست و verify:release
└── .env.example                 # الگوی نام متغیرهای محیطی (بدون مقدار واقعی)
```

---

## ۳. جریان داده میان کلاینت، سرور و `Supabase`

برنامه از دو مسیر مکمل برای کار با `Supabase/PostgreSQL` استفاده می‌کند:
1. **مسیر مستقیم امن کلاینت (با توکن کاربر و `RLS`):** عملیات خواندنی/نوشتنی عادی از طریق `src/lib/supabaseSyncEngine.ts` با کلید عمومی (`anon`) و نشست `JWT` کاربر انجام می‌شود که در سطح پایگاه‌داده توسط `RLS` و تابع `public.current_tenant_id()` محدود می‌گردد.
2. **مسیر سرور واسط (`Express` در `server.ts`):** عملیات حساس، چندمرحله‌ای، مدیریتی و دارای `Bearer Token` از مسیرهای `/api/*` عبور می‌کنند. سرور توکن کاربر را از طریق کلاینت اعتبارسنجی (`createAuthVerificationClient`) بررسی می‌کند و در صورت نیاز به امتیاز بالا، از کلاینت سمت سرور `createServiceSupabaseClient()` مبتنی بر `SUPABASE_SERVICE_ROLE_KEY` برای فراخوانی توابع `SECURITY DEFINER` استفاده می‌کند.
3. **لایه آفلاین و بازیابی محلی:** `src/main.tsx` سرویس‌ورکر را با `registerTwaServiceWorker()` ثبت می‌کند تا پوسته `PWA`/`TWA` و جریان کار آفلاین-محور پشتیبانی شود.

```mermaid
flowchart LR
  U["کاربر / مرورگر (PWA / SPA)"] --> R["React 19 + Vite (src/)"]
  R --> SW["Service Worker (twaServiceWorker.ts)"]
  R --> API["Express Server (server.ts /api/*)"]
  R -->|"JWT کاربر (anon key + RLS)"| SB["Supabase / PostgreSQL"]
  API -->|"Bearer JWT Verify"| AUTH["Supabase Auth"]
  API -->|"service_role (فقط سمت سرور)"| RPC["PostgreSQL RPC (SECURITY DEFINER)"]
  RPC --> SB
  SB --> RLS["Row-Level Security (tenant_id)"]
```

---

## ۴. معماری ایزولاسیون چندمستأجری (`Multi-Tenancy`)

- **کلید ایزولاسیون:** تقریباً تمامی جداول عملیاتی، مالی، انبار، اقساط، وام، حقوق/سرمایه و پشتیبانی دارای ستون `tenant_id` هستند.
- **ممیزی استاتیک `RLS`:** اجرای `scripts/test-migrations-and-schema-drift.ts` وجود **۵۷ مایگریشن** و فعال‌بودن `ENABLE ROW LEVEL SECURITY` روی **۴۰ جدول مستأجری** را تأیید می‌کند.
- **جداسازی در لایه سرور (`server.ts`):** در مسیرهای مستأجرمحور (مانند `/api/support/access-consent`، `/api/auth/tenant-users/*` و `/api/tenant/factory-reset`) تطابق `user.app_metadata?.tenant_id` با شناسه مستأجر درخواستی بررسی می‌شود.
- **تأیید زنده (`Live`):** بازپخش واقعی روی دیتابیس خالی و آزمون `JWT` متقابل مستأجر `A` در برابر `B` به دلیل نبود `DATABASE_URL` / `SUPABASE_DB_URL` و `TEST_JWT_*` در این محیط اجرا نشده است (`«تأییدنشده / نیازمند بررسی»`).

---

## ۵. معماری نقش‌ها و کنترل دسترسی (`RBAC`)

تعریف نقش‌ها در `src/types.ts` (خط `1223` به بعد) و سیاست پیش‌فرض مجوزها در `src/lib/authEngine.ts` (از خط `345`) قرار دارد:

- **نقش‌های پلتفرمی:**
  - `super_admin`: مدیر ارشد پلتفرم (`adminTier` پیش‌فرض: `founder`)
  - `hubino_support`: پشتیبان فنی پلتفرم تفکیک‌شده با `adminTier` شامل `support` / `billing` / `sre` (در `ROLE_DEFAULT_PERMISSIONS.hubino_support` آرایه مجوزهای مالی مستأجر خالی `[]` است)
- **نقش‌های مستأجر (`TenantUserRole`):**
  - `tenant_owner` (مالک مستأجر)
  - `tenant_accountant` (حسابدار)
  - `tenant_cashier` (صندوق‌دار)
  - `tenant_inventory` (انباردار — بدون دسترسی به سود)
  - `tenant_auditor` (حسابرس/ناظر فقط‌خواندنی)
- **مجوزهای دانه‌بندی‌شده (`UserPermission`):** ۱۶ مجوز مشخص در `src/types.ts` شامل دسته‌های `platform:*`، `tenant:*`، `accounting:*`، `inventory:manage_stock`، `tax:submit_mowadian` و `ai:use_synapse_cfo`.
- **حاکمیت سمت سرور روی جدول `public.tenant_users`:** در مایگریشن `supabase/migrations/20261218_owner_approved_rbac.sql`، `FORCE ROW LEVEL SECURITY` فعال شده، دسترسی مستقیم از `anon` و `authenticated` سلب (`REVOKE ALL`) و مدیریت اعضا به توابع/مسیرهای مورد اعتماد `service_role` واگذار شده است.

```mermaid
flowchart TD
  REQ["درخواست کاربر"] --> ROLE{"بررسی نقش JWT و app_metadata"}
  ROLE -->|"super_admin / hubino_support"| TIER["تفکیک adminTier: founder / billing / support / sre"]
  TIER --> ADMIN["کنسول پلتفرم (/api/admin/*)"]
  TIER -->|"درخواست مشاهده مستأجر"| CONSENT{"بررسی رضایت فعال و فقط‌خواندنی"}
  ROLE -->|"tenant_owner / staff"| TEN["تطابق tenant_id با جدول tenant_users"]
  TEN --> PERM["اعمال UserPermission و SecurityGate"]
  PERM --> DB["PostgreSQL + RLS (current_tenant_id)"]
```

---

### منابع بررسی‌شده
- `package.json`
- `src/main.tsx`
- `src/types.ts`
- `src/lib/authEngine.ts`
- `server.ts`
- `supabase/migrations/20261218_owner_approved_rbac.sql`
- `scripts/test-migrations-and-schema-drift.ts`
- `.github/workflows/habino-verify.yml`
