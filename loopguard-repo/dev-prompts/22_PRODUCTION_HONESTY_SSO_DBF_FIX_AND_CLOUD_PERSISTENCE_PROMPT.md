# پرامپت ۲۲ (موج ۱B) — صداقت تولیدی، اصلاح باینری دیسکت بیمه (`CP1256`)، حذف چک‌های جعلی و مهاجرت داده‌های `localStorage` به پایگاه داده ابری

> **روش تحویل پیشنهادی (Isolated-Slice Handoff):** هر یک از ۴ برش (Slice) زیر می‌تواند به‌صورت مستقل و ایزوله (ماژول خالص + تست واحد خود آن برش) توسط تیم توسعه پیاده‌سازی و تحویل داده شود؛ ادغام نهایی و تست‌های رگرسیون کل سیستم توسط معمار ارشد انجام می‌پذیرد.
> **مراجع اجباری:** `/AGENTS.md`، `/HABINO_KNOWLEDGE_BASE.md`، `/RESOLVED_ISSUES_LEDGER.md` و خروجی فاز A پرامپت `21`.

---

## قفل اجرایی و فهرست سفید فایل‌های مجاز به تفکیک هر برش (مخزن واحد + برنچ مجزا)

- **قانون طلایی:** برای **هر برش یک برنچ مجزا** بسازید؛ ویرایش `src/lib/store.tsx`، `src/lib/atomicTransactionWrapper.ts`، `src/lib/accountingKernel.ts` و `package.json` **مطلقاً ممنوع است** (مگر برش `22-D` صرفاً برای اتصال آداپتور همگام‌سازی).
- **`slice/22a-sso-dbf-cp1256`:** فقط `src/lib/ssoDbfEngine.ts` + `scripts/test-sso-dbf-encoding.ts` (جدید).
- **`slice/22b-diagnostic-honesty`:** فقط `src/components/DiagnosticModule.tsx` + `scripts/test-diagnostic-module.ts` (جدید).
- **`slice/22c-beta-simulator-gates`:** فقط `src/lib/taxpayerEngine.ts`، `src/lib/pcPosEngine.ts`، `src/lib/commerceApiEngine.ts`، `src/components/OpenCommerceStudio.tsx`، `src/lib/bazaarBillingEngine.ts`، `src/lib/bazaarLedgerWebhookEngine.ts` و فایل‌های جدید `*.fixtures.ts` / `scripts/test-production-honesty.ts`.
- **`slice/22d-cloud-persistence`:** فقط `supabase/migrations/*payroll*` / `*custom_moeins*` (جدید)، `src/lib/payrollEngine.ts`، `src/lib/chartOfAccountsData.ts`، `src/lib/floatingTafsiliEngine.ts`، `src/lib/equityRepository.ts`، `src/lib/ocrDocumentParser.ts` + تست ایزولاسیون مستأجر.
- **گیت تحویل:** قبل از تحویل، خروجی `git diff --name-only` را پیوست کنید؛ اگر فایلی خارج از لیست سفید برش تغییر کرده باشد، برش رد می‌شود. تیم توسعه فقط تست واحد همان برش را اجرا می‌کند؛ ادغام و `npm run verify:release` با معمار ارشد است.

---

## برش 22-A — اصلاح جدول بایتی `CP1256_TABLE` در `src/lib/ssoDbfEngine.ts` (اولویت `P0`)

- **ریشه باگ کشف‌شده:** در فایل `src/lib/ssoDbfEngine.ts`:
  - کاراکتر **`0x0643` (کاف عربی «ك»)** به `0xd9` (حرف **«ع»**!) نگاشت شده است → **مقدار صحیح Windows-1256: `0xdf` (یا استانداردسازی به کاف فارسی مطابق Spec درگاه تأمین اجتماعی).**
  - کاراکتر **`0x0641` («ف»)** به `0xfa` (`ú`) نگاشت شده است → **مقدار صحیح Windows-1256: `0xdd`.**
  - کاراکتر **`0x0642` («ق»)** به `0xfb` (`û`) نگاشت شده است → **مقدار صحیح Windows-1256: `0xde`.**
- **قرارداد تحویل ایزوله:**
  - بازبینی کامل **تمام** ورودی‌های `CP1256_TABLE` در برابر جدول رسمی **Windows-1256** (به‌ویژه `ك`/`ک`/`گ`/`پ`/`چ`/`ژ`/`ی`/`ي`/`ف`/`ق`/`آ`/`أ`/`إ`/`ؤ`/`ئ`/`ء`/`ة`/`ه`).
  - افزودن گزینه شفاف نوع کدگذاری خروجی (`cp1256` و بررسی سازگاری با نرم‌افزار ListDisk/درگاه `eservices.tamin.ir`).
- **تست واحد الزامی (تحویل همراه کد):**
  - تست بایت‌به‌بایت روی رشته‌های نمونه حاوی تمام حروف فارسی/عربی (`"فرید قاسمی كریم‌پور چگینی ژاله یعقوبی"`).
  - assert طول بایت ثابت، صفر بایت جایگزین ناشناخته و بازخوانی صحیح با `new TextDecoder('windows-1256')`.

---

## برش 22-B — حذف چک‌های جعلی `status: 'passed'` در `src/components/DiagnosticModule.tsx` (اولویت `P0`)

- **محل باگ:** خطوط `201-229` در `src/components/DiagnosticModule.tsx` که سه چک زیر را بدون اجرای هیچ بررسی واقعی، هاردکد `status: 'passed'` برمی‌گردانند:
  1. `chk-tenant` (ایزولاسیون RLS)
  2. `chk-synapse` (موتور سیناپس AI)
  3. `chk-offline` (تاب‌آوری آفلاین و PWA)
- **قرارداد تحویل ایزوله:**
  - `chk-tenant`: فقط در صورت بررسی واقعی داشتن `tenantId` معتبر و نبود رکورد با `tenantId` مغایر در آرایه‌های حافظه/سنپ‌شات `passed` بدهد؛ در غیر این صورت `error` یا `warning` صادقانه برگرداند (و برای سوپرادمین خارج از مشاهده مستأجر، `not_applicable` نشان دهد).
  - `chk-synapse`: اگر کلید/سرویس سرور پیکربندی نشده، وضعیت **`warning` (حالت محلی بدون هوش ابری)** نشان دهد، نه `passed` گمراه‌کننده.
  - `chk-offline`: بررسی واقعی ثبت‌بودن Service Worker (`navigator.serviceWorker?.controller`) و قابل‌دسترسی‌بودن `IndexedDB` را انجام دهد و وضعیت واقعی (`passed` / `warning` / `error`) را گزارش کند.
- **تست واحد الزامی:** سناریوهای منفی (نبود SW، نبود کلید AI، وجود رکورد با `tenantId` اشتباه) باید به‌درستی `warning` یا `error` برگردانند.

---

## برش 22-C — صداقت تولیدی: جداسازی تست‌ها و گیت «بتا/شبیه‌ساز» برای ماژول‌های غیرمتصل (اولویت `P1`)

- **هدف:** هیچ ماژول شبیه‌سازی‌شده نباید در ظاهر به کاربر نهایی به‌عنوان سرویس «متصل به سرور واقعی / قانونی» نمایش داده شود.
- **فایل‌های هدف:**
  1. `src/lib/taxpayerEngine.ts` + نمایشگرهای سامانه مؤدیان: نمایش برچسب صریح **«پیش‌نویس/شبیه‌ساز — نیازمند اتصال به معتمد مالیاتی (TSP) و امضای کلید سرور»** و ممنوعیت استفاده از `tins: '14008899001'` هاردکد روی فاکتور مستأجر واقعی (باید از تنظیمات مستأجر خوانده شود).
  2. `src/lib/pcPosEngine.ts` + تنظیمات کارت‌خوان: برچسب صریح **«شبیه‌ساز آزمایشی کارت‌خوان»** و گیت فعال‌سازی برای جلوگیری از ثبت رسید ساختگی در حساب‌های واقعی مستأجران.
  3. `src/lib/commerceApiEngine.ts` و `OpenCommerceStudio.tsx`: برچسب **«نسخه بتا — داده محلی»** و ممنوعیت تزریق `INITIAL_API_KEYS` / `INITIAL_WEBHOOKS` ساختگی در حساب‌های واقعی مستأجران (`AGENTS.md` بند ۶: پاکیزگی محیط مستأجران).
  4. `src/lib/bazaarBillingEngine.ts` و `src/lib/bazaarLedgerWebhookEngine.ts`: تفکیک توابع تست/موک (`generateSimulatedReceipt`, `runFullAuditorAcceptanceSuite`) به فایل‌های جداگانه `*.fixtures.ts` / `scripts/` تا از باندل تولیدی جدا شوند.
- **تست واحد الزامی:** تست اطمینان از اینکه در مستأجر واقعی، هیچ کلید API/وب‌هوک/رسید فرضی خودکار تزریق نمی‌شود و برچسب بتا روی هر ۳ ماژول نمایش داده می‌شود.

---

## برش 22-D — مهاجرت داده‌های تجاری `localStorage`-محور به Supabase Postgres با `FORCE RLS` (اولویت `P1`)

- **هدف:** رفع ریسک ازدست‌رفتن داده و عدم همگام‌سازی چنددستگاهی در ماژول‌های دارای داده واقعی کاربر.
- **دامنه مهاجرت (به ترتیب اولویت):**
  1. **`payrollEngine.ts`** (۱۸ ارجاع `localStorage`): جداول `payroll_employees`، `payroll_periods`، `payroll_slips`، `payroll_sso_configs` با `tenant_id`، ایندکس مرکب `(tenant_id, ...)` و `FORCE RLS`.
  2. **`chartOfAccountsData.ts`** (`habino_custom_moeins_v1`): جدول `tenant_custom_moeins` با `tenant_id` و `FORCE RLS` (متصل به رجیستری `AccountPostingContract` پرامپت ۲۱).
  3. **`floatingTafsiliEngine.ts`، `equityRepository.ts` و `ocrDocumentParser.ts`**: ذخیره ابری با `localStorage` / `IndexedDB` صرفاً به‌عنوان **کش آفلاین + صف همگام‌سازی** (نه تنها منبع حقیقت!).
- **قرارداد تحویل ایزوله:**
  - مایگریشن SQL idempotent در `supabase/migrations/` با `ENABLE/FORCE ROW LEVEL SECURITY` و پالیسی‌های مقید به `tenant_id` (و احترام به پنجره ۳۰ دقیقه‌ای فقط‌خواندنی `hubino_support`).
  - ابزار انتقال یک‌باره امن از `localStorage` به ابر (با تأیید کاربر، idempotent، بدون پاک‌سازی محلی تا تأیید موفقیت سرور).
- **تست واحد الزامی:** تست `isolation` بین ۲ مستأجر روی جداول جدید + تست round-trip آفلاین→آنلاین بدون تکثیر رکورد.

---

## معیارهای پذیرش مشترک (ادغام نهایی توسط معمار ارشد)
- [ ] بازبینی در ۳ نقش واقعی (`super_admin` خارج از مشاهده، `hubino_support` فقط‌خواندنی ۳۰ دقیقه‌ای، مستأجر مستقل).
- [ ] نبود داده نمونه/فرضی در حساب‌های واقعی مستأجران.
- [ ] عبور کامل از `npm run typecheck`، `npm run lint`، `npm run build` و `npm run verify:release`.
