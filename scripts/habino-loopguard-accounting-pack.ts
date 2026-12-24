/**
 * Hubino-accounting — Domain-Specific LoopGuard Scenario Pack
 *
 * Strictly lives inside Hubino-accounting (NOT inside /ai-engineering-loop/).
 * Reuses the generic, domain-agnostic runScenarioSuite engine from
 * ai-engineering-loop/src/scenarioRunner.ts against 100% isolated, in-memory,
 * deterministic synthetic accounting fixtures.
 *
 * Usage:
 *   npm run test:loopguard-accounting            (prints Markdown diagnostic report)
 *   npx tsx scripts/habino-loopguard-accounting-pack.ts --strict  (exits 2 on critical failure)
 */

import {
  formatScenarioReportMarkdown,
  runScenarioSuite,
  scenarioFailuresToFindings,
  type ScenarioDefinition
} from '../ai-engineering-loop/src/scenarioRunner';
import { getAccountPostingContract } from '../src/lib/chartOfAccountsData';
import { calculateAnnuityPayment, calculateInstallmentPlanAmounts } from '../src/lib/installmentCalculations';
import { HabinoAtomicTransactionWrapper, type FinancialStateSnapshot } from '../src/lib/atomicTransactionWrapper';
import { runCrossModuleReconciliation } from '../src/lib/crossModuleReconciliationEngine';
import { normalizeAccountingEntryRows } from '../src/lib/accountingEntryNormalization';
import type { BankAccount, Client } from '../src/types';

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

const syntheticTenant = 'tenant-loopguard-synthetic';

function buildSyntheticBaseState(bankBalance: number, bankName = 'بانک سامان'): {
  state: FinancialStateSnapshot;
  client: Client;
  bank: BankAccount;
} {
  const client: Client = {
    id: '11111111-1111-4111-8111-111111111111',
    tenantId: syntheticTenant,
    name: 'طرف‌حساب مصنوعی تست',
    phone: '09120000000',
    balance: 0,
    totalOrders: 0
  };
  const bank: BankAccount = {
    id: '22222222-2222-4222-8222-222222222222',
    tenantId: syntheticTenant,
    accountType: 'bank',
    accountCode: '10102',
    accountTitle: 'بانک‌ها و حساب‌های جاری ریالی',
    bankName,
    accountNumber: '8757646546',
    holderName: 'شرکت آزمایشی',
    balance: bankBalance
  };
  return {
    state: {
      clients: [client],
      invoices: [],
      transactions: [],
      checks: [],
      inventory: [],
      accountingEntries: [],
      installments: [],
      projects: [],
      bankAccounts: [bank],
      loanContracts: []
    },
    client,
    bank
  };
}

// 1. Installment declining-simple head interest (n+1)/2 & PMT annuity oracle
const installmentOracleScenario: ScenarioDefinition<
  { principal: number; count: number; monthlyRate: number; headInterest: boolean; operationCost: number; annualRate: number },
  { plan: ReturnType<typeof calculateInstallmentPlanAmounts>; pmt: number }
> = {
  id: 'installment_head_interest_oracle',
  title: 'Installment head-interest (n+1)/2 and PMT annuity oracle',
  tags: ['math', 'installments'],
  iterations: 20,
  generateFixture: ({ rng }) => ({
    principal: rng.int(1_000_000, 50_000_000),
    count: rng.pick([1, 3, 6, 12, 18, 24, 36]),
    monthlyRate: rng.float(0, 4, 2),
    headInterest: rng.bool(0.7),
    operationCost: rng.pick([0, 100_000, 500_000]),
    annualRate: rng.pick([0, 12, 18, 24, 36])
  }),
  execute: (f) => ({
    plan: calculateInstallmentPlanAmounts(f.principal, {
      monthlyCommissionRate: f.monthlyRate,
      installmentCount: f.count,
      headInterest: f.headInterest,
      operationCost: f.operationCost
    }),
    pmt: calculateAnnuityPayment(f.principal, f.annualRate, f.count)
  }),
  invariants: [
    {
      id: 'commission_matches_independent_oracle',
      title: 'Commission matches independent (n+1)/2 or n formula',
      category: 'math_oracle',
      severity: 'critical',
      check: (f, r) => {
        const effMonths = f.headInterest ? (f.count + 1) / 2 : f.count;
        const expected = round2(f.principal * (f.monthlyRate / 100) * effMonths);
        return {
          passed: Math.abs(r.plan.commission - expected) <= 0.02,
          expected,
          actual: r.plan.commission
        };
      }
    },
    {
      id: 'total_payable_sum',
      title: 'Total payable equals principal + commission + operationCost',
      category: 'math_oracle',
      severity: 'critical',
      check: (f, r) => {
        const expected = round2(f.principal + r.plan.commission + f.operationCost);
        return { passed: Math.abs(r.plan.totalPayable - expected) <= 0.02, expected, actual: r.plan.totalPayable };
      }
    },
    {
      id: 'pmt_present_value_oracle',
      title: 'Annuity PMT amortizes principal to ~0',
      category: 'math_oracle',
      severity: 'critical',
      check: (f, r) => {
        const monthlyRate = f.annualRate / 1200;
        const expected = monthlyRate === 0
          ? round2(f.principal / f.count)
          : round2(f.principal * (monthlyRate * Math.pow(1 + monthlyRate, f.count)) / (Math.pow(1 + monthlyRate, f.count) - 1));
        return { passed: Math.abs(r.pmt - expected) <= 0.05, expected, actual: r.pmt };
      }
    }
  ]
};

// 2. Loan schedule, directTransactionCosts carrying amount, and loans_vs_gl parity
const loanCarryingOracleScenario: ScenarioDefinition<
  { direction: 'received' | 'granted'; principal: number; directCosts: number; annualRate: number; count: number; payFirst: boolean },
  {
    created: ReturnType<typeof HabinoAtomicTransactionWrapper.atomicCreateLoanContract>;
    finalState: FinancialStateSnapshot;
    audit: ReturnType<typeof runCrossModuleReconciliation>;
  }
> = {
  id: 'loan_carrying_and_gl_oracle',
  title: 'Loan schedule, carrying amount, and loans_vs_gl reconciliation',
  tags: ['math', 'loans', 'gl'],
  iterations: 12,
  generateFixture: ({ rng }) => {
    const principal = rng.int(10_000_000, 300_000_000);
    return {
      direction: rng.pick(['received', 'granted']),
      principal,
      directCosts: rng.bool(0.5) ? rng.int(100_000, Math.floor(principal * 0.05)) : 0,
      annualRate: rng.pick([0, 12, 18, 24, 35]),
      count: rng.pick([3, 6, 12]),
      payFirst: rng.bool(0.75)
    };
  },
  execute: (f) => {
    const { state, client, bank } = buildSyntheticBaseState(5_000_000_000);
    const created = HabinoAtomicTransactionWrapper.atomicCreateLoanContract(
      state,
      {
        direction: f.direction,
        clientId: client.id,
        bankAccountId: bank.id,
        principalAmount: f.principal,
        annualContractRatePercent: f.annualRate,
        installmentCount: f.count,
        directTransactionCosts: f.directCosts,
        contractDate: '1405/01/01',
        firstDueDate: '1405/02/01',
        approvalReference: 'SYN-LOAN-REF',
        approvedBy: 'synthetic-tester'
      },
      syntheticTenant
    );
    let finalState = created.nextState;
    if (f.payFirst) {
      finalState = HabinoAtomicTransactionWrapper.atomicRecordLoanInstallmentPayment(
        created.nextState,
        {
          loanContractId: created.loanContract.id,
          installmentId: created.loanContract.installments[0].id,
          paymentDate: '1405/02/01',
          idempotencyKey: `syn-pay-${f.principal}-${f.count}`
        },
        syntheticTenant
      ).nextState;
    }
    const audit = runCrossModuleReconciliation({ tenantId: syntheticTenant, ...finalState });
    return { created, finalState, audit };
  },
  invariants: [
    {
      id: 'initial_carrying_oracle',
      title: 'Initial carrying amount equals principal +/- direct costs',
      category: 'math_oracle',
      severity: 'critical',
      check: (f, r) => {
        const expected = f.direction === 'received' ? f.principal - f.directCosts : f.principal + f.directCosts;
        return {
          passed: Math.abs(r.created.loanContract.initialCarryingAmount - expected) <= 0.02,
          expected,
          actual: r.created.loanContract.initialCarryingAmount
        };
      }
    },
    {
      id: 'loans_vs_gl_matches',
      title: 'loans_vs_gl audit passes with zero discrepancy before/after payment',
      category: 'math_oracle',
      severity: 'critical',
      check: (_f, r) => {
        const check = r.audit.checks.find(c => c.id === 'loans_vs_gl');
        return {
          passed: check?.status === 'pass' && (check?.discrepancy ?? 999) <= 0.05,
          expected: 'pass (0)',
          actual: `${check?.status} (${check?.discrepancy})`
        };
      }
    },
    {
      id: 'double_entry_balanced',
      title: 'All posted loan entries remain balanced',
      category: 'math_oracle',
      severity: 'critical',
      check: (_f, r) => {
        const dr = round2(r.finalState.accountingEntries.reduce((s, e) => s + Number(e.debit || 0), 0));
        const cr = round2(r.finalState.accountingEntries.reduce((s, e) => s + Number(e.credit || 0), 0));
        return { passed: Math.abs(dr - cr) <= 0.05, expected: dr, actual: cr };
      }
    }
  ]
};

// 3. Loan partial-payment late penalty non-compounding oracle
const latePenaltyScenario: ScenarioDefinition<
  { principal: number; daysOverdue: number; penaltyRate: number; partialPrincipalRatio: number },
  { fullPenalty: number; partialPenalty: number; principalDue: number; interestDue: number }
> = {
  id: 'loan_late_penalty_partial_payment',
  title: 'Late penalty skips principal covered by partial paidAmount',
  tags: ['math', 'loans', 'penalty'],
  iterations: 10,
  generateFixture: ({ rng }) => ({
    principal: rng.int(12_000_000, 120_000_000),
    daysOverdue: rng.int(5, 90),
    penaltyRate: rng.pick([12, 18, 24, 30]),
    partialPrincipalRatio: rng.pick([0.25, 0.5, 0.75])
  }),
  execute: (f) => {
    const { state, client, bank } = buildSyntheticBaseState(5_000_000_000);
    const created = HabinoAtomicTransactionWrapper.atomicCreateLoanContract(
      state,
      {
        direction: 'received',
        clientId: client.id,
        bankAccountId: bank.id,
        principalAmount: f.principal,
        annualContractRatePercent: 18,
        installmentCount: 6,
        directTransactionCosts: 0,
        contractDate: '1405/01/01',
        firstDueDate: '1405/02/01',
        approvalReference: 'SYN-PEN-REF',
        approvedBy: 'synthetic-tester'
      },
      syntheticTenant
    );
    const inst = created.loanContract.installments[0];
    const partialPaid = round2(inst.contractualInterestAmount + inst.principalAmount * f.partialPrincipalRatio);
    const partialState: FinancialStateSnapshot = {
      ...created.nextState,
      loanContracts: created.nextState.loanContracts!.map(lc => ({
        ...lc,
        installments: lc.installments.map(i => i.id === inst.id ? { ...i, paidAmount: partialPaid } : i)
      }))
    };
    const full = HabinoAtomicTransactionWrapper.atomicRecordLatePaymentPenalty(
      created.nextState,
      {
        targetType: 'loan_installment',
        loanContractId: created.loanContract.id,
        targetId: inst.id,
        penaltyDate: '1405/03/01',
        daysOverdue: f.daysOverdue,
        annualPenaltyRatePercent: f.penaltyRate,
        idempotencyKey: `full-${f.principal}-${f.daysOverdue}`
      },
      syntheticTenant
    );
    const partial = HabinoAtomicTransactionWrapper.atomicRecordLatePaymentPenalty(
      partialState,
      {
        targetType: 'loan_installment',
        loanContractId: created.loanContract.id,
        targetId: inst.id,
        penaltyDate: '1405/03/01',
        daysOverdue: f.daysOverdue,
        annualPenaltyRatePercent: f.penaltyRate,
        idempotencyKey: `partial-${f.principal}-${f.daysOverdue}`
      },
      syntheticTenant
    );
    return {
      fullPenalty: full.penaltyAmount,
      partialPenalty: partial.penaltyAmount,
      principalDue: inst.principalAmount,
      interestDue: inst.contractualInterestAmount
    };
  },
  invariants: [
    {
      id: 'partial_reduces_penalty',
      title: 'Partial payment strictly reduces overdue principal penalty',
      category: 'math_oracle',
      severity: 'critical',
      check: (f, r) => {
        const unpaidPrincipal = r.principalDue * (1 - f.partialPrincipalRatio);
        const expectedPartial = round2(unpaidPrincipal * (f.penaltyRate / 100) * (f.daysOverdue / 365));
        return {
          passed: r.partialPenalty < r.fullPenalty && Math.abs(r.partialPenalty - expectedPartial) <= 1,
          expected: expectedPartial,
          actual: r.partialPenalty
        };
      }
    }
  ]
};

// 4. Chart of Accounts posting contract invariants
const coaContractScenario: ScenarioDefinition<{ code: string; expectedSection: string }, { actualSection?: string }> = {
  id: 'coa_statement_section_contract',
  title: 'Critical CoA statementSection classification contract',
  tags: ['coa', 'metadata'],
  iterations: 4,
  generateFixture: ({ iteration }) => {
    const cases = [
      { code: '40501', expectedSection: 'long_term_liability' },
      { code: '40102', expectedSection: 'revenue' },
      { code: '20504', expectedSection: 'current_liability' },
      { code: '10205', expectedSection: 'current_asset' }
    ];
    return cases[iteration % cases.length];
  },
  execute: (f) => ({ actualSection: getAccountPostingContract(f.code)?.statementSection }),
  invariants: [
    {
      id: 'exact_statement_section',
      title: 'Account code maps to expected financial statement section',
      category: 'semantic_metadata',
      severity: 'critical',
      check: (f, r) => ({
        passed: r.actualSection === f.expectedSection,
        expected: f.expectedSection,
        actual: r.actualSection
      })
    }
  ]
};

// 5. Semantic metadata & Supabase serializer round-trip (direct regression sentinel for Prompt 26!)
const loanTafsiliRoundTripScenario: ScenarioDefinition<
  { bankName: string; principal: number },
  {
    rawEntries: FinancialStateSnapshot['accountingEntries'];
    serializedRows: Record<string, any>[];
  }
> = {
  id: 'loan_tafsili_metadata_and_sync_roundtrip',
  title: 'Loan tafsili metadata completeness and Supabase serializer round-trip (Prompt 26 sentinel)',
  tags: ['metadata', 'roundtrip', 'loans', 'prompt26'],
  iterations: 3,
  generateFixture: ({ rng }) => ({
    bankName: rng.pick(['بانک سامان', 'بانک ملت', 'بانک تجارت']),
    principal: rng.pick([50_000_000, 100_000_000, 200_000_000])
  }),
  execute: (f) => {
    const { state, client, bank } = buildSyntheticBaseState(5_000_000_000, f.bankName);
    const created = HabinoAtomicTransactionWrapper.atomicCreateLoanContract(
      state,
      {
        direction: 'granted',
        clientId: client.id,
        bankAccountId: bank.id,
        principalAmount: f.principal,
        annualContractRatePercent: 24,
        installmentCount: 6,
        directTransactionCosts: 0,
        contractDate: '1405/01/01',
        firstDueDate: '1405/02/01',
        approvalReference: 'SYN-RT-REF',
        approvedBy: 'synthetic-tester'
      },
      syntheticTenant
    );
    const serializedRows = normalizeAccountingEntryRows(created.accountingEntries, syntheticTenant);
    return { rawEntries: created.accountingEntries, serializedRows };
  },
  invariants: [
    {
      id: 'bank_tafsili_title_uses_bank_name',
      title: 'Bank 10102 tafsiliTitle uses bank name rather than GL moein title',
      category: 'semantic_metadata',
      severity: 'critical',
      check: (f, r) => {
        const bankLine = r.rawEntries.find(e => e.accountCode === '10102');
        const title = String(bankLine?.tafsiliTitle || '');
        const passed = title.includes(f.bankName) && !title.includes('بانک بانک') && title !== 'بانک‌ها و حساب‌های جاری ریالی';
        return { passed, expected: `contains "${f.bankName}" (no duplicate prefix)`, actual: title };
      }
    },
    {
      id: 'counterparty_line_has_tafsili',
      title: 'Loan counterparty line (10404) carries tafsiliCode, tafsiliTitle, groupCode, and kolCode',
      category: 'semantic_metadata',
      severity: 'critical',
      check: (_f, r) => {
        const loanLine = r.rawEntries.find(e => e.accountCode === '10404');
        const passed = Boolean(loanLine?.tafsiliCode && loanLine?.tafsiliTitle && loanLine?.groupCode && loanLine?.kolCode);
        return {
          passed,
          expected: 'non-empty tafsiliCode/tafsiliTitle/groupCode/kolCode',
          actual: {
            tafsiliCode: loanLine?.tafsiliCode ?? null,
            tafsiliTitle: loanLine?.tafsiliTitle ?? null,
            groupCode: loanLine?.groupCode ?? null,
            kolCode: loanLine?.kolCode ?? null
          }
        };
      }
    },
    {
      id: 'serializer_preserves_client_name',
      title: 'normalizeAccountingEntryRows preserves client_name for DB storage',
      category: 'serializer_roundtrip',
      severity: 'critical',
      check: (_f, r) => {
        const missing = r.serializedRows.filter(row => !row.client_name);
        return {
          passed: missing.length === 0,
          expected: 'all rows carry client_name',
          actual: `${missing.length}/${r.serializedRows.length} rows missing client_name`
        };
      }
    },
    {
      id: 'serializer_sets_loan_reference_type',
      title: 'normalizeAccountingEntryRows sets reference_type = LOAN for LOAN-* docs',
      category: 'serializer_roundtrip',
      severity: 'critical',
      check: (_f, r) => {
        const wrong = r.serializedRows.filter(row => row.document_number?.startsWith('LOAN-') && row.reference_type !== 'LOAN');
        return {
          passed: wrong.length === 0,
          expected: 'LOAN',
          actual: wrong.map(w => w.reference_type)
        };
      }
    }
  ]
};

const scenarios = [
  installmentOracleScenario,
  loanCarryingOracleScenario,
  latePenaltyScenario,
  coaContractScenario,
  loanTafsiliRoundTripScenario
];

const strictMode = process.argv.includes('--strict');
const report = await runScenarioSuite(scenarios, {
  packName: 'hubino-accounting-synthetic-pack',
  seed: 20261224,
  maxFailuresPerInvariant: 1
});

console.log(formatScenarioReportMarkdown(report));

if (report.criticalFailures > 0) {
  const findings = scenarioFailuresToFindings(report, 'accounting-core');
  console.log(`\nLoopGuard findings emitted: ${findings.length} (open regressions tracked in dev-prompts/26).`);
  if (strictMode) process.exit(2);
}
