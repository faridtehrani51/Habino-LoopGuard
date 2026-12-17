import { CurrencyType } from '../types';

/**
 * واحد پول استاندارد پایه در دیتابیس و هسته محاسباتی هابینو: ریال ایران (IRR)
 * تمامی داده‌های مالی و اسناد افتتاحیه به صورت استاندارد در مبنای ریال نگهداری می‌شوند
 * تا از خطای ۱۰ برابری محاسبات هنگام سوئیچ کاربر میان تومان و ریال جلوگیری گردد.
 */
export const BASE_FINANCIAL_CURRENCY: CurrencyType = 'IRR';
export const IRT_TO_IRR_MULTIPLIER = 10;
export const USD_TO_IRR_MULTIPLIER = 600000; // مبنای پیش‌فرض تسعیر ارز دلار

export function getCurrencyDecimals(currency: CurrencyType): 0 | 2 | 3 {
  switch (currency) {
    case 'IRT':
    case 'IRR':
    case 'IQD':
      return 0;
    case 'OMR':
    case 'KWD':
    case 'BHD':
      return 3;
    default:
      return 2;
  }
}

export function toMinorUnits(amount: number, currency: CurrencyType): number {
  if (!Number.isFinite(amount)) throw new Error('مبلغ برای تبدیل به واحد خرد باید عدد متناهی باشد.');
  return Math.round(amount * (10 ** getCurrencyDecimals(currency)));
}

export function fromMinorUnits(minorAmount: number, currency: CurrencyType): number {
  if (!Number.isFinite(minorAmount)) throw new Error('مبلغ خرد باید عدد متناهی باشد.');
  return minorAmount / (10 ** getCurrencyDecimals(currency));
}

export function getExchangeRateToBase(currency: CurrencyType = 'IRT'): number {
  switch (currency) {
    case 'IRT':
      return IRT_TO_IRR_MULTIPLIER;
    case 'IRR':
      return 1;
    case 'USD':
      return USD_TO_IRR_MULTIPLIER;
    default:
      throw new Error(`نرخ تسعیر ارز ${currency} به واحد پایه تعریف نشده است.`);
  }
}

/**
 * تبدیل هر واحد پولی به واحد پایه مالی سیستم (ریال)
 */
export function toBaseCurrency(amount: number | undefined | null, fromCurrency: CurrencyType = 'IRT'): number {
  if (amount === undefined || amount === null || isNaN(amount)) return 0;
  const rate = getExchangeRateToBase(fromCurrency);
  return Math.round(amount * rate);
}

/**
 * تبدیل از واحد پایه سیستم (ریال) به واحد انتخابی کاربر جهت نمایش در UI
 */
export function fromBaseCurrency(baseAmount: number | undefined | null, toCurrency: CurrencyType = 'IRT'): number {
  if (baseAmount === undefined || baseAmount === null || isNaN(baseAmount)) return 0;
  const rate = getExchangeRateToBase(toCurrency);
  return rate === 0 ? 0 : Math.round(baseAmount / rate);
}

/**
 * تبدیل مستقیم بین دو واحد ارزی مختلف
 */
export function convertCurrency(
  amount: number | undefined | null,
  fromCurrency: CurrencyType,
  toCurrency: CurrencyType
): number {
  if (amount === undefined || amount === null || isNaN(amount)) return 0;
  if (fromCurrency === toCurrency) return amount;
  const inBase = toBaseCurrency(amount, fromCurrency);
  return fromBaseCurrency(inBase, toCurrency);
}

export function formatCurrency(amount: number | undefined | null, currency: CurrencyType = 'IRT', locale?: string): string {
  if (amount === undefined || amount === null || isNaN(amount)) return '۰ تومان';

  switch (currency) {
    case 'IRT':
      return `${new Intl.NumberFormat(locale || 'fa-IR', { maximumFractionDigits: 0 }).format(Math.round(amount))} تومان`;
    case 'IRR':
      return `${new Intl.NumberFormat(locale || 'fa-IR', { maximumFractionDigits: 0 }).format(Math.round(amount))} ریال`;
    default:
      return new Intl.NumberFormat(locale || (currency === 'USD' || currency === 'EUR' ? 'en-US' : 'fa-IR'), {
        style: 'currency',
        currency,
        minimumFractionDigits: getCurrencyDecimals(currency),
        maximumFractionDigits: getCurrencyDecimals(currency)
      }).format(amount);
  }
}

/**
 * فرمت مبلغ ذخیره شده در مبنای ریال برای نمایش در واحد جاری کاربر
 */
export function formatBaseCurrency(baseAmount: number | undefined | null, targetCurrency: CurrencyType = 'IRT'): string {
  const converted = fromBaseCurrency(baseAmount, targetCurrency);
  return formatCurrency(converted, targetCurrency);
}

export function toPersianDigits(num: number | string | undefined | null): string {
  if (num === undefined || num === null) return '';
  const persianDigits = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
  return num.toString().replace(/\d/g, (x) => persianDigits[parseInt(x, 10)]);
}

export function normalizeLocalizedNumericInput(value: string): string {
  return value
    .replace(/[۰-۹]/g, digit => String(digit.charCodeAt(0) - 1776))
    .replace(/[٠-٩]/g, digit => String(digit.charCodeAt(0) - 1632))
    .replace(/[٬,]/g, '')
    .replace(/٫/g, '.')
    .trim();
}
