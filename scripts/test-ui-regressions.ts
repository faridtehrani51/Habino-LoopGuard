import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { calculateInstallmentPlanAmounts } from '../src/lib/installmentCalculations';
import { normalizeLocalizedNumericInput } from '../src/lib/currencyUtils';
import { resolveBankLogoAsset } from '../src/lib/bankLogos';
import { resolveExpenseCategoryColors } from '../src/lib/expenseChartAppearance';
import { getRoleAwareDashboardSubtitle, getTimeOfDayGreeting } from '../src/lib/timeGreeting';
import { getInvoiceHeaderTextColor, getModernInvoiceHeaderPalette } from '../src/lib/invoiceHeaderTextColor';
import { getInvoiceItemColumnWidths } from '../src/lib/invoiceItemColumnWidths';
import { BankLogo } from '../src/components/common/BankLogo';
import { InvoiceTemplateThumbnail } from '../src/components/common/InvoiceTemplateThumbnail';
import { MAX_SYNC_IMAGE_DATA_URL_LENGTH, sanitizeInvoiceImageUrl } from '../src/lib/imageAssets';
import { ROLE_DEFAULT_PERMISSIONS } from '../src/lib/authEngine';
import {
  calculateCashierSalesSummary,
  resolveDashboardWidgets,
  sanitizeDashboardLayout
} from '../src/lib/dashboardWidgetsEngine';
import type { Invoice } from '../src/types';

const root = process.cwd();
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');

assert.match(getRoleAwareDashboardSubtitle('tenant_cashier', 10), /پنل صندوق و داشبورد فروش در اختیار شماست/);
assert.doesNotMatch(getRoleAwareDashboardSubtitle('tenant_inventory', 10), /مالی|سود|حاشیه/);
assert.doesNotMatch(getRoleAwareDashboardSubtitle('tenant_cashier', 10), /سود|بهای تمام‌شده|حاشیه/);

const appSource = read('src/App.tsx');
const desktopSource = read('src/components/HabinoDesktop.tsx');
assert.match(appSource, /currentUser\?\.role === 'tenant_owner'/);
assert.match(desktopSource, /moduleId === 'hub' && currentUser\?\.role !== 'tenant_owner'/);
const getContrastRatio = (foreground: string, background: string) => {
  const luminance = (color: string) => {
    const channels = [0, 2, 4].map(index => parseInt(color.slice(index + 1, index + 3), 16) / 255);
    const linearChannels = channels.map(channel =>
      channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
    );
    return linearChannels[0] * 0.2126 + linearChannels[1] * 0.7152 + linearChannels[2] * 0.0722;
  };
  const values = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return (values[0] + 0.05) / (values[1] + 0.05);
};

assert.equal(getTimeOfDayGreeting(5), 'صبح به خیر');
assert.equal(getTimeOfDayGreeting(11), 'صبح به خیر');
assert.equal(getTimeOfDayGreeting(12), 'ظهر به خیر');
assert.equal(getTimeOfDayGreeting(16), 'ظهر به خیر');
assert.equal(getTimeOfDayGreeting(17), 'عصر به خیر');
assert.equal(getTimeOfDayGreeting(19), 'عصر به خیر');
assert.equal(getTimeOfDayGreeting(20), 'شب به خیر');
assert.equal(getTimeOfDayGreeting(4), 'شب به خیر');
assert.equal(getInvoiceHeaderTextColor('#1e40af'), '#1e40af');
assert.equal(getInvoiceHeaderTextColor('#fca6a6'), '#0f172a');
assert.equal(getModernInvoiceHeaderPalette('#1e40af').textColor, '#ffffff');
assert.equal(getModernInvoiceHeaderPalette('#fca6a6').textColor, '#0f172a');
for (const [showDiscount, showTax] of [[true, true], [true, false], [false, true], [false, false]]) {
  const widths = getInvoiceItemColumnWidths(showDiscount, showTax);
  assert.equal(Object.values(widths).reduce((sum, width) => sum + width, 0), 100);
  assert.ok(widths.description >= 28);
}
for (const brandColor of ['#1e40af', '#fca6a6', '#777777']) {
  const palette = getModernInvoiceHeaderPalette(brandColor);
  assert.ok([palette.startColor, palette.endColor].every(
    background => getContrastRatio(palette.textColor, background) >= 4.5
  ));
}

const app = read('src/App.tsx');
const shortcutHook = read('src/hooks/useAccountingShortcuts.ts');
const portal = read('src/components/common/ModalPortal.tsx');
const invoicePreview = read('src/components/InvoicePreview.tsx');
const invoiceSettingsModal = read('src/components/InvoiceSettingsModal.tsx');
const publicInvoiceView = read('src/components/PublicInvoiceView.tsx');
const barcodeCameraModal = read('src/components/BarcodeCameraScannerModal.tsx');
const stockBarcodeModal = read('src/components/StockInBarcodeModal.tsx');
const settingsStore = read('src/lib/store.tsx');
const server = read('server.ts');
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
const searchableInventorySelect = read('src/components/SearchableInventorySelect.tsx');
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

const cashierWidgets = resolveDashboardWidgets({
  id: 'cashier-test',
  tenantId: 'tenant-test',
  email: 'cashier@example.test',
  phone: '',
  fullName: 'Cashier',
  role: 'tenant_cashier',
  permissions: [...ROLE_DEFAULT_PERMISSIONS.tenant_cashier],
  status: 'active',
  createdAt: ''
});
const inventoryWidgets = resolveDashboardWidgets({
  id: 'inventory-test',
  tenantId: 'tenant-test',
  email: 'inventory@example.test',
  phone: '',
  fullName: 'Inventory',
  role: 'tenant_inventory',
  permissions: [...ROLE_DEFAULT_PERMISSIONS.tenant_inventory],
  status: 'active',
  createdAt: ''
});
const auditorWidgets = resolveDashboardWidgets({
  id: 'auditor-test',
  tenantId: 'tenant-test',
  email: 'auditor@example.test',
  phone: '',
  fullName: 'Auditor',
  role: 'tenant_auditor',
  permissions: [...ROLE_DEFAULT_PERMISSIONS.tenant_auditor],
  status: 'active',
  createdAt: ''
});
const cashierWidgetIds = cashierWidgets.map(widget => widget.id);
assert.ok(cashierWidgetIds.includes('sales'));
assert.ok(cashierWidgetIds.includes('checks_monitor'));
assert.ok(cashierWidgetIds.includes('cashier_sales_monitor'));
assert.ok(!cashierWidgetIds.includes('profit'));
assert.ok(!cashierWidgetIds.includes('treasury'));
assert.deepEqual(inventoryWidgets.map(widget => widget.id).filter(id =>
  ['sales', 'profit', 'treasury', 'bank_accounts'].includes(id)
), []);
assert.ok(inventoryWidgets.some(widget => widget.id === 'inventory_monitor'));
assert.ok(auditorWidgets.some(widget => widget.id === 'profit'));
assert.ok(auditorWidgets.some(widget => widget.id === 'monthly_analytics'));
assert.ok(auditorWidgets.some(widget => widget.id === 'audit_monitor'));
assert.equal(
  resolveDashboardWidgets({
    id: 'cashier-policy-test',
    tenantId: 'tenant-test',
    email: 'cashier@example.test',
    phone: '',
    fullName: 'Cashier',
    role: 'tenant_cashier',
    permissions: [...ROLE_DEFAULT_PERMISSIONS.tenant_cashier],
    status: 'active',
    createdAt: ''
  }, { tenant_cashier: ['profit'] }).length,
  0,
  'Owner widget templates must not override a user’s missing base permissions'
);
const sanitizedDashboardLayout = sanitizeDashboardLayout({
  visibleWidgetIds: ['profit', 'sales'],
  order: ['sales', 'profit']
}, cashierWidgets);
assert.deepEqual(sanitizedDashboardLayout.visibleWidgetIds, ['sales']);
const testInvoice = (id: string, date: string, grandTotal: number, status: Invoice['status'] = 'paid'): Invoice => ({
  id,
  invoiceNumber: id,
  clientId: 'client-test',
  type: 'sale',
  status,
  template: 'modern',
  date,
  items: [],
  subtotal: grandTotal,
  totalDiscount: 0,
  totalTax: 0,
  grandTotal,
  amountPaid: grandTotal,
  remainingAmount: 0
});
assert.deepEqual(
  calculateCashierSalesSummary([
    testInvoice('today', '2026-03-20', 100),
    testInvoice('week', '2026-03-14', 200),
    testInvoice('outside-week', '2026-03-13', 300),
    testInvoice('cancelled', '2026-03-20', 400, 'cancelled'),
    testInvoice('draft', '2026-03-20', 500, 'draft')
  ], new Date(2026, 2, 20, 12)),
  { todayTotal: 100, sevenDayTotal: 300, todayInvoiceCount: 1 }
);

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
assert.match(dashboard, /id="customize-dashboard-btn"/);
assert.match(dashboard, /شخصی‌سازی داشبورد من/);
assert.match(dashboard, /data-dashboard-widget-setting=/);
assert.match(dashboard, /updateTenantRoleDashboardWidgetTemplates/);
assert.match(dashboard, /const lowStockInventory = React\.useMemo/);
assert.match(dashboard, /lowStockInventory\.map/);
assert.match(dashboard, /recentInventoryTurnover\.map/);
assert.match(dashboard, /currentUser\.role === 'tenant_accountant' \|\| currentUser\.role === 'tenant_auditor'/);
assert.match(dashboard, /tradeLedgerSummary\.receivables/);
assert.match(dashboard, /tradeLedgerSummary\.payables/);
assert.match(dashboard, /tradeLedgerSummary\.difference/);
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

const privacyAndLockSource = read('src/App.tsx');
assert.match(privacyAndLockSource, /data-emergency-lock/);
assert.match(privacyAndLockSource, /event\.code === 'KeyL'/);
assert.match(privacyAndLockSource, /UserProfilePage/);
assert.match(privacyAndLockSource, /habino_emergency_pin_hash/);
assert.match(privacyAndLockSource, /EMERGENCY_DESKTOP_LOCKED/);
assert.match(privacyAndLockSource, /EMERGENCY_DESKTOP_UNLOCKED/);
assert.doesNotMatch(privacyAndLockSource, /event\.code === 'KeyH'/);
assert.match(fieldHelpTooltip, /event\.key === 'Escape'/);
assert.match(fieldHelpTooltip, /type="button"/);
assert.match(fieldHelpTooltip, /event\.stopPropagation\(\)/);
for (const file of [
  'src/components/Inventory.tsx',
  'src/components/Clients.tsx',
  'src/components/Banks.tsx',
  'src/components/Checks.tsx',
  'src/components/Installments.tsx',
  'src/components/Transactions.tsx',
  'src/components/EquityCapitalManagement.tsx',
  'src/components/PayrollStudio.tsx',
  'src/components/Settings.tsx',
  'src/components/Dashboard.tsx'
]) {
  const source = read(file);
  assert.match(source, /import \{ FieldHelpTooltip \} from '\.\/common\/FieldHelpTooltip';/, `${file} must import contextual field help`);
  assert.match(source, /<FieldHelpTooltip(?:\s|\/>)/, `${file} must show contextual field help`);
}
assert.match(app, /NotificationBellPopover/);
assert.match(app, /smartNotifications/);
assert.match(app, /tomorrow\.setDate\(tomorrow\.getDate\(\) \+ 1\)/);
assert.match(app, /\.filter\(check => overdue\(check\.dueDate\) \|\| inRange\(check\.dueDate, tomorrowDate\)\)/);
assert.match(app, /\.filter\(installment => overdue\(installment\.dueDate\) \|\| inRange\(installment\.dueDate, tomorrowDate\)\)/);
assert.match(dashboard, /نمای اختصاصی: صندوقدار/);
assert.doesNotMatch(dashboard, /صدور فاکتور جدید|ثبت چک صیادی/);
const ledgerSource = fs.readFileSync(path.join(root, 'src/components/Ledger.tsx'), 'utf8');
assert.match(app, /صدور سند حسابداری دستی/);
assert.match(app, /بستن حساب‌ها و سال مالی/);
assert.match(ledgerSource, /openJournalModalNonce/);
assert.match(ledgerSource, /id="general-ledger-view" className="scroll-mt-20/);
assert.match(ledgerSource, /className="ledger-horizontal-scroll overflow-x-auto"[\s\S]*aria-label="جدول دفتر کل/);
assert.match(ledgerSource, /<td className="p-3 font-bold text-slate-800 whitespace-nowrap">#\{item\.documentNumber\}<\/td>/);
assert.match(ledgerSource, /<td className="p-3 font-sans text-slate-800 whitespace-nowrap">/);
assert.match(ledgerSource, /<td className="p-3 font-sans text-slate-700 whitespace-nowrap">\{item\.description\}<\/td>/);
const workspaceStyles = fs.readFileSync(path.join(root, 'src/index.css'), 'utf8');
assert.match(workspaceStyles, /\.ledger-horizontal-scroll\s*\{[^}]*scrollbar-width:\s*thin;[^}]*touch-action:\s*pan-x pan-y pinch-zoom;/s);
assert.match(workspaceStyles, /\.ledger-horizontal-scroll::\-webkit-scrollbar\s*\{\s*height:\s*10px;/);
assert.match(ledgerSource, /id="ledger-horizontal-scroll-control"[\s\S]*type="range"[\s\S]*aria-label="پیمایش افقی جدول دفتر کل"/);
assert.match(workspaceStyles, /\.ledger-scroll-range::-webkit-slider-thumb\s*\{[^}]*width:\s*36px;/s);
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
assert.match(transactions, /const handleQuickAddClient = async/);
assert.match(transactions, /const newClient = await addClient\(\{ name \}\)/);
assert.match(clientsSource, /<details[\s\S]*تکمیل اطلاعات تکمیلی/);
assert.match(invoices, /const quickInventoryDraft = useState|useState<\{[\s\S]*name: string;[\s\S]*type: 'good' \| 'service'/);
assert.match(invoices, /\+ تعریف سریع در انبار/);
assert.match(invoices, /aria-label="نتایج جستجوی انبار"/);
assert.match(invoices, /<SearchableInventorySelect[\s\S]*inventory=\{inventory\}[\s\S]*onChange=\{itemId => handleItemChange\(idx, 'itemId', itemId\)\}/);
assert.match(searchableInventorySelect, /placeholder="جستجوی سریع نام کالا یا خدمت/);
assert.match(searchableInventorySelect, /item\.name\.toLocaleLowerCase\(\)\.includes\(query\)/);
assert.match(searchableInventorySelect, /role="listbox"/);
assert.doesNotMatch(searchableInventorySelect, /بدون انتخاب از انبار/);
assert.match(invoices, /const insufficientItem = \[\.\.\.requiredQuantities\.entries\(\)\]\.find/);
assert.match(invoices, /موجودی این کالا صفر است؛ ابتدا فاکتور خرید/);
assert.match(invoices, /موجودی برای تعداد واردشده کافی نیست\./);
assert.match(invoices, /قیمت فروش پیش‌فرض \(اختیاری\)/);
assert.match(invoices, /ذخیره این مبلغ به‌عنوان قیمت فروش پیش‌فرض کالا در انبار/);
assert.match(invoices, /const persistDefaultSellPrices = async/);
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
assert.match(invoicePreview, /id="invoice-paper-format-select"/);
assert.match(invoicePreview, /id="print-second-thermal-btn"/);
assert.match(invoicePreview, /چاپ دوم \(فیش حرارتی\)/);
assert.match(invoicePreview, /\{isProforma && \([\s\S]{0,250}<span>پیش‌فاکتور<\/span>/);
assert.doesNotMatch(invoicePreview, /\(isProforma \|\| invoice\.status === 'paid'\)/);
assert.match(invoicePreview, /data-invoice-preview-frame/);
assert.match(invoicePreview, /setProperty\('--invoice-print-fit-scale'/);
assert.match(invoicePreview, /touchAction: isPreviewPannable \? 'none' : 'manipulation'/);
assert.match(invoicePreview, /getPreviewPanBounds\(viewport\)/);
assert.match(invoicePreview, /isPreviewPannable \? \(isPreviewDragging \? 'cursor-grabbing' : 'cursor-grab'\)/);
assert.match(invoicePreview, /overflow-hidden bg-\[var\(--habino-canvas\)\] printable-invoice-container/);
assert.match(invoicePreview, /viewport\.clientHeight - controlsHeight - 32/);
assert.match(invoicePreview, /observer\.observe\(previewControlsRef\.current\)/);
assert.match(invoicePreview, /resolvedSheetWidth \* 297 \/ 210/);
assert.match(invoicePreview, /height: previewPageHeight/);
assert.match(invoicePreview, /scale\(\$\{previewContentScale\}\)/);
assert.match(invoiceSettingsModal, /min-h-0 min-w-0 flex flex-col overflow-hidden border-t/);
assert.match(invoiceSettingsModal, /lg:grid-cols-\[minmax\(350px,0\.85fr\)_minmax\(0,1\.15fr\)\]/);
assert.match(invoicePreview, /pdf\.addImage\(imgData, 'PNG', offsetX, margin, finalWidth, finalHeight\)/);
assert.doesNotMatch(invoicePreview, /pdf\.addPage/);
assert.match(invoicePreview, /font-bold block text-slate-950 whitespace-nowrap/);
assert.match(invoicePreview, /activeTemplate === 'executive'\s*\?\s*'#ffffff'/);
assert.match(invoicePreview, /linear-gradient\(120deg, \$\{modernHeaderPalette\.startColor\}, \$\{modernHeaderPalette\.endColor\}\)/);
assert.match(invoicePreview, /className="invoice-document-meta text-xs text-slate-600[^"]*"[\s\S]{0,120}style=\{activeTemplate === 'modern' \|\| activeTemplate === 'executive'/);
assert.match(css, /\[data-invoice-template='modern'\] \.invoice-document-header :where\(\*\)/);
assert.doesNotMatch(invoicePreview, /شناسه طرف‌حساب:|شناسه پروژه:|invoice-document-stats/);
assert.doesNotMatch(publicInvoiceView, /شناسه طرف‌حساب:|شناسه پروژه:|invoice-document-stats/);
assert.match(invoicePreview, /className="w-16 h-16 object-contain/);
assert.match(publicInvoiceView, /className="w-14 h-14 object-contain/);
assert.match(invoiceSettingsModal, /document\.body\.style\.overflow = 'hidden'/);
assert.match(invoiceSettingsModal, /document\.body\.style\.overflow = previousBodyOverflow/);
assert.match(invoicePreview, /invoice-item-description font-medium text-slate-800/);
assert.match(publicInvoiceView, /invoice-item-description font-medium text-slate-900/);
assert.match(invoicePreview, /invoice-document-items[^"]*table-fixed/);
assert.match(publicInvoiceView, /invoice-document-items[^"]*table-fixed/);
assert.match(invoicePreview, /<colgroup>[\s\S]{0,250}itemColumnWidths\.description/);
assert.match(publicInvoiceView, /<colgroup>[\s\S]{0,250}itemColumnWidths\.description/);
assert.match(css, /\.invoice-document-items\s*\{\s*table-layout:\s*fixed/);
assert.match(css, /body\.habino-print-portal-active #habino-print-portal \.invoice-item-description[\s\S]{0,180}overflow-wrap:\s*break-word !important/);
assert.match(invoicePreview, /invoice-client-address/);
assert.match(css, /\[data-invoice-template="classic"\] \.invoice-company-address,[\s\S]*overflow-wrap:\s*anywhere/);
assert.doesNotMatch(invoicePreview, /data-invoice-isolated="true"[^>]*className=.*no-print/);
assert.doesNotMatch(invoicePreview, /<div[^>]*>\s*هـ\s*<\/div>/);
assert.match(invoicePreview, /invoice-toolbar-menu-item/);
assert.match(invoiceSettingsModal, /InvoiceTemplateThumbnail/);
assert.doesNotMatch(invoiceSettingsModal, /data-invoice-isolated="true"/);
assert.match(invoices, /id="invoice-barcode-scan-input"/);
assert.match(invoices, /<BarcodeCameraScannerModal/);
assert.match(invoices, /افزودن کالا با بارکدخوان/);
assert.match(invoices, /const defaultUnitPrice = isPurchaseContext\s*\?\s*good\.buyPrice\s*:\s*getInventorySalesPrice\(good, clients\.find\(client => client\.id === clientId\)\)/);
assert.match(invoices, /onSave=\{async \(tmpl, dsg, invoiceNote, invoiceTerms, brandAssets\)/);
assert.match(publicInvoiceView, /data-invoice-template=\{activeTemplate\}/);
assert.match(publicInvoiceView, /color: headerTextColor/);
assert.match(publicInvoiceView, /text-xs text-slate-700 mt-0\.5/);
assert.match(publicInvoiceView, /root\.dataset\.habinoView = 'public-invoice'/);
assert.match(publicInvoiceView, /sanitizeInvoiceImageUrl/);
assert.match(settingsStore, /getPendingBrandAssetsKey/);
assert.match(settingsStore, /assetValue\('logoUrl'\)/);
assert.match(settingsStore, /logoUrl: assetValue\('logoUrl'\)/);
assert.match(server, /candidate\.length > 500_000/);
assert.match(server, /stampUrl: sanitizeImageUrl\(raw\.stampUrl\)/);
assert.match(server, /themePreset: allowedThemePresets/);
assert.match(barcodeCameraModal, /CompositeBarcodeScanner/);
assert.match(barcodeCameraModal, /scanFrame\(videoElement\)/);
assert.doesNotMatch(barcodeCameraModal, /decodeFromVideoElementContinuously/);
assert.match(barcodeCameraModal, /localStorage\.setItem\('habino_invoice_camera'/);
assert.match(barcodeCameraModal, /aria-label="انتخاب دوربین"/);
assert.match(barcodeCameraModal, /بازخوانی فهرست دوربین‌ها/);
assert.match(stockBarcodeModal, /deviceId: \{ exact: deviceId \}/);
assert.match(stockBarcodeModal, /aria-label="انتخاب دوربین ورود کالا"/);
assert.match(stockBarcodeModal, /بازخوانی فهرست دوربین‌ها/);
assert.equal(MAX_SYNC_IMAGE_DATA_URL_LENGTH, 500_000);
assert.equal(sanitizeInvoiceImageUrl('data:image/png;base64,AAAA'), 'data:image/png;base64,AAAA');
assert.equal(sanitizeInvoiceImageUrl('data:image/png;base64,AA AA'), 'data:image/png;base64,AAAA');
assert.equal(sanitizeInvoiceImageUrl('/assets/company-logo.png'), '/assets/company-logo.png');
assert.equal(sanitizeInvoiceImageUrl('https://cdn.example.com/logo.png'), 'https://cdn.example.com/logo.png');
assert.equal(sanitizeInvoiceImageUrl('blob:https://example.com/image-id'), 'blob:https://example.com/image-id');
assert.equal(sanitizeInvoiceImageUrl('http://cdn.example.com/logo.png'), '');
assert.equal(sanitizeInvoiceImageUrl('javascript:alert(1)'), '');
assert.equal(sanitizeInvoiceImageUrl(`data:image/png;base64,${'A'.repeat(500_001)}`), '');

const invoiceTemplates = ['professional', 'modern', 'minimal', 'classic', 'executive', 'atelier', 'nordic', 'ledger', 'studio'] as const;
for (const template of invoiceTemplates) {
  const thumbnail = renderToStaticMarkup(createElement(InvoiceTemplateThumbnail, { template, primaryColor: '#123456' }));
  assert.match(thumbnail, new RegExp(`data-template-thumb="${template}"`));
  if (template === 'executive') assert.doesNotMatch(thumbnail, /invoice-template-thumb-stats/);
  assert.match(css, new RegExp(`data-invoice-template=['"]${template}['"]|invoice-template-thumb-${template}`));
}
assert.match(invoicePreview, /value === 'ledger'/);
assert.match(invoicePreview, /value === 'studio'/);
assert.match(publicInvoiceView, /value === 'ledger'/);
assert.match(publicInvoiceView, /value === 'studio'/);
assert.match(invoiceSettingsModal, /انتخاب یکی از ۹ قالب استاندارد هابینو/);
assert.match(invoiceSettingsModal, /bg-\[var\(--habino-surface-secondary\)\]/);
assert.match(css, /\[class\*='bg-linear-to-'\]/);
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

// Tenant user invitation feedback must stay visible inside the create-user modal.
const userManagementView = read('src/components/UserManagementView.tsx');
assert.match(userManagementView, /role=\{feedbackMsg\.type === 'error' \? 'alert' : 'status'\}/);
assert.match(userManagementView, /create-tenant-user-title[\s\S]*feedbackMsg &&/);
assert.match(userManagementView, /setFeedbackMsg\(null\);[\s\S]*setShowAddModal\(true\)/);
assert.match(userManagementView, /rawMessage !== 'Failed to fetch'/);
const tenantUserStore = read('src/lib/store.tsx');
assert.match(tenantUserStore, /ارتباط با سرور برای دریافت اعضای سازمان برقرار نشد/);
assert.match(tenantUserStore, /let response: Response;/);
const authServer = read('server.ts');
assert.match(
  authServer,
  /app\.get\('\/api\/auth\/tenant-users',[\s\S]*resolveRoleDashboardWidgetTemplates\(tenantRow\.metadata\)[\s\S]*res\.json\(\{ success: true, users, rolePermissionTemplates, roleDashboardWidgetTemplates \}\)/,
  'tenant user response includes resolved dashboard templates'
);

console.log('UI, BankLogoRegression.test, and ExpenseChartRegression.test passed.');
