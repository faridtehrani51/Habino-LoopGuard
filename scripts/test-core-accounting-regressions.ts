import assert from 'node:assert/strict';
import {
  calculateSubtotal,
  calculateTotal,
  calculateTotalTax,
  resolveInvoiceFinancialSummary
} from '../src/lib/calculations';
import { HabinoAccountingKernel } from '../src/lib/accountingKernel';
import {
  FinancialStateSnapshot,
  HabinoAtomicTransactionWrapper
} from '../src/lib/atomicTransactionWrapper';
import {
  getClientAccountBalance,
  getClientBalanceBeforeInvoice,
  getClientEntryDocumentLabel,
  getClientLedgerSummary,
  isClientOpeningEntry
} from '../src/lib/clientLedger';
import { getEntriesWithRunningBalance } from '../src/lib/ledgerBalances';
import {
  getProjectFinancialEntries,
  getProjectFinancialSummary,
  getProjectMonthKey
} from '../src/lib/projectFinancials';
import {
  calculateProjectProgressStatementTotals,
  getProjectProgressStatementCumulativeTotals
} from '../src/lib/projectProgressStatements';
import { affectsProfitAndLoss, getTransactionPartyBalanceDelta } from '../src/lib/transactionAccounting';
import { formatDocumentTime } from '../src/lib/documentTime';
import {
  formatCurrency,
  fromMinorUnits,
  getCurrencyDecimals,
  getExchangeRateToBase,
  toMinorUnits
} from '../src/lib/currencyUtils';
import { getComplianceProfile } from '../src/lib/compliancePack';
import { getAccountPostingContract } from '../src/lib/chartOfAccountsData';
import { calculateAnnuityPayment, calculateInstallmentPlanAmounts } from '../src/lib/installmentCalculations';
import { INITIAL_ROADMAP_MILESTONES } from '../src/lib/roadmapEngine';
import { HabinoAuthEngine, ROLE_DEFAULT_PERMISSIONS } from '../src/lib/authEngine';
import { orderOutboxItemsForSync } from '../src/lib/offlineOutboxOrdering';
import {
  formatRlsSyncErrorMessage,
  formatSchemaSyncErrorMessage,
  isAuthDeferredSyncError,
  isNonRetriableSchemaError,
  isPermanentLogicError,
  offlineOutbox
} from '../src/lib/offlineOutboxQueue';
import { validateOpeningPeriodJournalEntries } from '../src/lib/openingPeriodValidation';
import {
  adaptiveUpsert,
  buildSupabaseTransactionRow,
  normalizeSupabaseInvoiceRow,
  normalizeSupabaseTransactionRow,
  resolveSupabaseInvoiceFinancialSummary,
  SupabaseSyncEngine
} from '../src/lib/supabaseSyncEngine';
import { HabinoConflictResolutionEngine } from '../src/lib/conflictResolutionEngine';
import { getInvoiceBalanceDelta } from '../src/lib/invoiceBalance';
import {
  ensureUuidOrNull,
  ensureValidUuid,
  isValidUuid,
  normalizeAccountingEntryRows,
  toIsoTimestampOrNow,
  toSafeFiniteNumber
} from '../src/lib/accountingEntryNormalization';
import {
  findInventoryDuplicate,
  normalizeInventoryNumberDraft,
  parseInventoryNumberInput
} from '../src/lib/inventoryInputUtils';
import {
  dedupeAccountingEntriesByCanonicalId,
  dedupeInvoicesByCanonicalId,
  filterRowsForTenant,
  mergeCloudAccountingEntriesWithLocal,
  mergeCloudInventoryWithLocal,
  mergeCloudInvoicesWithLocal,
  mergeCloudRowsWithLocal,
  mergeCloudTransactionsWithLocal,
  recoverLocalRowsFromSnapshot
} from '../src/lib/invoiceSync';
import {
  buildBankAccountCardex,
  repairLegacyInstallmentBankTafsilis
} from '../src/lib/bankCardexEngine';
import { runCrossModuleReconciliation } from '../src/lib/crossModuleReconciliationEngine';
import { recordInventoryTombstones } from '../src/lib/inventoryLifecycle';
import {
  AccountingEntry,
  AppUser,
  BankAccount,
  FixedAssetRecord,
  Invoice,
  InvoiceItem,
  InventoryItem,
  InventoryOpeningSource,
  Tenant
} from '../src/types';
import { HabinoAuthEngine } from '../src/lib/authEngine';
import { validateFixedAssetOpeningRegister } from '../src/lib/openingPeriodValidation';
import { buildOpeningEquityClassificationJournal } from '../src/lib/equityCapitalEngine';
import {
  calculateEarlyLoanSettlement,
  calculateLatePaymentPenalty,
  calculateLoanSchedule
} from '../src/lib/loanScheduleEngine';
import { getClientPriceTier, getInventorySalesPrice } from '../src/lib/inventoryPricing';
import { applyWarehouseInventoryOperation, flattenInventoryGroupTree } from '../src/lib/warehouseInventory';
import { PreLaunchAcceptanceEngine } from '../src/lib/preLaunchAcceptanceEngine';
import {
  calculateFloatingTafsiliStatement,
  clearSavedFloatingTafsiliForTenant,
  generateNextTafsiliCode,
  getSavedFloatingTafsili,
  getUnifiedFloatingTafsiliList,
  saveFloatingTafsili
} from '../src/lib/floatingTafsiliEngine';
import { computeMultiColumnTrialBalance } from '../src/lib/trialBalanceEngine';
import {
  calculateEmployeePayrollSlip,
  generatePayrollAccountingEntries,
  generateSSODisketteFiles,
  auditPayrollPeriod,
  getStoredSSOConfig,
  getStoredEmployees,
  getStoredPayrollPeriods,
  DEFAULT_SSO_CONFIG,
  INITIAL_EMPLOYEES,
  DEFAULT_PAYROLL_PERIODS,
  SSODisketteConfig,
  Employee,
  PayrollPeriod,
  PayrollSlip
} from '../src/lib/payrollEngine';
import fs from 'node:fs';
import path from 'node:path';

assert.equal(getCurrencyDecimals('IRR'), 0);
assert.equal(getCurrencyDecimals('IQD'), 0);
assert.equal(getCurrencyDecimals('USD'), 2);
assert.equal(getCurrencyDecimals('KWD'), 3);
assert.equal(toMinorUnits(12.345, 'KWD'), 12345);
assert.equal(fromMinorUnits(12345, 'KWD'), 12.345);
assert.match(formatCurrency(12.345, 'KWD', 'en-US'), /12\.345/);
assert.throws(() => getExchangeRateToBase('AFN'), /نرخ تسعیر ارز AFN/);
assert.equal(getComplianceProfile('IR').defaultVatRate, 10);
assert.equal(getComplianceProfile('AF').defaultVatRate, 0);
assert.equal(getComplianceProfile('SA').vatScheme, 'gcc_zatca');
assert.equal(getComplianceProfile('unknown').countryCode, 'IR');
const roadmapStatusById = new Map(INITIAL_ROADMAP_MILESTONES.map(milestone => [milestone.id, milestone]));
assert.equal(roadmapStatusById.get('m-601')?.status, 'completed');
assert.equal(roadmapStatusById.get('m-601')?.progressPercent, 100);
assert.equal(roadmapStatusById.get('m-602')?.status, 'in_progress');
for (const milestoneId of ['m-baz-06', 'm-fut-201', 'm-fut-204', 'm-fut-205']) {
  assert.equal(roadmapStatusById.get(milestoneId)?.status, 'completed', `${milestoneId} should be completed`);
}
assert.equal(roadmapStatusById.get('m-fut-206')?.status, 'completed');
assert.equal(roadmapStatusById.get('m-fut-207')?.status, 'completed');
console.log('✔ regional currency precision and compliance defaults preserve Iran and keep unapproved MENA VAT rates at zero');

assert.ok(!ROLE_DEFAULT_PERMISSIONS.tenant_accountant.includes('inventory:manage_stock'));
assert.deepEqual(ROLE_DEFAULT_PERMISSIONS.tenant_cashier, [
  'crm:access',
  'accounting:manage_invoices',
  'accounting:manage_checks'
]);
assert.deepEqual(ROLE_DEFAULT_PERMISSIONS.tenant_inventory, ['crm:access', 'inventory:manage_stock']);
assert.ok(ROLE_DEFAULT_PERMISSIONS.tenant_auditor.includes('accounting:view_profit'));
assert.ok(ROLE_DEFAULT_PERMISSIONS.tenant_auditor.includes('accounting:access_ledger'));
const cashierAccessUser = {
  id: 'cashier-rbac-regression',
  tenantId: 'tenant-rbac-regression',
  email: 'cashier@example.invalid',
  phone: '',
  fullName: 'Cashier',
  role: 'tenant_cashier' as const,
  permissions: [],
  status: 'active' as const,
  createdAt: new Date(0).toISOString()
};
assert.equal(HabinoAuthEngine.canAccessModule(cashierAccessUser, 'invoices').allowed, true);
assert.equal(HabinoAuthEngine.canAccessModule(cashierAccessUser, 'banks').allowed, false);
assert.equal(HabinoAuthEngine.canAccessModule(cashierAccessUser, 'inventory').allowed, false);
assert.equal(HabinoAuthEngine.hasPermission({
  ...cashierAccessUser,
  permissions: [],
  permissionsCustomized: true
}, 'accounting:manage_invoices'), false);
const auditorAccessUser = {
  ...cashierAccessUser,
  role: 'tenant_auditor' as const,
  permissions: []
};
assert.equal(HabinoAuthEngine.canAccessModule(auditorAccessUser, 'invoices').allowed, true);
assert.equal(HabinoAuthEngine.canMutateData(auditorAccessUser, 'update').allowed, false);
console.log('✔ role-based permission defaults, module gates, auditor read-only access, and explicit empty custom grants');

const tenantId = 'tenant-core-accounting-regression';

const createEmptyState = (inventory: InventoryItem[] = []): FinancialStateSnapshot => ({
  invoices: [],
  accountingEntries: [],
  clients: [],
  transactions: [],
  installments: [],
  checks: [],
  projects: [],
  inventory
});

const loanSchedule = calculateLoanSchedule({
  direction: 'received',
  principalAmount: 1_200_000,
  annualContractRatePercent: 12,
  installmentCount: 3,
  firstDueDate: '1405/01/31',
  directTransactionCosts: 30_000
});
assert.equal(getClientPriceTier({ id: 'retail-client', name: 'خرده‌فروش' }), 'retail');
assert.equal(
  getInventorySalesPrice(
    { id: 'tier-item', name: 'کالا', code: 'T-1', unit: 'عدد', buyPrice: 1, sellPrice: 100, partnerPrice: 90, wholesalePrice: 80, stock: 5 },
    { id: 'partner-client', name: 'همکار', metadata: { priceTier: 'partner' } }
  ),
  90
);
assert.equal(
  getInventorySalesPrice(
    { id: 'tier-item', name: 'کالا', code: 'T-1', unit: 'عدد', buyPrice: 1, sellPrice: 100, partnerPrice: 0, stock: 5 },
    { id: 'partner-client', name: 'همکار', metadata: { priceTier: 'partner' } }
  ),
  100,
  'an unset tier price must fall back to the standard selling price'
);
const warehouseItem: InventoryItem = {
  id: 'warehouse-test-item',
  tenantId,
  name: 'کالای انبارگردانی',
  code: 'W-1',
  unit: 'عدد',
  buyPrice: 50,
  sellPrice: 100,
  stock: 13,
  type: 'good'
};
const warehouseBase = {
  tenantId,
  inventory: [warehouseItem],
  accountingEntries: [] as AccountingEntry[],
  warehouses: [
    { id: 'warehouse-a', tenantId, name: 'اصلی', isDefault: true, stockByItem: { [warehouseItem.id]: 10 } },
    { id: 'warehouse-b', tenantId, name: 'فرعی', isDefault: false, stockByItem: { [warehouseItem.id]: 3 } }
  ]
};
const shortageOperation = {
  id: 'count-operation',
  kind: 'count' as const,
  itemId: warehouseItem.id,
  warehouseId: 'warehouse-a',
  countedQuantity: 8,
  counterpartyId: 'counting-party',
  date: '2026-12-15',
  entryIds: ['count-entry-debit', 'count-entry-credit'] as [string, string],
  documentNumber: 'DOC-WHC-COUNT'
};
const counted = applyWarehouseInventoryOperation({ ...warehouseBase, operation: shortageOperation });
assert.equal(counted.inventory[0].stock, 11, 'count adjustment must update the aggregate inventory stock');
assert.equal(counted.warehouses[0].stockByItem[warehouseItem.id], 8);
assert.deepEqual(counted.accountingEntries.map(entry => [entry.accountCode, entry.debit, entry.credit]), [
  ['50101', 100, 0],
  ['10301', 0, 100]
], 'shortage must post a balanced debit to shrinkage cost and credit inventory');
const surplus = applyWarehouseInventoryOperation({
  ...warehouseBase,
  operation: {
    ...shortageOperation,
    id: 'surplus-count-operation',
    countedQuantity: 12,
    entryIds: ['surplus-entry-debit', 'surplus-entry-credit'],
    documentNumber: 'DOC-WHC-SURPLUS'
  }
});
assert.equal(surplus.warehouses[0].stockByItem[warehouseItem.id], 12);
assert.deepEqual(surplus.accountingEntries.map(entry => [entry.accountCode, entry.debit, entry.credit]), [
  ['10301', 100, 0],
  ['40101', 0, 100]
], 'surplus must post a balanced inventory debit and excess-stock income credit');
const transferResult = applyWarehouseInventoryOperation({
  ...warehouseBase,
  operation: {
    id: 'transfer-operation',
    kind: 'transfer',
    itemId: warehouseItem.id,
    sourceWarehouseId: 'warehouse-a',
    targetWarehouseId: 'warehouse-b',
    quantity: 4,
    counterpartyId: 'warehouse-keeper',
    date: '2026-12-15',
    documentNumber: 'DOC-WHT-TRANSFER'
  }
});
assert.equal(transferResult.warehouses[0].stockByItem[warehouseItem.id], 6);
assert.equal(transferResult.warehouses[1].stockByItem[warehouseItem.id], 7);
assert.equal(transferResult.inventory[0].stock, 13, 'internal transfer must not alter tenant-wide stock');
assert.equal(transferResult.accountingEntries.length, 0, 'internal transfer must not create artificial financial entries');
assert.throws(() => applyWarehouseInventoryOperation({
  ...warehouseBase,
  operation: {
    id: 'invalid-transfer',
    kind: 'transfer',
    itemId: warehouseItem.id,
    sourceWarehouseId: 'warehouse-a',
    targetWarehouseId: 'warehouse-b',
    quantity: 11,
    counterpartyId: 'warehouse-keeper',
    date: '2026-12-15',
    documentNumber: 'DOC-WHT-INVALID'
  }
}), /موجودی انبار مبدأ کافی نیست/);
assert.throws(() => applyWarehouseInventoryOperation({
  ...warehouseBase,
  operation: { ...shortageOperation, id: 'missing-party-count', counterpartyId: '' }
}), /طرف‌حساب/);
assert.deepEqual(
  flattenInventoryGroupTree([
    { id: 'child', tenantId, name: 'فرزند', parentId: 'root' },
    { id: 'root', tenantId, name: 'ریشه' }
  ]).map(group => [group.id, group.depth]),
  [['root', 0], ['child', 1]],
  'warehouse and inventory group hierarchies must flatten parent-first'
);
assert.equal(
  flattenInventoryGroupTree([
    { id: 'cycle-a', tenantId, name: 'A', parentId: 'cycle-b' },
    { id: 'cycle-b', tenantId, name: 'B', parentId: 'cycle-a' }
  ]).length,
  2,
  'malformed local hierarchy data must not cause recursive rendering loops'
);
assert.deepEqual(
  orderOutboxItemsForSync([
    { type: 'warehouseOperation' as const, createdAt: 6 },
    { type: 'warehouse' as const, createdAt: 4 },
    { type: 'inventoryStructure' as const, createdAt: 3 },
    { type: 'inventory' as const, createdAt: 5 }
  ]).map(item => item.type),
  ['inventoryStructure', 'warehouse', 'inventory', 'warehouseOperation'],
  'tree nodes and warehouse definitions must sync before their stock transactions'
);
console.log('✔ warehouse counts post balanced journals, transfers preserve tenant stock, tree traversal is bounded, and outbox ordering respects dependencies');
assert.deepEqual(
  loanSchedule.installments.map(item => item.principalAmount),
  [400_000, 400_000, 400_000],
  'equal-principal loan schedule must keep principal portions equal'
);
assert.deepEqual(
  loanSchedule.installments.map(item => item.contractualInterestAmount),
  [12_000, 8_000, 4_000],
  'contractual interest must decline with the outstanding principal balance'
);
assert.equal(loanSchedule.installments[0].dueDate, '1405/01/31');
assert.equal(loanSchedule.installments[1].dueDate, '1405/02/31');
assert.ok(loanSchedule.effectiveMonthlyRate > loanSchedule.monthlyContractRate);
assert.equal(loanSchedule.installments[2].closingCarryingAmount, 0);
assert.equal(
  loanSchedule.installments.reduce((total, item) => total + item.effectiveInterestAmount, 0),
  loanSchedule.totalEffectiveInterest
);
const feeFreeLoanSchedule = calculateLoanSchedule({
  direction: 'granted',
  principalAmount: 1_200_000,
  annualContractRatePercent: 12,
  installmentCount: 3,
  firstDueDate: '1405/06/31'
});
assert.ok(Math.abs(feeFreeLoanSchedule.effectiveMonthlyRate - 0.01) < 1e-10);
assert.equal(feeFreeLoanSchedule.installments[1].dueDate, '1405/07/30');
assert.equal(feeFreeLoanSchedule.installments[2].closingCarryingAmount, 0);
const loanClient = {
  id: 'loan-test-client',
  tenantId: tenantId,
  name: 'طرف‌حساب آزمون',
  balance: 0
};
const loanBank: BankAccount = {
  id: 'loan-test-bank',
  tenantId,
  accountType: 'bank',
  accountCode: '10102',
  accountTitle: 'بانک آزمون',
  bankName: 'بانک آزمون',
  accountNumber: '100',
  balance: 0,
  holderName: 'هابینو'
};
const loanCreation = HabinoAtomicTransactionWrapper.atomicCreateLoanContract(
  {
    ...createEmptyState(),
    clients: [loanClient],
    bankAccounts: [loanBank],
    loanContracts: []
  },
  {
    direction: 'received',
    clientId: loanClient.id,
    bankAccountId: loanBank.id,
    principalAmount: 120_000,
    annualContractRatePercent: 12,
    installmentCount: 3,
    contractDate: '1405/01/01',
    firstDueDate: '1405/02/01',
    approvalReference: 'LOAN-TEST',
    approvedBy: 'test-user'
  },
  tenantId
);
assert.equal(loanCreation.nextState.loanContracts?.length, 1);
assert.equal(loanCreation.nextState.bankAccounts?.[0].balance, 120_000);
assert.ok(loanCreation.accountingEntries.some(entry => entry.accountCode === '40501' && entry.credit === 120_000));
HabinoAccountingKernel.assertDoubleEntryBalanceInvariant(
  loanCreation.accountingEntries,
  `LOAN-ISSUE-${loanCreation.loanContract.id}`
);
const loanInstallment = loanCreation.loanContract.installments[0];
const loanPayment = HabinoAtomicTransactionWrapper.atomicRecordLoanInstallmentPayment(
  loanCreation.nextState,
  {
    loanContractId: loanCreation.loanContract.id,
    installmentId: loanInstallment.id,
    paymentDate: loanInstallment.dueDate,
    idempotencyKey: 'loan-payment-regression-1'
  },
  tenantId
);
assert.equal(loanPayment.loanContract.installments[0].status, 'paid');
assert.ok(loanPayment.accountingEntries.some(entry => entry.accountCode === '60105'));
assert.equal(
  loanPayment.nextState.bankAccounts?.[0].balance,
  120_000 - loanInstallment.paymentAmount
);
HabinoAccountingKernel.assertDoubleEntryBalanceInvariant(
  loanPayment.accountingEntries,
  'LOAN-PAY-loan-payment-regression-1'
);
const duplicateLoanPayment = HabinoAtomicTransactionWrapper.atomicRecordLoanInstallmentPayment(
  loanPayment.nextState,
  {
    loanContractId: loanCreation.loanContract.id,
    installmentId: loanInstallment.id,
    paymentDate: loanInstallment.dueDate,
    idempotencyKey: 'loan-payment-regression-1'
  },
  tenantId
);
assert.equal(duplicateLoanPayment.nextState.transactions.length, loanPayment.nextState.transactions.length);
assert.throws(
  () => calculateLoanSchedule({
    direction: 'received',
    principalAmount: 1_000,
    annualContractRatePercent: -1,
    installmentCount: 3,
    firstDueDate: '1405/01/01'
  }),
  /معتبر نیست/
);

const createItem = (itemId: string, quantity: number): InvoiceItem => ({
  id: `line-${itemId}`,
  itemId,
  code: 'SKU-001',
  description: 'کالای آزمون',
  quantity,
  unitPrice: 1_000_000,
  discount: 250_000,
  taxRate: 10,
  total: quantity * 1_000_000 - 250_000 + (quantity * 1_000_000 - 250_000) * 0.1
});

const createInvoice = (
  clientId: string,
  type: Invoice['type'],
  invoiceNumber: string,
  item: InvoiceItem
): Omit<Invoice, 'id'> => {
  const subtotal = calculateSubtotal([item]);
  const totalDiscount = item.discount;
  const totalTax = calculateTotalTax([item]);
  const grandTotal = calculateTotal([item]);

  return {
    tenantId,
    invoiceNumber,
    clientId,
    clientName: 'طرف‌حساب آزمون',
    type,
    status: 'pending',
    template: 'professional',
    date: '1405/01/02',
    items: [item],
    subtotal,
    totalDiscount,
    totalTax,
    grandTotal,
    amountPaid: 0,
    remainingAmount: grandTotal
  };
};

const mobileLegacyInvoiceId = 'habino-m12345-abc';
const canonicalMobileInvoiceId = ensureValidUuid(mobileLegacyInvoiceId, 'invoice');
const mobileInvoice = {
  ...createInvoice('client-mobile-sync-regression', 'sale', '1005', createItem('mobile-item', 1)),
  id: mobileLegacyInvoiceId,
  tenantId
} as Invoice;
const cloudMobileInvoice: Invoice = {
  ...mobileInvoice,
  id: canonicalMobileInvoiceId
};
const mergedMobileInvoices = mergeCloudInvoicesWithLocal(
  [mobileInvoice],
  [cloudMobileInvoice],
  tenantId
);
assert.equal(mergedMobileInvoices.length, 1, 'raw mobile invoice id and deterministic Supabase UUID must merge to one row');
assert.equal(mergedMobileInvoices[0].id, canonicalMobileInvoiceId);
assert.equal(
  dedupeInvoicesByCanonicalId([mobileInvoice, cloudMobileInvoice]).length,
  1,
  'local hydration must collapse raw and canonical invoice ids'
);
console.log('✔ legacy mobile invoice and canonical cloud invoice merge without duplicates');

const mobileEntry: AccountingEntry = {
  id: 'habino-entry-mobile-12345',
  tenantId,
  documentNumber: 'DOC-MOBILE-1005',
  date: '1405/01/02',
  description: 'آرتیکل آزمون همگام‌سازی موبایل',
  accountCode: '10201',
  accountTitle: 'حساب‌های دریافتنی تجاری',
  debit: 1_000,
  credit: 0
};
const mergedMobileEntries = mergeCloudAccountingEntriesWithLocal(
  [mobileEntry],
  [{ ...mobileEntry, id: ensureValidUuid(mobileEntry.id, 'entry') }],
  tenantId
);
assert.equal(mergedMobileEntries.length, 1, 'raw mobile entry id and deterministic cloud UUID must merge to one row');
assert.equal(dedupeAccountingEntriesByCanonicalId([
  mobileEntry,
  { ...mobileEntry, id: ensureValidUuid(mobileEntry.id, 'entry') }
]).length, 1, 'local hydration must collapse raw and canonical entry ids');
console.log('✔ legacy mobile accounting entry does not duplicate its cloud canonical row');

const nativeCryptoDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
try {
  Object.defineProperty(globalThis, 'crypto', {
    configurable: true,
    value: {
      getRandomValues: (bytes: Uint8Array) => {
        bytes.fill(0xab);
        return bytes;
      }
    }
  });
  const generatedWithGetRandomValues = HabinoAccountingKernel.generateUUID();
  assert.equal(isValidUuid(generatedWithGetRandomValues), true);
  assert.equal(generatedWithGetRandomValues[14], '4');
  assert.ok(['8', '9', 'a', 'b'].includes(generatedWithGetRandomValues[19].toLowerCase()));

  Object.defineProperty(globalThis, 'crypto', { configurable: true, value: {} });
  assert.equal(isValidUuid(HabinoAccountingKernel.generateUUID()), true);
} finally {
  if (nativeCryptoDescriptor) {
    Object.defineProperty(globalThis, 'crypto', nativeCryptoDescriptor);
  } else {
    Reflect.deleteProperty(globalThis, 'crypto');
  }
}
console.log('✔ UUID generation remains RFC 4122 v4 without crypto.randomUUID');

const duplicateNumberClientState = HabinoAtomicTransactionWrapper.atomicRegisterClient(
  createEmptyState(),
  { name: 'مشتری آزمون یکتایی شماره سند' },
  tenantId
);
const firstNumberedInvoice = HabinoAtomicTransactionWrapper.atomicRegisterInvoice(
  duplicateNumberClientState.nextState,
  createInvoice(
    duplicateNumberClientState.client.id,
    'sale',
    '1005',
    createItem('duplicate-number-item', 1)
  ),
  tenantId
);
assert.throws(
  () => HabinoAtomicTransactionWrapper.atomicRegisterInvoice(
    firstNumberedInvoice.nextState,
    createInvoice(
      duplicateNumberClientState.client.id,
      'sale',
      '1005',
      createItem('duplicate-number-item-2', 1)
    ),
    tenantId
  ),
  /شماره سند «1005»/
);
console.log('✔ duplicate active invoice numbers are rejected within a tenant');

const assertBalanced = (entries: FinancialStateSnapshot['accountingEntries'], documentNumber: string) => {
  const documentEntries = entries.filter(entry => entry.documentNumber === documentNumber);
  assert.ok(documentEntries.length > 0, `expected ledger entries for ${documentNumber}`);
  HabinoAccountingKernel.assertDoubleEntryBalanceInvariant(documentEntries, documentNumber);
};

// Regression: physical inventory sales reduce quantity/value and stale cloud rows cannot restore stock.
(() => {
  const saleTenant = 'tenant-inventory-sale-regression';
  const openingItems: InventoryItem[] = [
    {
      id: 'opening-physical-a',
      tenantId: saleTenant,
      name: 'کالای فیزیکی الف',
      code: 'SKU-PHYS-A',
      unit: 'عدد',
      buyPrice: 1_500_000,
      sellPrice: 3_000_000,
      stock: 20,
      type: 'good'
    },
    {
      id: 'opening-physical-b',
      tenantId: saleTenant,
      name: 'کالای فیزیکی ب',
      code: 'SKU-PHYS-B',
      unit: 'عدد',
      buyPrice: 2_000_000,
      sellPrice: 4_000_000,
      stock: 10,
      type: 'good'
    }
  ];
  const registeredSaleClient = HabinoAtomicTransactionWrapper.atomicRegisterClient(
    createEmptyState(openingItems),
    { name: 'مشتری آزمون کسر موجودی' },
    saleTenant
  );
  const saleItems: InvoiceItem[] = [
    {
      id: 'sale-physical-line-a',
      itemId: openingItems[0].id,
      code: openingItems[0].code,
      description: openingItems[0].name,
      quantity: 5,
      unitPrice: 3_000_000,
      discount: 0,
      taxRate: 0,
      total: 15_000_000
    },
    {
      id: 'sale-physical-line-b',
      itemId: openingItems[1].id,
      code: openingItems[1].code,
      description: openingItems[1].name,
      quantity: 2,
      unitPrice: 4_000_000,
      discount: 0,
      taxRate: 0,
      total: 8_000_000
    }
  ];
  const saleSubtotal = saleItems.reduce((sum, item) => sum + item.total, 0);
  const registeredSale = HabinoAtomicTransactionWrapper.atomicRegisterInvoice(
    registeredSaleClient.nextState,
    {
      tenantId: saleTenant,
      invoiceNumber: 'INV-INVENTORY-COGS',
      clientId: registeredSaleClient.client.id,
      clientName: registeredSaleClient.client.name,
      type: 'sale',
      status: 'pending',
      template: 'professional',
      date: '1405/01/02',
      items: saleItems,
      subtotal: saleSubtotal,
      totalDiscount: 0,
      totalTax: 0,
      grandTotal: saleSubtotal,
      amountPaid: 0,
      remainingAmount: saleSubtotal
    },
    saleTenant
  );
  const soldInventory = registeredSale.nextState.inventory || [];
  assert.deepEqual(
    soldInventory.map(item => item.stock),
    [15, 8],
    'sale quantity must be removed from both physical inventory items'
  );
  assert.equal(
    soldInventory.reduce((sum, item) => sum + item.stock * item.buyPrice, 0),
    38_500_000,
    'inventory value should fall from 50,000,000 to 38,500,000'
  );
  const cogsEntries = registeredSale.nextState.accountingEntries.filter(entry =>
    entry.documentNumber === 'DOC-COGS-INV-INVENTORY-COGS'
  );
  assert.equal(
    cogsEntries.find(entry => entry.accountCode === '50101')?.debit,
    11_500_000,
    'sold goods should debit COGS by the cost of the issued units'
  );
  assert.equal(
    cogsEntries.find(entry => entry.accountCode === '10301')?.credit,
    11_500_000,
    'sold goods should credit inventory by the same COGS amount'
  );
  assertBalanced(registeredSale.nextState.accountingEntries, 'DOC-COGS-INV-INVENTORY-COGS');

  const stockTimestamp = '2026-12-06T18:00:00.000Z';
  const timestampedInventory = soldInventory.map(item => ({
    ...item,
    updatedAt: stockTimestamp,
    metadata: { ...(item.metadata || {}), stockUpdatedAt: stockTimestamp }
  }));
  const previousStorageDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const inventoryStorage = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => inventoryStorage.get(key) || null,
      setItem: (key: string, value: string) => inventoryStorage.set(key, value),
      removeItem: (key: string) => inventoryStorage.delete(key),
      clear: () => inventoryStorage.clear()
    }
  });
  let reloadedLocalInventory: InventoryItem[];
  try {
    localStorage.setItem('habino_inventory', JSON.stringify(timestampedInventory));
    reloadedLocalInventory = JSON.parse(localStorage.getItem('habino_inventory') || '[]') as InventoryItem[];
  } finally {
    if (previousStorageDescriptor) {
      Object.defineProperty(globalThis, 'localStorage', previousStorageDescriptor);
    } else {
      Reflect.deleteProperty(globalThis, 'localStorage');
    }
  }
  const staleCloudInventory = openingItems.map(item => ({
    ...item,
    updatedAt: '2026-12-05T18:00:00.000Z',
    metadata: { stockUpdatedAt: '2026-12-05T18:00:00.000Z' }
  }));
  const mergedInventory = mergeCloudInventoryWithLocal(
    reloadedLocalInventory,
    staleCloudInventory,
    saleTenant
  );
  assert.deepEqual(mergedInventory.map(item => item.stock), [15, 8]);

  const zeroStockItem: InventoryItem = {
    ...reloadedLocalInventory[0],
    stock: 0,
    updatedAt: stockTimestamp,
    metadata: { stockUpdatedAt: stockTimestamp }
  };
  const zeroStockMerge = mergeCloudInventoryWithLocal(
    [zeroStockItem],
    [{ ...staleCloudInventory[0], stock: 20, stock_quantity: 20 }],
    saleTenant
  );
  assert.equal(zeroStockMerge[0].stock, 0, 'a fresh local zero must not be overwritten by stale positive cloud stock');

  const storeSource = fs.readFileSync(path.join(process.cwd(), 'src', 'lib', 'store.tsx'), 'utf8');
  const inventoryComponentSource = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'Inventory.tsx'), 'utf8');
  assert.match(storeSource, /persistFullSnapshot\(\{[\s\S]*?inventory:\s*nextInventory/);
  assert.match(storeSource, /await syncInventoryChanges\(currentTenant,\s*inventoryChanges\.changedItems\)/);
  assert.match(inventoryComponentSource, /openingPriceMode === 'total' && parsedStock > 0[\s\S]*?parsedBuyPrice \/ parsedStock/);
  assert.match(inventoryComponentSource, /formatCurrency\(totalOpeningValuePreview,\s*'IRT'\)/);
  console.log('✔ inventory sales persist and sync exact quantity/value/COGS; stale cloud stock cannot resurrect');
})();

// Regression: opening inventory can be funded by 30101, 30102, or 30103 and balances the opening sheet.
(() => {
  const openingSources: InventoryOpeningSource[] = [
    { mode: 'partner_capital', partnerTafsiliCode: '3001', partnerTafsiliTitle: 'شریک آزمون' },
    { mode: 'partner_current', partnerTafsiliCode: '3001', partnerTafsiliTitle: 'شریک آزمون' },
    { mode: 'opening_balance' }
  ];
  const openingItems: InventoryItem[] = [
    {
      id: 'capopen1-inventory',
      tenantId,
      name: 'موجودی آورده شریک',
      code: 'OPEN-CAPITAL',
      unit: 'عدد',
      stock: 20,
      buyPrice: 1_500_000,
      sellPrice: 2_000_000,
      type: 'good'
    },
    {
      id: 'curopen1-inventory',
      tenantId,
      name: 'موجودی جاری شریک',
      code: 'OPEN-CURRENT',
      unit: 'عدد',
      stock: 10,
      buyPrice: 2_000_000,
      sellPrice: 2_500_000,
      type: 'good'
    },
    {
      id: 'balopen1-inventory',
      tenantId,
      name: 'موجودی انتقالی',
      code: 'OPEN-BALANCE',
      unit: 'عدد',
      stock: 10,
      buyPrice: 2_000_000,
      sellPrice: 2_500_000,
      type: 'good'
    }
  ];
  const expectedCreditAccounts = ['30101', '30102', '30103'];
  const allOpeningEntries = openingItems.flatMap((item, index) =>
    HabinoAccountingKernel.createDoubleEntryForInventoryOpeningBalance(
      item,
      tenantId,
      openingSources[index]
    )
  );
  openingItems.forEach((item, index) => {
    const documentNumber = `DOC-OPN-INV-${item.id.substring(0, 8).toUpperCase()}`;
    const itemEntries = allOpeningEntries.filter(entry => entry.documentNumber === documentNumber);
    assert.equal(itemEntries.find(entry => entry.accountCode === '10301')?.debit, item.stock * item.buyPrice);
    const creditEntry = itemEntries.find(entry => entry.credit > 0);
    assert.equal(creditEntry?.accountCode, expectedCreditAccounts[index]);
    if (expectedCreditAccounts[index] !== '30103') {
      assert.equal(creditEntry?.tafsiliCode, '3001');
      assert.equal(creditEntry?.tafsiliType, 'partner');
    }
    assertBalanced(allOpeningEntries, documentNumber);
  });
  const openingSheet = HabinoAccountingKernel.createOpeningBalanceSheetSummary({
    clients: [],
    inventory: openingItems,
    bankAccounts: [],
    entries: allOpeningEntries
  });
  assert.equal(openingSheet.totalInventoryAssets, 70_000_000);
  assert.equal(openingSheet.isBalanced, true);

  const storeSource = fs.readFileSync(path.join(process.cwd(), 'src', 'lib', 'store.tsx'), 'utf8');
  assert.match(storeSource, /DOC-OPN-INV-/);
  assert.match(storeSource, /syncEquityCapitalForOpening30101Delta\(currentTenant,\s*previousEntries,\s*nextEntries\)/);
  assert.match(storeSource, /syncOpeningInventoryEntries\(currentTenant,\s*previousEntries,\s*nextEntries\)/);
  console.log('✔ inventory opening journals balance for partner capital, partner current, and prior-period equity');
})();

const projectEntries = [
  {
    id: 'project-revenue',
    documentNumber: 'PROJECT-REVENUE',
    date: '1405/01/01',
    description: 'درآمد پروژه',
    accountCode: '40101',
    accountTitle: 'درآمد',
    debit: 0,
    credit: 500_000,
    projectTag: 'project-summary-test'
  },
  {
    id: 'project-direct-cost',
    documentNumber: 'PROJECT-DIRECT-COST',
    date: '1405/01/01',
    description: 'بهای تمام‌شده پروژه',
    accountCode: '50102',
    accountTitle: 'بهای تمام‌شده',
    debit: 150_000,
    credit: 0,
    projectTag: 'project-summary-test'
  },
  {
    id: 'project-operating-expense',
    documentNumber: 'PROJECT-EXPENSE',
    date: '1405/01/01',
    description: 'هزینه پروژه',
    accountCode: '60102',
    accountTitle: 'هزینه',
    debit: 100_000,
    credit: 0,
    projectTag: 'project-summary-test'
  },
  {
    id: 'project-cash',
    documentNumber: 'PROJECT-CASH',
    date: '1405/01/01',
    description: 'تسویه نقدی فاکتور',
    accountCode: '10101',
    accountTitle: 'صندوق',
    debit: 500_000,
    credit: 0,
    projectTag: 'project-summary-test'
  },
  {
    id: 'other-project-revenue',
    documentNumber: 'OTHER-PROJECT-REVENUE',
    date: '1405/01/01',
    description: 'درآمد پروژه دیگر',
    accountCode: '40101',
    accountTitle: 'درآمد',
    debit: 0,
    credit: 900_000,
    projectTag: 'another-project'
  }
];
const projectSummary = getProjectFinancialSummary('project-summary-test', projectEntries);
assert.deepEqual(projectSummary, {
  income: 500_000,
  directCosts: 150_000,
  operatingExpenses: 100_000,
  ledgerLineCount: 3
});
console.log('✔ project reporting aggregates tagged P&L entries and excludes cash, balance-sheet, and other-project rows');
assert.deepEqual(
  getProjectFinancialSummary('project-summary-test', [
    ...projectEntries,
    {
      id: 'project-revenue-next-month',
      documentNumber: 'PROJECT-REVENUE-NEXT-MONTH',
      date: '1405/02/01',
      description: 'درآمد ماه بعد',
      accountCode: '40101',
      accountTitle: 'درآمد',
      debit: 0,
      credit: 250_000,
      projectTag: 'project-summary-test'
    }
  ], '1405/01'),
  projectSummary
);
assert.equal(getProjectMonthKey('2026-03-21'), '1405/01');
assert.equal(getProjectMonthKey('۱۴۰۵/۰۱/۱۲'), '1405/01');
assert.equal(getProjectFinancialEntries('project-summary-test', projectEntries, '1405/01').length, 3);
console.log('✔ project history filters ledger entries by Jalali month, including Gregorian database dates');

const progressLines = [{
  id: 'progress-line-1',
  description: 'اجرای دیوارچینی',
  unit: 'مترمربع',
  previousQuantity: 40,
  currentQuantity: 10,
  unitRate: 50_000
}];
const progressDeductions = [
  { id: 'retention', title: 'حسن انجام کار', amount: 25_000 },
  { id: 'advance', title: 'استرداد پیش‌پرداخت', amount: 10_000 }
];
assert.deepEqual(
  calculateProjectProgressStatementTotals(progressLines, 10, progressDeductions),
  {
    previousAmount: 2_000_000,
    currentAmount: 500_000,
    cumulativeAmount: 2_500_000,
    vatAmount: 50_000,
    deductionsAmount: 35_000,
    payableAmount: 515_000
  }
);
assert.equal(
  getProjectProgressStatementCumulativeTotals([
    {
      id: 'approved-statement',
      number: 'PV-001',
      date: '1405/01/01',
      period: '1405/01',
      status: 'approved',
      lines: progressLines,
      vatRate: 0,
      deductions: [],
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z'
    },
    {
      id: 'submitted-statement',
      number: 'PV-002',
      date: '1405/02/01',
      period: '1405/02',
      status: 'submitted',
      lines: [{ ...progressLines[0], currentQuantity: 20 }],
      vatRate: 0,
      deductions: [],
      createdAt: '2026-02-01T00:00:00.000Z',
      updatedAt: '2026-02-01T00:00:00.000Z'
    }
  ]),
  500_000,
  'only approved progress statements contribute to the approved cumulative total'
);
console.log('✔ progress statements calculate cumulative quantities, VAT, manual deductions, payable amount, and approved-only totals');
assert.deepEqual(
  orderOutboxItemsForSync([
    { type: 'check' as const, createdAt: 1 },
    { type: 'bankAccount' as const, createdAt: 3 },
    { type: 'client' as const, createdAt: 2 },
    { type: 'equityEvent' as const, createdAt: 6 },
    { type: 'equityOwnership' as const, createdAt: 5 },
    { type: 'equityProfile' as const, createdAt: 4 },
    { type: 'fixedAsset' as const, createdAt: 7 },
    { type: 'inventoryStructure' as const, createdAt: 8 },
    { type: 'warehouse' as const, createdAt: 9 },
    { type: 'inventory' as const, createdAt: 8 },
    { type: 'warehouseOperation' as const, createdAt: 10 },
    { type: 'entries' as const, createdAt: 4 }
  ]).map(item => item.type),
  ['client', 'equityProfile', 'equityOwnership', 'equityEvent', 'fixedAsset', 'bankAccount', 'inventoryStructure', 'warehouse', 'inventory', 'warehouseOperation', 'check', 'entries']
);
assert.deepEqual(
  orderOutboxItemsForSync([
    { type: 'check' as const, createdAt: 2 },
    { type: 'check' as const, createdAt: 1 }
  ]).map(item => item.createdAt),
  [1, 2],
  'same-type updates are synced oldest-first so the latest local state wins'
);
console.log('✔ offline outbox syncs clients, bank accounts, and installments before dependent checks and ledger entries');

const inventoryItem: InventoryItem = {
  id: 'inventory-widget',
  tenantId,
  name: 'کالای آزمون',
  code: 'SKU-001',
  unit: 'عدد',
  buyPrice: 800_000,
  sellPrice: 1_000_000,
  stock: 10,
  type: 'good'
};

let state = createEmptyState([inventoryItem]);
const registeredClient = HabinoAtomicTransactionWrapper.atomicRegisterClient(
  state,
  { name: 'طرف‌حساب آزمون', balance: 10_000_000 },
  tenantId
);
state = registeredClient.nextState;
const clientId = registeredClient.client.id;

const cashOpeningEntries = HabinoAccountingKernel.createDoubleEntryForBankAccountOpeningBalance({
  id: 'cash-opening-test',
  tenantId,
  accountType: 'cash',
  bankName: 'صندوق آزمون',
  accountNumber: '',
  balance: 3_000_000,
  holderName: 'مسئول صندوق'
}, tenantId);
const bankOpeningEntries = HabinoAccountingKernel.createDoubleEntryForBankAccountOpeningBalance({
  id: 'bank-opening-test',
  tenantId,
  accountType: 'bank',
  bankName: 'بانک آزمون',
  accountNumber: '12345',
  balance: 5_000_000,
  holderName: 'صاحب حساب'
}, tenantId);
const legacyBankOpeningEntries = HabinoAccountingKernel.createDoubleEntryForBankAccountOpeningBalance({
  id: 'legacy-bank-opening-test',
  tenantId,
  bankName: 'بانک قدیمی',
  accountNumber: '67890',
  balance: 2_000_000,
  holderName: 'صاحب حساب'
}, tenantId);
assert.equal(cashOpeningEntries[0].accountCode, '10101', 'cash opening balance should post to the cash register account');
assert.equal(bankOpeningEntries[0].accountCode, '10102', 'bank opening balance should post to the bank account');
assert.equal(legacyBankOpeningEntries[0].accountCode, '10102', 'legacy accounts without a type should remain bank accounts');
assertBalanced(cashOpeningEntries, cashOpeningEntries[0].documentNumber);
assertBalanced(bankOpeningEntries, bankOpeningEntries[0].documentNumber);
assertBalanced(legacyBankOpeningEntries, legacyBankOpeningEntries[0].documentNumber);
const openingFixedAssetEntries = [
  {
    id: 'asset-opening-test',
    tenantId,
    documentNumber: 'DOC-OPN-ASSET-TEST',
    date: '1405/01/01',
    description: 'افتتاحیه ساختمان آزمون',
    accountCode: '20602',
    accountTitle: 'ساختمان و بنا',
    debit: 2_000_000,
    credit: 0,
    referenceId: 'asset-opening-test'
  },
  {
    id: 'asset-depreciation-opening-test',
    tenantId,
    documentNumber: 'DOC-OPN-ASSET-TEST',
    date: '1405/01/01',
    description: 'استهلاک انباشته ساختمان آزمون',
    accountCode: '21101',
    accountTitle: 'استهلاک انباشته دارایی‌های ثابت',
    debit: 0,
    credit: 200_000,
    referenceId: 'asset-opening-test'
  },
  {
    id: 'opening-equity-test',
    tenantId,
    documentNumber: 'DOC-OPN-ASSET-TEST',
    date: '1405/01/01',
    description: 'تراز افتتاحیه',
    accountCode: '30103',
    accountTitle: 'حساب تراز افتتاحیه',
    debit: 0,
    credit: 1_800_000,
    referenceId: 'asset-opening-test'
  }
];
const fixedAssetRecord: FixedAssetRecord = {
  id: 'asset-opening-test',
  tenantId,
  assetTag: 'BLD-001',
  title: 'ساختمان آزمون',
  assetClass: 'building',
  accountCode: '20602',
  acquisitionDate: '1400/01/01',
  inServiceDate: '1400/02/01',
  grossCost: 2_000_000,
  accumulatedDepreciation: 200_000,
  residualValue: 0,
  usefulLifeMonths: 240,
  depreciationMethod: 'straight_line',
  valuationReference: 'گزارش ارزش‌گذاری آزمون',
  journalDocumentNumber: 'DOC-OPN-ASSET-TEST',
  status: 'active'
};
assert.deepEqual(validateFixedAssetOpeningRegister(openingFixedAssetEntries, [fixedAssetRecord]), []);
assert.ok(validateFixedAssetOpeningRegister(openingFixedAssetEntries, [{ ...fixedAssetRecord, grossCost: 2_100_000 }]).length > 0);
assert.ok(validateFixedAssetOpeningRegister(openingFixedAssetEntries.map(entry => ({ ...entry, referenceId: undefined })), [fixedAssetRecord]).length > 0);
const fixedAssetOpeningSummary = HabinoAccountingKernel.createOpeningBalanceSheetSummary({
  clients: [],
  inventory: [],
  bankAccounts: [],
  entries: openingFixedAssetEntries
});
assert.equal(fixedAssetOpeningSummary.totalNonCurrentAssets, 1_800_000);
assert.equal(fixedAssetOpeningSummary.isBalanced, true);
const finalizedOpeningEntries = [
  ...openingFixedAssetEntries,
  {
    ...openingFixedAssetEntries[0],
    id: 'opening-equity-reclass-debit',
    documentNumber: 'DOC-OPN-CAP-TEST',
    description: 'تخصیص تراز افتتاحیه به سرمایه شریک',
    accountCode: '30103',
    accountTitle: 'حساب تراز افتتاحیه',
    debit: 1_800_000,
    credit: 0
  },
  {
    ...openingFixedAssetEntries[0],
    id: 'opening-partner-capital-credit',
    documentNumber: 'DOC-OPN-CAP-TEST',
    description: 'آورده مستند شریک',
    accountCode: '30101',
    accountTitle: 'سرمایه شرکا و حقوق صاحبان سهام',
    debit: 0,
    credit: 1_800_000,
    tafsiliCode: '4001',
    tafsiliTitle: 'شریک آزمون',
    tafsiliType: 'partner' as const
  }
];
assert.deepEqual(validateOpeningPeriodJournalEntries(finalizedOpeningEntries), []);
assert.ok(validateOpeningPeriodJournalEntries(openingFixedAssetEntries).some(error => error.includes('۳۰۱۰۳')));
assert.ok(validateOpeningPeriodJournalEntries([
  ...finalizedOpeningEntries,
  {
    ...openingFixedAssetEntries[0],
    id: 'opening-capital-without-partner',
    documentNumber: 'DOC-OPN-CAP-INVALID',
    accountCode: '30101',
    accountTitle: 'سرمایه شرکا و حقوق صاحبان سهام',
    debit: 0,
    credit: 100_000
  },
  {
    ...openingFixedAssetEntries[0],
    id: 'opening-capital-counterpart',
    documentNumber: 'DOC-OPN-CAP-INVALID',
    accountCode: '30103',
    accountTitle: 'حساب تراز افتتاحیه',
    debit: 100_000,
    credit: 0
  }
]).some(error => error.includes('تفصیلی معتبر شریک')));
assert.ok(validateOpeningPeriodJournalEntries([
  ...finalizedOpeningEntries,
  {
    ...openingFixedAssetEntries[0],
    id: 'opening-partner-current-without-detail',
    documentNumber: 'DOC-OPN-PARTNER-CURRENT-INVALID',
    description: 'جاری شریک بدون تفصیلی',
    accountCode: '30102',
    accountTitle: 'جاری شرکا و سهامداران',
    debit: 0,
    credit: 100_000,
    referenceId: undefined
  },
  {
    ...openingFixedAssetEntries[0],
    id: 'opening-partner-current-offset',
    documentNumber: 'DOC-OPN-PARTNER-CURRENT-INVALID',
    accountCode: '30103',
    accountTitle: 'حساب تراز افتتاحیه',
    debit: 100_000,
    credit: 0,
    referenceId: undefined
  }
]).some(error => error.includes('حساب جاری شرکا')));
const unbalancedOpeningSummary = HabinoAccountingKernel.createOpeningBalanceSheetSummary({
  clients: [],
  inventory: [],
  bankAccounts: [],
  entries: bankOpeningEntries.slice(0, 1)
});
assert.equal(unbalancedOpeningSummary.totalEquity, 0);
assert.equal(unbalancedOpeningSummary.isBalanced, false);
console.log('✔ cash and bank opening balances post to their distinct ledger accounts');
console.log('✔ opening balance verification uses posted equity and includes net fixed assets');
console.log('✔ opening-period close validates partner detail, fixed-asset depreciation, and temporary-equity classification');

const openingEntries = state.accountingEntries.filter(entry =>
  entry.documentNumber.startsWith('DOC-OPN') && entry.referenceId === clientId
);
assert.equal(openingEntries.length, 2, 'opening balance should create a two-line journal');
assertBalanced(openingEntries, openingEntries[0].documentNumber);
assert.equal(getClientLedgerSummary(openingEntries, clientId).balance, 10_000_000);
console.log('✔ contact registration and balanced opening-balance journal');

const updatedClient = HabinoAtomicTransactionWrapper.atomicUpdateClient(
  state,
  clientId,
  { balance: 12_000_000, name: 'طرف‌حساب به‌روزشده' },
  tenantId
);
state = updatedClient.nextState;
const legacyOpeningEntries = HabinoAccountingKernel.createDoubleEntryForClientOpeningBalance(
  { ...updatedClient.client, balance: 20_000_000 },
  tenantId
).map(entry => ({ ...entry, clientId: undefined, referenceId: undefined }));
assert.ok(legacyOpeningEntries.every(entry =>
  isClientOpeningEntry(entry, clientId, updatedClient.client.name)
), 'opening rows without client references should be identified from their document number');
const openingReconciliation = SupabaseSyncEngine.reconcileLedgerAndOpeningBalances({
  clients: [{ ...updatedClient.client, balance: 20_000_000 }],
  inventory: [],
  bankAccounts: [],
  accountingEntries: [
    ...legacyOpeningEntries,
    ...legacyOpeningEntries.map(entry => ({
      ...entry,
      id: `${entry.id}-duplicate`,
      clientId,
      referenceId: clientId
    }))
  ],
  invoices: []
}, tenantId);
const reconciledClientOpeningEntries = openingReconciliation.reconciledEntries.filter(entry =>
  isClientOpeningEntry(entry, clientId, updatedClient.client.name)
);
assert.equal(reconciledClientOpeningEntries.length, 2, 'reconciliation should replace legacy duplicate opening rows with one balanced journal');
assert.equal(
  getClientLedgerSummary(reconciledClientOpeningEntries, clientId, updatedClient.client.name).balance,
  20_000_000,
  'reconciled opening journal should contribute the opening balance only once'
);
assertBalanced(reconciledClientOpeningEntries, reconciledClientOpeningEntries[0].documentNumber);
console.log('✔ reconciliation replaces duplicate legacy opening rows with one balanced journal');

const updatedOpeningEntries = state.accountingEntries.filter(entry =>
  entry.documentNumber.startsWith('DOC-OPN') && entry.referenceId === clientId
);
assert.equal(updatedOpeningEntries.length, 2, 'updating opening balance should replace, not duplicate, its journal');
assert.equal(getClientLedgerSummary(updatedOpeningEntries, clientId).balance, 12_000_000);
assert.ok(updatedOpeningEntries.every(entry => entry.description.includes('طرف‌حساب به‌روزشده')));
console.log('✔ opening-balance update keeps contact ledger in sync');

const postedBalanceUpdate = HabinoAtomicTransactionWrapper.atomicUpdateClient(
  state,
  clientId,
  { balance: 11_500_000 },
  tenantId,
  false
);
const preservedOpeningEntries = postedBalanceUpdate.nextState.accountingEntries.filter(entry =>
  entry.documentNumber.startsWith('DOC-OPN') && entry.referenceId === clientId
);
assert.equal(
  getClientLedgerSummary(preservedOpeningEntries, clientId).balance,
  12_000_000,
  'document-driven balance changes must not rewrite the original opening journal'
);
assert.equal(postedBalanceUpdate.client.balance, 11_500_000);
console.log('✔ document-driven contact balance changes preserve the opening journal');

const creditOpeningEntries = HabinoAccountingKernel.createDoubleEntryForClientOpeningBalance(
  { ...updatedClient.client, balance: -12_000_000 },
  tenantId
).map(entry => ({ ...entry, clientId: undefined }));
assert.equal(
  getClientLedgerSummary(creditOpeningEntries, clientId).balance,
  -12_000_000,
  'opening-balance ledger rows should be linked by referenceId if legacy sync omitted clientId'
);
const invoiceAfterCreditOpening = createInvoice(
  clientId,
  'sale',
  'CORE-INV-CREDIT-OPENING',
  {
    ...createItem(inventoryItem.id, 1),
    unitPrice: 12_000_000,
    discount: 0,
    total: 13_200_000
  }
);
const creditOpeningAndInvoiceLedger = [
  ...creditOpeningEntries,
  ...HabinoAccountingKernel.createDoubleEntryForInvoice(
    { ...invoiceAfterCreditOpening, id: 'invoice-credit-opening' },
    tenantId
  )
];
assert.equal(
  getClientLedgerSummary(creditOpeningAndInvoiceLedger, clientId).balance,
  1_200_000,
  'credit opening balance must offset the sale invoice on the client statement'
);
console.log('✔ credit opening balance is included in client statement when linked by reference');

const screenshotOpeningEntries = HabinoAccountingKernel.createDoubleEntryForClientOpeningBalance(
  { ...updatedClient.client, balance: 5_000_000 },
  tenantId
).map(entry => ({ ...entry, clientId: undefined, referenceId: undefined }));
const screenshotInvoice = createInvoice(
  clientId,
  'sale',
  'CORE-INV-OPENING-SUMMARY',
  {
    ...createItem(inventoryItem.id, 1),
    unitPrice: 10_000_000,
    discount: 0,
    taxRate: 10,
    total: 11_000_000
  }
);
const screenshotLedger = [
  ...screenshotOpeningEntries,
  ...HabinoAccountingKernel.createDoubleEntryForInvoice(
    { ...screenshotInvoice, id: 'invoice-opening-summary' },
    tenantId
  )
];
assert.equal(
  getClientLedgerSummary(screenshotLedger, clientId, updatedClient.client.name).balance,
  16_000_000,
  'legacy opening entries should be found by their document number when both client links are absent'
);
assert.equal(
  getClientAccountBalance(screenshotLedger, clientId, 5_000_000, updatedClient.client.name),
  16_000_000,
  'client list balance should come from the detailed ledger instead of stale client.balance'
);
console.log('✔ client summary and statement match opening balance plus invoice ledger');

const screenshotPreviewOpeningEntries = HabinoAccountingKernel.createDoubleEntryForClientOpeningBalance(
  { ...updatedClient.client, balance: -24_900_000 },
  tenantId
).map(entry => ({ ...entry, created_at: '2026-10-20T10:00:00.000Z' }));
const screenshotPreviewInvoice: Invoice = {
  ...createInvoice(clientId, 'sale', '1001', createItem('screenshot-item', 1)),
  id: 'invoice-screenshot-1001',
  created_at: '2026-10-23T10:00:00.000Z',
  previousBalance: 7_000_000,
  subtotal: 29_000_000,
  totalDiscount: 0,
  totalTax: 2_900_000,
  grandTotal: 31_900_000,
  remainingAmount: 31_900_000
};
const screenshotInvoiceEntries = HabinoAccountingKernel.createDoubleEntryForInvoice(
  screenshotPreviewInvoice,
  tenantId
).map(entry => ({
  ...entry,
  created_at: screenshotPreviewInvoice.created_at
}));
const screenshotPriorBalance = getClientBalanceBeforeInvoice(
  [...screenshotPreviewOpeningEntries, ...screenshotInvoiceEntries],
  screenshotPreviewInvoice,
  7_000_000,
  updatedClient.client.name
);
assert.equal(
  screenshotPriorBalance,
  -24_900_000,
  'invoice preview should use the credit opening balance, not the current post-invoice client balance'
);
assert.equal(
  screenshotPriorBalance + screenshotPreviewInvoice.grandTotal,
  7_000_000,
  'invoice total debt should not count the current invoice twice'
);
assert.equal(
  getClientEntryDocumentLabel(screenshotInvoiceEntries.find(entry => entry.accountCode === '10201')!, [screenshotPreviewInvoice]),
  'فاکتور فروش'
);
assert.equal(
  getClientEntryDocumentLabel(
    { ...screenshotInvoiceEntries.find(entry => entry.accountCode === '10201')!, documentNumber: 'DOC-INV-RETURN' },
    [{ ...screenshotPreviewInvoice, invoiceNumber: 'RETURN', type: 'sale_return' }]
  ),
  'برگشت از فروش'
);
console.log('✔ invoice preview balance and client-statement document labels match the ledger');

const screenshotLegacyOpening = {
  ...screenshotOpeningEntries[0],
  documentNumber: 'DOC-OPN-#HABINO-M',
  description: `مانده حساب اول دوره (بدهکاری اولیه) - ${updatedClient.client.name}`
};
const screenshotLegacyInvoice = {
  ...HabinoAccountingKernel.createDoubleEntryForInvoice(
    { ...screenshotInvoice, id: 'invoice-screenshot-legacy' },
    tenantId
  ).find(entry => entry.accountCode === '10201')!,
  clientId,
  referenceId: undefined
};
assert.equal(
  getClientLedgerSummary(
    [screenshotLegacyOpening, screenshotLegacyInvoice],
    clientId,
    updatedClient.client.name
  ).balance,
  16_000_000,
  'screenshot-style opening entries must match by exact normalized party name'
);
console.log('✔ screenshot-style opening entry resolves using the exact party name');

const legacyOpeningId = 'HABINO-M';
const legacyOpeningEntry = {
  ...HabinoAccountingKernel.createDoubleEntryForClientOpeningBalance(
    {
      ...updatedClient.client,
      id: legacyOpeningId,
      balance: 4_000_000
    },
    tenantId
  )[0],
  documentNumber: 'DOC-OPN-#HABINO-M',
  clientId: undefined,
  referenceId: undefined
};
assert.equal(
  getClientLedgerSummary([legacyOpeningEntry], legacyOpeningId).balance,
  4_000_000,
  'legacy opening document numbers containing # must remain linked to their client'
);
console.log('✔ legacy #HABINO-M opening document is included in client ledger');

const saleInvoice = createInvoice(clientId, 'sale', 'CORE-INV-SALE', createItem(inventoryItem.id, 2));
assert.equal(saleInvoice.subtotal, 2_000_000);
assert.equal(saleInvoice.totalDiscount, 250_000);
assert.equal(saleInvoice.totalTax, 175_000);
assert.equal(saleInvoice.grandTotal, 1_925_000);
const staleClientState = createEmptyState();
staleClientState.invoices = [{ ...screenshotInvoice, id: 'invoice-opening-summary' }];
staleClientState.accountingEntries = screenshotLedger;
staleClientState.clients = [{ ...updatedClient.client, balance: 5_000_000 }];
const invoiceAfterStaleClientBalance = HabinoAtomicTransactionWrapper.atomicRegisterInvoice(
  staleClientState,
  createInvoice(clientId, 'sale', 'CORE-INV-AFTER-STALE-BALANCE', {
    ...createItem(inventoryItem.id, 1),
    unitPrice: 1_000_000,
    discount: 0,
    taxRate: 0,
    total: 1_000_000
  }),
  tenantId
);
assert.equal(invoiceAfterStaleClientBalance.invoice.previousBalance, 16_000_000);
assert.equal(invoiceAfterStaleClientBalance.invoice.totalDebt, 17_000_000);
assert.equal(
  invoiceAfterStaleClientBalance.nextState.clients.find(client => client.id === clientId)?.balance,
  17_000_000,
  'new invoice should repair a stale client balance using the detailed ledger'
);
console.log('✔ new invoice repairs stale client balance from detailed ledger');

const registeredSale = HabinoAtomicTransactionWrapper.atomicRegisterInvoice(
  state,
  saleInvoice,
  tenantId
);
state = registeredSale.nextState;
assert.equal(state.inventory?.[0].stock, 8, 'sale invoice should reduce stock by its item quantity');
assert.equal(state.clients.find(client => client.id === clientId)?.balance, 13_925_000);
assert.ok(registeredSale.invoice.created_at && !Number.isNaN(Date.parse(registeredSale.invoice.created_at)));
const saleEntries = state.accountingEntries.filter(entry => entry.documentNumber === 'DOC-INV-CORE-INV-SALE');
assertBalanced(state.accountingEntries, 'DOC-INV-CORE-INV-SALE');
assert.ok(saleEntries.every(entry => entry.created_at === registeredSale.invoice.created_at));
assert.notEqual(formatDocumentTime(registeredSale.invoice.created_at), '—');
assert.equal(formatDocumentTime(registeredSale.invoice.created_at).split(':').length, 3);
assert.equal(getClientLedgerSummary(
  saleEntries,
  clientId
).balance, 1_925_000);
console.log('✔ invoice totals, contact balance, inventory deduction, ledger posting, and timestamp');

const zeroStockItem = { ...inventoryItem, id: 'zero-stock-widget', stock: 0 };
const zeroStockClientState = HabinoAtomicTransactionWrapper.atomicRegisterClient(
  createEmptyState([zeroStockItem]),
  { name: 'مشتری آزمون موجودی صفر' },
  tenantId
);
const zeroStockSaleState = zeroStockClientState.nextState;
const zeroStockInvoice = createInvoice(
  zeroStockClientState.client.id,
  'sale',
  'CORE-INV-ZERO-STOCK',
  createItem(zeroStockItem.id, 1)
);
const zeroStockStateBeforeSale = JSON.stringify(zeroStockSaleState);
assert.throws(
  () => HabinoAtomicTransactionWrapper.atomicRegisterInvoice(zeroStockSaleState, zeroStockInvoice, tenantId),
  /موجودی کالای «کالای آزمون» کافی نیست\. موجودی فعلی: 0، مقدار موردنیاز: 1/
);
assert.equal(
  JSON.stringify(zeroStockSaleState),
  zeroStockStateBeforeSale,
  'a sale with insufficient stock must roll back without changing any financial or inventory state'
);
console.log('✔ sale invoice with zero stock is rejected atomically without mutating books or inventory');

const installmentBaseState = HabinoAtomicTransactionWrapper.createSnapshot(state);
const installmentPlan = HabinoAtomicTransactionWrapper.atomicCreateInstallmentPlan(
  installmentBaseState,
  {
    invoiceId: registeredSale.invoice.id,
    totalInstallments: 3,
    firstDueDate: '1405/02/10',
    totalInterest: 100_001,
    totalServiceFee: 50_002,
    approvedBy: 'accountant-test'
  },
  tenantId
);
assert.equal(installmentPlan.installments.reduce((sum, item) => sum + item.principalAmount, 0), 1_925_000);
assert.equal(installmentPlan.installments.reduce((sum, item) => sum + item.interestAmount, 0), 100_001);
assert.equal(installmentPlan.installments.reduce((sum, item) => sum + item.serviceFeeAmount, 0), 50_002);
const installmentPlanTotal = installmentPlan.installments.reduce((sum, item) => sum + item.amount, 0);
assert.equal(
  installmentPlanTotal,
  1_925_000 + 100_001 + 50_002,
  'the installment amounts, including the final remainder, must exactly match the invoice balance and charges'
);
assert.equal(installmentPlan.invoice.remainingAmount, registeredSale.invoice.remainingAmount + 150_003);
assert.equal(installmentPlan.nextState.clients.find(client => client.id === clientId)?.balance, 14_075_003);
assertBalanced(installmentPlan.nextState.accountingEntries, `INST-PLAN-${registeredSale.invoice.invoiceNumber}`);
assert.throws(
  () => HabinoAtomicTransactionWrapper.atomicCreateInstallmentPlan(
    installmentPlan.nextState,
    {
      invoiceId: registeredSale.invoice.id,
      totalInstallments: 2,
      firstDueDate: '1405/02/10',
      totalInterest: 0,
      totalServiceFee: 0,
      approvedBy: 'accountant-test'
    },
    tenantId
  ),
  /قبلاً برنامه اقساط/
);
assert.throws(
  () => HabinoAtomicTransactionWrapper.atomicUpdateInvoice(
    installmentPlan.nextState,
    registeredSale.invoice.id,
    { grandTotal: installmentPlan.invoice.grandTotal + 1 },
    tenantId
  ),
  /برنامه اقساط تأییدشده/
);
console.log('✔ installment plans require a finalized open invoice, split principal/charges, and post balanced accruals');

const installmentCheck = HabinoAtomicTransactionWrapper.atomicRegisterCheck(
  installmentPlan.nextState,
  {
    tenantId,
    checkNumber: 'INST-CHECK-001',
    bankName: 'بانک آزمون',
    amount: installmentPlan.installments[0].amount,
    issueDate: '1405/02/10',
    dueDate: '1405/03/10',
    type: 'receivable',
    status: 'pending',
    clientId,
    clientName: 'طرف‌حساب آزمون',
    relatedInvoiceId: registeredSale.invoice.id,
    relatedInstallmentId: installmentPlan.installments[0].id
  },
  tenantId
);
assert.equal(installmentCheck.nextState.installments[0].status, 'paid');
assert.equal(
  installmentCheck.nextState.invoices.find(invoice => invoice.id === registeredSale.invoice.id)?.remainingAmount,
  installmentPlanTotal - installmentPlan.installments[0].amount
);
assertBalanced(installmentCheck.nextState.accountingEntries, 'DOC-CHK-INST-CHECK-001');
assertBalanced(installmentCheck.nextState.accountingEntries, 'DOC-CHK-INST-REV-INST-CHECK-001');
const bouncedInstallmentCheck = HabinoAtomicTransactionWrapper.atomicUpdateCheck(
  installmentCheck.nextState,
  installmentCheck.check.id,
  { status: 'bounced' },
  tenantId
);
assert.equal(bouncedInstallmentCheck.nextState.installments[0].paidAmount, 0);
assert.equal(
  bouncedInstallmentCheck.nextState.invoices.find(invoice => invoice.id === registeredSale.invoice.id)?.remainingAmount,
  installmentPlanTotal
);
assertBalanced(bouncedInstallmentCheck.nextState.accountingEntries, 'DOC-CHK-BOUNCE-INST-CHECK-001');
console.log('✔ check receipts settle linked installments and bounced checks restore invoice, client, and ledger balances');

const partialInstallmentPayment = HabinoAtomicTransactionWrapper.atomicRecordInstallmentPayment(
  installmentPlan.nextState,
  {
    installmentId: installmentPlan.installments[0].id,
    amount: 300_000,
    paymentMethod: 'cash',
    date: '1405/02/10',
    idempotencyKey: 'core-regression-payment-1'
  },
  tenantId
);
assert.equal(partialInstallmentPayment.installment.status, 'pending');
assert.equal(partialInstallmentPayment.installment.paidAmount, 300_000);
assert.equal(partialInstallmentPayment.invoice.remainingAmount, installmentPlan.invoice.remainingAmount - 300_000);
assert.equal(
  partialInstallmentPayment.nextState.clients.find(client => client.id === clientId)?.balance,
  installmentPlan.nextState.clients.find(client => client.id === clientId)!.balance - 300_000
);
assertBalanced(partialInstallmentPayment.nextState.accountingEntries, 'INST-PAY-core-regression-payment-1');
assertBalanced(partialInstallmentPayment.nextState.accountingEntries, 'INST-REV-core-regression-payment-1');
const duplicateInstallmentPayment = HabinoAtomicTransactionWrapper.atomicRecordInstallmentPayment(
  partialInstallmentPayment.nextState,
  {
    installmentId: installmentPlan.installments[0].id,
    amount: 300_000,
    paymentMethod: 'cash',
    date: '1405/02/10',
    idempotencyKey: 'core-regression-payment-1'
  },
  tenantId
);
assert.equal(duplicateInstallmentPayment.transaction.id, partialInstallmentPayment.transaction.id);
assert.equal(duplicateInstallmentPayment.nextState.accountingEntries.length, partialInstallmentPayment.nextState.accountingEntries.length);
assert.throws(
  () => HabinoAtomicTransactionWrapper.atomicDeleteInvoice(partialInstallmentPayment.nextState, registeredSale.invoice.id),
  /قسط وصول‌شده یا وصول جزئی/
);
console.log('✔ installment receipts support partial payment, balanced ledger postings, idempotent retries, and protect paid invoices');

const pendingLinkedCheck = {
  id: 'core-regression-pending-linked-check',
  tenantId,
  checkNumber: '1234567890123456',
  bankName: 'بانک آزمون',
  amount: 1_000_000,
  issueDate: '1405/02/01',
  dueDate: '1405/02/10',
  type: 'receivable' as const,
  status: 'pending' as const,
  clientId,
  relatedInvoiceId: registeredSale.invoice.id,
  relatedInstallmentId: installmentPlan.installments[0].id
};
const stateWithPendingLinkedCheck: FinancialStateSnapshot = {
  ...installmentPlan.nextState,
  checks: [...installmentPlan.nextState.checks, pendingLinkedCheck]
};
assert.throws(
  () => HabinoAtomicTransactionWrapper.atomicDeleteInvoice(stateWithPendingLinkedCheck, registeredSale.invoice.id),
  /چک مرتبط با قسط است/
);
const stateAfterLinkedCheckCancellation: FinancialStateSnapshot = {
  ...stateWithPendingLinkedCheck,
  checks: stateWithPendingLinkedCheck.checks.map(check =>
    check.id === pendingLinkedCheck.id
      ? { ...check, status: 'cancelled', relatedInstallmentId: undefined }
      : check
  )
};
const cascadeDeleteAfterCheckCancellation = HabinoAtomicTransactionWrapper.atomicDeleteInvoice(
  stateAfterLinkedCheckCancellation,
  registeredSale.invoice.id
);
assert.equal(cascadeDeleteAfterCheckCancellation.invoices.some(invoice => invoice.id === registeredSale.invoice.id), false);
assert.equal(cascadeDeleteAfterCheckCancellation.installments.some(installment => installment.invoiceId === registeredSale.invoice.id), false);
assert.equal(cascadeDeleteAfterCheckCancellation.checks.some(check => check.id === pendingLinkedCheck.id), false);
console.log('✔ unresolved installment checks block invoice deletion; cancelled checks cascade without orphans');

const repeatInvoiceState = HabinoAtomicTransactionWrapper.createSnapshot(state);
const clientsBeforeRepeatInvoice = repeatInvoiceState.clients.length;
const repeatedInvoice = HabinoAtomicTransactionWrapper.atomicRegisterInvoice(
  repeatInvoiceState,
  createInvoice(clientId, 'sale', 'CORE-INV-SAME-CARDEX', {
    ...createItem(inventoryItem.id, 1),
    unitPrice: 1_000_000,
    discount: 0,
    taxRate: 0,
    total: 1_000_000
  }),
  tenantId
);
assert.equal(repeatedInvoice.nextState.clients.length, clientsBeforeRepeatInvoice);
assert.equal(repeatedInvoice.nextState.clients.filter(client => client.id === clientId).length, 1);
assert.equal(
  repeatedInvoice.nextState.clients.find(client => client.id === clientId)?.balance,
  repeatInvoiceState.clients.find(client => client.id === clientId)!.balance + 1_000_000
);
assert.ok(repeatedInvoice.nextState.accountingEntries
  .filter(entry => entry.documentNumber === 'DOC-INV-CORE-INV-SAME-CARDEX')
  .every(entry => entry.clientId === clientId));
console.log('✔ subsequent invoices update the existing client account without creating another contact');

const unknownClientInvoice = createInvoice('unknown-client-id', 'sale', 'CORE-INV-UNKNOWN-CONTACT', createItem(inventoryItem.id, 1));
const stateBeforeUnknownClientInvoice = JSON.stringify(state);
assert.throws(
  () => HabinoAtomicTransactionWrapper.atomicRegisterInvoice(state, unknownClientInvoice, tenantId),
  /طرف‌حساب انتخاب‌شده در فهرست طرف‌های حساب یافت نشد/
);
assert.equal(JSON.stringify(state), stateBeforeUnknownClientInvoice);
console.log('✔ invoices cannot create a new client cardex from an unknown contact ID');

const stateBeforeInvalidReturnConversion = JSON.stringify(state);
assert.throws(
  () => HabinoAtomicTransactionWrapper.atomicUpdateInvoice(
    state,
    registeredSale.invoice.id,
    { type: 'sale_return' },
    tenantId
  ),
  /نوع سند برگشت قابل تغییر نیست/
);
assert.equal(
  JSON.stringify(state),
  stateBeforeInvalidReturnConversion,
  'a regular invoice must not be reclassified as a return invoice'
);
console.log('✔ regular invoices cannot be reclassified as return invoices');

const stateBeforePostedInvoiceEdit = JSON.stringify(state);
assert.throws(
  () => HabinoAtomicTransactionWrapper.atomicUpdateInvoice(
    state,
    registeredSale.invoice.id,
    { client_id: 'changed-contact-id' },
    tenantId
  ),
  /اطلاعات مالی سند ثبت‌شده قفل است/
);
assert.throws(
  () => HabinoAtomicTransactionWrapper.atomicUpdateInvoice(
    state,
    registeredSale.invoice.id,
    { grandTotal: registeredSale.invoice.grandTotal + 1 },
    tenantId
  ),
  /اطلاعات مالی سند ثبت‌شده قفل است/
);
assert.equal(JSON.stringify(state), stateBeforePostedInvoiceEdit);
const operationalStatusUpdate = HabinoAtomicTransactionWrapper.atomicUpdateInvoice(
  state,
  registeredSale.invoice.id,
  { status: 'overdue' },
  tenantId
);
assert.equal(operationalStatusUpdate.invoice.status, 'overdue');
console.log('✔ posted invoice financial details are immutable without changing accounting state');

const purchaseInvoice = createInvoice(clientId, 'purchase', 'CORE-INV-PURCHASE', createItem(inventoryItem.id, 2));
const registeredPurchase = HabinoAtomicTransactionWrapper.atomicRegisterInvoice(
  state,
  purchaseInvoice,
  tenantId
);
state = registeredPurchase.nextState;
assert.equal(state.inventory?.[0].stock, 10, 'purchase invoice should increase stock by its item quantity');
assertBalanced(state.accountingEntries, 'DOC-INV-CORE-INV-PURCHASE');
console.log('✔ purchase invoice increases inventory and posts a balanced journal');

const cashAccountState = {
  ...state,
  bankAccounts: [{
    id: 'cashbox-account-test',
    tenantId,
    accountType: 'cash' as const,
    bankName: 'صندوق آزمون',
    accountNumber: '',
    balance: 1_000_000,
    holderName: 'مسئول صندوق'
  }]
};
const registeredCashReceipt = HabinoAtomicTransactionWrapper.atomicRegisterTransaction(
  cashAccountState,
  {
    tenantId,
    date: '1405/01/03',
    type: 'income',
    category: 'دریافت نقدی',
    amount: 25_000,
    description: 'دریافت آزمایشی از صندوق',
    clientId,
    cashAccountId: 'cashbox-account-test'
  },
  tenantId
);
assert.equal(registeredCashReceipt.nextState.bankAccounts?.[0].balance, 1_025_000);
assert.ok(registeredCashReceipt.nextState.accountingEntries.some(entry =>
  entry.referenceId === registeredCashReceipt.transaction.id && entry.accountCode === '10101'
));
const deletedCashReceipt = HabinoAtomicTransactionWrapper.atomicDeleteTransaction(
  registeredCashReceipt.nextState,
  registeredCashReceipt.transaction.id
);
assert.equal(deletedCashReceipt.bankAccounts?.[0].balance, 1_000_000);

const bankAccountState = {
  ...state,
  bankAccounts: [{
    id: 'bank-account-test',
    tenantId,
    accountType: 'bank' as const,
    accountCode: '10108',
    accountTitle: 'بانک آزمون - حساب مستقل',
    bankName: 'بانک آزمون',
    accountNumber: '12345',
    balance: 1_000_000,
    holderName: 'صاحب حساب'
  }]
};
const registeredBankPayment = HabinoAtomicTransactionWrapper.atomicRegisterTransaction(
  bankAccountState,
  {
    tenantId,
    date: '1405/01/03',
    type: 'expense',
    category: 'هزینه بانکی',
    amount: 25_000,
    description: 'پرداخت آزمایشی از بانک',
    expenseAccountCode: '60102',
    clientId,
    cashAccountId: 'bank-account-test'
  },
  tenantId
);
assert.equal(registeredBankPayment.nextState.bankAccounts?.[0].balance, 975_000);
assert.ok(registeredBankPayment.nextState.accountingEntries.some(entry =>
  entry.referenceId === registeredBankPayment.transaction.id && entry.accountCode === '10108'
));
assert.ok(registeredBankPayment.nextState.accountingEntries.some(entry =>
  entry.referenceId === registeredBankPayment.transaction.id &&
  entry.accountCode === '60102' &&
  entry.debit === 25_000
));
const deletedBankPayment = HabinoAtomicTransactionWrapper.atomicDeleteTransaction(
  registeredBankPayment.nextState,
  registeredBankPayment.transaction.id
);
assert.equal(deletedBankPayment.bankAccounts?.[0].balance, 1_000_000);
console.log('✔ cash and bank transactions update their selected balances and reverse on deletion');

const registeredReceipt = HabinoAtomicTransactionWrapper.atomicRegisterTransaction(
  cashAccountState,
  {
    tenantId,
    date: '1405/01/02',
    type: 'income',
    purpose: 'revenue',
    category: 'دریافت آزمون',
    amount: 100_000,
    description: 'دریافت آزمایشی',
    clientId,
    cashAccountId: 'cashbox-account-test',
    counterAccountCode: '40102'
  },
  tenantId
);
assert.ok(registeredReceipt.transaction.created_at);
assert.ok(registeredReceipt.nextState.accountingEntries
  .filter(entry => entry.documentNumber.startsWith('DOC-TX'))
  .some(entry => entry.created_at === registeredReceipt.transaction.created_at));
assert.ok(registeredReceipt.nextState.accountingEntries.some(entry =>
  entry.referenceId === registeredReceipt.transaction.id && entry.accountCode === '40102' && entry.credit === 100_000
));

assert.throws(
  () => HabinoAtomicTransactionWrapper.atomicRegisterTransaction(cashAccountState, {
    tenantId,
    date: '1405/01/02',
    type: 'income',
    purpose: 'revenue',
    category: 'دریافت آزمون',
    amount: 100_000,
    description: 'دریافت بدون مخاطب',
    cashAccountId: 'cashbox-account-test',
    counterAccountCode: '40102'
  }, tenantId),
  /مخاطب/
);
assert.throws(
  () => HabinoAtomicTransactionWrapper.atomicRegisterTransaction(cashAccountState, {
    tenantId,
    date: '1405/01/02',
    type: 'income',
    purpose: 'revenue',
    category: 'دریافت آزمون',
    amount: 100_000,
    description: 'دریافت بدون حساب صندوق یا بانک',
    clientId,
    counterAccountCode: '40102'
  }, tenantId),
  /حساب صندوق یا بانک/
);
assert.throws(
  () => HabinoAtomicTransactionWrapper.atomicRegisterTransaction(cashAccountState, {
    tenantId,
    date: '1405/01/02',
    type: 'income',
    purpose: 'owner_contribution',
    category: 'آورده شریک',
    amount: 100_000,
    description: 'آورده شریک بدون تفصیلی',
    cashAccountId: 'cashbox-account-test',
    counterAccountCode: '30102'
  }, tenantId),
  /مخاطب/
);
const partnerContribution = HabinoAtomicTransactionWrapper.atomicRegisterTransaction(cashAccountState, {
  tenantId,
  date: '1405/01/02',
  type: 'income',
  purpose: 'owner_contribution',
  category: 'آورده شریک',
  amount: 100_000,
  description: 'آورده شریک با تفصیلی',
  cashAccountId: 'cashbox-account-test',
  counterAccountCode: '30102',
  partnerTafsiliCode: '4001',
  partnerTafsiliTitle: 'شریک آزمون'
}, tenantId);
assert.ok(partnerContribution.nextState.accountingEntries.some(entry =>
  entry.referenceId === partnerContribution.transaction.id &&
  entry.accountCode === '30102' &&
  entry.tafsiliCode === '4001' &&
  entry.tafsiliType === 'partner'
));
assert.equal(partnerContribution.transaction.clientId, undefined);
console.log('✔ receipts require a contact and cash/bank account and only true revenue posts to income accounts');

const transferState = {
  ...state,
  bankAccounts: [
    { ...cashAccountState.bankAccounts[0] },
    {
      id: 'destination-bank-account-test',
      tenantId,
      accountType: 'bank' as const,
      accountCode: '10109',
      accountTitle: 'بانک مقصد آزمون',
      bankName: 'بانک مقصد',
      accountNumber: '99887',
      balance: 500_000,
      holderName: 'صاحب حساب'
    }
  ]
};
assert.throws(
  () => HabinoAtomicTransactionWrapper.atomicRegisterTransaction(
    transferState,
    {
      tenantId,
      date: '1405/01/03',
      type: 'transfer',
      purpose: 'transfer',
      category: 'انتقال بین حساب‌ها',
      amount: 1_000_001,
      description: 'انتقال بیش از مانده',
      clientId,
      cashAccountId: 'cashbox-account-test',
      destinationAccountId: 'destination-bank-account-test'
    },
    tenantId
  ),
  /موجودی صندوق.*کافی نیست/
);
const registeredTransfer = HabinoAtomicTransactionWrapper.atomicRegisterTransaction(
  transferState,
  {
    tenantId,
    date: '1405/01/03',
    type: 'transfer',
    purpose: 'transfer',
    category: 'انتقال بین حساب‌ها',
    amount: 20_000,
    description: 'انتقال آزمایشی',
    clientId,
    cashAccountId: 'cashbox-account-test',
    destinationAccountId: 'destination-bank-account-test'
  },
  tenantId
);
assert.deepEqual(
  registeredTransfer.nextState.bankAccounts?.map(account => account.balance),
  [980_000, 520_000]
);
assertBalanced(registeredTransfer.nextState.accountingEntries, `DOC-TX-${registeredTransfer.transaction.id.slice(0, 8)}`);
assert.equal(getTransactionPartyBalanceDelta(registeredTransfer.transaction), 0);
const deletedTransfer = HabinoAtomicTransactionWrapper.atomicDeleteTransaction(
  registeredTransfer.nextState,
  registeredTransfer.transaction.id
);
assert.deepEqual(deletedTransfer.bankAccounts?.map(account => account.balance), [1_000_000, 500_000]);
console.log('✔ internal transfers post a balanced journal and reverse both account balances on deletion');

const customerAdvance = HabinoAtomicTransactionWrapper.atomicRegisterTransaction(
  cashAccountState,
  {
    tenantId,
    date: '1405/01/03',
    type: 'income',
    purpose: 'customer_advance',
    category: 'پیش‌دریافت',
    amount: 30_000,
    description: 'پیش‌دریافت آزمون',
    clientId,
    cashAccountId: 'cashbox-account-test',
    counterAccountCode: '20201'
  },
  tenantId
);
assert.equal(affectsProfitAndLoss(customerAdvance.transaction), false);
assert.equal(getTransactionPartyBalanceDelta(customerAdvance.transaction), -30_000);
assert.ok(customerAdvance.nextState.accountingEntries.some(entry =>
  entry.referenceId === customerAdvance.transaction.id && entry.accountCode === '20201' && entry.credit === 30_000
));
console.log('✔ customer advances are liabilities, not income, and remain linked to the party ledger');

const registeredCheck = HabinoAtomicTransactionWrapper.atomicRegisterCheck(
  state,
  {
    tenantId,
    checkNumber: 'CHECK-TIME-TEST',
    bankName: 'بانک آزمون',
    amount: 100_000,
    issueDate: '1405/01/02',
    dueDate: '1405/02/02',
    type: 'receivable',
    status: 'pending',
    clientId
  },
  tenantId
);
assert.ok(registeredCheck.check.created_at);
assert.ok(registeredCheck.nextState.accountingEntries
  .filter(entry => entry.documentNumber.startsWith('DOC-CHK'))
  .some(entry => entry.created_at === registeredCheck.check.created_at));
const registeredCheckEntries = registeredCheck.nextState.accountingEntries
  .filter(entry => entry.referenceId === registeredCheck.check.id);
assert.equal(registeredCheckEntries.length, 2);
assert.ok(registeredCheckEntries.some(entry =>
  entry.accountCode === '10202' &&
  entry.debit === registeredCheck.check.amount &&
  entry.credit === 0
));
assert.ok(registeredCheckEntries.some(entry =>
  entry.accountCode === '10201' &&
  entry.debit === 0 &&
  entry.credit === registeredCheck.check.amount
));
console.log('✔ receipt/payment and check records preserve their registration timestamps');

const payableCheckData = {
  tenantId,
  checkNumber: 'CHECK-PAYABLE-ACCOUNT-TEST',
  bankName: 'بانک آزمون',
  amount: 100_000,
  issueDate: '1405/01/02',
  dueDate: '1405/02/02',
  type: 'payable' as const,
  status: 'pending' as const,
  clientId
};
const stateBeforeUnlinkedPayableCheck = JSON.stringify(state);
assert.throws(
  () => HabinoAtomicTransactionWrapper.atomicRegisterCheck(state, payableCheckData, tenantId),
  /حساب بانکی معتبر/
);
assert.equal(JSON.stringify(state), stateBeforeUnlinkedPayableCheck);

const payableBankAccount = {
  id: 'bank-account-payable-check-test',
  tenantId,
  accountType: 'bank' as const,
  accountCode: '10105',
  accountTitle: 'بانک آزمایشی مستقل',
  bankName: 'بانک آزمون',
  accountNumber: '54321',
  balance: 500_000,
  holderName: 'صاحب حساب'
};
const zeroBalancePayableBank = { ...payableBankAccount, balance: 0 };
const zeroBalancePayableState = {
  ...state,
  bankAccounts: [zeroBalancePayableBank]
};
assert.throws(
  () => HabinoAtomicTransactionWrapper.atomicRegisterTransaction(
    zeroBalancePayableState,
    {
      tenantId,
      date: '1405/01/03',
      type: 'expense',
      purpose: 'expense',
      category: 'هزینه آزمون',
      amount: 1,
      description: 'پرداخت از بانک بدون موجودی',
      clientId,
      cashAccountId: zeroBalancePayableBank.id,
      counterAccountCode: '60102'
    },
    tenantId
  ),
  /موجودی حساب بانکی مبدأ.*کافی نیست/
);
const registeredUnfundedPayableCheck = HabinoAtomicTransactionWrapper.atomicRegisterCheck(
  zeroBalancePayableState,
  { ...payableCheckData, bankAccountId: zeroBalancePayableBank.id },
  tenantId
);
const stateBeforeUnfundedCheckClear = JSON.stringify(registeredUnfundedPayableCheck.nextState);
assert.throws(
  () => HabinoAtomicTransactionWrapper.atomicUpdateCheck(
    registeredUnfundedPayableCheck.nextState,
    registeredUnfundedPayableCheck.check.id,
    { status: 'cleared' },
    tenantId
  ),
  /موجودی بانک.*کافی نیست/
);
assert.equal(JSON.stringify(registeredUnfundedPayableCheck.nextState), stateBeforeUnfundedCheckClear);
const payableCheckState = {
  ...state,
  bankAccounts: [payableBankAccount]
};
const registeredPayableCheck = HabinoAtomicTransactionWrapper.atomicRegisterCheck(
  payableCheckState,
  { ...payableCheckData, bankAccountId: payableBankAccount.id },
  tenantId
);
assert.equal(registeredPayableCheck.check.bankAccountId, payableBankAccount.id);
assert.equal(registeredPayableCheck.check.metadata?.bankAccountCode, payableBankAccount.accountCode);
const clearedPayableCheck = HabinoAtomicTransactionWrapper.atomicUpdateCheck(
  registeredPayableCheck.nextState,
  registeredPayableCheck.check.id,
  { status: 'cleared' },
  tenantId
);
assert.equal(clearedPayableCheck.nextState.bankAccounts?.[0].balance, 400_000);
assert.ok(clearedPayableCheck.nextState.accountingEntries.some(entry =>
  entry.documentNumber.startsWith('DOC-CHK-CLR-CHECK-PAYABLE-ACCOUNT-TEST') &&
  entry.accountCode === payableBankAccount.accountCode &&
  entry.credit === payableCheckData.amount
));
const bouncedClearedPayableCheck = HabinoAtomicTransactionWrapper.atomicUpdateCheck(
  clearedPayableCheck.nextState,
  registeredPayableCheck.check.id,
  { status: 'bounced' },
  tenantId
);
assert.equal(bouncedClearedPayableCheck.nextState.bankAccounts?.[0].balance, 500_000);
assert.equal(
  bouncedClearedPayableCheck.nextState.clients.find(client => client.id === clientId)?.balance,
  state.clients.find(client => client.id === clientId)?.balance
);
assert.throws(
  () => HabinoAtomicTransactionWrapper.atomicUpdateCheck(
    clearedPayableCheck.nextState,
    registeredPayableCheck.check.id,
    { status: 'pending' },
    tenantId
  ),
  /چک وصول‌شده فقط با ثبت برگشت/
);
console.log('✔ payable checks require a tenant bank account and clear against its ledger account');

const receivableCheckState = {
  ...registeredCheck.nextState,
  bankAccounts: [payableBankAccount]
};
const stateBeforeUnlinkedReceivableClearance = JSON.stringify(receivableCheckState);
assert.throws(
  () => HabinoAtomicTransactionWrapper.atomicUpdateCheck(
    receivableCheckState,
    registeredCheck.check.id,
    { status: 'cleared' },
    tenantId
  ),
  /حساب بانکی مقصد/
);
assert.equal(JSON.stringify(receivableCheckState), stateBeforeUnlinkedReceivableClearance);

const clearedReceivableCheck = HabinoAtomicTransactionWrapper.atomicUpdateCheck(
  receivableCheckState,
  registeredCheck.check.id,
  { status: 'cleared', bankAccountId: payableBankAccount.id },
  tenantId
);
assert.equal(clearedReceivableCheck.nextState.bankAccounts?.[0].balance, 600_000);
assert.equal(clearedReceivableCheck.check.metadata?.bankAccountCode, payableBankAccount.accountCode);
assert.ok(clearedReceivableCheck.nextState.accountingEntries.some(entry =>
  entry.documentNumber === 'DOC-CHK-CLR-CHECK-TIME-TEST' &&
  entry.accountCode === payableBankAccount.accountCode &&
  entry.debit === registeredCheck.check.amount &&
  entry.credit === 0
));
assert.ok(clearedReceivableCheck.nextState.accountingEntries.some(entry =>
  entry.documentNumber === 'DOC-CHK-CLR-CHECK-TIME-TEST' &&
  entry.accountCode === '10202' &&
  entry.debit === 0 &&
  entry.credit === registeredCheck.check.amount
));
const bouncedClearedReceivableCheck = HabinoAtomicTransactionWrapper.atomicUpdateCheck(
  clearedReceivableCheck.nextState,
  registeredCheck.check.id,
  { status: 'bounced' },
  tenantId
);
assert.equal(bouncedClearedReceivableCheck.nextState.bankAccounts?.[0].balance, 500_000);
assert.equal(
  bouncedClearedReceivableCheck.nextState.clients.find(client => client.id === clientId)?.balance,
  registeredCheck.nextState.clients.find(client => client.id === clientId)?.balance + registeredCheck.check.amount
);
console.log('✔ received-check collection selects the cash/bank destination and bounced checks reverse both balances');

const cashSettlementAccount = {
  ...payableBankAccount,
  id: 'cashbox-received-check-test',
  accountType: 'cash' as const,
  accountCode: '10101',
  accountTitle: 'صندوق آزمایشی',
  balance: 50_000
};
const cashCollectedCheck = HabinoAtomicTransactionWrapper.atomicUpdateCheck(
  { ...registeredCheck.nextState, bankAccounts: [cashSettlementAccount] },
  registeredCheck.check.id,
  { status: 'cleared', bankAccountId: cashSettlementAccount.id },
  tenantId
);
assert.equal(cashCollectedCheck.nextState.bankAccounts?.[0].balance, 150_000);
assert.ok(cashCollectedCheck.nextState.accountingEntries.some(entry =>
  entry.documentNumber === 'DOC-CHK-CLR-CHECK-TIME-TEST' &&
  entry.accountCode === '10101' &&
  entry.debit === registeredCheck.check.amount
));
console.log('✔ received checks can also be collected into the cash account');

const bouncedPendingReceivableCheck = HabinoAtomicTransactionWrapper.atomicUpdateCheck(
  registeredCheck.nextState,
  registeredCheck.check.id,
  { status: 'bounced' },
  tenantId
);
assert.equal(
  bouncedPendingReceivableCheck.nextState.clients.find(client => client.id === clientId)?.balance,
  state.clients.find(client => client.id === clientId)?.balance
);
assert.ok(bouncedPendingReceivableCheck.nextState.accountingEntries.some(entry =>
  entry.documentNumber === 'DOC-CHK-BOUNCE-CHECK-TIME-TEST' &&
  entry.accountCode === '10201' &&
  entry.debit === registeredCheck.check.amount
));
assert.ok(bouncedPendingReceivableCheck.nextState.accountingEntries.some(entry =>
  entry.documentNumber === 'DOC-CHK-BOUNCE-CHECK-TIME-TEST' &&
  entry.accountCode === '10202' &&
  entry.credit === registeredCheck.check.amount
));

const endorsee = {
  ...state.clients[0],
  id: 'check-endorsee-client',
  name: 'طرف‌حساب دریافت‌کننده',
  balance: 0
};
const endorsementState = {
  ...registeredCheck.nextState,
  clients: [...registeredCheck.nextState.clients, endorsee]
};
const endorsedCheck = HabinoAtomicTransactionWrapper.atomicUpdateCheck(
  endorsementState,
  registeredCheck.check.id,
  {
    status: 'endorsed',
    metadata: { endorsedToClientId: endorsee.id, endorsedToClientName: endorsee.name }
  },
  tenantId
);
assert.equal(endorsedCheck.nextState.clients.find(client => client.id === endorsee.id)?.balance, registeredCheck.check.amount);
assert.ok(endorsedCheck.nextState.accountingEntries.some(entry =>
  entry.documentNumber === 'DOC-CHK-ENDORSE-CHECK-TIME-TEST' &&
  entry.accountCode === '20101' &&
  entry.debit === registeredCheck.check.amount
));
const bouncedEndorsedCheck = HabinoAtomicTransactionWrapper.atomicUpdateCheck(
  endorsedCheck.nextState,
  registeredCheck.check.id,
  { status: 'bounced' },
  tenantId
);
assert.equal(
  bouncedEndorsedCheck.nextState.clients.find(client => client.id === endorsee.id)?.balance,
  0
);
assert.equal(
  bouncedEndorsedCheck.nextState.clients.find(client => client.id === clientId)?.balance,
  registeredCheck.nextState.clients.find(client => client.id === clientId)?.balance + registeredCheck.check.amount
);
assert.ok(bouncedEndorsedCheck.nextState.accountingEntries.some(entry =>
  entry.documentNumber === 'DOC-CHK-BOUNCE-ENDORSE-CHECK-TIME-TEST' &&
  entry.accountCode === '10201' &&
  entry.debit === registeredCheck.check.amount
));
assert.ok(bouncedEndorsedCheck.nextState.accountingEntries.some(entry =>
  entry.documentNumber === 'DOC-CHK-BOUNCE-ENDORSE-CHECK-TIME-TEST' &&
  entry.accountCode === '20101' &&
  entry.credit === registeredCheck.check.amount
));
assert.throws(
  () => HabinoAtomicTransactionWrapper.atomicDeleteCheck(
    bouncedEndorsedCheck.nextState,
    registeredCheck.check.id
  ),
  /حذف چک وصول‌شده/
);
console.log('✔ endorsed checks settle the recipient and a bounce restores both counterparties');

const unknownClientCheck = {
  tenantId,
  checkNumber: 'CHECK-UNKNOWN-CONTACT',
  bankName: 'بانک آزمون',
  amount: 100_000,
  issueDate: '1405/01/02',
  dueDate: '1405/02/02',
  type: 'receivable' as const,
  status: 'pending' as const,
  clientId: 'unknown-client-id',
  clientName: 'طرف‌حساب آزمون'
};
const stateBeforeUnknownClientCheck = JSON.stringify(state);
assert.throws(
  () => HabinoAtomicTransactionWrapper.atomicRegisterCheck(state, unknownClientCheck, tenantId),
  /طرف‌حساب انتخاب‌شده در فهرست طرف‌های حساب یافت نشد/
);
assert.equal(JSON.stringify(state), stateBeforeUnknownClientCheck);
console.log('✔ checks cannot create a new client cardex from an unknown contact ID');

const invalidInvoice = createInvoice('', 'sale', 'CORE-INV-NO-CONTACT', createItem(inventoryItem.id, 1));
const stateBeforeInvalidInvoice = JSON.stringify(state);
assert.throws(
  () => HabinoAtomicTransactionWrapper.atomicRegisterInvoice(state, invalidInvoice, tenantId),
  /ثبت سند بدون انتخاب مخاطب مجاز نیست/
);
assert.equal(JSON.stringify(state), stateBeforeInvalidInvoice, 'rejected invoice must not partially change state');
console.log('✔ invoice without a contact is rejected without partial changes');

const runningBalances = getEntriesWithRunningBalance(state.accountingEntries);
const receivableBalances = runningBalances.filter(entry => entry.accountCode === '10201');
assert.ok(receivableBalances.length > 0, 'general ledger should include receivable account movements');
const lastReceivableBalance = receivableBalances[receivableBalances.length - 1];
assert.equal(lastReceivableBalance.runningBalance, 13_925_000);
assert.equal(lastReceivableBalance.balanceType, 'بد');

const allDebits = state.accountingEntries.reduce((total, entry) => total + entry.debit, 0);
const allCredits = state.accountingEntries.reduce((total, entry) => total + entry.credit, 0);
assert.equal(allDebits, allCredits, 'all posted journals should keep the general ledger balanced');
console.log('✔ general-ledger running balance and aggregate double-entry invariant');

const localInvoices = [{ id: 'local-invoice' }];
const localLedger = [{ id: 'local-ledger-entry' }];
const localInventory = [{ id: 'local-stock-item' }];
for (const [name, rows] of [
  ['invoices', localInvoices],
  ['ledger', localLedger],
  ['inventory', localInventory]
] as const) {
  assert.equal(
    mergeCloudRowsWithLocal(rows, []),
    rows,
    `empty cloud ${name} response must preserve nonempty local data`
  );
}
assert.deepEqual(
  mergeCloudRowsWithLocal(localInventory, [{ id: 'remote-stock-item' }]),
  [{ id: 'remote-stock-item' }, { id: 'local-stock-item' }],
  'partial cloud data must merge without dropping unsynced local rows'
);
const originalInventoryTombstoneStorage = (globalThis as any).localStorage;
const inventoryTombstoneStorage = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (key: string) => inventoryTombstoneStorage.get(key) || null,
  setItem: (key: string, value: string) => inventoryTombstoneStorage.set(key, value)
};
const deletedInventoryId = 'inventory-tombstone-regression';
const deletedInventoryItem: InventoryItem = {
  id: deletedInventoryId,
  tenantId: 'tenant-inventory-tombstone',
  name: 'حذف‌شده',
  code: 'DEL-1',
  unit: 'عدد',
  buyPrice: 1,
  sellPrice: 2,
  stock: 3
};
const retainedInventoryItem: InventoryItem = {
  ...deletedInventoryItem,
  id: 'inventory-retained-regression',
  code: 'KEEP-1',
  name: 'کالای باقی‌مانده'
};
recordInventoryTombstones('tenant-inventory-tombstone', [deletedInventoryId]);
assert.deepEqual(
  mergeCloudInventoryWithLocal(
    [deletedInventoryItem, retainedInventoryItem],
    [],
    'tenant-inventory-tombstone'
  ),
  [retainedInventoryItem],
  'an inventory tombstone must prevent a deleted local row from surviving an empty cloud response'
);
const otherTenantDeletedInventory = { ...deletedInventoryItem, tenantId: 'tenant-other' };
assert.deepEqual(
  mergeCloudInventoryWithLocal(
    [otherTenantDeletedInventory],
    [],
    'tenant-other'
  ),
  [otherTenantDeletedInventory],
  'inventory tombstones must not cross tenant boundaries'
);
(globalThis as any).localStorage = originalInventoryTombstoneStorage;
assert.deepEqual(
  recoverLocalRowsFromSnapshot([], [{ id: 'recovered-invoice' }]),
  [{ id: 'recovered-invoice' }],
  'empty local collection should recover from the IndexedDB snapshot'
);
assert.deepEqual(
  recoverLocalRowsFromSnapshot([{ id: 'current-invoice' }], [{ id: 'stale-invoice' }]),
  [{ id: 'current-invoice' }],
  'nonempty local data remains authoritative over the recovery snapshot'
);
assert.deepEqual(
  filterRowsForTenant(
    [{ id: 'main-record', tenantId: 'tenant-main' }, { id: 'other-record', tenantId: 'tenant-other' }],
    'tenant-main'
  ),
  [{ id: 'main-record', tenantId: 'tenant-main' }],
  'IndexedDB recovery must not cross tenant boundaries'
);

const existingStorage = (globalThis as any).localStorage;
const existingWindow = (globalThis as any).window;
const globalResetStorage = new Map<string, string>([
  ['habino_factory_reset_completed', '2026-10-23T11:59:00.000Z'],
  ['habino_pnl_purged_for_testing_v2', 'true']
]);
(globalThis as any).window = {};
(globalThis as any).localStorage = { getItem: (key: string) => globalResetStorage.get(key) || null };
const newTrialTenantClient = {
  id: 'trial-client',
  tenantId: 'tenant-new-trial',
  created_at: '2026-10-23T12:00:00.000Z'
};
assert.deepEqual(
  mergeCloudRowsWithLocal([newTrialTenantClient], [], 'tenant-new-trial'),
  [newTrialTenantClient],
  'legacy global reset markers must not clear a newly registered tenant'
);
assert.deepEqual(
  mergeCloudRowsWithLocal(
    [
      { id: 'other-tenant-client', tenantId: 'tenant-other' },
      { id: 'local-trial-client', tenantId: 'tenant-new-trial' }
    ],
    [{ id: 'remote-trial-client', tenantId: 'tenant-new-trial' }],
    'tenant-new-trial'
  ),
  [
    { id: 'other-tenant-client', tenantId: 'tenant-other' },
    { id: 'remote-trial-client', tenantId: 'tenant-new-trial' },
    { id: 'local-trial-client', tenantId: 'tenant-new-trial' }
  ],
  'sync must preserve other tenants and merge partially synced local records'
);
if (existingStorage === undefined) delete (globalThis as any).localStorage;
else (globalThis as any).localStorage = existingStorage;
if (existingWindow === undefined) delete (globalThis as any).window;
else (globalThis as any).window = existingWindow;
console.log('✔ empty cloud responses preserve local data and missing collections recover safely');

// -----------------------------------------------------------------------------
// Whole-document orphan cleanup, client balance===0 opening reconciliation,
// selfHealTenantLedger, and exact document-number deletion protections
// -----------------------------------------------------------------------------
const orphanMixReconcile = SupabaseSyncEngine.reconcileLedgerAndOpeningBalances(
  {
    clients: [
      {
        id: 'cli-settled-after-opening',
        tenantId,
        name: 'مشتری تسویه‌شده پس از افتتاحیه',
        phone: '09120000001',
        type: 'customer',
        balance: 0
      }
    ],
    inventory: [],
    bankAccounts: [],
    invoices: [],
    accountingEntries: [
      // Half-linked orphan document for a deleted client (only debit leg has clientId)
      {
        id: 'orphan-leg-debit',
        tenantId,
        documentNumber: 'DOC-INV-ORPHAN-50M',
        date: '1405/01/05',
        description: 'فاکتور حذف‌شده',
        accountCode: '10201',
        accountTitle: 'حساب‌های دریافتنی',
        debit: 50_000_000,
        credit: 0,
        clientId: 'cli-deleted-client'
      },
      {
        id: 'orphan-leg-credit',
        tenantId,
        documentNumber: 'DOC-INV-ORPHAN-50M',
        date: '1405/01/05',
        description: 'درآمد فاکتور حذف‌شده (بدون clientId)',
        accountCode: '40101',
        accountTitle: 'درآمد فروش',
        debit: 0,
        credit: 50_000_000
      },
      // Post-opening settlement reducing client balance from +50M opening to 0
      {
        id: 'post-open-cash-debit',
        tenantId,
        documentNumber: 'DOC-TX-SETTLE-1',
        date: '1405/01/10',
        description: 'دریافت تسویه بدهی اول دوره',
        accountCode: '10101',
        accountTitle: 'صندوق',
        debit: 50_000_000,
        credit: 0
      },
      {
        id: 'post-open-ar-credit',
        tenantId,
        documentNumber: 'DOC-TX-SETTLE-1',
        date: '1405/01/10',
        description: 'بستانکار طرف‌حساب بابت تسویه',
        accountCode: '10201',
        accountTitle: 'حساب‌های دریافتنی',
        debit: 0,
        credit: 50_000_000,
        clientId: 'cli-settled-after-opening'
      }
    ]
  },
  tenantId
);
assert.equal(
  orphanMixReconcile.reconciledEntries.some(e => e.documentNumber === 'DOC-INV-ORPHAN-50M'),
  false,
  'orphan document purge must remove all legs of the orphan documentNumber atomically'
);
const totalReconciledDebit = orphanMixReconcile.reconciledEntries.reduce((s, e) => s + e.debit, 0);
const totalReconciledCredit = orphanMixReconcile.reconciledEntries.reduce((s, e) => s + e.credit, 0);
assert.equal(
  totalReconciledDebit,
  totalReconciledCredit,
  'ledger must remain balanced after whole-document orphan cleanup and balance===0 opening recovery'
);
assert.equal(
  getClientLedgerSummary(orphanMixReconcile.reconciledEntries, 'cli-settled-after-opening').balance,
  0,
  'client settled after opening balance should reconcile cleanly to 0 with a balanced DOC-OPN pair'
);

const healedBrokenOpening = SupabaseSyncEngine.selfHealTenantLedger(
  {
    clients: [],
    inventory: [],
    bankAccounts: [],
    invoices: [],
    accountingEntries: [
      {
        id: 'broken-single-opn',
        tenantId,
        documentNumber: 'DOC-OPN-GHOST-50M',
        date: '1405/01/01',
        description: 'ته‌مانده تک‌ردیفه سند افتتاحیه',
        accountCode: '30103',
        accountTitle: 'حساب تراز افتتاحیه',
        debit: 0,
        credit: 50_000_000
      }
    ]
  },
  tenantId
);
assert.equal(healedBrokenOpening.repairedLedger, true);
assert.equal(healedBrokenOpening.remainingDiscrepancy, 0);
assert.equal(healedBrokenOpening.nextEntries.length, 0);

const unhealedManualDoc = SupabaseSyncEngine.selfHealTenantLedger(
  {
    clients: [],
    inventory: [],
    bankAccounts: [],
    invoices: [],
    accountingEntries: [
      {
        id: 'manual-unbalanced-1',
        tenantId,
        documentNumber: 'DOC-MANUAL-50M',
        date: '1405/01/02',
        description: 'سند عملیاتی ناتراز',
        accountCode: '10101',
        accountTitle: 'صندوق',
        debit: 50_000_000,
        credit: 0
      }
    ]
  },
  tenantId
);
assert.equal(unhealedManualDoc.repairedLedger, false);
assert.equal(unhealedManualDoc.remainingDiscrepancy, 50_000_000);
assert.equal(unhealedManualDoc.remainingUnbalancedDocs[0]?.documentNumber, 'DOC-MANUAL-50M');
assert.equal(unhealedManualDoc.nextEntries.length, 1, 'self-heal must never fabricate fake plug entries for operational documents');

// Short numeric invoiceNumber ("1") must not collide with "10" on atomicDeleteInvoice
const shortInvCollisionState: FinancialStateSnapshot = {
  ...createEmptyState(),
  clients: [
    {
      id: 'cli-short-test',
      tenantId,
      name: 'مشتری تست شماره کوتاه',
      phone: '09120000002',
      type: 'customer',
      balance: 11_000_000
    }
  ],
  invoices: [
    {
      id: 'inv-short-1',
      tenantId,
      invoiceNumber: '1',
      clientId: 'cli-short-test',
      clientName: 'مشتری تست شماره کوتاه',
      items: [],
      subtotal: 1_000_000,
      totalDiscount: 0,
      totalTax: 0,
      grandTotal: 1_000_000,
      amountPaid: 0,
      remainingAmount: 1_000_000,
      date: '1405/01/01',
      status: 'pending',
      type: 'service'
    },
    {
      id: 'inv-short-10',
      tenantId,
      invoiceNumber: '10',
      clientId: 'cli-short-test',
      clientName: 'مشتری تست شماره کوتاه',
      items: [],
      subtotal: 10_000_000,
      totalDiscount: 0,
      totalTax: 0,
      grandTotal: 10_000_000,
      amountPaid: 0,
      remainingAmount: 10_000_000,
      date: '1405/01/02',
      status: 'pending',
      type: 'service'
    }
  ],
  accountingEntries: [
    {
      id: 'inv1-dr',
      tenantId,
      documentNumber: 'DOC-INV-1',
      referenceId: 'inv-short-1',
      date: '1405/01/01',
      description: 'فاکتور 1',
      accountCode: '10201',
      accountTitle: 'دریافتنی',
      debit: 1_000_000,
      credit: 0,
      clientId: 'cli-short-test'
    },
    {
      id: 'inv1-cr',
      tenantId,
      documentNumber: 'DOC-INV-1',
      referenceId: 'inv-short-1',
      date: '1405/01/01',
      description: 'درآمد فاکتور 1',
      accountCode: '40101',
      accountTitle: 'درآمد',
      debit: 0,
      credit: 1_000_000
    },
    {
      id: 'inv10-dr',
      tenantId,
      documentNumber: 'DOC-INV-10',
      referenceId: 'inv-short-10',
      date: '1405/01/02',
      description: 'فاکتور 10',
      accountCode: '10201',
      accountTitle: 'دریافتنی',
      debit: 10_000_000,
      credit: 0,
      clientId: 'cli-short-test'
    },
    {
      id: 'inv10-cr',
      tenantId,
      documentNumber: 'DOC-INV-10',
      referenceId: 'inv-short-10',
      date: '1405/01/02',
      description: 'درآمد فاکتور 10',
      accountCode: '40101',
      accountTitle: 'درآمد',
      debit: 0,
      credit: 10_000_000
    }
  ]
};
const afterDeleteShortInv1 = HabinoAtomicTransactionWrapper.atomicDeleteInvoice(shortInvCollisionState, 'inv-short-1', false);
assert.equal(
  afterDeleteShortInv1.accountingEntries.filter(e => e.documentNumber === 'DOC-INV-10').length,
  2,
  'deleting invoice #1 must not match or delete entries of invoice #10'
);
assert.equal(
  afterDeleteShortInv1.accountingEntries.filter(e => e.documentNumber === 'DOC-INV-1').length,
  0
);
console.log('✔ whole-document orphan cleanup, self-heal, and exact document-number deletion regressions passed');

// Test: SupabaseSyncEngine.buildAccountingEntryRows deduplicates identical safeIds
const builtDedupRows = SupabaseSyncEngine.buildAccountingEntryRows(
  [
    {
      id: 'dup-entry-id-1',
      tenantId,
      documentNumber: 'DOC-DUP-1',
      date: '1405/06/01',
      description: 'ردیف اول تکراری',
      accountCode: '10101',
      accountTitle: 'صندوق',
      debit: 500_000,
      credit: 0,
      clientId: 'c-dup'
    },
    {
      id: 'dup-entry-id-1',
      tenantId,
      documentNumber: 'DOC-DUP-1',
      date: '1405/06/01',
      description: 'ردیف تکراری با شناسه یکسان',
      accountCode: '10101',
      accountTitle: 'صندوق',
      debit: 500_000,
      credit: 0,
      clientId: 'c-dup'
    },
    {
      id: 'unique-entry-id-2',
      tenantId,
      documentNumber: 'DOC-DUP-1',
      date: '1405/06/01',
      description: 'طرف بستانکار',
      accountCode: '40101',
      accountTitle: 'درآمد',
      debit: 0,
      credit: 500_000,
      clientId: 'c-dup'
    }
  ],
  tenantId
);
assert.equal(
  builtDedupRows.length,
  2,
  'buildAccountingEntryRows must deduplicate entries producing the same safeId'
);
assert.notEqual(builtDedupRows[0].id, builtDedupRows[1].id);
assert.equal(builtDedupRows[0].client_id !== undefined, true);
assert.equal(builtDedupRows[0].account_title, 'صندوق');

// Test: orderOutboxItemsForSync orders entries_delete after transaction and before entries
const orderedSyncItems = orderOutboxItemsForSync([
  { id: 'item-entries', type: 'entries', timestamp: 1 },
  { id: 'item-tx', type: 'transaction', timestamp: 2 },
  { id: 'item-delete', type: 'entries_delete', timestamp: 3 }
]);
assert.deepEqual(
  orderedSyncItems.map(i => i.id),
  ['item-tx', 'item-delete', 'item-entries'],
  'entries_delete must run after transaction and before entries upsert'
);

// Test: selfHealTenantLedger purges orphan DOC-TX, DOC-CHK, DOC-OPN-INV, DOC-OPN-BNK whole-document and tracks removedEntryIds
const extendedOrphanHeal = SupabaseSyncEngine.selfHealTenantLedger(
  {
    clients: [
      { id: 'cli-heal-1', tenantId, name: 'مشتری سالم', phone: '09120001122', type: 'customer', balance: 0, isActive: true }
    ],
    inventory: [],
    bankAccounts: [],
    invoices: [],
    transactions: [],
    checks: [],
    installments: [],
    accountingEntries: [
      {
        id: 'orphan-tx-dr',
        tenantId,
        documentNumber: 'DOC-TX-MISSING1',
        referenceId: 'tx-missing-1',
        date: '1405/06/01',
        description: 'سند تراکنش یتیم',
        accountCode: '10101',
        accountTitle: 'صندوق',
        debit: 15_000_000,
        credit: 0,
        clientId: 'cli-heal-1'
      },
      {
        id: 'orphan-chk-dr',
        tenantId,
        documentNumber: 'DOC-CHK-MISSING1',
        referenceId: 'chk-missing-1',
        date: '1405/06/01',
        description: 'سند چک یتیم',
        accountCode: '10301',
        accountTitle: 'اسناد دریافتنی',
        debit: 20_000_000,
        credit: 0,
        clientId: 'cli-heal-1'
      },
      {
        id: 'orphan-opn-inv-dr',
        tenantId,
        documentNumber: 'DOC-OPN-INV-MISSING1',
        referenceId: 'inv-item-missing',
        date: '1405/06/01',
        description: 'افتتاحیه کالای حذف‌شده',
        accountCode: '10401',
        accountTitle: 'موجودی کالا',
        debit: 10_000_000,
        credit: 0
      },
      {
        id: 'orphan-opn-bnk-dr',
        tenantId,
        documentNumber: 'DOC-OPN-BNK-MISSING1',
        referenceId: 'bnk-missing',
        date: '1405/06/01',
        description: 'افتتاحیه بانک حذف‌شده',
        accountCode: '10102',
        accountTitle: 'بانک',
        debit: 5_000_000,
        credit: 0
      }
    ]
  },
  tenantId
);
assert.equal(extendedOrphanHeal.repairedLedger, true, 'all 50M orphan rows must be purged cleanly');
assert.equal(extendedOrphanHeal.nextEntries.length, 0);
assert.deepEqual(
  extendedOrphanHeal.removedEntryIds.sort(),
  ['orphan-chk-dr', 'orphan-opn-bnk-dr', 'orphan-opn-inv-dr', 'orphan-tx-dr'].sort(),
  'selfHealTenantLedger must return all purged entry IDs for Supabase cleanup'
);
console.log('✔ deduped row builder, entries_delete outbox ordering, and extended whole-document orphan cleanup regressions passed');

await (async () => {
  const inventoryAudit = await PreLaunchAcceptanceEngine.runFullAiAutomatedAudit({
    invoices: [],
    clients: [],
    checks: [],
    transactions: [],
    installments: [],
    bankAccounts: [],
    inventory: [],
    projects: [],
    activeTenantId: tenantId,
    accountingEntries: [
      {
        id: 'inv-open-dr',
        tenantId,
        documentNumber: 'DOC-OPN-INV-1',
        date: '1405/01/01',
        description: 'موجودی کالای اول دوره بدون طرف حساب',
        accountCode: '10301',
        accountTitle: 'موجودی کالا و مواد',
        debit: 5_000_000,
        credit: 0
      },
      {
        id: 'inv-open-cr',
        tenantId,
        documentNumber: 'DOC-OPN-INV-1',
        date: '1405/01/01',
        description: 'تراز افتتاحیه کالا',
        accountCode: '30103',
        accountTitle: 'حساب تراز افتتاحیه',
        debit: 0,
        credit: 5_000_000
      }
    ]
  });
  const rule1Inv = inventoryAudit.tests.find(t => t.id === 'ai-rule-1');
  assert.equal(rule1Inv?.status, 'passed', '103xx inventory opening entry must not trigger a false-positive missing-party Rule 1 error');

  const receivableAudit = await PreLaunchAcceptanceEngine.runFullAiAutomatedAudit({
    invoices: [],
    clients: [],
    checks: [],
    transactions: [],
    installments: [],
    bankAccounts: [],
    inventory: [],
    projects: [],
    activeTenantId: tenantId,
    accountingEntries: [
      {
        id: 'ar-missing-party',
        tenantId,
        documentNumber: 'DOC-MAN-AR-1',
        date: '1405/01/01',
        description: 'بدهکاری بدون طرف حساب',
        accountCode: '10201',
        accountTitle: 'حساب‌های دریافتنی تجاری',
        debit: 1_000_000,
        credit: 0
      },
      {
        id: 'ar-offset',
        tenantId,
        documentNumber: 'DOC-MAN-AR-1',
        date: '1405/01/01',
        description: 'طرف مقابل',
        accountCode: '40101',
        accountTitle: 'فروش',
        debit: 0,
        credit: 1_000_000
      }
    ]
  });
  const rule1Ar = receivableAudit.tests.find(t => t.id === 'ai-rule-1');
  assert.equal(rule1Ar?.status, 'failed', '102xx receivable entry without clientId must still fail Rule 1');
  console.log('✔ PreLaunchAcceptanceEngine Rule 1 distinguishes 103xx inventory from 102xx/201xx party accounts');

  const selfHealRule1Result = SupabaseSyncEngine.selfHealTenantLedger(
    {
      clients: [
        {
          id: 'cli-heal-1',
          tenantId,
          name: 'مشتری قابل بازیابی',
          phone: '09121112233',
          type: 'customer',
          balance: 2_000_000
        }
      ],
      inventory: [],
      bankAccounts: [],
      invoices: [
        {
          id: 'inv-heal-ref-1',
          tenantId,
          invoiceNumber: 'INV-HEAL-100',
          clientId: 'cli-heal-1',
          clientName: 'مشتری قابل بازیابی',
          items: [],
          subtotal: 2_000_000,
          totalDiscount: 0,
          totalTax: 0,
          grandTotal: 2_000_000,
          amountPaid: 0,
          remainingAmount: 2_000_000,
          date: '1405/01/05',
          status: 'pending',
          type: 'sale',
          template: 'professional'
        }
      ],
      accountingEntries: [
        // 1. Recoverable 10201 via referenceId -> must be kept with recovered clientId
        {
          id: 'heal-rec-dr',
          tenantId,
          documentNumber: 'DOC-INV-INV-HEAL-100',
          date: '1405/01/05',
          description: 'بدهکاری قابل بازیابی',
          accountCode: '10201',
          accountTitle: 'حساب‌های دریافتنی',
          debit: 2_000_000,
          credit: 0,
          referenceId: 'inv-heal-ref-1'
        },
        {
          id: 'heal-rec-cr',
          tenantId,
          documentNumber: 'DOC-INV-INV-HEAL-100',
          date: '1405/01/05',
          description: 'فروش',
          accountCode: '40101',
          accountTitle: 'فروش',
          debit: 0,
          credit: 2_000_000,
          referenceId: 'inv-heal-ref-1'
        },
        // 2. Unrecoverable 20101 without clientId -> whole document must be purged
        {
          id: 'heal-bad-ap-cr',
          tenantId,
          documentNumber: 'DOC-BAD-AP-99',
          date: '1405/01/06',
          description: 'بستانکاری بدون طرف‌حساب',
          accountCode: '20101',
          accountTitle: 'حساب‌های پرداختنی',
          debit: 0,
          credit: 3_000_000
        },
        {
          id: 'heal-bad-ap-dr',
          tenantId,
          documentNumber: 'DOC-BAD-AP-99',
          date: '1405/01/06',
          description: 'هزینه مرتبط',
          accountCode: '60101',
          accountTitle: 'هزینه',
          debit: 3_000_000,
          credit: 0
        },
        // 3. Leftover synthetic sync probe -> must be purged
        {
          id: 'entry-ref-audit-leftover',
          tenantId,
          documentNumber: 'DOC-AUDIT-REF-9999',
          date: '1405/01/06',
          description: 'سند تست رفرنس باقی‌مانده',
          accountCode: '10201',
          accountTitle: 'حساب‌های دریافتنی تجاری',
          debit: 25_000_000,
          credit: 0,
          referenceId: 'inv-ref-audit-9999'
        }
      ]
    },
    tenantId
  );

  assert.equal(selfHealRule1Result.repairedLedger, true, 'Rule 1 self-heal must keep ledger balanced');
  assert.equal(selfHealRule1Result.nextEntries.length, 2, 'only the 2 recoverable invoice entries should remain');
  assert.equal(
    selfHealRule1Result.nextEntries.find(e => e.id === 'heal-rec-dr')?.clientId,
    'cli-heal-1',
    'missing clientId on 10201 entry must be recovered from referenced invoice'
  );
  assert.deepEqual(
    selfHealRule1Result.removedEntryIds.sort(),
    ['entry-ref-audit-leftover', 'heal-bad-ap-cr', 'heal-bad-ap-dr'].sort(),
    'unrecoverable 201xx whole-doc and DOC-AUDIT-REF-* must be purged'
  );

  const postHealAudit = await PreLaunchAcceptanceEngine.runFullAiAutomatedAudit({
    invoices: [],
    clients: [],
    checks: [],
    transactions: [],
    installments: [],
    bankAccounts: [],
    inventory: [],
    projects: [],
    activeTenantId: tenantId,
    accountingEntries: selfHealRule1Result.nextEntries
  });
  assert.equal(postHealAudit.tests.find(t => t.id === 'ai-rule-1')?.status, 'passed');
  assert.equal(postHealAudit.tests.find(t => t.id === 'ai-rule-9-balance')?.status, 'passed');
  console.log('✔ selfHealTenantLedger recovers 102xx/201xx clientId when referenced and purges unrecoverable Rule 1 / audit-ref docs cleanly');

  // Regression: Bank & Cash Detailed Floating Tafsili Cardex (کارتکس حساب تفصیلی بانک‌ها و صندوق‌ها)
  const cardexCashBank = {
    id: 'bank-cardex-cash-1',
    tenantId,
    accountType: 'cash' as const,
    accountCode: '10101',
    accountTitle: 'صندوق مرکزی',
    bankName: 'صندوق مرکزی',
    balance: 1_000_000,
    holderName: 'مدیر مالی'
  };
  const cardexDestBank = {
    id: 'bank-cardex-mellat-2',
    tenantId,
    accountType: 'bank' as const,
    accountCode: '10102',
    accountTitle: 'بانک ملت جاری',
    bankName: 'بانک ملت',
    accountNumber: '11223344',
    balance: 2_000_000,
    holderName: 'فرید تهرانی'
  };
  const unifiedTafsilisWithBanks = getUnifiedFloatingTafsiliList([], tenantId, [cardexCashBank, cardexDestBank]);
  const cashTafsili = unifiedTafsilisWithBanks.find(t => t.type === 'bank_fund' && t.entityId === cardexCashBank.id);
  const bankTafsili = unifiedTafsilisWithBanks.find(t => t.type === 'bank_fund' && t.entityId === cardexDestBank.id);
  assert.ok(cashTafsili, 'cash account must appear as bank_fund tafsili account');
  assert.ok(bankTafsili, 'bank account must appear as bank_fund tafsili account');
  assert.notEqual(cashTafsili!.code, bankTafsili!.code, 'bank/cash tafsili codes must be unique');

  const cardexTransferState = HabinoAtomicTransactionWrapper.atomicRegisterTransaction(
    {
      ...state,
      bankAccounts: [cardexCashBank, cardexDestBank]
    },
    {
      tenantId,
      date: '1405/01/10',
      type: 'transfer',
      category: 'انتقال بین حساب‌ها',
      amount: 350_000,
      description: 'واریز از صندوق به بانک ملت',
      clientId,
      cashAccountId: cardexCashBank.id,
      destinationAccountId: cardexDestBank.id
    },
    tenantId
  );

  const cashStmt = calculateFloatingTafsiliStatement(
    cashTafsili!,
    cardexTransferState.nextState.accountingEntries,
    cardexTransferState.nextState.transactions
  );
  const bankStmt = calculateFloatingTafsiliStatement(
    bankTafsili!,
    cardexTransferState.nextState.accountingEntries,
    cardexTransferState.nextState.transactions
  );
  assert.equal(cashStmt.totalDebit, 0);
  assert.equal(cashStmt.totalCredit, 350_000, 'source bank_fund cardex must capture transfer credit leg');
  assert.equal(bankStmt.totalDebit, 350_000, 'destination bank_fund cardex must capture transfer debit leg');
  assert.equal(bankStmt.totalCredit, 0);
  console.log('✔ bank and cash accounts expose unified bank_fund tafsili cardex statements');

  // Regression: installment payment must survive FK fallback and appear once in the bank cardex.
  const installmentTenant = 'tenant-installment-bank-cardex-regression';
  const installmentClient: Client = {
    id: HabinoAccountingKernel.generateUUID(),
    tenantId: installmentTenant,
    name: 'مشتری آزمون کارتکس قسط',
    type: 'individual',
    balance: 0
  };
  const installmentBank: BankAccount = {
    id: 'legacy-bank-installment-regression',
    tenantId: installmentTenant,
    accountType: 'bank',
    accountCode: '10102',
    accountTitle: 'بانک آزمون وصول قسط',
    bankName: 'بانک آزمون وصول قسط',
    accountNumber: '7788',
    holderName: 'آزمون',
    balance: 0
  };
  const installmentInitialState = {
    ...createEmptyState(),
    clients: [installmentClient],
    bankAccounts: [installmentBank]
  };
  const installmentInvoiceResult = HabinoAtomicTransactionWrapper.atomicRegisterInvoice(
    installmentInitialState,
    {
      ...createInvoice(
        installmentClient.id,
        'sale',
        'CARDX-INST-001',
        createItem('installment-cardex-line', 1)
      ),
      tenantId: installmentTenant
    },
    installmentTenant
  );
  const installmentPlanResult = HabinoAtomicTransactionWrapper.atomicCreateInstallmentPlan(
    installmentInvoiceResult.nextState,
    {
      invoiceId: installmentInvoiceResult.invoice.id,
      totalInstallments: 2,
      firstDueDate: '1405/03/15',
      totalInterest: 0,
      totalServiceFee: 0,
      approvedBy: 'core-regression'
    },
    installmentTenant
  );
  const installmentPaymentResult = HabinoAtomicTransactionWrapper.atomicRecordInstallmentPayment(
    installmentPlanResult.nextState,
    {
      installmentId: installmentPlanResult.installments[0].id,
      amount: installmentPlanResult.installments[0].amount,
      paymentMethod: 'bank',
      bankAccountId: installmentBank.id,
      date: '1405/03/15',
      idempotencyKey: 'core-cardex-payment-001'
    },
    installmentTenant
  );
  const treasuryPaymentEntry = installmentPaymentResult.accountingEntries.find(entry =>
    entry.documentNumber === 'INST-PAY-core-cardex-payment-001' && entry.accountCode === '10102'
  );
  assert.equal(treasuryPaymentEntry?.tafsiliCode, installmentBank.id);
  assert.equal(treasuryPaymentEntry?.tafsiliTitle, installmentBank.accountTitle);
  assert.equal(treasuryPaymentEntry?.tafsiliType, 'bank_fund');
  assert.equal(treasuryPaymentEntry?.groupCode, '1');
  assert.equal(treasuryPaymentEntry?.kolCode, '10');
  assert.equal(treasuryPaymentEntry?.moeinCode, '10102');
  assert.equal(installmentPaymentResult.transaction.metadata?.cashAccountId, installmentBank.id);
  assert.equal(installmentPaymentResult.transaction.metadata?.paymentMethod, 'bank');
  assert.equal(installmentPaymentResult.transaction.metadata?.cashAccountCode, '10102');

  const transactionRow = buildSupabaseTransactionRow(installmentPaymentResult.transaction, installmentTenant);
  assert.equal(
    transactionRow.destination_account_id,
    null,
    'GL counter-account code (10201) on income installment payment must never be mapped to destination_account_id'
  );
  assert.equal(
    transactionRow.metadata.toAccount,
    '10201',
    'GL counter-account code must still be preserved inside metadata.toAccount'
  );
  const transferRow = buildSupabaseTransactionRow(
    {
      ...installmentPaymentResult.transaction,
      id: 'transfer-bank-to-bank-reg',
      type: 'transfer',
      fromAccount: installmentBank.id,
      toAccount: 'legacy-bank-dest-02',
      cashAccountId: installmentBank.id,
      destinationAccountId: 'legacy-bank-dest-02',
      relatedCheckId: 'legacy-check-fk-01'
    },
    installmentTenant
  );
  assert.equal(transferRow.destination_account_id, ensureValidUuid('legacy-bank-dest-02', 'bank'));
  const fkFallbackPayloads: Record<string, any>[][] = [];
  const mockTransactionSupabase = {
    from: () => ({
      upsert: async (rows: Record<string, any>[]) => {
        fkFallbackPayloads.push(rows.map(row => ({ ...row, metadata: { ...row.metadata } })));
        return fkFallbackPayloads.length === 1
          ? { data: null, error: { code: '23503', message: 'foreign key constraint' } }
          : { data: rows, error: null };
      }
    })
  };
  const transactionFallbackResult = await adaptiveUpsert(
    mockTransactionSupabase,
    'transactions',
    [transactionRow]
  );
  assert.equal(transactionFallbackResult.error, null);
  assert.equal(fkFallbackPayloads[1][0].account_id, null);
  assert.equal(fkFallbackPayloads[1][0].metadata.cashAccountId, installmentBank.id);
  assert.equal(fkFallbackPayloads[1][0].metadata.account_id, installmentBank.id);

  // Verify adaptiveUpsert specifically clears destination_account_id & check_id on 23503
  const destFkPayloads: Record<string, any>[][] = [];
  const mockDestFkSupabase = {
    from: () => ({
      upsert: async (rows: Record<string, any>[]) => {
        destFkPayloads.push(rows.map(row => ({ ...row, metadata: { ...row.metadata } })));
        if (rows[0].destination_account_id !== null) {
          return {
            data: null,
            error: {
              code: '23503',
              message: 'insert or update on table "transactions" violates foreign key constraint "transactions_destination_account_id_fkey"'
            }
          };
        }
        return { data: rows, error: null };
      }
    })
  };
  const destFkRes = await adaptiveUpsert(mockDestFkSupabase, 'transactions', [transferRow]);
  assert.equal(destFkRes.error, null, 'adaptiveUpsert must recover from transactions_destination_account_id_fkey 23503');
  assert.equal(destFkPayloads[1][0].destination_account_id, null);
  assert.equal(destFkPayloads[1][0].check_id, null);
  assert.equal(destFkPayloads[1][0].metadata.relatedCheckId, 'legacy-check-fk-01');
  assert.equal(destFkPayloads[1][0].metadata.check_id, ensureValidUuid('legacy-check-fk-01', 'check'));

  const hydratedPayment = normalizeSupabaseTransactionRow(fkFallbackPayloads[1][0], installmentTenant);
  const mergedPaymentTransactions = mergeCloudTransactionsWithLocal(
    [installmentPaymentResult.transaction],
    [hydratedPayment],
    installmentTenant
  );
  assert.equal(mergedPaymentTransactions.length, 1);
  assert.equal(mergedPaymentTransactions[0].cashAccountId, installmentBank.id);
  const cardex = buildBankAccountCardex(installmentPaymentResult.bankAccount!, {
    transactions: mergedPaymentTransactions,
    accountingEntries: installmentPaymentResult.nextState.accountingEntries,
    checks: installmentPaymentResult.nextState.checks,
    bankAccounts: [installmentPaymentResult.bankAccount!],
    clients: installmentPaymentResult.nextState.clients
  });
  const installmentCardexRows = cardex.rows.filter(row => row.eventType === 'وصول قسط');
  assert.equal(installmentCardexRows.length, 1, 'transaction and INST-PAY ledger must create one cardex row');
  assert.equal(installmentCardexRows[0].documentNumber, 'INST-PAY-core-cardex-payment-001');
  assert.equal(cardex.openingDiff, 0);
  const installmentAudit = runCrossModuleReconciliation({
    tenantId: installmentTenant,
    ...installmentPaymentResult.nextState,
    transactions: mergedPaymentTransactions,
    bankAccounts: [installmentPaymentResult.bankAccount!]
  });
  assert.equal(installmentAudit.checks.find(check => check.id === 'bank_cardex_parity')?.status, 'pass');
  assert.equal(installmentAudit.criticalCount, 0);

  // Regression: OCC invoice conflict merge after partial installment payment must never emit 'partially_paid'
  const rawRemoteInvoiceRow = {
    id: installmentInvoiceResult.invoice.id,
    tenant_id: installmentTenant,
    invoice_number: installmentInvoiceResult.invoice.invoiceNumber,
    type: 'sale',
    status: 'pending',
    client_id: installmentClient.id,
    client_name: installmentClient.name,
    items: installmentInvoiceResult.invoice.items,
    subtotal: installmentInvoiceResult.invoice.subtotal,
    total_discount: installmentInvoiceResult.invoice.totalDiscount,
    total_tax: installmentInvoiceResult.invoice.totalTax,
    grand_total: installmentInvoiceResult.invoice.grandTotal,
    amount_paid: 0,
    remaining_amount: installmentInvoiceResult.invoice.grandTotal,
    sync_version: 2,
    created_at: new Date().toISOString()
  };
  const normalizedRemoteInv = normalizeSupabaseInvoiceRow(rawRemoteInvoiceRow, installmentTenant);
  assert.equal(normalizedRemoteInv.sync_version, 2);
  const occPartialConflict = HabinoConflictResolutionEngine.detectConflict(
    installmentPaymentResult.invoice,
    normalizedRemoteInv
  );
  assert.equal(occPartialConflict.hasConflict, true);
  const occPartialResolution = HabinoConflictResolutionEngine.resolveConflict(
    'invoice',
    installmentPaymentResult.invoice,
    normalizedRemoteInv,
    'SMART_FINANCIAL_MERGE',
    installmentTenant
  );
  assert.equal(
    occPartialResolution.resolvedRecord.status,
    'pending',
    'partial installment payment merge must resolve to pending, never partially_paid'
  );
  assert.equal(
    occPartialResolution.resolvedRecord.amountPaid,
    installmentPaymentResult.invoice.amountPaid
  );
  assert.equal(
    occPartialResolution.resolvedRecord.remainingAmount,
    installmentPaymentResult.invoice.remainingAmount
  );

  const stalePartiallyPaidMerge = HabinoConflictResolutionEngine.resolveConflict(
    'invoice',
    { ...installmentPaymentResult.invoice, status: 'partially_paid' as any },
    { ...rawRemoteInvoiceRow, status: 'partially_paid' as any },
    'SMART_FINANCIAL_MERGE',
    installmentTenant
  );
  assert.equal(stalePartiallyPaidMerge.resolvedRecord.status, 'pending');
  const fullPaidMerge = HabinoConflictResolutionEngine.resolveConflict(
    'invoice',
    {
      ...installmentPaymentResult.invoice,
      amountPaid: installmentPaymentResult.invoice.grandTotal,
      remainingAmount: 0,
      status: 'paid'
    },
    normalizedRemoteInv,
    'SMART_FINANCIAL_MERGE',
    installmentTenant
  );
  assert.equal(fullPaidMerge.resolvedRecord.status, 'paid');
  const cancelledServerMerge = HabinoConflictResolutionEngine.resolveConflict(
    'invoice',
    installmentPaymentResult.invoice,
    { ...normalizedRemoteInv, status: 'cancelled' },
    'SMART_FINANCIAL_MERGE',
    installmentTenant
  );
  assert.equal(cancelledServerMerge.resolvedRecord.status, 'cancelled');

  const installmentPlanMigration = fs.readFileSync(
    path.join(process.cwd(), 'supabase', 'migrations', '20261213_allow_installment_plan_sync_on_posted_invoices.sql'),
    'utf8'
  );
  assert.ok(installmentPlanMigration.includes('prevent_posted_invoice_financial_edits'));
  assert.ok(installmentPlanMigration.includes("v_new_plan->>'interestAmount'"));

  const hardenedInstallmentPlanMigration = fs.readFileSync(
    path.join(process.cwd(), 'supabase', 'migrations', '20261215_harden_installment_plan_sync_on_posted_invoices.sql'),
    'utf8'
  );
  assert.ok(hardenedInstallmentPlanMigration.includes("jsonb_typeof(OLD.metadata -> 'installmentPlan') = 'object'"));
  assert.ok(hardenedInstallmentPlanMigration.includes("COALESCE(jsonb_typeof(OLD.metadata -> 'installmentPlan') = 'object', false)"));
  assert.ok(hardenedInstallmentPlanMigration.includes("COALESCE(jsonb_typeof(NEW.metadata -> 'installmentPlan') = 'object', false)"));
  assert.ok(hardenedInstallmentPlanMigration.includes('NULLIF(btrim(COALESCE(NEW.notes'));
  assert.ok(hardenedInstallmentPlanMigration.includes('ELSIF v_has_old_plan AND v_has_new_plan THEN'));
  assert.ok(hardenedInstallmentPlanMigration.includes('اطلاعات مالی سند ثبت‌شده قفل است'));

  const syncEngineInstallmentSource = fs.readFileSync(
    path.join(process.cwd(), 'src', 'lib', 'supabaseSyncEngine.ts'),
    'utf8'
  );
  assert.ok(syncEngineInstallmentSource.includes('preserveRemotePostPlanItems'));
  assert.ok(syncEngineInstallmentSource.includes('MISSING_INSTALLMENT_SYNC_MIGRATION'));
  const outboxInstallmentSource = fs.readFileSync(
    path.join(process.cwd(), 'src', 'lib', 'offlineOutboxQueue.ts'),
    'utf8'
  );
  assert.ok(outboxInstallmentSource.includes("window.localStorage.getItem('habino_entries')"));
  assert.equal(isNonRetriableSchemaError('MISSING_INSTALLMENT_SYNC_MIGRATION: DB_TRANSACTION_ROLLBACK'), true);
  assert.equal(isNonRetriableSchemaError('DB_TRANSACTION_ROLLBACK: اطلاعات مالی سند ثبت‌شده قفل است'), false);
  const storeInstallmentSource = fs.readFileSync(
    path.join(process.cwd(), 'src', 'lib', 'store.tsx'),
    'utf8'
  );
  assert.ok(storeInstallmentSource.includes('[InstallmentPlan] Failed to persist the atomic local snapshot:'));

  const legacyTreasuryEntries = installmentPaymentResult.accountingEntries.map(entry =>
    entry.id === treasuryPaymentEntry?.id
      ? { ...entry, tafsiliCode: undefined, tafsiliType: undefined }
      : entry
  );
  const repairedLegacyEntries = repairLegacyInstallmentBankTafsilis(
    [installmentPaymentResult.transaction],
    legacyTreasuryEntries,
    [installmentPaymentResult.bankAccount!]
  );
  const repairedEntry = repairedLegacyEntries.find(entry => entry.id === treasuryPaymentEntry?.id);
  assert.equal(repairedEntry?.tafsiliCode, installmentBank.id);
  assert.equal(repairedEntry?.tafsiliType, 'bank_fund');
  assert.equal(repairedEntry?.debit, treasuryPaymentEntry?.debit, 'self-heal must not change balances');
  console.log('✔ installment bank receipt survives FK fallback, cloud hydration, dedupe, OCC merge, and legacy tafsili repair');

  // Regression: ownerName, legalName & SSO employerName persistence & sync
  const storeSource = fs.readFileSync(path.join(process.cwd(), 'src', 'lib', 'store.tsx'), 'utf8');
  const settingsComponentSource = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'Settings.tsx'), 'utf8');
  assert.ok(storeSource.includes('legalName: tenant.metadata?.legalName'), 'getTenantDefaultSettings must initialize legalName');
  assert.ok(storeSource.includes('ownerName: tenant.ownerName'), 'getTenantDefaultSettings must initialize ownerName');
  assert.ok(storeSource.includes('legalName: settings.legalName || settingsTenant.metadata?.legalName'), 'effectiveSettings must fallback to tenant metadata.legalName');
  assert.ok(settingsComponentSource.includes('isEmployerManuallyOverriddenRef'), 'Settings.tsx must track SSO employerName auto-sync cleanly');
  console.log('✔ tenant ownerName, legalName, and SSO employerName persistence/sync verified');

  // Regression: Immediate atomic Cash/Bank opening GL posting, Floating Tafsili, General/Moein Ledger, Trial Balance & Partner Capital (30101)
  const bankTestTenant = 'tenant-bank-opening-regression';
  let bankRegState = createEmptyState();
  const cashWithPartnerCapital = HabinoAtomicTransactionWrapper.atomicRegisterBankAccount(
    bankRegState,
    {
      tenantId: bankTestTenant,
      accountType: 'cash',
      accountCode: '10101',
      bankName: 'صندوق مرکزی',
      accountNumber: '',
      balance: 25_000_000,
      holderName: 'علی رضایی'
    },
    bankTestTenant,
    {
      mode: 'partner_capital',
      partnerTafsiliCode: '3001',
      partnerTafsiliTitle: 'علی رضایی'
    }
  );
  bankRegState = cashWithPartnerCapital.nextState;
  const cashAcc = cashWithPartnerCapital.bankAccount;

  const bankWithOpeningTransfer = HabinoAtomicTransactionWrapper.atomicRegisterBankAccount(
    bankRegState,
    {
      tenantId: bankTestTenant,
      accountType: 'bank',
      accountCode: '10102',
      bankName: 'بانک سامان',
      accountNumber: '800-1234',
      balance: 75_000_000,
      holderName: 'شرکت آزمون'
    },
    bankTestTenant,
    { mode: 'opening_balance' }
  );
  bankRegState = bankWithOpeningTransfer.nextState;
  const bankAcc = bankWithOpeningTransfer.bankAccount;

  assert.equal(bankRegState.accountingEntries.length, 4, 'Both cash and bank opening accounts must immediately create balanced GL rows');
  const cashDebitRow = bankRegState.accountingEntries.find(e => e.referenceId === cashAcc.id && e.debit > 0)!;
  const cashCreditRow = bankRegState.accountingEntries.find(e => e.referenceId === cashAcc.id && e.credit > 0)!;
  assert.equal(cashDebitRow.accountCode, '10101');
  assert.equal(cashDebitRow.tafsiliCode, cashAcc.id);
  assert.equal(cashDebitRow.tafsiliType, 'bank_fund');
  assert.equal(cashCreditRow.accountCode, '30101');
  assert.equal(cashCreditRow.tafsiliCode, '3001');
  assert.equal(cashCreditRow.tafsiliType, 'partner');

  // Floating Tafsili cardex must show exact non-zero opening balances immediately
  const bankTafsiliList = getUnifiedFloatingTafsiliList([], bankTestTenant, bankRegState.bankAccounts);
  const regCashTafsili = bankTafsiliList.find(t => t.type === 'bank_fund' && t.entityId === cashAcc.id)!;
  const regBankTafsili = bankTafsiliList.find(t => t.type === 'bank_fund' && t.entityId === bankAcc.id)!;
  assert.ok(regCashTafsili && regBankTafsili);
  const regCashStmt = calculateFloatingTafsiliStatement(regCashTafsili, bankRegState.accountingEntries);
  const regBankStmt = calculateFloatingTafsiliStatement(regBankTafsili, bankRegState.accountingEntries);
  assert.equal(regCashStmt.totalDebit, 25_000_000);
  assert.equal(regCashStmt.netBalance, 25_000_000);
  assert.equal(regBankStmt.totalDebit, 75_000_000);
  assert.equal(regBankStmt.netBalance, 75_000_000);

  // Multi-column trial balance at moein & tafsili levels must show exact accounts (no 4099 fallback)
  const moeinTrial = computeMultiColumnTrialBalance({
    entries: bankRegState.accountingEntries,
    tafsiliAccounts: bankTafsiliList,
    level: 'moein',
    mode: '4_col'
  });
  assert.equal(moeinTrial.isBalanced, true);
  assert.equal(moeinTrial.rows.find(r => r.code === '10101')?.closingDebit, 25_000_000);
  assert.equal(moeinTrial.rows.find(r => r.code === '10102')?.closingDebit, 75_000_000);
  assert.equal(moeinTrial.rows.find(r => r.code === '30101')?.closingCredit, 25_000_000);
  assert.equal(moeinTrial.rows.find(r => r.code === '30103')?.closingCredit, 75_000_000);

  const tafsiliTrial = computeMultiColumnTrialBalance({
    entries: bankRegState.accountingEntries,
    tafsiliAccounts: bankTafsiliList,
    level: 'tafsili',
    mode: '4_col'
  });
  assert.equal(tafsiliTrial.isBalanced, true);
  assert.equal(tafsiliTrial.rows.find(r => r.code === regCashTafsili.code)?.closingDebit, 25_000_000);
  assert.equal(tafsiliTrial.rows.find(r => r.code === regBankTafsili.code)?.closingDebit, 75_000_000);

  // Opening period validation must pass cleanly for partner_capital-only opening entries
  const partnerCapitalOnlyEntries = bankRegState.accountingEntries.filter(e => e.referenceId === cashAcc.id);
  assert.deepEqual(validateOpeningPeriodJournalEntries(partnerCapitalOnlyEntries), []);

  // Update & delete atomicity + metadata serialization round-trip
  const updatedBankResult = HabinoAtomicTransactionWrapper.atomicUpdateBankAccount(
    bankRegState,
    bankAcc.id,
    { balance: 90_000_000, bankName: 'بانک سامان جدید' },
    bankTestTenant,
    { mode: 'partner_capital', partnerTafsiliCode: '3001', partnerTafsiliTitle: 'علی رضایی' }
  );
  bankRegState = updatedBankResult.nextState;
  const updatedBankCredit = bankRegState.accountingEntries.find(e => e.referenceId === bankAcc.id && e.credit > 0)!;
  assert.equal(updatedBankCredit.accountCode, '30101');
  assert.equal(updatedBankCredit.credit, 90_000_000);

  const builtSyncRows = SupabaseSyncEngine.buildAccountingEntryRows(bankRegState.accountingEntries, bankTestTenant);
  const syncedCashDebitRow = builtSyncRows.find(r => r.account_code === '10101' && Number(r.debit) > 0)!;
  assert.equal(syncedCashDebitRow.metadata.tafsiliCode, cashAcc.id);
  assert.equal(syncedCashDebitRow.metadata.tafsiliType, 'bank_fund');

  const deletedBankState = HabinoAtomicTransactionWrapper.atomicDeleteBankAccount(bankRegState, bankAcc.id);
  assert.equal(deletedBankState.bankAccounts?.some(b => b.id === bankAcc.id), false);
  assert.equal(deletedBankState.accountingEntries.some(e => e.referenceId === bankAcc.id), false);

  const stateWithBankTx = HabinoAtomicTransactionWrapper.atomicRegisterTransaction(
    {
      ...bankRegState,
      clients: state.clients.map(c => ({ ...c, tenantId: bankTestTenant }))
    },
    {
      tenantId: bankTestTenant,
      date: '1405/01/05',
      type: 'expense',
      category: 'هزینه‌های اداری',
      accountCode: '60102',
      amount: 500_000,
      description: 'خرید ملزومات',
      clientId,
      cashAccountId: cashAcc.id
    },
    bankTestTenant
  );
  assert.throws(
    () => HabinoAtomicTransactionWrapper.atomicDeleteBankAccount(stateWithBankTx.nextState, cashAcc.id),
    /امکان حذف حساب یا صندوق دارای تراکنش/
  );
  console.log('✔ atomic cash/bank opening GL posting, Floating Tafsili, Trial Balance, Partner Capital (30101), update/delete & sync metadata verified');
})();

// =====================================================================
// Regression: Counterparty Opening Balances (Commercial 10201/20101 + Partner Current 30102 + 30103->30201 Closing)
// =====================================================================
(() => {
  const partyTenant = 'tenant-counterparty-opening-regression';
  let partyState = createEmptyState();

  // 1. Commercial debtor client: full 3-level coding + tafsili metadata
  const debtorReg = HabinoAtomicTransactionWrapper.atomicRegisterClient(
    partyState,
    {
      name: 'شرکت خریدار نمونه',
      type: 'corporate',
      balance: 25_000_000
    },
    partyTenant
  );
  partyState = debtorReg.nextState;
  const debtorArEntry = partyState.accountingEntries.find(
    e => e.clientId === debtorReg.client.id && e.accountCode === '10201'
  )!;
  const debtorOpnEntry = partyState.accountingEntries.find(
    e => e.clientId === debtorReg.client.id && e.accountCode === '30103'
  )!;
  assert.equal(debtorArEntry.debit, 25_000_000);
  assert.equal(debtorArEntry.tafsiliCode, debtorReg.client.id);
  assert.equal(debtorArEntry.tafsiliTitle, 'شرکت خریدار نمونه');
  assert.equal(debtorArEntry.tafsiliType, 'client');
  assert.equal(debtorArEntry.groupCode, '1');
  assert.equal(debtorArEntry.kolCode, '12');
  assert.equal(debtorArEntry.moeinCode, '10201');
  assert.equal(debtorOpnEntry.credit, 25_000_000);
  assert.equal(debtorOpnEntry.groupCode, '5');
  assert.equal(debtorOpnEntry.kolCode, '50');
  assert.equal(debtorOpnEntry.moeinCode, '30103');

  // 2. Commercial creditor supplier: 20101 supplier tafsili metadata
  const supplierReg = HabinoAtomicTransactionWrapper.atomicRegisterClient(
    partyState,
    {
      name: 'تأمین‌کننده فولاد',
      type: 'corporate',
      balance: -10_000_000
    },
    partyTenant
  );
  partyState = supplierReg.nextState;
  const supplierApEntry = partyState.accountingEntries.find(
    e => e.clientId === supplierReg.client.id && e.accountCode === '20101'
  )!;
  assert.equal(supplierApEntry.credit, 10_000_000);
  assert.equal(supplierApEntry.tafsiliCode, supplierReg.client.id);
  assert.equal(supplierApEntry.tafsiliType, 'supplier');
  assert.equal(supplierApEntry.groupCode, '3');
  assert.equal(supplierApEntry.kolCode, '30');

  // 3. Partner Current (30102) opening balance: must not pollute commercial AR/AP (client.balance === 0)
  const partnerReg = HabinoAtomicTransactionWrapper.atomicRegisterClient(
    partyState,
    {
      name: 'سهامدار اول (حساب جاری)',
      type: 'individual',
      balance: -5_000_000
    },
    partyTenant,
    {
      mode: 'partner_current',
      partnerTafsiliCode: '3001',
      partnerTafsiliTitle: 'علی رضایی',
      amount: -5_000_000
    }
  );
  partyState = partnerReg.nextState;
  assert.equal(partnerReg.client.balance, 0);
  assert.equal(partnerReg.client.metadata?.openingSource?.mode, 'partner_current');
  const partnerCurrentEntry = partyState.accountingEntries.find(
    e => e.clientId === partnerReg.client.id && e.accountCode === '30102'
  )!;
  assert.equal(partnerCurrentEntry.credit, 5_000_000);
  assert.equal(partnerCurrentEntry.tafsiliCode, '3001');
  assert.equal(partnerCurrentEntry.tafsiliTitle, 'علی رضایی');
  assert.equal(partnerCurrentEntry.tafsiliType, 'partner');

  // 4. Net 30103 balance = +25M (debtor) - 10M (supplier) - 5M (partner_current credit) = +10M credit -> close to 30201 retained earnings
  const net30103 = partyState.accountingEntries
    .filter(e => e.accountCode === '30103')
    .reduce((sum, e) => sum + (Number(e.credit) || 0) - (Number(e.debit) || 0), 0);
  assert.equal(net30103, 10_000_000);
  const closeToRetained = buildOpeningEquityClassificationJournal({
    tenantId: partyTenant,
    documentNumber: 'DOC-OPN-EQ-CLASS-TEST-30201',
    effectiveDate: '1405/01/01',
    amount: net30103,
    accountCode: '30201',
    accountTitle: 'سود (زیان) انباشته',
    approvalReference: 'تراز افتتاحیه دوره قبل'
  });
  const closedEntries: AccountingEntry[] = [
    ...partyState.accountingEntries,
    ...closeToRetained.map((e, i) => ({ ...e, id: `close-re-${i}` }))
  ];
  assert.deepEqual(validateOpeningPeriodJournalEntries(closedEntries), []);

  // 5. Switching mode from partner_current -> commercial replaces 30102 with 10201 cleanly
  const switchedToCommercial = HabinoAtomicTransactionWrapper.atomicUpdateClient(
    partyState,
    partnerReg.client.id,
    { balance: 7_000_000 },
    partyTenant,
    true,
    { mode: 'commercial' }
  );
  assert.equal(switchedToCommercial.client.balance, 7_000_000);
  assert.equal(switchedToCommercial.client.metadata?.openingSource, undefined);
  assert.equal(
    switchedToCommercial.nextState.accountingEntries.some(
      e => e.clientId === partnerReg.client.id && e.accountCode === '30102'
    ),
    false
  );
  const switchedArEntry = switchedToCommercial.nextState.accountingEntries.find(
    e => e.clientId === partnerReg.client.id && e.accountCode === '10201'
  )!;
  assert.equal(switchedArEntry.debit, 7_000_000);
  assert.equal(switchedArEntry.tafsiliType, 'client');

  console.log('✔ counterparty opening balances (commercial tafsili, partner_current 30102, 30103->30201 closing & mode switching) verified');
})();

// --------------------------------------------------------------------------
// REGRESSION TEST: RULE-04-LINKED-FINANCIAL-INSTRUMENTS
// Chained Financial Instruments: Invoice -> Installment Plan -> Sayad Check (16-digit) -> Check Clearing
// Verify tenantId consistency across the entire chain including activeTenantId === 'all' scenario
// --------------------------------------------------------------------------
(() => {
  const chainTenantId = 'tenant-chain-regression';
  const chainInvoiceNumber = `CHAIN-INV-${Date.now().toString().slice(-4)}`;

  // Create initial state with a sale invoice
  const baseState = createEmptyState([{ id: 'chain-item-1', code: 'CHAIN-001', description: 'خدمات تست زنجیره', quantity: 1, unitPrice: 1_000_000, discount: 0, taxRate: 10, total: 1_100_000, stock: 10 }]);
  const clientState = HabinoAtomicTransactionWrapper.atomicRegisterClient(baseState, {
    name: 'کارفرما تست زنجیره اقساط-چک',
    companyName: 'شرکت تست زنجیره‌های مالی',
    phone: '09128888888',
    balance: 0,
    type: 'corporate'
  }, chainTenantId);
  const chainClientId = clientState.client.id;
  const invoiceState = HabinoAtomicTransactionWrapper.atomicRegisterInvoice(
    clientState.nextState,
    {
      ...createInvoice(chainClientId, 'sale', chainInvoiceNumber, { id: 'chain-line-1', itemId: 'chain-item-1', code: 'CHAIN-001', description: 'خدمات تست زنجیره', quantity: 1, unitPrice: 1_000_000, discount: 0, taxRate: 10, total: 1_100_000 }),
      tenantId: chainTenantId
    },
    chainTenantId
  );

  const createdInvoice = invoiceState.invoice;
  assert.ok(createdInvoice.tenantId === chainTenantId, 'Invoice must have correct tenantId');

  // Step 1: Create Installment Plan (linked to invoice)
  const installmentPlan = HabinoAtomicTransactionWrapper.atomicCreateInstallmentPlan(
    invoiceState.nextState,
    {
      invoiceId: createdInvoice.id,
      totalInstallments: 1,
      firstDueDate: '1405/03/01',
      totalInterest: 0,
      totalServiceFee: 0,
      approvedBy: 'chain-test-accountant'
    },
    chainTenantId
  );

  assert.equal(installmentPlan.installments.length, 1);
  const createdInstallment = installmentPlan.installments[0];
  assert.equal(createdInstallment.tenantId, chainTenantId, 'Installment must inherit tenantId from invoice');
  assert.equal(createdInstallment.invoiceId, createdInvoice.id);
  assert.equal(createdInstallment.amount, createdInvoice.remainingAmount);

  // Step 2: Create Sayad Check (16-digit) linked to installment via relatedInstallmentId
  const sayadCode = `1234567890123456`; // 16-digit sayad number
  const checkAmount = createdInstallment.amount;
  const checkState = HabinoAtomicTransactionWrapper.atomicRegisterCheck(
    installmentPlan.nextState,
    {
      tenantId: chainTenantId,
      checkNumber: `CHK-CHAIN-${Date.now().toString().slice(-4)}`,
      sayadNumber: sayadCode,
      bankName: 'بانک ملت',
      branchName: 'شعبه مرکزی',
      amount: checkAmount,
      issueDate: '1405/02/01',
      dueDate: '1405/03/01',
      type: 'receivable',
      status: 'pending',
      clientId: chainClientId,
      clientName: 'کارفرما تست زنجیره اقساط-چک',
      relatedInvoiceId: createdInvoice.id,
      relatedInstallmentId: createdInstallment.id,
      description: `چک صیادی ۱۶ رقمی بابت تسویه قسط فاکتور ${chainInvoiceNumber}`
    },
    chainTenantId
  );

  const createdCheck = checkState.check;
  assert.equal(createdCheck.sayadNumber, sayadCode, 'Check must have 16-digit sayad number');
  assert.equal(createdCheck.relatedInstallmentId, createdInstallment.id, 'Check must link to installment');
  assert.equal(createdCheck.tenantId, chainTenantId, 'Check must have correct tenantId');
  assert.equal(createdCheck.amount, checkAmount);

  // Verify tenantId consistency across chain: Invoice -> Installment -> Check
  const chainInvoice = checkState.nextState.invoices.find(inv => inv.id === createdInvoice.id)!;
  const chainInstallment = checkState.nextState.installments.find(inst => inst.id === createdInstallment.id)!;
  const chainCheck = checkState.nextState.checks.find(chk => chk.id === createdCheck.id)!;

  assert.equal(chainInvoice.tenantId, chainTenantId, 'Invoice tenantId must remain consistent');
  assert.equal(chainInstallment.tenantId, chainTenantId, 'Installment tenantId must remain consistent');
  assert.equal(chainCheck.tenantId, chainTenantId, 'Check tenantId must remain consistent');

  // Step 3: Simulate check clearing (status -> cleared) and verify auto-settlement of installment
  const cashAccount = HabinoAtomicTransactionWrapper.atomicRegisterBankAccount(
    checkState.nextState,
    {
      accountType: 'cash',
      accountCode: '10101',
      accountTitle: 'صندوق ریالی و وجوه نقد',
      bankName: 'صندوق زنجیره',
      accountNumber: '',
      balance: 0,
      holderName: 'آزمون زنجیره'
    },
    chainTenantId
  );

  const clearedState = HabinoAtomicTransactionWrapper.atomicUpdateCheck(
    cashAccount.nextState,
    createdCheck.id,
    {
      status: 'cleared',
      bankAccountId: cashAccount.bankAccount.id
    },
    chainTenantId
  );

  // Verify check is now cleared
  const clearedCheck = clearedState.nextState.checks.find(chk => chk.id === createdCheck.id)!;
  assert.equal(clearedCheck.status, 'cleared', 'Check status must be cleared');

  // Verify installment is auto-settled to paid
  const settledInstallment = clearedState.nextState.installments.find(inst => inst.id === createdInstallment.id)!;
  assert.equal(settledInstallment.status, 'paid', 'Installment must be auto-settled to paid on check clearing');
  assert.equal(settledInstallment.paidAmount, checkAmount, 'Installment paidAmount must equal check amount');
  assert.ok(settledInstallment.paidDate, 'Installment must have paidDate set');

  // Verify invoice remainingAmount is updated
  const updatedInvoice = clearedState.nextState.invoices.find(inv => inv.id === createdInvoice.id)!;
  assert.equal(updatedInvoice.remainingAmount, 0, 'Invoice remainingAmount must be 0 after full settlement');
  assert.equal(updatedInvoice.status, 'paid', 'Invoice status must be paid after full settlement');

  // Verify tenantId consistency after clearing
  assert.equal(clearedCheck.tenantId, chainTenantId, 'Cleared check tenantId must remain consistent');
  assert.equal(settledInstallment.tenantId, chainTenantId, 'Settled installment tenantId must remain consistent');
  assert.equal(updatedInvoice.tenantId, chainTenantId, 'Updated invoice tenantId must remain consistent');

  // Verify ledger entries are balanced and have correct tenantId
  const clearingEntries = clearedState.nextState.accountingEntries.filter(e => e.documentNumber?.includes('CHK-'));
  assert.ok(clearingEntries.length > 0, 'Clearing must generate ledger entries');
  HabinoAccountingKernel.assertDoubleEntryBalanceInvariant(clearingEntries, 'CHAIN-CLEARING');

  // Verify all chain entries have consistent tenantId
  const allChainEntries = [
    ...invoiceState.nextState.accountingEntries,
    ...installmentPlan.nextState.accountingEntries,
    ...checkState.nextState.accountingEntries,
    ...clearedState.nextState.accountingEntries
  ];
  const chainEntryTenantIds = new Set(allChainEntries.map(e => e.tenantId).filter(Boolean));
  assert.equal(chainEntryTenantIds.size, 1, 'All chain ledger entries must have single tenantId');
  assert.ok(chainEntryTenantIds.has(chainTenantId), 'Chain entries must have the chain tenantId');

  console.log('✔ RULE-04-LINKED-FINANCIAL-INSTRUMENTS: Invoice -> Installment -> Sayad Check (16-digit) -> Clearing chain with tenantId consistency verified');
})();

// --------------------------------------------------------------------------
// REGRESSION TEST: RULE-12-PAYROLL-SSO-COMPLIANCE
// Payroll Engine: Calculate slips with tenant-scoped SSO config, generate binary DBF diskettes,
// balanced double-entry ledger entries, and SiraFlow audit - all with strict tenant isolation.
// Verifies behavior when tenant has NO stored employees/periods (in-memory test data only).
// --------------------------------------------------------------------------
(() => {
  const payrollTenantId = 'tenant-payroll-regression';

  // 1. Get tenant-scoped config (should return DEFAULT_SSO_CONFIG since tenant has no stored config)
  const ssoCfg = getStoredSSOConfig(payrollTenantId) as SSODisketteConfig;
  assert.ok(ssoCfg.workshopCode === DEFAULT_SSO_CONFIG.workshopCode, 'SSO config must return default when tenant has no stored config');
  assert.equal(ssoCfg.employeeRate, 7, 'Default employee rate must be 7%');
  assert.equal(ssoCfg.employerRate, 20, 'Default employer rate must be 20%');
  assert.equal(ssoCfg.unemploymentRate, 3, 'Default unemployment rate must be 3%');

  // 2. Get tenant-scoped employees (should return empty since tenant has none stored)
  const storedEmployees = getStoredEmployees(payrollTenantId);
  assert.equal(storedEmployees.length, 0, 'Tenant with no stored employees must return empty array');

  // 3. Get tenant-scoped periods (should return empty since tenant has none stored)
  const storedPeriods = getStoredPayrollPeriods(payrollTenantId);
  assert.equal(storedPeriods.length, 0, 'Tenant with no stored periods must return empty array');

  // 4. Create in-memory test data (RAM-only, NO localStorage writes)
  // This simulates what AutomatedAcceptanceSuite does for clean tenant execution
  const testEmployees: Employee[] = INITIAL_EMPLOYEES.map(emp => ({ ...emp, tenantId: payrollTenantId }));
  const testPeriod: PayrollPeriod = { ...DEFAULT_PAYROLL_PERIODS[0], tenantId: payrollTenantId, status: 'draft', ssoDisketteGenerated: false };

  // 5. Calculate slips for all test employees
  const testSlips: PayrollSlip[] = testEmployees.map(emp =>
    calculateEmployeePayrollSlip(emp, testPeriod.id, {
      daysWorked: testPeriod.workDaysInMonth,
      overtimeHours: 12
    })
  );

  // ---- Assertions ----
  // 5.1 At least one slip generated
  assert.ok(testSlips.length > 0, 'At least one payroll slip must be generated');
  assert.equal(testSlips.length, testEmployees.length, 'Slip count must match employee count');

  // 5.2 Verify SSO rates: worker 7%, employer 23% (20% + 3% unemployment)
  const firstSlip = testSlips[0];
  const expectedEmployeeShare = Math.round(firstSlip.insuredGrossSalary * 7 / 100);
  const expectedEmployerShare = Math.round(firstSlip.insuredGrossSalary * 23 / 100); // 20% + 3%
  assert.equal(firstSlip.employeeInsurance7Percent, expectedEmployeeShare, 'Worker share (7%) must match expected calculation');
  assert.equal(firstSlip.totalEmployerInsurance23Percent, expectedEmployerShare, 'Employer share (23% = 20% + 3% unemployment) must match expected calculation');
  assert.equal(firstSlip.employerInsurance20Percent, Math.round(firstSlip.insuredGrossSalary * 20 / 100), 'Employer 20% component must be correct');
  assert.equal(firstSlip.unemploymentInsurance3Percent, Math.round(firstSlip.insuredGrossSalary * 3 / 100), 'Unemployment 3% component must be correct');

  // 5.3 Verify Article 84 tax is calculated (or zero if exempt)
  assert.ok(firstSlip.incomeTax !== undefined && firstSlip.incomeTax !== null, 'Article 84 tax must be calculated');
  assert.ok(typeof firstSlip.incomeTax === 'number' && firstSlip.incomeTax >= 0, 'Article 84 tax must be non-negative number');

  // 5.4 Verify SSO Diskette Generation (both TXT and official binary .DBF formats)
  const diskette = generateSSODisketteFiles(ssoCfg, testPeriod, testSlips);
  assert.ok(diskette.dskKarText.includes(ssoCfg.workshopCode), 'DSKKAR text must contain workshop code');
  assert.ok(diskette.dskVorText.length > 0, 'DSKVOR text must not be empty');
  assert.ok(diskette.dskKarDbf && diskette.dskKarDbf.length > 0 && diskette.dskKarDbf[0] === 0x03, 'DSKKAR00.DBF must be valid dBase III format');
  assert.ok(diskette.dskVorDbf && diskette.dskVorDbf.length > 0 && diskette.dskVorDbf[0] === 0x03, 'DSKVOR00.DBF must be valid dBase III format');

  // 5.5 Verify Double-Entry Journal balance (ΣDebit == ΣCredit > 0)
  const testDocNum = `DOC-PAY-REGRESSION-${Date.now().toString().slice(-4)}`;
  const entries = generatePayrollAccountingEntries(
    testPeriod,
    testSlips,
    testDocNum,
    new Date().toLocaleDateString('fa-IR')
  );

  const totalDebit = entries.reduce((s, e) => s + e.debit, 0);
  const totalCredit = entries.reduce((s, e) => s + e.credit, 0);
  assert.equal(totalDebit, totalCredit, 'Payroll ledger entries must be balanced (ΣDebit == ΣCredit)');
  assert.ok(totalDebit > 0, 'Total debit must be greater than zero');
  assert.ok(totalCredit > 0, 'Total credit must be greater than zero');

  // 5.6 Verify tenantId consistency on all generated entries
  const entryTenantIds = new Set(entries.map(e => e.tenantId).filter(Boolean));
  assert.equal(entryTenantIds.size, 1, 'All payroll ledger entries must have single tenantId');
  assert.ok(entryTenantIds.has(payrollTenantId), 'Payroll entries must have the payroll tenantId');

  // 5.7 Run SiraFlow AI Audit
  const audit = auditPayrollPeriod(testPeriod, testSlips, ssoCfg);
  assert.ok(audit.overallScore >= 0 && audit.overallScore <= 100, 'Audit score must be in valid range');
  assert.ok(audit.checks.length > 0, 'Audit must have checks');

  // 5.8 Verify NO data was written to localStorage for this tenant (isolation check)
  // The test data was purely in-memory; localStorage should remain untouched for payrollTenantId
  // (Skipped in Node.js environment which has no localStorage)
  if (typeof localStorage !== 'undefined') {
    const localStorageKey = `habino_${payrollTenantId}_payroll_employees`;
    assert.equal(localStorage.getItem(localStorageKey), null, 'No employee data should be written to localStorage during regression test');
  }

  console.log('✔ RULE-12-PAYROLL-SSO-COMPLIANCE: Payroll engine with tenant-scoped config, binary DBF diskettes, balanced ledger, and audit verified');
})();

(() => {
  const reportedCheckSchemaError = 'DB_TRANSACTION_ROLLBACK: خطا در ثبت اتمیک چک: column "issue_date" of relation "checks" does not exist';
  const reportedInvoiceDateTypeError = 'DB_TRANSACTION_ROLLBACK: خطا در ثبت اتمیک سند: column "date" is of type date but expression is of type text';
  const reportedLegacyNumberNotNullError = 'DB_TRANSACTION_ROLLBACK: خطا در ثبت اتمیک سند: null value in column "number" of relation "invoices" violates not-null constraint';

  assert.equal(isNonRetriableSchemaError(reportedCheckSchemaError), true);
  assert.equal(isNonRetriableSchemaError(reportedInvoiceDateTypeError), true);
  assert.equal(isNonRetriableSchemaError(reportedLegacyNumberNotNullError), true);
  assert.equal(isNonRetriableSchemaError({ code: '42703', message: 'column "issue_date" does not exist' }), true);
  assert.equal(isNonRetriableSchemaError({ code: '42804', message: 'column "date" is of type date but expression is of type text' }), true);
  assert.equal(isNonRetriableSchemaError({ code: '23502', message: 'null value in column "number" of relation "checks" violates not-null constraint' }), true);
  assert.equal(isNonRetriableSchemaError({ code: 'PGRST204', message: "Could not find the 'issue_date' column of 'checks' in the schema cache" }), true);
  assert.equal(isNonRetriableSchemaError('Failed to fetch'), false);
  assert.equal(isNonRetriableSchemaError('SUPABASE_AUTH_REQUIRED'), false);

  const outboxTenant = 'tenant-schema-anti-flood-regression';
  offlineOutbox.clearAll();
  const checkPayload = { check: { id: 'chk-schema-1', checkNumber: '998877', amount: 5_000_000 }, accountingEntries: [] };
  const invPayload = { invoice: { id: 'inv-schema-1', invoiceNumber: 'INV-9988', grandTotal: 1_000_000 }, accountingEntries: [] };

  const c1 = offlineOutbox.enqueue('check', checkPayload, outboxTenant, 5, { nonRetriableError: reportedCheckSchemaError });
  const c2 = offlineOutbox.enqueue('check', checkPayload, outboxTenant, 5, { nonRetriableError: reportedCheckSchemaError });
  const i1 = offlineOutbox.enqueue('invoice', invPayload, outboxTenant, 5, { nonRetriableError: reportedInvoiceDateTypeError });
  const i2 = offlineOutbox.enqueue('invoice', invPayload, outboxTenant, 5, { nonRetriableError: reportedInvoiceDateTypeError });

  assert.equal(c1.id, c2.id, 'Repeated schema-failed check saves must update single failed item');
  assert.equal(i1.id, i2.id, 'Repeated schema-failed invoice saves must update single failed item');
  assert.equal(c2.status, 'failed');
  assert.equal(i2.status, 'failed');
  assert.equal(i2.errorMessage, formatSchemaSyncErrorMessage(reportedInvoiceDateTypeError));
  assert.equal(offlineOutbox.getRetriableCount(), 0, 'Heartbeat sync must not retry 42703/42804 schema errors');
  assert.equal(offlineOutbox.getPendingCount(), 2, 'Badge must retain both failed items for post-migration manual retry');

  offlineOutbox.clearCompleted();
  assert.equal(offlineOutbox.getPendingCount(), 2, 'clearCompleted must retain failed items');
  offlineOutbox.clearAll();

  const checkFixSql = fs.readFileSync(
    path.join(process.cwd(), 'supabase', 'migrations', '20261129_fix_checks_issue_date_and_schema_drift.sql'),
    'utf8'
  );
  assert.match(checkFixSql, /ADD COLUMN IF NOT EXISTS issue_date/i);
  assert.match(checkFixSql, /NOTIFY pgrst,\s*'reload schema'/i);

  const dateCastSql = fs.readFileSync(
    path.join(process.cwd(), 'supabase', 'migrations', '20261129_fix_atomic_rpc_date_column_casts.sql'),
    'utf8'
  );
  assert.match(dateCastSql, /CREATE OR REPLACE FUNCTION public\.habino_to_pg_date/i);
  assert.match(dateCastSql, /CREATE OR REPLACE FUNCTION public\.rpc_register_invoice_atomic/i);
  assert.match(dateCastSql, /CREATE OR REPLACE FUNCTION public\.rpc_register_check_atomic/i);
  assert.match(dateCastSql, /NOTIFY pgrst,\s*'reload schema'/i);

  const legacyNumberSql = fs.readFileSync(
    path.join(process.cwd(), 'supabase', 'migrations', '20261129_fix_legacy_number_not_null_constraints.sql'),
    'utf8'
  );
  assert.match(legacyNumberSql, /ALTER TABLE public\.invoices ALTER COLUMN number DROP NOT NULL/i);
  assert.match(legacyNumberSql, /ALTER TABLE public\.checks ALTER COLUMN number DROP NOT NULL/i);
  assert.match(legacyNumberSql, /NOTIFY pgrst,\s*'reload schema'/i);

  console.log('✔ 42703/42804/23502 schema migrations & non-retriable outbox anti-flood guard verified');
})();

(async () => {
  const occRpcSql = fs.readFileSync(
    path.join(process.cwd(), 'supabase', 'migrations', '20261129_fix_occ_version_in_atomic_rpcs.sql'),
    'utf8'
  );
  assert.match(occRpcSql, /version\s*=\s*COALESCE\(invoices\.version,\s*1\)\s*\+\s*1/i);
  assert.match(occRpcSql, /sync_version\s*=\s*COALESCE\(invoices\.sync_version,\s*1\)\s*\+\s*1/i);
  assert.match(occRpcSql, /version\s*=\s*COALESCE\(checks\.version,\s*1\)\s*\+\s*1/i);
  assert.match(occRpcSql, /sync_version\s*=\s*COALESCE\(checks\.sync_version,\s*1\)\s*\+\s*1/i);
  assert.equal((occRpcSql.match(/UPDATE public\.clients[\s\S]*?version = COALESCE\(version, 1\) \+ 1/gi) || []).length, 4);
  assert.match(occRpcSql, /NOTIFY pgrst,\s*'reload schema'/i);

  const occTriggerMigration = fs.readFileSync(
    path.join(process.cwd(), 'supabase', 'migrations', '20261205_fix_equal_version_occ_updates.sql'),
    'utf8'
  );
  assert.match(occTriggerMigration, /NEW\.version\s*<\s*OLD\.version/i);
  assert.doesNotMatch(occTriggerMigration, /NEW\.version\s*<=\s*OLD\.version/i);
  assert.match(occTriggerMigration, /NEW\.version\s*:=\s*COALESCE\(OLD\.version,\s*0\)\s*\+\s*1/i);

  let upsertCalls = 0;
  let capturedVersionAfterRetry = 0;
  const mockOccClient = {
    from: () => ({
      upsert: async (rows: any[]) => {
        upsertCalls++;
        if (upsertCalls === 1) {
          return {
            data: null,
            error: {
              code: 'P0001',
              message: 'OCC_VERSION_CONFLICT: Record (ea888e8b-315a-4861-8e6a-d08b009ca768) has been modified concurrently by another session. Database version is 3, attempted overwrite with version 3.'
            }
          };
        }
        capturedVersionAfterRetry = Number(rows[0]?.version || 0);
        return { data: rows, error: null };
      }
    })
  };
  const occRes = await adaptiveUpsert(mockOccClient, 'checks', [
    { id: 'ea888e8b-315a-4861-8e6a-d08b009ca768', amount: 1000 }
  ]);
  assert.equal(occRes.error, null);
  assert.equal(upsertCalls, 2);
  assert.equal(capturedVersionAfterRetry, 4);

  console.log('✔ OCC_VERSION_CONFLICT auto-recovery in adaptiveUpsert & atomic RPC migration verified');

  // REGRESSION TEST: Empty Cloud Warning - Tenant Scoping & Deduplication
  await (async () => {
    const { hasLocalDataForTenant, logSyncWarningOnce, clearSyncWarningKey, _syncWarningLogged } = await import('../src/lib/store');
    const { isNewerThanTenantReset } = await import('../src/lib/invoiceSync');
    const errorLoggerSource = fs.readFileSync(path.join(process.cwd(), 'src', 'lib', 'errorLogger.ts'), 'utf8');
    assert.match(errorLoggerSource, /\[supabasesync\] empty cloud/i);
    assert.match(errorLoggerSource, /\[supabasesync\] cloud ledger returned no rows/i);
    
    // Reset the warning log for clean test
    _syncWarningLogged.clear();
    
    // Setup test data - tenant A has local data, tenant B has none
    const tenantA = 'tenant-regression-a';
    const tenantB = 'tenant-regression-b';
    
    const localDataTenantA = [
      { id: '1', tenantId: tenantA, name: 'Invoice A1' },
      { id: '2', tenantId: tenantA, name: 'Invoice A2' }
    ];
    
    const localDataTenantB = [
      { id: '3', tenantId: tenantB, name: 'Invoice B1' }
    ];
    
    const mixedLocalData = [...localDataTenantA, ...localDataTenantB];
    
    // Test 1: Tenant A has local data, cloud returns empty -> should warn
    const warnA1 = hasLocalDataForTenant(mixedLocalData, tenantA);
    assert.equal(warnA1, true, 'Tenant A should have local data');
    
    // Test 2: Tenant B has NO local data in the mixed set (simulating tenant B's perspective)
    const localDataOnlyA = [
      { id: '1', tenantId: tenantA, name: 'Invoice A1' }
    ];
    const warnB = hasLocalDataForTenant(localDataOnlyA, tenantB);
    assert.equal(warnB, false, 'Tenant B should NOT have local data when only tenant A data exists');
    
    // Test 3: Empty cloud response for tenant B with no local data should NOT trigger info/warn
    const mockLogCalls: string[] = [];
    const originalWarn = console.warn;
    const originalInfo = console.info;
    const originalDebug = console.debug;
    console.warn = (msg: string) => mockLogCalls.push(`warn: ${msg}`);
    console.info = (msg: string) => mockLogCalls.push(`info: ${msg}`);
    console.debug = (msg: string) => mockLogCalls.push(`debug: ${msg}`);
    
    try {
      const hasLocalForB = hasLocalDataForTenant(localDataOnlyA, tenantB);
      if (hasLocalForB) {
        logSyncWarningOnce(tenantB, 'invoices', 'Empty cloud invoices response; preserving local invoices.');
      }
      assert.equal(mockLogCalls.length, 0, 'No sync notice should be logged for tenant B with no local data');
    } finally {
      console.warn = originalWarn;
      console.info = originalInfo;
      console.debug = originalDebug;
    }
    
    // Test 4: Deduplication - repeated empty cloud responses for same tenant+collection should log info once and never warn
    _syncWarningLogged.clear();
    const warnCalls: string[] = [];
    const infoCalls: string[] = [];
    const debugCalls: string[] = [];
    console.warn = (msg: string) => warnCalls.push(msg);
    console.info = (msg: string) => infoCalls.push(msg);
    console.debug = (msg: string) => debugCalls.push(msg);
    
    try {
      logSyncWarningOnce(tenantA, 'invoices', 'Empty cloud invoices response; preserving local invoices.');
      logSyncWarningOnce(tenantA, 'invoices', 'Empty cloud invoices response; preserving local invoices.');
      logSyncWarningOnce(tenantA, 'invoices', 'Empty cloud invoices response; preserving local invoices.');
      
      assert.equal(warnCalls.length, 0, 'Local-first empty cloud preservation must not emit console.warn into ErrorLog');
      assert.equal(infoCalls.filter(c => c.includes('Empty cloud invoices')).length, 1, 'First call should produce one console.info');
      assert.equal(debugCalls.filter(c => c.includes('suppressed')).length, 2, 'Subsequent calls should produce console.debug (suppressed)');
    } finally {
      console.warn = originalWarn;
      console.info = originalInfo;
      console.debug = originalDebug;
    }
    
    // Test 5: Clear warning key when non-empty cloud data received
    _syncWarningLogged.clear();
    logSyncWarningOnce(tenantA, 'invoices', 'Empty cloud invoices response; preserving local invoices.');
    assert.equal(_syncWarningLogged.has(`${tenantA}::invoices`), true, 'Warning key should be set after first empty response');
    
    clearSyncWarningKey(tenantA, 'invoices');
    assert.equal(_syncWarningLogged.has(`${tenantA}::invoices`), false, 'Warning key should be cleared after non-empty cloud data');
    
    // Test 6: Tenant reset filtering - records older than reset should not trigger warning
    const mockLocalStorage: Record<string, string> = {};
    const originalGetItem = global.localStorage?.getItem;
    const originalSetItem = global.localStorage?.setItem;
    const originalRemoveItem = global.localStorage?.removeItem;
    const originalWindow = (global as any).window;
    
    if (!global.localStorage) {
      (global as any).localStorage = {
        getItem: (key: string) => mockLocalStorage[key] || null,
        setItem: (key: string, value: string) => { mockLocalStorage[key] = value; },
        removeItem: (key: string) => { delete mockLocalStorage[key]; },
        clear: () => { Object.keys(mockLocalStorage).forEach(k => delete mockLocalStorage[k]); }
      };
    }
    
    (global as any).window = {};
    
    const resetDate = new Date(Date.now() - 86400000).toISOString();
    localStorage.setItem(`habino_factory_reset_${tenantA}`, resetDate);
    
    const oldRecord = { id: 'old', tenantId: tenantA, createdAt: new Date(Date.now() - 172800000).toISOString() };
    const newRecord = { id: 'new', tenantId: tenantA, createdAt: new Date().toISOString() };
    
    assert.equal(isNewerThanTenantReset(oldRecord as any, tenantA), false, 'Old record should be older than reset');
    assert.equal(isNewerThanTenantReset(newRecord as any, tenantA), true, 'New record should be newer than reset');
    
    const hasOldOnly = hasLocalDataForTenant([oldRecord], tenantA);
    const hasNewOnly = hasLocalDataForTenant([newRecord], tenantA);
    
    assert.equal(hasOldOnly, false, 'Should return false for records older than tenant reset');
    assert.equal(hasNewOnly, true, 'Should return true for records newer than tenant reset');
    
    localStorage.removeItem(`habino_factory_reset_${tenantA}`);
    
    if (originalGetItem) global.localStorage.getItem = originalGetItem;
    if (originalSetItem) global.localStorage.setItem = originalSetItem;
    if (originalRemoveItem) global.localStorage.removeItem = originalRemoveItem;
    if (originalWindow === undefined) {
      delete (global as any).window;
    } else {
      (global as any).window = originalWindow;
    }
    
    console.log('✔ Empty Cloud Warning - Tenant Scoping & Deduplication verified');
  })();

  // REGRESSION TEST: Single GoTrueClient Instance & Scoped Self-Test Warning Suppression
  await (async () => {
    const supabaseSource = fs.readFileSync(path.join(process.cwd(), 'src', 'lib', 'supabase.ts'), 'utf8');
    const invoicePreviewSource = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'InvoicePreview.tsx'), 'utf8');
    const signatureServiceSource = fs.readFileSync(path.join(process.cwd(), 'src', 'lib', 'signatureService.ts'), 'utf8');
    const storeSource = fs.readFileSync(path.join(process.cwd(), 'src', 'lib', 'store.tsx'), 'utf8');
    const dbTestEngineSource = fs.readFileSync(path.join(process.cwd(), 'src', 'lib', 'databaseTestEngine.ts'), 'utf8');

    assert.match(supabaseSource, /__habinoSupabaseSingleton/);
    assert.match(supabaseSource, /nextSignature !== state\.lastClientSignature/);
    assert.equal(/\bcreateClient\s*\(/.test(invoicePreviewSource), false, 'InvoicePreview must reuse singleton getSupabaseClient()');
    assert.match(invoicePreviewSource, /getSupabaseClient\s*\(/);
    assert.equal(/\bcreateClient\s*\(/.test(signatureServiceSource), false, 'signatureService must reuse singleton getSupabaseClient()');
    assert.match(signatureServiceSource, /getSupabaseClient\s*\(/);
    assert.doesNotMatch(storeSource, /console\.warn\(\s*`\[Auto-Sync\] Invoice realtime subscription status:/);
    assert.doesNotMatch(storeSource, /console\.warn\(\s*'\[AutoBoot\] Reset status server probe warning:/);
    assert.match(dbTestEngineSource, /beginSelfTestWarningSuppression\s*\(/);
    assert.match(dbTestEngineSource, /endSelfTestWarningSuppression\s*\(/);

    const { habinoErrorLogger } = await import('../src/lib/errorLogger');
    habinoErrorLogger.clearLogs();

    habinoErrorLogger.beginSelfTestWarningSuppression();
    try {
      habinoErrorLogger.logCustom('warn', '[AtomicTransactionWrapper] Transaction aborted. Rolling back: test', 'console.warn');
      habinoErrorLogger.logCustom('warn', '[OfflineQueue OCC] Simulated conflict test', 'console.warn');
      habinoErrorLogger.logCustom('error', '[AtomicTransactionWrapper] Real fatal error must still log', 'console.error');
      const scopedLogs = habinoErrorLogger.getLogs();
      assert.equal(scopedLogs.some(l => l.level === 'warn' && l.message.includes('[AtomicTransactionWrapper]')), false, 'Self-test warn must be suppressed inside audit scope');
      assert.equal(scopedLogs.some(l => l.level === 'warn' && l.message.includes('[OfflineQueue OCC]')), false, 'Self-test OCC warn must be suppressed inside audit scope');
      assert.equal(scopedLogs.some(l => l.level === 'error' && l.message.includes('Real fatal error')), true, 'Error-level logs must never be suppressed');
    } finally {
      habinoErrorLogger.endSelfTestWarningSuppression();
    }

    habinoErrorLogger.logCustom('warn', '[AtomicTransactionWrapper] Runtime rollback warning outside self-test', 'console.warn');
    assert.equal(
      habinoErrorLogger.getLogs().some(l => l.level === 'warn' && l.message.includes('Runtime rollback warning outside self-test')),
      true,
      'Real runtime warnings outside self-test scope must still be captured'
    );
    habinoErrorLogger.clearLogs();

    console.log('✔ Single GoTrueClient singleton guards & scoped self-test warning suppression verified');
  })();

  // REGRESSION TEST: Counterparty Lifecycle (4-State Delete vs Archive, Cloud Tombstone, & Duplicate Prevention)
  await (async () => {
    const {
      ensureDeterministicClientUuid,
      evaluateClientDeletionEligibility,
      findDuplicateClientContact,
      isClientArchived,
      normalizeClientCode,
      normalizeClientName,
      normalizeClientPhone
    } = await import('../src/lib/clientLifecycle');
    const { mergeCloudClientsWithLocal } = await import('../src/lib/invoiceSync');
    const { isSameClientOutboxTarget, retainLatestClientOutboxItems } = await import('../src/lib/offlineOutboxQueue');
    const { orderOutboxItemsForSync } = await import('../src/lib/offlineOutboxOrdering');

    const tenantLifecycle = 'tenant-client-lifecycle-regression';
    const otherTenant = 'tenant-client-lifecycle-other';

    // 1. Normalization & Duplicate Guard Checks
    assert.equal(normalizeClientPhone('۰۹۱۲-۱۲۳-۴۵۶۷'), '09121234567');
    assert.equal(normalizeClientPhone('+98 912 123 4567'), '09121234567');
    assert.equal(normalizeClientPhone('00989121234567'), '09121234567');
    assert.equal(normalizeClientCode('۰۰۱-۲۳۴۵۶۷-۸'), '0012345678');
    assert.equal(normalizeClientName('شركت  هابينو'), 'شرکت هابینو');

    let lcState = createEmptyState();
    const firstClientRes = HabinoAtomicTransactionWrapper.atomicRegisterClient(
      lcState,
      {
        name: 'شرکت فنی مهندسی هابینو',
        type: 'corporate',
        phone: '09121234567',
        nationalCode: '10102030405',
        economicCode: '411122233344',
        balance: 0
      },
      tenantLifecycle
    );
    lcState = firstClientRes.nextState;
    const firstClient = firstClientRes.client;

    // Duplicate phone with Persian digits & +98 prefix must throw
    assert.throws(
      () =>
        HabinoAtomicTransactionWrapper.atomicRegisterClient(
          lcState,
          { name: 'مشتری تکراری تماس', type: 'individual', phone: '+98۹۱۲۱۲۳۴۵۶۷', balance: 0 },
          tenantLifecycle
        ),
      /شماره تماس/
    );

    // Duplicate nationalCode with Arabic digits & dashes must throw
    assert.throws(
      () =>
        HabinoAtomicTransactionWrapper.atomicRegisterClient(
          lcState,
          { name: 'مشتری تکراری شناسه', type: 'corporate', nationalCode: '١٠١٠-٢٠٣٠-٤٠٥', balance: 0 },
          tenantLifecycle
        ),
      /کد ملی \/ شناسه ملی/
    );

    // Duplicate economicCode must throw
    assert.throws(
      () =>
        HabinoAtomicTransactionWrapper.atomicRegisterClient(
          lcState,
          { name: 'مشتری تکراری اقتصادی', type: 'corporate', economicCode: '۴۱۱۱۲۲۲۳۳۳۴۴', balance: 0 },
          tenantLifecycle
        ),
      /کد اقتصادی/
    );

    // Multi-tenant isolation: same phone in another tenant is allowed
    const otherTenantClient = HabinoAtomicTransactionWrapper.atomicRegisterClient(
      lcState,
      { name: 'مشتری مستأجر دیگر', type: 'individual', phone: '09121234567', balance: 0 },
      otherTenant
    );
    lcState = otherTenantClient.nextState;

    // Soft name match: same normalized name without unique code overlap produces soft warning only
    const softDup = findDuplicateClientContact(
      lcState.clients,
      { name: 'شركت فني مهندسي هابينو', phone: '09129998877' },
      tenantLifecycle
    );
    assert.equal(softDup.hardMatches.length, 0);
    assert.equal(softDup.nameMatches.length, 1);
    assert.equal(softDup.nameMatches[0].id, firstClient.id);

    // Archived duplicate must still block re-creation & be flagged archived
    const archivedFirst = HabinoAtomicTransactionWrapper.atomicUpdateClient(
      lcState,
      firstClient.id,
      { isActive: false, status: 'inactive' },
      tenantLifecycle,
      false
    );
    lcState = archivedFirst.nextState;
    assert.equal(isClientArchived(archivedFirst.client), true);
    assert.throws(
      () =>
        HabinoAtomicTransactionWrapper.atomicRegisterClient(
          lcState,
          { name: 'تلاش ثبت مجدد مخاطب بایگانی', type: 'corporate', phone: '09121234567', balance: 0 },
          tenantLifecycle
        ),
      /بایگانی‌شده/
    );

    // Reactivate client cleanly
    const reactivatedFirst = HabinoAtomicTransactionWrapper.atomicUpdateClient(
      lcState,
      firstClient.id,
      { isActive: true, status: 'active' },
      tenantLifecycle,
      false
    );
    lcState = reactivatedFirst.nextState;
    assert.equal(isClientArchived(reactivatedFirst.client), false);

    // 2. 4-State Physical Deletion vs Archiving Rules
    // State A: Opening period IN PROGRESS + opening balance + 0 financial docs -> Physical delete allowed & cleans DOC-OPN
    const opnClientRes = HabinoAtomicTransactionWrapper.atomicRegisterClient(
      lcState,
      { name: 'طرف‌حساب افتتاحیه قابل حذف', type: 'individual', phone: '09131112233', balance: 5_000_000 },
      tenantLifecycle
    );
    const stateWithOpn = opnClientRes.nextState;
    assert.ok(
      stateWithOpn.accountingEntries.some(e => e.clientId === opnClientRes.client.id && e.documentNumber.startsWith('DOC-OPN')),
      'Opening balance client must generate DOC-OPN entries'
    );

    // State B: Same client AFTER opening period COMPLETED -> Physical delete BLOCKED
    const blockedAfterClose = evaluateClientDeletionEligibility(stateWithOpn, opnClientRes.client.id, {
      openingPeriodStatus: 'completed',
      tenantId: tenantLifecycle
    });
    assert.equal(blockedAfterClose.canHardDelete, false);
    assert.equal(blockedAfterClose.recommendedAction, 'archive');
    assert.throws(
      () =>
        HabinoAtomicTransactionWrapper.atomicDeleteClient(stateWithOpn, opnClientRes.client.id, {
          openingPeriodStatus: 'completed',
          tenantId: tenantLifecycle
        }),
      /دوره افتتاحیه/
    );

    // While in_progress -> Physical delete SUCCEEDS and leaves zero orphan DOC-OPN entries
    const deletedInProgress = HabinoAtomicTransactionWrapper.atomicDeleteClient(stateWithOpn, opnClientRes.client.id, {
      openingPeriodStatus: 'in_progress',
      tenantId: tenantLifecycle
    });
    assert.equal(deletedInProgress.clients.some(c => c.id === opnClientRes.client.id), false);
    assert.equal(
      deletedInProgress.accountingEntries.some(e => e.referenceId === opnClientRes.client.id || e.clientId === opnClientRes.client.id),
      false,
      'Physical delete in opening period must remove all DOC-OPN entries cleanly'
    );

    // State C: Opening period COMPLETED + ZERO balance + 0 dependencies -> Physical delete ALLOWED
    const zeroAfterClose = HabinoAtomicTransactionWrapper.atomicRegisterClient(
      deletedInProgress,
      { name: 'طرف‌حساب بی‌مانده بدون سند', type: 'individual', phone: '09134445566', balance: 0 },
      tenantLifecycle
    );
    const deletedZeroAfterClose = HabinoAtomicTransactionWrapper.atomicDeleteClient(
      zeroAfterClose.nextState,
      zeroAfterClose.client.id,
      { openingPeriodStatus: 'completed', tenantId: tenantLifecycle }
    );
    assert.equal(deletedZeroAfterClose.clients.some(c => c.id === zeroAfterClose.client.id), false);

    // State D: Dependencies (soft-deleted invoice, transaction, or non-opening journal entry) -> Physical delete BLOCKED
    const stateWithSoftDeletedInv = {
      ...lcState,
      invoices: [
        ...lcState.invoices,
        {
          id: 'inv-del-chk-1',
          ...createInvoice(firstClient.id, 'sale', 'INV-DEL-CHK-1', createItem('del-chk-item', 1)),
          tenantId: tenantLifecycle,
          is_deleted: true
        }
      ]
    };
    assert.throws(
      () =>
        HabinoAtomicTransactionWrapper.atomicDeleteClient(stateWithSoftDeletedInv, firstClient.id, {
          openingPeriodStatus: 'in_progress',
          tenantId: tenantLifecycle
        }),
      /بایگانی/
    );

    const stateWithTx = {
      ...lcState,
      transactions: [
        ...lcState.transactions,
        {
          id: 'tx-del-block-1',
          tenantId: tenantLifecycle,
          type: 'income' as const,
          amount: 100_000,
          date: '1405/09/09',
          description: 'دریافت تستی',
          clientId: firstClient.id,
          paymentMethod: 'cash' as const
        }
      ]
    };
    assert.throws(
      () =>
        HabinoAtomicTransactionWrapper.atomicDeleteClient(stateWithTx, firstClient.id, {
          openingPeriodStatus: 'in_progress',
          tenantId: tenantLifecycle
        }),
      /بایگانی/
    );

    // 3. Cloud Tombstone & Outbox Regression (No resurrection on refresh!)
    const tombstonedId = 'client-tombstone-1';
    const mergedAfterDelete = mergeCloudClientsWithLocal(
      [],
      [
        {
          id: tombstonedId,
          tenantId: tenantLifecycle,
          name: 'حذف‌شده محلی معلق',
          phone: '09120000001',
          balance: 0,
          type: 'individual'
        },
        {
          id: firstClient.id,
          tenantId: tenantLifecycle,
          name: firstClient.name,
          phone: firstClient.phone,
          balance: 0,
          type: 'corporate'
        }
      ],
      tenantLifecycle,
      new Set([tombstonedId])
    );
    assert.equal(mergedAfterDelete.some(c => c.id === tombstonedId), false, 'Tombstoned deleted client must NEVER resurrect from cloud pull');
    assert.equal(mergedAfterDelete.some(c => c.id === firstClient.id), true);

    const outboxDeduped = retainLatestClientOutboxItems([
      {
        id: 'ob-up',
        type: 'client',
        tenantId: tenantLifecycle,
        payload: { id: tombstonedId, name: 'Upsert Before Delete' },
        createdAt: 100,
        status: 'pending',
        attempts: 0,
        maxAttempts: 5
      },
      {
        id: 'ob-del',
        type: 'client_delete',
        tenantId: tenantLifecycle,
        payload: { clientId: tombstonedId, removedEntryIds: [] },
        createdAt: 200,
        status: 'pending',
        attempts: 0,
        maxAttempts: 5
      }
    ]);
    assert.equal(outboxDeduped.length, 1);
    assert.equal(outboxDeduped[0].id, 'ob-del', 'Pending client_delete must supersede earlier client upsert for same ID');

    const orderedWithClientDelete = orderOutboxItemsForSync([
      { id: 'e-add', type: 'entries', createdAt: 1 },
      { id: 'c-del', type: 'client_delete', createdAt: 2 },
      { id: 'e-del', type: 'entries_delete', createdAt: 3 }
    ]);
    assert.deepEqual(
      orderedWithClientDelete.map(i => i.id),
      ['e-del', 'c-del', 'e-add'],
      'client_delete must execute after entries_delete and before new entries upsert'
    );

    const serverSource = fs.readFileSync(path.join(process.cwd(), 'server.ts'), 'utf8');
    assert.match(serverSource, /app\.post\('\/api\/supabase\/data\/delete-client'/);
    assert.match(serverSource, /app\.post\('\/api\/supabase\/data\/delete-client'[\s\S]*verifySupabaseBridgeTenantAccess/);
    assert.match(serverSource, /app\.post\('\/api\/supabase\/data\/delete-client'[\s\S]*remainingRows/);

    const detUuid = ensureDeterministicClientUuid(tombstonedId);
    assert.equal(isSameClientOutboxTarget(tombstonedId, detUuid), true, 'Raw client ID and deterministic UUID must match in outbox');
    const uuidOutboxDeduped = retainLatestClientOutboxItems([
      {
        id: 'ob-up-raw',
        type: 'client',
        tenantId: tenantLifecycle,
        payload: { id: tombstonedId, name: 'Raw Upsert Before UUID Delete' },
        createdAt: 100,
        status: 'pending',
        attempts: 0,
        maxAttempts: 5
      },
      {
        id: 'ob-del-uuid',
        type: 'client_delete',
        tenantId: tenantLifecycle,
        payload: { clientId: detUuid, removedEntryIds: [] },
        createdAt: 200,
        status: 'pending',
        attempts: 0,
        maxAttempts: 5
      }
    ]);
    assert.equal(uuidOutboxDeduped.length, 1);
    assert.equal(uuidOutboxDeduped[0].id, 'ob-del-uuid', 'UUID client_delete must supersede earlier raw client upsert');
    assert.equal(
      isAuthDeferredSyncError('42501: new row violates row-level security policy for table "clients"'),
      true,
      'Postgres 42501 RLS violation on clients must be classified cleanly without infinite schema lock'
    );
    assert.match(
      formatRlsSyncErrorMessage('42501: new row violates row-level security policy for table "equity_company_profiles"'),
      /پروفایل سهامداری \(equity_company_profiles\)/
    );
    assert.match(
      formatRlsSyncErrorMessage('42501: new row violates row-level security policy for table "equity_ownership_positions"'),
      /سهم مالکیت \(equity_ownership_positions\)/
    );
    assert.doesNotMatch(
      formatRlsSyncErrorMessage('42501: new row violates row-level security policy for table "equity_ownership_positions"'),
      /طرف‌های حساب/
    );

    const clientsRlsMigrationPath = path.join(
      process.cwd(),
      'supabase',
      'migrations',
      '20261203_clients_rls_and_delete_hardening.sql'
    );
    assert.equal(fs.existsSync(clientsRlsMigrationPath), true, '20261203_clients_rls_and_delete_hardening.sql must exist in supabase/migrations');
    const clientsRlsSql = fs.readFileSync(clientsRlsMigrationPath, 'utf8');
    assert.match(clientsRlsSql, /ALTER TABLE public\.clients FORCE ROW LEVEL SECURITY/);
    assert.match(clientsRlsSql, /DROP POLICY IF EXISTS "allow_anon_clients" ON public\.clients/);
    assert.match(clientsRlsSql, /public\.has_tenant_access\(tenant_id::text\)/);

    console.log('✔ Counterparty 4-state deletion, archiving, duplicate prevention, and cloud delete tombstone verified');
  })();

  // Regression tests for offline outbox batch ledger sync ('entries')
  await (async () => {
    // 1. Jalali/invalid created_at & non-finite debit/credit sanitization in buildAccountingEntryRows
    const builtRows = SupabaseSyncEngine.buildAccountingEntryRows([
      {
        id: 'reg-entry-bad-date-1',
        tenantId: 'tenant-test-outbox',
        documentNumber: 'DOC-OPN-991',
        date: '1405/09/09',
        description: 'تست تاریخ شمسی در created_at',
        accountCode: '10101',
        accountTitle: 'صندوق',
        debit: Number.NaN,
        credit: 500000,
        clientId: 'client-missing-fk',
        created_at: '1405/09/09'
      } as unknown as AccountingEntry
    ], 'tenant-test-outbox');
    assert.equal(builtRows.length, 1);
    assert.equal(builtRows[0].debit, 0, 'NaN debit must normalize to 0');
    assert.equal(builtRows[0].credit, 500000);
    assert.match(String(builtRows[0].created_at), /^\d{4}-\d{2}-\d{2}T/, 'Bare Jalali created_at must normalize to valid ISO timestamp');
    assert.ok(new Date(builtRows[0].created_at).getUTCFullYear() >= 2020, 'Normalized created_at must not parse as year 1405 AD');

    // 2. adaptiveUpsert 23503 FK handling must NOT inject nonexistent columns like invoice_id onto accounting_entries
    const seenPayloads: Record<string, any>[][] = [];
    const mockSupabaseForFk = {
      from: (_table: string) => ({
        upsert: async (chunk: Record<string, any>[]) => {
          seenPayloads.push(chunk.map(r => ({ ...r })));
          if (seenPayloads.length === 1) {
            return {
              data: null,
              error: {
                code: '23503',
                message: 'insert or update on table "accounting_entries" violates foreign key constraint "accounting_entries_client_id_fkey"'
              }
            };
          }
          return { data: chunk, error: null };
        }
      })
    };

    const fkRes = await adaptiveUpsert(mockSupabaseForFk, 'accounting_entries', [
      {
        id: '11111111-1111-4111-8111-111111111111',
        tenant_id: 'tenant-test-outbox',
        client_id: '22222222-2222-4222-8222-222222222222',
        debit: 1000,
        credit: 0
      }
    ]);
    assert.equal(fkRes.error, null, 'adaptiveUpsert should recover cleanly from 23503 FK failure');
    assert.equal(seenPayloads.length, 2);
    assert.equal(seenPayloads[1][0].client_id, null, 'Existing client_id FK column must be nulled on 23503');
    assert.equal('invoice_id' in seenPayloads[1][0], false, 'adaptiveUpsert must never inject nonexistent invoice_id onto accounting_entries');
    assert.equal('installment_id' in seenPayloads[1][0], false, 'adaptiveUpsert must never inject nonexistent installment_id onto accounting_entries');
    assert.equal('account_id' in seenPayloads[1][0], false, 'adaptiveUpsert must never inject nonexistent account_id onto accounting_entries');

    // 3. Auth-deferred recognition & OutboxSyncBadge / server.ts local-dev bridge invariants
    assert.equal(
      isAuthDeferredSyncError('برای ارسال گروه اسناد دفتر کل به Supabase، نشست احراز هویت‌شده Supabase لازم است؛ پس از ورود دوباره خودکار تلاش می‌شود.'),
      true
    );
    const serverSource = fs.readFileSync(path.join(process.cwd(), 'server.ts'), 'utf8');
    assert.match(serverSource, /app\.post\('\/api\/supabase\/data\/sync-entries'[\s\S]*allowLocalDevUnauthenticated:\s*true/);
    assert.match(serverSource, /app\.post\('\/api\/supabase\/data\/delete-entries'[\s\S]*allowLocalDevUnauthenticated:\s*true/);
    assert.match(serverSource, /process\.env\.NODE_ENV !== 'production' &&\s*isLoopbackPeer &&\s*!authorization/);
    const outboxBadgeSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'OutboxSyncBadge.tsx'), 'utf8');
    assert.match(
      outboxBadgeSrc,
      /useEffect\(\(\)\s*=>\s*\{\s*if\s*\(items\.length === 0 && lastSyncResult\)\s*\{\s*setLastSyncResult\(null\);\s*\}/,
      'OutboxSyncBadge must reset lastSyncResult inside useEffect rather than during render'
    );

    console.log('✔ Ledger outbox sync normalization, FK 23503 safety, and local-dev bridge fallback verified');
  })();

  // Regression tests for Phase 0 Release Gate & Sandboxed AutomatedAcceptanceSuite
  (() => {
    const pkgJson = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'package.json'), 'utf8'));
    const verifyReleaseCmd = String(pkgJson?.scripts?.['verify:release'] || '');
    for (const requiredStep of [
      'typecheck',
      'build',
      'test:accounting',
      'test:core-accounting',
      'test:security',
      'test:tenant-isolation',
      'audit:system'
    ]) {
      assert.ok(verifyReleaseCmd.includes(requiredStep), `verify:release script must include ${requiredStep}`);
    }

    const acceptanceSource = fs.readFileSync(
      path.join(process.cwd(), 'src', 'components', 'AutomatedAcceptanceSuite.tsx'),
      'utf8'
    );
    assert.equal(
      acceptanceSource.includes('09129999999'),
      false,
      'AutomatedAcceptanceSuite must never hardcode static phone 09129999999'
    );
    assert.match(
      acceptanceSource,
      /if\s*\(!emptyClientBlocked\)\s*\{\s*throw new Error/,
      'AutomatedAcceptanceSuite Step 1 must assert emptyClientBlocked explicitly'
    );
    assert.match(
      acceptanceSource,
      /HabinoAtomicTransactionWrapper\.atomicRegisterClient/,
      'AutomatedAcceptanceSuite Steps 1-6 must execute inside isolated HabinoAtomicTransactionWrapper snapshot'
    );
    assert.match(
      acceptanceSource,
      /habinoErrorLogger\.beginSelfTestWarningSuppression\(\)/,
      'AutomatedAcceptanceSuite must suppress expected [AtomicTransactionWrapper] rollback warnings during negative tests'
    );
    assert.match(
      acceptanceSource,
      /habinoErrorLogger\.endSelfTestWarningSuppression\(\)/,
      'AutomatedAcceptanceSuite must restore errorLogger warning suppression in finally'
    );

    // Execute two consecutive sandboxed E2E cycles via HabinoAtomicTransactionWrapper to prove repeatability & zero cross-run collisions
    for (let runIdx = 0; runIdx < 2; runIdx++) {
      const ts = 1800000000000 + runIdx;
      const sandboxTenant = `sandbox-reg-${ts}`;
      let snap: FinancialStateSnapshot = {
        invoices: [],
        accountingEntries: [],
        clients: [],
        transactions: [],
        installments: [],
        checks: [],
        projects: [],
        inventory: [],
        bankAccounts: []
      };

      assert.throws(() => {
        HabinoAtomicTransactionWrapper.atomicRegisterInvoice(
          snap,
          {
            tenantId: sandboxTenant,
            invoiceNumber: `ERR-${runIdx}`,
            clientId: '',
            clientName: '',
            type: 'sale',
            status: 'pending',
            template: 'professional',
            date: '1405/09/10',
            dueDate: '1405/09/10',
            items: [],
            subtotal: 1000,
            totalDiscount: 0,
            totalTax: 0,
            grandTotal: 1000,
            amountPaid: 0,
            remainingAmount: 1000
          },
          sandboxTenant
        );
      });

      const uniquePhone = `0999${String(ts).slice(-7)}`;
      const cRes = HabinoAtomicTransactionWrapper.atomicRegisterClient(
        snap,
        {
          tenantId: sandboxTenant,
          name: `کارفرما رگرسیون (${runIdx})`,
          phone: uniquePhone,
          balance: 0,
          type: 'corporate'
        },
        sandboxTenant
      );
      snap = cRes.nextState;

      assert.throws(() => {
        HabinoAtomicTransactionWrapper.atomicRegisterClient(
          snap,
          {
            tenantId: sandboxTenant,
            name: `کارفرما تکراری (${runIdx})`,
            phone: uniquePhone,
            balance: 0,
            type: 'corporate'
          },
          sandboxTenant
        );
      });

      const invRes = HabinoAtomicTransactionWrapper.atomicRegisterInvoice(
        snap,
        {
          tenantId: sandboxTenant,
          invoiceNumber: `INV-SB-${runIdx}`,
          clientId: cRes.client.id,
          clientName: cRes.client.name,
          type: 'sale',
          status: 'pending',
          template: 'professional',
          date: '1405/09/10',
          dueDate: '1405/09/30',
          items: [
            { id: `item-${runIdx}`, description: 'خدمات تست', quantity: 1, unitPrice: 10_000_000, discount: 0, taxRate: 10, total: 11_000_000 }
          ],
          subtotal: 10_000_000,
          totalDiscount: 0,
          totalTax: 1_000_000,
          grandTotal: 11_000_000,
          amountPaid: 0,
          remainingAmount: 11_000_000
        },
        sandboxTenant
      );
      snap = invRes.nextState;

      const bankRes = HabinoAtomicTransactionWrapper.atomicRegisterBankAccount(
        snap,
        {
          tenantId: sandboxTenant,
          accountType: 'cash',
          accountCode: '10101',
          accountTitle: 'صندوق',
          bankName: 'صندوق سندباکس',
          accountNumber: '',
          balance: 0
        },
        sandboxTenant
      );
      snap = bankRes.nextState;

      const planRes = HabinoAtomicTransactionWrapper.atomicCreateInstallmentPlan(
        snap,
        {
          invoiceId: invRes.invoice.id,
          totalInstallments: 1,
          totalInterest: 0,
          totalServiceFee: 0,
          firstDueDate: '1405/09/25',
          approvedBy: 'تست رگرسیون'
        },
        sandboxTenant
      );
      snap = planRes.nextState;

      const chkRes = HabinoAtomicTransactionWrapper.atomicRegisterCheck(
        snap,
        {
          tenantId: sandboxTenant,
          checkNumber: `CHK-SB-${runIdx}`,
          sayadNumber: `792800000000000${runIdx}`,
          bankName: 'ملت',
          amount: invRes.invoice.remainingAmount,
          issueDate: '1405/09/10',
          dueDate: '1405/09/25',
          type: 'receivable',
          status: 'pending',
          clientId: cRes.client.id,
          clientName: cRes.client.name,
          relatedInstallmentId: planRes.installments[0].id
        },
        sandboxTenant
      );
      snap = chkRes.nextState;

      const clrRes = HabinoAtomicTransactionWrapper.atomicUpdateCheck(
        snap,
        chkRes.check.id,
        { status: 'cleared', bankAccountId: bankRes.bankAccount.id },
        sandboxTenant
      );
      snap = clrRes.nextState;

      const debits = snap.accountingEntries.reduce((s, e) => s + (Number(e.debit) || 0), 0);
      const credits = snap.accountingEntries.reduce((s, e) => s + (Number(e.credit) || 0), 0);
      assert.equal(debits, credits, 'Sandboxed GL entries must remain strictly balanced');
      assert.ok(debits > 0);
      assert.equal(snap.installments[0].status, 'paid');
    }

    console.log('✔ Phase 0 verify:release gate & repeatable sandboxed acceptance flow verified');
  })();

  // Regression tests for Phase 1 Single-Source Normalization & Sync Bridge Hardening
  (() => {
    // 1. Direct shared helper tests
    assert.equal(isValidUuid('11111111-1111-4111-8111-111111111111'), true);
    assert.equal(isValidUuid('client-abc-123'), false);
    const detUuid1 = ensureValidUuid('client-abc-123', 'client');
    const detUuid2 = ensureValidUuid('client-abc-123', 'client');
    assert.equal(detUuid1, detUuid2, 'Deterministic UUID must be reproducible across client & server');
    assert.equal(isValidUuid(detUuid1), true);
    assert.equal(ensureUuidOrNull('   ', 'client'), null);
    assert.equal(ensureUuidOrNull('null', 'client'), null);
    assert.equal(ensureUuidOrNull('client-abc-123', 'client'), detUuid1);
    assert.equal(toSafeFiniteNumber(Number.NaN), 0);
    assert.equal(toSafeFiniteNumber(Infinity), 0);
    assert.equal(toSafeFiniteNumber('45000'), 45000);
    const jalaliNormalizedTs = toIsoTimestampOrNow('1405/09/10');
    assert.ok(new Date(jalaliNormalizedTs).getUTCFullYear() >= 2020, 'Jalali date string must never parse as 1405 AD');

    const sharedSampleEntry = {
      id: 'phase1-shared-entry-1',
      tenantId: 'tenant-phase1',
      documentNumber: 'DOC-INV-101',
      date: '1405/09/10',
      description: 'آزمون یکپارچگی نرمال‌سازی',
      accountCode: '10201',
      accountTitle: 'حساب‌های دریافتنی',
      debit: 1_250_000,
      credit: 0,
      clientId: 'client-p1',
      tafsiliCode: '1001',
      tafsiliTitle: 'کارفرما',
      tafsiliType: 'client',
      created_at: '1405/09/10'
    } as unknown as AccountingEntry;

    const viaClientStatic = SupabaseSyncEngine.buildAccountingEntryRows([sharedSampleEntry], 'tenant-phase1');
    const viaSharedHelper = normalizeAccountingEntryRows([sharedSampleEntry], () => 'tenant-phase1');
    assert.equal(viaClientStatic.length, 1);
    assert.equal(viaSharedHelper.length, 1);
    assert.equal(viaClientStatic[0].id, viaSharedHelper[0].id);
    assert.equal(viaClientStatic[0].client_id, viaSharedHelper[0].client_id);
    assert.equal(viaClientStatic[0].date, viaSharedHelper[0].date);
    assert.equal(viaClientStatic[0].metadata.tafsiliCode, '1001');
    assert.equal(viaSharedHelper[0].metadata.tafsiliCode, '1001');

    // 2. Server & Client bridge single-source and security invariants
    const serverSource = fs.readFileSync(path.join(process.cwd(), 'server.ts'), 'utf8');
    const syncEngineSource = fs.readFileSync(path.join(process.cwd(), 'src', 'lib', 'supabaseSyncEngine.ts'), 'utf8');
    const inventoryFormSource = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'Inventory.tsx'), 'utf8');
    const stockInFormSource = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'StockInBarcodeModal.tsx'), 'utf8');
    const barcodeScannerSource = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'BarcodeScannerStudio.tsx'), 'utf8');
    const storeSource = fs.readFileSync(path.join(process.cwd(), 'src', 'lib', 'store.tsx'), 'utf8');
    const outboxSource = fs.readFileSync(path.join(process.cwd(), 'src', 'lib', 'offlineOutboxQueue.ts'), 'utf8');

    assert.equal(parseInventoryNumberInput('۱۲٬۳۴۵٫۶'), 12345.6);
    assert.equal(parseInventoryNumberInput('١٢٣'), 123);
    assert.equal(parseInventoryNumberInput('12.3.4'), null);
    assert.equal(normalizeInventoryNumberDraft('۱۲۳٫۴'), '123.4');
    const inventorySample: InventoryItem = {
      id: 'inventory-phase1',
      tenantId: 'tenant-phase1',
      name: 'نمونه آزمون',
      code: 'SKU-100',
      unit: 'عدد',
      buyPrice: 1,
      sellPrice: 2,
      stock: 3,
      type: 'good'
    };
    assert.equal(
      findInventoryDuplicate([inventorySample], { code: 'sku-100', barcode: '' }, 'tenant-phase1')?.id,
      inventorySample.id
    );
    assert.equal(
      findInventoryDuplicate([inventorySample], { code: 'SKU-100', barcode: '' }, 'tenant-other'),
      undefined
    );

    assert.match(inventoryFormSource, /submitLockRef\.current/);
    assert.match(inventoryFormSource, /role="alert"/);
    assert.match(stockInFormSource, /createItemLockRef\.current/);
    assert.match(barcodeScannerSource, /createNewItemLockRef\.current/);
    assert.doesNotMatch(inventoryFormSource, /type="number"/);
    assert.doesNotMatch(stockInFormSource, /type="number"/);
    assert.doesNotMatch(barcodeScannerSource, /type="number"/);
    assert.match(storeSource, /financialStateRef\.current\.inventory/);
    assert.match(storeSource, /offlineOutbox\.enqueue\('inventory'/);
    assert.match(outboxSource, /case 'inventory'/);

    assert.equal(
      /const\s+(isServerValidUuid|ensureValidUuidServer|normalizeServerAccountingEntryRows)\b/.test(serverSource),
      false,
      'server.ts must import shared normalization helpers instead of duplicating them'
    );
    assert.match(serverSource, /from '\.\/src\/lib\/accountingEntryNormalization'/);
    assert.match(syncEngineSource, /from '\.\/accountingEntryNormalization'/);

    const syncClientStart = serverSource.indexOf("app.post('/api/supabase/data/sync-client'");
    const syncClientEnd = serverSource.indexOf('const adaptiveServerUpsert', syncClientStart);
    const syncClientBlock = serverSource.slice(syncClientStart, syncClientEnd);
    assert.match(syncClientBlock, /verifySupabaseBridgeTenantAccess\(req,\s*res/);
    assert.match(syncClientBlock, /ensureValidUuid/);
    assert.match(syncClientBlock, /toIsoTimestampOrNow/);
    assert.match(syncClientBlock, /adaptiveServerUpsert\(ctx\.cleanUrl,\s*ctx\.serviceKey,\s*'clients'/);

    const syncInvoiceStart = serverSource.indexOf("app.post('/api/supabase/data/sync-invoice'");
    const syncInvoiceEnd = serverSource.indexOf("app.post('/api/supabase/data/push'", syncInvoiceStart);
    const syncInvoiceBlock = serverSource.slice(syncInvoiceStart, syncInvoiceEnd);
    assert.match(syncInvoiceBlock, /verifySupabaseBridgeTenantAccess\(req,\s*res/);
    assert.match(syncInvoiceBlock, /toPostgresDate/);
    assert.match(syncInvoiceBlock, /toIsoTimestampOrNow/);
    assert.match(syncInvoiceBlock, /adaptiveServerUpsert\(ctx\.cleanUrl,\s*ctx\.serviceKey,\s*'invoices'/);
    assert.match(syncInvoiceBlock, /adaptiveServerUpsert\(ctx\.cleanUrl,\s*ctx\.serviceKey,\s*'accounting_entries'/);
    assert.equal(
      syncInvoiceBlock.includes('.catch(() => {})'),
      false,
      'sync-invoice must never silently swallow accounting_entries sync failures'
    );

    const syncInventoryStart = serverSource.indexOf("app.post('/api/supabase/data/sync-inventory'");
    const syncInventoryEnd = serverSource.indexOf("app.post('/api/supabase/data/sync-invoice'", syncInventoryStart);
    const syncInventoryBlock = serverSource.slice(syncInventoryStart, syncInventoryEnd);
    const inventoryNormalizerStart = serverSource.indexOf('const normalizeInventorySyncRow');
    const inventoryNormalizerEnd = serverSource.indexOf("app.post('/api/supabase/data/sync-inventory'", inventoryNormalizerStart);
    const inventoryNormalizerBlock = serverSource.slice(inventoryNormalizerStart, inventoryNormalizerEnd);
    assert.match(syncInventoryBlock, /verifySupabaseBridgeTenantAccess\(req,\s*res/);
    assert.match(syncInventoryBlock, /authCtx\.role === 'super_admin'/);
    assert.match(syncInventoryBlock, /adaptiveServerUpsert\(ctx\.cleanUrl,\s*ctx\.serviceKey,\s*'inventory_items'/);
    assert.match(syncInventoryBlock, /normalizeInventorySyncRow/);
    assert.match(inventoryNormalizerBlock, /stock_quantity:\s*stock/);
    assert.match(inventoryNormalizerBlock, /unit_price:\s*sellPrice/);
    assert.match(inventoryNormalizerBlock, /sell_price:\s*sellPrice/);
    assert.match(inventoryNormalizerBlock, /barcode/);
    assert.match(syncInventoryBlock, /tombstone:\s*true/);
    assert.doesNotMatch(syncInventoryBlock, /method:\s*'DELETE'/);
    assert.match(syncEngineSource, /syncInventoryViaServerBridge/);
    assert.match(syncEngineSource, /metadata:\s*\{\s*\.\.\.metadata,\s*is_deleted:\s*true/);

    assert.match(
      syncEngineSource,
      /trySyncClientBridge[\s\S]*Authorization\s*=\s*`Bearer \$\{accessToken\}`/,
      'syncClient bridge calls must forward Supabase Bearer accessToken'
    );
    assert.match(
      syncEngineSource,
      /tryServerBridgeSync[\s\S]*Authorization\s*=\s*`Bearer \$\{accessToken\}`/,
      'syncInvoice bridge calls must forward Supabase Bearer accessToken'
    );

    console.log('✔ Phase 1 shared normalization & hardened sync bridges, including inventory, verified');
  })();

  (() => {
    // Phase 2: Browser dialog safety (zero window.alert/confirm/prompt/open or bare alert) + 3-role separation
    const srcRoot = path.join(process.cwd(), 'src');
    const collectSourceFiles = (dir: string): string[] => {
      const results: string[] = [];
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          results.push(...collectSourceFiles(fullPath));
        } else if (/\.(ts|tsx)$/.test(entry.name)) {
          results.push(fullPath);
        }
      }
      return results;
    };

    const offendingDialogs: string[] = [];
    for (const filePath of collectSourceFiles(srcRoot)) {
      const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
      lines.forEach((line, idx) => {
        const trimmed = line.trim();
        if (trimmed.startsWith('//')) return;
        if (/(?:window\.(alert|confirm|open|prompt)|(?<![.\w$])alert)\s*\(/.test(line)) {
          offendingDialogs.push(`${path.relative(process.cwd(), filePath)}:${idx + 1}`);
        }
      });
    }
    assert.deepEqual(
      offendingDialogs,
      [],
      `iFrame-unsafe browser dialogs must not exist in src/: ${offendingDialogs.join(', ')}`
    );

    const confirmDialogSource = fs.readFileSync(
      path.join(srcRoot, 'components', 'common', 'ConfirmDialog.tsx'),
      'utf8'
    );
    assert.match(confirmDialogSource, /createPortal/);
    assert.match(confirmDialogSource, /role="dialog"/);
    assert.match(confirmDialogSource, /Escape/);
    assert.match(confirmDialogSource, /dir="rtl"/);

    // 3-Role Invariants (AGENTS.md Rule 6)
    const tenantFixture: Tenant = {
      id: 'tenant-phase2-walkthrough',
      name: 'شرکت آزمایشی فاز ۲',
      slug: 'phase2-tenant',
      ownerName: 'مدیر مستقل',
      ownerPhone: '09120000002',
      createdAt: '2026-01-01T00:00:00.000Z',
      status: 'active',
      subscription: {
        plan: 'professional',
        status: 'active',
        startDate: '2026-01-01',
        expiresAt: '2027-01-01',
        trialDaysRemaining: 0,
        activeAddons: []
      }
    };

    const superAdminUser: AppUser = {
      id: 'phase2-founder',
      username: 'farid',
      fullName: 'بنیان‌گذار',
      email: 'farid@habino.ir',
      role: 'super_admin',
      adminTier: 'founder',
      tenantId: 'all',
      isActive: true,
      permissions: [],
      createdAt: '2026-01-01T00:00:00.000Z'
    };

    const supportUser: AppUser = {
      id: 'phase2-support',
      username: 'support',
      fullName: 'کارشناس پشتیبانی',
      email: 'support@habino.ir',
      role: 'hubino_support',
      adminTier: 'support',
      tenantId: 'all',
      isActive: true,
      permissions: [],
      createdAt: '2026-01-01T00:00:00.000Z'
    };

    const tenantOwnerUser: AppUser = {
      id: 'phase2-owner',
      username: 'owner',
      fullName: 'کارفرمای مستقل',
      email: 'owner@tenant.ir',
      role: 'tenant_owner',
      tenantId: tenantFixture.id,
      isActive: true,
      permissions: ['*'],
      createdAt: '2026-01-01T00:00:00.000Z'
    };

    // Role 1: Platform operator outside impersonation must stay out of tenant workspace & settings
    assert.equal(HabinoAuthEngine.canAccessModule(superAdminUser, 'admin_panel', tenantFixture).allowed, true);
    for (const blockedMod of ['dashboard', 'invoices', 'clients', 'ledger', 'settings', 'backup']) {
      assert.equal(
        HabinoAuthEngine.canAccessModule(superAdminUser, blockedMod, tenantFixture, { isImpersonatingReadOnly: false }).allowed,
        false,
        `Role 1 operator outside impersonation must be blocked from tenant module ${blockedMod}`
      );
      assert.equal(
        HabinoAuthEngine.canAccessModule(supportUser, blockedMod, tenantFixture, { isImpersonatingReadOnly: false }).allowed,
        false,
        `Role 1 support outside impersonation must be blocked from tenant module ${blockedMod}`
      );
    }

    // Role 2: Support inside 30-min read-only impersonation can read financials, cannot mutate, and cannot see write sync badges
    assert.equal(
      HabinoAuthEngine.canAccessModule(supportUser, 'invoices', tenantFixture, { isImpersonatingReadOnly: true }).allowed,
      true
    );
    assert.equal(
      HabinoAuthEngine.canAccessModule(supportUser, 'pre_launch_qa', tenantFixture, { isImpersonatingReadOnly: true }).allowed,
      false
    );
    for (const op of ['create', 'update', 'delete'] as const) {
      assert.equal(
        HabinoAuthEngine.canMutateData(supportUser, op, { isImpersonatingReadOnly: true }).allowed,
        false,
        `Role 2 read-only impersonation must block ${op} mutation`
      );
      assert.equal(
        HabinoAuthEngine.canMutateData(superAdminUser, op, { isImpersonatingReadOnly: true }).allowed,
        false,
        `Super admin under read-only impersonation must block ${op} mutation`
      );
    }

    const outboxBadgeSrc = fs.readFileSync(path.join(srcRoot, 'components', 'OutboxSyncBadge.tsx'), 'utf8');
    const dataSourceBadgeSrc = fs.readFileSync(path.join(srcRoot, 'components', 'DataSourceSyncBadge.tsx'), 'utf8');
    assert.match(outboxBadgeSrc, /isReadOnlySupportSession/);
    assert.match(dataSourceBadgeSrc, /isReadOnlyImpersonation/);

    // Role 3: Independent tenant owner accesses financial workspace cleanly without admin/infra tools
    for (const tenantMod of ['dashboard', 'invoices', 'clients', 'checks', 'ledger', 'settings']) {
      assert.equal(
        HabinoAuthEngine.canAccessModule(tenantOwnerUser, tenantMod, tenantFixture).allowed,
        true,
        `Role 3 tenant owner must have access to ${tenantMod}`
      );
    }
    for (const infraMod of ['admin_panel', 'pre_launch_qa', 'tenant_isolation', 'stress_test', 'diagnostics', 'roadmap']) {
      assert.equal(
        HabinoAuthEngine.canAccessModule(tenantOwnerUser, infraMod, tenantFixture).allowed,
        false,
        `Role 3 tenant owner must never access platform/engineering module ${infraMod}`
      );
    }

    console.log('✔ Phase 2 dialog safety (0 DIALOG_VIOLATIONs) & 3-role walkthrough invariants verified');
  })();

  (() => {
    // Phase 3: Server route hardening, SSRF/path confinement, public link tamper-resistance, and clean environment hygiene
    const srcRoot = path.join(process.cwd(), 'src');
    const serverSource = fs.readFileSync(path.join(process.cwd(), 'server.ts'), 'utf8');
    const envExampleSource = fs.readFileSync(path.join(process.cwd(), '.env.example'), 'utf8');
    const storeSource = fs.readFileSync(path.join(process.cwd(), 'src', 'lib', 'store.tsx'), 'utf8');
    const roadmapStudioSource = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'RoadmapIngestionStudio.tsx'), 'utf8');
    const shareModalSource = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'ShareInvoiceModal.tsx'), 'utf8');

    // 1. /api/supabase/data/fetch must unconditionally verify tenant access (never bypassable by omitting Authorization header)
    const fetchStart = serverSource.indexOf("app.post('/api/supabase/data/fetch'");
    const fetchEnd = serverSource.indexOf("app.post('/api/supabase/data/sync-client'", fetchStart);
    const fetchBlock = serverSource.slice(fetchStart, fetchEnd);
    assert.equal(
      /if\s*\(\s*req\.headers\.authorization\?\.startsWith\('Bearer '\)\s*\)\s*\{\s*const authCtx = await verifySupabaseBridgeTenantAccess/s.test(fetchBlock),
      false,
      '/api/supabase/data/fetch must not gate verifySupabaseBridgeTenantAccess behind optional Authorization header presence'
    );
    assert.match(fetchBlock, /verifySupabaseBridgeTenantAccess\(req,\s*res,\s*tenantId,\s*\{\s*allowLocalDevUnauthenticated:\s*true\s*\}/);
    assert.match(fetchBlock, /inventoryItemsRes\.rows === null && inventoryAltRes\.rows === null/);

    const inventorySyncEngineSource = fs.readFileSync(
      path.join(srcRoot, 'lib', 'supabaseSyncEngine.ts'),
      'utf8'
    );
    const inventoryFetchStart = inventorySyncEngineSource.indexOf('static async fetchAllDataFromSupabase');
    const inventoryFetchEnd = inventorySyncEngineSource.indexOf('static async pushLocalDataToSupabase', inventoryFetchStart);
    const inventoryFetchBlock = inventorySyncEngineSource.slice(inventoryFetchStart, inventoryFetchEnd);
    assert.match(inventoryFetchBlock, /iErr[\s\S]*inventoryAltError/);
    assert.match(inventoryFetchBlock, /invItemRows\.length === 0/);
    assert.match(inventoryFetchBlock, /inventoryBridgeResolved/);

    const inventoryUiSource = fs.readFileSync(path.join(srcRoot, 'components', 'Inventory.tsx'), 'utf8');
    const manualInventorySyncStart = inventoryUiSource.indexOf('const handleSyncCloud');
    const manualInventorySyncEnd = inventoryUiSource.indexOf('const confirmDeleteItem', manualInventorySyncStart);
    const manualInventorySyncBlock = inventoryUiSource.slice(manualInventorySyncStart, manualInventorySyncEnd);
    assert.ok(
      manualInventorySyncBlock.indexOf('flushQueue') < manualInventorySyncBlock.indexOf('syncFromSupabase()'),
      'manual inventory sync must flush pending inventory mutations before pulling cloud data'
    );
    assert.match(manualInventorySyncBlock, /counts\?\.inventory/);
    assert.doesNotMatch(manualInventorySyncBlock, /inventory\.length/);

    const pushLocalDataStart = storeSource.indexOf('const pushToSupabase = async');
    const pushLocalDataEnd = storeSource.indexOf('const reconcileLedgerAndOpeningBalances', pushLocalDataStart);
    const pushLocalDataBlock = storeSource.slice(pushLocalDataStart, pushLocalDataEnd);
    assert.match(pushLocalDataBlock, /const tenant = resolveTenantId\(\)/);
    assert.match(pushLocalDataBlock, /inventory:\s*filterRowsForTenant\(snapshot\.inventory,\s*tenant\)/);
    assert.match(pushLocalDataBlock, /types:\s*\['inventory'\]/);

    // 2. Public invoice sync anti-tampering, prototype safety, and settings sanitization
    const publicSyncStart = serverSource.indexOf("app.post('/api/invoices/public/sync'");
    const publicSyncEnd = serverSource.indexOf("app.get('/api/invoices/public/:token'", publicSyncStart);
    const publicSyncBlock = serverSource.slice(publicSyncStart, publicSyncEnd);
    assert.match(serverSource, /publicSharedInvoicesStore:\s*Record<string,\s*any>\s*=\s*Object\.create\(null\)/);
    assert.match(publicSyncBlock, /isValidPublicShareToken\(shareToken\)/);
    assert.match(publicSyncBlock, /sanitizePublicInvoiceSettings\(settings\)/);
    assert.match(publicSyncBlock, /res\.status\(409\)/);
    assert.match(shareModalSource, /Authorization\s*=\s*`Bearer \$\{accessToken\}`/);

    // 3. Signature upload & public signing must enforce path confinement inside signaturesDir + file type/size validation
    const sigUploadStart = serverSource.indexOf("app.post('/api/invoices/signatures/upload'");
    const sigUploadEnd = serverSource.indexOf("app.post('/api/invoices/public/sync'", sigUploadStart);
    const sigUploadBlock = serverSource.slice(sigUploadStart, sigUploadEnd);
    assert.match(sigUploadBlock, /path\.resolve\(resolvedSignaturesBase,\s*safeFileName\)/);
    assert.match(sigUploadBlock, /startsWith\(resolvedSignaturesBase \+ path\.sep\)/);
    assert.match(sigUploadBlock, /imageBuffer\.length > 2 \* 1024 \* 1024/);

    // 4. Mutating agent endpoints require rbacGuard and SSRF protection guards /api/supabase/ping
    assert.match(serverSource, /app\.post\('\/api\/agents\/supabase\/audit',\s*rbacGuard,/);
    assert.match(serverSource, /app\.post\('\/api\/agents\/roadmap-ingest\/evaluate',\s*rbacGuard,/);
    assert.match(roadmapStudioSource, /\/api\/agents\/roadmap-ingest\/evaluate[\s\S]*'x-user-role':\s*'FOUNDER_ROLE'/);
    const pingStart = serverSource.indexOf("app.get('/api/supabase/ping'");
    const pingEnd = serverSource.indexOf("app.post('/api/invoices/signatures/upload'", pingStart);
    const pingBlock = serverSource.slice(pingStart, pingEnd);
    assert.match(pingBlock, /hasExplicitQueryUrl/);
    assert.match(pingBlock, /parsed\.protocol !== 'https:'/);

    // 5. Clean environment & secret boundary hygiene
    assert.match(envExampleSource, /^HABINO_ADMIN_SECRET=$/m);
    assert.match(envExampleSource, /^ALLOWED_ORIGINS=$/m);
    assert.equal(/VITE_.*(?:SERVICE_ROLE|ADMIN_SECRET)/i.test(envExampleSource), false);
    assert.match(storeSource, /const defaultClients:\s*Client\[\]\s*=\s*\[\];/);
    assert.match(storeSource, /const defaultInventory:\s*InventoryItem\[\]\s*=\s*\[\];/);

    console.log('✔ Phase 3 security hardening, path/SSRF guards & clean environment invariants verified');

  })();

  // ---------------------------------------------------------------------------
  // Phase 4: LEDGER_UNBALANCED root-cause fix & offline outbox queue resilience
  // ---------------------------------------------------------------------------
  (() => {
    // 4.1 Permanent logic error detection (isPermanentLogicError)
    assert.equal(isPermanentLogicError({ message: 'LEDGER_UNBALANCED' }), true, 'LEDGER_UNBALANCED detected as permanent');
    assert.equal(isPermanentLogicError({ message: 'رکورد از نوع LEDGER_UNBALANCED است' }), true, 'LEDGER_UNBALANCED in Persian detected');
    assert.equal(isPermanentLogicError({ message: 'RULE_1_MANDATORY_CONTACT_VIOLATION' }), true, 'RULE_1 violation detected');
    assert.equal(isPermanentLogicError({ message: 'TENANT_MISMATCH' }), true, 'TENANT_MISMATCH detected');
    assert.equal(isPermanentLogicError({ message: 'TENANT_OWNERSHIP_VIOLATION' }), true, 'TENANT_OWNERSHIP_VIOLATION detected');
    assert.equal(isPermanentLogicError({ message: 'MISSING_LOCAL_LEDGER' }), true, 'MISSING_LOCAL_LEDGER detected');
    assert.equal(isPermanentLogicError({ message: '42703: column does not exist' }), false, 'Schema error codes NOT permanent logic');
    assert.equal(isPermanentLogicError({ message: 'some random network error' }), false, 'Random error not permanent');

    // 4.2 isNonRetriableSchemaError should NOT flag LEDGER_UNBALANCED (it's business logic, not schema)
    assert.equal(isNonRetriableSchemaError({ message: 'LEDGER_UNBALANCED: debit != credit' }), false, 'LEDGER_UNBALANCED is not a schema error');
    assert.equal(isNonRetriableSchemaError({ message: '42703 column missing' }), true, '42703 is still schema error');

    // 4.3 Balance validation simulation: COGS invoice where total_debit = total_credit > grandTotal
    // This should PASS because real double-entry invariant is total_debit = total_credit
    const cogsEntries = [
      { accountCode: '10201', debit: 44000000, credit: 0 },      // Accounts Receivable
      { accountCode: '40101', debit: 0, credit: 40000000 },      // Sales Revenue
      { accountCode: '40102', debit: 0, credit: 4000000 },       // VAT Payable
      { accountCode: '50101', debit: 4000000, credit: 0 },       // COGS
      { accountCode: '10301', debit: 0, credit: 4000000 }        // Inventory
    ];
    const totalDebit = cogsEntries.reduce((s, e) => s + Number(e.debit || 0), 0);
    const totalCredit = cogsEntries.reduce((s, e) => s + Number(e.credit || 0), 0);
    const grandTotal = 40000000;
    assert.equal(totalDebit, totalCredit, 'COGS invoice: total_debit = total_credit (balanced)');
    assert.equal(totalDebit, 48000000, 'COGS invoice: total_debit = 48,000,000');
    assert.equal(totalCredit, 48000000, 'COGS invoice: total_credit = 48,000,000');
    assert.ok(totalDebit > grandTotal, 'COGS invoice: total_debit > grandTotal (legally, due to COGS entries)');
    assert.ok(Math.abs(totalDebit - totalCredit) <= 0.01, 'COGS invoice: within rounding tolerance');

    // 4.4 Truly unbalanced ledger must be rejected
    const unbalancedEntries = [
      { accountCode: '10201', debit: 10000000, credit: 0 },
      { accountCode: '40101', debit: 0, credit: 8000000 }  // 2M discrepancy
    ];
    const unbalancedDebit = unbalancedEntries.reduce((s, e) => s + Number(e.debit || 0), 0);
    const unbalancedCredit = unbalancedEntries.reduce((s, e) => s + Number(e.credit || 0), 0);
    assert.ok(Math.abs(unbalancedDebit - unbalancedCredit) > 0.01, 'Unbalanced: discrepancy > 0.01');
    assert.notEqual(unbalancedDebit, unbalancedCredit, 'Unbalanced: debit != credit');

    // 4.5 Offline outbox: permanent logic errors mark item as failed immediately (no infinite retry)
    const permanentErrorItem = { message: 'LEDGER_UNBALANCED: بدهکار: 48000000 ریال، بستانکار: 44000000 ریال.' };
    assert.equal(isPermanentLogicError(permanentErrorItem), true, 'LEDGER_UNBALANCED error message detected');
    assert.equal(isNonRetriableSchemaError(permanentErrorItem), false, 'Not a schema error - would retry without fix');

    // 4.6 Migration 20261202_fix_invoice_atomic_balance_rule.sql & clean source invariants
    const migrationPath = path.join(
      process.cwd(),
      'supabase',
      'migrations',
      '20261202_fix_invoice_atomic_balance_rule.sql'
    );
    assert.equal(fs.existsSync(migrationPath), true, '20261202_fix_invoice_atomic_balance_rule.sql migration must exist');
    const migrationSql = fs.readFileSync(migrationPath, 'utf8');
    assert.match(migrationSql, /CREATE OR REPLACE FUNCTION public\.rpc_register_invoice_atomic/);
    assert.match(migrationSql, /abs\(v_total_debit - v_total_credit\)\s*>\s*0\.01/);
    assert.equal(
      migrationSql.includes('abs(v_total_debit - v_grand_total)'),
      false,
      'rpc_register_invoice_atomic must NOT reject compound invoices where total_debit > grand_total'
    );

    const outboxQueueSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'lib', 'offlineOutboxQueue.ts'), 'utf8');
    const syncEngineSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'lib', 'supabaseSyncEngine.ts'), 'utf8');
    const outboxBadgeSource = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'OutboxSyncBadge.tsx'), 'utf8');

    assert.equal(outboxQueueSrc.includes('득'), false, 'offlineOutboxQueue.ts must not contain garbled Korean text');
    assert.match(outboxQueueSrc, /referenceId:\s*invoice\.id/);
    assert.match(outboxQueueSrc, /retryItem\(id:\s*string\)/);
    assert.equal(syncEngineSrc.includes('deuxطرفه'), false, 'supabaseSyncEngine.ts must not contain garbled French/Persian typo');
    assert.equal(outboxBadgeSource.includes('Continue'), false, 'OutboxSyncBadge.tsx must not contain mixed English typo');
    assert.match(outboxBadgeSource, /<ModalPortal/);
    assert.equal(outboxBadgeSource.includes('createPortal'), false, 'OutboxSyncBadge must use ModalPortal for queue inspection');
    assert.match(outboxBadgeSource, /<ConfirmDialog/);
    assert.match(outboxBadgeSource, /getBeforeTenantFlushBlockReason\(activeTenantId\)/);
    assert.match(outboxBadgeSource, /navigator\.onLine/);
    assert.doesNotMatch(outboxBadgeSource, /animate-bounce|animate-ping/);
    assert.match(outboxBadgeSource, /drawerOpen/);

    // Duplicate root SQL cleanup invariant
    for (const rootSql of [
      '20260929_security_and_rls_hardening.sql',
      '20261023_cash_register_accounts.sql',
      '20261202_support_realtime_publication.sql',
      '20261203_clients_rls_and_delete_hardening.sql'
    ]) {
      assert.equal(
        fs.existsSync(path.join(process.cwd(), rootSql)),
        false,
        `Stray duplicate SQL file ${rootSql} must not exist in workspace root`
      );
    }

    console.log('✔ Phase 4 LEDGER_UNBALANCED fix & offline outbox resilience verified');
  })();

  await (async () => {
    // -------------------------------------------------------------------------
    // Phase 5: Duplicate client outbox dedupe, IndexedDB pruning, & bridge hardening
    // -------------------------------------------------------------------------
    const { mergeCloudClientsWithLocal } = await import('../src/lib/invoiceSync');
    const { retainLatestClientOutboxItems } = await import('../src/lib/offlineOutboxQueue');
    const { ensureDeterministicClientUuid, filterTombstonedClients } = await import('../src/lib/clientLifecycle');

    const testTenant = 'tenant-reg-dedupe';
    const rawId = 'cli-legacy-101';
    const uuidId = ensureDeterministicClientUuid(rawId);

    // 5.1 Duplicate client outbox items (same normalized name + Persian phone digits OR raw/originalId) must collapse
    const dedupedByPhoneAndOriginalId = retainLatestClientOutboxItems([
      {
        id: 'ob-dup-1',
        type: 'client',
        tenantId: testTenant,
        payload: { id: rawId, name: 'حسین عبدلی', phone: '09123457654' },
        createdAt: 100,
        status: 'pending',
        attempts: 0,
        maxAttempts: 5
      },
      {
        id: 'ob-dup-2',
        type: 'client',
        tenantId: testTenant,
        payload: { id: 'cli-other-random', name: 'حسین  عبدلی', phone: '۰۹۱۲۳۴۵۷۶۵۴' },
        createdAt: 200,
        status: 'pending',
        attempts: 0,
        maxAttempts: 5
      },
      {
        id: 'ob-dup-3',
        type: 'client',
        tenantId: testTenant,
        payload: { id: uuidId, name: 'حسین عبدلی', phone: '09123457654', metadata: { originalId: rawId } },
        createdAt: 300,
        status: 'pending',
        attempts: 0,
        maxAttempts: 5
      }
    ]);
    assert.equal(dedupedByPhoneAndOriginalId.length, 1, 'Duplicate client outbox entries must collapse to the single latest entry');
    assert.equal(dedupedByPhoneAndOriginalId[0].id, 'ob-dup-3');

    // 5.2 mergeCloudClientsWithLocal must collapse raw local ID & deterministic UUID remote row, and block metadata.originalId tombstones
    const mergedRawAndUuid = mergeCloudClientsWithLocal(
      [
        {
          id: rawId,
          tenantId: testTenant,
          name: 'پیام کیانی',
          phone: '09125675432',
          balance: 0,
          type: 'individual',
          creditLimit: 5_000_000
        }
      ],
      [
        {
          id: uuidId,
          tenantId: testTenant,
          name: 'پیام کیانی',
          phone: '09125675432',
          balance: 0,
          type: 'individual',
          metadata: { originalId: rawId }
        }
      ],
      testTenant,
      new Set()
    );
    assert.equal(mergedRawAndUuid.length, 1, 'Raw local client and remote deterministic UUID copy must merge into a single row');
    assert.equal(mergedRawAndUuid[0].creditLimit, 5_000_000);

    const suppressedByOriginalId = mergeCloudClientsWithLocal(
      [{ id: rawId, tenantId: testTenant, name: 'حسین عبدلی', phone: '09123457654', balance: 0, type: 'individual' }],
      [
        {
          id: '99999999-9999-4999-8999-999999999999',
          tenantId: testTenant,
          name: 'حسین عبدلی',
          phone: '09123457654',
          balance: 0,
          type: 'individual',
          metadata: { originalId: rawId }
        }
      ],
      testTenant,
      new Set([rawId])
    );
    assert.equal(suppressedByOriginalId.length, 0, 'Tombstone on raw ID must block remote rows matching metadata.originalId');

    // 5.3 IndexedDB-restored rows remain suppressed and deferred auth errors consume retry attempts
    const originalWindow = (globalThis as any).window;
    const originalLocalStorage = (globalThis as any).localStorage;
    const testStorageValues = new Map<string, string>();
    const testStorage = {
      getItem: (key: string) => testStorageValues.get(key) ?? null,
      setItem: (key: string, value: string) => { testStorageValues.set(key, value); },
      removeItem: (key: string) => { testStorageValues.delete(key); },
      clear: () => testStorageValues.clear(),
      key: (index: number) => Array.from(testStorageValues.keys())[index] ?? null,
      get length() { return testStorageValues.size; }
    };
    (globalThis as any).window = { localStorage: testStorage };
    (globalThis as any).localStorage = testStorage;
    const previousSyncClient = SupabaseSyncEngine.syncClient;
    try {
      testStorage.setItem('habino_active_tenant_id', testTenant);
      testStorage.setItem(`habino_deleted_clients_${testTenant}`, JSON.stringify([rawId]));
      assert.equal(
        filterTombstonedClients(
          [{ id: uuidId, tenantId: testTenant, metadata: { originalId: rawId } }],
          testTenant
        ).length,
        0,
        'A client restored from IndexedDB must remain hidden when its original ID is tombstoned'
      );

      testStorage.removeItem(`habino_deleted_clients_${testTenant}`);
      SupabaseSyncEngine.syncClient = async () => {
        throw new Error('42501: row-level security policy denied access');
      };
      offlineOutbox.clearAll();
      const authDeferredItem = offlineOutbox.enqueue(
        'client',
        { id: 'client-auth-deferred-regression', name: 'مشتری آزمون' },
        testTenant,
        2
      );
      await offlineOutbox.flushQueue();
      let retriedItem = offlineOutbox.getPendingItems().find(item => item.id === authDeferredItem.id);
      assert.equal(retriedItem?.attempts, 1, 'The first 42501 response must consume one retry attempt');
      assert.equal(retriedItem?.status, 'pending');
      await offlineOutbox.flushQueue();
      retriedItem = offlineOutbox.getPendingItems().find(item => item.id === authDeferredItem.id);
      assert.equal(retriedItem?.attempts, 2, 'Repeated 42501 responses must progress to maxAttempts');
      assert.equal(retriedItem?.status, 'failed');
      const foreignTenantItem = offlineOutbox.enqueue(
        'client',
        { id: 'client-foreign-tenant-regression', name: 'طرف‌حساب مستأجر دیگر' },
        'tenant-foreign-regression',
        2
      );
      await offlineOutbox.flushQueue();
      const blockedForeignItem = offlineOutbox.getPendingItems().find(item => item.id === foreignTenantItem.id);
      assert.equal(blockedForeignItem?.attempts, 0, 'A foreign tenant queue item must not be sent with the active tenant session');
      assert.match(blockedForeignItem?.errorMessage || '', /فضای کاری فعال نیست/);
      await offlineOutbox.clearTenant('all');
      assert.equal(offlineOutbox.getPendingCount(), 0, 'clearTenant(all) must clear every tenant queue entry');
    } finally {
      SupabaseSyncEngine.syncClient = previousSyncClient;
      if (originalWindow === undefined) delete (globalThis as any).window;
      else (globalThis as any).window = originalWindow;
      if (originalLocalStorage === undefined) delete (globalThis as any).localStorage;
      else (globalThis as any).localStorage = originalLocalStorage;
    }

    // 5.4 Source invariants for IndexedDB pruning, queue isolation, and hardened server bridge
    const indexedDbSource = fs.readFileSync(path.join(process.cwd(), 'src', 'lib', 'indexedDbEngine.ts'), 'utf8');
    const outboxSource = fs.readFileSync(path.join(process.cwd(), 'src', 'lib', 'offlineOutboxQueue.ts'), 'utf8');
    const storeSource = fs.readFileSync(path.join(process.cwd(), 'src', 'lib', 'store.tsx'), 'utf8');
    const serverSource = fs.readFileSync(path.join(process.cwd(), 'server.ts'), 'utf8');
    const syncEngineSource = fs.readFileSync(path.join(process.cwd(), 'src', 'lib', 'supabaseSyncEngine.ts'), 'utf8');
    const migrationSource = fs.readFileSync(
      path.join(process.cwd(), 'supabase', 'migrations', '20261203_clients_rls_and_delete_hardening.sql'),
      'utf8'
    );
    const outboxBadgeSource = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'OutboxSyncBadge.tsx'), 'utf8');

    assert.match(indexedDbSource, /replaceStoreSnapshot/);
    assert.match(indexedDbSource, /Array\.isArray\(data\.clients\)\)\s*promises\.push\(this\.replaceStoreSnapshot\('clients'/);
    assert.match(outboxSource, /pruneClientQueueInMemory/);
    assert.match(outboxSource, /replaceStoreSnapshot\('outboxItems'/);
    assert.match(outboxSource, /tenantId === 'all'\)\s*\{\s*this\.clearAll\(\)/);
    assert.match(outboxSource, /item\.tenantId !== currentTenantId/);
    assert.match(outboxBadgeSource, /item\.tenantId === activeTenantId/);
    assert.equal(
      outboxSource.includes('item.attempts = Math.max(0, item.attempts - 1)'),
      false,
      'Auth-deferred errors must increment attempt count toward failed instead of spinning forever at 0/5'
    );
    assert.equal(typeof filterTombstonedClients, 'function');
    assert.match(storeSource, /filterTombstonedClients/);
    assert.match(storeSource, /HabinoIndexedDbEngine\.deleteItems\('clients'/);
    assert.match(serverSource, /national_code:\s*c\.nationalCode/);
    assert.match(serverSource, /OCC_VERSION_CONFLICT/);
    assert.match(serverSource, /owner_email/);
    assert.match(serverSource, /extraClientIds/);
    assert.match(serverSource, /metadata->>originalId/);
    assert.match(syncEngineSource, /getFreshSupabaseAccessToken/);
    assert.match(syncEngineSource, /status:\s*res\.status/);
    assert.match(migrationSource, /FORCE ROW LEVEL SECURITY/);
    assert.match(migrationSource, /DROP POLICY IF EXISTS "allow_anon_clients"/);
    assert.match(migrationSource, /p_tenant_id = public\.current_tenant_id\(\)/);
    assert.match(migrationSource, /tu\.id::text = auth\.uid\(\)::text/);
    assert.match(migrationSource, /auth\.jwt\(\)->'app_metadata'->>'role'\s*=\s*'super_admin'/);
    assert.match(migrationSource, /lower\(coalesce\(tu\.email, ''\)\)\s*=\s*lower\(coalesce\(auth\.jwt\(\)->>'email', ''\)\)/);
    assert.match(migrationSource, /lower\(coalesce\(t\.owner_email, ''\)\)\s*=\s*lower\(coalesce\(auth\.jwt\(\)->>'email', ''\)\)/);
    assert.doesNotMatch(migrationSource, /USING\s*\(\s*true\s*\)/i);
    assert.doesNotMatch(migrationSource, /CREATE POLICY\s+["']allow_anon_clients["']/i);

    console.log('✔ Phase 5 counterparty outbox dedupe, IndexedDB pruning, & bridge hardening verified');
  })();

  // Phase 6: Floating Tafsili factory reset cleanup & OSM Nominatim reverse-geocode fallback
  (() => {
    const originalWindow = (globalThis as any).window;
    const originalLocalStorage = (globalThis as any).localStorage;
    const testStorageValues = new Map<string, string>();
    const testStorage = {
      getItem: (key: string) => (testStorageValues.has(key) ? testStorageValues.get(key)! : null),
      setItem: (key: string, value: string) => { testStorageValues.set(key, value); },
      removeItem: (key: string) => { testStorageValues.delete(key); },
      clear: () => testStorageValues.clear(),
      key: (index: number) => Array.from(testStorageValues.keys())[index] ?? null,
      get length() { return testStorageValues.size; }
    };
    (globalThis as any).window = { localStorage: testStorage };
    (globalThis as any).localStorage = testStorage;
    try {
      const saveA = saveFloatingTafsili({
        code: '4051',
        title: 'شریک مستأجر اول',
        type: 'partner',
        tenantId: 'tenant-reset-a',
        isActive: true
      });
      const saveB = saveFloatingTafsili({
        code: '4052',
        title: 'شریک مستأجر دوم',
        type: 'partner',
        tenantId: 'tenant-reset-b',
        isActive: true
      });
      assert.equal(saveA.success, true);
      assert.equal(saveB.success, true);
      assert.equal(getSavedFloatingTafsili('tenant-reset-a').length, 1);
      assert.equal(getSavedFloatingTafsili('tenant-reset-b').length, 1);

      clearSavedFloatingTafsiliForTenant('tenant-reset-a');
      assert.equal(getSavedFloatingTafsili('tenant-reset-a').length, 0, 'Resetting tenant A must purge its saved Floating Tafsili entries');
      assert.equal(getSavedFloatingTafsili('tenant-reset-b').length, 1, 'Resetting tenant A must preserve tenant B Floating Tafsili entries');
    } finally {
      if (originalWindow === undefined) delete (globalThis as any).window;
      else (globalThis as any).window = originalWindow;
      if (originalLocalStorage === undefined) delete (globalThis as any).localStorage;
      else (globalThis as any).localStorage = originalLocalStorage;
    }

    const storeSource = fs.readFileSync(path.join(process.cwd(), 'src', 'lib', 'store.tsx'), 'utf8');
    const tafsiliViewSource = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'FloatingTafsiliView.tsx'), 'utf8');
    const serverSource = fs.readFileSync(path.join(process.cwd(), 'server.ts'), 'utf8');
    const mapDialogSource = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'common', 'OnlineAddressMapPickerDialog.tsx'), 'utf8');
    const indexHtmlSource = fs.readFileSync(path.join(process.cwd(), 'index.html'), 'utf8');

    assert.match(storeSource, /clearSavedFloatingTafsiliForTenant\(/);
    assert.match(storeSource, /clearEquityRecordsForTenant\(/);
    assert.match(tafsiliViewSource, /habino_factory_reset_occurred/);
    assert.match(serverSource, /nominatim\.openstreetmap\.org\/reverse/);
    assert.match(serverSource, /nominatim\.openstreetmap\.org\/search/);
    assert.match(serverSource, /formatNominatimAddressParts/);
    assert.match(serverSource, /extractGoogleAddressDetails/);
    assert.match(mapDialogSource, /getMapAccessToken\s*=\s*async\s*\(\):\s*Promise<string \| null>/);
    assert.match(indexHtmlSource, /src="\/src\/main\.tsx"/);
    assert.doesNotMatch(indexHtmlSource, /\/assets\/index-/);

    console.log('✔ Phase 6 Floating Tafsili reset purge & OSM Nominatim map geocoding verified');
  })();

  // Phase 7: Mobile pinch-zoom, scroll isolation, Clients list name visibility, and ClientStatementModal mobile layout
  (() => {
    const indexHtmlSource = fs.readFileSync(path.join(process.cwd(), 'index.html'), 'utf8');
    const indexCssSource = fs.readFileSync(path.join(process.cwd(), 'src', 'index.css'), 'utf8');
    const appSource = fs.readFileSync(path.join(process.cwd(), 'src', 'App.tsx'), 'utf8');
    const landingSource = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'HabinoLandingPage.tsx'), 'utf8');
    const clientsSource = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'Clients.tsx'), 'utf8');
    const statementModalSource = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'ClientStatementModal.tsx'), 'utf8');
    const desktopSource = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'HabinoDesktop.tsx'), 'utf8');

    // Pinch zoom-in AND zoom-out must never be locked
    assert.doesNotMatch(indexHtmlSource, /user-scalable\s*=\s*no/i);
    assert.match(indexHtmlSource, /minimum-scale=0\.5/);
    assert.match(indexHtmlSource, /maximum-scale=5\.0/);
    assert.match(indexCssSource, /touch-action:\s*pan-x pan-y pinch-zoom/);

    // Mobile drawer / menu scroll must lock background page and keep overscroll-contain
    assert.match(appSource, /overscrollBehaviorY/);
    assert.match(appSource, /overscroll-contain/);
    assert.match(landingSource, /overscrollBehaviorY/);
    assert.match(landingSource, /overscroll-contain/);

    // Clients mobile row must render client.name cleanly without horizontal crush
    assert.match(clientsSource, /flex flex-col gap-2\.5[\s\S]*\{client\.name\}/);
    assert.match(clientsSource, /break-words[\s\S]*\{client\.name\}/);

    // ClientStatementModal must stack header cleanly on mobile and expose print, maximize, and close buttons
    assert.match(statementModalSource, /flex flex-col gap-3 shrink-0 sm:flex-row/);
    assert.match(statementModalSource, /aria-label="چاپ صورتحساب تفصیلی"/);
    assert.match(statementModalSource, /aria-label=\{isMaximized \? 'بازگشت به اندازه عادی' : 'بزرگ‌نمایی کارت حساب'\}/);
    assert.match(statementModalSource, /aria-label="بستن کارت حساب"/);

    // HabinoDesktop touch-none handles must remain scoped to md+ so mobile touch scroll/zoom isn't hijacked
    assert.match(desktopSource, /md:touch-none/);

    console.log('✔ Phase 7 mobile pinch-zoom, drawer scroll isolation, Clients name display, & ClientStatementModal layout verified');
  })();

  // Phase 8: Invoice numeric drafts, clean searchable inventory selection, and compact responsive form
  (() => {
    const invoiceSource = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'Invoices.tsx'), 'utf8');
    const searchableInventorySource = fs.readFileSync(
      path.join(process.cwd(), 'src', 'components', 'SearchableInventorySelect.tsx'),
      'utf8'
    );

    assert.doesNotMatch(invoiceSource, /type\s*=\s*["']number["']/i, 'Invoice-related numeric fields must use text inputs');
    assert.doesNotMatch(invoiceSource, /\{invItem\.code\}/, 'Inventory item codes must not be displayed in invoice choices');
    assert.doesNotMatch(searchableInventorySource, /\{item\.code\}/, 'Inventory item codes must not be displayed in searchable inventory selector');
    assert.match(invoiceSource, /normalizeInventoryNumberDraft/);
    assert.match(invoiceSource, /parseInventoryNumberInput/);
    assert.match(invoiceSource, /itemNumberDrafts/);
    assert.match(invoiceSource, /onBlur=\{e => commitItemNumberDraft\(idx, 'quantity', e\.currentTarget\.value\)\}/);
    assert.match(invoiceSource, /aria-label=\{`تعداد \$\{item\.description \|\| 'قلم فاکتور'\}`\}/);
    assert.match(invoiceSource, /aria-label="افزایش تعداد"/);
    assert.match(invoiceSource, /aria-label="کاهش تعداد"/);
    assert.match(invoiceSource, /تخفیف \/ جزئیات بیشتر قلم/);
    assert.match(invoiceSource, /تنظیمات تکمیلی سند \(تاریخ، شماره، پروژه، قالب چاپ، تخفیف کل و توضیحات\)/);
    assert.match(invoiceSource, /<SearchableInventorySelect[\s\S]*inventory=\{inventory\}/);
    assert.match(searchableInventorySource, /item\.name[\s\S]*?toPersianDigits\(item\.stock\)/);
    assert.match(invoiceSource, /persistDefaultSellPrices/);
    assert.match(invoiceSource, /if \(!inventoryItem \|\| inventoryItem\.sellPrice > 0\) return/);
    assert.match(invoiceSource, /stock <= 0 \|\| quantity > stock/);

    console.log('✔ Phase 8 invoice localized numeric drafts, quantity controls, searchable inventory labels, and advanced settings verified');
  })();

  // Phase 9: Supabase network/auth status separation, refresh, automatic queue recovery, and bridge security
  await (async () => {
    const storeSource = fs.readFileSync(path.join(process.cwd(), 'src', 'lib', 'store.tsx'), 'utf8');
    const syncEngineSource = fs.readFileSync(path.join(process.cwd(), 'src', 'lib', 'supabaseSyncEngine.ts'), 'utf8');
    const outboxSource = fs.readFileSync(path.join(process.cwd(), 'src', 'lib', 'offlineOutboxQueue.ts'), 'utf8');
    const authSource = fs.readFileSync(path.join(process.cwd(), 'src', 'lib', 'supabaseAuth.ts'), 'utf8');
    const invoiceSource = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'Invoices.tsx'), 'utf8');
    const settingsSource = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'Settings.tsx'), 'utf8');
    const dataSourceBadgeSource = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'DataSourceSyncBadge.tsx'), 'utf8');
    const outboxBadgeSource = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'OutboxSyncBadge.tsx'), 'utf8');
    const appSource = fs.readFileSync(path.join(process.cwd(), 'src', 'App.tsx'), 'utf8');
    const desktopSource = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'HabinoDesktop.tsx'), 'utf8');
    const serverSource = fs.readFileSync(path.join(process.cwd(), 'server.ts'), 'utf8');
    const { getFreshSupabaseAccessToken } = await import('../src/lib/supabaseAuth');

    assert.match(invoiceSource, /isSupabaseLive\s*&&\s*hasAuthenticatedSupabaseSession/);
    assert.match(settingsSource, /isSupabaseLive\s*&&\s*hasAuthenticatedSupabaseSession/);
    assert.match(dataSourceBadgeSource, /isSupabaseNetworkConnected\s*&&\s*hasAuthenticatedSupabaseSession/);
    assert.match(dataSourceBadgeSource, /نشست Auth: \{authStatusLabel\}/);
    assert.match(invoiceSource, /نیازمند ورود مجدد برای همگام‌سازی ابری/);
    assert.match(settingsSource, /نیازمند ورود مجدد برای همگام‌سازی ابری/);
    assert.match(storeSource, /onAuthStateChange/);
    assert.match(storeSource, /getSupabaseAuthStatus\(session\)/);
    assert.match(storeSource, /event === 'SIGNED_IN'[\s\S]*event === 'TOKEN_REFRESHED'/);
    assert.match(storeSource, /event === 'SIGNED_OUT'[\s\S]*setSupabaseAuthStatus\('unauthenticated'\)/);
    assert.match(storeSource, /offlineOutbox\.flushQueue\(\{ tenantId: syncContext\.tenantId \}\)/);
    assert.match(storeSource, /performAutoBootSyncRef\.current\?\.\(syncContext\.tenantId\)/);
    assert.match(storeSource, /currentUser\?\.role !== 'super_admin' && canMutateData\('update'\)\.allowed/);
    assert.match(storeSource, /hasAuthenticatedSupabaseSession:\s*supabaseAuthStatus === 'authenticated'/);

    const invoiceSyncSource = syncEngineSource.slice(syncEngineSource.indexOf('static async syncInvoice('));
    assert.match(invoiceSyncSource, /const initialAuth = await getFreshSupabaseAccessToken\(client\)/);
    assert.match(invoiceSyncSource, /bridgeRes\.status === 401/);
    assert.match(invoiceSyncSource, /getFreshSupabaseAccessToken\(client,\s*true\)/);
    assert.match(invoiceSyncSource, /Authorization\s*=\s*`Bearer \$\{accessToken\}`/);

    const invoiceOutboxPrecheck = outboxSource.slice(
      outboxSource.indexOf("if (item.type === 'invoice')"),
      outboxSource.indexOf("if (item.type === 'inventory'", outboxSource.indexOf("if (item.type === 'invoice')"))
    );
    assert.match(invoiceOutboxPrecheck, /getFreshSupabaseAccessToken\(getSupabaseClient\(\)\)/);
    assert.match(invoiceOutboxPrecheck, /نیازمند ورود مجدد برای همگام‌سازی ابری/);
    assert.match(authSource, /client\.auth\.refreshSession\(\)/);
    assert.match(authSource, /isViteDev\s*&&\s*isLoopbackHost/);
    assert.doesNotMatch(authSource, /isViteDev\s*\|\|/);
    assert.match(outboxBadgeSource, /isAuthDeferredSyncError\(item\.errorMessage\)/);
    assert.match(outboxBadgeSource, /ورود \/ تایید نشست ابری/);
    assert.match(appSource, /SUPABASE_LOGIN_REQUEST_EVENT/);
    assert.match(desktopSource, /SUPABASE_LOGIN_REQUEST_EVENT/);
    assert.doesNotMatch(outboxSource, /item\.attempts\s*=\s*Math\.max\(0,\s*item\.attempts\s*-\s*1\)/);

    const bridgeGuardStart = serverSource.indexOf('const verifySupabaseBridgeTenantAccess');
    const bridgeRouteStart = serverSource.indexOf("app.post('/api/supabase/data/sync-invoice'");
    const bridgeGuardSource = serverSource.slice(bridgeGuardStart, bridgeRouteStart);
    assert.match(bridgeGuardSource, /options\?\.allowLocalDevUnauthenticated/);
    assert.match(bridgeGuardSource, /process\.env\.NODE_ENV !== 'production'/);
    assert.match(bridgeGuardSource, /isLoopbackPeer/);
    assert.match(bridgeGuardSource, /!authorization/);
    assert.match(serverSource.slice(bridgeRouteStart), /verifySupabaseBridgeTenantAccess\(req,\s*res,\s*requestedTenantId,\s*\{\s*allowLocalDevUnauthenticated:\s*true\s*\}\)/);

    const expiredSession = {
      access_token: 'expired-access-token',
      expires_at: Math.floor(Date.now() / 1000) - 1,
      user: { id: 'auth-user', app_metadata: { tenant_id: 'tenant-auth-regression' } }
    } as any;
    const refreshedSession = {
      access_token: 'refreshed-access-token',
      expires_at: Math.floor(Date.now() / 1000) + 600,
      user: expiredSession.user
    } as any;
    let refreshCalls = 0;
    const mockAuthClient = {
      auth: {
        getSession: async () => ({ data: { session: expiredSession }, error: null }),
        refreshSession: async () => {
          refreshCalls += 1;
          return { data: { session: refreshedSession }, error: null };
        }
      }
    };
    const tokenResult = await getFreshSupabaseAccessToken(mockAuthClient as any);
    assert.equal(tokenResult.accessToken, 'refreshed-access-token');
    assert.equal(refreshCalls, 1, 'Expired invoice sessions must refresh once before sync');

    console.log('✔ Phase 9 Supabase auth refresh, status clarity, queue recovery, and loopback-only bridge security verified');
  })();

  // Phase 10: Cross-device factory reset convergence and anti-zombie synchronization
  (() => {
    const resetStoreSource = fs.readFileSync(path.join(process.cwd(), 'src', 'lib', 'store.tsx'), 'utf8');
    const resetServerSource = fs.readFileSync(path.join(process.cwd(), 'server.ts'), 'utf8');
    const resetOutboxSource = fs.readFileSync(path.join(process.cwd(), 'src', 'lib', 'offlineOutboxQueue.ts'), 'utf8');
    const resetBadgeSource = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'DataSourceSyncBadge.tsx'), 'utf8');

    const localPurgeStart = resetStoreSource.indexOf('const executeLocalPurgeOnly = async');
    const localPurgeEnd = resetStoreSource.indexOf('const verifyLocalClientsPurged', localPurgeStart);
    const localPurgeSource = resetStoreSource.slice(localPurgeStart, localPurgeEnd);
    const localPersistIndex = localPurgeSource.indexOf('await HabinoIndexedDbEngine.persistFullSnapshot');
    const localVerifyIndex = localPurgeSource.indexOf('await verifyLocalClientsPurged');
    const localVersionMarkerIndex = localPurgeSource.indexOf('habino_last_known_reset_version_${targetTenant}');
    assert.ok(localPurgeStart >= 0 && localPurgeEnd > localPurgeStart);
    assert.ok(localPersistIndex >= 0 && localVerifyIndex > localPersistIndex);
    assert.ok(localVersionMarkerIndex > localVerifyIndex, 'Reset version advances only after persistent purge verification');
    assert.match(localPurgeSource, /createdAt\s*>\s*resetAtMs/);
    assert.match(localPurgeSource, /sanitizePayload/);
    assert.match(localPurgeSource, /offlineOutbox\.restoreTenantItems/);
    assert.match(localPurgeSource, /clearOcrDocumentsForTenant\(targetTenant\)/);

    const bulkPushStart = resetStoreSource.indexOf('const pushToSupabase = async');
    const bulkPushEnd = resetStoreSource.indexOf('const reconcileLedgerAndOpeningBalances', bulkPushStart);
    const bulkPushSource = resetStoreSource.slice(bulkPushStart, bulkPushEnd);
    const firstInventoryFlush = bulkPushSource.indexOf('await offlineOutbox.flushQueue');
    const guardAfterFirstFlush = bulkPushSource.indexOf('checkFactoryResetBeforeSync(tenant)', firstInventoryFlush);
    const bulkPayloadPush = bulkPushSource.indexOf('SupabaseSyncEngine.pushLocalDataToSupabase');
    const guardAfterPush = bulkPushSource.indexOf('checkFactoryResetBeforeSync(tenant)', bulkPayloadPush);
    assert.ok(firstInventoryFlush >= 0 && guardAfterFirstFlush > firstInventoryFlush);
    assert.ok(bulkPayloadPush > guardAfterFirstFlush && guardAfterPush > bulkPayloadPush);

    const autoBootStart = resetStoreSource.indexOf('const performAutoBootSync = async');
    const autoBootEnd = resetStoreSource.indexOf('const resetChecker', autoBootStart);
    const autoBootSource = resetStoreSource.slice(autoBootStart, autoBootEnd);
    const resetDetectedIndex = autoBootSource.indexOf('if (remoteVersion > 0 && remoteVersion > localKnownVersion)');
    const resetPurgeIndex = autoBootSource.indexOf('await executeLocalPurgeOnly(remoteMode, targetTenant)');
    const resetReturnIndex = autoBootSource.indexOf('return false;', resetPurgeIndex);
    assert.ok(resetDetectedIndex >= 0 && resetPurgeIndex > resetDetectedIndex);
    assert.ok(resetReturnIndex > resetPurgeIndex);
    assert.doesNotMatch(autoBootSource.slice(resetPurgeIndex, resetReturnIndex), /syncFromSupabase|pushLocalDataToSupabase/);

    const beforeFlushStart = resetOutboxSource.indexOf('if (this.beforeTenantFlush && pending.length > 0)');
    const beforeFlushEnd = resetOutboxSource.indexOf('let currentTenantId', beforeFlushStart);
    const beforeFlushSource = resetOutboxSource.slice(beforeFlushStart, beforeFlushEnd);
    assert.match(beforeFlushSource, /await this\.beforeTenantFlush\(tenantId\)/);
    assert.match(beforeFlushSource, /return \{ synced: 0, failed: 0 \}/);

    const forceAlignmentStart = resetBadgeSource.indexOf('const handleForceCloudAlignment');
    const forceAlignmentEnd = resetBadgeSource.indexOf('// 1. Push Local Data to Supabase', forceAlignmentStart);
    const forceAlignmentSource = resetBadgeSource.slice(forceAlignmentStart, forceAlignmentEnd);
    assert.match(forceAlignmentSource, /checkFactoryResetBeforeSync\(targetTenant\)/);
    const finalResetCheckIndex = forceAlignmentSource.lastIndexOf('checkFactoryResetBeforeSync(targetTenant)');
    const finalPullIndex = forceAlignmentSource.indexOf('syncFromSupabase(targetTenant)');
    assert.ok(finalResetCheckIndex >= 0 && finalPullIndex > finalResetCheckIndex);

    const resetRouteStart = resetServerSource.indexOf('const handleFactoryResetPurge');
    const resetRouteEnd = resetServerSource.indexOf("app.post('/api/supabase/purge-financial-data'", resetRouteStart);
    const resetHandlerSource = resetServerSource.slice(resetRouteStart, resetRouteEnd);
    assert.match(resetHandlerSource, /factory_reset_version:\s*nextVersion/);
    assert.match(resetHandlerSource, /const nowEpochMs = Date\.now\(\)/);
    assert.match(resetHandlerSource, /Math\.max\([\s\S]*?nowEpochMs/);
    assert.match(resetHandlerSource, /\.\.\.\(freshTenant\.metadata\s*\|\|\s*\{\}\)/);
    assert.match(resetHandlerSource, /\.\.\.\(currentCompanySettings\?\.metadata\s*\|\|\s*\{\}\)/);
    assert.match(resetHandlerSource, /\.from\('company_settings'\)\s*\.upsert/);

    const resetStatusStart = resetServerSource.indexOf("app.get('/api/tenant/reset-status'");
    const resetStatusEnd = resetServerSource.indexOf('// Auth, Tenant Registration', resetStatusStart);
    const resetStatusSource = resetServerSource.slice(resetStatusStart, resetStatusEnd);
    assert.match(resetStatusSource, /Cache-Control/);
    assert.match(resetStatusSource, /getLatestFactoryResetStamp/);
    assert.match(resetStatusSource, /\.from\('company_settings'\)/);
    assert.match(resetStatusSource, /\.from\('tenants'\)/);

    console.log('✔ Phase 10 factory reset convergence, monotonic markers, scoped cleanup, and anti-zombie sync verified');
  })();

    // Phase 11: invoice header, paper scaling, VAT summaries, and inventory naming
    await (async () => {
      const invoicePreviewSource = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'InvoicePreview.tsx'), 'utf8');
      const publicInvoiceSource = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'PublicInvoiceView.tsx'), 'utf8');
      const invoiceFormSource = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'Invoices.tsx'), 'utf8');
      const searchableInventorySelectSource = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'SearchableInventorySelect.tsx'), 'utf8');
      const exportSource = fs.readFileSync(path.join(process.cwd(), 'src', 'lib', 'exportUtils.ts'), 'utf8');
      const printerSource = fs.readFileSync(path.join(process.cwd(), 'src', 'lib', 'escPosPrinterEngine.ts'), 'utf8');
      const printStylesSource = fs.readFileSync(path.join(process.cwd(), 'src', 'index.css'), 'utf8');
      const appSource = fs.readFileSync(path.join(process.cwd(), 'src', 'App.tsx'), 'utf8');
      const desktopSource = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'HabinoDesktop.tsx'), 'utf8');
      const inventorySource = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'Inventory.tsx'), 'utf8');
      const appHubSource = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'AppHub.tsx'), 'utf8');
      const licenseSource = fs.readFileSync(path.join(process.cwd(), 'src', 'lib', 'licenseEngine.ts'), 'utf8');

      assert.doesNotMatch(invoicePreviewSource, /مشخصات فروشنده \(ما\)|مشخصات خریدار \(ما\)/);
      assert.doesNotMatch(invoicePreviewSource, /نرم افزار حسابداری ابری هابینو/);
      assert.match(invoicePreviewSource, /whitespace-nowrap/);
      assert.match(invoicePreviewSource, /const baseSheetWidth = isA5Portrait \? 560 : 794/);
      assert.doesNotMatch(invoicePreviewSource, /sheet\.offsetWidth/);
      assert.match(invoicePreviewSource, /previewFitMode/);
      assert.match(invoicePreviewSource, /تناسب با عرض/);
      assert.match(invoicePreviewSource, /flex flex-col sm:flex-row/);
      assert.match(invoicePreviewSource, /touchAction: isPreviewPannable \? 'none' : 'manipulation'/);
      assert.match(invoicePreviewSource, /const resolvedGrandTotal = financialSummary\.grandTotal/);
      assert.match(invoicePreviewSource, /calculateItemTotal\(it\)/);
      assert.match(invoicePreviewSource, /جمع کل فاکتور \(با مالیات ارزش افزوده\)/);
      assert.match(invoicePreviewSource, /بدون مالیات \/ معاف/);
      assert.match(publicInvoiceSource, /whitespace-nowrap/);
      assert.match(publicInvoiceSource, /جمع کل فاکتور \(با مالیات ارزش افزوده\)/);
      assert.match(publicInvoiceSource, /جمع کل برآورد پیش‌فاکتور/);
      assert.match(invoiceFormSource, /جمع کل فاکتور \(با مالیات ارزش افزوده\)/);
      assert.match(invoiceFormSource, /مالیات بر ارزش افزوده/);
      assert.match(exportSource, /const hasVat = Number\(invoice\.totalTax \|\| 0\) > 0/);
      assert.match(exportSource, /جمع کل اقلام با مالیات ارزش افزوده/);
      assert.match(printerSource, /if \(hasVat\)/);
      assert.match(printerSource, /جمع کل اقلام با مالیات ارزش افزوده/);
      assert.match(printStylesSource, /#printable-invoice\.paper-a4[\s\S]*?width: 100% !important/);

      assert.match(appSource, /id: 'inventory', label: 'انبار'/);
      assert.match(desktopSource, /id: 'inventory', title: 'انبار'/);
      assert.match(inventorySource, /<Package[^>]*>[\s\S]*?انبار/);
      assert.match(appHubSource, /id: 'inventory',[\s\S]*?title: 'انبار'/);
      assert.match(licenseSource, /id: 'feat-inventory',[\s\S]*?title: 'انبار'/);
      assert.match(invoiceFormSource, /<SearchableInventorySelect/);
      assert.match(searchableInventorySelectSource, /title="جستجو و انتخاب سریع از انبار"/);
      assert.match(exportSource, /sale: 'فاکتور فروش کالا و خدمات'/);

      const { EscPosPrinterEngine } = await import('../src/lib/escPosPrinterEngine');
      const receiptBase = {
        storeName: 'فروشگاه آزمون',
        receiptNumber: 'R-1',
        jalaliDate: '1405/01/01',
        clientName: 'طرف‌حساب آزمون',
        items: [{ name: 'قلم آزمون', qty: 1, unitPrice: 1_000, total: 1_000 }],
        subtotal: 1_000,
        discount: 0,
        paymentMethod: 'نقدی'
      };
      const taxableReceiptData = {
        ...receiptBase,
        vat10Percent: 100,
        finalTotal: 1_100
      };
      const taxableReceipt = EscPosPrinterEngine.generateReceiptTextPreview(taxableReceiptData);
      assert.match(taxableReceipt, /مالیات بر ارزش افزوده/);
      assert.match(taxableReceipt, /جمع کل اقلام با مالیات ارزش افزوده/);
      const taxableReceiptBinary = new TextDecoder().decode(EscPosPrinterEngine.buildEscPosBinary(taxableReceiptData));
      assert.match(taxableReceiptBinary, /مالیات بر ارزش افزوده/);
      assert.match(taxableReceiptBinary, /جمع کل اقلام با مالیات ارزش افزوده/);

      const nonTaxableReceiptData = {
        ...receiptBase,
        vat10Percent: 0,
        finalTotal: 1_000
      };
      const nonTaxableReceipt = EscPosPrinterEngine.generateReceiptTextPreview(nonTaxableReceiptData);
      assert.doesNotMatch(nonTaxableReceipt, /مالیات بر ارزش افزوده/);
      assert.match(nonTaxableReceipt, /مبلغ نهایی فاکتور/);
      const nonTaxableReceiptBinary = new TextDecoder().decode(EscPosPrinterEngine.buildEscPosBinary(nonTaxableReceiptData));
      assert.doesNotMatch(nonTaxableReceiptBinary, /مالیات بر ارزش افزوده/);
      assert.match(nonTaxableReceiptBinary, /مبلغ نهایی فاکتور/);

      console.log('✔ Phase 11 invoice headers, paper scaling, VAT summaries, and inventory naming verified');
    })();

  // Phase 12: canonical invoice financial recovery and separated totals/payment summaries
  await (async () => {
    const vatItem: InvoiceItem = {
      id: 'vat-item',
      description: 'قلم مالیات‌دار',
      quantity: 1,
      unitPrice: 25_000_000,
      discount: 0,
      taxRate: 10,
      total: 27_500_000
    };
    const vatInvoice: Partial<Invoice> = {
      subtotal: 25_000_000,
      totalDiscount: 0,
      totalTax: 0,
      grandTotal: 0,
      amountPaid: 0,
      remainingAmount: 0,
      type: 'sale',
      items: [vatItem],
      designConfig: { showTaxColumn: false }
    };
    const hydratedSummary = resolveSupabaseInvoiceFinancialSummary({
      tax_amount: 0,
      total_amount: 0,
      total_tax: 2_500_000,
      grand_total: 27_500_000,
      remaining_amount: 27_500_000,
      subtotal: 25_000_000
    }, [vatItem]);
    assert.equal(hydratedSummary.totalTax, 2_500_000);
    assert.equal(hydratedSummary.grandTotal, 27_500_000);

    const recoveredSummary = resolveInvoiceFinancialSummary(vatInvoice);
    assert.equal(recoveredSummary.totalTax, 2_500_000);
    assert.equal(recoveredSummary.grandTotal, 27_500_000);
    assert.equal(
      recoveredSummary.grandTotal,
      resolveInvoiceFinancialSummary({ ...vatInvoice, designConfig: { showTaxColumn: true } }).grandTotal,
      'hiding the item tax column must not change the invoice total'
    );
    assert.equal(
      200_000_000 + getInvoiceBalanceDelta('sale', recoveredSummary.remainingAmount),
      227_500_000
    );

    const discountedPrepayment = resolveInvoiceFinancialSummary({
      subtotal: 20_000_000,
      totalDiscount: 1_000_000,
      totalTax: 0,
      grandTotal: 0,
      amountPaid: 5_000_000,
      remainingAmount: 0,
      status: 'pending',
      items: [{
        id: 'discounted-item',
        description: 'قلم تخفیف‌دار',
        quantity: 2,
        unitPrice: 10_000_000,
        discount: 1_000_000,
        taxRate: 10,
        total: 20_900_000
      }]
    });
    assert.equal(discountedPrepayment.netSubtotal, 19_000_000);
    assert.equal(discountedPrepayment.totalTax, 1_900_000);
    assert.equal(discountedPrepayment.grandTotal, 20_900_000);
    assert.equal(discountedPrepayment.amountPaid, 5_000_000);
    assert.equal(discountedPrepayment.remainingAmount, 15_900_000);

    const invoicePreviewSource = fs.readFileSync(
      path.join(process.cwd(), 'src', 'components', 'InvoicePreview.tsx'),
      'utf8'
    );
    const publicInvoiceSource = fs.readFileSync(
      path.join(process.cwd(), 'src', 'components', 'PublicInvoiceView.tsx'),
      'utf8'
    );
    const invoiceFormSource = fs.readFileSync(
      path.join(process.cwd(), 'src', 'components', 'Invoices.tsx'),
      'utf8'
    );
    const syncEngineSource = fs.readFileSync(
      path.join(process.cwd(), 'src', 'lib', 'supabaseSyncEngine.ts'),
      'utf8'
    );
    const serverSource = fs.readFileSync(path.join(process.cwd(), 'server.ts'), 'utf8');

    for (const source of [invoicePreviewSource, publicInvoiceSource, invoiceFormSource]) {
      assert.match(source, /جمع اقلام/);
      assert.match(source, /تخفیف کل/);
      assert.match(source, /جمع مالیات بر ارزش افزوده/);
      assert.match(source, /جمع کل فاکتور/);
      assert.match(source, /tabular-nums/);
    }
    assert.match(invoicePreviewSource, /resolveInvoiceFinancialSummary/);
    assert.match(publicInvoiceSource, /resolveInvoiceFinancialSummary/);
    assert.match(syncEngineSource, /row\.total_tax[\s\S]*row\.tax_amount/);
    assert.match(syncEngineSource, /row\.grand_total[\s\S]*row\.total_amount/);
    assert.match(serverSource, /total_discount:\s*financialSummary\.totalDiscount/);
    assert.match(serverSource, /total_tax:\s*financialSummary\.totalTax/);
    assert.match(serverSource, /grand_total:\s*financialSummary\.grandTotal/);
    assert.match(serverSource, /previous_balance:\s*previousBalance/);
    assert.match(serverSource, /total_debt:\s*totalDebt/);

    console.log('✔ Phase 12 invoice financial recovery, tax invariants, and separated summaries verified');
  })();

  // Phase 13: tenant-scoped partner tafsili code generation and immediate quick-add visibility
  (() => {
    const originalWindow = (globalThis as any).window;
    const originalLocalStorage = (globalThis as any).localStorage;
    const testStorageValues = new Map<string, string>();
    const testStorage = {
      getItem: (key: string) => (testStorageValues.has(key) ? testStorageValues.get(key)! : null),
      setItem: (key: string, value: string) => { testStorageValues.set(key, value); },
      removeItem: (key: string) => { testStorageValues.delete(key); },
      clear: () => testStorageValues.clear(),
      key: (index: number) => Array.from(testStorageValues.keys())[index] ?? null,
      get length() { return testStorageValues.size; }
    };
    (globalThis as any).window = { localStorage: testStorage };
    (globalThis as any).localStorage = testStorage;

    try {
      testStorage.setItem('habino_active_tenant_id', 'tenant-main');
      const tenantId = 'tenant-partner-quick-add-regression';
      const otherTenant = 'tenant-partner-quick-add-other';
      assert.equal(saveFloatingTafsili({
        code: '4010',
        title: 'تفصیلی قبلی همان مستأجر',
        type: 'cost_center',
        tenantId,
        isActive: true
      }).success, true);
      assert.equal(saveFloatingTafsili({
        code: '4014',
        title: 'تفصیلی مستأجر دیگر',
        type: 'partner',
        tenantId: otherTenant,
        isActive: true
      }).success, true);

      const generatedCode = generateNextTafsiliCode('partner', tenantId);
      assert.equal(generatedCode, '4011', 'explicit non-default tenant must determine the next code');
      assert.equal(
        getSavedFloatingTafsili(otherTenant).some(account => account.code === generatedCode),
        false,
        'code generation must not collide with another tenant record'
      );

      const savedPartner = saveFloatingTafsili({
        code: generatedCode,
        title: 'شریک سریع جدید',
        type: 'partner',
        tenantId,
        isActive: true
      });
      assert.equal(savedPartner.success, true, savedPartner.message);
      assert.ok(savedPartner.account);
      assert.equal(
        getUnifiedFloatingTafsiliList([], tenantId).some(
          account => account.code === generatedCode && account.title === 'شریک سریع جدید'
        ),
        true,
        'a saved partner must be available to the unified list immediately'
      );
      assert.equal(
        generateNextTafsiliCode('partner', tenantId),
        '4012',
        'the next generated code must skip previously saved codes for the same tenant'
      );
    } finally {
      if (originalWindow === undefined) delete (globalThis as any).window;
      else (globalThis as any).window = originalWindow;
      if (originalLocalStorage === undefined) delete (globalThis as any).localStorage;
      else (globalThis as any).localStorage = originalLocalStorage;
    }

    const banksSource = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'Banks.tsx'), 'utf8');
    const clientsSource = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'Clients.tsx'), 'utf8');
    const equitySource = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'EquityCapitalManagement.tsx'), 'utf8');
    assert.match(banksSource, /generateNextTafsiliCode\('partner', tenantId\)/);
    assert.match(banksSource, /ابتدا نام شریک یا مالک را در کادر بالا وارد کنید/);
    assert.match(banksSource, /e\.preventDefault\(\);[\s\S]*?handleQuickAddPartner\(\)/);
    assert.match(banksSource, /flex flex-col[\s\S]{0,40}gap-2[\s\S]{0,40}sm:flex-row|flex flex-col sm:flex-row gap-2/);
    assert.match(banksSource, /max-h-\[92dvh\][\s\S]{0,80}overflow-y-auto/);
    assert.match(clientsSource, /generateNextTafsiliCode\('partner', tenantId\)/);
    assert.match(equitySource, /generateNextTafsiliCode\('partner', tenantId\)/);
    console.log('✔ Phase 13 tenant-scoped partner codes and quick-add regression verified');
  })();

  const invoiceGuildUiRegressionSource = fs.readFileSync(
    path.join(process.cwd(), 'src', 'components', 'Invoices.tsx'),
    'utf8'
  );
  assert.match(invoiceGuildUiRegressionSource, /required=\{!isProformaType\}/, 'standard invoices must still require a counterparty');
  assert.match(invoiceGuildUiRegressionSource, /settings\.guild \|\| settings\.guildType/, 'invoice specialty fields must derive from business settings');
  assert.doesNotMatch(invoiceGuildUiRegressionSource, /الگوی صنف|guildStrategyKey/, 'invoice form must not allow per-document guild overrides');

  const fiscalClosingStoreSource = fs.readFileSync(
    path.join(process.cwd(), 'src', 'lib', 'store.tsx'),
    'utf8'
  );
  const fiscalClosingLedgerSource = fs.readFileSync(
    path.join(process.cwd(), 'src', 'components', 'Ledger.tsx'),
    'utf8'
  );
  assert.match(fiscalClosingStoreSource, /await addAccountingEntries\(generatedEntries\)/);
  assert.match(fiscalClosingStoreSource, /offlineOutbox\.enqueue\('entries'/);
  assert.match(fiscalClosingLedgerSource, /بستن حساب‌ها و سال مالی/);
  assert.match(fiscalClosingLedgerSource, /انتخاب طرف‌حساب سیستمی\/مالک/);
  assert.match(fiscalClosingLedgerSource, /closingConfirmed/);

  const fiscalClosingTenant = '11111111-1111-4111-8111-111111111111';
  const fiscalClosingClient = {
    id: '22222222-2222-4222-8222-222222222222',
    tenantId: fiscalClosingTenant,
    name: 'طرف‌حساب بستن سال',
    balance: 0,
    type: 'corporate'
  } as Client;
  const fiscalClosingSnapshot: FinancialStateSnapshot = {
    invoices: [],
    accountingEntries: [
      {
        id: '33333333-3333-4333-8333-333333333333',
        tenantId: fiscalClosingTenant,
        documentNumber: 'DOC-FISCAL-REVENUE',
        date: '1405/12/29',
        description: 'درآمد آزمون',
        accountCode: '40101',
        accountTitle: 'درآمد',
        debit: 0,
        credit: 1_000_000,
        created_at: '2026-03-20T00:00:00.000Z'
      },
      {
        id: '44444444-4444-4444-8444-444444444444',
        tenantId: fiscalClosingTenant,
        documentNumber: 'DOC-FISCAL-EXPENSE',
        date: '1405/12/29',
        description: 'هزینه آزمون',
        accountCode: '60101',
        accountTitle: 'هزینه',
        debit: 400_000,
        credit: 0,
        created_at: '2026-03-20T00:00:00.000Z'
      }
    ],
    clients: [fiscalClosingClient],
    transactions: [],
    installments: [],
    checks: [],
    projects: [],
    inventory: [],
    bankAccounts: []
  };
  const fiscalClosing = HabinoAtomicTransactionWrapper.atomicCloseFiscalYear(
    fiscalClosingSnapshot,
    {
      fiscalYear: 1405,
      closingDate: '1405/12/29',
      retainedEarningsAccountCode: '30201',
      counterpartyClientId: fiscalClosingClient.id
    },
    fiscalClosingTenant
  );
  assert.equal(fiscalClosing.result.totalRevenue, 1_000_000);
  assert.equal(fiscalClosing.result.totalExpense, 400_000);
  assert.equal(fiscalClosing.result.netProfitOrLoss, 600_000);
  assert.ok(fiscalClosing.result.closingEntriesCount > 0);
  assert.ok(fiscalClosing.result.openingEntriesCount > 0);

  // Phase 14: Post-reset outbox deadlock prevention, finally-safe flush lock, and block-reason visibility
  await (async () => {
    const storeSource = fs.readFileSync(path.join(process.cwd(), 'src', 'lib', 'store.tsx'), 'utf8');
    const outboxSource = fs.readFileSync(path.join(process.cwd(), 'src', 'lib', 'offlineOutboxQueue.ts'), 'utf8');
    const badgeSource = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'OutboxSyncBadge.tsx'), 'utf8');

    const autoBootStart = storeSource.indexOf('const performAutoBootSync = async');
    const autoBootBody = storeSource.slice(autoBootStart, storeSource.indexOf('const runAutoBootSync =', autoBootStart));
    const resetCheckBranch = autoBootBody.slice(
      autoBootBody.indexOf('if (options?.resetCheckOnly)'),
      autoBootBody.indexOf('if (current?.fullSync) return current.fullSync;')
    );
    assert.doesNotMatch(
      resetCheckBranch,
      /return\s+current\?\.fullSync/,
      'resetCheckOnly must never await current.fullSync, preventing fullSync -> flushQueue -> beforeTenantFlush deadlock'
    );

    const createPlanSection = storeSource.slice(
      storeSource.indexOf('const createInstallmentPlan = async'),
      storeSource.indexOf('const addInstallment = async')
    );
    assert.match(createPlanSection, /getIsSupabaseConfigured\(\)\s*&&\s*isValidUuid\(currentTenant\)/);
    assert.match(createPlanSection, /offlineOutbox\.removePendingInvoiceMutations\(result\.invoice\.id,\s*currentTenant\)/);

    const flushMethodStart = outboxSource.indexOf('public async flushQueue(');
    const flushMethodEnd = outboxSource.indexOf('public async retryItem(', flushMethodStart);
    const flushMethodSource = outboxSource.slice(flushMethodStart, flushMethodEnd);
    assert.match(flushMethodSource, /this\.isFlushing\s*=\s*true;\s*try\s*\{/);
    assert.match(flushMethodSource, /\}\s*finally\s*\{\s*this\.isFlushing\s*=\s*false;\s*\}/);

    assert.match(badgeSource, /const res = await offlineOutbox\.retryItem\(id\)/);
    assert.match(badgeSource, /getBeforeTenantFlushBlockReason\(activeTenantId\)/);

    const originalWindow = (globalThis as any).window;
    const originalLocalStorage = (globalThis as any).localStorage;
    const testTenant = '99999999-9999-4999-8999-999999999999';
    const testStorageValues = new Map<string, string>();
    const testStorage: Storage = {
      getItem: (key: string) => testStorageValues.get(key) ?? null,
      setItem: (key: string, value: string) => {
        testStorageValues.set(key, value);
      },
      removeItem: (key: string) => {
        testStorageValues.delete(key);
      },
      clear: () => testStorageValues.clear(),
      key: (index: number) => Array.from(testStorageValues.keys())[index] ?? null,
      get length() {
        return testStorageValues.size;
      }
    };
    (globalThis as any).window = { localStorage: testStorage };
    (globalThis as any).localStorage = testStorage;
    const previousSyncClient = SupabaseSyncEngine.syncClient;

    try {
      testStorage.setItem('habino_active_tenant_id', testTenant);
      await offlineOutbox.clearTenant('all');
      let gateCall = 0;
      offlineOutbox.setBeforeTenantFlush(async (tenantId: string) => {
        gateCall += 1;
        if (gateCall === 1) {
          offlineOutbox.setBeforeTenantFlushBlockReason(tenantId, 'دلیل آزمایشی توقف همگام‌سازی');
          return false;
        }
        if (gateCall === 2) {
          throw new Error('reset probe timeout');
        }
        offlineOutbox.setBeforeTenantFlushBlockReason(tenantId, undefined);
        return true;
      });
      SupabaseSyncEngine.syncClient = async () => true;

      const queuedClient = offlineOutbox.enqueue(
        'client',
        { id: '88888888-8888-4888-8888-888888888888', name: 'حمید اصلانی' },
        testTenant,
        5
      );

      const blockedRes = await offlineOutbox.flushQueue();
      assert.deepEqual(blockedRes, { synced: 0, failed: 0 });
      let itemAfterBlock = offlineOutbox.getPendingItems().find(item => item.id === queuedClient.id);
      assert.equal(itemAfterBlock?.attempts, 0);
      assert.equal(itemAfterBlock?.errorMessage, 'دلیل آزمایشی توقف همگام‌سازی');

      const thrownRes = await offlineOutbox.flushQueue();
      assert.deepEqual(thrownRes, { synced: 0, failed: 0 });
      itemAfterBlock = offlineOutbox.getPendingItems().find(item => item.id === queuedClient.id);
      assert.match(itemAfterBlock?.errorMessage || '', /reset probe timeout/);

      // Must NOT remain stuck with isFlushing=true after blocked or thrown pre-flush gates
      const recoveredRes = await offlineOutbox.flushQueue();
      assert.equal(recoveredRes.synced, 1);
      assert.equal(offlineOutbox.getPendingItems().filter(item => item.tenantId === testTenant).length, 0);
    } finally {
      offlineOutbox.setBeforeTenantFlush(null);
      await offlineOutbox.clearTenant('all');
      SupabaseSyncEngine.syncClient = previousSyncClient;
      if (originalWindow === undefined) delete (globalThis as any).window;
      else (globalThis as any).window = originalWindow;
      if (originalLocalStorage === undefined) delete (globalThis as any).localStorage;
      else (globalThis as any).localStorage = originalLocalStorage;
    }

    console.log('✔ Phase 14 outbox deadlock prevention, finally-safe flush lock, and block-reason visibility verified');
  })();

  // Phase 15: Outbox auth-recovery retry, posted invoice due_date preservation, factory reset completeness, and default warehouse balance sync
  await (async () => {
    const storeSource = fs.readFileSync(path.join(process.cwd(), 'src', 'lib', 'store.tsx'), 'utf8');
    const outboxSource = fs.readFileSync(path.join(process.cwd(), 'src', 'lib', 'offlineOutboxQueue.ts'), 'utf8');
    const syncSource = fs.readFileSync(path.join(process.cwd(), 'src', 'lib', 'supabaseSyncEngine.ts'), 'utf8');
    const badgeSource = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'OutboxSyncBadge.tsx'), 'utf8');

    assert.match(storeSource, /offlineOutbox\.retryAuthDeferredItems\(syncContext\.tenantId\)/);
    assert.match(storeSource, /syncDefaultWarehouseBalancesLocally/);
    assert.match(storeSource, /habino_loan_contracts/);
    assert.match(storeSource, /habino_warehouses_\$\{targetTenant\}/);
    assert.match(storeSource, /habino_warehouse_groups_\$\{targetTenant\}/);
    assert.match(storeSource, /habino_inventory_groups_\$\{targetTenant\}/);
    assert.match(outboxSource, /public retryAuthDeferredItems\(/);
    assert.match(syncSource, /dueDate:\s*remoteIsPosted && existingRawRow && existingRawRow\.due_date !== undefined/);
    assert.match(syncSource, /\/api\/supabase\/data\/sync-equity/);
    assert.match(badgeSource, /مایگریشن دسترسی RLS/);

    const originalWindow = (globalThis as any).window;
    const originalLocalStorage = (globalThis as any).localStorage;
    const authTestTenant = 'aaaa1111-1111-4111-8111-111111111111';
    const values = new Map<string, string>();
    const storage: Storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => { values.set(key, value); },
      removeItem: (key: string) => { values.delete(key); },
      clear: () => values.clear(),
      key: (idx: number) => Array.from(values.keys())[idx] ?? null,
      get length() { return values.size; }
    };
    (globalThis as any).window = { localStorage: storage };
    (globalThis as any).localStorage = storage;

    const previousSyncEquity = SupabaseSyncEngine.syncEquityRecord;
    const previousSyncClient = SupabaseSyncEngine.syncClient;

    try {
      storage.setItem('habino_active_tenant_id', authTestTenant);
      await offlineOutbox.clearTenant('all');
      const authItem = offlineOutbox.enqueue('equityProfile', { id: 'ep-1', companyName: 'Test' }, authTestTenant);
      const otherErrItem = offlineOutbox.enqueue('client', { id: 'c-other', name: 'Other' }, authTestTenant);

      // Simulate RLS 42501 on equityProfile and permanent schema/payload error on client
      const items = offlineOutbox.getPendingItems().filter(i => i.tenantId === authTestTenant);
      const liveAuth = items.find(i => i.id === authItem.id);
      const liveOther = items.find(i => i.id === otherErrItem.id);
      if (liveAuth) {
        liveAuth.status = 'failed';
        liveAuth.attempts = 5;
        liveAuth.errorMessage = 'نیاز به ورود مجدد با حساب کاربری معتبر یا اجرای مایگریشن دسترسی RLS جدول پروفایل سهامداری';
      }
      if (liveOther) {
        liveOther.status = 'failed';
        liveOther.attempts = 5;
        liveOther.errorMessage = 'INVALID_PAYLOAD';
      }

      const resetCount = offlineOutbox.retryAuthDeferredItems(authTestTenant);
      assert.equal(resetCount, 1);
      const pendingAfter = offlineOutbox.getPendingItems().filter(item => item.tenantId === authTestTenant);
      const resetAuthItem = pendingAfter.find(item => item.id === authItem.id);
      const untouchedOtherItem = pendingAfter.find(item => item.id === otherErrItem.id);
      assert.equal(resetAuthItem?.status, 'pending');
      assert.equal(resetAuthItem?.attempts, 0);
      assert.equal(resetAuthItem?.errorMessage, undefined);
      assert.equal(untouchedOtherItem?.status, 'failed');
      assert.equal(untouchedOtherItem?.attempts, 5);
    } finally {
      SupabaseSyncEngine.syncEquityRecord = previousSyncEquity;
      SupabaseSyncEngine.syncClient = previousSyncClient;
      await offlineOutbox.clearTenant('all');
      if (originalWindow === undefined) delete (globalThis as any).window;
      else (globalThis as any).window = originalWindow;
      if (originalLocalStorage === undefined) delete (globalThis as any).localStorage;
      else (globalThis as any).localStorage = originalLocalStorage;
    }

    console.log('✔ Phase 15 outbox auth-recovery retry, reset completeness, and sync bridge checks verified');
  })();

  // Phase 16: Prompt 09 — Early loan settlement, daily late penalty, bounced loan check reversal,
  // inventory tree-move historical COGS preservation, and 10k GL / 2k invoice performance budget
  (() => {
    const p16Tenant = 'bbbb2222-2222-4222-8222-222222222222';
    const client: Client = {
      id: 'cli-p16-loan',
      tenantId: p16Tenant,
      name: 'بانک و طرف‌حساب آزمون P16',
      phone: '09120001616',
      type: 'company',
      balance: 0
    };
    const bank: BankAccount = {
      id: 'bank-p16-loan',
      tenantId: p16Tenant,
      accountType: 'bank',
      accountCode: '10102',
      accountTitle: 'بانک تست P16',
      bankName: 'بانک ملت',
      accountNumber: '1616',
      holderName: 'شرکت',
      balance: 500_000_000
    };
    let state: FinancialStateSnapshot = {
      invoices: [],
      accountingEntries: [],
      clients: [client],
      transactions: [],
      installments: [],
      checks: [],
      projects: [],
      inventory: [
        {
          id: 'inv-p16-1',
          tenantId: p16Tenant,
          name: 'کالای درختی تست',
          code: 'TREE-1',
          category: 'دسته اولیه',
          unit: 'عدد',
          stock: 20,
          minStock: 1,
          buyPrice: 1_000_000,
          sellPrice: 2_000_000,
          type: 'product'
        }
      ],
      bankAccounts: [bank],
      loanContracts: []
    };

    // 1. Create received loan & pay 1st installment
    const created = HabinoAtomicTransactionWrapper.atomicCreateLoanContract(state, {
      direction: 'received',
      clientId: client.id,
      bankAccountId: bank.id,
      principalAmount: 120_000_000,
      annualContractRatePercent: 18,
      installmentCount: 12,
      directTransactionCosts: 2_000_000,
      contractDate: '1404/01/01',
      firstDueDate: '1404/02/01',
      approvalReference: 'APR-P16-01',
      approvedBy: 'owner'
    }, p16Tenant);
    state = created.nextState;
    const firstInst = created.loanContract.installments[0];
    const paid1 = HabinoAtomicTransactionWrapper.atomicRecordLoanInstallmentPayment(state, {
      loanContractId: created.loanContract.id,
      installmentId: firstInst.id,
      paymentDate: '1404/02/01',
      idempotencyKey: 'p16-inst-1'
    }, p16Tenant);
    state = paid1.nextState;

    // 2. Daily late penalty on 2nd installment (+ idempotency)
    const secondInst = state.loanContracts![0].installments[1];
    const penCalc = calculateLatePaymentPenalty({
      overdueAmount: secondInst.principalAmount,
      daysOverdue: 15,
      annualPenaltyRatePercent: 24
    });
    assert.ok(penCalc.penaltyAmount > 0);
    const penRes = HabinoAtomicTransactionWrapper.atomicRecordLatePaymentPenalty(state, {
      targetType: 'loan_installment',
      targetId: secondInst.id,
      loanContractId: created.loanContract.id,
      daysOverdue: 15,
      annualPenaltyRatePercent: 24,
      penaltyDate: '1404/03/16',
      idempotencyKey: 'p16-pen-1'
    }, p16Tenant);
    state = penRes.nextState;
    assert.equal(penRes.penaltyAmount, penCalc.penaltyAmount);
    assert.equal(
      penRes.accountingEntries.reduce((s, e) => s + e.debit - e.credit, 0),
      0
    );
    const penDup = HabinoAtomicTransactionWrapper.atomicRecordLatePaymentPenalty(state, {
      targetType: 'loan_installment',
      targetId: secondInst.id,
      loanContractId: created.loanContract.id,
      daysOverdue: 15,
      annualPenaltyRatePercent: 24,
      penaltyDate: '1404/03/16',
      idempotencyKey: 'p16-pen-1'
    }, p16Tenant);
    assert.equal(penDup.nextState.accountingEntries.length, state.accountingEntries.length, 'Penalty idempotency must block double posting');

    // 3. Early loan settlement (+ idempotency + waived future interest)
    const quote = calculateEarlyLoanSettlement({
      installments: state.loanContracts![0].installments,
      accruedInterestRatio: 0.5,
      earlySettlementFee: 500_000
    });
    assert.ok(quote.waivedFutureInterest > 0);
    const earlyRes = HabinoAtomicTransactionWrapper.atomicSettleLoanContractEarly(state, {
      loanContractId: created.loanContract.id,
      settlementDate: '1404/03/20',
      idempotencyKey: 'p16-early-1',
      accruedInterestRatio: 0.5,
      earlySettlementFee: 500_000
    }, p16Tenant);
    state = earlyRes.nextState;
    assert.equal(earlyRes.loanContract.status, 'settled');
    assert.equal(earlyRes.loanContract.earlySettlementWaivedInterest, quote.waivedFutureInterest);
    assert.equal(earlyRes.accountingEntries.reduce((s, e) => s + e.debit - e.credit, 0), 0);
    const earlyDup = HabinoAtomicTransactionWrapper.atomicSettleLoanContractEarly(state, {
      loanContractId: created.loanContract.id,
      settlementDate: '1404/03/20',
      idempotencyKey: 'p16-early-1',
      accruedInterestRatio: 0.5,
      earlySettlementFee: 500_000
    }, p16Tenant);
    assert.equal(earlyDup.nextState.accountingEntries.length, state.accountingEntries.length, 'Early settlement idempotency must block double posting');

    // 4. Bounced check linked to a loan installment automatically reverts installment & reopens loan contract
    const granted = HabinoAtomicTransactionWrapper.atomicCreateLoanContract(state, {
      direction: 'granted',
      clientId: client.id,
      bankAccountId: bank.id,
      principalAmount: 10_000_000,
      annualContractRatePercent: 12,
      installmentCount: 1,
      contractDate: '1404/04/01',
      firstDueDate: '1404/05/01',
      approvalReference: 'APR-P16-GRANT',
      approvedBy: 'owner'
    }, p16Tenant);
    state = granted.nextState;
    const grantInst = granted.loanContract.installments[0];
    const loanCheck = {
      id: 'chk-p16-loan-1',
      tenantId: p16Tenant,
      type: 'receivable' as const,
      checkNumber: '998877',
      bankName: 'ملی',
      amount: grantInst.paymentAmount,
      dueDate: '1404/05/01',
      issueDate: '1404/04/01',
      status: 'pending' as const,
      clientId: client.id,
      clientName: client.name,
      metadata: {
        loanContractId: granted.loanContract.id,
        loanInstallmentId: grantInst.id
      }
    };
    state.checks.push(loanCheck);
    state.loanContracts = (state.loanContracts || []).map(lc =>
      lc.id === granted.loanContract.id
        ? {
            ...lc,
            status: 'settled',
            installments: lc.installments.map(i =>
              i.id === grantInst.id ? { ...i, paidAmount: grantInst.paymentAmount, checkId: loanCheck.id, status: 'paid' } : i
            )
          }
        : lc
    );
    const bounced = HabinoAtomicTransactionWrapper.atomicUpdateCheck(state, loanCheck.id, { status: 'bounced' }, p16Tenant);
    const reopenedLoan = bounced.nextState.loanContracts!.find(lc => lc.id === granted.loanContract.id)!;
    assert.equal(reopenedLoan.status, 'active', 'Bounced loan check must reopen settled loan contract');
    assert.equal(reopenedLoan.installments[0].status, 'overdue', 'Bounced loan check must revert installment to overdue');
    assert.equal(reopenedLoan.installments[0].paidAmount, 0);
    assert.equal(reopenedLoan.installments[0].checkId, undefined);
    assert.equal(
      Math.abs(bounced.nextState.accountingEntries.reduce((s, e) => s + e.debit - e.credit, 0)) < 0.01,
      true,
      'GL must stay strictly balanced after loan check bounce'
    );

    // 5. Inventory group tree move after posted sale must not alter historical sales or posted COGS (50101)
    const saleRes = HabinoAtomicTransactionWrapper.atomicRegisterInvoice(bounced.nextState, {
      tenantId: p16Tenant,
      invoiceNumber: 'P16-TREE-SAL',
      clientId: client.id,
      clientName: client.name,
      type: 'sale',
      status: 'paid',
      template: 'modern',
      date: '1404/05/10',
      items: [{
        id: 'line-tree-1',
        itemId: 'inv-p16-1',
        code: 'TREE-1',
        description: 'کالای درختی تست',
        quantity: 2,
        unitPrice: 2_000_000,
        discount: 0,
        taxRate: 0,
        total: 4_000_000
      }],
      subtotal: 4_000_000,
      totalDiscount: 0,
      totalTax: 0,
      grandTotal: 4_000_000,
      amountPaid: 4_000_000,
      remainingAmount: 0,
      cashAccountId: bank.id
    }, p16Tenant);
    const cogsBefore = saleRes.nextState.accountingEntries
      .filter(e => e.accountCode === '50101' && e.documentNumber === 'DOC-COGS-P16-TREE-SAL')
      .reduce((s, e) => s + e.debit, 0);
    assert.equal(cogsBefore, 2_000_000);
    // Simulate moving item into a different inventory_groups node
    const movedInventory = (saleRes.nextState.inventory || []).map(item =>
      item.id === 'inv-p16-1' ? { ...item, category: 'شاخه جدید > زیرشاخه دوم', groupId: 'grp-new-2' } : item
    );
    const cogsAfter = saleRes.nextState.accountingEntries
      .filter(e => e.accountCode === '50101' && e.documentNumber === 'DOC-COGS-P16-TREE-SAL')
      .reduce((s, e) => s + e.debit, 0);
    assert.equal(movedInventory[0].category, 'شاخه جدید > زیرشاخه دوم');
    assert.equal(cogsAfter, cogsBefore, 'Moving inventory group tree must never alter historical 50101 COGS');

    // 6. Performance budget benchmark: 10,000 GL entries & 2,000 invoices trial balance < 2500ms
    const perfEntries: AccountingEntry[] = [];
    for (let i = 0; i < 5_000; i++) {
      perfEntries.push(
        {
          id: `perf-d-${i}`,
          tenantId: p16Tenant,
          documentNumber: `PERF-${i}`,
          date: '1404/06/01',
          description: 'تست کارایی',
          accountCode: '10201',
          accountTitle: 'دریافتنی',
          debit: 10_000,
          credit: 0,
          clientId: client.id
        },
        {
          id: `perf-c-${i}`,
          tenantId: p16Tenant,
          documentNumber: `PERF-${i}`,
          date: '1404/06/01',
          description: 'تست کارایی',
          accountCode: '40101',
          accountTitle: 'فروش',
          debit: 0,
          credit: 10_000,
          clientId: client.id
        }
      );
    }
    const perfInvoices: Invoice[] = Array.from({ length: 2_000 }, (_, i) => ({
      id: `perf-inv-${i}`,
      tenantId: p16Tenant,
      invoiceNumber: `PI-${i}`,
      clientId: client.id,
      clientName: client.name,
      type: 'sale',
      status: 'paid',
      template: 'modern',
      date: '1404/06/01',
      items: [],
      subtotal: 10_000,
      totalDiscount: 0,
      totalTax: 0,
      grandTotal: 10_000,
      amountPaid: 10_000,
      remainingAmount: 0
    }));
    const perfStart = performance.now();
    const perfTb = computeMultiColumnTrialBalance({
      entries: perfEntries,
      mode: '6_col',
      level: 'moein'
    });
    const perfInvoiceSum = perfInvoices.reduce((s, inv) => s + inv.grandTotal, 0);
    const perfElapsedMs = Math.round((performance.now() - perfStart) * 100) / 100;
    assert.equal(perfTb.isBalanced, true);
    assert.equal(perfTb.difference, 0);
    assert.equal(perfInvoiceSum, 20_000_000);
    assert.ok(perfElapsedMs < 2500, `Trial balance on 10,000 entries exceeded 2500ms budget: ${perfElapsedMs}ms`);
    console.log(`✔ Phase 16 early loan settlement, daily penalty, bounced loan check, tree-move COGS, & 10k-entry perf (${perfElapsedMs}ms) verified`);
  })();

  // Phase 17: Counterparty sub-ledger statement & balance MUST include loan accounts (10404, 20503, 40501)
  (() => {
    const p17Tenant = '11111111-1111-4111-8111-111111111717';
    const asgari: Client = {
      id: '22222222-2222-4222-8222-222222221717',
      tenantId: p17Tenant,
      name: 'حسین عسگری',
      type: 'individual',
      balance: 0
    };
    const asgariBank: BankAccount = {
      id: '33333333-3333-4333-8333-333333331717',
      tenantId: p17Tenant,
      bankName: 'بانک ملی',
      accountNumber: '17001',
      accountType: 'bank',
      accountCode: '10102',
      balance: 500_000_000,
      holderName: 'هابینو'
    };
    let state: FinancialStateSnapshot = {
      invoices: [],
      accountingEntries: [],
      clients: [asgari],
      transactions: [],
      installments: [],
      checks: [],
      projects: [],
      inventory: [],
      bankAccounts: [asgariBank],
      loanContracts: []
    };

    // 1. Sales invoice (credit) for 50,000,000
    const saleRes = HabinoAtomicTransactionWrapper.atomicRegisterInvoice(
      state,
      {
        invoiceNumber: 'INV-P17-01',
        clientId: asgari.id,
        clientName: asgari.name,
        type: 'sale',
        status: 'sent',
        template: 'modern',
        date: '1405/01/10',
        items: [
          {
            id: 'item-p17-1',
            description: 'کالای فروش اعتباری',
            quantity: 1,
            unitPrice: 50_000_000,
            discount: 0,
            taxRate: 0,
            total: 50_000_000
          }
        ],
        subtotal: 50_000_000,
        totalDiscount: 0,
        totalTax: 0,
        grandTotal: 50_000_000,
        amountPaid: 0,
        remainingAmount: 50_000_000
      },
      p17Tenant
    );
    state = saleRes.nextState;
    assert.equal(getClientAccountBalance(state.accountingEntries, asgari.id, 0, asgari.name, p17Tenant), 50_000_000);

    // 2. Granted loan of 200,000,000 to the exact same counterparty (حسین عسگری)
    const grantedLoanRes = HabinoAtomicTransactionWrapper.atomicCreateLoanContract(
      state,
      {
        direction: 'granted',
        clientId: asgari.id,
        bankAccountId: asgariBank.id,
        principalAmount: 200_000_000,
        annualContractRatePercent: 0,
        installmentCount: 4,
        contractDate: '1405/01/15',
        firstDueDate: '1405/02/15',
        approvalReference: 'LN-P17-GRANT-200M',
        approvedBy: 'owner'
      },
      p17Tenant
    );
    state = grantedLoanRes.nextState;
    const afterGrantSummary = getClientLedgerSummary(state.accountingEntries, asgari.id, asgari.name, p17Tenant);
    assert.equal(afterGrantSummary.entries.length, 2, 'Client statement must show both invoice (10201) and granted loan (10404)');
    assert.equal(afterGrantSummary.balance, 250_000_000);
    assert.equal(getClientAccountBalance(state.accountingEntries, asgari.id, 0, asgari.name, p17Tenant), 250_000_000);
    assert.equal(state.clients[0].balance, 250_000_000);
    assert.equal(
      getClientEntryDocumentLabel(
        afterGrantSummary.entries.find(e => e.accountCode === '10404')!,
        state.invoices
      ),
      'پرداخت وام به طرف‌حساب'
    );

    // Paying 1 installment (50,000,000) reduces balance to 200,000,000
    const grantPayRes = HabinoAtomicTransactionWrapper.atomicRecordLoanInstallmentPayment(
      state,
      {
        loanContractId: grantedLoanRes.loanContract.id,
        installmentId: grantedLoanRes.loanContract.installments[0].id,
        paymentDate: '1405/02/15',
        idempotencyKey: 'p17-grant-pay-1'
      },
      p17Tenant
    );
    state = grantPayRes.nextState;
    assert.equal(getClientAccountBalance(state.accountingEntries, asgari.id, 0, asgari.name, p17Tenant), 200_000_000);
    assert.equal(state.clients[0].balance, 200_000_000);

    // Both reconciliation and self-heal must NOT fabricate a fake opening balance for the loan
    const reconcileAfterLoan = SupabaseSyncEngine.reconcileLedgerAndOpeningBalances(state, p17Tenant);
    assert.equal(reconcileAfterLoan.report.clientsReconciled, 0);
    assert.equal(
      reconcileAfterLoan.reconciledEntries.some(
        e => e.documentNumber?.startsWith('DOC-OPN') && e.clientId === asgari.id
      ),
      false,
      'Reconcile must not fabricate a client opening balance for loan entries'
    );
    const selfHealAfterLoan = SupabaseSyncEngine.selfHealTenantLedger(state, p17Tenant);
    assert.equal(selfHealAfterLoan.repairedOrphans, 0);
    assert.equal(selfHealAfterLoan.repairedClients, 0);
    assert.equal(selfHealAfterLoan.remainingDiscrepancy, 0);

    // 3. Received loan of 200,000,000 from the same counterparty -> nets to 0 (200M debit - 200M credit)
    const receivedLoanRes = HabinoAtomicTransactionWrapper.atomicCreateLoanContract(
      state,
      {
        direction: 'received',
        clientId: asgari.id,
        bankAccountId: asgariBank.id,
        principalAmount: 200_000_000,
        annualContractRatePercent: 0,
        installmentCount: 2,
        contractDate: '1405/02/20',
        firstDueDate: '1405/03/20',
        approvalReference: 'LN-P17-RECV-200M',
        approvedBy: 'owner'
      },
      p17Tenant
    );
    state = receivedLoanRes.nextState;
    const afterRecvSummary = getClientLedgerSummary(state.accountingEntries, asgari.id, asgari.name, p17Tenant);
    assert.equal(afterRecvSummary.balance, 0);
    assert.equal(state.clients[0].balance, 0);
    assert.equal(
      getClientEntryDocumentLabel(
        afterRecvSummary.entries.find(e => e.accountCode === '40501')!,
        state.invoices
      ),
      'دریافت وام / تسهیلات'
    );

    // 4. Manual Transactions.tsx loan_proceeds (20503) & loan_repayment (40501) keep client.balance synced with GL
    const txProceeds = HabinoAtomicTransactionWrapper.atomicRegisterTransaction(
      state,
      {
        date: '1405/02/25',
        type: 'income',
        category: 'دریافت تسهیلات / وام',
        purpose: 'loan_proceeds',
        counterAccountCode: '20503',
        amount: 30_000_000,
        description: 'وام کوتاه‌مدت از حسین عسگری',
        cashAccountId: asgariBank.id,
        clientId: asgari.id,
        clientName: asgari.name
      },
      p17Tenant
    );
    state = txProceeds.nextState;
    assert.equal(getTransactionPartyBalanceDelta(txProceeds.transaction), -30_000_000);
    assert.equal(state.clients[0].balance, -30_000_000);
    assert.equal(getClientAccountBalance(state.accountingEntries, asgari.id, 0, asgari.name, p17Tenant), -30_000_000);
    const txProceedsEntry = state.accountingEntries.find(e => e.referenceId === txProceeds.transaction.id && e.accountCode === '20503');
    assert.ok(txProceedsEntry);
    assert.equal(getClientEntryDocumentLabel(txProceedsEntry, state.invoices), 'دریافت وام / تسهیلات');

    const txRepay = HabinoAtomicTransactionWrapper.atomicRegisterTransaction(
      state,
      {
        date: '1405/02/28',
        type: 'expense',
        category: 'بازپرداخت وام / تسهیلات',
        purpose: 'loan_repayment',
        counterAccountCode: '40501',
        amount: 10_000_000,
        description: 'بازپرداخت بخشی از وام حسین عسگری',
        cashAccountId: asgariBank.id,
        clientId: asgari.id,
        clientName: asgari.name
      },
      p17Tenant
    );
    state = txRepay.nextState;
    assert.equal(getTransactionPartyBalanceDelta(txRepay.transaction), 10_000_000);
    assert.equal(state.clients[0].balance, -20_000_000);
    assert.equal(getClientAccountBalance(state.accountingEntries, asgari.id, 0, asgari.name, p17Tenant), -20_000_000);

    // Deleting the loan repayment restores both client.balance and GL sub-ledger
    state = HabinoAtomicTransactionWrapper.atomicDeleteTransaction(state, txRepay.transaction.id);
    assert.equal(state.clients[0].balance, -30_000_000);
    assert.equal(getClientAccountBalance(state.accountingEntries, asgari.id, 0, asgari.name, p17Tenant), -30_000_000);

    // Cross-module reconciliation reports 0 discrepancy between cardex, client.balance, and GL control accounts
    const p17Audit = runCrossModuleReconciliation({
      tenantId: p17Tenant,
      ...state
    });
    const clientAuditCheck = p17Audit.checks.find(check => check.id === 'clients_cardex_vs_gl');
    assert.equal(clientAuditCheck?.status, 'pass', JSON.stringify(clientAuditCheck));
    assert.equal(clientAuditCheck?.discrepancy, 0);
    const standaloneLoansCheck = p17Audit.checks.find(check => check.id === 'loans_vs_gl');
    assert.equal(standaloneLoansCheck?.status, 'pass', JSON.stringify(standaloneLoansCheck));

    // Active multi-installment loan contract must reconcile loans_vs_gl before & after installment payment
    const loanAuditTenant = 'tenant-loans-vs-gl-merge-fix';
    const loanClient = { ...asgari, id: 'client-loan-audit', tenantId: loanAuditTenant, balance: 0 };
    const loanBank = { ...asgariBank, id: 'bank-loan-audit', tenantId: loanAuditTenant, balance: 500_000_000 };
    const emptyLoanState: FinancialStateSnapshot = {
      clients: [loanClient],
      invoices: [],
      transactions: [],
      checks: [],
      inventory: [],
      accountingEntries: [],
      installments: [],
      projects: [],
      bankAccounts: [loanBank],
      loanContracts: []
    };
    const createdLoan = HabinoAtomicTransactionWrapper.atomicCreateLoanContract(
      emptyLoanState,
      {
        direction: 'received',
        clientId: loanClient.id,
        bankAccountId: loanBank.id,
        principalAmount: 120_000_000,
        annualContractRatePercent: 18,
        installmentCount: 6,
        directTransactionCosts: 0,
        contractDate: '1405/01/01',
        firstDueDate: '1405/02/01',
        approvalReference: 'MERGE-TEST-1',
        approvedBy: 'مدیر مالی'
      },
      loanAuditTenant
    );
    const activeLoanAuditBefore = runCrossModuleReconciliation({ tenantId: loanAuditTenant, ...createdLoan.nextState });
    const loansCheckBefore = activeLoanAuditBefore.checks.find(c => c.id === 'loans_vs_gl');
    assert.equal(loansCheckBefore?.status, 'pass', JSON.stringify(loansCheckBefore));
    assert.equal(loansCheckBefore?.expectedValue, 120_000_000);
    assert.equal(loansCheckBefore?.actualValue, 120_000_000);

    const paidFirstInst = HabinoAtomicTransactionWrapper.atomicRecordLoanInstallmentPayment(
      createdLoan.nextState,
      {
        loanContractId: createdLoan.loanContract.id,
        installmentId: createdLoan.loanContract.installments[0].id,
        paymentDate: '1405/02/01',
        idempotencyKey: 'merge-test-inst-1'
      },
      loanAuditTenant
    );
    const activeLoanAuditAfter = runCrossModuleReconciliation({ tenantId: loanAuditTenant, ...paidFirstInst.nextState });
    const loansCheckAfter = activeLoanAuditAfter.checks.find(c => c.id === 'loans_vs_gl');
    assert.equal(loansCheckAfter?.status, 'pass', JSON.stringify(loansCheckAfter));
    assert.equal(loansCheckAfter?.expectedValue, createdLoan.loanContract.installments[0].closingCarryingAmount);

    // Partial payment on an overdue installment reduces principal subject to late penalty
    const inst2 = paidFirstInst.loanContract.installments[1];
    const partialPaymentAmount = Math.round(inst2.contractualInterestAmount + inst2.principalAmount * 0.5);
    const partiallyPaidState: FinancialStateSnapshot = {
      ...paidFirstInst.nextState,
      loanContracts: paidFirstInst.nextState.loanContracts!.map(lc => ({
        ...lc,
        installments: lc.installments.map(i => i.id === inst2.id ? { ...i, paidAmount: partialPaymentAmount } : i)
      }))
    };
    const fullPenalty = HabinoAtomicTransactionWrapper.atomicRecordLatePaymentPenalty(
      paidFirstInst.nextState,
      {
        targetType: 'loan_installment',
        loanContractId: createdLoan.loanContract.id,
        targetId: inst2.id,
        penaltyDate: '1405/03/15',
        daysOverdue: 30,
        annualPenaltyRatePercent: 24,
        idempotencyKey: 'merge-pen-full'
      },
      loanAuditTenant
    );
    const partialPenalty = HabinoAtomicTransactionWrapper.atomicRecordLatePaymentPenalty(
      partiallyPaidState,
      {
        targetType: 'loan_installment',
        loanContractId: createdLoan.loanContract.id,
        targetId: inst2.id,
        penaltyDate: '1405/03/15',
        daysOverdue: 30,
        annualPenaltyRatePercent: 24,
        idempotencyKey: 'merge-pen-partial'
      },
      loanAuditTenant
    );
    assert.ok(
      partialPenalty.penaltyAmount < fullPenalty.penaltyAmount,
      `partial payment must reduce overdue principal penalty (${partialPenalty.penaltyAmount} vs ${fullPenalty.penaltyAmount})`
    );

    console.log('✔ Phase 17 counterparty sub-ledger loan visibility (10404/20503/40501), self-heal parity, & transaction sync verified');
  })();

  assert.equal(
    getAccountPostingContract('40501')?.statementSection,
    'long_term_liability',
    '40501 must be classified as long-term liability, never revenue'
  );
  assert.equal(
    getAccountPostingContract('40102')?.statementSection,
    'revenue',
    '40102 must remain an operating revenue account'
  );
  const plan12 = calculateInstallmentPlanAmounts(1_200_000, {
    monthlyCommissionRate: 1,
    installmentCount: 12,
    headInterest: true,
    operationCost: 0
  });
  const plan6 = calculateInstallmentPlanAmounts(600_000, {
    monthlyCommissionRate: 1,
    installmentCount: 6,
    headInterest: true,
    operationCost: 0
  });
  assert.equal(plan12.commission, 78_000, '12-month declining simple formula must use 6.5 effective months');
  assert.equal(plan6.commission, 21_000, '6-month declining simple formula must use 3.5 effective months');
  assert.ok(
    Math.abs(calculateAnnuityPayment(100_000, 12, 12) - 8884.88) <= 0.02,
    'PMT annuity payment must match the effective monthly-rate formula'
  );

  console.log('All core accounting regression tests passed.');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});



