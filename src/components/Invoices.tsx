import React, { useState, useMemo, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useAccounting } from '../lib/store';
import { requestSupabaseLogin } from '../lib/supabaseAuth';
import { Invoice, InvoiceItem, InvoiceTemplate, InvoiceType, InvoiceDesignConfig, Client } from '../types';
import { formatCurrency, toPersianDigits } from '../lib/currencyUtils';
import { applyInvoiceWideDiscount, calculateItemTotal, calculateSubtotal, calculateTotalTax, calculateTotalDiscount } from '../lib/calculations';
import { playScanBeep, playErrorBeep } from '../lib/barcodeEngine';
import {
  Plus,
  Trash2,
  Eye,
  CheckCircle,
  Clock,
  ArrowDownLeft,
  ArrowUpRight,
  FileCheck,
  Search,
  Sliders,
  Edit,
  Printer,
  Sparkles,
  Package,
  ScanLine,
  Camera,
  AlertCircle,
  ChevronDown,
  ChevronUp,
  Layers,
  Cloud,
  RefreshCw,
  UploadCloud,
  Check,
  AlertTriangle,
  Loader2,
  UserPlus,
  Building2,
  User,
  X,
  CreditCard,
  FileSpreadsheet,
  FileText,
  Save,
  FileClock,
  RotateCcw,
  History,
  PenTool,
  Share2,
  ShieldCheck,
  Lock
} from 'lucide-react';
import { exportInvoicesListToCsv, exportSingleInvoiceToCsv } from '../lib/exportUtils';
import { InvoicePreview } from './InvoicePreview';
import { InvoiceSettingsModal } from './InvoiceSettingsModal';
import { SearchableClientSelect } from './SearchableClientSelect';
import { SearchableInventorySelect } from './SearchableInventorySelect';
import { BarcodeCameraScannerModal } from './BarcodeCameraScannerModal';
import { PcPosModal } from './PcPosModal';
import { PosPaymentReceipt } from '../lib/pcPosEngine';
import { GuildStrategyResolver } from '../lib/guildFormStrategy';
import { DynamicGuildFormSection } from './DynamicGuildFormSection';
import { HabinoAccountingKernel } from '../lib/accountingKernel';
import { HabinoDistributedLockManager } from '../lib/distributedLockEngine';
import { HabinoJsonbSchemaValidator } from '../lib/jsonbSchemaValidator';
import { PhysicalSignatureCanvas } from './PhysicalSignatureCanvas';
import { ShareInvoiceModal } from './ShareInvoiceModal';
import { ModalPortal, useModalScrollLock } from './common/ModalPortal';
import { FieldHelpTooltip } from './common/FieldHelpTooltip';
import { getInventorySalesPrice } from '../lib/inventoryPricing';
import { ConfirmDialog } from './common/ConfirmDialog';
import { uploadAndRecordSignature } from '../lib/signatureService';
import { habinoErrorLogger } from '../lib/errorLogger';
import { getInvoiceBalanceDelta } from '../lib/invoiceBalance';
import { getClientAccountBalance, getClientBalanceBeforeInvoice } from '../lib/clientLedger';
import { formatDocumentTime } from '../lib/documentTime';
import { CalendarJalaliDateInput } from './CalendarJalaliDateInput';
import { getCurrentJalaliDate } from '../lib/dateUtils';
import { normalizeInventoryNumberDraft, parseInventoryNumberInput } from '../lib/inventoryInputUtils';
import {
  buildReturnInvoiceItems,
  getReturnInvoiceType,
  getReturnTotals,
  getReturnableItems,
  ReturnSettlementMethod
} from '../lib/invoiceReturns';
import { validateInvoiceClientId } from '../lib/invoiceClientValidation';
import { InvoiceTypeBadge } from './invoices/InvoiceTypeBadge';
export { validateInvoiceClientId };

export const INVOICE_TYPE_METADATA: Record<InvoiceType, {
  label: string;
  badge: string;
  badgeBg: string;
  textColor: string;
  borderColor: string;
  partyLabel: string;
  direction: 'income' | 'expense' | 'neutral';
  description: string;
}> = {
  sale: {
    label: 'فاکتور فروش',
    badge: 'فروش',
    badgeBg: 'bg-emerald-50',
    textColor: 'text-emerald-700',
    borderColor: 'border-emerald-200',
    partyLabel: 'خریدار / مشتری',
    direction: 'income',
    description: 'فروش قطعی کالا یا ارائه خدمات مهندسی به مشتری'
  },
  purchase: {
    label: 'فاکتور خرید',
    badge: 'خرید',
    badgeBg: 'bg-blue-50',
    textColor: 'text-blue-700',
    borderColor: 'border-blue-200',
    partyLabel: 'تأمین‌کننده / فروشنده',
    direction: 'expense',
    description: 'خرید تجهیزات، ملزومات یا برون‌سپاری خدمات از تأمین‌کننده'
  },
  proforma_sale: {
    label: 'پیش‌فاکتور فروش',
    badge: 'پیش‌فاکتور فروش',
    badgeBg: 'bg-indigo-50',
    textColor: 'text-indigo-700',
    borderColor: 'border-indigo-200',
    partyLabel: 'مشتری بالقوه / خریدار',
    direction: 'neutral',
    description: 'اعلام رسمی قیمت، پیش‌نویس استعلام و شرایط خدمات به مشتری'
  },
  proforma_purchase: {
    label: 'پیش‌فاکتور خرید',
    badge: 'پیش‌فاکتور خرید',
    badgeBg: 'bg-purple-50',
    textColor: 'text-purple-700',
    borderColor: 'border-purple-200',
    partyLabel: 'تأمین‌کننده طرف استعلام',
    direction: 'neutral',
    description: 'پیش‌نویس استعلام قیمت و تاییدیه پیش‌خرید از فروشنده'
  },
  sale_return: {
    label: 'برگشت از فروش',
    badge: 'برگشت از فروش',
    badgeBg: 'bg-rose-50',
    textColor: 'text-rose-700',
    borderColor: 'border-rose-200',
    partyLabel: 'مشتری مرجوع‌کننده',
    direction: 'expense',
    description: 'صورت‌حساب مرجوعی کالا/لغو خدمات توسط مشتری و تعدیل بستانکاری'
  },
  purchase_return: {
    label: 'برگشت از خرید',
    badge: 'برگشت از خرید',
    badgeBg: 'bg-amber-50',
    textColor: 'text-amber-700',
    borderColor: 'border-amber-200',
    partyLabel: 'تأمین‌کننده طرف‌حساب',
    direction: 'income',
    description: 'مرجوع نمودن کالا یا بازپس‌گیری وجوه پرداختی از تأمین‌کننده'
  },
  proforma: {
    label: 'پیش‌فاکتور عمومی',
    badge: 'پیش‌فاکتور',
    badgeBg: 'bg-indigo-50',
    textColor: 'text-indigo-700',
    borderColor: 'border-indigo-200',
    partyLabel: 'خریدار / مشتری',
    direction: 'neutral',
    description: 'پیش‌فاکتور عمومی'
  },
  service: {
    label: 'فاکتور خدمات',
    badge: 'خدمات',
    badgeBg: 'bg-teal-50',
    textColor: 'text-teal-700',
    borderColor: 'border-teal-200',
    partyLabel: 'کارفرما',
    direction: 'income',
    description: 'فاکتور خدمات تخصصی'
  }
};

const normalizeClientNameForMatch = (value: string) =>
  value.trim().normalize('NFKC').toLocaleLowerCase().replace(/[\s\u200c]+/g, '');

const normalizeClientPhoneForMatch = (value: string) =>
  value
    .replace(/[۰-۹٠-٩]/g, digit => {
      const persianIndex = '۰۱۲۳۴۵۶۷۸۹'.indexOf(digit);
      return String(persianIndex >= 0 ? persianIndex : '٠١٢٣٤٥٦٧٨٩'.indexOf(digit));
    })
    .replace(/\D/g, '');

const getNextInvoiceNumber = (invoices: Invoice[], tenantId: string): string => {
  const highestNumber = invoices.reduce((highest, invoice) => {
    if ((invoice.tenantId || 'tenant-main') !== tenantId) return highest;
    const normalized = String(invoice.invoiceNumber || '')
      .replace(/[۰-۹٠-٩]/g, digit => {
        const persianIndex = '۰۱۲۳۴۵۶۷۸۹'.indexOf(digit);
        return String(persianIndex >= 0 ? persianIndex : '٠١٢٣٤٥٦٧٨٩'.indexOf(digit));
      })
      .trim();
    if (!/^\d+$/.test(normalized)) return highest;
    return Math.max(highest, Number(normalized));
  }, 999);

  return String(highestNumber + 1);
};

interface InvoicesProps {
  newInvoiceRequest?: number | null;
  onNewInvoiceRequestHandled?: (requestId: number) => void;
}

export const Invoices: React.FC<InvoicesProps> = ({
  newInvoiceRequest,
  onNewInvoiceRequestHandled
}) => {
  const {
    invoices,
    projects,
    clients,
    inventory,
    bankAccounts,
    accountingEntries,
    settings,
    activeTenant,
    addInvoice,
    deleteInvoice,
    updateInvoice,
    addClient,
    addInventoryItem,
    updateClient,
    updateInventoryItem,
    addTransaction,
    updateSettings,
    syncFromSupabase,
    pushToSupabase,
    isSupabaseLive,
    hasAuthenticatedSupabaseSession,
    isOnline
  } = useAccounting();
  const isCloudAuthenticated = isSupabaseLive && hasAuthenticatedSupabaseSession && isOnline;
  const needsCloudLogin = isSupabaseLive && !hasAuthenticatedSupabaseSession && isOnline;
  const recentClientIds = useMemo(() => {
    const activity = new Map<string, { count: number; lastInvoiceIndex: number }>();
    invoices.forEach((invoice, index) => {
      if (!invoice.clientId) return;
      const current = activity.get(invoice.clientId);
      activity.set(invoice.clientId, {
        count: (current?.count || 0) + 1,
        lastInvoiceIndex: index
      });
    });
    return [...activity.entries()]
      .sort(([, a], [, b]) => b.count - a.count || b.lastInvoiceIndex - a.lastInvoiceIndex)
      .slice(0, 5)
      .map(([clientId]) => clientId);
  }, [invoices]);

  const [syncingCloud, setSyncingCloud] = useState(false);
  const [syncStatusMsg, setSyncStatusMsg] = useState<{ text: string; isError: boolean } | null>(null);

  const handleSyncCloud = async () => {
    setSyncingCloud(true);
    setSyncStatusMsg(null);
    try {
      const res = await syncFromSupabase();
      if (res.success) {
        setSyncStatusMsg({
          text: `همگام‌سازی فاکتورها با سوپابیس با موفقیت انجام شد (${toPersianDigits(invoices.length)} فاکتور در سیستم)`,
          isError: false
        });
      } else {
        setSyncStatusMsg({ text: res.message || 'خطا در دریافت فاکتورها از سوپابیس', isError: true });
      }
    } catch (e: any) {
      setSyncStatusMsg({ text: e.message || 'خطا در ارتباط با سرور سوپابیس', isError: true });
    } finally {
      setSyncingCloud(false);
      setTimeout(() => setSyncStatusMsg(null), 5000);
    }
  };

  const handlePushCloud = async () => {
    setSyncingCloud(true);
    setSyncStatusMsg(null);
    try {
      const res = await pushToSupabase();
      if (res.success) {
        setSyncStatusMsg({
          text: `ارسال فاکتورها و اسناد به سوپابیس با موفقیت انجام شد (${toPersianDigits(invoices.length)} فاکتور ذخیره شد)`,
          isError: false
        });
      } else {
        setSyncStatusMsg({ text: res.message || 'خطا در ارسال اطلاعات به سوپابیس', isError: true });
      }
    } catch (e: any) {
      setSyncStatusMsg({ text: e.message || 'خطا در ارسال به سوپابیس', isError: true });
    } finally {
      setSyncingCloud(false);
      setTimeout(() => setSyncStatusMsg(null), 5000);
    }
  };

  // Modals state
  const [showModal, setShowModal] = useState<boolean>(false);
  const [editingInvoice, setEditingInvoice] = useState<Invoice | null>(null);
  const [previewInvoice, setPreviewInvoice] = useState<Invoice | null>(null);
  const [showSettingsModal, setShowSettingsModal] = useState<boolean>(false);
  const [customizingInvoice, setCustomizingInvoice] = useState<Invoice | null>(null);
  const [invoiceToDelete, setInvoiceToDelete] = useState<Invoice | null>(null);
  const [pcPosInvoice, setPcPosInvoice] = useState<Invoice | null>(null);
  const [signingInvoice, setSigningInvoice] = useState<Invoice | null>(null);
  const [sharingInvoice, setSharingInvoice] = useState<Invoice | null>(null);
  const [isSavingSignature, setIsSavingSignature] = useState<boolean>(false);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);
  const [actionFeedback, setActionFeedback] = useState<{ text: string; isError: boolean } | null>(null);
  const [unauthorizedDeleteInvoice, setUnauthorizedDeleteInvoice] = useState<Invoice | null>(null);
  const [confirmDialogState, setConfirmDialogState] = useState<{
    title: string;
    message: string;
    tone?: 'danger' | 'warning' | 'info';
    confirmText?: string;
    isLoading?: boolean;
    onConfirm: () => void | Promise<void>;
    onCancel?: () => void;
  } | null>(null);
  const submitLockRef = useRef(false);
  const [isSubmittingInvoice, setIsSubmittingInvoice] = useState(false);

  const releaseInvoiceSubmitLock = () => {
    submitLockRef.current = false;
    setIsSubmittingInvoice(false);
  };

  const showFeedback = (text: string, isError = false, durationMs = isError ? 6000 : 4500) => {
    setActionFeedback({ text, isError });
    setTimeout(() => {
      setActionFeedback(prev => (prev?.text === text ? null : prev));
    }, durationMs);
  };

  // One-Click Return Wizard State (ویزارد ۱-کلیکه برگشت و ابطال برای کلیه انواع فاکتور)
  const [returnWizardInvoice, setReturnWizardInvoice] = useState<Invoice | null>(null);
  const [returnReason, setReturnReason] = useState<string>('انصراف مشتری و مرجوعی کامل کالا/خدمات');
  const [customReturnNote, setCustomReturnNote] = useState<string>('');
  const [returnQuantities, setReturnQuantities] = useState<Record<string, number>>({});
  const [returnQuantityDrafts, setReturnQuantityDrafts] = useState<Record<string, string>>({});
  const [returnSettlementMethod, setReturnSettlementMethod] = useState<ReturnSettlementMethod>('account');
  const [isProcessingReturn, setIsProcessingReturn] = useState<boolean>(false);

  useModalScrollLock(Boolean(invoiceToDelete || unauthorizedDeleteInvoice || returnWizardInvoice));

  // Filters
  const [activeTypeTab, setActiveTypeTab] = useState<'all' | 'sale' | 'purchase' | 'proforma_sale' | 'proforma_purchase' | 'returns'>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Form State
  const [invoiceType, setInvoiceType] = useState<InvoiceType>('sale');
  const [projectId, setProjectId] = useState<string>('');
  const [isInvoiceModalMaximized, setIsInvoiceModalMaximized] = useState<boolean>(false);
  const isProformaType = 
    invoiceType === 'proforma_sale' || 
    invoiceType === 'proforma_purchase' || 
    invoiceType === 'proforma' ||
    (editingInvoice ? (editingInvoice.type === 'proforma_sale' || editingInvoice.type === 'proforma_purchase' || editingInvoice.type === 'proforma') : false);
  const [clientId, setClientId] = useState<string>('');
  const [invoiceNumber, setInvoiceNumber] = useState<string>(() =>
    getNextInvoiceNumber(invoices, activeTenant?.id || 'tenant-main')
  );
  const [date, setDate] = useState<string>(getCurrentJalaliDate);
  const [dueDate, setDueDate] = useState<string>('');
  const [template, setTemplate] = useState<InvoiceTemplate>(settings.defaultInvoiceTemplate || 'professional');
  const [items, setItems] = useState<InvoiceItem[]>([
    { id: '1', description: '', quantity: 1, unitPrice: 0, discount: 0, taxRate: settings.defaultTaxRate || 10, total: 0 }
  ]);
  type ItemNumberField = 'quantity' | 'unitPrice' | 'discount' | 'taxRate';
  const [itemNumberDrafts, setItemNumberDrafts] = useState<Record<string, Partial<Record<ItemNumberField, string>>>>({});
  const [invoiceWideDiscount, setInvoiceWideDiscount] = useState<number>(0);
  const [invoiceWideDiscountDraft, setInvoiceWideDiscountDraft] = useState<string | null>(null);
  const [applyTax, setApplyTax] = useState<boolean>(
    settings.defaultInvoiceDesign?.showTaxColumn ?? (settings.defaultTaxRate > 0)
  );
  const [notes, setNotes] = useState<string>(settings.invoiceNote || '');
  const [terms, setTerms] = useState<string>(settings.invoiceTerms || '');
  const [amountPaid, setAmountPaid] = useState<number>(0);
  const [amountPaidDraft, setAmountPaidDraft] = useState<string | null>(null);
  const [settlementMethod, setSettlementMethod] = useState<'cash' | 'bank' | 'credit' | 'check'>('cash');
  const [selectedBankAccountId, setSelectedBankAccountId] = useState<string>('');
  const [quickInventoryDraft, setQuickInventoryDraft] = useState<{
    index: number;
    name: string;
    type: 'good' | 'service';
  } | null>(null);
  const [defaultSellPriceDrafts, setDefaultSellPriceDrafts] = useState<Record<string, string>>({});
  const [persistSellPriceChoices, setPersistSellPriceChoices] = useState<Record<string, boolean>>({});

  // مانده حساب قبلی و شخصی‌سازی تراز پیشین طرف‌حساب
  const [customPreviousBalance, setCustomPreviousBalance] = useState<number | null>(null);

  // مودال ثبت سریع طرف‌حساب با حداقل فیلد
  const [showQuickClientModal, setShowQuickClientModal] = useState<boolean>(false);
  const [quickClientName, setQuickClientName] = useState<string>('');
  const [isSavingQuickClient, setIsSavingQuickClient] = useState<boolean>(false);
  const [allowQuickClientDuplicate, setAllowQuickClientDuplicate] = useState(false);
  const quickClientMatches = useMemo(() => {
    const normalizedName = normalizeClientNameForMatch(quickClientName);
    if (normalizedName.length < 2) return [];
    return clients.filter(client => {
      if (client.isActive === false || client.is_deleted || client.status === 'inactive') return false;
      const nameMatches = normalizedName.length >= 2 &&
        normalizeClientNameForMatch(client.name || '') === normalizedName;
      return nameMatches;
    }).slice(0, 3);
  }, [clients, quickClientName]);

  // Distributed Lock Concurrency Protection
  const [lockedByOtherUser, setLockedByOtherUser] = useState<string | null>(null);
  const [isLockAcquired, setIsLockAcquired] = useState<boolean>(false);

  // Guild Strategy & Composite Dynamic Form Builder
  const [expandedRowIndex, setExpandedRowIndex] = useState<number | null>(null);
  const effectiveGuild = settings.guild || settings.guildType;
  const guildStrategy = useMemo(() => GuildStrategyResolver.resolve(effectiveGuild), [effectiveGuild]);

  // ==========================================
  // Auto-Save Draft Engine (ذخیره‌سازی موقت فاکتورهای نیمه‌کاره در LocalStorage)
  // ==========================================
  const draftStorageKey = useMemo(() => {
    const tId = activeTenant?.id || 'default_tenant';
    return `habino_invoice_draft_${tId}`;
  }, [activeTenant?.id]);

  const [hasDraft, setHasDraft] = useState<boolean>(false);
  const [draftSavedTime, setDraftSavedTime] = useState<string | null>(null);
  const [draftData, setDraftData] = useState<{
    invoiceType: InvoiceType;
    clientId: string;
    invoiceNumber: string;
    date: string;
    dueDate: string;
    template: InvoiceTemplate;
    items: InvoiceItem[];
    invoiceWideDiscount: number;
    applyTax: boolean;
    notes: string;
    terms: string;
    amountPaid: number;
    customPreviousBalance: number | null;
    savedAt: number;
  } | null>(null);
  const [lastAutoSaveTime, setLastAutoSaveTime] = useState<string | null>(null);

  const checkExistingDraft = () => {
    try {
      const raw = localStorage.getItem(draftStorageKey);
      if (!raw) {
        setHasDraft(false);
        setDraftSavedTime(null);
        setDraftData(null);
        return null;
      }
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.items) && parsed.items.length > 0) {
        setHasDraft(true);
        setDraftData(parsed);
        const timeStr = new Date(parsed.savedAt).toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' });
        setDraftSavedTime(timeStr);
        return parsed;
      }
    } catch (e) {
      console.error('[DraftEngine] Error reading draft from localStorage:', e);
    }
    setHasDraft(false);
    setDraftSavedTime(null);
    setDraftData(null);
    return null;
  };

  useEffect(() => {
    checkExistingDraft();
  }, [draftStorageKey]);

  // ذخیره‌سازی خودکار پیوسته در Local Storage با Debounce (فقط زمان ساخت فاکتور جدید)
  useEffect(() => {
    if (!showModal || editingInvoice !== null) return;

    // بررسی اینکه آیا اطلاعات اولیه معناداری توسط کاربر تایپ یا انتخاب شده است
    const hasMeaningfulContent =
      Boolean(clientId) ||
      (items.length > 0 && items.some(it => (it.description && it.description.trim() !== '') || (Number(it.unitPrice) || 0) > 0)) ||
      invoiceWideDiscount > 0 ||
      (notes && notes !== (settings.invoiceNote || '')) ||
      (terms && terms !== (settings.invoiceTerms || '')) ||
      amountPaid > 0;

    if (!hasMeaningfulContent) return;

    const timer = setTimeout(() => {
      try {
        const payload = {
          invoiceType,
          clientId,
          projectId,
          invoiceNumber,
          date,
          dueDate,
          template,
          items,
          invoiceWideDiscount,
          applyTax,
          notes,
          terms,
          amountPaid,
          customPreviousBalance,
          savedAt: Date.now()
        };
        localStorage.setItem(draftStorageKey, JSON.stringify(payload));
        setHasDraft(true);
        setDraftData(payload);
        const timeStr = new Date().toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
        setLastAutoSaveTime(timeStr);
        setDraftSavedTime(timeStr);
      } catch (e) {
        console.error('[DraftEngine] Failed to auto-save invoice draft:', e);
      }
    }, 600);

    return () => clearTimeout(timer);
  }, [
    showModal,
    editingInvoice,
    invoiceType,
    clientId,
    projectId,
    invoiceNumber,
    date,
    dueDate,
    template,
    items,
    invoiceWideDiscount,
    applyTax,
    notes,
    terms,
    amountPaid,
    customPreviousBalance,
    settings.invoiceNote,
    settings.invoiceTerms,
    draftStorageKey
  ]);

  // رویداد beforeunload برای تضمین ذخیره فوری در حافظه محلی در صورت فشردن ناگهانی F5 یا رفرش
  useEffect(() => {
    const handleBeforeUnload = () => {
      if (showModal && editingInvoice === null) {
        const hasMeaningfulContent =
          Boolean(clientId) ||
          (items.length > 0 && items.some(it => (it.description && it.description.trim() !== '') || (Number(it.unitPrice) || 0) > 0)) ||
          invoiceWideDiscount > 0;

        if (hasMeaningfulContent) {
          try {
            const payload = {
              invoiceType,
              clientId,
              projectId,
              invoiceNumber,
              date,
              dueDate,
              template,
              items,
              invoiceWideDiscount,
              applyTax,
              notes,
              terms,
              amountPaid,
              customPreviousBalance,
              savedAt: Date.now()
            };
            localStorage.setItem(draftStorageKey, JSON.stringify(payload));
          } catch (e) {
            console.error('[DraftEngine] Error on beforeunload auto-save:', e);
          }
        }
      }
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [
    showModal,
    editingInvoice,
    invoiceType,
    clientId,
    projectId,
    invoiceNumber,
    date,
    dueDate,
    template,
    items,
    invoiceWideDiscount,
    applyTax,
    notes,
    terms,
    amountPaid,
    customPreviousBalance,
    draftStorageKey
  ]);

  // بستن سریع فرم صدور/ویرایش با کلید Escape
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && showModal && !confirmDialogState && !isSubmittingInvoice) {
        closeInvoiceModal();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showModal, confirmDialogState, isSubmittingInvoice]);

  const restoreDraft = (customData?: any) => {
    const target = customData || draftData || checkExistingDraft();
    if (!target) return;

    setEditingInvoice(null);
    setInvoiceType(target.invoiceType || 'sale');
    setInvoiceWideDiscount(Number(target.invoiceWideDiscount) || 0);
    setInvoiceWideDiscountDraft(null);
    setClientId(target.clientId || '');
    setProjectId(target.projectId || '');
    setCustomPreviousBalance(target.customPreviousBalance ?? null);
    if (target.invoiceNumber) setInvoiceNumber(target.invoiceNumber);
    setDate(target.date || getCurrentJalaliDate());
    setDueDate(target.dueDate || '');
    setTemplate(target.template || settings.defaultInvoiceTemplate || 'professional');
    if (Array.isArray(target.items) && target.items.length > 0) {
      setItems(target.items);
    }
    setItemNumberDrafts({});
    setApplyTax(target.applyTax ?? (settings.defaultTaxRate > 0));
    setNotes(target.notes ?? (settings.invoiceNote || ''));
    setTerms(target.terms ?? (settings.invoiceTerms || ''));
    setAmountPaid(target.amountPaid || 0);
    setAmountPaidDraft(null);

    setIsInvoiceModalMaximized(true);
    setShowModal(true);
    setActionFeedback({
      text: 'پیش‌نویس فاکتور نیمه‌کاره با موفقیت بازیابی شد.',
      isError: false
    });
    setTimeout(() => setActionFeedback(null), 4000);
  };

  const executeDiscardDraft = () => {
    try {
      localStorage.removeItem(draftStorageKey);
      setHasDraft(false);
      setDraftSavedTime(null);
      setDraftData(null);
      setLastAutoSaveTime(null);
      showFeedback('پیش‌نویس موقت فاکتور با موفقیت حذف گردید.', false, 3000);
    } catch (e) {
      console.error('[DraftEngine] Error removing draft:', e);
    }
  };

  const discardDraft = (showConfirm = true) => {
    if (showConfirm) {
      setConfirmDialogState({
        title: 'حذف پیش‌نویس فاکتور',
        message: 'آیا از پاک کردن پیش‌نویس فاکتور نیمه‌کاره اطمینان دارید؟ اطلاعات تایپ‌شده قبلی حذف خواهد شد.',
        tone: 'warning',
        confirmText: 'بله، پاک شود',
        onConfirm: () => {
          setConfirmDialogState(null);
          executeDiscardDraft();
        }
      });
      return;
    }
    executeDiscardDraft();
  };

  const handleToggleApplyTax = (enable: boolean) => {
    setApplyTax(enable);
    setItems(prevItems =>
      prevItems.map(item => {
        const qty = Number(item.quantity) || 0;
        const price = Number(item.unitPrice) || 0;
        const disc = Number(item.discount) || 0;
        const taxRate = enable ? (Number(item.taxRate) || (settings.defaultTaxRate || 10)) : 0;
        const base = Math.max(0, (qty * price) - disc);
        const total = base + (base * (taxRate / 100));
        return {
          ...item,
          taxRate,
          total
        };
      })
    );
  };

  const handleItemMetadataChange = (index: number, newMeta: Record<string, any>) => {
    const currentItem = items[index];
    const derivedUpdates = guildStrategy.calculateDerivedRow(newMeta, currentItem);

    const updatedItem: InvoiceItem = {
      ...currentItem,
      ...derivedUpdates,
      metadata: newMeta
    };

    const qty = Number(updatedItem.quantity) || 1;
    const price = Number(updatedItem.unitPrice) || 0;
    const disc = Number(updatedItem.discount) || 0;
    const tax = applyTax ? (Number(updatedItem.taxRate) || 0) : 0;
    updatedItem.taxRate = tax;
    const base = Math.max(0, (qty * price) - disc);
    updatedItem.total = Math.max(0, base + (base * (tax / 100)));

    const newItems = [...items];
    newItems[index] = updatedItem;
    setItems(newItems);
  };

  // Barcode Intake in Invoice
  const [barcodeInputValue, setBarcodeInputValue] = useState<string>('');
  const [showInvoiceCameraScanner, setShowInvoiceCameraScanner] = useState<boolean>(false);
  const [invoiceBarcodeFeedback, setInvoiceBarcodeFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const returnableItems = useMemo(
    () => returnWizardInvoice ? getReturnableItems(returnWizardInvoice, invoices) : [],
    [returnWizardInvoice, invoices]
  );
  const returnDraftItems = useMemo(
    () => returnWizardInvoice ? buildReturnInvoiceItems(returnWizardInvoice, returnQuantities) : [],
    [returnWizardInvoice, returnQuantities]
  );
  const returnDraftTotals = useMemo(() => getReturnTotals(returnDraftItems), [returnDraftItems]);

  // Filtered invoices
  const filteredInvoices = useMemo(() => {
    return invoices.filter(inv => {
      // Type filtering
      if (activeTypeTab === 'sale' && inv.type !== 'sale' && inv.type !== 'service') return false;
      if (activeTypeTab === 'purchase' && inv.type !== 'purchase') return false;
      if (activeTypeTab === 'proforma_sale' && inv.type !== 'proforma_sale' && inv.type !== 'proforma') return false;
      if (activeTypeTab === 'proforma_purchase' && inv.type !== 'proforma_purchase') return false;
      if (activeTypeTab === 'returns' && inv.type !== 'sale_return' && inv.type !== 'purchase_return') return false;

      // Search query across invoice number, client name, and items/goods description
      if (searchQuery.trim()) {
        const query = searchQuery.trim().toLowerCase();
        const numMatch = inv.invoiceNumber.toLowerCase().includes(query);
        const nameMatch = (inv.clientName || '').toLowerCase().includes(query);
        const itemMatch = (inv.items || []).some(item => (item.description || '').toLowerCase().includes(query));
        if (!numMatch && !nameMatch && !itemMatch) return false;
      }

      return true;
    });
  }, [invoices, activeTypeTab, searchQuery]);

  // Statistics Summary
  const stats = useMemo(() => {
    const totalSales = invoices
      .filter(i => (i.type === 'sale' || i.type === 'service') && i.status !== 'cancelled')
      .reduce((s, i) => s + i.grandTotal, 0);

    const totalPurchases = invoices
      .filter(i => i.type === 'purchase' && i.status !== 'cancelled')
      .reduce((s, i) => s + i.grandTotal, 0);

    const activeProformas = invoices
      .filter(i => i.type === 'proforma_sale' || i.type === 'proforma_purchase' || i.type === 'proforma')
      .length;

    const totalReturns = invoices
      .filter(i => (i.type === 'sale_return' || i.type === 'purchase_return') && i.status !== 'cancelled')
      .reduce((s, i) => s + i.grandTotal, 0);

    return { totalSales, totalPurchases, activeProformas, totalReturns };
  }, [invoices]);

  const openCreateModal = () => {
    const defaultVatActive = settings.defaultInvoiceDesign?.showTaxColumn ?? (settings.defaultTaxRate > 0);
    setApplyTax(defaultVatActive);
    const initialTaxRate = defaultVatActive ? (settings.defaultTaxRate || 10) : 0;

    setEditingInvoice(null);
    setExpandedRowIndex(null);
    setInvoiceType('sale');
    setClientId('');
    setProjectId('');
    setCustomPreviousBalance(null);
    setInvoiceNumber(getNextInvoiceNumber(invoices, activeTenant?.id || 'tenant-main'));
    setDate(getCurrentJalaliDate());
    setDueDate('');
    setTemplate(settings.defaultInvoiceTemplate || 'professional');
    setItems([{ id: `${Date.now()}`, description: '', quantity: 1, unitPrice: 0, discount: 0, taxRate: initialTaxRate, total: 0 }]);
    setItemNumberDrafts({});
    setDefaultSellPriceDrafts({});
    setPersistSellPriceChoices({});
    setInvoiceWideDiscount(0);
    setInvoiceWideDiscountDraft(null);
    setNotes(settings.invoiceNote || '');
    setTerms(settings.invoiceTerms || '');
    setAmountPaid(0);
    setAmountPaidDraft(null);
    setIsInvoiceModalMaximized(true);
    setShowModal(true);
  };

  const handledNewInvoiceRequest = useRef<number | null>(null);
  useEffect(() => {
    if (newInvoiceRequest === undefined || newInvoiceRequest === null) return;
    if (handledNewInvoiceRequest.current === newInvoiceRequest) return;
    handledNewInvoiceRequest.current = newInvoiceRequest;
    if (!showModal && !isSubmittingInvoice) openCreateModal();
    onNewInvoiceRequestHandled?.(newInvoiceRequest);
  }, [newInvoiceRequest, showModal, isSubmittingInvoice, onNewInvoiceRequestHandled, openCreateModal]);

  const closeInvoiceModal = async () => {
    if (editingInvoice && isLockAcquired) {
      const tId = editingInvoice.tenantId || activeTenant?.id || 'tenant-main';
      await HabinoDistributedLockManager.releaseLock(tId, 'invoice', editingInvoice.id);
    }
    setIsLockAcquired(false);
    setLockedByOtherUser(null);
    setShowModal(false);
    setIsInvoiceModalMaximized(false);
    setEditingInvoice(null);
  };

  const openEditModal = async (inv: Invoice) => {
    const isDraft = inv.status === 'draft' || ['proforma', 'proforma_sale', 'proforma_purchase'].includes(inv.type);
    if (!isDraft) return;
    const tId = inv.tenantId || activeTenant?.id || 'tenant-main';
    const uId = activeTenant?.id || 'current-user';
    const uName = settings.name || 'مدیر مالی';

    // درخواست قفل توزیع‌شده برای جلوگیری از Race Condition همزمانی
    const lockResult = await HabinoDistributedLockManager.acquireLock({
      tenantId: tId,
      resourceType: 'invoice',
      resourceId: inv.id,
      userId: uId,
      userName: uName
    });

    const openEditInvoiceForm = (occupantUser: string | null, lockAcquired: boolean) => {
      setLockedByOtherUser(occupantUser);
      setIsLockAcquired(lockAcquired);

      const invoiceHasTax = inv.designConfig?.showTaxColumn ?? (inv.totalTax > 0 || inv.items.some(it => (it.taxRate || 0) > 0));
      setApplyTax(invoiceHasTax);

      setEditingInvoice(inv);
      setExpandedRowIndex(null);
      setInvoiceType(inv.type);
      setClientId(inv.clientId);
      setProjectId(inv.projectId || '');
      const invoiceClient = clients.find(client => client.id === inv.clientId);
      setCustomPreviousBalance(getClientBalanceBeforeInvoice(
        accountingEntries,
        inv,
        inv.previousBalance ?? invoiceClient?.balance ?? 0,
        invoiceClient?.name || inv.clientName
      ));
      setInvoiceNumber(inv.invoiceNumber);
      setDate(inv.date);
      setDueDate(inv.dueDate || '');
      setTemplate(inv.template);
      setItems(inv.items.map(it => {
        const qty = Number(it.quantity) || 0;
        const price = Number(it.unitPrice) || 0;
        const disc = Number(it.discount) || 0;
        const taxRate = invoiceHasTax ? (Number(it.taxRate) || (settings.defaultTaxRate || 10)) : 0;
        const base = Math.max(0, (qty * price) - disc);
        const total = base + (base * (taxRate / 100));
        return {
          ...it,
          discount: disc,
          taxRate,
          total
        };
      }));
      setItemNumberDrafts({});
      setDefaultSellPriceDrafts({});
      setPersistSellPriceChoices({});
      setNotes(inv.notes || settings.invoiceNote || '');
      setTerms(inv.terms || settings.invoiceTerms || '');
      setAmountPaid(inv.amountPaid || 0);
      setAmountPaidDraft(null);
      setInvoiceWideDiscount(0);
      setInvoiceWideDiscountDraft(null);
      setIsInvoiceModalMaximized(true);
      setShowModal(true);
    };

    if (!lockResult.acquired && lockResult.conflictUser) {
      const occupant = lockResult.conflictUser;
      setConfirmDialogState({
        title: 'هشدار همزمانی ویرایش فاکتور',
        message: `این فاکتور در حال حاضر توسط «${occupant}» در تب یا سیستمی دیگر در حال ویرایش است.\n\nآیا مایلید به صورت ناظر یا بازنویسی فرم را باز نمایید؟ (جهت حفظ یکپارچگی داده‌ها توصیه می‌شود صبر کنید)`,
        tone: 'warning',
        confirmText: 'باز کردن فرم',
        onConfirm: () => {
          setConfirmDialogState(null);
          openEditInvoiceForm(occupant, false);
        }
      });
      return;
    }

    openEditInvoiceForm(null, true);
  };

  const handleClientChange = (newClientId: string) => {
    setClientId(newClientId);
    const found = clients.find(c => c.id === newClientId);
    if (!isPurchaseContext && found) {
      setItems(previous => previous.map(item => {
        const inventoryItem = item.itemId
          ? inventory.find(candidate => candidate.id === item.itemId)
          : undefined;
        if (!inventoryItem) return item;
        const unitPrice = getInventorySalesPrice(inventoryItem, found);
        const base = Math.max(0, (Number(item.quantity) * unitPrice) - (Number(item.discount) || 0));
        const taxRate = applyTax ? Number(item.taxRate) || 0 : 0;
        return {
          ...item,
          unitPrice,
          total: base + base * taxRate / 100
        };
      }));
    }
    if (found) {
      setCustomPreviousBalance(getClientAccountBalance(
        accountingEntries,
        found.id,
        found.balance || 0,
        found.name
      ));
    } else {
      setCustomPreviousBalance(null);
    }
  };

  const handleTriggerQuickAdd = (suggestedName?: string) => {
    setQuickClientName(suggestedName || '');
    setAllowQuickClientDuplicate(false);
    setShowQuickClientModal(true);
  };

  const handleQuickAddClient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickClientName.trim()) return;
    if (quickClientMatches.length > 0 && !allowQuickClientDuplicate) return;
    setIsSavingQuickClient(true);
    try {
      const newClient = await addClient({
        name: quickClientName.trim()
      });

      if (newClient && newClient.id) {
        handleClientChange(newClient.id);
        setCustomPreviousBalance(0);
      }
      setShowQuickClientModal(false);
      setQuickClientName('');
      setAllowQuickClientDuplicate(false);
    } catch (err: any) {
      showFeedback(err?.message || 'خطا در ثبت طرف‌حساب جدید', true);
    } finally {
      setIsSavingQuickClient(false);
    }
  };

  const handleQuickAddInventoryItem = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!quickInventoryDraft?.name.trim()) return;

    try {
      const itemType = quickInventoryDraft.type;
      const createdItem = await addInventoryItem({
        name: quickInventoryDraft.name.trim(),
        code: `FAST-${Date.now()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`,
        unit: itemType === 'service' ? 'خدمت' : 'عدد',
        buyPrice: 0,
        sellPrice: 0,
        stock: 0,
        minStock: 0,
        type: itemType
      });
      const target = items[quickInventoryDraft.index];
      if (target) {
        const price = isPurchaseContext ? createdItem.buyPrice : createdItem.sellPrice;
        const taxRate = applyTax ? (Number(target.taxRate) || 0) : 0;
        const base = Math.max(0, (Number(target.quantity) || 0) * price - (Number(target.discount) || 0));
        const updatedItem: InvoiceItem = {
          ...target,
          itemId: createdItem.id,
          code: createdItem.code,
          description: createdItem.name,
          unitPrice: price,
          taxRate,
          total: base + base * taxRate / 100,
          metadata: { ...(target.metadata || {}), buyPrice: createdItem.buyPrice }
        };
        setItems(previous => previous.map((item, index) => index === quickInventoryDraft.index ? updatedItem : item));
        const rowKey = target.id || String(quickInventoryDraft.index);
        setPersistSellPriceChoices(previous => ({ ...previous, [rowKey]: true }));
      }
      setQuickInventoryDraft(null);
    } catch (error) {
      showFeedback(error instanceof Error ? error.message : String(error), true);
    }
  };

  const handleAddItem = () => {
    const currentTaxRate = applyTax ? (settings.defaultTaxRate || 10) : 0;
    setItems([
      ...items,
      { id: `${Date.now()}-${items.length}`, description: '', quantity: 1, unitPrice: 0, discount: 0, taxRate: currentTaxRate, total: 0 }
    ]);
  };

  const handleRemoveItem = (index: number) => {
    if (items.length <= 1) return;
    setItems(items.filter((_, i) => i !== index));
  };

  const isPurchaseContext = invoiceType === 'purchase' || invoiceType === 'proforma_purchase' || invoiceType === 'purchase_return';
  const isSaleOrServiceContext = invoiceType === 'sale' || invoiceType === 'service';
  const getSelectedInventoryItem = (item: InvoiceItem) => inventory.find(candidate => candidate.id === item.itemId);

  const handleItemChange = (index: number, field: keyof InvoiceItem, value: any) => {
    const newItems = [...items];
    newItems[index] = { ...newItems[index], [field]: value };

    if (field === 'description') {
      const selectedInventoryItem = inventory.find(item => item.id === newItems[index].itemId);
      if (selectedInventoryItem && String(value).trim() !== selectedInventoryItem.name.trim()) {
        newItems[index].itemId = undefined;
      }
    }

    if (field === 'itemId') {
      const itemId = newItems[index].id || String(index);
      setItemNumberDrafts(previous => {
        const next = { ...previous };
        if (next[itemId]) {
          const rowDrafts = { ...next[itemId] };
          delete rowDrafts.unitPrice;
          next[itemId] = rowDrafts;
        }
        return next;
      });
      const selectedGood = inventory.find(i => i.id === value);
      if (selectedGood) {
        newItems[index].description = selectedGood.name;
        newItems[index].code = selectedGood.code;
        const selectedClient = clients.find(client => client.id === clientId);
        newItems[index].unitPrice = isPurchaseContext
          ? selectedGood.buyPrice
          : getInventorySalesPrice(selectedGood, selectedClient);
        newItems[index].metadata = {
          ...(newItems[index].metadata || {}),
          buyPrice: selectedGood.buyPrice
        };
      }
      const rowKey = newItems[index].id || String(index);
      setDefaultSellPriceDrafts(previous => {
        const next = { ...previous };
        delete next[rowKey];
        return next;
      });
      setPersistSellPriceChoices(previous => ({
        ...previous,
        [rowKey]: Boolean(selectedGood && selectedGood.sellPrice <= 0)
      }));
    }

    const qty = Number(newItems[index].quantity) || 0;
    const price = Number(newItems[index].unitPrice) || 0;
    const disc = Number(newItems[index].discount) || 0;
    const tax = applyTax ? (Number(newItems[index].taxRate) || 0) : 0;
    newItems[index].taxRate = tax;
    const base = Math.max(0, (qty * price) - disc);
    newItems[index].total = base + (base * (tax / 100));

    if (
      (field === 'description' || field === 'itemId') &&
      newItems[index].description.trim() &&
      index === newItems.length - 1
    ) {
      newItems.push({
        id: `${Date.now()}-${newItems.length}`,
        description: '',
        quantity: 1,
        unitPrice: 0,
        discount: 0,
        taxRate: applyTax ? (settings.defaultTaxRate || 10) : 0,
        total: 0
      });
    }

    setItems(newItems);
  };

  const handleItemNumberDraftChange = (index: number, field: ItemNumberField, raw: string) => {
    const itemId = items[index].id || String(index);
    const draft = normalizeInventoryNumberDraft(raw);
    setItemNumberDrafts(previous => ({
      ...previous,
      [itemId]: { ...previous[itemId], [field]: draft }
    }));

    const parsed = parseInventoryNumberInput(draft);
    if (draft !== '' && parsed !== null) {
      handleItemChange(index, field, parsed);
    }
  };

  const commitItemNumberDraft = (index: number, field: ItemNumberField, raw: string) => {
    const itemId = items[index].id || String(index);
    const parsed = parseInventoryNumberInput(normalizeInventoryNumberDraft(raw));
    const value = parsed === null ? 0 : parsed;
    handleItemChange(index, field, field === 'quantity' && value <= 0 ? 1 : value);
    setItemNumberDrafts(previous => {
      const next = { ...previous };
      if (next[itemId]) {
        const rowDrafts = { ...next[itemId] };
        delete rowDrafts[field];
        if (Object.keys(rowDrafts).length === 0) delete next[itemId];
        else next[itemId] = rowDrafts;
      }
      return next;
    });
  };

  const adjustItemQuantity = (index: number, adjustment: number) => {
    const item = items[index];
    const currentQuantity = parseInventoryNumberInput(
      itemNumberDrafts[item.id || String(index)]?.quantity ?? item.quantity
    ) ?? 1;
    const nextQuantity = Math.max(1, currentQuantity + adjustment);
    handleItemChange(index, 'quantity', nextQuantity);
    setItemNumberDrafts(previous => {
      const next = { ...previous };
      const itemId = item.id || String(index);
      if (next[itemId]) {
        const rowDrafts = { ...next[itemId] };
        delete rowDrafts.quantity;
        if (Object.keys(rowDrafts).length === 0) delete next[itemId];
        else next[itemId] = rowDrafts;
      }
      return next;
    });
  };

  const handleScanBarcodeToInvoice = (scannedBarcode: string) => {
    const clean = scannedBarcode.trim();
    if (!clean) return;

    // Search inventory by barcode or code
    const good = inventory.find(i => {
      const b = (i.barcode || '').trim().toLowerCase();
      const c = (i.code || '').trim().toLowerCase();
      const q = clean.toLowerCase();
      return b === q || c === q;
    });

    if (good) {
      if (!showInvoiceCameraScanner) playScanBeep();
      const defaultUnitPrice = isPurchaseContext
        ? good.buyPrice
        : getInventorySalesPrice(good, clients.find(client => client.id === clientId));
      setItems(prevItems => {
        const existingIndex = prevItems.findIndex(it => it.itemId === good.id || (it.description && it.description === good.name));

        if (existingIndex >= 0) {
          const updated = [...prevItems];
          const currentQty = Number(updated[existingIndex].quantity) || 0;
          const newQty = currentQty + 1;
          const unitPrice = Number(updated[existingIndex].unitPrice) || defaultUnitPrice;
          const disc = Number(updated[existingIndex].discount) || 0;
          const tax = applyTax ? (Number(updated[existingIndex].taxRate) || (settings.defaultTaxRate || 10)) : 0;
          const base = Math.max(0, (newQty * unitPrice) - disc);
          const total = base + (base * (tax / 100));

          updated[existingIndex] = {
            ...updated[existingIndex],
            quantity: newQty,
            unitPrice,
            taxRate: tax,
            total
          };

          setInvoiceBarcodeFeedback({
            type: 'success',
            text: `تعداد کالای «${good.name}» در فاکتور به ${toPersianDigits(newQty)} افزایش یافت.`
          });
          return updated;
        } else {
          // If the only row is empty, replace it
          const isOnlyFirstEmpty = prevItems.length === 1 && !prevItems[0].description && (prevItems[0].unitPrice === 0 || !prevItems[0].unitPrice);
          const price = defaultUnitPrice;
          const tax = applyTax ? (settings.defaultTaxRate || 10) : 0;
          const base = (1 * price);
          const total = base + (base * (tax / 100));

          const newItem: InvoiceItem = {
            id: `${Date.now()}-${Math.random().toString(36).substring(2, 5)}`,
            itemId: good.id,
            description: good.name,
            quantity: 1,
            unitPrice: price,
            discount: 0,
            taxRate: tax,
            total,
            metadata: {
              buyPrice: good.buyPrice
            }
          };

          setInvoiceBarcodeFeedback({
            type: 'success',
            text: `کالای «${good.name}» به اقلام فاکتور اضافه گردید.`
          });

          if (isOnlyFirstEmpty) {
            return [newItem];
          } else {
            return [...prevItems, newItem];
          }
        }
      });
    } else {
      playErrorBeep();
      setInvoiceBarcodeFeedback({
        type: 'error',
        text: `بارکد «${clean}» در انبار کالا یافت نشد. می‌توانید ردیف را به صورت دستی ثبت کنید.`
      });
    }

    setTimeout(() => setInvoiceBarcodeFeedback(null), 3500);
    setBarcodeInputValue('');
  };

  // Hardware barcode scanner listener while modal is open
  useEffect(() => {
    if (!showModal) return;

    let buffer = '';
    let lastKeyTime = Date.now();

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target?.id === 'invoice-barcode-scan-input') return;
      if (target && target.tagName === 'INPUT' && target.id !== 'invoice-barcode-scan-input') {
        return;
      }

      const now = Date.now();
      const interval = now - lastKeyTime;
      lastKeyTime = now;

      if (e.key === 'Enter') {
        if (buffer.length >= 3) {
          e.preventDefault();
          const captured = buffer.trim();
          buffer = '';
          handleScanBarcodeToInvoice(captured);
        } else {
          buffer = '';
        }
        return;
      }

      if (interval > 150 && buffer.length > 0) {
        buffer = '';
      }

      if (e.key.length === 1) {
        buffer += e.key;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [showModal, inventory, isPurchaseContext, settings]);

  const handleConvertProformaToFinal = async (proforma: Invoice) => {
    // گیت امنیتی کامپوننت فاکتور: اعتبارسنجی حضور و صحت فرمت field client_id قبل از تبدیل و ثبت قطعی
    const clientValidation = validateInvoiceClientId(proforma.clientId || proforma.client_id, clients, {
      tenantId: activeTenant?.id
    });
    if (!clientValidation.isValid || !clientValidation.clientId) {
      showFeedback(`تبدیل پیش‌فاکتور به سند قطعی امکان‌پذیر نیست: ${clientValidation.errorFa || 'ثبت سند بدون مخاطب مجاز نیست.'}`, true);
      return;
    }

    const isPurchaseProforma = proforma.type === 'proforma_purchase';
    const targetType: InvoiceType = isPurchaseProforma ? 'purchase' : 'sale';
    const targetTitle = isPurchaseProforma ? 'فاکتور قطعی خرید' : 'فاکتور قطعی فروش';

    await updateInvoice(proforma.id, {
      type: targetType,
      clientId: clientValidation.clientId,
      client_id: clientValidation.clientId,
      status: proforma.amountPaid >= proforma.grandTotal ? 'paid' : 'pending',
      notes: `${proforma.notes || ''} [تبدیل‌شده از پیش‌فاکتور شماره ${proforma.invoiceNumber}]`
    });

    showFeedback(`پیش‌فاکتور شماره #${proforma.invoiceNumber} با موفقیت به «${targetTitle}» تبدیل شد.`, false);
  };

  const persistInvoiceSubmission = async (payload: {
    cleanClientId: string;
    selectedClient: Client;
    validItems: InvoiceItem[];
    subtotal: number;
    totalDiscount: number;
    totalTax: number;
    grandTotal: number;
    paid: number;
    remainingAmount: number;
    prevBalance: number;
    computedTotalDebt: number;
    currentDesignConfig: InvoiceDesignConfig;
  }) => {
    const {
      cleanClientId,
      selectedClient,
      validItems,
      subtotal,
      totalDiscount,
      totalTax,
      grandTotal,
      paid,
      remainingAmount,
      prevBalance,
      computedTotalDebt,
      currentDesignConfig
    } = payload;

    let invoicePersisted = false;
    const persistDefaultSellPrices = async () => {
      const updates = new Map<string, number>();
      validItems.forEach((line, index) => {
        if (!line.itemId) return;
        const inventoryItem = inventory.find(item => item.id === line.itemId);
        if (!inventoryItem || inventoryItem.sellPrice > 0) return;
        const rowKey = line.id || String(index);

        if (invoiceType === 'purchase') {
          const draft = defaultSellPriceDrafts[rowKey];
          const price = draft === undefined ? null : parseInventoryNumberInput(draft);
          if (price !== null && price > 0 && !updates.has(inventoryItem.id)) {
            updates.set(inventoryItem.id, price);
          }
          return;
        }

        const shouldPersist = persistSellPriceChoices[rowKey] ?? inventoryItem.sellPrice <= 0;
        const price = Number(line.unitPrice) || 0;
        if ((invoiceType === 'sale' || invoiceType === 'service') &&
          shouldPersist && price > 0 && !updates.has(inventoryItem.id)) {
          updates.set(inventoryItem.id, price);
        }
      });
      for (const [itemId, sellPrice] of updates) {
        await updateInventoryItem(itemId, { sellPrice });
      }
    };

    try {
      if (editingInvoice) {
        // Update existing invoice atomically
        await updateInvoice(editingInvoice.id, {
          invoiceNumber,
          clientId: cleanClientId,
          client_id: cleanClientId,
          clientName: selectedClient.name,
          type: invoiceType,
          status: isProformaType ? 'pending' : (paid >= grandTotal ? 'paid' : 'pending'),
          template,
          date,
          dueDate,
          items: validItems,
          subtotal,
          totalDiscount,
          totalTax,
          grandTotal,
          amountPaid: paid,
          remainingAmount,
          previousBalance: prevBalance,
          totalDebt: computedTotalDebt,
          notes,
          terms,
          projectId: projectId || undefined,
          paymentMethod: settlementMethod,
          bankAccountId: settlementMethod === 'bank' ? selectedBankAccountId || undefined : undefined,
          designConfig: currentDesignConfig
        });
        invoicePersisted = true;
        await persistDefaultSellPrices();
        showFeedback(
          isProformaType
            ? `پیش‌فاکتور #${toPersianDigits(invoiceNumber)} با موفقیت به‌روزرسانی و ذخیره گردید.`
            : `سند #${toPersianDigits(invoiceNumber)} با موفقیت در دفتر کل و وضعیت اشخاص به‌روزرسانی شد.`,
          false
        );
      } else {
        // Create new invoice atomically with rollback protection
        await addInvoice({
          invoiceNumber,
          clientId: cleanClientId,
          client_id: cleanClientId,
          clientName: selectedClient.name,
          type: invoiceType,
          status: isProformaType ? 'pending' : (paid >= grandTotal ? 'paid' : 'pending'),
          template,
          date,
          dueDate,
          items: validItems,
          subtotal,
          totalDiscount,
          totalTax,
          grandTotal,
          amountPaid: paid,
          remainingAmount,
          previousBalance: prevBalance,
          totalDebt: computedTotalDebt,
          notes,
          terms,
          projectId: projectId || undefined,
          paymentMethod: settlementMethod,
          bankAccountId: settlementMethod === 'bank' ? selectedBankAccountId || undefined : undefined,
          designConfig: currentDesignConfig
        });
        invoicePersisted = true;
        await persistDefaultSellPrices();

        // پاک‌سازی خودکار پیش‌نویس موقت فاکتور پس از ثبت نهایی موفقیت‌آمیز
        try {
          localStorage.removeItem(draftStorageKey);
          setHasDraft(false);
          setDraftSavedTime(null);
          setDraftData(null);
          setLastAutoSaveTime(null);
        } catch (e) {
          console.error('[DraftEngine] Error clearing draft on successful submit:', e);
        }

        showFeedback(
          isProformaType
            ? `پیش‌فاکتور #${toPersianDigits(invoiceNumber)} با موفقیت به عنوان سند برآورد قیمت ذخیره گردید.`
            : `سند #${toPersianDigits(invoiceNumber)} با موفقیت به صورت اتمیک ثبت و به دفتر کل الصاق شد.`,
          false
        );
      }

      await closeInvoiceModal();
    } catch (err: any) {
      showFeedback(
        invoicePersisted
          ? `سند ثبت شد، اما ذخیره قیمت فروش پیش‌فرض انبار ناموفق بود: ${err.message || 'خطای سیستمی'}`
          : err.message || 'خطا در ثبت سند. هیچ تغییری ذخیره نشد.',
        true
      );
      if (invoicePersisted) await closeInvoiceModal();
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLockRef.current) return;
    submitLockRef.current = true;
    setIsSubmittingInvoice(true);
    let deferLockRelease = false;

    try {
    const hasUnlabeledItem = items.some(item =>
      !item.description.trim() &&
      (
        (Number(item.unitPrice) || 0) > 0 ||
        (Number(item.discount) || 0) > 0 ||
        Boolean(item.itemId) ||
        Boolean(item.metadata && Object.keys(item.metadata).length > 0)
      )
    );
    if (hasUnlabeledItem) {
      showFeedback('برای هر قلم واردشده، شرح کالا یا خدمات را تکمیل کنید.', true);
      return;
    }

    const completedItems = items.filter(item => item.description.trim());
    if (completedItems.length === 0) {
      showFeedback('فاکتور باید حداقل یک قلم کالا یا خدمات داشته باشد.', true);
      return;
    }
    if (isSaleOrServiceContext) {
      const requiredQuantities = new Map<string, number>();
      completedItems.forEach(item => {
        if (!item.itemId || getSelectedInventoryItem(item)?.type !== 'good') return;
        requiredQuantities.set(item.itemId, (requiredQuantities.get(item.itemId) || 0) + (Number(item.quantity) || 0));
      });
      const insufficientItem = [...requiredQuantities.entries()].find(([itemId, quantity]) => {
        const stock = Number(inventory.find(item => item.id === itemId)?.stock) || 0;
        return stock <= 0 || quantity > stock;
      });
      if (insufficientItem) {
        const item = inventory.find(candidate => candidate.id === insufficientItem[0]);
        showFeedback(
          Number(item?.stock) <= 0
            ? 'موجودی این کالا صفر است؛ ابتدا فاکتور خرید یا موجودی اول دوره ثبت کنید یا نوع را خدمت انتخاب کنید.'
            : `موجودی کالای «${item?.name || 'انتخاب‌شده'}» برای تعداد واردشده کافی نیست.`,
          true
        );
        return;
      }
    }
    const remainingDiscountCapacity = completedItems.reduce(
      (total, item) => total + Math.max(0, item.quantity * item.unitPrice - (item.discount || 0)),
      0
    );
    if (
      !Number.isFinite(invoiceWideDiscount) ||
      invoiceWideDiscount < 0 ||
      invoiceWideDiscount > remainingDiscountCapacity
    ) {
      showFeedback('تخفیف کل فاکتور باید عددی نامنفی و حداکثر برابر با مبلغ باقی‌مانده اقلام باشد.', true);
      return;
    }

    let cleanClientId = '';
    let selectedClient: Client | undefined = undefined;

    if (isProformaType) {
      // برای پیش‌فاکتور (سند خنثی برآورد قیمت): عدم وابستگی به قوانین سخت‌گیرانه دفتر کل
      if (clientId && String(clientId).trim() !== '') {
        const clientValidation = validateInvoiceClientId(clientId, clients, {
          tenantId: activeTenant?.id,
          isProforma: true
        });
        if (clientValidation.isValid && clientValidation.clientId) {
          cleanClientId = clientValidation.clientId;
          selectedClient = clientValidation.client || clients.find(c => c.id === cleanClientId);
        } else {
          cleanClientId = String(clientId).trim();
          selectedClient = clients.find(c => c.id === cleanClientId);
        }
      }
      if (!cleanClientId) {
        cleanClientId = 'client-inquiry-neutral';
      }
      if (!selectedClient) {
        selectedClient = {
          id: cleanClientId,
          name: editingInvoice?.clientName || 'مشتری متقاضی (استعلام پیش‌فاکتور)',
          balance: 0,
          type: 'individual'
        };
      }
    } else {
      // گیت امنیتی کامپوننت فاکتورهای رسمی و قطعی: اعتبارسنجی حضور، صحت فرمت و سلامت مخاطب
      const clientValidation = validateInvoiceClientId(clientId, clients, {
        tenantId: activeTenant?.id
      });
      if (!clientValidation.isValid || !clientValidation.clientId || !clientValidation.client) {
        showFeedback(clientValidation.errorFa || 'ثبت سند بدون مخاطب مجاز نیست.', true);
        return;
      }
      cleanClientId = clientValidation.clientId;
      selectedClient = clientValidation.client;
    }

    const currentDesignConfig: InvoiceDesignConfig = {
      ...(editingInvoice?.designConfig || settings.defaultInvoiceDesign),
      showTaxColumn: applyTax,
      showDiscountColumn: true,
      showPreviousBalance: editingInvoice?.designConfig?.showPreviousBalance ?? settings.defaultInvoiceDesign?.showPreviousBalance ?? true
    };

    // محاسبه تراز قبلی و جمع کل بدهی جهت ثبت شفاف در فاکتور
    const currentClientBalance = selectedClient
      ? getClientAccountBalance(accountingEntries, selectedClient.id, selectedClient.balance || 0, selectedClient.name)
      : 0;
    const prevBalance = customPreviousBalance !== null
      ? customPreviousBalance
      : (editingInvoice
          ? (editingInvoice.previousBalance ?? (currentClientBalance - getInvoiceBalanceDelta(editingInvoice.type, editingInvoice.remainingAmount)))
          : currentClientBalance);

    // اعتبارسنجی و پالایش اقلام بر اساس اسکیمای JSONB
    const itemsValidation = HabinoJsonbSchemaValidator.validateInvoiceItems(
      applyInvoiceWideDiscount(completedItems, invoiceWideDiscount)
    );
    if (!itemsValidation.isValid) {
      showFeedback(`خطای اسکیمای اقلام فاکتور: ${itemsValidation.errors.join(' | ')}`, true);
      return;
    }
    const validItems = itemsValidation.sanitizedItems.map(item => {
      const normalizedItem = {
        ...item,
        taxRate: applyTax ? item.taxRate : 0
      };
      return {
        ...normalizedItem,
        total: calculateItemTotal(normalizedItem, applyTax)
      };
    });
    const subtotal = calculateSubtotal(validItems);
    const totalDiscount = calculateTotalDiscount(validItems);
    const totalTax = applyTax ? calculateTotalTax(validItems) : 0;
    const grandTotal = (subtotal - totalDiscount) + totalTax;
    const paid = isProformaType ? 0 : (Number(amountPaid) || 0);
    const remainingAmount = isProformaType ? grandTotal : Math.max(0, grandTotal - paid);
    const balanceDelta = getInvoiceBalanceDelta(invoiceType, remainingAmount);
    const computedTotalDebt = prevBalance + balanceDelta;

    const submissionPayload = {
      cleanClientId,
      selectedClient,
      validItems,
      subtotal,
      totalDiscount,
      totalTax,
      grandTotal,
      paid,
      remainingAmount,
      prevBalance,
      computedTotalDebt,
      currentDesignConfig
    };

    // بررسی سقف اعتبار طرف‌حساب در فاکتورهای فروش و خدمات (پیش‌فاکتور شامل این بررسی نمی‌شود)
    if (!isProformaType && selectedClient && (invoiceType === 'sale' || invoiceType === 'service') && remainingAmount > 0) {
      const creditCheck = HabinoAccountingKernel.validateCreditLimit(selectedClient, remainingAmount);
      if (creditCheck.isBlocked) {
        showFeedback(creditCheck.messageFa, true);
        return;
      } else if (creditCheck.isExceeded) {
        deferLockRelease = true;
        setConfirmDialogState({
          title: 'هشدار سقف اعتبار طرف‌حساب',
          message: `${creditCheck.messageFa}\n\nآیا با تایید مدیر مالی مایل به ثبت نهایی این سند هستید؟`,
          tone: 'warning',
          confirmText: 'تایید و ثبت نهایی',
          onConfirm: async () => {
            setConfirmDialogState(null);
            try {
              await persistInvoiceSubmission(submissionPayload);
            } finally {
              releaseInvoiceSubmitLock();
            }
          },
          onCancel: releaseInvoiceSubmitLock
        });
        return;
      }
    }

    await persistInvoiceSubmission(submissionPayload);
    } finally {
      if (!deferLockRelease) releaseInvoiceSubmitLock();
    }
  };

  const handleConfirmDelete = async () => {
    if (!invoiceToDelete) return;
    const isProforma = invoiceToDelete.type === 'proforma' || invoiceToDelete.type === 'proforma_sale' || invoiceToDelete.type === 'proforma_purchase';
    if (!isProforma) {
      showFeedback('طبق قوانین و استانداردهای حسابداری و مالیاتی، حذف فاکتورهای رسمی و قطعی ثبت‌شده در دفاتر مجاز نمی‌باشد. جهت اصلاح یا ابطال، از صدور فاکتور برگشت از فروش/خرید یا سند اصلاحی استفاده فرمایید.', true, 8000);
      setInvoiceToDelete(null);
      return;
    }
    setIsDeleting(true);
    try {
      const docNum = invoiceToDelete.invoiceNumber;
      await deleteInvoice(invoiceToDelete.id);
      setActionFeedback({
        text: `سند شماره #${toPersianDigits(docNum)} با موفقیت حذف شد و تمام آثار مالی آن (مانده طرف‌حساب، موجودی انبار و دفتر کل) اصلاح گردید.`,
        isError: false
      });
      setInvoiceToDelete(null);
      if (editingInvoice && editingInvoice.id === invoiceToDelete.id) {
        setShowModal(false);
        setIsInvoiceModalMaximized(false);
        setEditingInvoice(null);
      }
      if (previewInvoice && previewInvoice.id === invoiceToDelete.id) {
        setPreviewInvoice(null);
      }
      setTimeout(() => setActionFeedback(null), 5000);
    } catch (err: any) {
      console.error('Error deleting invoice:', err);
      setActionFeedback({
        text: err?.message || 'حذف سند ناموفق بود. هیچ تغییری اعمال نشد.',
        isError: true
      });
      setTimeout(() => setActionFeedback(null), 6000);
    } finally {
      setIsDeleting(false);
    }
  };

  const handlePrintDirect = (inv: Invoice) => {
    setPreviewInvoice(inv);
    document.body.classList.add('habino-print-active');
    document.body.classList.add('is-printing-invoice');
    setTimeout(() => {
      window.print();
      setTimeout(() => {
        document.body.classList.remove('is-printing-invoice');
        document.body.classList.remove('habino-print-active');
      }, 1200);
    }, 350);
  };

  const handlePcPosSettlement = async (receipt: PosPaymentReceipt) => {
    if (!pcPosInvoice) return;
    try {
      const inv = pcPosInvoice;
      const paymentAmount = receipt.amount;
      const currentPaid = inv.amountPaid || 0;
      const grandTotal = inv.grandTotal || 0;
      const newPaid = currentPaid + paymentAmount;
      const isFull = newPaid >= grandTotal;

      const targetBank = bankAccounts[0];
      const targetBankName = targetBank?.bankName || 'کارتخوان بانکی';

      // 1. ثبت تراکنش دریافت در حساب بانکی
      await addTransaction({
        date: new Date().toLocaleDateString('fa-IR'),
        amount: paymentAmount,
        type: 'income',
        category: 'فروش و خدمات',
        description: `تسویه با کارتخوان PC-POS (پایانه: ${receipt.terminalId} • پیگیری: ${receipt.traceNumber} • کارت: ${receipt.maskedPan}) برای فاکتور شماره #${inv.invoiceNumber}`,
        toAccount: targetBankName,
        clientId: inv.clientId,
        clientName: inv.clientName || 'مشتری',
        relatedInvoiceId: inv.id
      });

      // 2. بروزرسانی وضعیت فاکتور
      await updateInvoice(inv.id, {
        amountPaid: newPaid,
        remainingAmount: Math.max(0, grandTotal - newPaid),
        status: isFull ? 'paid' : 'pending'
      });

      // 3. تعدیل مانده طرف‌حساب
      const client = clients.find(c => c.id === inv.clientId);
      if (client) {
        await updateClient(client.id, {
          balance: (client.balance || 0) - paymentAmount
        });
      }

      setPcPosInvoice(null);
      setActionFeedback({
        text: `تسویه موفق با کارتخوان PC-POS انجام شد. سند دریافت بانکی به مبلغ ${formatCurrency(paymentAmount, settings.currency)} و شماره پیگیری ${toPersianDigits(receipt.traceNumber)} با موفقیت ثبت گردید.`,
        isError: false
      });
      setTimeout(() => setActionFeedback(null), 6000);
    } catch (err: any) {
      console.error('Error settling invoice with PC-POS:', err);
      setActionFeedback({
        text: 'خطا در ثبت سند تسویه پوز در سیستم حسابداری',
        isError: true
      });
      setTimeout(() => setActionFeedback(null), 6000);
    }
  };

  // ویزارد ۱-کلیکه صدور فاکتور برگشت (ابطال قانونی طبق استاندارد حسابداری)
  const handleOpenReturnWizard = (inv: Invoice) => {
    if (inv.type === 'sale_return' || inv.type === 'purchase_return') {
      showFeedback('این سند خود یک فاکتور مرجوعی است و امکان صدور برگشت مجدد برای آن وجود ندارد.', true);
      return;
    }
    if (inv.type === 'proforma' || inv.type === 'proforma_sale' || inv.type === 'proforma_purchase') {
      setConfirmDialogState({
        title: 'لغو پیش‌فاکتور استعلامی',
        message: 'این سند یک پیش‌فاکتور استعلامی است. آیا مایلید وضعیت آن را به «لغوشده (Cancelled)» تغییر دهید؟',
        tone: 'warning',
        confirmText: 'بله، لغو شود',
        onConfirm: async () => {
          setConfirmDialogState(null);
          await updateInvoice(inv.id, { status: 'cancelled' });
          habinoErrorLogger.logCustom(
            'info',
            `لغو پیش‌فاکتور استعلامی شماره #${inv.invoiceNumber} (مشتری: ${inv.clientName || 'نامشخص'})`,
            'AuditTrail:ProformaCancelled',
            { invoiceId: inv.id, invoiceNumber: inv.invoiceNumber }
          );
          showFeedback(`پیش‌فاکتور شماره #${toPersianDigits(inv.invoiceNumber)} با موفقیت لغو و بایگانی گردید.`, false, 4000);
        }
      });
      return;
    }
    try {
      const availableItems = getReturnableItems(inv, invoices);
      if (!availableItems.some(row => row.availableQuantity > 0)) {
        showFeedback('تمام مقدار این فاکتور قبلاً برگشت شده است.', true);
        return;
      }
      setReturnQuantities(Object.fromEntries(
        availableItems.map(row => [row.item.id, row.availableQuantity])
      ));
      setReturnQuantityDrafts({});
    } catch (error: any) {
      showFeedback(error?.message || 'محاسبه مقدار قابل برگشت فاکتور ناموفق بود.', true);
      return;
    }
    setReturnWizardInvoice(inv);
    setReturnSettlementMethod('account');
    setReturnReason('انصراف مشتری و مرجوعی اقلام انتخاب‌شده');
    setCustomReturnNote('');
  };

  const handleConfirmReturnInvoice = async () => {
    if (!returnWizardInvoice) return;
    setIsProcessingReturn(true);
    let returnSourceLockAcquired = false;
    try {
      const src = returnWizardInvoice;
      const lockResult = await HabinoDistributedLockManager.acquireLock({
        tenantId: src.tenantId || activeTenant?.id || 'tenant-main',
        resourceType: 'invoice',
        resourceId: src.id,
        userId: activeTenant?.id || 'current-user',
        userName: settings.name || 'مدیر مالی'
      });
      if (!lockResult.acquired) {
        throw new Error(lockResult.messageFa || 'فاکتور مرجع هم‌زمان در حال پردازش است.');
      }
      returnSourceLockAcquired = true;

      const targetType = getReturnInvoiceType(src.type);
      const targetTypeName = (targetType === 'purchase_return') ? 'فاکتور برگشت از خرید' : 'فاکتور برگشت از فروش';
      const currentAvailability = getReturnableItems(src, invoices);
      for (const row of currentAvailability) {
        const requested = Number(returnQuantities[row.item.id]) || 0;
        if (requested < 0 || requested > row.availableQuantity) {
          throw new Error(`مقدار قابل برگشت «${row.item.description}» حداکثر ${row.availableQuantity} است.`);
        }
      }
      const returnItems = buildReturnInvoiceItems(src, returnQuantities);
      if (returnItems.length === 0) {
        throw new Error('برای صدور فاکتور برگشت، مقدار حداقل یک قلم را وارد کنید.');
      }
      const totals = getReturnTotals(returnItems);
      const returnSequence = invoices.filter(invoice =>
        (invoice.type === 'sale_return' || invoice.type === 'purchase_return') &&
        (
          invoice.metadata?.originalInvoiceId === src.id ||
          invoice.invoiceNumber === `RET-${src.invoiceNumber}` ||
          invoice.invoiceNumber.startsWith(`RET-${src.invoiceNumber}-`)
        )
      ).length + 1;
      const returnInvNumber = returnSequence === 1
        ? `RET-${src.invoiceNumber}`
        : `RET-${src.invoiceNumber}-${returnSequence}`;
      const reasonText = customReturnNote.trim() ? `${returnReason} - ${customReturnNote.trim()}` : returnReason;
      const isCashSettlement = returnSettlementMethod === 'cash';

      const newReturnDoc = await addInvoice({
        invoiceNumber: returnInvNumber,
        clientId: src.clientId || (src as any).client_id,
        client_id: src.clientId || (src as any).client_id,
        clientName: src.clientName,
        type: targetType,
        status: 'paid', // سند برگشت به عنوان تسویه شده در دفاتر
        template: src.template,
        date: new Date().toLocaleDateString('fa-IR'),
        dueDate: src.dueDate || '',
        items: returnItems,
        subtotal: totals.subtotal,
        totalDiscount: totals.totalDiscount,
        totalTax: totals.totalTax,
        grandTotal: totals.grandTotal,
        amountPaid: isCashSettlement ? totals.grandTotal : 0,
        remainingAmount: 0,
        notes: `[سند برگشت از فاکتور قطعی شماره #${src.invoiceNumber} | علت: ${reasonText}]`,
        terms: src.terms || '',
        projectId: src.projectId,
        metadata: {
          isReturnDocument: true,
          originalInvoiceId: src.id,
          originalInvoiceNumber: src.invoiceNumber,
          returnSettlementMethod,
          reversalReason: reasonText,
          reversalTimestamp: new Date().toISOString()
        }
      });

      // ثبت لاگ حسابرسی رسمی (Audit Trail)
      habinoErrorLogger.logCustom(
        'info',
        `صدور رسمی ${targetTypeName} شماره #${returnInvNumber} در عطف به سند #${src.invoiceNumber}`,
        'AuditTrail:InvoiceReversal',
        {
          originalInvoiceId: src.id,
          returnInvoiceId: newReturnDoc?.id,
          timestamp: new Date().toISOString()
        }
      );

      setReturnWizardInvoice(null);
      setReturnQuantities({});
      setReturnQuantityDrafts({});
      setActionFeedback({
        text: `${targetTypeName} شماره #${toPersianDigits(returnInvNumber)} به مبلغ ${formatCurrency(totals.grandTotal, settings.currency)} با موفقیت صادر شد.`,
        isError: false
      });
      setTimeout(() => setActionFeedback(null), 6000);
    } catch (err: any) {
      console.error('Error generating return invoice:', err);
      showFeedback(`خطا در صدور سند برگشت: ${err?.message || 'عملیات با شکست مواجه شد.'}`, true);
    } finally {
      if (returnSourceLockAcquired && returnWizardInvoice) {
        await HabinoDistributedLockManager.releaseLock(
          returnWizardInvoice.tenantId || activeTenant?.id || 'tenant-main',
          'invoice',
          returnWizardInvoice.id
        );
      }
      setIsProcessingReturn(false);
    }
  };

  const invoiceWideDiscountCapacity = items.reduce(
    (total, item) => total + Math.max(0, item.quantity * item.unitPrice - (item.discount || 0)),
    0
  );
  const invoiceItemsForTotals = applyInvoiceWideDiscount(
    items,
    invoiceWideDiscount <= invoiceWideDiscountCapacity ? invoiceWideDiscount : 0
  );
  const draftSubtotal = calculateSubtotal(invoiceItemsForTotals);
  const draftTotalDiscount = calculateTotalDiscount(invoiceItemsForTotals);
  const draftTotalTax = applyTax ? calculateTotalTax(invoiceItemsForTotals) : 0;
  const draftGrandTotal = draftSubtotal - draftTotalDiscount + draftTotalTax;
  const hasDraftVat = draftTotalTax > 0;
  const isDraftProforma = invoiceType === 'proforma_sale' || invoiceType === 'proforma_purchase' || invoiceType === 'proforma';

  return (
    <div className="space-y-6" id="invoices-module">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-xl font-bold text-slate-800" id="invoices-title">
              مدیریت صورت حساب و صدور فاکتور
            </h2>
            {needsCloudLogin && (
              <button
                type="button"
                onClick={requestSupabaseLogin}
                aria-label="نیازمند ورود مجدد برای همگام‌سازی ابری"
                title="نیازمند ورود مجدد برای همگام‌سازی ابری"
                className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] font-medium text-amber-800"
              >
                <Cloud className="h-3 w-3" />
                <span>نیازمند ورود مجدد برای همگام‌سازی ابری</span>
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => exportInvoicesListToCsv(filteredInvoices, settings)}
            aria-label="خروجی اکسل فاکتورها"
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-emerald-700 transition-colors hover:bg-slate-50"
            title="خروجی فایل اکسل / CSV لیست اسناد و فاکتورها"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
          </button>

          <button
            type="button"
            onClick={() => {
              setCustomizingInvoice(null);
              setShowSettingsModal(true);
            }}
            aria-label="تنظیم قالب فاکتور"
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 transition-colors hover:bg-slate-50"
            title="تنظیم قالب پیش‌فرض، رنگ‌های سازمانی، فونت و اجزای چاپی"
          >
            <Sliders className="w-4 h-4 text-blue-600" />
          </button>

          {/* New Invoice Button */}
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold transition-colors shadow-xs cursor-pointer shrink-0 whitespace-nowrap"
            id="create-invoice-btn"
          >
            <Plus className="w-3.5 h-3.5" />
            صدور سند / فاکتور جدید
          </button>
        </div>
      </div>

      {/* Sync Status Banner */}
      {syncStatusMsg && (
        <div className={`p-3 rounded-xl border flex items-center justify-between text-xs transition-all ${
          syncStatusMsg.isError 
            ? 'bg-rose-50 border-rose-200 text-rose-700' 
            : 'bg-emerald-50 border-emerald-200 text-emerald-800'
        }`}>
          <div className="flex items-center gap-2">
            {syncStatusMsg.isError ? (
              <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
            ) : (
              <Check className="w-4 h-4 shrink-0 text-emerald-600" />
            )}
            <span>{syncStatusMsg.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setSyncStatusMsg(null)}
            className="text-slate-400 hover:text-slate-600 font-bold px-2 py-0.5"
          >
            ✕
          </button>
        </div>
      )}

      {/* Action Notification Banner */}
      {actionFeedback && (
        <div className={`p-3.5 rounded-xl border flex items-center justify-between text-xs transition-all ${
          actionFeedback.isError 
            ? 'bg-rose-50 border-rose-200 text-rose-800' 
            : 'bg-emerald-50 border-emerald-200 text-emerald-800'
        }`}>
          <div className="flex items-center gap-2">
            {actionFeedback.isError ? (
              <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
            ) : (
              <CheckCircle className="w-4 h-4 shrink-0 text-emerald-600" />
            )}
            <span className="font-medium">{actionFeedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionFeedback(null)}
            className="text-slate-400 hover:text-slate-600 font-bold px-2 py-0.5"
          >
            ✕
          </button>
        </div>
      )}

      {/* Draft Notification Banner */}
      {hasDraft && draftSavedTime && !showModal && (
        <div className="p-4 rounded-2xl bg-gradient-to-r from-amber-50/90 via-orange-50/70 to-blue-50/80 border border-amber-200/90 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs animate-in fade-in">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-amber-500 text-white shadow-xs shrink-0">
              <FileClock className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-bold text-xs text-amber-950">فاکتور نیمه‌کاره در حافظه محلی ذخیره شده است</span>
                <span className="text-[10px] px-2 py-0.5 rounded-md bg-white border border-amber-200 text-amber-800 font-mono">
                  ساعت ذخیره: {draftSavedTime}
                </span>
              </div>
              <p className="text-[11px] text-amber-900/80 mt-0.5">
                اطلاعات اقلام و طرف‌حساب فاکتور قبلی شما برای جلوگیری از حذف هنگام رفرش مرورگر در حافظه محلی حفظ گردیده است.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => restoreDraft()}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold transition-all shadow-xs cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>ادامه تکمیل و صدور فاکتور</span>
            </button>
            <button
              type="button"
              onClick={() => discardDraft(true)}
              className="px-3 py-2 bg-white hover:bg-rose-50 text-slate-600 hover:text-rose-600 border border-slate-200 rounded-xl text-xs font-bold transition-colors cursor-pointer"
            >
              حذف پیش‌نویس
            </button>
          </div>
        </div>
      )}

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">مجموع فروش و درآمد</span>
            <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <ArrowUpRight className="w-4 h-4" />
            </div>
          </div>
          <p className="text-lg font-bold text-slate-900 mt-2">{formatCurrency(stats.totalSales, settings.currency)}</p>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">مجموع فاکتورهای خرید</span>
            <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
              <ArrowDownLeft className="w-4 h-4" />
            </div>
          </div>
          <p className="text-lg font-bold text-slate-900 mt-2">{formatCurrency(stats.totalPurchases, settings.currency)}</p>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">پیش‌فاکتورهای باز</span>
            <div className="w-8 h-8 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
              <Clock className="w-4 h-4" />
            </div>
          </div>
          <p className="text-lg font-bold text-slate-900 mt-2">{stats.activeProformas} سند</p>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">مرجوعی‌ها و استرداد</span>
            <div className="w-8 h-8 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center">
              <ArrowDownLeft className="w-4 h-4" />
            </div>
          </div>
          <p className="text-lg font-bold text-slate-900 mt-2">{formatCurrency(stats.totalReturns, settings.currency)}</p>
        </div>
      </div>

      {/* Filter Tabs & Search */}
      <div className="flex flex-col gap-3 bg-white p-3 rounded-2xl border border-slate-200 shadow-2xs">
        <div className="relative order-first w-full">
          <input
            type="text"
            placeholder="جستجوی سریع شماره فاکتور، طرف‌حساب، یا نام کالا و خدمات..."
            aria-label="جستجو در فاکتورها"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            className="w-full pl-3 pr-8 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white focus:outline-hidden focus:ring-1 focus:ring-blue-500"
          />
          <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-2.5" />
        </div>
        <div data-invoice-type-filters="true" className="order-last flex flex-wrap items-center gap-1.5">
          <button
            onClick={() => setActiveTypeTab('all')}
            aria-pressed={activeTypeTab === 'all'}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
              activeTypeTab === 'all'
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            همه اسناد ({invoices.length})
          </button>
          <button
            onClick={() => setActiveTypeTab('sale')}
            aria-pressed={activeTypeTab === 'sale'}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
              activeTypeTab === 'sale'
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            فروش و خدمات
          </button>
          <button
            onClick={() => setActiveTypeTab('purchase')}
            aria-pressed={activeTypeTab === 'purchase'}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
              activeTypeTab === 'purchase'
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            فاکتور خرید
          </button>
          <button
            onClick={() => setActiveTypeTab('proforma_sale')}
            aria-pressed={activeTypeTab === 'proforma_sale'}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
              activeTypeTab === 'proforma_sale'
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            پیش‌فاکتور فروش
          </button>
          <button
            onClick={() => setActiveTypeTab('proforma_purchase')}
            aria-pressed={activeTypeTab === 'proforma_purchase'}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
              activeTypeTab === 'proforma_purchase'
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            پیش‌فاکتور خرید
          </button>
          <button
            onClick={() => setActiveTypeTab('returns')}
            aria-pressed={activeTypeTab === 'returns'}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
              activeTypeTab === 'returns'
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            مرجوعی‌ها
          </button>
        </div>
      </div>

      {/* Invoice Table */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-right border-collapse">
            <thead>
              <tr className="bg-slate-50 text-slate-600 text-xs font-semibold border-b border-slate-200">
                <th className="p-4">شماره سند</th>
                <th className="p-4">نوع سند</th>
                <th className="p-4">طرف‌حساب (مشتری / تأمین‌کننده)</th>
                <th className="p-4">تاریخ صدور</th>
                <th className="p-4">مبلغ کل</th>
                <th className="p-4">وضعیت تسویه</th>
                <th className="p-4 text-center">عملیات سند</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filteredInvoices.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-slate-400 text-xs">
                    موردی با فیلترهای انتخابی یافت نشد.
                  </td>
                </tr>
              ) : (
                filteredInvoices.map(inv => {
                  const typeMeta = INVOICE_TYPE_METADATA[inv.type] || INVOICE_TYPE_METADATA.sale;
                  const isProformaItem = inv.type === 'proforma_sale' || inv.type === 'proforma_purchase' || inv.type === 'proforma';
                  const hasLinkedReturn = invoices.some(invoice =>
                    invoice.metadata?.originalInvoiceId === inv.id &&
                    (invoice.type === 'sale_return' || invoice.type === 'purchase_return') &&
                    invoice.status !== 'cancelled' &&
                    !invoice.is_deleted
                  );

                  return (
                    <tr key={inv.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="p-4 font-mono font-bold text-slate-900">
                        #{inv.invoiceNumber}
                        {hasLinkedReturn && (
                          <span className="block mt-1 text-[10px] font-sans font-semibold text-amber-700">
                            دارای سند برگشت مرتبط
                          </span>
                        )}
                      </td>
                      <td className="p-4">
                        <InvoiceTypeBadge
                          label={typeMeta.label}
                          textColor={typeMeta.textColor}
                        />
                      </td>
                      <td className="p-4 font-medium text-slate-800">
                        <div>{inv.clientName}</div>
                        <span className="text-[10px] text-slate-400">{typeMeta.partyLabel}</span>
                      </td>
                      <td className="p-4 text-slate-500 text-xs">
                        <div>{toPersianDigits(inv.date)}</div>
                        <div className="mt-1 text-[10px] text-slate-400">ساعت {formatDocumentTime(inv.created_at)}</div>
                      </td>
                      <td className="p-4 font-bold text-slate-900">
                        {formatCurrency(inv.grandTotal, settings.currency)}
                      </td>
                      <td className="p-4">
                        <div className="flex flex-col gap-1">
                          {isProformaItem ? (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-700 whitespace-nowrap">
                              <Clock className="w-3 h-3 shrink-0" />
                              پیش‌نویس استعلام
                            </span>
                          ) : (
                            <span className={`inline-flex items-center gap-1 text-xs font-semibold whitespace-nowrap ${
                              inv.status === 'paid' ? 'text-emerald-700' :
                              inv.status === 'pending' ? 'text-amber-700' :
                              'text-slate-600'
                            }`}>
                              {inv.status === 'paid' && <CheckCircle className="w-3 h-3 shrink-0" />}
                              {inv.status === 'pending' && <Clock className="w-3 h-3 shrink-0" />}
                              {inv.status === 'paid' ? 'تسویه کامل' : 'در انتظار پرداخت'}
                            </span>
                          )}

                          {(inv.isSigned || inv.signatureUrl) && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 w-fit whitespace-nowrap" title="امضای فیزیکی و تایید رسمی ثبت شده است">
                              <ShieldCheck className="w-3 h-3 shrink-0 text-emerald-600" />
                              امضاشده
                            </span>
                          )}

                          {/* نشانگر صریح وضعیت همگام‌سازی ابری و ذخیره محلی */}
                          {inv.is_deleted ? (
                            <span className="inline-flex items-center gap-1 text-[10px] text-rose-500">
                              <span>حذف شده (آرشیو)</span>
                            </span>
                          ) : isOnline ? (
                            <span className="inline-flex items-center gap-1 text-[10px] text-slate-400" title="اتصال ابری فعال و همگام‌سازی تضمین‌شده">
                              <Cloud className="w-2.5 h-2.5 text-blue-500" />
                              <span>ثبت ابری متصل</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[10px] text-amber-600" title="ذخیره محلی - در صف ارسال پس از اتصال به اینترنت">
                              <AlertCircle className="w-2.5 h-2.5 text-amber-500" />
                              <span>ذخیره محلی (آفلاین)</span>
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="p-4">
                        <div className="flex items-center justify-center gap-1">
                          {/* Quick Print Button */}
                          <button
                            onClick={() => handlePrintDirect(inv)}
                            className="p-1.5 text-slate-600 hover:text-emerald-700 hover:bg-emerald-50 rounded-lg transition-colors cursor-pointer"
                            title="چاپ مستقیم فاکتور (A4 Print)"
                          >
                            <Printer className="w-4 h-4 text-emerald-600" />
                          </button>

                          {/* Preview Button */}
                          <button
                            onClick={() => setPreviewInvoice(inv)}
                            className="p-1.5 text-slate-600 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors cursor-pointer"
                            title="مشاهده پیش‌نمایش چاپ"
                          >
                            <Eye className="w-4 h-4 text-blue-600" />
                          </button>

                          {/* Excel / CSV Export Button */}
                          <button
                            type="button"
                            onClick={() => exportSingleInvoiceToCsv(inv, settings, accountingEntries.filter(e => e.referenceId === inv.id))}
                            className="p-1.5 text-slate-600 hover:text-emerald-700 hover:bg-emerald-50 rounded-lg transition-colors cursor-pointer"
                            title="خروجی فایل اکسل / CSV این سند"
                          >
                            <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                          </button>

                          {/* Quick Physical Signature Button */}
                          <button
                            type="button"
                            onClick={() => setSigningInvoice(inv)}
                            disabled={!settings.ownerName?.trim()}
                            className={`p-1.5 rounded-lg transition-colors ${
                              !settings.ownerName?.trim() ? 'text-slate-400 cursor-not-allowed' : 'cursor-pointer'
                            } ${
                              inv.isSigned || inv.signatureUrl
                                ? 'text-emerald-700 hover:bg-emerald-50'
                                : 'text-indigo-600 hover:bg-indigo-50'
                            }`}
                            title={!settings.ownerName?.trim()
                              ? 'ابتدا نام صاحب کسب‌وکار را در پروفایل تنظیمات ثبت کنید'
                              : inv.isSigned ? 'امضاشده (مشاهده یا ویرایش امضا)' : 'امضای فیزیکی و تایید رسمی سند'}
                          >
                            {inv.isSigned || inv.signatureUrl ? (
                              <ShieldCheck className="w-4 h-4 text-emerald-600" />
                            ) : (
                              <PenTool className="w-4 h-4 text-indigo-600" />
                            )}
                          </button>

                          {/* Quick Public Share Button */}
                          <button
                            type="button"
                            onClick={() => setSharingInvoice(inv)}
                            className="p-1.5 text-sky-600 hover:text-sky-800 hover:bg-sky-50 rounded-lg transition-colors cursor-pointer"
                            title="اشتراک‌گذاری امن لینک اختصاصی در واتساپ و تلگرام"
                          >
                            <Share2 className="w-4 h-4 text-sky-600" />
                          </button>

                          {inv.status === 'draft' || ['proforma', 'proforma_sale', 'proforma_purchase'].includes(inv.type) ? (
                            <button
                              onClick={() => openEditModal(inv)}
                              className="p-1.5 text-slate-600 hover:text-amber-600 hover:bg-amber-50 rounded-lg transition-colors cursor-pointer"
                              title="ویرایش پیش‌نویس یا پیش‌فاکتور"
                            >
                              <Edit className="w-4 h-4 text-amber-600" />
                            </button>
                          ) : (
                            <span
                              className="p-1.5 text-slate-400"
                              title="اطلاعات مالی سند ثبت‌شده قفل است"
                              aria-label="اطلاعات مالی سند ثبت‌شده قفل است"
                            >
                              <Lock className="w-4 h-4" />
                            </span>
                          )}

                          {/* Individual Customizer */}
                          <button
                            onClick={() => {
                              setCustomizingInvoice(inv);
                              setShowSettingsModal(true);
                            }}
                            className="p-1.5 text-slate-600 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors cursor-pointer"
                            title="تغییر قالب و رنگ این فاکتور"
                          >
                            <Sliders className="w-4 h-4 text-indigo-600" />
                          </button>

                          {/* PC-POS Quick Pay */}
                          {inv.status !== 'paid' && (inv.grandTotal || 0) > (inv.amountPaid || 0) && (
                            <button
                              type="button"
                              onClick={() => setPcPosInvoice(inv)}
                              className="p-1.5 text-blue-600 hover:text-blue-800 hover:bg-blue-50 rounded-lg transition-colors cursor-pointer"
                              title="تسویه آنی با کارتخوان بانکی (PC-POS)"
                            >
                              <CreditCard className="w-4 h-4 text-blue-600" />
                            </button>
                          )}

                          {/* Proforma Convert */}
                          {isProformaItem && (
                            <button
                              onClick={() => handleConvertProformaToFinal(inv)}
                              className="px-2 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1"
                              title="تبدیل به فاکتور فروش قطعی"
                            >
                              <FileCheck className="w-3 h-3" />
                              <span className="text-[11px]">تبدیل</span>
                            </button>
                          )}

                          {/* One-Click Return Action for official invoices */}
                          {!isProformaItem && inv.type !== 'sale_return' && inv.type !== 'purchase_return' && (
                            <button
                              type="button"
                              onClick={() => handleOpenReturnWizard(inv)}
                              className="p-1.5 text-amber-600 hover:text-amber-800 hover:bg-amber-50 rounded-lg transition-colors cursor-pointer"
                              title="صدور فاکتور برگشت جزئی یا کامل"
                            >
                              <RotateCcw className="w-4 h-4 text-amber-600" />
                            </button>
                          )}

                          {/* Delete */}
                          {isProformaItem ? (
                            <button
                              type="button"
                              onClick={() => setInvoiceToDelete(inv)}
                              className="p-1.5 text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                              title="حذف پیش‌فاکتور (سند خنثی برآورد قیمت)"
                            >
                              <Trash2 className="w-4 h-4 text-rose-500" />
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                habinoErrorLogger.logCustom(
                                  'warn',
                                  `تلاش مسدودشده برای حذف فاکتور قطعی شماره #${inv.invoiceNumber} (طرف‌حساب: ${inv.clientName || 'بدون نام'}) طبق ماده ۱۶۹ مکرر قانون مالیات‌های مستقیم`,
                                  'AuditTrail:DeleteAttemptBlocked',
                                  { invoiceId: inv.id, invoiceNumber: inv.invoiceNumber, grandTotal: inv.grandTotal }
                                );
                                setUnauthorizedDeleteInvoice(inv);
                              }}
                              className="p-1.5 text-slate-300 hover:text-amber-700 hover:bg-amber-50 rounded-lg transition-colors cursor-pointer"
                              title="حذف فاکتور قطعی غیرمجاز است (کلیک جهت مشاهده استناد قانونی)"
                            >
                              <Trash2 className="w-4 h-4 text-slate-300 hover:text-amber-600" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create / Edit Invoice Modal */}
      {showModal && (
        <ModalPortal
          onClose={closeInvoiceModal}
          closeOnBackdrop={false}
          className={`fixed inset-0 z-[90] flex items-center justify-center overflow-hidden ${isInvoiceModalMaximized ? 'p-0 bg-[var(--habino-surface)]' : 'p-2 sm:p-4 bg-slate-900/60 backdrop-blur-xs'}`}
        >
          <div className={`bg-white w-full flex flex-col overflow-hidden relative ${
            isInvoiceModalMaximized
              ? 'h-full max-h-none max-w-none rounded-none border-0 shadow-none p-2.5 sm:p-4'
              : 'max-w-6xl max-h-[94dvh] rounded-2xl border border-slate-100 shadow-2xl p-3 sm:p-4'
          }`} dir="rtl">
            <div className="shrink-0 bg-white/95 backdrop-blur-md z-30 pb-2 mb-2 border-b border-slate-200 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-slate-900 truncate">
                  {editingInvoice ? `ویرایش فاکتور شماره #${editingInvoice.invoiceNumber}` : 'صدور سند و فاکتور مالی'}
                </h3>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={closeInvoiceModal}
                  className="flex items-center justify-center w-9 h-9 bg-slate-100 hover:bg-rose-600 text-slate-700 hover:text-white rounded-xl transition-all cursor-pointer shrink-0"
                  title="بستن فرم و انصراف (Esc)"
                  aria-label="بستن فرم فاکتور"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Distributed Lock Banner */}
            {editingInvoice && (
              <div className={`shrink-0 mb-2 p-1.5 rounded-xl text-[10px] flex items-center justify-between gap-2 border ${
                lockedByOtherUser
                  ? 'bg-amber-50 border-amber-200 text-amber-900'
                  : 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
              }`}>
                <div className="flex items-center gap-2">
                  <div className={`w-2.5 h-2.5 rounded-full ${
                    lockedByOtherUser ? 'bg-amber-500' : 'bg-emerald-500'
                  }`} />
                  <span className="font-bold">
                    {lockedByOtherUser
                      ? `هشدار همزمانی: این سند توسط «${lockedByOtherUser}» در تب/دستگاه دیگر در حال بازبینی است.`
                      : 'قفل توزیع‌شده فعال: این سند در انحصار امن این نشست است.'}
                  </span>
                </div>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-white/80 font-mono font-bold">
                  TTL: 45s Auto-Heartbeat
                </span>
              </div>
            )}

            {/* Auto-Save & Draft Bar for New Invoices */}
            {!editingInvoice && hasDraft && draftSavedTime && (
              <div className="shrink-0 mb-2 px-2.5 py-1 bg-slate-50 border border-slate-200/90 rounded-xl flex items-center justify-between gap-2 text-[10px]">
                <div className="flex items-center gap-2 text-slate-700 min-w-0">
                  <Cloud className="w-3 h-3 text-blue-700 shrink-0" />
                  <div className="truncate">
                    <span className="font-semibold text-slate-800">ذخیره خودکار پیش‌نویس فعال</span>
                    {lastAutoSaveTime && (
                      <span className="text-[10px] text-emerald-600 font-mono mr-2">
                        (آخرین ذخیره: {lastAutoSaveTime})
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => restoreDraft()}
                    className="flex items-center gap-1 px-2 py-0.5 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-lg text-[11px] font-bold transition-colors cursor-pointer"
                    title="بازیابی مقادیر ذخیره‌شده از جلسه قبل"
                  >
                    <RotateCcw className="w-3 h-3 text-amber-600" />
                    <span>بازیابی ({draftSavedTime})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => discardDraft(true)}
                    className="text-[11px] text-slate-400 hover:text-rose-600 px-1.5 py-0.5 cursor-pointer transition-colors"
                    title="پاک کردن داده‌های پیش‌نویس ذخیره‌شده در مرورگر"
                  >
                    پاک‌سازی
                  </button>
                </div>
              </div>
            )}

            <form onSubmit={handleSubmit} data-enter-nav="true" className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden space-y-2.5 px-0.5 pb-1">
              {/* Compact Top Row: Document Type + Counterparty */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-start rounded-xl border border-slate-200 bg-white p-2.5">
                <div className="md:col-span-4 min-w-0">
                  <label htmlFor="invoice-type" className="block text-[11px] font-bold text-slate-700 mb-1">نوع سند / فاکتور *</label>
                  <select
                    id="invoice-type"
                    value={invoiceType}
                    onChange={event => setInvoiceType(event.target.value as InvoiceType)}
                    disabled={editingInvoice?.type === 'sale_return' || editingInvoice?.type === 'purchase_return'}
                    className="w-full min-h-9 px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-800 focus:bg-white focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 disabled:bg-slate-100 disabled:text-slate-500"
                  >
                    <option value="sale">فاکتور فروش</option>
                    <option value="purchase">فاکتور خرید</option>
                    <option value="proforma_sale">پیش‌فاکتور فروش</option>
                    <option value="proforma_purchase">پیش‌فاکتور خرید</option>
                    {editingInvoice?.type === 'sale_return' && <option value="sale_return">برگشت از فروش</option>}
                    {editingInvoice?.type === 'purchase_return' && <option value="purchase_return">برگشت از خرید</option>}
                  </select>
                  {(editingInvoice?.type === 'sale_return' || editingInvoice?.type === 'purchase_return') && (
                    <p className="mt-1 text-[10px] text-amber-700">
                      نوع سند برگشتی قابل تغییر نیست.
                    </p>
                  )}
                </div>

                <div className="md:col-span-8 min-w-0 flex items-end gap-2">
                  <div className="flex-1 min-w-0">
                    <SearchableClientSelect
                      clients={clients}
                      value={clientId}
                      onChange={handleClientChange}
                      onQuickAddClient={handleTriggerQuickAdd}
                      recentClientIds={recentClientIds}
                      label={INVOICE_TYPE_METADATA[invoiceType].partyLabel}
                      placeholder={isProformaType ? "انتخاب طرف‌حساب (اختیاری در پیش‌فاکتور)..." : "جستجو و انتخاب طرف‌حساب..."}
                      required={!isProformaType}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => handleTriggerQuickAdd()}
                    className="min-h-9 px-2.5 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-lg text-xs font-bold transition-colors flex items-center justify-center gap-1 cursor-pointer shrink-0"
                    title="تعریف طرف‌حساب جدید با ثبت سند افتتاحیه در دفتر کل"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>+ جدید</span>
                  </button>
                </div>
              </div>

              <details className="group rounded-xl border border-slate-200 bg-white">
                <summary className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 text-[11px] font-bold text-slate-700 cursor-pointer">
                  <span className="flex items-center gap-1.5">
                    <span>تنظیمات تکمیلی سند (تاریخ، شماره، پروژه، قالب چاپ، تخفیف کل و توضیحات)</span>
                    <ChevronDown aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-slate-500 transition-transform group-open:rotate-180" />
                  </span>
                  <span className="text-[10px] font-medium text-slate-500">
                    مالیات: {applyTax ? 'فعال' : 'غیرفعال'} · تخفیف کل: {formatCurrency(invoiceWideDiscount, settings.currency)}
                  </span>
                </summary>
                <div className="space-y-3 border-t border-slate-100 p-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">شماره سند / فاکتور</label>
                      <input
                        type="text"
                        value={invoiceNumber}
                        onChange={e => setInvoiceNumber(e.target.value)}
                        className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-xs focus:bg-white font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">تاریخ صدور</label>
                      <CalendarJalaliDateInput value={date} onChange={setDate} inputClassName="p-2 rounded-lg" />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">تاریخ سررسید تسویه</label>
                      <CalendarJalaliDateInput
                        value={dueDate}
                        onChange={setDueDate}
                        placeholder="مثال: ۱۴۰۳/۰۶/۳۰"
                        inputClassName="p-2 rounded-lg"
                      />
                    </div>
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="block text-xs font-semibold text-slate-600">قالب چاپ فاکتور</label>
                        <button
                          type="button"
                          onClick={() => {
                            setCustomizingInvoice(null);
                            setShowSettingsModal(true);
                          }}
                          className="text-[11px] text-blue-600 hover:text-blue-800 font-semibold flex items-center gap-1 cursor-pointer hover:underline"
                          title="تنظیمات و شخصی‌سازی قالب، رنگ و فونت فاکتور"
                        >
                          <Sliders className="w-3 h-3 text-blue-600" />
                          <span>شخصی‌سازی ظاهر</span>
                        </button>
                      </div>
                      <select
                        value={template}
                        onChange={e => setTemplate(e.target.value as InvoiceTemplate)}
                        className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-xs focus:bg-white font-medium"
                      >
                        <option value="professional">حرفه‌ای رسمی (Professional)</option>
                        <option value="modern">مدرن نوین (Modern Clean)</option>
                        <option value="minimal">مینیمال ساده (Minimal Simple)</option>
                        <option value="classic">کلاسیک سنتی بازار (Classic)</option>
                        <option value="executive">امپریال مدیریتی (Executive)</option>
                        <option value="atelier">آتلیه گرم (Atelier)</option>
                        <option value="nordic">نوردیک آرام (Nordic)</option>
                        <option value="ledger">دفتر رسمی و تراز تجاری (Ledger)</option>
                        <option value="studio">استودیویی مجله‌ای (Editorial Studio)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">برچسب پروژه (اختیاری)</label>
                      <select
                        value={projectId}
                        onChange={event => setProjectId(event.target.value)}
                        className="w-full rounded-lg border border-slate-200 bg-slate-50 p-2 text-xs focus:bg-white"
                      >
                        <option value="">بدون تخصیص به پروژه</option>
                        {projects.map(project => <option key={project.id} value={project.id}>{project.title}</option>)}
                      </select>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 border-t border-slate-100 pt-3">
                    <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                      <input
                        type="checkbox"
                        checked={applyTax}
                        onChange={e => handleToggleApplyTax(e.target.checked)}
                        className="rounded text-blue-600 focus:ring-blue-500"
                      />
                      محاسبه مالیات ارزش افزوده ({toPersianDigits(settings.defaultTaxRate || 10)}٪)
                    </label>
                    <div>
                      <label htmlFor="invoice-wide-discount" className="block text-xs font-semibold text-rose-700 mb-1">
                        تخفیف کل فاکتور ({settings.currency === 'IRR' ? 'ریال' : settings.currency === 'USD' ? '$' : 'تومان'})
                      </label>
                      <input
                        id="invoice-wide-discount"
                        type="text"
                        inputMode="decimal"
                        dir="ltr"
                        value={invoiceWideDiscountDraft ?? (invoiceWideDiscount || '')}
                        onChange={event => {
                          const draft = normalizeInventoryNumberDraft(event.target.value);
                          setInvoiceWideDiscountDraft(draft);
                          const parsed = parseInventoryNumberInput(draft);
                          if (draft !== '' && parsed !== null) setInvoiceWideDiscount(parsed);
                        }}
                        onBlur={event => {
                          const parsed = parseInventoryNumberInput(normalizeInventoryNumberDraft(event.currentTarget.value));
                          setInvoiceWideDiscount(parsed ?? 0);
                          setInvoiceWideDiscountDraft(null);
                        }}
                        placeholder="۰"
                        className="w-full bg-white border border-rose-200 rounded-md px-2 py-2 text-xs font-mono text-rose-700 focus:border-rose-400 focus:ring-1 focus:ring-rose-200"
                      />
                      <span className="mt-1 block text-[9px] text-rose-700">
                        جمع تخفیف ردیف‌ها و این مبلغ: {formatCurrency(calculateTotalDiscount(invoiceItemsForTotals), settings.currency)}
                      </span>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 border-t border-slate-100 pt-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">توضیحات سند</label>
                      <textarea
                        rows={2}
                        value={notes}
                        onChange={e => setNotes(e.target.value)}
                        placeholder="توضیحات اختصاصی فاکتور یا پیش‌فاکتور..."
                        className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-xs leading-relaxed resize-y focus:bg-white"
                      />
                      {settings.invoiceNote && settings.invoiceNote.trim() && (
                        <button
                          type="button"
                          onClick={() => setNotes(previous => previous ? `${previous}\n${settings.invoiceNote}` : settings.invoiceNote || '')}
                          className="mt-1 text-[11px] text-blue-600 hover:underline"
                        >افزودن پیام عمومی کسب‌وکار</button>
                      )}
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">شرایط پرداخت</label>
                      <textarea
                        rows={2}
                        value={terms}
                        onChange={e => setTerms(e.target.value)}
                        placeholder={settings.invoiceTerms || 'مهلت تسویه، نحوه پرداخت یا قوانین مربوطه...'}
                        className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-xs leading-relaxed resize-y focus:bg-white"
                      />
                      {settings.invoiceTerms && terms !== settings.invoiceTerms && (
                        <button
                          type="button"
                          onClick={() => setTerms(settings.invoiceTerms || '')}
                          className="mt-1 text-[11px] text-amber-700 hover:underline"
                        >بازیابی متن پیش‌فرض تنظیمات</button>
                      )}
                    </div>
                  </div>
                  {!(invoiceType === 'proforma_sale' || invoiceType === 'proforma_purchase' || invoiceType === 'proforma') && (() => {
                    const selectedClient = clients.find(client => client.id === clientId);
                    if (!selectedClient) return null;
                    const currentBalance = getClientAccountBalance(
                      accountingEntries,
                      selectedClient.id,
                      selectedClient.balance || 0,
                      selectedClient.name
                    );
                    const previousBalance = customPreviousBalance !== null
                      ? customPreviousBalance
                      : (editingInvoice
                        ? (editingInvoice.previousBalance ?? (currentBalance - getInvoiceBalanceDelta(editingInvoice.type, editingInvoice.remainingAmount)))
                        : currentBalance);
                    const remainingAmount = Math.max(
                      0,
                      ((calculateSubtotal(invoiceItemsForTotals) - calculateTotalDiscount(invoiceItemsForTotals)) +
                        (applyTax ? calculateTotalTax(invoiceItemsForTotals) : 0)) - amountPaid
                    );
                    const balanceChange = invoiceType === 'sale' || invoiceType === 'service' || invoiceType === 'purchase_return'
                      ? remainingAmount
                      : -remainingAmount;
                    const projectedBalance = previousBalance + balanceChange;
                    return (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 border-t border-slate-100 pt-3 text-xs">
                        <div className="rounded-lg bg-slate-50 p-2">
                          <span className="block text-slate-500">مانده حساب طرف‌حساب پیش از فاکتور</span>
                          <strong className="font-mono">{formatCurrency(Math.abs(previousBalance), settings.currency)}</strong>
                          {customPreviousBalance !== null && customPreviousBalance !== currentBalance && (
                            <button
                              type="button"
                              onClick={() => setCustomPreviousBalance(currentBalance)}
                              className="mr-2 text-[10px] text-blue-600 hover:underline"
                            >بازنشانی مانده</button>
                          )}
                        </div>
                        <div className="rounded-lg bg-blue-50 p-2">
                          <span className="block text-blue-700">مانده پیش‌بینی‌شده پس از فاکتور</span>
                          <strong className="font-mono text-blue-900">{formatCurrency(Math.abs(projectedBalance), settings.currency)}</strong>
                        </div>
                      </div>
                    );
                  })()}
                </div>
              </details>

              {/* Items Section */}
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
                      <span>ردیف‌های کالا و خدمات فاکتور ({toPersianDigits(items.length)} قلم)</span>
                      <FieldHelpTooltip content="با زدن Enter در فیلد قیمت، ردیف جدید فاکتور به‌صورت خودکار باز می‌شود." />
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleAddItem}
                    className="min-h-8 px-2.5 text-xs text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg flex items-center gap-1 font-semibold cursor-pointer shrink-0"
                  >
                    + افزودن سطر جدید
                  </button>
                </div>

                {/* Camera and hardware barcode scanning */}
                <div className="space-y-2 rounded-xl border border-blue-100 bg-blue-50/50 p-3">
                  <div className="flex flex-col sm:flex-row gap-2">
                    <label htmlFor="invoice-barcode-scan-input" className="sr-only">ورود بارکد کالا به فاکتور</label>
                    <input
                      id="invoice-barcode-scan-input"
                      type="text"
                      value={barcodeInputValue}
                      onChange={event => setBarcodeInputValue(event.target.value)}
                      onKeyDown={event => {
                        if (event.key === 'Enter' && barcodeInputValue.trim()) {
                          event.preventDefault();
                          handleScanBarcodeToInvoice(barcodeInputValue);
                        }
                      }}
                      placeholder="بارکد را با بارکدخوان USB اسکن کنید یا دستی وارد کنید"
                      className="min-h-10 min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-mono"
                      autoComplete="off"
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setShowInvoiceCameraScanner(true)}
                        className="min-h-10 flex-1 sm:flex-none rounded-xl border border-blue-200 bg-white px-3 py-2 text-xs font-semibold text-blue-700 hover:bg-blue-50"
                      >
                        <Camera className="ml-1 inline h-4 w-4" />افزودن کالا با بارکدخوان
                      </button>
                      <button
                        type="button"
                        onClick={() => handleScanBarcodeToInvoice(barcodeInputValue)}
                        disabled={!barcodeInputValue.trim()}
                        className="min-h-10 rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        ثبت بارکد
                      </button>
                    </div>
                  </div>
                  {invoiceBarcodeFeedback && (
                    <div
                      role={invoiceBarcodeFeedback.type === 'error' ? 'alert' : 'status'}
                      className={`flex items-center gap-2 rounded-lg px-3 py-2 text-xs ${
                        invoiceBarcodeFeedback.type === 'success'
                          ? 'bg-emerald-50 text-emerald-800'
                          : 'bg-rose-50 text-rose-800'
                      }`}
                    >
                      {invoiceBarcodeFeedback.type === 'success'
                        ? <CheckCircle className="h-4 w-4 shrink-0" />
                        : <AlertCircle className="h-4 w-4 shrink-0" />}
                      <span>{invoiceBarcodeFeedback.text}</span>
                    </div>
                  )}
                </div>

                {/* Items Table Header */}
                <div className="hidden md:grid grid-cols-12 gap-2 px-2.5 py-1 text-[11px] font-bold text-slate-500 bg-slate-100/70 rounded-lg">
                  <div className="col-span-5">شرح کالا یا خدمات</div>
                  <div className="col-span-2 text-center">تعداد</div>
                  <div className="col-span-2 text-center">قیمت واحد ({settings.currency === 'IRR' ? 'ریال' : settings.currency === 'USD' ? '$' : 'تومان'})</div>
                  <div className="col-span-3 text-left font-semibold">مبلغ کل سطر</div>
                </div>

                {items.map((item, idx) => (
                  <div key={item.id || idx} className="bg-slate-50 p-2 rounded-xl border border-slate-200/70 space-y-1.5 min-w-0">
                    <div className="grid grid-cols-12 gap-2 items-center min-w-0">
                      <div className="col-span-12 md:col-span-5 min-w-0 space-y-1">
                        <label className="block md:hidden text-xs font-semibold text-slate-700">شرح یا انتخاب کالا/خدمت</label>
                        <div className="flex flex-col sm:flex-row gap-1.5 min-w-0">
                          <input
                            type="text"
                            data-invoice-row-desc={idx}
                            placeholder="شرح کالا یا خدمات..."
                            value={item.description}
                            onChange={e => handleItemChange(idx, 'description', e.target.value)}
                            className="w-full min-w-0 flex-1 p-1.5 bg-white border border-slate-200 rounded-lg text-xs"
                          />
                          {inventory.length > 0 && (
                            <SearchableInventorySelect
                              inventory={inventory}
                              value={item.itemId || ''}
                              onChange={itemId => handleItemChange(idx, 'itemId', itemId)}
                            />
                          )}
                        </div>
                        {item.description.trim() && !item.itemId && (
                          <div className="space-y-1 rounded-lg border border-slate-200 bg-white p-2" role="listbox" aria-label="نتایج جستجوی انبار">
                            {inventory
                              .filter(invItem => invItem.name.toLowerCase().includes(item.description.trim().toLowerCase()))
                              .slice(0, 5)
                              .map(invItem => (
                                <button
                                  key={invItem.id}
                                  type="button"
                                  role="option"
                                  aria-selected="false"
                                  onClick={() => handleItemChange(idx, 'itemId', invItem.id)}
                                  className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1 text-right text-[11px] hover:bg-slate-50"
                                >
                                  <span className="min-w-0 break-words">{invItem.name}</span>
                                  {invItem.type !== 'service' && <span className="shrink-0 text-slate-500">موجودی {toPersianDigits(invItem.stock)} {invItem.unit}</span>}
                                </button>
                              ))}
                            {!inventory.some(invItem => invItem.name.trim().toLowerCase() === item.description.trim().toLowerCase()) && (
                              <button
                                type="button"
                                onClick={() => setQuickInventoryDraft({
                                  index: idx,
                                  name: item.description.trim(),
                                  type: 'good'
                                })}
                                className="rounded-md px-2 py-1 text-[11px] font-bold text-blue-700 hover:bg-blue-50"
                              >
                                + تعریف سریع در انبار
                              </button>
                            )}
                          </div>
                        )}
                        {isSaleOrServiceContext && getSelectedInventoryItem(item)?.type === 'good' &&
                          Number(getSelectedInventoryItem(item)?.stock) <= 0 && (
                          <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-2 py-1.5 text-[10px] font-semibold text-rose-700">
                            موجودی این کالا صفر است؛ ابتدا فاکتور خرید یا موجودی اول دوره ثبت کنید یا نوع را خدمت انتخاب کنید.
                          </p>
                        )}
                        {isSaleOrServiceContext && getSelectedInventoryItem(item)?.type === 'good' &&
                          Number(getSelectedInventoryItem(item)?.stock) > 0 &&
                          Number(item.quantity) > Number(getSelectedInventoryItem(item)?.stock) && (
                          <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-2 py-1.5 text-[10px] font-semibold text-amber-800">
                            موجودی برای تعداد واردشده کافی نیست.
                          </p>
                        )}
                        {item.itemId && inventory.some(invItem =>
                          invItem.id === item.itemId && invItem.type !== 'service'
                        ) && (
                          <p className="text-[10px] text-emerald-700">
                            موجودی فعلی انبار:{' '}
                            {toPersianDigits(inventory.find(invItem => invItem.id === item.itemId)?.stock || 0)}{' '}
                            {inventory.find(invItem => invItem.id === item.itemId)?.unit}
                          </p>
                        )}
                      </div>

                      <div className="col-span-6 md:col-span-2 min-w-0 space-y-1">
                        <label className="block md:hidden text-xs font-semibold text-slate-700">تعداد</label>
                        <div className="flex items-stretch gap-1 min-w-0">
                          <button
                            type="button"
                            data-enter-skip="true"
                            onClick={() => adjustItemQuantity(idx, -1)}
                            className="min-w-8 min-h-8 rounded-lg border border-slate-300 bg-white text-sm font-bold text-slate-700 hover:bg-slate-100 shrink-0"
                            aria-label="کاهش تعداد"
                          >−</button>
                          <input
                            type="text"
                            inputMode="decimal"
                            dir="ltr"
                            aria-label={`تعداد ${item.description || 'قلم فاکتور'}`}
                            placeholder="۱"
                            value={itemNumberDrafts[item.id || String(idx)]?.quantity ?? item.quantity}
                            onChange={e => handleItemNumberDraftChange(idx, 'quantity', e.target.value)}
                            onBlur={e => commitItemNumberDraft(idx, 'quantity', e.currentTarget.value)}
                            className="w-full min-w-0 min-h-8 p-1 bg-white border border-slate-300 rounded-lg text-xs text-center font-mono"
                            title="تعداد یا مقدار"
                          />
                          <button
                            type="button"
                            data-enter-skip="true"
                            onClick={() => adjustItemQuantity(idx, 1)}
                            className="min-w-8 min-h-8 rounded-lg border border-blue-300 bg-blue-50 text-sm font-bold text-blue-700 hover:bg-blue-100 shrink-0"
                            aria-label="افزایش تعداد"
                          >+</button>
                        </div>
                      </div>

                      <div className="col-span-6 md:col-span-2 min-w-0 space-y-1">
                        <label className="block md:hidden text-xs font-semibold text-slate-700">قیمت واحد</label>
                        <div className="space-y-1">
                          <input
                            type="text"
                            inputMode="decimal"
                            dir="ltr"
                            placeholder="قیمت واحد"
                            value={itemNumberDrafts[item.id || String(idx)]?.unitPrice ?? (item.unitPrice || '')}
                            onChange={e => handleItemNumberDraftChange(idx, 'unitPrice', e.target.value)}
                            onBlur={e => commitItemNumberDraft(idx, 'unitPrice', e.currentTarget.value)}
                            onKeyDown={e => {
                              if (e.key !== 'Enter' || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
                              if (idx < items.length - 1) {
                                e.preventDefault();
                                document.querySelector<HTMLInputElement>(`[data-invoice-row-desc="${idx + 1}"]`)?.focus();
                              } else if (item.description.trim() !== '' || item.unitPrice > 0) {
                                e.preventDefault();
                                const nextIdx = items.length;
                                handleAddItem();
                                window.requestAnimationFrame(() => {
                                  document.querySelector<HTMLInputElement>(`[data-invoice-row-desc="${nextIdx}"]`)?.focus();
                                });
                              }
                            }}
                            className="w-full min-w-0 min-h-8 p-1.5 bg-white border border-slate-300 rounded-lg text-xs font-mono"
                            title="قیمت واحد"
                          />
                          {invoiceType === 'purchase' && getSelectedInventoryItem(item)?.sellPrice === 0 && (
                            <label className="flex items-center gap-1 text-[10px] text-slate-600">
                              <span>قیمت فروش پیش‌فرض (اختیاری)</span>
                              <input
                                type="text"
                                inputMode="decimal"
                                dir="ltr"
                                aria-label="قیمت فروش پیش‌فرض اختیاری"
                                value={defaultSellPriceDrafts[item.id || String(idx)] || ''}
                                onChange={event => setDefaultSellPriceDrafts(previous => ({
                                  ...previous,
                                  [item.id || String(idx)]: normalizeInventoryNumberDraft(event.target.value)
                                }))}
                                className="w-24 rounded-md border border-slate-200 bg-white px-1.5 py-1 font-mono"
                              />
                            </label>
                          )}
                          {isSaleOrServiceContext &&
                            getSelectedInventoryItem(item)?.sellPrice === 0 &&
                            ((parseInventoryNumberInput(itemNumberDrafts[item.id || String(idx)]?.unitPrice || '') || Number(item.unitPrice)) > 0) && (
                            <label className="flex items-start gap-1 text-[10px] text-slate-600">
                              <input
                                type="checkbox"
                                checked={persistSellPriceChoices[item.id || String(idx)] ?? true}
                                onChange={event => setPersistSellPriceChoices(previous => ({
                                  ...previous,
                                  [item.id || String(idx)]: event.target.checked
                                }))}
                                className="mt-0.5"
                              />
                              <span>ذخیره این مبلغ به‌عنوان قیمت فروش پیش‌فرض کالا در انبار</span>
                            </label>
                          )}
                        </div>
                      </div>

                      <div className="col-span-12 md:col-span-3 min-w-0 flex items-center justify-between gap-1.5 min-h-8 rounded-lg bg-white px-2 border border-slate-200">
                        <span className="md:hidden text-xs font-semibold text-slate-700">مبلغ کل سطر</span>
                        <div className="font-bold text-xs text-slate-800 text-left font-mono truncate">
                          {formatCurrency(calculateItemTotal(item, applyTax), settings.currency)}
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            data-enter-skip="true"
                            onClick={() => setExpandedRowIndex(expandedRowIndex === idx ? null : idx)}
                            className={`text-[10px] flex items-center gap-1 font-medium px-1.5 py-1 rounded-md transition-all cursor-pointer ${
                              (item.discount > 0 || (applyTax && (item.taxRate || 0) > 0) || (item.metadata && Object.keys(item.metadata).length > 0))
                                ? 'bg-blue-100/90 text-blue-800 border border-blue-200'
                                : 'bg-slate-50 border border-slate-200 text-slate-600 hover:bg-slate-100'
                            }`}
                            title="تخفیف / جزئیات بیشتر قلم"
                          >
                            <span>جزئیات</span>
                            {expandedRowIndex === idx ? (
                              <ChevronUp className="w-3 h-3 text-slate-500" />
                            ) : (
                              <ChevronDown className="w-3 h-3 text-slate-500" />
                            )}
                          </button>
                          <button
                            type="button"
                            data-enter-skip="true"
                            onClick={() => handleRemoveItem(idx)}
                            className="text-rose-400 hover:text-rose-600 hover:bg-rose-50 p-1 rounded-lg transition-colors cursor-pointer shrink-0"
                            title="حذف این سطر"
                          >
                            ✕
                          </button>
                        </div>
                      </div>
                    </div>

                    {expandedRowIndex === idx && (
                      <div className="mt-1.5 grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-blue-100">
                        <div>
                          <label className="block text-xs font-semibold text-rose-700 mb-1">تخفیف ردیف</label>
                          <input
                            type="text"
                            inputMode="decimal"
                            dir="ltr"
                            value={itemNumberDrafts[item.id || String(idx)]?.discount ?? (item.discount || '')}
                            onChange={e => handleItemNumberDraftChange(idx, 'discount', e.target.value)}
                            onBlur={e => commitItemNumberDraft(idx, 'discount', e.currentTarget.value)}
                            placeholder="۰"
                            className="w-full min-h-9 p-2 bg-white border border-rose-200 rounded-lg text-xs font-mono text-rose-700"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-blue-700 mb-1">درصد مالیات ردیف {applyTax ? '' : '(غیرفعال)'}</label>
                          <input
                            type="text"
                            inputMode="decimal"
                            dir="ltr"
                            disabled={!applyTax}
                            value={itemNumberDrafts[item.id || String(idx)]?.taxRate ?? (item.taxRate ?? (settings.defaultTaxRate || 10))}
                            onChange={e => handleItemNumberDraftChange(idx, 'taxRate', e.target.value)}
                            onBlur={e => commitItemNumberDraft(idx, 'taxRate', e.currentTarget.value)}
                            placeholder="٪"
                            className="w-full min-h-9 p-2 bg-white border border-blue-200 rounded-lg text-xs font-mono text-blue-700 disabled:bg-slate-100"
                          />
                        </div>
                        {guildStrategy.guildKey !== 'general_standard' && (
                          <div className="sm:col-span-2">
                            <DynamicGuildFormSection
                              strategy={guildStrategy}
                              compositeGroup={guildStrategy.buildItemFormComposite()}
                              values={item.metadata || {}}
                              onChange={(newMeta) => handleItemMetadataChange(idx, newMeta)}
                              compact={true}
                            />
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {/* Payments & Live Invoice Financial Summary Bar */}
              <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-2 space-y-2">
                {!(invoiceType === 'proforma_sale' || invoiceType === 'proforma_purchase' || invoiceType === 'proforma' || invoiceType === 'sale_return' || invoiceType === 'purchase_return') && (
                  <div className="space-y-2">
                    <label className="block text-[11px] font-semibold text-slate-600">نوع تسویه حساب</label>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                      {([
                        ['cash', 'نقدی صندوق'],
                        ['bank', 'کارتخوان / بانکی'],
                        ['credit', 'نسیه'],
                        ['check', 'چک / ترکیبی']
                      ] as const).map(([value, label]) => (
                        <button
                          type="button"
                          key={value}
                          onClick={() => {
                            setSettlementMethod(value);
                            if (value === 'credit') {
                              setAmountPaid(0);
                              setAmountPaidDraft(null);
                            }
                            if (value === 'cash') setSelectedBankAccountId('');
                          }}
                          className={`rounded-lg border px-2 py-2 text-[11px] font-bold ${settlementMethod === value ? 'border-blue-500 bg-blue-50 text-blue-700' : 'border-slate-200 bg-white text-slate-600'}`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    {settlementMethod === 'bank' && (
                      <select
                        value={selectedBankAccountId}
                        onChange={e => setSelectedBankAccountId(e.target.value)}
                        className="min-h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-xs"
                        aria-label="حساب بانکی مقصد"
                      >
                        <option value="">انتخاب حساب بانکی / پوز مقصد</option>
                        {bankAccounts.map(account => (
                          <option key={account.id} value={account.id}>
                            {account.accountTitle || account.bankName || account.accountNumber || account.id}
                          </option>
                        ))}
                      </select>
                    )}
                    {settlementMethod === 'cash' && (
                      <button type="button" onClick={() => setAmountPaid(draftGrandTotal)} className="rounded-lg bg-emerald-600 px-3 py-2 text-[11px] font-bold text-white">
                        تسویه کامل
                      </button>
                    )}
                    {settlementMethod === 'check' && amountPaid < draftGrandTotal && (
                      <p className="text-[11px] text-amber-700">برای مانده فاکتور، ثبت چک صیادی معتبر الزامی است.</p>
                    )}
                  </div>
                )}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-2 items-end">
                  {!(invoiceType === 'proforma_sale' || invoiceType === 'proforma_purchase' || invoiceType === 'proforma') && (
                    <div className="lg:col-span-4 min-w-0">
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        {invoiceType === 'purchase' ? 'پرداختی نقدی (پیش‌پرداخت)' : 'پرداختی خریدار / بیعانه نقدی'}
                      </label>
                      <div className="relative">
                        <input
                          type="text"
                          inputMode="decimal"
                          dir="ltr"
                          value={amountPaidDraft ?? (amountPaid || '')}
                          onChange={e => {
                            const draft = normalizeInventoryNumberDraft(e.target.value);
                            setAmountPaidDraft(draft);
                            const parsed = parseInventoryNumberInput(draft);
                            if (draft !== '' && parsed !== null) setAmountPaid(parsed);
                          }}
                          onBlur={e => {
                            const parsed = parseInventoryNumberInput(normalizeInventoryNumberDraft(e.currentTarget.value));
                            setAmountPaid(parsed ?? 0);
                            setAmountPaidDraft(null);
                          }}
                          placeholder="۰"
                          className="w-full min-h-9 p-1.5 bg-white border border-slate-200 rounded-lg text-xs font-mono focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                        />
                        <span className="absolute left-2 top-2 text-[10px] text-slate-400">
                          {settings.currency === 'IRR' ? 'ریال' : 'تومان'}
                        </span>
                      </div>
                    </div>
                  )}

                  <div className={`${(invoiceType === 'proforma_sale' || invoiceType === 'proforma_purchase' || invoiceType === 'proforma') ? 'lg:col-span-12' : 'lg:col-span-8'} grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs min-w-0`}>
                    <div className="bg-white p-2 rounded-lg border border-slate-100 min-w-0">
                      <span className="text-slate-500 block mb-0.5 text-[10px]">جمع اقلام</span>
                      <span className="font-bold text-slate-800 font-mono tabular-nums truncate block">
                        {formatCurrency(draftSubtotal, settings.currency)}
                      </span>
                    </div>

                    {(draftTotalDiscount > 0 || invoiceWideDiscount > invoiceWideDiscountCapacity) && (
                      <div className="bg-rose-50 p-2 rounded-lg border border-rose-200 min-w-0">
                        {draftTotalDiscount > 0 && (
                          <>
                            <span className="text-rose-700 block mb-0.5 text-[10px] font-semibold">تخفیف کل</span>
                            <span className="font-bold text-rose-800 font-mono tabular-nums truncate block">
                              -{formatCurrency(draftTotalDiscount, settings.currency)}
                            </span>
                          </>
                        )}
                        {invoiceWideDiscount > invoiceWideDiscountCapacity && (
                          <span className="mt-1 block text-[9px] font-semibold text-rose-800">
                            مبلغ تخفیف از مانده اقلام بیشتر است.
                          </span>
                        )}
                      </div>
                    )}

                    <div className="bg-white p-2 rounded-lg border border-slate-100 min-w-0">
                      <span className="text-blue-600 block mb-0.5 text-[10px] font-semibold">جمع مالیات بر ارزش افزوده</span>
                      <span className="font-bold text-blue-700 font-mono tabular-nums truncate block">
                        {hasDraftVat
                          ? formatCurrency(draftTotalTax, settings.currency)
                          : `${formatCurrency(0, settings.currency)} (معاف)`}
                      </span>
                    </div>

                    <div className="bg-blue-50/70 p-2 rounded-lg border border-blue-200/80 min-w-0">
                      <span className="text-blue-900 block mb-0.5 text-[10px] font-bold">
                        {isDraftProforma
                          ? 'جمع کل پیش‌فاکتور'
                          : hasDraftVat
                            ? 'جمع کل فاکتور (با مالیات ارزش افزوده)'
                            : 'جمع کل فاکتور (بدون مالیات / معاف)'}
                      </span>
                      <span className="font-extrabold text-blue-900 font-mono text-sm tabular-nums truncate block">
                        {formatCurrency(draftGrandTotal, settings.currency)}
                      </span>
                    </div>
                  </div>
                </div>

                {amountPaid > 0 && !(invoiceType === 'proforma_sale' || invoiceType === 'proforma_purchase' || invoiceType === 'proforma') && (
                  <div className="flex flex-wrap justify-between items-center gap-2 px-1 text-[11px] pt-1.5 border-t border-slate-200/60">
                    <span className="text-slate-600">
                      پرداخت‌شده: <strong className="font-mono text-emerald-700 tabular-nums">{formatCurrency(amountPaid, settings.currency)}</strong>
                    </span>
                    <span className="text-slate-600">
                      مانده قابل پرداخت: <strong className="font-mono text-amber-700 tabular-nums">{formatCurrency(Math.max(0, draftGrandTotal - amountPaid), settings.currency)}</strong>
                    </span>
                  </div>
                )}
              </div>

              <div className="sticky bottom-0 z-20 pt-2 pb-1 bg-white/95 backdrop-blur-md border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-2">
                {editingInvoice ? (
                  <button
                    type="button"
                    onClick={() => {
                      if (!isProformaType) {
                        setUnauthorizedDeleteInvoice(editingInvoice);
                        return;
                      }
                      setInvoiceToDelete(editingInvoice);
                    }}
                    className={`w-full sm:w-auto px-4 py-2 rounded-xl text-xs font-bold transition-colors flex items-center justify-center gap-1.5 cursor-pointer ${
                      isProformaType
                        ? 'bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200'
                        : 'bg-slate-100 hover:bg-slate-200 text-slate-500 border border-slate-200'
                    }`}
                    title={isProformaType ? 'حذف پیش‌فاکتور (سند خنثی)' : 'حذف فاکتور رسمی طبق قوانین حسابداری غیرمجاز است'}
                  >
                    <Trash2 className="w-4 h-4 text-rose-600" />
                    <span>حذف این سند</span>
                  </button>
                ) : <div className="hidden sm:block" />}

                <div className="flex flex-col sm:flex-row items-center gap-2.5 w-full sm:w-auto justify-end">
                  {(!clientId || String(clientId).trim() === '') && !isProformaType && (
                    <span className="text-xs text-rose-600 font-medium flex items-center gap-1 bg-rose-50 px-2.5 py-1 rounded-lg border border-rose-200">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>قانون ۱: انتخاب طرف‌حساب الزامی است.</span>
                    </span>
                  )}
                  {(!clientId || String(clientId).trim() === '') && isProformaType && (
                    <span className="text-xs text-amber-700 font-medium flex items-center gap-1 bg-amber-50 px-2.5 py-1 rounded-lg border border-amber-200">
                      <span>پیش‌فاکتور سندی خنثی است (انتخاب طرف‌حساب اختیاری)</span>
                    </span>
                  )}
                  <button
                    type="submit"
                    disabled={isSubmittingInvoice || (!isProformaType && (!clientId || String(clientId).trim() === ''))}
                    className="px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-lg text-xs font-semibold shadow-xs cursor-pointer inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                  >
                    {isSubmittingInvoice ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>در حال ثبت...</span>
                      </>
                    ) : editingInvoice
                      ? (isProformaType ? 'ذخیره پیش‌فاکتور' : 'ذخیره')
                      : (isProformaType ? 'ثبت پیش‌فاکتور' : `ثبت سند (${INVOICE_TYPE_METADATA[invoiceType].label})`)}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </ModalPortal>
      )}

      {/* Invoice Preview Modal */}
      {previewInvoice && (
        <InvoicePreview
          invoice={previewInvoice}
          onClose={() => setPreviewInvoice(null)}
          onDelete={() => {
            const isProforma = previewInvoice.type === 'proforma' || previewInvoice.type === 'proforma_sale' || previewInvoice.type === 'proforma_purchase';
            if (!isProforma) {
              setUnauthorizedDeleteInvoice(previewInvoice);
              return;
            }
            setInvoiceToDelete(previewInvoice);
          }}
        />
      )}

      {/* Physical Signature Modal */}
      {signingInvoice && (
        <PhysicalSignatureCanvas
          invoiceNumber={signingInvoice.invoiceNumber}
          defaultSignerName={settings.ownerName || ''}
          lockSignerName
          defaultSignerRole="vendor"
          isSubmitting={isSavingSignature}
          title="امضای فیزیکی و تایید رسمی سند (مهر و امضا)"
          onCancel={() => setSigningInvoice(null)}
          onSave={async (payload) => {
            setIsSavingSignature(true);
            try {
              const res = await uploadAndRecordSignature({
                invoiceId: signingInvoice.id,
                invoiceNumber: signingInvoice.invoiceNumber,
                blob: payload.blob,
                dataUrl: payload.dataUrl,
                signerName: payload.signerName,
                signerRole: payload.signerRole,
                signerNationalId: payload.signerNationalId,
                tenantId: signingInvoice.tenantId || 'tenant-main',
                signedAt: payload.signedAt,
                signatureHash: payload.signatureHash
              });
              await updateInvoice(signingInvoice.id, {
                signatureUrl: res.signatureUrl,
                isSigned: true,
                signedAt: payload.signedAt,
                shareToken: res.shareToken,
                signatureMetadata: {
                  signatureId: res.signatureRecord?.id,
                  signerName: payload.signerName,
                  signerRole: payload.signerRole,
                  signerNationalId: payload.signerNationalId,
                  signatureHash: payload.signatureHash
                }
              });
              setSigningInvoice(null);
              setActionFeedback({
                text: `امضای رسمی فاکتور #${signingInvoice.invoiceNumber} با موفقیت ثبت شد.`,
                isError: false
              });
              setTimeout(() => setActionFeedback(null), 5000);
            } catch (err: any) {
              showFeedback(err.message || 'خطا در ثبت امضا', true);
            } finally {
              setIsSavingSignature(false);
            }
          }}
        />
      )}

      {/* Secure Share Modal */}
      {sharingInvoice && (
        <ShareInvoiceModal
          invoice={sharingInvoice}
          settings={settings}
          onClose={() => setSharingInvoice(null)}
          onOpenPublicView={() => setSharingInvoice(null)}
        />
      )}

      {/* Dedicated In-App Delete Confirmation Modal (Acid Safe & iFrame Resilient) */}
      {invoiceToDelete && typeof document !== 'undefined' && createPortal(
        <div 
          className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-slate-900/70 backdrop-blur-xs animate-in fade-in duration-150"
          id="habino-delete-invoice-modal"
          onClick={(e) => {
            if (e.target === e.currentTarget && !isDeleting) {
              setInvoiceToDelete(null);
            }
          }}
        >
          <div 
            className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-slate-200"
            dir="rtl"
          >
            <div className="flex items-start gap-4">
              <div className="w-12 h-12 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0 border border-rose-100">
                <AlertTriangle className="w-6 h-6 text-rose-600" />
              </div>
              <div className="flex-1">
                <h3 className="text-lg font-bold text-slate-900">
                  تایید حذف قطعی سند مالی #{toPersianDigits(invoiceToDelete.invoiceNumber)}
                </h3>
                <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                  آیا از حذف این سند مالی اطمینان دارید؟ سیستم مالی هابینو به‌صورت خودکار کلیه اثرات زنجیره‌ای این سند را بازگردانی می‌کند.
                </p>
              </div>
            </div>

            {/* Document Details Card */}
            <div className="mt-4 p-3.5 bg-slate-50 rounded-xl border border-slate-200 text-xs space-y-2">
              <div className="flex justify-between items-center text-slate-600">
                <span>نوع سند:</span>
                <span className="font-semibold text-slate-800">
                  {INVOICE_TYPE_METADATA[invoiceToDelete.type]?.label || invoiceToDelete.type}
                </span>
              </div>
              <div className="flex justify-between items-center text-slate-600">
                <span>طرف‌حساب:</span>
                <span className="font-semibold text-slate-800">
                  {invoiceToDelete.clientName || 'بدون نام'}
                </span>
              </div>
              <div className="flex justify-between items-center text-slate-600">
                <span>تاریخ صدور:</span>
                <span className="font-semibold text-slate-800">
                  {toPersianDigits(invoiceToDelete.date)}
                </span>
              </div>
              <div className="flex justify-between items-center text-slate-600 pt-2 border-t border-slate-200">
                <span className="font-bold text-slate-700">مبلغ کل فاکتور:</span>
                <span className="font-bold text-emerald-700 text-sm font-mono">
                  {formatCurrency(invoiceToDelete.grandTotal, settings.currency)}
                </span>
              </div>
            </div>

            {/* ACID Cascade Reversion Info */}
            <div className="mt-3 p-3 bg-rose-50/80 border border-rose-100 rounded-xl text-[11px] text-rose-800 space-y-1.5">
              <div className="font-bold flex items-center gap-1.5 text-rose-900">
                <AlertCircle className="w-3.5 h-3.5" />
                <span>اقدامات خودکار در هنگام حذف:</span>
              </div>
              <ul className="list-disc list-inside space-y-1 text-rose-700 pr-1 leading-relaxed">
                <li>تعدیل و اصلاح مانده بدهی یا طلب حساب «{invoiceToDelete.clientName || 'مخاطب'}»</li>
                <li>بازگردانی خودکار موجودی {toPersianDigits(invoiceToDelete.items?.length || 0)} ردیف کالا به انبار</li>
                <li>حذف ردیف‌های متناظر در دفتر کل و تراکنش‌های نقدی وابسته</li>
              </ul>
            </div>

            {/* Modal Actions */}
            <div className="mt-5 flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setInvoiceToDelete(null)}
                className="px-4 py-2.5 text-slate-600 hover:bg-slate-100 rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                انصراف
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={handleConfirmDelete}
                className="px-5 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold shadow-xs flex items-center gap-2 cursor-pointer disabled:opacity-50"
                id="confirm-delete-invoice-btn"
              >
                {isDeleting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin text-white" />
                    <span>در حال حذف و بازگردانی...</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="w-4 h-4" />
                    <span>بله، حذف قطعی سند</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Quick Add Client Modal with Opening Balance */}
      {showQuickClientModal && (
        <ModalPortal onClose={() => setShowQuickClientModal(false)}>
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-slate-100 overflow-hidden" dir="rtl">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center font-bold">
                  <UserPlus className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-800 text-base">افزودن سریع طرف‌حساب</h3>
                  <p className="text-xs text-slate-500 mt-0.5">نام را وارد کنید؛ طرف‌حساب پس از ثبت به همین فاکتور وصل می‌شود.</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowQuickClientModal(false)}
                className="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg hover:bg-slate-100 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleQuickAddClient} data-enter-nav="true" className="space-y-4 pt-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  نام و نام خانوادگی / عنوان شرکت <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={quickClientName}
                  onChange={e => {
                    setQuickClientName(e.target.value);
                    setAllowQuickClientDuplicate(false);
                  }}
                  placeholder="مثال: شرکت پارس آذر / علی کریمی"
                  className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:bg-white focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                />
              </div>

              {quickClientMatches.length > 0 && (
                <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-3 space-y-2">
                  <p className="text-xs font-semibold text-amber-900">
                    طرف‌حساب مشابه پیدا شد؛ برای جلوگیری از ثبت تکراری، یکی را انتخاب کنید:
                  </p>
                  {quickClientMatches.map(client => (
                    <button
                      key={client.id}
                      type="button"
                      onClick={() => {
                        handleClientChange(client.id);
                        setShowQuickClientModal(false);
                      }}
                      className="flex w-full items-center justify-between rounded-lg bg-white px-3 py-2 text-right text-xs text-slate-700 hover:bg-amber-100"
                    >
                      <span className="font-semibold">{client.name}</span>
                      <span dir="ltr" className="font-mono text-slate-500">{client.phone || 'بدون شماره'}</span>
                    </button>
                  ))}
                  {!allowQuickClientDuplicate ? (
                    <button
                      type="button"
                      onClick={() => setAllowQuickClientDuplicate(true)}
                      className="text-[11px] font-semibold text-amber-800 underline underline-offset-2"
                    >
                      با وجود شباهت، ایجاد طرف‌حساب جدید را ادامه می‌دهم
                    </button>
                  ) : (
                    <p className="text-[11px] text-amber-800">ایجاد رکورد جدید با تأیید شما امکان‌پذیر است.</p>
                  )}
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowQuickClientModal(false)}
                  className="px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-xl text-xs font-bold transition-colors cursor-pointer"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  disabled={isSavingQuickClient || !quickClientName.trim() || (quickClientMatches.length > 0 && !allowQuickClientDuplicate)}
                  className="px-5 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition-colors shadow-sm flex items-center gap-1.5 cursor-pointer"
                >
                  {isSavingQuickClient ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>در حال ثبت سند...</span>
                    </>
                  ) : (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      <span>ثبت و الصاق به فاکتور</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </ModalPortal>
      )}

      {quickInventoryDraft && (
        <ModalPortal onClose={() => setQuickInventoryDraft(null)}>
          <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl" dir="rtl">
            <div className="mb-4 flex items-center justify-between gap-2">
              <div>
                <h3 className="font-bold text-slate-900">تعریف سریع در انبار</h3>
                <p className="mt-1 text-[11px] text-slate-500">نام و ماهیت را انتخاب کنید؛ قیمت و موجودی را بعداً تکمیل می‌کنید.</p>
              </div>
              <button type="button" onClick={() => setQuickInventoryDraft(null)} aria-label="بستن" className="rounded-lg p-1 text-slate-500 hover:bg-slate-100">
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleQuickAddInventoryItem} className="space-y-3">
              <label className="block text-xs font-semibold text-slate-700">
                نام کالا یا خدمت *
                <input
                  type="text"
                  required
                  autoFocus
                  value={quickInventoryDraft.name}
                  onChange={event => setQuickInventoryDraft(previous => previous
                    ? { ...previous, name: event.target.value }
                    : previous)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-sm"
                />
              </label>
              <div className="grid grid-cols-2 gap-2" role="group" aria-label="ماهیت آیتم">
                <button type="button" aria-pressed={quickInventoryDraft.type === 'good'} onClick={() => setQuickInventoryDraft(previous => previous ? { ...previous, type: 'good' } : previous)} className={`rounded-xl border p-2 text-xs font-semibold ${quickInventoryDraft.type === 'good' ? 'border-amber-500 bg-amber-50 text-amber-800' : 'border-slate-200 text-slate-600'}`}>
                  کالای فیزیکی
                </button>
                <button type="button" aria-pressed={quickInventoryDraft.type === 'service'} onClick={() => setQuickInventoryDraft(previous => previous ? { ...previous, type: 'service' } : previous)} className={`rounded-xl border p-2 text-xs font-semibold ${quickInventoryDraft.type === 'service' ? 'border-blue-500 bg-blue-50 text-blue-800' : 'border-slate-200 text-slate-600'}`}>
                  خدمت
                </button>
              </div>
              <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
                <button type="button" onClick={() => setQuickInventoryDraft(null)} className="rounded-xl px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100">انصراف</button>
                <button type="submit" className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-700">ثبت و اتصال به ردیف</button>
              </div>
            </form>
          </div>
        </ModalPortal>
      )}

      {showInvoiceCameraScanner && (
        <BarcodeCameraScannerModal
          isOpen={showInvoiceCameraScanner}
          onClose={() => setShowInvoiceCameraScanner(false)}
          onScan={handleScanBarcodeToInvoice}
          continuous
        />
      )}

      {/* Template & Design Customization Modal */}
      {showSettingsModal && (
        <InvoiceSettingsModal
          currentTemplate={customizingInvoice ? customizingInvoice.template : settings.defaultInvoiceTemplate}
          currentDesign={customizingInvoice ? customizingInvoice.designConfig : settings.defaultInvoiceDesign}
          sourceInvoice={customizingInvoice}
          title={customizingInvoice ? `شخصی‌سازی سند شماره #${customizingInvoice.invoiceNumber}` : 'تنظیمات و شخصی‌سازی قالب‌های فاکتور'}
          onClose={() => {
            setShowSettingsModal(false);
            setCustomizingInvoice(null);
          }}
          onSave={async (tmpl, dsg, invoiceNote, invoiceTerms, brandAssets) => {
            if (customizingInvoice) {
              await updateInvoice(customizingInvoice.id, {
                template: tmpl,
                designConfig: dsg,
                notes: invoiceNote,
                terms: invoiceTerms
              });
              if (brandAssets) await updateSettings(brandAssets);
            } else {
              // ذخیره قالب و طراحی پیش‌فرض سیستم برای تمامی فاکتورها
              await updateSettings({
                defaultInvoiceTemplate: tmpl,
                defaultInvoiceDesign: dsg,
                invoiceNote,
                invoiceTerms,
                ...brandAssets
              });
              setTemplate(tmpl);
            }
            setShowSettingsModal(false);
            setCustomizingInvoice(null);
          }}
        />
      )}

      {/* PC-POS Bank Terminal Modal */}
      {pcPosInvoice && (
        <PcPosModal
          amount={Math.max(0, (pcPosInvoice.grandTotal || 0) - (pcPosInvoice.amountPaid || 0))}
          currency={settings.currency}
          invoiceId={pcPosInvoice.id}
          invoiceNumber={pcPosInvoice.invoiceNumber}
          clientName={pcPosInvoice.clientName}
          onClose={() => setPcPosInvoice(null)}
          onPaymentComplete={handlePcPosSettlement}
        />
      )}

      {/* Modal: خطای عدم توجیه قانونی و منع حذف فاکتورهای رسمی */}
      {unauthorizedDeleteInvoice && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center z-50 p-4 animate-in fade-in duration-200">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-amber-200">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0 border border-amber-200">
                <AlertTriangle className="w-5 h-5 text-amber-600" />
              </div>
              <div className="flex-1">
                <h3 className="text-base font-bold text-slate-900">
                  خطای عدم توجیه قانونی: حذف فاکتور غیرمجاز است
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  سند مالی شماره #{toPersianDigits(unauthorizedDeleteInvoice.invoiceNumber)} در دفاتر حسابداری و مودیان قطعی شده است.
                </p>
              </div>
            </div>

            <div className="mt-4 p-3.5 bg-amber-50/80 border border-amber-200 rounded-xl text-xs space-y-2 text-amber-900 leading-relaxed">
              <div className="font-bold flex items-center gap-1.5 text-amber-950">
                <AlertCircle className="w-4 h-4 text-amber-700" />
                <span>منع قانونی حذف اسناد مالی قطعی:</span>
              </div>
              <p>
                طبق قوانین و استانداردهای حسابداری، ماده ۱۶۹ مکرر قانون مالیات‌های مستقیم و اصول ۹‌گانه مالی هابینو، حذف فاکتورهای رسمی و قطعی ثبت‌شده در دفاتر به علت لزوم حفظ زنجیره عطف اسناد و توازن ترازنامه اکیداً غیرمجاز است.
              </p>
              <div className="pt-2 border-t border-amber-200/80 text-[11px] text-amber-800">
                💡 <strong>راهکار قانونی:</strong> در صورت انصراف، مرجوعی کالا یا اشتباه ثبتی، فاکتور «برگشت از فروش / خرید» صادر نمایید یا سند اصلاحی در دفتر کل ثبت فرمایید.
              </div>
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setUnauthorizedDeleteInvoice(null)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-colors cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="button"
                onClick={() => {
                  const inv = unauthorizedDeleteInvoice;
                  setUnauthorizedDeleteInvoice(null);
                  handleOpenReturnWizard(inv);
                }}
                className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer flex items-center gap-1.5 shadow-sm"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>صدور فاکتور برگشت</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setUnauthorizedDeleteInvoice(null);
                  setActiveTypeTab('returns');
                }}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer"
              >
                مشاهده اسناد برگشتی
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Return Invoice Wizard Modal */}
      {returnWizardInvoice && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center z-50 p-4 animate-in fade-in duration-200">
          <div className="bg-white rounded-2xl max-w-4xl w-full p-6 shadow-2xl border border-slate-100 overflow-y-auto max-h-[92vh]">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center font-bold border border-amber-200">
                  <RotateCcw className="w-5 h-5 text-amber-600" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-800 text-base">صدور فاکتور برگشت از سند</h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    انتخاب اقلام و مقدار برگشتی از فاکتور شماره #{toPersianDigits(returnWizardInvoice.invoiceNumber)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setReturnWizardInvoice(null)}
                className="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg hover:bg-slate-100 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4 pt-4">
              {/* Document Summary Card */}
              <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 text-xs space-y-2">
                <div className="flex justify-between items-center text-slate-600">
                  <span>نوع سند مبدا:</span>
                  <span className="font-semibold text-slate-800">
                    {INVOICE_TYPE_METADATA[returnWizardInvoice.type]?.label || returnWizardInvoice.type}
                  </span>
                </div>
                <div className="flex justify-between items-center text-slate-600">
                  <span>طرف‌حساب:</span>
                  <span className="font-semibold text-slate-800">{returnWizardInvoice.clientName || 'بدون نام'}</span>
                </div>
                <div className="flex justify-between items-center text-slate-600">
                  <span>مبلغ کل سند:</span>
                  <span className="font-bold text-emerald-700 text-sm font-mono">
                    {formatCurrency(returnWizardInvoice.grandTotal, settings.currency)}
                  </span>
                </div>
                <div className="flex justify-between items-center text-slate-600 pt-2 border-t border-slate-200">
                  <span>نوع سند برگشتی حاصل:</span>
                  <span className="font-bold text-amber-700">
                    {returnWizardInvoice.type === 'purchase' ? 'فاکتور برگشت از خرید (کاهش بستانکاری و خروج کالا)' : 'فاکتور برگشت از فروش (کاهش بدهی مشتری و ورود به انبار)'}
                  </span>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 overflow-hidden">
                <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                  <span className="font-bold text-xs text-slate-800">اقلام و مقدار قابل برگشت</span>
                  <button
                    type="button"
                    onClick={() => {
                      setReturnQuantities(Object.fromEntries(
                        returnableItems.map(row => [row.item.id, row.availableQuantity])
                      ));
                      setReturnQuantityDrafts({});
                    }}
                    className="text-[11px] text-blue-700 hover:underline font-semibold"
                  >
                    انتخاب همهٔ مقادیر باقی‌مانده
                  </button>
                </div>
                <div className="max-h-64 overflow-auto">
                  <table className="w-full text-xs text-right">
                    <thead className="sticky top-0 bg-white text-slate-500">
                      <tr>
                        <th className="p-2.5">شرح قلم</th>
                        <th className="p-2.5 text-center">مقدار اصلی</th>
                        <th className="p-2.5 text-center">برگشت قبلی</th>
                        <th className="p-2.5 text-center">باقی‌مانده</th>
                        <th className="p-2.5 text-center">مقدار این برگشت</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {returnableItems.map(({ item, returnedQuantity, availableQuantity }) => (
                        <tr key={item.id}>
                          <td className="p-2.5 font-medium text-slate-800">{item.description}</td>
                          <td className="p-2.5 text-center font-mono">{toPersianDigits(item.quantity)}</td>
                          <td className="p-2.5 text-center font-mono">{toPersianDigits(returnedQuantity)}</td>
                          <td className="p-2.5 text-center font-mono">{toPersianDigits(availableQuantity)}</td>
                          <td className="p-2.5 text-center">
                            <input
                              aria-label={`مقدار برگشتی ${item.description}`}
                              type="text"
                              inputMode="decimal"
                              dir="ltr"
                              disabled={availableQuantity <= 0}
                              value={returnQuantityDrafts[item.id] ?? returnQuantities[item.id] ?? 0}
                              onChange={event => {
                                const draft = normalizeInventoryNumberDraft(event.target.value);
                                setReturnQuantityDrafts(previous => ({ ...previous, [item.id]: draft }));
                                const parsed = parseInventoryNumberInput(draft);
                                if (draft !== '' && parsed !== null) {
                                  const quantity = Math.min(availableQuantity, Math.max(0, parsed));
                                  setReturnQuantities(previous => ({ ...previous, [item.id]: quantity }));
                                }
                              }}
                              onBlur={event => {
                                const parsed = parseInventoryNumberInput(normalizeInventoryNumberDraft(event.currentTarget.value));
                                const quantity = parsed === null ? 0 : Math.min(availableQuantity, Math.max(0, parsed));
                                setReturnQuantities(previous => ({ ...previous, [item.id]: quantity }));
                                setReturnQuantityDrafts(previous => {
                                  const next = { ...previous };
                                  delete next[item.id];
                                  return next;
                                });
                              }}
                              className="w-28 min-h-10 p-2 text-center font-mono border border-slate-300 rounded-lg disabled:bg-slate-100"
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="flex flex-wrap justify-between gap-2 p-3 bg-slate-50 border-t border-slate-200 text-xs">
                  <span className="text-slate-600">مبلغ سند برگشت:</span>
                  <strong className="text-amber-800 font-mono">
                    {formatCurrency(returnDraftTotals.grandTotal, settings.currency)}
                  </strong>
                </div>
              </div>

              <fieldset className="space-y-2">
                <legend className="text-xs font-bold text-slate-700">روش تسویه مبلغ برگشت:</legend>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <label className={`p-3 rounded-xl border cursor-pointer ${returnSettlementMethod === 'account' ? 'border-blue-400 bg-blue-50' : 'border-slate-200'}`}>
                    <input
                      type="radio"
                      name="return-settlement"
                      value="account"
                      checked={returnSettlementMethod === 'account'}
                      onChange={() => setReturnSettlementMethod('account')}
                      className="ml-2"
                    />
                    <span className="text-xs font-semibold">تعدیل مانده طرف‌حساب</span>
                    <span className="block text-[10px] text-slate-500 mt-1 mr-5">بدون دریافت یا پرداخت نقدی</span>
                  </label>
                  <label className={`p-3 rounded-xl border cursor-pointer ${returnSettlementMethod === 'cash' ? 'border-emerald-400 bg-emerald-50' : 'border-slate-200'}`}>
                    <input
                      type="radio"
                      name="return-settlement"
                      value="cash"
                      checked={returnSettlementMethod === 'cash'}
                      onChange={() => setReturnSettlementMethod('cash')}
                      className="ml-2"
                    />
                    <span className="text-xs font-semibold">تسویه نقدی کامل</span>
                    <span className="block text-[10px] text-slate-500 mt-1 mr-5">ثبت بازپرداخت/دریافت نقدی در صندوق</span>
                  </label>
                </div>
              </fieldset>

              {/* Reason Selector */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-2">
                  علت صدور سند برگشت (ابطال قانونی):
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {[
                    'انصراف مشتری و مرجوعی اقلام انتخاب‌شده',
                    'اشتباه در قیمت‌گذاری یا تعداد اقلام فاکتور',
                    'عدم تطابق مشخصات فنی یا نقص کیفی',
                    'توافق دوجانبه در ابطال سند مالی'
                  ].map(reason => (
                    <button
                      key={reason}
                      type="button"
                      onClick={() => setReturnReason(reason)}
                      className={`p-2.5 text-right rounded-xl border text-xs font-semibold transition-all cursor-pointer ${
                        returnReason === reason
                          ? 'border-amber-500 bg-amber-50/70 text-amber-900 font-bold shadow-xs'
                          : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                      }`}
                    >
                      {reason}
                    </button>
                  ))}
                </div>
              </div>

              {/* Custom Note Input */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  توضیحات تکمیلی یا شماره نامه پیوست (اختیاری):
                </label>
                <input
                  type="text"
                  value={customReturnNote}
                  onChange={e => setCustomReturnNote(e.target.value)}
                  placeholder="مثال: طبق هماهنگی با مدیر فروش و تایید انباردار"
                  className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 transition-all font-medium"
                />
              </div>

              {/* Automatic Accounting Effects */}
              <div className="p-3 bg-amber-50/70 border border-amber-200 rounded-xl text-[11px] text-amber-900 space-y-1 leading-relaxed">
                <div className="font-bold flex items-center gap-1.5 text-amber-950">
                  <CheckCircle className="w-3.5 h-3.5 text-amber-700" />
                  <span>آثار خودکار مالی پس از صدور:</span>
                </div>
                <ul className="list-disc list-inside space-y-0.5 text-amber-800 pr-1">
                  <li>صدور سند مستقل در ارتباط با فاکتور اصلی</li>
                  <li>{returnSettlementMethod === 'cash' ? 'ثبت وجه برگشت در صندوق و دفترکل' : `تعدیل مانده حساب «${returnWizardInvoice.clientName}»`}</li>
                  <li>ثبت مقدار اقلام برگشتی در گردش انبار (برای کالاها)</li>
                  <li>ثبت لاگ حسابرسی (Audit Trail) در دفتر کل و کنسول نظارتی سیستم</li>
                </ul>
              </div>

              {/* Modal Buttons */}
              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  disabled={isProcessingReturn}
                  onClick={() => setReturnWizardInvoice(null)}
                  className="px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-xl text-xs font-bold transition-colors cursor-pointer"
                >
                  انصراف
                </button>
                <button
                  type="button"
                  disabled={isProcessingReturn || returnDraftItems.length === 0}
                  onClick={handleConfirmReturnInvoice}
                  className="px-5 py-2.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold transition-colors shadow-sm flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {isProcessingReturn ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>در حال ثبت سند برگشت...</span>
                    </>
                  ) : (
                    <>
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>تایید و صدور سند برگشت</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={confirmDialogState !== null}
        title={confirmDialogState?.title || ''}
        message={confirmDialogState?.message || ''}
        tone={confirmDialogState?.tone || 'warning'}
        confirmText={confirmDialogState?.confirmText || 'تایید'}
        isLoading={Boolean(confirmDialogState?.isLoading)}
        onConfirm={() => confirmDialogState?.onConfirm()}
        onCancel={() => {
          confirmDialogState?.onCancel?.();
          setConfirmDialogState(null);
        }}
      />

      {actionFeedback && typeof document !== 'undefined' && createPortal(
        <div
          dir="rtl"
          role={actionFeedback.isError ? 'alert' : 'status'}
          className={`fixed top-5 left-1/2 -translate-x-1/2 z-[110] max-w-lg w-[calc(100%-2rem)] px-4 py-3 rounded-2xl border shadow-xl flex items-center justify-between gap-3 text-xs font-medium ${
            actionFeedback.isError
              ? 'bg-rose-50 border-rose-200 text-rose-800'
              : 'bg-emerald-50 border-emerald-200 text-emerald-800'
          }`}
        >
          <div className="flex items-center gap-2">
            {actionFeedback.isError ? (
              <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
            ) : (
              <CheckCircle className="w-4 h-4 shrink-0 text-emerald-600" />
            )}
            <span>{actionFeedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionFeedback(null)}
            className="text-slate-400 hover:text-slate-600 font-bold px-2 py-0.5 cursor-pointer"
          >
            ✕
          </button>
        </div>,
        document.body
      )}
    </div>
  );
};
