import React, { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, Filter, RefreshCw, Search, ShieldAlert, ShieldCheck, UserCheck } from 'lucide-react';
import {
  AuditCategoryFilter,
  AuditView,
  SystemAuditEvent,
  getAuditActionLabelFa,
  getAuditOutcomeLabelFa,
  getAuditResourceLabelFa,
  getAuditRoleLabelFa,
  listPaginatedAuditEvents
} from '../lib/systemAuditService';
import { toPersianDigits } from '../lib/currencyUtils';
import { ClientDiagnosticsBundle, collectSanitizedDiagnosticsBundle } from '../lib/clientDiagnosticsBundle';

interface SystemAuditLogPanelProps {
  tenantId: string;
  tenantName?: string;
  consentActive?: boolean;
  initialView?: AuditView;
}

const PAGE_SIZE = 50;

export const SystemAuditLogPanel: React.FC<SystemAuditLogPanelProps> = ({
  tenantId,
  tenantName,
  consentActive = false,
  initialView = 'security'
}) => {
  const [events, setEvents] = useState<SystemAuditEvent[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [view, setView] = useState<AuditView>(initialView);
  const [categoryFilter, setCategoryFilter] = useState<AuditCategoryFilter>('all');
  const [outcomeFilter, setOutcomeFilter] = useState<'all' | 'succeeded' | 'failed'>('all');
  const [daysFilter, setDaysFilter] = useState<'7' | '30' | '90' | 'all'>('30');

  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [downloadLoading, setDownloadLoading] = useState(false);
  const [diagnosticsLoading, setDiagnosticsLoading] = useState(false);
  const [diagnosticsError, setDiagnosticsError] = useState<string | null>(null);
  const [diagnostics, setDiagnostics] = useState<ClientDiagnosticsBundle | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const logScope = view === 'technical' ? 'habino_technical' : 'tenant_security';
  const requestCategory = view === 'technical'
    ? categoryFilter === 'all' ? 'all' : 'technical'
    : categoryFilter === 'platform_sync' || categoryFilter === 'technical' ? 'all' : categoryFilter;

  useEffect(() => {
    setView(initialView);
    setDiagnostics(null);
    setDiagnosticsError(null);
  }, [initialView, tenantId]);

  useEffect(() => {
    const handleFactoryReset = (event: Event) => {
      const detail = (event as CustomEvent<{ tenantId?: string }>).detail;
      if (!detail?.tenantId || detail.tenantId === tenantId || tenantId === 'all') {
        setRefreshKey(key => key + 1);
      }
    };
    window.addEventListener('habino_factory_reset_occurred', handleFactoryReset);
    return () => window.removeEventListener('habino_factory_reset_occurred', handleFactoryReset);
  }, [tenantId]);

  useEffect(() => {
    setPage(1);
  }, [tenantId, categoryFilter, outcomeFilter, daysFilter, search, view]);

  useEffect(() => {
    let cancelled = false;
    if (!tenantId || tenantId === 'all' || (view === 'security' && !consentActive)) {
      setEvents([]);
      setTotalCount(0);
      setTotalPages(1);
      setLoading(false);
      setError(null);
      return;
    }
    setLoading(true);
    setError(null);

    listPaginatedAuditEvents({
      tenantId,
      page,
      pageSize: PAGE_SIZE,
      category: requestCategory,
      logScope,
      outcome: outcomeFilter,
      days: daysFilter,
      search
    })
      .then(result => {
        if (!cancelled) {
          setEvents(view === 'technical' ? result.events : result.events.filter(r => r.tenantId === tenantId));
          setTotalCount(result.totalCount);
          setTotalPages(result.totalPages);
          setLoading(false);
        }
      })
      .catch(fetchError => {
        if (!cancelled) {
          setEvents([]);
          setTotalCount(0);
          setTotalPages(1);
          setError(fetchError instanceof Error ? fetchError.message : 'بارگذاری گزارش ممیزی ناموفق بود.');
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [tenantId, consentActive, page, requestCategory, logScope, outcomeFilter, daysFilter, search, refreshKey, view]);

  const loadAllFilteredEvents = async (): Promise<SystemAuditEvent[]> => {
    const firstPage = await listPaginatedAuditEvents({
      tenantId,
      page: 1,
      pageSize: 100,
      category: requestCategory,
      logScope,
      outcome: outcomeFilter,
      days: daysFilter,
      search
    });
    const allEvents = [...firstPage.events];
    for (let nextPage = 2; nextPage <= firstPage.totalPages; nextPage += 1) {
      const result = await listPaginatedAuditEvents({
        tenantId,
        page: nextPage,
        pageSize: 100,
        category: requestCategory,
        logScope,
        outcome: outcomeFilter,
        days: daysFilter,
        search
      });
      allEvents.push(...result.events);
    }
    return allEvents;
  };

  const downloadFile = (name: string, contents: string, mimeType: string) => {
    const url = URL.createObjectURL(new Blob([contents], { type: mimeType }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = name;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  };

  const downloadReport = async (format: 'json' | 'csv') => {
    setDownloadLoading(true);
    setError(null);
    try {
      const allEvents = await loadAllFilteredEvents();
      const rows = allEvents.map(event => ({
        timestamp: event.createdAt,
        tenantId: event.tenantId,
        actorName: event.actorName || '',
        actorEmail: event.actorEmail || '',
        actorId: event.actorId || '',
        actorRole: event.actorRole,
        action: event.action,
        actionLabelFa: getAuditActionLabelFa(event.action),
        resourceType: event.resourceType || '',
        resourceId: event.resourceId || '',
        outcome: event.outcome,
        reasonCode: event.reasonCode || '',
        correlationId: event.correlationId || '',
        source: event.eventSource
      }));
      if (format === 'json') {
        downloadFile(`habino-security-audit-${tenantId}-${Date.now()}.json`, JSON.stringify(rows, null, 2), 'application/json');
      } else {
        const headers = Object.keys(rows[0] || {
          timestamp: '', tenantId: '', actorName: '', actorEmail: '', actorRole: '',
          action: '', actionLabelFa: '', resourceType: '', resourceId: '', outcome: '', reasonCode: '', source: ''
        });
        const quote = (value: unknown) => `"${String(value ?? '').replace(/"/g, '""')}"`;
        const csv = [headers.join(','), ...rows.map(row => headers.map(key => quote(row[key as keyof typeof row])).join(','))].join('\r\n');
        downloadFile(`habino-security-audit-${tenantId}-${Date.now()}.csv`, `\uFEFF${csv}`, 'text/csv;charset=utf-8');
      }
    } catch (downloadError) {
      setError(downloadError instanceof Error ? downloadError.message : 'تهیه فایل گزارش ناموفق بود.');
    } finally {
      setDownloadLoading(false);
    }
  };

  const downloadTechnicalBundle = async () => {
    setDownloadLoading(true);
    setError(null);
    try {
      const [allEvents, diagnosticBundle] = await Promise.all([
        loadAllFilteredEvents(),
        collectSanitizedDiagnosticsBundle(tenantId)
      ]);
      setDiagnostics(diagnosticBundle);
      downloadFile(
        `habino-technical-logs-${tenantId}-${Date.now()}.json`,
        JSON.stringify({
          generatedAt: new Date().toISOString(),
          filters: { days: daysFilter, outcome: outcomeFilter },
          diagnostics: diagnosticBundle,
          events: allEvents.map(event => ({
            timestamp: event.createdAt,
            actorRole: event.actorRole,
            action: event.action,
            reasonCode: event.reasonCode,
            source: event.eventSource,
            outcome: event.outcome
          }))
        }, null, 2),
        'application/json'
      );
    } catch (downloadError) {
      setError(downloadError instanceof Error ? downloadError.message : 'تهیه بسته لاگ فنی ناموفق بود.');
    } finally {
      setDownloadLoading(false);
    }
  };

  const loadTechnicalDiagnostics = async () => {
    setDiagnosticsLoading(true);
    setDiagnosticsError(null);
    try {
      setDiagnostics(await collectSanitizedDiagnosticsBundle(tenantId));
    } catch (diagnosticError) {
      setDiagnosticsError(diagnosticError instanceof Error ? diagnosticError.message : 'تهیه گزارش عیب‌یابی فنی ناموفق بود.');
    } finally {
      setDiagnosticsLoading(false);
    }
  };

  return (
    <section className="space-y-4" dir="rtl">
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="نوع گزارش مستأجر">
        <button
          type="button"
          role="tab"
          aria-selected={view === 'security'}
          onClick={() => { setView('security'); setCategoryFilter('all'); setPage(1); }}
          className={`rounded-xl px-4 py-2 text-xs font-bold ${view === 'security' ? 'bg-emerald-700 text-white' : 'border border-slate-200 bg-white text-slate-700'}`}
        >
          لاگ امنیتی (به درخواست و مجوز مستأجر)
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={view === 'technical'}
          onClick={() => { setView('technical'); setCategoryFilter('all'); setPage(1); }}
          className={`rounded-xl px-4 py-2 text-xs font-bold ${view === 'technical' ? 'bg-indigo-700 text-white' : 'border border-slate-200 bg-white text-slate-700'}`}
        >
          لاگ فنی هابینو
        </button>
      </div>
      {!tenantId || tenantId === 'all' ? (
        <section className="rounded-2xl border border-slate-200 bg-slate-50 p-6 text-right">
          <h2 className="text-sm font-black text-slate-800">یک مستأجر مشخص را انتخاب کنید</h2>
        </section>
      ) : view === 'security' && !consentActive ? (
        <section className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-right" dir="rtl">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-amber-700" />
            <h2 className="font-black text-amber-950 text-sm">
              مشاهده لاگ امنیتی «{tenantName || tenantId}» نیازمند مجوز فعال مستأجر است
            </h2>
          </div>
          <p className="mt-2 text-xs leading-6 text-amber-900">
            رضایت ۳۰ دقیقه‌ای یا ۲۴ ساعته باید از تنظیمات همان فضای کاری فعال شود. تا آن زمان جدول و دانلود لاگ امنیتی مسدود است؛ لاگ فنی هابینو بدون نیاز به این مجوز در دسترس پشتیبانی است.
          </p>
        </section>
      ) : (
        <>
          <div className={`rounded-2xl p-3.5 text-xs leading-6 flex flex-wrap items-center justify-between gap-2 ${
            view === 'technical' ? 'border border-indigo-200 bg-indigo-50 text-indigo-950' : 'border border-emerald-200 bg-emerald-50 text-emerald-950'
          }`}>
            <div className="flex items-center gap-2">
              {view === 'technical'
                ? <ShieldAlert className="h-4 w-4 text-indigo-700 shrink-0" />
                : <UserCheck className="h-4 w-4 text-emerald-700 shrink-0" />}
              <span>
                {view === 'technical'
                  ? <>لاگ فنی هابینو برای این فضای کاری؛ شامل خطاهای همگام‌سازی، صف آفلاین، اجرای کلاینت و توازن عرضی.</>
                  : <>لاگ امنیتی مستأجر <strong>«{tenantName || tenantId}»</strong> با مجوز فعال؛ نمایش دقیق «چه کسی، با چه نقشی، چه عملیاتی انجام داده است».</>}
              </span>
            </div>
            <span className="font-mono text-[11px] font-bold text-emerald-800">
              مجموع رخداد: {toPersianDigits(totalCount)}
            </span>
          </div>

          {view === 'technical' && (
            <section className="space-y-3 rounded-2xl border border-indigo-200 bg-white p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-black text-slate-900">گزارش عیب‌یابی فنی مستأجر</h3>
                  <p className="mt-1 text-[11px] leading-5 text-slate-500">خطاهای همگام‌سازی، CLIENT_RUNTIME_ERROR و CROSS_MODULE_DRIFT_DETECTED همراه با وضعیت صف آفلاین؛ بدون اسناد یا ارقام مالی.</p>
                </div>
                <button
                  type="button"
                  onClick={() => void loadTechnicalDiagnostics()}
                  disabled={diagnosticsLoading}
                  className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-bold text-indigo-800 disabled:opacity-50"
                >
                  {diagnosticsLoading ? 'در حال تهیه گزارش...' : 'تهیه گزارش عیب‌یابی فنی'}
                </button>
              </div>
              {diagnosticsError && <p role="alert" className="rounded-lg bg-rose-50 p-2 text-xs text-rose-700">{diagnosticsError}</p>}
              {diagnostics && (
                <div className="grid gap-2 text-xs sm:grid-cols-2 lg:grid-cols-4">
                  <div className="rounded-lg bg-slate-50 p-2">وضعیت شبکه: <strong>{diagnostics.isOnline ? 'متصل' : 'قطع'}</strong></div>
                  <div className="rounded-lg bg-slate-50 p-2">صف معلق/خطادار: <strong>{toPersianDigits(diagnostics.indexedDb.pendingCount)}</strong></div>
                  <div className="rounded-lg bg-slate-50 p-2">کدهای خطا: <strong>{toPersianDigits(diagnostics.indexedDb.failedCount)}</strong></div>
                  <div className="rounded-lg bg-slate-50 p-2">آخرین همگام‌سازی: <strong>{diagnostics.lastSyncMeta ? new Date(diagnostics.lastSyncMeta).toLocaleString('fa-IR') : 'ثبت‌نشده'}</strong></div>
                  {diagnostics.indexedDb.items.length > 0 && (
                    <div className="space-y-1 rounded-lg bg-slate-50 p-2 sm:col-span-2 lg:col-span-4">
                      {diagnostics.indexedDb.items.slice(0, 10).map((item, index) => (
                        <div key={`${item.tableName}-${item.operation}-${index}`} className="flex flex-wrap justify-between gap-2 font-mono text-[10px] text-slate-600">
                          <span>{item.tableName} · {item.operation}</span>
                          <span>retry {item.retryCount} · {item.lastErrorCode || 'no-error-code'}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </section>
          )}

          <div className="grid grid-cols-1 gap-2 rounded-2xl border border-slate-200 bg-white p-4 lg:grid-cols-12">
            <div className="relative lg:col-span-4">
              <Search className="absolute right-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                value={search}
                onChange={event => setSearch(event.target.value)}
                placeholder={view === 'technical' ? 'جستجو در نوع رخداد فنی' : 'جستجو: نام/ایمیل کاربر، عملیات، شماره سند یا شناسه'}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pr-9 pl-3 text-xs"
              />
            </div>
            <div className="flex items-center gap-1.5 lg:col-span-2">
              <Filter className="h-3.5 w-3.5 text-slate-400 shrink-0" />
              <select
                value={categoryFilter}
                onChange={e => setCategoryFilter(e.target.value as AuditCategoryFilter)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs"
              >
                <option value="all">همه دسته‌ها</option>
                {view === 'technical' ? (
                  <option value="technical">همه رخدادهای فنی</option>
                ) : (
                  <>
                    <option value="security">ورود و امنیت</option>
                    <option value="financial">اسناد و عملیات مالی</option>
                    <option value="settings_users">تنظیمات و کاربران</option>
                  </>
                )}
              </select>
            </div>
            <div className="lg:col-span-2">
              <select
                value={outcomeFilter}
                onChange={e => setOutcomeFilter(e.target.value as 'all' | 'succeeded' | 'failed')}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs"
              >
                <option value="all">همه وضعیت‌ها</option>
                <option value="succeeded">فقط موفق</option>
                <option value="failed">فقط ناموفق</option>
              </select>
            </div>
            <div className="lg:col-span-2">
              <select
                value={daysFilter}
                onChange={e => setDaysFilter(e.target.value as '7' | '30' | '90' | 'all')}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs"
              >
                <option value="7">۷ روز اخیر</option>
                <option value="30">۳۰ روز اخیر</option>
                <option value="90">۹۰ روز اخیر</option>
                <option value="all">کل آرشیو</option>
              </select>
            </div>
            <div className="flex gap-2 lg:col-span-2">
              <button
                type="button"
                onClick={() => setRefreshKey(value => value + 1)}
                disabled={loading}
                className="flex flex-1 items-center justify-center gap-1 rounded-xl border border-slate-200 px-2.5 py-2 text-xs font-bold text-slate-700 disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                بروزرسانی
              </button>
              {view === 'technical' ? (
                <button
                  type="button"
                  onClick={() => void downloadTechnicalBundle()}
                  disabled={totalCount === 0 || downloadLoading}
                  className="flex items-center justify-center gap-1 rounded-xl bg-indigo-700 px-3 py-2 text-xs font-bold text-white disabled:opacity-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  {downloadLoading ? 'آماده‌سازی...' : 'دانلود بسته لاگ فنی (JSON)'}
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => void downloadReport('json')}
                    disabled={totalCount === 0 || downloadLoading}
                    className="flex items-center justify-center gap-1 rounded-xl bg-slate-900 px-3 py-2 text-xs font-bold text-white disabled:opacity-50"
                  >
                    <Download className="h-3.5 w-3.5" />
                    JSON
                  </button>
                  <button
                    type="button"
                    onClick={() => void downloadReport('csv')}
                    disabled={totalCount === 0 || downloadLoading}
                    className="flex items-center justify-center gap-1 rounded-xl bg-emerald-700 px-3 py-2 text-xs font-bold text-white disabled:opacity-50"
                  >
                    <Download className="h-3.5 w-3.5" />
                    CSV
                  </button>
                </>
              )}
            </div>
          </div>

          {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">{error}</p>}
          {loading ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-xs text-slate-500">در حال دریافت گزارش از پایگاه داده...</div>
          ) : events.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-xs text-slate-500">
              {error ? 'گزارش ممیزی دریافت نشد.' : 'در این بازه و فیلتر، رویدادی یافت نشد.'}
            </div>
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
              <table className="w-full min-w-[920px] text-right text-xs">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th className="p-3">زمان سرور</th>
                    <th className="p-3">{view === 'technical' ? 'منشأ' : 'کاربر عامل و نقش (چه کسی)'}</th>
                    <th className="p-3">{view === 'technical' ? 'نوع رخداد فنی' : 'شرح عملیات (چه کاری)'}</th>
                    {view === 'security' && <th className="p-3">بخش / شناسه هدف</th>}
                    <th className="p-3">وضعیت</th>
                    <th className="p-3">{view === 'technical' ? 'علت / منشأ' : 'پیگیری / منشأ'}</th>
                  </tr>
                </thead>
                <tbody>
                  {events.map(event => (
                    <tr key={event.id} className="border-t border-slate-100 align-top">
                      <td className="whitespace-nowrap p-3 font-mono text-slate-600">{new Date(event.createdAt).toLocaleString('fa-IR')}</td>
                      <td className="p-3">
                        {view === 'technical' ? (
                          <div className="text-[11px] font-semibold text-indigo-700">سامانه فنی</div>
                        ) : (
                          <>
                        <div className="font-bold text-slate-900">
                          {event.actorName || event.actorEmail || event.actorId || 'کاربر سامانه'}
                        </div>
                        {event.actorEmail && (
                          <div className="mt-0.5 font-mono text-[10px] text-slate-500 dir-ltr text-right">{event.actorEmail}</div>
                        )}
                        <div className="mt-0.5 text-[11px] text-indigo-700 font-semibold">{getAuditRoleLabelFa(event.actorRole)}</div>
                          </>
                        )}
                      </td>
                      <td className="p-3">
                        <div className="font-bold text-slate-900">{getAuditActionLabelFa(event.action)}</div>
                        <div className="mt-0.5 font-mono text-[10px] text-slate-400">{event.action}</div>
                      </td>
                      {view === 'security' && <td className="p-3">
                        <div className="font-semibold text-slate-700">{getAuditResourceLabelFa(event.resourceType)}</div>
                        <div className="mt-0.5 break-all font-mono text-[11px] text-slate-500">{event.resourceId || '—'}</div>
                      </td>}
                      <td className="p-3">
                        <span className={`inline-flex rounded-md px-2 py-0.5 text-[10px] font-bold ${
                          event.outcome === 'failed'
                            ? 'bg-rose-100 text-rose-800'
                            : event.outcome === 'succeeded'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-slate-100 text-slate-700'
                        }`}>
                          {getAuditOutcomeLabelFa(event.outcome)}
                        </span>
                        {event.reasonCode && (
                          <div className="mt-1 font-mono text-[10px] text-slate-500">{event.reasonCode}</div>
                        )}
                      </td>
                      <td className="p-3">
                        {view === 'security' && <div className="break-all font-mono text-[10px] text-slate-500">{event.correlationId || '—'}</div>}
                        {view === 'technical' && event.reasonCode && <div className="break-all font-mono text-[10px] text-slate-500">{event.reasonCode}</div>}
                        <span className={`mt-1 inline-flex rounded px-1.5 py-0.5 text-[10px] font-bold ${
                          event.eventSource === 'database' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                        }`}>
                          {event.eventSource === 'database' ? 'پایگاه داده' : 'برنامه'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 p-3 text-[11px] text-slate-600">
                <span>
                  صفحه {toPersianDigits(page)} از {toPersianDigits(totalPages)} · نمایش {toPersianDigits(events.length)} از {toPersianDigits(totalCount)} رخداد
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={page <= 1 || loading}
                    onClick={() => setPage(p => Math.max(1, p - 1))}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 font-bold disabled:opacity-40"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                    قبلی
                  </button>
                  <button
                    type="button"
                    disabled={page >= totalPages || loading}
                    onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 font-bold disabled:opacity-40"
                  >
                    بعدی
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
};

export default SystemAuditLogPanel;
