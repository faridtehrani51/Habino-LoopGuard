import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useAccounting } from '../lib/store';
import { formatCurrency, toPersianDigits } from '../lib/currencyUtils';
import {
  TrendingUp,
  TrendingDown,
  BarChart3,
  FileText,
  CreditCard,
  Users,
  AlertCircle,
  Sparkles,
  ArrowUpRight,
  ArrowDownRight,
  ShieldCheck,
  Percent,
  Layers,
  Activity,
  ChevronLeft,
  Info,
  Trash2,
  CheckCircle2,
  RotateCcw,
  AlertTriangle,
  Key,
  X,
  BookOpen,
  MessageSquare,
  Pin,
  SlidersHorizontal,
  Check
} from 'lucide-react';
import { getCashflowInsights } from '../services/geminiService';
import { calculateAccountingCycle, calculateInvoiceNetSalesAmount } from '../lib/financialAccountingEngine';
import { TenantWorkflowWelcomeModal } from './TenantWorkflowWelcomeModal';
import { fromPostgresDate } from '../lib/dateUtils';
import { isModuleRelevantToGuild } from '../lib/moduleVisibility';
import { getTransactionPurpose } from '../lib/transactionAccounting';
import { loadEquityRecords } from '../lib/equityRepository';
import { resolveExpenseCategoryColors } from '../lib/expenseChartAppearance';
import { validateFixedAssetOpeningRegister } from '../lib/openingPeriodValidation';
import { getRoleAwareDashboardSubtitle, getTimeOfDayGreeting } from '../lib/timeGreeting';
import { FieldHelpTooltip } from './common/FieldHelpTooltip';
import { FixedAssetRecord, TenantUserRole } from '../types';
import {
  DASHBOARD_WIDGET_REGISTRY,
  DashboardLayout,
  DashboardWidgetId,
  calculateCashierSalesSummary,
  calculateMyTodaySales,
  createDefaultDashboardLayout,
  resolveDashboardWidgets,
  sanitizeDashboardLayout
} from '../lib/dashboardWidgetsEngine';
import {
  FREQUENT_TOOL_CATALOG,
  MAX_FREQUENT_TOOLS,
  resolveVisibleFrequentTools,
  useFrequentTools
} from '../lib/frequentTools';
import {
  ResponsiveContainer,
  ComposedChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  PieChart,
  Pie,
  Cell
} from 'recharts';
import { BankLogo } from './common/BankLogo';
import { ModalPortal } from './common/ModalPortal';
import { computeMultiColumnTrialBalance } from '../lib/trialBalanceEngine';

export const Dashboard: React.FC<{
  onNavigate: (tab: string) => void;
  onLaunchFrequentTool?: (toolId: string) => void;
}> = ({ onNavigate, onLaunchFrequentTool }) => {
  const {
    invoices,
    checks,
    transactions,
    clients,
    inventory,
    projects,
    bankAccounts,
    installments,
    accountingEntries,
    settings,
    activeTenant,
    currentUser,
    impersonationSession,
    canAccessModule,
    hasPermission,
    updateTenantRoleDashboardWidgetTemplates,
    updateSettings,
    reconcileLedgerAndOpeningBalances,
    executeFactoryReset
  } = useAccounting();
  const isReadOnlyImpersonation = impersonationSession?.isActive === true && impersonationSession.readOnly;
  const canShowModule = (moduleId: string): boolean =>
    canAccessModule(moduleId).allowed &&
    isModuleRelevantToGuild(moduleId, activeTenant?.guildType);
  const canManageWorkspace = currentUser?.role === 'super_admin' ||
    hasPermission('tenant:manage_settings');
  const { toolIds: frequentToolIds, toggleTool: toggleFrequentTool, resetTools: resetFrequentTools } =
    useFrequentTools(activeTenant?.id, currentUser?.id);
  const visibleFrequentTools = resolveVisibleFrequentTools(frequentToolIds, {
    canAccessModule: moduleId => canAccessModule(moduleId),
    isReadOnly: isReadOnlyImpersonation,
    guildType: activeTenant?.guildType
  });
  const customizableFrequentCatalog = FREQUENT_TOOL_CATALOG.filter(tool =>
    (!isReadOnlyImpersonation || !tool.requiresWrite) &&
    canAccessModule(tool.targetModuleId).allowed &&
    isModuleRelevantToGuild(tool.targetModuleId, activeTenant?.guildType)
  );
  const [showFrequentCustomizer, setShowFrequentCustomizer] = useState(false);
  const [frequentLimitWarning, setFrequentLimitWarning] = useState(false);
  const [localHour, setLocalHour] = useState(() => new Date().getHours());
  const [insights, setInsights] = useState<string>('');
  const [loadingInsights, setLoadingInsights] = useState<boolean>(false);
  const [showPnlDetails, setShowPnlDetails] = useState<boolean>(false);
  const [showResetModal, setShowResetModal] = useState<boolean>(false);
  const [resetMode, setResetMode] = useState<'preserve_inventory' | 'full'>('preserve_inventory');
  const [isResetting, setIsResetting] = useState<boolean>(false);
  const [resetNotice, setResetNotice] = useState<string | null>(null);
  const [resetNoticeKind, setResetNoticeKind] = useState<'success' | 'error' | 'warning'>('success');
  const [confirmPhraseInput, setConfirmPhraseInput] = useState<string>('');
  const [acknowledgedRisk, setAcknowledgedRisk] = useState<boolean>(false);
  const [resetProgressStep, setResetProgressStep] = useState<string>('');
  const [showWelcomeGuide, setShowWelcomeGuide] = useState<boolean>(false);
  const [isPostResetGuide, setIsPostResetGuide] = useState<boolean>(false);
  const [showDashboardCustomizer, setShowDashboardCustomizer] = useState(false);
  const [dashboardLayoutError, setDashboardLayoutError] = useState<string | null>(null);
  const [dashboardPolicyRole, setDashboardPolicyRole] = useState<TenantUserRole>('tenant_cashier');
  const [dashboardPolicyDraft, setDashboardPolicyDraft] = useState<DashboardWidgetId[]>([]);
  const [dashboardPolicySaving, setDashboardPolicySaving] = useState(false);
  const [dashboardPolicyError, setDashboardPolicyError] = useState<string | null>(null);
  const dashboardWidgets = useMemo(
    () => resolveDashboardWidgets(currentUser, activeTenant?.metadata?.roleDashboardWidgetTemplates),
    [currentUser, activeTenant?.metadata?.roleDashboardWidgetTemplates]
  );
  const dashboardLayoutKey = `habino_dashboard_layout:${activeTenant?.id || 'unknown'}:${currentUser?.id || 'anonymous'}`;
  const [dashboardLayout, setDashboardLayout] = useState<DashboardLayout>(() =>
    createDefaultDashboardLayout(dashboardWidgets)
  );
  const dashboardWidgetIds = useMemo(
    () => new Set(dashboardWidgets.map(widget => widget.id)),
    [dashboardWidgets]
  );
  const roleDashboardTemplates = activeTenant?.metadata?.roleDashboardWidgetTemplates || {};
  const defaultPolicyWidgetIds = (role: TenantUserRole) => DASHBOARD_WIDGET_REGISTRY
    .filter(widget => widget.defaultRoles.includes(role))
    .map(widget => widget.id);

  useEffect(() => {
    let storedLayout: Partial<DashboardLayout> | null = null;
    try {
      const saved = window.localStorage.getItem(dashboardLayoutKey);
      storedLayout = saved ? JSON.parse(saved) as Partial<DashboardLayout> : null;
    } catch {
      setDashboardLayoutError('تنظیمات چیدمان داشبورد خوانده نشد؛ چیدمان پیش‌فرض نمایش داده می‌شود.');
    }
    setDashboardLayout(sanitizeDashboardLayout(storedLayout, dashboardWidgets));
  }, [dashboardLayoutKey, dashboardWidgets]);

  useEffect(() => {
    const savedPolicy = roleDashboardTemplates[dashboardPolicyRole];
    setDashboardPolicyDraft(savedPolicy
      ? savedPolicy.filter((id): id is DashboardWidgetId => DASHBOARD_WIDGET_REGISTRY.some(widget => widget.id === id))
      : defaultPolicyWidgetIds(dashboardPolicyRole));
  }, [dashboardPolicyRole, activeTenant?.metadata?.roleDashboardWidgetTemplates]);

  const persistDashboardLayout = (nextLayout: DashboardLayout) => {
    const safeLayout = sanitizeDashboardLayout(nextLayout, dashboardWidgets);
    try {
      window.localStorage.setItem(dashboardLayoutKey, JSON.stringify(safeLayout));
      setDashboardLayout(safeLayout);
      setDashboardLayoutError(null);
    } catch {
      setDashboardLayoutError('ذخیره تنظیمات چیدمان داشبورد انجام نشد.');
    }
  };
  const isDashboardWidgetVisible = (widgetId: DashboardWidgetId): boolean =>
    dashboardWidgetIds.has(widgetId) && dashboardLayout.visibleWidgetIds.includes(widgetId);
  const dashboardWidgetOrder = (widgetId: DashboardWidgetId): number => {
    const index = dashboardLayout.order.indexOf(widgetId);
    return index < 0 ? DASHBOARD_WIDGET_REGISTRY.findIndex(widget => widget.id === widgetId) : index;
  };
  const moveDashboardWidget = (widgetId: DashboardWidgetId, offset: -1 | 1) => {
    const orderedVisible = dashboardLayout.order.filter(id =>
      dashboardWidgetIds.has(id) && dashboardLayout.visibleWidgetIds.includes(id)
    );
    const from = orderedVisible.indexOf(widgetId);
    const to = from + offset;
    if (from < 0 || to < 0 || to >= orderedVisible.length) return;
    [orderedVisible[from], orderedVisible[to]] = [orderedVisible[to], orderedVisible[from]];
    const hiddenIds = dashboardLayout.order.filter(id => !orderedVisible.includes(id));
    persistDashboardLayout({ ...dashboardLayout, order: [...orderedVisible, ...hiddenIds] });
  };
  const toggleDashboardWidget = (widgetId: DashboardWidgetId) => {
    const visible = new Set(dashboardLayout.visibleWidgetIds);
    if (visible.has(widgetId)) visible.delete(widgetId);
    else visible.add(widgetId);
    persistDashboardLayout({ ...dashboardLayout, visibleWidgetIds: [...visible] });
  };
  const saveDashboardPolicy = async () => {
    setDashboardPolicySaving(true);
    setDashboardPolicyError(null);
    try {
      await updateTenantRoleDashboardWidgetTemplates({
        ...roleDashboardTemplates,
        [dashboardPolicyRole]: dashboardPolicyDraft
      });
    } catch (error) {
      setDashboardPolicyError(error instanceof Error ? error.message : 'ذخیره الگوی داشبورد ناموفق بود.');
    } finally {
      setDashboardPolicySaving(false);
    }
  };
  const openingStartInitiatedRef = useRef(false);

  useEffect(() => {
    const updateLocalHour = () => setLocalHour(new Date().getHours());
    const intervalId = window.setInterval(updateLocalHour, 60_000);
    return () => window.clearInterval(intervalId);
  }, []);

  useEffect(() => {
    const handleFrequentToolShortcut = (event: KeyboardEvent) => {
      if (!event.altKey || !/^[1-6]$/.test(event.key)) return;
      const target = event.target;
      if (target instanceof HTMLElement && (
        target.isContentEditable ||
        target.closest('input, textarea, select, [contenteditable="true"], [role="textbox"]')
      )) return;
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;

      const tool = visibleFrequentTools[Number(event.key) - 1];
      if (!tool) return;
      event.preventDefault();
      if (onLaunchFrequentTool) onLaunchFrequentTool(tool.id);
      else onNavigate(tool.targetModuleId);
    };

    document.addEventListener('keydown', handleFrequentToolShortcut);
    return () => document.removeEventListener('keydown', handleFrequentToolShortcut);
  }, [onLaunchFrequentTool, onNavigate, visibleFrequentTools]);

  const showResetNotice = (message: string, kind: 'success' | 'error' | 'warning') => {
    setResetNotice(message);
    setResetNoticeKind(kind);
  };

  const activeProjects = projects.filter(project => project.status !== 'completed');
  const openingStatusForGuide = settings.openingPeriodStatus === 'completed' &&
    settings.openingPeriodStandardVersion !== 2
    ? undefined
    : settings.openingPeriodStatus;

  useEffect(() => {
    // Welcome guide only for the current tenant's actual opening-period state.
    // Do not show it for fresh tenants or when another tenant was reset.
    if (settings.openingPeriodStatus === 'completed' && settings.openingPeriodStandardVersion === 2) {
      setShowWelcomeGuide(false);
      return;
    }
    if (settings.openingPeriodStatus === 'completed') {
      setShowWelcomeGuide(true);
      return;
    }
    if (settings.openingPeriodStatus === 'in_progress') {
      if (!openingStartInitiatedRef.current) {
        setShowWelcomeGuide(true);
      }
      return;
    }
    setShowWelcomeGuide(false);
  }, [settings.openingPeriodStatus, settings.openingPeriodStandardVersion]);

  const handleStartOpeningPeriod = async () => {
    if (settings.openingPeriodStatus === 'completed' && settings.openingPeriodStandardVersion === 2) return;
    openingStartInitiatedRef.current = true;
    try {
      const result = await updateSettings({ openingPeriodStatus: 'in_progress' });
      if (!result.success) {
        throw new Error(result.message || 'شروع عملیات اول دوره ذخیره نشد.');
      }
    } catch (error) {
      openingStartInitiatedRef.current = false;
      throw error;
    }
  };

  const handleFinishOpeningPeriod = async () => {
    const invalidInventory = inventory.filter(item => {
      const stock = Number(item.stock);
      const buyPrice = Number(item.buyPrice);
      return item.type !== 'service' &&
        (!Number.isFinite(stock) || stock < 0 || (stock > 0 && (!Number.isFinite(buyPrice) || buyPrice <= 0)));
    });
    if (invalidInventory.length > 0) {
      const names = invalidInventory.slice(0, 3).map(item => item.name).join('، ');
      throw new Error(`برای کالاهای دارای موجودی، تعداد معتبر و بهای خرید مثبت ثبت کنید: ${names}`);
    }

    const invalidBankAccounts = bankAccounts.filter(account => {
      const balance = Number(account.balance ?? 0);
      return !Number.isFinite(balance) || balance < 0;
    });
    if (invalidBankAccounts.length > 0) {
      const names = invalidBankAccounts.slice(0, 3).map(account => account.bankName).join('، ');
      throw new Error(`مانده نقد و بانک باید عدد معتبر و نامنفی باشد: ${names}`);
    }

    const openingTenantId = activeTenant?.id && activeTenant.id !== 'all'
      ? activeTenant.id
      : currentUser?.tenantId || 'tenant-main';
    const fixedAssets = await loadEquityRecords<FixedAssetRecord>('fixedAssets', openingTenantId);
    const fixedAssetErrors = validateFixedAssetOpeningRegister(accountingEntries, fixedAssets);
    if (fixedAssetErrors.length > 0) {
      throw new Error(fixedAssetErrors.join('\n'));
    }

    const report = reconcileLedgerAndOpeningBalances();
    if (report.openingWorkflowErrors?.length) {
      throw new Error(report.openingWorkflowErrors.join('\n'));
    }
    if (!report.isBalanced) {
      throw new Error('تراز افتتاحیه متوازن نیست. اطلاعات و مانده‌های ثبت‌شده را بررسی و دوباره تلاش کنید.');
    }
    const result = await updateSettings({ openingPeriodStatus: 'completed', openingPeriodStandardVersion: 2 });
    if (!result.success) {
      throw new Error(result.message || 'پایان عملیات اول دوره ذخیره نشد.');
    }
    setIsPostResetGuide(false);
    setShowWelcomeGuide(false);
  };

  const handleConfirmFactoryReset = async () => {
    const trimmedPhrase = confirmPhraseInput.trim();
    if (trimmedPhrase !== 'حذف داده‌های مالی' && trimmedPhrase.toUpperCase() !== 'RESET') {
      showResetNotice('خطای امنیتی: لطفاً عبارت «حذف داده‌های مالی» یا «RESET» را جهت تأیید تایپ فرمایید.', 'warning');
      return;
    }

    if (!acknowledgedRisk) {
      showResetNotice('لطفاً گزینه پذیرش مسئولیت انهدام دائمی داده‌ها را علامت بزنید.', 'warning');
      return;
    }

    setIsResetting(true);
    setResetProgressStep('در حال ابطال صف‌های آفلاین و پاکسازی کش محلی...');
    let completedResetMessage = '';
    try {
      setTimeout(() => {
        setResetProgressStep('در حال پاکسازی و همگام‌سازی نهایی با سرور...');
      }, 700);

      const res = await executeFactoryReset(resetMode, trimmedPhrase);
      if (!res.success) {
        showResetNotice(`ریست انجام نشد و داده‌های این دستگاه پاک نشده‌اند. ${res.message}`, 'error');
        return;
      }
      completedResetMessage = res.message;
      showResetNotice(res.message, 'success');
      setShowResetModal(false);
      setConfirmPhraseInput('');
      setAcknowledgedRisk(false);
      openingStartInitiatedRef.current = false;
      setTimeout(() => setResetNotice(null), 10000);

      const openingStatus = await updateSettings({ openingPeriodStatus: 'in_progress' });
      if (!openingStatus.success) {
        showResetNotice(`${res.message} توجه: وضعیت شروع دوره مالی ذخیره نشد. ${openingStatus.message || ''}`, 'warning');
        return;
      }
      setResetProgressStep('');
      setIsPostResetGuide(true);
      setShowWelcomeGuide(true);
    } catch (e: any) {
      showResetNotice(
        completedResetMessage
          ? `ریست فکتوری با موفقیت انجام شد. ${completedResetMessage} توجه: مرحله بعدی کامل نشد. ${e?.message || 'خطای سیستمی'}`
          : `خطا در بازنشانی کارخانه: ${e?.message || 'خطای سیستمی'}`,
        completedResetMessage ? 'warning' : 'error'
      );
    } finally {
      setIsResetting(false);
      setResetProgressStep('');
    }
  };

  // ۱. اجرای موتور جامع حسابداری استاندارد دوبل (Single Source of Financial Truth)
  const accounting = React.useMemo(() => {
    return calculateAccountingCycle({
      invoices,
      transactions,
      inventory,
      projects,
      checks,
      bankAccounts,
      clients,
      installments,
      accountingEntries
    });
  }, [invoices, transactions, inventory, projects, checks, bankAccounts, clients, installments, accountingEntries]);

  const { pnl, balanceSheet, ratios, cashFlow } = accounting;
  const cashierSalesSummary = useMemo(
    () => calculateCashierSalesSummary(invoices),
    [invoices]
  );
  const myTodaySales = useMemo(
    () => calculateMyTodaySales(invoices, currentUser?.id || ''),
    [invoices, currentUser?.id]
  );
  const auditTrialBalance = useMemo(
    () => computeMultiColumnTrialBalance({ entries: accountingEntries, mode: '6_col', level: 'group' }),
    [accountingEntries]
  );

  const lowStockInventory = React.useMemo(() => inventory
    .filter(item => (item.type || 'good') === 'good' &&
      Number.isFinite(Number(item.stock)) &&
      Number(item.stock) <= Math.max(0, Number(item.minStock) || 0))
    .sort((left, right) => Number(left.stock) - Number(right.stock))
    .slice(0, 5), [inventory]);

  const recentInventoryTurnover = React.useMemo(() => {
    const recentInvoices = invoices
      .filter(invoice =>
        !invoice.is_deleted &&
        invoice.status !== 'cancelled' &&
        invoice.status !== 'draft' &&
        (invoice.type === 'sale' || invoice.type === 'service') &&
        (!activeTenant?.id || !invoice.tenantId || invoice.tenantId === activeTenant.id)
      )
      .sort((left, right) =>
        String(right.created_at || right.updated_at || right.date)
          .localeCompare(String(left.created_at || left.updated_at || left.date))
      )
      .slice(0, 100);
    const quantities = new Map<string, number>();

    recentInvoices.forEach(invoice => {
      invoice.items.forEach(line => {
        const matchedItem = inventory.find(item =>
          (line.itemId && item.id === line.itemId) ||
          (line.description && item.name.trim().toLowerCase() === line.description.trim().toLowerCase())
        );
        if (!matchedItem) return;
        quantities.set(matchedItem.id, (quantities.get(matchedItem.id) || 0) + Math.max(0, Number(line.quantity) || 0));
      });
    });

    return [...quantities.entries()]
      .map(([itemId, quantity]) => ({
        item: inventory.find(item => item.id === itemId),
        quantity
      }))
      .filter((entry): entry is { item: typeof inventory[number]; quantity: number } => Boolean(entry.item))
      .sort((left, right) => right.quantity - left.quantity)
      .slice(0, 5);
  }, [invoices, inventory, activeTenant?.id]);

  const tradeLedgerSummary = React.useMemo(() => {
    const totals = accountingEntries.reduce((summary, entry) => {
      const debit = Number(entry.debit) || 0;
      const credit = Number(entry.credit) || 0;
      summary.debit += debit;
      summary.credit += credit;
      if (entry.accountCode.startsWith('102')) summary.receivables += debit - credit;
      if (entry.accountCode.startsWith('201')) summary.payables += credit - debit;
      return summary;
    }, { debit: 0, credit: 0, receivables: 0, payables: 0 });
    const difference = Math.round((totals.debit - totals.credit) * 100) / 100;
    return {
      receivables: Math.max(0, totals.receivables),
      payables: Math.max(0, totals.payables),
      difference
    };
  }, [accountingEntries]);

  // Monthly financial aggregation for Recharts preview widget (تنها با داده‌های واقعی و بدون داده‌های کاذب)
  const monthlyStats = React.useMemo(() => {
    const persianMonthNames = [
      'فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور',
      'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'
    ];
    const data = persianMonthNames.map((name, idx) => ({
      name,
      monthIndex: idx + 1,
      income: 0,
      cogs: 0,
      expense: 0,
      netProfit: 0,
    }));

    invoices.forEach(inv => {
      if (inv.is_deleted || inv.status === 'cancelled' || inv.status === 'draft') return;
      if (
        inv.type !== 'sale' &&
        inv.type !== 'service' &&
        inv.type !== 'sale_return'
      ) return;
      let mIdx = -1;
      const normalizedDate = fromPostgresDate(inv.date);
      if (normalizedDate) {
        const match = normalizedDate.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
        if (match) {
          mIdx = parseInt(match[2], 10) - 1;
        }
      }
      if (mIdx >= 0 && mIdx < 12) {
        const isSalesReturn = inv.type === 'sale_return';
        data[mIdx].income += calculateInvoiceNetSalesAmount(inv) * (isSalesReturn ? -1 : 1);

        if (inv.items && inv.items.length > 0) {
          inv.items.forEach(it => {
            const qty = Number(it.quantity) || 0;
            const matchedInv = inventory.find(item =>
              (it.itemId && item.id === it.itemId) ||
              (item.name && it.description && item.name.trim().toLowerCase() === it.description.trim().toLowerCase())
            );
            const unitBuy = Number(it.metadata?.buyPrice) || Number(matchedInv?.buyPrice) || 0;
            data[mIdx].cogs += qty * unitBuy * (isSalesReturn ? -1 : 1);
          });
        }
      }
    });

    transactions.forEach(tx => {
      let mIdx = -1;
      const normalizedDate = fromPostgresDate(tx.date);
      if (normalizedDate) {
        const match = normalizedDate.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
        if (match) {
          mIdx = parseInt(match[2], 10) - 1;
        }
      }
      if (mIdx >= 0 && mIdx < 12) {
        const purpose = getTransactionPurpose(tx);
        if (purpose === 'expense' && !tx.relatedInvoiceId) {
          data[mIdx].expense += (Number(tx.amount) || 0);
        } else if (purpose === 'revenue' && !tx.relatedInvoiceId) {
          data[mIdx].income += (Number(tx.amount) || 0);
        }
      }
    });

    data.forEach(item => {
      // سود خالص ماهانه بر اساس استاندارد: فروش منهای بهای تمام‌شده منهای هزینه‌های جاری
      item.netProfit = item.income - item.cogs - item.expense;
    });

    // به هیچ وجه داده‌های تستی تزریق نمی‌شود. داده‌های واقعی سال جاری برگردانده می‌شوند.
    return data;
  }, [invoices, transactions, inventory]);

  const expenseCategories = React.useMemo(() => {
    const totals = new Map<string, number>();
    transactions.forEach(tx => {
      if (getTransactionPurpose(tx) !== 'expense' || tx.relatedInvoiceId) return;
      const label = tx.category?.trim() || 'سایر هزینه‌ها';
      totals.set(label, (totals.get(label) || 0) + (Number(tx.amount) || 0));
    });

    const entries = Array.from(totals.entries())
      .map(([name, value]) => ({ name, value }))
      .filter(item => item.value > 0)
      .sort((a, b) => b.value - a.value);

    return entries.length > 0
      ? entries.slice(0, 6)
      : [{ name: 'بدون هزینه ثبت‌شده', value: 1 }];
  }, [transactions]);
  const expenseCategoryColors = React.useMemo(
    () => resolveExpenseCategoryColors(expenseCategories),
    [expenseCategories]
  );
  const expenseChartTotal = expenseCategories.reduce(
    (total, item) => item.name === 'بدون هزینه ثبت‌شده' ? total : total + item.value,
    0
  );

  useEffect(() => {
    const fetchInsights = async () => {
      setLoadingInsights(true);
      const res = await getCashflowInsights({
        totalIncome: pnl.netSales + pnl.otherIncomes,
        cogs: pnl.totalCogs,
        grossProfit: pnl.grossProfit,
        totalExpense: pnl.operatingExpenses,
        netProfit: pnl.netProfit,
        currentRatio: ratios.currentRatio,
        pendingReceivableChecks: cashFlow.pendingIncomingChecks,
        pendingPayableChecks: cashFlow.pendingOutgoingChecks,
        futureBalance: cashFlow.predictive30DayCash,
        totalInvoices: invoices.length,
        totalClients: clients.length
      });
      setInsights(res.insights);
      setLoadingInsights(false);
    };
    fetchInsights();
  }, [pnl.netProfit, cashFlow.predictive30DayCash]);

  return (
    <div className="flex flex-col gap-4 rounded-2xl bg-[var(--habino-canvas)] p-2 sm:p-3 pb-6 text-[var(--habino-ink)]" id="dashboard-container">
      {/* Header & Primary Daily Actions */}
      <div style={{ order: -20 }} className="rounded-2xl border border-[var(--habino-border)] bg-[var(--habino-surface)] px-4 py-3.5 sm:px-5 sm:py-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            {currentUser?.avatarUrl ? (
              <img
                src={currentUser.avatarUrl}
                alt=""
                className="hidden h-10 w-10 rounded-full object-cover sm:block"
              />
            ) : (
              <div className="hidden h-10 w-10 items-center justify-center rounded-full bg-[var(--habino-accent)] text-sm font-black text-[var(--habino-accent-contrast)] sm:flex">
                {(currentUser?.fullName || 'کاربر').trim().charAt(0)}
              </div>
            )}
            <div>
              <h1 className="text-lg sm:text-xl font-black tracking-tight text-[var(--habino-ink)]" id="dashboard-title">
                {getTimeOfDayGreeting(localHour)}، {currentUser?.fullName || 'کاربر هابینو'}! 👋
              </h1>
              <p className="text-xs text-[var(--habino-ink-muted)] mt-0.5">
                {getRoleAwareDashboardSubtitle(currentUser?.role, localHour)}
              </p>
            </div>
          </div>
          {dashboardWidgets.length > 0 && !isReadOnlyImpersonation && <button
            type="button"
            id="customize-dashboard-btn"
            onClick={() => {
              setDashboardLayoutError(null);
              setDashboardPolicyError(null);
              setShowDashboardCustomizer(true);
            }}
            className="inline-flex items-center gap-2 rounded-xl border border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] px-3 py-2 text-xs font-bold text-[var(--habino-ink)] transition-colors hover:border-[var(--habino-accent)] cursor-pointer"
          >
            <SlidersHorizontal className="h-4 w-4 text-[var(--habino-accent)]" />
            شخصی‌سازی داشبورد من
          </button>}
        </div>

        {(canShowModule('analytics') || canShowModule('reports') || canShowModule('crm') || canManageWorkspace) && (
          <div className="mt-3 pt-2.5 border-t border-[var(--habino-border)] flex flex-wrap items-center gap-3 text-xs">
            {canShowModule('reports') && (
              <button
                onClick={() => onNavigate('reports')}
                className="inline-flex items-center gap-1.5 text-[var(--habino-ink-muted)] hover:text-[var(--habino-accent)] font-medium transition-colors cursor-pointer"
                id="quick-reports-btn"
              >
                <FileText className="w-3.5 h-3.5 text-[var(--habino-accent)]" />
                <span>صورت سود و زیان</span>
              </button>
            )}
            {canShowModule('analytics') && (
              <button
                onClick={() => onNavigate('analytics')}
                className="inline-flex items-center gap-1.5 text-[var(--habino-ink-muted)] hover:text-[var(--habino-accent)] font-medium transition-colors cursor-pointer"
                id="quick-analytics-btn"
              >
                <BarChart3 className="w-3.5 h-3.5 text-[var(--habino-accent)]" />
                <span>تحلیل ماهانه</span>
              </button>
            )}
            {canShowModule('crm') && (
              <button
                type="button"
                onClick={() => onNavigate('crm')}
                className="inline-flex items-center gap-1.5 text-[var(--habino-ink-muted)] hover:text-[var(--habino-accent)] font-medium transition-colors cursor-pointer"
                id="quick-crm-btn"
              >
                <MessageSquare className="w-3.5 h-3.5 text-[var(--habino-accent)]" />
                <span>پرونده‌ها و گفت‌وگوها</span>
              </button>
            )}
            {canManageWorkspace && (
              <button
                onClick={() => {
                  setIsPostResetGuide(false);
                  setShowWelcomeGuide(true);
                }}
                className="inline-flex items-center gap-1.5 text-[var(--habino-ink-muted)] hover:text-[var(--habino-accent)] font-medium transition-colors cursor-pointer"
                id="workflow-guide-btn"
                title="راهنمای شروع کار و ثبت اطلاعات اولیه"
              >
                <BookOpen className="w-3.5 h-3.5 text-[var(--habino-accent)]" />
                <span>راهنمای شروع کار</span>
              </button>
            )}
          </div>
        )}
      </div>

      {currentUser?.role && isDashboardWidgetVisible('role_summary') && (
        <section
          data-dashboard-widget-id="role_summary"
          style={{ order: dashboardWidgetOrder('role_summary') }}
          aria-label="نمای اختصاصی نقش"
          className="grid grid-cols-1 gap-2 rounded-2xl border border-[var(--habino-border)] bg-[var(--habino-surface)] p-3 sm:grid-cols-2 xl:grid-cols-4"
        >
          <div className="sm:col-span-2 xl:col-span-4 flex items-center justify-between gap-2">
            <p className="text-xs font-bold text-[var(--habino-ink)]">
              {currentUser.role === 'tenant_cashier' ? 'نمای اختصاصی: صندوقدار'
                : currentUser.role === 'tenant_inventory' ? 'نمای اختصاصی: انباردار'
                  : currentUser.role === 'tenant_accountant' ? 'نمای اختصاصی: حسابدار'
                    : currentUser.role === 'tenant_auditor' ? 'نمای اختصاصی: حسابرس'
                      : 'نمای اختصاصی: مالک کسب‌وکار'}
            </p>
          </div>
          {currentUser.role === 'tenant_inventory' ? (
            isDashboardWidgetVisible('inventory_monitor') &&
            <>
              <div className="rounded-xl bg-[var(--habino-canvas)] p-3 text-xs">تعداد اقلام: <strong>{toPersianDigits(inventory.length)}</strong></div>
              <div className="rounded-xl bg-[var(--habino-canvas)] p-3 text-xs">زیر حداقل موجودی: <strong>{toPersianDigits(inventory.filter(item => (item.type || 'good') === 'good' && Number(item.stock) <= Math.max(0, Number(item.minStock) || 0)).length)}</strong></div>
              <div data-dashboard-widget-id="inventory_monitor" style={{ order: dashboardWidgetOrder('inventory_monitor') }} className="sm:col-span-2 xl:col-span-4 grid grid-cols-1 gap-2 lg:grid-cols-2">
                <section className="rounded-xl border border-[var(--habino-border)] bg-[var(--habino-canvas)] p-3" aria-label="۵ کالای نیازمند شارژ فوری">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <h3 className="text-xs font-bold text-[var(--habino-ink)]">۵ کالای نیازمند شارژ فوری</h3>
                    {canShowModule('inventory') && (
                      <button type="button" onClick={() => onNavigate('inventory')} className="text-[11px] font-bold text-[var(--habino-accent)]">رفتن به انبار</button>
                    )}
                  </div>
                  {lowStockInventory.length ? (
                    <ul className="space-y-1.5 text-xs">
                      {lowStockInventory.map(item => (
                        <li key={item.id} className="flex items-center justify-between gap-2">
                          <span className="min-w-0 break-words">{item.name}</span>
                          <span className="shrink-0 font-semibold tabular-nums">{toPersianDigits(item.stock)} {item.unit}</span>
                        </li>
                      ))}
                    </ul>
                  ) : <p className="text-[11px] text-[var(--habino-ink-muted)]">کالای فیزیکی نیازمند شارژ ثبت نشده است.</p>}
                </section>
                <section className="rounded-xl border border-[var(--habino-border)] bg-[var(--habino-canvas)] p-3" aria-label="۵ کالای دارای بیشترین گردش فاکتور اخیر">
                  <h3 className="mb-2 text-xs font-bold text-[var(--habino-ink)]">۵ کالای پُرگردش در فاکتورهای اخیر</h3>
                  {recentInventoryTurnover.length ? (
                    <ul className="space-y-1.5 text-xs">
                      {recentInventoryTurnover.map(({ item, quantity }) => (
                        <li key={item.id} className="flex items-center justify-between gap-2">
                          <span className="min-w-0 break-words">{item.name}</span>
                          <span className="shrink-0 font-semibold tabular-nums">{toPersianDigits(quantity)} {item.unit}</span>
                        </li>
                      ))}
                    </ul>
                  ) : <p className="text-[11px] text-[var(--habino-ink-muted)]">گردش ثبت‌شده‌ای در فاکتورهای اخیر وجود ندارد.</p>}
                </section>
              </div>
            </>
          ) : currentUser.role === 'tenant_cashier' ? (
            <>
              {isDashboardWidgetVisible('my_today_sales') && hasPermission('accounting:manage_invoices') && (
                <section data-dashboard-widget-id="my_today_sales" style={{ order: dashboardWidgetOrder('my_today_sales') }} className="rounded-xl bg-[var(--habino-canvas)] p-3 text-xs">
                  <div className="font-bold">فروش امروز من</div>
                  <div className="mt-2 grid gap-2 sm:grid-cols-4">
                    <span data-private="true">تعداد: <strong>{toPersianDigits(myTodaySales.count)}</strong></span>
                    <span data-private="true">فروش: <strong>{formatCurrency(myTodaySales.total, settings.currency)}</strong></span>
                    <span data-private="true">وصول‌شده: <strong>{formatCurrency(myTodaySales.paid, settings.currency)}</strong></span>
                    <span data-private="true">نسیه: <strong>{formatCurrency(myTodaySales.credit, settings.currency)}</strong></span>
                  </div>
                  {myTodaySales.invoices.length > 0 && (
                    <div className="mt-3 space-y-1">
                      {myTodaySales.invoices.map(invoice => (
                        <button
                          type="button"
                          key={invoice.id}
                          onClick={() => onNavigate('invoices')}
                          className="flex w-full items-center justify-between rounded-lg border border-[var(--habino-border)] bg-[var(--habino-surface)] px-2 py-1.5 text-start"
                        >
                          <span>{invoice.invoiceNumber}</span>
                          <span>{invoice.clientName || 'طرف حساب'}</span>
                          <strong>{formatCurrency(invoice.grandTotal, settings.currency)}</strong>
                        </button>
                      ))}
                    </div>
                  )}
                </section>
              )}
              {isDashboardWidgetVisible('cashier_sales_monitor') && hasPermission('accounting:manage_invoices') && (
                <div data-dashboard-widget-id="cashier_sales_monitor" style={{ order: dashboardWidgetOrder('cashier_sales_monitor') }} className="rounded-xl bg-[var(--habino-canvas)] p-3 text-xs">
                  <span>فروش امروز: <strong>{formatCurrency(cashierSalesSummary.todayTotal, settings.currency)}</strong></span>
                  <span className="mx-2 text-[var(--habino-border)]">|</span>
                  <span>فروش هفت روز اخیر: <strong>{formatCurrency(cashierSalesSummary.sevenDayTotal, settings.currency)}</strong></span>
                  <span className="ms-2 text-[var(--habino-ink-muted)]">({toPersianDigits(cashierSalesSummary.todayInvoiceCount)} فاکتور امروز)</span>
                </div>
              )}
              {hasPermission('accounting:view_reports') && (
                <div className="rounded-xl bg-[var(--habino-canvas)] p-3 text-xs">موجودی نقد و بانک: <strong>{formatCurrency(cashFlow.actualAvailableCash, settings.currency)}</strong></div>
              )}
              {isDashboardWidgetVisible('checks_monitor') && hasPermission('accounting:manage_checks') && (
                <div className="rounded-xl bg-[var(--habino-canvas)] p-3 text-xs">چک‌های در جریان: <strong>{toPersianDigits(checks.filter(check => check.status === 'pending').length)}</strong></div>
              )}
              {isDashboardWidgetVisible('checks_monitor') && hasPermission('accounting:manage_installments') && (
                <div className="rounded-xl bg-[var(--habino-canvas)] p-3 text-xs">اقساط معوق: <strong>{toPersianDigits(installments.filter(item => item.status !== 'paid').length)}</strong></div>
              )}
            </>
          ) : currentUser.role === 'tenant_accountant' || currentUser.role === 'tenant_auditor' ? (
            <>
              {hasPermission('accounting:view_reports') && <>
              <div className="rounded-xl bg-[var(--habino-canvas)] p-3 text-xs">
                <span className="inline-flex items-center gap-1">جمع مطالبات تجاری (۱۰۲xx)
                  <FieldHelpTooltip content="مانده بدهکار حساب‌های دریافتنی تجاری از دفتر کل؛ ارزش زنده این کارت با تغییر اسناد به‌روز می‌شود." />
                </span>: <strong>{formatCurrency(tradeLedgerSummary.receivables, settings.currency)}</strong>
              </div>
              <div className="rounded-xl bg-[var(--habino-canvas)] p-3 text-xs">
                <span className="inline-flex items-center gap-1">جمع بدهی‌های تجاری (۲۰۱xx)
                  <FieldHelpTooltip content="مانده بستانکار حساب‌های پرداختنی تجاری از دفتر کل؛ ارزش زنده این کارت با تغییر اسناد به‌روز می‌شود." />
                </span>: <strong>{formatCurrency(tradeLedgerSummary.payables, settings.currency)}</strong>
              </div>
              <div className={`rounded-xl p-3 text-xs ${tradeLedgerSummary.difference === 0 ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200' : 'bg-rose-50 text-rose-800 dark:bg-rose-950/40 dark:text-rose-200'}`}>
                <span className="inline-flex items-center gap-1">وضعیت توازن دفتر کل
                  <FieldHelpTooltip content="اختلاف بر اساس مجموع بدهکار و بستانکار دفتر کل محاسبه می‌شود؛ اختلاف غیرصفر را پیش از بستن دوره بررسی کنید." />
                </span>: <strong>{tradeLedgerSummary.difference === 0 ? 'تراز کامل' : `اختلاف ${formatCurrency(Math.abs(tradeLedgerSummary.difference), settings.currency)} (${tradeLedgerSummary.difference > 0 ? 'بدهکار' : 'بستانکار'})`}</strong>
              </div>
              </>}
              <div className="sm:col-span-2 xl:col-span-4 flex flex-wrap gap-2">
                {canShowModule('reports') && <button type="button" onClick={() => onNavigate('reports')} className="rounded-xl bg-[var(--habino-canvas)] px-3 py-2 text-xs font-bold text-[var(--habino-accent)]">تراز آزمایشی</button>}
                {canShowModule('clients') && <button type="button" onClick={() => onNavigate('clients')} className="rounded-xl bg-[var(--habino-canvas)] px-3 py-2 text-xs font-bold text-[var(--habino-accent)]">مرور حساب اشخاص</button>}
              </div>
              {isDashboardWidgetVisible('audit_monitor') && hasPermission('accounting:view_reports') && hasPermission('accounting:access_ledger') && (
                <div data-dashboard-widget-id="audit_monitor" style={{ order: dashboardWidgetOrder('audit_monitor') }} className="sm:col-span-2 xl:col-span-4 rounded-xl border border-[var(--habino-border)] bg-[var(--habino-canvas)] p-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold">سلامت تراز آزمایشی شش‌ستونی</span>
                    <span className={auditTrialBalance.isBalanced ? 'font-bold text-[var(--habino-positive)]' : 'font-bold text-rose-600'}>
                      {auditTrialBalance.isBalanced ? 'متوازن' : `اختلاف ${formatCurrency(Math.abs(auditTrialBalance.difference), settings.currency)}`}
                    </span>
                  </div>
                  <p className="mt-1 text-[var(--habino-ink-muted)]">
                    فاکتورهای پرداخت‌شده: {toPersianDigits(invoices.filter(invoice => invoice.status === 'paid' && !invoice.is_deleted).length)}
                    {' · '}
                    در انتظار پرداخت: {toPersianDigits(invoices.filter(invoice => invoice.status === 'pending' && !invoice.is_deleted).length)}
                  </p>
                </div>
              )}
            </>
          ) : null}
        </section>
      )}

      {/* ابزارهای پرکاربرد من */}
      {isDashboardWidgetVisible('frequent_tools') && <section
        id="frequent-tools-bar"
        data-dashboard-widget-id="frequent_tools"
        style={{ order: dashboardWidgetOrder('frequent_tools') }}
        aria-labelledby="frequent-tools-title"
        className="rounded-2xl border border-[var(--habino-border)] bg-[var(--habino-surface)] p-4 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Pin className="w-4 h-4 text-[var(--habino-accent)] shrink-0" />
            <h2 id="frequent-tools-title" className="text-sm font-bold text-[var(--habino-ink)]">
              ابزارهای پرکاربرد من
            </h2>
            <span className="text-[11px] font-semibold text-[var(--habino-ink-muted)] tabular-nums">
              {toPersianDigits(visibleFrequentTools.length)} / {toPersianDigits(MAX_FREQUENT_TOOLS)}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              id="customize-frequent-tools-btn"
              aria-label={showFrequentCustomizer ? 'بستن شخصی‌سازی' : 'شخصی‌سازی ابزارهای پرکاربرد'}
              title={showFrequentCustomizer ? 'بستن شخصی‌سازی' : 'شخصی‌سازی ابزارهای پرکاربرد'}
              aria-expanded={showFrequentCustomizer}
              onClick={() => {
                setFrequentLimitWarning(false);
                setShowFrequentCustomizer(prev => !prev);
              }}
              className="group relative inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] text-xs font-semibold text-[var(--habino-ink)] transition-colors hover:border-[var(--habino-accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--habino-accent)] cursor-pointer"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-[var(--habino-accent)]" />
              <span
                role="tooltip"
                className="pointer-events-none absolute left-0 sm:left-auto sm:right-0 top-full z-20 mt-2 whitespace-nowrap rounded-lg bg-slate-900 px-2.5 py-1.5 text-[11px] font-medium text-white opacity-0 shadow-lg transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
              >
                {showFrequentCustomizer ? 'بستن شخصی‌سازی' : 'شخصی‌سازی ابزارهای پرکاربرد'}
              </span>
            </button>
          </div>
        </div>

        {visibleFrequentTools.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[var(--habino-border)] px-3 py-4 text-xs text-[var(--habino-ink-muted)] flex flex-wrap items-center justify-between gap-2">
            <span>هنوز ابزاری در «ابزارهای پرکاربرد من» انتخاب نشده است.</span>
            <button
              type="button"
              onClick={() => {
                resetFrequentTools();
                setFrequentLimitWarning(false);
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-[var(--habino-accent)] px-3 py-1.5 text-xs font-bold text-[var(--habino-accent-contrast)] cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>بازگردانی ابزارهای پیش‌فرض</span>
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {visibleFrequentTools.map((tool, index) => {
              const Icon = tool.icon;
              return (
                <button
                  key={tool.id}
                  type="button"
                  data-frequent-tool-btn={tool.id}
                  onClick={() => onLaunchFrequentTool ? onLaunchFrequentTool(tool.id) : onNavigate(tool.targetModuleId)}
                  className="flex items-center justify-between gap-2 rounded-xl border border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] px-3 py-2.5 text-right text-xs font-bold text-[var(--habino-ink)] transition-colors hover:border-[var(--habino-accent)] cursor-pointer"
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <Icon className="w-4 h-4 text-[var(--habino-accent)] shrink-0" />
                    <span className="truncate">{tool.label}</span>
                  </span>
                  <kbd className="rounded border border-[var(--habino-border)] bg-[var(--habino-surface)] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--habino-ink-muted)] tabular-nums shrink-0">
                    Alt+{toPersianDigits(index + 1)}
                  </kbd>
                </button>
              );
            })}
          </div>
        )}

        {showFrequentCustomizer && (
          <div
            id="frequent-tools-customizer"
            className="rounded-xl border border-[var(--habino-border)] bg-[var(--habino-canvas)] p-3.5 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold text-[var(--habino-ink)]">
                حداکثر ۶ ابزار یا فرم پرکاربرد را برای دسترسی سریع با ماوس یا کلیدهای Alt+۱ تا Alt+۶ انتخاب کنید:
              </p>
              <button
                type="button"
                id="reset-frequent-tools-btn"
                onClick={() => {
                  resetFrequentTools();
                  setFrequentLimitWarning(false);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-[var(--habino-border)] bg-[var(--habino-surface)] px-2.5 py-1 text-[11px] font-semibold text-[var(--habino-ink)] hover:border-[var(--habino-accent)] cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>بازگشت به پیش‌فرض</span>
              </button>
            </div>
            {frequentLimitWarning && (
              <p role="status" className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                حداکثر ۶ ابزار قابل انتخاب است. ابتدا یکی از موارد فعلی را بردارید.
              </p>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {customizableFrequentCatalog.map(tool => {
                const isSelected = frequentToolIds.includes(tool.id);
                const Icon = tool.icon;
                return (
                  <button
                    key={tool.id}
                    type="button"
                    data-frequent-toggle={tool.id}
                    aria-pressed={isSelected}
                    onClick={() => {
                      const res = toggleFrequentTool(tool.id);
                      setFrequentLimitWarning(res.limitReached);
                    }}
                    className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-right text-xs transition-colors cursor-pointer ${
                      isSelected
                        ? 'border-[var(--habino-accent)] bg-[var(--habino-accent-soft)] text-[var(--habino-ink)] font-bold'
                        : 'border-[var(--habino-border)] bg-[var(--habino-surface)] text-[var(--habino-ink-muted)] hover:text-[var(--habino-ink)]'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <Icon className="w-3.5 h-3.5 text-[var(--habino-accent)] shrink-0" />
                      <span className="truncate">{tool.label}</span>
                    </span>
                    <span className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                      isSelected
                        ? 'border-[var(--habino-accent)] bg-[var(--habino-accent)] text-[var(--habino-accent-contrast)]'
                        : 'border-[var(--habino-border)] bg-[var(--habino-surface)]'
                    }`}>
                      {isSelected && <Check className="w-3 h-3" />}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </section>}

      {/* اعلان نتیجه بازنشانی کارخانه */}
      {resetNotice && (
        <div
          role={resetNoticeKind === 'error' ? 'alert' : 'status'}
          style={{ order: -10 }}
          className={`px-4 py-3 rounded-xl text-xs flex items-center justify-between gap-2 animate-fadeIn shadow-xs ${
            resetNoticeKind === 'success'
              ? 'bg-emerald-50 border border-emerald-200 text-emerald-900 dark:bg-emerald-950/40 dark:border-emerald-800 dark:text-emerald-200'
              : resetNoticeKind === 'warning'
                ? 'bg-amber-50 border border-amber-200 text-amber-900 dark:bg-amber-950/40 dark:border-amber-800 dark:text-amber-200'
                : 'bg-rose-50 border border-rose-200 text-rose-900 dark:bg-rose-950/40 dark:border-rose-800 dark:text-rose-200'
          }`}
        >
          <div className="flex items-center gap-2">
            {resetNoticeKind === 'success'
              ? <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              : resetNoticeKind === 'warning'
                ? <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                : <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />}
            <span>{resetNotice}</span>
          </div>
          <button
            onClick={() => setResetNotice(null)}
            className={resetNoticeKind === 'success'
              ? 'text-emerald-700 hover:text-emerald-900 dark:text-emerald-300'
              : resetNoticeKind === 'warning'
                ? 'text-amber-700 hover:text-amber-900 dark:text-amber-300'
                : 'text-rose-700 hover:text-rose-900 dark:text-rose-300'}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {isDashboardWidgetVisible('projects') && canShowModule('projects') && activeProjects.length > 0 && (
        <section data-dashboard-widget-id="projects" style={{ order: dashboardWidgetOrder('projects') }} className="rounded-2xl border border-[var(--habino-border)] bg-[var(--habino-surface)] p-4" aria-labelledby="dashboard-projects-title">
          <div className="mb-3 flex items-center justify-between">
            <h2 id="dashboard-projects-title" className="text-sm font-bold text-[var(--habino-ink)]">پروژه‌های جاری</h2>
            <button type="button" onClick={() => onNavigate('projects')} className="text-xs font-bold text-[var(--habino-accent)] hover:underline cursor-pointer">
              مشاهده همه
            </button>
          </div>
          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
            {activeProjects.slice(0, 3).map(project => {
              const progress = Math.max(0, Math.min(100, Math.round(((project.totalIncome || 0) / Math.max(project.budget || 1, 1)) * 100)));
              return (
                <button
                  type="button"
                  key={project.id}
                  onClick={() => onNavigate('projects')}
                  className="group rounded-xl border border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] p-3 text-right transition-colors hover:border-[var(--habino-accent)] cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-bold text-[var(--habino-ink)]">{project.title || 'پروژه بدون عنوان'}</span>
                    <span className="text-[11px] font-black text-[var(--habino-ink-muted)] tabular-nums">{progress}%</span>
                  </div>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[var(--habino-border)]">
                    <div className="h-full rounded-full" style={{ width: `${progress}%`, backgroundColor: 'var(--habino-accent)' }} />
                  </div>
                  <div className="mt-2 flex items-center justify-between text-[11px] text-[var(--habino-ink-muted)]">
                    <span className="truncate">{project.clientName || 'بدون طرف حساب'}</span>
                    <span className="text-[var(--habino-accent)] font-semibold group-hover:underline">جزئیات</span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Metric Cards Grid */}
      {(isDashboardWidgetVisible('sales') || isDashboardWidgetVisible('cost_of_sales') ||
        isDashboardWidgetVisible('profit') || isDashboardWidgetVisible('treasury')) && <div
        style={{
          order: Math.min(
            ...(['sales', 'cost_of_sales', 'profit', 'treasury'] as DashboardWidgetId[])
              .filter(isDashboardWidgetVisible)
              .map(dashboardWidgetOrder)
          )
        }}
        className="grid grid-cols-1 gap-3.5 md:grid-cols-2 lg:grid-cols-4"
        id="dashboard-metrics-grid"
      >
        {/* ۱. فروش و درآمدهای عملیاتی */}
        {isDashboardWidgetVisible('sales') && (hasPermission('accounting:view_reports') || hasPermission('accounting:manage_invoices')) && <div data-dashboard-widget-id="sales" style={{ order: dashboardWidgetOrder('sales') }} className="bg-[var(--habino-surface)] p-4 rounded-2xl border border-[var(--habino-border)] space-y-2">
          <div className="flex items-center justify-between text-xs text-[var(--habino-ink-muted)]">
            <span className="inline-flex items-center gap-1 font-semibold text-[var(--habino-ink)]">
              {hasPermission('accounting:view_reports') ? 'فروش و درآمد دوره' : 'فروش دوره'}
              <FieldHelpTooltip content={hasPermission('accounting:view_reports')
                ? 'جمع فروش خالص و سایر درآمدهای ثبت‌شده در دوره جاری؛ تخفیف فروش در ردیف جداگانه دیده می‌شود.'
                : 'جمع فروش خالص دوره جاری؛ تخفیف فروش در ردیف جداگانه دیده می‌شود.'} />
            </span>
            <div className="p-2 bg-[var(--habino-accent-soft)] text-[var(--habino-accent)] rounded-lg">
              <TrendingUp className="w-4 h-4" />
            </div>
          </div>
          <p className="text-xl sm:text-2xl font-black text-[var(--habino-ink)] tabular-nums">
            {formatCurrency(
              hasPermission('accounting:view_reports') ? pnl.netSales + pnl.otherIncomes : pnl.netSales,
              settings.currency
            )}
          </p>
          <div className="flex items-center justify-between text-xs text-[var(--habino-ink-muted)] pt-2 border-t border-[var(--habino-border)]">
            <span className="flex items-center gap-1 text-[var(--habino-positive)] font-medium">
              <ArrowUpRight className="w-3.5 h-3.5" />
              <span>فروش خالص</span>
            </span>
            <span className="text-[11px] tabular-nums">
              {pnl.salesDiscounts > 0 ? `تخفیف: ${formatCurrency(pnl.salesDiscounts, settings.currency)}` : 'بدون تخفیف'}
            </span>
          </div>
        </div>}

        {/* ۲. بهای تمام‌شده کالا و خدمات */}
        {isDashboardWidgetVisible('cost_of_sales') && hasPermission('accounting:view_profit') && <>
        <div data-dashboard-widget-id="cost_of_sales" style={{ order: dashboardWidgetOrder('cost_of_sales') }} className="bg-[var(--habino-surface)] p-4 rounded-2xl border border-[var(--habino-border)] space-y-2">
          <div className="flex items-center justify-between text-xs text-[var(--habino-ink-muted)]">
            <span className="font-semibold text-[var(--habino-ink)]">بهای تمام‌شده فروش</span>
            <div className="p-2 bg-[var(--habino-surface-secondary)] text-[var(--habino-chart-amber)] rounded-lg">
              <TrendingDown className="w-4 h-4" />
            </div>
          </div>
          <p className="text-xl sm:text-2xl font-black text-[var(--habino-ink)] tabular-nums">
            {formatCurrency(pnl.totalCogs, settings.currency)}
          </p>
          <div className="flex items-center justify-between text-xs text-[var(--habino-ink-muted)] pt-2 border-t border-[var(--habino-border)]">
            <span className="font-medium">
              {pnl.goodsCost > 0 ? 'بهای خرید کالا' : (pnl.servicesCost > 0 ? 'هزینه مستقیم خدمات' : 'بدون گردش کالا')}
            </span>
            <span className="text-[11px]">کالا و خدمات</span>
          </div>
        </div>
        </>}

        {/* ۳. سود خالص دوره */}
        {isDashboardWidgetVisible('profit') && hasPermission('accounting:view_profit') && <div data-dashboard-widget-id="profit" style={{ order: dashboardWidgetOrder('profit') }} className="bg-[var(--habino-surface)] p-4 rounded-2xl border border-[var(--habino-border)] space-y-2">
          <div className="flex items-center justify-between text-xs text-[var(--habino-ink-muted)]">
            <span className="inline-flex items-center gap-1 font-semibold text-[var(--habino-ink)]">
              سود خالص دوره
              <FieldHelpTooltip content="حاصل درآمدهای دوره منهای بهای تمام‌شده فروش، هزینه‌ها و سایر اقلام محاسباتی نمایش‌داده‌شده در فرمول سود." />
            </span>
            <div className={`p-2 rounded-lg ${pnl.netProfit >= 0 ? 'bg-emerald-500/10 text-[var(--habino-positive)]' : 'bg-rose-500/10 text-rose-500'}`}>
              <ShieldCheck className="w-4 h-4" />
            </div>
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <p className={`text-xl sm:text-2xl font-black tabular-nums ${pnl.netProfit >= 0 ? 'text-[var(--habino-positive)]' : 'text-rose-500'}`}>
              {formatCurrency(pnl.netProfit, settings.currency)}
            </p>
            <span className={`text-[11px] font-bold tabular-nums ${
              pnl.netMarginPercent > 0 ? 'text-[var(--habino-positive)]' : 'text-rose-500'
            }`}>
              حاشیه {pnl.netMarginPercent.toFixed(1)}%
            </span>
          </div>
          <div className="flex items-center justify-between text-xs text-[var(--habino-ink-muted)] pt-2 border-t border-[var(--habino-border)]">
            <span className="tabular-nums">ناخالص: {formatCurrency(pnl.grossProfit, settings.currency)}</span>
            {canShowModule('reports') && <button
              type="button"
              onClick={() => setShowPnlDetails(!showPnlDetails)}
              className="text-[11px] text-[var(--habino-accent)] hover:underline font-semibold cursor-pointer"
            >
              {showPnlDetails ? 'بستن فرمول' : 'فرمول محاسبه'}
            </button>}
          </div>
        </div>}

        {/* ۴. موجودی نقد و بانک‌ها */}
        {isDashboardWidgetVisible('treasury') && hasPermission('accounting:view_reports') && <div data-dashboard-widget-id="treasury" style={{ order: dashboardWidgetOrder('treasury') }} className="bg-[var(--habino-surface)] p-4 rounded-2xl border border-[var(--habino-border)] space-y-2">
          <div className="flex items-center justify-between text-xs text-[var(--habino-ink-muted)]">
            <span className="font-semibold text-[var(--habino-ink)]">موجودی صندوق و بانک‌ها</span>
            <div className="p-2 bg-[var(--habino-accent-soft)] text-[var(--habino-accent)] rounded-lg">
              <CreditCard className="w-4 h-4" />
            </div>
          </div>
          <p className="text-xl sm:text-2xl font-black text-[var(--habino-ink)] tabular-nums">
            {formatCurrency(cashFlow.actualAvailableCash, settings.currency)}
          </p>
          <div className="flex items-center justify-between text-xs text-[var(--habino-ink-muted)] pt-2 border-t border-[var(--habino-border)]">
            <span className="text-[var(--habino-accent)] font-medium">پیش‌بینی ۳۰ روزه:</span>
            <span className="font-bold text-[var(--habino-ink)] tabular-nums">
              {formatCurrency(cashFlow.predictive30DayCash, settings.currency)}
            </span>
          </div>
        </div>}
      </div>}

      {/* P&L Step-by-Step Chain Indicator */}
      {showPnlDetails && canShowModule('reports') && hasPermission('accounting:view_profit') && (
        <div style={{ order: dashboardWidgetOrder('profit') }} className="bg-[var(--habino-surface)] p-4 sm:p-5 rounded-2xl border border-[var(--habino-border)] space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[var(--habino-border)] pb-3">
            <div className="flex items-center gap-2">
              <Info className="w-4 h-4 text-[var(--habino-accent)]" />
              <h4 className="text-sm font-bold text-[var(--habino-ink)]">فرمول محاسبه سود خالص دوره</h4>
            </div>
            <button
              onClick={() => onNavigate('reports')}
              className="text-xs text-[var(--habino-accent)] hover:underline font-bold shrink-0 cursor-pointer"
            >
              صورت سود و زیان کامل ←
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="bg-[var(--habino-surface-secondary)] p-3 rounded-xl border border-[var(--habino-border)] space-y-1">
              <span className="text-[var(--habino-ink-muted)]">۱. فروش خالص</span>
              <p className="text-base font-black text-[var(--habino-positive)] tabular-nums">{formatCurrency(pnl.netSales, settings.currency)}</p>
            </div>
            <div className="bg-[var(--habino-surface-secondary)] p-3 rounded-xl border border-[var(--habino-border)] space-y-1">
              <span className="text-[var(--habino-ink-muted)]">۲. کسر بهای تمام‌شده</span>
              <p className="text-base font-black text-[var(--habino-chart-amber)] tabular-nums">- {formatCurrency(pnl.totalCogs, settings.currency)}</p>
            </div>
            <div className="bg-[var(--habino-surface-secondary)] p-3 rounded-xl border border-[var(--habino-border)] space-y-1">
              <span className="text-[var(--habino-ink-muted)]">۳. سود ناخالص</span>
              <p className="text-base font-black text-[var(--habino-ink)] tabular-nums">= {formatCurrency(pnl.grossProfit, settings.currency)}</p>
            </div>
            <div className="bg-[var(--habino-surface-secondary)] p-3 rounded-xl border border-[var(--habino-border)] space-y-1">
              <span className="text-[var(--habino-ink-muted)]">۴. کسر هزینه‌های جاری</span>
              <p className="text-base font-black text-rose-500 tabular-nums">- {formatCurrency(pnl.operatingExpenses, settings.currency)}</p>
            </div>
          </div>
        </div>
      )}

      {/* Financial Health Ratios Bar */}
      {isDashboardWidgetVisible('financial_health') && hasPermission('accounting:view_reports') && hasPermission('accounting:view_profit') && canShowModule('reports') && <div data-dashboard-widget-id="financial_health" style={{ order: dashboardWidgetOrder('financial_health') }} className="bg-[var(--habino-surface)] p-4 sm:p-5 rounded-2xl border border-[var(--habino-border)] space-y-3" id="cfo-financial-health-bar">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[var(--habino-border)] pb-3">
          <div className="flex items-center gap-2.5">
            <Activity className="w-4 h-4 text-[var(--habino-accent)] shrink-0" />
            <div>
              <h3 className="text-sm font-bold text-[var(--habino-ink)] flex items-center gap-2">
                <span>شاخص‌های سلامت نقدینگی</span>
                <span aria-hidden="true" className="text-[var(--habino-border)]">·</span>
                <span className={`text-xs font-bold ${
                  ratios.liquidityStatus === 'stable'
                    ? 'text-[var(--habino-positive)]'
                    : ratios.liquidityStatus === 'watch'
                    ? 'text-[var(--habino-accent)]'
                    : 'text-amber-500'
                }`}>
                  {ratios.liquidityStatus === 'stable' ? 'پایدار' : (ratios.liquidityStatus === 'watch' ? 'نیازمند رصد' : 'هشدار نقدینگی')}
                </span>
              </h3>
              <p className="text-xs text-[var(--habino-ink-muted)] mt-0.5">{ratios.liquidityMessageFa}</p>
            </div>
          </div>
          <div className="text-xs text-[var(--habino-ink-muted)] tabular-nums self-end sm:self-center">
            سرمایه در گردش: <strong className="text-[var(--habino-ink)]">{formatCurrency(balanceSheet.workingCapital, settings.currency)}</strong>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div className="bg-[var(--habino-surface-secondary)] border border-[var(--habino-border)] p-3 rounded-xl space-y-1">
            <div className="flex items-center justify-between text-[var(--habino-ink-muted)]">
              <span>نسبت جاری</span>
              <span className="text-[10px]">حداقل ۱.۲</span>
            </div>
            <p className={`text-lg font-black tabular-nums ${ratios.currentRatio >= 1.2 ? 'text-[var(--habino-positive)]' : 'text-amber-500'}`}>
              {!Number.isFinite(ratios.currentRatio) ? 'بدون بدهی' : ratios.currentRatio}
            </p>
          </div>

          <div className="bg-[var(--habino-surface-secondary)] border border-[var(--habino-border)] p-3 rounded-xl space-y-1">
            <div className="flex items-center justify-between text-[var(--habino-ink-muted)]">
              <span>نسبت سریع</span>
              <span className="text-[10px]">حداقل ۱.۰</span>
            </div>
            <p className={`text-lg font-black tabular-nums ${ratios.quickRatio >= 1.0 ? 'text-[var(--habino-positive)]' : 'text-amber-500'}`}>
              {!Number.isFinite(ratios.quickRatio) ? 'بدون تعهد' : ratios.quickRatio}
            </p>
          </div>

          {hasPermission('accounting:view_profit') && <div className="bg-[var(--habino-surface-secondary)] border border-[var(--habino-border)] p-3 rounded-xl space-y-1">
            <div className="flex items-center justify-between text-[var(--habino-ink-muted)]">
              <span>حاشیه سود ناخالص</span>
              <Percent className="w-3 h-3" />
            </div>
            <p className="text-lg font-black text-[var(--habino-ink)] tabular-nums">
              {pnl.grossMarginPercent.toFixed(1)}%
            </p>
          </div>}

          <div className="bg-[var(--habino-surface-secondary)] border border-[var(--habino-border)] p-3 rounded-xl space-y-1">
            <div className="flex items-center justify-between text-[var(--habino-ink-muted)]">
              <span>موجودی ریالی انبار</span>
              <Layers className="w-3 h-3" />
            </div>
            <p className="text-lg font-black text-[var(--habino-ink)] tabular-nums">
              {formatCurrency(balanceSheet.inventoryValuation, settings.currency)}
            </p>
          </div>
        </div>
      </div>}

      {/* AI Synapse Advisor & Diagnostic Quick Widget */}
      {(canShowModule('synapse') || canShowModule('diagnostics')) && <div style={{ order: 900 }} className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {canShowModule('synapse') && <div className={`${canShowModule('diagnostics') ? 'lg:col-span-2' : 'lg:col-span-3'} bg-[var(--habino-surface)] border border-[var(--habino-border)] p-4 sm:p-5 rounded-2xl`} id="synapse-ai-card">
          <div className="flex items-start gap-3">
            <div className="p-2 bg-[var(--habino-accent-soft)] text-[var(--habino-accent)] rounded-xl shrink-0">
              <Sparkles className="w-4 h-4" />
            </div>
            <div className="flex-1 space-y-1">
              <div className="flex items-center gap-2 text-xs">
                <h3 className="font-bold text-sm text-[var(--habino-ink)]">خلاصه هوشمند وضعیت مالی</h3>
                <span aria-hidden="true" className="text-[var(--habino-border)]">·</span>
                <span className="text-[var(--habino-accent)] font-medium">پایش خودکار</span>
              </div>
              {loadingInsights ? (
                <p className="text-xs text-[var(--habino-ink-muted)]">در حال بررسی اسناد و جریان نقدی...</p>
              ) : (
                <p className="text-xs sm:text-sm text-[var(--habino-ink-muted)] leading-6">{insights || 'تراز دفاتر در سطح پایدار قرار دارد.'}</p>
              )}
            </div>
          </div>
        </div>}

        {/* Diagnostics Quick Status Card */}
        {canShowModule('diagnostics') && <div className="bg-[var(--habino-surface)] p-4 sm:p-5 rounded-2xl border border-[var(--habino-border)] flex flex-col justify-between space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[var(--habino-positive)] shrink-0" />
              <div>
                <h4 className="text-xs font-bold text-[var(--habino-ink)]">سلامت دفاتر و تراز</h4>
                <span className="text-[11px] text-[var(--habino-positive)] font-semibold">بدون مغایرت</span>
              </div>
            </div>
            <span className="text-xs font-black text-[var(--habino-ink)] tabular-nums">۱۰۰٪</span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onNavigate('diagnostics')}
              className="py-2 bg-[var(--habino-accent)] hover:bg-[var(--habino-accent-hover)] text-[var(--habino-accent-contrast)] rounded-xl text-xs font-bold transition-colors cursor-pointer text-center"
            >
              پنل عیب‌یابی
            </button>
            {canShowModule('agents_studio') && <button
              type="button"
              onClick={() => onNavigate('agents_studio')}
              className="py-2 border border-[var(--habino-border)] text-[var(--habino-ink)] hover:bg-[var(--habino-surface-secondary)] rounded-xl text-xs font-bold transition-colors cursor-pointer text-center flex items-center justify-center gap-1"
            >
              <Sparkles className="w-3.5 h-3.5 text-[var(--habino-accent)]" />
              <span>استودیو ۵ ایجنت</span>
            </button>}
          </div>
        </div>}
      </div>}

      {/* Core dashboard composition: central trend chart + bank balance rail */}
      {(isDashboardWidgetVisible('monthly_analytics') || isDashboardWidgetVisible('bank_accounts')) && <div
        style={{
          order: Math.min(
            ...(['monthly_analytics', 'bank_accounts'] as DashboardWidgetId[])
              .filter(isDashboardWidgetVisible)
              .map(dashboardWidgetOrder)
          )
        }}
        className="grid grid-cols-1 xl:grid-cols-12 gap-4"
        id="dashboard-main-grid"
      >
      {isDashboardWidgetVisible('monthly_analytics') && canShowModule('analytics') && hasPermission('accounting:view_reports') && hasPermission('accounting:view_profit') && <div data-dashboard-widget-id="monthly_analytics" style={{ order: dashboardWidgetOrder('monthly_analytics') }} className="xl:col-span-8 bg-[var(--habino-surface)] p-4 sm:p-5 rounded-2xl border border-[var(--habino-border)] space-y-4" id="monthly-analytics-preview-widget">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[var(--habino-border)] pb-3">
          <div className="flex items-center gap-2.5">
            <BarChart3 className="w-4 h-4 text-[var(--habino-accent)] shrink-0" />
            <div>
              <h3 className="font-bold text-sm sm:text-base text-[var(--habino-ink)]">
                روند ماهانه درآمد، هزینه و سود
              </h3>
            </div>
          </div>
          <button
            onClick={() => onNavigate('analytics')}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 border border-[var(--habino-border)] hover:border-[var(--habino-accent)] text-[var(--habino-ink)] rounded-xl text-xs font-bold transition-colors cursor-pointer shrink-0"
          >
            <span>تحلیل جامع ماهانه</span>
            <ArrowUpRight className="w-3.5 h-3.5 text-[var(--habino-accent)]" />
          </button>
        </div>

        {/* Quick Monthly KPI Summary */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="bg-[var(--habino-surface-secondary)] border border-[var(--habino-border)] p-3 rounded-xl flex items-center justify-between">
            <span className="text-xs text-[var(--habino-ink-muted)] font-medium">جمع درآمد دوره</span>
            <span className="text-sm font-bold text-[var(--habino-positive)] tabular-nums">
              {formatCurrency(monthlyStats.reduce((s, m) => s + m.income, 0), settings.currency)}
            </span>
          </div>
          <div className="bg-[var(--habino-surface-secondary)] border border-[var(--habino-border)] p-3 rounded-xl flex items-center justify-between">
            <span className="text-xs text-[var(--habino-ink-muted)] font-medium">جمع هزینه‌ها</span>
            <span className="text-sm font-bold text-[var(--habino-chart-amber)] tabular-nums">
              {formatCurrency(monthlyStats.reduce((s, m) => s + m.expense, 0), settings.currency)}
            </span>
          </div>
          <div className="bg-[var(--habino-surface-secondary)] border border-[var(--habino-border)] p-3 rounded-xl flex items-center justify-between">
            <span className="text-xs text-[var(--habino-ink-muted)] font-medium">سود خالص تجمعی</span>
            <span className="text-sm font-bold text-[var(--habino-ink)] tabular-nums">
              {formatCurrency(monthlyStats.reduce((s, m) => s + m.netProfit, 0), settings.currency)}
            </span>
          </div>
        </div>

        {/* Chart Container */}
        <div className="h-72 w-full pt-1" dir="ltr">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={monthlyStats} margin={{ top: 10, right: 10, left: 10, bottom: 20 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--habino-border)" vertical={false} />
              <XAxis
                dataKey="name"
                tick={{ fill: 'var(--habino-ink-muted)', fontSize: 11 }}
                tickLine={false}
                axisLine={{ stroke: 'var(--habino-border)' }}
              />
              <YAxis
                tick={{ fill: 'var(--habino-ink-muted)', fontSize: 10 }}
                tickLine={false}
                axisLine={false}
                tickFormatter={(val) => `${(val / 1000000).toLocaleString('fa-IR')}M`}
              />
              <Tooltip
                content={({ active, payload, label }) => {
                  if (active && payload && payload.length) {
                    return (
                      <div className="bg-[var(--habino-surface)] text-[var(--habino-ink)] p-3 rounded-xl shadow-md border border-[var(--habino-border)] text-xs space-y-1 text-right font-sans" dir="rtl">
                        <p className="font-bold border-b border-[var(--habino-border)] pb-1 mb-1">{label}</p>
                        {payload.map((item, idx) => (
                          <div key={idx} className="flex items-center justify-between gap-4">
                            <span className="flex items-center gap-1.5 text-[var(--habino-ink-muted)]">
                              <span className="w-2 h-2 rounded-full inline-block" style={{ backgroundColor: item.color }} />
                              {item.name}:
                            </span>
                            <span className="font-bold tabular-nums">
                              {formatCurrency(Number(item.value), settings.currency)}
                            </span>
                          </div>
                        ))}
                      </div>
                    );
                  }
                  return null;
                }}
              />
              <Legend
                verticalAlign="top"
                align="right"
                wrapperStyle={{ paddingBottom: 12, fontSize: 12 }}
                formatter={(val) => <span className="text-[var(--habino-ink-muted)] font-sans text-xs">{val}</span>}
              />
              <Bar dataKey="income" name="درآمد" fill="var(--habino-chart-amber)" radius={[4, 4, 0, 0]} maxBarSize={26} />
              <Bar dataKey="expense" name="هزینه" fill="var(--habino-chart-sky)" radius={[4, 4, 0, 0]} maxBarSize={26} />
              <Line
                type="monotone"
                dataKey="netProfit"
                name="سود خالص"
                stroke="var(--habino-positive)"
                strokeWidth={2.5}
                dot={{ r: 3.5, fill: 'var(--habino-positive)', strokeWidth: 2, stroke: '#ffffff' }}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>}

        {isDashboardWidgetVisible('bank_accounts') && hasPermission('accounting:view_reports') && <section data-dashboard-widget-id="bank_accounts" style={{ order: dashboardWidgetOrder('bank_accounts') }} className="xl:col-span-4 bg-[var(--habino-surface)] p-4 sm:p-5 rounded-2xl border border-[var(--habino-border)] space-y-3" id="dashboard-bank-accounts-widget" aria-labelledby="dashboard-bank-accounts-title">
          <div className="flex items-center justify-between pb-2 border-b border-[var(--habino-border)]">
            <h3 id="dashboard-bank-accounts-title" className="font-bold text-sm text-[var(--habino-ink)] flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-[var(--habino-accent)]" />
              وضعیت حساب‌های بانکی
            </h3>
            {canShowModule('banks') && (
              <button type="button" onClick={() => onNavigate('banks')} className="text-xs font-semibold text-[var(--habino-accent)] hover:underline cursor-pointer">
                مشاهده همه
              </button>
            )}
          </div>
          <div className="space-y-2">
            {bankAccounts.slice(0, 4).map((account, index) => (
              <button
                type="button"
                key={account.id}
                onClick={() => canShowModule('banks') && onNavigate('banks')}
                className="w-full flex items-center justify-between gap-3 rounded-xl border border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] px-3 py-3 text-right transition-colors hover:border-[var(--habino-accent)] cursor-pointer"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <BankLogo bankName={account.bankName || 'حساب بانکی'} />
                  <span className="min-w-0">
                    <span className="block truncate text-xs font-bold text-[var(--habino-ink)]">{account.bankName || 'حساب بانکی'}</span>
                    <span className="block mt-1 text-[10px] text-[var(--habino-ink-muted)] tabular-nums">
                      {account.accountNumber ? `•••• ${account.accountNumber.slice(-4)}` : `حساب ${toPersianDigits(index + 1)}`}
                    </span>
                  </span>
                </span>
                <span className="text-sm font-black text-[var(--habino-ink)] tabular-nums whitespace-nowrap">
                  {formatCurrency(account.balance || 0, settings.currency)}
                </span>
              </button>
            ))}
            {bankAccounts.length === 0 && (
              <div className="rounded-xl border border-dashed border-[var(--habino-border)] px-3 py-8 text-center text-xs text-[var(--habino-ink-muted)]">
                حساب بانکی ثبت‌شده‌ای وجود ندارد.
              </div>
            )}
          </div>
        </section>}
      </div>}

      {/* Recent Invoices & expense composition */}
      {(canShowModule('invoices') || canShowModule('checks')) && <div style={{ order: 910 }} className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* Invoices */}
        {canShowModule('invoices') && <div className="xl:col-span-8 bg-[var(--habino-surface)] p-4 sm:p-5 rounded-2xl border border-[var(--habino-border)] space-y-3" id="dashboard-recent-invoices">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-sm text-[var(--habino-ink)] flex items-center gap-2">
              <FileText className="w-4 h-4 text-[var(--habino-accent)]" />
              آخرین فاکتورها
            </h3>
            <button onClick={() => onNavigate('invoices')} className="text-xs font-semibold text-[var(--habino-accent)] hover:underline cursor-pointer">
              مشاهده همه
            </button>
          </div>
          <div className="divide-y divide-[var(--habino-border)]">
            {invoices.slice(0, 4).map(inv => (
              <div key={inv.id} className="py-2.5 flex items-center justify-between text-sm">
                <div>
                  <p className="font-medium text-[var(--habino-ink)]">{inv.clientName || 'مشتری نامشخص'}</p>
                  <p className="text-xs text-[var(--habino-ink-muted)] tabular-nums">فاکتور #{inv.invoiceNumber} | {inv.date}</p>
                </div>
                <div className="text-left">
                  <p className="font-bold text-[var(--habino-ink)] tabular-nums">{formatCurrency(inv.grandTotal, settings.currency)}</p>
                  <span className={`inline-block text-[11px] font-semibold ${
                    inv.status === 'paid' ? 'text-[var(--habino-positive)]' : 'text-amber-500'
                  }`}>
                    {inv.status === 'paid' ? 'تسویه شده' : 'در انتظار پرداخت'}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>}

        {/* Expense composition */}
        {canShowModule('reports') && <section className="xl:col-span-4 bg-[var(--habino-surface)] p-4 sm:p-5 rounded-2xl border border-[var(--habino-border)]" id="dashboard-expense-widget" aria-labelledby="dashboard-expense-title">
          <div className="flex items-center justify-between pb-2 border-b border-[var(--habino-border)]">
            <h3 id="dashboard-expense-title" className="font-bold text-sm text-[var(--habino-ink)]">دسته‌بندی هزینه‌ها</h3>
            <button type="button" onClick={() => onNavigate('reports')} className="text-xs font-semibold text-[var(--habino-accent)] hover:underline cursor-pointer">
              گزارش کامل
            </button>
          </div>
          <div className="mt-3 grid grid-cols-1 sm:grid-cols-[170px_minmax(0,1fr)] xl:grid-cols-1 items-center gap-3">
            <div className="relative h-44 w-full min-w-0" dir="ltr" role="img" aria-label="نمودار دوناتی دسته‌بندی هزینه‌ها">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={expenseCategories}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={48}
                    outerRadius={72}
                    paddingAngle={2}
                    stroke="var(--habino-surface)"
                    strokeWidth={2}
                  >
                    {expenseCategories.map((_, index) => (
                      <Cell
                        key={index}
                        fill={expenseCategoryColors[index]}
                      />
                    ))}
                  </Pie>
                  <Tooltip
                    formatter={(value) => formatCurrency(Number(value), settings.currency)}
                    contentStyle={{
                      borderRadius: 12,
                      borderColor: 'var(--habino-border)',
                      backgroundColor: 'var(--habino-surface)',
                      color: 'var(--habino-ink)',
                      fontSize: 12
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
              <div dir="rtl" className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center text-center">
                <span className="text-[10px] font-medium text-[var(--habino-ink-muted)]">جمع هزینه</span>
                <span
                  data-expense-chart-total
                  className="max-w-[92px] truncate text-[10px] font-black leading-tight tabular-nums text-[var(--habino-ink)]"
                  title={formatCurrency(expenseChartTotal, settings.currency)}
                >
                  {formatCurrency(expenseChartTotal, settings.currency)}
                </span>
              </div>
            </div>
            <div className="space-y-2">
              {expenseCategories.map((item, index) => {
                const percentage = expenseChartTotal > 0
                  ? Math.round((item.value / expenseChartTotal) * 100)
                  : 0;
                return (
                  <div key={item.name} className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="flex items-center gap-2 min-w-0 text-[var(--habino-ink-muted)]">
                      <span
                        className="h-2 w-2 rounded-full shrink-0"
                        style={{ backgroundColor: expenseCategoryColors[index] }}
                      />
                      <span className="truncate">{item.name}</span>
                    </span>
                  <span className="font-bold tabular-nums text-[var(--habino-ink)]">
                    {percentage}٪
                  </span>
                  </div>
                );
              })}
            </div>
          </div>
        </section>}
      </div>}

      {/* Quiet Workspace Maintenance Strip */}
      {canManageWorkspace && (
        <div style={{ order: 999 }} className="rounded-xl border border-[var(--habino-border)] bg-[var(--habino-surface)] px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
          <span className="text-[var(--habino-ink-muted)]">
            برای شروع مجدد دوره مالی یا پاکسازی داده‌های مالی این فضای کاری، از بازنشانی کارخانه استفاده کنید.
          </span>
          <button
            type="button"
            onClick={() => setShowResetModal(true)}
            className="inline-flex items-center gap-1.5 text-rose-600 hover:text-rose-700 dark:text-rose-400 font-semibold hover:underline cursor-pointer shrink-0"
            id="factory-reset-btn"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>بازنشانی داده‌های مالی (ریست کارخانه)</span>
          </button>
        </div>
      )}

      {/* Factory Reset Double-Confirmation Modal Dialog */}
      {showResetModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto" dir="rtl">
          <div className="bg-white dark:bg-[#122329] rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-[#dce8e7] dark:border-[#23454c] animate-fadeIn space-y-4 my-8">
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-3">
                <div className="p-3 bg-rose-100 text-rose-600 rounded-xl">
                  <RotateCcw className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-[#172b33] dark:text-white">
                    ریست فکتوری و پاکسازی داده‌های مالی
                  </h3>
                  <p className="text-xs text-[#5a727a] mt-0.5">
                    بازگردانی کامل اسناد مالی این دستگاه و فضای ابری به نقطه شروع
                  </p>
                </div>
              </div>
              <button
                onClick={() => {
                  if (!isResetting) {
                    setShowResetModal(false);
                    setConfirmPhraseInput('');
                    setAcknowledgedRisk(false);
                  }
                }}
                disabled={isResetting}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* گارد امنیتی حفظ اطلاعات مستأجر */}
            <div className="p-3 bg-emerald-50 border border-emerald-200/80 rounded-xl text-xs text-emerald-900 flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <span className="font-bold text-emerald-950 block">حفظ هویت سازمانی و لایسنس مستأجر (Tenant Profile Guard)</span>
                <p className="text-[11px] text-emerald-800 leading-relaxed">
                  رکورد مستأجر در جدول سازمان‌ها، حساب‌های کاربری، رمزهای عبور و وضعیت لایسنس شما ۱۰۰٪ مصون بوده و حذف نخواهند شد؛ صرفاً تراکنش‌ها، اسناد و صورتحساب‌های مالی صفر می‌گردند.
                </p>
              </div>
            </div>

            <div className="space-y-2.5">
              <p className="text-xs text-slate-700 font-medium">
                سطح پاکسازی داده‌های مالی را مشخص فرمایید:
              </p>

              {/* گزینه اول: حفظ انبار کالاها و پاکسازی کلیه اسناد و مخاطبین */}
              <label
                className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition-colors ${
                  resetMode === 'preserve_inventory'
                    ? 'border-indigo-500 bg-indigo-50/50 ring-1 ring-indigo-500'
                    : 'border-slate-200 hover:bg-slate-50'
                }`}
              >
                <input
                  type="radio"
                  name="factoryResetMode"
                  disabled={isResetting}
                  checked={resetMode === 'preserve_inventory'}
                  onChange={() => setResetMode('preserve_inventory')}
                  className="mt-1 text-indigo-600 focus:ring-indigo-500"
                />
                <div className="space-y-0.5">
                  <span className="text-xs font-bold text-slate-900 block">
                    پاکسازی اسناد مالی، فاکتورها، مخاطبین و بانک/صندوق (حفظ انبار کالاها)
                  </span>
                  <p className="text-[11px] text-slate-500 leading-normal">
                    تمام فاکتورها، تراکنش‌ها، چک‌ها، اسناد دوبل، مخاطبین و حساب‌های بانکی/صندوق در لوکال و سوپابیس حذف می‌شوند، اما کالاهای انبار باقی می‌مانند.
                  </p>
                </div>
              </label>

              {/* گزینه دوم: ریست ۱۰۰٪ نقطه صفر */}
              <label
                className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition-colors ${
                  resetMode === 'full'
                    ? 'border-rose-500 bg-rose-50/50 ring-1 ring-rose-500'
                    : 'border-slate-200 hover:bg-slate-50'
                }`}
              >
                <input
                  type="radio"
                  name="factoryResetMode"
                  disabled={isResetting}
                  checked={resetMode === 'full'}
                  onChange={() => setResetMode('full')}
                  className="mt-1 text-rose-600 focus:ring-rose-500"
                />
                <div className="space-y-0.5">
                  <span className="text-xs font-bold text-rose-800 block">
                    ریست کامل کارخانه نقطه صفر (حذف ۱۰۰٪ داده‌ها شامل مخاطبین، بانک، صندوق و انبار)
                  </span>
                  <p className="text-[11px] text-rose-600 leading-normal">
                    تمام داده‌های مالی، فاکتورها، مخاطبین، حساب‌های بانکی و صندوق، انبار کالاها و تنظیمات در حافظه محلی و دیتابیس ابری سوپابیس نابود شده و به صفر کارخانه بازمی‌گردند. فقط حساب کاربری و لایسنس حفظ می‌شوند.
                  </p>
                </div>
              </label>
            </div>

            {/* گارد امنیتی ۱: تایپ عبارت تأییدیه سخت‌گیرانه */}
            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-700 flex items-center gap-1.5">
                  <Key className="w-3.5 h-3.5 text-slate-500" />
                  تأییدیه امنیتی جهت انهدام قطعی داده‌ها:
                </span>
                <button
                  type="button"
                  onClick={() => setConfirmPhraseInput('حذف داده‌های مالی')}
                  className="text-[10px] text-indigo-600 hover:text-indigo-800 underline cursor-pointer"
                >
                  درج عبارت «حذف داده‌های مالی»
                </button>
              </div>
              <input
                type="text"
                value={confirmPhraseInput}
                onChange={(e) => setConfirmPhraseInput(e.target.value)}
                disabled={isResetting}
                placeholder="عبارت «حذف داده‌های مالی» یا «RESET» را تایپ فرمایید"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-rose-500 bg-white"
              />
            </div>

            {/* گارد امنیتی ۲: چک‌باکس پذیرش مسئولیت انهدام دائمی */}
            <label className="flex items-start gap-2.5 p-2 rounded-lg cursor-pointer text-xs text-slate-700 hover:bg-slate-50">
              <input
                type="checkbox"
                checked={acknowledgedRisk}
                onChange={(e) => setAcknowledgedRisk(e.target.checked)}
                disabled={isResetting}
                className="mt-0.5 rounded text-rose-600 focus:ring-rose-500"
              />
              <span className="text-[11px] leading-tight text-slate-600">
                تأیید می‌کنم که این عملیات غیرقابل بازگشت است و تمام اسناد، چک‌ها و تراکنش‌های ابری (Supabase) و کش‌های آفلاین این مستأجر نابود خواهند شد.
              </span>
            </label>

            {/* نمایش وضعیت گام‌به‌گام حین پردازش */}
            {isResetting && resetProgressStep && (
              <div className="p-3 bg-[#fbf4df] border border-[#eee0ae] rounded-xl text-xs text-[#8b7332] flex items-center gap-2 animate-pulse">
                <RotateCcw className="w-4 h-4 animate-spin text-[#b79a4a] shrink-0" />
                <span>{resetProgressStep}</span>
              </div>
            )}

            {/* دکمه‌های اقدام */}
            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => {
                  setShowResetModal(false);
                  setConfirmPhraseInput('');
                  setAcknowledgedRisk(false);
                }}
                disabled={isResetting}
                className="px-4 py-2 border border-slate-200 text-slate-700 hover:bg-slate-100 rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                انصراف
              </button>
              <button
                type="button"
                onClick={handleConfirmFactoryReset}
                disabled={
                  isResetting ||
                  !acknowledgedRisk ||
                  (confirmPhraseInput.trim() !== 'حذف داده‌های مالی' && confirmPhraseInput.trim().toUpperCase() !== 'RESET')
                }
                className={`px-5 py-2 text-white rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 shadow-sm ${
                  !acknowledgedRisk ||
                  (confirmPhraseInput.trim() !== 'حذف داده‌های مالی' && confirmPhraseInput.trim().toUpperCase() !== 'RESET')
                    ? 'bg-slate-300 text-slate-500 cursor-not-allowed shadow-none'
                    : resetMode === 'full'
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : 'bg-indigo-600 hover:bg-indigo-700'
                }`}
              >
                {isResetting ? (
                  <>
                    <RotateCcw className="w-3.5 h-3.5 animate-spin" />
                    <span>در حال اجرای ریست دوگانه...</span>
                  </>
                ) : (
                  <>
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>تأیید نهایی و اجرای ریست فکتوری</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* مودال شخصی‌سازی داشبورد و کاتالوگ نقش‌ها */}
      {showDashboardCustomizer && (
        <ModalPortal onClose={() => setShowDashboardCustomizer(false)} className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-slate-950/60 p-3 sm:p-5">
          <div className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-2xl border border-[var(--habino-border)] bg-[var(--habino-surface)] p-4 text-[var(--habino-ink)] shadow-2xl sm:p-6" dir="rtl">
            <div className="mb-4 flex items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-black">شخصی‌سازی داشبورد من</h2>
                <p className="mt-1 text-xs text-[var(--habino-ink-muted)]">ویجت‌ها و ترتیب نمایش فقط برای این کاربر ذخیره می‌شود.</p>
              </div>
              <button type="button" onClick={() => setShowDashboardCustomizer(false)} className="rounded-lg p-2 text-[var(--habino-ink-muted)] hover:bg-[var(--habino-surface-secondary)]" aria-label="بستن شخصی‌سازی داشبورد">
                <X className="h-4 w-4" />
              </button>
            </div>

            {dashboardLayoutError && <p role="alert" className="mb-3 rounded-xl bg-rose-50 p-3 text-xs text-rose-800 dark:bg-rose-950/40 dark:text-rose-200">{dashboardLayoutError}</p>}
            <div className="space-y-2">
              {dashboardWidgets.map(widget => {
                const visible = isDashboardWidgetVisible(widget.id);
                const orderIndex = dashboardLayout.order.filter(id => dashboardWidgetIds.has(id) && dashboardLayout.visibleWidgetIds.includes(id)).indexOf(widget.id);
                return (
                  <div key={widget.id} data-dashboard-widget-setting={widget.id} className="flex items-center justify-between gap-3 rounded-xl border border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] p-3">
                    <label className="flex min-w-0 items-center gap-2 text-sm font-semibold">
                      <input type="checkbox" checked={visible} onChange={() => toggleDashboardWidget(widget.id)} />
                      <span className="truncate">{widget.titleFa}</span>
                      <span className="text-[10px] font-medium text-[var(--habino-ink-muted)]">{widget.category}</span>
                    </label>
                    <div className="flex shrink-0 items-center gap-1">
                      <button type="button" disabled={!visible || orderIndex <= 0} onClick={() => moveDashboardWidget(widget.id, -1)} className="rounded-md border border-[var(--habino-border)] px-2 py-1 text-xs disabled:opacity-40" aria-label={`بالا بردن ${widget.titleFa}`}>↑</button>
                      <button type="button" disabled={!visible || orderIndex < 0 || orderIndex >= dashboardLayout.visibleWidgetIds.length - 1} onClick={() => moveDashboardWidget(widget.id, 1)} className="rounded-md border border-[var(--habino-border)] px-2 py-1 text-xs disabled:opacity-40" aria-label={`پایین بردن ${widget.titleFa}`}>↓</button>
                    </div>
                  </div>
                );
              })}
            </div>

            {currentUser?.role === 'tenant_owner' && currentUser.tenantId === activeTenant?.id && !isReadOnlyImpersonation && (
              <section className="mt-6 border-t border-[var(--habino-border)] pt-5" aria-labelledby="dashboard-role-policy-title">
                <h3 id="dashboard-role-policy-title" className="text-sm font-black">کاتالوگ مجاز هر نقش</h3>
                <p className="mt-1 text-xs text-[var(--habino-ink-muted)]">مالک می‌تواند قالب نقش را محدود کند؛ مجوزهای پایه همچنان اعمال می‌شوند و این تنظیم نمی‌تواند دسترسی مالی اعطا کند.</p>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <label htmlFor="dashboard-policy-role" className="text-xs font-bold">نقش سازمانی</label>
                  <select
                    id="dashboard-policy-role"
                    value={dashboardPolicyRole}
                    onChange={event => {
                      setDashboardPolicyRole(event.target.value as TenantUserRole);
                      setDashboardPolicyError(null);
                    }}
                    className="rounded-lg border border-[var(--habino-border)] bg-[var(--habino-surface)] px-3 py-2 text-xs text-[var(--habino-ink)]"
                  >
                    <option value="tenant_accountant">حسابدار</option>
                    <option value="tenant_cashier">صندوقدار</option>
                    <option value="tenant_inventory">انباردار</option>
                    <option value="tenant_auditor">حسابرس</option>
                  </select>
                </div>
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  {DASHBOARD_WIDGET_REGISTRY.map(widget => {
                    const selected = dashboardPolicyDraft.includes(widget.id);
                    return (
                      <label key={widget.id} className="flex items-center gap-2 rounded-lg border border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] p-2.5 text-xs">
                        <input
                          type="checkbox"
                          checked={selected}
                          onChange={() => setDashboardPolicyDraft(previous => selected
                            ? previous.filter(id => id !== widget.id)
                            : [...previous, widget.id])}
                        />
                        <span>{widget.titleFa}</span>
                      </label>
                    );
                  })}
                </div>
                {dashboardPolicyError && <p role="alert" className="mt-3 text-xs font-semibold text-rose-700 dark:text-rose-300">{dashboardPolicyError}</p>}
                <button type="button" disabled={dashboardPolicySaving} onClick={() => void saveDashboardPolicy()} className="mt-3 rounded-xl bg-[var(--habino-accent)] px-4 py-2 text-xs font-bold text-[var(--habino-accent-contrast)] disabled:opacity-50">
                  {dashboardPolicySaving ? 'در حال ذخیره…' : 'ذخیره الگوی نقش'}
                </button>
              </section>
            )}
          </div>
        </ModalPortal>
      )}
      {canManageWorkspace && <TenantWorkflowWelcomeModal
        isOpen={showWelcomeGuide}
        onClose={() => setShowWelcomeGuide(false)}
        openingPeriodStatus={openingStatusForGuide}
        onStartOpeningPeriod={handleStartOpeningPeriod}
        onFinishOpeningPeriod={handleFinishOpeningPeriod}
        onNavigateToClients={() => onNavigate('clients')}
        onNavigateToInventory={() => onNavigate('inventory')}
        onNavigateToBanks={() => onNavigate('banks')}
        onNavigateToInvoices={() => onNavigate('invoices')}
        onNavigateToLedger={() => onNavigate('ledger')}
        tenantName={settings.name}
        isPostReset={isPostResetGuide}
        isSuperAdminContext={currentUser?.role === 'super_admin'}
      />}
    </div>
  );
};
