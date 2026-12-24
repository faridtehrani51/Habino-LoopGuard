# پرامپت ۲۶ (رفع باگ بحرانی کشف‌شده روی داده زنده) — اصلاح کاردکس تفصیلی بانک سامان، همگام‌سازی اسناد وام و افزودن حذف/برگشت اتمیک قرارداد وام

> **منشأ باگ:** ممیزی زنده کاردکس حساب تفصیلی **بانک سامان** (`id: 4ce682c5-094a-4a89-9923-6c3d80cc65eb`) در مستأجر `6f7ea18d-5bba-43e8-ad56-08b01640c9d2` و قرارداد وام پرداختی `338c5b0b-6989-4d65-a2d1-fc5395c4bc58` (طرف‌حساب: **حسین عسگری** `0625a045-5c58-418f-8e56-83826c7fd564`، ایجادشده در `2026-12-23T19:34:09.832Z` به‌همراه قسط ۱ پرداخت‌شده در `2026-12-23T19:34:51.295Z`).  
> **چرا سند زنده حذف نشد:** با وجود آنکه رکورد متعلق به `2026-12-23` است، تمام ۵ مغایرت زیر **باگ فعال در کد فعلی** هستند و با ثبت مجدد وام عیناً تکرار می‌شوند؛ همچنین هنوز متد `atomicDeleteLoanContract` وجود ندارد.

---

## شواهد دقیق مشاهده‌شده در پایگاه‌داده زنده (تراز عددی صحیح، ساختار تفصیلی و متادیتا معیوب)

- **تراز حسابداری بانک سامان (`10102`) و حسین عسگری:**
  - `DOC-OPN-BNK-4CE682C5`: بدهکار `500,000,000,000`
  - `LOAN-ISSUE-338c5b0b-...`: بستانکار `210,000,000` (اصل `200,000,000` + هزینه مستقیم معامله `10,000,000`)
  - `LOAN-PAY-e3511fa4-...`: بدهکار `22,500,000` (بابت قسط ۱ — سهم اصل/دفتری `18,149,442.79` + درآمد بهره `4,350,557.21`)
  - مانده حساب `bank_accounts.balance`: **`499,812,500,000`** (از نظر ریاضی دقیقاً برابر گردش `10102`!)
  - مانده `clients.balance` حسین عسگری: **`206,150,557.21`** (`14,300,000` فاکتور `1002` + `210,000,000` وام - `18,149,442.79` قسط ۱)
- **مغایرت‌های واقعی کشف‌شده در ردیف‌های زنده:**
  1. در هر ۵ ردیف `LOAN-ISSUE` و `LOAN-PAY`: مقدار `client_name = null` ذخیره شده است.
  2. در هر ۵ ردیف `LOAN-ISSUE` و `LOAN-PAY`: مقدار `metadata.referenceType = 'MANUAL'` است (نه `'LOAN'`).
  3. در ردیف‌های بانک (`10102`) اسناد وام: `tafsiliTitle = 'بانک‌ها و حساب‌های جاری ریالی'` ثبت شده است به‌جای `'بانک سامان (8757646546)'`.
  4. در ردیف‌های طرف‌حساب (`10404` و `40106`) اسناد وام: `tafsiliCode = null`، `tafsiliTitle = null`، `tafsiliType = null`، `groupCode = null`، `kolCode = null` است و این ردیف‌ها در کاردکس تفصیلی شناور گم می‌شوند.
  5. در سند افتتاحیه `DOC-OPN-BNK-4CE682C5`: عنوان تفصیلی به‌شکل تکراری **`'بانک بانک سامان (8757646546)'`** ثبت شده است.
  6. کاربر اصل وام را `200,000,000` و هزینه مستقیم را `10,000,000` وارد کرده اما خروج نقد از بانک سامان بدون هیچ پیش‌نمایشی `210,000,000` ثبت شده، تاریخ اولین سررسید هم‌روز تاریخ قرارداد (`2026-12-23`) پذیرفته شده، و **هیچ متدی برای حذف/برگشت اتمیک قرارداد وام** وجود ندارد.

---

## فهرست سفید فایل‌های مجاز (Allowlist)

- `src/lib/accountingEntryNormalization.ts`
- `src/lib/supabaseSyncEngine.ts` (فقط بخش‌های ساخت ردیف `accounting_entries`، حذف اتمیک `loan_contracts` و نرمال‌سازی عنوان `'بانک '`)
- `src/lib/atomicTransactionWrapper.ts` (فقط `loanEntry`، `atomicCreateLoanContract`، `atomicRecordLoanInstallmentPayment`، `atomicSettleLoanContractEarly`، پیشوند `'بانک '` و افزودن `atomicDeleteLoanContract`)
- `src/lib/store.tsx` (فقط سیم‌کشی `deleteLoanContract`)
- `src/components/Installments.tsx` (و زیرکامپوننت‌های `src/components/installments/` برای پیش‌نمایش جریان نقد، اعتبارسنجی `firstDueDate` و دکمه حذف/برگشت اتمیک با تأیید صریح)
- `scripts/test-core-accounting-regressions.ts` (افزودن تست رگرسیون بدون حذف هیچ تست قبلی)

---

## اصلاحات دقیق مورد نیاز (با ذکر خط کد)

### ۱. حفظ `client_name` و `reference_type = 'LOAN'` در همگام‌سازی ابری
- **`src/lib/accountingEntryNormalization.ts` خطوط `122–133` و `141–165`:**
  - افزودن تشخیص پیشوند `LOAN-` و `LATE-PEN-` → `'LOAN'` در `refType` (هم‌تراز با `supabaseSyncEngine.ts:2151`).
  - افزودن `client_name: e.clientName || e.client_name || null` در شیء ردیف خروجی و داخل `metadata` (`clientName`/`client_name`).
- **`src/lib/supabaseSyncEngine.ts` خط `2166`:**
  - افزودن `client_name: e.clientName || null` در upsert ردیف‌های `accounting_entries` و داخل `metadata` (`clientName`/`client_name`).

### ۲. اصلاح `tafsiliTitle` بانک و پرکردن کامل مشخصات تفصیلی ردیف‌های وام
- **`src/lib/atomicTransactionWrapper.ts` خطوط `332–369` (`loanEntry`) و خطوط `411`، `588`، `713`:**
  - ایجاد یک helper یکتا `formatBankTafsiliTitle(bankAccount)` که:
    - اگر `accountType === 'cash'`: در صورت شروع نشدن با `'صندوق'`، `صندوق ${name}` برگرداند.
    - اگر `accountType === 'bank'`: از `bankAccount.bankName` استفاده کند (نه `accountTitle` معین کل مثل `'بانک‌ها و حساب‌های جاری ریالی'`!) و اگر خودش با `'بانک'` شروع می‌شود، **دوباره** `'بانک '` اضافه نکند! (رفع `'بانک بانک سامان'`).
    - شماره حساب را به‌صورت `(${accountNumber})` ضمیمه کند.
  - برای ردیف‌های **غیربانکی** وام (`10404`, `40501`, `20503`, `40106`, `60105`, `20504`, `10205`):
    - پرکردن اجباری `tafsiliCode: client.id`, `tafsiliTitle: client.name`, `tafsiliType: 'customer'` (یا نوع تفصیلی مطابق `client.type`/`client`), `groupCode`, `kolCode`, `moeinCode: accountCode`.
  - حذف تکرار `'بانک بانک'` در `src/lib/atomicTransactionWrapper.ts:2487, 2500` و `src/lib/supabaseSyncEngine.ts:4750` با استفاده از همان helper مشترک.

### ۳. شفافیت `directTransactionCosts` و اعتبارسنجی `firstDueDate`
- **`src/components/Installments.tsx` (مودال ثبت قرارداد وام) و `src/lib/atomicTransactionWrapper.ts` (`atomicCreateLoanContract`):**
  - پیش از تأیید نهایی، نمایش صریح:
    - مبلغ اصل قرارداد (`principalAmount`)
    - هزینه مستقیم معامله (`directTransactionCosts`)
    - **مبلغ دقیق خروج/ورود نقد به بانک** (`initialCarryingAmount` = `principal + directCosts` برای وام پرداختی و `principal - directCosts` برای وام دریافتی) با توضیح کوتاه.
  - هشدار صریح (یا اعتبارسنجی قابل‌تأیید) در صورتی که `firstDueDate <= contractDate` (چون در وام ماهانه معمولاً سررسید قسط اول بعد از تاریخ قرارداد است).

### ۴. افزودن حذف/برگشت اتمیک قرارداد وام (`atomicDeleteLoanContract`)
- **`src/lib/atomicTransactionWrapper.ts`:**
  - پیاده‌سازی متد اتمیک `atomicDeleteLoanContract(currentState, contractId, tenantId, options?: { allowReversePayments?: boolean })`:
    - قفل رکورد روی `loan`, `client`, `bankAccount`.
    - برگشت کامل و اتمیک تمام `transactions` مرتبط (`issuanceTransactionId` و `paymentTransactionId` تمام اقساط پرداخت‌شده)، تمام `accountingEntries` دارای `referenceId === contractId` (`LOAN-ISSUE-*`، `LOAN-PAY-*`، `LOAN-EARLY-*`، `LATE-PEN-*`)، اصلاح دقیق `bankAccounts.balance`، اصلاح دقیق `clients.balance` و حذف رکورد از `loanContracts`.
    - اعتبارسنجی وجود نداشتن چک تسویه‌نشده/وصول‌شده قفل‌شده روی قرارداد و تأیید حفظ تراز دوبل پس از حذف.
    - در نشست فقط‌خواندنی پشتیبانی و سوپرادمین خارج از مستأجر کاملاً مسدود باشد.
- **`src/lib/store.tsx` و `supabaseSyncEngine.ts`:**
  - سیم‌کشی `deleteLoanContract` با حذف هم‌زمان/صف آفلاین در `loan_contracts`، `transactions` و `accounting_entries` و همگام‌سازی `bank_accounts` و `clients`.
- **اصلاح یک‌باره رکوردهای زنده (فقط پس از ادغام و تأیید بنیان‌گذار):**
  - اجرای اسکریپت اصلاح متادیتا/تفصیلی یا حذف اتمیک قرارداد `338c5b0b-6989-4d65-a2d1-fc5395c4bc58` در مستأجر `6f7ea18d-5bba-43e8-ad56-08b01640c9d2` و ترمیم `'بانک بانک سامان'` روی `DOC-OPN-BNK-4CE682C5`.

---

## تست‌های رگرسیون الزامی
1. ایجاد قرارداد وام پرداختی با `bankName: 'بانک سامان'` و `accountTitle: 'بانک‌ها و حساب‌های جاری ریالی'` → تأیید اینکه `tafsiliTitle` ردیف `10102` برابر `'بانک سامان (8757646546)'` است (نه `'بانک بانک سامان'` و نه عنوان کل معین!).
2. تأیید اینکه ردیف‌های `10404` و `40106` دارای `tafsiliCode = client.id`, `tafsiliTitle = client.name`, `groupCode`, `kolCode`, `moeinCode` هستند.
3. تأیید خروجی `normalizeAccountingEntryRows` برای `LOAN-ISSUE-*` و `LOAN-PAY-*`: مقدار `reference_type === 'LOAN'` و `client_name === client.name`.
4. ثبت قسط ۱ وام، سپس اجرای `atomicDeleteLoanContract` → تأیید بازگشت دقیق `bankAccounts.balance` به `500,000,000,000`، بازگشت دقیق `clients.balance` به قبل از وام، حذف تمام `accountingEntries` و `transactions` مرتبط بدون رکورد یتیم و تراز ماندن کل دفتر کل (`loans_vs_gl` = `pass`, `discrepancy = 0`).
