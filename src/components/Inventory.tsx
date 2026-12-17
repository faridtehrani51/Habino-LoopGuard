import React, { useState, useMemo, useRef, useEffect } from 'react';
import { useAccounting } from '../lib/store';
import { ModalPortal } from './common/ModalPortal';
import { InventoryItem, InventoryOpeningSource, InventoryTreeGroup, InventoryWarehouse, WarehouseInventoryOperation } from '../types';
import { formatCurrency, toPersianDigits } from '../lib/currencyUtils';
import { normalizeInventoryNumberDraft, parseInventoryNumberInput } from '../lib/inventoryInputUtils';
import { normalizeClientName } from '../lib/clientLifecycle';
import {
  generateNextTafsiliCode,
  getUnifiedFloatingTafsiliList,
  saveFloatingTafsili
} from '../lib/floatingTafsiliEngine';
import {
  Plus,
  Trash2,
  Package,
  Wrench,
  Search,
  Edit2,
  AlertTriangle,
  Layers,
  Sparkles,
  Check,
  ScanLine,
  X,
  PackagePlus,
  Camera,
  RefreshCw,
  Cloud,
  UserPlus,
  ClipboardList,
  ArrowLeftRight,
  FolderTree
} from 'lucide-react';
import { BarcodeScannerStudio } from './BarcodeScannerStudio';
import { StockInBarcodeModal } from './StockInBarcodeModal';
import { BarcodeCameraScannerModal } from './BarcodeCameraScannerModal';
import { offlineOutbox } from '../lib/offlineOutboxQueue';
import { FieldHelpTooltip } from './common/FieldHelpTooltip';
import { isValidUuid } from '../lib/accountingEntryNormalization';
import { HabinoAccountingKernel } from '../lib/accountingKernel';
import { createDefaultWarehouse, flattenInventoryGroupTree } from '../lib/warehouseInventory';
import { getSupabaseClient, getSupabaseConfig } from '../lib/supabase';

export const Inventory: React.FC = () => {
  const {
    inventory,
    clients,
    bankAccounts,
    accountingEntries,
    settings,
    addInventoryItem,
    updateInventoryItem,
    deleteInventoryItem,
    syncFromSupabase,
    pushToSupabase,
    isSupabaseLive,
    activeTenantId,
    currentUser,
    hasPermission,
    canMutateData,
    postWarehouseInventoryOperation
  } = useAccounting();
  const isOpeningPeriod = settings.openingPeriodStatus !== 'completed';
  const tenantId = activeTenantId && activeTenantId !== 'all'
    ? activeTenantId
    : currentUser?.tenantId && currentUser.tenantId !== 'all'
      ? currentUser.tenantId
      : 'tenant-main';
  const [warehouses, setWarehouses] = useState<InventoryWarehouse[]>(() => {
    try {
      const saved = localStorage.getItem(`habino_warehouses_${tenantId}`);
      return saved ? JSON.parse(saved) as InventoryWarehouse[] : [];
    } catch (error) {
      console.warn('[Inventory] Could not read local warehouse list:', error);
      return [];
    }
  });
  const [warehouseGroups, setWarehouseGroups] = useState<InventoryTreeGroup[]>([]);
  const [inventoryGroups, setInventoryGroups] = useState<InventoryTreeGroup[]>([]);
  const [selectedWarehouseId, setSelectedWarehouseId] = useState('');
  const [inventoryGroupId, setInventoryGroupId] = useState('');
  const [showWarehouseModal, setShowWarehouseModal] = useState(false);
  const [showGroupModal, setShowGroupModal] = useState(false);
  const [showCountModal, setShowCountModal] = useState(false);
  const [showTransferModal, setShowTransferModal] = useState(false);
  const [warehouseName, setWarehouseName] = useState('');
  const [warehouseGroupId, setWarehouseGroupId] = useState('');
  const [newGroupKind, setNewGroupKind] = useState<'warehouse' | 'inventory'>('inventory');
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupParentId, setNewGroupParentId] = useState('');
  const [inventoryGroupFilter, setInventoryGroupFilter] = useState('');
  const [countItemId, setCountItemId] = useState('');
  const [countWarehouseId, setCountWarehouseId] = useState('');
  const [countQuantity, setCountQuantity] = useState('');
  const [countCounterpartyId, setCountCounterpartyId] = useState('');
  const [transferItemId, setTransferItemId] = useState('');
  const [transferSourceId, setTransferSourceId] = useState('');
  const [transferTargetId, setTransferTargetId] = useState('');
  const [transferQuantity, setTransferQuantity] = useState('');
  const [transferCounterpartyId, setTransferCounterpartyId] = useState('');
  const [isPostingWarehouseOperation, setIsPostingWarehouseOperation] = useState(false);
  const [warehouseOperationError, setWarehouseOperationError] = useState('');
  const [warehouseOperationFeedback, setWarehouseOperationFeedback] = useState('');
  const flatWarehouseGroups = useMemo(() => flattenInventoryGroupTree(warehouseGroups), [warehouseGroups]);
  const flatInventoryGroups = useMemo(() => flattenInventoryGroupTree(inventoryGroups), [inventoryGroups]);
  const canManageWarehouse = hasPermission('inventory:manage_stock') && canMutateData('create').allowed;
  const canManageInventoryItems = hasPermission('inventory:manage_stock') && canMutateData('create').allowed;
  const canViewInventoryPrices = hasPermission('accounting:view_reports') || hasPermission('accounting:view_profit');
  const canApproveInventoryCount = canMutateData('create').allowed &&
    ['tenant_owner', 'tenant_accountant'].includes(currentUser?.role || '');

  useEffect(() => {
    let active = true;
    const saveLocal = (
      nextWarehouses: InventoryWarehouse[],
      nextWarehouseGroups: InventoryTreeGroup[],
      nextInventoryGroups: InventoryTreeGroup[]
    ) => {
      if (!active) return;
      setWarehouses(nextWarehouses);
      setWarehouseGroups(nextWarehouseGroups);
      setInventoryGroups(nextInventoryGroups);
      if (nextWarehouses.length) setSelectedWarehouseId(current => nextWarehouses.some(item => item.id === current) ? current : nextWarehouses[0].id);
      localStorage.setItem(`habino_warehouses_${tenantId}`, JSON.stringify(nextWarehouses));
      localStorage.setItem(`habino_warehouse_groups_${tenantId}`, JSON.stringify(nextWarehouseGroups));
      localStorage.setItem(`habino_inventory_groups_${tenantId}`, JSON.stringify(nextInventoryGroups));
    };
    const loadStructure = async () => {
      let localWarehouses: InventoryWarehouse[] = [];
      let localWarehouseGroups: InventoryTreeGroup[] = [];
      let localInventoryGroups: InventoryTreeGroup[] = [];
      try {
        localWarehouses = JSON.parse(localStorage.getItem(`habino_warehouses_${tenantId}`) || '[]');
        localWarehouseGroups = JSON.parse(localStorage.getItem(`habino_warehouse_groups_${tenantId}`) || '[]');
        localInventoryGroups = JSON.parse(localStorage.getItem(`habino_inventory_groups_${tenantId}`) || '[]');
      } catch (error) {
        console.warn('[Inventory] Local warehouse hierarchy is invalid:', error);
      }

      const configured = getSupabaseConfig().isConfigured && isValidUuid(tenantId);
      if (configured) {
        const client = getSupabaseClient();
        const [warehouseResult, warehouseGroupResult, inventoryGroupResult] = await Promise.all([
          client.from('warehouses').select('id, tenant_id, name, is_default, group_id, stock_by_item').eq('tenant_id', tenantId),
          client.from('warehouse_groups').select('id, tenant_id, name, parent_id').eq('tenant_id', tenantId),
          client.from('inventory_groups').select('id, tenant_id, name, parent_id').eq('tenant_id', tenantId)
        ]);
        if (!active) return;
        if (warehouseResult.error || warehouseGroupResult.error || inventoryGroupResult.error) {
          setSyncStatusMsg({
            text: `خواندن ساختار چندانباره از ابر کامل نشد؛ مایگریشن ساختار انبار را بررسی کنید. ${warehouseResult.error?.message || warehouseGroupResult.error?.message || inventoryGroupResult.error?.message || ''}`,
            isError: true
          });
        } else {
          const remoteWarehouses: InventoryWarehouse[] = (warehouseResult.data || []).map(row => ({
            id: row.id,
            tenantId: row.tenant_id,
            name: row.name,
            isDefault: row.is_default,
            groupId: row.group_id || undefined,
            stockByItem: row.stock_by_item && typeof row.stock_by_item === 'object' ? row.stock_by_item : {}
          }));
          const remoteWarehouseGroups: InventoryTreeGroup[] = (warehouseGroupResult.data || []).map(row => ({
            id: row.id, tenantId: row.tenant_id, name: row.name, parentId: row.parent_id || undefined
          }));
          const remoteInventoryGroups: InventoryTreeGroup[] = (inventoryGroupResult.data || []).map(row => ({
            id: row.id, tenantId: row.tenant_id, name: row.name, parentId: row.parent_id || undefined
          }));
          if (remoteWarehouses.length || remoteWarehouseGroups.length || remoteInventoryGroups.length) {
            const resolvedWarehouses = remoteWarehouses.length
              ? remoteWarehouses
              : localWarehouses.length
                ? localWarehouses
                : [createDefaultWarehouse(tenantId, inventory)];
            saveLocal(resolvedWarehouses, remoteWarehouseGroups, remoteInventoryGroups);
            if (!remoteWarehouses.length) {
              resolvedWarehouses.forEach(warehouse => offlineOutbox.enqueue('warehouse', warehouse, tenantId));
            }
            return;
          }
        }
      }

      if (!active) return;
      const fallbackWarehouse = localWarehouses.length
        ? localWarehouses
        : [createDefaultWarehouse(tenantId, inventory)];
      saveLocal(fallbackWarehouse, localWarehouseGroups, localInventoryGroups);
      if (configured) {
        fallbackWarehouse.forEach(warehouse => offlineOutbox.enqueue('warehouse', warehouse, tenantId));
        localWarehouseGroups.forEach(group => offlineOutbox.enqueue('inventoryStructure', { kind: 'warehouse', group }, tenantId));
        localInventoryGroups.forEach(group => offlineOutbox.enqueue('inventoryStructure', { kind: 'inventory', group }, tenantId));
      }
    };
    void loadStructure();
    const handleWarehousesUpdated = (event: Event) => {
      const detail = (event as CustomEvent<{ tenantId?: string }>).detail;
      if (detail?.tenantId && detail.tenantId !== tenantId) return;
      try {
        const saved = localStorage.getItem(`habino_warehouses_${tenantId}`);
        if (!saved) return;
        const parsed = JSON.parse(saved) as InventoryWarehouse[];
        if (Array.isArray(parsed) && active) {
          setWarehouses(parsed);
        }
      } catch {
        // Ignore invalid local storage JSON
      }
    };
    window.addEventListener('habino_warehouses_updated', handleWarehousesUpdated);
    return () => {
      active = false;
      window.removeEventListener('habino_warehouses_updated', handleWarehousesUpdated);
    };
  }, [tenantId]);

  const [showModal, setShowModal] = useState(false);
  const [showScannerModal, setShowScannerModal] = useState(false);
  const [showStockInModal, setShowStockInModal] = useState(false);
  const [showCameraBarcodeModal, setShowCameraBarcodeModal] = useState(false);
  const [editingItem, setEditingItem] = useState<InventoryItem | null>(null);
  const [itemToDelete, setItemToDelete] = useState<InventoryItem | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [isDeletingItem, setIsDeletingItem] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSavingItem, setIsSavingItem] = useState(false);
  const submitLockRef = useRef(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'service' | 'good'>('all');
  const [syncingCloud, setSyncingCloud] = useState(false);
  const [syncStatusMsg, setSyncStatusMsg] = useState<{ text: string; isError: boolean } | null>(null);

  const handleSyncCloud = async () => {
    setSyncingCloud(true);
    setSyncStatusMsg(null);
    try {
      const tenantId = activeTenantId && activeTenantId !== 'all'
        ? activeTenantId
        : currentUser?.tenantId && currentUser.tenantId !== 'all'
          ? currentUser.tenantId
          : 'tenant-main';
      const queueResult = await offlineOutbox.flushQueue({
        retryFailed: true,
        tenantId,
        types: ['inventory']
      });
      const res = await syncFromSupabase();
      const remainingInventory = offlineOutbox.getPendingItems().filter(item =>
        item.type === 'inventory' && item.tenantId === tenantId
      );
      const cloudInventoryCount = res.counts?.inventory;
      if (res.success && typeof cloudInventoryCount === 'number' && remainingInventory.length === 0) {
        setSyncStatusMsg({
          text: `دریافت از ابر: ${toPersianDigits(cloudInventoryCount)} قلم. ${toPersianDigits(queueResult.synced)} تغییر معلق نیز ارسال شد.`,
          isError: false
        });
      } else if (res.success && typeof cloudInventoryCount === 'number') {
        const firstError = remainingInventory.find(item => item.errorMessage)?.errorMessage;
        setSyncStatusMsg({
          text: `دریافت از ابر: ${toPersianDigits(cloudInventoryCount)} قلم؛ ${toPersianDigits(remainingInventory.length)} تغییر انبار در صف باقی مانده است.${firstError ? ` ${firstError}` : ''}`,
          isError: true
        });
      } else {
        const firstQueueError = remainingInventory.find(item => item.errorMessage)?.errorMessage;
        const queueWarning = remainingInventory.length > 0
          ? ` صف انبار: ${toPersianDigits(remainingInventory.length)} تغییر باقی مانده است.${firstQueueError ? ` ${firstQueueError}` : ''}`
          : '';
        setSyncStatusMsg({ text: `${res.message || 'دریافت از ابر تایید نشد.'}${queueWarning}`, isError: true });
      }
    } catch (e: any) {
      setSyncStatusMsg({ text: e.message || 'خطا در اتصال به سوپابیس', isError: true });
    } finally {
      setSyncingCloud(false);
      setTimeout(() => setSyncStatusMsg(null), 5000);
    }
  };

  const confirmDeleteItem = async () => {
    if (!itemToDelete) return;
    setIsDeletingItem(true);
    setDeleteError(null);
    try {
      await deleteInventoryItem(itemToDelete.id);
      setItemToDelete(null);
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : String(error));
    } finally {
      setIsDeletingItem(false);
    }
  };

  const handlePushCloud = async () => {
    setSyncingCloud(true);
    setSyncStatusMsg(null);
    try {
      const res = await pushToSupabase();
      if (res.success) {
        setSyncStatusMsg({
          text: `ارسال انبار به سوپابیس تایید شد (${toPersianDigits(res.upserted?.inventory || 0)} قلم).`,
          isError: false
        });
      } else {
        setSyncStatusMsg({ text: res.message || 'خطا در ارسال اطلاعات', isError: true });
      }
    } catch (e: any) {
      setSyncStatusMsg({ text: e.message || 'خطا در ارسال اطلاعات به سوپابیس', isError: true });
    } finally {
      setSyncingCloud(false);
      setTimeout(() => setSyncStatusMsg(null), 5000);
    }
  };

  const handleOpenCameraBarcodeScanner = async () => {
    try {
      if (!window.isSecureContext) {
        throw new Error('برای استفاده از دوربین، برنامه را با HTTPS یا از طریق localhost باز کنید.');
      }
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('این مرورگر یا محیط فعلی از دسترسی به دوربین پشتیبانی نمی‌کند.');
      }

      const permissionStream = await navigator.mediaDevices.getUserMedia({ video: true });
      permissionStream.getTracks().forEach(track => track.stop());
      setShowCameraBarcodeModal(true);
    } catch (error) {
      const cameraError = error as { name?: string; message?: string };
      const message = cameraError.name === 'NotAllowedError' || cameraError.name === 'PermissionDeniedError'
        ? 'مجوز دوربین رد یا مسدود شده است. از آیکون قفل کنار نشانی سایت، مجوز Camera را روی Allow بگذارید و دسترسی دوربین را در تنظیمات حریم خصوصی ویندوز نیز فعال کنید.'
        : cameraError.message || 'درخواست دسترسی به دوربین ناموفق بود.';
      setSyncStatusMsg({ text: message, isError: true });
      setTimeout(() => setSyncStatusMsg(null), 7000);
    }
  };

  // Form states
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [barcode, setBarcode] = useState('');
  const [unit, setUnit] = useState('ساعت');
  const [buyPrice, setBuyPrice] = useState('0');
  const [openingPriceMode, setOpeningPriceMode] = useState<'unit' | 'total'>('unit');
  const [sellPrice, setSellPrice] = useState('0');
  const [partnerPrice, setPartnerPrice] = useState('');
  const [wholesalePrice, setWholesalePrice] = useState('');
  const [stock, setStock] = useState('0');
  const [type, setType] = useState<'service' | 'good'>('service');
  const [openingSourceMode, setOpeningSourceMode] = useState<InventoryOpeningSource['mode']>('opening_balance');
  const [selectedPartnerCode, setSelectedPartnerCode] = useState('');
  const [newPartnerName, setNewPartnerName] = useState('');
  const [partnerRefresh, setPartnerRefresh] = useState(0);
  const [partnerError, setPartnerError] = useState<string | null>(null);
  const [partnerSuccess, setPartnerSuccess] = useState<string | null>(null);
  const newPartnerInputRef = useRef<HTMLInputElement>(null);

  const tenantPartners = useMemo(() => (
    getUnifiedFloatingTafsiliList(clients, tenantId, bankAccounts)
      .filter(partner => partner.type === 'partner' && partner.isActive !== false && partner.tenantId === tenantId)
  ), [clients, bankAccounts, tenantId, partnerRefresh]);

  const handleQuickAddPartner = () => {
    const title = newPartnerName.trim();
    setPartnerError(null);
    setPartnerSuccess(null);
    if (!title) {
      setPartnerError('ابتدا نام شریک یا مالک را وارد کنید.');
      newPartnerInputRef.current?.focus();
      return;
    }

    const normalizedTitle = normalizeClientName(title);
    const existingPartner = tenantPartners.find(partner =>
      normalizeClientName(partner.title) === normalizedTitle
    );
    if (existingPartner) {
      setSelectedPartnerCode(existingPartner.code);
      setNewPartnerName('');
      setPartnerSuccess(`شریک «${existingPartner.title}» انتخاب شد.`);
      return;
    }

    const usedCodes = new Set(
      getUnifiedFloatingTafsiliList(clients, tenantId, bankAccounts).map(account => account.code)
    );
    const generatedCode = generateNextTafsiliCode('partner', tenantId);
    let nextCode = Number(generatedCode);
    if (!Number.isSafeInteger(nextCode) || nextCode < 0) {
      setPartnerError('تولید کد تفصیلی معتبر برای این مستأجر ناموفق بود.');
      return;
    }
    while (usedCodes.has(String(nextCode))) nextCode += 1;

    const result = saveFloatingTafsili({
      code: String(nextCode),
      title,
      type: 'partner',
      tenantId,
      isActive: true
    });
    if (!result.success || !result.account) {
      setPartnerError(result.message || 'افزودن شریک ناموفق بود.');
      return;
    }
    setPartnerRefresh(value => value + 1);
    setSelectedPartnerCode(result.account.code);
    setNewPartnerName('');
    setPartnerSuccess(`شریک «${result.account.title}» اضافه و انتخاب شد.`);
  };

  // Filtered inventory list
  const filteredInventory = useMemo(() => {
    return inventory.filter(item => {
      if (typeFilter !== 'all' && item.type !== typeFilter) return false;
      if (inventoryGroupFilter) {
        let group = inventoryGroups.find(candidate => candidate.id === item.inventoryGroupId);
        const visited = new Set<string>();
        let isInSelectedBranch = false;
        while (group && !visited.has(group.id)) {
          if (group.id === inventoryGroupFilter) {
            isInSelectedBranch = true;
            break;
          }
          visited.add(group.id);
          group = inventoryGroups.find(candidate => candidate.id === group?.parentId);
        }
        if (!isInSelectedBranch) return false;
      }

      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const nameMatch = (item.name || '').toLowerCase().includes(q);
        const codeMatch = (item.code || '').toLowerCase().includes(q);
        const barcodeMatch = (item.barcode || '').toLowerCase().includes(q);
        const unitMatch = (item.unit || '').toLowerCase().includes(q);
        if (!nameMatch && !codeMatch && !barcodeMatch && !unitMatch) return false;
      }

      return true;
    });
  }, [inventory, typeFilter, searchQuery, inventoryGroupFilter, inventoryGroups]);

  // Inventory KPI statistics
  const stats = useMemo(() => {
    const totalServices = inventory.filter(i => i.type === 'service').length;
    const totalGoods = inventory.filter(i => i.type === 'good').length;
    const totalGoodsValue = inventory
      .filter(i => i.type === 'good')
      .reduce((sum, item) => sum + (item.stock * item.buyPrice), 0);

    return { totalServices, totalGoods, totalGoodsValue };
  }, [inventory]);

  const parsedStockPreview = parseInventoryNumberInput(stock) ?? 0;
  const parsedBuyPricePreview = parseInventoryNumberInput(buyPrice) ?? 0;
  const unitBuyPricePreview = openingPriceMode === 'total' && parsedStockPreview > 0
    ? parsedBuyPricePreview / parsedStockPreview
    : parsedBuyPricePreview;
  const totalOpeningValuePreview = openingPriceMode === 'total'
    ? parsedBuyPricePreview
    : parsedStockPreview * unitBuyPricePreview;

  const openCreateModal = () => {
    if (!canManageInventoryItems) return;
    setEditingItem(null);
    setName('');
    setCode(`SKU-${Date.now().toString().slice(-4)}`);
    setBarcode('');
    setUnit('عدد');
    setBuyPrice('0');
    setOpeningPriceMode('unit');
    setSellPrice('0');
    setPartnerPrice('');
    setWholesalePrice('');
    setStock('0');
    setType('good');
    setInventoryGroupId('');
    setOpeningSourceMode('opening_balance');
    setSelectedPartnerCode(tenantPartners[0]?.code || '');
    setNewPartnerName('');
    setPartnerError(null);
    setPartnerSuccess(null);
    setFormError(null);
    setShowModal(true);
  };

  const openEditModal = (item: InventoryItem) => {
    if (!canManageInventoryItems) return;
    setEditingItem(item);
    setName(item.name);
    setCode(item.code);
    setBarcode(item.barcode || '');
    setUnit(item.unit);
    setBuyPrice(String(item.buyPrice ?? 0));
    setOpeningPriceMode('unit');
    setSellPrice(String(item.sellPrice ?? 0));
    setPartnerPrice(item.partnerPrice === undefined ? '' : String(item.partnerPrice));
    setWholesalePrice(item.wholesalePrice === undefined ? '' : String(item.wholesalePrice));
    setStock(String(item.stock ?? 0));
    setType(item.type);
    setInventoryGroupId(item.inventoryGroupId || '');
    const openingDocNumber = `DOC-OPN-INV-${item.id.substring(0, 8).toUpperCase()}`;
    const openingCreditEntry = accountingEntries.find(entry =>
      entry.documentNumber === openingDocNumber &&
      entry.referenceId === item.id &&
      (Number(entry.credit) || 0) > 0
    );
    if (openingCreditEntry?.accountCode === '30101') {
      setOpeningSourceMode('partner_capital');
      setSelectedPartnerCode(openingCreditEntry.tafsiliCode || tenantPartners[0]?.code || '');
    } else if (openingCreditEntry?.accountCode === '30102') {
      setOpeningSourceMode('partner_current');
      setSelectedPartnerCode(openingCreditEntry.tafsiliCode || tenantPartners[0]?.code || '');
    } else {
      setOpeningSourceMode('opening_balance');
      setSelectedPartnerCode(tenantPartners[0]?.code || '');
    }
    setNewPartnerName('');
    setPartnerError(null);
    setPartnerSuccess(null);
    setFormError(null);
    setShowModal(true);
  };

  const closeItemModal = () => {
    setShowModal(false);
    setEditingItem(null);
    setFormError(null);
    setPartnerError(null);
    setPartnerSuccess(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageInventoryItems) {
      setFormError('برای تعریف یا ویرایش کالا، مجوز مدیریت انبار لازم است.');
      return;
    }
    if (submitLockRef.current) return;
    const parsedBuyPrice = parseInventoryNumberInput(buyPrice);
    const parsedSellPrice = parseInventoryNumberInput(sellPrice);
    const parsedPartnerPrice = partnerPrice.trim() ? parseInventoryNumberInput(partnerPrice) : undefined;
    const parsedWholesalePrice = wholesalePrice.trim() ? parseInventoryNumberInput(wholesalePrice) : undefined;
    const parsedStock = isOpeningPeriod && type === 'good'
      ? parseInventoryNumberInput(stock)
      : 0;
    if (!name.trim()) {
      setFormError('عنوان خدمت یا کالا را وارد کنید.');
      return;
    }
    if (
      parsedBuyPrice === null ||
      parsedSellPrice === null ||
      parsedStock === null ||
      (partnerPrice.trim() && (parsedPartnerPrice === null || parsedPartnerPrice === undefined)) ||
      (wholesalePrice.trim() && (parsedWholesalePrice === null || parsedWholesalePrice === undefined))
    ) {
      setFormError('قیمت و موجودی باید عدد معتبر و نامنفی باشند.');
      return;
    }
    if (
      type === 'good' &&
      isOpeningPeriod &&
      openingPriceMode === 'total' &&
      parsedBuyPrice > 0 &&
      parsedStock <= 0
    ) {
      setFormError('برای محاسبه بهای هر واحد، تعداد موجودی اول دوره باید بیشتر از صفر باشد.');
      return;
    }

    const unitBuyPrice = type === 'good' && isOpeningPeriod &&
      openingPriceMode === 'total' && parsedStock > 0
      ? parsedBuyPrice / parsedStock
      : parsedBuyPrice;
    const totalOpeningValue = type === 'good' && isOpeningPeriod
      ? openingPriceMode === 'total'
        ? parsedBuyPrice
        : parsedStock * unitBuyPrice
      : 0;
    let openingSource: InventoryOpeningSource | undefined;
    if (type === 'good' && isOpeningPeriod && parsedStock > 0 && totalOpeningValue > 0) {
      if (openingSourceMode === 'partner_capital' || openingSourceMode === 'partner_current') {
        const partner = tenantPartners.find(item => item.code === selectedPartnerCode);
        if (!partner) {
          setFormError('لطفاً شریک یا مالک مربوطه را انتخاب کنید یا شریک جدید بیفزایید.');
          return;
        }
        openingSource = {
          mode: openingSourceMode,
          partnerTafsiliCode: partner.code,
          partnerTafsiliTitle: partner.title
        };
      } else {
        openingSource = { mode: 'opening_balance' };
      }
    }

    submitLockRef.current = true;
    setIsSavingItem(true);
    setFormError(null);
    try {
      if (editingItem) {
        await updateInventoryItem(editingItem.id, {
          name,
          code,
          barcode: barcode.trim() || undefined,
          unit,
          buyPrice: unitBuyPrice,
          sellPrice: parsedSellPrice,
          partnerPrice: parsedPartnerPrice,
          wholesalePrice: parsedWholesalePrice,
          inventoryGroupId: inventoryGroupId || undefined,
          ...(isOpeningPeriod ? { stock: parsedStock } : {}),
          type
        }, openingSource);
      } else {
        await addInventoryItem({
          name,
          code: code || `SKU-${Date.now().toString().slice(-4)}`,
          barcode: barcode.trim() || undefined,
          unit,
          buyPrice: unitBuyPrice,
          sellPrice: parsedSellPrice,
          partnerPrice: parsedPartnerPrice,
          wholesalePrice: parsedWholesalePrice,
          inventoryGroupId: inventoryGroupId || undefined,
          stock: isOpeningPeriod ? parsedStock : 0,
          type
        }, openingSource);
      }
      closeItemModal();
    } catch (error) {
      setFormError(error instanceof Error ? error.message : String(error));
    } finally {
      submitLockRef.current = false;
      setIsSavingItem(false);
    }
  };

  const flushWarehouseQueue = async () => {
    if (!getSupabaseConfig().isConfigured || !isValidUuid(tenantId)) return;
    const result = await offlineOutbox.flushQueue({
      tenantId,
      types: ['inventoryStructure', 'warehouse', 'warehouseOperation']
    });
    if (result.failed > 0) {
      setWarehouseOperationFeedback('عملیات محلی ثبت شد؛ بخشی از تغییرات برای ارسال مجدد در صف باقی مانده است.');
    }
  };

  const createGroup = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!canManageWarehouse) {
      setWarehouseOperationError('برای ساخت گروه انبار یا کالا، مجوز مدیریت انبار لازم است.');
      return;
    }
    const groupName = newGroupName.trim();
    if (!groupName) {
      setWarehouseOperationError('نام گروه را وارد کنید.');
      return;
    }
    const existing = newGroupKind === 'warehouse' ? warehouseGroups : inventoryGroups;
    if (existing.some(group =>
      group.tenantId === tenantId &&
      group.parentId === (newGroupParentId || undefined) &&
      group.name.trim().toLocaleLowerCase() === groupName.toLocaleLowerCase()
    )) {
      setWarehouseOperationError('گروهی با همین نام در این سطح از درخت وجود دارد.');
      return;
    }
    const group: InventoryTreeGroup = {
      id: HabinoAccountingKernel.generateUUID(),
      tenantId,
      name: groupName,
      parentId: newGroupParentId || undefined
    };
    const nextGroups = [...existing, group];
    if (newGroupKind === 'warehouse') {
      setWarehouseGroups(nextGroups);
      localStorage.setItem(`habino_warehouse_groups_${tenantId}`, JSON.stringify(nextGroups));
    } else {
      setInventoryGroups(nextGroups);
      localStorage.setItem(`habino_inventory_groups_${tenantId}`, JSON.stringify(nextGroups));
    }
    if (getSupabaseConfig().isConfigured && isValidUuid(tenantId)) {
      offlineOutbox.enqueue('inventoryStructure', { kind: newGroupKind, group }, tenantId);
      void flushWarehouseQueue();
    }
    setNewGroupName('');
    setNewGroupParentId('');
    setWarehouseOperationError('');
    setShowGroupModal(false);
  };

  const createWarehouse = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!canManageWarehouse) {
      setWarehouseOperationError('برای ساخت انبار، مجوز مدیریت انبار لازم است.');
      return;
    }
    const nameValue = warehouseName.trim();
    if (!nameValue || warehouses.some(warehouse =>
      warehouse.tenantId === tenantId && warehouse.name.trim().toLocaleLowerCase() === nameValue.toLocaleLowerCase()
    )) {
      setWarehouseOperationError(nameValue ? 'نام انبار تکراری است.' : 'نام انبار را وارد کنید.');
      return;
    }
    const warehouse: InventoryWarehouse = {
      id: HabinoAccountingKernel.generateUUID(),
      tenantId,
      name: nameValue,
      isDefault: warehouses.length === 0,
      groupId: warehouseGroupId || undefined,
      stockByItem: {}
    };
    const nextWarehouses = [...warehouses, warehouse];
    setWarehouses(nextWarehouses);
    setSelectedWarehouseId(warehouse.id);
    localStorage.setItem(`habino_warehouses_${tenantId}`, JSON.stringify(nextWarehouses));
    if (getSupabaseConfig().isConfigured && isValidUuid(tenantId)) {
      offlineOutbox.enqueue('warehouse', warehouse, tenantId);
      void flushWarehouseQueue();
    }
    setWarehouseName('');
    setWarehouseGroupId('');
    setWarehouseOperationError('');
    setShowWarehouseModal(false);
  };

  const submitStockCount = async (event: React.FormEvent) => {
    event.preventDefault();
    const counted = parseInventoryNumberInput(countQuantity);
    if (counted === null || counted < 0 || !countItemId || !countWarehouseId || !countCounterpartyId) {
      setWarehouseOperationError('کالا، انبار، موجودی شمارش‌شده و طرف‌حساب را کامل انتخاب کنید.');
      return;
    }
    const id = HabinoAccountingKernel.generateUUID();
    const operation: WarehouseInventoryOperation = {
      id,
      kind: 'count',
      itemId: countItemId,
      warehouseId: countWarehouseId,
      countedQuantity: counted,
      counterpartyId: countCounterpartyId,
      date: new Date().toISOString().slice(0, 10),
      description: 'تعدیل بر اساس صورت‌جلسه انبارگردانی',
      entryIds: [HabinoAccountingKernel.generateUUID(), HabinoAccountingKernel.generateUUID()],
      documentNumber: `DOC-WHC-${id.slice(0, 8).toUpperCase()}`
    };
    setIsPostingWarehouseOperation(true);
    setWarehouseOperationError('');
    setWarehouseOperationFeedback('');
    try {
      const result = await postWarehouseInventoryOperation(operation, warehouses);
      setWarehouses(result.warehouses);
      setSelectedWarehouseId(countWarehouseId);
      setWarehouseOperationFeedback(getSupabaseConfig().isConfigured && isValidUuid(tenantId)
        ? 'صورت‌جلسه محلی و سند تعدیل دوبل ثبت شد؛ عملیات برای همگام‌سازی ابری در صف قرار گرفت.'
        : 'صورت‌جلسه محلی و سند تعدیل دوبل ثبت شد؛ نشست ابری با شناسه UUID مستأجر برای همگام‌سازی در دسترس نیست.');
      setShowCountModal(false);
      void flushWarehouseQueue();
    } catch (error) {
      setWarehouseOperationError(error instanceof Error ? error.message : String(error));
    } finally {
      setIsPostingWarehouseOperation(false);
    }
  };

  const submitWarehouseTransfer = async (event: React.FormEvent) => {
    event.preventDefault();
    const quantity = parseInventoryNumberInput(transferQuantity);
    if (
      quantity === null || quantity <= 0 ||
      !transferItemId || !transferSourceId || !transferTargetId ||
      !transferCounterpartyId
    ) {
      setWarehouseOperationError('کالا، انبار مبدأ و مقصد، مقدار و طرف‌حساب را کامل انتخاب کنید.');
      return;
    }
    const id = HabinoAccountingKernel.generateUUID();
    const operation: WarehouseInventoryOperation = {
      id,
      kind: 'transfer',
      itemId: transferItemId,
      sourceWarehouseId: transferSourceId,
      targetWarehouseId: transferTargetId,
      quantity,
      counterpartyId: transferCounterpartyId,
      date: new Date().toISOString().slice(0, 10),
      description: 'حواله انتقال داخلی بین انبارها',
      documentNumber: `DOC-WHT-${id.slice(0, 8).toUpperCase()}`
    };
    setIsPostingWarehouseOperation(true);
    setWarehouseOperationError('');
    setWarehouseOperationFeedback('');
    try {
      const result = await postWarehouseInventoryOperation(operation, warehouses);
      setWarehouses(result.warehouses);
      setSelectedWarehouseId(transferTargetId);
      setWarehouseOperationFeedback(getSupabaseConfig().isConfigured && isValidUuid(tenantId)
        ? 'انتقال محلی ثبت شد و برای همگام‌سازی ابری در صف قرار گرفت.'
        : 'انتقال محلی ثبت شد؛ نشست ابری با شناسه UUID مستأجر برای همگام‌سازی در دسترس نیست.');
      setShowTransferModal(false);
      void flushWarehouseQueue();
    } catch (error) {
      setWarehouseOperationError(error instanceof Error ? error.message : String(error));
    } finally {
      setIsPostingWarehouseOperation(false);
    }
  };

  const getInventoryGroupPath = (groupId?: string) => {
    const path: string[] = [];
    const visited = new Set<string>();
    let current = inventoryGroups.find(group => group.id === groupId);
    while (current && !visited.has(current.id)) {
      visited.add(current.id);
      path.unshift(current.name);
      current = inventoryGroups.find(group => group.id === current?.parentId);
    }
    return path.join(' / ');
  };
  const getWarehouseGroupPath = (groupId?: string) => {
    const path: string[] = [];
    const visited = new Set<string>();
    let current = warehouseGroups.find(group => group.id === groupId);
    while (current && !visited.has(current.id)) {
      visited.add(current.id);
      path.unshift(current.name);
      current = warehouseGroups.find(group => group.id === current?.parentId);
    }
    return path.join(' / ');
  };
  const activeWarehouse = warehouses.find(warehouse => warehouse.id === selectedWarehouseId);
  const getWarehouseStock = (item: InventoryItem) => {
    if (item.type === 'service') return 0;
    const savedQuantity = activeWarehouse?.stockByItem[item.id];
    if (savedQuantity !== undefined) return Number(savedQuantity) || 0;
    return activeWarehouse?.isDefault ? Number(item.stock) || 0 : 0;
  };

  return (
    <div className="space-y-6" id="inventory-module">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
              <Package className="w-5 h-5 text-emerald-600" />
              انبار
            </h2>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isOpeningPeriod ? (
            <button
              id="open-stock-in-barcode-btn"
              onClick={() => setShowStockInModal(true)}
              className="flex items-center gap-2 px-4 py-2 bg-gradient-to-r from-emerald-600 to-teal-700 hover:from-emerald-700 hover:to-teal-800 text-white rounded-xl text-xs font-bold shadow-xs shadow-emerald-600/20 transition-all cursor-pointer"
            >
              <PackagePlus className="w-4 h-4 text-emerald-200" />
              <span>ثبت موجودی اول دوره با بارکدخوان</span>
            </button>
          ) : (
            <span className="text-xs text-slate-500 px-3 py-2 bg-slate-100 border border-slate-200 rounded-xl">
              ورود کالا پس از دوره اول فقط با فاکتور خرید
            </span>
          )}
          <button
            id="open-barcode-scanner-inventory-btn"
            onClick={() => setShowScannerModal(true)}
            className="flex items-center gap-1.5 px-3 py-2 bg-slate-900 hover:bg-black text-white rounded-xl text-xs font-semibold shadow-xs transition-colors cursor-pointer"
          >
            <ScanLine className="w-3.5 h-3.5 text-emerald-400" />
            <span>اسکن بارکد</span>
          </button>
          {canManageInventoryItems && <button
            id="open-create-item-modal-btn"
            onClick={openCreateModal}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-white hover:bg-slate-50 text-slate-800 rounded-xl text-xs font-semibold border border-slate-200 transition-colors cursor-pointer shadow-2xs"
          >
            <Plus className="w-4 h-4 text-slate-600" />
            تعریف کالای جدید
          </button>}
        </div>
      </div>

      <section className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-3 sm:p-4 space-y-3">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div className="grid flex-1 grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-xs font-semibold text-slate-700">
              <span>انبار فعال</span>
              <select
                value={selectedWarehouseId}
                onChange={event => setSelectedWarehouseId(event.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white p-2.5"
                aria-label="انتخاب انبار فعال"
              >
                {warehouses.map(warehouse => {
                  const groupPath = getWarehouseGroupPath(warehouse.groupId);
                  return (
                    <option key={warehouse.id} value={warehouse.id}>
                      {groupPath ? `${groupPath} / ` : ''}{warehouse.name}{warehouse.isDefault ? ' (پیش‌فرض)' : ''}
                    </option>
                  );
                })}
              </select>
            </label>
            <label className="space-y-1 text-xs font-semibold text-slate-700">
              <span>دستهٔ کالا (درختی)</span>
              <select
                value={inventoryGroupFilter}
                onChange={event => setInventoryGroupFilter(event.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white p-2.5"
                aria-label="فیلتر درختی دسته‌های کالا"
              >
                <option value="">همه دسته‌ها</option>
                {flatInventoryGroups.map(group => (
                  <option key={group.id} value={group.id}>{`${'　'.repeat(group.depth)}${group.depth ? '└ ' : ''}${group.name}`}</option>
                ))}
              </select>
            </label>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={!canManageWarehouse} onClick={() => { setNewGroupKind('warehouse'); setShowGroupModal(true); setWarehouseOperationError(''); }} className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 disabled:opacity-50">
              <FolderTree className="h-4 w-4" />گروه انبار
            </button>
            <button type="button" disabled={!canManageWarehouse} onClick={() => { setNewGroupKind('inventory'); setShowGroupModal(true); setWarehouseOperationError(''); }} className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 disabled:opacity-50">
              <FolderTree className="h-4 w-4" />دسته کالا
            </button>
            <button type="button" disabled={!canManageWarehouse} onClick={() => { setWarehouseOperationError(''); setShowWarehouseModal(true); }} className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 disabled:opacity-50">
              <Plus className="h-4 w-4" />انبار جدید
            </button>
            <button type="button" disabled={!canApproveInventoryCount} onClick={() => { setCountWarehouseId(selectedWarehouseId); setCountItemId(''); setCountQuantity(''); setCountCounterpartyId(''); setWarehouseOperationError(''); setShowCountModal(true); }} className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-emerald-700 px-3 text-xs font-bold text-white disabled:opacity-50">
              <ClipboardList className="h-4 w-4" />صورت‌جلسه شمارش
            </button>
            <button type="button" disabled={warehouses.length < 2 || !canManageWarehouse} onClick={() => { setTransferItemId(''); setTransferSourceId(selectedWarehouseId); setTransferTargetId(warehouses.find(warehouse => warehouse.id !== selectedWarehouseId)?.id || ''); setTransferQuantity(''); setTransferCounterpartyId(''); setWarehouseOperationError(''); setShowTransferModal(true); }} className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-indigo-700 px-3 text-xs font-bold text-white disabled:opacity-50">
              <ArrowLeftRight className="h-4 w-4" />انتقال بین انبارها
            </button>
          </div>
        </div>
        {warehouseOperationFeedback && <p role="status" className="text-xs text-emerald-800">{warehouseOperationFeedback}</p>}
        {warehouseOperationError && <p role="alert" className="rounded-lg bg-rose-50 p-2 text-xs text-rose-700">{warehouseOperationError}</p>}
      </section>

      {/* Sync Notification Banner */}
      {syncStatusMsg && (
        <div className={`p-3 rounded-xl text-xs flex items-center justify-between border ${
          syncStatusMsg.isError
            ? 'bg-rose-50 text-rose-800 border-rose-200'
            : 'bg-emerald-50 text-emerald-800 border-emerald-200'
        }`}>
          <div className="flex items-center gap-2">
            {syncStatusMsg.isError ? (
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            ) : (
              <Check className="w-4 h-4 text-emerald-600 shrink-0" />
            )}
            <span>{syncStatusMsg.text}</span>
          </div>
          <button
            onClick={() => setSyncStatusMsg(null)}
            className="text-slate-400 hover:text-slate-600 p-0.5"
          >
            ✕
          </button>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="p-4 bg-blue-50/70 border border-blue-200/80 rounded-2xl">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-blue-800 flex items-center gap-1.5">
              <Wrench className="w-4 h-4 text-blue-600" />
              خدمات تخصصی فعال
            </span>
            <span className="text-[11px] font-mono text-blue-600 font-semibold">
              {toPersianDigits(stats.totalServices)} عنوان
            </span>
          </div>
          <div className="mt-2 text-lg font-bold text-blue-900">
            تعرفه‌گذاری و حق‌الزحمه ساعتی / پروژه‌ای
          </div>
        </div>

        <div className="p-4 bg-amber-50/70 border border-amber-200/80 rounded-2xl">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-amber-800 flex items-center gap-1.5">
              <Package className="w-4 h-4 text-amber-600" />
              کالاهای فیزیکی انبار
            </span>
            <span className="text-[11px] font-mono text-amber-600 font-semibold">
              {toPersianDigits(stats.totalGoods)} قلم کالا
            </span>
          </div>
          <div className="mt-2 text-lg font-bold text-amber-900">
            {toPersianDigits(inventory.reduce((acc, i) => acc + (i.type === 'good' ? i.stock : 0), 0))} واحد کل موجودی
          </div>
        </div>

        {canViewInventoryPrices && <div className="p-4 bg-emerald-50/70 border border-emerald-200/80 rounded-2xl">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-emerald-800 flex items-center gap-1.5">
              <Layers className="w-4 h-4 text-emerald-600" />
              ارزش ریالی موجودی انبار
            </span>
            <span className="text-[11px] font-mono text-emerald-600 font-semibold">
              بهای تمام‌شده
            </span>
          </div>
          <div className="mt-2 text-lg font-bold text-emerald-900">
            {formatCurrency(stats.totalGoodsValue, settings.currency)}
          </div>
        </div>}
      </div>

      {/* Filter and Search Bar */}
      <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3 bg-white p-3 rounded-2xl border border-slate-200">
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <button
            onClick={() => setTypeFilter('all')}
            className={`px-3 py-1.5 rounded-xl font-medium transition-colors cursor-pointer ${
              typeFilter === 'all'
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            همه موارد ({toPersianDigits(inventory.length)})
          </button>
          <button
            onClick={() => setTypeFilter('service')}
            className={`px-3 py-1.5 rounded-xl font-medium transition-colors cursor-pointer ${
              typeFilter === 'service'
                ? 'bg-blue-600 text-white'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            خدمات تخصصی ({toPersianDigits(stats.totalServices)})
          </button>
          <button
            onClick={() => setTypeFilter('good')}
            className={`px-3 py-1.5 rounded-xl font-medium transition-colors cursor-pointer ${
              typeFilter === 'good'
                ? 'bg-amber-600 text-white'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            کالای فیزیکی ({toPersianDigits(stats.totalGoods)})
          </button>
        </div>

        {/* Search Input */}
        <div className="relative w-full md:w-80">
          <input
            type="text"
            placeholder="جستجوی سریع عنوان کالا یا خدمت، کد SKU، یا واحد..."
            aria-label="جستجو در کالاها و خدمات"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            className="w-full pl-3 pr-8 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white focus:outline-hidden focus:ring-1 focus:ring-emerald-500"
          />
          <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-2.5" />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute left-2.5 top-2 p-0.5 text-slate-400 hover:text-slate-600"
              aria-label="پاک‌کردن جستجو"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Table */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto shadow-xs">
        <table className="w-full min-w-[760px] text-right border-collapse text-sm">
          <thead>
            <tr className="bg-slate-50 text-slate-600 text-xs font-semibold border-b border-slate-200">
              <th className="p-4">نوع</th>
              <th className="p-4">کد کالا (SKU)</th>
              <th className="p-4">عنوان خدمت / کالا</th>
              <th className="p-4">واحد سنجش</th>
              {canViewInventoryPrices && <>
                <th className="p-4">قیمت خرید کالا / هزینه پایه خدمت</th>
                <th className="p-4">قیمت فروش / تعرفه</th>
              </>}
              <th className="p-4">موجودی / ظرفیت</th>
              {canManageInventoryItems && <th className="p-4 text-center">عملیات</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filteredInventory.length === 0 ? (
              <tr>
                <td colSpan={5 + (canViewInventoryPrices ? 2 : 0) + (canManageInventoryItems ? 1 : 0)} className="p-8 text-center text-slate-400 text-xs">
                  موردی با شرایط فیلتر و جستجوی کنونی یافت نشد.
                  {(searchQuery || typeFilter !== 'all') && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        setTypeFilter('all');
                      }}
                      className="block mx-auto mt-3 px-3 py-1.5 rounded-lg border border-slate-200 text-emerald-700 hover:bg-emerald-50 font-semibold"
                    >
                      پاک‌کردن جستجو و فیلترها
                    </button>
                  )}
                </td>
              </tr>
            ) : (
              filteredInventory.map(item => (
                <tr key={item.id} className="hover:bg-slate-50/70 transition-colors">
                  <td className="p-4">
                    <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                      item.type === 'service' ? 'bg-blue-50 text-blue-700 border border-blue-200' : 'bg-amber-50 text-amber-700 border border-amber-200'
                    }`}>
                      {item.type === 'service' ? <Wrench className="w-3 h-3" /> : <Package className="w-3 h-3" />}
                      {item.type === 'service' ? 'خدمت' : 'کالا'}
                    </span>
                  </td>
                  <td className="p-4 font-mono font-medium text-slate-600">{item.code}</td>
                  <td className="p-4">
                    <div className="font-bold text-slate-900">{item.name}</div>
                    {getInventoryGroupPath(item.inventoryGroupId) && (
                      <div className="mt-1 flex items-center gap-1 text-[10px] text-indigo-600">
                        <FolderTree className="h-3 w-3" />
                        {getInventoryGroupPath(item.inventoryGroupId)}
                      </div>
                    )}
                    {item.barcode && (
                      <div className="flex items-center gap-1 mt-1 text-[11px] text-slate-500 font-mono">
                        <ScanLine className="w-3 h-3 text-emerald-600 shrink-0" />
                        <span>{item.barcode}</span>
                      </div>
                    )}
                  </td>
                  <td className="p-4 text-slate-500 text-xs">{item.unit}</td>
                  {canViewInventoryPrices && <td className="p-4 text-slate-600 font-mono">
                    {item.type === 'service' && !item.buyPrice
                      ? '—'
                      : formatCurrency(item.buyPrice, settings.currency)}
                  </td>}
                  {canViewInventoryPrices && <td className="p-4 font-bold text-slate-900 font-mono">{formatCurrency(item.sellPrice, settings.currency)}</td>}
                  <td className="p-4 font-mono text-slate-700">
                    {item.type === 'good' ? (
                      <span className={getWarehouseStock(item) <= 5 ? 'text-rose-600 font-bold' : ''}>
                        {toPersianDigits(getWarehouseStock(item))} {item.unit}
                      </span>
                    ) : (
                      <span className="text-slate-400 text-xs">نامحدود</span>
                    )}
                  </td>
                  {canManageInventoryItems && <td className="p-4 text-center">
                    <div className="flex items-center justify-center gap-1">
                      {isOpeningPeriod && item.type === 'good' && (
                        <button
                          onClick={() => {
                            setShowStockInModal(true);
                          }}
                          className="p-1.5 text-emerald-600 hover:text-emerald-800 rounded-lg hover:bg-emerald-50 transition-colors cursor-pointer"
                          title="ورود کالا به انبار با بارکدخوان (افزایش موجودی)"
                        >
                          <PackagePlus className="w-4 h-4" />
                        </button>
                      )}
                      <button
                        onClick={() => openEditModal(item)}
                        className="p-1.5 text-slate-400 hover:text-blue-600 rounded-lg hover:bg-blue-50 transition-colors cursor-pointer"
                        title="ویرایش کالا / خدمت"
                      >
                        <Edit2 className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => {
                          setDeleteError(null);
                          setItemToDelete(item);
                        }}
                        disabled={!isOpeningPeriod && item.type === 'good' && item.stock > 0}
                        className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-30"
                        title={!isOpeningPeriod && item.type === 'good' && item.stock > 0
                          ? 'کالای دارای موجودی پس از پایان اول دوره قابل حذف نیست'
                          : 'حذف کالا / خدمت'}
                        aria-label={`حذف ${item.type === 'good' ? 'کالا' : 'خدمت'} ${item.name}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </td>}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Modal for Add / Edit Item */}
      {showModal && (
        <ModalPortal onClose={closeItemModal} className="fixed inset-0 z-[90] flex items-center justify-center overflow-hidden bg-slate-950/60 p-3 sm:p-5 backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-lg w-full p-4 sm:p-5 space-y-3 shadow-2xl border border-slate-100 max-h-[92dvh] overflow-y-auto overflow-x-hidden">
            <div className="flex items-center justify-between border-b pb-2.5">
              <h3 className="text-sm sm:text-base font-bold text-slate-900 flex items-center gap-2">
                <Package className="w-4 h-4 text-emerald-600" />
                {editingItem ? 'ویرایش کالا یا خدمت' : 'افزودن خدمت یا کالای جدید'}
              </h3>
              <button
                type="button"
                onClick={closeItemModal}
                disabled={isSavingItem}
                className="text-slate-400 hover:text-slate-600 p-1"
              >
                ✕
              </button>
            </div>

            {formError && (
              <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-2 text-xs text-rose-700">
                {formError}
              </p>
            )}

            <form onSubmit={handleSubmit} data-enter-nav="true" className="space-y-2.5 text-xs">
              <div>
                <label className="font-semibold text-slate-600 block mb-1">نوع ماهیت آیتم</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => { setType('service'); setUnit('ساعت / پروژه'); }}
                    className={`p-2 rounded-xl border text-center font-bold transition-all cursor-pointer ${
                      type === 'service' ? 'bg-blue-50 border-blue-600 text-blue-700 shadow-xs' : 'bg-slate-50 border-slate-200 text-slate-600'
                    }`}
                  >
                    خدمات تخصصی
                  </button>
                  <button
                    type="button"
                    onClick={() => { setType('good'); setUnit('عدد'); }}
                    className={`p-2 rounded-xl border text-center font-bold transition-all cursor-pointer ${
                      type === 'good' ? 'bg-amber-50 border-amber-600 text-amber-700 shadow-xs' : 'bg-slate-50 border-slate-200 text-slate-600'
                    }`}
                  >
                    کالای فیزیکی
                  </button>
                </div>
              </div>

              <div>
                <label className="font-semibold text-slate-600 block mb-1">عنوان کامل خدمت یا کالا *</label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={name}
                  onChange={e => setName(e.target.value)}
                  placeholder="مثال: خدمات طراحی و مدلسازی BIM یا سرور فیزیکی"
                  className="w-full p-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white"
                />
              </div>

              <label className="block space-y-1">
                <span className="font-semibold text-slate-600">دسته‌بندی درختی کالا</span>
                <select
                  value={inventoryGroupId}
                  onChange={event => setInventoryGroupId(event.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5"
                  aria-label="انتخاب دسته درختی کالا"
                >
                  <option value="">بدون دسته‌بندی</option>
                  {flatInventoryGroups.map(group => (
                    <option key={group.id} value={group.id}>
                      {`${'　'.repeat(group.depth)}${group.depth ? '└ ' : ''}${group.name}`}
                    </option>
                  ))}
                </select>
              </label>

              <details
                open={editingItem !== null || undefined}
                className="rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2"
              >
                  <summary className="flex cursor-pointer select-none items-center gap-1.5 py-1 text-[11px] font-bold text-slate-700">
                    <span>مشخصات تکمیلی، قیمت‌گذاری و موجودی اول دوره (اختیاری)</span>
                    <FieldHelpTooltip content="کد، بارکد، واحد، قیمت‌ها و موجودی اول دوره را می‌توان بعداً نیز در ویرایش تکمیل کرد." />
                  </summary>
                  <div className="mt-2 space-y-3">
                    {/* Advanced item fields */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-slate-600 block mb-1">کد آیتم (SKU)</label>
                  <input
                    type="text"
                    value={code}
                    onChange={e => setCode(e.target.value)}
                    placeholder="کد کالا"
                    className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="font-semibold text-slate-600 text-xs">بارکد (EAN / ایران‌کد)</label>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleOpenCameraBarcodeScanner}
                        className="text-[10px] text-blue-600 hover:text-blue-700 font-medium flex items-center gap-0.5 cursor-pointer"
                        title="اسکن مستقیم بارکد کالا با دوربین"
                      >
                        <Camera className="w-3 h-3" />
                        <span>اسکن دوربین</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const randomIranCode = '626' + Math.floor(100000000 + Math.random() * 900000000).toString();
                          setBarcode(randomIranCode);
                        }}
                        className="text-[10px] text-emerald-600 hover:text-emerald-700 font-medium underline cursor-pointer"
                      >
                        تولید ایران‌کد
                      </button>
                    </div>
                  </div>
                  <div className="relative">
                    <input
                      type="text"
                      value={barcode}
                      onChange={e => setBarcode(e.target.value)}
                      placeholder="مثال: 6260123456789"
                      className="w-full p-2.5 pl-8 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono"
                    />
                    <ScanLine className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-3" />
                  </div>
                </div>
              </div>

              <div>
                <label className="font-semibold text-slate-600 block mb-1">واحد سنجش</label>
                <input
                  type="text"
                  value={unit}
                  onChange={e => setUnit(e.target.value)}
                  placeholder="مثال: ساعت، نفرروز، عدد، متر، کارتن"
                  className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  {type === 'good' && isOpeningPeriod ? (
                    <>
                      <label className="font-semibold text-slate-600 mb-1 flex items-center gap-1">
                        مبنای ورود بهای موجودی اول دوره
                        <FieldHelpTooltip content={openingPriceMode === 'unit'
                          ? 'مبلغ فیلد بهای خرید برای هر واحد کالا ثبت می‌شود.'
                          : 'مبلغ، ارزش کل موجودی اول دوره است؛ بهای هر واحد به‌صورت خودکار محاسبه و ذخیره می‌شود.'} />
                      </label>
                      <div className="grid grid-cols-2 gap-1 mb-1.5" role="group" aria-label="مبنای بهای موجودی اول دوره">
                        <button
                          type="button"
                          aria-pressed={openingPriceMode === 'unit'}
                          onClick={() => setOpeningPriceMode('unit')}
                          className={`rounded-lg border px-2 py-1.5 text-[10px] font-semibold ${openingPriceMode === 'unit' ? 'border-emerald-500 bg-emerald-50 text-emerald-800' : 'border-slate-200 bg-white text-slate-600'}`}
                        >
                          بهای خرید هر واحد
                        </button>
                        <button
                          type="button"
                          aria-pressed={openingPriceMode === 'total'}
                          onClick={() => setOpeningPriceMode('total')}
                          className={`rounded-lg border px-2 py-1.5 text-[10px] font-semibold ${openingPriceMode === 'total' ? 'border-emerald-500 bg-emerald-50 text-emerald-800' : 'border-slate-200 bg-white text-slate-600'}`}
                        >
                          ارزش کل موجودی اول دوره
                        </button>
                      </div>
                      {type === 'good' && (
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <div>
                            <label className="font-semibold text-slate-600 block mb-1">قیمت فروش همکار (اختیاری)</label>
                            <input
                              type="text"
                              inputMode="decimal"
                              value={partnerPrice}
                              onChange={event => setPartnerPrice(normalizeInventoryNumberDraft(event.target.value))}
                              placeholder="در صورت تفاوت با قیمت عادی"
                              className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono"
                            />
                          </div>
                          <div>
                            <label className="font-semibold text-slate-600 block mb-1">قیمت فروش عمده (اختیاری)</label>
                            <input
                              type="text"
                              inputMode="decimal"
                              value={wholesalePrice}
                              onChange={event => setWholesalePrice(normalizeInventoryNumberDraft(event.target.value))}
                              placeholder="در صورت تفاوت با قیمت عادی"
                              className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono"
                            />
                          </div>
                          <p className="text-[11px] text-slate-500 sm:col-span-2">
                            قیمت پیش‌فرض فاکتور فروش از نوع قیمت ثبت‌شده برای گروه طرف‌حساب انتخاب‌شده تعیین می‌شود.
                          </p>
                        </div>
                      )}
                      <label htmlFor="inventory-opening-buy-price" className="sr-only">
                        {openingPriceMode === 'unit' ? 'بهای خرید هر واحد' : 'ارزش کل موجودی اول دوره'}
                      </label>
                    </>
                  ) : (
                    <label className="font-semibold text-slate-600 block mb-1">
                      {type === 'service' ? (
                        <span className="flex items-center gap-1">
                          هزینه پایه خدمت (اختیاری)
                          <FieldHelpTooltip content="برای خدمت داخلی خالی بگذارید؛ برای خدمت برون‌سپاری‌شده هزینه پایه برآوردی را وارد کنید. هزینه قطعی با فاکتور خرید ثبت می‌شود." />
                        </span>
                      ) : 'بهای خرید هر واحد کالا'}
                    </label>
                  )}
                  <input
                    id="inventory-opening-buy-price"
                    type="text"
                    inputMode="decimal"
                    value={buyPrice || ''}
                    onChange={e => setBuyPrice(normalizeInventoryNumberDraft(e.target.value))}
                    disabled={!isOpeningPeriod && editingItem?.type === 'good' && editingItem.stock > 0}
                    placeholder={type === 'service' ? 'در صورت برون‌سپاری وارد کنید' : '0'}
                    className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono disabled:opacity-60"
                  />
                  {!isOpeningPeriod && editingItem?.type === 'good' && editingItem.stock > 0 && (
                    <p className="mt-1 text-[10px] text-amber-700">بهای موجودی با سند خرید تغییر می‌کند.</p>
                  )}
                </div>
                <div>
                  <label className="font-semibold text-slate-600 block mb-1">قیمت فروش / تعرفه مصوب</label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={sellPrice || ''}
                    onChange={e => setSellPrice(normalizeInventoryNumberDraft(e.target.value))}
                    placeholder="0"
                    className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-bold"
                  />
                </div>
              </div>

              {type === 'good' && isOpeningPeriod && (
                <div>
                  <label className="font-semibold text-slate-600 block mb-1">موجودی اول دوره در انبار</label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={stock}
                    onChange={e => setStock(normalizeInventoryNumberDraft(e.target.value))}
                    className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono"
                  />
                  <p className="mt-2 rounded-lg border border-emerald-200 bg-emerald-50 p-2.5 text-[11px] text-emerald-900">
                    ارزش کل موجودی اول دوره این کالا: <strong>{formatCurrency(totalOpeningValuePreview, 'IRT')}</strong>
                    {' '}({toPersianDigits(parsedStockPreview)} {unit || 'عدد'} × {formatCurrency(unitBuyPricePreview, 'IRT')})
                  </p>
                </div>
              )}
              {type === 'good' && isOpeningPeriod &&
                parsedStockPreview > 0 && totalOpeningValuePreview > 0 && (
                  <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3">
                    <label className="block font-bold text-slate-800">
                      منشأ موجودی اول دوره کالا در دفتر کل
                    </label>
                    <div className="space-y-1.5">
                      <label className={`flex items-start gap-2 rounded-lg border p-2 cursor-pointer ${openingSourceMode === 'partner_capital' ? 'border-emerald-500 bg-emerald-50/70' : 'border-slate-200 bg-white'}`}>
                        <input
                          type="radio"
                          name="inventoryOpeningSource"
                          checked={openingSourceMode === 'partner_capital'}
                          onChange={() => setOpeningSourceMode('partner_capital')}
                          className="mt-0.5"
                        />
                        <span>
                          <strong className="flex items-center gap-1 text-slate-900">آورده مستقیم غیرنقدی شریک / مالک (۳۰۱۰۱)
                            <FieldHelpTooltip content="موجودی کالا به‌عنوان آورده سرمایه ثبت و دفتر سرمایه شرکا نیز به‌روزرسانی می‌شود." />
                          </strong>
                        </span>
                      </label>
                      <label className={`flex items-start gap-2 rounded-lg border p-2 cursor-pointer ${openingSourceMode === 'partner_current' ? 'border-blue-500 bg-blue-50/70' : 'border-slate-200 bg-white'}`}>
                        <input
                          type="radio"
                          name="inventoryOpeningSource"
                          checked={openingSourceMode === 'partner_current'}
                          onChange={() => setOpeningSourceMode('partner_current')}
                          className="mt-0.5"
                        />
                        <span>
                          <strong className="flex items-center gap-1 text-slate-900">واگذاری کالا در حساب جاری شرکا (۳۰۱۰۲)
                            <FieldHelpTooltip content="ارزش کالا به حساب جاری شریک ثبت می‌شود و آورده سرمایه ثبتی نیست." />
                          </strong>
                        </span>
                      </label>
                      <label className={`flex items-start gap-2 rounded-lg border p-2 cursor-pointer ${openingSourceMode === 'opening_balance' ? 'border-amber-500 bg-amber-50/70' : 'border-slate-200 bg-white'}`}>
                        <input
                          type="radio"
                          name="inventoryOpeningSource"
                          checked={openingSourceMode === 'opening_balance'}
                          onChange={() => setOpeningSourceMode('opening_balance')}
                          className="mt-0.5"
                        />
                        <span>
                          <strong className="flex items-center gap-1 text-slate-900">مانده انتقالی از دوره قبل / تراز افتتاحیه (۳۰۱۰۳)
                            <FieldHelpTooltip content="اگر کالا از دوره قبل منتقل شده یا بدهی خرید آن در بخش طرف‌حساب‌ها ثبت می‌شود، این گزینه را انتخاب کنید تا خالص سرمایه پس از ثبت بدهی‌ها در بخش سرمایه شرکا طبقه‌بندی شود." />
                          </strong>
                        </span>
                      </label>
                    </div>
                    {(openingSourceMode === 'partner_capital' || openingSourceMode === 'partner_current') && (
                      <div className="space-y-2 border-t border-slate-200 pt-2">
                        <label className="block font-semibold text-slate-700">انتخاب شریک / مالک *</label>
                        <select
                          value={selectedPartnerCode}
                          onChange={event => setSelectedPartnerCode(event.target.value)}
                          className="w-full rounded-lg border border-slate-300 bg-white p-2"
                        >
                          <option value="">
                            {tenantPartners.length === 0 ? 'هنوز شریکی تعریف نشده است' : '-- انتخاب شریک --'}
                          </option>
                          {tenantPartners.map(partner => (
                            <option key={partner.code} value={partner.code}>
                              {partner.code} - {partner.title}
                            </option>
                          ))}
                        </select>
                        <div className="flex flex-col gap-2 sm:flex-row">
                          <input
                            ref={newPartnerInputRef}
                            type="text"
                            value={newPartnerName}
                            onChange={event => {
                              setNewPartnerName(event.target.value);
                              setPartnerError(null);
                              setPartnerSuccess(null);
                            }}
                            onKeyDown={event => {
                              if (event.key === 'Enter') {
                                event.preventDefault();
                                handleQuickAddPartner();
                              }
                            }}
                            placeholder="نام شریک جدید برای افزودن سریع"
                            className="min-h-10 flex-1 rounded-lg border border-slate-300 bg-white p-2"
                          />
                          <button
                            type="button"
                            onClick={handleQuickAddPartner}
                            className="flex min-h-10 items-center justify-center gap-1 rounded-lg bg-slate-800 px-3 text-white"
                          >
                            <UserPlus className="h-3.5 w-3.5" />
                            افزودن شریک
                          </button>
                        </div>
                        {partnerError && <p role="alert" className="text-rose-700">{partnerError}</p>}
                        {partnerSuccess && <p role="status" className="text-emerald-700">{partnerSuccess}</p>}
                      </div>
                    )}
                  </div>
                )}
                    {/* End of advanced item fields */}
                  </div>
                </details>

              {type === 'good' && !isOpeningPeriod && (
                <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-xl p-2.5">
                  موجودی فعلی تغییر نمی‌کند؛ افزایش موجودی فقط با ثبت فاکتور خرید امکان‌پذیر است.
                  {editingItem ? ` موجودی فعلی: ${toPersianDigits(editingItem.stock)} ${editingItem.unit}` : ''}
                </p>
              )}

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={closeItemModal}
                  disabled={isSavingItem}
                  className="px-4 py-2 border border-slate-200 text-slate-600 rounded-xl hover:bg-slate-50 transition-colors"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  disabled={isSavingItem}
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold shadow-xs transition-colors disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isSavingItem ? 'در حال ذخیره…' : editingItem ? 'ذخیره تغییرات' : 'ثبت سریع کالا'}
                </button>
              </div>
            </form>
          </div>
        </ModalPortal>
      )}
      {itemToDelete && (
        <ModalPortal onClose={() => setItemToDelete(null)}>
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200">
            <h3 className="text-base font-bold text-slate-900">حذف از فهرست انبار</h3>
            <p className="mt-2 text-sm text-slate-600">
              آیا از حذف «{itemToDelete.name}» ({itemToDelete.code}) اطمینان دارید؟
            </p>
            {deleteError && (
              <p role="alert" className="mt-3 rounded-xl border border-rose-200 bg-rose-50 p-2.5 text-xs text-rose-700">
                حذف آیتم انجام نشد: {deleteError}
              </p>
            )}
            <div className="mt-6 flex justify-end gap-2 border-t border-slate-100 pt-4">
              <button
                type="button"
                disabled={isDeletingItem}
                onClick={() => setItemToDelete(null)}
                className="px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-xl text-xs font-semibold disabled:opacity-50"
              >
                انصراف
              </button>
              <button
                type="button"
                disabled={isDeletingItem}
                onClick={confirmDeleteItem}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold disabled:opacity-60"
              >
                {isDeletingItem ? 'در حال حذف...' : 'حذف آیتم'}
              </button>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Barcode Scanner Modal */}
      {showScannerModal && (
        <ModalPortal onClose={() => setShowScannerModal(false)} className="fixed inset-0 z-[90] flex items-center justify-center overflow-y-auto bg-slate-900/70 p-4 backdrop-blur-xs sm:p-6">
          <div className="bg-white rounded-3xl max-w-4xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-4 shadow-2xl border border-slate-100">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <ScanLine className="w-5 h-5 text-emerald-600" />
                <h3 className="font-bold text-slate-800 text-sm">اسکنر بارکد و انبارگردانی سریع هابینو</h3>
              </div>
              <button
                id="close-scanner-modal-btn"
                onClick={() => setShowScannerModal(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <BarcodeScannerStudio
              embeddedMode={true}
              onBarcodeDetected={(code, matched) => {
                if (matched) {
                  setSearchQuery(matched.code);
                }
              }}
              onNavigateToInventory={(prefilledBarcode) => {
                setShowScannerModal(false);
                openCreateModal();
                if (prefilledBarcode) {
                  setBarcode(prefilledBarcode);
                }
              }}
            />
          </div>
        </ModalPortal>
      )}

      {/* Stock In via Barcode Scanner Modal */}
      <StockInBarcodeModal
        isOpen={showStockInModal}
        onClose={() => setShowStockInModal(false)}
      />

      {/* Quick Camera Barcode Scanner for Item Form */}
      <BarcodeCameraScannerModal
        isOpen={showCameraBarcodeModal}
        onClose={() => setShowCameraBarcodeModal(false)}
        onScan={(scannedCode) => {
          setBarcode(scannedCode);
          // if code is SKU empty, also fill with SKU prefix
          if (!code) {
            setCode(`SKU-${scannedCode.slice(-4)}`);
          }
        }}
        title="اسکن بارکد کالا با دوربین"
        description="بارکد چاپ‌شده روی بسته کالا را مقابل دوربین نگه دارید"
      />

      {showGroupModal && (
        <ModalPortal onClose={() => setShowGroupModal(false)} className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-950/50 p-4">
          <form onSubmit={createGroup} dir="rtl" className="w-full max-w-md space-y-4 rounded-2xl bg-white p-5 shadow-2xl">
            <header className="flex items-center justify-between">
              <h3 className="font-bold text-slate-900">{newGroupKind === 'warehouse' ? 'افزودن گروه انبار' : 'افزودن دسته کالا'}</h3>
              <button type="button" onClick={() => setShowGroupModal(false)} aria-label="بستن"><X className="h-4 w-4" /></button>
            </header>
            {warehouseOperationError && <p role="alert" className="rounded-lg bg-rose-50 p-2 text-xs text-rose-700">{warehouseOperationError}</p>}
            <label className="block space-y-1 text-xs font-semibold text-slate-700">
              <span>نام گروه</span>
              <input autoFocus value={newGroupName} onChange={event => setNewGroupName(event.target.value)} maxLength={120} className="w-full rounded-xl border border-slate-200 p-2.5" />
            </label>
            <label className="block space-y-1 text-xs font-semibold text-slate-700">
              <span>گروه والد (اختیاری)</span>
              <select value={newGroupParentId} onChange={event => setNewGroupParentId(event.target.value)} className="w-full rounded-xl border border-slate-200 p-2.5">
                <option value="">ریشهٔ درخت</option>
                {(newGroupKind === 'warehouse' ? flatWarehouseGroups : flatInventoryGroups).map(group => (
                  <option key={group.id} value={group.id}>{`${'　'.repeat(group.depth)}${group.depth ? '└ ' : ''}${group.name}`}</option>
                ))}
              </select>
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowGroupModal(false)} className="rounded-lg border px-3 py-2 text-xs">انصراف</button>
              <button type="submit" className="rounded-lg bg-indigo-700 px-4 py-2 text-xs font-bold text-white">ذخیره گروه</button>
            </div>
          </form>
        </ModalPortal>
      )}

      {showWarehouseModal && (
        <ModalPortal onClose={() => setShowWarehouseModal(false)} className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-950/50 p-4">
          <form onSubmit={createWarehouse} dir="rtl" className="w-full max-w-md space-y-4 rounded-2xl bg-white p-5 shadow-2xl">
            <header className="flex items-center justify-between">
              <h3 className="font-bold text-slate-900">افزودن انبار</h3>
              <button type="button" onClick={() => setShowWarehouseModal(false)} aria-label="بستن"><X className="h-4 w-4" /></button>
            </header>
            {warehouseOperationError && <p role="alert" className="rounded-lg bg-rose-50 p-2 text-xs text-rose-700">{warehouseOperationError}</p>}
            <label className="block space-y-1 text-xs font-semibold text-slate-700">
              <span>نام انبار</span>
              <input autoFocus value={warehouseName} onChange={event => setWarehouseName(event.target.value)} maxLength={120} className="w-full rounded-xl border border-slate-200 p-2.5" />
            </label>
            <label className="block space-y-1 text-xs font-semibold text-slate-700">
              <span>گروه انبار (اختیاری)</span>
              <select value={warehouseGroupId} onChange={event => setWarehouseGroupId(event.target.value)} className="w-full rounded-xl border border-slate-200 p-2.5">
                <option value="">بدون گروه</option>
                {flatWarehouseGroups.map(group => <option key={group.id} value={group.id}>{`${'　'.repeat(group.depth)}${group.depth ? '└ ' : ''}${group.name}`}</option>)}
              </select>
            </label>
            <p className="text-[11px] text-slate-500">موجودی آغازین انبار جدید صفر است؛ انتقال از انبار دیگر از مسیر حواله انجام شود.</p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowWarehouseModal(false)} className="rounded-lg border px-3 py-2 text-xs">انصراف</button>
              <button type="submit" className="rounded-lg bg-emerald-700 px-4 py-2 text-xs font-bold text-white">ذخیره انبار</button>
            </div>
          </form>
        </ModalPortal>
      )}

      {showCountModal && (
        <ModalPortal onClose={() => setShowCountModal(false)} className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-950/50 p-4">
          <form onSubmit={submitStockCount} dir="rtl" className="max-h-[90dvh] w-full max-w-lg space-y-4 overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl">
            <header className="flex items-center justify-between">
              <div>
                <h3 className="font-bold text-slate-900">صورت‌جلسه رسمی انبارگردانی</h3>
                <p className="mt-1 text-[11px] text-slate-500">اختلاف شمارش با موجودی دفتری، همراه با سند دوبل ثبت می‌شود.</p>
              </div>
              <button type="button" onClick={() => setShowCountModal(false)} aria-label="بستن"><X className="h-4 w-4" /></button>
            </header>
            {warehouseOperationError && <p role="alert" className="rounded-lg bg-rose-50 p-2 text-xs text-rose-700">{warehouseOperationError}</p>}
            <label className="block space-y-1 text-xs font-semibold text-slate-700">
              <span>انبار</span>
              <select required value={countWarehouseId} onChange={event => setCountWarehouseId(event.target.value)} className="w-full rounded-xl border border-slate-200 p-2.5">
                {warehouses.map(warehouse => <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>)}
              </select>
            </label>
            <label className="block space-y-1 text-xs font-semibold text-slate-700">
              <span>کالای شمارش‌شده</span>
              <select required value={countItemId} onChange={event => setCountItemId(event.target.value)} className="w-full rounded-xl border border-slate-200 p-2.5">
                <option value="">انتخاب کالا</option>
                {inventory.filter(item => item.type !== 'service').map(item => (
                  <option key={item.id} value={item.id}>{item.name} — دفتری: {toPersianDigits(warehouses.find(row => row.id === countWarehouseId)?.stockByItem[item.id] ?? (warehouses.find(row => row.id === countWarehouseId)?.isDefault ? item.stock : 0))}</option>
                ))}
              </select>
            </label>
            <label className="block space-y-1 text-xs font-semibold text-slate-700">
              <span>موجودی شمارش‌شده</span>
              <input required inputMode="decimal" value={countQuantity} onChange={event => setCountQuantity(normalizeInventoryNumberDraft(event.target.value))} className="w-full rounded-xl border border-slate-200 p-2.5" />
            </label>
            <label className="block space-y-1 text-xs font-semibold text-slate-700">
              <span>طرف‌حساب / مسئول شمارش (الزامی)</span>
              <select required value={countCounterpartyId} onChange={event => setCountCounterpartyId(event.target.value)} className="w-full rounded-xl border border-slate-200 p-2.5">
                <option value="">انتخاب طرف‌حساب</option>
                {clients.filter(client => (client.tenantId || tenantId) === tenantId).map(client => <option key={client.id} value={client.id}>{client.name}</option>)}
              </select>
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowCountModal(false)} className="rounded-lg border px-3 py-2 text-xs">انصراف</button>
              <button disabled={isPostingWarehouseOperation} type="submit" className="rounded-lg bg-emerald-700 px-4 py-2 text-xs font-bold text-white disabled:opacity-50">{isPostingWarehouseOperation ? 'در حال ثبت…' : 'تأیید شمارش و ثبت سند'}</button>
            </div>
          </form>
        </ModalPortal>
      )}

      {showTransferModal && (
        <ModalPortal onClose={() => setShowTransferModal(false)} className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-950/50 p-4">
          <form onSubmit={submitWarehouseTransfer} dir="rtl" className="max-h-[90dvh] w-full max-w-lg space-y-4 overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl">
            <header className="flex items-center justify-between">
              <div>
                <h3 className="font-bold text-slate-900">حواله انتقال بین انبارها</h3>
                <p className="mt-1 text-[11px] text-slate-500">انتقال داخلی جمع موجودی کالا و دفترکل را تغییر نمی‌دهد.</p>
              </div>
              <button type="button" onClick={() => setShowTransferModal(false)} aria-label="بستن"><X className="h-4 w-4" /></button>
            </header>
            {warehouseOperationError && <p role="alert" className="rounded-lg bg-rose-50 p-2 text-xs text-rose-700">{warehouseOperationError}</p>}
            <label className="block space-y-1 text-xs font-semibold text-slate-700">
              <span>کالا</span>
              <select required value={transferItemId} onChange={event => setTransferItemId(event.target.value)} className="w-full rounded-xl border border-slate-200 p-2.5">
                <option value="">انتخاب کالا</option>
                {inventory.filter(item => item.type !== 'service').map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block space-y-1 text-xs font-semibold text-slate-700">
                <span>انبار مبدأ</span>
                <select required value={transferSourceId} onChange={event => setTransferSourceId(event.target.value)} className="w-full rounded-xl border border-slate-200 p-2.5">
                  {warehouses.map(warehouse => <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>)}
                </select>
              </label>
              <label className="block space-y-1 text-xs font-semibold text-slate-700">
                <span>انبار مقصد</span>
                <select required value={transferTargetId} onChange={event => setTransferTargetId(event.target.value)} className="w-full rounded-xl border border-slate-200 p-2.5">
                  {warehouses.filter(warehouse => warehouse.id !== transferSourceId).map(warehouse => <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>)}
                </select>
              </label>
            </div>
            <label className="block space-y-1 text-xs font-semibold text-slate-700">
              <span>مقدار انتقال</span>
              <input required inputMode="decimal" value={transferQuantity} onChange={event => setTransferQuantity(normalizeInventoryNumberDraft(event.target.value))} className="w-full rounded-xl border border-slate-200 p-2.5" />
            </label>
            <label className="block space-y-1 text-xs font-semibold text-slate-700">
              <span>طرف‌حساب / مسئول حواله (الزامی)</span>
              <select required value={transferCounterpartyId} onChange={event => setTransferCounterpartyId(event.target.value)} className="w-full rounded-xl border border-slate-200 p-2.5">
                <option value="">انتخاب طرف‌حساب</option>
                {clients.filter(client => (client.tenantId || tenantId) === tenantId).map(client => <option key={client.id} value={client.id}>{client.name}</option>)}
              </select>
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowTransferModal(false)} className="rounded-lg border px-3 py-2 text-xs">انصراف</button>
              <button disabled={isPostingWarehouseOperation} type="submit" className="rounded-lg bg-indigo-700 px-4 py-2 text-xs font-bold text-white disabled:opacity-50">{isPostingWarehouseOperation ? 'در حال ثبت…' : 'ثبت حواله انتقال'}</button>
            </div>
          </form>
        </ModalPortal>
      )}
    </div>
  );
};
