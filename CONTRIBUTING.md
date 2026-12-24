# Contributing to **Habino LoopGuard** (`habino-loopguard`)

> **Project Creator & Maintainer:** **Farid Tehrani**  
> **License:** [MIT](./LICENSE) — By submitting a contribution, you agree that your work will be licensed under the same MIT License.

Thank you for helping make **Habino LoopGuard** better for both beginners and experienced developers!

---

## 1. How to Contribute (English)

### Workflow (`Fork → Branch → PR`)
1. **Fork** this repository on GitHub.
2. Create a focused feature or fix branch from `main`:
   ```bash
   git checkout -b feat/your-improvement
   ```
3. Make the smallest clean change needed. Keep `src/engineeringLoopCore.ts` **100% project-agnostic** (zero DOM, framework, database, or product-specific dependencies).
4. **Never weaken the quality gates:**
   - Do not allow closing an issue (`resolved`) without `rootCause`, `fixSummary`, `regressionTestRef`, `regressionTestPassed: true`, and `humanApproved: true`.
   - Do not disable automatic regression reopening when a resolved probe fails again.
5. Add or update tests in `src/test.ts`, then run:
   ```bash
   npm install
   npm run typecheck
   npm test
   ```
6. Open a **Pull Request** describing:
   - What problem this solves
   - Files changed
   - Proof that `npm run typecheck` and `npm test` pass

### High-Impact Contribution Ideas
- **Test-runner adapters** converting reports from **Jest**, **Vitest**, **Pytest**, **Playwright**, **Go**, or **JUnit XML** into `ExternalFaultProbeInput[]`.
- **Issue tracker / roadmap bridges** for **GitHub Issues**, **Linear**, **Jira**, or **Notion**.
- **GitHub Action wrapper** running `eng-loop status --strict` on pull requests and posting a summary comment.
- **VS Code / editor extension** to browse `ledger.json` and copy scoped fix prompts with one click.
- **Additional UI languages** and accessibility refinements inside `dashboard/EngineeringLoopDashboard.tsx`.

### Reporting Bugs
Open a GitHub Issue including steps to reproduce, expected vs. actual behavior, and (if applicable) a sample JSON report snippet with any secrets removed.

---

## ۲. راهنمای مشارکت (فارسی)

مشارکت شما در تکمیل **Habino LoopGuard** برای تمام برنامه‌نویسان تازه‌کار و حرفه‌ای ارزشمند است. از آنجا که این پروژه با مجوز **MIT** منتشر شده، همه می‌توانند آزادانه کد را بهبود دهند و درخواست ادغام (`Pull Request`) ارسال کنند.

### مراحل مشارکت امن
1. از مخزن روی GitHub یک **Fork** بگیرید و یک شاخه (`Branch`) جدید از `main` بسازید.
2. تغییر خود را کوچک و متمرکز نگه دارید و هیچ وابستگی فریم‌ورک یا دیتابیس وارد هسته `src/engineeringLoopCore.ts` نکنید.
3. **قوانین گیت کیفیت را هرگز حذف یا تضعیف نکنید:** بستن باگ بدون علت ریشه‌ای، خلاصه رفع، مرجع تست رگرسیون پاس‌شده و تأیید انسانی مجاز نیست.
4. تست مربوطه را در `src/test.ts` اضافه/به‌روز کرده و حتماً دستورات زیر را پاس کنید:
   ```bash
   npm install
   npm run typecheck
   npm test
   ```
5. یک **Pull Request** باز کنید تا پس از بازبینی و تأیید نهایی **مهندس فرید تهرانی (Farid Tehrani)** در شاخه اصلی (`main`) ادغام شود.

### حوزه‌های پیشنهادی برای ارتقا
- مبدل گزارش تست برای ابزارهای رایج (**Jest**، **Vitest**، **Pytest**، **Playwright** و **JUnit XML**)
- اتصال مستقیم به **GitHub Issues**، **Linear** و **Jira**
- ساخت **GitHub Action** یا اکستنشن **VS Code**
- افزودن زبان‌ها و بهبودهای دسترس‌پذیری در داشبورد React (`dashboard/`)
