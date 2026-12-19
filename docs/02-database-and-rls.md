# پایگاه‌داده، مایگریشن‌ها و `RLS` (`docs/02-database-and-rls.md`)

> این سند ساختار اسکیما، وضعیت `RLS`، انواع عددی مالی، ایندکس‌ها و ترتیب مایگریشن‌های واقعی در `supabase_master_production_migration.sql` و پوشه `supabase/migrations/` را مستند می‌کند.

---

## ۱. جداول اصلی شناسایی‌شده در اسکیما

### الف) جداول هسته مالی و کسب‌وکار (`supabase_master_production_migration.sql`)

| جدول | کلیدهای خارجی (`FK`) کلیدی | ستون `JSONB` | کاربرد |
|---|---|---|---|
| `company_settings` | — (`tenant_id` دارای قید `UNIQUE`) | `metadata` | تنظیمات شرکت، نرخ مالیات (`tax_rate`)، ارز و متادیتای رضایت پشتیبانی |
| `clients` | — | `metadata` | اشخاص و طرف‌های حساب (بدهکار/بستانکار) |
| `bank_accounts` | — | — | حساب‌های بانکی و صندوق‌ها |
| `inventory_items` | — | `metadata` | کالاها و خدمات، موجودی (`stock_quantity`) و حداقل موجودی |
| `projects` | `client_id -> clients(id) ON DELETE SET NULL` | `metadata` | پروژه‌ها و قراردادها (برچسب تحلیلی بدون حساب دفتر کل) |
| `invoices` | `client_id -> clients(id) ON DELETE RESTRICT`, `project_id -> projects(id) ON DELETE SET NULL` | `items` | فاکتورها، پیش‌فاکتورها و صورتحساب‌های خدماتی |
| `checks` | `client_id -> clients(id)`, `invoice_id -> invoices(id)` | — | چک‌های صیادی دریافتنی و پرداختنی |
| `installments` | `invoice_id -> invoices(id) ON DELETE CASCADE`, `client_id`, `check_id -> checks(id)` | — | اقساط متصل به فاکتور |
| `transactions` | `account_id`, `destination_account_id -> bank_accounts(id)`, `client_id`, `project_id`, `invoice_id`, `check_id` | `metadata` | گردش نقدینگی (درآمد، هزینه، انتقال) |
| `accounting_entries` | `client_id -> clients(id) ON DELETE SET NULL` | — | دفتر روزنامه و اسناد دوبل (`debit_account`, `credit_account`, `amount`) |
| `licenses` | — | — | اشتراک و لایسنس مستأجر (در سطح اسکیمای پایه) |
| `backups` | — | — | سوابق پشتیبان‌گیری (`«جزئیات کامل ستون‌ها نیازمند بررسی خطوط بعد از ۲۲۰ فایل master»`) |

### ب) جداول الحاقی ایجادشده در مایگریشن‌ها (`supabase/migrations/`)

- **مالی، سرمایه، دارایی و وام:** `public.fixed_assets`، `public.loan_contracts`، `public.equity_company_profiles`، `public.equity_events`، `public.equity_ownership_positions`، `public.document_notes`، `invoice_signatures`
- **انبارداری و گروه‌بندی درختی:** `public.inventory_groups`، `public.warehouses`، `public.warehouse_groups`، `public.warehouse_inventory_operations`
- **مستأجران، کاربران و لایسنس پلتفرم:** `public.tenants`، `public.tenant_users`، `public.platform_licenses`، `public.platform_landing_config`، `public.tenant_pos_device_surveys`
- **پشتیبانی و ممیزی:** `public.support_conversations`، `public.support_messages`، `public.support_conversation_reads`، `public.support_ticket_events`، `public.platform_support_notes`، `public.system_audit_events`، `public.document_diagnostic_events`، `public.human_uat_results`
- **پایش و ایجنت‌ها:** `public.agent_convergence_gaps`، `public.agent_diagnostic_events`، `public.agent_event_logs`، `public.agent_idea_proposals`، `public.agent_roadmap_ingestion_reports`، `public.agent_roadmap_items`، `public.agent_system_needs`

---

## ۲. وضعیت `RLS` و ایندکس‌های کلیدی

### پوشش `RLS`
- بر اساس اجرای واقعی `tsx scripts/test-migrations-and-schema-drift.ts`:
  - **تعداد مایگریشن‌ها:** `57`
  - **تعداد جداول مستأجری تأییدشده برای `ENABLE ROW LEVEL SECURITY`:** `40`
  - **تعداد خطاهای `RLS` استاتیک:** `0`
- در `public.tenant_users` (`20261218_owner_approved_rbac.sql`) علاوه بر `ENABLE ROW LEVEL SECURITY`، فرمان `FORCE ROW LEVEL SECURITY` نیز فعال شده و دسترسی مستقیم از `anon` و `authenticated` سلب گردیده است.
- در `20261219_audit_indexes_and_security_hardening.sql` ایندکس `idx_agent_roadmap_ingestion_reports_tenant` ایجاد شده و `RLS` روی `public.agent_roadmap_ingestion_reports` و `public.tenants` فعال شده است.

### هشدار ایندکس‌های `tenant_id` (۱۳ مورد)
اسکریپت `scripts/test-migrations-and-schema-drift.ts` این **۱۳ جدول** را فاقد `CREATE INDEX` صریح شامل `tenant_id` گزارش می‌کند:
1. `public.company_settings` *(توجه فنی: این جدول در `supabase_master_production_migration.sql` دارای `tenant_id VARCHAR(100) NOT NULL UNIQUE` است که در `PostgreSQL` به‌طور خودکار ایندکس یکتا می‌سازد، هرچند چک استاتیک regex آن را هشدار می‌دهد)*
2. `public.clients`
3. `public.bank_accounts`
4. `public.inventory_items`
5. `public.projects`
6. `public.installments`
7. `public.licenses`
8. `public.backups`
9. `public.platform_licenses`
10. `public.support_messages`
11. `public.support_conversation_reads`
12. `public.equity_company_profiles`
13. `public.warehouse_inventory_operations`

---

## ۳. تراز اسناد دوبل (`SUM(debit) === SUM(credit)`) و نوع داده عددی

### عدم استفاده از `FLOAT` در SQL
جست‌وجوی مستقیم regex برای `\b(FLOAT|DOUBLE PRECISION|REAL)\b` در `supabase_master_production_migration.sql` و تمامی `57` فایل داخل `supabase/migrations/*.sql` هیچ نتیجه‌ای نداد (`NONE`). تمام ستون‌های پولی و مقداری در اسکیمای بررسی‌شده از نوع `NUMERIC` دقیق استفاده می‌کنند:
- مبالغ مالی، تراز، قیمت، فاکتور، چک، قسط، تراکنش و اسناد دوبل: `NUMERIC(18, 2)`
- مقادیر موجودی و حداقل موجودی انبار: `NUMERIC(12, 2)`
- نرخ مالیات (`tax_rate`): `NUMERIC(5, 2)`

### قانون تراز دوبل در پایگاه‌داده (`rpc_register_invoice_atomic`)
در مایگریشن `supabase/migrations/20261202_fix_invoice_atomic_balance_rule.sql`، قانون اشتباه قبلی (`total_debit = grand_total`) اصلاح شد تا اسناد مرکب (مانند فروش + بهای تمام‌شده و کاهش موجودی + تسویه نقدی/بانکی + تخفیف/مالیات چندخطی) به‌اشتباه رد نشوند. قید واقعی تراز در این تابع:
- `total_debit > 0`
- `abs(total_debit - total_credit) <= 0.01`

> **نکته تأیید زنده:** راستی‌آزمایی این تابع با بازپخش واقعی از دیتابیس خالی در محیط `Live PostgreSQL` به دلیل نبود `DATABASE_URL` / `SUPABASE_DB_URL` اجرا نشده است (`«تأییدنشده / نیازمند بررسی»`).

---

## ۴. ترتیب اعمال مایگریشن‌ها

1. **اسکیمای پایه:** `supabase_master_production_migration.sql` (افزونه‌های `uuid-ossp` و `pgcrypto` و ۱۲ جدول هسته)
2. **مایگریشن‌های افزایشی به ترتیب تاریخ (۵۷ فایل در `supabase/migrations/`):**
   - `20260924_invoice_signatures_and_public_sharing.sql` تا `20260929_security_and_rls_hardening.sql` (امضای فاکتور و سخت‌سازی `RLS`)
   - `20261009_*` تا `20261031_*` (پشتیبانی/لایسنس، همگام‌سازی `accounting_entries`، ریست فکتوری اتمیک، `document_diagnostic_events`، `system_audit_events`، مهار امنیتی حسابداری)
   - `20261101_*` تا `20261129_*` (سقف اعتبار اشخاص، ثبت‌نام پایدار مستأجر، مدیریت اکانت/اعضا، ثبت اتمیک چک، اقساط فاکتور، پیام‌رسانی پشتیبانی، جلوگیری از مانده منفی نقد/بانک، قفل ویرایش مالی فاکتور ثبت‌شده، مدیریت حقوق صاحبان سهام، `adminTier`، اصلاحات `OCC` و نوع تاریخ در `RPC`)
   - `20261202_*` تا `20261219_*` (اصلاح قانون تراز دوبل، `realtime` پشتیبانی، سخت‌سازی حذف `clients`، فضای کاری تیکت، رضایت دسترسی پشتیبانی، ظاهر ابری و `landing_config`، همگام‌سازی اقساط فاکتور ثبت‌شده، `loan_contracts` مستقل، چندانباری و یادداشت سند، `owner_approved_rbac`، فیلدهای پروفایل کاربر و `20261219_audit_indexes_and_security_hardening.sql`)

---

### منابع بررسی‌شده
- `supabase_master_production_migration.sql`
- `supabase/migrations/*.sql` (۵۷ فایل، از جمله `20261202_fix_invoice_atomic_balance_rule.sql`، `20261218_owner_approved_rbac.sql`، `20261219_audit_indexes_and_security_hardening.sql`)
- `scripts/test-migrations-and-schema-drift.ts`
