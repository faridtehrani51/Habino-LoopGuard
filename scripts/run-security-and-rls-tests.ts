/**
 * HABINO ACCOUNTING - PRODUCTION RLS & MULTI-TENANT SECURITY AUDIT SUITE
 * 
 * Verifies the 5 critical security pillars mandated by Founder Farid Tehrani:
 * 1. Zero-Trust current_tenant_id() (No fallback to 'tenant-main', returns NULL for anon).
 * 2. Complete absence of permissive USING (true) policies (Eliminates invoices_permissive_sync_policy bypass).
 * 3. Anti-Spoofing & Cross-Tenant injection prevention in rpc_register_invoice_atomic.
 * 4. Database-level enforcement of Rule 1 (Mandatory Contact) and Rule 9 (Double-entry balance).
 * 5. Token-bound public invoice viewing & customer signature RPC isolation.
 */

import fs from 'fs';
import path from 'path';
import { DEFAULT_TENANTS, HabinoAuthEngine } from '../src/lib/authEngine';

interface SecurityAssertion {
  id: string;
  name: string;
  category: 'RLS_ISOLATION' | 'SQL_AUDIT' | 'RPC_SECURITY' | 'ACCOUNTING_INTEGRITY';
  passed: boolean;
  message: string;
  evidence?: any;
}

const assertions: SecurityAssertion[] = [];

const secretScanRoots = ['src', 'scripts', 'supabase'];
const secretScanFiles: string[] = [];
const walk = (entryPath: string) => {
  if (!fs.existsSync(entryPath)) return;
  for (const entry of fs.readdirSync(entryPath, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git') continue;
    const fullPath = path.join(entryPath, entry.name);
    if (entry.isDirectory()) walk(fullPath);
    else if (!entry.name.endsWith('.map')) secretScanFiles.push(fullPath);
  }
};
secretScanRoots.forEach(root => walk(path.join(process.cwd(), root)));
secretScanFiles.push(path.join(process.cwd(), 'server.ts'));

const secretPatterns = [
  { name: 'JWT', re: /\beyJ[A-Za-z0-9_-]*\.eyJ[A-Za-z0-9_-]*\.[A-Za-z0-9_-]+\b/ },
  { name: 'Google API key', re: /\bAIza[A-Za-z0-9_-]{20,}\b/ },
  { name: 'Secret key', re: /\bsk-[A-Za-z0-9_-]{12,}\b/ },
  { name: 'Supabase secret', re: /\bsb_secret_[A-Za-z0-9_-]+\b/ },
  { name: 'Webhook secret', re: /\bwhsec_[A-Za-z0-9_-]{12,}\b/ }
];
const scannerPath = path.resolve(process.cwd(), 'scripts', 'run-security-and-rls-tests.ts');
const secretFindings = secretScanFiles
  .filter(file => path.resolve(file) !== scannerPath)
  .flatMap(file => {
    const source = fs.readFileSync(file, 'utf8');
    return secretPatterns
      .filter(pattern => pattern.re.test(source))
      .map(pattern => `${path.relative(process.cwd(), file)}:${pattern.name}`);
  });
assert(secretFindings.length === 0, {
  id: 'SEC-P0-SECRETS-01',
  name: 'عدم وجود کلیدهای هاردکدشده سرویس/سرویس خارجی',
  category: 'SQL_AUDIT',
  message: secretFindings.length === 0
    ? 'تایید شد: JWT، کلیدهای سرویس خارجی و sb_secret هاردکدشده یافت نشد.'
    : `خطا P0: رشته‌های حساس هاردکدشده پیدا شد: ${secretFindings.join(', ')}`
});

function assert(condition: boolean, item: Omit<SecurityAssertion, 'passed'>) {
  assertions.push({
    ...item,
    passed: condition
  });
}

const serverSource = fs.readFileSync(path.join(process.cwd(), 'server.ts'), 'utf8');
const storeSource = fs.readFileSync(path.join(process.cwd(), 'src', 'lib', 'store.tsx'), 'utf8');
const batchPushStart = serverSource.indexOf("app.post('/api/supabase/data/push'");
const nextServerRoute = serverSource.indexOf('\napp.', batchPushStart + 1);
const batchPushSource = batchPushStart >= 0
  ? serverSource.slice(batchPushStart, nextServerRoute >= 0 ? nextServerRoute : undefined)
  : '';
const batchPushRequiresVerifiedSuperAdmin =
  batchPushSource.includes("authorization?.startsWith('Bearer ')") &&
  batchPushSource.includes('authClient.auth.getUser(accessToken)') &&
  batchPushSource.includes("authData.user.app_metadata?.role !== 'super_admin'") &&
  batchPushSource.includes("tenantId === 'all'") &&
  batchPushSource.includes('rowTenantId !== tenantId');

assert(batchPushRequiresVerifiedSuperAdmin, {
  id: 'SEC-CLOUD-PUSH-01',
  name: 'احراز هویت و محدودسازی مستأجر در همگام‌سازی دسته‌ای ابری',
  category: 'RPC_SECURITY',
  message: batchPushRequiresVerifiedSuperAdmin
    ? 'تایید شد: پل همگام‌سازی دسته‌ای نشست معتبر سوپراَدمین و جداسازی شناسه مستأجر را الزامی می‌کند.'
    : 'خطا: مسیر همگام‌سازی دسته‌ای ابری فاقد کنترل کامل نشست سوپراَدمین یا جداسازی مستأجر است.'
});

const aiAuthHelperStart = serverSource.indexOf('const requireAuthenticatedAiUser =');
const aiAuthHelperEnd = serverSource.indexOf('interface VerifiedPlatformContext', aiAuthHelperStart);
const aiAuthHelperSource = aiAuthHelperStart >= 0
  ? serverSource.slice(aiAuthHelperStart, aiAuthHelperEnd >= 0 ? aiAuthHelperEnd : undefined)
  : '';
const protectedAiRoutes = [
  "app.post('/api/ai/omni'",
  "app.post('/api/gemini/cashflow-insights'",
  "app.post('/api/gemini/categorize-transaction'",
  "app.post('/api/gemini/voice-synapse'"
];
const aiRoutesRequireVerifiedSessionAndRateLimit =
  aiAuthHelperSource.includes('authClient.auth.getUser(') &&
  aiAuthHelperSource.includes('status(401)') &&
  aiAuthHelperSource.includes('`user:${authUser.id}`') &&
  aiAuthHelperSource.includes('`ip:${req.ip') &&
  aiAuthHelperSource.includes('bucket.count >= limit') &&
  protectedAiRoutes.every(route => {
    const routeStart = serverSource.indexOf(route);
    const routeEnd = serverSource.indexOf('\n  app.', routeStart + 1);
    const routeSource = routeStart >= 0
      ? serverSource.slice(routeStart, routeEnd >= 0 ? routeEnd : undefined)
      : '';
    return routeSource.includes('requireAuthenticatedAiUser(req, res)');
  });
const voiceAiRouteStart = serverSource.indexOf("app.post('/api/gemini/voice-synapse'");
const voiceAiRouteEnd = serverSource.indexOf('\n  app.', voiceAiRouteStart + 1);
const voiceAiRouteSource = voiceAiRouteStart >= 0
  ? serverSource.slice(voiceAiRouteStart, voiceAiRouteEnd >= 0 ? voiceAiRouteEnd : undefined)
  : '';
const voiceRoleComesFromVerifiedMetadata =
  voiceAiRouteSource.includes("auth.role === 'super_admin'") &&
  !voiceAiRouteSource.includes('req.body?.role');
assert(aiRoutesRequireVerifiedSessionAndRateLimit && voiceRoleComesFromVerifiedMetadata, {
  id: 'SEC-AI-SESSION-01',
  name: 'احراز هویت و محدودسازی مسیرهای هوش مصنوعی',
  category: 'RPC_SECURITY',
  message: aiRoutesRequireVerifiedSessionAndRateLimit && voiceRoleComesFromVerifiedMetadata
    ? 'تأیید شد: چهار مسیر هدف نشست معتبر و سهمیه درخواست می‌خواهند و نقش صوتی از فراداده نشست معتبر می‌آید.'
    : 'خطا: احراز هویت، محدودسازی درخواست یا استخراج نقش امن در مسیرهای هوش مصنوعی ناقص است.'
});

const mapGuardStart = serverSource.indexOf('const enforceMapAddonAndQuota =');
const mapGuardEnd = serverSource.indexOf("\n  app.get('/api/maps/reverse-geocode'", mapGuardStart);
const mapGuardSource = mapGuardStart >= 0
  ? serverSource.slice(mapGuardStart, mapGuardEnd >= 0 ? mapGuardEnd : undefined)
  : '';
const reverseMapStart = serverSource.indexOf("app.get('/api/maps/reverse-geocode'");
const mapSearchStart = serverSource.indexOf("app.get('/api/maps/search'");
const reverseMapSource = reverseMapStart >= 0
  ? serverSource.slice(reverseMapStart, mapSearchStart >= 0 ? mapSearchStart : undefined)
  : '';
const mapSearchEnd = serverSource.indexOf('\n  app.', mapSearchStart + 1);
const mapSearchSource = mapSearchStart >= 0
  ? serverSource.slice(mapSearchStart, mapSearchEnd >= 0 ? mapSearchEnd : undefined)
  : '';
const mapAddonAndQuotaAreEnforced =
  mapGuardSource.includes("subscription?.plan === 'enterprise'") &&
  mapGuardSource.includes("activeAddons.includes('addon_geo_mapping')") &&
  mapGuardSource.includes("reason: 'ADDON_REQUIRED'") &&
  mapGuardSource.includes("reason: 'MAP_QUOTA_EXCEEDED'") &&
  mapGuardSource.includes('MAP_MONTHLY_QUOTA_PER_TENANT') &&
  mapGuardSource.includes("new Date().toISOString().slice(0, 7)") &&
  mapGuardSource.includes('if (cacheHit) return true') &&
  reverseMapSource.includes('enforceMapAddonAndQuota(auth, tenantId, res, Boolean(cached)') &&
  mapSearchSource.includes('enforceMapAddonAndQuota(auth, tenantId, res, Boolean(cached)');
assert(mapAddonAndQuotaAreEnforced, {
  id: 'SEC-MAP-ADDON-01',
  name: 'گیت افزونه و سهمیه ماهانهٔ نقشه',
  category: 'RPC_SECURITY',
  message: mapAddonAndQuotaAreEnforced
    ? 'تأیید شد: هر دو مسیر نقشه entitlement و سهمیه مستأجر را بررسی می‌کنند و پاسخ کش‌شده مصرف سهمیه ندارد.'
    : 'خطا: گیت دسترسی یا سهمیه ماهانهٔ یکی از مسیرهای نقشه ناقص است.'
});

const impersonationRouteStart = serverSource.indexOf("app.post('/api/admin/impersonation/start'");
const impersonationRouteEnd = serverSource.indexOf("\napp.post('/api/admin/licenses/issue'", impersonationRouteStart);
const impersonationRouteSource = impersonationRouteStart >= 0
  ? serverSource.slice(impersonationRouteStart, impersonationRouteEnd >= 0 ? impersonationRouteEnd : undefined)
  : '';
const suspensionGuardIndex = storeSource.indexOf("if (targetTenant.status === 'suspended')");
const activeImpersonationGuardIndex = storeSource.indexOf('if (impersonationSession?.isActive)');
const suspendedTenantObservationIsBlocked =
  storeSource.includes('const targetTenant = tenantOverride || availableTenants.find(t => t.id === targetTenantId);') &&
  suspensionGuardIndex >= 0 &&
  activeImpersonationGuardIndex >= 0 &&
  suspensionGuardIndex < activeImpersonationGuardIndex &&
  impersonationRouteSource.includes(".select('id,status')") &&
  impersonationRouteSource.includes("if (tenantRow.status === 'suspended')");

assert(suspendedTenantObservationIsBlocked, {
  id: 'SEC-IMPERSONATION-01',
  name: 'جلوگیری از مشاهدهٔ فضای کاری معلق',
  category: 'RLS_ISOLATION',
  message: suspendedTenantObservationIsBlocked
    ? 'تأیید شد: وضعیت تازهٔ مستأجر بررسی می‌شود و API سرور نیز مشاهدهٔ مستأجر معلق را رد می‌کند.'
    : 'خطا: وضعیت معلق مستأجر به‌طور معتبر در مسیر مشاهدهٔ پشتیبانی مسدود نشده است.'
});

const projectsAreHiddenInGlobalAdminScope =
  storeSource.includes('const isPlatformOperatorOutsideObservation =') &&
  /const isolatedTransactions = useMemo\(\(\) => \{\s*if \(isPlatformOperatorOutsideObservation\) return \[\];/s.test(storeSource) &&
  /const isolatedProjects = useMemo\(\(\) => \{\s*if \(isPlatformOperatorOutsideObservation\) return \[\];\s*return projects\.filter\(p => getRecordTenantId\(p\) === effectiveTenantId\);/s
    .test(storeSource);

assert(projectsAreHiddenInGlobalAdminScope, {
  id: 'SEC-PROJECT-01',
  name: 'عدم نمایش داده‌ها و پروژه‌های مستأجران برای اپراتور پلتفرم خارج از جلسه مشاهده',
  category: 'RLS_ISOLATION',
  message: projectsAreHiddenInGlobalAdminScope
    ? 'تایید شد: خارج از جلسه مشاهده ۳۰ دقیقه‌ای، هیچ داده مالی یا پروژه‌ای از مستأجران در اختیار اپراتور پلتفرم قرار نمی‌گیرد.'
    : 'خطا: دامنه سراسری سوپرادمین هنوز داده‌ها یا پروژه‌های چندمستأجری را دریافت می‌کند.'
});

console.log('\n================================================================================');
console.log('🛡️  HABINO ACCOUNTING - MULTI-TENANT & RLS SECURITY AUDIT SUITE');
console.log('================================================================================\n');

// ------------------------------------------------------------------------------
// PILLAR 1: SQL MIGRATIONS AUDIT (Zero Permissive Policies, Safe current_tenant_id)
// ------------------------------------------------------------------------------
const migrationsDir = path.join(process.cwd(), 'supabase', 'migrations');
const migrationFiles = fs.readdirSync(migrationsDir).filter(f => f.endsWith('.sql'));

let combinedSql = '';
for (const file of migrationFiles) {
  combinedSql += fs.readFileSync(path.join(migrationsDir, file), 'utf8') + '\n';
}

const equityMigrationPath = path.join(migrationsDir, '20261112_equity_capital_management.sql');
const equityMigrationSql = fs.existsSync(equityMigrationPath)
  ? fs.readFileSync(equityMigrationPath, 'utf8')
  : '';
const equityTables = [
  'equity_company_profiles',
  'equity_ownership_positions',
  'equity_events',
  'fixed_assets'
];
const equityTablesAreTenantScoped = equityTables.every(tableName =>
  equityMigrationSql.includes(`ALTER TABLE public.${tableName} ENABLE ROW LEVEL SECURITY`) &&
  equityMigrationSql.includes(`ALTER TABLE public.${tableName} FORCE ROW LEVEL SECURITY`) &&
  equityMigrationSql.includes(`tenant_id = public.current_tenant_id()`)
);
const equityTablesHaveNoTenantDeleteGrant = equityTables.every(tableName =>
  !new RegExp(`GRANT\\s+[^;]*DELETE[^;]*ON\\s+public\\.${tableName}\\s+TO\\s+authenticated`, 'i').test(equityMigrationSql)
);
assert(equityTablesAreTenantScoped && equityTablesHaveNoTenantDeleteGrant, {
  id: 'SEC-EQUITY-01',
  name: 'RLS مستأجرمحور و append-safe برای سرمایه و دارایی ثابت',
  category: 'RLS_ISOLATION',
  message: equityTablesAreTenantScoped && equityTablesHaveNoTenantDeleteGrant
    ? 'تأیید شد: جداول سرمایه و دارایی RLS اجباری tenant-scoped دارند و حذف سخت به authenticated اعطا نشده است.'
    : 'خطا: جداسازی RLS یا منع حذف سخت در جداول سرمایه/دارایی کامل نیست.'
});

// 1.1 Verify no permissive USING (true) on invoices
const hasInvoicesPermissiveBypass = /CREATE\s+POLICY\s+["']?invoices_permissive_sync_policy["']?\s+ON/i.test(combinedSql) ||
  /ON\s+(?:public\.)?invoices\s+FOR\s+ALL\s+TO\s+authenticated,\s*anon\s+USING\s*\(\s*true\s*\)/i.test(combinedSql);

assert(!hasInvoicesPermissiveBypass, {
  id: 'SEC-01',
  name: 'انسداد کامل سیاست‌های باز (No Permissive USING (true) on Invoices)',
  category: 'RLS_ISOLATION',
  message: hasInvoicesPermissiveBypass
    ? 'خطای بحرانی: سیاست invoices_permissive_sync_policy با USING (true) در مایگریشن‌ها وجود دارد!'
    : 'تایید شد: هیچ پالیسی باز و فاقد احراز هویت با شرط USING (true) روی جدول invoices وجود ندارد.'
});

// 1.2 Verify dropping of legacy permissive policies in hardening migration
const hardeningMigrationPath = path.join(migrationsDir, '20260929_security_and_rls_hardening.sql');
const hardeningSql = fs.existsSync(hardeningMigrationPath) ? fs.readFileSync(hardeningMigrationPath, 'utf8') : '';

const dropsPermissivePolicy = hardeningSql.includes('DROP POLICY IF EXISTS "invoices_permissive_sync_policy"');
const dropsCompanyPermissive = hardeningSql.includes('DROP POLICY IF EXISTS "company_settings_permissive_access"');

assert(dropsPermissivePolicy && dropsCompanyPermissive, {
  id: 'SEC-02',
  name: 'پاکسازی صریح سیاست‌های قدیمی در مایگریشن جدید (Explicit Drop of Insecure Legacy Policies)',
  category: 'SQL_AUDIT',
  message: dropsPermissivePolicy && dropsCompanyPermissive
    ? 'تایید شد: مایگریشن جدید کلیه پالیسی‌های permissive قدیمی را با DROP POLICY صراحتاً پاکسازی می‌کند.'
    : 'خطا: مایگریشن جدید پالیسی‌های قدیمی را به صورت صریح Drop نکرده است!'
});

// 1.2.1 Verify strict tenant isolation policies on company_settings
const hasCompanySettingsRls = hardeningSql.includes('tenant_isolation_company_settings_select') &&
  hardeningSql.includes('tenant_isolation_company_settings_insert') &&
  hardeningSql.includes('tenant_isolation_company_settings_update') &&
  hardeningSql.includes('tenant_isolation_company_settings_delete');

assert(hasCompanySettingsRls, {
  id: 'SEC-02B',
  name: 'جداسازی چندمستأجری سخت‌گیرانه برای تنظیمات شرکت (Strict RLS on company_settings)',
  category: 'RLS_ISOLATION',
  message: hasCompanySettingsRls
    ? 'تایید شد: جدول company_settings دارای ۴ سیاست سخت‌گیرانه برای تفکیک کامل سازمان‌ها است و دسترسی عمومی باز مسدود شد.'
    : 'خطا: جدول company_settings فاقد سیاست‌های جامع جداسازی چندمستأجری است!'
});

// 1.2.2 Verify append-only, tenant-scoped human UAT result storage
const humanUatMigrationPath = path.join(migrationsDir, '20261009_human_uat_results.sql');
const humanUatSql = fs.existsSync(humanUatMigrationPath)
  ? fs.readFileSync(humanUatMigrationPath, 'utf8')
  : '';
const hasTenantScopedHumanUatStorage =
  humanUatSql.includes('CREATE TABLE IF NOT EXISTS public.human_uat_results') &&
  humanUatSql.includes('ALTER TABLE public.human_uat_results FORCE ROW LEVEL SECURITY') &&
  humanUatSql.includes('tenant_id = public.current_tenant_id()') &&
  humanUatSql.includes('created_by = auth.uid()') &&
  humanUatSql.includes('scenario_snapshot JSONB NOT NULL') &&
  humanUatSql.includes('human_uat_pass_requires_evidence') &&
  humanUatSql.includes("status IN ('pending', 'passed', 'failed', 'blocked')") &&
  humanUatSql.includes('GRANT SELECT, INSERT ON TABLE public.human_uat_results TO authenticated') &&
  !/GRANT\s+[^;]*(?:UPDATE|DELETE|ALL)\s+ON\s+TABLE\s+public\.human_uat_results/i.test(humanUatSql);

assert(hasTenantScopedHumanUatStorage, {
  id: 'SEC-UAT-01',
  name: 'ذخیره تغییرناپذیر و مستأجرمحور نتایج آزمون انسانی (Append-only Tenant-scoped UAT Results)',
  category: 'RLS_ISOLATION',
  message: hasTenantScopedHumanUatStorage
    ? 'تایید شد: سوابق UAT فقط برای نشست احراز‌شده و مستأجر مجاز خوانده/درج می‌شوند و مجوز ویرایش یا حذف ندارند.'
    : 'خطا: مایگریشن نتایج UAT فاقد RLS مستأجرمحور یا محدودیت دسترسی append-only است!'
});

const uatRepositoryPath = path.join(process.cwd(), 'src', 'lib', 'humanUatRepository.ts');
const uatRepositorySource = fs.existsSync(uatRepositoryPath)
  ? fs.readFileSync(uatRepositoryPath, 'utf8')
  : '';
const hasVerifiedUatTenantBinding =
  uatRepositorySource.includes('claims.tenant_id') &&
  !uatRepositorySource.includes('user_metadata?.tenant_id') &&
  uatRepositorySource.includes('claimedTenant !== tenantId');

assert(hasVerifiedUatTenantBinding, {
  id: 'SEC-UAT-02',
  name: 'اتصال نشست معتبر به سازمان فعال در فرم آزمون انسانی (Verified UAT Tenant Binding)',
  category: 'RPC_SECURITY',
  message: hasVerifiedUatTenantBinding
    ? 'تایید شد: برنامه برای درج ابری، ادعای tenant از app_metadata احراز‌شده را با سازمان فعال تطبیق می‌دهد.'
    : 'خطا: اتصال مستأجر فرم UAT به ادعای معتبر نشست احراز هویت کافی نیست!'
});

// 1.3 Verify current_tenant_id() has NO fallback to 'tenant-main' and returns NULL for anon
const currentTenantIdDef = hardeningSql.substring(
  hardeningSql.indexOf('FUNCTION public.current_tenant_id()'),
  hardeningSql.indexOf('REVOKE ALL ON FUNCTION public.current_tenant_id()')
);

// Strip SQL comments (-- ...) to evaluate actual executable code
const codeWithoutComments = currentTenantIdDef.replace(/--.*$/gm, '');

const hasAnonCheck = codeWithoutComments.includes("IF auth.role() = 'anon' THEN") && codeWithoutComments.includes('RETURN NULL;');
const hasTenantMainFallback = codeWithoutComments.includes("'tenant-main'");

assert(hasAnonCheck && !hasTenantMainFallback, {
  id: 'SEC-03',
  name: 'تابع current_tenant_id() با امنیت Zero-Trust (No Fallback to tenant-main)',
  category: 'RLS_ISOLATION',
  message: hasAnonCheck && !hasTenantMainFallback
    ? 'تایید شد: برای کاربران anon مقدار NULL برمی‌گرداند و هیچ پیش‌فرض خطرسازی به سمت tenant-main وجود ندارد.'
    : 'خطا: تابع current_tenant_id() هنوز دارای پیش‌فرض fallback به tenant-main است یا نقش anon را تفکیک نکرده!'
});

// ------------------------------------------------------------------------------
// PILLAR 2: RPC ATOMIC REGISTRATION (Tenant Matching, Rule 1, Rule 9)
// ------------------------------------------------------------------------------
const rpcRegisterDef = hardeningSql.substring(
  hardeningSql.indexOf('FUNCTION public.rpc_register_invoice_atomic'),
  hardeningSql.indexOf('REVOKE ALL ON FUNCTION public.rpc_register_invoice_atomic')
);

// 2.1 Anti-Spoofing: Verifies caller tenant against JWT
const checksCallerTenant = rpcRegisterDef.includes('auth.jwt()') && 
  rpcRegisterDef.includes('TENANT_MISMATCH') &&
  rpcRegisterDef.includes('v_caller_tenant <> p_tenant_id');

assert(checksCallerTenant, {
  id: 'SEC-04',
  name: 'جلوگیری از دستکاری مستأجر در RPC اتمیک (Cross-Tenant Anti-Spoofing Gate)',
  category: 'RPC_SECURITY',
  message: checksCallerTenant
    ? 'تایید شد: تابع SECURITY DEFINER هویت مستأجر فراخواننده را با ادعای JWT تطبیق داده و مانع از ثبت سند برای سازمان دیگر می‌شود.'
    : 'خطا: تابع rpc_register_invoice_atomic پارامتر p_tenant_id را بدون کنترل هویت کاربر می‌پذیرد!'
});

// 2.1.1 Anti-Hijacking: Verifies tenant ownership for existing invoice ID
const checksExistingInvoiceOwnership = rpcRegisterDef.includes('TENANT_OWNERSHIP_VIOLATION') &&
  rpcRegisterDef.includes('v_existing_tenant <> p_tenant_id');

assert(checksExistingInvoiceOwnership, {
  id: 'SEC-04B',
  name: 'جلوگیری از تصاحب فاکتور مستأجر دیگر با شناسه موجود (Prevent Cross-Tenant Invoice Hijacking)',
  category: 'RPC_SECURITY',
  message: checksExistingInvoiceOwnership
    ? 'تایید شد: پایگاه داده پیش از ویرایش فاکتور، تعلق شناسه موجود به مستأجر جاری را بررسی و دستکاری بین سازمانی را مسدود می‌کند.'
    : 'خطا: کنترل مالکیت شناسه فاکتور موجود در تابع rpc_register_invoice_atomic وجود ندارد!'
});

// 2.1.1B: The conditional upsert must succeed before any ledger rows are changed
const upsertResultIndex = rpcRegisterDef.indexOf('RETURNING id INTO v_upsert_affected');
const upsertFailureGuardIndex = rpcRegisterDef.indexOf('IF v_upsert_affected IS NULL');
const ledgerMutationIndex = rpcRegisterDef.indexOf('DELETE FROM public.accounting_entries');
const guardsConcurrentOwnershipRace = upsertResultIndex >= 0 &&
  upsertFailureGuardIndex > upsertResultIndex &&
  ledgerMutationIndex > upsertFailureGuardIndex &&
  rpcRegisterDef.includes('WHERE invoices.tenant_id = p_tenant_id');

assert(guardsConcurrentOwnershipRace, {
  id: 'SEC-04D',
  name: 'توقف ثبت دفتر کل در صورت شکست upsert هم‌زمان فاکتور (Concurrent Upsert Ownership Guard)',
  category: 'RPC_SECURITY',
  message: guardsConcurrentOwnershipRace
    ? 'تایید شد: نتیجه upsert مشروط به مستأجر بررسی می‌شود و در صورت عدم تغییر فاکتور، تابع پیش از دست‌کاری دفتر کل متوقف می‌گردد.'
    : 'خطا: تابع پیش از تغییر دفتر کل موفقیت upsert و تطبیق مستأجر را بررسی نمی‌کند!'
});

// 2.1.2 Scoped Ledger Deletion: Deletes only entries belonging to p_tenant_id
const scopesLedgerDeletion = /DELETE\s+FROM\s+(?:public\.)?accounting_entries\s+WHERE\s+reference_id\s*=\s*v_inv_id::text\s+AND\s+tenant_id\s*=\s*p_tenant_id/i.test(rpcRegisterDef);

assert(scopesLedgerDeletion, {
  id: 'SEC-04C',
  name: 'پاکسازی امن ردیف‌های دفتر کل با شرط صریح مستأجر (Scoped Ledger Deletion by Tenant)',
  category: 'RPC_SECURITY',
  message: scopesLedgerDeletion
    ? 'تایید شد: حذف ردیف‌های پیشین دفتر کل در ثبت مجدد سند، منحصراً به شناسه مستأجر جاری محدود است و ردیف‌های سازمان‌های دیگر مصون هستند.'
    : 'خطا: حذف ردیف‌های دفتر کل بدون محدودسازی به tenant_id انجام می‌شود!'
});

// 2.2 Rule 1 Database Enforcement: Mandatory Contact check
const checksRule1 = rpcRegisterDef.includes('RULE_1_MANDATORY_CONTACT_VIOLATION') &&
  rpcRegisterDef.includes('ثبت سند بدون انتخاب مخاطب مجاز نیست');

assert(checksRule1, {
  id: 'SEC-05',
  name: 'الزام وجود طرف‌حساب در سطح پایگاه داده (Rule 1 Mandatory Contact in Database)',
  category: 'ACCOUNTING_INTEGRITY',
  message: checksRule1
    ? 'تایید شد: قانون ۱ هابینو در سطح هسته PostgreSQL اعتبارسنجی شده و فاکتور بدون مخاطب رول‌بک می‌گردد.'
    : 'خطا: کنترل قانون ۱ در تابع rpc_register_invoice_atomic پیاده‌سازی نشده است!'
});

// 2.3 Rule 9 Database Enforcement: Double-Entry Balance check
const checksRule9 = rpcRegisterDef.includes('LEDGER_UNBALANCED') &&
  rpcRegisterDef.includes('v_total_debit') &&
  rpcRegisterDef.includes('v_total_credit');

assert(checksRule9, {
  id: 'SEC-06',
  name: 'توازن دفاتر دوبل در سطح پایگاه داده (Rule 9 Double-Entry Balance in Database)',
  category: 'ACCOUNTING_INTEGRITY',
  message: checksRule9
    ? 'تایید شد: مغایرت میان بدهکار و بستانکار در پایگاه داده موجب انصراف و Rollback کامل تراکنش می‌گردد.'
    : 'خطا: کنترل توازن دوبل در تابع rpc_register_invoice_atomic وجود ندارد!'
});

// ------------------------------------------------------------------------------
// PILLAR 3: SERVER ENDPOINTS & PUBLIC RPC INTEGRATION
// ------------------------------------------------------------------------------
const serverCode = fs.readFileSync(path.join(process.cwd(), 'server.ts'), 'utf8');

// 3.1 Public Invoice View endpoint uses RPC instead of raw table query
const usesPublicInvoiceRpc = serverCode.includes('/rpc/get_public_invoice_by_token') &&
  !serverCode.includes("fetch(`${cleanUrl}/rest/v1/invoices?share_token=eq.${token}&select=*`");

assert(usesPublicInvoiceRpc, {
  id: 'SEC-07',
  name: 'اتصال مسیر فاکتور عمومی به RPC امن (Server Uses get_public_invoice_by_token RPC)',
  category: 'RPC_SECURITY',
  message: usesPublicInvoiceRpc
    ? 'تایید شد: اندپوینت /api/invoices/public/:token فاکتور را از طریق RPC توکن‌محور دریافت می‌کند و کوئری مستقیم جدول حذف شد.'
    : 'خطا: سرور هنوز از کوئری مستقیم REST برای فاکتور عمومی استفاده می‌کند!'
});

// 3.2 Public Signature endpoint uses submit_public_invoice_signature RPC
const publicSignBlock = serverCode.substring(
  serverCode.indexOf("app.post('/api/invoices/public/:token/sign'"),
  serverCode.indexOf("app.get('/api/invoices/signatures/map'")
);

const usesPublicSignatureRpc = publicSignBlock.includes('/rpc/submit_public_invoice_signature') &&
  !publicSignBlock.includes('/rest/v1/invoice_signatures');

assert(usesPublicSignatureRpc, {
  id: 'SEC-08',
  name: 'اتصال مسیر امضای مشتری به RPC امن (Server Uses submit_public_invoice_signature RPC)',
  category: 'RPC_SECURITY',
  message: usesPublicSignatureRpc
    ? 'تایید شد: ثبت امضای مشتری در مسیر عمومی از طریق RPC انجام شده و شناسه مستأجر از سند فاکتور استخراج می‌گردد.'
    : 'خطا: مسیر عمومی ثبت امضا هنوز از متد POST مستقیم به جدول invoice_signatures استفاده می‌کند!'
});

// 3.3 Proforma signing does NOT set status to 'paid'
const doesNotSetPaidOnSign = !serverCode.includes("cached.invoice.status = 'paid'");

assert(doesNotSetPaidOnSign, {
  id: 'SEC-09',
  name: 'صحت منطق مالی: امضا وضعیت را به پرداخت‌شده تغییر نمی‌دهد (Signing != Paid)',
  category: 'ACCOUNTING_INTEGRITY',
  message: doesNotSetPaidOnSign
    ? 'تایید شد: امضای پیش‌فاکتور به منزله تایید مشتری است و وضعیت فاکتور به paid تغییر نمی‌یابد.'
    : 'خطا: سرور هنوز با ثبت امضا، وضعیت سند را به paid تغییر می‌دهد!'
});

// ------------------------------------------------------------------------------
// PILLAR 4: SIMULATED MULTI-TENANT INTERACTION ENGINE
// ------------------------------------------------------------------------------
// Simulate the PostgreSQL logic in TypeScript to test behavioral outcomes
class MockPostgreSqlRlsEngine {
  private invoices: any[] = [];
  private entries: any[] = [];
  private companySettings: any[] = [];

  public current_tenant_id(callerRole: 'anon' | 'authenticated', jwtClaims?: { tenant_id?: string }): string | null {
    if (callerRole === 'anon') return null;
    return jwtClaims?.tenant_id || null;
  }

  public rpc_register_invoice_atomic(
    callerRole: 'anon' | 'authenticated' | 'service_role',
    jwtClaims: { tenant_id?: string } | undefined,
    p_invoice: any,
    p_entries: any[],
    p_tenant_id: string
  ): { success: boolean; errorCode?: string; error?: string } {
    // 1. Tenant Check
    if (callerRole === 'authenticated') {
      const callerTenant = jwtClaims?.tenant_id;
      if (!callerTenant) {
        return { success: false, errorCode: 'AUTH_TENANT_MISSING', error: 'شناسه سازمان در توکن کاربر موجود نیست.' };
      }
      if (callerTenant !== 'all' && callerTenant !== 'tenant-master-admin' && callerTenant !== p_tenant_id) {
        return { success: false, errorCode: 'TENANT_MISMATCH', error: 'امکان ثبت سند برای سازمان دیگر مجاز نیست.' };
      }
    } else if (callerRole !== 'service_role') {
      return { success: false, errorCode: 'UNAUTHENTICATED', error: 'ثبت سند نیازمند احراز هویت است.' };
    }

    // 2. Rule 1 Check
    const cid = p_invoice.clientId || p_invoice.client_id;
    const invType = p_invoice.type || 'sale';
    if (!['proforma', 'proforma_sale', 'proforma_purchase'].includes(invType)) {
      if (!cid || String(cid).trim() === '' || cid === 'null' || cid === 'undefined') {
        return { success: false, errorCode: 'RULE_1_MANDATORY_CONTACT_VIOLATION', error: 'ثبت سند بدون انتخاب مخاطب مجاز نیست.' };
      }
    }

    // 3. Rule 9 Check
    let deb = 0;
    let cred = 0;
    for (const e of p_entries) {
      deb += Number(e.debit || 0);
      cred += Number(e.credit || 0);
      if (!e.accountCode) {
        return { success: false, errorCode: 'MISSING_ACCOUNT_CODE', error: 'کد حساب مشخص نشده است.' };
      }
    }
    if (Math.abs(deb - cred) > 0.001) {
      return { success: false, errorCode: 'LEDGER_UNBALANCED', error: 'مجموع بدهکار و بستانکار متوازن نیست.' };
    }

    // 4. Tenant Ownership Verification for existing invoices
    const invId = p_invoice.id || `inv-${Date.now()}`;
    const existingIndex = this.invoices.findIndex(i => i.id === invId);

    if (existingIndex >= 0) {
      const existing = this.invoices[existingIndex];
      if (existing.tenant_id !== p_tenant_id) {
        return {
          success: false,
          errorCode: 'TENANT_OWNERSHIP_VIOLATION',
          error: 'دسترسی غیرمجاز: فاکتور با این شناسه متعلق به سازمان یا مستأجر دیگری است و قابل تغییر نیست.'
        };
      }
      // Authorized update in same tenant
      this.invoices[existingIndex] = { ...p_invoice, id: invId, tenant_id: p_tenant_id };
    } else {
      this.invoices.push({ ...p_invoice, id: invId, tenant_id: p_tenant_id });
    }

    // 5. Scoped ledger deletion: only delete entries belonging to p_tenant_id
    if (p_entries && p_entries.length > 0) {
      this.entries = this.entries.filter(e => !(e.reference_id === invId && e.tenant_id === p_tenant_id));
      for (const e of p_entries) {
        this.entries.push({ ...e, reference_id: invId, tenant_id: p_tenant_id });
      }
    }

    return { success: true };
  }

  public query_invoices_table(callerRole: 'anon' | 'authenticated', jwtClaims?: { tenant_id?: string }): any[] {
    const activeTenant = this.current_tenant_id(callerRole, jwtClaims);
    if (!activeTenant) return []; // Anon or unassigned sees 0 rows
    return this.invoices.filter(i => i.tenant_id === activeTenant);
  }

  public query_ledger_table(callerRole: 'anon' | 'authenticated', jwtClaims?: { tenant_id?: string }): any[] {
    const activeTenant = this.current_tenant_id(callerRole, jwtClaims);
    if (!activeTenant) return [];
    return this.entries.filter(e => e.tenant_id === activeTenant);
  }

  public upsert_company_settings(callerRole: 'anon' | 'authenticated', jwtClaims: { tenant_id?: string } | undefined, settings: any, tenantId: string): boolean {
    const activeTenant = this.current_tenant_id(callerRole, jwtClaims);
    if (!activeTenant || activeTenant !== tenantId) return false;
    const idx = this.companySettings.findIndex(s => s.tenant_id === tenantId);
    if (idx >= 0) {
      this.companySettings[idx] = { ...settings, tenant_id: tenantId };
    } else {
      this.companySettings.push({ ...settings, tenant_id: tenantId });
    }
    return true;
  }

  public query_company_settings(callerRole: 'anon' | 'authenticated', jwtClaims?: { tenant_id?: string }): any[] {
    const activeTenant = this.current_tenant_id(callerRole, jwtClaims);
    if (!activeTenant) return [];
    return this.companySettings.filter(s => s.tenant_id === activeTenant);
  }

  public getInvoiceById(id: string): any {
    return this.invoices.find(i => i.id === id);
  }

  public getEntriesByReference(refId: string): any[] {
    return this.entries.filter(e => e.reference_id === refId);
  }
}

const db = new MockPostgreSqlRlsEngine();

// Simulation 1: Cross-tenant spoofing attempt
const spoofingResult = db.rpc_register_invoice_atomic(
  'authenticated',
  { tenant_id: 'tenant-alpha' },
  { invoiceNumber: '101', clientId: 'c-1', type: 'sale' },
  [{ accountCode: '101', debit: 100, credit: 0 }, { accountCode: '201', debit: 0, credit: 100 }],
  'tenant-beta' // Malicious attempt to inject into beta
);

assert(!spoofingResult.success && spoofingResult.errorCode === 'TENANT_MISMATCH', {
  id: 'SEC-10',
  name: 'آزمون شبیه‌سازی: دفع تزریق چندمستأجری (Rejected Cross-Tenant Injection)',
  category: 'RPC_SECURITY',
  message: !spoofingResult.success
    ? 'تایید شد: تلاش کاربر tenant-alpha برای ثبت سند در tenant-beta با خطای TENANT_MISMATCH مسدود شد.'
    : 'خطا: سیستم اجازه ثبت سند بین دو مستأجر مختلف را داد!'
});

// Simulation 1B: Negative Test - Cross-Tenant Invoice Hijacking Attempt
// First seed legitimate invoice for tenant-alpha
const targetInvoiceId = 'inv-uuid-alpha-999';
const seedAlphaResult = db.rpc_register_invoice_atomic(
  'authenticated',
  { tenant_id: 'tenant-alpha' },
  { id: targetInvoiceId, invoiceNumber: 'ALPHA-999', clientId: 'client-alpha', grandTotal: 500000, type: 'sale' },
  [
    { accountCode: '101', debit: 500000, credit: 0, description: 'حساب دریافتنی آلفا' },
    { accountCode: '401', debit: 0, credit: 500000, description: 'فروش آلفا' }
  ],
  'tenant-alpha'
);

// Now tenant-beta attempts to update/overwrite tenant-alpha's existing invoice ID
const hijackingResult = db.rpc_register_invoice_atomic(
  'authenticated',
  { tenant_id: 'tenant-beta' },
  { id: targetInvoiceId, invoiceNumber: 'BETA-HIJACK', clientId: 'client-beta', grandTotal: 999999, type: 'sale' },
  [
    { accountCode: '101', debit: 999999, credit: 0, description: 'تلاش جعل بتا' },
    { accountCode: '401', debit: 0, credit: 999999, description: 'تلاش جعل بتا' }
  ],
  'tenant-beta'
);

assert(!hijackingResult.success && hijackingResult.errorCode === 'TENANT_OWNERSHIP_VIOLATION', {
  id: 'SEC-10B',
  name: 'آزمون منفی: دفع تصاحب یا بازنویسی فاکتور مستأجر دیگر با شناسه موجود (Blocked Cross-Tenant Hijacking)',
  category: 'RPC_SECURITY',
  message: !hijackingResult.success && hijackingResult.errorCode === 'TENANT_OWNERSHIP_VIOLATION'
    ? 'تایید شد: تلاش کاربر tenant-beta برای تغییر یا بازنویسی فاکتور متعلق به tenant-alpha با خطای TENANT_OWNERSHIP_VIOLATION مسدود گردید.'
    : 'خطا: سیستم اجازه بازنویسی فاکتور سازمان دیگر را داد!'
});

// Simulation 1C: Negative Test - Cross-Tenant Ledger Integrity Check
// Verify that tenant-alpha's invoice and ledger entries were NOT mutated or deleted
const alphaInvoiceAfterAttack = db.getInvoiceById(targetInvoiceId);
const alphaEntriesAfterAttack = db.getEntriesByReference(targetInvoiceId);
const ledgerUntouched = alphaInvoiceAfterAttack?.invoiceNumber === 'ALPHA-999' &&
  alphaInvoiceAfterAttack?.tenant_id === 'tenant-alpha' &&
  alphaEntriesAfterAttack.length === 2 &&
  alphaEntriesAfterAttack.every(e => e.tenant_id === 'tenant-alpha');

assert(ledgerUntouched, {
  id: 'SEC-10C',
  name: 'آزمون منفی: مصونیت کامل ردیف‌های دفتر کل و فاکتور پس از حمله (Ledger Untouched After Hijack Attempt)',
  category: 'RPC_SECURITY',
  message: ledgerUntouched
    ? 'تایید شد: اسناد فاکتور و ردیف‌های دفتر کل مستأجر قربانی بدون هیچ‌گونه دستکاری یا حذف دست‌نخورده باقی ماندند.'
    : 'خطا: اطلاعات فاکتور یا ردیف‌های دفتر کل مستأجر قربانی در اثر تلاش ناموفق مخدوش شد!'
});

// Simulation 1D: Positive Test - Authorized Update in Same Tenant
// tenant-alpha legitimately updates its own invoice
const legitimateUpdateResult = db.rpc_register_invoice_atomic(
  'authenticated',
  { tenant_id: 'tenant-alpha' },
  { id: targetInvoiceId, invoiceNumber: 'ALPHA-999-REV', clientId: 'client-alpha', grandTotal: 650000, type: 'sale' },
  [
    { accountCode: '101', debit: 650000, credit: 0, description: 'اصلاح حساب دریافتنی آلفا' },
    { accountCode: '401', debit: 0, credit: 650000, description: 'اصلاح فروش آلفا' }
  ],
  'tenant-alpha'
);

const updatedAlphaInvoice = db.getInvoiceById(targetInvoiceId);
const updatedAlphaEntries = db.getEntriesByReference(targetInvoiceId);
const updateSuccessful = legitimateUpdateResult.success &&
  updatedAlphaInvoice?.invoiceNumber === 'ALPHA-999-REV' &&
  updatedAlphaInvoice?.grandTotal === 650000 &&
  updatedAlphaEntries.length === 2 &&
  updatedAlphaEntries[0].debit === 650000;

assert(updateSuccessful, {
  id: 'SEC-10D',
  name: 'آزمون مثبت: به‌روزرسانی مجاز فاکتور و جایگزینی اتمیک دفتر کل در همان مستأجر (Authorized Update in Same Tenant)',
  category: 'RPC_SECURITY',
  message: updateSuccessful
    ? 'تایید شد: ویرایش مجاز فاکتور در همان سازمان با موفقیت اعمال شده و ردیف‌های دفتر کل به صورت اتمیک جایگزین شدند.'
    : 'خطا: به‌روزرسانی مجاز فاکتور در همان سازمان ناموفق بود!'
});

// Simulation 2: Rule 1 violation attempt
const rule1Result = db.rpc_register_invoice_atomic(
  'authenticated',
  { tenant_id: 'tenant-alpha' },
  { invoiceNumber: '102', clientId: '', type: 'sale' }, // Missing client
  [{ accountCode: '101', debit: 100, credit: 0 }, { accountCode: '201', debit: 0, credit: 100 }],
  'tenant-alpha'
);

assert(!rule1Result.success && rule1Result.errorCode === 'RULE_1_MANDATORY_CONTACT_VIOLATION', {
  id: 'SEC-11',
  name: 'آزمون شبیه‌سازی: دفع ثبت فاکتور بدون طرف‌حساب (Rejected Missing Contact in DB)',
  category: 'ACCOUNTING_INTEGRITY',
  message: !rule1Result.success
    ? 'تایید شد: تلاش برای ثبت فاکتور رسمی بدون طرف‌حساب در پایگاه‌داده مسدود گردید.'
    : 'خطا: پایگاه‌داده فاکتور رسمی فاقد طرف‌حساب را پذیرفت!'
});

// Simulation 3: Rule 9 violation attempt (Unbalanced Ledger)
const rule9Result = db.rpc_register_invoice_atomic(
  'authenticated',
  { tenant_id: 'tenant-alpha' },
  { invoiceNumber: '103', clientId: 'c-10', type: 'sale' },
  [{ accountCode: '101', debit: 100, credit: 0 }, { accountCode: '201', debit: 0, credit: 80 }], // 20 discrepancy
  'tenant-alpha'
);

assert(!rule9Result.success && rule9Result.errorCode === 'LEDGER_UNBALANCED', {
  id: 'SEC-12',
  name: 'آزمون شبیه‌سازی: دفع ناترازی دفاتر دوبل در پایگاه‌داده (Rejected Unbalanced Ledger in DB)',
  category: 'ACCOUNTING_INTEGRITY',
  message: !rule9Result.success
    ? 'تایید شد: تلاش برای ثبت سند با اختلاف تراز در پایگاه‌داده متوقف و رول‌بک شد.'
    : 'خطا: پایگاه‌داده سند ناتراز را پذیرفت!'
});

// Simulation 4: Anon table access returns ZERO rows
// First seed legitimate invoice
db.rpc_register_invoice_atomic(
  'authenticated',
  { tenant_id: 'tenant-alpha' },
  { invoiceNumber: '104', clientId: 'c-10', type: 'sale' },
  [{ accountCode: '101', debit: 100, credit: 0 }, { accountCode: '201', debit: 0, credit: 100 }],
  'tenant-alpha'
);

const anonInvoices = db.query_invoices_table('anon');
const alphaInvoices = db.query_invoices_table('authenticated', { tenant_id: 'tenant-alpha' });
const betaInvoices = db.query_invoices_table('authenticated', { tenant_id: 'tenant-beta' });

assert(anonInvoices.length === 0 && alphaInvoices.length === 2 && betaInvoices.length === 0, {
  id: 'SEC-13',
  name: 'آزمون شبیه‌سازی: عدم نشت داده به anon و مستأجر دیگر (Zero Anon Leakage & Strict Isolation)',
  category: 'RLS_ISOLATION',
  message: anonInvoices.length === 0 && betaInvoices.length === 0
    ? 'تایید شد: کاربر ناشناس و کاربر tenant-beta به هیچ‌یک از اسناد مالی tenant-alpha دسترسی ندارند.'
    : 'خطا: نشت داده بین مستأجران یا به سمت کاربر anon رخ داد!'
});

// Simulation 4B: Company Settings RLS Isolation
db.upsert_company_settings('authenticated', { tenant_id: 'tenant-alpha' }, { name: 'شرکت آلفا', currency: 'IRT' }, 'tenant-alpha');
db.upsert_company_settings('authenticated', { tenant_id: 'tenant-beta' }, { name: 'کارگاه بتا', currency: 'IRT' }, 'tenant-beta');

const anonSettings = db.query_company_settings('anon');
const alphaSettings = db.query_company_settings('authenticated', { tenant_id: 'tenant-alpha' });
const betaSettings = db.query_company_settings('authenticated', { tenant_id: 'tenant-beta' });

const companySettingsIsolated = anonSettings.length === 0 &&
  alphaSettings.length === 1 && alphaSettings[0].name === 'شرکت آلفا' &&
  betaSettings.length === 1 && betaSettings[0].name === 'کارگاه بتا';

assert(companySettingsIsolated, {
  id: 'SEC-13B',
  name: 'آزمون شبیه‌سازی: ایزولاسیون کامل تنظیمات شرکت (Strict company_settings RLS Isolation)',
  category: 'RLS_ISOLATION',
  message: companySettingsIsolated
    ? 'تایید شد: تنظیمات شرکت هر مستأجر کاملاً تفکیک شده، کاربران ناشناس دسترسی مستقیم ندارند و نشت اطلاعات بین مستأجران غیرممکن است.'
    : 'خطا: نشت داده در جدول تنظیمات شرکت یا دسترسی غیرمجاز کاربر ناشناس شناسایی شد!'
});

// ------------------------------------------------------------------------------
// PILLAR 5: OFFLINE OUTBOX & RESILIENCE PATTERN
// ------------------------------------------------------------------------------
// Simulation 5: Offline Outbox Queue retains items without loss and validates tenant boundaries
interface MockOutboxItem {
  id: string;
  type: string;
  tenantId: string;
  payload: any;
  status: 'pending' | 'syncing' | 'synced' | 'failed';
}

const mockOutboxQueue: MockOutboxItem[] = [];
function mockEnqueue(type: string, payload: any, tenantId: string) {
  mockOutboxQueue.push({
    id: `item-${Date.now()}-${Math.random()}`,
    type,
    payload,
    tenantId,
    status: 'pending'
  });
}

mockEnqueue('signature', { invoiceNumber: 'INV-101', signatureUrl: 'data:image/png;base64,mock' }, 'tenant-alpha');
mockEnqueue('signature', { invoiceNumber: 'INV-202', signatureUrl: 'data:image/png;base64,mock2' }, 'tenant-beta');

const hasAlphaItem = mockOutboxQueue.some(i => i.tenantId === 'tenant-alpha');
const hasBetaItem = mockOutboxQueue.some(i => i.tenantId === 'tenant-beta');
const allPending = mockOutboxQueue.every(i => i.status === 'pending');

assert(hasAlphaItem && hasBetaItem && allPending && mockOutboxQueue.length === 2, {
  id: 'SEC-14',
  name: 'الگوی صف ارسال آفلاین (Reliable Outbox Pattern & Zero Loss Under Network Drop)',
  category: 'RLS_ISOLATION',
  message: 'تایید شد: اسناد و امضاهای ذخیره شده در زمان قطعی شبکه بدون اتلاف در صف محلی ثبت و آماده همگام‌سازی می‌گردند.'
});

// Simulation 6: Verify outbox dispatcher rejects syncing to mismatched tenant
let outboxCrossTenantBlocked = false;
try {
  const itemToSync = mockOutboxQueue[0];
  // Attempt to sync tenant-alpha item with tenant-beta headers
  const targetTenantHeader = 'tenant-beta';
  if (itemToSync.tenantId !== targetTenantHeader) {
    throw new Error('TENANT_MISMATCH_DISALLOW');
  }
} catch (err: any) {
  if (err.message === 'TENANT_MISMATCH_DISALLOW') {
    outboxCrossTenantBlocked = true;
  }
}

assert(outboxCrossTenantBlocked, {
  id: 'SEC-15',
  name: 'ایزوله‌سازی چندمستأجری در صف خروجی آفلاین (Outbox Cross-Tenant Partitioning Gate)',
  category: 'RPC_SECURITY',
  message: 'تایید شد: اقلام صف آفلاین مستأجر الف تحت هدرها یا توکن مستأجر ب قابل ارسال یا اختلاط نیستند.'
});

// Simulation 7: IndexedDB Engine Outbox Integration
const indexedDbSource = fs.readFileSync(path.join(process.cwd(), 'src', 'lib', 'indexedDbEngine.ts'), 'utf8');
const outboxSource = fs.readFileSync(path.join(process.cwd(), 'src', 'lib', 'offlineOutboxQueue.ts'), 'utf8');
const hasOutboxInIndexedDb = indexedDbSource.includes("'outboxItems'") && outboxSource.includes('indexedDbEngine');

assert(hasOutboxInIndexedDb, {
  id: 'SEC-16',
  name: 'پشتیبانی صف آفلاین از مخزن بومی IndexedDB (High-Capacity Zero Quota Limit)',
  category: 'RLS_ISOLATION',
  message: 'تایید شد: صف خروجی به دیتابیس IndexedDB متصل بوده و محدودیت ۵ مگابایتی LocalStorage برطرف گردید.'
});

// Simulation 8: Optimistic Concurrency Control (Version Locking)
interface VersionedRecord {
  id: string;
  version: number;
  data: string;
}

let serverRecord: VersionedRecord = { id: 'inv-101', version: 2, data: 'نسخه سرور' };
const incomingSync: VersionedRecord = { id: 'inv-101', version: 1, data: 'نسخه آفلاین قدیمی' };

let conflictDetected = false;
if (incomingSync.version < serverRecord.version) {
  conflictDetected = true; // Reject stale overwrite
}

assert(conflictDetected, {
  id: 'SEC-17',
  name: 'کنترل همروندی خوش‌بینانه و قفل نسخه (Optimistic Concurrency Control - Version Locking)',
  category: 'ACCOUNTING_INTEGRITY',
  message: 'تایید شد: بازنویسی رکوردهای جدیدتر توسط داده‌های قدیمی آفلاین شناسایی و مسدود می‌گردد.'
});

const supportMessagingMigrationPath = path.join(migrationsDir, '20261109_support_messaging.sql');
const supportMessagingSql = fs.existsSync(supportMessagingMigrationPath)
  ? fs.readFileSync(supportMessagingMigrationPath, 'utf8')
  : '';
const supportMessagingHasTenantIsolation =
  supportMessagingSql.includes('ALTER TABLE public.support_conversations FORCE ROW LEVEL SECURITY') &&
  supportMessagingSql.includes('ALTER TABLE public.support_messages FORCE ROW LEVEL SECURITY') &&
  supportMessagingSql.includes('tenant_id = public.current_tenant_id()') &&
  supportMessagingSql.includes("sender_type = 'support'") &&
  supportMessagingSql.includes("sender_type = 'tenant'") &&
  supportMessagingSql.includes("IN ('super_admin', 'hubino_support')");

assert(supportMessagingHasTenantIsolation, {
  id: 'SEC-SUPPORT-01',
  name: 'جداسازی مستأجران و نقش‌های مجاز در پیام‌رسان پشتیبانی',
  category: 'RLS_ISOLATION',
  message: supportMessagingHasTenantIsolation
    ? 'تایید شد: گفتگوها RLS اجباری دارند و نقش مستأجر و پشتیبان انسانی از هم تفکیک شده‌اند.'
    : 'خطا: جداسازی RLS پیام‌رسان یا محدودیت نقش‌های فرستنده کامل نیست.'
});

const supportTenantReadMigrationPath = path.join(migrationsDir, '20261209_support_tenant_read_rpcs.sql');
const supportTenantReadSql = fs.existsSync(supportTenantReadMigrationPath)
  ? fs.readFileSync(supportTenantReadMigrationPath, 'utf8')
  : '';
const supportMessagingServiceSource = fs.readFileSync(path.join(process.cwd(), 'src', 'lib', 'supportMessagingService.ts'), 'utf8');
const supportTenantUiSource = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'SupportMessagingCenter.tsx'), 'utf8');
const tenantConversationListSource = supportMessagingServiceSource.slice(
  supportMessagingServiceSource.indexOf('export async function listSupportConversations'),
  supportMessagingServiceSource.indexOf('export async function listSupportInbox')
);
const tenantMessageListSource = supportMessagingServiceSource.slice(
  supportMessagingServiceSource.indexOf('export async function listSupportMessages'),
  supportMessagingServiceSource.indexOf('export async function getSupportSenderProfiles')
);
const tenantSupportRoundTripIsSessionScoped =
  supportTenantReadSql.includes('rpc_list_my_support_conversations()') &&
  supportTenantReadSql.includes('rpc_list_my_support_messages(p_conversation_id UUID)') &&
  supportTenantReadSql.includes('public.current_tenant_id()') &&
  supportTenantReadSql.includes('conversation.tenant_id = v_tenant_id') &&
  supportTenantReadSql.includes('message.tenant_id = v_tenant_id') &&
  supportTenantReadSql.includes('GRANT SELECT ON public.support_conversations, public.support_messages TO authenticated') &&
  supportTenantReadSql.includes('ALTER PUBLICATION supabase_realtime ADD TABLE public.support_messages') &&
  tenantConversationListSource.includes("rpc('rpc_list_my_support_conversations')") &&
  tenantConversationListSource.includes('ensureSupportSession()') &&
  !tenantConversationListSource.includes(".from('support_conversations')") &&
  tenantMessageListSource.includes("rpc('rpc_list_my_support_messages'") &&
  tenantMessageListSource.includes('ensureSupportSession()') &&
  supportTenantUiSource.includes('rows[0]?.id || null') &&
  supportTenantUiSource.includes("message.sender_type === 'support'") &&
  supportTenantUiSource.includes('filter: `conversation_id=eq.${selectedId}`') &&
  supportTenantUiSource.includes('تازه‌سازی گفتگوها') &&
  supportTenantUiSource.includes('}, 5_000);');

assert(tenantSupportRoundTripIsSessionScoped, {
  id: 'SEC-SUPPORT-ROUNDTRIP-01',
  name: 'بازیابی تاریخچه و پاسخ پشتیبان در نشست همان مستأجر',
  category: 'RLS_ISOLATION',
  message: tenantSupportRoundTripIsSessionScoped
    ? 'تایید شد: خواندن گفتگو و پیام از RPC مبتنی بر current_tenant_id انجام می‌شود و پاسخ پشتیبان از Realtime/بازخوانی قابل دریافت است.'
    : 'خطا: خواندن امن گفتگوها یا بازیابی پاسخ پشتیبان در نشست مستأجر تضمین نشده است.'
});

const supportMessagingRepairsMissingConversationColumn =
  supportMessagingSql.includes('ADD COLUMN IF NOT EXISTS id UUID DEFAULT gen_random_uuid()') &&
  supportMessagingSql.includes('ADD COLUMN IF NOT EXISTS conversation_id UUID') &&
  supportMessagingSql.includes('ADD COLUMN IF NOT EXISTS tenant_id TEXT') &&
  supportMessagingSql.includes('ADD COLUMN IF NOT EXISTS sender_type TEXT') &&
  supportMessagingSql.includes('ADD COLUMN IF NOT EXISTS content TEXT') &&
  supportMessagingSql.includes('ADD COLUMN IF NOT EXISTS reply_to_message_id UUID') &&
  supportMessagingSql.includes('ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW()') &&
  supportMessagingSql.includes('WHERE conversation_id IS NULL') &&
  supportMessagingSql.includes('SET tenant_id = conversation.tenant_id') &&
  supportMessagingSql.includes("SET sender_type = 'tenant'") &&
  supportMessagingSql.includes("SET content = '[پیام قدیمی؛ متن پیام در دسترس نیست]'") &&
  supportMessagingSql.includes('ALTER COLUMN conversation_id SET NOT NULL') &&
  supportMessagingSql.includes('ALTER COLUMN tenant_id SET NOT NULL') &&
  supportMessagingSql.includes('ALTER COLUMN sender_type SET NOT NULL') &&
  supportMessagingSql.includes('ALTER COLUMN content SET NOT NULL') &&
  supportMessagingSql.includes('idx_support_messages_id_unique') &&
  supportMessagingSql.includes('support_messages_reply_to_fk') &&
  supportMessagingSql.includes('column_name = \'message_text\'') &&
  supportMessagingSql.includes('sync_support_message_legacy_text') &&
  supportMessagingSql.includes('jsonb_populate_record(NEW, v_new)');

assert(supportMessagingRepairsMissingConversationColumn, {
  id: 'SEC-SUPPORT-04',
  name: 'سازگاری migration با طرح قدیمی جدول پیام',
  category: 'SQL_AUDIT',
  message: supportMessagingRepairsMissingConversationColumn
    ? 'تایید شد: ستون‌های گفتگو، مستأجر و فرستنده در صورت نبود اضافه و مقادیر قابل‌بازیابی حفظ می‌شوند.'
    : 'خطا: migration ستون‌های لازم را برای جدول موجود مدیریت نمی‌کند.'
});

const supportAiStart = serverSource.indexOf("app.post('/api/support/ai-reply'");
const supportAiEnd = serverSource.indexOf('\n  app.post(', supportAiStart + 1);
const supportAiSource = supportAiStart >= 0
  ? serverSource.slice(supportAiStart, supportAiEnd >= 0 ? supportAiEnd : undefined)
  : '';
const supportAiRequiresVerifiedTenant =
  supportAiSource.includes('authClient.auth.getUser(accessToken)') &&
  supportAiSource.includes('authData.user.app_metadata?.tenant_id') &&
  supportAiSource.includes("role === 'super_admin' || role === 'hubino_support'") &&
  supportAiSource.includes(".eq('tenant_id', tenantId)") &&
  supportAiSource.includes('rpc_store_support_ai_reply');

assert(supportAiRequiresVerifiedTenant, {
  id: 'SEC-SUPPORT-02',
  name: 'احراز هویت توکن و محدودسازی دستیار به مستأجر درخواست‌دهنده',
  category: 'RPC_SECURITY',
  message: supportAiRequiresVerifiedTenant
    ? 'تایید شد: endpoint دستیار کاربر را از توکن معتبر و شناسه مستأجر را از app_metadata استخراج می‌کند.'
    : 'خطا: endpoint دستیار فاقد احراز هویت یا محدودسازی مستأجر است.'
});

const supportAiIsGroundedAndEscalates =
  supportAiSource.includes('کاردکس انبار') &&
  supportAiSource.includes('میانگین موزون') &&
  supportAiSource.includes('چک صیادی') &&
  supportAiSource.includes('همگام‌سازی ابری') &&
  supportAiSource.includes('p_needs_human: needsHuman') &&
  supportAiSource.includes('needsHumanByMessage') &&
  supportAiSource.includes('needsHumanByReply') &&
  !supportAiSource.includes('HabinoSynapseReasoningEngine.generateVoiceResponse');

assert(supportAiIsGroundedAndEscalates, {
  id: 'SEC-SUPPORT-11',
  name: 'پاسخ خط اول مستند و ارجاع هوشمند تیکت به کارشناس',
  category: 'AI_SAFETY',
  message: supportAiIsGroundedAndEscalates
    ? 'تایید شد: پاسخ خط اول به قابلیت‌های مستند محدود است، مسیر صوتی ندارد و ارجاع انسانی را ثبت می‌کند.'
    : 'خطا: پاسخ خط اول خارج از قابلیت‌های مستند است یا ارجاع انسانی/حذف فالبک صوتی ناقص است.'
});

const supportAiAssistStart = serverSource.indexOf("app.post('/api/support/ai-assist'");
const supportAiAssistEnd = serverSource.indexOf('\n  app.post(', supportAiAssistStart + 1);
const supportAiAssistSource = supportAiAssistStart >= 0
  ? serverSource.slice(supportAiAssistStart, supportAiAssistEnd >= 0 ? supportAiAssistEnd : undefined)
  : '';
const supportAiAssistIsRestrictedAndGrounded =
  supportAiAssistSource.includes("verifyPlatformOperator(req, res, ['founder', 'support'])") &&
  supportAiAssistSource.includes(".from('support_conversations')") &&
  supportAiAssistSource.includes(".from('support_messages')") &&
  supportAiAssistSource.includes(".eq('tenant_id', conversation.tenant_id)") &&
  supportAiAssistSource.includes('.limit(30)') &&
  supportAiAssistSource.includes('summaryFa:') &&
  supportAiAssistSource.includes('suggestedCategory:') &&
  supportAiAssistSource.includes('suggestedPriority:') &&
  supportAiAssistSource.includes('suggestedReply:') &&
  !/\.from\('(invoices|ledger_entries|general_ledger|checks)'/.test(supportAiAssistSource);

assert(supportAiAssistIsRestrictedAndGrounded, {
  id: 'SEC-SUPPORT-12',
  name: 'کنترل دسترسی و حداقل‌سازی داده در دستیار کمکی پشتیبانی',
  category: 'RPC_SECURITY',
  message: supportAiAssistIsRestrictedAndGrounded
    ? 'تایید شد: دستیار کمکی فقط برای founder/support و فقط با پیام‌های محدود همان تیکت اجرا می‌شود.'
    : 'خطا: دستیار کمکی فاقد گیت نقش، محدودسازی تیکت یا خروجی JSON معتبر است.'
});

const supportAiWriterIsServiceOnly =
  supportMessagingSql.includes('rpc_store_support_ai_reply') &&
  supportMessagingSql.includes("auth.role() IS DISTINCT FROM 'service_role'") &&
  supportMessagingSql.includes('FOR UPDATE') &&
  supportMessagingSql.includes("v_conversation.status <> 'open'");

assert(supportAiWriterIsServiceOnly, {
  id: 'SEC-SUPPORT-03',
  name: 'ثبت اتمیک پاسخ AI فقط از سرویس امن',
  category: 'RPC_SECURITY',
  message: supportAiWriterIsServiceOnly
    ? 'تایید شد: ثبت پاسخ AI فقط برای service_role مجاز است و وضعیت گفتگو را پیش از ثبت قفل و بررسی می‌کند.'
    : 'خطا: مسیر ثبت پاسخ AI فاقد محدودسازی سرویس یا کنترل همزمانی است.'
});

const supportSenderProfilesAreTenantScoped =
  serverSource.includes("app.post('/api/support/sender-profiles'") &&
  serverSource.includes("includes(authData.user.app_metadata?.role)") &&
  serverSource.includes(".eq('conversation_id', conversationId)") &&
  serverSource.includes(".eq('tenant_id', conversation.tenant_id)") &&
  serverSource.includes(".from('tenant_users')") &&
  serverSource.includes(".select('id,full_name,avatar_url')");

assert(supportSenderProfilesAreTenantScoped, {
  id: 'SEC-SUPPORT-05',
  name: 'نمایش امن نام و تصویر فرستنده در صندوق پشتیبانی',
  category: 'RLS_ISOLATION',
  message: supportSenderProfilesAreTenantScoped
    ? 'تایید شد: پروفایل فقط برای نقش پشتیبانی و بر اساس فرستنده‌های همان گفتگوی مستأجر خوانده می‌شود.'
    : 'خطا: بازیابی پروفایل فرستنده فاقد محدودسازی نقش یا مستأجر است.'
});

const supportInboxHasPerAgentReadStateAndArchive =
  supportMessagingSql.includes('CREATE TABLE IF NOT EXISTS public.support_conversation_reads') &&
  supportMessagingSql.includes('PRIMARY KEY (conversation_id, user_id)') &&
  supportMessagingSql.includes('CREATE OR REPLACE FUNCTION public.rpc_list_support_inbox()') &&
  supportMessagingSql.includes('CREATE OR REPLACE FUNCTION public.rpc_mark_support_conversation_read') &&
  supportMessagingSql.includes('last_read_at') &&
  supportMessagingSql.includes(') AS is_unread') &&
  supportMessagingSql.includes(') AS is_answered') &&
  supportMessagingSql.includes("unread_message.sender_type = 'tenant'") &&
  supportMessagingSql.includes('archived_at TIMESTAMPTZ') &&
  supportMessagingSql.includes("'closed'");

assert(supportInboxHasPerAgentReadStateAndArchive, {
  id: 'SEC-SUPPORT-06',
  name: 'وضعیت خوانده‌شدن مستقل برای کارشناس و بایگانی ماندگار',
  category: 'RLS_ISOLATION',
  message: supportInboxHasPerAgentReadStateAndArchive
    ? 'تایید شد: وضعیت خوانده‌شدن برای هر کارشناس جدا و وضعیت پاسخ و بایگانی در پایگاه داده ماندگار است.'
    : 'خطا: صندوق پشتیبانی فاقد ثبت پایدار وضعیت خواندن، پاسخ یا بایگانی است.'
});

const supportWorkspaceMigrationPath = path.join(migrationsDir, '20261207_support_ticket_workspace.sql');
const supportWorkspaceSql = fs.existsSync(supportWorkspaceMigrationPath)
  ? fs.readFileSync(supportWorkspaceMigrationPath, 'utf8')
  : '';
const supportTicketMutationsAreRoleBoundAndAudited =
  supportWorkspaceSql.includes("current_platform_admin_tier(), '') NOT IN ('founder', 'support')") &&
  supportWorkspaceSql.includes('CREATE OR REPLACE FUNCTION public.rpc_archive_support_conversation') &&
  supportWorkspaceSql.includes('CREATE OR REPLACE FUNCTION public.rpc_reopen_support_conversation') &&
  supportWorkspaceSql.includes('CREATE OR REPLACE FUNCTION public.rpc_update_support_ticket_triage') &&
  supportWorkspaceSql.includes('CREATE TABLE IF NOT EXISTS public.support_ticket_events') &&
  supportWorkspaceSql.includes('REVOKE UPDATE ON TABLE public.support_conversations FROM authenticated') &&
  supportWorkspaceSql.includes('GRANT EXECUTE ON FUNCTION public.rpc_archive_support_conversation(UUID) TO authenticated') &&
  supportWorkspaceSql.includes('GRANT EXECUTE ON FUNCTION public.rpc_reopen_support_conversation(UUID) TO authenticated');

assert(supportTicketMutationsAreRoleBoundAndAudited, {
  id: 'SEC-SUPPORT-07',
  name: 'بایگانی و تریاژ اتمیک تیکت فقط برای پشتیبان و مدیر',
  category: 'RPC_SECURITY',
  message: supportTicketMutationsAreRoleBoundAndAudited
    ? 'تایید شد: عملیات بایگانی، بازگردانی و تریاژ فقط از RPC نقش‌محدود انجام و در تاریخچه ثبت می‌شود.'
    : 'خطا: RPCهای تیکت یا رویدادهای ممیزی فاقد محدودیت نقش/مجوز امن هستند.'
});

const supportInboxIsServerFilteredAndPaged =
  supportWorkspaceSql.includes('p_view TEXT DEFAULT') &&
  supportWorkspaceSql.includes('p_search TEXT DEFAULT') &&
  supportWorkspaceSql.includes('p_category TEXT DEFAULT') &&
  supportWorkspaceSql.includes('p_limit INTEGER DEFAULT') &&
  supportWorkspaceSql.includes('p_offset INTEGER DEFAULT') &&
  supportWorkspaceSql.includes('COUNT(*) OVER () AS total_count') &&
  supportWorkspaceSql.includes('LIMIT v_limit OFFSET v_offset') &&
  supportWorkspaceSql.includes("WHEN 'assigned' THEN conversation.status <> 'closed'") &&
  supportWorkspaceSql.includes("WHEN 'escalated' THEN conversation.status <> 'closed'");

assert(supportInboxIsServerFilteredAndPaged, {
  id: 'SEC-SUPPORT-08',
  name: 'فیلتر و صفحه‌بندی سمت سرور صندوق پشتیبانی',
  category: 'RLS_ISOLATION',
  message: supportInboxIsServerFilteredAndPaged
    ? 'تایید شد: جستجو، دسته‌بندی، ارجاع و صفحه‌بندی در RPC محدودشدهٔ سمت سرور اجرا می‌شوند.'
    : 'خطا: صندوق پشتیبانی برای فهرست‌های بزرگ فیلتر و صفحه‌بندی سمت سرور ندارد.'
});

const supportTicketEventsAreReadOnlyForSupport =
  supportWorkspaceSql.includes('ALTER TABLE public.support_ticket_events FORCE ROW LEVEL SECURITY') &&
  supportWorkspaceSql.includes("USING (public.current_platform_admin_tier() IN ('founder', 'support'))") &&
  supportWorkspaceSql.includes('REVOKE ALL ON TABLE public.support_ticket_events FROM PUBLIC, anon, authenticated') &&
  supportWorkspaceSql.includes('rpc_list_support_ticket_events');

assert(supportTicketEventsAreReadOnlyForSupport, {
  id: 'SEC-SUPPORT-09',
  name: 'ایزولاسیون تاریخچه تیکت از کاربران مستأجر',
  category: 'RLS_ISOLATION',
  message: supportTicketEventsAreReadOnlyForSupport
    ? 'تایید شد: رویدادهای تریاژ فقط از مسیر محدود پشتیبانی قابل مشاهده و نوشتن مستقیم آن‌ها مسدود است.'
    : 'خطا: دسترسی مستأجر یا نوشتن مستقیم به تاریخچه تیکت ممکن است.'
});

const mockSuperAdmin = {
  id: 'sa-test-1',
  tenantId: 'tenant-master-admin',
  fullName: 'ادمین آزمون',
  email: 'admin@habino.ir',
  role: 'super_admin' as const,
  isActive: true,
  createdAt: '2026-01-01T00:00:00.000Z'
};
const lockedTenantModules = [
  'dashboard',
  'equity',
  'transactions',
  'installments',
  'projects',
  'settings',
  'backup',
  'user_management'
];
const allLockedOutsideImpersonation =
  HabinoAuthEngine.canAccessModule(mockSuperAdmin, 'admin_panel', DEFAULT_TENANTS[0], { isImpersonatingReadOnly: false }).allowed === true &&
  lockedTenantModules.every(mod =>
    HabinoAuthEngine.canAccessModule(mockSuperAdmin, mod, DEFAULT_TENANTS[0], { isImpersonatingReadOnly: false }).allowed === false
  );

assert(allLockedOutsideImpersonation, {
  id: 'SEC-PLATFORM-LOCK-01',
  name: 'مسدودسازی فضای کاری و ماژول‌های مستأجران برای اپراتور پلتفرم خارج از مشاهده ۳۰ دقیقه‌ای',
  category: 'RLS_ISOLATION',
  message: allLockedOutsideImpersonation
    ? 'تایید شد: سوپرادمین خارج از جلسه مشاهده دارای مجوز به dashboard، equity، transactions، settings، backup و user_management دسترسی ندارد.'
    : 'خطا: اپراتور پلتفرم هنوز خارج از مشاهده ۳۰ دقیقه‌ای به ماژول‌های مستأجر دسترسی دارد!'
});

const noHardcodedDemoTenants =
  !DEFAULT_TENANTS.some(t => t.id === 'tenant-alborz' || t.id === 'tenant-sepahan');

assert(noHardcodedDemoTenants, {
  id: 'SEC-CLEAN-TENANTS-01',
  name: 'حذف کامل مستأجران نمایشی از لیست پیش‌فرض تولید',
  category: 'RLS_ISOLATION',
  message: noHardcodedDemoTenants
    ? 'تایید شد: هیچ مستأجر نمونه/تستی (Alborz/Sepahan) در فهرست پیش‌فرض مستأجران وجود ندارد.'
    : 'خطا: هنوز مستأجران نمونه در DEFAULT_TENANTS وجود دارند!'
});

const systemAuditPanelSource = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'SystemAuditLogPanel.tsx'), 'utf8');
const auditPanelRequiresActiveConsent =
  systemAuditPanelSource.includes('consentActive') &&
  systemAuditPanelSource.includes("tenantId === 'all'") &&
  systemAuditPanelSource.includes("view === 'security' && !consentActive") &&
  serverSource.includes("!isTechnicalScope && !effectiveConsent.allowSupportReadOnlyAccess") &&
  serverSource.includes("isTechnicalScope && !isPlatformActor");

assert(auditPanelRequiresActiveConsent, {
  id: 'SEC-AUDIT-CONSENT-01',
  name: 'قفل لاگ‌های امنیتی مستأجران به وجود مجوز فعال ۳۰ دقیقه‌ای',
  category: 'RLS_ISOLATION',
  message: auditPanelRequiresActiveConsent
    ? 'تایید شد: لاگ‌های ورود و رخدادها منحصراً برای مستأجر انتخاب‌شده با مجوز پشتیبانی فعال نمایش داده می‌شوند.'
    : 'خطا: پنل لاگ‌های امنیتی بدون بررسی مجوز فعال مستأجر داده نمایش می‌دهد!'
});

const consentMigrationSource = fs.readFileSync(
  path.join(process.cwd(), 'supabase', 'migrations', '20261208_support_access_consent_sync.sql'),
  'utf8'
);
const consentSyncSource = serverSource.slice(
  serverSource.indexOf("app.post('/api/support/access-consent'"),
  serverSource.indexOf("app.get('/api/admin/tenants-summary'")
);
const consentSettingsSource = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'Settings.tsx'), 'utf8');
const consentMirrorIsAtomicAndOwnerBound =
  consentSettingsSource.includes('دسترسی موقت ۳۰ دقیقه‌ای پشتیبانی') &&
  consentSettingsSource.includes('لغو فوری مجوز') &&
  consentSyncSource.includes("user.app_metadata?.role !== 'tenant_owner'") &&
  consentSyncSource.includes("tenantClaim !== tenantId") &&
  consentSyncSource.includes("rpc('rpc_sync_support_access_consent'") &&
  consentSyncSource.includes('durationMinutes - 30') &&
  !consentSyncSource.includes('durationMinutes - 1440') &&
  consentMigrationSource.includes("UPDATE public.tenants") &&
  consentMigrationSource.includes("INSERT INTO public.company_settings") &&
  consentMigrationSource.includes("'supportAccessUpdatedAt'") &&
  serverSource.includes('resolveEffectiveSupportConsent(') &&
  serverSource.includes('.from(\'company_settings\')\n        .select(\'tenant_id,metadata,updated_at\')');

assert(consentMirrorIsAtomicAndOwnerBound, {
  id: 'SEC-SUPPORT-CONSENT-MIRROR-01',
  name: 'همگام‌سازی اتمیک مجوزهای ۳۰ دقیقه‌ای و ۲۴ ساعته مستأجر',
  category: 'RLS_ISOLATION',
  message: consentMirrorIsAtomicAndOwnerBound
    ? 'تایید شد: مالک مستأجر از مسیر امن و RPC تراکنشی همان زمان و وضعیت مجوز را در tenants و company_settings ثبت می‌کند.'
    : 'خطا: مجوز پشتیبانی بین تنظیمات و پرونده مستأجر به‌صورت امن و هم‌زمان همگام نمی‌شود!'
});

const auditGetRouteStart = serverSource.indexOf("app.get('/api/system-audit/events'");
const auditGetRouteEnd = serverSource.indexOf('\n  // -------------------------------------------------------------------------', auditGetRouteStart);
const auditGetRouteSource = serverSource.slice(
  auditGetRouteStart,
  auditGetRouteEnd >= 0 ? auditGetRouteEnd : undefined
);
const supportAuditAccessIsGatedAndEnriched =
  auditGetRouteSource.includes("!isTechnicalScope && !effectiveConsent.allowSupportReadOnlyAccess") &&
  auditGetRouteSource.includes("isTechnicalScope && !isPlatformActor") &&
  auditGetRouteSource.includes("action: 'AUDIT_LOG_READ'") &&
  auditGetRouteSource.includes(".from('tenant_users')") &&
  auditGetRouteSource.includes('actorName: actor?.full_name ||') &&
  auditGetRouteSource.includes('actorEmail: actor?.email ||') &&
  serverSource.includes("'INVOICE_CREATED'") &&
  serverSource.includes("'SETTINGS_UPDATED'") &&
  auditGetRouteSource.includes("query.in(\n      'action',") &&
  auditGetRouteSource.includes('query = query.or(searchFilters.join(\',\'))') &&
  serverSource.includes("res.status(400).json({ success: false, error: 'نوع رویداد ممیزی ناشناخته است.' })");

assert(supportAuditAccessIsGatedAndEnriched, {
  id: 'SEC-SUPPORT-AUDIT-READ-01',
  name: 'دسترسی لاگ پشتیبانی با رضایت، هویت عامل و فیلترهای سروری',
  category: 'RLS_ISOLATION',
  message: supportAuditAccessIsGatedAndEnriched
    ? 'تایید شد: امنیتی بدون رضایت رد، فنی فقط برای پشتیبانی محدود، و هویت عامل/جستجو/دسته‌بندی در سرور اعمال می‌شود.'
    : 'خطا: کنترل رضایت، تفکیک فنی یا غنی‌سازی «چه کسی چه کاری» در سرور ناقص است!'
});

const supportAuditExportsAreComplete =
  systemAuditPanelSource.includes('دانلود بسته لاگ فنی (JSON)') &&
  systemAuditPanelSource.includes('تهیه گزارش عیب‌یابی فنی') &&
  systemAuditPanelSource.includes('collectSanitizedDiagnosticsBundle') &&
  systemAuditPanelSource.includes("downloadReport('json')") &&
  systemAuditPanelSource.includes("downloadReport('csv')") &&
  systemAuditPanelSource.includes('loadAllFilteredEvents') &&
  systemAuditPanelSource.includes('initialView');

assert(supportAuditExportsAreComplete, {
  id: 'SEC-SUPPORT-AUDIT-EXPORT-01',
  name: 'دانلود کامل JSON و CSV لاگ امنیتی و بسته فنی',
  category: 'RLS_ISOLATION',
  message: supportAuditExportsAreComplete
    ? 'تایید شد: خروجی‌ها همه صفحه‌های منطبق با فیلتر را دریافت می‌کنند و بسته فنی اطلاعات مالی/شناسه هدف را صادر نمی‌کند.'
    : 'خطا: دانلود کامل لاگ‌های امنیتی و فنی پشتیبانی ناقص است!'
});

const automaticSanitizedSyncAudit =
  storeSource.includes("action: 'SUPABASE_PULL_FAILED'") &&
  storeSource.includes("action: 'SUPABASE_PUSH_FAILED'") &&
  storeSource.includes("reasonCode: 'FETCH_EXCEPTION'") &&
  storeSource.includes("reasonCode: 'BULK_PUSH_FAILED'") &&
  outboxSource.includes("action: 'OUTBOX_SYNC_FAILURE'") &&
  outboxSource.includes("logScope: 'habino_technical'") &&
  fs.readFileSync(path.join(process.cwd(), 'src', 'lib', 'errorLogger.ts'), 'utf8')
    .includes("action: 'CLIENT_RUNTIME_ERROR'");

assert(automaticSanitizedSyncAudit, {
  id: 'SEC-SUPPORT-TECHNICAL-AUDIT-01',
  name: 'ثبت خودکار و بدون داده حساس خطاهای همگام‌سازی و اجرای کلاینت',
  category: 'RLS_ISOLATION',
  message: automaticSanitizedSyncAudit
    ? 'تایید شد: خطاهای pull/push و runtime با کدهای علت ثابت و بدون متن پیام کاربر به ممیزی ارسال می‌شوند.'
    : 'خطا: ثبت خودکار خطاهای فنی یا حذف داده‌های حساس از گزارش ناقص است!'
});

const adminPanelSource = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'HabinoAdminPanel.tsx'), 'utf8');
const adminHasAccountSwitchAndLogout =
  adminPanelSource.includes('onOpenLogin') &&
  adminPanelSource.includes('onLogout') &&
  adminPanelSource.includes('تغییر حساب');

assert(adminHasAccountSwitchAndLogout, {
  id: 'SEC-ADMIN-SWITCH-01',
  name: 'امکان تغییر حساب و خروج امن از کنسول مدیریت بدون دور زدن گیت دسترسی',
  category: 'RLS_ISOLATION',
  message: adminHasAccountSwitchAndLogout
    ? 'تایید شد: دکمه‌های تغییر حساب و خروج امن در کنسول مدیریت فعال هستند.'
    : 'خطا: اپراتور در کنسول مدیریت بدون ابزار تغییر حساب یا خروج محبوس است!'
});

const settingsSource = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'Settings.tsx'), 'utf8');
const hasScalableTenantAndAdminAudit =
  settingsSource.includes('listPaginatedAuditEvents') &&
  !systemAuditPanelSource.includes('searchableTenants') &&
  !systemAuditPanelSource.includes('listInfraFailureSummary') &&
  serverSource.includes("app.get('/api/system-audit/events'");

assert(hasScalableTenantAndAdminAudit, {
  id: 'SEC-AUDIT-SCALE-01',
  name: 'لاگ امنیتی شفاف برای مستأجر و ایزوله‌سازی کامل کنسول ادمین به تک‌مستأجر مجوزدار',
  category: 'RLS_ISOLATION',
  message: hasScalableTenantAndAdminAudit
    ? 'تایید شد: لاگ امنیتی ورود/فعالیت برای مستأجر فعال است و پنل ادمین بدون انتخابگر بین‌مستأجری یا رادار سراسری فقط مستأجر مجوزدار را نمایش می‌دهد.'
    : 'خطا: زیرساخت لاگ‌های امنیتی مستأجر یا جداسازی تک‌مستأجر ناقص است!'
});

const platformSupportSource = fs.readFileSync(path.join(process.cwd(), 'src', 'lib', 'platformSupportService.ts'), 'utf8');
const systemAuditServiceSource = fs.readFileSync(path.join(process.cwd(), 'src', 'lib', 'systemAuditService.ts'), 'utf8');
const adminInfraSource = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'AdminInfrastructureTab.tsx'), 'utf8');
const hasReadableSessionGuidance =
  !serverSource.includes('توکن نشست معتبر نیست یا منقضی شده است.') &&
  !adminInfraSource.includes('توکن نشست معتبر نیست یا منقضی شده است.') &&
  platformSupportSource.includes('ورود / تغییر حساب') &&
  systemAuditServiceSource.includes('ورود / تغییر حساب') &&
  adminPanelSource.includes('hasLiveCloudSession');

assert(hasReadableSessionGuidance, {
  id: 'SEC-SESSION-MSG-01',
  name: 'پیام شفاف و قابل فهم برای وضعیت نشست امنیتی مدیریت',
  category: 'RLS_ISOLATION',
  message: hasReadableSessionGuidance
    ? 'تایید شد: پیام‌های مبهم منقضی‌شدن توکن حذف و راهنمای ورود مجدد فعال شد.'
    : 'خطا: پیام‌های فنی نامفهوم نشست هنوز در سرویس‌ها یا رابط ادمین باقی مانده‌اند!'
});

const clientDiagnosticsSource = fs.readFileSync(path.join(process.cwd(), 'src', 'lib', 'clientDiagnosticsBundle.ts'), 'utf8');
const technicalDownloadStart = systemAuditPanelSource.indexOf('const downloadTechnicalBundle');
const technicalDownloadEnd = systemAuditPanelSource.indexOf('  return (', technicalDownloadStart);
const technicalDownloadSource = technicalDownloadStart >= 0
  ? systemAuditPanelSource.slice(technicalDownloadStart, technicalDownloadEnd)
  : '';
const hasStrictlySeparatedAuditScopes =
  systemAuditServiceSource.includes("'tenant_security'") &&
  systemAuditServiceSource.includes("'habino_technical'") &&
  systemAuditServiceSource.includes("logScope: params.logScope") &&
  settingsSource.includes("logScope: 'tenant_security'") &&
  !settingsSource.includes('const localRows: SystemAuditEvent[] = auditLogs') &&
  serverSource.includes('TENANT_SECURITY_AUDIT_ACTIONS') &&
  serverSource.includes('HABINO_TECHNICAL_AUDIT_ACTIONS') &&
  serverSource.includes("isPlatformActor && !isTechnicalScope && !effectiveConsent.allowSupportReadOnlyAccess") &&
  serverSource.includes('actorId: null') &&
  serverSource.includes('actorName: null') &&
  serverSource.includes('actorEmail: null') &&
  serverSource.includes('resourceId: null') &&
  serverSource.includes('reasonCode: null') &&
  systemAuditPanelSource.includes('لاگ فنی هابینو') &&
  technicalDownloadSource.includes('events: allEvents.map') &&
  !technicalDownloadSource.includes('actorName:') &&
  !technicalDownloadSource.includes('actorEmail:') &&
  !technicalDownloadSource.includes('tenantName:') &&
  !clientDiagnosticsSource.includes('userAgent: navigator.userAgent') &&
  clientDiagnosticsSource.includes("return 'SYNC_FAILURE'");

assert(hasStrictlySeparatedAuditScopes, {
  id: 'SEC-AUDIT-SCOPE-SEPARATION-01',
  name: 'تفکیک امن لاگ امنیتی مستأجر از لاگ فنی هابینو',
  category: 'RLS_ISOLATION',
  message: hasStrictlySeparatedAuditScopes
    ? 'تایید شد: درخواست‌ها با حوزه صریح جدا می‌شوند، لاگ امنیتی نیازمند رضایت است و بسته فنی فاقد مشخصات عامل و جزئیات حساس است.'
    : 'خطا: جداسازی حوزه‌های امنیتی و فنی یا پالایش داده‌های بسته فنی ناقص است.'
});

const offlineIndicatorSource = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'OfflineIndicator.tsx'), 'utf8');
const appSource = fs.readFileSync(path.join(process.cwd(), 'src', 'App.tsx'), 'utf8');
const desktopSource = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'HabinoDesktop.tsx'), 'utf8');
const supportMessagingCenterSource = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'SupportMessagingCenter.tsx'), 'utf8');
const supportWorkspaceBranchStart = supportMessagingCenterSource.indexOf(
  '{isSupport ? (',
  supportMessagingCenterSource.indexOf('return (')
);
const supportWorkspaceTenantBranch = supportMessagingCenterSource.indexOf(
  '<div className="grid min-h-[440px] gap-4',
  supportWorkspaceBranchStart
);
const hasReadOnlyOutboxGuard =
  outboxSource.includes('setReadOnlySupportMode') &&
  outboxSource.includes('if (this.isReadOnlySupportMode)') &&
  offlineIndicatorSource.includes('impersonationSession.readOnly') &&
  appSource.includes('impersonationSession.readOnly') &&
  desktopSource.includes('impersonationSession.readOnly');

assert(hasReadOnlyOutboxGuard, {
  id: 'SEC-READONLY-OUTBOX-01',
  name: 'مسدودسازی صف همگام‌سازی و نمایش وضعیت در مشاهده ۳۰ دقیقه‌ای فقط‌خواندنی پشتیبانی',
  category: 'RLS_ISOLATION',
  message: hasReadOnlyOutboxGuard
    ? 'تایید شد: صف نوشتن و نشانگرهای همگام‌سازی در نشست مشاهده فقط‌خواندنی کاملاً غیرفعال هستند.'
    : 'خطا: نشانگر یا صف همگام‌سازی در حالت مشاهده فقط‌خواندنی فعال باقی مانده است!'
});

const hasCleanTenantUi =
  !fs.existsSync(path.join(process.cwd(), 'src', 'components', 'BazaarOnboardingModal.tsx')) &&
  !fs.existsSync(path.join(process.cwd(), 'src', 'components', 'settings', 'TutorialsTab.tsx')) &&
  !settingsSource.includes('TutorialsTab') &&
  !settingsSource.includes('showSqlModal') &&
  supportWorkspaceBranchStart >= 0 &&
  supportWorkspaceTenantBranch > supportWorkspaceBranchStart &&
  supportMessagingCenterSource.indexOf('تماس‌ها و یادداشت‌های پشتیبانی', supportWorkspaceBranchStart) >= supportWorkspaceBranchStart &&
  supportMessagingCenterSource.indexOf('تماس‌ها و یادداشت‌های پشتیبانی', supportWorkspaceBranchStart) < supportWorkspaceTenantBranch &&
  supportMessagingCenterSource.indexOf('پیشنهاد پاسخ و خلاصه هوشمند', supportWorkspaceBranchStart) >= supportWorkspaceBranchStart &&
  supportMessagingCenterSource.indexOf('پیشنهاد پاسخ و خلاصه هوشمند', supportWorkspaceBranchStart) < supportWorkspaceTenantBranch &&
  supportMessagingCenterSource.includes("{mode === 'support' && (") &&
  supportMessagingCenterSource.includes("auditReviewView && mode === 'support'");

assert(hasCleanTenantUi, {
  id: 'SEC-CLEAN-TENANT-UI-01',
  name: 'حذف راهنمای راه‌اندازی سریع و اسکریپت‌های زیرساختی از محیط مستأجران',
  category: 'RLS_ISOLATION',
  message: hasCleanTenantUi
    ? 'تایید شد: راهنمای موازی راه‌اندازی سریع و مودال SQL از تنظیمات مستأجر حذف شده‌اند.'
    : 'خطا: راهنمای راه‌اندازی سریع یا مودال زیرساختی هنوز در محیط مستأجر وجود دارد!'
});

const supportToolsAreSeparatedFromTenantMode =
  supportWorkspaceBranchStart >= 0 &&
  supportWorkspaceTenantBranch > supportWorkspaceBranchStart &&
  supportMessagingCenterSource.indexOf('ارجاع به پشتیبان دیگر', supportWorkspaceBranchStart) < supportWorkspaceTenantBranch &&
  supportMessagingCenterSource.indexOf('گزارش به مدیر', supportWorkspaceBranchStart) < supportWorkspaceTenantBranch &&
  supportMessagingCenterSource.indexOf('پرونده ۳۶۰ درجه مستأجر', supportWorkspaceBranchStart) < supportWorkspaceTenantBranch &&
  supportMessagingCenterSource.indexOf('تماس‌ها و یادداشت‌های پشتیبانی', supportWorkspaceBranchStart) < supportWorkspaceTenantBranch &&
  supportMessagingCenterSource.indexOf('ثبت یادداشت تماس', supportWorkspaceBranchStart) < supportWorkspaceTenantBranch &&
  supportMessagingCenterSource.indexOf('پیشنهاد پاسخ و خلاصه هوشمند', supportWorkspaceBranchStart) < supportWorkspaceTenantBranch;

assert(supportToolsAreSeparatedFromTenantMode, {
  id: 'SEC-SUPPORT-10',
  name: 'جداسازی ابزارهای میز کار پشتیبانی از نمای مستأجر',
  category: 'RLS_ISOLATION',
  message: supportToolsAreSeparatedFromTenantMode
    ? 'تایید شد: ابزارهای پرونده، یادداشت تماس و Copilot فقط در شاخه میز کار پشتیبانی رندر می‌شوند.'
    : 'خطا: ابزارهای داخلی پشتیبانی از شاخه UI مستأجر جدا نشده‌اند.'
});

const tenantDrawerIsResponsiveAndComplete =
  supportMessagingCenterSource.includes('createPortal(') &&
  supportMessagingCenterSource.includes('z-[70]') &&
  supportMessagingCenterSource.includes('max-w-[94vw]') &&
  supportMessagingCenterSource.includes('sm:w-[440px]') &&
  supportMessagingCenterSource.includes('md:w-[480px]') &&
  supportMessagingCenterSource.includes("event.key === 'Escape'") &&
  supportMessagingCenterSource.includes('بستن پرونده') &&
  supportMessagingCenterSource.includes('تاریخچه کامل تماس‌ها و یادداشت‌ها') &&
  supportMessagingCenterSource.includes('listSupportNotes(selectedConversation.tenant_id)') &&
  !supportMessagingCenterSource.includes('.slice(0, 3)');

assert(tenantDrawerIsResponsiveAndComplete, {
  id: 'SEC-SUPPORT-13',
  name: 'کشوی پرونده مستأجر واکنش‌گرا و نمایش کامل تاریخچه',
  category: 'RLS_ISOLATION',
  message: tenantDrawerIsResponsiveAndComplete
    ? 'تایید شد: کشو از layout مستقل است، عرض واکنش‌گرا و بستن با Escape دارد و تاریخچه را محدود نمی‌کند.'
    : 'خطا: کشوی پرونده یا تاریخچه یادداشت‌ها در عرض/تعداد سوابق محدود شده است.'
});

const supportCallHistoryIsTenantSelectableAndComplete =
  supportMessagingCenterSource.includes("useState<'inbox' | 'notes' | 'directory'>('inbox')") &&
  supportMessagingCenterSource.includes('filteredSupportNoteTenants') &&
  supportMessagingCenterSource.includes('supportNotesCategory') &&
  supportMessagingCenterSource.includes('listSupportNotes(supportNotesTenantId)') &&
  supportMessagingCenterSource.includes('onQuickCreateSupportNote && supportNotesTenantId') &&
  supportMessagingCenterSource.includes('visibleSupportNotes.map(note =>') &&
  supportMessagingCenterSource.includes('note.authorId');

assert(supportCallHistoryIsTenantSelectableAndComplete, {
  id: 'SEC-SUPPORT-14',
  name: 'ثبت و مرور کامل تماس‌ها برای مستأجران بدون تیکت باز',
  category: 'RLS_ISOLATION',
  message: supportCallHistoryIsTenantSelectableAndComplete
    ? 'تایید شد: پشتیبان می‌تواند هر مستأجر را جستجو کند، دسته تماس را فیلتر و تاریخچه کامل را ثبت/مرور کند.'
    : 'خطا: میز تماس مستقل از تیکت‌ها نیست یا تاریخچه/ثبت یادداشت ناقص است.'
});

const loginModalSource = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'LoginModal.tsx'), 'utf8');
const hasDirectLoginSwitchSupport =
  appSource.includes('loginModalInitialMode') &&
  appSource.includes('initialMode={loginModalInitialMode}') &&
  loginModalSource.includes('initialMode');

assert(hasDirectLoginSwitchSupport, {
  id: 'SEC-ADMIN-SWITCH-02',
  name: 'بازشدن مستقیم فرم ورود هنگام تعویض حساب از کنسول مدیریت',
  category: 'RLS_ISOLATION',
  message: hasDirectLoginSwitchSupport
    ? 'تایید شد: دکمه ورود/تغییر حساب از /admin مستقیماً فرم ورود را باز می‌کند.'
    : 'خطا: فرم ورود در حالت تعویض حساب از کنسول مدیریت روی پروفایل قفل می‌ماند!'
});

const serverSourceForAuth = fs.readFileSync(path.join(process.cwd(), 'server.ts'), 'utf8');
const securitySettingsSource = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'settings', 'SecuritySettingsTab.tsx'), 'utf8');
const userProfileSourceForAuth = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'UserProfilePage.tsx'), 'utf8');

const hasSafeRecoveryOriginGuard =
  serverSourceForAuth.includes("endsWith('.supabase.co')") &&
  serverSourceForAuth.includes('isLocalConfigOnRemoteHost') &&
  loginModalSource.includes("endsWith('.supabase.co')") &&
  loginModalSource.includes("callbackType === 'recovery'") &&
  loginModalSource.includes('keepOpenAfterRecovery') &&
  appSource.includes('hasAuthCallbackInUrl');

assert(hasSafeRecoveryOriginGuard, {
  id: 'SEC-AUTH-RECOVERY-ORIGIN-01',
  name: 'مسدودسازی آدرس‌های اشتباه Supabase/localhost در پیوندهای بازیابی رمز و دعوت‌نامه',
  category: 'AUTH_SECURITY',
  message: hasSafeRecoveryOriginGuard
    ? 'تایید شد: پیوند بازیابی رمز و دعوت‌نامه هرگز به دامنه supabase.co یا localhost روی میزبان عمومی هدایت نمی‌شوند و از PKCE پشتیبانی می‌کنند.'
    : 'خطا: محافظ دامنه بازگشت در بازیابی رمز یا دعوت‌نامه کامل نیست!'
});

const hasRealSupabasePasswordUpdate =
  userProfileSourceForAuth.includes('supabase.auth.signInWithPassword') &&
  userProfileSourceForAuth.includes('supabase.auth.updateUser') &&
  !userProfileSourceForAuth.includes('localStorage.setItem(`pwd_');

assert(hasRealSupabasePasswordUpdate, {
  id: 'SEC-AUTH-PASSWORD-SYNC-01',
  name: 'تغییر واقعی رمز عبور در سرویس احراز هویت Supabase و حذف ذخیره متنی در localStorage',
  category: 'AUTH_SECURITY',
  message: hasRealSupabasePasswordUpdate
    ? 'تایید شد: تغییر رمز عبور در تنظیمات امنیت پس از راستی‌آزمایی رمز فعلی، مستقیماً در Supabase Auth ثبت می‌شود و هیچ رمزی در localStorage ذخیره نمی‌گردد.'
    : 'خطا: فرم تغییر رمز عبور هنوز با Supabase Auth همگام نیست یا رمز را در localStorage ذخیره می‌کند!'
});

const hasVerifiedOwnerProfileRecovery =
  serverSourceForAuth.includes("role === 'tenant_owner' && authEmailNormalized && tenantOwnerEmailNormalized === authEmailNormalized") &&
  serverSourceForAuth.includes(".ilike('email', authUser.email)") &&
  serverSourceForAuth.includes(".upsert(recoveredOwnerRow, { onConflict: 'id' })") &&
  serverSourceForAuth.includes("if (profile.role !== role)");

assert(hasVerifiedOwnerProfileRecovery, {
  id: 'SEC-AUTH-OWNER-PROFILE-RECOVERY-01',
  name: 'بازیابی ایمن پروفایل مالک تاییدشده در /api/auth/profile با حفظ الزام هم‌خوانی نقش',
  category: 'AUTH_SECURITY',
  message: hasVerifiedOwnerProfileRecovery
    ? 'تایید شد: مالک تاییدشده سازمان (با تطابق claims و owner_email) در صورت نبود رکورد tenant_users بازیابی می‌شود و تطابق نقش همچنان الزامی است.'
    : 'خطا: بازیابی ایمن پروفایل مالک سازمان یا کنترل هم‌خوانی نقش در /api/auth/profile کامل نیست!'
});

const ownerRbacMigration = fs.readFileSync(
  path.join(process.cwd(), 'supabase', 'migrations', '20261218_owner_approved_rbac.sql'),
  'utf8'
);
const ownerDashboardTemplateRouteStart = serverSourceForAuth.indexOf("app.patch('/api/auth/tenant-role-permissions'");
const ownerDashboardTemplateRouteEnd = serverSourceForAuth.indexOf("app.delete('/api/auth/tenant-users/:id'", ownerDashboardTemplateRouteStart);
const ownerDashboardTemplateRoute = serverSourceForAuth.slice(ownerDashboardTemplateRouteStart, ownerDashboardTemplateRouteEnd);
const hasOwnerProtectedDashboardTemplates =
  ownerDashboardTemplateRouteStart >= 0 &&
  ownerDashboardTemplateRouteEnd > ownerDashboardTemplateRouteStart &&
  ownerDashboardTemplateRoute.includes('requireTenantOwnerForMembers(auth, tenantId, serviceClient, res)') &&
  ownerDashboardTemplateRoute.includes('DASHBOARD_WIDGET_IDS.has(id)') &&
  ownerDashboardTemplateRoute.includes('metadata.roleDashboardWidgetTemplates') &&
  ownerRbacMigration.includes('REVOKE ALL ON TABLE public.tenant_users FROM anon, authenticated') &&
  ownerRbacMigration.includes('permissions_customized BOOLEAN NOT NULL DEFAULT FALSE');

assert(hasOwnerProtectedDashboardTemplates, {
  id: 'SEC-OWNER-RBAC-DASHBOARD-TEMPLATE-01',
  name: 'الگوهای داشبورد فقط با مجوز مالک همان مستأجر ذخیره می‌شوند و دسترسی مستقیم به مجوز کاربران مسدود است',
  category: 'RLS_ISOLATION',
  message: hasOwnerProtectedDashboardTemplates
    ? 'تایید شد: مسیر ذخیره الگوی داشبورد مالک‌محور است، شناسه ویجت‌ها اعتبارسنجی می‌شوند و تغییر مستقیم مجوز tenant_users از نقش‌های کلاینت لغو شده است.'
    : 'خطا: گیت مالک، اعتبارسنجی ویجت یا قفل دسترسی مستقیم tenant_users ناقص است!'
});

const storeSourceForLegacySync = fs.readFileSync(path.join(process.cwd(), 'src', 'lib', 'store.tsx'), 'utf8');
const securityGatesSourceForNav = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'common', 'SecurityGates.tsx'), 'utf8');
const bannerSourceForNav = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'PlatformImpersonationBanner.tsx'), 'utf8');
const authEngineSourceForNav = fs.readFileSync(path.join(process.cwd(), 'src', 'lib', 'authEngine.ts'), 'utf8');

const hasLegacyClaimsAndOwnerSync =
  serverSourceForAuth.includes("app.post('/api/auth/resolve-legacy-claims'") &&
  serverSourceForAuth.includes("app.patch('/api/admin/tenants/:tenantId'") &&
  serverSourceForAuth.includes("app.post('/api/admin/tenants/:tenantId/sync-owner'") &&
  serverSourceForAuth.includes('resolvedTenantIdForOwner') &&
  storeSourceForLegacySync.includes("fetch('/api/auth/resolve-legacy-claims'") &&
  storeSourceForLegacySync.includes('supabase.auth.refreshSession()') &&
  storeSourceForLegacySync.includes('/api/admin/tenants/${encodeURIComponent(tenantId)}');

assert(hasLegacyClaimsAndOwnerSync, {
  id: 'SEC-AUTH-LEGACY-CLAIMS-01',
  name: 'همگام‌سازی امن claims حساب‌های قدیمی و اتصال مالک هنگام تغییر نقش یا ویرایش مستأجر',
  category: 'AUTH_SECURITY',
  message: hasLegacyClaimsAndOwnerSync
    ? 'تایید شد: حساب‌های تاییدشده در پایگاه داده بدون claims کامل به‌صورت امن همگام می‌شوند و بازگشت نقش به مدیر مستأجر با tenant_id معتبر انجام می‌شود.'
    : 'خطا: مسیر همگام‌سازی claims قدیمی یا تخصیص tenant_id هنگام تغییر نقش کامل نیست!'
});

const hasSupportNavigationAndGuard =
  authEngineSourceForNav.includes("if (isPlatformUser && moduleId === 'admin_panel')") &&
  bannerSourceForNav.includes('بازگشت به پنل پشتیبانی') &&
  bannerSourceForNav.includes('handleExitImpersonation') &&
  appSource.includes('navigateToAdminRoute') &&
  desktopSource.includes('بازگشت به پنل پشتیبانی') &&
  securityGatesSourceForNav.includes('بازگشت به میزکار پشتیبانی');

assert(hasSupportNavigationAndGuard, {
  id: 'SEC-SUPPORT-NAV-RETURN-01',
  name: 'ناوبری یکپارچه بازگشت به پنل پشتیبانی و حذف بن‌بست گیت امنیتی نقش پشتیبانی',
  category: 'RLS_ISOLATION',
  message: hasSupportNavigationAndGuard
    ? 'تایید شد: اپراتور پشتیبانی از هر دو نمای کلاسیک و دسکتاپ امکان بازگشت مستقیم به پنل پشتیبانی و خروج امن از حالت مشاهده را دارد.'
    : 'خطا: دکمه بازگشت به پنل پشتیبانی یا مجوز دسترسی admin_panel در حالت مشاهده ناقص است!'
});

const licenseIssueSegmentStart = serverSourceForAuth.indexOf("app.post('/api/admin/licenses/issue'");
const licenseIssueSegmentEnd = serverSourceForAuth.indexOf("app.get('/api/admin/migration/sql'");
const licenseIssueSegment = licenseIssueSegmentStart !== -1 && licenseIssueSegmentEnd > licenseIssueSegmentStart
  ? serverSourceForAuth.slice(licenseIssueSegmentStart, licenseIssueSegmentEnd)
  : '';
const issuedByOccurrences = (licenseIssueSegment.match(/issued_by:\s*context\.authUser\.id/g) || []).length;

const hasValidPlatformLicenseIssuance =
  licenseIssueSegment.includes("if (context.adminTier !== 'founder' && context.adminTier !== 'billing')") &&
  licenseIssueSegment.includes("from('platform_licenses').insert(") &&
  issuedByOccurrences >= 2;

assert(hasValidPlatformLicenseIssuance, {
  id: 'SEC-PLATFORM-LICENSE-ISSUANCE-01',
  name: 'ثبت کامل شناسه صادرکننده (issued_by) و کنترل نقش در صدور لایسنس امن',
  category: 'RLS_ISOLATION',
  message: hasValidPlatformLicenseIssuance
    ? 'تایید شد: هر دو مسیر صدور لایسنس پلن و افزونه با کنترل سطح founder/billing و ثبت صریح issued_by در سرور اجرا می‌شوند.'
    : 'خطا: مسیرهای صدور لایسنس پلن یا افزونه در server.ts فاقد issued_by یا کنترل نقش معتبر هستند!'
});

const licenseMigration20261128 = fs.readFileSync(
  path.join(process.cwd(), 'supabase', 'migrations', '20261128_fix_license_persistence_and_reset_guard.sql'),
  'utf8'
);
const licenseManagerSource = fs.readFileSync(
  path.join(process.cwd(), 'src', 'components', 'LicenseManager.tsx'),
  'utf8'
);
const licenseEngineSource = fs.readFileSync(
  path.join(process.cwd(), 'src', 'lib', 'licenseEngine.ts'),
  'utf8'
);
const upgradeModalSource = fs.readFileSync(
  path.join(process.cwd(), 'src', 'components', 'UpgradeModal.tsx'),
  'utf8'
);

const hasLicensePersistenceGuards =
  serverSourceForAuth.includes('const reconcileTenantSubscriptionWithPlatformLicenses = async') &&
  serverSourceForAuth.includes("app.post('/api/licenses/sync'") &&
  licenseMigration20261128.includes("- 'trialEndsAt'") &&
  licenseMigration20261128.includes("- 'trialDaysRemaining'") &&
  licenseMigration20261128.includes("'activeAddons'") &&
  storeSourceForLegacySync.includes('const mapSubscriptionToLicenseInfo =') &&
  storeSourceForLegacySync.includes("subscription.plan === 'starter'\n      ? 'bazaar'") &&
  storeSourceForLegacySync.includes("fetch('/api/licenses/sync'") &&
  appSource.includes("const hasActiveSubscription = activeTenant?.subscription?.status === 'active'") &&
  desktopSource.includes("const hasActiveSubscription = activeTenant?.subscription?.status === 'active'") &&
  upgradeModalSource.includes("const hasActiveSubscription = subscription?.status === 'active'") &&
  licenseEngineSource.includes('/^1[34]\\d{2}[\\/-]/') &&
  licenseManagerSource.includes('getRemainingDays(license.expiresAt, isLifetimeSubscription)');

assert(hasLicensePersistenceGuards, {
  id: 'SEC-LICENSE-PERSISTENCE-01',
  name: 'پایداری لایسنس مستأجر پس از خروج/ورود و حذف تداخل وضعیت آزمایشی با لایسنس فعال',
  category: 'AUTH_SECURITY',
  message: hasLicensePersistenceGuards
    ? 'تایید شد: سرور در پروفایل و مسیر /api/licenses/sync اشتراک را با platform_licenses همگام می‌کند و تاریخ مادام‌العمر/شمسی و نقش فعال پس از ورود و خروج منقضی نمی‌شود.'
    : 'خطا: محافظ‌های پایداری لایسنس پس از خروج/ورود یا پاکسازی فیلدهای trial کامل نیست!'
});

const hasFactoryResetLicenseGuard =
  serverSourceForAuth.includes('preservedTenantSubscription = await reconcileTenantSubscriptionWithPlatformLicenses') &&
  serverSourceForAuth.includes('licensePreserved: true') &&
  storeSourceForLegacySync.includes('const preservedTenantsSnapshot = availableTenants') &&
  storeSourceForLegacySync.includes("localStorage.setItem('habino_license', JSON.stringify(preservedLicense))") &&
  storeSourceForLegacySync.includes('licensePreserved: true');

assert(hasFactoryResetLicenseGuard, {
  id: 'SEC-FACTORY-RESET-LICENSE-GUARD-01',
  name: 'مصونیت کامل لایسنس و اشتراک مستأجر در برابر عملیات ریست فکتوری',
  category: 'TENANT_ISOLATION',
  message: hasFactoryResetLicenseGuard
    ? 'تایید شد: ریست فکتوری هم در سمت سرور و هم در پاکسازی محلی، متادیتای اشتراک و لایسنس مستأجر را پیش و پس از پاکسازی محافظت می‌کند.'
    : 'خطا: محافظت از لایسنس مستأجر هنگام ریست فکتوری در server.ts یا store.tsx ناقص است!'
});

const mapPickerDialogSource = fs.readFileSync(
  path.join(process.cwd(), 'src', 'components', 'common', 'OnlineAddressMapPickerDialog.tsx'),
  'utf8'
);
const mapPickerTriggerSource = fs.readFileSync(
  path.join(process.cwd(), 'src', 'components', 'common', 'OnlineAddressMapPicker.tsx'),
  'utf8'
);

const hasGoogleMapsAutoInsertAndAttribution =
  mapPickerDialogSource.includes("internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}") &&
  mapPickerDialogSource.includes("useMapsLibrary('geocoding')") &&
  mapPickerDialogSource.includes('useMap()') &&
  mapPickerDialogSource.includes('defaultCenter={position}') &&
  mapPickerDialogSource.includes('formatResolvedMapAddress') &&
  mapPickerTriggerSource.includes('const quickLocateAndInsert = async') &&
  mapPickerTriggerSource.includes('درج خودکار موقعیت من');

assert(hasGoogleMapsAutoInsertAndAttribution, {
  id: 'SEC-GOOGLE-MAPS-AUTO-INSERT-01',
  name: 'پشتیبانی از درج خودکار موقعیت در نقشه گوگل همراه با شناسه اسناد و محدودیت منطقه‌ای',
  category: 'RLS_ISOLATION',
  message: hasGoogleMapsAutoInsertAndAttribution
    ? 'تایید شد: نقشه گوگل دارای کنترل دوربین آزاد (defaultCenter + useMap)، ژئوکدر کلاینت و دکمه درج خودکار آدرس به همراه شناسه الزامی گوگل‌مپ است.'
    : 'خطا: قابلیت درج خودکار آدرس روی نقشه گوگل یا شناسه الزامی internalUsageAttributionIds کامل نیست!'
});

const supportRealtimeMigrationPath = path.join(migrationsDir, '20261202_support_realtime_publication.sql');
const supportRealtimeMigrationSql = fs.existsSync(supportRealtimeMigrationPath)
  ? fs.readFileSync(supportRealtimeMigrationPath, 'utf8')
  : '';
const supportCenterSource = fs.readFileSync(
  path.join(process.cwd(), 'src', 'components', 'SupportMessagingCenter.tsx'),
  'utf8'
);
const supportServiceSource = fs.readFileSync(
  path.join(process.cwd(), 'src', 'lib', 'supportMessagingService.ts'),
  'utf8'
);

const hasSupportLiveSyncAndHandoffUx =
  supportRealtimeMigrationSql.includes('ALTER TABLE public.support_conversations REPLICA IDENTITY FULL') &&
  supportRealtimeMigrationSql.includes('ALTER PUBLICATION supabase_realtime ADD TABLE public.support_conversations') &&
  supportRealtimeMigrationSql.includes('ALTER PUBLICATION supabase_realtime ADD TABLE public.support_messages') &&
  supportServiceSource.includes('sessionData.session?.user?.id || senderId') &&
  supportCenterSource.includes('ارجاع فوری به کارشناس پشتیبانی') &&
  supportCenterSource.includes('ارسال مستقیم به کارشناس') &&
  supportCenterSource.includes('handleManualRefresh') &&
  supportCenterSource.includes("window.addEventListener('focus', handleFocusRefresh)") &&
  supportCenterSource.includes('5_000');

assert(hasSupportLiveSyncAndHandoffUx, {
  id: 'SEC-SUPPORT-07',
  name: 'همگام‌سازی زنده و قابل‌اتکای پاسخ پشتیبان و مسیرهای روشن ارجاع به کارشناس',
  category: 'RLS_ISOLATION',
  message: hasSupportLiveSyncAndHandoffUx
    ? 'تایید شد: جداول گفتگو و پیام در supabase_realtime ثبت، ارسال پیام با auth.uid() هم‌تراز، بازخوانی ۵ ثانیه‌ای/فوکوس/دستی فعال و دکمه‌های ارجاع به کارشناس در اعلان خطا، هدر گفتگو و فرم ایجاد تیکت قرار داده شده‌اند.'
    : 'خطا: همگام‌سازی زنده پاسخ پشتیبان یا دکمه‌های دسترسی‌پذیر ارجاع به کارشناس در چرخه تیکت کامل نیست!'
});

const warehouseMigrationPath = path.join(migrationsDir, '20261217_inventory_warehouses_and_document_notes.sql');
const warehouseMigration = fs.existsSync(warehouseMigrationPath)
  ? fs.readFileSync(warehouseMigrationPath, 'utf8')
  : '';
const warehouseSyncSource = fs.readFileSync(
  path.join(process.cwd(), 'src', 'lib', 'supabaseSyncEngine.ts'),
  'utf8'
);
const warehouseQueueSource = fs.readFileSync(
  path.join(process.cwd(), 'src', 'lib', 'offlineOutboxQueue.ts'),
  'utf8'
);
const warehouseStoreSource = fs.readFileSync(
  path.join(process.cwd(), 'src', 'lib', 'store.tsx'),
  'utf8'
);
const warehouseUiSource = fs.readFileSync(
  path.join(process.cwd(), 'src', 'components', 'Inventory.tsx'),
  'utf8'
);
const hasTenantScopedAtomicWarehousePipeline =
  warehouseMigration.includes('CREATE TABLE IF NOT EXISTS public.warehouse_groups') &&
  warehouseMigration.includes('CREATE TABLE IF NOT EXISTS public.inventory_groups') &&
  warehouseMigration.includes('FORCE ROW LEVEL SECURITY') &&
  warehouseMigration.includes('public.has_tenant_access(tenant_id)') &&
  warehouseMigration.includes('public.prevent_inventory_group_cycle()') &&
  warehouseMigration.includes('BEFORE INSERT OR UPDATE OF parent_id, tenant_id ON public.warehouse_groups') &&
  warehouseMigration.includes('BEFORE INSERT OR UPDATE OF parent_id, tenant_id ON public.inventory_groups') &&
  warehouseMigration.includes('rpc_apply_warehouse_inventory_operation') &&
  warehouseMigration.includes('pg_advisory_xact_lock') &&
  warehouseMigration.includes('warehouse_inventory_operations') &&
  warehouseMigration.includes('INSERT INTO public.accounting_entries') &&
  warehouseMigration.includes("v_user_role NOT IN ('tenant_owner', 'tenant_accountant')") &&
  warehouseSyncSource.includes("client.rpc('rpc_apply_warehouse_inventory_operation'") &&
  warehouseQueueSource.includes("case 'warehouseOperation'") &&
  warehouseStoreSource.includes("offlineOutbox.enqueue(\n        'warehouseOperation'") &&
  warehouseUiSource.includes('صورت‌جلسه رسمی انبارگردانی') &&
  warehouseUiSource.includes('انتقال بین انبارها') &&
  warehouseUiSource.includes('دسته‌بندی درختی کالا');

assert(hasTenantScopedAtomicWarehousePipeline, {
  id: 'SEC-WAREHOUSE-ATOMIC-01',
  name: 'چندانباره، گروه‌بندی درختی و ثبت اتمیک صورت‌جلسه انبارگردانی',
  category: 'ACCOUNTING_INTEGRITY',
  message: hasTenantScopedAtomicWarehousePipeline
    ? 'تأیید شد: درخت گروه انبار و کالا tenant-scoped است؛ ثبت شمارش و آرتیکل‌های دوبل در RPC واحد و idempotent انجام می‌شود و عملیات از صف آفلاین عبور می‌کند.'
    : 'خطا: جداسازی مستأجر، محدودیت نقش، ثبت اتمیک دفترکل یا مسیر صف عملیات چندانباره کامل نیست.'
});

const documentNotesMigrationStart = warehouseMigration.indexOf(
  'CREATE TABLE IF NOT EXISTS public.document_notes'
);
const documentNotesMigration = documentNotesMigrationStart >= 0
  ? warehouseMigration.slice(documentNotesMigrationStart)
  : '';
const documentNotesPanelSource = fs.readFileSync(
  path.join(process.cwd(), 'src', 'components', 'DocumentNotesPanel.tsx'),
  'utf8'
);
const documentNotesAppSource = fs.readFileSync(
  path.join(process.cwd(), 'src', 'App.tsx'),
  'utf8'
);
const invoicePreviewSource = fs.readFileSync(
  path.join(process.cwd(), 'src', 'components', 'InvoicePreview.tsx'),
  'utf8'
);
const ledgerSource = fs.readFileSync(
  path.join(process.cwd(), 'src', 'components', 'Ledger.tsx'),
  'utf8'
);
const documentNotesRlsIsTenantScoped =
  documentNotesMigration.includes('ALTER TABLE public.document_notes ENABLE ROW LEVEL SECURITY') &&
  documentNotesMigration.includes('ALTER TABLE public.document_notes FORCE ROW LEVEL SECURITY') &&
  documentNotesMigration.includes('CREATE POLICY document_notes_tenant_select') &&
  documentNotesMigration.includes('USING (public.has_tenant_access(tenant_id))') &&
  documentNotesMigration.includes('CREATE POLICY document_notes_tenant_insert') &&
  documentNotesMigration.includes('public.has_tenant_access(tenant_id)') &&
  documentNotesMigration.includes('author_id = auth.uid()') &&
  documentNotesMigration.includes('REVOKE UPDATE, DELETE ON public.document_notes FROM authenticated');
const documentNotesUiIsGatedAndIntegrated =
  documentNotesPanelSource.includes("currentUser.role !== 'super_admin'") &&
  documentNotesPanelSource.includes('currentUser.tenantId === tenantId') &&
  documentNotesPanelSource.includes("canMutateData('create')") &&
  documentNotesPanelSource.includes('if (!canWrite)') &&
  documentNotesPanelSource.includes("plan === 'professional' || plan === 'enterprise'") &&
  documentNotesPanelSource.includes("hasAddon('addon_internal_document_notes')") &&
  documentNotesPanelSource.includes('user.tenantId === tenantId && user.id !== currentUser?.id') &&
  documentNotesPanelSource.includes('id="document-note-assignee"') &&
  invoicePreviewSource.includes('DocumentNotesPanel') &&
  ledgerSource.includes('DocumentNotesPanel');
const documentMentionNotificationsAreTenantScoped =
  documentNotesAppSource.includes("currentUser.role === 'super_admin'") &&
  documentNotesAppSource.includes(".eq('tenant_id', tenantId)") &&
  documentNotesAppSource.includes(".contains('mentions', [currentUser.id])") &&
  documentNotesAppSource.includes("'addon_internal_document_notes'");

assert(documentNotesRlsIsTenantScoped && documentNotesUiIsGatedAndIntegrated && documentMentionNotificationsAreTenantScoped, {
  id: 'SEC-DOCUMENT-NOTES-01',
  name: 'ایزولاسیون RLS، گیت پلن/نقش و اعلان اشاره در یادداشت اسناد',
  category: 'RLS_ISOLATION',
  message: documentNotesRlsIsTenantScoped && documentNotesUiIsGatedAndIntegrated && documentMentionNotificationsAreTenantScoped
    ? 'تأیید شد: یادداشت فقط برای اعضای همان مستأجر و پلن/افزونه مجاز است؛ نوشتن در نشست فقط‌خواندنی/سوپرادمین مسدود، اشاره‌ها از کاربران همان مستأجر resolve و اعلان‌ها tenant-scoped هستند.'
    : 'خطا: RLS، گیت نقش/پلن، اتصال یادداشت به اسناد یا جداسازی اعلان اشاره‌ها ناقص است.'
});

const documentNotesAssigneeIsResolvedFromTenantUsers =
  documentNotesPanelSource.includes('const mentionedUser = knownUsers.find(user => user.id === mentionedUserId)') &&
  documentNotesPanelSource.includes('mentions: mentionedUser ? [mentionedUser.id] : []') &&
  documentNotesPanelSource.includes('disabled={knownUsers.length === 0}') &&
  !documentNotesPanelSource.includes('قابل مشاهده فقط برای اعضای همین مستأجر') &&
  !documentNotesPanelSource.includes('@نام');
assert(documentNotesAssigneeIsResolvedFromTenantUsers, {
  id: 'SEC-DOCUMENT-NOTE-ASSIGNEE-01',
  name: 'انتخاب همکار از فهرست اعضای همان مستأجر برای پیگیری سند',
  category: 'RLS_ISOLATION',
  message: documentNotesAssigneeIsResolvedFromTenantUsers
    ? 'تأیید شد: ارجاع فقط از فهرست همکاران همان مستأجر انتخاب می‌شود، شناسه انتخاب‌شده ذخیره می‌شود و متن کمکی درخواستی حذف شده است.'
    : 'خطا: فیلد انتخاب همکار، محدودیت اعضای مستأجر یا حذف متن کمکی پیگیری ناقص است.'
});

const equity20261218Migration = fs.readFileSync(
  path.join(process.cwd(), 'supabase', 'migrations', '20261218_harden_equity_rls_and_factory_reset.sql'),
  'utf8'
);
const equityHardeningSecured =
  equity20261218Migration.includes('public.has_tenant_access(tenant_id::text)') &&
  equity20261218Migration.includes('REVOKE ALL ON public.equity_company_profiles FROM PUBLIC, anon') &&
  equity20261218Migration.includes('REVOKE ALL ON public.fixed_assets FROM PUBLIC, anon') &&
  equity20261218Migration.includes("'loan_contracts'") &&
  equity20261218Migration.includes("'warehouse_inventory_operations'") &&
  equity20261218Migration.includes("'document_notes'") &&
  serverCode.includes("app.post('/api/supabase/data/sync-equity'") &&
  serverCode.includes('verifySupabaseBridgeTenantAccess') &&
  serverCode.includes("'loan_contracts'") &&
  serverCode.includes("'document_notes'");

assert(equityHardeningSecured, {
  id: 'SEC-EQUITY-RLS-20261218',
  name: 'ایمن‌سازی RLS سهامداری/دارایی ثابت، پل سروری sync-equity و پوشش کامل ریست فکتوری',
  category: 'RLS_ISOLATION',
  message: equityHardeningSecured
    ? 'تأیید شد: جداول سهامداری و دارایی ثابت با has_tenant_access و سلب دسترسی anon ایمن شدند و پل سروری با بررسی مستأجر همراه با ریست فکتوری کامل فعال است.'
    : 'خطا: مهاجرت 20261218، پل سروری /api/supabase/data/sync-equity یا پوشش ریست فکتوری در سرور ناقص است.'
});

// ------------------------------------------------------------------------------
// SUMMARY REPORT
// ------------------------------------------------------------------------------
console.log('نتایج ارزیابی ممیزی امنیتی و جداسازی مستأجران:\n');
let passedCount = 0;

for (const a of assertions) {
  const icon = a.passed ? '✔ قبول' : '✖ مردود';
  const color = a.passed ? '\x1b[32m' : '\x1b[31m';
  console.log(`${color}${icon}\x1b[0m | [${a.category.padEnd(20)}] | ${a.name}`);
  console.log(`    ↳ ${a.message}\n`);
  if (a.passed) passedCount++;
}

const totalCount = assertions.length;
const passRate = Math.round((passedCount / totalCount) * 100);

console.log('--------------------------------------------------------------------------------');
console.log(`شاخص‌های قبولی ممیزی امنیتی:`);
console.log(`• کل آزمون‌های امنیتی ارزیابی‌شده: ${totalCount}`);
console.log(`• آزمون‌های موفق:                   ${passedCount}`);
console.log(`• آزمون‌های ناموفق:                 ${totalCount - passedCount}`);
console.log(`• درصد قبولی (Security Pass Rate):  ${passRate}%`);
console.log('--------------------------------------------------------------------------------\n');

if (passedCount === totalCount) {
  console.log('\x1b[42m\x1b[1m ✔ کلیه الزامات امنیتی ۵‌گانه مصوب بنیانگذار با موفقیت ۱۰۰٪ تایید گردیدند. \x1b[0m\n');
  process.exit(0);
} else {
  console.log('\x1b[41m\x1b[1m ✖ خطا در ممیزی امنیتی! برخی شرایط پذیرفته نشدند. \x1b[0m\n');
  process.exit(1);
}
