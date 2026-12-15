import { AccountingEntry, InventoryItem, InventoryTreeGroup, InventoryWarehouse, WarehouseInventoryOperation } from '../types';

export interface WarehouseOperationResult {
  warehouses: InventoryWarehouse[];
  inventory: InventoryItem[];
  accountingEntries: AccountingEntry[];
}

export interface FlattenedInventoryGroup extends InventoryTreeGroup {
  depth: number;
}

export function flattenInventoryGroupTree(groups: InventoryTreeGroup[]): FlattenedInventoryGroup[] {
  const byParent = new Map<string, InventoryTreeGroup[]>();
  const knownIds = new Set(groups.map(group => group.id));
  groups.forEach(group => {
    const parentKey = group.parentId && knownIds.has(group.parentId) ? group.parentId : '';
    byParent.set(parentKey, [...(byParent.get(parentKey) || []), group]);
  });
  byParent.forEach(children => children.sort((left, right) => left.name.localeCompare(right.name)));
  const output: FlattenedInventoryGroup[] = [];
  const visited = new Set<string>();
  const addChildren = (parentId: string, depth: number) => {
    for (const group of byParent.get(parentId) || []) {
      if (visited.has(group.id)) continue;
      visited.add(group.id);
      output.push({ ...group, depth });
      addChildren(group.id, depth + 1);
    }
  };
  addChildren('', 0);
  groups.forEach(group => {
    if (!visited.has(group.id)) {
      visited.add(group.id);
      output.push({ ...group, depth: 0 });
      addChildren(group.id, 1);
    }
  });
  return output;
}

const getQuantity = (warehouse: InventoryWarehouse, itemId: string): number => {
  const quantity = Number(warehouse.stockByItem[itemId] ?? 0);
  if (!Number.isFinite(quantity) || quantity < 0) {
    throw new Error(`موجودی کالای «${itemId}» در انبار «${warehouse.name}» معتبر نیست.`);
  }
  return quantity;
};

const entryFor = (
  operation: Extract<WarehouseInventoryOperation, { kind: 'count' }>,
  tenantId: string,
  id: string,
  accountCode: string,
  accountTitle: string,
  debit: number,
  credit: number,
  clientId: string
): AccountingEntry => ({
  id,
  tenantId,
  documentNumber: operation.documentNumber,
  date: operation.date,
  description: operation.description || 'تعدیل صورت‌جلسه انبارگردانی',
  accountCode,
  accountTitle,
  debit,
  credit,
  clientId,
  referenceId: operation.id,
  created_at: new Date().toISOString()
});

export function applyWarehouseInventoryOperation(
  current: {
    tenantId: string;
    operation: WarehouseInventoryOperation;
    warehouses: InventoryWarehouse[];
    inventory: InventoryItem[];
    accountingEntries: AccountingEntry[];
  }
): WarehouseOperationResult {
  const { tenantId, operation } = current;
  if (!tenantId || tenantId === 'all') throw new Error('مستأجر فعال برای عملیات انبار معتبر نیست.');
  if (!operation.id || !operation.itemId || !operation.counterpartyId) {
    throw new Error('شناسه عملیات، کالا و طرف‌حساب برای ثبت سند الزامی است.');
  }
  const item = current.inventory.find(row =>
    row.id === operation.itemId && (row.tenantId || tenantId) === tenantId
  );
  if (!item || item.type === 'service') throw new Error('کالای فیزیکی متعلق به مستأجر فعال یافت نشد.');
  const warehouses = current.warehouses.map(warehouse => ({
    ...warehouse,
    stockByItem: { ...warehouse.stockByItem }
  }));
  const findWarehouse = (id: string) => {
    const warehouse = warehouses.find(row => row.id === id && row.tenantId === tenantId);
    if (!warehouse) throw new Error('انبار انتخاب‌شده متعلق به مستأجر فعال نیست.');
    return warehouse;
  };
  let newEntries: AccountingEntry[] = [];

  if (operation.kind === 'count') {
    if (!Number.isFinite(operation.countedQuantity) || operation.countedQuantity < 0) {
      throw new Error('موجودی شمارش‌شده باید عدد معتبر و نامنفی باشد.');
    }
    const warehouse = findWarehouse(operation.warehouseId);
    const previousQuantity = getQuantity(warehouse, item.id);
    const delta = operation.countedQuantity - previousQuantity;
    warehouse.stockByItem[item.id] = operation.countedQuantity;

    if (Math.abs(delta) > 0.000001) {
      const cost = Number(item.buyPrice);
      if (!Number.isFinite(cost) || cost <= 0) {
        throw new Error('برای ثبت تعدیل مالی، بهای خرید معتبر کالا الزامی است.');
      }
      const amount = Math.round(Math.abs(delta * cost) * 100) / 100;
      const shortage = delta < 0;
      newEntries = [
        entryFor(
          operation,
          tenantId,
          operation.entryIds[0],
          shortage ? '50101' : '10301',
          shortage ? 'هزینه کسری انبار' : 'موجودی کالا و ملزومات مصرفی',
          amount,
          0,
          operation.counterpartyId
        ),
        entryFor(
          operation,
          tenantId,
          operation.entryIds[1],
          shortage ? '10301' : '40101',
          shortage ? 'موجودی کالا و ملزومات مصرفی' : 'درآمد اضافات انبار',
          0,
          amount,
          operation.counterpartyId
        )
      ];
    }
  } else {
    if (!Number.isFinite(operation.quantity) || operation.quantity <= 0) {
      throw new Error('مقدار انتقال باید بیشتر از صفر باشد.');
    }
    if (operation.sourceWarehouseId === operation.targetWarehouseId) {
      throw new Error('انبار مبدأ و مقصد باید متفاوت باشند.');
    }
    const source = findWarehouse(operation.sourceWarehouseId);
    const target = findWarehouse(operation.targetWarehouseId);
    const sourceQuantity = getQuantity(source, item.id);
    const targetQuantity = getQuantity(target, item.id);
    if (sourceQuantity < operation.quantity) {
      throw new Error(`موجودی انبار مبدأ کافی نیست؛ موجودی فعلی ${sourceQuantity} است.`);
    }
    source.stockByItem[item.id] = sourceQuantity - operation.quantity;
    target.stockByItem[item.id] = targetQuantity + operation.quantity;
  }

  const totalStock = warehouses
    .filter(warehouse => warehouse.tenantId === tenantId)
    .reduce((sum, warehouse) => sum + getQuantity(warehouse, item.id), 0);
  const updatedAt = new Date().toISOString();
  const inventory = current.inventory.map(row => row.id === item.id
    ? {
        ...row,
        stock: totalStock,
        updatedAt,
        metadata: { ...(row.metadata || {}), stockUpdatedAt: updatedAt }
      }
    : row
  );
  const allEntries = [...current.accountingEntries, ...newEntries];
  if (newEntries.length > 0) {
    const debit = newEntries.reduce((sum, entry) => sum + entry.debit, 0);
    const credit = newEntries.reduce((sum, entry) => sum + entry.credit, 0);
    if (Math.abs(debit - credit) > 0.01) throw new Error('سند تعدیل انبار تراز نیست.');
  }
  return { warehouses, inventory, accountingEntries: allEntries };
}

export function createDefaultWarehouse(
  tenantId: string,
  inventory: InventoryItem[],
  id = crypto.randomUUID()
): InventoryWarehouse {
  return {
    id,
    tenantId,
    name: 'انبار اصلی',
    isDefault: true,
    stockByItem: Object.fromEntries(
      inventory
        .filter(item => item.type !== 'service' && (item.tenantId || tenantId) === tenantId)
        .map(item => [item.id, Math.max(0, Number(item.stock) || 0)])
    )
  };
}
