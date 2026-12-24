import assert from 'node:assert/strict';
import { generateTaxReporting } from '../src/lib/taxReportingEngine';

const result = generateTaxReporting({
  fiscalQuarter: { year: 1405, quarter: 2 },
  clients: [{
    id: 'c-1',
    name: 'مشتری آزمایش',
    nationalId: '10101234567',
    economicId: '14001234567',
    personType: 'legal',
    postalCode: '1234567890',
    province: 'تهران',
    city: 'تهران'
  }],
  invoices: [
    { id: 's1', type: 'sale', date: '1405/04/10', status: 'posted', clientId: 'c-1', subtotal: 1000000, totalDiscount: 100000, totalTax: 90000, grandTotal: 990000 },
    { id: 'sr1', type: 'sale_return', date: '1405/05/10', status: 'posted', clientId: 'c-1', subtotal: 100000, grandTotal: 100000 },
    { id: 'p1', type: 'purchase', date: '1405/05/12', status: 'posted', clientId: 'c-1', subtotal: 500000, grandTotal: 550000 },
    { id: 'pr1', type: 'purchase_return', date: '1405/06/10', status: 'posted', clientId: 'c-1', subtotal: 50000, grandTotal: 55000 }
  ],
  accountingEntries: [
    { accountCode: '20301', debit: 0, credit: 39500 }
  ]
});

assert.equal(result.vat.taxableSales, 990000);
assert.equal(result.vat.salesReturns, 100000);
assert.equal(result.vat.taxablePurchases, 550000);
assert.equal(result.vat.purchaseReturns, 55000);
assert.equal(result.vat.vatTax, 62300);
assert.equal(result.vat.duty, 26700);
assert.equal(result.vat.purchaseCredit, 49500);
assert.equal(result.vat.netPayable, 39500);
assert.equal(result.article169.length, 1);
assert.equal(result.warnings.length, 0);
assert.match(result.csvOutput, /مشتری آزمایش/);
assert.match(result.jsonOutput, /article169/);

console.log('✔ Prompt 23-B tax reporting 169/VAT engine passed');
