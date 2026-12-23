import React, { useState, useEffect, useRef } from 'react';
import { useAccounting } from '../lib/store';
import { requestSupabaseLogin } from '../lib/supabaseAuth';
import { supabase } from '../lib/supabase';
import { EmergencyLockPinCard } from './EmergencyLockPinCard';
import { CurrencyType, InvoiceTemplate, InvoiceDesignConfig, SSODisketteConfig } from '../types';
import {
  Settings as SettingsIcon,
  Save,
  Building,
  Building2,
  Phone,
  MapPin,
  DollarSign,
  Percent,
  ShieldCheck,
  Database,
  Key,
  Download,
  Palette,
  FileCheck2,
  Sliders,
  X,
  CheckCircle2,
  AlertCircle,
  Loader2,
  RefreshCw,
  Lock,
  FileText,
  Sparkles,
  CreditCard,
  MessageSquare,
  User,
  Upload,
  Trash2,
  Image as ImageIcon,
  Type,
  RotateCcw
} from 'lucide-react';
import { getRemainingDays, TIER_DETAILS } from '../lib/licenseEngine';
import { downloadBackupJson } from '../lib/backupEngine';
import { compressImageToPngDataUrl } from '../lib/imageAssets';
import { InvoiceTemplateThumbnail } from './common/InvoiceTemplateThumbnail';
import { getStoredSSOConfig, saveStoredSSOConfig } from '../lib/payrollEngine';
import { COLOR_PALETTES, FONT_OPTIONS, InvoiceSettingsModal, TEMPLATE_METADATA } from './InvoiceSettingsModal';
import { SecuritySettingsTab } from './settings/SecuritySettingsTab';
import { TenantPosDeviceSurvey } from './PosDeviceSurvey';
import SupportMessagingCenter from './SupportMessagingCenter';
import { TenantCrmAuditLogs } from './TenantCrm';
import { collectSanitizedDiagnosticsBundle, formatDiagnosticBundleForSupport } from '../lib/clientDiagnosticsBundle';
import { OnlineAddressMapPicker } from './common/OnlineAddressMapPicker';
import { FieldHelpTooltip } from './common/FieldHelpTooltip';
import {
  AuditCategoryFilter,
  SystemAuditEvent,
  getAuditActionLabelFa,
  getAuditOutcomeLabelFa,
  getAuditResourceLabelFa,
  getAuditRoleLabelFa,
  listPaginatedAuditEvents
} from '../lib/systemAuditService';
import { toPersianDigits } from '../lib/currencyUtils';
import { HabinoAuthEngine } from '../lib/authEngine';
import {
  applyThemePreset,
  getStoredThemePreset,
  isThemePresetId,
  persistThemePreferencesToCloud,
  THEME_PRESETS
} from '../lib/themePresets';

export type SettingsSubTab = 'business' | 'invoices' | 'security' | 'pos_survey' | 'support' | 'audit';

export interface SettingsProps {
  onClose?: () => void;
  activeSubTab?: SettingsSubTab;
  onSubTabChange?: (tab: SettingsSubTab) => void;
  hideInnerTabs?: boolean;
}

export const Settings: React.FC<SettingsProps> = ({
  onClose,
  activeSubTab: controlledActiveSubTab,
  onSubTabChange,
  hideInnerTabs = false
}) => {
  const {
    settings,
    updateSettings,
    license,
    triggerManualBackup,
    isSupabaseLive,
    isOnline,
    hasAuthenticatedSupabaseSession,
    activeTenant,
    activeTenantId,
    currentUser,
    impersonationSession,
    hasPermission,
    executeFactoryReset
  } = useAccounting();
  const isReadOnlyImpersonation = impersonationSession?.isActive === true && impersonationSession.readOnly;
  const canManageWorkspace = currentUser?.role === 'super_admin' ||
    hasPermission('tenant:manage_settings');
  const isCloudAuthenticated = isSupabaseLive && hasAuthenticatedSupabaseSession && isOnline;
  const needsCloudLogin = isSupabaseLive && !hasAuthenticatedSupabaseSession && isOnline;
  const isSuperAdmin = currentUser?.role === 'super_admin';
  const [isUpdatingSupportAccess, setIsUpdatingSupportAccess] = useState(false);
  const [supportAccessFeedback, setSupportAccessFeedback] = useState<string | null>(null);
  const [supportAccessClock, setSupportAccessClock] = useState(Date.now());
  const [diagnosticReportFeedback, setDiagnosticReportFeedback] = useState<string | null>(null);
  const [isPreparingDiagnosticReport, setIsPreparingDiagnosticReport] = useState(false);

  const isDirtyRef = useRef(false);
  const isEmployerManuallyOverriddenRef = useRef(false);
  const [name, setName] = useState(settings.name);
  const [ownerName, setOwnerName] = useState(settings.ownerName || '');
  const [legalName, setLegalName] = useState(settings.legalName || '');
  const [phone, setPhone] = useState(settings.phone);
  const [economicCode, setEconomicCode] = useState(settings.economicCode || '');
  const [address, setAddress] = useState(settings.address);
  const [postalCode, setPostalCode] = useState(settings.postalCode || '');
  const [latitude, setLatitude] = useState<number | undefined>(settings.lat ?? settings.latitude);
  const [longitude, setLongitude] = useState<number | undefined>(settings.lng ?? settings.longitude);
  const [currency, setCurr] = useState<CurrencyType>(settings.currency);
  const [enableVat, setEnableVat] = useState<boolean>(
    settings.defaultInvoiceDesign?.showTaxColumn ?? (settings.defaultTaxRate > 0)
  );
  const [defaultTaxRate, setDefaultTaxRate] = useState<number>(settings.defaultTaxRate || 10);
  const [invoiceNote, setInvoiceNote] = useState(settings.invoiceNote || '');
  const [invoiceTerms, setInvoiceTerms] = useState(settings.invoiceTerms || '');
  const [logoUrl, setLogoUrl] = useState<string>(settings.logoUrl || '');
  const [logoError, setLogoError] = useState<string | null>(null);
  const [isProcessingLogo, setIsProcessingLogo] = useState<boolean>(false);
  const logoInputRef = useRef<HTMLInputElement>(null);
  const buildDesignDraft = (source?: InvoiceDesignConfig): InvoiceDesignConfig => ({
    primaryColor: source?.primaryColor || '#0F766E',
    fontFamily: source?.fontFamily || 'vazir',
    showLogo: source?.showLogo ?? true,
    showStamp: source?.showStamp ?? true,
    showSignature: source?.showSignature ?? true,
    showWatermark: source?.showWatermark ?? true,
    showTaxColumn: source?.showTaxColumn ?? (settings.defaultTaxRate > 0),
    showDiscountColumn: source?.showDiscountColumn ?? true,
    showPreviousBalance: source?.showPreviousBalance ?? true,
    defaultPaperFormat: source?.defaultPaperFormat || 'a4',
    secondaryThermalFormat: source?.secondaryThermalFormat || 'thermal_80',
    headerTitle: source?.headerTitle || '',
    notesTitle: source?.notesTitle || 'توضیحات:',
    signatureSignerTitle: source?.signatureSignerTitle || 'مهر و امضای مجاز صادرکننده'
  });
  const [invoiceDesignDraft, setInvoiceDesignDraft] = useState<InvoiceDesignConfig>(() =>
    buildDesignDraft(settings.defaultInvoiceDesign)
  );
  const isPlaceholderEmployerName = (value?: string) => {
    const trimmed = (value || '').trim();
    return !trimmed || trimmed === 'مهندس حسام طهرانی';
  };

  const resolveSyncedSsoConfig = (
    baseSso: SSODisketteConfig,
    resolvedOwnerName: string
  ): SSODisketteConfig => {
    const trimmedOwner = resolvedOwnerName.trim();
    const shouldSync =
      isPlaceholderEmployerName(baseSso.employerName) ||
      (!isEmployerManuallyOverriddenRef.current && Boolean(trimmedOwner));
    return {
      ...baseSso,
      employerName: shouldSync ? trimmedOwner : baseSso.employerName
    };
  };

  const [ssoConfig, setSsoConfig] = useState<SSODisketteConfig>(() => {
    const base = settings.ssoConfig || getStoredSSOConfig(activeTenantId);
    return resolveSyncedSsoConfig(base, settings.ownerName || '');
  });

  // Reset dirty flag on tenant switch
  useEffect(() => {
    isDirtyRef.current = false;
    isEmployerManuallyOverriddenRef.current = false;
  }, [activeTenantId]);

  // همگام‌سازی بلادرنگ فیلدهای فرم با تنظیمات پایدار ذخیره‌شده (در صورت عدم تغییر دستی توسط کاربر)
  useEffect(() => {
    if (!isDirtyRef.current) {
      const nextOwnerName = settings.ownerName || '';
      setName(settings.name || 'شرکت هابینو');
      setOwnerName(nextOwnerName);
      setLegalName(settings.legalName || '');
      setPhone(settings.phone || '');
      setEconomicCode(settings.economicCode || '');
      setAddress(settings.address || '');
      setPostalCode(settings.postalCode || '');
      setLatitude(settings.lat ?? settings.latitude);
      setLongitude(settings.lng ?? settings.longitude);
      setCurr(settings.currency || 'IRT');
      setEnableVat(settings.defaultInvoiceDesign?.showTaxColumn ?? (settings.defaultTaxRate > 0));
      setDefaultTaxRate(settings.defaultTaxRate || 10);
      setInvoiceNote(settings.invoiceNote || '');
      setInvoiceTerms(settings.invoiceTerms || '');
      setLogoUrl(settings.logoUrl || '');
      setInvoiceDesignDraft(buildDesignDraft(settings.defaultInvoiceDesign));
      const baseSso = settings.ssoConfig || getStoredSSOConfig(activeTenantId);
      setSsoConfig(resolveSyncedSsoConfig(baseSso, nextOwnerName));
    }
  }, [settings, activeTenantId]);

  // UI state for Save operations
  const [internalActiveTab, setInternalActiveTab] = useState<SettingsSubTab>('business');
  const activeTab = controlledActiveSubTab ?? internalActiveTab;
  const setActiveTab = (tab: SettingsSubTab) => {
    setInternalActiveTab(tab);
    onSubTabChange?.(tab);
  };
  const [tenantAuditEvents, setTenantAuditEvents] = useState<SystemAuditEvent[]>([]);
  const [tenantAuditLoading, setTenantAuditLoading] = useState(false);
  const [tenantAuditError, setTenantAuditError] = useState('');
  const [tenantAuditPage, setTenantAuditPage] = useState(1);
  const [tenantAuditTotalPages, setTenantAuditTotalPages] = useState(1);
  const [tenantAuditTotalCount, setTenantAuditTotalCount] = useState(0);
  const [tenantAuditCategory, setTenantAuditCategory] = useState<AuditCategoryFilter>('all');
  const [tenantAuditSearch, setTenantAuditSearch] = useState('');
  const [tenantAuditDays, setTenantAuditDays] = useState<'7' | '30' | '90' | 'all'>('30');
  const [tenantAuditRefreshKey, setTenantAuditRefreshKey] = useState(0);

  useEffect(() => {
    setTenantAuditPage(1);
  }, [activeTenantId, tenantAuditCategory, tenantAuditDays, tenantAuditSearch]);

  useEffect(() => {
    if (activeTab !== 'audit') return;
    const tId = activeTenantId && activeTenantId !== 'all' ? activeTenantId : currentUser?.tenantId;
    if (!tId) {
      setTenantAuditEvents([]);
      setTenantAuditTotalCount(0);
      setTenantAuditTotalPages(1);
      setTenantAuditError('فضای کاری برای بارگذاری لاگ امنیتی مشخص نیست.');
      setTenantAuditLoading(false);
      return;
    }
    let cancelled = false;
    setTenantAuditLoading(true);
    setTenantAuditError('');
    listPaginatedAuditEvents({
      tenantId: tId,
      page: tenantAuditPage,
      pageSize: 30,
      category: tenantAuditCategory,
      logScope: 'tenant_security',
      days: tenantAuditDays,
      search: tenantAuditSearch
    })
      .then(res => {
        if (!cancelled) {
          setTenantAuditEvents(res.events);
          setTenantAuditTotalCount(res.totalCount);
          setTenantAuditTotalPages(res.totalPages);
          setTenantAuditLoading(false);
        }
      })
      .catch(cause => {
        if (!cancelled) {
          setTenantAuditEvents([]);
          setTenantAuditTotalCount(0);
          setTenantAuditTotalPages(1);
          setTenantAuditError(cause instanceof Error ? cause.message : 'بارگذاری لاگ امنیتی مستأجر ناموفق بود.');
          setTenantAuditLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, activeTenantId, currentUser?.tenantId, tenantAuditPage, tenantAuditCategory, tenantAuditDays, tenantAuditSearch, tenantAuditRefreshKey]);

  const [isSaving, setIsSaving] = useState(false);
  const [isSavingInvoices, setIsSavingInvoices] = useState(false);
  const [invoiceSaveSuccess, setInvoiceSaveSuccess] = useState(false);
  const [invoiceSaveMessage, setInvoiceSaveMessage] = useState('');
  const [themeSaveMessage, setThemeSaveMessage] = useState('');
  const [saveStatus, setSaveStatus] = useState<'idle' | 'success' | 'error'>('idle');
  const [saveMessage, setSaveMessage] = useState('');
  const [showDesignModal, setShowDesignModal] = useState(false);
  const [themePreference, setThemePreference] = useState<'auto' | 'light' | 'dark'>(() => {
    const stored = currentUser?.themeMode || settings.themeMode || localStorage.getItem('habino_desktop_theme');
    return stored === 'dark' || stored === 'light' || stored === 'auto' ? stored : 'auto';
  });
  const [themePreset, setThemePreset] = useState(() =>
    currentUser?.themePreset || settings.themePreset || getStoredThemePreset()
  );
  const [showResetModal, setShowResetModal] = useState(false);
  const [resetMfaFactorId, setResetMfaFactorId] = useState<string | null>(null);
  const [resetMfaCode, setResetMfaCode] = useState('');
  const [resetMfaStatus, setResetMfaStatus] = useState<'idle' | 'loading' | 'ready' | 'missing' | 'error'>('idle');
  const [resetMode, setResetMode] = useState<'preserve_inventory' | 'full'>('preserve_inventory');
  const [isResetting, setIsResetting] = useState(false);
  const [confirmPhraseInput, setConfirmPhraseInput] = useState('');
  const [acknowledgedRisk, setAcknowledgedRisk] = useState(false);
  const [resetProgressStep, setResetProgressStep] = useState('');
  const [resetNotice, setResetNotice] = useState<{ message: string; kind: 'success' | 'error' | 'warning' } | null>(null);

  useEffect(() => {
    if (!showResetModal || currentUser?.role !== 'tenant_owner') return;
    let active = true;
    setResetMfaStatus('loading');
    Promise.resolve()
      .then(() => supabase.auth.mfa.listFactors())
      .then(({ data, error }) => {
        if (!active) return;
        if (error) {
          setResetMfaStatus('error');
          return;
        }
        const verifiedFactor = data.totp.find(factor => factor.status === 'verified');
        setResetMfaFactorId(verifiedFactor?.id || null);
        setResetMfaStatus(verifiedFactor ? 'ready' : 'missing');
      })
      .catch(() => {
        if (active) setResetMfaStatus('error');
      });
    return () => {
      active = false;
    };
  }, [showResetModal, currentUser?.role]);

  const handleThemePreferenceChange = async (preference: 'auto' | 'light' | 'dark') => {
    setThemePreference(preference);
    localStorage.setItem('habino_desktop_theme', preference);
    window.dispatchEvent(new CustomEvent('habino-theme-change', { detail: preference }));
    setThemeSaveMessage('');
    try {
      const settingsResult = await updateSettings({ themeMode: preference, themePreset });
      if (currentUser) {
        await persistThemePreferencesToCloud(themePreset, preference);
        HabinoAuthEngine.saveCurrentUser({ ...currentUser, themePreset, themeMode: preference });
      }
      if (!settingsResult.savedInCloud) setThemeSaveMessage(settingsResult.message);
      else setThemeSaveMessage('ترجیح نمایش در فضای ابری و حافظه محلی ذخیره شد.');
    } catch (error) {
      setThemeSaveMessage(error instanceof Error ? error.message : 'ذخیره ترجیح نمایش ناموفق بود.');
    }
  };

  const handleThemePresetChange = async (value: string) => {
    if (!isThemePresetId(value)) return;
    setThemePreset(value);
    applyThemePreset(value);
    setThemeSaveMessage('');
    try {
      const settingsResult = await updateSettings({ themePreset: value, themeMode: themePreference });
      if (currentUser) {
        await persistThemePreferencesToCloud(value, themePreference);
        HabinoAuthEngine.saveCurrentUser({ ...currentUser, themePreset: value, themeMode: themePreference });
      }
      if (!settingsResult.savedInCloud) setThemeSaveMessage(settingsResult.message);
      else setThemeSaveMessage('پالت در فضای ابری و حافظه محلی ذخیره شد.');
    } catch (error) {
      setThemeSaveMessage(error instanceof Error ? error.message : 'ذخیره پالت رنگ ناموفق بود.');
    }
  };

  useEffect(() => {
    const handlePresetChange = (event: Event) => {
      const preset = (event as CustomEvent<string>).detail;
      if (isThemePresetId(preset)) setThemePreset(preset);
    };
    window.addEventListener('habino-theme-preset-change', handlePresetChange);
    return () => window.removeEventListener('habino-theme-preset-change', handlePresetChange);
  }, []);

  const handleLogoFileSelected = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setLogoError(null);
    setIsProcessingLogo(true);
    try {
      const dataUrl = await compressImageToPngDataUrl(file);
      isDirtyRef.current = true;
      setLogoUrl(dataUrl);
      const result = await updateSettings({ logoUrl: dataUrl });
      setInvoiceSaveMessage(result.savedInCloud
        ? 'لوگو در ابر و حافظه محلی ذخیره شد.'
        : result.message);
      setInvoiceSaveSuccess(true);
      setTimeout(() => setInvoiceSaveSuccess(false), 3500);
    } catch (err) {
      setLogoError(err instanceof Error ? err.message : 'بارگذاری لوگو ناموفق بود.');
    } finally {
      setIsProcessingLogo(false);
    }
  };

  const handleRemoveLogo = async () => {
    setLogoError(null);
    isDirtyRef.current = true;
    setLogoUrl('');
    const result = await updateSettings({ logoUrl: '' });
    setInvoiceSaveMessage(result.savedInCloud
      ? 'ذخیره در پایگاه داده ابری و حافظه محلی انجام شد.'
      : result.message);
    setInvoiceSaveSuccess(true);
    setTimeout(() => setInvoiceSaveSuccess(false), 3000);
  };

  const handleSaveInvoiceSettingsOnly = async () => {
    setIsSavingInvoices(true);
    try {
      const mergedDesign: InvoiceDesignConfig = {
        ...invoiceDesignDraft,
        showTaxColumn: enableVat
      };

      const payload = {
        invoiceNote: invoiceNote.trim(),
        invoiceTerms: invoiceTerms.trim(),
        logoUrl: logoUrl || undefined,
        defaultInvoiceTemplate: currentTemplate,
        defaultTaxRate: enableVat ? (Number(defaultTaxRate) || 10) : 0,
        defaultInvoiceDesign: mergedDesign
      };

      const result = await updateSettings(payload);
      setInvoiceSaveMessage(result.savedInCloud
        ? 'ذخیره در پایگاه داده ابری و حافظه محلی انجام شد.'
        : result.message);
      isDirtyRef.current = false;

      // Force guaranteed direct write to local storage caches as secondary resilience
      const tId = activeTenantId && activeTenantId !== 'all'
        ? activeTenantId
        : currentUser?.tenantId || 'tenant-main';
      try {
        const existingRaw = localStorage.getItem(`habino_settings_${tId}`) || localStorage.getItem('habino_settings');
        const existingObj = existingRaw ? JSON.parse(existingRaw) : {};
        const combined = { ...existingObj, ...payload, defaultInvoiceDesign: mergedDesign };
        localStorage.setItem(`habino_settings_${tId}`, JSON.stringify(combined));
        if (tId === 'tenant-main') {
          localStorage.setItem('habino_settings', JSON.stringify(combined));
        }
      } catch (_) {}

      setInvoiceSaveSuccess(true);
      setTimeout(() => setInvoiceSaveSuccess(false), 4000);
    } catch (e) {
      console.error('Invoice settings save error:', e);
      setInvoiceSaveMessage(e instanceof Error ? e.message : 'ذخیره تنظیمات فاکتور ناموفق بود.');
      setInvoiceSaveSuccess(false);
    } finally {
      setIsSavingInvoices(false);
    }
  };

  const remaining = getRemainingDays(license.expiresAt);
  const tierInfo = TIER_DETAILS[license.tier] || TIER_DETAILS.pro;

  const currentTemplate = settings.defaultInvoiceTemplate || 'professional';
  const currentDesign = settings.defaultInvoiceDesign || {
    primaryColor: '#1e40af',
    fontFamily: 'vazir',
    showLogo: true,
    showStamp: true,
    showSignature: true,
    showWatermark: true,
    showTaxColumn: true,
    showDiscountColumn: true,
    showPreviousBalance: true,
    notesTitle: 'توضیحات:',
    signatureSignerTitle: 'مهر و امضای مجاز صادرکننده'
  };

  const supportAccessActive = settings.allowSupportReadOnlyAccess === true &&
    !!settings.supportAccessGrantedUntil &&
    new Date(settings.supportAccessGrantedUntil).getTime() > supportAccessClock;
  const supportAccessRemainingSeconds = supportAccessActive
    ? Math.max(0, Math.ceil((new Date(settings.supportAccessGrantedUntil!).getTime() - supportAccessClock) / 1000))
    : 0;

  useEffect(() => {
    if (!supportAccessActive) return;
    const timer = window.setInterval(() => setSupportAccessClock(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [supportAccessActive]);

  const handleSupportAccessChange = async (enable: boolean, durationMinutes: 30 = 30) => {
    if (currentUser?.role !== 'tenant_owner' || isUpdatingSupportAccess) return;
    setIsUpdatingSupportAccess(true);
    setSupportAccessFeedback(null);
    try {
      const updatedAt = new Date();
      const result = await updateSettings({
        allowSupportReadOnlyAccess: enable,
        supportAccessGrantedUntil: enable
          ? new Date(updatedAt.getTime() + durationMinutes * 60_000).toISOString()
          : null,
        supportAccessUpdatedAt: updatedAt.toISOString()
      });
      if (!result.success) throw new Error(result.message);
      if (!result.savedInCloud) {
        throw new Error('مجوز فقط در این دستگاه ذخیره شد؛ برای ثبت امن رضایت پشتیبانی، اتصال ابری را بررسی و دوباره تلاش کنید.');
      }
      setSupportAccessClock(Date.now());
      setSupportAccessFeedback(enable
        ? `دسترسی فقط‌خواندنی پشتیبانی برای ${durationMinutes === 30 ? '۳۰ دقیقه' : '۲۴ ساعت'} فعال شد.`
        : 'دسترسی پشتیبانی لغو شد.');
    } catch (error) {
      setSupportAccessFeedback(error instanceof Error ? error.message : 'به‌روزرسانی دسترسی پشتیبانی ناموفق بود.');
    } finally {
      setIsUpdatingSupportAccess(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ownerName.trim()) {
      setSaveStatus('error');
      setSaveMessage('نام صاحب کسب‌وکار را در پروفایل همین مستأجر وارد کنید.');
      return;
    }
    setIsSaving(true);
    setSaveStatus('idle');

    try {
      const updatedDesign: InvoiceDesignConfig = {
        ...invoiceDesignDraft,
        showTaxColumn: enableVat
      };

      const syncedSsoConfig = resolveSyncedSsoConfig(ssoConfig, ownerName.trim());
      setSsoConfig(syncedSsoConfig);

      const result = await updateSettings({
        name: name.trim() || 'شرکت هابینو',
        ownerName: ownerName.trim(),
        legalName: legalName.trim(),
        phone: phone.trim(),
        economicCode: economicCode.trim(),
        address: address.trim(),
        postalCode: postalCode.trim() || undefined,
        lat: latitude,
        lng: longitude,
        latitude,
        longitude,
        logoUrl: logoUrl || undefined,
        currency,
        defaultTaxRate: enableVat ? (Number(defaultTaxRate) || 10) : 0,
        defaultInvoiceDesign: updatedDesign,
        invoiceNote: invoiceNote.trim(),
        invoiceTerms: invoiceTerms.trim(),
        ssoConfig: syncedSsoConfig
      });

      isDirtyRef.current = false;
      saveStoredSSOConfig(syncedSsoConfig, activeTenantId);

      setSaveStatus('success');
      setSaveMessage(result?.message || 'تنظیمات با موفقیت ذخیره شد.');

      // Close the form after confirming save as explicitly requested
      setTimeout(() => {
        setIsSaving(false);
        if (onClose) {
          onClose();
        } else {
          setSaveStatus('idle');
        }
      }, 950);
    } catch (err: any) {
      setSaveStatus('error');
      setSaveMessage(`خطا در ذخیره‌سازی: ${err.message || 'مشکل ناشناخته'}`);
      setIsSaving(false);
    }
  };

  const handleQuickBackup = () => {
    const snapshot = triggerManualBackup();
    downloadBackupJson(snapshot);
  };

  const closeResetModal = () => {
    if (isResetting) return;
    setShowResetModal(false);
    setConfirmPhraseInput('');
    setAcknowledgedRisk(false);
    setResetMfaCode('');
    setResetMfaFactorId(null);
    setResetMfaStatus('idle');
  };

  const handleConfirmFactoryReset = async () => {
    if (isReadOnlyImpersonation) {
      setResetNotice({ kind: 'error', message: 'در نشست مشاهده فقط‌خواندنی امکان ریست فکتوری وجود ندارد.' });
      return;
    }
    const trimmedPhrase = confirmPhraseInput.trim();
    if (trimmedPhrase !== 'حذف داده‌های مالی' && trimmedPhrase.toUpperCase() !== 'RESET') {
      setResetNotice({ kind: 'warning', message: 'عبارت «حذف داده‌های مالی» یا «RESET» را جهت تأیید تایپ فرمایید.' });
      return;
    }
    if (!acknowledgedRisk) {
      setResetNotice({ kind: 'warning', message: 'گزینه پذیرش مسئولیت انهدام دائمی داده‌ها را علامت بزنید.' });
      return;
    }

    setIsResetting(true);
    setResetNotice(null);
    let completedResetMessage = '';
    try {
      if (currentUser?.role === 'tenant_owner') {
        if (!resetMfaFactorId || resetMfaStatus !== 'ready') {
          throw new Error(
            resetMfaStatus === 'missing'
              ? 'برای ریست فکتوری ابتدا TOTP را از «تنظیمات من > امنیت» فعال کنید.'
              : 'وضعیت MFA قابل تایید نیست؛ ریست فکتوری تا آماده‌شدن احراز هویت دومرحله‌ای متوقف شد.'
          );
        }
        if (!/^\d{6}$/.test(resetMfaCode)) {
          throw new Error('کد شش‌رقمی برنامه احراز هویت را وارد کنید.');
        }
        const { data: challenge, error: challengeError } = await supabase.auth.mfa.challenge({
          factorId: resetMfaFactorId
        });
        if (challengeError) throw new Error(challengeError.message);
        const { error: verifyError } = await supabase.auth.mfa.verify({
          factorId: resetMfaFactorId,
          challengeId: challenge.id,
          code: resetMfaCode
        });
        if (verifyError) throw new Error('کد احراز هویت دومرحله‌ای صحیح نیست.');
        setResetMfaCode('');
      }

      setResetProgressStep('در حال ابطال صف‌های آفلاین و پاکسازی کش محلی...');
      const progressTimer = window.setTimeout(() => {
        setResetProgressStep('در حال پاکسازی و همگام‌سازی نهایی با سرور...');
      }, 700);
      const result = await executeFactoryReset(resetMode, trimmedPhrase);
      window.clearTimeout(progressTimer);
      if (!result.success) {
        setResetNotice({ kind: 'error', message: `ریست انجام نشد و داده‌های این دستگاه پاک نشده‌اند. ${result.message}` });
        return;
      }
      completedResetMessage = result.message;
      setShowResetModal(false);
      setConfirmPhraseInput('');
      setAcknowledgedRisk(false);

      const openingStatus = await updateSettings({ openingPeriodStatus: 'in_progress' });
      if (!openingStatus.success) {
        setResetNotice({
          kind: 'warning',
          message: `${result.message} توجه: وضعیت شروع دوره مالی ذخیره نشد. ${openingStatus.message || ''}`
        });
        return;
      }
      setResetNotice({ kind: 'success', message: result.message });
    } catch (error) {
      setResetNotice({
        kind: completedResetMessage ? 'warning' : 'error',
        message: completedResetMessage
          ? `ریست فکتوری با موفقیت انجام شد. ${completedResetMessage} توجه: مرحله بعدی کامل نشد. ${error instanceof Error ? error.message : 'خطای سیستمی'}`
          : `خطا در بازنشانی کارخانه: ${error instanceof Error ? error.message : 'خطای سیستمی'}`
      });
    } finally {
      setIsResetting(false);
      setResetProgressStep('');
    }
  };

  return (
    <div className="space-y-6 max-w-4xl relative" id="settings-module">
      {/* Header with Title and Close / SQL buttons */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 border-b border-slate-200">
        <div>
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-xl bg-blue-50 text-blue-600">
              <SettingsIcon className="w-5 h-5" />
            </div>
            <h2 className="text-xl font-bold text-slate-800">تنظیمات کسب‌وکار و فاکتورها</h2>
          </div>
          <p className="text-sm text-slate-500 mt-1">مشخصات حقوقی، واحد پولی رسمی، نرخ مالیات، قالب‌ها و ذخیره‌سازی ابری</p>
        </div>

        <div className="flex items-center gap-2">
          {/* Explicit Close Button */}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-xl hover:bg-slate-200 text-slate-400 hover:text-slate-700 transition-colors cursor-pointer"
              title="بستن فرم تنظیمات"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>
      </div>

      {/* Confirmation & Status Banners */}
      {saveStatus === 'success' && (
        <div className="p-4 bg-emerald-50 border border-emerald-300 text-emerald-800 rounded-2xl flex items-center justify-between shadow-xs animate-in fade-in zoom-in-95 duration-200">
          <div className="flex items-center gap-3">
            <div className="p-1.5 bg-emerald-600 text-white rounded-full">
              <CheckCircle2 className="w-5 h-5" />
            </div>
            <div>
              <p className="font-bold text-sm">ذخیره‌سازی با موفقیت انجام شد</p>
              <p className="text-xs text-emerald-700 mt-0.5">{saveMessage}</p>
              <p className="text-[11px] text-emerald-600 mt-1">فرم به نشانه تایید ذخیره‌سازی در حال بسته شدن است...</p>
            </div>
          </div>
          <Loader2 className="w-5 h-5 text-emerald-600 animate-spin" />
        </div>
      )}

      {saveStatus === 'error' && (
        <div className="p-4 bg-rose-50 border border-rose-300 text-rose-800 rounded-2xl flex items-center gap-3 shadow-xs">
          <AlertCircle className="w-5 h-5 text-rose-600 shrink-0" />
          <div className="text-xs">
            <p className="font-bold">خطا در ذخیره اطلاعات</p>
            <p className="mt-0.5">{saveMessage}</p>
          </div>
        </div>
      )}

      {/* Compact Status + Theme Controls Strip */}
      <div className="rounded-2xl border border-[var(--habino-border)] bg-[var(--habino-surface)] p-3.5 shadow-2xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5 pb-2.5 border-b border-[var(--habino-border)]">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <span className="inline-flex items-center gap-1.5 font-bold text-[var(--habino-ink)]">
              <Key className="w-3.5 h-3.5 text-[var(--habino-accent)]" />
              {tierInfo.title}
              <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-[var(--habino-accent-soft)] text-[var(--habino-accent)] font-semibold">
                {license.tier.toUpperCase()}
              </span>
              <span className="text-[var(--habino-ink-muted)] font-normal">
                ({license.tier === 'enterprise' ? 'مادام‌العمر' : `${remaining} روز`})
              </span>
            </span>

            <span className="h-3.5 w-px bg-[var(--habino-border)] hidden sm:inline-block" />

            <button
              type="button"
              onClick={needsCloudLogin ? requestSupabaseLogin : undefined}
              disabled={!needsCloudLogin}
              className={`inline-flex items-center gap-1.5 text-xs ${
                needsCloudLogin ? 'text-amber-700 font-semibold cursor-pointer' : 'text-[var(--habino-ink-muted)]'
              }`}
            >
              <span className={`w-2 h-2 rounded-full ${
                isCloudAuthenticated ? 'bg-emerald-500 animate-pulse' : needsCloudLogin ? 'bg-amber-500' : 'bg-amber-400'
              }`} />
              <span>
                {isCloudAuthenticated
                  ? 'متصل به سرور ابری سوپابیس'
                  : needsCloudLogin
                    ? 'نیازمند ورود مجدد برای همگام‌سازی ابری'
                    : 'ذخیره‌ساز محلی (آفلاین / صف امن)'}
              </span>
            </button>
          </div>

          <button
            type="button"
            onClick={handleQuickBackup}
            className="inline-flex items-center gap-1.5 text-xs text-[var(--habino-ink)] bg-[var(--habino-canvas)] hover:bg-[var(--habino-accent-soft)] border border-[var(--habino-border)] px-3 py-1.5 rounded-xl font-medium transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>پشتیبان‌گیری JSON</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
          <div>
            <label htmlFor="habino-theme-preset-select" className="flex items-center gap-1.5 text-xs font-bold text-[var(--habino-ink)] mb-1">
              <Palette className="w-3.5 h-3.5 text-[var(--habino-accent)]" />
              <span>پالت رنگ نرم‌افزار</span>
            </label>
            <select
              id="habino-theme-preset-select"
              value={themePreset}
              onChange={e => handleThemePresetChange(e.target.value)}
              className="w-full p-2 rounded-xl border border-[var(--habino-border)] bg-[var(--habino-canvas)] text-xs font-semibold text-[var(--habino-ink)] focus-visible:ring-2 focus-visible:ring-[var(--habino-accent)]"
            >
              {THEME_PRESETS.map(preset => (
                <option key={preset.id} value={preset.id}>
                  {preset.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="habino-theme-mode-select" className="flex items-center gap-1.5 text-xs font-bold text-[var(--habino-ink)] mb-1">
              <Sliders className="w-3.5 h-3.5 text-[var(--habino-accent)]" />
              <span>حالت نمایش نرم‌افزار</span>
            </label>
            <select
              id="habino-theme-mode-select"
              value={themePreference}
              onChange={e => handleThemePreferenceChange(e.target.value as 'auto' | 'light' | 'dark')}
              className="w-full p-2 rounded-xl border border-[var(--habino-border)] bg-[var(--habino-canvas)] text-xs font-semibold text-[var(--habino-ink)] focus-visible:ring-2 focus-visible:ring-[var(--habino-accent)]"
            >
              <option value="auto">خودکار (هماهنگ با ساعت و سیستم)</option>
              <option value="light">همیشه روز (روشن)</option>
              <option value="dark">همیشه شب (تاریک)</option>
            </select>
          </div>
        </div>

        {themeSaveMessage && (
          <p role="status" className="text-[11px] text-[var(--habino-ink-muted)]" aria-live="polite">
            {themeSaveMessage}
          </p>
        )}
      </div>

        {canManageWorkspace && (
          <div className="rounded-2xl border border-rose-200 bg-rose-50/60 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-bold text-rose-800">بازنشانی کارخانه این مستأجر</p>
              <p className="text-[11px] text-rose-700 mt-1 leading-relaxed">
                داده‌های مالی این فضای کاری را پس از تأیید دو مرحله‌ای به نقطه شروع بازگرداند.
              </p>
            </div>
            <button
              type="button"
              id="factory-reset-btn"
              onClick={() => {
                setResetNotice(null);
                setResetMfaCode('');
                setResetMfaFactorId(null);
                setResetMfaStatus(currentUser?.role === 'tenant_owner' ? 'loading' : 'idle');
                setShowResetModal(true);
              }}
              disabled={isReadOnlyImpersonation}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl border border-rose-300 bg-white text-rose-700 hover:bg-rose-100 font-bold text-xs transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
            >
              <RotateCcw className="w-4 h-4" />
              <span>بازنشانی داده‌های مالی</span>
            </button>
          </div>
        )}

        {resetNotice && (
          <div className={`p-3 rounded-xl border text-xs font-medium ${
            resetNotice.kind === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : resetNotice.kind === 'warning'
                ? 'bg-amber-50 border-amber-200 text-amber-800'
                : 'bg-rose-50 border-rose-200 text-rose-800'
          }`} role="status" aria-live="polite">
            {resetNotice.message}
          </div>
        )}

      {/* Settings Navigation Tabs (Hidden when driven from sidebar accordion) */}
      {!hideInnerTabs && (
        <div role="tablist" aria-label="بخش‌های تنظیمات" className="flex items-center gap-2 border-b border-slate-200 pb-1 overflow-x-auto no-scrollbar">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'business'}
            tabIndex={activeTab === 'business' ? 0 : -1}
            onClick={() => setActiveTab('business')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
              activeTab === 'business'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'bg-white hover:bg-slate-100 text-slate-600 border border-slate-200'
            }`}
          >
            <Building className="w-4 h-4" />
            <span>مشخصات کسب‌وکار و مالیات</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'invoices'}
            tabIndex={activeTab === 'invoices' ? 0 : -1}
            onClick={() => setActiveTab('invoices')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
              activeTab === 'invoices'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'bg-white hover:bg-slate-100 text-slate-600 border border-slate-200'
            }`}
          >
            <FileText className="w-4 h-4" />
            <span>قالب‌ها و توضیحات فاکتور</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'security'}
            tabIndex={activeTab === 'security' ? 0 : -1}
            onClick={() => setActiveTab('security')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
              activeTab === 'security'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'bg-white hover:bg-slate-100 text-slate-600 border border-slate-200'
            }`}
          >
            <Lock className="w-4 h-4" />
            <span>امنیت و تنظیم کلمه عبور</span>
          </button>

          {!isSuperAdmin && currentUser?.role !== 'hubino_support' && activeTenant?.id !== 'all' && (
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'pos_survey'}
              tabIndex={activeTab === 'pos_survey' ? 0 : -1}
              onClick={() => setActiveTab('pos_survey')}
              className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                activeTab === 'pos_survey'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'bg-white hover:bg-slate-100 text-slate-600 border border-slate-200'
              }`}
            >
              <CreditCard className="w-4 h-4" />
              <span>اطلاعات پوز بانکی</span>
            </button>
          )}

          {!isSuperAdmin && currentUser?.role !== 'hubino_support' && activeTenant?.id !== 'all' && (
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'support'}
              tabIndex={activeTab === 'support' ? 0 : -1}
              onClick={() => setActiveTab('support')}
              className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                activeTab === 'support'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'bg-white hover:bg-slate-100 text-slate-600 border border-slate-200'
              }`}
            >
              <MessageSquare className="w-4 h-4" />
              <span>پشتیبانی و گفت‌وگو</span>
            </button>
          )}
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'audit'}
            tabIndex={activeTab === 'audit' ? 0 : -1}
            onClick={() => setActiveTab('audit')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
              activeTab === 'audit'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'bg-white hover:bg-slate-100 text-slate-600 border border-slate-200'
            }`}
          >
            <ShieldCheck className="w-4 h-4" />
            <span>لاگ‌های امنیتی و فعالیت</span>
          </button>
        </div>
      )}

      {activeTab === 'security' && (
        <div className="space-y-4">
          {currentUser?.role === 'tenant_owner' && (
            <section className="rounded-2xl border border-sky-200 bg-sky-50 p-4" dir="rtl">
              <h3 className="font-bold text-sky-950">دسترسی موقت پشتیبانی هابینو</h3>
              <p className="mt-1 text-xs leading-6 text-sky-900">
                با انتخاب مدت، کارشناس پشتیبانی فقط‌خواندنی به فضای کاری دسترسی می‌یابد. مجوز در پایان زمان منقضی می‌شود و هر لحظه قابل لغو است.
              </p>
              {supportAccessFeedback && <p role="status" className="mt-2 text-xs font-semibold text-sky-900">{supportAccessFeedback}</p>}
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${supportAccessActive ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-700'}`}>
                  {supportAccessActive
                    ? `مجاز تا ${new Date(settings.supportAccessGrantedUntil!).toLocaleString('fa-IR')} · باقی‌مانده ${Math.floor(supportAccessRemainingSeconds / 60).toLocaleString('fa-IR')} دقیقه و ${(supportAccessRemainingSeconds % 60).toLocaleString('fa-IR', { minimumIntegerDigits: 2 })} ثانیه`
                    : 'غیرفعال'}
                </span>
                <button
                  type="button"
                  disabled={isUpdatingSupportAccess}
                  onClick={() => void handleSupportAccessChange(true, 30)}
                  className="rounded-xl bg-sky-700 px-4 py-2 text-xs font-bold text-white hover:bg-sky-800 disabled:opacity-50"
                >
                  {isUpdatingSupportAccess ? 'در حال ذخیره...' : supportAccessActive ? 'تمدید دسترسی موقت ۳۰ دقیقه‌ای' : 'دسترسی موقت ۳۰ دقیقه‌ای پشتیبانی'}
                </button>
                {supportAccessActive && (
                  <button
                    type="button"
                    disabled={isUpdatingSupportAccess}
                    onClick={() => void handleSupportAccessChange(false)}
                    className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-50"
                  >
                    {isUpdatingSupportAccess ? 'در حال ذخیره...' : 'لغو فوری مجوز'}
                  </button>
                )}
              </div>
            </section>
          )}
          <EmergencyLockPinCard readOnly={isReadOnlyImpersonation} />
          <SecuritySettingsTab />
        </div>
      )}

      {activeTab === 'pos_survey' && !isSuperAdmin && currentUser?.role !== 'hubino_support' && activeTenant?.id !== 'all' && (
        <TenantPosDeviceSurvey tenantId={activeTenant.id} tenantName={activeTenant.name} />
      )}

      {activeTab === 'support' && !isSuperAdmin && currentUser?.role !== 'hubino_support' && activeTenant?.id !== 'all' && (
        <div className="space-y-4">
          <section className="rounded-2xl border border-slate-200 bg-white p-4" dir="rtl">
            <h3 className="font-bold text-slate-900">گزارش فنی بدون داده مالی</h3>
            <p className="mt-1 text-xs leading-6 text-slate-600">فقط اطلاعات فنی و وضعیت صف آفلاین تهیه می‌شود؛ محتوای سند، مبالغ و اطلاعات طرف‌حساب‌ها در گزارش قرار نمی‌گیرد.</p>
            {diagnosticReportFeedback && <p role="status" className="mt-2 text-xs text-slate-700">{diagnosticReportFeedback}</p>}
            <button
              type="button"
              disabled={isPreparingDiagnosticReport}
              onClick={async () => {
                setIsPreparingDiagnosticReport(true);
                setDiagnosticReportFeedback(null);
                try {
                  const bundle = await collectSanitizedDiagnosticsBundle(activeTenant.id);
                  const report = formatDiagnosticBundleForSupport(bundle);
                  const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
                  const url = URL.createObjectURL(blob);
                  const anchor = document.createElement('a');
                  anchor.href = url;
                  anchor.download = `habino-diagnostics-${Date.now()}.json`;
                  anchor.click();
                  window.setTimeout(() => URL.revokeObjectURL(url), 120_000);
                  await navigator.clipboard?.writeText(report);
                  setDiagnosticReportFeedback('گزارش JSON بارگیری شد و خلاصهٔ فارسی در صورت پشتیبانی مرورگر کپی شد.');
                } catch (error) {
                  setDiagnosticReportFeedback(error instanceof Error ? error.message : 'تهیهٔ گزارش فنی ناموفق بود.');
                } finally {
                  setIsPreparingDiagnosticReport(false);
                }
              }}
              className="mt-3 inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
            >
              <Download className="h-4 w-4" />
              {isPreparingDiagnosticReport ? 'در حال تهیه گزارش...' : 'کپی/دانلود گزارش فنی بدون داده مالی'}
            </button>
          </section>
          <SupportMessagingCenter mode="tenant" />
        </div>
      )}

      {/* Tenant Security & Activity Audit Logs */}
      {activeTab === 'audit' && (
        <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-2xs space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-100">
            <div>
              <h3 className="text-base font-bold text-slate-800 flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-indigo-600" />
                لاگ‌های امنیتی ورود و رخدادهای فضای کاری
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                گزارش شفاف «چه کسی، با چه نقشی، چه زمانی و چه تغییری» در این مستأجر ثبت کرده است (ورود/خروج، مجوز پشتیبانی، تنظیمات، کاربران و اسناد).
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setTenantAuditRefreshKey(k => k + 1)}
                disabled={tenantAuditLoading}
                className="flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${tenantAuditLoading ? 'animate-spin' : ''}`} />
                <span>تازه‌سازی</span>
              </button>
              <button
                type="button"
                disabled={tenantAuditEvents.length === 0}
                onClick={() => {
                  const payload = tenantAuditEvents.map(ev => ({
                    timestamp: ev.createdAt,
                    actorName: ev.actorName,
                    actorEmail: ev.actorEmail,
                    actorRole: ev.actorRole,
                    action: ev.action,
                    actionFa: getAuditActionLabelFa(ev.action),
                    resource: ev.resourceType,
                    resourceId: ev.resourceId,
                    outcome: ev.outcome
                  }));
                  const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }));
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = `habino-security-audit-${activeTenant.id}-${Date.now()}.json`;
                  a.click();
                  window.setTimeout(() => URL.revokeObjectURL(url), 120_000);
                }}
                className="flex items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-2 text-xs font-bold text-white disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" />
                <span>خروجی JSON</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
            <input
              type="text"
              value={tenantAuditSearch}
              onChange={e => setTenantAuditSearch(e.target.value)}
              placeholder="جستجو: نام کاربر، ایمیل، عملیات یا شناسه..."
              className="sm:col-span-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
            />
            <select
              value={tenantAuditCategory}
              onChange={e => setTenantAuditCategory(e.target.value as AuditCategoryFilter)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
            >
              <option value="all">همه دسته‌ها</option>
              <option value="security">ورود و امنیت</option>
              <option value="settings_users">تنظیمات و کاربران</option>
              <option value="financial">اسناد و عملیات مالی</option>
            </select>
            <select
              value={tenantAuditDays}
              onChange={e => setTenantAuditDays(e.target.value as '7' | '30' | '90' | 'all')}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
            >
              <option value="7">۷ روز اخیر</option>
              <option value="30">۳۰ روز اخیر</option>
              <option value="90">۹۰ روز اخیر</option>
              <option value="all">کل آرشیو</option>
            </select>
          </div>

          {tenantAuditError && (
            <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
              {tenantAuditError}
            </p>
          )}
          {tenantAuditLoading ? (
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-10 text-center text-xs text-slate-500">
              در حال دریافت لاگ‌های امنیتی و فعالیت...
            </div>
          ) : tenantAuditEvents.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-xs text-slate-500">
              هنوز ثبت امنیتی یا فعالیتی برای این فیلتر یافت نشده است.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
              <table className="w-full min-w-[740px] text-right text-xs">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th className="p-3">زمان</th>
                    <th className="p-3">کاربر عامل و نقش (چه کسی)</th>
                    <th className="p-3">عملیات (چه کاری)</th>
                    <th className="p-3">بخش / جزئیات</th>
                    <th className="p-3">وضعیت</th>
                  </tr>
                </thead>
                <tbody>
                  {tenantAuditEvents.map(ev => (
                    <tr key={ev.id} className="border-t border-slate-100 align-top">
                      <td className="whitespace-nowrap p-3 font-mono text-slate-600">
                        {new Date(ev.createdAt).toLocaleString('fa-IR')}
                      </td>
                      <td className="p-3">
                        <div className="font-bold text-slate-900">
                          {ev.actorName || ev.actorEmail || ev.actorId || 'کاربر سازمان'}
                        </div>
                        {ev.actorEmail && (
                          <div className="mt-0.5 font-mono text-[10px] text-slate-500 dir-ltr text-right">{ev.actorEmail}</div>
                        )}
                        <div className="mt-0.5 text-[11px] font-semibold text-indigo-700">{getAuditRoleLabelFa(ev.actorRole)}</div>
                      </td>
                      <td className="p-3">
                        <div className="font-bold text-slate-900">{getAuditActionLabelFa(ev.action)}</div>
                        <div className="mt-0.5 font-mono text-[10px] text-slate-400">{ev.action}</div>
                      </td>
                      <td className="p-3">
                        <div className="font-semibold text-slate-700">{getAuditResourceLabelFa(ev.resourceType)}</div>
                        <div className="mt-0.5 break-all font-mono text-[11px] text-slate-500">{ev.resourceId || '—'}</div>
                      </td>
                      <td className="p-3">
                        <span className={`text-[11px] font-semibold whitespace-nowrap ${
                          ev.outcome === 'failed'
                            ? 'text-rose-700'
                            : ev.outcome === 'succeeded'
                              ? 'text-emerald-700'
                              : 'text-slate-600'
                        }`}>
                          {getAuditOutcomeLabelFa(ev.outcome)}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 p-3 text-[11px] text-slate-500">
                <span>
                  صفحه {toPersianDigits(tenantAuditPage)} از {toPersianDigits(tenantAuditTotalPages)} · مجموع {toPersianDigits(tenantAuditTotalCount)} رخداد برای «{activeTenant.name}»
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={tenantAuditPage <= 1 || tenantAuditLoading}
                    onClick={() => setTenantAuditPage(p => Math.max(1, p - 1))}
                    className="rounded-lg border border-slate-200 px-2.5 py-1 font-bold text-slate-700 disabled:opacity-40"
                  >
                    قبلی
                  </button>
                  <button
                    type="button"
                    disabled={tenantAuditPage >= tenantAuditTotalPages || tenantAuditLoading}
                    onClick={() => setTenantAuditPage(p => Math.min(tenantAuditTotalPages, p + 1))}
                    className="rounded-lg border border-slate-200 px-2.5 py-1 font-bold text-slate-700 disabled:opacity-40"
                  >
                    بعدی
                  </button>
                </div>
              </div>
            </div>
          )}
          {currentUser?.role === 'tenant_owner' && activeTenant?.id && activeTenant.id !== 'all' && (
            <TenantCrmAuditLogs tenantId={activeTenant.id} />
          )}
        </div>
      )}

      {/* Invoices Tab */}
      {activeTab === 'invoices' && (
        <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-2xs space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-100">
            <div>
              <h3 className="text-base font-bold text-slate-800 flex items-center gap-2">
                <FileText className="w-5 h-5 text-blue-600" />
                تنظیمات جامع قالب‌ها، یادداشت‌ها و طراحی فاکتور
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                شخصی‌سازی ظاهر چاپ، متون پیش‌فرض انتهایی، شماره‌گذاری و ارکان رسمی فاکتورهای فروش و خدمات هابینو
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowDesignModal(true)}
                className="flex items-center gap-2 px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-2xl text-xs font-bold transition-all cursor-pointer shadow-xs"
              >
                <Palette className="w-4 h-4 text-amber-400" />
                <span>استودیوی شخصی‌سازی و پیش‌نمایش زنده</span>
              </button>
            </div>
          </div>

          {/* Quick Invoice Save Feedback */}
          {invoiceSaveSuccess && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-2xl text-xs text-emerald-800 flex items-center gap-2 animate-in fade-in">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{invoiceSaveMessage}</span>
            </div>
          )}

          {/* 1. Default Template Selection */}
          <div className="space-y-3">
            <h4 className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-blue-600" />
              <span>انتخاب قالب پیش‌فرض فاکتور:</span>
            </h4>
            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3">
              {([
                { id: 'professional', name: 'قالب حرفه‌ای (Professional)', desc: 'سربرگ آبی تیره رسمی با جدول استاندارد و کادر حسابداری' },
                { id: 'modern', name: 'قالب مدرن (Modern)', desc: 'طراحی شیک نئومورفیک با سایه‌های نرم و رنگ‌بندی منعطف' },
                { id: 'minimal', name: 'قالب مینیمال (Minimal)', desc: 'بسیار کم‌جوهر، خطوط ساده و بهینه برای پرینت‌های سریع' },
                { id: 'classic', name: 'قالب کلاسیک (Classic)', desc: 'فاکتور سنتی شرکتی با دو خط مشکی و تفکیک سنتی بدهکار/بستانکار' },
                { id: 'executive', name: 'قالب مدیریتی (Executive)', desc: 'سرمه‌ای و طلایی برای ارائه رسمی و ممتاز' },
                { id: 'atelier', name: 'قالب آتلیه (Atelier)', desc: 'زمینه گرم و قاب ظریف برای برندهای خلاق' },
                { id: 'nordic', name: 'قالب نوردیک (Nordic)', desc: 'چیدمان روشن و خلوت با نشانه‌های سبزآبی' },
                { id: 'ledger', name: 'سند رسمی و تراز (Ledger)', desc: 'جدول رسمی فروشنده/خریدار با ساختار تراز بازرگانی' },
                { id: 'studio', name: 'استودیویی مجله‌ای (Studio)', desc: 'سربرگ نامتقارن معاصر با شماره‌گذاری درشت و کنتراست بالا' }
              ] as const).map(tmpl => {
                const isSelected = (settings.defaultInvoiceTemplate || 'professional') === tmpl.id;
                return (
                  <button
                    key={tmpl.id}
                    type="button"
                    onClick={async () => {
                      const result = await updateSettings({ defaultInvoiceTemplate: tmpl.id });
                      setInvoiceSaveMessage(result.savedInCloud
                        ? 'قالب فاکتور در ابر و حافظه محلی ذخیره شد.'
                        : result.message);
                      setInvoiceSaveSuccess(true);
                      setTimeout(() => setInvoiceSaveSuccess(false), 3000);
                    }}
                    className={`p-3.5 rounded-2xl border text-right transition-all cursor-pointer flex flex-col justify-between ${
                      isSelected
                        ? 'border-blue-600 bg-blue-50/50 ring-2 ring-blue-600/20 shadow-xs'
                        : 'border-slate-200 hover:border-slate-300 bg-slate-50/50'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="flex items-center gap-1 font-bold text-xs text-slate-800">
                          {tmpl.name}
                          <FieldHelpTooltip content={tmpl.desc} />
                        </span>
                        {isSelected && <CheckCircle2 className="w-4 h-4 text-blue-600" />}
                      </div>
                    </div>
                    <InvoiceTemplateThumbnail
                      template={tmpl.id}
                      primaryColor={invoiceDesignDraft.primaryColor || settings.defaultInvoiceDesign?.primaryColor || '#1e40af'}
                    />
                    <span className="text-[10px] font-semibold text-blue-600 mt-2 block">
                      {isSelected ? 'قالب فعال' : 'انتخاب به عنوان پیش‌فرض'}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 1.5 Official Company Logo Upload & Inline Brand Color / Typography / Elements */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-2 border-t border-slate-100">
            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                  <ImageIcon className="w-4 h-4 text-blue-600" />
                  <span>تصویر لوگوی رسمی شرکت در فاکتور</span>
                  <FieldHelpTooltip content="لوگوی بارگذاری‌شده در سربرگ فاکتورهای چاپی و آنلاین نمایش داده می‌شود؛ بدون لوگو از نشان هندسی پیش‌فرض استفاده می‌شود." />
                </h4>
                {logoUrl && (
                  <button
                    type="button"
                    onClick={() => void handleRemoveLogo()}
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-600 hover:text-rose-700 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    حذف لوگو
                  </button>
                )}
              </div>

              <div className="flex items-center gap-4">
                {logoUrl ? (
                  <img
                    src={logoUrl}
                    alt="لوگوی شرکت"
                    className="w-16 h-16 object-contain rounded-xl border border-slate-200 bg-white p-1.5 shrink-0"
                  />
                ) : (
                  <div
                    className="w-16 h-16 rounded-2xl border flex items-center justify-center shrink-0"
                    style={{
                      backgroundColor: `${invoiceDesignDraft.primaryColor || '#0F766E'}14`,
                      borderColor: `${invoiceDesignDraft.primaryColor || '#0F766E'}33`,
                      color: invoiceDesignDraft.primaryColor || '#0F766E'
                    }}
                  >
                    <Building2 className="w-7 h-7" />
                  </div>
                )}

                <div className="flex-1 space-y-2">
                  <input
                    ref={logoInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/svg+xml"
                    onChange={event => void handleLogoFileSelected(event)}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => logoInputRef.current?.click()}
                    disabled={isProcessingLogo}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-xs font-bold text-slate-800 cursor-pointer disabled:opacity-50"
                  >
                    {isProcessingLogo ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5 text-blue-600" />}
                    <span>{logoUrl ? 'تغییر فایل لوگو' : 'آپلود تصویر لوگو (PNG / JPG / SVG)'}</span>
                  </button>
                  {logoError && (
                    <p role="alert" className="text-[11px] font-semibold text-rose-600">{logoError}</p>
                  )}
                </div>
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                  <Palette className="w-4 h-4 text-blue-600" />
                  <span>رنگ سازمانی و قلم فاکتور</span>
                </h4>
                <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 cursor-pointer">
                  <span>رنگ دلخواه:</span>
                  <input
                    type="color"
                    value={invoiceDesignDraft.primaryColor || '#0F766E'}
                    onChange={e => {
                      isDirtyRef.current = true;
                      setInvoiceDesignDraft(prev => ({ ...prev, primaryColor: e.target.value }));
                    }}
                    className="h-6 w-8 rounded border border-slate-300 bg-white cursor-pointer"
                    aria-label="انتخاب رنگ سازمانی دلخواه فاکتور"
                  />
                </label>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {COLOR_PALETTES.map(col => {
                  const isSelected = (invoiceDesignDraft.primaryColor || '').toLowerCase() === col.hex.toLowerCase();
                  return (
                    <button
                      key={col.id}
                      type="button"
                      onClick={() => {
                        isDirtyRef.current = true;
                        setInvoiceDesignDraft(prev => ({ ...prev, primaryColor: col.hex }));
                      }}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-[11px] font-semibold cursor-pointer transition-colors ${
                        isSelected
                          ? 'border-slate-900 bg-slate-900 text-white'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <span className="w-3 h-3 rounded-full border border-black/15 shrink-0" style={{ backgroundColor: col.hex }} />
                      <span>{col.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="pt-2 border-t border-slate-200/80">
                <label className="text-[11px] font-bold text-slate-700 flex items-center gap-1.5 mb-1.5">
                  <Type className="w-3.5 h-3.5 text-blue-600" />
                  <span>قلم متن فاکتور:</span>
                </label>
                <div className="grid grid-cols-2 gap-1.5">
                  {FONT_OPTIONS.map(font => (
                    <button
                      key={font.id}
                      type="button"
                      onClick={() => {
                        isDirtyRef.current = true;
                        setInvoiceDesignDraft(prev => ({ ...prev, fontFamily: font.id }));
                      }}
                      className={`px-2.5 py-1.5 rounded-xl border text-[11px] font-semibold text-right cursor-pointer transition-colors ${
                        invoiceDesignDraft.fontFamily === font.id
                          ? 'border-blue-600 bg-blue-50 text-blue-800'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {font.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
            <h4 className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
              <Sliders className="w-4 h-4 text-blue-600" />
              <span>اجزای نمایشی فاکتور</span>
            </h4>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-[11px]">
              {([
                ['showLogo', 'نمایش لوگو'],
                ['showStamp', 'نمایش کادر مهر'],
                ['showSignature', 'نمایش امضا'],
                ['showWatermark', 'واترمارک تسویه'],
                ['showDiscountColumn', 'ستون تخفیف'],
                ['showPreviousBalance', 'مانده از قبل']
              ] as const).map(([key, label]) => (
                <label
                  key={key}
                  className="flex items-center gap-2 p-2.5 rounded-xl border border-slate-200 bg-white cursor-pointer hover:bg-slate-100/70"
                >
                  <input
                    type="checkbox"
                    checked={Boolean(invoiceDesignDraft[key])}
                    onChange={e => {
                      isDirtyRef.current = true;
                      setInvoiceDesignDraft(prev => ({ ...prev, [key]: e.target.checked }));
                    }}
                    className="rounded text-blue-600 focus:ring-blue-500"
                  />
                  <span className="font-semibold text-slate-700">{label}</span>
                </label>
              ))}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-slate-200/80 text-xs">
              <label className="block">
                <span className="font-bold text-slate-700 block mb-1">فرمت کاغذ پیش‌فرض فاکتور:</span>
                <select
                  value={invoiceDesignDraft.defaultPaperFormat || 'a4'}
                  onChange={e => {
                    isDirtyRef.current = true;
                    setInvoiceDesignDraft(prev => ({
                      ...prev,
                      defaultPaperFormat: e.target.value as InvoiceDesignConfig['defaultPaperFormat']
                    }));
                  }}
                  className="w-full p-2.5 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-800"
                >
                  <option value="a4">کاغذ A4 رسمی</option>
                  <option value="a5_portrait">کاغذ A5 عمودی</option>
                  <option value="a5_landscape">کاغذ A5 افقی</option>
                  <option value="thermal_80">فیش پرینتر حرارتی ۸۰mm</option>
                  <option value="thermal_58">فیش پرینتر حرارتی ۵۸mm</option>
                </select>
              </label>

              <label className="block">
                <span className="font-bold text-slate-700 block mb-1">چاپ دوم (فرمت چاپگر حرارتی):</span>
                <select
                  value={invoiceDesignDraft.secondaryThermalFormat || 'thermal_80'}
                  onChange={e => {
                    isDirtyRef.current = true;
                    setInvoiceDesignDraft(prev => ({
                      ...prev,
                      secondaryThermalFormat: e.target.value as 'thermal_80' | 'thermal_58'
                    }));
                  }}
                  className="w-full p-2.5 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-800"
                >
                  <option value="thermal_80">رول حرارتی ۸۰ میلی‌متری (۸۰mm)</option>
                  <option value="thermal_58">رول حرارتی ۵۸ میلی‌متری (۵۸mm)</option>
                </select>
              </label>
            </div>
          </div>

          {/* 2. Default Notes and Terms (The core fix) */}
          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h4 className="font-bold text-xs text-slate-800 flex items-center gap-1.5">
                  <FileText className="w-4 h-4 text-blue-600" />
                  <span>متن یادداشت و شرایط پرداخت پیش‌فرض فاکتورها</span>
                  <FieldHelpTooltip content="این متن‌ها هنگام ایجاد فاکتور جدید بارگذاری و در پایین نسخه‌های چاپی و PDF درج می‌شوند؛ در زمان صدور نیز قابل ویرایش‌اند." />
                </h4>
              </div>

              <button
                type="button"
                onClick={handleSaveInvoiceSettingsOnly}
                disabled={isSavingInvoices}
                className="flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer shadow-xs"
              >
                {isSavingInvoices ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                <span>ذخیره طراحی و متون فاکتور</span>
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="font-semibold text-slate-700 block text-xs">یادداشت و متن توضیحات پیش‌فرض فاکتور</label>
                  <button
                    type="button"
                    onClick={() => setInvoiceNote('از حسن انتخاب و اعتماد شما سپاسگزاریم. کلیه خدمات و اقلام به تایید رسید.')}
                    className="text-[10px] text-blue-600 hover:text-blue-700 hover:underline cursor-pointer"
                  >
                    درج نمونه آماده
                  </button>
                </div>
                <textarea
                  rows={4}
                  value={invoiceNote}
                  onChange={e => {
                    isDirtyRef.current = true;
                    setInvoiceNote(e.target.value);
                  }}
                  placeholder="مثال: از حسن انتخاب و اعتماد شما سپاسگزاریم. کلیه اقلام طبق مشخصات تحویل گردید."
                  className="w-full p-3 bg-white border border-slate-300 rounded-xl text-xs leading-relaxed resize-y focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 focus:outline-hidden"
                />
                <span className="text-[10px] text-slate-400 mt-1 block">
                  قابل ویرایش در زمان صدور هر فاکتور به صورت جداگانه.
                </span>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="font-semibold text-slate-700 block text-xs">شرایط تسویه و مهلت پرداخت</label>
                  <button
                    type="button"
                    onClick={() => {
                      isDirtyRef.current = true;
                      setInvoiceTerms('مهلت تسویه حساب حداکثر ۱۰ روز پس از صدور صورت‌حساب می‌باشد. پرداخت از طریق شماره شبا اعلامی.');
                    }}
                    className="text-[10px] text-blue-600 hover:text-blue-700 hover:underline cursor-pointer"
                  >
                    درج نمونه آماده
                  </button>
                </div>
                <textarea
                  rows={4}
                  value={invoiceTerms}
                  onChange={e => {
                    isDirtyRef.current = true;
                    setInvoiceTerms(e.target.value);
                  }}
                  placeholder="مثال: مهلت تسویه تا ۷ روز کاری پس از تاریخ صدور می‌باشد. کلیه خدمات مشمول گارانتی می‌باشند."
                  className="w-full p-3 bg-white border border-slate-300 rounded-xl text-xs leading-relaxed resize-y focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 focus:outline-hidden"
                />
                <span className="text-[10px] text-slate-400 mt-1 block">
                  شامل شماره حساب، شماره شبا یا قوانین لغو سفارش و عودت کالا.
                </span>
              </div>
            </div>
          </div>

          {/* 3. Invoice Tax and VAT Config */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-4 rounded-2xl bg-slate-50 border border-slate-200">
            <div className="flex items-center justify-between p-3 bg-white rounded-xl border border-slate-200">
              <div>
                <span className="font-bold text-xs text-slate-800 block">ستون مالیات بر ارزش افزوده در فاکتور:</span>
                <span className="text-[11px] text-slate-400">نمایش یا عدم نمایش ستون ارزش افزوده در اقلام فاکتور</span>
              </div>
              <input
                type="checkbox"
                checked={enableVat}
                onChange={e => setEnableVat(e.target.checked)}
                className="w-4 h-4 text-blue-600 rounded-md cursor-pointer"
              />
            </div>

            <div className="flex items-center justify-between p-3 bg-white rounded-xl border border-slate-200">
              <div>
                <span className="font-bold text-xs text-slate-800 block">درصد مالیات پیش‌فرض:</span>
                <span className="text-[11px] text-slate-400">نرخ رسمی مالیات سال جاری (۱۰ درصد)</span>
              </div>
              <div className="flex items-center gap-1">
                <input
                  type="number"
                  min="0"
                  max="100"
                  value={defaultTaxRate}
                  onChange={e => setDefaultTaxRate(Number(e.target.value))}
                  disabled={!enableVat}
                  className="w-16 p-1.5 text-center bg-slate-50 border border-slate-300 rounded-lg text-xs font-bold disabled:opacity-50"
                />
                <span className="text-xs text-slate-500">٪</span>
              </div>
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="button"
              onClick={handleSaveInvoiceSettingsOnly}
              disabled={isSavingInvoices}
              className="flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer shadow-xs"
            >
              {isSavingInvoices ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              <span>ذخیره نهایی کلیه تنظیمات فاکتور</span>
            </button>
          </div>
        </div>
      )}

      {/* Main Settings Form */}
      {activeTab === 'business' && (
      <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-2xs">
        <form onSubmit={handleSubmit} className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="font-semibold text-slate-700 block mb-1.5 flex items-center gap-1.5">
                <Building className="w-4 h-4 text-slate-400" />
                نام تجاری شرکت / خدمات
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={e => {
                  isDirtyRef.current = true;
                  setName(e.target.value);
                }}
                placeholder="مثال: شرکت خدمات فنی و مهندسی هابینو"
                className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all text-xs"
              />
            </div>
            <div>
              <label className="font-semibold text-slate-700 block mb-1.5 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-slate-400" />
                نام رسمی و ثبتی (حقوقی)
              </label>
              <input
                type="text"
                value={legalName}
                onChange={e => {
                  isDirtyRef.current = true;
                  setLegalName(e.target.value);
                }}
                placeholder="مثال: شرکت توسعه تجارت هابینو با مسئولیت محدود"
                className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all text-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="font-semibold text-slate-700 block mb-1.5 flex items-center gap-1.5">
                <User className="w-4 h-4 text-slate-400" />
                نام صاحب کسب‌وکار / مستأجر
              </label>
              <input
                type="text"
                required
                value={ownerName}
                onChange={e => {
                  const nextOwner = e.target.value;
                  isDirtyRef.current = true;
                  setOwnerName(nextOwner);
                  if (!isEmployerManuallyOverriddenRef.current) {
                    setSsoConfig(prev => ({ ...prev, employerName: nextOwner }));
                  }
                }}
                placeholder="نام ثبت‌شده در پروفایل این مستأجر"
                className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all text-xs"
              />
              <p className="text-[10px] text-slate-500 mt-1">
                این نام برای صاحب حساب بانکی، کارفرمای تأمین اجتماعی و امضاکننده اسناد همین مستأجر استفاده می‌شود.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="font-semibold text-slate-700 block mb-1.5 flex items-center gap-1.5">
                <Phone className="w-4 h-4 text-slate-400" />
                شماره تماس و پشتیبانی
              </label>
              <input
                type="text"
                required
                value={phone}
                onChange={e => {
                  isDirtyRef.current = true;
                  setPhone(e.target.value);
                }}
                placeholder="مثال: ۰۲۱-۸۸۸۸۸۸۸۸"
                className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all text-xs dir-ltr text-right"
              />
            </div>
            <div>
              <label className="font-semibold text-slate-700 block mb-1.5 flex items-center gap-1.5">
                <Sliders className="w-4 h-4 text-slate-400" />
                کد اقتصادی / شناسه ملی
              </label>
              <input
                type="text"
                value={economicCode}
                onChange={e => {
                  isDirtyRef.current = true;
                  setEconomicCode(e.target.value);
                }}
                placeholder="مثال: ۴۱۱۳۴۵۶۷۸۹"
                className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all text-xs dir-ltr text-right"
              />
            </div>
          </div>

          <div>
            <label className="font-semibold text-slate-700 block mb-1.5 flex items-center gap-1.5">
              <MapPin className="w-4 h-4 text-slate-400" />
              آدرس دفتر مرکزی و کد پستی
            </label>
            <textarea
              rows={2}
              value={address}
              onChange={e => {
                isDirtyRef.current = true;
                setAddress(e.target.value);
              }}
              placeholder="تهران، خیابان ولیعصر، برج فناوری..."
              className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all text-xs"
            />
            <OnlineAddressMapPicker
              value={address}
              postalCode={postalCode}
              lat={latitude}
              lng={longitude}
              onSelectAddress={payload => {
                isDirtyRef.current = true;
                setAddress(payload.address);
                setPostalCode(payload.postalCode || '');
                setLatitude(payload.lat);
                setLongitude(payload.lng);
              }}
            />
            <input
              type="text"
              value={postalCode}
              onChange={event => {
                isDirtyRef.current = true;
                setPostalCode(event.target.value);
              }}
              placeholder="کد پستی (اختیاری)"
              className="mt-2 w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-xs focus:bg-white"
            />
          </div>

          {/* Visual Invoice Template Customization Card */}
          <div className="p-4 rounded-2xl bg-gradient-to-r from-blue-50/70 via-indigo-50/50 to-slate-50 border border-blue-100 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="p-2.5 rounded-xl bg-blue-600 text-white shadow-sm">
                <Palette className="w-5 h-5" />
              </div>
              <div>
                <h4 className="font-bold text-sm text-slate-800">طراحی و شخصی‌سازی قالب پیش‌فرض فاکتورها</h4>
                <p className="text-xs text-slate-500 mt-0.5">
                  قالب فعلی: <span className="font-semibold text-blue-700">{TEMPLATE_METADATA[currentTemplate]?.name || currentTemplate}</span> | فونت: <span className="font-mono text-slate-700">{currentDesign.fontFamily || 'vazir'}</span> | رنگ برند:
                  <span className="inline-block w-3 h-3 rounded-full mr-1.5 align-middle border border-slate-300" style={{ backgroundColor: currentDesign.primaryColor || '#1e40af' }} />
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowDesignModal(true)}
              className="flex items-center gap-2 px-4 py-2 bg-white hover:bg-blue-50 text-blue-700 border border-blue-200 rounded-xl font-semibold text-xs shadow-2xs transition-all cursor-pointer whitespace-nowrap"
            >
              <Palette className="w-4 h-4 text-blue-600" />
              شخصی‌سازی ظاهر فاکتور
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
            <div>
              <label className="font-semibold text-slate-700 block mb-1.5 flex items-center gap-1.5">
                <DollarSign className="w-4 h-4 text-slate-400" />
                واحد پولی پیش‌فرض سیستم
              </label>
              <select
                value={currency}
                onChange={e => {
                  isDirtyRef.current = true;
                  setCurr(e.target.value as CurrencyType);
                }}
                className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all text-xs"
              >
                <option value="IRT">تومان (IRT) - واحد متداول کسب‌وکار</option>
                <option value="IRR">ریال (IRR) - استاندارد رسمی دفاتر مالی</option>
                <option value="USD">دلار آمریکا (USD)</option>
              </select>
              <FieldHelpTooltip content="واحد انتخاب‌شده برای اسناد و فاکتورهای آتی استفاده می‌شود؛ تغییر آن سوابق ثبت‌شده را بازنویسی نمی‌کند." />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="font-semibold text-slate-700 flex items-center gap-1.5">
                  <Percent className="w-4 h-4 text-slate-400" />
                  نرخ پیش‌فرض مالیات بر ارزش افزوده (VAT)
                  <FieldHelpTooltip content={enableVat
                    ? 'این نرخ به‌عنوان پیش‌فرض در صدور فاکتورها اعمال می‌شود و در هر فاکتور قابل بازبینی است.'
                    : 'با غیرفعال‌سازی، مالیات بر ارزش افزوده در فاکتورها محاسبه نمی‌شود.'} />
                </label>
                <label className="relative inline-flex items-center cursor-pointer">
                  <input
                    type="checkbox"
                    checked={enableVat}
                    onChange={e => {
                      isDirtyRef.current = true;
                      setEnableVat(e.target.checked);
                    }}
                    className="sr-only peer"
                  />
                  <div className="w-9 h-5 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:right-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-blue-600"></div>
                </label>
              </div>
              <div className="relative">
                <input
                  type="number"
                  min="0"
                  max="100"
                  disabled={!enableVat}
                  value={enableVat ? defaultTaxRate : 0}
                  onChange={e => {
                    isDirtyRef.current = true;
                    setDefaultTaxRate(Number(e.target.value));
                  }}
                  placeholder="۱۰"
                  className={`w-full p-2.5 border rounded-xl font-mono text-xs ${
                    enableVat ? 'bg-slate-50 border-slate-200' : 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed'
                  }`}
                />
                <span className="absolute left-3 top-2.5 text-xs text-slate-400">درصد (%)</span>
              </div>
            </div>
          </div>

          {/* Invoice Default Notes & Settlement Terms Card */}
          <div className="p-4 rounded-2xl bg-blue-50/40 border border-blue-200/80 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="p-2 rounded-xl bg-blue-600 text-white shadow-xs">
                  <FileText className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="font-bold text-xs text-slate-800 flex items-center gap-1">
                    تنظیمات پیش‌فرض یادداشت و توضیحات فاکتورها
                    <FieldHelpTooltip content="یادداشت و توضیحات به‌صورت خودکار در پایان فاکتورهای فروش و خدمات جدید درج می‌شوند." />
                  </h4>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {invoiceSaveSuccess && (
                  <span className="text-[11px] text-emerald-700 bg-emerald-100 px-2.5 py-1 rounded-lg font-bold flex items-center gap-1 animate-in fade-in">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {invoiceSaveMessage || 'ذخیره شد'}
                  </span>
                )}
                <button
                  type="button"
                  onClick={handleSaveInvoiceSettingsOnly}
                  disabled={isSavingInvoices}
                  className="flex items-center gap-1 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer shadow-xs"
                >
                  {isSavingInvoices ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                  <span>ذخیره فوری متون فاکتور</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="font-semibold text-slate-700 block text-xs">یادداشت و متن توضیحات پیش‌فرض فاکتور</label>
                  <button
                    type="button"
                    onClick={() => setInvoiceNote('از خرید و اعتماد شما سپاسگزاریم. کلیه اقلام طبق مشخصات تحویل گردید.')}
                    className="text-[10px] text-blue-600 hover:text-blue-700 hover:underline cursor-pointer"
                  >
                    نمونه پیش‌فرض
                  </button>
                </div>
                <textarea
                  rows={3}
                  value={invoiceNote}
                  onChange={e => {
                    isDirtyRef.current = true;
                    setInvoiceNote(e.target.value);
                  }}
                  placeholder="مثال: از حسن انتخاب و اعتماد شما سپاسگزاریم. کلیه مبالغ به صورت خالص درج شده‌اند."
                  className="w-full p-2.5 bg-white border border-slate-200 rounded-xl text-xs leading-relaxed resize-y focus:border-blue-500 focus:outline-hidden"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="font-semibold text-slate-700 block text-xs">شرایط تسویه و مهلت پرداخت</label>
                  <button
                    type="button"
                    onClick={() => {
                      isDirtyRef.current = true;
                      setInvoiceTerms('مهلت تسویه حساب حداکثر ۱۰ روز پس از صدور صورت‌حساب می‌باشد.');
                    }}
                    className="text-[10px] text-blue-600 hover:text-blue-700 hover:underline cursor-pointer"
                  >
                    نمونه پیش‌فرض
                  </button>
                </div>
                <textarea
                  rows={3}
                  value={invoiceTerms}
                  onChange={e => {
                    isDirtyRef.current = true;
                    setInvoiceTerms(e.target.value);
                  }}
                  placeholder="مثال: مهلت تسویه تا ۷ روز کاری پس از تاریخ صدور می‌باشد."
                  className="w-full p-2.5 bg-white border border-slate-200 rounded-xl text-xs leading-relaxed resize-y focus:border-blue-500 focus:outline-hidden"
                />
              </div>
            </div>
          </div>

          {/* Social Security Insurance (SSO) Config Card */}
          <div className="p-4 rounded-2xl bg-gradient-to-r from-emerald-50/60 via-teal-50/40 to-slate-50 border border-emerald-200/80 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-emerald-600 text-white shadow-xs">
                  <ShieldCheck className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="font-bold text-xs text-slate-800">
                    تنظیمات بیمه تأمین اجتماعی و نرخ‌های متغیر کارگاه (SSO)
                  </h4>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    تعیین درصدهای حق بیمه سهم کارگر، کارفرما و بیکاری برای سال‌های مالی و کارگاه‌های مختلف
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 self-start sm:self-auto">
                <button
                  type="button"
                  onClick={() => {
                    isDirtyRef.current = true;
                    setSsoConfig({
                      ...ssoConfig,
                      employeeRate: 7,
                      employerRate: 20,
                      unemploymentRate: 3,
                      extraHardLaborRate: 0,
                      isExemptWorkshop5Persons: false
                    });
                  }}
                  className="px-2.5 py-1 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer shadow-2xs"
                >
                  پایه (۷٪ + ۲۰٪ + ۳٪)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    isDirtyRef.current = true;
                    setSsoConfig({
                      ...ssoConfig,
                      employeeRate: 7,
                      employerRate: 20,
                      unemploymentRate: 3,
                      extraHardLaborRate: 4,
                      isExemptWorkshop5Persons: false
                    });
                  }}
                  className="px-2.5 py-1 bg-white hover:bg-amber-50 text-amber-900 border border-amber-300 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer shadow-2xs"
                >
                  مشاغل سخت (+۴٪)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    isDirtyRef.current = true;
                    setSsoConfig({
                      ...ssoConfig,
                      employeeRate: 7,
                      employerRate: 0,
                      unemploymentRate: 3,
                      extraHardLaborRate: 0,
                      isExemptWorkshop5Persons: true
                    });
                  }}
                  className="px-2.5 py-1 bg-white hover:bg-emerald-50 text-emerald-900 border border-emerald-300 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer shadow-2xs"
                >
                  معافیت ۵ نفره (۱۰٪)
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <div>
                <label className="text-slate-600 block mb-1 font-medium">کد کارگاه تأمین اجتماعی:</label>
                <input
                  type="text"
                  value={ssoConfig.workshopCode}
                  onChange={e => {
                    isDirtyRef.current = true;
                    setSsoConfig({ ...ssoConfig, workshopCode: e.target.value });
                  }}
                  placeholder="0184920481"
                  className="w-full p-2 bg-white border border-slate-300 rounded-xl font-mono text-xs font-bold text-slate-800 focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="text-slate-600 block mb-1 font-medium">ردیف پیمان (در صورت وجود):</label>
                <input
                  type="text"
                  value={ssoConfig.subContractCode}
                  onChange={e => {
                    isDirtyRef.current = true;
                    setSsoConfig({ ...ssoConfig, subContractCode: e.target.value });
                  }}
                  placeholder="000"
                  className="w-full p-2 bg-white border border-slate-300 rounded-xl font-mono text-xs font-bold text-slate-800 focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="text-slate-600 block mb-1 font-medium">شعبه تأمین اجتماعی:</label>
                <input
                  type="text"
                  value={ssoConfig.insuranceBranch}
                  onChange={e => {
                    isDirtyRef.current = true;
                    setSsoConfig({ ...ssoConfig, insuranceBranch: e.target.value });
                  }}
                  placeholder="شعبه ۱۱ تهران"
                  className="w-full p-2 bg-white border border-slate-300 rounded-xl text-xs text-slate-800 focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="text-slate-600 block mb-1 font-medium">نام کارفرما / مدیر:</label>
                <input
                  type="text"
                  value={ssoConfig.employerName}
                  onChange={e => {
                    const nextEmployer = e.target.value;
                    isDirtyRef.current = true;
                    const normalizedEmployer = nextEmployer.trim();
                    isEmployerManuallyOverriddenRef.current =
                      Boolean(normalizedEmployer) &&
                      !isPlaceholderEmployerName(normalizedEmployer) &&
                      normalizedEmployer !== ownerName.trim();
                    setSsoConfig({ ...ssoConfig, employerName: nextEmployer });
                  }}
                  placeholder="نام کارفرما (دریافت خودکار از نام صاحب کسب‌وکار)"
                  className="w-full p-2 bg-white border border-slate-300 rounded-xl text-xs text-slate-800 focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                />
              </div>
            </div>

            {/* Configurable Percentages Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs pt-1">
              <div className="bg-white p-2.5 rounded-xl border border-slate-200">
                <label className="text-slate-600 font-medium block mb-1">درصد سهم کارگر:</label>
                <div className="relative">
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    max="100"
                    value={ssoConfig.employeeRate ?? 7}
                    onChange={e => {
                      isDirtyRef.current = true;
                      setSsoConfig({ ...ssoConfig, employeeRate: parseFloat(e.target.value) || 0 });
                    }}
                    className="w-full p-1.5 pr-2 pl-6 bg-slate-50 border border-slate-300 rounded-lg font-mono text-xs font-bold text-slate-800"
                  />
                  <span className="absolute left-2 top-1.5 text-[10px] text-slate-400">٪</span>
                </div>
                <span className="text-[10px] text-slate-400 block mt-1">پیش‌فرض: ۷ درصد (متغیر بر حسب سال/قرارداد)</span>
              </div>

              <div className="bg-white p-2.5 rounded-xl border border-slate-200">
                <label className="text-slate-600 font-medium block mb-1">درصد سهم کارفرما:</label>
                <div className="relative">
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    max="100"
                    value={ssoConfig.employerRate ?? 20}
                    onChange={e => {
                      isDirtyRef.current = true;
                      setSsoConfig({ ...ssoConfig, employerRate: parseFloat(e.target.value) || 0 });
                    }}
                    className="w-full p-1.5 pr-2 pl-6 bg-slate-50 border border-slate-300 rounded-lg font-mono text-xs font-bold text-slate-800"
                  />
                  <span className="absolute left-2 top-1.5 text-[10px] text-slate-400">٪</span>
                </div>
                <span className="text-[10px] text-slate-400 block mt-1">پیش‌فرض: ۲۰ درصد (متغیر بر حسب کارگاه)</span>
              </div>

              <div className="bg-white p-2.5 rounded-xl border border-slate-200">
                <label className="text-slate-600 font-medium block mb-1">درصد بیمه بیکاری:</label>
                <div className="relative">
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    max="100"
                    value={ssoConfig.unemploymentRate ?? 3}
                    onChange={e => {
                      isDirtyRef.current = true;
                      setSsoConfig({ ...ssoConfig, unemploymentRate: parseFloat(e.target.value) || 0 });
                    }}
                    className="w-full p-1.5 pr-2 pl-6 bg-slate-50 border border-slate-300 rounded-lg font-mono text-xs font-bold text-slate-800"
                  />
                  <span className="absolute left-2 top-1.5 text-[10px] text-slate-400">٪</span>
                </div>
                <span className="text-[10px] text-slate-400 block mt-1">پیش‌فرض: ۳ درصد سهم کارفرما</span>
              </div>

              <div className="bg-white p-2.5 rounded-xl border border-slate-200">
                <label className="text-slate-600 font-medium block mb-1">مشاغل سخت و زیان‌آور:</label>
                <div className="relative">
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    max="100"
                    value={ssoConfig.extraHardLaborRate ?? 0}
                    onChange={e => {
                      isDirtyRef.current = true;
                      setSsoConfig({ ...ssoConfig, extraHardLaborRate: parseFloat(e.target.value) || 0 });
                    }}
                    className="w-full p-1.5 pr-2 pl-6 bg-slate-50 border border-slate-300 rounded-lg font-mono text-xs font-bold text-slate-800"
                  />
                  <span className="absolute left-2 top-1.5 text-[10px] text-slate-400">٪</span>
                </div>
                <span className="text-[10px] text-slate-400 block mt-1">معمولاً ۴٪ مازاد سهم کارفرما</span>
              </div>
            </div>

            <div className="p-2.5 bg-white border border-emerald-300 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2">
                <span className="font-bold text-emerald-950">سرجمع درصد کل بیمه کارگاه:</span>
                <span className="font-mono font-black text-xs text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded-lg border border-emerald-300">
                  {(ssoConfig.employeeRate ?? 7) + (ssoConfig.employerRate ?? 20) + (ssoConfig.unemploymentRate ?? 3) + (ssoConfig.extraHardLaborRate ?? 0)}٪
                </span>
                <span className="text-[11px] text-slate-500">
                  ({(ssoConfig.employerRate ?? 20) + (ssoConfig.unemploymentRate ?? 3) + (ssoConfig.extraHardLaborRate ?? 0)}٪ کارفرما + {ssoConfig.employeeRate ?? 7}٪ کارگر)
                </span>
              </div>

              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={ssoConfig.isExemptWorkshop5Persons ?? false}
                  onChange={e => {
                    isDirtyRef.current = true;
                    setSsoConfig({ ...ssoConfig, isExemptWorkshop5Persons: e.target.checked });
                  }}
                  className="rounded text-emerald-600 focus:ring-emerald-500"
                />
                <span className="text-[11px] font-semibold text-slate-700">معافیت حق بیمه تا ۵ نفر کارگر</span>
              </label>
            </div>
          </div>

          {/* Footer Action Buttons */}
          <div className="flex items-center justify-between pt-4 border-t border-slate-200">
            {onClose ? (
              <button
                type="button"
                onClick={onClose}
                disabled={isSaving}
                className="px-5 py-2.5 text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-xl font-medium text-xs transition-colors cursor-pointer"
              >
                انصراف و بستن
              </button>
            ) : <div />}

            <button
              type="submit"
              disabled={isSaving}
              className={`flex items-center gap-1.5 px-4 py-2 rounded-xl font-bold text-xs text-white shadow-xs transition-colors cursor-pointer ${
                isSaving 
                  ? 'bg-blue-400 cursor-wait' 
                  : 'bg-blue-600 hover:bg-blue-700 active:scale-95'
              }`}
            >
              {isSaving ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>در حال ذخیره در دیتابیس...</span>
                </>
              ) : (
                <>
                  <Save className="w-4 h-4" />
                  <span>ذخیره تغییرات و بستن فرم</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
      )}

      {showResetModal && (
        <div
          className="fixed inset-0 z-[70] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
          dir="rtl"
          role="dialog"
          aria-modal="true"
          aria-label="تأیید ریست فکتوری"
          id="factory-reset-modal"
        >
          <div className="bg-white dark:bg-[#122329] rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-[#dce8e7] dark:border-[#23454c] space-y-4 my-8">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="p-3 bg-rose-100 text-rose-600 rounded-xl">
                  <RotateCcw className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-[#172b33] dark:text-white">
                    ریست فکتوری و پاکسازی داده‌های مالی
                  </h3>
                  <p className="text-xs text-[#5a727a] mt-0.5">
                    بازگردانی این مستأجر به نقطه شروع
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeResetModal}
                disabled={isResetting}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
                aria-label="بستن پنجره ریست"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-3 bg-emerald-50 border border-emerald-200/80 rounded-xl text-xs text-emerald-900 flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <p className="text-[11px] leading-relaxed">
                رکورد مستأجر، حساب‌های کاربری، رمزها و وضعیت لایسنس حفظ می‌شوند؛ فقط داده‌های مالی پاک می‌شوند.
              </p>
            </div>

            <div className="space-y-2.5">
              <p className="text-xs text-slate-700 font-medium">سطح پاکسازی را مشخص کنید:</p>
              <label className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer ${resetMode === 'preserve_inventory' ? 'border-indigo-500 bg-indigo-50/50 ring-1 ring-indigo-500' : 'border-slate-200 hover:bg-slate-50'}`}>
                <input
                  type="radio"
                  name="settingsFactoryResetMode"
                  checked={resetMode === 'preserve_inventory'}
                  onChange={() => setResetMode('preserve_inventory')}
                  disabled={isResetting}
                  className="mt-1 text-indigo-600"
                />
                <div>
                  <span className="text-xs font-bold text-slate-900 block">
                    حفظ انبار کالاها
                  </span>
                  <p className="text-[11px] text-slate-500 leading-normal mt-0.5">
                    اسناد، فاکتورها، مخاطبین، چک‌ها، تراکنش‌ها و حساب‌های بانکی حذف می‌شوند.
                  </p>
                </div>
              </label>
              <label className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer ${resetMode === 'full' ? 'border-rose-500 bg-rose-50/50 ring-1 ring-rose-500' : 'border-slate-200 hover:bg-slate-50'}`}>
                <input
                  type="radio"
                  name="settingsFactoryResetMode"
                  checked={resetMode === 'full'}
                  onChange={() => setResetMode('full')}
                  disabled={isResetting}
                  className="mt-1 text-rose-600"
                />
                <div>
                  <span className="text-xs font-bold text-rose-800 block">
                    ریست کامل نقطه صفر
                  </span>
                  <p className="text-[11px] text-rose-600 leading-normal mt-0.5">
                    تمام داده‌های مالی، مخاطبین، حساب‌های بانکی، انبار کالاها و تنظیمات حذف می‌شوند.
                  </p>
                </div>
              </label>
            </div>

            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-slate-700">عبارت تأییدیه امنیتی:</span>
                <button
                  type="button"
                  onClick={() => setConfirmPhraseInput('حذف داده‌های مالی')}
                  className="text-[10px] text-indigo-600 hover:text-indigo-800 underline cursor-pointer"
                >
                  درج عبارت
                </button>
              </div>
              <input
                type="text"
                value={confirmPhraseInput}
                onChange={event => setConfirmPhraseInput(event.target.value)}
                disabled={isResetting}
                placeholder="عبارت «حذف داده‌های مالی» یا «RESET» را تایپ کنید"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-rose-500 bg-white"
              />
            </div>

            {currentUser?.role === 'tenant_owner' && (
              <div className="rounded-xl border border-sky-200 bg-sky-50 p-3.5 space-y-2" dir="rtl">
                <p className="text-xs font-bold text-sky-950">تایید دومرحله‌ای مالک (Supabase TOTP)</p>
                {resetMfaStatus === 'loading' && (
                  <p role="status" className="text-[11px] text-sky-900">در حال بررسی عامل احراز هویت...</p>
                )}
                {resetMfaStatus === 'missing' && (
                  <p role="alert" className="text-[11px] text-rose-800">
                    برای اجرای ریست فکتوری، ابتدا احراز هویت TOTP را از «تنظیمات من &gt; امنیت» فعال کنید.
                  </p>
                )}
                {resetMfaStatus === 'error' && (
                  <p role="alert" className="text-[11px] text-rose-800">
                    وضعیت MFA از Supabase قابل دریافت نیست؛ عملیات تا رفع مشکل غیرفعال است.
                  </p>
                )}
                {resetMfaStatus === 'ready' && (
                  <>
                    <p className="text-[11px] text-sky-900">کد شش‌رقمی برنامه احراز هویت را برای این عملیات وارد کنید.</p>
                    <input
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      value={resetMfaCode}
                      onChange={event => setResetMfaCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
                      disabled={isResetting}
                      aria-label="کد شش‌رقمی MFA برای ریست فکتوری"
                      className="h-10 w-full rounded-lg border border-sky-300 bg-white px-3 text-center tracking-[0.3em] text-xs"
                    />
                  </>
                )}
              </div>
            )}

            <label className="flex items-start gap-2.5 p-2 rounded-lg cursor-pointer text-xs text-slate-700 hover:bg-slate-50">
              <input
                type="checkbox"
                checked={acknowledgedRisk}
                onChange={event => setAcknowledgedRisk(event.target.checked)}
                disabled={isResetting}
                className="mt-0.5 rounded text-rose-600"
              />
              <span className="text-[11px] leading-tight text-slate-600">
                می‌پذیرم که این عملیات غیرقابل بازگشت است و داده‌های ابری و کش‌های آفلاین این مستأجر حذف خواهند شد.
              </span>
            </label>

            {isResetting && resetProgressStep && (
              <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-800 flex items-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                <span>{resetProgressStep}</span>
              </div>
            )}

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={closeResetModal}
                disabled={isResetting}
                className="px-4 py-2 border border-slate-200 text-slate-700 hover:bg-slate-100 rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                انصراف
              </button>
              <button
                type="button"
                onClick={handleConfirmFactoryReset}
                disabled={
                  isResetting ||
                  !acknowledgedRisk ||
                  (currentUser?.role === 'tenant_owner' &&
                    (resetMfaStatus !== 'ready' || !resetMfaFactorId || !/^\d{6}$/.test(resetMfaCode))) ||
                  (confirmPhraseInput.trim() !== 'حذف داده‌های مالی' && confirmPhraseInput.trim().toUpperCase() !== 'RESET')
                }
                className={`px-5 py-2 text-white rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                  isResetting ||
                  !acknowledgedRisk ||
                  (currentUser?.role === 'tenant_owner' &&
                    (resetMfaStatus !== 'ready' || !resetMfaFactorId || !/^\d{6}$/.test(resetMfaCode))) ||
                  (confirmPhraseInput.trim() !== 'حذف داده‌های مالی' && confirmPhraseInput.trim().toUpperCase() !== 'RESET')
                    ? 'bg-slate-300 text-slate-500 cursor-not-allowed'
                    : resetMode === 'full'
                      ? 'bg-rose-600 hover:bg-rose-700'
                      : 'bg-indigo-600 hover:bg-indigo-700'
                }`}
              >
                {isResetting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>در حال بازنشانی...</span>
                  </>
                ) : (
                  <>
                    <RotateCcw className="w-4 h-4" />
                    <span>تأیید و اجرای ریست</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Invoice Template Design Modal */}
      {showDesignModal && (
        <InvoiceSettingsModal
          currentTemplate={currentTemplate}
          currentDesign={invoiceDesignDraft || currentDesign}
          onClose={() => setShowDesignModal(false)}
          onSave={async (tmpl, dsg, note, trms, brandAssets) => {
            const normalizedDesign = buildDesignDraft(dsg);
            setInvoiceDesignDraft(normalizedDesign);
            setEnableVat(Boolean(normalizedDesign.showTaxColumn));
            const updatePayload: any = {
              defaultInvoiceTemplate: tmpl,
              defaultInvoiceDesign: normalizedDesign,
              ...brandAssets
            };
            if (note !== undefined) {
              updatePayload.invoiceNote = note;
              setInvoiceNote(note);
            }
            if (trms !== undefined) {
              updatePayload.invoiceTerms = trms;
              setInvoiceTerms(trms);
            }
            const result = await updateSettings(updatePayload);
            setInvoiceSaveMessage(result.savedInCloud
              ? 'تنظیمات فاکتور، تصاویر سازمانی و طراحی در ابر و حافظه محلی ذخیره شد.'
              : result.message);
            isDirtyRef.current = false;
            setInvoiceSaveSuccess(true);
            setTimeout(() => setInvoiceSaveSuccess(false), 3000);
          }}
        />
      )}
    </div>
  );
};
