# بسته پرامپت‌های آینده تیم توسعه — هابینو حسابداری

تمامی پرامپت‌های فاز اول (`V1.0`) و همچنین پرامپت‌های تکمیل‌شده `04`، `06`، `07`، `08` (تجربه نقش‌محور، فروش امروز من، تسویه و پروفایل)، `09` (QA، سناریوهای مرزی، امنیت و تست مرورگر)، `17` (تنظیمات اختصاصی کاربر مستأجر، TOTP واقعی و قفل اضطراری PIN)، `18` (الگوی Skeleton UI و نشانگر ۴حالته صف آفلاین)، `19` (پیش‌نمایش و برش تعاملی آواتار) و `20` (بازطراحی مینیمال/لیستی صندوق و بانک و ارتقای `Habino LoopGuard`) **تکمیل، تست، در `/RESOLVED_ISSUES_LEDGER.md` ثبت و از این پوشه پاک‌سازی شدند**.

---

## پرامپت‌های باقی‌مانده (فعالِ نیمه‌تمام، مسدود محیطی یا فاز آینده)

| فایل پرامپت | وضعیت / اولویت | موضوع و مانع یا باقی‌مانده واقعی |
| :--- | :---: | :--- |
| `26_BANK_SAMAN_LOAN_TAFSILI_SYNC_AND_ATOMIC_DELETE_PROMPT.md` | **فعال — باگ زنده کشف‌شده در کاردکس بانک سامان** — اولویت **P0** | رفع ۵ باگ فعال روی داده زنده مستأجر `6f7ea18d` (حسین عسگری / بانک سامان): ذخیره `client_name: null` و `reference_type: 'MANUAL'` روی اسناد `LOAN-*`، ثبت `tafsiliTitle` معین کل به‌جای نام بانک، تکرار `'بانک بانک سامان'`، نبود `tafsiliCode`/`groupCode`/`kolCode` روی `10404`/`40106`، نبود پیش‌نمایش خروج نقد `directTransactionCosts` و افزودن `atomicDeleteLoanContract` برای حذف/برگشت اتمیک. |
| `25_CONSOLIDATED_REMAINING_FIXES_INSTALLMENTS_LOAN_DOSSIER_PROMPT.md` | **فعال — مرجع واحد و تجمیعی دور جدید** — اولویت **P0** | تجمیع کامل تمام باقی‌مانده‌های واقعی `21` (`payrollEngine` سال‌محور و حسابرسی واقعی، `selfHealTenantLedger` فقط‌خواندنی، تفکیک بدهی بلندمدت در `financialAccountingEngine`)، اتصال UI ۴ موتور پرامپت `23`، تفکیک واقعی فایل‌های سنگین `24`/`15` و تم `16` **+ ۳ نیاز جدید مصوب بنیان‌گذار:** پرونده اقساط با ریز محاسبات کامل، پرونده وام با ریز اقساط و ریز محاسبات، و فرم رسمی قرارداد وام قابل ذخیره و چاپ در پرونده. |
| `21_DIAGNOSTIC_ENGINE_NO_SELF_HEAL_AND_STANDARDS_AUDIT_PROMPT.md` | **نیمه‌تمام (ادغام جزئی) — باقی‌مانده منتقل به `25`** — اولویت **P0** | `AccountPostingContract`/`40501`/`40102`، `effectiveMonths=(n+1)/2`، `PMT`، انتقال جریمه دیرکرد به `20504`/`10205`، اصلاح `loans_vs_gl` و کسر پرداخت جزئی انجام شد؛ باقی‌مانده (`payrollEngine`، فقط‌خواندنی‌کردن `selfHealTenantLedger`، `financialAccountingEngine`) در **پرامپت `25`** تجمیع شده است. |
| `22_PRODUCTION_HONESTY_SSO_DBF_FIX_AND_CLOUD_PERSISTENCE_PROMPT.md` | **تکمیل و راستی‌آزمایی‌شده در برش اصلی (نگهداری برای مرجع Staging)** | بایت‌های `CP1256`، حذف چک‌های هاردکد `DiagnosticModule`، برچسب شبیه‌ساز TSP و `Math.round`، `bazaarFixtures` و مایگریشن SQL با اصلاح `DROP POLICY`/`COALESCE` ادغام و تست شدند؛ اجرای زنده روی Staging همراه پرامپت `10` انجام می‌شود. |
| `23_COMPETITIVE_PARITY_BANK_REC_VAT169_FIXED_ASSETS_CASHFLOW_PROMPT.md` | **فاز موتورهای خالص تکمیل (اتصال UI منتقل به `25`)** — اولویت **P1** | ۴ موتور خالص (`bankReconciliationEngine`، `taxReportingEngine`، `fixedAssetDepreciationEngine`، `cashFlowStatementEngine`) با تست واحد سبز تحویل شدند؛ اتصال به UI و `store.tsx` در **پرامپت `25`** تجمیع شده است. |
| `24_THEME_UNIFICATION_AND_GOD_COMPONENT_DECOMPOSITION_PROMPT.md` | **ناقص (صرفاً ۳ کامپوننت کوچک) — منتقل به `25`** — اولویت **P2** | تفکیک واقعی `Invoices`، `PayrollStudio`، `Settings`، `Installments` و پاک‌سازی تم در **پرامپت `25`** تجمیع شده است. |
| `15_LEDGER_HUB_AND_SPOKE_REDESIGN_PROMPT.md` | **فعال — پیشرفت ۷۰٪** (باقی‌مانده تفکیک منتقل به `25`) | `LedgerHubView`، `LedgerSubpageHeader`، `LedgerViewId` و برچسب‌های یکدست فعال‌اند؛ تفکیک فیزیکی زیرکامپوننت‌های `Ledger.tsx` در **پرامپت `25`** تجمیع شده است. |
| `16_INTERNAL_CHAT_AND_REFERRALS_REDESIGN_PROMPT.md` | **فعال — پیشرفت ۸۰٪** (باقی‌مانده تم منتقل به `25`) | مایگریشن‌های `20270101`/`20270102` (`crm_channel_members`، `FORCE RLS`، RPCهای اتمیک)، `CrmMemberPicker` و `test:crm-referrals` فعال‌اند؛ پاک‌سازی کلاس‌های قدیمی `TenantCrm.tsx` در **پرامپت `25`** تجمیع شده است. |
| `12_V11_GAP_MATRIX_AND_TWO_PACK_EXECUTION_PROMPTS.md` | **مرجع اصلی و واحد اجرا** (`v1.1.0-rc1` → `v1.1.5` → `v1.2`) | فاز ۱ (`30m`، `Audit Log v2`، `Vazirmatn`، `Alt+L`/`Alt+H`) تکمیل شده؛ فاز ۲ (`account_key`/کاتالوگ ۱۰٬۰۰۰ کالا) و فاز ۳ (`Habino-as-a-Tenant`/وب‌هوک HMAC/کمیسیون) باقی مانده‌اند. |
| `13_ADDENDUM_GAPS_ANNOUNCEMENTS_ADS_MARKET_AND_AUTO_REPRO_PROMPT.md` | **مکمل بدون تکرار** (`v1.1.5`) | بستن بازه `1440` دقیقه و پاک‌سازی `whsec_` تکمیل شده؛ پک `system_announcements` + `ad_campaigns` + `market_rate_sources`/`market_rates_cache` منتظر تثبیت پایلوت RC1 است. |
| `14_HABINO_ATTENDANCE_COMPANION_PWA_MVP_PROMPT.md` | **افزونه مستقل پس از RC1** (`v1.1.6` — `Add-on`) | اپ همراه `PWA` «هابینو حضور» (مسدود تا فریز RC1) + **بخش ۷: فهرست تجمیعی تمام مانده‌های محیطی/پایلوت/قرارداد**. |
| `10_PRE_LAUNCH_LIVE_VERIFICATION_DB_INDEXES_OFFLINE_FONT_AND_CI_HYGIENE_PROMPT.md` | **مسدود محیطی (Live Staging)** | ایندکس‌ها، فونت محلی و اسکن اسرار تکمیل‌اند؛ replay زنده Postgres، تست JWT چندنقشی و بازبینی بازیابی بکاپ نیازمند متغیرهای `DATABASE_URL` / `SUPABASE_DB_URL` و `TEST_JWT_*` روی Staging است. |
| `11_MARKET_NEWS_AND_RATES_SOURCE_SEPARATION_PROMPT.md` | مرجع تکمیلی (`v1.1.5`) | جزئیات فنی SSRF/XXE/XSS/Cache تفکیک RSS مجاز و آداپتور API نرخ بازار (منتظر پایلوت). |
| `../NEXT_STEP_MENA_HYBRID_PROMPT.md` | فاز آینده (بین‌الملل — گام ۲ `m-602`) | گام ۱ (`m-601`: آداپتور `IHabinoDataProvider`، ارز/اعشار و پروفایل انطباق) تکمیل شده؛ گام ۲ (`m-602`: runtimeهای محلی/LAN) برای فاز آینده باقی می‌ماند. |

> **قید اجرایی:** **پرامپت `25`** مرجع واحد و تجمیعی اجرای دور جدید است و تمام باقی‌مانده‌های واقعی `21`، `23`، `24`، `15` و `16` به‌همراه پرونده اقساط/وام و فرم قرارداد وام را پوشش می‌دهد. **پرامپت `12` همراه با مکمل `13`** برای ادامه `v1.1.5`/`v1.2` و **پرامپت `14`** پس از تثبیت پایلوت `v1.1.0-rc1` به‌صورت افزونه مستقل اجرا می‌شوند.

## وضعیت تجمیع اجرای واقعی

- پرامپت‌های `08`، `09`، `17`، `18`، `19` و `20`: **۱۰۰٪ تکمیل، تست‌شده، ثبت‌شده در `RESOLVED_ISSUES_LEDGER.md` و پاک‌سازی‌شده** (نسخه‌های بازگشتی قدیمی از پوشه حذف شدند).
- پرامپت `25` (مرجع واحد جدید): **آماده اجرا برای تیم توسعه** — تجمیع باقی‌مانده‌های `21`/`23`/`24`/`15`/`16` + پرونده اقساط با ریز محاسبات + پرونده وام با ریز اقساط و فرم قرارداد رسمی وام.
- پرامپت `21` (موج ۱A): **ادغام جزئی** — اصلاحات CoA، اقساط/PMT، جریمه دیرکرد و `loans_vs_gl` انجام شده؛ `payrollEngine`، فقط‌خواندنی‌کردن `selfHealTenantLedger` و `financialAccountingEngine` به پرامپت `25` منتقل شد.
- پرامپت `22` (موج ۱B): **ادغام و راستی‌آزمایی‌شده** — اصلاح باگ `DROP POLICY` و `COALESCE` در مایگریشن SQL در ادغام انجام شد؛ فقط اجرای زنده Staging باقی مانده است.
- پرامپت `23` (موج ۲): **فاز موتورهای خالص تکمیل شده** — اتصال ۴ موتور به UI در پرامپت `25` قرار گرفته است.
- پرامپت `24` (موج ۳): **ناقص** — تفکیک واقعی و پاک‌سازی تم در پرامپت `25` قرار گرفته است.
- پرامپت `15`: لایه Hub & Spoke فعال است؛ تفکیک فیزیکی `Ledger.tsx` در پرامپت `25`.
- پرامپت `16`: دیتابیس خصوصی و RPCها فعال‌اند؛ پاک‌سازی تم `TenantCrm.tsx` در پرامپت `25`.
- پرامپت `10`: اسکن اسرار، فونت محلی و ایندکس ایستا تکمیل شده‌اند؛ Live Staging/بکاپ به‌دلیل نبود `DATABASE_URL`/`TEST_JWT_*` هنوز اجرا نشده است.
- پرامپت `11`: منتظر تثبیت پایلوت برای فاز `v1.1.5`.
- پرامپت `12`: فاز ۱ تکمیل شده؛ فازهای کاتالوگ، Live Audit و قراردادی باقی مانده‌اند.
- پرامپت `13`: ۳۰ دقیقه، فونت و اسکن وب‌هوک تکمیل شده‌اند؛ پک اخبار/بازار منتظر پایلوت است.
- پرامپت `14`: فقط رودمپ ثبت شده است؛ اجرای PWA حضوروغیاب تا فریز RC1 مسدود است.
- تمام مانده‌های واقعی محیطی و آینده در بخش ۷ فایل `14_HABINO_ATTENDANCE_COMPANION_PWA_MVP_PROMPT.md` تجمیع شده‌اند.

---

## قوانین مشترک و الزامی برای تمام پرامپت‌ها
* **پروتکل تحویل امن روی مخزن واحد (۳ قفل هم‌زمان):** برای تمام پرامپت‌های `21` تا `24` مخزن جدید **ساخته نمی‌شود**؛ تیم توسعه روی (۱) **برنچ مجزا** (`slice/...`)، (۲) دقیقاً داخل **فهرست سفید فایل‌های مجاز (Allowlist)** ابتدای هر پرامپت و (۳) با ارائه خروجی **`git diff --name-only`** کار می‌کند. تست‌های کل سیستم (`verify:release`) و ادغام نهایی توسط معمار ارشد انجام می‌شود.
* **مجوز صریح بنیان‌گذار (صادرشده):** ایجنت معمار تیم توسعه مجوز کامل برای ویرایش فایل‌های هسته و سرور (`Invoices.tsx`، `Clients.tsx`، `Transactions.tsx`، `Dashboard.tsx`، `store.tsx`، `atomicTransactionWrapper.ts`، `server.ts`) جهت تکمیل پرامپت‌های باز V1.0 (`02`، `03`، `05`، `MAP_ADDRESS_PICKER_PROMPT.md`، `ADMIN_SUPPORT_INFRA_REFACTOR_PROMPTS.md`) دارد؛ مشروط بر حفظ تراز دوبل، قوانین ۹‌گانه و عبور کامل از `npm run verify:release`.
* **مطالعه اجباری پیش از تغییر:** پیش از ویرایش هر ماژول، فایل‌های `AGENTS.md`، `HABINO_KNOWLEDGE_BASE.md` و `RESOLVED_ISSUES_LEDGER.md` را مطالعه کنید و قیدهای ضدبازگشت هر باگ را دقیقاً رعایت نمایید.
* **بازبینی بر اساس ۳ نقش واقعی:** خروجی هر پرامپت باید در سه حالت: (۱) سوپرادمین خارج از جلسه مشاهده، (۲) پشتیبان در پنجره ۳۰ دقیقه‌ای فقط‌خواندنی، و (۳) کاربر/کارفرمای مستأجر مستقل آزمایش شود.
* **تطبیق اجباری استایل (کدهای قبلی و جدید):** تمام صفحات و کامپوننت‌های تولیدی جدید و بخش‌های ساخته‌شده قبلی همان ماژول باید دقیقاً با توکن‌های تم پویا در `src/index.css` (`--habino-surface`، `--habino-surface-secondary`، `--habino-canvas`، `--habino-border`، `--habino-ink`، `--habino-ink-muted`، `--habino-accent`، `--habino-accent-contrast`، `--habino-accent-soft`)، مرجع بصری `src/components/Dashboard.tsx` و کامپوننت‌های مشترک `src/components/common/` (`ModalPortal.tsx`، `ConfirmDialog.tsx`، `FieldHelpTooltip.tsx`) هم‌خوان شوند و از `npm run test:ui-regressions` و `scan-ui --strict` بدون خطا عبور کنند.
* **حفظ صحت ریاضی هسته:** فرمول‌های تراز دوبل، سود و زیان، میانگین موزون کاردکس و مالیات نباید دچار مغایرت شوند.
* **چرخه تایید پس از اجرا:**
```bash
npm run typecheck
npm run lint
npm run build
npm run verify:release
```
