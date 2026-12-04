import type { InventoryItem } from '../types';

const PERSIAN_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
const ARABIC_DIGITS = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];

function replaceLocalizedDigitsAndSeparators(raw: string): string {
  let out = String(raw || '');
  for (let i = 0; i < 10; i++) {
    out = out.split(PERSIAN_DIGITS[i]).join(String(i));
    out = out.split(ARABIC_DIGITS[i]).join(String(i));
  }
  return out
    .replace(/\u066B/g, '.') // Arabic decimal separator ٫
    .replace(/[\u066C\u060C,\s_\u200C\u200E\u200F]/g, ''); // Thousands & formatting separators
}

/**
 * Normalizes Persian/Arabic digits and decimal separators while typing into an inventory numeric field.
 * Strips invalid characters and keeps at most a single decimal point.
 */
export function normalizeInventoryNumberDraft(raw: string): string {
  const normalized = replaceLocalizedDigitsAndSeparators(raw).replace(/[^0-9.]/g, '');
  const firstDotIndex = normalized.indexOf('.');
  if (firstDotIndex === -1) return normalized;
  const intPart = normalized.slice(0, firstDotIndex);
  const fracPart = normalized.slice(firstDotIndex + 1).replace(/\./g, '');
  return `${intPart}.${fracPart}`;
}

/**
 * Parses a localized numeric inventory input (price or quantity).
 * Returns 0 for empty/whitespace strings, a non-negative finite number for valid inputs,
 * or null for invalid inputs (e.g., multiple decimal points, negatives, or non-numeric characters).
 */
export function parseInventoryNumberInput(raw: string | number | null | undefined): number | null {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw >= 0 ? raw : null;
  }
  if (raw === null || raw === undefined) {
    return null;
  }

  const cleaned = replaceLocalizedDigitsAndSeparators(raw).trim();
  if (cleaned === '') {
    return 0;
  }

  if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(cleaned)) {
    return null;
  }

  const parsed = Number(cleaned);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

/**
 * Finds a duplicate inventory item within the active tenant by case-insensitive code or barcode.
 */
export function findInventoryDuplicate(
  items: InventoryItem[],
  candidate: { code?: string; barcode?: string },
  tenantId: string,
  excludeId?: string
): InventoryItem | undefined {
  const normalizedTenant = String(tenantId || '').trim();
  const candidateCode = String(candidate.code || '').trim().toLowerCase();
  const candidateBarcode = String(candidate.barcode || '').trim().toLowerCase();

  if (!candidateCode && !candidateBarcode) {
    return undefined;
  }

  return items.find(item => {
    if (excludeId && item.id === excludeId) return false;
    const itemTenant = item.tenantId || (normalizedTenant === 'tenant-main' ? 'tenant-main' : '');
    if (itemTenant !== normalizedTenant) return false;

    const itemCode = String(item.code || '').trim().toLowerCase();
    const itemBarcode = String(item.barcode || '').trim().toLowerCase();

    const codeMatch = Boolean(candidateCode && itemCode && candidateCode === itemCode);
    const barcodeMatch = Boolean(candidateBarcode && itemBarcode && candidateBarcode === itemBarcode);
    return codeMatch || barcodeMatch;
  });
}
