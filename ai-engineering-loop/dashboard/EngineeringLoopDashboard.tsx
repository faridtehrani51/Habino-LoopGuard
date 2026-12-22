import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Download,
  FileJson,
  GitBranch,
  Globe,
  Link2,
  Play,
  Plus,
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
  validateLoopLedgerDocument,
  type LoopIssueRecord,
  type LoopIssueStatus,
  type LoopLedgerDocument,
  type LoopSeverity,
} from '../src/engineeringLoopCore.ts';
import {
  buildLoopExports,
  loadLoopLedger,
  loadStoredMilestones,
  LOOP_UPDATED_EVENT,
  parseFaultReportJson,
  readDiskLedgerIfAvailable,
  runEngineeringLoopCommand,
  saveLoopLedger,
  syncIssueToLocalRoadmap,
  writeDiskLedgerIfAvailable,
  type CliRunResult,
  type DashboardMilestone,
} from './loopDashboardAdapter.ts';

export interface EngineeringLoopDashboardProps {
  /** Optional custom initial ledger (overrides localStorage on mount) */
  initialLedger?: LoopLedgerDocument;
  /** Default UI language; users can also toggle FA/EN at runtime */
  defaultLanguage?: 'fa' | 'en';
  /** localStorage key prefix (defaults to "ai-eng-loop:ledger:v1") */
  storageKey?: string;
  /** Optional local backend bridge base URL (defaults to "/api/eng-loop") */
  apiBasePath?: string;
  /** Callback invoked whenever the ledger changes */
  onLedgerChange?: (ledger: LoopLedgerDocument) => void;
  /** Callback invoked whenever a roadmap milestone is created/updated */
  onRoadmapSync?: (milestones: DashboardMilestone[]) => void;
  className?: string;
}

const I18N = {
  fa: {
    dir: 'rtl' as const,
    title: 'داشبورد حلقه بسته مهندسی هوش مصنوعی',
    subtitle: 'اتصال تشخیص خطا، پرامپت هدفمند، دفترچه باگ و رودمپ با گیت تست رگرسیون و تأیید انسانی.',
    importReport: 'ورود گزارش خطا (.json)',
    importLedger: 'بارگذاری ledger.json',
    addIssue: 'ثبت دستی مورد',
    exportMd: 'دفترچه باگ (.md)',
    exportQueue: 'صف پرامپت (.md)',
    exportRoadmap: 'برنامه رودمپ (.json)',
    exportJson: 'خروجی JSON',
    cliDrawer: 'کنترل CLI و ویرایش JSON',
    kpiTotal: 'کل موارد',
    kpiP0: 'P0 بحرانی باز',
    kpiAwaiting: 'در انتظار تست / تأیید',
    kpiResolved: 'رفع و تأیید‌شده',
    kpiGate: 'گیت عرضه',
    gatePass: 'مجاز (PASS)',
    gateBlocked: 'مسدود (BLOCKED)',
    closeNotice: 'بستن',
    searchPlaceholder: 'جستجو بر اساس شناسه، عنوان، ماژول یا فایل...',
    filterOpen: 'فقط موارد باز',
    filterAll: 'همه وضعیت‌ها',
    allSeverities: 'همه شدت‌ها',
    emptyTitle: 'هیچ موردی با فیلتر فعلی ثبت نشده است.',
    emptyHint: 'یک گزارش خطا بارگذاری کنید یا مورد جدیدی ثبت نمایید.',
    selectHint: 'یک مورد را از فهرست انتخاب کنید تا جزئیات، پرامپت و گیت بستن باگ نمایش داده شود.',
    copyPrompt: 'کپی پرامپت دقیق',
    copied: 'کپی شد',
    sendRoadmap: 'ارسال به رودمپ',
    updateRoadmap: 'بروزرسانی رودمپ',
    targetFiles: 'فایل‌های هدف',
    gateTitle: 'گیت کیفیت بستن باگ (No Test, No Close + تأیید انسانی)',
    rootCause: 'علت ریشه‌ای (Root Cause)',
    fixSummary: 'خلاصه نحوه رفع (Fix Summary)',
    testRef: 'مرجع تست رگرسیون',
    approvedBy: 'نام تأییدکننده انسانی',
    testPassed: 'تست رگرسیون اجرا و پاس شد',
    humanApproved: 'تأیید انسانی جهت بستن نهایی باگ',
    btnInProgress: 'در حال اصلاح',
    btnAwaitingTest: 'ارسال به تست',
    btnAwaitingApproval: 'درخواست تأیید',
    btnWontFix: 'عدم اقدام',
    btnResolve: 'بستن باگ (Resolved)',
    resolveDisabledHint: 'علت ریشه‌ای، خلاصه رفع، مرجع تست، قبولی تست و تأیید انسانی الزامی است.',
    historyTitle: 'تاریخچه تغییر وضعیت',
    newIssueTitle: 'ثبت مورد جدید در حلقه',
    fieldTitle: 'عنوان باگ یا ایراد *',
    fieldSeverity: 'شدت',
    fieldModule: 'ماژول',
    fieldFiles: 'مسیر فایل‌ها (با کاما جدا کنید)',
    fieldMilestone: 'شناسه مایلستون (اختیاری)',
    fieldSummary: 'شرح مسئله',
    cancel: 'انصراف',
    saveIssue: 'ثبت و تولید پرامپت',
    jsonEditorTitle: 'ویرایشگر زنده ledger.json',
    applyJson: 'اعمال JSON',
    consoleTitle: 'خروجی کنسول / پل محلی',
    consoleEmpty: 'هنوز دستوری اجرا نشده است. در صورت اتصال backend روی apiBasePath دستورات روی دیسک اجرا می‌شوند.',
    roadmapLinked: 'مایلستون متصل',
    occurrences: 'تکرار',
    reopens: 'بازگشایی',
    statuses: {
      detected: 'کشف‌شده',
      prompt_ready: 'پرامپت آماده',
      fix_in_progress: 'در حال اصلاح',
      awaiting_test: 'در انتظار تست',
      awaiting_approval: 'در انتظار تأیید انسانی',
      resolved: 'رفع و تأیید‌شده',
      wont_fix: 'عدم اقدام',
    } as Record<LoopIssueStatus, string>,
  },
  en: {
    dir: 'ltr' as const,
    title: 'AI Engineering Loop Dashboard',
    subtitle: 'Connect fault detection, scoped prompts, bug ledger, and roadmap sync with mandatory test & human approval gates.',
    importReport: 'Import Fault Report (.json)',
    importLedger: 'Load ledger.json',
    addIssue: 'Add Issue',
    exportMd: 'Bug Ledger (.md)',
    exportQueue: 'Prompt Queue (.md)',
    exportRoadmap: 'Roadmap Sync (.json)',
    exportJson: 'Export JSON',
    cliDrawer: 'CLI & JSON Inspector',
    kpiTotal: 'Total Issues',
    kpiP0: 'Open P0',
    kpiAwaiting: 'Awaiting Gate',
    kpiResolved: 'Resolved',
    kpiGate: 'Release Gate',
    gatePass: 'PASS',
    gateBlocked: 'BLOCKED',
    closeNotice: 'Dismiss',
    searchPlaceholder: 'Search by ID, title, module, or file...',
    filterOpen: 'Open only',
    filterAll: 'All statuses',
    allSeverities: 'All severities',
    emptyTitle: 'No issues match the current filters.',
    emptyHint: 'Import a JSON fault report or create a new issue to get started.',
    selectHint: 'Select an issue from the list to inspect its prompt, roadmap link, and resolution gates.',
    copyPrompt: 'Copy Scoped Prompt',
    copied: 'Copied',
    sendRoadmap: 'Sync to Roadmap',
    updateRoadmap: 'Update Roadmap',
    targetFiles: 'Target Files',
    gateTitle: 'Quality Gates (No Test, No Close + Human-in-the-Loop)',
    rootCause: 'Root Cause',
    fixSummary: 'Fix Summary',
    testRef: 'Regression Test Reference',
    approvedBy: 'Human Reviewer',
    testPassed: 'Regression test executed & passed',
    humanApproved: 'Explicit human approval to close',
    btnInProgress: 'In Progress',
    btnAwaitingTest: 'Send to Test',
    btnAwaitingApproval: 'Request Approval',
    btnWontFix: "Won't Fix",
    btnResolve: 'Resolve Issue',
    resolveDisabledHint: 'Root cause, fix summary, passing regression test ref, and human approval are required.',
    historyTitle: 'Status History',
    newIssueTitle: 'Register New Loop Issue',
    fieldTitle: 'Issue Title *',
    fieldSeverity: 'Severity',
    fieldModule: 'Module',
    fieldFiles: 'Target File Paths (comma-separated)',
    fieldMilestone: 'Roadmap Milestone ID (optional)',
    fieldSummary: 'Problem Summary',
    cancel: 'Cancel',
    saveIssue: 'Create & Generate Prompt',
    jsonEditorTitle: 'Live ledger.json Editor',
    applyJson: 'Apply JSON',
    consoleTitle: 'Console Output / Local Bridge',
    consoleEmpty: 'No command executed yet. Connect a local backend at apiBasePath to run CLI scripts on disk.',
    roadmapLinked: 'Linked Milestone',
    occurrences: 'Hits',
    reopens: 'Reopens',
    statuses: {
      detected: 'Detected',
      prompt_ready: 'Prompt Ready',
      fix_in_progress: 'In Progress',
      awaiting_test: 'Awaiting Test',
      awaiting_approval: 'Awaiting Approval',
      resolved: 'Resolved',
      wont_fix: "Won't Fix",
    } as Record<LoopIssueStatus, string>,
  },
};

const STATUS_BADGE_CLASSES: Record<LoopIssueStatus, string> = {
  detected: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30',
  prompt_ready: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/30',
  fix_in_progress: 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/30',
  awaiting_test: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30',
  awaiting_approval: 'bg-violet-500/15 text-violet-700 dark:text-violet-300 border-violet-500/30',
  resolved: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
  wont_fix: 'bg-slate-500/15 text-slate-600 dark:text-slate-300 border-slate-500/30',
};

const SEVERITY_BADGE_CLASSES: Record<LoopSeverity, string> = {
  P0: 'bg-rose-600 text-white',
  P1: 'bg-amber-500 text-slate-950',
  P2: 'bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-100',
};

function downloadText(filename: string, content: string, mimeType: string) {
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

export const EngineeringLoopDashboard: React.FC<EngineeringLoopDashboardProps> = ({
  initialLedger,
  defaultLanguage = 'en',
  storageKey,
  apiBasePath = '/api/eng-loop',
  onLedgerChange,
  onRoadmapSync,
  className = '',
}) => {
  const ledgerFileRef = useRef<HTMLInputElement | null>(null);
  const reportFileRef = useRef<HTMLInputElement | null>(null);

  const [lang, setLang] = useState<'fa' | 'en'>(initialLedger?.project.language || defaultLanguage);
  const t = I18N[lang];

  const [ledger, setLedger] = useState<LoopLedgerDocument>(() =>
    initialLedger || loadLoopLedger(storageKey, defaultLanguage)
  );
  const [milestones, setMilestones] = useState<DashboardMilestone[]>(() => loadStoredMilestones());
  const [statusFilter, setStatusFilter] = useState<string>('open');
  const [severityFilter, setSeverityFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedBugId, setSelectedBugId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'warn' | 'err'; text: string } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [showCliDrawer, setShowCliDrawer] = useState(false);
  const [cliBusy, setCliBusy] = useState(false);
  const [cliLogs, setCliLogs] = useState<CliRunResult[]>([]);
  const [jsonDraft, setJsonDraft] = useState<string>(() => JSON.stringify(ledger, null, 2));

  const [isAddOpen, setIsAddOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newSeverity, setNewSeverity] = useState<LoopSeverity>('P1');
  const [newModule, setNewModule] = useState('core');
  const [newFiles, setNewFiles] = useState('');
  const [newSummary, setNewSummary] = useState('');
  const [newMilestoneId, setNewMilestoneId] = useState('');

  const [editRootCause, setEditRootCause] = useState('');
  const [editFixSummary, setEditFixSummary] = useState('');
  const [editTestRef, setEditTestRef] = useState('');
  const [editTestPassed, setEditTestPassed] = useState(false);
  const [editHumanApproved, setEditHumanApproved] = useState(false);
  const [editApprovedBy, setEditApprovedBy] = useState('');

  useEffect(() => {
    const syncListener = () => {
      const next = loadLoopLedger(storageKey, lang);
      setLedger(next);
      setJsonDraft(JSON.stringify(next, null, 2));
    };
    window.addEventListener(LOOP_UPDATED_EVENT, syncListener);

    if (!initialLedger) {
      void readDiskLedgerIfAvailable(apiBasePath).then((diskLedger) => {
        if (diskLedger) {
          setLedger(diskLedger);
          saveLoopLedger(diskLedger, storageKey);
          setJsonDraft(JSON.stringify(diskLedger, null, 2));
        }
      });
    }

    return () => window.removeEventListener(LOOP_UPDATED_EVENT, syncListener);
  }, [apiBasePath, initialLedger, lang, storageKey]);

  const summary = useMemo(() => summarizeLoopLedger(ledger), [ledger]);
  const exportsBundle = useMemo(() => buildLoopExports(ledger), [ledger]);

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
    saveLoopLedger(next, storageKey);
    onLedgerChange?.(next);
    if (syncDisk) {
      void writeDiskLedgerIfAvailable(next, apiBasePath);
    }
  };

  const handleToggleLanguage = () => {
    const nextLang: 'fa' | 'en' = lang === 'fa' ? 'en' : 'fa';
    setLang(nextLang);
    commitLedger({
      ...ledger,
      project: { ...ledger.project, language: nextLang },
    });
  };

  const handleImportFaultReportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      const probes = parseFaultReportJson(parsed);
      const res = upsertIssuesFromProbes(ledger, probes, { actor: 'dashboard-import' });
      commitLedger(res.ledger);
      setNotice({
        kind: res.created.length > 0 || res.reopened.length > 0 ? 'warn' : 'ok',
        text:
          lang === 'fa'
            ? `گزارش ${file.name} پردازش شد: ${res.created.length} جدید، ${res.updated.length} بروزرسانی، ${res.reopened.length} بازگشایی.`
            : `Processed ${file.name}: ${res.created.length} created, ${res.updated.length} updated, ${res.reopened.length} reopened.`,
      });
    } catch (err) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Failed to parse fault report JSON.',
      });
    } finally {
      e.target.value = '';
    }
  };

  const handleImportLedgerFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      const check = validateLoopLedgerDocument(parsed);
      if (!check.ok) {
        throw new Error(check.errors.join('; '));
      }
      const next = parsed as LoopLedgerDocument;
      commitLedger(next);
      setLang(next.project.language || lang);
      setNotice({
        kind: 'ok',
        text: lang === 'fa' ? `فایل ${file.name} با موفقیت بارگذاری شد.` : `Loaded ${file.name}.`,
      });
    } catch (err) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Invalid ledger.json file.',
      });
    } finally {
      e.target.value = '';
    }
  };

  const handleApplyJsonDraft = () => {
    try {
      const parsed = JSON.parse(jsonDraft);
      const check = validateLoopLedgerDocument(parsed);
      if (!check.ok) {
        throw new Error(check.errors.join('; '));
      }
      commitLedger(parsed as LoopLedgerDocument);
      setNotice({
        kind: 'ok',
        text: lang === 'fa' ? 'تغییرات JSON با موفقیت اعمال شد.' : 'JSON changes applied.',
      });
    } catch (err) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Invalid JSON.',
      });
    }
  };

  const handleAddManualIssue = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    const res = createManualLoopIssue(ledger, {
      title: newTitle.trim(),
      severity: newSeverity,
      module: newModule.trim() || 'general',
      summary: newSummary.trim() || newTitle.trim(),
      filePaths: newFiles
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      roadmapMilestoneId: newMilestoneId.trim() || undefined,
    });
    commitLedger(res.ledger);
    setSelectedBugId(res.issue.bugId);
    setNewTitle('');
    setNewFiles('');
    setNewSummary('');
    setNewMilestoneId('');
    setIsAddOpen(false);
    setNotice({
      kind: 'ok',
      text: lang === 'fa' ? `مورد ${res.issue.bugId} ثبت شد.` : `Created ${res.issue.bugId}.`,
    });
  };

  const handleTransition = (target: LoopIssueStatus) => {
    if (!selectedIssue) return;
    const actor = editApprovedBy.trim() || 'reviewer';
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
      text: `${selectedIssue.bugId} → ${t.statuses[target]}`,
    });
  };

  const handleSyncToRoadmap = () => {
    if (!selectedIssue) return;
    const syncRes = syncIssueToLocalRoadmap(selectedIssue, ledger.project);
    setMilestones(syncRes.milestones);
    onRoadmapSync?.(syncRes.milestones);
    if (syncRes.milestoneId !== selectedIssue.roadmapMilestoneId) {
      const updated = transitionLoopIssueStatus(ledger, selectedIssue.bugId, selectedIssue.status, {
        actor: 'roadmap-sync',
        roadmapMilestoneId: syncRes.milestoneId,
        note: `Roadmap milestone ${syncRes.action}: ${syncRes.milestoneId}`,
      });
      if (updated.ok) commitLedger(updated.ledger);
    }
    setNotice({
      kind: 'ok',
      text:
        lang === 'fa'
          ? `مایلستون ${syncRes.milestoneId} در رودمپ ${syncRes.action === 'created' ? 'ایجاد' : 'بروزرسانی'} شد.`
          : `Roadmap milestone ${syncRes.milestoneId} ${syncRes.action}.`,
    });
  };

  const handleCopyPrompt = async (issue: LoopIssueRecord) => {
    await navigator.clipboard?.writeText(renderScopedPromptMarkdown(issue, ledger.project));
    setCopiedKey(issue.bugId);
    setTimeout(() => setCopiedKey((prev) => (prev === issue.bugId ? null : prev)), 2000);
  };

  const handleRunCli = async (script: 'init' | 'typecheck' | 'eng-loop' | 'test') => {
    setShowCliDrawer(true);
    setCliBusy(true);
    const result = await runEngineeringLoopCommand(script, apiBasePath);
    setCliLogs((prev) => [result, ...prev.slice(0, 19)]);
    setCliBusy(false);
    if (result.ok) {
      const refreshed = await readDiskLedgerIfAvailable(apiBasePath);
      if (refreshed) commitLedger(refreshed, false);
    }
  };

  const canCloseIssue = Boolean(
    editRootCause.trim() &&
      editFixSummary.trim() &&
      editTestRef.trim() &&
      editTestPassed &&
      editHumanApproved
  );

  const alignClass = lang === 'fa' ? 'text-right' : 'text-left';

  return (
    <div dir={t.dir} className={`space-y-4 text-slate-900 dark:text-slate-100 ${className}`}>
      <input
        ref={reportFileRef}
        type="file"
        accept="application/json,.json"
        onChange={handleImportFaultReportFile}
        className="hidden"
      />
      <input
        ref={ledgerFileRef}
        type="file"
        accept="application/json,.json"
        onChange={handleImportLedgerFile}
        className="hidden"
      />

      {/* Header */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <GitBranch className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              <h2 className="text-sm font-bold">{t.title}</h2>
              <span className="text-[11px] font-mono px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                {ledger.project.projectName}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">{t.subtitle}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleToggleLanguage}
              className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-xl text-xs font-bold border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>{lang === 'fa' ? 'EN' : 'FA'}</span>
            </button>

            <button
              type="button"
              onClick={() => reportFileRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-indigo-600 text-white hover:bg-indigo-700 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>{t.importReport}</span>
            </button>

            <button
              type="button"
              onClick={() => setIsAddOpen((prev) => !prev)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{t.addIssue}</span>
            </button>

            <button
              type="button"
              onClick={() => ledgerFileRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>{t.importLedger}</span>
            </button>

            <button
              type="button"
              onClick={() => downloadText('BUG_LEDGER.generated.md', exportsBundle.bugLedgerMd, 'text/markdown;charset=utf-8')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{t.exportMd}</span>
            </button>

            <button
              type="button"
              onClick={() => downloadText('ROADMAP_SYNC.generated.json', exportsBundle.roadmapSyncJson, 'application/json;charset=utf-8')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{t.exportRoadmap}</span>
            </button>

            <button
              type="button"
              onClick={() => downloadText('ledger.json', exportsBundle.ledgerJson, 'application/json;charset=utf-8')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{t.exportJson}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowCliDrawer((prev) => !prev)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
            >
              <Terminal className="w-3.5 h-3.5" />
              <span>{t.cliDrawer}</span>
            </button>
          </div>
        </div>

        {/* KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
          <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">{t.kpiTotal}</div>
            <div className="text-lg font-bold font-mono mt-0.5">{summary.total}</div>
          </div>
          <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">{t.kpiP0}</div>
            <div className={`text-lg font-bold font-mono mt-0.5 ${summary.openP0 > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
              {summary.openP0}
            </div>
          </div>
          <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">{t.kpiAwaiting}</div>
            <div className="text-lg font-bold font-mono mt-0.5">{summary.awaitingGateCount}</div>
          </div>
          <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">{t.kpiResolved}</div>
            <div className="text-lg font-bold font-mono text-emerald-600 mt-0.5">{summary.resolvedCount}</div>
          </div>
          <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 col-span-2 sm:col-span-1">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">{t.kpiGate}</div>
            <div className={`text-xs font-bold flex items-center gap-1 mt-1.5 ${summary.releaseGate === 'pass' ? 'text-emerald-600' : 'text-rose-600'}`}>
              {summary.releaseGate === 'pass' ? <ShieldCheck className="w-4 h-4 shrink-0" /> : <ShieldAlert className="w-4 h-4 shrink-0" />}
              <span>{summary.releaseGate === 'pass' ? t.gatePass : t.gateBlocked}</span>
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
            <button type="button" onClick={() => setNotice(null)} className="text-[11px] underline cursor-pointer shrink-0">
              {t.closeNotice}
            </button>
          </div>
        )}
      </div>

      {/* CLI & JSON Inspector Drawer */}
      {showCliDrawer && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-bold flex items-center gap-2">
              <FileJson className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              <span>{t.jsonEditorTitle}</span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5" dir="ltr">
              {(['init', 'typecheck', 'eng-loop', 'test'] as const).map((cmd) => (
                <button
                  key={cmd}
                  type="button"
                  disabled={cliBusy}
                  onClick={() => void handleRunCli(cmd)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg font-mono text-[11px] font-bold border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:border-indigo-500 disabled:opacity-50 cursor-pointer"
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
                <span className="font-semibold text-slate-500 dark:text-slate-400">ledger.json</span>
                <button
                  type="button"
                  onClick={handleApplyJsonDraft}
                  className="px-2.5 py-1 rounded-lg bg-indigo-600 text-white font-bold cursor-pointer"
                >
                  {t.applyJson}
                </button>
              </div>
              <textarea
                rows={8}
                dir="ltr"
                value={jsonDraft}
                onChange={(e) => setJsonDraft(e.target.value)}
                className="w-full p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-950 text-slate-100 font-mono text-[11px]"
              />
            </div>

            <div className="space-y-1.5">
              <span className="font-semibold text-slate-500 dark:text-slate-400 block">{t.consoleTitle}</span>
              <div
                dir="ltr"
                className="h-[196px] overflow-y-auto p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-950 text-emerald-300 font-mono text-[11px] space-y-2"
              >
                {cliLogs.length === 0 ? (
                  <div className="text-slate-400">{t.consoleEmpty}</div>
                ) : (
                  cliLogs.map((log, i) => (
                    <div key={`${log.timestamp}-${i}`} className="border-b border-slate-800 pb-1.5 last:border-none">
                      <div className={log.ok ? 'text-emerald-400' : 'text-amber-400'}>$ {log.command}</div>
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
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-3 text-xs"
        >
          <div className="font-bold flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            <span>{t.newIssueTitle}</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <div className="md:col-span-2">
              <label className="block font-semibold mb-1">{t.fieldTitle}</label>
              <input
                type="text"
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">{t.fieldSeverity}</label>
              <select
                value={newSeverity}
                onChange={(e) => setNewSeverity(e.target.value as LoopSeverity)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              >
                <option value="P0">P0</option>
                <option value="P1">P1</option>
                <option value="P2">P2</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold mb-1">{t.fieldModule}</label>
              <input
                type="text"
                value={newModule}
                onChange={(e) => setNewModule(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block font-semibold mb-1">{t.fieldFiles}</label>
              <input
                type="text"
                value={newFiles}
                onChange={(e) => setNewFiles(e.target.value)}
                dir="ltr"
                placeholder="src/auth.ts, src/api.ts"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block font-semibold mb-1">{t.fieldMilestone}</label>
              <input
                type="text"
                value={newMilestoneId}
                onChange={(e) => setNewMilestoneId(e.target.value)}
                dir="ltr"
                placeholder="m-auth-1"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
              />
            </div>
            <div className="md:col-span-4">
              <label className="block font-semibold mb-1">{t.fieldSummary}</label>
              <textarea
                rows={2}
                value={newSummary}
                onChange={(e) => setNewSummary(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
            </div>
          </div>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setIsAddOpen(false)}
              className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-500 cursor-pointer"
            >
              {t.cancel}
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 rounded-xl bg-indigo-600 text-white font-bold cursor-pointer"
            >
              {t.saveIssue}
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
          placeholder={t.searchPlaceholder}
          className="flex-1 min-w-[200px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs"
        />
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs"
        >
          <option value="open">{t.filterOpen}</option>
          <option value="all">{t.filterAll}</option>
          {(Object.keys(t.statuses) as LoopIssueStatus[]).map((status) => (
            <option key={status} value={status}>
              {t.statuses[status]}
            </option>
          ))}
        </select>
        <select
          value={severityFilter}
          onChange={(e) => setSeverityFilter(e.target.value)}
          className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs"
        >
          <option value="all">{t.allSeverities}</option>
          <option value="P0">P0</option>
          <option value="P1">P1</option>
          <option value="P2">P2</option>
        </select>
      </div>

      {/* Main Split Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3 space-y-2 max-h-[560px] overflow-y-auto">
          {filteredIssues.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400 space-y-2">
              <CheckCircle2 className="w-8 h-8 mx-auto opacity-50 text-emerald-500" />
              <p>{t.emptyTitle}</p>
              <p className="text-[11px]">{t.emptyHint}</p>
            </div>
          ) : (
            filteredIssues.map((issue) => {
              const active = selectedIssue?.bugId === issue.bugId;
              return (
                <button
                  key={issue.bugId}
                  type="button"
                  onClick={() => setSelectedBugId(issue.bugId)}
                  className={`w-full ${alignClass} p-3 rounded-xl border transition-all cursor-pointer space-y-1.5 ${
                    active
                      ? 'border-indigo-500 bg-indigo-500/5'
                      : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 hover:border-indigo-500/50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-bold">{issue.bugId}</span>
                    <div className="flex items-center gap-1.5">
                      <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold font-mono ${SEVERITY_BADGE_CLASSES[issue.severity]}`}>
                        {issue.severity}
                      </span>
                      <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${STATUS_BADGE_CLASSES[issue.status]}`}>
                        {t.statuses[issue.status]}
                      </span>
                    </div>
                  </div>
                  <div className="text-xs font-bold leading-snug">{issue.title}</div>
                  <div className="flex items-center justify-between text-[10px] text-slate-500 dark:text-slate-400 font-mono">
                    <span>{issue.module}</span>
                    <span>
                      {t.occurrences}: {issue.occurrenceCount}
                      {issue.reopenCount > 0 ? ` | ${t.reopens}: ${issue.reopenCount}` : ''}
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
          {!selectedIssue ? (
            <div className="py-16 text-center text-xs text-slate-500 dark:text-slate-400">{t.selectHint}</div>
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-bold text-indigo-600 dark:text-indigo-400">{selectedIssue.bugId}</span>
                    <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold font-mono ${SEVERITY_BADGE_CLASSES[selectedIssue.severity]}`}>
                      {selectedIssue.severity}
                    </span>
                    <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${STATUS_BADGE_CLASSES[selectedIssue.status]}`}>
                      {t.statuses[selectedIssue.status]}
                    </span>
                  </div>
                  <h3 className="text-sm font-bold">{selectedIssue.title}</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">{selectedIssue.summary}</p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopyPrompt(selectedIssue)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 cursor-pointer"
                  >
                    {copiedKey === selectedIssue.bugId ? (
                      <Check className="w-3.5 h-3.5 text-emerald-500" />
                    ) : (
                      <ClipboardCopy className="w-3.5 h-3.5" />
                    )}
                    <span>{copiedKey === selectedIssue.bugId ? t.copied : t.copyPrompt}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleSyncToRoadmap}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border border-indigo-500/40 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 cursor-pointer"
                  >
                    <Link2 className="w-3.5 h-3.5" />
                    <span>{selectedIssue.roadmapMilestoneId ? t.updateRoadmap : t.sendRoadmap}</span>
                  </button>
                </div>
              </div>

              {selectedIssue.filePaths.length > 0 && (
                <div className="text-[11px] space-y-1">
                  <div className="font-bold text-slate-500 dark:text-slate-400">{t.targetFiles}:</div>
                  <div className="flex flex-wrap gap-1.5" dir="ltr">
                    {selectedIssue.filePaths.map((file) => (
                      <span
                        key={file}
                        className="px-2 py-0.5 rounded-md font-mono bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                      >
                        {file}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {selectedIssue.roadmapMilestoneId && (
                <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-2">
                  <span>{t.roadmapLinked}:</span>
                  <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400">
                    {selectedIssue.roadmapMilestoneId}
                  </span>
                  {milestones.find((m) => m.id === selectedIssue.roadmapMilestoneId) && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800">
                      {milestones.find((m) => m.id === selectedIssue.roadmapMilestoneId)?.status}
                    </span>
                  )}
                </div>
              )}

              {/* Quality Gates Form */}
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 space-y-3 text-xs">
                <div className="font-bold flex items-center gap-2">
                  <Wrench className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                  <span>{t.gateTitle}</span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold mb-1">{t.rootCause}</label>
                    <textarea
                      rows={2}
                      value={editRootCause}
                      onChange={(e) => setEditRootCause(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">{t.fixSummary}</label>
                    <textarea
                      rows={2}
                      value={editFixSummary}
                      onChange={(e) => setEditFixSummary(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">{t.testRef}</label>
                    <input
                      type="text"
                      value={editTestRef}
                      onChange={(e) => setEditTestRef(e.target.value)}
                      placeholder="npm test"
                      dir="ltr"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">{t.approvedBy}</label>
                    <input
                      type="text"
                      value={editApprovedBy}
                      onChange={(e) => setEditApprovedBy(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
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
                    <span className="font-semibold">{t.testPassed}</span>
                  </label>

                  <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={editHumanApproved}
                      onChange={(e) => setEditHumanApproved(e.target.checked)}
                      className="w-4 h-4 rounded accent-indigo-600 cursor-pointer"
                    />
                    <span className="font-semibold">{t.humanApproved}</span>
                  </label>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleTransition('fix_in_progress')}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-semibold cursor-pointer"
                    >
                      {t.btnInProgress}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleTransition('awaiting_test')}
                      className="px-2.5 py-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300 font-semibold cursor-pointer"
                    >
                      {t.btnAwaitingTest}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleTransition('awaiting_approval')}
                      className="px-2.5 py-1.5 rounded-lg border border-violet-500/40 bg-violet-500/10 text-violet-700 dark:text-violet-300 font-semibold cursor-pointer"
                    >
                      {t.btnAwaitingApproval}
                    </button>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleTransition('wont_fix')}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 font-semibold cursor-pointer"
                    >
                      {t.btnWontFix}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleTransition('resolved')}
                      disabled={!canCloseIssue}
                      title={canCloseIssue ? t.btnResolve : t.resolveDisabledHint}
                      className="px-3.5 py-1.5 rounded-lg bg-emerald-600 text-white font-bold disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                    >
                      {t.btnResolve}
                    </button>
                  </div>
                </div>
              </div>

              {/* History */}
              <div className="text-[11px] text-slate-500 dark:text-slate-400 space-y-1">
                <div className="font-bold flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>
                    {t.historyTitle} ({selectedIssue.history.length})
                  </span>
                </div>
                <div className="space-y-1 max-h-28 overflow-y-auto">
                  {[...selectedIssue.history].reverse().slice(0, 6).map((h, idx) => (
                    <div
                      key={`${h.at}-${idx}`}
                      className="flex items-center justify-between gap-2 border-b border-slate-200/70 dark:border-slate-800 pb-1"
                    >
                      <span>
                        {h.from ? `${t.statuses[h.from]} → ` : ''}
                        <strong className="text-slate-800 dark:text-slate-200">{t.statuses[h.to]}</strong>
                        {h.note ? ` — ${h.note}` : ''}
                      </span>
                      <span className="font-mono text-[10px] shrink-0">{h.actor}</span>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
