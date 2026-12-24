const INVENTORY_TOMBSTONES_KEY = 'habino_inventory_tombstones_v1';

type InventoryTombstoneMap = Record<string, Record<string, string>>;

const readTombstones = (): InventoryTombstoneMap => {
  if (typeof localStorage === 'undefined') return {};

  const raw = localStorage.getItem(INVENTORY_TOMBSTONES_KEY);
  if (!raw) return {};

  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Stored inventory tombstones have an invalid format.');
    }
    return parsed as InventoryTombstoneMap;
  } catch (error) {
    throw new Error(`خواندن نشانگرهای حذف انبار ناموفق بود: ${error instanceof Error ? error.message : String(error)}`);
  }
};

export const getPendingDeletedInventoryIds = (tenantId: string): Set<string> => {
  if (!tenantId || tenantId === 'all') return new Set();
  return new Set(Object.keys(readTombstones()[tenantId] || {}));
};

export const recordInventoryTombstones = (
  tenantId: string,
  itemIds: string[],
  deletedAt: string = new Date().toISOString()
): void => {
  if (typeof localStorage === 'undefined' || !tenantId || tenantId === 'all') return;

  const tombstones = readTombstones();
  const tenantTombstones = tombstones[tenantId] || {};
  for (const rawId of itemIds) {
    const id = String(rawId || '').trim();
    if (id) tenantTombstones[id] = deletedAt;
  }
  tombstones[tenantId] = tenantTombstones;

  try {
    localStorage.setItem(INVENTORY_TOMBSTONES_KEY, JSON.stringify(tombstones));
  } catch (error) {
    throw new Error(`ذخیره نشانگر حذف کالا ناموفق بود: ${error instanceof Error ? error.message : String(error)}`);
  }
};

export const parseInventoryMetadata = (metadata: unknown): Record<string, any> => {
  if (typeof metadata === 'string') {
    try {
      const parsed: unknown = JSON.parse(metadata);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? parsed as Record<string, any>
        : {};
    } catch (error) {
      throw new Error(`خواندن فراداده انبار ناموفق بود: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return metadata && typeof metadata === 'object' && !Array.isArray(metadata)
    ? metadata as Record<string, any>
    : {};
};

export const isInventoryTombstoneRow = (row: {
  is_deleted?: unknown;
  isDeleted?: unknown;
  metadata?: unknown;
  name?: unknown;
}): boolean => {
  const metadata = parseInventoryMetadata(row.metadata);
  return row.is_deleted === true ||
    row.isDeleted === true ||
    metadata.is_deleted === true ||
    metadata.isDeleted === true ||
    String(row.name || '').startsWith('__DELETED_');
};
