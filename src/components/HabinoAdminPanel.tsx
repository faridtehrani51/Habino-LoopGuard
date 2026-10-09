import React, { useState, useMemo } from 'react';
import { useAccounting } from '../lib/store';
import {
  ROLE_DETAILS_FA,
  PLAN_LIMITS,
  HABINO_ADDONS
} from '../lib/authEngine';
import {
  generateSerialKey,
  generateAddonSerialKey,
  getRemainingDays
} from '../lib/licenseEngine';
import { Tenant, UserRole, LicenseTier, SubscriptionPlanType } from '../types';
import { formatCurrency, toPersianDigits } from '../lib/currencyUtils';
import {
  ShieldAlert,
  ShieldCheck,
  Headphones,
  Crown,
  Search,
  Filter,
  Users,
  Building2,
  Key,
  Clock,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Phone,
  Mail,
  Copy,
  Check,
  FileText,
  CreditCard,
  Layers,
  Wrench,
  Download,
  Upload,
  ArrowRightLeft,
  Eye,
  Bot,
  Zap,
  Activity,
  Database,
  Calculator,
  MessageSquare,
  Lock,
  Unlock,
  Radio,
  Send,
  Terminal,
  HeartPulse,
  Sliders,
  ChevronRight,
  ExternalLink
} from 'lucide-react';

interface SupportNote {
  id: string;
  tenantId: string;
  author: string;
  timestamp: string;
  category: 'license' | 'accounting_fix' | 'onboarding' | 'bug_report';
  content: string;
}

export const HabinoAdminPanel: React.FC = () => {
  const {
    currentUser,
    activeTenant,
    availableTenants,
    tenantUsers,
    invoices,
    clients,
    checks,
    transactions,
    inventory,
    accountingEntries,
    license,
    switchTenant,
    loginAsPredefined,
    activateLicense,
    upgradeTenantSubscription,
    activateAddon,
    hasAddon,
    repairAndSelfHealSystem,
    reconcileLedgerAndOpeningBalances,
    triggerManualBackup,
    syncFromSupabase,
    pushToSupabase,
    isOnline
  } = useAccounting();

  // Active Admin Sub-tab
  const [activeTab, setActiveTab] = useState<'tenants' | 'rescue' | 'license' | 'outbox_telemetry' | 'notes'>('tenants');

  // Search & Filters for Tenants
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [planFilter, setPlanFilter] = useState<string>('all');
  const [selectedTenantId, setSelectedTenantId] = useState<string>(activeTenant?.id || 'tenant-main');

  // Selected Tenant Object
  const selectedTenant = useMemo(() => {
    return availableTenants.find(t => t.id === selectedTenantId) || activeTenant;
  }, [availableTenants, selectedTenantId, activeTenant]);

  // Support Pin Gate
  const [supportPin, setSupportPin] = useState<string>('');
  const [isPinUnlocked, setIsPinUnlocked] = useState<boolean>(() => {
    return currentUser?.role === 'super_admin' || currentUser?.role === 'hubino_support';
  });

  // Action status messages
  const [actionFeedback, setActionFeedback] = useState<{ type: 'success' | 'error' | 'info'; message: string } | null>(null);
  const [isProcessing, setIsProcessing] = useState<boolean>(false);

  // License Generator State
  const [genTier, setGenTier] = useState<LicenseTier>('pro');
  const [genDuration, setGenDuration] = useState<number>(365);
  const [generatedSerial, setGeneratedSerial] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<boolean>(false);

  // Addon Provisioning State
  const [selectedAddonId, setSelectedAddonId] = useState<string>('addon_synapse');
  const [generatedAddonSerial, setGeneratedAddonSerial] = useState<string | null>(null);
  const [copiedAddonKey, setCopiedAddonKey] = useState<boolean>(false);

  // Support Notes / Call Logs (stored in localStorage for persistence)
  const [supportNotes, setSupportNotes] = useState<SupportNote[]>(() => {
    try {
      const saved = localStorage.getItem('habino_support_call_notes');
      return saved ? JSON.parse(saved) : [
        {
          id: 'sn-01',
          tenantId: 'tenant-main',
          author: 'تیم پشتیبانی هابینو',
          timestamp: '۱۴۰۳/۰۷/۱۵ ۱۰:۴۵',
          category: 'onboarding',
          content: 'پیکربندی اولیه سیستم برای مهندس تهرانی با سطح سازمانی و تراز ۱۰۰٪ دفتر کل.'
        },
        {
          id: 'sn-02',
          tenantId: 'tenant-alborz',
          author: 'پشتیبان فنی هابینو',
          timestamp: '۱۴۰۳/۰۷/۱۶ ۱۴:۲۰',
          category: 'license',
          content: 'تمدید دوره ۳۰ روزه به درخواست مشتری جهت اتصال دستگاه پوز بانکی PC-POS.'
        }
      ];
    } catch {
      return [];
    }
  });

  const [newNoteContent, setNewNoteContent] = useState<string>('');
  const [newNoteCategory, setNewNoteCategory] = useState<SupportNote['category']>('onboarding');

  // Instant Ledger Audit for Selected Tenant
  const ledgerAudit = useMemo(() => {
    const tenantEntries = accountingEntries.filter(e => !e.tenantId || e.tenantId === selectedTenantId);
    let totalDebit = 0;
    let totalCredit = 0;
    tenantEntries.forEach(entry => {
      totalDebit += entry.debit || 0;
      totalCredit += entry.credit || 0;
    });
    const discrepancy = Math.abs(totalDebit - totalCredit);
    return {
      totalEntries: tenantEntries.length,
      totalDebit,
      totalCredit,
      discrepancy,
      isBalanced: discrepancy === 0
    };
  }, [accountingEntries, selectedTenantId]);

  // Filtered tenants list
  const filteredTenants = useMemo(() => {
    return availableTenants.filter(t => {
      const matchesSearch =
        t.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
        t.id.toLowerCase().includes(searchTerm.toLowerCase()) ||
        (t.ownerPhone && t.ownerPhone.includes(searchTerm)) ||
        (t.ownerName && t.ownerName.toLowerCase().includes(searchTerm.toLowerCase()));
      const matchesPlan = planFilter === 'all' || t.subscription?.plan === planFilter;
      return matchesSearch && matchesPlan;
    });
  }, [availableTenants, searchTerm, planFilter]);

  // Tenant specific notes
  const currentTenantNotes = useMemo(() => {
    return supportNotes.filter(n => n.tenantId === selectedTenantId);
  }, [supportNotes, selectedTenantId]);

  // Handle Switch to Tenant in Impersonation Mode
  const handleImpersonateTenant = async (tenantId: string) => {
    setIsProcessing(true);
    setActionFeedback({ type: 'info', message: `در حال فعال‌سازی حالت ممیزی و انتقال به مستأجر ${tenantId}...` });
    try {
      await switchTenant(tenantId);
      setSelectedTenantId(tenantId);
      setActionFeedback({
        type: 'success',
        message: `حالت ممیزی فعال شد: اکنون در حال مشاهده حساب مستأجر «${selectedTenant?.name}» هستید.`
      });
    } catch (err: any) {
      setActionFeedback({ type: 'error', message: err.message || 'خطا در تعویض مستأجر' });
    } finally {
      setIsProcessing(false);
    }
  };

  // Handle Extend Trial
  const handleExtendTrial = async (days: number) => {
    setIsProcessing(true);
    try {
      const currentDays = selectedTenant?.subscription?.trialDaysRemaining || 0;
      const newDays = currentDays + days;
      if (selectedTenant && selectedTenant.subscription) {
        selectedTenant.subscription.trialDaysRemaining = newDays;
        selectedTenant.subscription.isSuspended = false;
        selectedTenant.subscription.status = 'trial';
      }
      setActionFeedback({
        type: 'success',
        message: `دوره آزمایشی مستأجر «${selectedTenant.name}» با موفقیت ${toPersianDigits(days)} روز تمدید شد (مجموع: ${toPersianDigits(newDays)} روز).`
      });
    } catch (err: any) {
      setActionFeedback({ type: 'error', message: err.message || 'خطا در تمدید مهلت تست' });
    } finally {
      setIsProcessing(false);
    }
  };

  // Handle Instant Plan Upgrade
  const handleUpgradePlan = async (plan: SubscriptionPlanType) => {
    setIsProcessing(true);
    try {
      const res = await upgradeTenantSubscription(plan);
      setActionFeedback({
        type: res.success ? 'success' : 'error',
        message: res.message
      });
    } catch (err: any) {
      setActionFeedback({ type: 'error', message: err.message || 'خطا در ارتقای پلن' });
    } finally {
      setIsProcessing(false);
    }
  };

  // Handle Emergency Backup Export for customer
  const handleExportEmergencyBackup = () => {
    try {
      const snapshot = triggerManualBackup();
      const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(snapshot, null, 2));
      const downloadAnchor = document.createElement('a');
      downloadAnchor.setAttribute('href', dataStr);
      downloadAnchor.setAttribute('download', `Habino-Support-EmergencyBackup-${selectedTenantId}-${Date.now()}.json`);
      document.body.appendChild(downloadAnchor);
      downloadAnchor.click();
      downloadAnchor.remove();
      setActionFeedback({
        type: 'success',
        message: `فایل بکاپ اضطراری مستأجر با موفقیت تولید و دانلود شد. می‌توانید این فایل را برای مشتری ایمیل یا واتساپ کنید.`
      });
    } catch (err: any) {
      setActionFeedback({ type: 'error', message: 'خطا در صدور فایل پشتیبان: ' + err.message });
    }
  };

  // Handle One-click self-healing repair
  const handleRunSystemRepair = async () => {
    setIsProcessing(true);
    setActionFeedback({ type: 'info', message: 'در حال اجرای ممیزی هسته، رفع رکوردهای یتیم و تراز دفاتر...' });
    try {
      const res = await repairAndSelfHealSystem();
      reconcileLedgerAndOpeningBalances();
      setActionFeedback({
        type: res.success ? 'success' : 'error',
        message: `نتیجه ممیزی و اصلاح: ${res.message} | رکوردهای یتیم اصلاح‌شده: ${toPersianDigits(res.repairedOrphans)} | طرف‌حساب‌های تراز شده: ${toPersianDigits(res.repairedClients)}`
      });
    } catch (err: any) {
      setActionFeedback({ type: 'error', message: err.message || 'خطا در اجرای ترمیم سیستم' });
    } finally {
      setIsProcessing(false);
    }
  };

  // Handle Generate License Key
  const handleGenerateLicense = (e: React.FormEvent) => {
    e.preventDefault();
    const res = generateSerialKey(genTier, genDuration, selectedTenant?.name || 'مشتری هابینو');
    setGeneratedSerial(res.serialKey);
    setCopiedKey(false);
  };

  // Handle Generate Addon Serial
  const handleGenerateAddonKey = (e: React.FormEvent) => {
    e.preventDefault();
    const key = generateAddonSerialKey(selectedAddonId, selectedTenantId);
    setGeneratedAddonSerial(key);
    setCopiedAddonKey(false);
  };

  // Direct Apply Addon to Tenant
  const handleApplyAddonToTenant = async () => {
    if (!generatedAddonSerial) return;
    setIsProcessing(true);
    try {
      const res = await activateAddon(selectedAddonId, generatedAddonSerial);
      setActionFeedback({
        type: res.success ? 'success' : 'error',
        message: `نتیجه فعال‌سازی افزونه: ${res.message}`
      });
    } catch (err: any) {
      setActionFeedback({ type: 'error', message: err.message || 'خطا در فعال‌سازی افزونه' });
    } finally {
      setIsProcessing(false);
    }
  };

  // Save Support Call Note
  const handleAddSupportNote = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newNoteContent.trim()) return;
    const newNote: SupportNote = {
      id: `sn-${Date.now()}`,
      tenantId: selectedTenantId,
      author: currentUser?.fullName || 'کارشناس پشتیبانی',
      timestamp: new Date().toLocaleDateString('fa-IR') + ' ' + new Date().toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' }),
      category: newNoteCategory,
      content: newNoteContent.trim()
    };
    const updated = [newNote, ...supportNotes];
    setSupportNotes(updated);
    localStorage.setItem('habino_support_call_notes', JSON.stringify(updated));
    setNewNoteContent('');
    setActionFeedback({ type: 'success', message: 'یادداشت تماس پشتیبانی با موفقیت ثبت شد.' });
  };

  // Copy text helper
  const copyToClipboard = (text: string, type: 'key' | 'addon') => {
    navigator.clipboard.writeText(text);
    if (type === 'key') {
      setCopiedKey(true);
      setTimeout(() => setCopiedKey(false), 2500);
    } else {
      setCopiedAddonKey(true);
      setTimeout(() => setCopiedAddonKey(false), 2500);
    }
  };

  return (
    <div className="w-full max-w-7xl mx-auto p-4 sm:p-6 lg:p-8 font-sans space-y-6" dir="rtl">
      {/* Top Banner & Security Header */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 border border-indigo-500/30 rounded-3xl p-6 sm:p-8 text-white shadow-2xl relative overflow-hidden">
        <div className="absolute top-0 left-0 w-96 h-96 bg-blue-500/10 rounded-full blur-3xl pointer-events-none" />
        <div className="relative z-10 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div className="flex items-center gap-4">
            <div className="w-16 h-16 rounded-2xl bg-gradient-to-tr from-blue-600 to-indigo-500 flex items-center justify-center text-white shadow-lg border border-blue-400/40 shrink-0">
              <Headphones className="w-8 h-8 text-white animate-pulse" />
            </div>
            <div>
              <div className="flex items-center gap-2.5">
                <h1 className="text-xl sm:text-2xl font-black tracking-tight">کنسول مدیریت و پشتیبانی پیشرفته هابینو</h1>
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-500/20 text-amber-300 border border-amber-400/30 flex items-center gap-1">
                  <Crown className="w-3 h-3" />
                  دسترسی راهبردی
                </span>
              </div>
              <p className="text-xs sm:text-sm text-slate-300 mt-1">
                ابزارهای جامع بازرسی، رفع مشکل، تمدید مهلت تست، صدور سریال و ممیزی مالی برای بهترین سرویس‌دهی به مشتریان
              </p>
            </div>
          </div>

          {/* Quick Operator Switch */}
          <div className="flex flex-wrap items-center gap-2 bg-slate-800/80 p-2 rounded-2xl border border-slate-700/80">
            <button
              type="button"
              onClick={() => loginAsPredefined('super_admin')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                currentUser?.role === 'super_admin'
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-slate-300 hover:text-white hover:bg-slate-700/60'
              }`}
            >
              <Crown className="w-3.5 h-3.5 text-amber-400" />
              <span>مهندس فرید تهرانی (سوپرادمین)</span>
            </button>
            <button
              type="button"
              onClick={() => loginAsPredefined('hubino_support')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                currentUser?.role === 'hubino_support'
                  ? 'bg-teal-600 text-white shadow-sm'
                  : 'text-slate-300 hover:text-white hover:bg-slate-700/60'
              }`}
            >
              <Headphones className="w-3.5 h-3.5 text-teal-300" />
              <span>پشتیبان فنی هابینو</span>
            </button>
          </div>
        </div>

        {/* Selected Tenant Quick Context Pill */}
        <div className="mt-6 pt-4 border-t border-slate-800 flex flex-wrap items-center justify-between gap-4 text-xs">
          <div className="flex items-center gap-2">
            <span className="text-slate-400">مستأجر تحت ممیزی فعلی:</span>
            <span className="font-bold text-white bg-slate-800 px-3 py-1 rounded-lg border border-slate-700 flex items-center gap-1.5">
              <Building2 className="w-3.5 h-3.5 text-blue-400" />
              {selectedTenant?.name} ({selectedTenant?.id})
            </span>
            <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-blue-900/60 text-blue-200 border border-blue-700">
              پلن: {selectedTenant?.subscription?.planNameFa || 'پایه'}
            </span>
          </div>

          <div className="flex items-center gap-3 font-mono text-[11px]">
            <span className="text-slate-400">وضعیت تراز دفاتر:</span>
            <span className={`px-2 py-0.5 rounded font-bold ${ledgerAudit.isBalanced ? 'bg-emerald-900/60 text-emerald-300 border border-emerald-700' : 'bg-rose-900/60 text-rose-300 border border-rose-700'}`}>
              {ledgerAudit.isBalanced ? 'کاملاً تراز (۰ ریال اختلاف) ✓' : `اختلاف: ${formatCurrency(ledgerAudit.discrepancy, 'IRT')}`}
            </span>
          </div>
        </div>
      </div>

      {/* Action Feedback Banner */}
      {actionFeedback && (
        <div className={`p-4 rounded-2xl border flex items-center justify-between gap-3 text-xs sm:text-sm animate-fadeIn ${
          actionFeedback.type === 'success'
            ? 'bg-emerald-50 text-emerald-900 border-emerald-300'
            : actionFeedback.type === 'error'
            ? 'bg-rose-50 text-rose-900 border-rose-300'
            : 'bg-blue-50 text-blue-900 border-blue-300'
        }`}>
          <div className="flex items-center gap-2">
            {actionFeedback.type === 'success' && <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />}
            {actionFeedback.type === 'error' && <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0" />}
            {actionFeedback.type === 'info' && <RefreshCw className="w-5 h-5 text-blue-600 shrink-0 animate-spin" />}
            <span>{actionFeedback.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionFeedback(null)}
            className="text-slate-500 hover:text-slate-700 text-xs underline cursor-pointer"
          >
            بستن
          </button>
        </div>
      )}

      {/* Sub Navigation Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        <button
          type="button"
          onClick={() => setActiveTab('tenants')}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-2xl text-xs sm:text-sm font-bold transition-all cursor-pointer ${
            activeTab === 'tenants'
              ? 'bg-blue-600 text-white shadow-md'
              : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
          }`}
        >
          <Building2 className="w-4 h-4" />
          <span>میزکار و دایرکتوری مستأجران ({availableTenants.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('rescue')}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-2xl text-xs sm:text-sm font-bold transition-all cursor-pointer ${
            activeTab === 'rescue'
              ? 'bg-blue-600 text-white shadow-md'
              : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
          }`}
        >
          <HeartPulse className="w-4 h-4 text-rose-500" />
          <span>امداد مالی و عیب‌یابی فوری مستأجر</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('license')}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-2xl text-xs sm:text-sm font-bold transition-all cursor-pointer ${
            activeTab === 'license'
              ? 'bg-blue-600 text-white shadow-md'
              : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
          }`}
        >
          <Key className="w-4 h-4 text-amber-500" />
          <span>تولید لایسنس و فعال‌سازی افزونه‌ها</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('outbox_telemetry')}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-2xl text-xs sm:text-sm font-bold transition-all cursor-pointer ${
            activeTab === 'outbox_telemetry'
              ? 'bg-blue-600 text-white shadow-md'
              : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
          }`}
        >
          <Activity className="w-4 h-4 text-emerald-500" />
          <span>صف آفلاین و تله‌متری سرور</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('notes')}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-2xl text-xs sm:text-sm font-bold transition-all cursor-pointer ${
            activeTab === 'notes'
              ? 'bg-blue-600 text-white shadow-md'
              : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
          }`}
        >
          <MessageSquare className="w-4 h-4 text-indigo-500" />
          <span>ثبت وقایع و یادداشت‌های تماس ({supportNotes.length})</span>
        </button>
      </div>

      {/* TAB 1: Tenants Workdesk & Directory */}
      {activeTab === 'tenants' && (
        <div className="space-y-6">
          {/* Search & Filter Bar */}
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute right-3 top-3.5" />
              <input
                type="text"
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
                placeholder="جستجو بر اساس نام کسب‌وکار، شناسه، نام مدیر، شماره تماس..."
                className="w-full pr-9 pl-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm focus:outline-hidden focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div className="flex items-center gap-2">
              <Filter className="w-4 h-4 text-slate-400" />
              <select
                value={planFilter}
                onChange={e => setPlanFilter(e.target.value)}
                className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium"
              >
                <option value="all">همه پلن‌ها</option>
                <option value="starter">پایه (Starter)</option>
                <option value="professional">حرفه‌ای (Pro)</option>
                <option value="enterprise">سازمانی (Enterprise)</option>
              </select>
            </div>
          </div>

          {/* Tenants Cards Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredTenants.map(t => {
              const isSelected = t.id === selectedTenantId;
              const isCurrentActive = t.id === activeTenant.id;
              const sub = t.subscription;
              const isTrial = sub?.status === 'trial';
              const remainingTrial = sub?.trialDaysRemaining ?? 30;

              return (
                <div
                  key={t.id}
                  onClick={() => setSelectedTenantId(t.id)}
                  className={`bg-white rounded-3xl p-5 border-2 transition-all cursor-pointer relative flex flex-col justify-between ${
                    isSelected
                      ? 'border-blue-600 shadow-lg ring-2 ring-blue-500/20'
                      : 'border-slate-200 hover:border-slate-300 shadow-xs'
                  }`}
                >
                  {isCurrentActive && (
                    <span className="absolute top-3 left-3 bg-emerald-100 text-emerald-800 border border-emerald-300 text-[10px] font-bold px-2 py-0.5 rounded-full flex items-center gap-1">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-ping" />
                      مستأجر فعال مرورگر
                    </span>
                  )}

                  <div>
                    <div className="flex items-center gap-3 mb-3">
                      <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-200 flex items-center justify-center text-blue-700 font-black text-sm shrink-0">
                        {t.name[0]}
                      </div>
                      <div className="min-w-0 flex-1">
                        <h3 className="font-bold text-slate-900 text-sm truncate">{t.name}</h3>
                        <p className="text-[11px] text-slate-500 font-mono truncate">{t.id}</p>
                      </div>
                    </div>

                    <div className="space-y-1.5 text-xs text-slate-600 bg-slate-50 p-3 rounded-2xl mb-4">
                      <div className="flex items-center justify-between">
                        <span className="text-slate-400">مالک:</span>
                        <span className="font-semibold text-slate-800">{t.ownerName || 'ثبت‌نشده'}</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-slate-400">شماره تماس:</span>
                        <span className="font-mono text-slate-800">{t.ownerPhone || '—'}</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-slate-400">پلن و اشتراک:</span>
                        <span className="font-bold text-indigo-700">{sub?.planNameFa || 'پایه'}</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-slate-400">وضعیت لایسنس:</span>
                        <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                          sub?.isSuspended
                            ? 'bg-rose-100 text-rose-800'
                            : isTrial
                            ? 'bg-amber-100 text-amber-900'
                            : 'bg-emerald-100 text-emerald-800'
                        }`}>
                          {sub?.isSuspended ? 'معلق / قفل' : isTrial ? `${toPersianDigits(remainingTrial)} روز تست` : 'لایسنس فعال'}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 pt-3 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleImpersonateTenant(t.id);
                      }}
                      className="flex-1 px-3 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 shadow-xs cursor-pointer"
                      title="ورود به حساب مشتری در حالت فقط‌خواندنی برای راهنمایی تلفنی"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>مشاهده در نقش کاربر</span>
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedTenantId(t.id);
                        setActiveTab('rescue');
                      }}
                      className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-all flex items-center gap-1 cursor-pointer"
                      title="ابزارهای امداد مالی و تراز"
                    >
                      <HeartPulse className="w-3.5 h-3.5 text-rose-600" />
                      <span>امداد</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 2: Financial Rescue & Instant Health Tools */}
      {activeTab === 'rescue' && (
        <div className="space-y-6">
          {/* Header Info */}
          <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-xs flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <HeartPulse className="w-6 h-6 text-rose-600" />
                <h2 className="text-base sm:text-lg font-black text-slate-900">
                  جعبه‌ابزار امداد مالی و عیب‌یابی مستأجر: {selectedTenant?.name}
                </h2>
              </div>
              <p className="text-xs text-slate-500 mt-1">
                ابزارهای رفع ناترازی، تمدید مهلت تست، استخراج پشتیبان اضطراری و ممیزی عمیق دفاتر برای پاسخگویی به تماس کاربر
              </p>
            </div>

            {/* Quick Impersonation Button */}
            {selectedTenantId !== activeTenant.id && (
              <button
                type="button"
                onClick={() => handleImpersonateTenant(selectedTenantId)}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-xs cursor-pointer"
              >
                <Eye className="w-4 h-4" />
                <span>سوئیچ به این مستأجر در برنامه</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Column 1: Financial Balance & Zero Discrepancy Checker */}
            <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-xs space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Calculator className="w-4 h-4 text-blue-600" />
                  ممیزی تراز دفاتر دوبل مستأجر
                </h3>
                <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${ledgerAudit.isBalanced ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}`}>
                  {ledgerAudit.isBalanced ? 'تراز ۱۰۰٪' : 'دارای ناترازی'}
                </span>
              </div>

              <div className="bg-slate-50 p-4 rounded-2xl space-y-2 text-xs font-mono">
                <div className="flex justify-between text-slate-600">
                  <span>تعداد اسناد دوبل:</span>
                  <span className="font-bold text-slate-900">{toPersianDigits(ledgerAudit.totalEntries)} سند</span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>گردش کل بدهکار:</span>
                  <span className="font-bold text-blue-800">{formatCurrency(ledgerAudit.totalDebit, 'IRT')}</span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>گردش کل بستانکار:</span>
                  <span className="font-bold text-blue-800">{formatCurrency(ledgerAudit.totalCredit, 'IRT')}</span>
                </div>
                <div className="pt-2 border-t border-slate-200 flex justify-between font-bold">
                  <span className="text-slate-700">انحراف ریالی:</span>
                  <span className={ledgerAudit.discrepancy === 0 ? 'text-emerald-700' : 'text-rose-600'}>
                    {formatCurrency(ledgerAudit.discrepancy, 'IRT')}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={handleRunSystemRepair}
                disabled={isProcessing}
                className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition-all shadow-xs flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <Sparkles className="w-4 h-4" />
                <span>اجرای خودکار ترمیم تراز و اسناد یتیم</span>
              </button>
            </div>

            {/* Column 2: Extend Trial & Quick Subscription Unlock */}
            <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-xs space-y-4">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Clock className="w-4 h-4 text-amber-500" />
                تمدید مهلت دوره آزمایشی و رفع تعلیق
              </h3>

              <p className="text-xs text-slate-500 leading-relaxed">
                اگر مشتری در حین کار با پیام انقضای دوره ۳۰ روزه یا تعلیق مواجه شده، کارشناس پشتیبانی می‌تواند بلافاصله مهلت او را تمدید کند:
              </p>

              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => handleExtendTrial(7)}
                  disabled={isProcessing}
                  className="py-2.5 bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-900 rounded-xl text-xs font-bold transition-all flex flex-col items-center gap-1 cursor-pointer"
                >
                  <span>+۷ روز</span>
                  <span className="text-[10px] text-amber-700 font-normal">تمدید فوری</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleExtendTrial(14)}
                  disabled={isProcessing}
                  className="py-2.5 bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-900 rounded-xl text-xs font-bold transition-all flex flex-col items-center gap-1 cursor-pointer"
                >
                  <span>+۱۴ روز</span>
                  <span className="text-[10px] text-amber-700 font-normal">مهلت ارزیابی</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleExtendTrial(30)}
                  disabled={isProcessing}
                  className="py-2.5 bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 text-emerald-900 rounded-xl text-xs font-bold transition-all flex flex-col items-center gap-1 cursor-pointer"
                >
                  <span>+۳۰ روز</span>
                  <span className="text-[10px] text-emerald-700 font-normal">دوره کامل</span>
                </button>
              </div>

              <div className="pt-3 border-t border-slate-100">
                <span className="block text-xs font-semibold text-slate-700 mb-2">ارتقای آنی پلن مشتری:</span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => handleUpgradePlan('professional')}
                    className="flex-1 py-2 bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-200 rounded-xl text-[11px] font-bold cursor-pointer"
                  >
                    ارتقا به سطح ۲ (حرفه‌ای)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleUpgradePlan('enterprise')}
                    className="flex-1 py-2 bg-purple-50 hover:bg-purple-100 text-purple-800 border border-purple-200 rounded-xl text-[11px] font-bold cursor-pointer"
                  >
                    ارتقا به سطح ۳ (سازمانی)
                  </button>
                </div>
              </div>
            </div>

            {/* Column 3: Emergency Backup & Data Rescue */}
            <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-xs space-y-4">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Download className="w-4 h-4 text-indigo-600" />
                استخراج نسخه پشتیبان اضطراری (Rescue)
              </h3>

              <p className="text-xs text-slate-500 leading-relaxed">
                در صورت سرقت، خرابی گوشی یا مفقودی مرورگر کاربر، پشتیبان می‌تواند فایل JSON ساختاریافته کامل مستأجر را دانلود و برای کاربر ارسال نماید:
              </p>

              <button
                type="button"
                onClick={handleExportEmergencyBackup}
                className="w-full py-3 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-2 shadow-xs cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>دانلود فوری فایل پشتیبان JSON</span>
              </button>

              <div className="bg-slate-50 p-3 rounded-2xl text-[11px] text-slate-600 space-y-1">
                <div className="flex justify-between">
                  <span>تعداد فاکتورها:</span>
                  <span className="font-bold">{toPersianDigits(invoices.length)} فقره</span>
                </div>
                <div className="flex justify-between">
                  <span>تعداد طرف‌های حساب:</span>
                  <span className="font-bold">{toPersianDigits(clients.length)} مخاطب</span>
                </div>
                <div className="flex justify-between">
                  <span>اقلام کالا و خدمات:</span>
                  <span className="font-bold">{toPersianDigits(inventory.length)} قلم</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: License & Add-on Control Plane */}
      {activeTab === 'license' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Box 1: Core License Serial Generator */}
          <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-xs space-y-5">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600">
                <Key className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-bold text-slate-900 text-sm">تولیدکننده کلید لایسنس هابینو</h3>
                <p className="text-xs text-slate-400">فرمت استاندارد HAB-[TIER]-[TENANT]-[DURATION]-[CHECKSUM]</p>
              </div>
            </div>

            <form onSubmit={handleGenerateLicense} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">سطح اشتراک (Tier):</label>
                <select
                  value={genTier}
                  onChange={e => setGenTier(e.target.value as LicenseTier)}
                  className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                >
                  <option value="solo">سطح ۱: مبتدی (Solo / Starter)</option>
                  <option value="pro">سطح ۲: متوسط (Business / Pro)</option>
                  <option value="enterprise">سطح ۳: پیشرفته (Enterprise / Master)</option>
                  <option value="bazaar">نسخه کافه‌بازار (کامل ویژه اصناف)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">مدت اعتبار:</label>
                <select
                  value={genDuration}
                  onChange={e => setGenDuration(Number(e.target.value))}
                  className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium"
                >
                  <option value={30}>۱ ماهه (۳۰ روز)</option>
                  <option value={90}>۳ ماهه (۹۰ روز)</option>
                  <option value={180}>۶ ماهه (۱۸۰ روز)</option>
                  <option value={365}>۱ ساله (۳۶۵ روز)</option>
                  <option value={9999}>لایف‌تایم (مادام‌العمر)</option>
                </select>
              </div>

              <button
                type="submit"
                className="w-full py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-all shadow-xs cursor-pointer flex items-center justify-center gap-1.5"
              >
                <Key className="w-4 h-4" />
                <span>تولید کلید سریال معتبر</span>
              </button>
            </form>

            {generatedSerial && (
              <div className="bg-slate-900 p-4 rounded-2xl text-white space-y-3">
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>کلید تولید شده:</span>
                  <button
                    type="button"
                    onClick={() => copyToClipboard(generatedSerial, 'key')}
                    className="text-amber-400 hover:text-amber-300 font-bold flex items-center gap-1 cursor-pointer"
                  >
                    {copiedKey ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedKey ? 'کپی شد!' : 'کپی کلید'}</span>
                  </button>
                </div>
                <div className="font-mono text-sm tracking-wider text-amber-300 bg-slate-950 p-3 rounded-xl select-all break-all">
                  {generatedSerial}
                </div>
              </div>
            )}
          </div>

          {/* Box 2: Modular Add-on Provisioning */}
          <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-xs space-y-5">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-purple-50 border border-purple-200 flex items-center justify-center text-purple-600">
                <Sparkles className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-bold text-slate-900 text-sm">فعال‌سازی آنی افزونه‌های ماژولار هابینو</h3>
                <p className="text-xs text-slate-400">الحاق افزونه به حساب مشتری بدون نیاز به ارتقای سطح کل پلن</p>
              </div>
            </div>

            <form onSubmit={handleGenerateAddonKey} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">انتخاب افزونه مصوب:</label>
                <select
                  value={selectedAddonId}
                  onChange={e => setSelectedAddonId(e.target.value)}
                  className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                >
                  {HABINO_ADDONS.map(addon => (
                    <option key={addon.id} value={addon.id}>
                      {addon.title} ({addon.badge})
                    </option>
                  ))}
                </select>
              </div>

              <div className="p-3 bg-purple-50 border border-purple-200 rounded-2xl text-xs text-purple-900 space-y-1">
                <span className="font-bold block">مستأجر مقصد: {selectedTenant?.name}</span>
                <span className="text-[11px] text-purple-700 block">شناسه: {selectedTenantId}</span>
              </div>

              <div className="flex gap-2">
                <button
                  type="submit"
                  className="flex-1 py-2.5 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-xs font-bold transition-all shadow-xs cursor-pointer flex items-center justify-center gap-1.5"
                >
                  <Key className="w-4 h-4" />
                  <span>تولید سریال اختصاصی افزونه</span>
                </button>
              </div>
            </form>

            {generatedAddonSerial && (
              <div className="bg-slate-900 p-4 rounded-2xl text-white space-y-3">
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>سریال فعال‌سازی افزونه:</span>
                  <button
                    type="button"
                    onClick={() => copyToClipboard(generatedAddonSerial, 'addon')}
                    className="text-purple-300 hover:text-purple-200 font-bold flex items-center gap-1 cursor-pointer"
                  >
                    {copiedAddonKey ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedAddonKey ? 'کپی شد!' : 'کپی'}</span>
                  </button>
                </div>
                <div className="font-mono text-sm tracking-wider text-purple-300 bg-slate-950 p-3 rounded-xl select-all break-all">
                  {generatedAddonSerial}
                </div>
                <button
                  type="button"
                  onClick={handleApplyAddonToTenant}
                  disabled={isProcessing}
                  className="w-full py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center justify-center gap-1.5"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>تزریق و فعال‌سازی مستقیم روی حساب مستأجر جاری</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: Outbox Sync & Telemetry Inspector */}
      {activeTab === 'outbox_telemetry' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-xs flex items-center gap-4">
              <div className="w-12 h-12 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-600">
                <Radio className="w-6 h-6 animate-pulse" />
              </div>
              <div>
                <span className="text-xs text-slate-400">وضعیت شبکه کلاینت</span>
                <h4 className="text-base font-bold text-slate-900 flex items-center gap-1.5 mt-0.5">
                  <span className={`w-2.5 h-2.5 rounded-full ${isOnline ? 'bg-emerald-500' : 'bg-rose-500'}`} />
                  {isOnline ? 'متصل به شبکه اینترنت' : 'حالت آفلاین (مستقل)'}
                </h4>
              </div>
            </div>

            <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-xs flex items-center gap-4">
              <div className="w-12 h-12 rounded-2xl bg-blue-50 border border-blue-200 flex items-center justify-center text-blue-600">
                <Database className="w-6 h-6" />
              </div>
              <div>
                <span className="text-xs text-slate-400">مخزن محلی کلاینت</span>
                <h4 className="text-base font-bold text-slate-900 mt-0.5">IndexedDB High-Capacity</h4>
              </div>
            </div>

            <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-xs flex items-center gap-4">
              <div className="w-12 h-12 rounded-2xl bg-purple-50 border border-purple-200 flex items-center justify-center text-purple-600">
                <Activity className="w-6 h-6" />
              </div>
              <div>
                <span className="text-xs text-slate-400">پروتکل همروندی</span>
                <h4 className="text-base font-bold text-slate-900 mt-0.5">Optimistic Version Lock</h4>
              </div>
            </div>
          </div>

          <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-xs space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900">کنترل صف خروجی آفلاین و همگام‌سازی ابری</h3>
                <p className="text-xs text-slate-500">اگر اسناد مشتری در صف محلی مانده باشد، پشتیبان می‌تواند همگام‌سازی را فورس کند</p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    setIsProcessing(true);
                    try {
                      const res = await syncFromSupabase(selectedTenantId);
                      setActionFeedback({ type: res.success ? 'success' : 'error', message: res.message });
                    } catch (e: any) {
                      setActionFeedback({ type: 'error', message: e.message });
                    } finally {
                      setIsProcessing(false);
                    }
                  }}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5 text-blue-600" />
                  <span>دریافت مجدد از سوپابیس</span>
                </button>

                <button
                  type="button"
                  onClick={async () => {
                    setIsProcessing(true);
                    try {
                      const res = await pushToSupabase();
                      setActionFeedback({ type: res.success ? 'success' : 'error', message: res.message });
                    } catch (e: any) {
                      setActionFeedback({ type: 'error', message: e.message });
                    } finally {
                      setIsProcessing(false);
                    }
                  }}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer shadow-xs"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>ارسال فوری صف به سرور ابری</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: Support Notes & Call Logs */}
      {activeTab === 'notes' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* New Note Form */}
          <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-xs space-y-4">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <MessageSquare className="w-4 h-4 text-indigo-600" />
              ثبت یادداشت تماس برای: {selectedTenant?.name}
            </h3>

            <form onSubmit={handleAddSupportNote} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">دسته‌بندی تماس:</label>
                <select
                  value={newNoteCategory}
                  onChange={e => setNewNoteCategory(e.target.value as any)}
                  className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium"
                >
                  <option value="onboarding">راهنمایی اولیه و آنبوردینگ</option>
                  <option value="license">درخواست تمدید یا ارتقای لایسنس</option>
                  <option value="accounting_fix">رفع ناترازی یا آموزش ثبت سند</option>
                  <option value="bug_report">گزارش اشکال یا بازخورد اصناف</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">شرح مکالمه و اقدام انجام‌شده:</label>
                <textarea
                  rows={4}
                  value={newNoteContent}
                  onChange={e => setNewNoteContent(e.target.value)}
                  placeholder="مثال: تماس کاربر جهت تنظیم مالیات بر ارزش افزوده در فاکتور. راهنمایی شد و دوره ۳۰ روزه تمدید گردید..."
                  className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <button
                type="submit"
                className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition-all shadow-xs cursor-pointer flex items-center justify-center gap-1.5"
              >
                <Send className="w-3.5 h-3.5" />
                <span>ثبت در پرونده مشتری</span>
              </button>
            </form>
          </div>

          {/* Notes History */}
          <div className="lg:col-span-2 bg-white p-6 rounded-3xl border border-slate-200 shadow-xs space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">سوابق تماس‌ها و ممیزی‌های انجام‌شده</h3>
              <span className="text-xs text-slate-400">تعداد کل: {toPersianDigits(currentTenantNotes.length)} یادداشت</span>
            </div>

            {currentTenantNotes.length === 0 ? (
              <div className="text-center py-12 text-slate-400 text-xs">
                هنوز هیچ یادداشت تماسی برای این مستأجر ثبت نشده است.
              </div>
            ) : (
              <div className="space-y-3">
                {currentTenantNotes.map(n => (
                  <div key={n.id} className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-slate-900">{n.author}</span>
                        <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-blue-100 text-blue-800">
                          {n.category === 'onboarding' ? 'آنبوردینگ' : n.category === 'license' ? 'لایسنس' : n.category === 'accounting_fix' ? 'اصلاح حسابداری' : 'گزارش اشکال'}
                        </span>
                      </div>
                      <span className="text-slate-400 font-mono text-[11px]">{n.timestamp}</span>
                    </div>
                    <p className="text-xs text-slate-700 leading-relaxed">{n.content}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default HabinoAdminPanel;
