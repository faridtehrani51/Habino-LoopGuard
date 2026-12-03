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
import { getSupabaseClient, getSupabaseConfig } from './supabase';
import { orderOutboxItemsForSync } from './offlineOutboxOrdering';

export interface OutboxItem<T = any> {
  id: string;
  type: 'signature' | 'invoice' | 'transaction' | 'client' | 'client_delete' | 'check' | 'entries' | 'entries_delete' | 'installment' | 'bankAccount' | 'equityProfile' | 'equityOwnership' | 'equityEvent' | 'fixedAsset';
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

const getOutboxClientId = (item: OutboxItem): string | null => {
  if (item.type === 'client' && typeof item.payload?.id === 'string' && item.payload.id.trim()) {
    return item.payload.id.trim();
  }
  if (item.type === 'client_delete') {
    const rawId = typeof item.payload === 'string' ? item.payload : item.payload?.clientId || item.payload?.id;
    return typeof rawId === 'string' && rawId.trim() ? rawId.trim() : null;
  }
  return null;
};

export const retainLatestClientOutboxItems = (items: OutboxItem[]): OutboxItem[] => {
  const latestByClient = new Map<string, OutboxItem>();
  const deletedClientsLatestAt = new Map<string, number>();

  for (const item of items) {
    const clientId = getOutboxClientId(item);
    if (!clientId) continue;

    const key = `${item.tenantId}:${clientId}`;
    if (item.type === 'client_delete') {
      const prevDelAt = deletedClientsLatestAt.get(key) ?? -1;
      if (item.createdAt > prevDelAt) deletedClientsLatestAt.set(key, item.createdAt);
    }

    const current = latestByClient.get(key);
    if (!current || item.createdAt >= current.createdAt) {
      latestByClient.set(key, item);
    }
  }

  return items.filter(item => {
    const clientId = getOutboxClientId(item);
    if (!clientId) return true;
    const key = `${item.tenantId}:${clientId}`;
    if (item.type === 'client') {
      const deletedAt = deletedClientsLatestAt.get(key);
      if (deletedAt !== undefined && deletedAt >= item.createdAt) {
        return false;
      }
    }
    return latestByClient.get(key) === item;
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
  return (
    msg.includes('نشست احراز هویت‌شده Supabase لازم است') ||
    msg.includes('برای همگام‌سازی ابری نشست معتبر لازم است') ||
    msg.includes('برای ارسال فاکتور، نشست احراز هویت‌شده Supabase لازم است') ||
    msg.includes('نشست احراز‌شده Supabase وجود ندارد') ||
    msg.includes('UNAUTHENTICATED') ||
    msg.includes('AUTH_TENANT_MISSING')
  );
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
  private autoSyncTimer: any = null;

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

  private loadFromStorage(): void {
    if (typeof window === 'undefined' || !window.localStorage) {
      this.items = [];
      return;
    }

    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        this.items = JSON.parse(raw);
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
      if (dbItems && dbItems.length > 0) {
        // Merge IndexedDB items with in-memory / localStorage items by ID
        const existingMap = new Map(this.items.map(i => [i.id, i]));
        let hasNew = false;
        for (const item of dbItems) {
          if (!existingMap.has(item.id)) {
            this.items.push(item);
            hasNew = true;
          }
        }
        if (hasNew) {
          this.items.sort((a, b) => b.createdAt - a.createdAt);
          this.saveToStorage();
        }
      }
    } catch (err) {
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
    indexedDbEngine.saveBatch('outboxItems', this.items).catch(err => {
      console.warn('[OfflineOutboxQueue] Failed to save batch to IndexedDB:', err);
    });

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
    this.saveToStorage();

    // Trigger immediate background sync attempt only for retriable items
    if (!nonRetriableError && (typeof navigator === 'undefined' || navigator.onLine)) {
      setTimeout(() => this.flushQueue(), 500);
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
    this.items = this.items.filter(item => item.tenantId !== tenantId);
    this.saveToStorage();
    await indexedDbEngine.clearTenantStore('outboxItems', tenantId);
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

  public removeClientMutations(clientId: string, tenantId: string = 'tenant-main', types: OutboxItem['type'][] = ['client']): void {
    const typeSet = new Set(types);
    const removed = this.items.filter(i => {
      if (i.tenantId !== tenantId || !typeSet.has(i.type)) return false;
      return getOutboxClientId(i) === clientId;
    });
    if (removed.length === 0) return;
    const removedIds = new Set(removed.map(i => i.id));
    this.items = this.items.filter(i => !removedIds.has(i.id));
    this.saveToStorage();
    removed.forEach(r => indexedDbEngine.deleteItem('outboxItems', r.id).catch(() => {}));
  }

  /**
   * Process and flush all pending outbox items
   */
  public async flushQueue(options: { retryFailed?: boolean } = {}): Promise<{ synced: number; failed: number }> {
    if (this.isFlushing || this.isReadOnlySupportMode) {
      return { synced: 0, failed: 0 };
    }

    this.isFlushing = true;
    let synced = 0;
    let failed = 0;

    if (options.retryFailed) {
      this.items.forEach(item => {
        if (item.status === 'failed') {
          item.status = 'pending';
          item.attempts = 0;
          item.errorMessage = undefined;
        }
      });
      this.saveToStorage();
    }

    const latestItems = retainLatestClientOutboxItems(this.items);
    const latestItemIds = new Set(latestItems.map(item => item.id));
    const supersededClientItems = this.items.filter(item =>
      (item.type === 'client' || item.type === 'client_delete') &&
      Boolean(getOutboxClientId(item)) &&
      !latestItemIds.has(item.id)
    );
    if (supersededClientItems.length > 0) {
      const supersededIds = new Set(supersededClientItems.map(item => item.id));
      this.items = this.items.filter(item => !supersededIds.has(item.id));
      this.saveToStorage();
      for (const item of supersededClientItems) {
        indexedDbEngine.deleteItem('outboxItems', item.id).catch(err =>
          console.warn('[OfflineOutboxQueue] Failed to remove superseded client update:', err)
        );
      }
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
      item => item.status === 'pending' || (item.status === 'failed' && item.attempts < item.maxAttempts)
    ));

    for (const item of pending) {
      if (item.type === 'invoice') {
        const config = getSupabaseConfig();
        if (!config.isConfigured) {
          item.errorMessage = 'برای همگام‌سازی خودکار فاکتور، اتصال Supabase پیکربندی نشده است.';
          this.saveToStorage();
          continue;
        }

        try {
          const { data, error } = await getSupabaseClient().auth.getSession();
          if (error || !data?.session?.user) {
            item.errorMessage = error
              ? `بررسی نشست Supabase ناموفق بود: ${error.message}`
              : 'برای ارسال فاکتور، نشست احراز هویت‌شده Supabase لازم است؛ پس از ورود دوباره خودکار تلاش می‌شود.';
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
          }
        }
      } catch (err: any) {
        const rawMessage = err?.message || 'خطای برقراری ارتباط با سرور یا پایگاه داده';
        const nonRetriableSchema = isNonRetriableSchemaError(err) || isNonRetriableSchemaError(rawMessage);
        const permanentLogic = isPermanentLogicError(rawMessage);
        const authDeferred = isAuthDeferredSyncError(rawMessage);
        console.warn(`[OfflineOutboxQueue] Sync failed for item ${item.id}:`, err);
        if (authDeferred) {
          item.attempts = Math.max(0, item.attempts - 1);
          item.status = 'pending';
          item.errorMessage = rawMessage;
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
        }
      }

      this.saveToStorage();
    }

    this.clearCompleted();
    this.isFlushing = false;
    return { synced, failed };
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
        if (!clientId) return true;
        const result = await SupabaseSyncEngine.deleteClientFromSupabase(clientId, item.tenantId, removedEntryIds);
        if (result.blocked) {
          throw new Error(result.error || 'امکان حذف فیزیکی طرف‌حساب دارای سابقه مالی در پایگاه ابری وجود ندارد.');
        }
        if (!result.ok && result.error) {
          throw new Error(result.error);
        }
        return result.ok;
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
            const rawEntries = window.localStorage.getItem('habino_accounting_entries');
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
