import React, { useEffect, useMemo, useState } from 'react';
import { useAccounting } from '../lib/store';
import { ChevronLeft, ChevronRight, Download, Filter, RefreshCw, Search, ShieldAlert, ShieldCheck, UserCheck } from 'lucide-react';
import {
  AuditCategoryFilter,
  SystemAuditEvent,
  getAuditActionLabelFa,
  getAuditOutcomeLabelFa,
  getAuditResourceLabelFa,
  getAuditRoleLabelFa,
  listPaginatedAuditEvents
} from '../lib/systemAuditService';
import { habinoFinancialAuditLogger, HabinoFinancialAuditEvent } from '../lib/errorLogger';
import { toPersianDigits } from '../lib/currencyUtils';

interface SystemAuditLogPanelProps {
  tenantId: string;
  tenantName?: string;
  consentActive?: boolean;
}

const PAGE_SIZE = 50;

export const SystemAuditLogPanel: React.FC<SystemAuditLogPanelProps> = ({
  tenantId,
  tenantName,
  consentActive = false
}) => {
  const { systemAuditLogs, auditLogs } = useAccounting();
  const [events, setEvents] = useState<SystemAuditEvent[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<AuditCategoryFilter>('all');
  const [outcomeFilter, setOutcomeFilter] = useState<'all' | 'succeeded' | 'failed'>('all');
  const [daysFilter, setDaysFilter] = useState<'7' | '30' | '90' | 'all'>('30');

  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [localDriftEvents, setLocalDriftEvents] = useState<HabinoFinancialAuditEvent[]>(() =>
    habinoFinancialAuditLogger.getEvents(100).filter(e => e.eventType === 'CROSS_MODULE_DRIFT_DETECTED')
  );

  useEffect(() => {
    const unsubscribe = habinoFinancialAuditLogger.subscribe(allEvents => {
      setLocalDriftEvents(allEvents.filter(e => e.eventType === 'CROSS_MODULE_DRIFT_DETECTED'));
    });
    return unsubscribe;
  }, []);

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
  }, [tenantId, categoryFilter, outcomeFilter, daysFilter, search]);

  useEffect(() => {
    let cancelled = false;
    if (!consentActive || !tenantId || tenantId === 'all') {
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
      category: categoryFilter,
      outcome: outcomeFilter,
      days: daysFilter,
      search
    })
      .then(result => {
        if (!cancelled) {
          setEvents(result.events.filter(r => r.tenantId === tenantId));
          setTotalCount(result.totalCount);
          setTotalPages(result.totalPages);
          setLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          const localSystem = systemAuditLogs
            .filter(log => log.tenantId === tenantId)
            .map(log => ({
              id: log.id,
              tenantId: log.tenantId,
              actorId: log.actorId,
              actorName: null,
              actorEmail: null,
              actorRole: log.actorRole,
              action: log.action,
              resourceType: log.resourceType,
              resourceId: log.resourceId,
              correlationId: log.correlationId,
              outcome: log.outcome,
              reasonCode: log.reasonCode,
              eventSource: 'application' as const,
              createdAt: log.timestamp
            }));
          const localAuth = auditLogs
            .filter(log => log.tenantId === tenantId)
            .map(log => ({
              id: log.id,
              tenantId: log.tenantId,
              actorId: log.userId,
              actorName: log.userFullName,
              actorEmail: null,
              actorRole: log.action,
              action: log.action,
              resourceType: log.resource,
              resourceId: log.details,
              correlationId: '-',
              outcome: 'succeeded' as const,
              reasonCode: null,
              eventSource: 'application' as const,
              createdAt: log.timestamp
            }));
          const combined = [...localSystem, ...localAuth];
          setEvents(combined);
          setTotalCount(combined.length);
          setTotalPages(1);
          setError(null);
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [tenantId, consentActive, page, categoryFilter, outcomeFilter, daysFilter, search, refreshKey, systemAuditLogs, auditLogs]);

  const visibleLocalDriftEvents = useMemo(
    () => (consentActive && tenantId && tenantId !== 'all'
      ? localDriftEvents.filter(e => e.tenantId === tenantId)
      : []),
    [localDriftEvents, tenantId, consentActive]
  );

  const downloadReport = () => {
    const report = events.map(event => ({
      timestamp: event.createdAt,
      tenantId: event.tenantId,
      actorName: event.actorName,
      actorEmail: event.actorEmail,
      actorId: event.actorId,
      actorRole: event.actorRole,
      action: event.action,
      actionLabelFa: getAuditActionLabelFa(event.action),
      resourceType: event.resourceType,
      resourceId: event.resourceId,
      outcome: event.outcome,
      reasonCode: event.reasonCode,
      correlationId: event.correlationId,
      source: event.eventSource
    }));
    const url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `habino-audit-${tenantId}-p${page}-${Date.now()}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="space-y-4" dir="rtl">
      {!consentActive || !tenantId || tenantId === 'all' ? (
        <section className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-right" dir="rtl">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-amber-700" />
            <h2 className="font-black text-amber-950 text-sm">
              مشاهده لاگ‌های امنیتی ورود و رخدادهای «{tenantName || tenantId}» نیازمند مجوز مستأجر است
            </h2>
          </div>
          <p className="mt-2 text-xs leading-6 text-amber-900">
            مطابق سیاست محرمانگی هابینو، در این بخش فقط لاگ‌های امنیتی مستأجر انتخاب‌شده با مجوز ۲۴ ساعته فعال نمایش داده می‌شود. برای تغییر مستأجر، از دایرکتوری مستأجران یک سازمان دارای مجوز فعال را انتخاب فرمایید.
          </p>
        </section>
      ) : (
        <>
          {visibleLocalDriftEvents.length > 0 && (
            <div className="rounded-2xl border border-indigo-200 bg-indigo-50/70 p-4">
              <div className="flex items-center gap-2">
                <ShieldAlert className="h-4 w-4 text-indigo-700" />
                <h3 className="text-sm font-black text-indigo-950">رخدادهای توازن ثبت‌شده این مستأجر</h3>
              </div>
              <div className="mt-3 grid gap-2 md:grid-cols-2">
                {visibleLocalDriftEvents.slice(0, 6).map(evt => (
                  <article key={evt.id} className="rounded-xl border border-indigo-200 bg-white p-3 text-xs">
                    <p className="font-bold text-indigo-950">{evt.summaryFa}</p>
                    <p className="mt-1 font-mono text-[11px] text-slate-600">
                      {evt.metadata?.reasonCode || evt.docIdentifier || 'WATCHDOG'}
                    </p>
                    <time className="mt-1 block text-[10px] text-slate-400">{evt.timestamp}</time>
                  </article>
                ))}
              </div>
            </div>
          )}
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs leading-6 text-emerald-950 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <UserCheck className="h-4 w-4 text-emerald-700 shrink-0" />
              <span>
                لاگ ممیزی شفاف مستأجر <strong>«{tenantName || tenantId}»</strong> (با مجوز فعال) · نمایش دقیق «چه کسی، با چه نقشی، چه عملیاتی انجام داده است».
              </span>
            </div>
            <span className="font-mono text-[11px] font-bold text-emerald-800">
              مجموع رخداد: {toPersianDigits(totalCount)}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-2 rounded-2xl border border-slate-200 bg-white p-4 lg:grid-cols-12">
            <div className="relative lg:col-span-4">
              <Search className="absolute right-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                value={search}
                onChange={event => setSearch(event.target.value)}
                placeholder="جستجو: نام/ایمیل کاربر، عملیات، شماره سند یا شناسه"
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
                <option value="security">ورود و امنیت</option>
                <option value="financial">اسناد و عملیات مالی</option>
                <option value="settings_users">تنظیمات و کاربران</option>
                <option value="platform_sync">همگام‌سازی و پشتیبانی</option>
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
              <button
                type="button"
                onClick={downloadReport}
                disabled={events.length === 0}
                title="دریافت JSON"
                className="flex items-center justify-center gap-1 rounded-xl bg-slate-900 px-3 py-2 text-xs font-bold text-white disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" />
              </button>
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
                    <th className="p-3">کاربر عامل و نقش (چه کسی)</th>
                    <th className="p-3">شرح عملیات (چه کاری)</th>
                    <th className="p-3">بخش / شناسه هدف</th>
                    <th className="p-3">وضعیت</th>
                    <th className="p-3">پیگیری / منشأ</th>
                  </tr>
                </thead>
                <tbody>
                  {events.map(event => (
                    <tr key={event.id} className="border-t border-slate-100 align-top">
                      <td className="whitespace-nowrap p-3 font-mono text-slate-600">{new Date(event.createdAt).toLocaleString('fa-IR')}</td>
                      <td className="p-3">
                        <div className="font-bold text-slate-900">
                          {event.actorName || event.actorEmail || event.actorId || 'کاربر سامانه'}
                        </div>
                        {event.actorEmail && (
                          <div className="mt-0.5 font-mono text-[10px] text-slate-500 dir-ltr text-right">{event.actorEmail}</div>
                        )}
                        <div className="mt-0.5 text-[11px] text-indigo-700 font-semibold">{getAuditRoleLabelFa(event.actorRole)}</div>
                      </td>
                      <td className="p-3">
                        <div className="font-bold text-slate-900">{getAuditActionLabelFa(event.action)}</div>
                        <div className="mt-0.5 font-mono text-[10px] text-slate-400">{event.action}</div>
                      </td>
                      <td className="p-3">
                        <div className="font-semibold text-slate-700">{getAuditResourceLabelFa(event.resourceType)}</div>
                        <div className="mt-0.5 break-all font-mono text-[11px] text-slate-500">{event.resourceId || '—'}</div>
                      </td>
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
                        <div className="break-all font-mono text-[10px] text-slate-500">{event.correlationId || '—'}</div>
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
