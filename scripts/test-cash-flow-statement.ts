import assert from 'node:assert/strict';
import { generateCashFlowStatement } from '../src/lib/cashFlowStatementEngine';

const result = generateCashFlowStatement({
  startDate: '1405/01/01',
  endDate: '1405/12/29',
  accountingEntries: [
    { date: '1404/12/29', accountCode: '10101', debit: 100000000, credit: 0, purpose: 'opening_balance' },
    { date: '1405/01/10', accountCode: '10101', debit: 50000000, credit: 0, purpose: 'customer_receipt' },
    { date: '1405/02/10', accountCode: '10101', debit: 200000000, credit: 0, purpose: 'loan_proceeds' },
    { date: '1405/03/10', accountCode: '10101', debit: 0, credit: 50000000, purpose: 'fixed_asset_purchase' },
    { date: '1405/04/10', accountCode: '10101', debit: 0, credit: 30000000, purpose: 'payroll' },
    { date: '1405/05/10', accountCode: '10101', debit: 0, credit: 10000000, purpose: 'tax' },
    { date: '1405/06/10', accountCode: '10101', debit: 0, credit: 10000000, purpose: 'loan_repayment' }
  ]
});

assert.equal(result.openingCash, 100000000);
assert.equal(result.closingCash, 250000000);
assert.equal(result.operatingCashFlow, 10000000);
assert.equal(result.investingCashFlow, -50000000);
assert.equal(result.financingCashFlow, 190000000);
assert.equal(result.netChangeInCash, 150000000);
assert.equal(result.reconciliationDifference, 0);
assert.equal(result.openingCash + result.netChangeInCash, result.closingCash);

console.log('✔ Prompt 23-D cash flow statement engine passed');
