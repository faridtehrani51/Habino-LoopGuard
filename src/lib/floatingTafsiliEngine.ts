import { FloatingTafsiliAccount, TafsiliType, Client, AccountingEntry, BankAccount, Transaction, Check } from '../types';
import { CLIENT_CONTROL_ACCOUNT_CODES, getClientLedgerSummary } from './clientLedger';

export const LOCAL_STORAGE_TAFSILI_KEY = 'habino_floating_tafsili_accounts_v1';

/**
 * حساب‌های تفصیلی شناور پیش‌فرض (شرکا، مراکز هزینه و حساب‌های تنخواه)
 */
export const DEFAULT_FLOATING_TAFSILI: FloatingTafsiliAccount[] = [
  {
    id: 'tf-partner-farid',
    code: '4001',
    title: 'فرید تهرانی (مدیر ارشد و شریک)',
    type: 'partner',
    phone: '09121112233',
    nationalCode: '0012345678',
    notes: 'حساب جاری شریک اصلی و مدیریت عامل',
    isActive: true,
    created_at: new Date().toISOString()
  },
  {
    id: 'tf-cost-center-hq',
    code: '4002',
    title: 'دفتر مرکزی و مدیریت (مرکز هزینه)',
    type: 'cost_center',
    notes: 'تخصیص هزینه‌های عمومی، اداری و دپارتمان مرکزی',
    isActive: true,
    created_at: new Date().toISOString()
  },
  {
    id: 'tf-cost-center-tech',
    code: '4003',
    title: 'دپارتمان فنی، مهندسی و نرم‌افزار',
    type: 'cost_center',
    notes: 'هزینه‌ها و پروژه‌های تحقیق و توسعه و زیرساخت سرور',
    isActive: true,
    created_at: new Date().toISOString()
  },
  {
    id: 'tf-fund-central',
    code: '4004',
    title: 'تنخواه‌گردان مرکزی شعبه اصلی',
    type: 'bank_fund',
    notes: 'صندوق نقدی و پرداخت‌های جاری خرد',
    isActive: true,
    created_at: new Date().toISOString()
  }
];

export const TAFSILI_TYPE_LABELS: Record<TafsiliType, { label: string; badgeColor: string; iconBg: string }> = {
  client: { label: 'مشتری / کارفرما', badgeColor: 'text-blue-700 bg-blue-50 border-blue-200', iconBg: 'bg-blue-500' },
  supplier: { label: 'تأمین‌کننده / فروشنده', badgeColor: 'text-amber-700 bg-amber-50 border-amber-200', iconBg: 'bg-amber-500' },
  partner: { label: 'شریک / سهامدار', badgeColor: 'text-purple-700 bg-purple-50 border-purple-200', iconBg: 'bg-purple-500' },
  personnel: { label: 'پرسنل و کارمند', badgeColor: 'text-teal-700 bg-teal-50 border-teal-200', iconBg: 'bg-teal-500' },
  cost_center: { label: 'مرکز هزینه / پروژه', badgeColor: 'text-rose-700 bg-rose-50 border-rose-200', iconBg: 'bg-rose-500' },
  bank_fund: { label: 'بانک / صندوق / تنخواه', badgeColor: 'text-emerald-700 bg-emerald-50 border-emerald-200', iconBg: 'bg-emerald-500' },
  other: { label: 'متفرقه و سایر', badgeColor: 'text-slate-700 bg-slate-50 border-slate-200', iconBg: 'bg-slate-500' },
};

/**
 * دریافت لیست تفصیلی‌های شناور مستقل ذخیره‌شده
 */
const getActiveTenantId = (): string => {
  if (typeof localStorage === 'undefined') return 'tenant-main';
  const tenantId = localStorage.getItem('habino_active_tenant_id');
  return tenantId && tenantId !== 'all' ? tenantId : 'tenant-main';
};

export function getSavedFloatingTafsili(tenantId = getActiveTenantId()): FloatingTafsiliAccount[] {
  if (typeof localStorage === 'undefined') {
    return tenantId === 'tenant-main'
      ? DEFAULT_FLOATING_TAFSILI.map(account => ({ ...account, tenantId }))
      : [];
  }
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_TAFSILI_KEY);
    if (!raw) {
      localStorage.setItem(LOCAL_STORAGE_TAFSILI_KEY, JSON.stringify([]));
      return [];
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((account: FloatingTafsiliAccount) => account.tenantId === tenantId)
      : [];
  } catch (err) {
    console.error('Error reading floating tafsili accounts:', err);
    return [];
  }
}

/**
 * تولید خودکار لیست تجمیعی تفصیلی‌های شناور
 * (شامل تفصیلی‌های اختصاصی + تبدیل خودکار مشتریان/تأمین‌کنندگان به تفصیلی سطح ۴ با کد اختصاصی)
 */
const buildStableClientTafsiliCode = (clientId: string, usedCodes: Set<string>): string => {
  let hash = 0;
  for (let i = 0; i < clientId.length; i += 1) {
    hash = (hash * 31 + clientId.charCodeAt(i)) % 90000;
  }
  let candidate = 4100 + hash;
  while (usedCodes.has(String(candidate))) {
    candidate += 1;
  }
  usedCodes.add(String(candidate));
  return String(candidate);
};

const buildStableBankTafsiliCode = (bankId: string, usedCodes: Set<string>): string => {
  let hash = 0;
  for (let i = 0; i < bankId.length; i += 1) {
    hash = (hash * 31 + bankId.charCodeAt(i)) % 40000;
  }
  let candidate = 5100 + hash;
  while (usedCodes.has(String(candidate))) {
    candidate += 1;
  }
  usedCodes.add(String(candidate));
  return String(candidate);
};

export function getUnifiedFloatingTafsiliList(
  clients: Client[] = [],
  tenantId = getActiveTenantId(),
  bankAccounts: BankAccount[] = []
): FloatingTafsiliAccount[] {
  const saved = getSavedFloatingTafsili(tenantId);
  const result: FloatingTafsiliAccount[] = [...saved];
  const usedCodes = new Set(result.map(item => item.code));

  clients.filter(client => (client.tenantId || 'tenant-main') === tenantId).forEach(client => {
    // اگر قبلاً با شناسه clientId ثبت شده باشد، اضافه نشود
    const existingIndex = result.findIndex(t => t.entityId === client.id || t.id === `client-${client.id}`);
    if (existingIndex === -1) {
      const assignedCode = buildStableClientTafsiliCode(client.id, usedCodes);
      result.push({
        id: `client-${client.id}`,
        code: assignedCode,
        title: client.name || 'طرف‌حساب بدون نام',
        type: 'client',
        entityId: client.id,
        phone: client.phone,
        nationalCode: client.nationalCode,
        economicCode: client.economicCode,
        address: client.address,
        notes: client.notes,
        isActive: true,
        tenantId,
        created_at: client.created_at || new Date().toISOString()
      });
    }
  });

  bankAccounts.filter(bank => (bank.tenantId || 'tenant-main') === tenantId).forEach(bank => {
    const existingIndex = result.findIndex(t => t.entityId === bank.id || t.id === `bank-${bank.id}`);
    if (existingIndex === -1) {
      const assignedCode = buildStableBankTafsiliCode(bank.id, usedCodes);
      const bankTitle = bank.accountType === 'cash'
        ? `صندوق: ${bank.bankName}`
        : `بانک ${bank.bankName}${bank.accountNumber ? ` (${bank.accountNumber})` : ''}`;
      const details = [
        bank.holderName ? `دارنده حساب: ${bank.holderName}` : '',
        bank.accountNumber ? `شماره حساب: ${bank.accountNumber}` : '',
        bank.iban ? `شبا: ${bank.iban}` : ''
      ].filter(Boolean).join(' | ');
      result.push({
        id: `bank-${bank.id}`,
        code: assignedCode,
        title: bankTitle,
        type: 'bank_fund',
        entityId: bank.id,
        notes: details || undefined,
        isActive: true,
        tenantId,
        created_at: new Date().toISOString()
      });
    }
  });

  return result;
}

const readAllSavedFloatingTafsiliRaw = (): FloatingTafsiliAccount[] => {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_TAFSILI_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

export function clearSavedFloatingTafsiliForTenant(tenantId: string): void {
  if (typeof localStorage === 'undefined') return;
  try {
    if (!tenantId || tenantId === 'all') {
      localStorage.setItem(LOCAL_STORAGE_TAFSILI_KEY, JSON.stringify([]));
      return;
    }
    const remaining = readAllSavedFloatingTafsiliRaw().filter(
      account => account && account.tenantId && account.tenantId !== tenantId
    );
    localStorage.setItem(LOCAL_STORAGE_TAFSILI_KEY, JSON.stringify(remaining));
  } catch (err) {
    console.error('Error clearing floating tafsili accounts for tenant:', err);
  }
}

/**
 * ذخیره تفصیلی شناور جدید (مثلاً شریک، سهامدار، مرکز هزینه)
 */
export function saveFloatingTafsili(account: Omit<FloatingTafsiliAccount, 'id' | 'created_at'>): {
  success: boolean;
  message: string;
  account?: FloatingTafsiliAccount;
} {
  if (!account.code || !account.title || !account.type || !account.tenantId || account.tenantId === 'all') {
    return { success: false, message: 'کد تفصیلی، عنوان و نوع حساب الزامی است.' };
  }

  const allSaved = readAllSavedFloatingTafsiliRaw();
  const existing = allSaved.filter(t => t.tenantId === account.tenantId);
  if (existing.some(t => t.code === account.code)) {
    return { success: false, message: `کد تفصیلی ${account.code} قبلاً اختصاص داده شده است.` };
  }

  const newAccount: FloatingTafsiliAccount = {
    ...account,
    id: 'tf-' + Date.now().toString(36) + '-' + Math.random().toString(36).substring(2, 6),
    isActive: true,
    created_at: new Date().toISOString()
  };

  try {
    const updatedAll = [newAccount, ...allSaved];
    localStorage.setItem(LOCAL_STORAGE_TAFSILI_KEY, JSON.stringify(updatedAll));
    return {
      success: true,
      message: `حساب تفصیلی «${account.title}» با کد ${account.code} با موفقیت ایجاد شد.`,
      account: newAccount
    };
  } catch (err) {
    return { success: false, message: 'خطا در ذخیره‌سازی حساب تفصیلی.' };
  }
}

/**
 * تولید کد تفصیلی پیشنهادی جدید
 */
export function generateNextTafsiliCode(_type: TafsiliType, tenantId = getActiveTenantId()): string {
  const existing = getSavedFloatingTafsili(tenantId);
  const usedCodes = new Set(existing.map(account => String(account.code)));
  const numericCodes = existing.map(account => parseInt(account.code, 10)).filter(n => !isNaN(n) && n >= 4000);
  let nextCode = numericCodes.length === 0 ? 4010 : Math.max(...numericCodes) + 1;

  while (usedCodes.has(String(nextCode))) nextCode += 1;
  return String(nextCode);
}

export interface TafsiliMoeinTurnover {
  moeinCode: string;
  moeinTitle: string;
  debit: number;
  credit: number;
  balance: number; // مثبت = بدهکار، منفی = بستانکار
  nature: 'debit' | 'credit';
  entriesCount: number;
}

export interface FloatingTafsiliStatement {
  tafsili: FloatingTafsiliAccount;
  totalDebit: number;
  totalCredit: number;
  netBalance: number; // مثبت = بدهکار کل، منفی = بستانکار کل
  status: 'debtor' | 'creditor' | 'settled';
  moeinBreakdown: TafsiliMoeinTurnover[];
  entries: (AccountingEntry & { runningBalance: number })[];
}

/**
 * استخراج کاردکس و تراز تفصیلی شناور در تمامی معین‌ها
 */
export function calculateFloatingTafsiliStatement(
  tafsili: FloatingTafsiliAccount,
  entries: AccountingEntry[],
  transactions: Transaction[] = [],
  checks: Check[] = []
): FloatingTafsiliStatement {
  const scopedEntries = tafsili.tenantId && tafsili.tenantId !== 'all'
    ? entries.filter(e => !e.tenantId || e.tenantId === tafsili.tenantId)
    : entries;
  const isCommercialParty = (tafsili.type === 'client' || tafsili.type === 'supplier') && Boolean(tafsili.entityId);
  const isBankFundAccount = tafsili.type === 'bank_fund' && Boolean(tafsili.entityId);

  let matchedEntries: AccountingEntry[];
  if (isCommercialParty && tafsili.entityId) {
    // استفاده از موتور مرجع کاردکس اشخاص (Single Source of Truth) + آرتیکل‌های دستی دارای کد تفصیلی روی معین‌های کنترل
    const clientSummary = getClientLedgerSummary(scopedEntries, tafsili.entityId, tafsili.title, tafsili.tenantId);
    const seenIds = new Set(clientSummary.entries.map(e => e.id));
    const extraControlEntries = scopedEntries.filter(
      e =>
        !seenIds.has(e.id) &&
        e.tafsiliCode === tafsili.code &&
        CLIENT_CONTROL_ACCOUNT_CODES.has(e.accountCode)
    );
    matchedEntries = [...clientSummary.entries, ...extraControlEntries];
  } else if (isBankFundAccount && tafsili.entityId) {
    const bankId = tafsili.entityId;
    const tenantTxList = transactions.filter(
      tx => !tafsili.tenantId || tafsili.tenantId === 'all' || (tx.tenantId || 'tenant-main') === tafsili.tenantId
    );
    const tenantCheckList = checks.filter(
      chk => !tafsili.tenantId || tafsili.tenantId === 'all' || (chk.tenantId || 'tenant-main') === tafsili.tenantId
    );
    const txById = new Map(tenantTxList.map(tx => [tx.id, tx]));
    const checkIdsForBank = new Set(
      tenantCheckList
        .filter(chk => (chk.bankAccountId || chk.metadata?.bankAccountId) === bankId)
        .map(chk => chk.id)
    );
    const invoiceTxIdsForBank = new Set(
      tenantTxList
        .filter(tx => tx.cashAccountId === bankId && Boolean(tx.relatedInvoiceId))
        .map(tx => tx.relatedInvoiceId as string)
    );

    matchedEntries = scopedEntries.filter(e => {
      if (e.tafsiliCode && (e.tafsiliCode === tafsili.code || e.tafsiliCode === bankId)) return true;
      if (e.referenceId === tafsili.id) return true;
      if (e.documentNumber?.startsWith('DOC-OPN-BNK-') && e.referenceId === bankId && e.accountCode?.startsWith('101')) {
        return true;
      }
      if (!e.accountCode?.startsWith('101')) return false;

      if (e.referenceId && checkIdsForBank.has(e.referenceId) && (
        e.documentNumber?.startsWith('DOC-CHK-CLR-') ||
        e.documentNumber?.startsWith('DOC-CHK-RETURN-CLR-')
      )) {
        return true;
      }

      if (e.documentNumber?.startsWith('DOC-INV-') && e.referenceId && invoiceTxIdsForBank.has(e.referenceId)) {
        return true;
      }

      const linkedTx =
        (e.referenceId ? txById.get(e.referenceId) : undefined) ||
        tenantTxList.find(tx => e.documentNumber === `DOC-TX-${tx.id.slice(0, 8)}`);

      if (!linkedTx) return false;

      if (linkedTx.type === 'transfer') {
        const isSource = linkedTx.cashAccountId === bankId;
        const isDestination = linkedTx.destinationAccountId === bankId;
        if (isSource && isDestination) return true;
        if (isSource) return Number(e.credit) > 0;
        if (isDestination) return Number(e.debit) > 0;
        return false;
      }

      return linkedTx.cashAccountId === bankId;
    });
  } else {
    // برای شرکا، مراکز هزینه، صندوق‌ها و تنخواه فقط بر اساس کد تفصیلی واقعی یا referenceId (بدون آلودگی با clientId فاکتورها)
    matchedEntries = scopedEntries.filter(e => {
      if (e.tafsiliCode && e.tafsiliCode === tafsili.code) return true;
      if (e.referenceId === tafsili.id) return true;
      return false;
    });
  }

  // مرتب‌سازی: اسناد افتتاحیه در ابتدا و سپس بر اساس تاریخ و زمان ثبت
  matchedEntries.sort((a, b) => {
    const aOpen = a.documentNumber?.startsWith('DOC-OPN') ? 0 : 1;
    const bOpen = b.documentNumber?.startsWith('DOC-OPN') ? 0 : 1;
    if (aOpen !== bOpen) return aOpen - bOpen;
    return (a.date || '').localeCompare(b.date || '');
  });

  let running = 0;
  const entriesWithRunning: (AccountingEntry & { runningBalance: number })[] = [];
  const moeinMap: Record<string, { moeinCode: string; moeinTitle: string; debit: number; credit: number; count: number }> = {};

  let totalDebit = 0;
  let totalCredit = 0;

  matchedEntries.forEach(entry => {
    const debit = Number(entry.debit) || 0;
    const credit = Number(entry.credit) || 0;
    totalDebit += debit;
    totalCredit += credit;

    running += (debit - credit);
    entriesWithRunning.push({
      ...entry,
      runningBalance: running
    });

    const mCode = entry.accountCode || '99999';
    const mTitle = entry.accountTitle || 'معین متفرقه';

    if (!moeinMap[mCode]) {
      moeinMap[mCode] = {
        moeinCode: mCode,
        moeinTitle: mTitle,
        debit: 0,
        credit: 0,
        count: 0
      };
    }
    moeinMap[mCode].debit += debit;
    moeinMap[mCode].credit += credit;
    moeinMap[mCode].count += 1;
  });

  const moeinBreakdown: TafsiliMoeinTurnover[] = Object.values(moeinMap).map(m => {
    const bal = m.debit - m.credit;
    return {
      moeinCode: m.moeinCode,
      moeinTitle: m.moeinTitle,
      debit: m.debit,
      credit: m.credit,
      balance: bal,
      nature: bal >= 0 ? 'debit' : 'credit',
      entriesCount: m.count
    };
  });

  const netBalance = totalDebit - totalCredit;
  let status: 'debtor' | 'creditor' | 'settled' = 'settled';
  if (netBalance > 0) status = 'debtor';
  else if (netBalance < 0) status = 'creditor';

  return {
    tafsili,
    totalDebit,
    totalCredit,
    netBalance,
    status,
    moeinBreakdown,
    entries: entriesWithRunning
  };
}
