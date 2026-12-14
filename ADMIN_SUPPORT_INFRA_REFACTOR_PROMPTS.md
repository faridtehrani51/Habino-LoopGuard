# پرامپت باقی‌مانده امنیت مسیرهای هوش مصنوعی در `server.ts`

> **محدوده فعلی:** مایگریشن RLS (`supabase/migrations/20261119_fix_platform_admin_tier_sre.sql`)، حذف کد متروکه در `store.tsx` و فایل‌های پیکربندی ریشه (`package.json`، `tsconfig.json`، `metadata.json`) قبلاً کامل شده‌اند. **فقط ایمن‌سازی ۴ اندپوینت هوش مصنوعی در `server.ts` باقی مانده است.**

---

## پرامپت اجرایی آماده کپی (فقط `server.ts`)

```text
نقش تو: مهندس ارشد امنیت و بک‌اند در هابینو.
هدف: احراز هویت و Rate Limit کردن ۴ مسیر هوش مصنوعی در `server.ts` بدون تغییر در فرانت‌اند و هسته حسابداری.

مسیرهای هدف در `server.ts`:
- `POST /api/ai/omni` (حوالی خط ۵۳۲۳)
- `POST /api/gemini/cashflow-insights` (حوالی خط ۵۳۳۸)
- `POST /api/gemini/categorize-transaction` (حوالی خط ۵۳۵۴)
- `POST /api/gemini/voice-synapse` (حوالی خط ۵۳۶۹)

الزامات پیاده‌سازی:
1. یک هلپر/میدل‌ور مشترک `requireAuthenticatedAiUser(req, res)` بر مبنای الگوی احراز نشست موجود در `server.ts` (`authClient.auth.getUser(accessToken)`) + Rate Limit به‌ازای `user.id` بساز تا در محیط عملیاتی (وقتی Supabase پیکربندی شده) درخواست بدون نشست معتبر با `401` رد شود (در حالت توسعه محلی بدون تنظیم Supabase، با کنترل Rate Limit روی IP اجازه عبور داشته باشد).
2. در `POST /api/gemini/voice-synapse` اطمینان حاصل کن مجوز `super_admin` و حالت حساس صوتی صرفاً از نقش واقعی استخراج‌شده از JWT معتبر (`app_metadata.role === 'super_admin'`) تایید شود و هرگز به `req.body` کلاینت اعتماد نشود.

چک‌لیست تأیید پس از اجرا:
npm run typecheck
npm run lint
npm run build
npm run test:security
npm run test:core-accounting
```

