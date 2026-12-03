# پرامپت مهندسی‌شده: شناسنامه ۳۶۰ درجه طرف‌حساب، چاپ تکی و دسته‌ای لیست مشتریان + رویت خواندنی در سیناپس

> **مرجع معماری:** منطبق بر `AGENTS.md` و `HABINO_KNOWLEDGE_BASE.md` (حفظ ۱۰۰٪ هسته حسابداری، اجرای صرفاً افزایشی و کم‌توکن، و ایمنی چندمستأجری).  
> **محدوده این پرامپت:** افزودن نمای کامل پروفایل طرف‌حساب (شامل کد پستی و مختصات نقشه)، چاپ رسمی شناسنامه تکی و لیست دسته‌ای (با دو قالب «گزارش مدیریتی» و «برگه ارسال/پیک»)، خروجی CSV دفترچه نشانی، و دسترسی خواندنی کم‌توکن برای یوزر مجازی / سیناپس.

---

## قوانین رایج و استاندارد پرامپت‌نویسی هابینو (Token-Efficiency & Surgical Engineering Rules)

1. **قانون ویرایش جراحی صرف (Surgical Patch Only):** فایل‌های بزرگ مثل `Clients.tsx`، `SynapseVoiceChat.tsx` و `exportUtils.ts` نباید کامل خوانده یا کامل بازنویسی شوند؛ فقط با `grep -n` خطوط هدف پیدا و با پنجره محدود Patch شوند.
2. **قانون منطقه ممنوعه (Do-Not-Touch Zone):** دست زدن به `accountingKernel.ts`، `atomicTransactionWrapper.ts`، `invoiceSync.ts`، `supabaseSyncEngine.ts`، منطق نقشه `OnlineAddressMapPicker*.tsx` و مسیرهای `server.ts` اکیداً ممنوع است.
3. **قانون ماژولاریته برای صرفه‌جویی توکن:** به‌جای شلوغ‌کردن فایل `Clients.tsx`، مودال جدید در یک فایل مجزا (`src/components/ClientProfilePrintModal.tsx`) ساخته شود و فقط دکمه‌ها و state اتصال با چند خط وارد `Clients.tsx` شود.
4. **قانون بدون پکیج جدید:** اجرای کامل با امکانات موجود پروژه (`lucide-react`، `window.print()` با کلاس‌های `print:*` مشابه `ClientStatementModal.tsx`) بدون نصب هیچ کتابخانه اضافی.
5. **قانون بهینه‌سازی توکن در هوش مصنوعی (Lazy & Compact Context):** در اتصال به سیناپس/یوزر مجازی، هرگز کل آرایه `clients` یا فاکتورها به پرامپت LLM ارسال نشود؛ فقط حداکثر ۵ تا ۱۰ رکورد منطبق با جستجو و صرفاً فیلدهای ضروری (`name, companyName, phone, nationalCode, postalCode, address, lat, lng, balance`) ارسال گردد.
6. **قانون سازگاری با محیط اجرا و RTL:** استفاده از Tailwind Logical Properties (`ms-`/`me-`/`text-start`)، ممنوعیت کامل `window.open` و `window.alert` (چاپ فقط با `window.print()` + کلاس‌های `@media print` / `print:hidden`)، و حفظ تفکیک مستأجران و دسترسی‌های RBAC.
7. **قانون تأیید یک‌باره و گزارش فشرده:** اجرای تست و بیلد فقط یک‌بار در پایان (`npm run typecheck && npm run lint && npm run build` و `npm run test:core-accounting`) همراه با گزارش کوتاه فهرست فایل‌های تغییریافته و نتیجه تست‌ها.

---

## پرامپت اجرایی آماده کپی برای تیم توسعه

```text
نقش تو: مهندس ارشد Frontend و معماری UI/UX در هابینو حسابداری.
هدف: تکمیل چرخه بهره‌برداری از پروفایل و نشانی طرف‌حساب‌ها شامل:
۱) نمایش کامل مشخصات هویتی و مکانی طرف‌حساب (همراه با کد پستی، مختصات و لینک مسیریابی نقشه)،
۲) مودال شناسنامه ۳۶۰ درجه تکی + چاپ رسمی،
۳) چاپ دسته‌ای و خروجی CSV لیست طرف‌حساب‌ها (با دو قالب «گزارش مدیریتی کامل» و «برگه ارسال/پیک بدون ارقام مالی»)،
۴) دسترسی خواندنی کم‌توکن به پروفایل و نشانی طرف‌حساب‌ها برای یوزر مجازی / هوش سیناپس.

⛔ قوانین الزامی اجرا با حداقل مصرف توکن (Token-Efficiency & Surgical Rules — تخطی ممنوع):
۱. ویرایش جراحی صرف (Surgical Patch Only): فایل‌های `Clients.tsx`، `exportUtils.ts`، `synapseReasoningEngine.ts` و `SynapseVoiceChat.tsx` را کامل نخوان و بازنویسی نکن؛ فقط با `grep -n` نقاط اتصال را پیدا و Patch محدود بزن.
۲. منطقه ممنوعه (Do-Not-Touch): مطلقاً به `accountingKernel.ts`، `atomicTransactionWrapper.ts`، `invoiceSync.ts`، `supabaseSyncEngine.ts`، `OnlineAddressMapPicker*.tsx` و `server.ts` دست نزن.
۳. بدون پکیج جدید: هیچ کتابخانه npm جدیدی نصب نکن. برای چاپ از الگوی موجود `ClientStatementModal.tsx` (`window.print()` با کلاس‌های `print:hidden` و `print:*`) استفاده کن؛ استفاده از `window.open` و `window.alert` ممنوع است.
۴. مصرف حداقلی توکن در سیناپس: فقط زمانی که پرسش کاربر شامل کلیدواژه‌های طرف‌حساب/آدرس/پروفایل/تلفن/کدپستی/چاپ لیست باشد، حداکثر ۱۰ رکورد خلاصه (`name`, `companyName`, `phone`, `nationalCode`, `economicCode`, `postalCode`, `address`, `lat`, `lng`, `balance`) به `SynapseReasoningContext` تزریق شود؛ در مکالمات عادی هیچ بار اضافه‌ای اضافه نکن.
۵. رعایت RTL و RBAC: تمام استایل‌ها با Logical Properties (`ms-`, `me-`, `text-start`) و منطبق با مجوز کاربر (`hasPermission`) باشند.
۶. بررسی یک‌باره در پایان: پس از اتمام تمام تغییرات، فقط یک‌بار `npm run typecheck && npm run lint && npm run build` و `npm run test:core-accounting` را اجرا کن و گزارش نهایی را در حداکثر ۶ خط بنویس.

گام ۱ — ایجاد کامپوننت جدید `src/components/ClientProfilePrintModal.tsx`:
- یک مودال واحد با دو حالت کاری `mode: 'single' | 'directory'` بساز:
  * **حالت `single` (شناسنامه ۳۶۰ درجه تکی یک طرف‌حساب):**
    - نمایش کامل هویت (نام، نوع حقیقی/حقوقی، نام شرکت، کد ملی/شناسه ملی، کد اقتصادی، ایمیل، تلفن)،
    - نمایش بخش مکانی: نشانی کامل، کد پستی (`postalCode`)، مختصات (`lat`/`lng` یا `latitude`/`longitude`) و لینک مستقیم `<a href="https://www.openstreetmap.org/?mlat=...&mlon=...#map=16/..." target="_blank" rel="noopener noreferrer">` برای مسیریابی (در صورت وجود مختصات)،
    - نمایش خلاصه وضعیت اعتبار و مالی (مانده حساب فعلی از `getClientAccountBalance`، سقف اعتبار، وضعیت مسدودی اعتبار، تعداد فاکتورها و چک‌ها)،
    - دکمه «چاپ شناسنامه طرف‌حساب» با `window.print()` در قالب رسمی A4 و امضا/مهر سازمان.
  * **حالت `directory` (لیست قابل چاپ طرف‌حساب‌ها بر اساس `filteredClients` فعلی):**
    - انتخاب قالب چاپ در بالای مودال (با `print:hidden`):
      ۱) **نسخه مدیریتی کامل:** نام، شرکت، نوع، تلفن، کد ملی/اقتصادی، کد پستی، نشانی، مانده فعلی و وضعیت بدهکار/بستانکار.
      ۲) **برگه ارسال و پیک (بدون ارقام مالی):** نام، نام شرکت، تلفن، کد پستی، نشانی کامل و مختصات (برای تحویل کالا/پیک بدون افشای مانده مالی).
    - نمایش نام کسب‌وکار از `settings.companyName` و تاریخ چاپ در هدر صفحه چاپی + دکمه چاپ (`window.print()`) و دکمه «خروجی اکسل (CSV)».
  * اگر کاربر مجوز مالی (`hasPermission('accounting:view_reports')`) نداشت، در حالت `directory` به‌طور پیش‌فرض قالب «برگه ارسال و پیک (بدون ارقام مالی)» نمایش داده شود و ستون مانده/اعتبار پنهان بماند.

گام ۲ — افزودن تابع خروجی CSV در `src/lib/exportUtils.ts`:
- تابع `exportClientsDirectoryToCsv(clients, balancesMap, currency, includeFinancials: boolean)` را مشابه `exportClientStatementToCsv` با BOM UTF-8 (`\uFEFF`) و Escape استاندارد CSV اضافه کن تا در اکسل فارسی بدون بهم‌ریختگی حروف باز شود.

گام ۳ — اتصال غیرمزاحم در `src/components/Clients.tsx`:
- در بخش بازشوی هر ردیف (Expanded Accordion حوالی خطوط ۶۵۴ تا ۷۱۰):
  * علاوه بر `client.address`، فیلدهای `client.postalCode` (کد پستی)، مختصات (`lat/lng`) و لینک باز کردن روی نقشه (در صورت وجود مختصات) را نمایش بده.
  * کنار دکمه «مشاهده و چاپ کارت حساب تفصیلی»، دکمه **«شناسنامه و چاپ پروفایل»** را اضافه کن که مودال `ClientProfilePrintModal` را در حالت `'single'` باز کند.
- در نوار ابزار بالای لیست مشتریان:
  * دو دکمه سبک **«چاپ لیست مخاطبین»** (بازکننده `ClientProfilePrintModal` در حالت `'directory'` روی `filteredClients` فعلی) و **«خروجی CSV»** اضافه کن.

گام ۴ — دسترسی خواندنی کم‌توکن برای یوزر مجازی / سیناپس (`src/lib/agents/synapseReasoningEngine.ts` و `src/components/SynapseVoiceChat.tsx`):
- در `SynapseReasoningContext` فیلد اختیاری و فشرده `clientProfiles?: Array<{ name: string; companyName?: string; phone?: string; nationalCode?: string; postalCode?: string; address?: string; lat?: number; lng?: number; balance: number }>` اضافه کن.
- در `SynapseVoiceChat.tsx` یک فیلتر هوشمند سبک بنویس: فقط وقتی پیام/درخواست شامل کلیدواژه‌های مرتبط با طرف‌حساب/آدرس/پروفایل/مختصات/تلفن/لیست مشتریان است، بر اساس تطبیق متن یا حداکثر ۱۰ مشتری برتر، آرایه فشرده `clientProfiles` را پاس بده.
- در `synapseReasoningEngine.ts` یک هندلر خواندنی (Read-Only طبق قانون ۳ `AGENTS.md`) اضافه کن تا در پاسخ به پرسش‌هایی مثل «مشخصات/آدرس/تلفن/پروفایل فلان مشتری چیه؟» یا «لیست آدرس مشتریان را بده»، اطلاعات کامل پروفایل و نشانی (و در صورت درخواست چاپ، راهنمای باز کردن چاپ لیست) را به‌صورت دقیق و کوتاه اعلام کند (و در صورت درخواست خروجی چاپی لیست، رویداد سبک `CustomEvent('habino:open-clients-directory-print')` را در مرورگر منتشر کند یا وضعیت را گزارش دهد؛ و اگر کاربر فقط نقش محدود دارد بدون دسترسی مالی، ارقام مانده را در پاسخ صوتی افشا نکند).

تأیید نهایی پس از اجرا:
- `npm run typecheck && npm run lint && npm run build`
- `npm run test:core-accounting`
```

---

## پرامپت اصلاحی (تکمیل پروفایل ۳۶۰ درجه، پرینت تکی سریع و انتخاب فیلدهای چاپی)

> **وضعیت فعلی پس از ادغام:** فایل اشتباه مسیر (`/ClientProfilePrintModal.tsx`) به مسیر صحیح `src/components/ClientProfilePrintModal.tsx` منتقل شد و کل پروژه اکنون بدون خطا بیلد می‌شود. پرامپت زیر **فقط** ۳ اشکال کشف‌شده در تست لوکال را با ویرایش جراحی در ۲ فایل برطرف می‌کند.

```text
نقش تو: مهندس ارشد Frontend و معماری UI/UX در هابینو حسابداری.
هدف: رفع ۳ اشکال بازبینی‌شده در تست لوکال برای ماژول پروفایل و چاپ طرف‌حساب‌ها:
۱) پرینت انفرادی و سریع پروفایل هر طرف‌حساب از ردیف لیست و از داخل دفترچه،
۲) امکان تیک‌زدن/حذف دلخواه بخش‌ها و ستون‌ها در چاپ تکی و دسته‌ای (مثل حذف مانده حساب، سوابق فاکتور/چک، کد ملی/اقتصادی یا امضا و مهر)،
۳) نمایش کامل و استاندارد پروفایل ۳۶۰ درجه طرف‌حساب در سیستم (شامل یادداشت‌ها، وضعیت اعتبار و مسدودی، وضعیت فعال/غیرفعال، لینک مسیریابی نقشه و ترجمه فارسی وضعیت فاکتور و چک).

⛔ قوانین الزامی اجرا با حداقل مصرف توکن (Token-Efficiency & Surgical Rules — تخطی ممنوع):
۱. ویرایش جراحی صرف (Surgical Patch Only): فقط دو فایل `src/components/ClientProfilePrintModal.tsx` و `src/components/Clients.tsx` را ویرایش کن؛ سایر فایل‌ها (`exportUtils.ts`, `SynapseVoiceChat.tsx`, `synapseReasoningEngine.ts`, `accountingKernel.ts`, `atomicTransactionWrapper.ts`, `server.ts`) را باز نکن و دست نزن.
۲. بدون پکیج جدید: فقط با `React` و آیکون‌های موجود `lucide-react` پیاده‌سازی کن. استفاده از `window.open` و `window.alert` ممنوع است؛ چاپ فقط با مکانیزم Portal فعلی و `window.print()`.
۳. حفظ کامل RBAC: اگر `canViewFinancials` برابر `false` است، گزینه‌های مالی (مانده حساب، سقف اعتبار، مبلغ فاکتور و چک) نه‌تنها در چاپ مخفی باشند بلکه حتی قابل تیک‌زدن هم نباشند.
۴. بررسی یک‌باره در پایان: فقط یک‌بار `npm run typecheck && npm run lint && npm run build` و `npm run test:core-accounting` را اجرا کن و خروجی را در حداکثر ۵ خط گزارش بده.

گام ۱ — ارتقای `src/components/ClientProfilePrintModal.tsx`:
1. **افزودن تنظیمات انتخاب بخش‌های چاپی (Print Field/Section Toggles) با نوار `client-profile-print-actions` (مخفی هنگام چاپ):**
   - تعریف state برای بخش‌های قابل انتخاب توسط کاربر:
     * در حالت `profile` (تکی):
       - `showIdentity`: کد ملی/شناسه ملی و کد اقتصادی (پیش‌فرض `true`)
       - `showContactLocation`: تماس، ایمیل، کد پستی، نشانی و مختصات (پیش‌فرض `true`)
       - `showCreditAndNotes`: سقف اعتبار، وضعیت مسدودی و یادداشت‌ها (پیش‌فرض `true`)
       - `showBalance`: مانده حساب (پیش‌فرض `canViewFinancials`؛ در صورت `!canViewFinancials` اجباراً `false` و غیرفعال)
       - `showInvoices`: جدول آخرین فاکتورها (پیش‌فرض `true`)
       - `showChecks`: جدول آخرین چک‌ها (پیش‌فرض `true`)
       - `showFooterSignature`: فوتر امضا و مهر مجموعه (پیش‌فرض `true`)
     * در حالت `directory` (دفترچه):
       - علاوه بر پریست‌های سریع «مدیریتی کامل» و «برگه ارسال/پیک (بدون ارقام مالی)»، چک‌باکس‌های انتخاب ستون‌ها را نمایش بده تا کاربر هر ستون را مستقل روشن/خاموش کند: `شماره تماس`، `نشانی`، `کد پستی`، `مختصات`، `کد ملی/شناسه`، `مانده حساب` (فقط در صورت `canViewFinancials`)، و `امضا و مهر`.
   - دکمه «بازگشت به لیست» در حالتی که کاربر از داخل دفترچه روی چاپ تکی یک ردیف کلیک کرده باشد تا بتواند تکی چاپ کند و دوباره به لیست برگردد.
2. **تکمیل نمایش پروفایل ۳۶۰ درجه (کارت جامع طرف‌حساب):**
   - افزودن نمایش این فیلدهای جاافتاده از مدل `Client`:
     * نوع شخص (`حقیقی` / `حقوقی`) و وضعیت (`فعال` / `غیرفعال`)
     * تاریخ ثبت (`formatDate(client.createdAt ?? client.created_at)`)
     * سقف اعتبار (`client.creditLimit` یا «نامحدود») و نشانگر هشدار مسدودی اعتبار (`client.isBlockedForCredit`)
     * یادداشت‌های طرف‌حساب (`client.notes`)
   - اگر `coordinates.lat !== undefined && coordinates.lng !== undefined`: نمایش دکمه/لینک `<a href="https://www.openstreetmap.org/?mlat=${coordinates.lat}&mlon=${coordinates.lng}#map=16/${coordinates.lat}/${coordinates.lng}" target="_blank" rel="noopener noreferrer">` با برچسب «مسیریابی روی نقشه» در نمای صفحه‌نمایش (با کلاس `print:hidden` یا نمایش لینک/مختصات متنی در چاپ).
   - نگاشت وضعیت‌های انگلیسی فاکتور (`draft -> پیش‌نویس`, `pending -> در انتظار`, `paid -> پرداخت‌شده`, `cancelled -> لغو شده`, `overdue -> سررسید گذشته`) و چک (`pending -> در جریان`, `cleared -> پاس‌شده`, `endorsed -> واگذارشده`, `bounced -> برگشتی`, `cancelled -> ابطال‌شده`) به فارسی خوانا.
3. **پرینت انفرادی از داخل لیست دفترچه:**
   - در جدول حالت `directory` یک ستون اکشن با کلاس `print:hidden` و دکمه «چاپ تکی» برای هر ردیف اضافه کن که با کلیک روی آن، مودال بلافاصله همان مخاطب را در حالت `profile` تکی نمایش دهد و آماده چاپ کند.

گام ۲ — ارتقای اتصال سریع در `src/components/Clients.tsx` (تغییر جراحی محدود):
1. **دکمه مستقیم روی ردیف هر طرف‌حساب (حوالی خطوط ۶۲۸ تا ۶۵۸):**
   - کنار آیکون‌های `FileSpreadsheet` (کارت حساب تفصیلی)، `Edit3` (ویرایش) و `Trash2` (حذف)، یک دکمه آیکون‌دار جدید (با آیکون `UserCheck` یا `Printer` و `title="مشاهده پروفایل کامل و پرینت انفرادی"`) اضافه کن تا بدون نیاز به باز کردن آکاردئون هم کاربر با یک کلیک وارد پروفایل کامل و چاپ انفرادی همان طرف‌حساب شود (`e.stopPropagation(); setProfileClient(client);`).
2. **تکمیل کارت بازشوی آکاردئون (حوالی خطوط ۶۷۵ تا ۷۲۴):**
   - کنار مختصات جغرافیایی، لینک مستقیم «مسیریابی روی نقشه» را اضافه کن و در صورت وجود `client.notes`، یادداشت طرف‌حساب را نمایش بده و نام دکمه موجود را به «مشاهده و چاپ پروفایل ۳۶۰ درجه» به‌روزرسانی کن.
3. **نوار ابزار خروجی CSV (اختیاری امن):**
   - اگر `canViewFinancials` درست است، دکمه یا منوی کوچکی کنار «خروجی CSV» بگذار تا کاربر انتخاب کند «CSV کامل (با مانده)» یا «CSV دفترچه نشانی (بدون مانده)» دریافت شود.

تأیید نهایی پس از اجرا:
- `npm run typecheck && npm run lint && npm run build`
- `npm run test:core-accounting`
```

---

## پرامپت اصلاحی مرحله ۳ — یکسان‌سازی طراحی پرینت انفرادی با جدول و ستون‌های حرفه‌ای دفترچه گروهی

```text
نقش تو: مهندس ارشد Frontend و طراح سیستم‌های اداری/مالی در هابینو.
هدف: جایگزینی فرم جعبه‌ای فعلی در پرینت انفرادی (`renderClientProfile` در `src/components/ClientProfilePrintModal.tsx`) با همان ساختار جدولی رسمی، ستون‌بندی منظم و طراحی تراز نسخه گروهی (`client-profile-print-table`).

⛔ قوانین الزامی اجرا با حداقل مصرف توکن (Token-Efficiency & Surgical Rules — تخطی ممنوع):
۱. ویرایش تک‌فایل صرف: فقط و فقط فایل `src/components/ClientProfilePrintModal.tsx` (به‌خصوص تابع `renderClientProfile` و بخش چک‌باکس‌های حالت تکی) را ویرایش کن. به `Clients.tsx` و هیچ فایل دیگری دست نزن.
۲. بدون پکیج جدید و بدون `window.open` / `window.alert`: فقط از کامپوننت‌های `Th`/`Td` و کلاس `client-profile-print-table` موجود استفاده کن.
۳. حفظ ۱۰۰٪ RBAC: اگر `!canViewFinancials` است، ستون‌های مالی (`مانده حساب`, `سقف اعتبار`, `مبلغ`) به‌هیچ‌وجه رندر نشوند و تیک آن‌ها غیرفعال باشد.
۴. بررسی یک‌باره در پایان: فقط یک‌بار `npm run typecheck && npm run lint && npm run build` را اجرا کن و خروجی را در حداکثر ۴ خط گزارش بده.

دقیقاً چه چیزی را در `src/components/ClientProfilePrintModal.tsx` تغییر بده:
۱. **جایگزینی جعبه‌های `Info` تودرتو در `renderClientProfile` با جدول یکپارچه `client-profile-print-table` (هم‌شکل و هم‌ستون با جدول گروهی):**
   - **بخش اول — جدول مشخصات اصلی (دقیقاً همان ستون‌های جدول گروهی برای این یک طرف‌حساب):**
     یک `<table className="client-profile-print-table mb-4 w-full border-collapse text-xs">` بساز که دقیقاً همان ستون‌های استاندارد نسخه گروهی را (متناسب با چک‌باکس‌های انتخاب‌شده) نمایش دهد:
     * `ردیف` (`۱`)
     * `نام / مجموعه` (`client.name` + `client.companyName` + برچسب کوچک نوع شخص حقیقی/حقوقی و وضعیت فعال/غیرفعال)
     * `شماره تماس` (در صورت فعال بودن تماس/نشانی)
     * `نشانی` (در صورت فعال بودن تماس/نشانی)
     * `مختصات` (در صورت وجود و فعال بودن، همراه با لینک `print:hidden` «مسیریابی روی نقشه» زیر متن مختصات در همان سلول `Td` — بدون بیرون‌زدن از گرید)
     * `کد ملی / شناسه` (در صورت فعال بودن کدهای هویتی)
     * `کد پستی` (در صورت فعال بودن تماس/نشانی)
     * `مانده حساب` (در صورت `canViewFinancials && showBalance`، همراه با برچسب `بدهکار` / `بستانکار` / `تسویه`)
   - **بخش دوم — جدول فشرده اطلاعات تکمیلی و اعتباری (به‌جای جعبه‌های `Info` و `<section>` تودرتو):**
     زیر جدول اول، در صورت فعال بودن چک‌باکس‌های مربوطه، یک جدول رسمی `client-profile-print-table mb-4 w-full border-collapse text-xs` با چیدمان دو‌ستونی کلید/مقدار (عنوان ردیف با `Th` طوسی و مقدار با `Td` سفید) نمایش بده:
     * ردیف هویتی/اداری (در صورت `showIdentity`): `کد اقتصادی` | `تاریخ ثبت` | `ایمیل`
     * ردیف اعتبار و وضعیت (در صورت `showCreditAndNotes`): `سقف اعتبار` (فقط با `canViewFinancials`) | `وضعیت اعتبار` (`فعال` یا `مسدودیت صدور نسیه`)
     * ردیف `یادداشت‌ها` (`colSpan` کامل، فقط اگر `showCreditAndNotes` فعال باشد)
   - **بخش سوم — جداول آخرین فاکتورها و آخرین چک‌ها (اختیاری با چک‌باکس):**
     فقط به هر دو جدول کلاس `client-profile-print-table` را بده تا حاشیه‌ها، سرستون‌های `bg-slate-100` و جلوگیری از برش ردیف در چاپ (`break-inside: avoid`) دقیقاً با جدول بالا یکدست شود.
۲. **هماهنگ‌سازی چک‌باکس‌های حالت تکی با ستون‌های جدول گروهی:**
   - اگر ستونی در حالت تکی تیک آن برداشته شد (مثلاً مانده حساب، کد ملی، مختصات، کد پستی، فاکتورها، چک‌ها، یادداشت و اعتبار، امضا و مهر)، دقیقاً همان ستون یا بخش از جدول حذف شود تا خروجی چاپ تکی کاملاً تمیز و تک‌برگی بماند.
   - کامپوننت بلااستفاده `Info` را در صورت عدم نیاز حذف کن تا اخطار تایپ‌اسکریپت ایجاد نشود.

تأیید نهایی پس از اجرا:
- `npm run typecheck && npm run lint && npm run build`
```

---

## پرامپت مرحله ۴ — سگمنت‌بندی (گروه مخاطبین)، رتبه‌بندی برترین‌ها و بهینه‌سازی سرعت $O(N)$ تا چندهزار طرف‌حساب

> **تذکر معماری:** نیازی به تغییر جداول SQL یا CUDA نیست؛ گروه‌بندی از فیلد آماده `client.metadata.group` (JSONB) استفاده می‌کند و گلوگاه سرعت با پیش‌تجمیع $O(N)$، Debounce جستجو و صفحه‌بندی ۳۰/۵۰ تایی در DOM برطرف می‌شود.

```text
نقش تو: مهندس ارشد Frontend و بهینه‌سازی عملکرد React در هابینو حسابداری.
هدف: پشتیبانی روان از صدها و هزاران طرف‌حساب همراه با گروه‌بندی، جستجوی چندفیلدی پرسرعت، مرتب‌سازی مدیریتی (بیشترین بدهی، بیشترین بستانکاری، بهترین خریداران، بیشترین فاکتور) و امکان چاپ گزارش‌های برترین‌ها (مثل ۲۰ یا ۵۰ نفر اول).

⛔ قوانین الزامی اجرا با حداقل مصرف توکن (Token-Efficiency & Surgical Rules — تخطی ممنوع):
۱. ویرایش جراحی صرف: فقط سه فایل `src/components/Clients.tsx`، `src/components/ClientProfilePrintModal.tsx` و `src/lib/exportUtils.ts` را با پنجره محدود Patch کن. به `accountingKernel.ts`، `atomicTransactionWrapper.ts`، `supabaseSyncEngine.ts`، `server.ts` و فایل‌های SQL دست نزن.
۲. صفر تغییر دیتابیس: برای ذخیره گروه طرف‌حساب فقط از `client.metadata?.group` (فیلد JSONB موجود در `Client`) استفاده کن.
۳. بدون پکیج جدید و بدون `window.open` / `window.alert`.
۴. حفظ ۱۰۰٪ RBAC: گزینه‌های مرتب‌سازی و ستون‌های «جمع خرید»، «مانده بدهکار/بستانکار» فقط در صورت `canViewFinancials === true` نمایش داده و چاپ شوند.
۵. تأیید یک‌باره در پایان: فقط یک‌بار `npm run typecheck && npm run lint && npm run build` و `npm run test:core-accounting` را اجرا کن و خروجی را در حداکثر ۵ خط بنویس.

گام ۱ — بهینه‌سازی $O(N)$، گروه‌بندی، رتبه‌بندی و صفحه‌بندی در `src/components/Clients.tsx`:
1. **پیش‌تجمیع آمار طرف‌حساب‌ها در یک `useMemo` واحد (حذف حلقه‌های تودرتو $O(N \times M)$):**
   - به‌جای فراخوانی `invoices.filter(...)` و `checks.filter(...)` داخل حلقه رندر هر ردیف و به‌جای `.filter` سه‌گانه در چیپ‌های وضعیت:
     * یک `clientMetricsMap = useMemo(...)` بساز که در یک پیمایش روی `invoices` و یک پیمایش روی `checks` برای هر `clientId` این مقادیر را حساب کند:
       `{ salesTotal, salesCount, invoicesCount, checksCount, clientInvoices, clientChecks }` (در محاسبه `salesTotal` فقط فاکتورهای غیرلغو با نوع `'sale' | 'service'` جمع زده شوند و `'sale_return'` کسر گردد).
     * یک `statusCounts = useMemo(...)` بساز که در یک حلقه ساده روی `clients`، تعداد `all`, `debtor`, `creditor`, `settled` را بشمارد.
2. **گروه طرف‌حساب (Client Group) بدون تغییر SQL:**
   - در فرم ایجاد/ویرایش (`showModal` گام ۱)، یک فیلد اختیاری «گروه / دسته‌بندی مخاطب» با `<input list="habino-client-group-options">` و پیشنهادهای آماده (`مشتریان VIP`، `عمده‌فروشان`، `همکاران پخش`، `تأمین‌کنندگان`، `مشتریان پروژه‌ای`) اضافه کن و هنگام ذخیره در `metadata: { ...(editingClient?.metadata || {}), group: clientGroup.trim() || undefined }` قرار بده.
   - یک `availableGroups` یکتا از روی `clients` استخراج کن و در نوار ابزار فیلتر، کشوی «همه گروه‌ها / بدون گروه / نام گروه» بگذار؛ همچنین برچسب کوچک گروه را در ردیف مخاطب نمایش بده.
3. **جستجوی نرمال‌سازی‌شده چندفیلدی + Debounce ۱۵۰ میلی‌ثانیه‌ای:**
   - با نرمال‌سازی حروف فارسی/عربی (`ي->ی`, `ك->ک`, حذف نیم‌فاصله) و تبدیل ارقام فارسی به انگلیسی، جستجو را روی `name`, `companyName`, `phone`, `nationalCode`, `economicCode`, `postalCode`, `address`, `notes` و `metadata?.group` انجام بده (با یک state تایپ فوری + `debouncedSearchQuery` ۱۵۰ms تا هنگام تایپ بین هزاران رکورد لگ نباشد).
4. **مرتب‌سازی هوشمند مدیریتی (`sortBy`):**
   - کشوی مرتب‌سازی در نوار فیلتر اضافه کن با گزینه‌های:
     * `'default'` (ترتیب پیش‌فرض)
     * `'highest_debt'` (بدهکارترین‌ها — اولویت با مانده بدهکار بزرگ‌تر؛ اگر `!canViewFinancials` مخفی بماند)
     * `'highest_credit'` (بستانکارترین‌ها — بر اساس بیشترین طلب از ما؛ اگر `!canViewFinancials` مخفی بماند)
     * `'top_buyers'` (بهترین خریداران — بر اساس `salesTotal` نزولی؛ اگر `!canViewFinancials` مخفی بماند)
     * `'most_invoices'` (پرتراکنش‌ترین‌ها — بر اساس `invoicesCount` نزولی)
     * `'name_asc'` (الفبایی فارسی)
5. **صفحه‌بندی سبک UI (Pagination):**
   - برای جلوگیری از سنگینی DOM در ۱۰۰۰+ ردیف، لیست اصلی را صفحه‌بندی کن (`currentPage`, `pageSize` با گزینه‌های ۳۰ / ۵۰ / ۱۰۰، پیش‌فرض ۳۰) و هنگام تغییر جستجو، فیلتر یا مرتب‌سازی، `currentPage` را به `1` برگردان.
   - نوار صفحه‌بندی تمیز با تعداد کل نتایج فیلترشده و دکمه‌های «صفحه قبل / بعد» پایین لیست قرار بده (در حالی که چاپ دفترچه و خروجی CSV همچنان کل `filteredClients` مرتب‌شده را دریافت می‌کنند).

گام ۲ — پشتیبانی گزارش برترین‌ها و ستون جمع خرید در `src/components/ClientProfilePrintModal.tsx`:
- پراپ اختیاری `clientMetrics?: ReadonlyMap<string, { salesTotal: number; invoicesCount: number; checksCount: number }>` را اضافه کن (و از `Clients.tsx` پاس بده).
- در حالت `directory`:
  * یک کنترل انتخاب محدوده چاپ (`printLimit`: `'all' | '20' | '50' | '100'`) کنار گزینه‌ها اضافه کن تا کاربر بتواند سریع «۲۰ نفر اول»، «۵۰ نفر اول»، «۱۰۰ نفر اول» یا «کل لیست فیلترشده» را چاپ کند (بسیار کاربردی برای گزارش ۲۰ خریدار برتر یا ۵۰ بدهکار اول).
  * دو چک‌باکس جدید اضافه کن: `گروه مخاطب` (`showDirectoryGroup`, پیش‌فرض `true`) و `جمع فروش و تعداد فاکتور` (`showDirectorySales`, فقط وقتی `canViewFinancials === true` فعال و قابل تیک‌زدن باشد).
  * ستون‌های انتخاب‌شده را در جدول دفترچه با همان طراحی فعلی رندر کن.

گام ۳ — به‌روزرسانی سازگار `exportClientsDirectoryToCsv` در `src/lib/exportUtils.ts`:
- پارامتر اختیاری پنجم `clientMetrics?: ReadonlyMap<string, { salesTotal: number; invoicesCount: number }>` اضافه کن تا شکستگی در فراخوانی‌های قبلی ایجاد نشود؛ در صورت ارسال، ستون «گروه» و (اگر `includeFinancials` درست بود) ستون‌های «تعداد فاکتور» و «جمع فروش» نیز در خروجی CSV درج شوند.

تأیید نهایی پس از اجرا:
- `npm run typecheck && npm run lint && npm run build`
- `npm run test:core-accounting`
```

---

## پرامپت مرحله ۵ — تحلیل کالا/خدمت‌محور، بهترین تأمین‌کنندگان و پرسودترین خریداران/کارفرمایان

> **مرجع قوانین رایج و اصول معماری:**
> این پرامپت بر پایه **قوانین ۷گانه رایج پرامپت‌نویسی هابینو** (در بالای همین سند: ویرایش جراحی صرف، منطقه ممنوعه هسته حسابداری، ماژولاریته برای کاهش مصرف توکن، بدون پکیج جدید، سازگاری RTL و RBAC، و تست یک‌باره در پایان) همراه با اصول صادقانه‌ی حسابرسی مالی تدوین شده است:
> 1. **صداقت حسابداری در نبود Batch/Lot Tracking:** چون انبارداری فعلی بدون رهگیری پارتی/سریال است، برای تأمین‌کنندگان به‌جای ادعای «سود تحقق‌یافته واقعی»، شاخص دقیق **«مزیت قیمتی / حاشیه سود بالقوه»** محاسبه و با برچسب شفاف نمایش داده می‌شود.
> 2. **تفکیک تورمی نرخ خرید:** در رتبه‌بندی تأمین‌کنندگان یک کالا/خدمت، حتماً **تاریخ و نرخ آخرین خرید** در کنار **میانگین وزنی خرید** نمایش داده شود.
> 3. **حذف مالیات از سود و شفافیت COGS:** مالیات ارزش افزوده (`totalTax`) سود نیست و از مبنای محاسبه سود ناخالص مشتری حذف شود؛ همچنین اگر کالایی در فاکتور بدون `buyPrice` بود، برچسب «تخمینی / فاقد بهای خرید کامل» روی ردیف نمایش داده شود.
> 4. **حفاظت اکید RBAC:** تمامی ارقام بهای تمام‌شده، نرخ خرید و حاشیه سود فقط با مجوز `hasPermission('accounting:view_reports')` قابل مشاهده، چاپ و خروجی CSV باشند.

```text
نقش تو: مهندس ارشد Frontend و معمار تحلیل‌های مالی در هابینو حسابداری.
هدف: افزودن پنل «تحلیل سودآوری و رتبه‌بندی تأمین‌کنندگان کالا/خدمت» در ماژول طرف‌حساب‌ها با سه گزارش کلیدی:
۱) بهترین تأمین‌کنندگان هر کالا یا خدمت (بر اساس کمترین آخرین نرخ خرید، کمترین میانگین وزنی قیمت یا بیشترین حجم تأمین + تاریخ آخرین خرید)،
۲) پرسودترین خریداران و کارفرمایان (سود ناخالص تخمینی = فروش خالص بدون مالیات منهای COGS و هزینه‌های مستقیم پروژه)،
۳) تأمین‌کنندگان با بیشترین مزیت قیمتی / حاشیه سود بالقوه (مقایسه نرخ خرید تأمین‌کننده با قیمت فروش جاری و میانگین نرخ خرید کل).

⛔ قوانین الزامی اجرا با حداقل مصرف توکن (Token-Efficiency & Surgical Rules — تخطی ممنوع):
۱. منطقه ممنوعه (Do-Not-Touch): مطلقاً به `accountingKernel.ts`، `atomicTransactionWrapper.ts`، `financialAccountingEngine.ts`، `invoiceSync.ts`، `supabaseSyncEngine.ts`، `server.ts` و فایل‌های SQL دست نزن.
۲. ماژولاریته و ویرایش جراحی صرف: منطق محاسبه را در یک فایل خالص جدید (`src/lib/clientProfitabilityAnalytics.ts`) و رابط کاربری را در یک مودال مجزا (`src/components/ClientProfitabilityModal.tsx`) بساز. در `src/components/Clients.tsx` و `src/lib/exportUtils.ts` فقط با `grep -n` نقاط اتصال را پیدا و Patch محدود بزن (فایل `Clients.tsx` را کامل بازنویسی نکن).
۳. بدون پکیج جدید و بدون `window.open` / `window.alert`: فقط با امکانات موجود (`React`, `lucide-react`, `window.print()` با الگوی Portal مشابه `ClientProfilePrintModal.tsx` و خروجی CSV با BOM UTF-8).
۴. حفظ ۱۰۰٪ RBAC و تفکیک مستأجران: اگر `!canViewFinancials` است، دکمه ورود به این مودال، تمام رتبه‌بندی‌های سود/خرید و توابع خروجی CSV مالی مخفی و مسدود باشند.
۵. سازگاری RTL و تاریخ: استفاده از Tailwind Logical Properties (`ms-`, `me-`, `text-start`) و کار با داده‌های موجود `useAccounting()` (`clients`, `invoices`, `inventory`, `projects`, `settings`).
۶. تأیید یک‌باره در پایان: فقط یک‌بار `npm run typecheck && npm run lint && npm run build` و `npm run test:core-accounting` را اجرا کن و گزارش نهایی را حداکثر در ۶ خط بنویس.

گام ۱ — ایجاد موتور خالص تحلیل (`src/lib/clientProfitabilityAnalytics.ts`):
- نرمال‌ساز متن فارسی (`normalizeAnalyticsText`) برای تطبیق نام/کد کالا و خدمت بنویس.
- کلید یکتای قلم (`resolveInvoiceItemKey(item, inventory)`): اول `item.itemId || item.sourceItemId`، سپس تطبیق با `inventory` از طریق `code` یا نام نرمال‌سازی‌شده (`item.description`)، و در نهایت `name:${normalizedDescription}`.
- سه تابع خالص با پیچیدگی $O(N)$ (یک پیمایش روی فاکتورهای غیرلغو و غیرپیش‌فاکتور، با پشتیبانی اختیاری از بازه تاریخ `fromDate` و `toDate`):
  1. `extractCatalogItemsFromInvoicesAndInventory(invoices, inventory)`: لیست یکتای کالاها و خدمات قابل انتخاب در فیلتر (شامل `key`, `label`, `code`, `type: 'good' | 'service'`).
  2. `rankSuppliersForItem({ itemKey, clients, invoices, inventory, fromDate, toDate })`:
     - فقط فاکتورهای `'purchase'` و کسر `'purchase_return'` (با حذف `'cancelled'` و پیش‌فاکتورها).
     - خروجی برای هر تأمین‌کننده: `{ clientId, clientName, group, netQty, netAmount, weightedAvgUnitPrice, latestUnitPrice, latestDate, invoicesCount }`.
     - نمایش هر سه سنجه در خروجی تا مدیر تفاوت «میانگین قیمت قدیم» و «آخرین قیمت روز» را ببیند.
  3. `rankMostProfitableCustomers({ clients, invoices, inventory, projects, fromDate, toDate })`:
     - فقط فاکتورهای `'sale' | 'service'` و کسر `'sale_return'` (با حذف `'cancelled'` و پیش‌فاکتورها).
     - مبلغ فروش خالص هر فاکتور بدون مالیات محاسبه شود (`netRevenue = (grandTotal - totalTax)` برای فروش و منفی آن برای برگشت از فروش).
     - بهای تمام‌شده اقلام (COGS) دقیقاً هم‌راستا با الگوی `financialAccountingEngine`: اول `item.metadata?.buyPrice` و در نبود آن `buyPrice` کالای متناظر در `inventory` (اگر برای قلمی بهای خرید موجود نبود، `hasEstimatedCostWarning = true` ست شود). برای کارفرمایان دارای پروژه، مجموع `project.totalExpense` پروژه‌های مرتبط نیز در ستون «هزینه مستقیم پروژه» جداگانه لحاظ یا نمایش داده شود.
     - خروجی: `{ clientId, clientName, group, netRevenue, estimatedCogs, directProjectCost, estimatedGrossProfit, grossMarginPercent, invoicesCount, hasEstimatedCostWarning }`.
  4. `rankSuppliersByPriceAdvantage({ clients, invoices, inventory, fromDate, toDate })`:
     - بر اساس فاکتورهای `'purchase'` و کسر `'purchase_return'`: محاسبه جمع خرید خالص، مقایسه نرخ خرید هر قلم با `sellPrice` کالای متناظر در `inventory` برای استخراج `potentialMarginAmount = (sellPrice - unitPrice) * netQty` و مقایسه با میانگین کل نرخ خرید همان کالا (`savingsVsAvgPurchase`).
     - صرفاً با برچسب واضح «مزیت قیمتی / سود ناخالص بالقوه (بر اساس قیمت فروش جاری)».

گام ۲ — افزودن تابع خروجی CSV در `src/lib/exportUtils.ts`:
- تابع سبک `exportClientAnalyticsToCsv(filename, headers, rows)` با BOM UTF-8 (`\uFEFF`) و `escapeCsv` موجود اضافه کن (بدون دست زدن به توابع دیگر `exportUtils.ts`).

گام ۳ — ساخت مودال اختصاصی `src/components/ClientProfitabilityModal.tsx`:
- ورودی‌ها: `{ clients, invoices, inventory, projects, settings, canViewFinancials, onClose }`.
- اگر `!canViewFinancials` بود، پیام عدم دسترسی نمایش بده و هیچ داده مالی رندر نکن.
- بالای مودال (با کلاس `print:hidden`):
  * ۳ تب: `بهترین تأمین‌کنندگان کالا/خدمت` | `پرسودترین خریداران و کارفرمایان` | `تأمین‌کنندگان با بیشترین مزیت قیمتی`
  * فیلترهای سبک مشترک: بازه زمانی (`از تاریخ` / `تا تاریخ` با پاک‌سازی سریع)، انتخاب `محدوده نمایش` (`۲۰ نفر اول` / `۵۰ نفر اول` / `همه`)، دکمه `چاپ گزارش (A4)` و دکمه `خروجی CSV`.
  * در تب ۱: جستجو/انتخاب کالا یا خدمت (`searchable select` یا `input + datalist` از `extractCatalogItemsFromInvoicesAndInventory`) + انتخاب معیار مرتب‌سازی (`کمترین آخرین قیمت` | `کمترین میانگین قیمت` | `بیشترین حجم خرید`).
  * در تب ۲: مرتب‌سازی بر اساس `بیشترین سود ناخالص تخمینی` یا `بیشترین درصد حاشیه سود` + نشانگر شفاف برای ردیف‌های فاقد بهای خرید کامل (`تخمینی`).
  * در تب ۳: کادر راهنمای یک‌خطی شفاف درباره مبنای محاسبه (نبود رهگیری لات/پارتی در انبار و محاسبه بر اساس حاشیه بالقوه).
- بدنه جدول چاپی با همان استایل رسمی و خوانای `ClientProfilePrintModal` (به‌همراه تاریخ چاپ و نام مجموعه از `settings.name`).

گام ۴ — اتصال یک‌خطی و سبک در `src/components/Clients.tsx`:
- از `useAccounting()` مقادیر `inventory` و `projects` را هم دریافت کن.
- فقط وقتی `canViewFinancials === true` است، در نوار ابزار بالای `Clients.tsx` (کنار دکمه «چاپ دفترچه نشانی») یک دکمه **«تحلیل سود و تأمین‌کنندگان»** اضافه کن که `ClientProfitabilityModal` را باز کند.

تأیید نهایی پس از اجرا:
- `npm run typecheck && npm run lint && npm run build`
- `npm run test:core-accounting`
```



