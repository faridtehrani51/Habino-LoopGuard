# پرامپت باقی‌مانده افزونه نقشه آنلاین (`addon_geo_mapping`) — فقط قفل سرور و سهمیه در `server.ts`

> **محدوده فعلی:** تعریف افزونه (`authEngine.ts`، `licenseEngine.ts`)، کامپوننت `OnlineAddressMapPicker.tsx`، کش ۳۰ دقیقه‌ای (`getCachedMapResponse`) و محدودکننده دقیقه‌ای (`checkMapRateLimit`) قبلاً پیاده‌سازی شده‌اند. **فقط کنترل دسترسی افزونه و سهمیه ماهانه مستأجر روی دو مسیر نقشه در `server.ts` باقی مانده است.**

---

## پرامپت اجرایی آماده کپی (فقط `server.ts`)

```text
نقش تو: مهندس ارشد Full-Stack و امنیت API در هابینو.
هدف: افزودن بررسی دسترسی افزونه `addon_geo_mapping` و سهمیه ماهانه مستأجر روی مسیرهای موجود `GET /api/maps/reverse-geocode` (خط ۴۹۰۳) و `GET /api/maps/search` (خط ۵۰۲۴) در `server.ts`.

⛔ قوانین الزامی:
۱. ویرایش جراحی صرف روی `server.ts` (حوالی خطوط ۴۹۰۳ و ۵۰۲۴)؛ به کلاینت، `authEngine.ts`، `licenseEngine.ts` و هسته حسابداری دست نزن.
۲. کش فعلی (`getCachedMapResponse` با گردکردن ۴ اعشار) و `verifySupabaseBridgeTenantAccess` را حفظ کن.

وظیفه دقیق در `server.ts`:
- پیش از فراخوانی سرویس‌های نقشه در `GET /api/maps/reverse-geocode` و `GET /api/maps/search`، یک هلپر سبک `enforceMapAddonAndQuota(auth, tenantId, res)` اضافه و صدا بزن که:
  1. **بررسی دسترسی افزونه (Entitlement Guard):** در محیط عملیاتی وقتی Supabase متصل است، بررسی کند پلن فعال مستأجر برابر `'enterprise'` بوده یا `'addon_geo_mapping'` در `active_addons` مستأجر وجود داشته باشد (در تست محلی بدون تنظیم Supabase با لاجیک سازگار عبور کند). در غیر این صورت پاسخ `403` با `{ available: false, reason: 'ADDON_REQUIRED', addonId: 'addon_geo_mapping' }` بدهد.
  2. **سهمیه ماهانه به‌ازای مستأجر:** شمارنده مصرف ماهانه (`MAP_MONTHLY_QUOTA_PER_TENANT` با پیش‌فرض `2500` در ماه به‌ازای کلید `tenantId + YYYY-MM`) را در کنار `checkMapRateLimit` اعمال کند و در صورت عبور از سقف ماهانه پاسخ `429` با `{ available: false, reason: 'MAP_QUOTA_EXCEEDED' }` بدهد (درخواست‌های پاسخ‌داده‌شده از کش `cached: true` سهمیه مصرف نکنند).

تأیید پس از اجرا:
- `npm run typecheck && npm run lint && npm run build`
- `npm run test:license-entitlements && npm run test:security`
```

