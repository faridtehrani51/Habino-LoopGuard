export interface CashFlowEntry {
  date: string;
  accountCode: string;
  debit: number;
  credit: number;
  description?: string;
  referenceId?: string;
  purpose?: string;
}

export interface AccountPostingContractLike {
  statementSection: string;
  naturalBalance: 'debit' | 'credit' | 'both';
}

export interface CashFlowInput {
  accountingEntries: CashFlowEntry[];
  startDate: string;
  endDate: string;
  accountPostingContracts?: Record<string, AccountPostingContractLike>;
}

export interface CashFlowResult {
  operatingCashFlow: number;
  investingCashFlow: number;
  financingCashFlow: number;
  openingCash: number;
  closingCash: number;
  netChangeInCash: number;
  reconciliationDifference: number;
  operatingDetails: Record<string, number>;
  investingDetails: Record<string, number>;
  financingDetails: Record<string, number>;
}

const roundMoney = (value: number) => Math.round((Number(value) || 0) * 100) / 100;

const netDebit = (entry: CashFlowEntry) => roundMoney(Number(entry.debit || 0) - Number(entry.credit || 0));

function inRange(date: string, startDate: string, endDate: string): boolean {
  const toKey = (value: string) => {
    const match = value.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})/);
    return match ? Number(match[1]) * 10000 + Number(match[2]) * 100 + Number(match[3]) : 0;
  };
  const key = toKey(date);
  return key === 0 || (key >= toKey(startDate) && key <= toKey(endDate));
}

export function generateCashFlowStatement(input: CashFlowInput): CashFlowResult {
  const entries = input.accountingEntries.filter(entry =>
    /^101\d{2}$/.test(entry.accountCode) ||
    /^20[1-6]\d{2}$/.test(entry.accountCode) ||
    /^2050[123]$/.test(entry.accountCode) ||
    /^40501$/.test(entry.accountCode) ||
    /^3010[12]$/.test(entry.accountCode) ||
    /^20402$/.test(entry.accountCode) ||
    /^6010[1-5]$/.test(entry.accountCode) ||
    /^20301$/.test(entry.accountCode) ||
    /^401\d{2}$/.test(entry.accountCode) ||
    /^201\d{2}$/.test(entry.accountCode)
  );

  const allCashEntries = entries.filter(entry => /^101\d{2}$/.test(entry.accountCode));
  const openingCash = roundMoney(
    allCashEntries
      .filter(entry => entry.date && !inRange(entry.date, input.startDate, input.endDate))
      .reduce((sum, entry) => sum + netDebit(entry), 0)
  );
  const periodCashEntries = allCashEntries.filter(entry =>
    !entry.date || inRange(entry.date, input.startDate, input.endDate)
  );
  const closingCash = roundMoney(openingCash + periodCashEntries.reduce((sum, entry) => sum + netDebit(entry), 0));

  const operatingDetails: Record<string, number> = {
    customerReceipts: 0,
    supplierPayments: 0,
    payrollAndBenefits: 0,
    taxes: 0,
    operatingExpenses: 0
  };
  const investingDetails: Record<string, number> = {
    fixedAssetPurchases: 0,
    fixedAssetSales: 0,
    loansGranted: 0
  };
  const financingDetails: Record<string, number> = {
    loanProceeds: 0,
    loanRepayments: 0,
    ownerContributions: 0,
    ownerWithdrawals: 0,
    dividendsPaid: 0
  };

  for (const entry of entries) {
    if (!entry.date || inRange(entry.date, input.startDate, input.endDate)) {
      const debit = roundMoney(entry.debit);
      const credit = roundMoney(entry.credit);
      if (/^101\d{2}$/.test(entry.accountCode)) {
        const net = debit - credit;
        if (entry.purpose === 'customer_receipt') operatingDetails.customerReceipts += net;
        else if (entry.purpose === 'supplier_payment') operatingDetails.supplierPayments += net;
        else if (entry.purpose === 'payroll') operatingDetails.payrollAndBenefits += net;
        else if (entry.purpose === 'tax') operatingDetails.taxes += net;
        else if (entry.purpose === 'operating_expense') operatingDetails.operatingExpenses += net;
        else if (entry.purpose === 'fixed_asset_purchase') investingDetails.fixedAssetPurchases += net;
        else if (entry.purpose === 'fixed_asset_sale') investingDetails.fixedAssetSales += net;
        else if (entry.purpose === 'loan_granted') investingDetails.loansGranted += net;
        else if (entry.purpose === 'loan_proceeds') financingDetails.loanProceeds += net;
        else if (entry.purpose === 'loan_repayment') financingDetails.loanRepayments += net;
        else if (entry.purpose === 'owner_contribution') financingDetails.ownerContributions += net;
        else if (entry.purpose === 'owner_withdrawal') financingDetails.ownerWithdrawals += net;
        else if (entry.purpose === 'dividend_paid') financingDetails.dividendsPaid += net;
        continue;
      }
      if (/^401\d{2}$/.test(entry.accountCode)) operatingDetails.customerReceipts += credit - debit;
      if (/^201\d{2}$/.test(entry.accountCode)) operatingDetails.supplierPayments += debit - credit;
      if (/^60101$/.test(entry.accountCode) || /^20302$/.test(entry.accountCode)) operatingDetails.payrollAndBenefits += debit - credit;
      if (/^20301$/.test(entry.accountCode) || /^20303$/.test(entry.accountCode)) operatingDetails.taxes += debit - credit;
      if (/^60102$/.test(entry.accountCode) || /^60103$/.test(entry.accountCode) || /^60104$/.test(entry.accountCode) || /^60105$/.test(entry.accountCode)) {
        operatingDetails.operatingExpenses += debit - credit;
      }
      if (/^206\d{2}$/.test(entry.accountCode)) {
        const net = debit - credit;
        if (net > 0) investingDetails.fixedAssetPurchases -= net;
        else investingDetails.fixedAssetSales -= net;
      }
      if (entry.accountCode === '10404') investingDetails.loansGranted += debit - credit;
      if (entry.accountCode === '20503' || entry.accountCode === '40501') {
        const net = credit - debit;
        if (net > 0) financingDetails.loanProceeds += net;
        else financingDetails.loanRepayments += net;
      }
      if (entry.accountCode === '30101') {
        financingDetails.ownerContributions += credit - debit;
      }
      if (entry.accountCode === '30102') {
        const net = debit - credit;
        if (net > 0) financingDetails.ownerWithdrawals += net;
      }
      if (entry.accountCode === '20402') financingDetails.dividendsPaid += debit - credit;
    }
  }

  for (const key of Object.keys(operatingDetails)) operatingDetails[key] = roundMoney(operatingDetails[key]);
  for (const key of Object.keys(investingDetails)) investingDetails[key] = roundMoney(investingDetails[key]);
  for (const key of Object.keys(financingDetails)) financingDetails[key] = roundMoney(financingDetails[key]);

  const operatingCashFlow = roundMoney(Object.values(operatingDetails).reduce((sum, value) => sum + value, 0));
  const investingCashFlow = roundMoney(Object.values(investingDetails).reduce((sum, value) => sum + value, 0));
  const financingCashFlow = roundMoney(Object.values(financingDetails).reduce((sum, value) => sum + value, 0));
  const netChangeInCash = roundMoney(operatingCashFlow + investingCashFlow + financingCashFlow);
  const reconciliationDifference = roundMoney(openingCash + netChangeInCash - closingCash);

  return {
    operatingCashFlow,
    investingCashFlow,
    financingCashFlow,
    openingCash,
    closingCash,
    netChangeInCash,
    reconciliationDifference,
    operatingDetails,
    investingDetails,
    financingDetails
  };
}
