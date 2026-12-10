import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { calculateInstallmentPlanAmounts } from '../src/lib/installmentCalculations';
import { normalizeLocalizedNumericInput } from '../src/lib/currencyUtils';

const root = process.cwd();
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');

const app = read('src/App.tsx');
const portal = read('src/components/common/ModalPortal.tsx');
const invoicePreview = read('src/components/InvoicePreview.tsx');
const checks = read('src/components/Checks.tsx');
const installments = read('src/components/Installments.tsx');
const transactions = read('src/components/Transactions.tsx');
const clients = read('src/components/Clients.tsx');
const clientProfile = read('src/components/ClientProfilePrintModal.tsx');
const css = read('src/index.css');
const printPortal = read('src/lib/printPortal.ts');

assert.doesNotMatch(app, /<main[^>]*\bz-10\b/);
assert.match(portal, /createPortal\([\s\S]*document\.body/);
assert.match(portal, /z-\[90\]/);
assert.match(portal, /p-4 sm:p-6/);
assert.match(portal, /event\.key !== 'Escape'/);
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
assert.doesNotMatch(transactions, /دسته‌بندی حساب<\/label>/);
assert.match(transactions, /category,/);
assert.match(transactions, /\(purpose === 'revenue' \|\| purpose === 'expense'\) && \(/);
assert.match(transactions, /نوع هزینه \/ سرفصل درآمد/);

assert.match(css, /--habino-surface-hover:\s*color-mix/);
assert.match(css, /\[class\*='hover:bg-slate-'\][\s\S]*\[class\*='hover:bg-gray-'\][\s\S]*--habino-surface-hover/);
assert.match(printPortal, /document\.body\.appendChild\(portal\)/);
assert.match(css, /body\.habino-print-portal-active >\s*\*:\s*not\(#habino-print-portal\)/);
assert.match(css, /@page\s*\{\s*margin:\s*12mm/);
assert.match(css, /#habino-print-portal :where\(\s*\.overflow-x-auto/);

console.log('UI modal/print portals, installment calculation/mobile input, transaction form, and hover regressions passed.');
