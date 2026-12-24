# معماری حلقه بسته مهندسی نرم‌افزار هوش مصنوعی (Closed-Loop Engineering Harness)

این ماژول ترکیب ساختاری **عیب‌یاب (Diagnostic)** و **رودمپ (Roadmap)** را به صورت یک چرخه تکرارشونده و آماده جداسازی به عنوان یک پروژه متن‌باز مستقل روی GitHub فراهم می‌کند.

## ۱. اصل معماری: هسته مستقل از پروژه

| لایه | فایل | وابستگی به هابینو |
| :--- | :--- | :--- |
| **هسته خالص (Core)** | `src/lib/engineeringLoopCore.ts` | **صفر** — بدون DOM، بدون فریم‌ورک، بدون منطق حسابداری یا اسرار |
| **خط فرمان مستقل (CLI)** | `scripts/eng-loop.ts` | **صفر** در منطق اصلی؛ صرفاً با تنظیمات پیش‌فرض و قابل جایگزینی با فلگ‌ها |
| **آداپتور هابینو** | `src/lib/habinoEngineeringLoopAdapter.ts` | نگاشت لایه‌های `autonomousFaultDetectionEngine` و اتصال به `roadmapEngine.ts` |
| **رابط مدیریت `/admin`** | `src/components/EngineeringLoopPanel.tsx` | منحصراً داخل `DiagnosticModule` و `RoadmapStudio` (ممنوعیت مطلق در فضای مستأجر) |

برای انتقال به یک مخزن مستقل در GitHub کافی است `src/lib/engineeringLoopCore.ts`، `scripts/eng-loop.ts` و `scripts/test-engineering-loop.ts` را بدون هیچ تغییر در منطق هسته کپی کنید و فایل تنظیمات پروژه جدید را با `eng-loop init --project-id=... --lang=en|fa` بسازید.

## ۲. چرخه وضعیت و گیت‌های کیفیت اجباری

```text
detected → prompt_ready → fix_in_progress → awaiting_test → awaiting_approval → resolved
```

1. **قانون `No Test, No Close`:** انتقال به `resolved` بدون ثبت `regressionTestRef` و `regressionTestPassed: true` رد می‌شود (هم در CLI و هم در UI).
2. **گیت تأیید انسانی (`Human-in-the-Loop`):** انتقال به `resolved` نیازمند `humanApproved: true` است. هیچ اسکریپتی مجاز به بستن خودکار باگ بدون تأیید انسان نیست.
3. **الزام مستندسازی:** `rootCause` (علت ریشه‌ای) و `fixSummary` (خلاصه نحوه رفع) پیش از بستن الزامی است.
4. **بازگشایی خودکار رگرسیون:** اگر یک Probe که قبلاً `resolved` شده در اجرای بعدی دوباره `warning` یا `critical` شود، رکورد به صورت خودکار به `detected` برمی‌گردد و `reopenCount` افزایش می‌یابد.
5. **قفل گیت عرضه:** تا زمانی که حتی یک باگ `P0` باز وجود داشته باشد، `releaseGate` روی `blocked` قرار می‌گیرد.

## ۳. دستورات CLI (`npm run eng-loop -- ...`)

```bash
# ۱) راه‌اندازی دفتر JSON واحد
npm run eng-loop -- init --project-id=habino-accounting --project-name="هابینو حسابداری" --lang=fa

# ۲) ثبت دستی یک مورد جدید
npm run eng-loop -- add --title="شرح باگ" --severity=P1 --module=ledger --files="src/components/Ledger.tsx" --milestone="v1-ledger-hub"

# ۳) ورود خودکار یافته‌های گزارش QA یا خروجی عیب‌یاب
npm run eng-loop -- ingest-qa --input=artifacts/qa-reports/latest.json

# ۴) تولید قطعی صف پرامپت، دفترچه باگ Markdown و برنامه همگام‌سازی رودمپ
npm run eng-loop -- sync

# ۵) بستن باگ با رعایت گیت تست و تأیید انسانی (بدون هر کدام exit code غیرصفر می‌دهد)
npm run eng-loop -- resolve --bug=BUG-0001 --root-cause="..." --fix="..." --test="npm run test:eng-loop" --passed=true --approved=true --approved-by="Farid Tehrani"

# ۶) وضعیت خلاصه و گیت عرضه (در حالت --strict با وجود P0 باز خطا می‌دهد)
npm run eng-loop -- status --strict
```

## ۴. همزیستی با دفترهای انسانی موجود

این حلقه **به‌هیچ‌وجه** فایل‌های انسانی `docs/BUG_NOTEBOOK.md` و `RESOLVED_ISSUES_LEDGER.md` را به صورت خودکار بازنویسی نمی‌کند. خروجی‌های تولید‌شده در `artifacts/engineering-loop/` قرار می‌گیرند تا بنیان‌گذار پس از بازبینی انسانی، موارد نهایی را به دفترهای رسمی منتقل یا ارجاع دهد.
