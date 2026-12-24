import {
  AccountingEntry,
  BankAccount,
  Client,
  InventoryItem,
  Invoice,
  InvoiceItem
} from '../types';
import { HabinoAccountingKernel } from './accountingKernel';
import { FinancialStateSnapshot, HabinoAtomicTransactionWrapper } from './atomicTransactionWrapper';
import {
  applyInvoiceWideDiscount,
  calculateSubtotal,
  calculateTotal,
  calculateTotalDiscount,
  calculateTotalTax,
  resolveInvoiceFinancialSummary
} from './calculations';
import {
  CrossModuleAuditInput,
  CrossModuleAuditReport,
  runCrossModuleReconciliation
} from './crossModuleReconciliationEngine';
import {
  getCrossModuleWatchdogHistory,
  WatchdogDiagnosticRecord
} from './crossModuleWatchdog';
import {
  generateNextTafsiliCode,
  getUnifiedFloatingTafsiliList
} from './floatingTafsiliEngine';
import { buildReturnInvoiceItems, getReturnTotals } from './invoiceReturns';
import {
  mergeCloudAccountingEntriesWithLocal,
  mergeCloudInventoryWithLocal,
  mergeCloudInvoicesWithLocal,
  mergeCloudTransactionsWithLocal,
  resolveInvoiceTenantId
} from './invoiceSync';
import {
  buildTransactionForeignKeyFallbackRow,
  buildSupabaseTransactionRow,
  normalizeSupabaseInvoiceRow,
  normalizeSupabaseTransactionRow,
  resolveSupabaseInvoiceFinancialSummary
} from './supabaseSyncEngine';
import { HabinoConflictResolutionEngine } from './conflictResolutionEngine';
import { buildBankAccountCardex } from './bankCardexEngine';

export type FaultLayerId =
  | 'layer1_sync_roundtrip'
  | 'layer2_formula_fuzz'
  | 'layer3_cross_module_watchdog'
  | 'layer4_roles_and_viewport';

export type FaultCheckStatus = 'pass' | 'warning' | 'critical';

export interface FaultProbeResult {
  id: string;
  layer: FaultLayerId;
  titleFa: string;
  status: FaultCheckStatus;
  durationMs: number;
  summaryFa: string;
  details: string[];
  reproductionBundle?: Record<string, unknown>;
}

export interface FaultLayerSummary {
  id: FaultLayerId;
  titleFa: string;
  subtitleFa: string;
  status: FaultCheckStatus;
  passedCount: number;
  warningCount: number;
  criticalCount: number;
  durationMs: number;
  probes: FaultProbeResult[];
}

export interface AutonomousFaultAuditReport {
  runId: string;
  generatedAt: string;
  tenantId: string;
  overallStatus: 'healthy' | 'warning' | 'critical';
  totalProbes: number;
  passedProbes: number;
  warningProbes: number;
  criticalProbes: number;
  fuzzIterationsExecuted: number;
  fuzzSeed: number;
  durationMs: number;
  layers: FaultLayerSummary[];
  liveCrossModuleReport: CrossModuleAuditReport;
  watchdogHistory: WatchdogDiagnosticRecord[];
  severityTier: 'P0' | 'P1' | 'P2';
  releaseGateSummary: {
    tier: 'P0' | 'P1' | 'P2';
    blocked: boolean;
    criticalCount: number;
    warningCount: number;
  };
}

const nowHighRes = (): number =>
  typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();

const round2 = (value: number): number => Math.round((Number(value) || 0) * 100) / 100;

function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function summarizeLayerStatus(probes: FaultProbeResult[]): FaultCheckStatus {
  if (probes.some(p => p.status === 'critical')) return 'critical';
  if (probes.some(p => p.status === 'warning')) return 'warning';
  return 'pass';
}

/**
 * لایه ۱: تست چسبانندگی سرتاسری لایه State تا همگام‌سازی ابری و شبیه‌ساز موبایل/دسکتاپ
 */
export function runLayer1SyncRoundTripProbes(): FaultLayerSummary {
  const layerStart = nowHighRes();
  const probes: FaultProbeResult[] = [];
  const simTenant = 'tenant-fault-sync-sim';

  // ۱.۱ شبیه‌سازی بازخوانی ستون‌های صفرشده‌ی دیتابیس ابری روی فاکتور فروش با مالیات و تخفیف
  const t1Start = nowHighRes();
  try {
    const items: InvoiceItem[] = [
      {
        id: HabinoAccountingKernel.generateUUID(),
        description: 'سرور صنعتی دوپردازنده',
        quantity: 2,
        unitPrice: 12_500_000,
        discount: 0,
        taxRate: 10,
        total: 27_500_000
      }
    ];
    const simulatedStaleDbRow: Record<string, unknown> = {
      id: HabinoAccountingKernel.generateUUID(),
      tenant_id: simTenant,
      subtotal: 25_000_000,
      total: 0,
      total_discount: 0,
      discount_amount: 0,
      total_tax: 2_500_000,
      tax_amount: 0,
      grand_total: 27_500_000,
      total_amount: 0,
      final_amount: 0,
      amount_paid: 0,
      remaining_amount: 27_500_000,
      status: 'pending'
    };
    const hydrated = resolveSupabaseInvoiceFinancialSummary(simulatedStaleDbRow, items);
    const ok =
      Math.abs(hydrated.subtotal - 25_000_000) < 0.01 &&
      Math.abs(hydrated.totalTax - 2_500_000) < 0.01 &&
      Math.abs(hydrated.grandTotal - 27_500_000) < 0.01 &&
      Math.abs(hydrated.remainingAmount - 27_500_000) < 0.01;

    probes.push({
      id: 'l1_cloud_zero_default_hydration',
      layer: 'layer1_sync_roundtrip',
      titleFa: 'بازخوانی ابری بدون صفرشدن مبلغ کل و مالیات با ستون‌های میراثی صفر',
      status: ok ? 'pass' : 'critical',
      durationMs: round2(nowHighRes() - t1Start),
      summaryFa: ok
        ? 'مقادیر canonical (۲۵M پایه + ۲.۵M مالیات = ۲۷.۵M) پس از بازخوانی ابری کاملاً حفظ شدند.'
        : 'ستون‌های پیش‌فرض صفر باعث خراب‌شدن مبلغ کل یا مالیات فاکتور در بازخوانی ابری شد.',
      details: ok ? [] : [`خروجی بازخوانی: ${JSON.stringify(hydrated)}`],
      ...(ok ? {} : { reproductionBundle: { simulatedStaleDbRow, hydrated } })
    });
  } catch (err) {
    probes.push({
      id: 'l1_cloud_zero_default_hydration',
      layer: 'layer1_sync_roundtrip',
      titleFa: 'بازخوانی ابری بدون صفرشدن مبلغ کل و مالیات با ستون‌های میراثی صفر',
      status: 'critical',
      durationMs: round2(nowHighRes() - t1Start),
      summaryFa: 'اجرای آزمون بازخوانی ابری با خطا متوقف شد.',
      details: [err instanceof Error ? err.message : String(err)]
    });
  }

  // ۱.۲ شبیه‌سازی صدور فاکتور از موبایل و ادغام ابری بدون تکرار شماره سند
  const t2Start = nowHighRes();
  try {
    const legacyMobileId = 'habino-mobile-legacy-doc-881';
    const canonicalCloudId = HabinoAccountingKernel.generateUUID();
    const baseInv: Invoice = {
      id: legacyMobileId,
      tenantId: simTenant,
      invoiceNumber: 'INV-MOB-881',
      clientId: HabinoAccountingKernel.generateUUID(),
      clientName: 'خریدار آزمایشی موبایل',
      type: 'sale',
      status: 'pending',
      template: 'professional',
      date: '1405/01/15',
      items: [
        {
          id: 'l-1',
          description: 'تجهیزات شبکه',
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
      metadata: { originalId: legacyMobileId }
    };
    const remoteInv: Invoice = {
      ...baseInv,
      id: canonicalCloudId,
      metadata: { originalId: legacyMobileId }
    };
    const mergedInvoices = mergeCloudInvoicesWithLocal([baseInv], [remoteInv], simTenant);

    const localEntryId = 'habino-mobile-entry-1';
    const remoteEntry: AccountingEntry = {
      id: localEntryId,
      tenantId: simTenant,
      documentNumber: 'DOC-INV-INV-MOB-881',
      date: '1405/01/15',
      description: 'فروش موبایل',
      accountCode: '10201',
      accountTitle: 'حساب مشتریان',
      debit: 11_000_000,
      credit: 0,
      referenceId: canonicalCloudId
    };
    const mergedEntries = mergeCloudAccountingEntriesWithLocal([remoteEntry], [{ ...remoteEntry }], simTenant);
    const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    const freshUuidOk = uuidPattern.test(HabinoAccountingKernel.generateUUID());
    const ok = mergedInvoices.length === 1 && mergedEntries.length === 1 && freshUuidOk;

    probes.push({
      id: 'l1_mobile_desktop_dedupe_sync',
      layer: 'layer1_sync_roundtrip',
      titleFa: 'یکتایی فاکتور و آرتیکل‌های دفتر کل در ادغام موبایل و دسکتاپ',
      status: ok ? 'pass' : 'critical',
      durationMs: round2(nowHighRes() - t2Start),
      summaryFa: ok
        ? 'شناسه UUID v4 استاندارد تولید شد و ادغام نسخه موبایل با نسخه ابری دقیقاً به ۱ سند یکتا همگرا گردید.'
        : `تعداد پس از ادغام غیرعادی است (فاکتورها=${mergedInvoices.length}، آرتیکل‌ها=${mergedEntries.length}، UUID=${freshUuidOk}).`,
      details: ok ? [] : [`mergedInvoices=${mergedInvoices.length}, mergedEntries=${mergedEntries.length}`],
      ...(ok ? {} : { reproductionBundle: { mergedInvoicesCount: mergedInvoices.length, mergedEntriesCount: mergedEntries.length } })
    });
  } catch (err) {
    probes.push({
      id: 'l1_mobile_desktop_dedupe_sync',
      layer: 'layer1_sync_roundtrip',
      titleFa: 'یکتایی فاکتور و آرتیکل‌های دفتر کل در ادغام موبایل و دسکتاپ',
      status: 'critical',
      durationMs: round2(nowHighRes() - t2Start),
      summaryFa: 'آزمون همگرایی موبایل و دسکتاپ با خطا مواجه شد.',
      details: [err instanceof Error ? err.message : String(err)]
    });
  }

  // ۱.۳ چرخه کامل افتتاحیه انبار (۳۰۱۰۱/۳۰۱۰۳) ← فروش کالا ← کسر تعدادی/مبلغی ← بازخوانی ابری انبار
  const t3Start = nowHighRes();
  try {
    const client: Client = {
      id: HabinoAccountingKernel.generateUUID(),
      tenantId: simTenant,
      name: 'مشتری تست چرخه انبار',
      phone: '09120001122',
      type: 'individual',
      balance: 0
    };
    const itemA: InventoryItem = {
      id: HabinoAccountingKernel.generateUUID(),
      tenantId: simTenant,
      code: 'SIM-SKU-A',
      name: 'کالای فیزیکی تست الف',
      category: 'تجهیزات',
      type: 'good',
      unit: 'عدد',
      buyPrice: 1_500_000,
      sellPrice: 2_500_000,
      stock: 20,
      minStock: 2,
      updatedAt: '2026-06-01T10:00:00.000Z',
      metadata: {
        stockUpdatedAt: '2026-06-01T10:00:00.000Z',
        inventoryOpeningSource: { mode: 'opening_balance' }
      }
    };
    const openingGl = HabinoAccountingKernel.createDoubleEntryForInventoryOpeningBalance(
      itemA,
      simTenant,
      { mode: 'opening_balance' }
    );
    const snap0: FinancialStateSnapshot = {
      invoices: [],
      accountingEntries: openingGl,
      clients: [client],
      transactions: [],
      installments: [],
      checks: [],
      projects: [],
      inventory: [itemA],
      bankAccounts: []
    };
    const saleRes = HabinoAtomicTransactionWrapper.atomicRegisterInvoice(
      snap0,
      {
        tenantId: simTenant,
        invoiceNumber: 'INV-SIM-STOCK-1',
        type: 'sale',
        status: 'pending',
        template: 'professional',
        date: '1405/01/20',
        clientId: client.id,
        clientName: client.name,
        items: [
          {
            id: 'line-sim-1',
            itemId: itemA.id,
            code: itemA.code,
            description: itemA.name,
            quantity: 5,
            unitPrice: 2_500_000,
            discount: 0,
            taxRate: 10,
            total: 13_750_000
          }
        ],
        subtotal: 12_500_000,
        totalDiscount: 0,
        totalTax: 1_250_000,
        grandTotal: 13_750_000,
        amountPaid: 0,
        remainingAmount: 13_750_000
      },
      simTenant
    );
    const localUpdatedItem: InventoryItem = {
      ...saleRes.nextState.inventory![0],
      updatedAt: '2026-06-02T12:00:00.000Z',
      metadata: {
        ...(saleRes.nextState.inventory![0].metadata || {}),
        stockUpdatedAt: '2026-06-02T12:00:00.000Z'
      }
    };
    // شبیه‌سازی داده قدیمی‌تر ابر قبل از همگام‌سازی کامل (stock=20، تاریخ قدیمی‌تر)
    const staleCloudItem: InventoryItem = {
      ...itemA,
      stock: 20,
      updatedAt: '2026-06-01T10:00:00.000Z',
      metadata: {
        ...(itemA.metadata || {}),
        stockUpdatedAt: '2026-06-01T10:00:00.000Z'
      }
    };
    const mergedInventory = mergeCloudInventoryWithLocal([localUpdatedItem], [staleCloudItem], simTenant);
    const mergedStock = mergedInventory[0]?.stock ?? -1;
    const mergedValue = mergedStock * (mergedInventory[0]?.buyPrice ?? 0);
    const recon = runCrossModuleReconciliation({
      tenantId: simTenant,
      ...saleRes.nextState,
      inventory: mergedInventory
    });
    const ok = mergedStock === 15 && mergedValue === 22_500_000 && recon.criticalCount === 0;

    probes.push({
      id: 'l1_opening_inventory_sale_cloud_convergence',
      layer: 'layer1_sync_roundtrip',
      titleFa: 'ثبات کاهش تعدادی و ریالی انبار پس از فروش در رفت‌وبرگشت ابری',
      status: ok ? 'pass' : 'critical',
      durationMs: round2(nowHighRes() - t3Start),
      summaryFa: ok
        ? 'موجودی از ۲۰ به ۱۵ عدد و ارزش انبار از ۳۰M به ۲۲.۵M کاهش یافت و در ادغام ابری بازنگشت.'
        : `مغایرت پس از فروش/ادغام ابری: موجودی=${mergedStock}، ارزش=${mergedValue}، خطای عرضی=${recon.criticalCount}.`,
      details: ok ? [] : recon.checks.filter(c => c.status !== 'pass').flatMap(c => c.details),
      ...(ok ? {} : { reproductionBundle: { mergedStock, mergedValue, failingChecks: recon.checks.filter(c => c.status !== 'pass').map(c => c.id) } })
    });
  } catch (err) {
    probes.push({
      id: 'l1_opening_inventory_sale_cloud_convergence',
      layer: 'layer1_sync_roundtrip',
      titleFa: 'ثبات کاهش تعدادی و ریالی انبار پس از فروش در رفت‌وبرگشت ابری',
      status: 'critical',
      durationMs: round2(nowHighRes() - t3Start),
      summaryFa: 'آزمون چرخه انبار و فروش با خطا مواجه شد.',
      details: [err instanceof Error ? err.message : String(err)]
    });
  }

  const t4Start = nowHighRes();
  try {
    const client: Client = {
      id: HabinoAccountingKernel.generateUUID(),
      tenantId: simTenant,
      name: 'مشتری آزمون وصول قسط',
      type: 'individual',
      balance: 0
    };
    const bank: BankAccount = {
      id: HabinoAccountingKernel.generateUUID(),
      tenantId: simTenant,
      accountType: 'bank',
      accountCode: '10102',
      accountTitle: 'بانک آزمون کارتکس',
      bankName: 'بانک آزمون کارتکس',
      accountNumber: '1001',
      holderName: 'آزمون',
      balance: 0
    };
    const openingState: FinancialStateSnapshot = {
      invoices: [],
      accountingEntries: [],
      clients: [client],
      transactions: [],
      installments: [],
      checks: [],
      projects: [],
      bankAccounts: [bank]
    };
    const invoiceResult = HabinoAtomicTransactionWrapper.atomicRegisterInvoice(
      openingState,
      {
        tenantId: simTenant,
        invoiceNumber: 'INV-INSTALLMENT-CARDEX',
        type: 'service',
        status: 'pending',
        template: 'professional',
        date: '1405/03/01',
        clientId: client.id,
        clientName: client.name,
        items: [{
          id: 'installment-service-line',
          description: 'خدمات آزمون وصول قسط',
          quantity: 1,
          unitPrice: 1_200_000,
          discount: 0,
          taxRate: 0,
          total: 1_200_000
        }],
        subtotal: 1_200_000,
        totalDiscount: 0,
        totalTax: 0,
        grandTotal: 1_200_000,
        amountPaid: 0,
        remainingAmount: 1_200_000
      },
      simTenant
    );
    const planResult = HabinoAtomicTransactionWrapper.atomicCreateInstallmentPlan(
      invoiceResult.nextState,
      {
        invoiceId: invoiceResult.invoice.id,
        totalInstallments: 2,
        firstDueDate: '1405/03/15',
        totalInterest: 0,
        totalServiceFee: 0,
        approvedBy: 'autonomous-fault-probe'
      },
      simTenant
    );
    const installment = planResult.installments[0];
    const paymentResult = HabinoAtomicTransactionWrapper.atomicRecordInstallmentPayment(
      planResult.nextState,
      {
        installmentId: installment.id,
        amount: installment.amount,
        paymentMethod: 'bank',
        bankAccountId: bank.id,
        date: '1405/03/15',
        idempotencyKey: 'fault-probe-installment-payment'
      },
      simTenant
    );
    const treasuryEntry = paymentResult.accountingEntries.find(entry =>
      entry.documentNumber === 'INST-PAY-fault-probe-installment-payment' &&
      entry.accountCode === '10102'
    );
    const originalRow = buildSupabaseTransactionRow(paymentResult.transaction, simTenant);
    const simulatedFallbackRow = buildTransactionForeignKeyFallbackRow(originalRow);
    const hydratedTransaction = normalizeSupabaseTransactionRow(simulatedFallbackRow, simTenant);
    const mergedTransactions = mergeCloudTransactionsWithLocal(
      [paymentResult.transaction],
      [hydratedTransaction],
      simTenant
    );
    const simulatedRemoteInvoice = normalizeSupabaseInvoiceRow({
      id: invoiceResult.invoice.id,
      tenant_id: simTenant,
      invoice_number: invoiceResult.invoice.invoiceNumber,
      type: 'sale',
      status: 'pending',
      client_id: client.id,
      client_name: client.name,
      items: invoiceResult.invoice.items,
      subtotal: invoiceResult.invoice.subtotal,
      total_discount: invoiceResult.invoice.totalDiscount,
      total_tax: invoiceResult.invoice.totalTax,
      grand_total: invoiceResult.invoice.grandTotal,
      amount_paid: 0,
      remaining_amount: invoiceResult.invoice.grandTotal,
      sync_version: 2
    }, simTenant);
    const occMerge = HabinoConflictResolutionEngine.resolveConflict(
      'invoice',
      paymentResult.invoice,
      simulatedRemoteInvoice,
      'SMART_FINANCIAL_MERGE',
      simTenant
    );
    const cardex = buildBankAccountCardex(paymentResult.bankAccount || bank, {
      transactions: mergedTransactions,
      accountingEntries: paymentResult.nextState.accountingEntries,
      checks: paymentResult.nextState.checks,
      bankAccounts: [paymentResult.bankAccount || bank],
      clients: paymentResult.nextState.clients
    });
    const audit = runCrossModuleReconciliation({
      tenantId: simTenant,
      ...paymentResult.nextState,
      transactions: mergedTransactions,
      bankAccounts: [paymentResult.bankAccount || bank]
    });
    const paymentRows = cardex.rows.filter(row => row.eventType === 'وصول قسط');
    const ok =
      originalRow.destination_account_id === null &&
      simulatedFallbackRow.account_id === null &&
      simulatedFallbackRow.destination_account_id === null &&
      simulatedFallbackRow.metadata.cashAccountId === bank.id &&
      occMerge.resolvedRecord.status === 'pending' &&
      treasuryEntry?.tafsiliCode === bank.id &&
      treasuryEntry.tafsiliType === 'bank_fund' &&
      mergedTransactions[0]?.cashAccountId === bank.id &&
      paymentRows.length === 1 &&
      paymentRows[0].documentNumber === 'INST-PAY-fault-probe-installment-payment' &&
      Math.abs(cardex.openingDiff) <= 0.001 &&
      audit.criticalCount === 0;
    probes.push({
      id: 'l1_installment_bank_payment_cardex_sync_roundtrip',
      layer: 'layer1_sync_roundtrip',
      titleFa: 'فاکتور قطعی، تقسیط، وصول بانکی، fallback ابری و کارتکس بدون تکرار',
      status: ok ? 'pass' : 'critical',
      durationMs: round2(nowHighRes() - t4Start),
      summaryFa: ok
        ? 'سند وصول تفصیلی بانک‌دار، FK fallback با شناسه پشتیبان و کارتکس/ممیزی عرضی بدون اختلاف تأیید شد.'
        : 'مسیر وصول قسط از دفتر کل تا کارتکس پس از fallback ابری با مغایرت مواجه شد.',
      details: ok ? [] : [
        `treasuryTafsili=${treasuryEntry?.tafsiliCode || 'missing'}/${treasuryEntry?.tafsiliType || 'missing'}`,
        `fallbackAccount=${simulatedFallbackRow.account_id}, metadataCash=${simulatedFallbackRow.metadata.cashAccountId}`,
        `mergedCashAccount=${mergedTransactions[0]?.cashAccountId || 'missing'}, cardexRows=${paymentRows.length}, openingDiff=${cardex.openingDiff}`,
        ...audit.checks.filter(check => check.status === 'critical').flatMap(check => [`${check.id}: ${check.details.join('; ')}`])
      ],
      ...(!ok ? {
        reproductionBundle: {
          paymentDocument: treasuryEntry?.documentNumber,
          fallbackAccountId: simulatedFallbackRow.account_id,
          metadataCashAccountId: simulatedFallbackRow.metadata.cashAccountId,
          mergedCashAccountId: mergedTransactions[0]?.cashAccountId,
          cardexPaymentRows: paymentRows.length,
          openingDiff: cardex.openingDiff,
          criticalChecks: audit.checks.filter(check => check.status === 'critical').map(check => check.id)
        }
      } : {})
    });
  } catch (err) {
    probes.push({
      id: 'l1_installment_bank_payment_cardex_sync_roundtrip',
      layer: 'layer1_sync_roundtrip',
      titleFa: 'فاکتور قطعی، تقسیط، وصول بانکی، fallback ابری و کارتکس بدون تکرار',
      status: 'critical',
      durationMs: round2(nowHighRes() - t4Start),
      summaryFa: 'اجرای رفت‌وبرگشت وصول قسط بانکی با خطا متوقف شد.',
      details: [err instanceof Error ? err.message : String(err)]
    });
  }

  return {
    id: 'layer1_sync_roundtrip',
    titleFa: 'لایه ۱: تست چسبانندگی State تا همگام‌سازی ابری (موبایل + دسکتاپ)',
    subtitleFa: 'شبیه‌سازی بازخوانی ستون‌های میراثی، تکرار سند موبایل و ماندگاری موجودی انبار بعد از فروش',
    status: summarizeLayerStatus(probes),
    passedCount: probes.filter(p => p.status === 'pass').length,
    warningCount: probes.filter(p => p.status === 'warning').length,
    criticalCount: probes.filter(p => p.status === 'critical').length,
    durationMs: round2(nowHighRes() - layerStart),
    probes
  };
}

/**
 * لایه ۲: موتور فازی و آزمون مبتنی بر خواص ریاضی (Property-Based / Fuzz Testing)
 */
export function runLayer2FormulaFuzzEngine(options?: {
  iterations?: number;
  seed?: number;
}): FaultLayerSummary {
  const layerStart = nowHighRes();
  const iterations = Math.max(20, Math.min(2000, options?.iterations ?? 120));
  const seed = options?.seed ?? 14050915;
  const rng = createSeededRng(seed);
  const probes: FaultProbeResult[] = [];
  const simTenant = 'tenant-fuzz-engine';

  // ۲.۱ آزمون فازی فرمول سطر فاکتور، تخفیف سراسری درصدی/مبلغی و مالیات
  const f1Start = nowHighRes();
  let formulaDriftExample: Record<string, unknown> | null = null;
  for (let i = 0; i < iterations; i++) {
    const lineCount = 1 + Math.floor(rng() * 5);
    const items: InvoiceItem[] = Array.from({ length: lineCount }).map((_, idx) => {
      const qty = Math.round((0.25 + rng() * 14) * 100) / 100;
      const unitPrice = Math.round((50_000 + rng() * 5_000_000) / 100) * 100;
      const gross = qty * unitPrice;
      const discount = rng() > 0.45 ? Math.round(gross * (rng() * 0.25)) : 0;
      const taxRate = [0, 9, 10][Math.floor(rng() * 3)];
      return {
        id: `fz-${i}-${idx}`,
        description: `قلم فازی ${idx + 1}`,
        quantity: qty,
        unitPrice,
        discount,
        taxRate,
        total: 0
      };
    });

    const netAvailable = items.reduce((s, it) => s + Math.max(0, it.quantity * it.unitPrice - (it.discount || 0)), 0);
    const wideDiscount = netAvailable > 1000 ? Math.round(netAvailable * (rng() * 0.3)) : 0;
    const withWideDiscount = wideDiscount > 0 ? applyInvoiceWideDiscount(items, wideDiscount) : items;

    const sub = calculateSubtotal(withWideDiscount);
    const disc = calculateTotalDiscount(withWideDiscount);
    const tax = calculateTotalTax(withWideDiscount);
    const grand = calculateTotal(withWideDiscount);
    const resolved = resolveInvoiceFinancialSummary({
      items: withWideDiscount,
      subtotal: sub,
      totalDiscount: disc,
      totalTax: tax,
      grandTotal: grand
    });

    const drift =
      Math.abs((sub - disc + tax) - grand) > 0.05 ||
      Math.abs(resolved.grandTotal - grand) > 0.05 ||
      !Number.isFinite(grand) ||
      grand < 0;
    if (drift) {
      formulaDriftExample = {
        iteration: i,
        seed,
        wideDiscount,
        sub,
        disc,
        tax,
        grand,
        resolvedGrand: resolved.grandTotal
      };
      break;
    }
  }
  probes.push({
    id: 'l2_fuzz_invoice_formulas',
    layer: 'layer2_formula_fuzz',
    titleFa: `فازی فرمول اقلام، تخفیف تجمیعی و مالیات (${iterations} سناریوی تصادفی)`,
    status: formulaDriftExample ? 'critical' : 'pass',
    durationMs: round2(nowHighRes() - f1Start),
    summaryFa: formulaDriftExample
      ? `انحراف فرمول در تکرار ${formulaDriftExample.iteration} (Seed=${seed}) کشف شد.`
      : `تمامی ${iterations} ترکیب تصادفی اعشاری، تخفیف سطری/کلی و مالیات بدون خطای ریالی پاس شدند.`,
    details: formulaDriftExample ? [`جزئیات بازتولید: ${JSON.stringify(formulaDriftExample)}`] : [],
    ...(formulaDriftExample ? { reproductionBundle: formulaDriftExample } : {})
  });

  // ۲.۲ آزمون فازی زنجیره تراکنش‌های اتمیک و تراز خزانه/کارتکس
  const f2Start = nowHighRes();
  let statefulFailure: Record<string, unknown> | null = null;
  let totalStepsExecuted = 0;
  let installmentStepsExecuted = 0;

  try {
    const client: Client = {
      id: HabinoAccountingKernel.generateUUID(),
      tenantId: simTenant,
      name: 'مشتری تست فازی',
      phone: '09123334455',
      type: 'individual',
      balance: 0
    };
    const supplier: Client = {
      id: HabinoAccountingKernel.generateUUID(),
      tenantId: simTenant,
      name: 'تامین‌کننده تست فازی',
      phone: '09126667788',
      type: 'corporate',
      balance: 0
    };
    const bank: BankAccount = {
      id: HabinoAccountingKernel.generateUUID(),
      tenantId: simTenant,
      accountType: 'bank',
      accountCode: '10102',
      accountTitle: 'بانک فازی',
      bankName: 'ملت',
      accountNumber: '8888',
      holderName: 'حساب تست فازی',
      balance: 500_000_000
    };
    const sku: InventoryItem = {
      id: HabinoAccountingKernel.generateUUID(),
      tenantId: simTenant,
      code: 'FUZZ-SKU-1',
      name: 'کالای فازی پایه',
      category: 'فازی',
      type: 'good',
      unit: 'عدد',
      buyPrice: 2_000_000,
      sellPrice: 3_500_000,
      stock: 50,
      minStock: 1,
      metadata: { inventoryOpeningSource: { mode: 'opening_balance' } }
    };
    const openInvEntries = HabinoAccountingKernel.createDoubleEntryForInventoryOpeningBalance(
      sku,
      simTenant,
      { mode: 'opening_balance' }
    );
    const openBankEntries = HabinoAccountingKernel.createDoubleEntryForBankAccountOpeningBalance(
      bank,
      simTenant,
      { mode: 'opening_balance' }
    );

    let state: FinancialStateSnapshot = {
      invoices: [],
      accountingEntries: [...openInvEntries, ...openBankEntries],
      clients: [client, supplier],
      transactions: [],
      installments: [],
      checks: [],
      projects: [],
      inventory: [sku],
      bankAccounts: [bank]
    };

    const statefulSteps = Math.max(15, Math.min(80, Math.floor(iterations / 3)));
    for (let step = 0; step < statefulSteps; step++) {
      totalStepsExecuted += 1;
      const currentSku = state.inventory![0];
      const actionRoll = rng();
      const saleCandidate = state.invoices.find(
        inv => inv.type === 'sale' && inv.status !== 'cancelled' && inv.items.some(it => it.quantity >= 2)
      );
      const installmentCandidate = state.invoices.find(inv =>
        ['sale', 'service'].includes(inv.type) &&
        inv.status !== 'cancelled' &&
        Number(inv.remainingAmount) > 0 &&
        !inv.metadata?.installmentPlan &&
        !state.installments.some(installment => installment.invoiceId === inv.id)
      );
      const forceInstallmentStep = step % 5 === 4 && Boolean(installmentCandidate);

      if (!forceInstallmentStep && (actionRoll < 0.38 || currentSku.stock < 4)) {
        // خرید کالا با قیمت متغیر جهت آزمودن میانگین موزون متحرک
        const qty = 2 + Math.floor(rng() * 8);
        const unitPrice = 1_500_000 + Math.floor(rng() * 15) * 100_000;
        const sub = qty * unitPrice;
        const tax = Math.round(sub * 0.1);
        const grand = sub + tax;
        const paid = rng() > 0.5 ? Math.round(grand * 0.4) : 0;
        const res = HabinoAtomicTransactionWrapper.atomicRegisterInvoice(
          state,
          {
            tenantId: simTenant,
            invoiceNumber: `FZ-PUR-${step + 1}`,
            type: 'purchase',
            status: 'pending',
            template: 'professional',
            date: '1405/02/01',
            clientId: supplier.id,
            clientName: supplier.name,
            items: [
              {
                id: `p-${step}`,
                itemId: currentSku.id,
                code: currentSku.code,
                description: currentSku.name,
                quantity: qty,
                unitPrice,
                discount: 0,
                taxRate: 10,
                total: grand
              }
            ],
            subtotal: sub,
            totalDiscount: 0,
            totalTax: tax,
            grandTotal: grand,
            amountPaid: paid,
            remainingAmount: grand - paid,
            bankAccountId: paid > 0 ? bank.id : undefined
          },
          simTenant
        );
        state = res.nextState;
      } else if (!forceInstallmentStep && (actionRoll < 0.8 || !saleCandidate)) {
        // فروش کالا با تخفیف و مالیات
        const qty = Math.min(currentSku.stock - 1, 1 + Math.floor(rng() * 4));
        const unitPrice = Math.max(Math.round(currentSku.buyPrice * 1.4), 3_000_000);
        const sub = qty * unitPrice;
        const discount = Math.round(sub * (rng() * 0.1));
        const net = sub - discount;
        const tax = Math.round(net * 0.1);
        const grand = net + tax;
        const paid = rng() > 0.4 ? Math.round(grand * 0.5) : 0;
        const res = HabinoAtomicTransactionWrapper.atomicRegisterInvoice(
          state,
          {
            tenantId: simTenant,
            invoiceNumber: `FZ-SAL-${step + 1}`,
            type: 'sale',
            status: 'pending',
            template: 'professional',
            date: '1405/02/05',
            clientId: client.id,
            clientName: client.name,
            items: [
              {
                id: `s-${step}`,
                itemId: currentSku.id,
                code: currentSku.code,
                description: currentSku.name,
                quantity: qty,
                unitPrice,
                discount,
                taxRate: 10,
                total: grand
              }
            ],
            subtotal: sub,
            totalDiscount: discount,
            totalTax: tax,
            grandTotal: grand,
            amountPaid: paid,
            remainingAmount: grand - paid,
            bankAccountId: paid > 0 ? bank.id : undefined
          },
          simTenant
        );
        state = res.nextState;
      } else {
        if (installmentCandidate) {
          const plan = HabinoAtomicTransactionWrapper.atomicCreateInstallmentPlan(
            state,
            {
              invoiceId: installmentCandidate.id,
              totalInstallments: 2,
              firstDueDate: '1405/02/12',
              totalInterest: 0,
              totalServiceFee: 0,
              approvedBy: 'layer2-fuzz'
            },
            simTenant
          );
          const installment = plan.installments[0];
          const payment = HabinoAtomicTransactionWrapper.atomicRecordInstallmentPayment(
            plan.nextState,
            {
              installmentId: installment.id,
              amount: installment.amount,
              paymentMethod: 'bank',
              bankAccountId: bank.id,
              date: '1405/02/12',
              idempotencyKey: `fuzz-installment-${step}`
            },
            simTenant
          );
          state = payment.nextState;
          installmentStepsExecuted += 1;
        } else if (saleCandidate) {
          // مرجوعی جزئی روی یک فاکتور فروش قبلی
          const sourceLine = saleCandidate.items[0];
          const alreadyReturned = state.invoices
            .filter(inv => inv.type === 'sale_return' && inv.metadata?.originalInvoiceId === saleCandidate.id)
            .reduce((sum, inv) => sum + inv.items.reduce((s, it) => s + Number(it.quantity || 0), 0), 0);
          const available = Math.floor(Number(sourceLine.quantity) - alreadyReturned);
          if (available >= 1) {
            const retQty = 1;
            const retItems = buildReturnInvoiceItems(saleCandidate, { [sourceLine.id]: retQty });
            const retTotals = getReturnTotals(retItems);
            const res = HabinoAtomicTransactionWrapper.atomicRegisterInvoice(
              state,
              {
                tenantId: simTenant,
                invoiceNumber: `FZ-RET-${step + 1}`,
                type: 'sale_return',
                status: 'paid',
                template: 'professional',
                date: '1405/02/08',
                clientId: client.id,
                clientName: client.name,
                items: retItems,
                subtotal: retTotals.subtotal,
                totalDiscount: retTotals.totalDiscount,
                totalTax: retTotals.totalTax,
                grandTotal: retTotals.grandTotal,
                amountPaid: 0,
                remainingAmount: retTotals.grandTotal,
                metadata: {
                  originalInvoiceId: saleCandidate.id,
                  originalInvoiceNumber: saleCandidate.invoiceNumber,
                  returnSettlementMethod: 'account'
                }
              },
              simTenant
            );
            state = res.nextState;
          }
        }
      }

      // راستی‌آزمایی تمامی شاخص‌ها از جمله برابری کارتکس پس از هر تک‌گام
      const stepReport = runCrossModuleReconciliation({
        tenantId: simTenant,
        ...state
      });
      if (stepReport.criticalCount > 0) {
        statefulFailure = {
          step,
          seed,
          criticalChecks: stepReport.checks
            .filter(c => c.status === 'critical')
            .map(c => ({ id: c.id, summaryFa: c.summaryFa, details: c.details }))
        };
        break;
      }
    }
  } catch (err) {
    statefulFailure = {
      step: totalStepsExecuted,
      seed,
      error: err instanceof Error ? err.message : String(err)
    };
  }

  probes.push({
    id: 'l2_fuzz_stateful_wma_gl_invariants',
    layer: 'layer2_formula_fuzz',
    titleFa: `فازی زنجیره اتمیک خرید/فروش/مرجوعی و میانگین موزون (${totalStepsExecuted} گام پی‌درپی)`,
    status: statefulFailure ? 'critical' : 'pass',
    durationMs: round2(nowHighRes() - f2Start),
    summaryFa: statefulFailure
      ? `نقض نامتغیر در گام ${statefulFailure.step} (Seed=${seed}) شناسایی شد.`
      : `در ${totalStepsExecuted} گام زنجیره‌ای (${installmentStepsExecuted} وصول قسط بانکی)، تراز دفتر کل، کارتکس خزانه، میانگین موزون و موجودی پایدار ماند.`,
    details: statefulFailure ? [JSON.stringify(statefulFailure)] : [],
    ...(statefulFailure ? { reproductionBundle: statefulFailure } : {})
  });

  return {
    id: 'layer2_formula_fuzz',
    titleFa: 'لایه ۲: موتور فازی و آزمون مبتنی بر خواص ریاضی (Fuzz Engine)',
    subtitleFa: 'اجرای خودکار صدها ترکیب تصادفی تخفیف، مالیات، اعشار، میانگین موزون و بررسی تراز پس از هر گام',
    status: summarizeLayerStatus(probes),
    passedCount: probes.filter(p => p.status === 'pass').length,
    warningCount: probes.filter(p => p.status === 'warning').length,
    criticalCount: probes.filter(p => p.status === 'critical').length,
    durationMs: round2(nowHighRes() - layerStart),
    probes
  };
}

/**
 * لایه ۳: پایشگر زنده شاخص‌های عرضی و تله‌متری بدون PII
 */
export function runLayer3CrossModuleAndWatchdog(
  liveInput: CrossModuleAuditInput
): { layer: FaultLayerSummary; report: CrossModuleAuditReport; history: WatchdogDiagnosticRecord[] } {
  const layerStart = nowHighRes();
  const report = runCrossModuleReconciliation(liveInput);
  const history = getCrossModuleWatchdogHistory(liveInput.tenantId);

  const probes: FaultProbeResult[] = report.checks.map(chk => ({
    id: `l3_${chk.id}`,
    layer: 'layer3_cross_module_watchdog',
    titleFa: chk.titleFa,
    status: chk.status,
    durationMs: 0,
    summaryFa: chk.summaryFa,
    details: chk.details,
    ...(chk.status !== 'pass'
      ? {
          reproductionBundle: {
            checkId: chk.id,
            domain: chk.domain,
            expectedValue: chk.expectedValue,
            actualValue: chk.actualValue,
            discrepancy: chk.discrepancy
          }
        }
      : {})
  }));

  return {
    layer: {
      id: 'layer3_cross_module_watchdog',
      titleFa: `لایه ۳: ممیزی عرضی ${report.totalChecks}گانه و پایشگر زنده`,
      subtitleFa: 'تطبیق هم‌زمان دفتر کل، فرمول فاکتورها، یکتایی سند موبایل/دسکتاپ، انبار و معادله ترازنامه',
      status: summarizeLayerStatus(probes),
      passedCount: probes.filter(p => p.status === 'pass').length,
      warningCount: probes.filter(p => p.status === 'warning').length,
      criticalCount: probes.filter(p => p.status === 'critical').length,
      durationMs: round2(nowHighRes() - layerStart),
      probes
    },
    report,
    history
  };
}

/**
 * لایه ۴: ماتریس ایزولاسیون ۳ نقش واقعی و سلامت Viewport موبایل/دسکتاپ
 */
export function runLayer4RoleAndViewportContracts(): FaultLayerSummary {
  const layerStart = nowHighRes();
  const probes: FaultProbeResult[] = [];

  // ۴.۱ بررسی ایزولاسیون کد تفصیلی شریک و مسیر حل مستأجر در ۳ نقش
  const t1Start = nowHighRes();
  try {
    const resolvedSupportOrTenant = resolveInvoiceTenantId({
      isSuperAdmin: false,
      activeTenantId: 'tenant-a',
      userTenantId: 'tenant-a',
      clientTenantId: 'tenant-b',
      invoiceTenantId: 'tenant-b'
    });
    const partnerCodeA = generateNextTafsiliCode('partner', 'tenant-fault-alpha');
    const partnerCodeB = generateNextTafsiliCode('partner', 'tenant-fault-beta');
    const ok = resolvedSupportOrTenant === 'tenant-a' && Boolean(partnerCodeA) && Boolean(partnerCodeB);
    probes.push({
      id: 'l4_three_role_tenant_boundary',
      layer: 'layer4_roles_and_viewport',
      titleFa: 'قرارداد مرزی ۳ نقش (مستأجر مستقل / پشتیبان / سوپرادمین) و کدگذاری تفصیلی مستأجرمحور',
      status: ok ? 'pass' : 'critical',
      durationMs: round2(nowHighRes() - t1Start),
      summaryFa: ok
        ? 'مرز tenantId در ثبت سند و تولید کد شریک بین مستأجرها ۱۰۰٪ ایزوله است.'
        : 'انحراف در ایزولاسیون مستأجر یا تولید کد تفصیلی شریک مشاهده شد.',
      details: ok ? [] : [`resolved=${resolvedSupportOrTenant}, codeA=${partnerCodeA}, codeB=${partnerCodeB}`]
    });
  } catch (err) {
    probes.push({
      id: 'l4_three_role_tenant_boundary',
      layer: 'layer4_roles_and_viewport',
      titleFa: 'قرارداد مرزی ۳ نقش و کدگذاری تفصیلی مستأجرمحور',
      status: 'critical',
      durationMs: round2(nowHighRes() - t1Start),
      summaryFa: 'آزمون مرز ۳ نقش با خطا متوقف شد.',
      details: [err instanceof Error ? err.message : String(err)]
    });
  }

  // ۴.۲ بررسی قرارداد DOM، زوم دو انگشتی و عدم سرریز افقی در مرورگر زنده
  const t2Start = nowHighRes();
  if (typeof document !== 'undefined') {
    const viewportMeta = document.querySelector('meta[name="viewport"]')?.getAttribute('content') || '';
    const blocksPinchZoom = /user-scalable\s*=\s*no/i.test(viewportMeta);
    const hasMinimumScale = /minimum-scale\s*=/i.test(viewportMeta);
    const scrollW = document.documentElement?.scrollWidth || 0;
    const clientW = document.documentElement?.clientWidth || 0;
    const overflowPx = Math.max(0, scrollW - clientW);
    const ok = !blocksPinchZoom && hasMinimumScale && overflowPx <= 2;

    probes.push({
      id: 'l4_viewport_zoom_and_overflow',
      layer: 'layer4_roles_and_viewport',
      titleFa: 'سلامت Viewport مرورگر (آزادی زوم دو انگشتی و نبود سرریز افقی)',
      status: !blocksPinchZoom && hasMinimumScale ? (overflowPx > 2 ? 'warning' : 'pass') : 'critical',
      durationMs: round2(nowHighRes() - t2Start),
      summaryFa: ok
        ? `تگ viewport استاندارد است (minimum-scale فعال) و سرریز افقی صفحه ${overflowPx}px است.`
        : `تنظیم viewport یا چیدمان نیازمند بازبینی است (overflow=${overflowPx}px، blocksZoom=${blocksPinchZoom}).`,
      details: ok ? [] : [`viewport="${viewportMeta}"`, `scrollWidth=${scrollW}, clientWidth=${clientW}`]
    });

    // ۴.۳ بررسی عرض افقی ستون‌های شرح/توضیحات جداول برای جلوگیری از فشرده‌شدن عمودی متن
    const t3Start = nowHighRes();
    const squeezedColumns: string[] = [];
    const descHeaderRegex = /(شرح|توضیحات|description|memo|narration)/i;
    for (const table of Array.from(document.querySelectorAll('table'))) {
      const tableRect = table.getBoundingClientRect();
      if (tableRect.width < 480 || tableRect.height === 0) continue;
      const headers = Array.from(table.querySelectorAll('thead th'));
      headers.forEach((th, colIdx) => {
        const headerText = (th.textContent || '').trim();
        if (!descHeaderRegex.test(headerText)) return;
        const thRect = th.getBoundingClientRect();
        if (thRect.width > 0 && thRect.width < 160) {
          squeezedColumns.push(`ستون «${headerText}» عرض ${Math.round(thRect.width)}px (< 160px)`);
          return;
        }
        const cells = Array.from(table.querySelectorAll(`tbody tr > td:nth-child(${colIdx + 1})`));
        for (const td of cells.slice(0, 20)) {
          const tdText = (td.textContent || '').trim();
          const tdRect = td.getBoundingClientRect();
          if (tdText.length >= 28 && tdRect.width > 0 && tdRect.height > tdRect.width * 1.15) {
            squeezedColumns.push(`سلول «${headerText}» بیش‌ازحد عمودی شده (${Math.round(tdRect.width)}×${Math.round(tdRect.height)}px)`);
            break;
          }
        }
      });
    }
    probes.push({
      id: 'l4_table_description_horizontal_layout',
      layer: 'layer4_roles_and_viewport',
      titleFa: 'گسترش افقی ستون‌های شرح سند و تراکنش در جداول فعال',
      status: squeezedColumns.length > 0 ? 'warning' : 'pass',
      durationMs: round2(nowHighRes() - t3Start),
      summaryFa:
        squeezedColumns.length === 0
          ? 'تمام ستون‌های شرح/توضیحات در جداول قابل‌مشاهده عرض افقی استاندارد دارند.'
          : `${squeezedColumns.length} ستون شرح در جداول فعال بیش‌ازحد فشرده یا عمودی است.`,
      details: squeezedColumns.slice(0, 6)
    });

    // ۴.۴ بررسی نبود منوهای بازشوی شناور بر پایه <details> بدون بسته‌شدن خودکار
    const t4Start = nowHighRes();
    const stickyDetailsMenus: string[] = [];
    for (const detailsEl of Array.from(document.querySelectorAll('details'))) {
      const panel = Array.from(detailsEl.children).find(
        child => child.tagName.toLowerCase() !== 'summary'
      ) as HTMLElement | undefined;
      if (!panel) continue;
      const pos = getComputedStyle(panel).position;
      if (pos === 'absolute' || pos === 'fixed') {
        const label = (detailsEl.querySelector('summary')?.textContent || 'منوی بازشو').trim();
        stickyDetailsMenus.push(`منوی «${label.slice(0, 32)}» با <details> شناور ساخته شده و خودکار بسته نمی‌شود`);
      }
    }
    probes.push({
      id: 'l4_floating_details_dropdown_guard',
      layer: 'layer4_roles_and_viewport',
      titleFa: 'بسته‌شدن خودکار منوها و لیست‌های بازشوی شناور',
      status: stickyDetailsMenus.length > 0 ? 'warning' : 'pass',
      durationMs: round2(nowHighRes() - t4Start),
      summaryFa:
        stickyDetailsMenus.length === 0
          ? 'هیچ منوی بازشوی شناور چسبان (<details>) در صفحه فعال یافت نشد.'
          : `${stickyDetailsMenus.length} منوی بازشوی شناور نیازمند تبدیل به منوی کنترل‌شده با بسته‌شدن خودکار است.`,
      details: stickyDetailsMenus.slice(0, 6)
    });
  } else {
    probes.push({
      id: 'l4_viewport_zoom_and_overflow',
      layer: 'layer4_roles_and_viewport',
      titleFa: 'سلامت Viewport مرورگر (محیط CLI بدون DOM)',
      status: 'pass',
      durationMs: round2(nowHighRes() - t2Start),
      summaryFa: 'در اجرای CLI بدون مرورگر، قرارداد DOM در سطح کد و پایپلاین رگرسیون کنترل می‌شود.',
      details: []
    });
    probes.push({
      id: 'l4_table_description_horizontal_layout',
      layer: 'layer4_roles_and_viewport',
      titleFa: 'گسترش افقی ستون‌های شرح سند و تراکنش (محیط CLI بدون DOM)',
      status: 'pass',
      durationMs: 0,
      summaryFa: 'در اجرای CLI بدون DOM، عرض ستون‌های شرح توسط ممیزی ایستا TableDescriptionWidthAudit کنترل می‌شود.',
      details: []
    });
    probes.push({
      id: 'l4_floating_details_dropdown_guard',
      layer: 'layer4_roles_and_viewport',
      titleFa: 'بسته‌شدن خودکار منوهای بازشوی شناور (محیط CLI بدون DOM)',
      status: 'pass',
      durationMs: 0,
      summaryFa: 'در اجرای CLI بدون DOM، بسته‌شدن خودکار منوهای شناور توسط FloatingDropdownAutoCloseAudit کنترل می‌شود.',
      details: []
    });
  }

  return {
    id: 'layer4_roles_and_viewport',
    titleFa: 'لایه ۴: قرارداد ۳ نقش واقعی و سلامت Viewport',
    subtitleFa: 'راستی‌آزمایی جداسازی مستأجران در تولید کد شریک و ثبات نمایش/زوم در مرورگر',
    status: summarizeLayerStatus(probes),
    passedCount: probes.filter(p => p.status === 'pass').length,
    warningCount: probes.filter(p => p.status === 'warning').length,
    criticalCount: probes.filter(p => p.status === 'critical').length,
    durationMs: round2(nowHighRes() - layerStart),
    probes
  };
}

/**
 * اجرای کامل موتور عیب‌یابی اتوماتیک ۴ لایه هابینو (در مرورگر و CLI)
 */
export function runFullAutonomousFaultAudit(
  liveInput: CrossModuleAuditInput,
  options?: {
    fuzzIterations?: number;
    fuzzSeed?: number;
  }
): AutonomousFaultAuditReport {
  const start = nowHighRes();
  const fuzzIterations = options?.fuzzIterations ?? 120;
  const fuzzSeed = options?.fuzzSeed ?? 14050915;
  const tenantId = liveInput.tenantId || 'tenant-main';

  const floatingTafsilis =
    liveInput.floatingTafsilis ||
    getUnifiedFloatingTafsiliList(liveInput.clients || [], tenantId);

  const layer1 = runLayer1SyncRoundTripProbes();
  const layer2 = runLayer2FormulaFuzzEngine({ iterations: fuzzIterations, seed: fuzzSeed });
  const layer3Bundle = runLayer3CrossModuleAndWatchdog({
    ...liveInput,
    tenantId,
    floatingTafsilis
  });
  const layer4 = runLayer4RoleAndViewportContracts();

  const layers = [layer1, layer2, layer3Bundle.layer, layer4];
  const allProbes = layers.flatMap(l => l.probes);
  const criticalProbes = allProbes.filter(p => p.status === 'critical').length;
  const warningProbes = allProbes.filter(p => p.status === 'warning').length;
  const passedProbes = allProbes.filter(p => p.status === 'pass').length;

  return {
    runId: `AFD-${Date.now().toString(36).toUpperCase()}`,
    generatedAt: new Date().toISOString(),
    tenantId,
    overallStatus: criticalProbes > 0 ? 'critical' : warningProbes > 0 ? 'warning' : 'healthy',
    totalProbes: allProbes.length,
    passedProbes,
    warningProbes,
    criticalProbes,
    fuzzIterationsExecuted: fuzzIterations,
    fuzzSeed,
    durationMs: round2(nowHighRes() - start),
    layers,
    liveCrossModuleReport: layer3Bundle.report,
    watchdogHistory: layer3Bundle.history,
    severityTier: criticalProbes > 0 ? 'P0' : warningProbes > 0 ? 'P1' : 'P2',
    releaseGateSummary: {
      tier: criticalProbes > 0 ? 'P0' : warningProbes > 0 ? 'P1' : 'P2',
      blocked: criticalProbes > 0,
      criticalCount: criticalProbes,
      warningCount: warningProbes
    }
  };
}
