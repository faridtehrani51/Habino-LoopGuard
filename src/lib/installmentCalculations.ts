export interface InstallmentPlanAmounts {
  monthlyCommissionRate: number;
  installmentCount: number;
  headInterest: boolean;
  operationCost: number;
  amortizationMode?: 'equal_principal' | 'equal_installment_pmt';
  annualInterestRatePercent?: number;
  principalAmount?: number;
}

const roundMoney = (amount: number) => Math.round((amount + Number.EPSILON) * 100) / 100;

export function calculateAnnuityPayment(principal: number, annualRatePercent: number, installmentCount: number): number {
  if (!Number.isFinite(principal) || principal < 0) throw new Error('مبلغ اصل اقساط نامعتبر است.');
  if (!Number.isInteger(installmentCount) || installmentCount <= 0) throw new Error('تعداد اقساط نامعتبر است.');
  const monthlyRate = Number(annualRatePercent) / 1200;
  if (!Number.isFinite(monthlyRate) || monthlyRate < 0) throw new Error('نرخ بهره اقساط نامعتبر است.');
  if (monthlyRate === 0) return roundMoney(principal / installmentCount);
  const factor = Math.pow(1 + monthlyRate, installmentCount);
  return roundMoney(principal * (monthlyRate * factor) / (factor - 1));
}

export function calculateInstallmentPlanAmounts(
  principal: number,
  input: InstallmentPlanAmounts
) {
  const effectiveMonths = input.headInterest
    ? (input.installmentCount + 1) / 2
    : input.installmentCount;
  const commission = roundMoney(
    principal * (input.monthlyCommissionRate / 100) * effectiveMonths
  );
  const operationCost = roundMoney(input.operationCost);
  const annuityPayment = input.amortizationMode === 'equal_installment_pmt'
    ? calculateAnnuityPayment(principal, input.annualInterestRatePercent || 0, input.installmentCount)
    : undefined;

  return {
    commission,
    operationCost,
    totalPayable: roundMoney(principal + commission + operationCost),
    ...(annuityPayment !== undefined ? { annuityPayment } : {})
  };
}
