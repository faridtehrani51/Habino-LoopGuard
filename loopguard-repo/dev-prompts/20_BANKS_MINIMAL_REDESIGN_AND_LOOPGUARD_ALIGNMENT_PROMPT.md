# پرامپت ۲۰ — بازطراحی مینیمال بخش «صندوق و بانک» و کشف/اصلاح سراسری با `Habino LoopGuard`

> **پروژه:** `Hubino-accounting` (هابینو حسابداری)  
> **وضعیت:** در صف اجرا  
> **پیش‌نیاز مطالعه اجباری:** `/AGENTS.md`، `/HABINO_KNOWLEDGE_BASE.md`، `/RESOLVED_ISSUES_LEDGER.md`  
> **مرز سخت و غیرقابل‌تخطی:**  
> بدون **هیچ‌گونه تغییر** در منطق مالی، تراز دوبل، قوانین ۹‌گانه اسناد مالی، `accountingKernel.ts`، `bankCardexEngine.ts`، `floatingTafsiliEngine.ts`، سیاست‌های RLS، توابع RPC، و بدون افزودن وابستگی npm جدید.  
> **قیدهای ضدبازگشت الزامی:** رعایت کامل `BUG-BANK-PARTNER-01` (افزودن شریک tenant-scoped و یکتا)، `BUG-UI-NAV-CARDEX-01` (استقلال استایل کارتکس درون `ModalPortal` و نبود سلکتور `#banks-module .habino-cardex`)، `BUG-FIN-CARDEX-INST-01` (حفظ `tafsiliType: 'bank_fund'`) و حفظ کامل قیدهای `FieldHelpTooltip` (جایگزین‌نشدن `role="alert"`).

---

## ۱. هدف و چرایی بازطراحی

در بررسی فعلی مخزن، در حالی که صفحاتی مانند `src/components/UserProfilePage.tsx` (امتیاز ناهم‌خوانی `1`، `118` ارجاع `--habino-*`، صفر `shadow-2xl` و صفر `rounded-3xl`) و `src/components/Dashboard.tsx` (امتیاز `33`، `320` ارجاع `--habino-*`، صفر `rounded-3xl`) به استاندارد طراحی مینیمال و آرام نزدیک شده‌اند، بخش **«صندوق و حساب‌های بانکی»** (`src/components/Banks.tsx` و استایل‌های اختصاصی آن در `src/index.css`) هنوز ظاهر کارت‌های براق/اسکیومورفیک با گرادیان‌های چندلایه، سایه‌های سنگین، رنگ‌های هاردکدشده روشن و کنترل‌های ناهماهنگ دارد.

**هدف دوگانه این پرامپت:**
1. بازطراحی بخش **صندوق و بانک** بر اساس استانداردهای جهانی داشبوردهای مالی مینیمال (الگوی آرام، تخت، تایپوگرافی‌محور و خوانا با تمرکز روی مانده و گردش حساب — هم‌تراز با `UserProfilePage.tsx` و `Dashboard.tsx`).
2. **کشف خودکار و اصلاح تدریجی** سایر بخش‌های ناهم‌خوان مخزن از طریق ارتقای قوانین **`Habino LoopGuard`** (`/ai-engineering-loop/src/uiAudits.ts`).

---

## ۲. یافته‌های دقیق فعلی در «صندوق و بانک» (`src/components/Banks.tsx` + `src/index.css`)

1. **کارت‌های پرزرق‌وبرق و گرادیانی (`src/index.css` خطوط `1063–1064` و `1507–1582`):**
   - تعریف گرادیان‌های چندرنگی سنگین (`--habino-bank-card-bg` و `--habino-cash-card-bg`) همراه با `box-shadow: 0 16px 34px ... inset 0 1px ...`، `border-top: 4px solid var(--habino-accent)`، `rounded-3xl` و `p-6`.
   - استفاده پرتکرار از `!important` در `src/index.css` خطوط `1569–1624` که انعطاف‌پذیری تم‌های روشن/تیره را کاهش می‌دهد.
2. **رنگ‌های هاردکدشده روشن در کارتکس و فرم افزودن/ویرایش (`src/components/Banks.tsx`):**
   - نوار جستجو، جدول کارتکس و حالت خالی (خطوط `532–648`): `bg-white`، `bg-slate-50`، `bg-slate-100`، `border-slate-200`، `text-slate-400..900`، `focus:border-blue-500`.
   - فرم افزودن/ویرایش (خطوط `672–878`): `bg-slate-50`، `bg-white`، `border-slate-200/300`، `bg-emerald-50/70`، `bg-blue-50/70`، `bg-amber-50/70`، `hover:bg-slate-100`.
   - هر دو مودال هنوز `shadow-2xl` دارند (خطوط `463` و `657`) و خط جداکننده کارت از `border-black/10` (خطوط `378` و `436`) استفاده می‌کند که در دارک‌مود نامرئی/غیراستاندارد است.
3. **حذف بدون تأییدیه (`src/components/Banks.tsx` خط `255`):**
   - `handleDeleteAccount` بدون استفاده از `src/components/common/ConfirmDialog.tsx` فوراً اقدام به حذف می‌کند.
4. **ناهماهنگی دکمه‌ها و کنترل‌ها:**
   - اختلاط `rounded-lg`، `rounded-xl`، `px-4 py-2`، `px-5 py-2` و `min-h-[42px]` به‌جای استاندارد جمع‌وجور (`px-3.5 py-2 text-xs rounded-lg`).
   - نبود دکمه کپی سریع شماره کارت/حساب با بازخورد کوتاه و نبود نوار خلاصه (KPI Strip) یکپارچه برای «مجموع نقدینگی»، «موجودی صندوق‌ها» و «موجودی بانک‌ها».
   - فراخوانی مستقیم `window.print()` در مودال کارتکس (خط `484`) بدون ایزوله‌سازی بخش قابل‌چاپ.
5. **نگهداری اجباری سلکتورهای تست‌های فعلی:**
   - `scripts/test-browser-e2e.ts` (خطوط `1196`، `1209`، `1220`، `1229`، `1231`) به `#banks-module`، `.habino-bank-card` و `.bank-card-action` وابسته است.
   - `scripts/test-ui-regressions.ts` (خطوط `444–448`) به `habino-cardex-header bg-[var(--habino-surface-secondary)]`، `habino-cardex-kpis bg-[var(--habino-surface-secondary)]`، `.habino-cardex-modal { ... background-color: var(--habino-surface) }` و **عدم وجود** `#banks-module .habino-cardex` وابسته است.
   - **قید:** این کلاس‌ها و IDها باید حفظ شوند، ولی استایل درون آن‌ها به ظاهر مینیمال و تخت تغییر یابد.

---

## ۳. مشخصات بازطراحی مینیمال «صندوق و بانک» (استاندارد جهانی خزانه‌داری)

### الف) هدر صفحه و نوار خلاصه یکپارچه (KPI Summary Strip)
- **هدر آرام و تک‌ردیفه:** عنوان «صندوق و حساب‌های بانکی»، زیرعنوان کوتاه یک‌خطی، و دو دکمه استاندارد:
  - دکمه ثانویه (`border border-[var(--habino-border)] bg-[var(--habino-surface)]`): **«افزودن صندوق»**
  - دکمه اصلی (`bg-[var(--habino-accent)] text-[var(--habino-accent-contrast)]`): **«افزودن حساب بانکی»**
- **نوار خلاصه ۳ یا ۴ خانه‌ای تخت** (بدون گرادیان و بدون سایه، مشابه `Dashboard.tsx` و کارت‌های KPI کارتکس):
  - کل نقدینگی (مجموع صندوق + بانک) با `tabular-nums` درشت و شفاف
  - جمع صندوق‌های نقدی (+ تعداد صندوق)
  - جمع حساب‌های بانکی (+ تعداد حساب)
  - در صورت وجود فیلتر/جستجو: نوار فیلتر ظریف (همه / صندوق‌ها / بانک‌ها + جستجوی نام، کد معین یا شماره حساب).

### ب) بازطراحی کارت‌ها و/یا نمای جدولی حساب‌ها
- حذف کامل گرادیان‌های براق، `rounded-3xl`، `shadow-2xl`، `inset` highlight و نوار ضخیم `border-t-4`.
- تبدیل `.habino-cash-card` و `.habino-bank-card` در `src/index.css` به سطوح **تخت، ظریف و تک‌رنگ تم‌محور**:
  - `background: var(--habino-surface)`
  - `border: 1px solid var(--habino-border)`
  - `border-radius: 1rem` (`rounded-2xl`)
  - بدون سایه سنگین (`box-shadow: none` و در hover صرفاً تغییر ملایم رنگ حاشیه یا `bg-[var(--habino-surface-secondary)]`).
  - استفاده از **یک نشانگر ظریف سمت راست یا آیکون کوچک** (مثل آیکون `Wallet` یا `BankLogo` با پس‌زمینه خنثی) برای تفکیک صندوق از بانک به‌جای رنگ‌آمیزی کل کارت.
- **سلسله‌مراتب اطلاعاتی هر کارت (آرام و اسکن‌پذیر):**
  1. ردیف بالا: لوگو/آیکون + نام بانک/صندوق + برچسب کوتاه متنی کد معین (`10101`/`10102`) + دکمه‌های آیکونی ویرایش و حذف (با `aria-label` فارسی).
  2. کانون اصلی کارت: **موجودی فعلی** با `tabular-nums` و تایپوگرافی خوانا و دقیق.
  3. ردیف متادیتا: شماره کارت/شماره حساب (فونت مونو + `dir="ltr"` + دکمه **کپی یک‌کلیکی** با بازخورد کوتاه) و نام دارنده/مسئول صندوق.
  4. پایین کارت: دکمه ظریف تمام‌عرض `.bank-card-action` («مشاهده کارتکس و گردش») با استایل تخت و هماهنگ با `--habino-surface-secondary` و `--habino-border`.
- **تأییدیه حذف:** اتصال دکمه حذف به **`src/components/common/ConfirmDialog.tsx`** (با نمایش نام حساب و توضیح کوتاه پیامد، بدون استفاده از `window.confirm`).
- **پشتیبانی اختیاری و مینیمال از سوییچ نمای کارتی / لیستی (در صورت زیادبودن حساب‌ها):** برای سازمان‌های دارای بیش از ۶ حساب بانکی، ارائه یک نمای فشرده سطری باعث سرعت بالای اسکن می‌شود (با حفظ کلاس‌های تست یا پیش‌فرض کارتی).
- **حالت خالی مینیمال:** وقتی هیچ صندوق یا حسابی ثبت نشده، نمایش یک کادر خط‌چین آرام با دکمه اقدام مستقیم (به‌جای متن ساده).

### پ) بازطراحی کامل مودال کارتکس و فرم افزودن/ویرایش
- **پنجره کارتکس (`#banks-cardex-title`):**
  - جایگزینی ۱۰۰٪ کلاس‌های هاردکدشده (`bg-white`، `bg-slate-*`، `border-slate-*`، `text-slate-*`، `focus:border-blue-500`، `shadow-2xl`، `rounded-3xl`) با توکن‌های `--habino-surface`، `--habino-surface-secondary`، `--habino-border`، `--habino-ink`، `--habino-ink-body`، `--habino-ink-muted`، `--habino-accent`، `--habino-positive` و `--habino-danger`.
  - حفظ دقیق کلاس‌های `habino-cardex-modal`، `habino-cardex-header`، `habino-cardex-kpis`، `habino-cardex-filter` و رعایت تست `test-ui-regressions.ts:444–448`.
  - حفظ `min-w-[240px]` ستون «شرح / طرف حساب» (Audit #3) و نمایش متن رنگی تمیز بدون pill (Audit #8).
  - **بهبود چاپ:** استفاده از کلاس/قانون `@media print` اختصاصی تا هنگام کلیک روی «چاپ کارتکس» فقط محتوای کارتکس چاپ شود (نه سایدبار و منوی پس‌زمینه).
  - **بخش خالی و بارگیری:** هم‌راستا با الگوی `SkeletonUI.tsx` در صورت نیاز به وضعیت بارگیری.
- **فرم افزودن/ویرایش صندوق و بانک:**
  - تبدیل تمام `input`، `select`، برچسب‌ها، رادیوهای منشأ اول دوره (`30101`/`30102`/`30103`)، کادر افزودن سریع شریک و هشدارها به توکن‌های `--habino-*` (با حفظ کنتراست کامل در لایت‌مود و دارک‌مود و حفظ `role="alert"` / `role="status"`).
  - یکدست‌سازی دکمه‌های انصراف/ذخیره/افزودن شریک با الگوی `px-3.5 py-2 text-xs rounded-lg`.
  - استفاده از `rounded-2xl` و حذف `shadow-2xl` از مودال (هماهنگ با `UserProfilePage.tsx`).
- **حذف `!important`های اضافی** در `src/index.css` خطوط `1569–1628` و تبدیل گرادیان‌های قدیمی `1063–1064` و `1507–1567` به توکن‌های سطح تخت تم پویا (یا نگهداشت متغیرها با مقدار تخت در هر ۸ پریست لایت/دارک تا هیچ تمی خراب نشود).

### ت) انطباق `src/components/common/BankLogo.tsx`
- در خط `16` کلاس `bg-white` فقط برای حفظ خوانایی لوگوهای رسمی دارای متن تیره روی سطح سفید است؛ با `p-1 border-[var(--habino-border)]` و کنتراست تمیز حفظ شود تا در دارک‌مود لوگوی بانک‌های رسمی محو نشود.

---

## ۴. گزارش کشف سراسری مخزن (اسکن اولیه ۱۰۸ کامپوننت)

در اسکن فعلی مخزن با **`Habino LoopGuard`**، چون ۱۰ قانون داخلی فعلی `ai-engineering-loop/src/uiAudits.ts` هنوز **انحراف از توکن‌های طراحی مینیمال**، **`createPortal` خام** و **`confirm()` بومی** را بررسی نمی‌کنند، خروجی `scan-ui` فعلاً **`0` یافته** گزارش می‌دهد؛ در حالی که اسکن واقعی ۱۰۸ فایل `src/components/` این شکاف‌های مهم را کشف کرد:

### الف) مقایسه‌ی معیارهای مینیمال (امتیاز پایین‌تر = تمیزتر)
*معیار: مجموع `bg-white`، `bg-slate-*`، `border-slate-*`، `text-slate-*`، `shadow-2xl/xl`، `rounded-3xl`، آبی‌های هاردکدشده و `createPortal` خام:*
- **مرجع‌های تمیز فعلی:**
  - `src/components/UserProfilePage.tsx` → امتیاز `1` (`--habino-*`: `118`، صفر `shadow-2xl`، صفر `rounded-3xl`)
  - `src/components/Dashboard.tsx` → امتیاز `33` (`--habino-*`: `320`، صفر `rounded-3xl`)
- **بخش‌های دارای بیشترین انحراف (مرتب‌شده برای اصلاح موج‌به‌موج):**

#### موج ۱ — ماژول‌های اصلی و پرکاربرد حسابداری (اولویت بالا)
1. `src/components/Banks.tsx` — امتیاز `64` + گرادیان‌های سنگین در `src/index.css` + حذف بدون `ConfirmDialog` *(هدف اصلی همین پرامپت)*
2. `src/components/Invoices.tsx` — امتیاز `420` (`bg-white`: `50`، `shadow-2xl`: `6`، `blue`: `34`، `createPortal` خام: خط `3467` و `4108`، `--habino-*`: `1`)
3. `src/components/Settings.tsx` — امتیاز `414` (`bg-white`: `52`، `blue`: `46`، `rounded-3xl`: `3`، `--habino-*`: `27`)
4. `src/components/Projects.tsx` — امتیاز `331` (`shadow-2xl`: `6`، `rounded-3xl`: `10`، `createPortal` خام: خط `1767`، `--habino-*`: `0`)
5. `src/components/Clients.tsx` — امتیاز `306` (`shadow-2xl`: `3`، `rounded-3xl`: `2`، `--habino-*`: `0`)
6. `src/components/Ledger.tsx` — امتیاز `266` (`bg-white`: `34`، `text-slate-*`: `113`، `--habino-*`: `28`)
7. `src/components/Inventory.tsx` — امتیاز `229` (`shadow-2xl`: `7`، `--habino-*`: `0`)
8. `src/components/LoginModal.tsx` — امتیاز `226` (`blue`: `40`، `--habino-*`: `0`)
9. `src/components/Reports.tsx` — امتیاز `203` (`rounded-3xl`: `16`، `--habino-*`: `0`)
10. `src/components/Transactions.tsx` — امتیاز `155` (`shadow-2xl`: `5`، `blue`: `13`، `--habino-*`: `0`)
11. `src/components/Checks.tsx` — امتیاز `111` (`shadow-2xl`: `4`، `--habino-*`: `2`)
12. `src/components/Installments.tsx` — امتیاز `101` (`rounded-3xl`: `1`، `--habino-*`: `0`)
13. `src/components/FloatingTafsiliView.tsx` — امتیاز `106` (`--habino-*`: `42`)
14. `src/components/TenantCrm.tsx` — امتیاز `140` (`shadow-xl`: `3`، `--habino-*`: `47`)

#### موج ۲ — استودیوها و ماژول‌های تکمیلی / مدیریتی (اولویت متوسط)
- `src/components/BazaarLaunchFastTrackView.tsx` (امتیاز `501`، `rounded-3xl`: `23`، `grad`: `5`، `noisyAnim`: `1`)
- `src/components/PayrollStudio.tsx` (امتیاز `385`، `shadow-2xl`: `3`، `grad`: `4`، همچنین فاقد `ConfirmDialog` روی حذف)
- `src/components/PreLaunchAcceptanceStudio.tsx` (امتیاز `350`، `grad`: `7`)
- `src/components/DeveloperEngineeringHandbook.tsx` (امتیاز `343`، `rounded-3xl`: `18`)
- `src/components/OpenCommerceStudio.tsx` (امتیاز `297`، `rounded-3xl`: `8`، `shadow-2xl`: `6`)
- `src/components/SupportMessagingCenter.tsx` (امتیاز `296`، `createPortal` خام در خطوط `1237` و `1339`)
- `src/components/BarcodeScannerStudio.tsx` (امتیاز `287`، `noisyAnim`: `2`، `createPortal` خام: خط `2076`)
- `src/components/DecentralizedIdStudio.tsx` (امتیاز `274`، `rounded-3xl`: `14`، `grad`: `6`)
- `src/components/LicenseManager.tsx` (امتیاز `151`، `grad`: `9`، `rounded-3xl`: `8`)
- `src/components/FinancialAnalyticsDashboard.tsx` (امتیاز `134`، `rounded-3xl`: `8`)
- `src/components/SynapseVoiceChat.tsx` (`grad`: `5`، `noisyAnim`: `2`)

#### یافته‌های ویژه و پرخطر برای اصلاح فوری
- **دیالوگ بومی `confirm()` (مغایر با استاندارد iframe و طراحی مینیمال):**
  - `src/components/AssistantTrainingDocModal.tsx` خطوط `83` و `95` → جایگزینی با `ConfirmDialog.tsx`
- **حذف بدون تأییدیه (`ConfirmDialog`):**
  - `src/components/Banks.tsx` خط `255`
  - `src/components/PayrollStudio.tsx` *(بررسی و افزودن `ConfirmDialog` برای هر عملیات حذف مخرب)*
- **`createPortal` خام غیر از کامپوننت‌های پایه `src/components/common/`:**
  - مودال/کشو (نیازمند انتقال به `ModalPortal.tsx`): `src/components/SupportMessagingCenter.tsx` (`1237`، `1339`)، `src/components/InvoiceSettingsModal.tsx` (`786`)، `src/components/Invoices.tsx` (`3467` → انتقال به `ConfirmDialog.tsx`)
  - پاپ‌اور/توست/چاپ (بازبینی دسترسی‌پذیری، `Escape` و `prefers-reduced-motion`): `src/components/DataSourceSyncBadge.tsx` (`347`)، `src/components/Projects.tsx` (`1767`)، `src/components/BarcodeScannerStudio.tsx` (`2076`)، `src/components/InvoicePreview.tsx` (`1651`)، `src/components/Invoices.tsx` (`4108`)

---

## ۵. ارتقای `Habino LoopGuard` (کشف خودکار و پیشگیری دائمی)

مطابق بند ۶ `/AGENTS.md` (همگام‌سازی ابزار مستقل **`Habino LoopGuard`** در `/ai-engineering-loop/`):

1. **افزودن ۳ قانون عمومی جدید در `/ai-engineering-loop/src/uiAudits.ts`** (قابل‌تنظیم با سطح `warning`/`critical` تا بدون قفل‌کردن یکباره کل مخزن، همه انحراف‌ها را ردیابی کند):
   - **Audit #11 — `ui-minimal-surface-token-alignment`:** شناسایی استفاده‌ی بی‌رویه از `shadow-2xl`، `rounded-3xl`، گرادیان‌های چندلایه روی کارت‌های داده، انیمیشن‌های شلوغ (`animate-bounce` / `animate-ping`) و سطوح هاردکدشده `bg-white` / `bg-slate-*` / `border-slate-*` بدون ارجاع به CSS variables تم (با امکان opt-out صریح مانند `data-allow-surface-override="true"` برای اسناد چاپی ایزوله و `BankLogo`).
   - **Audit #12 — `ui-native-dialog-and-raw-portal`:** شناسایی `confirm()` / `alert()` / `prompt()` بومی مرورگر و استفاده‌ی مستقیم از `createPortal` خارج از پوشه کامپوننت‌های مشترک `common/` (با opt-out صریح برای پورتال چاپ/توست).
   - **Audit #13 — `ui-unconfirmed-destructive-delete`:** هشدار برای توابع `handleDelete*` یا `delete*()` در کامپوننت‌های UI که هیچ اتصال به `ConfirmDialog` یا وضعیت تأیید پیش از حذف ندارند.
2. **افزودن تست‌های خودکار هر ۳ قانون** در `/ai-engineering-loop/src/test.ts` و بازسازی آرشیو `ai-engineering-loop-standalone.tar.gz`.
3. **اتصال گزارش کشف** در چرخه ممیزی تا تیم توسعه بتواند با یک دستور:
   ```bash
   npm --prefix ai-engineering-loop run scan-ui -- --dir=../src/components --css=../src/index.css
   ```
   فهرست دقیق و به‌روز فایل‌های خارج از استاندارد مینیمال را دریافت و موج‌به‌موج (اول `Banks.tsx`، سپس `AssistantTrainingDocModal.tsx` / `PayrollStudio.tsx`، سپس ماژول‌های موج ۱ و موج ۲) اصلاح کند.

---

## ۶. تطبیق اجباری استایل، بازبینی ۳ نقش و تحویل

- **استایل و توکن‌ها:** استفاده انحصاری از توکن‌های `--habino-*` در `src/index.css` (`--habino-surface`، `--habino-surface-secondary`، `--habino-canvas`، `--habino-border`، `--habino-ink`، `--habino-ink-body`، `--habino-ink-muted`، `--habino-accent`، `--habino-accent-contrast`، `--habino-accent-hover`، `--habino-accent-soft`، `--habino-positive`، `--habino-danger`)، مرجع بصری `src/components/Dashboard.tsx` و `src/components/UserProfilePage.tsx`، و کامپوننت‌های مشترک `src/components/common/` (`ModalPortal.tsx`، `ConfirmDialog.tsx`، `FieldHelpTooltip.tsx`، `SkeletonUI.tsx`).
- **دسترسی‌پذیری:** `aria-label` فارسی روی تمام دکمه‌های آیکونی (ویرایش، حذف، کپی شماره کارت/حساب)، حفظ `role="alert"` و `role="status"`، رعایت `prefers-reduced-motion: reduce`، جهت `dir="rtl"` و ارقام `tabular-nums`.
- **بازبینی بر اساس ۳ نقش واقعی:**
  1. **سوپرادمین خارج از مستأجر:** بدون دسترسی یا نشت اطلاعات مالی مستأجر.
  2. **پشتیبان در پنجره ۳۰ دقیقه‌ای فقط‌خواندنی:** نمایش تمیز و خوانای صندوق/بانک و کارتکس بدون امکان افزودن، ویرایش یا حذف.
  3. **کاربر مستقل مستأجر:** تست کامل افزودن/ویرایش/حذف (با `ConfirmDialog`)، افزودن سریع شریک در مانده اول دوره، کپی شماره کارت، فیلتر/جستجو و چاپ ایزوله کارتکس در **لایت‌مود، دارک‌مود و موبایل (`375px`)**.
- **به‌روزرسانی تست‌های رگرسیون و دفتر باگ‌ها:**
  - افزودن تست در `scripts/test-ui-regressions.ts` برای نبود گرادیان/سایه سنگین در کارت‌های `Banks.tsx`، استفاده از `ConfirmDialog` روی حذف حساب، نبود `bg-white`/`bg-slate-50`/`focus:border-blue-500` هاردکدشده در کارتکس و فرم بانک، و حفظ سازگاری `scripts/test-browser-e2e.ts` روی `#banks-module`، `.habino-bank-card` و `.bank-card-action`.
  - اجرای کامل چرخه تأیید:
```bash
npm run typecheck
npm run lint
npm run build
npm run test:ui-regressions
npm run test:security
npm run test:core-accounting
npm --prefix ai-engineering-loop test
npm --prefix ai-engineering-loop run scan-ui -- --dir=../src/components --css=../src/index.css
npm run verify:release
```
- **خروجی تحویل تیم توسعه:** فهرست دقیق فایل‌های تغییریافته در فاز `Banks.tsx` + خروجی کامل قوانین جدید `Habino LoopGuard` (لیست اولویت‌بندی‌شده موج ۱ و موج ۲ با وضعیت اصلاح/باقیمانده) بدون افزودن وابستگی جدید.
