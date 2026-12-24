# **Habino LoopGuard** — راهنمای کامل و قدم‌به‌قدم (ویژه شروع از صفر)

> **زبان:** فارسی | [English Guide (`README.en.md`)](./README.en.md) | [راهنمای ساخت سناریوی تست مصنوعی (`docs/SCENARIO_TESTING_GUIDE.md`)](./docs/SCENARIO_TESTING_GUIDE.md) | [مستند معماری انگلیسی (`docs/ARCHITECTURE.en.md`)](./docs/ARCHITECTURE.en.md)  
> **نام بسته:** `habino-loopguard` | **طراحی و ساخت:** **مهندس فرید تهرانی (Farid Tehrani)** — مجوز [MIT](./LICENSE)  
> **جداسازی کامل:** هسته `Habino LoopGuard` کاملاً عمومی است؛ هر پروژه پک سناریوی تست مصنوعی و اوراکل ریاضی اختصاصی خودش را **بیرون از این پوشه** پیاده‌سازی و به `src/scenarioRunner.ts` متصل می‌کند.

## چرا **Habino LoopGuard** ساخته شد؟

در جریان کدنویسی مستمر با هوش مصنوعی و رفع پی‌درپی خطاها، بارها با یک تجربه آشنا و آزاردهنده روبه‌رو شدیم: **اصلاح یک ایراد در یک بخش، باعث بروز خطا یا بازگشت باگ در بخش دیگری از نرم‌افزار می‌شد.**

برای پایان دادن به این چرخه فرسایشی، تصمیم گرفتیم این ابزار کمکی مستقل را بسازیم تا هر خطا در یک **حلقه بسته و منظم** مدیریت شود: تشخیص خطا، تولید پرامپت دقیق، ثبت تست رگرسیون، تأیید انسانی و همگام‌سازی خودکار با دفترچه باگ و رودمپ.

پس از اینکه استفاده از این ابزار در پروژه خودمان کمک کرد باگ‌ها و خطاهای بازگشتی را به صفر برسانیم، تصمیم گرفتیم آن را به صورت آزاد و رایگان به تمام دوستان برنامه‌نویس—چه **تازه‌کار** و چه **حرفه‌ای**—هدیه بدهیم تا با خیال راحت‌تر و نظم بیشتر کنار هوش مصنوعی نرم‌افزار بسازند.

---

این ابزار هیچ وابستگی به پروژه خاصی ندارد و روی هر پروژه نرم‌افزاری (وب، موبایل، بک‌اند، Node.js و React) کار می‌کند.

> **اگر هیچ آشنایی قبلی با این ابزار ندارید، دقیقاً از مرحله ۱ (یا بخش سپردن به هوش مصنوعی کدنویس) شروع کنید.**

---

## این ابزار چه کاری انجام می‌دهد؟ (در یک نگاه)

```text
کشف خطا (دستی یا از گزارش تست)
   ↓
ساخت خودکار پرامپت دقیق اصلاح (با مسیر فایل‌ها و قوانین پروژه)
   ↓
اصلاح کد توسط برنامه‌نویس یا هوش مصنوعی
   ↓
ثبت تست رگرسیون پاس‌شده (قانون No Test, No Close)
   ↓
تأیید نهایی انسانی (Human-in-the-Loop)
   ↓
بستن باگ + تولید خودکار دفترچه باگ (.md) و فایل همگام‌سازی رودمپ (.json)
```

---

## سریع‌ترین روش: همه کارها را به هوش مصنوعی کدنویس بسپارید!

اگر نمی‌خواهید دستی فایل‌ها را متصل یا دستورات را تنظیم کنید، می‌توانید **تمام مراحل نصب، اتصال خط فرمان، و قرار دادن داشبورد عیب‌یاب و رودمپ را به GitHub Copilot یا هر ادیتور کدنویسی هوش مصنوعی دیگری** (مثل **Cursor**، **Windsurf**، **Claude Code** و مشابه آن‌ها) بسپارید.

کافی است:
1. فقط پوشه `ai-engineering-loop/` را در ریشه (Root) پروژه خودتان کپی کنید.
2. چت هوش مصنوعی ادیتورتان را باز کنید.
3. یکی از دو پرامپت زیر (فارسی یا انگلیسی) را دقیقاً کپی و ارسال کنید:

### پرامپت آماده (فارسی)

```text
پوشه ai-engineering-loop در ریشه پروژه قرار دارد. لطفاً اول فایل ai-engineering-loop/README.md را کامل بخوان و سپس این ابزار را به شکل استاندارد و امن به پروژه من متصل کن:

1. بدون تغییر در منطق اصلی برنامه من، پوشه ai-engineering-loop را راه‌اندازی کن (npm install، typecheck و اجرای تست خودکار آن).
2. اگر فایل‌های `AGENTS.md`، `KNOWLEDGE_BASE.md` یا `BUG_NOTEBOOK.md` در ریشه پروژه وجود ندارند، قالب‌های فارسی آماده داخل `ai-engineering-loop/templates/` را در ریشه پروژه کپی و بر اساس ساختار واقعی همین پروژه تکمیل کن.
3. اسکریپت‌های eng-loop و init را با تنظیمات مناسب همین پروژه (project-id، project-name، verify-cmd و --rules="AGENTS.md,KNOWLEDGE_BASE.md,BUG_NOTEBOOK.md") اجرا کن تا artifacts/engineering-loop/ledger.json ساخته شود.
4. داشبورد تعاملی ai-engineering-loop/dashboard/EngineeringLoopDashboard.tsx را فقط در بخش مدیریت/توسعه (Admin یا Dev Route و نه برای کاربران عادی) اضافه کن و اگر پروژه React ندارد، جایگزین مناسب استفاده از خروجی‌های CLI را توضیح بده.
5. در صورت نیاز به lucide-react آن را نصب کن، اما از افزودن وابستگی غیرضروری یا تغییر فایل‌های حساس پروژه خودداری کن.
6. گزارش خطای واقعی یا خروجی تست‌های موجود در همین پروژه را به قالب JSON استاندارد این ابزار (layers[].probes[] یا findings[] یا checks[]) متصل کن تا دکمه ورود گزارش در داشبورد و دستور ingest-qa کار کنند.
7. اتصال همگام‌سازی رودمپ را طوری تنظیم کن که مایلستون‌های تولیدشده از حلقه عیب‌یابی در کنار باگ‌ها نمایش داده شوند و هیچ باگی بدون ثبت علت ریشه‌ای، خلاصه رفع، تست رگرسیون پاس‌شده و تأیید انسانی بسته نشود.
8. اگر سرور توسعه محلی وجود دارد، در صورت صلاح‌دید سه آدرس اختیاری /api/eng-loop/ledger (GET/PUT) و /api/eng-loop/run (POST) را فقط در محیط توسعه/ادمین متصل کن.
9. در پایان build، typecheck و تست‌های اصلی پروژه من را اجرا کن و فقط در یک خلاصه کوتاه بگو داشبورد در چه مسیری قرار گرفته و چه دستوراتی باید اجرا شوند.
```

### Ready-to-Copy Prompt (English)

```text
I copied the standalone `ai-engineering-loop` folder into the root of this project. Please read `ai-engineering-loop/README.md` first, then integrate it cleanly and safely into my app without changing any core business logic:

1. Install dependencies inside `ai-engineering-loop` and run its `typecheck` and `test` scripts to verify it works.
2. If `AGENTS.md`, `KNOWLEDGE_BASE.md`, or `BUG_NOTEBOOK.md` do not exist at the project root, copy the templates from `ai-engineering-loop/templates/` (`*.template.en.md` or `*.template.md`) to the root and populate them using this project's real structure.
3. Initialize the single source of truth ledger (`artifacts/engineering-loop/ledger.json`) using this project's real `project-id`, `project-name`, `verify-cmd`, and `--rules="AGENTS.md,KNOWLEDGE_BASE.md,BUG_NOTEBOOK.md"`.
4. Mount `ai-engineering-loop/dashboard/EngineeringLoopDashboard.tsx` strictly inside an admin/dev-only route (never expose it to regular end users). Install `lucide-react` only if missing.
5. Map or export this project's existing test/diagnostic output into one of the supported JSON report shapes (`layers[].probes[]`, `findings[]`, or `checks[]`) so both the dashboard import button and CLI `ingest-qa` work out of the box.
6. Wire roadmap sync cleanly while preserving the strict quality gates (`No Test, No Close`: root cause, fix summary, passing regression test ref, and explicit human approval required before closing any bug).
7. Optionally expose `/api/eng-loop/ledger` (`GET`/`PUT`) and `/api/eng-loop/run` (`POST`) strictly in local dev/admin mode if the project has a dev server.
8. Run the project's build, typecheck, and tests, then reply with a concise summary of where the dashboard lives and how to use it.
```

> اگر ترجیح می‌دهید همه مراحل را خودتان و بدون کمک هوش مصنوعی انجام دهید، از **مرحله ۱** به ترتیب ادامه دهید.

---

## مرحله ۱: فایل‌ها را دقیقاً کجای پروژه خودتان قرار دهید؟

کل پوشه `ai-engineering-loop/` را **در ریشه (Root) پروژه خودتان** کپی کنید (کنار فایل `package.json` پروژه اصلی‌تان). ساختار نهایی باید دقیقاً این‌گونه باشد:

```text
your-project/                           <-- ریشه پروژه خودتان
├── package.json                        <-- فایل اصلی پروژه شما
├── src/                                <-- کدهای پروژه شما
└── ai-engineering-loop/                <-- این پوشه را دقیقاً اینجا کپی کنید
    ├── package.json
    ├── tsconfig.json
    ├── README.md
    ├── templates/                      <-- قالب‌های آماده AGENTS.md، دفترچه دانش و دفترچه باگ (فارسی و انگلیسی)
    │   ├── AGENTS.template.md
    │   ├── KNOWLEDGE_BASE.template.md
    │   ├── BUG_NOTEBOOK.template.md
    │   ├── AGENTS.template.en.md
    │   ├── KNOWLEDGE_BASE.template.en.md
    │   └── BUG_NOTEBOOK.template.en.md
    ├── examples/
    │   └── sample-fault-report.json    <-- نمونه گزارش خطا برای تست اولیه
    ├── src/
    │   ├── engineeringLoopCore.ts      <-- هسته اصلی (بدون وابستگی)
    │   ├── learningEngine.ts           <-- موتور یادگیری کنترل‌شده (Human-in-the-Loop)
    │   ├── uiAudits.ts                 <-- اسکنر عمومی رابط کاربری و اجرای قوانین تأییدشده
    │   ├── cli.ts                      <-- ابزار خط فرمان
    │   └── test.ts                     <-- تست خودکار این ابزار
    ├── skills/                         <-- بسته ۵ اسکیل حرفه‌ای قابل عرضه در مارکت‌پلیس (`SKILL.md`)
    │   ├── README.md
    │   ├── README.fa.md
    │   ├── validate-skills.mjs
    │   ├── loopguard-closed-loop/
    │   ├── loopguard-ui-audit/
    │   ├── loopguard-controlled-learning/
    │   ├── loopguard-project-governance/
    │   └── loopguard-roadmap-sync/
    └── dashboard/
        ├── EngineeringLoopDashboard.tsx <-- داشبورد تعاملی React (اختیاری)
        └── loopDashboardAdapter.ts      <-- آداپتور مرورگر برای داشبورد (اختیاری)
```

> **نکته:** می‌توانید پوشه `ai-engineering-loop` را هم به صورت **کاملاً مستقل در یک مخزن جداگانه** باز کنید و هم **داخل پروژه فعلی‌تان** نگه دارید؛ در هیچ حالتی فایل‌های اصلی پروژه شما را تغییر نمی‌دهد.

---

## مرحله ۲: نصب و اولین اجرای آزمایشی

ترمینال (PowerShell / Bash / Terminal داخل VS Code) را باز کنید و دقیقاً این دستورات را به ترتیب بزنید:

```bash
# ۱) وارد پوشه ابزار شوید
cd ai-engineering-loop

# ۲) وابستگی‌های سبک توسعه را نصب کنید (فقط یک‌بار لازم است)
npm install

# ۳) مطمئن شوید همه چیز سالم نصب شده است
npm run typecheck
npm test
```

اگر در پایان عبارت `STANDALONE AI ENGINEERING LOOP TESTS PASSED.` را دیدید، ابزار کاملاً آماده است.

---

## مرحله ۲.۵: ۳ فایل مکمل — چیستند، چه کاری انجام می‌دهند و چگونه برای هر پروژه تنظیم شوند؟

وقتی با هوش مصنوعی (مثل GitHub Copilot، Cursor، Windsurf یا Claude Code) کار می‌کنید، چت‌های جدید حافظه قبلی را فراموش می‌کنند. راز اصلی جلوگیری از خراب‌شدن بخش‌های دیگر برنامه، داشتن **۳ فایل ساده در ریشه پروژه خودتان** است که به‌عنوان «قانون»، «حافظه معماری» و «دفترچه تجربه باگ‌ها» عمل می‌کنند.

قالب‌های آماده هر ۳ فایل در پوشه `ai-engineering-loop/templates/` قرار دارند. پس از کپی در **ریشه پروژه خودتان**، پسوند `.template` را حذف کنید:

### ۱) فایل `AGENTS.md` (منشور و قوانین دائمی هوش مصنوعی)
* **چیست؟** یک فایل متنی ساده که بسیاری از ادیتورها و ایجنت‌های هوش مصنوعی آن را به‌طور خودکار در ابتدای کار می‌خوانند؛ مثل یک «برگه قوانین روی میز برنامه‌نویس جدید».
* **چه کاری انجام می‌دهد؟** به هوش مصنوعی دستور می‌دهد که بدون اجازه سراغ بخش‌های قفل‌شده نرود، کل فایل را بی‌دلیل بازنویسی نکند، داده فرضی یا کلید محرمانه وارد کد نکند و بدون تست رگرسیون هیچ باگی را «حل‌شده» اعلام نکند.
* **چگونه برای پروژه خودتان تنظیمش کنید؟**
  1. فایل `templates/AGENTS.template.md` را به ریشه پروژه کپی و نامش را `AGENTS.md` بگذارید.
  2. نام **ماژول‌های حساس و قفل‌شده** پروژه خودتان (مثلاً پرداخت، احراز هویت یا هسته محاسبات) را بنویسید.
  3. **دستور تست نهایی** پروژه خودتان (مثلاً `npm run build && npm test`) را قرار دهید.
  4. **نقش‌های واقعی کاربران** را مشخص کنید (مثلاً کاربر مهمان، کاربر عادی، مدیر) تا هوش مصنوعی همه جریان‌ها را از دید آن‌ها بررسی کند.

### ۲) فایل `KNOWLEDGE_BASE.md` (کتابخانه دانش و مرجع واحد حقیقت)
* **چیست؟** دفترچه مرجع معماری پروژه شما؛ مثل «نقشه ساختمان» نرم‌افزار که می‌گوید هر بخش کجاست و بر چه پایه‌ای ساخته شده است.
* **چه کاری انجام می‌دهد؟** جلوی حدس‌زدن هوش مصنوعی را می‌گیرد؛ وقتی مدل می‌داند مسیر دقیق فایل‌ها چیست، از چه دیتابیس یا فریم‌ورکی استفاده می‌شود و چه تصمیماتی قبلاً گرفته شده‌اند، تغییر بسیار دقیق‌تری می‌دهد و ساختار پروژه را به هم نمی‌ریزد.
* **چگونه برای پروژه خودتان تنظیمش کنید؟**
  1. فایل `templates/KNOWLEDGE_BASE.template.md` را به ریشه پروژه کپی و نامش را `KNOWLEDGE_BASE.md` بگذارید.
  2. در بخش **معرفی پروژه** یک توضیح ۲ جمله‌ای از هدف برنامه، زبان/فریم‌ورک و پایگاه داده بنویسید.
  3. در جدول **ساختار ماژول‌ها**، نام ماژول‌ها و مسیر پوشه‌های اصلی پروژه خودتان را وارد کنید (و جلوی بخش‌های پایدار وضعیت «قفل‌شده» بگذارید).
  4. **قوانین غیرقابل‌تخطی** پروژه (مثلاً «اعتبارسنجی همیشه سمت سرور انجام شود») و هر **تصمیم معماری مهم (ADR)** را همان‌جا ثبت و به‌روز نگه دارید.

### ۳) فایل `BUG_NOTEBOOK.md` (دفترچه باگ و قیدهای ضدبازگشت)
* **چیست؟** دفترچه ثبت کوتاه و همیشگی باگ‌های مهمی که در گذشته اتفاق افتاده و رفع شده‌اند؛ مثل «لیست هشدارهای فنی».
* **چه کاری انجام می‌دهد؟** مانع تکرار یک اشتباه تکراری می‌شود. هر بار که قرار است بخش حساسی تغییر کند، شما یا هوش مصنوعی این دفترچه را می‌بینید تا همان الگوی خطاساز دوباره وارد کد نشود.
* **چگونه برای پروژه خودتان تنظیمش کنید؟**
  1. فایل `templates/BUG_NOTEBOOK.template.md` را به ریشه پروژه کپی و نامش را `BUG_NOTEBOOK.md` بگذارید.
  2. لازم نیست از روز اول چیزی داخلش بنویسید (مثال آموزشی `BUG-0000` را می‌توانید بعداً حذف کنید).
  3. **فقط زمانی یک باگ را اینجا ثبت کنید** که علت ریشه‌ای، فایل‌های درگیر، الگوی ممنوعه و **نام تست رگرسیون پاس‌شده** آن مشخص شده باشد (در ۴ تا ۵ خط فشرده).
  4. در **Habino LoopGuard**، فایل خودکار `artifacts/engineering-loop/BUG_LEDGER.generated.md` جدا از این فایل ساخته می‌شود تا پس از بازبینی انسانی، فقط موارد مهم و نهایی را به `BUG_NOTEBOOK.md` منتقل کنید.

### این ۳ فایل چطور کنار هم کار می‌کنند؟
1. `AGENTS.md` می‌گوید **چطور باید کار کرد**.
2. `KNOWLEDGE_BASE.md` می‌گوید **پروژه الان چطور ساخته شده**.
3. `BUG_NOTEBOOK.md` می‌گوید **قبلاً کجاها خطا خوردیم و چه چیزی نباید تکرار شود**.
4. و دستور `init` با پارامتر `--rules="AGENTS.md,KNOWLEDGE_BASE.md,BUG_NOTEBOOK.md"` هر ۳ فایل را مستقیم در تمام پرامپت‌های اصلاح تولیدشده ارجاع می‌دهد.

> **نکته برای مبتدی‌ها:** اگر هنوز نمی‌دانید داخل این ۳ فایل چه بنویسید، نگران نباشید؛ کافی است همان **پرامپت آماده بخش اول** را به GitHub Copilot یا ادیتور هوش مصنوعی خودتان بدهید تا کدهای پروژه شما را بخواند و پیش‌نویس دقیق هر ۳ فایل را برای شما پر کند.

---

## مرحله ۳: راه‌اندازی برای پروژه خودتان

یک بار دستور زیر را اجرا کنید تا پایگاه داده واحد (`ledger.json`) برای پروژه شما ساخته شود. مقادیر داخل گیومه را با اطلاعات پروژه خودتان عوض کنید:

```bash
npm run eng-loop -- init \
  --project-id=my-shop \
  --project-name="My Shop" \
  --lang=fa \
  --verify-cmd="npm test" \
  --rules="AGENTS.md,KNOWLEDGE_BASE.md,BUG_NOTEBOOK.md"
```

| پارامتر | معنی | مثال |
| :--- | :--- | :--- |
| `--project-id` | شناسه کوتاه انگلیسی پروژه | `my-shop` |
| `--project-name` | نام نمایشی پروژه | `"فروشگاه من"` |
| `--lang` | زبان پرامپت‌ها و دفترچه باگ (`fa` یا `en`) | `fa` |
| `--verify-cmd` | دستور تست اصلی پروژه شما | `"npm test"` |
| `--rules` | فایل‌های قوانین پروژه شما (با کاما جدا کنید) | `"AGENTS.md,README.md"` |

---

## مرحله ۴: طریقه استفاده روزمره (روش خط فرمان / CLI)

### الف) ثبت دستی یک باگ یا ایراد
هر زمان در پروژه خودتان باگی دیدید:

```bash
npm run eng-loop -- add \
  --title="دکمه پرداخت در موبایل کار نمی‌کند" \
  --severity=P0 \
  --module=checkout \
  --files="src/pages/Checkout.tsx,src/api/payment.ts" \
  --milestone="v1-payments" \
  --summary="با کلیک روی دکمه پرداخت هیچ درخواستی ارسال نمی‌شود."
```

* **شدت‌ها (`--severity`):**
  * `P0` = بحرانی (عرضه پروژه را متوقف می‌کند)
  * `P1` = مهم
  * `P2` = جزئی یا بهبود

### ب) ورود خودکار خطاها از یک فایل گزارش JSON
اگر خروجی تست یا اسکریپت عیب‌یاب پروژه خودتان را در قالب JSON دارید، کافی است آن را به دستور زیر بدهید (برای آزمایش، می‌توانید از فایل نمونه `examples/sample-fault-report.json` استفاده کنید):

```bash
npm run eng-loop -- ingest-qa --input=examples/sample-fault-report.json
```

**قالب‌های JSON پشتیبانی‌شده:**
ابزار این قالب‌ها را به‌صورت خودکار می‌شناسد:
1. `{ "layers": [{ "id": "api", "probes": [{ "id": "p1", "title": "...", "status": "critical", "summary": "..." }] }] }`
2. `{ "findings": [{ "id": "f1", "title": "...", "severity": "P0", "module": "...", "filePaths": ["..."] }] }`
3. `{ "checks": [{ "id": "c1", "name": "...", "passed": false, "error": "..." }] }`
4. آرایه مستقیم از آبجکت‌های خطا (`[...]`).

### پ) تولید پرامپت اصلاح و دفترچه باگ
پس از هر ثبت یا ورود خطا، خروجی‌ها در پوشه زیر تولید می‌شوند (و هر زمان خواستید می‌توانید با `npm run eng-loop -- sync` دوباره آن‌ها را بسازید):

```text
ai-engineering-loop/artifacts/engineering-loop/
├── ledger.json                    <-- منبع واحد حقیقت (همه چیز از اینجا ساخته می‌شود)
├── BUG_LEDGER.generated.md        <-- دفترچه باگ خوانا با جدول خلاصه
├── PROMPT_QUEUE.generated.md      <-- فهرست همه باگ‌های باز و پرامپت آن‌ها
├── ROADMAP_SYNC.generated.json    <-- وضعیت پیشنهادی برای همگام‌سازی با رودمپ
└── prompts/
    └── BUG-0001_checkout.md       <-- فایل پرامپت دقیق هر باگ (کپی کنید و به هوش مصنوعی بدهید!)
```

**طرز استفاده از پرامپت تولید‌شده:**
فایل `prompts/BUG-0001_checkout.md` را باز کنید، محتوایش را کپی کنید و دقیقاً به ابزار هوش مصنوعی یا برنامه‌نویس بدهید تا فقط همان فایل‌های مشخص‌شده را اصلاح کند.

### ت) بستن باگ (فقط بعد از اصلاح، تست و تأیید!)
این ابزار برای جلوگیری از بسته‌شدن اشتباهی باگ‌ها، **بدون ارائه این ۵ مورد اجازه بستن باگ را نمی‌دهد**:

```bash
npm run eng-loop -- resolve \
  --bug=BUG-0001 \
  --root-cause="خطای نام رویداد onClick روی دکمه پرداخت" \
  --fix="اصلاح هندلر کلیک و افزودن حالت لودینگ" \
  --test="npm test -- checkout" \
  --passed=true \
  --approved=true \
  --approved-by="Ali Rezaei"
```

* اگر `--passed=true` یا `--approved=true` نباشد، دستور با خطا متوقف می‌شود و باگ باز می‌ماند.
* اگر باگی که قبلاً `resolved` شده در گزارش بعدی دوباره شکست بخورد، **به‌صورت خودکار بازگشایی می‌شود**.

### ث) اسکن خودکار ایرادهای رایج رابط کاربری (`scan-ui`)
این ابزار به‌صورت آماده سیزده بررسی عمومی را روی کل کامپوننت‌های React/TSX، فایل‌های TS/JS و CSS هر پروژه اجرا می‌کند (دوزبانه فارسی و انگلیسی):
1. **تطابق برچسب فیلدهای قیمت خرید/فروش:** پیدا کردن فیلدهای خرید/بهای تمام‌شده بدون برچسب قابل‌مشاهده، دارای برچسب `sr-only` یا دارای برچسب/راهنمای اشتباه فروش (و برعکس).
2. **کنتراست حالت تیره در برگه‌های سفید چاپی:** پیدا کردن بخش‌های چاپی سفید (`bg-white`) بدون رنگ متن تیره صریح، سلول‌های `<td>` بدون رنگ متن صریح در اسناد ایزوله‌شده، و استثناهای CSS که ممکن است متن صفحه اصلی را در تم تیره سفید روی سفید کنند.
3. **گسترش افقی ستون شرح جداول:** پیدا کردن ستون‌های `شرح سند`/`Description` فاقد حداقل عرض افقی (`min-w-*`) که باعث فشرده‌شدن و شکست عمودی متن می‌شوند.
4. **بسته‌شدن خودکار منوهای بازشوی شناور:** پیدا کردن منوهای شناور ساخته‌شده با `<details>` یا پاپ‌اورهای فاقد بسته‌شدن خودکار با کلیک بیرون صفحه (`pointerdown`/`mousedown`) و کلید `Escape`.
5. **سلامت خروجی و دانلود فایل (PDF / PNG / CSV / Blob):** پیدا کردن `allowTaint: true` در کنار `toDataURL`/`toBlob`، آزادسازی هم‌زمان یا زودهنگام `URL.revokeObjectURL` پس از `.click()` (کمتر از ۳۰ ثانیه که باعث گیرکردن فایل روی `.crdownload` می‌شود)، و انتساب مستقیم `data:` URI به `link.href`.
6. **بسته‌شدن فرم‌های مودال پس از ثبت (با استثنای ثبت پشت سر هم):** پیدا کردن فرم‌های داخل `<ModalPortal>` که پس از پایان موفق عملیات بسته نمی‌شوند؛ فرم‌های نیازمند ثبت پی‌درپی با `data-keep-open-on-submit="true"` یا `data-rapid-entry` از این قانون معاف می‌شوند.
7. **تناسب و مینیمال‌بودن دکمه‌های عملیاتی (`ui-oversized-action-button`):** پیدا کردن دکمه‌های `<button>` بسیار بزرگ و بدفرم (مثل `py-3.5+`، ترکیب‌های `py-3`، `py-2.5` همراه با `text-sm+`، `px-6+ py-2+`، `font-black/extrabold` روی CTA، سایه/گرادیان سنگین `px-5 py-2.5` یا دکمه‌های اصلی کشیده با `flex-1`)؛ دکمه‌های عمدی لندینگ با ویژگی `data-hero-cta="true"` معاف می‌شوند.
8. **حذف هایلایت‌ها و بج‌های شلوغ داخل جداول (`ui-table-status-highlight-pill`):** پیدا کردن `<span>`های دارای کادر و پس‌زمینه رنگی (`bg-*-50/100/200` + `px-* py-*` + `rounded-*`) در سلول‌های `<td>` برای جایگزینی با نوشته ساده و رنگیِ استاندارد (موارد استثنا با `data-allow-pill="true"` معاف می‌شوند).
9. **قفل اسکرول صفحه پشت مودال‌ها (`ui-modal-background-scroll-lock`):** پیدا کردن مودال‌ها و پورتال‌هایی که هم‌زمان `document.documentElement` و `document.body` را با شمارنده ارجاع (`ref-count`) و قانون CSS سراسری `@media screen` قفل نمی‌کنند و باعث نمایش اسکرول صفحه زیر فرم می‌شوند (موارد استثنا با `data-no-scroll-lock` معاف می‌شوند).
10. **ایزوله‌سازی مودال‌های تمام‌صفحه (`ui-fullscreen-modal-isolation`):** پیدا کردن `<ModalPortal>`های بدون پس‌زمینه/پوشش مات (`bg-*`) یا دارای حاشیه بیرونی ثابت (`p-4`/`sm:p-6`) که با حالت تمام‌صفحه (`p-0`) تداخل دارند و باعث ترکیب شدن هدر مودال با صفحه زیر می‌شوند.
11. **هم‌ترازی سطح مینیمال و توکن تم (`ui-minimal-surface-token-alignment`):** شناسایی سایه‌ها و گوشه‌های اغراق‌شده، انیمیشن‌های شلوغ، سطوح ثابت سفید/خاکستری و گرادیان یا سایهٔ تزئینی در کارت‌ها؛ سطح چاپی/لوگوی عمدی با `data-allow-surface-override="true"` مستثنا می‌شود.
12. **دیالوگ بومی و پورتال خام (`ui-native-dialog-and-raw-portal`):** شناسایی `confirm()`/`alert()`/`prompt()` مرورگر و `createPortal` خارج از `common/`؛ استثنای چاپ/توست باید نزدیک پورتال با `data-allow-raw-portal="true"` یا `ui-audit-allow-raw-portal` مشخص شود.
13. **حذف مخرب بدون تأیید (`ui-unconfirmed-destructive-delete`):** شناسایی اتصال مستقیم handlerهای `handleDelete*`/`delete*` به کلیک بدون `ConfirmDialog` یا وضعیت تأیید قابل‌تشخیص.

```bash
npm run scan-ui -- --dir=src/components --css=src/index.css --out=artifacts/engineering-loop/ui-report.json --ingest --strict
```
*(اگر `--ingest` را بزنید، موارد پیداشده مستقیماً وارد `ledger.json` می‌شوند و پرامپت اصلاحشان ساخته می‌شود؛ در غیر این صورت فقط گزارش JSON تولید می‌شود.)*
قانون‌های ۱۱ تا ۱۳ به‌صورت پیش‌فرض هشدار می‌دهند و با `--new-ui-audit-severity=critical` می‌توان سطح هر سه قانون جدید را به بحرانی تغییر داد.

### چ) موتور یادگیری کنترل‌شده از کشف‌های انسانی (`learn`)
هر کشف انسانی به‌صورت پیش‌فرض در وضعیت `draft` ذخیره می‌شود و **بدون اجرای آزمایشی (`dry-run`) و تأیید صریح انسانی (`--approved`)** هرگز وارد `scan-ui` نمی‌شود:

```bash
# ۱) ثبت کشف انسانی (یا ارتقای یک باگ از ledger.json با learn from-bug)
npm run eng-loop -- learn capture \
  --title="ممنوعیت window.confirm در رابط کاربری" \
  --symptom="پنجره بومی مرورگر تجربه کاربری را مخدوش می‌کند" \
  --root-cause="فراخوانی مستقیم window.confirm به‌جای ConfirmDialog" \
  --bad-example="window.confirm('حذف شود؟')" \
  --good-example="openConfirmDialog(...)" \
  --pattern="window\.confirm\(" \
  --ext=".tsx"

# ۲) اجرای آزمایشی بدون شکست دادن CI برای بررسی خطاهای کاذب
npm run eng-loop -- learn dry-run --dir=src/components

# ۳) تأیید صریح انسانی و فعال‌سازی در scan-ui
npm run eng-loop -- learn approve --rule=LRN-0001 --approved --approved-by="Farid Tehrani"
npm run scan-ui -- --dir=src/components --learned-rules=artifacts/engineering-loop/learned-rules.json --strict

# ۴) ثبت بازخورد واقعی/کاذب، بازنشستگی قوانین پرنویز و خروجی امن بین‌پروژه‌ای
npm run eng-loop -- learn feedback --rule=LRN-0001 --outcome=tp
npm run eng-loop -- learn deprecate --rule=LRN-0001 --reason="جایگزین با تست AST"
npm run eng-loop -- learn export --out=artifacts/engineering-loop/portable-rules.json
```

*(قوانین دارای توکن محرمانه/مسیر محلی یا الگوهای regex ناامن `ReDoS` به‌صورت خودکار مسدود می‌شوند و قوانین دارای ۳+ خطای کاذب با دقت کمتر از ۶۰٪ برای بازبینی پرچم‌گذاری می‌شوند.)*

### ج) بررسی آماده بودن پروژه برای انتشار (گیت CI/CD)
```bash
npm run eng-loop -- status --strict
```
اگر حتی یک باگ `P0` باز باشد، این دستور کد خروج `2` (خطا) برمی‌گرداند تا در GitHub Actions یا فرآیند انتشار متوجه شوید نسخه هنوز آماده عرضه نیست.

---

## مرحله ۵: استفاده از داشبورد تعاملی در پروژه‌های React (اختیاری)

اگر پروژه شما از **React + Tailwind CSS** استفاده می‌کند و می‌خواهید یک صفحه گرافیکی تعاملی داشته باشید:

### ۱) نصب آیکون‌ها در پروژه اصلی شما (اگر ندارید)
```bash
npm install lucide-react
```

### ۲) نمایش داشبورد در یکی از صفحات ادمین یا ابزار توسعه پروژه
> **هشدار امنیتی:** این صفحه را فقط در بخش مدیریت/توسعه (`/admin` یا محیط محلی) قرار دهید، نه در معرض دید کاربران عادی سایت.

```tsx
import { EngineeringLoopDashboard } from '../ai-engineering-loop/dashboard/EngineeringLoopDashboard';

export function EngineeringLoopPage() {
  return (
    <div className="p-6 max-w-7xl mx-auto">
      <EngineeringLoopDashboard
        defaultLanguage="fa"          // "fa" (راست‌به‌چپ) یا "en" (چپ‌به‌راست)
        storageKey="my-app:loop:v1"   // یک کلید یکتا برای ذخیره در مرورگر
        onLedgerChange={(ledger) => {
          console.log('تعداد باگ‌های ثبت‌شده:', ledger.issues.length);
        }}
        onRoadmapSync={(milestones) => {
          console.log('مایلستون‌های رودمپ:', milestones.length);
        }}
      />
    </div>
  );
}
```

### ۳) کار با دکمه‌های داشبورد (بدون نیاز به هیچ سرور!)
1. **ورود گزارش خطا (.json):** فایل گزارش خطا (یا `examples/sample-fault-report.json`) را انتخاب کنید تا خطاها فوراً وارد جدول شوند.
2. **ثبت دستی مورد:** اگر خطایی را خودتان دیده‌اید، با فرم ساده اضافه کنید.
3. **بارگذاری `ledger.json`:** اگر با CLI کار کرده‌اید، فایل `artifacts/engineering-loop/ledger.json` را آپلود کنید تا همه باگ‌ها در داشبورد دیده شوند.
4. **کپی پرامپت دقیق:** روی یک باگ کلیک کنید و با یک کلیک پرامپت آماده اصلاح را کپی کنید.
5. **بستن باگ (Resolved):** تا وقتی «علت ریشه‌ای»، «خلاصه رفع»، «مرجع تست»، تیک «تست پاس شد» و تیک «تأیید انسانی» کامل نشود، دکمه بستن قفل می‌ماند.
6. **ارسال به رودمپ / دانلود خروجی‌ها:** در هر لحظه می‌توانید `BUG_LEDGER.generated.md`، `ROADMAP_SYNC.generated.json` و `ledger.json` جدید را دانلود کنید.
7. **دکمه `FA / EN`:** در لحظه زبان و جهت کل داشبورد را تغییر می‌دهد.

### اتصال اختیاری به بک‌اند محلی (برای اجرای مستقیم CLI از داخل داشبورد)
اگر بخواهید دکمه‌های کشوی **کنترل CLI** داخل داشبورد مستقیماً فایل‌ها را روی دیسک بخوانند و بنویسند، می‌توانید در سرور توسعه خودتان این ۳ آدرس را (پیش‌فرض زیر `/api/eng-loop`) پیاده‌سازی کنید:
* `GET  /api/eng-loop/ledger` ← برگرداندن محتوای فایل `ledger.json`
* `PUT  /api/eng-loop/ledger` ← ذخیره محتوای جدید `ledger.json`
* `POST /api/eng-loop/run`    ← اجرای اسکریپت‌های مجاز (`init` | `typecheck` | `eng-loop` | `test`) و برگرداندن `{ ok, output }`

*(اگر این آدرس‌ها را نسازید هم هیچ خطایی رخ نمی‌دهد؛ داشبورد کامل در مرورگر کار می‌کند و صرفاً دستور ترمینال معادل را نمایش می‌دهد.)*

---

## مرحله ۶: انتشار به عنوان یک پروژه مستقل در GitHub

اگر می‌خواهید خود پوشه `ai-engineering-loop/` را به عنوان یک مخزن متن‌باز مستقل روی GitHub قرار دهید:

```bash
cd ai-engineering-loop
git init
git add .
git commit -m "feat: initial standalone AI engineering loop harness"
git branch -M main
git remote add origin https://github.com/<your-username>/ai-engineering-loop.git
git push -u origin main
```

---

## رفع سریع خطاهای رایج

| خطا | علت و راه‌حل |
| :--- | :--- |
| `Ledger not found ... Run "eng-loop init" first` | هنوز مرحله ۳ (`init`) را اجرا نکرده‌اید. |
| `Resolve` رد می‌شود | یکی از ۵ شرط (علت ریشه‌ای، خلاصه رفع، مرجع تست، `--passed=true`، `--approved=true`) خالی است. |
| `Unrecognized report shape` | فایل JSON ورودی با هیچ‌یک از ۴ قالب استاندارد بالا هم‌خوانی ندارد؛ فایل `examples/sample-fault-report.json` را ببینید. |
| خطای `Cannot find module 'lucide-react'` در React | در پروژه اصلی خودتان دستور `npm install lucide-react` را بزنید. |

---

## مشارکت در توسعه و مجوز

این پروژه با مجوز [MIT](./LICENSE) و به نام **مهندس فرید تهرانی (Farid Tehrani)** منتشر شده است. برای ارسال بهبود، مبدل‌های جدید یا رفع خطا از طریق Pull Request، فایل [`CONTRIBUTING.md`](./CONTRIBUTING.md) را ببینید.

