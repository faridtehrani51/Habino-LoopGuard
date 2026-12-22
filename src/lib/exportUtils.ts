import { Client, Invoice, Transaction, AccountingEntry, Check, CompanySettings, CurrencyType } from '../types';
import { formatCurrency, toPersianDigits } from './currencyUtils';
export { ReportGenerationService, TenantReportSecurityException } from './reportGenerationService';

/**
 * Builds a clean, cross-OS-safe Unicode filename with a single lowercase extension.
 * Preserves company names while removing bidi controls and filesystem-unsafe characters.
 */
export function buildSafeExportFilename(
  parts: Array<string | number | undefined | null>,
  extension: 'pdf' | 'png' | 'csv' | 'json',
  fallbackPrefix = 'Habino-Export'
): string {
  const safeExt = extension.toLowerCase();
  const normalizeDigits = (val: string) =>
    val
      .replace(/[۰-۹]/g, ch => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(ch)))
      .replace(/[٠-٩]/g, ch => String('٠١٢٣٤٥٦٧٨٩'.indexOf(ch)));

  const cleanSegment = (value: string) =>
    normalizeDigits(value.normalize('NFC'))
      .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u206F]/g, '')
      .replace(/[^\p{L}\p{N}\p{M}_-]+/gu, '-')
      .replace(/-+/g, '-')
      .replace(/^[-_]+|[-_]+$/g, '');

  const cleanedParts = parts
    .map(part => {
      if (part === undefined || part === null) return '';
      return cleanSegment(String(part));
    })
    .filter(Boolean);

  const dateStamp = new Date().toISOString().slice(0, 10);
  const stem = (cleanedParts.length > 0 ? cleanedParts.join('-') : cleanSegment(fallbackPrefix))
    .replace(/\.+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-_]+|[-_]+$/g, '')
    .slice(0, 64);

  const finalStem = stem || 'Export';
  const endsWithDate = /\d{4}-\d{2}-\d{2}$/.test(finalStem);
  return `${endsWithDate ? finalStem : `${finalStem}-${dateStamp}`}.${safeExt}`;
}

/**
 * Minimum safe lifetime for Blob object URLs used in browser downloads.
 * Revoking earlier (e.g., 0ms–1500ms) can abort Chromium mid-stream or during
 * a Save As dialog / Safe Browsing scan, leaving a stuck `.crdownload` file.
 */
export const SAFE_BLOB_REVOKE_DELAY_MS = 120_000;

const activeBlobUrls = new Set<string>();
let blobCleanupListenerRegistered = false;

const ensureBlobCleanupListener = () => {
  if (blobCleanupListenerRegistered || typeof window === 'undefined') return;
  blobCleanupListenerRegistered = true;
  window.addEventListener('pagehide', () => {
    for (const url of activeBlobUrls) {
      URL.revokeObjectURL(url);
    }
    activeBlobUrls.clear();
  });
};

/**
 * Triggers a reliable browser download from a Blob without prematurely revoking its object URL.
 */
export function downloadBlobFile(blob: Blob, filename: string): void {
  if (!blob || blob.size === 0) {
    throw new Error('فایل خروجی خالی است و امکان دانلود آن وجود ندارد.');
  }
  ensureBlobCleanupListener();
  const url = URL.createObjectURL(blob);
  activeBlobUrls.add(url);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  window.setTimeout(() => {
    if (link.parentNode) link.parentNode.removeChild(link);
  }, 1000);
  window.setTimeout(() => {
    if (activeBlobUrls.delete(url)) {
      URL.revokeObjectURL(url);
    }
  }, SAFE_BLOB_REVOKE_DELAY_MS);
}

/**
 * Helper to trigger browser download of CSV file with UTF-8 BOM
 * ensuring Excel in Windows/Mac displays Persian/Farsi texts correctly without mojibake.
 */
export function downloadCsvWithBom(filename: string, csvContent: string) {
  const BOM = '\uFEFF';
  const blob = new Blob([BOM + csvContent], { type: 'text/csv;charset=utf-8;' });
  downloadBlobFile(blob, filename);
}

/**
 * Escapes CSV field value handling quotes, commas and newlines
 */
function escapeCsv(val: any): string {
  if (val === undefined || val === null) return '""';
  const str = String(val).replace(/"/g, '""');
  return `"${str}"`;
}

export function exportClientsDirectoryToCsv(
  clients: Client[],
  balances: ReadonlyMap<string, number>,
  currency: CurrencyType,
  includeFinancials: boolean,
  clientMetrics?: ReadonlyMap<string, { salesTotal: number; invoicesCount: number }>,
  companyName?: string
): void {
  const headers = [
    'نام طرف‌حساب',
    'نام شرکت',
    'شماره تماس',
    'نشانی',
    'کد پستی',
    'عرض جغرافیایی',
    'طول جغرافیایی'
  ];
  if (includeFinancials) headers.push('مانده حساب', 'ماهیت مانده');
  if (clientMetrics) {
    headers.push('گروه');
    if (includeFinancials) headers.push('تعداد فاکتور', 'جمع فروش');
  }

  const rows = clients.map(client => {
    const balance = includeFinancials
      ? balances.get(client.id) ?? client.balance ?? 0
      : 0;
    const row: Array<string | number> = [
      client.name,
      client.companyName || '',
      client.phone || '',
      client.address || '',
      client.postalCode || '',
      client.lat ?? client.latitude ?? '',
      client.lng ?? client.longitude ?? ''
    ];
    if (includeFinancials) {
      row.push(
        formatCurrency(balance, currency),
        balance > 0 ? 'بدهکار' : balance < 0 ? 'بستانکار' : 'تسویه'
      );
    }
    if (clientMetrics) {
      row.push(typeof client.metadata?.group === 'string' ? client.metadata.group : '');
      if (includeFinancials) {
        const metrics = clientMetrics.get(client.id);
        row.push(metrics?.invoicesCount || 0, formatCurrency(metrics?.salesTotal || 0, currency));
      }
    }
    return row.map(escapeCsv).join(',');
  });

  downloadCsvWithBom(
    buildSafeExportFilename([companyName, 'Clients-Directory'], 'csv', 'Clients-Directory'),
    [headers.map(escapeCsv).join(','), ...rows].join('\r\n')
  );
}

/**
 * Generates and downloads Excel-compatible CSV for the Contacts Ledger Review table
 */
export function exportContactsLedgerToCsv(
  items: Array<{
    client: Client;
    totalDebit: number;
    totalCredit: number;
    currentBalance: number;
    diagnosis: string;
    creditLimit: number;
    totalRecords: number;
    lastActivityDate: string;
  }>,
  currency: any,
  companyName: string = 'مجموعه اقتصادی'
) {
  const metaLines = [
    escapeCsv(`دفتر معین اشخاص و کارنامه مالی طرف‌های حساب - ${companyName}`),
    ['نام مجموعه صادرکننده:', companyName, 'تاریخ استخراج گزارش:', new Date().toLocaleDateString('fa-IR'), 'تعداد کل مخاطبان:', items.length].map(escapeCsv).join(','),
    ''
  ];

  const headers = [
    'ردیف',
    'نام طرف‌حساب',
    'نوع شخص',
    'نام شرکت / مجموعه',
    'کد تفصیلی حسابداری',
    'شماره تماس',
    'کد ملی / شناسه اقتصادی',
    'گردش بدهکار (ریال/تومان)',
    'گردش بستانکار (ریال/تومان)',
    'مانده نهایی حساب',
    'تشخیص ماهیت',
    'سقف اعتبار',
    'تعداد اسناد و مدارک',
    'تاریخ آخرین گردش'
  ];

  const rows = items.map((item, index) => {
    const c = item.client;
    return [
      escapeCsv(index + 1),
      escapeCsv(c.name || ''),
      escapeCsv(c.type === 'corporate' ? 'حقوقی' : 'حقیقی'),
      escapeCsv(c.companyName || ''),
      escapeCsv(c.id.length > 8 ? `ACC-${c.id.substring(0, 6)}` : c.id),
      escapeCsv(c.phone || ''),
      escapeCsv(c.nationalCode || c.economicCode || ''),
      escapeCsv(Math.round(item.totalDebit)),
      escapeCsv(Math.round(item.totalCredit)),
      escapeCsv(Math.round(Math.abs(item.currentBalance))),
      escapeCsv(item.diagnosis),
      escapeCsv(item.creditLimit > 0 ? Math.round(item.creditLimit) : 'نامحدود'),
      escapeCsv(item.totalRecords),
      escapeCsv(item.lastActivityDate || '—')
    ].join(',');
  });

  const totalDebit = items.reduce((s, i) => s + i.totalDebit, 0);
  const totalCredit = items.reduce((s, i) => s + i.totalCredit, 0);
  const totalBalance = items.reduce((s, i) => s + i.currentBalance, 0);

  const footerRow = [
    escapeCsv('جمع کل'),
    escapeCsv(`تعداد: ${items.length} طرف‌حساب`),
    escapeCsv(''),
    escapeCsv(''),
    escapeCsv(''),
    escapeCsv(''),
    escapeCsv(''),
    escapeCsv(Math.round(totalDebit)),
    escapeCsv(Math.round(totalCredit)),
    escapeCsv(Math.round(Math.abs(totalBalance))),
    escapeCsv(totalBalance > 0 ? 'بدهکار کل' : totalBalance < 0 ? 'بستانکار کل' : 'تراز'),
    escapeCsv(''),
    escapeCsv(''),
    escapeCsv('')
  ].join(',');

  const csvContent = [...metaLines, headers.map(escapeCsv).join(','), ...rows, footerRow].join('\r\n');
  downloadCsvWithBom(
    buildSafeExportFilename(['Habino', 'Contacts-Ledger', companyName], 'csv', 'Habino-Contacts-Ledger'),
    csvContent
  );
}

/**
 * Generates and downloads full Statement / Card of Account for a single client
 */
export function exportClientStatementToCsv(
  client: Client,
  rows: Array<{
    date: string;
    typeFa: string;
    referenceNumber: string;
    description: string;
    debit: number;
    credit: number;
    runningBalance: number;
    diagnosis: string;
  }>,
  companyName: string
) {
  const tenantCompany = companyName || 'مجموعه اقتصادی';
  const metaLines = [
    escapeCsv(`صورتحساب تفصیلی و گردش اسناد مالی - ${tenantCompany}`),
    ['نام طرف‌حساب:', client.name, 'نوع:', client.type === 'corporate' ? 'شخصیت حقوقی' : 'شخصیت حقیقی'].map(escapeCsv).join(','),
    ['شرکت صادرکننده:', tenantCompany, 'شماره تماس مخاطب:', client.phone || '-'].map(escapeCsv).join(','),
    ['تاریخ استخراج:', new Date().toLocaleDateString('fa-IR'), 'کد تفصیلی:', `ACC-${client.id.slice(0, 6)}`].map(escapeCsv).join(',')
  ];

  const headers = [
    'ردیف',
    'تاریخ',
    'نوع سند',
    'شماره عطف / فاکتور / چک',
    'شرح آرتیکل مالی',
    'بدهکار (افزایش طلب)',
    'بستانکار (کاهش طلب / پرداخت)',
    'مانده پس از سند',
    'تشخیص'
  ];

  const dataRows = rows.map((r, idx) => [
    escapeCsv(idx + 1),
    escapeCsv(r.date),
    escapeCsv(r.typeFa),
    escapeCsv(r.referenceNumber),
    escapeCsv(r.description),
    escapeCsv(Math.round(r.debit)),
    escapeCsv(Math.round(r.credit)),
    escapeCsv(Math.round(r.runningBalance)),
    escapeCsv(r.diagnosis)
  ].join(','));

  const totalDebit = rows.reduce((s, r) => s + r.debit, 0);
  const totalCredit = rows.reduce((s, r) => s + r.credit, 0);
  const finalBal = totalDebit - totalCredit;

  const summaryRow = [
    escapeCsv('جمع کل گردش'),
    escapeCsv(''),
    escapeCsv(''),
    escapeCsv(''),
    escapeCsv(''),
    escapeCsv(Math.round(totalDebit)),
    escapeCsv(Math.round(totalCredit)),
    escapeCsv(Math.round(Math.abs(finalBal))),
    escapeCsv(finalBal > 0 ? 'بدهکار' : finalBal < 0 ? 'بستانکار' : 'تسویه')
  ].join(',');

  const csvContent = [...metaLines, '', headers.map(escapeCsv).join(','), ...dataRows, summaryRow].join('\r\n');
  downloadCsvWithBom(
    buildSafeExportFilename(['Habino', 'Statement', client.id?.slice(0, 8)], 'csv', 'Habino-Statement'),
    csvContent
  );
}

/**
 * Creates friendly SMS or WhatsApp text notification for client balance reminder
 */
export function buildClientBalanceReminderMessage(
  client: Client,
  balance: number,
  companyName: string,
  currency: any
): string {
  const absBal = Math.abs(balance);
  const formattedBal = formatCurrency(absBal, currency);
  const dateStr = new Date().toLocaleDateString('fa-IR');

  if (balance > 0) {
    // Client is Debtor (Must Pay)
    return `مخاطب گرامی جناب آقای/سرکار خانم ${client.name}،
با سلام و احترام؛
پیرو بررسی دفاتر مالی و حسابداری ${companyName} در تاریخ ${toPersianDigits(dateStr)}، مانده بدهی حساب تجاری شما مبلغ ${formattedBal} می‌باشد.
خواهشمند است جهت هماهنگی و تسویه حساب یا دریافت صورتحساب تفصیلی اقدام فرمایید.
با تشکر، امور مالی ${companyName}`;
  } else if (balance < 0) {
    // Client is Creditor
    return `همکار گرامی جناب آقای/سرکار خانم ${client.name}،
با سلام؛
طبق دفاتر حسابداری ${companyName} در تاریخ ${toPersianDigits(dateStr)}، بستانکاری شما نزد این مجموعه مبلغ ${formattedBal} ثبت گردیده است.
امور مالی ${companyName}`;
  } else {
    return `مخاطب گرامی ${client.name}،
با سلام؛
حساب تجاری شما در دفاتر مالی ${companyName} تا تاریخ ${toPersianDigits(dateStr)} کاملاً تسویه و دارای تراز صفر می‌باشد.
از همکاری صمیمانه شما سپاسگزاریم.
امور مالی ${companyName}`;
  }
}

/**
 * Builds Excel-compatible CSV content for a single invoice with safe escaping on all cells.
 */
export function buildSingleInvoiceCsvContent(
  invoice: Invoice,
  settings: CompanySettings,
  doubleEntries?: AccountingEntry[]
): string {
  const currencyLabel = settings.currency === 'IRR' ? 'ریال' : 'تومان';
  const typeMap: Record<string, string> = {
    sale: 'فاکتور فروش کالا و خدمات',
    purchase: 'فاکتور خرید کالا و خدمات',
    service: 'فاکتور خدمات مهندسی',
    proforma_sale: 'پیش‌فاکتور فروش',
    proforma_purchase: 'پیش‌فاکتور خرید',
    proforma: 'پیش‌فاکتور',
    sale_return: 'برگشت از فروش',
    purchase_return: 'برگشت از خرید'
  };

  const tenantName = settings.name || 'مجموعه اقتصادی';
  const hasVat = Number(invoice.totalTax || 0) > 0;
  const isProforma = invoice.type === 'proforma_sale' || invoice.type === 'proforma_purchase' || invoice.type === 'proforma';
  const invoiceTotalLabel = hasVat
    ? isProforma ? 'جمع کل برآورد با مالیات ارزش افزوده' : 'جمع کل اقلام با مالیات ارزش افزوده'
    : isProforma ? 'مبلغ نهایی پیش‌فاکتور' : 'مبلغ نهایی قابل پرداخت';

  const row = (...cells: unknown[]) => cells.map(escapeCsv).join(',');

  const metaLines = [
    row(`خروجی رسمی سند مالی و فاکتور - ${tenantName}`),
    row('نام مجموعه صادرکننده:', tenantName, 'شناسه اقتصادی:', settings.economicCode || '—'),
    row('نوع سند:', typeMap[invoice.type] || invoice.type, 'شماره سند / فاکتور:', invoice.invoiceNumber),
    row('طرف‌حساب (مخاطب):', invoice.clientName || 'نامشخص', 'شناسه مخاطب:', invoice.clientId),
    row('تاریخ صدور:', invoice.date, 'تاریخ سررسید:', invoice.dueDate || 'نقدی'),
    row('واحد پولی:', currencyLabel, 'وضعیت تسویه:', invoice.status === 'paid' ? 'تسویه‌شده' : 'در انتظار پرداخت')
  ];

  // جدول تفکیکی اقلام کالا و خدمات
  const itemHeaders = [
    'ردیف',
    'کد کالا/خدمت',
    'شرح کالا یا خدمات',
    'تعداد / مقدار',
    'واحد سنجش',
    'فی واحد (نرخ)',
    'تخفیف ردیف',
    'درصد مالیات',
    'مبلغ مالیات ردیف',
    'مبلغ کل ردیف'
  ];

  const itemRows = (invoice.items || []).map((item, idx) => {
    const qtyNum = Number(item.quantity);
    const qty = Number.isFinite(qtyNum) ? qtyNum : 0;
    const priceNum = Number(item.unitPrice);
    const price = Number.isFinite(priceNum) ? priceNum : 0;
    const discountNum = Number(item.discount);
    const discount = Number.isFinite(discountNum) ? discountNum : 0;
    const taxRateNum = Number(item.taxRate);
    const taxRate = Number.isFinite(taxRateNum) ? taxRateNum : 0;
    const baseTotal = qty * price;
    const discountedTotal = Math.max(0, baseTotal - discount);
    const taxAmount = (discountedTotal * taxRate) / 100;
    const rawTotal = Number(item.total);
    const itemTotal = Number.isFinite(rawTotal) && rawTotal >= 0 ? rawTotal : (discountedTotal + taxAmount);

    return row(
      idx + 1,
      item.code || item.id || `ITEM-${idx + 1}`,
      item.description || (item as any).name || 'خدمت / کالا',
      qty,
      (item as any).unit || 'عدد',
      Math.round(price),
      Math.round(discount),
      `${taxRate}%`,
      Math.round(taxAmount),
      Math.round(itemTotal)
    );
  });

  // جدول خلاصه مالی فاکتور
  const summaryLines = [
    '',
    row('--- خلاصه ارقام مالی فاکتور ---'),
    row(hasVat ? 'جمع اقلام (قبل از مالیات):' : 'جمع کل اقلام:', Math.round(invoice.subtotal || 0)),
    row('مجموع تخفیفات:', Math.round(invoice.totalDiscount || 0)),
    ...(hasVat ? [row('مالیات بر ارزش افزوده:', Math.round(invoice.totalTax || 0))] : []),
    row(`${invoiceTotalLabel}:`, Math.round(invoice.grandTotal || 0)),
    row('مبلغ پرداختی (نقدی/پوز/بیعانه):', Math.round(invoice.amountPaid || 0)),
    row('مانده حساب تسویه‌نشده این سند:', Math.round(invoice.remainingAmount || 0)),
    row('تراز پیشین طرف‌حساب:', Math.round(invoice.previousBalance || 0)),
    row('تراز نهایی کل بدهی مخاطب:', Math.round(invoice.totalDebt || 0))
  ];

  // در صورت وجود آرتیکل‌های سند دوبل دفتر کل
  const entrySection: string[] = [];
  if (doubleEntries && doubleEntries.length > 0) {
    entrySection.push('', row(`--- آرتیکل‌های ثبتی دفتر کل دوبل (${tenantName}) ---`));
    entrySection.push(row('ردیف', 'کد حساب معین', 'عنوان حساب معین', 'شرح آرتیکل سند', 'بدهکار', 'بستانکار'));
    doubleEntries.forEach((entry, idx) => {
      entrySection.push(
        row(
          idx + 1,
          entry.accountCode || '—',
          entry.accountTitle || '—',
          entry.description || '—',
          Math.round(entry.debit || 0),
          Math.round(entry.credit || 0)
        )
      );
    });
  }

  return [
    ...metaLines,
    '',
    itemHeaders.map(escapeCsv).join(','),
    ...itemRows,
    ...summaryLines,
    ...entrySection
  ].join('\r\n');
}

export function exportSingleInvoiceToCsv(
  invoice: Invoice,
  settings: CompanySettings,
  doubleEntries?: AccountingEntry[]
) {
  const csvContent = buildSingleInvoiceCsvContent(invoice, settings, doubleEntries);
  const filename = buildSafeExportFilename(
    ['Habino', 'Invoice', invoice.invoiceNumber || 'factor'],
    'csv',
    'Habino-Invoice'
  );
  downloadCsvWithBom(filename, csvContent);
}

/**
 * خروجی اکسل/CSV جدول اسناد و فاکتورها جهت گزارش‌های مدیریتی و ممیزی
 */
export function exportInvoicesListToCsv(
  invoices: Invoice[],
  settings: CompanySettings
) {
  const currencyLabel = settings.currency === 'IRR' ? 'ریال' : 'تومان';
  const typeMap: Record<string, string> = {
    sale: 'فروش',
    purchase: 'خرید',
    service: 'خدمات',
    proforma_sale: 'پیش‌فاکتور فروش',
    proforma_purchase: 'پیش‌فاکتور خرید',
    proforma: 'پیش‌فاکتور',
    sale_return: 'برگشت از فروش',
    purchase_return: 'برگشت از خرید'
  };

  const statusMap: Record<string, string> = {
    paid: 'تسویه‌شده',
    pending: 'در انتظار پرداخت',
    overdue: 'سررسید گذشته',
    cancelled: 'لغوشده',
    draft: 'پیش‌نویس'
  };

  const tenantName = settings.name || 'مجموعه اقتصادی';
  const metaLines = [
    escapeCsv(`گزارش جامع اسناد مالی و فاکتورها - ${tenantName}`),
    ['مجموعه:', tenantName, 'تاریخ تهیه:', new Date().toLocaleDateString('fa-IR'), 'تعداد کل اسناد:', invoices.length].map(escapeCsv).join(','),
    ['واحد پولی:', currencyLabel].map(escapeCsv).join(',')
  ];

  const headers = [
    'ردیف',
    'شماره سند',
    'نوع سند',
    'تاریخ صدور',
    'تاریخ سررسید',
    'نام طرف‌حساب',
    'جمع ناخالص',
    'تخفیف',
    'مالیات',
    'مبلغ کل نهایی',
    'پرداختی نقدی',
    'مانده تسویه‌نشده',
    'وضعیت سند',
    'تعداد اقلام'
  ];

  const rows = invoices.map((inv, idx) => [
    escapeCsv(idx + 1),
    escapeCsv(inv.invoiceNumber),
    escapeCsv(typeMap[inv.type] || inv.type),
    escapeCsv(inv.date),
    escapeCsv(inv.dueDate || 'نقدی'),
    escapeCsv(inv.clientName || 'نامشخص'),
    escapeCsv(Math.round(inv.subtotal || 0)),
    escapeCsv(Math.round(inv.totalDiscount || 0)),
    escapeCsv(Math.round(inv.totalTax || 0)),
    escapeCsv(Math.round(inv.grandTotal || 0)),
    escapeCsv(Math.round(inv.amountPaid || 0)),
    escapeCsv(Math.round(inv.remainingAmount || 0)),
    escapeCsv(statusMap[inv.status] || inv.status),
    escapeCsv(inv.items?.length || 0)
  ].join(','));

  const sumGrandTotal = invoices.reduce((s, i) => s + (i.grandTotal || 0), 0);
  const sumPaid = invoices.reduce((s, i) => s + (i.amountPaid || 0), 0);
  const sumRemaining = invoices.reduce((s, i) => s + (i.remainingAmount || 0), 0);

  const footerRow = [
    escapeCsv('جمع کل ارقام'),
    escapeCsv(`تعداد: ${invoices.length} سند`),
    escapeCsv(''),
    escapeCsv(''),
    escapeCsv(''),
    escapeCsv(''),
    escapeCsv(''),
    escapeCsv(''),
    escapeCsv(''),
    escapeCsv(Math.round(sumGrandTotal)),
    escapeCsv(Math.round(sumPaid)),
    escapeCsv(Math.round(sumRemaining)),
    escapeCsv(''),
    escapeCsv('')
  ].join(',');

  const csvContent = [...metaLines, '', headers.map(escapeCsv).join(','), ...rows, footerRow].join('\r\n');
  downloadCsvWithBom(
    buildSafeExportFilename(['Habino', 'Invoices-Report'], 'csv', 'Habino-Invoices-Report'),
    csvContent
  );
}
