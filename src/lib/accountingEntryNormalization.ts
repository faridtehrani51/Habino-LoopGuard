/**
 * Shared Normalization & Deterministic UUID Helpers
 * Single Source of Truth used by BOTH client (`supabaseSyncEngine.ts`)
 * and server (`server.ts`) so payload sanitization and UUID mapping never diverge.
 */

import { toPostgresDate } from './dateUtils';

export const isValidUuid = (val?: unknown): val is string =>
  typeof val === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val.trim());

/**
 * Generate a deterministic UUID from any arbitrary string if not already a valid UUID.
 */
export const ensureValidUuid = (id: string, salt: string = 'habino'): string => {
  if (isValidUuid(id)) return id.trim();
  const input = `${salt}:${id}`;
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
  const p5 =
    ((hash1 ^ hash2) >>> 0).toString(16).padStart(8, '0') +
    (((hash1 & 0xffff) ^ (hash2 & 0xffff)) >>> 0).toString(16).padStart(4, '0');
  return `${p1}-${p2}-${p3}-${p4}-${p5}`;
};

/**
 * Return a deterministic valid UUID or null for nullable foreign keys.
 */
export const ensureUuidOrNull = (val?: unknown, salt: string = 'habino'): string | null => {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  if (!trimmed || trimmed === 'null' || trimmed === 'undefined') return null;
  return ensureValidUuid(trimmed, salt);
};

export const toSafeFiniteNumber = (val?: unknown): number => {
  const num = Number(val);
  return Number.isFinite(num) ? num : 0;
};

/**
 * Safely convert any timestamp value to an ISO-8601 string.
 * Guards against bare Jalali dates like "1405/09/09" which native Date.parse treats as year 1405 AD.
 */
export const toIsoTimestampOrNow = (val?: unknown): string => {
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return new Date().toISOString();
    if (/^1[34]\d{2}[\/-]/.test(trimmed)) return new Date().toISOString();
    const parsed = new Date(trimmed);
    if (!Number.isNaN(parsed.getTime()) && parsed.getUTCFullYear() >= 1970 && parsed.getUTCFullYear() <= 2100) {
      return parsed.toISOString();
    }
    return new Date().toISOString();
  }
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    if (val.getUTCFullYear() >= 1970 && val.getUTCFullYear() <= 2100) {
      return val.toISOString();
    }
    return new Date().toISOString();
  }
  if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
    const parsed = new Date(val);
    if (!Number.isNaN(parsed.getTime()) && parsed.getUTCFullYear() >= 1970 && parsed.getUTCFullYear() <= 2100) {
      return parsed.toISOString();
    }
  }
  return new Date().toISOString();
};

/**
 * Deduplicate and normalize accounting entries into Supabase `accounting_entries` schema.
 * Shared across client and server bridges.
 */
export const normalizeAccountingEntryRows = (
  entries: any,
  resolveTenant?: ((rowTenant?: unknown) => string) | string,
  defaultRef?: { id?: string; type?: string }
): Record<string, any>[] => {
  const normalizedEntries: any[] = Array.isArray(entries)
    ? entries
    : Array.isArray(entries?.entries)
      ? entries.entries
      : entries && typeof entries === 'object'
        ? [entries]
        : [];

  const tenantResolver =
    typeof resolveTenant === 'function'
      ? resolveTenant
      : (rowTenant?: unknown) => String(resolveTenant || rowTenant || 'tenant-main');

  const seenIds = new Set<string>();
  const rows: Record<string, any>[] = [];
  const nowIso = new Date().toISOString();

  for (let idx = 0; idx < normalizedEntries.length; idx++) {
    const e = normalizedEntries[idx];
    if (!e || typeof e !== 'object') continue;

    const rawId = typeof e.id === 'string' && e.id.trim() ? e.id.trim() : `entry-${Date.now()}-${idx}`;
    const safeId = ensureValidUuid(rawId, 'entry');
    if (seenIds.has(safeId)) continue;
    seenIds.add(safeId);

    const debitAmount = toSafeFiniteNumber(e.debit);
    const creditAmount = toSafeFiniteNumber(e.credit);
    const totalAmount = Math.max(debitAmount, creditAmount);
    const title = e.accountTitle || e.accountName || (debitAmount > 0 ? 'حساب بدهکار' : 'حساب بستانکار');
    const docNum = e.documentNumber || (defaultRef?.id ? `DOC-${defaultRef.id}` : `DOC-${idx + 1}`);
    const refType =
      e.referenceType ||
      defaultRef?.type ||
      (docNum.startsWith('DOC-INV')
        ? 'INVOICE'
        : docNum.startsWith('DOC-CHK')
          ? 'CHECK'
          : docNum.startsWith('DOC-OPN')
            ? 'OPENING'
            : docNum.startsWith('DOC-PRJ')
              ? 'PROJECT'
              : docNum.startsWith('LOAN-') || docNum.startsWith('LATE-PEN-') || docNum.startsWith('LOAN-EARLY')
                ? 'LOAN'
                : 'MANUAL');
    const referenceId = e.referenceId || defaultRef?.id || null;
    const rawClientId = e.clientId ?? e.client_id ?? null;
    const safeClientId = ensureUuidOrNull(rawClientId, 'client');
    const accountCode = e.accountCode || (debitAmount > 0 ? '10101' : safeClientId ? '20101' : '40101');
    const baseMetadata =
      e.metadata && typeof e.metadata === 'object' && !Array.isArray(e.metadata) ? e.metadata : {};

    rows.push({
      id: safeId,
      tenant_id: tenantResolver(e.tenantId || e.tenant_id),
      document_number: docNum,
      date: toPostgresDate(e.date) || nowIso.split('T')[0],
      description: e.description || 'سند حسابداری هابینو',
      debit: debitAmount,
      credit: creditAmount,
      amount: totalAmount,
      debit_account: debitAmount > 0 ? title : 'سایر حساب‌ها',
      credit_account: creditAmount > 0 ? title : 'سایر حساب‌ها',
      account_code: accountCode,
      account_title: title,
      client_id: safeClientId,
      client_name: e.clientName || e.client_name || null,
      project_tag: e.projectTag || null,
      reference_id: referenceId,
      reference_type: refType,
      metadata: {
        ...baseMetadata,
        reference_id: referenceId,
        referenceId: referenceId,
        client_id: rawClientId || null,
        clientId: rawClientId || null,
        client_name: e.clientName || e.client_name || null,
        clientName: e.clientName || e.client_name || null,
        referenceType: refType,
        accountTitle: title,
        accountCode: e.accountCode,
        groupCode: e.groupCode || baseMetadata.groupCode || null,
        kolCode: e.kolCode || baseMetadata.kolCode || null,
        moeinCode: e.moeinCode || e.accountCode || baseMetadata.moeinCode || null,
        tafsiliCode: e.tafsiliCode || baseMetadata.tafsiliCode || null,
        tafsiliTitle: e.tafsiliTitle || baseMetadata.tafsiliTitle || null,
        tafsiliType: e.tafsiliType || baseMetadata.tafsiliType || null
      },
      created_at: toIsoTimestampOrNow(e.created_at ?? e.createdAt),
      updated_at: nowIso
    });
  }

  return rows;
};
