# پرامپت ۲۴ (موج ۳) — یکدست‌سازی کامل توکن‌های تم پویا و تفکیک فایل‌های سنگین (`God Components`)

> **روش تحویل پیشنهادی:** پاک‌سازی تم و تفکیک زیرکامپوننت‌ها **ماژول‌به‌ماژول** (یک فایل در هر PR/تحویل) انجام شود تا ریسک تداخل و بازگشت باگ به صفر برسد.
> **هماهنگی با پرامپت‌های باز قبلی:** تفکیک `Ledger.tsx` در **پرامپت `15`** و پاک‌سازی `TenantCrm.tsx` (۱۰۳ مورد باقی‌مانده) در **پرامپت `16`** پیگیری می‌شوند — در این پرامپت تکرار نشوند!
> **مرجع بصری و توکن‌ها:** `src/index.css` (`--habino-surface`، `--habino-surface-secondary`، `--habino-canvas`، `--habino-border`، `--habino-ink`، `--habino-ink-muted`، `--habino-accent`، `--habino-accent-contrast`، `--habino-accent-soft`) و مرجع مینیمال `src/components/Dashboard.tsx` / `src/components/Banks.tsx`.

---

## قفل اجرایی و فهرست سفید فایل‌های مجاز (مخزن واحد + برنچ مجزا)

- **قانون طلایی:** برای هر ماژول یک برنچ مجزا بسازید (مثال: `slice/24-ui-payroll`، `slice/24-ui-invoices`، `slice/24-ui-settings`).
- **فهرست سفید هر برنچ:** صرفاً همان کامپوننت هدف + زیرپوشه استخراج‌شده مرتبط (`src/components/invoices/*` یا `src/components/payroll/*` یا `src/components/settings/*`).
- **ممنوعیت مطلق:** تغییر هر فایل در `src/lib/*`، `server.ts`، `supabase/*`، `package.json`، `src/components/Ledger.tsx` (پرامپت ۱۵) و `src/components/TenantCrm.tsx` (پرامپت ۱۶).
- **گیت تحویل:** خروجی `git diff --name-only` باید فقط شامل فایل‌های رابط کاربری همان برنچ باشد؛ هیچ منطق محاسباتی یا شرط دسترسی نباید تغییر کند. ادغام نهایی و `npm run verify:release` توسط معمار ارشد انجام می‌پذیرد.

---

## بخش ۱ — اولویت پاک‌سازی کلاس‌های قدیمی غیرتوکنی (`bg-white` / `slate-*` / `gray-*` / `indigo-*` / `blue-*`)

> تعداد موارد شناسایی‌شده در ممیزی فعلی مخزن (باید پس از پاک‌سازی به صفر یا رنگ‌های معنایی مجاز `emerald/amber/rose` محدود شوند):

### بسته 24-A (ماژول‌های اصلی مشتری — اولویت بالا)
1. `src/components/PayrollStudio.tsx` (**۳۴۸ مورد**)
2. `src/components/Invoices.tsx` (**۲۵۷ مورد**)
3. `src/components/Projects.tsx` (**۲۳۴ مورد**)
4. `src/components/Settings.tsx` (**۲۲۴ مورد**)
5. `src/components/Clients.tsx` (**۱۹۷ مورد**)
6. `src/components/Inventory.tsx` (**۱۴۸ مورد**)
7. `src/components/Reports.tsx` (**۱۳۸ مورد**)
8. `src/components/InvoicePreview.tsx` (**۱۳۲ مورد**) — *دقت ویژه: نمای چاپی باید روی کاغذ سفید با `print:` ثابت بماند!*
9. `src/components/LoginModal.tsx` و `LicenseManager.tsx` (هر کدام **۱۱۲ مورد**)
10. `src/components/DocumentOcrStudio.tsx` (**۱۰۵ مورد**) و `OpenCommerceStudio.tsx` (**۱۹۴ مورد**)

### بسته 24-B (پشتیبانی و ابزارهای کنسول `/admin`)
11. `src/components/SupportMessagingCenter.tsx` (**۲۰۰ مورد**)
12. `src/components/BazaarLaunchFastTrackView.tsx` (**۳۳۱**)، `DeveloperEngineeringHandbook.tsx` (**۲۹۲**)، `PreLaunchAcceptanceStudio.tsx` (**۲۴۶**)، `StressTestEngineStudio.tsx` (**۱۷۸**)، `AccountingVerificationStudio.tsx` (**۱۴۳**)، `TenantIsolationVerificationStudio.tsx` (**۱۴۲**)، `DiagnosticModule.tsx` (**۱۱۰**).

---

## بخش ۲ — تفکیک ایمن فایل‌های بیش‌ازحد بزرگ (بدون تغییر رفتار منطقی!)

- **قاعده طلایی:** هیچ فرمول، شرط دسترسی یا قرارداد props نباید هنگام تفکیک تغییر کند (`pure refactor`).
1. `src/components/Invoices.tsx` (**۴٬۱۳۸ خط**) → تفکیک به پوشه `src/components/invoices/`:
   - `InvoiceListView.tsx`، `InvoiceEditorModal.tsx`، `InvoiceLineItemsTable.tsx`، `InvoicePaymentSection.tsx`، `InvoiceReturnModal.tsx` و نگهداشتن `Invoices.tsx` صرفاً به‌عنوان ارکستریتور نازک.
2. `src/components/PayrollStudio.tsx` (**۲٬۸۳۰ خط**) → تفکیک به `src/components/payroll/`:
   - `EmployeeDirectoryView.tsx`، `PayrollPeriodCalculatorView.tsx`، `PayrollSlipModal.tsx`، `SsoDisketteExportView.tsx`، `PayrollSettingsPanel.tsx`.
3. `src/components/Settings.tsx` (**۲٬۴۹۹ خط**) → تفکیک هر تب به زیرکامپوننت مستقل در `src/components/settings/`.

---

## بخش ۳ — ایزولاسیون کامل ابزارهای داخلی مهندسی در `/admin` (`AGENTS.md` بند ۶)

- اطمینان از اینکه ماژول‌های مهندسی/ممیزی (`PreLaunchAcceptanceStudio`، `StressTestEngineStudio`، `TenantIsolationVerificationStudio`، `AccountingVerificationStudio`، `DeveloperEngineeringHandbook`، `BazaarLaunchFastTrackView`) **صرفاً در `/admin`** و فقط برای نقش پلتفرم در دسترس باشند و در منو یا جستجوی سریع مستأجران واقعی دیده نشوند.

---

## معیارهای پذیرش
- [ ] عبور بی‌خطا از `npm run test:ui-regressions` و اسکن `Habino LoopGuard` (`scan-ui --strict`).
- [ ] تست بصری در **تم روشن، تم تیره و حداقل یک تم رنگی دیگر** + حالت **موبایل و دسکتاپ**.
- [ ] حفظ ۱۰۰٪ صحت چاپ در `InvoicePreview.tsx` با کلاس‌های `print:`.
- [ ] بازبینی در ۳ نقش واقعی و پاس‌شدن `npm run typecheck`، `npm run lint`، `npm run build` و `npm run verify:release`.
