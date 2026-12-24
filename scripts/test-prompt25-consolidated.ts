import assert from 'node:assert/strict';
import { calculateInstallmentPlanAmounts } from '../src/lib/installmentCalculations';
import { numberToPersianWords } from '../src/lib/persianWords';
import { SupabaseSyncEngine } from '../src/lib/supabaseSyncEngine';
import { HabinoAtomicTransactionWrapper, FinancialStateSnapshot } from '../src/lib/atomicTransactionWrapper';
import { getPayrollRatesByYear, auditPayrollPeriod } from '../src/lib/payrollEngine';
import { getAccountPostingContract } from '../src/lib/chartOfAccountsData';

const plan12 = calculateInstallmentPlanAmounts(1_200_000, {
  monthlyCommissionRate: 1,
  installmentCount: 12,
  headInterest: true,
  operationCost: 1000
});
assert.equal(plan12.commission, 78000);
const plan6 = calculateInstallmentPlanAmounts(600_000, {
  monthlyCommissionRate: 1,
  installmentCount: 6,
  headInterest: true,
  operationCost: 1000
});
assert.equal(plan6.commission, 21000);

assert.equal(getAccountPostingContract('40501')?.statementSection, 'long_term_liability');
assert.equal(getAccountPostingContract('40102')?.statementSection, 'revenue');
assert.match(numberToPersianWords(12_345_678), /میلیون/);

const clientsBefore = [{ id: 'c-1', name: 'طرف آزمون', phone: '09120000000', type: 'customer' as const, balance: 100 }];
const entriesBefore = [{
  id: 'entry-1',
  tenantId: 'tenant-a',
  documentNumber: 'DOC-A',
  date: '1405/01/01',
  description: 'آزمون',
  accountCode: '10201',
  accountTitle: 'مشتری',
  debit: 100,
  credit: 0
}];
const readOnlyResult = SupabaseSyncEngine.selfHealTenantLedger({
  clients: clientsBefore,
  inventory: [],
  bankAccounts: [],
  accountingEntries: entriesBefore,
  invoices: []
}, 'tenant-a');
assert.equal(readOnlyResult.repairedLedger, false);
assert.equal(readOnlyResult.removedEntryIds.length, 0);
assert.equal(readOnlyResult.nextClients[0].balance, 100);
assert.equal(readOnlyResult.nextEntries.length, 1);

const baseState: FinancialStateSnapshot = {
  invoices: [],
  accountingEntries: [],
  clients: [{
    id: 'c-loan',
    tenantId: 'tenant-a',
    name: 'طرف وام',
    phone: '09120000000',
    type: 'customer',
    balance: 0
  }],
  transactions: [],
  installments: [],
  checks: [],
  projects: [],
  inventory: [],
  bankAccounts: [],
  loanContracts: [{
    id: 'loan-1',
    tenantId: 'tenant-a',
    direction: 'received',
    clientId: 'c-loan',
    clientName: 'طرف وام',
    bankAccountId: 'bank-1',
    principalAmount: 100,
    annualContractRatePercent: 12,
    directTransactionCosts: 0,
    initialCarryingAmount: 100,
    effectiveMonthlyRate: 0.01,
    contractDate: '1405/01/01',
    firstDueDate: '1405/02/01',
    status: 'active',
    approvalReference: 'APP-1',
    approvedBy: 'owner',
    createdAt: '1405/01/01',
    issuanceTransactionId: 'tx-1',
    installments: []
  }]
};
const beforeEntries = JSON.stringify(baseState.accountingEntries);
const beforeClients = JSON.stringify(baseState.clients);
const updatedForm = HabinoAtomicTransactionWrapper.atomicUpdateLoanContractForm(baseState, {
  contractId: 'loan-1',
  contractForm: {
    contractNumber: 'LC-1',
    contractPlace: 'تهران',
    contractDate: '1405/01/01',
    firstDueDate: '1405/02/01',
    firstPartyName: 'هابینو',
    secondPartyName: 'طرف وام',
    subjectSummary: 'دریافت وام',
    amountInWords: numberToPersianWords(100),
    repaymentMethodNote: 'اصل مساوی',
    collateralDescription: 'سفته',
    latePenaltyClause: 'اصل معوق',
    earlySettlementClause: 'تسویه توافقی',
    customClauses: [],
    witnesses: [],
    status: 'draft',
    updatedAt: '',
    updatedBy: 'owner'
  }
}, 'tenant-a');
assert.equal(JSON.stringify(baseState.accountingEntries), beforeEntries);
assert.equal(JSON.stringify(baseState.clients), beforeClients);
assert.equal(updatedForm.loanContract.contractForm?.contractNumber, 'LC-1');

const year1405 = getPayrollRatesByYear(1405);
assert.equal(year1405.minDailyWage, 5541850);
assert.equal(year1405.monthlyTaxExemptionCeiling, 400000000);

console.log('✔ Prompt 25 consolidated dossier and P0 regressions passed');
