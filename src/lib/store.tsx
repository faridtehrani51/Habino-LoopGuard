import React, { createContext, useContext, useState, useEffect, useMemo, useRef, useCallback, ReactNode } from 'react';
import {
  Invoice,
  Check,
  Transaction,
  Client,
  ClientOpeningSource,
  InventoryItem,
  InventoryWarehouse,
  InventoryOpeningSource,
  WarehouseInventoryOperation,
  Installment,
  LoanContract,
  LoanContractFormDocument,
  BankAccount,
  BankOpeningSource,
  EquityCompanyProfile,
  EquityOwnershipPosition,
  Project,
  AccountingEntry,
  CompanySettings,
  CurrencyType,
  InvoiceDesignConfig,
  LicenseInfo,
  LicenseTier,
  BackupSnapshot,
  AppUser,
  AdminTier,
  Tenant,
  UserRole,
  UserPermission,
  UserAuditLog,
  SubscriptionPlanType,
  TenantSubscription
} from '../types';
import { supabase, getIsSupabaseConfigured, getSupabaseClient, getSupabaseConfig, syncSupabaseConfigWithServer, testSupabaseDirectConnection } from './supabase';
import { SupabaseSyncEngine } from './supabaseSyncEngine';
import { offlineOutbox } from './offlineOutboxQueue';
import { findInventoryDuplicate } from './inventoryInputUtils';
import { applyWarehouseInventoryOperation } from './warehouseInventory';
import { HabinoOfflineQueue } from './offlineQueueEngine';
import { TIER_DETAILS, activateFullMarketEdition } from './licenseEngine';
import { MetadataSchemaEngine } from './metadataSchemaEngine';
import { createBackupSnapshot, triggerDailyAutoBackup } from './backupEngine';
import {
  BazaarDoubleEntryLedgerEngine,
  BazaarWebhookPayload,
  WebhookProcessResult
} from './bazaarLedgerWebhookEngine';
import {
  BazaarBillingEngine,
  BazaarProductSkuId,
  BazaarPurchaseVerificationResponse
} from './bazaarBillingEngine';
import { HabinoAccountingKernel } from './accountingKernel';
import {
  clearClientDeletedPending,
  ensureDeterministicClientUuid,
  filterTombstonedClients,
  getPendingDeletedClientIds,
  markClientDeletedPending
} from './clientLifecycle';
import { recordInventoryTombstones } from './inventoryLifecycle';
import {
  HabinoAtomicTransactionWrapper,
  BatchInvoiceSettlementItem,
  BatchSettlementResult,
  CreateInstallmentPlanInput,
  RecordInstallmentPaymentInput,
  CreateLoanContractInput,
  RecordLoanInstallmentPaymentInput,
  CloseFiscalYearParams,
  CloseFiscalYearResult
} from './atomicTransactionWrapper';
import { toPersianDigits } from './currencyUtils';
import {
  HabinoAuthEngine,
  DEFAULT_TENANTS,
  DEFAULT_USERS,
  ROLE_DEFAULT_PERMISSIONS,
  PLAN_LIMITS,
  HABINO_ADDONS,
  RegisterTenantInput,
  ROLE_DETAILS_FA
} from './authEngine';
import { HabinoIndexedDbEngine, IndexedDbStorageStats } from './indexedDbEngine';
import { clearStoredPayrollDataForTenant } from './payrollEngine';
import { HabinoConflictResolutionEngine } from './conflictResolutionEngine';
import { habinoFinancialAuditLogger } from './errorLogger';
import {
  createDiagnosticCorrelationId,
  recordDocumentDiagnosticEvent
} from './documentDiagnostics';
import { recordSystemAuditEvent } from './systemAuditService';
import { startPlatformImpersonation } from './platformSupportService';
import { evaluateSilentCrossModuleWatchdog } from './crossModuleWatchdog';
import { getUnifiedFloatingTafsiliList, clearSavedFloatingTafsiliForTenant } from './floatingTafsiliEngine';
import { loadEquityRecords, saveEquityRecord, getLatestOwnershipPositions, clearEquityRecordsForTenant } from './equityRepository';
import { getCurrentJalaliDate } from './dateUtils';
import { getSupabaseAuthStatus, type SupabaseAuthStatus } from './supabaseAuth';
import { isValidUuid } from './accountingEntryNormalization';
import { repairLegacyInstallmentBankTafsilis } from './bankCardexEngine';

export interface ImpersonationSession {
  isActive: boolean;
  targetTenantId: string | null;
  homeTenantId: string | null;
  startedAt: string | null;
  expiresAt: string | null;
  readOnly: boolean;
  reason?: string;
}
import { SystemAuditLog } from '../types';
import { getAllAccountMoeins } from './chartOfAccountsData';
import {
  hasFinancialRecordsNotSafelyOlderThan,
  filterRowsForTenant,
  dedupeAccountingEntriesByCanonicalId,
  dedupeInvoicesByCanonicalId,
  mergeCloudAccountingEntriesWithLocal,
  mergeCloudClientsWithLocal,
  mergeCloudInventoryWithLocal,
  mergeCloudInvoicesWithLocal,
  mergeCloudRowsWithLocal,
  mergeCloudTransactionsWithLocal,
  recoverLocalInventoryFromSnapshot,
  recoverLocalRowsFromSnapshot,
  resolveInvoiceTenantId,
  removeRowsForTenant,
  getTenantResetAt,
  isNewerThanTenantReset
} from './invoiceSync';

// Helper to get tenantId from row (supports both camelCase and snake_case)
export const getRowTenantId = (row: { tenantId?: string; tenant_id?: string }): string =>
  row.tenantId || row.tenant_id || 'tenant-main';

// Session-scoped warning deduplication: track which (collection, tenant) pairs have been warned
export const _syncWarningLogged = new Set<string>();

export function logSyncWarningOnce(
  tenant: string,
  collection: string,
  message: string
): void {
  const key = `${tenant}::${collection}`;
  if (_syncWarningLogged.has(key)) {
    // Subsequent occurrences: use debug to avoid console spam
    console.debug(`[SupabaseSync] ${message} (suppressed duplicate)`);
    return;
  }
  _syncWarningLogged.add(key);
  console.info(`[SupabaseSync] ${message}`);
}

// Clear warning key when non-empty cloud data is received (allows re-warning if cloud becomes empty again)
export function clearSyncWarningKey(tenant: string, collection: string): void {
  const key = `${tenant}::${collection}`;
  _syncWarningLogged.delete(key);
}

// Check if array has any items belonging to the specific tenant AND newer than tenant reset
export function hasLocalDataForTenant<T extends { tenantId?: string; tenant_id?: string }>(
  localData: T[],
  tenant: string
): boolean {
  if (tenant === 'all') return localData.length > 0;
  return localData.some(item => {
    const rowTenantId = getRowTenantId(item);
    if (rowTenantId !== tenant) return false;
    return isNewerThanTenantReset(item as any, tenant);
  });
}

const normalizeInstallment = (item: Installment): Installment => {
  const amount = Number(item.amount) || 0;
  const paidAmount = Number(item.paidAmount ?? (item.status === 'paid' ? amount : 0));
  return {
    ...item,
    amount,
    principalAmount: Number(item.principalAmount ?? amount),
    interestAmount: Number(item.interestAmount ?? 0),
    serviceFeeAmount: Number(item.serviceFeeAmount ?? 0),
    paidAmount,
    paidPrincipalAmount: Number(item.paidPrincipalAmount ?? (item.status === 'paid' ? amount : paidAmount)),
    paidInterestAmount: Number(item.paidInterestAmount ?? 0),
    paidServiceFeeAmount: Number(item.paidServiceFeeAmount ?? 0),
    planApprovedBy: item.planApprovedBy || 'legacy',
    planApprovedAt: item.planApprovedAt || new Date(0).toISOString()
  };
};

interface AccountingContextType {
  invoices: Invoice[];
  checks: Check[];
  transactions: Transaction[];
  clients: Client[];
  inventory: InventoryItem[];
  installments: Installment[];
  loanContracts: LoanContract[];
  bankAccounts: BankAccount[];
  projects: Project[];
  accountingEntries: AccountingEntry[];
  allInvoices?: Invoice[];
  allClients?: Client[];
  allChecks?: Check[];
  allTransactions?: Transaction[];
  allAccountingEntries?: AccountingEntry[];
  settings: CompanySettings;
  license: LicenseInfo;
  activeTenantId: string;
  effectiveTenantId: string;
  impersonationSession: ImpersonationSession | null;
  isOnline: boolean;

  // Multi-Tenant & RBAC State
  currentUser: AppUser | null;
  activeTenant: Tenant;
  availableTenants: Tenant[];
  tenantUsers: AppUser[];
  auditLogs: UserAuditLog[];
  systemAuditLogs: SystemAuditLog[];
  isAuthenticated: boolean;
  login: (identifier: string, password?: string) => Promise<{ success: boolean; user?: AppUser; message: string }>;
  loginAsPredefined: (roleOrKey: string) => Promise<AppUser>;
  registerTenant: (input: RegisterTenantInput) => Promise<{ success: boolean; message: string; tenant?: Tenant; user?: AppUser }>;
  logout: () => Promise<void>;
  switchTenant: (tenantId: string, reason?: string, tenantOverride?: Tenant) => Promise<{ success: boolean; message: string }>;
  exitImpersonation: () => Promise<void>;
  updatePlatformTenantAccount: (
    tenantId: string,
    updates: Pick<Tenant, 'name' | 'ownerName' | 'ownerEmail' | 'ownerPhone' | 'guildType' | 'status'>
  ) => Promise<{ success: boolean; message: string }>;
  createTenantUser: (
    user: Omit<AppUser, 'id' | 'createdAt'> & { creationMode?: 'invite' | 'manual'; password?: string }
  ) => Promise<AppUser>;
  refreshTenantUsers: (tenantId?: string) => Promise<AppUser[]>;
  updateTenantUser: (id: string, updates: Partial<AppUser>) => Promise<void>;
  patchCurrentUser: (patch: Partial<AppUser>) => void;
  updateTenantUserPermissions: (id: string, permissions: UserPermission[], customized: boolean) => Promise<void>;
  updateTenantRolePermissionTemplates: (
    templates: NonNullable<Tenant['metadata']['rolePermissionTemplates']>
  ) => Promise<void>;
  updateTenantRoleDashboardWidgetTemplates: (
    templates: NonNullable<Tenant['metadata']['roleDashboardWidgetTemplates']>
  ) => Promise<void>;
  deleteTenantUser: (id: string) => Promise<void>;
  hasPermission: (permission: UserPermission) => boolean;
  canAccessModule: (moduleId: string, options?: { isImpersonatingReadOnly?: boolean }) => { allowed: boolean; reasonFa?: string; gateType?: 'plan' | 'role' | 'platform' | 'release'; requiredPlan?: SubscriptionPlanType };
  canMutateData: (action: 'create' | 'update' | 'delete') => { allowed: boolean; reasonFa?: string };
  upgradeTenantSubscription: (plan: SubscriptionPlanType, serialKey?: string) => Promise<{ success: boolean; message: string }>;
  extendTenantTrial: (tenantId: string, days: number) => Promise<{ success: boolean; message: string }>;
  activateAddon: (addonId: string, serialKey?: string, targetTenantId?: string) => Promise<{ success: boolean; message: string }>;
  hasAddon: (addonId: string) => boolean;
  recordImmutableAuditEvent: (event: Omit<SystemAuditLog, 'id' | 'timestamp'>) => void;
  
  // Actions
  addInvoice: (invoice: Omit<Invoice, 'id'>) => Promise<Invoice>;
  updateInvoice: (id: string, invoice: Partial<Invoice>) => Promise<void>;
  deleteInvoice: (id: string) => Promise<void>;
  restoreInvoice: (id: string) => Promise<void>;
  
  addCheck: (check: Omit<Check, 'id'>) => Promise<Check>;
  updateCheck: (id: string, check: Partial<Check>) => Promise<void>;
  deleteCheck: (id: string) => Promise<void>;
  
  addTransaction: (transaction: Omit<Transaction, 'id'>) => Promise<Transaction>;
  deleteTransaction: (id: string) => Promise<void>;
  
  addClient: (client: Omit<Client, 'id'>, openingSource?: ClientOpeningSource) => Promise<Client>;
  updateClient: (id: string, client: Partial<Client>, openingBalanceUpdate?: boolean, openingSource?: ClientOpeningSource) => Promise<void>;
  deleteClient: (id: string) => Promise<void>;
  
  addInventoryItem: (item: Omit<InventoryItem, 'id'>, openingSource?: InventoryOpeningSource) => Promise<InventoryItem>;
  updateInventoryItem: (
    id: string,
    item: Partial<InventoryItem>,
    openingSource?: InventoryOpeningSource
  ) => Promise<void>;
  deleteInventoryItem: (id: string) => Promise<void>;
  postWarehouseInventoryOperation: (
    operation: WarehouseInventoryOperation,
    warehouses: InventoryWarehouse[]
  ) => Promise<{ warehouses: InventoryWarehouse[]; operation: WarehouseInventoryOperation }>;
  
  addInstallment: (installment: Pick<Installment, 'invoiceId' | 'installmentNumber' | 'totalInstallments' | 'amount' | 'dueDate' | 'clientId'> & Partial<Pick<Installment, 'clientName' | 'status'>>) => Promise<Installment>;
  createInstallmentPlan: (input: CreateInstallmentPlanInput) => Promise<Installment[]>;
  recordInstallmentPayment: (input: RecordInstallmentPaymentInput) => Promise<Transaction>;
  createLoanContract: (input: CreateLoanContractInput) => Promise<LoanContract>;
  updateLoanContractForm: (contractId: string, contractForm: LoanContractFormDocument) => Promise<LoanContract>;
  deleteLoanContract: (contractId: string) => Promise<{ success: boolean }>;
  recordLoanInstallmentPayment: (input: RecordLoanInstallmentPaymentInput) => Promise<Transaction>;
  
  addBankAccount: (account: Omit<BankAccount, 'id'>, openingSource?: BankOpeningSource) => Promise<BankAccount>;
  updateBankAccount: (
    id: string,
    account: Partial<BankAccount>,
    openingSource?: BankOpeningSource,
    openingBalanceUpdate?: boolean
  ) => Promise<void>;
  deleteBankAccount: (id: string) => Promise<void>;
  
  addProject: (project: Omit<Project, 'id'>) => Promise<Project>;
  updateProject: (id: string, project: Partial<Project>) => Promise<void>;
  deleteProject: (id: string) => Promise<void>;
  registerProjectAdvance: (params: { projectId: string; amount: number; date: string; description: string }) => Promise<void>;
  closeProjectProfit: (params: { projectId: string; date: string }) => Promise<void>;
  batchSettleInvoices: (settlements: BatchInvoiceSettlementItem[], operationDate?: string) => Promise<BatchSettlementResult>;
  closeFiscalYear: (params: CloseFiscalYearParams) => Promise<CloseFiscalYearResult>;
  
  addAccountingEntry: (entry: Omit<AccountingEntry, 'id'>) => Promise<AccountingEntry>;
  addAccountingEntries: (entries: Omit<AccountingEntry, 'id'>[]) => Promise<AccountingEntry[]>;
  postAccountingEntriesWithTreasurySync: (entries: Omit<AccountingEntry, 'id'>[]) => Promise<AccountingEntry[]>;
  updateSettings: (settings: Partial<CompanySettings>) => Promise<{ success: boolean; message: string; savedInCloud: boolean }>;
  setCurrency: (currency: CurrencyType) => void;
  
  // License & Backup System
  activateLicense: (serialKey: string, holderName?: string, expectedPlan?: SubscriptionPlanType) => Promise<{ success: boolean; message: string }>;
  activateMarketFullEdition: (companyName?: string) => Promise<{ success: boolean; message: string }>;
  restoreFullBackup: (snapshot: BackupSnapshot) => Promise<{ success: boolean; message: string }>;
  triggerManualBackup: () => BackupSnapshot;
  loadDemoData: () => void;
  switchToCleanMarketData: () => void;
  // Supabase Cloud Sync & Diagnostics
  isSupabaseLive: boolean;
  supabaseAuthStatus: SupabaseAuthStatus;
  hasAuthenticatedSupabaseSession: boolean;
  syncFromSupabase: (targetTenantId?: string) => Promise<{ success: boolean; message: string; counts?: Record<string, number> }>;
  checkFactoryResetBeforeSync: (targetTenantId?: string) => Promise<boolean>;
  pushToSupabase: () => Promise<{ success: boolean; message: string; upserted?: Record<string, number>; errors?: Record<string, string> }>;
  reconcileLedgerAndOpeningBalances: () => any;
  repairAndSelfHealSystem: () => Promise<{
    success: boolean;
    repairedOrphans: number;
    repairedClients: number;
    repairedLedger: boolean;
    repairedDates: number;
    repairedMetadata: number;
    message: string;
  }>;
  processBazaarWebhookPayment: (payload: BazaarWebhookPayload) => Promise<WebhookProcessResult>;
  processBazaarPurchaseIap: (skuId: BazaarProductSkuId, clientId?: string) => Promise<BazaarPurchaseVerificationResponse>;
  getIndexedDbStats: () => Promise<IndexedDbStorageStats>;
  persistToIndexedDbNow: () => Promise<void>;
  purgeInterferingPnLData: () => Promise<{ success: boolean; message: string; remainingInvoiceCount: number }>;
  executeFactoryReset: (
    mode?: 'full' | 'preserve_inventory',
    confirmationPhrase?: string
  ) => Promise<{ success: boolean; message: string; details?: any }>;
}

const defaultSettings: CompanySettings = {
  name: 'شرکت خدمات فنی و مهندسی هابینو',
  phone: '۰۲۱-۸۸۸۸۸۸۸۸',
  address: 'تهران، خیابان ولیعصر، برج فناوری',
  currency: 'IRT',
  defaultTaxRate: 10,
  invoiceNote: 'با تشکر از حسن انتخاب شما',
  invoiceTerms: 'مهلت تسویه فاکتور تا ۱۰ روز پس از صدور است.',
  defaultInvoiceTemplate: 'professional',
  defaultInvoiceDesign: {
    primaryColor: '#1e40af',
    fontFamily: 'vazir',
    showLogo: true,
    showStamp: true,
    showSignature: true,
    showWatermark: true,
    showTaxColumn: true,
    showDiscountColumn: true,
    showPreviousBalance: true,
    notesTitle: 'توضیحات:',
    signatureSignerTitle: 'مهر و امضای مجاز صادرکننده'
  }
};

const BRAND_ASSET_SETTINGS_FIELDS = ['logoUrl', 'stampUrl', 'signatureUrl'] as const;
const getPendingBrandAssetsKey = (tenantId: string): string => `habino_brand_assets_sync_${tenantId}`;

const defaultClients: Client[] = [];
const defaultInventory: InventoryItem[] = [];
const defaultInvoices: Invoice[] = [];
const defaultChecks: Check[] = [];
const defaultBanks: BankAccount[] = [];
const defaultAccountingEntries: AccountingEntry[] = [];

const removeInvoiceSignatures = (invoices: Invoice[]): void => {
  try {
    const saved = localStorage.getItem('habino_invoice_signatures');
    if (!saved) return;
    const signatures = JSON.parse(saved) as Record<string, unknown>;
    invoices.forEach(invoice => {
      delete signatures[invoice.id];
      if (invoice.shareToken) delete signatures[invoice.shareToken];
    });
    localStorage.setItem('habino_invoice_signatures', JSON.stringify(signatures));
  } catch (error) {
    console.warn('Failed to remove signatures for reset invoices:', error);
  }
};

const defaultLicense: LicenseInfo = {
  status: 'active',
  tier: 'enterprise',
  licenseKey: 'HABINO-FARID-TEHRANI-MASTER',
  holderName: 'مهندس فرید تهرانی',
  activatedAt: '2026-01-01T00:00:00.000Z',
  expiresAt: '2030-01-01T00:00:00.000Z',
  maxInvoices: 999999,
  maxUsers: 99,
  aiSynapseEnabled: true,
  offlineSyncEnabled: true,
  features: TIER_DETAILS.enterprise.features
};

const mapSubscriptionToLicenseInfo = (
  subscription: TenantSubscription,
  holderName: string,
  prev?: LicenseInfo
): LicenseInfo => {
  const isTrialSub = subscription.status === 'trial';
  const mappedTier: LicenseTier = isTrialSub
    ? 'trial'
    : subscription.plan === 'starter'
      ? 'bazaar'
      : subscription.plan === 'professional'
        ? 'pro'
        : 'enterprise';
  const planInfo = PLAN_LIMITS[subscription.plan] || PLAN_LIMITS.starter;
  const resolvedExpiresAt = isTrialSub
    ? (subscription.trialEndsAt || subscription.expiresAt || '9999-12-31T23:59:59.999Z')
    : subscription.isLifetime
      ? '9999-12-31T23:59:59.999Z'
      : (subscription.expiresAt || '9999-12-31T23:59:59.999Z');

  return {
    ...(prev || defaultLicense),
    tier: mappedTier,
    licenseKey: subscription.serialKey || `HABINO-${subscription.plan.toUpperCase()}-VERIFIED`,
    holderName: holderName || prev?.holderName || 'کاربر هابینو',
    activatedAt: prev?.activatedAt || new Date().toISOString(),
    status: subscription.status,
    expiresAt: resolvedExpiresAt,
    maxInvoices: prev?.maxInvoices ?? 999999,
    maxUsers: subscription.maxUsers || planInfo.maxUsers,
    aiSynapseEnabled: false,
    offlineSyncEnabled: true,
    features: planInfo.allowedModules
  };
};

export const AccountingContext = createContext<AccountingContextType | undefined>(undefined);

export const AccountingProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  // Helper to identify and purge obsolete mock IDs
  const isMockId = (id?: string) => !id || /^(inv-1001|c[1-3]|i[1-3]|chk-1|tx-1|b[1-2]|p1|entry-10[1-5]-.*)$/.test(id);
  const initialDataTenantId = localStorage.getItem('habino_active_tenant_id') ||
    HabinoAuthEngine.loadCurrentUser()?.tenantId ||
    'tenant-main';
  const isInitialTenantPnLPurged =
    localStorage.getItem(`habino_pnl_purged_for_testing_v2_${initialDataTenantId}`) === 'true' ||
    (initialDataTenantId === 'tenant-main' &&
      localStorage.getItem('habino_pnl_purged_for_testing_v2') === 'true');
  const retainDataAfterPnLPurge = <T extends {
    tenantId?: string;
    tenant_id?: string;
    createdAt?: string | null;
    created_at?: string | null;
    date?: string | null;
  }>(rows: T[], tenantId: string): T[] => {
    if (tenantId === 'all') return rows;
    const purgeAt =
      localStorage.getItem(`habino_pnl_purged_at_${tenantId}`) ||
      localStorage.getItem(`habino_factory_reset_${tenantId}`) ||
      (tenantId === 'tenant-main' ? localStorage.getItem('habino_factory_reset_completed') : null);
    const retainedOtherTenants = removeRowsForTenant(rows, tenantId);
    const retainedTenantRows = filterRowsForTenant(rows, tenantId).filter(row =>
      hasFinancialRecordsNotSafelyOlderThan([row], purgeAt)
    );
    return [...retainedOtherTenants, ...retainedTenantRows];
  };

  const [invoices, setInvoices] = useState<Invoice[]>(() => {
    const saved = localStorage.getItem('habino_invoices');
    if (saved) {
      try {
        const parsed: Invoice[] = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          const nonMock = parsed.filter(i => {
            if (isMockId(i.id) || i.is_deleted || i.status === 'cancelled') return false;
            const isProforma = i.type === 'proforma' || i.type === 'proforma_sale' || i.type === 'proforma_purchase';
            if (isProforma) return true;
            const cid = i.clientId || i.client_id;
            return cid && String(cid).trim() !== '' && cid !== 'null' && cid !== 'undefined';
          });

          // بازیابی تضمینی امضاها از منبع ماندگار مستقل (Persistent Signature Store)
          let signaturesMap: Record<string, any> = {};
          try {
            const sigRaw = localStorage.getItem('habino_invoice_signatures');
            if (sigRaw) signaturesMap = JSON.parse(sigRaw);
          } catch (_) {}

          const hydrated = nonMock.map(inv => {
            const sig = signaturesMap[inv.id];
            if (sig) {
              return {
                ...inv,
                signatureUrl: inv.signatureUrl || sig.signatureUrl,
                isSigned: inv.isSigned !== undefined ? inv.isSigned : sig.isSigned,
                signedAt: inv.signedAt || sig.signedAt,
                shareToken: inv.shareToken || sig.shareToken,
                signatureMetadata: inv.signatureMetadata || sig.signatureMetadata
              };
            }
            return inv;
          });

          return dedupeInvoicesByCanonicalId(hydrated);
        }
      } catch (e) {
        console.error('Error parsing invoices:', e);
      }
    }
    return defaultInvoices;
  });

  const [checks, setChecks] = useState<Check[]>(() => {
    const saved = localStorage.getItem('habino_checks');
    if (saved) {
      try {
        const parsed: Check[] = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed.filter(c => !isMockId(c.id));
      } catch (e) {
        console.error('Error parsing checks:', e);
      }
    }
    return defaultChecks;
  });

  const [transactions, setTransactions] = useState<Transaction[]>(() => {
    const saved = localStorage.getItem('habino_transactions');
    if (saved) {
      try {
        const parsed: Transaction[] = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          const currentTenantRows = isInitialTenantPnLPurged
            ? retainDataAfterPnLPurge(parsed, initialDataTenantId)
            : parsed;
          return currentTenantRows.filter(t => !isMockId(t.id));
        }
      } catch (e) {
        console.error('Error parsing transactions:', e);
      }
    }
    return [];
  });

  const [clients, setClients] = useState<Client[]>(() => {
    const saved = localStorage.getItem('habino_clients');
    if (saved) {
      try {
        const parsed: Client[] = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return filterTombstonedClients(parsed.filter(c => !isMockId(c.id)), 'all');
        }
      } catch (e) {
        console.error('Error parsing clients:', e);
      }
    }
    return filterTombstonedClients(defaultClients, 'all');
  });

  const [inventory, setInventory] = useState<InventoryItem[]>(() => {
    const saved = localStorage.getItem('habino_inventory');
    if (saved) {
      try {
        const parsed: InventoryItem[] = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed.filter(i => !isMockId(i.id));
      } catch (e) {
        console.error('Error parsing inventory:', e);
      }
    }
    return defaultInventory;
  });

  const [installments, setInstallments] = useState<Installment[]>(() => {
    const saved = localStorage.getItem('habino_installments');
    if (saved) {
      try {
        const parsed: Installment[] = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed.filter(i => !isMockId(i.invoiceId)).map(normalizeInstallment);
      } catch (e) {
        console.error('Error parsing installments:', e);
      }
    }
    return [];
  });

  const [loanContracts, setLoanContracts] = useState<LoanContract[]>(() => {
    const saved = localStorage.getItem('habino_loan_contracts');
    if (saved) {
      try {
        const parsed: LoanContract[] = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed.filter(item => !isMockId(item.id));
      } catch (error) {
        console.error('Error parsing loan contracts:', error);
      }
    }
    return [];
  });
  const loanContractsRef = useRef(loanContracts);

  const [bankAccounts, setBankAccounts] = useState<BankAccount[]>(() => {
    const saved = localStorage.getItem('habino_banks');
    if (saved) {
      try {
        const parsed: BankAccount[] = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed.filter(b => !isMockId(b.id)).map(account => ({
          ...account,
          accountCode: account.accountCode || (account.accountType === 'cash' ? '10101' : '10102'),
          accountTitle: account.accountTitle || (account.accountType === 'cash'
            ? 'صندوق ریالی و وجوه نقد'
            : 'بانک‌ها و حساب‌های جاری ریالی')
        }));
      } catch (e) {
        console.error('Error parsing banks:', e);
      }
    }
    return defaultBanks;
  });

  const [projects, setProjects] = useState<Project[]>(() => {
    const saved = localStorage.getItem('habino_projects');
    if (saved) {
      try {
        const parsed: Project[] = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          const currentTenantRows = isInitialTenantPnLPurged
            ? retainDataAfterPnLPurge(parsed, initialDataTenantId)
            : parsed;
          return currentTenantRows.filter(p => !isMockId(p.id));
        }
      } catch (e) {
        console.error('Error parsing projects:', e);
      }
    }
    return [];
  });

  const [accountingEntries, setAccountingEntries] = useState<AccountingEntry[]>(() => {
    const saved = localStorage.getItem('habino_entries');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return dedupeAccountingEntriesByCanonicalId(parsed.filter((e: any) => !isMockId(e.id)));
        }
      } catch (e) {
        console.error('Error loading entries:', e);
      }
    }
    return defaultAccountingEntries;
  });

  // Multi-Tenant & RBAC State
  const [currentUser, setCurrentUser] = useState<AppUser | null>(() => {
    const savedUser = HabinoAuthEngine.loadCurrentUser();
    if (!import.meta.env.DEV && (savedUser?.role === 'super_admin' || savedUser?.role === 'hubino_support')) {
      // 🛡️ Founder Session Preservation: Allow founder Farid Tehrani to persist across preview and dev environments
      if (savedUser?.email === 'tehrani.smart51@gmail.com') {
        return savedUser;
      }
      return null;
    }
    return savedUser;
  });

  const [availableTenants, setAvailableTenants] = useState<Tenant[]>(() => {
    return HabinoAuthEngine.loadTenants();
  });

  const [tenantUsers, setTenantUsers] = useState<AppUser[]>(() => {
    return HabinoAuthEngine.loadUsers();
  });

  const [auditLogs, setAuditLogs] = useState<UserAuditLog[]>(() => {
    return HabinoAuthEngine.loadAuditLogs();
  });

  const [systemAuditLogs, setSystemAuditLogs] = useState<SystemAuditLog[]>(() => {
    try {
      const saved = localStorage.getItem('habino_system_audit_logs');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (e) {
      console.warn('Error parsing system audit logs:', e);
    }
    return [];
  });

  const [activeTenantId, setActiveTenantId] = useState<string>(() => {
    const saved = localStorage.getItem('habino_active_tenant_id');
    if (saved) return saved;
    const cur = HabinoAuthEngine.loadCurrentUser();
    return cur ? cur.tenantId : 'tenant-main';
  });
  const resolveTenantId = (tenantId: string = activeTenantId): string => {
    if (tenantId && tenantId !== 'all') return tenantId;
    if (currentUser?.tenantId && currentUser.tenantId !== 'all') return currentUser.tenantId;
    return 'tenant-main';
  };
  const [impersonationSession, setImpersonationSession] = useState<ImpersonationSession | null>(null);

  const activeTenant = availableTenants.find(t => t.id === activeTenantId) || availableTenants[0];
  const [isOnline] = useState<boolean>(getIsSupabaseConfigured());

  // Multi-Tenant Isolation: Per-tenant default and saved company settings
  const getTenantDefaultSettings = (tenant?: Tenant): CompanySettings => {
    if (!tenant || tenant.id === 'tenant-main') {
      return defaultSettings;
    }
    return {
      ...defaultSettings,
      name: tenant.name,
      ownerName: tenant.ownerName || '',
      legalName: tenant.metadata?.legalName || '',
      phone: tenant.ownerPhone || defaultSettings.phone,
      address: tenant.metadata?.address || defaultSettings.address,
      economicCode: tenant.metadata?.economicCode || '',
      nationalId: tenant.metadata?.nationalId || '',
      registrationNumber: tenant.metadata?.registrationNumber || '',
      currency: 'IRT'
    };
  };

  const loadTenantSettings = (tId: string, available: Tenant[]): CompanySettings => {
    const tenant = available.find(t => t.id === tId);
    const tenantDefaults = getTenantDefaultSettings(tenant);

    try {
      const tenantSaved = localStorage.getItem(`habino_settings_${tId}`);
      if (tenantSaved) {
        const parsed = JSON.parse(tenantSaved);
        // Ensure name does not leak or mistakenly fall back to habino if this tenant is not tenant-main
        const resolvedName = (tId !== 'tenant-main' && (!parsed.name || parsed.name.includes('هابینو')) && tenant)
          ? tenant.name
          : (parsed.name || tenantDefaults.name);

        return {
          ...tenantDefaults,
          ...parsed,
          name: resolvedName,
          ownerName: parsed.ownerName !== undefined ? parsed.ownerName : tenantDefaults.ownerName,
          legalName: parsed.legalName !== undefined ? parsed.legalName : tenantDefaults.legalName,
          economicCode: parsed.economicCode !== undefined ? parsed.economicCode : tenantDefaults.economicCode,
          nationalId: parsed.nationalId !== undefined ? parsed.nationalId : tenantDefaults.nationalId,
          phone: parsed.phone !== undefined ? parsed.phone : tenantDefaults.phone,
          address: parsed.address !== undefined ? parsed.address : tenantDefaults.address,
          invoiceNote: parsed.invoiceNote !== undefined ? parsed.invoiceNote : tenantDefaults.invoiceNote,
          invoiceTerms: parsed.invoiceTerms !== undefined ? parsed.invoiceTerms : tenantDefaults.invoiceTerms,
          defaultInvoiceTemplate: parsed.defaultInvoiceTemplate || tenantDefaults.defaultInvoiceTemplate || 'professional',
          defaultInvoiceDesign: {
            ...defaultSettings.defaultInvoiceDesign,
            ...(parsed.defaultInvoiceDesign || {})
          }
        };
      }

      if (tId === 'tenant-main') {
        const legacySaved = localStorage.getItem('habino_settings');
        if (legacySaved) {
          const parsed = JSON.parse(legacySaved);
          return {
            ...defaultSettings,
            ...parsed,
            invoiceNote: parsed.invoiceNote !== undefined ? parsed.invoiceNote : defaultSettings.invoiceNote,
            invoiceTerms: parsed.invoiceTerms !== undefined ? parsed.invoiceTerms : defaultSettings.invoiceTerms,
            defaultInvoiceTemplate: parsed.defaultInvoiceTemplate || defaultSettings.defaultInvoiceTemplate || 'professional',
            defaultInvoiceDesign: {
              ...defaultSettings.defaultInvoiceDesign,
              ...(parsed.defaultInvoiceDesign || {})
            }
          };
        }
      }
    } catch (e) {
      console.warn(`Error reading settings for tenant ${tId}:`, e);
    }

    return tenantDefaults;
  };

  const [settings, setSettings] = useState<CompanySettings>(() => {
    const initialTenantId = (() => {
      const saved = localStorage.getItem('habino_active_tenant_id');
      if (saved) return saved;
      const cur = HabinoAuthEngine.loadCurrentUser();
      return cur ? cur.tenantId : 'tenant-main';
    })();
    const initialTenants = HabinoAuthEngine.loadTenants();
    return loadTenantSettings(resolveTenantId(initialTenantId), initialTenants);
  });

  const [license, setLicense] = useState<LicenseInfo>(() => {
    const saved = localStorage.getItem('habino_license');
    return saved ? JSON.parse(saved) : defaultLicense;
  });

  const [isLocalHydrationComplete, setIsLocalHydrationComplete] = useState(false);
  // Synchronize settings whenever activeTenantId changes
  useEffect(() => {
    const tenantSpecific = loadTenantSettings(resolveTenantId(), availableTenants);
    setSettings(tenantSpecific);
  }, [activeTenantId, currentUser?.tenantId]);

  useEffect(() => {
    if (!impersonationSession?.isActive || !impersonationSession.expiresAt) return;

    const remaining = new Date(impersonationSession.expiresAt).getTime() - Date.now();
    const timer = window.setTimeout(() => {
      setActiveTenantId(impersonationSession.homeTenantId || currentUser?.tenantId || 'tenant-main');
      setImpersonationSession(null);
      void recordSystemAuditEvent({
        action: 'PLATFORM_IMPERSONATION_ENDED',
        tenantId: impersonationSession.targetTenantId,
        resourceType: 'tenant',
        resourceId: impersonationSession.targetTenantId,
        reasonCode: 'SESSION_EXPIRED',
        outcome: 'succeeded'
      });
    }, Math.max(0, remaining));

    return () => window.clearTimeout(timer);
  }, [impersonationSession, currentUser?.tenantId]);

  useEffect(() => {
    offlineOutbox.setReadOnlySupportMode(
      Boolean(impersonationSession?.isActive && impersonationSession.readOnly)
    );
  }, [impersonationSession?.isActive, impersonationSession?.readOnly]);

  // Sync to local storage with tenant-scoped isolation
  useEffect(() => { if (isLocalHydrationComplete) localStorage.setItem('habino_invoices', JSON.stringify(invoices)); }, [invoices, isLocalHydrationComplete]);
  useEffect(() => { if (isLocalHydrationComplete) localStorage.setItem('habino_checks', JSON.stringify(checks)); }, [checks, isLocalHydrationComplete]);
  useEffect(() => { if (isLocalHydrationComplete) localStorage.setItem('habino_transactions', JSON.stringify(transactions)); }, [transactions, isLocalHydrationComplete]);
  useEffect(() => { if (isLocalHydrationComplete) localStorage.setItem('habino_clients', JSON.stringify(clients)); }, [clients, isLocalHydrationComplete]);
  useEffect(() => { if (isLocalHydrationComplete) localStorage.setItem('habino_inventory', JSON.stringify(inventory)); }, [inventory, isLocalHydrationComplete]);
  useEffect(() => { if (isLocalHydrationComplete) localStorage.setItem('habino_installments', JSON.stringify(installments)); }, [installments, isLocalHydrationComplete]);
  useEffect(() => { if (isLocalHydrationComplete) localStorage.setItem('habino_loan_contracts', JSON.stringify(loanContracts)); }, [loanContracts, isLocalHydrationComplete]);
  useEffect(() => { if (isLocalHydrationComplete) localStorage.setItem('habino_banks', JSON.stringify(bankAccounts)); }, [bankAccounts, isLocalHydrationComplete]);
  useEffect(() => { if (isLocalHydrationComplete) localStorage.setItem('habino_projects', JSON.stringify(projects)); }, [projects, isLocalHydrationComplete]);
  useEffect(() => { if (isLocalHydrationComplete) localStorage.setItem('habino_entries', JSON.stringify(accountingEntries)); }, [accountingEntries, isLocalHydrationComplete]);
  useEffect(() => {
    const settingsTenantId = resolveTenantId();
    if (isLocalHydrationComplete && settingsTenantId) {
      try {
        localStorage.setItem(`habino_settings_${settingsTenantId}`, JSON.stringify(settings));
        if (settingsTenantId === 'tenant-main') {
          localStorage.setItem('habino_settings', JSON.stringify(settings));
        }
      } catch (e) {
        console.warn('Failed to cache tenant settings:', e);
      }
    }
  }, [settings, activeTenantId, currentUser?.tenantId, isLocalHydrationComplete]);
  useEffect(() => { localStorage.setItem('habino_license', JSON.stringify(license)); }, [license]);
  useEffect(() => { localStorage.setItem('habino_active_tenant_id', activeTenantId); }, [activeTenantId]);
  useEffect(() => { HabinoAuthEngine.saveTenants(availableTenants); }, [availableTenants]);
  useEffect(() => { HabinoAuthEngine.saveUsers(tenantUsers); }, [tenantUsers]);
  useEffect(() => { if (isLocalHydrationComplete) localStorage.setItem('habino_system_audit_logs', JSON.stringify(systemAuditLogs)); }, [systemAuditLogs, isLocalHydrationComplete]);

  // رفرنس وضعیت مالی هماهنگ برای حفظ پیوستگی و حذف اثر Stale Closure در تراکنش‌های متوالی
  const performAutoBootSyncRef = useRef<(
    (t?: string, options?: { readOnly?: boolean; resetCheckOnly?: boolean }) => Promise<boolean>
  ) | null>(null);
  const pendingRemoteResetRef = useRef<{
    tenantId: string;
    version: number;
    resetAt: string | null;
  } | null>(null);
  const financialStateRef = useRef({
    invoices,
    accountingEntries,
    clients,
    transactions,
    installments,
    loanContracts,
    checks,
    projects,
    inventory,
    bankAccounts
  });

  useEffect(() => {
    financialStateRef.current = {
      invoices,
      accountingEntries,
      clients,
      transactions,
      installments,
      loanContracts,
      checks,
      projects,
      inventory,
      bankAccounts
    };
  }, [invoices, accountingEntries, clients, transactions, installments, loanContracts, checks, projects, inventory, bankAccounts]);

  useEffect(() => {
    if (
      !isLocalHydrationComplete ||
      (impersonationSession?.isActive && impersonationSession.readOnly)
    ) return;
    const tenant = resolveTenantId();
    if (!tenant || tenant === 'all') return;

    const tenantTransactions = transactions.filter(row => !row.tenantId || row.tenantId === tenant);
    const tenantEntries = accountingEntries.filter(row => !row.tenantId || row.tenantId === tenant);
    const tenantBanks = bankAccounts.filter(row => !row.tenantId || row.tenantId === tenant);
    const repairedTenantEntries = repairLegacyInstallmentBankTafsilis(
      tenantTransactions,
      tenantEntries,
      tenantBanks
    );
    if (repairedTenantEntries === tenantEntries) return;

    const repairedById = new Map(repairedTenantEntries.map(entry => [entry.id, entry]));
    const nextEntries = accountingEntries.map(entry => repairedById.get(entry.id) || entry);
    financialStateRef.current = { ...financialStateRef.current, accountingEntries: nextEntries };
    setAccountingEntries(nextEntries);
    try {
      localStorage.setItem('habino_entries', JSON.stringify(nextEntries));
    } catch (error) {
      console.error('[InstallmentCardexRepair] Failed to persist repaired entries:', error);
    }

    if (getIsSupabaseConfigured()) {
      const repairedIds = new Set(
        repairedTenantEntries
          .filter(entry => tenantEntries.find(previous => previous.id === entry.id) !== entry)
          .map(entry => entry.id)
      );
      const changedEntries = repairedTenantEntries.filter(entry => repairedIds.has(entry.id));
      void SupabaseSyncEngine.syncAccountingEntries(changedEntries, tenant).catch(error => {
        console.error('[InstallmentCardexRepair] Failed to sync repaired entries:', error);
        offlineOutbox.enqueue('entries', changedEntries, tenant);
      });
    }
  }, [
    isLocalHydrationComplete,
    impersonationSession?.isActive,
    impersonationSession?.readOnly,
    transactions,
    accountingEntries,
    bankAccounts
  ]);

  // IndexedDB Dual-Write & High-Capacity Storage
  useEffect(() => {
    if (!isLocalHydrationComplete) return;
    const timer = setTimeout(() => {
      HabinoIndexedDbEngine.persistFullSnapshot({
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
      }).catch(err => console.warn('Background IndexedDB sync error:', err));
    }, 600);
    return () => clearTimeout(timer);
  }, [invoices, transactions, clients, checks, inventory, bankAccounts, installments, projects, accountingEntries, settings, isLocalHydrationComplete]);

  // Recover empty collections independently so one surviving collection cannot mask lost data.
  useEffect(() => {
    async function hydrateFromIndexedDBIfEmpty() {
      try {
        const snapshot = await HabinoIndexedDbEngine.loadFullSnapshot();
        const hydrationTenantId = resolveTenantId(activeTenantId);
        const isTenantPnLPurged =
          localStorage.getItem(`habino_pnl_purged_for_testing_v2_${hydrationTenantId}`) === 'true' ||
          (hydrationTenantId === 'tenant-main' &&
            localStorage.getItem('habino_pnl_purged_for_testing_v2') === 'true');
        const snapshotTransactions = isTenantPnLPurged
          ? retainDataAfterPnLPurge(snapshot.transactions || [], hydrationTenantId)
          : snapshot.transactions || [];
        const snapshotProjects = isTenantPnLPurged
          ? retainDataAfterPnLPurge(snapshot.projects || [], hydrationTenantId)
          : snapshot.projects || [];

        const recoveredInvoices = dedupeInvoicesByCanonicalId(recoverLocalRowsFromSnapshot(
          invoices,
          filterRowsForTenant(snapshot.invoices || [], hydrationTenantId),
          hydrationTenantId
        ));
        const recoveredTransactions = recoverLocalRowsFromSnapshot(
          transactions,
          filterRowsForTenant(snapshotTransactions, hydrationTenantId),
          hydrationTenantId
        );
        const recoveredClients = filterTombstonedClients(
          recoverLocalRowsFromSnapshot(
            clients,
            filterRowsForTenant(snapshot.clients || [], hydrationTenantId),
            hydrationTenantId
          ),
          hydrationTenantId
        );
        const recoveredChecks = recoverLocalRowsFromSnapshot(
          checks,
          filterRowsForTenant(snapshot.checks || [], hydrationTenantId),
          hydrationTenantId
        );
        const recoveredInventory = recoverLocalInventoryFromSnapshot(
          inventory,
          filterRowsForTenant(snapshot.inventory || [], hydrationTenantId),
          hydrationTenantId
        );
        const recoveredBanks = recoverLocalRowsFromSnapshot(
          bankAccounts,
          filterRowsForTenant(snapshot.bankAccounts || [], hydrationTenantId),
          hydrationTenantId
        );
        const recoveredInstallments = recoverLocalRowsFromSnapshot(
          installments,
          filterRowsForTenant(snapshot.installments || [], hydrationTenantId),
          hydrationTenantId
        ).map(normalizeInstallment);
        const recoveredProjects = recoverLocalRowsFromSnapshot(
          projects,
          filterRowsForTenant(snapshotProjects, hydrationTenantId),
          hydrationTenantId
        );
        const recoveredEntries = dedupeAccountingEntriesByCanonicalId(recoverLocalRowsFromSnapshot(
          accountingEntries,
          filterRowsForTenant(snapshot.accountingEntries || [], hydrationTenantId),
          hydrationTenantId
        ));

        if (recoveredInvoices !== invoices) setInvoices(recoveredInvoices);
        if (recoveredTransactions !== transactions) setTransactions(recoveredTransactions);
        if (recoveredClients !== clients) setClients(recoveredClients);
        if (recoveredChecks !== checks) setChecks(recoveredChecks);
        if (recoveredInventory !== inventory) setInventory(recoveredInventory);
        if (recoveredBanks !== bankAccounts) setBankAccounts(recoveredBanks);
        if (recoveredInstallments !== installments) setInstallments(recoveredInstallments);
        if (recoveredProjects !== projects) setProjects(recoveredProjects);
        if (recoveredEntries !== accountingEntries) setAccountingEntries(recoveredEntries);

        const settingsTenantId = resolveTenantId();
        const hasLocalSettings =
          localStorage.getItem(`habino_settings_${settingsTenantId}`) !== null ||
          (settingsTenantId === 'tenant-main' && localStorage.getItem('habino_settings') !== null);
        if (snapshot.settings && settingsTenantId === 'tenant-main' && !hasLocalSettings) {
          setSettings(prev => ({ ...prev, ...snapshot.settings }));
        }
      } catch (err) {
        console.warn('IndexedDB initial hydration check error:', err);
      } finally {
        setIsLocalHydrationComplete(true);
      }
    }
    hydrateFromIndexedDBIfEmpty();
  }, []);

  // همگام‌سازی خودکار و اتمیک میان لایسنس سراسری و اشتراک چندمستأجری
  // جلوگیری از ناهماهنگی دوگانه وضعیت (Dual-License State Desynchronization Guard)
  useEffect(() => {
    if (!activeTenant || !currentUser) return;
    if (currentUser.role === 'super_admin' || currentUser.role === 'hubino_support') return;

    const currentSub = activeTenant.subscription;
    if (currentSub) {
      const expected = mapSubscriptionToLicenseInfo(
        currentSub,
        currentUser.fullName || activeTenant.ownerName || 'کاربر هابینو',
        license
      );
      if (
        license.status !== expected.status ||
        license.tier !== expected.tier ||
        license.expiresAt !== expected.expiresAt ||
        license.maxUsers !== expected.maxUsers
      ) {
        setLicense(expected);
      }
      return;
    }

    const isLicenseActive = license.status === 'active' && license.tier !== 'trial';
    if (isLicenseActive) {
      let targetPlan: SubscriptionPlanType = 'starter';
      let targetPlanName = 'پکیج پایه';
      let maxUsers = 2;

      if (license.tier === 'enterprise') {
        targetPlan = 'enterprise';
        targetPlanName = 'پکیج سازمانی + سیناپس';
        maxUsers = 99;
      } else if (license.tier === 'bazaar') {
        targetPlan = 'professional';
        targetPlanName = 'پکیج حرفه‌ای نسخه بازار';
        maxUsers = 99;
      } else if (license.tier === 'pro') {
        targetPlan = 'professional';
        targetPlanName = 'پکیج حرفه‌ای خدمات';
        maxUsers = 5;
      }

      const syncedSub: TenantSubscription = {
        plan: targetPlan,
        planNameFa: targetPlanName,
        status: 'active',
        maxUsers,
        expiresAt: license.expiresAt || '9999-12-31T23:59:59.999Z',
        activeAddons: []
      };

      const updatedTenant: Tenant = {
        ...activeTenant,
        subscription: syncedSub
      };

      const updatedTenants = availableTenants.map(t => (t.id === activeTenant.id ? updatedTenant : t));
      setAvailableTenants(updatedTenants);
      HabinoAuthEngine.saveTenants(updatedTenants);
    }
  }, [license.status, license.tier, license.expiresAt, activeTenant?.id, activeTenant?.subscription, currentUser?.id, currentUser?.role]);

  // Auth & RBAC Actions
  const login = async (identifier: string, password?: string): Promise<{ success: boolean; user?: AppUser; message: string }> => {
    const cleanId = identifier
      .replace(/[\u200B-\u200F\u202A-\u202E\uFEFF]/g, '')
      .trim()
      .toLowerCase();
    const authConfig = await syncSupabaseConfigWithServer();
    let foundUser = tenantUsers.find(
      u => u.email.toLowerCase() === cleanId || u.phone === cleanId || u.id === cleanId
    );

    if (authConfig.isConfigured) {
      const email = cleanId.includes('@') ? cleanId : (foundUser?.email || '');
      if (!email) {
        return {
          success: false,
          message: 'برای ورود از دستگاه جدید، ایمیل واقعی ثبت‌شده را وارد کنید؛ ورود با شماره فقط از دستگاه دارای پروفایل ذخیره‌شده ممکن است.'
        };
      }

      const { data: signInData, error: signInError } = await supabase.auth.signInWithPassword({
        email,
        password: password || ''
      });
      if (signInError || !signInData.user || !signInData.session) {
        const signInMessage = signInError?.message || '';
        const needsConfirmation = /email not confirmed|confirm your email|not confirmed/i.test(signInMessage);
        return {
          success: false,
          message: needsConfirmation
            ? 'ایمیل این حساب هنوز تأیید نشده است. لینک تأیید را بررسی کنید یا از مدیر سازمان درخواست تأیید دستی دهید.'
            : signInError?.code === 'invalid_credentials' ||
            /invalid login credentials/i.test(signInError?.message || '')
            ? 'ایمیل یا رمز عبور صحیح نیست. اگر حساب را اخیراً ثبت کرده‌اید یا رمز را به خاطر ندارید، از «فراموشی رمز عبور؟» برای تعیین رمز جدید استفاده کنید.'
            : signInError?.message || 'ورود به حساب احراز هویت ناموفق بود.'
        };
      }

      let authUser = signInData.user;
      let activeSession = signInData.session;
      const supportedRoles: UserRole[] = [
        'super_admin',
        'hubino_support',
        'tenant_owner',
        'tenant_accountant',
        'tenant_cashier',
        'tenant_inventory',
        'tenant_auditor'
      ];
      const tenantScopedRoles = new Set([
        'tenant_owner',
        'tenant_accountant',
        'tenant_cashier',
        'tenant_inventory',
        'tenant_auditor'
      ]);
      const currentRole = authUser.app_metadata?.role;
      const needsLegacyClaimSync =
        !supportedRoles.includes(currentRole as UserRole) ||
        (tenantScopedRoles.has(String(currentRole)) &&
          (!authUser.app_metadata?.tenant_id || authUser.app_metadata?.tenant_id === 'all'));

      if (needsLegacyClaimSync) {
        const syncResponse = await fetch('/api/auth/resolve-legacy-claims', {
          method: 'POST',
          headers: { Authorization: `Bearer ${activeSession.access_token}` }
        });
        const syncData = await syncResponse.json().catch(() => null);
        if (!syncResponse.ok || syncData?.success !== true) {
          await supabase.auth.signOut();
          return {
            success: false,
            message: syncData?.error || 'نقش یا شناسه مستأجر در claims امن حساب تنظیم نشده است؛ مدیر سامانه باید حساب را به مستأجر متصل کند.'
          };
        }
        const { data: refreshedData, error: refreshError } = await supabase.auth.refreshSession();
        if (refreshError || !refreshedData.user || !refreshedData.session) {
          await supabase.auth.signOut();
          return {
            success: false,
            message: 'به‌روزرسانی نشست امن پس از همگام‌سازی حساب ناموفق بود؛ لطفاً دوباره وارد شوید.'
          };
        }
        authUser = refreshedData.user;
        activeSession = refreshedData.session;
      }

      const roleValue = authUser.app_metadata?.role;
      if (!supportedRoles.includes(roleValue as UserRole)) {
        await supabase.auth.signOut();
        return {
          success: false,
          message: 'نقش امن حساب در Supabase تنظیم نشده است؛ مدیر سامانه باید app_metadata.role را برای این کاربر تعیین کند.'
        };
      }
      const role = roleValue as UserRole;

      if (role === 'super_admin' || role === 'hubino_support') {
        const configuredTier = (['founder', 'support', 'billing', 'sre'] as const).find(
          tier => tier === authUser.app_metadata?.admin_tier
        );
        const adminTier: AdminTier = role === 'super_admin'
          ? 'founder'
          : (configuredTier === 'billing' || configuredTier === 'sre' ? configuredTier : 'support');
        const platformTemplate = [...tenantUsers, ...DEFAULT_USERS].find(
          user => user.email.toLowerCase() === (authUser.email || email).toLowerCase() && user.role === role
        );
        foundUser = {
          ...(platformTemplate || {}),
          id: authUser.id,
          tenantId: authUser.app_metadata?.tenant_id || platformTemplate?.tenantId || 'tenant-main',
          email: authUser.email || email,
          phone: platformTemplate?.phone || authUser.user_metadata?.phone || '',
          fullName: platformTemplate?.fullName || authUser.user_metadata?.full_name || authUser.email || email,
          role,
          adminTier,
          permissions: ROLE_DEFAULT_PERMISSIONS[role],
          status: 'active',
          createdAt: platformTemplate?.createdAt || new Date().toISOString()
        };
        setLicense(defaultLicense);
      } else {
        const profileResponse = await fetch('/api/auth/profile', {
          headers: { Authorization: `Bearer ${activeSession.access_token}` }
        });
        const profileData = await profileResponse.json().catch(() => null);
        if (!profileResponse.ok || profileData?.success !== true) {
          const { error: signOutError } = await supabase.auth.signOut();
          return {
            success: false,
            message: `${profileData?.error || 'بازیابی اطلاعات حساب از پایگاه داده ناموفق بود.'}${signOutError ? ` خروج امن از نشست نیز ناموفق بود: ${signOutError.message}` : ''}`
          };
        }

        const remoteUser = profileData.user as AppUser;
        let remoteTenant = profileData.tenant as Tenant;
        if (
          !remoteUser ||
          !remoteTenant ||
          remoteUser.id !== authUser.id ||
          remoteUser.role !== role ||
          remoteUser.tenantId !== authUser.app_metadata?.tenant_id ||
          remoteTenant.id !== remoteUser.tenantId ||
          remoteUser.email.toLowerCase() !== (authUser.email || email).toLowerCase()
        ) {
          const { error: signOutError } = await supabase.auth.signOut();
          return {
            success: false,
            message: `پروفایل پایدار با claims امن نشست هم‌خوان نیست.${signOutError ? ` خروج از نشست ناموفق بود: ${signOutError.message}` : ''}`
          };
        }

        if (!remoteTenant.subscription || remoteTenant.subscription.status === 'trial') {
          const cachedTenant = availableTenants.find(tenant => tenant.id === remoteTenant.id);
          const cachedLicenseKey = cachedTenant?.subscription?.serialKey ||
            (activeTenantId === remoteTenant.id && license.status === 'active' ? license.licenseKey : '');
          if (/^HAB-[A-F0-9]{48}$/i.test(cachedLicenseKey)) {
            const { data: restoredLicense, error: restoreError } = await supabase.rpc('rpc_activate_habino_license', {
              p_tenant_id: remoteTenant.id,
              p_license_key: cachedLicenseKey,
              p_expected_plan: null
            });
            if (restoreError) {
              console.warn('Could not restore the cached tenant license:', restoreError.message);
            } else if (restoredLicense && ['starter', 'professional', 'enterprise'].includes(restoredLicense.plan)) {
              const restoredPlan = restoredLicense.plan as SubscriptionPlanType;
              const restoredPlanInfo = PLAN_LIMITS[restoredPlan];
              remoteTenant = {
                ...remoteTenant,
                subscription: {
                  plan: restoredPlan,
                  planNameFa: restoredPlanInfo.planNameFa,
                  status: 'active',
                  maxUsers: restoredPlanInfo.maxUsers,
                  expiresAt: restoredLicense.is_lifetime
                    ? '9999-12-31T23:59:59.999Z'
                    : (restoredLicense.expires_at || '9999-12-31T23:59:59.999Z'),
                  serialKey: cachedLicenseKey,
                  isLifetime: Boolean(restoredLicense.is_lifetime),
                  activeAddons: remoteTenant.subscription?.activeAddons || cachedTenant?.subscription?.activeAddons
                }
              };
            } else {
              console.warn('Could not restore the cached tenant license: invalid response from license service.');
            }
          }
        }

        foundUser = remoteUser;
        const updatedTenants = [...availableTenants.filter(tenant => tenant.id !== remoteTenant.id), remoteTenant];
        const updatedUsers = [...tenantUsers.filter(user => user.id !== remoteUser.id), remoteUser];
        setAvailableTenants(updatedTenants);
        setTenantUsers(updatedUsers);
        HabinoAuthEngine.saveTenants(updatedTenants);
        HabinoAuthEngine.saveUsers(updatedUsers);

        if (remoteTenant.subscription) {
          setLicense(prev => mapSubscriptionToLicenseInfo(
            remoteTenant.subscription!,
            remoteUser.fullName || remoteTenant.ownerName || 'کاربر هابینو',
            prev
          ));
        }
      }
    } else {
      if (!foundUser) {
        foundUser = DEFAULT_USERS.find(
          user => user.email.toLowerCase() === cleanId || user.phone === cleanId || user.id === cleanId
        );
        if (foundUser) {
          const updated = [...tenantUsers, foundUser];
          setTenantUsers(updated);
          HabinoAuthEngine.saveUsers(updated);
        }
      }

      if (!foundUser) {
        return {
          success: false,
          message: 'اطلاعات ورود (ایمیل یا شماره همراه یا کلمه عبور) صحیح نمی‌باشد. در صورت نداشتن حساب کاربری، لطفاً ثبت‌نام نمایید.'
        };
      }

      if (foundUser.status === 'disabled' || foundUser.status === 'suspended') {
        return {
          success: false,
          message: 'حساب کاربری شما غیرفعال است؛ لطفاً با مدیر سیستم تماس بگیرید.'
        };
      }

      const isPlatformUser = foundUser.role === 'super_admin' || foundUser.role === 'hubino_support';
      if (!import.meta.env.DEV && isPlatformUser && foundUser.email !== 'tehrani.smart51@gmail.com') {
        return {
          success: false,
          message: 'ورود مدیران سامانه نیازمند اتصال و احراز هویت Supabase است.'
        };
      }
    }

    if (!foundUser) {
      return {
        success: false,
        message: 'حساب کاربری فعال پیدا نشد.'
      };
    }

    setCurrentUser(foundUser);
    HabinoAuthEngine.saveCurrentUser(foundUser);
    setActiveTenantId(foundUser.tenantId);
    void recordSystemAuditEvent({
      action: 'APP_LOGIN',
      tenantId: foundUser.tenantId,
      resourceType: 'session',
      outcome: 'succeeded'
    });

    recordImmutableAuditEvent({
      action: 'USER_LOGIN',
      actorId: foundUser.id,
      actorRole: foundUser.role,
      tenantId: foundUser.tenantId,
      resourceType: 'session',
      resourceId: foundUser.id,
      correlationId: null,
      outcome: 'succeeded',
      reasonCode: `role=${foundUser.role}`,
      eventSource: 'application'
    });

    // 🔄 پایش فوری وضعیت ریست فکتوری و همگام‌سازی ابری پس از ورود موفق کاربر
    performAutoBootSyncRef.current?.(foundUser.tenantId).catch(() => {});

    HabinoAuthEngine.addAuditLog({
      userId: foundUser.id,
      userFullName: foundUser.fullName,
      tenantId: foundUser.tenantId,
      action: 'USER_LOGIN',
      resource: 'AuthPortal',
      details: `ورود موفق کاربر با نقش ${foundUser.role} به مستأجر ${foundUser.tenantId}`
    });
    setAuditLogs(HabinoAuthEngine.loadAuditLogs());

    return {
      success: true,
      user: foundUser,
      message: `خوش آمدید، ${foundUser.fullName}`
    };
  };

  const loginAsPredefined = async (roleOrKey: string): Promise<AppUser> => {
    if (!import.meta.env.DEV) {
      throw new Error('ورود آزمایشی نقش‌ها فقط در محیط توسعه مجاز است.');
    }
    if (getIsSupabaseConfigured()) {
      throw new Error('با پیکربندی Supabase، ورود آزمایشی محلی مجاز نیست؛ با ایمیل و رمز عبور حساب Supabase وارد شوید.');
    }

    let target = tenantUsers.find(u => u.role === roleOrKey || u.id === roleOrKey || u.email.includes(roleOrKey));
    if (!target) {
      target = DEFAULT_USERS.find(u => u.role === roleOrKey || u.id === roleOrKey) || DEFAULT_USERS[0];
    }

    setCurrentUser(target);
    HabinoAuthEngine.saveCurrentUser(target);
    setActiveTenantId(target.tenantId);

    // 🔄 پایش فوری وضعیت ریست فکتوری و همگام‌سازی ابری پس از تغییر نقش
    performAutoBootSyncRef.current?.(target.tenantId).catch(() => {});

    HabinoAuthEngine.addAuditLog({
      userId: target.id,
      userFullName: target.fullName,
      tenantId: target.tenantId,
      action: 'QUICK_ROLE_SWITCH',
      resource: 'RoleSwitcher',
      details: `سوییچ سریع به نقش ${target.role} (${target.fullName}) در مستأجر ${target.tenantId}`
    });
    setAuditLogs(HabinoAuthEngine.loadAuditLogs());

    return target;
  };

  const logout = async (): Promise<void> => {
    if (currentUser) {
      await recordSystemAuditEvent({
        action: 'APP_LOGOUT',
        tenantId: currentUser.tenantId,
        resourceType: 'session',
        outcome: 'succeeded'
      });
    }
    if (getIsSupabaseConfigured()) {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw new Error(`بررسی نشست احراز هویت ناموفق بود: ${sessionError.message}`);
      if (sessionData.session) {
        const { error: signOutError } = await supabase.auth.signOut();
        if (signOutError) throw new Error(`خروج از نشست امن ناموفق بود: ${signOutError.message}`);
      }
    }

    if (currentUser) {
      HabinoAuthEngine.addAuditLog({
        userId: currentUser.id,
        userFullName: currentUser.fullName,
        tenantId: currentUser.tenantId,
        action: 'USER_LOGOUT',
        resource: 'AuthPortal',
        details: `خروج موفق کاربر ${currentUser.fullName}`
      });
      setAuditLogs(HabinoAuthEngine.loadAuditLogs());
    }
    setCurrentUser(null);
    setImpersonationSession(null);
    setLicense(defaultLicense);
    localStorage.removeItem('habino_current_user');
  };

  const exitImpersonation = async (): Promise<void> => {
    if (!impersonationSession?.isActive) return;

    const targetTenantId = impersonationSession.targetTenantId;
    setActiveTenantId(impersonationSession.homeTenantId || currentUser?.tenantId || 'tenant-main');
    setImpersonationSession(null);
    await recordSystemAuditEvent({
      action: 'PLATFORM_IMPERSONATION_ENDED',
      tenantId: targetTenantId,
      resourceType: 'tenant',
      resourceId: targetTenantId,
      outcome: 'succeeded'
    });
  };

  const switchTenant = async (targetTenantId: string, reason?: string, tenantOverride?: Tenant): Promise<{ success: boolean; message: string }> => {
    if (!currentUser) {
      return { success: false, message: 'برای تغییر مستأجر ابتدا وارد حساب کاربری شوید.' };
    }

    const targetTenant = tenantOverride || availableTenants.find(t => t.id === targetTenantId);
    if (!targetTenant) {
      return { success: false, message: 'مستأجر موردنظر یافت نشد.' };
    }
    if (targetTenant.status === 'suspended') {
      if (impersonationSession?.isActive && targetTenantId === impersonationSession.targetTenantId) {
        await exitImpersonation();
      }
      return {
        success: false,
        message: 'فضای کاری این مستأجر تعلیق شده است و مشاهدهٔ پنل آن مجاز نیست. ابتدا وضعیت آن را تغییر دهید.'
      };
    }
    if (impersonationSession?.isActive) {
      if (targetTenantId === impersonationSession.targetTenantId) {
        return { success: true, message: 'مشاهدهٔ فقط‌خواندنی این مستأجر از قبل فعال است.' };
      }
      return {
        success: false,
        message: 'برای تغییر مستأجر، ابتدا از حالت مشاهده پشتیبانی خارج شوید.'
      };
    }

    // Permission check: super_admin can switch anywhere, otherwise user must belong to tenant
    const isPlatformOperator = currentUser.role === 'super_admin' || currentUser.role === 'hubino_support';
    const canImpersonate = currentUser.adminTier
      ? currentUser.adminTier === 'founder' || currentUser.adminTier === 'support'
      : isPlatformOperator;
    if (!isPlatformOperator && currentUser.tenantId !== targetTenantId) {
      return {
        success: false,
        message: 'شما دسترسی لازم برای ورود به این مستأجر سازمانی را ندارید. این دسترسی مخصوص ادمین ارشد است.'
      };
    }
    if (isPlatformOperator && targetTenantId !== currentUser.tenantId && !canImpersonate) {
      return { success: false, message: 'مشاهدهٔ مستأجر برای سطح دسترسی اپراتور شما مجاز نیست.' };
    }
    const homeTenantId = impersonationSession?.homeTenantId || currentUser.tenantId;
    if (canImpersonate && targetTenantId !== homeTenantId) {
      const emergencyReason = reason?.trim()
        .replace(/[^\p{L}\p{N}_ .،,:;()-]/gu, ' ')
        .replace(/\s+/g, ' ')
        .slice(0, 180);
      const startedAt = new Date();
      try {
        await startPlatformImpersonation(targetTenantId, emergencyReason);
      } catch (error) {
        return {
          success: false,
          message: error instanceof Error
            ? `ثبت ممیزی دسترسی پشتیبانی ناموفق بود؛ ورود لغو شد: ${error.message}`
            : 'ثبت ممیزی دسترسی پشتیبانی ناموفق بود؛ ورود لغو شد.'
        };
      }
      setImpersonationSession({
        isActive: true,
        targetTenantId,
        homeTenantId,
        startedAt: startedAt.toISOString(),
        expiresAt: new Date(startedAt.getTime() + 30 * 60 * 1000).toISOString(),
        readOnly: true,
        reason: emergencyReason || undefined
      });
    } else if (targetTenantId === homeTenantId) {
      setImpersonationSession(null);
    }

    const nextTenants = availableTenants.some(tenant => tenant.id === targetTenantId)
      ? availableTenants
      : [...availableTenants, targetTenant];
    if (nextTenants !== availableTenants) {
      const mergedTenants = nextTenants;
      setAvailableTenants(mergedTenants);
      HabinoAuthEngine.saveTenants(mergedTenants);
    }
    setActiveTenantId(targetTenantId);
    const tenantSpecific = loadTenantSettings(resolveTenantId(targetTenantId), nextTenants);
    setSettings(tenantSpecific);
    void recordSystemAuditEvent({
      action: 'TENANT_SWITCHED',
      tenantId: targetTenantId,
      resourceType: 'tenant',
      resourceId: targetTenantId,
      outcome: 'succeeded'
    });

    // 🔄 پایش فوری وضعیت ریست فکتوری و همگام‌سازی ابری پس از تغییر مستأجر
    performAutoBootSyncRef.current?.(targetTenantId, {
      readOnly: isPlatformOperator && targetTenantId !== homeTenantId
    }).catch(() => {});

    if (currentUser) {
      HabinoAuthEngine.addAuditLog({
        userId: currentUser.id,
        userFullName: currentUser.fullName,
        tenantId: targetTenantId,
        action: 'TENANT_SWITCH',
        resource: 'MultiTenantWorkspace',
        details: `انتقال فضای کاری به مستأجر: ${targetTenant.name} (${targetTenant.slug})`
      });
      setAuditLogs(HabinoAuthEngine.loadAuditLogs());
    }

    return {
      success: true,
      message: `فضای کاری به «${targetTenant.name}» منتقل شد.`
    };
  };

  const updatePlatformTenantAccount = async (
    tenantId: string,
    updates: Pick<Tenant, 'name' | 'ownerName' | 'ownerEmail' | 'ownerPhone' | 'guildType' | 'status'>
  ): Promise<{ success: boolean; message: string }> => {
    if (currentUser?.role !== 'super_admin' || (currentUser.adminTier && currentUser.adminTier !== 'founder')) {
      return { success: false, message: 'ویرایش فضای کاری فقط برای سوپرادمین مجاز است.' };
    }
    const mutationPermission = canMutateData('update');
    if (!mutationPermission.allowed) {
      return { success: false, message: mutationPermission.reasonFa || 'ویرایش در حالت مشاهده فقط‌خواندنی مجاز نیست.' };
    }

    const existingTenant = availableTenants.find(tenant => tenant.id === tenantId);
    const { data: sessionData } = await supabase.auth.getSession();
    let accessToken = sessionData.session?.access_token || '';
    const expiresAtMs = (sessionData.session?.expires_at || 0) * 1000;
    if (!accessToken || (expiresAtMs > 0 && expiresAtMs - Date.now() < 60_000)) {
      const { data: refreshed } = await supabase.auth.refreshSession();
      accessToken = refreshed.session?.access_token || accessToken;
    }
    if (!accessToken) {
      return {
        success: false,
        message: 'نشست امنیتی مدیریت هنوز فعال نشده است؛ از دکمه «ورود / تغییر حساب» دوباره وارد شوید.'
      };
    }

    const runUpdateRequest = (token: string) =>
      fetch(`/api/admin/tenants/${encodeURIComponent(tenantId)}`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          name: updates.name,
          ownerName: updates.ownerName,
          ownerEmail: updates.ownerEmail,
          ownerPhone: updates.ownerPhone || '',
          guildType: updates.guildType,
          status: updates.status
        })
      });

    let response = await runUpdateRequest(accessToken);
    if (response.status === 401) {
      const { data: refreshed } = await supabase.auth.refreshSession();
      if (refreshed.session?.access_token) {
        response = await runUpdateRequest(refreshed.session.access_token);
      }
    }
    const payload = await response.json().catch(() => null);
    if (!response.ok || payload?.success !== true || !payload?.tenant) {
      return {
        success: false,
        message: `ذخیرهٔ فضای کاری ناموفق بود: ${payload?.error || `HTTP ${response.status}`}`
      };
    }

    const data = payload.tenant;
    const metadata = data.metadata && typeof data.metadata === 'object'
      ? { ...existingTenant?.metadata, ...data.metadata }
      : existingTenant?.metadata || {};
    const updatedTenant: Tenant = {
      ...(existingTenant || {
        id: tenantId,
        slug: data.slug || tenantId,
        createdAt: data.created_at || new Date().toISOString()
      }),
      name: data.name,
      ownerName: data.owner_name,
      ownerEmail: data.owner_email,
      ownerPhone: data.owner_phone || metadata.phone || '',
      guildType: data.guild_type,
      status: data.status,
      metadata
    };
    const updatedTenants = existingTenant
      ? availableTenants.map(tenant => tenant.id === tenantId ? updatedTenant : tenant)
      : [...availableTenants, updatedTenant];
    setAvailableTenants(updatedTenants);
    HabinoAuthEngine.saveTenants(updatedTenants);

    const syncNotice = payload.synced ? ' و دسترسی ورود حساب مالک نیز همگام‌سازی شد' : '';
    return { success: true, message: `تغییرات فضای کاری «${updatedTenant.name}» ذخیره شد${syncNotice}.` };
  };

  const refreshTenantUsers = async (tenantId: string = activeTenantId): Promise<AppUser[]> => {
    const { data: { session }, error: sessionError } = await supabase.auth.getSession();
    if (sessionError) throw new Error(`بررسی نشست مدیریت اعضا ناموفق بود: ${sessionError.message}`);
    if (!session?.access_token) throw new Error('برای دریافت اعضای سازمان ابتدا با حساب مدیر وارد شوید.');

    let response: Response;
    try {
      response = await fetch(`/api/auth/tenant-users?tenantId=${encodeURIComponent(tenantId)}`, {
        headers: { Authorization: `Bearer ${session.access_token}` }
      });
    } catch (error) {
      if (error instanceof TypeError) {
        throw new Error('ارتباط با سرور برای دریافت اعضای سازمان برقرار نشد. اتصال اینترنت و اجرای سامانه را بررسی کنید.');
      }
      throw error;
    }
    const responseData = await response.json().catch(() => null);
    if (!response.ok || responseData?.success !== true || !Array.isArray(responseData.users)) {
      throw new Error(responseData?.error || 'دریافت اعضای پایدار سازمان ناموفق بود.');
    }

    const remoteUsers = responseData.users as AppUser[];
    const updatedUsers = [...tenantUsers.filter(user => user.tenantId !== tenantId), ...remoteUsers];
    setTenantUsers(updatedUsers);
    HabinoAuthEngine.saveUsers(updatedUsers);
    if (tenantId === activeTenantId && (responseData.rolePermissionTemplates || responseData.roleDashboardWidgetTemplates)) {
      const updatedTenants = availableTenants.map(tenant => tenant.id === tenantId
        ? {
            ...tenant,
            metadata: {
              ...tenant.metadata,
              ...(responseData.rolePermissionTemplates
                ? { rolePermissionTemplates: responseData.rolePermissionTemplates }
                : {}),
              ...(responseData.roleDashboardWidgetTemplates
                ? { roleDashboardWidgetTemplates: responseData.roleDashboardWidgetTemplates }
                : {})
            }
          }
        : tenant);
      setAvailableTenants(updatedTenants);
      HabinoAuthEngine.saveTenants(updatedTenants);
    }
    return remoteUsers;
  };

  const createTenantUser = async (
    userData: Omit<AppUser, 'id' | 'createdAt'> & { creationMode?: 'invite' | 'manual'; password?: string }
  ): Promise<AppUser> => {
    assertCanMutateData('create');
    if (currentUser?.role !== 'tenant_owner' || currentUser.tenantId !== userData.tenantId) {
      throw new Error('فقط مالک همان مستأجر می‌تواند عضو جدید ایجاد کند.');
    }
    const { data: { session }, error: sessionError } = await supabase.auth.getSession();
    if (sessionError) throw new Error(`بررسی نشست دعوت عضو ناموفق بود: ${sessionError.message}`);
    if (!session?.access_token) throw new Error('برای دعوت عضو، ابتدا با حساب مدیر سازمان وارد شوید.');

    const response = await fetch('/api/auth/tenant-users/invitations', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${session.access_token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        tenantId: userData.tenantId,
        email: userData.email,
        phone: userData.phone,
        fullName: userData.fullName,
        role: userData.role,
        permissions: userData.permissions,
        permissionsCustomized: userData.permissionsCustomized === true,
        notes: userData.notes,
        creationMode: userData.creationMode || 'invite',
        password: userData.password
      })
    });
    const responseData = await response.json().catch(() => null);
    if (!response.ok || responseData?.success !== true || !responseData.user) {
      throw new Error(responseData?.error || 'دعوت عضو سازمان ناموفق بود.');
    }

    const newUser = responseData.user as AppUser;
    const updated = [newUser, ...tenantUsers.filter(user => user.id !== newUser.id)];
    setTenantUsers(updated);
    HabinoAuthEngine.saveUsers(updated);

    if (currentUser) {
      void recordSystemAuditEvent({
        action: 'USER_CREATED',
        tenantId: userData.tenantId,
        resourceType: 'user',
        resourceId: newUser.email,
        reasonCode: newUser.role.toUpperCase(),
        outcome: 'succeeded'
      });
      HabinoAuthEngine.addAuditLog({
        userId: currentUser.id,
        userFullName: currentUser.fullName,
        tenantId: userData.tenantId,
        action: 'USER_CREATED',
        resource: 'UserManagement',
        details: `ثبت کاربر جدید: ${newUser.fullName} (${newUser.email}) با نقش ${newUser.role}`
      });
      setAuditLogs(HabinoAuthEngine.loadAuditLogs());
    }

    return newUser;
  };

  const updateTenantUser = async (id: string, updates: Partial<AppUser>): Promise<void> => {
    assertCanMutateData('update');
    const targetUser = tenantUsers.find(user => user.id === id);
    const editableRoles = new Set<UserRole>([
      'tenant_accountant',
      'tenant_cashier',
      'tenant_inventory',
      'tenant_auditor'
    ]);
    const statusUpdate = updates.status;
    const roleUpdate = updates.role;
    const profileUpdateRequested = updates.fullName !== undefined || updates.phone !== undefined || updates.notes !== undefined;
    if (
      currentUser?.role !== 'tenant_owner' ||
      !targetUser ||
      targetUser.tenantId !== currentUser.tenantId ||
      targetUser.role === 'tenant_owner' ||
      (statusUpdate !== undefined && statusUpdate !== 'active' && statusUpdate !== 'disabled' && statusUpdate !== 'suspended') ||
      (roleUpdate !== undefined && (!editableRoles.has(roleUpdate) || roleUpdate === targetUser.role)) ||
      (!statusUpdate && !roleUpdate && !profileUpdateRequested)
    ) {
      throw new Error('عضو یا وضعیت جدید معتبر نیست.');
    }

    const { data: { session }, error: sessionError } = await supabase.auth.getSession();
    if (sessionError) throw new Error(`بررسی نشست تغییر وضعیت عضو ناموفق بود: ${sessionError.message}`);
    if (!session?.access_token) throw new Error('برای تغییر وضعیت اعضا ابتدا با حساب مدیر وارد شوید.');

    const response = await fetch(`/api/auth/tenant-users/${encodeURIComponent(id)}/status`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${session.access_token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        tenantId: targetUser.tenantId,
        ...(statusUpdate !== undefined ? { status: statusUpdate } : {}),
        ...(roleUpdate !== undefined ? { role: roleUpdate } : {}),
        ...(updates.fullName !== undefined ? { fullName: updates.fullName } : {}),
        ...(updates.phone !== undefined ? { phone: updates.phone } : {}),
        ...(updates.notes !== undefined ? { notes: updates.notes } : {})
      })
    });
    const responseData = await response.json().catch(() => null);
    if (!response.ok || responseData?.success !== true || !responseData.user) {
      throw new Error(responseData?.error || 'ذخیره وضعیت عضو ناموفق بود.');
    }

    const updatedUser = responseData.user as AppUser;
    const updated = tenantUsers.map(user => user.id === id ? updatedUser : user);
    setTenantUsers(updated);
    HabinoAuthEngine.saveUsers(updated);

    if (currentUser && currentUser.id === id) {
      setCurrentUser(updatedUser);
      HabinoAuthEngine.saveCurrentUser(updatedUser);
    }
  };

  const patchCurrentUser = useCallback((patch: Partial<AppUser>) => {
    setCurrentUser(prev => {
      if (!prev) return prev;
      const next: AppUser = { ...prev, ...patch };
      HabinoAuthEngine.saveCurrentUser(next);
      return next;
    });
    const activeId = currentUser?.id;
    if (activeId) {
      setTenantUsers(prevUsers => {
        const updated = prevUsers.map(user => (user.id === activeId ? { ...user, ...patch } : user));
        HabinoAuthEngine.saveUsers(updated);
        return updated;
      });
    }
  }, [currentUser?.id]);

  const updateTenantUserPermissions = async (
    id: string,
    permissions: UserPermission[],
    customized: boolean
  ): Promise<void> => {
    const targetUser = tenantUsers.find(user => user.id === id);
    if (
      currentUser?.role !== 'tenant_owner' ||
      !targetUser ||
      targetUser.tenantId !== currentUser.tenantId ||
      targetUser.role === 'tenant_owner'
    ) {
      throw new Error('فقط مالک همان مستأجر می‌تواند مجوزهای این عضو را تغییر دهد.');
    }
    const { data: { session }, error: sessionError } = await supabase.auth.getSession();
    if (sessionError) throw new Error(`بررسی نشست تغییر مجوزهای عضو ناموفق بود: ${sessionError.message}`);
    if (!session?.access_token) throw new Error('برای تغییر مجوزهای اعضا ابتدا با حساب مالک وارد شوید.');

    const response = await fetch(`/api/auth/tenant-users/${encodeURIComponent(id)}/permissions`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${session.access_token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        tenantId: targetUser.tenantId,
        permissions,
        permissionsCustomized: customized
      })
    });
    const responseData = await response.json().catch(() => null);
    if (!response.ok || responseData?.success !== true || !responseData.user) {
      throw new Error(responseData?.error || 'ذخیره مجوزهای عضو ناموفق بود.');
    }

    const updatedUser = responseData.user as AppUser;
    const updatedUsers = tenantUsers.map(user => user.id === id ? updatedUser : user);
    setTenantUsers(updatedUsers);
    HabinoAuthEngine.saveUsers(updatedUsers);
    void recordSystemAuditEvent({
      action: 'USER_PERMISSIONS_UPDATED',
      tenantId: targetUser.tenantId,
      resourceType: 'user',
      resourceId: targetUser.id,
      reasonCode: customized ? 'CUSTOM_PERMISSIONS' : 'ROLE_DEFAULTS',
      outcome: 'succeeded'
    });
  };

  const updateTenantRolePermissionTemplates = async (
    templates: NonNullable<Tenant['metadata']['rolePermissionTemplates']>
  ): Promise<void> => {
    if (currentUser?.role !== 'tenant_owner' || currentUser.tenantId !== activeTenantId) {
      throw new Error('فقط مالک همان مستأجر می‌تواند الگوهای نقش را تغییر دهد.');
    }
    const { data: { session }, error: sessionError } = await supabase.auth.getSession();
    if (sessionError) throw new Error(`بررسی نشست ذخیره الگوهای نقش ناموفق بود: ${sessionError.message}`);
    if (!session?.access_token) throw new Error('برای ذخیره الگوهای نقش ابتدا با حساب مالک وارد شوید.');

    const response = await fetch('/api/auth/tenant-role-permissions', {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${session.access_token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ tenantId: activeTenantId, rolePermissionTemplates: templates })
    });
    const responseData = await response.json().catch(() => null);
    if (!response.ok || responseData?.success !== true || !responseData.rolePermissionTemplates) {
      throw new Error(responseData?.error || 'ذخیره الگوهای نقش ناموفق بود.');
    }

    const savedTemplates = responseData.rolePermissionTemplates as NonNullable<Tenant['metadata']['rolePermissionTemplates']>;
    const updatedTenants = availableTenants.map(tenant => tenant.id === activeTenantId
      ? { ...tenant, metadata: { ...tenant.metadata, rolePermissionTemplates: savedTemplates } }
      : tenant);
    setAvailableTenants(updatedTenants);
    HabinoAuthEngine.saveTenants(updatedTenants);
    const updatedUsers = tenantUsers.map(user => (
      user.tenantId === activeTenantId && user.permissionsCustomized !== true && user.role !== 'tenant_owner'
        ? { ...user, permissions: savedTemplates[user.role as keyof typeof savedTemplates] || user.permissions }
        : user
    ));
    setTenantUsers(updatedUsers);
    HabinoAuthEngine.saveUsers(updatedUsers);
    void recordSystemAuditEvent({
      action: 'ROLE_PERMISSION_TEMPLATE_UPDATED',
      tenantId: activeTenantId,
      resourceType: 'tenant',
      resourceId: activeTenantId,
      reasonCode: 'OWNER_APPROVED_ROLE_TEMPLATE',
      outcome: 'succeeded'
    });
  };

  const updateTenantRoleDashboardWidgetTemplates = async (
    templates: NonNullable<Tenant['metadata']['roleDashboardWidgetTemplates']>
  ): Promise<void> => {
    if (currentUser?.role !== 'tenant_owner' || currentUser.tenantId !== activeTenantId) {
      throw new Error('فقط مالک همان مستأجر می‌تواند الگوی داشبورد نقش‌ها را تغییر دهد.');
    }
    const { data: { session }, error: sessionError } = await supabase.auth.getSession();
    if (sessionError) throw new Error(`بررسی نشست ذخیره داشبورد ناموفق بود: ${sessionError.message}`);
    if (!session?.access_token) throw new Error('برای ذخیره چیدمان نقش‌ها ابتدا با حساب مالک وارد شوید.');

    const response = await fetch('/api/auth/tenant-role-permissions', {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${session.access_token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ tenantId: activeTenantId, roleDashboardWidgetTemplates: templates })
    });
    const responseData = await response.json().catch(() => null);
    if (!response.ok || responseData?.success !== true || !responseData.roleDashboardWidgetTemplates) {
      throw new Error(responseData?.error || 'ذخیره الگوی داشبورد نقش‌ها ناموفق بود.');
    }

    const savedTemplates = responseData.roleDashboardWidgetTemplates as NonNullable<Tenant['metadata']['roleDashboardWidgetTemplates']>;
    const updatedTenants = availableTenants.map(tenant => tenant.id === activeTenantId
      ? { ...tenant, metadata: { ...tenant.metadata, roleDashboardWidgetTemplates: savedTemplates } }
      : tenant);
    setAvailableTenants(updatedTenants);
    HabinoAuthEngine.saveTenants(updatedTenants);
    void recordSystemAuditEvent({
      action: 'ROLE_DASHBOARD_TEMPLATE_UPDATED',
      tenantId: activeTenantId,
      resourceType: 'tenant',
      resourceId: activeTenantId,
      reasonCode: 'OWNER_APPROVED_DASHBOARD_TEMPLATE',
      outcome: 'succeeded'
    });
  };

  const deleteTenantUser = async (id: string): Promise<void> => {
    assertCanMutateData('delete');
    const targetUser = tenantUsers.find(user => user.id === id);
    if (
      currentUser?.role !== 'tenant_owner' ||
      !targetUser ||
      targetUser.tenantId !== currentUser.tenantId ||
      targetUser.role === 'tenant_owner'
    ) {
      throw new Error('فقط مالک همان مستأجر می‌تواند این عضو را حذف کند.');
    }

    const { data: { session }, error: sessionError } = await supabase.auth.getSession();
    if (sessionError) throw new Error(`بررسی نشست حذف عضو ناموفق بود: ${sessionError.message}`);
    if (!session?.access_token) throw new Error('برای حذف اعضا ابتدا با حساب مدیر وارد شوید.');

    const response = await fetch(
      `/api/auth/tenant-users/${encodeURIComponent(id)}?tenantId=${encodeURIComponent(targetUser.tenantId)}`,
      {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${session.access_token}` }
      }
    );
    const responseData = await response.json().catch(() => null);
    if (!response.ok || responseData?.success !== true) {
      throw new Error(responseData?.error || 'حذف عضو سازمان ناموفق بود.');
    }

    const updated = tenantUsers.filter(user => user.id !== id);
    setTenantUsers(updated);
    HabinoAuthEngine.saveUsers(updated);

    if (currentUser) {
      HabinoAuthEngine.addAuditLog({
        userId: currentUser.id,
        userFullName: currentUser.fullName,
        tenantId: activeTenantId,
        action: 'USER_DELETED',
        resource: 'UserManagement',
        details: `حذف کاربر با شناسه: ${id}`
      });
      setAuditLogs(HabinoAuthEngine.loadAuditLogs());
    }
  };

  const recordImmutableAuditEvent = (event: Omit<SystemAuditLog, 'id' | 'timestamp'>) => {
    const newLog: SystemAuditLog = {
      ...event,
      id: `sys-audit-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
      timestamp: new Date().toISOString()
    };
    setSystemAuditLogs(prev => [...prev, newLog]);
  };

  const hasPermission = (permission: UserPermission): boolean => {
    return HabinoAuthEngine.hasPermission(currentUser, permission);
  };

  const canAccessModule = (
    moduleId: string,
    options?: { isImpersonatingReadOnly?: boolean }
  ): { allowed: boolean; reasonFa?: string; gateType?: 'plan' | 'role' | 'platform' | 'release'; requiredPlan?: SubscriptionPlanType } => {
    return HabinoAuthEngine.canAccessModule(currentUser, moduleId, activeTenant, {
      isImpersonatingReadOnly: options?.isImpersonatingReadOnly ??
        (impersonationSession?.isActive === true && impersonationSession.readOnly)
    });
  };

  const canMutateData = (action: 'create' | 'update' | 'delete'): { allowed: boolean; reasonFa?: string } => {
    return HabinoAuthEngine.canMutateData(currentUser, action, {
      isImpersonatingReadOnly: impersonationSession?.isActive === true && impersonationSession.readOnly
    });
  };

  const assertCanMutateData = (action: 'create' | 'update' | 'delete'): void => {
    const permission = canMutateData(action);
    if (!permission.allowed) {
      throw new Error(permission.reasonFa || 'این عملیات در دسترس نیست.');
    }
  };

  const upgradeTenantSubscription = async (plan: SubscriptionPlanType, serialKey?: string): Promise<{ success: boolean; message: string }> => {
    if (!serialKey?.trim()) {
      return { success: false, message: 'ارتقای پلن فقط با کلید لایسنس تأییدشده از سرویس امن امکان‌پذیر است.' };
    }
    return activateLicense(serialKey, undefined, plan);
  };

  const extendTenantTrial = async (tenantId: string, days: number): Promise<{ success: boolean; message: string }> => {
    if (currentUser?.role !== 'super_admin') {
      return { success: false, message: 'تمدید دوره آزمایشی فقط برای سوپرادمین مجاز است.' };
    }
    if (!Number.isInteger(days) || days < 1 || days > 365) {
      return { success: false, message: 'مدت تمدید باید عددی صحیح بین ۱ تا ۳۶۵ روز باشد.' };
    }

    const tenantToUpdate = availableTenants.find(t => t.id === tenantId);
    if (!tenantToUpdate) {
      return { success: false, message: 'مستأجر مقصد یافت نشد.' };
    }

    const subscription = tenantToUpdate.subscription || {
      plan: 'starter' as const,
      planNameFa: PLAN_LIMITS.starter.planNameFa,
      status: 'trial' as const,
      maxUsers: PLAN_LIMITS.starter.maxUsers,
      expiresAt: new Date().toISOString()
    };
    const trialDaysRemaining = (subscription.trialDaysRemaining || 0) + days;
    const updatedTenant: Tenant = {
      ...tenantToUpdate,
      subscription: {
        ...subscription,
        trialDaysRemaining,
        trialEndsAt: new Date(Date.now() + trialDaysRemaining * 24 * 60 * 60 * 1000).toISOString(),
        isSuspended: false,
        status: 'trial'
      }
    };
    const updatedTenants = availableTenants.map(t => t.id === tenantId ? updatedTenant : t);
    setAvailableTenants(updatedTenants);
    HabinoAuthEngine.saveTenants(updatedTenants);
    HabinoAuthEngine.addAuditLog({
      userId: currentUser.id,
      userFullName: currentUser.fullName,
      tenantId,
      action: 'TRIAL_EXTENDED',
      resource: 'LicenseManagement',
      details: `تمدید دوره آزمایشی ${tenantToUpdate.name} به مدت ${days} روز`
    });
    setAuditLogs(HabinoAuthEngine.loadAuditLogs());

    return {
      success: true,
      message: `دوره آزمایشی مستأجر «${tenantToUpdate.name}» به مدت ${days} روز تمدید و ذخیره شد.`
    };
  };

  const activateAddon = async (addonId: string, serialKey?: string, targetTenantId: string = activeTenant.id): Promise<{ success: boolean; message: string }> => {
    const tenantToUpdate = availableTenants.find(t => t.id === targetTenantId);
    if (!tenantToUpdate) {
      return { success: false, message: 'مستأجر مقصد یافت نشد.' };
    }
    if (targetTenantId !== activeTenant.id) {
      return { success: false, message: 'برای جلوگیری از ثبت اشتباه، مشتری باید افزونه را در فضای کاری خودش فعال کند.' };
    }
    const addon = HABINO_ADDONS.find(a => a.id === addonId);
    if (!addon) {
      return { success: false, message: 'افزونه مورد نظر در کاتالوگ هابینو یافت نشد.' };
    }
    if (addon.status === 'coming_soon') {
      return {
        success: false,
        message: `افزونه «${addon.title}» طبق مصوبه در فاز آینده منتشر خواهد شد.`
      };
    }

        const currentAddons = tenantToUpdate.subscription?.activeAddons || [];
    if (currentAddons.includes(addonId)) {
      return { success: true, message: `افزونه «${addon.title}» پیش‌تر فعال شده است.` };
    }

    if (!serialKey?.trim()) {
      return { success: false, message: 'کلید صادرشده افزونه وارد نشده است.' };
    }

    if (!getSupabaseConfig().isConfigured) {
      return { success: false, message: 'فعال‌سازی افزونه به سرویس امن هابینو نیاز دارد؛ حالت محلی نمی‌تواند اعتبار کلید را تأیید کند.' };
    }
    const { data, error } = await supabase.rpc('rpc_activate_habino_addon_license', {
      p_tenant_id: targetTenantId,
      p_addon_id: addonId,
      p_license_key: serialKey.trim()
    });
    if (error) {
      return { success: false, message: `اعتبارسنجی افزونه ناموفق بود: ${error.message}` };
    }
    if (data?.addon_id !== addonId) {
      return { success: false, message: 'پاسخ سرویس اعتبارسنجی افزونه نامعتبر است.' };
    }

    let syncedSub: TenantSubscription | null = null;
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData.session?.access_token;
      if (accessToken) {
        const syncRes = await fetch('/api/licenses/sync', {
          method: 'POST',
          headers: { Authorization: `Bearer ${accessToken}` }
        });
        const syncJson = await syncRes.json().catch(() => null);
        if (syncRes.ok && syncJson?.success && syncJson.subscription) {
          syncedSub = syncJson.subscription as TenantSubscription;
        }
      }
    } catch {
      // Fallback to local updatedSub below
    }

    const updatedSub: TenantSubscription = syncedSub || {
      ...(tenantToUpdate.subscription || {
        plan: 'starter',
        planNameFa: 'پکیج پایه',
        status: 'active',
        maxUsers: 2,
        expiresAt: '9999-12-31T23:59:59.999Z'
      }),
      activeAddons: Array.from(new Set([...currentAddons, addonId]))
    };

    const updatedTenant: Tenant = {
      ...tenantToUpdate,
      subscription: updatedSub
    };

    const updatedTenants = availableTenants.map(t => (t.id === targetTenantId ? updatedTenant : t));
    setAvailableTenants(updatedTenants);
    HabinoAuthEngine.saveTenants(updatedTenants);

    if (currentUser) {
      HabinoAuthEngine.addAuditLog({
        userId: currentUser.id,
        userFullName: currentUser.fullName,
                tenantId: targetTenantId,
        action: 'LICENSE_UPGRADED',
        resource: 'LicenseManagement',
                details: `فعال‌سازی افزونه ${addon.title} برای ${tenantToUpdate.name}`
      });
      setAuditLogs(HabinoAuthEngine.loadAuditLogs());
    }

    return {
      success: true,
      message: `افزونه «${addon.title}» با موفقیت فعال شد.`
    };
  };

  const hasAddon = (addonId: string): boolean => {
    const addon = HABINO_ADDONS.find(item => item.id === addonId);
    if (!addon || addon.status === 'coming_soon') return false;
    if (license.tier === 'enterprise') return true;
    return (activeTenant.subscription?.activeAddons || []).includes(addonId);
  };

  const registerTenant = async (input: RegisterTenantInput): Promise<{ success: boolean; message: string; tenant?: Tenant; user?: AppUser }> => {
    if (!getIsSupabaseConfigured()) {
      return {
        success: false,
        message: 'ثبت‌نام پایدار ممکن نیست؛ ابتدا اتصال Supabase را در تنظیمات سامانه فعال کنید.'
      };
    }
    if (!input.email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email.trim())) {
      return { success: false, message: 'ایمیل واقعی و معتبر برای ثبت‌نام الزامی است.' };
    }
    if (!input.password || input.password.length < 8) {
      return { success: false, message: 'کلمه عبور باید حداقل ۸ کاراکتر باشد.' };
    }

    try {
      const response = await fetch('/api/auth/register-tenant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...input, email: input.email.trim().toLowerCase(), plan: 'starter', isTrial: true })
      });
      const responseData = await response.json().catch(() => null);
      if (!response.ok || responseData?.success !== true || !responseData.tenant || !responseData.user) {
        return {
          success: false,
          message: responseData?.error || 'ثبت‌نام در سرویس پایدار ناموفق بود.'
        };
      }

      const tenant = responseData.tenant as Tenant;
      const ownerUser = responseData.user as AppUser;
      const updatedTenants = [...availableTenants.filter(item => item.id !== tenant.id), tenant];
      const updatedUsers = [...tenantUsers.filter(item => item.id !== ownerUser.id), ownerUser];
      setAvailableTenants(updatedTenants);
      setTenantUsers(updatedUsers);
      HabinoAuthEngine.saveTenants(updatedTenants);
      HabinoAuthEngine.saveUsers(updatedUsers);
      setActiveTenantId(tenant.id);

      const loginResult = await login(ownerUser.email, input.password);
      if (!loginResult.success) {
        return {
          success: false,
          tenant,
          user: ownerUser,
          message: `حساب و مستأجر در پایگاه داده ایجاد شدند، اما ورود خودکار انجام نشد. از صفحه ورود با ایمیل ${ownerUser.email} وارد شوید. جزئیات: ${loginResult.message}`
        };
      }

      recordImmutableAuditEvent({
        action: 'TENANT_CREATED',
        actorId: ownerUser.id,
        actorRole: ownerUser.role,
        tenantId: tenant.id,
        resourceType: 'tenant',
        resourceId: tenant.id,
        correlationId: null,
        outcome: 'succeeded',
        reasonCode: `plan=starter, trial=true`,
        eventSource: 'application'
      });

      return {
        success: true,
        message: `حساب پایدار و مستأجر «${tenant.name}» ساخته شد؛ دوره هدیه ۳۰ روزه فعال است.`,
        tenant,
        user: ownerUser
      };
    } catch (error) {
      return {
        success: false,
        message: `ارتباط با سرویس ثبت‌نام برقرار نشد: ${error instanceof Error ? error.message : String(error)}`
      };
    }
  };

  useEffect(() => {
    triggerDailyAutoBackup({
      invoices,
      checks,
      transactions,
      clients,
      inventory,
      installments,
      bankAccounts,
      projects,
      accountingEntries,
      settings,
      license
    });
  }, [invoices, checks, transactions, clients, inventory, installments, bankAccounts, projects, accountingEntries, settings, license]);

  const resolveInvoiceTenant = (clientId?: string, invoiceTenantId?: string): string => {
    const clientMap = new Map<string, Client>();
    (financialStateRef.current.clients || []).forEach(c => { if (c?.id) clientMap.set(c.id, c); });
    (clients || []).forEach(c => { if (c?.id) clientMap.set(c.id, c); });
    const mergedClients = Array.from(clientMap.values());
    const targetClient = clientId ? mergedClients.find(client => client.id === clientId) : undefined;
    return resolveInvoiceTenantId({
      isSuperAdmin: currentUser?.role === 'super_admin',
      activeTenantId,
      userTenantId: currentUser?.tenantId,
      clientTenantId: targetClient?.tenantId,
      invoiceTenantId
    });
  };

  const scheduleSilentCrossModuleWatchdog = (tenantId: string, triggerAction: string) => {
    const resolvedTenant = tenantId && tenantId !== 'all' ? tenantId : resolveTenantId();
    const snapshot = financialStateRef.current;
    const triggerTask = () => {
      try {
        const floatingTafsilis = getUnifiedFloatingTafsiliList(snapshot.clients || [], resolvedTenant);
        evaluateSilentCrossModuleWatchdog(
          {
            tenantId: resolvedTenant,
            invoices: snapshot.invoices || [],
            transactions: snapshot.transactions || [],
            checks: snapshot.checks || [],
            inventory: snapshot.inventory || [],
            bankAccounts: snapshot.bankAccounts || [],
            clients: snapshot.clients || [],
            installments: snapshot.installments || [],
            loanContracts: (snapshot.loanContracts || []) as LoanContract[],
            projects: snapshot.projects || [],
            accountingEntries: snapshot.accountingEntries || [],
            floatingTafsilis
          },
          triggerAction
        );
      } catch {
        // Silent watchdog must never interrupt tenant flow
      }
    };
    if (typeof queueMicrotask === 'function') {
      queueMicrotask(triggerTask);
    } else {
      void Promise.resolve().then(triggerTask);
    }
  };

  const addInvoice = async (invoiceData: Omit<Invoice, 'id'>): Promise<Invoice> => {
    assertCanMutateData('create');
    const invoiceClientId = invoiceData.clientId || invoiceData.client_id;
    const currentTenant = resolveInvoiceTenant(invoiceClientId, invoiceData.tenantId);
    const correlationId = createDiagnosticCorrelationId();
    const sanitizedData = {
      ...invoiceData,
      tenantId: currentTenant,
      createdByUserId: invoiceData.createdByUserId || currentUser?.id,
      createdByName: invoiceData.createdByName || currentUser?.fullName,
      metadata: {
        ...(invoiceData.metadata || {}),
        createdByUserId: invoiceData.createdByUserId || currentUser?.id,
        createdByName: invoiceData.createdByName || currentUser?.fullName
      }
    };

    const clientMap = new Map<string, Client>();
    (financialStateRef.current.clients || []).forEach(c => { if (c?.id) clientMap.set(c.id, c); });
    (clients || []).forEach(c => { if (c?.id) clientMap.set(c.id, c); });
    const mergedClients = Array.from(clientMap.values());

    const currentStateSnapshot = {
      invoices: financialStateRef.current.invoices,
      accountingEntries: financialStateRef.current.accountingEntries,
      clients: mergedClients,
      transactions: financialStateRef.current.transactions,
      installments: financialStateRef.current.installments,
      checks: financialStateRef.current.checks,
      projects: financialStateRef.current.projects,
      inventory: financialStateRef.current.inventory,
      bankAccounts: financialStateRef.current.bankAccounts
    };

    let nextState: ReturnType<typeof HabinoAtomicTransactionWrapper.atomicRegisterInvoice>['nextState'];
    let invoice: Invoice;
    try {
      ({ nextState, invoice } = HabinoAtomicTransactionWrapper.atomicRegisterInvoice(
        currentStateSnapshot,
        sanitizedData,
        currentTenant
      ));
    } catch (error) {
      recordDocumentDiagnosticEvent('DOCUMENT_REGISTER_FAILED', currentTenant, 'FAILED', correlationId);
      throw error;
    }

    const inventoryChanges = nextState.inventory
      ? markChangedInventoryItems(currentStateSnapshot.inventory, nextState.inventory, currentTenant)
      : { inventory: financialStateRef.current.inventory, changedItems: [] };
    if (nextState.inventory && inventoryChanges.changedItems.length > 0) {
      nextState.inventory = inventoryChanges.inventory;
      await persistInventoryLocally(nextState.inventory);
      syncDefaultWarehouseBalancesLocally(currentTenant, nextState.inventory);
    }

    financialStateRef.current = {
      ...financialStateRef.current,
      invoices: nextState.invoices,
      accountingEntries: nextState.accountingEntries,
      clients: nextState.clients,
      transactions: nextState.transactions,
      installments: nextState.installments,
      checks: nextState.checks,
      inventory: nextState.inventory || financialStateRef.current.inventory,
      bankAccounts: nextState.bankAccounts || financialStateRef.current.bankAccounts
    };

    setInvoices(nextState.invoices);
    setAccountingEntries(nextState.accountingEntries);
    setClients(nextState.clients);
    setTransactions(nextState.transactions);
    setInstallments(nextState.installments);
    setChecks(nextState.checks);
    if (nextState.inventory) setInventory(nextState.inventory);
    if (nextState.bankAccounts) setBankAccounts(nextState.bankAccounts);
    recordDocumentDiagnosticEvent('DOCUMENT_REGISTERED', currentTenant, 'SUCCESS', correlationId);

    try {
      localStorage.setItem('habino_invoices', JSON.stringify(nextState.invoices));
      localStorage.setItem('habino_clients', JSON.stringify(nextState.clients));
      localStorage.setItem('habino_entries', JSON.stringify(nextState.accountingEntries));
      localStorage.setItem('habino_transactions', JSON.stringify(nextState.transactions));
      localStorage.setItem('habino_checks', JSON.stringify(nextState.checks));

      if (invoice.signatureUrl || invoice.isSigned) {
        let signaturesMap: Record<string, any> = {};
        try {
          const sigRaw = localStorage.getItem('habino_invoice_signatures');
          if (sigRaw) signaturesMap = JSON.parse(sigRaw);
        } catch (_) {}
        signaturesMap[invoice.id] = {
          signatureUrl: invoice.signatureUrl,
          isSigned: invoice.isSigned,
          signedAt: invoice.signedAt,
          shareToken: invoice.shareToken,
          signatureMetadata: invoice.signatureMetadata
        };
        localStorage.setItem('habino_invoice_signatures', JSON.stringify(signaturesMap));
      }
    } catch (e) {
      console.warn('LocalStorage save failed:', e);
    }

    await syncInventoryChanges(currentTenant, inventoryChanges.changedItems);
    if (getIsSupabaseConfigured() && isValidUuid(currentTenant)) {
      SupabaseSyncEngine.syncInvoice(invoice, currentTenant, nextState.accountingEntries, true, correlationId)
        .then(synced => {
          if (!synced) {
            console.warn('[InvoiceSync] Invoice is saved locally and remains pending cloud sync.');
          }
        })
        .catch(error => {
          console.error('[InvoiceSync] Failed to sync registered invoice:', error);
        });
    }

    scheduleSilentCrossModuleWatchdog(currentTenant, 'ADD_INVOICE');
    return invoice;
  };

  const updateInvoice = async (id: string, updated: Partial<Invoice>) => {
    assertCanMutateData('update');
    const existing = invoices.find(inv => inv.id === id);
    if (!existing) {
      throw new Error('سند موردنظر یافت نشد.');
    }
    const currentTenant = resolveInvoiceTenant(existing.clientId, existing.tenantId);
    const correlationId = createDiagnosticCorrelationId();
    const isDraft = existing.status === 'draft' ||
      ['proforma', 'proforma_sale', 'proforma_purchase'].includes(existing.type);
    if (!isDraft) {
      const protectedFields: (keyof Invoice)[] = [
        'invoiceNumber', 'clientId', 'client_id', 'clientName', 'type', 'date', 'dueDate',
        'items', 'subtotal', 'totalDiscount', 'totalTax', 'grandTotal',
        'previousBalance', 'totalDebt', 'notes', 'terms', 'projectId'
      ];
      const hasDocumentEdits = protectedFields.some(key =>
        updated[key] !== undefined &&
        JSON.stringify(updated[key]) !== JSON.stringify(existing[key])
      );
      if (hasDocumentEdits) {
        recordDocumentDiagnosticEvent('DOCUMENT_UPDATE_FAILED', currentTenant, 'FAILED', correlationId);
        throw new Error('اطلاعات مالی سند ثبت‌شده قفل است؛ برای اصلاح، سند اصلاحی ثبت کنید.');
      }
      if (
        updated.status !== undefined &&
        updated.status !== existing.status &&
        (existing.status === 'cancelled' || !['pending', 'paid', 'overdue'].includes(updated.status))
      ) {
        recordDocumentDiagnosticEvent('DOCUMENT_UPDATE_FAILED', currentTenant, 'FAILED', correlationId);
        throw new Error('وضعیت سند ثبت‌شده فقط از مسیر عملیاتی مجاز قابل تغییر است.');
      }
    }

    const financialKeys: (keyof Invoice)[] = [
      'items', 'subtotal', 'totalDiscount', 'totalTax', 'grandTotal',
      'amountPaid', 'remainingAmount', 'clientId', 'date', 'type',
      'status', 'projectId', 'dueDate'
    ];
    const isFinancial = financialKeys.some(key => key in updated && updated[key] !== undefined);

    if (!isFinancial) {
      const updatedInvoices = invoices.map(inv => inv.id === id ? { ...inv, ...updated } : inv);
      setInvoices(updatedInvoices);

      financialStateRef.current = {
        ...financialStateRef.current,
        invoices: updatedInvoices
      };
      recordDocumentDiagnosticEvent('DOCUMENT_UPDATED', currentTenant, 'SUCCESS', correlationId);

      try {
        localStorage.setItem('habino_invoices', JSON.stringify(updatedInvoices));

        if (updated.signatureUrl !== undefined || updated.isSigned !== undefined || existing.signatureUrl) {
          let signaturesMap: Record<string, any> = {};
          try {
            const sigRaw = localStorage.getItem('habino_invoice_signatures');
            if (sigRaw) signaturesMap = JSON.parse(sigRaw);
          } catch (_) {}
          signaturesMap[id] = {
            signatureUrl: updated.signatureUrl !== undefined ? updated.signatureUrl : existing.signatureUrl,
            isSigned: updated.isSigned !== undefined ? updated.isSigned : existing.isSigned,
            signedAt: updated.signedAt !== undefined ? updated.signedAt : existing.signedAt,
            shareToken: updated.shareToken !== undefined ? updated.shareToken : existing.shareToken,
            signatureMetadata: updated.signatureMetadata !== undefined ? updated.signatureMetadata : existing.signatureMetadata
          };
          localStorage.setItem('habino_invoice_signatures', JSON.stringify(signaturesMap));
        }
      } catch (e) {
        console.warn('LocalStorage save failed:', e);
      }

      const updatedInv = updatedInvoices.find(i => i.id === id);
      if (updatedInv) {
        SupabaseSyncEngine.syncInvoice(updatedInv, currentTenant, financialStateRef.current.accountingEntries, true, correlationId).catch(error => {
          console.error('[InvoiceSync] Failed to sync invoice update:', error);
        });
      }
      return;
    }

    const currentSnapshot = {
      invoices: financialStateRef.current.invoices,
      accountingEntries: financialStateRef.current.accountingEntries,
      clients: financialStateRef.current.clients,
      transactions: financialStateRef.current.transactions,
      installments: financialStateRef.current.installments,
      checks: financialStateRef.current.checks,
      projects: financialStateRef.current.projects,
      inventory: financialStateRef.current.inventory,
      bankAccounts: financialStateRef.current.bankAccounts
    };

    let nextState: ReturnType<typeof HabinoAtomicTransactionWrapper.atomicUpdateInvoice>['nextState'];
    try {
      ({ nextState } = HabinoAtomicTransactionWrapper.atomicUpdateInvoice(
        currentSnapshot,
        id,
        updated,
        currentTenant
      ));
    } catch (error) {
      recordDocumentDiagnosticEvent('DOCUMENT_UPDATE_FAILED', currentTenant, 'FAILED', correlationId);
      throw error;
    }

    const inventoryChanges = nextState.inventory
      ? markChangedInventoryItems(currentSnapshot.inventory, nextState.inventory, currentTenant)
      : { inventory: financialStateRef.current.inventory, changedItems: [] };
    if (nextState.inventory && inventoryChanges.changedItems.length > 0) {
      nextState.inventory = inventoryChanges.inventory;
      await persistInventoryLocally(nextState.inventory);
      syncDefaultWarehouseBalancesLocally(currentTenant, nextState.inventory);
    }

    financialStateRef.current = {
      ...financialStateRef.current,
      invoices: nextState.invoices,
      accountingEntries: nextState.accountingEntries,
      clients: nextState.clients,
      transactions: nextState.transactions,
      installments: nextState.installments,
      checks: nextState.checks,
      inventory: nextState.inventory || financialStateRef.current.inventory,
      bankAccounts: nextState.bankAccounts || financialStateRef.current.bankAccounts
    };

    setInvoices(nextState.invoices);
    setAccountingEntries(nextState.accountingEntries);
    setClients(nextState.clients);
    setTransactions(nextState.transactions);
    setInstallments(nextState.installments);
    setChecks(nextState.checks);
    if (nextState.inventory) setInventory(nextState.inventory);
    if (nextState.bankAccounts) setBankAccounts(nextState.bankAccounts);
    recordDocumentDiagnosticEvent('DOCUMENT_UPDATED', currentTenant, 'SUCCESS', correlationId);

    try {
      localStorage.setItem('habino_invoices', JSON.stringify(nextState.invoices));
      localStorage.setItem('habino_clients', JSON.stringify(nextState.clients));
      localStorage.setItem('habino_transactions', JSON.stringify(nextState.transactions));
      localStorage.setItem('habino_checks', JSON.stringify(nextState.checks));
      localStorage.setItem('habino_installments', JSON.stringify(nextState.installments));
      localStorage.setItem('habino_entries', JSON.stringify(nextState.accountingEntries));
      if (nextState.inventory) {
        localStorage.setItem('habino_inventory', JSON.stringify(nextState.inventory));
      }
      if (updated.signatureUrl !== undefined || updated.isSigned !== undefined || existing.signatureUrl) {
        let signaturesMap: Record<string, any> = {};
        try {
          const sigRaw = localStorage.getItem('habino_invoice_signatures');
          if (sigRaw) signaturesMap = JSON.parse(sigRaw);
        } catch (_) {}
        signaturesMap[id] = {
          signatureUrl: updated.signatureUrl !== undefined ? updated.signatureUrl : existing.signatureUrl,
          isSigned: updated.isSigned !== undefined ? updated.isSigned : existing.isSigned,
          signedAt: updated.signedAt !== undefined ? updated.signedAt : existing.signedAt,
          shareToken: updated.shareToken !== undefined ? updated.shareToken : existing.shareToken,
          signatureMetadata: updated.signatureMetadata !== undefined ? updated.signatureMetadata : existing.signatureMetadata
        };
        localStorage.setItem('habino_invoice_signatures', JSON.stringify(signaturesMap));
      }
    } catch (e) {
      console.warn('LocalStorage save failed:', e);
    }

    await syncInventoryChanges(currentTenant, inventoryChanges.changedItems);
    const updatedInv = nextState.invoices.find(i => i.id === id);
    if (updatedInv) {
      SupabaseSyncEngine.syncInvoice(updatedInv, currentTenant, nextState.accountingEntries, true, correlationId).catch(error => {
        console.error('[InvoiceSync] Failed to sync financial invoice update:', error);
      });
    }
    scheduleSilentCrossModuleWatchdog(currentTenant, 'UPDATE_INVOICE');
  };

  const deleteInvoice = async (id: string) => {
    assertCanMutateData('delete');
    const deletedInv = invoices.find(i => i.id === id);
    if (!deletedInv) {
      throw new Error('سند موردنظر یافت نشد.');
    }

    const isProforma = deletedInv.type === 'proforma' || deletedInv.type === 'proforma_sale' || deletedInv.type === 'proforma_purchase';
    if (!isProforma) {
      recordDocumentDiagnosticEvent(
        'DOCUMENT_DELETE_BLOCKED',
        resolveInvoiceTenant(deletedInv.clientId, deletedInv.tenantId),
        'BLOCKED'
      );
      throw new Error('خطای عدم توجیه قانونی: طبق قوانین مالیاتی و استانداردهای حسابداری، حذف فاکتورهای ثبت‌شده در دفاتر مالی غیرمجاز و غیرموجه است. فاکتورهای صادره دارای شماره سریال و آثار زنجیره‌ای در کاردکس کالا و تراز مالی هستند. جهت تعدیل، از صدور فاکتور برگشت از فروش/خرید یا سند اصلاحی استفاده فرمایید.');
    }
    const currentTenant = resolveInvoiceTenant(deletedInv.clientId, deletedInv.tenantId);
    const correlationId = createDiagnosticCorrelationId();

    const currentSnapshot = {
      invoices: financialStateRef.current.invoices,
      accountingEntries: financialStateRef.current.accountingEntries,
      clients: financialStateRef.current.clients,
      transactions: financialStateRef.current.transactions,
      installments: financialStateRef.current.installments,
      checks: financialStateRef.current.checks,
      projects: financialStateRef.current.projects,
      inventory: financialStateRef.current.inventory,
      bankAccounts: financialStateRef.current.bankAccounts
    };

    const nextState = HabinoAtomicTransactionWrapper.atomicDeleteInvoice(
      currentSnapshot,
      id,
      true
    );

    const inventoryChanges = nextState.inventory
      ? markChangedInventoryItems(currentSnapshot.inventory, nextState.inventory, currentTenant)
      : { inventory: financialStateRef.current.inventory, changedItems: [] };
    if (nextState.inventory && inventoryChanges.changedItems.length > 0) {
      nextState.inventory = inventoryChanges.inventory;
      await persistInventoryLocally(nextState.inventory);
      syncDefaultWarehouseBalancesLocally(currentTenant, nextState.inventory);
    }

    financialStateRef.current = {
      ...financialStateRef.current,
      invoices: nextState.invoices,
      accountingEntries: nextState.accountingEntries,
      clients: nextState.clients,
      transactions: nextState.transactions,
      installments: nextState.installments,
      checks: nextState.checks,
      inventory: nextState.inventory || financialStateRef.current.inventory,
      bankAccounts: nextState.bankAccounts || financialStateRef.current.bankAccounts
    };

    setInvoices(nextState.invoices);
    setAccountingEntries(nextState.accountingEntries);
    setClients(nextState.clients);
    setTransactions(nextState.transactions);
    setInstallments(nextState.installments);
    setChecks(nextState.checks);
    if (nextState.inventory) setInventory(nextState.inventory);
    if (nextState.bankAccounts) setBankAccounts(nextState.bankAccounts);
    recordDocumentDiagnosticEvent('DOCUMENT_DELETED', currentTenant, 'PENDING', correlationId);

    try {
      localStorage.setItem('habino_invoices', JSON.stringify(nextState.invoices));
      localStorage.setItem('habino_clients', JSON.stringify(nextState.clients));
      localStorage.setItem('habino_transactions', JSON.stringify(nextState.transactions));
      localStorage.setItem('habino_checks', JSON.stringify(nextState.checks));
      localStorage.setItem('habino_installments', JSON.stringify(nextState.installments));
      localStorage.setItem('habino_entries', JSON.stringify(nextState.accountingEntries));
      if (nextState.inventory) {
        localStorage.setItem('habino_inventory', JSON.stringify(nextState.inventory));
      }
    } catch (e) {
      console.warn('LocalStorage save failed:', e);
    }

    await syncInventoryChanges(currentTenant, inventoryChanges.changedItems);
    if (getIsSupabaseConfigured()) {
      SupabaseSyncEngine.deleteInvoiceFromSupabase(id, currentTenant)
        .then(synced => {
          recordDocumentDiagnosticEvent(
            synced ? 'DOCUMENT_SYNCED' : 'DOCUMENT_SYNC_QUEUED',
            currentTenant,
            synced ? 'SUCCESS' : 'PENDING',
            correlationId
          );
        })
        .catch(error => {
          recordDocumentDiagnosticEvent('DOCUMENT_SYNC_FAILED', currentTenant, 'FAILED', correlationId);
          console.error('[InvoiceSync] Failed to delete invoice from Supabase:', error);
        });
    }
    scheduleSilentCrossModuleWatchdog(currentTenant, 'DELETE_INVOICE');
  };

  const restoreInvoice = async (id: string) => {
    assertCanMutateData('update');
    const target = invoices.find(i => i.id === id);
    if (!target) return;

    const restored = {
      ...target,
      is_deleted: false,
      deleted_at: undefined,
      metadata: {
        ...(target.metadata || {}),
        is_deleted: false,
        deleted_at: undefined
      }
    };

    const currentTenant = resolveInvoiceTenant(target.clientId, target.tenantId);
    const correlationId = createDiagnosticCorrelationId();

    const { nextState } = HabinoAtomicTransactionWrapper.atomicRegisterInvoice(
      { invoices: invoices.filter(i => i.id !== id), accountingEntries, clients, transactions, installments, checks, projects, inventory, bankAccounts },
      restored,
      currentTenant
    );

    restored.id = id;
    const finalInvoices = nextState.invoices.map(i => i.id === restored.id ? restored : i);
    if (!finalInvoices.some(i => i.id === id)) finalInvoices.push(restored);

    setInvoices(finalInvoices);
    setAccountingEntries(nextState.accountingEntries);
    setClients(nextState.clients);
    setTransactions(nextState.transactions);
    setInstallments(nextState.installments);
    setChecks(nextState.checks);
    if (nextState.bankAccounts) setBankAccounts(nextState.bankAccounts);
    if (nextState.inventory) setInventory(nextState.inventory);
    recordDocumentDiagnosticEvent('DOCUMENT_RESTORED', currentTenant, 'SUCCESS', correlationId);

    try {
      localStorage.setItem('habino_invoices', JSON.stringify(finalInvoices));
      localStorage.setItem('habino_clients', JSON.stringify(nextState.clients));
      localStorage.setItem('habino_transactions', JSON.stringify(nextState.transactions));
      localStorage.setItem('habino_checks', JSON.stringify(nextState.checks));
      localStorage.setItem('habino_installments', JSON.stringify(nextState.installments));
      localStorage.setItem('habino_entries', JSON.stringify(nextState.accountingEntries));
      if (nextState.inventory) localStorage.setItem('habino_inventory', JSON.stringify(nextState.inventory));
    } catch (e) {
      console.warn('LocalStorage save failed on restore:', e);
    }

    SupabaseSyncEngine.syncInvoice(restored, currentTenant, nextState.accountingEntries, true, correlationId).catch(error => {
      console.error('[InvoiceSync] Failed to sync restored invoice:', error);
    });
    scheduleSilentCrossModuleWatchdog(currentTenant, 'RESTORE_INVOICE');
  };

  const addCheck = async (checkData: Omit<Check, 'id'>): Promise<Check> => {
    assertCanMutateData('create');
    const currentTenant = resolveTenantId();

    const clientMap = new Map<string, Client>();
    (financialStateRef.current.clients || []).forEach(c => { if (c?.id) clientMap.set(c.id, c); });
    (clients || []).forEach(c => { if (c?.id) clientMap.set(c.id, c); });
    const mergedClients = Array.from(clientMap.values());

    const currentSnapshot = {
      invoices: financialStateRef.current.invoices,
      accountingEntries: financialStateRef.current.accountingEntries,
      clients: mergedClients,
      transactions: financialStateRef.current.transactions,
      installments: financialStateRef.current.installments,
      checks: financialStateRef.current.checks,
      projects: financialStateRef.current.projects,
      bankAccounts: financialStateRef.current.bankAccounts
    };

    const { nextState, check } = HabinoAtomicTransactionWrapper.atomicRegisterCheck(
      currentSnapshot,
      checkData,
      currentTenant
    );

    financialStateRef.current = {
      ...financialStateRef.current,
      invoices: nextState.invoices,
      checks: nextState.checks,
      accountingEntries: nextState.accountingEntries,
      clients: nextState.clients,
      installments: nextState.installments
    };

    setInvoices(nextState.invoices);
    setChecks(nextState.checks);
    setAccountingEntries(nextState.accountingEntries);
    setClients(nextState.clients);
    setInstallments(nextState.installments);

    const checkEntries = nextState.accountingEntries.filter(entry => entry.referenceId === check.id);
    SupabaseSyncEngine.syncCheck(check, currentTenant, checkEntries)
      .then(synced => {
        if (!synced) {
          console.warn('[CheckSync] Check is saved locally and remains pending cloud sync.');
        }
      })
      .catch(error => {
        console.error('[CheckSync] Failed to sync registered check and ledger entries:', error);
      });

    if (check.relatedInstallmentId && getIsSupabaseConfigured()) {
      const linkedInstallment = nextState.installments.find(item => item.id === check.relatedInstallmentId);
      const linkedInvoice = linkedInstallment && nextState.invoices.find(item => item.id === linkedInstallment.invoiceId);
      const linkedClient = nextState.clients.find(item => item.id === check.clientId);
      if (linkedInstallment) offlineOutbox.enqueue('installment', linkedInstallment, currentTenant);
      if (linkedInvoice) offlineOutbox.enqueue('invoice', {
        invoice: linkedInvoice,
        accountingEntries: nextState.accountingEntries
      }, currentTenant);
      const installmentEntries = nextState.accountingEntries.filter(entry => entry.referenceId === check.relatedInstallmentId);
      if (installmentEntries.length > 0) offlineOutbox.enqueue('entries', installmentEntries, currentTenant);
      if (linkedClient) offlineOutbox.enqueue('client', linkedClient, currentTenant);
    }

    scheduleSilentCrossModuleWatchdog(currentTenant, 'ADD_CHECK');
    return check;
  };

  const updateCheck = async (id: string, updated: Partial<Check>) => {
    assertCanMutateData('update');
    const currentTenant = resolveTenantId();

    const currentSnapshot = {
      invoices: financialStateRef.current.invoices,
      accountingEntries: financialStateRef.current.accountingEntries,
      clients: financialStateRef.current.clients,
      transactions: financialStateRef.current.transactions,
      installments: financialStateRef.current.installments,
      checks: financialStateRef.current.checks,
      projects: financialStateRef.current.projects,
      bankAccounts: financialStateRef.current.bankAccounts
    };

    const { nextState } = HabinoAtomicTransactionWrapper.atomicUpdateCheck(
      currentSnapshot,
      id,
      updated,
      currentTenant
    );

    financialStateRef.current = {
      ...financialStateRef.current,
      invoices: nextState.invoices,
      checks: nextState.checks,
      accountingEntries: nextState.accountingEntries,
      installments: nextState.installments || financialStateRef.current.installments,
      clients: nextState.clients,
      bankAccounts: nextState.bankAccounts || financialStateRef.current.bankAccounts
    };

    setInvoices(nextState.invoices);
    setChecks(nextState.checks);
    setAccountingEntries(nextState.accountingEntries);
    setInstallments(nextState.installments);
    setClients(nextState.clients);
    if (nextState.bankAccounts) setBankAccounts(nextState.bankAccounts);

    if (getIsSupabaseConfigured()) {
      const check = nextState.checks.find(item => item.id === id);
      if (check) offlineOutbox.enqueue('check', check, currentTenant);
      const newEntries = nextState.accountingEntries.filter(entry =>
        !currentSnapshot.accountingEntries.some(existing => existing.id === entry.id)
      );
      if (newEntries.length > 0) offlineOutbox.enqueue('entries', newEntries, currentTenant);
      const changedBankAccounts = (nextState.bankAccounts || []).filter(account => {
        const previous = currentSnapshot.bankAccounts?.find(item => item.id === account.id);
        return previous && previous.balance !== account.balance;
      });
      changedBankAccounts.forEach(account => {
        SupabaseSyncEngine.syncBankAccount(account, currentTenant).then(synced => {
          if (!synced) {
            console.warn('[Store] Deferred check settlement cash/bank balance synchronization to offline outbox.');
            offlineOutbox.enqueue('bankAccount', account, currentTenant);
          }
        }).catch(error => {
          console.warn('[Store] Failed to sync check settlement cash/bank balance; queued for retry:', error);
          offlineOutbox.enqueue('bankAccount', account, currentTenant);
        });
      });
      const linkedInstallment = check?.relatedInstallmentId
        ? nextState.installments.find(item => item.id === check.relatedInstallmentId)
        : undefined;
      const linkedInvoice = linkedInstallment
        ? nextState.invoices.find(item => item.id === linkedInstallment.invoiceId)
        : undefined;
      if (linkedInstallment) offlineOutbox.enqueue('installment', linkedInstallment, currentTenant);
      if (linkedInvoice) offlineOutbox.enqueue('invoice', {
        invoice: linkedInvoice,
        accountingEntries: nextState.accountingEntries
      }, currentTenant);
      const changedClients = nextState.clients.filter(client => {
        const previous = currentSnapshot.clients.find(item => item.id === client.id);
        return previous && JSON.stringify(previous) !== JSON.stringify(client);
      });
      changedClients.forEach(client => offlineOutbox.enqueue('client', client, currentTenant));
    }
    scheduleSilentCrossModuleWatchdog(currentTenant, 'UPDATE_CHECK');
  };

  const deleteCheck = async (id: string) => {
    assertCanMutateData('delete');
    const currentTenant = resolveTenantId();
    const currentSnapshot = {
      invoices: financialStateRef.current.invoices,
      accountingEntries: financialStateRef.current.accountingEntries,
      clients: financialStateRef.current.clients,
      transactions: financialStateRef.current.transactions,
      installments: financialStateRef.current.installments,
      checks: financialStateRef.current.checks,
      projects: financialStateRef.current.projects,
      bankAccounts: financialStateRef.current.bankAccounts
    };

    const nextState = HabinoAtomicTransactionWrapper.atomicDeleteCheck(
      currentSnapshot,
      id
    );

    financialStateRef.current = {
      ...financialStateRef.current,
      checks: nextState.checks,
      accountingEntries: nextState.accountingEntries,
      clients: nextState.clients
    };

    setChecks(nextState.checks);
    setAccountingEntries(nextState.accountingEntries);
    setClients(nextState.clients);
    scheduleSilentCrossModuleWatchdog(currentTenant, 'DELETE_CHECK');
  };

  const addTransaction = async (txData: Omit<Transaction, 'id'>): Promise<Transaction> => {
    assertCanMutateData('create');
    const currentTenant = resolveTenantId();

    const currentSnapshot = {
      invoices: financialStateRef.current.invoices,
      accountingEntries: financialStateRef.current.accountingEntries,
      clients: financialStateRef.current.clients,
      transactions: financialStateRef.current.transactions,
      installments: financialStateRef.current.installments,
      checks: financialStateRef.current.checks,
      projects: financialStateRef.current.projects,
      bankAccounts: financialStateRef.current.bankAccounts
    };

    const { nextState, transaction } = HabinoAtomicTransactionWrapper.atomicRegisterTransaction(
      currentSnapshot,
      txData,
      currentTenant
    );

    financialStateRef.current = {
      ...financialStateRef.current,
      transactions: nextState.transactions,
      accountingEntries: nextState.accountingEntries,
      clients: nextState.clients,
      projects: nextState.projects,
      bankAccounts: nextState.bankAccounts
    };

    setTransactions(nextState.transactions);
    setAccountingEntries(nextState.accountingEntries);
    setClients(nextState.clients);
    setProjects(nextState.projects);
    if (nextState.bankAccounts) {
      setBankAccounts(nextState.bankAccounts);
    }

    if (getIsSupabaseConfigured()) {
      SupabaseSyncEngine.syncTransaction(transaction, currentTenant).catch(() => {});
      if (transaction.cashAccountId) {
        const account = nextState.bankAccounts?.find(item => item.id === transaction.cashAccountId);
        if (account) {
          SupabaseSyncEngine.syncBankAccount(account, currentTenant).then(synced => {
            if (!synced) {
              console.warn('[Store] Deferred cash/bank balance synchronization to offline outbox.');
              offlineOutbox.enqueue('bankAccount', account, currentTenant);
            }
          }).catch(error => {
            console.warn('[Store] Failed to sync cash/bank balance; queued for retry:', error);
            offlineOutbox.enqueue('bankAccount', account, currentTenant);
          });
        }
      }
      if (transaction.destinationAccountId) {
        const account = nextState.bankAccounts?.find(item => item.id === transaction.destinationAccountId);
        if (account) {
          SupabaseSyncEngine.syncBankAccount(account, currentTenant).then(synced => {
            if (!synced) {
              console.warn('[Store] Deferred transfer destination balance synchronization to offline outbox.');
              offlineOutbox.enqueue('bankAccount', account, currentTenant);
            }
          }).catch(error => {
            console.warn('[Store] Failed to sync transfer destination balance; queued for retry:', error);
            offlineOutbox.enqueue('bankAccount', account, currentTenant);
          });
        }
      }
      const prevEntryMap = new Map(currentSnapshot.accountingEntries.map(e => [e.id, JSON.stringify(e)]));
      const changedEntries = (nextState.accountingEntries || []).filter(e =>
        (e.tenantId || 'tenant-main') === currentTenant && prevEntryMap.get(e.id) !== JSON.stringify(e)
      );
      if (changedEntries.length > 0) {
        SupabaseSyncEngine.syncAccountingEntries(changedEntries, currentTenant).catch(() => {
          offlineOutbox.enqueue('entries', changedEntries, currentTenant);
        });
      }
    }

    scheduleSilentCrossModuleWatchdog(currentTenant, 'ADD_TRANSACTION');
    return transaction;
  };

  const deleteTransaction = async (id: string) => {
    assertCanMutateData('delete');
    const deletedTransaction = financialStateRef.current.transactions.find(transaction => transaction.id === id);
    const txTenant = deletedTransaction?.tenantId || resolveTenantId();
    const currentSnapshot = {
      invoices: financialStateRef.current.invoices,
      accountingEntries: financialStateRef.current.accountingEntries,
      clients: financialStateRef.current.clients,
      transactions: financialStateRef.current.transactions,
      installments: financialStateRef.current.installments,
      checks: financialStateRef.current.checks,
      projects: financialStateRef.current.projects,
      bankAccounts: financialStateRef.current.bankAccounts
    };

    const nextState = HabinoAtomicTransactionWrapper.atomicDeleteTransaction(
      currentSnapshot,
      id
    );

    financialStateRef.current = {
      ...financialStateRef.current,
      transactions: nextState.transactions,
      accountingEntries: nextState.accountingEntries,
      clients: nextState.clients,
      projects: nextState.projects,
      bankAccounts: nextState.bankAccounts
    };

    setTransactions(nextState.transactions);
    setAccountingEntries(nextState.accountingEntries);
    setClients(nextState.clients);
    setProjects(nextState.projects);
    if (nextState.bankAccounts) {
      setBankAccounts(nextState.bankAccounts);
    }
    if (getIsSupabaseConfigured() && deletedTransaction) {
      const affectedAccountIds = [deletedTransaction.cashAccountId, deletedTransaction.destinationAccountId]
        .filter((accountId): accountId is string => Boolean(accountId));
      affectedAccountIds.forEach(accountId => {
        const account = nextState.bankAccounts?.find(item => item.id === accountId);
        if (!account) return;
        SupabaseSyncEngine.syncBankAccount(account, account.tenantId).then(synced => {
          if (!synced) {
            console.warn('[Store] Deferred cash/bank balance rollback synchronization to offline outbox.');
            offlineOutbox.enqueue('bankAccount', account, account.tenantId || txTenant);
          }
        }).catch(error => {
          console.warn('[Store] Failed to sync cash/bank balance rollback; queued for retry:', error);
          offlineOutbox.enqueue('bankAccount', account, account.tenantId || txTenant);
        });
      });
      const nextEntryIdSet = new Set((nextState.accountingEntries || []).map(e => e.id));
      const removedEntryIds = currentSnapshot.accountingEntries
        .filter(e => (e.tenantId || 'tenant-main') === txTenant && !nextEntryIdSet.has(e.id))
        .map(e => e.id);
      if (removedEntryIds.length > 0) {
        SupabaseSyncEngine.deleteAccountingEntries(removedEntryIds, txTenant).then(deleted => {
          if (!deleted) offlineOutbox.enqueue('entries_delete', removedEntryIds, txTenant);
        }).catch(() => {
          offlineOutbox.enqueue('entries_delete', removedEntryIds, txTenant);
        });
      }
    }
    scheduleSilentCrossModuleWatchdog(txTenant, 'DELETE_TRANSACTION');
  };

  const addClient = async (clientData: Omit<Client, 'id'>, openingSource?: ClientOpeningSource): Promise<Client> => {
    assertCanMutateData('create');
    const requestedPartnerOpening =
      openingSource?.mode === 'partner_current'
        ? Number(openingSource.amount ?? clientData.balance ?? 0)
        : 0;
    if (
      settings.openingPeriodStatus === 'completed' &&
      (Number(clientData.balance || 0) !== 0 || requestedPartnerOpening !== 0)
    ) {
      throw new Error('پس از پایان عملیات اول دوره، مانده طرف‌حساب باید با سند حسابداری ثبت شود.');
    }

    const currentTenant = (activeTenantId && activeTenantId !== 'all')
      ? activeTenantId
      : (currentUser?.tenantId && currentUser.tenantId !== 'all')
      ? currentUser.tenantId
      : 'tenant-main';

    const currentSnapshot = {
      invoices: financialStateRef.current.invoices,
      accountingEntries: financialStateRef.current.accountingEntries,
      clients: financialStateRef.current.clients,
      transactions: financialStateRef.current.transactions,
      installments: financialStateRef.current.installments,
      checks: financialStateRef.current.checks,
      projects: financialStateRef.current.projects,
      inventory: financialStateRef.current.inventory
    };

    const { nextState, client } = HabinoAtomicTransactionWrapper.atomicRegisterClient(
      currentSnapshot,
      clientData,
      currentTenant,
      openingSource
    );

    financialStateRef.current = {
      ...financialStateRef.current,
      clients: nextState.clients,
      accountingEntries: nextState.accountingEntries
    };

    setClients(nextState.clients);
    setAccountingEntries(nextState.accountingEntries);

    try {
      localStorage.setItem('habino_clients', JSON.stringify(nextState.clients));
      localStorage.setItem('habino_entries', JSON.stringify(nextState.accountingEntries));
    } catch (e) {
      console.warn('LocalStorage save failed:', e);
    }

    clearClientDeletedPending(client.id, currentTenant);
    HabinoIndexedDbEngine.persistFullSnapshot({
      clients: nextState.clients,
      accountingEntries: nextState.accountingEntries
    }).catch(() => {});

    if (getIsSupabaseConfigured() && isValidUuid(currentTenant)) {
      SupabaseSyncEngine.syncClient(client, currentTenant).then(synced => {
        if (!synced) offlineOutbox.enqueue('client', client, currentTenant);
      }).catch(err => {
        console.warn('Failed to sync client to Supabase:', err);
        offlineOutbox.enqueue('client', client, currentTenant);
      });
      const existingEntryIds = new Set(currentSnapshot.accountingEntries.map(entry => entry.id));
      const newOpeningEntries = nextState.accountingEntries.filter(entry =>
        !existingEntryIds.has(entry.id) && entry.documentNumber?.startsWith('DOC-OPN')
      );
      if (newOpeningEntries.length > 0) {
        SupabaseSyncEngine.syncAccountingEntries(newOpeningEntries, currentTenant).catch(() => {
          offlineOutbox.enqueue('entries', newOpeningEntries, currentTenant);
        });
      }
    }

    return client;
  };

  const updateClient = async (
    id: string,
    updated: Partial<Client>,
    openingBalanceUpdate = false,
    openingSource?: ClientOpeningSource
  ) => {
    assertCanMutateData('update');
    if (openingBalanceUpdate && settings.openingPeriodStatus === 'completed') {
      throw new Error('پس از پایان عملیات اول دوره، اصلاح مانده فقط با سند حسابداری مجاز است.');
    }

    const currentTenant = (activeTenantId && activeTenantId !== 'all')
      ? activeTenantId
      : (currentUser?.tenantId && currentUser.tenantId !== 'all')
      ? currentUser.tenantId
      : 'tenant-main';

    const currentSnapshot = {
      invoices: financialStateRef.current.invoices,
      accountingEntries: financialStateRef.current.accountingEntries,
      clients: financialStateRef.current.clients,
      transactions: financialStateRef.current.transactions,
      installments: financialStateRef.current.installments,
      checks: financialStateRef.current.checks,
      projects: financialStateRef.current.projects,
      inventory: financialStateRef.current.inventory
    };

    const { nextState } = HabinoAtomicTransactionWrapper.atomicUpdateClient(
      currentSnapshot,
      id,
      updated,
      currentTenant,
      openingBalanceUpdate,
      openingSource
    );

    financialStateRef.current = {
      ...financialStateRef.current,
      clients: nextState.clients,
      accountingEntries: nextState.accountingEntries
    };

    setClients(nextState.clients);
    setAccountingEntries(nextState.accountingEntries);

    try {
      localStorage.setItem('habino_clients', JSON.stringify(nextState.clients));
      localStorage.setItem('habino_entries', JSON.stringify(nextState.accountingEntries));
    } catch (e) {
      console.warn('LocalStorage save failed:', e);
    }

    HabinoIndexedDbEngine.persistFullSnapshot({
      clients: nextState.clients,
      accountingEntries: nextState.accountingEntries
    }).catch(() => {});

    if (getIsSupabaseConfigured()) {
      const updatedClient = nextState.clients.find(c => c.id === id);
      if (updatedClient) {
        SupabaseSyncEngine.syncClient(updatedClient, currentTenant).then(synced => {
          if (!synced) offlineOutbox.enqueue('client', updatedClient, currentTenant);
        }).catch(() => {
          offlineOutbox.enqueue('client', updatedClient, currentTenant);
        });
      }
      const prevEntryMap = new Map(currentSnapshot.accountingEntries.map(e => [e.id, JSON.stringify(e)]));
      const changedEntries = (nextState.accountingEntries || []).filter(e =>
        (e.tenantId || 'tenant-main') === currentTenant && prevEntryMap.get(e.id) !== JSON.stringify(e)
      );
      if (changedEntries.length > 0) {
        SupabaseSyncEngine.syncAccountingEntries(changedEntries, currentTenant).catch(() => {
          offlineOutbox.enqueue('entries', changedEntries, currentTenant);
        });
      }
      const nextEntryIdSet = new Set((nextState.accountingEntries || []).map(e => e.id));
      const removedEntryIds = currentSnapshot.accountingEntries
        .filter(e => (e.tenantId || 'tenant-main') === currentTenant && !nextEntryIdSet.has(e.id))
        .map(e => e.id);
      if (removedEntryIds.length > 0) {
        SupabaseSyncEngine.deleteAccountingEntries(removedEntryIds, currentTenant).then(deleted => {
          if (!deleted) offlineOutbox.enqueue('entries_delete', removedEntryIds, currentTenant);
        }).catch(() => {
          offlineOutbox.enqueue('entries_delete', removedEntryIds, currentTenant);
        });
      }
    }
  };

  const deleteClient = async (id: string) => {
    assertCanMutateData('delete');
    const currentTenant = (activeTenantId && activeTenantId !== 'all')
      ? activeTenantId
      : (currentUser?.tenantId && currentUser.tenantId !== 'all')
      ? currentUser.tenantId
      : 'tenant-main';

    const currentSnapshot = {
      invoices: financialStateRef.current.invoices,
      accountingEntries: financialStateRef.current.accountingEntries,
      clients: financialStateRef.current.clients,
      transactions: financialStateRef.current.transactions,
      installments: financialStateRef.current.installments,
      checks: financialStateRef.current.checks,
      projects: financialStateRef.current.projects,
      inventory: financialStateRef.current.inventory
    };

    const targetClient = currentSnapshot.clients.find(c => c.id === id);
    const originalId = typeof targetClient?.metadata?.originalId === 'string'
      ? targetClient.metadata.originalId.trim()
      : '';
    const extraClientIds = Array.from(
      new Set([id, ensureDeterministicClientUuid(id), ...(originalId ? [originalId, ensureDeterministicClientUuid(originalId)] : [])])
    );
    const tenantScopes = Array.from(
      new Set([currentTenant, targetClient?.tenantId].filter((t): t is string => Boolean(t && t !== 'all')))
    );

    const nextState = HabinoAtomicTransactionWrapper.atomicDeleteClient(
      currentSnapshot,
      id,
      {
        openingPeriodStatus: settings.openingPeriodStatus,
        tenantId: currentTenant
      }
    );

    const extraClientIdSet = new Set(extraClientIds);
    nextState.clients = nextState.clients.filter(c => {
      const cTenant = c.tenantId || 'tenant-main';
      if (!tenantScopes.includes(cTenant)) return true;
      const cCanonical = ensureDeterministicClientUuid(String(c.metadata?.originalId || c.id));
      return !extraClientIdSet.has(c.id) && !extraClientIdSet.has(cCanonical);
    });

    const nextEntryIdSet = new Set((nextState.accountingEntries || []).map(e => e.id));
    const removedEntryIds = currentSnapshot.accountingEntries
      .filter(e => (e.tenantId || 'tenant-main') === currentTenant && !nextEntryIdSet.has(e.id))
      .map(e => e.id);

    // ثبت tombstone فوری و حذف mutationهای معلق قبلی این طرف‌حساب پیش از حذف ابری
    for (const tScope of tenantScopes) {
      for (const cid of extraClientIds) {
        markClientDeletedPending(cid, tScope);
      }
    }
    offlineOutbox.removeClientMutations(id, currentTenant, ['client', 'client_delete'], {
      extraClientIds,
      extraTenants: tenantScopes
    });
    void (async () => {
      const legacyTargetIds = new Set(extraClientIds);
      for (const tScope of tenantScopes) {
        const legacyItems = await HabinoOfflineQueue.getAllItems(tScope);
        const matchingIds = legacyItems
          .filter(item =>
            item.entityType === 'client' &&
            (legacyTargetIds.has(String(item.payload?.id || item.payload?.clientId || item.payload || '').trim()))
          )
          .map(item => item.id);
        if (matchingIds.length > 0) {
          await HabinoOfflineQueue.removeBatch(matchingIds);
        }
      }
    })();

    financialStateRef.current = {
      ...financialStateRef.current,
      clients: nextState.clients,
      accountingEntries: nextState.accountingEntries
    };

    setClients(nextState.clients);
    setAccountingEntries(nextState.accountingEntries);

    try {
      localStorage.setItem('habino_clients', JSON.stringify(nextState.clients));
      localStorage.setItem('habino_entries', JSON.stringify(nextState.accountingEntries));
    } catch (e) {
      console.warn('LocalStorage save failed:', e);
    }

    await HabinoIndexedDbEngine.deleteItems('clients', extraClientIds).catch(() => {});
    await HabinoIndexedDbEngine.persistFullSnapshot({
      clients: nextState.clients,
      accountingEntries: nextState.accountingEntries
    }).catch(() => {});

    if (getIsSupabaseConfigured()) {
      const cloudResult = await SupabaseSyncEngine.deleteClientFromSupabase(
        id,
        currentTenant,
        removedEntryIds,
        extraClientIds
      ).catch(() => ({ ok: false, blocked: false, error: undefined }));

      if (cloudResult.blocked) {
        // اگر سرور به دلیل اسناد هم‌زمان دیگر حذف را مسدود کرد، وضعیت محلی و tombstone را برمی‌گردانیم
        for (const tScope of tenantScopes) {
          for (const cid of extraClientIds) {
            clearClientDeletedPending(cid, tScope);
          }
        }
        financialStateRef.current = {
          ...financialStateRef.current,
          clients: currentSnapshot.clients,
          accountingEntries: currentSnapshot.accountingEntries
        };
        setClients(currentSnapshot.clients);
        setAccountingEntries(currentSnapshot.accountingEntries);
        try {
          localStorage.setItem('habino_clients', JSON.stringify(currentSnapshot.clients));
          localStorage.setItem('habino_entries', JSON.stringify(currentSnapshot.accountingEntries));
        } catch (e) {
          console.warn('LocalStorage rollback failed:', e);
        }
        await HabinoIndexedDbEngine.persistFullSnapshot({
          clients: currentSnapshot.clients,
          accountingEntries: currentSnapshot.accountingEntries
        }).catch(() => {});
        throw new Error(
          cloudResult.error ||
            'حذف فیزیکی این طرف‌حساب به دلیل وجود اسناد وابسته در سرور مجاز نیست؛ لطفاً طرف‌حساب را بایگانی کنید.'
        );
      }

      if (!cloudResult.ok) {
        if (removedEntryIds.length > 0) {
          offlineOutbox.enqueue('entries_delete', removedEntryIds, currentTenant);
        }
        offlineOutbox.enqueue(
          'client_delete',
          { clientId: id, originalId: originalId || undefined, extraClientIds, removedEntryIds },
          currentTenant
        );
      }
    }
  };

  const persistInventoryLocally = async (
    nextInventory: InventoryItem[],
    nextAccountingEntries?: AccountingEntry[]
  ) => {
    financialStateRef.current = { ...financialStateRef.current, inventory: nextInventory };
    setInventory(nextInventory);
    if (nextAccountingEntries) {
      financialStateRef.current = {
        ...financialStateRef.current,
        accountingEntries: nextAccountingEntries
      };
      setAccountingEntries(nextAccountingEntries);
    }
    try {
      localStorage.setItem('habino_inventory', JSON.stringify(nextInventory));
      if (nextAccountingEntries) {
        localStorage.setItem('habino_entries', JSON.stringify(nextAccountingEntries));
      }
    } catch (error) {
      console.warn('[Inventory] Could not persist local inventory:', error);
    }
    try {
      await HabinoIndexedDbEngine.persistFullSnapshot({
        inventory: nextInventory,
        ...(nextAccountingEntries ? { accountingEntries: nextAccountingEntries } : {})
      });
    } catch (error) {
      console.warn('[Inventory] Could not persist inventory snapshot in IndexedDB:', error);
    }
  };

  const syncDefaultWarehouseBalancesLocally = (
    tenantId: string,
    nextInventory: InventoryItem[],
    removedItemIds: string[] = []
  ) => {
    if (typeof localStorage === 'undefined' || !tenantId || tenantId === 'all') return;
    const storageKey = `habino_warehouses_${tenantId}`;
    const raw = localStorage.getItem(storageKey);
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed) || parsed.length === 0) return;
      const warehouses = parsed as InventoryWarehouse[];
      const tenantWarehouses = warehouses.filter(w => (w.tenantId || tenantId) === tenantId);
      const defaultWarehouse = tenantWarehouses.find(w => w.isDefault) || tenantWarehouses[0];
      if (!defaultWarehouse) return;

      const tenantItems = nextInventory.filter(item =>
        (item.tenantId || 'tenant-main') === tenantId && item.type !== 'service'
      );
      const nonDefaultWarehouses = tenantWarehouses.filter(w => w.id !== defaultWarehouse.id);
      const nextStockByItem: Record<string, number> = { ...(defaultWarehouse.stockByItem || {}) };
      for (const removedId of removedItemIds) {
        delete nextStockByItem[removedId];
      }
      for (const item of tenantItems) {
        const nonDefaultSum = nonDefaultWarehouses.reduce((sum, w) => {
          const val = Number(w.stockByItem?.[item.id] ?? 0);
          return sum + (Number.isFinite(val) ? val : 0);
        }, 0);
        const totalStock = Math.max(0, Number(item.stock ?? 0));
        nextStockByItem[item.id] = Math.max(0, totalStock - nonDefaultSum);
      }

      const updatedWarehouses = warehouses.map(w =>
        w.id === defaultWarehouse.id ? { ...w, stockByItem: nextStockByItem } : w
      );
      localStorage.setItem(storageKey, JSON.stringify(updatedWarehouses));
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('habino_warehouses_updated', { detail: { tenantId } }));
      }
    } catch (error) {
      console.warn('[Warehouse] Could not align default warehouse stock balances:', error);
    }
  };

  const syncInventoryMutation = async (
    tenantId: string,
    payload: { operation: 'upsert'; item: InventoryItem } | { operation: 'delete'; id: string; item: InventoryItem }
  ): Promise<void> => {
    let synced = false;
    try {
      synced = payload.operation === 'delete'
        ? await SupabaseSyncEngine.deleteInventoryItemFromSupabase(payload.id, tenantId, false, payload.item)
        : await SupabaseSyncEngine.syncInventoryItem(payload.item, tenantId);
    } catch (error) {
      console.warn('[InventorySync] Direct and bridge sync failed; queueing mutation:', error);
    }

    if (synced) return;
    console.warn('[InventorySync] Mutation was not confirmed by Supabase; queueing for retry.', {
      tenantId,
      operation: payload.operation,
      itemId: payload.operation === 'delete' ? payload.id : payload.item.id
    });
    try {
      offlineOutbox.enqueue('inventory', payload, tenantId);
    } catch (error) {
      console.error('[InventorySync] Failed to queue inventory mutation:', error);
    }
  };

  const markChangedInventoryItems = (
    previousInventory: InventoryItem[],
    nextInventory: InventoryItem[],
    tenantId: string
  ): { inventory: InventoryItem[]; changedItems: InventoryItem[] } => {
    const previousById = new Map(previousInventory.map(item => [item.id, item]));
    const changedItems: InventoryItem[] = [];
    const inventory = nextInventory.map(item => {
      const previous = previousById.get(item.id);
      if (
        !previous ||
        (item.tenantId || 'tenant-main') !== tenantId ||
        (previous.tenantId || 'tenant-main') !== tenantId ||
        (Number(previous.stock) === Number(item.stock) &&
          Number(previous.buyPrice) === Number(item.buyPrice))
      ) {
        return item;
      }

      const updatedAt = new Date().toISOString();
      const changedItem: InventoryItem = {
        ...item,
        updatedAt,
        metadata: {
          ...(item.metadata || {}),
          updatedAt,
          stockUpdatedAt: updatedAt
        }
      };
      changedItems.push(changedItem);
      return changedItem;
    });
    return { inventory, changedItems };
  };

  const syncInventoryChanges = async (tenantId: string, changedItems: InventoryItem[]) => {
    await Promise.all(changedItems.map(item =>
      syncInventoryMutation(tenantId, { operation: 'upsert', item })
    ));
  };

  const getInventoryOpeningDocNumber = (itemId: string) =>
    `DOC-OPN-INV-${itemId.substring(0, 8).toUpperCase()}`;

  const resolveInventoryOpeningSource = (
    entries: AccountingEntry[],
    itemId: string,
    requestedSource?: InventoryOpeningSource
  ): InventoryOpeningSource => {
    if (requestedSource) return requestedSource;
    const docNumber = getInventoryOpeningDocNumber(itemId);
    const creditEntry = entries.find(entry =>
      entry.documentNumber === docNumber && (Number(entry.credit) || 0) > 0
    );
    if (creditEntry?.accountCode === '30101') {
      return {
        mode: 'partner_capital',
        partnerTafsiliCode: creditEntry.tafsiliCode,
        partnerTafsiliTitle: creditEntry.tafsiliTitle
      };
    }
    if (creditEntry?.accountCode === '30102') {
      return {
        mode: 'partner_current',
        partnerTafsiliCode: creditEntry.tafsiliCode,
        partnerTafsiliTitle: creditEntry.tafsiliTitle
      };
    }
    return { mode: 'opening_balance' };
  };

  const replaceInventoryOpeningEntries = (
    entries: AccountingEntry[],
    item: InventoryItem,
    tenantId: string,
    openingSource?: InventoryOpeningSource
  ): AccountingEntry[] => {
    const documentNumber = getInventoryOpeningDocNumber(item.id);
    const retainedEntries = entries.filter(entry =>
      entry.documentNumber !== documentNumber ||
      (entry.tenantId || 'tenant-main') !== tenantId
    );
    const isOpeningGood = item.type !== 'service';
    const newEntries = isOpeningGood
      ? HabinoAccountingKernel.createDoubleEntryForInventoryOpeningBalance(
          item,
          tenantId,
          resolveInventoryOpeningSource(entries, item.id, openingSource)
        )
      : [];
    return [...retainedEntries, ...newEntries];
  };

  const syncOpeningInventoryEntries = async (
    tenantId: string,
    previousEntries: AccountingEntry[],
    nextEntries: AccountingEntry[]
  ) => {
    const previousById = new Map(previousEntries.map(entry => [entry.id, JSON.stringify(entry)]));
    const changedEntries = nextEntries.filter(entry =>
      (entry.tenantId || 'tenant-main') === tenantId &&
      entry.documentNumber?.startsWith('DOC-OPN-INV-') &&
      previousById.get(entry.id) !== JSON.stringify(entry)
    );
    const nextIds = new Set(nextEntries.map(entry => entry.id));
    const removedEntryIds = previousEntries
      .filter(entry =>
        (entry.tenantId || 'tenant-main') === tenantId &&
        entry.documentNumber?.startsWith('DOC-OPN-INV-') &&
        !nextIds.has(entry.id)
      )
      .map(entry => entry.id);

    if (changedEntries.length > 0) {
      try {
        await SupabaseSyncEngine.syncAccountingEntries(changedEntries, tenantId);
      } catch (error) {
        console.warn('[Inventory] Opening journal sync failed; queueing entries:', error);
        offlineOutbox.enqueue('entries', changedEntries, tenantId);
      }
    }
    if (removedEntryIds.length > 0) {
      try {
        const deleted = await SupabaseSyncEngine.deleteAccountingEntries(removedEntryIds, tenantId);
        if (!deleted) offlineOutbox.enqueue('entries_delete', removedEntryIds, tenantId);
      } catch (error) {
        console.warn('[Inventory] Opening journal cleanup failed; queueing deletion:', error);
        offlineOutbox.enqueue('entries_delete', removedEntryIds, tenantId);
      }
    }
  };

  const addInventoryItem = async (
    itemData: Omit<InventoryItem, 'id'>,
    openingSource?: InventoryOpeningSource
  ): Promise<InventoryItem> => {
    assertCanMutateData('create');
    if (!hasPermission('inventory:manage_stock')) {
      throw new Error('برای تعریف کالا یا خدمت، مجوز مدیریت انبار لازم است.');
    }
    const currentTenant = resolveTenantId();
    const stock = Number(itemData.stock ?? 0);
    const buyPrice = Number(itemData.buyPrice ?? 0);
    const sellPrice = Number(itemData.sellPrice ?? 0);
    const minStock = Number(itemData.minStock ?? 0);
    if (!itemData.name.trim() || !itemData.code.trim()) {
      throw new Error('نام و کد کالا یا خدمت الزامی است.');
    }
    if ([stock, buyPrice, sellPrice, minStock].some(value => !Number.isFinite(value) || value < 0)) {
      throw new Error('قیمت و موجودی باید عدد معتبر و نامنفی باشند.');
    }
    if (settings.openingPeriodStatus === 'completed' && stock !== 0) {
      throw new Error('پس از پایان عملیات اول دوره، ورود موجودی فقط با ثبت فاکتور خرید مجاز است.');
    }

    const currentInventory = financialStateRef.current.inventory;
    const duplicate = findInventoryDuplicate(
      currentInventory,
      { code: itemData.code, barcode: itemData.barcode },
      currentTenant
    );
    if (duplicate) {
      throw new Error(`کد یا بارکد واردشده قبلاً برای «${duplicate.name}» ثبت شده است.`);
    }

    const updatedAt = new Date().toISOString();
    const resolvedOpeningSource = openingSource || { mode: 'opening_balance' as const };
    const hasOpeningBalance = settings.openingPeriodStatus !== 'completed' &&
      itemData.type !== 'service' && stock > 0 && buyPrice > 0;
    const newItem: InventoryItem = {
      ...itemData,
      name: itemData.name.trim(),
      code: itemData.code.trim(),
      barcode: itemData.barcode?.trim() || undefined,
      buyPrice,
      sellPrice,
      stock,
      minStock,
      id: HabinoAccountingKernel.generateUUID(),
      tenantId: currentTenant,
      updatedAt,
      metadata: {
        ...(itemData.metadata || {}),
        updatedAt,
        stockUpdatedAt: updatedAt,
        ...(hasOpeningBalance ? { inventoryOpeningSource: resolvedOpeningSource } : {})
      }
    };
    const previousEntries = financialStateRef.current.accountingEntries;
    const nextEntries = hasOpeningBalance
      ? replaceInventoryOpeningEntries(previousEntries, newItem, currentTenant, resolvedOpeningSource)
      : previousEntries;
    const nextInventory = [...currentInventory, newItem];
    await persistInventoryLocally(nextInventory, nextEntries);
    syncDefaultWarehouseBalancesLocally(currentTenant, nextInventory);
    await syncEquityCapitalForOpening30101Delta(currentTenant, previousEntries, nextEntries);
    await syncInventoryMutation(currentTenant, { operation: 'upsert', item: newItem });
    await syncOpeningInventoryEntries(currentTenant, previousEntries, nextEntries);
    scheduleSilentCrossModuleWatchdog(currentTenant, 'ADD_INVENTORY_ITEM');
    return newItem;
  };

  const updateInventoryItem = async (
    id: string,
    updated: Partial<InventoryItem>,
    openingSource?: InventoryOpeningSource
  ) => {
    assertCanMutateData('update');
    if (!hasPermission('inventory:manage_stock')) {
      throw new Error('برای ویرایش کالا یا خدمت، مجوز مدیریت انبار لازم است.');
    }
    const currentTenant = resolveTenantId();
    const currentInventory = financialStateRef.current.inventory;
    const existingItem = currentInventory.find(item => item.id === id);
    if (!existingItem) {
      throw new Error('کالای موردنظر یافت نشد.');
    }
    const existingTenantId = existingItem.tenantId || (currentTenant === 'tenant-main' ? 'tenant-main' : '');
    if (existingTenantId !== currentTenant) {
      throw new Error('کالای موردنظر متعلق به فضای کاری فعال نیست.');
    }

    for (const [field, value] of Object.entries({
      stock: updated.stock,
      buyPrice: updated.buyPrice,
      sellPrice: updated.sellPrice,
      minStock: updated.minStock
    })) {
      if (value !== undefined && (!Number.isFinite(Number(value)) || Number(value) < 0)) {
        throw new Error(`${field === 'stock' ? 'موجودی' : 'قیمت و موجودی'} باید عدد معتبر و نامنفی باشند.`);
      }
    }
    if (
      settings.openingPeriodStatus === 'completed' &&
      updated.stock !== undefined &&
      Number(updated.stock) !== Number(existingItem.stock)
    ) {
      throw new Error('پس از پایان عملیات اول دوره، ورود یا اصلاح موجودی فقط با ثبت فاکتور خرید مجاز است.');
    }
    if (
      settings.openingPeriodStatus === 'completed' &&
      existingItem.type !== 'service' &&
      Number(existingItem.stock) > 0 &&
      updated.buyPrice !== undefined &&
      Number(updated.buyPrice) !== Number(existingItem.buyPrice)
    ) {
      throw new Error('تغییر بهای موجودی دارای مانده فقط از طریق سند خرید یا برگشت خرید مجاز است.');
    }
    if (
      settings.openingPeriodStatus === 'completed' &&
      Number(existingItem.stock) > 0 &&
      updated.type !== undefined &&
      updated.type !== existingItem.type
    ) {
      throw new Error('تغییر ماهیت کالای دارای موجودی پس از پایان اول دوره مجاز نیست.');
    }

    const updatedAt = new Date().toISOString();
    const selectedOpeningSource = resolveInventoryOpeningSource(
      financialStateRef.current.accountingEntries,
      existingItem.id,
      openingSource
    );
    const nextItem: InventoryItem = {
      ...existingItem,
      ...updated,
      id: existingItem.id,
      tenantId: existingItem.tenantId || currentTenant,
      name: updated.name !== undefined ? updated.name.trim() : existingItem.name,
      code: updated.code !== undefined ? updated.code.trim() : existingItem.code,
      barcode: updated.barcode !== undefined ? updated.barcode.trim() || undefined : existingItem.barcode,
      updatedAt,
      metadata: {
        ...(existingItem.metadata || {}),
        ...(updated.metadata || {}),
        updatedAt,
        ...(updated.stock !== undefined || updated.buyPrice !== undefined
          ? { stockUpdatedAt: updatedAt }
          : {}),
        ...(openingSource ? { inventoryOpeningSource: openingSource } : {})
      }
    };
    if (!nextItem.name || !nextItem.code) {
      throw new Error('نام و کد کالا یا خدمت الزامی است.');
    }
    const duplicate = findInventoryDuplicate(
      currentInventory,
      { code: nextItem.code, barcode: nextItem.barcode },
      currentTenant,
      id
    );
    if (duplicate) {
      throw new Error(`کد یا بارکد واردشده قبلاً برای «${duplicate.name}» ثبت شده است.`);
    }

    const previousEntries = financialStateRef.current.accountingEntries;
    const openingDocNumber = getInventoryOpeningDocNumber(existingItem.id);
    const shouldMaintainOpeningJournal = settings.openingPeriodStatus !== 'completed' ||
      previousEntries.some(entry =>
        entry.documentNumber === openingDocNumber &&
        (entry.tenantId || 'tenant-main') === currentTenant
      );
    const nextEntries = shouldMaintainOpeningJournal
      ? replaceInventoryOpeningEntries(
          previousEntries,
          nextItem,
          currentTenant,
          selectedOpeningSource
        )
      : previousEntries;
    const nextInventory = currentInventory.map(item => item.id === id ? nextItem : item);
    await persistInventoryLocally(nextInventory, nextEntries);
    syncDefaultWarehouseBalancesLocally(currentTenant, nextInventory);
    await syncEquityCapitalForOpening30101Delta(currentTenant, previousEntries, nextEntries);
    await syncInventoryMutation(currentTenant, { operation: 'upsert', item: nextItem });
    await syncOpeningInventoryEntries(currentTenant, previousEntries, nextEntries);
    scheduleSilentCrossModuleWatchdog(currentTenant, 'UPDATE_INVENTORY_ITEM');
  };

  const postWarehouseInventoryOperation = async (
    operation: WarehouseInventoryOperation,
    warehouses: InventoryWarehouse[]
  ): Promise<{ warehouses: InventoryWarehouse[]; operation: WarehouseInventoryOperation }> => {
    assertCanMutateData('create');
    const currentTenant = resolveTenantId();
    if (!currentUser) throw new Error('نشست کاربری برای عملیات انبار معتبر نیست.');
    if (
      operation.kind === 'count' &&
      !['tenant_owner', 'tenant_accountant'].includes(currentUser.role)
    ) {
      throw new Error('صورت‌جلسه انبارگردانی فقط با تأیید مدیر یا حسابدار ثبت می‌شود.');
    }
    if (
      operation.kind !== 'count' &&
      (!['tenant_owner', 'tenant_accountant', 'tenant_cashier', 'tenant_inventory'].includes(currentUser.role) ||
        !hasPermission('inventory:manage_stock'))
    ) {
      throw new Error('برای ثبت حواله انبار، مجوز مدیریت انبار لازم است.');
    }
    const party = financialStateRef.current.clients.find(client =>
      client.id === operation.counterpartyId && (client.tenantId || currentTenant) === currentTenant
    );
    if (!party) throw new Error('طرف‌حساب باید از فهرست همین مستأجر انتخاب شود.');

    const result = applyWarehouseInventoryOperation({
      tenantId: currentTenant,
      operation,
      warehouses,
      inventory: financialStateRef.current.inventory,
      accountingEntries: financialStateRef.current.accountingEntries
    });
    const newEntries = result.accountingEntries.slice(financialStateRef.current.accountingEntries.length);
    const nextItem = result.inventory.find(item => item.id === operation.itemId);
    if (!nextItem) throw new Error('به‌روزرسانی کالای انبار انجام نشد.');

    try {
      localStorage.setItem(`habino_warehouses_${currentTenant}`, JSON.stringify(result.warehouses));
    } catch (error) {
      console.error('[Warehouse] Could not persist local warehouse balances:', error);
      throw new Error('ذخیره ساختار/موجودی انبار در حافظه محلی ناموفق بود؛ عملیات ثبت نشد.');
    }
    await persistInventoryLocally(result.inventory, result.accountingEntries);
    if (getSupabaseConfig().isConfigured && isValidUuid(currentTenant)) {
      offlineOutbox.enqueue(
        'warehouseOperation',
        { operation, entries: newEntries, item: nextItem, warehouses },
        currentTenant
      );
    }
    scheduleSilentCrossModuleWatchdog(currentTenant, operation.kind === 'count'
      ? 'POST_WAREHOUSE_COUNT'
      : 'POST_WAREHOUSE_TRANSFER');
    return { warehouses: result.warehouses, operation };
  };

  const deleteInventoryItem = async (id: string) => {
    assertCanMutateData('delete');
    if (!hasPermission('inventory:manage_stock')) {
      throw new Error('برای حذف کالا یا خدمت، مجوز مدیریت انبار لازم است.');
    }
    const currentTenant = resolveTenantId();
    const currentInventory = financialStateRef.current.inventory;
    const item = currentInventory.find(existing => existing.id === id);
    if (!item) {
      throw new Error('کالای موردنظر یافت نشد.');
    }
    const itemTenantId = item.tenantId || (currentTenant === 'tenant-main' ? 'tenant-main' : '');
    if (itemTenantId !== currentTenant) {
      throw new Error('کالای موردنظر متعلق به فضای کاری فعال نیست.');
    }
    if (settings.openingPeriodStatus === 'completed' && item.type !== 'service' && Number(item.stock) > 0) {
      throw new Error('حذف کالای دارای موجودی پس از پایان اول دوره مجاز نیست؛ ابتدا با سند مربوط موجودی را تعیین تکلیف کنید.');
    }
    recordInventoryTombstones(currentTenant, [item.id]);
    const previousEntries = financialStateRef.current.accountingEntries;
    const openingDocNumber = getInventoryOpeningDocNumber(item.id);
    const nextEntries = previousEntries.filter(entry =>
      entry.documentNumber !== openingDocNumber ||
      (entry.tenantId || 'tenant-main') !== currentTenant
    );
    const nextInventory = currentInventory.filter(existing => existing.id !== id);
    await persistInventoryLocally(
      nextInventory,
      nextEntries
    );
    syncDefaultWarehouseBalancesLocally(currentTenant, nextInventory, [item.id]);
    await syncEquityCapitalForOpening30101Delta(currentTenant, previousEntries, nextEntries);
    await syncInventoryMutation(currentTenant, { operation: 'delete', id: item.id, item });
    await syncOpeningInventoryEntries(currentTenant, previousEntries, nextEntries);
    scheduleSilentCrossModuleWatchdog(currentTenant, 'DELETE_INVENTORY_ITEM');
  };

  const deleteLoanContract = async (contractId: string): Promise<{ success: boolean }> => {
    assertCanMutateData('delete');
    if (!hasPermission('accounting:manage_installments')) {
      throw new Error('مجوز حذف قرارداد وام و اقساط را ندارید.');
    }
    if (impersonationSession?.isActive && impersonationSession.readOnly) {
      throw new Error('حذف قرارداد وام در نشست فقط‌خواندنی پشتیبان ممنوع است.');
    }
    const currentTenant = resolveTenantId();
    const contract = loanContractsRef.current.find(item =>
      item.id === contractId &&
      (!item.tenantId || item.tenantId === currentTenant)
    );
    if (!contract) throw new Error('قرارداد وام در مستأجر فعال یافت نشد.');

    const snapshot = {
      invoices: financialStateRef.current.invoices,
      accountingEntries: financialStateRef.current.accountingEntries,
      clients: financialStateRef.current.clients,
      transactions: financialStateRef.current.transactions,
      installments: financialStateRef.current.installments,
      checks: financialStateRef.current.checks,
      projects: financialStateRef.current.projects,
      inventory: financialStateRef.current.inventory,
      bankAccounts: financialStateRef.current.bankAccounts,
      loanContracts: loanContractsRef.current
    };
    const previousBankAccounts = financialStateRef.current.bankAccounts;
    const result = HabinoAtomicTransactionWrapper.atomicDeleteLoanContract(
      snapshot,
      contractId,
      currentTenant,
      { allowReversePayments: true }
    );

    financialStateRef.current = {
      ...financialStateRef.current,
      transactions: result.nextState.transactions,
      accountingEntries: result.nextState.accountingEntries,
      clients: result.nextState.clients,
      bankAccounts: result.nextState.bankAccounts
    };
    loanContractsRef.current = result.nextState.loanContracts || [];
    setLoanContracts(loanContractsRef.current);
    setTransactions(result.nextState.transactions);
    setAccountingEntries(result.nextState.accountingEntries);
    setClients(result.nextState.clients);
    if (result.nextState.bankAccounts) setBankAccounts(result.nextState.bankAccounts);

    if (getIsSupabaseConfigured()) {
      await SupabaseSyncEngine.deleteLoanContract(
        contractId,
        currentTenant,
        result.removedTransactionIds,
        result.removedAccountingEntryIds
      );
      if (result.nextState.bankAccounts) {
        const changedBanks = result.nextState.bankAccounts.filter(bank =>
          !previousBankAccounts.some(previous => previous.id === bank.id && previous.balance === bank.balance)
        );
        changedBanks.forEach(bank => offlineOutbox.enqueue('bankAccount', bank, currentTenant));
      }
      const changedClient = result.nextState.clients.find(client => client.id === contract.clientId);
      if (changedClient) offlineOutbox.enqueue('client', changedClient, currentTenant);
      result.removedTransactionIds.forEach(id =>
        offlineOutbox.enqueue('entries_delete', [id], currentTenant)
      );
      result.removedAccountingEntryIds.forEach(id =>
        offlineOutbox.enqueue('entries_delete', [id], currentTenant)
      );
    }
    scheduleSilentCrossModuleWatchdog(currentTenant, 'DELETE_LOAN_CONTRACT');
    return { success: true };
  };

  const updateLoanContractForm = async (
    contractId: string,
    contractForm: LoanContractFormDocument
  ): Promise<LoanContract> => {
    assertCanMutateData('update');
    if (!hasPermission('accounting:manage_installments')) {
      throw new Error('مجوز ویرایش فرم قرارداد وام را ندارید.');
    }
    const currentTenant = resolveTenantId();
    if (!currentTenant || currentTenant === 'all') {
      throw new Error('برای ذخیره فرم قرارداد وام، یک مستأجر مشخص را انتخاب کنید.');
    }
    const snapshot = {
      invoices: financialStateRef.current.invoices,
      accountingEntries: financialStateRef.current.accountingEntries,
      clients: financialStateRef.current.clients,
      transactions: financialStateRef.current.transactions,
      installments: financialStateRef.current.installments,
      checks: financialStateRef.current.checks,
      projects: financialStateRef.current.projects,
      inventory: financialStateRef.current.inventory,
      bankAccounts: financialStateRef.current.bankAccounts,
      loanContracts: loanContractsRef.current
    };
    const result = HabinoAtomicTransactionWrapper.atomicUpdateLoanContractForm(
      snapshot,
      {
        contractId,
        contractForm: {
          ...contractForm,
          updatedBy: contractForm.updatedBy || currentUser?.email || currentUser?.fullName || currentUser?.id || 'authorized-user'
        }
      },
      currentTenant
    );
    loanContractsRef.current = result.nextState.loanContracts || [];
    setLoanContracts(loanContractsRef.current);
    if (getIsSupabaseConfigured()) {
      offlineOutbox.enqueue('loanContract', result.loanContract, currentTenant);
    }
    return result.loanContract;
  };

  const createLoanContract = async (input: CreateLoanContractInput): Promise<LoanContract> => {
    assertCanMutateData('create');
    if (!hasPermission('accounting:manage_installments')) {
      throw new Error('مجوز ثبت قرارداد وام و اقساط را ندارید.');
    }
    const currentTenant = resolveTenantId();
    if (!currentTenant || currentTenant === 'all') {
      throw new Error('برای ثبت قرارداد وام، یک مستأجر مشخص را انتخاب کنید.');
    }
    const snapshot = {
      invoices: financialStateRef.current.invoices,
      accountingEntries: financialStateRef.current.accountingEntries,
      clients: financialStateRef.current.clients,
      transactions: financialStateRef.current.transactions,
      installments: financialStateRef.current.installments,
      checks: financialStateRef.current.checks,
      projects: financialStateRef.current.projects,
      inventory: financialStateRef.current.inventory,
      bankAccounts: financialStateRef.current.bankAccounts,
      loanContracts: loanContractsRef.current
    };
    const result = HabinoAtomicTransactionWrapper.atomicCreateLoanContract(snapshot, input, currentTenant);
    financialStateRef.current = {
      ...financialStateRef.current,
      transactions: result.nextState.transactions,
      accountingEntries: result.nextState.accountingEntries,
      clients: result.nextState.clients,
      bankAccounts: result.nextState.bankAccounts
    };
    loanContractsRef.current = result.nextState.loanContracts || [];
    setLoanContracts(loanContractsRef.current);
    setTransactions(result.nextState.transactions);
    setAccountingEntries(result.nextState.accountingEntries);
    setClients(result.nextState.clients);
    if (result.nextState.bankAccounts) setBankAccounts(result.nextState.bankAccounts);
    if (getIsSupabaseConfigured()) {
      offlineOutbox.enqueue('loanContract', result.loanContract, currentTenant);
      offlineOutbox.enqueue('transaction', result.transaction, currentTenant);
      offlineOutbox.enqueue('entries', result.accountingEntries, currentTenant);
      offlineOutbox.enqueue('client', result.client, currentTenant);
      offlineOutbox.enqueue('bankAccount', result.bankAccount, currentTenant);
    }
    scheduleSilentCrossModuleWatchdog(currentTenant, 'CREATE_LOAN_CONTRACT');
    return result.loanContract;
  };

  const recordLoanInstallmentPayment = async (
    input: RecordLoanInstallmentPaymentInput
  ): Promise<Transaction> => {
    assertCanMutateData('create');
    if (!hasPermission('accounting:manage_installments')) {
      throw new Error('مجوز ثبت پرداخت قسط وام را ندارید.');
    }
    const currentTenant = resolveTenantId();
    if (!currentTenant || currentTenant === 'all') {
      throw new Error('برای ثبت پرداخت قسط وام، یک مستأجر مشخص را انتخاب کنید.');
    }
    const snapshot = {
      invoices: financialStateRef.current.invoices,
      accountingEntries: financialStateRef.current.accountingEntries,
      clients: financialStateRef.current.clients,
      transactions: financialStateRef.current.transactions,
      installments: financialStateRef.current.installments,
      checks: financialStateRef.current.checks,
      projects: financialStateRef.current.projects,
      inventory: financialStateRef.current.inventory,
      bankAccounts: financialStateRef.current.bankAccounts,
      loanContracts: loanContractsRef.current
    };
    const result = HabinoAtomicTransactionWrapper.atomicRecordLoanInstallmentPayment(
      snapshot,
      input,
      currentTenant
    );
    financialStateRef.current = {
      ...financialStateRef.current,
      transactions: result.nextState.transactions,
      accountingEntries: result.nextState.accountingEntries,
      clients: result.nextState.clients,
      bankAccounts: result.nextState.bankAccounts
    };
    loanContractsRef.current = result.nextState.loanContracts || [];
    setLoanContracts(loanContractsRef.current);
    setTransactions(result.nextState.transactions);
    setAccountingEntries(result.nextState.accountingEntries);
    setClients(result.nextState.clients);
    if (result.nextState.bankAccounts) setBankAccounts(result.nextState.bankAccounts);
    if (getIsSupabaseConfigured()) {
      offlineOutbox.enqueue('loanContract', result.loanContract, currentTenant);
      offlineOutbox.enqueue('transaction', result.transaction, currentTenant);
      offlineOutbox.enqueue('entries', result.accountingEntries, currentTenant);
      offlineOutbox.enqueue('client', result.client, currentTenant);
      offlineOutbox.enqueue('bankAccount', result.bankAccount, currentTenant);
    }
    scheduleSilentCrossModuleWatchdog(currentTenant, 'RECORD_LOAN_INSTALLMENT_PAYMENT');
    return result.transaction;
  };

  const createInstallmentPlan = async (input: CreateInstallmentPlanInput): Promise<Installment[]> => {
    assertCanMutateData('create');
    if (!hasPermission('accounting:manage_installments')) {
      throw new Error('مجوز تأیید برنامه اقساط را ندارید.');
    }
    const targetInvoice = financialStateRef.current.invoices.find(item => item.id === input.invoiceId);
    const currentTenant = (activeTenantId && activeTenantId !== 'all')
      ? activeTenantId
      : (currentUser?.tenantId && currentUser.tenantId !== 'all'
        ? currentUser.tenantId
        : (currentUser?.role === 'super_admin'
          ? (targetInvoice?.tenantId && targetInvoice.tenantId !== 'all' ? targetInvoice.tenantId : resolveTenantId())
          : ''));
    if (!currentTenant) throw new Error('برای ثبت برنامه اقساط، ابتدا یک مستأجر مشخص را انتخاب کنید.');

    const currentSnapshot = {
      invoices: financialStateRef.current.invoices,
      accountingEntries: financialStateRef.current.accountingEntries,
      clients: financialStateRef.current.clients,
      transactions: financialStateRef.current.transactions,
      installments: financialStateRef.current.installments,
      checks: financialStateRef.current.checks,
      projects: financialStateRef.current.projects,
      bankAccounts: financialStateRef.current.bankAccounts
    };
    const result = HabinoAtomicTransactionWrapper.atomicCreateInstallmentPlan(
      currentSnapshot,
      { ...input, approvedBy: currentUser?.id || currentUser?.email || input.approvedBy },
      currentTenant
    );
    const nextState = { ...financialStateRef.current, ...result.nextState };
    financialStateRef.current = nextState;
    setInvoices(nextState.invoices);
    setInstallments(nextState.installments);
    setAccountingEntries(nextState.accountingEntries);
    setClients(nextState.clients);
    try {
      localStorage.setItem('habino_installments', JSON.stringify(nextState.installments));
      localStorage.setItem('habino_invoices', JSON.stringify(nextState.invoices));
      localStorage.setItem('habino_entries', JSON.stringify(nextState.accountingEntries));
      localStorage.setItem('habino_clients', JSON.stringify(nextState.clients));
    } catch (error) {
      console.error('[InstallmentPlan] Failed to persist the atomic local snapshot:', error);
    }

    if (getIsSupabaseConfigured() && isValidUuid(currentTenant)) {
      if (result.accountingEntries.length > 0) {
        const updatedClient = result.nextState.clients.find(client => client.id === result.invoice.clientId);
        if (updatedClient) offlineOutbox.enqueue('client', updatedClient, currentTenant);
      }
      offlineOutbox.removePendingInvoiceMutations(result.invoice.id, currentTenant);
      offlineOutbox.enqueue('invoice', {
        invoice: result.invoice,
        accountingEntries: result.nextState.accountingEntries
      }, currentTenant);
      result.installments.forEach(installment => offlineOutbox.enqueue('installment', installment, currentTenant));
    }
    scheduleSilentCrossModuleWatchdog(currentTenant, 'CREATE_INSTALLMENT_PLAN');
    return result.installments;
  };

  const addInstallment = async (
    request: Pick<Installment, 'invoiceId' | 'installmentNumber' | 'totalInstallments' | 'amount' | 'dueDate' | 'clientId'> &
      Partial<Pick<Installment, 'clientName' | 'status'>>
  ): Promise<Installment> => {
    assertCanMutateData('create');
    if (request.installmentNumber !== 1) {
      throw new Error('برنامه اقساط باید یک‌جا و از فاکتور معتبر ایجاد شود.');
    }
    const invoice = financialStateRef.current.invoices.find(item => item.id === request.invoiceId);
    if (!invoice ||
        Math.round(Number(invoice.remainingAmount) * 100) / 100 !== Math.round(Number(request.amount) * 100) / 100) {
      throw new Error('مبلغ قسط باید با مانده کامل فاکتور انتخاب‌شده برابر باشد.');
    }
    const [installment] = await createInstallmentPlan({
      invoiceId: request.invoiceId,
      totalInstallments: request.totalInstallments,
      firstDueDate: request.dueDate,
      totalInterest: 0,
      totalServiceFee: 0,
      approvedBy: currentUser?.id || currentUser?.email || ''
    });
    return installment;
  };

  const recordInstallmentPayment = async (input: RecordInstallmentPaymentInput): Promise<Transaction> => {
    assertCanMutateData('create');
    if (!hasPermission('accounting:manage_installments')) {
      throw new Error('مجوز ثبت دریافت قسط را ندارید.');
    }
    const targetInstallment = financialStateRef.current.installments.find(item => item.id === input.installmentId);
    const currentTenant = (activeTenantId && activeTenantId !== 'all')
      ? activeTenantId
      : (currentUser?.tenantId && currentUser.tenantId !== 'all'
        ? currentUser.tenantId
        : (currentUser?.role === 'super_admin'
          ? (targetInstallment?.tenantId && targetInstallment.tenantId !== 'all' ? targetInstallment.tenantId : resolveTenantId())
          : ''));
    if (!currentTenant) throw new Error('برای ثبت دریافت قسط، ابتدا یک مستأجر مشخص را انتخاب کنید.');

    const currentSnapshot = {
      invoices: financialStateRef.current.invoices,
      accountingEntries: financialStateRef.current.accountingEntries,
      clients: financialStateRef.current.clients,
      transactions: financialStateRef.current.transactions,
      installments: financialStateRef.current.installments,
      checks: financialStateRef.current.checks,
      projects: financialStateRef.current.projects,
      bankAccounts: financialStateRef.current.bankAccounts
    };
    const result = HabinoAtomicTransactionWrapper.atomicRecordInstallmentPayment(currentSnapshot, input, currentTenant);
    const nextState = { ...financialStateRef.current, ...result.nextState };
    financialStateRef.current = nextState;
    setInvoices(nextState.invoices);
    setInstallments(nextState.installments);
    setAccountingEntries(nextState.accountingEntries);
    setTransactions(nextState.transactions);
    setClients(nextState.clients);
    if (nextState.bankAccounts) setBankAccounts(nextState.bankAccounts);
    try {
      localStorage.setItem('habino_transactions', JSON.stringify(nextState.transactions));
      localStorage.setItem('habino_banks', JSON.stringify(nextState.bankAccounts || []));
      localStorage.setItem('habino_installments', JSON.stringify(nextState.installments));
      localStorage.setItem('habino_invoices', JSON.stringify(nextState.invoices));
      localStorage.setItem('habino_entries', JSON.stringify(nextState.accountingEntries));
      localStorage.setItem('habino_clients', JSON.stringify(nextState.clients));
    } catch (error) {
      console.error('[InstallmentPayment] Failed to persist the atomic local snapshot:', error);
    }

    if (getIsSupabaseConfigured()) {
      offlineOutbox.enqueue('invoice', {
        invoice: result.invoice,
        accountingEntries: result.nextState.accountingEntries
      }, currentTenant);
      offlineOutbox.enqueue('installment', result.installment, currentTenant);
      offlineOutbox.enqueue('transaction', result.transaction, currentTenant);
      offlineOutbox.enqueue('entries', result.accountingEntries, currentTenant);
      offlineOutbox.enqueue('client', result.client, currentTenant);
      if (result.bankAccount) offlineOutbox.enqueue('bankAccount', result.bankAccount, currentTenant);
    }
    scheduleSilentCrossModuleWatchdog(currentTenant, 'RECORD_INSTALLMENT_PAYMENT');
    return result.transaction;
  };

  const syncEquityCapitalForOpening30101Delta = async (
    tenantId: string,
    previousEntries: AccountingEntry[],
    nextEntries: AccountingEntry[]
  ): Promise<void> => {
    const partnerDeltas = new Map<string, { title: string; delta: number }>();
    const accumulate = (entries: AccountingEntry[], sign: 1 | -1) => {
      entries.forEach(entry => {
        if ((entry.tenantId || 'tenant-main') !== tenantId) return;
        if (
          !entry.documentNumber?.startsWith('DOC-OPN-BNK-') &&
          !entry.documentNumber?.startsWith('DOC-OPN-INV-')
        ) return;
        if (entry.accountCode !== '30101' || !entry.tafsiliCode) return;
        const netCredit = (Number(entry.credit) || 0) - (Number(entry.debit) || 0);
        if (Math.abs(netCredit) <= 0.001) return;
        const current = partnerDeltas.get(entry.tafsiliCode) || {
          title: entry.tafsiliTitle || `شریک ${entry.tafsiliCode}`,
          delta: 0
        };
        current.delta += sign * netCredit;
        if (entry.tafsiliTitle) current.title = entry.tafsiliTitle;
        partnerDeltas.set(entry.tafsiliCode, current);
      });
    };

    accumulate(previousEntries, -1);
    accumulate(nextEntries, 1);

    const hasChange = Array.from(partnerDeltas.values()).some(item => Math.abs(item.delta) > 0.01);
    if (!hasChange) return;

    try {
      const asOfDate = getCurrentJalaliDate();
      const nowIso = new Date().toISOString();
      const [existingProfiles, existingPositions] = await Promise.all([
        loadEquityRecords<EquityCompanyProfile>('equityCompanyProfiles', tenantId),
        loadEquityRecords<EquityOwnershipPosition>('equityOwnershipPositions', tenantId)
      ]);

      const latestPositions = getLatestOwnershipPositions(existingPositions, '9999/12/29');
      const posByCode = new Map<string, EquityOwnershipPosition>();
      latestPositions.forEach(pos => posByCode.set(pos.ownerTafsiliCode, pos));

      partnerDeltas.forEach((change, partnerCode) => {
        if (Math.abs(change.delta) <= 0.01) return;
        const existing = posByCode.get(partnerCode);
        if (existing) {
          const nextCommitted = Math.max(0, Math.round(((Number(existing.committedCapital) || 0) + change.delta) * 100) / 100);
          const nextPaid = Math.max(0, Math.round(((Number(existing.paidCapital) || 0) + change.delta) * 100) / 100);
          posByCode.set(partnerCode, {
            ...existing,
            ownerName: change.title || existing.ownerName,
            committedCapital: nextCommitted,
            paidCapital: nextPaid,
            version: (existing.version || 1) + 1,
            updatedAt: nowIso
          });
        } else if (change.delta > 0) {
          posByCode.set(partnerCode, {
            id: HabinoAccountingKernel.generateUUID(),
            tenantId,
            ownerTafsiliCode: partnerCode,
            ownerName: change.title,
            effectiveDate: asOfDate,
            ownershipPercent: 0,
            committedCapital: change.delta,
            paidCapital: change.delta,
            version: 1,
            updatedAt: nowIso
          });
        }
      });

      const allPositions = Array.from(posByCode.values());
      const activePositions = allPositions.filter(p => (Number(p.committedCapital) || 0) > 0 || (Number(p.shareCount) || 0) > 0);
      const totalCommitted = activePositions.reduce((sum, p) => sum + (Number(p.committedCapital) || 0), 0);

      let assignedPercent = 0;
      const finalPositions = allPositions.map(pos => {
        if ((Number(pos.committedCapital) || 0) <= 0) {
          return { ...pos, ownershipPercent: 0, updatedAt: nowIso };
        }
        const activeIdx = activePositions.findIndex(a => a.ownerTafsiliCode === pos.ownerTafsiliCode);
        let pct = 0;
        if (totalCommitted > 0) {
          if (activeIdx === activePositions.length - 1) {
            pct = Math.max(0, Math.round((100 - assignedPercent) * 10000) / 10000);
          } else {
            pct = Math.round(((Number(pos.committedCapital) || 0) / totalCommitted) * 100 * 10000) / 10000;
            assignedPercent += pct;
          }
        }
        return { ...pos, ownershipPercent: pct, updatedAt: nowIso };
      });

      for (const pos of finalPositions) {
        await saveEquityRecord('equityOwnershipPositions', pos);
      }

      const latestProfile = existingProfiles
        .sort((a, b) => (b.effectiveDate || '').localeCompare(a.effectiveDate || ''))[0];
      const nextProfile: EquityCompanyProfile = latestProfile
        ? {
            ...latestProfile,
            registeredCapital: totalCommitted,
            version: (latestProfile.version || 1) + 1,
            updatedAt: nowIso
          }
        : {
            id: HabinoAccountingKernel.generateUUID(),
            tenantId,
            legalForm: 'other',
            registeredCapital: totalCommitted,
            currency: settings.currency,
            effectiveDate: asOfDate,
            version: 1,
            updatedAt: nowIso
          };
      await saveEquityRecord('equityCompanyProfiles', nextProfile);
    } catch (eqErr) {
      console.warn('[Store] Failed to synchronize 30101 equity ownership record:', eqErr);
    }
  };

  const addBankAccount = async (
    bankData: Omit<BankAccount, 'id'>,
    openingSource?: BankOpeningSource
  ): Promise<BankAccount> => {
    assertCanMutateData('create');
    if (settings.openingPeriodStatus === 'completed' && Number(bankData.balance || 0) !== 0) {
      throw new Error('پس از پایان عملیات اول دوره، مانده صندوق یا بانک باید با سند دریافت یا پرداخت ثبت شود.');
    }

    const currentTenant = (activeTenantId && activeTenantId !== 'all')
      ? activeTenantId
      : (currentUser?.tenantId && currentUser.tenantId !== 'all')
      ? currentUser.tenantId
      : 'tenant-main';

    const currentSnapshot = {
      invoices: financialStateRef.current.invoices,
      accountingEntries: financialStateRef.current.accountingEntries,
      clients: financialStateRef.current.clients,
      transactions: financialStateRef.current.transactions,
      installments: financialStateRef.current.installments,
      checks: financialStateRef.current.checks,
      projects: financialStateRef.current.projects,
      inventory: financialStateRef.current.inventory,
      bankAccounts: financialStateRef.current.bankAccounts
    };

    const { nextState, bankAccount: newBank } = HabinoAtomicTransactionWrapper.atomicRegisterBankAccount(
      currentSnapshot,
      bankData,
      currentTenant,
      openingSource
    );

    const nextBankAccounts = nextState.bankAccounts || [];
    financialStateRef.current = {
      ...financialStateRef.current,
      bankAccounts: nextBankAccounts,
      accountingEntries: nextState.accountingEntries
    };
    setBankAccounts(nextBankAccounts);
    setAccountingEntries(nextState.accountingEntries);

    try {
      localStorage.setItem('habino_banks', JSON.stringify(nextBankAccounts));
      localStorage.setItem('habino_entries', JSON.stringify(nextState.accountingEntries));
    } catch (e) {
      console.warn('LocalStorage save failed:', e);
    }

    await syncEquityCapitalForOpening30101Delta(
      currentTenant,
      currentSnapshot.accountingEntries,
      nextState.accountingEntries
    );

    if (getIsSupabaseConfigured()) {
      SupabaseSyncEngine.syncBankAccount(newBank, currentTenant).then(synced => {
        if (!synced) offlineOutbox.enqueue('bankAccount', newBank, currentTenant);
      }).catch(error => {
        console.error('[Store] Failed to sync cash/bank account:', error);
        offlineOutbox.enqueue('bankAccount', newBank, currentTenant);
      });
      const existingEntryIds = new Set(currentSnapshot.accountingEntries.map(entry => entry.id));
      const newOpeningEntries = nextState.accountingEntries.filter(entry =>
        !existingEntryIds.has(entry.id) && entry.documentNumber?.startsWith('DOC-OPN')
      );
      if (newOpeningEntries.length > 0) {
        SupabaseSyncEngine.syncAccountingEntries(newOpeningEntries, currentTenant).catch(() => {
          offlineOutbox.enqueue('entries', newOpeningEntries, currentTenant);
        });
      }
    }
    scheduleSilentCrossModuleWatchdog(currentTenant, 'ADD_BANK_ACCOUNT');
    return newBank;
  };

  const updateBankAccount = async (
    id: string,
    updated: Partial<BankAccount>,
    openingSource?: BankOpeningSource,
    openingBalanceUpdate = true
  ) => {
    assertCanMutateData('update');
    const existingBank = financialStateRef.current.bankAccounts.find(b => b.id === id);
    if (!existingBank) {
      throw new Error('حساب بانکی یا صندوق موردنظر یافت نشد.');
    }
    const isBalanceEdited = updated.balance !== undefined && Number(updated.balance) !== Number(existingBank.balance);
    if (settings.openingPeriodStatus === 'completed' && (isBalanceEdited || (openingBalanceUpdate && openingSource !== undefined))) {
      throw new Error('پس از پایان عملیات اول دوره، تغییر مانده اول دوره صندوق یا بانک مجاز نیست و گردش‌ها باید با سند دریافت یا پرداخت ثبت شوند.');
    }

    const currentTenant = (activeTenantId && activeTenantId !== 'all')
      ? activeTenantId
      : (currentUser?.tenantId && currentUser.tenantId !== 'all')
      ? currentUser.tenantId
      : 'tenant-main';

    const currentSnapshot = {
      invoices: financialStateRef.current.invoices,
      accountingEntries: financialStateRef.current.accountingEntries,
      clients: financialStateRef.current.clients,
      transactions: financialStateRef.current.transactions,
      installments: financialStateRef.current.installments,
      checks: financialStateRef.current.checks,
      projects: financialStateRef.current.projects,
      inventory: financialStateRef.current.inventory,
      bankAccounts: financialStateRef.current.bankAccounts
    };

    const { nextState, bankAccount: updatedBank } = HabinoAtomicTransactionWrapper.atomicUpdateBankAccount(
      currentSnapshot,
      id,
      updated,
      currentTenant,
      openingSource,
      settings.openingPeriodStatus !== 'completed' && openingBalanceUpdate
    );

    const nextBankAccounts = nextState.bankAccounts || [];
    financialStateRef.current = {
      ...financialStateRef.current,
      bankAccounts: nextBankAccounts,
      accountingEntries: nextState.accountingEntries
    };
    setBankAccounts(nextBankAccounts);
    setAccountingEntries(nextState.accountingEntries);

    try {
      localStorage.setItem('habino_banks', JSON.stringify(nextBankAccounts));
      localStorage.setItem('habino_entries', JSON.stringify(nextState.accountingEntries));
    } catch (e) {
      console.warn('LocalStorage save failed:', e);
    }

    await syncEquityCapitalForOpening30101Delta(
      currentTenant,
      currentSnapshot.accountingEntries,
      nextState.accountingEntries
    );

    if (getIsSupabaseConfigured()) {
      SupabaseSyncEngine.syncBankAccount(updatedBank, currentTenant).then(synced => {
        if (!synced) offlineOutbox.enqueue('bankAccount', updatedBank, currentTenant);
      }).catch(() => {
        offlineOutbox.enqueue('bankAccount', updatedBank, currentTenant);
      });

      const prevEntryMap = new Map(currentSnapshot.accountingEntries.map(e => [e.id, JSON.stringify(e)]));
      const changedEntries = (nextState.accountingEntries || []).filter(e =>
        (e.tenantId || 'tenant-main') === currentTenant && prevEntryMap.get(e.id) !== JSON.stringify(e)
      );
      if (changedEntries.length > 0) {
        SupabaseSyncEngine.syncAccountingEntries(changedEntries, currentTenant).catch(() => {
          offlineOutbox.enqueue('entries', changedEntries, currentTenant);
        });
      }
      const nextEntryIdSet = new Set((nextState.accountingEntries || []).map(e => e.id));
      const removedEntryIds = currentSnapshot.accountingEntries
        .filter(e => (e.tenantId || 'tenant-main') === currentTenant && !nextEntryIdSet.has(e.id))
        .map(e => e.id);
      if (removedEntryIds.length > 0) {
        SupabaseSyncEngine.deleteAccountingEntries(removedEntryIds, currentTenant).then(deleted => {
          if (!deleted) offlineOutbox.enqueue('entries_delete', removedEntryIds, currentTenant);
        }).catch(() => {
          offlineOutbox.enqueue('entries_delete', removedEntryIds, currentTenant);
        });
      }
    }
    scheduleSilentCrossModuleWatchdog(currentTenant, 'UPDATE_BANK_ACCOUNT');
  };

  const deleteBankAccount = async (id: string) => {
    assertCanMutateData('delete');
    const currentTenant = (activeTenantId && activeTenantId !== 'all')
      ? activeTenantId
      : (currentUser?.tenantId && currentUser.tenantId !== 'all')
      ? currentUser.tenantId
      : 'tenant-main';

    const currentSnapshot = {
      invoices: financialStateRef.current.invoices,
      accountingEntries: financialStateRef.current.accountingEntries,
      clients: financialStateRef.current.clients,
      transactions: financialStateRef.current.transactions,
      installments: financialStateRef.current.installments,
      checks: financialStateRef.current.checks,
      projects: financialStateRef.current.projects,
      inventory: financialStateRef.current.inventory,
      bankAccounts: financialStateRef.current.bankAccounts
    };

    const nextState = HabinoAtomicTransactionWrapper.atomicDeleteBankAccount(currentSnapshot, id);
    const nextBankAccounts = nextState.bankAccounts || [];
    financialStateRef.current = {
      ...financialStateRef.current,
      bankAccounts: nextBankAccounts,
      accountingEntries: nextState.accountingEntries
    };
    setBankAccounts(nextBankAccounts);
    setAccountingEntries(nextState.accountingEntries);

    try {
      localStorage.setItem('habino_banks', JSON.stringify(nextBankAccounts));
      localStorage.setItem('habino_entries', JSON.stringify(nextState.accountingEntries));
    } catch (e) {
      console.warn('LocalStorage save failed:', e);
    }

    await syncEquityCapitalForOpening30101Delta(
      currentTenant,
      currentSnapshot.accountingEntries,
      nextState.accountingEntries
    );

    if (getIsSupabaseConfigured()) {
      SupabaseSyncEngine.deleteBankAccount(id, currentTenant).catch(() => {});
      const nextEntryIdSet = new Set((nextState.accountingEntries || []).map(e => e.id));
      const removedEntryIds = currentSnapshot.accountingEntries
        .filter(e => (e.tenantId || 'tenant-main') === currentTenant && !nextEntryIdSet.has(e.id))
        .map(e => e.id);
      if (removedEntryIds.length > 0) {
        SupabaseSyncEngine.deleteAccountingEntries(removedEntryIds, currentTenant).then(deleted => {
          if (!deleted) offlineOutbox.enqueue('entries_delete', removedEntryIds, currentTenant);
        }).catch(() => {
          offlineOutbox.enqueue('entries_delete', removedEntryIds, currentTenant);
        });
      }
    }
    scheduleSilentCrossModuleWatchdog(currentTenant, 'DELETE_BANK_ACCOUNT');
  };

  const addProject = async (projData: Omit<Project, 'id'>): Promise<Project> => {
    assertCanMutateData('create');
    if (!projData.clientId || projData.clientId.trim() === '') {
      throw new Error('ثبت سند بدون انتخاب مخاطب مجاز نیست.');
    }
    const currentTenant = resolveTenantId();
    const newProj: Project = {
      ...projData,
      id: HabinoAccountingKernel.generateUUID(),
      tenantId: currentTenant
    };
    const nextProjects = [...financialStateRef.current.projects, newProj];
    financialStateRef.current = { ...financialStateRef.current, projects: nextProjects };
    setProjects(nextProjects);

    if (getIsSupabaseConfigured()) {
      let synced = false;
      try {
        synced = await SupabaseSyncEngine.syncProject(newProj, currentTenant);
      } catch (error) {
        console.warn('[Store] Failed to sync new project; queued for retry:', error);
      }

      if (!synced) {
        await HabinoOfflineQueue.enqueue({
          tenantId: currentTenant,
          entityType: 'project',
          operation: 'upsert',
          payload: newProj
        });
      }
    }

    return newProj;
  };

  const updateProject = async (id: string, updated: Partial<Project>) => {
    assertCanMutateData('update');
    const updatedProject = financialStateRef.current.projects.find(project => project.id === id);
    if (!updatedProject) throw new Error('پروژه موردنظر یافت نشد.');
    const nextProject = { ...updatedProject, ...updated };
    const nextProjects = financialStateRef.current.projects.map(project =>
      project.id === id ? nextProject : project
    );
    financialStateRef.current = { ...financialStateRef.current, projects: nextProjects };
    setProjects(nextProjects);

    if (getIsSupabaseConfigured()) {
      const synced = await SupabaseSyncEngine.syncProject(nextProject, nextProject.tenantId || activeTenantId);
      if (!synced) {
        throw new Error('تغییرات پروژه محلی ذخیره شد، اما همگام‌سازی ابری انجام نشد.');
      }
    }
  };

  const deleteProject = async (id: string) => {
    assertCanMutateData('delete');
    const currentSnapshot = {
      invoices: financialStateRef.current.invoices,
      accountingEntries: financialStateRef.current.accountingEntries,
      clients: financialStateRef.current.clients,
      transactions: financialStateRef.current.transactions,
      installments: financialStateRef.current.installments,
      checks: financialStateRef.current.checks,
      projects: financialStateRef.current.projects,
      inventory: financialStateRef.current.inventory
    };

    const nextState = HabinoAtomicTransactionWrapper.atomicDeleteProject(
      currentSnapshot,
      id
    );

    financialStateRef.current = {
      ...financialStateRef.current,
      projects: nextState.projects,
      accountingEntries: nextState.accountingEntries,
      transactions: nextState.transactions,
      invoices: nextState.invoices
    };

    setProjects(nextState.projects);
    setAccountingEntries(nextState.accountingEntries);
    setTransactions(nextState.transactions);
    setInvoices(nextState.invoices);
  };

  const registerProjectAdvance = async (params: {
    projectId: string;
    amount: number;
    date: string;
    description: string;
  }): Promise<void> => {
    assertCanMutateData('create');
    const currentTenant = resolveTenantId();

    const currentSnapshot = {
      invoices: financialStateRef.current.invoices,
      accountingEntries: financialStateRef.current.accountingEntries,
      clients: financialStateRef.current.clients,
      transactions: financialStateRef.current.transactions,
      installments: financialStateRef.current.installments,
      checks: financialStateRef.current.checks,
      projects: financialStateRef.current.projects,
      inventory: financialStateRef.current.inventory
    };

    const nextState = HabinoAtomicTransactionWrapper.atomicRegisterProjectAdvance(
      currentSnapshot,
      { ...params, tenantId: currentTenant }
    );

    financialStateRef.current = {
      ...financialStateRef.current,
      accountingEntries: nextState.accountingEntries,
      clients: nextState.clients,
      transactions: nextState.transactions,
      projects: nextState.projects
    };

    setAccountingEntries(nextState.accountingEntries);
    setClients(nextState.clients);
    setTransactions(nextState.transactions);
    setProjects(nextState.projects);
  };

  const closeProjectProfit = async (params: {
    projectId: string;
    date: string;
  }): Promise<void> => {
    assertCanMutateData('update');
    const currentTenant = resolveTenantId();

    const currentSnapshot = {
      invoices: financialStateRef.current.invoices,
      accountingEntries: financialStateRef.current.accountingEntries,
      clients: financialStateRef.current.clients,
      transactions: financialStateRef.current.transactions,
      installments: financialStateRef.current.installments,
      checks: financialStateRef.current.checks,
      projects: financialStateRef.current.projects,
      inventory: financialStateRef.current.inventory
    };

    const nextState = HabinoAtomicTransactionWrapper.atomicCloseProjectProfit(
      currentSnapshot,
      { ...params, tenantId: currentTenant }
    );

    financialStateRef.current = {
      ...financialStateRef.current,
      accountingEntries: nextState.accountingEntries,
      projects: nextState.projects
    };

    setAccountingEntries(nextState.accountingEntries);
    setProjects(nextState.projects);
  };

  const batchSettleInvoices = async (
    settlements: BatchInvoiceSettlementItem[],
    operationDate?: string
  ): Promise<BatchSettlementResult> => {
    assertCanMutateData('update');
    const currentTenant = resolveTenantId();

    const currentSnapshot = {
      invoices: financialStateRef.current.invoices,
      accountingEntries: financialStateRef.current.accountingEntries,
      clients: financialStateRef.current.clients,
      transactions: financialStateRef.current.transactions,
      installments: financialStateRef.current.installments,
      checks: financialStateRef.current.checks,
      projects: financialStateRef.current.projects,
      inventory: financialStateRef.current.inventory
    };

    const { nextState, result } = HabinoAtomicTransactionWrapper.atomicBatchSettleInvoices(
      currentSnapshot,
      settlements,
      currentTenant,
      operationDate
    );

    financialStateRef.current = {
      ...financialStateRef.current,
      invoices: nextState.invoices,
      accountingEntries: nextState.accountingEntries,
      clients: nextState.clients,
      transactions: nextState.transactions,
      checks: nextState.checks
    };

    setInvoices(nextState.invoices);
    setAccountingEntries(nextState.accountingEntries);
    setClients(nextState.clients);
    setTransactions(nextState.transactions);
    setChecks(nextState.checks);

    return result;
  };

  const closeFiscalYear = async (
    params: CloseFiscalYearParams
  ): Promise<CloseFiscalYearResult> => {
    assertCanMutateData('update');
    const currentTenant = resolveTenantId();

    const currentSnapshot = {
      invoices: financialStateRef.current.invoices,
      accountingEntries: financialStateRef.current.accountingEntries,
      clients: financialStateRef.current.clients,
      transactions: financialStateRef.current.transactions,
      installments: financialStateRef.current.installments,
      checks: financialStateRef.current.checks,
      projects: financialStateRef.current.projects,
      inventory: financialStateRef.current.inventory
    };

    const { nextState, result } = HabinoAtomicTransactionWrapper.atomicCloseFiscalYear(
      currentSnapshot,
      params,
      currentTenant
    );
    const existingEntryIds = new Set(financialStateRef.current.accountingEntries.map(entry => entry.id));
    const generatedEntries = nextState.accountingEntries.filter(entry => !existingEntryIds.has(entry.id));
    if (generatedEntries.length > 0) {
      await addAccountingEntries(generatedEntries);
    }
    return result;
  };

  const addAccountingEntry = async (entryData: Omit<AccountingEntry, 'id'>): Promise<AccountingEntry> => {
    assertCanMutateData('create');
    // 🛡️ هدایت ثبت تک‌سندی به گارد توازن دفتر کل برای جلوگیری از ثبت آرتیکل‌های ناتراز
    const [createdEntry] = await addAccountingEntries([entryData]);
    return createdEntry;
  };

  const addAccountingEntries = async (
    entryData: Omit<AccountingEntry, 'id'>[]
  ): Promise<AccountingEntry[]> => {
    assertCanMutateData('create');
    if (entryData.length === 0) return [];

    const currentTenant = resolveTenantId();
    const newEntries: AccountingEntry[] = entryData.map(entry => ({
      ...entry,
      id: (entry as any).id || HabinoAccountingKernel.generateUUID(),
      tenantId: currentTenant,
      created_at: entry.created_at || new Date().toISOString()
    }));

    // 🛡️ قانون ۱: الزام وجود طرف‌حساب (مخاطب) برای کلیه آرتیکل‌های دریافتنی (102xx) و پرداختنی (201xx)
    for (const entry of newEntries) {
      const anyEntry = entry as AccountingEntry & { partyId?: string; client_id?: string; ruleCode?: string };
      const isPartyAccount =
        entry.accountCode?.startsWith('102') ||
        entry.accountCode?.startsWith('201') ||
        anyEntry.ruleCode === 'RULE_1_MANDATORY_CONTACT';
      if (isPartyAccount) {
        const cid = entry.clientId || anyEntry.partyId || anyEntry.client_id;
        if (!cid || String(cid).trim() === '' || cid === 'null' || cid === 'undefined') {
          throw new Error('ثبت سند بدون انتخاب مخاطب مجاز نیست. برای حساب‌های دریافتنی (۱۰۲) و پرداختنی (۲۰۱) انتخاب طرف‌حساب الزامی است.');
        }
      }
    }

    // 🛡️ اعمال گارد جامع توازن سند دوبل (Centralized Ledger Balance Invariant Guard)
    // تفکیک قطعی بر اساس شماره سند و جلوگیری از تجمیع اشتباه اسناد نامرتبط
    // اگر شماره سند یا شناسه مرجع وجود نداشته باشد، کلید یکتا اختصاص می‌یابد تا تجمیع اسناد جداگانه با هم رخ ندهد
    const entriesByDoc = new Map<string, AccountingEntry[]>();
    for (const entry of newEntries) {
      const docKey = entry.documentNumber?.trim() || entry.referenceId?.trim() || `DOC-UNASSIGNED-${entry.id}`;
      const existingList = entriesByDoc.get(docKey) || [];
      existingList.push(entry);
      entriesByDoc.set(docKey, existingList);
    }

    for (const [docIdentifier, docEntries] of entriesByDoc.entries()) {
      HabinoAccountingKernel.assertDoubleEntryBalanceInvariant(docEntries, docIdentifier);
    }

    // 🏦 همگام‌سازی اتمیک خزانه‌داری (بانک‌ها و صندوق) برای آرتیکل‌های 10101 / 10102 دارای تفصیلی bank_fund
    const bankDeltas = new Map<string, number>();
    for (const entry of newEntries) {
      if (
        entry.tafsiliType === 'bank_fund' &&
        entry.tafsiliCode &&
        (entry.accountCode === '10101' || entry.accountCode === '10102')
      ) {
        const delta = (Number(entry.debit) || 0) - (Number(entry.credit) || 0);
        if (Math.abs(delta) > 0.0001) {
          bankDeltas.set(entry.tafsiliCode, (bankDeltas.get(entry.tafsiliCode) || 0) + delta);
        }
      }
    }

    const updatedBankAccountsList: BankAccount[] = [];
    let nextBankAccounts = financialStateRef.current.bankAccounts;
    if (bankDeltas.size > 0) {
      nextBankAccounts = financialStateRef.current.bankAccounts.map(account => {
        const isSameTenant = !account.tenantId || account.tenantId === currentTenant;
        const delta = isSameTenant ? bankDeltas.get(account.id) : undefined;
        if (delta === undefined) return account;
        const nextBalance = Math.round(((Number(account.balance) || 0) + delta) * 100) / 100;
        if (nextBalance < -0.01) {
          throw new Error(
            `موجودی ${account.accountType === 'cash' ? 'صندوق' : 'حساب بانکی'} «${account.bankName}» برای پرداخت یا برداشت این مبلغ کافی نیست.`
          );
        }
        const updatedAccount = { ...account, balance: Math.max(0, nextBalance) };
        updatedBankAccountsList.push(updatedAccount);
        return updatedAccount;
      });
    }

    financialStateRef.current = {
      ...financialStateRef.current,
      accountingEntries: [...financialStateRef.current.accountingEntries, ...newEntries],
      bankAccounts: nextBankAccounts
    };

    setAccountingEntries(prev => [...prev, ...newEntries]);
    if (updatedBankAccountsList.length > 0) {
      setBankAccounts(nextBankAccounts);
      if (getIsSupabaseConfigured()) {
        for (const updatedAccount of updatedBankAccountsList) {
          SupabaseSyncEngine.syncBankAccount(updatedAccount, currentTenant).catch(error =>
            console.error('[Store] Failed to sync treasury bank/cash balance from journal:', error)
          );
        }
      }
    }

    if (getSupabaseConfig().isConfigured) {
      offlineOutbox.enqueue('entries', newEntries, currentTenant);
    }
    return newEntries;
  };

  const postAccountingEntriesWithTreasurySync = async (
    entryData: Omit<AccountingEntry, 'id'>[]
  ): Promise<AccountingEntry[]> => addAccountingEntries(entryData);

  const updateSettings = async (newSettings: Partial<CompanySettings>): Promise<{ success: boolean; message: string; savedInCloud: boolean }> => {
    assertCanMutateData('update');
    const targetTenantId = resolveTenantId();

    const mergedSettings: CompanySettings = {
      ...settings,
      ...newSettings,
      defaultInvoiceDesign: {
        ...(settings.defaultInvoiceDesign || defaultSettings.defaultInvoiceDesign),
        ...(newSettings.defaultInvoiceDesign || {})
      }
    };

    setSettings(mergedSettings);

    if (
      newSettings.name !== undefined ||
      newSettings.ownerName !== undefined ||
      newSettings.legalName !== undefined ||
      newSettings.economicCode !== undefined ||
      newSettings.nationalId !== undefined ||
      newSettings.registrationNumber !== undefined ||
      newSettings.address !== undefined
    ) {
      setAvailableTenants(prev => {
        const updated = prev.map(t =>
          t.id === targetTenantId
            ? {
                ...t,
                name: newSettings.name ? newSettings.name : t.name,
                ownerName: newSettings.ownerName !== undefined ? newSettings.ownerName : t.ownerName,
                metadata: {
                  ...t.metadata,
                  ...(newSettings.legalName !== undefined ? { legalName: newSettings.legalName } : {}),
                  ...(newSettings.economicCode !== undefined ? { economicCode: newSettings.economicCode } : {}),
                  ...(newSettings.nationalId !== undefined ? { nationalId: newSettings.nationalId } : {}),
                  ...(newSettings.registrationNumber !== undefined ? { registrationNumber: newSettings.registrationNumber } : {}),
                  ...(newSettings.address !== undefined ? { address: newSettings.address } : {})
                }
              }
            : t
        );
        HabinoAuthEngine.saveTenants(updated);
        return updated;
      });
    }

    try {
      localStorage.setItem(`habino_settings_${targetTenantId}`, JSON.stringify(mergedSettings));
      if (targetTenantId === 'tenant-main') {
        localStorage.setItem('habino_settings', JSON.stringify(mergedSettings));
      }
      const changedBrandAssetFields = BRAND_ASSET_SETTINGS_FIELDS.filter(field => newSettings[field] !== undefined);
      if (changedBrandAssetFields.length > 0) {
        const values: Partial<Record<typeof BRAND_ASSET_SETTINGS_FIELDS[number], string>> = {};
        changedBrandAssetFields.forEach(field => {
          values[field] = mergedSettings[field] || '';
        });
        localStorage.setItem(getPendingBrandAssetsKey(targetTenantId), JSON.stringify({ values }));
      }
    } catch (e) {
      console.warn('LocalStorage save failed for settings:', e);
    }

    let savedInCloud = false;
    let cloudSyncMessage = '';
    const isConsentUpdate = newSettings.allowSupportReadOnlyAccess !== undefined;
    try {
      const cloudResult = await SupabaseSyncEngine.syncCompanySettings(mergedSettings, targetTenantId, {
        syncSupportConsent: isConsentUpdate,
        enqueueOnFailure: !isConsentUpdate
      });
      savedInCloud = cloudResult.success;
      if (!savedInCloud) cloudSyncMessage = cloudResult.message;
      if (!savedInCloud && getIsSupabaseConfigured()) {
        void recordSystemAuditEvent({
          action: 'SUPABASE_PUSH_FAILED',
          tenantId: targetTenantId,
          resourceType: isConsentUpdate ? 'support_consent' : 'settings',
          outcome: 'failed',
          reasonCode: isConsentUpdate ? 'SUPPORT_CONSENT_SYNC_FAILED' : 'SETTINGS_SYNC_FAILED'
        });
      }
    } catch (e) {
      console.warn('Cloud sync error for company settings:', e);
      cloudSyncMessage = e instanceof Error ? e.message : String(e);
      void recordSystemAuditEvent({
        action: 'SUPABASE_PUSH_FAILED',
        tenantId: targetTenantId,
        resourceType: isConsentUpdate ? 'support_consent' : 'settings',
        outcome: 'failed',
        reasonCode: isConsentUpdate ? 'SUPPORT_CONSENT_SYNC_FAILED' : 'SETTINGS_SYNC_FAILED'
      });
    }

    if (currentUser) {
      const auditAction = isConsentUpdate
        ? (newSettings.allowSupportReadOnlyAccess ? 'SUPPORT_ACCESS_GRANTED' : 'SUPPORT_ACCESS_REVOKED')
        : 'SETTINGS_UPDATED';
      void recordSystemAuditEvent({
        action: auditAction,
        tenantId: targetTenantId,
        resourceType: isConsentUpdate ? 'support_consent' : 'settings',
        resourceId: targetTenantId,
        outcome: 'succeeded'
      });
      HabinoAuthEngine.addAuditLog({
        userId: currentUser.id,
        userFullName: currentUser.fullName,
        tenantId: targetTenantId,
        action: auditAction,
        resource: isConsentUpdate ? 'SupportConsent' : 'CompanySettings',
        details: isConsentUpdate
          ? (newSettings.allowSupportReadOnlyAccess
            ? `فعال‌سازی مجوز دسترسی موقت پشتیبانی (${Math.round((new Date(mergedSettings.supportAccessGrantedUntil || '').getTime() - new Date(mergedSettings.supportAccessUpdatedAt || '').getTime()) / 60_000) === 30 ? '۳۰ دقیقه' : '۲۴ ساعته'})`
            : 'لغو مجوز دسترسی پشتیبانی')
          : `به‌روزرسانی تنظیمات کسب‌وکار: ${mergedSettings.name}${mergedSettings.ownerName ? ` | مالک: ${mergedSettings.ownerName}` : ''}`
      });
      setAuditLogs(HabinoAuthEngine.loadAuditLogs());
    }

    return {
      success: true,
      message: savedInCloud
        ? 'ذخیره در پایگاه داده ابری و حافظه محلی انجام شد.'
        : isConsentUpdate
          ? `تغییر مجوز پشتیبانی فقط محلی است و به صف آفلاین سپرده نشد؛ برای اعمال امن دوباره تلاش کنید. علت: ${cloudSyncMessage || 'ارتباط با سرویس ابری برقرار نیست.'}`
          : `تنظیمات فقط در حافظه محلی ذخیره شد؛ در صف همگام‌سازی آفلاین قرار گرفت. علت: ${cloudSyncMessage || 'ارتباط با سرویس ابری برقرار نیست.'}`,
      savedInCloud
    };
  };

  const setCurrency = (currency: CurrencyType) => {
    updateSettings({ currency });
  };

  const activateLicense = async (serialKey: string, holderName?: string, expectedPlan?: SubscriptionPlanType): Promise<{ success: boolean; message: string }> => {
    const mutationPermission = canMutateData('update');
    if (!mutationPermission.allowed) {
      return { success: false, message: mutationPermission.reasonFa || 'فعال‌سازی لایسنس در حالت مشاهده فقط‌خواندنی مجاز نیست.' };
    }
    if (!getSupabaseConfig().isConfigured) {
      return { success: false, message: 'فعال‌سازی لایسنس به سرویس امن هابینو نیاز دارد؛ حالت محلی نمی‌تواند اعتبار کلید را تأیید کند.' };
    }
    if (!serialKey.trim()) {
      return { success: false, message: 'کلید لایسنس وارد نشده است.' };
    }

    const { data, error } = await supabase.rpc('rpc_activate_habino_license', {
      p_tenant_id: activeTenant.id,
      p_license_key: serialKey.trim(),
      p_expected_plan: expectedPlan || null
    });
    if (error) {
      const errorMessage = error.message.toLowerCase();
      if (errorMessage.includes('license key not found')) {
        return { success: false, message: 'این کد در سرویس امن هابینو صادر نشده است. شناسهٔ دورهٔ آزمایشی و کدهای نمونه قابل‌فعال‌سازی نیستند.' };
      }
      if (errorMessage.includes('active tenant claim mismatch')) {
        return { success: false, message: 'نشست ورود با فضای کاری فعال مطابقت ندارد. یک‌بار خارج شوید و با حساب همان فضای کاری دوباره وارد شوید.' };
      }
      if (errorMessage.includes('license assigned to another tenant')) {
        return { success: false, message: 'این لایسنس برای فضای کاری دیگری صادر شده است. هنگام صدور، مستأجر مقصد را بررسی کنید.' };
      }
      if (errorMessage.includes('add-on license cannot activate a plan')) {
        return { success: false, message: 'این کد مربوط به افزونه است و برای فعال‌سازی پلن اشتراک قابل استفاده نیست.' };
      }
      if (errorMessage.includes('license has been revoked')) {
        return { success: false, message: 'این لایسنس لغو شده است. برای دریافت کد معتبر با پشتیبانی تماس بگیرید.' };
      }
      if (errorMessage.includes('license does not match the selected plan')) {
        return { success: false, message: 'پلن انتخاب‌شده با پلن این لایسنس مطابقت ندارد.' };
      }
      if (errorMessage.includes('license has expired')) {
        return { success: false, message: 'اعتبار این لایسنس به پایان رسیده است.' };
      }
      if (errorMessage.includes('license key is required')) {
        return { success: false, message: 'کد لایسنس وارد نشده است.' };
      }
      return { success: false, message: `اعتبارسنجی لایسنس ناموفق بود: ${error.message}` };
    }
    if (!data || !['starter', 'professional', 'enterprise'].includes(data.plan)) {
      return { success: false, message: 'پاسخ سرویس اعتبارسنجی لایسنس نامعتبر است.' };
    }

    const plan = data.plan as SubscriptionPlanType;
    const planInfo = PLAN_LIMITS[plan];
    const isLifetime = Boolean(data.is_lifetime);
    const expiresAt = isLifetime
      ? '9999-12-31T23:59:59.999Z'
      : (data.expires_at || '9999-12-31T23:59:59.999Z');

    let serverSyncedSub: TenantSubscription | null = null;
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData.session?.access_token;
      if (accessToken) {
        const syncRes = await fetch('/api/licenses/sync', {
          method: 'POST',
          headers: { Authorization: `Bearer ${accessToken}` }
        });
        const syncJson = await syncRes.json().catch(() => null);
        if (syncRes.ok && syncJson?.success && syncJson.subscription) {
          serverSyncedSub = syncJson.subscription as TenantSubscription;
        }
      }
    } catch {
      // Fallback to local state constructed below
    }

    const existingAddons = Array.isArray(activeTenant.subscription?.activeAddons)
      ? activeTenant.subscription.activeAddons
      : [];
    const nextSubscription: TenantSubscription = {
      plan: serverSyncedSub?.plan || plan,
      planNameFa: serverSyncedSub?.planNameFa || planInfo.planNameFa,
      status: 'active',
      maxUsers: serverSyncedSub?.maxUsers || planInfo.maxUsers,
      expiresAt: serverSyncedSub?.expiresAt || expiresAt,
      serialKey: serialKey.trim(),
      isLifetime: serverSyncedSub?.isLifetime ?? isLifetime,
      ...(Array.from(new Set([...(serverSyncedSub?.activeAddons || []), ...existingAddons])).length > 0
        ? { activeAddons: Array.from(new Set([...(serverSyncedSub?.activeAddons || []), ...existingAddons])) }
        : {})
    };
    const updatedTenant: Tenant = {
      ...activeTenant,
      subscription: nextSubscription
    };
    const updatedTenants = availableTenants.map(tenant => tenant.id === activeTenant.id ? updatedTenant : tenant);
    setAvailableTenants(updatedTenants);
    HabinoAuthEngine.saveTenants(updatedTenants);

    const nextLicenseInfo = mapSubscriptionToLicenseInfo(
      nextSubscription,
      holderName || activeTenant.ownerName || 'کاربر هابینو',
      license
    );
    setLicense(nextLicenseInfo);
    if (currentUser) {
      HabinoAuthEngine.addAuditLog({
        userId: currentUser.id,
        userFullName: currentUser.fullName,
        tenantId: activeTenant.id,
        action: 'LICENSE_ACTIVATED',
        resource: 'LicenseManagement',
        details: `فعال‌سازی لایسنس ${planInfo.planNameFa} از طریق اعتبارسنجی سرور`
      });
      setAuditLogs(HabinoAuthEngine.loadAuditLogs());

      recordImmutableAuditEvent({
        action: 'LICENSE_ACTIVATED',
        actorId: currentUser.id,
        actorRole: currentUser.role,
        tenantId: activeTenant.id,
        resourceType: 'license',
        resourceId: serialKey.trim(),
        correlationId: null,
        outcome: 'succeeded',
        reasonCode: `plan=${plan}, tier=${nextLicenseInfo.tier}`,
        eventSource: 'application'
      });
    }
    return { success: true, message: `اشتراک «${planInfo.planNameFa}» با موفقیت توسط سرویس امن تأیید شد.` };
  };

  const activateMarketFullEdition = async (companyName?: string): Promise<{ success: boolean; message: string }> => {
    const mutationPermission = canMutateData('update');
    if (!mutationPermission.allowed) {
      return { success: false, message: mutationPermission.reasonFa || 'فعال‌سازی در حالت مشاهده فقط‌خواندنی مجاز نیست.' };
    }
    if (!import.meta.env.DEV) {
      return {
        success: false,
        message: 'فعال‌سازی تجاری فقط پس از تأیید خرید در سرویس معتبر بازار امکان‌پذیر است.'
      };
    }
    const marketLic = activateFullMarketEdition(companyName);
    setLicense(marketLic);
    return { success: true, message: 'نسخه تجاری بازار با دسترسی نامحدود برای شما با موفقیت فعال شد.' };
  };

  const triggerManualBackup = (): BackupSnapshot => {
    return createBackupSnapshot({
      invoices,
      checks,
      transactions,
      clients,
      inventory,
      installments,
      bankAccounts,
      projects,
      accountingEntries,
      settings,
      license
    }, activeTenantId);
  };

  const restoreFullBackup = async (snapshot: BackupSnapshot): Promise<{ success: boolean; message: string }> => {
    try {
      assertCanMutateData('update');
      if (!snapshot.data) {
        return { success: false, message: 'ساختار فایل پشتیبان نامعتبر است.' };
      }

      // اعتبارسنجی یکپارچگی داده‌های مالی (Rule 9 Double-entry Balance Pre-Check)
      if (snapshot.data.accountingEntries && snapshot.data.accountingEntries.length > 0) {
        let totalDebit = 0;
        let totalCredit = 0;
        for (const entry of snapshot.data.accountingEntries) {
          totalDebit += Number(entry.debit || 0);
          totalCredit += Number(entry.credit || 0);
        }
        const discrepancy = Math.abs(totalDebit - totalCredit);
        if (discrepancy > 0.01) {
          return {
            success: false,
            message: `خطای یکپارچگی مالی در فایل پشتیبان: دفاتر دوبل ناتراز هستند (اختلاف: ${discrepancy.toLocaleString('fa-IR')} ریال). جهت جلوگیری از آلودگی دیتابیس، بازیابی متوقف شد.`
          };
        }
      }

      const currentTenant = resolveTenantId();
      const scopeRestoredRows = <T extends { tenantId?: string; tenant_id?: string }>(
        existingRows: T[],
        incomingRows?: T[]
      ): T[] | null => {
        if (!Array.isArray(incomingRows)) return null;
        const otherTenantRows = existingRows.filter(row => getRecordTenantId(row) !== currentTenant);
        const restoredForTenant = incomingRows
          .filter(row => {
            const rawTenant = row?.tenantId || row?.tenant_id;
            return !rawTenant || normalizeStoreTenantId(rawTenant) === currentTenant;
          })
          .map(row => ({ ...row, tenantId: currentTenant }));
        return [...otherTenantRows, ...restoredForTenant];
      };

      const nextInvoices = scopeRestoredRows(financialStateRef.current.invoices, snapshot.data.invoices);
      if (nextInvoices) setInvoices(nextInvoices);
      const nextChecks = scopeRestoredRows(financialStateRef.current.checks, snapshot.data.checks);
      if (nextChecks) setChecks(nextChecks);
      const nextTransactions = scopeRestoredRows(financialStateRef.current.transactions, snapshot.data.transactions);
      if (nextTransactions) setTransactions(nextTransactions);
      const nextClients = scopeRestoredRows(financialStateRef.current.clients, snapshot.data.clients);
      if (nextClients) setClients(nextClients);
      const nextInventory = scopeRestoredRows(financialStateRef.current.inventory, snapshot.data.inventory);
      if (nextInventory) setInventory(nextInventory);
      const nextInstallments = scopeRestoredRows(
        financialStateRef.current.installments,
        snapshot.data.installments?.map(normalizeInstallment)
      );
      if (nextInstallments) setInstallments(nextInstallments);
      const nextBankAccounts = scopeRestoredRows(financialStateRef.current.bankAccounts, snapshot.data.bankAccounts);
      if (nextBankAccounts) setBankAccounts(nextBankAccounts);
      const nextProjects = scopeRestoredRows(financialStateRef.current.projects, snapshot.data.projects);
      if (nextProjects) setProjects(nextProjects);
      const nextEntries = scopeRestoredRows(financialStateRef.current.accountingEntries, snapshot.data.accountingEntries);
      if (nextEntries) setAccountingEntries(nextEntries);
      if (snapshot.data.settings) setSettings(snapshot.data.settings);
      if (snapshot.data.license) setLicense(snapshot.data.license);

      return {
        success: true,
        message: 'بازیابی با موفقیت انجام شد و یکپارچگی دفاتر دوبل تأیید گردید.'
      };
    } catch (e: any) {
      return {
        success: false,
        message: `خطا در بازیابی: ${e?.message || 'ناشناخته'}`
      };
    }
  };

  const loadDemoData = () => {};
  const switchToCleanMarketData = () => {};

  const clearTenantQueueStorage = (key: string, tenantId: string) => {
    const raw = localStorage.getItem(key);
    if (!raw) return;
    if (tenantId === 'all') {
      localStorage.setItem(key, '[]');
      return;
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      throw new Error(`صف آفلاین ${key} قالب قابل پاکسازی مستأجرمحور ندارد.`);
    }
    const remaining = parsed.filter(item => {
      const rowTenantId = item?.tenantId || item?.tenant_id;
      return rowTenantId ? rowTenantId !== tenantId : tenantId !== 'tenant-main';
    });
    localStorage.setItem(key, JSON.stringify(remaining));
  };

  const clearOcrDocumentsForTenant = (tenantId: string) => {
    const raw = localStorage.getItem('habino_ocr_documents');
    if (!raw) return;
    const documents = JSON.parse(raw);
    if (!Array.isArray(documents)) {
      throw new Error('فهرست اسناد OCR قالب قابل پاکسازی مستأجرمحور ندارد.');
    }
    localStorage.setItem('habino_ocr_documents', JSON.stringify(removeRowsForTenant(documents, tenantId)));
  };

  const [isSupabaseLive, setIsSupabaseLive] = useState(false);
  const [supabaseAuthStatus, setSupabaseAuthStatus] = useState<SupabaseAuthStatus>(() =>
    getSupabaseConfig().isConfigured ? 'unauthenticated' : 'not_configured'
  );
  const [supabaseAuthConfigRevision, setSupabaseAuthConfigRevision] = useState(0);

  useEffect(() => {
    const handleConfigChange = () => {
      const isConfigured = getSupabaseConfig().isConfigured;
      setIsSupabaseLive(false);
      setSupabaseAuthStatus(isConfigured ? 'unauthenticated' : 'not_configured');
      setSupabaseAuthConfigRevision(revision => revision + 1);
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('habino_supabase_config_changed', handleConfigChange);
      return () => window.removeEventListener('habino_supabase_config_changed', handleConfigChange);
    }
  }, []);

  // پاکسازی کامل لایه لوکال در زمان شناسایی ریست کارخانه ابری روی دستگاه‌های دیگر
  const executeLocalPurgeOnly = async (
    mode: 'full' | 'preserve_inventory' | 'preserve_contacts_inventory' = 'preserve_inventory',
    tenantId: string = activeTenantId || 'tenant-main'
  ) => {
    assertCanMutateData('delete');
    const preserveInventory = mode !== 'full';
    const targetTenant = tenantId;
    const preservedLicense = { ...license };
    const preservedTenantsSnapshot = availableTenants.map(t => ({ ...t }));
    const resetContext = pendingRemoteResetRef.current?.tenantId === targetTenant
      ? pendingRemoteResetRef.current
      : null;
    const resetAtMs = resetContext?.resetAt ? Date.parse(resetContext.resetAt) : Number.NaN;
    const postResetIds: Record<string, Set<string>> = {};
    const collectionByOutboxType: Record<string, string> = {
      invoice: 'invoices',
      transaction: 'transactions',
      client: 'clients',
      check: 'checks',
      entries: 'accountingEntries',
      installment: 'installments',
      bankAccount: 'bankAccounts',
      inventory: 'inventory',
      loanContract: 'loanContracts'
    };
    const collectionByPayloadKey: Record<string, string> = {
      invoice: 'invoices',
      invoices: 'invoices',
      transaction: 'transactions',
      transactions: 'transactions',
      client: 'clients',
      clients: 'clients',
      check: 'checks',
      checks: 'checks',
      entries: 'accountingEntries',
      accountingEntry: 'accountingEntries',
      accountingEntries: 'accountingEntries',
      installment: 'installments',
      installments: 'installments',
      bankAccount: 'bankAccounts',
      bankAccounts: 'bankAccounts',
      project: 'projects',
      projects: 'projects',
      inventory: 'inventory',
      loanContract: 'loanContracts',
      loanContracts: 'loanContracts'
    };
    const parseStrictCreatedAt = (value: unknown): number => {
      if (typeof value === 'number' && Number.isFinite(value)) return value;
      if (typeof value !== 'string' || value.trim() === '') return Number.NaN;
      const trimmed = value.trim();
      if (/^\d+$/.test(trimmed)) {
        const numeric = Number(trimmed);
        return Number.isFinite(numeric) ? numeric : Number.NaN;
      }
      return Date.parse(trimmed);
    };
    const retainableOutboxItems: ReturnType<typeof offlineOutbox.getAllItems> = [];

    if (resetContext && Number.isFinite(resetAtMs)) {
      for (const item of offlineOutbox.getAllItems()) {
        if (
          item.tenantId !== targetTenant ||
          item.createdAt <= resetAtMs ||
          (item.status !== 'pending' && !(item.status === 'failed' && item.attempts < item.maxAttempts))
        ) continue;

        let itemHasValidPostResetRow = false;
        const rootCollection = collectionByOutboxType[item.type];
        const visit = (value: unknown, collection: string | null): void => {
          if (Array.isArray(value)) {
            value.forEach(entry => visit(entry, collection));
            return;
          }
          if (!value || typeof value !== 'object') return;

          const row = value as Record<string, unknown>;
          const createdAt = parseStrictCreatedAt(row.createdAt ?? row.created_at);
          const rowTenantId = typeof row.tenantId === 'string'
            ? row.tenantId
            : typeof row.tenant_id === 'string'
              ? row.tenant_id
              : null;
          if (
            collection &&
            typeof row.id === 'string' &&
            row.id.trim() !== '' &&
            Number.isFinite(createdAt) &&
            createdAt > resetAtMs &&
            (!rowTenantId || rowTenantId === targetTenant)
          ) {
            postResetIds[collection] ||= new Set<string>();
            postResetIds[collection].add(row.id);
            itemHasValidPostResetRow = true;
          }

          for (const [key, nestedValue] of Object.entries(row)) {
            visit(nestedValue, collectionByPayloadKey[key] || null);
          }
        };
        visit(item.payload, rootCollection || null);

        const sanitizePayload = (value: unknown, collection: string | null): unknown => {
          if (Array.isArray(value)) {
            return value
              .map(entry => sanitizePayload(entry, collection))
              .filter(entry => entry !== null);
          }
          if (!value || typeof value !== 'object') return value;
          const row = value as Record<string, unknown>;
          if (collection && typeof row.id === 'string') {
            const createdAt = parseStrictCreatedAt(row.createdAt ?? row.created_at);
            const rowTenantId = typeof row.tenantId === 'string'
              ? row.tenantId
              : typeof row.tenant_id === 'string'
                ? row.tenant_id
                : null;
            if (
              !postResetIds[collection]?.has(row.id) ||
              !Number.isFinite(createdAt) ||
              createdAt <= resetAtMs ||
              (rowTenantId && rowTenantId !== targetTenant)
            ) return null;
          }
          const sanitized: Record<string, unknown> = { ...row };
          for (const [key, nestedValue] of Object.entries(row)) {
            const nestedCollection = collectionByPayloadKey[key];
            if (!nestedCollection) continue;
            const nested = sanitizePayload(nestedValue, nestedCollection);
            if (nested === null || (Array.isArray(nested) && nested.length === 0)) {
              delete sanitized[key];
            } else {
              sanitized[key] = nested;
            }
          }
          return sanitized;
        };

        if (itemHasValidPostResetRow) {
          retainableOutboxItems.push({
            ...item,
            payload: sanitizePayload(item.payload, rootCollection || null)
          });
        }
      }
    }

    const retainPostResetRows = <T extends {
      id?: string;
      tenantId?: string;
      tenant_id?: string;
      createdAt?: string | number | null;
      created_at?: string | number | null;
    },>(rows: T[], collection: string): T[] => {
      const preserveIds = postResetIds[collection];
      if (!resetContext || !Number.isFinite(resetAtMs) || !preserveIds?.size) {
        return removeRowsForTenant(rows, targetTenant);
      }
      const otherTenants = removeRowsForTenant(rows, targetTenant);
      const validPostResetRows = filterRowsForTenant(rows, targetTenant).filter(row => {
        const createdAt = parseStrictCreatedAt(row.createdAt ?? row.created_at);
        return Boolean(
          row.id &&
          preserveIds.has(row.id) &&
          Number.isFinite(createdAt) &&
          createdAt > resetAtMs
        );
      });
      return [...otherTenants, ...validPostResetRows];
    };

    const remainingInvoices = retainPostResetRows(financialStateRef.current.invoices, 'invoices');
    const remainingTransactions = retainPostResetRows(financialStateRef.current.transactions, 'transactions');
    const remainingChecks = retainPostResetRows(financialStateRef.current.checks, 'checks');
    const remainingInstallments = retainPostResetRows(financialStateRef.current.installments, 'installments');
    const remainingProjects = retainPostResetRows(financialStateRef.current.projects, 'projects');
    const remainingEntries = retainPostResetRows(financialStateRef.current.accountingEntries, 'accountingEntries');
    const remainingClients = retainPostResetRows(financialStateRef.current.clients, 'clients');
    const remainingBanks = retainPostResetRows(financialStateRef.current.bankAccounts, 'bankAccounts');
    const remainingLoanContracts = retainPostResetRows(loanContractsRef.current, 'loanContracts');
    removeInvoiceSignatures(filterRowsForTenant(financialStateRef.current.invoices, targetTenant));
    const remainingInventory = preserveInventory
      ? financialStateRef.current.inventory
      : retainPostResetRows(financialStateRef.current.inventory, 'inventory');

    clearStoredPayrollDataForTenant(targetTenant);
    clearSavedFloatingTafsiliForTenant(targetTenant);
    await clearEquityRecordsForTenant(targetTenant);
    if (!preserveInventory) {
      localStorage.removeItem(`habino_warehouses_${targetTenant}`);
      localStorage.removeItem(`habino_warehouse_groups_${targetTenant}`);
      localStorage.removeItem(`habino_inventory_groups_${targetTenant}`);
    } else {
      syncDefaultWarehouseBalancesLocally(targetTenant, remainingInventory);
    }
    await offlineOutbox.clearTenant(targetTenant);
    HabinoOfflineQueue.clearQueue(targetTenant);
    clearTenantQueueStorage('habino_offline_queue', targetTenant);
    clearTenantQueueStorage('habino_offline_db_queue', targetTenant);
    clearTenantQueueStorage('habino_sync_queue_v1', targetTenant);

    await Promise.all([
      HabinoIndexedDbEngine.clearTenantStore('invoices', targetTenant),
      HabinoIndexedDbEngine.clearTenantStore('transactions', targetTenant),
      HabinoIndexedDbEngine.clearTenantStore('checks', targetTenant),
      HabinoIndexedDbEngine.clearTenantStore('installments', targetTenant),
      HabinoIndexedDbEngine.clearTenantStore('projects', targetTenant),
      HabinoIndexedDbEngine.clearTenantStore('accountingEntries', targetTenant),
      HabinoIndexedDbEngine.clearTenantStore('outboxItems', targetTenant),
      HabinoIndexedDbEngine.clearTenantStore('clients', targetTenant),
      HabinoIndexedDbEngine.clearTenantStore('bankAccounts', targetTenant),
      ...(!preserveInventory ? [HabinoIndexedDbEngine.clearTenantStore('inventory', targetTenant)] : []),
      ...(mode === 'full' ? [HabinoIndexedDbEngine.deleteItem('companySettings', 'current')] : [])
    ]);
    if (retainableOutboxItems.length > 0) {
      await offlineOutbox.restoreTenantItems(targetTenant, retainableOutboxItems);
    }

    localStorage.setItem('habino_invoices', JSON.stringify(remainingInvoices));
    localStorage.setItem('habino_checks', JSON.stringify(remainingChecks));
    localStorage.setItem('habino_transactions', JSON.stringify(remainingTransactions));
    localStorage.setItem('habino_installments', JSON.stringify(remainingInstallments));
    localStorage.setItem('habino_entries', JSON.stringify(remainingEntries));
    localStorage.setItem('habino_projects', JSON.stringify(remainingProjects));
    localStorage.setItem('habino_loan_contracts', JSON.stringify(remainingLoanContracts));
    clearOcrDocumentsForTenant(targetTenant);
    if (mode === 'full') {
      HabinoConflictResolutionEngine.clearHistory();
      habinoFinancialAuditLogger.clear();
      localStorage.removeItem('habino_agent_roundtable_events');
      localStorage.removeItem(`habino_settings_${targetTenant}`);
      if (targetTenant === 'tenant-main') localStorage.removeItem('habino_settings');
      const remainingAuditLogs = HabinoAuthEngine.loadAuditLogs()
        .filter(log => log.tenantId !== targetTenant);
      localStorage.setItem('habino_user_audit_logs', JSON.stringify(remainingAuditLogs));
      setAuditLogs(remainingAuditLogs);
      setSettings(getTenantDefaultSettings(availableTenants.find(tenant => tenant.id === targetTenant)));
    }
    localStorage.removeItem(`habino_deleted_clients_${targetTenant}`);
    const localPurgeTime = Date.now().toString();
    const resetTimestamp = resetContext?.resetAt || localPurgeTime;
    // Guarantee tenant license & subscription are preserved during local reset purge
    localStorage.setItem('habino_license', JSON.stringify(preservedLicense));
    HabinoAuthEngine.saveTenants(preservedTenantsSnapshot);
    setLicense(preservedLicense);
    setAvailableTenants(preservedTenantsSnapshot);

    localStorage.setItem('habino_clients', JSON.stringify(remainingClients));
    localStorage.setItem('habino_banks', JSON.stringify(remainingBanks));
    localStorage.setItem('habino_inventory', JSON.stringify(remainingInventory));

    await HabinoIndexedDbEngine.persistFullSnapshot({
      invoices: remainingInvoices,
      transactions: remainingTransactions,
      clients: remainingClients,
      checks: remainingChecks,
      inventory: remainingInventory,
      bankAccounts: remainingBanks,
      installments: remainingInstallments,
      projects: remainingProjects,
      accountingEntries: remainingEntries
    });
    await verifyLocalClientsPurged(
      targetTenant,
      new Set(remainingClients.filter(client => filterRowsForTenant([client], targetTenant).length > 0).map(client => client.id))
    );
    localStorage.setItem(`habino_pnl_purged_for_testing_v2_${targetTenant}`, 'true');
    localStorage.setItem(`habino_pnl_purged_at_${targetTenant}`, resetTimestamp);
    if (targetTenant === 'tenant-main') {
      localStorage.setItem('habino_pnl_purged_for_testing_v2', 'true');
      localStorage.setItem(
        'habino_factory_reset_completed',
        resetContext ? String(resetContext.version) : localPurgeTime
      );
    }
    localStorage.setItem(`habino_factory_reset_${targetTenant}`, resetTimestamp);

    setInvoices(remainingInvoices);
    setChecks(remainingChecks);
    setTransactions(remainingTransactions);
    setInstallments(remainingInstallments);
    setAccountingEntries(remainingEntries);
    setProjects(remainingProjects);
    setClients(remainingClients);
    setBankAccounts(remainingBanks);
    setInventory(remainingInventory);
    loanContractsRef.current = remainingLoanContracts;
    setLoanContracts(remainingLoanContracts);

    financialStateRef.current = {
      invoices: remainingInvoices,
      accountingEntries: remainingEntries,
      clients: remainingClients,
      transactions: remainingTransactions,
      installments: remainingInstallments,
      loanContracts: loanContractsRef.current,
      checks: remainingChecks,
      projects: remainingProjects,
      inventory: remainingInventory,
      bankAccounts: remainingBanks
    };

    if (resetContext) {
      localStorage.setItem(`habino_last_known_reset_version_${targetTenant}`, String(resetContext.version));
    }
    try {
      window.dispatchEvent(new CustomEvent('habino_factory_reset_occurred', {
        detail: {
          tenantId: targetTenant,
          mode,
          version: resetContext?.version,
          resetTime: resetContext?.resetAt || Number(localPurgeTime)
        }
      }));
    } catch (error) {
      console.warn('[FactoryReset] Failed to notify payroll and other local views:', error);
    }
  };

  const verifyLocalClientsPurged = async (tenantId: string, allowedClientIds: Set<string> = new Set()): Promise<void> => {
    const rawClients = localStorage.getItem('habino_clients');
    const clients = rawClients ? JSON.parse(rawClients) : [];
    if (!Array.isArray(clients)) {
      throw new Error('فهرست محلی طرف‌حساب‌ها قالب معتبری ندارد.');
    }

    const remainingLocalClients = clients.filter((client: any) =>
      (client?.tenantId || client?.tenant_id || 'tenant-main') === tenantId &&
      !allowedClientIds.has(String(client?.id || ''))
    );
    const remainingIndexedDbClients = allowedClientIds.size === 0
      ? await HabinoIndexedDbEngine.countTenantStoreRecords('clients', tenantId)
      : (await HabinoIndexedDbEngine.getAll<any>('clients')).filter((client: any) =>
        (client?.tenantId || client?.tenant_id || 'tenant-main') === tenantId &&
        !allowedClientIds.has(String(client?.id || ''))
      ).length;
    if (remainingLocalClients.length > 0 || remainingIndexedDbClients > 0) {
      throw new Error(`پاکسازی محلی طرف‌حساب‌ها تأیید نشد (${remainingLocalClients.length} LocalStorage، ${remainingIndexedDbClients} IndexedDB).`);
    }
  };

  const syncFromSupabase = async (targetTenantId?: string): Promise<{
    success: boolean;
    message: string;
    counts?: Record<string, number>;
  }> => {
    const mutationPermission = canMutateData('update');
    if (!mutationPermission.allowed) {
      return {
        success: false,
        message: mutationPermission.reasonFa || 'همگام‌سازی نوشتنی در حالت مشاهده فقط‌خواندنی مجاز نیست.'
      };
    }
    if (!isLocalHydrationComplete) {
      return {
        success: false,
        message: 'بازیابی اطلاعات محلی هنوز کامل نشده است؛ لطفاً پس از چند لحظه دوباره همگام‌سازی کنید.'
      };
    }

    const config = getSupabaseConfig();
    if (!config.isConfigured) {
      recordDocumentDiagnosticEvent(
        'DOCUMENT_CLOUD_FETCH_FAILED',
        targetTenantId || activeTenantId || currentUser?.tenantId || 'tenant-main',
        'FAILED',
        undefined,
        { reasonCode: 'SUPABASE_NOT_CONFIGURED' }
      );
      void recordSystemAuditEvent({
        action: 'SUPABASE_PULL_FAILED',
        tenantId: targetTenantId || activeTenantId || currentUser?.tenantId || 'tenant-main',
        resourceType: 'sync',
        outcome: 'failed',
        reasonCode: 'SUPABASE_NOT_CONFIGURED'
      });
      return {
        success: false,
        message: 'سوپابیس پیکربندی نشده است.'
      };
    }

    const rawTenant = targetTenantId || activeTenantId || currentUser?.tenantId || 'tenant-main';
    const tenant = rawTenant === 'all' ? resolveTenantId(rawTenant) : rawTenant;
    const isSuper = currentUser?.role === 'super_admin';

    let result: Awaited<ReturnType<typeof SupabaseSyncEngine.fetchAllDataFromSupabase>>;
    try {
      result = await SupabaseSyncEngine.fetchAllDataFromSupabase(tenant, isSuper);
    } catch (error) {
      recordDocumentDiagnosticEvent('DOCUMENT_CLOUD_FETCH_FAILED', tenant, 'FAILED', undefined, {
        reasonCode: 'FETCH_EXCEPTION'
      });
      void recordSystemAuditEvent({
        action: 'SUPABASE_PULL_FAILED',
        tenantId: tenant,
        resourceType: 'sync',
        outcome: 'failed',
        reasonCode: 'FETCH_EXCEPTION'
      });
      throw error;
    }

    if (result.success && result.data) {
      setIsSupabaseLive(true);
      recordDocumentDiagnosticEvent(
        'DOCUMENT_CLOUD_FETCHED',
        tenant,
        'SUCCESS',
        createDiagnosticCorrelationId(),
        { recordCount: result.counts.invoices }
      );
      const preservedLocalCollections: string[] = [];
      if (result.data.invoices) {
        if (result.data.invoices.length === 0 && hasLocalDataForTenant(financialStateRef.current.invoices, tenant)) {
          preservedLocalCollections.push('فاکتورها');
          logSyncWarningOnce(tenant, 'invoices', 'Empty cloud invoices response; preserving local invoices.');
        } else if (result.data.invoices.length > 0) {
          clearSyncWarningKey(tenant, 'invoices');
        }
        let signaturesMap: Record<string, Partial<Invoice>> = {};
        try {
          const sigRaw = localStorage.getItem('habino_invoice_signatures');
          if (sigRaw) signaturesMap = JSON.parse(sigRaw);
        } catch (error) {
          console.warn('[SupabaseSync] Failed to load local invoice signatures:', error);
        }

        const mergedInvoices = mergeCloudInvoicesWithLocal(
          financialStateRef.current.invoices,
          result.data.invoices,
          tenant,
          signaturesMap
        );
        financialStateRef.current = {
          ...financialStateRef.current,
          invoices: mergedInvoices
        };
        setInvoices(mergedInvoices);
        try {
          localStorage.setItem('habino_invoices', JSON.stringify(mergedInvoices));
        } catch (error) {
          console.warn('[SupabaseSync] Failed to persist merged invoices locally:', error);
        }
        HabinoIndexedDbEngine.persistFullSnapshot({ invoices: mergedInvoices }).catch(error => {
          console.warn('[SupabaseSync] Failed to persist merged invoices in IndexedDB:', error);
        });
      }

      if (result.data.transactions) {
        const syncedTransactions = mergeCloudTransactionsWithLocal(
          financialStateRef.current.transactions,
          result.data.transactions,
          tenant
        );
        if (result.data.transactions.length === 0 && hasLocalDataForTenant(syncedTransactions, tenant)) {
          preservedLocalCollections.push('تراکنش‌ها');
          logSyncWarningOnce(tenant, 'transactions', 'Empty cloud transactions response; preserving local transactions.');
        } else if (result.data.transactions.length > 0) {
          clearSyncWarningKey(tenant, 'transactions');
        }
        setTransactions(syncedTransactions);
        financialStateRef.current = {
          ...financialStateRef.current,
          transactions: syncedTransactions
        };
      }

      if (result.data.clients) {
        const previousClients = financialStateRef.current.clients;
        const syncedClients = mergeCloudClientsWithLocal(
          previousClients,
          result.data.clients,
          tenant
        );
        const pendingDeletedIds = getPendingDeletedClientIds(tenant);
        const remoteClientsById = new Map(result.data.clients.map(client => [client.id, client]));
        for (const syncedClient of syncedClients) {
          const equivalentId = ensureDeterministicClientUuid(syncedClient.id);
          if (pendingDeletedIds.has(syncedClient.id) || pendingDeletedIds.has(equivalentId)) continue;
          const remoteClient = remoteClientsById.get(syncedClient.id);
          const previousClient = previousClients.find(client =>
            client.id === syncedClient.id &&
            (client.tenantId || 'tenant-main') === (syncedClient.tenantId || 'tenant-main')
          );
          const restoredCreditData =
            Number(syncedClient.creditLimit) > 0 &&
            !(Number(remoteClient?.creditLimit) > 0) &&
            Number(previousClient?.creditLimit) > 0;
          const restoredCreditBlock =
            syncedClient.isBlockedForCredit === true &&
            remoteClient?.isBlockedForCredit !== true &&
            previousClient?.isBlockedForCredit === true;
          if (!restoredCreditData && !restoredCreditBlock) continue;

          const clientTenant = syncedClient.tenantId || tenant;
          void SupabaseSyncEngine.syncClient(syncedClient, clientTenant).then(success => {
            if (!success) offlineOutbox.enqueue('client', syncedClient, clientTenant);
          }).catch(error => {
            console.warn('[SupabaseSync] Failed to restore client credit data to cloud:', error);
            offlineOutbox.enqueue('client', syncedClient, clientTenant);
          });
        }
        if (result.data.clients.length === 0 && hasLocalDataForTenant(syncedClients, tenant)) {
          preservedLocalCollections.push('مخاطبان');
          logSyncWarningOnce(tenant, 'clients', 'Empty cloud clients response; preserving local clients.');
        } else if (result.data.clients.length > 0) {
          clearSyncWarningKey(tenant, 'clients');
        }
        setClients(syncedClients);
        financialStateRef.current = {
          ...financialStateRef.current,
          clients: syncedClients
        };
        try {
          localStorage.setItem('habino_clients', JSON.stringify(syncedClients));
        } catch (error) {
          console.warn('[SupabaseSync] Failed to persist clients locally:', error);
        }
        HabinoIndexedDbEngine.persistFullSnapshot({ clients: syncedClients }).catch(error =>
          console.warn('[SupabaseSync] Failed to persist clients in IndexedDB:', error)
        );
      }

      if (result.data.checks) {
        const syncedChecks = mergeCloudRowsWithLocal(financialStateRef.current.checks, result.data.checks, tenant);
        if (result.data.checks.length === 0 && hasLocalDataForTenant(syncedChecks, tenant)) {
          preservedLocalCollections.push('چک‌ها');
          logSyncWarningOnce(tenant, 'checks', 'Empty cloud checks response; preserving local checks.');
        } else if (result.data.checks.length > 0) {
          clearSyncWarningKey(tenant, 'checks');
        }
        setChecks(syncedChecks);
        financialStateRef.current = { ...financialStateRef.current, checks: syncedChecks };
      }

      if (result.data.inventory !== undefined) {
        const syncedInventory = mergeCloudInventoryWithLocal(
          financialStateRef.current.inventory,
          result.data.inventory,
          tenant
        );
        if (result.data.inventory.length === 0 && hasLocalDataForTenant(syncedInventory, tenant)) {
          preservedLocalCollections.push('موجودی انبار');
          logSyncWarningOnce(tenant, 'inventory', 'Empty cloud inventory response; preserving local inventory.');
        } else if (result.data.inventory.length > 0) {
          clearSyncWarningKey(tenant, 'inventory');
        }
        setInventory(syncedInventory);
        financialStateRef.current = { ...financialStateRef.current, inventory: syncedInventory };
        try {
          localStorage.setItem('habino_inventory', JSON.stringify(syncedInventory));
        } catch (error) {
          console.warn('[SupabaseSync] Failed to persist inventory locally:', error);
        }
        if (syncedInventory.length > 0) {
          HabinoIndexedDbEngine.persistFullSnapshot({ inventory: syncedInventory }).catch(error => {
            console.warn('[SupabaseSync] Failed to persist inventory in IndexedDB:', error);
          });
        }
      }

      if (result.data.bankAccounts) {
        const syncedBanks = mergeCloudRowsWithLocal(
          financialStateRef.current.bankAccounts,
          result.data.bankAccounts,
          tenant
        );
        if (result.data.bankAccounts.length === 0 && hasLocalDataForTenant(syncedBanks, tenant)) {
          preservedLocalCollections.push('حساب‌های بانکی و صندوق');
          logSyncWarningOnce(tenant, 'bankAccounts', 'Empty cloud bank accounts response; preserving local bank accounts.');
        } else if (result.data.bankAccounts.length > 0) {
          clearSyncWarningKey(tenant, 'bankAccounts');
        }
        setBankAccounts(syncedBanks);
        financialStateRef.current = { ...financialStateRef.current, bankAccounts: syncedBanks };
      }

      if (result.data.installments) {
        const syncedInstallments = mergeCloudRowsWithLocal(
          financialStateRef.current.installments,
          result.data.installments,
          tenant
        );
        if (result.data.installments.length === 0 && hasLocalDataForTenant(syncedInstallments, tenant)) {
          preservedLocalCollections.push('اقساط');
          logSyncWarningOnce(tenant, 'installments', 'Empty cloud installments response; preserving local installments.');
        } else if (result.data.installments.length > 0) {
          clearSyncWarningKey(tenant, 'installments');
        }
        setInstallments(syncedInstallments);
        financialStateRef.current = { ...financialStateRef.current, installments: syncedInstallments };
      }

      if (result.data.loanContracts) {
        const syncedLoanContracts = mergeCloudRowsWithLocal(
          loanContractsRef.current,
          result.data.loanContracts,
          tenant
        );
        if (result.data.loanContracts.length === 0 && hasLocalDataForTenant(syncedLoanContracts, tenant)) {
          preservedLocalCollections.push('قراردادهای وام');
          logSyncWarningOnce(tenant, 'loanContracts', 'Empty cloud loan contracts response; preserving local contracts.');
        } else if (result.data.loanContracts.length > 0) {
          clearSyncWarningKey(tenant, 'loanContracts');
        }
        loanContractsRef.current = syncedLoanContracts;
        setLoanContracts(syncedLoanContracts);
      }

      if (result.data.projects) {
        const syncedProjects = mergeCloudRowsWithLocal(
          financialStateRef.current.projects,
          result.data.projects,
          tenant
        );
        if (result.data.projects.length === 0 && hasLocalDataForTenant(syncedProjects, tenant)) {
          preservedLocalCollections.push('پروژه‌ها');
          logSyncWarningOnce(tenant, 'projects', 'Empty cloud projects response; preserving local projects.');
        } else if (result.data.projects.length > 0) {
          clearSyncWarningKey(tenant, 'projects');
        }
        setProjects(syncedProjects);
        financialStateRef.current = { ...financialStateRef.current, projects: syncedProjects };
      }

      const localAccountingEntries = financialStateRef.current.accountingEntries;
      const preserveLocalLedger = result.data.accountingEntries?.length === 0 && hasLocalDataForTenant(localAccountingEntries, tenant);
      if (preserveLocalLedger) {
        preservedLocalCollections.push('دفتر کل');
        logSyncWarningOnce(tenant, 'accountingEntries', 'Cloud ledger returned no rows while local ledger has data; preserving local accounting entries.');
      } else if (result.data.accountingEntries && result.data.accountingEntries.length > 0) {
        clearSyncWarningKey(tenant, 'accountingEntries');
      }
      const mergedAccountingEntries = mergeCloudAccountingEntriesWithLocal(
        localAccountingEntries,
        result.data.accountingEntries,
        tenant
      );
      const syncedAccountingEntries = repairLegacyInstallmentBankTafsilis(
        financialStateRef.current.transactions,
        mergedAccountingEntries,
        financialStateRef.current.bankAccounts
      );
      if (syncedAccountingEntries !== financialStateRef.current.accountingEntries) {
        if (syncedAccountingEntries.length > 0) {
          setAccountingEntries(syncedAccountingEntries);
        } else {
          setAccountingEntries([]);
          localStorage.setItem('habino_entries', JSON.stringify([]));
        }
        financialStateRef.current = {
          ...financialStateRef.current,
          accountingEntries: syncedAccountingEntries
        };
      }
      if (syncedAccountingEntries !== mergedAccountingEntries) {
        const repairedEntries = syncedAccountingEntries.filter(entry =>
          mergedAccountingEntries.find(previous => previous.id === entry.id) !== entry
        );
        try {
          localStorage.setItem('habino_entries', JSON.stringify(syncedAccountingEntries));
        } catch (error) {
          console.error('[SupabaseSync] Failed to persist repaired installment bank tafsili entries:', error);
        }
        void SupabaseSyncEngine.syncAccountingEntries(repairedEntries, tenant).catch(error => {
          console.error('[SupabaseSync] Failed to sync repaired installment bank tafsili entries:', error);
          offlineOutbox.enqueue('entries', repairedEntries, tenant);
        });
      }

      let hasPendingSettings = false;
      try {
        hasPendingSettings = (await HabinoOfflineQueue.getAllItems(tenant))
          .some(item => item.entityType === 'settings' && item.operation === 'upsert');
      } catch (error) {
        console.warn('[SupabaseSync] Could not inspect pending settings; preserving local settings:', error);
        hasPendingSettings = true;
      }

      if (result.data.settings && !hasPendingSettings) {
        const cloudSettings = result.data.settings;
        setSettings(prev => {
          let pendingBrandAssets: {
            values?: Partial<Record<typeof BRAND_ASSET_SETTINGS_FIELDS[number], string>>;
          } | null = null;
          try {
            const rawPendingBrandAssets = localStorage.getItem(getPendingBrandAssetsKey(tenant));
            pendingBrandAssets = rawPendingBrandAssets ? JSON.parse(rawPendingBrandAssets) : null;
          } catch (error) {
            console.warn('[SupabaseSync] Could not inspect pending brand-image changes:', error);
          }
          const assetValue = (field: typeof BRAND_ASSET_SETTINGS_FIELDS[number]): string => {
            const pendingValue = pendingBrandAssets?.values?.[field];
            const hasCloudValue = Object.prototype.hasOwnProperty.call(cloudSettings, field);
            if (
              typeof pendingValue === 'string' &&
              prev[field] === pendingValue &&
              hasCloudValue &&
              cloudSettings[field] !== pendingValue
            ) {
              return pendingValue;
            }
            if (hasCloudValue) return cloudSettings[field] || '';
            return prev[field] || '';
          };
          const merged: CompanySettings = {
            ...prev,
            ...cloudSettings,
            name: cloudSettings.name && cloudSettings.name !== 'شرکت هابینو' ? cloudSettings.name : (prev.name || cloudSettings.name),
            ownerName: cloudSettings.ownerName?.trim() ? cloudSettings.ownerName : (prev.ownerName || ''),
            legalName: cloudSettings.legalName?.trim() ? cloudSettings.legalName : (prev.legalName || ''),
            phone: cloudSettings.phone?.trim() ? cloudSettings.phone : (prev.phone || ''),
            address: cloudSettings.address?.trim() ? cloudSettings.address : (prev.address || ''),
            economicCode: cloudSettings.economicCode?.trim() ? cloudSettings.economicCode : (prev.economicCode || ''),
            postalCode: cloudSettings.postalCode?.trim() ? cloudSettings.postalCode : (prev.postalCode || ''),
            logoUrl: assetValue('logoUrl'),
            stampUrl: assetValue('stampUrl'),
            signatureUrl: assetValue('signatureUrl'),
            ssoConfig: cloudSettings.ssoConfig || prev.ssoConfig,
            defaultInvoiceDesign: {
              ...(prev.defaultInvoiceDesign || defaultSettings.defaultInvoiceDesign),
              ...(cloudSettings.defaultInvoiceDesign || {})
            }
          };
          try {
            localStorage.setItem(`habino_settings_${tenant}`, JSON.stringify(merged));
            if (tenant === 'tenant-main') {
              localStorage.setItem('habino_settings', JSON.stringify(merged));
            }
            const changedFields = BRAND_ASSET_SETTINGS_FIELDS.filter(
              field => pendingBrandAssets?.values?.[field] !== undefined
            );
            if (
              changedFields.length > 0 &&
              changedFields.every(field =>
                Object.prototype.hasOwnProperty.call(cloudSettings, field) &&
                cloudSettings[field] === pendingBrandAssets?.values?.[field]
              )
            ) {
              localStorage.removeItem(getPendingBrandAssetsKey(tenant));
            }
          } catch (error) {
            console.warn('[SupabaseSync] Could not persist merged company image settings:', error);
          }
          return merged;
        });
      } else if (hasPendingSettings) {
        console.warn('[SupabaseSync] Preserving local settings because a settings update is still pending.');
      }

      return {
        success: true,
        message: preservedLocalCollections.length > 0
          ? `${result.message} داده‌های محلی ${preservedLocalCollections.join('، ')} به‌دلیل پاسخ خالی ابر حفظ شدند.`
          : result.message,
        counts: result.counts
      };
    }

    recordDocumentDiagnosticEvent('DOCUMENT_CLOUD_FETCH_FAILED', tenant, 'FAILED', undefined, {
      reasonCode: result.error || 'CLOUD_FETCH_FAILED'
    });
    void recordSystemAuditEvent({
      action: 'SUPABASE_PULL_FAILED',
      tenantId: tenant,
      resourceType: 'sync',
      outcome: 'failed',
      reasonCode: 'CLOUD_FETCH_FAILED'
    });
    return {
      success: false,
      message: result.message,
      counts: result.counts
    };
  };

  // چرخه حیات بوت خودکار و پایش برخط وضعیت پایگاه‌داده (Auto-Hydration & Auto-Live Probe on Mount)
  useEffect(() => {
    let mounted = true;
    let realtimeChannel: ReturnType<typeof supabase.channel> | null = null;
    let realtimeTenantId: string | null = null;
    let fallbackSyncTimer: ReturnType<typeof setInterval> | null = null;
    let refreshTimer: ReturnType<typeof setTimeout> | null = null;
    let isRefreshingCloudData = false;
    let refreshQueued = false;
    const autoBootInFlightByTenant = new Map<string, {
      fullSync?: Promise<boolean>;
      resetCheck?: Promise<boolean>;
    }>();

    const refreshCloudData = async () => {
      if (!mounted) return;
      if (!isValidUuid(activeTenantId)) return;
      if (isRefreshingCloudData) {
        refreshQueued = true;
        return;
      }

      isRefreshingCloudData = true;
      try {
        const resetSafe = await performAutoBootSyncRef.current?.(activeTenantId, { resetCheckOnly: true });
        if (!resetSafe) return;
        const result = await syncFromSupabase(activeTenantId);
        if (!result.success) {
          console.warn('[Auto-Sync] Cloud refresh did not complete:', result.message);
        }
      } catch (error) {
        console.warn('[Auto-Sync] Cloud refresh failed:', error);
      } finally {
        isRefreshingCloudData = false;
        if (refreshQueued && mounted) {
          refreshQueued = false;
          scheduleCloudRefresh();
        }
      }
    };

    const scheduleCloudRefresh = () => {
      if (!mounted) return;
      if (refreshTimer) clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => {
        refreshTimer = null;
        void refreshCloudData();
      }, 350);
    };

    const startRealtimeSync = (tenantToSync: string) => {
      if (!mounted || !getSupabaseConfig().isConfigured || realtimeTenantId === tenantToSync) return;

      if (realtimeChannel) {
        void supabase.removeChannel(realtimeChannel);
      }

      realtimeTenantId = tenantToSync;
      const changeFilter = {
        event: '*' as const,
        schema: 'public',
        table: 'invoices',
        ...(tenantToSync !== 'all' ? { filter: `tenant_id=eq.${tenantToSync}` } : {})
      };

      realtimeChannel = supabase
        .channel(`habino-invoices-${tenantToSync}`)
        .on('postgres_changes', changeFilter, scheduleCloudRefresh)
        .on('postgres_changes', { ...changeFilter, table: 'inventory_items' }, scheduleCloudRefresh)
        .on('postgres_changes', {
          event: '*' as const,
          schema: 'public',
          table: 'company_settings',
          ...(tenantToSync !== 'all' ? { filter: `tenant_id=eq.${tenantToSync}` } : {})
        }, scheduleCloudRefresh)
        .on('postgres_changes', {
          event: '*' as const,
          schema: 'public',
          table: 'tenants',
          ...(tenantToSync !== 'all' ? { filter: `id=eq.${tenantToSync}` } : {})
        }, scheduleCloudRefresh)
        .subscribe(status => {
          if (!mounted) return;

          if (status === 'SUBSCRIBED') {
            return;
          }

          if (status === 'CLOSED') {
            console.debug(`[Auto-Sync] Invoice realtime subscription status: ${status}`);
          } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
            console.info(`[Auto-Sync] Invoice realtime subscription status: ${status} (polling fallback active)`);
          }
        });

      if (fallbackSyncTimer) clearInterval(fallbackSyncTimer);
      fallbackSyncTimer = setInterval(() => {
        if (navigator.onLine && document.visibilityState === 'visible') {
          scheduleCloudRefresh();
        }
      }, 120000);
    };

    const performAutoBootSync = async (
      tenantToSync?: string,
      options?: { readOnly?: boolean; resetCheckOnly?: boolean }
    ): Promise<boolean> => {
      const targetTenant = tenantToSync || activeTenantId || 'tenant-main';
      if (!isValidUuid(targetTenant)) {
        return false;
      }

      const current = autoBootInFlightByTenant.get(targetTenant);
      if (options?.resetCheckOnly) {
        if (current?.resetCheck) return current.resetCheck;

        const resetCheck = runAutoBootSync(targetTenant, options);
        autoBootInFlightByTenant.set(targetTenant, { ...current, resetCheck });
        const clearResetCheck = () => {
          const entry = autoBootInFlightByTenant.get(targetTenant);
          if (entry?.resetCheck === resetCheck) {
            delete entry.resetCheck;
            if (!entry.fullSync) autoBootInFlightByTenant.delete(targetTenant);
          }
        };
        resetCheck.then(clearResetCheck, clearResetCheck);
        return resetCheck;
      }

      if (current?.fullSync) return current.fullSync;
      const fullSync = (async () => {
        if (current?.resetCheck) {
          const resetOk = await current.resetCheck;
          if (!resetOk) return false;
        }
        return runAutoBootSync(targetTenant, options);
      })();
      autoBootInFlightByTenant.set(targetTenant, { ...current, fullSync });
      const clearFullSync = () => {
        const entry = autoBootInFlightByTenant.get(targetTenant);
        if (entry?.fullSync === fullSync) {
          delete entry.fullSync;
          if (!entry.resetCheck) autoBootInFlightByTenant.delete(targetTenant);
        }
      };
      fullSync.then(clearFullSync, clearFullSync);
      return fullSync;
    };

    const runAutoBootSync = async (
      targetTenant: string,
      options?: { readOnly?: boolean; resetCheckOnly?: boolean }
    ): Promise<boolean> => {
      if (!isLocalHydrationComplete) {
        offlineOutbox.setBeforeTenantFlushBlockReason(targetTenant, 'بازیابی اطلاعات محلی مرورگر هنوز کامل نشده است.');
        return false;
      }
      const readOnlyMode = options?.readOnly === true ||
        currentUser?.role === 'hubino_support' ||
        (impersonationSession?.isActive === true && impersonationSession.readOnly);
      if (readOnlyMode && options?.resetCheckOnly) {
        offlineOutbox.setBeforeTenantFlushBlockReason(targetTenant, 'در حالت مشاهده فقط‌خواندنی امکان ارسال صف وجود ندارد.');
        return false;
      }

      // ۰. پایش همگرایی ریست فکتوری ابری میان دستگاه‌ها و مرورگرها (Multi-Device Reset Convergence Probe)
      // اگر مستأجر روی دستگاه یا محیط دیگری ریست شده باشد، این کلاینت فوراً کش کهنه خود را نابود می‌کند
      let remoteVersion = 0;
      let remoteMode: 'full' | 'preserve_inventory' | 'preserve_contacts_inventory' = 'preserve_inventory';
      let remoteResetAt: string | null = null;
      const mergeResetStamp = (stamp: any) => {
        const candidateVersion = Number(stamp?.factory_reset_version || 0);
        if (!Number.isSafeInteger(candidateVersion) || candidateVersion <= 0) return;
        const candidateAt = typeof stamp?.factory_reset_at === 'string' ? stamp.factory_reset_at : null;
        const candidateTime = candidateAt ? Date.parse(candidateAt) : 0;
        const currentTime = remoteResetAt ? Date.parse(remoteResetAt) : 0;
        if (candidateVersion > remoteVersion || (candidateVersion === remoteVersion && candidateTime > currentTime)) {
          remoteVersion = candidateVersion;
          remoteMode = stamp.factory_reset_mode === 'full'
            ? 'full'
            : stamp.factory_reset_mode === 'preserve_contacts_inventory'
              ? 'preserve_contacts_inventory'
              : 'preserve_inventory';
          remoteResetAt = candidateAt;
        }
      };

      // استعلام و همگام‌سازی پیکربندی سوپابیس با سرور در صورت عدم بارگذاری اولیه
      let config = getSupabaseConfig();
      if (!config.isConfigured) {
        config = await syncSupabaseConfigWithServer();
      }

      if (config.isConfigured) {
        startRealtimeSync(targetTenant);
      }

      let resetStatusVerified = false;
      try {
        const resetStatusRes = await fetch(
          `/api/tenant/reset-status?tenantId=${encodeURIComponent(targetTenant)}`,
          { cache: 'no-store' }
        );
        if (resetStatusRes.ok) {
          const resetStatus = await resetStatusRes.json();
          if (resetStatus.success) {
            resetStatusVerified = true;
            mergeResetStamp(resetStatus);
          }
        }
      } catch (probeErr) {
        console.debug('[AutoBoot] Reset status server probe skipped:', probeErr);
      }

      // منبع‌های مستقیم ابر: company_settings و tenants
      if (config.isConfigured) {
        try {
          const [{ data: csRows, error: csError }, { data: tenantRow, error: tenantError }] =
            await Promise.all([
              supabase
                .from('company_settings')
                .select('metadata')
                .eq('tenant_id', targetTenant)
                .limit(1),
              supabase
                .from('tenants')
                .select('metadata')
                .eq('id', targetTenant)
                .maybeSingle()
            ]);
          if (csError || tenantError) {
            throw new Error(csError?.message || tenantError?.message || 'Supabase reset metadata query failed.');
          }
          resetStatusVerified = true;
          mergeResetStamp(csRows?.[0]?.metadata);
          mergeResetStamp(tenantRow?.metadata);
        } catch (cloudProbeError) {
          console.warn('[AutoBoot] Direct Supabase reset metadata probe failed:', cloudProbeError);
        }
      }

      if (!resetStatusVerified) {
        console.warn('[AutoBoot] Reset status could not be verified; cloud sync and queue flush are blocked.');
        offlineOutbox.setBeforeTenantFlushBlockReason(
          targetTenant,
          'استعلام وضعیت ریست فکتوری از سرور یا پایگاه‌داده ابری تأیید نشد؛ اتصال شبکه و در دسترس‌بودن سرور را بررسی و دوباره تلاش کنید.'
        );
        return false;
      }

      const localKnownVersion = Number(localStorage.getItem(`habino_last_known_reset_version_${targetTenant}`) || 0);

      if (remoteVersion > 0 && remoteVersion > localKnownVersion) {
        if (readOnlyMode) {
          offlineOutbox.setBeforeTenantFlushBlockReason(targetTenant, 'در حالت مشاهده فقط‌خواندنی امکان ارسال صف وجود ندارد.');
          return false;
        }
        console.log(`[AutoBoot] Cloud factory reset detected (${remoteVersion} > ${localKnownVersion}); purging stale local cache...`);
        pendingRemoteResetRef.current = {
          tenantId: targetTenant,
          version: remoteVersion,
          resetAt: remoteResetAt
        };
        try {
          await executeLocalPurgeOnly(remoteMode, targetTenant);
        } catch (purgeError) {
          console.error('[AutoBoot] Local reset convergence purge failed; reset marker was not advanced:', purgeError);
          offlineOutbox.setBeforeTenantFlushBlockReason(
            targetTenant,
            'پاکسازی کش محلی برای همگرایی ریست فکتوری کامل نشد؛ دوباره تلاش کنید.'
          );
          return false;
        } finally {
          pendingRemoteResetRef.current = null;
        }
        localStorage.setItem(`habino_last_known_reset_version_${targetTenant}`, String(remoteVersion));
        if (targetTenant === 'tenant-main') {
          localStorage.setItem('habino_factory_reset_completed', String(remoteVersion));
          localStorage.setItem('habino_pnl_purged_for_testing_v2', 'true');
        }
        localStorage.setItem(`habino_pnl_purged_for_testing_v2_${targetTenant}`, 'true');
        if (remoteResetAt) {
          localStorage.setItem(`habino_pnl_purged_at_${targetTenant}`, remoteResetAt);
          localStorage.setItem(`habino_factory_reset_${targetTenant}`, remoteResetAt);
        } else {
          localStorage.setItem(`habino_factory_reset_${targetTenant}`, String(remoteVersion));
        }
        offlineOutbox.setBeforeTenantFlushBlockReason(
          targetTenant,
          'همگرایی ریست فکتوری ابری انجام شد؛ برای ارسال اسناد جدید یک بار دیگر همگام‌سازی را بزنید.'
        );
        return false;
      }

      offlineOutbox.setBeforeTenantFlushBlockReason(targetTenant, undefined);
      if (options?.resetCheckOnly) return true;

      // ۱. دریافت و ادغام امضاهای سمت سرور
      if (!readOnlyMode) {
        try {
          const sigRes = await fetch('/api/invoices/signatures/map');
          if (sigRes.ok) {
            const sigData = await sigRes.json();
            if (sigData.success && sigData.signatures) {
              const currentLocal = JSON.parse(localStorage.getItem('habino_invoice_signatures') || '{}');
              const merged = { ...currentLocal, ...sigData.signatures };
              localStorage.setItem('habino_invoice_signatures', JSON.stringify(merged));
            }
          }
        } catch (_) {}
      }

      if (!config.isConfigured) return true;

      // ۲. پایش ناهمگام ارتباط زنده پایگاه‌داده بدون مسدودسازی واکشی اطلاعات
      testSupabaseDirectConnection().then(pingResult => {
        if (mounted) setIsSupabaseLive(pingResult.ok);
      }).catch(error => {
        if (!mounted) return;
        setIsSupabaseLive(false);
        console.warn('[SupabaseSync] Direct connection health check failed:', error);
      });

      // ۳. واکشی و ادغام خودکار داده‌های ابری در شروع برنامه (Silent Auto-Hydration)
      if (mounted) {
        if (
          currentUser &&
          currentUser.role !== 'super_admin' &&
          currentUser.role !== 'hubino_support'
        ) {
          try {
            const { data: sessionData } = await supabase.auth.getSession();
            const accessToken = sessionData.session?.access_token;
            if (accessToken) {
              const profileRes = await fetch('/api/auth/profile', {
                headers: { Authorization: `Bearer ${accessToken}` }
              });
              const profileJson = await profileRes.json().catch(() => null);
              if (mounted && profileRes.ok && profileJson?.success) {
                if (profileJson.user && profileJson.user.id === currentUser.id) {
                  const refreshedUser = profileJson.user as AppUser;
                  setCurrentUser(refreshedUser);
                  HabinoAuthEngine.saveCurrentUser(refreshedUser);
                }
                if (profileJson.tenant) {
                  const refreshedTenant = profileJson.tenant as Tenant;
                  setAvailableTenants(prev => {
                    const next = [...prev.filter(t => t.id !== refreshedTenant.id), refreshedTenant];
                    HabinoAuthEngine.saveTenants(next);
                    return next;
                  });
                  if (refreshedTenant.subscription) {
                    setLicense(prev => mapSubscriptionToLicenseInfo(
                      refreshedTenant.subscription!,
                      profileJson.user?.fullName || currentUser.fullName || refreshedTenant.ownerName || 'کاربر هابینو',
                      prev
                    ));
                  }
                }
              }
            }
          } catch {
            // Silent background refresh
          }
        }
        try {
          if (!readOnlyMode) {
            await offlineOutbox.flushQueue();
            await SupabaseSyncEngine.flushOfflineQueue(targetTenant, { entityType: 'settings' });
          }
          await syncFromSupabase(targetTenant);
        } catch (syncErr) {
          console.warn('[Auto-Hydration] Background cloud sync skipped/failed:', syncErr);
        }
      }
      return mounted;
    };

    performAutoBootSyncRef.current = performAutoBootSync;
    offlineOutbox.setBeforeTenantFlush(async tenantId => {
      if (!isValidUuid(tenantId)) {
        offlineOutbox.setBeforeTenantFlushBlockReason(
          tenantId,
          'فضای کاری محلی (tenant-main) فاقد شناسه UUID ابری است؛ برای همگام‌سازی ابری یک مستأجر UUID فعال انتخاب کنید.'
        );
        return false;
      }
      const resetChecker = performAutoBootSyncRef.current;
      if (!resetChecker) return false;
      return resetChecker(tenantId, { resetCheckOnly: true });
    });
    performAutoBootSync();

    // ۴. گوش دادن به رویدادهای ثبت امضا، تغییرات استوریج، فوکوس پنجره و سیگنال‌های ریست کارخانه
    const handleSigEvent = (e: any) => {
      const detail = e.detail;
      if (detail && (detail.invoiceId || detail.shareToken)) {
        setInvoices(prev => prev.map(inv => {
          if (inv.id === detail.invoiceId || (detail.shareToken && inv.shareToken === detail.shareToken)) {
            return {
              ...inv,
              signatureUrl: detail.signatureUrl || inv.signatureUrl,
              isSigned: true,
              signedAt: detail.signedAt || new Date().toISOString()
            };
          }
          return inv;
        }));
      }
    };

    const handleStorageEvent = (e: StorageEvent) => {
      if (e.key === 'habino_invoice_signatures' || e.key === 'habino_invoices') {
        const savedInvoices = localStorage.getItem('habino_invoices');
        if (savedInvoices) {
          try {
            setInvoices(JSON.parse(savedInvoices));
          } catch (_) {}
        }
      }
      if (e.key === 'habino_clients') {
        const savedClients = localStorage.getItem('habino_clients');
        if (savedClients) {
          try {
            setClients(JSON.parse(savedClients));
          } catch (_) {}
        }
      }
      if (e.key?.startsWith('habino_factory_reset_') || e.key === 'habino_factory_reset_completed' || e.key?.startsWith('habino_last_known_reset_version_')) {
        performAutoBootSync();
      }
    };

    const handleFactoryResetOccurred = (e: any) => {
      const resetTenant = e.detail?.tenantId || activeTenantId;
      performAutoBootSync(resetTenant);
    };

    const handleWindowFocus = () => {
      // همگام‌سازی خودکار در هنگام بازگشت کاربر به تب لوکال
      performAutoBootSync();
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        performAutoBootSync();
      }
    };

    const handleNetworkOnline = () => {
      performAutoBootSync();
    };
    const handleNetworkOffline = () => {
      setIsSupabaseLive(false);
    };

    const handleConfigChanged = () => {
      setIsSupabaseLive(false);
      performAutoBootSync();
    };

    window.addEventListener('habino_invoice_signed', handleSigEvent);
    window.addEventListener('storage', handleStorageEvent);
    window.addEventListener('habino_factory_reset_occurred', handleFactoryResetOccurred);
    window.addEventListener('focus', handleWindowFocus);
    window.addEventListener('habino_supabase_config_changed', handleConfigChanged);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('online', handleNetworkOnline);
    window.addEventListener('offline', handleNetworkOffline);

    return () => {
      mounted = false;
      offlineOutbox.setBeforeTenantFlush(null);
      if (fallbackSyncTimer) clearInterval(fallbackSyncTimer);
      if (refreshTimer) clearTimeout(refreshTimer);
      if (realtimeChannel) void supabase.removeChannel(realtimeChannel);
      window.removeEventListener('habino_invoice_signed', handleSigEvent);
      window.removeEventListener('storage', handleStorageEvent);
      window.removeEventListener('habino_factory_reset_occurred', handleFactoryResetOccurred);
      window.removeEventListener('focus', handleWindowFocus);
      window.removeEventListener('habino_supabase_config_changed', handleConfigChanged);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('online', handleNetworkOnline);
      window.removeEventListener('offline', handleNetworkOffline);
    };
  }, [activeTenantId, currentUser?.id, currentUser?.role, isLocalHydrationComplete, impersonationSession?.isActive, impersonationSession?.readOnly]);

  const authSyncContextRef = useRef({
    tenantId: activeTenantId,
    isHydrated: isLocalHydrationComplete,
    canMutate: currentUser?.role !== 'super_admin' && canMutateData('update').allowed
  });
  authSyncContextRef.current = {
    tenantId: activeTenantId === 'all' ? currentUser?.tenantId || '' : activeTenantId,
    isHydrated: isLocalHydrationComplete,
    canMutate: currentUser?.role !== 'super_admin' && canMutateData('update').allowed
  };

  useEffect(() => {
    let active = true;
    let flushTimer: number | null = null;
    let authSyncInProgress = false;
    const config = getSupabaseConfig();
    if (!config.isConfigured) {
      setSupabaseAuthStatus('not_configured');
      return;
    }

    const scheduleAuthenticatedSync = () => {
      if (!authSyncContextRef.current.isHydrated || flushTimer !== null) return;
      flushTimer = window.setTimeout(() => {
        flushTimer = null;
        const syncContext = authSyncContextRef.current;
        if (!active || authSyncInProgress || !syncContext.isHydrated ||
            !syncContext.canMutate || !syncContext.tenantId) return;

        authSyncInProgress = true;
        void (async () => {
          try {
            offlineOutbox.retryAuthDeferredItems(syncContext.tenantId);
            await offlineOutbox.flushQueue({ tenantId: syncContext.tenantId });
            await performAutoBootSyncRef.current?.(syncContext.tenantId);
          } catch (error) {
            console.warn('[SupabaseAuth] Queue sync after authentication failed:', error);
          } finally {
            authSyncInProgress = false;
          }
        })();
      }, 0);
    };

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      if (event === 'SIGNED_OUT') {
        setSupabaseAuthStatus('unauthenticated');
        return;
      }

      setSupabaseAuthStatus(getSupabaseAuthStatus(session));
      if (
        (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') &&
        getSupabaseAuthStatus(session) === 'authenticated'
      ) {
        scheduleAuthenticatedSync();
      }
    });

    void supabase.auth.getSession().then(({ data, error }) => {
      if (!active) return;
      if (error) {
        console.warn('[SupabaseAuth] Could not read the initial Supabase session:', error.message);
        setSupabaseAuthStatus('expired');
        return;
      }
      setSupabaseAuthStatus(getSupabaseAuthStatus(data?.session));
    }).catch(error => {
      if (!active) return;
      console.warn('[SupabaseAuth] Could not read the initial Supabase session:', error);
      setSupabaseAuthStatus('expired');
    });

    return () => {
      active = false;
      if (flushTimer !== null) window.clearTimeout(flushTimer);
      subscription.unsubscribe();
    };
  }, [supabaseAuthConfigRevision]);

  const checkFactoryResetBeforeSync = async (targetTenantId?: string): Promise<boolean> => {
    const rawTenant = targetTenantId || activeTenantId || currentUser?.tenantId || 'tenant-main';
    const tenantId = rawTenant === 'all' ? resolveTenantId(rawTenant) : rawTenant;
    const resetChecker = performAutoBootSyncRef.current;
    if (!resetChecker) return false;
    return resetChecker(tenantId, { resetCheckOnly: true });
  };

  const pushToSupabase = async (): Promise<{
    success: boolean;
    message: string;
    upserted?: Record<string, number>;
    errors?: Record<string, string>;
  }> => {
    const mutationPermission = canMutateData('update');
    if (!mutationPermission.allowed) {
      return {
        success: false,
        message: mutationPermission.reasonFa || 'در حالت مشاهده فقط‌خواندنی امکان ارسال داده به سوپابیس وجود ندارد.'
      };
    }

    if (!isLocalHydrationComplete) {
      return {
        success: false,
        message: 'بازیابی اطلاعات محلی هنوز کامل نشده است؛ لطفاً پس از چند لحظه دوباره تلاش کنید.'
      };
    }

    const tenant = resolveTenantId();
    if (!tenant || tenant === 'all') {
      return { success: false, message: 'برای ارسال اطلاعات، یک مستأجر مشخص را انتخاب کنید.' };
    }
    if (!isValidUuid(tenant)) {
      return { success: false, message: 'برای همگام‌سازی ابری، شناسه UUID معتبر مستأجر لازم است.' };
    }

    if (!(await checkFactoryResetBeforeSync(tenant))) {
      return {
        success: false,
        message: 'وضعیت ریست ابری هنوز همگرا نشده است؛ پاکسازی محلی انجام شد یا استعلام ریست در دسترس نبود. پس از بررسی وضعیت دوباره تلاش کنید.'
      };
    }

    await offlineOutbox.flushQueue({
      retryFailed: true,
      tenantId: tenant,
      types: ['inventory']
    });

    if (!(await checkFactoryResetBeforeSync(tenant))) {
      return {
        success: false,
        message: 'وضعیت ریست پس از تخلیه صف تغییر کرد؛ ارسال متوقف شد تا داده‌های قدیمی دوباره به ابر بازنگردند.'
      };
    }

    const snapshot = financialStateRef.current;
    const result = await SupabaseSyncEngine.pushLocalDataToSupabase(tenant, {
      invoices: filterRowsForTenant(snapshot.invoices, tenant),
      transactions: filterRowsForTenant(snapshot.transactions, tenant),
      clients: filterRowsForTenant(snapshot.clients, tenant),
      checks: filterRowsForTenant(snapshot.checks, tenant),
      inventory: filterRowsForTenant(snapshot.inventory, tenant),
      bankAccounts: filterRowsForTenant(snapshot.bankAccounts, tenant),
      installments: filterRowsForTenant(snapshot.installments, tenant),
      projects: filterRowsForTenant(snapshot.projects, tenant),
      accountingEntries: filterRowsForTenant(snapshot.accountingEntries, tenant),
      settings
    });
    if (!result.success) {
      void recordSystemAuditEvent({
        action: 'SUPABASE_PUSH_FAILED',
        tenantId: tenant,
        resourceType: 'sync',
        outcome: 'failed',
        reasonCode: 'BULK_PUSH_FAILED'
      });
      return result;
    }

    if (!(await checkFactoryResetBeforeSync(tenant))) {
      return {
        success: false,
        message: 'ریست ابری هنگام ارسال شناسایی شد؛ پاکسازی محلی انجام و ادامه همگام‌سازی متوقف شد.'
      };
    }

    await offlineOutbox.flushQueue({
      retryFailed: true,
      tenantId: tenant,
      types: ['inventory']
    });
    const remainingInventory = offlineOutbox.getAllItems().filter(item =>
      item.tenantId === tenant &&
      item.type === 'inventory' &&
      item.status !== 'synced'
    );
    if (remainingInventory.length > 0) {
      const firstError = remainingInventory.find(item => item.errorMessage)?.errorMessage;
      const inventoryQueueError = `${remainingInventory.length} تغییر انبار در صف باقی مانده است.${firstError ? ` ${firstError}` : ''}`;
      return {
        ...result,
        success: false,
        errors: { ...(result.errors || {}), inventoryOutbox: inventoryQueueError },
        message: `${result.message} صف همگام‌سازی انبار کامل تخلیه نشد: ${inventoryQueueError}`
      };
    }
    offlineOutbox.clearTenantItemsByType(tenant, ['inventory']);
    return result;
  };

  const reconcileLedgerAndOpeningBalances = (): any => {
    const currentTenant = resolveTenantId();
    const tenantClients = filterRowsForTenant(financialStateRef.current.clients, currentTenant);
    const tenantInventory = filterRowsForTenant(financialStateRef.current.inventory, currentTenant);
    const tenantBanks = filterRowsForTenant(financialStateRef.current.bankAccounts, currentTenant);
    const tenantEntries = filterRowsForTenant(financialStateRef.current.accountingEntries, currentTenant);
    const tenantInvoices = filterRowsForTenant(financialStateRef.current.invoices, currentTenant);
    const tenantTransactions = filterRowsForTenant(financialStateRef.current.transactions, currentTenant);
    const tenantChecks = filterRowsForTenant(financialStateRef.current.checks, currentTenant);
    const tenantInstallments = filterRowsForTenant(financialStateRef.current.installments, currentTenant);

    const { reconciledEntries, report } = SupabaseSyncEngine.reconcileLedgerAndOpeningBalances(
      {
        clients: tenantClients,
        inventory: tenantInventory,
        bankAccounts: tenantBanks,
        accountingEntries: tenantEntries,
        invoices: tenantInvoices,
        transactions: tenantTransactions,
        checks: tenantChecks,
        installments: tenantInstallments
      },
      currentTenant
    );
    return {
      ...report,
      readOnly: true,
      correctiveJournalDraft: reconciledEntries.length !== tenantEntries.length
        ? { status: 'draft_only', entries: reconciledEntries }
        : null
    };
  };

  const repairAndSelfHealSystem = async (): Promise<{
    success: boolean;
    repairedOrphans: number;
    repairedClients: number;
    repairedLedger: boolean;
    repairedDates: number;
    repairedMetadata: number;
    message: string;
  }> => {
    const currentTenant = resolveTenantId();
    const tenantClients = filterRowsForTenant(financialStateRef.current.clients, currentTenant);
    const tenantInventory = filterRowsForTenant(financialStateRef.current.inventory, currentTenant);
    const tenantBanks = filterRowsForTenant(financialStateRef.current.bankAccounts, currentTenant);
    const tenantEntries = filterRowsForTenant(financialStateRef.current.accountingEntries, currentTenant);
    const tenantInvoices = filterRowsForTenant(financialStateRef.current.invoices, currentTenant);
    const tenantTransactions = filterRowsForTenant(financialStateRef.current.transactions, currentTenant);
    const tenantChecks = filterRowsForTenant(financialStateRef.current.checks, currentTenant);
    const tenantInstallments = filterRowsForTenant(financialStateRef.current.installments, currentTenant);
    const reconciliation = SupabaseSyncEngine.reconcileLedgerAndOpeningBalances({
      clients: tenantClients,
      inventory: tenantInventory,
      bankAccounts: tenantBanks,
      accountingEntries: tenantEntries,
      invoices: tenantInvoices,
      transactions: tenantTransactions,
      checks: tenantChecks,
      installments: tenantInstallments
    }, currentTenant);

    return {
      success: false,
      repairedOrphans: 0,
      repairedClients: 0,
      repairedLedger: false,
      repairedDates: 0,
      repairedMetadata: 0,
      message: `تشخیص فقط‌خواندنی: هیچ تغییری اعمال نشد. ${reconciliation.report.details.join(' ')}`
    };
  };

  const processBazaarWebhookPayment = async (payload: BazaarWebhookPayload): Promise<WebhookProcessResult> => {
    return BazaarDoubleEntryLedgerEngine.processBazaarPaymentWebhook(payload);
  };

  const processBazaarPurchaseIap = async (skuId: BazaarProductSkuId, clientId?: string): Promise<BazaarPurchaseVerificationResponse> => {
    assertCanMutateData('create');
    const targetClient = clients.find(c => c.id === clientId) || clients[0] || {
      id: clientId || 'c-bazaar-direct',
      name: 'کاربر خریدار بازار',
      phone: '09120000000',
      type: 'individual' as const,
      isActive: true
    };
    const receipt = BazaarBillingEngine.generateSimulatedReceipt(skuId, activeTenantId, targetClient.id);
    const res = await BazaarBillingEngine.verifyBazaarPurchaseRpc(receipt, targetClient, activeTenantId, 0);
    if (res.success && res.license) {
      setLicense(res.license);
    }
    return res;
  };

  const getIndexedDbStats = async (): Promise<IndexedDbStorageStats> => {
    return HabinoIndexedDbEngine.getStorageStats();
  };

  const persistToIndexedDbNow = async (): Promise<void> => {
    await HabinoIndexedDbEngine.persistFullSnapshot({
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
    });
  };

  const purgeInterferingPnLData = async (): Promise<{ success: boolean; message: string; remainingInvoiceCount: number }> => {
    assertCanMutateData('delete');
    const targetTenant = activeTenantId || currentUser?.tenantId || 'tenant-main';
    const remainingTransactions = removeRowsForTenant(financialStateRef.current.transactions, targetTenant);
    const remainingProjects = removeRowsForTenant(financialStateRef.current.projects, targetTenant);
    setTransactions(remainingTransactions);
    setProjects(remainingProjects);
    financialStateRef.current = {
      ...financialStateRef.current,
      transactions: remainingTransactions,
      projects: remainingProjects
    };
    localStorage.setItem('habino_transactions', JSON.stringify(remainingTransactions));
    localStorage.setItem('habino_projects', JSON.stringify(remainingProjects));
    localStorage.setItem(`habino_pnl_purged_for_testing_v2_${targetTenant}`, 'true');
    localStorage.setItem(`habino_pnl_purged_at_${targetTenant}`, new Date().toISOString());
    await Promise.all([
      HabinoIndexedDbEngine.clearTenantStore('transactions', targetTenant),
      HabinoIndexedDbEngine.clearTenantStore('projects', targetTenant)
    ]);
    if (targetTenant === 'tenant-main') {
      localStorage.setItem('habino_pnl_purged_for_testing_v2', 'true');
    }
    return {
      success: true,
      message: 'پاکسازی انجام شد.',
      remainingInvoiceCount: invoices.length
    };
  };

  const executeFactoryReset = async (
    mode: 'full' | 'preserve_inventory' = 'preserve_inventory',
    confirmationPhrase: string = 'حذف داده‌های مالی'
  ): Promise<{ success: boolean; message: string; details?: any }> => {
    assertCanMutateData('delete');
    if (currentUser?.role === 'tenant_owner') {
      try {
        const { data: assurance, error: assuranceError } =
          await getSupabaseClient().auth.mfa.getAuthenticatorAssuranceLevel();
        if (assuranceError || assurance?.currentLevel !== 'aal2') {
          return {
            success: false,
            message: 'برای ریست فکتوری، احراز هویت دومرحله‌ای TOTP را تایید کنید.'
          };
        }
      } catch {
        return {
          success: false,
          message: 'اعتبار احراز هویت دومرحله‌ای قابل بررسی نیست؛ ریست فکتوری متوقف شد.'
        };
      }
    }
    const preserveInventory = mode === 'preserve_inventory';
    const rawTargetTenant = currentUser && currentUser.role !== 'super_admin'
      ? currentUser.tenantId || activeTenantId || 'tenant-main'
      : activeTenantId || currentUser?.tenantId || 'tenant-main';
    // ⛔factory reset targets a single tenant for server; never allow 'all' (global purge) to Supabase
    const targetTenant = rawTargetTenant === 'all' ? 'tenant-main' : rawTargetTenant;
    // Local cleanup must remove ALL data regardless of tenantId (super_admin may have created rows with tenantId 'all' or undefined)
    const localTargetTenant = currentUser?.role === 'super_admin' ? 'all' : targetTenant;
    const preservedLicense = { ...license };
    const preservedTenantsSnapshot = availableTenants.map(t => ({ ...t }));

    // ☁️ Confirm the atomic cloud reset before deleting any local data or queued writes.
    let cloudPurgeResult: any = null;
    try {
      cloudPurgeResult = await SupabaseSyncEngine.purgeAllFinancialDataFromSupabase({
        preserveInventory,
        tenantId: targetTenant,
        confirmationPhrase
      });
    } catch (e) {
      console.warn('[FactoryReset] Supabase remote purge warning:', e);
    }

    const cloudResetRequired = getSupabaseConfig().isConfigured;
    const cloudResetErrorCode = cloudPurgeResult?.details?.serverCall?.data?.code;
    if (cloudResetErrorCode === 'MFA_AAL2_REQUIRED') {
      return {
        success: false,
        message: cloudPurgeResult?.message || 'برای ریست فکتوری، احراز هویت دومرحله‌ای TOTP را تایید کنید.',
        details: { mode, tenantId: targetTenant, cloudPurgeResult }
      };
    }

    // Local cleanup ALWAYS runs — cloud purge failure must never block local data purging.
    const localCleanupErrors: string[] = [];
    try {
      clearStoredPayrollDataForTenant(localTargetTenant);
      clearSavedFloatingTafsiliForTenant(localTargetTenant);
      await clearEquityRecordsForTenant(localTargetTenant);
    } catch (error) {
      localCleanupErrors.push(`payroll/tafsili/equity: ${error instanceof Error ? error.message : String(error)}`);
    }
    try {
      await offlineOutbox.clearTenant(localTargetTenant);
      if (localTargetTenant === 'all') {
        await HabinoOfflineQueue.clearQueue();
      } else {
        await HabinoOfflineQueue.clearQueue(localTargetTenant);
      }
      clearTenantQueueStorage('habino_offline_queue', localTargetTenant);
      clearTenantQueueStorage('habino_offline_db_queue', localTargetTenant);
      clearTenantQueueStorage('habino_sync_queue_v1', localTargetTenant);
    } catch (queueErr) {
      const message = queueErr instanceof Error ? queueErr.message : String(queueErr);
      localCleanupErrors.push(`offline queues: ${message}`);
      console.error('[FactoryReset] Tenant queue cleanup failed:', queueErr);
    }

    // Clear only this tenant's local records; other tenant workspaces stay intact.
    try {
      await Promise.all([
        HabinoIndexedDbEngine.clearTenantStore('invoices', localTargetTenant),
        HabinoIndexedDbEngine.clearTenantStore('transactions', localTargetTenant),
        HabinoIndexedDbEngine.clearTenantStore('checks', localTargetTenant),
        HabinoIndexedDbEngine.clearTenantStore('installments', localTargetTenant),
        HabinoIndexedDbEngine.clearTenantStore('projects', localTargetTenant),
        HabinoIndexedDbEngine.clearTenantStore('accountingEntries', localTargetTenant),
        HabinoIndexedDbEngine.clearTenantStore('outboxItems', localTargetTenant),
        HabinoIndexedDbEngine.clearTenantStore('clients', localTargetTenant),
        HabinoIndexedDbEngine.clearTenantStore('bankAccounts', localTargetTenant),
        ...(!preserveInventory ? [HabinoIndexedDbEngine.clearTenantStore('inventory', localTargetTenant)] : []),
        ...(mode === 'full' ? [HabinoIndexedDbEngine.deleteItem('companySettings', 'current')] : [])
      ]);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      localCleanupErrors.push(`IndexedDB: ${message}`);
      console.error('[FactoryReset] Tenant IndexedDB cleanup failed:', e);
    }

    const remainingInvoices = removeRowsForTenant(financialStateRef.current.invoices, localTargetTenant);
    const remainingTransactions = removeRowsForTenant(financialStateRef.current.transactions, localTargetTenant);
    const remainingChecks = removeRowsForTenant(financialStateRef.current.checks, localTargetTenant);
    const remainingInstallments = removeRowsForTenant(financialStateRef.current.installments, localTargetTenant);
    const remainingProjects = removeRowsForTenant(financialStateRef.current.projects, localTargetTenant);
    const remainingEntries = removeRowsForTenant(financialStateRef.current.accountingEntries, localTargetTenant);
    const remainingClients = removeRowsForTenant(financialStateRef.current.clients, localTargetTenant);
    const remainingBanks = removeRowsForTenant(financialStateRef.current.bankAccounts, localTargetTenant);
    const remainingInventory = preserveInventory
      ? financialStateRef.current.inventory
      : removeRowsForTenant(financialStateRef.current.inventory, localTargetTenant);
    removeInvoiceSignatures(filterRowsForTenant(financialStateRef.current.invoices, localTargetTenant));

    // 🗄️ مرحله ۴: پاکسازی پایدار localStorage و ثبت نشانگرهای ممانعت از لود داده‌های اولیه
    const resetTime = Date.now();
    const cloudResetVersion = Number(cloudPurgeResult?.factory_reset_version || 0);
    const hasAuthoritativeCloudResetVersion = cloudPurgeResult?.success === true &&
      Number.isSafeInteger(cloudResetVersion) &&
      cloudResetVersion > 0;
    const resetTimestamp = cloudPurgeResult?.success && typeof cloudPurgeResult.factory_reset_at === 'string'
      ? cloudPurgeResult.factory_reset_at
      : new Date(resetTime).toISOString();
    try {
      localStorage.setItem('habino_invoices', JSON.stringify(remainingInvoices));
      localStorage.setItem('habino_checks', JSON.stringify(remainingChecks));
      localStorage.setItem('habino_transactions', JSON.stringify(remainingTransactions));
      localStorage.setItem('habino_installments', JSON.stringify(remainingInstallments));
      localStorage.setItem('habino_entries', JSON.stringify(remainingEntries));
      localStorage.setItem('habino_projects', JSON.stringify(remainingProjects));
      clearOcrDocumentsForTenant(localTargetTenant);
      if (mode === 'full') {
        HabinoConflictResolutionEngine.clearHistory();
        habinoFinancialAuditLogger.clear();
        localStorage.removeItem(`habino_deleted_clients_${targetTenant}`);
        localStorage.removeItem('habino_agent_roundtable_events');
        localStorage.removeItem(`habino_settings_${targetTenant}`);
        if (targetTenant === 'tenant-main') localStorage.removeItem('habino_settings');
        const remainingAuditLogs = HabinoAuthEngine.loadAuditLogs()
          .filter(log => log.tenantId !== targetTenant);
        localStorage.setItem('habino_user_audit_logs', JSON.stringify(remainingAuditLogs));
        setAuditLogs(remainingAuditLogs);
      }
      localStorage.setItem('habino_clients', JSON.stringify(remainingClients));
      localStorage.setItem('habino_banks', JSON.stringify(remainingBanks));
      localStorage.setItem('habino_inventory', JSON.stringify(remainingInventory));
      if (mode === 'full') {
        setSettings(getTenantDefaultSettings(availableTenants.find(tenant => tenant.id === targetTenant)));
      }
    } catch (storageError) {
      const message = storageError instanceof Error ? storageError.message : String(storageError);
      localCleanupErrors.push(`localStorage: ${message}`);
      console.error('[FactoryReset] Tenant localStorage cleanup failed:', storageError);
    }

    try {
      await HabinoIndexedDbEngine.persistFullSnapshot({
        invoices: remainingInvoices,
        transactions: remainingTransactions,
        clients: remainingClients,
        checks: remainingChecks,
        inventory: remainingInventory,
        bankAccounts: remainingBanks,
        installments: remainingInstallments,
        projects: remainingProjects,
        accountingEntries: remainingEntries
      });
    } catch (snapshotError) {
      const message = snapshotError instanceof Error ? snapshotError.message : String(snapshotError);
      localCleanupErrors.push(`IndexedDB snapshot: ${message}`);
      console.error('[FactoryReset] Tenant IndexedDB snapshot persistence failed:', snapshotError);
    }

    try {
      await verifyLocalClientsPurged(targetTenant);
    } catch (verificationError) {
      const message = verificationError instanceof Error ? verificationError.message : String(verificationError);
      localCleanupErrors.push(`verification: ${message}`);
      console.error('[FactoryReset] Tenant local purge verification failed:', verificationError);
    }

    if (localCleanupErrors.length === 0) {
      try {
        localStorage.setItem(`habino_pnl_purged_for_testing_v2_${targetTenant}`, 'true');
        localStorage.setItem(`habino_pnl_purged_at_${targetTenant}`, resetTimestamp);
        localStorage.setItem(`habino_factory_reset_${targetTenant}`, resetTimestamp);
        if (targetTenant === 'tenant-main') {
          localStorage.setItem('habino_pnl_purged_for_testing_v2', 'true');
          localStorage.setItem(
            'habino_factory_reset_completed',
            hasAuthoritativeCloudResetVersion ? String(cloudResetVersion) : resetTime.toString()
          );
        }
        if (hasAuthoritativeCloudResetVersion) {
          localStorage.setItem(`habino_last_known_reset_version_${targetTenant}`, String(cloudResetVersion));
        } else if (!cloudResetRequired) {
          localStorage.setItem(`habino_last_known_reset_version_${targetTenant}`, resetTime.toString());
        }
      } catch (markerError) {
        const message = markerError instanceof Error ? markerError.message : String(markerError);
        localCleanupErrors.push(`reset markers: ${message}`);
        console.error('[FactoryReset] Could not persist local reset markers:', markerError);
      }
    }

    try {
      window.dispatchEvent(new CustomEvent('habino_factory_reset_occurred', { detail: { tenantId: targetTenant, mode, resetTime } }));
      window.dispatchEvent(new Event('storage'));
    } catch (eventError) {
      console.warn('[FactoryReset] Failed to broadcast local reset completion:', eventError);
    }

    // 🧠 مرحله ۵: صفرسازی کامل استیت‌های در حافظه کلاینت
    setInvoices(remainingInvoices);
    setChecks(remainingChecks);
    setTransactions(remainingTransactions);
    setInstallments(remainingInstallments);
    setAccountingEntries(remainingEntries);
    setProjects(remainingProjects);
    setClients(remainingClients);
    setBankAccounts(remainingBanks);
    setInventory(remainingInventory);

    financialStateRef.current = {
      invoices: remainingInvoices,
      accountingEntries: remainingEntries,
      clients: remainingClients,
      transactions: remainingTransactions,
      installments: remainingInstallments,
      loanContracts: loanContractsRef.current,
      checks: remainingChecks,
      projects: remainingProjects,
      inventory: remainingInventory,
      bankAccounts: remainingBanks
    };

    // 🔒 مرحله ۶: تضمین ماندگاری هویت و لایسنس مستأجر (Strict Tenant Profile Preservation)
    // حساب کاربری، مشخصات مستأجر و وضعیت لایسنس کاملاً حفظ می‌گردند.
    try {
      localStorage.setItem('habino_license', JSON.stringify(preservedLicense));
      HabinoAuthEngine.saveTenants(preservedTenantsSnapshot);
    } catch (_) {}
    setLicense(preservedLicense);
    setAvailableTenants(preservedTenantsSnapshot);

    const modeMsg = preserveInventory
      ? 'تنظیم کارخانه با موفقیت انجام شد: کلیه اطلاعات مالی، فاکتورها، تراکنش‌ها، اسناد و مخاطبین هم در کش لوکال و هم در پایگاه داده ابری سوپابیس نابود شدند (انبار کالاها حفظ گردید).'
      : 'ریست کامل کارخانه انجام شد: داده‌های مالی، انبار، مخاطبین، تنظیمات و داده‌های کنسول و مدیریت مستأجر در حافظه محلی و سوپابیس پاک شدند؛ حساب کاربری و لایسنس حفظ شدند.';
    const cloudResetConfirmed = cloudPurgeResult?.success === true;
    const resetMessage = cloudResetRequired && !cloudResetConfirmed
      ? `داده‌های این دستگاه پاک شدند، اما پاکسازی ابری یا ثبت نشانگر ریست بین‌دستگاهی تأیید نشد. دستگاه‌های دیگر ممکن است همچنان داده‌های قبلی را نشان دهند. جزئیات: ${cloudPurgeResult?.message || 'پاسخی از سرویس ابری دریافت نشد.'}`
      : localCleanupErrors.length > 0
        ? `پاکسازی ابری انجام شد، اما پاکسازی کامل محلی تأیید نشد: ${localCleanupErrors.join('؛ ')}`
        : modeMsg;

    // Record immutable audit event for factory reset (never deleted)
    recordImmutableAuditEvent({
      action: 'FACTORY_RESET_EXECUTED',
      actorId: currentUser?.id || null,
      actorRole: currentUser?.role || 'unknown',
      tenantId: targetTenant,
      resourceType: 'tenant',
      resourceId: targetTenant,
      correlationId: null,
      outcome: 'succeeded',
      reasonCode: `mode=${mode}, cloudResetConfirmed=${cloudResetConfirmed}`,
      eventSource: 'application'
    });

    return {
      success: (!cloudResetRequired || cloudResetConfirmed) && localCleanupErrors.length === 0,
      message: resetMessage,
      details: {
        mode,
        tenantId: targetTenant,
        cloudPurgeResult,
        licensePreserved: true
      }
    };
  };

  const normalizeStoreTenantId = (tenantId?: string): string => {
    if (
      !tenantId ||
      tenantId === 'all' ||
      tenantId === 'tenant_default' ||
      tenantId === 'default-tenant' ||
      tenantId === 'default_tenant'
    ) {
      return 'tenant-main';
    }
    return tenantId;
  };

  const getRecordTenantId = (row?: { tenantId?: string; tenant_id?: string } | null): string =>
    normalizeStoreTenantId(row?.tenantId || row?.tenant_id);

  const effectiveTenantId = useMemo(() => {
    if (impersonationSession?.isActive && impersonationSession.targetTenantId) {
      return normalizeStoreTenantId(impersonationSession.targetTenantId);
    }
    if (currentUser && currentUser.role !== 'super_admin') {
      return normalizeStoreTenantId(currentUser.tenantId || activeTenantId);
    }
    const raw = activeTenantId || 'tenant-main';
    return normalizeStoreTenantId(
      raw === 'all'
        ? (currentUser?.tenantId && currentUser.tenantId !== 'all' ? currentUser.tenantId : 'tenant-main')
        : raw
    );
  }, [
    currentUser?.role,
    currentUser?.tenantId,
    activeTenantId,
    impersonationSession?.isActive,
    impersonationSession?.targetTenantId
  ]);

  const isPlatformOperatorOutsideObservation =
    (currentUser?.role === 'super_admin' || currentUser?.role === 'hubino_support') &&
    !impersonationSession?.isActive;

  const isolatedInvoices = useMemo(() => {
    if (isPlatformOperatorOutsideObservation) return [];
    return invoices.filter(i => getRecordTenantId(i) === effectiveTenantId);
  }, [invoices, effectiveTenantId, isPlatformOperatorOutsideObservation]);

  const isolatedChecks = useMemo(() => {
    if (isPlatformOperatorOutsideObservation) return [];
    return checks.filter(c => getRecordTenantId(c) === effectiveTenantId);
  }, [checks, effectiveTenantId, isPlatformOperatorOutsideObservation]);

  const isolatedTransactions = useMemo(() => {
    if (isPlatformOperatorOutsideObservation) return [];
    return transactions.filter(t => getRecordTenantId(t) === effectiveTenantId);
  }, [transactions, effectiveTenantId, isPlatformOperatorOutsideObservation]);

  const isolatedClients = useMemo(() => {
    if (isPlatformOperatorOutsideObservation) return [];
    return clients.filter(c => getRecordTenantId(c) === effectiveTenantId);
  }, [clients, effectiveTenantId, isPlatformOperatorOutsideObservation]);

  const isolatedInventory = useMemo(() => {
    if (isPlatformOperatorOutsideObservation) return [];
    return inventory.filter(i => getRecordTenantId(i) === effectiveTenantId);
  }, [inventory, effectiveTenantId, isPlatformOperatorOutsideObservation]);

  const isolatedInstallments = useMemo(() => {
    if (isPlatformOperatorOutsideObservation) return [];
    return installments.filter(ins => getRecordTenantId(ins) === effectiveTenantId);
  }, [installments, effectiveTenantId, isPlatformOperatorOutsideObservation]);

  const isolatedLoanContracts = useMemo(() => {
    if (isPlatformOperatorOutsideObservation) return [];
    return loanContracts.filter(contract => getRecordTenantId(contract) === effectiveTenantId);
  }, [loanContracts, effectiveTenantId, isPlatformOperatorOutsideObservation]);

  const isolatedBankAccounts = useMemo(() => {
    if (isPlatformOperatorOutsideObservation) return [];
    return bankAccounts.filter(b => getRecordTenantId(b) === effectiveTenantId);
  }, [bankAccounts, effectiveTenantId, isPlatformOperatorOutsideObservation]);

  const isolatedProjects = useMemo(() => {
    if (isPlatformOperatorOutsideObservation) return [];
    return projects.filter(p => getRecordTenantId(p) === effectiveTenantId);
  }, [projects, effectiveTenantId, isPlatformOperatorOutsideObservation]);

  const isolatedAccountingEntries = useMemo(() => {
    if (isPlatformOperatorOutsideObservation) return [];
    return accountingEntries.filter(e => getRecordTenantId(e) === effectiveTenantId);
  }, [accountingEntries, effectiveTenantId, isPlatformOperatorOutsideObservation]);

  const effectiveSettings = useMemo(() => {
    const settingsTenant = availableTenants.find(tenant => tenant.id === effectiveTenantId);
    if (settingsTenant && settingsTenant.id !== 'tenant-main') {
      const isLeakedName = !settings.name || settings.name.includes('هابینو');
      return {
        ...settings,
        name: isLeakedName ? settingsTenant.name : settings.name,
        ownerName: settings.ownerName || settingsTenant.ownerName || '',
        legalName: settings.legalName || settingsTenant.metadata?.legalName || '',
        economicCode: settings.economicCode || settingsTenant.metadata?.economicCode || '',
        nationalId: settings.nationalId || settingsTenant.metadata?.nationalId || '',
        registrationNumber: settings.registrationNumber || settingsTenant.metadata?.registrationNumber || '',
        phone: (settings.phone && settings.phone !== defaultSettings.phone) ? settings.phone : (settingsTenant.ownerPhone || settings.phone)
      };
    }
    return settings;
  }, [settings, availableTenants, effectiveTenantId]);

  const value = useMemo(() => ({
    invoices: isolatedInvoices,
    checks: isolatedChecks,
    transactions: isolatedTransactions,
    clients: isolatedClients,
    inventory: isolatedInventory,
    installments: isolatedInstallments,
    loanContracts: isolatedLoanContracts,
    bankAccounts: isolatedBankAccounts,
    projects: isolatedProjects,
    accountingEntries: isolatedAccountingEntries,
    allInvoices: invoices,
    allClients: clients,
    allChecks: checks,
    allTransactions: transactions,
    allAccountingEntries: accountingEntries,
    settings: effectiveSettings,
    license,
    activeTenantId,
    effectiveTenantId,
    impersonationSession,
    isOnline,
    currentUser,
    activeTenant,
    availableTenants,
    tenantUsers,
    auditLogs,
    systemAuditLogs,
    isAuthenticated: Boolean(currentUser),
    login,
    loginAsPredefined,
    registerTenant,
    logout,
    switchTenant,
    exitImpersonation,
    updatePlatformTenantAccount,
    createTenantUser,
    refreshTenantUsers,
    updateTenantUser,
    patchCurrentUser,
    updateTenantUserPermissions,
    updateTenantRolePermissionTemplates,
    updateTenantRoleDashboardWidgetTemplates,
    deleteTenantUser,
    hasPermission,
    canAccessModule,
    canMutateData,
    upgradeTenantSubscription,
    extendTenantTrial,
    activateAddon,
    hasAddon,
    recordImmutableAuditEvent,
    addInvoice,
    updateInvoice,
    deleteInvoice,
    restoreInvoice,
    addCheck,
    updateCheck,
    deleteCheck,
    addTransaction,
    deleteTransaction,
    addClient,
    updateClient,
    deleteClient,
    addInventoryItem,
    updateInventoryItem,
    deleteInventoryItem,
    postWarehouseInventoryOperation,
    addInstallment,
    createInstallmentPlan,
    recordInstallmentPayment,
    createLoanContract,
    updateLoanContractForm,
    deleteLoanContract,
    recordLoanInstallmentPayment,
    addBankAccount,
    updateBankAccount,
    deleteBankAccount,
    addProject,
    updateProject,
    deleteProject,
    registerProjectAdvance,
    closeProjectProfit,
    batchSettleInvoices,
    closeFiscalYear,
    addAccountingEntry,
    addAccountingEntries,
    postAccountingEntriesWithTreasurySync,
    updateSettings,
    setCurrency,
    activateLicense,
    activateMarketFullEdition,
    restoreFullBackup,
    triggerManualBackup,
    loadDemoData,
    switchToCleanMarketData,
    isSupabaseLive,
    supabaseAuthStatus,
    hasAuthenticatedSupabaseSession: supabaseAuthStatus === 'authenticated',
    syncFromSupabase,
    checkFactoryResetBeforeSync,
    pushToSupabase,
    reconcileLedgerAndOpeningBalances,
    repairAndSelfHealSystem,
    processBazaarWebhookPayment,
    processBazaarPurchaseIap,
    getIndexedDbStats,
    persistToIndexedDbNow,
    purgeInterferingPnLData,
    executeFactoryReset
  }), [
    isolatedInvoices, isolatedChecks, isolatedTransactions, isolatedClients,
    isolatedInventory, isolatedInstallments, isolatedLoanContracts, isolatedBankAccounts, isolatedProjects,
    isolatedAccountingEntries, invoices, clients, checks, transactions,
    accountingEntries, effectiveSettings, license, activeTenantId, isOnline,
    currentUser, activeTenant, availableTenants, tenantUsers, auditLogs, systemAuditLogs,
    isSupabaseLive, supabaseAuthStatus, impersonationSession
  ]);

  return (
    <AccountingContext.Provider value={value}>
      {isLocalHydrationComplete ? children : (
        <div className="flex min-h-screen items-center justify-center" role="status" aria-live="polite">
          در حال بازیابی اطلاعات محلی...
        </div>
      )}
    </AccountingContext.Provider>
  );
};

export const useAccounting = () => {
  const context = useContext(AccountingContext);
  if (!context) {
    throw new Error('useAccounting must be used within an AccountingProvider');
  }
  return context;
};

export default useAccounting;
