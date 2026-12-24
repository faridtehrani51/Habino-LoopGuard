# راهنمای ساخت سناریوهای تست با داده مصنوعی در **Habino LoopGuard** (ویژه هر نرم‌افزار)

> **اصل بنیادین جداسازی:** `Habino LoopGuard` کاملاً **عمومی و مستقل از دامنه** است. هیچ فرمول یا منطق اختصاصی (مثلاً حسابداری، فروشگاه، نوبت‌دهی یا حقوق‌ودستمزد) نباید داخل پوشه `/ai-engineering-loop/` نوشته شود.  
> هسته عمومی (`src/scenarioRunner.ts`) فقط موتور اجرا، مولد اعداد تصادفی قطعی (`seed`)، دسته‌بندی خطا و تولید گزارش بازتولیدپذیر را فراهم می‌کند؛ و **هر پروژه** پک سناریوی اختصاصی خودش را در بیرون از لوپ گارد می‌سازد و به این موتور متصل می‌کند.

---

## ۱. چرا داده مصنوعی (Synthetic) به‌جای داده واقعی؟

- **امنیت و حریم خصوصی:** تست‌ها هرگز به دیتابیس یا اطلاعات مشتریان واقعی دست نمی‌زنند.
- **بازتولیدپذیری ۱۰۰٪:** با ثبت یک عدد `seed` ثابت، هر باگ دقیقاً با همان ورودی در کامپیوتر هر برنامه‌نویس یا CI دوباره بازتولید می‌شود.
- **شکار زودهنگام حالات مرزی:** سناریوهایی که در داده واقعی ممکن است ماه‌ها رخ ندهند (مقدار `0`، پرداخت جزئی، گردکردن اعشار، فیلدهای `null`، تاریخ هم‌روز، تغییر نرخ در مرز دوره) در هر بار اجرا تست می‌شوند.

---

## ۲. ساختار ۴مرحله‌ای یک سناریوی استاندارد

هر سناریو در `src/scenarioRunner.ts` از ۴ جزء تشکیل می‌شود:

1. **`generateFixture(ctx)`** — تولید داده مصنوعی ایزوله فقط درون حافظه (`In-Memory`) با استفاده از `ctx.rng` (هرگز `Math.random()` مستقیم استفاده نکنید تا نتیجه قابل‌تکرار بماند).
2. **`execute(fixture, ctx)`** — اجرای عملیات واقعی نرم‌افزار روی داده مصنوعی (بدون نوشتن در دیتابیس عملیاتی).
3. **`invariants`** — آرایه‌ای از بررسی‌های مستقل در ۵ دسته کلیدی:
   - **`math_oracle`:** محاسبه نتیجه مرجع با **فرمول مستقل** (کپی‌نکردن فرمول داخل کد اصلی!).
   - **`semantic_metadata`:** بررسی صحت معنایی فیلدها فراتر از عدد (مثلاً خالی نبودن نام، نوع سند، عنوان تفصیلی یا نبود تکرار پیشوند).
   - **`serializer_roundtrip`:** عبور دادن خروجی از تابع تبدیل/ذخیره‌سازی (`DTO` / `Mapper` / `Normalizer`) تا هیچ فیلد حیاتی در مسیر ارسال به دیتابیس یا API بی‌صدا حذف یا `null` نشود.
   - **`lifecycle`:** اجرای چرخه کامل (ایجاد ← ویرایش/پرداخت جزئی ← لغو/حذف) و اثبات نبود رکورد یتیم و بازگشت دقیق وضعیت.
   - **`security_boundary`:** اثبات عدم نشت داده بین کاربران/مستأجران یا قفل‌بودن عملیات نوشتنی در حالت فقط‌خواندنی.
4. **گزارش و اتصال به چرخه بسته:** فراخوانی `formatScenarioReportMarkdown(report)` یا `scenarioFailuresToFindings(report)` برای تبدیل خطاها به یافته‌های قابل پیگیری در `LoopGuard`.

---

## ۳. الگوی کد قابل استفاده در هر پروژه

```ts
import {
  runScenarioSuite,
  formatScenarioReportMarkdown,
  type ScenarioDefinition
} from './ai-engineering-loop/src/scenarioRunner';

// مثال عمومی: محاسبه سبد خرید فروشگاهی (کاملاً قابل تعویض با هر دامنه‌ای)
const pricingScenario: ScenarioDefinition<
  { unitPrice: number; qty: number; discountPercent: number },
  { total: number; payload: Record<string, unknown> }
> = {
  id: 'cart_pricing_and_serializer',
  title: 'Checkout pricing oracle and API payload round-trip',
  tags: ['pricing', 'roundtrip'],
  iterations: 50,
  generateFixture: ({ rng }) => ({
    unitPrice: rng.int(10_000, 500_000),
    qty: rng.int(1, 20),
    discountPercent: rng.pick([0, 5, 10, 15, 25])
  }),
  execute: (fixture) => {
    const raw = fixture.unitPrice * fixture.qty;
    const total = Math.round(raw * (1 - fixture.discountPercent / 100));
    const payload = { total, qty: fixture.qty, discount_percent: fixture.discountPercent };
    return { total, payload };
  },
  invariants: [
    {
      id: 'independent_total_oracle',
      title: 'Total matches independent calculation',
      category: 'math_oracle',
      severity: 'critical',
      check: (f, r) => {
        const expected = Math.round((f.unitPrice * f.qty * (100 - f.discountPercent)) / 100);
        return { passed: r.total === expected, expected, actual: r.total };
      }
    },
    {
      id: 'payload_keeps_discount',
      title: 'Serialized API payload preserves discount_percent',
      category: 'serializer_roundtrip',
      severity: 'critical',
      check: (f, r) => ({
        passed: r.payload.discount_percent === f.discountPercent,
        expected: f.discountPercent,
        actual: r.payload.discount_percent
      })
    }
  ]
};

const report = await runScenarioSuite([pricingScenario], {
  packName: 'my-app-scenarios',
  seed: 20261224
});

console.log(formatScenarioReportMarkdown(report));
if (report.criticalFailures > 0) process.exit(2);
```

---

## ۴. ۵ قانون طلایی هنگام نوشتن سناریو برای هر نرم‌افزار

1. **هرگز از فرمول خود برنامه برای نوشتن `oracle` استفاده نکنید** — اگر فرمول برنامه اشتباه باشد، کپی‌کردن آن در تست همان اشتباه را تأیید می‌کند.
2. **فقط عدد نهایی را چک نکنید** — بسیاری از باگ‌های خطرناک در نام، وضعیت، برچسب، کلید خارجی، تاریخ و تبدیل فیلد به دیتابیس (`null` شدن ناخواسته) رخ می‌دهند.
3. **همیشه یک تست Round-Trip از Mapper/Serializer داشته باشید** — ورودیِ قبل از ارسال و خروجیِ بعد از نرمال‌سازی را با هم مقایسه کنید.
4. **برای هر باگ واقعی که در تولید پیدا شد، یک سناریوی دائمی اضافه کنید** — با این کار همان دسته خطا هرگز برنمی‌گردد.
5. **داده مصنوعی را فقط در حافظه یا Staging اجرا کنید** — تزریق داده تستی در حساب‌های واقعی اکیداً ممنوع است.

---

## ۵. پرامپت آماده برای ساخت پک سناریو توسط هوش مصنوعی (برای هر پروژه)

متن زیر را کپی کنید و فقط بخش `[نام و دامنه نرم‌افزار]` را تغییر دهید:

```text
برای نرم‌افزار [نام و دامنه نرم‌افزار] یک پک سناریوی تست مبتنی بر داده مصنوعی و ایزوله (بیرون از پوشه /ai-engineering-loop/) بساز که از runScenarioSuite در ai-engineering-loop/src/scenarioRunner.ts استفاده کند.

قوانین الزامی:
1. هسته عمومی /ai-engineering-loop/ را به هیچ منطق اختصاصی پروژه آلوده نکن.
2. تمام داده‌ها فقط در حافظه (In-Memory) و با ctx.rng (قطعی و بدون Math.random) تولید شوند؛ هیچ داده واقعی خوانده یا نوشته نشود.
3. برای هر جریان حیاتی پروژه حداقل یک سناریو بساز که شامل این ۴ دسته invariant باشد:
   - math_oracle (محاسبه مستقل بدون کپی‌کردن کد اصلی)
   - semantic_metadata (صحت عنوان، وضعیت، ارجاع و نبود مقدار خالی/تکراری اشتباه)
   - serializer_roundtrip (اطمینان از گم‌نشدن فیلدهای حیاتی در تبدیل به API/DB)
   - lifecycle (چرخه ایجاد ← تغییر/پرداخت جزئی ← لغو/حذف بدون رکورد یتیم)
4. حداقل یک تست مرزی (صفر، مقدار بزرگ، داده ناقص، تاریخ هم‌روز یا تغییر نرخ بین دوره‌ها) اضافه کن.
5. گزارش نهایی را با formatScenarioReportMarkdown چاپ کن و با فلگ --strict در صورت وجود خطای critical با exit code 2 متوقف شو.
```
