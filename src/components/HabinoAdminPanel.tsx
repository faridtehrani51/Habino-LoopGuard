import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { useAccounting } from '../lib/store';
import { GUILD_STRATEGIES, ROLE_DETAILS_FA } from '../lib/authEngine';
import { AdminTier, Tenant, GuildType } from '../types';
import { toPersianDigits } from '../lib/currencyUtils';
import {
  addSupportNote,
  listPlatformOperators,
  listPlatformTenantsSummary,
  PlatformOperator,
  PlatformOperatorRole,
  PlatformTenantSummary,
  SupportNote,
  SupportNoteCategory,
  updatePlatformOperatorRole
} from '../lib/platformSupportService';
import { recordSystemAuditEvent } from '../lib/systemAuditService';
import { SystemAuditLogPanel } from './SystemAuditLogPanel';
import { AdminPosDeviceSurvey } from './PosDeviceSurvey';
import SupportMessagingCenter from './SupportMessagingCenter';
import { AdminInfrastructureTab } from './AdminInfrastructureTab';
import { getSupabaseClient, getSupabaseConfig, syncSupabaseConfigWithServer } from '../lib/supabase';
import { lazyWithRetry } from '../lib/lazyWithRetry';

const EngineeringRoadmap = lazyWithRetry(() =>
  import('./RoadmapStudio').then(module => ({ default: module.RoadmapStudio }))
);
const EngineeringAgentsStudio = lazyWithRetry(() =>
  import('./LiveAgentDiagnosticStudio').then(module => ({ default: module.LiveAgentDiagnosticStudio }))
);
const AdminLicenseManager = lazyWithRetry(() =>
  import('./LicenseManager').then(module => ({ default: module.LicenseManager }))
);
const LandingSiteBuilder = lazyWithRetry(() =>
  import('./admin/LandingSiteBuilder')
);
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
  CheckCircle2,
  AlertTriangle,
  AlertTriangle as AlertTriangleIcon,
  RefreshCw,
  Phone,
  Mail,
  FileText,
  Layers,
  Wrench,
  Upload,
  ArrowRightLeft,
  Eye,
  Bot,
  Zap,
  Database,
  CreditCard,
  Lock,
  Unlock,
  Radio,
  Send,
  Terminal,
  Sliders,
  ChevronRight,
  Menu,
  Pencil,
  Save,
  X,
  Sun,
  Moon,
  LogOut,
  Globe
} from 'lucide-react';

const TENANTS_PAGE_SIZE = 25;

interface HabinoAdminPanelProps {
  onEnterTenantPreview?: () => void;
  onExitAdmin?: () => void;
  onOpenLogin?: () => void;
  onLogout?: () => void;
}

export const HabinoAdminPanel: React.FC<HabinoAdminPanelProps> = ({
  onEnterTenantPreview,
  onExitAdmin,
  onOpenLogin,
  onLogout
}) => {
  const {
    currentUser,
    activeTenant,
    availableTenants,
    impersonationSession,
    switchTenant,
    updatePlatformTenantAccount,
    isOnline
  } = useAccounting();
  const isSuperAdmin = currentUser?.role === 'super_admin';
  const isPlatformSupport = currentUser?.role === 'hubino_support';
  const adminTier: AdminTier = currentUser?.adminTier || (isSuperAdmin ? 'founder' : 'support');
  const canViewSupportDesk = adminTier === 'founder' || adminTier === 'support';
  const canViewBilling = adminTier === 'founder' || adminTier === 'billing';
  const canViewInfraAndAudit = adminTier === 'founder' || adminTier === 'sre';
  const canManageOperators = adminTier === 'founder';

  // Active Admin Sub-tab
  type AdminPanelTab = 'tenants' | 'license' | 'notes' | 'audit' | 'pos_survey' | 'inbox' | 'super_admin' | 'landing_builder' | 'infra' | 'rnd_lab' | 'guilds';
  const [activeTab, setActiveTab] = useState<AdminPanelTab>(() =>
    adminTier === 'support' ? 'inbox' : adminTier === 'sre' ? 'infra' : 'tenants'
  );
  const [rovingAdminTab, setRovingAdminTab] = useState<AdminPanelTab>(activeTab);
  const [adminNavEngaged, setAdminNavEngaged] = useState(false);
  const adminNavEngagedRef = useRef(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [isDarkMode, setIsDarkMode] = useState<boolean>(() =>
    typeof document !== 'undefined' && document.documentElement.dataset.theme === 'dark'
  );

  const setAdminNavEngagedSafe = useCallback((next: boolean) => {
    adminNavEngagedRef.current = next;
    setAdminNavEngaged(next);
  }, []);

  useEffect(() => {
    setRovingAdminTab(activeTab);
  }, [activeTab]);

  useEffect(() => {
    const syncTheme = () => {
      setIsDarkMode(document.documentElement.dataset.theme === 'dark');
    };
    syncTheme();
    window.addEventListener('habino-theme-change', syncTheme);
    const observer = new MutationObserver(syncTheme);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme']
    });
    return () => {
      window.removeEventListener('habino-theme-change', syncTheme);
      observer.disconnect();
    };
  }, []);

  const toggleTheme = () => {
    const preference = isDarkMode ? 'light' : 'dark';
    localStorage.setItem('habino_desktop_theme', preference);
    document.documentElement.classList.toggle('dark', preference === 'dark');
    document.documentElement.dataset.theme = preference;
    document.documentElement.style.colorScheme = preference;
    window.dispatchEvent(new CustomEvent('habino-theme-change', { detail: preference }));
  };

  useEffect(() => {
    if (!mobileNavOpen) return;
    const previousBodyOverflow = document.body.style.overflow;
    const previousOverscroll = document.documentElement.style.overscrollBehaviorY;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overscrollBehaviorY = 'none';
    return () => {
      document.body.style.overflow = previousBodyOverflow;
      document.documentElement.style.overscrollBehaviorY = previousOverscroll;
    };
  }, [mobileNavOpen]);

  // Search & Filters for Tenants
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [planFilter, setPlanFilter] = useState<string>('all');
  const [tenantPage, setTenantPage] = useState(1);
  const [selectedTenantId, setSelectedTenantId] = useState<string>(activeTenant?.id || 'tenant-main');
  const [tenantEditOpen, setTenantEditOpen] = useState<boolean>(false);
  const [tenantEditForm, setTenantEditForm] = useState<{
    name: string;
    ownerName: string;
    ownerEmail: string;
    ownerPhone: string;
    guildType: GuildType;
    status: 'active' | 'suspended' | 'trial';
  }>({
    name: activeTenant.name,
    ownerName: activeTenant.ownerName,
    ownerEmail: activeTenant.ownerEmail,
    ownerPhone: activeTenant.ownerPhone || '',
    guildType: activeTenant.guildType,
    status: activeTenant.status
  });

  // Action status messages
  const [actionFeedback, setActionFeedback] = useState<{ type: 'success' | 'error' | 'info'; message: string } | null>(null);
  const [isProcessing, setIsProcessing] = useState<boolean>(false);

  // License Generator State
  const [platformTenantSummaries, setPlatformTenantSummaries] = useState<PlatformTenantSummary[]>([]);
  const [tenantSummaryLoading, setTenantSummaryLoading] = useState(false);
  const [tenantSummaryLoaded, setTenantSummaryLoaded] = useState(false);
  const [tenantSummaryError, setTenantSummaryError] = useState<string | null>(null);
  const [tenantSummaryRefreshKey, setTenantSummaryRefreshKey] = useState(0);
  const [platformOperators, setPlatformOperators] = useState<PlatformOperator[]>([]);
  const [operatorsLoading, setOperatorsLoading] = useState(false);
  const [operatorsError, setOperatorsError] = useState<string | null>(null);
  const [operatorActionLoading, setOperatorActionLoading] = useState(false);
  const [newOperatorEmail, setNewOperatorEmail] = useState('');
  const [pendingOperatorChange, setPendingOperatorChange] = useState<{
    email: string;
    role: PlatformOperatorRole;
    adminTier: AdminTier | null;
    tenantId?: string;
  } | null>(null);
  const [pendingImpersonationTenantId, setPendingImpersonationTenantId] = useState<string | null>(null);
  const [impersonationReason, setImpersonationReason] = useState('');
  const [pendingRoleChange, setPendingRoleChange] = useState<PlatformOperator | null>(null);
  const [revokeTargetTenantId, setRevokeTargetTenantId] = useState<string>('');
  const [newOperatorRoleSelection, setNewOperatorRoleSelection] = useState<AdminTier | 'tenant_owner'>('support');
  const [newOperatorTenantId, setNewOperatorTenantId] = useState<string>('');
  const [rndLabView, setRndLabView] = useState<'roadmap' | 'agents'>('roadmap');
  const [hasLiveCloudSession, setHasLiveCloudSession] = useState<boolean | null>(null);

  useEffect(() => {
    let cancelled = false;
    let unsubscribe = () => {};
    syncSupabaseConfigWithServer()
      .then(async config => {
        if (cancelled) return;
        if (!config.isConfigured) {
          setHasLiveCloudSession(false);
          return;
        }
        const client = getSupabaseClient();
        const { data } = await client.auth.getSession();
        if (!cancelled) {
          const active = Boolean(data.session?.access_token);
          setHasLiveCloudSession(active);
        }
        const { data: { subscription } } = client.auth.onAuthStateChange((_event, session) => {
          if (cancelled) return;
          const nextActive = Boolean(session?.access_token);
          setHasLiveCloudSession(nextActive);
          if (nextActive) {
            setTenantSummaryRefreshKey(k => k + 1);
          }
        });
        unsubscribe = () => subscription.unsubscribe();
      })
      .catch(() => {
        if (!cancelled) setHasLiveCloudSession(false);
      });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  const tenantDirectory: Tenant[] = useMemo(
    () => tenantSummaryLoaded
      ? platformTenantSummaries.map(summary => ({
          id: summary.id,
          name: summary.name,
          slug: summary.slug,
          guildType: summary.guildType,
          ownerEmail: summary.ownerEmail,
          ownerName: summary.ownerName,
          ownerPhone: summary.ownerPhone,
          status: summary.status,
          createdAt: summary.createdAt,
          subscription: summary.subscription || undefined,
          metadata: {
            allowSupportReadOnlyAccess: summary.allowSupportReadOnlyAccess,
            supportAccessGrantedUntil: summary.supportAccessGrantedUntil || undefined
          }
        }))
      : isOnline
        ? []
        : availableTenants,
    [tenantSummaryLoaded, platformTenantSummaries, isOnline, availableTenants]
  );

  const selectedTenant = useMemo(() => {
    return tenantDirectory.find(t => t.id === selectedTenantId) || activeTenant;
  }, [tenantDirectory, selectedTenantId, activeTenant]);

  const selectedTenantConsentActive = Boolean(
    selectedTenant &&
    selectedTenant.id !== 'all' &&
    selectedTenant.metadata?.allowSupportReadOnlyAccess === true &&
    selectedTenant.metadata?.supportAccessGrantedUntil &&
    new Date(selectedTenant.metadata.supportAccessGrantedUntil).getTime() > Date.now()
  );

  useEffect(() => {
    setTenantEditForm({
      name: selectedTenant.name,
      ownerName: selectedTenant.ownerName,
      ownerEmail: selectedTenant.ownerEmail,
      ownerPhone: selectedTenant.ownerPhone || '',
      guildType: selectedTenant.guildType,
      status: selectedTenant.status
    });
  }, [selectedTenant]);

  useEffect(() => {
    if (!isSuperAdmin && !isPlatformSupport) return;
    if (getSupabaseConfig().isConfigured && hasLiveCloudSession !== true) {
      setTenantSummaryLoading(false);
      setTenantSummaryError(null);
      return;
    }
    let cancelled = false;
    setTenantSummaryLoading(true);
    setTenantSummaryError(null);
    listPlatformTenantsSummary()
      .then(rows => {
        if (!cancelled) {
          setPlatformTenantSummaries(rows);
          setTenantSummaryLoaded(true);
        }
      })
      .catch(error => {
        if (!cancelled) {
          setPlatformTenantSummaries([]);
          setTenantSummaryError(error instanceof Error ? error.message : 'بارگذاری فهرست مستأجران ناموفق بود.');
        }
      })
      .finally(() => {
        if (!cancelled) setTenantSummaryLoading(false);
      });
    return () => { cancelled = true; };
  }, [isSuperAdmin, isPlatformSupport, tenantSummaryRefreshKey, hasLiveCloudSession]);

  useEffect(() => {
    if (!canManageOperators || activeTab !== 'super_admin') return;
    if (getSupabaseConfig().isConfigured && hasLiveCloudSession !== true) {
      setOperatorsLoading(false);
      setOperatorsError(null);
      return;
    }
    let cancelled = false;
    setOperatorsLoading(true);
    setOperatorsError(null);
    listPlatformOperators()
      .then(rows => { if (!cancelled) setPlatformOperators(rows); })
      .catch(error => {
        if (!cancelled) {
          setPlatformOperators([]);
          setOperatorsError(error instanceof Error ? error.message : 'بارگذاری اپراتورهای پلتفرم ناموفق بود.');
        }
      })
      .finally(() => { if (!cancelled) setOperatorsLoading(false); });
    return () => { cancelled = true; };
  }, [canManageOperators, activeTab, hasLiveCloudSession]);

  // Filtered tenants list
  const filteredTenants = useMemo(() => {
    return tenantDirectory.filter(t => {
      const matchesSearch =
        t.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
        t.id.toLowerCase().includes(searchTerm.toLowerCase()) ||
        (t.ownerPhone && t.ownerPhone.includes(searchTerm)) ||
        (t.ownerName && t.ownerName.toLowerCase().includes(searchTerm.toLowerCase()));
      const matchesPlan = planFilter === 'all' || t.subscription?.plan === planFilter;
      return matchesSearch && matchesPlan;
    });
  }, [tenantDirectory, searchTerm, planFilter]);
  const totalTenantPages = Math.max(1, Math.ceil(filteredTenants.length / TENANTS_PAGE_SIZE));
  const paginatedTenants = useMemo(
    () => filteredTenants.slice((tenantPage - 1) * TENANTS_PAGE_SIZE, tenantPage * TENANTS_PAGE_SIZE),
    [filteredTenants, tenantPage]
  );

  useEffect(() => {
    setTenantPage(1);
  }, [searchTerm, planFilter]);

  useEffect(() => {
    setTenantPage(page => Math.min(page, totalTenantPages));
  }, [totalTenantPages]);

  const adminSections = [
    {
      id: 'support',
      title: adminTier === 'support' ? 'میز کار پشتیبانی مستأجران' : 'عملیات پشتیبانی مستأجران',
      description: 'میز کار هدایت‌شدهٔ تیکت‌ها، تماس‌ها و پروندهٔ مستأجران.',
      icon: Headphones,
      visible: canViewSupportDesk,
      tabs: [
        { id: 'inbox' as const, label: 'میز کار پشتیبانی (تیکت و تماس)', icon: Headphones },
        ...(adminTier === 'support'
          ? [{ id: 'tenants' as const, label: `دایرکتوری مستأجران (${tenantDirectory.length})`, icon: Building2 }]
          : [])
      ]
    },
    {
      id: 'billing',
      title: 'مالی، لایسنس و پوز',
      description: 'دایرکتوری مستأجران، لایسنس‌ها و نیازسنجی پوز.',
      icon: Building2,
      visible: canViewBilling,
      tabs: [
        { id: 'tenants' as const, label: `دایرکتوری مستأجران (${tenantDirectory.length})`, icon: Building2 },
        { id: 'license' as const, label: 'صدور و تمدید لایسنس و افزونه', icon: Key },
        { id: 'pos_survey' as const, label: 'نیازسنجی پوز بانکی', icon: CreditCard }
      ]
    },
    {
      id: 'operators',
      title: 'حاکمیت سوپرادمین (فقط بنیان‌گذار)',
      description: 'مدیریت نقش و سطح دسترسی اپراتورهای پلتفرم.',
      icon: ShieldCheck,
      visible: canManageOperators,
      tabs: [
        { id: 'super_admin' as const, label: 'مدیریت اپراتورها', icon: ShieldCheck },
        { id: 'landing_builder' as const, label: 'سایت‌ساز و مدیریت لندینگ', icon: Globe },
        { id: 'rnd_lab' as const, label: 'آزمایشگاه مهندسی و رودمپ', icon: Zap }
      ]
    },
    {
      id: 'audit',
      title: 'ممیزی مستأجر و زیرساخت',
      description: 'بازبینی لاگ‌های مستأجر مجوزدار و ابزارهای سلامت زیرساخت.',
      icon: ShieldCheck,
      visible: canViewSupportDesk || canViewInfraAndAudit,
      tabs: [
        { id: 'audit' as const, label: 'لاگ امنیتی و فنی مستأجر', icon: ShieldCheck },
        ...(canViewInfraAndAudit ? [
          { id: 'infra' as const, label: 'زیرساخت و سلامت سامانه', icon: Database },
          { id: 'guilds' as const, label: 'استراتژی اصناف کسب‌وکار', icon: Layers }
        ] : [])
      ]
    }
  ].filter(section => section.visible);

  const activeSection = adminSections.find(section =>
    section.tabs.some(tab => tab.id === activeTab)
  ) || adminSections[0];

  const visibleAdminTabIds = useMemo(
    () => adminSections.flatMap(section => section.tabs.map(tab => tab.id)),
    [adminSections]
  );
  const effectiveRovingAdminTab = visibleAdminTabIds.includes(rovingAdminTab)
    ? rovingAdminTab
    : (visibleAdminTabIds[0] || activeTab);

  useEffect(() => {
    if (!adminSections.some(section => section.tabs.some(tab => tab.id === activeTab))) {
      setActiveTab(adminSections[0].tabs[0].id);
    }
  }, [activeTab, adminTier]);

  const scrollAdminNavItemIntoContainer = (item: HTMLElement) => {
    const navContainer = item.closest<HTMLElement>('#admin-sidebar-navigation');
    if (!navContainer || navContainer.scrollHeight <= navContainer.clientHeight + 2) return;
    const containerRect = navContainer.getBoundingClientRect();
    const itemRect = item.getBoundingClientRect();
    const padding = 8;
    if (itemRect.top < containerRect.top + padding) {
      navContainer.scrollTop -= containerRect.top + padding - itemRect.top;
    } else if (itemRect.bottom > containerRect.bottom - padding) {
      navContainer.scrollTop += itemRect.bottom - (containerRect.bottom - padding);
    }
  };

  const getVisibleAdminNavItems = (): HTMLElement[] =>
    Array.from(document.querySelectorAll<HTMLElement>('#admin-sidebar-navigation [data-admin-nav]')).filter(
      item => !item.hasAttribute('disabled') && item.getClientRects().length > 0
    );

  const focusAdminNavAtIndex = (items: HTMLElement[], nextIndex: number) => {
    if (items.length === 0) return;
    const wrapped = (nextIndex + items.length) % items.length;
    const target = items[wrapped];
    target.focus({ preventScroll: true });
    scrollAdminNavItemIntoContainer(target);
  };

  useEffect(() => {
    if (!isSuperAdmin && !isPlatformSupport) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Element && target.closest('#admin-sidebar-navigation [data-admin-nav], #admin-sidebar-navigation')) {
        setAdminNavEngagedSafe(true);
      } else {
        setAdminNavEngagedSafe(false);
      }
    };
    const handleFocusIn = (event: FocusEvent) => {
      const target = event.target;
      if (target instanceof Element && target.closest('#admin-sidebar-navigation [data-admin-nav]')) {
        setAdminNavEngagedSafe(true);
      } else if (adminNavEngagedRef.current) {
        setAdminNavEngagedSafe(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown, true);
    document.addEventListener('focusin', handleFocusIn, true);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('focusin', handleFocusIn, true);
    };
  }, [isSuperAdmin, isPlatformSupport, setAdminNavEngagedSafe]);

  useEffect(() => {
    if (!adminNavEngaged) return;
    const handleWheel = (event: WheelEvent) => {
      const target = event.target;
      if (target instanceof Element) {
        const navContainer = target.closest<HTMLElement>('#admin-sidebar-navigation');
        if (navContainer && navContainer.scrollHeight > navContainer.clientHeight + 2) {
          const atTop = navContainer.scrollTop <= 0 && event.deltaY < 0;
          const atBottom =
            navContainer.scrollTop + navContainer.clientHeight >= navContainer.scrollHeight - 1 &&
            event.deltaY > 0;
          if (!atTop && !atBottom) return;
        }
      }
      if (event.cancelable) event.preventDefault();
    };
    window.addEventListener('wheel', handleWheel, { passive: false });
    return () => window.removeEventListener('wheel', handleWheel);
  }, [adminNavEngaged]);

  useEffect(() => {
    if (!isSuperAdmin && !isPlatformSupport) return;
    const handleAdminDocumentKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setAdminNavEngagedSafe(false);
        if (mobileNavOpen) {
          event.preventDefault();
          setMobileNavOpen(false);
        }
        return;
      }

      if (
        event.target instanceof HTMLElement &&
        (event.target.isContentEditable ||
          Boolean(event.target.closest('input, textarea, select, [contenteditable="true"], [role="textbox"]')))
      ) {
        setAdminNavEngagedSafe(false);
        return;
      }

      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;

      const activeBtn =
        document.activeElement instanceof Element
          ? document.activeElement.closest<HTMLElement>('#admin-sidebar-navigation [data-admin-nav]')
          : null;
      if (!adminNavEngagedRef.current && !activeBtn) return;

      if (['ArrowDown', 'ArrowUp', 'Home', 'End', 'PageUp', 'PageDown', 'Enter', ' '].includes(event.key)) {
        const items = getVisibleAdminNavItems();
        if (items.length === 0) return;
        let currentIndex = activeBtn ? items.indexOf(activeBtn) : -1;
        if (currentIndex < 0) {
          currentIndex = items.findIndex(item => item.getAttribute('aria-current') === 'page' || item.tabIndex === 0);
        }
        if (currentIndex < 0) currentIndex = 0;

        if (['ArrowDown', 'ArrowUp', 'Home', 'End', 'PageUp', 'PageDown'].includes(event.key)) {
          event.preventDefault();
          setAdminNavEngagedSafe(true);
          const nextIndex =
            event.key === 'Home' || event.key === 'PageUp'
              ? 0
              : event.key === 'End' || event.key === 'PageDown'
                ? items.length - 1
                : currentIndex + (event.key === 'ArrowDown' ? 1 : -1);
          focusAdminNavAtIndex(items, nextIndex);
        } else if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          setAdminNavEngagedSafe(true);
          items[currentIndex].click();
        }
      }
    };

    document.addEventListener('keydown', handleAdminDocumentKeyDown, true);
    return () => document.removeEventListener('keydown', handleAdminDocumentKeyDown, true);
  }, [isSuperAdmin, isPlatformSupport, mobileNavOpen, setAdminNavEngagedSafe]);

  const handleAdminNavKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    const items = getVisibleAdminNavItems();
    const currentIndex = items.indexOf(event.currentTarget);
    if (currentIndex >= 0 && ['ArrowDown', 'ArrowUp', 'Home', 'End', 'PageUp', 'PageDown'].includes(event.key)) {
      event.preventDefault();
      event.stopPropagation();
      setAdminNavEngagedSafe(true);
      const nextIndex =
        event.key === 'Home' || event.key === 'PageUp'
          ? 0
          : event.key === 'End' || event.key === 'PageDown'
            ? items.length - 1
            : currentIndex + (event.key === 'ArrowDown' ? 1 : -1);
      focusAdminNavAtIndex(items, nextIndex);
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      event.stopPropagation();
      setAdminNavEngagedSafe(true);
      event.currentTarget.click();
    }
  };

  const handleImpersonateTenant = async (tenantId: string, reason?: string) => {
    if (!canViewSupportDesk) {
      setActionFeedback({ type: 'error', message: 'مشاهدهٔ فضای کاری فقط برای اپراتور پلتفرم مجاز است.' });
      return;
    }
    setIsProcessing(true);
    setActionFeedback({ type: 'info', message: `در حال فعال‌سازی مشاهدهٔ فقط‌خواندنی مستأجر ${tenantId}...` });
    try {
      const targetTenant = tenantDirectory.find(tenant => tenant.id === tenantId);
      const result = await switchTenant(tenantId, reason, targetTenant);
      if (!result.success) {
        void recordSystemAuditEvent({
          action: 'PLATFORM_IMPERSONATION_STARTED',
          tenantId,
          resourceType: 'tenant',
          resourceId: tenantId,
          reasonCode: 'TENANT_SWITCH_REJECTED',
          outcome: 'failed'
        });
        setActionFeedback({ type: 'error', message: result.message });
        return;
      }
      setPendingImpersonationTenantId(null);
      setImpersonationReason('');
      setSelectedTenantId(tenantId);
      setActionFeedback({
        type: 'success',
        message: `مشاهدهٔ فقط‌خواندنی «${targetTenant?.name || tenantId}» آغاز شد و پس از ۳۰ دقیقه پایان می‌یابد.`
      });
      onEnterTenantPreview?.();
    } catch (err) {
      void recordSystemAuditEvent({
        action: 'PLATFORM_IMPERSONATION_STARTED',
        tenantId,
        resourceType: 'tenant',
        resourceId: tenantId,
        reasonCode: 'TENANT_SWITCH_FAILED',
        outcome: 'failed'
      });
      setActionFeedback({ type: 'error', message: err instanceof Error ? err.message : 'خطا در تعویض مستأجر' });
    } finally {
      setIsProcessing(false);
    }
  };

  const requestTenantObservation = (tenantId: string) => {
    const summary = platformTenantSummaries.find(item => item.id === tenantId);
    if (summary?.status === 'suspended') {
      setActionFeedback({
        type: 'error',
        message: 'فضای کاری این مستأجر تعلیق شده است و مشاهدهٔ پنل آن مجاز نیست. ابتدا وضعیت آن را تغییر دهید.'
      });
      return;
    }
    const consentIsValid = summary?.allowSupportReadOnlyAccess === true &&
      !!summary.supportAccessGrantedUntil &&
      new Date(summary.supportAccessGrantedUntil).getTime() > Date.now();
    if (consentIsValid || tenantId === currentUser?.tenantId) {
      void handleImpersonateTenant(tenantId);
      return;
    }
    setPendingImpersonationTenantId(tenantId);
    setImpersonationReason('');
  };

  const handleUpdatePlatformRole = async (
    email: string,
    role: PlatformOperatorRole,
    adminTier?: AdminTier | null,
    tenantId?: string
  ) => {
    if (!canManageOperators || operatorActionLoading) return;
    setOperatorActionLoading(true);
    setOperatorsError(null);
    try {
      const operator = await updatePlatformOperatorRole(email, role, adminTier, tenantId);
      setPlatformOperators(current => {
        const remaining = current.filter(item => item.id !== operator.id);
        return role === 'tenant_owner' ? remaining : [...remaining, operator];
      });
      setPendingRoleChange(null);
      setPendingOperatorChange(null);
      setRevokeTargetTenantId('');
      setNewOperatorEmail('');
      setTenantSummaryRefreshKey(key => key + 1);
      setActionFeedback({ type: 'success', message: 'نقش کاربر با موفقیت به‌روزرسانی شد.' });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'تغییر نقش اپراتور ناموفق بود.';
      setOperatorsError(message);
      setActionFeedback({ type: 'error', message });
    } finally {
      setOperatorActionLoading(false);
    }
  };

  const handleNewOperatorSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const email = newOperatorEmail.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setOperatorsError('یک نشانی ایمیل معتبر وارد کنید.');
      return;
    }
    if (newOperatorRoleSelection === 'tenant_owner') {
      if (!newOperatorTenantId) {
        setOperatorsError('برای اختصاص نقش مدیر مستأجر، سازمان (مستأجر) مقصد را انتخاب کنید.');
        return;
      }
      setPendingOperatorChange({ email, role: 'tenant_owner', adminTier: null, tenantId: newOperatorTenantId });
      return;
    }
    const role: PlatformOperatorRole = newOperatorRoleSelection === 'founder' ? 'super_admin' : 'hubino_support';
    setPendingOperatorChange({ email, role, adminTier: newOperatorRoleSelection });
  };

  const handleSaveTenantAccount = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!canManageOperators) return;
    setIsProcessing(true);
    setActionFeedback(null);
    try {
      const result = await updatePlatformTenantAccount(selectedTenantId, tenantEditForm);
      if (!result.success) {
        setActionFeedback({ type: 'error', message: result.message });
        return;
      }

      void recordSystemAuditEvent({
        action: 'TENANT_ACCOUNT_UPDATED',
        tenantId: selectedTenantId,
        resourceType: 'tenant',
        resourceId: selectedTenantId,
        reasonCode: tenantEditForm.status === 'suspended' ? 'SUSPENDED' : 'UPDATED',
        outcome: 'succeeded'
      });
      setTenantEditOpen(false);
      setTenantSummaryRefreshKey(key => key + 1);
      setActionFeedback({ type: 'success', message: result.message });
    } catch (error) {
      setActionFeedback({
        type: 'error',
        message: error instanceof Error ? error.message : 'ذخیرهٔ مشخصات مستأجر ناموفق بود.'
      });
    } finally {
      setIsProcessing(false);
    }
  };

  const handleQuickCreateSupportNote = async (
    tenantId: string,
    category: SupportNoteCategory,
    content: string
  ): Promise<SupportNote> => {
    if (!canViewSupportDesk) throw new Error('ثبت یادداشت تماس برای این سطح دسترسی مجاز نیست.');
    try {
      const note = await addSupportNote(tenantId, category, content);
      void recordSystemAuditEvent({
        action: 'SUPPORT_NOTE_CREATED',
        tenantId,
        resourceType: 'platform_support_note',
        resourceId: note.id,
        reasonCode: category.toUpperCase(),
        outcome: 'succeeded'
      });
      setActionFeedback({ type: 'success', message: 'یادداشت تماس در پرونده مستأجر ثبت شد.' });
      return note;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'ثبت یادداشت تماس ناموفق بود.';
      setActionFeedback({ type: 'error', message });
      throw error;
    }
  };

  if (!isSuperAdmin && !isPlatformSupport) {
    return (
      <div className="max-w-3xl mx-auto p-8 bg-rose-50 border border-rose-200 rounded-3xl text-rose-900" dir="rtl">
        <h2 className="font-black text-lg">دسترسی به کنسول پشتیبانی مجاز نیست</h2>
        <p className="text-sm mt-2">این بخش فقط برای سوپرادمین و اعضای احراز‌شده تیم پشتیبانی هابینو در دسترس است.</p>
      </div>
    );
  }

  return (
    <div className="habino-admin-theme flex min-h-screen flex-col bg-[var(--habino-canvas)] font-sans text-[var(--habino-ink)] lg:h-screen lg:flex-row lg:overflow-hidden" dir="rtl">
      <aside
        data-menu-engaged={adminNavEngaged ? 'true' : 'false'}
        className={`flex w-full flex-col border-l border-[var(--habino-border)] bg-[var(--habino-surface)] text-[var(--habino-ink)] lg:sticky lg:top-0 lg:h-full lg:w-60 lg:shrink-0 ${
          impersonationSession?.isActive ? 'lg:h-full' : 'lg:h-full'
        } ${
          mobileNavOpen
            ? 'fixed inset-0 z-50 h-dvh max-h-dvh overflow-hidden lg:inset-auto lg:z-40'
            : 'sticky top-0 z-40 h-14'
        }`}
      >
        <div className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-slate-800 px-4">
          <div className="min-w-0">
            <p className="truncate text-sm font-black">
              {adminTier === 'support' ? 'میز کار پشتیبانی' : 'کنسول مدیریت هابینو'}
            </p>
            <span className={`text-[10px] ${adminTier === 'founder' ? 'text-amber-300' : 'text-teal-200'}`}>
              {{ founder: 'بنیان‌گذار', support: 'پشتیبان مستأجران', billing: 'مالی و لایسنس', sre: 'زیرساخت و SRE' }[adminTier]}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setMobileNavOpen(open => !open)}
            aria-expanded={mobileNavOpen}
            aria-controls="admin-sidebar-navigation"
            aria-label={mobileNavOpen ? 'بستن ناوبری' : 'بازکردن ناوبری'}
            className="rounded-lg p-2 text-slate-200 hover:bg-slate-800 lg:hidden cursor-pointer"
          >
            {mobileNavOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>

        <nav
          id="admin-sidebar-navigation"
          aria-label="ناوبری کنسول مدیریت"
          className={`${mobileNavOpen ? 'block' : 'hidden'} flex-1 min-h-0 space-y-4 overflow-y-auto overscroll-contain p-3 lg:block lg:scrollbar-none`}
        >
          {adminSections.map(section => (
            <section key={section.id} className="space-y-1">
              <h2 className="px-2 text-[10px] font-bold text-slate-400">{section.title}</h2>
              {section.tabs.map(tab => {
                const TabIcon = tab.icon;
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    data-admin-nav
                    onClick={event => {
                      setAdminNavEngagedSafe(true);
                      event.currentTarget.focus({ preventScroll: true });
                      scrollAdminNavItemIntoContainer(event.currentTarget);
                      setActiveTab(tab.id);
                      setMobileNavOpen(false);
                    }}
                    onKeyDown={handleAdminNavKeyDown}
                    onFocus={() => setRovingAdminTab(tab.id)}
                    tabIndex={effectiveRovingAdminTab === tab.id ? 0 : -1}
                    aria-current={isActive ? 'page' : undefined}
                    className={`flex h-9 w-full items-center gap-2 rounded-lg px-2.5 text-right text-[11px] font-semibold transition-colors cursor-pointer focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:outline-none ${
                      isActive ? 'bg-indigo-600 text-white' : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                    }`}
                  >
                    <TabIcon className="h-4 w-4 shrink-0" />
                    <span className="truncate">{tab.label}</span>
                  </button>
                );
              })}
            </section>
          ))}
        </nav>

        <footer className={`${mobileNavOpen ? 'block' : 'hidden'} space-y-2 border-t border-slate-800 p-3 lg:block`}>
          <div className="rounded-lg bg-slate-800/70 px-2.5 py-2">
            <p className="truncate text-xs font-bold text-slate-100">{currentUser?.fullName}</p>
            <p className="truncate text-[10px] text-slate-400 dir-ltr text-right">{currentUser?.email}</p>
          </div>
          {onOpenLogin && (
            <button
              type="button"
              onClick={onOpenLogin}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-indigo-600/90 px-3 py-2 text-xs font-bold text-white hover:bg-indigo-500"
            >
              <ArrowRightLeft className="h-3.5 w-3.5" />
              <span>تغییر حساب / ورود با اکانت دیگر</span>
            </button>
          )}
          {onExitAdmin && (
            <button
              type="button"
              onClick={onExitAdmin}
              className="w-full rounded-lg bg-white/10 px-3 py-2 text-center text-xs font-bold text-white hover:bg-white/20"
            >
              بازگشت به داشبورد مشاهده
            </button>
          )}
          {onLogout && (
            <button
              type="button"
              onClick={onLogout}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs font-bold text-rose-200 hover:bg-rose-500/20"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>خروج از حساب</span>
            </button>
          )}
        </footer>
      </aside>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="relative z-30 flex min-h-14 flex-wrap items-center justify-between gap-2 border-b border-[var(--habino-border)] bg-[var(--habino-surface)] px-4 py-2">
          <h1 className="truncate text-sm font-black text-slate-800">{activeSection?.title || 'کنسول مدیریت'}</h1>
          <div className="flex min-w-0 flex-wrap items-center gap-2 text-[10px]">
            <button
              type="button"
              onClick={toggleTheme}
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border transition-colors ${
                isDarkMode
                  ? 'border-slate-700 bg-slate-800 text-amber-300 hover:bg-slate-700'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
              }`}
              title={isDarkMode ? 'فعال‌کردن حالت روز' : 'فعال‌کردن حالت شب'}
              aria-label={isDarkMode ? 'فعال‌کردن حالت روز' : 'فعال‌کردن حالت شب'}
              aria-pressed={isDarkMode}
            >
              {isDarkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <span className="max-w-[40vw] truncate rounded-lg bg-slate-100 px-2.5 py-1.5 font-bold text-slate-700">
              مستأجر انتخاب‌شده: {selectedTenant?.name || 'نامشخص'}
            </span>
            {canViewSupportDesk && selectedTenant?.id && selectedTenant.id !== 'all' && (
              impersonationSession?.isActive ? (
                <button
                  type="button"
                  onClick={onEnterTenantPreview}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 font-bold text-white hover:bg-emerald-700"
                >
                  <Eye className="h-3.5 w-3.5" />
                  <span>ورود به داشبورد مشاهده</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => requestTenantObservation(selectedTenant.id)}
                  className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1.5 font-bold text-white hover:bg-blue-700"
                >
                  <Eye className="h-3.5 w-3.5" />
                  <span>مشاهده فضای کار</span>
                </button>
              )
            )}
            {onOpenLogin && (
              <button
                type="button"
                onClick={onOpenLogin}
                className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 font-bold text-indigo-700 hover:bg-indigo-100"
              >
                <ArrowRightLeft className="h-3.5 w-3.5" />
                <span>تغییر حساب</span>
              </button>
            )}
            <span className="shrink-0 rounded-lg bg-amber-50 px-2.5 py-1.5 font-bold text-amber-800">
              فقط‌خواندنی / غیرمالی
            </span>
          </div>
        </header>

        <main className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-4 sm:p-5">
          {getSupabaseConfig().isConfigured && hasLiveCloudSession === false && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950" role="status">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700 mt-0.5" />
                <div>
                  <p className="font-bold">نشست امنیتی مدیریت هنوز فعال نشده است</p>
                  <p className="mt-0.5 leading-relaxed text-amber-900">
                    اطلاعات فعلی فقط از حافظه مرورگر بازیابی شده‌اند و نشست ابری شما فعال یا معتبر نیست. برای مدیریت اپراتورها، مشاهده مستأجران و ثبت تغییرات، دوباره با ایمیل و رمز عبور خود وارد شوید.
                  </p>
                </div>
              </div>
              {onOpenLogin && (
                <button
                  type="button"
                  onClick={onOpenLogin}
                  className="shrink-0 inline-flex items-center justify-center gap-1.5 rounded-xl bg-amber-700 hover:bg-amber-800 px-3.5 py-2 text-xs font-bold text-white cursor-pointer"
                >
                  <ArrowRightLeft className="h-3.5 w-3.5" />
                  <span>ورود و فعال‌سازی نشست مدیریت</span>
                </button>
              )}
            </div>
          )}

          {actionFeedback && (
            <div className={`flex items-center justify-between gap-3 rounded-xl border p-3 text-xs animate-fadeIn ${
              actionFeedback.type === 'success'
                ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                : actionFeedback.type === 'error'
                  ? 'border-rose-300 bg-rose-50 text-rose-900'
                  : 'border-blue-300 bg-blue-50 text-blue-900'
            }`}>
              <div className="flex items-center gap-2">
                {actionFeedback.type === 'success' && <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />}
                {actionFeedback.type === 'error' && <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" />}
                {actionFeedback.type === 'info' && <RefreshCw className="h-4 w-4 shrink-0 animate-spin text-blue-600" />}
                <span>{actionFeedback.message}</span>
              </div>
              <button type="button" onClick={() => setActionFeedback(null)} className="shrink-0 text-slate-500 underline">
                بستن
              </button>
            </div>
          )}

      {activeTab === 'audit' && (canViewSupportDesk || canViewInfraAndAudit) && (
        <SystemAuditLogPanel
          tenantId={selectedTenant.id}
          tenantName={selectedTenant.name}
          consentActive={selectedTenantConsentActive}
        />
      )}

      {activeTab === 'infra' && canViewInfraAndAudit && (
        <AdminInfrastructureTab />
      )}

      {activeTab === 'guilds' && canViewInfraAndAudit && (
        <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5" dir="rtl">
          <div>
            <h2 className="font-black text-slate-900 text-sm">استراتژی اصناف کسب‌وکار</h2>
            <p className="mt-1 text-xs text-slate-500">تنظیمات سرفصل‌های دفتر کل و نرخ‌های مالیاتی پیش‌فرض به تفکیک اصناف.</p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {(Object.keys(GUILD_STRATEGIES) as GuildType[]).map(key => {
              const strategy = GUILD_STRATEGIES[key];
              return (
                <div key={key} className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2 text-xs">
                  <h3 className="font-bold text-slate-900">{strategy.nameFa}</h3>
                  <p className="text-slate-600 leading-relaxed">{strategy.description}</p>
                  <p className="text-slate-700">نرخ پیش‌فرض ارزش افزوده: <strong>٪{toPersianDigits(strategy.defaultTaxRate)}</strong></p>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {activeTab === 'rnd_lab' && canManageOperators && (
        <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5" dir="rtl">
          <div>
            <h2 className="font-black text-slate-900">آزمایشگاه مهندسی و رودمپ</h2>
            <p className="mt-1 text-xs text-slate-500">ابزارهای مهندسی و نقشهٔ راه فقط در این فضای بنیان‌گذار در دسترس هستند.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => setRndLabView('roadmap')} className="rounded-lg bg-indigo-50 px-3 py-2 text-xs font-bold text-indigo-800">رودمپ</button>
            <button type="button" onClick={() => setRndLabView('agents')} className="rounded-lg bg-violet-50 px-3 py-2 text-xs font-bold text-violet-800">استودیو ایجنت‌ها</button>
            <button type="button" onClick={() => setActiveTab('infra')} className="rounded-lg bg-sky-50 px-3 py-2 text-xs font-bold text-sky-800">پایش سلامت سامانه</button>
            <button type="button" onClick={() => setActiveTab('audit')} className="rounded-lg bg-amber-50 px-3 py-2 text-xs font-bold text-amber-800">گزارش‌های مهندسی</button>
          </div>
          <React.Suspense fallback={<p role="status" className="text-xs text-slate-500">در حال بارگذاری رودمپ مهندسی...</p>}>
            {rndLabView === 'roadmap' ? <EngineeringRoadmap /> : <EngineeringAgentsStudio />}
          </React.Suspense>
        </section>
      )}

      {activeTab === 'pos_survey' && canViewBilling && (
        <AdminPosDeviceSurvey tenants={tenantDirectory} />
      )}

      {activeTab === 'inbox' && canViewSupportDesk && (
        <SupportMessagingCenter
          mode="support"
          tenants={tenantDirectory}
          onRequestReadOnlyPreview={(tenantId, reason) => handleImpersonateTenant(tenantId, reason)}
          onQuickCreateSupportNote={handleQuickCreateSupportNote}
        />
      )}

      {/* TAB 1: Tenants Workdesk & Directory */}
      {activeTab === 'tenants' && (canViewSupportDesk || canViewBilling) && (
        <div className="space-y-3">
          <div className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-white p-3 lg:flex-row lg:items-center">
            <div className="relative min-w-0 flex-1">
              <Search className="absolute right-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={searchTerm}
                onChange={event => setSearchTerm(event.target.value)}
                placeholder="جستجو بر اساس نام، شناسه، مالک یا موبایل..."
                className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pr-9 pl-3 text-xs focus:outline-hidden focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div className="flex items-center gap-2">
              <Filter className="h-4 w-4 shrink-0 text-slate-400" />
              <select
                value={planFilter}
                onChange={event => setPlanFilter(event.target.value)}
                className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
              >
                <option value="all">همه پلن‌ها</option>
                <option value="starter">پایه (Starter)</option>
                <option value="professional">حرفه‌ای (Pro)</option>
                <option value="enterprise">سازمانی (Enterprise)</option>
              </select>
            </div>
            <button
              type="button"
              onClick={() => setTenantSummaryRefreshKey(key => key + 1)}
              disabled={tenantSummaryLoading}
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700 disabled:opacity-50"
            >
              <RefreshCw className={`h-4 w-4 ${tenantSummaryLoading ? 'animate-spin' : ''}`} />
              تازه‌سازی
            </button>
            <span className="shrink-0 text-[11px] font-bold text-slate-500">
              {toPersianDigits(filteredTenants.length)} مستأجر
            </span>
          </div>
          {tenantSummaryError && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">{tenantSummaryError}</p>}
          {tenantSummaryLoading && <p role="status" className="text-xs text-slate-500">در حال دریافت خلاصهٔ غیرمالی مستأجران...</p>}
          {!tenantSummaryLoading && tenantDirectory.length === 0 && !tenantSummaryError && (
            <p className="rounded-xl border border-slate-200 bg-white p-4 text-xs text-slate-500">مستأجری برای نمایش در دسترس نیست.</p>
          )}

          <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
            <table className="w-full min-w-[950px] border-collapse text-right text-xs">
              <thead className="bg-slate-50 text-[10px] font-bold text-slate-500">
                <tr>
                  <th className="px-3 py-2.5">کسب‌وکار / شناسه</th>
                  <th className="px-3 py-2.5">مالک و تماس</th>
                  <th className="px-3 py-2.5">پلن و وضعیت</th>
                  <th className="px-3 py-2.5">مجوز مشاهده</th>
                  <th className="px-3 py-2.5">اقدامات سریع</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {paginatedTenants.map(t => {
              const isSelected = t.id === selectedTenantId;
              const isCurrentActive = t.id === activeTenant.id;
              const sub = t.subscription;
              const isTrial = sub?.status === 'trial';
              const remainingTrial = sub?.trialDaysRemaining ?? 30;
              const consentActive = t.metadata.allowSupportReadOnlyAccess === true &&
                !!t.metadata.supportAccessGrantedUntil &&
                new Date(t.metadata.supportAccessGrantedUntil).getTime() > Date.now();

              return (
                <tr
                  key={t.id}
                  onClick={() => setSelectedTenantId(t.id)}
                  aria-selected={isSelected}
                  className={`cursor-pointer transition-colors hover:bg-blue-50/50 ${isSelected ? 'bg-blue-50/70' : 'bg-white'}`}
                >
                  <td className="px-3 py-2.5">
                    <p className="font-bold text-slate-900">{t.name}</p>
                    <p className="mt-0.5 flex items-center gap-2 font-mono text-[10px] text-slate-500">
                      <span>{t.id}</span>
                      {isCurrentActive && <span className="rounded-full bg-emerald-100 px-2 py-0.5 font-sans font-bold text-emerald-800">فعال مرورگر</span>}
                    </p>
                  </td>
                  <td className="px-3 py-2.5">
                    <p className="font-semibold text-slate-800">{t.ownerName || 'ثبت‌نشده'}</p>
                    {(canViewSupportDesk || canViewBilling || canManageOperators) && (
                      <p className="mt-0.5 font-mono text-[10px] text-slate-500">{t.ownerPhone || '—'}</p>
                    )}
                  </td>
                  <td className="px-3 py-2.5">
                    <p className="font-bold text-indigo-700">{sub?.planNameFa || 'پایه'}</p>
                    <span className={`mt-1 inline-block rounded-md px-2 py-0.5 text-[10px] font-bold ${
                      t.status === 'suspended' || sub?.isSuspended
                        ? 'bg-rose-100 text-rose-800'
                        : isTrial
                          ? 'bg-amber-100 text-amber-900'
                          : 'bg-emerald-100 text-emerald-800'
                    }`}>
                      {t.status === 'suspended' || sub?.isSuspended
                        ? 'معلق / قفل'
                        : isTrial ? `تست ${toPersianDigits(remainingTrial)} روزه` : 'فعال'}
                    </span>
                  </td>
                  <td className="px-3 py-2.5">
                    {consentActive
                      ? <span className="font-bold text-emerald-700">با رضایت</span>
                      : <span className="font-bold text-amber-700">نیازمند دلیل</span>}
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="flex items-center gap-1.5">
                      {canManageOperators && (
                        <button
                          type="button"
                          onClick={event => {
                            event.stopPropagation();
                            setSelectedTenantId(t.id);
                            setTenantEditOpen(true);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2 py-1.5 text-[10px] font-bold text-amber-800 hover:bg-amber-100"
                        >
                          <Pencil className="h-3 w-3" />
                          ویرایش
                        </button>
                      )}
                      {canViewSupportDesk && (
                        <button
                          type="button"
                          onClick={event => {
                            event.stopPropagation();
                            requestTenantObservation(t.id);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2 py-1.5 text-[10px] font-bold text-white hover:bg-blue-700"
                        >
                          <Eye className="h-3 w-3" />
                          مشاهده
                        </button>
                      )}
                      {canViewBilling && (
                        <button
                          type="button"
                          onClick={event => {
                            event.stopPropagation();
                            setSelectedTenantId(t.id);
                            setActiveTab('license');
                          }}
                          className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2 py-1.5 text-[10px] font-bold text-indigo-700 hover:bg-indigo-100"
                        >
                          <Key className="h-3 w-3" />
                          لایسنس
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
                {filteredTenants.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-3 py-8 text-center text-xs text-slate-500">مستأجری با این جستجو پیدا نشد.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-3 py-2">
            <span className="text-[11px] font-semibold text-slate-600">
              صفحه {toPersianDigits(tenantPage)} از {toPersianDigits(totalTenantPages)}
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setTenantPage(page => Math.max(1, page - 1))}
                disabled={tenantPage <= 1}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-[11px] font-bold text-slate-700 disabled:opacity-40"
              >
                قبلی
              </button>
              <button
                type="button"
                onClick={() => setTenantPage(page => Math.min(totalTenantPages, page + 1))}
                disabled={tenantPage >= totalTenantPages}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-[11px] font-bold text-slate-700 disabled:opacity-40"
              >
                بعدی
              </button>
            </div>
          </div>
        </div>
      )}

{/* TAB 3: Centralized License Management */}
      {canViewBilling && activeTab === 'license' && (
        <div className="space-y-4">
          <React.Suspense fallback={<div role="status" className="p-6 text-center text-sm text-slate-500" dir="rtl">در حال بارگذاری مدیریت لایسنس...</div>}>
            <AdminLicenseManager defaultTab="master" tenantsOverride={tenantDirectory} initialTenantId={selectedTenantId} />
          </React.Suspense>
        </div>
      )}

      {/* TAB: Super Admin Management */}
      {canManageOperators && activeTab === 'super_admin' && (
        <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-xs space-y-6">
          <div>
            <h3 className="font-bold text-slate-900 flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-amber-600" />
              مدیریت سوپر ادمینان پلتفرم
            </h3>
            <p className="text-sm text-slate-500 mt-1">
              تعریف، تغییر و لغو نقش سوپرادمین برای کاربران پلتفرم هابینو. فقط بنیان‌گذار مجاز به این عملیات است.
            </p>
          </div>

          {operatorsError && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">{operatorsError}</p>}
          {operatorsLoading ? (
            <p role="status" className="text-xs text-slate-500">در حال بارگذاری اپراتورهای واقعی پلتفرم...</p>
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-slate-200 p-4">
              <table className="w-full min-w-[700px] text-right text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="pb-2 font-medium">نام</th>
                    <th className="pb-2 font-medium">ایمیل</th>
                    <th className="pb-2 font-medium">سطح و نقش پایه</th>
                    <th className="pb-2 font-medium">آخرین ورود</th>
                    <th className="pb-2 font-medium">عملیات</th>
                  </tr>
                </thead>
                <tbody>
                  {platformOperators.map(operator => (
                    <tr key={operator.id} className="border-b border-slate-100">
                      <td className="py-3 font-semibold text-slate-800">{operator.fullName || 'نام ثبت‌نشده'}</td>
                      <td className="py-3 text-slate-600">{operator.email}</td>
                      <td className="py-3">
                        <span className={`rounded-md px-2 py-1 text-xs font-bold ${
                          operator.adminTier === 'founder' ? 'bg-amber-100 text-amber-800'
                            : operator.adminTier === 'billing' ? 'bg-indigo-100 text-indigo-800'
                              : operator.adminTier === 'sre' ? 'bg-sky-100 text-sky-800'
                                : 'bg-teal-100 text-teal-800'
                        }`}>
                          {{ founder: 'بنیان‌گذار', support: 'پشتیبان مستأجران', billing: 'مالی و لایسنس', sre: 'زیرساخت و SRE' }[operator.adminTier]}
                        </span>
                        <p className="mt-1 text-[10px] text-slate-500">
                          نقش پایه: {operator.role === 'super_admin' ? 'سوپرادمین' : 'اپراتور پلتفرم'}
                        </p>
                      </td>
                      <td className="py-3 text-xs text-slate-500">{operator.lastSignInAt ? new Date(operator.lastSignInAt).toLocaleString('fa-IR') : 'ثبت نشده'}</td>
                      <td className="py-3">
                        {operator.email.toLowerCase() !== 'tehrani.smart51@gmail.com' && (
                          <button
                            type="button"
                            onClick={() => setPendingRoleChange(operator)}
                            className="rounded-lg bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100"
                          >
                            لغو نقش اپراتور
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                  {!platformOperators.length && <tr><td colSpan={5} className="py-5 text-center text-xs text-slate-400">اپراتور پلتفرمی ثبت نشده است.</td></tr>}
                </tbody>
              </table>
            </div>
          )}

          <form onSubmit={handleNewOperatorSubmit} className="rounded-2xl border border-slate-200 p-5">
            <h4 className="mb-4 font-bold text-slate-900">تعیین نقش اپراتور پلتفرم یا اتصال مدیر مستأجر</h4>
            <div className="grid gap-4 md:grid-cols-2">
              <label className="text-xs font-bold text-slate-700">
                ایمیل کاربر
                <input
                  type="email"
                  value={newOperatorEmail}
                  onChange={event => setNewOperatorEmail(event.target.value)}
                  required
                  placeholder="example@habino.ir"
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-sm font-normal"
                />
              </label>
              <label className="text-xs font-bold text-slate-700">
                سطح دسترسی
                <select
                  value={newOperatorRoleSelection}
                  onChange={event => {
                    setNewOperatorRoleSelection(event.target.value as AdminTier | 'tenant_owner');
                  }}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-sm font-normal"
                >
                  <option value="founder">بنیان‌گذار (سوپرادمین)</option>
                  <option value="support">پشتیبان مستأجران</option>
                  <option value="billing">مالی و لایسنس</option>
                  <option value="sre">زیرساخت و SRE</option>
                  <option value="tenant_owner">مدیر مستأجر (اتصال به سازمان)</option>
                </select>
              </label>
              {newOperatorRoleSelection === 'tenant_owner' && (
                <label className="text-xs font-bold text-slate-700 md:col-span-2">
                  مستأجر مقصد (برای تخصیص tenant_id و دسترسی مالک)
                  <select
                    value={newOperatorTenantId}
                    onChange={event => setNewOperatorTenantId(event.target.value)}
                    required
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-sm font-normal"
                  >
                    <option value="">انتخاب مستأجر...</option>
                    {tenantDirectory.map(t => (
                      <option key={t.id} value={t.id}>
                        {t.name} {t.ownerEmail ? `(${t.ownerEmail})` : '(بدون ایمیل مالک)'}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
            <button
              type="submit"
              disabled={operatorActionLoading}
              className="mt-4 inline-flex items-center gap-2 rounded-xl bg-indigo-700 px-5 py-2.5 text-sm font-bold text-white disabled:opacity-50"
            >
              <ShieldCheck className="h-4 w-4" />
              اعمال تغییر نقش
            </button>
          </form>

          {/* Important Notes */}
          <div className="bg-amber-50 border border-amber-200 rounded-2xl p-5">
            <h4 className="font-bold text-amber-900 mb-2">⚠️ نکات امنیتی مهم</h4>
            <ul className="text-sm text-amber-800 space-y-1 list-disc pl-4">
              <li>سوپرادمین دسترسی فراگیر به کل پلتفرم و تمام مستأجران دارد.</li>
              <li>نمی‌توان آخرین سوپرادمین را بدون معرفی جایگزين تغییر نقش داد.</li>
              <li>تقریرات هوش صوتی سیناپس: تغییر نقش نیازمند تأیید صوتی صریح بنیان‌گذار است.</li>
              <li>تمام تغییرات در لاگ ممیزی سیستمی ثبت می‌شود.</li>
              <li>ایمیل بنیان‌گذار <code className="font-mono text-xs bg-amber-200 px-1 py-0.5 rounded">tehrani.smart51@gmail.com</code> همواره به عنوان سوپرادمین حفظ می‌شود.</li>
            </ul>
          </div>
</div>
      )}

      {/* TAB: Landing Site Builder (Founder Only) */}
      {canManageOperators && activeTab === 'landing_builder' && (
        <React.Suspense
          fallback={
            <div role="status" className="p-6 text-center text-sm text-slate-500" dir="rtl">
              در حال بارگذاری سایت‌ساز...
            </div>
          }
        >
          <LandingSiteBuilder />
        </React.Suspense>
      )}

      {pendingImpersonationTenantId && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/60 p-4" role="presentation">
          <form
            onSubmit={event => {
              event.preventDefault();
              if (!impersonationReason.trim()) return;
              void handleImpersonateTenant(pendingImpersonationTenantId, impersonationReason.trim());
            }}
            className="w-full max-w-lg space-y-4 rounded-2xl bg-white p-6 shadow-2xl"
            role="dialog"
            aria-modal="true"
            aria-labelledby="impersonation-reason-title"
            dir="rtl"
          >
            <h2 id="impersonation-reason-title" className="font-black text-slate-900">ثبت دلیل اضطراری مشاهده</h2>
            <p className="text-xs leading-6 text-slate-600">
              برای مستأجر «{tenantDirectory.find(tenant => tenant.id === pendingImpersonationTenantId)?.name || pendingImpersonationTenantId}» رضایت معتبر ثبت نشده است. دلیل مشاهده باید ثبت شود؛ دسترسی همچنان فقط‌خواندنی و حداکثر ۳۰ دقیقه است.
            </p>
            <textarea
              value={impersonationReason}
              onChange={event => setImpersonationReason(event.target.value)}
              required
              minLength={8}
              maxLength={180}
              rows={4}
              autoFocus
              placeholder="دلیل مشخص و مرتبط با درخواست پشتیبانی را بنویسید..."
              className="w-full rounded-xl border border-slate-200 p-3 text-sm"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => { setPendingImpersonationTenantId(null); setImpersonationReason(''); }} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-700">انصراف</button>
              <button type="submit" disabled={isProcessing || impersonationReason.trim().length < 8} className="rounded-xl bg-amber-700 px-4 py-2 text-xs font-bold text-white disabled:opacity-50">ثبت دلیل و شروع مشاهده</button>
            </div>
          </form>
        </div>
      )}

      {pendingOperatorChange && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/60 p-4" role="presentation">
          <div className="w-full max-w-md space-y-4 rounded-2xl bg-white p-6 shadow-2xl" role="dialog" aria-modal="true" aria-labelledby="operator-change-title" dir="rtl">
            <h2 id="operator-change-title" className="font-black text-slate-900">تأیید تغییر نقش کاربر</h2>
            <p className="text-xs leading-6 text-slate-600">
              {pendingOperatorChange.role === 'tenant_owner'
                ? `نقش ${pendingOperatorChange.email} به «مدیر مستأجر» برای سازمان انتخاب‌شده تنظیم شود؟`
                : `نقش ${pendingOperatorChange.email} به «${pendingOperatorChange.adminTier ? ({ founder: 'بنیان‌گذار', support: 'پشتیبان مستأجران', billing: 'مالی و لایسنس', sre: 'زیرساخت و SRE' }[pendingOperatorChange.adminTier]) : ''}» تغییر کند؟`}
            </p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setPendingOperatorChange(null)} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-700">انصراف</button>
              <button type="button" disabled={operatorActionLoading} onClick={() => void handleUpdatePlatformRole(pendingOperatorChange.email, pendingOperatorChange.role, pendingOperatorChange.adminTier, pendingOperatorChange.tenantId)} className="rounded-xl bg-indigo-700 px-4 py-2 text-xs font-bold text-white disabled:opacity-50">تأیید تغییر</button>
            </div>
          </div>
        </div>
      )}

      {pendingRoleChange && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/60 p-4" role="presentation">
          <div className="w-full max-w-md space-y-4 rounded-2xl bg-white p-6 shadow-2xl" role="dialog" aria-modal="true" aria-labelledby="operator-revoke-title" dir="rtl">
            <h2 id="operator-revoke-title" className="font-black text-slate-900">لغو نقش اپراتور</h2>
            <p className="text-xs leading-6 text-slate-600">نقش پلتفرمی {pendingRoleChange.email} به مدیر مستأجر تغییر می‌کند. در صورت نداشتن مستأجر قبلی، سازمان مقصد را انتخاب کنید.</p>
            <label className="block text-xs font-bold text-slate-700">
              مستأجر مقصد (اختیاری در صورت داشتن سازمان قبلی)
              <select
                value={revokeTargetTenantId}
                onChange={event => setRevokeTargetTenantId(event.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 p-2 text-xs font-normal"
              >
                <option value="">بازیابی خودکار سازمان قبلی کاربر</option>
                {tenantDirectory.map(t => (
                  <option key={t.id} value={t.id}>
                    {t.name} {t.ownerEmail ? `(${t.ownerEmail})` : ''}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => { setPendingRoleChange(null); setRevokeTargetTenantId(''); }} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-700">انصراف</button>
              <button type="button" disabled={operatorActionLoading} onClick={() => void handleUpdatePlatformRole(pendingRoleChange.email, 'tenant_owner', null, revokeTargetTenantId || undefined)} className="rounded-xl bg-rose-700 px-4 py-2 text-xs font-bold text-white disabled:opacity-50">تأیید لغو نقش</button>
            </div>
          </div>
        </div>
      )}

      {tenantEditOpen && canManageOperators && (
        <div className="fixed inset-0 z-[60] bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4" dir="rtl">
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby="tenant-edit-title"
            onSubmit={handleSaveTenantAccount}
            className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-xl p-6 space-y-4"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 id="tenant-edit-title" className="text-base font-black text-slate-900">
                  ویرایش فضای کاری مستأجر
                </h2>
                <p className="text-xs text-slate-500 mt-1">{selectedTenant.name} · {selectedTenant.id}</p>
              </div>
              <button
                type="button"
                onClick={() => setTenantEditOpen(false)}
                disabled={isProcessing}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                aria-label="بستن"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-xl p-3">
              تعلیق، قابل‌بازگشت است و هیچ داده‌ای را حذف نمی‌کند. ایمیل این فرم، ایمیل تماس مالک است و اطلاعات ورود را تغییر نمی‌دهد.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="text-xs font-semibold text-slate-700 space-y-1">
                <span>نام کسب‌وکار</span>
                <input
                  required
                  value={tenantEditForm.name}
                  onChange={event => setTenantEditForm(form => ({ ...form, name: event.target.value }))}
                  className="w-full p-2.5 border border-slate-300 rounded-lg"
                />
              </label>
              <label className="text-xs font-semibold text-slate-700 space-y-1">
                <span>نام مالک</span>
                <input
                  required
                  value={tenantEditForm.ownerName}
                  onChange={event => setTenantEditForm(form => ({ ...form, ownerName: event.target.value }))}
                  className="w-full p-2.5 border border-slate-300 rounded-lg"
                />
              </label>
              <label className="text-xs font-semibold text-slate-700 space-y-1">
                <span>ایمیل تماس مالک</span>
                <input
                  required
                  type="email"
                  value={tenantEditForm.ownerEmail}
                  onChange={event => setTenantEditForm(form => ({ ...form, ownerEmail: event.target.value }))}
                  className="w-full p-2.5 border border-slate-300 rounded-lg"
                />
              </label>
              <label className="text-xs font-semibold text-slate-700 space-y-1">
                <span>شماره تماس</span>
                <input
                  value={tenantEditForm.ownerPhone}
                  onChange={event => setTenantEditForm(form => ({ ...form, ownerPhone: event.target.value }))}
                  className="w-full p-2.5 border border-slate-300 rounded-lg"
                />
              </label>
              <label className="text-xs font-semibold text-slate-700 space-y-1">
                <span>صنف</span>
                <select
                  value={tenantEditForm.guildType}
                  onChange={event => setTenantEditForm(form => ({ ...form, guildType: event.target.value as GuildType }))}
                  className="w-full p-2.5 border border-slate-300 rounded-lg bg-white"
                >
                  <option value="services">خدماتی</option>
                  <option value="technology">فناوری</option>
                  <option value="contracting">پیمانکاری</option>
                  <option value="commercial">بازرگانی</option>
                </select>
              </label>
              <label className="text-xs font-semibold text-slate-700 space-y-1">
                <span>وضعیت فضای کاری</span>
                <select
                  value={tenantEditForm.status}
                  onChange={event => setTenantEditForm(form => ({
                    ...form,
                    status: event.target.value as 'active' | 'suspended' | 'trial'
                  }))}
                  className="w-full p-2.5 border border-slate-300 rounded-lg bg-white"
                >
                  <option value="active">فعال</option>
                  <option value="suspended">معلق (قابل‌بازگشت)</option>
                  <option value="trial">آزمایشی</option>
                </select>
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setTenantEditOpen(false)}
                disabled={isProcessing}
                className="px-4 py-2 rounded-lg text-xs font-bold text-slate-600 hover:bg-slate-100"
              >
                انصراف
              </button>
              <button
                type="submit"
                disabled={isProcessing}
                className="px-4 py-2 rounded-lg text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white flex items-center gap-2 disabled:opacity-60"
              >
                <Save className="w-4 h-4" />
                {isProcessing ? 'در حال ذخیره...' : 'ذخیره تغییرات'}
              </button>
            </div>
          </form>
        </div>
      )}
        </main>
      </div>
    </div>
  );
};

export default HabinoAdminPanel;
