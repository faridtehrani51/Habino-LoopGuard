import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ClipboardCopy,
  Download,
  FileJson,
  GitBranch,
  Link2,
  Play,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Terminal,
  Upload,
  Wrench,
} from 'lucide-react';
import {
  createManualLoopIssue,
  renderScopedPromptMarkdown,
  sortIssuesForDisplay,
  summarizeLoopLedger,
  transitionLoopIssueStatus,
  upsertIssuesFromProbes,
  type LoopIssueRecord,
  type LoopIssueStatus,
  type LoopLedgerDocument,
  type LoopSeverity,
} from '../lib/engineeringLoopCore';
import {
  buildHabinoLoopExports,
  FAULT_AUDIT_UPDATED_EVENT,
  loadHabinoLoopLedger,
  loadLastFaultAuditReport,
  LOOP_UPDATED_EVENT,
  mapFaultReportToProbes,
  readDiskLedgerIfAvailable,
  runEngineeringLoopCommand,
  saveHabinoLoopLedger,
  syncIssueToHabinoRoadmap,
  writeDiskLedgerIfAvailable,
  type CliRunResult,
} from '../lib/habinoEngineeringLoopAdapter';
import type { Milestone } from '../lib/roadmapEngine';

interface EngineeringLoopPanelProps {
  context: 'diagnostic' | 'roadmap';
  onRoadmapMilestonesUpdated?: (milestones: Milestone[]) => void;
}

const STATUS_LABELS: Record<LoopIssueStatus, string> = {
  detected: 'کشف‌شده',
  prompt_ready: 'پرامپت آماده',
  fix_in_progress: 'در حال اصلاح',
  awaiting_test: 'در انتظار تست',
  awaiting_approval: 'در انتظار تأیید انسانی',
  resolved: 'رفع و تأیید‌شده',
  wont_fix: 'عدم اقدام',
};

const STATUS_BADGE_CLASSES: Record<LoopIssueStatus, string> = {
  detected: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30',
  prompt_ready: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/30',
  fix_in_progress: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30',
  awaiting_test: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30',
  awaiting_approval: 'bg-violet-500/15 text-violet-700 dark:text-violet-300 border-violet-500/30',
  resolved: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
  wont_fix: 'bg-slate-500/15 text-slate-600 dark:text-slate-300 border-slate-500/30',
};

const SEVERITY_BADGE_CLASSES: Record<LoopSeverity, string> = {
  P0: 'bg-rose-600 text-white',
  P1: 'bg-amber-500 text-slate-950',
  P2: 'bg-slate-500/20 text-[var(--habino-ink)]',
};

function triggerDownload(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export const EngineeringLoopPanel: React.FC<EngineeringLoopPanelProps> = ({
  context,
  onRoadmapMilestonesUpdated,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [ledger, setLedger] = useState<LoopLedgerDocument>(() => loadHabinoLoopLedger());
  const [hasCachedReport, setHasCachedReport] = useState<boolean>(() => Boolean(loadLastFaultAuditReport()));
  const [statusFilter, setStatusFilter] = useState<string>('open');
  const [severityFilter, setSeverityFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedBugId, setSelectedBugId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'warn' | 'err'; text: string } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // CLI & JSON Inspector state
  const [showCliDrawer, setShowCliDrawer] = useState(false);
  const [cliBusy, setCliBusy] = useState(false);
  const [cliLogs, setCliLogs] = useState<CliRunResult[]>([]);
  const [jsonDraft, setJsonDraft] = useState<string>(() => JSON.stringify(loadHabinoLoopLedger(), null, 2));

  // Manual issue registration form
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newSeverity, setNewSeverity] = useState<LoopSeverity>('P1');
  const [newModule, setNewModule] = useState('ledger');
  const [newFiles, setNewFiles] = useState('');
  const [newSummary, setNewSummary] = useState('');
  const [newMilestoneId, setNewMilestoneId] = useState('');

  // Gated resolution editor
  const [editRootCause, setEditRootCause] = useState('');
  const [editFixSummary, setEditFixSummary] = useState('');
  const [editTestRef, setEditTestRef] = useState('');
  const [editTestPassed, setEditTestPassed] = useState(false);
  const [editHumanApproved, setEditHumanApproved] = useState(false);
  const [editApprovedBy, setEditApprovedBy] = useState('');

  useEffect(() => {
    const syncLedger = () => {
      const next = loadHabinoLoopLedger();
      setLedger(next);
      setJsonDraft(JSON.stringify(next, null, 2));
    };
    const syncFaultFlag = () => setHasCachedReport(Boolean(loadLastFaultAuditReport()));

    window.addEventListener(LOOP_UPDATED_EVENT, syncLedger);
    window.addEventListener(FAULT_AUDIT_UPDATED_EVENT, syncFaultFlag);

    void readDiskLedgerIfAvailable().then((diskLedger) => {
      if (diskLedger) {
        setLedger(diskLedger);
        saveHabinoLoopLedger(diskLedger);
        setJsonDraft(JSON.stringify(diskLedger, null, 2));
      }
    });

    return () => {
      window.removeEventListener(LOOP_UPDATED_EVENT, syncLedger);
      window.removeEventListener(FAULT_AUDIT_UPDATED_EVENT, syncFaultFlag);
    };
  }, []);

  const summary = useMemo(() => summarizeLoopLedger(ledger), [ledger]);

  const filteredIssues = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sortIssuesForDisplay(ledger.issues).filter((issue) => {
      if (statusFilter === 'open') {
        if (issue.status === 'resolved' || issue.status === 'wont_fix') return false;
      } else if (statusFilter !== 'all' && issue.status !== statusFilter) {
        return false;
      }
      if (severityFilter !== 'all' && issue.severity !== severityFilter) return false;
      if (q) {
        const hay = `${issue.bugId} ${issue.title} ${issue.module} ${issue.summary} ${issue.filePaths.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [ledger.issues, statusFilter, severityFilter, searchQuery]);

  const selectedIssue = useMemo<LoopIssueRecord | null>(() => {
    if (!selectedBugId) return filteredIssues[0] || null;
    return ledger.issues.find((i) => i.bugId === selectedBugId) || filteredIssues[0] || null;
  }, [selectedBugId, ledger.issues, filteredIssues]);

  useEffect(() => {
    if (!selectedIssue) return;
    setEditRootCause(selectedIssue.rootCause);
    setEditFixSummary(selectedIssue.fixSummary);
    setEditTestRef(selectedIssue.regressionTestRef);
    setEditTestPassed(selectedIssue.regressionTestPassed);
    setEditHumanApproved(selectedIssue.humanApproved);
    setEditApprovedBy(selectedIssue.approvedBy || '');
  }, [selectedIssue?.bugId, selectedIssue?.updatedAt]);

  const commitLedger = (next: LoopLedgerDocument, syncDisk = true) => {
    setLedger(next);
    setJsonDraft(JSON.stringify(next, null, 2));
    saveHabinoLoopLedger(next);
    if (syncDisk) {
      void writeDiskLedgerIfAvailable(next);
    }
  };

  const handleImportLatestFaultRun = () => {
    const report = loadLastFaultAuditReport();
    if (!report) {
      setNotice({
        kind: 'warn',
        text: 'هنوز گزارشی از موتور عیب‌یابی ۴لایه ذخیره نشده است. ابتدا یک بار ممیزی را اجرا کنید.',
      });
      return;
    }
    const probes = mapFaultReportToProbes(report);
    const res = upsertIssuesFromProbes(ledger, probes, { actor: 'diagnostic-panel' });
    commitLedger(res.ledger);
    setNotice({
      kind: res.created.length > 0 || res.reopened.length > 0 ? 'warn' : 'ok',
      text: `همگام‌سازی انجام شد: ${res.created.length} مورد جدید، ${res.updated.length} بروزرسانی، ${res.reopened.length} بازگشایی رگرسیون.`,
    });
  };

  const handleAddManualIssue = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    const files = newFiles
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const res = createManualLoopIssue(ledger, {
      title: newTitle.trim(),
      severity: newSeverity,
      module: newModule.trim() || 'general',
      summary: newSummary.trim() || newTitle.trim(),
      filePaths: files,
      roadmapMilestoneId: newMilestoneId.trim() || undefined,
    });
    commitLedger(res.ledger);
    setSelectedBugId(res.issue.bugId);
    setNewTitle('');
    setNewFiles('');
    setNewSummary('');
    setNewMilestoneId('');
    setIsAddOpen(false);
    setNotice({ kind: 'ok', text: `مورد ${res.issue.bugId} ثبت شد و پرامپت هدفمند آماده است.` });
  };

  const handleTransition = (target: LoopIssueStatus) => {
    if (!selectedIssue) return;
    const actor = editApprovedBy.trim() || 'super_admin';
    const res = transitionLoopIssueStatus(ledger, selectedIssue.bugId, target, {
      actor,
      rootCause: editRootCause,
      fixSummary: editFixSummary,
      regressionTestRef: editTestRef,
      regressionTestPassed: editTestPassed,
      humanApproved: editHumanApproved,
      approvedBy: editHumanApproved ? actor : selectedIssue.approvedBy,
    });
    if (!res.ok) {
      setNotice({ kind: 'err', text: res.errors.join(' | ') });
      return;
    }
    commitLedger(res.ledger);
    setNotice({
      kind: 'ok',
      text: `وضعیت ${selectedIssue.bugId} به «${STATUS_LABELS[target]}» تغییر یافت.`,
    });
  };

  const handleSyncToRoadmap = () => {
    if (!selectedIssue) return;
    const syncRes = syncIssueToHabinoRoadmap(selectedIssue);
    if (syncRes.milestoneId && syncRes.milestoneId !== selectedIssue.roadmapMilestoneId) {
      const updated = transitionLoopIssueStatus(ledger, selectedIssue.bugId, selectedIssue.status, {
        actor: 'roadmap-sync',
        roadmapMilestoneId: syncRes.milestoneId,
        note: `متصل به مایلستون رودمپ (${syncRes.action})`,
      });
      if (updated.ok) commitLedger(updated.ledger);
    }
    onRoadmapMilestonesUpdated?.(syncRes.milestones);
    setNotice({
      kind: 'ok',
      text:
        syncRes.action === 'created'
          ? `مایلستون جدید برای ${selectedIssue.bugId} در رودمپ ایجاد و متصل شد.`
          : `مایلستون مرتبط با ${selectedIssue.bugId} در رودمپ بروزرسانی شد.`,
    });
  };

  const handleCopyPrompt = async (issue: LoopIssueRecord) => {
    const promptMd = renderScopedPromptMarkdown(issue, ledger.project);
    await navigator.clipboard?.writeText(promptMd);
    setCopiedKey(`prompt-${issue.bugId}`);
    setTimeout(() => setCopiedKey((prev) => (prev === `prompt-${issue.bugId}` ? null : prev)), 2000);
  };

  const handleImportJsonFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as LoopLedgerDocument;
      if (!Array.isArray(parsed.issues)) {
        throw new Error('ساختار ledger.json معتبر نیست (آرایه issues یافت نشد).');
      }
      commitLedger(parsed);
      setNotice({ kind: 'ok', text: `فایل ${file.name} با موفقیت بارگذاری شد.` });
    } catch (err) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'خطا در خواندن فایل JSON.',
      });
    } finally {
      e.target.value = '';
    }
  };

  const handleApplyJsonDraft = () => {
    try {
      const parsed = JSON.parse(jsonDraft) as LoopLedgerDocument;
      if (!Array.isArray(parsed.issues)) {
        throw new Error('آرایه issues در JSON وجود ندارد.');
      }
      commitLedger(parsed);
      setNotice({ kind: 'ok', text: 'تغییرات JSON روی دفترچه اعمال شد.' });
    } catch (err) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'JSON نامعتبر است.',
      });
    }
  };

  const handleRunCli = async (script: 'init' | 'typecheck' | 'eng-loop' | 'test') => {
    setShowCliDrawer(true);
    setCliBusy(true);
    const result = await runEngineeringLoopCommand(script);
    setCliLogs((prev) => [result, ...prev.slice(0, 19)]);
    setCliBusy(false);

    if (result.ok) {
      const refreshed = await readDiskLedgerIfAvailable();
      if (refreshed) {
        commitLedger(refreshed, false);
      }
    }
  };

  const exportsBundle = useMemo(() => buildHabinoLoopExports(ledger), [ledger]);
  const canCloseIssue = Boolean(
    editRootCause.trim() &&
      editFixSummary.trim() &&
      editTestRef.trim() &&
      editTestPassed &&
      editHumanApproved
  );

  return (
    <div className="space-y-4">
      <input
        ref={fileInputRef}
        type="file"
        accept="application/json,.json"
        onChange={handleImportJsonFile}
        className="hidden"
      />

      {/* Header Banner */}
      <div className="bg-[var(--habino-surface)] border border-[var(--habino-border)] rounded-2xl p-5 shadow-xs space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="space-y-1">
            <h3 className="text-sm font-bold text-[var(--habino-ink)] flex items-center gap-2">
              <GitBranch className="w-4 h-4 text-[var(--habino-accent)]" />
              <span>حلقه بسته مهندسی نرم‌افزار (اتصال عیب‌یاب ↔ پرامپت ↔ دفترچه باگ ↔ رودمپ)</span>
            </h3>
            <p className="text-xs text-[var(--habino-ink-muted)] leading-relaxed">
              {context === 'diagnostic'
                ? 'یافته‌های موتور عیب‌یابی را به پرامپت هدفمند، تست رگرسیون و مایلستون رودمپ متصل کنید. هیچ باگی بدون تست پاس‌شده و تأیید انسانی بسته نمی‌شود.'
                : 'وضعیت حلقه باگ‌ها و گیت عرضه را مستقیماً در کنار فازهای رودمپ پایش و مایلستون‌ها را همگام‌سازی کنید.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleImportLatestFaultRun}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-[var(--habino-accent)] text-[var(--habino-accent-contrast)] hover:opacity-95 transition-opacity cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>ورود یافته‌های آخرین عیب‌یابی</span>
              {!hasCachedReport && <span className="opacity-75 text-[10px]">(بدون کش)</span>}
            </button>

            <button
              type="button"
              onClick={() => setIsAddOpen((prev) => !prev)}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border border-[var(--habino-border)] bg-[var(--habino-canvas)] text-[var(--habino-ink)] hover:opacity-90 transition-opacity cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>ثبت دستی مورد</span>
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border border-[var(--habino-border)] bg-[var(--habino-surface)] text-[var(--habino-ink)] hover:opacity-90 transition-opacity cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>بارگذاری ledger.json</span>
            </button>

            <button
              type="button"
              onClick={() =>
                triggerDownload('BUG_LEDGER.generated.md', exportsBundle.bugLedgerMd, 'text/markdown;charset=utf-8')
              }
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border border-[var(--habino-border)] bg-[var(--habino-surface)] text-[var(--habino-ink)] hover:opacity-90 transition-opacity cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>دفترچه باگ (.md)</span>
            </button>

            <button
              type="button"
              onClick={() =>
                triggerDownload('engineering-loop-ledger.json', exportsBundle.ledgerJson, 'application/json;charset=utf-8')
              }
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border border-[var(--habino-border)] bg-[var(--habino-surface)] text-[var(--habino-ink)] hover:opacity-90 transition-opacity cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>JSON واحد</span>
            </button>

            <button
              type="button"
              onClick={() => setShowCliDrawer((prev) => !prev)}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border border-[var(--habino-border)] bg-[var(--habino-canvas)] text-[var(--habino-ink)] hover:opacity-90 transition-opacity cursor-pointer"
            >
              <Terminal className="w-3.5 h-3.5" />
              <span>کنترل CLI و JSON</span>
            </button>
          </div>
        </div>

        {/* Summary KPIs */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
          <div className="p-3 rounded-xl border border-[var(--habino-border)] bg-[var(--habino-canvas)]">
            <div className="text-[11px] text-[var(--habino-ink-muted)]">کل موارد ثبت‌شده</div>
            <div className="text-lg font-bold font-mono text-[var(--habino-ink)] mt-0.5">{summary.total}</div>
          </div>
          <div className="p-3 rounded-xl border border-[var(--habino-border)] bg-[var(--habino-canvas)]">
            <div className="text-[11px] text-[var(--habino-ink-muted)]">P0 بحرانی باز</div>
            <div className={`text-lg font-bold font-mono mt-0.5 ${summary.openP0 > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
              {summary.openP0}
            </div>
          </div>
          <div className="p-3 rounded-xl border border-[var(--habino-border)] bg-[var(--habino-canvas)]">
            <div className="text-[11px] text-[var(--habino-ink-muted)]">در انتظار تست / تأیید</div>
            <div className="text-lg font-bold font-mono text-[var(--habino-ink)] mt-0.5">{summary.awaitingGateCount}</div>
          </div>
          <div className="p-3 rounded-xl border border-[var(--habino-border)] bg-[var(--habino-canvas)]">
            <div className="text-[11px] text-[var(--habino-ink-muted)]">رفع و تأیید‌شده</div>
            <div className="text-lg font-bold font-mono text-emerald-600 mt-0.5">{summary.resolvedCount}</div>
          </div>
          <div className="p-3 rounded-xl border border-[var(--habino-border)] bg-[var(--habino-canvas)] col-span-2 sm:col-span-1">
            <div className="text-[11px] text-[var(--habino-ink-muted)]">گیت عرضه</div>
            <div className={`text-xs font-bold flex items-center gap-1 mt-1.5 ${summary.releaseGate === 'pass' ? 'text-emerald-600' : 'text-rose-600'}`}>
              {summary.releaseGate === 'pass' ? (
                <ShieldCheck className="w-4 h-4 shrink-0" />
              ) : (
                <ShieldAlert className="w-4 h-4 shrink-0" />
              )}
              <span>{summary.releaseGate === 'pass' ? 'مجاز (PASS)' : 'مسدود (BLOCKED)'}</span>
            </div>
          </div>
        </div>

        {notice && (
          <div
            role="status"
            className={`text-xs px-3 py-2 rounded-xl border flex items-center justify-between gap-2 ${
              notice.kind === 'err'
                ? 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/30'
                : notice.kind === 'warn'
                  ? 'bg-amber-500/10 text-amber-800 dark:text-amber-300 border-amber-500/30'
                  : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
            }`}
          >
            <span>{notice.text}</span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="text-[11px] underline cursor-pointer shrink-0"
            >
              بستن
            </button>
          </div>
        )}
      </div>

      {/* CLI & Ledger JSON Drawer */}
      {showCliDrawer && (
        <div className="bg-[var(--habino-surface)] border border-[var(--habino-border)] rounded-2xl p-4 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-bold text-[var(--habino-ink)] flex items-center gap-2">
              <FileJson className="w-4 h-4 text-[var(--habino-accent)]" />
              <span>کنترل اسکریپت‌های ai-engineering-loop و ویرایش مستقیم Ledger</span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5" dir="ltr">
              {(['init', 'typecheck', 'eng-loop', 'test'] as const).map((cmd) => (
                <button
                  key={cmd}
                  type="button"
                  disabled={cliBusy}
                  onClick={() => void handleRunCli(cmd)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg font-mono text-[11px] font-bold border border-[var(--habino-border)] bg-[var(--habino-canvas)] text-[var(--habino-ink)] hover:border-[var(--habino-accent)] disabled:opacity-50 cursor-pointer"
                >
                  <Play className="w-3 h-3" />
                  <span>{cmd}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[var(--habino-ink-muted)]">ویرایشگر JSON دفترچه</span>
                <button
                  type="button"
                  onClick={handleApplyJsonDraft}
                  className="px-2.5 py-1 rounded-lg bg-[var(--habino-accent)] text-[var(--habino-accent-contrast)] font-bold cursor-pointer"
                >
                  اعمال JSON
                </button>
              </div>
              <textarea
                rows={8}
                dir="ltr"
                value={jsonDraft}
                onChange={(e) => setJsonDraft(e.target.value)}
                className="w-full p-2.5 rounded-xl border border-[var(--habino-border)] bg-slate-950 text-slate-100 font-mono text-[11px]"
              />
            </div>

            <div className="space-y-1.5">
              <span className="font-semibold text-[var(--habino-ink-muted)] block">خروجی کنسول / پل محلی</span>
              <div
                dir="ltr"
                className="h-[196px] overflow-y-auto p-2.5 rounded-xl border border-[var(--habino-border)] bg-slate-950 text-emerald-300 font-mono text-[11px] space-y-2"
              >
                {cliLogs.length === 0 ? (
                  <div className="text-slate-400">
                    هنوز دستوری اجرا نشده است. برای اجرای واقعی روی دیسک، endpoint محلی /api/eng-loop/run را به پوشه ai-engineering-loop متصل کنید.
                  </div>
                ) : (
                  cliLogs.map((log, i) => (
                    <div key={`${log.timestamp}-${i}`} className="border-b border-slate-800 pb-1.5 last:border-none">
                      <div className={log.ok ? 'text-emerald-400' : 'text-amber-400'}>
                        $ {log.command}
                      </div>
                      <pre className="whitespace-pre-wrap text-slate-200 mt-0.5">{log.output}</pre>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Add Manual Issue Form */}
      {isAddOpen && (
        <form
          onSubmit={handleAddManualIssue}
          className="bg-[var(--habino-surface)] border border-[var(--habino-border)] rounded-2xl p-4 space-y-3 shadow-xs text-xs"
        >
          <div className="font-bold text-[var(--habino-ink)] flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[var(--habino-accent)]" />
            <span>ثبت مورد جدید در حلقه بسته</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <div className="md:col-span-2">
              <label className="block font-semibold text-[var(--habino-ink)] mb-1">عنوان باگ یا ایراد *</label>
              <input
                type="text"
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="مثلاً: عدم تطابق جمع بدهکار در سند افتتاحیه"
                className="w-full px-3 py-2 rounded-xl border border-[var(--habino-border)] bg-[var(--habino-canvas)] text-[var(--habino-ink)]"
              />
            </div>
            <div>
              <label className="block font-semibold text-[var(--habino-ink)] mb-1">شدت</label>
              <select
                value={newSeverity}
                onChange={(e) => setNewSeverity(e.target.value as LoopSeverity)}
                className="w-full px-3 py-2 rounded-xl border border-[var(--habino-border)] bg-[var(--habino-canvas)] text-[var(--habino-ink)]"
              >
                <option value="P0">P0 — بحرانی (بلاک عرضه)</option>
                <option value="P1">P1 — مهم</option>
                <option value="P2">P2 — بهبود / جزئی</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold text-[var(--habino-ink)] mb-1">ماژول</label>
              <input
                type="text"
                value={newModule}
                onChange={(e) => setNewModule(e.target.value)}
                placeholder="ledger / sync / ui"
                className="w-full px-3 py-2 rounded-xl border border-[var(--habino-border)] bg-[var(--habino-canvas)] text-[var(--habino-ink)]"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block font-semibold text-[var(--habino-ink)] mb-1">مسیر فایل‌ها (با کاما جدا کنید)</label>
              <input
                type="text"
                value={newFiles}
                onChange={(e) => setNewFiles(e.target.value)}
                placeholder="src/components/Ledger.tsx, src/lib/store.tsx"
                dir="ltr"
                className="w-full px-3 py-2 rounded-xl border border-[var(--habino-border)] bg-[var(--habino-canvas)] text-[var(--habino-ink)] font-mono"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block font-semibold text-[var(--habino-ink)] mb-1">شناسه مایلستون رودمپ (اختیاری)</label>
              <input
                type="text"
                value={newMilestoneId}
                onChange={(e) => setNewMilestoneId(e.target.value)}
                placeholder="مثلاً: m-12"
                dir="ltr"
                className="w-full px-3 py-2 rounded-xl border border-[var(--habino-border)] bg-[var(--habino-canvas)] text-[var(--habino-ink)] font-mono"
              />
            </div>
            <div className="md:col-span-4">
              <label className="block font-semibold text-[var(--habino-ink)] mb-1">شرح مسئله و شرایط بروز</label>
              <textarea
                rows={2}
                value={newSummary}
                onChange={(e) => setNewSummary(e.target.value)}
                placeholder="توضیح کوتاه برای تولید پرامپت دقیق..."
                className="w-full px-3 py-2 rounded-xl border border-[var(--habino-border)] bg-[var(--habino-canvas)] text-[var(--habino-ink)]"
              />
            </div>
          </div>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setIsAddOpen(false)}
              className="px-3 py-1.5 rounded-xl border border-[var(--habino-border)] text-[var(--habino-ink-muted)] cursor-pointer"
            >
              انصراف
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 rounded-xl bg-[var(--habino-accent)] text-[var(--habino-accent-contrast)] font-bold cursor-pointer"
            >
              ثبت و تولید پرامپت
            </button>
          </div>
        </form>
      )}

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="جستجو بر اساس شناسه، عنوان یا فایل..."
          className="flex-1 min-w-[200px] px-3 py-2 rounded-xl border border-[var(--habino-border)] bg-[var(--habino-surface)] text-xs text-[var(--habino-ink)]"
        />
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2 rounded-xl border border-[var(--habino-border)] bg-[var(--habino-surface)] text-xs text-[var(--habino-ink)]"
        >
          <option value="open">فقط موارد باز</option>
          <option value="all">همه وضعیت‌ها</option>
          <option value="detected">کشف‌شده</option>
          <option value="prompt_ready">پرامپت آماده</option>
          <option value="fix_in_progress">در حال اصلاح</option>
          <option value="awaiting_test">در انتظار تست</option>
          <option value="awaiting_approval">در انتظار تأیید انسانی</option>
          <option value="resolved">رفع و تأیید‌شده</option>
        </select>
        <select
          value={severityFilter}
          onChange={(e) => setSeverityFilter(e.target.value)}
          className="px-3 py-2 rounded-xl border border-[var(--habino-border)] bg-[var(--habino-surface)] text-xs text-[var(--habino-ink)]"
        >
          <option value="all">همه شدت‌ها</option>
          <option value="P0">P0</option>
          <option value="P1">P1</option>
          <option value="P2">P2</option>
        </select>
      </div>

      {/* Main Split View */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Issue List */}
        <div className="lg:col-span-5 bg-[var(--habino-surface)] border border-[var(--habino-border)] rounded-2xl p-3 space-y-2 max-h-[560px] overflow-y-auto">
          {filteredIssues.length === 0 ? (
            <div className="py-12 text-center text-xs text-[var(--habino-ink-muted)] space-y-2">
              <CheckCircle2 className="w-8 h-8 mx-auto opacity-40 text-emerald-500" />
              <p>هیچ موردی با فیلتر فعلی در حلقه ثبت نشده است.</p>
              <p className="text-[11px]">برای شروع، یافته‌های آخرین عیب‌یابی را وارد کنید یا یک مورد جدید بسازید.</p>
            </div>
          ) : (
            filteredIssues.map((issue) => {
              const active = selectedIssue?.bugId === issue.bugId;
              return (
                <button
                  key={issue.bugId}
                  type="button"
                  onClick={() => setSelectedBugId(issue.bugId)}
                  className={`w-full text-right p-3 rounded-xl border transition-all cursor-pointer space-y-1.5 ${
                    active
                      ? 'border-[var(--habino-accent)] bg-[var(--habino-accent)]/5'
                      : 'border-[var(--habino-border)] bg-[var(--habino-canvas)] hover:border-[var(--habino-accent)]/50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-bold text-[var(--habino-ink)]">{issue.bugId}</span>
                    <div className="flex items-center gap-1.5">
                      <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold font-mono ${SEVERITY_BADGE_CLASSES[issue.severity]}`}>
                        {issue.severity}
                      </span>
                      <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${STATUS_BADGE_CLASSES[issue.status]}`}>
                        {STATUS_LABELS[issue.status]}
                      </span>
                    </div>
                  </div>
                  <div className="text-xs font-bold text-[var(--habino-ink)] leading-snug">{issue.title}</div>
                  <div className="flex items-center justify-between text-[10px] text-[var(--habino-ink-muted)] font-mono">
                    <span>{issue.module}</span>
                    <span>
                      تکرار: {issue.occurrenceCount}
                      {issue.reopenCount > 0 ? ` | بازگشایی: ${issue.reopenCount}` : ''}
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Selected Issue Workspace */}
        <div className="lg:col-span-7 bg-[var(--habino-surface)] border border-[var(--habino-border)] rounded-2xl p-5 space-y-4">
          {!selectedIssue ? (
            <div className="py-16 text-center text-xs text-[var(--habino-ink-muted)]">
              یک مورد را از فهرست سمت راست انتخاب کنید تا پرامپت، اتصال رودمپ و گیت تأیید انسانی نمایش داده شود.
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--habino-border)] pb-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-bold text-[var(--habino-accent)]">{selectedIssue.bugId}</span>
                    <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold font-mono ${SEVERITY_BADGE_CLASSES[selectedIssue.severity]}`}>
                      {selectedIssue.severity}
                    </span>
                    <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${STATUS_BADGE_CLASSES[selectedIssue.status]}`}>
                      {STATUS_LABELS[selectedIssue.status]}
                    </span>
                  </div>
                  <h4 className="text-sm font-bold text-[var(--habino-ink)]">{selectedIssue.title}</h4>
                  <p className="text-xs text-[var(--habino-ink-muted)]">{selectedIssue.summary}</p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopyPrompt(selectedIssue)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border border-[var(--habino-border)] bg-[var(--habino-canvas)] text-[var(--habino-ink)] cursor-pointer"
                  >
                    {copiedKey === `prompt-${selectedIssue.bugId}` ? (
                      <Check className="w-3.5 h-3.5 text-emerald-500" />
                    ) : (
                      <ClipboardCopy className="w-3.5 h-3.5" />
                    )}
                    <span>کپی پرامپت دقیق</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleSyncToRoadmap}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border border-[var(--habino-accent)]/40 bg-[var(--habino-accent)]/10 text-[var(--habino-accent)] cursor-pointer"
                  >
                    <Link2 className="w-3.5 h-3.5" />
                    <span>
                      {selectedIssue.roadmapMilestoneId ? 'بروزرسانی در رودمپ' : 'ارسال به رودمپ'}
                    </span>
                  </button>
                </div>
              </div>

              {selectedIssue.filePaths.length > 0 && (
                <div className="text-[11px] space-y-1">
                  <div className="font-bold text-[var(--habino-ink-muted)]">فایل‌های هدف:</div>
                  <div className="flex flex-wrap gap-1.5" dir="ltr">
                    {selectedIssue.filePaths.map((file) => (
                      <span
                        key={file}
                        className="px-2 py-0.5 rounded-md font-mono bg-[var(--habino-canvas)] border border-[var(--habino-border)] text-[var(--habino-ink)]"
                      >
                        {file}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* Gate Editor: No Test, No Close + Human-in-the-Loop */}
              <div className="p-4 rounded-xl border border-[var(--habino-border)] bg-[var(--habino-canvas)] space-y-3 text-xs">
                <div className="font-bold text-[var(--habino-ink)] flex items-center gap-2">
                  <Wrench className="w-4 h-4 text-[var(--habino-accent)]" />
                  <span>گیت کیفیت بستن باگ (No Test, No Close + تأیید انسانی)</span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-[var(--habino-ink)] mb-1">علت ریشه‌ای (Root Cause)</label>
                    <textarea
                      rows={2}
                      value={editRootCause}
                      onChange={(e) => setEditRootCause(e.target.value)}
                      placeholder="علت دقیق فنی رخداد..."
                      className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--habino-border)] bg-[var(--habino-surface)] text-[var(--habino-ink)]"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[var(--habino-ink)] mb-1">خلاصه نحوه رفع (Fix Summary)</label>
                    <textarea
                      rows={2}
                      value={editFixSummary}
                      onChange={(e) => setEditFixSummary(e.target.value)}
                      placeholder="تغییر حداقلی انجام‌شده..."
                      className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--habino-border)] bg-[var(--habino-surface)] text-[var(--habino-ink)]"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[var(--habino-ink)] mb-1">مرجع تست رگرسیون</label>
                    <input
                      type="text"
                      value={editTestRef}
                      onChange={(e) => setEditTestRef(e.target.value)}
                      placeholder="npm run test:eng-loop"
                      dir="ltr"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--habino-border)] bg-[var(--habino-surface)] text-[var(--habino-ink)] font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[var(--habino-ink)] mb-1">نام تأییدکننده انسانی</label>
                    <input
                      type="text"
                      value={editApprovedBy}
                      onChange={(e) => setEditApprovedBy(e.target.value)}
                      placeholder="بنیان‌گذار / مدیر فنی"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--habino-border)] bg-[var(--habino-surface)] text-[var(--habino-ink)]"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-4 pt-1">
                  <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={editTestPassed}
                      onChange={(e) => setEditTestPassed(e.target.checked)}
                      className="w-4 h-4 rounded accent-emerald-600 cursor-pointer"
                    />
                    <span className="font-semibold text-[var(--habino-ink)]">تست رگرسیون پاس شد</span>
                  </label>

                  <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={editHumanApproved}
                      onChange={(e) => setEditHumanApproved(e.target.checked)}
                      className="w-4 h-4 rounded accent-[#0066FF] cursor-pointer"
                    />
                    <span className="font-semibold text-[var(--habino-ink)]">تأیید انسانی نهایی انجام شد</span>
                  </label>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--habino-border)]">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleTransition('fix_in_progress')}
                      className="px-2.5 py-1.5 rounded-lg border border-[var(--habino-border)] bg-[var(--habino-surface)] text-[var(--habino-ink)] font-semibold cursor-pointer"
                    >
                      در حال اصلاح
                    </button>
                    <button
                      type="button"
                      onClick={() => handleTransition('awaiting_test')}
                      className="px-2.5 py-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300 font-semibold cursor-pointer"
                    >
                      ارسال به تست
                    </button>
                    <button
                      type="button"
                      onClick={() => handleTransition('awaiting_approval')}
                      className="px-2.5 py-1.5 rounded-lg border border-violet-500/40 bg-violet-500/10 text-violet-700 dark:text-violet-300 font-semibold cursor-pointer"
                    >
                      درخواست تأیید انسانی
                    </button>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleTransition('wont_fix')}
                      className="px-2.5 py-1.5 rounded-lg border border-[var(--habino-border)] text-[var(--habino-ink-muted)] font-semibold cursor-pointer"
                    >
                      عدم اقدام
                    </button>
                    <button
                      type="button"
                      onClick={() => handleTransition('resolved')}
                      disabled={!canCloseIssue}
                      title={
                        canCloseIssue
                          ? 'بستن و تأیید نهایی باگ'
                          : 'علت ریشه‌ای، خلاصه رفع، مرجع تست، قبولی تست و تأیید انسانی الزامی است'
                      }
                      className="px-3.5 py-1.5 rounded-lg bg-emerald-600 text-white font-bold disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                    >
                      بستن باگ (Resolved)
                    </button>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};