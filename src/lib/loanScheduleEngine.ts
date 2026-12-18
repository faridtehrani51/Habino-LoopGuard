import { cleanDateStr, jalaliToGregorian } from './dateUtils';

export type LoanDirection = 'received' | 'granted';

export interface LoanScheduleInput {
  direction: LoanDirection;
  principalAmount: number;
  annualContractRatePercent: number;
  installmentCount: number;
  firstDueDate: string;
  directTransactionCosts?: number;
}

export interface LoanScheduleRow {
  installmentNumber: number;
  dueDate: string;
  openingPrincipal: number;
  principalAmount: number;
  contractualInterestAmount: number;
  paymentAmount: number;
  openingCarryingAmount: number;
  effectiveInterestAmount: number;
  closingCarryingAmount: number;
}

export interface LoanSchedule {
  direction: LoanDirection;
  principalAmount: number;
  directTransactionCosts: number;
  initialCarryingAmount: number;
  monthlyContractRate: number;
  effectiveMonthlyRate: number;
  installments: LoanScheduleRow[];
  totalContractualInterest: number;
  totalContractualPayments: number;
  totalEffectiveInterest: number;
}

const roundMoney = (amount: number): number =>
  Math.round((amount + Number.EPSILON) * 100) / 100;

const getJalaliMonthLength = (year: number, month: number): number => {
  if (month <= 6) return 31;
  if (month <= 11) return 30;
  const start = jalaliToGregorian(year, 1, 1);
  const next = jalaliToGregorian(year + 1, 1, 1);
  const yearLength = Math.round(
    (Date.UTC(next.gy, next.gm - 1, next.gd) - Date.UTC(start.gy, start.gm - 1, start.gd)) / 86400000
  );
  return yearLength - 336;
};

function installmentDate(firstDueDate: string, monthOffset: number): string {
  const match = cleanDateStr(firstDueDate).match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/);
  if (!match) throw new Error('تاریخ اولین سررسید معتبر نیست.');

  const firstYear = Number(match[1]);
  const firstMonth = Number(match[2]);
  const day = Number(match[3]);
  if (
    firstMonth < 1 ||
    firstMonth > 12 ||
    day < 1 ||
    day > getJalaliMonthLength(firstYear, firstMonth)
  ) {
    throw new Error('تاریخ اولین سررسید معتبر نیست.');
  }

  const absoluteMonth = firstYear * 12 + firstMonth - 1 + monthOffset;
  const year = Math.floor(absoluteMonth / 12);
  const month = (absoluteMonth % 12) + 1;
  const dayOfMonth = Math.min(day, getJalaliMonthLength(year, month));
  return `${year}/${String(month).padStart(2, '0')}/${String(dayOfMonth).padStart(2, '0')}`;
}

function presentValueDifference(rate: number, payments: number[], initialCarryingAmount: number): number {
  return payments.reduce(
    (value, payment, index) => value + payment / Math.pow(1 + rate, index + 1),
    -initialCarryingAmount
  );
}

function solveMonthlyEffectiveRate(payments: number[], initialCarryingAmount: number): number {
  let low = -0.999999;
  let high = 1;
  let lowValue = presentValueDifference(low, payments, initialCarryingAmount);
  let highValue = presentValueDifference(high, payments, initialCarryingAmount);

  while (highValue > 0 && high < 1_000_000) {
    high *= 2;
    highValue = presentValueDifference(high, payments, initialCarryingAmount);
  }

  if (!Number.isFinite(lowValue) || !Number.isFinite(highValue) || lowValue <= 0 || highValue >= 0) {
    throw new Error('محاسبه نرخ بهره مؤثر برای جریان‌های نقدی قرارداد ممکن نشد.');
  }

  for (let iteration = 0; iteration < 120; iteration++) {
    const midpoint = (low + high) / 2;
    const midpointValue = presentValueDifference(midpoint, payments, initialCarryingAmount);
    if (midpointValue > 0) {
      low = midpoint;
      lowValue = midpointValue;
    } else {
      high = midpoint;
      highValue = midpointValue;
    }
  }

  return (low + high) / 2;
}

export function calculateLoanSchedule(input: LoanScheduleInput): LoanSchedule {
  const principal = roundMoney(Number(input.principalAmount));
  const annualRate = Number(input.annualContractRatePercent);
  const count = Number(input.installmentCount);
  const directCosts = roundMoney(
    input.directTransactionCosts === undefined ? 0 : Number(input.directTransactionCosts)
  );

  if (
    !['received', 'granted'].includes(input.direction) ||
    !Number.isFinite(principal) ||
    principal <= 0 ||
    !Number.isFinite(annualRate) ||
    annualRate < 0 ||
    !Number.isInteger(count) ||
    count < 1 ||
    count > 600 ||
    !Number.isFinite(directCosts) ||
    directCosts < 0 ||
    (input.direction === 'received' && directCosts >= principal)
  ) {
    throw new Error('مبلغ، نرخ، تعداد اقساط یا هزینه مستقیم قرارداد وام معتبر نیست.');
  }

  const initialCarryingAmount = roundMoney(
    input.direction === 'received' ? principal - directCosts : principal + directCosts
  );
  const monthlyContractRate = annualRate / 1200;
  const basePrincipal = roundMoney(principal / count);
  let outstandingPrincipal = principal;
  const contractualRows = Array.from({ length: count }, (_, index) => {
    const principalAmount = index === count - 1
      ? roundMoney(outstandingPrincipal)
      : Math.min(basePrincipal, outstandingPrincipal);
    const contractualInterestAmount = roundMoney(outstandingPrincipal * monthlyContractRate);
    const paymentAmount = roundMoney(principalAmount + contractualInterestAmount);
    const row = {
      installmentNumber: index + 1,
      dueDate: installmentDate(input.firstDueDate, index),
      openingPrincipal: roundMoney(outstandingPrincipal),
      principalAmount,
      contractualInterestAmount,
      paymentAmount
    };
    outstandingPrincipal = roundMoney(outstandingPrincipal - principalAmount);
    return row;
  });

  const payments = contractualRows.map(row => row.paymentAmount);
  const effectiveMonthlyRate = solveMonthlyEffectiveRate(payments, initialCarryingAmount);
  let carryingAmount = initialCarryingAmount;
  let totalEffectiveInterest = 0;
  const installments = contractualRows.map((row, index) => {
    const openingCarryingAmount = roundMoney(carryingAmount);
    const effectiveInterestAmount = index === contractualRows.length - 1
      ? roundMoney(row.paymentAmount - openingCarryingAmount)
      : roundMoney(openingCarryingAmount * effectiveMonthlyRate);
    carryingAmount = roundMoney(openingCarryingAmount + effectiveInterestAmount - row.paymentAmount);
    totalEffectiveInterest = roundMoney(totalEffectiveInterest + effectiveInterestAmount);
    return {
      ...row,
      openingCarryingAmount,
      effectiveInterestAmount,
      closingCarryingAmount: index === contractualRows.length - 1 ? 0 : carryingAmount
    };
  });

  return {
    direction: input.direction,
    principalAmount: principal,
    directTransactionCosts: directCosts,
    initialCarryingAmount,
    monthlyContractRate,
    effectiveMonthlyRate,
    installments,
    totalContractualInterest: roundMoney(
      contractualRows.reduce((total, row) => total + row.contractualInterestAmount, 0)
    ),
    totalContractualPayments: roundMoney(
      contractualRows.reduce((total, row) => total + row.paymentAmount, 0)
    ),
    totalEffectiveInterest
  };
}

export interface EarlyLoanSettlementInput {
  installments: Array<{
    status: 'pending' | 'paid' | 'overdue';
    openingPrincipal: number;
    principalAmount: number;
    contractualInterestAmount: number;
    effectiveInterestAmount: number;
    openingCarryingAmount: number;
    closingCarryingAmount: number;
    paymentAmount: number;
  }>;
  accruedInterestRatio?: number; // 0..1 of the next unpaid installment's interest already accrued
  earlySettlementFee?: number;
}

export interface EarlyLoanSettlementQuote {
  remainingInstallmentCount: number;
  remainingPrincipal: number;
  remainingCarryingAmount: number;
  accruedInterestAmount: number;
  waivedFutureInterest: number;
  waivedContractualInterest: number;
  earlySettlementFee: number;
  payoffAmount: number;
}

/**
 * محاسبه تسویه زودهنگام قرارداد وام با بخشش/کسر سود غیرموعد باقی‌مانده
 * بر پایه ارزش دفتری (effective rate) و حفظ تراز دوبل.
 */
export function calculateEarlyLoanSettlement(input: EarlyLoanSettlementInput): EarlyLoanSettlementQuote {
  const unpaid = input.installments.filter(item => item.status !== 'paid');
  if (unpaid.length === 0) {
    throw new Error('هیچ قسط پرداخت‌نشده‌ای برای تسویه زودهنگام وجود ندارد.');
  }
  const accruedRatio = input.accruedInterestRatio === undefined ? 0 : Number(input.accruedInterestRatio);
  const fee = roundMoney(input.earlySettlementFee === undefined ? 0 : Number(input.earlySettlementFee));
  if (!Number.isFinite(accruedRatio) || accruedRatio < 0 || accruedRatio > 1) {
    throw new Error('نسبت سود تعلق‌گرفته باید بین ۰ و ۱ باشد.');
  }
  if (!Number.isFinite(fee) || fee < 0) {
    throw new Error('کارمزد تسویه زودهنگام نمی‌تواند منفی باشد.');
  }

  const remainingPrincipal = roundMoney(unpaid.reduce((sum, row) => sum + Number(row.principalAmount || 0), 0));
  const remainingCarryingAmount = roundMoney(unpaid[0].openingCarryingAmount);
  const totalRemainingEffectiveInterest = roundMoney(
    unpaid.reduce((sum, row) => sum + Number(row.effectiveInterestAmount || 0), 0)
  );
  const totalRemainingContractualInterest = roundMoney(
    unpaid.reduce((sum, row) => sum + Number(row.contractualInterestAmount || 0), 0)
  );
  const accruedInterestAmount = roundMoney(Number(unpaid[0].effectiveInterestAmount || 0) * accruedRatio);
  const waivedFutureInterest = roundMoney(Math.max(0, totalRemainingEffectiveInterest - accruedInterestAmount));
  const waivedContractualInterest = roundMoney(
    Math.max(0, totalRemainingContractualInterest - Number(unpaid[0].contractualInterestAmount || 0) * accruedRatio)
  );
  const payoffAmount = roundMoney(remainingCarryingAmount + accruedInterestAmount + fee);

  return {
    remainingInstallmentCount: unpaid.length,
    remainingPrincipal,
    remainingCarryingAmount,
    accruedInterestAmount,
    waivedFutureInterest,
    waivedContractualInterest,
    earlySettlementFee: fee,
    payoffAmount
  };
}

export interface LatePenaltyInput {
  overdueAmount: number;
  daysOverdue: number;
  annualPenaltyRatePercent: number;
  daysInYear?: 365 | 366;
}

export interface LatePenaltyResult {
  overdueAmount: number;
  daysOverdue: number;
  annualPenaltyRatePercent: number;
  dailyPenaltyRate: number;
  penaltyAmount: number;
}

/**
 * محاسبه جریمه دیرکرد روزشمار برای اقساط سررسیدگذشته.
 */
export function calculateLatePaymentPenalty(input: LatePenaltyInput): LatePenaltyResult {
  const overdueAmount = roundMoney(Number(input.overdueAmount));
  const daysOverdue = Math.floor(Number(input.daysOverdue));
  const annualPenaltyRatePercent = Number(input.annualPenaltyRatePercent);
  const daysInYear = input.daysInYear ?? 365;

  if (!Number.isFinite(overdueAmount) || overdueAmount <= 0) {
    throw new Error('مبلغ معوق برای محاسبه جریمه دیرکرد باید مثبت باشد.');
  }
  if (!Number.isFinite(daysOverdue) || daysOverdue < 0) {
    throw new Error('تعداد روز تأخیر معتبر نیست.');
  }
  if (!Number.isFinite(annualPenaltyRatePercent) || annualPenaltyRatePercent < 0) {
    throw new Error('نرخ سالانه جریمه دیرکرد معتبر نیست.');
  }

  const dailyPenaltyRate = annualPenaltyRatePercent / 100 / daysInYear;
  const penaltyAmount = roundMoney(overdueAmount * dailyPenaltyRate * daysOverdue);
  return {
    overdueAmount,
    daysOverdue,
    annualPenaltyRatePercent,
    dailyPenaltyRate,
    penaltyAmount
  };
}

