import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  XCircle
} from 'lucide-react';
import {
  AutonomousFaultAuditReport,
  FaultLayerId,
  FaultProbeResult,
  runFullAutonomousFaultAudit
} from '../lib/autonomousFaultDetectionEngine';
import {
  clearCrossModuleWatchdogHistory,
  getCrossModuleWatchdogHistory,
  subscribeCrossModuleWatchdog,
  WatchdogDiagnosticRecord
} from '../lib/crossModuleWatchdog';
import { loadEquityRecords } from '../lib/equityRepository';
import { getUnifiedFloatingTafsiliList } from '../lib/floatingTafsiliEngine';
import { saveLastFaultAuditReport } from '../lib/habinoEngineeringLoopAdapter';
import { useAccounting } from '../lib/store';
import { EquityOwnershipPosition } from '../types';

interface AutonomousFaultEnginePanelProps {
  variant?: 'light' | 'dark';
}

export const AutonomousFaultEnginePanel: React.FC<AutonomousFaultEnginePanelProps> = ({
  variant = 'light'
}) => {
  const {
    activeTenantId,
    invoices,
    transactions,
    checks,
    inventory,
    bankAccounts,
    clients,
    installments,
    projects,
    accountingEntries
  } = useAccounting();

  const [fuzzIterations, setFuzzIterations] = useState<number>(150);
  const [fuzzSeed, setFuzzSeed] = useState<number>(14050915);
  const [selectedLayer, setSelectedLayer] = useState<'all' | FaultLayerId>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'critical' | 'warning' | 'pass'>('all');
  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [report, setReport] = useState<AutonomousFaultAuditReport | null>(null);
  const [equityPositions, setEquityPositions] = useState<EquityOwnershipPosition[]>([]);
  const [watchdogRecords, setWatchdogRecords] = useState<WatchdogDiagnosticRecord[]>(() =>
    getCrossModuleWatchdogHistory(activeTenantId)
  );
  const [expandedProbeId, setExpandedProbeId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const isDark = variant === 'dark';

  useEffect(() => {
    let mounted = true;
    loadEquityRecords<EquityOwnershipPosition>('equityOwnershipPositions', activeTenantId)
      .then(rows => {
        if (mounted) setEquityPositions(rows || []);
      })
      .catch(() => {
        if (mounted) setEquityPositions([]);
      });
    return () => {
      mounted = false;
    };
  }, [activeTenantId]);

  useEffect(() => {
    setWatchdogRecords(getCrossModuleWatchdogHistory(activeTenantId));
    return subscribeCrossModuleWatchdog(() => {
      setWatchdogRecords(getCrossModuleWatchdogHistory(activeTenantId));
    });
  }, [activeTenantId]);

  const executeAudit = (overrideSeed?: number) => {
    const activeSeed = overrideSeed ?? fuzzSeed;
    setIsRunning(true);
    setTimeout(() => {
      try {
        const floatingTafsilis = getUnifiedFloatingTafsiliList(clients, activeTenantId);
        const result = runFullAutonomousFaultAudit(
          {
            tenantId: activeTenantId,
            invoices,
            transactions,
            checks,
            inventory,
            bankAccounts,
            clients,
            installments,
            projects,
            accountingEntries,
            floatingTafsilis,
            equityPositions
          },
          {
            fuzzIterations,
            fuzzSeed: activeSeed
          }
        );
        setReport(result);
        saveLastFaultAuditReport(result);
        setWatchdogRecords(result.watchdogHistory);
      } finally {
        setIsRunning(false);
      }
    }, 30);
  };

  const copyReleaseGateSummary = async () => {
    if (!report) return;
    await navigator.clipboard?.writeText(JSON.stringify(report.releaseGateSummary, null, 2));
    setCopiedId('release-gate');
    setTimeout(() => setCopiedId(current => (current === 'release-gate' ? null : current)), 2000);
  };

  const copyLedgerSummary = async () => {
    if (!report) return;
    const failed = report.layers.flatMap(l => l.probes).filter(p => p.status !== 'pass');
    const summary = [
      `### \`QA-AUDIT-${report.runId}\` — خلاصه ممیزی خودکار (${report.severityTier})`,
      `- **نتیجه:** ${report.passedProbes}/${report.totalProbes} قبول | ${report.warningProbes} هشدار | ${report.criticalProbes} بحرانی (Seed: ${report.fuzzSeed})`,
      `- **یافته‌ها:** ${failed.length ? failed.map(f => `${f.id}: ${f.summaryFa}`).join('؛ ') : 'مورد مسدودکننده‌ای مشاهده نشد.'}`,
      `- **وضعیت گیت انتشار:** ${report.releaseGateSummary.blocked ? 'مسدود (P0)' : 'مجاز'}`
    ].join('\n');
    await navigator.clipboard?.writeText(summary);
    setCopiedId('ledger-summary');
    setTimeout(() => setCopiedId(current => (current === 'ledger-summary' ? null : current)), 2000);
  };

  useEffect(() => {
    executeAudit();
  }, [activeTenantId]);

  const visibleProbes = useMemo<FaultProbeResult[]>(() => {
    if (!report) return [];
    return report.layers
      .filter(layer => selectedLayer === 'all' || layer.id === selectedLayer)
      .flatMap(layer => layer.probes)
      .filter(probe => statusFilter === 'all' || probe.status === statusFilter);
  }, [report, selectedLayer, statusFilter]);

  const handleCopyJson = (id: string, payload: unknown) => {
    if (typeof navigator === 'undefined' || !navigator.clipboard) return;
    navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
    setCopiedId(id);
    setTimeout(() => setCopiedId(current => (current === id ? null : current)), 2000);
  };

  const handleDownloadReport = () => {
    if (!report) return;
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `habino-fault-audit-${report.runId}.json`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 120_000);
  };

  const surfaceCls = isDark
    ? 'bg-slate-800/80 border-slate-700/70 text-slate-100'
    : 'bg-white border-slate-200 text-slate-900';
  const mutedTextCls = isDark ? 'text-slate-400' : 'text-slate-500';
  const subSurfaceCls = isDark ? 'bg-slate-900/80 border-slate-700/70' : 'bg-slate-50 border-slate-200/80';

  return (
    <section className="space-y-5" dir="rtl" aria-label="موتور عیب‌یابی اتوماتیک هابینو">
      {/* هدر و کنترل‌های اجرای موتور */}
      <div className={`rounded-2xl border p-5 ${surfaceCls}`}>
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0" />
              <h2 className="text-base font-bold">موتور عیب‌یابی اتوماتیک ۴‌لایه هابینو</h2>
            </div>
            <p className={`text-xs leading-relaxed ${mutedTextCls}`}>
              پایش پیوسته هم‌زمان چرخه همگام‌سازی ابری موبایل/دسکتاپ · موتور فازی فرمول‌ها · ممیزی عرضی ۲۰گانه و ایزولاسیون ۳ نقش
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className={`flex items-center gap-2 text-xs px-3 py-2 rounded-xl border ${subSurfaceCls}`}>
              <span className={mutedTextCls}>شدت فازی:</span>
              <select
                value={fuzzIterations}
                onChange={e => setFuzzIterations(Number(e.target.value))}
                className="bg-transparent font-mono font-bold tabular-nums focus:outline-none"
                aria-label="تعداد تکرار موتور فازی"
              >
                <option value={150}>۱۵۰ سناریو (سریع)</option>
                <option value={300}>۳۰۰ سناریو (استاندارد)</option>
                <option value={600}>۶۰۰ سناریو (عمیق)</option>
              </select>
            </label>

            <label className={`flex items-center gap-2 text-xs px-3 py-2 rounded-xl border ${subSurfaceCls}`}>
              <span className={mutedTextCls}>Seed:</span>
              <input
                type="text"
                inputMode="numeric"
                value={String(fuzzSeed)}
                onChange={e => {
                  const n = Number(e.target.value.replace(/[^\d]/g, ''));
                  if (Number.isFinite(n) && n > 0) setFuzzSeed(n);
                }}
                className="w-24 bg-transparent font-mono font-bold tabular-nums focus:outline-none text-left"
                dir="ltr"
                aria-label="شناسه بذر تصادفی موتور فازی"
              />
            </label>

            <button
              type="button"
              onClick={() => executeAudit()}
              disabled={isRunning}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold whitespace-nowrap shrink-0 transition-colors disabled:opacity-50 cursor-pointer"
            >
              {isRunning ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
              <span>{isRunning ? 'در حال عیب‌یابی...' : 'اجرای عیب‌یابی کامل'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                const nextSeed = Math.floor(10000000 + Math.random() * 89999999);
                setFuzzSeed(nextSeed);
                executeAudit(nextSeed);
              }}
              disabled={isRunning}
              className={`inline-flex items-center gap-2 px-3 py-2 rounded-xl border text-xs font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${subSurfaceCls}`}
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>بذر تصادفی جدید</span>
            </button>

            {report && (
              <>
                <button
                  type="button"
                  onClick={handleDownloadReport}
                  className={`inline-flex items-center gap-2 px-3 py-2 rounded-xl border text-xs font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${subSurfaceCls}`}
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>خروجی گزارش</span>
                </button>
                <button
                  type="button"
                  onClick={() => void copyReleaseGateSummary()}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold whitespace-nowrap cursor-pointer ${subSurfaceCls}`}
                >
                  {copiedId === 'release-gate' ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>کپی Release Gate ({report.releaseGateSummary.tier})</span>
                </button>
                <button
                  type="button"
                  onClick={() => void copyLedgerSummary()}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold whitespace-nowrap cursor-pointer ${subSurfaceCls}`}
                >
                  {copiedId === 'ledger-summary' ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>کپی خلاصه دفترچه باگ</span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* نوار شاخص‌های کلیدی (۴ کارت تک‌سطحی بدون تو در تویی) */}
      {report && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className={`rounded-2xl border p-4 ${surfaceCls}`}>
            <span className={`text-xs block mb-1 ${mutedTextCls}`}>آزمون‌های پاس‌شده</span>
            <div className="text-xl font-black font-mono tabular-nums text-emerald-600">
              {report.passedProbes} / {report.totalProbes}
            </div>
            <p className={`text-[11px] mt-1 ${mutedTextCls}`}>
              {report.criticalProbes} بحرانی · {report.warningProbes} هشدار
            </p>
          </div>

          <div className={`rounded-2xl border p-4 ${surfaceCls}`}>
            <span className={`text-xs block mb-1 ${mutedTextCls}`}>توالی فازی فرمول‌ها</span>
            <div className="text-xl font-black font-mono tabular-nums">
              {report.fuzzIterationsExecuted.toLocaleString('fa-IR')}
            </div>
            <p className={`text-[11px] mt-1 font-mono tabular-nums ${mutedTextCls}`}>
              Seed: {report.fuzzSeed}
            </p>
          </div>

          <div className={`rounded-2xl border p-4 ${surfaceCls}`}>
            <span className={`text-xs block mb-1 ${mutedTextCls}`}>ممیزی عرضی زنده</span>
            <div className="text-xl font-black font-mono tabular-nums">
              {report.liveCrossModuleReport.passedCount} / {report.liveCrossModuleReport.totalChecks}
            </div>
            <p className={`text-[11px] mt-1 ${mutedTextCls}`}>
              تطبیق شاخص‌های دفتر کل، فاکتور، خزانه و انبار
            </p>
          </div>

          <div className={`rounded-2xl border p-4 ${surfaceCls}`}>
            <span className={`text-xs block mb-1 ${mutedTextCls}`}>رویدادهای پایشگر زنده</span>
            <div className="text-xl font-black font-mono tabular-nums">
              {watchdogRecords.length.toLocaleString('fa-IR')}
            </div>
            <p className={`text-[11px] mt-1 font-mono tabular-nums ${mutedTextCls}`}>
              زمان اجرا: {report.durationMs} ms
            </p>
          </div>
        </div>
      )}

      {/* خلاصه ۴ لایه عیب‌یابی */}
      {report && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {report.layers.map(layer => {
            const isCrit = layer.status === 'critical';
            const isWarn = layer.status === 'warning';
            const isSelected = selectedLayer === layer.id;
            return (
              <button
                key={layer.id}
                type="button"
                onClick={() => setSelectedLayer(isSelected ? 'all' : layer.id)}
                className={`text-right rounded-2xl border p-4 transition-colors cursor-pointer ${
                  isSelected
                    ? isDark
                      ? 'bg-slate-700/80 border-emerald-500/60'
                      : 'bg-emerald-50/70 border-emerald-500'
                    : surfaceCls
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      {isCrit ? (
                        <XCircle className="w-4 h-4 text-rose-600 shrink-0" />
                      ) : isWarn ? (
                        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                      ) : (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      )}
                      <h3 className="text-xs font-bold">{layer.titleFa}</h3>
                    </div>
                    <p className={`text-[11px] leading-relaxed ${mutedTextCls}`}>{layer.subtitleFa}</p>
                  </div>

                  <div className="text-left shrink-0 font-mono text-[11px] tabular-nums">
                    <span
                      className={`font-bold ${
                        isCrit ? 'text-rose-600' : isWarn ? 'text-amber-600' : 'text-emerald-600'
                      }`}
                    >
                      {layer.passedCount}/{layer.probes.length} پاس
                    </span>
                    <div className={mutedTextCls}>{layer.durationMs} ms</div>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* نوار فیلتر وضعیت و لایه */}
      {report && (
        <div className={`rounded-2xl border p-3 flex flex-wrap items-center justify-between gap-3 ${surfaceCls}`}>
          <div className="flex flex-wrap items-center gap-1.5">
            {(['all', 'critical', 'warning', 'pass'] as const).map(st => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  statusFilter === st
                    ? 'bg-slate-900 text-white'
                    : isDark
                      ? 'text-slate-300 hover:bg-slate-700'
                      : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {st === 'all' && `همه (${report.totalProbes})`}
                {st === 'critical' && `بحرانی (${report.criticalProbes})`}
                {st === 'warning' && `هشدار (${report.warningProbes})`}
                {st === 'pass' && `سالم (${report.passedProbes})`}
              </button>
            ))}
          </div>

          {selectedLayer !== 'all' && (
            <button
              type="button"
              onClick={() => setSelectedLayer('all')}
              className={`text-xs font-bold px-3 py-1.5 rounded-lg border cursor-pointer ${subSurfaceCls}`}
            >
              نمایش همه ۴ لایه
            </button>
          )}
        </div>
      )}

      {/* جدول / فهرست دقیق یافته‌های عیب‌یابی */}
      {report && (
        <div className={`rounded-2xl border divide-y ${isDark ? 'divide-slate-700/70' : 'divide-slate-200'} ${surfaceCls}`}>
          {visibleProbes.length === 0 ? (
            <div className="p-8 text-center space-y-1">
              <p className="text-sm font-bold">موردی با فیلتر انتخاب‌شده یافت نشد</p>
              <p className={`text-xs ${mutedTextCls}`}>فیلتر وضعیت یا لایه را تغییر دهید تا تمام نتایج نمایش داده شوند.</p>
            </div>
          ) : (
            visibleProbes.map(probe => {
              const isExpanded = expandedProbeId === probe.id;
              const isCrit = probe.status === 'critical';
              const isWarn = probe.status === 'warning';
              const hasDetails = probe.details.length > 0 || Boolean(probe.reproductionBundle);

              return (
                <div key={probe.id} className="p-4 space-y-2">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-start gap-2.5">
                      {isCrit ? (
                        <XCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                      ) : isWarn ? (
                        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      ) : (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      )}
                      <div>
                        <h4 className="text-xs font-bold">{probe.titleFa}</h4>
                        <p className={`text-xs mt-0.5 leading-relaxed ${mutedTextCls}`}>
                          {probe.summaryFa}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0 self-end sm:self-center">
                      <span
                        className={`text-xs font-bold whitespace-nowrap ${
                          isCrit ? 'text-rose-600' : isWarn ? 'text-amber-600' : 'text-emerald-600'
                        }`}
                      >
                        {isCrit ? 'خطای بحرانی' : isWarn ? 'نیاز به بررسی' : 'تأیید شده'}
                      </span>
                      <span className={`text-[11px] font-mono tabular-nums ${mutedTextCls}`}>
                        {probe.durationMs} ms
                      </span>
                      {hasDetails && (
                        <button
                          type="button"
                          onClick={() => setExpandedProbeId(isExpanded ? null : probe.id)}
                          className={`p-1.5 rounded-lg border cursor-pointer ${subSurfaceCls}`}
                          aria-label={isExpanded ? 'بستن جزئیات' : 'نمایش جزئیات'}
                        >
                          {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                        </button>
                      )}
                    </div>
                  </div>

                  {isExpanded && hasDetails && (
                    <div className={`mt-2 p-3 rounded-xl border space-y-2 text-xs ${subSurfaceCls}`}>
                      {probe.details.length > 0 && (
                        <ul className="space-y-1 list-disc list-inside leading-relaxed">
                          {probe.details.map((d, idx) => (
                            <li key={idx}>{d}</li>
                          ))}
                        </ul>
                      )}
                      {probe.reproductionBundle && (
                        <div className="pt-2 border-t border-slate-200/50 space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="font-bold text-[11px]">بسته بازتولید حداقلی (Reproduction Snapshot)</span>
                            <button
                              type="button"
                              onClick={() => handleCopyJson(probe.id, probe.reproductionBundle)}
                              className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-600 hover:text-emerald-700 cursor-pointer"
                            >
                              {copiedId === probe.id ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                              <span>{copiedId === probe.id ? 'کپی شد' : 'کپی JSON بازتولید'}</span>
                            </button>
                          </div>
                          <pre
                            dir="ltr"
                            className="p-2.5 rounded-lg bg-slate-950 text-emerald-300 text-[11px] font-mono overflow-x-auto text-left"
                          >
                            {JSON.stringify(probe.reproductionBundle, null, 2)}
                          </pre>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* تاریخچه رویدادهای پایشگر زنده بدون PII */}
      <div className={`rounded-2xl border p-4 space-y-3 ${surfaceCls}`}>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0" />
            <div>
              <h3 className="text-xs font-bold">تاریخچه انحراف‌های کشف‌شده توسط پایشگر خودکار پس از عملیات (بدون PII)</h3>
              <p className={`text-[11px] ${mutedTextCls}`}>
                ثبت آنی انحراف بعد از تغییرات فاکتور، انبار، چک، خزانه و اقساط بدون ذخیره نام اشخاص یا مبالغ
              </p>
            </div>
          </div>

          {watchdogRecords.length > 0 && (
            <button
              type="button"
              onClick={() => clearCrossModuleWatchdogHistory()}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-bold whitespace-nowrap cursor-pointer ${subSurfaceCls}`}
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>پاک‌کردن تاریخچه</span>
            </button>
          )}
        </div>

        {watchdogRecords.length === 0 ? (
          <div className={`rounded-xl border p-4 text-xs text-center ${subSurfaceCls} ${mutedTextCls}`}>
            تا این لحظه هیچ انحرافی در عملیات زنده ثبت نشده است.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className={mutedTextCls}>
                <tr className="border-b border-slate-200/70">
                  <th className="py-2 px-2 font-medium">عملیات محرک</th>
                  <th className="py-2 px-2 font-medium">زمان</th>
                  <th className="py-2 px-2 font-medium">بحرانی / هشدار</th>
                  <th className="py-2 px-2 font-medium">شناسه کنترل‌ها</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/50 font-mono tabular-nums">
                {watchdogRecords.slice(0, 15).map(rec => (
                  <tr key={rec.id}>
                    <td className="py-2 px-2 font-bold">{rec.triggerAction}</td>
                    <td className={`py-2 px-2 ${mutedTextCls}`}>{rec.checkedAt}</td>
                    <td className="py-2 px-2">
                      <span className="text-rose-600 font-bold">{rec.criticalCount} بحرانی</span>
                      <span className="mx-1.5">·</span>
                      <span className="text-amber-600">{rec.warningCount} هشدار</span>
                    </td>
                    <td className="py-2 px-2 text-[11px]">
                      {[...rec.failingCheckIds, ...rec.warningCheckIds].join(' · ') || '-'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
};
