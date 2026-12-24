import {
  AccountingEntry,
  BankAccount,
  Check,
  Client,
  EquityOwnershipPosition,
  FixedAssetRecord,
  FloatingTafsiliAccount,
  Installment,
  InventoryItem,
  Invoice,
  LoanContract,
  PayrollSlip,
  Project,
  Transaction
} from '../types';
import { CLIENT_CONTROL_ACCOUNT_CODES, getClientLedgerSummary } from './clientLedger';
import {
  calculateAccountingCycle,
  calculateInvoiceNetSalesAmount,
  calculateNetVatPayable,
  calculatePurchaseInputVat,
  calculateSalesOutputVat
} from './financialAccountingEngine';
import { calculateFloatingTafsiliStatement } from './floatingTafsiliEngine';
import { getProjectFinancialSummary } from './projectFinancials';
import { ITaxpayerInvoicePacket, validateVerhoeffChecksum } from './taxpayerEngine';
import { affectsProfitAndLoss } from './transactionAccounting';
import { getAccountPostingContract, getAllAccountMoeins } from './chartOfAccountsData';
import { resolveInvoiceFinancialSummary } from './calculations';
import { ensureValidUuid } from './accountingEntryNormalization';
import { buildBankAccountCardex } from './bankCardexEngine';

export type ReconciliationSeverity = 'pass' | 'warning' | 'critical';

export type ReconciliationDomain =
  | 'gl_core'
  | 'coding'
  | 'treasury'
  | 'clients'
  | 'floating_tafsili'
  | 'installments'
  | 'tax_vat'
  | 'payroll'
  | 'checks'
  | 'inventory'
  | 'equity'
  | 'projects'
  | 'reports_pnl'
  | 'fiscal_closing';

export interface CrossModuleCheckResult {
  id: string;
  domain: ReconciliationDomain;
  titleFa: string;
  status: ReconciliationSeverity;
  expectedValue?: number;
  actualValue?: number;
  discrepancy?: number;
  summaryFa: string;
  details: string[];
}

export interface CrossModuleAuditReport {
  tenantId: string;
  generatedAt: string;
  totalChecks: number;
  passedCount: number;
  warningCount: number;
  criticalCount: number;
  checks: CrossModuleCheckResult[];
}

export interface CrossModuleAuditInput {
  tenantId?: string;
  invoices?: Invoice[];
  transactions?: Transaction[];
  checks?: Check[];
  inventory?: InventoryItem[];
  bankAccounts?: BankAccount[];
  clients?: Client[];
  installments?: Installment[];
  loanContracts?: LoanContract[];
  projects?: Project[];
  accountingEntries?: AccountingEntry[];
  floatingTafsilis?: FloatingTafsiliAccount[];
  equityPositions?: EquityOwnershipPosition[];
  fixedAssets?: FixedAssetRecord[];
  payrollSlips?: PayrollSlip[];
  taxpayerPackets?: ITaxpayerInvoicePacket[];
}

const EPSILON = 0.05;

const round2 = (n: number): number => Math.round((Number(n) || 0) * 100) / 100;

const filterByTenant = <T extends { tenantId?: string }>(items: T[], tenantId?: string): T[] => {
  if (!tenantId || tenantId === 'all') return items;
  return items.filter(item => !item.tenantId || item.tenantId === tenantId);
};

const sumGlNetDebit = (entries: AccountingEntry[], predicate: (entry: AccountingEntry) => boolean): number =>
  entries.reduce((sum, entry) => {
    if (!predicate(entry)) return sum;
    return sum + (Number(entry.debit) || 0) - (Number(entry.credit) || 0);
  }, 0);

const sumGlNetCredit = (entries: AccountingEntry[], predicate: (entry: AccountingEntry) => boolean): number =>
  -sumGlNetDebit(entries, predicate);

const isTreasuryAccountCode = (code: string | undefined): boolean =>
  Boolean(code && (code.startsWith('10101') || code.startsWith('10102')));

export function runCrossModuleReconciliation(input: CrossModuleAuditInput): CrossModuleAuditReport {
  const tenantId = input.tenantId || 'tenant-main';
  const invoices = filterByTenant(input.invoices || [], tenantId).filter(inv => !inv.is_deleted);
  const transactions = filterByTenant(input.transactions || [], tenantId);
  const checks = filterByTenant(input.checks || [], tenantId);
  const inventory = filterByTenant(input.inventory || [], tenantId);
  const bankAccounts = filterByTenant(input.bankAccounts || [], tenantId);
  const clients = filterByTenant(input.clients || [], tenantId).filter(c => !c.is_deleted);
  const installments = filterByTenant(input.installments || [], tenantId);
  const loanContracts = filterByTenant(input.loanContracts || [], tenantId);
  const projects = filterByTenant(input.projects || [], tenantId);
  const entries = filterByTenant(input.accountingEntries || [], tenantId);
  const floatingTafsilis = filterByTenant(input.floatingTafsilis || [], tenantId);
  const equityPositions = filterByTenant(input.equityPositions || [], tenantId);
  const fixedAssets = filterByTenant(input.fixedAssets || [], tenantId);
  const payrollSlips = (input.payrollSlips || []).filter(
    slip => !tenantId || tenantId === 'all' || !(slip as any).tenantId || (slip as any).tenantId === tenantId
  );
  const taxpayerPackets = filterByTenant(input.taxpayerPackets || [], tenantId);

  const results: CrossModuleCheckResult[] = [];
  const knownMoeinCodes = new Set(getAllAccountMoeins().map(m => m.code));

  // 1. توازن پایه دفتر کل و تمام اسناد
  const totalDebit = round2(entries.reduce((sum, e) => sum + (Number(e.debit) || 0), 0));
  const totalCredit = round2(entries.reduce((sum, e) => sum + (Number(e.credit) || 0), 0));
  const glDiff = round2(Math.abs(totalDebit - totalCredit));
  const docImbalances: string[] = [];
  const byDoc = new Map<string, { debit: number; credit: number }>();
  entries.forEach(entry => {
    const doc = entry.documentNumber || 'NO-DOC';
    const current = byDoc.get(doc) || { debit: 0, credit: 0 };
    current.debit += Number(entry.debit) || 0;
    current.credit += Number(entry.credit) || 0;
    byDoc.set(doc, current);
  });
  byDoc.forEach((totals, doc) => {
    const d = Math.abs(totals.debit - totals.credit);
    if (d > EPSILON) {
      docImbalances.push(`سند ${doc}: اختلاف ${round2(d).toLocaleString('fa-IR')}`);
    }
  });
  results.push({
    id: 'gl_double_entry_balance',
    domain: 'gl_core',
    titleFa: 'توازن کل و سندبه‌سند دفتر کل (Double-Entry)',
    status: glDiff <= EPSILON && docImbalances.length === 0 ? 'pass' : 'critical',
    expectedValue: totalDebit,
    actualValue: totalCredit,
    discrepancy: glDiff,
    summaryFa:
      glDiff <= EPSILON && docImbalances.length === 0
        ? `تمامی ${byDoc.size} سند و ${entries.length} آرتیکل دقیقاً تراز هستند.`
        : `ناترازی در ${docImbalances.length} سند دفتر کل شناسایی شد.`,
    details: docImbalances.slice(0, 10)
  });

  // 2. سلامت کدینگ سرفصل‌ها (کشف کدهای قدیمی ۳رقمی یا خط‌تیره‌دار)
  const nonStandardCodes = new Map<string, number>();
  entries.forEach(entry => {
    const code = (entry.accountCode || '').trim();
    if (!code || !/^\d{5}$/.test(code) || !knownMoeinCodes.has(code)) {
      nonStandardCodes.set(code || '(خالی)', (nonStandardCodes.get(code || '(خالی)') || 0) + 1);
    }
  });
  const codingDetails = Array.from(nonStandardCodes.entries()).map(
    ([code, count]) => `کد غیراستاندارد «${code}» در ${count} آرتیکل (تداخل احتمالی با کدینگ ۵رقمی)`
  );
  results.push({
    id: 'chart_of_accounts_coding',
    domain: 'coding',
    titleFa: 'یکپارچگی کدینگ ۵رقمی دفتر کل (بدون کد قدیمی یا متداخل)',
    status: codingDetails.length === 0 ? 'pass' : 'warning',
    discrepancy: codingDetails.length,
    summaryFa:
      codingDetails.length === 0
        ? 'تمامی آرتیکل‌ها از کدینگ ۵رقمی استاندارد هابینو تبعیت می‌کنند.'
        : `${codingDetails.length} کد معین غیراستاندارد یا ۳رقمی در آرتیکل‌ها مشاهده شد.`,
    details: codingDetails
  });

  // 3. تطبیق خزانه (صندوق‌ها و بانک‌ها) با دفتر کل (10101 و 10102)
  const cashAccountsTotal = round2(
    bankAccounts
      .filter(b => b.accountType === 'cash' || (!b.accountType && b.accountCode === '10101'))
      .reduce((sum, b) => sum + (Number(b.balance) || 0), 0)
  );
  const bankAccountsTotal = round2(
    bankAccounts
      .filter(b => !(b.accountType === 'cash' || (!b.accountType && b.accountCode === '10101')))
      .reduce((sum, b) => sum + (Number(b.balance) || 0), 0)
  );
  const glCashBalance = round2(sumGlNetDebit(entries, e => e.accountCode === '10101'));
  const glBankBalance = round2(sumGlNetDebit(entries, e => e.accountCode === '10102'));
  const treasuryTotal = round2(cashAccountsTotal + bankAccountsTotal);
  const glTreasuryTotal = round2(glCashBalance + glBankBalance);
  const treasuryDiff = round2(Math.abs(treasuryTotal - glTreasuryTotal));
  const cashDiff = round2(Math.abs(cashAccountsTotal - glCashBalance));
  const bankDiff = round2(Math.abs(bankAccountsTotal - glBankBalance));
  const treasuryDetails: string[] = [];
  if (cashDiff > EPSILON) {
    treasuryDetails.push(`اختلاف صندوق (۱۰۱۰۱): خزانه ${cashAccountsTotal.toLocaleString('fa-IR')} در برابر دفتر کل ${glCashBalance.toLocaleString('fa-IR')}`);
  }
  if (bankDiff > EPSILON) {
    treasuryDetails.push(`اختلاف بانک (۱۰۱۰۲): خزانه ${bankAccountsTotal.toLocaleString('fa-IR')} در برابر دفتر کل ${glBankBalance.toLocaleString('fa-IR')}`);
  }
  results.push({
    id: 'treasury_vs_gl',
    domain: 'treasury',
    titleFa: 'تطبیق موجودی واقعی صندوق‌ها و بانک‌ها با حساب‌های ۱۰۱۰۱ و ۱۰۱۰۲',
    status: entries.length === 0 ? 'pass' : (treasuryDiff <= EPSILON && cashDiff <= EPSILON && bankDiff <= EPSILON ? 'pass' : 'critical'),
    expectedValue: treasuryTotal,
    actualValue: glTreasuryTotal,
    discrepancy: treasuryDiff,
    summaryFa:
      treasuryDetails.length === 0
        ? 'مانده صندوق‌ها و کارت‌های بانکی با حساب‌های ۱۰۱۰۱ و ۱۰۱۰۲ دفتر کل ۱۰۰٪ منطبق است.'
        : 'مغایرت بین موجودی کارت‌های خزانه و مانده دفتر کل شناسایی شد.',
    details: treasuryDetails
  });

  // Unstamped treasury entries are treated as legacy; all newly-created treasury lines must identify their bank/fund.
  const bankCardexDetails: string[] = [];
  let maxBankCardexDiff = 0;
  for (const account of bankAccounts) {
    const cardex = buildBankAccountCardex(account, {
      transactions,
      accountingEntries: entries,
      checks,
      bankAccounts,
      clients
    });
    const difference = round2(Math.abs(cardex.openingDiff));
    if (difference > EPSILON) {
      maxBankCardexDiff = Math.max(maxBankCardexDiff, difference);
      bankCardexDetails.push(
        `${account.bankName}: مانده کارت ${round2(Number(account.balance) || 0).toLocaleString('fa-IR')}، جمع کارتکس ${round2(cardex.computedBalance).toLocaleString('fa-IR')}، اختلاف ${round2(cardex.openingDiff).toLocaleString('fa-IR')}.`
      );
    }
  }
  const missingNewTreasuryTafsilis = entries.filter(entry =>
    isTreasuryAccountCode(entry.accountCode) &&
    Boolean(entry.created_at) &&
    (!entry.tafsiliCode || entry.tafsiliType !== 'bank_fund')
  );
  missingNewTreasuryTafsilis.forEach(entry => {
    bankCardexDetails.push(
      `سند جدید ${entry.documentNumber}: آرتیکل ${entry.accountCode} فاقد تفصیلی معتبر صندوق/بانک است.`
    );
  });
  results.push({
    id: 'bank_cardex_parity',
    domain: 'treasury',
    titleFa: 'برابری کارتکس تفصیلی تک‌تک حساب‌های بانک و صندوق',
    status: bankCardexDetails.length === 0 ? 'pass' : 'critical',
    discrepancy: maxBankCardexDiff || bankCardexDetails.length,
    summaryFa: bankCardexDetails.length === 0
      ? `کارتکس هر ${bankAccounts.length} حساب بانکی/صندوق با مانده ثبت‌شده برابر است و آرتیکل‌های جدید تفصیلی معتبر دارند.`
      : `${bankCardexDetails.length} مغایرت کارتکس بانک/صندوق یا تفصیلی خزانه شناسایی شد.`,
    details: bankCardexDetails.slice(0, 20)
  });

  // 4. تطبیق کاردکس طرف‌حساب‌ها با client.balance و تراز معین‌های کنترل
  const clientControlGlNet = round2(sumGlNetDebit(entries, e => CLIENT_CONTROL_ACCOUNT_CODES.has(e.accountCode)));
  let sumCardexBalance = 0;
  let sumCachedClientBalance = 0;
  const clientBalanceDrifts: string[] = [];
  clients.forEach(client => {
    const ledger = getClientLedgerSummary(entries, client.id, client.name, tenantId);
    const cardexBal = ledger.entries.length > 0 ? round2(ledger.balance) : round2(Number(client.balance) || 0);
    const cachedBal = round2(Number(client.balance) || 0);
    sumCardexBalance += cardexBal;
    sumCachedClientBalance += cachedBal;
    if (ledger.entries.length > 0 && Math.abs(cardexBal - cachedBal) > EPSILON) {
      clientBalanceDrifts.push(
        `${client.name}: کاردکس دفتر کل ${cardexBal.toLocaleString('fa-IR')} ≠ فیلد balance (${cachedBal.toLocaleString('fa-IR')})`
      );
    }
  });
  sumCardexBalance = round2(sumCardexBalance);
  const clientGlDiff = round2(Math.abs(sumCardexBalance - clientControlGlNet));
  if (clientGlDiff > EPSILON) {
    clientBalanceDrifts.push(
      `مجموع کاردکس طرف‌حساب‌ها (${sumCardexBalance.toLocaleString('fa-IR')}) با مانده خالص معین‌های کنترل دفتر کل (${clientControlGlNet.toLocaleString('fa-IR')}) برابر نیست (احتمال وجود آرتیکل بدون clientId).`
    );
  }
  results.push({
    id: 'clients_cardex_vs_gl',
    domain: 'clients',
    titleFa: 'تطبیق کاردکس طرف‌حساب‌ها با فیلد balance و معین‌های کنترل دفتر کل',
    status: clientBalanceDrifts.length === 0 ? 'pass' : 'critical',
    expectedValue: clientControlGlNet,
    actualValue: sumCardexBalance,
    discrepancy: round2(Math.abs(sumCardexBalance - sumCachedClientBalance) + clientGlDiff),
    summaryFa:
      clientBalanceDrifts.length === 0
        ? `کاردکس هر ${clients.length} طرف‌حساب با مانده ذخیره شده و تراز معین‌های کنترل کاملاً هم‌خوان است.`
        : `${clientBalanceDrifts.length} مورد رانش بین کاردکس طرف‌حساب، فیلد balance یا دفتر کل کشف شد.`,
    details: clientBalanceDrifts.slice(0, 10)
  });

  // 5. تطبیق کاردکس تفصیلی شناور با کاردکس طرف‌حساب‌ها
  const tafsiliDrifts: string[] = [];
  let maxTafsiliDiff = 0;
  floatingTafsilis.forEach(tf => {
    const stmt = calculateFloatingTafsiliStatement(tf, entries);
    if ((tf.type === 'client' || tf.type === 'supplier') && tf.entityId) {
      const client = clients.find(c => c.id === tf.entityId);
      const ledger = getClientLedgerSummary(entries, tf.entityId, client?.name || tf.title, tenantId);
      const diff = round2(Math.abs(stmt.netBalance - ledger.balance));
      if (diff > EPSILON) {
        maxTafsiliDiff = Math.max(maxTafsiliDiff, diff);
        tafsiliDrifts.push(
          `تفصیلی «${tf.title}» (${tf.code}): کاردکس تفصیلی شناور ${round2(stmt.netBalance).toLocaleString('fa-IR')} ≠ کاردکس طرف‌حساب ${round2(ledger.balance).toLocaleString('fa-IR')}`
        );
      }
    }
    if (tf.type === 'bank_fund') {
      const polluted = stmt.entries.filter(e => !['10101', '10102'].includes(e.accountCode));
      if (polluted.length > 0) {
        tafsiliDrifts.push(`تفصیلی صندوق/بانک «${tf.title}» دارای ${polluted.length} آرتیکل غیرخزانه‌ای است.`);
      }
    }
  });
  results.push({
    id: 'floating_tafsili_parity',
    domain: 'floating_tafsili',
    titleFa: 'هم‌خوانی کاردکس تفصیلی شناور با کاردکس طرف‌حساب‌ها (منبع واحد حقیقت)',
    status: tafsiliDrifts.length === 0 ? 'pass' : 'critical',
    discrepancy: maxTafsiliDiff,
    summaryFa:
      tafsiliDrifts.length === 0
        ? `تمامی ${floatingTafsilis.length} حساب تفصیلی شناور با کاردکس طرف‌حساب‌ها و معین‌های استاندارد هم‌خوانی ۱۰۰٪ دارند.`
        : `${tafsiliDrifts.length} مغایرت بین کاردکس تفصیلی شناور و کاردکس طرف‌حساب‌ها شناسایی شد.`,
    details: tafsiliDrifts.slice(0, 10)
  });

  // 6. تطبیق ماژول اقساط با فاکتورها، بهره تحقق‌نیافته (20501/20502) و درآمد اقساط (40104/40105)
  const installmentDetails: string[] = [];
  let maxInstallmentDiff = 0;
  const installmentByInvoice = new Map<string, Installment[]>();
  installments.forEach(inst => {
    const list = installmentByInvoice.get(inst.invoiceId) || [];
    list.push(inst);
    installmentByInvoice.set(inst.invoiceId, list);
  });
  installmentByInvoice.forEach((list, invoiceId) => {
    const inv = invoices.find(i => i.id === invoiceId);
    if (!inv) {
      installmentDetails.push(`اقساط متصل به فاکتور ${invoiceId} فاقد فاکتور متناظر هستند.`);
      return;
    }
    const remainingInst = round2(list.reduce((s, item) => s + Math.max(0, (Number(item.amount) || 0) - (Number(item.paidAmount) || 0)), 0));
    const invRemaining = round2(Number(inv.remainingAmount) || 0);
    const diff = round2(Math.abs(remainingInst - invRemaining));
    if (diff > EPSILON) {
      maxInstallmentDiff = Math.max(maxInstallmentDiff, diff);
      installmentDetails.push(
        `فاکتور اقساطی ${inv.invoiceNumber}: مانده اقساط (${remainingInst.toLocaleString('fa-IR')}) ≠ مانده فاکتور (${invRemaining.toLocaleString('fa-IR')})`
      );
    }
  });
  const expectedUnearnedInterest = round2(
    installments.reduce((s, i) => s + Math.max(0, (Number(i.interestAmount) || 0) - (Number(i.paidInterestAmount) || 0)), 0)
  );
  const expectedUnearnedFee = round2(
    installments.reduce((s, i) => s + Math.max(0, (Number(i.serviceFeeAmount) || 0) - (Number(i.paidServiceFeeAmount) || 0)), 0)
  );
  const expectedEarnedInterest = round2(installments.reduce((s, i) => s + (Number(i.paidInterestAmount) || 0), 0));
  const expectedEarnedFee = round2(installments.reduce((s, i) => s + (Number(i.paidServiceFeeAmount) || 0), 0));

  const glUnearnedInterest = round2(sumGlNetCredit(entries, e => e.accountCode === '20501'));
  const glUnearnedFee = round2(sumGlNetCredit(entries, e => e.accountCode === '20502'));
  const glEarnedInterest = round2(sumGlNetCredit(entries, e => e.accountCode === '40104'));
  const glEarnedFee = round2(sumGlNetCredit(entries, e => e.accountCode === '40105'));

  if (Math.abs(expectedUnearnedInterest - glUnearnedInterest) > EPSILON) {
    maxInstallmentDiff = Math.max(maxInstallmentDiff, round2(Math.abs(expectedUnearnedInterest - glUnearnedInterest)));
    installmentDetails.push(
      `بهره تحقق‌نیافته (۲۰۵۰۱): جدول اقساط ${expectedUnearnedInterest.toLocaleString('fa-IR')} ≠ دفتر کل ${glUnearnedInterest.toLocaleString('fa-IR')}`
    );
  }
  if (Math.abs(expectedUnearnedFee - glUnearnedFee) > EPSILON) {
    maxInstallmentDiff = Math.max(maxInstallmentDiff, round2(Math.abs(expectedUnearnedFee - glUnearnedFee)));
    installmentDetails.push(
      `کارمزد تحقق‌نیافته (۲۰۵۰۲): جدول اقساط ${expectedUnearnedFee.toLocaleString('fa-IR')} ≠ دفتر کل ${glUnearnedFee.toLocaleString('fa-IR')}`
    );
  }
  if (Math.abs(expectedEarnedInterest - glEarnedInterest) > EPSILON) {
    maxInstallmentDiff = Math.max(maxInstallmentDiff, round2(Math.abs(expectedEarnedInterest - glEarnedInterest)));
    installmentDetails.push(
      `درآمد بهره اقساط تحقق‌یافته (۴۰۱۰۴): جدول اقساط ${expectedEarnedInterest.toLocaleString('fa-IR')} ≠ دفتر کل ${glEarnedInterest.toLocaleString('fa-IR')}`
    );
  }
  if (Math.abs(expectedEarnedFee - glEarnedFee) > EPSILON) {
    maxInstallmentDiff = Math.max(maxInstallmentDiff, round2(Math.abs(expectedEarnedFee - glEarnedFee)));
    installmentDetails.push(
      `درآمد کارمزد اقساط تحقق‌یافته (۴۰۱۰۵): جدول اقساط ${expectedEarnedFee.toLocaleString('fa-IR')} ≠ دفتر کل ${glEarnedFee.toLocaleString('fa-IR')}`
    );
  }

  results.push({
    id: 'installments_vs_gl',
    domain: 'installments',
    titleFa: 'تطبیق اقساط با مانده فاکتورها، بهره تحقق‌نیافته (۲۰۵۰۱/۲۰۵۰۲) و درآمد اقساط (۴۰۱۰۴/۴۰۱۰۵)',
    status: installmentDetails.length === 0 ? 'pass' : 'critical',
    expectedValue: round2(expectedUnearnedInterest + expectedEarnedInterest + expectedUnearnedFee + expectedEarnedFee),
    actualValue: round2(glUnearnedInterest + glEarnedInterest + glUnearnedFee + glEarnedFee),
    discrepancy: maxInstallmentDiff,
    summaryFa:
      installmentDetails.length === 0
        ? `اقساط (${installments.length} قسط) با مانده فاکتورها و سرفصل‌های ۲۰۵۰۱/۲۰۵۰۲ و ۴۰۱۰۴/۴۰۱۰۵ کاملاً تطبیق دارد.`
        : `${installmentDetails.length} مغایرت در تطبیق اقساط و دفتر کل یافت شد.`,
    details: installmentDetails
  });

  // 7. تطبیق مالیات بر ارزش افزوده (20301) و سامانه مودیان
  const expectedOutputVat = round2(calculateSalesOutputVat(invoices));
  const expectedInputVat = round2(calculatePurchaseInputVat(invoices));
  const expectedNetVat = round2(calculateNetVatPayable(invoices));
  const glNetVat = round2(sumGlNetCredit(entries, e => e.accountCode === '20301'));
  const vatDiff = round2(Math.abs(expectedNetVat - glNetVat));
  const taxDetails: string[] = [];
  if (vatDiff > EPSILON) {
    taxDetails.push(
      `اختلاف خالص ارزش افزوده (۲۰۳۰۱): خالص محاسبه‌شده فاکتورها ${expectedNetVat.toLocaleString('fa-IR')} (فروش ${expectedOutputVat.toLocaleString('fa-IR')} - خرید ${expectedInputVat.toLocaleString('fa-IR')}) ≠ دفتر کل ${glNetVat.toLocaleString('fa-IR')}`
    );
  }
  taxpayerPackets.forEach(pkt => {
    const h = pkt.header;
    if (!validateVerhoeffChecksum(h.taxId)) {
      taxDetails.push(`چکسام ورهوف شناسه مالیاتی ${h.taxId} نامعتبر است.`);
    }
    if (Math.abs((h.capRial + h.inspRial) - h.tvamRial) > 1) {
      taxDetails.push(`جمع مبلغ مشمول و مالیات در صورتحساب مودیان ${h.inno} تراز نیست.`);
    }
  });
  results.push({
    id: 'tax_vat_and_taxpayer',
    domain: 'tax_vat',
    titleFa: 'تطبیق مالیات ارزش افزوده (۲۰۳۰۱) با فاکتورهای خرید/فروش و صحت سامانه مودیان',
    status: vatDiff > EPSILON || taxpayerPackets.some(p => !validateVerhoeffChecksum(p.header.taxId))
      ? 'critical'
      : (taxDetails.length > 0 ? 'warning' : 'pass'),
    expectedValue: expectedNetVat,
    actualValue: glNetVat,
    discrepancy: vatDiff,
    summaryFa:
      vatDiff <= EPSILON && taxDetails.length === 0
        ? 'مالیات بر ارزش افزوده فروش و اعتبار مالیاتی خرید در دفتر کل (۲۰۳۰۱) و سامانه مودیان ۱۰۰٪ منطبق است.'
        : vatDiff > EPSILON
          ? 'مغایرت بین مالیات ارزش افزوده فاکتورها و سرفصل ۲۰۳۰۱ شناسایی شد.'
          : 'مالیات در دفتر کل تراز است اما گزارش نمایشی خالص اعتبار خرید را لحاظ نمی‌کند.',
    details: taxDetails
  });

  // 8. تطبیق حقوق، بیمه و مالیات حقوق (Payroll Tax & SSO)
  const payrollDetails: string[] = [];
  const totalSlipTax = round2(payrollSlips.reduce((s, sl) => s + (Number(sl.incomeTax) || 0), 0));
  const totalSlipSso = round2(payrollSlips.reduce((s, sl) => s + (Number(sl.totalInsurance30Percent) || 0), 0));
  const hasLegacyPayrollCodes = entries.some(e => ['401', '402', '403', '801', '802'].includes(e.accountCode));
  if (hasLegacyPayrollCodes) {
    payrollDetails.push(
      'سند حقوق از کدهای قدیمی سه‌رقمی (۴۰۱/۴۰۲/۴۰۳/۸۰۱/۸۰۲) استفاده می‌کند که با گروه ۴ درآمدها در محاسبه سودوزیان تداخل دارد (به‌جای کدینگ استاندارد ۲۰۳۰۲/۲۰۳۰۳/۲۰۴۰۱/۶۰۱۰۱).'
    );
  }
  if (payrollSlips.length > 0) {
    const glPayrollTax = round2(sumGlNetCredit(entries, e => e.accountCode === '402' || e.accountCode === '20303'));
    const glPayrollSso = round2(sumGlNetCredit(entries, e => e.accountCode === '401' || e.accountCode === '20302'));
    if (Math.abs(totalSlipTax - glPayrollTax) > EPSILON) {
      payrollDetails.push(`مالیات حقوق فیش‌ها (${totalSlipTax.toLocaleString('fa-IR')}) ≠ دفتر کل (${glPayrollTax.toLocaleString('fa-IR')})`);
    }
    if (Math.abs(totalSlipSso - glPayrollSso) > EPSILON) {
      payrollDetails.push(`بیمه ۳۰٪ فیش‌ها (${totalSlipSso.toLocaleString('fa-IR')}) ≠ دفتر کل (${glPayrollSso.toLocaleString('fa-IR')})`);
    }
  }
  results.push({
    id: 'payroll_tax_sso',
    domain: 'payroll',
    titleFa: 'تطبیق مالیات حقوق، بیمه ۳۰٪ و کدینگ اسناد دستمزد',
    status: payrollDetails.some(d => d.includes('≠')) ? 'critical' : (payrollDetails.length > 0 ? 'warning' : 'pass'),
    expectedValue: round2(totalSlipTax + totalSlipSso),
    discrepancy: payrollDetails.length,
    summaryFa:
      payrollDetails.length === 0
        ? 'اسناد حقوق، مالیات تکلیفی حقوق و بیمه تأمین اجتماعی منطبق و بدون تداخل کدینگ است.'
        : 'مغایرت یا تداخل کدینگ ۳رقمی در اسناد حقوق و مالیات حقوق شناسایی شد.',
    details: payrollDetails
  });

  // 9. تطبیق چک‌های در جریان با سرفصل‌های 10202 و 20102
  const pendingReceivableChecks = round2(
    checks.filter(c => c.type === 'receivable' && c.status === 'pending').reduce((s, c) => s + (Number(c.amount) || 0), 0)
  );
  const pendingPayableChecks = round2(
    checks.filter(c => c.type === 'payable' && c.status === 'pending').reduce((s, c) => s + (Number(c.amount) || 0), 0)
  );
  const glRecChecks = round2(sumGlNetDebit(entries, e => e.accountCode === '10202'));
  const glPayChecks = round2(sumGlNetCredit(entries, e => e.accountCode === '20102'));
  const checkDetails: string[] = [];
  if (entries.length > 0 && Math.abs(pendingReceivableChecks - glRecChecks) > EPSILON) {
    checkDetails.push(`چک‌های دریافتنی در جریان: لیست چک‌ها ${pendingReceivableChecks.toLocaleString('fa-IR')} ≠ سرفصل ۱۰۲۰۲ (${glRecChecks.toLocaleString('fa-IR')})`);
  }
  if (entries.length > 0 && Math.abs(pendingPayableChecks - glPayChecks) > EPSILON) {
    checkDetails.push(`چک‌های پرداختنی در جریان: لیست چک‌ها ${pendingPayableChecks.toLocaleString('fa-IR')} ≠ سرفصل ۲۰۱۰۲ (${glPayChecks.toLocaleString('fa-IR')})`);
  }
  results.push({
    id: 'checks_vs_gl',
    domain: 'checks',
    titleFa: 'تطبیق چک‌های صیادی در جریان با حساب‌های ۱۰۲۰۲ و ۲۰۱۰۲',
    status: checkDetails.length === 0 ? 'pass' : 'critical',
    expectedValue: round2(pendingReceivableChecks - pendingPayableChecks),
    actualValue: round2(glRecChecks - glPayChecks),
    discrepancy: round2(Math.abs(pendingReceivableChecks - glRecChecks) + Math.abs(pendingPayableChecks - glPayChecks)),
    summaryFa:
      checkDetails.length === 0
        ? 'مانده چک‌های دریافتنی و پرداختنی در جریان با دفتر کل ۱۰۰٪ برابر است.'
        : 'اختلاف بین وضعیت چک‌ها و حساب‌های ۱۰۲۰۲ / ۲۰۱۰۲ کشف شد.',
    details: checkDetails
  });

  // 10. تطبیق انبار و موجودی کالا با 10301
  const negativeStockItems = inventory.filter(i => (Number(i.stock) || 0) < 0);
  const inventoryValuation = round2(
    inventory.reduce((s, item) => s + Math.max(0, Number(item.stock) || 0) * (Number(item.buyPrice) || 0), 0)
  );
  const glInventoryBalance = round2(sumGlNetDebit(entries, e => e.accountCode === '10301'));
  const invDetails: string[] = negativeStockItems.map(
    i => `موجودی منفی در کالا: ${i.name} (${i.stock})`
  );
  const hasInvGl = entries.some(e => e.accountCode === '10301');
  const invDiff = hasInvGl ? round2(Math.abs(inventoryValuation - glInventoryBalance)) : 0;
  if (hasInvGl && invDiff > EPSILON) {
    invDetails.push(
      `ارزش دفتری انبار (${inventoryValuation.toLocaleString('fa-IR')}) با مانده سرفصل ۱۰۳۰۱ (${glInventoryBalance.toLocaleString('fa-IR')}) تفاوت دارد.`
    );
  }
  results.push({
    id: 'inventory_vs_gl',
    domain: 'inventory',
    titleFa: 'تطبیق کاردکس ریالی انبار با سرفصل ۱۰۳۰۱ و کنترل موجودی منفی',
    status: negativeStockItems.length > 0 ? 'critical' : (invDiff > EPSILON ? 'warning' : 'pass'),
    expectedValue: inventoryValuation,
    actualValue: glInventoryBalance,
    discrepancy: invDiff,
    summaryFa:
      invDetails.length === 0
        ? 'موجودی ریالی انبار با سرفصل ۱۰۳۰۱ منطبق و بدون موجودی منفی است.'
        : 'مغایرت یا موجودی منفی در انبار مشاهده شد.',
    details: invDetails
  });

  // 11. تطبیق سرمایه شرکا و حقوق صاحبان سهام با 30101 و 30104
  const eqDetails: string[] = [];
  const totalCommitted = round2(equityPositions.reduce((s, p) => s + (Number(p.committedCapital) || 0), 0));
  const totalUnpaid = round2(equityPositions.reduce((s, p) => s + Math.max(0, (Number(p.committedCapital) || 0) - (Number(p.paidCapital) || 0)), 0));
  const glShareCapital = round2(sumGlNetCredit(entries, e => e.accountCode === '30101'));
  const glUncalledCapital = round2(sumGlNetDebit(entries, e => e.accountCode === '30104'));
  if (equityPositions.length > 0 && Math.abs(totalCommitted - glShareCapital) > EPSILON) {
    eqDetails.push(`جمع سرمایه ثبتی مالکان (${totalCommitted.toLocaleString('fa-IR')}) ≠ مانده ۳۰۱۰۱ (${glShareCapital.toLocaleString('fa-IR')})`);
  }
  if (equityPositions.length > 0 && Math.abs(totalUnpaid - glUncalledCapital) > EPSILON) {
    eqDetails.push(`جمع تعهد پرداخت‌نشده (${totalUnpaid.toLocaleString('fa-IR')}) ≠ مانده ۳۰۱۰۴ (${glUncalledCapital.toLocaleString('fa-IR')})`);
  }
  const pollutedEquityCash = entries.filter(
    e => ['10101', '10102'].includes(e.accountCode) && e.documentNumber?.startsWith('DOC-EQT-') && e.tafsiliType === 'partner'
  );
  if (pollutedEquityCash.length > 0) {
    eqDetails.push(`${pollutedEquityCash.length} آرتیکل نقدی سرمایه دارای تفصیلی partner به‌جای bank_fund هستند.`);
  }
  results.push({
    id: 'equity_vs_gl',
    domain: 'equity',
    titleFa: 'تطبیق سرمایه شرکا (۳۰۱۰۱/۳۰۱۰۴) و تفکیک تفصیلی بانک از شریک',
    status: eqDetails.length === 0 ? 'pass' : 'critical',
    expectedValue: totalCommitted,
    actualValue: glShareCapital,
    discrepancy: round2(Math.abs(totalCommitted - glShareCapital) + Math.abs(totalUnpaid - glUncalledCapital)),
    summaryFa:
      eqDetails.length === 0
        ? 'دفتر مالکیت سرمایه با سرفصل‌های ۳۰۱۰۱/۳۰۱۰۴ و تفصیلی‌های bank_fund/partner منطبق است.'
        : 'مغایرت در مانده سرمایه یا برچسب تفصیلی اسناد سرمایه یافت شد.',
    details: eqDetails
  });

  // 12. تطبیق پروژه‌ها (تگ‌محور) و تطبیق سودوزیان داشبورد/گزارش‌ها با دفتر کل
  const projectDetails: string[] = [];
  projects.forEach(p => {
    const summary = getProjectFinancialSummary(p.id, entries);
    if (typeof p.totalIncome === 'number' && Math.abs(p.totalIncome - summary.income) > EPSILON && summary.ledgerLineCount > 0) {
      projectDetails.push(`پروژه «${p.title}»: درآمد ذخیره‌شده (${p.totalIncome.toLocaleString('fa-IR')}) ≠ گردش برچسب پروژه در دفتر کل (${summary.income.toLocaleString('fa-IR')})`);
    }
  });
  results.push({
    id: 'projects_tag_consistency',
    domain: 'projects',
    titleFa: 'هم‌خوانی گزارش پروژه‌ها با برچسب پروژه در دفتر کل',
    status: projectDetails.length === 0 ? 'pass' : 'warning',
    discrepancy: projectDetails.length,
    summaryFa:
      projectDetails.length === 0
        ? 'درآمد و هزینه پروژه‌ها با اسناد برچسب‌خورده در دفتر کل هم‌خوان است.'
        : 'اختلاف بین خلاصه کش‌شده پروژه و اسناد دارای projectTag مشاهده شد.',
    details: projectDetails
  });

  // 13. تطبیق صورت سودوزیان داشبورد و گزارش‌ها (calculateAccountingCycle) با دفتر کل
  const cycle = calculateAccountingCycle({
    invoices,
    transactions,
    inventory,
    projects,
    checks,
    bankAccounts,
    clients,
    installments,
    accountingEntries: entries
  });
  const glRevenue = round2(sumGlNetCredit(entries, e => {
    const section = getAccountPostingContract(e.accountCode)?.statementSection;
    return section === 'revenue' || section === 'other_income';
  }));
  const glCogs = round2(sumGlNetDebit(entries, e => getAccountPostingContract(e.accountCode)?.statementSection === 'cogs'));
  const glOpex = round2(sumGlNetDebit(entries, e => {
    const section = getAccountPostingContract(e.accountCode)?.statementSection;
    return section === 'opex' || section === 'finance_cost';
  }));
  const glNetProfit = round2(glRevenue - glCogs - glOpex);
  const pnlDetails: string[] = [];

  const nonPnlIncomeTxs = transactions.filter(
    t => t.type === 'income' && !t.relatedInvoiceId && !affectsProfitAndLoss(t)
  );
  const expectedCleanOtherIncomes = round2(
    transactions
      .filter(t => t.type === 'income' && !t.relatedInvoiceId && affectsProfitAndLoss(t))
      .reduce((s, t) => s + (Number(t.amount) || 0), 0) +
      (installments.length > 0 ? expectedEarnedInterest + expectedEarnedFee : Math.max(0, glEarnedInterest + glEarnedFee))
  );
  if (nonPnlIncomeTxs.length > 0 && Math.abs(cycle.pnl.otherIncomes - expectedCleanOtherIncomes) > EPSILON) {
    const leakedIncome = round2(cycle.pnl.otherIncomes - expectedCleanOtherIncomes);
    pnlDetails.push(
      `نشت به سودوزیان داشبورد/گزارش‌ها: مبلغ ${leakedIncome.toLocaleString('fa-IR')} از تراکنش‌های غیرسودوزیانی در محاسبه otherIncomes وارد شده‌اند.`
    );
  }
  const nonPnlExpenseTxs = transactions.filter(
    t => t.type === 'expense' && !t.relatedInvoiceId && !affectsProfitAndLoss(t)
  );
  const nonOperatingExpenseKeywords = ['خرید کالا', 'موجودی کالا', 'سرمایه‌گذاری', 'برداشت مالک', 'انتقال'];
  const expectedCleanOpex = round2(
    transactions
      .filter(t => t.type === 'expense' && !t.relatedInvoiceId && affectsProfitAndLoss(t))
      .filter(t => {
        const desc = (t.description || '').toLowerCase();
        const cat = (t.category || '').toLowerCase();
        return !nonOperatingExpenseKeywords.some(kw => desc.includes(kw) || cat.includes(kw));
      })
      .reduce((s, t) => s + (Number(t.amount) || 0), 0)
  );
  if (nonPnlExpenseTxs.length > 0 && Math.abs(cycle.pnl.operatingExpenses - expectedCleanOpex) > EPSILON) {
    const leakedExpense = round2(cycle.pnl.operatingExpenses - expectedCleanOpex);
    pnlDetails.push(
      `نشت به هزینه‌های داشبورد/گزارش‌ها: مبلغ ${leakedExpense.toLocaleString('fa-IR')} از تراکنش‌های غیرهزینه‌ای وارد هزینه‌ها شده‌اند.`
    );
  }
  if (glEarnedInterest + glEarnedFee > 0 && Math.abs(cycle.pnl.netProfit - glNetProfit) > EPSILON) {
    pnlDetails.push(
      `اختلاف سود خالص: موتور گزارش‌ها (${round2(cycle.pnl.netProfit).toLocaleString('fa-IR')}) ≠ دفتر کل (${glNetProfit.toLocaleString('fa-IR')}) — احتمال نادیده‌گرفتن درآمد بهره/کارمزد اقساط یا نشت تراکنش‌های غیرعملیاتی.`
    );
  } else if (entries.length > 0 && Math.abs(cycle.pnl.netProfit - glNetProfit) > EPSILON) {
    pnlDetails.push(
      `اختلاف سود خالص داشبورد/گزارش‌ها (${round2(cycle.pnl.netProfit).toLocaleString('fa-IR')}) با سود خالص دفتر کل (${glNetProfit.toLocaleString('fa-IR')}).`
    );
  }
  if (glUnearnedInterest + glUnearnedFee > 0) {
    const bs = cycle.balanceSheet;
    if (bs.currentLiabilities < glUnearnedInterest + glUnearnedFee - EPSILON) {
      pnlDetails.push(
        `بدهی‌های جاری ترازنامه گزارش‌ها سرفصل‌های بهره/کارمزد تحقق‌نیافته اقساط (${(glUnearnedInterest + glUnearnedFee).toLocaleString('fa-IR')}) را در بر نمی‌گیرد.`
      );
    }
  }

  // تطبیق دفتر کل ۵رقمی با حساب‌های عملیاتی (فاکتورها، تراکنش‌های سودوزیانی و اقساط) به‌جز اسناد دستی مجاز (DOC-JRN/DOC-OPN/DOC-CLOSE)
  const expectedInvoiceNetSales = round2(
    invoices
      .filter(inv => !inv.is_deleted && inv.status !== 'cancelled' && inv.status !== 'draft')
      .reduce((sum, inv) => {
        if (inv.type === 'sale' || inv.type === 'service') return sum + calculateInvoiceNetSalesAmount(inv);
        if (inv.type === 'sale_return') return sum - calculateInvoiceNetSalesAmount(inv);
        return sum;
      }, 0)
  );
  const manualPrimarySalesGl = round2(
    sumGlNetCredit(
      entries,
      e =>
        (e.accountCode === '40101' || e.accountCode === '40103') &&
        Boolean(
          e.documentNumber?.startsWith('DOC-JRN') ||
          e.documentNumber?.startsWith('DOC-OPN') ||
          e.documentNumber?.startsWith('DOC-CLOSE')
        )
    )
  );
  const glPrimarySalesTotal = round2(
    sumGlNetCredit(entries, e => e.accountCode === '40101' || e.accountCode === '40103')
  );
  if (entries.length > 0 && Math.abs((expectedInvoiceNetSales + manualPrimarySalesGl) - glPrimarySalesTotal) > EPSILON) {
    pnlDetails.push(
      `مغایرت درآمد عملیاتی دفتر کل (${glPrimarySalesTotal.toLocaleString('fa-IR')}) با جمع خالص فاکتورهای فروش و خدمات (${(expectedInvoiceNetSales + manualPrimarySalesGl).toLocaleString('fa-IR')}).`
    );
  }

  const pnlDiff = entries.length > 0 ? round2(Math.abs(cycle.pnl.netProfit - glNetProfit)) : 0;
  results.push({
    id: 'dashboard_reports_pnl_parity',
    domain: 'reports_pnl',
    titleFa: 'تطبیق سود و زیان و ترازنامه داشبورد/گزارش‌ها با دفتر کل (کنترل نشت تراکنش‌ها)',
    status: pnlDetails.length === 0 ? 'pass' : 'critical',
    expectedValue: glNetProfit,
    actualValue: round2(cycle.pnl.netProfit),
    discrepancy: pnlDiff,
    summaryFa:
      pnlDetails.length === 0
        ? 'سودوزیان و ترازنامه داشبورد و گزارش‌ها با دفتر کل ۵رقمی تطبیق کامل دارد.'
        : `${pnlDetails.length} انحراف فرمولی بین محاسبه‌گر گزارش‌ها/داشبورد و دفتر کل شناسایی شد.`,
    details: pnlDetails
  });

  // 14. توازن معادله اساسی حسابداری: دارایی‌ها = بدهی‌ها + حقوق صاحبان سهام + سود خالص دوره
  const eqBalDetails: string[] = [];
  const glAssetsTotal = round2(
    sumGlNetDebit(
      entries,
      e => {
        const section = getAccountPostingContract(e.accountCode)?.statementSection;
        return section === 'current_asset' || section === 'fixed_asset' || section === 'contra_asset';
      }
    )
  );
  const glLiabilitiesTotal = round2(
    sumGlNetCredit(
      entries,
      e => {
        const section = getAccountPostingContract(e.accountCode)?.statementSection;
        return section === 'current_liability' || section === 'long_term_liability';
      }
    )
  );
  const glEquityTotal = round2(
    sumGlNetCredit(entries, e => getAccountPostingContract(e.accountCode)?.statementSection === 'equity')
  );
  const rightSideTotal = round2(glLiabilitiesTotal + glEquityTotal + glNetProfit);
  const eqEquationDiff = entries.length > 0 ? round2(Math.abs(glAssetsTotal - rightSideTotal)) : 0;
  if (entries.length > 0 && eqEquationDiff > EPSILON) {
    eqBalDetails.push(
      `ناترازی معادله اساسی حسابداری: دارایی‌ها (${glAssetsTotal.toLocaleString('fa-IR')}) ≠ بدهی‌ها + حقوق صاحبان سهام + سود خالص (${rightSideTotal.toLocaleString('fa-IR')})`
    );
  }
  if (entries.length > 0 && cycle.balanceSheet.accountingEquationBalanced === false) {
    eqBalDetails.push('شاخص accountingEquationBalanced در موتور ترازنامه نامتوازن گزارش شده است.');
  }
  results.push({
    id: 'accounting_equation_balance',
    domain: 'gl_core',
    titleFa: 'توازن معادله اساسی حسابداری (دارایی‌ها = بدهی‌ها + حقوق صاحبان سهام + سود خالص)',
    status: eqBalDetails.length === 0 ? 'pass' : 'critical',
    expectedValue: glAssetsTotal,
    actualValue: rightSideTotal,
    discrepancy: eqEquationDiff,
    summaryFa:
      eqBalDetails.length === 0
        ? 'معادله اساسی حسابداری در ترازنامه و دفتر کل ۵رقمی ۱۰۰٪ برقرار است.'
        : 'مغایرت در معادله اساسی حسابداری ترازنامه شناسایی شد.',
    details: eqBalDetails
  });

  // 15. کنترل کاردکس تعدادی و تطبیق بهای تمام‌شده تاریخی فروش (میانگین موزون متحرک) با سرفصل ۵۰۱۰۱
  const cardexQtyDetails: string[] = [];
  inventory.forEach(item => {
    if ((Number(item.stock) || 0) < 0) {
      cardexQtyDetails.push(`موجودی منفی در کاردکس تعدادی کالا: ${item.name}`);
    }
    if ((Number(item.buyPrice) || 0) < 0) {
      cardexQtyDetails.push(`بهای میانگین نامعتبر (منفی) برای کالا: ${item.name}`);
    }
  });
  let expectedInvoiceGoodsCogs = 0;
  const activeProductInvoices = invoices.filter(
    inv => !inv.is_deleted && inv.status !== 'cancelled' && inv.status !== 'draft' && (inv.type === 'sale' || inv.type === 'sale_return')
  );
  activeProductInvoices.forEach(inv => {
    (inv.items || []).forEach(it => {
      const qty = Number(it.quantity) || 0;
      if (qty <= 0) return;
      const matchedInv = inventory.find(item =>
        (it.itemId && item.id === it.itemId) ||
        item.id === it.id ||
        (it.code && item.code && item.code.trim() === it.code.trim()) ||
        (item.name && it.description && item.name.trim().toLowerCase() === it.description.trim().toLowerCase())
      );
      if (!matchedInv || matchedInv.type === 'service') return;
      const unitBuy = Number(it.metadata?.buyPrice) > 0
        ? Number(it.metadata?.buyPrice)
        : (Number(matchedInv.buyPrice) || 0);
      if (unitBuy <= 0) return;
      const lineCogs = Math.round(qty * unitBuy);
      expectedInvoiceGoodsCogs += inv.type === 'sale_return' ? -lineCogs : lineCogs;
    });
  });
  expectedInvoiceGoodsCogs = round2(Math.max(0, expectedInvoiceGoodsCogs));
  const glCogs50101 = round2(sumGlNetDebit(entries, e => e.accountCode === '50101'));
  const hasCogs50101 = entries.some(e => e.accountCode === '50101');
  const cogsCardexDiff = hasCogs50101 ? round2(Math.abs(expectedInvoiceGoodsCogs - glCogs50101)) : 0;
  if (hasCogs50101 && cogsCardexDiff > 1) {
    cardexQtyDetails.push(
      `اختلاف بهای تمام‌شده کاردکس فروش/مرجوعی (${expectedInvoiceGoodsCogs.toLocaleString('fa-IR')}) با مانده ۵۰۱۰۱ دفتر کل (${glCogs50101.toLocaleString('fa-IR')})`
    );
  }
  results.push({
    id: 'inventory_quantity_cardex',
    domain: 'inventory',
    titleFa: 'یکپارچگی کاردکس تعدادی انبار و تطبیق بهای تمام‌شده تاریخی (۵۰۱۰۱)',
    status: cardexQtyDetails.some(d => d.includes('منفی')) || cogsCardexDiff > 1 ? 'critical' : 'pass',
    expectedValue: expectedInvoiceGoodsCogs,
    actualValue: glCogs50101,
    discrepancy: cogsCardexDiff,
    summaryFa:
      cardexQtyDetails.length === 0
        ? 'کاردکس تعدادی انبار و اسنپ‌شات میانگین موزون بهای تمام‌شده (۵۰۱۰۱) بدون مغایرت است.'
        : `${cardexQtyDetails.length} مغایرت در کاردکس تعدادی یا بهای تمام‌شده ۵۰۱۰۱ کشف شد.`,
    details: cardexQtyDetails
  });

  // 16. کنترل چرخه حیات چک‌ها (وصول‌شده/برگشتی/واگذارشده) و تطابق با دفتر کل
  const checkLifecycleDetails: string[] = [];
  checks.forEach(chk => {
    if (!chk.clientId || !Number.isFinite(Number(chk.amount)) || Number(chk.amount) <= 0) {
      checkLifecycleDetails.push(`چک شماره ${chk.checkNumber || chk.id} دارای مبلغ نامعتبر یا بدون طرف‌حساب است.`);
    }
    const checkEntries = entries.filter(
      e =>
        e.referenceId === chk.id ||
        (chk.checkNumber && e.documentNumber?.includes(chk.checkNumber)) ||
        (e.documentNumber && e.documentNumber === `DOC-CHK-${chk.id.slice(0, 8)}`)
    );
    if (chk.status === 'cleared' && entries.length > 0 && checkEntries.length > 0) {
      const hasSettlement = checkEntries.some(e => e.accountCode === '10101' || e.accountCode === '10102');
      if (!hasSettlement) {
        checkLifecycleDetails.push(`چک وصول‌شده شماره ${chk.checkNumber || chk.id} فاقد آرتیکل تسویه نقدی/بانکی (۱۰۱۰۱/۱۰۱۰۲) است.`);
      }
    }
  });
  results.push({
    id: 'check_lifecycle_gl_integrity',
    domain: 'checks',
    titleFa: 'سلامت چرخه حیات چک‌ها (در جریان، وصول‌شده، برگشتی و واگذارشده) در دفتر کل',
    status: checkLifecycleDetails.length === 0 ? 'pass' : 'critical',
    discrepancy: checkLifecycleDetails.length,
    summaryFa:
      checkLifecycleDetails.length === 0
        ? `چرخه حیات هر ${checks.length} فقره چک صیادی و اسناد تسویه متناظر معتبر است.`
        : `${checkLifecycleDetails.length} خطا در وضعیت چرخه حیات چک‌ها مشاهده شد.`,
    details: checkLifecycleDetails.slice(0, 10)
  });

  // 17. کنترل بستن حساب‌های موقت پایان سال مالی (DOC-CLOSE) و تطبیق دارایی‌های ثابت/استهلاک (206xx/21101)
  const fiscalDetails: string[] = [];
  const closingEntries = entries.filter(e => e.documentNumber?.startsWith('DOC-CLOSE'));
  if (closingEntries.length > 0) {
    const tempBalanceAfterClose = round2(
      Math.abs(sumGlNetCredit(entries, e => ['4', '5', '6'].includes(e.accountCode[0]) && e.accountCode.length === 5))
    );
    if (tempBalanceAfterClose > EPSILON) {
      fiscalDetails.push(
        `پس از ثبت سند اختتامیه پایان دوره (DOC-CLOSE)، حساب‌های موقت سودوزیانی هنوز به صفر بسته نشده‌اند (مانده باز: ${tempBalanceAfterClose.toLocaleString('fa-IR')}).`
      );
    }
  }
  const grossFixedAssetsGl = round2(sumGlNetDebit(entries, e => e.accountCode.startsWith('206')));
  const accumDepGl = round2(sumGlNetCredit(entries, e => e.accountCode === '21101'));
  if (accumDepGl < -EPSILON || (grossFixedAssetsGl > 0 && accumDepGl > grossFixedAssetsGl + EPSILON)) {
    fiscalDetails.push(
      `استهلاک انباشته (۲۱۱۰۱ = ${accumDepGl.toLocaleString('fa-IR')}) از بهای تمام‌شده دارایی‌های ثابت (۲۰۶xx = ${grossFixedAssetsGl.toLocaleString('fa-IR')}) فراتر رفته یا مانده غیرمتعارف دارد.`
    );
  }
  if (fixedAssets.length > 0) {
    const expectedGrossFa = round2(fixedAssets.reduce((s, fa) => s + (Number(fa.grossCost) || 0), 0));
    const expectedDepFa = round2(fixedAssets.reduce((s, fa) => s + (Number(fa.accumulatedDepreciation) || 0), 0));
    if (Math.abs(expectedGrossFa - grossFixedAssetsGl) > EPSILON) {
      fiscalDetails.push(
        `بهای تمام‌شده پلاک‌های دارایی ثابت (${expectedGrossFa.toLocaleString('fa-IR')}) ≠ مانده ۲۰۶xx دفتر کل (${grossFixedAssetsGl.toLocaleString('fa-IR')})`
      );
    }
    if (Math.abs(expectedDepFa - accumDepGl) > EPSILON) {
      fiscalDetails.push(
        `استهلاک انباشته دارایی‌های ثابت (${expectedDepFa.toLocaleString('fa-IR')}) ≠ مانده ۲۱۱۰۱ دفتر کل (${accumDepGl.toLocaleString('fa-IR')})`
      );
    }
  }
  results.push({
    id: 'fiscal_cutoff_and_fixed_assets',
    domain: 'fiscal_closing',
    titleFa: 'تطبیق دارایی‌های ثابت/استهلاک (۲۰۶xx/۲۱۱۰۱) و انضباط بستن پایان دوره مالی',
    status: fiscalDetails.length === 0 ? 'pass' : 'critical',
    discrepancy: fiscalDetails.length,
    summaryFa:
      fiscalDetails.length === 0
        ? 'دارایی‌های ثابت مشهود، استهلاک انباشته و برش پایان دوره مالی کاملاً استاندارد است.'
        : `${fiscalDetails.length} مغایرت در دارایی‌های ثابت یا اسناد اختتامیه دوره شناسایی شد.`,
    details: fiscalDetails
  });

  // 18. کنترل صحت ریاضی اجزای فاکتور (جمع اقلام، تخفیف، مالیات ارزش افزوده و جمع کل بدون صفرشدن همگام‌سازی)
  const formulaDriftDetails: string[] = [];
  let maxFormulaDiff = 0;
  invoices
    .filter(inv => !inv.is_deleted && inv.status !== 'cancelled' && inv.status !== 'draft')
    .forEach(inv => {
      const expected = resolveInvoiceFinancialSummary(inv);
      const rawSubtotal = Number(inv.subtotal || 0);
      const rawDiscount = Number(inv.totalDiscount || 0);
      const rawTax = Number(inv.totalTax || 0);
      const rawGrand = Number(inv.grandTotal || 0);
      const lineItemsGross = (inv.items || []).reduce(
        (sum, item) => sum + (Number(item.quantity || 0) * Number(item.unitPrice || 0)),
        0
      );
      const formulaGrand = Math.max(0, rawSubtotal - rawDiscount) + rawTax;
      const diffGrand = Math.abs(rawGrand - expected.grandTotal);
      const diffArithmetic = Math.abs(rawGrand - formulaGrand);
      const diffTax = Math.abs(rawTax - expected.totalTax);
      const worst = Math.max(diffGrand, diffArithmetic, diffTax);
      if (worst > maxFormulaDiff) maxFormulaDiff = round2(worst);

      if (rawGrand <= 0 && lineItemsGross > 0) {
        formulaDriftDetails.push(
          `فاکتور ${inv.invoiceNumber || inv.id}: مبلغ نهایی فاکتور صفر شده در حالی که جمع اقلام ${round2(lineItemsGross).toLocaleString('fa-IR')} است.`
        );
      } else if (diffGrand > 1 || diffArithmetic > 1 || diffTax > 1) {
        formulaDriftDetails.push(
          `فاکتور ${inv.invoiceNumber || inv.id}: ناهماهنگی جمع کل (${round2(rawGrand).toLocaleString('fa-IR')}) با فرمول خالص+مالیات (${round2(expected.grandTotal).toLocaleString('fa-IR')}).`
        );
      }
    });
  results.push({
    id: 'invoice_formula_totals_integrity',
    domain: 'reports_pnl',
    titleFa: 'صحت فرمول سرجمع فاکتورها (جمع اقلام، تخفیف، مالیات و مبلغ نهایی)',
    status: formulaDriftDetails.length === 0 ? 'pass' : 'critical',
    discrepancy: formulaDriftDetails.length > 0 ? Math.max(maxFormulaDiff, formulaDriftDetails.length) : 0,
    summaryFa:
      formulaDriftDetails.length === 0
        ? `فرمول مالیات، تخفیف و جمع کل در تمامی ${invoices.filter(i => !i.is_deleted).length} فاکتور ۱۰۰٪ دقیق است.`
        : `${formulaDriftDetails.length} انحراف فرمولی یا صفرشدگی مبلغ در فاکتورها کشف شد.`,
    details: formulaDriftDetails.slice(0, 10)
  });

  // 19. کنترل یکتایی شماره فاکتورهای فعال و نبود تکرار شناسه Canonical در همگام‌سازی موبایل/دسکتاپ
  const duplicateInvoiceDetails: string[] = [];
  const seenInvoiceNumbers = new Map<string, string>();
  const seenCanonicalIds = new Map<string, string>();
  invoices
    .filter(inv => !inv.is_deleted && inv.status !== 'cancelled')
    .forEach(inv => {
      const normalizedNumber = String(inv.invoiceNumber || '').trim().toLowerCase();
      if (normalizedNumber) {
        const firstId = seenInvoiceNumbers.get(normalizedNumber);
        if (firstId) {
          duplicateInvoiceDetails.push(
            `شماره فاکتور تکراری «${inv.invoiceNumber}» (شناسه‌های ${firstId} و ${inv.id}).`
          );
        } else {
          seenInvoiceNumbers.set(normalizedNumber, inv.id);
        }
      }
      const rawOriginId = typeof inv.metadata?.originalId === 'string' && inv.metadata.originalId.trim()
        ? inv.metadata.originalId.trim()
        : inv.id;
      const canonicalId = ensureValidUuid(rawOriginId, 'invoice');
      const existingByCanonical = seenCanonicalIds.get(canonicalId);
      if (existingByCanonical) {
        duplicateInvoiceDetails.push(
          `تکرار همگام‌سازی یک سند واحد با شناسه Canonical مشترک (${inv.invoiceNumber || inv.id}).`
        );
      } else {
        seenCanonicalIds.set(canonicalId, inv.id);
      }
    });
  results.push({
    id: 'invoice_number_uniqueness',
    domain: 'gl_core',
    titleFa: 'یکتایی شماره سند فاکتورها و نبود تکرار همگام‌سازی موبایل/دسکتاپ',
    status: duplicateInvoiceDetails.length === 0 ? 'pass' : 'critical',
    discrepancy: duplicateInvoiceDetails.length,
    summaryFa:
      duplicateInvoiceDetails.length === 0
        ? 'هیچ فاکتور هم‌شماره یا تکراری ناشی از همگام‌سازی چنددستگاهی وجود ندارد.'
        : `${duplicateInvoiceDetails.length} مورد تکرار شماره فاکتور یا شناسه همگام‌سازی شناسایی شد.`,
    details: duplicateInvoiceDetails.slice(0, 10)
  });

  // 20. کنترل یکتایی کد/بارکد کالا، سند افتتاحیه انبار (30101/30102/30103) و اتصال سطر فاکتورها به SKU واقعی
  const inventoryIntegrityDetails: string[] = [];
  const seenSkuCodes = new Map<string, string>();
  const seenSkuBarcodes = new Map<string, string>();
  inventory.forEach(item => {
    const codeKey = String(item.code || '').trim().toLowerCase();
    if (codeKey) {
      if (seenSkuCodes.has(codeKey)) {
        inventoryIntegrityDetails.push(`کد کالای تکراری «${item.code}» بین «${seenSkuCodes.get(codeKey)}» و «${item.name}».`);
      } else {
        seenSkuCodes.set(codeKey, item.name);
      }
    }
    const barcodeKey = String(item.barcode || '').trim().toLowerCase();
    if (barcodeKey) {
      if (seenSkuBarcodes.has(barcodeKey)) {
        inventoryIntegrityDetails.push(`بارکد تکراری «${item.barcode}» بین «${seenSkuBarcodes.get(barcodeKey)}» و «${item.name}».`);
      } else {
        seenSkuBarcodes.set(barcodeKey, item.name);
      }
    }
    if (
      entries.length > 0 &&
      item.type !== 'service' &&
      Number(item.stock || 0) > 0 &&
      Number(item.buyPrice || 0) > 0 &&
      item.metadata?.inventoryOpeningSource
    ) {
      const expectedDoc = `DOC-OPN-INV-${item.id.substring(0, 8).toUpperCase()}`;
      const openingDocs = entries.filter(
        e =>
          (e.documentNumber || '').toUpperCase() === expectedDoc ||
          (e.referenceId === item.id && (e.documentNumber || '').toUpperCase().startsWith('DOC-OPN-INV-'))
      );
      if (openingDocs.length === 0) {
        inventoryIntegrityDetails.push(`کالای اول‌دوره «${item.name}» فاقد سند افتتاحیه متناظر (${expectedDoc}) در دفتر کل است.`);
      }
    }
  });
  const physicalItemsByName = new Map<string, InventoryItem>();
  inventory.filter(i => i.type !== 'service' && i.name).forEach(i => {
    physicalItemsByName.set(i.name.trim().toLowerCase(), i);
  });
  invoices
    .filter(inv => !inv.is_deleted && inv.status !== 'cancelled' && !['proforma', 'proforma_sale', 'proforma_purchase'].includes(inv.type))
    .forEach(inv => {
      (inv.items || []).forEach(it => {
        const hasValidSkuLink = inventory.some(item =>
          (it.itemId && item.id === it.itemId) ||
          item.id === it.id ||
          (it.code && item.code && it.code.trim().toLowerCase() === item.code.trim().toLowerCase())
        );
        if (!hasValidSkuLink && it.description) {
          const matchedByName = physicalItemsByName.get(it.description.trim().toLowerCase());
          if (matchedByName) {
            inventoryIntegrityDetails.push(
              `ردیف «${it.description}» در فاکتور ${inv.invoiceNumber || inv.id} بدون شناسه یا کد متصل به کالای انبار ثبت شده و موجودی را کسر/اضافه نمی‌کند.`
            );
          }
        }
      });
    });
  results.push({
    id: 'inventory_opening_and_movement_integrity',
    domain: 'inventory',
    titleFa: 'یکپارچگی شناسه‌های انبار، سند افتتاحیه کالا و اتصال فاکتور به SKU',
    status: inventoryIntegrityDetails.length === 0 ? 'pass' : 'critical',
    discrepancy: inventoryIntegrityDetails.length,
    summaryFa:
      inventoryIntegrityDetails.length === 0
        ? 'تمامی کالاها، کدهای SKU، اسناد افتتاحیه و ارجاعات فاکتور به انبار کاملاً یکپارچه‌اند.'
        : `${inventoryIntegrityDetails.length} گسست بین اقلام فاکتور، سند افتتاحیه و کاردکس انبار یافت شد.`,
    details: inventoryIntegrityDetails.slice(0, 10)
  });

  const allLoanContractIds = new Set(loanContracts.map(contract => contract.id));
  const computeRemainingCarryingAmount = (contract: LoanContract): number => {
    const initial = Math.max(0, Number(contract.initialCarryingAmount || contract.principalAmount || 0));
    if (!contract.installments?.length) return round2(initial);
    const reduced = contract.installments
      .filter(inst => inst.status === 'paid')
      .reduce((sum, inst) => sum + Math.max(0, Number(inst.openingCarryingAmount || 0) - Number(inst.closingCarryingAmount || 0)), 0);
    return Math.max(0, round2(initial - reduced));
  };
  const activeLoanContracts = loanContracts.filter(contract => contract.status === 'active');
  const expectedReceivedCarryings = round2(activeLoanContracts
    .filter(contract => contract.direction === 'received')
    .reduce((sum, contract) => sum + computeRemainingCarryingAmount(contract), 0));
  const expectedGrantedCarryings = round2(activeLoanContracts
    .filter(contract => contract.direction === 'granted')
    .reduce((sum, contract) => sum + computeRemainingCarryingAmount(contract), 0));
  const glReceivedCarryings = round2(sumGlNetCredit(
    entries,
    e => Boolean(e.referenceId && allLoanContractIds.has(e.referenceId)) && (e.accountCode === '40501' || e.accountCode === '20503')
  ));
  const glGrantedCarryings = round2(sumGlNetDebit(
    entries,
    e => Boolean(e.referenceId && allLoanContractIds.has(e.referenceId)) && e.accountCode === '10404'
  ));
  const receivedDiff = round2(Math.abs(expectedReceivedCarryings - glReceivedCarryings));
  const grantedDiff = round2(Math.abs(expectedGrantedCarryings - glGrantedCarryings));
  const contractCarryings = round2(expectedReceivedCarryings + expectedGrantedCarryings);
  const loanGlCarryings = round2(glReceivedCarryings + glGrantedCarryings);
  const loanDiff = round2(receivedDiff + grantedDiff);
  const loanDetails: string[] = [];
  if (receivedDiff > EPSILON) {
    loanDetails.push(`مغایرت قراردادهای وام دریافتی (40501/20503): قراردادها ${expectedReceivedCarryings} در برابر دفتر کل ${glReceivedCarryings}`);
  }
  if (grantedDiff > EPSILON) {
    loanDetails.push(`مغایرت قراردادهای وام پرداختی (10404): قراردادها ${expectedGrantedCarryings} در برابر دفتر کل ${glGrantedCarryings}`);
  }
  results.push({
    id: 'loans_vs_gl',
    domain: 'gl_core',
    titleFa: 'تطبیق مانده قراردادهای فعال وام با دفتر کل',
    status: loanDiff <= EPSILON ? 'pass' : 'critical',
    expectedValue: contractCarryings,
    actualValue: loanGlCarryings,
    discrepancy: loanDiff,
    summaryFa: loanDiff <= EPSILON
      ? 'مانده اصل قراردادهای فعال وام با گردش حساب‌های کنترلی دفتر کل تطابق دارد.'
      : 'مانده قراردادهای فعال وام با حساب‌های 10404، 20503 و 40501 دفتر کل مغایرت دارد.',
    details: loanDetails
  });

  const passedCount = results.filter(r => r.status === 'pass').length;
  const warningCount = results.filter(r => r.status === 'warning').length;
  const criticalCount = results.filter(r => r.status === 'critical').length;

  return {
    tenantId,
    generatedAt: new Date().toISOString(),
    totalChecks: results.length,
    passedCount,
    warningCount,
    criticalCount,
    checks: results
  };
}
