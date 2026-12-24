# پرامپت ۲۵ (تجمیعی و نهایی) — تکمیل اصلاحات باقی‌مانده، پرونده اقساط با ریز محاسبات، پرونده وام با ریز اقساط و فرم رسمی قرارداد وام

> **مرجع اجرا:** این پرامپت تمام **باقی‌مانده‌های واقعی و ادغام‌نشده پرامپت‌های `21`، `23`، `24` (و ته‌مانده تم/تفکیک `15` و `16`)** را به‌همراه **۳ نیاز جدید مصوب بنیان‌گذار در بخش اقساط و وام** در **یک سند واحد و اجرایی** تجمیع می‌کند.  
> **قانون تغییرناپذیر:** تا پایان این پرامپت، فایل‌های اصلاح‌شده قبلی و هسته‌های تثبیت‌شده نباید بازنویسی یا خراب شوند. پیش از هر تغییر، مطالعه `/AGENTS.md`، `/HABINO_KNOWLEDGE_BASE.md` و `/RESOLVED_ISSUES_LEDGER.md` الزامی است.

---

## ۰. پروتکل ۳ قفل تحویل امن روی مخزن واحد

1. **برنچ مجزا:** `slice/prompt-25-consolidated` (هیچ مخزن جدیدی ساخته نشود؛ از `main` فعلی پس از ادغام اخیر منشعب شود).
2. **فهرست سفید فایل‌های مجاز (Allowlist):**
   - **بخش اقساط، وام و فرم قرارداد:**
     - `src/types.ts` (فقط افزودن فیلدهای اختیاری `LoanContractFormDocument` و توسعه `installmentPlan` metadata)
     - `src/lib/atomicTransactionWrapper.ts` (فقط ذخیره پارامترهای محاسبه در `invoice.metadata.installmentPlan` و ذخیره `contractForm` اختیاری در `atomicCreateLoanContract` / افزودن متد به‌روزرسانی امن `contractForm`)
     - `src/lib/store.tsx` (فقط pass-through امضای جدید `createInstallmentPlan`/`createLoanContract`، متد `updateLoanContractForm` و wire کردن ۴ موتور پرامپت ۲۳ در صورت نیاز به state)
     - `src/lib/currencyUtils.ts` (یا فایل کوچک کمکی `src/lib/persianWords.ts` برای تبدیل مبلغ به حروف فارسی)
     - `src/components/Installments.tsx` و زیرکامپوننت‌های جدید در `src/components/installments/`
   - **باقی‌مانده واقعی P0 پرامپت ۲۱:**
     - `src/lib/payrollEngine.ts`
     - `src/lib/supabaseSyncEngine.ts` (فقط `selfHealTenantLedger` و توابع مرتبط با گزارش/پیش‌نویس اصلاحی)
     - `src/lib/financialAccountingEngine.ts`
     - فقط call-siteهایی که `selfHealTenantLedger` را صدا می‌زنند (پیش از ویرایش با `grep` دقیق شناسایی شوند)
   - **اتصال UI ۴ موتور آماده پرامپت ۲۳:**
     - `src/components/Banks.tsx` (مغایرت‌گیری بانکی)
     - `src/components/Reports.tsx` (ماده ۱۶۹/ارزش افزوده و صورت جریان وجوه نقد)
     - `src/components/Ledger.tsx` و زیرکامپوننت‌های `src/components/ledger/` (دارایی ثابت/استهلاک و تفکیک باقی‌مانده پرامپت ۱۵)
   - **تفکیک واقعی پرامپت ۲۴ و همگام‌سازی تم پرامپت ۱۶:**
     - `src/components/Invoices.tsx` + `src/components/invoices/*`
     - `src/components/PayrollStudio.tsx` + `src/components/payroll/*`
     - `src/components/Settings.tsx` + `src/components/settings/*`
     - `src/components/TenantCrm.tsx`
   - **تست‌ها:**
     - `scripts/test-prompt25-consolidated.ts` (تست واحد اختصاصی این پرامپت)
     - افزودن assertionهای رگرسیون بدون حذف هیچ تست قبلی در `scripts/test-core-accounting-regressions.ts`
3. **گزارش تحویل الزامی:** ارائه خروجی `git diff --name-only` + نتایج تمام تست‌های واحد جدید + فهرست بخش‌های تکمیل‌شده و هر بخش نیمه‌تمام با دلیل دقیق (هیچ بخشی بدون پیاده‌سازی واقعی «تکمیل‌شده» اعلام نشود).

### مواردی که قبلاً اصلاح و ادغام شده‌اند (بازنویسی یا حذف نشوند!)
- `getAccountPostingContract` و طبقه‌بندی `40501` (`long_term_liability`) و `40102` (`revenue`) در `chartOfAccountsData.ts`.
- اصلاح `effectiveMonths = (n + 1) / 2` و `calculateAnnuityPayment` در `installmentCalculations.ts`.
- انتقال جریمه دیرکرد وام به `60105`/`20504` و `10205`/`40106` و کسر پرداخت جزئی `paidAmount` از اصل مشمول جریمه در `atomicTransactionWrapper.ts`.
- اصلاح بحرانی `loans_vs_gl` در `crossModuleReconciliationEngine.ts` (محاسبه مانده واقعی از کاهش اقساط پرداخت‌شده، تفکیک `received`/`granted` و اسکوپ به `referenceId` قراردادها).
- اصلاح بایت‌های `CP1256` در `ssoDbfEngine.ts` (`ف`، `ق`، `ك`).
- حذف چک‌های هاردکد `chk-tenant`، `chk-synapse` و `chk-offline` در `DiagnosticModule.tsx`.
- برچسب شبیه‌ساز TSP، حذف TIN ساختگی و `Math.round` در `taxpayerEngine.ts` + `bazaarFixtures.ts`.
- اصلاح `DROP POLICY IF EXISTS` و `COALESCE(auth.jwt() -> 'app_metadata' ->> 'role', '')` در `supabase/migrations/20261224_prompt22_cloud_persistence.sql`.
- ۴ موتور خالص `bankReconciliationEngine.ts`، `taxReportingEngine.ts`، `fixedAssetDepreciationEngine.ts` و `cashFlowStatementEngine.ts`.

---

## ۱. [جدید — مصوب بنیان‌گذار] تکمیل پرونده اقساط فروش با ریز محاسبات کامل و قابل گزارش

**ریشه کمبود فعلی:** در `src/components/Installments.tsx` (خطوط `377–432`)، پرونده اقساط صرفاً `شماره قسط | سررسید | مبلغ | وصول‌شده | مانده | وضعیت` را نشان می‌دهد؛ پارامترهای محاسبه در `invoice.metadata.installmentPlan` (`atomicTransactionWrapper.ts` خطوط `1038–1045`) ذخیره نمی‌شوند؛ و راهنمای «بهره رأس» در خط `685` هنوز فرمول قدیمی اشتباه را توضیح می‌دهد.

### الزامات اجرایی:
1. **اصلاح فوری متن راهنمای بهره رأس (`Installments.tsx:685`):**
   - جایگزینی جمله قدیمی «نصف تعداد ماه‌های تقسیط به‌علاوه یک» با عبارت دقیق:  
     «در روش بهره رأس، ضریب ماه‌های مؤثر برابر با `(تعداد اقساط + ۱) ÷ ۲` محاسبه می‌شود (مثلاً برای ۱۲ قسط برابر ۶٫۵ ماه و برای ۶ قسط برابر ۳٫۵ ماه).»
2. **ذخیره کامل مبانی محاسبه در `invoice.metadata.installmentPlan` (`atomicTransactionWrapper.ts`):**
   - حفظ تمام فیلدهای قبلی و افزودن فیلدهای اختیاری زیر (سازگار با قراردادهای قدیمی):
     - `totalInstallments`, `firstDueDate`
     - `monthlyCommissionRate`, `headInterest`, `effectiveMonths`
     - `operationCost`, `amortizationMode`, `annualInterestRatePercent`
     - `formulaDescriptionFa`, `roundingPolicyFa` («خرده‌مبلغ تقسیم در قسط آخر سرشکن می‌شود»)
   - در `Installments.tsx` برای برنامه‌های قدیمی که فیلدهای فوق را ندارند، نمایش صادقانه برچسب «مبانی نرخ در زمان ثبت ذخیره نشده بود؛ مقادیر از جدول اقساط ثبت‌شده استخراج شده‌اند».
3. **ارتقای پرونده اقساط (`selectedContract`) و خروجی چاپ (`#installment-detail-print`):**
   - ایجاد زیرکامپوننت `src/components/installments/InstallmentDossierView.tsx`.
   - **بخش خلاصه محاسبه (Calculation Breakdown Card):** اصل بدهی (مانده فاکتور مبنا)، تعداد اقساط، تاریخ اولین سررسید، نرخ کارمزد ماهیانه، روش محاسبه (بهره رأس / عادی)، ضریب ماه‌های مؤثر، کارمزد کل (`20501`)، هزینه عملیات (`20502`)، جمع کل قابل تقسیط، مبلغ پایه قسط، قسط آخر (در صورت وجود تعدیل گردکردن)، نام/شناسه تأییدکننده و تاریخ تأیید.
   - **جدول کامل ریز اقساط و محاسبات:**
     - ستون‌ها: `شماره قسط` | `سررسید` | `مانده اصل ابتدا` | `اصل قسط (principalAmount)` | `بهره/کارمزد (interestAmount)` | `هزینه خدمات (serviceFeeAmount)` | `جمع قسط (amount)` | `وصول‌شده (کل + تفکیک اصل/بهره/خدمات)` | `جریمه دیرکرد (penaltyAmount)` | `مانده قسط` | `مانده اصل پایان` | `وضعیت / تاریخ تسویه`.
     - **ردیف جمع کل** در پایین جدول برای تمام ستون‌های مبلغی (`Σ اصل == اصل فاکتور`، `Σ بهره == کارمزد کل`، `Σ خدمات == هزینه عملیات`، `Σ کل == جمع قابل پرداخت`).
   - **خروجی گزارش:** دکمه چاپ تمیز A4 از طریق `printElementInPortal` + دکمه **دانلود CSV (UTF-8 با BOM)** جهت ارسال مستقیم به مشتری یا حسابدار.
   - استفاده کامل از توکن‌های تم پویا (`--habino-surface`, `--habino-border`, `--habino-ink`, `--habino-accent`, ...) و رعایت قفل کامل در نشست پشتیبانی فقط‌خواندنی.

---

## ۲. [جدید — مصوب بنیان‌گذار] پرونده وام با ریز اقساط، ریز محاسبات و فرم رسمی قرارداد وام

**ریشه کمبود فعلی:** در تب `loans` (`Installments.tsx` خطوط `496–538`)، هیچ نمای پرونده‌ای وجود ندارد؛ کاربر نمی‌تواند جدول کامل اقساط وام و ریز محاسبات نرخ قراردادی/مؤثر را ببیند، چاپ بگیرد یا فرم قرارداد رسمی وام را تنظیم و داخل پرونده نگهداری کند.

### الزامات اجرایی:
1. **مدل داده `LoanContractFormDocument` (`src/types.ts`):**
   - افزودن فیلد اختیاری `contractForm?: LoanContractFormDocument` به `LoanContract`:
     - `contractNumber`, `contractPlace`, `contractDate`, `firstDueDate`
     - مشخصات طرف اول (شرکت/مجموعه — پیش‌پر از `settings`) و طرف دوم (طرف‌حساب — پیش‌پر از `Client`: نام، کد/شناسه ملی، کد اقتصادی، تلفن، نشانی)
     - `subjectSummary`, `amountInWords` (تولید خودکار به حروف فارسی با helper خالص `numberToPersianWords`)
     - `repaymentMethodNote` (توضیح روش اصل مساوی + سود کاهشی قراردادی و تفاوت با بهره مؤثر دفتری)
     - `collateralDescription` (شرح وثیقه/سفته/چک/ضامن)، `latePenaltyClause` (شرط جریمه دیرکرد)، `earlySettlementClause` (شرط تسویه زودهنگام)، `customClauses: string[]`
     - `witnesses: Array<{ name: string; nationalId?: string; phone?: string }>`
     - `lenderSignatureDataUrl?`, `borrowerSignatureDataUrl?` (با استفاده مجدد از `src/components/PhysicalSignatureCanvas.tsx` موجود در پروژه)
     - `status: 'draft' | 'signed'`, `updatedAt`, `updatedBy`
   - پشتیبانی از ثبت اختیاری `contractForm` در `atomicCreateLoanContract` و افزودن متد `atomicUpdateLoanContractForm` (که **هیچ** سند حسابداری/مانده‌ای را تغییر نمی‌دهد و صرفاً سند قراردادی پرونده را با قید `tenantId` و عدم دسترسی در نشست فقط‌خواندنی ذخیره می‌کند).
2. **نمای پرونده وام (`src/components/installments/LoanDossierView.tsx`):**
   - کلیک روی هر ردیف جدول تب `loans`، پرونده همان وام را با ۲ تب داخلی (یا ۲ بخش منظم چاپی) باز می‌کند:
     - **تب ۱ — ریز اقساط و ریز محاسبات وام:**
       - **کارت مبانی محاسبه:** جهت (`وام دریافتی` / `وام پرداختی`)، اصل قرارداد (`principalAmount`)، هزینه مستقیم معامله (`directTransactionCosts`)، ارزش دفتری اولیه (`initialCarryingAmount`)، نرخ قراردادی سالانه و ماهانه، نرخ بهره مؤثر ماهانه (`effectiveMonthlyRate`) و معادل سالانه مؤثر (`(1 + r)^12 - 1`)، جمع کل سود قراردادی، جمع کل بهره مؤثر دفتری، جمع کل اقساط پرداختی، مانده اصل و مانده ارزش دفتری فعلی (هم‌خوان با منطق اصلاح‌شده `loans_vs_gl`!)، مرجع مصوبه و تصویب‌کننده.
       - **یادداشت فنی شفاف:** توضیح دقیق تفاوت سود قراردادی کاهشی با بهره مؤثر دفتری (و عدم ادعای انطباق کامل IFRS 9 صرفاً با این جدول).
       - **جدول کامل ریز اقساط وام (`LoanInstallment[]`):**  
         `شماره قسط` | `سررسید` | `مانده اصل ابتدا (openingPrincipal)` | `اصل قسط (principalAmount)` | `سود قراردادی (contractualInterestAmount)` | `مبلغ قسط (paymentAmount)` | `مانده دفتری ابتدا (openingCarryingAmount)` | `بهره مؤثر دفتری (effectiveInterestAmount)` | `مانده دفتری پایان (closingCarryingAmount)` | `جریمه دیرکرد (penaltyAmount)` | `پرداخت‌شده (paidAmount)` | `وضعیت / تاریخ پرداخت` | `اقدام`.
       - ردیف جمع کل پای جدول + پیش‌نمایش زنده جدول اقساط **پیش از ثبت نهایی** درون مودال «ثبت قرارداد وام» (با فراخوانی مستقیم `calculateLoanSchedule`).
       - دکمه **چاپ پرونده و ریز محاسبات (A4)** با `printElementInPortal` + **دانلود CSV (UTF-8 با BOM)**.
     - **تب ۲ — فرم رسمی قرارداد وام (`src/components/installments/LoanContractFormView.tsx`):**
       - پیش‌پر کردن خودکار از `LoanContract`، `Client`، `BankAccount` و `settings` (مبلغ به عدد و حروف فارسی، جدول خلاصه یا پیوست کامل اقساط، تاریخ‌ها، مرجع مصوبه).
       - امکان تکمیل/ویرایش بندهای وثیقه، جریمه دیرکرد، تسویه زودهنگام، بندهای اختصاصی، شهود و درج امضا با `PhysicalSignatureCanvas` و دکمه ذخیره در پرونده.
       - امکان چاپ رسمی قرارداد + پیوست جدول اقساط (`printElementInPortal`) و نمایش برچسب صادقانه:  
         «الگوی قراردادی درون‌برنامه‌ای — پیش از استناد حقوقی نهایی توسط مشاور حقوقی/وکیل مجموعه بازبینی شود.»
       - در نشست فقط‌خواندنی پشتیبانی و برای سوپرادمین خارج از مستأجر، تمام دکمه‌های ویرایش/ذخیره/امضا غیرفعال باشند (`disabled` + `aria-disabled`).
3. **اتصال مودال ثبت قرارداد وام:**
   - افزودن بخش اختیاری «پیش‌نمایش جدول ریز اقساط» و «تکمیل اولیه اطلاعات فرم قرارداد (محل تنظیم، وثیقه، شروط، شهود)» در مودال ثبت قرارداد وام در `Installments.tsx` تا فرم قرارداد از همان لحظه ایجاد در پرونده درج شود.

---

## ۳. باقی‌مانده واقعی اولویت P0 از پرامپت ۲۱

1. **`src/lib/payrollEngine.ts`:**
   - جایگزینی ثابت‌های هاردکد سال ۱۴۰۳ (`MIN_DAILY_WAGE: 2_388_728`، بن ۱۴ میلیون، مسکن ۹ میلیون، سقف معافیت مالیات ۱۲۰ میلیون و پله‌های قدیمی) با جدول سال‌محور `PAYROLL_RATES_BY_YEAR` (`1403`, `1404`, `1405` به‌همراه override از تنظیمات مستأجر و برچسب واضح برای سالی که نرخ مصوب آن به‌صورت دستی تنظیم/تأیید نشده است).
   - در `auditPayrollPeriod` (خطوط `590–645`):
     - حذف `passed: true` هاردکد بررسی مالیات ماده ۸۴ و جایگزینی با محاسبه و راستی‌آزمایی واقعی نسبت به نرخ سال دوره.
     - افزودن `totalAdvanceDeductions` و `totalOtherDeductions` به `totalCredits` در خط `600` (تا فیش دارای مساعده/کسورات متفرقه اشتباهاً ناتراز گزارش نشود).
     - حذف `const daysRemaining = 25;` هاردکد (خط `622`) و محاسبه واقعی روزهای باقی‌مانده تا پایان ماه بعد شمسی نسبت به `period.year`/`period.month` و تاریخ جاری.
2. **`src/lib/supabaseSyncEngine.ts` — فقط‌خواندنی‌کردن کامل `selfHealTenantLedger` (خطوط `5063+`):**
   - حذف هرگونه تغییر خودکار روی `client.balance` (مثل `repairedClients++` و `return { ...client, balance: 0 }`) و حذف/ویرایش خودکار ردیف‌های دفتر کل.
   - تبدیل خروجی به **گزارش تشخیصی کاملاً فقط‌خواندنی + پیش‌نویس سند اصلاحی پیشنهادی** (با حفظ سازگاری تایپ برای callerهای فعلی یا مهاجرت امن آن‌ها)؛ اعمال هرگونه اصلاح فقط با دکمه و تأیید صریح کاربر مجاز در UI انجام شود.
   - حفظ ۱۰۰٪ قانون عدم دستکاری `accountingEntries` در پس‌زمینه.
3. **`src/lib/financialAccountingEngine.ts` (خطوط `443–502`):**
   - تفکیک `longTermLiabilities` (`statementSection === 'long_term_liability'` مثل `40501`) از `currentLiabilities` (`statementSection === 'current_liability'`) و محاسبه `totalLiabilities = currentLiabilities + longTermLiabilities` (نسبت جاری و نسبت آنی فقط بر پایه `currentLiabilities`!).
   - در حالت `hasStandardGl === true`، خواندن `accountsReceivable` از حساب‌های دریافتنی GL (`102xx`) و `accountsPayable` از حساب‌های پرداختنی GL (`201xx`) — نه مستقیم از `clients`.
   - حذف `return true` پیش‌فرض در `accountingEquationBalanced` وقتی `!hasStandardGl` (ارزیابی واقعی `Math.abs(totalAssets - (totalLiabilities + totalEquity)) <= 0.05` یا گزارش صریح وضعیت نبود GL استاندارد).

---

## ۴. اتصال مرحله‌ای ۴ موتور آماده پرامپت ۲۳ به رابط کاربری

هر ۴ موتور خالص در `src/lib/` آماده و دارای تست واحد هستند؛ آن‌ها را بدون تغییر بی‌مورد در منطق ریاضی به UI واقعی متصل کنید:
1. **`bankReconciliationEngine.ts` → `src/components/Banks.tsx`:** تب/بخش «مغایرت‌گیری بانکی» (ورود CSV صورت‌حساب بانک، تطبیق خودکار/دستی با گردش حساب، نمایش اقلام باز و اختلاف صفر، بدون ثبت سند ساختگی).
2. **`taxReportingEngine.ts` → `src/components/Reports.tsx`:** تب/گزارش «معاملات فصلی ماده ۱۶۹ و اظهارنامه ارزش افزوده» (تطبیق با حساب `20301`، هشدار نبود کد اقتصادی/ملی معتبر و خروجی CSV/چاپی).
3. **`fixedAssetDepreciationEngine.ts` → `src/components/ledger/` (دارایی ثابت و استهلاک):** کارت دارایی ثابت، جدول استهلاک خط مستقیم/نزولی و پیش‌نویس سند استهلاک که فقط با تأیید صریح کاربر در دفتر کل ثبت می‌شود.
4. **`cashFlowStatementEngine.ts` → `src/components/Reports.tsx`:** تب «صورت جریان وجوه نقد (استاندارد شماره ۲)» با تطبیق جمع تغییر نقد با تغییر حساب‌های `101xx`.

---

## ۵. تکمیل واقعی پرامپت ۲۴ (تفکیک فایل‌های سنگین) و همگام‌سازی تم (`15` و `16`)

1. **تفکیک واقعی (نه صرفاً استخراج Badgeهای ۱۵خطی!):**
   - `src/components/Installments.tsx` → استخراج `InstallmentDossierView.tsx`، `LoanDossierView.tsx`، `LoanContractFormView.tsx`، `InstallmentPrintUtils.ts` در `src/components/installments/`.
   - `src/components/Invoices.tsx` (۴٬۱۴۰ خط) → استخراج حداقل بخش‌های مستقل لیست/فیلتر، مودال ثبت/ویرایش و خلاصه/پیش‌نمایش در `src/components/invoices/`.
   - `src/components/PayrollStudio.tsx` (۲٬۸۴۰ خط) → استخراج تب‌های پرسنل، دوره/محاسبه، فیش/دیسکت بیمه و گزارش حسابرسی در `src/components/payroll/`.
   - `src/components/Settings.tsx` (۲٬۴۹۶ خط) → استخراج تب‌های پروفایل/شرکت، حسابداری/مالیات، چاپ/فاکتور و پشتیبان‌گیری در `src/components/settings/`.
   - `src/components/Ledger.tsx` (۲٬۴۲۱ خط — باقی‌مانده پرامپت ۱۵) → استخراج فیزیکی نماهای زیربخش (`ManualJournalEntryView`، `GeneralJournalView`، `GeneralLedgerView` و...) در `src/components/ledger/`.
2. **همگام‌سازی کامل توکن‌های تم پویا:**
   - پاک‌سازی کلاس‌های هاردکد قدیمی (`bg-white`/`slate-*`/`indigo-*`) در `src/components/TenantCrm.tsx` (باقی‌مانده پرامپت ۱۶)، `Installments.tsx` و زیرکامپوننت‌های جدید با توکن‌های `src/index.css` (`--habino-surface`, `--habino-surface-secondary`, `--habino-canvas`, `--habino-border`, `--habino-ink`, `--habino-ink-muted`, `--habino-accent`, `--habino-accent-contrast`, `--habino-accent-soft`) تا عبور کامل از `scan-ui --strict` و `npm run test:ui-regressions`.

---

## ۶. تست‌های الزامی، بازبینی ۳ نقش واقعی و معیار پذیرش

### تست‌های خودکار (`scripts/test-prompt25-consolidated.ts` + رگرسیون هسته)
1. **اقساط فروش:** محاسبه `effectiveMonths = (n+1)/2` برای `n = 6` (`3.5`) و `n = 12` (`6.5`)، ذخیره کامل فیلدهای `invoice.metadata.installmentPlan`، تساوی جمع ستون‌های `principal`/`interest`/`serviceFee` با کل قرارداد و نمایش/سازگاری با قراردادهای قدیمی فاقد metadata جدید.
2. **وام و فرم قرارداد:** نمایش دقیق جدول کامل اقساط وام از `calculateLoanSchedule`، تطبیق مانده ارزش دفتری پرونده با `loans_vs_gl`، ذخیره و به‌روزرسانی `LoanContractFormDocument` بدون ایجاد هیچ تغییر در `accountingEntries` یا `clients.balance`، تبدیل صحیح مبالغ به حروف فارسی (`numberToPersianWords`).
3. **حقوق و دستمزد:** انتخاب نرخ بر اساس سال، بررسی واقعی مالیات ماده ۸۴ در `auditPayrollPeriod` (حالت مطابق و حالت خطا)، لحاظ شدن `totalAdvanceDeductions` و `totalOtherDeductions` در تراز سند و محاسبه پویای `daysRemaining`.
4. **`selfHealTenantLedger` فقط‌خواندنی:** اثبات عدم تغییر آرایه‌های ورودی `clients` و `accountingEntries` و بازگرداندن گزارش و پیش‌نویس اصلاحی به‌جای جهش داده.
5. **`financialAccountingEngine`:** اثبات تفکیک `longTermLiabilities` (`40501`) از `currentLiabilities` در محاسبه نسبت جاری/آنی، خواندن `102xx`/`201xx` از GL در حالت `hasStandardGl` و نبود `return true` پیش‌فرض.
6. **اتصال ۴ موتور پرامپت ۲۳** و بررسی صفر خطای تایپ/بیلد/UI.

### بازبینی الزامی بر اساس ۳ نقش واقعی
- **سوپرادمین خارج از نشست مشاهده:** عدم دسترسی به داده‌های مالی، پرونده اقساط/وام یا ویرایش فرم قرارداد مستأجران.
- **پشتیبان در پنجره ۳۰ دقیقه‌ای فقط‌خواندنی:** امکان مشاهده پرونده‌ها و گزارش‌ها، اما غیرفعال‌بودن کامل ایجاد برنامه اقساط، ثبت وام، ثبت پرداخت، ویرایش/امضای فرم قرارداد و ثبت پیش‌نویس سند اصلاحی.
- **کاربر/کارفرمای مستأجر مستقل:** دسترسی کامل طبق مجوز `accounting:manage_installments` با تم پویا، خروجی چاپ A4 تمیز و CSV فارسی سالم.

### دستورهای تأیید نهایی پیش از ارسال
```bash
npx tsx scripts/test-prompt25-consolidated.ts
npm run typecheck
npm run lint
npm run build
git diff --name-only
```
