# پرامپت ۵: جایگزینی توضیحات استاتیک فرم‌ها با باکس راهنمای داینامیک (`FieldHelpTooltip`) در کل نرم‌افزار

> **وضعیت اجرا:** **در حال انجام 🟠 (~۳۰٪)** — بخش ۱ (ساخت کامپوننت `src/components/common/FieldHelpTooltip.tsx` با `createPortal`، هاور، تپ موبایل و Escape) و ۴ کاربرد اولیه در `Inventory`، `Clients`، `Ledger` و `Invoices` تکمیل و تست شده است ✅. **گام باقی‌مانده: تعمیم جراحی به توضیحات ایستای باقیمانده در سایر فرم‌ها و ماژول‌های عملیاتی.**
> **سطح ریسک هسته:** بسیار پایین (کاملاً لایه نمایش)

---

## پرامپت اجرایی ادامه کار (فقط بخش ۲ — تعمیم در کل ماژول‌ها)

```text
نقش تو: مهندس ارشد فرانت‌اند و طراح سیستم‌های رابط کاربری در هابینو.
پیش‌نیاز الزامی: کامپوننت آماده `src/components/common/FieldHelpTooltip.tsx`، فایل `RESOLVED_ISSUES_LEDGER.md` (به‌ویژه `BUG-UI-CONTEXTUAL-HELP-01` و `BUG-UI-INVOICE-MINIMAL-01`) و `scripts/test-ui-regressions.ts` را مطالعه کن.

نکته: بخش ۱ (`FieldHelpTooltip.tsx`) آماده است و نیازی به بازنویسی ندارد. ۴ کاربرد فعلی (`Invoices:2798`، `Inventory:801`، `Clients:1538`، `Ledger:1504`) را حفظ کن.

بخش ۲ (ادامه اجرا) — پاکسازی توضیحات متنی استاتیک باقی‌مانده و جایگزینی با `<FieldHelpTooltip content="..." />`:
- در ماژول‌های زیر، پاراگراف‌ها و خطوط طوسیِ صرفاً توضیحی زیر فیلدها/هدر بخش‌ها (که خطا یا هشدار زنده نیستند) را به `<FieldHelpTooltip />` کنار برچسب همان فیلد منتقل کن تا فرم‌ها فشرده و تمیز شوند:
  1. `src/components/Inventory.tsx`: توضیحات مربوط به قیمت خرید کل/واحد و منشأ افتتاحیه سرمایه `۳۰۱۰۱/۳۰۱۰۲/۳۰۱۰۳` در فرم کالا.
  2. `src/components/Clients.tsx`: توضیحات ایستای راهنما زیر فیلدهای بخش‌های شناسه‌ها، نشانی/نقشه، مانده اول دوره (`۳۰۱۰۲`) و سقف اعتبار.
  3. `src/components/Banks.tsx`، `src/components/Checks.tsx`، `src/components/Installments.tsx`، `src/components/Transactions.tsx`: توضیحات راهنمای کارمزد/بهره رأس، صیادی ۱۶ رقمی، نحوه وصول و دسته‌بندی ماهیت تراکنش.
  4. `src/components/EquityCapitalManagement.tsx`، `src/components/PayrollStudio.tsx`، `src/components/Settings.tsx`، `src/components/Dashboard.tsx`: توضیحات راهنمای فیلدهای تنظیمات مودیان/چاپ، سرمایه، فیش حقوقی و نمودارها.

خط قرمزها (تخطی ممنوع):
1. هیچ `role="alert"`، هشدار خطا/تشابه طرف‌حساب/موجودی صفر/کم، اخطار قانونی/مالیاتی یا مقدار زنده («موجودی فعلی انبار») را به Tooltip نبر؛ این‌ها باید همیشه قابل مشاهده بمانند.
2. متون مورد نیاز تست‌های فعلی (`نیازمند ورود مجدد برای همگام‌سازی ابری` و محتوای راهنمای `TenantWorkflowWelcomeModal` با کدهای `30101`/`30103`/`DOC-OPN-`) را حذف یا مخفی نکن.
3. داخل `<summary>` یا `<label>` از `stopPropagation()` مطمئن شو تا کلیک روی علامت سؤال در موبایل بخش را نبندد.

چک‌لیست تست پس از اجرا:
- اضافه کردن بررسی در `scripts/test-ui-regressions.ts` برای حصول اطمینان از حضور `FieldHelpTooltip` در ماژول‌های تکمیل‌شده (بانک‌ها، چک‌ها، اقساط، تراکنش‌ها، حقوق و تنظیمات).
- اجرای کامل:
  npm run typecheck
  npm run lint
  npm run build
  npm run verify:release
```
