export interface TaxInvoiceItem {
  quantity: number;
  unitPrice: number;
  discount?: number;
  taxRate?: number;
  total?: number;
}

export interface TaxInvoice {
  id: string;
  invoiceNumber?: string;
  type: 'sale' | 'sale_return' | 'purchase' | 'purchase_return' | 'service';
  date: string;
  status?: string;
  clientId?: string;
  subtotal?: number;
  totalDiscount?: number;
  totalTax?: number;
  grandTotal?: number;
  taxExempt?: boolean;
  items?: TaxInvoiceItem[];
}

export interface TaxParty {
  id: string;
  name: string;
  nationalId?: string;
  economicId?: string;
  personType?: 'real' | 'legal';
  postalCode?: string;
  province?: string;
  city?: string;
  address?: string;
}

export interface TaxLedgerEntry {
  accountCode: string;
  debit: number;
  credit: number;
  date?: string;
  referenceId?: string;
  clientId?: string;
}

export interface TaxQuarter {
  year: number;
  quarter: 1 | 2 | 3 | 4;
}

export interface TaxReportingInput {
  invoices: TaxInvoice[];
  clients: TaxParty[];
  fiscalQuarter: TaxQuarter;
  accountingEntries: TaxLedgerEntry[];
}

export interface VatReturnResult {
  taxableSales: number;
  exemptSales: number;
  salesReturns: number;
  taxablePurchases: number;
  purchaseReturns: number;
  vatTax: number;
  duty: number;
  purchaseCredit: number;
  netPayable: number;
  glVatBalance: number;
  reconciliationDifference: number;
}

export interface Article169Row {
  partyId: string;
  partyName: string;
  partyTaxId: string;
  personType: 'real' | 'legal';
  postalCode: string;
  province: string;
  city: string;
  purchaseAmount: number;
  purchaseReturnAmount: number;
  saleAmount: number;
  saleReturnAmount: number;
}

export interface TaxReportingResult {
  vat: VatReturnResult;
  article169: Article169Row[];
  warnings: string[];
  jsonOutput: string;
  csvOutput: string;
}

const roundMoney = (value: number) => Math.round((Number(value) || 0) * 100) / 100;
const floorRial = (value: number) => Math.floor(Number(value) || 0);

const quarterRange = (quarter: TaxQuarter): { start: string; end: string } => {
  const startMonth = (quarter.quarter - 1) * 3 + 1;
  const endMonth = startMonth + 2;
  return { start: `${quarter.year}/${String(startMonth).padStart(2, '0')}/01`, end: `${quarter.year}/${String(endMonth).padStart(2, '0')}/31` };
};

const parseJalali = (date: string): number => {
  const match = date.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})/);
  if (!match) return 0;
  return Number(match[1]) * 10000 + Number(match[2]) * 100 + Number(match[3]);
};

const invoiceNetBase = (invoice: TaxInvoice): number =>
  roundMoney(
    Number(invoice.grandTotal) ||
    (Number(invoice.subtotal) || 0) - (Number(invoice.totalDiscount) || 0) + (Number(invoice.totalTax) || 0)
  );

export function buildArticle169Csv(rows: Article169Row[]): string {
  const headers = ['شناسه طرف', 'نام', 'شناسه ملی یا اقتصادی', 'نوع شخص', 'کد پستی', 'استان', 'شهر', 'خرید', 'برگشت خرید', 'فروش', 'برگشت فروش'];
  const lines = [headers.join(','), ...rows.map(row => [
    row.partyId, row.partyName, row.partyTaxId, row.personType, row.postalCode, row.province, row.city,
    row.purchaseAmount, row.purchaseReturnAmount, row.saleAmount, row.saleReturnAmount
  ].join(','))];
  return lines.join('\n');
}

export function generateTaxReporting(input: TaxReportingInput): TaxReportingResult {
  const range = quarterRange(input.fiscalQuarter);
  const start = parseJalali(range.start);
  const end = parseJalali(range.end);
  const quarterInvoices = input.invoices.filter(invoice => {
    const date = parseJalali(invoice.date);
    return date >= start && date <= end && invoice.status !== 'draft' && invoice.status !== 'cancelled';
  });

  let taxableSales = 0;
  let exemptSales = 0;
  let salesReturns = 0;
  let taxablePurchases = 0;
  let purchaseReturns = 0;
  for (const invoice of quarterInvoices) {
    const amount = invoiceNetBase(invoice);
    if (invoice.type === 'sale' || invoice.type === 'service') {
      if (invoice.taxExempt) exemptSales += amount;
      else taxableSales += amount;
    } else if (invoice.type === 'sale_return') {
      salesReturns += amount;
    } else if (invoice.type === 'purchase') {
      if (invoice.taxExempt) exemptSales += 0;
      else taxablePurchases += amount;
    } else if (invoice.type === 'purchase_return') {
      purchaseReturns += amount;
    }
  }

  taxableSales = floorRial(taxableSales);
  taxablePurchases = floorRial(taxablePurchases);
  salesReturns = floorRial(salesReturns);
  purchaseReturns = floorRial(purchaseReturns);
  const vatTax = floorRial((taxableSales - salesReturns) * 0.07);
  const duty = floorRial((taxableSales - salesReturns) * 0.03);
  const purchaseCredit = floorRial((taxablePurchases - purchaseReturns) * 0.10);
  const netPayable = vatTax + duty - purchaseCredit;

  const glVatBalance = roundMoney(
    input.accountingEntries
      .filter(entry => entry.accountCode === '20301')
      .reduce((sum, entry) => sum + Number(entry.credit || 0) - Number(entry.debit || 0), 0)
  );
  const reconciliationDifference = roundMoney(netPayable - glVatBalance);

  const parties = new Map(input.clients.map(client => [client.id, client]));
  const article169Map = new Map<string, Article169Row>();
  for (const invoice of quarterInvoices) {
    const party = parties.get(invoice.clientId || '');
    if (!party) continue;
    const row = article169Map.get(party.id) || {
      partyId: party.id,
      partyName: party.name,
      partyTaxId: party.economicId || party.nationalId || '',
      personType: party.personType || (/^\d{11}$/.test(party.nationalId || '') ? 'real' : 'legal'),
      postalCode: party.postalCode || '',
      province: party.province || '',
      city: party.city || '',
      purchaseAmount: 0,
      purchaseReturnAmount: 0,
      saleAmount: 0,
      saleReturnAmount: 0
    };
    const amount = invoiceNetBase(invoice);
    if (invoice.type === 'purchase') row.purchaseAmount += amount;
    if (invoice.type === 'purchase_return') row.purchaseReturnAmount += amount;
    if (invoice.type === 'sale' || invoice.type === 'service') row.saleAmount += amount;
    if (invoice.type === 'sale_return') row.saleReturnAmount += amount;
    article169Map.set(party.id, row);
  }

  const article169 = [...article169Map.values()].map(row => ({
    ...row,
    purchaseAmount: floorRial(row.purchaseAmount),
    purchaseReturnAmount: floorRial(row.purchaseReturnAmount),
    saleAmount: floorRial(row.saleAmount),
    saleReturnAmount: floorRial(row.saleReturnAmount)
  }));
  const warnings: string[] = [];
  for (const row of article169) {
    if (!/^\d{10}$|^\d{11}$/.test(row.partyTaxId)) warnings.push(`طرف‌حساب ${row.partyName}: کد ملی/اقتصادی معتبر نیست.`);
    if (!row.postalCode || !row.province || !row.city) warnings.push(`طرف‌حساب ${row.partyName}: آدرس یا کد پستی ناقص است.`);
  }
  if (reconciliationDifference !== 0) warnings.push(`اختلاف تطبیق مالیات با دفتر کل 20301: ${reconciliationDifference}`);

  const vat: VatReturnResult = {
    taxableSales,
    exemptSales: floorRial(exemptSales),
    salesReturns,
    taxablePurchases,
    purchaseReturns,
    vatTax,
    duty,
    purchaseCredit,
    netPayable,
    glVatBalance,
    reconciliationDifference
  };
  return {
    vat,
    article169,
    warnings,
    jsonOutput: JSON.stringify({ vat, article169, warnings }, null, 2),
    csvOutput: buildArticle169Csv(article169)
  };
}
