import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  AccountingEntry,
  BankAccount,
  Check,
  Client,
  FloatingTafsiliAccount,
  InventoryItem,
  Invoice
} from '../src/types';
import { HabinoAtomicTransactionWrapper, FinancialStateSnapshot } from '../src/lib/atomicTransactionWrapper';
import { getClientAccountBalance, getClientLedgerSummary } from '../src/lib/clientLedger';
import { runCrossModuleReconciliation } from '../src/lib/crossModuleReconciliationEngine';
import { evaluateSilentCrossModuleWatchdog, resetCrossModuleWatchdogThrottleForTests } from '../src/lib/crossModuleWatchdog';
import { habinoFinancialAuditLogger } from '../src/lib/errorLogger';
import {
  calculateFloatingTafsiliStatement,
  getSavedFloatingTafsili,
  getUnifiedFloatingTafsiliList
} from '../src/lib/floatingTafsiliEngine';
import {
  filterRowsForTenant,
  getInvoiceAccountingEntries,
  mergeCloudAccountingEntriesWithLocal,
  mergeCloudInvoicesWithLocal,
  mergeCloudRowsWithLocal,
  resolveInvoiceTenantId
} from '../src/lib/invoiceSync';
import { PreLaunchAcceptanceEngine } from '../src/lib/preLaunchAcceptanceEngine';
import { MultiTenantIsolationTestEngine } from '../src/lib/multiTenantIsolationTestEngine';
import { exportClientsDirectoryToCsv } from '../src/lib/exportUtils';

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
(globalThis as any).window = {
  localStorage: (globalThis as any).localStorage,
  addEventListener: () => {},
  removeEventListener: () => {},
  setTimeout: (callback: () => void) => {
    callback();
    return 0;
  }
};

const TENANT_ALPHA = 'tenant-alpha-iso';
const TENANT_BETA = 'tenant-beta-iso';

function testCrossModuleReconciliationTenantIsolation() {
  console.log('1. تست عدم نشتی موتور ممیزی عرضی ۲۰گانه بین دو مستأجر با شناسه‌های متصادم...');

  // داده‌های آلوده و ناسالم برای مستأجر Alpha (با شناسه‌های عمداً هم‌نام با Beta)
  const alphaClient: Client = {
    id: 'cli-shared-1',
    tenantId: TENANT_ALPHA,
    name: 'شرکت مشترک تست',
    phone: '09120001111',
    type: 'customer',
    balance: 999_999_999, // دستکاری عمدی مغایر با دفتر کل
    created_at: '2026-01-01T00:00:00.000Z'
  };
  const alphaBank: BankAccount = {
    id: 'bank-shared-1',
    tenantId: TENANT_ALPHA,
    bankName: 'بانک آلفا',
    accountNumber: '1111',
    balance: 88_888_888,
    accountCode: '10102',
    accountType: 'bank'
  };
  const alphaInv: InventoryItem = {
    id: 'sku-shared-1',
    tenantId: TENANT_ALPHA,
    code: 'SKU-SHARED',
    name: 'کالای مشترک تست',
    unit: 'عدد',
    buyPrice: 1_000_000,
    sellPrice: 2_000_000,
    stock: -5, // موجودی منفی عمدی در آلفا
    minStock: 1,
    category: 'آلفا'
  };
  const alphaUnbalancedEntries: AccountingEntry[] = [
    {
      id: 'alpha-bad-gl-1',
      tenantId: TENANT_ALPHA,
      documentNumber: 'DOC-INV-SHARED-01',
      date: '1404/02/01',
      description: 'آرتیکل نامتوازن آلفا',
      accountCode: '10201',
      accountTitle: 'حساب‌های دریافتنی',
      debit: 77_000_000,
      credit: 0,
      clientId: 'cli-shared-1'
    },
    {
      id: 'alpha-bad-gl-2',
      tenantId: TENANT_ALPHA,
      documentNumber: 'DOC-LEGACY',
      date: '1404/02/01',
      description: 'کد قدیمی غیرمجاز آلفا',
      accountCode: '801',
      accountTitle: 'کد قدیمی',
      debit: 1_000,
      credit: 0
    }
  ];
  const alphaCheck: Check = {
    id: 'chk-shared-1',
    tenantId: TENANT_ALPHA,
    type: 'receivable',
    checkNumber: 'CHK-999',
    amount: 55_000_000,
    dueDate: '1404/05/01',
    bankName: 'صادرات',
    status: 'pending',
    clientId: 'cli-shared-1',
    clientName: 'شرکت مشترک تست'
  };

  // داده‌های کاملاً سالم و تمیز برای مستأجر Beta با همان شناسه‌های مشترک!
  const betaClient: Client = {
    id: 'cli-shared-1',
    tenantId: TENANT_BETA,
    name: 'شرکت مشترک تست',
    phone: '09129998888',
    type: 'customer',
    balance: 10_000_000,
    created_at: '2026-01-01T00:00:00.000Z'
  };
  const betaBank: BankAccount = {
    id: 'bank-shared-1',
    tenantId: TENANT_BETA,
    bankName: 'بانک بتا',
    accountNumber: '2222',
    balance: 25_000_000,
    accountCode: '10102',
    accountType: 'bank'
  };
  const betaInv: InventoryItem = {
    id: 'sku-shared-1',
    tenantId: TENANT_BETA,
    code: 'SKU-SHARED',
    name: 'کالای مشترک تست',
    unit: 'عدد',
    buyPrice: 5_000_000,
    sellPrice: 8_000_000,
    stock: 4,
    minStock: 1,
    category: 'بتا'
  };
  const betaCleanEntries: AccountingEntry[] = [
    {
      id: 'beta-e-1',
      tenantId: TENANT_BETA,
      documentNumber: `DOC-OPN-${betaClient.id}`,
      date: '1404/01/01',
      description: `مانده حساب اول دوره - ${betaClient.name}`,
      accountCode: '10201',
      accountTitle: 'حساب‌های دریافتنی',
      debit: 10_000_000,
      credit: 0,
      clientId: betaClient.id,
      referenceId: betaClient.id
    },
    {
      id: 'beta-e-2',
      tenantId: TENANT_BETA,
      documentNumber: `DOC-OPN-BNK-${betaBank.id.substring(0, 8).toUpperCase()}`,
      date: '1404/01/01',
      description: 'مانده افتتاحیه بانک بتا',
      accountCode: '10102',
      accountTitle: 'بانک',
      debit: 25_000_000,
      credit: 0,
      tafsiliCode: betaBank.id,
      tafsiliTitle: betaBank.accountTitle,
      tafsiliType: 'bank_fund',
      referenceId: betaBank.id
    },
    {
      id: 'beta-e-3',
      tenantId: TENANT_BETA,
      documentNumber: `DOC-OPN-${betaClient.id}`,
      date: '1404/01/01',
      description: 'مانده افتتاحیه انبار بتا',
      accountCode: '10301',
      accountTitle: 'موجودی کالا',
      debit: 20_000_000,
      credit: 0
    },
    {
      id: 'beta-e-4',
      tenantId: TENANT_BETA,
      documentNumber: `DOC-OPN-${betaClient.id}`,
      date: '1404/01/01',
      description: 'حساب تراز افتتاحیه بتا',
      accountCode: '30103',
      accountTitle: 'حساب تراز افتتاحیه',
      debit: 0,
      credit: 30_000_000
    },
    {
      id: 'beta-e-5',
      tenantId: TENANT_BETA,
      documentNumber: `DOC-OPN-BNK-${betaBank.id.substring(0, 8).toUpperCase()}`,
      date: '1404/01/01',
      description: 'حساب مقابل افتتاحیه بانک بتا',
      accountCode: '30103',
      accountTitle: 'حساب تراز افتتاحیه',
      debit: 0,
      credit: 25_000_000
    }
  ];

  // ارسال کل آرایه مختلط دو مستأجر به موتور ممیزی عرضی برای هر مستأجر
  const mixedPayload = {
    clients: [alphaClient, betaClient],
    bankAccounts: [alphaBank, betaBank],
    inventory: [alphaInv, betaInv],
    accountingEntries: [...alphaUnbalancedEntries, ...betaCleanEntries],
    checks: [alphaCheck],
    floatingTafsilis: getUnifiedFloatingTafsiliList([betaClient], TENANT_BETA)
  };

  const betaReport = runCrossModuleReconciliation({ ...mixedPayload, tenantId: TENANT_BETA });
  assert.equal(betaReport.totalChecks, 22);
  assert.equal(
    betaReport.criticalCount,
    0,
    `داده‌های خراب آلفا به هیچ وجه نباید به بتا نشت کند: ${betaReport.checks.filter(c => c.status !== 'pass').map(c => `${c.id}:${c.details.join(',')}`).join(' | ')}`
  );
  assert.equal(betaReport.warningCount, 0);

  const alphaReport = runCrossModuleReconciliation({ ...mixedPayload, tenantId: TENANT_ALPHA });
  assert.ok(alphaReport.criticalCount >= 4, 'آلفا باید خطاهای خود را دقیقاً شناسایی کند');
  console.log('  [PASS] ایزوله‌سازی کامل موتور ممیزی عرضی ۲۰گانه حتی با شناسه‌های متصادم بین مستأجران تأیید شد.');
}

function testClientCardexAndFloatingTafsiliTenantIsolation() {
  console.log('2. تست ایزوله‌سازی کاردکس طرف‌حساب و کاردکس تفصیلی شناور در صورت تصادم کد و شناسه...');

  const entries: AccountingEntry[] = [
    {
      id: 'ent-alpha',
      tenantId: TENANT_ALPHA,
      documentNumber: 'DOC-OPN-cli-collide',
      date: '1404/01/01',
      description: 'مانده حساب اول دوره - مشتری هم‌نام',
      accountCode: '10201',
      accountTitle: 'حساب‌های دریافتنی',
      debit: 500_000_000,
      credit: 0,
      clientId: 'cli-collide',
      tafsiliCode: '4001',
      referenceId: 'cli-collide'
    },
    {
      id: 'ent-beta',
      tenantId: TENANT_BETA,
      documentNumber: 'DOC-OPN-cli-collide',
      date: '1404/01/01',
      description: 'مانده حساب اول دوره - مشتری هم‌نام',
      accountCode: '10201',
      accountTitle: 'حساب‌های دریافتنی',
      debit: 3_000_000,
      credit: 0,
      clientId: 'cli-collide',
      tafsiliCode: '4001',
      referenceId: 'cli-collide'
    }
  ];

  const betaLedger = getClientLedgerSummary(entries, 'cli-collide', 'مشتری هم‌نام', TENANT_BETA);
  assert.equal(betaLedger.entries.length, 1);
  assert.equal(betaLedger.balance, 3_000_000, 'کاردکس طرف‌حساب بتا نباید مانده ۵۰۰ میلیونی آلفا را ببیند');

  const betaBalance = getClientAccountBalance(entries, 'cli-collide', 0, 'مشتری هم‌نام', TENANT_BETA);
  assert.equal(betaBalance, 3_000_000);

  const betaTafsili: FloatingTafsiliAccount = {
    id: 'client-cli-collide',
    tenantId: TENANT_BETA,
    code: '4001',
    title: 'مشتری هم‌نام',
    type: 'client',
    entityId: 'cli-collide',
    isActive: true,
    created_at: '2026-01-01T00:00:00.000Z'
  };
  const tafsiliStmt = calculateFloatingTafsiliStatement(betaTafsili, entries);
  assert.equal(tafsiliStmt.entries.length, 1);
  assert.equal(tafsiliStmt.netBalance, 3_000_000, 'کاردکس تفصیلی شناور بتا نباید آرتیکل‌های هم‌کد آلفا را ترکیب کند');

  const savedBetaDefaults = getSavedFloatingTafsili(TENANT_BETA);
  assert.equal(savedBetaDefaults.length, 0, 'تفصیلی پیش‌فرض فاقد tenantId نباید به مستأجر بتا تزریق شود');
  console.log('  [PASS] کاردکس طرف‌حساب و تفصیلی شناور در برابر تصادم ID و کد ۴رقمی کاملاً عایق هستند.');
}

function testAtomicTransactionInventoryTenantIsolation() {
  console.log('3. تست ایزوله‌سازی انبار و میانگین موزون در تراکنش‌های اتمیک بین دو مستأجر...');

  const snapshot: FinancialStateSnapshot = {
    invoices: [],
    accountingEntries: [],
    clients: [
      { id: 'c-a', tenantId: TENANT_ALPHA, name: 'مشتری آلفا', phone: '09121111111', type: 'customer', balance: 0 },
      { id: 'c-b', tenantId: TENANT_BETA, name: 'مشتری بتا', phone: '09122222222', type: 'customer', balance: 0 }
    ],
    transactions: [],
    installments: [],
    checks: [],
    projects: [],
    inventory: [
      {
        id: 'inv-beta-only',
        tenantId: TENANT_BETA,
        code: 'SAME-SKU',
        name: 'تجهیز هم‌نام',
        unit: 'عدد',
        buyPrice: 9_000_000,
        sellPrice: 12_000_000,
        stock: 50,
        minStock: 1,
        category: 'بتا'
      },
      {
        id: 'inv-alpha-only',
        tenantId: TENANT_ALPHA,
        code: 'SAME-SKU',
        name: 'تجهیز هم‌نام',
        unit: 'عدد',
        buyPrice: 1_000_000,
        sellPrice: 2_000_000,
        stock: 10,
        minStock: 1,
        category: 'آلفا'
      }
    ],
    bankAccounts: []
  };

  const alphaPurchase = HabinoAtomicTransactionWrapper.atomicRegisterInvoice(
    snapshot,
    {
      invoiceNumber: 'A-100',
      type: 'purchase',
      date: '1404/02/15',
      clientId: 'c-a',
      clientName: 'مشتری آلفا',
      items: [{ id: 'i1', description: 'تجهیز هم‌نام', code: 'SAME-SKU', quantity: 10, unitPrice: 3_000_000, discount: 0, taxRate: 0, total: 30_000_000 }],
      subtotal: 30_000_000,
      totalDiscount: 0,
      totalTax: 0,
      grandTotal: 30_000_000,
      amountPaid: 0,
      remainingAmount: 30_000_000,
      status: 'unpaid',
      paymentMethod: 'credit'
    },
    TENANT_ALPHA
  );

  const betaInvAfter = alphaPurchase.nextState.inventory?.find(i => i.id === 'inv-beta-only')!;
  const alphaInvAfter = alphaPurchase.nextState.inventory?.find(i => i.id === 'inv-alpha-only')!;
  assert.equal(betaInvAfter.stock, 50, 'موجودی انبار بتا نباید در اثر فاکتور خرید آلفا تغییر کند');
  assert.equal(betaInvAfter.buyPrice, 9_000_000, 'قیمت میانگین بتا نباید در اثر فاکتور خرید آلفا تغییر کند');
  assert.equal(alphaInvAfter.stock, 20);
  assert.equal(alphaInvAfter.buyPrice, 2_000_000);
  console.log('  [PASS] عملیات اتمیک انبار و میانگین موزون برای کالاهای هم‌کد بین مستاجران کاملاً ایزوله است.');
}

function testCloudSyncMergeAndIdentityTenantIsolation() {
  console.log('4. تست عایق همگام‌سازی ابری و تفکیک سطرهای فاکتور و دفتر کل...');

  const localInvoices: Invoice[] = [
    {
      id: 'inv-b-1',
      tenantId: TENANT_BETA,
      invoiceNumber: 'INV-100',
      clientId: 'c-b',
      clientName: 'بتا',
      date: '1404/02/01',
      items: [],
      subtotal: 1_000_000,
      totalDiscount: 0,
      totalTax: 0,
      grandTotal: 1_000_000,
      amountPaid: 0,
      remainingAmount: 1_000_000,
      status: 'pending',
      type: 'sale'
    }
  ];
  const remoteAlphaWithSpoofedBeta: Invoice[] = [
    {
      id: 'inv-a-1',
      tenantId: TENANT_ALPHA,
      invoiceNumber: 'INV-100',
      clientId: 'c-a',
      clientName: 'آلفا',
      date: '1404/02/01',
      items: [],
      subtotal: 5_000_000,
      totalDiscount: 0,
      totalTax: 0,
      grandTotal: 5_000_000,
      amountPaid: 0,
      remainingAmount: 5_000_000,
      status: 'pending',
      type: 'sale'
    },
    {
      id: 'inv-b-1',
      tenantId: TENANT_BETA, // تزریق/جعل عمدی در جریان پاسخ آلفا!
      invoiceNumber: 'INV-100',
      clientId: 'c-b',
      clientName: 'نسخه جعلی بتا',
      date: '1404/02/01',
      items: [],
      subtotal: 999,
      totalDiscount: 0,
      totalTax: 0,
      grandTotal: 999,
      amountPaid: 0,
      remainingAmount: 999,
      status: 'paid',
      type: 'sale'
    }
  ];

  const merged = mergeCloudInvoicesWithLocal(localInvoices, remoteAlphaWithSpoofedBeta, TENANT_ALPHA);
  const betaVersion = merged.find(i => i.id === 'inv-b-1')!;
  assert.equal(betaVersion.clientName, 'بتا', 'ادغام ابری آلفا نباید فاکتور محلی بتا را بازنویسی کند');
  assert.equal(betaVersion.grandTotal, 1_000_000);

  const mixedEntries: AccountingEntry[] = [
    { id: 'e-a', tenantId: TENANT_ALPHA, documentNumber: 'DOC-INV-INV-100', date: '1404/02/01', description: 'آلفا', accountCode: '10201', accountTitle: 'مشتریان', debit: 5_000_000, credit: 0 },
    { id: 'e-b', tenantId: TENANT_BETA, documentNumber: 'DOC-INV-INV-100', date: '1404/02/01', description: 'بتا', accountCode: '10201', accountTitle: 'مشتریان', debit: 1_000_000, credit: 0 }
  ];
  const scopedEntries = getInvoiceAccountingEntries(mixedEntries, localInvoices[0], TENANT_BETA);
  assert.equal(scopedEntries.length, 1);
  assert.equal(scopedEntries[0].tenantId, TENANT_BETA, 'آرتیکل فاکتور هم‌شماره آلفا نباید به فاکتور بتا وصل شود');

  const mergedEntries = mergeCloudAccountingEntriesWithLocal(
    [mixedEntries[1]],
    [{ ...mixedEntries[0] }, { ...mixedEntries[1], debit: 123 }],
    TENANT_ALPHA
  );
  assert.equal(mergedEntries.find(e => e.id === 'e-b')?.debit, 1_000_000, 'سینک دفتر کل آلفا نباید رکورد بتا را تغییر دهد');

  const genericMerged = mergeCloudRowsWithLocal(
    [{ id: 'r-b', tenantId: TENANT_BETA }],
    [{ id: 'r-a', tenantId: TENANT_ALPHA }, { id: 'r-b', tenantId: TENANT_BETA }],
    TENANT_ALPHA
  );
  assert.equal(genericMerged.filter(r => r.tenantId === TENANT_BETA).length, 1);

  assert.equal(filterRowsForTenant(mixedEntries, TENANT_BETA).length, 1);

  // غیرسوپرادمین حق تغییر مستأجر از طریق clientTenantId یا invoiceTenantId را ندارد
  const resolvedNonSuper = resolveInvoiceTenantId({
    isSuperAdmin: false,
    activeTenantId: TENANT_BETA,
    userTenantId: TENANT_BETA,
    clientTenantId: TENANT_ALPHA,
    invoiceTenantId: TENANT_ALPHA
  });
  assert.equal(resolvedNonSuper, TENANT_BETA, 'کاربر عادی بتا نباید بتواند با شناسه مشتری/فاکتور آلفا سند را به آلفا هدایت کند');
  console.log('  [PASS] ادغام ابری و حل هویت مستأجر در برابر جعل بین‌مستأجری کاملاً مقاوم است.');
}

function testSilentWatchdogPrivacyAndTenantIsolation() {
  console.log('5. تست محرمانگی مطلق تله‌متری پایشگر خاموش (Watchdog) و عدم دسترسی مستأجر به ابزارهای ادمین...');

  habinoFinancialAuditLogger.clear();
  resetCrossModuleWatchdogThrottleForTests();

  const result = evaluateSilentCrossModuleWatchdog(
    {
      tenantId: TENANT_ALPHA,
      clients: [
        { id: 'cli-priv', tenantId: TENANT_ALPHA, name: 'حسین محمدی سری', phone: '09127776655', type: 'customer', balance: 876_543_210 }
      ],
      accountingEntries: [
        {
          id: 'priv-gl-1',
          tenantId: TENANT_ALPHA,
          documentNumber: 'DOC-INV-998877',
          date: '1404/02/10',
          description: 'فروش سری به حسین محمدی مبلغ 876543210 ریال',
          accountCode: '10201',
          accountTitle: 'مشتریان',
          debit: 123_456_789,
          credit: 0,
          clientId: 'cli-priv'
        }
      ],
      inventory: [
        { id: 'sku-priv', tenantId: TENANT_ALPHA, code: 'P-1', name: 'محصول محرمانه آلفا', unit: 'عدد', buyPrice: 500_000, sellPrice: 900_000, stock: -2, minStock: 1, category: 'خصوصی' }
      ]
    },
    'ADD_INVOICE',
    { throttleMs: 0 }
  );

  assert.ok(result.criticalCount > 0);
  assert.equal(result.telemetryEmitted, true);

  const logged = habinoFinancialAuditLogger.getEvents(10);
  assert.equal(logged.length, 1);
  assert.equal(logged[0].eventType, 'CROSS_MODULE_DRIFT_DETECTED');
  assert.equal(logged[0].tenantId, TENANT_ALPHA);

  const serialized = JSON.stringify(logged[0]);
  assert.equal(serialized.includes('حسین محمدی'), false, 'نام مشتری نباید در لاگ تله‌متری نشت کند');
  assert.equal(serialized.includes('876543210'), false, 'مبلغ مانده نباید در لاگ تله‌متری نشت کند');
  assert.equal(serialized.includes('123456789'), false, 'مبلغ آرتیکل نباید در لاگ تله‌متری نشت کند');
  assert.equal(serialized.includes('998877'), false, 'شماره فاکتور نباید در لاگ تله‌متری نشت کند');
  assert.equal(serialized.includes('09127776655'), false, 'تلفن مشتری نباید در لاگ تله‌متری نشت کند');

  const reasonCode = String(logged[0].metadata?.reasonCode || '');
  assert.ok(/^[\p{L}\p{N}_ .،,:;()-]{1,240}$/u.test(reasonCode), 'reasonCode باید با الگوی مجاز سرور یکسان باشد');
  console.log('  [PASS] تله‌متری پایشگر خاموش بدون کوچک‌ترین نشت نام، مبلغ یا شماره سند پالایش و محدود به tenantId ثبت شد.');
}

function testServerAndVisibilityBoundaryInvariants() {
  console.log('6. تست ممیزی کدهای مرز امنیتی سرور (/api/system-audit/events) و عدم دسترسی مستأجر به استودیوی تست...');

  const serverSrc = fs.readFileSync(path.resolve(process.cwd(), 'server.ts'), 'utf8');
  assert.ok(serverSrc.includes("'CROSS_MODULE_DRIFT_DETECTED'"), 'server.ts باید رویداد پایشگر عرضی را در allowlist داشته باشد');
  assert.ok(
    serverSrc.includes('if (!isPlatformActor && (!tenantClaim || tenantId !== tenantClaim))'),
    'server.ts باید ثبت رویداد برای مستأجر غیر از tenantClaim را با 403 مسدود کند'
  );

  const authEngineSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/lib/authEngine.ts'), 'utf8');
  assert.ok(
    authEngineSrc.includes("'accounting_verification'") &&
      authEngineSrc.includes('PLATFORM_ONLY_MODULES') &&
      authEngineSrc.includes('ISOLATED_ENGINEERING_MODULES'),
    'ماژول استودیوی تست حسابداری باید در authEngine.ts (PLATFORM_ONLY_MODULES و ISOLATED_ENGINEERING_MODULES) قفل باشد'
  );

  const ledgerSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/Ledger.tsx'), 'utf8');
  assert.ok(
    ledgerSrc.includes("isPlatformAdmin && activeTab === 'verification'"),
    'دسترسی به استودیوی ممیزی در دفتر کل باید منحصراً مشروط به isPlatformAdmin باشد'
  );

  const adminTabSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/AdminInfrastructureTab.tsx'), 'utf8');
  assert.ok(adminTabSrc.includes('AccountingVerificationStudio'), 'استودیوی تست حسابداری در پنل زیرساخت سوپرادمین قرار دارد');

  const auditPanelSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/SystemAuditLogPanel.tsx'), 'utf8');
  assert.ok(auditPanelSrc.includes('CROSS_MODULE_DRIFT_DETECTED'), 'رادار خطاهای عرضی فقط در پنل ممیزی سوپرادمین نمایش داده می‌شود');

  const storeSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/lib/store.tsx'), 'utf8');
  assert.equal(
    /if\s*\(currentUser\?\.role\s*===\s*'super_admin'\s*&&\s*activeTenantId\s*===\s*'all'\)\s*return\s*(invoices|checks|transactions|clients|inventory|installments|bankAccounts|accountingEntries)\s*;/.test(storeSrc),
    false,
    'store.tsx نباید در حالت activeTenantId === all داده‌های چندمستأجری را به کلاینت برگرداند'
  );

  const syncBadgeSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/DataSourceSyncBadge.tsx'), 'utf8');
  assert.equal(
    syncBadgeSrc.includes("isSuperAdmin ? 'all'"),
    false,
    'DataSourceSyncBadge نباید همگام‌سازی ابری بین‌مستأجری با all انجام دهد'
  );

  const liveTesterSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/LiveSupabaseTester.tsx'), 'utf8');
  assert.equal(
    liveTesterSrc.includes("isSuperAdmin ? 'all'"),
    false,
    'LiveSupabaseTester نباید در همگام‌سازی ابری مقدار all ارسال کند'
  );

  assert.ok(
    storeSrc.includes('getRecordTenantId') &&
      storeSrc.includes('row?.tenantId || row?.tenant_id') &&
      storeSrc.includes('impersonationSession?.isActive && impersonationSession.targetTenantId'),
    'store.tsx باید هر دو فیلد tenantId و tenant_id و جلسه مشاهده پشتیبانی را در ایزولاسیون لحاظ کند'
  );

  const fetchBridgeRouteStart = serverSrc.indexOf("app.post('/api/supabase/data/fetch'");
  const fetchBridgeRouteEnd = serverSrc.indexOf("app.post('/api/supabase/data/sync-client'", fetchBridgeRouteStart);
  const fetchBridgeSource = serverSrc.slice(fetchBridgeRouteStart, fetchBridgeRouteEnd);
  assert.ok(
    fetchBridgeSource.includes("rawTenantId === 'all'") &&
      fetchBridgeSource.includes('&tenant_id=eq.${encodeURIComponent(tenantId)}'),
    '/api/supabase/data/fetch باید درخواست all را مسدود و فیلتر tenant_id=eq را اجباری کند'
  );
  console.log('  [PASS] مرز دسترسی سرور، رابط کاربری سوپرادمین و ایزوله‌سازی حافظه کلاینت بدون هیچ حفره نشتی تأیید شد.');
}

async function testPreLaunchAuditDetectsSnakeCaseTenantLeak() {
  console.log('7. تست تشخیص نشت رکورد با کلید snake_case (tenant_id) در موتور ممیزی پیش‌عرضه...');
  const foreignRow = {
    id: 'leak-snake-1',
    tenant_id: TENANT_BETA,
    name: 'رکورد نشت‌یافته با tenant_id',
    phone: '09120000000',
    type: 'customer',
    balance: 0
  };
  const leakReport = await PreLaunchAcceptanceEngine.runFullAiAutomatedAudit({
    invoices: [],
    clients: [foreignRow],
    checks: [],
    transactions: [],
    installments: [],
    bankAccounts: [],
    inventory: [],
    accountingEntries: [],
    projects: [],
    activeTenantId: TENANT_ALPHA
  });
  const rlsItem = leakReport.tests.find(t => t.id === 'ai-rls-isolation');
  assert.equal(rlsItem?.status, 'failed', 'رکورد متعلق به سازمان دیگر با کلید tenant_id باید باعث شکست ai-rls-isolation شود');
  assert.ok(rlsItem?.outputDetails.includes('clients: 1'), 'خروجی ai-rls-isolation باید تفکیک کالکشن نشت‌یافته را گزارش دهد');
  console.log('  [PASS] تشخیص دقیق نشت داده با هر دو کلید tenantId و tenant_id در موتور ممیزی تأیید شد.');
}

async function testScenario9ReportExportBrandIsolation() {
  console.log('8. تست سناریو ۹: نشست سوپرادمین، بازیابی نام مستأجر و نام فایل خروجی...');

  const warnings: string[] = [];
  const originalWarn = console.warn;
  console.warn = (...args: unknown[]) => warnings.push(args.map(String).join(' '));
  let scenario;
  try {
    scenario = await MultiTenantIsolationTestEngine.testScenario9_ReportExportCompanyBrandingIsolation();
  } finally {
    console.warn = originalWarn;
  }

  assert.equal(scenario.passed, true, scenario.logs.join('\n'));
  assert.equal(scenario.technicalDetails.simulatedSessionTenantId, 'all');
  assert.equal(scenario.technicalDetails.simulatedSessionRole, 'super_admin');
  assert.equal(scenario.technicalDetails.verifiedCompanyName, 'شرکت تجارت و بازرگانی نوین البرز');
  assert.equal(scenario.technicalDetails.securityIncidentDetected, true);
  assert.match(scenario.technicalDetails.errorMessage, /هابینو/);
  assert.equal(
    warnings.some(message => message.includes('SECURITY_ALERT')),
    false,
    'نشست شبیه‌سازی‌شده all/super_admin نباید هشدار امنیتی کاذب تولید کند'
  );
  assert.equal(
    warnings.some(message => message.includes('BLOCKED_CROSS_TENANT_BRAND_LEAK')),
    false,
    'رخداد نشت برند در تست باید گزارش شود اما نباید در کنسول محیط واقعی ثبت گردد'
  );

  let downloadedFilename = '';
  const originalDocument = (globalThis as any).document;
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;
  (globalThis as any).document = {
    createElement: () => ({
      style: {},
      set download(value: string) {
        downloadedFilename = value;
      },
      setAttribute: (name: string, value: string) => {
        if (name === 'download') downloadedFilename = value;
      },
      click: () => {}
    }),
    body: {
      appendChild: () => {},
      removeChild: () => {}
    }
  };
  URL.createObjectURL = () => 'blob:test';
  URL.revokeObjectURL = () => {};
  try {
    exportClientsDirectoryToCsv(
      [],
      new Map(),
      'IRR',
      false,
      undefined,
      scenario.technicalDetails.verifiedCompanyName
    );
  } finally {
    (globalThis as any).document = originalDocument;
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
  }

  assert.ok(downloadedFilename, 'خروجی CSV طرف‌حساب باید دانلود شود');
  assert.equal(downloadedFilename.toLowerCase().includes('habino'), false);
  assert.ok(downloadedFilename.startsWith('شرکت-تجارت-و-بازرگانی-نوین-البرز'));
  console.log('  [PASS] سناریو ۹، هویت سوپرادمین، نام واقعی شرکت و نام فایل CSV بدون برند هابینو تأیید شدند.');
}

async function main() {
  testCrossModuleReconciliationTenantIsolation();
  testClientCardexAndFloatingTafsiliTenantIsolation();
  testAtomicTransactionInventoryTenantIsolation();
  testCloudSyncMergeAndIdentityTenantIsolation();
  testSilentWatchdogPrivacyAndTenantIsolation();
  testServerAndVisibilityBoundaryInvariants();
  await testPreLaunchAuditDetectsSnakeCaseTenantLeak();
  await testScenario9ReportExportBrandIsolation();

  console.log('\n✅ ALL STRICT CROSS-TENANT DATA LEAKAGE & PRIVACY ISOLATION TESTS PASSED (8/8).');
}

void main().catch(err => {
  console.error(err);
  process.exit(1);
});
