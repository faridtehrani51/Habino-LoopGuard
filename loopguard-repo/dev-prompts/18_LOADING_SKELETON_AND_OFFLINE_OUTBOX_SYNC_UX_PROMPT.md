# پرامپت ۱۸ — الگوی یکپارچه بارگیری (Skeleton UI) و نشانگر وضعیت صف آفلاین (Outbox Sync UX)

> **پروژه:** `Hubino-accounting` (هابینو حسابداری)  
> **وضعیت:** در صف اجرا  
> **پیش‌نیاز مطالعه اجباری:** `/AGENTS.md`، `/HABINO_KNOWLEDGE_BASE.md`، `/RESOLVED_ISSUES_LEDGER.md`  
> **مرز سخت و غیرقابل‌تخطی:**  
> بدون **هیچ‌گونه تغییر** در منطق مالی و تراز دوبل، سیاست‌های RLS، مایگریشن‌های SQL، توابع RPC، معماری/منطق صف آفلاین مرورگر (`src/lib/offlineOutboxQueue.ts`) یا چرخه همگام‌سازی `src/lib/store.tsx`، و **بدون افزودن هیچ وابستگی npm جدید**.

---

## ۱. هدف و وضعیت فعلی شناسایی‌شده در مخزن

1. **بارگیری صفحات و لیست‌ها:** در بخش‌هایی مانند `src/components/TenantCrm.tsx` (خطوط `1044` و `1264`) و `Suspense`های `src/App.tsx` (خطوط `978`، `1019`، `1090`، `2035`، `2065`) صرفاً متن ساده یا اسپینر نمایش داده می‌شود و الگوی یکپارچه **Skeleton UI هم‌شکل** وجود ندارد.
2. **نشانگر صف آفلاین (`src/components/OutboxSyncBadge.tsx`):**
   - در حالت `isSyncing` (خط `285`)، آیکون `RefreshCw` به رنگ کهربایی (`text-amber-600`) است و شمارنده اقلام باقی‌مانده نمایش داده نمی‌شود.
   - در حالت انتظار (خطوط `287` و `302`)، از `animate-bounce` روی `CloudUpload` و `animate-ping` روی نقطه کهربایی استفاده شده که باعث شلوغی و پرش بصری می‌شود.
   - در حالت خطا/تعارض (`failedItems.length > 0`)، نشانگر مجزای هشدارِ ایستا و قابل‌کلیک برای بازکردن مستقیم پنجره بررسی تعارض/تلاش مجدد وجود ندارد.
   - پنجره جزئیات صف (خط `332`) از `createPortal` خام و رنگ‌های ثابت روشن (`bg-white`، `shadow-2xl`) به‌جای `ModalPortal.tsx` و توکن‌های `--habino-*` استفاده می‌کند.
   - در `src/index.css` هنوز قاعده سراسری `prefers-reduced-motion` و انیمیشن shimmer ملایم وجود ندارد.

---

## ۲. پیاده‌سازی Skeleton UI هم‌شکل برای لیست‌ها، جدول‌ها و ماژول‌ها

### الف) زیرساخت مشترک (`src/components/common/SkeletonUI.tsx` + `src/index.css`)
- افزودن کلاس کمکی سبک در `src/index.css` (مثلاً `.habino-skeleton`) با:
  - شیب بسیار ملایم (Shimmer) هماهنگ با توکن‌های تم پویا (`--habino-surface-secondary`، `--habino-surface-hover`، `--habino-border`) در **لایت‌مود و دارک‌مود**.
  - بدون سایه سنگین (`shadow-none`) و کاملاً کم‌نویز.
  - پشتیبانی صریح از `@media (prefers-reduced-motion: reduce)` که حرکت shimmer و انیمیشن‌ها را غیرفعال کرده و سطح ایستا و خوانا نمایش می‌دهد.
- ساخت کامپوننت کوچک و قابل‌استفاده مجدد `src/components/common/SkeletonUI.tsx` شامل:
  - `TableSkeleton` (سربرگ + `rows` ردیف با ستون‌های متناسب و حفظ `min-w-*` شرح)
  - `ListSkeleton` (کارت‌های/ردیف‌های بارگیری لیست با چیدمان `dir="rtl"`)
  - `PageSkeleton` (هدر + کارت‌های خلاصه + جدول/پنل برای `Suspense`های اصلی)
  - تمام ظرف‌های اسکلت باید دارای `aria-busy="true"` و `role="status"` با `aria-live="polite"` و برچسب خوانای صفحه (`sr-only`: «در حال بارگذاری اطلاعات...») باشند.

### ب) اتصال دقیق در صفحات هدف (با حفظ ۱۰۰٪ منطق و فیلترهای فعلی)
- **فاکتورها:** `src/components/Invoices.tsx` (در زمان بارگیری اولیه/تغییر واکشی در صورت خالی بودن داده فعلی).
- **دفتر کل:** `src/components/Ledger.tsx` (ردیف‌های جدول و کارت‌های خلاصه هم‌شکل در زمان بارگیری اولیه).
- **طرف‌حساب‌ها و انبار:** `src/components/Clients.tsx` و `src/components/Inventory.tsx` (تنها در صورت وجود حالت بارگیری اولیه بدون داده).
- **CRM / گفت‌وگوی داخلی:** `src/components/TenantCrm.tsx` — جایگزینی متن «در حال بارگذاری پرونده‌ها…» (خط `1044`) و «در حال دریافت رخدادها…» در `TenantCrmAuditLogs` (خط `1264`) و بارگیری تایم‌لاین پیام‌ها با `ListSkeleton` / `TableSkeleton`.
- **Fallbackهای `Suspense` در `src/App.tsx`:** ارتقای خطوط `978`، `1019`، `1090`، `2035` و `2065` به `PageSkeleton` مینیمال هماهنگ با تم پویا.
- **قانون طلایی حالت خالی:** **حالت خالی مینیمال** فقط زمانی نمایش داده شود که بارگیری به پایان رسیده (`!loading`) و هیچ داده‌ای وجود ندارد (`items.length === 0`). اگر داده در صفحه موجود است و بازخوانی در پس‌زمینه رخ می‌دهد، اسکلت روی داده موجود نیفتد تا پرش چیدمان ایجاد نشود.

---

## ۳. بازطراحی نشانگر وضعیت صف آفلاین (`src/components/OutboxSyncBadge.tsx`)

> **تأکید:** هیچ تغییری در `src/lib/offlineOutboxQueue.ts` و منطق ارسال/تلاش مجدد/تشخیص خطا داده نشود؛ صرفاً لایه نمایشی و دسترسی‌پذیری `OutboxSyncBadge.tsx` بر اساس وضعیت واقعی صف (`isSyncing`، `pendingItems`، `failedItems`، `navigator.onLine`، `offlineOutbox.getBeforeTenantFlushBlockReason(activeTenantId)` و `item.errorMessage`) اصلاح شود. همچنین مخفی‌بودن کامل این نشانگر در جلسه **فقط‌خواندنی پشتیبان (`isReadOnlySupportSession`)** عیناً حفظ گردد.

چهار حالت واضح و بدون ابهام (حذف کامل `animate-bounce` و `animate-ping`):

1. **همگام (صف خالی و بدون خطا):**
   - آیکون ایستا `CheckCircle2` با متن کوتاه `همگام` و استایل مینیمال متناسب با `--habino-surface-secondary` و `--habino-border`.
2. **در حال ارسال (`isSyncing === true`):**
   - فلش‌های دایره‌ایِ چرخان (`RefreshCw` با `animate-spin` و غیرفعال‌شدن چرخش در `prefers-reduced-motion`).
   - هایلایت **سبز ملایم** (`emerald` سازگار با لایت/دارک) + **شمارنده دقیق اقلام باقی‌مانده** (مثلاً `در حال ارسال · ۳ مورد`).
3. **در انتظار / قطع ارتباط / معلق (`!isSyncing` و نبود خطای شکست/تعارض):**
   - **آیکون ایستا (کاملاً بدون چرخش، پرش یا پالس!):**
     - در صورت آفلاین بودن مرورگر (`!isOnline` با listener روی رویدادهای `online`/`offline`): آیکون ایستای `WifiOff` + برچسب دقیق مثل `قطع ارتباط · ۴ در صف`.
     - در صورت معلق/نیازمند ورود (`getBeforeTenantFlushBlockReason(activeTenantId)`): آیکون ایستای `PauseCircle` یا `Clock` + برچسب دقیق مثل `معلق · ۴ در صف`.
     - در حالت انتظار عادی: آیکون ایستای `CloudUpload` + برچسب دقیق مثل `در انتظار · ۴ در صف`.
4. **خطا یا تعارض نسخه (`failedItems.length > 0` یا متن خطا/تعارض در `errorMessage` مثل `conflict`/`تعارض`/`version`):**
   - **آیکون هشدار ایستا و قابل‌کلیک** (`AlertTriangle` بدون چرخش/پالس) که مستقیماً پنجره جزئیات صف (`setDrawerOpen(true)`) را باز می‌کند.
   - نمایش تعداد موارد نیازمند رسیدگی و دکمه/اقدام مستقیم داخل نشانگر یا کشوی جزئیات: **«تلاش مجدد»** (متصل به `handleManualSync` / `handleRetrySingleItem`) و **«بررسی تعارض»** (بازکردن ردیف دارای خطا/تعارض در پنجره جزئیات با متن دقیق `errorMessage`).

### انطباق استایل پنجره جزئیات صف
- تبدیل `createPortal(...)` خام (خط `332`) به **`src/components/common/ModalPortal.tsx`** (رعایت قفل اسکرول `html`+`body` در Audit #9 و ایزوله‌سازی پس‌زمینه در Audit #10).
- جایگزینی رنگ‌های هاردکدشده روشن (`bg-white`، `bg-slate-50`، `shadow-2xl`) با توکن‌های تم پویا در `src/index.css` (`--habino-surface`، `--habino-surface-secondary`، `--habino-border`، `--habino-ink`، `--habino-ink-muted`، `--habino-accent`) بدون سایه سنگین.
- استفاده از `ConfirmDialog.tsx` برای تأیید حذف تکی یا پاک‌سازی آیتم‌های ناموفق (در صورت وجود هر تأیید بومی).
- دکمه‌های استاندارد و هم‌تناسب (`px-3.5 py-2 text-xs rounded-lg` — عبور کامل از `ui-oversized-action-button`).

---

## ۴. قرارداد دسترسی‌پذیری و ظاهر (الزامی)

- **`prefers-reduced-motion: reduce`:** توقف خودکار shimmer اسکلت‌ها و چرخش `RefreshCw` بدون حذف اطلاعات متنی وضعیت.
- **نواحی زنده (Live Regions):** وجود `role="status"` و `aria-live="polite"` روی ناحیه اعلام وضعیت همگام‌سازی صف و پیام‌های بارگیری/خالی‌بودن.
- **تم روشن و تیره:** تست بصری و کنتراست در هر دو حالت لایت‌مود و دارک‌مود با توکن‌های `--habino-*` (بدون رنگ‌های ثابت یا سایه‌های سنگین).
- **RTL و ارقام فارسی:** رعایت `dir="rtl"` و نمایش شمارنده‌ها با `toPersianDigits`.

---

## ۵. تست، بازبینی ۳ نقشه و تحویل

### بازبینی بر اساس ۳ نقش واقعی
1. **سوپرادمین خارج از مستأجر:** عدم بروز خطا یا نمایش صف مستأجران دیگر.
2. **پشتیبان در پنجره ۳۰ دقیقه‌ای فقط‌خواندنی:** پنهان‌ماندن کامل `OutboxSyncBadge` و نمایش سالم اسکلت/حالت خالی بدون دکمه نوشتن.
3. **کاربر مستقل مستأجر:** نمایش صحیح هر ۴ حالت `OutboxSyncBadge` و اسکلت بارگیری در لایت‌مود، دارک‌مود و موبایل (عرض ۳۷۵px).

### خروجی تحویل تیم توسعه
- **فهرست دقیق فایل‌های تغییریافته / ایجادشده**
- تأیید **صفر وابستگی جدید** (`package.json` بدون تغییر)
- تأیید **صفر تغییر** در منطق مالی، RLS، RPC و `src/lib/offlineOutboxQueue.ts`
- پاس‌شدن کامل:
```bash
npm run typecheck
npm run lint
npm run build
npm run test:ui-regressions
npm run test:security
npm run verify:release
```
*(همچنین اسکن سختگیرانه `Habino LoopGuard`: `scan-ui --strict` بدون خطا و ثبت هر باگ احتمالی کشف‌شده همراه با تست رگرسیون در `/RESOLVED_ISSUES_LEDGER.md`.)*
