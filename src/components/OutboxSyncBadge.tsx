import React, { useState, useEffect, useMemo } from 'react';
import {
  offlineOutbox,
  OutboxItem,
  isPermanentLogicError,
  isNonRetriableSchemaError,
  isAuthDeferredSyncError
} from '../lib/offlineOutboxQueue';
import { useAccounting } from '../lib/store';
import {
  requestSupabaseLogin,
  SUPABASE_LOGIN_SUCCEEDED_EVENT
} from '../lib/supabaseAuth';
import {
  CloudUpload,
  CheckCircle2,
  RefreshCw,
  AlertCircle,
  Trash2,
  Eye,
  X,
  RotateCw,
  AlertTriangle,
  PauseCircle,
  WifiOff
} from 'lucide-react';
import { toPersianDigits } from '../lib/currencyUtils';
import { ModalPortal } from './common/ModalPortal';
import { ConfirmDialog } from './common/ConfirmDialog';

const TYPE_LABELS_FA: Record<OutboxItem['type'], string> = {
  invoice: 'فاکتور',
  transaction: 'تراکنش نقدی/بانکی',
  client: 'طرف‌حساب',
  client_delete: 'حذف طرف‌حساب',
  inventory: 'کالا / خدمت انبار',
  warehouse: 'انبار',
  warehouseOperation: 'انبارگردانی / انتقال انبار',
  inventoryStructure: 'گروه کالا / انبار',
  check: 'چک',
  entries: 'ردیف‌های دفتر کل',
  entries_delete: 'حذف ردیف‌های دفتر کل',
  installment: 'قسط',
  loanContract: 'قرارداد وام',
  bankAccount: 'حساب بانکی/صندوق',
  signature: 'امضای دیجیتال',
  equityProfile: 'پروفایل سهامداری',
  equityOwnership: 'سهم مالکیت',
  equityEvent: 'رویداد سرمایه',
  fixedAsset: 'دارایی ثابت'
};

const summarizeOutboxItem = (item: OutboxItem): { title: string; subtitle?: string } => {
  const p = item.payload || {};
  switch (item.type) {
    case 'invoice': {
      const inv = p.invoice || p;
      const num = inv?.invoiceNumber || inv?.number || inv?.id || item.id;
      return {
        title: `فاکتور شماره ${num}`,
        subtitle: inv?.clientName ? `طرف‌حساب: ${inv.clientName}` : undefined
      };
    }
    case 'transaction': {
      return {
        title: p.category || p.description || 'تراکنش مالی',
        subtitle: p.clientName ? `طرف‌حساب: ${p.clientName}` : undefined
      };
    }
    case 'client': {
      return {
        title: p.name || p.id || 'طرف‌حساب',
        subtitle: p.phone || undefined
      };
    }
    case 'client_delete': {
      return {
        title: `حذف طرف‌حساب (${typeof p === 'string' ? p : p.clientId || p.id || ''})`
      };
    }
    case 'inventory': {
      const invItem = p.item || p;
      if (p.operation === 'delete') {
        return {
          title: `حذف از انبار (${invItem?.name || p.id || item.id})`,
          subtitle: invItem?.code ? `کد: ${invItem.code}` : undefined
        };
      }
      return {
        title: invItem?.name || 'کالا / خدمت انبار',
        subtitle: invItem?.code ? `کد: ${invItem.code}` : undefined
      };
    }
    case 'check': {
      const chk = p.check || p;
      return {
        title: `چک شماره ${chk?.checkNumber || chk?.id || ''}`,
        subtitle: chk?.clientName ? `طرف‌حساب: ${chk.clientName}` : chk?.bankName
      };
    }
    case 'bankAccount': {
      return {
        title: p.bankName || p.accountTitle || 'حساب صندوق/بانک',
        subtitle: p.accountNumber || undefined
      };
    }
    case 'installment': {
      return {
        title: `قسط شماره ${p.installmentNumber || ''} ${p.clientName ? `- ${p.clientName}` : ''}`.trim()
      };
    }
    case 'entries': {
      const arr = Array.isArray(p) ? p : Array.isArray(p.entries) ? p.entries : [p];
      const firstDoc = arr[0]?.documentNumber;
      return {
        title: firstDoc ? `سند دفتر کل ${firstDoc}` : 'ثبت ردیف‌های دفتر کل',
        subtitle: `${toPersianDigits(arr.length)} ردیف`
      };
    }
    case 'entries_delete': {
      const ids = Array.isArray(p) ? p : Array.isArray(p.ids) ? p.ids : [];
      return {
        title: 'حذف ردیف‌های دفتر کل',
        subtitle: `${toPersianDigits(ids.length)} ردیف`
      };
    }
    case 'signature': {
      return {
        title: `امضای پیش‌فاکتور (${p.signerName || p.invoiceId || ''})`
      };
    }
    default:
      return { title: TYPE_LABELS_FA[item.type] || item.type };
  }
};

export const OutboxSyncBadge: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { impersonationSession, canMutateData, activeTenantId, currentUser } = useAccounting();
  const isReadOnlySupportSession = Boolean(impersonationSession?.isActive && impersonationSession.readOnly);
  const isSuperAdminOutsideTenant = currentUser?.role === 'super_admin' && activeTenantId === 'all';
  const [queueItems, setQueueItems] = useState<OutboxItem[]>([]);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [retryingItemId, setRetryingItemId] = useState<string | null>(null);
  const [lastSyncResult, setLastSyncResult] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState<boolean>(false);
  const [cleanupConfirm, setCleanupConfirm] = useState<boolean>(false);
  const [confirmDeleteItemId, setConfirmDeleteItemId] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine
  );
  const items = useMemo(
    () => queueItems.filter(item => item.tenantId === activeTenantId),
    [activeTenantId, queueItems]
  );

  useEffect(() => {
    const unsubscribe = offlineOutbox.subscribe(currentItems => {
      setQueueItems(currentItems);
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    const updateOnlineStatus = () => setIsOnline(navigator.onLine);
    window.addEventListener('online', updateOnlineStatus);
    window.addEventListener('offline', updateOnlineStatus);
    return () => {
      window.removeEventListener('online', updateOnlineStatus);
      window.removeEventListener('offline', updateOnlineStatus);
    };
  }, []);

  useEffect(() => {
    const handleLoginSuccess = () => {
      setLastSyncResult('ورود موفق بود؛ اسناد صف به‌صورت خودکار همگام می‌شوند.');
      window.setTimeout(() => setLastSyncResult(null), 5000);
    };
    window.addEventListener(SUPABASE_LOGIN_SUCCEEDED_EVENT, handleLoginSuccess);
    return () => window.removeEventListener(SUPABASE_LOGIN_SUCCEEDED_EVENT, handleLoginSuccess);
  }, []);

  useEffect(() => {
    if (items.length === 0 && lastSyncResult) {
      setLastSyncResult(null);
    }
  }, [items.length, lastSyncResult]);

  const pendingItems = items.filter(i => i.status === 'pending' || i.status === 'failed' || i.status === 'syncing');
  const pendingCount = pendingItems.length;
  const failedItems = items.filter(i => i.status === 'failed');
  const hasUnrecoverableOrFailedItems = failedItems.length > 0;
  const attentionItems = items.filter(item =>
    item.status === 'failed' ||
    Boolean(item.errorMessage && /conflict|تعارض|version|نسخه/i.test(item.errorMessage))
  );
  const hasAttentionItems = attentionItems.length > 0;
  const hasVersionConflict = attentionItems.some(item =>
    Boolean(item.errorMessage && /conflict|تعارض|version|نسخه/i.test(item.errorMessage))
  );
  const pendingError = items.find(i =>
    (i.status === 'pending' || i.status === 'failed') && i.errorMessage
  )?.errorMessage;
  const blockReason = offlineOutbox.getBeforeTenantFlushBlockReason(activeTenantId);
  const firstAttentionItem = attentionItems[0];

  useEffect(() => {
    if (!drawerOpen || !firstAttentionItem) return;
    const frame = window.requestAnimationFrame(() => {
      const itemElement = document.getElementById(`outbox-item-${encodeURIComponent(firstAttentionItem.id)}`);
      itemElement?.scrollIntoView({ block: 'center' });
      itemElement?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [drawerOpen, firstAttentionItem?.id]);

  const handleManualSync = async () => {
    if (isSyncing || isReadOnlySupportSession || !canMutateData('update').allowed) return;
    setIsSyncing(true);
    setLastSyncResult(null);
    try {
      const result = await offlineOutbox.flushQueue({ retryFailed: true });
      const remainingItems = offlineOutbox.getPendingItems().filter(item => item.tenantId === activeTenantId);
      const latestError = remainingItems.find(item => item.errorMessage)?.errorMessage;
      const syncedForTenant = Math.min(result.synced, pendingCount);
      if (syncedForTenant > 0) {
        setLastSyncResult(
          remainingItems.length > 0
            ? `${toPersianDigits(syncedForTenant)} سند همگام شد؛ ${toPersianDigits(remainingItems.length)} باقی ماند`
            : `${toPersianDigits(syncedForTenant)} سند همگام شد`
        );
      } else if (remainingItems.some(item => item.status === 'failed')) {
        setLastSyncResult(latestError || `${toPersianDigits(remainingItems.length)} سند با خطا مواجه شد`);
      } else if (remainingItems.length > 0) {
        const blockReason = offlineOutbox.getBeforeTenantFlushBlockReason(activeTenantId);
        setLastSyncResult(latestError || blockReason || 'ارسال انجام نشد؛ وضعیت نشست یا همگام‌سازی ابری را بررسی کنید.');
      } else {
        setLastSyncResult('صف خالی است');
      }
      setTimeout(() => setLastSyncResult(null), 5000);
    } catch {
      setLastSyncResult('خطا در ارتباط');
      setTimeout(() => setLastSyncResult(null), 4000);
    } finally {
      setIsSyncing(false);
    }
  };

  const handleRetrySingleItem = async (id: string) => {
    if (isSyncing || retryingItemId || isReadOnlySupportSession || !canMutateData('update').allowed) return;
    setRetryingItemId(id);
    try {
      const res = await offlineOutbox.retryItem(id);
      if (res.synced) {
        setLastSyncResult('سند با موفقیت همگام‌سازی شد');
      } else {
        const blockReason = offlineOutbox.getBeforeTenantFlushBlockReason(activeTenantId);
        setLastSyncResult(res.error || blockReason || 'ارسال این سند انجام نشد؛ دلیل توقف را بررسی کنید.');
      }
      setTimeout(() => setLastSyncResult(null), 5000);
    } finally {
      setRetryingItemId(null);
    }
  };

  const handleRemoveSingleItem = (id: string) => {
    if (isReadOnlySupportSession || !canMutateData('delete').allowed) return;
    offlineOutbox.removeItem(id);
    setConfirmDeleteItemId(null);
  };

  const handleCleanupDefective = () => {
    setCleanupConfirm(true);
  };

  const confirmCleanupDefective = () => {
    failedItems.forEach(item => {
      offlineOutbox.removeItem(item.id);
    });
    setCleanupConfirm(false);
    setLastSyncResult('آیتم‌های ناموفق از صف پاک‌سازی شدند');
    setTimeout(() => setLastSyncResult(null), 4000);
  };

  if (isReadOnlySupportSession || isSuperAdminOutsideTenant) {
    return null;
  }

  // Show empty state when queue has no items
  if (items.length === 0 && !lastSyncResult) {
    return (
      <>
        <span role="status" aria-live="polite" className="sr-only">صف آفلاین همگام است.</span>
        <button
          onClick={handleManualSync}
          aria-label="بررسی همگام‌سازی؛ صف خالی است"
          className={`${compact ? 'flex' : 'hidden md:flex'} items-center gap-1.5 rounded-xl border border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] px-2.5 py-1.5 text-xs font-medium text-[var(--habino-ink-muted)] transition-colors hover:bg-[var(--habino-surface-hover)] cursor-pointer`}
          title="صف آفلاین همگام است - کلیک جهت بررسی مجدد"
        >
          <CheckCircle2 className="w-3.5 h-3.5 text-[var(--habino-positive)]" />
          <span className={compact ? 'hidden sm:inline text-[11px]' : 'text-[11px]'}>همگام</span>
        </button>
      </>
    );
  }

  const statusLabel = isSyncing
    ? `در حال ارسال · ${toPersianDigits(pendingCount)} مورد`
    : hasAttentionItems
      ? `نیازمند بررسی · ${toPersianDigits(attentionItems.length)} مورد`
      : pendingCount > 0 && !isOnline
        ? `قطع ارتباط · ${toPersianDigits(pendingCount)} در صف`
        : pendingCount > 0 && blockReason
          ? `معلق · ${toPersianDigits(pendingCount)} در صف`
          : pendingCount > 0
            ? `در انتظار · ${toPersianDigits(pendingCount)} در صف`
            : 'همگام';

  return (
    <>
      <span role="status" aria-live="polite" className="sr-only">
        {lastSyncResult || statusLabel}
      </span>
      <div className="flex items-center gap-1.5">
        <button
          onClick={hasAttentionItems
            ? () => {
                setDrawerOpen(true);
              }
            : handleManualSync}
          disabled={isSyncing}
          aria-label={hasAttentionItems
            ? `بررسی ${toPersianDigits(attentionItems.length)} سند نیازمند رسیدگی`
            : `همگام‌سازی؛ ${toPersianDigits(pendingCount)} سند در صف`}
          aria-expanded={hasAttentionItems ? drawerOpen : undefined}
          aria-haspopup={hasAttentionItems ? 'dialog' : undefined}
          className={`flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
            isSyncing
              ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200'
              : hasAttentionItems
                ? 'border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] text-[var(--habino-danger)] hover:bg-[var(--habino-surface-hover)]'
                : pendingCount > 0
                  ? 'border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] text-[var(--habino-warning)] hover:bg-[var(--habino-surface-hover)]'
                  : 'border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] text-[var(--habino-ink-muted)] hover:bg-[var(--habino-surface-hover)]'
          }`}
          title={hasAttentionItems
            ? `بررسی مورد خطادار${firstAttentionItem?.errorMessage ? `: ${firstAttentionItem.errorMessage}` : ''}`
            : pendingCount > 0
              ? `${toPersianDigits(pendingCount)} سند در صف ارسال آفلاین${pendingError ? `: ${pendingError}` : ' - کلیک جهت ارسال فوری'}`
            : 'همگام‌سازی'}
        >
          {isSyncing ? (
            <RefreshCw className="habino-sync-spin w-3.5 h-3.5 animate-spin text-[var(--habino-positive)]" />
          ) : hasAttentionItems ? (
            <AlertTriangle className="w-3.5 h-3.5 text-[var(--habino-danger)]" />
          ) : pendingCount > 0 && !isOnline ? (
            <WifiOff className="w-3.5 h-3.5 text-[var(--habino-warning)]" />
          ) : pendingCount > 0 && blockReason ? (
            <PauseCircle className="w-3.5 h-3.5 text-[var(--habino-warning)]" />
          ) : pendingCount > 0 ? (
            <CloudUpload className="w-3.5 h-3.5 text-[var(--habino-warning)]" />
          ) : (
            <CheckCircle2 className="w-3.5 h-3.5 text-[var(--habino-positive)]" />
          )}
          <span className={compact ? 'hidden sm:inline text-[11px] max-w-[190px] truncate' : 'text-[11px] max-w-[220px] truncate'}>
            {lastSyncResult
              ? lastSyncResult
              : statusLabel}
          </span>
          {compact && pendingCount > 0 && !lastSyncResult && (
            <span className="text-[10px] sm:hidden">{toPersianDigits(pendingCount)}</span>
          )}
        </button>

        {pendingCount > 0 && (
          <button
            onClick={() => setDrawerOpen(true)}
            aria-label="مشاهده جزئیات اسناد صف آفلاین"
            className="flex items-center gap-1 rounded-xl border border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] px-2 py-1.5 text-[11px] font-medium text-[var(--habino-ink-body)] transition-colors hover:bg-[var(--habino-surface-hover)] cursor-pointer"
            title={hasAttentionItems ? 'بررسی مستقیم مورد نیازمند رسیدگی' : 'مشاهده فهرست و دلیل خطای اسناد صف آفلاین'}
          >
            {hasAttentionItems
              ? <AlertTriangle className="w-3.5 h-3.5 text-[var(--habino-danger)]" />
              : <Eye className="w-3.5 h-3.5 text-[var(--habino-ink-muted)]" />}
            <span className="hidden md:inline">{hasVersionConflict ? 'بررسی تعارض' : hasAttentionItems ? 'بررسی خطا' : 'جزئیات'}</span>
          </button>
        )}

        {hasUnrecoverableOrFailedItems && !isSyncing && (
          <button
            onClick={handleCleanupDefective}
            aria-label="پاک‌سازی آیتم‌های ناموفق از صف آفلاین"
            className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[var(--habino-border)] px-3.5 py-2 text-xs font-medium text-[var(--habino-danger)] transition-colors hover:bg-[var(--habino-surface-hover)]"
            title={`${toPersianDigits(failedItems.length)} آیتم ناموفق - پاک‌سازی از حافظه محلی`}
          >
            <Trash2 className="w-3 h-3" />
            <span className="text-[10px] hidden sm:inline">پاک‌سازی ناموفق</span>
          </button>
        )}
      </div>

      {/* Outbox Inspection & Recovery Modal */}
      {drawerOpen && (
        <ModalPortal
          closeOnBackdrop
          onClose={() => {
            setDrawerOpen(false);
            setConfirmDeleteItemId(null);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
        >
        <div
          dir="rtl"
          className="w-full max-w-2xl"
          role="dialog"
          aria-modal="true"
          aria-label="جزئیات صف همگام‌سازی آفلاین"
        >
          <div className="flex max-h-[85vh] flex-col overflow-hidden rounded-2xl border border-[var(--habino-border)] bg-[var(--habino-surface)] shadow-lg">
            <div className="flex items-center justify-between border-b border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] px-5 py-4">
              <div className="flex items-center gap-2.5">
                <CloudUpload className="w-5 h-5 text-[var(--habino-accent)]" />
                <div>
                  <h3 className="text-sm font-bold text-[var(--habino-ink)]">
                    وضعیت صف همگام‌سازی آفلاین ({toPersianDigits(pendingCount)} مورد)
                  </h3>
                  <p className="text-[11px] text-[var(--habino-ink-muted)]">
                    اسناد منتظر ارسال یا دارای خطا در حافظه امن مرورگر نگه‌داری می‌شوند.
                  </p>
                </div>
              </div>
              <button
                onClick={() => {
                  setDrawerOpen(false);
                  setConfirmDeleteItemId(null);
                }}
                aria-label="بستن پنجره صف آفلاین"
                className="cursor-pointer rounded-lg p-1.5 text-[var(--habino-ink-muted)] hover:bg-[var(--habino-surface-hover)] hover:text-[var(--habino-ink)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 space-y-3 overflow-y-auto p-4">
              {pendingItems.length === 0 ? (
                <div role="status" aria-live="polite" className="py-8 text-center text-sm text-[var(--habino-ink-muted)]">
                  همه اسناد با موفقیت همگام‌سازی شده‌اند و صف خالی است.
                </div>
              ) : (
                pendingItems.map(item => {
                  const summary = summarizeOutboxItem(item);
                  const isFailed = item.status === 'failed';
                  const isSchemaErr = Boolean(item.errorMessage && isNonRetriableSchemaError(item.errorMessage));
                  const isLogicErr = Boolean(item.errorMessage && isPermanentLogicError(item.errorMessage));
                  const needsSupabaseLogin = Boolean(item.errorMessage && isAuthDeferredSyncError(item.errorMessage));
                  const needsDbMigrationHint = Boolean(
                    item.errorMessage && (
                      item.errorMessage.includes('LEDGER_UNBALANCED') ||
                      item.errorMessage.includes('مایگریشن دسترسی RLS')
                    )
                  );

                  return (
                    <div
                      key={item.id}
                      id={`outbox-item-${encodeURIComponent(item.id)}`}
                      tabIndex={-1}
                      className={`rounded-xl border p-3.5 transition-colors ${
                        isFailed
                          ? 'border-[var(--habino-danger)] bg-[var(--habino-surface-secondary)]'
                          : 'border-[var(--habino-border)] bg-[var(--habino-surface-secondary)]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2 mb-1">
                            <span className="text-[10px] font-bold text-[var(--habino-ink-muted)]">
                              {TYPE_LABELS_FA[item.type] || item.type}
                            </span>
                            <span className={`text-[10px] font-semibold ${
                              isFailed
                                ? 'text-[var(--habino-danger)]'
                                : 'text-[var(--habino-warning)]'
                            }`}>
                              {isFailed ? 'متوقف شده / نیازمند بررسی' : 'در انتظار ارسال'}
                            </span>
                            <span className="text-[10px] text-[var(--habino-ink-muted)]">
                              تلاش: {toPersianDigits(item.attempts)} از {toPersianDigits(item.maxAttempts)}
                            </span>
                          </div>
                          <div className="truncate text-xs font-bold text-[var(--habino-ink)]">
                            {summary.title}
                          </div>
                          {summary.subtitle && (
                            <div className="mt-0.5 text-[11px] text-[var(--habino-ink-body)]">
                              {summary.subtitle}
                            </div>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            onClick={() => handleRetrySingleItem(item.id)}
                            disabled={isSyncing || retryingItemId === item.id}
                            className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[var(--habino-border)] bg-[var(--habino-surface)] px-3.5 py-2 text-xs font-medium text-[var(--habino-ink-body)] hover:bg-[var(--habino-surface-hover)] disabled:opacity-50"
                            title="تلاش مجدد برای ارسال این سند"
                          >
                            <RotateCw className={`habino-sync-spin w-3 h-3 ${retryingItemId === item.id ? 'animate-spin' : ''}`} />
                            <span>ارسال مجدد</span>
                          </button>
                          {needsSupabaseLogin && (
                            <button
                              type="button"
                              onClick={requestSupabaseLogin}
                              className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-[var(--habino-accent)] px-3.5 py-2 text-xs font-semibold text-[var(--habino-accent-contrast)] hover:bg-[var(--habino-accent-hover)]"
                              title="ورود دوباره برای تأیید نشست ابری و همگام‌سازی خودکار صف"
                            >
                              <span>ورود / تایید نشست ابری</span>
                            </button>
                          )}
                          <button
                            onClick={() => setConfirmDeleteItemId(item.id)}
                            className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[var(--habino-border)] px-3.5 py-2 text-xs font-medium text-[var(--habino-danger)] hover:bg-[var(--habino-surface-hover)]"
                            title="حذف این مورد از صف همگام‌سازی"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>

                      {item.errorMessage && (
                        <div className="mt-2.5 flex items-start gap-2 rounded-lg border border-[var(--habino-border)] bg-[var(--habino-surface)] px-3 py-2 text-[11px] text-[var(--habino-danger)]">
                          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--habino-danger)]" />
                          <div className="space-y-1">
                            <div className="break-words">{item.errorMessage}</div>
                            {(isSchemaErr || needsDbMigrationHint) && (
                              <div className="text-[10px] text-[var(--habino-ink-muted)]">
                                راهنما: برای رفع این خطا در پایگاه داده ابری، اطمینان حاصل کنید آخرین مایگریشن Supabase اجرا شده است.
                              </div>
                            )}
                            {isLogicErr && !needsDbMigrationHint && (
                              <div className="text-[10px] text-[var(--habino-ink-muted)]">
                                راهنما: این خطا به دلیل اعتبارسنجی منطقی یا تداخل مالکیت مستأجر متوقف شده است.
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] px-5 py-3.5">
              <div role="status" aria-live="polite" className="text-[11px] text-[var(--habino-ink-muted)]">
                {lastSyncResult || 'پس از اتصال به اینترنت و احراز هویت Supabase، ارسال خودکار انجام می‌شود.'}
              </div>
              <div className="flex items-center gap-2">
                {hasUnrecoverableOrFailedItems && (
                  <button
                    onClick={handleCleanupDefective}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[var(--habino-border)] px-3.5 py-2 text-xs font-medium text-[var(--habino-danger)] hover:bg-[var(--habino-surface-hover)]"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>پاک‌سازی ناموفق‌ها ({toPersianDigits(failedItems.length)})</span>
                  </button>
                )}
                <button
                  onClick={handleManualSync}
                  disabled={isSyncing || pendingCount === 0}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--habino-accent)] px-3.5 py-2 text-xs font-semibold text-[var(--habino-accent-contrast)] hover:bg-[var(--habino-accent-hover)] disabled:opacity-50"
                >
                  <RefreshCw className={`habino-sync-spin w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                  <span>تلاش مجدد همه</span>
                </button>
              </div>
            </div>
          </div>
        </div>
        </ModalPortal>
      )}

      {/* Cleanup confirmation dialog */}
      <ConfirmDialog
        isOpen={cleanupConfirm}
        title="پاک‌سازی آیتم‌های ناموفق"
        message={`${toPersianDigits(failedItems.length)} آیتم ناموفق از صف محلی حذف می‌شود و به‌صورت خودکار قابل‌بازیابی نخواهد بود. آیا ادامه می‌دهید؟`}
        confirmText="پاک‌سازی آیتم‌ها"
        tone="danger"
        onCancel={() => setCleanupConfirm(false)}
        onConfirm={confirmCleanupDefective}
      />
      <ConfirmDialog
        isOpen={Boolean(confirmDeleteItemId)}
        title="حذف سند از صف آفلاین"
        message="این سند از صف محلی حذف می‌شود و دیگر برای همگام‌سازی خودکار ارسال نخواهد شد. آیا ادامه می‌دهید؟"
        confirmText="حذف از صف"
        tone="danger"
        onCancel={() => setConfirmDeleteItemId(null)}
        onConfirm={() => {
          if (confirmDeleteItemId) handleRemoveSingleItem(confirmDeleteItemId);
        }}
      />
    </>
  );
};
