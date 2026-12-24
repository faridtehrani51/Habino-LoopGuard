import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  AccountingEntry,
  BankAccount,
  Check,
  Client,
  Employee,
  EquityOwnershipPosition,
  InventoryItem,
  Invoice,
  PayrollPeriod,
  PayrollSlip,
  Project,
  Transaction
} from '../types';
import { HabinoAccountingKernel } from '../src/lib/accountingKernel';
import { HabinoAtomicTransactionWrapper, FinancialStateSnapshot } from '../src/lib/atomicTransactionWrapper';
import { getClientLedgerSummary } from '../src/lib/clientLedger';
import { runCrossModuleReconciliation } from '../src/lib/crossModuleReconciliationEngine';
import { calculateAccountingCycle, calculateNetVatPayable } from '../src/lib/financialAccountingEngine';
import { calculateFloatingTafsiliStatement, getUnifiedFloatingTafsiliList } from '../src/lib/floatingTafsiliEngine';
import { calculateEmployeePayrollSlip, generatePayrollAccountingEntries } from '../src/lib/payrollEngine';
import { TaxpayerEngine } from '../src/lib/taxpayerEngine';

const TENANT_ID = 'tenant-audit-main';

// Simple localStorage polyfill for Node execution
const memoryStorage = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (key: string) => memoryStorage.get(key) ?? null,
  setItem: (key: string, val: string) => {
    memoryStorage.set(key, String(val));
  },
  removeItem: (key: string) => {
    memoryStorage.delete(key);
  }
};
(globalThis as any).window = {};

function runCleanCrossModuleVerification() {
  console.log('=== [Part A.1] تست یکپارچگی عرضی روی سناریوی کامل چندماژوله (مشتری، تفصیلی، مالیات، اقساط، چک، انبار، خزانه، سرمایه، پروژه) ===');

  const clientCustomer: Client = {
    id: 'cli-cust-1',
    tenantId: TENANT_ID,
    name: 'شرکت سازه گستر پارس',
    phone: '09121234567',
    type: 'customer',
    balance: 2_000_000, // مانده افتتاحیه بدهکار اول دوره
    created_at: '2026-01-01T08:00:00.000Z'
  };

  const clientSupplier: Client = {
    id: 'cli-supp-1',
    tenantId: TENANT_ID,
    name: 'تامین تجهیزات برق سپهر',
    phone: '09127654321',
    type: 'supplier',
    balance: 0,
    created_at: '2026-01-01T08:00:00.000Z'
  };

  const bankAccount: BankAccount = {
    id: 'bank-melat-1',
    tenantId: TENANT_ID,
    bankName: 'بانک ملت',
    accountNumber: '11223344',
    balance: 50_000_000,
    accountCode: '10102',
    accountTitle: 'بانک‌ها و حساب‌های جاری ریالی',
    accountType: 'bank',
    isDefault: true
  };

  const cashAccount: BankAccount = {
    id: 'cash-main-1',
    tenantId: TENANT_ID,
    bankName: 'صندوق مرکزی',
    accountNumber: 'CASH-01',
    balance: 2_000_000,
    accountCode: '10101',
    accountTitle: 'صندوق ریالی و وجوه نقد',
    accountType: 'cash'
  };

  const inventoryItem: InventoryItem = {
    id: 'inv-item-1',
    tenantId: TENANT_ID,
    code: 'SKU-101',
    name: 'اینورتر صنعتی ۵ کیلووات',
    unit: 'دستگاه',
    buyPrice: 10_000_000,
    sellPrice: 15_000_000,
    stock: 10,
    minStock: 2,
    category: 'تجهیزات'
  };

  const project1: Project = {
    id: 'proj-alpha',
    tenantId: TENANT_ID,
    title: 'نیروگاه خورشیدی سمنان',
    clientId: clientCustomer.id,
    clientName: clientCustomer.name,
    status: 'in_progress',
    totalBudget: 100_000_000,
    totalIncome: 15_000_000,
    totalExpense: 0,
    startDate: '1404/01/15',
    created_at: '2026-01-01T08:00:00.000Z'
  };

  const equityPosition: EquityOwnershipPosition = {
    id: 'eq-pos-1',
    tenantId: TENANT_ID,
    ownerTafsiliCode: '4001',
    ownerName: 'مهندس فرید تهرانی',
    effectiveDate: '1404/01/01',
    ownershipPercent: 100,
    committedCapital: 50_000_000,
    paidCapital: 50_000_000,
    version: 1,
    updatedAt: '2026-01-01T08:00:00.000Z'
  };

  // اسناد افتتاحیه و سرمایه پایه در دفتر کل (تراز کامل)
  const baseEntries: AccountingEntry[] = [
    {
      id: 'e-eq-1',
      tenantId: TENANT_ID,
      documentNumber: 'DOC-EQT-OPEN',
      date: '1404/01/01',
      description: 'سرمایه نقدی واریزی به بانک ملت',
      accountCode: '10102',
      accountTitle: 'بانک‌ها و حساب‌های جاری ریالی',
      debit: 50_000_000,
      credit: 0,
      tafsiliCode: 'bank-melat-1',
      tafsiliTitle: 'بانک ملت',
      tafsiliType: 'bank_fund'
    },
    {
      id: 'e-eq-2',
      tenantId: TENANT_ID,
      documentNumber: 'DOC-EQT-OPEN',
      date: '1404/01/01',
      description: 'ثبت سرمایه تعهد و پرداخت‌شده شریک',
      accountCode: '30101',
      accountTitle: 'سرمایه شرکا و حقوق صاحبان سهام',
      debit: 0,
      credit: 50_000_000,
      tafsiliCode: '4001',
      tafsiliTitle: 'مهندس فرید تهرانی',
      tafsiliType: 'partner'
    },
    {
      id: 'e-opn-1',
      tenantId: TENANT_ID,
      documentNumber: `DOC-OPN-BNK-${cashAccount.id}`,
      date: '1404/01/01',
      description: 'مانده افتتاحیه صندوق مرکزی',
      accountCode: '10101',
      accountTitle: 'صندوق ریالی و وجوه نقد',
      debit: 2_000_000,
      credit: 0,
      referenceId: cashAccount.id,
      tafsiliCode: cashAccount.id,
      tafsiliTitle: cashAccount.bankName,
      tafsiliType: 'bank_fund'
    },
    {
      id: 'e-opn-1b',
      tenantId: TENANT_ID,
      documentNumber: `DOC-OPN-BNK-${cashAccount.id}`,
      date: '1404/01/01',
      description: 'حساب تراز افتتاحیه صندوق مرکزی',
      accountCode: '30103',
      accountTitle: 'حساب تراز افتتاحیه',
      debit: 0,
      credit: 2_000_000
    },
    {
      id: 'e-opn-2',
      tenantId: TENANT_ID,
      documentNumber: 'DOC-OPN-BASE',
      date: '1404/01/01',
      description: 'مانده افتتاحیه موجودی کالا',
      accountCode: '10301',
      accountTitle: 'موجودی کالا و ملزومات مصرفی',
      debit: 100_000_000,
      credit: 0
    },
    {
      id: 'e-opn-3',
      tenantId: TENANT_ID,
      documentNumber: 'DOC-OPN-BASE',
      date: '1404/01/01',
      description: 'حساب تراز افتتاحیه (مقابل انبار)',
      accountCode: '30103',
      accountTitle: 'حساب تراز افتتاحیه',
      debit: 0,
      credit: 100_000_000
    },
    {
      id: 'e-opn-cli-1',
      tenantId: TENANT_ID,
      documentNumber: `DOC-OPN-${clientCustomer.id}`,
      date: '1404/01/02',
      description: `مانده حساب اول دوره - ${clientCustomer.name}`,
      accountCode: '10201',
      accountTitle: 'حساب‌ها و اسناد دریافتنی تجاری (مشتریان)',
      debit: 2_000_000,
      credit: 0,
      clientId: clientCustomer.id,
      clientName: clientCustomer.name,
      referenceId: clientCustomer.id
    },
    {
      id: 'e-opn-cli-2',
      tenantId: TENANT_ID,
      documentNumber: `DOC-OPN-${clientCustomer.id}`,
      date: '1404/01/02',
      description: 'تراز افتتاحیه طرف‌حساب',
      accountCode: '30103',
      accountTitle: 'حساب تراز افتتاحیه',
      debit: 0,
      credit: 2_000_000
    }
  ];

  // ۱) ثبت اتمیک فاکتور فروش با مالیات ۱۰٪ + برچسب پروژه + دریافت بانکی فوری + COGS خودکار (۱۰۳۰۱/۵۰۱۰۱ و ۱۰۱۰۲)
  const initialSnapshot: FinancialStateSnapshot = {
    invoices: [],
    accountingEntries: [...baseEntries],
    clients: [clientCustomer, clientSupplier],
    transactions: [],
    installments: [],
    checks: [],
    projects: [project1],
    inventory: [inventoryItem],
    bankAccounts: [bankAccount, cashAccount]
  };

  const saleRegRes = HabinoAtomicTransactionWrapper.atomicRegisterInvoice(
    initialSnapshot,
    {
      invoiceNumber: 'INV-1404-001',
      type: 'sale',
      date: '1404/02/10',
      clientId: clientCustomer.id,
      clientName: clientCustomer.name,
      projectId: project1.id,
      projectTitle: project1.title,
      items: [
        {
          id: 'line-1',
          itemId: inventoryItem.id,
          code: inventoryItem.code,
          description: inventoryItem.name,
          quantity: 1,
          unitPrice: 15_000_000,
          discount: 0,
          taxRate: 10,
          total: 16_500_000
        }
      ],
      subtotal: 15_000_000,
      totalDiscount: 0,
      totalTax: 1_500_000,
      grandTotal: 16_500_000,
      amountPaid: 5_000_000,
      remainingAmount: 11_500_000,
      status: 'partial',
      paymentMethod: 'bank',
      bankAccountId: bankAccount.id
    },
    TENANT_ID
  );

  // ثبت فاکتور خرید جهت راستی‌آزمایی خالص مالیات ارزش افزوده (فروش ۱.۵M - خرید ۱M = ۰.۵M در ۲۰۱/۲۰۳۰۱)
  const purchaseRegRes = HabinoAtomicTransactionWrapper.atomicRegisterInvoice(
    saleRegRes.nextState,
    {
      invoiceNumber: 'PUR-1404-001',
      type: 'purchase',
      date: '1404/02/12',
      clientId: clientSupplier.id,
      clientName: clientSupplier.name,
      items: [
        {
          id: 'line-p1',
          itemId: inventoryItem.id,
          code: inventoryItem.code,
          description: inventoryItem.name,
          quantity: 1,
          unitPrice: 10_000_000,
          discount: 0,
          taxRate: 10,
          total: 11_000_000
        }
      ],
      subtotal: 10_000_000,
      totalDiscount: 0,
      totalTax: 1_000_000,
      grandTotal: 11_000_000,
      amountPaid: 0,
      remainingAmount: 11_000_000,
      status: 'unpaid',
      paymentMethod: 'credit'
    },
    TENANT_ID
  );

  assert.equal(calculateNetVatPayable(purchaseRegRes.nextState.invoices), 500_000, 'خالص ارزش افزوده فروش و خرید باید ۵۰۰ هزار تومان باشد');

  // ۲) تقسیط مانده فاکتور فروش + وصول قسط اول با متدهای واقعی atomicTransactionWrapper
  const planRes = HabinoAtomicTransactionWrapper.atomicCreateInstallmentPlan(
    purchaseRegRes.nextState,
    {
      invoiceId: saleRegRes.invoice.id,
      totalInstallments: 2,
      firstDueDate: '1404/03/01',
      totalInterest: 1_000_000,
      totalServiceFee: 500_000,
      approvedBy: 'مدیر مالی'
    },
    TENANT_ID
  );

  const firstInstallment = planRes.installments[0];
  const payInstRes = HabinoAtomicTransactionWrapper.atomicRecordInstallmentPayment(
    planRes.nextState,
    {
      installmentId: firstInstallment.id,
      amount: firstInstallment.amount,
      paymentMethod: 'bank',
      bankAccountId: bankAccount.id,
      date: '1404/03/01',
      idempotencyKey: 'INST-KEY-1'
    },
    TENANT_ID
  );

  // ۳) افزودن سند حقوق و دستمزد ۵رقمی استاندارد + تراکنش هزینه عملیاتی متناظر
  const cleanEmployee: Employee = {
    id: 'emp-clean-1',
    name: 'سارا محمدی',
    nationalCode: '0022334455',
    baseMonthlySalary: 120_000_000,
    maritalStatus: 'single',
    childrenCount: 0,
    hireDate: '1403/01/01',
    department: 'مالی',
    position: 'حسابدار ارشد',
    isActive: true,
    created_at: '2026-01-01T00:00:00.000Z'
  };
  const cleanPeriod: PayrollPeriod = {
    id: 'prd-clean-1',
    year: 1404,
    month: 2,
    monthName: 'اردیبهشت',
    status: 'approved',
    totalGrossPayroll: 0,
    totalEmployerInsurance: 0,
    totalEmployeeInsurance: 0,
    totalPayrollTax: 0,
    totalNetPayable: 0,
    slipsCount: 1,
    created_at: '2026-05-01T00:00:00.000Z'
  };
  const cleanSlip = calculateEmployeePayrollSlip(cleanEmployee, cleanPeriod.id, { daysWorked: 31 });
  const cleanPayrollGl = generatePayrollAccountingEntries(cleanPeriod, [cleanSlip], 'DOC-PAY-1404-02', '1404/02/31').map(e => ({
    ...e,
    tenantId: TENANT_ID
  }));
  assert(
    cleanPayrollGl.every(e => /^\d{5}$/.test(e.accountCode)),
    'تمامی آرتیکل‌های سند حقوق باید با کدینگ ۵رقمی استاندارد هابینو صادر شوند'
  );
  const payrollOpexTx: Transaction = {
    id: 'tx-pay-opex-1',
    tenantId: TENANT_ID,
    date: '1404/02/31',
    type: 'expense',
    category: 'حقوق و دستمزد',
    amount: cleanSlip.grossSalary + cleanSlip.totalEmployerInsurance23Percent,
    description: 'هزینه حقوق و بیمه سهم کارفرما اردیبهشت ۱۴۰۴',
    fromAccount: '60101',
    toAccount: '20401',
    purpose: 'expense'
  };

  // ۴) افزودن یک تراکنش غیرسودوزیانی (وصول مطالبه بدون فاکتور) جهت اثبات عدم نشت به P&L
  const nonLeakCollectionTx: Transaction = {
    id: 'tx-nonleak-1',
    tenantId: TENANT_ID,
    date: '1404/02/25',
    type: 'income',
    category: 'وصول مطالبه',
    amount: 2_000_000,
    description: 'تراکنش وصول مطالبه غیرسودوزیانی جهت تست عدم نشت به سودوزیان',
    fromAccount: '10102',
    toAccount: '10201',
    clientId: clientCustomer.id,
    purpose: 'receivable_collection'
  };

  const finalState: FinancialStateSnapshot = {
    ...payInstRes.nextState,
    accountingEntries: [...payInstRes.nextState.accountingEntries, ...cleanPayrollGl],
    transactions: [...payInstRes.nextState.transactions, payrollOpexTx, nonLeakCollectionTx]
  };

  // ۵) صدور بسته صورتحساب سامانه مودیان با چکسام ۲۲ رقمی ورهوف
  const taxpayerPacket = TaxpayerEngine.createTaxpayerInvoiceFromBazaarPurchase({
    tenantId: TENANT_ID,
    clientName: clientCustomer.name,
    clientNationalId: '10101234567',
    bazaarSkuTitle: 'اینورتر صنعتی ۵ کیلووات',
    amountToman: 1_650_000,
    vatRate: 10,
    orderId: 'ORD-AUDIT-1',
    purchaseToken: 'tok-audit-1'
  });

  // ۶) ساخت لیست یکپارچه تفصیلی شناور و بررسی تساوی کامل کاردکس باگ‌زدایی‌شده با کاردکس اشخاص
  const unifiedTafsilis = getUnifiedFloatingTafsiliList(finalState.clients, TENANT_ID);
  const custTafsili = unifiedTafsilis.find(t => t.entityId === clientCustomer.id);
  assert(custTafsili, 'حساب تفصیلی شناور مشتری باید در لیست یکپارچه موجود باشد');

  const cardexFromClientModule = getClientLedgerSummary(finalState.accountingEntries, clientCustomer.id, clientCustomer.name);
  const cardexFromFloatingTafsili = calculateFloatingTafsiliStatement(custTafsili, finalState.accountingEntries);

  assert.equal(
    cardexFromFloatingTafsili.netBalance,
    cardexFromClientModule.balance,
    `باگ توازن کاردکس هنوز برقرار است: تفصیلی شناور (${cardexFromFloatingTafsili.netBalance}) !== کاردکس اشخاص (${cardexFromClientModule.balance})`
  );
  assert(
    cardexFromFloatingTafsili.netBalance > 0,
    'مانده بدهکاری مشتری نباید به صفر کاذب تبدیل شود (عدم نشت ۴۰۱۰۱ و ۱۰۱۰۱ به کاردکس مشتری)'
  );
  console.log(`  [PASS] کاردکس تفصیلی شناور (${cardexFromFloatingTafsili.netBalance.toLocaleString('en-US')}) === کاردکس طرف‌حساب (${cardexFromClientModule.balance.toLocaleString('en-US')})`);

  // اجرای موتور ممیزی عرضی روی کل وضعیت تمیز (تمام ۱۳ شاخص باید PASS شوند)
  const cleanReport = runCrossModuleReconciliation({
    tenantId: TENANT_ID,
    invoices: finalState.invoices,
    transactions: finalState.transactions,
    checks: finalState.checks,
    inventory: finalState.inventory,
    bankAccounts: finalState.bankAccounts,
    clients: finalState.clients,
    installments: finalState.installments,
    projects: finalState.projects,
    accountingEntries: finalState.accountingEntries,
    floatingTafsilis: unifiedTafsilis,
    equityPositions: [equityPosition],
    payrollSlips: [cleanSlip],
    taxpayerPackets: [taxpayerPacket]
  });

  for (const chk of cleanReport.checks) {
    console.log(`  [${chk.status.toUpperCase()}] ${chk.id}: ${chk.summaryFa}`);
    if (chk.details.length > 0) {
      chk.details.forEach(d => console.log(`     -> ${d}`));
    }
  }

  assert.equal(cleanReport.checks.length, 22, 'موتور ممیزی باید دقیقاً ۲۲ بررسی عرضی انجام دهد');
  for (const chk of cleanReport.checks) {
    assert(
      chk.status === 'pass',
      `انتظار می‌رفت ${chk.id} در سناریوی تمیز PASS باشد، اما ${chk.status} شد: ${chk.details.join(' | ')}`
    );
  }
  console.log(`  [VERIFIED] تمامی ${cleanReport.passedCount}/${cleanReport.totalChecks} بررسی یکپارچگی عرضی (شامل معادله ترازنامه، میانگین موزون، فرمول فاکتورها، یکتایی سند و یکپارچگی انبار) PASS شدند.`);

  // ۷) راستی‌آزمایی میانگین موزون متحرک چندخریده + تثبیت تاریخی بهای تمام‌شده فروش + توازن معادله اساسی ترازنامه
  const multiPurchaseInv: InventoryItem = {
    id: 'sku-wma',
    tenantId: TENANT_ID,
    code: 'WMA-1',
    name: 'کالای میانگین موزون',
    unit: 'عدد',
    buyPrice: 10_000_000,
    sellPrice: 20_000_000,
    stock: 10,
    minStock: 1,
    category: 'تجهیزات'
  };
  const wmaCustomer: Client = {
    ...clientCustomer,
    id: 'wma-cust-1',
    name: 'مشتری تست میانگین موزون',
    balance: 0
  };
  const wmaSupplier: Client = {
    ...clientSupplier,
    id: 'wma-supp-1',
    name: 'تأمین‌کننده تست میانگین موزون',
    balance: 0
  };
  const wmaSnap0: FinancialStateSnapshot = {
    invoices: [],
    accountingEntries: [
      {
        id: 'wma-opn-1',
        tenantId: TENANT_ID,
        documentNumber: 'DOC-OPN-WMA',
        date: '1404/01/01',
        description: 'افتتاحیه کالا',
        accountCode: '10301',
        accountTitle: 'موجودی کالا',
        debit: 100_000_000,
        credit: 0
      },
      {
        id: 'wma-opn-2',
        tenantId: TENANT_ID,
        documentNumber: 'DOC-OPN-WMA',
        date: '1404/01/01',
        description: 'تراز افتتاحیه',
        accountCode: '30103',
        accountTitle: 'تراز افتتاحیه',
        debit: 0,
        credit: 100_000_000
      }
    ],
    clients: [wmaCustomer, wmaSupplier],
    transactions: [],
    installments: [],
    checks: [],
    projects: [],
    inventory: [multiPurchaseInv],
    bankAccounts: []
  };
  // خرید اول: ۱۰ عدد به قیمت ۱۲ میلیون -> میانگین باید شود ۱۱ میلیون، موجودی ۲۰، سرفصل ۱۰۳۰۱ = ۲۲۰ میلیون
  const wmaPurchase1 = HabinoAtomicTransactionWrapper.atomicRegisterInvoice(
    wmaSnap0,
    {
      invoiceNumber: 'PUR-WMA-1',
      type: 'purchase',
      date: '1404/02/01',
      clientId: wmaSupplier.id,
      clientName: wmaSupplier.name,
      items: [{ id: 'wp1', itemId: multiPurchaseInv.id, description: multiPurchaseInv.name, quantity: 10, unitPrice: 12_000_000, discount: 0, taxRate: 0, total: 120_000_000 }],
      subtotal: 120_000_000,
      totalDiscount: 0,
      totalTax: 0,
      grandTotal: 120_000_000,
      amountPaid: 0,
      remainingAmount: 120_000_000,
      status: 'unpaid',
      paymentMethod: 'credit'
    },
    TENANT_ID
  );
  assert.equal(wmaPurchase1.nextState.inventory?.[0].stock, 20);
  assert.equal(wmaPurchase1.nextState.inventory?.[0].buyPrice, 11_000_000, 'میانگین موزون پس از خرید دوم باید ۱۱ میلیون باشد');

  // فروش ۵ عدد (بهای تمام‌شده باید ۵۵ میلیون روی این فاکتور منجمد شود)
  const wmaSale1 = HabinoAtomicTransactionWrapper.atomicRegisterInvoice(
    wmaPurchase1.nextState,
    {
      invoiceNumber: 'SAL-WMA-1',
      type: 'sale',
      date: '1404/02/05',
      clientId: wmaCustomer.id,
      clientName: wmaCustomer.name,
      items: [{ id: 'ws1', itemId: multiPurchaseInv.id, description: multiPurchaseInv.name, quantity: 5, unitPrice: 20_000_000, discount: 0, taxRate: 0, total: 100_000_000 }],
      subtotal: 100_000_000,
      totalDiscount: 0,
      totalTax: 0,
      grandTotal: 100_000_000,
      amountPaid: 0,
      remainingAmount: 100_000_000,
      status: 'pending',
      paymentMethod: 'credit'
    },
    TENANT_ID
  );
  assert.equal(wmaSale1.invoice.items[0].metadata?.buyPrice, 11_000_000, 'اسنپ‌شات بهای تمام‌شده روی قلم فروش باید ۱۱ میلیون تثبیت شود');

  // خرید دوم: ۵ عدد به قیمت ۱۵ میلیون -> (۱۵ * ۱۱M + ۵ * ۱۵M) / ۲۰ = ۲۴۰M / ۲۰ = ۱۲M
  const wmaPurchase2 = HabinoAtomicTransactionWrapper.atomicRegisterInvoice(
    wmaSale1.nextState,
    {
      invoiceNumber: 'PUR-WMA-2',
      type: 'purchase',
      date: '1404/02/10',
      clientId: wmaSupplier.id,
      clientName: wmaSupplier.name,
      items: [{ id: 'wp2', itemId: multiPurchaseInv.id, description: multiPurchaseInv.name, quantity: 5, unitPrice: 15_000_000, discount: 0, taxRate: 0, total: 75_000_000 }],
      subtotal: 75_000_000,
      totalDiscount: 0,
      totalTax: 0,
      grandTotal: 75_000_000,
      amountPaid: 0,
      remainingAmount: 75_000_000,
      status: 'unpaid',
      paymentMethod: 'credit'
    },
    TENANT_ID
  );
  assert.equal(wmaPurchase2.nextState.inventory?.[0].stock, 20);
  assert.equal(wmaPurchase2.nextState.inventory?.[0].buyPrice, 12_000_000, 'میانگین موزون پس از خرید سوم باید ۱۲ میلیون باشد');

  const wmaCycle = calculateAccountingCycle({
    ...wmaPurchase2.nextState,
    invoices: wmaPurchase2.nextState.invoices,
    transactions: wmaPurchase2.nextState.transactions,
    inventory: wmaPurchase2.nextState.inventory || []
  });
  assert.equal(wmaCycle.pnl.goodsCost, 55_000_000, 'COGS تاریخی فروش اول پس از خرید جدید نباید دستکاری شود');
  assert.equal(wmaCycle.balanceSheet.inventoryValuation, 240_000_000, 'ارزش دفتری انبار و سرفصل ۱۰۳۰۱ باید ۲۴۰ میلیون باشد');
  assert.equal(wmaCycle.balanceSheet.accountingEquationBalanced, true, 'معادله اساسی ترازنامه در میانگین موزون باید برقرار باشد');

  const wmaReport = runCrossModuleReconciliation({
    tenantId: TENANT_ID,
    ...wmaPurchase2.nextState
  });
  assert.equal(wmaReport.checks.length, 22);
  assert.equal(wmaReport.criticalCount, 0, `سناریوی میانگین موزون باید بدون خطای بحرانی باشد: ${wmaReport.checks.filter(c => c.status !== 'pass').map(c => c.id + ':' + c.details.join(',')).join(' | ')}`);
  assert.equal(wmaReport.warningCount, 0, `سناریوی میانگین موزون باید بدون هشدار باشد: ${wmaReport.checks.filter(c => c.status !== 'pass').map(c => c.id + ':' + c.details.join(',')).join(' | ')}`);
  console.log('  [VERIFIED] فرمول میانگین موزون متحرک چندخریده، تثبیت COGS تاریخی فروش، تراز ۱۰۳۰۱ و معادله اساسی ترازنامه ۲۱/۲۱ PASS شد.');
}

function runBugDetectionProbeVerification() {
  console.log('\n=== [Part A.2] آزمون مقاومت و کشف رگرسیون (داده معیوب تزریقی + صحت‌سنجی باگ‌های برطرف‌شده) ===');

  const employee: Employee = {
    id: 'emp-1',
    name: 'علی رضایی',
    nationalCode: '0011223344',
    baseMonthlySalary: 150_000_000,
    maritalStatus: 'married',
    childrenCount: 1,
    hireDate: '1403/01/01',
    department: 'فنی',
    position: 'مهندس نصب',
    isActive: true,
    created_at: '2026-01-01T00:00:00.000Z'
  };
  const period: PayrollPeriod = {
    id: 'prd-1',
    year: 1404,
    month: 2,
    monthName: 'اردیبهشت',
    status: 'approved',
    totalGrossPayroll: 0,
    totalEmployerInsurance: 0,
    totalEmployeeInsurance: 0,
    totalPayrollTax: 0,
    totalNetPayable: 0,
    slipsCount: 1,
    created_at: '2026-05-01T00:00:00.000Z'
  };
  const slip: PayrollSlip = calculateEmployeePayrollSlip(employee, period.id, { daysWorked: 31 });

  // ۱: اطمینان از مهاجرت کامل payrollEngine به کدینگ ۵رقمی (عدم وجود 401/402/403/801/802)
  const modernPayrollGl = generatePayrollAccountingEntries(period, [slip], 'DOC-PAY-MOD', '1404/02/31').map(e => ({
    ...e,
    tenantId: TENANT_ID
  }));
  assert(
    modernPayrollGl.every(e => ['60101', '20302', '20303', '10403', '20403', '20401'].includes(e.accountCode)),
    'اسناد حقوق باید منحصراً با کدهای ۵رقمی استاندارد ۶۰۱۰۱/۲۰۳۰۲/۲۰۳۰۳/۱۰۴۰۳/۲۰۴۰۳/۲۰۴۰۱ صادر شوند'
  );

  // ۲: شبیه‌سازی رگرسیون کدهای قدیمی ۳رقمی تزریقی + سند درآمدی ناهماهنگ + چک بدون آرتیکل
  const syntheticLegacyEntries: AccountingEntry[] = [
    {
      id: 'leg-1',
      tenantId: TENANT_ID,
      documentNumber: 'DOC-LEG-1',
      date: '1404/02/31',
      description: 'رگرسیون تزریقی هزینه حقوق ۳رقمی',
      accountCode: '801',
      accountTitle: 'هزینه حقوق',
      debit: slip.grossSalary + slip.totalEmployerInsurance23Percent,
      credit: 0
    },
    {
      id: 'leg-2',
      tenantId: TENANT_ID,
      documentNumber: 'DOC-LEG-1',
      date: '1404/02/31',
      description: 'رگرسیون تزریقی بیمه ۳رقمی',
      accountCode: '401',
      accountTitle: 'بیمه پرداختنی',
      debit: 0,
      credit: slip.totalInsurance30Percent
    },
    {
      id: 'leg-3',
      tenantId: TENANT_ID,
      documentNumber: 'DOC-LEG-1',
      date: '1404/02/31',
      description: 'رگرسیون تزریقی مالیات حقوق ۳رقمی',
      accountCode: '402',
      accountTitle: 'مالیات حقوق',
      debit: 0,
      credit: slip.incomeTax
    },
    {
      id: 'leg-4',
      tenantId: TENANT_ID,
      documentNumber: 'DOC-LEG-1',
      date: '1404/02/31',
      description: 'رگرسیون تزریقی حقوق پرداختنی ۳رقمی',
      accountCode: '403',
      accountTitle: 'حقوق پرداختنی',
      debit: 0,
      credit: slip.grossSalary + slip.totalEmployerInsurance23Percent - slip.totalInsurance30Percent - slip.incomeTax
    },
    {
      id: 'unmatched-rev-1',
      tenantId: TENANT_ID,
      documentNumber: 'DOC-UNM-1',
      date: '1404/02/15',
      description: 'سند درآمدی بدون فاکتور برای تست کشف مغایرت P&L',
      accountCode: '40101',
      accountTitle: 'فروش کالا',
      debit: 0,
      credit: 25_000_000
    },
    {
      id: 'unmatched-rev-2',
      tenantId: TENANT_ID,
      documentNumber: 'DOC-UNM-1',
      date: '1404/02/15',
      description: 'طرف بدهکار درآمد بدون فاکتور',
      accountCode: '10102',
      accountTitle: 'بانک',
      debit: 25_000_000,
      credit: 0
    }
  ];

  // ۳: تراکنش وصول مطالبه بدون relatedInvoiceId (الگوی سابق نشت در calculateAccountingCycle)
  const collectionTx: Transaction = {
    id: 'tx-collection-only',
    tenantId: TENANT_ID,
    date: '1404/02/15',
    type: 'income',
    category: 'وصول مطالبه',
    amount: 20_000_000,
    description: 'دریافت از بدهکار بابت مانده سال قبل (بدون فاکتور متصل)',
    fromAccount: '10102',
    toAccount: '10201',
    clientId: 'cli-1',
    purpose: 'receivable_collection'
  };
  const isolatedCycle = calculateAccountingCycle({
    invoices: [],
    transactions: [collectionTx],
    inventory: []
  });
  assert.equal(isolatedCycle.pnl.otherIncomes, 0, 'تراکنش وصول مطالبه (receivable_collection) دیگر نباید به otherIncomes نشت کند');
  assert.equal(isolatedCycle.pnl.netProfit, 0, 'تراکنش وصول مطالبه نباید سود خالص کاذب ایجاد کند');

  // ۴: چک در جریان بدون آرتیکل متناظر در 10202
  const orphanCheck: Check = {
    id: 'chk-1',
    tenantId: TENANT_ID,
    type: 'receivable',
    checkNumber: '998877',
    amount: 12_000_000,
    dueDate: '1404/04/10',
    bankName: 'بانک ملی',
    status: 'pending',
    clientId: 'cli-1',
    clientName: 'مشتری آزمایشی',
    created_at: '2026-05-01T00:00:00.000Z'
  };

  const probeReport = runCrossModuleReconciliation({
    tenantId: TENANT_ID,
    accountingEntries: syntheticLegacyEntries,
    transactions: [collectionTx],
    checks: [orphanCheck],
    payrollSlips: [slip]
  });

  const codingCheck = probeReport.checks.find(c => c.id === 'chart_of_accounts_coding');
  const payrollCheck = probeReport.checks.find(c => c.id === 'payroll_tax_sso');
  const pnlCheck = probeReport.checks.find(c => c.id === 'dashboard_reports_pnl_parity');
  const checksCheck = probeReport.checks.find(c => c.id === 'checks_vs_gl');

  assert(codingCheck?.status === 'warning', 'باید کدهای ۳رقمی تزریقی 401/402/801 را هشدار دهد');
  assert(payrollCheck?.status === 'warning' || payrollCheck?.status === 'critical', 'باید تداخل کدینگ حقوق و مالیات حقوق تزریقی را کشف کند');
  assert(pnlCheck?.status === 'critical', 'باید اختلاف سودوزیان دفتر کل و داشبورد را در صورت تزریق سند مغایر کشف کند');
  assert(checksCheck?.status === 'critical', 'باید مغایرت چک در جریان با سرفصل ۱۰۲۰۲ را کشف کند');

  console.log('  [VERIFIED] رفع باگ‌های حقوق ۵رقمی و عدم نشت P&L + توانایی موتور در کشف رگرسیون‌های تزریقی تأیید شد.');

  // ۵: آزمون رفتار اصلاح‌شده atomicRegisterInvoice در فروش کالا با پرداخت بانکی (COGS خودکار ۱۰۳۰۱/۵۰۱۰۱ + هدایت به ۱۰۱۰۲ و آپدیت موجودی بانک)
  const bankAcc: BankAccount = {
    id: 'b-real',
    tenantId: TENANT_ID,
    bankName: 'بانک صادرات',
    accountNumber: '9988',
    balance: 10_000_000,
    accountCode: '10102',
    accountType: 'bank'
  };
  const invItem: InventoryItem = {
    id: 'sku-real',
    tenantId: TENANT_ID,
    code: 'K-1',
    name: 'کالای تست انبار',
    unit: 'عدد',
    buyPrice: 4_000_000,
    sellPrice: 6_000_000,
    stock: 5,
    minStock: 1,
    category: 'عمومی'
  };
  const client: Client = {
    id: 'cli-real',
    tenantId: TENANT_ID,
    name: 'مشتری تست اتمیک',
    phone: '09120000000',
    type: 'customer',
    balance: 0,
    created_at: '2026-01-01T00:00:00.000Z'
  };
  const atomicSnap: FinancialStateSnapshot = {
    invoices: [],
    accountingEntries: [
      {
        id: 'init-1',
        tenantId: TENANT_ID,
        documentNumber: 'DOC-OPN-INIT',
        date: '1404/01/01',
        description: 'افتتاحیه انبار',
        accountCode: '10301',
        accountTitle: 'موجودی کالا',
        debit: 20_000_000,
        credit: 0
      },
      {
        id: 'init-2',
        tenantId: TENANT_ID,
        documentNumber: 'DOC-OPN-INIT',
        date: '1404/01/01',
        description: 'افتتاحیه بانک',
        accountCode: '10102',
        accountTitle: 'بانک',
        debit: 10_000_000,
        credit: 0
      },
      {
        id: 'init-3',
        tenantId: TENANT_ID,
        documentNumber: 'DOC-OPN-INIT',
        date: '1404/01/01',
        description: 'تراز افتتاحیه',
        accountCode: '30103',
        accountTitle: 'تراز افتتاحیه',
        debit: 0,
        credit: 30_000_000
      }
    ],
    clients: [client],
    transactions: [],
    installments: [],
    checks: [],
    projects: [],
    inventory: [invItem],
    bankAccounts: [bankAcc]
  };
  const atomicRes = HabinoAtomicTransactionWrapper.atomicRegisterInvoice(
    atomicSnap,
    {
      invoiceNumber: 'INV-REAL-1',
      type: 'sale',
      date: '1404/02/20',
      clientId: client.id,
      clientName: client.name,
      items: [{ id: 'li-1', itemId: invItem.id, description: invItem.name, quantity: 1, unitPrice: 6_000_000, discount: 0, taxRate: 10, total: 6_600_000 }],
      subtotal: 6_000_000,
      totalDiscount: 0,
      totalTax: 600_000,
      grandTotal: 6_600_000,
      amountPaid: 2_000_000,
      remainingAmount: 4_600_000,
      status: 'partial',
      paymentMethod: 'bank',
      bankAccountId: bankAcc.id
    },
    TENANT_ID
  );
  const atomicReport = runCrossModuleReconciliation({
    tenantId: TENANT_ID,
    ...atomicRes.nextState
  });
  const invFixedCheck = atomicReport.checks.find(c => c.id === 'inventory_vs_gl');
  const treasuryFixedCheck = atomicReport.checks.find(c => c.id === 'treasury_vs_gl');
  assert(invFixedCheck?.status === 'pass', `آرتیکل اتوماتیک COGS باید با انبار تراز باشد، اما ${invFixedCheck?.status} شد: ${invFixedCheck?.details.join(' | ')}`);
  assert(treasuryFixedCheck?.status === 'pass', `پرداخت بانکی فاکتور باید به ۱۰۱۰۲ و مانده بانک هدایت شود، اما ${treasuryFixedCheck?.status} شد: ${treasuryFixedCheck?.details.join(' | ')}`);
  assert.equal(atomicRes.nextState.bankAccounts?.[0]?.balance, 12_000_000, 'موجودی بانک صادرات باید به ۱۲ میلیون افزایش یابد');
  console.log('  [VERIFIED] رفع ۲ باگ هسته ثبت فاکتور (صدور خودکار COGS ۵۰۱۰۱/۱۰۳۰۱ و هدایت بانکی ۱۰۱۰۲ + تراز بانک) ۱۰۰٪ تأیید شد.');

  // ۶: آزمون کشف انحراف در بررسی‌های جدید ۱۴ تا ۱۷ (استهلاک بیش از بهای تمام‌شده، بستن ناقص حساب‌ها و نقض معادله ترازنامه)
  const brokenClosingAndAssetReport = runCrossModuleReconciliation({
    tenantId: TENANT_ID,
    accountingEntries: [
      {
        id: 'fa-cost',
        tenantId: TENANT_ID,
        documentNumber: 'DOC-FA-1',
        date: '1404/01/15',
        description: 'خرید تجهیزات اداری',
        accountCode: '20604',
        accountTitle: 'اثاثیه و تجهیزات',
        debit: 10_000_000,
        credit: 0
      },
      {
        id: 'fa-bank',
        tenantId: TENANT_ID,
        documentNumber: 'DOC-FA-1',
        date: '1404/01/15',
        description: 'پرداخت نقدی دارایی ثابت',
        accountCode: '10102',
        accountTitle: 'بانک',
        debit: 0,
        credit: 10_000_000
      },
      {
        id: 'fa-depr-excess',
        tenantId: TENANT_ID,
        documentNumber: 'DOC-DEPR-1',
        date: '1404/12/29',
        description: 'استهلاک مازاد تزریقی',
        accountCode: '21101',
        accountTitle: 'استهلاک انباشته',
        debit: 0,
        credit: 15_000_000
      },
      {
        id: 'fa-depr-exp',
        tenantId: TENANT_ID,
        documentNumber: 'DOC-DEPR-1',
        date: '1404/12/29',
        description: 'هزینه استهلاک',
        accountCode: '60103',
        accountTitle: 'هزینه استهلاک',
        debit: 15_000_000,
        credit: 0
      },
      {
        id: 'doc-close-stub',
        tenantId: TENANT_ID,
        documentNumber: 'DOC-CLOSE-1404',
        date: '1404/12/29',
        description: 'بستن ناقص سال مالی با باقی ماندن حساب موقت ۶۰۱۰۳',
        accountCode: '30101',
        accountTitle: 'سرمایه',
        debit: 0,
        credit: 0
      }
    ],
    inventory: [
      {
        id: 'neg-sku',
        tenantId: TENANT_ID,
        code: 'NEG-1',
        name: 'کالای منفی تزریقی',
        unit: 'عدد',
        buyPrice: 1_000_000,
        sellPrice: 2_000_000,
        stock: -3,
        minStock: 1,
        category: 'تست'
      }
    ]
  });
  const invCardexCheck = brokenClosingAndAssetReport.checks.find(c => c.id === 'inventory_quantity_cardex');
  const fiscalAssetCheck = brokenClosingAndAssetReport.checks.find(c => c.id === 'fiscal_cutoff_and_fixed_assets');
  assert.equal(invCardexCheck?.status, 'critical', 'باید موجودی منفی انبار را در کنترل ۱۵ کشف کند');
  assert.equal(fiscalAssetCheck?.status, 'critical', 'باید استهلاک بیش از بهای تمام‌شده و بستن ناقص حساب موقت را در کنترل ۱۷ کشف کند');
  console.log('  [VERIFIED] کشف خودکار خطاهای کاردکس تعدادی انبار، استهلاک مازاد دارایی ثابت و بستن ناقص سال مالی تأیید شد.');
}

interface StaticFinding {
  category: string;
  file: string;
  line: number;
  snippet: string;
}

function walkTsFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'dist') continue;
      results.push(...walkTsFiles(full));
    } else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

function runStaticCodeDriftScanner() {
  console.log('\n=== [Part B] اسکن استاتیک انحراف کد و معماری در سطح کل کدبیس src/ ===');
  const srcRoot = path.resolve(process.cwd(), 'src');
  const files = walkTsFiles(srcRoot);
  const findings: StaticFinding[] = [];

  for (const fullPath of files) {
    const relPath = path.relative(process.cwd(), fullPath).replace(/\\/g, '/');
    const lines = fs.readFileSync(fullPath, 'utf8').split(/\r?\n/);

    lines.forEach((line, idx) => {
      const lineNo = idx + 1;
      const trimmed = line.trim();

      // ۱. کدهای قدیمی ۳رقمی یا خط‌تیره‌دار در اسناد حسابداری
      if (
        !relPath.includes('chartOfAccountsData') &&
        !relPath.includes('crossModuleReconciliationEngine') &&
        !relPath.includes('trialBalanceEngine') &&
        (/['"]101-01['"]|['"]102-01['"]/.test(line) ||
          (/accountCode:\s*['"](401|402|403|404|801|802|105)['"]/.test(line)))
      ) {
        findings.push({ category: 'LEGACY_GL_CODE', file: relPath, line: lineNo, snippet: trimmed.slice(0, 120) });
      }

      // ۲. محاسبه‌گرهای سودوزیان بدون فیلتر affectsProfitAndLoss روی تراکنش‌ها
      if (relPath.endsWith('financialAccountingEngine.ts') && line.includes('!t.relatedInvoiceId') && !line.includes('affectsProfitAndLoss')) {
        findings.push({
          category: 'PNL_PURPOSE_LEAK',
          file: relPath,
          line: lineNo,
          snippet: trimmed.slice(0, 120)
        });
      }

      // ۳. نقض استاندارد دیالوگ‌های مسدودکننده مرورگر در UI آیفریم
      if (/(?:window\.(alert|confirm|open|prompt)|(?<![.\w$])alert)\s*\(/.test(line) && !trimmed.startsWith('//')) {
        findings.push({ category: 'DIALOG_VIOLATION', file: relPath, line: lineNo, snippet: trimmed.slice(0, 120) });
      }
    });
  }

  const grouped = new Map<string, StaticFinding[]>();
  for (const f of findings) {
    const list = grouped.get(f.category) || [];
    list.push(f);
    grouped.set(f.category, list);
  }

  console.log(`  تعداد کل فایل‌های اسکن‌شده: ${files.length} فایل | مجموع یافته‌های ساختاری/انحراف: ${findings.length} مورد`);
  grouped.forEach((list, category) => {
    console.log(`\n  [${category}] (${list.length} مورد):`);
    list.slice(0, 15).forEach(item => {
      console.log(`    - ${item.file}:${item.line} -> ${item.snippet}`);
    });
  });

  const legacyCodes = findings.filter(f => f.category === 'LEGACY_GL_CODE');
  const pnlLeaks = findings.filter(f => f.category === 'PNL_PURPOSE_LEAK');
  const dialogViolations = findings.filter(f => f.category === 'DIALOG_VIOLATION');

  assert.equal(legacyCodes.length, 0, `کدهای قدیمی نباید در src/ باقی مانده باشند: ${legacyCodes.map(f => `${f.file}:${f.line}`).join(', ')}`);
  assert.equal(pnlLeaks.length, 0, `نشت سودوزیان در financialAccountingEngine نباید باقی مانده باشد: ${pnlLeaks.map(f => `${f.file}:${f.line}`).join(', ')}`);
  assert.equal(dialogViolations.length, 0, `دیالوگ مسدودکننده مرورگر نباید در src/ باقی مانده باشد: ${dialogViolations.map(f => `${f.file}:${f.line}`).join(', ')}`);
}

runCleanCrossModuleVerification();
runBugDetectionProbeVerification();
runStaticCodeDriftScanner();

console.log('\n✅ ALL CROSS-MODULE RECONCILIATION & CARDEX PARITY AUDITS VERIFIED.');
