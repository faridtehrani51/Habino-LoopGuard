import type { CompanySettings, CurrencyType } from '../types';

const asRecord = (value: unknown): Record<string, any> => {
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, any>
    : {};
};

export const normalizeCompanySettingsRow = (input: Record<string, any>): CompanySettings => {
  const row = input || {};
  const meta = asRecord(row.metadata);
  const latitude = Number(meta.lat ?? meta.latitude ?? meta.habino_latitude);
  const longitude = Number(meta.lng ?? meta.longitude ?? meta.habino_longitude);
  return {
    name: row.name || meta.name || 'شرکت هابینو',
    ownerName: row.owner_name || row.ownerName || meta.ownerName || '',
    legalName: row.legal_name || row.legalName || meta.legalName || '',
    nationalId: row.national_code || row.nationalId || row.national_id || meta.nationalId || '',
    economicCode: row.economic_code || row.economicCode || meta.economicCode || '',
    registrationNumber: row.registration_number || row.registrationNumber || meta.registrationNumber || '',
    phone: row.phone || meta.phone || '',
    email: row.email || meta.email || '',
    address: row.address || meta.address || '',
    postalCode: row.postal_code || row.postalCode || meta.postalCode || '',
    lat: Number.isFinite(latitude) && latitude >= -90 && latitude <= 90 ? latitude : undefined,
    lng: Number.isFinite(longitude) && longitude >= -180 && longitude <= 180 ? longitude : undefined,
    latitude: Number.isFinite(latitude) && latitude >= -90 && latitude <= 90 ? latitude : undefined,
    longitude: Number.isFinite(longitude) && longitude >= -180 && longitude <= 180 ? longitude : undefined,
    website: row.website || meta.website || '',
    currency: (row.currency || meta.currency || 'IRT') as CurrencyType,
    defaultTaxRate: Number(row.tax_rate ?? row.default_tax_rate ?? meta.defaultTaxRate ?? 10),
    invoiceNote: row.invoice_note || row.invoiceNote || meta.invoiceNote || '',
    invoiceTerms: row.invoice_terms || row.invoiceTerms || meta.invoiceTerms || '',
    logoUrl: row.logo_url || row.logoUrl || meta.logoUrl || '',
    stampUrl: row.stamp_url || row.stampUrl || meta.stampUrl || '',
    signatureUrl: row.signature_url || row.signatureUrl || meta.signatureUrl || '',
    defaultInvoiceTemplate: row.default_template || row.template || meta.defaultInvoiceTemplate || 'professional',
    defaultInvoiceDesign: row.default_invoice_design || row.design_config || meta.defaultInvoiceDesign || undefined,
    themePreset: row.theme_preset || meta.themePreset || undefined,
    themeMode: row.theme_mode || meta.themeMode || undefined,
    openingPeriodStatus: meta.openingPeriodStatus || undefined,
    allowSupportReadOnlyAccess: meta.allowSupportReadOnlyAccess === true,
    supportAccessGrantedUntil: typeof meta.supportAccessGrantedUntil === 'string'
      ? meta.supportAccessGrantedUntil
      : undefined,
    supportAccessUpdatedAt: typeof meta.supportAccessUpdatedAt === 'string'
      ? meta.supportAccessUpdatedAt
      : undefined,
    guild: row.guild || meta.guild || 'services',
    ssoConfig: meta.ssoConfig || undefined
  };
};
