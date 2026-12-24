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
import { buildSafeExportFilename, buildSingleInvoiceCsvContent, SAFE_BLOB_REVOKE_DELAY_MS } from '../src/lib/exportUtils';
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
const loginModal = read('src/components/LoginModal.tsx');
const userProfile = read('src/components/UserProfilePage.tsx');
const avatarCropModal = read('src/components/common/AvatarCropModal.tsx');
const securitySettings = read('src/components/settings/SecuritySettingsTab.tsx');
const emergencyPin = read('src/components/EmergencyLockPinCard.tsx');
const personalSettingsMigration = read('supabase/migrations/20270103_user_personal_settings.sql');
assert.match(privacyAndLockSource, /data-emergency-lock/);
assert.match(privacyAndLockSource, /event\.code === 'KeyL'/);
assert.match(privacyAndLockSource, /UserProfilePage/);
assert.match(privacyAndLockSource, /habino_emergency_pin_hash/);
assert.match(privacyAndLockSource, /habino_emergency_lock_attempts/);
assert.match(privacyAndLockSource, /EMERGENCY_DESKTOP_LOCKED/);
assert.match(privacyAndLockSource, /EMERGENCY_DESKTOP_UNLOCKED/);
assert.doesNotMatch(privacyAndLockSource, /auth\.mfa\.challenge|auth\.mfa\.verify|کد دومرحله‌ای بازکردن قفل/);
assert.doesNotMatch(privacyAndLockSource, /event\.code === 'KeyH'/);
assert.match(loginModal, /lastAutoLoginAttemptRef/);
assert.match(loginModal, /setTimeout\(\(\) => \{\s*lastAutoLoginAttemptRef\.current = attemptKey/);
assert.match(loginModal, /پس از مکث کوتاه در تایپ، ورود خودکار انجام می‌شود/);
assert.match(settings, /supabase\.auth\.mfa\.challenge/);
assert.match(settings, /supabase\.auth\.mfa\.verify/);
assert.match(settings, /کد شش‌رقمی برنامه احراز هویت را وارد کنید/);
assert.match(settings, /EmergencyLockPinCard readOnly=\{isReadOnlyImpersonation\}/);
assert.match(privacyAndLockSource, /تنظیمات من/);
assert.match(privacyAndLockSource, /personalSettings\.notifications\.crmMessages/);
assert.match(privacyAndLockSource, /personalSettings\.notifications\.roleDeadlines/);
assert.match(userProfile, /activeSection, setActiveSection/);
assert.match(userProfile, /'profile' \| 'security' \| 'preferences' \| 'sessions'/);
assert.match(userProfile, /autoComplete="current-password"/);
assert.match(userProfile, /supabase\.auth\.mfa\.enroll/);
assert.match(userProfile, /supabase\.auth\.mfa\.verify/);
assert.match(userProfile, /scope: 'others'/);
assert.match(userProfile, /<ConfirmDialog/);
assert.match(userProfile, /isReadOnlyImpersonation/);
assert.doesNotMatch(userProfile, /window\.confirm/);
for (const [file, source] of [['UserProfilePage.tsx', userProfile], ['LoginModal.tsx', loginModal]] as const) {
  assert.match(source, /import \{ AvatarCropModal \} from '\.\/common\/AvatarCropModal';/);
  assert.match(source, /<AvatarCropModal/);
  assert.match(source, /event\.target\.value = ''/);
  assert.doesNotMatch(source, /createImageBitmap|toDataURL\(/, `${file} must delegate crop and compression`);
}
assert.match(loginModal, /if \(!file \|\| \(impersonationSession\?\.isActive && impersonationSession\.readOnly\)\) return;/);
assert.match(loginModal, /impersonationSession\?\.isActive && impersonationSession\.readOnly\) && \(\s*<AvatarCropModal/);
assert.match(avatarCropModal, /onPointerDown/);
assert.match(avatarCropModal, /onPointerMove/);
assert.match(avatarCropModal, /setPointerCapture/);
const avatarPanHandler = avatarCropModal.slice(
  avatarCropModal.indexOf('const handlePointerMove'),
  avatarCropModal.indexOf('const handleConfirm')
);
assert.match(avatarPanHandler, /setOffset/);
assert.doesNotMatch(avatarPanHandler, /setZoom/);
assert.match(avatarPanHandler, /current\.x \+ deltaX/);
assert.match(avatarPanHandler, /current\.y \+ deltaY/);
assert.match(avatarPanHandler, /clampCropOffset/);
const avatarCropGeometry = avatarCropModal.slice(
  avatarCropModal.indexOf('const getCropGeometry'),
  avatarCropModal.indexOf('const drawCrop')
);
assert.match(avatarCropGeometry, /clampCropOffset/);
assert.match(avatarCropModal, /addEventListener\('wheel',\s*handleWheel,\s*\{\s*passive:\s*false\s*\}\)/);
assert.match(avatarCropModal, /aria-label="تنظیم بزرگ‌نمایی تصویر پروفایل"/);
const avatarWheelZoom = avatarCropModal.slice(
  avatarCropModal.indexOf('const handleWheel ='),
  avatarCropModal.indexOf("canvas.addEventListener('wheel'")
);
assert.match(avatarWheelZoom, /clampCropOffset/);
assert.match(avatarCropModal, /const \[loadError, setLoadError\]/);
assert.match(avatarCropModal, /const \[submitError, setSubmitError\]/);
const avatarSliderZoom = avatarCropModal.slice(
  avatarCropModal.indexOf('aria-label="تنظیم بزرگ‌نمایی تصویر پروفایل"'),
  avatarCropModal.indexOf('className="w-full accent-')
);
assert.match(avatarSliderZoom, /clampCropOffset/);
assert.match(avatarCropModal, /offset\.x \* \(canvas\.width \/ PREVIEW_SIZE\)/);
assert.match(avatarCropModal, /bitmapRef\.current\?\.close\(\)/);
assert.match(avatarCropModal, /revokeObjectURL|ImageBitmap/);
assert.match(avatarCropModal, /imageOrientation: 'from-image'/);
assert.match(avatarCropModal, /MAX_SOURCE_DIMENSION = 4000/);
assert.match(avatarCropModal, /toDataURL\('image\/webp', 0\.82\)/);
assert.match(avatarCropModal, /toDataURL\('image\/jpeg', quality\)/);
assert.match(avatarCropModal, /aria-modal="true"/);
assert.match(avatarCropModal, /role="dialog"/);
assert.match(avatarCropModal, /data-avatar-crop-frame/);
assert.doesNotMatch(avatarCropModal, /radial-gradient\(circle|rounded-full border/);
assert.match(avatarCropModal, /onConfirm\(makeUploadDataUrl\(bitmap, rotation, zoom, offset\)\)/);
assert.match(avatarCropModal, /context\.drawImage\(bitmap, -bitmap\.width \/ 2, -bitmap\.height \/ 2\)/);
assert.match(emergencyPin, /readOnly\?: boolean/);
assert.match(emergencyPin, /در نشست مشاهده فقط‌خواندنی/);
assert.doesNotMatch(securitySettings, /habino_2fa_enabled|currentPassword|handlePasswordChange/);
assert.match(personalSettingsMigration, /ENABLE ROW LEVEL SECURITY/);
assert.match(personalSettingsMigration, /FORCE ROW LEVEL SECURITY/);
assert.match(personalSettingsMigration, /user_id::text = auth\.uid\(\)::text/);
assert.match(personalSettingsMigration, /tenant_id = COALESCE\(auth\.jwt\(\)/);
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
assert.match(ledgerSource, /LedgerHubView/);
assert.match(ledgerSource, /LedgerSubpageHeader/);
assert.doesNotMatch(ledgerSource, /data-legacy-ledger-tab|id="ledger-tab-/);
assert.match(app, /مرور طرف‌های حساب/);
assert.match(app, /سرفصل‌های سه‌سطحی \(کدینگ حساب‌ها\)/);
assert.doesNotMatch(app, /مرور حساب اشخاص/);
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
assert.match(banks, /<ConfirmDialog[\s\S]*?onConfirm=\{handleDeleteAccount\}/);
assert.match(banks, /setAccountPendingDelete\(account\)/);
assert.doesNotMatch(banks, /onClick=\{\(\) => handleDeleteAccount\(/);
assert.match(banks, /canMutateData\('create'\)/);
assert.match(banks, /canMutateData\('update'\)/);
assert.match(banks, /canMutateData\('delete'\)/);
assert.match(banks, /impersonationSession\?\.readOnly/);
assert.match(banks, /aria-label=\{copiedAccountId === account\.id/);
assert.match(banks, /navigator\.clipboard\.writeText\(value\)/);
assert.match(banks, /aria-label="جستجوی نام، کد معین یا شماره حساب"/);
assert.match(banks, /کل نقدینگی/);
assert.match(banks, /data-allow-surface-override="true"/);
assert.match(banks, /min-w-\[240px\]/);
assert.match(banks, /role="alert"/);
assert.match(banks, /role="status"/);
assert.doesNotMatch(banks, /\bbg-white\b|\bbg-slate-50\b|focus:border-blue-500|shadow-2xl|rounded-3xl/);
const bankCardStyles = css.slice(
  css.indexOf('#banks-module .habino-bank-card'),
  css.indexOf('.habino-cardex-modal')
);
assert.doesNotMatch(bankCardStyles, /linear-gradient|inset|shadow:\s*0\s+\d+px|border-top:\s*4px/);
assert.match(bankCardStyles, /box-shadow:\s*none/);
assert.match(css, /#banks-cardex-printable\s*\{[\s\S]*max-height:\s*none/);
assert.match(css, /\.habino-bank-modal-backdrop\s*\{[\s\S]*var\(--habino-ink\)/);
assert.match(banks, /data-banks-view="list"/);
assert.match(banks, /data-banks-view="cards"/);
assert.match(banks, /habino_banks_view_mode/);
assert.match(css, /#banks-module \[data-banks-view='list'\]/);
assert.match(bankLogo, /data-allow-surface-override="true"/);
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
assert.match(invoicePreview, /data-invoice-export-stage/);
assert.match(invoicePreview, /pdf\.addImage\(imgData, 'PNG', offsetX, margin, finalWidth, finalHeight, undefined, 'FAST'\)/);
assert.match(invoicePreview, /pdf\.addPage\(\)/);
assert.match(invoicePreview, /canvas\.toBlob\(/);
assert.match(invoicePreview, /buildSafeExportFilename\(/);
assert.match(invoicePreview, /downloadBlobFile\(/);
assert.doesNotMatch(invoicePreview, /link\.href\s*=\s*imgData/);
assert.doesNotMatch(invoicePreview, /allowTaint\s*:\s*true/);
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
  { commission: 6_000, operationCost: 123.45, totalPayable: 106_123.45 }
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
const installmentDossier = readFileSync('src/components/installments/InstallmentDossierView.tsx', 'utf8');
const loanDossier = readFileSync('src/components/installments/LoanDossierView.tsx', 'utf8');
assert.match(installmentDossier, /printElementInPortal\('installment-detail-print'/);
assert.match(installments, /<InstallmentDossierView/);
assert.match(installments, /<LoanDossierView/);
assert.match(loanDossier, /printElementInPortal\('loan-dossier-print'/);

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

const listComponentFiles = (dir: string): string[] => {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...listComponentFiles(full));
    } else if (entry.name.endsWith('.tsx')) {
      results.push(full);
    }
  }
  return results;
};

const stripJsxTags = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

// Generalized audit #1: Buy/Cost vs. Sale price form inputs must have matching visible labels across all components.
const FormPriceLabelAudit = {
  test() {
    const componentFiles = listComponentFiles(path.join(root, 'src/components'));
    const issues: string[] = [];

    for (const filePath of componentFiles) {
      const rel = path.relative(root, filePath).replace(/\\/g, '/');
      const source = fs.readFileSync(filePath, 'utf8');

      // Find <input ... /> tags that bind buy/cost or sell/sale state via value/id/name/onChange.
      const inputRegex = /<input\b([\s\S]*?)\/?>/g;
      let match: RegExpExecArray | null;
      while ((match = inputRegex.exec(source)) !== null) {
        const attrs = match[1];
        const pos = match.index;
        const line = source.slice(0, pos).split('\n').length;
        const idMatch = attrs.match(/\bid="([^"]+)"/);
        const id = idMatch ? idMatch[1] : null;
        const ariaLabelMatch = attrs.match(/\baria-label="([^"]+)"/);
        const placeholderMatch = attrs.match(/\bplaceholder="([^"]+)"/);

        const isBuyInput = /\b(value|onChange|id|name)\s*=[\s\S]{0,80}\b(openingBuyPrice|buyPrice|purchasePrice|unitCost|costPrice|setBuyPrice|setOpeningBuyPrice|setPurchasePrice|setCostPrice)\b/i.test(attrs)
          || Boolean(id && /(buy|cost|purchase)[-_]?price/i.test(id));
        const isSellInput = /\b(value|onChange|id|name)\s*=[\s\S]{0,80}\b(sellPrice|salePrice|sellingPrice|wholesalePrice|colleaguePrice|setSellPrice|setSalePrice|setSellingPrice)\b/i.test(attrs)
          || Boolean(id && /(sell|sale|selling)[-_]?price/i.test(id));

        if (!isBuyInput && !isSellInput) continue;

        let visibleLabelText = '';
        let hasSrOnlyLabel = false;
        if (id) {
          const escapedId = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const labelMatch = source.match(new RegExp(`<label\\b([^>]*\\bhtmlFor=["']${escapedId}["'][^>]*)>([\\s\\S]*?)<\\/label>`));
          if (labelMatch) {
            if (/\bsr-only\b/.test(labelMatch[1])) {
              hasSrOnlyLabel = true;
            } else {
              visibleLabelText = stripJsxTags(labelMatch[2]);
            }
          } else {
            // Check preceding sibling/parent context within 500 chars for a visible <label>
            const windowBefore = source.slice(Math.max(0, pos - 500), pos);
            const lastLabel = [...windowBefore.matchAll(/<label\b([^>]*)>([\s\S]*?)<\/label>/g)].pop();
            if (lastLabel) {
              if (/\bsr-only\b/.test(lastLabel[1])) {
                hasSrOnlyLabel = true;
              } else {
                visibleLabelText = stripJsxTags(lastLabel[2]);
              }
            }
          }
        } else {
          const windowBefore = source.slice(Math.max(0, pos - 500), pos);
          const lastLabel = [...windowBefore.matchAll(/<label\b([^>]*)>([\s\S]*?)<\/label>/g)].pop();
          if (lastLabel && !/\bsr-only\b/.test(lastLabel[1])) {
            visibleLabelText = stripJsxTags(lastLabel[2]);
          }
        }

        const effectiveDescriptor = `${visibleLabelText} ${ariaLabelMatch?.[1] || ''}`.trim();
        const placeholderText = placeholderMatch?.[1] || '';

        if (isBuyInput) {
          if (hasSrOnlyLabel && !visibleLabelText) {
            issues.push(`${rel}:${line} (${id || 'buyPrice input'}) uses sr-only label instead of a visible buy/cost label`);
          }
          if (!effectiveDescriptor) {
            issues.push(`${rel}:${line} (${id || 'buyPrice input'}) is missing a visible label or aria-label`);
          } else if (/(قیمت فروش|تعرفه فروش|فروش همکار|فروش عمده)/.test(effectiveDescriptor) && !/(خرید|بها|هزینه|اول دوره)/.test(effectiveDescriptor)) {
            issues.push(`${rel}:${line} (${id || 'buyPrice input'}) is bound to buy/cost state but labeled as sale price: "${effectiveDescriptor}"`);
          }
          if (/(قیمت فروش|تعرفه فروش)/.test(placeholderText) && !/(خرید|بها|هزینه)/.test(placeholderText)) {
            issues.push(`${rel}:${line} (${id || 'buyPrice input'}) placeholder falsely says sale price: "${placeholderText}"`);
          }
        }

        if (isSellInput && !isBuyInput) {
          if (effectiveDescriptor && /قیمت خرید/.test(effectiveDescriptor) && !/(فروش|تعرفه)/.test(effectiveDescriptor)) {
            issues.push(`${rel}:${line} (${id || 'sellPrice input'}) is bound to sell/sale state but labeled as buy price: "${effectiveDescriptor}"`);
          }
        }
      }
    }

    assert.deepEqual(
      issues,
      [],
      `FormPriceLabelAudit found buy/sell label issues:\n${issues.map(item => `  - ${item}`).join('\n')}`
    );
  }
};

FormPriceLabelAudit.test();

// Generalized audit #2: Isolated printable white paper surfaces and table cells must never inherit dark-mode light ink.
const IsolatedPaperContrastAudit = {
  test() {
    // 1. CSS safeguard: dark-mode text override excluding descendants of [data-invoice-isolated="true"] must lock root .bg-white ink.
    assert.match(
      css,
      /:root\[data-habino-view='workspace'\]\s+body\s+\[data-invoice-isolated='true'\]\.bg-white\s*\{\s*color:\s*#0f172a\s*!important;\s*\}/,
      'src/index.css must lock root ink color on [data-invoice-isolated="true"].bg-white so workspace dark mode cannot make paper text white'
    );

    const componentFiles = listComponentFiles(path.join(root, 'src/components'));
    const issues: string[] = [];

    for (const filePath of componentFiles) {
      const rel = path.relative(root, filePath).replace(/\\/g, '/');
      const source = fs.readFileSync(filePath, 'utf8');
      const hasIsolatedPaper = /data-invoice-isolated="true"/.test(source);
      const hasPrintableRoot = /id="printable-[^"]+"|id="[^"]*-printable[^"]*"/.test(source);

      if (!hasIsolatedPaper && !hasPrintableRoot) continue;

      // 2. Every printable paper root with bg-white must unconditionally apply a dark text-* class.
      const openingDivRegex = /<(?:div|article|section)\b([^>]*?(?:data-invoice-isolated="true"|id="printable-[^"]+"|id="[^"]*-printable[^"]*")[^>]*)>/g;
      let match: RegExpExecArray | null;
      while ((match = openingDivRegex.exec(source)) !== null) {
        const attrs = match[1];
        if (!/\bbg-white\b/.test(attrs)) continue;
        // Skip print portal wrapper divs that don't own bg-white paper directly
        const line = source.slice(0, match.index).split('\n').length;
        const classMatch = attrs.match(/\bclassName=\{`([\s\S]*?)`\}|\bclassName="([^"]*)"/);
        const staticClassPart = classMatch
          ? (classMatch[2] ?? classMatch[1].replace(/\$\{[^}]*\}/g, ' '))
          : '';
        if (!/\btext-(?:slate-(?:700|800|900|950)|black|gray-(?:700|800|900|950)|neutral-(?:700|800|900|950)|zinc-(?:700|800|900|950))\b/.test(staticClassPart)) {
          issues.push(`${rel}:${line} printable bg-white root is missing an unconditional dark text-* class (found static classes: "${staticClassPart.trim()}")`);
        }
      }

      // 3. Inside isolated invoice/document preview components, every <td> cell must specify an explicit text-* color class.
      if (hasIsolatedPaper) {
        const tdRegex = /<td\b([^>]*)>/g;
        let tdMatch: RegExpExecArray | null;
        while ((tdMatch = tdRegex.exec(source)) !== null) {
          const tdAttrs = tdMatch[1];
          if (/\btext-(?:slate|gray|neutral|zinc|black|emerald|rose|amber|blue|indigo|teal|red|green|violet|white)\b|\bstyle=\{[^}]*color\b/.test(tdAttrs)) {
            continue;
          }
          const line = source.slice(0, tdMatch.index).split('\n').length;
          issues.push(`${rel}:${line} <td> inside isolated printable document lacks an explicit text color class (risks white-on-white in dark mode)`);
        }
      }
    }

    assert.deepEqual(
      issues,
      [],
      `IsolatedPaperContrastAudit found dark-mode contrast hazards:\n${issues.map(item => `  - ${item}`).join('\n')}`
    );
  }
};

IsolatedPaperContrastAudit.test();

// Generalized audit #3: Financial/cardex/journal/transaction description table headers must declare horizontal min-width.
const TableDescriptionWidthAudit = {
  test() {
    const componentFiles = listComponentFiles(path.join(root, 'src/components'));
    const issues: string[] = [];
    const headerRegex = /<th\b([^>]*)>([\s\S]*?)<\/th>/g;
    const targetDescLabel = /^(شرح سند|شرح آرتیکل سند|شرح آرتیکل مالی|شرح تراکنش|شرح عملیات|شرح \/ طرف حساب|شرح رویداد مالی)$/;
    const hasMinWidth = /\bmin-w-(?:\[(?:1[6-9]\d|[2-9]\d\d|\d{4,})px\]|\[(?:1[2-9]|[2-9]\d)rem\]|(?:4[48]|5[26]|6[04]|72|80|96))(?=\s|"|'|`|$)/;

    for (const filePath of componentFiles) {
      const rel = path.relative(root, filePath).replace(/\\/g, '/');
      const source = fs.readFileSync(filePath, 'utf8');
      let match: RegExpExecArray | null;
      while ((match = headerRegex.exec(source)) !== null) {
        const attrs = match[1];
        const text = stripJsxTags(match[2]);
        if (!targetDescLabel.test(text)) continue;
        if (!hasMinWidth.test(attrs)) {
          const line = source.slice(0, match.index).split('\n').length;
          issues.push(`${rel}:${line} <th "${text}"> is missing a horizontal min-w-* width (risks squeezing description vertically)`);
        }
      }
    }

    assert.deepEqual(
      issues,
      [],
      `TableDescriptionWidthAudit found squeezed description columns:\n${issues.map(item => `  - ${item}`).join('\n')}`
    );
  }
};

TableDescriptionWidthAudit.test();

// Generalized audit #4: Floating dropdowns/popovers must auto-close on outside click and Escape (no sticky <details> menus).
const FloatingDropdownAutoCloseAudit = {
  test() {
    const componentFiles = listComponentFiles(path.join(root, 'src/components'));
    const issues: string[] = [];

    for (const filePath of componentFiles) {
      const rel = path.relative(root, filePath).replace(/\\/g, '/');
      const source = fs.readFileSync(filePath, 'utf8');

      // 1. Flag any <details> wrapping a floating/absolute menu panel (top-full / absolute z-*).
      const detailsRegex = /<details\b[\s\S]*?<\/details>/g;
      let dMatch: RegExpExecArray | null;
      while ((dMatch = detailsRegex.exec(source)) !== null) {
        const block = dMatch[0];
        if (/\babsolute\b/.test(block) && /\btop-full\b/.test(block)) {
          const line = source.slice(0, dMatch.index).split('\n').length;
          issues.push(`${rel}:${line} uses native <details> for a floating dropdown menu (does not auto-close on item click/outside click/Escape)`);
        }
      }

      // 2. Flag interactive floating popovers (top-full + shadow-lg/xl, excluding pointer-events-none tooltips) lacking outside-click listener.
      const classAttrRegex = /className=(?:"([^"]*)"|\{`([\s\S]*?)`\})/g;
      let cMatch: RegExpExecArray | null;
      const hasOutsideClickListener = /addEventListener\(\s*['"](?:pointerdown|mousedown)['"]/.test(source);
      const hasEscapeHandler = /\bEscape\b/.test(source);

      while ((cMatch = classAttrRegex.exec(source)) !== null) {
        const classes = cMatch[1] ?? cMatch[2] ?? '';
        if (!/\btop-full\b/.test(classes) || !/\bshadow-(?:lg|xl|2xl)\b/.test(classes)) continue;
        if (/\bpointer-events-none\b/.test(classes)) continue;
        const line = source.slice(0, cMatch.index).split('\n').length;
        if (!hasOutsideClickListener) {
          issues.push(`${rel}:${line} floating dropdown/popover lacks a pointerdown/mousedown outside-click auto-close handler`);
        }
        if (!hasEscapeHandler) {
          issues.push(`${rel}:${line} floating dropdown/popover lacks an Escape key auto-close handler`);
        }
      }
    }

    assert.deepEqual(
      issues,
      [],
      `FloatingDropdownAutoCloseAudit found non-auto-closing menus:\n${issues.map(item => `  - ${item}`).join('\n')}`
    );
  }
};

FloatingDropdownAutoCloseAudit.test();

// Generalized audit #5: Export & download hygiene (PDF/PNG/CSV filenames, Blob URLs, no tainted canvas or raw data-URI links).
const listSourceFiles = (dir: string): string[] => {
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...listSourceFiles(full));
    } else if (/\.(?:ts|tsx|js|jsx)$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
};

const ExportIntegrityAudit = {
  test() {
    // 1. Unit tests for safe Unicode filenames and a single lowercase extension.
    for (const ext of ['png', 'pdf', 'csv'] as const) {
      const safe = buildSafeExportFilename(['شرکت.آزمایشی', '۱۴۰۵/۰۱', 'a.png\u202e'], ext, 'Habino-Invoice');
      const pattern = new RegExp(`^[\\p{L}\\p{N}\\p{M}_-]+\\.${ext}$`, 'u');
      assert.match(safe, pattern, `Safe filename for .${ext} must preserve Unicode letters and have one extension: got "${safe}"`);
      assert.equal((safe.match(/\./g) || []).length, 1, `Filename "${safe}" must contain exactly one dot`);
      assert.ok(safe.startsWith('شرکت-آزمایشی'), `Filename "${safe}" must preserve the Persian company name`);
      assert.doesNotMatch(safe, /[\u200B-\u200F\u202A-\u202E\u2060-\u206F]/, `Filename "${safe}" must not contain bidi controls`);
    }

    // 2. Unit test for single-invoice CSV escaping, zero quantity preservation, and double-entry export.
    const csv = buildSingleInvoiceCsvContent(
      {
        id: 'inv-csv-1',
        invoiceNumber: '1405-009',
        clientId: 'cli-1',
        clientName: 'مشتری "ویژه", تهران',
        type: 'sale',
        status: 'paid',
        template: 'modern',
        date: '2026-12-21',
        items: [
          {
            id: 'line-1',
            itemId: 'item-1',
            description: 'کالای "الف", سایز بزرگ',
            quantity: 0,
            unitPrice: 50000,
            discount: 0,
            taxRate: 0,
            total: 0
          },
          {
            id: 'line-2',
            itemId: 'item-2',
            description: 'خدمت فنی',
            quantity: 2,
            unitPrice: 150000,
            discount: 10000,
            taxRate: 10,
            total: 319000
          }
        ],
        subtotal: 300000,
        totalDiscount: 10000,
        totalTax: 29000,
        grandTotal: 319000,
        amountPaid: 319000,
        remainingAmount: 0
      },
      { name: 'شرکت "هابینو", نمونه' } as any,
      [
        {
          id: 'je-1',
          date: '2026-12-21',
          documentNumber: 'DOC-9',
          accountCode: '10101',
          accountTitle: 'صندوق اصلی',
          description: 'تسویه "نقدی", فاکتور',
          debit: 319000,
          credit: 0,
          referenceId: 'inv-csv-1'
        } as any
      ]
    );
    assert.ok(csv.includes('"شرکت ""هابینو"", نمونه"'), 'Company name must be CSV-escaped');
    assert.ok(csv.includes('"مشتری ""ویژه"", تهران"'), 'Client name must be CSV-escaped');
    assert.ok(csv.includes('"کالای ""الف"", سایز بزرگ"'), 'Item description must be CSV-escaped');
    assert.ok(csv.includes('"تسویه ""نقدی"", فاکتور"'), 'Double-entry description must be CSV-escaped');
    const zeroQtyLine = csv.split('\r\n').find(row => row.includes('کالای ""الف""'));
    assert.ok(zeroQtyLine, 'Zero-quantity line must be present in CSV');
    assert.ok(zeroQtyLine.includes(',"0","عدد","50000",'), `Zero quantity must be preserved as "0" (not coerced to 1): ${zeroQtyLine}`);

    // 3. Static hygiene scan across src/components and src/lib.
    const exportFiles = [
      ...listSourceFiles(path.join(root, 'src/components')),
      ...listSourceFiles(path.join(root, 'src/lib'))
    ];
    const issues: string[] = [];

    for (const filePath of exportFiles) {
      const rel = path.relative(root, filePath).replace(/\\/g, '/');
      const source = fs.readFileSync(filePath, 'utf8');
      const lines = source.split('\n');

      // 3a. allowTaint: true combined with canvas export (toDataURL / toBlob) throws SecurityError or blocks download.
      if (/\ballowTaint\s*:\s*true\b/.test(source) && /\b(?:toDataURL|toBlob)\s*\(/.test(source)) {
        const line = lines.findIndex(l => /\ballowTaint\s*:\s*true\b/.test(l)) + 1;
        issues.push(`${rel}:${line} sets allowTaint: true alongside canvas toDataURL/toBlob export`);
      }

      // 3b. Synchronous OR too-short (< 30s) URL.revokeObjectURL after .click() causes Chromium `.crdownload` aborts.
      for (let i = 0; i < lines.length; i++) {
        if (/\.click\(\s*\)/.test(lines[i])) {
          const nearby = lines.slice(i, i + 4).join('\n');
          if (/URL\.revokeObjectURL\s*\(/.test(nearby) && !/setTimeout\s*\(/.test(nearby)) {
            issues.push(`${rel}:${i + 1} calls URL.revokeObjectURL synchronously after .click() without a setTimeout delay`);
          }
        }
        if (/URL\.revokeObjectURL\s*\(/.test(lines[i])) {
          const timeoutWindow = lines.slice(Math.max(0, i - 3), Math.min(lines.length, i + 3)).join(' ');
          const delayMatch = timeoutWindow.match(/setTimeout\s*\([\s\S]*?,\s*([0-9_]+)\s*\)/);
          if (delayMatch) {
            const delayMs = Number(delayMatch[1].replace(/_/g, ''));
            if (Number.isFinite(delayMs) && delayMs < 30_000) {
              issues.push(`${rel}:${i + 1} revokes Blob URL after only ${delayMs}ms (< 30000ms), risking aborted .crdownload files`);
            }
          }
        }
      }

      // 3c. Assigning raw canvas data URLs directly to anchor href breaks large downloads and filenames.
      for (let i = 0; i < lines.length; i++) {
        if (/\.href\s*=\s*[^;\n]*\.toDataURL\s*\(/.test(lines[i])) {
          issues.push(`${rel}:${i + 1} assigns raw canvas .toDataURL() directly to download href instead of Blob URL`);
        }
        if (/\.href\s*=\s*(imgData|dataUrl|imageDataUrl)\b/.test(lines[i]) && /\.download\s*=/.test(lines.slice(Math.max(0, i - 3), i + 4).join('\n'))) {
          issues.push(`${rel}:${i + 1} assigns raw data-URL variable directly to download href instead of Blob URL`);
        }
      }
    }

    assert.ok(SAFE_BLOB_REVOKE_DELAY_MS >= 60_000, `SAFE_BLOB_REVOKE_DELAY_MS must be >= 60000ms (got ${SAFE_BLOB_REVOKE_DELAY_MS})`);
    const exportUtilsSource = read('src/lib/exportUtils.ts');
    assert.match(exportUtilsSource, /export function buildSafeExportFilename/);
    assert.match(exportUtilsSource, /export function downloadBlobFile/);
    assert.match(exportUtilsSource, /blob\.size === 0/);
    assert.doesNotMatch(exportUtilsSource, /link\.rel\s*=\s*['"]noopener['"]/);
    assert.match(exportUtilsSource, /headers\.map\(escapeCsv\)\.join\(','\)/);

    assert.deepEqual(
      issues,
      [],
      `ExportIntegrityAudit found download/export hygiene issues:\n${issues.map(item => `  - ${item}`).join('\n')}`
    );
  }
};

ExportIntegrityAudit.test();

// Generalized audit #6: Modal/dialog forms must close after successful submit unless explicitly marked for continuous/batch entry.
const extractFunctionBody = (source: string, fnName: string): string => {
  const fnRe = new RegExp(`(?:const|function)\\s+${fnName}\\b[\\s\\S]{0,220}?\\{`);
  const match = fnRe.exec(source);
  if (!match) return '';
  let idx = match.index + match[0].length - 1;
  let depth = 0;
  for (; idx < source.length; idx++) {
    if (source[idx] === '{') depth++;
    else if (source[idx] === '}') {
      depth--;
      if (depth === 0) return source.slice(match.index, idx + 1);
    }
  }
  return source.slice(match.index, match.index + 2500);
};

const ModalFormCloseOnSubmitAudit = {
  test() {
    const componentFiles = listComponentFiles(path.join(root, 'src/components'));
    const issues: string[] = [];
    const closeCallRe = /\b(?:onClose\s*\(|handleClose\w*\s*\(|close\w*Modal\s*\(|setShow\w*\(\s*false\s*\)|setIs\w*Open\(\s*false\s*\)|set\w*Modal\w*\(\s*(?:false|null)\s*\)|set\w*Drawer\w*\(\s*(?:false|null)\s*\)|set\w*Panel\w*\(\s*(?:false|null)\s*\)|set\w*Editing\w*\(\s*null\s*\)|set\w*Selected\w*\(\s*null\s*\)|set\w*Target\w*\(\s*null\s*\)|set\w*Dialog\w*\(\s*(?:false|null)\s*\)|set\w*FormOpen\(\s*false\s*\)|set\w*Mode\(\s*null\s*\)|set\w*Draft\(\s*null\s*\)|setDocumentNoteEntry\(\s*null\s*\)|setQuick\w*Open\(\s*false\s*\))/;
    const optOutRe = /data-keep-open-on-submit|data-rapid-entry|keepOpenOnSubmit|keep-open-on-submit/;

    for (const filePath of componentFiles) {
      const rel = path.relative(root, filePath).replace(/\\/g, '/');
      const source = fs.readFileSync(filePath, 'utf8');
      if (!source.includes('ModalPortal')) continue;

      const modalRe = /<ModalPortal\b[\s\S]*?<\/ModalPortal>/g;
      let m: RegExpExecArray | null;
      while ((m = modalRe.exec(source)) !== null) {
        const block = m[0];
        if (!/<form\b/.test(block)) continue;
        const modalLine = source.slice(0, m.index).split('\n').length;
        const modalOptOut = optOutRe.test(block);
        const submitMatches = [...block.matchAll(/<form\b([^>]*)onSubmit=\{(?:\([^)]*\)\s*=>\s*)?([a-zA-Z0-9_]+)/g)];

        for (const sm of submitMatches) {
          const formAttrs = sm[1];
          const fnName = sm[2];
          if (modalOptOut || optOutRe.test(formAttrs)) continue;
          const body = extractFunctionBody(source, fnName);
          if (!body) continue;
          if (!closeCallRe.test(body)) {
            issues.push(
              `${rel}:${modalLine} modal <form onSubmit={${fnName}}> does not close after submit (add close call on success, or mark with data-keep-open-on-submit="true" for rapid/batch entry)`
            );
          }
        }
      }
    }

    assert.match(read('src/components/DocumentNotesPanel.tsx'), /setNotice\(editingId[\s\S]*setIsSaving\(false\);/);
    assert.deepEqual(
      issues,
      [],
      `ModalFormCloseOnSubmitAudit found modal forms that stay open after submit:\n${issues.map(item => `  - ${item}`).join('\n')}`
    );
  }
};

ModalFormCloseOnSubmitAudit.test();

// Generalized audit #7: Action buttons must stay compact and proportional (no bulky py-3/3.5, rounded-2xl, px-6 py-2.5, glossy shadow-lg, or stretched py-2.5+ flex-1 CTAs unless marked data-hero-cta).
const extractJsxOpeningAttrs = (source: string, tagStart: number): string => {
  let i = tagStart;
  let braceDepth = 0;
  let quote: string | null = null;
  for (; i < source.length; i++) {
    const ch = source[i];
    if (quote) {
      if (ch === '\\') {
        i++;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch;
      continue;
    }
    if (ch === '{') {
      braceDepth++;
      continue;
    }
    if (ch === '}') {
      if (braceDepth > 0) braceDepth--;
      continue;
    }
    if (ch === '>' && braceDepth === 0) {
      return source.slice(tagStart, i);
    }
  }
  return source.slice(tagStart, Math.min(source.length, tagStart + 600));
};

const OversizedActionButtonAudit = {
  test() {
    const componentFiles = listComponentFiles(path.join(root, 'src/components'));
    const issues: string[] = [];

    for (const filePath of componentFiles) {
      const rel = path.relative(root, filePath).replace(/\\/g, '/');
      const source = fs.readFileSync(filePath, 'utf8');
      const btnRe = /<button\b/g;
      let match: RegExpExecArray | null;
      while ((match = btnRe.exec(source)) !== null) {
        const attrs = extractJsxOpeningAttrs(source, match.index + match[0].length);
        if (/data-hero-cta/.test(attrs)) continue;
        const classMatch = attrs.match(/\bclassName=\{\s*`([\s\S]*?)`\s*\}|\bclassName="([^"]*)"|\bclassName=\{\s*'([^']*)'\s*\}/);
        const rawClasses = classMatch ? (classMatch[1] ?? classMatch[2] ?? classMatch[3] ?? '') : '';
        const classes = rawClasses.replace(/\$\{[^}]*\}/g, ' ');
        if (!classes) continue;

        const isListRow = /\bw-full\b/.test(classes) && /\btext-(?:right|left|start)\b/.test(classes) && /\b(?:border-b|justify-between)\b/.test(classes);
        if (isListRow) continue;

        let reason = '';
        if (/\bpy-(?:3\.5|4|5)\b/.test(classes)) {
          reason = 'uses excessive vertical padding (py-3.5/4/5)';
        } else if (/\bpy-3\b/.test(classes) && /\b(?:px-(?:5|6|7|8|10)|rounded-2xl|text-(?:base|lg|xl)|bg-gradient-to-|bg-linear-to-|w-full|flex-1)\b/.test(classes)) {
          reason = 'combines tall py-3 with bulky width/radius/gradient/text utilities';
        } else if (/\bpy-2\.5\b/.test(classes) && /\btext-(?:sm|base|lg|xl)\b/.test(classes)) {
          reason = 'combines py-2.5 with oversized text-sm+ font sizing';
        } else if (/\bpx-(?:6|7|8|9|10)\b/.test(classes) && /\bpy-(?:2|2\.5|3)\b/.test(classes)) {
          reason = 'uses oversized px-6+ horizontal padding with py-2+';
        } else if (/\bpx-5\b/.test(classes) && /\bpy-(?:2|2\.5|3)\b/.test(classes) && /\btext-(?:sm|base|lg|xl)\b/.test(classes)) {
          reason = 'combines px-5 with text-sm+ font sizing';
        } else if (/\bpx-5\b/.test(classes) && /\bpy-2\.5\b/.test(classes) && /\b(?:shadow-(?:md|lg|xl)|bg-gradient-to-|bg-linear-to-|rounded-2xl)\b/.test(classes)) {
          reason = 'uses glossy/bulky px-5 py-2.5 with heavy shadow/gradient/rounded-2xl';
        } else if (/\bfont-(?:black|extrabold)\b/.test(classes) && /\b(?:px-(?:4|5|6)|py-(?:2\.5|3))\b/.test(classes) && /\b(?:bg-blue|bg-indigo|bg-emerald|bg-rose|bg-slate-900|bg-amber-500|bg-purple|bg-teal)\b/.test(classes)) {
          reason = 'uses heavy font-black/extrabold on a primary CTA button';
        } else if (/\bflex-1\b/.test(classes) && /\bpy-(?:2\.5|3|3\.5)\b/.test(classes) && /\b(?:bg-blue|bg-indigo|bg-emerald|bg-gradient|bg-linear|bg-slate-900|bg-rose-600)\b/.test(classes)) {
          reason = 'stretches a tall py-2.5+ primary CTA with flex-1';
        }

        if (reason) {
          const line = source.slice(0, match.index).split('\n').length;
          issues.push(`${rel}:${line} <button> ${reason}`);
        }
      }
    }

    const signatureCanvas = read('src/components/PhysicalSignatureCanvas.tsx');
    assert.match(signatureCanvas, /min-h-\[140px\]/);
    assert.match(signatureCanvas, /sm:min-h-\[168px\]/);
    assert.match(signatureCanvas, /habino-brand-button/);
    assert.doesNotMatch(signatureCanvas, /bg-gradient-to-r|min-h-\[220px\]/);

    const invoicesSrc = read('src/components/Invoices.tsx');
    assert.match(invoicesSrc, /id="create-invoice-btn"[\s\S]{0,120}/);
    assert.match(invoicesSrc, /px-3\.5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold/);

    assert.deepEqual(
      issues,
      [],
      `OversizedActionButtonAudit found bulky/oversized action buttons:\n${issues.map(item => `  - ${item}`).join('\n')}`
    );
  }
};

OversizedActionButtonAudit.test();

// Generalized audit #8: Table status/type cells must use clean plain semantic text (no cluttered background pill/highlight boxes).
const TableStatusHighlightAudit = {
  test() {
    const componentFiles = listComponentFiles(path.join(root, 'src/components'));
    const issues: string[] = [];

    for (const filePath of componentFiles) {
      const rel = path.relative(root, filePath).replace(/\\/g, '/');
      const source = fs.readFileSync(filePath, 'utf8');
      const tdRe = /<td\b[^>]*>([\s\S]*?)<\/td>/g;
      let tdMatch: RegExpExecArray | null;
      while ((tdMatch = tdRe.exec(source)) !== null) {
        const body = tdMatch[1];
        const spanRe = /<span\b/g;
        let spanMatch: RegExpExecArray | null;
        while ((spanMatch = spanRe.exec(body)) !== null) {
          const sattrs = extractJsxOpeningAttrs(body, spanMatch.index + spanMatch[0].length);
          if (/data-allow-pill/.test(sattrs)) continue;
          const scm = sattrs.match(/\bclassName=\{\s*`([\s\S]*?)`\s*\}|\bclassName="([^"]*)"|\bclassName=\{\s*'([^']*)'\s*\}/);
          const scls = scm ? (scm[1] ?? scm[2] ?? scm[3] ?? '') : '';
          const hasBg = /\bbg-(?:emerald|amber|blue|indigo|purple|rose|red|slate|gray|zinc|teal|cyan|orange|sky|violet|green|yellow)-(?:50|100|200)\b|\bbadgeBg\b/.test(scls);
          const hasPad = /\bpx-(?:1\.5|2|2\.5|3)\b/.test(scls) && /\bpy-(?:0\.5|1|1\.5)\b/.test(scls);
          const hasShape = /\brounded-(?:full|md|lg|xl)\b/.test(scls);
          if (hasBg && hasPad && hasShape) {
            const line = source.slice(0, tdMatch.index + spanMatch.index).split('\n').length;
            issues.push(`${rel}:${line} <td> renders a highlighted pill/badge <span> instead of plain semantic text`);
          }
        }
      }
    }

    assert.deepEqual(
      issues,
      [],
      `TableStatusHighlightAudit found cluttered pill/highlight badges in tables:\n${issues.map(item => `  - ${item}`).join('\n')}`
    );
  }
};

TableStatusHighlightAudit.test();

// Generalized audit #9: Opening any modal/dialog must lock both <html> and <body> scrolling so the underlying page scrollbar is hidden (including nested modals).
const ModalBackgroundScrollLockAudit = {
  test() {
    const portalSrc = read('src/components/common/ModalPortal.tsx');
    assert.match(portalSrc, /let\s+activeScrollLocks\s*=\s*0/);
    assert.match(portalSrc, /export\s+const\s+useModalScrollLock\s*=/);
    assert.match(portalSrc, /document\.documentElement\.style\.overflow\s*=\s*'hidden'/);
    assert.match(portalSrc, /document\.body\.style\.overflow\s*=\s*'hidden'/);
    assert.match(portalSrc, /document\.documentElement\.dataset\.modalScrollLocked\s*=\s*'true'/);
    assert.match(portalSrc, /document\.documentElement\.style\.overflow\s*=\s*previousHtmlOverflow/);
    assert.match(portalSrc, /document\.body\.style\.overflow\s*=\s*previousBodyOverflow/);
    assert.match(portalSrc, /useModalScrollLock\(true\)/);

    const cssSrc = read('src/index.css');
    assert.match(cssSrc, /@media\s+screen\s*\{[\s\S]*html\[data-modal-scroll-locked='true'\]/);
    assert.match(cssSrc, /html:has\(\[data-modal-portal='true'\]\)/);
    assert.match(cssSrc, /html:has\(\[role='dialog'\]\[aria-modal='true'\]\)/);
    const hasGlobalBackdropLock = /html:has\(\.fixed\.inset-0[\s\S]{0,220}overflow:\s*hidden/i.test(cssSrc);
    assert.ok(hasGlobalBackdropLock, 'src/index.css must lock html/body overflow when any dark fixed inset-0 modal backdrop is mounted');

    const invoicesSrc = read('src/components/Invoices.tsx');
    assert.match(invoicesSrc, /useModalScrollLock\(/);

    const confirmSrc = read('src/components/common/ConfirmDialog.tsx');
    assert.match(confirmSrc, /useModalScrollLock\(isOpen\)/);

    const componentFiles = listComponentFiles(path.join(root, 'src/components'));
    const allUiFiles = [...componentFiles, path.join(root, 'src/App.tsx')];
    const issues: string[] = [];

    for (const filePath of allUiFiles) {
      const rel = path.relative(root, filePath).replace(/\\/g, '/');
      const source = fs.readFileSync(filePath, 'utf8');

      // Check manual body-only scroll locks that omit document.documentElement
      if (/document\.body\.style\.overflow\s*=\s*(?:[^;\n]*'hidden')/.test(source)
        && !/document\.documentElement\.style\.overflow\s*=\s*(?:[^;\n]*'hidden')/.test(source)) {
        const line = source.slice(0, source.search(/document\.body\.style\.overflow\s*=/)).split('\n').length;
        issues.push(`${rel}:${line} locks document.body.style.overflow without locking document.documentElement.style.overflow`);
      }

      // Check unguarded raw fixed inset-0 dark modal backdrops when no global CSS backdrop rule exists
      if (!hasGlobalBackdropLock) {
        const hasGuard = /<ModalPortal\b|useModalScrollLock\b|document\.documentElement\.style\.overflow|data-no-scroll-lock/.test(source);
        if (!hasGuard) {
          const lines = source.split('\n');
          lines.forEach((lineText, idx) => {
            if (/fixed\s+inset-0/.test(lineText) && /bg-(?:slate-900|slate-950|black)\//.test(lineText) && !/ModalPortal/.test(lineText)) {
              issues.push(`${rel}:${idx + 1} renders a fixed inset-0 modal backdrop without ModalPortal or scroll lock`);
            }
          });
        }
      }
    }

    assert.deepEqual(
      issues,
      [],
      `ModalBackgroundScrollLockAudit found unguarded modal background scroll locks:\n${issues.map(item => `  - ${item}`).join('\n')}`
    );
  }
};

ModalBackgroundScrollLockAudit.test();

// Generalized audit #10: Fullscreen/maximized ModalPortals must declare an opaque/dark backdrop, zero padding when maximized, and no unconditional outer sm:p-* overriding p-0.
const FullscreenModalIsolationAudit = {
  test() {
    const componentFiles = listComponentFiles(path.join(root, 'src/components'));
    const issues: string[] = [];

    for (const filePath of componentFiles) {
      const rel = path.relative(root, filePath).replace(/\\/g, '/');
      const source = fs.readFileSync(filePath, 'utf8');
      const portalRe = /<ModalPortal\b/g;
      let match: RegExpExecArray | null;
      while ((match = portalRe.exec(source)) !== null) {
        const attrs = extractJsxOpeningAttrs(source, match.index + match[0].length);
        const classMatch = attrs.match(/\bclassName=\{\s*`([\s\S]*?)`\s*\}|\bclassName="([^"]*)"|\bclassName=\{\s*'([^']*)'\s*\}/);
        if (!classMatch) continue;
        const rawClass = classMatch[1] ?? classMatch[2] ?? classMatch[3] ?? '';
        const line = source.slice(0, match.index).split('\n').length;

        // 1. Custom className must include a backdrop or surface background so underlying page headers cannot bleed through
        if (!/\bbg-(?:slate-9|black|white|zinc-9|gray-9|neutral-9|\[var\(--)/.test(rawClass)) {
          issues.push(`${rel}:${line} <ModalPortal> overrides className without a backdrop/surface bg-* class`);
        }

        // 2. Unconditional static p-*/sm:p-* outside ${...} must not coexist with a conditional p-0 toggle
        const staticPart = rawClass.replace(/\$\{[\s\S]*?\}/g, ' ');
        const hasStaticPad = /(?:^|\s)(?:(?:sm|md|lg|xl):)?p-(?:[1-9]|0\.5|1\.5|2\.5)\b/.test(staticPart);
        const hasConditionalP0 = /\$\{[\s\S]*?\bp-0\b[\s\S]*?\}/.test(rawClass);
        if (hasStaticPad && hasConditionalP0) {
          issues.push(`${rel}:${line} <ModalPortal> has static padding outside ternary that can override p-0 in fullscreen mode`);
        }

        // 3. Static non-zero padding on ModalPortal must not wrap a fullscreen maximized container in the same file
        if (hasStaticPad && !hasConditionalP0 && /\b(?:isPreviewMaximized|isMaximized|isFullscreen|isInvoiceModalMaximized)\b/.test(source)) {
          issues.push(`${rel}:${line} <ModalPortal> keeps static padding while component supports a fullscreen/maximized state`);
        }
      }
    }

    const invoicePreviewSrc = read('src/components/InvoicePreview.tsx');
    assert.match(invoicePreviewSrc, /portalId="habino-invoice-preview-modal-portal"[\s\S]{0,220}isPreviewMaximized\s*\?\s*'p-0 bg-\[var\(--habino-surface\)\]'/);
    assert.match(invoicePreviewSrc, /isPreviewMaximized\s*\?\s*'h-full max-h-none'/);

    const clientStatementSrc = read('src/components/ClientStatementModal.tsx');
    assert.match(clientStatementSrc, /isMaximized\s*\?\s*'overflow-hidden p-0 bg-white'\s*:\s*'overflow-y-auto p-4 sm:p-6 bg-slate-900\/60 backdrop-blur-xs'/);

    assert.deepEqual(
      issues,
      [],
      `FullscreenModalIsolationAudit found fullscreen/portal isolation issues:\n${issues.map(item => `  - ${item}`).join('\n')}`
    );
  }
};

FullscreenModalIsolationAudit.test();

const skeletonUiSrc = read('src/components/common/SkeletonUI.tsx');
assert.match(skeletonUiSrc, /overflow-x-auto rounded-xl border border-\[var\(--habino-border\)\]/);
assert.match(skeletonUiSrc, /embedded\?: boolean/);
assert.match(skeletonUiSrc, /<TableSkeleton rows=\{4\} columns=\{4\} className="p-2" embedded \/>/);

assert.match(privacyAndLockSource, /lockPinMatched/);
assert.match(privacyAndLockSource, /unlockEmergencyLockRef/);
assert.match(privacyAndLockSource, /lockPinInputRef/);
assert.match(privacyAndLockSource, /پین را فراموش کرده‌ام/);

assert.match(userProfile, /lastAutoMfaAttemptRef/);
assert.doesNotMatch(userProfile, /dark:bg-\[#122329\]|bg-blue-600|bg-emerald-600|style=\{\{ width:/);

assert.match(emergencyPin, /currentPinVerified/);
assert.doesNotMatch(emergencyPin, /dark:bg-\[#122329\]|bg-emerald-600/);

const serverSrc = read('server.ts');
assert.match(serverSrc, /authenticatePersonalPreferencesRequest\(req, res, \{ allowReadOnly: true \}\)/);
assert.match(serverSrc, /const resolveAvatarSignedUrl = async/);
assert.match(serverSrc, /const ensureUserAvatarsBucket = async/);
assert.match(serverSrc, /const resolvedAvatarUrl = await resolveAvatarSignedUrl\(serviceClient, profile\.avatar_url\)/);
assert.match(serverSrc, /\.update\(\{ avatar_url: objectPath, updated_at: new Date\(\)\.toISOString\(\) \}\)[\s\S]{0,120}\.select\('id'\)\s*\.maybeSingle\(\)/);
assert.match(userProfile, /patchCurrentUser\(\{ avatarUrl: data\.avatarUrl \}\)/);
assert.match(loginModal, /patchCurrentUser\(\{ avatarUrl: data\.avatarUrl \}\)/);
const avatarMigrationSrc = read('supabase/migrations/20270104_ensure_user_avatars_bucket.sql');
assert.match(avatarMigrationSrc, /'user-avatars'/);
assert.match(avatarMigrationSrc, /file_size_limit/);
assert.match(avatarMigrationSrc, /allowed_mime_types/);

console.log('UI, BankLogoRegression.test, ExpenseChartRegression.test, FormPriceLabelAudit.test, IsolatedPaperContrastAudit.test, TableDescriptionWidthAudit.test, FloatingDropdownAutoCloseAudit.test, ExportIntegrityAudit.test, ModalFormCloseOnSubmitAudit.test, OversizedActionButtonAudit.test, TableStatusHighlightAudit.test, ModalBackgroundScrollLockAudit.test, and FullscreenModalIsolationAudit.test passed.');
