/**
 * Habino IndexedDB Storage Engine (High-Capacity Offline Resilience Layer)
 * لایه ذخیره‌سازی بومی IndexedDB برای پشتیبانی کامل آفلاین، نگهداری ده‌ها هزار رکورد
 * و پیشگیری از محدودیت ۵ مگابایتی LocalStorage
 */

const DB_NAME = 'habino_indexed_db';
const DB_VERSION = 4;

export const INDEXED_DB_STORES = [
  'invoices',
  'transactions',
  'clients',
  'checks',
  'inventory',
  'bankAccounts',
  'installments',
  'projects',
  'accountingEntries',
  'companySettings',
  'equityCompanyProfiles',
  'equityOwnershipPositions',
  'equityEvents',
  'fixedAssets',
  'outboxItems'
] as const;

export type IndexedDbStoreName = typeof INDEXED_DB_STORES[number];

export interface IndexedDbStorageStats {
  isSupported: boolean;
  totalRecords: number;
  storeCounts: Record<string, number>;
  estimatedSizeKb: number;
  lastPersistTimestamp?: number;
}

class IndexedDbEngine {
  private dbPromise: Promise<IDBDatabase> | null = null;

  private isSupported(): boolean {
    return typeof window !== 'undefined' && !!window.indexedDB;
  }

  private async getDb(): Promise<IDBDatabase> {
    if (!this.isSupported()) {
      throw new Error('IndexedDB در این مرورگر یا محیط پشتیبانی نمی‌شود.');
    }

    if (this.dbPromise) {
      return this.dbPromise;
    }

    this.dbPromise = new Promise((resolve, reject) => {
      const request = window.indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = (event) => {
        const db = (event.target as IDBOpenDBRequest).result;
        INDEXED_DB_STORES.forEach(storeName => {
          if (!db.objectStoreNames.contains(storeName)) {
            const store = db.createObjectStore(storeName, { keyPath: 'id' });
            if (storeName !== 'companySettings') {
              try {
                store.createIndex('tenantId', 'tenantId', { unique: false });
              } catch (e) {
                // Ignore index recreation error
              }
            }
          }
        });
      };

      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          this.dbPromise = null;
        };
        resolve(db);
      };

      request.onerror = () => {
        this.dbPromise = null;
        reject(request.error || new Error('خطا در بازگشایی پایگاه داده IndexedDB'));
      };
    });

    return this.dbPromise;
  }

  /**
   * ذخیره دسته‌ای از رکوردها در یک جدول IndexedDB
   */
  public async saveBatch<T extends { id: string }>(storeName: IndexedDbStoreName, items: T[]): Promise<void> {
    if (!this.isSupported() || !items || items.length === 0) return;

    try {
      const db = await this.getDb();
      return new Promise((resolve, reject) => {
        const tx = db.transaction([storeName], 'readwrite');
        const store = tx.objectStore(storeName);

        items.forEach(item => {
          if (item && item.id) {
            store.put(item);
          }
        });

        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(new Error(`تراکنش ذخیره در ${storeName} لغو شد.`));
      });
    } catch (err) {
      console.warn(`IndexedDB saveBatch error in ${storeName}:`, err);
    }
  }

  /**
   * دریافت تمامی رکوردهای یک جدول از IndexedDB
   */
  public async getAll<T>(storeName: IndexedDbStoreName): Promise<T[]> {
    if (!this.isSupported()) return [];

    try {
      const db = await this.getDb();
      return new Promise((resolve, reject) => {
        const tx = db.transaction([storeName], 'readonly');
        const store = tx.objectStore(storeName);
        const request = store.getAll();

        request.onsuccess = () => {
          resolve(request.result || []);
        };
        request.onerror = () => {
          reject(request.error);
        };
      });
    } catch (err) {
      console.warn(`IndexedDB getAll error in ${storeName}:`, err);
      return [];
    }
  }

  /**
   * ذخیره یک رکورد منفرد در IndexedDB
   */
  public async putItem<T extends { id: string }>(storeName: IndexedDbStoreName, item: T): Promise<void> {
    if (!this.isSupported() || !item || !item.id) return;
    try {
      const db = await this.getDb();
      return new Promise((resolve, reject) => {
        const tx = db.transaction([storeName], 'readwrite');
        const store = tx.objectStore(storeName);
        store.put(item);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch (err) {
      console.warn(`IndexedDB putItem error in ${storeName}:`, err);
    }
  }

  /**
   * حذف یک رکورد با شناسه id از IndexedDB
   */
  public async deleteItem(storeName: IndexedDbStoreName, id: string): Promise<void> {
    if (!this.isSupported() || !id) return;
    try {
      const db = await this.getDb();
      return new Promise((resolve, reject) => {
        const tx = db.transaction([storeName], 'readwrite');
        const store = tx.objectStore(storeName);
        store.delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch (err) {
      console.warn(`IndexedDB deleteItem error in ${storeName}:`, err);
      throw err;
    }
  }

  /**
   * حذف دسته‌ای رکوردها از IndexedDB بر اساس شناسه
   */
  public async deleteItems(storeName: IndexedDbStoreName, ids: string[]): Promise<void> {
    const validIds = Array.from(new Set((ids || []).filter((id): id is string => typeof id === 'string' && id.trim().length > 0)));
    if (!this.isSupported() || validIds.length === 0) return;
    try {
      const db = await this.getDb();
      return new Promise((resolve, reject) => {
        const tx = db.transaction([storeName], 'readwrite');
        const store = tx.objectStore(storeName);
        validIds.forEach(id => store.delete(id));
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch (err) {
      console.warn(`IndexedDB deleteItems error in ${storeName}:`, err);
      throw err;
    }
  }

  /**
   * جایگزینی کامل و اتمیک محتوای یک جدول IndexedDB با اسنپ‌شات فعلی
   * (حذف خودکار رکوردهای حذف‌شده برای جلوگیری از بازگشت مجدد آن‌ها)
   */
  public async replaceStoreSnapshot<T extends { id: string }>(storeName: IndexedDbStoreName, items: T[]): Promise<void> {
    if (!this.isSupported()) return;
    const safeItems = Array.isArray(items) ? items.filter(item => Boolean(item && item.id)) : [];
    const activeIds = new Set(safeItems.map(item => item.id));

    try {
      const db = await this.getDb();
      return new Promise((resolve, reject) => {
        const tx = db.transaction([storeName], 'readwrite');
        const store = tx.objectStore(storeName);
        const keysRequest = store.getAllKeys();

        keysRequest.onsuccess = () => {
          const existingKeys = (keysRequest.result || []) as IDBValidKey[];
          for (const key of existingKeys) {
            if (typeof key === 'string' && !activeIds.has(key)) {
              store.delete(key);
            }
          }
          for (const item of safeItems) {
            store.put(item);
          }
        };
        keysRequest.onerror = () => reject(keysRequest.error);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(new Error(`تراکنش جایگزینی در ${storeName} لغو شد.`));
      });
    } catch (err) {
      console.warn(`IndexedDB replaceStoreSnapshot error in ${storeName}:`, err);
      throw err;
    }
  }

  /**
   * پاکسازی کامل یک جدول در IndexedDB
   */
  public async clearStore(storeName: IndexedDbStoreName): Promise<void> {
    if (!this.isSupported()) return;
    try {
      const db = await this.getDb();
      return new Promise((resolve, reject) => {
        const tx = db.transaction([storeName], 'readwrite');
        const store = tx.objectStore(storeName);
        store.clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch (err) {
      console.warn(`IndexedDB clearStore error in ${storeName}:`, err);
    }
  }

  public async clearTenantStore(storeName: IndexedDbStoreName, tenantId: string): Promise<void> {
    if (tenantId === 'all') {
      await this.clearStore(storeName);
      return;
    }
    if (!this.isSupported()) return;

    try {
      const db = await this.getDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction([storeName], 'readwrite');
        const store = tx.objectStore(storeName);
        const request = store.getAll();

        request.onsuccess = () => {
          (request.result as Array<{ id: string; tenantId?: string; tenant_id?: string }>).forEach(row => {
            const belongsToTenant =
              row.tenantId === tenantId ||
              row.tenant_id === tenantId ||
              (!row.tenantId && !row.tenant_id && tenantId === 'tenant-main');
            if (belongsToTenant) store.delete(row.id);
          });
        };
        request.onerror = () => reject(request.error);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(new Error(`IndexedDB tenant cleanup in ${storeName} was aborted.`));
      });
    } catch (err) {
      console.warn(`IndexedDB clearTenantStore error in ${storeName} for ${tenantId}:`, err);
      throw err;
    }
  }

  public async countTenantStoreRecords(storeName: IndexedDbStoreName, tenantId: string): Promise<number> {
    if (!this.isSupported()) return 0;

    const db = await this.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction([storeName], 'readonly');
      const request = tx.objectStore(storeName).getAll();

      request.onsuccess = () => {
        const rows = request.result as Array<{ tenantId?: string; tenant_id?: string }>;
        resolve(rows.filter(row =>
          row.tenantId === tenantId ||
          row.tenant_id === tenantId ||
          (!row.tenantId && !row.tenant_id && tenantId === 'tenant-main')
        ).length);
      };
      request.onerror = () => reject(request.error);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(new Error(`IndexedDB tenant verification in ${storeName} was aborted.`));
    });
  }

  /**
   * پاکسازی کامل کلیه جداول IndexedDB در سناریوی ریست و تنظیم کارخانه
   */
  public async clearAllStores(): Promise<void> {
    if (!this.isSupported()) return;
    try {
      await Promise.all(INDEXED_DB_STORES.map(store => this.clearStore(store)));
      localStorage.removeItem('habino_idb_last_persist');
    } catch (err) {
      console.warn('Error clearing all IndexedDB stores:', err);
    }
  }

  /**
   * ذخیره یک اسنپ‌شات کامل از کل برنامه در IndexedDB (Dual-Write Persistence)
   */
  public async persistFullSnapshot(data: {
    invoices?: any[];
    transactions?: any[];
    clients?: any[];
    checks?: any[];
    inventory?: any[];
    bankAccounts?: any[];
    installments?: any[];
    projects?: any[];
    accountingEntries?: any[];
    settings?: any;
  }): Promise<void> {
    if (!this.isSupported()) return;

    try {
      const promises: Promise<any>[] = [];
      if (Array.isArray(data.invoices)) promises.push(this.replaceStoreSnapshot('invoices', data.invoices));
      if (Array.isArray(data.transactions)) promises.push(this.replaceStoreSnapshot('transactions', data.transactions));
      if (Array.isArray(data.clients)) promises.push(this.replaceStoreSnapshot('clients', data.clients));
      if (Array.isArray(data.checks)) promises.push(this.replaceStoreSnapshot('checks', data.checks));
      if (Array.isArray(data.inventory)) promises.push(this.replaceStoreSnapshot('inventory', data.inventory));
      if (Array.isArray(data.bankAccounts)) promises.push(this.replaceStoreSnapshot('bankAccounts', data.bankAccounts));
      if (Array.isArray(data.installments)) promises.push(this.replaceStoreSnapshot('installments', data.installments));
      if (Array.isArray(data.projects)) promises.push(this.replaceStoreSnapshot('projects', data.projects));
      if (Array.isArray(data.accountingEntries)) promises.push(this.replaceStoreSnapshot('accountingEntries', data.accountingEntries));
      if (data.settings) {
        promises.push(this.putItem('companySettings', { id: 'current', ...data.settings }));
      }

      await Promise.all(promises);
      localStorage.setItem('habino_idb_last_persist', Date.now().toString());
    } catch (err) {
      console.warn('Error persisting full snapshot to IndexedDB:', err);
      throw err;
    }
  }

  /**
   * بازیابی کامل تمام جداول از IndexedDB
   */
  public async loadFullSnapshot(): Promise<{
    invoices: any[];
    transactions: any[];
    clients: any[];
    checks: any[];
    inventory: any[];
    bankAccounts: any[];
    installments: any[];
    projects: any[];
    accountingEntries: any[];
    settings: any | null;
  }> {
    if (!this.isSupported()) {
      return {
        invoices: [],
        transactions: [],
        clients: [],
        checks: [],
        inventory: [],
        bankAccounts: [],
        installments: [],
        projects: [],
        accountingEntries: [],
        settings: null
      };
    }

    try {
      const [
        invoices,
        transactions,
        clients,
        checks,
        inventory,
        bankAccounts,
        installments,
        projects,
        accountingEntries,
        settingsRows
      ] = await Promise.all([
        this.getAll('invoices'),
        this.getAll('transactions'),
        this.getAll('clients'),
        this.getAll('checks'),
        this.getAll('inventory'),
        this.getAll('bankAccounts'),
        this.getAll('installments'),
        this.getAll('projects'),
        this.getAll('accountingEntries'),
        this.getAll('companySettings')
      ]);

      const settings = settingsRows.length > 0 ? settingsRows[0] : null;

      return {
        invoices,
        transactions,
        clients,
        checks,
        inventory,
        bankAccounts,
        installments,
        projects,
        accountingEntries,
        settings
      };
    } catch (err) {
      console.warn('Error loading snapshot from IndexedDB:', err);
      return {
        invoices: [],
        transactions: [],
        clients: [],
        checks: [],
        inventory: [],
        bankAccounts: [],
        installments: [],
        projects: [],
        accountingEntries: [],
        settings: null
      };
    }
  }

  /**
   * آمار و سلامت پایگاه داده محلی IndexedDB
   */
  public async getStorageStats(): Promise<IndexedDbStorageStats> {
    if (!this.isSupported()) {
      return {
        isSupported: false,
        totalRecords: 0,
        storeCounts: {},
        estimatedSizeKb: 0
      };
    }

    try {
      const counts: Record<string, number> = {};
      let totalRecords = 0;

      for (const storeName of INDEXED_DB_STORES) {
        const items = await this.getAll(storeName);
        counts[storeName] = items.length;
        totalRecords += items.length;
      }

      // برآورد حافظه بر اساس میانگین سایز رکورد
      const estimatedSizeKb = Math.round(totalRecords * 1.8);
      const lastPersistTimestamp = Number(localStorage.getItem('habino_idb_last_persist') || 0);

      return {
        isSupported: true,
        totalRecords,
        storeCounts: counts,
        estimatedSizeKb,
        lastPersistTimestamp: lastPersistTimestamp || undefined
      };
    } catch (err) {
      return {
        isSupported: true,
        totalRecords: 0,
        storeCounts: {},
        estimatedSizeKb: 0
      };
    }
  }
}

export const HabinoIndexedDbEngine = new IndexedDbEngine();
export const indexedDbEngine = HabinoIndexedDbEngine;
