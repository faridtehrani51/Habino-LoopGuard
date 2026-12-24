import assert from 'node:assert/strict';
import {
  parseBankNumber,
  parseBankStatementCsv,
  reconcileBankAccount
} from '../src/lib/bankReconciliationEngine';

assert.equal(parseBankNumber('۱۲٬۳۴۵'), 12345);
assert.equal(parseBankNumber('١٢٣٤٥'), 12345);

const rows = parseBankStatementCsv(
  'date,description,debit,credit,reference,balance\n1405/01/10,واریز فروش,,1000000,REF-1,1000000',
  ','
);
assert.equal(rows.length, 1);
assert.equal(rows[0].creditAmount, 1_000_000);

const exact = reconcileBankAccount({
  bankStatementRows: [{ date: '1405/01/10', creditAmount: 1000000, reference: 'REF-1' }],
  ledgerEntries: [{ date: '1405/01/10', debit: 0, credit: 1000000, reference: 'REF-1' }],
  statementEndingBalance: 1000000,
  bookEndingBalance: 1000000
});
assert.equal(exact.matchedPairs[0].matchType, 'exact');
assert.equal(exact.unreconciledDifference, 0);

const fuzzy = reconcileBankAccount({
  bankStatementRows: [{ date: '1405/01/12', creditAmount: 500000 }],
  ledgerEntries: [{ date: '1405/01/10', debit: 0, credit: 500000 }],
  statementEndingBalance: 500000,
  bookEndingBalance: 500000,
  tolerance: { amountTolerance: 0, dayTolerance: 3 }
});
assert.equal(fuzzy.matchedPairs[0].matchType, 'fuzzy');

const withFee = reconcileBankAccount({
  bankStatementRows: [{ date: '1405/01/12', debitAmount: 25000, description: 'کارمزد بانکی' }],
  ledgerEntries: [{ date: '1405/01/12', debit: 50000, credit: 0, reference: 'CHK-1' }],
  statementEndingBalance: 975000,
  bookEndingBalance: 1000000
});
assert.equal(withFee.unrecordedBankItems.length >= 1, true);
assert.equal(withFee.outstandingChecks.length, 1);
assert.equal(withFee.unrecordedBankItems[0].suggestedDraftKind, 'bank_fee');

console.log('✔ Prompt 23-A bank reconciliation engine passed');
