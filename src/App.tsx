import React, { useState, useEffect, useRef, useMemo, useCallback, lazy, Suspense } from 'react';
import { createPortal } from 'react-dom';
import { AccountingProvider, useAccounting } from './lib/store';
import { SiraFlowProvider } from './lib/siraflowStore';
import { Dashboard } from './components/Dashboard';
import { OfflineIndicator } from './components/OfflineIndicator';
import { OutboxSyncBadge } from './components/OutboxSyncBadge';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PlatformImpersonationBanner } from './components/PlatformImpersonationBanner';
import { LoginModal } from './components/LoginModal';
import { UpgradeModal } from './components/UpgradeModal';
import { HabinoLandingPage } from './components/HabinoLandingPage';
import { SecurityGate } from './components/common/SecurityGates';
import { ModalPortal } from './components/common/ModalPortal';
import { FUTURE_RELEASE_MODULES, HabinoAuthEngine, PLATFORM_ONLY_MODULES, ROLE_DETAILS_FA } from './lib/authEngine';
import { ENABLE_OS_DESKTOP } from './lib/moduleVisibility';
import { lazyWithRetry } from './lib/lazyWithRetry';
import { SUPABASE_LOGIN_REQUEST_EVENT } from './lib/supabaseAuth';
import { getSupabaseClient, getSupabaseConfig } from './lib/supabase';
import { useAccountingShortcuts } from './hooks/useAccountingShortcuts';
import { useGlobalFormEnterNavigation } from './hooks/useFormEnterNavigation';
import { HabinoBrandLogo } from './components/common/HabinoBrandLogo';
import { NotificationBellPopover, SmartNotification } from './components/common/NotificationBellPopover';
import { PageSkeleton } from './components/common/SkeletonUI';
import type { LedgerViewId } from './components/ledger/types';
import type { CrmInitialReference } from './components/TenantCrm';
import { recordSystemAuditEvent } from './lib/systemAuditService';
import {
  DEFAULT_USER_PERSONAL_SETTINGS,
  getPersonalThemeKey,
  loadUserPersonalSettings,
  parseUserPersonalSettings,
  USER_PERSONAL_SETTINGS_UPDATED_EVENT
} from './lib/userPersonalSettings';
import type { UserPersonalSettings } from './lib/userPersonalSettings';
import {
  applyThemePreset,
  getStoredThemePreset,
  isThemePresetId,
  persistThemePreferencesToCloud
} from './lib/themePresets';

const ISOLATED_ENGINEERING_MODULES = new Set([
  'roadmap', 'diagnostics', 'supabase_tester', 'pre_launch_qa', 'accounting_verification',
  'agents_studio', 'stress_test', 'tenant_isolation'
]);

const ThemeSynchronizer: React.FC = () => {
  const { currentUser } = useAccounting();
  useEffect(() => {
    const applyTheme = () => {
      const personalTheme = currentUser
        ? localStorage.getItem(getPersonalThemeKey(currentUser.id))
        : null;
      const preference = personalTheme !== null
        ? personalTheme === 'system' ? null : personalTheme
        : localStorage.getItem('habino_desktop_theme') || localStorage.getItem('habino_landing_theme');
      const themePreset = getStoredThemePreset();
      const systemDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
      const hour = new Date().getHours();
      const isDark = preference === 'dark' || (
        preference !== 'light' && (systemDark || hour >= 19 || hour < 7)
      );
      document.documentElement.classList.toggle('dark', isDark);
      document.documentElement.dataset.theme = isDark ? 'dark' : 'light';
      document.documentElement.dataset.themePreset = themePreset;
      document.documentElement.style.colorScheme = isDark ? 'dark' : 'light';
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', isDark ? '#0B111E' : '#FFFFFF');
    };

    applyTheme();
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const timer = window.setInterval(applyTheme, 60_000);
    const handleThemeChange = () => applyTheme();
    mediaQuery.addEventListener?.('change', applyTheme);
    window.addEventListener('habino-theme-change', handleThemeChange);
    return () => {
      window.clearInterval(timer);
      mediaQuery.removeEventListener?.('change', applyTheme);
      window.removeEventListener('habino-theme-change', handleThemeChange);
    };
  }, [currentUser?.id]);

  return null;
};

const hashEmergencyPin = async (pin: string): Promise<string> => {
  const bytes = new TextEncoder().encode(pin);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest)).map(value => value.toString(16).padStart(2, '0')).join('');
};

// Lazy-loaded core tabs & heavy studios with resilient auto-retry
const Invoices = lazyWithRetry(() => import('./components/Invoices').then(m => ({ default: m.Invoices })));
const Checks = lazyWithRetry(() => import('./components/Checks').then(m => ({ default: m.Checks })));
const Transactions = lazyWithRetry(() => import('./components/Transactions').then(m => ({ default: m.Transactions })));
const Clients = lazyWithRetry(() => import('./components/Clients').then(m => ({ default: m.Clients })));
const Inventory = lazyWithRetry(() => import('./components/Inventory').then(m => ({ default: m.Inventory })));
const Installments = lazyWithRetry(() => import('./components/Installments').then(m => ({ default: m.Installments })));
const Banks = lazyWithRetry(() => import('./components/Banks').then(m => ({ default: m.Banks })));
const FinancialProjects = lazyWithRetry(() => import('./components/FinancialProjects').then(m => ({ default: m.FinancialProjects })));
const Ledger = lazyWithRetry(() => import('./components/Ledger').then(m => ({ default: m.Ledger })));
const EquityCapitalManagement = lazyWithRetry(() => import('./components/EquityCapitalManagement').then(m => ({ default: m.EquityCapitalManagement })));
const Settings = lazyWithRetry(() => import('./components/Settings').then(m => ({ default: m.Settings })));
const SynapseVoiceChat = lazyWithRetry(() => import('./components/SynapseVoiceChat').then(m => ({ default: m.SynapseVoiceChat })));
const AppHub = lazyWithRetry(() => import('./components/AppHub').then(m => ({ default: m.AppHub })));
const LicenseManager = lazyWithRetry(() => import('./components/LicenseManager').then(m => ({ default: m.LicenseManager })));
const UserManagementView = lazyWithRetry(() => import('./components/UserManagementView').then(m => ({ default: m.UserManagementView })));

const DiagnosticModule = lazyWithRetry(() => import('./components/DiagnosticModule').then(m => ({ default: m.DiagnosticModule })));
const RoadmapStudio = lazyWithRetry(() => import('./components/RoadmapStudio').then(m => ({ default: m.RoadmapStudio })));
const HabinoDesktop = lazyWithRetry(() => import('./components/HabinoDesktop').then(m => ({ default: (m as any).default || (m as any).HabinoDesktop })));
const BackupManager = lazyWithRetry(() => import('./components/BackupManager').then(m => ({ default: m.BackupManager })));
const Reports = lazyWithRetry(() => import('./components/Reports').then(m => ({ default: m.Reports })));
const DecentralizedIdStudio = lazyWithRetry(() => import('./components/DecentralizedIdStudio').then(m => ({ default: m.DecentralizedIdStudio })));
const OpenCommerceStudio = lazyWithRetry(() => import('./components/OpenCommerceStudio').then(m => ({ default: m.OpenCommerceStudio })));
const PayrollStudio = lazyWithRetry(() => import('./components/PayrollStudio').then(m => ({ default: m.PayrollStudio })));
const BarcodeScannerStudio = lazyWithRetry(() => import('./components/BarcodeScannerStudio').then(m => ({ default: m.BarcodeScannerStudio })));
const FinancialAnalyticsDashboard = lazyWithRetry(() => import('./components/FinancialAnalyticsDashboard').then(m => ({ default: m.FinancialAnalyticsDashboard })));
const LiveAgentDiagnosticStudio = lazyWithRetry(() => import('./components/LiveAgentDiagnosticStudio').then(m => ({ default: m.LiveAgentDiagnosticStudio })));
const PreLaunchAcceptanceStudio = lazyWithRetry(() => import('./components/PreLaunchAcceptanceStudio').then(m => ({ default: m.PreLaunchAcceptanceStudio })));
const AccountingVerificationStudio = lazyWithRetry(() => import('./components/AccountingVerificationStudio').then(m => ({ default: m.AccountingVerificationStudio })));
const StressTestEngineStudio = lazyWithRetry(() => import('./components/StressTestEngineStudio').then(m => ({ default: m.StressTestEngineStudio })));
const TenantIsolationVerificationStudio = lazyWithRetry(() => import('./components/TenantIsolationVerificationStudio').then(m => ({ default: m.TenantIsolationVerificationStudio })));
const HabinoAdminPanel = lazyWithRetry(() => import('./components/HabinoAdminPanel').then(m => ({ default: m.HabinoAdminPanel })));
const PublicInvoiceView = lazyWithRetry(() => import('./components/PublicInvoiceView').then(m => ({ default: m.PublicInvoiceView })));
const UserProfilePage = lazyWithRetry(() => import('./components/UserProfilePage').then(m => ({ default: m.UserProfilePage })));
const TenantCrm = lazyWithRetry(() => import('./components/TenantCrm').then(m => ({ default: m.TenantCrm })));

import {
  LayoutDashboard,
  BarChart3,
  FileText,
  CreditCard,
  Layers,
  Headphones,
  MessageSquare,
  ArrowLeftRight,
  Users,
  Warehouse,
  Landmark,
  FolderKanban,
  BookOpen,
  Settings as SettingsIcon,
  User,
  Activity,
  Bot,
  Grid,
  Sparkles,
  Menu,
  X,
  Monitor,
  LayoutGrid,
  ShieldCheck,
  Scale,
  Database,
  Key,
  Fingerprint,
  Globe,
  Compass,
  HandCoins,
  ScanLine,
  Cpu,
  LogIn,
  AlertTriangle,
  ShieldAlert,
  Zap,
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
  Sun,
  Moon,
  Keyboard,
  Search,
  Command,
  Pin,
  Lock,
  CheckCircle2
} from 'lucide-react';

const MainLayout: React.FC = () => {
  const [isDarkMode, setIsDarkMode] = useState<boolean>(() =>
    typeof document !== 'undefined' && document.documentElement.dataset.theme === 'dark'
  );
  const [themeSaveFeedback, setThemeSaveFeedback] = useState('');
  const [publicInvoiceToken, setPublicInvoiceToken] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const params = new URLSearchParams(window.location.search);
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const isAuthCallback =
      ['invite', 'recovery'].includes(params.get('auth') || '') ||
      ['invite', 'recovery'].includes(params.get('type') || '') ||
      ['invite', 'recovery'].includes(hashParams.get('type') || '') ||
      params.has('code') ||
      hashParams.has('access_token');
    const token = params.get('invoice_token') || params.get('share_token') ||
      (!isAuthCallback ? params.get('token') : null);
    if (token) return token;
    const match = window.location.pathname.match(/\/invoice\/view\/([^/?#]+)/);
    return match ? match[1] : null;
  });

  const [viewMode, setViewMode] = useState<'landing' | 'desktop' | 'classic'>(() => {
    if (typeof window !== 'undefined' && /^\/crm(?:\/|$)/.test(window.location.pathname)) {
      return 'classic';
    }
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('view') === 'landing') {
      return 'landing';
    }
    const stored = (localStorage.getItem('habino_view_mode') as 'landing' | 'desktop' | 'classic') || 'landing';
    return stored === 'desktop' && !ENABLE_OS_DESKTOP ? 'classic' : stored;
  });
  const [activeTab, setActiveTab] = useState<string>(() =>
    typeof window !== 'undefined' && /^\/crm(?:\/|$)/.test(window.location.pathname) ? 'crm' : 'dashboard'
  );
  const [crmInitialReference, setCrmInitialReference] = useState<CrmInitialReference | null>(null);
  const [crmInitialThreadId, setCrmInitialThreadId] = useState<string | null>(null);
  const [reportsSubTab, setReportsSubTab] = useState<'pnl' | 'trial_balance' | 'balance_sheet' | 'ratios' | 'installments'>('pnl');
  const [settingsSubTab, setSettingsSubTab] = useState<'business' | 'invoices' | 'security' | 'pos_survey' | 'support' | 'audit'>('business');
  const [ledgerSubTab, setLedgerSubTab] = useState<LedgerViewId>('overview');
  const [openJournalModalNonce, setOpenJournalModalNonce] = useState<number>(0);
  const [activeFlyout, setActiveFlyout] = useState<'reports' | 'settings' | 'studios' | 'ledger' | null>(null);
  const [flyoutPosition, setFlyoutPosition] = useState<{ left: number; top: number } | null>(null);
  const flyoutTriggerRef = useRef<HTMLButtonElement | null>(null);
  const flyoutPanelRef = useRef<HTMLDivElement | null>(null);
  const mobileFlyoutRef = useRef<HTMLElement | null>(null);
  const suppressFlyoutFocusRef = useRef(false);
  const flyoutCloseTimeoutRef = useRef<number | null>(null);
  const flyoutFocusRequestedRef = useRef(false);
  const flyoutPointerActivationRef = useRef(false);
  const [rovingNavId, setRovingNavId] = useState('dashboard');
  const [pendingNewInvoiceRequest, setPendingNewInvoiceRequest] = useState<number | null>(null);
  const [pendingNewCheckRequest, setPendingNewCheckRequest] = useState<number | null>(null);
  const [pendingNewTransactionRequest, setPendingNewTransactionRequest] = useState<number | null>(null);
  const [hasDismissedAdminRoute, setHasDismissedAdminRoute] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(false);
  const [loginModalOpen, setLoginModalOpen] = useState<boolean>(false);
  const [loginModalInitialMode, setLoginModalInitialMode] = useState<'login' | 'profile' | undefined>(undefined);
  const [upgradeModalOpen, setUpgradeModalOpen] = useState<boolean>(false);
  const [emergencyLocked, setEmergencyLocked] = useState<boolean>(() => sessionStorage.getItem('habino_emergency_locked') === 'true');
  const [lockPinUnlock, setLockPinUnlock] = useState('');
  const [lockPinError, setLockPinError] = useState('');
  const [lockFailedAttempts, setLockFailedAttempts] = useState<number>(() => {
    const raw = Number(sessionStorage.getItem('habino_emergency_lock_attempts') || '0');
    return Number.isFinite(raw) && raw > 0 ? Math.min(raw, 4) : 0;
  });
  const [lockPinMatched, setLockPinMatched] = useState(false);
  const activateEmergencyLockRef = useRef<(() => void) | null>(null);
  const unlockEmergencyLockRef = useRef<((pinOverride?: string) => Promise<void>) | null>(null);
  const lockPinInputRef = useRef<HTMLInputElement | null>(null);
  const lastWrongFullPinRef = useRef('');
  useEffect(() => {
    sessionStorage.setItem('habino_emergency_locked', emergencyLocked ? 'true' : 'false');
  }, [emergencyLocked]);
  useEffect(() => {
    const handleEmergencyLockShortcut = (event: KeyboardEvent) => {
      if (!event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.code === 'KeyL') {
        event.preventDefault();
        if (activateEmergencyLockRef.current) {
          activateEmergencyLockRef.current();
        } else {
          setEmergencyLocked(true);
          setLockPinError('');
        }
      }
    };
    document.addEventListener('keydown', handleEmergencyLockShortcut, true);
    return () => document.removeEventListener('keydown', handleEmergencyLockShortcut, true);
  }, []);
  const {
    currentUser,
    activeTenant,
    license,
    impersonationSession,
    logout,
    updateSettings,
    checks,
    installments,
    inventory
  } = useAccounting();
  useEffect(() => {
    sessionStorage.setItem('habino_emergency_lock_attempts', String(lockFailedAttempts));
  }, [lockFailedAttempts]);
  useEffect(() => {
    if (!emergencyLocked) {
      setLockPinMatched(false);
      lastWrongFullPinRef.current = '';
      return;
    }
    const storedPinHash = sessionStorage.getItem('habino_emergency_pin_hash');
    if (!storedPinHash || lockPinUnlock.length < 4) {
      setLockPinMatched(false);
      if (lockPinUnlock.length < 8) lastWrongFullPinRef.current = '';
      return;
    }
    let active = true;
    void hashEmergencyPin(lockPinUnlock).then(hashed => {
      if (!active) return;
      if (hashed === storedPinHash) {
        setLockPinMatched(true);
        setLockPinError('');
        void unlockEmergencyLockRef.current?.(lockPinUnlock);
      } else {
        setLockPinMatched(false);
        if (lockPinUnlock.length === 8 && lastWrongFullPinRef.current !== lockPinUnlock) {
          lastWrongFullPinRef.current = lockPinUnlock;
          void unlockEmergencyLockRef.current?.(lockPinUnlock);
        }
      }
    });
    return () => {
      active = false;
    };
  }, [emergencyLocked, lockPinUnlock]);
  const [personalSettings, setPersonalSettings] = useState<UserPersonalSettings>(DEFAULT_USER_PERSONAL_SETTINGS);
  useEffect(() => {
    const isPlatformRole =
      currentUser?.role === 'super_admin' || currentUser?.role === 'hubino_support';
    if (!currentUser || isPlatformRole || impersonationSession?.isActive) {
      setPersonalSettings(DEFAULT_USER_PERSONAL_SETTINGS);
      return;
    }
    let active = true;
    const loadSettings = async () => {
      try {
        const client = getSupabaseClient();
        if (!client) {
          if (active) setPersonalSettings(DEFAULT_USER_PERSONAL_SETTINGS);
          return;
        }
        const { data: { session }, error: sessionError } = await client.auth.getSession();
        if (!active || sessionError || !session?.access_token) {
          if (active) setPersonalSettings(DEFAULT_USER_PERSONAL_SETTINGS);
          return;
        }
        const value = await loadUserPersonalSettings();
        if (active) setPersonalSettings(value);
      } catch (error) {
        if (active) {
          console.warn('Unable to load personal notification preferences.', error);
          setPersonalSettings(DEFAULT_USER_PERSONAL_SETTINGS);
        }
      }
    };
    const handleSettingsUpdated = (event: Event) => {
      const value = parseUserPersonalSettings((event as CustomEvent<unknown>).detail);
      if (value) setPersonalSettings(value);
    };
    void loadSettings();
    window.addEventListener(USER_PERSONAL_SETTINGS_UPDATED_EVENT, handleSettingsUpdated);
    return () => {
      active = false;
      window.removeEventListener(USER_PERSONAL_SETTINGS_UPDATED_EVENT, handleSettingsUpdated);
    };
  }, [currentUser?.id, currentUser?.role, impersonationSession?.isActive]);
  useEffect(() => {
    document.documentElement.dataset.tableDensity = personalSettings.tableDensity;
  }, [personalSettings.tableDensity]);
  const [mentionNotifications, setMentionNotifications] = useState<SmartNotification[]>([]);
  const [crmNotificationState, setCrmNotificationState] = useState<{
    scope: string;
    notifications: SmartNotification[];
  }>({ scope: '', notifications: [] });
  const [isSidebarLocked, setIsSidebarLocked] = useState<boolean>(() => {
    const key = `habino_sidebar_locked_${currentUser?.id || 'guest'}`;
    const stored = localStorage.getItem(key);
    return stored === null ? true : stored === 'true';
  });
  const [isSidebarHoverExpanded, setIsSidebarHoverExpanded] = useState(false);
  const sidebarHoverCloseTimeoutRef = useRef<number | null>(null);
  const sidebarRef = useRef<HTMLElement | null>(null);
  const isDesktopSidebarExpanded = isSidebarLocked || isSidebarHoverExpanded || Boolean(activeFlyout);
  const isPlatformAdmin = currentUser?.role === 'super_admin';
  const isPlatformOperator = currentUser?.role === 'super_admin' || currentUser?.role === 'hubino_support';
  const isImpersonatingReadOnly = impersonationSession?.isActive === true && impersonationSession.readOnly;
  const canShowNavModule = (moduleId: string): boolean => {
    if (!currentUser) {
      return !PLATFORM_ONLY_MODULES.has(moduleId) && !FUTURE_RELEASE_MODULES.has(moduleId);
    }
    return HabinoAuthEngine.canAccessModule(currentUser, moduleId, activeTenant, {
      isImpersonatingReadOnly
    }).allowed;
  };

  const refreshCrmNotifications = useCallback(async () => {
    const tenantId = activeTenant?.id;
    const scope = tenantId && currentUser ? `${tenantId}:${currentUser.id}` : '';
    if (
      !getSupabaseConfig().isConfigured ||
      !currentUser ||
      !tenantId ||
      tenantId === 'all' ||
      isImpersonatingReadOnly ||
      currentUser.role === 'super_admin' ||
      currentUser.role === 'hubino_support' ||
      !HabinoAuthEngine.canAccessModule(currentUser, 'crm', activeTenant, { isImpersonatingReadOnly }).allowed
    ) {
      setCrmNotificationState({ scope: '', notifications: [] });
      return;
    }

    const { data, error } = await getSupabaseClient().rpc('crm_list_unread_notifications', {
      p_tenant_id: tenantId,
      p_limit: 30
    });
    if (error) {
      console.warn('[Notifications] Could not load unread CRM messages:', error.message);
      setCrmNotificationState({ scope, notifications: [] });
      return;
    }

    setCrmNotificationState({ scope, notifications: (data || []).map(notification => ({
      id: `crm-${notification.notification_id || notification.message_id}`,
      kind: 'crm_message',
      title: notification.notification_type === 'thread_forwarded'
        ? `پیام ارجاع‌شده در ${notification.thread_title}`
        : `پیام جدید در ${notification.thread_title}`,
      detail: `${notification.author_name}: ${notification.body}`,
      overdue: false,
      moduleId: 'crm',
      threadId: notification.thread_id
    })) });
  }, [activeTenant, currentUser, isImpersonatingReadOnly]);

  const handleCrmThreadRead = useCallback(() => {
    setCrmInitialThreadId(null);
    void refreshCrmNotifications();
  }, [refreshCrmNotifications]);

  useEffect(() => {
    const handleOpenCrm = (event: Event) => {
      const reference = (event as CustomEvent<CrmInitialReference>).detail;
      if (
        !reference ||
        typeof reference.tenantId !== 'string' ||
        typeof reference.invoiceRef !== 'string' ||
        typeof reference.documentRef !== 'string' ||
        !currentUser ||
        currentUser.role === 'super_admin' ||
        currentUser.role === 'hubino_support' ||
        currentUser.tenantId !== reference.tenantId ||
        activeTenant?.id !== reference.tenantId ||
        !HabinoAuthEngine.canAccessModule(currentUser, 'crm', activeTenant, {
          isImpersonatingReadOnly
        }).allowed
      ) return;
      setCrmInitialReference(reference);
      setActiveTab('crm');
      setRovingNavId('crm');
      setMobileMenuOpen(false);
    };
    window.addEventListener('habino:open-crm', handleOpenCrm);
    return () => window.removeEventListener('habino:open-crm', handleOpenCrm);
  }, [activeTenant, currentUser, isImpersonatingReadOnly]);

  useEffect(() => {
    void refreshCrmNotifications();
    const refreshTimer = window.setInterval(() => void refreshCrmNotifications(), 15_000);
    window.addEventListener('focus', refreshCrmNotifications);
    const client = getSupabaseClient();
    const notificationsChannel = getSupabaseConfig().isConfigured && activeTenant?.id && activeTenant.id !== 'all'
      ? client
        .channel(`crm-notifications-${activeTenant.id}-${currentUser?.id}`)
        .on('postgres_changes', {
          event: 'INSERT',
          schema: 'public',
          table: 'crm_messages',
          filter: `tenant_id=eq.${activeTenant.id}`
        }, () => { void refreshCrmNotifications(); })
        .on('postgres_changes', {
          event: 'INSERT',
          schema: 'public',
          table: 'crm_thread_events',
          filter: `tenant_id=eq.${activeTenant.id}`
        }, () => { void refreshCrmNotifications(); })
        .subscribe()
      : null;

    return () => {
      window.clearInterval(refreshTimer);
      window.removeEventListener('focus', refreshCrmNotifications);
      if (notificationsChannel) void client.removeChannel(notificationsChannel);
    };
  }, [activeTenant?.id, currentUser?.id, refreshCrmNotifications]);

  const smartNotifications = useMemo<SmartNotification[]>(() => {
    if (
      !currentUser ||
      !activeTenant ||
      activeTenant.id === 'all' ||
      currentUser.role === 'super_admin'
    ) return [];

    const tenantId = activeTenant.id;
    const formatJalali = (date: Date) => new Intl.DateTimeFormat('fa-IR-u-nu-latn', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      calendar: 'persian'
    }).format(date).replace(/\u200e/g, '').replace(/-/g, '/');
    const today = formatJalali(new Date());
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const tomorrowDate = formatJalali(tomorrow);
    const inRange = (dueDate: string, rangeEndDate: string) =>
      typeof dueDate === 'string' && /^\d{4}\/\d{2}\/\d{2}$/.test(dueDate) &&
      dueDate >= today && dueDate <= rangeEndDate;
    const overdue = (dueDate: string) =>
      typeof dueDate === 'string' && /^\d{4}\/\d{2}\/\d{2}$/.test(dueDate) && dueDate < today;

    const items: SmartNotification[] = [];
    if (canShowNavModule('checks')) {
      checks
        .filter(check => (check.tenantId || 'tenant-main') === tenantId)
        .filter(check => check.status === 'pending')
        .filter(check => overdue(check.dueDate) || inRange(check.dueDate, tomorrowDate))
        .forEach(check => items.push({
          id: `check-${check.id}`,
          kind: 'check',
          title: overdue(check.dueDate) ? 'چک معوق' : 'چک در شرف سررسید',
          detail: `${check.checkNumber} — ${check.dueDate}`,
          overdue: overdue(check.dueDate),
          moduleId: 'checks'
        }));
    }
    if (canShowNavModule('installments')) {
      installments
        .filter(installment => (installment.tenantId || 'tenant-main') === tenantId)
        .filter(installment => installment.status !== 'paid')
        .filter(installment => overdue(installment.dueDate) || inRange(installment.dueDate, tomorrowDate))
        .forEach(installment => items.push({
          id: `installment-${installment.id}`,
          kind: 'installment',
          title: overdue(installment.dueDate) ? 'قسط معوق' : 'قسط در شرف سررسید',
          detail: `قسط ${installment.installmentNumber}/${installment.totalInstallments} — ${installment.dueDate}`,
          overdue: overdue(installment.dueDate),
          moduleId: 'installments'
        }));
    }
    if (canShowNavModule('inventory')) {
      inventory
        .filter(item => (item.tenantId || 'tenant-main') === tenantId)
        .filter(item => (item.type || 'good') === 'good')
        .filter(item => item.stock === 0 || ((item.minStock || 0) > 0 && item.stock <= (item.minStock || 0)))
        .slice(0, 10)
        .forEach(item => items.push({
          id: `inventory-${item.id}`,
          kind: 'inventory',
          title: item.stock === 0 ? 'موجودی تمام شده' : 'موجودی زیر حداقل',
          detail: `${item.name} — موجودی ${item.stock} ${item.unit}`,
          overdue: item.stock === 0,
          moduleId: 'inventory'
        }));
    }
    const crmScope = `${activeTenant.id}:${currentUser.id}`;
    const scopedCrmNotifications = crmNotificationState.scope === crmScope
      ? crmNotificationState.notifications
      : [];
    return [...scopedCrmNotifications, ...items, ...mentionNotifications].filter(notification => {
      if ((notification.kind === 'crm_message' || notification.kind === 'mention') &&
        !personalSettings.notifications.crmMessages) return false;
      if ((notification.kind === 'check' || notification.kind === 'installment') &&
        !personalSettings.notifications.roleDeadlines) return false;
      if (notification.kind === 'inventory' && !personalSettings.notifications.inventoryAlerts) return false;
      return true;
    });
  }, [currentUser, activeTenant, checks, installments, inventory, canShowNavModule, crmNotificationState, mentionNotifications, personalSettings.notifications]);

  useEffect(() => {
    let active = true;
    const loadMentionNotifications = async () => {
      const tenantId = activeTenant?.id;
      const plan = activeTenant?.subscription?.plan;
      const hasNotesEntitlement = plan === 'professional' || plan === 'enterprise' ||
        activeTenant?.subscription?.activeAddons?.includes('addon_internal_document_notes');
      if (
        !getSupabaseConfig().isConfigured ||
        !currentUser ||
        !tenantId ||
        tenantId === 'all' ||
        currentUser.role === 'super_admin' ||
        !hasNotesEntitlement
      ) {
        setMentionNotifications([]);
        return;
      }
      const { data, error } = await getSupabaseClient()
        .from('document_notes')
        .select('id, document_type, document_id, body, author_name, created_at')
        .eq('tenant_id', tenantId)
        .contains('mentions', [currentUser.id])
        .order('created_at', { ascending: false })
        .limit(25);
      if (!active) return;
      if (error) {
        console.warn('[Notifications] Could not load document mentions:', error.message);
        setMentionNotifications([]);
        return;
      }
      setMentionNotifications((data || []).map(note => ({
        id: `mention-${note.id}`,
        kind: 'mention',
        title: `اشاره در ${note.document_type === 'invoice' ? 'فاکتور' : 'سند حسابداری'}`,
        detail: `${note.author_name}: ${String(note.body).slice(0, 140)}`,
        overdue: false,
        moduleId: note.document_type === 'invoice' ? 'invoices' : 'ledger'
      })));
    };
    void loadMentionNotifications();
    const refreshTimer = window.setInterval(() => { void loadMentionNotifications(); }, 60_000);
    const realtimeClient = getSupabaseClient();
    const mentionsChannel = getSupabaseConfig().isConfigured
      ? realtimeClient
        .channel(`document-mentions-${activeTenant?.id}-${currentUser?.id}`)
        .on('postgres_changes', {
          event: 'INSERT',
          schema: 'public',
          table: 'document_notes',
          filter: `tenant_id=eq.${activeTenant?.id}`
        }, () => { void loadMentionNotifications(); })
        .subscribe()
      : null;
    return () => {
      active = false;
      window.clearInterval(refreshTimer);
      if (mentionsChannel) void realtimeClient.removeChannel(mentionsChannel);
    };
  }, [currentUser?.id, currentUser?.role, activeTenant?.id, activeTenant?.subscription]);

  useEffect(() => {
    const key = `habino_sidebar_locked_${currentUser?.id || 'guest'}`;
    const stored = localStorage.getItem(key);
    setIsSidebarLocked(stored === null ? true : stored === 'true');
  }, [currentUser?.id]);

  const toggleDesktopSidebarLock = () => {
    setIsSidebarLocked(current => {
      const next = !current;
      const key = `habino_sidebar_locked_${currentUser?.id || 'guest'}`;
      localStorage.setItem(key, String(next));
      if (next) setIsSidebarHoverExpanded(false);
      return next;
    });
  };

  const scheduleSidebarHoverCollapse = (force = false) => {
    if (sidebarHoverCloseTimeoutRef.current !== null) {
      window.clearTimeout(sidebarHoverCloseTimeoutRef.current);
    }
    sidebarHoverCloseTimeoutRef.current = window.setTimeout(() => {
      sidebarHoverCloseTimeoutRef.current = null;
      if (force || !activeFlyout) setIsSidebarHoverExpanded(false);
    }, 135);
  };

  const cancelSidebarHoverCollapse = () => {
    if (sidebarHoverCloseTimeoutRef.current !== null) {
      window.clearTimeout(sidebarHoverCloseTimeoutRef.current);
      sidebarHoverCloseTimeoutRef.current = null;
    }
  };
  const checkIsAdminUrl = () =>
    typeof window !== 'undefined' && (
      window.location.pathname === '/admin' ||
      window.location.pathname.startsWith('/admin/') ||
      new URLSearchParams(window.location.search).get('view') === 'admin'
    );
  const [isAdminRoute, setIsAdminRoute] = useState<boolean>(checkIsAdminUrl);

  useEffect(() => {
    const root = document.documentElement;
    if (!isAdminRoute && !publicInvoiceToken && viewMode !== 'landing') {
      root.dataset.habinoView = 'workspace';
    } else {
      delete root.dataset.habinoView;
    }
    return () => {
      delete root.dataset.habinoView;
    };
  }, [isAdminRoute, publicInvoiceToken, viewMode]);

  useEffect(() => {
    const handleSupabaseLoginRequest = () => {
      setLoginModalInitialMode('login');
      setLoginModalOpen(true);
    };
    window.addEventListener(SUPABASE_LOGIN_REQUEST_EVENT, handleSupabaseLoginRequest);
    return () => window.removeEventListener(SUPABASE_LOGIN_REQUEST_EVENT, handleSupabaseLoginRequest);
  }, []);

  useEffect(() => {
    const syncAdminRouteFromLocation = () => {
      setIsAdminRoute(checkIsAdminUrl());
      const isCrmRoute = /^\/crm(?:\/|$)/.test(window.location.pathname);
      if (isCrmRoute) {
        setViewMode('classic');
        setActiveTab('crm');
      } else {
        setActiveTab(current => current === 'crm' ? 'dashboard' : current);
      }
      if (!isCrmRoute && new URLSearchParams(window.location.search).get('view') === 'landing') {
        setViewMode('landing');
      }
    };
    window.addEventListener('popstate', syncAdminRouteFromLocation);
    return () => window.removeEventListener('popstate', syncAdminRouteFromLocation);
  }, []);

  useEffect(() => {
    if (activeTab !== 'crm' && /^\/crm(?:\/|$)/.test(window.location.pathname)) {
      window.history.replaceState({}, '', '/');
    }
  }, [activeTab]);

  useEffect(() => {
    if (activeTab !== 'crm' || !currentUser || !activeTenant) return;
    const hasCrmAccess = HabinoAuthEngine.canAccessModule(currentUser, 'crm', activeTenant, {
      isImpersonatingReadOnly
    }).allowed;
    if (hasCrmAccess) return;
    setActiveTab('dashboard');
    setRovingNavId('dashboard');
    if (/^\/crm(?:\/|$)/.test(window.location.pathname)) {
      window.history.replaceState({}, '', '/');
    }
  }, [activeTab, activeTenant, currentUser, isImpersonatingReadOnly]);

  useEffect(() => {
    if (!ISOLATED_ENGINEERING_MODULES.has(activeTab) || !currentUser) return;
    const isPlatformRoute =
      (currentUser.role === 'super_admin' || currentUser.role === 'hubino_support') &&
      Boolean(isAdminRoute);
    if (!isPlatformRoute) {
      setActiveTab('dashboard');
      setRovingNavId('dashboard');
    }
  }, [activeTab, currentUser, isAdminRoute, setRovingNavId]);

  useEffect(() => {
    const syncTheme = () => {
      setIsDarkMode(document.documentElement.dataset.theme === 'dark');
    };
    syncTheme();
    window.addEventListener('habino-theme-change', syncTheme);
    const observer = new MutationObserver(syncTheme);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => {
      window.removeEventListener('habino-theme-change', syncTheme);
      observer.disconnect();
    };
  }, []);

  useEffect(() => {
    if (!mobileMenuOpen) return;

    const previousHtmlOverflow = document.documentElement.style.overflow;
    const previousBodyOverflow = document.body.style.overflow;
    const previousOverscrollBehaviorY = document.documentElement.style.overscrollBehaviorY;
    const syncMobileScrollLock = () => {
      const shouldLockScroll = window.innerWidth < 1024;
      document.documentElement.style.overflow = shouldLockScroll ? 'hidden' : previousHtmlOverflow;
      document.body.style.overflow = shouldLockScroll ? 'hidden' : previousBodyOverflow;
      document.documentElement.style.overscrollBehaviorY = shouldLockScroll
        ? 'none'
        : previousOverscrollBehaviorY;
    };

    syncMobileScrollLock();
    window.addEventListener('resize', syncMobileScrollLock);
    return () => {
      window.removeEventListener('resize', syncMobileScrollLock);
      document.documentElement.style.overflow = previousHtmlOverflow;
      document.body.style.overflow = previousBodyOverflow;
      document.documentElement.style.overscrollBehaviorY = previousOverscrollBehaviorY;
    };
  }, [mobileMenuOpen]);

  const persistAppearance = async (mode: 'auto' | 'light' | 'dark') => {
    if (!currentUser || isPlatformOperator || isImpersonatingReadOnly) return;
    try {
      const preset = getStoredThemePreset();
      const result = await updateSettings({ themePreset: preset, themeMode: mode });
      await persistThemePreferencesToCloud(preset, mode);
      HabinoAuthEngine.saveCurrentUser({ ...currentUser, themePreset: preset, themeMode: mode });
      setThemeSaveFeedback(result.savedInCloud
        ? 'ترجیح نمایش در ابر و حافظه محلی ذخیره شد.'
        : result.message);
    } catch (error) {
      setThemeSaveFeedback(error instanceof Error ? error.message : 'ذخیره ترجیح نمایش ناموفق بود.');
    }
  };

  const toggleWebTheme = () => {
    const preference = isDarkMode ? 'light' : 'dark';
    localStorage.setItem('habino_desktop_theme', preference);
    document.documentElement.classList.toggle('dark', preference === 'dark');
    document.documentElement.dataset.theme = preference;
    document.documentElement.style.colorScheme = preference;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', preference === 'dark' ? '#0B111E' : '#FFFFFF');
    window.dispatchEvent(new CustomEvent('habino-theme-change', { detail: preference }));
    void persistAppearance(preference);
  };

  const openStudiosFromKeyboard = () => {
    const trigger = document.querySelector<HTMLButtonElement>('[data-sidebar-flyout-trigger="studios"]');
    if (trigger) openSidebarFlyout('studios', trigger, true);
  };

  const canUseWorkspaceShortcuts =
    !isAdminRoute &&
    !publicInvoiceToken &&
    viewMode !== 'landing' &&
    (!isPlatformOperator || isImpersonatingReadOnly);

  const handleShortcutNavigation = (moduleId: string) => {
    if (!canUseWorkspaceShortcuts || !canShowNavModule(moduleId)) return;
    setActiveTab(moduleId);
    setRovingNavId(moduleId);
    setMobileMenuOpen(false);
  };

  useEffect(() => {
    setRovingNavId(activeTab);
  }, [activeTab]);

  const launchFrequentTool = (toolId: string) => {
    if (!canUseWorkspaceShortcuts) return;
    if (toolId === 'action_new_invoice') {
      if (!canShowNavModule('invoices')) return;
      setActiveTab('invoices');
      setRovingNavId('invoices');
      setMobileMenuOpen(false);
      if (!isImpersonatingReadOnly) {
        setPendingNewInvoiceRequest(request => (request || 0) + 1);
      }
      return;
    }
    if (toolId === 'action_new_check') {
      if (!canShowNavModule('checks')) return;
      setActiveTab('checks');
      setRovingNavId('checks');
      setMobileMenuOpen(false);
      if (!isImpersonatingReadOnly) {
        setPendingNewCheckRequest(request => (request || 0) + 1);
      }
      return;
    }
    if (toolId === 'action_new_transaction') {
      if (!canShowNavModule('transactions')) return;
      setActiveTab('transactions');
      setRovingNavId('transactions');
      setMobileMenuOpen(false);
      if (!isImpersonatingReadOnly) {
        setPendingNewTransactionRequest(request => (request || 0) + 1);
      }
      return;
    }
    handleShortcutNavigation(toolId);
  };

  useGlobalFormEnterNavigation(canUseWorkspaceShortcuts);

  const shortcuts = useAccountingShortcuts({
    enabled: canUseWorkspaceShortcuts,
    onNavigate: handleShortcutNavigation,
    onToggleTheme: toggleWebTheme,
    onNewInvoice: () => {
      if (!currentUser || isImpersonatingReadOnly) return;
      setPendingNewInvoiceRequest(request => (request || 0) + 1);
    },
    onEscape: () => {
      const visibleDialogs = Array.from(
        document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]')
      ).filter(dialog => dialog.getClientRects().length > 0);
      const topDialog = visibleDialogs[visibleDialogs.length - 1];
      const closeButton = topDialog?.querySelector<HTMLButtonElement>(
        '[data-modal-close], [aria-label*="بستن"], [aria-label*="Close"]'
      );
      if (closeButton) {
        closeButton.click();
        return;
      }
      if (loginModalOpen) setLoginModalOpen(false);
      else if (upgradeModalOpen) setUpgradeModalOpen(false);
      else if (mobileMenuOpen) setMobileMenuOpen(false);
    },
    onOpenStudios: openStudiosFromKeyboard
  });

  useEffect(() => {
    const preference = currentUser?.themePreset;
    applyThemePreset(isThemePresetId(preference) ? preference : getStoredThemePreset());
    const mode = currentUser?.themeMode;
    if (mode === 'light' || mode === 'dark' || mode === 'auto') {
      localStorage.setItem('habino_desktop_theme', mode);
      const systemDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
      const hour = new Date().getHours();
      const isDark = mode === 'dark' || (mode === 'auto' && (systemDark || hour >= 19 || hour < 7));
      document.documentElement.classList.toggle('dark', isDark);
      document.documentElement.dataset.theme = isDark ? 'dark' : 'light';
      document.documentElement.style.colorScheme = isDark ? 'dark' : 'light';
      window.dispatchEvent(new CustomEvent('habino-theme-change', { detail: mode }));
    }
  }, [currentUser?.id]);

  const hasActiveSubscription = activeTenant?.subscription?.status === 'active';
  const isTrial = !hasActiveSubscription && (activeTenant?.subscription?.status === 'trial' || license.tier === 'trial');
  const computedTrialRemaining = activeTenant?.subscription?.trialEndsAt && Number.isFinite(Date.parse(activeTenant.subscription.trialEndsAt))
    ? Math.max(0, Math.ceil((Date.parse(activeTenant.subscription.trialEndsAt) - Date.now()) / 86_400_000))
    : (activeTenant?.subscription?.trialDaysRemaining ?? 30);
  const trialDaysRemaining = computedTrialRemaining;
  const isSuspended = !isPlatformOperator && (Boolean(activeTenant?.subscription?.isSuspended) || (isTrial && trialDaysRemaining <= 0));
  const currentOrigin = typeof window !== 'undefined' ? new URL(window.location.href) : null;
  const isLanIpOrigin = !!currentOrigin && /^(10(?:\.\d{1,3}){3}|192\.168(?:\.\d{1,3}){2}|172\.(?:1[6-9]|2\d|3[01])(?:\.\d{1,3}){2})$/.test(currentOrigin.hostname);
  const stableLocalOrigin = isLanIpOrigin && currentOrigin
    ? `${currentOrigin.protocol}//localhost${currentOrigin.port ? `:${currentOrigin.port}` : ''}/`
    : '';

  const handleToggleViewMode = (mode: 'landing' | 'desktop' | 'classic') => {
    const effectiveMode = mode === 'desktop' && !ENABLE_OS_DESKTOP ? 'classic' : mode;
    setViewMode(effectiveMode);
    localStorage.setItem('habino_view_mode', effectiveMode);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (effectiveMode === 'landing') {
        url.searchParams.set('view', 'landing');
      } else if (url.searchParams.get('view') === 'landing') {
        url.searchParams.delete('view');
      }
      window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
    }
  };

  const openSidebarFlyout = (
    menu: 'reports' | 'settings' | 'studios' | 'ledger',
    trigger: HTMLButtonElement,
    moveFocus = false
  ) => {
    if (flyoutCloseTimeoutRef.current !== null) {
      window.clearTimeout(flyoutCloseTimeoutRef.current);
      flyoutCloseTimeoutRef.current = null;
    }
    const rect = trigger.getBoundingClientRect();
    const maxTop = Math.max(8, window.innerHeight - 440);
    const sidebarRect = sidebarRef.current?.getBoundingClientRect();
    const expandedSidebarLeft = sidebarRect
      ? sidebarRect.right - (isDesktopSidebarExpanded ? 224 : 72)
      : rect.left - 224;
    setFlyoutPosition({
      left: Math.max(8, expandedSidebarLeft - 288),
      top: Math.min(Math.max(8, rect.top), maxTop)
    });
    flyoutTriggerRef.current = trigger;
    flyoutFocusRequestedRef.current = moveFocus;
    setActiveFlyout(menu);
  };

  const closeSidebarFlyout = () => {
    if (flyoutCloseTimeoutRef.current !== null) {
      window.clearTimeout(flyoutCloseTimeoutRef.current);
      flyoutCloseTimeoutRef.current = null;
    }
    setActiveFlyout(null);
  };

  const scheduleSidebarFlyoutClose = () => {
    if (flyoutCloseTimeoutRef.current !== null) {
      window.clearTimeout(flyoutCloseTimeoutRef.current);
    }
    flyoutCloseTimeoutRef.current = window.setTimeout(() => {
      flyoutCloseTimeoutRef.current = null;
      setActiveFlyout(null);
    }, 135);
  };

  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    const main = document.querySelector<HTMLElement>('main');
    if (main && main.scrollHeight > main.clientHeight) main.scrollTop = 0;
  }, [activeTab, reportsSubTab, settingsSubTab, ledgerSubTab, viewMode]);

  useEffect(() => {
    if (!activeFlyout) return;

    const isWithinFlyout = (target: EventTarget | null) =>
      target instanceof Node && (
        flyoutPanelRef.current?.contains(target) ||
        mobileFlyoutRef.current?.contains(target) ||
        flyoutTriggerRef.current?.contains(target)
      );
    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (!isWithinFlyout(event.target)) closeSidebarFlyout();
    };
    const closeOnOutsideFocus = (event: FocusEvent) => {
      if (!isWithinFlyout(event.target)) closeSidebarFlyout();
    };
    const handleFlyoutKeyboard = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      event.stopPropagation();
      const trigger = flyoutTriggerRef.current;
      closeSidebarFlyout();
      if (trigger) {
        suppressFlyoutFocusRef.current = true;
        trigger.focus({ preventScroll: true });
        window.setTimeout(() => {
          suppressFlyoutFocusRef.current = false;
        }, 0);
      }
    };
    const closeOnResize = () => setActiveFlyout(null);

    document.addEventListener('pointerdown', closeOnOutsidePointer, true);
    document.addEventListener('focusin', closeOnOutsideFocus, true);
    document.addEventListener('keydown', handleFlyoutKeyboard, true);
    window.addEventListener('resize', closeOnResize);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsidePointer, true);
      document.removeEventListener('focusin', closeOnOutsideFocus, true);
      document.removeEventListener('keydown', handleFlyoutKeyboard, true);
      window.removeEventListener('resize', closeOnResize);
      if (flyoutCloseTimeoutRef.current !== null) {
        window.clearTimeout(flyoutCloseTimeoutRef.current);
        flyoutCloseTimeoutRef.current = null;
      }
    };
  }, [activeFlyout]);

  useEffect(() => {
    if (!activeFlyout || !flyoutFocusRequestedRef.current) return;
    flyoutFocusRequestedRef.current = false;
    const panel = window.innerWidth < 1024 ? mobileFlyoutRef.current : flyoutPanelRef.current;
    panel?.querySelector<HTMLButtonElement>('[role="menuitem"], button')
      ?.focus({ preventScroll: true });
  }, [activeFlyout]);

  const wasImpersonatingRef = useRef(impersonationSession?.isActive === true);
  const switchedAccountFromAdminRef = useRef(false);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    if (!navigator.serviceWorker.controller) return;
    let reloaded = false;
    const handleControllerChange = () => {
      if (reloaded) return;
      reloaded = true;
      window.location.reload();
    };
    navigator.serviceWorker.addEventListener('controllerchange', handleControllerChange);
    return () => navigator.serviceWorker.removeEventListener('controllerchange', handleControllerChange);
  }, []);

  useEffect(() => {
    const isImpersonating = impersonationSession?.isActive === true;
    if (wasImpersonatingRef.current && !isImpersonating && isPlatformOperator) {
      setHasDismissedAdminRoute(false);
    }
    wasImpersonatingRef.current = isImpersonating;
  }, [isPlatformOperator, impersonationSession?.isActive]);

  const navigateToAdminRoute = () => {
    setHasDismissedAdminRoute(false);
    if (typeof window !== 'undefined' && !checkIsAdminUrl()) {
      window.history.pushState({}, '', '/admin');
    }
    setIsAdminRoute(true);
    setActiveTab('admin_panel');
    handleToggleViewMode('classic');
  };

  const navigateToWorkspaceRoute = (targetMode: 'classic' | 'landing' = currentUser ? 'classic' : 'landing') => {
    if (typeof window !== 'undefined') {
      window.history.replaceState({}, '', '/');
    }
    setIsAdminRoute(false);
    setActiveTab('dashboard');
    handleToggleViewMode(targetMode);
  };

  useEffect(() => {
    if (!isAdminRoute || !currentUser || isPlatformOperator) return;
    const delayMs = switchedAccountFromAdminRef.current ? 0 : 1800;
    switchedAccountFromAdminRef.current = false;
    const redirectTimer = window.setTimeout(() => {
      navigateToWorkspaceRoute('classic');
    }, delayMs);
    return () => window.clearTimeout(redirectTimer);
  }, [isAdminRoute, currentUser?.id, isPlatformOperator]);

  const hasAuthCallbackInUrl = typeof window !== 'undefined' && (() => {
    const searchParams = new URLSearchParams(window.location.search);
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const authType = searchParams.get('auth') || searchParams.get('type') || hashParams.get('type');
    return authType === 'recovery' || authType === 'invite' || searchParams.has('code') || hashParams.has('access_token');
  })();

  useEffect(() => {
    if (!isPlatformOperator || isAdminRoute || impersonationSession?.isActive || hasAuthCallbackInUrl) return;
    navigateToAdminRoute();
  }, [isPlatformOperator, isAdminRoute, impersonationSession?.isActive, hasAuthCallbackInUrl]);

  // If a public link token is present in the URL, render Public Invoice View directly (No login required)
  if (publicInvoiceToken) {
    return (
      <Suspense fallback={<PageSkeleton className="min-h-screen" label="در حال بارگذاری صورت‌حساب آنلاین..." />}>
        <PublicInvoiceView
          token={publicInvoiceToken}
          onBackToApp={() => {
            const url = new URL(window.location.href);
            url.searchParams.delete('invoice_token');
            url.searchParams.delete('token');
            url.searchParams.delete('share_token');
            window.history.pushState({}, '', url.pathname);
            setPublicInvoiceToken(null);
          }}
        />
      </Suspense>
    );
  }

  if (isPlatformOperator && !isAdminRoute && !impersonationSession?.isActive && !hasAuthCallbackInUrl) {
    return <div className="flex min-h-screen items-center justify-center text-sm text-slate-600" dir="rtl">در حال ورود به کنسول مدیریت...</div>;
  }

  if (isAdminRoute) {
    const leaveAdminRoute = () => {
      if (isPlatformOperator && !impersonationSession?.isActive) {
        setHasDismissedAdminRoute(false);
        return;
      }
      setHasDismissedAdminRoute(true);
      navigateToWorkspaceRoute(currentUser ? 'classic' : 'landing');
    };
    const enterTenantPreview = () => {
      if (!impersonationSession?.isActive) return;
      setHasDismissedAdminRoute(true);
      navigateToWorkspaceRoute('classic');
    };
    if (isPlatformOperator) {
      return (
        <div className="min-h-screen bg-slate-50">
          <PlatformImpersonationBanner
            onShowTenantPreview={enterTenantPreview}
            onBackToAdmin={navigateToAdminRoute}
          />
          <Suspense fallback={<PageSkeleton label="در حال بارگذاری کنسول مدیریت..." />}>
            <HabinoAdminPanel
              onExitAdmin={impersonationSession?.isActive ? leaveAdminRoute : undefined}
              onEnterTenantPreview={enterTenantPreview}
              onOpenLogin={() => {
                switchedAccountFromAdminRef.current = true;
                setLoginModalInitialMode('login');
                setLoginModalOpen(true);
              }}
              onLogout={() => {
                void logout().finally(() => {
                  setHasDismissedAdminRoute(true);
                  navigateToWorkspaceRoute('landing');
                });
              }}
            />
          </Suspense>
          <LoginModal
            isOpen={loginModalOpen}
            initialMode={loginModalInitialMode}
            onClose={() => {
              setLoginModalOpen(false);
              setLoginModalInitialMode(undefined);
            }}
            onOpenUpgradeModal={() => setUpgradeModalOpen(true)}
          />
        </div>
      );
    }
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6" dir="rtl">
        <section className="max-w-lg rounded-2xl border border-rose-200 bg-white p-6 text-center shadow-sm">
          <h1 className="font-black text-rose-900">{currentUser ? 'دسترسی به کنسول مدیریت مجاز نیست' : 'برای ورود به کنسول ابتدا وارد شوید'}</h1>
          <p className="mt-2 text-sm leading-6 text-slate-600">پنل مدیریت فقط برای سوپرادمین و کارشناسان احراز‌شدهٔ پشتیبانی هابینو در دسترس است.</p>
          <button type="button" onClick={leaveAdminRoute} className="mt-4 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white">بازگشت به فضای کار</button>
          {!currentUser && (
            <LoginModal isOpen={true} onClose={leaveAdminRoute} onOpenUpgradeModal={() => setUpgradeModalOpen(true)} />
          )}
        </section>
      </div>
    );
  }

  if (viewMode === 'landing') {
    return (
      <>
        <HabinoLandingPage
          onEnterAccounting={(module, targetMode = ENABLE_OS_DESKTOP ? 'desktop' : 'classic') => {
            if (module) setActiveTab(module);
            handleToggleViewMode(targetMode);
          }}
          onOpenLogin={() => setLoginModalOpen(true)}
        />
        <LoginModal
          isOpen={loginModalOpen}
          initialMode={loginModalInitialMode}
          onClose={() => {
            setLoginModalOpen(false);
            setLoginModalInitialMode(undefined);
          }}
          onOpenUpgradeModal={() => setUpgradeModalOpen(true)}
        />
        <UpgradeModal isOpen={upgradeModalOpen} onClose={() => setUpgradeModalOpen(false)} />
      </>
    );
  }

  if (ENABLE_OS_DESKTOP && viewMode === 'desktop') {
    return (
      <>
        {stableLocalOrigin && <StableLocalPwaNotice stableLocalOrigin={stableLocalOrigin} />}
        <Suspense fallback={<PageSkeleton className="min-h-screen" label="در حال بارگذاری میزکار دسکتاپ..." />}>
          <HabinoDesktop
            onSwitchToClassicView={() => handleToggleViewMode('classic')}
            onSwitchToLandingView={() => handleToggleViewMode('landing')}
            onBackToAdmin={navigateToAdminRoute}
          />
          <UpgradeModal isOpen={upgradeModalOpen} onClose={() => setUpgradeModalOpen(false)} />
        </Suspense>
      </>
    );
  }

  // ۱. هسته اصلی عملیات مالی و حسابداری هابینو (Core Operations V1.0)
  const coreNavItems = [
    { id: 'dashboard', label: 'داشبورد', icon: LayoutDashboard },
    { id: 'invoices', label: 'صدور فاکتور', icon: FileText },
    { id: 'checks', label: 'چک‌های صیادی', icon: CreditCard },
    { id: 'installments', label: 'اقساط', icon: Layers },
    { id: 'transactions', label: 'تراکنش‌ها', icon: ArrowLeftRight },
    { id: 'clients', label: 'طرف‌های حساب', icon: Users },
    { id: 'payroll', label: 'حقوق و دستمزد و بیمه', icon: HandCoins },
    { id: 'inventory', label: 'انبار', icon: Warehouse },
    { id: 'banks', label: 'بانک‌ها و صندوق', icon: Landmark },
    { id: 'projects', label: 'پروژه‌ها و مناقصات', icon: FolderKanban },
    { id: 'ledger', label: 'مالی و حسابداری', icon: BookOpen },
    { id: 'equity', label: 'سرمایه و شرکا', icon: Scale },
    { id: 'reports', label: 'صورت‌های مالی و تراز', icon: BarChart3 },
  ];

  // ۲. مرکز افزونه‌ها و لایسنسینگ ماژولار (Modular Hub & License)
  const modularHubItems = [
    { id: 'hub', label: 'مرکز افزونه‌ها (Hub)', icon: Grid, badge: 'فروشگاه ماژولار' },
    { id: 'license', label: 'مدیریت لایسنس و اشتراک', icon: Key },
  ];

  // ۳. ابزارها و تنظیمات عمومی (Tools & Settings)
  const settingsNavItems = [
    { id: 'settings', label: 'تنظیمات سیستم', icon: SettingsIcon },
    { id: 'backup', label: 'پشتیبان‌گیری محلی و ابری', icon: Database },
    { id: 'user_management', label: 'مدیریت کاربران و نقش‌ها', icon: ShieldCheck },
  ];

  const crmNavItems = [
    { id: 'crm', label: 'CRM و گفت‌وگوی داخلی', icon: MessageSquare }
  ];
  const visibleCrmNavItems = crmNavItems.filter(item => canShowNavModule(item.id));
  const visibleCoreNavItems = coreNavItems.filter(item => canShowNavModule(item.id));
  const visibleModularHubItems = currentUser?.role === 'tenant_owner'
    ? modularHubItems.filter(item => canShowNavModule(item.id))
    : [];
  const visibleSettingsNavItems = settingsNavItems.filter(item => canShowNavModule(item.id));
  const canAccessPersonalSettings = Boolean(
    currentUser &&
    !isPlatformOperator &&
    activeTenant?.id !== 'all'
  );

  // ۴. افزونه‌ها و استودیوهای پیشرفته تخصصی (Advanced Studios & Add-ons)
  const advancedStudioItems = [
    { id: 'barcode_scanner', label: 'استودیو بارکدخوان و POS', icon: ScanLine, tag: 'افزونه' },
    { id: 'synapse', label: 'هوش صوتی سیناپس', icon: Bot, tag: 'افزونه' },
    { id: 'analytics', label: 'داشبورد تحلیلی نقدینگی', icon: BarChart3, tag: 'تحلیلی' }
  ];
  const visibleAdvancedStudioItems = advancedStudioItems.filter(item =>
    !PLATFORM_ONLY_MODULES.has(item.id) &&
    !FUTURE_RELEASE_MODULES.has(item.id) &&
    !ISOLATED_ENGINEERING_MODULES.has(item.id) &&
    canShowNavModule(item.id)
  );

  const reportAccordionSubItems: Array<{
    id: 'pnl' | 'trial_balance' | 'balance_sheet' | 'ratios' | 'installments';
    domId?: string;
    label: string;
  }> = [
    { id: 'pnl', domId: 'tab-btn-pnl', label: 'صورت سود و زیان (P&L)' },
    { id: 'trial_balance', domId: 'tab-btn-trial-balance', label: 'تراز آزمایشی ۴ ستونی' },
    { id: 'balance_sheet', domId: 'tab-btn-balance-sheet', label: 'ترازنامه استاندارد' },
    { id: 'ratios', domId: 'tab-btn-ratios', label: 'نسبت‌های مالی و تحلیل' },
    { id: 'installments', label: 'گزارش تفصیلی اقساط' }
  ];

  const settingsAccordionSubItems: Array<{
    id: 'business' | 'invoices' | 'security' | 'pos_survey' | 'support' | 'audit';
    label: string;
  }> = [
    { id: 'business', label: 'مشخصات کسب‌وکار و مالیات' },
    { id: 'invoices', label: 'قالب‌ها و توضیحات فاکتور' },
    { id: 'security', label: 'امنیت و کلمه عبور' },
    ...(!isPlatformOperator && activeTenant?.id !== 'all'
      ? [
          { id: 'pos_survey' as const, label: 'اطلاعات پوز بانکی' },
          { id: 'support' as const, label: 'پشتیبانی و گفت‌وگو' }
        ]
      : []),
    { id: 'audit', label: 'لاگ‌های امنیتی و فعالیت' }
  ];

  const selectFlyoutSubItem = (menu: 'reports' | 'settings' | 'studios' | 'ledger', subId: string) => {
    if (menu === 'reports') {
      const report = reportAccordionSubItems.find(sub => sub.id === subId);
      if (!report) return;
      setReportsSubTab(report.id);
    } else if (menu === 'settings') {
      const setting = settingsAccordionSubItems.find(sub => sub.id === subId);
      if (!setting) return;
      setSettingsSubTab(setting.id);
    } else if (menu === 'ledger') {
      const validLedgerTabs: LedgerViewId[] = [
        'overview', 'manual', 'chart', 'journal', 'ledger', 'tafsili', 'trial',
        'contacts', 'closing', 'ocr', 'verification'
      ];
      if (!validLedgerTabs.includes(subId as LedgerViewId)) return;
      if (['ocr', 'verification'].includes(subId) && !isPlatformAdmin) return;
      setLedgerSubTab(subId as LedgerViewId);
    } else {
      if (!visibleAdvancedStudioItems.some(item => item.id === subId)) return;
    }
    setActiveTab(menu === 'studios' ? subId : menu === 'ledger' ? 'ledger' : menu);
    setActiveFlyout(null);
    setMobileMenuOpen(false);
  };

  const ledgerAccordionSubItems: Array<{ id: LedgerViewId; domId?: string; label: string }> = [
    { id: 'overview', label: 'داشبورد و میانبرهای مالی' },
    ...(!isImpersonatingReadOnly && currentUser?.role !== 'tenant_auditor'
      ? [{ id: 'manual' as const, domId: 'create-journal-entry-btn', label: 'صدور سند حسابداری دستی' }]
      : []),
    { id: 'journal', label: 'دفتر روزنامه ترتیبی' },
    { id: 'ledger', label: 'دفتر کل حساب‌ها' },
    { id: 'tafsili', label: 'تفصیلی شناور' },
    { id: 'trial', label: 'تراز آزمایشی (۲، ۴، ۶ ستونی)' },
    { id: 'contacts', label: 'مرور طرف‌های حساب' },
    { id: 'chart', label: 'سرفصل‌های سه‌سطحی (کدینگ حساب‌ها)' },
    ...(!isImpersonatingReadOnly && currentUser?.role !== 'tenant_auditor'
      ? [{ id: 'closing' as const, label: 'بستن حساب‌ها و سال مالی' }]
      : []),
    ...(isPlatformAdmin
      ? [
          { id: 'ocr' as const, label: 'اتوماسیون و OCR اسناد' },
          { id: 'verification' as const, label: 'آزمون خودکار تراز و دفتر کل' }
        ]
      : [])
  ];

  const activeFlyoutSubItems: Array<{ id: string; label: string; domId?: string }> =
    activeFlyout === 'reports'
      ? reportAccordionSubItems
      : activeFlyout === 'settings'
        ? settingsAccordionSubItems
        : activeFlyout === 'ledger'
          ? ledgerAccordionSubItems
          : visibleAdvancedStudioItems;
  const activeFlyoutTitle = activeFlyout === 'reports'
    ? 'صورت‌های مالی و تراز'
    : activeFlyout === 'settings'
      ? 'تنظیمات سیستم'
      : activeFlyout === 'ledger'
        ? 'مالی و حسابداری'
        : 'استودیوها و افزونه‌ها';

  const visibleNavIds = [
    ...visibleCoreNavItems.map(item => item.id),
    ...visibleCrmNavItems.map(item => item.id),
    ...visibleModularHubItems.map(item => item.id),
    ...visibleSettingsNavItems.map(item => item.id),
    ...(canAccessPersonalSettings ? ['profile'] : []),
    'studios-toggle',
    ...(activeFlyout === 'studios' ? visibleAdvancedStudioItems.map(item => item.id) : [])
  ];
  const effectiveRovingNavId = visibleNavIds.includes(rovingNavId)
    ? rovingNavId
    : (visibleNavIds[0] || 'dashboard');
  const activeModuleTitleFa =
    activeTab === 'profile'
      ? 'پروفایل و امنیت حساب من'
      : coreNavItems.find(i => i.id === activeTab)?.label ||
        crmNavItems.find(i => i.id === activeTab)?.label ||
        modularHubItems.find(i => i.id === activeTab)?.label ||
        settingsNavItems.find(i => i.id === activeTab)?.label ||
        advancedStudioItems.find(i => i.id === activeTab)?.label ||
        activeTab;

  const forceReloginFromEmergencyLock = () => {
    sessionStorage.removeItem('habino_emergency_locked');
    sessionStorage.removeItem('habino_emergency_lock_attempts');
    setEmergencyLocked(false);
    setLockPinUnlock('');
    setLockPinMatched(false);
    setLockPinError('');
    setLockFailedAttempts(0);
    lastWrongFullPinRef.current = '';
    void logout().finally(() => {
      setHasDismissedAdminRoute(true);
      navigateToWorkspaceRoute('landing');
      setLoginModalInitialMode('login');
      setLoginModalOpen(true);
    });
  };

  const activateEmergencyLock = () => {
    sessionStorage.removeItem('habino_emergency_lock_attempts');
    setEmergencyLocked(true);
    setLockPinUnlock('');
    setLockPinMatched(false);
    setLockPinError('');
    setLockFailedAttempts(0);
    lastWrongFullPinRef.current = '';
    void recordSystemAuditEvent({
      action: 'EMERGENCY_DESKTOP_LOCKED',
      tenantId: activeTenant?.id || null,
      resourceType: 'session',
      outcome: 'started'
    });
  };
  activateEmergencyLockRef.current = activateEmergencyLock;

  const unlockEmergencyLock = async (pinOverride?: string) => {
    const candidatePin = pinOverride ?? lockPinUnlock;
    const storedPinHash = sessionStorage.getItem('habino_emergency_pin_hash');
    if (!storedPinHash) {
      forceReloginFromEmergencyLock();
      return;
    }
    if (!candidatePin) {
      setLockPinError('پین ورود را وارد کنید.');
      lockPinInputRef.current?.focus();
      return;
    }
    const suppliedHash = await hashEmergencyPin(candidatePin);
    if (suppliedHash !== storedPinHash) {
      const nextAttempts = lockFailedAttempts + 1;
      setLockPinUnlock('');
      setLockPinMatched(false);
      lastWrongFullPinRef.current = '';
      if (nextAttempts >= 5) {
        forceReloginFromEmergencyLock();
        return;
      }
      setLockFailedAttempts(nextAttempts);
      setLockPinError(`پین نامعتبر است (${nextAttempts} از ۵ تلاش مجاز).`);
      lockPinInputRef.current?.focus();
      return;
    }
    sessionStorage.removeItem('habino_emergency_lock_attempts');
    setEmergencyLocked(false);
    setLockPinUnlock('');
    setLockPinMatched(false);
    setLockPinError('');
    setLockFailedAttempts(0);
    lastWrongFullPinRef.current = '';
    void recordSystemAuditEvent({
      action: 'EMERGENCY_DESKTOP_UNLOCKED',
      tenantId: activeTenant?.id || null,
      resourceType: 'session',
      outcome: 'succeeded'
    });
  };
  unlockEmergencyLockRef.current = unlockEmergencyLock;

  if (emergencyLocked) {
    const pinConfigured = Boolean(sessionStorage.getItem('habino_emergency_pin_hash'));
    const displayUserName = currentUser?.fullName || currentUser?.email || 'کاربر هابینو';
    return (
      <div className="fixed inset-0 z-[200] grid place-items-center bg-slate-950 px-4 text-white" dir="rtl" data-emergency-lock>
        <section role="dialog" aria-modal="true" aria-label="قفل اضطراری میز" className="w-full max-w-sm rounded-3xl border border-white/10 bg-slate-900 p-6 shadow-2xl">
          <div className="mx-auto mb-3 grid h-16 w-16 place-items-center overflow-hidden rounded-full border border-white/15 bg-white/10 text-xl font-black text-white">
            {currentUser?.avatarUrl ? (
              <img src={currentUser.avatarUrl} alt={displayUserName} className="h-full w-full object-cover" />
            ) : (
              <span>{displayUserName.trim().charAt(0)}</span>
            )}
          </div>
          <h1 className="text-center text-base font-black">{displayUserName}</h1>
          <p className="mt-1 flex items-center justify-center gap-1.5 text-center text-xs text-slate-300">
            <Lock className="h-3.5 w-3.5 text-rose-300" />
            <span>
              {pinConfigured
                ? 'میز کار موقتاً قفل شد · برای بازگشت سریع، پین را وارد کنید'
                : 'میز کار قفل شد · برای ادامه با رمز عبور حساب وارد شوید'}
            </span>
          </p>
          {pinConfigured ? (
            <div className="mt-5 space-y-3">
              <div className="relative">
                <input
                  ref={lockPinInputRef}
                  type="password"
                  inputMode="numeric"
                  maxLength={8}
                  autoFocus
                  autoComplete="off"
                  value={lockPinUnlock}
                  onChange={event => {
                    const digits = event.target.value.replace(/\D/g, '').slice(0, 8);
                    setLockPinUnlock(digits);
                    if (lockPinError && digits.length > 0) setLockPinError('');
                  }}
                  onKeyDown={event => { if (event.key === 'Enter') void unlockEmergencyLock(); }}
                  placeholder="پین ورود (۴ تا ۸ رقم)"
                  aria-label="پین بازگشایی میز"
                  className={`h-12 w-full rounded-xl border bg-slate-950 px-10 text-center text-base tracking-[0.45em] transition-colors focus:outline-none focus:ring-2 focus:ring-emerald-400/40 ${
                    lockPinMatched ? 'border-emerald-400' : lockPinError ? 'border-rose-400/70' : 'border-white/15'
                  }`}
                />
                {lockPinMatched && (
                  <CheckCircle2
                    aria-label="پین تایید شد"
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-emerald-400"
                  />
                )}
              </div>
              <p className="text-center text-[11px] leading-5 text-slate-400">
                با تکمیل پین صحیح، میز بلافاصله باز می‌شود · پس از ۵ تلاش اشتباه، ورود مجدد با رمز عبور الزامی است.
              </p>
              <button
                type="button"
                onClick={forceReloginFromEmergencyLock}
                className="h-10 w-full cursor-pointer rounded-xl border border-white/15 bg-white/5 text-xs font-semibold text-slate-200 transition-colors hover:bg-white/10"
              >
                پین را فراموش کرده‌ام / ورود با رمز عبور
              </button>
            </div>
          ) : (
            <div className="mt-5 space-y-3">
              <button
                type="button"
                onClick={forceReloginFromEmergencyLock}
                className="h-11 w-full cursor-pointer rounded-xl bg-rose-600 text-xs font-bold transition-colors hover:bg-rose-500"
              >
                خروج و ورود مجدد با رمز عبور
              </button>
            </div>
          )}
          {lockPinError && <p role="alert" className="mt-3 text-center text-xs font-bold text-rose-300">{lockPinError}</p>}
        </section>
      </div>
    );
  }

  return (
    <div className={`habino-internal-theme min-h-screen flex flex-col font-sans transition-colors ${
      isDarkMode ? 'bg-[#0b161a] text-[#e7f3f1]' : 'bg-[#f6f9f9] text-[#172b33]'
    }`} dir="rtl">
      <PlatformImpersonationBanner onBackToAdmin={navigateToAdminRoute} />
      {/* Top Navbar */}
      <header className={`border-b sticky top-0 z-40 no-print ${
        isDarkMode ? 'bg-[#122329] border-[#23454c]' : 'bg-white border-[#dce8e7]'
      }`}>
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2">
          <div className="flex min-w-0 items-center gap-3 justify-self-start">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              aria-label={mobileMenuOpen ? 'بستن منوی ناوبری' : 'باز کردن منوی ناوبری'}
              aria-expanded={mobileMenuOpen}
              className="lg:hidden p-2 text-[#5a727a] hover:bg-slate-100 dark:hover:bg-[#193038] rounded-xl"
            >
              {mobileMenuOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
            </button>
            <HabinoBrandLogo className="h-15 w-15 shrink-0" variant="raster" />
          </div>

          <div className="hidden min-w-0 max-w-[30vw] text-center sm:block">
            <h1 className="truncate text-base font-bold leading-tight text-[#172b33] dark:text-white">هابینو حسابداری</h1>
            <p className="truncate text-[10px] text-[#5a727a] dark:text-[#8fb0ae]">نرم‌افزار جامع حسابداری ابری</p>
          </div>

          <div className="flex min-w-0 items-center justify-self-end gap-2">
            {isPlatformOperator && (
              <button
                type="button"
                onClick={navigateToAdminRoute}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#1e877d] hover:bg-[#187067] px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
                title="بازگشت به پنل پشتیبانی و کنسول مدیریت"
              >
                <Headphones className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">بازگشت به پنل پشتیبانی</span>
              </button>
            )}
            {!(impersonationSession?.isActive && impersonationSession.readOnly) && (
              <OutboxSyncBadge compact />
            )}
            {activeTenant && activeTenant.id !== 'all' && currentUser?.role !== 'super_admin' && (
              <NotificationBellPopover
                notifications={smartNotifications}
                onNavigate={notification => {
                  if (!canShowNavModule(notification.moduleId)) return;
                  if (notification.kind === 'crm_message' && notification.threadId) {
                    setCrmInitialThreadId(notification.threadId);
                  }
                  setActiveTab(notification.moduleId);
                }}
                seenKey={`habino_notifications_seen_${activeTenant?.id || 'none'}_${currentUser?.id || 'guest'}`}
              />
            )}
            <button
              type="button"
              onClick={toggleWebTheme}
              className={`flex h-9 w-9 items-center justify-center rounded-xl border transition-colors cursor-pointer ${
                isDarkMode
                  ? 'border-[#23454c] bg-[#162d34] text-[#d4bd70] hover:bg-[#1c3942]'
                  : 'border-[#dce8e7] bg-[#f6f9f9] text-[#5a727a] hover:bg-[#eaf2f1]'
              }`}
              title={isDarkMode ? 'فعال‌کردن حالت روز' : 'فعال‌کردن حالت شب'}
              aria-label={isDarkMode ? 'فعال‌کردن حالت روز' : 'فعال‌کردن حالت شب'}
            >
              {isDarkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            {themeSaveFeedback && (
              <span role="status" aria-live="polite" className="sr-only">{themeSaveFeedback}</span>
            )}
            {personalSettings.shortcutHints && <button
              type="button"
              onClick={() => shortcuts.setHelpOpen(true)}
              className="hidden h-9 w-9 items-center justify-center rounded-xl border border-[var(--habino-border)] bg-[var(--habino-surface)] text-[var(--habino-ink-muted)] transition-colors hover:text-[var(--habino-accent)] focus-visible:ring-2 focus-visible:ring-[var(--habino-accent)] sm:flex"
              title="راهنمای میانبرهای کیبورد"
              aria-label="نمایش راهنمای میانبرهای کیبورد"
            >
              <Keyboard className="h-4 w-4" />
            </button>}
            <button
              type="button"
              onClick={activateEmergencyLock}
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] text-[var(--habino-ink-muted)] transition-colors hover:bg-[var(--habino-surface-hover)] hover:text-[var(--habino-danger)] focus-visible:ring-2 focus-visible:ring-[var(--habino-accent)]"
              title="قفل اضطراری میز (Alt+L)"
              aria-label="قفل اضطراری میز"
            >
              <Lock className="h-4 w-4" />
            </button>
            <button
              onClick={() => {
                if (currentUser) {
                  setActiveTab('profile');
                } else {
                  setLoginModalInitialMode('login');
                  setLoginModalOpen(true);
                }
              }}
              aria-label={currentUser ? `پروفایل ${currentUser.fullName}` : 'ورود یا ثبت‌نام'}
              className="flex max-w-48 items-center gap-2 rounded-xl border border-[#dce8e7] dark:border-[#23454c] bg-white dark:bg-[#162d34] px-2.5 py-1.5 text-xs font-semibold text-[#172b33] dark:text-[#e7f3f1] transition-colors hover:bg-slate-50 dark:hover:bg-[#1c3942] cursor-pointer"
              title={currentUser ? 'پروفایل و امنیت حساب من' : 'ورود یا ثبت‌نام در سامانه'}
            >
              {currentUser ? (
                <>
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#e8f6f4] dark:bg-[#1e877d]/25 text-[11px] font-bold text-[#1e877d] dark:text-[#5fd3c6]">
                    {currentUser.fullName?.[0] || <HabinoBrandLogo className="h-7 w-7" />}
                  </div>
                  <div className="hidden min-w-0 text-right sm:block">
                    <span className="block truncate text-[11px] font-bold leading-tight">{currentUser.fullName}</span>
                    <span className="block truncate text-[9px] leading-tight text-[#5a727a] dark:text-[#8fb0ae]">
                      {activeTenant?.name || 'سازمان'}
                    </span>
                  </div>
                </>
              ) : (
                <>
                  <LogIn className="h-4 w-4 text-[#1e877d]" />
                  <span className="hidden sm:inline">ورود / ثبت‌نام</span>
                </>
              )}
            </button>
          </div>
        </div>
      </header>

      {stableLocalOrigin && <StableLocalPwaNotice stableLocalOrigin={stableLocalOrigin} />}

      {/* Account Suspension Banner (Post-Trial Expiration) */}
      {isSuspended && (
        <div className="bg-rose-50 dark:bg-rose-950/50 border-b border-rose-200 dark:border-rose-800 text-rose-950 dark:text-rose-100 px-4 py-2.5 flex items-center justify-between gap-3 text-xs no-print">
          <div className="flex items-center gap-2 max-w-5xl">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>
              <strong>دوره رایگان ۳۰ روزه این سازمان به پایان رسیده است.</strong> برای ثبت اسناد و فاکتور جدید، اشتراک را فعال کنید.
            </span>
          </div>
          <button
            onClick={() => setUpgradeModalOpen(true)}
            className="px-3.5 py-1.5 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-lg text-xs cursor-pointer shrink-0 transition-colors"
          >
            تمدید اشتراک
          </button>
        </div>
      )}

      {/* Main Container with Sidebar */}
      <div className="mx-auto flex min-h-0 w-full max-w-7xl flex-1 gap-6 px-4 py-6 sm:px-6 lg:px-8">
        {/* Sidebar Navigation */}
        {mobileMenuOpen && (
          <button
            type="button"
            aria-label="بستن منوی ناوبری"
            onClick={() => setMobileMenuOpen(false)}
            className="fixed inset-0 z-40 bg-slate-900/40 backdrop-blur-[1px] lg:hidden"
          />
        )}
        <aside
          ref={sidebarRef}
          aria-label="منوی ناوبری حسابداری"
          data-menu-engaged={shortcuts.menuNavEngaged ? 'true' : 'false'}
          data-sidebar-collapsed={!isDesktopSidebarExpanded ? 'true' : 'false'}
          onMouseEnter={() => {
            cancelSidebarHoverCollapse();
            if (window.innerWidth >= 1024 && !isSidebarLocked) setIsSidebarHoverExpanded(true);
          }}
          onMouseLeave={() => {
            if (window.innerWidth >= 1024 && !isSidebarLocked) scheduleSidebarHoverCollapse();
          }}
          onFocusCapture={() => {
            if (window.innerWidth >= 1024 && !isSidebarLocked) setIsSidebarHoverExpanded(true);
          }}
          className={`fixed inset-y-0 right-0 z-50 flex h-dvh max-h-dvh w-64 flex-col overflow-hidden bg-white dark:bg-[#122329] border-l border-[#dce8e7] dark:border-[#23454c] p-4 transition-transform lg:static lg:inset-y-auto lg:top-auto lg:self-auto lg:z-20 lg:flex lg:h-auto lg:max-h-none ${isSidebarLocked ? 'lg:w-56' : 'lg:w-[4.5rem]'} lg:shrink-0 lg:overflow-visible lg:p-0 lg:bg-transparent lg:dark:bg-transparent lg:border-none ${
            mobileMenuOpen
              ? 'translate-x-0 pointer-events-auto'
              : 'translate-x-full pointer-events-none lg:translate-x-0 lg:pointer-events-auto'
          } no-print`}
        >
          <div className="flex lg:hidden justify-between items-center mb-4 pb-2 border-b border-[#dce8e7] dark:border-[#23454c]">
            <span className="font-bold text-sm text-[#172b33] dark:text-white">منوی حسابداری</span>
            <button type="button" aria-label="بستن منو" onClick={() => setMobileMenuOpen(false)} className="p-1 text-[#5a727a]">
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="hidden lg:flex justify-center px-2 pb-2">
            <button
              type="button"
              data-sidebar-lock-toggle
              aria-label={isSidebarLocked ? 'آزادسازی و جمع‌شدن خودکار منو' : 'قفل‌کردن منو در حالت باز'}
              title={isSidebarLocked ? 'آزادسازی و جمع‌شدن خودکار منو' : 'قفل‌کردن منو در حالت باز'}
              onClick={toggleDesktopSidebarLock}
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--habino-border)] bg-[var(--habino-surface)] text-[var(--habino-ink-muted)] transition-colors hover:border-[var(--habino-accent)] hover:text-[var(--habino-accent)]"
            >
              <Pin className={`h-4 w-4 ${isSidebarLocked ? 'rotate-45' : ''}`} />
            </button>
          </div>

          {ENABLE_OS_DESKTOP && (
            <div className="mb-3 px-1">
              <button
                type="button"
                onClick={() => handleToggleViewMode('desktop')}
                className="w-full flex items-center justify-between p-2.5 rounded-xl border border-[#dce8e7] dark:border-[#23454c] bg-white dark:bg-[#122329] text-[#172b33] dark:text-white text-xs font-semibold hover:border-[#1e877d] transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2">
                  <Monitor className="w-4 h-4 text-[#1e877d]" />
                  <span>نمای دسکتاپ</span>
                </div>
              </button>
            </div>
          )}

          <nav id="accounting-sidebar-nav" dir="ltr" className={`h-auto max-h-none flex-1 min-h-0 overflow-x-hidden overflow-y-auto overscroll-contain touch-pan-y-pinch-zoom space-y-4 pb-6 lg:h-auto lg:max-h-none lg:overflow-visible lg:pb-2 ${
              !isSidebarLocked && isDesktopSidebarExpanded
                ? 'lg:absolute lg:top-12 lg:right-0 lg:z-40 lg:w-56 lg:rounded-2xl lg:border lg:border-[var(--habino-border)] lg:bg-[var(--habino-surface)] lg:p-2 lg:shadow-xl'
                : ''
            }`}
          >
            {mobileMenuOpen && activeFlyout && (
              <section
                ref={mobileFlyoutRef}
                dir="rtl"
                data-sidebar-mobile-flyout={activeFlyout}
                aria-label={`زیرمنوی ${activeFlyoutTitle}`}
                className="space-y-2"
              >
                <h3 className="px-2 pt-2 text-xs font-bold text-[var(--habino-ink-muted)]">
                  {activeFlyoutTitle}
                </h3>
                {activeFlyoutSubItems.map(sub => (
                  <button
                    key={sub.id}
                    type="button"
                    id={sub.domId}
                    data-settings-subtab={activeFlyout === 'settings' ? sub.id : undefined}
                    onClick={() => {
                      selectFlyoutSubItem(activeFlyout, sub.id);
                    }}
                    className="w-full rounded-xl px-3 py-2 text-right text-xs font-semibold text-[var(--habino-ink)] transition-colors hover:bg-[var(--habino-surface-hover)]"
                  >
                    {sub.label}
                  </button>
                ))}
              </section>
            )}
            <div dir="rtl">
            {/* ۱. عملیات حسابداری */}
            <div className="space-y-1">
              {isDesktopSidebarExpanded && (
                <span className="block px-3 mb-1 text-[10px] font-bold text-[#78909a]">
                  عملیات حسابداری
                </span>
              )}
              {visibleCoreNavItems.map(item => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                const isReportsItem = item.id === 'reports';
                const isLedgerItem = item.id === 'ledger';
                return (
                  <div key={item.id}>
                    <button
                      type="button"
                      onClick={event => {
                        flyoutPointerActivationRef.current = false;
                        shortcuts.engageMenuNavigation(event.currentTarget);
                        if (isReportsItem) {
                          if (window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
                            openSidebarFlyout('reports', event.currentTarget);
                          } else if (activeFlyout === 'reports') {
                            closeSidebarFlyout();
                          } else {
                            openSidebarFlyout('reports', event.currentTarget);
                          }
                          setActiveTab('reports');
                          return;
                        }
                        if (isLedgerItem) {
                          if (window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
                            openSidebarFlyout('ledger', event.currentTarget);
                          } else if (activeFlyout === 'ledger') {
                            closeSidebarFlyout();
                          } else {
                            openSidebarFlyout('ledger', event.currentTarget);
                          }
                          setActiveTab('ledger');
                          return;
                        }
                        setActiveTab(item.id);
                        closeSidebarFlyout();
                        setMobileMenuOpen(false);
                      }}
                      onKeyDown={shortcuts.handleNavigationKeyDown}
                      data-accounting-nav
                      data-sidebar-flyout-trigger={isReportsItem ? 'reports' : isLedgerItem ? 'ledger' : undefined}
                      aria-haspopup={isReportsItem || isLedgerItem ? 'menu' : undefined}
                      aria-expanded={isReportsItem ? activeFlyout === 'reports' : isLedgerItem ? activeFlyout === 'ledger' : undefined}
                      onPointerDown={() => {
                        flyoutPointerActivationRef.current = true;
                      }}
                      onPointerCancel={() => {
                        flyoutPointerActivationRef.current = false;
                      }}
                      onMouseEnter={event => {
                        if (isReportsItem && window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
                          openSidebarFlyout('reports', event.currentTarget);
                        }
                        if (isLedgerItem && window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
                          openSidebarFlyout('ledger', event.currentTarget);
                        }
                      }}
                      onMouseLeave={() => {
                        if ((isReportsItem || isLedgerItem) && window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
                          scheduleSidebarFlyoutClose();
                        }
                      }}
                      onFocus={event => {
                        setRovingNavId(item.id);
                        if (
                          (isReportsItem || isLedgerItem) &&
                          !suppressFlyoutFocusRef.current &&
                          !flyoutPointerActivationRef.current &&
                          event.currentTarget.matches(':focus-visible')
                        ) {
                          openSidebarFlyout(isReportsItem ? 'reports' : 'ledger', event.currentTarget, true);
                        }
                      }}
                      tabIndex={effectiveRovingNavId === item.id ? 0 : -1}
                      aria-current={isActive ? 'page' : undefined}
                      className={`w-full min-w-0 flex items-center ${isDesktopSidebarExpanded ? 'justify-between' : 'justify-center'} gap-2 px-3 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-[#1e877d] text-white'
                          : 'text-[#4c646c] dark:text-[#b7d0ce] hover:bg-[#e8f6f4] dark:hover:bg-[#163338] hover:text-[#1e877d]'
                      } focus-visible:ring-2 focus-visible:ring-[var(--habino-accent)] focus-visible:outline-none`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-white' : 'text-[#78909a]'}`} />
                        {isDesktopSidebarExpanded
                          ? <span className="truncate">{item.label}</span>
                          : <span className="lg:hidden">{item.label}</span>}
                      </span>
                      {isDesktopSidebarExpanded && (isReportsItem || isLedgerItem) && (
                        <ChevronLeft className={`w-3.5 h-3.5 shrink-0 ${isActive ? 'text-white/90' : 'text-[#78909a]'}`} />
                      )}
                    </button>
                  </div>
                );
              })}
            </div>

            {visibleCrmNavItems.length > 0 && (
              <div className="space-y-1 pt-2 border-t border-[#dce8e7] dark:border-[#23454c]">
                {isDesktopSidebarExpanded && (
                  <span className="block px-3 mb-1 text-[10px] font-bold text-[#78909a]">ارتباطات و پرونده‌ها</span>
                )}
                {visibleCrmNavItems.map(item => {
                  const Icon = item.icon;
                  const isActive = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={event => {
                        shortcuts.engageMenuNavigation(event.currentTarget);
                        setActiveTab(item.id);
                        closeSidebarFlyout();
                        setMobileMenuOpen(false);
                      }}
                      onKeyDown={shortcuts.handleNavigationKeyDown}
                      data-accounting-nav
                      onFocus={() => setRovingNavId(item.id)}
                      tabIndex={effectiveRovingNavId === item.id ? 0 : -1}
                      aria-current={isActive ? 'page' : undefined}
                      className={`w-full min-w-0 flex items-center ${isDesktopSidebarExpanded ? 'justify-between' : 'justify-center'} gap-2 px-3 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-[#1e877d] text-white'
                          : 'text-[#4c646c] dark:text-[#b7d0ce] hover:bg-[#e8f6f4] dark:hover:bg-[#163338] hover:text-[#1e877d]'
                      } focus-visible:ring-2 focus-visible:ring-[var(--habino-accent)] focus-visible:outline-none`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-white' : 'text-[#78909a]'}`} />
                        {isDesktopSidebarExpanded
                          ? <span className="truncate">{item.label}</span>
                          : <span className="lg:hidden">{item.label}</span>}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* ۲. افزونه‌ها و اشتراک */}
            {visibleModularHubItems.length > 0 && (
              <div className="space-y-1 pt-2 border-t border-[#dce8e7] dark:border-[#23454c]">
                {isDesktopSidebarExpanded && (
                  <span className="block px-3 mb-1 text-[10px] font-bold text-[#78909a]">
                    افزونه‌ها و اشتراک
                  </span>
                )}
                {visibleModularHubItems.map(item => {
                  const Icon = item.icon;
                  const isActive = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={event => {
                        shortcuts.engageMenuNavigation(event.currentTarget);
                        setActiveTab(item.id);
                        setMobileMenuOpen(false);
                      }}
                      onKeyDown={shortcuts.handleNavigationKeyDown}
                      data-accounting-nav
                      onFocus={() => setRovingNavId(item.id)}
                      tabIndex={effectiveRovingNavId === item.id ? 0 : -1}
                      aria-current={isActive ? 'page' : undefined}
                      className={`w-full flex items-center ${isDesktopSidebarExpanded ? 'justify-between' : 'justify-center'} px-3 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-[#1e877d] text-white'
                          : item.id === 'hub'
                          ? 'bg-white dark:bg-[#122329] text-[#172b33] dark:text-[#d0e4e2] hover:bg-[#e8f6f4] dark:hover:bg-[#163338] border border-[#dce8e7] dark:border-[#23454c]'
                          : 'text-[#4c646c] dark:text-[#b7d0ce] hover:bg-[#e8f6f4] dark:hover:bg-[#163338] hover:text-[#1e877d]'
                      } focus-visible:ring-2 focus-visible:ring-[var(--habino-accent)] focus-visible:outline-none`}
                    >
                      <div className="flex items-center gap-3">
                        <Icon className={`w-4 h-4 ${isActive ? 'text-white' : item.id === 'hub' ? 'text-[#1e877d]' : 'text-[#78909a]'}`} />
                        {isDesktopSidebarExpanded
                          ? <span>{item.label}</span>
                          : <span className="lg:hidden">{item.label}</span>}
                      </div>
                      {isDesktopSidebarExpanded && item.badge && (
                        <span className="text-[10px] font-bold text-[#1e877d] dark:text-[#5fd3c6]">
                          {item.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}

            {/* ۳. تنظیمات و نگهداری */}
            {(visibleSettingsNavItems.length > 0 || canAccessPersonalSettings) && (
              <div className="space-y-1 pt-2 border-t border-[#dce8e7] dark:border-[#23454c]">
                {isDesktopSidebarExpanded && (
                  <span className="block px-3 mb-1 text-[10px] font-bold text-[#78909a]">
                    تنظیمات و نگهداری
                  </span>
                )}
                {visibleSettingsNavItems.map(item => {
                  const Icon = item.icon;
                  const isActive = activeTab === item.id;
                  const isSettingsItem = item.id === 'settings';
                  return (
                    <div key={item.id}>
                      <button
                        type="button"
                        onClick={event => {
                          flyoutPointerActivationRef.current = false;
                          shortcuts.engageMenuNavigation(event.currentTarget);
                          if (isSettingsItem) {
                            if (window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
                              openSidebarFlyout('settings', event.currentTarget);
                            } else if (activeFlyout === 'settings') {
                              closeSidebarFlyout();
                            } else {
                              openSidebarFlyout('settings', event.currentTarget);
                            }
                            setActiveTab('settings');
                            return;
                          }
                          setActiveTab(item.id);
                          closeSidebarFlyout();
                          setMobileMenuOpen(false);
                        }}
                        onKeyDown={shortcuts.handleNavigationKeyDown}
                        data-accounting-nav
                        data-sidebar-flyout-trigger={isSettingsItem ? 'settings' : undefined}
                        aria-haspopup={isSettingsItem ? 'menu' : undefined}
                        aria-expanded={isSettingsItem ? activeFlyout === 'settings' : undefined}
                        onPointerDown={() => {
                          flyoutPointerActivationRef.current = true;
                        }}
                        onPointerCancel={() => {
                          flyoutPointerActivationRef.current = false;
                        }}
                        onMouseEnter={event => {
                          if (isSettingsItem && window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
                            openSidebarFlyout('settings', event.currentTarget);
                          }
                        }}
                        onMouseLeave={() => {
                          if (isSettingsItem && window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
                            scheduleSidebarFlyoutClose();
                          }
                        }}
                        onFocus={event => {
                          setRovingNavId(item.id);
                          if (
                            isSettingsItem &&
                            !suppressFlyoutFocusRef.current &&
                            !flyoutPointerActivationRef.current &&
                            event.currentTarget.matches(':focus-visible')
                          ) {
                            openSidebarFlyout('settings', event.currentTarget, true);
                          }
                        }}
                        tabIndex={effectiveRovingNavId === item.id ? 0 : -1}
                        aria-current={isActive ? 'page' : undefined}
                        className={`w-full flex items-center ${isDesktopSidebarExpanded ? 'justify-between' : 'justify-center'} gap-2 px-3 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-[#1e877d] text-white'
                            : 'text-[#4c646c] dark:text-[#b7d0ce] hover:bg-[#e8f6f4] dark:hover:bg-[#163338] hover:text-[#1e877d]'
                        } focus-visible:ring-2 focus-visible:ring-[var(--habino-accent)] focus-visible:outline-none`}
                      >
                        <span className="flex items-center gap-3 min-w-0">
                          <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-white' : 'text-[#78909a]'}`} />
                          {isDesktopSidebarExpanded
                            ? <span className="truncate">{item.label}</span>
                            : <span className="lg:hidden">{item.label}</span>}
                        </span>
                        {isDesktopSidebarExpanded && isSettingsItem && (
                          <ChevronLeft className={`w-3.5 h-3.5 shrink-0 ${isActive ? 'text-white/90' : 'text-[#78909a]'}`} />
                        )}
                      </button>
                    </div>
                  );
                })}
                {canAccessPersonalSettings && (
                  <button
                    type="button"
                    onClick={event => {
                      shortcuts.engageMenuNavigation(event.currentTarget);
                      setActiveTab('profile');
                      closeSidebarFlyout();
                      setMobileMenuOpen(false);
                    }}
                    onKeyDown={shortcuts.handleNavigationKeyDown}
                    data-accounting-nav
                    tabIndex={effectiveRovingNavId === 'profile' ? 0 : -1}
                    aria-current={activeTab === 'profile' ? 'page' : undefined}
                    className={`w-full flex items-center ${isDesktopSidebarExpanded ? 'justify-start' : 'justify-center'} gap-3 px-3 py-2 rounded-xl text-xs font-semibold transition-colors ${
                      activeTab === 'profile'
                        ? 'bg-[#1e877d] text-white'
                        : 'text-[#4c646c] dark:text-[#b7d0ce] hover:bg-[#e8f6f4] dark:hover:bg-[#163338] hover:text-[#1e877d]'
                    } focus-visible:ring-2 focus-visible:ring-[var(--habino-accent)] focus-visible:outline-none`}
                  >
                    <User className={`w-4 h-4 shrink-0 ${activeTab === 'profile' ? 'text-white' : 'text-[#78909a]'}`} />
                    {isDesktopSidebarExpanded ? <span>تنظیمات من</span> : <span className="lg:hidden">تنظیمات من</span>}
                  </button>
                )}
              </div>
            )}

            {/* ۴. افزونه‌های واقعی فضای مستأجر */}
            {visibleAdvancedStudioItems.length > 0 && (
              <div className="space-y-1 pt-2 border-t border-[#dcebea]/70">
                <button
                  type="button"
                  onClick={event => {
                    flyoutPointerActivationRef.current = false;
                    shortcuts.engageMenuNavigation(event.currentTarget);
                    if (window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
                      openSidebarFlyout('studios', event.currentTarget);
                    } else if (activeFlyout === 'studios') {
                      closeSidebarFlyout();
                    } else {
                      openSidebarFlyout('studios', event.currentTarget);
                    }
                  }}
                  onKeyDown={shortcuts.handleNavigationKeyDown}
                  data-accounting-nav
                  data-sidebar-flyout-trigger="studios"
                  aria-haspopup="menu"
                  aria-expanded={activeFlyout === 'studios'}
                  onPointerDown={() => { flyoutPointerActivationRef.current = true; }}
                  onPointerCancel={() => { flyoutPointerActivationRef.current = false; }}
                  onMouseEnter={event => {
                    if (window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
                      openSidebarFlyout('studios', event.currentTarget);
                    }
                  }}
                  onMouseLeave={() => {
                    if (window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
                      scheduleSidebarFlyoutClose();
                    }
                  }}
                  onFocus={event => {
                    setRovingNavId('studios-toggle');
                    if (
                      !suppressFlyoutFocusRef.current &&
                      !flyoutPointerActivationRef.current &&
                      event.currentTarget.matches(':focus-visible')
                    ) {
                      openSidebarFlyout('studios', event.currentTarget, true);
                    }
                  }}
                  tabIndex={effectiveRovingNavId === 'studios-toggle' ? 0 : -1}
                  className={`w-full flex items-center ${isDesktopSidebarExpanded ? 'justify-between' : 'justify-center'} gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-[#4c646c] dark:text-[#b7d0ce] hover:bg-[#e8f6f4] dark:hover:bg-[#163338] hover:text-[#1e877d] focus-visible:ring-2 focus-visible:ring-[var(--habino-accent)] focus-visible:outline-none`}
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <Sparkles className="w-4 h-4 shrink-0 text-[#b79a4a]" />
                    {isDesktopSidebarExpanded
                      ? <span className="truncate">استودیوها و افزونه‌ها</span>
                      : <span className="lg:hidden">استودیوها و افزونه‌ها</span>}
                  </span>
                  {isDesktopSidebarExpanded && (
                    <ChevronLeft className="w-3.5 h-3.5 shrink-0 text-[#78909a]" />
                  )}
                </button>
              </div>
            )}
            </div>
          </nav>
        </aside>

        {activeFlyout && flyoutPosition && window.innerWidth >= 1024 && createPortal(
          <div
            ref={flyoutPanelRef}
            dir="rtl"
            role="menu"
            aria-label={`زیرمنوی ${activeFlyoutTitle}`}
            data-sidebar-flyout={activeFlyout}
            className="fixed z-[60] flex max-h-[calc(100dvh-1rem)] w-72 flex-col overflow-y-auto rounded-2xl border border-[var(--habino-border)] bg-[var(--habino-surface)] text-[var(--habino-ink)] shadow-2xl"
            style={{ left: flyoutPosition.left, top: flyoutPosition.top }}
            onMouseEnter={() => {
              cancelSidebarHoverCollapse();
              if (flyoutCloseTimeoutRef.current !== null) {
                window.clearTimeout(flyoutCloseTimeoutRef.current);
                flyoutCloseTimeoutRef.current = null;
              }
            }}
            onMouseLeave={() => {
              if (window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
                scheduleSidebarFlyoutClose();
                scheduleSidebarHoverCollapse(true);
              }
            }}
          >
            <div className="flex items-center justify-between gap-3 border-b border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] p-3">
              <span className="text-xs font-bold">
                {activeFlyoutTitle}
              </span>
            </div>
            <div className="space-y-1 p-2">
              {activeFlyoutSubItems.map(sub => (
                <button
                  key={sub.id}
                  type="button"
                  role="menuitem"
                  id={sub.domId}
                  data-settings-subtab={activeFlyout === 'settings' ? sub.id : undefined}
                  aria-current={activeFlyout === 'reports'
                    ? activeTab === 'reports' && reportsSubTab === sub.id ? 'page' : undefined
                    : activeFlyout === 'settings'
                      ? activeTab === 'settings' && settingsSubTab === sub.id ? 'page' : undefined
                      : activeFlyout === 'ledger'
                        ? activeTab === 'ledger' && ledgerSubTab === sub.id ? 'page' : undefined
                        : activeTab === sub.id ? 'page' : undefined}
                  onClick={() => selectFlyoutSubItem(activeFlyout, sub.id)}
                  className="w-full rounded-xl px-3 py-2 text-right text-xs font-semibold text-[var(--habino-ink)] transition-colors hover:bg-[var(--habino-surface-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--habino-accent)]"
                >
                  {sub.label}
                </button>
              ))}
            </div>
          </div>,
          document.body
        )}

        {/* Content Area */}
        <main
          className="relative min-h-0 flex-1 w-full min-w-0"
          onMouseEnter={() => {
            if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
            closeSidebarFlyout();
            if (!isSidebarLocked) {
              cancelSidebarHoverCollapse();
              setIsSidebarHoverExpanded(false);
            }
          }}
        >
          {activeTab === 'profile' ? (
            <Suspense fallback={
              <PageSkeleton label="در حال بارگذاری پروفایل کاربر..." />
            }>
              <UserProfilePage
                onBack={() => setActiveTab('dashboard')}
                onSwitchAccount={() => {
                  setLoginModalInitialMode('login');
                  setLoginModalOpen(true);
                }}
                onLogout={() => {
                  void logout().finally(() => {
                    setActiveTab('dashboard');
                    setHasDismissedAdminRoute(true);
                    navigateToWorkspaceRoute('landing');
                  });
                }}
              />
            </Suspense>
          ) : (
          <SecurityGate
            moduleId={activeTab}
            moduleTitleFa={activeModuleTitleFa}
            onNavigate={(tab) => setActiveTab(tab)}
            onBackToAdmin={navigateToAdminRoute}
            onOpenLoginModal={() => setLoginModalOpen(true)}
            onOpenLicenseModal={() => setUpgradeModalOpen(true)}
          >
            <Suspense fallback={
              <PageSkeleton label="در حال بارگذاری ماژول تخصصی..." />
            }>
              {activeTab === 'dashboard' && (
                <Dashboard
                  onNavigate={(tab) => setActiveTab(tab)}
                  onLaunchFrequentTool={launchFrequentTool}
                />
              )}
              {activeTab === 'analytics' && <FinancialAnalyticsDashboard onNavigateToModule={(mod) => setActiveTab(mod)} />}
              {activeTab === 'hub' && <AppHub onSelectModule={(mod) => setActiveTab(mod)} />}
              {activeTab === 'invoices' && (
                <Invoices
                  newInvoiceRequest={pendingNewInvoiceRequest}
                  onNewInvoiceRequestHandled={request => {
                    setPendingNewInvoiceRequest(current => current === request ? null : current);
                  }}
                />
              )}
              {activeTab === 'crm' && currentUser && (
                <TenantCrm
                  tenantId={activeTenant?.id || currentUser.tenantId}
                  initialReference={crmInitialReference}
                  initialThreadId={crmInitialThreadId}
                  onInitialReferenceConsumed={() => setCrmInitialReference(null)}
                  onThreadRead={handleCrmThreadRead}
                />
              )}
              {activeTab === 'checks' && (
                <Checks
                  newCheckRequest={pendingNewCheckRequest}
                  onNewCheckRequestHandled={request => {
                    setPendingNewCheckRequest(current => current === request ? null : current);
                  }}
                />
              )}
              {activeTab === 'installments' && <Installments />}
              {activeTab === 'transactions' && (
                <Transactions
                  newTransactionRequest={pendingNewTransactionRequest}
                  onNewTransactionRequestHandled={request => {
                    setPendingNewTransactionRequest(current => current === request ? null : current);
                  }}
                />
              )}
              {activeTab === 'clients' && <Clients onNavigateToPayroll={() => setActiveTab('payroll')} />}
              {activeTab === 'inventory' && <Inventory />}
              {activeTab === 'barcode_scanner' && (
                <BarcodeScannerStudio
                  onNavigateToInvoice={() => setActiveTab('invoices')}
                  onNavigateToInventory={() => setActiveTab('inventory')}
                  onNavigateToChecks={(prefilledSayad) => {
                    if (prefilledSayad) {
                      localStorage.setItem('habino_pending_sayad_qr', JSON.stringify(prefilledSayad));
                    }
                    setActiveTab('checks');
                  }}
                />
              )}
              {activeTab === 'banks' && <Banks />}
              {activeTab === 'projects' && <FinancialProjects />}
              {activeTab === 'did_protocol' && <DecentralizedIdStudio />}
              {activeTab === 'open_commerce' && <OpenCommerceStudio />}
              {activeTab === 'payroll' && <PayrollStudio />}
              {activeTab === 'ledger' && (
                <Ledger
                  initialSubTab={ledgerSubTab}
                  openJournalModalNonce={openJournalModalNonce}
                  onViewChange={setLedgerSubTab}
                />
              )}
              {activeTab === 'equity' && <EquityCapitalManagement />}
              {activeTab === 'reports' && (
                <Reports
                  activeTab={reportsSubTab}
                  onTabChange={setReportsSubTab}
                  hideInnerTabs
                />
              )}
              {activeTab === 'synapse' && <SynapseVoiceChat />}
              {activeTab === 'diagnostics' && <DiagnosticModule />}
              {activeTab === 'pre_launch_qa' && <PreLaunchAcceptanceStudio />}
              {activeTab === 'accounting_verification' && <AccountingVerificationStudio standalone={true} />}
              {activeTab === 'stress_test' && <StressTestEngineStudio standalone={true} />}
              {activeTab === 'agents_studio' && <LiveAgentDiagnosticStudio />}
              {activeTab === 'admin_panel' && <HabinoAdminPanel />}
              {activeTab === 'user_management' && <UserManagementView />}
              {activeTab === 'tenant_isolation' && <TenantIsolationVerificationStudio />}
              {activeTab === 'license' && <LicenseManager />}
              {activeTab === 'backup' && <BackupManager />}
              {activeTab === 'roadmap' && <RoadmapStudio />}
              {activeTab === 'settings' && (
                <Settings
                  onClose={() => setActiveTab('dashboard')}
                  activeSubTab={settingsSubTab}
                  onSubTabChange={setSettingsSubTab}
                  hideInnerTabs
                />
              )}
            </Suspense>
          </SecurityGate>
          )}
        </main>
      </div>

      {shortcuts.paletteOpen && (
        <ModalPortal
          onClose={() => shortcuts.setPaletteOpen(false)}
          closeOnBackdrop
          className="fixed inset-0 z-[90] flex items-start justify-center overflow-y-auto bg-slate-950/60 p-4 pt-[15vh] backdrop-blur-xs sm:px-6 sm:pt-[15vh]"
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="accounting-command-title"
            className="w-full max-w-xl overflow-hidden rounded-2xl border border-[var(--habino-border)] bg-[var(--habino-surface)] text-[var(--habino-ink)] shadow-2xl"
          >
            <label htmlFor="accounting-command-input" id="accounting-command-title" className="sr-only">
              پرش سریع به ماژول
            </label>
            <div className="flex items-center gap-3 border-b border-[var(--habino-border)] px-4">
              <Search className="h-4 w-4 shrink-0 text-[var(--habino-ink-muted)]" />
              <input
                ref={shortcuts.paletteInputRef}
                id="accounting-command-input"
                type="search"
                value={shortcuts.query}
                onChange={event => shortcuts.setQuery(event.target.value)}
                onKeyDown={event => {
                  if (event.key === 'Enter' && shortcuts.filteredModules[0]) {
                    event.preventDefault();
                    shortcuts.selectModule(shortcuts.filteredModules[0].id);
                  }
                }}
                placeholder="نام ماژول را جستجو کنید..."
                className="h-14 min-w-0 flex-1 border-0 bg-transparent text-sm outline-none"
              />
              <kbd className="rounded border border-[var(--habino-border)] px-1.5 py-0.5 text-[10px] text-[var(--habino-ink-muted)]">ESC</kbd>
            </div>
            <div className="max-h-[55vh] overflow-y-auto p-2">
              {shortcuts.filteredModules.length === 0 ? (
                <p className="px-3 py-6 text-center text-xs text-[var(--habino-ink-muted)]">ماژولی با این نام پیدا نشد.</p>
              ) : shortcuts.filteredModules.map(module => (
                <button
                  type="button"
                  key={module.id}
                  onClick={() => shortcuts.selectModule(module.id)}
                  className="flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-right text-sm transition-colors hover:bg-[var(--habino-accent-soft)] focus-visible:ring-2 focus-visible:ring-[var(--habino-accent)]"
                >
                  <span>{module.label}</span>
                  <Command className="h-3.5 w-3.5 text-[var(--habino-ink-muted)]" />
                </button>
              ))}
            </div>
            <div className="border-t border-[var(--habino-border)] px-4 py-2 text-[10px] text-[var(--habino-ink-muted)]">
              با Enter ماژول نخست را باز کنید · Ctrl+K برای باز و بسته کردن
            </div>
          </section>
        </ModalPortal>
      )}

      {shortcuts.helpOpen && (
        <ModalPortal onClose={() => shortcuts.setHelpOpen(false)} closeOnBackdrop>
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="accounting-shortcuts-title"
            className="w-full max-w-lg rounded-2xl border border-[var(--habino-border)] bg-[var(--habino-surface)] p-5 text-[var(--habino-ink)] shadow-2xl"
          >
            <div className="mb-4 flex items-center justify-between">
              <h2 id="accounting-shortcuts-title" className="text-sm font-bold">راهنمای میانبرهای حسابداری</h2>
              <button
                type="button"
                onClick={() => shortcuts.setHelpOpen(false)}
                aria-label="بستن راهنمای میانبرها"
                className="rounded-lg p-1.5 text-[var(--habino-ink-muted)] hover:bg-[var(--habino-accent-soft)] focus-visible:ring-2 focus-visible:ring-[var(--habino-accent)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <dl className="space-y-2 text-xs">
              {[
                ['Ctrl+K / Alt+Space', 'پرش سریع به ماژول'],
                ['Alt+1 تا Alt+6', 'اجرای سریع ابزارهای پرکاربرد من'],
                ['Alt+7 تا Alt+9', 'بانک‌ها، دفتر کل و گزارش‌های مالی'],
                ['Enter / Shift+Enter', 'حرکت به فیلد بعدی / قبلی در فرم‌های ثبت'],
                ['Ctrl+Enter', 'ثبت و ذخیره فرم فعال'],
                ['Alt+N', 'فاکتور جدید'],
                ['Alt+T', 'تغییر حالت روز و شب'],
                ['Alt+L', 'قفل اضطراری میز'],
                ['Shift+?', 'نمایش این راهنما'],
                ['Escape', 'بستن پنجره یا منوی باز']
              ].map(([keys, description]) => (
                <div key={keys} className="flex flex-col gap-1 rounded-xl bg-[var(--habino-canvas)] px-3 py-2 sm:flex-row sm:items-center sm:justify-between">
                  <dt className="font-mono font-bold tabular-nums">{keys}</dt>
                  <dd className="text-[var(--habino-ink-muted)]">{description}</dd>
                </div>
              ))}
            </dl>
          </section>
        </ModalPortal>
      )}

      {/* Floating SiraFlow Voice Assistant Trigger (Visible only when explicitly allowed) */}
      {HabinoAuthEngine.canAccessModule(currentUser, 'synapse', activeTenant, { isImpersonatingReadOnly }).allowed && activeTab !== 'synapse' && (
        <button
          onClick={() => setActiveTab('synapse')}
          className="fixed bottom-6 left-6 z-40 px-4 py-2.5 bg-[#1e877d] hover:bg-[#187067] text-white rounded-full shadow-lg border border-white/20 transition-colors cursor-pointer flex items-center gap-2"
          title="باز کردن دستیار صوتی حسابداری"
        >
          <span className="w-6 h-6 rounded-full bg-white/20 flex items-center justify-center text-white font-bold text-xs">
            س
          </span>
          <span className="text-xs font-bold whitespace-nowrap hidden sm:inline">دستیار صوتی</span>
        </button>
      )}

      <LoginModal
        isOpen={loginModalOpen}
        initialMode={loginModalInitialMode}
        onClose={() => {
          setLoginModalOpen(false);
          setLoginModalInitialMode(undefined);
        }}
        onOpenUpgradeModal={() => setUpgradeModalOpen(true)}
        onOpenProfilePage={() => setActiveTab('profile')}
      />
      <UpgradeModal isOpen={upgradeModalOpen} onClose={() => setUpgradeModalOpen(false)} />
      <OfflineIndicator />
    </div>
  );
};

const StableLocalPwaNotice: React.FC<{ stableLocalOrigin: string }> = ({ stableLocalOrigin }) => {
  const stableUrl = new URL(stableLocalOrigin);
  const displayUrl = `${stableUrl.protocol}//${stableUrl.hostname}${stableUrl.port ? `:${stableUrl.port}` : ''}`;

  return (
    <>
      <style>{'#btn-install-pwa-compact, #btn-install-pwa-banner, #pwa-install-banner { display: none !important; }'}</style>
      <aside className="relative z-50 flex flex-col gap-2 border-b border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950 sm:flex-row sm:items-center sm:justify-between">
        <p>
          <strong>آدرس IP شبکه ممکن است تغییر کند.</strong>
          {' '}برای نصب روی همین کامپیوتر میزبان، از localhost استفاده کنید؛ برای موبایل یا دستگاه دیگر، در مودم برای کامپیوتر میزبان IP ثابت (DHCP Reservation) تنظیم کنید.
        </p>
        <a
          href={stableLocalOrigin}
          target="_blank"
          rel="noopener noreferrer"
          className="shrink-0 rounded-lg border border-amber-400 bg-white px-3 py-2 text-center font-bold text-[#1e877d] hover:bg-amber-100"
        >
          بازکردن آدرس پایدار {displayUrl}
        </a>
      </aside>
    </>
  );
};

export const App: React.FC = () => {
  return (
    <ErrorBoundary>
      <AccountingProvider>
        <SiraFlowProvider>
          <ThemeSynchronizer />
          <MainLayout />
        </SiraFlowProvider>
      </AccountingProvider>
    </ErrorBoundary>
  );
};

export default App;
