import type { CurrencyType } from '../types';

export type ComplianceCountryCode = 'IR' | 'AF' | 'TJ' | 'SA' | 'AE' | 'IQ' | 'OM' | 'INTL';
export type ComplianceLocale = 'fa-IR' | 'fa-AF' | 'tg-TJ' | 'ar-SA' | 'ar-AE' | 'ar-IQ' | 'en-US';
export type CalendarSystem = 'jalali_ir' | 'jalali_af' | 'hijri_gregorian' | 'gregorian';

export interface CountryComplianceProfile {
  countryCode: ComplianceCountryCode;
  defaultCurrency: CurrencyType;
  defaultCalendar: CalendarSystem;
  defaultLocale: ComplianceLocale;
  direction: 'rtl' | 'ltr';
  enableTaxpayerSystem: boolean;
  enableSayadChecks: boolean;
  enableSsoInsurance: boolean;
  vatScheme: 'ir_moadian' | 'gcc_zatca' | 'gcc_fta' | 'simple';
  defaultVatRate: number;
}

const COMPLIANCE_PROFILES: Record<ComplianceCountryCode, CountryComplianceProfile> = {
  IR: {
    countryCode: 'IR',
    defaultCurrency: 'IRT',
    defaultCalendar: 'jalali_ir',
    defaultLocale: 'fa-IR',
    direction: 'rtl',
    enableTaxpayerSystem: true,
    enableSayadChecks: true,
    enableSsoInsurance: true,
    vatScheme: 'ir_moadian',
    defaultVatRate: 10
  },
  AF: {
    countryCode: 'AF',
    defaultCurrency: 'AFN',
    defaultCalendar: 'jalali_af',
    defaultLocale: 'fa-AF',
    direction: 'rtl',
    enableTaxpayerSystem: false,
    enableSayadChecks: false,
    enableSsoInsurance: false,
    vatScheme: 'simple',
    defaultVatRate: 0
  },
  TJ: {
    countryCode: 'TJ',
    defaultCurrency: 'TJS',
    defaultCalendar: 'gregorian',
    defaultLocale: 'tg-TJ',
    direction: 'ltr',
    enableTaxpayerSystem: false,
    enableSayadChecks: false,
    enableSsoInsurance: false,
    vatScheme: 'simple',
    defaultVatRate: 0
  },
  SA: {
    countryCode: 'SA',
    defaultCurrency: 'SAR',
    defaultCalendar: 'hijri_gregorian',
    defaultLocale: 'ar-SA',
    direction: 'rtl',
    enableTaxpayerSystem: false,
    enableSayadChecks: false,
    enableSsoInsurance: false,
    vatScheme: 'gcc_zatca',
    defaultVatRate: 0
  },
  AE: {
    countryCode: 'AE',
    defaultCurrency: 'AED',
    defaultCalendar: 'hijri_gregorian',
    defaultLocale: 'ar-AE',
    direction: 'rtl',
    enableTaxpayerSystem: false,
    enableSayadChecks: false,
    enableSsoInsurance: false,
    vatScheme: 'gcc_fta',
    defaultVatRate: 0
  },
  IQ: {
    countryCode: 'IQ',
    defaultCurrency: 'IQD',
    defaultCalendar: 'hijri_gregorian',
    defaultLocale: 'ar-IQ',
    direction: 'rtl',
    enableTaxpayerSystem: false,
    enableSayadChecks: false,
    enableSsoInsurance: false,
    vatScheme: 'simple',
    defaultVatRate: 0
  },
  OM: {
    countryCode: 'OM',
    defaultCurrency: 'OMR',
    defaultCalendar: 'hijri_gregorian',
    defaultLocale: 'ar-AE',
    direction: 'rtl',
    enableTaxpayerSystem: false,
    enableSayadChecks: false,
    enableSsoInsurance: false,
    vatScheme: 'gcc_fta',
    defaultVatRate: 0
  },
  INTL: {
    countryCode: 'INTL',
    defaultCurrency: 'USD',
    defaultCalendar: 'gregorian',
    defaultLocale: 'en-US',
    direction: 'ltr',
    enableTaxpayerSystem: false,
    enableSayadChecks: false,
    enableSsoInsurance: false,
    vatScheme: 'simple',
    defaultVatRate: 0
  }
};

export function getComplianceProfile(countryCode?: string): CountryComplianceProfile {
  const normalizedCode = countryCode?.trim().toUpperCase() as ComplianceCountryCode | undefined;
  return COMPLIANCE_PROFILES[normalizedCode || 'IR'] || COMPLIANCE_PROFILES.IR;
}
