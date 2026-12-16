import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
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
  RotateCw
} from 'lucide-react';
import { toPersianDigits } from '../lib/currencyUtils';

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
  const [queueItems, setQueueItems] = useState<OutboxItem[]>([]);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [retryingItemId, setRetryingItemId] = useState<string | null>(null);
  const [lastSyncResult, setLastSyncResult] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState<boolean>(false);
  const [cleanupConfirm, setCleanupConfirm] = useState<boolean>(false);
  const [confirmDeleteItemId, setConfirmDeleteItemId] = useState<string | null>(null);
  const items = useMemo(
    () => currentUser?.role === 'super_admin'
      ? queueItems
      : queueItems.filter(item => item.tenantId === activeTenantId),
    [activeTenantId, currentUser?.role, queueItems]
  );

  useEffect(() => {
    const unsubscribe = offlineOutbox.subscribe(currentItems => {
      setQueueItems(currentItems);
    });
    return () => unsubscribe();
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
  const pendingError = items.find(i =>
    (i.status === 'pending' || i.status === 'failed') && i.errorMessage
  )?.errorMessage;

  const handleManualSync = async () => {
    if (isSyncing || isReadOnlySupportSession || !canMutateData('update').allowed) return;
    setIsSyncing(true);
    setLastSyncResult(null);
    try {
      const result = await offlineOutbox.flushQueue({ retryFailed: true });
      const remainingItems = offlineOutbox.getPendingItems().filter(item =>
        currentUser?.role === 'super_admin' || item.tenantId === activeTenantId
      );
      const latestError = remainingItems.find(item => item.errorMessage)?.errorMessage;
      if (result.synced > 0) {
        setLastSyncResult(
          remainingItems.length > 0
            ? `${toPersianDigits(result.synced)} سند همگام شد؛ ${toPersianDigits(remainingItems.length)} باقی ماند`
            : `${toPersianDigits(result.synced)} سند همگام شد`
        );
      } else if (result.failed > 0) {
        setLastSyncResult(latestError || `${toPersianDigits(result.failed)} سند با خطا مواجه شد`);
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
    if (cleanupConfirm) {
      failedItems.forEach(item => {
        offlineOutbox.removeItem(item.id);
      });
      setCleanupConfirm(false);
      setLastSyncResult('آیتم‌های ناموفق از صف پاک‌سازی شدند');
      setTimeout(() => setLastSyncResult(null), 4000);
    } else {
      setCleanupConfirm(true);
    }
  };

  if (isReadOnlySupportSession) {
    return null;
  }

  // Show empty state when queue has no items
  if (items.length === 0 && !lastSyncResult) {
    return (
      <button
        onClick={handleManualSync}
        aria-label="بررسی همگام‌سازی؛ صف خالی است"
        className={`${compact ? 'flex' : 'hidden md:flex'} items-center gap-1.5 px-2.5 py-1.5 bg-slate-50 hover:bg-slate-100 text-slate-600 border border-slate-200 rounded-xl text-xs font-medium transition-all cursor-pointer`}
        title="صف آفلاین همگام است - کلیک جهت بررسی مجدد"
      >
        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
        <span className={compact ? 'hidden sm:inline text-[11px]' : 'text-[11px]'}>همگام</span>
      </button>
    );
  }

  return (
    <>
      <div className="flex items-center gap-1.5">
        <button
          onClick={handleManualSync}
          disabled={isSyncing}
          aria-label={`همگام‌سازی؛ ${pendingCount} سند در صف`}
          className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-semibold shadow-xs transition-all cursor-pointer ${
            pendingCount > 0
              ? 'bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300'
              : 'bg-emerald-50 text-emerald-800 border border-emerald-300'
          }`}
          title={pendingCount > 0
            ? `${toPersianDigits(pendingCount)} سند در صف ارسال آفلاین${pendingError ? `: ${pendingError}` : ' - کلیک جهت ارسال فوری'}`
            : 'همگام‌سازی'}
        >
          {isSyncing ? (
            <RefreshCw className="w-3.5 h-3.5 text-amber-600 animate-spin" />
          ) : pendingCount > 0 ? (
            <CloudUpload className="w-3.5 h-3.5 text-amber-600 animate-bounce" />
          ) : (
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
          )}
          <span className={compact ? 'hidden sm:inline text-[11px] max-w-[190px] truncate' : 'text-[11px] max-w-[220px] truncate'}>
            {isSyncing
              ? 'در حال همگام‌سازی...'
              : lastSyncResult
              ? lastSyncResult
              : `${toPersianDigits(pendingCount)} در صف آفلاین`}
          </span>
          {compact && pendingCount > 0 && !lastSyncResult && (
            <span className="text-[10px] sm:hidden">{toPersianDigits(pendingCount)}</span>
          )}
          {pendingCount > 0 && !isSyncing && (
            <span className="w-2 h-2 rounded-full bg-amber-500 animate-ping" />
          )}
        </button>

        {pendingCount > 0 && (
          <button
            onClick={() => setDrawerOpen(true)}
            aria-label="مشاهده جزئیات اسناد صف آفلاین"
            className="flex items-center gap-1 px-2 py-1.5 rounded-xl text-[11px] font-medium bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 transition-all cursor-pointer"
            title="مشاهده فهرست و دلیل خطای اسناد صف آفلاین"
          >
            <Eye className="w-3.5 h-3.5 text-slate-600" />
            <span className="hidden md:inline">جزئیات</span>
          </button>
        )}

        {hasUnrecoverableOrFailedItems && !isSyncing && (
          <button
            onClick={handleCleanupDefective}
            aria-label="پاک‌سازی آیتم‌های ناموفق از صف آفلاین"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-medium transition-all cursor-pointer bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100"
            title={`${toPersianDigits(failedItems.length)} آیتم ناموفق - پاک‌سازی از حافظه محلی`}
          >
            <Trash2 className="w-3 h-3" />
            <span className="text-[10px] hidden sm:inline">پاک‌سازی ناموفق</span>
          </button>
        )}
      </div>

      {/* Outbox Inspection & Recovery Modal */}
      {drawerOpen && typeof document !== 'undefined' && createPortal(
        <div
          dir="rtl"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-label="جزئیات صف همگام‌سازی آفلاین"
        >
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-2xl max-h-[85vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 bg-slate-50">
              <div className="flex items-center gap-2.5">
                <CloudUpload className="w-5 h-5 text-amber-600" />
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    وضعیت صف همگام‌سازی آفلاین ({toPersianDigits(pendingCount)} مورد)
                  </h3>
                  <p className="text-[11px] text-slate-500">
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
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200 hover:text-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 overflow-y-auto space-y-3 flex-1">
              {pendingItems.length === 0 ? (
                <div className="text-center py-8 text-slate-500 text-sm">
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
                      className={`rounded-xl border p-3.5 transition-all ${
                        isFailed
                          ? 'bg-rose-50/70 border-rose-200'
                          : 'bg-amber-50/50 border-amber-200'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2 mb-1">
                            <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-800 text-white">
                              {TYPE_LABELS_FA[item.type] || item.type}
                            </span>
                            <span className={`px-2 py-0.5 rounded-md text-[10px] font-semibold ${
                              isFailed
                                ? 'bg-rose-100 text-rose-800'
                                : 'bg-amber-100 text-amber-800'
                            }`}>
                              {isFailed ? 'متوقف شده / نیازمند بررسی' : 'در انتظار ارسال'}
                            </span>
                            <span className="text-[10px] text-slate-500">
                              تلاش: {toPersianDigits(item.attempts)} از {toPersianDigits(item.maxAttempts)}
                            </span>
                          </div>
                          <div className="text-xs font-bold text-slate-900 truncate">
                            {summary.title}
                          </div>
                          {summary.subtitle && (
                            <div className="text-[11px] text-slate-600 mt-0.5">
                              {summary.subtitle}
                            </div>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            onClick={() => handleRetrySingleItem(item.id)}
                            disabled={isSyncing || retryingItemId === item.id}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium bg-white border border-slate-300 text-slate-700 hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
                            title="تلاش مجدد برای ارسال این سند"
                          >
                            <RotateCw className={`w-3 h-3 ${retryingItemId === item.id ? 'animate-spin' : ''}`} />
                            <span>ارسال مجدد</span>
                          </button>
                          {needsSupabaseLogin && (
                            <button
                              type="button"
                              onClick={requestSupabaseLogin}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-amber-600 text-white hover:bg-amber-700 cursor-pointer"
                              title="ورود دوباره برای تأیید نشست ابری و همگام‌سازی خودکار صف"
                            >
                              <span>ورود / تایید نشست ابری</span>
                            </button>
                          )}
                          {confirmDeleteItemId === item.id ? (
                            <div className="flex items-center gap-1">
                              <button
                                onClick={() => handleRemoveSingleItem(item.id)}
                                className="px-2 py-1 rounded-lg text-[11px] font-semibold bg-rose-600 text-white hover:bg-rose-700 cursor-pointer"
                              >
                                تایید حذف
                              </button>
                              <button
                                onClick={() => setConfirmDeleteItemId(null)}
                                className="px-2 py-1 rounded-lg text-[11px] bg-white border border-slate-300 text-slate-600 hover:bg-slate-100 cursor-pointer"
                              >
                                لغو
                              </button>
                            </div>
                          ) : (
                            <button
                              onClick={() => setConfirmDeleteItemId(item.id)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium bg-white border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer"
                              title="حذف این مورد از صف همگام‌سازی"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </div>

                      {item.errorMessage && (
                        <div className="mt-2.5 rounded-lg bg-white/90 border border-rose-200/80 px-3 py-2 text-[11px] text-rose-800 flex items-start gap-2">
                          <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5" />
                          <div className="space-y-1">
                            <div className="break-words">{item.errorMessage}</div>
                            {(isSchemaErr || needsDbMigrationHint) && (
                              <div className="text-[10px] text-slate-600">
                                راهنما: برای رفع این خطا در پایگاه داده ابری، اطمینان حاصل کنید آخرین مایگریشن Supabase اجرا شده است.
                              </div>
                            )}
                            {isLogicErr && !needsDbMigrationHint && (
                              <div className="text-[10px] text-slate-600">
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

            <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 border-t border-slate-200 bg-slate-50">
              <div className="text-[11px] text-slate-500">
                {lastSyncResult || 'پس از اتصال به اینترنت و احراز هویت Supabase، ارسال خودکار انجام می‌شود.'}
              </div>
              <div className="flex items-center gap-2">
                {hasUnrecoverableOrFailedItems && (
                  <button
                    onClick={handleCleanupDefective}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-medium bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>پاک‌سازی ناموفق‌ها ({toPersianDigits(failedItems.length)})</span>
                  </button>
                )}
                <button
                  onClick={handleManualSync}
                  disabled={isSyncing || pendingCount === 0}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl text-xs font-semibold bg-amber-600 text-white hover:bg-amber-700 disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                  <span>تلاش مجدد همه</span>
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Cleanup confirmation dialog */}
      {cleanupConfirm && typeof document !== 'undefined' && createPortal(
        <div
          dir="rtl"
          className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-xl border border-rose-200 p-6 shadow-xl max-w-sm w-full">
            <h3 className="text-base font-bold text-rose-900 mb-2">پاک‌سازی آیتم‌های ناموفق</h3>
            <p className="text-xs leading-relaxed text-rose-800 mb-4">
              {toPersianDigits(failedItems.length)} آیتم دارای خطای پایدار یا متوقف‌شده در صف آفلاین وجود دارد. این آیتم‌ها به‌صورت خودکار مجدداً ارسال نمی‌شوند؛ با تایید این مرحله، این موارد از حافظه محلی و IndexedDB پاک می‌شوند.
            </p>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setCleanupConfirm(false)}
                className="px-4 py-2 text-xs text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                انصراف
              </button>
              <button
                onClick={handleCleanupDefective}
                className="px-4 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg cursor-pointer"
              >
                بله، پاک کن
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </>
  );
};
