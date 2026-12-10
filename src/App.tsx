import React, { useState, useEffect, useRef, lazy, Suspense } from 'react';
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
import { useAccountingShortcuts } from './hooks/useAccountingShortcuts';
import { useGlobalFormEnterNavigation } from './hooks/useFormEnterNavigation';
import {
  resolveVisibleFrequentTools,
  useFrequentTools
} from './lib/frequentTools';
import { toPersianDigits } from './lib/currencyUtils';
import {
  applyThemePreset,
  getStoredThemePreset,
  isThemePresetId,
  persistThemePreferencesToCloud
} from './lib/themePresets';

const ISOLATED_ENGINEERING_MODULES = new Set([
  'roadmap', 'diagnostics', 'supabase_tester', 'pre_launch_qa', 'accounting_verification', 'agents_studio'
]);

const ThemeSynchronizer: React.FC = () => {
  useEffect(() => {
    const applyTheme = () => {
      const preference = localStorage.getItem('habino_desktop_theme') || localStorage.getItem('habino_landing_theme');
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
  }, []);

  return null;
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

import {
  LayoutDashboard,
  BarChart3,
  FileText,
  CreditCard,
  Layers,
  Headphones,
  ArrowLeftRight,
  Users,
  Wrench,
  Landmark,
  FolderKanban,
  BookOpen,
  Settings as SettingsIcon,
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
  Calculator,
  ScanLine,
  Cpu,
  LogIn,
  AlertTriangle,
  ShieldAlert,
  Zap,
  ChevronDown,
  ChevronUp,
  Sun,
  Moon,
  Keyboard,
  Search,
  Command,
  Pin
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
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('view') === 'landing') {
      return 'landing';
    }
    const stored = (localStorage.getItem('habino_view_mode') as 'landing' | 'desktop' | 'classic') || 'landing';
    return stored === 'desktop' && !ENABLE_OS_DESKTOP ? 'classic' : stored;
  });
  const [activeTab, setActiveTab] = useState<string>('dashboard');
  const [reportsSubTab, setReportsSubTab] = useState<'pnl' | 'trial_balance' | 'balance_sheet' | 'ratios'>('pnl');
  const [settingsSubTab, setSettingsSubTab] = useState<'business' | 'invoices' | 'security' | 'pos_survey' | 'support' | 'audit'>('business');
  const [expandedAccordionMenus, setExpandedAccordionMenus] = useState<{ reports: boolean; settings: boolean }>({
    reports: false,
    settings: false
  });
  const [rovingNavId, setRovingNavId] = useState('dashboard');
  const [pendingNewInvoiceRequest, setPendingNewInvoiceRequest] = useState<number | null>(null);
  const [pendingNewCheckRequest, setPendingNewCheckRequest] = useState<number | null>(null);
  const [pendingNewTransactionRequest, setPendingNewTransactionRequest] = useState<number | null>(null);
  const [hasDismissedAdminRoute, setHasDismissedAdminRoute] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(false);
  const [loginModalOpen, setLoginModalOpen] = useState<boolean>(false);
  const [loginModalInitialMode, setLoginModalInitialMode] = useState<'login' | 'profile' | undefined>(undefined);
  const [upgradeModalOpen, setUpgradeModalOpen] = useState<boolean>(false);
  const [showAdvancedStudios, setShowAdvancedStudios] = useState<boolean>(() => {
    return localStorage.getItem('habino_show_advanced_studios') === 'true';
  });
  const { currentUser, activeTenant, license, impersonationSession, logout, updateSettings } = useAccounting();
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
      if (new URLSearchParams(window.location.search).get('view') === 'landing') {
        setViewMode('landing');
      }
    };
    window.addEventListener('popstate', syncAdminRouteFromLocation);
    return () => window.removeEventListener('popstate', syncAdminRouteFromLocation);
  }, []);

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

    const previousBodyOverflow = document.body.style.overflow;
    const previousOverscrollBehaviorY = document.documentElement.style.overscrollBehaviorY;
    const syncMobileScrollLock = () => {
      const shouldLockScroll = window.innerWidth < 1024;
      document.body.style.overflow = shouldLockScroll ? 'hidden' : previousBodyOverflow;
      document.documentElement.style.overscrollBehaviorY = shouldLockScroll
        ? 'none'
        : previousOverscrollBehaviorY;
    };

    syncMobileScrollLock();
    window.addEventListener('resize', syncMobileScrollLock);
    return () => {
      window.removeEventListener('resize', syncMobileScrollLock);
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
    setShowAdvancedStudios(true);
    localStorage.setItem('habino_show_advanced_studios', 'true');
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

  const { toolIds: frequentToolIds, toggleTool: toggleFrequentTool } = useFrequentTools(
    activeTenant?.id,
    currentUser?.id
  );
  const visibleFrequentTools = resolveVisibleFrequentTools(frequentToolIds, {
    canAccessModule: moduleId => ({ allowed: canShowNavModule(moduleId) }),
    isReadOnly: isImpersonatingReadOnly,
    guildType: activeTenant?.guildType
  });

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
    quickLaunchers: visibleFrequentTools.map(tool => ({
      id: tool.id,
      label: tool.label,
      onSelect: () => launchFrequentTool(tool.id)
    })),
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
      <Suspense fallback={<div className="min-h-screen bg-slate-900 flex items-center justify-center text-white text-sm">در حال بارگذاری صورت‌حساب آنلاین...</div>}>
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
          <Suspense fallback={<div className="flex min-h-[50vh] items-center justify-center text-sm text-slate-500">در حال بارگذاری کنسول مدیریت...</div>}>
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
        <Suspense fallback={<div className="h-screen bg-slate-900 flex items-center justify-center text-white text-sm">در حال بارگذاری میزکار دسکتاپ...</div>}>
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

  const toggleAdvancedStudios = () => {
    setShowAdvancedStudios(prev => {
      const next = !prev;
      localStorage.setItem('habino_show_advanced_studios', String(next));
      return next;
    });
  };

  // ۱. هسته اصلی عملیات مالی و حسابداری هابینو (Core Operations V1.0)
  const coreNavItems = [
    { id: 'dashboard', label: 'داشبورد', icon: LayoutDashboard },
    { id: 'invoices', label: 'فاکتورها و اسناد', icon: FileText },
    { id: 'checks', label: 'چک‌های صیادی', icon: CreditCard },
    { id: 'installments', label: 'اقساط', icon: Layers },
    { id: 'transactions', label: 'تراکنش‌ها', icon: ArrowLeftRight },
    { id: 'clients', label: 'طرف‌های حساب', icon: Users },
    { id: 'payroll', label: 'حقوق و دستمزد و بیمه', icon: Calculator },
    { id: 'inventory', label: 'انبار', icon: Wrench },
    { id: 'banks', label: 'بانک‌ها و صندوق', icon: Landmark },
    { id: 'projects', label: 'پروژه‌ها و مناقصات', icon: FolderKanban },
    { id: 'ledger', label: 'دفتر کل و روزنامه', icon: BookOpen },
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

  const visibleCoreNavItems = coreNavItems.filter(item => canShowNavModule(item.id));
  const visibleModularHubItems = modularHubItems.filter(item => canShowNavModule(item.id));
  const visibleSettingsNavItems = settingsNavItems.filter(item => canShowNavModule(item.id));

  // ۴. افزونه‌ها و استودیوهای پیشرفته تخصصی (Advanced Studios & Add-ons)
  const advancedStudioItems = [
    { id: 'barcode_scanner', label: 'استودیو بارکدخوان و POS', icon: ScanLine, tag: 'افزونه' },
    { id: 'synapse', label: 'هوش صوتی سیناپس', icon: Bot, tag: 'افزونه' },
    { id: 'analytics', label: 'داشبورد تحلیلی نقدینگی', icon: BarChart3, tag: 'تحلیلی' },
    { id: 'did_protocol', label: 'پروتکل هویت دیجیتال DID', icon: Fingerprint, tag: 'W3C' },
    { id: 'open_commerce', label: 'وب‌سرویس و وب‌هوک کافه‌بازار', icon: Globe, tag: 'API' },
    { id: 'admin_panel', label: 'کنسول مدیریت و پشتیبانی', icon: Headphones, tag: 'ادمین' },
    { id: 'accounting_verification', label: 'ممیزی ۱۰۰ سناریوی طلایی', icon: Scale, tag: 'تست' },
    { id: 'pre_launch_qa', label: 'آزمون آمادگی انتشار (QA)', icon: ShieldCheck, tag: 'تست' },
    { id: 'stress_test', label: 'تست استرس ۱۰۰۰ سند', icon: Zap, tag: 'تست' },
    { id: 'tenant_isolation', label: 'آزمون ایزولاسیون RLS', icon: ShieldAlert, tag: 'تست' },
    { id: 'diagnostics', label: 'عیب‌یاب زنده سوپابیس', icon: Activity, tag: 'تست' },
    { id: 'agents_studio', label: 'استودیو ۵ ایجنت هابینو', icon: Cpu, tag: 'ایجنت' },
    { id: 'roadmap', label: 'رودمپ و تصمیمات مهندسی', icon: Sparkles, tag: 'سند' },
  ];
  const visibleAdvancedStudioItems = advancedStudioItems.filter(item => {
    const infrastructureToolIds = new Set([
      'accounting_verification',
      'pre_launch_qa',
      'stress_test',
      'tenant_isolation',
      'diagnostics'
    ]);
    if (infrastructureToolIds.has(item.id) && !import.meta.env.DEV) return false;
    if (ISOLATED_ENGINEERING_MODULES.has(item.id)) return false;
    if (item.id === 'admin_panel') return isPlatformOperator;
    if (PLATFORM_ONLY_MODULES.has(item.id) || FUTURE_RELEASE_MODULES.has(item.id)) {
      return false;
    }
    return canShowNavModule(item.id);
  });

  const reportAccordionSubItems: Array<{
    id: 'pnl' | 'trial_balance' | 'balance_sheet' | 'ratios';
    domId: string;
    label: string;
  }> = [
    { id: 'pnl', domId: 'tab-btn-pnl', label: 'صورت سود و زیان (P&L)' },
    { id: 'trial_balance', domId: 'tab-btn-trial-balance', label: 'تراز آزمایشی ۴ ستونی' },
    { id: 'balance_sheet', domId: 'tab-btn-balance-sheet', label: 'ترازنامه استاندارد' },
    { id: 'ratios', domId: 'tab-btn-ratios', label: 'نسبت‌های مالی و تحلیل' }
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

  const reportsAccordionOpen = expandedAccordionMenus.reports || activeTab === 'reports';
  const settingsAccordionOpen = expandedAccordionMenus.settings || activeTab === 'settings';
  const studiosExpanded = showAdvancedStudios || visibleAdvancedStudioItems.some(i => i.id === activeTab);
  const visibleNavIds = [
    ...(!isPlatformOperator ? ['landing_link'] : []),
    ...visibleCoreNavItems.flatMap(item =>
      item.id === 'reports' && reportsAccordionOpen
        ? ['reports', ...reportAccordionSubItems.map(sub => `reports:${sub.id}`)]
        : [item.id]
    ),
    ...visibleModularHubItems.map(item => item.id),
    ...visibleSettingsNavItems.flatMap(item =>
      item.id === 'settings' && settingsAccordionOpen
        ? ['settings', ...settingsAccordionSubItems.map(sub => `settings:${sub.id}`)]
        : [item.id]
    ),
    'studios-toggle',
    ...(studiosExpanded ? visibleAdvancedStudioItems.map(item => item.id) : [])
  ];
  const effectiveRovingNavId = visibleNavIds.includes(rovingNavId)
    ? rovingNavId
    : (visibleNavIds[0] || 'dashboard');
  const activeModuleTitleFa =
    coreNavItems.find(i => i.id === activeTab)?.label ||
    modularHubItems.find(i => i.id === activeTab)?.label ||
    settingsNavItems.find(i => i.id === activeTab)?.label ||
    advancedStudioItems.find(i => i.id === activeTab)?.label ||
    activeTab;

  return (
    <div className={`habino-internal-theme min-h-screen flex flex-col font-sans transition-colors ${
      isDarkMode ? 'bg-[#0b161a] text-[#e7f3f1]' : 'bg-[#f6f9f9] text-[#172b33]'
    }`} dir="rtl">
      <PlatformImpersonationBanner onBackToAdmin={navigateToAdminRoute} />
      {/* Top Navbar */}
      <header className={`border-b sticky top-0 z-40 no-print ${
        isDarkMode ? 'bg-[#122329] border-[#23454c]' : 'bg-white border-[#dce8e7]'
      }`}>
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              aria-label={mobileMenuOpen ? 'بستن منوی ناوبری' : 'باز کردن منوی ناوبری'}
              aria-expanded={mobileMenuOpen}
              className="lg:hidden p-2 text-[#5a727a] hover:bg-slate-100 dark:hover:bg-[#193038] rounded-xl"
            >
              {mobileMenuOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
            </button>
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 bg-[#1e877d] rounded-xl flex items-center justify-center text-white font-bold text-lg">
                هـ
              </div>
              <div>
                <h1 className="text-base font-bold text-[#172b33] dark:text-white leading-tight">هابینو حسابداری</h1>
                <p className="text-[10px] text-[#5a727a] dark:text-[#8fb0ae]">نرم‌افزار جامع حسابداری ابری</p>
              </div>
            </div>
          </div>

          <div className="flex min-w-0 items-center gap-2">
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
            {!isPlatformOperator && (
              <button
                type="button"
                onClick={() => handleToggleViewMode('landing')}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#dce8e7] bg-white px-2.5 text-xs font-semibold text-[#172b33] transition-colors hover:border-[#1e877d] hover:bg-[#e8f6f4] hover:text-[#1e877d] dark:border-[#23454c] dark:bg-[#122329] dark:text-[#d0e4e2] dark:hover:bg-[#163338] dark:hover:text-[#5fd3c6]"
                aria-label="صفحه معرفی و تعرفه‌ها"
                title="صفحه معرفی و تعرفه‌ها"
              >
                <Globe className="h-4 w-4 text-[#1e877d] dark:text-[#5fd3c6]" />
                <span className="hidden xl:inline">صفحه معرفی و تعرفه‌ها</span>
              </button>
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
            <button
              type="button"
              onClick={() => shortcuts.setHelpOpen(true)}
              className="hidden h-9 w-9 items-center justify-center rounded-xl border border-[var(--habino-border)] bg-[var(--habino-surface)] text-[var(--habino-ink-muted)] transition-colors hover:text-[var(--habino-accent)] focus-visible:ring-2 focus-visible:ring-[var(--habino-accent)] sm:flex"
              title="راهنمای میانبرهای کیبورد"
              aria-label="نمایش راهنمای میانبرهای کیبورد"
            >
              <Keyboard className="h-4 w-4" />
            </button>
            <button
              onClick={() => setLoginModalOpen(true)}
              aria-label={currentUser ? `پروفایل ${currentUser.fullName}` : 'ورود یا ثبت‌نام'}
              className="flex max-w-48 items-center gap-2 rounded-xl border border-[#dce8e7] dark:border-[#23454c] bg-white dark:bg-[#162d34] px-2.5 py-1.5 text-xs font-semibold text-[#172b33] dark:text-[#e7f3f1] transition-colors hover:bg-slate-50 dark:hover:bg-[#1c3942] cursor-pointer"
              title={currentUser ? 'مشاهده حساب کاربری' : 'ورود یا ثبت‌نام در سامانه'}
            >
              {currentUser ? (
                <>
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#e8f6f4] dark:bg-[#1e877d]/25 text-[11px] font-bold text-[#1e877d] dark:text-[#5fd3c6]">
                    {currentUser.fullName?.[0] || 'هـ'}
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
          aria-label="منوی ناوبری حسابداری"
          data-menu-engaged={shortcuts.menuNavEngaged ? 'true' : 'false'}
          className={`fixed inset-y-0 right-0 z-50 flex h-dvh max-h-dvh w-64 flex-col overflow-hidden bg-white dark:bg-[#122329] border-l border-[#dce8e7] dark:border-[#23454c] p-4 transition-transform lg:static lg:inset-y-auto lg:top-auto lg:self-auto lg:z-20 lg:flex lg:h-auto lg:max-h-none lg:w-56 lg:shrink-0 lg:p-0 lg:bg-transparent lg:dark:bg-transparent lg:border-none ${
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

          <nav id="accounting-sidebar-nav" className="flex-1 min-h-0 overflow-y-auto overscroll-contain touch-pan-y-pinch-zoom space-y-4 pb-6 lg:overflow-visible lg:pb-2">
            {!isPlatformOperator && (
              <div>
                <button
                  type="button"
                  onClick={event => {
                    shortcuts.engageMenuNavigation(event.currentTarget);
                    setMobileMenuOpen(false);
                    handleToggleViewMode('landing');
                  }}
                  onKeyDown={shortcuts.handleNavigationKeyDown}
                  data-accounting-nav
                  onFocus={() => setRovingNavId('landing_link')}
                  tabIndex={effectiveRovingNavId === 'landing_link' ? 0 : -1}
                  className="w-full flex items-center gap-2 rounded-xl border border-[#dce8e7] bg-white px-3 py-2 text-xs font-semibold text-[#172b33] transition-colors hover:border-[#1e877d] hover:bg-[#e8f6f4] hover:text-[#1e877d] dark:border-[#23454c] dark:bg-[#122329] dark:text-[#d0e4e2] dark:hover:bg-[#163338] dark:hover:text-[#5fd3c6] focus-visible:ring-2 focus-visible:ring-[var(--habino-accent)] focus-visible:outline-none cursor-pointer"
                >
                  <Globe className="h-4 w-4 text-[#1e877d] dark:text-[#5fd3c6]" />
                  <span>صفحه معرفی و تعرفه‌ها</span>
                </button>
              </div>
            )}
            {/* ۰. ابزارهای پرکاربرد من */}
            {visibleFrequentTools.length > 0 && (
              <div id="sidebar-frequent-tools" className="space-y-1 pb-2 border-b border-[#dce8e7] dark:border-[#23454c]">
                <span className="text-[10px] font-bold text-[#78909a] px-3 block mb-1">
                  ابزارهای پرکاربرد من
                </span>
                {visibleFrequentTools.map((tool, index) => {
                  const Icon = tool.icon;
                  const isActive = tool.kind === 'module' && activeTab === tool.targetModuleId;
                  return (
                    <div key={tool.id} className="flex items-center gap-1">
                      <button
                        type="button"
                        data-sidebar-frequent-tool={tool.id}
                        onClick={() => launchFrequentTool(tool.id)}
                        className={`flex-1 min-w-0 flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-[#1e877d] text-white'
                            : 'text-[#172b33] dark:text-[#d0e4e2] hover:bg-[#e8f6f4] dark:hover:bg-[#163338] hover:text-[#1e877d]'
                        }`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <Icon className={`w-3.5 h-3.5 shrink-0 ${isActive ? 'text-white' : 'text-[#1e877d] dark:text-[#5fd3c6]'}`} />
                          <span className="truncate">{tool.label}</span>
                        </span>
                        <span className="text-[10px] opacity-70 font-mono tabular-nums shrink-0">
                          Alt+{toPersianDigits(index + 1)}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleFrequentTool(tool.id)}
                        aria-label={`حذف ${tool.label} از ابزارهای پرکاربرد من`}
                        title="حذف از ابزارهای پرکاربرد من"
                        className="p-1.5 rounded-lg text-[#78909a] hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-[#163338] cursor-pointer shrink-0"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            {/* ۱. عملیات حسابداری */}
            <div className="space-y-1">
              <span className="text-[10px] font-bold text-[#78909a] px-3 block mb-1">
                عملیات حسابداری
              </span>
              {visibleCoreNavItems.map(item => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                const isPinned = frequentToolIds.includes(item.id);
                const isReportsItem = item.id === 'reports';
                return (
                  <div key={item.id} className="space-y-1">
                    <div className="group flex items-center gap-1">
                      <button
                        type="button"
                        onClick={event => {
                          shortcuts.engageMenuNavigation(event.currentTarget);
                          if (isReportsItem) {
                            if (activeTab === 'reports') {
                              setExpandedAccordionMenus(prev => ({ ...prev, reports: !prev.reports }));
                            } else {
                              setActiveTab('reports');
                              setExpandedAccordionMenus(prev => ({ ...prev, reports: true }));
                              setMobileMenuOpen(false);
                            }
                            return;
                          }
                          setActiveTab(item.id);
                          setMobileMenuOpen(false);
                        }}
                        onKeyDown={shortcuts.handleNavigationKeyDown}
                        data-accounting-nav
                        data-accordion-trigger={isReportsItem ? 'reports' : undefined}
                        aria-expanded={isReportsItem ? reportsAccordionOpen : undefined}
                        onFocus={() => setRovingNavId(item.id)}
                        tabIndex={effectiveRovingNavId === item.id ? 0 : -1}
                        aria-current={isActive ? 'page' : undefined}
                        className={`flex-1 min-w-0 flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-[#1e877d] text-white'
                            : 'text-[#4c646c] dark:text-[#b7d0ce] hover:bg-[#e8f6f4] dark:hover:bg-[#163338] hover:text-[#1e877d]'
                        } focus-visible:ring-2 focus-visible:ring-[var(--habino-accent)] focus-visible:outline-none`}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-white' : 'text-[#78909a]'}`} />
                          <span className="truncate">{item.label}</span>
                        </span>
                        {isReportsItem && (
                          reportsAccordionOpen
                            ? <ChevronUp className={`w-3.5 h-3.5 shrink-0 ${isActive ? 'text-white/90' : 'text-[#78909a]'}`} />
                            : <ChevronDown className={`w-3.5 h-3.5 shrink-0 ${isActive ? 'text-white/90' : 'text-[#78909a]'}`} />
                        )}
                      </button>
                      <button
                        type="button"
                        data-sidebar-pin={item.id}
                        aria-pressed={isPinned}
                        aria-label={isPinned ? `حذف ${item.label} از ابزارهای پرکاربرد من` : `افزودن ${item.label} به ابزارهای پرکاربرد من`}
                        title={isPinned ? 'سنجاق‌شده در ابزارهای پرکاربرد من' : 'افزودن به ابزارهای پرکاربرد من'}
                        onClick={() => toggleFrequentTool(item.id)}
                        className={`p-1.5 rounded-lg transition-opacity cursor-pointer shrink-0 ${
                          isPinned
                            ? 'text-[#1e877d] dark:text-[#5fd3c6] opacity-100'
                            : 'text-[#78909a] opacity-40 group-hover:opacity-100 focus-visible:opacity-100 hover:text-[#1e877d]'
                        }`}
                      >
                        <Pin className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {isReportsItem && reportsAccordionOpen && (
                      <div className="space-y-0.5 pr-4 border-r-2 border-[#dce8e7] dark:border-[#23454c] mr-3">
                        {reportAccordionSubItems.map(sub => {
                          const isSubActive = activeTab === 'reports' && reportsSubTab === sub.id;
                          return (
                            <button
                              key={sub.id}
                              id={sub.domId}
                              type="button"
                              onClick={event => {
                                shortcuts.engageMenuNavigation(event.currentTarget);
                                setActiveTab('reports');
                                setReportsSubTab(sub.id);
                                setExpandedAccordionMenus(prev => ({ ...prev, reports: true }));
                                setMobileMenuOpen(false);
                              }}
                              onKeyDown={shortcuts.handleNavigationKeyDown}
                              data-accounting-nav
                              onFocus={() => setRovingNavId(`reports:${sub.id}`)}
                              tabIndex={effectiveRovingNavId === `reports:${sub.id}` ? 0 : -1}
                              aria-current={isSubActive ? 'page' : undefined}
                              className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer text-right ${
                                isSubActive
                                  ? 'bg-[#e8f6f4] dark:bg-[#163338] text-[#1e877d] dark:text-[#5fd3c6] font-bold'
                                  : 'text-[#5a727a] dark:text-[#98b8b5] hover:bg-[#e8f6f4]/70 dark:hover:bg-[#163338]/70 hover:text-[#1e877d]'
                              } focus-visible:ring-2 focus-visible:ring-[var(--habino-accent)] focus-visible:outline-none`}
                            >
                              <span className="truncate">{sub.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* ۲. افزونه‌ها و اشتراک */}
            {visibleModularHubItems.length > 0 && (
              <div className="space-y-1 pt-2 border-t border-[#dce8e7] dark:border-[#23454c]">
                <span className="text-[10px] font-bold text-[#78909a] px-3 block mb-1">
                  افزونه‌ها و اشتراک
                </span>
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
                      className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-[#1e877d] text-white'
                          : item.id === 'hub'
                          ? 'bg-white dark:bg-[#122329] text-[#172b33] dark:text-[#d0e4e2] hover:bg-[#e8f6f4] dark:hover:bg-[#163338] border border-[#dce8e7] dark:border-[#23454c]'
                          : 'text-[#4c646c] dark:text-[#b7d0ce] hover:bg-[#e8f6f4] dark:hover:bg-[#163338] hover:text-[#1e877d]'
                      } focus-visible:ring-2 focus-visible:ring-[var(--habino-accent)] focus-visible:outline-none`}
                    >
                      <div className="flex items-center gap-3">
                        <Icon className={`w-4 h-4 ${isActive ? 'text-white' : item.id === 'hub' ? 'text-[#1e877d]' : 'text-[#78909a]'}`} />
                        <span>{item.label}</span>
                      </div>
                      {item.badge && (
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
            {visibleSettingsNavItems.length > 0 && (
              <div className="space-y-1 pt-2 border-t border-[#dce8e7] dark:border-[#23454c]">
                <span className="text-[10px] font-bold text-[#78909a] px-3 block mb-1">
                  تنظیمات و نگهداری
                </span>
                {visibleSettingsNavItems.map(item => {
                  const Icon = item.icon;
                  const isActive = activeTab === item.id;
                  const isSettingsItem = item.id === 'settings';
                  return (
                    <div key={item.id} className="space-y-1">
                      <button
                        type="button"
                        onClick={event => {
                          shortcuts.engageMenuNavigation(event.currentTarget);
                          if (isSettingsItem) {
                            if (activeTab === 'settings') {
                              setExpandedAccordionMenus(prev => ({ ...prev, settings: !prev.settings }));
                            } else {
                              setActiveTab('settings');
                              setExpandedAccordionMenus(prev => ({ ...prev, settings: true }));
                              setMobileMenuOpen(false);
                            }
                            return;
                          }
                          setActiveTab(item.id);
                          setMobileMenuOpen(false);
                        }}
                        onKeyDown={shortcuts.handleNavigationKeyDown}
                        data-accounting-nav
                        data-accordion-trigger={isSettingsItem ? 'settings' : undefined}
                        aria-expanded={isSettingsItem ? settingsAccordionOpen : undefined}
                        onFocus={() => setRovingNavId(item.id)}
                        tabIndex={effectiveRovingNavId === item.id ? 0 : -1}
                        aria-current={isActive ? 'page' : undefined}
                        className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-[#1e877d] text-white'
                            : 'text-[#4c646c] dark:text-[#b7d0ce] hover:bg-[#e8f6f4] dark:hover:bg-[#163338] hover:text-[#1e877d]'
                        } focus-visible:ring-2 focus-visible:ring-[var(--habino-accent)] focus-visible:outline-none`}
                      >
                        <span className="flex items-center gap-3 min-w-0">
                          <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-white' : 'text-[#78909a]'}`} />
                          <span className="truncate">{item.label}</span>
                        </span>
                        {isSettingsItem && (
                          settingsAccordionOpen
                            ? <ChevronUp className={`w-3.5 h-3.5 shrink-0 ${isActive ? 'text-white/90' : 'text-[#78909a]'}`} />
                            : <ChevronDown className={`w-3.5 h-3.5 shrink-0 ${isActive ? 'text-white/90' : 'text-[#78909a]'}`} />
                        )}
                      </button>

                      {isSettingsItem && settingsAccordionOpen && (
                        <div className="space-y-0.5 pr-4 border-r-2 border-[#dce8e7] dark:border-[#23454c] mr-3">
                          {settingsAccordionSubItems.map(sub => {
                            const isSubActive = activeTab === 'settings' && settingsSubTab === sub.id;
                            return (
                              <button
                                key={sub.id}
                                type="button"
                                data-settings-subtab={sub.id}
                                onClick={event => {
                                  shortcuts.engageMenuNavigation(event.currentTarget);
                                  setActiveTab('settings');
                                  setSettingsSubTab(sub.id);
                                  setExpandedAccordionMenus(prev => ({ ...prev, settings: true }));
                                  setMobileMenuOpen(false);
                                }}
                                onKeyDown={shortcuts.handleNavigationKeyDown}
                                data-accounting-nav
                                onFocus={() => setRovingNavId(`settings:${sub.id}`)}
                                tabIndex={effectiveRovingNavId === `settings:${sub.id}` ? 0 : -1}
                                aria-current={isSubActive ? 'page' : undefined}
                                className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer text-right ${
                                  isSubActive
                                    ? 'bg-[#e8f6f4] dark:bg-[#163338] text-[#1e877d] dark:text-[#5fd3c6] font-bold'
                                    : 'text-[#5a727a] dark:text-[#98b8b5] hover:bg-[#e8f6f4]/70 dark:hover:bg-[#163338]/70 hover:text-[#1e877d]'
                                } focus-visible:ring-2 focus-visible:ring-[var(--habino-accent)] focus-visible:outline-none`}
                              >
                                <span className="truncate">{sub.label}</span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* ۴. افزونه‌ها و استودیوهای پیشرفته (Collapsible Accordion) */}
            <div className="space-y-1 pt-2 border-t border-[#dcebea]/70">
              <button
                onClick={event => {
                  shortcuts.engageMenuNavigation(event.currentTarget);
                  toggleAdvancedStudios();
                }}
                type="button"
                data-accounting-nav
                data-studios-toggle="true"
                onFocus={() => setRovingNavId('studios-toggle')}
                onKeyDown={shortcuts.handleNavigationKeyDown}
                tabIndex={effectiveRovingNavId === 'studios-toggle' ? 0 : -1}
                className="w-full flex items-center justify-between px-3 py-1.5 text-[11px] font-bold text-[#71858a] hover:text-[#238e83] hover:bg-[#e8f7f5] rounded-lg transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-[#b79a4a]" />
                  <span>استودیوها و افزونه‌ها ({visibleAdvancedStudioItems.length})</span>
                </div>
                {studiosExpanded ? (
                  <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                )}
              </button>

              {studiosExpanded && (
                <div className="space-y-0.5 pr-1 animate-fadeIn">
                  {visibleAdvancedStudioItems.map(item => {
                    const Icon = item.icon;
                    const isActive = activeTab === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={event => {
                          shortcuts.engageMenuNavigation(event.currentTarget);
                          if (item.id === 'admin_panel') {
                            setMobileMenuOpen(false);
                            navigateToAdminRoute();
                            return;
                          }
                          setActiveTab(item.id);
                          setMobileMenuOpen(false);
                        }}
                        onKeyDown={shortcuts.handleNavigationKeyDown}
                        data-accounting-nav
                        onFocus={() => setRovingNavId(item.id)}
                        tabIndex={effectiveRovingNavId === item.id ? 0 : -1}
                        aria-current={isActive ? 'page' : undefined}
                        className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[11px] font-medium transition-all cursor-pointer ${
                          isActive
                            ? 'bg-[#1e877d] text-white font-bold shadow-xs'
                            : 'text-[#71858a] hover:bg-[#e8f7f5] hover:text-[#238e83]'
                        } focus-visible:ring-2 focus-visible:ring-[var(--habino-accent)] focus-visible:outline-none`}
                      >
                        <div className="flex items-center gap-2 truncate">
                          <Icon className={`w-3.5 h-3.5 shrink-0 ${isActive ? 'text-white' : 'text-[#7e9a9d]'}`} />
                          <span className="truncate">{item.label}</span>
                        </div>
                        {item.tag && (
                          <span className={`text-[9px] px-1 py-0.2 rounded shrink-0 ${
                            isActive ? 'bg-white/25 text-white' : 'bg-[#edf6f5] text-[#71858a]'
                          }`}>
                            {item.tag}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </nav>
        </aside>

        {/* Content Area */}
        <main className="relative min-h-0 flex-1 w-full min-w-0">
          <SecurityGate
            moduleId={activeTab}
            moduleTitleFa={activeModuleTitleFa}
            onNavigate={(tab) => setActiveTab(tab)}
            onBackToAdmin={navigateToAdminRoute}
            onOpenLoginModal={() => setLoginModalOpen(true)}
            onOpenLicenseModal={() => setUpgradeModalOpen(true)}
          >
            <Suspense fallback={
              <div className="flex flex-col items-center justify-center p-12 min-h-[400px] text-slate-500 gap-3">
                <div className="w-8 h-8 border-3 border-blue-600 border-t-transparent rounded-full animate-spin" />
                <span className="text-xs font-semibold">در حال بارگذاری ماژول تخصصی...</span>
              </div>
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
              {activeTab === 'ledger' && <Ledger />}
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
