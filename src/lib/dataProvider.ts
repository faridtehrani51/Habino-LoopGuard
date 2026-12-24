import type {
  AccountingEntry,
  BankAccount,
  Check,
  Client,
  CompanySettings,
  Installment,
  InventoryItem,
  Invoice,
  LoanContract,
  Project,
  Transaction
} from '../types';
import { getSupabaseConfig } from './supabase';
import { indexedDbEngine } from './indexedDbEngine';
import type { IndexedDbStoreName } from './indexedDbEngine';
import { SupabaseSyncEngine } from './supabaseSyncEngine';
import type { HydratedSupabaseData } from './supabaseSyncEngine';

export type HabinoRuntimeMode = 'cloud' | 'local_sqlite' | 'hybrid_lan';

export type DataProviderCollection =
  | 'invoices'
  | 'transactions'
  | 'clients'
  | 'checks'
  | 'inventory'
  | 'bankAccounts'
  | 'installments'
  | 'loanContracts'
  | 'projects'
  | 'accountingEntries'
  | 'settings';

export interface TenantDataRecord {
  id: string;
  tenantId?: string;
}

export interface DataProviderHealthStatus {
  mode: HabinoRuntimeMode;
  cloudConfigured: boolean;
  indexedDbSupported: boolean;
  indexedDbRecords: number;
  indexedDbEstimatedSizeKb: number;
}

export interface IHabinoDataProvider {
  readonly mode: HabinoRuntimeMode;
  loadTenantSnapshot(tenantId: string): Promise<HydratedSupabaseData>;
  saveTenantSnapshot(tenantId: string, snapshot: HydratedSupabaseData): Promise<void>;
  upsertEntity(tenantId: string, collection: DataProviderCollection, record: TenantDataRecord | CompanySettings): Promise<void>;
  deleteEntity(tenantId: string, collection: DataProviderCollection, id: string): Promise<void>;
  flushOutbox(tenantId: string): Promise<{ processed: number; failed: number }>;
  getHealthStatus(): Promise<DataProviderHealthStatus>;
}

const LOCAL_STORE_BY_COLLECTION: Partial<Record<DataProviderCollection, IndexedDbStoreName>> = {
  invoices: 'invoices',
  transactions: 'transactions',
  clients: 'clients',
  checks: 'checks',
  inventory: 'inventory',
  bankAccounts: 'bankAccounts',
  installments: 'installments',
  projects: 'projects',
  accountingEntries: 'accountingEntries'
};

const ensureTenant = (tenantId: string): void => {
  if (!tenantId.trim()) throw new Error('شناسه مستأجر برای عملیات داده الزامی است.');
};

const ensureTenantRecord = <T extends TenantDataRecord>(tenantId: string, record: T): T & { tenantId: string } => {
  if (!record.id?.trim()) throw new Error('شناسه رکورد برای عملیات داده الزامی است.');
  if (record.tenantId && record.tenantId !== tenantId) {
    throw new Error('شناسه مستأجر رکورد با مستأجر مقصد مطابقت ندارد.');
  }
  return { ...record, tenantId };
};

const cacheSnapshot = async (tenantId: string, snapshot: HydratedSupabaseData): Promise<void> => {
  const cacheCollection = async <T extends TenantDataRecord>(
    store: IndexedDbStoreName,
    records: T[] | undefined
  ): Promise<void> => {
    if (!records) return;
    await Promise.all(records.map(record =>
      indexedDbEngine.putItem(store, ensureTenantRecord(tenantId, record))
    ));
  };

  await Promise.all([
    cacheCollection('invoices', snapshot.invoices),
    cacheCollection('transactions', snapshot.transactions),
    cacheCollection('clients', snapshot.clients),
    cacheCollection('checks', snapshot.checks),
    cacheCollection('inventory', snapshot.inventory),
    cacheCollection('bankAccounts', snapshot.bankAccounts),
    cacheCollection('installments', snapshot.installments),
    cacheCollection('projects', snapshot.projects),
    cacheCollection('accountingEntries', snapshot.accountingEntries)
  ]);
};

const isInvoice = (record: TenantDataRecord): record is Invoice =>
  'invoiceNumber' in record && typeof record.invoiceNumber === 'string' &&
  'clientId' in record && typeof record.clientId === 'string' &&
  'items' in record && Array.isArray(record.items);

const isTransaction = (record: TenantDataRecord): record is Transaction =>
  'date' in record && typeof record.date === 'string' &&
  'type' in record && typeof record.type === 'string' &&
  'category' in record && typeof record.category === 'string' &&
  'amount' in record && typeof record.amount === 'number' &&
  'description' in record && typeof record.description === 'string';

const isClient = (record: TenantDataRecord): record is Client =>
  'name' in record && typeof record.name === 'string';

const isCheck = (record: TenantDataRecord): record is Check =>
  'checkNumber' in record && typeof record.checkNumber === 'string' &&
  'bankName' in record && typeof record.bankName === 'string' &&
  'amount' in record && typeof record.amount === 'number' &&
  'dueDate' in record && typeof record.dueDate === 'string';

const isInventoryItem = (record: TenantDataRecord): record is InventoryItem =>
  'name' in record && typeof record.name === 'string' &&
  'code' in record && typeof record.code === 'string' &&
  'unit' in record && typeof record.unit === 'string' &&
  'buyPrice' in record && typeof record.buyPrice === 'number' &&
  'sellPrice' in record && typeof record.sellPrice === 'number';

const isBankAccount = (record: TenantDataRecord): record is BankAccount =>
  'bankName' in record && typeof record.bankName === 'string' &&
  'accountNumber' in record && typeof record.accountNumber === 'string' &&
  'balance' in record && typeof record.balance === 'number';

const isInstallment = (record: TenantDataRecord): record is Installment =>
  'invoiceId' in record && typeof record.invoiceId === 'string' &&
  'installmentNumber' in record && typeof record.installmentNumber === 'number' &&
  'totalInstallments' in record && typeof record.totalInstallments === 'number';

const isLoanContract = (record: TenantDataRecord): record is LoanContract =>
  'direction' in record && typeof record.direction === 'string' &&
  'clientId' in record && typeof record.clientId === 'string' &&
  'bankAccountId' in record && typeof record.bankAccountId === 'string' &&
  'principalAmount' in record && typeof record.principalAmount === 'number';

const isProject = (record: TenantDataRecord): record is Project =>
  'title' in record && typeof record.title === 'string' &&
  'budget' in record && typeof record.budget === 'number' &&
  'startDate' in record && typeof record.startDate === 'string';

const isAccountingEntry = (record: TenantDataRecord): record is AccountingEntry =>
  'documentNumber' in record && typeof record.documentNumber === 'string' &&
  'accountCode' in record && typeof record.accountCode === 'string' &&
  'debit' in record && typeof record.debit === 'number' &&
  'credit' in record && typeof record.credit === 'number';

const isCompanySettings = (record: TenantDataRecord | CompanySettings): record is CompanySettings =>
  'name' in record && typeof record.name === 'string' &&
  'phone' in record && typeof record.phone === 'string' &&
  'address' in record && typeof record.address === 'string' &&
  'currency' in record && typeof record.currency === 'string' &&
  'defaultTaxRate' in record && typeof record.defaultTaxRate === 'number';

const isTenantDataRecord = (record: TenantDataRecord | CompanySettings): record is TenantDataRecord =>
  'id' in record && typeof record.id === 'string';

export class CloudSupabaseDataProvider implements IHabinoDataProvider {
  readonly mode: HabinoRuntimeMode = 'cloud';

  async loadTenantSnapshot(tenantId: string): Promise<HydratedSupabaseData> {
    ensureTenant(tenantId);
    const result = await SupabaseSyncEngine.fetchAllDataFromSupabase(tenantId, false);
    if (!result.success || !result.data) {
      throw new Error(result.error || result.message || 'بازیابی اطلاعات مستأجر از فضای ابری ناموفق بود.');
    }
    await cacheSnapshot(tenantId, result.data);
    return result.data;
  }

  async saveTenantSnapshot(tenantId: string, snapshot: HydratedSupabaseData): Promise<void> {
    ensureTenant(tenantId);
    const result = await SupabaseSyncEngine.pushLocalDataToSupabase(tenantId, snapshot);
    if (!result.success) {
      const details = result.errors ? Object.values(result.errors).join('؛ ') : result.message;
      throw new Error(details || 'ذخیره اطلاعات مستأجر در فضای ابری ناموفق بود.');
    }
    await cacheSnapshot(tenantId, snapshot);
  }

  async upsertEntity(
    tenantId: string,
    collection: DataProviderCollection,
    record: TenantDataRecord | CompanySettings
  ): Promise<void> {
    ensureTenant(tenantId);

    if (collection === 'settings') {
      if (!isCompanySettings(record)) {
        throw new Error('ساختار تنظیمات شرکت برای همگام‌سازی معتبر نیست.');
      }
      const result = await SupabaseSyncEngine.syncCompanySettings(record, tenantId);
      if (!result.success) throw new Error(result.error || result.message);
      return;
    }

    if (!isTenantDataRecord(record)) throw new Error('شناسه رکورد برای عملیات داده الزامی است.');
    const tenantRecord = ensureTenantRecord(tenantId, record);
    const localStore = LOCAL_STORE_BY_COLLECTION[collection];
    if (localStore) await indexedDbEngine.putItem(localStore, tenantRecord);

    let synced: boolean;
    switch (collection) {
      case 'invoices':
        if (!isInvoice(tenantRecord)) throw new Error('ساختار فاکتور برای همگام‌سازی معتبر نیست.');
        synced = await SupabaseSyncEngine.syncInvoice(tenantRecord, tenantId);
        break;
      case 'transactions':
        if (!isTransaction(tenantRecord)) throw new Error('ساختار تراکنش برای همگام‌سازی معتبر نیست.');
        synced = await SupabaseSyncEngine.syncTransaction(tenantRecord, tenantId);
        break;
      case 'clients':
        if (!isClient(tenantRecord)) throw new Error('ساختار طرف‌حساب برای همگام‌سازی معتبر نیست.');
        synced = await SupabaseSyncEngine.syncClient(tenantRecord, tenantId);
        break;
      case 'checks':
        if (!isCheck(tenantRecord)) throw new Error('ساختار چک برای همگام‌سازی معتبر نیست.');
        synced = await SupabaseSyncEngine.syncCheck(tenantRecord, tenantId);
        break;
      case 'inventory':
        if (!isInventoryItem(tenantRecord)) throw new Error('ساختار کالا برای همگام‌سازی معتبر نیست.');
        synced = await SupabaseSyncEngine.syncInventoryItem(tenantRecord, tenantId);
        break;
      case 'bankAccounts':
        if (!isBankAccount(tenantRecord)) throw new Error('ساختار حساب بانکی برای همگام‌سازی معتبر نیست.');
        synced = await SupabaseSyncEngine.syncBankAccount(tenantRecord, tenantId);
        break;
      case 'installments':
        if (!isInstallment(tenantRecord)) throw new Error('ساختار قسط برای همگام‌سازی معتبر نیست.');
        synced = await SupabaseSyncEngine.syncInstallment(tenantRecord, tenantId);
        break;
      case 'loanContracts':
        if (!isLoanContract(tenantRecord)) throw new Error('ساختار قرارداد وام برای همگام‌سازی معتبر نیست.');
        synced = await SupabaseSyncEngine.syncLoanContract(tenantRecord, tenantId);
        break;
      case 'projects':
        if (!isProject(tenantRecord)) throw new Error('ساختار پروژه برای همگام‌سازی معتبر نیست.');
        synced = await SupabaseSyncEngine.syncProject(tenantRecord, tenantId);
        break;
      case 'accountingEntries':
        if (!isAccountingEntry(tenantRecord)) throw new Error('ساختار آرتیکل دفتر کل برای همگام‌سازی معتبر نیست.');
        await SupabaseSyncEngine.syncAccountingEntry(tenantRecord, tenantId);
        synced = true;
        break;
      default:
        throw new Error(`مجموعه داده پشتیبانی‌نشده است: ${collection}`);
    }
    if (!synced) throw new Error(`همگام‌سازی مجموعه ${collection} برای مستأجر ناموفق بود.`);
  }

  async deleteEntity(tenantId: string, collection: DataProviderCollection, id: string): Promise<void> {
    ensureTenant(tenantId);
    if (!id.trim()) throw new Error('شناسه رکورد برای حذف الزامی است.');

    let deleted: boolean;
    switch (collection) {
      case 'invoices':
        deleted = await SupabaseSyncEngine.deleteInvoiceFromSupabase(id, tenantId);
        break;
      case 'clients': {
        const result = await SupabaseSyncEngine.deleteClientFromSupabase(id, tenantId);
        deleted = result.ok;
        break;
      }
      case 'inventory':
        deleted = await SupabaseSyncEngine.deleteInventoryItemFromSupabase(id, tenantId);
        break;
      case 'bankAccounts':
        deleted = await SupabaseSyncEngine.deleteBankAccount(id, tenantId);
        break;
      case 'accountingEntries':
        deleted = await SupabaseSyncEngine.deleteAccountingEntries([id], tenantId);
        break;
      default:
        throw new Error(`حذف مجموعه ${collection} از طریق ارائه‌دهنده داده پشتیبانی نمی‌شود.`);
    }
    if (!deleted) throw new Error(`حذف رکورد ${id} از مجموعه ${collection} ناموفق بود.`);

    const localStore = LOCAL_STORE_BY_COLLECTION[collection];
    if (localStore) await indexedDbEngine.deleteItem(localStore, id);
  }

  async flushOutbox(tenantId: string): Promise<{ processed: number; failed: number }> {
    ensureTenant(tenantId);
    return SupabaseSyncEngine.flushOfflineQueue(tenantId);
  }

  async getHealthStatus(): Promise<DataProviderHealthStatus> {
    const stats = await indexedDbEngine.getStorageStats();
    return {
      mode: this.mode,
      cloudConfigured: getSupabaseConfig().isConfigured,
      indexedDbSupported: stats.isSupported,
      indexedDbRecords: stats.totalRecords,
      indexedDbEstimatedSizeKb: stats.estimatedSizeKb
    };
  }
}

const cloudDataProvider = new CloudSupabaseDataProvider();

export function getActiveDataProvider(): IHabinoDataProvider {
  const runtimeMode = import.meta.env.VITE_HABINO_RUNTIME_MODE || 'cloud';
  if (runtimeMode === 'cloud') return cloudDataProvider;
  if (runtimeMode === 'local_sqlite' || runtimeMode === 'hybrid_lan') {
    throw new Error(`حالت ${runtimeMode} هنوز پیاده‌سازی نشده است؛ فعلاً VITE_HABINO_RUNTIME_MODE=cloud را تنظیم کنید.`);
  }
  throw new Error(`حالت اجرای هابینو ناشناخته است: ${runtimeMode}`);
}
