# پرامپت مهندسی #07 — اصلاح استاندارد پیش‌فرض مجوز نقش‌ها، اعطای مجوز با تأیید کارفرما، پنهان‌سازی مطلق منوها و داشبوردهای شخصی‌سازی‌شده نقش‌محور

> **وضعیت اجرا:** تکمیل و تأیید شد ✅ — کنترل دسترسی نقش‌ها، عدم رندر ویجت‌های غیرمجاز، قالب مالک و چیدمان شخصی داشبورد با تست‌های رگرسیون و `npm run verify:release` تأیید شدند.
> **مرجع استانداردها:** `/HABINO_KNOWLEDGE_BASE.md`، `/AGENTS.md` و `/RESOLVED_ISSUES_LEDGER.md`  
> **قید طلایی هسته:** تغییر در فرمول‌های تراز دوبل، محاسبات مالیات/کاردکس و تراکنش‌های اتمیک هسته (`accountingKernel.ts`, `calculations.ts`, `atomicTransactionWrapper.ts`) **اکیداً ممنوع** است.

---

## بخش اول: جمع‌بندی رسمی جلسه بنیان‌گذار و مشاور ارشد

در جلسه بررسی حاکمیت دسترسی و تجربه کاربری نقش‌های داخلی مستأجر (`tenant_owner`، `tenant_accountant`، `tenant_cashier`، `tenant_inventory`، `tenant_auditor`) موارد زیر بررسی و تصویب شد:

### ۱. یافته‌های ممیزی بر پیش‌فرض‌های فعلی (`ROLE_DEFAULT_PERMISSIONS`)
* **نقش انباردار (`tenant_inventory`):** در وضعیت فعلی به‌اشتباه مجوز `accounting:manage_invoices` و دسترسی به ماژول فاکتورها دارد که با شرح وظایف بدون دسترسی مالی در تضاد است.
* **نقش صندوق‌دار (`tenant_cashier`):** در وضعیت فعلی به‌اشتباه مجوز `inventory:manage_stock` (نقض تفکیک وظایف فروش از کنترل موجودی انبار) و دسترسی کامل به ماژول `banks` (افشای مانده کل خزانه) دارد.
* **نقش حسابرس مستقل (`tenant_auditor`):** در وضعیت فعلی صرفاً `accounting:view_reports` دارد و به‌اشتباه از مشاهده سود (`accounting:view_profit`) و رصد فقط‌خواندنی دفتر کل (`accounting:access_ledger`) محروم مانده است.
* **نشت دیداری منوها و داشبورد:** تابع `canAccessModule` به‌جای خواندن مجوزهای واقعی کاربر (`permissions`) روی نام نقش‌ها هاردکد شده، ماتریس صفحه مدیریت کاربران فقط‌خواندنی است، و کارت‌های «سود خالص»، «بهای تمام‌شده» و «موجودی کل صندوق و بانک‌ها» در `Dashboard.tsx` بدون بررسی مجوز مشاهده سود/گزارش به همه نقش‌ها نمایش داده می‌شوند.

### ۲. مصوبات اجرایی جلسه
1. **خط مبنای استاندارد و ایمن برای پیش‌فرض ۵ نقش مستأجر (Segregation of Duties):**
   - **مالک کسب‌وکار (`tenant_owner`):** تمام ۱۱ مجوز سازمانی، مالی، انبار، مودیان و سیناپس + مرجع انحصاری تأیید و اعطای مجوز به کارکنان.
   - **حسابدار ارشد (`tenant_accountant`):** `accounting:access_ledger`, `accounting:manage_invoices`, `accounting:manage_checks`, `accounting:manage_installments`, `accounting:manage_payroll`, `accounting:view_reports`, `accounting:view_profit`, `tax:submit_mowadian`, `ai:use_synapse_cfo` — **بدون** `accounting:delete_records` (الزام ثبت سند اصلاحی)، **بدون** `tenant:*` و **بدون** `inventory:manage_stock` در پیش‌فرض سخت‌گیرانه (حفظ تفکیک انبار از حسابداری؛ قابل اعطا با تأیید کارفرما در کسب‌وکارهای کوچک). تأیید نهایی انبارگردانی همچنان در اختیار مالک و حسابدار می‌ماند.
   - **صندوق‌دار (`tenant_cashier`):** صرفاً `accounting:manage_invoices` (فروش و POS) و `accounting:manage_checks` — **حذف قطعی** `inventory:manage_stock` و **حذف** دسترسی به کل بانک‌ها/خزانه (`banks`)، سود (`accounting:view_profit`) و گزارش‌های جامع (`accounting:view_reports`). مجوز `accounting:manage_installments` به‌صورت پیش‌فرض خاموش و با تأیید کارفرما قابل اعطا است.
   - **انباردار (`tenant_inventory`):** صرفاً `inventory:manage_stock` — **حذف قطعی** `accounting:manage_invoices` و مسدودسازی دسترسی به فاکتور مالی، سود، بهای تمام‌شده و گزارش‌های مالی.
   - **حسابرس مستقل (`tenant_auditor`):** `accounting:view_reports`, `accounting:view_profit`, `accounting:access_ledger` در حالت **کاملاً فقط‌خواندنی** (`canMutateData` برای ایجاد/ویرایش/حذف قفل است) بدون هیچ مجوز عملیاتی یا تنظیمی.
2. **اعطا و سفارشی‌سازی نهایی مجوزها توسط کارفرما (`Owner-Approved Custom RBAC`):**
   - پیش‌فرض‌های بالا به‌عنوان الگوی اولیه ایمن عمل می‌کنند، اما **کارفرما (`tenant_owner`)** باید بتواند هم در سطح **الگوی پیش‌فرض نقش‌های کسب‌وکار خود** و هم به‌صورت **دانه‌بندی‌شده برای هر کاربر** مجوزها را اعطا، محدود یا به استاندارد بازنشانی کند.
   - هنگام اعطای ترکیب‌های پرریسک (مانند دادن هم‌زمان صدور فاکتور و دستکاری موجودی انبار به یک نفر یا اعطای حذف اسناد)، سیستم **هشدار کنترل داخلی** نمایش دهد و پس از تأیید کارفرما در لاگ ممیزی ثبت و در ابر ذخیره کند.
3. **پنهان‌سازی مطلق دیداری منوها (`Zero Visual Leak`):**
   - هر منو، زیرمنو، دکمه ابزار پرکاربرد و اعلان زنگوله که کاربر مجوز آن را ندارد **نباید اصلاً در DOM رندر شود** (حتی به‌صورت قفل‌شده یا غیرفعال).
4. **داشبورد، نمودارها و مانیتورهای اختصاصی و شخصی‌سازی‌شده هر نقش:**
   - هر نقش یک **داشبورد عملیاتی متناسب با وظایف و مجوزهای تأییدشده‌اش** ببیند و تمام کارت‌ها، نمودارها و مانیتورهای حساس مالی (سود، بهای تمام‌شده، مانده کل خزانه) در نبود مجوز به‌صورت کامل پنهان شوند.
   - کارفرما بتواند کاتالوگ ویجت‌ها و نمودارهای مجاز هر نقش را تعیین/تأیید کند و کاربر نیز چیدمان ویجت‌های مجاز خود را شخصی‌سازی نماید.

---

## بخش دوم: پرامپت ۱ — اصلاح استاندارد پیش‌فرض‌های RBAC، سفارشی‌سازی با تأیید کارفرما و قفل دیداری منوها

```text
نقش تو: معمار ارشد امنیت، کنترل دسترسی (RBAC) و مهندس فول‌استک (React + TypeScript + Supabase PostgreSQL) در هابینو حسابداری.
پیش‌نیاز الزامی: مطالعه کامل `/AGENTS.md`، `/HABINO_KNOWLEDGE_BASE.md` و `/RESOLVED_ISSUES_LEDGER.md` و احترام به قفل منطق هسته دوبل.

⛔ خط قرمز هسته:
به منطق محاسباتی `accountingKernel.ts`، `calculations.ts`، `atomicTransactionWrapper.ts` و فرمول‌های تراز/کاردکس دست نزن. تمام کلاس‌های جدید UI باید از Tailwind Logical Properties (`ms-`/`me-`/`text-start`) و متغیرهای تم (`--habino-surface`, `--habino-ink`, `--habino-border`, `--habino-brand`) پیروی کنند.

وظایف دقیق گام اول (اصلاح پیش‌فرض‌ها، تفویض با تأیید کارفرما و Zero Visual Leak در منوها):

۱. اصلاح پیش‌فرض‌های استاندارد در `src/lib/authEngine.ts` (و در صورت نیاز هم‌ترازی با `src/types.ts`):
- به‌روزرسانی `ROLE_DEFAULT_PERMISSIONS`:
  * `tenant_accountant`: حذف `inventory:manage_stock` از پیش‌فرض سخت‌گیرانه (مگر در صورت اعطای صریح توسط `tenant_owner`). حفظ: `accounting:access_ledger`, `accounting:manage_invoices`, `accounting:manage_checks`, `accounting:manage_installments`, `accounting:manage_payroll`, `accounting:view_reports`, `accounting:view_profit`, `tax:submit_mowadian`, `ai:use_synapse_cfo` (بدون `accounting:delete_records` و بدون `tenant:*`).
  * `tenant_cashier`: حذف قطعی `inventory:manage_stock`. فقط `['accounting:manage_invoices', 'accounting:manage_checks']` در حالت پیش‌فرض (`accounting:manage_installments` با تأیید کارفرما قابل افزودن است).
  * `tenant_inventory`: حذف قطعی `accounting:manage_invoices`. فقط `['inventory:manage_stock']`.
  * `tenant_auditor`: افزودن `'accounting:view_profit'` و `'accounting:access_ledger'` به `'accounting:view_reports'` (با حفظ قفل کامل نوشتن/حذف در `canMutateData`).
- به‌روزرسانی `ROLE_DETAILS_FA` و `DEFAULT_USERS` متناسب با ماتریس اصلاح‌شده.
- اصلاح `HabinoAuthEngine.hasPermission`:
  * رفع مشکل اتکای ناقص به آرایه قدیمی یا Fallback تک‌موردی؛ اگر `user.permissions` صریحاً توسط کارفرما ذخیره شده باشد همان ملاک قطعی باشد (با حفظ `super_admin` در پلتفرم)، و در نبود لیست سفارشی یا پروفایل قدیمی، از ماتریس مستأجر/پیش‌فرض استاندارد نقش خوانده شود.

۲. اتصال واقعی `HabinoAuthEngine.canAccessModule` به مجوزهای واقعی کاربر (`Zero Visual Leak`):
- دیگر دسترسی منوهای `tenant_cashier` و `tenant_inventory` (و سایر نقش‌ها) را به آرایه‌های ثابت نام نقش محدود نکن که مجوز نداشته باشند ولی منو را ببینند!
- قوانین دقیق اتصال ماژول به مجوز:
  * `invoices` نیازمند `accounting:manage_invoices` یا (حالت فقط‌خواندنی حسابرس با `accounting:view_reports`).
  * `checks` نیازمند `accounting:manage_checks` یا (حالت فقط‌خواندنی حسابرس با `accounting:view_reports`).
  * `installments` نیازمند `accounting:manage_installments` یا (حالت فقط‌خواندنی حسابرس با `accounting:view_reports`).
  * `banks` نیازمند `accounting:access_ledger` یا `accounting:view_reports` (بنابراین صندوق‌دار و انباردار پیش‌فرض اصلاً منوی `banks` و مانده کل خزانه را نمی‌بینند، مگر کارفرما صریحاً مجوز مربوطه را اعطا کند).
  * `ledger` و `projects` نیازمند `accounting:access_ledger`.
  * `reports` و `financial_analytics` نیازمند `accounting:view_reports`.
  * `payroll` نیازمند `accounting:manage_payroll` یا (حالت فقط‌خواندنی با `accounting:view_reports`).
  * `inventory` و `barcode_scanner` نیازمند `inventory:manage_stock` (و در فاکتور، جستجوی کالا برای صندوق‌دار بدون مجوز تغییر موجودی/تعریف کالا فعال بماند).
  * `mowadian` نیازمند `tax:submit_mowadian`.
  * `synapse` نیازمند `ai:use_synapse_cfo`.
  * `settings`, `license`, `user_management` نیازمند مجوز متناظر `tenant:manage_settings`, `tenant:manage_license`, `tenant:manage_users`.
- در `src/App.tsx`: اطمینان حاصل کن که آیتم‌های سایدبار، زیرمنوهای Flyout، میانبرهای صفحه کلید و اعلان‌های زنگوله (`smartNotifications`) صرفاً برای ماژول‌هایی رندر شوند که `canShowNavModule(moduleId)` مقدار `true` برمی‌گرداند؛ **هیچ آیتم غیرمجازی با ظاهر قفل یا غیرفعال در منو نمایش داده نشود.**
- در `src/components/Inventory.tsx` و `src/lib/store.tsx`: دسترسی عملیات انبار (تعریف/ویرایش کالا و عملیات انبارگردانی) را نیز با `hasPermission('inventory:manage_stock')` هماهنگ کن و قید تأیید نهایی شمارش انبارگردانی (`tenant_owner` / `tenant_accountant`) را در فرانت و Supabase RLS کاملاً حفظ کن.

۳. اعطا و سفارشی‌سازی مجوزها با تأیید کارفرما (`src/components/UserManagementView.tsx`, `src/lib/store.tsx` و همگام‌سازی ابری):
- ارتقای `UserManagementView.tsx` مطابق توکن‌های تم روز/شب (`--habino-surface`, `--habino-ink`, `--habino-border`, `--habino-brand`) و `ModalPortal`:
  * در فرم **تعریف کاربر جدید** و بخش **ویرایش مجوزهای کاربر موجود** (فقط برای `tenant_owner`): امکان تیک‌زدن/برداشتن تک‌تک مجوزهای مجاز مستأجر (به‌جز `platform:*`) با دکمه «بازنشانی به پیش‌فرض استاندارد نقش».
  * نمایش **هشدار شفاف تفکیک وظایف (SoD Warning)** هر زمان کارفرما بخواهد مجوزهای پرریسک را ترکیب کند (مثلاً افزودن `inventory:manage_stock` به `tenant_cashier` یا افزودن `accounting:delete_records` به پرسنل) با دکمه تأیید آگاهانه کارفرما.
  * در تب «ماتریس مجوزهای نقش‌ها»: نمایش شفاف پیش‌فرض‌های استاندارد + امکان سفارشی‌سازی پیش‌فرض نقش‌های مستأجر در سطح شرکت توسط `tenant_owner` و ذخیره در تنظیمات/جدول مستأجر و همگام‌سازی ابری.
  * ثبت رویداد ممیزی (`logSystemAuditEvent`) هنگام هر تغییر مجوز کاربر یا الگوی نقش.
- اطمینان از پایداری تغییرات `permissions` در `tenant_users` در ذخیره محلی و Supabase (و بررسی سیاست‌های RLS تا پرسنل نتوانند مجوز خودشان را تغییر دهند و فقط `tenant_owner` همان `tenant_id` مجاز به تغییر مجوز اعضای همان مستأجر باشد).

۴. تست‌ها و تأیید:
- افزودن تست‌های کامل در `scripts/run-security-and-rls-tests.ts`، `scripts/test-core-accounting-regressions.ts` و `scripts/test-ui-regressions.ts` برای:
  * پیش‌فرض دقیق هر ۵ نقش (عدم وجود `accounting:manage_invoices` برای انباردار، عدم وجود `inventory:manage_stock` و `banks` برای صندوق‌دار، دسترسی فقط‌خواندنی حسابرس به `reports`/`profit`/`ledger`).
  * اعطا و سلب سفارشی مجوز توسط کارفرما و عدم امکان خودارتقایی دسترسی توسط کارمندان.
  * `Zero Visual Leak`: عدم رندر شدن منوهای غیرمجاز در سایدبار و زنگوله برای هر نقش + بازبینی ۳ نقش واقعی (سوپرادمین، پشتیبان ۳۰ دقیقه‌ای، مستأجر مستقل).
- اجرای کامل `npm run typecheck && npm run lint && npm run build && npm run verify:release` و ثبت مورد حل‌شده در `RESOLVED_ISSUES_LEDGER.md`.
```

---

## بخش سوم: پرامپت ۲ — داشبورد، نمودارها و مانیتورهای اختصاصی و شخصی‌سازی‌شده هر نقش

```text
نقش تو: معمار رابط کاربری تحلیلی و مهندس ارشد فرانت‌اند (React + TypeScript) در هابینو حسابداری.
پیش‌نیاز: تکمیل پرامپت ۱ از بسته `#07` و مطالعه کامل `/AGENTS.md` و `/RESOLVED_ISSUES_LEDGER.md`.

⛔ قیدهای حیاتی:
1. فرمول‌های `calculateProfitAndLoss`، جریان نقدینگی و محاسبات مالی دست‌نخورده بمانند.
2. قید تست رگرسیون در `scripts/test-ui-regressions.ts` (حضور بررسی `currentUser.role === 'tenant_accountant' || currentUser.role === 'tenant_auditor'` و حفظ نبود دکمه‌های تکراری «صدور فاکتور جدید» / «ثبت چک صیادی» کنار ابزارهای پرکاربرد) حفظ شود.
3. از توکن‌های تم روز/شب (`--habino-surface`, `--habino-ink`, `--habino-border`, `--habino-accent`, `--habino-positive`) و ویژگی‌های منطقی (`ms-`/`me-`/`text-start`) استفاده شود.

وظایف دقیق گام دوم (داشبورد و مانیتورهای نقش‌محور و قابل شخصی‌سازی):

۱. حذف مطلق نشت اطلاعات مالی در `src/components/Dashboard.tsx`:
- هیچ‌کدام از کارت‌های «سود خالص دوره»، «حاشیه سود»، «بهای تمام‌شده فروش» و نمودارهای تحلیل سود نباید برای کاربرانی که مجوز `accounting:view_profit` ندارند رندر شوند.
- کارت «موجودی صندوق و بانک‌ها» و نمودارهای جامع نقدینگی/درآمد-هزینه و نسبت‌های مالی کل شرکت نباید برای کاربرانی که `accounting:view_reports` ندارند رندر شوند.
- میانبرهای داشبورد و ویجت «ابزارهای پرکاربرد من» نیز کاملاً از فیلتر `canShowModule` / `hasPermission` عبور کنند.

۲. طراحی کاتالوگ ویجت‌ها و مانیتورهای اختصاصی هر نقش (برای مثال در `src/lib/dashboardWidgetsEngine.ts` و `src/components/Dashboard.tsx`):
- تعریف یک Registry واحد از ویجت‌ها و نمودارهای داشبورد که هر ویجت دارای `id`, `titleFa`, `category ('kpi' | 'chart' | 'monitor' | 'operations')`, `requiredPermissions: UserPermission[]`, و `defaultRoles: TenantUserRole[]` باشد:
  * **نمای مالی و مدیریتی (`tenant_owner`, `tenant_accountant`):** کارت‌های فروش/بهای تمام‌شده/سود/بانک، نمودار روند درآمد و هزینه، مانیتور سررسید چک‌ها و اقساط، شاخص‌های نسبت‌های مالی، پروژه‌های فعال.
  * **نمای صندوق و فروش (`tenant_cashier`):** مانیتور فاکتورهای فروش امروز/این هفته صندوق، جمع فروش ناخالص روزانه (بدون سود و حاشیه سود)، لیست چک‌ها/وصولی‌های در شرف سررسید (در صورت داشتن مجوز) و دسترسی سریع به فروش/بارکد بدون نمایش مانده کل بانک‌ها.
  * **نمای انبار و عملیات (`tenant_inventory`):** مانیتور کالاهای کم‌موجود و نقطه سفارش، آخرین حواله‌ها و اسناد انبارداری، وضعیت شمارش‌های در انتظار تایید و دکمه‌های بارکدخوان و لیست کالا (صفر داده مالی/قیمتی سود).
  * **نمای ممیزی (`tenant_auditor`):** مانیتور سلامت تراز دوطرفه/شش‌ستونی، شاخص اسناد تاییدشده/در انتظار ممیزی، صورت خلاصه سود و زیان و دسترسی فقط‌خواندنی به گزارشات بدون دکمه‌های ثبت/تغییر.

۳. شخصی‌سازی ویجت‌ها و نمودارها با حاکمیت کارفرما:
- در تنظیمات نقش/داشبورد (قابل مدیریت توسط `tenant_owner` در تنظیمات یا مدیریت کاربران): کارفرما بتواند تعیین کند هر نقش کدام ویجت‌ها و نمودارها را در داشبورد ببیند (مشروط بر اینکه کاربر مجوز پایه آن ویجت را داشته باشد — هرگز ویجت سود برای نقش فاقد `accounting:view_profit` قابل فعال‌سازی نباشد).
- در بالای `Dashboard.tsx`: یک مودال/کشوی سبک **«شخصی‌سازی داشبورد من»** (از `ModalPortal`) که به کاربر اجازه دهد از میان ویجت‌ها و نمودارهای **مجازِ نقش خود**، موارد دلخواه را نمایش/مخفی یا مرتب کند و در تنظیمات کاربری/مستأجر ذخیره نماید.

۴. تأیید و رگرسیون:
- افزودن تست‌های خودکار در `scripts/test-ui-regressions.ts` و `scripts/test-browser-e2e.ts` برای اثبات اینکه:
  * هنگام لاگین با نقش `tenant_cashier` و `tenant_inventory`، هیچ عبارت یا رقم مربوط به «سود خالص دوره»، «بهای تمام‌شده فروش» و «موجودی صندوق و بانک‌ها» در DOM داشبورد وجود ندارد.
  * هر نقش دقیقاً ویجت‌ها، نمودارها و منوهای مجاز خود را می‌بیند و شخصی‌سازی داشبورد بدون خطای تم روز/شب کار می‌کند.
- اجرای کامل `npm run typecheck && npm run lint && npm run build && npm run verify:release` و ثبت در `RESOLVED_ISSUES_LEDGER.md`.
```
