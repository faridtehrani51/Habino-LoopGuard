import { Milestone } from './roadmapEngine';

/**
 * Generates an engineered, production-ready prompt for a coding agent
 * adhering strictly to Habino Accounting architectural mandates, Persian UX,
 * TypeScript typing, multi-tenancy, 9 accounting rules, and ledger updates.
 */
export function generateEngineeringCodePrompt(milestone: Milestone, options?: {
  taskContext?: string;
  filesToTouch?: string[];
  testRequirements?: string[];
}): string {
  const techStackList = milestone.techStack.join(', ');
  const adrNotice = milestone.adrRef ? `\n- **سند معماری مرتبط (ADR):** ${milestone.adrRef}` : '';

  return `### دستورکار مهندسی و اجرای فنی هابینو حسابداری (Engineering Implementation Prompt)

**عنوان مایلستون:** ${milestone.title}
**شناسه وظیفه:** \`${milestone.id}\`
**فاز نقشه راه:** ${milestone.phaseTitle} (روز ${milestone.day} | محدوده: ${milestone.targetQuarter})
**اولویت اجرایی:** ${milestone.priority} | **پیچیدگی فنی:** ${milestone.complexity} | **سطح ریسک:** ${milestone.riskLevel}
**نقش مسئول:** ${milestone.assigneeRole}
**پشته فناوری:** ${techStackList}${adrNotice}

---

### ۱. شرح نیازمندی و منطق فنی (Why & What)
${milestone.description}

**دلیل و منطق فنی:**
${milestone.technicalRationale}

---

### ۲. شاخص پذیرش فنی (Acceptance Criteria & KPI)
\`${milestone.kpiMetric}\`

---

### ۳. الزامات معماری و استانداردهای اجباری کد (Strict Engineering Constraints)
۱. **ایزولاسیون چندمستأجری و انضباط ۳ نقش (Multi-Tenancy & 3-Role Isolation):**
   - کلیه کوئری‌ها و سیاست‌های RLS متصل به \`tenant_id\` باشند و فضای کار مستأجر عاری از ابزارهای زیرساختی \`/admin\` و داده‌های تستی بماند.
   - نقش سوپرادمین، پشتیبان فقط‌خواندنی (بدون صف نوشتن/همگام‌سازی) و کاربر مستأجر به‌صورت کامل رعایت شوند.
۲. **مدل‌سازی دقیق تایپ‌اسکریپت:** استفاده از تایپ‌های صریح، پرهیز از \`any\` و تفکیک منطق در فایل‌های ماژولار.
۳. **اصول ۹‌گانه دفتر کل و ثبت اتمیک اسناد مالی:**
   - مخاطب (طرف حساب) در تمام اسناد مالی اجباری است.
   - ثبت همزمان در جدول اسناد، دفتر کل و حساب اشخاص به‌صورت اتمیک انجام شود.
   - پروژه صرفاً برچسب است و حساب دفتر کل ندارد؛ ویرایش و حذف به‌صورت آبشاری و بدون رکورد یتیم انجام شود.
۴. **رعایت تجربه کاربری اصناف ایرانی (Persian RTL & CafeBazaar):**
   - سازگاری کامل با تقویم جلالی، ارقام فارسی/عربی، کلیدهای استاندارد پرش \`Enter\` در فرم‌ها و چاپ تمیز A4/حرارتی.
۵. **قید الزامی به‌روزرسانی دفترچه باگ‌ها (\`RESOLVED_ISSUES_LEDGER.md\`):**
   - هر تغییر، رفع خطا یا افزودن قابلیت پس از ثبت تست رگرسیون خودکار و پاس‌شدن کامل \`npm run verify:release\` **باید** در فایل \`/RESOLVED_ISSUES_LEDGER.md\` در قالب فشرده ۴ تا ۵ خطی (شامل ریشه دقیق، فایل‌ها و قید ممنوعه، و نام تست رگرسیون) ثبت و به‌روزرسانی شود.

---

### ۴. مراحل گام‌به‌گام پیاده‌سازی (Step-by-Step Execution Plan)
${options?.taskContext ? `**زمینه تکمیلی:** ${options.taskContext}\n` : ''}
- **گام ۱:** بازبینی فایل‌های هدف، تایپ‌ها و مطالعه \`/RESOLVED_ISSUES_LEDGER.md\` پیش از تغییر بخش‌های حساس.
- **گام ۲:** پیاده‌سازی تغییرات تمیز بدون ایجاد کدهای تکراری یا شکستن هسته دوبل حسابداری.
- **گام ۳:** افزودن تست رگرسیون متناظر و اجرای کامل \`npm run verify:release\` (بیلد، لینت، تست هسته، امنیت و E2E).
- **گام ۴:** **به‌روزرسانی اجباری \`/RESOLVED_ISSUES_LEDGER.md\`** پس از پاس‌شدن \`npm run verify:release\` با ذکر ریشه، قید ممنوعه و نام تست رگرسیون.

${options?.filesToTouch && options.filesToTouch.length > 0 ? `\n**فایل‌های هدف:**\n${options.filesToTouch.map(f => `- \`${f}\``).join('\n')}\n` : ''}
لطفاً این وظیفه را بدون تغییر غیرمجاز در هسته حسابداری، با تست رگرسیون کامل و **ثبت نهایی در \`RESOLVED_ISSUES_LEDGER.md\`** تحویل دهید.`;
}
