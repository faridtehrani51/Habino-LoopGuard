import { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeftRight,
  BarChart3,
  BookOpen,
  FileCheck2,
  FilePlus2,
  FileText,
  FolderKanban,
  Landmark,
  LayoutDashboard,
  Package,
  PlusCircle,
  Scale,
  Settings,
  Users,
  WalletCards,
  type LucideIcon
} from 'lucide-react';
import type { GuildType } from '../types';
import { isModuleRelevantToGuild } from './moduleVisibility';

export const MAX_FREQUENT_TOOLS = 6;

export interface FrequentToolDefinition {
  id: string;
  label: string;
  targetModuleId: string;
  kind: 'action' | 'module';
  requiresWrite?: boolean;
  icon: LucideIcon;
  description: string;
}

export const FREQUENT_TOOL_CATALOG: FrequentToolDefinition[] = [
  {
    id: 'action_new_invoice',
    label: 'صدور فاکتور جدید',
    targetModuleId: 'invoices',
    kind: 'action',
    requiresWrite: true,
    icon: FilePlus2,
    description: 'باز کردن مستقیم فرم صدور فاکتور فروش یا خرید'
  },
  {
    id: 'action_new_check',
    label: 'ثبت چک صیادی',
    targetModuleId: 'checks',
    kind: 'action',
    requiresWrite: true,
    icon: PlusCircle,
    description: 'باز کردن مستقیم فرم ثبت چک دریافتی یا پرداختی'
  },
  {
    id: 'action_new_transaction',
    label: 'ثبت دریافت / پرداخت',
    targetModuleId: 'transactions',
    kind: 'action',
    requiresWrite: true,
    icon: ArrowLeftRight,
    description: 'باز کردن مستقیم فرم سند دریافت و پرداخت نقدی یا بانکی'
  },
  {
    id: 'dashboard',
    label: 'داشبورد',
    targetModuleId: 'dashboard',
    kind: 'module',
    icon: LayoutDashboard,
    description: 'نمای کلی نقدینگی، فروش و شاخص‌ها'
  },
  {
    id: 'invoices',
    label: 'فاکتورها و اسناد',
    targetModuleId: 'invoices',
    kind: 'module',
    icon: FileText,
    description: 'فهرست فاکتورها و پیش‌فاکتورها'
  },
  {
    id: 'checks',
    label: 'چک‌های صیادی',
    targetModuleId: 'checks',
    kind: 'module',
    icon: FileCheck2,
    description: 'مدیریت چک‌ها، سررسیدها و وضعیت وصول'
  },
  {
    id: 'installments',
    label: 'اقساط و قراردادها',
    targetModuleId: 'installments',
    kind: 'module',
    icon: WalletCards,
    description: 'تقسیط فاکتورها و پیگیری اقساط'
  },
  {
    id: 'transactions',
    label: 'دریافت و پرداخت',
    targetModuleId: 'transactions',
    kind: 'module',
    icon: ArrowLeftRight,
    description: 'ثبت و مرور گردش وجوه و هزینه‌ها'
  },
  {
    id: 'clients',
    label: 'طرف‌های حساب',
    targetModuleId: 'clients',
    kind: 'module',
    icon: Users,
    description: 'مشتریان، تأمین‌کنندگان و کاردکس اشخاص'
  },
  {
    id: 'inventory',
    label: 'کالا و انبار',
    targetModuleId: 'inventory',
    kind: 'module',
    icon: Package,
    description: 'فهرست کالاها، خدمات و کاردکس موجودی'
  },
  {
    id: 'banks',
    label: 'بانک‌ها و صندوق',
    targetModuleId: 'banks',
    kind: 'module',
    icon: Landmark,
    description: 'حساب‌های بانکی، صندوق‌ها و کارت‌خوان'
  },
  {
    id: 'projects',
    label: 'پروژه‌ها و مناقصات',
    targetModuleId: 'projects',
    kind: 'module',
    icon: FolderKanban,
    description: 'گزارش و برچسب‌گذاری اسناد بر اساس پروژه'
  },
  {
    id: 'ledger',
    label: 'دفتر کل و روزنامه',
    targetModuleId: 'ledger',
    kind: 'module',
    icon: BookOpen,
    description: 'مرور آرتیکل‌های دوبل و سند دستی'
  },
  {
    id: 'equity',
    label: 'سرمایه و شرکا',
    targetModuleId: 'equity',
    kind: 'module',
    icon: Scale,
    description: 'سرمایه اولیه، جاری شرکا و تقسیم سود'
  },
  {
    id: 'reports',
    label: 'صورت‌های مالی و تراز',
    targetModuleId: 'reports',
    kind: 'module',
    icon: BarChart3,
    description: 'تراز آزمایشی، سود و زیان و ترازنامه'
  },
  {
    id: 'analytics',
    label: 'داشبورد تحلیلی نقدینگی',
    targetModuleId: 'analytics',
    kind: 'module',
    icon: BarChart3,
    description: 'تحلیل ماهانه روند فروش و هزینه‌ها'
  },
  {
    id: 'settings',
    label: 'تنظیمات سیستم',
    targetModuleId: 'settings',
    kind: 'module',
    icon: Settings,
    description: 'مشخصات شرکت، طراحی فاکتور و چاپگر'
  }
];

export const DEFAULT_FREQUENT_TOOL_IDS: string[] = [
  'action_new_invoice',
  'action_new_check',
  'action_new_transaction',
  'clients',
  'reports',
  'ledger'
];

const FREQUENT_TOOLS_EVENT = 'habino:frequent-tools-change';

const CATALOG_MAP = new Map(FREQUENT_TOOL_CATALOG.map(tool => [tool.id, tool]));

export const getFrequentToolsStorageKey = (
  tenantId?: string | null,
  userId?: string | null
): string => `habino_frequent_tools:${tenantId || 'default'}:${userId || 'guest'}`;

export const sanitizeFrequentToolIds = (ids: string[]): string[] => {
  const unique: string[] = [];
  for (const id of ids) {
    if (!CATALOG_MAP.has(id) || unique.includes(id)) continue;
    unique.push(id);
    if (unique.length >= MAX_FREQUENT_TOOLS) break;
  }
  return unique;
};

export const loadFrequentToolIds = (
  tenantId?: string | null,
  userId?: string | null
): string[] => {
  if (typeof window === 'undefined') return [...DEFAULT_FREQUENT_TOOL_IDS];
  try {
    const raw = window.localStorage.getItem(getFrequentToolsStorageKey(tenantId, userId));
    if (raw === null) return [...DEFAULT_FREQUENT_TOOL_IDS];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [...DEFAULT_FREQUENT_TOOL_IDS];
    return sanitizeFrequentToolIds(parsed.filter((item): item is string => typeof item === 'string'));
  } catch {
    return [...DEFAULT_FREQUENT_TOOL_IDS];
  }
};

export const saveFrequentToolIds = (
  tenantId: string | null | undefined,
  userId: string | null | undefined,
  ids: string[]
): string[] => {
  const sanitized = sanitizeFrequentToolIds(ids);
  if (typeof window !== 'undefined') {
    const storageKey = getFrequentToolsStorageKey(tenantId, userId);
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(sanitized));
      window.dispatchEvent(new CustomEvent(FREQUENT_TOOLS_EVENT, {
        detail: { storageKey, ids: sanitized }
      }));
    } catch {
      // Ignore storage quota issues cleanly
    }
  }
  return sanitized;
};

export const resolveVisibleFrequentTools = (
  ids: string[],
  options: {
    canAccessModule: (moduleId: string) => { allowed: boolean };
    isReadOnly?: boolean;
    guildType?: GuildType;
  }
): FrequentToolDefinition[] => {
  const { canAccessModule, isReadOnly = false, guildType } = options;
  return ids
    .map(id => CATALOG_MAP.get(id))
    .filter((tool): tool is FrequentToolDefinition => Boolean(tool))
    .filter(tool => {
      if (isReadOnly && tool.requiresWrite) return false;
      if (!canAccessModule(tool.targetModuleId).allowed) return false;
      if (!isModuleRelevantToGuild(tool.targetModuleId, guildType)) return false;
      return true;
    })
    .slice(0, MAX_FREQUENT_TOOLS);
};

export const useFrequentTools = (
  tenantId?: string | null,
  userId?: string | null
) => {
  const storageKey = getFrequentToolsStorageKey(tenantId, userId);
  const [toolIds, setToolIds] = useState<string[]>(() => loadFrequentToolIds(tenantId, userId));

  useEffect(() => {
    setToolIds(loadFrequentToolIds(tenantId, userId));
  }, [tenantId, userId]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleCustomChange = (event: Event) => {
      const detail = (event as CustomEvent<{ storageKey?: string; ids?: string[] }>).detail;
      if (detail?.storageKey && detail.storageKey !== storageKey) return;
      setToolIds(Array.isArray(detail?.ids) ? sanitizeFrequentToolIds(detail.ids) : loadFrequentToolIds(tenantId, userId));
    };
    const handleStorageChange = (event: StorageEvent) => {
      if (event.key === storageKey) {
        setToolIds(loadFrequentToolIds(tenantId, userId));
      }
    };
    window.addEventListener(FREQUENT_TOOLS_EVENT, handleCustomChange);
    window.addEventListener('storage', handleStorageChange);
    return () => {
      window.removeEventListener(FREQUENT_TOOLS_EVENT, handleCustomChange);
      window.removeEventListener('storage', handleStorageChange);
    };
  }, [storageKey, tenantId, userId]);

  const setIds = useCallback((nextIds: string[]) => {
    const saved = saveFrequentToolIds(tenantId, userId, nextIds);
    setToolIds(saved);
    return saved;
  }, [tenantId, userId]);

  const toggleTool = useCallback((toolId: string): { added: boolean; limitReached: boolean } => {
    const current = loadFrequentToolIds(tenantId, userId);
    if (current.includes(toolId)) {
      const saved = saveFrequentToolIds(tenantId, userId, current.filter(id => id !== toolId));
      setToolIds(saved);
      return { added: false, limitReached: false };
    }
    if (current.length >= MAX_FREQUENT_TOOLS) {
      return { added: false, limitReached: true };
    }
    const saved = saveFrequentToolIds(tenantId, userId, [...current, toolId]);
    setToolIds(saved);
    return { added: true, limitReached: false };
  }, [tenantId, userId]);

  const resetTools = useCallback(() => {
    const saved = saveFrequentToolIds(tenantId, userId, DEFAULT_FREQUENT_TOOL_IDS);
    setToolIds(saved);
    return saved;
  }, [tenantId, userId]);

  return {
    toolIds,
    setToolIds: setIds,
    toggleTool,
    resetTools
  };
};
