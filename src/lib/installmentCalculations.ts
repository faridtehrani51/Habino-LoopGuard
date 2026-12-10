export interface InstallmentPlanAmounts {
  monthlyCommissionRate: number;
  installmentCount: number;
  headInterest: boolean;
  operationCost: number;
}

const roundMoney = (amount: number) => Math.round((amount + Number.EPSILON) * 100) / 100;

export function calculateInstallmentPlanAmounts(
  principal: number,
  input: InstallmentPlanAmounts
) {
  const effectiveMonths = input.headInterest
    ? input.installmentCount / 2 + 1
    : input.installmentCount;
  const commission = roundMoney(
    principal * (input.monthlyCommissionRate / 100) * effectiveMonths
  );
  const operationCost = roundMoney(input.operationCost);

  return {
    commission,
    operationCost,
    totalPayable: roundMoney(principal + commission + operationCost)
  };
}
