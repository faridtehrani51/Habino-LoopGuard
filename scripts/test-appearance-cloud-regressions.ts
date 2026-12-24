import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { normalizeCompanySettingsRow } from '../src/lib/companySettingsMapper';

const root = process.cwd();
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');

const directSettings = normalizeCompanySettingsRow({
  logo_url: 'https://cdn.example/logo.png',
  stamp_url: 'https://cdn.example/stamp.png',
  signature_url: 'https://cdn.example/signature.png',
  default_template: 'compact',
  default_invoice_design: { primaryColor: '#123456' },
  theme_preset: 'royal-navy',
  theme_mode: 'dark',
  metadata: {
    logoUrl: 'stale-logo',
    defaultInvoiceDesign: { primaryColor: '#ffffff' },
    themePreset: 'midnight-amber'
  }
});
assert.equal(directSettings.logoUrl, 'https://cdn.example/logo.png');
assert.equal(directSettings.stampUrl, 'https://cdn.example/stamp.png');
assert.equal(directSettings.signatureUrl, 'https://cdn.example/signature.png');
assert.equal(directSettings.defaultInvoiceTemplate, 'compact');
assert.deepEqual(directSettings.defaultInvoiceDesign, { primaryColor: '#123456' });
assert.equal(directSettings.themePreset, 'royal-navy');
assert.equal(directSettings.themeMode, 'dark');

const metadataSettings = normalizeCompanySettingsRow({
  metadata: JSON.stringify({
    logoUrl: 'metadata-logo',
    stampUrl: 'metadata-stamp',
    signatureUrl: 'metadata-signature',
    defaultInvoiceTemplate: 'professional',
    defaultInvoiceDesign: { primaryColor: '#abcdef' },
    themePreset: 'turquoise-gold',
    themeMode: 'light'
  })
});
assert.equal(metadataSettings.logoUrl, 'metadata-logo');
assert.equal(metadataSettings.stampUrl, 'metadata-stamp');
assert.equal(metadataSettings.signatureUrl, 'metadata-signature');
assert.deepEqual(metadataSettings.defaultInvoiceDesign, { primaryColor: '#abcdef' });
assert.equal(metadataSettings.themePreset, 'turquoise-gold');
assert.equal(metadataSettings.themeMode, 'light');

const app = read('src/App.tsx');
const admin = read('src/components/HabinoAdminPanel.tsx');
const welcome = read('src/components/TenantWorkflowWelcomeModal.tsx');
const settings = read('src/components/Settings.tsx');
const invoiceStudio = read('src/components/InvoiceSettingsModal.tsx');
const invoicePreview = read('src/components/InvoicePreview.tsx');
const styles = read('src/index.css');
const store = read('src/lib/store.tsx');
const syncEngine = read('src/lib/supabaseSyncEngine.ts');
const server = read('server.ts');
const migration = read('supabase/migrations/20261210_cloud_appearance_and_landing_config.sql');
const landingBuilder = read('src/components/admin/LandingSiteBuilder.tsx');
const tutorials = read('src/components/admin/TutorialsTab.tsx');
const brandLogo = read('src/components/common/HabinoBrandLogo.tsx');

const themedLogoAssets = [
  ['midnight-amber', 'day', 'amberOrangeDayLogo', 'APP_ICON_Orange Day.jpeg'],
  ['midnight-amber', 'night', 'amberOrangeNightLogo', 'APP_ICON_Amber orange night.jpeg'],
  ['turquoise-gold', 'day', 'turquoiseGoldDayLogo', 'APP_ICON_Golden turquoise day.jpeg'],
  ['turquoise-gold', 'night', 'turquoiseGoldNightLogo', 'AOO_ICON_Golden turquoise night.jpeg'],
  ['royal-navy', 'day', 'royalNavyDayLogo', 'APP_ICON_Surmeh_Day.jpeg'],
  ['royal-navy', 'night', 'royalNavyNightLogo', 'APP_ICON_Surmeh Bank Night.jpeg'],
  ['monochrome-slate', 'day', 'monochromeSlateDayLogo', 'APP_ICON_Minimal charcoal day.jpeg'],
  ['monochrome-slate', 'night', 'monochromeSlateNightLogo', 'APP_ICON_Minimal charcoal.jpeg']
] as const;

for (const [preset, mode, variable, filename] of themedLogoAssets) {
  assert.ok(fs.existsSync(path.join(root, 'src/assets/images', filename)), `Missing theme logo: ${filename}`);
  assert.match(brandLogo, new RegExp(`import ${variable} from '../../assets/images/${filename.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}'`));
  assert.match(brandLogo, new RegExp(`'${preset}': \\{[^}]*${mode}: ${variable}`));
}
assert.match(brandLogo, /data-theme-preset/);
assert.match(brandLogo, /habino-theme-change/);
assert.match(brandLogo, /habino-theme-preset-change/);

// BUG-APP-THEME-01: theme palette selection belongs in Settings, not the dashboard header.
assert.doesNotMatch(app, /انتخاب سریع پالت رنگ|THEME_PRESETS/);

// BUG-INVOICE-THEME-01: invoice preview, PDF, and print DOM must be outside global theme recoloring.
assert.match(invoicePreview, /data-invoice-isolated="true"/);
assert.match(invoicePreview, /design\.primaryColor \|\| design\.accentColor/);
assert.match(styles, /:not\(\[data-invoice-isolated="true"\] \*\)/);
assert.match(styles, /#printable-invoice\.paper-a4/);

// BUG-INVOICE-STUDIO-01: one full-viewport split studio and one action bar, with a real live invoice.
assert.match(invoiceStudio, /fixed inset-0/);
assert.match(invoiceStudio, /lg:grid-cols-\[minmax\(350px,0\.85fr\)_minmax\(0,1\.15fr\)\]/);
assert.match(invoiceStudio, /aria-label="تنظیمات فاکتور"/);
assert.match(invoiceStudio, /aria-label="پیش‌نمایش زنده فاکتور"/);
assert.match(invoiceStudio, /onPrintReady={registerSamplePrinter}/);
assert.match(invoiceStudio, /logoUrl|stampUrl|signatureUrl/);
assert.doesNotMatch(invoiceStudio, /activeTab|پیش‌نمایش زنده قالب انتخاب شده|مشاهده زنده این قالب|Footer Actions/);
assert.match(invoicePreview, /isInline \? 'h-full max-h-full'/);

// BUG-DASHBOARD-SCROLL-01: desktop scrolling stays with the browser; mobile drawers remain scrollable.
assert.doesNotMatch(app, /lg:h-screen|lg:overflow-hidden|<main[^>]*overflow-y-auto/);
assert.match(app, /lg:overflow-visible/);
assert.doesNotMatch(admin, /lg:h-screen|lg:overflow-hidden|<main[^>]*overflow-y-auto/);
assert.match(admin, /lg:overflow-visible/);

// BUG-ADMIN-APPEARANCE-01: readable welcome copy and a real light/dark admin theme.
assert.doesNotMatch(welcome, /bg-slate-900|bg-slate-800\/40|text-slate-300|text-amber-200|text-indigo-300|bg-emerald-950\/30/);
assert.match(welcome, /var\(--habino-(?:surface|canvas|ink|ink-muted|border|accent)[^)]*\)/);
assert.match(admin, /document\.documentElement\.classList\.toggle\('dark'/);
assert.match(admin, /habino-admin-theme/);
assert.match(landingBuilder, /var\(--habino-(?:surface|canvas|ink|accent)/);
assert.match(tutorials, /var\(--habino-(?:surface|canvas|ink|accent)/);
assert.doesNotMatch(`${admin}\n${landingBuilder}\n${tutorials}`, /bg-slate-900|text-slate-300|text-amber-200|text-indigo-300/);

// BUG-CLOUD-APPEARANCE-01: full company appearance fields round-trip and save feedback reflects cloud status.
assert.match(syncEngine, /normalizeCompanySettingsRow\(settingsRows\[0\]\)/);
assert.match(server, /fetchPaginatedSupabaseTable\(ctx\.cleanUrl, ctx\.serviceKey, 'company_settings', tenantId\)/);
assert.match(server, /settingsRows: settingsRes\.rows \|\| \[\]/);
assert.match(server, /stampUrl: settings\.stampUrl/);
assert.match(server, /signatureUrl: settings\.signatureUrl/);
assert.match(server, /theme_preset: settings\.themePreset/);
assert.match(settings, /result\.savedInCloud/);
assert.match(settings, /ذخیره در پایگاه داده ابری و حافظه محلی انجام شد/);
assert.match(store, /enqueueOnFailure: !isConsentUpdate/);
assert.match(migration, /ADD COLUMN IF NOT EXISTS default_invoice_design JSONB/i);
assert.match(migration, /ADD COLUMN IF NOT EXISTS logo_url TEXT/i);
assert.match(migration, /ADD COLUMN IF NOT EXISTS stamp_url TEXT/i);
assert.match(migration, /ADD COLUMN IF NOT EXISTS signature_url TEXT/i);
assert.match(migration, /ADD COLUMN IF NOT EXISTS theme_preset TEXT/i);
assert.match(migration, /CREATE TABLE IF NOT EXISTS public\.platform_landing_config/i);
assert.match(migration, /CREATE POLICY platform_landing_config_public_read/i);
assert.match(migration, /CREATE POLICY platform_landing_config_founder_update/i);
assert.match(server, /from\('platform_landing_config'\)/);

console.log('Appearance, invoice isolation/studio, dashboard scroll, admin theme, and cloud pull regressions passed.');
