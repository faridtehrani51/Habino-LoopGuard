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
const transactions = read('src/components/Transactions.tsx');
const clients = read('src/components/Clients.tsx');
const clientProfile = read('src/components/ClientProfilePrintModal.tsx');
const dashboard = read('src/components/Dashboard.tsx');
const banks = read('src/components/Banks.tsx');
const bankLogo = read('src/components/common/BankLogo.tsx');
const css = read('src/index.css');
const printPortal = read('src/lib/printPortal.ts');

assert.doesNotMatch(app, /<main[^>]*\bz-10\b/);
assert.match(dashboard, /id="dashboard-metrics-grid"/);
assert.match(dashboard, /id="dashboard-main-grid"/);
assert.match(dashboard, /xl:col-span-8/);
assert.match(dashboard, /id="dashboard-bank-accounts-widget"/);
assert.match(dashboard, /id="dashboard-recent-invoices"/);
assert.match(dashboard, /id="dashboard-expense-widget"/);
assert.match(dashboard, /id="frequent-tools-bar"/);
assert.match(dashboard, /id="customize-frequent-tools-btn"/);
assert.match(dashboard, /handleFrequentToolShortcut/);
assert.match(dashboard, /event\.altKey/);
assert.match(dashboard, /\/\^\[1-6\]\$\//);
assert.doesNotMatch(shortcutHook, /quickLaunchers|Digit\(\[1-9\]\)/);
assert.doesNotMatch(app, /frequent-tools-bar|frequent-tools-title|data-frequent-tool-btn/);
assert.doesNotMatch(app, /sidebar-frequent-tools|data-sidebar-frequent-tool|data-sidebar-pin/);
assert.match(app, /data-sidebar-flyout-trigger/);
assert.match(app, /data-sidebar-flyout=\{activeFlyout\}/);
assert.match(app, /data-sidebar-mobile-flyout/);
assert.match(app, /data-sidebar-flyout-back/);
assert.match(app, /event\.key !== 'ArrowRight'/);
assert.match(app, /window\.scrollTo\(\{ top: 0, left: 0, behavior: 'auto' \}\)/);
assert.match(app, /main\.scrollTop = 0/);
assert.match(app, /id="accounting-sidebar-nav" dir="ltr"/);
assert.match(app, /<div dir="rtl" className=\{mobileMenuOpen && activeFlyout \? 'hidden' : undefined\}>/);
assert.doesNotMatch(app, /data-accordion-trigger/);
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

console.log('UI, BankLogoRegression.test, and ExpenseChartRegression.test passed.');
