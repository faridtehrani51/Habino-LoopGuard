# ماژول‌ها و قوانین کسب‌وکار (`docs/04-modules-and-flows.md`)

> این سند پیاده‌سازی واقعی ماژول‌های نسخه ۱.۱ را بر اساس فایل‌های `src/lib/`، `src/components/` و مایگریشن‌های `supabase/` مستند می‌کند.

---

## ۱. حسابداری جامع و کدینگ حساب‌ها (`Dual CoA`)

- **پیاده‌سازی موجود:**
  - `src/lib/chartOfAccountsData.ts`: درخت سه‌سطحی گروه‌های `1` تا `9` را تعریف می‌کند (مثلاً گروه `3` بدهی‌های جاری و گروه `5` حقوق صاحبان سهام).
  - `src/components/Ledger.tsx`، `src/lib/atomicTransactionWrapper.ts` و `scripts/audit-cross-module-drift.ts`: از کدهای معین **۵رقمی** (`10101`، `10201`، `10301`، `20301`، `30101`، `40101`، `50101`، `60101`) استفاده می‌کنند.
  - مایگریشن `20261202_fix_invoice_atomic_balance_rule.sql`: قانون تراز دوبل اتمیک را برای اسناد مرکب (`total_debit > 0` و `abs(total_debit - total_credit) <= 0.01`) اعمال می‌کند.
  - مایگریشن `20261110_prevent_negative_cash_bank_balances.sql`: تریگر `prevent_negative_bank_account_balance()` مانده منفی نقد و بانک را مسدود می‌کند.
  - مایگریشن `20261111_lock_posted_invoice_financial_edits.sql`: تریگر `prevent_posted_invoice_financial_edits()` از ویرایش مالی فاکتور ثبت‌شده جلوگیری می‌کند (در `20261213` و `20261215` استثنای کنترل‌شده برای همگام‌سازی برنامه اقساط افزوده شد).
- **شکاف واقعی:**
  - **دوگانگی شماره‌گذاری کدینگ:** ساختار `chartOfAccountsData.ts` با کدهای معین ۵رقمی فعال در `Ledger.tsx` یکدست نشده و هیچ ستون یا فیلد `account_key` برای نگاشت استاندارد وجود ندارد.

---

## ۲. حقوق و دستمزد و لیست بیمه تأمین اجتماعی (`SSO`)

- **موتورهای موجود:**
  - `src/lib/payrollEngine.ts` — محاسبات حقوق و دستمزد (مرتبط با پوشش سناریوهای ورود/ترک وسط ماه، ماه‌های `29`/`30`/`31` روزه و سقف‌ها).
  - `src/lib/ssoDbfEngine.ts` — تولید خروجی لیست بیمه (`DBF` / فایل‌های استاندارد مرتبط با `DSK_EDATE`).
- **نکته وضعیت:** بررسی یکپارچه‌سازی مستقیم ارسال برخط وب‌سرویس به سامانه تأمین اجتماعی در `server.ts` انجام نشده و هیچ مسیر `/api/sso/*` در `server.ts` وجود ندارد (`«ارسال آنلاین مستقیم به سرور بیمه: تأییدنشده / نیازمند بررسی»`).

---

## ۳. اقساط و وام‌های مستقل

- **فایل‌های اصلی:**
  - `src/lib/installmentCalculations.ts`
  - `src/lib/loanScheduleEngine.ts`
  - `src/lib/atomicTransactionWrapper.ts`
  - `src/components/Installments.tsx`
  - مایگریشن‌ها: `20261109_invoice_installment_workflow.sql`، `20261213_allow_installment_plan_sync_on_posted_invoices.sql`، `20261215_harden_installment_plan_sync_on_posted_invoices.sql`، `20261216_independent_loan_contracts.sql`
- **قوانین و موارد لبه پیاده‌سازی‌شده:**
  - تفکیک اقساط متصل به فاکتور (`installments`) از قراردادهای وام مستقل (`public.loan_contracts`).
  - کلیدهای یکتاسازی عملیات (`loanInstallmentPaymentKey`، `loanEarlySettlementKey`، پیشوند `LATE-PEN-` و `installmentPaymentId`) برای جلوگیری از ثبت تکراری پرداخت.
  - تسویه زودهنگام وام/قسط، جریمه روزشمار و برگشت خودکار اثر چک برگشتی (`bounced`) متصل به اقساط/وام (دارای پوشش تست رگرسیون طبق سوابق مخزن).

---

## ۴. انبارداری، چندانباری و گروه‌بندی درختی کالا

- **فایل‌های اصلی:**
  - `src/lib/warehouseInventory.ts`، `src/lib/inventoryInputUtils.ts`، `src/lib/inventoryLifecycle.ts`، `src/lib/inventoryPricing.ts`
  - `src/components/SearchableInventorySelect.tsx`
  - مایگریشن `20261217_inventory_warehouses_and_document_notes.sql` (جداول `inventory_groups`، `warehouses`، `warehouse_groups`، `warehouse_inventory_operations` و `document_notes`)
- **قوانین دیتابیسی موجود:**
  - تابع `prevent_inventory_group_cycle()` مانع ایجاد چرخه در درخت گروه کالا می‌شود.
  - توابع `validate_inventory_item_group_tenant()` و `validate_warehouse_group_tenant()` تطابق `tenant_id` بین گروه و کالا/انبار را تضمین می‌کنند.
  - تابع `rpc_apply_warehouse_inventory_operation(...)` عملیات انبار را اعمال می‌کند.
- **محدودیت فعلی رابط کاربری:**
  - `src/components/SearchableInventorySelect.tsx` یک دراپ‌داون فیلتر ساده است و قابلیت‌های پیشرفته `POS` (شبکه تصویری، مجازی‌سازی لیست‌های بسیار بزرگ، پرش الفبایی یا انتخاب چندتایی) در آن وجود ندارد.

---

## ۵. مدیریت کاربران سازمانی و `RBAC`

- **مکانیزم موجود:**
  - جدول `public.tenant_users` با `FORCE ROW LEVEL SECURITY` (`20261218_owner_approved_rbac.sql`)
  - نقش‌های مستأجر: `tenant_owner`، `tenant_accountant`، `tenant_cashier`، `tenant_inventory`، `tenant_auditor`
  - مسیرهای کامل مدیریت در `server.ts`: فهرست کاربران، دعوت، ارسال مجدد دعوت‌نامه، تأیید عضو، تغییر وضعیت، ویرایش مجوز کاربر، ویرایش مجوز نقش (`PATCH /api/auth/tenant-role-permissions`) و حذف عضو.
  - تابع `public.rpc_create_tenant_member(...)` اعتبارسنجی ایمیل، نام، نقش و فهرست `p_permissions` را در سطح `PostgreSQL` انجام می‌دهد.
- **کنترل تکمیلی:**
  - مسیرهای `PATCH /api/auth/tenant-role-permissions` و `handleFactoryResetPurge` در `server.ts` پیش از پردازش، نشست `Bearer` را با کد `401` بررسی می‌کنند.

---

## ۶. لایسنسینگ و مالی داخلی هابینو

- **موجود در کد:**
  - جدول `licenses` (سطح پایه) و `public.platform_licenses` (هش کلید با `SHA-256` و پیشوند `HAB-...`)
  - مسیرهای صدور و همگام‌سازی: `POST /api/admin/licenses/issue` (`server.ts:4824`)، `POST /api/admin/licenses/issue-addon` (`server.ts:4873`)، `POST /api/licenses/sync` (`server.ts:4916`)
  - کتابخانه‌های مالی کافه‌بازار: `src/lib/bazaarBillingEngine.ts`، `src/lib/bazaarLedgerWebhookEngine.ts`، `src/lib/bazaarOnboardingEngine.ts`
  - مسیر تأیید لبه در سرور: `POST /api/bazaar/verify-edge` (`server.ts:6465`)
- **شکاف‌های مهم نسبت به معماری هدف:**
  - جداسازی حسابداری داخلی خود پلتفرم در قالب `Habino-as-a-Tenant` و جدول `commission_ledger` در مایگریشن‌ها و `server.ts` وجود ندارد.
  - مسیر وب‌هوک امضاشده زنده درگاه پرداخت در `server.ts` پیاده‌سازی نشده است.
  - امکان صدور مستقیم لایسنس توسط `founder` / `billing` در `/api/admin/licenses/issue*` هنوز فعال است.

---

## ۷. جریان کلی ثبت فاکتور و همگام‌سازی

```mermaid
sequenceDiagram
  actor U as "کاربر مستأجر"
  participant UI as "رابط فاکتور (React)"
  participant W as "atomicTransactionWrapper / syncEngine"
  participant API as "Express (/api/supabase/data/sync-invoice)"
  participant RPC as "rpc_register_invoice_atomic"
  participant DB as "PostgreSQL (invoices, accounting_entries, clients)"

  U->>UI: "ثبت فاکتور فروش / خدماتی"
  UI->>W: "محاسبه اقلام، مالیات و ردیف‌های دوبل"
  W->>API: "ارسال درخواست با Bearer JWT"
  API->>RPC: "اجرای اتمیک با p_tenant_id"
  RPC->>DB: "بررسی total_debit > 0 و |debit - credit| <= 0.01"
  DB-->>RPC: "ثبت فاکتور + سند دوبل + به‌روزرسانی مانده طرف حساب"
  RPC-->>API: "پاسخ موفق یا کد خطای LEDGER_UNBALANCED / ..."
  API-->>UI: "نمایش نتیجه و همگام‌سازی وضعیت"
```

---

### منابع بررسی‌شده
- `src/lib/chartOfAccountsData.ts`
- `src/components/Ledger.tsx`
- `src/lib/payrollEngine.ts`، `src/lib/ssoDbfEngine.ts`
- `src/lib/installmentCalculations.ts`، `src/lib/loanScheduleEngine.ts`، `src/lib/atomicTransactionWrapper.ts`
- `src/components/Installments.tsx`
- `src/lib/warehouseInventory.ts`، `src/components/SearchableInventorySelect.tsx`
- `src/lib/bazaarBillingEngine.ts`، `src/lib/bazaarLedgerWebhookEngine.ts`، `src/lib/bazaarOnboardingEngine.ts`
- `supabase/migrations/20261110_prevent_negative_cash_bank_balances.sql`
- `supabase/migrations/20261111_lock_posted_invoice_financial_edits.sql`
- `supabase/migrations/20261202_fix_invoice_atomic_balance_rule.sql`
- `supabase/migrations/20261216_independent_loan_contracts.sql`
- `supabase/migrations/20261217_inventory_warehouses_and_document_notes.sql`
- `supabase/migrations/20261218_owner_approved_rbac.sql`
- `server.ts`
