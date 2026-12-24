import React, { useState, useEffect, useRef } from 'react';
import { 
  Printer, 
  Share2, 
  CheckCircle2, 
  Clock, 
  ShieldCheck, 
  Download, 
  Copy, 
  Check, 
  MessageCircle, 
  Send, 
  FileText, 
  AlertCircle, 
  PenTool, 
  Building2, 
  Phone, 
  MapPin, 
  CreditCard,
  Layers,
  ArrowRight,
  ExternalLink
} from 'lucide-react';
import { Invoice, InvoiceSignature, InvoiceTemplate } from '../types';
import { formatCurrency, toPersianDigits } from '../lib/currencyUtils';
import { resolveInvoiceFinancialSummary } from '../lib/calculations';
import { getInvoiceBalanceDelta } from '../lib/invoiceBalance';
import { PhysicalSignatureCanvas, SignatureDataPayload } from './PhysicalSignatureCanvas';
import { buildSharingLinks } from '../lib/signatureService';
import { getSupabaseClient } from '../lib/supabase';
import { sanitizeInvoiceImageUrl } from '../lib/imageAssets';
import { getInvoiceHeaderTextColor, getModernInvoiceHeaderPalette } from '../lib/invoiceHeaderTextColor';
import { getInvoiceItemColumnWidths } from '../lib/invoiceItemColumnWidths';
import { HabinoBrandLogo } from './common/HabinoBrandLogo';
import { isThemePresetId } from '../lib/themePresets';

const isPublicInvoiceTemplate = (value: unknown): value is InvoiceTemplate =>
  value === 'professional' ||
  value === 'modern' ||
  value === 'minimal' ||
  value === 'classic' ||
  value === 'executive' ||
  value === 'atelier' ||
  value === 'nordic' ||
  value === 'ledger' ||
  value === 'studio';

interface PublicInvoiceViewProps {
  token: string;
  onBackToApp?: () => void;
}

export const PublicInvoiceView: React.FC<PublicInvoiceViewProps> = ({
  token,
  onBackToApp
}) => {
  const [invoice, setInvoice] = useState<Invoice | null>(null);
  const [settings, setSettings] = useState<any>({
    name: 'سامانه حسابداری هابینو',
    phone: '',
    address: '',
    currency: 'IRT',
    logoUrl: '',
    stampUrl: '',
    signatureUrl: '',
    themePreset: 'midnight-amber',
    themeMode: 'auto',
    defaultInvoiceTemplate: 'professional',
    defaultInvoiceDesign: {}
  });
  const [signature, setSignature] = useState<InvoiceSignature | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  // Client signature modal state
  const [showSignModal, setShowSignModal] = useState<boolean>(false);
  const [isSubmittingSignature, setIsSubmittingSignature] = useState<boolean>(false);
  const [signatureSuccessToast, setSignatureSuccessToast] = useState<string | null>(null);
  const [signatureErrorToast, setSignatureErrorToast] = useState<string | null>(null);

  // Sharing feedback
  const [copied, setCopied] = useState<boolean>(false);

  useEffect(() => {
    let isMounted = true;

    const fetchPublicInvoice = async () => {
      setIsLoading(true);
      setError(null);
      try {
        let fetchedData: any = null;

        // 1. Try server proxy first
        try {
          const res = await fetch(`/api/invoices/public/${token}`);
          if (res.ok) {
            fetchedData = await res.json();
          }
        } catch (_) {}

        // 2. Direct Supabase RPC fallback if server proxy was unavailable
        if (!fetchedData || !fetchedData.invoice) {
          const client = getSupabaseClient();
          if (client) {
            const { data: rpcRes, error: rpcErr } = await client.rpc('get_public_invoice_by_token', {
              p_token: token
            });
            if (!rpcErr && rpcRes && rpcRes.success && rpcRes.invoice) {
              fetchedData = rpcRes;
            }
          }
        }

        if (!fetchedData || !fetchedData.invoice) {
          throw new Error('فاکتور یا پیش‌فاکتور مورد نظر یافت نشد یا ممکن است منقضی شده باشد.');
        }

        if (isMounted) {
          setInvoice(fetchedData.invoice);
          if (fetchedData.settings && Object.keys(fetchedData.settings).length > 0) {
            setSettings(fetchedData.settings);
          }
          if (fetchedData.signature) {
            setSignature(fetchedData.signature);
          }
        }
      } catch (err: any) {
        if (isMounted) {
          setError(err.message || 'خطا در دریافت اطلاعات پیش‌فاکتور.');
        }
      } finally {
        if (isMounted) setIsLoading(false);
      }
    };

    if (token) {
      fetchPublicInvoice();
    }
    return () => { isMounted = false; };
  }, [token]);

  useEffect(() => {
    if (!invoice) return;
    const root = document.documentElement;
    const previous = {
      theme: root.dataset.theme,
      themePreset: root.dataset.themePreset,
      view: root.dataset.habinoView,
      darkClass: root.classList.contains('dark'),
      colorScheme: root.style.colorScheme
    };
    const preset = isThemePresetId(settings.themePreset) ? settings.themePreset : 'midnight-amber';
    const systemDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    const hour = new Date().getHours();
    const mode = settings.themeMode === 'dark'
      ? 'dark'
      : settings.themeMode === 'light'
        ? 'light'
        : systemDark || hour >= 19 || hour < 7
          ? 'dark'
          : 'light';
    root.dataset.theme = mode;
    root.dataset.themePreset = preset;
    root.dataset.habinoView = 'public-invoice';
    root.classList.toggle('dark', mode === 'dark');
    root.style.colorScheme = mode;

    return () => {
      if (previous.theme === undefined) delete root.dataset.theme;
      else root.dataset.theme = previous.theme;
      if (previous.themePreset === undefined) delete root.dataset.themePreset;
      else root.dataset.themePreset = previous.themePreset;
      if (previous.view === undefined) delete root.dataset.habinoView;
      else root.dataset.habinoView = previous.view;
      root.classList.toggle('dark', previous.darkClass);
      root.style.colorScheme = previous.colorScheme;
    };
  }, [invoice, settings.themeMode, settings.themePreset]);

  const handleClientSign = async (payload: SignatureDataPayload) => {
    setIsSubmittingSignature(true);
    try {
      const res = await fetch(`/api/invoices/public/${token}/sign`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          dataUrl: payload.dataUrl,
          signerName: payload.signerName,
          signerRole: payload.signerRole,
          signerNationalId: payload.signerNationalId
        })
      });

      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.error || 'خطا در ذخیره‌سازی امضای مشتری.');
      }

      const result = await res.json();
      setSignature(result.signatureRecord);
      setInvoice((prev) => prev ? {
        ...prev,
        isSigned: true,
        signatureUrl: result.signatureUrl,
        signedAt: result.signatureRecord?.signedAt,
        status: prev.status === 'draft' ? 'pending' : prev.status
      } : prev);

      // همگام‌سازی فوری با حافظه محلی و برودکست رویداد امضا برای پنل اصلی نرم‌افزار
      try {
        const sigs = JSON.parse(localStorage.getItem('habino_invoice_signatures') || '{}');
        const sigRec = result.signatureRecord || {
          signatureUrl: result.signatureUrl,
          isSigned: true,
          signedAt: new Date().toISOString()
        };
        if (invoice?.id) sigs[invoice.id] = sigRec;
        if (token) sigs[token] = sigRec;
        localStorage.setItem('habino_invoice_signatures', JSON.stringify(sigs));

        const rawInvs = localStorage.getItem('habino_invoices');
        if (rawInvs) {
          const invList = JSON.parse(rawInvs);
          const updated = invList.map((iv: any) => {
            if (iv.id === invoice?.id || (token && iv.shareToken === token)) {
              return {
                ...iv,
                signatureUrl: result.signatureUrl,
                isSigned: true,
                signedAt: sigRec.signedAt || new Date().toISOString()
              };
            }
            return iv;
          });
          localStorage.setItem('habino_invoices', JSON.stringify(updated));
        }

        window.dispatchEvent(new CustomEvent('habino_invoice_signed', {
          detail: {
            invoiceId: invoice?.id,
            shareToken: token,
            signatureUrl: result.signatureUrl,
            signedAt: sigRec.signedAt
          }
        }));
      } catch (_) {}

      setShowSignModal(false);
      setSignatureSuccessToast('امضا و تاییدیه رسمی پیش‌فاکتور با موفقیت در پایگاه داده ثبت گردید.');
      setTimeout(() => setSignatureSuccessToast(null), 6000);
    } catch (err: any) {
      setSignatureErrorToast(err.message || 'خطا در ارسال امضا.');
      setTimeout(() => setSignatureErrorToast(null), 6000);
    } finally {
      setIsSubmittingSignature(false);
    }
  };

  const handlePrint = () => {
    window.print();
  };

  const handleCopyLink = () => {
    if (navigator?.clipboard?.writeText) {
      navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 3000);
    }
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-slate-100 flex flex-col items-center justify-center p-4 font-sans" dir="rtl">
        <div className="bg-white p-8 rounded-3xl shadow-xl border border-slate-200 text-center max-w-sm w-full space-y-4">
          <div className="w-12 h-12 border-4 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto" />
          <h3 className="text-base font-bold text-slate-800">در حال فراخوانی سند رسمی از سامانه...</h3>
          <p className="text-xs text-slate-500">لطفاً چند لحظه شکیبا باشید</p>
        </div>
      </div>
    );
  }

  if (error || !invoice) {
    return (
      <div className="min-h-screen bg-slate-100 flex flex-col items-center justify-center p-4 font-sans" dir="rtl">
        <div className="bg-white p-8 rounded-3xl shadow-xl border border-slate-200 text-center max-w-md w-full space-y-4">
          <div className="w-14 h-14 bg-rose-100 text-rose-600 rounded-2xl flex items-center justify-center mx-auto">
            <AlertCircle className="w-8 h-8" />
          </div>
          <h3 className="text-lg font-bold text-slate-900">سند یافت نشد</h3>
          <p className="text-xs text-slate-600 leading-relaxed">
            {error || 'پیوند استعلام فاکتور نامعتبر است یا توسط صادرکننده باطل گردیده است.'}
          </p>
          {onBackToApp && (
            <button
              onClick={onBackToApp}
              className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer"
            >
              بازگشت به برنامه اصلی
            </button>
          )}
        </div>
      </div>
    );
  }

  const financialSummary = resolveInvoiceFinancialSummary(invoice);
  const resolvedPreviousBalance = Number(invoice.previousBalance ?? invoice.metadata?.previousBalance ?? 0);
  const resolvedTotalDebt = resolvedPreviousBalance + getInvoiceBalanceDelta(
    invoice.type,
    financialSummary.remainingAmount
  );
  const sharingLinks = buildSharingLinks({
    invoiceNumber: invoice.invoiceNumber,
    clientName: invoice.clientName,
    grandTotal: financialSummary.grandTotal,
    currencyLabel: settings.currency === 'USD' ? 'دلار' : settings.currency === 'IRR' ? 'ریال' : 'تومان',
    shareToken: token,
    baseUrl: typeof window !== 'undefined' ? window.location.origin : ''
  });

  const isProforma = invoice.type?.includes('proforma') || invoice.type === 'service';
  const isInvoiceProforma = invoice.type === 'proforma_sale' || invoice.type === 'proforma_purchase' || invoice.type === 'proforma';
  const hasVat = financialSummary.totalTax > 0;
  const invoiceTaxRates = Array.from(new Set(
    (invoice.items || [])
      .map(item => Number(item.taxRate || 0))
      .filter(rate => rate > 0)
  ));
  const vatSummaryLabel = invoiceTaxRates.length === 1
    ? `جمع مالیات بر ارزش افزوده (٪${toPersianDigits(invoiceTaxRates[0])}):`
    : 'جمع مالیات بر ارزش افزوده:';
  const showPreviousBalance = invoice.designConfig?.showPreviousBalance ??
    settings.defaultInvoiceDesign?.showPreviousBalance ?? false;
  const getBalanceStatusText = (value: number) =>
    value > 0 ? '(بدهکار)' : value < 0 ? '(بستانکار)' : '(تسویه)';
  const invoiceTypeTitle = invoice.designConfig?.headerTitle?.trim() || (() => {
    switch (invoice.type) {
      case 'purchase':
        return 'فاکتور خرید کالا و خدمات';
      case 'proforma_sale':
      case 'proforma':
        return 'پیش‌فاکتور';
      case 'proforma_purchase':
        return 'پیش‌فاکتور خرید کالا و خدمات';
      case 'sale_return':
        return 'صورت‌حساب برگشت از فروش و اصلاحی';
      case 'purchase_return':
        return 'صورت‌حساب برگشت از خرید و مرجوعی';
      case 'service':
        return 'فاکتور خدمات مهندسی';
      case 'sale':
      default:
        return 'فاکتور فروش کالا و خدمات';
    }
  })();
  const getPublicHeaderFontSize = (text: string, maxSize: number, width: number) =>
    Math.max(10, Math.min(maxSize, width / (Math.max(text.trim().length, 1) * 0.58)));
  const requestedTemplate = invoice.template || settings.defaultInvoiceTemplate;
  const activeTemplate = isPublicInvoiceTemplate(requestedTemplate) ? requestedTemplate : 'professional';
  const requestedPrimaryColor = invoice.designConfig?.primaryColor || settings.defaultInvoiceDesign?.primaryColor || '#1e40af';
  const primaryColor = /^#[0-9a-f]{6}$/i.test(requestedPrimaryColor) ? requestedPrimaryColor : '#1e40af';
  const modernHeaderPalette = getModernInvoiceHeaderPalette(primaryColor);
  const headerTextColor = activeTemplate === 'modern'
    ? modernHeaderPalette.textColor
    : activeTemplate === 'executive'
      ? '#ffffff'
      : getInvoiceHeaderTextColor(primaryColor);
  const showLogo = invoice.designConfig?.showLogo ?? settings.defaultInvoiceDesign?.showLogo ?? true;
  const showStamp = invoice.designConfig?.showStamp ?? settings.defaultInvoiceDesign?.showStamp ?? true;
  const showSignature = invoice.designConfig?.showSignature ?? settings.defaultInvoiceDesign?.showSignature ?? true;
  const showTaxColumn = invoice.designConfig?.showTaxColumn ?? settings.defaultInvoiceDesign?.showTaxColumn ?? true;
  const showDiscountColumn = invoice.designConfig?.showDiscountColumn ?? settings.defaultInvoiceDesign?.showDiscountColumn ?? true;
  const itemColumnWidths = getInvoiceItemColumnWidths(showDiscountColumn, showTaxColumn);
  const safeLogoUrl = sanitizeInvoiceImageUrl(settings.logoUrl);
  const safeStampUrl = sanitizeInvoiceImageUrl(settings.stampUrl);
  const safeClientSignatureUrl = sanitizeInvoiceImageUrl(signature?.signature_url);
  const activeSignatureUrl = sanitizeInvoiceImageUrl(invoice.signatureUrl) ||
    sanitizeInvoiceImageUrl(signature?.signature_url);
  const hasSignature = Boolean(activeSignatureUrl);

  return (
    <div data-habino-public-invoice className="min-h-screen py-6 px-3 sm:px-6 font-sans" dir="rtl">
      {signatureErrorToast && (
        <div className="max-w-4xl mx-auto mb-3 no-print bg-rose-50 border border-rose-200 text-rose-800 px-4 py-3 rounded-2xl shadow-sm flex items-center justify-between text-xs font-medium">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
            <span>{signatureErrorToast}</span>
          </div>
          <button type="button" onClick={() => setSignatureErrorToast(null)} className="text-rose-500 hover:text-rose-700 font-bold px-2">✕</button>
        </div>
      )}
      {/* Fixed Actions Header (Hidden in Print) */}
      <div className="max-w-4xl mx-auto mb-5 no-print">
        <div className="bg-white p-4 rounded-2xl shadow-sm border border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            {onBackToApp && (
              <button
                type="button"
                onClick={onBackToApp}
                className="p-2 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer flex items-center gap-1.5 text-xs font-bold"
                title="بازگشت به پنل هابینو"
              >
                <ArrowRight className="w-4 h-4" />
                <span>ورود به سامانه</span>
              </button>
            )}
            <div>
              <span className="text-xs font-bold text-slate-400">سامانه استعلام عمومی اسناد</span>
              <h2 className="text-sm font-black text-slate-900 flex items-center gap-2">
                {isProforma ? 'پیش‌فاکتور رسمی' : 'صورت‌حساب فروش رسمی'} #{invoice.invoiceNumber}
                {hasSignature ? (
                  <span className="text-[11px] font-bold text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded-full flex items-center gap-1">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    تایید و امضاشده
                  </span>
                ) : (
                  <span className="text-[11px] font-bold text-amber-700 bg-amber-100 px-2 py-0.5 rounded-full flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5" />
                    در انتظار امضا
                  </span>
                )}
              </h2>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Quick Share Buttons */}
            <a
              href={sharingLinks.whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="p-2 text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-xl transition-colors cursor-pointer"
              title="ارسال در واتساپ"
            >
              <MessageCircle className="w-4 h-4" />
            </a>
            <a
              href={sharingLinks.telegramUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="p-2 text-sky-700 bg-sky-50 hover:bg-sky-100 rounded-xl transition-colors cursor-pointer"
              title="ارسال در تلگرام"
            >
              <Send className="w-4 h-4" />
            </a>

            {/* Copy Link */}
            <button
              type="button"
              onClick={handleCopyLink}
              className="flex items-center gap-1.5 px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-colors cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'کپی شد' : 'کپی پیوند'}</span>
            </button>

            {/* Print Button */}
            <button
              type="button"
              onClick={handlePrint}
              className="flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-all shadow-sm shadow-blue-500/20 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>چاپ / دانلود PDF</span>
            </button>

            {/* Sign Proforma Button if not yet signed */}
            {!hasSignature && (
              <button
                type="button"
                onClick={() => setShowSignModal(true)}
                className="flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition-all shadow-sm shadow-emerald-500/20 cursor-pointer animate-pulse"
              >
                <PenTool className="w-3.5 h-3.5" />
                <span>تایید و امضای آنلاین</span>
              </button>
            )}
          </div>
        </div>

        {/* Success Toast */}
        {signatureSuccessToast && (
          <div className="mt-3 p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs font-bold text-emerald-800 flex items-center justify-between animate-in fade-in">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{signatureSuccessToast}</span>
            </div>
            <button onClick={() => setSignatureSuccessToast(null)} className="text-emerald-500 hover:text-emerald-800 cursor-pointer">
              ✕
            </button>
          </div>
        )}
      </div>

      {/* Main Official Invoice Paper Container */}
      <div 
        id="printable-public-invoice"
        data-invoice-isolated="true"
        data-invoice-template={activeTemplate}
        className={`max-w-4xl mx-auto bg-white text-slate-900 shadow-xl border overflow-hidden p-6 sm:p-10 space-y-8 ${
          activeTemplate === 'classic' || activeTemplate === 'minimal'
            ? 'rounded-none border-slate-300'
            : activeTemplate === 'ledger'
              ? 'rounded-xs border-slate-500'
              : activeTemplate === 'atelier'
                ? 'rounded-[2rem] border-rose-200 bg-[#fffdf8]'
                : activeTemplate === 'nordic'
                  ? 'rounded-[1.75rem] border-teal-100'
                  : activeTemplate === 'executive'
                    ? 'rounded-lg border-slate-300 border-t-8'
                    : 'rounded-3xl border-slate-200'
        }`}
        style={{ '--invoice-brand-color': primaryColor } as React.CSSProperties}
      >
        {/* Invoice Top Header */}
        <div
          className={`invoice-document-header flex gap-4 border-b-2 pb-6 ${
            activeTemplate === 'classic'
              ? 'flex-col items-center text-center'
              : activeTemplate === 'studio'
                ? 'flex-col sm:flex-row-reverse justify-between items-start sm:items-end'
                : 'flex-col sm:flex-row justify-between items-start sm:items-center'
          }`}
          style={activeTemplate === 'modern'
            ? {
                background: `linear-gradient(120deg, ${modernHeaderPalette.startColor}, ${modernHeaderPalette.endColor})`,
                color: modernHeaderPalette.textColor,
                borderColor: primaryColor
              }
            : { borderColor: activeTemplate === 'ledger' || activeTemplate === 'studio' ? '#0f172a' : primaryColor }}
        >
          <div className="space-y-1.5 min-w-0 flex-1">
            <div className={`flex items-center gap-3 ${activeTemplate === 'classic' ? 'flex-col justify-center' : ''}`}>
              {showLogo && (safeLogoUrl
                ? <img src={safeLogoUrl} alt={settings.name || 'لوگوی شرکت'} className="w-14 h-14 object-contain rounded-xl border border-slate-200 bg-white p-1 shrink-0" />
                : <HabinoBrandLogo className="w-14 h-14 shrink-0" alt="لوگوی رسمی هابینو" />)}
              <div className="min-w-0">
                <h1
                  className="font-black text-slate-900 whitespace-nowrap overflow-hidden text-ellipsis"
                  style={{
                    color: activeTemplate === 'modern' || activeTemplate === 'executive' ? headerTextColor : '#0f172a',
                    fontSize: `${getPublicHeaderFontSize(settings.name || 'شرکت ارائه‌دهنده خدمات', 24, 350)}px`
                  }}
                >
                  {settings.name || 'شرکت ارائه‌دهنده خدمات'}
                </h1>
                {settings.legalName && (
                  <p className="text-xs text-slate-700 mt-0.5 whitespace-nowrap overflow-hidden text-ellipsis">
                    {settings.legalName}
                  </p>
                )}
              </div>
            </div>

            <div className={`flex flex-wrap items-center gap-3 text-xs pt-1 ${activeTemplate === 'classic' ? 'justify-center' : ''} ${activeTemplate === 'modern' || activeTemplate === 'executive' ? 'opacity-90' : 'text-slate-700'}`}>
              {settings.phone && (
                <span className="flex items-center gap-1 whitespace-nowrap">
                  <Phone className="w-3.5 h-3.5 opacity-60" />
                  {toPersianDigits(settings.phone)}
                </span>
              )}
              {settings.address && (
                <span className="invoice-company-address flex items-center gap-1 whitespace-nowrap overflow-hidden text-ellipsis">
                  <MapPin className="w-3.5 h-3.5 opacity-60" />
                  {settings.address}
                </span>
              )}
              {settings.economicCode && (
                <span className="whitespace-nowrap">کد اقتصادی: {toPersianDigits(settings.economicCode)}</span>
              )}
            </div>
          </div>

          {/* Invoice Document Metadata */}
          <div
            className={`invoice-document-meta p-4 text-xs space-y-1.5 w-full sm:w-auto sm:min-w-[220px] sm:shrink-0 ${
              activeTemplate === 'classic'
                ? 'bg-amber-50/70 border border-amber-300 rounded-none text-center'
                : activeTemplate === 'ledger'
                  ? 'bg-slate-50 border border-slate-400 rounded-xs text-right'
                  : activeTemplate === 'studio'
                    ? 'bg-transparent border-l-4 pl-4 pr-0 rounded-none text-right'
                    : 'bg-slate-50 border border-slate-200 rounded-2xl text-right'
            }`}
            style={{ color: '#0f172a', ...(activeTemplate === 'studio' ? { borderColor: primaryColor } : {}) }}
          >
            <h2
              className="font-black whitespace-nowrap overflow-hidden text-ellipsis text-center"
              style={{ fontSize: `${getPublicHeaderFontSize(invoiceTypeTitle, 18, 185)}px`, color: '#0f172a' }}
            >
              {invoiceTypeTitle}
            </h2>
            <div className="flex justify-between items-center font-bold">
              <span className="text-slate-700">شماره سند:</span>
              <span className="font-mono text-sm font-black whitespace-nowrap text-slate-950">#{invoice.invoiceNumber}</span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-slate-700">تاریخ صدور:</span>
              <span className="font-semibold text-slate-800 whitespace-nowrap">{toPersianDigits(invoice.date)}</span>
            </div>
            {invoice.dueDate && (
              <div className="flex justify-between items-center">
                <span className="text-slate-700">مهلت تسویه:</span>
                <span className="font-semibold text-slate-800 whitespace-nowrap">{toPersianDigits(invoice.dueDate)}</span>
              </div>
            )}
            <div className="flex justify-between items-center">
              <span className="text-slate-500">نوع سند:</span>
              <span className="font-bold text-slate-900">
                {isProforma ? 'پیش‌فاکتور فروش' : 'فاکتور قطعی فروش'}
              </span>
            </div>
          </div>
        </div>

        {/* Client (Counterparty) Details */}
        <div className={`invoice-document-parties p-4 sm:p-5 space-y-2 border ${
          activeTemplate === 'studio'
            ? 'bg-transparent border-y border-x-0 border-slate-300 rounded-none'
            : activeTemplate === 'minimal'
              ? 'bg-white border-y border-slate-200 rounded-none'
              : activeTemplate === 'classic'
                ? 'bg-amber-50/50 border-amber-300 rounded-none'
                : activeTemplate === 'ledger'
                  ? 'bg-white border-slate-400 rounded-xs'
                  : activeTemplate === 'executive'
                    ? 'bg-slate-50 border-slate-200 border-r-4 border-r-[#d4af37] rounded-lg'
                    : 'bg-slate-50/70 border-slate-200 rounded-2xl'
        }`}>
          <span className="text-xs font-black tracking-wider uppercase block" style={{ color: primaryColor }}>
            مشخصات خریدار / کارفرما
          </span>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div>
              <span className="text-slate-500 block mb-0.5">نام طرف‌حساب:</span>
              <span className="font-bold text-slate-900 text-sm">{invoice.clientName || 'نامشخص'}</span>
            </div>
            <div>
              <span className="text-slate-500 block mb-0.5">شماره تماس / پیگیری:</span>
              <span className="font-semibold text-slate-800">{invoice.client_id ? 'مشتری احرازشده' : '—'}</span>
            </div>
            <div>
              <span className="text-slate-500 block mb-0.5">وضعیت پرداخت:</span>
              <span className="font-bold text-emerald-700">
                {financialSummary.remainingAmount === 0 ? 'تسویه کامل' : 'در انتظار تسویه'}
              </span>
            </div>
          </div>
        </div>

        {/* Financial Items Table */}
        <div className="overflow-x-auto">
        <table className="invoice-document-items w-full text-right text-xs border-collapse table-fixed">
            <colgroup>
              <col style={{ width: `${itemColumnWidths.index}%` }} />
              <col style={{ width: `${itemColumnWidths.description}%` }} />
              <col style={{ width: `${itemColumnWidths.quantity}%` }} />
              <col style={{ width: `${itemColumnWidths.unitPrice}%` }} />
              {showDiscountColumn && <col style={{ width: `${itemColumnWidths.discount}%` }} />}
              {showTaxColumn && <col style={{ width: `${itemColumnWidths.tax}%` }} />}
              <col style={{ width: `${itemColumnWidths.total}%` }} />
            </colgroup>
            <thead>
            <tr
              className={`font-bold ${activeTemplate === 'minimal' || activeTemplate === 'studio' ? '' : 'text-white'}`}
              style={activeTemplate === 'minimal'
                ? { color: headerTextColor, borderColor: primaryColor }
                : activeTemplate === 'studio'
                  ? { color: '#0f172a', backgroundColor: '#f8fafc', borderColor: '#0f172a' }
                  : activeTemplate === 'executive'
                    ? { color: '#ffffff', backgroundColor: '#0f172a', borderColor: '#d4af37' }
                    : activeTemplate === 'ledger'
                      ? { color: '#ffffff', backgroundColor: '#1e293b', borderColor: '#475569' }
                      : { color: '#ffffff', backgroundColor: primaryColor }}
            >
                <th className="p-2 rounded-r-xl w-10 text-center">ردیف</th>
                <th className="p-2 invoice-item-description">شرح کالا یا خدمات</th>
                <th className="p-2 text-center">تعداد / مقدار</th>
                <th className="p-2 text-left">مبلغ واحد</th>
                {showDiscountColumn && <th className="p-2 text-left">تخفیف</th>}
                {showTaxColumn && <th className="p-2 text-left">مالیات</th>}
                <th className="p-2 rounded-l-xl text-left">مبلغ کل</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {invoice.items && invoice.items.length > 0 ? (
                invoice.items.map((item, index) => (
                  <tr key={item.id || index} className="hover:bg-slate-50/80 transition-colors">
                    <td className="p-2 text-center font-bold text-slate-400">
                      <span className="invoice-item-number">{toPersianDigits(index + 1)}</span>
                    </td>
                    <td className="p-2 invoice-item-description font-medium text-slate-900">
                      {item.description}
                    </td>
                    <td className="p-2 text-center font-bold text-slate-700">
                      {toPersianDigits(item.quantity)}
                    </td>
                    <td className="p-2 text-left font-mono text-slate-700">
                      {toPersianDigits(item.unitPrice.toLocaleString('fa-IR'))}
                    </td>
                    {showDiscountColumn && <td className="p-2 text-left font-mono text-slate-500">
                      {item.discount > 0 ? toPersianDigits(item.discount.toLocaleString('fa-IR')) : '۰'}
                    </td>}
                    {showTaxColumn && <td className="p-2 text-left font-mono text-slate-500">
                      {item.taxRate > 0 ? `${toPersianDigits(item.taxRate)}%` : '۰'}
                    </td>}
                    <td className="p-2 text-left font-mono font-bold text-slate-900">
                      {toPersianDigits(item.total.toLocaleString('fa-IR'))}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={5 + Number(showDiscountColumn) + Number(showTaxColumn)} className="p-4 text-center text-slate-400">
                    هیچ ردیف اقلامی ثبت نشده است.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Financial Summary Calculation Breakdown */}
        <div className="flex flex-col sm:flex-row justify-between items-start gap-6 pt-4">
          {/* Notes and Terms */}
          <div className="space-y-3 flex-1 text-xs">
            {invoice.notes && (
              <div className="p-3.5 bg-slate-50 rounded-2xl border border-slate-200">
                <span className="font-bold text-slate-700 block mb-1">یادداشت‌های فاکتور:</span>
                <p className="text-slate-600 leading-relaxed whitespace-pre-line">{invoice.notes}</p>
              </div>
            )}
            {invoice.terms && (
              <div className="p-3.5 bg-amber-50/70 rounded-2xl border border-amber-200">
                <span className="font-bold text-amber-900 block mb-1">شرایط تسویه و ضمانت:</span>
                <p className="text-amber-900 leading-relaxed whitespace-pre-line">{invoice.terms}</p>
              </div>
            )}
          </div>

          {/* Totals Table */}
          <div className={`invoice-document-total w-full sm:w-80 sm:shrink-0 border p-4 text-xs space-y-2.5 ${
            activeTemplate === 'ledger'
              ? 'bg-slate-50 border-2 border-slate-400 rounded-xs'
              : activeTemplate === 'minimal'
                ? 'bg-white border-t-2 border-slate-900 border-x-0 border-b-0 rounded-none'
                : activeTemplate === 'classic'
                  ? 'bg-amber-50/50 border-amber-400 rounded-none'
                  : activeTemplate === 'executive'
                    ? 'bg-slate-50 border-slate-300 border-r-4 border-r-[#d4af37] rounded-lg'
                    : 'bg-slate-50 border-slate-200 rounded-2xl'
          }`}>
            <div className="flex justify-between items-center gap-3 text-slate-600">
              <span>جمع اقلام:</span>
              <span className="font-mono font-semibold tabular-nums">{formatCurrency(financialSummary.subtotal, settings.currency)}</span>
            </div>
            {financialSummary.totalDiscount > 0 && (
              <>
                <div className="flex justify-between items-center gap-3 text-rose-600 font-medium">
                  <span>تخفیف کل:</span>
                  <span className="font-mono tabular-nums">-{formatCurrency(financialSummary.totalDiscount, settings.currency)}</span>
                </div>
                <div className="flex justify-between items-center gap-3 text-slate-600">
                  <span>جمع پس از تخفیف (مشمول مالیات):</span>
                  <span className="font-mono font-semibold tabular-nums">{formatCurrency(financialSummary.netSubtotal, settings.currency)}</span>
                </div>
              </>
            )}
            <div className="flex justify-between items-center gap-3 text-slate-600">
              <span>{vatSummaryLabel}</span>
              <span className="font-mono font-semibold tabular-nums">
                {hasVat
                  ? formatCurrency(financialSummary.totalTax, settings.currency)
                  : `${formatCurrency(0, settings.currency)} (بدون مالیات / معاف)`}
              </span>
            </div>
            <div
              className={`border-t pt-2 flex justify-between items-center gap-3 font-black text-sm ${
                activeTemplate === 'studio'
                  ? 'bg-slate-900 text-white px-3 py-2 rounded-lg border-t-0 mt-1'
                  : 'border-slate-300'
              }`}
              style={activeTemplate === 'studio' ? undefined : { color: primaryColor }}
            >
              <span>
                {hasVat
                  ? isInvoiceProforma
                    ? 'جمع کل برآورد پیش‌فاکتور (با مالیات ارزش افزوده):'
                    : 'جمع کل فاکتور (با مالیات ارزش افزوده):'
                  : isInvoiceProforma ? 'جمع کل برآورد پیش‌فاکتور:' : 'جمع کل فاکتور:'}
              </span>
              <span className="font-mono text-base tabular-nums">{formatCurrency(financialSummary.grandTotal, settings.currency)}</span>
            </div>
            {!isInvoiceProforma && (financialSummary.amountPaid > 0 || showPreviousBalance) && (
              <div className="space-y-2 border-t border-slate-200 pt-2">
                {financialSummary.amountPaid > 0 && (
                  <>
                    <div className="flex justify-between items-center gap-3 text-emerald-700 font-semibold">
                      <span>مبلغ پرداخت‌شده / پیش‌پرداخت:</span>
                      <span className="font-mono tabular-nums">{formatCurrency(financialSummary.amountPaid, settings.currency)}</span>
                    </div>
                    <div className="flex justify-between items-center gap-3 text-amber-700 font-semibold">
                      <span>مانده قابل پرداخت این فاکتور:</span>
                      <span className="font-mono tabular-nums">{formatCurrency(financialSummary.remainingAmount, settings.currency)}</span>
                    </div>
                  </>
                )}
                {showPreviousBalance && (
                  <div className="space-y-1.5 border-t border-slate-200 pt-2">
                    <div className="flex justify-between items-center gap-3 text-slate-600">
                      <span>مانده حساب از قبل:</span>
                      <span className="font-mono tabular-nums">
                        {formatCurrency(Math.abs(resolvedPreviousBalance), settings.currency)} {getBalanceStatusText(resolvedPreviousBalance)}
                      </span>
                    </div>
                    <div className="flex justify-between items-center gap-3 font-bold text-slate-800">
                      <span>{resolvedTotalDebt > 0 ? 'جمع کل بدهی طرف‌حساب:' : 'مانده نهایی حساب طرف‌حساب:'}</span>
                      <span className="font-mono tabular-nums">
                        {formatCurrency(Math.abs(resolvedTotalDebt), settings.currency)} {getBalanceStatusText(resolvedTotalDebt)}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Official Stamp & Physical Signature Verification Section */}
        <div className="pt-6 border-t-2 border-dashed border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-8 text-center text-xs">
          {/* Client Signature Area */}
          <div className="border border-slate-200 rounded-2xl p-4 bg-slate-50/50 flex flex-col justify-between min-h-[160px]">
            <div>
              <span className="font-bold text-slate-700 block mb-1">
                امضا و تاییدیه تحویل‌گیرنده / خریدار
              </span>
              <span className="text-[10px] text-slate-400">
                {signature?.signer_role === 'client' ? `تایید شده توسط: ${signature.signer_name || invoice.clientName}` : 'محل امضای فیزیکی یا دیجیتال'}
              </span>
            </div>

            <div className="my-2 flex items-center justify-center">
              {signature?.signer_role === 'client' && safeClientSignatureUrl ? (
                <div className="relative inline-block">
                  <img 
                    src={safeClientSignatureUrl}
                    alt="امضای خریدار" 
                    className="max-h-24 max-w-full object-contain mx-auto filter drop-shadow-xs" 
                  />
                  <div className="text-[9px] text-emerald-700 font-mono mt-1 flex items-center justify-center gap-1">
                    <ShieldCheck className="w-3 h-3" />
                    <span>تایید الکترونیکی در {toPersianDigits(new Date(signature.signed_at).toLocaleDateString('fa-IR'))}</span>
                  </div>
                </div>
              ) : (
                <div className="border-b border-dashed border-slate-300 w-48 mx-auto py-6 text-slate-400 text-[11px]">
                  {!hasSignature ? (
                    <button
                      type="button"
                      onClick={() => setShowSignModal(true)}
                      className="px-3 py-1.5 bg-blue-50 text-blue-700 hover:bg-blue-100 rounded-xl font-bold border border-blue-200 transition-colors cursor-pointer no-print"
                    >
                      ثبت امضا روی این سند
                    </button>
                  ) : (
                    <span>امضای مشتری</span>
                  )}
                </div>
              )}
            </div>

            <div className="text-[10px] text-slate-400">
              نام و امضای خریدار / نماینده قانونی
            </div>
          </div>

          {/* Vendor Stamp & Signature Area */}
          <div className="border border-slate-200 rounded-2xl p-4 bg-slate-50/50 flex flex-col justify-between min-h-[160px]">
            <div>
              <span className="font-bold text-slate-800 block mb-1">
                مهر رسمی و امضای صادرکننده
              </span>
              <span className="text-[10px] text-slate-400">
                {settings.name || 'شرکت هابینو'}
              </span>
            </div>

            <div className="my-2 flex items-center justify-center">
              {showSignature && activeSignatureUrl && signature?.signer_role !== 'client' ? (
                <div className="relative inline-block">
                  <img 
                    src={activeSignatureUrl} 
                    alt="امضای صادرکننده" 
                    className="max-h-24 max-w-full object-contain mx-auto filter drop-shadow-xs" 
                  />
                  <div className="text-[9px] text-blue-700 font-mono mt-1 flex items-center justify-center gap-1">
                    <ShieldCheck className="w-3 h-3" />
                    <span>امضای معتبر رسمی - تایید اصالت</span>
                  </div>
                </div>
              ) : showSignature ? (
                <div className="inline-block px-5 py-3 border-2 border-dashed border-slate-300 rounded-2xl text-[11px] text-slate-400 font-bold">
                  محل درج امضای مجاز صادرکننده
                </div>
              ) : null}
              {showStamp && safeStampUrl && (
                <img src={safeStampUrl} alt="مهر شرکت" className="max-h-20 max-w-full object-contain opacity-90" />
              )}
            </div>

            <div className="text-[10px] text-slate-400">
              شناسه یکتای سند: {token.substring(0, 16)}...
            </div>
          </div>
        </div>

        {/* Footer Cryptographic Seal */}
        <div className="pt-4 border-t border-slate-100 text-[10px] text-slate-400 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1 font-mono">
            <ShieldCheck className="w-3.5 h-3.5 text-blue-600" />
            <span>گواهی اصالت الکترونیکی هابینو • توکن امن: {token}</span>
          </div>
          <div>
            تولید شده توسط سامانه ابری هابینو حسابداری • استاندارد اعتبارسنجی اسناد تجاری
          </div>
        </div>
      </div>

      {/* Online Signature Canvas Modal */}
      {showSignModal && (
        <PhysicalSignatureCanvas
          invoiceNumber={invoice.invoiceNumber}
          defaultSignerName={invoice.clientName || ''}
          defaultSignerRole="client"
          isSubmitting={isSubmittingSignature}
          title="تایید و امضای آنلاین پیش‌فاکتور توسط خریدار"
          onCancel={() => setShowSignModal(false)}
          onSave={handleClientSign}
        />
      )}
    </div>
  );
};
