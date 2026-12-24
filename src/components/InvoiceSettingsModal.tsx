import React, { useState, useMemo, useRef, useCallback, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useAccounting } from '../lib/store';
import { InvoiceTemplate, InvoiceDesignConfig, Invoice } from '../types';
import { InvoicePreview } from './InvoicePreview';
import {
  Palette,
  Check,
  Type,
  FileCheck2,
  Sliders,
  Save,
  RotateCcw,
  Loader2,
  X,
  Printer,
  Upload,
  Trash2
} from 'lucide-react';
import { compressImageToPngDataUrl } from '../lib/imageAssets';
import { InvoiceTemplateThumbnail } from './common/InvoiceTemplateThumbnail';

type InvoiceBrandAssets = Pick<import('../types').CompanySettings, 'logoUrl' | 'stampUrl' | 'signatureUrl'>;

export const TEMPLATE_METADATA: Record<InvoiceTemplate, {
  name: string;
  enName: string;
  tagline: string;
  previewBg: string;
  accent: string;
  recommendedFor: string;
  previewSnippet: string;
}> = {
  professional: {
    name: 'حرفه‌ای شرکتی (Professional)',
    enName: 'Professional',
    tagline: 'ساختار رسمی دو ستونه با جداول و سربرگ معتبر اداری',
    previewBg: 'bg-blue-50 border-blue-200',
    accent: '#1d4ed8',
    recommendedFor: 'شرکت‌های مهندسی، پیمانکاری و طرف‌های قرارداد دولتی',
    previewSnippet: 'جدول کامل ارزش افزوده و تخفیف + بارکد + دو ستون خریدار/فروشنده'
  },
  modern: {
    name: 'مدرن نوین (Modern Clean)',
    enName: 'Modern',
    tagline: 'طراحی مینیمال و شیک با نوار هدر گرادینت و تایپوگرافی برجسته',
    previewBg: 'bg-indigo-50 border-indigo-200',
    accent: '#4f46e5',
    recommendedFor: 'استارتاپ‌ها، فریلنسرها و ارائه‌دهندگان خدمات دیجیتال',
    previewSnippet: 'هدر رنگی با گوشه‌های نرم + کارت‌های مینیمال + جدول خطی'
  },
  minimal: {
    name: 'مینیمال سریع (Minimal Simple)',
    enName: 'Minimal',
    tagline: 'ساده، بدون کادربندی‌های سنگین و فوق‌العاده خوانا برای مصرف کم‌جوهر',
    previewBg: 'bg-slate-50 border-slate-200',
    accent: '#0f172a',
    recommendedFor: 'کسب‌وکارهای آسانگیر، ارائه‌دهندگان خدمات روزمره و چاپ فوری',
    previewSnippet: 'ساختار فوق‌العاده سبک، مصرف بهینه جوهر پرینتر و فونت عددی خوانا'
  },
  classic: {
    name: 'کلاسیک بازار (Classic Commerce)',
    enName: 'Classic',
    tagline: 'فاکتور سنتی بازار با کادربندی دوبل و تفکیک واضح بدهکار/بستانکار',
    previewBg: 'bg-amber-50 border-amber-200',
    accent: '#b45309',
    recommendedFor: 'بازرگانی، عمده‌فروشی، توزیع و فروشگاه‌های فیزیکی',
    previewSnippet: 'خطوط مشبک سنتی تجاری + سربرگ تشریفاتی + فرمت استاندارد فاکتور فروشگاهی'
  },
  executive: {
    name: 'امپریال مدیریتی (Executive)',
    enName: 'Executive',
    tagline: 'سربرگ سرمه‌ای و جزئیات طلایی برای ارائه‌ای رسمی و ممتاز',
    previewBg: 'bg-slate-100 border-slate-300',
    accent: '#b08d57',
    recommendedFor: 'شرکت‌های مدیریتی، مشاوره‌ای و قراردادهای سطح بالا',
    previewSnippet: 'سربرگ سرمه‌ای با نشان طلایی و چیدمان خلوت اطلاعات سند'
  },
  atelier: {
    name: 'آتلیه گرم (Atelier)',
    enName: 'Atelier',
    tagline: 'زمینه عاجی و ترکیب رنگ گرم برای برندهای خلاق و خدمات ممتاز',
    previewBg: 'bg-rose-50 border-rose-200',
    accent: '#9f3a52',
    recommendedFor: 'استودیوهای طراحی، مزون‌ها و کسب‌وکارهای خلاق',
    previewSnippet: 'پس‌زمینه گرم، قاب ظریف و جزئیات رنگی کنترل‌شده'
  },
  nordic: {
    name: 'نوردیک آرام (Nordic)',
    enName: 'Nordic',
    tagline: 'چیدمان روشن و خلوت با نشانه‌های سبزآبی و خطوط نرم',
    previewBg: 'bg-teal-50 border-teal-200',
    accent: '#0f766e',
    recommendedFor: 'فناوری، سلامت و ارائه‌دهندگان خدمات مدرن',
    previewSnippet: 'سربرگ سبک، جدول خلوت و کارت‌های روشن و خوانا'
  },
  ledger: {
    name: 'دفتر رسمی و تراز (Ledger)',
    enName: 'Ledger',
    tagline: 'ساختار رسمی دو ستونه فروشنده/خریدار با جدول مشبک و باکس تراز بازرگانی',
    previewBg: 'bg-slate-50 border-slate-300',
    accent: '#1e3a8a',
    recommendedFor: 'شرکت‌های بازرگانی، تولیدی و فاکتورهای رسمی حسابرسی',
    previewSnippet: 'جدول کامل فروشنده و خریدار + ستون‌های خط‌کشی‌شده + تراز رسمی'
  },
  studio: {
    name: 'استودیویی مجله‌ای (Studio)',
    enName: 'Editorial Studio',
    tagline: 'سربرگ نامتقارن معاصر با شماره‌گذاری درشت و بلوک جمع کل پرکنتراست',
    previewBg: 'bg-zinc-50 border-zinc-300',
    accent: '#111827',
    recommendedFor: 'آژانس‌های خلاق، معماران، مشاوران و برندهای مدرن',
    previewSnippet: 'چیدمان نامتقارن + نوار تیره جمع نهایی + تایپوگرافی مدرن'
  }
};

export const COLOR_PALETTES = [
  { id: 'habino-teal', label: 'فیروزه‌ای اصیل هابینو', hex: '#0F766E' },
  { id: 'burnt-orange', label: 'نارنجی پخته (مدرن)', hex: '#EA580C' },
  { id: 'habino-amber', label: 'کهربایی طلایی', hex: '#F59E0B' },
  { id: 'charcoal-slate', label: 'ذغالی گرافیت مینیمال', hex: '#334155' },
  { id: 'blue', label: 'آبی سرمه‌ای سازمانی', hex: '#1e40af' },
  { id: 'emerald', label: 'سبز زمردی مالی', hex: '#047857' },
  { id: 'indigo', label: 'نیلی مدرن فناوری', hex: '#4338ca' },
  { id: 'slate', label: 'سیاه گرافیت', hex: '#0f172a' },
  { id: 'rose', label: 'یاقوتی تشریفاتی', hex: '#be123c' },
  { id: 'amber', label: 'طلایی کلاسیک', hex: '#b45309' },
  { id: 'violet', label: 'بنفش رویال سلطنتی', hex: '#6d28d9' }
];

export const FONT_OPTIONS: Array<{ id: 'vazir' | 'iranyekan' | 'serif' | 'mono'; label: string; desc: string }> = [
  { id: 'vazir', label: 'وزیرمتن (Vazirmatn)', desc: 'قلم استاندارد، خوانا و بدون زائده برای مانیتور و کاغذ' },
  { id: 'iranyekan', label: 'یکان شرکتی (Modern Sans)', desc: 'قلم مدرن مناسب برندهای معاصر و طراحی‌های مینیمال' },
  { id: 'serif', label: 'نسخ رسمی (Formal Serif)', desc: 'رسمی و اداری، مناسب اسناد سنتی و حقوقی' },
  { id: 'mono', label: 'فنی مونو (Monospace)', desc: 'قلم عددی دقیق برای کدهای کالا و محاسبات مهندسی' }
];

interface InvoiceSettingsModalProps {
  onClose: () => void;
  currentTemplate?: InvoiceTemplate;
  currentDesign?: InvoiceDesignConfig;
  sourceInvoice?: Invoice | null;
  onSave?: (template: InvoiceTemplate, design: InvoiceDesignConfig, invoiceNote?: string, invoiceTerms?: string, brandAssets?: InvoiceBrandAssets) => Promise<void> | void;
  onPrintReady?: (print: () => void) => void;
  title?: string;
}

export const InvoiceSettingsModal: React.FC<InvoiceSettingsModalProps> = ({
  onClose,
  currentTemplate,
  currentDesign,
  sourceInvoice,
  onSave,
  onPrintReady,
  title = 'شخصی‌سازی و تنظیمات قالب فاکتور'
}) => {
  const { settings, updateSettings, clients } = useAccounting();
  const samplePrintRef = useRef<(() => void) | null>(null);
  const registerSamplePrinter = useCallback((print: () => void) => {
    samplePrintRef.current = print;
  }, []);
  const logoInputRef = useRef<HTMLInputElement>(null);
  const stampInputRef = useRef<HTMLInputElement>(null);
  const signatureInputRef = useRef<HTMLInputElement>(null);
  const [brandAssets, setBrandAssets] = useState<InvoiceBrandAssets>({
    logoUrl: settings.logoUrl || '',
    stampUrl: settings.stampUrl || '',
    signatureUrl: settings.signatureUrl || ''
  });
  const [assetError, setAssetError] = useState<string | null>(null);
  const [isProcessingAsset, setIsProcessingAsset] = useState(false);

  const [selectedTemplate, setSelectedTemplate] = useState<InvoiceTemplate>(
    currentTemplate || settings.defaultInvoiceTemplate || 'professional'
  );

  const [invoiceNote, setInvoiceNote] = useState<string>((sourceInvoice?.notes ?? settings.invoiceNote) || '');
  const [invoiceTerms, setInvoiceTerms] = useState<string>((sourceInvoice?.terms ?? settings.invoiceTerms) || '');

  const [design, setDesign] = useState<InvoiceDesignConfig>({
    primaryColor: currentDesign?.primaryColor || currentDesign?.accentColor || settings.defaultInvoiceDesign?.primaryColor || settings.defaultInvoiceDesign?.accentColor || '#1e40af',
    fontFamily: currentDesign?.fontFamily || settings.defaultInvoiceDesign?.fontFamily || 'vazir',
    showLogo: currentDesign?.showLogo ?? settings.defaultInvoiceDesign?.showLogo ?? true,
    showStamp: currentDesign?.showStamp ?? settings.defaultInvoiceDesign?.showStamp ?? true,
    showSignature: currentDesign?.showSignature ?? settings.defaultInvoiceDesign?.showSignature ?? true,
    showWatermark: currentDesign?.showWatermark ?? settings.defaultInvoiceDesign?.showWatermark ?? true,
    showTaxColumn: currentDesign?.showTaxColumn ?? settings.defaultInvoiceDesign?.showTaxColumn ?? true,
    showDiscountColumn: currentDesign?.showDiscountColumn ?? settings.defaultInvoiceDesign?.showDiscountColumn ?? true,
    showPreviousBalance: currentDesign?.showPreviousBalance ?? settings.defaultInvoiceDesign?.showPreviousBalance ?? true,
    defaultPaperFormat: currentDesign?.defaultPaperFormat || settings.defaultInvoiceDesign?.defaultPaperFormat || 'a4',
    secondaryThermalFormat: currentDesign?.secondaryThermalFormat || settings.defaultInvoiceDesign?.secondaryThermalFormat || 'thermal_80',
    headerTitle: currentDesign?.headerTitle || settings.defaultInvoiceDesign?.headerTitle || '',
    notesTitle: String(currentDesign?.notesTitle || settings.defaultInvoiceDesign?.notesTitle || 'توضیحات:').replace(/و\s*شرایط\s*تسویه/g, '').trim() || 'توضیحات:',
    signatureSignerTitle: currentDesign?.signatureSignerTitle || settings.defaultInvoiceDesign?.signatureSignerTitle || 'مهر و امضای مجاز صادرکننده'
  });

  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    const previousHtmlOverflow = document.documentElement.style.overflow;
    const previousBodyOverflow = document.body.style.overflow;
    const previousOverscrollBehaviorY = document.documentElement.style.overscrollBehaviorY;
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overscrollBehaviorY = 'none';
    return () => {
      document.documentElement.style.overflow = previousHtmlOverflow;
      document.body.style.overflow = previousBodyOverflow;
      document.documentElement.style.overscrollBehaviorY = previousOverscrollBehaviorY;
    };
  }, []);

  const handleAssetFileChange = async (
    field: keyof InvoiceBrandAssets,
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setAssetError(null);
    setIsProcessingAsset(true);
    try {
      const dataUrl = await compressImageToPngDataUrl(file);
      setBrandAssets(current => ({ ...current, [field]: dataUrl }));
    } catch (error) {
      setAssetError(error instanceof Error ? error.message : 'بارگذاری تصویر ناموفق بود.');
    } finally {
      setIsProcessingAsset(false);
    }
  };

  // Generate a live mock invoice reflecting the selected template and design
  const sampleInvoiceForPreview: Invoice = useMemo(() => {
    if (sourceInvoice) {
      return {
        ...sourceInvoice,
        template: selectedTemplate,
        designConfig: design
      };
    }

    const firstClient = clients[0];
    const hasTax = design.showTaxColumn ?? true;
    const taxRate = hasTax ? (settings.defaultTaxRate || 10) : 0;

    const item1Qty = 1;
    const item1Price = 28000000;
    const item1Disc = 1000000;
    const item1Base = (item1Qty * item1Price) - item1Disc;
    const item1Tax = item1Base * (taxRate / 100);
    const item1Total = item1Base + item1Tax;

    const item2Qty = 2;
    const item2Price = 4500000;
    const item2Disc = 0;
    const item2Base = (item2Qty * item2Price) - item2Disc;
    const item2Tax = item2Base * (taxRate / 100);
    const item2Total = item2Base + item2Tax;

    const subtotal = (item1Qty * item1Price) + (item2Qty * item2Price);
    const totalDiscount = item1Disc + item2Disc;
    const totalTax = item1Tax + item2Tax;
    const grandTotal = (subtotal - totalDiscount) + totalTax;

    return {
      id: 'mock-preview-inv',
      invoiceNumber: '1042',
      clientId: firstClient?.id || 'c1',
      clientName: firstClient?.name || 'مشتری نمونه',
      type: 'sale',
      status: 'paid',
      template: selectedTemplate,
      designConfig: design,
      date: new Date().toLocaleDateString('fa-IR'),
      dueDate: '۱۴۰۳/۰۷/۱۵',
      items: [
        {
          id: 'item-demo-1',
          itemId: 'i1',
          description: 'پیاده‌سازی ماژول مدیریت اسناد و فاکتورهای رسمی هابینو',
          quantity: item1Qty,
          unitPrice: item1Price,
          discount: item1Disc,
          taxRate,
          total: item1Total
        },
        {
          id: 'item-demo-2',
          itemId: 'i2',
          description: 'پشتیبانی فنی و استقرار نسخه سرور اختصاصی',
          quantity: item2Qty,
          unitPrice: item2Price,
          discount: item2Disc,
          taxRate,
          total: item2Total
        }
      ],
      subtotal,
      totalDiscount,
      totalTax,
      grandTotal,
      amountPaid: grandTotal,
      remainingAmount: 0,
      previousBalance: 5000000,
      totalDebt: 5000000,
      notes: invoiceNote.trim() || settings.invoiceNote || 'این فاکتور جهت پیش‌نمایش قالب صادر گردیده و طراحی انتخابی شما را نشان می‌دهد.',
      terms: invoiceTerms.trim() || settings.invoiceTerms || 'کلیه خدمات تا ۱۲ ماه پس از استقرار مشمول گارانتی و پشتیبانی کامل می‌باشند.'
    };
  }, [selectedTemplate, design, clients, settings.defaultTaxRate, invoiceNote, invoiceTerms, settings.invoiceNote, settings.invoiceTerms]);

  const handleSave = async () => {
    setIsSaving(true);
    setSaveError(null);
    try {
      if (onSave) {
        await onSave(selectedTemplate, design, invoiceNote.trim(), invoiceTerms.trim(), brandAssets);
      } else {
        await updateSettings({
          defaultInvoiceTemplate: selectedTemplate,
          defaultInvoiceDesign: design,
          invoiceNote: invoiceNote.trim(),
          invoiceTerms: invoiceTerms.trim(),
          ...brandAssets
        });
      }

      onClose();
    } catch (err) {
      console.error('[InvoiceSettingsModal] Save error:', err);
      setSaveError(err instanceof Error ? err.message : 'خطا در اعمال و ذخیره تنظیمات قالب فاکتور. لطفاً مجدداً امتحان کنید.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleResetDefaults = () => {
    setSelectedTemplate('professional');
    setDesign({
      primaryColor: '#1e40af',
      fontFamily: 'vazir',
      showLogo: true,
      showStamp: true,
      showSignature: true,
      showWatermark: true,
      showTaxColumn: true,
      showDiscountColumn: true,
      defaultPaperFormat: 'a4',
      secondaryThermalFormat: 'thermal_80',
      headerTitle: '',
      notesTitle: 'توضیحات:',
      signatureSignerTitle: 'مهر و امضای مجاز صادرکننده'
    });
  };

  const modalContent = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="استودیوی طراحی فاکتور"
      className="fixed inset-0 bg-[var(--habino-canvas)] text-[var(--habino-ink)] z-[200] flex flex-col no-print"
      id="habino-invoice-settings-modal"
      style={{ zIndex: 99999 }}
    >
      <header className="shrink-0 border-b border-[var(--habino-border)] bg-[var(--habino-surface)] px-4 py-3 sm:px-6 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-[var(--habino-brand-soft)] text-[var(--habino-brand)] flex items-center justify-center">
            <Palette className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-sm font-bold text-[var(--habino-ink)]">{title}</h1>
            <p className="text-[11px] text-[var(--habino-ink-muted)]">تنظیمات و پیش‌نمایش زنده فاکتور</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={handleResetDefaults} disabled={isSaving || isProcessingAsset}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[var(--habino-ink)] border border-[var(--habino-border)] rounded-xl hover:bg-[var(--habino-surface-secondary)] disabled:opacity-50 cursor-pointer">
            <RotateCcw className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">بازگردانی پیش‌فرض</span>
          </button>
          <button type="button" onClick={() => samplePrintRef.current?.()} disabled={isSaving || isProcessingAsset}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[var(--habino-ink)] border border-[var(--habino-border)] rounded-xl hover:bg-[var(--habino-surface-secondary)] disabled:opacity-50 cursor-pointer">
            <Printer className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">چاپ نمونه</span>
          </button>
          {saveError && <span role="alert" className="max-w-40 text-[10px] text-rose-500 sm:max-w-56 sm:text-xs">{saveError}</span>}
          <button type="button" onClick={handleSave} disabled={isSaving || isProcessingAsset}
            id="save-invoice-customization-btn"
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-[var(--habino-brand-ink)] bg-[var(--habino-brand)] rounded-xl hover:bg-[var(--habino-brand-hover)] disabled:opacity-60 cursor-pointer">
            {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            <span>{isSaving ? 'در حال ذخیره...' : 'ذخیره تغییرات'}</span>
          </button>
          <button type="button" onClick={onClose} disabled={isSaving} aria-label="بستن استودیو"
            className="p-2 text-[var(--habino-ink-muted)] rounded-xl hover:bg-[var(--habino-surface-secondary)] disabled:opacity-50 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      </header>

      <div className="flex-1 min-h-0 grid grid-cols-1 grid-rows-[minmax(0,1fr)_minmax(0,1fr)] lg:grid-rows-1 lg:grid-cols-[minmax(350px,0.85fr)_minmax(0,1.15fr)]">
        <section className="min-h-0 overflow-y-auto p-4 sm:p-6 space-y-6 bg-[var(--habino-surface)]" aria-label="تنظیمات فاکتور">
              {/* 1. Template Choice Cards */}
              <div className="space-y-3">
                <div className="flex items-center">
                  <label className="text-xs font-bold text-[var(--habino-ink)] flex items-center gap-1.5">
                    <FileCheck2 className="w-4 h-4 text-[var(--habino-brand)]" />
                    انتخاب یکی از ۹ قالب استاندارد هابینو:
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  {(Object.keys(TEMPLATE_METADATA) as InvoiceTemplate[]).map(tmplKey => {
                    const meta = TEMPLATE_METADATA[tmplKey];
                    const isSelected = selectedTemplate === tmplKey;
                    return (
                      <div
                        key={tmplKey}
                        onClick={() => setSelectedTemplate(tmplKey)}
                        className={`p-4 rounded-2xl border-2 text-right cursor-pointer transition-all ${
                          isSelected
                            ? 'border-[var(--habino-brand)] bg-[var(--habino-brand-soft)] shadow-xs'
                            : 'border-[var(--habino-border)] hover:border-[var(--habino-brand)]/40 bg-[var(--habino-surface)]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2 mb-2.5">
                          <div>
                            <div className="flex items-center gap-2">
                              <h4 className="text-xs font-bold text-[var(--habino-ink)]">{meta.name}</h4>
                            </div>
                            <p className="text-[11px] text-[var(--habino-ink-muted)] mt-1 leading-relaxed">{meta.tagline}</p>
                          </div>
                          {isSelected && (
                            <div className="w-5 h-5 rounded-full bg-[var(--habino-brand)] text-[var(--habino-brand-ink)] flex items-center justify-center shrink-0">
                              <Check className="w-3.5 h-3.5" />
                            </div>
                          )}
                        </div>

                        <InvoiceTemplateThumbnail template={tmplKey} primaryColor={design.primaryColor || '#1e40af'} />
                        <div className="mt-2 flex items-center justify-between text-[10px]">
                          <span className="text-[var(--habino-ink-muted)] font-medium truncate max-w-[200px]">{meta.previewSnippet}</span>
                          <span className="px-2 py-0.5 rounded-md bg-[var(--habino-surface-secondary)] text-[var(--habino-ink-muted)] font-mono text-[9px]">{meta.enName}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* 2. Color Palette */}
              <div className="space-y-3 pt-2 border-t border-[var(--habino-border)]">
                <label className="text-xs font-bold text-[var(--habino-ink)] flex items-center gap-1.5">
                  <Palette className="w-4 h-4 text-[var(--habino-brand)]" />
                  رنگ برجسته سازمانی (Brand Accent Color):
                </label>
                <div className="flex flex-wrap items-center gap-2.5">
                  {COLOR_PALETTES.map(col => {
                    const isSelected = design.primaryColor?.toLowerCase() === col.hex.toLowerCase();
                    return (
                      <button
                        key={col.id}
                        type="button"
                        onClick={() => setDesign(prev => ({ ...prev, primaryColor: col.hex }))}
                        className={`flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-medium transition-all cursor-pointer ${
                          isSelected
                            ? 'border-[var(--habino-brand)] bg-[var(--habino-brand)] text-[var(--habino-brand-ink)] shadow-xs'
                            : 'border-[var(--habino-border)] bg-[var(--habino-surface)] text-[var(--habino-ink)] hover:bg-[var(--habino-surface-secondary)]'
                        }`}
                      >
                        <span
                          className="w-3.5 h-3.5 rounded-full inline-block border border-black/15"
                          style={{ backgroundColor: col.hex }}
                        />
                        <span>{col.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

                <div className="space-y-3 pt-2 border-t border-[var(--habino-border)]">
                  <h2 className="text-xs font-bold text-[var(--habino-ink)]">لوگو، مهر و امضای سازمانی</h2>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {([
                      { field: 'logoUrl', label: 'لوگو', input: logoInputRef },
                      { field: 'stampUrl', label: 'مهر', input: stampInputRef },
                      { field: 'signatureUrl', label: 'امضا', input: signatureInputRef }
                    ] as const).map(asset => (
                      <div key={asset.field} className="min-w-0 rounded-xl border border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] p-3">
                        <p className="mb-2 text-xs font-semibold text-[var(--habino-ink)]">{asset.label}</p>
                        {brandAssets[asset.field] ? (
                          <img src={brandAssets[asset.field]} alt={`${asset.label} سازمانی`} className="mb-2 h-16 w-full rounded-lg bg-white p-1 object-contain" />
                        ) : (
                          <div className="mb-2 flex h-16 items-center justify-center rounded-lg border border-dashed border-[var(--habino-border)] text-[11px] text-[var(--habino-ink-muted)]">تصویری انتخاب نشده</div>
                        )}
                        <input
                          ref={asset.input}
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/svg+xml"
                          className="hidden"
                          onChange={event => void handleAssetFileChange(asset.field, event)}
                        />
                        <div className="flex gap-2">
                          <button type="button" onClick={() => asset.input.current?.click()} disabled={isProcessingAsset}
                            className="inline-flex min-w-0 flex-1 items-center justify-center gap-1 rounded-lg border border-[var(--habino-border)] bg-[var(--habino-surface)] px-2 py-1.5 text-[10px] font-semibold text-[var(--habino-ink)] hover:bg-[var(--habino-brand-soft)] disabled:opacity-50 cursor-pointer">
                            <Upload className="h-3 w-3" />
                            {brandAssets[asset.field] ? 'جایگزینی' : 'بارگذاری'}
                          </button>
                          {brandAssets[asset.field] && (
                            <button type="button" onClick={() => setBrandAssets(current => ({ ...current, [asset.field]: '' }))}
                              aria-label={`حذف ${asset.label}`}
                              className="rounded-lg border border-[var(--habino-border)] bg-[var(--habino-surface)] p-1.5 text-[var(--habino-ink-muted)] hover:text-rose-500 cursor-pointer">
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                  {assetError && <p role="alert" className="text-xs font-semibold text-rose-500">{assetError}</p>}
                </div>

              {/* 3. Typography */}
              <div className="space-y-3 pt-2 border-t border-[var(--habino-border)]">
                <label className="text-xs font-bold text-[var(--habino-ink)] flex items-center gap-1.5">
                  <Type className="w-4 h-4 text-[var(--habino-brand)]" />
                  قلم و تایپوگرافی متن فاکتور:
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {FONT_OPTIONS.map(font => (
                    <label
                      key={font.id}
                      className={`p-3 rounded-xl border flex items-start gap-3 cursor-pointer transition-colors ${
                        design.fontFamily === font.id
                          ? 'border-[var(--habino-brand)] bg-[var(--habino-brand-soft)]'
                          : 'border-[var(--habino-border)] bg-[var(--habino-surface)] hover:bg-[var(--habino-surface-secondary)]'
                      }`}
                    >
                      <input
                        type="radio"
                        name="fontFamily"
                        checked={design.fontFamily === font.id}
                        onChange={() => setDesign(prev => ({ ...prev, fontFamily: font.id }))}
                        className="mt-0.5 accent-[var(--habino-brand)]"
                      />
                      <div>
                        <div className="text-xs font-bold text-[var(--habino-ink)]">{font.label}</div>
                        <div className="text-[10px] text-[var(--habino-ink-muted)] mt-0.5">{font.desc}</div>
                      </div>
                    </label>
                  ))}
                </div>
              </div>

              {/* 4. Display Toggles */}
              <div className="space-y-3 pt-2 border-t border-[var(--habino-border)]">
                <label className="text-xs font-bold text-[var(--habino-ink)] flex items-center gap-1.5">
                  <Sliders className="w-4 h-4 text-[var(--habino-brand)]" />
                  اجزای نمایشی و اعتباری فاکتور:
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
                  <label className="flex items-center gap-2 p-2.5 bg-[var(--habino-surface-secondary)] rounded-xl border border-[var(--habino-border)] cursor-pointer hover:bg-[var(--habino-brand-soft)]">
                    <input
                      type="checkbox"
                      checked={design.showLogo}
                      onChange={e => setDesign(prev => ({ ...prev, showLogo: e.target.checked }))}
                      className="rounded accent-[var(--habino-brand)]"
                    />
                    <span className="font-semibold text-[var(--habino-ink)]">نمایش لوگوی شرکت</span>
                  </label>

                  <label className="flex items-center gap-2 p-2.5 bg-[var(--habino-surface-secondary)] rounded-xl border border-[var(--habino-border)] cursor-pointer hover:bg-[var(--habino-brand-soft)]">
                    <input
                      type="checkbox"
                      checked={design.showStamp}
                      onChange={e => setDesign(prev => ({ ...prev, showStamp: e.target.checked }))}
                      className="rounded accent-[var(--habino-brand)]"
                    />
                    <span className="font-semibold text-[var(--habino-ink)]">نمایش کادر مهر</span>
                  </label>

                  <label className="flex items-center gap-2 p-2.5 bg-[var(--habino-surface-secondary)] rounded-xl border border-[var(--habino-border)] cursor-pointer hover:bg-[var(--habino-brand-soft)]">
                    <input
                      type="checkbox"
                      checked={design.showSignature}
                      onChange={e => setDesign(prev => ({ ...prev, showSignature: e.target.checked }))}
                      className="rounded accent-[var(--habino-brand)]"
                    />
                    <span className="font-semibold text-[var(--habino-ink)]">نمایش امضای مجاز</span>
                  </label>

                  <label className="flex items-center gap-2 p-2.5 bg-[var(--habino-surface-secondary)] rounded-xl border border-[var(--habino-border)] cursor-pointer hover:bg-[var(--habino-brand-soft)]">
                    <input
                      type="checkbox"
                      checked={design.showWatermark}
                      onChange={e => setDesign(prev => ({ ...prev, showWatermark: e.target.checked }))}
                      className="rounded accent-[var(--habino-brand)]"
                    />
                    <span className="font-semibold text-[var(--habino-ink)]">واترمارک وضعیت تسویه</span>
                  </label>

                  <label className="flex items-start gap-2 p-2.5 bg-[var(--habino-surface-secondary)] rounded-xl border border-[var(--habino-border)] cursor-pointer hover:bg-[var(--habino-brand-soft)]">
                    <input
                      type="checkbox"
                      checked={design.showTaxColumn}
                      onChange={e => setDesign(prev => ({ ...prev, showTaxColumn: e.target.checked }))}
                      className="rounded accent-[var(--habino-brand)] mt-0.5"
                    />
                    <div>
                      <span className="font-semibold text-[var(--habino-ink)] block text-xs">محاسبه و ستون مالیات ارزش افزوده</span>
                      <span className="text-[10px] text-[var(--habino-ink-muted)] block mt-0.5">با برداشتن تیک، مالیات در فاکتورها محاسبه نمی‌گردد</span>
                    </div>
                  </label>

                  <label className="flex items-start gap-2 p-2.5 bg-[var(--habino-surface-secondary)] rounded-xl border border-[var(--habino-border)] cursor-pointer hover:bg-[var(--habino-brand-soft)]">
                    <input
                      type="checkbox"
                      checked={design.showDiscountColumn}
                      onChange={e => setDesign(prev => ({ ...prev, showDiscountColumn: e.target.checked }))}
                      className="rounded accent-[var(--habino-brand)] mt-0.5"
                    />
                    <div>
                      <span className="font-semibold text-[var(--habino-ink)] block text-xs">ستون و اعمال تخفیف اقلام</span>
                      <span className="text-[10px] text-[var(--habino-ink-muted)] block mt-0.5">نمایش و محاسبه تخفیف در فاکتور</span>
                    </div>
                  </label>

                  <label className="flex items-start gap-2 p-2.5 bg-[var(--habino-surface-secondary)] rounded-xl border border-[var(--habino-border)] cursor-pointer hover:bg-[var(--habino-brand-soft)] col-span-2 sm:col-span-3">
                    <input
                      type="checkbox"
                      checked={design.showPreviousBalance}
                      onChange={e => setDesign(prev => ({ ...prev, showPreviousBalance: e.target.checked }))}
                      className="rounded accent-[var(--habino-brand)] mt-0.5"
                    />
                    <div>
                      <span className="font-semibold text-[var(--habino-ink)] block text-xs">قید مانده از قبل و جمع کل بدهی طرف‌حساب</span>
                      <span className="text-[10px] text-[var(--habino-ink-muted)] block mt-0.5">محاسبه و درج تراز پیشین مشتری و محاسبه جمع کل مانده بدهی نهایی در فاکتور چاپی</span>
                    </div>
                  </label>
                </div>
              </div>

              {/* 5. Custom Titles */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2 border-t border-[var(--habino-border)] text-xs">
                <div>
                  <label className="font-semibold text-[var(--habino-ink)] block mb-1">عنوان سربرگ اختصاصی (اختیاری):</label>
                  <input
                    type="text"
                    placeholder="مثال: صورت‌حساب جامع خدمات فنی و مهندسی"
                    value={design.headerTitle || ''}
                    onChange={e => setDesign(prev => ({ ...prev, headerTitle: e.target.value }))}
                    className="w-full p-2.5 bg-[var(--habino-surface-secondary)] text-[var(--habino-ink)] border border-[var(--habino-border)] rounded-xl text-xs placeholder:text-[var(--habino-ink-muted)]"
                  />
                </div>
                <div>
                  <label className="font-semibold text-[var(--habino-ink)] block mb-1">عنوان بخش توضیحات فاکتور:</label>
                  <input
                    type="text"
                    placeholder="توضیحات:"
                    value={design.notesTitle || 'توضیحات:'}
                    onChange={e => {
                      const cleaned = e.target.value.replace(/و\s*شرایط\s*تسویه/g, '').trim();
                      setDesign(prev => ({ ...prev, notesTitle: cleaned || 'توضیحات:' }));
                    }}
                    className="w-full p-2.5 bg-[var(--habino-surface-secondary)] text-[var(--habino-ink)] border border-[var(--habino-border)] rounded-xl text-xs placeholder:text-[var(--habino-ink-muted)]"
                  />
                </div>
                <div>
                  <label className="font-semibold text-[var(--habino-ink)] block mb-1">عنوان بخش امضا / تاییدیه:</label>
                  <input
                    type="text"
                    placeholder="مثال: مهر و امضای مدیر پروژه / مسئول مالی"
                    value={design.signatureSignerTitle || ''}
                    onChange={e => setDesign(prev => ({ ...prev, signatureSignerTitle: e.target.value }))}
                    className="w-full p-2.5 bg-[var(--habino-surface-secondary)] text-[var(--habino-ink)] border border-[var(--habino-border)] rounded-xl text-xs placeholder:text-[var(--habino-ink-muted)]"
                  />
                </div>
              </div>

              {/* 5.5 Paper Format & Secondary Thermal Printer */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-[var(--habino-border)] text-xs">
                <div>
                  <label className="font-semibold text-[var(--habino-ink)] block mb-1">فرمت کاغذ پیش‌فرض فاکتور:</label>
                  <select
                    value={design.defaultPaperFormat || 'a4'}
                    onChange={e => setDesign(prev => ({
                      ...prev,
                      defaultPaperFormat: e.target.value as InvoiceDesignConfig['defaultPaperFormat']
                    }))}
                    className="w-full p-2.5 bg-[var(--habino-surface-secondary)] border border-[var(--habino-border)] rounded-xl text-xs font-semibold text-[var(--habino-ink)]"
                  >
                    <option value="a4">کاغذ A4 رسمی</option>
                    <option value="a5_portrait">کاغذ A5 عمودی</option>
                    <option value="a5_landscape">کاغذ A5 افقی</option>
                    <option value="thermal_80">فیش پرینتر حرارتی ۸۰mm</option>
                    <option value="thermal_58">فیش پرینتر حرارتی ۵۸mm</option>
                  </select>
                </div>
                <div>
                  <label className="font-semibold text-[var(--habino-ink)] block mb-1">چاپ دوم (فرمت چاپگر حرارتی):</label>
                  <select
                    value={design.secondaryThermalFormat || 'thermal_80'}
                    onChange={e => setDesign(prev => ({
                      ...prev,
                      secondaryThermalFormat: e.target.value as 'thermal_80' | 'thermal_58'
                    }))}
                    className="w-full p-2.5 bg-[var(--habino-surface-secondary)] border border-[var(--habino-border)] rounded-xl text-xs font-semibold text-[var(--habino-ink)]"
                  >
                    <option value="thermal_80">رول حرارتی ۸۰ میلی‌متری (۸۰mm)</option>
                    <option value="thermal_58">رول حرارتی ۵۸ میلی‌متری (۵۸mm)</option>
                  </select>
                </div>
              </div>

                  {/* 6. Default Invoice Notes & Settlement Terms */}
              <div className="pt-3 border-t border-[var(--habino-border)] space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold text-[var(--habino-ink)] flex items-center gap-1.5">
                    <FileCheck2 className="w-4 h-4 text-[var(--habino-brand)]" />
                    <span>متن توضیحات و شرایط پرداخت پیش‌فرض فاکتور:</span>
                  </h4>
                  <span className="text-[11px] text-[var(--habino-ink-muted)]">
                    این متون به صورت خودکار در انتهای تمام فاکتورهای جدید درج می‌شوند.
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="font-semibold text-[var(--habino-ink)]">متن یادداشت و توضیحات فاکتور:</label>
                      <button
                        type="button"
                        onClick={() => setInvoiceNote('با تشکر از حسن انتخاب و اعتماد شما. کلیه اقلام طبق مشخصات تحویل گردید.')}
                        className="text-[10px] text-[var(--habino-brand)] hover:underline cursor-pointer"
                      >
                        درج متن پیش‌فرض
                      </button>
                    </div>
                    <textarea
                      rows={3}
                      value={invoiceNote}
                      onChange={e => setInvoiceNote(e.target.value)}
                      placeholder="متن یادداشت و توضیحات پایین فاکتور..."
                      className="w-full p-2.5 bg-[var(--habino-surface-secondary)] text-[var(--habino-ink)] border border-[var(--habino-border)] rounded-xl text-xs leading-relaxed resize-y placeholder:text-[var(--habino-ink-muted)] focus:bg-[var(--habino-surface)] focus:border-[var(--habino-brand)] focus:outline-hidden"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="font-semibold text-[var(--habino-ink)]">شرایط پرداخت و تسویه حساب:</label>
                      <button
                        type="button"
                        onClick={() => setInvoiceTerms('مهلت تسویه حساب حداکثر ۱۰ روز پس از صدور صورت‌حساب می‌باشد.')}
                        className="text-[10px] text-[var(--habino-brand)] hover:underline cursor-pointer"
                      >
                        درج متن پیش‌فرض
                      </button>
                    </div>
                    <textarea
                      rows={3}
                      value={invoiceTerms}
                      onChange={e => setInvoiceTerms(e.target.value)}
                      placeholder="شرایط تسویه، شماره شبا یا قوانین فاکتور..."
                      className="w-full p-2.5 bg-[var(--habino-surface-secondary)] text-[var(--habino-ink)] border border-[var(--habino-border)] rounded-xl text-xs leading-relaxed resize-y placeholder:text-[var(--habino-ink-muted)] focus:bg-[var(--habino-surface)] focus:border-[var(--habino-brand)] focus:outline-hidden"
                    />
                  </div>
                </div>
              </div>
        </section>

        <section className="min-h-0 min-w-0 flex flex-col overflow-hidden border-t lg:border-t-0 lg:border-r border-[var(--habino-border)] bg-[var(--habino-canvas)]" aria-label="پیش‌نمایش زنده فاکتور">
          <InvoicePreview
            invoice={sampleInvoiceForPreview}
            onClose={onClose}
            onPrintReady={registerSamplePrinter}
            brandAssets={brandAssets}
            isInline={true}
          />
        </section>
      </div>
    </div>
  );

  // انتقال مودال تنظیمات به صورت پرتال روی document.body با z-[90] تا همواره بالای پیش‌نمایش فاکتور (z-50) قرار گیرد
  if (typeof document !== 'undefined' && document.body) {
    return createPortal(modalContent, document.body);
  }

  return modalContent;
};
