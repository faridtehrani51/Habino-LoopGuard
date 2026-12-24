export interface BankStatementRow {
  date: string;
  description?: string;
  debitAmount?: number;
  creditAmount?: number;
  reference?: string;
  balance?: number;
}

export interface LedgerEntryLike {
  id?: string;
  date: string;
  description?: string;
  debit: number;
  credit: number;
  reference?: string;
}

export interface BankReconciliationInput {
  bankStatementRows: BankStatementRow[];
  ledgerEntries: LedgerEntryLike[];
  statementEndingBalance: number;
  bookEndingBalance: number;
  tolerance?: { amountTolerance: number; dayTolerance: number };
}

export interface BankMatchPair {
  bankRow: BankStatementRow;
  ledgerEntry: LedgerEntryLike;
  matchType: 'exact' | 'fuzzy';
}

export interface UnrecordedBankItem {
  bankRow: BankStatementRow;
  suggestedDraftKind: 'bank_fee' | 'bank_interest' | 'unknown';
  requiresApproval: true;
}

export interface BankReconciliationResult {
  matchedPairs: BankMatchPair[];
  outstandingDeposits: BankStatementRow[];
  outstandingChecks: LedgerEntryLike[];
  unrecordedBankItems: UnrecordedBankItem[];
  adjustedBankBalance: number;
  adjustedBookBalance: number;
  unreconciledDifference: number;
}

const roundMoney = (value: number) => Math.round((Number(value) || 0) * 100) / 100;

export function parseBankNumber(value: string): number {
  const normalized = value
    .replace(/[\u0660-\u0669]/g, digit => String(digit.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, digit => String(digit.charCodeAt(0) - 0x06f0))
    .replace(/,/g, '')
    .replace(/٬/g, '')
    .replace(/;/g, '')
    .trim();
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed)) throw new Error(`مبلغ بانکی نامعتبر است: ${value}`);
  return roundMoney(parsed);
}

export function parseBankStatementCsv(csv: string, delimiter: ',' | ';' = ','): BankStatementRow[] {
  const clean = csv.replace(/^\uFEFF/, '').trim();
  if (!clean) return [];
  const lines = clean.split(/\r?\n/).filter(line => line.trim());
  const headers = lines.shift()!.split(delimiter).map(h => h.trim().replace(/^"|"$/g, ''));
  return lines.map(line => {
    const values = line.split(delimiter).map(v => v.trim().replace(/^"|"$/g, ''));
    const row: Record<string, string> = {};
    headers.forEach((header, index) => { row[header] = values[index] || ''; });
    return {
      date: row.date || row['تاریخ'] || '',
      description: row.description || row['شرح'] || '',
      debitAmount: row.debit ? parseBankNumber(row.debit) : row['بدهکار'] ? parseBankNumber(row['بدهکار']) : undefined,
      creditAmount: row.credit ? parseBankNumber(row.credit) : row['بستانکار'] ? parseBankNumber(row['بستانکار']) : undefined,
      reference: row.reference || row['مرجع'] || '',
      balance: row.balance ? parseBankNumber(row.balance) : row['مانده'] ? parseBankNumber(row['مانده']) : undefined
    };
  });
}

const dateDistance = (a: string, b: string): number => {
  const da = Date.parse(a);
  const db = Date.parse(b);
  if (!Number.isFinite(da) || !Number.isFinite(db)) return Number.POSITIVE_INFINITY;
  return Math.abs(da - db) / 86_400_000;
};

export function reconcileBankAccount(input: BankReconciliationInput): BankReconciliationResult {
  const tolerance = input.tolerance || { amountTolerance: 0, dayTolerance: 3 };
  const matchedPairs: BankMatchPair[] = [];
  const unmatchedLedger = new Set(input.ledgerEntries.map(entry => entry));
  const unmatchedBank = new Set(input.bankStatementRows);

  for (const bankRow of input.bankStatementRows) {
    const bankAmount = roundMoney((bankRow.creditAmount || 0) - (bankRow.debitAmount || 0));
    const exact = input.ledgerEntries.find(entry =>
      !matchedPairs.some(pair => pair.ledgerEntry === entry) &&
      entry.reference &&
      bankRow.reference &&
      entry.reference === bankRow.reference &&
      Math.abs(roundMoney(entry.credit - entry.debit - bankAmount)) <= tolerance.amountTolerance
    );
    if (exact) {
      matchedPairs.push({ bankRow, ledgerEntry: exact, matchType: 'exact' });
      unmatchedLedger.delete(exact);
      unmatchedBank.delete(bankRow);
      continue;
    }
  }

  for (const bankRow of unmatchedBank) {
    const bankAmount = roundMoney((bankRow.creditAmount || 0) - (bankRow.debitAmount || 0));
    const fuzzy = [...unmatchedLedger].find(entry =>
      Math.abs(roundMoney(entry.credit - entry.debit - bankAmount)) <= tolerance.amountTolerance &&
      dateDistance(bankRow.date, entry.date) <= tolerance.dayTolerance
    );
    if (fuzzy) {
      matchedPairs.push({ bankRow, ledgerEntry: fuzzy, matchType: 'fuzzy' });
      unmatchedLedger.delete(fuzzy);
      unmatchedBank.delete(bankRow);
    }
  }

  const unrecordedBankItems: UnrecordedBankItem[] = [...unmatchedBank].map(bankRow => ({
    bankRow,
    suggestedDraftKind: /کارمزد|fee/i.test(bankRow.description || '')
      ? 'bank_fee'
      : /سود|interest/i.test(bankRow.description || '')
        ? 'bank_interest'
        : 'unknown',
    requiresApproval: true
  }));

  const outstandingChecks = [...unmatchedLedger].filter(entry => entry.debit > 0);
  const outstandingDeposits = [...unmatchedBank].filter(row => (row.creditAmount || 0) > 0);
  const adjustedBankBalance = roundMoney(input.statementEndingBalance);
  const adjustedBookBalance = roundMoney(input.bookEndingBalance);
  const unreconciledDifference = roundMoney(adjustedBankBalance - adjustedBookBalance);

  return {
    matchedPairs,
    outstandingDeposits,
    outstandingChecks,
    unrecordedBankItems,
    adjustedBankBalance,
    adjustedBookBalance,
    unreconciledDifference
  };
}
