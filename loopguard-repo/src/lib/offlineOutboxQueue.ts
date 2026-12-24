/**
 * HABINO ACCOUNTING - OFFLINE OUTBOX SYNC QUEUE
 * Architectural Pattern: Reliable Outbox Pattern for Multi-Tenant Financial Systems
 *
 * Guarantees zero data loss during network disruptions, VPN/proxy timeouts,
 * or cloud database connection drops. All signatures, financial entries, and
 * offline events are persisted locally first and reliably synced with Supabase.
 */

import { indexedDbEngine } from './indexedDbEngine';
import { habinoFinancialAuditLogger } from './errorLogger';
import { recordSystemAuditEvent } from './systemAuditService';
import { getSupabaseClient, getSupabaseConfig } from './supabase';
import { getFreshSupabaseAccessToken, isLocalSupabaseBridgeAllowed } from './supabaseAuth';
import { orderOutboxItemsForSync } from './offlineOutboxOrdering';
import {
  ensureDeterministicClientUuid,
  getPendingDeletedClientIds,
  normalizeClientName,
  normalizeClientPhone
} from './clientLifecycle';

export interface OutboxItem<T = any> {
  id: string;
  type: 'signature' | 'invoice' | 'transaction' | 'client' | 'client_delete' | 'check' | 'entries' | 'entries_delete' | 'installment' | 'loanContract' | 'bankAccount' | 'equityProfile' | 'equityOwnership' | 'equityEvent' | 'fixedAsset' | 'inventory' | 'warehouse' | 'warehouseOperation' | 'inventoryStructure';
  tenantId: string;
  payload: T;
  createdAt: number;
  status: 'pending' | 'syncing' | 'synced' | 'failed';
  attempts: number;
  maxAttempts: number;
  lastAttemptAt?: number;
  errorMessage?: string;
  version?: number;
}

const getOutboxClientIds = (item: OutboxItem): string[] => {
  if (item.type === 'client') {
    const ids = [
      typeof item.payload?.id === 'string' ? item.payload.id.trim() : '',
      typeof item.payload?.metadata?.originalId === 'string' ? item.payload.metadata.originalId.trim() : ''
    ].filter(Boolean);
    return Array.from(new Set(ids));
  }
  if (item.type === 'client_delete') {
    const rawId = typeof item.payload === 'string' ? item.payload : item.payload?.clientId || item.payload?.id;
    const origId = typeof item.payload === 'object' ? item.payload?.originalId : undefined;
    return Array.from(
      new Set([rawId, origId].filter((v): v is string => typeof v === 'string' && v.trim().length > 0).map(v => v.trim()))
    );
  }
  return [];
};

const getOutboxClientId = (item: OutboxItem): string | null => {
  const ids = getOutboxClientIds(item);
  return ids.length > 0 ? ids[ids.length - 1] : null;
};

export const isSameClientOutboxTarget = (itemClientId: unknown, targetClientId: unknown): boolean => {
  const itemId = typeof itemClientId === 'string' ? itemClientId.trim() : '';
  const targetId = typeof targetClientId === 'string' ? targetClientId.trim() : '';
  if (!itemId || !targetId) return false;
  if (itemId === targetId) return true;
  return ensureDeterministicClientUuid(itemId) === ensureDeterministicClientUuid(targetId);
};

export const retainLatestClientOutboxItems = (items: OutboxItem[]): OutboxItem[] => {
  const latestByClient = new Map<string, OutboxItem>();
  const deletedClientsLatestAt = new Map<string, number>();
  const latestByIdentitySignature = new Map<string, OutboxItem>();
  const clientKey = (tenantId: string, clientId: string) =>
    `${tenantId || 'tenant-main'}:${ensureDeterministicClientUuid(clientId)}`;
  const identitySignature = (item: OutboxItem): string | null => {
    if (item.type !== 'client' || !item.payload || typeof item.payload !== 'object') return null;
    const normName = normalizeClientName(item.payload.name);
    const normPhone = normalizeClientPhone(item.payload.phone);
    if (!normName || !normPhone) return null;
    return `${item.tenantId || 'tenant-main'}:${normName}:${normPhone}`;
  };

  for (const item of items) {
    const clientIds = getOutboxClientIds(item);
    if (clientIds.length === 0) continue;

    // Use originalId if present so raw & deterministic UUID entries collapse to the same key
    const canonicalClientId = clientIds[clientIds.length - 1];
    const keys = Array.from(new Set(clientIds.map(id => clientKey(item.tenantId, id))));
    if (item.type === 'client_delete') {
      for (const key of keys) {
        const prevDelAt = deletedClientsLatestAt.get(key) ?? -1;
        if (item.createdAt > prevDelAt) deletedClientsLatestAt.set(key, item.createdAt);
      }
    }

    const primaryKey = clientKey(item.tenantId, canonicalClientId);
    const current = latestByClient.get(primaryKey);
    if (!current || item.createdAt >= current.createdAt) {
      for (const key of keys) {
        latestByClient.set(key, item);
      }
    }

    const sig = identitySignature(item);
    if (sig) {
      const existingSigItem = latestByIdentitySignature.get(sig);
      if (!existingSigItem || item.createdAt >= existingSigItem.createdAt) {
        latestByIdentitySignature.set(sig, item);
      }
    }
  }

  return items.filter(item => {
    const clientIds = getOutboxClientIds(item);
    if (clientIds.length === 0) return true;
    const keys = clientIds.map(id => clientKey(item.tenantId, id));
    if (item.type === 'client') {
      const hasSupersedingDelete = keys.some(key => {
        const deletedAt = deletedClientsLatestAt.get(key);
        return deletedAt !== undefined && deletedAt >= item.createdAt;
      });
      if (hasSupersedingDelete) return false;

      const sig = identitySignature(item);
      if (sig && latestByIdentitySignature.get(sig) !== item) {
        return false;
      }
    }
    return keys.some(key => latestByClient.get(key) === item);
  });
};

const STORAGE_KEY = 'habino_offline_outbox_queue_v1';
const MAX_DEFAULT_ATTEMPTS = 5;

export const isNonRetriableSchemaError = (errorOrMessage: unknown): boolean => {
  const code = typeof errorOrMessage === 'object' && errorOrMessage !== null
    ? String((errorOrMessage as { code?: unknown }).code || '').toUpperCase()
    : '';
  const msg = typeof errorOrMessage === 'string'
    ? errorOrMessage
    : errorOrMessage instanceof Error
      ? errorOrMessage.message
      : typeof errorOrMessage === 'object' && errorOrMessage !== null
        ? String((errorOrMessage as { message?: unknown }).message || '')
        : String(errorOrMessage || '');
  const normalized = msg.toLowerCase();

  if (code === '42703' || code === '42804' || code === '23502' || code === '42P01' || code === '42883' || code === 'PGRST204' || code === 'PGRST202') {
    return true;
  }

  return (
    normalized.includes('missing_installment_sync_migration') ||
    /column\s+"?[^"\n]+"?\s+(?:of relation\s+"?[^"\n]+"?\s+)?does not exist/i.test(msg) ||
    /column\s+"?[^"\n]+"?\s+is of type\s+[^\n]+\s+but expression is of type/i.test(msg) ||
    /null value in column\s+"?[^"\n]+"?\s+of relation\s+"?[^"\n]+"?\s+violates not-null constraint/i.test(msg) ||
    /relation\s+"?[^"\n]+"?\s+does not exist/i.test(msg) ||
    /function\s+[^\s(]+(?:\([^)]*\))?\s+does not exist/i.test(msg) ||
    normalized.includes('could not find the function') ||
    /could not find the '[^']+' column/i.test(msg) ||
    /\b42703\b|\b42804\b|\b23502\b|\b42p01\b|\b42883\b|\bpgrst204\b|\bpgrst202\b/i.test(normalized)
  );
};

/**
 * خطاهای منطق-layer دائمی که هرگز با تلاش مجدد رفع نمی‌شوند
 * (LEDGER_UNBALANCED، RULE_1_MANDATORY_CONTACT_VIOLATION، TENANT_MISMATCH و...)
 */
export const isPermanentLogicError = (errorOrMessage: unknown): boolean => {
  const msg = typeof errorOrMessage === 'string'
    ? errorOrMessage
    : errorOrMessage instanceof Error
      ? errorOrMessage.message
      : typeof errorOrMessage === 'object' && errorOrMessage !== null
        ? String((errorOrMessage as { message?: unknown }).message || '')
        : String(errorOrMessage || '');
  const normalized = msg.toUpperCase();

  const permanentCodes = [
    'LEDGER_UNBALANCED',
    'RULE_1_MANDATORY_CONTACT_VIOLATION',
    'TENANT_MISMATCH',
    'TENANT_OWNERSHIP_VIOLATION',
    'CLIENT_TENANT_MISMATCH',
    'LEDGER_ENTRIES_REQUIRED',
    'MISSING_ACCOUNT_CODE',
    'INVALID_LEDGER_AMOUNT',
    'INVALID_LEDGER_LINE',
    'INVALID_AMOUNT',
    'INVALID_INVOICE',
    'INVALID_TENANT',
    'UNSUPPORTED_INVOICE_TYPE',
    'MISSING_LOCAL_LEDGER'
  ];

  return permanentCodes.some(code => normalized.includes(code));
};

export const isAuthDeferredSyncError = (errorOrMessage: unknown): boolean => {
  const msg = typeof errorOrMessage === 'string'
    ? errorOrMessage
    : errorOrMessage instanceof Error
      ? errorOrMessage.message
      : typeof errorOrMessage === 'object' && errorOrMessage !== null
        ? String((errorOrMessage as { message?: unknown }).message || '')
        : String(errorOrMessage || '');
  const normalized = msg.toLowerCase();
  return (
    msg.includes('نشست احراز هویت‌شده Supabase لازم است') ||
    msg.includes('برای همگام‌سازی ابری نشست معتبر لازم است') ||
    msg.includes('برای ارسال فاکتور، نشست احراز هویت‌شده Supabase لازم است') ||
    msg.includes('نیازمند ورود مجدد برای همگام‌سازی ابری') ||
    msg.includes('نشست احراز هویت Supabase تمدید نشد') ||
    msg.includes('نشست احراز‌شده Supabase وجود ندارد') ||
    msg.includes('UNAUTHENTICATED') ||
    msg.includes('AUTH_TENANT_MISSING') ||
    msg.includes('42501') ||
    normalized.includes('row-level security policy') ||
    msg.includes('نیاز به ورود مجدد با حساب کاربری معتبر') ||
    msg.includes('مایگریشن دسترسی RLS')
  );
};

export const formatRlsSyncErrorMessage = (rawMessage: string): string => {
  const tableName = rawMessage.match(/\btable\s+["']?([a-z0-9_.]+)["']?/i)?.[1]?.split('.').pop();
  const tableLabels: Record<string, string> = {
    clients: 'طرف‌های حساب',
    equity_company_profiles: 'پروفایل سهامداری',
    equity_ownership_positions: 'سهم مالکیت',
    equity_events: 'رویداد سهام',
    invoices: 'فاکتورها',
    accounting_entries: 'دفتر کل'
  };
  const tableContext = tableName
    ? `جدول ${tableLabels[tableName] || 'مرتبط'} (${tableName})`
    : 'جدول مربوط';

  return `دسترسی ابری برای ${tableContext} با سیاست RLS رد شد (42501). نشست احراز‌شده و مستأجر فعال را بررسی کنید؛ اگر نشست معتبر است، مایگریشن دسترسی RLS همین جدول باید اجرا شده باشد.`;
};

export const formatSchemaSyncErrorMessage = (rawMessage: string): string => {
  const clean = String(rawMessage || '').trim();
  if (!clean) {
    return 'خطای ساختار پایگاه‌داده (نیازمند اجرای مایگریشن Supabase)';
  }
  if (clean.includes('نیازمند اجرای مایگریشن')) {
    return clean;
  }
  return `خطای ساختار پایگاه‌داده (نیازمند اجرای مایگریشن Supabase): ${clean}`;
};

type QueueListener = (items: OutboxItem[]) => void;

class OfflineOutboxQueue {
  private items: OutboxItem[] = [];
  private listeners: Set<QueueListener> = new Set();
  private isFlushing = false;
  private isReadOnlySupportMode = false;
  private hasHydratedIndexedDb = false;
  private autoSyncTimer: any = null;
  private pendingEnqueueFlushTimer: ReturnType<typeof setTimeout> | null = null;
  private beforeTenantFlush: ((tenantId: string) => Promise<boolean>) | null = null;
  private beforeTenantFlushBlockReasons: Map<string, string> = new Map();

  constructor() {
    this.loadFromStorage();
    this.initNetworkListeners();
    this.hydrateFromIndexedDb();
  }

  public setReadOnlySupportMode(active: boolean): void {
    this.isReadOnlySupportMode = active;
  }

  public getReadOnlySupportMode(): boolean {
    return this.isReadOnlySupportMode;
  }

  public setBeforeTenantFlush(handler: ((tenantId: string) => Promise<boolean>) | null): void {
    this.beforeTenantFlush = handler;
  }

  public setBeforeTenantFlushBlockReason(tenantId: string, reason?: string): void {
    const key = tenantId || 'tenant-main';
    if (reason && reason.trim()) {
      this.beforeTenantFlushBlockReasons.set(key, reason.trim());
    } else {
      this.beforeTenantFlushBlockReasons.delete(key);
    }
  }

  public getBeforeTenantFlushBlockReason(tenantId: string): string | undefined {
    return this.beforeTenantFlushBlockReasons.get(tenantId || 'tenant-main');
  }

  private pruneClientQueueInMemory(): string[] {
    if (this.items.length === 0) return [];
    const deletedCache = new Map<string, Set<string>>();
    const getDeletedForTenant = (tenantId: string) => {
      const key = tenantId || 'tenant-main';
      let cached = deletedCache.get(key);
      if (!cached) {
        cached = getPendingDeletedClientIds(key);
        deletedCache.set(key, cached);
      }
      return cached;
    };

    const nonTombstoned = this.items.filter(item => {
      if (item.type !== 'client') return true;
      const clientIds = getOutboxClientIds(item);
      if (clientIds.length === 0) return true;
      const deletedIds = getDeletedForTenant(item.tenantId);
      if (deletedIds.size === 0) return true;
      return !clientIds.some(cid => Array.from(deletedIds).some(delId => isSameClientOutboxTarget(delId, cid)));
    });

    const retained = retainLatestClientOutboxItems(nonTombstoned);
    const retainedIds = new Set(retained.map(i => i.id));
    const removedIds = this.items.filter(i => !retainedIds.has(i.id)).map(i => i.id);
    if (removedIds.length > 0) {
      this.items = retained;
    }
    return removedIds;
  }

  private loadFromStorage(): void {
    if (typeof window === 'undefined' || !window.localStorage) {
      this.items = [];
      return;
    }

    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        this.items = Array.isArray(parsed) ? parsed : [];
        const removedIds = this.pruneClientQueueInMemory();
        if (removedIds.length > 0) {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(this.items));
        }
      }
    } catch (err) {
      console.warn('[OfflineOutboxQueue] Failed to load queue from localStorage:', err);
      this.items = [];
    }
  }

  private async hydrateFromIndexedDb(): Promise<void> {
    if (typeof window === 'undefined') return;

    try {
      const dbItems = await indexedDbEngine.getAll<OutboxItem>('outboxItems');
      let changed = false;
      if (dbItems && dbItems.length > 0) {
        const existingMap = new Map(this.items.map(i => [i.id, i]));
        for (const item of dbItems) {
          if (!existingMap.has(item.id)) {
            this.items.push(item);
            changed = true;
          }
        }
      }

      const prunedIds = this.pruneClientQueueInMemory();
      if (prunedIds.length > 0) {
        changed = true;
      }

      this.hasHydratedIndexedDb = true;
      if (changed) {
        this.items.sort((a, b) => b.createdAt - a.createdAt);
        this.saveToStorage();
      }
      await indexedDbEngine.replaceStoreSnapshot('outboxItems', this.items);
    } catch (err) {
      this.hasHydratedIndexedDb = true;
      console.warn('[OfflineOutboxQueue] Hydrate from IndexedDB error:', err);
    }
  }

  private saveToStorage(): void {
    if (typeof window === 'undefined') return;

    try {
      if (window.localStorage) {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.items));
      }
    } catch (err) {
      console.error('[OfflineOutboxQueue] Failed to persist queue to localStorage:', err);
    }

    // High-capacity async persistence in IndexedDB
    if (this.hasHydratedIndexedDb) {
      indexedDbEngine.replaceStoreSnapshot('outboxItems', this.items).catch(err => {
        console.warn('[OfflineOutboxQueue] Failed to replace snapshot in IndexedDB:', err);
      });
    } else {
      indexedDbEngine.saveBatch('outboxItems', this.items).catch(err => {
        console.warn('[OfflineOutboxQueue] Failed to save batch to IndexedDB:', err);
      });
    }

    this.notifyListeners();
  }

  private notifyListeners(): void {
    const snapshot = [...this.items];
    this.listeners.forEach(fn => {
      try {
        fn(snapshot);
      } catch (e) {
        console.error('[OfflineOutboxQueue] Listener error:', e);
      }
    });
  }

  private initNetworkListeners(): void {
    if (typeof window === 'undefined') return;

    // Flush automatically when connection recovers
    window.addEventListener('online', () => {
      console.log('[OfflineOutboxQueue] Network restored (online event). Triggering flush...');
      this.flushQueue();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && navigator.onLine) {
        this.flushQueue();
      }
    });

    // Periodic heartbeat sync every 45 seconds if retriable items exist
    if (!this.autoSyncTimer) {
      this.autoSyncTimer = setInterval(() => {
        if (this.getRetriableCount() > 0 && navigator.onLine) {
          this.flushQueue();
        }
      }, 45000);
    }
  }

  public subscribe(listener: QueueListener): () => void {
    this.listeners.add(listener);
    listener([...this.items]);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public enqueue<T = any>(
    type: OutboxItem['type'],
    payload: T,
    tenantId: string = 'tenant-main',
    maxAttempts: number = MAX_DEFAULT_ATTEMPTS,
    options?: { nonRetriableError?: string }
  ): OutboxItem<T> {
    if (this.isReadOnlySupportMode) {
      return {
        id: `readonly-noop-${Date.now()}`,
        type,
        tenantId,
        payload,
        createdAt: Date.now(),
        status: 'synced',
        attempts: 0,
        maxAttempts
      };
    }

    if (type === 'client') {
      const clientIds = [
        typeof (payload as any)?.id === 'string' ? String((payload as any).id).trim() : '',
        typeof (payload as any)?.metadata?.originalId === 'string' ? String((payload as any).metadata.originalId).trim() : ''
      ].filter(Boolean);
      if (clientIds.length > 0) {
        const deletedIds = getPendingDeletedClientIds(tenantId);
        if (clientIds.some(cid => Array.from(deletedIds).some(id => isSameClientOutboxTarget(id, cid)))) {
          return {
            id: `tombstone-suppressed-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
            type,
            tenantId,
            payload,
            createdAt: Date.now(),
            status: 'synced',
            attempts: 0,
            maxAttempts
          };
        }
      }
    }

    const nonRetriableError = options?.nonRetriableError;
    if (nonRetriableError && (type === 'check' || type === 'invoice')) {
      const entityId = type === 'check'
        ? ((payload as any)?.check?.id || (payload as any)?.id)
        : ((payload as any)?.invoice?.id || (payload as any)?.id);
      if (entityId) {
        const existingFailed = this.items.find(item =>
          item.type === type &&
          item.tenantId === tenantId &&
          item.status === 'failed' &&
          ((type === 'check'
            ? ((item.payload as any)?.check?.id || (item.payload as any)?.id)
            : ((item.payload as any)?.invoice?.id || (item.payload as any)?.id)) === entityId)
        );
        if (existingFailed) {
          existingFailed.payload = payload;
          existingFailed.attempts = existingFailed.maxAttempts;
          existingFailed.lastAttemptAt = Date.now();
          existingFailed.errorMessage = formatSchemaSyncErrorMessage(nonRetriableError);
          this.saveToStorage();
          return existingFailed as OutboxItem<T>;
        }
      }
    }

    const newItem: OutboxItem<T> = {
      id: `outbox-${Date.now()}-${Math.random().toString(36).substring(2, 8)}`,
      type,
      tenantId,
      payload,
      createdAt: Date.now(),
      status: nonRetriableError ? 'failed' : 'pending',
      attempts: nonRetriableError ? maxAttempts : 0,
      maxAttempts,
      ...(nonRetriableError ? {
        lastAttemptAt: Date.now(),
        errorMessage: formatSchemaSyncErrorMessage(nonRetriableError)
      } : {})
    };

    this.items.unshift(newItem);
    const prunedIds = this.pruneClientQueueInMemory();
    this.saveToStorage();
    if (prunedIds.length > 0) {
      indexedDbEngine.deleteItems('outboxItems', prunedIds).catch(() => {});
    }

    // Coalesce rapid consecutive enqueues (e.g. installment plan creation) into a single background flush
    if (!nonRetriableError && (typeof navigator === 'undefined' || navigator.onLine)) {
      if (this.pendingEnqueueFlushTimer) {
        clearTimeout(this.pendingEnqueueFlushTimer);
      }
      this.pendingEnqueueFlushTimer = setTimeout(() => {
        this.pendingEnqueueFlushTimer = null;
        void this.flushQueue();
      }, 250);
    }

    return newItem;
  }

  public getPendingCount(): number {
    return this.items.filter(i => i.status === 'pending' || i.status === 'failed').length;
  }

  public getRetriableCount(): number {
    return this.items.filter(
      i => i.status === 'pending' || (i.status === 'failed' && i.attempts < i.maxAttempts)
    ).length;
  }

  public getPendingItems(): OutboxItem[] {
    return this.items.filter(i => i.status === 'pending' || i.status === 'failed');
  }

  public getAllItems(): OutboxItem[] {
    return [...this.items];
  }

  public clearCompleted(): void {
    // Remove only 'synced' items; retain 'pending' and 'failed' items so manual recovery after DB migrations remains possible
    const toKeep = this.items.filter(i => i.status !== 'synced');
    const removed = this.items.filter(i => i.status === 'synced');
    if (removed.length === 0) return;
    this.items = toKeep;
    this.saveToStorage();
    removed.forEach(r => indexedDbEngine.deleteItem('outboxItems', r.id).catch(() => {}));
  }

  public clearAll(): void {
    this.items = [];
    this.saveToStorage();
    indexedDbEngine.clearStore('outboxItems').catch(() => {});
  }

  public async clearTenant(tenantId: string): Promise<void> {
    if (tenantId === 'all') {
      this.clearAll();
      await indexedDbEngine.clearStore('outboxItems');
      return;
    }
    this.items = this.items.filter(item =>
      item.tenantId !== tenantId &&
      !(tenantId === 'tenant-main' && !item.tenantId)
    );
    this.saveToStorage();
    await indexedDbEngine.clearTenantStore('outboxItems', tenantId);
  }

  public async restoreTenantItems(tenantId: string, items: OutboxItem[]): Promise<void> {
    const retained = items.filter(item =>
      item.tenantId === tenantId &&
      (item.status === 'pending' || (item.status === 'failed' && item.attempts < item.maxAttempts))
    );
    this.items = [
      ...this.items.filter(item => item.tenantId !== tenantId),
      ...retained
    ].sort((a, b) => b.createdAt - a.createdAt);
    this.saveToStorage();
    await indexedDbEngine.replaceStoreSnapshot('outboxItems', this.items);
  }

  public removeItem(id: string): void {
    this.items = this.items.filter(i => i.id !== id);
    this.saveToStorage();
    indexedDbEngine.deleteItem('outboxItems', id).catch(() => {});
  }

  public clearTenantItemsByType(tenantId: string, types: OutboxItem['type'][]): void {
    const typeSet = new Set(types);
    const removed = this.items.filter(i => i.tenantId === tenantId && typeSet.has(i.type));
    if (removed.length === 0) return;
    const removedIds = new Set(removed.map(i => i.id));
    this.items = this.items.filter(i => !removedIds.has(i.id));
    this.saveToStorage();
    removed.forEach(r => indexedDbEngine.deleteItem('outboxItems', r.id).catch(() => {}));
  }

  public removePendingInvoiceMutations(invoiceId: string, tenantId: string = 'tenant-main'): void {
    if (!invoiceId) return;
    const removed = this.items.filter(item =>
      item.type === 'invoice' &&
      item.tenantId === tenantId &&
      item.status === 'pending' &&
      (item.payload?.invoice?.id || item.payload?.id) === invoiceId
    );
    if (removed.length === 0) return;
    const removedIds = new Set(removed.map(item => item.id));
    this.items = this.items.filter(item => !removedIds.has(item.id));
    this.saveToStorage();
    indexedDbEngine.deleteItems('outboxItems', Array.from(removedIds)).catch(() => {});
  }

  public removeClientMutations(
    clientId: string,
    tenantId: string = 'tenant-main',
    types: OutboxItem['type'][] = ['client'],
    options?: { extraClientIds?: Array<string | undefined | null>; extraTenants?: Array<string | undefined | null>; allTenants?: boolean }
  ): void {
    const typeSet = new Set(types);
    const targetIds = Array.from(
      new Set([clientId, ...(options?.extraClientIds || [])].filter((v): v is string => typeof v === 'string' && v.trim().length > 0).map(v => v.trim()))
    );
    const targetTenants = new Set(
      [tenantId, ...(options?.extraTenants || [])].filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    );
    const matchAllTenants = Boolean(options?.allTenants) || tenantId === 'all';
    const removed = this.items.filter(i => {
      if (!typeSet.has(i.type)) return false;
      if (!matchAllTenants && !targetTenants.has(i.tenantId)) return false;
      const itemClientIds = getOutboxClientIds(i);
      return itemClientIds.some(itemCid => targetIds.some(targetCid => isSameClientOutboxTarget(itemCid, targetCid)));
    });
    if (removed.length === 0) return;
    const removedIds = removed.map(i => i.id);
    const removedIdSet = new Set(removedIds);
    this.items = this.items.filter(i => !removedIdSet.has(i.id));
    this.saveToStorage();
    indexedDbEngine.deleteItems('outboxItems', removedIds).catch(() => {});
  }

  /**
   * Process and flush all pending outbox items
   */
  public async flushQueue(options: {
    retryFailed?: boolean;
    tenantId?: string;
    types?: OutboxItem['type'][];
  } = {}): Promise<{ synced: number; failed: number }> {
    if (this.isFlushing || this.isReadOnlySupportMode) {
      return { synced: 0, failed: 0 };
    }

    if (this.pendingEnqueueFlushTimer) {
      clearTimeout(this.pendingEnqueueFlushTimer);
      this.pendingEnqueueFlushTimer = null;
    }

    this.isFlushing = true;
    try {
      let synced = 0;
      let failed = 0;
      const isInRequestedScope = (item: OutboxItem) =>
        (!options.tenantId || item.tenantId === options.tenantId) &&
        (!options.types || options.types.includes(item.type));

      if (options.retryFailed) {
        this.items.forEach(item => {
          if (isInRequestedScope(item) && item.status === 'failed') {
            item.status = 'pending';
            item.attempts = 0;
            item.errorMessage = undefined;
          }
        });
        this.saveToStorage();
      }

      const prunedClientIds = this.pruneClientQueueInMemory();
      if (prunedClientIds.length > 0) {
        this.saveToStorage();
        indexedDbEngine.deleteItems('outboxItems', prunedClientIds).catch(err =>
          console.warn('[OfflineOutboxQueue] Failed to remove superseded client updates:', err)
        );
      }

      let recoveredInterruptedSync = false;
      for (const item of this.items) {
        if (item.status === 'syncing') {
          item.status = 'pending';
          recoveredInterruptedSync = true;
        }
      }
      if (recoveredInterruptedSync) this.saveToStorage();

      const pending = orderOutboxItemsForSync(this.items.filter(
        item =>
          isInRequestedScope(item) &&
          (item.status === 'pending' || (item.status === 'failed' && item.attempts < item.maxAttempts))
      ));

      if (this.beforeTenantFlush && pending.length > 0) {
        const tenantIds = Array.from(new Set(pending.map(item => item.tenantId).filter(Boolean)));
        for (const tenantId of tenantIds) {
          try {
            this.beforeTenantFlushBlockReasons.delete(tenantId);
            if (!(await this.beforeTenantFlush(tenantId))) {
              const blockReason =
                this.beforeTenantFlushBlockReasons.get(tenantId) ||
                'بررسی وضعیت ریست یا همگام‌سازی ابری این فضای کاری هنوز تأیید نشده است؛ اتصال شبکه و نشست کاربری را بررسی و دوباره تلاش کنید.';
              let updatedReason = false;
              for (const item of this.items) {
                if (item.tenantId === tenantId && item.status === 'pending' && item.errorMessage !== blockReason) {
                  item.errorMessage = blockReason;
                  updatedReason = true;
                }
              }
              if (updatedReason) {
                this.saveToStorage();
              }
              return { synced: 0, failed: 0 };
            }
          } catch (error) {
            console.warn('[OfflineOutboxQueue] Reset status check blocked queue flush:', error);
            const blockReason = error instanceof Error && error.message
              ? `خطا در بررسی وضعیت همگام‌سازی ابری پیش از ارسال صف: ${error.message}`
              : 'خطا در بررسی وضعیت همگام‌سازی ابری پیش از ارسال صف.';
            let updatedReason = false;
            for (const item of this.items) {
              if (item.tenantId === tenantId && item.status === 'pending' && item.errorMessage !== blockReason) {
                item.errorMessage = blockReason;
                updatedReason = true;
              }
            }
            if (updatedReason) {
              this.saveToStorage();
            }
            return { synced: 0, failed: 0 };
          }
        }
      }

    let currentTenantId: string | null = null;
    let tenantScopeIsExplicit = false;
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const activeTenantId = window.localStorage.getItem('habino_active_tenant_id');
        if (activeTenantId) {
          tenantScopeIsExplicit = true;
          currentTenantId = activeTenantId === 'all' ? null : activeTenantId;
        }
      }
      if (!tenantScopeIsExplicit) {
        const auth = await getFreshSupabaseAccessToken(getSupabaseClient());
        if (auth.session) {
          const claimedTenantId = auth.session.user.app_metadata?.tenant_id;
          currentTenantId = typeof claimedTenantId === 'string' && claimedTenantId !== 'all'
            ? claimedTenantId
            : null;
        }
      }
    } catch (error) {
      console.warn('[OfflineOutboxQueue] Could not resolve the active tenant for queue flushing:', error);
    }

    for (const item of pending) {
      if (!currentTenantId || item.tenantId !== currentTenantId) {
        item.errorMessage = 'این آیتم متعلق به فضای کاری فعال نیست؛ برای جلوگیری از ارسال با نشست مستأجر دیگر، فضای کاری مربوط را انتخاب کنید.';
        this.saveToStorage();
        continue;
      }

      if (item.type === 'client') {
        const clientIds = getOutboxClientIds(item);
        if (clientIds.length > 0) {
          const deletedIds = getPendingDeletedClientIds(item.tenantId);
          if (clientIds.some(cid => Array.from(deletedIds).some(id => isSameClientOutboxTarget(id, cid)))) {
            this.removeItem(item.id);
            continue;
          }
        }
      }

      if (item.type === 'invoice') {
        const config = getSupabaseConfig();
        if (!config.isConfigured) {
          item.errorMessage = 'برای همگام‌سازی خودکار فاکتور، اتصال Supabase پیکربندی نشده است.';
          this.saveToStorage();
          continue;
        }

        try {
          const auth = await getFreshSupabaseAccessToken(getSupabaseClient());
          if ((!auth.accessToken || !auth.session?.user) && !isLocalSupabaseBridgeAllowed()) {
            item.errorMessage = [
              'نیازمند ورود مجدد برای همگام‌سازی ابری؛ نشست احراز‌شده Supabase در دسترس نیست یا تمدید نشد.',
              auth.error,
              'پس از ورود، صف خودکار دوباره تلاش می‌کند.'
            ].filter(Boolean).join(' ');
            this.saveToStorage();
            continue;
          }
        } catch (error) {
          item.errorMessage = `بررسی نشست Supabase ناموفق بود: ${error instanceof Error ? error.message : 'خطای نامشخص'}`;
          this.saveToStorage();
          continue;
        }
      }

      if (item.type === 'inventory' && !getSupabaseConfig().isConfigured) {
        item.errorMessage = 'برای همگام‌سازی خودکار کالاها و خدمات، اتصال Supabase پیکربندی نشده است.';
        this.saveToStorage();
        continue;
      }

      if (
        ['equityProfile', 'equityOwnership', 'equityEvent', 'fixedAsset', 'loanContract', 'warehouse', 'warehouseOperation', 'inventoryStructure'].includes(item.type)
      ) {
        const config = getSupabaseConfig();
        if (!config.isConfigured) {
          item.errorMessage = 'برای همگام‌سازی خودکار اسناد با ابر، اتصال Supabase پیکربندی نشده است.';
          this.saveToStorage();
          continue;
        }
        try {
          const auth = await getFreshSupabaseAccessToken(getSupabaseClient());
          if ((!auth.accessToken || !auth.session?.user) && !isLocalSupabaseBridgeAllowed()) {
            item.errorMessage = [
              'نیازمند ورود مجدد برای همگام‌سازی ابری؛ نشست احراز‌شده Supabase در دسترس نیست یا تمدید نشد.',
              auth.error,
              'پس از ورود، صف خودکار دوباره تلاش می‌کند.'
            ].filter(Boolean).join(' ');
            this.saveToStorage();
            continue;
          }
        } catch (error) {
          item.errorMessage = `بررسی نشست Supabase ناموفق بود: ${error instanceof Error ? error.message : 'خطای نامشخص'}`;
          this.saveToStorage();
          continue;
        }
      }

      item.status = 'syncing';
      item.attempts += 1;
      item.lastAttemptAt = Date.now();
      item.errorMessage = undefined;
      this.saveToStorage();

      try {
        const success = await this.processItem(item);
        if (success) {
          item.status = 'synced';
          item.errorMessage = undefined;
          synced += 1;
          habinoFinancialAuditLogger.logEvent('OFFLINE_QUEUE_SYNCED', {
            docIdentifier: item.id,
            tenantId: item.tenantId,
            status: 'SUCCESS',
            summaryFa: `همگام‌سازی موفقیت‌آمیز داده‌های ${item.type} از صف آفلاین`,
            metadata: { itemId: item.id, itemType: item.type, attempts: item.attempts }
          });
        } else {
          item.status = item.attempts >= item.maxAttempts ? 'failed' : 'pending';
          if (!item.errorMessage) {
            item.errorMessage = 'همگام‌سازی این سند توسط سرور یا پایگاه‌داده تأیید نشد؛ نشست و دسترسی جدول را بررسی کنید.';
          }
          failed += 1;
          if (item.status === 'failed') {
            habinoFinancialAuditLogger.logEvent('OUTBOX_SYNC_FAILURE', {
              docIdentifier: item.id,
              tenantId: item.tenantId,
              status: 'FAILED',
              summaryFa: `توقف همگام‌سازی آیتم صف آفلاین (${item.type}) به دلیل رسیدن به سقف تلاش‌ها`,
              metadata: { itemId: item.id, itemType: item.type, attempts: item.attempts, error: item.errorMessage }
            });
            void recordSystemAuditEvent({
              action: 'OUTBOX_SYNC_FAILURE',
              logScope: 'habino_technical',
              resourceType: 'offline_outbox',
              outcome: 'failed',
              reasonCode: 'OUTBOX_RETRIES_EXHAUSTED'
            });
          }
        }
      } catch (err: any) {
        const rawMessage = err?.message || 'خطای برقراری ارتباط با سرور یا پایگاه داده';
        const nonRetriableSchema = isNonRetriableSchemaError(err) || isNonRetriableSchemaError(rawMessage);
        const permanentLogic = isPermanentLogicError(rawMessage);
        const authDeferred = isAuthDeferredSyncError(rawMessage);
        console.warn(`[OfflineOutboxQueue] Sync failed for item ${item.id}:`, err);
        if (authDeferred) {
          item.status = item.attempts >= item.maxAttempts ? 'failed' : 'pending';
          const rlsAuthMessage = rawMessage.includes('42501') ||
            rawMessage.toLowerCase().includes('row-level security policy')
            ? formatRlsSyncErrorMessage(rawMessage)
            : rawMessage;
          item.errorMessage = rlsAuthMessage;
        } else if (nonRetriableSchema || permanentLogic) {
          item.attempts = item.maxAttempts;
          item.status = 'failed';
          item.errorMessage = permanentLogic
            ? `خطای منطق پایدار (نیازمند اصلاح یا مایگریشن): ${rawMessage}`
            : formatSchemaSyncErrorMessage(rawMessage);
        } else {
          item.status = item.attempts >= item.maxAttempts ? 'failed' : 'pending';
          item.errorMessage = rawMessage;
        }
        failed += 1;
        if (item.status === 'failed') {
          habinoFinancialAuditLogger.logEvent('OUTBOX_SYNC_FAILURE', {
            docIdentifier: item.id,
            tenantId: item.tenantId,
            status: 'FAILED',
            summaryFa: permanentLogic
              ? `توقف همگام‌سازی آیتم (${item.type}) به دلیل خطای منطق پایدار: ${rawMessage}`
              : nonRetriableSchema
                ? `توقف همگام‌سازی خودکار آیتم (${item.type}) به دلیل خطای ساختار پایگاه‌داده تا زمان اجرای مایگریشن`
                : `شکست قطعی در همگام‌سازی آیتم صف آفلاین (${item.type}): ${item.errorMessage}`,
            metadata: {
              itemId: item.id,
              itemType: item.type,
              attempts: item.attempts,
              nonRetriableSchema,
              permanentLogic,
              error: item.errorMessage
            }
          });
          void recordSystemAuditEvent({
            action: 'OUTBOX_SYNC_FAILURE',
            logScope: 'habino_technical',
            resourceType: 'offline_outbox',
            outcome: 'failed',
            reasonCode: authDeferred
              ? 'AUTH_REQUIRED'
              : nonRetriableSchema
                ? 'SCHEMA_MISMATCH'
                : permanentLogic
                  ? 'PERMANENT_LOGIC_FAILURE'
                  : 'OUTBOX_RETRIES_EXHAUSTED'
          });
        }
      }

      this.saveToStorage();
    }

    this.clearCompleted();
    return { synced, failed };
    } finally {
      this.isFlushing = false;
    }
  }

  public retryAuthDeferredItems(tenantId?: string): number {
    if (this.isReadOnlySupportMode) return 0;
    let resetCount = 0;
    for (const item of this.items) {
      if (tenantId && item.tenantId !== tenantId) continue;
      if (item.status === 'synced') continue;
      if (!isAuthDeferredSyncError(item.errorMessage)) continue;
      item.status = 'pending';
      item.attempts = 0;
      item.errorMessage = undefined;
      resetCount += 1;
    }
    if (resetCount > 0) {
      this.saveToStorage();
    }
    return resetCount;
  }

  public async retryItem(id: string): Promise<{ synced: boolean; error?: string }> {
    const target = this.items.find(item => item.id === id);
    if (!target) return { synced: false, error: 'آیتم در صف یافت نشد.' };
    if (this.isReadOnlySupportMode) {
      return { synced: false, error: 'در حالت پشتیبانی فقط‌خواندنی امکان ارسال وجود ندارد.' };
    }
    target.status = 'pending';
    target.attempts = 0;
    target.errorMessage = undefined;
    this.saveToStorage();
    const res = await this.flushQueue();
    const refreshed = this.items.find(item => item.id === id);
    if (!refreshed || refreshed.status === 'synced') {
      return { synced: true };
    }
    return { synced: false, error: refreshed.errorMessage || (res.failed > 0 ? 'همگام‌سازی با خطا مواجه شد.' : undefined) };
  }

  /**
   * Dispatches item based on its type
   */
  private async processItem(item: OutboxItem): Promise<boolean> {
    switch (item.type) {
      case 'signature':
        return await this.syncSignatureItem(item);
      case 'entries': {
        const { SupabaseSyncEngine } = await import('./supabaseSyncEngine');
        const normalizedEntries = Array.isArray(item.payload)
          ? item.payload
          : Array.isArray(item.payload?.entries)
            ? item.payload.entries
            : item.payload && typeof item.payload === 'object'
              ? [item.payload]
              : [];
        if (normalizedEntries.length === 0) return true;
        await SupabaseSyncEngine.syncAccountingEntries(normalizedEntries, item.tenantId);
        return true;
      }
      case 'entries_delete': {
        const { SupabaseSyncEngine } = await import('./supabaseSyncEngine');
        const ids = Array.isArray(item.payload) ? item.payload : (Array.isArray(item.payload?.ids) ? item.payload.ids : []);
        return await SupabaseSyncEngine.deleteAccountingEntries(ids, item.tenantId);
      }
      case 'client': {
        const { SupabaseSyncEngine } = await import('./supabaseSyncEngine');
        return await SupabaseSyncEngine.syncClient(item.payload, item.tenantId, item.createdAt, true);
      }
      case 'client_delete': {
        const { SupabaseSyncEngine } = await import('./supabaseSyncEngine');
        const clientId = typeof item.payload === 'string' ? item.payload : (item.payload?.clientId || item.payload?.id || '');
        const removedEntryIds = Array.isArray(item.payload?.removedEntryIds) ? item.payload.removedEntryIds : [];
        const extraClientIds = Array.isArray(item.payload?.extraClientIds)
          ? item.payload.extraClientIds
          : typeof item.payload?.originalId === 'string'
            ? [item.payload.originalId]
            : [];
        if (!clientId) return true;
        const result = await SupabaseSyncEngine.deleteClientFromSupabase(clientId, item.tenantId, removedEntryIds, extraClientIds);
        if (result.blocked) {
          throw new Error(result.error || 'امکان حذف فیزیکی طرف‌حساب دارای سابقه مالی در پایگاه ابری وجود ندارد.');
        }
        if (!result.ok && result.error) {
          throw new Error(result.error);
        }
        return result.ok;
      }
      case 'inventory': {
        const { SupabaseSyncEngine } = await import('./supabaseSyncEngine');
        if (item.payload?.operation === 'delete') {
          const itemId = typeof item.payload.id === 'string' ? item.payload.id : '';
          if (!itemId) throw new Error('شناسه کالای صف‌شده برای حذف معتبر نیست.');
          return await SupabaseSyncEngine.deleteInventoryItemFromSupabase(
            itemId,
            item.tenantId,
            true,
            item.payload.item
          );
        }
        const inventoryItem = item.payload?.item || item.payload;
        if (!inventoryItem?.id) throw new Error('اطلاعات کالای صف‌شده برای همگام‌سازی ناقص است.');
        return await SupabaseSyncEngine.syncInventoryItem(inventoryItem, item.tenantId, true);
      }
      case 'warehouse': {
        const { SupabaseSyncEngine } = await import('./supabaseSyncEngine');
        return await SupabaseSyncEngine.syncWarehouse(item.payload, item.tenantId);
      }
      case 'inventoryStructure': {
        const { SupabaseSyncEngine } = await import('./supabaseSyncEngine');
        return await SupabaseSyncEngine.syncInventoryTreeGroup(item.payload.kind, item.payload.group, item.tenantId);
      }
      case 'warehouseOperation': {
        const { SupabaseSyncEngine } = await import('./supabaseSyncEngine');
        return await SupabaseSyncEngine.syncWarehouseInventoryOperation(item.payload, item.tenantId);
      }
      case 'invoice': {
        const { SupabaseSyncEngine } = await import('./supabaseSyncEngine');
        const invoice = item.payload?.invoice || item.payload;
        let entries = Array.isArray(item.payload?.accountingEntries)
          ? item.payload.accountingEntries
          : undefined;

        // ۱. ابتدا تلاش برای بازیابی آرتیکل‌های واقعی دفتر کل از localStorage
        if ((!entries || entries.length === 0) && invoice?.id && typeof window !== 'undefined' && window.localStorage) {
          try {
            const rawEntries =
              window.localStorage.getItem('habino_entries') ||
              window.localStorage.getItem('habino_accounting_entries');
            if (rawEntries) {
              const parsed = JSON.parse(rawEntries);
              if (Array.isArray(parsed)) {
                const targetDoc = invoice.invoiceNumber ? `DOC-INV-${invoice.invoiceNumber}` : '';
                const matched = parsed.filter((e: any) =>
                  e &&
                  (e.referenceId === invoice.id || (targetDoc && e.documentNumber === targetDoc)) &&
                  (!item.tenantId || !e.tenantId || e.tenantId === item.tenantId)
                );
                if (matched.length > 0) {
                  entries = matched;
                }
              }
            }
          } catch {
            // ignore localStorage parse failure and fall back cleanly below
          }
        }

        // ۲. در صورت نبود آرتیکل ذخیره‌شده، ساخت سند تراز متناسب با نوع فاکتور
        if ((!entries || entries.length === 0) && invoice?.type &&
          !['proforma', 'proforma_sale', 'proforma_purchase', 'pre_invoice'].includes(invoice.type) &&
          Number(invoice.grandTotal || 0) > 0) {
          const grand = Math.round(Number(invoice.grandTotal || 0) * 100) / 100;
          const docNum = `DOC-INV-${invoice.invoiceNumber || invoice.id}`;
          const desc = `بازیابی خودکار سند فاکتور شماره ${invoice.invoiceNumber || invoice.id}`;
          const entryDate = invoice.date || new Date().toISOString().split('T')[0];

          const accountPair =
            invoice.type === 'purchase'
              ? { drCode: '10301', drTitle: 'موجودی کالا', crCode: '20101', crTitle: 'حساب‌های پرداختنی' }
              : invoice.type === 'sale_return'
                ? { drCode: '40103', drTitle: 'برگشت از فروش و تخفیفات', crCode: '10201', crTitle: 'حساب‌های دریافتنی' }
                : invoice.type === 'purchase_return'
                  ? { drCode: '20101', drTitle: 'حساب‌های پرداختنی', crCode: '10301', crTitle: 'موجودی کالا' }
                  : { drCode: '10201', drTitle: 'حساب‌های دریافتنی', crCode: '40101', crTitle: 'فروش' };

          entries = [
            {
              id: `rec-${invoice.id}-dr`,
              tenantId: item.tenantId || invoice.tenantId,
              referenceId: invoice.id,
              accountCode: accountPair.drCode,
              accountTitle: accountPair.drTitle,
              debit: grand,
              credit: 0,
              documentNumber: docNum,
              description: desc,
              date: entryDate,
              clientId: invoice.clientId,
              clientName: invoice.clientName,
              projectTag: invoice.projectId
            },
            {
              id: `rec-${invoice.id}-cr`,
              tenantId: item.tenantId || invoice.tenantId,
              referenceId: invoice.id,
              accountCode: accountPair.crCode,
              accountTitle: accountPair.crTitle,
              debit: 0,
              credit: grand,
              documentNumber: docNum,
              description: desc,
              date: entryDate,
              clientId: invoice.clientId,
              clientName: invoice.clientName,
              projectTag: invoice.projectId
            }
          ];
        }

        return await SupabaseSyncEngine.syncInvoice(
          invoice,
          item.tenantId,
          entries,
          false,
          item.payload?.correlationId
        );
      }
      case 'transaction': {
        const { SupabaseSyncEngine } = await import('./supabaseSyncEngine');
        return await SupabaseSyncEngine.syncTransaction(item.payload, item.tenantId, true);
      }
      case 'installment': {
        const { SupabaseSyncEngine } = await import('./supabaseSyncEngine');
        return await SupabaseSyncEngine.syncInstallment(item.payload, item.tenantId, true);
      }
      case 'loanContract': {
        const { SupabaseSyncEngine } = await import('./supabaseSyncEngine');
        return await SupabaseSyncEngine.syncLoanContract(item.payload, item.tenantId, true);
      }
      case 'bankAccount': {
        const { SupabaseSyncEngine } = await import('./supabaseSyncEngine');
        return await SupabaseSyncEngine.syncBankAccount(item.payload, item.tenantId, true);
      }
      case 'equityProfile':
      case 'equityOwnership':
      case 'equityEvent': {
        const { SupabaseSyncEngine } = await import('./supabaseSyncEngine');
        return await SupabaseSyncEngine.syncEquityRecord(item.type, item.payload, item.tenantId, true);
      }
      case 'fixedAsset': {
        const { SupabaseSyncEngine } = await import('./supabaseSyncEngine');
        return await SupabaseSyncEngine.syncFixedAsset(item.payload, item.tenantId, true);
      }
      case 'check': {
        const { SupabaseSyncEngine } = await import('./supabaseSyncEngine');
        if (item.payload?.check && Array.isArray(item.payload?.accountingEntries)) {
          return await SupabaseSyncEngine.syncCheck(
            item.payload.check,
            item.tenantId,
            item.payload.accountingEntries,
            false
          );
        }
        return await SupabaseSyncEngine.syncCheck(item.payload, item.tenantId);
      }
      default:
        console.warn(`[OfflineOutboxQueue] Unknown type: ${item.type}`);
        return true;
    }
  }

  private async syncSignatureItem(item: OutboxItem): Promise<boolean> {
    const payload = item.payload;
    if (!payload) return true;

    const shareToken = payload.shareToken || payload.verificationToken || payload.signatureRecord?.verification_token;
    const token = shareToken || payload.invoiceId;

    if (!token) {
      throw new Error('فاقد شناسه یا توکن فاکتور جهت همگام‌سازی امضا');
    }

    const response = await fetch(`/api/invoices/public/${encodeURIComponent(token)}/sign`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Tenant-Id': item.tenantId || 'tenant-main'
      },
      body: JSON.stringify({
        dataUrl: payload.dataUrl || payload.signatureUrl,
        signerName: payload.signerName || payload.signatureRecord?.signer_name || 'تاییدکننده پیش‌فاکتور',
        signerRole: payload.signerRole || payload.signatureRecord?.signer_role || 'client',
        signerNationalId: payload.signerNationalId || payload.signatureRecord?.signer_national_id
      })
    });

    if (!response.ok) {
      const errData = await response.json().catch(() => ({}));
      throw new Error(errData?.error || `Server HTTP ${response.status}`);
    }

    const data = await response.json();
    return Boolean(data.success);
  }

}

// Global Singleton Instance
export const offlineOutbox = new OfflineOutboxQueue();
