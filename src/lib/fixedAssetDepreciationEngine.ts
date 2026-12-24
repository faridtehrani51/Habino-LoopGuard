export interface FixedAssetCard {
  id: string;
  assetTag: string;
  categoryAccountCode: '20601' | '20602' | '20603' | '20604' | '20605';
  acquisitionDate: string;
  acquisitionCost: number;
  salvageValue: number;
  usefulLifeMonths: number;
  method: 'straight_line' | 'declining_balance';
  annualRatePercent?: number;
  isNonDepreciable?: boolean;
}

export interface DepreciationPeriodRow {
  period: number;
  openingBookValue: number;
  depreciationExpense: number;
  accumulatedDepreciation: number;
  closingBookValue: number;
}

export interface BalancedDraftEntry {
  accountCode: string;
  accountTitle: string;
  debit: number;
  credit: number;
}

export interface FixedAssetDepreciationResult {
  schedule: DepreciationPeriodRow[];
  draftEntries: Array<{ period: number; entries: BalancedDraftEntry[] }>;
}

export interface AssetDisposalResult {
  saleOrDisposalDate: string;
  saleProceeds: number;
  bookValueAtDisposal: number;
  accumulatedDepreciation: number;
  gainOrLoss: number;
  resultType: 'gain' | 'loss' | 'break_even';
}

const roundMoney = (value: number) => Math.round((Number(value) || 0) * 100) / 100;

export function calculateFixedAssetDepreciation(asset: FixedAssetCard): FixedAssetDepreciationResult {
  const cost = roundMoney(asset.acquisitionCost);
  const salvage = roundMoney(Math.max(0, asset.salvageValue));
  if (cost < 0 || salvage > cost) throw new Error('بهای تمام‌شده و ارزش اسقاط دارایی نامعتبر است.');
  if (asset.categoryAccountCode === '20601' || asset.isNonDepreciable) {
    return { schedule: [], draftEntries: [] };
  }
  if (!Number.isInteger(asset.usefulLifeMonths) || asset.usefulLifeMonths <= 0) {
    throw new Error('عمر مفید دارایی معتبر نیست.');
  }

  const schedule: DepreciationPeriodRow[] = [];
  const draftEntries: Array<{ period: number; entries: BalancedDraftEntry[] }> = [];
  let accumulated = 0;
  let opening = cost;

  for (let period = 1; period <= asset.usefulLifeMonths; period += 1) {
    let expense: number;
    if (asset.method === 'straight_line') {
      expense = period === asset.usefulLifeMonths
        ? roundMoney(Math.max(0, cost - salvage - accumulated))
        : roundMoney((cost - salvage) / asset.usefulLifeMonths);
    } else {
      const annualRate = asset.annualRatePercent
        ? asset.annualRatePercent / 100
        : 2 / asset.usefulLifeMonths * 12;
      expense = roundMoney(opening * annualRate / 12);
    }

    const maxExpense = roundMoney(Math.max(0, opening - salvage));
    expense = roundMoney(Math.min(expense, maxExpense));
    const closing = roundMoney(Math.max(salvage, opening - expense));
    accumulated = roundMoney(accumulated + expense);
    schedule.push({
      period,
      openingBookValue: opening,
      depreciationExpense: expense,
      accumulatedDepreciation: accumulated,
      closingBookValue: closing
    });
    draftEntries.push({
      period,
      entries: [
        { accountCode: '60106', accountTitle: 'هزینه استهلاک', debit: expense, credit: 0 },
        { accountCode: '21101', accountTitle: 'استهلاک انباشته دارایی‌های ثابت', debit: 0, credit: expense }
      ]
    });
    opening = closing;
  }

  return { schedule, draftEntries };
}

export function calculateAssetDisposal(
  asset: FixedAssetCard,
  saleProceeds: number,
  accumulatedDepreciation: number,
  saleOrDisposalDate: string
): AssetDisposalResult {
  const proceeds = roundMoney(saleProceeds);
  const accumulated = roundMoney(Math.max(0, accumulatedDepreciation));
  const bookValue = roundMoney(Math.max(0, asset.acquisitionCost - accumulated));
  const gainOrLoss = roundMoney(proceeds - bookValue);
  return {
    saleOrDisposalDate,
    saleProceeds: proceeds,
    bookValueAtDisposal: bookValue,
    accumulatedDepreciation: accumulated,
    gainOrLoss,
    resultType: gainOrLoss > 0 ? 'gain' : gainOrLoss < 0 ? 'loss' : 'break_even'
  };
}
