import { AppUser, Invoice, TenantUserRole, UserPermission } from '../types';
import { HabinoAuthEngine } from './authEngine';
import { fromPostgresDate, gregorianToJalali } from './dateUtils';

export type DashboardWidgetId =
  | 'role_summary'
  | 'frequent_tools'
  | 'sales'
  | 'cost_of_sales'
  | 'profit'
  | 'treasury'
  | 'financial_health'
  | 'monthly_analytics'
  | 'bank_accounts'
  | 'projects'
  | 'inventory_monitor'
  | 'checks_monitor'
  | 'cashier_sales_monitor'
  | 'my_today_sales'
  | 'recent_invoices'
  | 'audit_monitor';

export interface DashboardWidgetDefinition {
  id: DashboardWidgetId;
  titleFa: string;
  category: 'kpi' | 'chart' | 'monitor' | 'operations';
  requiredPermissions: UserPermission[];
  defaultRoles: TenantUserRole[];
  permissionMode?: 'all' | 'any';
}

const ALL_TENANT_ROLES: TenantUserRole[] = [
  'tenant_owner',
  'tenant_accountant',
  'tenant_cashier',
  'tenant_inventory',
  'tenant_auditor'
];

export const DASHBOARD_WIDGET_REGISTRY: DashboardWidgetDefinition[] = [
  { id: 'role_summary', titleFa: 'نمای اختصاصی نقش', category: 'operations', requiredPermissions: [], defaultRoles: ALL_TENANT_ROLES },
  { id: 'frequent_tools', titleFa: 'ابزارهای پرکاربرد', category: 'operations', requiredPermissions: [], defaultRoles: ALL_TENANT_ROLES },
  { id: 'sales', titleFa: 'فروش و درآمد دوره', category: 'kpi', requiredPermissions: ['accounting:manage_invoices', 'accounting:view_reports'], defaultRoles: ['tenant_owner', 'tenant_accountant', 'tenant_cashier', 'tenant_auditor'], permissionMode: 'any' },
  { id: 'cost_of_sales', titleFa: 'بهای تمام‌شده فروش', category: 'kpi', requiredPermissions: ['accounting:view_profit'], defaultRoles: ['tenant_owner', 'tenant_accountant', 'tenant_auditor'] },
  { id: 'profit', titleFa: 'سود و حاشیه سود', category: 'kpi', requiredPermissions: ['accounting:view_profit'], defaultRoles: ['tenant_owner', 'tenant_accountant', 'tenant_auditor'] },
  { id: 'treasury', titleFa: 'موجودی صندوق و بانک‌ها', category: 'kpi', requiredPermissions: ['accounting:view_reports'], defaultRoles: ['tenant_owner', 'tenant_accountant', 'tenant_auditor'] },
  { id: 'financial_health', titleFa: 'نسبت‌های سلامت مالی', category: 'monitor', requiredPermissions: ['accounting:view_reports', 'accounting:view_profit'], defaultRoles: ['tenant_owner', 'tenant_accountant', 'tenant_auditor'] },
  { id: 'monthly_analytics', titleFa: 'نمودار تحلیل ماهانه', category: 'chart', requiredPermissions: ['accounting:view_reports', 'accounting:view_profit'], defaultRoles: ['tenant_owner', 'tenant_accountant', 'tenant_auditor'] },
  { id: 'bank_accounts', titleFa: 'وضعیت حساب‌های بانکی', category: 'monitor', requiredPermissions: ['accounting:view_reports'], defaultRoles: ['tenant_owner', 'tenant_accountant', 'tenant_auditor'] },
  { id: 'projects', titleFa: 'پروژه‌های جاری', category: 'monitor', requiredPermissions: ['accounting:access_ledger'], defaultRoles: ['tenant_owner', 'tenant_accountant'] },
  { id: 'inventory_monitor', titleFa: 'موجودی و کمبود کالا', category: 'monitor', requiredPermissions: ['inventory:manage_stock'], defaultRoles: ['tenant_owner', 'tenant_inventory'] },
  { id: 'checks_monitor', titleFa: 'چک‌های در جریان', category: 'monitor', requiredPermissions: ['accounting:manage_checks', 'accounting:view_reports'], defaultRoles: ['tenant_owner', 'tenant_accountant', 'tenant_cashier', 'tenant_auditor'], permissionMode: 'any' },
  { id: 'cashier_sales_monitor', titleFa: 'فروش روزانه و هفتگی', category: 'monitor', requiredPermissions: ['accounting:manage_invoices'], defaultRoles: ['tenant_owner', 'tenant_cashier'] },
  { id: 'my_today_sales', titleFa: 'فروش امروز من', category: 'operations', requiredPermissions: ['accounting:manage_invoices'], defaultRoles: ['tenant_cashier'] },
  { id: 'recent_invoices', titleFa: 'آخرین فاکتورها', category: 'operations', requiredPermissions: ['accounting:manage_invoices'], defaultRoles: ['tenant_owner', 'tenant_accountant', 'tenant_cashier'] },
  { id: 'audit_monitor', titleFa: 'سلامت تراز و اسناد', category: 'monitor', requiredPermissions: ['accounting:view_reports', 'accounting:access_ledger'], defaultRoles: ['tenant_accountant', 'tenant_auditor'] }
];

export interface DashboardLayout {
  visibleWidgetIds: DashboardWidgetId[];
  order: DashboardWidgetId[];
}

export const resolveDashboardWidgets = (
  user: AppUser | null,
  roleTemplates?: Partial<Record<TenantUserRole, string[]>>
): DashboardWidgetDefinition[] => {
  if (!user || !ALL_TENANT_ROLES.includes(user.role as TenantUserRole)) return [];
  const roleTemplate = roleTemplates?.[user.role as TenantUserRole];

  return DASHBOARD_WIDGET_REGISTRY.filter(widget => {
    const roleAllowed = roleTemplate
      ? roleTemplate.includes(widget.id)
      : widget.defaultRoles.includes(user.role as TenantUserRole);
    const permissionsAllowed = widget.requiredPermissions.length === 0 ||
      (widget.permissionMode === 'any'
        ? widget.requiredPermissions.some(permission => HabinoAuthEngine.hasPermission(user, permission))
        : widget.requiredPermissions.every(permission => HabinoAuthEngine.hasPermission(user, permission)));
    return roleAllowed && permissionsAllowed;
  });
};

export const createDefaultDashboardLayout = (
  availableWidgets: DashboardWidgetDefinition[]
): DashboardLayout => {
  const ids = availableWidgets.map(widget => widget.id);
  return { visibleWidgetIds: ids, order: ids };
};

export const sanitizeDashboardLayout = (
  layout: Partial<DashboardLayout> | null | undefined,
  availableWidgets: DashboardWidgetDefinition[]
): DashboardLayout => {
  const availableIds = availableWidgets.map(widget => widget.id);
  const availableSet = new Set(availableIds);
  const ordered = Array.isArray(layout?.order)
    ? layout.order.filter((id): id is DashboardWidgetId => availableSet.has(id))
    : [];
  const visible = Array.isArray(layout?.visibleWidgetIds)
    ? layout.visibleWidgetIds.filter((id): id is DashboardWidgetId => availableSet.has(id))
    : availableIds;
  return {
    visibleWidgetIds: [...new Set(visible)],
    order: [...new Set([...ordered, ...availableIds])]
  };
};

export interface CashierSalesSummary {
  todayTotal: number;
  sevenDayTotal: number;
  todayInvoiceCount: number;
}

const toJalaliDateKey = (date: Date): string => {
  const { jy, jm, jd } = gregorianToJalali(date.getFullYear(), date.getMonth() + 1, date.getDate());
  return `${jy}/${String(jm).padStart(2, '0')}/${String(jd).padStart(2, '0')}`;
};

export const calculateCashierSalesSummary = (
  invoices: Invoice[],
  referenceDate: Date = new Date()
): CashierSalesSummary => {
  const todayKey = toJalaliDateKey(referenceDate);
  const sevenDaysAgo = new Date(referenceDate);
  sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 6);
  const startKey = toJalaliDateKey(sevenDaysAgo);
  const validInvoices = invoices.filter(invoice =>
    !invoice.is_deleted &&
    invoice.status !== 'cancelled' &&
    invoice.status !== 'draft' &&
    (invoice.type === 'sale' || invoice.type === 'service')
  );
  const todayInvoices = validInvoices.filter(invoice =>
    fromPostgresDate(invoice.date || invoice.created_at || invoice.updated_at) === todayKey
  );
  const weekInvoices = validInvoices.filter(invoice => {
    const dateKey = fromPostgresDate(invoice.date || invoice.created_at || invoice.updated_at);
    return dateKey >= startKey && dateKey <= todayKey;
  });

  return {
    todayTotal: todayInvoices.reduce((total, invoice) => total + Math.max(0, Number(invoice.grandTotal) || 0), 0),
    sevenDayTotal: weekInvoices.reduce((total, invoice) => total + Math.max(0, Number(invoice.grandTotal) || 0), 0),
    todayInvoiceCount: todayInvoices.length
  };
};

export const calculateMyTodaySales = (
  invoices: Invoice[],
  userId: string,
  referenceDate: Date = new Date()
) => {
  const todayKey = toJalaliDateKey(referenceDate);
  const mine = invoices.filter(invoice =>
    !invoice.is_deleted &&
    invoice.status !== 'cancelled' &&
    invoice.status !== 'draft' &&
    (invoice.type === 'sale' || invoice.type === 'service') &&
    (invoice.createdByUserId || invoice.metadata?.createdByUserId) === userId &&
    fromPostgresDate(invoice.date || invoice.created_at || invoice.updated_at) === todayKey
  );
  return {
    invoices: mine,
    count: mine.length,
    total: mine.reduce((sum, invoice) => sum + Math.max(0, Number(invoice.grandTotal) || 0), 0),
    paid: mine.reduce((sum, invoice) => sum + Math.max(0, Number(invoice.amountPaid) || 0), 0),
    credit: mine.reduce((sum, invoice) => sum + Math.max(0, Number(invoice.remainingAmount) || 0), 0)
  };
};
