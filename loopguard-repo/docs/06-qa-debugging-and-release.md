# تضمین کیفیت، عیب‌یابی و دروازه انتشار (`docs/06-qa-debugging-and-release.md`)

> این سند اسکریپت‌های واقعی آزمون در `package.json`، پایپ‌لاین `CI`، ماژول عیب‌یابی و چک‌لیست انتشار `v1.1.0-rc1` را بر اساس شواهد موجود در مخزن مستند می‌کند.

---

## ۱. اسکریپت‌های تست و ممیزی (`package.json`)

| فرمان `npm run` | فایل اجرایی | پوشش آزمون |
|---|---|---|
| `typecheck` / `lint` | `tsc --noEmit -p tsconfig.json` | بررسی خطاهای تایپ‌اسکریپت و ایمپورت‌ها |
| `build` | `vite build && esbuild server.ts ...` | بیلد کلاینت و باندل `dist/server.cjs` |
| `test:schema-drift` | `scripts/test-migrations-and-schema-drift.ts` | ممیزی استاتیک ۵۷ مایگریشن، پوشش `RLS` روی ۴۰ جدول و ایندکس‌های `tenant_id` (و replay زنده در صورت وجود `DATABASE_URL`) |
| `test:api-negative-rbac` | `scripts/test-api-negative-rbac.ts` | پروب‌های منفی `RBAC`/احراز هویت `Express` (تست `Live JWT` مستأجر `A vs B` نیازمند `TEST_API_BASE_URL` و توکن‌های تست است) |
| `test:accounting` / `test` | `scripts/run-accounting-tests.ts` | آزمون‌های هسته حسابداری |
| `test:core-accounting` / `test:core` | `scripts/test-core-accounting-regressions.ts` | رگرسیون‌های اصلی حسابداری |
| `test:equity-capital` | `scripts/test-equity-capital-engine.ts` | موتور حقوق صاحبان سهام |
| `test:formulas` | `scripts/test-accounting-formulas-exhaustive.ts` | فرمول‌های محاسباتی مالی |
| `test:fault-engine` | `scripts/test-autonomous-fault-engine.ts` | موتور تشخیص خودکار خطا |
| `test:factory-reset` | `scripts/test-factory-reset-pipeline.ts` | خط لوله ریست فکتوری |
| `test:license-entitlements` | `scripts/test-license-entitlements.ts` | سطوح اشتراک و افزونه‌های ماژولار |
| `test:omniroute` | `scripts/test-omniroute-config.ts` | پیکربندی مسیریاب هوش مصنوعی |
| `test:security` | `scripts/run-security-and-rls-tests.ts` | آزمون‌های استاتیک امنیت و `RLS` |
| `test:support-workspace` | `scripts/test-support-ticket-workspace.ts` | فضای کاری تیکت‌های پشتیبانی |
| `test:tenant-isolation` | `scripts/test-cross-tenant-isolation.ts` | ایزولاسیون بین‌مستأجری |
| `test:appearance-cloud` | `scripts/test-appearance-cloud-regressions.ts` | ظاهر ابری و تم‌ها |
| `test:ui-regressions` | `scripts/test-ui-regressions.ts` | رگرسیون‌های رابط کاربری |
| `test:browser-e2e` | `scripts/test-browser-e2e.ts` | آزمون `Playwright`، چاپ `page.pdf()` (`A4`/`A5`/حرارتی `80mm`)، آفلاین/آنلاین، `RTL` و دسترسی‌پذیری `@axe-core/playwright` |
| `audit:system` | `scripts/audit-cross-module-drift.ts` | ممیزی ناهمخوانی میان ماژول‌ها |
| `qa:report` | `scripts/qa-flaky-reporter.ts` | گزارش‌گر یکپارچه وضعیت قرنطینه `Flaky` |

### دروازه کامل انتشار (`CI` و لوکال)
فایل `.github/workflows/habino-verify.yml` روی `push` و `pull_request` برای شاخه‌های `main`، `master` و `develop` با `Node.js 22` فرمان زیر را اجرا می‌کند:
```bash
npm run verify:release
```
که به ترتیب `typecheck`، `build` و تمامی ۱۸ اسکریپت تست/ممیزی/گزارش بالا را اجرا می‌کند.

---

## ۲. قرنطینه تست‌های ناپایدار (`Flaky`)

فایل `scripts/qa-flaky-quarantine.json` ساختار قرنطینه را نگه می‌دارد:
- `quarantined`: در وضعیت فعلی خالی (`[]`) است.
- `expiresAt`: `null`
- `policy`: **`"P0 security/accounting tests are never quarantined"`** (تست‌های امنیتی و حسابداری `P0` هرگز قرنطینه نمی‌شوند).

---

## ۳. ماژول‌های عیب‌یابی داخلی

- `src/lib/autonomousFaultDetectionEngine.ts` — موتور تشخیص خودکار خطا
- `src/lib/documentDiagnostics.ts` و جدول `public.document_diagnostic_events` — ثبت رویدادهای عیب‌یابی اسناد
- `src/lib/clientDiagnosticsBundle.ts` — بسته تشخیصی سمت کلاینت
- مسیرهای `Express`: `GET /api/diagnostics/run` (`server.ts:6509`) و `POST /api/ai/diagnose` (`server.ts:6445`)
- توابع `RPC` دیتابیس: `rpc_diagnostic_detect_orphans`، `rpc_diagnostic_financial_reconciliation`، `rpc_diagnostic_verify_double_entry` و `rpc_verify_schema_stabilization`

---

## ۴. طبقه‌بندی قفل‌های انتشار (`P0 / P1 / P2`)

- **`P0` (مسدودکننده مطلق انتشار):**
  - هرگونه شکست در `typecheck`، `build`، `test:accounting`، `test:core-accounting`، `test:security`، `test:tenant-isolation`، `test:schema-drift` یا `test:api-negative-rbac`
  - نبود اثبات `Live RLS` / `JWT A vs B` و بازپخش مایگریشن‌ها روی دیتابیس خالی در محیط `Staging`
  - هرگونه افشای کلید یا نبود تأیید چرخش `SUPABASE_SERVICE_ROLE_KEY` در محیط اجرا
- **`P1` (ضروری پیش از عرضه عمومی به مشتریان):**
  - اصلاح پذیرش `1440` دقیقه در `POST /api/support/access-consent` و قفل `30` دقیقه در دیتابیس
  - افزودن ایندکس `tenant_id` برای ۱۲ جدول فاقد ایندکس صریح (به‌جز `company_settings` که قید `UNIQUE` دارد)
  - اتصال وب‌هوک‌های امضاشده درگاه پرداخت و حذف صدور دستی لایسنس خارج از فرآیند مجاز
- **`P2` (بهبود و بهداشت مستمر):**
  - یکسان‌سازی شماره‌گذاری `Dual CoA` و افزودن `account_key`
  - ارتقای `system_audit_events` به مدل `Audit Log v2`
  - حذف رشته آزمایشی `whsec_` از `AutomatedAcceptanceSuite.tsx:648`
  - بررسی رندر فونت `Vazirmatn` در خروجی `test:browser-e2e` (ملاحظه: `@fontsource/vazirmatn` در `src/main.tsx` ایمپورت شده است؛ وضعیت لود واقعی در مرورگر نیازمند تأیید مجدد پس از بیلد است)

---

## ۵. چک‌لیست انتشار `v1.1.0-rc1`

- [ ] **فریز کد و تطبیق نسخه:** به‌روزرسانی هماهنگ `version` در `package.json` (فعلاً `1.0.0`) و تگ انتشار
- [ ] **پشتیبان‌گیری و تست بازیابی (`Backup / Restore`):** تهیه بکاپ کامل `PostgreSQL` و تست بازیابی واقعی در `Staging` (`«تأییدنشده / نیازمند بررسی»`)
- [ ] **چرخش و صحت کلیدها:** تأیید سالم‌بودن `SUPABASE_SERVICE_ROLE_KEY` جدید در `Secret Manager` / متغیرهای سرور و نبود آن در کلاینت
- [ ] **تست `Live Staging`:** تنظیم `DATABASE_URL` / `SUPABASE_DB_URL`، `TEST_API_BASE_URL` و توکن‌های نقش‌ها برای بازپخش `57` مایگریشن از صفر و تست `JWT A vs B`
- [ ] **پاس‌شدن ۱۰۰٪ دروازه `CI`:** اجرای موفق `npm run verify:release` روی کامیت کاندید در GitHub Actions
- [ ] **بستن قفل‌های امنیتی `P0`:** تأیید سقف ۳۰ دقیقه دسترسی پشتیبانی و کنترل صدور لایسنس

---

### منابع بررسی‌شده
- `package.json`
- `.github/workflows/habino-verify.yml`
- `scripts/qa-flaky-quarantine.json`
- `scripts/test-migrations-and-schema-drift.ts`
- `scripts/test-api-negative-rbac.ts`
- `scripts/test-browser-e2e.ts`
- `src/lib/autonomousFaultDetectionEngine.ts`، `src/lib/documentDiagnostics.ts`، `src/lib/clientDiagnosticsBundle.ts`
- `src/main.tsx`
- `server.ts`
