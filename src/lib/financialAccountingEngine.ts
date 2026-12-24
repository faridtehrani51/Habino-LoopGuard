/**
 * Habino Financial Accounting Engine (Unified Financial Kernel)
 * هسته محاسبات استاندارد مالی و حسابداری دوبل هابینو
 * 
 * پیاده‌سازی منطبق بر استانداردهای سازمان حسابرسی و اصول پذیرفته‌شده حسابداری (GAAP / IFRS):
 * ۱. معادله اساسی حسابداری: دارایی‌ها = بدهی‌ها + حقوق صاحبان سهام
 * ۲. اصل تطابق هزینه‌ها و درآمدها (Matching Principle)
 * ۳. بهای تمام‌شده کالای فروش‌رفته (COGS) و تفکیک سود ناخالص از سود خالص
 * ۴. تفکیک جریان نقدینگی (Cash Flow) از سود و زیان تعهدی (Accrual P&L)
 * ۵. نسبت‌های استاندارد سلامت مالی (نسبت جاری، نسبت سریع، حاشیه سود)
 */

import { AccountingEntry, BankAccount, Check, Client, Installment, InventoryItem, Invoice, Project, Transaction } from '../types';
import { affectsProfitAndLoss } from './transactionAccounting';
import { getAccountPostingContract } from './chartOfAccountsData';

export interface IncomeStatementBreakdown {
  // ۱. فروش و درآمدهای عملیاتی
  grossSales: number;           // فروش ناخالص
  salesDiscounts: number;       // تخفیفات فروش
  salesReturns: number;         // برگشت از فروش
  netSales: number;             // فروش خالص

  // ۲. بهای تمام‌شده (COGS)
  goodsCost: number;            // بهای تمام‌شده کالاهای فروخته‌شده
  servicesCost: number;         // بهای تمام‌شده خدمات مستقیم و پروژه‌ها
  totalCogs: number;            // کل بهای تمام‌شده کالای فروش‌رفته (COGS)

  // ۳. سود ناخالص (Gross Profit)
  grossProfit: number;          // سود (زیان) ناخالص
  grossMarginPercent: number;   // حاشیه سود ناخالص (درصد)

  // ۴. هزینه‌های عملیاتی (OPEX)
  operatingExpenses: number;    // هزینه‌های اداری، عمومی، توزیع و فروش
  operatingProfit: number;      // سود (زیان) عملیاتی

  // ۵. اقلام غیرعملیاتی و مالیات
  otherIncomes: number;         // سایر درآمدهای غیرعملیاتی (سود بانکی، متفرقه)
  otherExpenses: number;        // سایر هزینه‌های غیرعملیاتی
  taxes: number;                // مالیات‌ها
  
  // ۶. سود خالص نهایی (Net Profit)
  netProfit: number;            // سود (زیان) خالص دوره
  netMarginPercent: number;     // حاشیه سود خالص (درصد)
}

export interface BalanceSheetSummary {
  cashAndBanks: number;         // نقد و بانک‌ها
  receivableChecks: number;     // اسناد دریافتنی نزد صندوق (چک‌های در جریان وصول)
  accountsReceivable: number;   // حساب‌ها و اسناد دریافتنی تجاری (طلب از مشتریان)
  inventoryValuation: number;   // موجودی کالای انبار به بهای تمام‌شده
  currentAssets: number;        // کل دارایی‌های جاری
  
  accountsPayable: number;      // حساب‌های پرداختنی تجاری (بدهی به بستانکاران)
  payableChecks: number;        // اسناد پرداختنی (چک‌های سررسیدنشده)
  currentLiabilities: number;   // کل بدهی‌های جاری
  longTermLiabilities?: number; // کل بدهی‌های بلندمدت (مثل تسهیلات ۴۰۵۰۱)

  workingCapital: number;       // سرمایه در گردش (دارایی جاری - بدهی جاری)
  netEquity: number;            // حقوق صاحبان سهام / خالص دارایی‌ها
  fixedAssetsNet?: number;      // دارایی‌های ثابت مشهود پس از کسر استهلاک انباشته (206xx - 211xx)
  totalAssets?: number;         // جمع کل دارایی‌ها (جاری + ثابت)
  totalLiabilities?: number;    // جمع کل بدهی‌ها
  statutoryEquity?: number;     // سرمایه، اندوخته‌ها و سود انباشته (گروه ۳xxxx)
  currentPeriodNetProfit?: number; // سود یا زیان خالص دوره جاری
  totalEquity?: number;         // جمع کل حقوق صاحبان سهام (گروه ۳xxxx + سود دوره)
  accountingEquationBalanced?: boolean; // توازن معادله اساسی حسابداری: دارایی‌ها = بدهی‌ها + سرمایه
}

export interface FinancialHealthRatios {
  currentRatio: number;         // نسبت جاری: دارایی جاری / بدهی جاری (ایمن >= ۱.۲)
  quickRatio: number;           // نسبت سریع (آنی): (دارایی جاری - موجودی کالا) / بدهی جاری (ایمن >= ۱.۰)
  debtRatio: number;            // نسبت بدهی: بدهی کل / دارایی کل
  liquidityStatus: 'stable' | 'watch' | 'warning' | 'critical';
  liquidityMessageFa: string;
}

export interface CashFlowSummary {
  actualAvailableCash: number;  // نقدینگی فعال و در دسترس در بانک‌ها و صندوق
  pendingIncomingChecks: number;// چک‌های ورودی در انتظار سررسید
  pendingOutgoingChecks: number;// چک‌های خروجی در انتظار پاس شدن
  predictive30DayCash: number;  // پیش‌بینی نقدینگی ۳۰ روزه (نقد + ورودی - خروجی)
}

export interface AccountingCycleResult {
  pnl: IncomeStatementBreakdown;
  balanceSheet: BalanceSheetSummary;
  ratios: FinancialHealthRatios;
  cashFlow: CashFlowSummary;
}

export interface CalculateAccountingCycleParams {
  invoices: Invoice[];
  transactions: Transaction[];
  inventory: InventoryItem[];
  projects?: Project[];
  checks?: Check[];
  bankAccounts?: BankAccount[];
  clients?: Client[];
  installments?: Installment[];
  accountingEntries?: AccountingEntry[];
}

const isInstallmentFeeItem = (item: { description?: string; metadata?: Record<string, any> }): boolean =>
  Boolean(item.metadata?.isInstallmentCharge) ||
  item.description === 'بهره فروش اقساطی' ||
  item.description === 'کارمزد خدمات تقسیط';

export function calculateInvoiceNetSalesAmount(invoice: Invoice): number {
  if (invoice.items?.length) {
    return invoice.items
      .filter(item => !isInstallmentFeeItem(item))
      .reduce((sum, item) => {
        const gross = (Number(item.quantity) || 0) * (Number(item.unitPrice) || 0);
        return sum + Math.max(0, gross - (Number(item.discount) || 0));
      }, 0);
  }

  const subtotal = Number(invoice.subtotal);
  if (Number.isFinite(subtotal) && (subtotal !== 0 || !Number.isFinite(Number(invoice.grandTotal)))) {
    return Math.max(0, subtotal - (Number(invoice.totalDiscount) || 0));
  }

  const grandTotal = Number(invoice.grandTotal);
  const totalTax = Number(invoice.totalTax) || 0;
  return Number.isFinite(grandTotal) ? Math.max(0, grandTotal - totalTax) : 0;
}

export function calculateSalesOutputVat(invoices: Invoice[]): number {
  return invoices
    .filter(inv =>
      !inv.is_deleted &&
      inv.status !== 'cancelled' &&
      inv.status !== 'draft' &&
      (inv.type === 'sale' || inv.type === 'service' || inv.type === 'sale_return')
    )
    .reduce(
      (total, invoice) =>
        total + (invoice.type === 'sale_return' ? -1 : 1) * (Number(invoice.totalTax) || 0),
      0
    );
}

export function calculatePurchaseInputVat(invoices: Invoice[]): number {
  return invoices
    .filter(inv =>
      !inv.is_deleted &&
      inv.status !== 'cancelled' &&
      inv.status !== 'draft' &&
      (inv.type === 'purchase' || inv.type === 'purchase_return')
    )
    .reduce(
      (total, invoice) =>
        total + (invoice.type === 'purchase_return' ? -1 : 1) * (Number(invoice.totalTax) || 0),
      0
    );
}

export function calculateNetVatPayable(invoices: Invoice[]): number {
  return calculateSalesOutputVat(invoices) - calculatePurchaseInputVat(invoices);
}

/**
 * تابع جامع محاسبه چرخه کامل حسابداری بر اساس استانداردهای دوبل و GAAP
 */
export function calculateAccountingCycle({
  invoices = [],
  transactions = [],
  inventory = [],
  projects = [],
  checks = [],
  bankAccounts = [],
  clients = [],
  installments = [],
  accountingEntries = []
}: CalculateAccountingCycleParams): AccountingCycleResult {

  // ۱. فیلتر کردن فاکتورهای معتبر و فعال (نادیده گرفتن فاکتورهای حذف شده یا باطل شده)
  const activeInvoices = invoices.filter(
    inv => !inv.is_deleted && inv.status !== 'cancelled' && inv.status !== 'draft'
  );

  // ۲. فاکتورهای فروش و برگشت از فروش
  const salesInvoices = activeInvoices.filter(inv => 
    inv.type === 'sale' || inv.type === 'service'
  );
  const returnInvoices = activeInvoices.filter(inv => inv.type === 'sale_return');

  // ۲.۱. محاسبه فروش ناخالص، تخفیفات و برگشت از فروش
  let grossSales = 0;
  let salesDiscounts = 0;

  salesInvoices.forEach(inv => {
    let invoiceItemsGross = 0;
    if (inv.items && inv.items.length > 0) {
      inv.items
        .filter(it => !isInstallmentFeeItem(it))
        .forEach(it => {
          const lineGross = (Number(it.quantity) || 0) * (Number(it.unitPrice) || 0);
          const lineDiscount = Number(it.discount) || 0;
          invoiceItemsGross += lineGross;
          salesDiscounts += lineDiscount;
        });
    } else {
      invoiceItemsGross = (Number(inv.subtotal) || 0) + (Number(inv.totalDiscount) || 0);
      salesDiscounts += Number(inv.totalDiscount) || 0;
    }
    grossSales += invoiceItemsGross;
  });

  const salesReturns = returnInvoices.reduce((sum, inv) => sum + calculateInvoiceNetSalesAmount(inv), 0);
  const netSales = grossSales - salesDiscounts - salesReturns;

  // ۲.۲. محاسبه بهای تمام‌شده کالای فروش‌رفته (Cost of Goods Sold - COGS)
  // برای هر قلم فاکتور فروش، بهای خرید واقعی کالا از کاردکس انبار یا متادیتای خرید استخراج می‌شود
  let goodsCost = 0;

  salesInvoices.forEach(inv => {
    if (inv.items && inv.items.length > 0) {
      inv.items.forEach(it => {
        const qty = Number(it.quantity) || 0;
        if (qty <= 0) return;

        // پیدا کردن بهای خرید واحد:
        // ۱. متادیتای اختصاصی قلم (در صورت وجود)
        // ۲. کاردکس کالای متناظر در انبار بر اساس ID یا نام کالا
        let unitBuyPrice = 0;
        if (it.metadata && typeof it.metadata.buyPrice === 'number' && it.metadata.buyPrice > 0) {
          unitBuyPrice = it.metadata.buyPrice;
        } else {
          const matchedInv = inventory.find(item => 
            (it.itemId && item.id === it.itemId) ||
            (it.code && item.code && item.code === it.code) ||
            (item.name && it.description && item.name.trim().toLowerCase() === it.description.trim().toLowerCase())
          );
          if (matchedInv && Number(matchedInv.buyPrice) > 0) {
            unitBuyPrice = Number(matchedInv.buyPrice);
          }
        }

        goodsCost += (qty * unitBuyPrice);
      });
    }
  });

  // کسر بهای تمام‌شده اقلام برگشت داده شده
  returnInvoices.forEach(inv => {
    if (inv.items && inv.items.length > 0) {
      inv.items.forEach(it => {
        const qty = Number(it.quantity) || 0;
        if (qty <= 0) return;

        let unitBuyPrice = 0;
        if (it.metadata && typeof it.metadata.buyPrice === 'number' && it.metadata.buyPrice > 0) {
          unitBuyPrice = it.metadata.buyPrice;
        } else {
          const matchedInv = inventory.find(item =>
            (it.itemId && item.id === it.itemId) ||
            (it.code && item.code && item.code === it.code) ||
            (item.name && it.description && item.name.trim().toLowerCase() === it.description.trim().toLowerCase())
          );
          if (matchedInv && Number(matchedInv.buyPrice) > 0) {
            unitBuyPrice = Number(matchedInv.buyPrice);
          }
        }

        if (unitBuyPrice > 0) {
          goodsCost = Math.max(0, goodsCost - (qty * unitBuyPrice));
        }
      });
    }
  });

  // ۲.۳. بهای تمام‌شده خدمات مستقیم و نیروی کار پروژه‌ها
  const directProjectCosts = projects.reduce((sum, p) => sum + (Number(p.totalExpense) || 0), 0);
  const servicesCost = directProjectCosts;
  const totalCogs = goodsCost + servicesCost;

  // ۳. محاسبه سود ناخالص و حاشیه سود ناخالص
  const grossProfit = netSales - totalCogs;
  const grossMarginPercent = netSales > 0 ? (grossProfit / netSales) * 100 : 0;

  // ۴. تفکیک هزینه‌های جاری و عملیاتی (OPEX)
  // طبق اصل تعهدی، تنها تراکنش‌های دارای ماهیت سودوزیانی (affectsProfitAndLoss) و غیر از خرید دارایی/انبار در سودوزیان لحاظ می‌شوند
  const nonOperatingExpenseKeywords = ['خرید کالا', 'موجودی کالا', 'سرمایه‌گذاری', 'برداشت مالک', 'انتقال'];

  let operatingExpenses = 0;
  let otherExpenses = 0;

  transactions.filter(t => t.type === 'expense' && !t.relatedInvoiceId && affectsProfitAndLoss(t)).forEach(t => {
    const desc = (t.description || '').toLowerCase();
    const cat = (t.category || '').toLowerCase();
    const isAssetPurchase = nonOperatingExpenseKeywords.some(kw => desc.includes(kw) || cat.includes(kw));

    if (isAssetPurchase) {
      // خرید دارایی یا کالا است و قبلاً در COGS/موجودی لحاظ می‌شود
      otherExpenses += Number(t.amount) || 0;
    } else {
      operatingExpenses += Number(t.amount) || 0;
    }
  });

  const operatingProfit = grossProfit - operatingExpenses;

  // ۵. درآمدهای متفرقه، غیرعملیاتی و درآمد بهره/کارمزد اقساط تحقق‌یافته (40104 و 40105)
  const realizedInstallmentIncomeFromSchedule = installments.reduce(
    (sum, item) => sum + (Number(item.paidInterestAmount) || 0) + (Number(item.paidServiceFeeAmount) || 0),
    0
  );
  const realizedInstallmentIncomeFromGl = accountingEntries
    .filter(e => e.accountCode === '40104' || e.accountCode === '40105')
    .reduce((sum, e) => sum + (Number(e.credit) || 0) - (Number(e.debit) || 0), 0);
  const realizedInstallmentIncome =
    installments.length > 0 ? realizedInstallmentIncomeFromSchedule : Math.max(0, realizedInstallmentIncomeFromGl);

  const nonInvoiceOtherIncomes = transactions
    .filter(t => t.type === 'income' && !t.relatedInvoiceId && affectsProfitAndLoss(t))
    .reduce((sum, t) => sum + (Number(t.amount) || 0), 0);

  const otherIncomes = nonInvoiceOtherIncomes + realizedInstallmentIncome;

  const taxes = 0; // مالیات عملکرد در پایان دوره بسته می‌شود

  // ۶. سود خالص دوره مالی (Net Profit) و هم‌ترازی با مرجع واحد حقیقت دفتر کل ۵رقمی
  const netProfit = operatingProfit + otherIncomes - taxes;
  const totalRevenueForMargin = netSales + otherIncomes;
  const netMarginPercent = totalRevenueForMargin > 0 ? (netProfit / totalRevenueForMargin) * 100 : 0;

  const standardGlEntries = accountingEntries.filter(e => /^\d{5}$/.test((e.accountCode || '').trim()));
  const hasStandardGl = standardGlEntries.length > 0;
  const sumGlDebit = (pred: (entry: AccountingEntry) => boolean): number =>
    standardGlEntries.reduce((s, e) => (pred(e) ? s + (Number(e.debit) || 0) - (Number(e.credit) || 0) : s), 0);
  const sumGlCredit = (pred: (entry: AccountingEntry) => boolean): number => -sumGlDebit(pred);

  let effectiveGrossSales = grossSales;
  let effectiveSalesDiscounts = salesDiscounts;
  let effectiveSalesReturns = salesReturns;
  let effectiveNetSales = netSales;
  let effectiveGoodsCost = goodsCost;
  let effectiveServicesCost = servicesCost;
  let effectiveTotalCogs = totalCogs;
  let effectiveGrossProfit = grossProfit;
  let effectiveGrossMarginPercent = grossMarginPercent;
  let effectiveOperatingExpenses = operatingExpenses;
  let effectiveOperatingProfit = operatingProfit;
  let effectiveOtherIncomes = otherIncomes;
  let effectiveNetProfit = netProfit;
  let effectiveNetMarginPercent = netMarginPercent;

  if (hasStandardGl) {
    const isRevenue = (entry: AccountingEntry) => getAccountPostingContract(entry.accountCode)?.statementSection === 'revenue';
    const isOtherIncome = (entry: AccountingEntry) => getAccountPostingContract(entry.accountCode)?.statementSection === 'other_income';
    const isCogs = (entry: AccountingEntry) => getAccountPostingContract(entry.accountCode)?.statementSection === 'cogs';
    const isOpex = (entry: AccountingEntry) => {
      const section = getAccountPostingContract(entry.accountCode)?.statementSection;
      return section === 'opex' || section === 'finance_cost';
    };
    const glPrimarySales = sumGlCredit(isRevenue);
    const glDiscounts = Math.max(0, sumGlDebit(e => e.accountCode === '40103'));
    const glOtherRev = sumGlCredit(isOtherIncome);
    const glGoodsCost = sumGlDebit(e => e.accountCode === '50101');
    const glServicesCost = sumGlDebit(e => e.accountCode === '50102');
    const glOtherDirectCost = sumGlDebit(e => isCogs(e) && e.accountCode !== '50101' && e.accountCode !== '50102');
    const glOpex = sumGlDebit(isOpex);

    const hasGlSales = standardGlEntries.some(e => isRevenue(e) || e.accountCode === '40103');
    const hasGlGoodsCogs = standardGlEntries.some(e => e.accountCode === '50101');
    const hasGlServiceCogs = standardGlEntries.some(e => e.accountCode === '50102');
    const hasGlOtherDirectCost = standardGlEntries.some(e => isCogs(e) && e.accountCode !== '50101' && e.accountCode !== '50102');
    const hasGlOpex = standardGlEntries.some(isOpex);
    const hasGlOtherRev = standardGlEntries.some(isOtherIncome);

    if (hasGlSales || standardGlEntries.some(isRevenue)) {
      effectiveNetSales = glPrimarySales;
      effectiveSalesDiscounts = glDiscounts;
      effectiveGrossSales = Math.max(grossSales, glPrimarySales + effectiveSalesDiscounts + effectiveSalesReturns);
    }
    if (hasGlGoodsCogs) {
      effectiveGoodsCost = glGoodsCost;
    }
    if (hasGlServiceCogs || hasGlOtherDirectCost) {
      effectiveServicesCost = glServicesCost + glOtherDirectCost;
    }
    effectiveTotalCogs = effectiveGoodsCost + effectiveServicesCost;
    effectiveGrossProfit = effectiveNetSales - effectiveTotalCogs;
    effectiveGrossMarginPercent = effectiveNetSales > 0 ? (effectiveGrossProfit / effectiveNetSales) * 100 : 0;

    if (hasGlOpex) {
      effectiveOperatingExpenses = glOpex;
    }
    effectiveOperatingProfit = effectiveGrossProfit - effectiveOperatingExpenses;

    if (hasGlOtherRev) {
      effectiveOtherIncomes = glOtherRev;
    }
    effectiveNetProfit = effectiveOperatingProfit + effectiveOtherIncomes - taxes;
    const effTotalRev = effectiveNetSales + effectiveOtherIncomes;
    effectiveNetMarginPercent = effTotalRev > 0 ? (effectiveNetProfit / effTotalRev) * 100 : 0;
  }

  // ۷. ترازنامه و دارایی‌های جاری و غیرجاری
  const bankAccountsTotal = bankAccounts.reduce((sum, b) => sum + (Number(b.balance) || 0), 0);

  // اگر حساب بانکی ثبت نشده، موجودی نقد از گردش خالص تراکنش‌ها به دست می‌آید
  const transactionCashFlow = transactions.reduce((acc, t) => {
    if (t.type === 'income') return acc + (Number(t.amount) || 0);
    if (t.type === 'expense') return acc - (Number(t.amount) || 0);
    return acc;
  }, 0);

  const glCashAndBanks = sumGlDebit(e => e.accountCode.startsWith('101'));
  const cashAndBanks = hasStandardGl && standardGlEntries.some(e => e.accountCode.startsWith('101'))
    ? glCashAndBanks
    : (bankAccountsTotal > 0 ? bankAccountsTotal : Math.max(0, transactionCashFlow));

  // چک‌های اسناد دریافتنی و پرداختنی
  const pendingReceivableChecksOp = checks
    .filter(c => c.type === 'receivable' && c.status === 'pending')
    .reduce((sum, c) => sum + (Number(c.amount) || 0), 0);
  const glReceivableChecks = sumGlDebit(e => e.accountCode === '10202' || e.accountCode === '10203');
  const pendingReceivableChecks = hasStandardGl && standardGlEntries.some(e => e.accountCode === '10202' || e.accountCode === '10203')
    ? glReceivableChecks
    : pendingReceivableChecksOp;

  const pendingPayableChecksOp = checks
    .filter(c => c.type === 'payable' && c.status === 'pending')
    .reduce((sum, c) => sum + (Number(c.amount) || 0), 0);
  const glPayableChecks = sumGlCredit(e => e.accountCode === '20102');
  const pendingPayableChecks = hasStandardGl && standardGlEntries.some(e => e.accountCode === '20102')
    ? glPayableChecks
    : pendingPayableChecksOp;

  // ارزش دفتری موجودی کالا در انبار (بر اساس میانگین موزون متحرک و سرفصل ۱۰۳۰۱)
  const opInventoryValuation = inventory.reduce((sum, item) => {
    const stock = Math.max(0, Number(item.stock) || 0);
    const buyPrice = Number(item.buyPrice) || 0;
    return sum + (stock * buyPrice);
  }, 0);
  const glInventoryValuation = sumGlDebit(e => e.accountCode === '10301' || e.accountCode === '10302');
  const inventoryValuation = hasStandardGl && standardGlEntries.some(e => e.accountCode === '10301' || e.accountCode === '10302')
    ? glInventoryValuation
    : opInventoryValuation;

  // مطالبات تجاری (حساب‌های دریافتنی از مشتریان)
  const opAccountsReceivable = clients
    .filter(c => (Number(c.balance) || 0) > 0)
    .reduce((sum, c) => sum + Number(c.balance), 0);
  const glAccountsReceivable = sumGlDebit(
    e => e.accountCode.startsWith('102') && e.accountCode !== '10202' && e.accountCode !== '10203'
  );
  const accountsReceivable = hasStandardGl && standardGlEntries.some(e => e.accountCode.startsWith('102') && e.accountCode !== '10202' && e.accountCode !== '10203')
    ? glAccountsReceivable
    : opAccountsReceivable;

  // بدهی‌های تجاری (حساب‌های پرداختنی به تأمین‌کنندگان / بستانکاران)
  const opAccountsPayable = clients
    .filter(c => (Number(c.balance) || 0) < 0)
    .reduce((sum, c) => sum + Math.abs(Number(c.balance)), 0);
  const glAccountsPayable = sumGlCredit(e => e.accountCode.startsWith('201') && e.accountCode !== '20102');
  const accountsPayable = hasStandardGl && standardGlEntries.some(e => e.accountCode.startsWith('201') && e.accountCode !== '20102')
    ? glAccountsPayable
    : opAccountsPayable;

  // بدهی بهره و کارمزد تحقق‌نیافته فروش اقساطی (20501 و 20502)
  const unearnedInstallmentFromSchedule = installments.reduce(
    (sum, item) =>
      sum +
      Math.max(0, (Number(item.interestAmount) || 0) - (Number(item.paidInterestAmount) || 0)) +
      Math.max(0, (Number(item.serviceFeeAmount) || 0) - (Number(item.paidServiceFeeAmount) || 0)),
    0
  );
  const unearnedInstallmentFromGl = sumGlCredit(e => e.accountCode === '20501' || e.accountCode === '20502');
  const unearnedInstallmentLiabilities = hasStandardGl
    ? Math.max(0, unearnedInstallmentFromGl)
    : (installments.length > 0 ? unearnedInstallmentFromSchedule : 0);

  const glCurrentAssets = sumGlDebit(
    e => getAccountPostingContract(e.accountCode)?.statementSection === 'current_asset'
  );
  const glFixedAssetsNet = sumGlDebit(e => {
    const section = getAccountPostingContract(e.accountCode)?.statementSection;
    return section === 'fixed_asset' || section === 'contra_asset';
  });
  const glCurrentLiabilities = sumGlCredit(
    e => getAccountPostingContract(e.accountCode)?.statementSection === 'current_liability'
  );
  const glLongTermLiabilities = sumGlCredit(
    e => getAccountPostingContract(e.accountCode)?.statementSection === 'long_term_liability'
  );
  const glStatutoryEquity = sumGlCredit(
    e => getAccountPostingContract(e.accountCode)?.statementSection === 'equity'
  );

  const operationalCurrentAssets = cashAndBanks + pendingReceivableChecks + accountsReceivable + inventoryValuation;
  const currentAssets = hasStandardGl ? glCurrentAssets : operationalCurrentAssets;
  const fixedAssetsNet = hasStandardGl ? glFixedAssetsNet : 0;
  const totalAssets = currentAssets + fixedAssetsNet;

  const operationalCurrentLiabilities = accountsPayable + pendingPayableChecks + unearnedInstallmentLiabilities;
  const currentLiabilities = hasStandardGl ? glCurrentLiabilities : operationalCurrentLiabilities;
  const longTermLiabilities = hasStandardGl ? glLongTermLiabilities : 0;
  const totalLiabilities = currentLiabilities + longTermLiabilities;
  const statutoryEquity = hasStandardGl ? glStatutoryEquity : 0;
  const totalEquity = hasStandardGl ? statutoryEquity + effectiveNetProfit : (totalAssets - totalLiabilities);
  const workingCapital = currentAssets - currentLiabilities;
  const netEquity = totalEquity;
  const accountingEquationBalanced = hasStandardGl
    ? Math.abs(totalAssets - (totalLiabilities + totalEquity)) <= 0.05
    : totalAssets === 0 && totalLiabilities === 0 && totalEquity === 0;

  // ۸. نسبت‌های استاندارد سلامت مالی
  const currentRatio = currentLiabilities > 0 ? currentAssets / currentLiabilities : (currentAssets > 0 ? Infinity : 1);
  const quickAssets = Math.max(0, currentAssets - inventoryValuation);
  const quickRatio = currentLiabilities > 0 ? quickAssets / currentLiabilities : (quickAssets > 0 ? Infinity : 1);
  const debtRatio = totalAssets > 0 ? (totalLiabilities / totalAssets) * 100 : 0;

  let liquidityStatus: 'stable' | 'watch' | 'warning' | 'critical' = 'stable';
  let liquidityMessageFa = 'وضعیت تراز نقدینگی و توان ایفای تعهدات پایدار است.';

  if (currentRatio < 1.0) {
    liquidityStatus = 'critical';
    liquidityMessageFa = 'هشدار بحران نقدینگی: تعهدات جاری بیش از دارایی‌های نقد و نقدشونده است.';
  } else if (currentRatio < 1.2) {
    liquidityStatus = 'warning';
    liquidityMessageFa = 'شاخص نسبت جاری زیر مرز مطمئن ۱.۲ است؛ جریان نقدینگی نیازمند کنترل است.';
  } else if (quickRatio < 1.0 && currentRatio >= 1.2) {
    liquidityStatus = 'watch';
    liquidityMessageFa = 'بخش عمده دارایی‌ها در انبار قفل شده است (نسبت سریع کمتر از ۱.۰).';
  }

  // ۹. پیش‌بینی نقدینگی ۳۰ روزه
  const predictive30DayCash = cashAndBanks + pendingReceivableChecks - pendingPayableChecks;

  return {
    pnl: {
      grossSales: effectiveGrossSales,
      salesDiscounts: effectiveSalesDiscounts,
      salesReturns: effectiveSalesReturns,
      netSales: effectiveNetSales,
      goodsCost: effectiveGoodsCost,
      servicesCost: effectiveServicesCost,
      totalCogs: effectiveTotalCogs,
      grossProfit: effectiveGrossProfit,
      grossMarginPercent: effectiveGrossMarginPercent,
      operatingExpenses: effectiveOperatingExpenses,
      operatingProfit: effectiveOperatingProfit,
      otherIncomes: effectiveOtherIncomes,
      otherExpenses,
      taxes,
      netProfit: effectiveNetProfit,
      netMarginPercent: effectiveNetMarginPercent
    },
    balanceSheet: {
      cashAndBanks,
      receivableChecks: pendingReceivableChecks,
      accountsReceivable,
      inventoryValuation,
      currentAssets,
      accountsPayable,
      payableChecks: pendingPayableChecks,
      currentLiabilities,
      longTermLiabilities,
      workingCapital,
      netEquity,
      fixedAssetsNet,
      totalAssets,
      totalLiabilities,
      statutoryEquity,
      currentPeriodNetProfit: effectiveNetProfit,
      totalEquity,
      accountingEquationBalanced
    },
    ratios: {
      currentRatio: Number.isFinite(currentRatio) ? Number(currentRatio.toFixed(2)) : currentRatio,
      quickRatio: Number.isFinite(quickRatio) ? Number(quickRatio.toFixed(2)) : quickRatio,
      debtRatio: Number.isFinite(debtRatio) ? Number(debtRatio.toFixed(1)) : 0,
      liquidityStatus,
      liquidityMessageFa
    },
    cashFlow: {
      actualAvailableCash: cashAndBanks,
      pendingIncomingChecks: pendingReceivableChecks,
      pendingOutgoingChecks: pendingPayableChecks,
      predictive30DayCash
    }
  };
}
