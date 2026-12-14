import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { calculateInstallmentPlanAmounts } from '../src/lib/installmentCalculations';
import { normalizeLocalizedNumericInput } from '../src/lib/currencyUtils';
import { resolveBankLogoAsset } from '../src/lib/bankLogos';
import { resolveExpenseCategoryColors } from '../src/lib/expenseChartAppearance';
import { BankLogo } from '../src/components/common/BankLogo';

const root = process.cwd();
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');

const app = read('src/App.tsx');
const shortcutHook = read('src/hooks/useAccountingShortcuts.ts');
const portal = read('src/components/common/ModalPortal.tsx');
const invoicePreview = read('src/components/InvoicePreview.tsx');
const checks = read('src/components/Checks.tsx');
const installments = read('src/components/Installments.tsx');
const reports = read('src/components/Reports.tsx');
const transactions = read('src/components/Transactions.tsx');
const payroll = read('src/components/PayrollStudio.tsx');
const adminPanel = read('src/components/HabinoAdminPanel.tsx');
const clients = read('src/components/Clients.tsx');
const clientProfile = read('src/components/ClientProfilePrintModal.tsx');
const dashboard = read('src/components/Dashboard.tsx');
const settings = read('src/components/Settings.tsx');
const welcomeModal = read('src/components/TenantWorkflowWelcomeModal.tsx');
const invoices = read('src/components/Invoices.tsx');
const inventory = read('src/components/Inventory.tsx');
const habinoLogo = read('src/components/common/HabinoBrandLogo.tsx');
const indexHtml = read('index.html');
const webManifest = JSON.parse(read('public/manifest.json')) as {
  icons?: Array<{ src?: string; sizes?: string; purpose?: string }>;
};
const banks = read('src/components/Banks.tsx');
const bankLogo = read('src/components/common/BankLogo.tsx');
const css = read('src/index.css');
const printPortal = read('src/lib/printPortal.ts');

assert.doesNotMatch(app, /<main[^>]*\bz-10\b/);
assert.match(app, /grid-cols-\[minmax\(0,1fr\)_auto_minmax\(0,1fr\)\]/);
assert.match(app, /<HabinoBrandLogo className="h-15 w-15 shrink-0"(?: variant="raster")? \/>/);
assert.match(app, /text-center sm:block[\s\S]*هابینو حسابداری/);
assert.match(dashboard, /id="dashboard-metrics-grid"/);
assert.match(dashboard, /id="dashboard-main-grid"/);
assert.match(dashboard, /xl:col-span-8/);
assert.match(dashboard, /id="dashboard-bank-accounts-widget"/);
assert.match(dashboard, /id="dashboard-recent-invoices"/);
assert.match(dashboard, /id="dashboard-expense-widget"/);
assert.match(dashboard, /id="frequent-tools-bar"/);
assert.match(dashboard, /id="customize-frequent-tools-btn"/);
assert.match(settings, /id="factory-reset-btn"/);
assert.match(settings, /id="factory-reset-modal"/);
assert.match(settings, /isReadOnlyImpersonation/);
assert.match(settings, /عبارت «حذف داده‌های مالی» یا «RESET»/);
assert.match(dashboard, /aria-label=\{showFrequentCustomizer \? 'بستن شخصی‌سازی' : 'شخصی‌سازی ابزارهای پرکاربرد'\}/);
assert.match(dashboard, /role="tooltip"[\s\S]*group-hover:opacity-100 group-focus-visible:opacity-100/);
assert.doesNotMatch(dashboard, /<span>\{showFrequentCustomizer \? 'بستن شخصی‌سازی' : 'شخصی‌سازی'\}<\/span>/);
assert.match(dashboard, /handleFrequentToolShortcut/);
assert.match(dashboard, /event\.altKey/);
assert.match(dashboard, /\/\^\[1-6\]\$\//);
assert.doesNotMatch(shortcutHook, /quickLaunchers|Digit\(\[1-9\]\)/);
assert.doesNotMatch(app, /frequent-tools-bar|frequent-tools-title|data-frequent-tool-btn/);
assert.doesNotMatch(app, /sidebar-frequent-tools|data-sidebar-frequent-tool|data-sidebar-pin/);
assert.match(app, /data-sidebar-flyout-trigger/);
assert.match(app, /data-sidebar-flyout-trigger="studios"/);
assert.match(app, /data-sidebar-flyout=\{activeFlyout\}/);
assert.match(app, /data-sidebar-mobile-flyout/);
assert.match(app, /id: 'payroll', label: 'حقوق و دستمزد و بیمه', icon: HandCoins/);
assert.match(app, /id: 'inventory', label: 'انبار', icon: Warehouse/);
assert.doesNotMatch(app, /landing_link|صفحه معرفی و تعرفه‌ها/);
assert.doesNotMatch(app, /data-sidebar-flyout-back|بازگشت به منوی اصلی/);
assert.match(app, /scheduleSidebarFlyoutClose/);
assert.match(app, /\}, 135\)/);
assert.match(app, /event\.key !== 'ArrowRight'/);
assert.match(app, /window\.scrollTo\(\{ top: 0, left: 0, behavior: 'auto' \}\)/);
assert.match(app, /main\.scrollTop = 0/);
assert.match(app, /id="accounting-sidebar-nav" dir="ltr"/);
assert.match(app, /lg:h-auto lg:max-h-none lg:overflow-visible/);
assert.doesNotMatch(app, /lg:sticky lg:top-20|lg:max-h-\[calc\(100dvh/);
assert.match(app, /data-sidebar-lock-toggle/);
assert.match(app, /data-sidebar-collapsed/);
assert.match(app, /isDesktopSidebarExpanded && \(\s*<span[^>]*>\s*عملیات حسابداری\s*<\/span>\s*\)/);
assert.match(app, /isDesktopSidebarExpanded && \(\s*<span[^>]*>\s*افزونه‌ها و اشتراک\s*<\/span>\s*\)/);
assert.match(app, /isDesktopSidebarExpanded && \(\s*<span[^>]*>\s*تنظیمات و نگهداری\s*<\/span>\s*\)/);
assert.match(app, /habino_sidebar_locked_\$\{currentUser\?\.id \|\| 'guest'\}/);
assert.match(app, /data-sidebar-flyout-trigger=\{isReportsItem \? 'reports' : isLedgerItem \? 'ledger' : undefined\}/);
const fieldHelpTooltip = fs.readFileSync(path.join(process.cwd(), 'src/components/common/FieldHelpTooltip.tsx'), 'utf8');
assert.match(fieldHelpTooltip, /createPortal/);
assert.match(fieldHelpTooltip, /onMouseEnter/);
assert.match(fieldHelpTooltip, /onClick/);
assert.match(fieldHelpTooltip, /event\.key === 'Escape'/);
assert.match(fieldHelpTooltip, /type="button"/);
assert.match(app, /NotificationBellPopover/);
assert.match(app, /smartNotifications/);
assert.match(dashboard, /نمای اختصاصی: صندوقدار/);
assert.doesNotMatch(dashboard, /صدور فاکتور جدید|ثبت چک صیادی/);
const ledgerSource = fs.readFileSync(path.join(root, 'src/components/Ledger.tsx'), 'utf8');
assert.match(app, /صدور سند حسابداری دستی/);
assert.match(app, /بستن حساب‌ها و سال مالی/);
assert.match(ledgerSource, /openJournalModalNonce/);
assert.match(ledgerSource, /fiscal-year-closing/);
assert.match(ledgerSource, /closingConfirmed/);
assert.match(ledgerSource, /طرف‌حساب سیستمی\/مالک/);
assert.match(ledgerSource, /dark:border-emerald-800 dark:bg-emerald-950\/70 dark:text-emerald-100/);
assert.match(ledgerSource, /dark:border-rose-800 dark:bg-rose-950\/70 dark:text-rose-100/);
const inventorySource = fs.readFileSync(path.join(root, 'src/components/Inventory.tsx'), 'utf8');
const clientsSource = fs.readFileSync(path.join(root, 'src/components/Clients.tsx'), 'utf8');
assert.match(inventorySource, /مشخصات تکمیلی، قیمت‌گذاری و موجودی اول دوره \(اختیاری\)/);
assert.match(inventorySource, /ثبت سریع کالا/);
assert.match(clientsSource, /با نام کامل ثبت سریع کنید؛ اطلاعات تکمیلی اختیاری است/);
assert.match(clientsSource, /تکمیل اطلاعات تکمیلی و شناسه‌ها/);
assert.match(invoices, /const newClient = await addClient\(\{\s*name: quickClientName\.trim\(\)\s*\}\)/);
assert.match(clientsSource, /\{!editingClient &&[\s\S]*تکمیل اطلاعات تکمیلی/);
assert.match(app, /<HabinoBrandLogo className="h-15 w-15 shrink-0" variant="raster" \/>/);
assert.doesNotMatch(app, /<div dir="rtl" className=\{mobileMenuOpen && activeFlyout \? 'hidden' : undefined\}>/);
assert.doesNotMatch(app, /data-accordion-trigger/);
assert.doesNotMatch(app, /data-studios-toggle|studiosExpanded|showAdvancedStudios/);
const tenantStudioNavigation = app.slice(
  app.indexOf('const advancedStudioItems ='),
  app.indexOf('const reportAccordionSubItems')
);
assert.doesNotMatch(tenantStudioNavigation, /accounting_verification|pre_launch_qa|stress_test|tenant_isolation|diagnostics|roadmap|open_commerce|did_protocol|agents_studio/);
assert.match(adminPanel, /<AdminInfrastructureTab \/>/);
assert.match(adminPanel, /EngineeringDidProtocol/);
assert.match(adminPanel, /EngineeringOpenCommerce/);
assert.match(css, /html\s*\{\s*direction:\s*ltr/);
assert.match(css, /body\s*\{\s*direction:\s*rtl/);
assert.match(welcomeModal, /max-w-4xl/);
assert.doesNotMatch(welcomeModal, /overflow-y-auto|max-h-\[70vh\]/);
for (const detail of ['۳۰۱۰۱', '۳۰۱۰۳', '۳۰۲۰۱', '۲۰۶۰۱', '۲۰۶۰۵', 'DOC-OPN-']) {
  assert.ok(welcomeModal.includes(detail), `Welcome guide must preserve ${detail}`);
}
assert.match(habinoLogo, /const THEME_LOGOS: Record<ThemePresetId/);
assert.match(habinoLogo, /THEME_LOGOS\[themeState\.preset\]\[themeState\.isDark \? 'night' : 'day'\]/);
assert.doesNotMatch(habinoLogo, /src="\/assets\/habino-logo(?:-dark)?\.png"/);
assert.match(habinoLogo, /object-contain/);
assert.match(indexHtml, /rel="icon" type="image\/png" href="\/assets\/habino-logo\.png"/);
assert.match(indexHtml, /rel="apple-touch-icon" sizes="180x180" type="image\/png" href="\/assets\/habino-apple-touch-icon\.png"/);
assert.ok(fs.existsSync(path.join(root, 'public/assets/habino-apple-touch-icon.png')));
assert.ok(fs.existsSync(path.join(root, 'public/favicon.ico')));
assert.ok(
  webManifest.icons?.length &&
    webManifest.icons.every((icon) => {
      const cleanSrc = icon.src?.split('?')[0] ?? '';
      return (
        cleanSrc.startsWith('/assets/habino-logo') &&
        fs.existsSync(path.join(root, 'public', cleanSrc.replace(/^\//, '')))
      );
    })
);
assert.ok(webManifest.icons.some((icon) => icon.sizes === '192x192' && icon.src?.split('?')[0] === '/assets/habino-logo-192.png'));
assert.ok(webManifest.icons.some((icon) => icon.sizes === '256x256' && icon.src?.split('?')[0] === '/assets/habino-logo-256.png'));
assert.ok(webManifest.icons.some((icon) => icon.sizes === '512x512' && icon.src?.split('?')[0] === '/assets/habino-logo-512.png'));
assert.ok(
  webManifest.icons.some(
    (icon) =>
      icon.sizes === '512x512' &&
      icon.purpose === 'maskable' &&
      icon.src?.split('?')[0] === '/assets/habino-logo-maskable-512.png'
  )
);
assert.doesNotMatch(invoices, /<span>\s*همگام‌سازی ابری|<span>ارسال به ابری/);
assert.doesNotMatch(invoices, /<th[^>]*>قالب سند<\/th>/);
assert.match(invoices, /نیازمند ورود مجدد برای همگام‌سازی ابری/);
assert.doesNotMatch(inventory, /همگام‌سازی سوپابیس|sync-inventory-from-supabase-btn|push-inventory-to-supabase-btn/);
assert.doesNotMatch(clients, /بروزرسانی از ابر|cloud-sync-clients-btn/);
assert.match(dashboard, /xl:grid-cols-12/);
assert.match(dashboard, /grid-cols-1 sm:grid-cols-2 lg:grid-cols-4/);
assert.match(dashboard, /dark:bg-emerald-950\/40|dark:text-emerald-200/);
assert.match(portal, /createPortal\([\s\S]*document\.body/);
assert.match(portal, /data-modal-portal="true"/);
assert.match(portal, /z-\[90\]/);
assert.match(portal, /bg-slate-950\/60/);
assert.match(portal, /p-4 sm:p-6/);
assert.match(portal, /event\.key === 'Escape'/);
assert.match(portal, /event\.key !== 'Tab'/);
assert.match(portal, /previouslyFocused\.focus\(\{ preventScroll: true \}\)/);
assert.match(banks, /role="dialog"[^>]*bg-\[var\(--habino-surface\)\][^>]*text-\[var\(--habino-ink\)\]/);
assert.match(banks, /habino-cardex-header bg-\[var\(--habino-surface-secondary\)\]/);
assert.match(banks, /habino-cardex-kpis bg-\[var\(--habino-surface-secondary\)\]/);
assert.match(css, /\.habino-cardex-modal\s*\{[\s\S]*background-color:\s*var\(--habino-surface\)/);
assert.doesNotMatch(css, /#banks-module\s+\.habino-cardex/);
assert.match(invoicePreview, /<ModalPortal onClose=\{onClose\}/);
assert.match(checks, /<ModalPortal onClose=\{\(\) => setShowModal\(false\)\}/);
assert.match(checks, /max-w-2xl/);
assert.match(transactions, /max-w-2xl/);
assert.match(clientProfile, /portalId="habino-client-profile-print-portal"/);
assert.match(clients, /<ClientStatementModal/);

for (const file of [
  'src/components/Installments.tsx',
  'src/components/Inventory.tsx',
  'src/components/Projects.tsx',
  'src/components/Banks.tsx',
  'src/components/PayrollStudio.tsx',
  'src/components/ClientStatementModal.tsx'
]) {
  assert.match(read(file), /ModalPortal/, `${file} must use the shared body portal for modal UI`);
}

assert.equal(normalizeLocalizedNumericInput('۱۲۳٬۴۵۶٫۷۸'), '123456.78');
assert.equal(normalizeLocalizedNumericInput('٩٨٧٦٥'), '98765');
assert.deepEqual(
  calculateInstallmentPlanAmounts(100_000, {
    monthlyCommissionRate: 2,
    installmentCount: 5,
    headInterest: true,
    operationCost: 123.45
  }),
  { commission: 7_000, operationCost: 123.45, totalPayable: 107_123.45 }
);
assert.deepEqual(
  calculateInstallmentPlanAmounts(100_000, {
    monthlyCommissionRate: 2,
    installmentCount: 5,
    headInterest: false,
    operationCost: 123.45
  }),
  { commission: 10_000, operationCost: 123.45, totalPayable: 110_123.45 }
);
assert.match(installments, /type="text" inputMode="numeric"[^>]*value=\{totalInstallments\}/);
assert.match(installments, /normalizeLocalizedNumericInput\(totalInstallments\)/);
assert.match(installments, /type="text" inputMode="decimal"[^>]*value=\{paymentAmount\}/);
assert.match(installments, /محاسبه بر اساس بهره رأس/);
assert.match(installments, /هزینه عملیات/);
assert.doesNotMatch(installments, /type="number"|مالیات|بالابود/);
assert.match(installments, /installmentContracts/);
assert.match(installments, /selectedContract\.installments/);
assert.match(installments, /printElementInPortal\('installment-detail-print'/);

const invoiceFilterMarkup = invoices.slice(
  invoices.indexOf('{/* Filter Tabs & Search */}'),
  invoices.indexOf('{/* Invoice Table */}')
);
assert.doesNotMatch(invoiceFilterMarkup, /overflow-x-auto/);
assert.match(invoices, /data-invoice-type-filters="true"/);
assert.doesNotMatch(invoices, /الگوی صنف|guildStrategyKey/);
assert.match(invoices, /const effectiveGuild = settings\.guild \|\| settings\.guildType/);
assert.match(invoices, /guildStrategy\.guildKey !== 'general_standard'/);

assert.match(app, /گزارش تفصیلی اقساط/);
assert.match(reports, /activeTab === 'installments'/);
assert.match(reports, /installmentReportTotals/);
assert.match(reports, /btn-export-reports-csv/);
assert.match(reports, /printElementInPortal\('reports-module'/);
assert.match(transactions, /چاپ گزارش تراکنش‌ها/);
assert.match(transactions, /transactions-report-print/);
assert.match(transactions, /transaction-receipt-print/);
assert.match(transactions, /printElementInPortal\('transactions-report-print'/);
assert.match(transactions, /printElementInPortal\('transaction-receipt-print'/);
assert.match(payroll, /PhysicalSignatureCanvas/);
assert.match(payroll, /employment-contract-print/);
assert.match(payroll, /selectedSlipIds/);
assert.match(payroll, /payroll-bulk-slip-print/);
assert.match(payroll, /printElementInPortal\('payroll-single-slip-print'/);
assert.match(payroll, /breakAfter: 'page'/);
assert.doesNotMatch(payroll, /window\.print\(/);

assert.doesNotMatch(transactions, /setCategory|value=\{category\}[\s\S]{0,100}onChange/);
assert.match(transactions, /دسته‌بندی حساب \/ ماهیت رویداد/);
assert.match(transactions, /category,/);
assert.match(transactions, /\(purpose === 'revenue' \|\| purpose === 'expense'\) && \(/);
assert.match(transactions, /نوع هزینه \/ سرفصل درآمد/);

assert.match(css, /--habino-surface-hover:\s*color-mix/);
assert.match(css, /\[class\*='hover:bg-slate-'\][\s\S]*\[class\*='hover:bg-gray-'\][\s\S]*--habino-surface-hover/);
assert.match(printPortal, /document\.body\.appendChild\(portal\)/);
assert.match(css, /body\.habino-print-portal-active >\s*\*:\s*not\(#habino-print-portal\)/);
assert.match(css, /@page\s*\{\s*margin:\s*12mm/);
assert.match(css, /#habino-print-portal :where\(\s*\.overflow-x-auto/);

const BankLogoRegression = {
  test() {
    const supportedBankAssets = [
      ['بانک ملی', 'bank-meli.jpg'],
      ['بانک ملت', 'bank-mellat.jpg'],
      ['بانک تجارت', 'bank-tejarat.jpg'],
      ['بانک صادرات', 'bank-Saderat.jpg'],
      ['بانک سپه', 'bank-sepah.jpg'],
      ['بانک مسکن', 'bank-maskan.jpg'],
      ['بانک کشاورزی', 'Bank-Keshavarzi-Logo.jpg'],
      ['بانک رفاه', 'bank-refah.jpg'],
      ['بانک پاسارگاد', 'bank-pasargad-500x500.jpg'],
      ['بانک پارسیان', 'bank-parsian.jpg'],
      ['بانک سامان', 'bank-saman.jpg'],
      ['بانک آینده', 'bank-ayandeh.jpg'],
      ['بانک شهر', 'bank-shahr.jpg'],
      ['بانک سینا', 'bank-sina.jpg'],
      ['بانک گردشگری', 'bank-gardeshgari.jpg'],
      ['بانک ایران زمین', 'bank-iranzamin.jpg'],
      ['بانک دی', 'bank-day.jpg'],
      ['بانک کارآفرین', 'bank-karafarin.jpg'],
      ['بانک خاورمیانه', 'bank-khavarmiyaneh.jpg'],
      ['بانک توسعه صادرات', 'Export-Development-Bank-of-Iran-Logo.jpg'],
      ['بانک صنعت و معدن', 'bank-sm.jpg'],
      ['پست بانک', 'postbank.jpg']
    ] as const;

    for (const [bankName, fileName] of supportedBankAssets) {
      const asset = resolveBankLogoAsset(bankName);
      assert.equal(asset, `/assets/banks/${fileName}`, `${bankName} must map to its logo`);
      assert.ok(asset, `${bankName} logo path must resolve`);
      assert.equal(
        fs.existsSync(path.join(root, 'public', asset.slice(1))),
        true,
        `${bankName} logo asset must exist`
      );
    }

    assert.equal(resolveBankLogoAsset('بانک اقتصاد نوین'), undefined);
    assert.equal(resolveBankLogoAsset('بانک ناشناخته'), undefined);
    const unavailableLogoMarkup = renderToStaticMarkup(createElement(BankLogo, { bankName: 'بانک اقتصاد نوین' }));
    assert.match(unavailableLogoMarkup, /data-bank-logo="fallback"/);
    const unknownMarkup = renderToStaticMarkup(createElement(BankLogo, { bankName: 'بانک ناشناخته' }));
    assert.match(unknownMarkup, /data-bank-logo="fallback"/);
    assert.match(unknownMarkup, /<svg/);
    const knownMarkup = renderToStaticMarkup(createElement(BankLogo, { bankName: 'بانک ملی' }));
    assert.match(knownMarkup, /data-bank-logo="official"/);
    assert.match(knownMarkup, /\/assets\/banks\/bank-meli\.jpg/);

    assert.match(bankLogo, /var\(--habino-surface-secondary\)/);
    assert.match(bankLogo, /var\(--habino-border\)/);
    assert.match(bankLogo, /var\(--habino-ink-muted\)/);
    assert.match(css, /\[data-theme='dark'\]/);
    for (const theme of ['turquoise-gold', 'royal-navy', 'monochrome-slate']) {
      assert.match(css, new RegExp(`data-theme-preset=['"]${theme}['"]`), `${theme} theme is supported`);
    }
    for (const file of [
      'src/components/Banks.tsx',
      'src/components/Dashboard.tsx',
      'src/components/Checks.tsx',
      'src/components/Transactions.tsx',
      'src/components/Installments.tsx',
      'src/components/EquityCapitalManagement.tsx',
      'src/components/Ledger.tsx'
    ]) {
      assert.match(read(file), /<BankLogo\b/, `${file} must render a bank identity icon`);
    }
  }
};

BankLogoRegression.test();

const ExpenseChartRegression = {
  test() {
    const categories = [
      { name: 'حقوق و دستمزد' },
      { name: 'اجاره' },
      { name: 'خرید کالا' },
      { name: 'بازاریابی' },
      { name: 'هزینه اداری' },
      { name: 'سایر هزینه‌ها' }
    ];
    assert.deepEqual(resolveExpenseCategoryColors(categories), [
      '#2563eb',
      '#ea580c',
      '#0f766e',
      '#7e22ce',
      '#15803d',
      '#64748b'
    ]);

    const customColors = resolveExpenseCategoryColors(
      Array.from({ length: 6 }, (_, index) => ({ name: `دسته ${index + 1}` }))
    );
    assert.equal(new Set(customColors).size, customColors.length);
    assert.match(dashboard, /<PieChart>/);
    assert.match(dashboard, /innerRadius=\{48\}/);
    assert.match(dashboard, /data-expense-chart-total/);
    assert.match(dashboard, /formatCurrency\(expenseChartTotal, settings\.currency\)/);
    assert.match(dashboard, /fill=\{expenseCategoryColors\[index\]\}/);
    assert.match(dashboard, /backgroundColor: expenseCategoryColors\[index\]/);
    assert.match(dashboard, /className="space-y-2"[\s\S]*expenseCategories\.map\(\(item, index\)/);
    assert.match(dashboard, /\{percentage\}٪/);
    assert.match(dashboard, /Math\.round\(\(item\.value \/ expenseChartTotal\) \* 100\)/);
    assert.match(dashboard, /var\(--habino-surface\)/);
    assert.match(dashboard, /var\(--habino-ink\)/);
    assert.match(css, /\[data-theme='dark'\]/);
    for (const theme of ['turquoise-gold', 'royal-navy', 'monochrome-slate']) {
      assert.match(css, new RegExp(`data-theme-preset=['"]${theme}['"]`), `${theme} theme is supported`);
    }
  }
};

ExpenseChartRegression.test();

// Transparent vector brand mark & unified SVG icon regression check
assert.match(habinoLogo, /variant\?: 'mark' \| 'lockup' \| 'raster'/);
assert.match(habinoLogo, /variant = 'mark'/);
assert.match(habinoLogo, /VECTOR_PALETTES/);
assert.match(habinoLogo, /CLOUD_PATH/);
assert.match(read('src/components/HabinoDesktop.tsx'), /variant="lockup"/);
assert.match(read('public/icon.svg'), /habinoSvgClipH/);
assert.match(read('public/habino-desktop-logo.svg'), /habinoDeskClipH/);

console.log('UI, BankLogoRegression.test, and ExpenseChartRegression.test passed.');
