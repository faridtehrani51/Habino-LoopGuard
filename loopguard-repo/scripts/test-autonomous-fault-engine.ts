#!/usr/bin/env tsx
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  runFullAutonomousFaultAudit
} from '../src/lib/autonomousFaultDetectionEngine';
import { runCrossModuleReconciliation } from '../src/lib/crossModuleReconciliationEngine';
import {
  clearCrossModuleWatchdogHistory,
  evaluateSilentCrossModuleWatchdog,
  getCrossModuleWatchdogHistory,
  resetCrossModuleWatchdogThrottleForTests
} from '../src/lib/crossModuleWatchdog';
import { HabinoAccountingKernel } from '../src/lib/accountingKernel';
import { isValidUuid } from '../src/lib/accountingEntryNormalization';
import { Client, InventoryItem, Invoice } from '../src/types';

// Polyfill localStorage for CLI execution
const memoryStorage = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (key: string) => memoryStorage.get(key) ?? null,
  setItem: (key: string, val: string) => {
    memoryStorage.set(key, String(val));
  },
  removeItem: (key: string) => {
    memoryStorage.delete(key);
  },
  clear: () => {
    memoryStorage.clear();
  },
  get length() {
    return memoryStorage.size;
  },
  key: (index: number) => Array.from(memoryStorage.keys())[index] ?? null
};

const TENANT = 'tenant-auto-fault-test';

function main() {
  console.log('\n=== موتور عیب‌یابی اتوماتیک ۴لایه هابینو (CLI & CI Gate) ===');

  const client: Client = {
    id: HabinoAccountingKernel.generateUUID(),
    tenantId: TENANT,
    name: 'مشتری تست عیب‌یابی',
    phone: '09121112233',
    type: 'individual',
    balance: 0
  };
  const sku: InventoryItem = {
    id: HabinoAccountingKernel.generateUUID(),
    tenantId: TENANT,
    code: 'AFD-100',
    name: 'تجهیزات شبکه صنعتی',
    category: 'شبکه',
    type: 'good',
    unit: 'دستگاه',
    buyPrice: 5_000_000,
    sellPrice: 8_000_000,
    stock: 10,
    minStock: 2,
    metadata: { inventoryOpeningSource: { mode: 'opening_balance' } }
  };
  const openingEntries = HabinoAccountingKernel.createDoubleEntryForInventoryOpeningBalance(
    sku,
    TENANT,
    { mode: 'opening_balance' }
  );

  // ۱. اجرای کامل ۴ لایه عیب‌یابی روی وضعیت سالم با ۳۰۰ سناریوی فازی
  const cleanAudit = runFullAutonomousFaultAudit(
    {
      tenantId: TENANT,
      clients: [client],
      inventory: [sku],
      accountingEntries: openingEntries,
      invoices: [],
      transactions: [],
      checks: [],
      installments: [],
      projects: [],
      bankAccounts: []
    },
    { fuzzIterations: 300, fuzzSeed: 14050915 }
  );

  for (const layer of cleanAudit.layers) {
    console.log(
      `  [${layer.status.toUpperCase()}] ${layer.titleFa} -> ${layer.passedCount}/${layer.probes.length} (${layer.durationMs}ms)`
    );
    if (layer.status !== 'pass') {
      layer.probes.filter(p => p.status !== 'pass').forEach(p => {
        console.error(`     ✖ ${p.id}: ${p.summaryFa}`, p.details);
      });
    }
  }
  assert.equal(cleanAudit.criticalProbes, 0, 'اجرای تمیز موتور عیب‌یابی نباید هیچ خطای بحرانی داشته باشد');
  assert.equal(cleanAudit.warningProbes, 0, 'اجرای تمیز موتور عیب‌یابی نباید هیچ هشدار غیرمنتظره‌ای داشته باشد');
  assert.equal(cleanAudit.liveCrossModuleReport.totalChecks, 21, 'ممیزی عرضی باید ۲۱ کنترل فعال داشته باشد');
  const installmentRoundTrip = cleanAudit.layers
    .find(layer => layer.id === 'layer1_sync_roundtrip')
    ?.probes.find(probe => probe.id === 'l1_installment_bank_payment_cardex_sync_roundtrip');
  assert.equal(installmentRoundTrip?.status, 'pass', 'قسط بانکی باید از fallback تا کارتکس بدون خطا عبور کند');
  const fuzzInstallmentProbe = cleanAudit.layers
    .find(layer => layer.id === 'layer2_formula_fuzz')
    ?.probes.find(probe => probe.id === 'l2_fuzz_stateful_wma_gl_invariants');
  assert.match(fuzzInstallmentProbe?.summaryFa || '', /\(\d+ وصول قسط بانکی\)/);
  assert.ok(
    Number(fuzzInstallmentProbe?.summaryFa.match(/\((\d+) وصول قسط بانکی\)/)?.[1]) > 0,
    'فازی مرحله‌ای باید حداقل یک وصول قسط بانکی را اجرا کند'
  );

  // ۲. آزمون تزریق خطا: صفرشدن مبلغ نهایی فاکتور + تکرار شماره فاکتور + ردیف گسسته از SKU
  const brokenInvoices: Invoice[] = [
    {
      id: HabinoAccountingKernel.generateUUID(),
      tenantId: TENANT,
      invoiceNumber: 'DUP-101',
      clientId: client.id,
      clientName: client.name,
      type: 'sale',
      status: 'pending',
      template: 'professional',
      date: '1405/02/10',
      items: [
        {
          id: 'l-broken-1',
          description: sku.name,
          quantity: 1,
          unitPrice: 8_000_000,
          discount: 0,
          taxRate: 10,
          total: 8_800_000
        }
      ],
      subtotal: 8_000_000,
      totalDiscount: 0,
      totalTax: 0,
      grandTotal: 0,
      amountPaid: 0,
      remainingAmount: 8_800_000
    },
    {
      id: HabinoAccountingKernel.generateUUID(),
      tenantId: TENANT,
      invoiceNumber: 'DUP-101',
      clientId: client.id,
      clientName: client.name,
      type: 'sale',
      status: 'pending',
      template: 'professional',
      date: '1405/02/10',
      items: [],
      subtotal: 1_000_000,
      totalDiscount: 0,
      totalTax: 100_000,
      grandTotal: 1_100_000,
      amountPaid: 0,
      remainingAmount: 1_100_000
    }
  ];
  const brokenRecon = runCrossModuleReconciliation({
    tenantId: TENANT,
    clients: [client],
    inventory: [sku],
    invoices: brokenInvoices,
    accountingEntries: openingEntries
  });
  assert.equal(
    brokenRecon.checks.find(c => c.id === 'invoice_formula_totals_integrity')?.status,
    'critical',
    'باید صفرشدن مبلغ کل فاکتور را در چک ۱۸ کشف کند'
  );
  assert.equal(
    brokenRecon.checks.find(c => c.id === 'invoice_number_uniqueness')?.status,
    'critical',
    'باید شماره فاکتور تکراری DUP-101 را در چک ۱۹ کشف کند'
  );
  assert.equal(
    brokenRecon.checks.find(c => c.id === 'inventory_opening_and_movement_integrity')?.status,
    'critical',
    'باید ردیف فاکتور بدون اتصال به SKU انبار را در چک ۲۰ کشف کند'
  );
  console.log('  [PASS] کشف اتوماتیک ۳ خطای تزریقی (صفرشدن مبلغ کل، شماره فاکتور تکراری و ردیف گسسته انبار) تأیید شد.');

  // ۳. آزمون ثبت تاریخچه بدون PII در پایشگر عملیات انبار و وجود Workflow CI
  resetCrossModuleWatchdogThrottleForTests();
  evaluateSilentCrossModuleWatchdog(
    {
      tenantId: TENANT,
      clients: [
        { id: 'c-secret', tenantId: TENANT, name: 'شخص فوق محرمانه تست', phone: '09129998877', type: 'individual', balance: 987_654_321 }
      ],
      inventory: [
        { ...sku, stock: -1 }
      ]
    },
    'ADD_INVENTORY_ITEM',
    { throttleMs: 0, emitTelemetry: false }
  );
  const history = getCrossModuleWatchdogHistory(TENANT);
  assert.equal(history.length, 1);
  assert.equal(history[0].triggerAction, 'ADD_INVENTORY_ITEM');
  const serializedHistory = JSON.stringify(history);
  assert.ok(!serializedHistory.includes('فوق محرمانه'), 'تاریخچه Watchdog نباید نام شخص را ذخیره کند');
  assert.ok(!serializedHistory.includes('987654321'), 'تاریخچه Watchdog نباید مبلغ ریالی را ذخیره کند');
  clearCrossModuleWatchdogHistory();

  const storeSource = fs.readFileSync(path.join(process.cwd(), 'src', 'lib', 'store.tsx'), 'utf8');
  assert.ok(storeSource.includes("scheduleSilentCrossModuleWatchdog(currentTenant, 'ADD_INVENTORY_ITEM')"));
  assert.ok(storeSource.includes("scheduleSilentCrossModuleWatchdog(currentTenant, 'UPDATE_INVENTORY_ITEM')"));
  assert.ok(storeSource.includes("scheduleSilentCrossModuleWatchdog(currentTenant, 'DELETE_INVENTORY_ITEM')"));

  const workflowPath = path.join(process.cwd(), '.github', 'workflows', 'habino-verify.yml');
  assert.ok(fs.existsSync(workflowPath), 'فایل دروازه CI در .github/workflows/habino-verify.yml باید وجود داشته باشد');

  const resetStoreSource = fs.readFileSync(path.join(process.cwd(), 'src', 'lib', 'store.tsx'), 'utf8');
  const resetServerSource = fs.readFileSync(path.join(process.cwd(), 'server.ts'), 'utf8');
  const resetStatusStart = resetServerSource.indexOf("app.get('/api/tenant/reset-status'");
  const resetStatusEnd = resetServerSource.indexOf('// Auth, Tenant Registration', resetStatusStart);
  const resetStatusSource = resetServerSource.slice(resetStatusStart, resetStatusEnd);
  const invalidTenantIds = ['tenant-main', 'all'];
  assert.ok(invalidTenantIds.every(tenantId => !isValidUuid(tenantId)));
  assert.ok(
    resetStatusSource.includes('if (serviceClient && isValidUuid(tenantId))'),
    '/api/tenant/reset-status must skip UUID-column queries for tenant-main and all'
  );
  assert.ok(
    resetStoreSource.includes('if (!isValidUuid(targetTenant))') &&
      /if\s*\(!isValidUuid\(targetTenant\)\)\s*\{\s*return false;\s*\}/.test(resetStoreSource) &&
      resetStoreSource.includes('if (!isValidUuid(activeTenantId)) return;'),
    'AutoBoot and cloud refresh must cleanly skip fabricated or unscoped tenant IDs'
  );
  assert.ok(
    resetStoreSource.includes('autoBootInFlightByTenant') &&
      resetStoreSource.includes('resetCheck.then(clearResetCheck, clearResetCheck)') &&
      resetStoreSource.includes('fullSync.then(clearFullSync, clearFullSync)'),
    'AutoBoot calls for the same tenant must share in-flight promises'
  );
  console.log('  [PASS] tenant-main/all reset probes skip UUID queries; valid UUID tenant paths remain guarded against duplicate boot requests.');

  console.log('  [PASS] اتصال Watchdog به عملیات انبار، محرمانگی تاریخچه و دروازه CI گیت‌هاب تأیید شد.');
  console.log('\n✅ AUTONOMOUS 4-LAYER FAULT DETECTION ENGINE VERIFIED CLEANLY.');
}

main();
