import { AccountingEntry, BankAccount, Check, Client, Transaction } from '../types';
import { ensureValidUuid } from './accountingEntryNormalization';

export interface BankCardexRow {
  id: string;
  date: string;
  sortKey: string;
  documentNumber: string;
  eventType: string;
  description: string;
  partyName: string;
  debit: number;
  credit: number;
  runningBalance: number;
}

export interface BankAccountCardex {
  rows: BankCardexRow[];
  totalDebit: number;
  totalCredit: number;
  computedBalance: number;
  openingDiff: number;
}

interface BankAccountCardexInput {
  transactions: Transaction[];
  accountingEntries: AccountingEntry[];
  checks: Check[];
  bankAccounts: BankAccount[];
  clients: Client[];
}

const sameBankId = (left?: string, right?: string): boolean =>
  Boolean(left && right && (
    left === right ||
    ensureValidUuid(left, 'bank') === ensureValidUuid(right, 'bank')
  ));

const amount = (value: unknown): number => Number(value) || 0;
const isTreasuryCode = (code: string | undefined): boolean =>
  Boolean(code && (code.startsWith('10101') || code.startsWith('10102')));

export function buildBankAccountCardex(
  account: BankAccount,
  input: BankAccountCardexInput
): BankAccountCardex {
  const rawMovements: Omit<BankCardexRow, 'runningBalance'>[] = [];
  const expectedCode = account.accountCode || (account.accountType === 'cash' ? '10101' : '10102');
  const clientNameMap = new Map(input.clients.map(client => [client.id, client.name]));
  const representedInstallmentDocuments = new Set<string>();
  const coveredInvoiceTxIds = new Set<string>();

  for (const entry of input.accountingEntries) {
    if (
      entry.documentNumber?.startsWith('DOC-OPN-BNK-') &&
      sameBankId(entry.referenceId, account.id) &&
      entry.accountCode === expectedCode
    ) {
      rawMovements.push({
        id: `opn-${entry.id}`,
        date: entry.date,
        sortKey: `0000-${entry.created_at || entry.date}`,
        documentNumber: entry.documentNumber,
        eventType: 'افتتاحیه اول دوره',
        description: entry.description,
        partyName: account.holderName || 'تراز افتتاحیه',
        debit: amount(entry.debit),
        credit: amount(entry.credit)
      });
    }
  }

  for (const tx of input.transactions) {
    const metadata = tx.metadata || {};
    const rawCashAccountId = tx.cashAccountId || metadata.cashAccountId || metadata.account_id;
    const sourceMatches = sameBankId(rawCashAccountId, account.id) || sameBankId(tx.fromAccount, account.id);
    const destinationMatches = tx.type === 'transfer' &&
      (sameBankId(tx.destinationAccountId || metadata.destinationAccountId, account.id) ||
        sameBankId(tx.toAccount, account.id));
    const installmentPaymentId = typeof metadata.installmentPaymentId === 'string'
      ? metadata.installmentPaymentId
      : undefined;
    const installmentDocument = installmentPaymentId ? `INST-PAY-${installmentPaymentId}` : undefined;
    const matchingInstallmentEntry = installmentDocument
      ? input.accountingEntries.find(entry =>
          entry.documentNumber === installmentDocument &&
          isTreasuryCode(entry.accountCode) &&
          (sameBankId(entry.tafsiliCode, account.id) || sourceMatches)
        )
      : undefined;
    const isInstallmentSource = Boolean(matchingInstallmentEntry);

    if (!sourceMatches && !destinationMatches && !isInstallmentSource) continue;

    if (tx.relatedInvoiceId) coveredInvoiceTxIds.add(tx.relatedInvoiceId);
    const partyName =
      tx.clientName ||
      (tx.clientId ? clientNameMap.get(tx.clientId) : undefined) ||
      tx.partnerTafsiliTitle ||
      '—';

    if (sourceMatches || isInstallmentSource) {
      const eventType = installmentPaymentId
        ? 'وصول قسط'
        : tx.type === 'transfer'
          ? 'انتقال خروجی به حساب دیگر'
          : tx.relatedInvoiceId
            ? tx.type === 'income' ? 'دریافت نقدی فاکتور' : 'پرداخت نقدی فاکتور'
            : tx.type === 'income' ? 'دریافت وجه' : 'پرداخت وجه';
      const documentNumber = installmentPaymentId
        ? installmentDocument!
        : `DOC-TX-${tx.id.slice(0, 8)}`;
      rawMovements.push({
        id: `tx-src-${tx.id}`,
        date: tx.date,
        sortKey: `1000-${tx.created_at || tx.date}-${tx.id}`,
        documentNumber,
        eventType,
        description: tx.description || tx.category || eventType,
        partyName,
        debit: tx.type === 'income' ? amount(tx.amount) : 0,
        credit: tx.type !== 'income' ? amount(tx.amount) : 0
      });
      if (installmentDocument && matchingInstallmentEntry) {
        representedInstallmentDocuments.add(installmentDocument);
      }
    }

    if (destinationMatches) {
      const sourceAccountId = tx.cashAccountId || metadata.cashAccountId || metadata.account_id;
      const sourceAccount = input.bankAccounts.find(bank => sameBankId(bank.id, sourceAccountId));
      rawMovements.push({
        id: `tx-dst-${tx.id}`,
        date: tx.date,
        sortKey: `1000-${tx.created_at || tx.date}-${tx.id}-dst`,
        documentNumber: `DOC-TX-${tx.id.slice(0, 8)}`,
        eventType: 'انتقال ورودی از حساب دیگر',
        description: sourceAccount
          ? `انتقال از ${sourceAccount.bankName}: ${tx.description || ''}`.trim()
          : tx.description || 'انتقال وجه ورودی',
        partyName,
        debit: amount(tx.amount),
        credit: 0
      });
    }
  }

  for (const check of input.checks) {
    const targetBankId = check.bankAccountId || check.metadata?.bankAccountId;
    if (!sameBankId(targetBankId, account.id)) continue;

    const checkRef = check.checkNumber || check.id.slice(0, 8);
    const clearingEntries = input.accountingEntries.filter(entry =>
      entry.referenceId === check.id &&
      entry.documentNumber?.startsWith('DOC-CHK-CLR-') &&
      isTreasuryCode(entry.accountCode)
    );
    if (clearingEntries.length > 0) {
      for (const entry of clearingEntries) {
        rawMovements.push({
          id: `chk-clr-${entry.id}`,
          date: entry.date,
          sortKey: `1000-${entry.created_at || entry.date}-${entry.id}`,
          documentNumber: entry.documentNumber,
          eventType: check.type === 'receivable' ? 'وصول چک دریافتی' : 'پاس شدن چک پرداختی',
          description: entry.description,
          partyName: check.clientName || (check.clientId ? clientNameMap.get(check.clientId) : undefined) || '—',
          debit: amount(entry.debit),
          credit: amount(entry.credit)
        });
      }
    } else if (check.status === 'cleared') {
      rawMovements.push({
        id: `chk-clr-fallback-${check.id}`,
        date: check.dueDate || check.issueDate,
        sortKey: `1000-${check.dueDate || check.issueDate}-${check.id}`,
        documentNumber: `DOC-CHK-CLR-${checkRef}`,
        eventType: check.type === 'receivable' ? 'وصول چک دریافتی' : 'پاس شدن چک پرداختی',
        description: `چک شماره ${check.checkNumber} (${check.bankName})`,
        partyName: check.clientName || (check.clientId ? clientNameMap.get(check.clientId) : undefined) || '—',
        debit: check.type === 'receivable' ? amount(check.amount) : 0,
        credit: check.type === 'payable' ? amount(check.amount) : 0
      });
    }

    for (const entry of input.accountingEntries.filter(item =>
      item.referenceId === check.id &&
      item.documentNumber?.startsWith('DOC-CHK-RETURN-CLR-') &&
      isTreasuryCode(item.accountCode)
    )) {
      rawMovements.push({
        id: `chk-ret-${entry.id}`,
        date: entry.date,
        sortKey: `1000-${entry.created_at || entry.date}-${entry.id}`,
        documentNumber: entry.documentNumber,
        eventType: 'برگشت چک پس از وصول',
        description: entry.description,
        partyName: check.clientName || (check.clientId ? clientNameMap.get(check.clientId) : undefined) || '—',
        debit: amount(entry.debit),
        credit: amount(entry.credit)
      });
    }
  }

  for (const entry of input.accountingEntries) {
    const document = entry.documentNumber || '';
    if (
      !sameBankId(entry.tafsiliCode, account.id) ||
      !isTreasuryCode(entry.accountCode) ||
      document.startsWith('DOC-OPN-BNK-') ||
      document.startsWith('DOC-TX-') ||
      document.startsWith('DOC-CHK-') ||
      representedInstallmentDocuments.has(document) ||
      (document.startsWith('DOC-INV-') && entry.referenceId && coveredInvoiceTxIds.has(entry.referenceId))
    ) continue;

    const isInstallmentPayment = document.startsWith('INST-PAY-');
    rawMovements.push({
      id: `gl-${entry.id}`,
      date: entry.date,
      sortKey: `1000-${entry.created_at || entry.date}-${entry.id}`,
      documentNumber: document,
      eventType: isInstallmentPayment ? 'وصول قسط' : 'سند حسابداری تفصیلی',
      description: entry.description,
      partyName: entry.clientName || (entry.clientId ? clientNameMap.get(entry.clientId) : undefined) || '—',
      debit: amount(entry.debit),
      credit: amount(entry.credit)
    });
  }

  rawMovements.sort((left, right) => left.sortKey.localeCompare(right.sortKey));
  let runningBalance = 0;
  let totalDebit = 0;
  let totalCredit = 0;
  const rows = rawMovements.map(item => {
    totalDebit += item.debit;
    totalCredit += item.credit;
    runningBalance += item.debit - item.credit;
    return { ...item, runningBalance };
  });
  const computedBalance = runningBalance;

  return {
    rows,
    totalDebit,
    totalCredit,
    computedBalance,
    openingDiff: amount(account.balance) - computedBalance
  };
}

export function repairLegacyInstallmentBankTafsilis(
  transactions: Transaction[],
  accountingEntries: AccountingEntry[],
  bankAccounts: BankAccount[]
): AccountingEntry[] {
  let changed = false;
  const repaired = accountingEntries.map(entry => {
    if (
      !entry.documentNumber?.startsWith('INST-PAY-') ||
      !isTreasuryCode(entry.accountCode) ||
      entry.tafsiliCode
    ) return entry;

    const paymentId = entry.documentNumber.slice('INST-PAY-'.length);
    const relatedTransactions = transactions.filter(tx =>
      tx.metadata?.installmentPaymentId === paymentId &&
      Boolean(tx.metadata?.installmentId) &&
      (!tx.tenantId || !entry.tenantId || tx.tenantId === entry.tenantId)
    );
    const candidates = new Map<string, BankAccount>();
    for (const tx of relatedTransactions) {
      const metadata = tx.metadata || {};
      const explicitId = tx.cashAccountId || metadata.cashAccountId || metadata.account_id;
      if (explicitId) {
        const account = bankAccounts.find(bank => sameBankId(bank.id, explicitId));
        if (account && (account.accountCode || (account.accountType === 'cash' ? '10101' : '10102')) === entry.accountCode) {
          candidates.set(account.id, account);
        }
      }
      if (candidates.size > 0) continue;

      const paymentMethod = metadata.paymentMethod;
      const accountCode = String(metadata.cashAccountCode || tx.fromAccount || '');
      const codedCandidates = bankAccounts.filter(bank => {
        const isCash = bank.accountType === 'cash';
        return (paymentMethod === 'cash' ? isCash : paymentMethod === 'bank' ? !isCash : true) &&
          (bank.accountCode || (isCash ? '10101' : '10102')) === accountCode &&
          (bank.accountCode || (isCash ? '10101' : '10102')) === entry.accountCode;
      });
      if (codedCandidates.length === 1) candidates.set(codedCandidates[0].id, codedCandidates[0]);
    }

    if (candidates.size !== 1) return entry;
    const [bank] = candidates.values();
    changed = true;
    return {
      ...entry,
      tafsiliCode: bank.id,
      tafsiliTitle: bank.accountTitle || bank.bankName,
      tafsiliType: 'bank_fund' as const
    };
  });
  return changed ? repaired : accountingEntries;
}
