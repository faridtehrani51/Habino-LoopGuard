import { AccountingEntry, Client, Invoice, InventoryItem, Transaction } from '../types';
import { cleanDateStr, toPostgresDate } from './dateUtils';
import { ensureDeterministicClientUuid } from './clientLifecycle';
import { getPendingDeletedInventoryIds, isInventoryTombstoneRow } from './inventoryLifecycle';
import { ensureValidUuid } from './accountingEntryNormalization';
import { offlineOutbox } from './offlineOutboxQueue';

interface TenantScopedRow {
  id: string;
  tenantId?: string;
  tenant_id?: string;
  createdAt?: string | null;
  created_at?: string | null;
  date?: string | null;
}

const getRowTenantId = (row: { tenantId?: string; tenant_id?: string }): string =>
  row.tenantId || row.tenant_id || 'tenant-main';

export const getTenantResetAt = (tenantId: string): string | null => {
  if (typeof window === 'undefined' || tenantId === 'all') return null;
  return (
    localStorage.getItem(`habino_factory_reset_${tenantId}`) ||
    localStorage.getItem(`habino_pnl_purged_at_${tenantId}`) ||
    localStorage.getItem(`habino_last_known_reset_version_${tenantId}`) ||
    (tenantId === 'tenant-main' ? localStorage.getItem('habino_factory_reset_completed') : null)
  );
};

export const isNewerThanTenantReset = (row: TenantScopedRow, tenantId: string): boolean => {
  const resetAt = getTenantResetAt(tenantId);
  return !resetAt || hasFinancialRecordsNotSafelyOlderThan([row], resetAt);
};

export const resolveInvoiceTenantId = (params: {
  isSuperAdmin: boolean;
  activeTenantId?: string;
  userTenantId?: string;
  clientTenantId?: string;
  invoiceTenantId?: string;
}): string => {
  const {
    isSuperAdmin,
    activeTenantId,
    userTenantId,
    clientTenantId,
    invoiceTenantId
  } = params;

  if (!isSuperAdmin) {
    return [userTenantId, activeTenantId]
      .find(tenantId => Boolean(tenantId && tenantId !== 'all')) || 'tenant-main';
  }
  if (activeTenantId && activeTenantId !== 'all') return activeTenantId;

  return [clientTenantId, invoiceTenantId, userTenantId]
    .find(tenantId => Boolean(tenantId && tenantId !== 'all')) || 'tenant-main';
};

export const getInvoiceAccountingEntries = (
  entries: AccountingEntry[],
  invoice: Invoice,
  tenantId?: string
): AccountingEntry[] => {
  const invoiceDocumentNumber = `DOC-INV-${invoice.invoiceNumber}`;
  const invoiceTenantId = tenantId || invoice.tenantId;

  return entries.filter(entry => {
    const isInvoiceEntry =
      entry.referenceId === invoice.id ||
      entry.documentNumber === invoiceDocumentNumber;
    const isSameTenant =
      !invoiceTenantId ||
      !entry.tenantId ||
      entry.tenantId === invoiceTenantId;
    return isInvoiceEntry && isSameTenant;
  });
};

const getCanonicalInvoiceKey = (invoice: Invoice): string => {
  const rawId = typeof invoice.metadata?.originalId === 'string' && invoice.metadata.originalId.trim()
    ? invoice.metadata.originalId.trim()
    : invoice.id;
  return `${getRowTenantId(invoice)}:${ensureValidUuid(rawId, 'invoice')}`;
};

const preferCanonicalInvoice = (left: Invoice, right: Invoice): Invoice => {
  const leftCanonicalId = ensureValidUuid(
    typeof left.metadata?.originalId === 'string' && left.metadata.originalId.trim()
      ? left.metadata.originalId.trim()
      : left.id,
    'invoice'
  );
  const rightCanonicalId = ensureValidUuid(
    typeof right.metadata?.originalId === 'string' && right.metadata.originalId.trim()
      ? right.metadata.originalId.trim()
      : right.id,
    'invoice'
  );
  const leftIsCanonical = left.id === leftCanonicalId;
  const rightIsCanonical = right.id === rightCanonicalId;
  const preferred = rightIsCanonical && !leftIsCanonical ? right : left;
  const fallback = preferred === left ? right : left;

  return {
    ...fallback,
    ...preferred,
    metadata: { ...(fallback.metadata || {}), ...(preferred.metadata || {}) },
    signatureUrl: preferred.signatureUrl || fallback.signatureUrl,
    isSigned: preferred.isSigned || fallback.isSigned,
    signedAt: preferred.signedAt || fallback.signedAt,
    shareToken: preferred.shareToken || fallback.shareToken,
    signatureMetadata: preferred.signatureMetadata || fallback.signatureMetadata
  };
};

export const dedupeInvoicesByCanonicalId = (invoices: Invoice[]): Invoice[] => {
  const rowsByKey = new Map<string, Invoice>();
  let hasDuplicates = false;
  for (const invoice of invoices) {
    const key = getCanonicalInvoiceKey(invoice);
    const existing = rowsByKey.get(key);
    if (existing) hasDuplicates = true;
    rowsByKey.set(key, existing ? preferCanonicalInvoice(existing, invoice) : invoice);
  }
  return hasDuplicates ? Array.from(rowsByKey.values()) : invoices;
};

const getCanonicalEntryKey = (entry: AccountingEntry): string =>
  `${getRowTenantId(entry)}:${ensureValidUuid(entry.id, 'entry')}`;

export const dedupeAccountingEntriesByCanonicalId = (entries: AccountingEntry[]): AccountingEntry[] => {
  const rowsByKey = new Map<string, AccountingEntry>();
  let hasDuplicates = false;
  for (const entry of entries) {
    const key = getCanonicalEntryKey(entry);
    if (rowsByKey.has(key)) hasDuplicates = true;
    rowsByKey.set(key, entry);
  }
  return hasDuplicates ? Array.from(rowsByKey.values()) : entries;
};

export const mergeCloudInvoicesWithLocal = (
  localInvoices: Invoice[],
  remoteInvoices: Invoice[] | undefined,
  tenantId: string,
  signatures: Record<string, Partial<Invoice>> = {}
): Invoice[] => {
  if (remoteInvoices === undefined) {
    return dedupeInvoicesByCanonicalId(localInvoices);
  }
  if (remoteInvoices.length === 0 && !getTenantResetAt(tenantId)) {
    return dedupeInvoicesByCanonicalId(localInvoices);
  }
  const localForTenant = localInvoices.filter(invoice =>
    (tenantId === 'all' || getRowTenantId(invoice) === tenantId) &&
    isNewerThanTenantReset(invoice, tenantId)
  );
  const otherTenantInvoices = tenantId === 'all'
    ? []
    : localInvoices.filter(invoice => getRowTenantId(invoice) !== tenantId);
  const localByCanonicalKey = new Map(
    dedupeInvoicesByCanonicalId(localForTenant).map(invoice => [getCanonicalInvoiceKey(invoice), invoice])
  );
  const remoteForTenant = dedupeInvoicesByCanonicalId(remoteInvoices.filter(invoice =>
    tenantId === 'all' || getRowTenantId(invoice) === tenantId
  ));
  const remoteCanonicalKeys = new Set(remoteForTenant.map(getCanonicalInvoiceKey));

  const mergedRemoteInvoices = remoteForTenant.map(remoteInvoice => {
    const localInvoice = localByCanonicalKey.get(getCanonicalInvoiceKey(remoteInvoice));
    const signature = signatures[remoteInvoice.id] ||
      (remoteInvoice.shareToken ? signatures[remoteInvoice.shareToken] : undefined);
    const signatureUrl = remoteInvoice.signatureUrl ||
      signature?.signatureUrl ||
      localInvoice?.signatureUrl;

    return {
      ...remoteInvoice,
      metadata: {
        ...(localInvoice?.metadata || {}),
        ...(remoteInvoice.metadata || {})
      },
      signatureUrl,
      isSigned: remoteInvoice.isSigned || signature?.isSigned || localInvoice?.isSigned || Boolean(signatureUrl),
      signedAt: remoteInvoice.signedAt || signature?.signedAt || localInvoice?.signedAt,
      shareToken: remoteInvoice.shareToken || signature?.shareToken || localInvoice?.shareToken,
      signatureMetadata: remoteInvoice.signatureMetadata ||
        signature?.signatureMetadata ||
        localInvoice?.signatureMetadata
    };
  });

  const unsyncedLocalInvoices = localForTenant
    .filter(invoice => !remoteCanonicalKeys.has(getCanonicalInvoiceKey(invoice)));

  return dedupeInvoicesByCanonicalId([
    ...otherTenantInvoices,
    ...mergedRemoteInvoices,
    ...unsyncedLocalInvoices
  ]);
};

export const mergeCloudAccountingEntriesWithLocal = (
  localEntries: AccountingEntry[],
  remoteEntries?: AccountingEntry[],
  tenantId: string = 'tenant-main'
): AccountingEntry[] => {
  if (remoteEntries === undefined) {
    return dedupeAccountingEntriesByCanonicalId(localEntries);
  }
  if (remoteEntries.length === 0 && !getTenantResetAt(tenantId)) {
    return dedupeAccountingEntriesByCanonicalId(localEntries);
  }
  const localForTenant = localEntries.filter(entry =>
    (tenantId === 'all' || getRowTenantId(entry) === tenantId) &&
    isNewerThanTenantReset(entry, tenantId)
  );
  const otherTenantEntries = tenantId === 'all'
    ? []
    : localEntries.filter(entry => getRowTenantId(entry) !== tenantId);
  const entriesById = new Map(
    dedupeAccountingEntriesByCanonicalId(localForTenant).map(entry => [getCanonicalEntryKey(entry), entry])
  );
  remoteEntries
    .filter(entry => tenantId === 'all' || getRowTenantId(entry) === tenantId)
    .forEach(entry => entriesById.set(getCanonicalEntryKey(entry), entry));
  return dedupeAccountingEntriesByCanonicalId([...otherTenantEntries, ...entriesById.values()]);
};

export const mergeCloudRowsWithLocal = <T extends TenantScopedRow>(
  localRows: T[],
  remoteRows?: T[],
  tenantId: string = 'tenant-main'
): T[] => {
  if (remoteRows === undefined) {
    return localRows;
  }
  if (remoteRows.length === 0 && !getTenantResetAt(tenantId)) {
    return localRows;
  }
  const rows = localRows as TenantScopedRow[];
  const remoteTenantRows = (remoteRows as TenantScopedRow[]).filter(row =>
    tenantId === 'all' || getRowTenantId(row) === tenantId
  );
  const localForTenant = rows.filter(row =>
    (tenantId === 'all' || getRowTenantId(row) === tenantId) &&
    isNewerThanTenantReset(row, tenantId)
  );
  const otherTenantRows = tenantId === 'all'
    ? []
    : rows.filter(row => getRowTenantId(row) !== tenantId);
  const remoteIds = new Set(remoteTenantRows.map(row => row.id));
  const mergedTenantRows = [
    ...remoteTenantRows,
    ...localForTenant.filter(row => !remoteIds.has(row.id))
  ];
  return [...otherTenantRows, ...mergedTenantRows] as T[];
};

export const mergeCloudTransactionsWithLocal = (
  localRows: Transaction[],
  remoteRows?: Transaction[],
  tenantId: string = 'tenant-main'
): Transaction[] => {
  if (remoteRows === undefined) return localRows;
  if (remoteRows.length === 0 && !getTenantResetAt(tenantId)) return localRows;

  const isInScope = (row: Transaction) => tenantId === 'all' || getRowTenantId(row) === tenantId;
  const localForTenant = localRows.filter(row => isInScope(row) && isNewerThanTenantReset(row, tenantId));
  const otherTenantRows = tenantId === 'all'
    ? []
    : localRows.filter(row => getRowTenantId(row) !== tenantId);
  const localByCanonicalId = new Map(
    localForTenant.map(row => [
      `${getRowTenantId(row)}:${ensureValidUuid(row.id, 'tx')}`,
      row
    ])
  );
  const remoteForTenant = remoteRows.filter(isInScope);
  const remoteCanonicalIds = new Set(
    remoteForTenant.map(row => `${getRowTenantId(row)}:${ensureValidUuid(row.id, 'tx')}`)
  );
  const mergedRemoteRows = remoteForTenant.map(remote => {
    const local = localByCanonicalId.get(`${getRowTenantId(remote)}:${ensureValidUuid(remote.id, 'tx')}`);
    const localCashAccountId =
      local?.cashAccountId ||
      local?.metadata?.cashAccountId ||
      local?.metadata?.account_id;
    const remoteCashAccountId =
      remote.cashAccountId ||
      remote.metadata?.cashAccountId ||
      remote.metadata?.account_id;
    return {
      ...local,
      ...remote,
      ...(remoteCashAccountId || !localCashAccountId ? {} : { cashAccountId: localCashAccountId }),
      metadata: {
        ...(local?.metadata || {}),
        ...(remote.metadata || {}),
        ...(remoteCashAccountId || !localCashAccountId
          ? {}
          : {
              cashAccountId: localCashAccountId,
              account_id: local?.metadata?.account_id || localCashAccountId
            })
      }
    };
  });
  const unsyncedLocalRows = localForTenant.filter(row =>
    !remoteCanonicalIds.has(`${getRowTenantId(row)}:${ensureValidUuid(row.id, 'tx')}`)
  );
  return [...otherTenantRows, ...mergedRemoteRows, ...unsyncedLocalRows];
};

export const mergeCloudClientsWithLocal = (
  localRows: Client[],
  remoteRows?: Client[],
  tenantId: string = 'tenant-main',
  deletedClientIds?: Set<string>
): Client[] => {
  const effectiveDeletedIds =
    deletedClientIds ??
    (() => {
      try {
        const prefix = 'habino_deleted_clients_';
        const set = new Set<string>();
        if (typeof localStorage === 'undefined') return set;
        const readKey = (k: string) => {
          const raw = localStorage.getItem(k);
          if (!raw) return;
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            parsed.forEach(id => typeof id === 'string' && id.trim() && set.add(id.trim()));
          }
        };
        if (tenantId === 'all') {
          for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (k && k.startsWith(prefix)) readKey(k);
          }
        } else {
          readKey(`${prefix}${tenantId || 'tenant-main'}`);
        }
        return set;
      } catch {
        return new Set<string>();
      }
    })();

  const expandedDeletedIds = new Set<string>(effectiveDeletedIds);
  for (const deletedId of effectiveDeletedIds) {
    expandedDeletedIds.add(deletedId);
    expandedDeletedIds.add(ensureDeterministicClientUuid(deletedId));
  }
  const getRowCandidateIds = (row?: Client | null): string[] => {
    if (!row) return [];
    const ids = [
      typeof row.id === 'string' ? row.id.trim() : '',
      typeof row.metadata?.originalId === 'string' ? row.metadata.originalId.trim() : ''
    ].filter(Boolean);
    const expanded: string[] = [];
    for (const id of ids) {
      expanded.push(id, ensureDeterministicClientUuid(id));
    }
    return Array.from(new Set(expanded));
  };
  const getCanonicalClientKey = (row: Client): string => {
    const rawCanonical =
      (typeof row.metadata?.originalId === 'string' && row.metadata.originalId.trim()) ||
      String(row.id || '').trim();
    return `${getRowTenantId(row)}:${ensureDeterministicClientUuid(rawCanonical)}`;
  };
  const isTombstoned = (row?: Client | null): boolean =>
    getRowCandidateIds(row).some(candidateId => expandedDeletedIds.has(candidateId));

  const filteredRemoteRows = remoteRows?.filter(row => !isTombstoned(row));
  const filteredLocalRows = localRows.filter(row => !isTombstoned(row));

  const mergedRows = mergeCloudRowsWithLocal(filteredLocalRows, filteredRemoteRows, tenantId);
  if (!filteredRemoteRows) {
    // Still collapse raw/UUID duplicates within local rows cleanly
    const seenLocal = new Set<string>();
    return mergedRows.filter(row => {
      const key = getCanonicalClientKey(row);
      if (seenLocal.has(key)) return false;
      seenLocal.add(key);
      return true;
    });
  }

  const localByEquivalentKey = new Map<string, Client>();
  for (const row of filteredLocalRows) {
    if (tenantId !== 'all' && getRowTenantId(row) !== tenantId) continue;
    for (const candidateId of getRowCandidateIds(row)) {
      localByEquivalentKey.set(`${getRowTenantId(row)}:${candidateId}`, row);
    }
  }
  const remoteCanonicalKeys = new Set(
    filteredRemoteRows
      .filter(row => tenantId === 'all' || getRowTenantId(row) === tenantId)
      .map(getCanonicalClientKey)
  );
  const remoteIds = new Set(
    filteredRemoteRows
      .filter(row => tenantId === 'all' || getRowTenantId(row) === tenantId)
      .map(row => row.id)
  );

  const dedupedRows: Client[] = [];
  const seenMergedCanonicalKeys = new Set<string>();
  for (const client of mergedRows) {
    const canonicalKey = getCanonicalClientKey(client);
    const isRemoteRow = remoteIds.has(client.id);
    if (!isRemoteRow && remoteCanonicalKeys.has(canonicalKey)) {
      // Drop stale local duplicate already represented by remote row with same canonical UUID / originalId
      continue;
    }
    if (seenMergedCanonicalKeys.has(canonicalKey)) {
      continue;
    }
    seenMergedCanonicalKeys.add(canonicalKey);

    if (!isRemoteRow) {
      dedupedRows.push(client);
      continue;
    }

    const rowTenant = getRowTenantId(client);
    const localClient = getRowCandidateIds(client)
      .map(candidateId => localByEquivalentKey.get(`${rowTenant}:${candidateId}`))
      .find(Boolean);
    if (!localClient || getRowTenantId(localClient) !== rowTenant) {
      dedupedRows.push(client);
      continue;
    }

    const preserveLocalCreditLimit =
      Number(localClient.creditLimit) > 0 && !(Number(client.creditLimit) > 0);
    const preserveLocalCreditBlock =
      localClient.isBlockedForCredit === true && client.isBlockedForCredit !== true;
    const localArchived =
      localClient.isActive === false || localClient.status === 'inactive' || localClient.metadata?.habino_is_active === false;
    const remoteHasExplicitArchiveFlag =
      client.metadata?.habino_is_active !== undefined ||
      client.metadata?.habino_status !== undefined ||
      client.status !== undefined;
    const preserveLocalArchive = localArchived && !remoteHasExplicitArchiveFlag;

    if (!preserveLocalCreditLimit && !preserveLocalCreditBlock && !preserveLocalArchive) {
      dedupedRows.push(client);
      continue;
    }

    dedupedRows.push({
      ...client,
      ...(preserveLocalCreditLimit ? { creditLimit: localClient.creditLimit } : {}),
      ...(preserveLocalCreditBlock ? { isBlockedForCredit: true } : {}),
      ...(preserveLocalArchive ? { isActive: false, status: 'inactive' as const } : {}),
      metadata: {
        ...(client.metadata || {}),
        ...(localClient.metadata || {}),
        ...(preserveLocalCreditLimit ? { habino_credit_limit: localClient.creditLimit } : {}),
        ...(preserveLocalCreditBlock ? { habino_is_blocked_for_credit: true } : {}),
        ...(preserveLocalArchive ? { habino_is_active: false, habino_status: 'inactive' } : {})
      }
    });
  }
  return dedupedRows;
};

export const mergeCloudInventoryWithLocal = (
  localItems: InventoryItem[],
  remoteItems?: InventoryItem[],
  tenantId: string = 'tenant-main'
): InventoryItem[] => {
  if (remoteItems === undefined) {
    return localItems;
  }
  const items = localItems || [];
  const deletedIds = tenantId === 'all' ? new Set<string>() : getPendingDeletedInventoryIds(tenantId);
  const localForTenant = items.filter(item =>
    (tenantId === 'all' || getRowTenantId(item) === tenantId) &&
    !deletedIds.has(item.id) &&
    !isInventoryTombstoneRow(item)
  );
  const otherTenantItems = tenantId === 'all'
    ? []
    : items.filter(item => getRowTenantId(item) !== tenantId);

  const remoteTenantItems = (remoteItems || []).filter(item =>
    (tenantId === 'all' || getRowTenantId(item) === tenantId) &&
    !deletedIds.has(item.id) &&
    !isInventoryTombstoneRow(item)
  );

  // If cloud has 0 items and local has items, keep all local items!
  // Inventory items are persistent goods/assets and must NOT be purged by reset timestamps.
  if (remoteTenantItems.length === 0) {
    return [...otherTenantItems, ...localForTenant];
  }

  const localById = new Map(localForTenant.map(item => [item.id, item]));
  const remoteIds = new Set(remoteTenantItems.map(item => item.id));

  const mergedRemoteItems = remoteTenantItems.map(remoteItem => {
    const localItem = localById.get(remoteItem.id);
    if (!localItem) return remoteItem;

    const localStockUpdatedAt =
      localItem.metadata?.stockUpdatedAt || localItem.updatedAt || localItem.metadata?.updatedAt;
    const remoteStockUpdatedAt =
      remoteItem.metadata?.stockUpdatedAt || remoteItem.updatedAt || remoteItem.metadata?.updatedAt;
    const localStockTimestamp = localStockUpdatedAt ? Date.parse(localStockUpdatedAt) : 0;
    const remoteStockTimestamp = remoteStockUpdatedAt ? Date.parse(remoteStockUpdatedAt) : 0;
    const pendingStockMutation = offlineOutbox.getPendingItems().some(outboxItem => {
      if (outboxItem.tenantId !== tenantId) return false;
      if (outboxItem.type === 'inventory') {
        return outboxItem.payload?.operation === 'upsert' &&
          (outboxItem.payload?.item?.id === localItem.id ||
            (localItem.code && outboxItem.payload?.item?.code === localItem.code));
      }
      if (outboxItem.type !== 'invoice') return false;
      const invoice = outboxItem.payload?.invoice || outboxItem.payload;
      return Array.isArray(invoice?.items) && invoice.items.some((invoiceItem: any) =>
        invoiceItem?.itemId === localItem.id ||
        (localItem.code && invoiceItem?.code === localItem.code)
      );
    });
    const preserveLocalStock = pendingStockMutation ||
      (localStockTimestamp > 0 && (!remoteStockTimestamp || localStockTimestamp > remoteStockTimestamp));
    const remoteStockIsAuthoritative = Number.isFinite(remoteStockTimestamp) && remoteStockTimestamp > 0;

    // Preserve non-zero stock, buyPrice, sellPrice from local if remote has 0 or missing
    const stock = preserveLocalStock
      ? Number(localItem.stock) || 0
      : remoteStockIsAuthoritative
        ? Number(remoteItem.stock) || 0
        : Number(remoteItem.stock) > 0
          ? Number(remoteItem.stock)
          : (Number(localItem.stock) || 0);

    const buyPrice = preserveLocalStock
      ? Number(localItem.buyPrice) || 0
      : remoteStockIsAuthoritative
        ? Number(remoteItem.buyPrice) || 0
        : Number(remoteItem.buyPrice) > 0
          ? Number(remoteItem.buyPrice)
          : (Number(localItem.buyPrice) || 0);

    const sellPrice = Number(remoteItem.sellPrice) > 0
      ? Number(remoteItem.sellPrice)
      : (Number(localItem.sellPrice) || 0);

    return {
      ...localItem,
      ...remoteItem,
      stock,
      buyPrice,
      ...(preserveLocalStock ? { updatedAt: localItem.updatedAt } : {}),
      sellPrice,
      metadata: {
        ...(localItem.metadata || {}),
        ...(remoteItem.metadata || {}),
        ...(preserveLocalStock && localStockUpdatedAt
          ? { stockUpdatedAt: localStockUpdatedAt }
          : {})
      }
    };
  });

  const unsyncedLocalItems = localForTenant.filter(item => !remoteIds.has(item.id));
  return [...otherTenantItems, ...mergedRemoteItems, ...unsyncedLocalItems];
};

export const recoverLocalRowsFromSnapshot = <T extends TenantScopedRow>(
  localRows: T[],
  snapshotRows: T[],
  tenantId: string = 'tenant-main'
): T[] => {
  const rows = localRows as TenantScopedRow[];
  const snapshot = snapshotRows as TenantScopedRow[];
  const localForTenant = rows.filter(row => tenantId === 'all' || getRowTenantId(row) === tenantId);
  const otherTenantRows = tenantId === 'all'
    ? []
    : rows.filter(row => getRowTenantId(row) !== tenantId);
  const retainedLocalRows = localForTenant.filter(row => isNewerThanTenantReset(row, tenantId));
  if (retainedLocalRows.length > 0) {
    return [...otherTenantRows, ...retainedLocalRows] as T[];
  }
  if (localForTenant.length > 0 && !getTenantResetAt(tenantId)) {
    return localRows;
  }
  const recoverableRows = snapshot.filter(row =>
    (tenantId === 'all' || getRowTenantId(row) === tenantId) &&
    isNewerThanTenantReset(row, tenantId)
  );
  return [...otherTenantRows, ...recoverableRows] as T[];
};

export const recoverLocalInventoryFromSnapshot = (
  localItems: InventoryItem[],
  snapshotItems: InventoryItem[],
  tenantId: string = 'tenant-main'
): InventoryItem[] => {
  const localForTenant = (localItems || []).filter(item =>
    tenantId === 'all' || getRowTenantId(item) === tenantId
  );
  const otherTenantItems = tenantId === 'all'
    ? []
    : (localItems || []).filter(item => getRowTenantId(item) !== tenantId);

  // If local already has items for this tenant, retain them
  if (localForTenant.length > 0) {
    return localItems;
  }

  // Otherwise recover all snapshot items for this tenant without applying financial reset timestamp filters
  const recoverableItems = (snapshotItems || []).filter(item =>
    tenantId === 'all' || getRowTenantId(item) === tenantId
  );
  return [...otherTenantItems, ...recoverableItems];
};

export const filterRowsForTenant = <T extends { tenantId?: string; tenant_id?: string }>(
  rows: T[],
  tenantId: string
): T[] => rows.filter(row =>
  tenantId === 'all' ||
  getRowTenantId(row) === tenantId
);

export const removeRowsForTenant = <T extends { tenantId?: string; tenant_id?: string }>(
  rows: T[],
  tenantId: string
): T[] => tenantId === 'all'
  ? []
  : rows.filter(row => getRowTenantId(row) !== tenantId);

export const parseRecordTimestamp = (record: {
  created_at?: string | null;
  createdAt?: string | null;
  date?: string | null;
  id?: string;
  updated_at?: string | null;
  updatedAt?: string | null;
  metadata?: Record<string, any>;
}): number | null => {
  // 1. Try explicit createdAt / created_at (typically ISO strings e.g. 2026-09-14T...)
  const isoCandidate = record.createdAt || record.created_at || record.updatedAt || record.updated_at ||
    record.metadata?.habino_client_sync_at || record.metadata?.created_at || record.metadata?.updated_at;
  if (isoCandidate) {
    const ts = Date.parse(isoCandidate);
    if (Number.isFinite(ts) && ts > 0) return ts;
  }

  // 2. Try date field (may be Jalali e.g. 1403/08/20 or Gregorian YYYY-MM-DD)
  if (record.date) {
    const cleanDate = cleanDateStr(record.date);
    const directTs = Date.parse(cleanDate);
    if (Number.isFinite(directTs) && new Date(directTs).getFullYear() > 1990) {
      return directTs;
    }
    const pgDate = toPostgresDate(cleanDate);
    if (pgDate) {
      const ts = Date.parse(`${pgDate}T00:00:00.000Z`);
      if (Number.isFinite(ts)) return ts;
    }
  }

  // 3. Try timestamp embedded in ID (e.g. inv-1741234567890 or doc-1741234567890)
  if (record.id) {
    const idMatch = record.id.match(/\b(17\d{10,11})\b/);
    if (idMatch) {
      const ts = Number(idMatch[1]);
      if (Number.isFinite(ts) && ts > 1600000000000 && ts < 2500000000000) {
        return ts;
      }
    }
  }

  // 4. For non-financial master data (such as Clients with a valid name), preserve them
  if ((record as any).name && !(record as any).invoiceNumber && !(record as any).documentNumber) {
    return Date.now();
  }

  return null;
};

export const hasFinancialRecordsNotSafelyOlderThan = (
  records: Array<{ created_at?: string | null; createdAt?: string | null; date?: string | null; id?: string }>,
  resetAt?: string | null
): boolean => {
  if (records.length === 0) return false;

  const normalizedResetAt = resetAt?.trim() || '';
  const numericResetAt = /^\d+$/.test(normalizedResetAt) ? Number(normalizedResetAt) : NaN;
  const resetTimestamp = Number.isFinite(numericResetAt) ? numericResetAt : Date.parse(normalizedResetAt);
  if (!Number.isFinite(resetTimestamp)) return true;

  return records.some(record => {
    const recordTs = parseRecordTimestamp(record);
    if (recordTs === null) {
      // Undated financial records cannot be proven older than the reset timestamp; preserve them safely
      return true;
    }
    return recordTs >= resetTimestamp;
  });
};
