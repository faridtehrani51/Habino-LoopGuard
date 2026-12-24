import React, { useState, useMemo } from 'react';
import {
  Milestone,
  MilestoneStatus,
  MilestonePriority,
  MilestoneCategory,
  ArchitectureDecisionRecord,
  ROADMAP_PHASES,
  V1_RELEASE_PHASE_IDS,
  FUTURE_ACCOUNTING_PHASE_IDS,
  ROADMAP_STORAGE_KEY,
  ADR_STORAGE_KEY,
  getStoredRoadmapMilestones,
  saveStoredRoadmapMilestones,
  getStoredADRs,
  saveStoredADRs
} from '../lib/roadmapEngine';
import {
  Compass,
  CheckCircle2,
  Clock,
  AlertTriangle,
  FileCode2,
  Layers,
  Filter,
  Plus,
  ShieldCheck,
  TrendingUp,
  Boxes,
  GitBranch,
  Download,
  RotateCcw,
  Check,
  Search,
  BookOpen,
  ShoppingBag,
  Sparkles
} from 'lucide-react';
import { BazaarLaunchFastTrackView } from './BazaarLaunchFastTrackView';
import { VisualRoadmapTimeline } from './VisualRoadmapTimeline';
import { EngineeringLoopPanel } from './EngineeringLoopPanel';
import { ConfirmDialog } from './common/ConfirmDialog';

const V1_CORE_PHASES = ROADMAP_PHASES.filter(p =>
  (V1_RELEASE_PHASE_IDS as readonly string[]).includes(p.id)
);

const FUTURE_ACCOUNTING_PHASES = ROADMAP_PHASES.filter(p =>
  (FUTURE_ACCOUNTING_PHASE_IDS as readonly string[]).includes(p.id)
);

const isV1CoreMilestone = (m: Milestone) =>
  (V1_RELEASE_PHASE_IDS as readonly string[]).includes(m.phaseId);

const isFutureAccountingMilestone = (m: Milestone) =>
  (FUTURE_ACCOUNTING_PHASE_IDS as readonly string[]).includes(m.phaseId);

export const RoadmapStudio: React.FC = () => {
  const [milestones, setMilestones] = useState<Milestone[]>(() => getStoredRoadmapMilestones());
  const [adrs, setAdrs] = useState<ArchitectureDecisionRecord[]>(() => getStoredADRs());

  // Active Tab View (defaults to V1.0; future accounting roadmap in dedicated tab)
  const [activeTab, setActiveTab] = useState<
    'visual_timeline' | 'timeline' | 'future_accounting' | 'bazaar_launch' | 'adrs' | 'risk_matrix' | 'engineering_loop'
  >('visual_timeline');
  const [selectedFuturePhase, setSelectedFuturePhase] = useState<string>('all');

  // Filters State
  const [selectedPhase, setSelectedPhase] = useState<string>('all');
  const [selectedStatus, setSelectedStatus] = useState<string>('all');
  const [selectedPriority, setSelectedPriority] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Modals / Forms State
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isNewAdrModalOpen, setIsNewAdrModalOpen] = useState(false);
  const [editingMilestoneId, setEditingMilestoneId] = useState<string | null>(null);
  const [showResetDefaultsConfirm, setShowResetDefaultsConfirm] = useState(false);

  // New Milestone Form State
  const [newTitle, setNewTitle] = useState('');
  const [newPhaseId, setNewPhaseId] = useState('phase-bazaar');
  const [newDescription, setNewDescription] = useState('');
  const [newCategory, setNewCategory] = useState<MilestoneCategory>('accounting_ledger');
  const [newPriority, setNewPriority] = useState<MilestonePriority>('P1');
  const [newComplexity, setNewComplexity] = useState<'low' | 'medium' | 'high' | 'epic'>('medium');
  const [newRiskLevel, setNewRiskLevel] = useState<'low' | 'medium' | 'high'>('medium');
  const [newKpi, setNewKpi] = useState('');
  const [newRationale, setNewRationale] = useState('');
  const [newTechStack, setNewTechStack] = useState('TypeScript, Supabase');
  const [newAssignee, setNewAssignee] = useState('مهندس ارشد هسته حسابداری');

  // New ADR Form State
  const [newAdrCode, setNewAdrCode] = useState('ADR-012');
  const [newAdrTitle, setNewAdrTitle] = useState('');
  const [newAdrContext, setNewAdrContext] = useState('');
  const [newAdrDecision, setNewAdrDecision] = useState('');
  const [newAdrConsequences, setNewAdrConsequences] = useState('');
  const [newAdrOwner, setNewAdrOwner] = useState('معمار ارشد هسته حسابداری هابینو');

  const v1Milestones = useMemo(() => milestones.filter(isV1CoreMilestone), [milestones]);
  const futureMilestones = useMemo(() => milestones.filter(isFutureAccountingMilestone), [milestones]);
  const v1Adrs = adrs;

  // KPI Calculations (scoped strictly to V1.0 Accounting Core)
  const stats = useMemo(() => {
    const total = v1Milestones.length;
    const completed = v1Milestones.filter(m => m.status === 'completed').length;
    const inProgress = v1Milestones.filter(m => m.status === 'in_progress').length;
    const planned = v1Milestones.filter(m => m.status === 'planned').length;
    const underReview = v1Milestones.filter(m => m.status === 'under_review').length;
    const p0Count = v1Milestones.filter(m => m.priority === 'P0').length;
    const highRiskCount = v1Milestones.filter(m => m.riskLevel === 'high').length;

    const overallProgress = total > 0 ? Math.round((completed / total) * 100) : 0;

    return {
      total,
      completed,
      inProgress,
      planned,
      underReview,
      p0Count,
      highRiskCount,
      overallProgress
    };
  }, [v1Milestones]);

  // Filtered Milestones
  const filteredMilestones = useMemo(() => {
    return v1Milestones.filter(m => {
      if (selectedPhase !== 'all' && m.phaseId !== selectedPhase) return false;
      if (selectedStatus !== 'all' && m.status !== selectedStatus) return false;
      if (selectedPriority !== 'all' && m.priority !== selectedPriority) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchTitle = m.title.toLowerCase().includes(q);
        const matchDesc = m.description.toLowerCase().includes(q);
        const matchTech = m.techStack.some(t => t.toLowerCase().includes(q));
        if (!matchTitle && !matchDesc && !matchTech) return false;
      }
      return true;
    });
  }, [v1Milestones, selectedPhase, selectedStatus, selectedPriority, searchQuery]);

  // Toggle or Update Milestone Status
  const handleUpdateMilestoneStatus = (id: string, newStatus: MilestoneStatus) => {
    const updated = milestones.map(m => {
      if (m.id === id) {
        return {
          ...m,
          status: newStatus,
          progressPercent: newStatus === 'completed' ? 100 : newStatus === 'in_progress' ? 50 : 0
        };
      }
      return m;
    });
    setMilestones(updated);
    saveStoredRoadmapMilestones(updated);
  };

  const handleUpdateProgressPercent = (id: string, pct: number) => {
    const clamped = Math.max(0, Math.min(100, pct));
    const updated = milestones.map(m => {
      if (m.id === id) {
        const autoStatus: MilestoneStatus =
          clamped === 100 ? 'completed' : clamped > 0 ? 'in_progress' : m.status;
        return { ...m, progressPercent: clamped, status: autoStatus };
      }
      return m;
    });
    setMilestones(updated);
    saveStoredRoadmapMilestones(updated);
  };

  // Add Milestone Handler
  const handleCreateMilestone = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;

    const phase = ROADMAP_PHASES.find(p => p.id === newPhaseId);
    const techArray = newTechStack
      .split(',')
      .map(s => s.trim())
      .filter(Boolean);

    const created: Milestone = {
      id: `m-${Date.now().toString().slice(-4)}`,
      phaseId: newPhaseId,
      phaseTitle: phase ? phase.title : 'مایلستون سفارشی',
      day: 50 + milestones.length * 2,
      targetQuarter: '1403-Q4',
      title: newTitle.trim(),
      description: newDescription.trim() || 'شرح نیازمندی‌های پیاده‌سازی و استانداردهای معماری.',
      status: 'planned',
      category: newCategory,
      priority: newPriority,
      complexity: newComplexity,
      riskLevel: newRiskLevel,
      kpiMetric: newKpi.trim() || 'تأیید تست‌های خودکار و عدم رگرسیون تراز',
      technicalRationale: newRationale.trim() || 'ارتقای قابلیت‌های عملیاتی و پاسخ به معماری غیرمتمرکز.',
      techStack: techArray.length > 0 ? techArray : ['TypeScript', 'Supabase'],
      dependencies: [],
      assigneeRole: newAssignee.trim() || 'تیم توسعه محصول',
      progressPercent: 0
    };

    const updated = [...milestones, created];
    setMilestones(updated);
    saveStoredRoadmapMilestones(updated);

    // Reset Form
    setNewTitle('');
    setNewDescription('');
    setNewKpi('');
    setNewRationale('');
    setIsAddModalOpen(false);
  };

  // Add ADR Handler
  const handleCreateADR = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAdrTitle.trim()) return;

    const created: ArchitectureDecisionRecord = {
      id: `adr-${Date.now().toString().slice(-4)}`,
      code: newAdrCode.trim() || `ADR-00${adrs.length + 1}`,
      title: newAdrTitle.trim(),
      status: 'implemented',
      context: newAdrContext.trim() || 'تحلیل فنی مسأله و نیازمندی مقیاس‌پذیری پلتفرم.',
      decision: newAdrDecision.trim() || 'تصمیم فنی برگزیده همراه با پشته تکنولوژی.',
      consequences: newAdrConsequences.trim() || 'پیامدهای عملکردی و تضمین کارایی سیستم.',
      technicalOwner: newAdrOwner.trim() || 'معمار نرم‌افزار هابینو',
      updatedAt: '1403/06/14'
    };

    const updated = [created, ...adrs];
    setAdrs(updated);
    saveStoredADRs(updated);

    // Reset
    setNewAdrTitle('');
    setNewAdrContext('');
    setNewAdrDecision('');
    setNewAdrConsequences('');
    setIsNewAdrModalOpen(false);
  };

  // Reset to Defaults
  const handleResetToDefaults = () => {
    setShowResetDefaultsConfirm(true);
  };

  const executeResetToDefaults = () => {
    for (const key of [
      ROADMAP_STORAGE_KEY,
      ADR_STORAGE_KEY,
      'habino_engineering_roadmap_v6',
      'habino_engineering_adrs_v6',
      'habino_engineering_roadmap_v2',
      'habino_engineering_adrs_v2'
    ]) {
      localStorage.removeItem(key);
    }
    setShowResetDefaultsConfirm(false);
    window.location.reload();
  };

  // Export Summary as JSON
  const handleExportJSON = () => {
    const data = {
      exportedAt: new Date().toISOString(),
      platform: 'Habino Accounting V1.0 & Future Roadmap',
      overallProgress: `${stats.overallProgress}%`,
      milestones,
      adrs
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `habino-accounting-roadmap-${Date.now()}.json`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 120_000);
  };

  // Status & Priority Badges Helper
  const getStatusBadge = (status: MilestoneStatus) => {
    switch (status) {
      case 'completed':
        return (
          <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200">
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>پیاده‌سازی شده</span>
          </span>
        );
      case 'in_progress':
        return (
          <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-xl bg-amber-50 text-amber-700 border border-amber-200 animate-pulse">
            <Clock className="w-3.5 h-3.5" />
            <span>اسپرینت جاری</span>
          </span>
        );
      case 'under_review':
        return (
          <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-xl bg-purple-50 text-purple-700 border border-purple-200">
            <Boxes className="w-3.5 h-3.5" />
            <span>در صف تصمیم‌گیری</span>
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-xl bg-slate-100 text-slate-600 border border-slate-200">
            <GitBranch className="w-3.5 h-3.5" />
            <span>برنامه‌ریزی‌شده</span>
          </span>
        );
    }
  };

  const getPriorityBadge = (p: MilestonePriority) => {
    switch (p) {
      case 'P0':
        return (
          <span className="text-[10px] font-black px-2 py-0.5 rounded-lg bg-rose-500 text-white font-mono shadow-2xs">
            P0 بحرانی
          </span>
        );
      case 'P1':
        return (
          <span className="text-[10px] font-bold px-2 py-0.5 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-200 font-mono">
            P1 اولویت بالا
          </span>
        );
      default:
        return (
          <span className="text-[10px] font-medium px-2 py-0.5 rounded-lg bg-slate-100 text-slate-600 font-mono">
            P2 عادی
          </span>
        );
    }
  };

  const getRiskBadge = (r: 'low' | 'medium' | 'high') => {
    switch (r) {
      case 'high':
        return (
          <span className="text-[10px] font-bold px-2 py-0.5 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 flex items-center gap-1">
            <AlertTriangle className="w-3 h-3 text-rose-600" />
            <span>ریسک معماری بالا</span>
          </span>
        );
      case 'medium':
        return (
          <span className="text-[10px] font-medium px-2 py-0.5 rounded-lg bg-amber-50 text-amber-700 border border-amber-200">
            ریسک متوسط
          </span>
        );
      default:
        return (
          <span className="text-[10px] font-medium px-2 py-0.5 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200">
            ریسک پایین
          </span>
        );
    }
  };

  return (
    <div className="w-full space-y-5 select-text" id="roadmap-studio" dir="rtl">
      {/* HEADER: Title & Quick Actions */}
      <div className="bg-[var(--habino-surface)] p-5 rounded-2xl border border-[var(--habino-border)] shadow-xs flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="p-2 bg-[var(--habino-accent-soft)] text-[var(--habino-accent)] rounded-xl">
              <Compass className="w-5 h-5" />
            </span>
            <h2 className="text-lg font-black text-[var(--habino-ink)]">
              نقشهٔ راه هابینو حسابداری (عرضه اول V1.0 و نقشه راه آینده)
            </h2>
            <span className="text-[11px] px-2.5 py-0.5 rounded-lg bg-[var(--habino-accent-soft)] text-[var(--habino-accent)] border border-[var(--habino-border)] font-mono font-bold">
              Habino Accounting V1.0
            </span>
          </div>
          <p className="text-xs text-[var(--habino-ink-muted)] max-w-3xl leading-relaxed">
            پایش پیشرفت اولین نسخه عرضه به بازار هابینو حسابداری (هسته دوبل، چک صیادی، اقساط، حقوق، مودیان و چاپ) و نقشه راه آینده ماژول‌های تخصصی حسابداری.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => setIsAddModalOpen(true)}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--habino-accent)] hover:bg-[var(--habino-accent-hover)] text-[var(--habino-accent-contrast)] text-xs font-bold transition-all shadow-xs cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>ثبت مایلستون V1.0</span>
          </button>
          <button
            type="button"
            onClick={() => setIsNewAdrModalOpen(true)}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[var(--habino-border)] bg-[var(--habino-canvas)] hover:bg-[var(--habino-surface-secondary)] text-[var(--habino-ink)] text-xs font-bold transition-all cursor-pointer"
          >
            <FileCode2 className="w-4 h-4" />
            <span>ثبت تصمیم (ADR)</span>
          </button>
          <button
            type="button"
            onClick={handleExportJSON}
            title="خروجی گزارش مهندسی"
            className="p-2 rounded-xl bg-[var(--habino-canvas)] hover:bg-[var(--habino-surface-secondary)] text-[var(--habino-ink)] transition-all border border-[var(--habino-border)] cursor-pointer"
          >
            <Download className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleResetToDefaults}
            title="بازنشانی اطلاعات"
            className="p-2 rounded-xl bg-[var(--habino-canvas)] hover:bg-[var(--habino-surface-secondary)] text-[var(--habino-ink-muted)] hover:text-rose-600 transition-all border border-[var(--habino-border)] cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* KPI METRICS OVERVIEW CARDS */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="bg-[var(--habino-surface)] p-4 rounded-2xl border border-[var(--habino-border)] shadow-xs space-y-1">
          <div className="flex items-center justify-between text-[var(--habino-ink-muted)]">
            <span className="text-[11px] font-semibold">تحقق V1.0</span>
            <TrendingUp className="w-4 h-4 text-emerald-500" />
          </div>
          <div className="text-xl font-bold font-mono text-[var(--habino-ink)]">{stats.overallProgress}%</div>
          <div className="w-full bg-[var(--habino-surface-secondary)] h-1.5 rounded-full overflow-hidden">
            <div
              className="bg-emerald-500 h-full rounded-full transition-all duration-500"
              style={{ width: `${stats.overallProgress}%` }}
            />
          </div>
        </div>

        <div className="bg-[var(--habino-surface)] p-4 rounded-2xl border border-[var(--habino-border)] shadow-xs space-y-1">
          <div className="flex items-center justify-between text-[var(--habino-ink-muted)]">
            <span className="text-[11px] font-semibold">پیاده‌سازی‌شده</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-xl font-bold font-mono text-emerald-600">{stats.completed}</div>
          <span className="text-[10px] text-[var(--habino-ink-muted)] font-mono">از مجموع {stats.total} مایلستون</span>
        </div>

        <div className="bg-[var(--habino-surface)] p-4 rounded-2xl border border-[var(--habino-border)] shadow-xs space-y-1">
          <div className="flex items-center justify-between text-[var(--habino-ink-muted)]">
            <span className="text-[11px] font-semibold">اسپرینت جاری</span>
            <Clock className="w-4 h-4 text-amber-500" />
          </div>
          <div className="text-xl font-bold font-mono text-amber-600">{stats.inProgress}</div>
          <span className="text-[10px] text-[var(--habino-ink-muted)]">در دست توسعه فعال</span>
        </div>

        <div className="bg-[var(--habino-surface)] p-4 rounded-2xl border border-[var(--habino-border)] shadow-xs space-y-1">
          <div className="flex items-center justify-between text-[var(--habino-ink-muted)]">
            <span className="text-[11px] font-semibold">مسدودکننده (P0)</span>
            <ShieldCheck className="w-4 h-4 text-rose-500" />
          </div>
          <div className="text-xl font-bold font-mono text-rose-600">{stats.p0Count}</div>
          <span className="text-[10px] text-[var(--habino-ink-muted)]">بحرانی برای عرضه V1.0</span>
        </div>

        <div className="bg-[var(--habino-surface)] p-4 rounded-2xl border border-[var(--habino-border)] shadow-xs space-y-1">
          <div className="flex items-center justify-between text-[var(--habino-ink-muted)]">
            <span className="text-[11px] font-semibold">ریسک معماری بالا</span>
            <AlertTriangle className="w-4 h-4 text-rose-500" />
          </div>
          <div className="text-xl font-bold font-mono text-[var(--habino-ink)]">{stats.highRiskCount}</div>
          <span className="text-[10px] text-[var(--habino-ink-muted)]">نیازمند بازبینی امنیتی</span>
        </div>

        <div className="bg-[var(--habino-surface)] p-4 rounded-2xl border border-[var(--habino-border)] shadow-xs space-y-1">
          <div className="flex items-center justify-between text-[var(--habino-ink-muted)]">
            <span className="text-[11px] font-semibold">تصمیمات معماری V1.0</span>
            <FileCode2 className="w-4 h-4 text-[var(--habino-accent)]" />
          </div>
          <div className="text-xl font-bold font-mono text-[var(--habino-accent)]">{v1Adrs.length}</div>
          <span className="text-[10px] text-[var(--habino-ink-muted)]">سند رسمی تاییدشده</span>
        </div>
      </div>

      {/* TABS NAVIGATION (Streamlined --habino-* segmented controls) */}
      <div className="flex items-center justify-between border-b border-[var(--habino-border)] pb-3 gap-3 flex-wrap">
        <div className="flex items-center gap-1.5 bg-[var(--habino-surface)] border border-[var(--habino-border)] p-1 rounded-xl flex-wrap">
          {[
            { id: 'visual_timeline' as const, label: 'مسیر پیشرفت V1.0', icon: Compass },
            { id: 'timeline' as const, label: `فازها و مایلستون‌های V1.0 (${filteredMilestones.length})`, icon: Layers },
            { id: 'future_accounting' as const, label: `نقشه راه آینده هابینو حسابداری (${futureMilestones.length})`, icon: Sparkles },
            { id: 'adrs' as const, label: `تصمیمات معماری (${v1Adrs.length})`, icon: BookOpen },
            { id: 'risk_matrix' as const, label: 'ماتریس ریسک V1.0', icon: ShieldCheck },
            { id: 'engineering_loop' as const, label: 'حلقه عیب‌یابی و باگ', icon: GitBranch },
            { id: 'bazaar_launch' as const, label: 'آمادگی عرضه V1.0', icon: ShoppingBag }
          ].map(tab => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  active
                    ? 'bg-[var(--habino-accent)] text-[var(--habino-accent-contrast)] shadow-xs'
                    : 'text-[var(--habino-ink-muted)] hover:bg-[var(--habino-surface-secondary)] hover:text-[var(--habino-ink)]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {activeTab === 'timeline' && (
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[var(--habino-ink-muted)] absolute right-3 top-2.5" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="جستجو در تسک‌های V1.0..."
              className="pr-8 pl-3 py-1.5 bg-[var(--habino-canvas)] border border-[var(--habino-border)] rounded-xl text-xs text-[var(--habino-ink)] focus:ring-2 focus:ring-[var(--habino-accent)] w-48 sm:w-60"
            />
          </div>
        )}
      </div>

      {/* TAB: VISUAL ROADMAP TIMELINE & NEXT-STEP ENGINE */}
      {activeTab === 'visual_timeline' && (
        <VisualRoadmapTimeline
          milestones={v1Milestones}
          phases={V1_CORE_PHASES}
          onMilestonesChange={setMilestones}
          onNavigateToBazaar={() => setActiveTab('bazaar_launch')}
        />
      )}

      {/* TAB: FUTURE HABINO ACCOUNTING ROADMAP */}
      {activeTab === 'future_accounting' && (
        <div className="space-y-5" id="future-accounting-roadmap-view">
          <div className="bg-[var(--habino-surface)] p-4 rounded-2xl border border-[var(--habino-border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <Sparkles className="w-5 h-5 text-[var(--habino-accent)] shrink-0 mt-0.5" />
              <div className="space-y-1 text-xs">
                <h4 className="font-bold text-[var(--habino-ink)]">
                  نقشه راه آینده هابینو حسابداری (عرضه‌های پس از V1.0)
                </h4>
                <p className="text-[var(--habino-ink-muted)] leading-relaxed">
                  افزونه‌ها و ماژول‌های تخصصی آینده منحصراً در امتداد هابینو حسابداری: پارسر OCR اسناد، دستیار فروش SMB، انبارداری چندانباره، محاسبه حرفه‌ای متریال تولید (BOM)، بسته‌های تخصصی اصناف و حسابداری چندارزی/شبکه داخلی دفتر.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSelectedFuturePhase('all')}
              className={`shrink-0 px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                selectedFuturePhase === 'all'
                  ? 'bg-[var(--habino-accent)] text-[var(--habino-accent-contrast)] border-[var(--habino-accent)]'
                  : 'bg-[var(--habino-canvas)] text-[var(--habino-ink)] border-[var(--habino-border)]'
              }`}
            >
              نمایش همه ({futureMilestones.length})
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {FUTURE_ACCOUNTING_PHASES.map(phase => {
              const phaseItems = futureMilestones.filter(m => m.phaseId === phase.id);
              const isSelected = selectedFuturePhase === phase.id;
              return (
                <div
                  key={phase.id}
                  onClick={() => setSelectedFuturePhase(isSelected ? 'all' : phase.id)}
                  className={`p-4 rounded-2xl border transition-all cursor-pointer space-y-2 flex flex-col justify-between ${
                    isSelected
                      ? 'bg-[var(--habino-accent-soft)] border-[var(--habino-accent)] ring-1 ring-[var(--habino-accent)]/30 shadow-xs'
                      : 'bg-[var(--habino-surface)] border-[var(--habino-border)] hover:bg-[var(--habino-surface-secondary)]'
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-md bg-[var(--habino-canvas)] text-[var(--habino-ink)] border border-[var(--habino-border)]">
                        فاز {phase.number}
                      </span>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[var(--habino-accent-soft)] text-[var(--habino-accent)]">
                        {phase.badge}
                      </span>
                    </div>
                    <h4 className="font-bold text-[var(--habino-ink)] text-xs leading-snug">{phase.title}</h4>
                    <p className="text-[11px] text-[var(--habino-ink-muted)] leading-relaxed">{phase.tagline}</p>
                  </div>
                  <div className="pt-2 border-t border-[var(--habino-border)] flex items-center justify-between text-[10px] text-[var(--habino-ink-muted)] font-mono">
                    <span>{phase.targetTimeline}</span>
                    <span className="font-bold text-[var(--habino-ink)]">{phaseItems.length} مایلستون</span>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {futureMilestones
              .filter(m => selectedFuturePhase === 'all' || m.phaseId === selectedFuturePhase)
              .map(m => (
                <div
                  key={m.id}
                  className="bg-[var(--habino-surface)] rounded-2xl border border-[var(--habino-border)] p-5 space-y-3 shadow-xs flex flex-col justify-between"
                >
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-lg bg-[var(--habino-canvas)] text-[var(--habino-ink)] border border-[var(--habino-border)]">
                          {m.targetQuarter}
                        </span>
                        {getPriorityBadge(m.priority)}
                      </div>
                      {getStatusBadge(m.status)}
                    </div>
                    <span className="text-[10px] font-semibold text-[var(--habino-accent)] block">{m.phaseTitle}</span>
                    <h3 className="font-bold text-[var(--habino-ink)] text-sm leading-snug">{m.title}</h3>
                    <p className="text-xs text-[var(--habino-ink-muted)] leading-relaxed">{m.description}</p>
                    <div className="bg-[var(--habino-canvas)] p-2.5 rounded-xl border border-[var(--habino-border)] space-y-1">
                      <span className="text-[10px] text-[var(--habino-ink-muted)] font-bold block">معیار پذیرش فنی:</span>
                      <p className="text-[11px] font-medium text-[var(--habino-ink)] leading-snug">{m.kpiMetric}</p>
                    </div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {m.techStack.map((tech, tIdx) => (
                        <span
                          key={tIdx}
                          className="text-[10px] font-mono px-2 py-0.5 rounded-lg bg-[var(--habino-canvas)] text-[var(--habino-ink-muted)] border border-[var(--habino-border)]"
                        >
                          {tech}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div className="pt-3 border-t border-[var(--habino-border)] flex items-center justify-between text-[11px] text-[var(--habino-ink-muted)]">
                    <span>مسئول: <strong className="text-[var(--habino-ink)]">{m.assigneeRole}</strong></span>
                    {getRiskBadge(m.riskLevel)}
                  </div>
                </div>
              ))}
          </div>
        </div>
      )}

      {/* TAB 1: TIMELINE & MILESTONES */}
      {activeTab === 'timeline' && (
        <div className="space-y-5">
          {/* PHASES CAROUSEL / OVERVIEW (V1.0 only) */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {V1_CORE_PHASES.map(phase => {
              const phaseMilestones = v1Milestones.filter(m => m.phaseId === phase.id);
              const completedCount = phaseMilestones.filter(m => m.status === 'completed').length;
              const isSelected = selectedPhase === phase.id;

              return (
                <div
                  key={phase.id}
                  onClick={() => setSelectedPhase(isSelected ? 'all' : phase.id)}
                  className={`p-4 rounded-2xl border transition-all cursor-pointer space-y-2 flex flex-col justify-between ${
                    isSelected
                      ? 'bg-[var(--habino-accent-soft)] border-[var(--habino-accent)] ring-1 ring-[var(--habino-accent)]/30 shadow-xs'
                      : 'bg-[var(--habino-surface)] border-[var(--habino-border)] hover:bg-[var(--habino-surface-secondary)]'
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-md bg-[var(--habino-canvas)] text-[var(--habino-ink)] border border-[var(--habino-border)]">
                        فاز {phase.number}
                      </span>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          phase.status === 'completed'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-[var(--habino-accent-soft)] text-[var(--habino-accent)]'
                        }`}
                      >
                        {phase.badge}
                      </span>
                    </div>

                    <h4 className="font-bold text-[var(--habino-ink)] text-xs leading-snug line-clamp-2">{phase.title}</h4>
                    <p className="text-[11px] text-[var(--habino-ink-muted)] line-clamp-2 leading-relaxed">{phase.tagline}</p>
                  </div>

                  <div className="pt-2 border-t border-[var(--habino-border)] flex items-center justify-between text-[10px] text-[var(--habino-ink-muted)] font-mono">
                    <span>{phase.targetTimeline}</span>
                    <span className="font-bold text-[var(--habino-ink)]">
                      {completedCount}/{phaseMilestones.length}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* FILTER TOOLBAR */}
          <div className="bg-white p-3 rounded-2xl border border-slate-200 shadow-xs flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs text-slate-500 font-bold flex items-center gap-1 shrink-0 ml-1">
                <Filter className="w-3.5 h-3.5 text-indigo-600" />
                <span>فیلتر وضعیت:</span>
              </span>
              {[
                { id: 'all', label: 'همه' },
                { id: 'completed', label: 'پیاده‌سازی‌شده' },
                { id: 'in_progress', label: 'اسپرینت جاری' },
                { id: 'planned', label: 'برنامه‌ریزی‌شده' },
                { id: 'under_review', label: 'در صف تصمیم‌گیری' }
              ].map(f => (
                <button
                  key={f.id}
                  onClick={() => setSelectedStatus(f.id)}
                  className={`text-xs px-3 py-1 rounded-xl transition-all cursor-pointer font-medium ${
                    selectedStatus === f.id
                      ? 'bg-indigo-600 text-white font-bold shadow-xs'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <span className="text-xs text-slate-500 font-medium">اولویت:</span>
              <select
                value={selectedPriority}
                onChange={e => setSelectedPriority(e.target.value)}
                className="text-xs bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1 text-slate-700"
              >
                <option value="all">همه اولویت‌ها</option>
                <option value="P0">فقط P0 بحرانی</option>
                <option value="P1">P1 اولویت بالا</option>
                <option value="P2">P2 عادی</option>
              </select>
            </div>
          </div>

          {/* MILESTONES LIST */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredMilestones.map(m => {
              const isEditing = editingMilestoneId === m.id;

              return (
                <div
                  key={m.id}
                  className={`bg-white rounded-3xl border transition-all p-5 space-y-4 shadow-sm relative flex flex-col justify-between ${
                    m.status === 'completed'
                      ? 'border-slate-200 hover:border-emerald-300'
                      : m.status === 'in_progress'
                      ? 'border-blue-300 ring-2 ring-blue-500/10'
                      : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className="space-y-3">
                    {/* Card Header */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-lg bg-slate-100 text-slate-700">
                          روز {m.day} • {m.targetQuarter}
                        </span>
                        {getPriorityBadge(m.priority)}
                      </div>
                      {getStatusBadge(m.status)}
                    </div>

                    {/* Title & Phase */}
                    <div className="space-y-0.5">
                      <span className="text-[10px] font-semibold text-indigo-600 block">{m.phaseTitle}</span>
                      <h3 className="font-bold text-slate-900 text-sm leading-snug">{m.title}</h3>
                    </div>

                    {/* Description */}
                    <p className="text-xs text-slate-600 leading-relaxed">{m.description}</p>

                    {/* KPI & Metric */}
                    <div className="bg-slate-50 p-2.5 rounded-2xl border border-slate-100 space-y-1">
                      <div className="flex items-center justify-between text-[10px]">
                        <span className="text-slate-500 font-bold flex items-center gap-1">
                          <TrendingUp className="w-3 h-3 text-indigo-600" />
                          <span>معیار پذیرش فنی (KPI):</span>
                        </span>
                        {m.adrRef && (
                          <span className="text-[10px] font-mono font-bold text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded">
                            {m.adrRef}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] font-medium text-slate-800 leading-snug">{m.kpiMetric}</p>
                    </div>

                    {/* Tech Stack Chips */}
                    <div className="flex items-center gap-1.5 flex-wrap pt-1">
                      {m.techStack.map((tech, tIdx) => (
                        <span
                          key={tIdx}
                          className="text-[10px] font-mono px-2 py-0.5 rounded-lg bg-slate-100 text-slate-700 border border-slate-200"
                        >
                          {tech}
                        </span>
                      ))}
                    </div>

                    {/* Rationale & Assignee */}
                    <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
                      <span>نقش مسئول: <strong className="text-slate-700">{m.assigneeRole}</strong></span>
                      {getRiskBadge(m.riskLevel)}
                    </div>
                  </div>

                  {/* Card Footer: Progress Slider & Status Selector */}
                  <div className="pt-3 border-t border-slate-100 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-400 text-[10px]">پیشرفت پیاده‌سازی:</span>
                      <span className="font-mono font-bold text-slate-700 text-[11px]">{m.progressPercent}%</span>
                    </div>

                    <input
                      type="range"
                      min="0"
                      max="100"
                      value={m.progressPercent}
                      onChange={e => handleUpdateProgressPercent(m.id, Number(e.target.value))}
                      className="w-full h-1.5 bg-slate-100 rounded-lg appearance-none cursor-pointer accent-indigo-600"
                    />

                    <div className="flex items-center justify-between gap-1 pt-1">
                      <span className="text-[10px] text-slate-400">تغییر وضعیت:</span>
                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => handleUpdateMilestoneStatus(m.id, 'completed')}
                          className={`text-[10px] px-2 py-0.5 rounded-lg transition-all cursor-pointer ${
                            m.status === 'completed'
                              ? 'bg-emerald-600 text-white font-bold'
                              : 'bg-slate-100 text-slate-600 hover:bg-emerald-50 hover:text-emerald-700'
                          }`}
                        >
                          تکمیل ۱۰۰٪
                        </button>
                        <button
                          onClick={() => handleUpdateMilestoneStatus(m.id, 'in_progress')}
                          className={`text-[10px] px-2 py-0.5 rounded-lg transition-all cursor-pointer ${
                            m.status === 'in_progress'
                              ? 'bg-blue-600 text-white font-bold'
                              : 'bg-slate-100 text-slate-600 hover:bg-blue-50 hover:text-blue-700'
                          }`}
                        >
                          در جریان
                        </button>
                        <button
                          onClick={() => handleUpdateMilestoneStatus(m.id, 'under_review')}
                          className={`text-[10px] px-2 py-0.5 rounded-lg transition-all cursor-pointer ${
                            m.status === 'under_review'
                              ? 'bg-purple-600 text-white font-bold'
                              : 'bg-slate-100 text-slate-600 hover:bg-purple-50 hover:text-purple-700'
                          }`}
                        >
                          بازبینی
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 2: ARCHITECTURE DECISION RECORDS (ADRs) */}
      {activeTab === 'adrs' && (
        <div className="space-y-4">
          <div className="bg-[var(--habino-surface)] p-4 rounded-2xl border border-[var(--habino-border)] flex items-start gap-3">
            <BookOpen className="w-5 h-5 text-[var(--habino-accent)] shrink-0 mt-0.5" />
            <div className="space-y-1 text-xs">
              <h4 className="font-bold text-[var(--habino-ink)]">
                تصمیمات معماری هسته حسابداری V1.0 (ADRs)
              </h4>
              <p className="text-[var(--habino-ink-muted)] leading-relaxed">
                ثبت رسمی تصمیمات فنی مرتبط با پایداری دفاتر دوبل، ایزولاسیون مستأجران، صف آفلاین و پشتیبانی بدون مراجعه حضوری در نسخه اول.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {v1Adrs.map(adr => (
              <div
                key={adr.id}
                className="bg-[var(--habino-surface)] rounded-2xl border border-[var(--habino-border)] shadow-xs p-5 space-y-4 transition-all"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-mono font-black px-2.5 py-1 rounded-xl bg-[var(--habino-accent)] text-[var(--habino-accent-contrast)]">
                      {adr.code}
                    </span>
                    <span className="text-xs font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-lg border border-emerald-200">
                      {adr.status === 'implemented' ? 'عملیاتی شده' : 'پذیرفته شده'}
                    </span>
                  </div>
                  <span className="text-[10px] text-[var(--habino-ink-muted)] font-mono">{adr.updatedAt}</span>
                </div>

                <h3 className="font-bold text-[var(--habino-ink)] text-sm leading-snug">{adr.title}</h3>

                {/* Context */}
                <div className="space-y-1">
                  <span className="text-[11px] font-bold text-[var(--habino-ink-muted)] block">بافت مسأله و چالش فنی (Context):</span>
                  <p className="text-xs text-[var(--habino-ink)] leading-relaxed bg-[var(--habino-canvas)] p-2.5 rounded-xl border border-[var(--habino-border)]">
                    {adr.context}
                  </p>
                </div>

                {/* Decision */}
                <div className="space-y-1">
                  <span className="text-[11px] font-bold text-[var(--habino-accent)] block">تصمیم فنی اتخاذ شده (Decision):</span>
                  <p className="text-xs text-[var(--habino-ink)] font-medium leading-relaxed bg-[var(--habino-accent-soft)] p-2.5 rounded-xl border border-[var(--habino-border)]">
                    {adr.decision}
                  </p>
                </div>

                {/* Consequences */}
                <div className="space-y-1">
                  <span className="text-[11px] font-bold text-emerald-700 block">پیامدها و دستاوردها (Consequences):</span>
                  <p className="text-xs text-[var(--habino-ink)] leading-relaxed bg-[var(--habino-canvas)] p-2.5 rounded-xl border border-[var(--habino-border)]">
                    {adr.consequences}
                  </p>
                </div>

                <div className="pt-2 border-t border-[var(--habino-border)] flex items-center justify-between text-[11px] text-[var(--habino-ink-muted)]">
                  <span>مالک فنی: <strong className="text-[var(--habino-ink)]">{adr.technicalOwner}</strong></span>
                  <span className="text-[var(--habino-accent)] font-medium flex items-center gap-1">
                    <Check className="w-3.5 h-3.5" />
                    <span>مورد تأیید شورای فنی</span>
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 3: RISK MATRIX & SPRINT READINESS */}
      {activeTab === 'risk_matrix' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {/* Risk Radar */}
            <div className="bg-[var(--habino-surface)] p-5 rounded-2xl border border-[var(--habino-border)] shadow-xs space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-[var(--habino-ink)] text-sm flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-500" />
                  <span>توزیع ریسک هسته حسابداری V1.0</span>
                </h3>
                <span className="text-xs font-mono text-[var(--habino-ink-muted)]">{v1Milestones.length} تسک V1.0</span>
              </div>

              <div className="space-y-3">
                <div>
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="text-rose-600 font-bold">ریسک بالا (نیازمند تست رگرسیون و ممیزی)</span>
                    <span className="font-mono font-bold text-rose-600">
                      {v1Milestones.filter(m => m.riskLevel === 'high').length} تسک
                    </span>
                  </div>
                  <div className="w-full bg-[var(--habino-surface-secondary)] h-2.5 rounded-full overflow-hidden">
                    <div
                      className="bg-rose-500 h-full rounded-full"
                      style={{
                        width: `${(v1Milestones.filter(m => m.riskLevel === 'high').length / Math.max(1, v1Milestones.length)) * 100}%`
                      }}
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="text-amber-600 font-bold">ریسک متوسط (همگام‌سازی ابری و پرداخت)</span>
                    <span className="font-mono font-bold text-amber-600">
                      {v1Milestones.filter(m => m.riskLevel === 'medium').length} تسک
                    </span>
                  </div>
                  <div className="w-full bg-[var(--habino-surface-secondary)] h-2.5 rounded-full overflow-hidden">
                    <div
                      className="bg-amber-500 h-full rounded-full"
                      style={{
                        width: `${(v1Milestones.filter(m => m.riskLevel === 'medium').length / Math.max(1, v1Milestones.length)) * 100}%`
                      }}
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="text-emerald-600 font-bold">ریسک پایین (الگوهای تثبیت‌شده و تست‌شده)</span>
                    <span className="font-mono font-bold text-emerald-600">
                      {v1Milestones.filter(m => m.riskLevel === 'low').length} تسک
                    </span>
                  </div>
                  <div className="w-full bg-[var(--habino-surface-secondary)] h-2.5 rounded-full overflow-hidden">
                    <div
                      className="bg-emerald-500 h-full rounded-full"
                      style={{
                        width: `${(v1Milestones.filter(m => m.riskLevel === 'low').length / Math.max(1, v1Milestones.length)) * 100}%`
                      }}
                    />
                  </div>
                </div>
              </div>

              <div className="bg-[var(--habino-canvas)] p-3 rounded-xl border border-[var(--habino-border)] text-xs text-[var(--habino-ink-muted)] leading-relaxed">
                تمرکز انحصاری نسخه V1.0 بر صحت ریاضی اسناد دوبل، ایزولاسیون RLS، پایداری فرم‌ها و تجربه کاربری بی‌نقص است؛ ماژول‌های توسعه‌ای آینده پس از تثبیت کامل V1.0 ارائه می‌شوند.
              </div>
            </div>

            {/* Sprint Readiness Checklist */}
            <div className="bg-[var(--habino-surface)] p-5 rounded-2xl border border-[var(--habino-border)] shadow-xs space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-[var(--habino-ink)] text-sm flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-600" />
                  <span>چک‌لیست آمادگی انتشار V1.0</span>
                </h3>
              </div>

              <div className="space-y-2.5 text-xs">
                <div className="flex items-center gap-2 p-2.5 bg-[var(--habino-canvas)] text-[var(--habino-ink)] rounded-xl border border-[var(--habino-border)]">
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
                  <span>ایزولاسیون کامل چندمستأجری با RLS روی جداول مالی و تنظیمات ابری پیاده‌سازی شد.</span>
                </div>
                <div className="flex items-center gap-2 p-2.5 bg-[var(--habino-canvas)] text-[var(--habino-ink)] rounded-xl border border-[var(--habino-border)]">
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
                  <span>تست‌های خودکار هسته دوبل، چک صیادی، اقساط و چاپ حرارتی/A4 فعال هستند.</span>
                </div>
                <div className="flex items-center gap-2 p-2.5 bg-[var(--habino-canvas)] text-[var(--habino-ink)] rounded-xl border border-[var(--habino-border)]">
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
                  <span>بازبینی ۳ نقش مجزا (سوپرادمین، پشتیبان فقط‌خواندنی، مستأجر مستقل) بدون نشت داده تایید شد.</span>
                </div>
                <div className="flex items-center gap-2 p-2.5 bg-[var(--habino-canvas)] text-[var(--habino-ink)] rounded-xl border border-[var(--habino-border)]">
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-[var(--habino-accent)]" />
                  <span>تست مرورگر واقعی Playwright بر روی فرم‌ها، چاپ بدون لایه سفید و تم روز/شب مستقر شد.</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB BAZAAR LAUNCH FAST-TRACK */}
      {activeTab === 'bazaar_launch' && (
        <BazaarLaunchFastTrackView
          milestones={v1Milestones}
          onMilestonesChange={setMilestones}
        />
      )}

      {/* TAB CLOSED-LOOP ENGINEERING HARNESS */}
      {activeTab === 'engineering_loop' && (
        <EngineeringLoopPanel
          context="roadmap"
          onRoadmapMilestonesUpdated={setMilestones}
        />
      )}

      {/* MODAL: ADD MILESTONE */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[var(--habino-surface)] w-full max-w-2xl rounded-2xl shadow-2xl border border-[var(--habino-border)] overflow-hidden flex flex-col max-h-[90vh]">
            <div className="p-5 border-b border-[var(--habino-border)] flex items-center justify-between bg-[var(--habino-canvas)]">
              <h3 className="font-bold text-[var(--habino-ink)] text-sm flex items-center gap-2">
                <Plus className="w-4 h-4 text-[var(--habino-accent)]" />
                <span>ثبت مایلستون فنی V1.0</span>
              </h3>
              <button
                type="button"
                onClick={() => setIsAddModalOpen(false)}
                className="text-[var(--habino-ink-muted)] hover:text-[var(--habino-ink)] text-lg leading-none cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleCreateMilestone} className="p-5 overflow-y-auto space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="font-bold text-[var(--habino-ink)] block mb-1">عنوان مایلستون یا تسک معماری *</label>
                  <input
                    type="text"
                    required
                    value={newTitle}
                    onChange={e => setNewTitle(e.target.value)}
                    placeholder="مثال: بهینه‌سازی سرعت چاپ فاکتور A4 و حرارتی"
                    className="w-full p-2.5 bg-[var(--habino-canvas)] border border-[var(--habino-border)] rounded-xl"
                  />
                </div>

                <div>
                  <label className="font-bold text-[var(--habino-ink)] block mb-1">فاز نقشه راه *</label>
                  <select
                    value={newPhaseId}
                    onChange={e => setNewPhaseId(e.target.value)}
                    className="w-full p-2.5 bg-[var(--habino-canvas)] border border-[var(--habino-border)] rounded-xl"
                  >
                    {ROADMAP_PHASES.map(p => (
                      <option key={p.id} value={p.id}>{p.title}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="font-bold text-[var(--habino-ink)] block mb-1">حوزه تخصصی (Category) *</label>
                  <select
                    value={newCategory}
                    onChange={e => setNewCategory(e.target.value as MilestoneCategory)}
                    className="w-full p-2.5 bg-[var(--habino-canvas)] border border-[var(--habino-border)] rounded-xl"
                  >
                    <option value="accounting_ledger">موتور دوبل و دفاتر حسابداری</option>
                    <option value="bazaar_market">آمادگی عرضه V1.0</option>
                    <option value="architecture">معماری و امنیت زیرساخت</option>
                    <option value="pwa_devops">زیرساخت PWA و آفلاین</option>
                  </select>
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">اولویت توسعه (Priority) *</label>
                  <select
                    value={newPriority}
                    onChange={e => setNewPriority(e.target.value as MilestonePriority)}
                    className="w-full p-2.5 bg-slate-50 border rounded-xl"
                  >
                    <option value="P0">P0 - مسدودکننده و بحرانی</option>
                    <option value="P1">P1 - اولویت بالا</option>
                    <option value="P2">P2 - بهینه‌سازی و عادی</option>
                  </select>
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">سطح ریسک معماری *</label>
                  <select
                    value={newRiskLevel}
                    onChange={e => setNewRiskLevel(e.target.value as 'low' | 'medium' | 'high')}
                    className="w-full p-2.5 bg-slate-50 border rounded-xl"
                  >
                    <option value="low">ریسک پایین (الگوهای مرسوم)</option>
                    <option value="medium">ریسک متوسط (نیازمند تست پرفورمنس)</option>
                    <option value="high">ریسک بالا (پروتکل‌های جدید کریپتوگرافی)</option>
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label className="font-bold text-slate-700 block mb-1">معیار پذیرش فنی (Acceptance KPI) *</label>
                  <input
                    type="text"
                    required
                    value={newKpi}
                    onChange={e => setNewKpi(e.target.value)}
                    placeholder="مثال: زمان پاسخ زیر ۸۰ میلی‌ثانیه و پوشش ۱۰۰٪ تست موازنه تراز"
                    className="w-full p-2.5 bg-slate-50 border rounded-xl"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="font-bold text-slate-700 block mb-1">شرح جزئیات فنی و مستندات</label>
                  <textarea
                    rows={3}
                    value={newDescription}
                    onChange={e => setNewDescription(e.target.value)}
                    placeholder="شرح جزئیات پیاده‌سازی و نیازمندی‌های اینترفیس..."
                    className="w-full p-2.5 bg-slate-50 border rounded-xl"
                  />
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">تکنولوژی‌ها (کاما جدا کنید)</label>
                  <input
                    type="text"
                    value={newTechStack}
                    onChange={e => setNewTechStack(e.target.value)}
                    className="w-full p-2.5 bg-slate-50 border rounded-xl font-mono"
                  />
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">نقش مسئول در تیم</label>
                  <input
                    type="text"
                    value={newAssignee}
                    onChange={e => setNewAssignee(e.target.value)}
                    className="w-full p-2.5 bg-slate-50 border rounded-xl"
                  />
                </div>
              </div>

              <div className="pt-4 border-t border-slate-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold cursor-pointer shadow-sm"
                >
                  ثبت در تابلوی رودمپ
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: ADD ADR */}
      {isNewAdrModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-2xl rounded-3xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[90vh]">
            <div className="p-5 border-b border-slate-100 flex items-center justify-between bg-slate-50">
              <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                <FileCode2 className="w-4 h-4 text-indigo-600" />
                <span>ثبت سند رسمی تصمیم معماری (New Architecture Decision Record)</span>
              </h3>
              <button
                onClick={() => setIsNewAdrModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 text-lg leading-none cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleCreateADR} className="p-5 overflow-y-auto space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">کد سند (ADR Code) *</label>
                  <input
                    type="text"
                    required
                    value={newAdrCode}
                    onChange={e => setNewAdrCode(e.target.value)}
                    className="w-full p-2.5 bg-slate-50 border rounded-xl font-mono"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="font-bold text-slate-700 block mb-1">عنوان تصمیم معماری *</label>
                  <input
                    type="text"
                    required
                    value={newAdrTitle}
                    onChange={e => setNewAdrTitle(e.target.value)}
                    placeholder="مثال: پیاده‌سازی همگام‌سازی توزیع‌شده با CRDT"
                    className="w-full p-2.5 bg-slate-50 border rounded-xl"
                  />
                </div>

                <div className="sm:col-span-3">
                  <label className="font-bold text-slate-700 block mb-1">بافت مسأله و چالش فنی (Context) *</label>
                  <textarea
                    rows={2}
                    required
                    value={newAdrContext}
                    onChange={e => setNewAdrContext(e.target.value)}
                    placeholder="توضیح دهید چه مسأله‌ای وجود داشت و چرا نیازمند اتخاذ این تصمیم فنی بودیم..."
                    className="w-full p-2.5 bg-slate-50 border rounded-xl"
                  />
                </div>

                <div className="sm:col-span-3">
                  <label className="font-bold text-slate-700 block mb-1">تصمیم فنی نهایی (Decision) *</label>
                  <textarea
                    rows={2}
                    required
                    value={newAdrDecision}
                    onChange={e => setNewAdrDecision(e.target.value)}
                    placeholder="رویکرد برگزیده، کتابخانه‌ها، پروتکل و پشته فنی منتخب..."
                    className="w-full p-2.5 bg-slate-50 border rounded-xl"
                  />
                </div>

                <div className="sm:col-span-3">
                  <label className="font-bold text-slate-700 block mb-1">پیامدها و مصالحه‌ها (Consequences & Trade-offs) *</label>
                  <textarea
                    rows={2}
                    required
                    value={newAdrConsequences}
                    onChange={e => setNewAdrConsequences(e.target.value)}
                    placeholder="مزایا، بهبود کارایی و نقاط ضعفی که با این تصمیم پذیرفته شد..."
                    className="w-full p-2.5 bg-slate-50 border rounded-xl"
                  />
                </div>

                <div className="sm:col-span-3">
                  <label className="font-bold text-slate-700 block mb-1">مالک فنی یا شورا (Technical Owner)</label>
                  <input
                    type="text"
                    value={newAdrOwner}
                    onChange={e => setNewAdrOwner(e.target.value)}
                    className="w-full p-2.5 bg-slate-50 border rounded-xl"
                  />
                </div>
              </div>

              <div className="pt-4 border-t border-slate-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsNewAdrModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold cursor-pointer shadow-sm"
                >
                  ثبت سند ADR
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={showResetDefaultsConfirm}
        title="بازنشانی نقشه راه مهندسی"
        message="آیا از بازنشانی مایلستون‌ها و تصمیمات معماری به تنظیمات اولیه کارخانه اطمینان دارید؟"
        tone="danger"
        confirmText="بله، بازنشانی شود"
        onConfirm={executeResetToDefaults}
        onCancel={() => setShowResetDefaultsConfirm(false)}
      />
    </div>
  );
};
