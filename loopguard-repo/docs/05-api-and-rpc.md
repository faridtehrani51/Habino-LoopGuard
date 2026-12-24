# مرجع `API` و توابع `RPC` (`docs/05-api-and-rpc.md`)

> تمامی مسیرهای زیر مستقیماً از `server.ts` و توابع `PostgreSQL` از `supabase_master_production_migration.sql` و `supabase/migrations/*.sql` استخراج شده‌اند. جزئیات دقیق `schema` پاسخ برخی مسیرهایی که در این بررسی خط‌به‌خط باز نشده‌اند، با `«نیازمند بررسی دقیق در کد»` مشخص شده است.

---

## ۱. مسیرهای `Express API` (`server.ts`)

### الف) سلامت، پیکربندی و همگام‌سازی داده

| متد و مسیر | خط در `server.ts` | نقش / احراز هویت | ورودی / خروجی کلیدی | Idempotency / خطاهای اصلی |
|---|---|---|---|---|
| `GET /api/health` | `838` | عمومی | خروجی وضعیت سلامت سرور | `«نیازمند بررسی»` |
| `GET /api/config/supabase` | `846` | عمومی (بدون افشای `service_role`) | دریافت تنظیمات اتصال عمومی | — |
| `POST /api/config/supabase` | `857` | بررسی داخل هندلر | به‌روزرسانی پیکربندی اتصال | `«نیازمند بررسی»` |
| `GET /api/supabase/ping` | `881` | بررسی اتصال | آزمایش دسترسی به `Supabase` | — |
| `POST /api/supabase/data/fetch` | `1275` | `Bearer JWT` (`«نیازمند بررسی دقیق گارد»`) | دریافت داده‌های مستأجر | — |
| `POST /api/supabase/data/sync-client` | `1385` | مستأجر احرازشده | همگام‌سازی طرف حساب | `OCC` / خطای `4xx`/`5xx` |
| `POST /api/supabase/data/sync-inventory` | `1650` | مستأجر احرازشده | همگام‌سازی کالا/انبار | `«نیازمند بررسی»` |
| `POST /api/supabase/data/sync-invoice` | `1794` | مستأجر احرازشده | ثبت/به‌روزرسانی فاکتور از طریق `RPC` اتمیک | `LEDGER_UNBALANCED`، `INVALID_INVOICE`، `INVALID_TENANT` |
| `POST /api/supabase/data/push` | `1907` | مستأجر احرازشده | ارسال دسته‌ای تغییرات صف آفلاین | `«نیازمند بررسی»` |
| `POST /api/supabase/data/sync-entries` | `2137` | مستأجر احرازشده | همگام‌سازی اسناد `accounting_entries` | `«نیازمند بررسی»` |
| `POST /api/supabase/data/delete-entries` | `2170` | مستأجر احرازشده | حذف اسناد دفتر کل | `«نیازمند بررسی»` |
| `POST /api/supabase/data/delete-client` | `2224` | مستأجر احرازشده | حذف طرف حساب (با رعایت قیود `FK`) | — |
| `POST /api/supabase/data/sync-equity` | `2337` | مستأجر احرازشده | همگام‌سازی حقوق صاحبان سهام | — |
| `POST /api/supabase/purge-financial-data` | `2718` | `handleFactoryResetPurge` (`Bearer` اجباری) | ریست فکتوری مالی مستأجر | `401` در نبود `Bearer` |
| `POST /api/tenant/factory-reset` | `2719` | `handleFactoryResetPurge` (`Bearer` اجباری) | ریست فکتوری مستأجر | `401` در نبود `Bearer` |
| `GET /api/tenant/reset-status` | `2721` | مستأجر احرازشده | وضعیت ریست فکتوری | — |

### ب) فاکتور عمومی و امضای دیجیتال

| متد و مسیر | خط در `server.ts` | نقش / احراز هویت | کاربرد |
|---|---|---|---|
| `POST /api/invoices/signatures/upload` | `974` | `«نیازمند بررسی دقیق گارد»` | بارگذاری امضای فاکتور |
| `POST /api/invoices/public/sync` | `1054` | مستأجر / توکن اشتراک | همگام‌سازی فاکتور برای نمایش عمومی |
| `GET /api/invoices/public/:token` | `1107` | عمومی (مقید به `:token`) | مشاهده فاکتور با توکن اشتراک |
| `POST /api/invoices/public/:token/sign` | `1156` | عمومی (مقید به `:token`) | ثبت امضای مشتری روی فاکتور |
| `GET /api/invoices/signatures/map` | `1259` | عمومی / داخلی | نگاشت امضاها |

### پ) احراز هویت، پروفایل و مدیریت کاربران مستأجر

| متد و مسیر | خط در `server.ts` | نقش / احراز هویت | کاربرد و خطاهای اصلی |
|---|---|---|---|
| `POST /api/auth/register-tenant` | `2884` | عمومی (ثبت‌نام) | ثبت‌نام مستأجر جدید |
| `GET /api/auth/profile` | `3004` | `Bearer JWT` | دریافت پروفایل کاربر |
| `PUT /api/auth/my-profile` | `3149` | `Bearer JWT` | ویرایش پروفایل کاربر جاری |
| `POST /api/auth/my-avatar` | `3208` | `Bearer JWT` | بارگذاری آواتار کاربر |
| `PUT /api/auth/theme-preferences` | `3265` | `Bearer JWT` | ذخیره ترجیحات تم/ظاهر ابری |
| `POST /api/auth/resolve-legacy-claims` | `3335` | `Bearer JWT` | تطبیق `claims` قدیمی |
| `GET /api/auth/tenant-users` | `3412` | مالک / مجوز مدیریت کاربران | لیست اعضای مستأجر |
| `POST /api/auth/tenant-users/invitations` | `3468` | مالک مستأجر | دعوت عضو جدید |
| `POST /api/auth/tenant-users/:id/resend-invitation` | `3604` | مالک مستأجر | ارسال مجدد دعوت‌نامه |
| `POST /api/auth/tenant-users/:id/confirm` | `3685` | مالک مستأجر | تأیید عضویت |
| `PATCH /api/auth/tenant-users/:id/status` | `3760` | مالک مستأجر | فعال/غیرفعال‌سازی عضو |
| `PATCH /api/auth/tenant-users/:id/permissions` | `3919` | مالک مستأجر | تغییر مجوز فردی عضو |
| `PATCH /api/auth/tenant-role-permissions` | `4000` | `tenant_owner` (`401` بدون `Bearer`) | تغییر مجوزهای پیش‌فرض یک نقش در مستأجر |
| `DELETE /api/auth/tenant-users/:id` | `4089` | مالک مستأجر | حذف عضو مستأجر |

### ت) کنسول ادمین پلتفرم، پشتیبانی، لایسنس و ممیزی

| متد و مسیر | خط در `server.ts` | نقش مجاز | کاربرد و خطاهای اصلی |
|---|---|---|---|
| `GET /api/admin/operators` | `4170` | اپراتور پلتفرم | فهرست اپراتورهای پلتفرم |
| `POST /api/admin/operators/role` | `4195` | اپراتور ارشد | تغییر نقش اپراتور |
| `GET /api/public/landing-config` | `4413` | عمومی | دریافت پیکربندی صفحه فرود |
| `PUT /api/admin/landing-config` | `4443` | اپراتور پلتفرم | ویرایش پیکربندی صفحه فرود |
| `POST /api/support/access-consent` | `4533` | `tenant_owner` منطبق با `tenantId` | ثبت/لغو رضایت دسترسی پشتیبانی (`401`/`403`/`400`/`503`؛ **شکاف:** پذیرش `1440` دقیقه علاوه بر `30` دقیقه) |
| `GET /api/admin/tenants-summary` | `4617` | اپراتور پلتفرم | خلاصه وضعیت مستأجران |
| `PATCH /api/admin/tenants/:tenantId` | `4668` | اپراتور پلتفرم | ویرایش حساب مستأجر |
| `POST /api/admin/tenants/:tenantId/sync-owner` | `4719` | اپراتور پلتفرم | همگام‌سازی مالک مستأجر |
| `POST /api/admin/impersonation/start` | `4756` | اپراتور پلتفرم | شروع جلسه مشاهده مستأجر |
| `POST /api/admin/licenses/issue` | `4824` | `founder` یا `billing` | صدور کلید `HAB-...` و ذخیره هش `SHA-256` در `platform_licenses` |
| `POST /api/admin/licenses/issue-addon` | `4873` | `founder` یا `billing` | صدور کلید افزونه ماژولار |
| `POST /api/licenses/sync` | `4916` | مستأجر / احرازشده | همگام‌سازی وضعیت لایسنس |
| `GET /api/admin/migration/sql` | `4946` | اپراتور پلتفرم | دریافت `SQL` مایگریشن |
| `POST /api/admin/migration/verify` | `4984` | اپراتور پلتفرم | راستی‌آزمایی مایگریشن |
| `POST /api/support/ai-reply` | `5004` | پشتیبانی / داخلی | تولید پاسخ هوشمند پشتیبانی |
| `POST /api/support/ai-assist` | `5137` | پشتیبانی / داخلی | کمک هوشمند تیکت |
| `POST /api/support/sender-profiles` | `5270` | پشتیبانی / مستأجر | دریافت مشخصات فرستنده پیام‌ها |
| `POST /api/system-audit/events` | `5459` | کاربر/اپراتور احرازشده | ثبت رویداد `append-only` در `system_audit_events` |
| `GET /api/system-audit/events` | `5538` | اپراتور / مجوز ممیزی | خواندن رویدادهای ممیزی |

### ث) نقشه، هوش مصنوعی، کافه‌بازار، عیب‌یابی و ایجنت‌ها

| متد و مسیر | خط در `server.ts` | گارد | کاربرد |
|---|---|---|---|
| `GET /api/maps/reverse-geocode` | `5961` | عمومی/داخلی | تبدیل مختصات به نشانی |
| `GET /api/maps/search` | `6078` | عمومی/داخلی | جست‌وجوی مکانی |
| `GET /api/ai/status` | `6269` | عمومی | وضعیت در دسترس بودن سرویس‌های هوش مصنوعی |
| `GET /api/ai/kilo/models` | `6320` | — | فهرست مدل‌ها |
| `POST /api/ai/kilo/chat` | `6339` | — | گفت‌وگو |
| `POST /api/ai/omni` | `6373` | — | مسیریاب `Omni` |
| `POST /api/gemini/cashflow-insights` | `6389` | — | تحلیل جریان نقدینگی |
| `POST /api/gemini/categorize-transaction` | `6406` | — | دسته‌بندی تراکنش |
| `POST /api/gemini/voice-synapse` | `6422` | — | هوش صوتی سیناپس |
| `POST /api/ai/diagnose` | `6445` | — | عیب‌یابی هوشمند |
| `POST /api/bazaar/verify-edge` | `6465` | — | تأیید لبه کافه‌بازار (مسیر وب‌هوک `HMAC` زنده وجود ندارد) |
| `GET /api/diagnostics/run` | `6509` | — | اجرای چک عیب‌یابی سرور |
| `GET /api/agents/live-stream` | `6528` | — | جریان زنده ایجنت‌ها |
| `GET /api/agents/convergence/gaps` | `6561` | — | مشاهده شکاف‌های همگرایی |
| `POST /api/agents/convergence/audit` | `6569` | `rbacGuard` | ممیزی همگرایی |
| `POST /api/agents/convergence/refer-all` | `6574` | `rbacGuard` | ارجاع همگانی شکاف‌ها |
| `POST /api/agents/convergence/refer-gap` | `6579` | `rbacGuard` | ارجاع یک شکاف |
| `GET /api/agents/roadmap-ingest/presets` | `6589` | — | پیش‌تنظیم‌های ورود رودمپ |
| `POST /api/agents/roadmap-ingest/evaluate` | `6593` | `rbacGuard` | ارزیابی آیتم رودمپ |
| `POST /api/agents/roadmap-ingest/inject` | `6607` | `rbacGuard` | تزریق آیتم به رودمپ |
| `POST /api/agents/supabase/audit` | `6618` | `rbacGuard` | ممیزی `Supabase` |
| `POST /api/agents/roundtable-chat` | `6632` | — | میزگرد ایجنت‌ها |
| `POST /api/agents/diagnostics/ingest` | `6644` | `rbacGuard` | ثبت رویداد عیب‌یابی ایجنت |
| `POST /api/agents/ideas/propose` | `6660` | `rbacGuard` | پیشنهاد ایده جدید |
| `POST /api/agents/roadmap/transition` | `6675` | `rbacGuard` | تغییر وضعیت آیتم رودمپ |

> **نکته نبود مسیر:** مسیرهای وب‌هوک امضاشده پرداخت (`HMAC`)، `/api/sso/*` و `/api/market/*` (اخبار `RSS` و نرخ‌های کش‌شده) در `server.ts` فعلی وجود ندارند.

---

## ۲. توابع کلیدی `RPC` و کمکی در `PostgreSQL`

| نام تابع | دسته | توضیح و مجوز |
|---|---|---|
| `public.current_tenant_id()` | `RLS` / زمینه | استخراج شناسه مستأجر جاری |
| `public.current_platform_admin_tier()` | `RBAC` پلتفرم | تعیین سطح اپراتور پلتفرم |
| `public.has_tenant_access(p_tenant_id TEXT)` | `RLS` | بررسی مجوز دسترسی به مستأجر |
| `public.rpc_register_invoice_atomic(p_invoice JSONB, p_entries JSONB, p_tenant_id TEXT)` | حسابداری اتمیک | ثبت فاکتور، ردیف‌های دوبل (`total_debit > 0` و `abs(total_debit - total_credit) <= 0.01`) و به‌روزرسانی مانده شخص (`20261202_fix_invoice_atomic_balance_rule.sql`) |
| `public.rpc_register_check_atomic(...)` | حسابداری اتمیک | ثبت اتمیک چک صیادی و اثر دفتری |
| `public.rpc_apply_warehouse_inventory_operation(...)` | انبارداری | اعمال عملیات موجودی چندانباری |
| `public.rpc_create_tenant_member(...)` | `RBAC` مستأجر | فقط `service_role`؛ اعتبارسنجی نقش و مجوزها (`20261218_owner_approved_rbac.sql`) |
| `public.rpc_register_tenant_account(...)` | ثبت‌نام | ثبت‌نام پایدار مستأجر |
| `public.rpc_update_platform_tenant_account(...)` | مدیریت پلتفرم | به‌روزرسانی اکانت مستأجر توسط ادمین |
| `public.rpc_activate_habino_license(...)` / `rpc_activate_habino_addon_license(...)` | لایسنس | فعال‌سازی لایسنس/افزونه |
| `public.rpc_issue_habino_license` (`«تأییدنشده»`) / `rpc_issue_habino_addon_license(...)` | لایسنس | صدور افزونه |
| `public.rpc_sync_support_access_consent(...)` | پشتیبانی | فقط `service_role`؛ همگام‌سازی رضایت (`20261208_support_access_consent_sync.sql`) |
| `public.rpc_list_my_support_conversations()` / `rpc_list_my_support_messages(...)` | پشتیبانی | فقط‌خواندنی گفتگو و پیام‌های مستأجر (`20261209_support_tenant_read_rpcs.sql`) |
| `public.rpc_create_support_conversation(...)` / `rpc_archive_support_conversation(...)` / `rpc_reopen_support_conversation(...)` / `rpc_request_support_handoff(...)` / `rpc_mark_support_conversation_read(...)` / `rpc_list_support_inbox(...)` / `rpc_list_support_agents()` / `rpc_list_support_ticket_events(...)` / `rpc_update_support_ticket_triage(...)` / `rpc_store_support_ai_reply(...)` | پشتیبانی | چرخه کامل تیکت و صندوق پشتیبانی |
| `public.rpc_factory_reset_tenant(...)` / `rpc_factory_reset_tenant_audited(...)` | ریست فکتوری | پاک‌سازی اتمیک/ممیزی‌شده داده‌های مستأجر |
| `public.rpc_diagnostic_detect_orphans(...)` / `rpc_diagnostic_financial_reconciliation(...)` / `rpc_diagnostic_verify_double_entry(...)` / `rpc_verify_schema_stabilization()` | عیب‌یابی | تشخیص رکورد یتیم، تطبیق مالی، صحت دوبل و تثبیت اسکیما |
| `generate_invoice_share_token(p_invoice_id UUID)` / `get_public_invoice_by_token(p_token TEXT)` / `submit_public_invoice_signature(...)` | فاکتور عمومی | اشتراک‌گذاری امن و ثبت امضای دیجیتال |

---

### منابع بررسی‌شده
- `server.ts` (تمام خطوط `app.<method>` از خط `838` تا `6675`)
- `supabase_master_production_migration.sql`
- `supabase/migrations/*.sql` (به‌ویژه `20261202_*`، `20261208_*`، `20261209_*`، `20261218_*`)
