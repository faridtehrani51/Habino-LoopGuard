import assert from 'node:assert/strict';
import {
  calculateAssetDisposal,
  calculateFixedAssetDepreciation,
  FixedAssetCard
} from '../src/lib/fixedAssetDepreciationEngine';

const base: FixedAssetCard = {
  id: 'asset-1',
  assetTag: 'AST-001',
  categoryAccountCode: '20603',
  acquisitionDate: '1405/01/01',
  acquisitionCost: 120000,
  salvageValue: 12000,
  usefulLifeMonths: 12,
  method: 'straight_line'
};

const land: FixedAssetCard = { ...base, categoryAccountCode: '20601', isNonDepreciable: true };
assert.equal(calculateFixedAssetDepreciation(land).schedule.length, 0);

const monthly = calculateFixedAssetDepreciation(base);
assert.equal(monthly.schedule.length, 12);
assert.equal(monthly.schedule[0].depreciationExpense, 9000);
assert.equal(monthly.schedule.at(-1)?.closingBookValue, 12000);
for (const draft of monthly.draftEntries) {
  const debit = draft.entries.reduce((sum, entry) => sum + entry.debit, 0);
  const credit = draft.entries.reduce((sum, entry) => sum + entry.credit, 0);
  assert.equal(debit, credit);
}

const threeYears = calculateFixedAssetDepreciation({ ...base, usefulLifeMonths: 36, acquisitionCost: 360000, salvageValue: 36000 });
assert.equal(threeYears.schedule[0].depreciationExpense, 9000);
assert.equal(threeYears.schedule.at(-1)?.closingBookValue, 36000);

const declining = calculateFixedAssetDepreciation({
  ...base,
  acquisitionCost: 120000,
  salvageValue: 12000,
  usefulLifeMonths: 24,
  method: 'declining_balance',
  annualRatePercent: 20
});
assert.equal(declining.schedule.at(-1)?.closingBookValue >= 12000, true);

const gain = calculateAssetDisposal(base, 150000, 90000, '1405/12/29');
assert.equal(gain.resultType, 'gain');
assert.equal(gain.gainOrLoss, 120000);
const loss = calculateAssetDisposal(base, 20000, 90000, '1405/12/29');
assert.equal(loss.resultType, 'loss');

console.log('✔ Prompt 23-C fixed asset depreciation engine passed');
