import assert from 'node:assert/strict';
import { calculateSubtotal, calculateTotal, calculateTotalTax } from '../src/lib/calculations';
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
import { orderOutboxItemsForSync } from '../src/lib/offlineOutboxOrdering';
import { SupabaseSyncEngine } from '../src/lib/supabaseSyncEngine';
import {
  filterRowsForTenant,
  mergeCloudRowsWithLocal,
  recoverLocalRowsFromSnapshot
} from '../src/lib/invoiceSync';
import { Invoice, InvoiceItem, InventoryItem } from '../src/types';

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

const assertBalanced = (entries: FinancialStateSnapshot['accountingEntries'], documentNumber: string) => {
  const documentEntries = entries.filter(entry => entry.documentNumber === documentNumber);
  assert.ok(documentEntries.length > 0, `expected ledger entries for ${documentNumber}`);
  HabinoAccountingKernel.assertDoubleEntryBalanceInvariant(documentEntries, documentNumber);
};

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
    { type: 'entries' as const, createdAt: 4 }
  ]).map(item => item.type),
  ['client', 'bankAccount', 'check', 'entries']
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
console.log('✔ cash and bank opening balances post to their distinct ledger accounts');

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

const installmentBaseState = HabinoAtomicTransactionWrapper.createSnapshot(state);
const installmentPlan = HabinoAtomicTransactionWrapper.atomicCreateInstallmentPlan(
  installmentBaseState,
  {
    invoiceId: registeredSale.invoice.id,
    totalInstallments: 2,
    firstDueDate: '1405/02/10',
    totalInterest: 100_000,
    totalServiceFee: 50_000,
    approvedBy: 'accountant-test'
  },
  tenantId
);
assert.equal(installmentPlan.installments.reduce((sum, item) => sum + item.principalAmount, 0), 1_925_000);
assert.equal(installmentPlan.installments.reduce((sum, item) => sum + item.interestAmount, 0), 100_000);
assert.equal(installmentPlan.installments.reduce((sum, item) => sum + item.serviceFeeAmount, 0), 50_000);
assert.equal(installmentPlan.invoice.remainingAmount, registeredSale.invoice.remainingAmount + 150_000);
assert.equal(installmentPlan.nextState.clients.find(client => client.id === clientId)?.balance, 14_075_000);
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
assert.equal(installmentCheck.nextState.invoices.find(invoice => invoice.id === registeredSale.invoice.id)?.remainingAmount, 1_037_500);
assertBalanced(installmentCheck.nextState.accountingEntries, 'DOC-CHK-INST-CHECK-001');
assertBalanced(installmentCheck.nextState.accountingEntries, 'DOC-CHK-INST-REV-INST-CHECK-001');
const bouncedInstallmentCheck = HabinoAtomicTransactionWrapper.atomicUpdateCheck(
  installmentCheck.nextState,
  installmentCheck.check.id,
  { status: 'bounced' },
  tenantId
);
assert.equal(bouncedInstallmentCheck.nextState.installments[0].paidAmount, 0);
assert.equal(bouncedInstallmentCheck.nextState.invoices.find(invoice => invoice.id === registeredSale.invoice.id)?.remainingAmount, 2_075_000);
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
assert.equal(partialInstallmentPayment.nextState.clients.find(client => client.id === clientId)?.balance, 13_775_000);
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
assert.throws(
  () => HabinoAtomicTransactionWrapper.atomicUpdateCheck(
    clearedPayableCheck.nextState,
    registeredPayableCheck.check.id,
    { status: 'pending' },
    tenantId
  ),
  /نیازمند سند برگشت مستقل/
);
console.log('✔ payable checks require a tenant bank account and clear against its ledger account');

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

console.log('All core accounting regression tests passed.');
