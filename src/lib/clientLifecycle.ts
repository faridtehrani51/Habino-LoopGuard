import type { AccountingEntry, Check, Client, Installment, Invoice, Transaction } from '../types';
import { isClientOpeningEntry } from './clientLedger';

const DELETED_CLIENTS_KEY_PREFIX = 'habino_deleted_clients_';

const PERSIAN_DIGIT_MAP: Record<string, string> = {
  '۰': '0',
  '۱': '1',
  '۲': '2',
  '۳': '3',
  '۴': '4',
  '۵': '5',
  '۶': '6',
  '۷': '7',
  '۸': '8',
  '۹': '9',
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9'
};
export const normalizeDigitsToAscii = (value?: unknown): string => {
  if (typeof value !== 'string' && typeof value !== 'number') return '';
  return String(value).replace(/[۰-۹٠-٩]/g, ch => PERSIAN_DIGIT_MAP[ch] ?? ch);
};

export const normalizeClientPhone = (phone?: unknown): string => {
  const digitsAndPlus = normalizeDigitsToAscii(phone).replace(/[^\d+]/g, '');
  if (!digitsAndPlus) return '';

  let digits = digitsAndPlus.startsWith('+') ? digitsAndPlus.slice(1) : digitsAndPlus;
  if (digits.startsWith('0098')) {
    digits = digits.slice(4);
  } else if (digits.startsWith('98') && digits.length >= 12) {
    digits = digits.slice(2);
  }

  if (digits.length === 10 && digits.startsWith('9')) {
    digits = `0${digits}`;
  }
  return digits;
};

export const normalizeClientCode = (code?: unknown): string => {
  return normalizeDigitsToAscii(code)
    .replace(/[\s\-_./\\]+/g, '')
    .trim()
    .toUpperCase();
};

export const normalizeClientName = (name?: unknown): string => {
  if (typeof name !== 'string') return '';
  return normalizeDigitsToAscii(name)
    .normalize('NFKC')
    .replace(/[يىئ]/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[أإآ]/g, 'ا')
    .replace(/\u200c/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
};

export const isClientArchived = (
  client?: Pick<Client, 'isActive' | 'is_deleted' | 'status' | 'metadata'> | null
): boolean => {
  if (!client) return false;
  return Boolean(
    client.isActive === false ||
      client.is_deleted === true ||
      client.status === 'inactive' ||
      client.metadata?.isActive === false ||
      client.metadata?.habino_is_active === false ||
      client.metadata?.habino_status === 'inactive' ||
      client.metadata?.status === 'inactive'
  );
};

export const getClientTenantScope = (client?: { tenantId?: string; tenant_id?: string } | null): string =>
  client?.tenantId || client?.tenant_id || 'tenant-main';

export interface DuplicateClientHardMatch {
  field: 'nationalCode' | 'economicCode' | 'phone';
  label: string;
  normalizedValue: string;
  client: Client;
}

export interface DuplicateClientMatchResult {
  hardMatches: DuplicateClientHardMatch[];
  nameMatches: Client[];
}

export const findDuplicateClientContact = (
  clients: Client[],
  candidate: {
    name?: string;
    phone?: string;
    nationalCode?: string;
    economicCode?: string;
  },
  tenantId: string = 'tenant-main',
  excludeClientId?: string
): DuplicateClientMatchResult => {
  const normNational = normalizeClientCode(candidate.nationalCode);
  const normEconomic = normalizeClientCode(candidate.economicCode);
  const normPhone = normalizeClientPhone(candidate.phone);
  const normName = normalizeClientName(candidate.name);

  const hardMatches: DuplicateClientHardMatch[] = [];
  const nameMatches: Client[] = [];

  for (const existing of clients || []) {
    if (!existing || existing.id === excludeClientId) continue;
    const existingTenant = getClientTenantScope(existing);
    if (tenantId && tenantId !== 'all' && existingTenant !== tenantId) continue;

    if (normNational && normalizeClientCode(existing.nationalCode) === normNational) {
      hardMatches.push({
        field: 'nationalCode',
        label: 'کد ملی / شناسه ملی',
        normalizedValue: normNational,
        client: existing
      });
      continue;
    }

    if (normEconomic && normalizeClientCode(existing.economicCode) === normEconomic) {
      hardMatches.push({
        field: 'economicCode',
        label: 'کد اقتصادی',
        normalizedValue: normEconomic,
        client: existing
      });
      continue;
    }

    if (normPhone && normalizeClientPhone(existing.phone) === normPhone) {
      hardMatches.push({
        field: 'phone',
        label: 'شماره تماس',
        normalizedValue: normPhone,
        client: existing
      });
      continue;
    }

    if (normName && normalizeClientName(existing.name) === normName) {
      nameMatches.push(existing);
    }
  }

  return { hardMatches, nameMatches };
};

export const assertNoDuplicateClientCodes = (
  clients: Client[],
  candidate: {
    name?: string;
    phone?: string;
    nationalCode?: string;
    economicCode?: string;
  },
  tenantId: string = 'tenant-main',
  excludeClientId?: string
): DuplicateClientMatchResult => {
  const match = findDuplicateClientContact(clients, candidate, tenantId, excludeClientId);
  if (match.hardMatches.length > 0) {
    const first = match.hardMatches[0];
    const archivedNote = isClientArchived(first.client) ? ' (بایگانی‌شده)' : '';
    throw new Error(
      `طرف‌حساب تکراری: ${first.label} واردشده قبلاً برای «${first.client.name}»${archivedNote} ثبت شده است. لطفاً از پروفایل موجود استفاده کنید یا در صورت غیرفعال‌بودن، آن را بازیابی نمایید.`
    );
  }
  return match;
};

export interface ClientDeletionEligibility {
  exists: boolean;
  canHardDelete: boolean;
  recommendedAction: 'delete' | 'archive';
  hasDependencies: boolean;
  hasOpeningBalance: boolean;
  openingPeriodCompleted: boolean;
  activeInvoicesCount: number;
  deletedInvoicesCount: number;
  checksCount: number;
  transactionsCount: number;
  installmentsCount: number;
  nonOpeningEntriesCount: number;
  openingEntriesCount: number;
  reason?: string;
}

export interface ClientLifecycleStateInput {
  clients: Client[];
  invoices: Invoice[];
  checks: Check[];
  transactions: Transaction[];
  installments: Installment[];
  accountingEntries: AccountingEntry[];
}

export const evaluateClientDeletionEligibility = (
  state: ClientLifecycleStateInput,
  clientId: string,
  options?: { openingPeriodStatus?: 'in_progress' | 'completed'; tenantId?: string }
): ClientDeletionEligibility => {
  const targetClient = (state.clients || []).find(c => c.id === clientId);
  if (!targetClient) {
    return {
      exists: false,
      canHardDelete: false,
      recommendedAction: 'archive',
      hasDependencies: false,
      hasOpeningBalance: false,
      openingPeriodCompleted: options?.openingPeriodStatus === 'completed',
      activeInvoicesCount: 0,
      deletedInvoicesCount: 0,
      checksCount: 0,
      transactionsCount: 0,
      installmentsCount: 0,
      nonOpeningEntriesCount: 0,
      openingEntriesCount: 0,
      reason: 'طرف‌حساب موردنظر یافت نشد.'
    };
  }

  const clientTenant = options?.tenantId || getClientTenantScope(targetClient);
  const sameTenant = (row?: { tenantId?: string; tenant_id?: string } | null): boolean => {
    const rowTenant = row?.tenantId || row?.tenant_id;
    return !rowTenant || !clientTenant || clientTenant === 'all' || rowTenant === clientTenant;
  };

  const clientInvoices = (state.invoices || []).filter(
    inv => sameTenant(inv as any) && (inv.clientId === clientId || (inv as any).client_id === clientId)
  );
  const activeInvoicesCount = clientInvoices.filter(inv => !inv.is_deleted).length;
  const deletedInvoicesCount = clientInvoices.filter(inv => Boolean(inv.is_deleted)).length;
  const clientInvoiceIds = new Set(clientInvoices.map(inv => inv.id));

  const checksCount = (state.checks || []).filter(
    chk => sameTenant(chk as any) && (chk.clientId === clientId || (chk as any).client_id === clientId)
  ).length;

  const transactionsCount = (state.transactions || []).filter(
    tx => sameTenant(tx as any) && (tx.clientId === clientId || (tx as any).client_id === clientId)
  ).length;

  const installmentsCount = (state.installments || []).filter(ins => {
    if (!sameTenant(ins as any)) return false;
    const rawIns = ins as any;
    return (
      rawIns.clientId === clientId ||
      rawIns.client_id === clientId ||
      (ins.invoiceId ? clientInvoiceIds.has(ins.invoiceId) : false)
    );
  }).length;

  const clientEntries = (state.accountingEntries || []).filter(e => {
    if (!sameTenant(e as any)) return false;
    return (
      e.clientId === clientId ||
      e.referenceId === clientId ||
      isClientOpeningEntry(e, clientId, targetClient.name)
    );
  });

  const openingEntriesCount = clientEntries.filter(e => isClientOpeningEntry(e, clientId, targetClient.name)).length;
  const nonOpeningEntriesCount = clientEntries.filter(e => !isClientOpeningEntry(e, clientId, targetClient.name)).length;

  const hasOpeningBalance =
    Math.abs(Number(targetClient.balance || 0)) > 0 ||
    Math.abs(Number(targetClient.metadata?.openingSource?.amount || 0)) > 0 ||
    openingEntriesCount > 0;

  const openingPeriodCompleted = options?.openingPeriodStatus === 'completed';

  const hasDependencies =
    activeInvoicesCount > 0 ||
    deletedInvoicesCount > 0 ||
    checksCount > 0 ||
    transactionsCount > 0 ||
    installmentsCount > 0 ||
    nonOpeningEntriesCount > 0;

  if (hasDependencies) {
    const parts: string[] = [];
    if (activeInvoicesCount > 0) parts.push(`${activeInvoicesCount} فاکتور`);
    if (deletedInvoicesCount > 0) parts.push(`${deletedInvoicesCount} فاکتور ابطال/حذف‌نرم`);
    if (checksCount > 0) parts.push(`${checksCount} چک`);
    if (transactionsCount > 0) parts.push(`${transactionsCount} تراکنش مالی`);
    if (installmentsCount > 0) parts.push(`${installmentsCount} قسط`);
    if (nonOpeningEntriesCount > 0) parts.push(`${nonOpeningEntriesCount} آرتیکل دفتر کل`);

    return {
      exists: true,
      canHardDelete: false,
      recommendedAction: 'archive',
      hasDependencies: true,
      hasOpeningBalance,
      openingPeriodCompleted,
      activeInvoicesCount,
      deletedInvoicesCount,
      checksCount,
      transactionsCount,
      installmentsCount,
      nonOpeningEntriesCount,
      openingEntriesCount,
      reason: `حذف فیزیکی این طرف‌حساب به دلیل داشتن سابقه مالی (${parts.join('، ')}) مجاز نیست؛ برای حفظ تراز دفتر کل و سابقه حسابرسی، طرف‌حساب را «بایگانی / غیرفعال» کنید.`
    };
  }

  if (openingPeriodCompleted && hasOpeningBalance) {
    return {
      exists: true,
      canHardDelete: false,
      recommendedAction: 'archive',
      hasDependencies: false,
      hasOpeningBalance: true,
      openingPeriodCompleted: true,
      activeInvoicesCount: 0,
      deletedInvoicesCount: 0,
      checksCount: 0,
      transactionsCount: 0,
      installmentsCount: 0,
      nonOpeningEntriesCount: 0,
      openingEntriesCount,
      reason: 'پس از بستن دوره افتتاحیه، حذف طرف‌حساب دارای مانده اول دوره مجاز نیست؛ برای بستن حساب از سند اصلاحی استفاده کنید یا طرف‌حساب را بایگانی نمایید.'
    };
  }

  return {
    exists: true,
    canHardDelete: true,
    recommendedAction: 'delete',
    hasDependencies: false,
    hasOpeningBalance,
    openingPeriodCompleted,
    activeInvoicesCount: 0,
    deletedInvoicesCount: 0,
    checksCount: 0,
    transactionsCount: 0,
    installmentsCount: 0,
    nonOpeningEntriesCount: 0,
    openingEntriesCount
  };
};

const isClientUuidString = (val?: string | null): boolean =>
  typeof val === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val.trim());

export const ensureDeterministicClientUuid = (id: string): string => {
  if (isClientUuidString(id)) return id.trim();
  const input = `client:${id}`;
  let hash1 = 0x811c9dc5;
  let hash2 = 0x55555555;
  for (let i = 0; i < input.length; i++) {
    hash1 ^= input.charCodeAt(i);
    hash1 = (hash1 * 0x01000193) >>> 0;
    hash2 = (hash2 ^ input.charCodeAt(i)) >>> 0;
    hash2 = ((hash2 << 5) | (hash2 >>> 27)) >>> 0;
  }
  const p1 = (hash1 >>> 0).toString(16).padStart(8, '0');
  const p2 = ((hash2 & 0xffff) >>> 0).toString(16).padStart(4, '0');
  const p3 = '4' + (((hash2 >>> 16) & 0x0fff) >>> 0).toString(16).padStart(3, '0');
  const p4 = '8' + (((hash1 >>> 16) & 0x0fff) >>> 0).toString(16).padStart(3, '0');
  const p5 = ((hash1 ^ hash2) >>> 0).toString(16).padStart(8, '0') + (((hash1 & 0xffff) ^ (hash2 & 0xffff)) >>> 0).toString(16).padStart(4, '0');
  return `${p1}-${p2}-${p3}-${p4}-${p5}`;
};

const getDeletedClientsStorageKey = (tenantId: string): string =>
  `${DELETED_CLIENTS_KEY_PREFIX}${tenantId || 'tenant-main'}`;

export const getPendingDeletedClientIds = (tenantId: string = 'tenant-main'): Set<string> => {
  const result = new Set<string>();
  if (typeof localStorage === 'undefined') return result;

  const collectFromKey = (key: string) => {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (typeof item === 'string' && item.trim()) {
            result.add(item.trim());
            result.add(ensureDeterministicClientUuid(item.trim()));
          }
        }
      }
    } catch {
      // ignore corrupted tombstone entries
    }
  };

  if (tenantId === 'all') {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith(DELETED_CLIENTS_KEY_PREFIX)) {
        collectFromKey(key);
      }
    }
    return result;
  }

  collectFromKey(getDeletedClientsStorageKey(tenantId));
  return result;
};

export const markClientDeletedPending = (clientId: string, tenantId: string = 'tenant-main'): void => {
  if (typeof localStorage === 'undefined' || !clientId || !clientId.trim()) return;
  const trimmed = clientId.trim();
  const key = getDeletedClientsStorageKey(tenantId);
  try {
    const existing = getPendingDeletedClientIds(tenantId);
    existing.add(trimmed);
    existing.add(ensureDeterministicClientUuid(trimmed));
    localStorage.setItem(key, JSON.stringify(Array.from(existing)));
  } catch {
    // ignore storage quota errors
  }
};

export const clearClientDeletedPending = (clientId: string, tenantId: string = 'tenant-main'): void => {
  if (typeof localStorage === 'undefined' || !clientId || !clientId.trim()) return;
  const trimmed = clientId.trim();
  const uuidVariant = ensureDeterministicClientUuid(trimmed);
  const key = getDeletedClientsStorageKey(tenantId);
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return;
    const filtered = parsed.filter(id => id !== trimmed && id !== uuidVariant);
    if (filtered.length === 0) {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, JSON.stringify(filtered));
    }
  } catch {
    // ignore
  }
};

export const isClientRecordTombstoned = (
  client: Pick<Client, 'id' | 'tenantId' | 'metadata'> | { id?: string; tenantId?: string; tenant_id?: string; metadata?: Record<string, any> } | null | undefined,
  deletedIds?: Set<string>,
  tenantId?: string
): boolean => {
  if (!client) return false;
  const resolvedTenant = tenantId || (client as any).tenantId || (client as any).tenant_id || 'tenant-main';
  const effectiveDeletedIds = deletedIds ?? getPendingDeletedClientIds(resolvedTenant);
  if (effectiveDeletedIds.size === 0) return false;

  const candidateIds = [
    typeof client.id === 'string' ? client.id.trim() : '',
    typeof client.metadata?.originalId === 'string' ? client.metadata.originalId.trim() : ''
  ].filter(Boolean);

  return candidateIds.some(
    candidateId =>
      effectiveDeletedIds.has(candidateId) ||
      effectiveDeletedIds.has(ensureDeterministicClientUuid(candidateId))
  );
};

export const filterTombstonedClients = <
  T extends { id?: string; tenantId?: string; tenant_id?: string; metadata?: Record<string, any> }
>(
  clients: T[],
  tenantId: string = 'tenant-main'
): T[] => {
  if (!Array.isArray(clients) || clients.length === 0) return clients;
  const cacheByTenant = new Map<string, Set<string>>();
  const getDeletedForTenant = (tId: string) => {
    const key = tId || 'tenant-main';
    let existing = cacheByTenant.get(key);
    if (!existing) {
      existing = getPendingDeletedClientIds(key);
      cacheByTenant.set(key, existing);
    }
    return existing;
  };

  return clients.filter(client => {
    const rowTenant = tenantId === 'all'
      ? (client.tenantId || client.tenant_id || 'tenant-main')
      : (client.tenantId || client.tenant_id || tenantId || 'tenant-main');
    const deletedSet = getDeletedForTenant(rowTenant);
    return !isClientRecordTombstoned(client, deletedSet, rowTenant);
  });
};
