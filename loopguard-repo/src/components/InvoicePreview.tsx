import React, { useRef, useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import html2canvas from 'html2canvas-pro';
import { jsPDF } from 'jspdf';
import { Invoice, InvoiceDesignConfig, InvoiceTemplate } from '../types';
import { useAccounting } from '../lib/store';
import { formatCurrency, toPersianDigits } from '../lib/currencyUtils';
import { calculateItemTotal, resolveInvoiceFinancialSummary } from '../lib/calculations';
import { InvoiceSettingsModal } from './InvoiceSettingsModal';
import { 
  Printer, 
  X, 
  Sliders, 
  FileDown, 
  Image, 
  Loader2, 
  Check, 
  AlertCircle,
  Trash2,
  FileText,
  CreditCard,
  FileSpreadsheet,
  PenTool,
  Share2,
  ShieldCheck,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Maximize2,
  Minimize2,
  Receipt,
  Download,
  MessageSquareText
} from 'lucide-react';
import { buildSafeExportFilename, downloadBlobFile, exportSingleInvoiceToCsv } from '../lib/exportUtils';
import { ModalPortal } from './common/ModalPortal';
import { PhysicalSignatureCanvas, SignatureDataPayload } from './PhysicalSignatureCanvas';
import { ShareInvoiceModal } from './ShareInvoiceModal';
import { uploadAndRecordSignature } from '../lib/signatureService';
import { getSupabaseConfig, getSupabaseClient } from '../lib/supabase';
import { getClientBalanceBeforeInvoice } from '../lib/clientLedger';
import { getInvoiceBalanceDelta } from '../lib/invoiceBalance';
import { formatDocumentTime } from '../lib/documentTime';
import { sanitizeInvoiceImageUrl } from '../lib/imageAssets';
import { getInvoiceHeaderTextColor, getModernInvoiceHeaderPalette } from '../lib/invoiceHeaderTextColor';
import { getInvoiceItemColumnWidths } from '../lib/invoiceItemColumnWidths';
import { HabinoBrandLogo } from './common/HabinoBrandLogo';
import { DocumentNotesPanel } from './DocumentNotesPanel';

export type PaperFormat = 'a4' | 'a5_portrait' | 'a5_landscape' | 'thermal_80' | 'thermal_58';

const isInvoiceTemplate = (value: string): value is InvoiceTemplate =>
  value === 'professional' ||
  value === 'modern' ||
  value === 'minimal' ||
  value === 'classic' ||
  value === 'executive' ||
  value === 'atelier' ||
  value === 'nordic' ||
  value === 'ledger' ||
  value === 'studio';

interface InvoicePreviewProps {
  invoice: Invoice;
  onClose: () => void;
  onOpenCustomizer?: () => void;
  onPrintReady?: (print: () => void) => void;
  brandAssets?: { logoUrl?: string; stampUrl?: string; signatureUrl?: string };
  onDelete?: () => void;
  isInline?: boolean;
}

export const InvoicePreview: React.FC<InvoicePreviewProps> = ({ 
  invoice: initialInvoice, 
  onClose, 
  onOpenCustomizer,
  onPrintReady,
  brandAssets,
  onDelete,
  isInline = false
}) => {
  const { settings: savedSettings, clients, accountingEntries, updateInvoice, activeTenantId, currentUser, canAccessModule } = useAccounting();
  const settings = brandAssets ? { ...savedSettings, ...brandAssets } : savedSettings;
  const printRef = useRef<HTMLDivElement>(null);
  const previewViewportRef = useRef<HTMLDivElement>(null);
  const previewControlsRef = useRef<HTMLDivElement>(null);
  const previewDragRef = useRef<{ pointerId: number; startX: number; startY: number; originX: number; originY: number } | null>(null);
  const [previewScale, setPreviewScale] = useState<number>(1);
  const [previewSheetHeight, setPreviewSheetHeight] = useState<number>(0);
  const [previewOffset, setPreviewOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isPreviewDragging, setIsPreviewDragging] = useState<boolean>(false);

  const [invoice, setInvoice] = useState<Invoice>(initialInvoice);
  const [showCustomizer, setShowCustomizer] = useState<boolean>(false);
  const [showSignatureCanvas, setShowSignatureCanvas] = useState<boolean>(false);
  const [showShareModal, setShowShareModal] = useState<boolean>(false);
  const [showDocumentNotes, setShowDocumentNotes] = useState(false);
  const [isSavingSignature, setIsSavingSignature] = useState<boolean>(false);
  const [isPrintPortalReady, setIsPrintPortalReady] = useState<boolean>(() =>
    !isInline &&
    typeof document !== 'undefined' &&
    (document.body.classList.contains('habino-print-active') ||
      document.body.classList.contains('is-printing-invoice'))
  );

  useEffect(() => {
    setInvoice(initialInvoice);
  }, [initialInvoice]);

  const handleSaveSignature = async (payload: SignatureDataPayload) => {
    setIsSavingSignature(true);
    try {
      const result = await uploadAndRecordSignature({
        invoiceId: invoice.id,
        invoiceNumber: invoice.invoiceNumber,
        blob: payload.blob,
        dataUrl: payload.dataUrl,
        signerName: payload.signerName,
        signerRole: payload.signerRole,
        signerNationalId: payload.signerNationalId,
        tenantId: activeTenantId || 'tenant-main',
        signedAt: payload.signedAt,
        signatureHash: payload.signatureHash
      });

      const updatedInvoiceFields: Partial<Invoice> = {
        signatureUrl: result.signatureUrl,
        isSigned: true,
        signedAt: payload.signedAt,
        shareToken: result.shareToken,
        signatureMetadata: {
          signatureId: result.signatureRecord?.id,
          signerName: payload.signerName,
          signerRole: payload.signerRole,
          signerNationalId: payload.signerNationalId,
          signatureHash: payload.signatureHash
        }
      };

      // آپدیت ایمن و مستقیم در Supabase جهت ماندگاری ۱۰۰٪ پس از رفرش
      const config = getSupabaseConfig();
      if (config.isConfigured && config.url && config.key) {
        const supabase = getSupabaseClient();
        await supabase
          .from('invoices')
          .update({
            signature_url: result.signatureUrl,
            is_signed: true,
            signed_at: payload.signedAt,
            share_token: result.shareToken
          })
          .eq('id', invoice.id);
      }

      await updateInvoice(invoice.id, updatedInvoiceFields);
      setInvoice((prev) => ({
        ...prev,
        ...updatedInvoiceFields
      }));

      setShowSignatureCanvas(false);
      setFeedbackMsg({
        type: 'success',
        text: 'امضای فیزیکی و تایید رسمی سند با موفقیت در پایگاه داده ثبت و ماندگار شد.'
      });
      setTimeout(() => setFeedbackMsg(null), 5000);
    } catch (err: any) {
      setFeedbackMsg({
        type: 'error',
        text: err?.message || 'خطا در ثبت امضای فاکتور.'
      });
    } finally {
      setIsSavingSignature(false);
    }
  };

  const configuredDefaultPaperFormat: PaperFormat =
    initialInvoice.designConfig?.defaultPaperFormat ||
    savedSettings.defaultInvoiceDesign?.defaultPaperFormat ||
    'a4';
  const [paperSize, setPaperSize] = useState<PaperFormat>(configuredDefaultPaperFormat);
  const previousPaperSizeRef = useRef<PaperFormat | null>(null);
  const [isPreviewMaximized, setIsPreviewMaximized] = useState<boolean>(false);
  const [previewZoom, setPreviewZoom] = useState<number>(1);
  const [previewFitMode, setPreviewFitMode] = useState<'page' | 'width'>('page');
  const [isDownloadingPdf, setIsDownloadingPdf] = useState<boolean>(false);
  const [isDownloadingImage, setIsDownloadingImage] = useState<boolean>(false);
  const [isExportMenuOpen, setIsExportMenuOpen] = useState<boolean>(false);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);
  const [feedbackMsg, setFeedbackMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (!isExportMenuOpen) return;
    const closeOutside = (event: PointerEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(event.target as Node)) {
        setIsExportMenuOpen(false);
      }
    };
    const closeEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsExportMenuOpen(false);
    };
    document.addEventListener('pointerdown', closeOutside, true);
    document.addEventListener('keydown', closeEscape, true);
    return () => {
      document.removeEventListener('pointerdown', closeOutside, true);
      document.removeEventListener('keydown', closeEscape, true);
    };
  }, [isExportMenuOpen]);

  const handleDownloadCsv = () => {
    try {
      const relatedEntries = accountingEntries.filter(e => e.referenceId === invoice.id);
      exportSingleInvoiceToCsv(invoice, settings, relatedEntries);
      setFeedbackMsg({
        type: 'success',
        text: `فایل اکسل / CSV سند شماره #${invoice.invoiceNumber} با موفقیت صادر شد.`
      });
      setTimeout(() => setFeedbackMsg(null), 4000);
    } catch (err: any) {
      setFeedbackMsg({
        type: 'error',
        text: 'خطا در صدور فایل اکسل سند.'
      });
      setTimeout(() => setFeedbackMsg(null), 4000);
    }
  };

  useEffect(() => {
    if (!isInline) {
      document.body.classList.add('habino-invoice-modal-open');
    }
    return () => {
      document.body.classList.remove('habino-invoice-modal-open');
      document.body.classList.remove('habino-print-active');
      document.body.classList.remove('is-printing-invoice');
    };
  }, [isInline]);

  useEffect(() => {
    if (!isPrintPortalReady) return;
    const resetPrintPortal = () => setIsPrintPortalReady(false);
    window.addEventListener('afterprint', resetPrintPortal, { once: true });
    return () => window.removeEventListener('afterprint', resetPrintPortal);
  }, [isPrintPortalReady]);

  const client = clients.find(c => c.id === invoice.clientId);

  const design: InvoiceDesignConfig = {
    primaryColor: invoice.designConfig?.primaryColor || settings.defaultInvoiceDesign?.primaryColor || '#1e40af',
    fontFamily: invoice.designConfig?.fontFamily || settings.defaultInvoiceDesign?.fontFamily || 'vazir',
    showLogo: invoice.designConfig?.showLogo ?? settings.defaultInvoiceDesign?.showLogo ?? true,
    showStamp: invoice.designConfig?.showStamp ?? settings.defaultInvoiceDesign?.showStamp ?? true,
    showSignature: invoice.designConfig?.showSignature ?? settings.defaultInvoiceDesign?.showSignature ?? true,
    showWatermark: invoice.designConfig?.showWatermark ?? settings.defaultInvoiceDesign?.showWatermark ?? true,
    showTaxColumn: invoice.designConfig?.showTaxColumn ?? settings.defaultInvoiceDesign?.showTaxColumn ?? true,
    showDiscountColumn: invoice.designConfig?.showDiscountColumn ?? settings.defaultInvoiceDesign?.showDiscountColumn ?? true,
    showPreviousBalance: invoice.designConfig?.showPreviousBalance ?? settings.defaultInvoiceDesign?.showPreviousBalance ?? true,
    defaultPaperFormat: invoice.designConfig?.defaultPaperFormat || settings.defaultInvoiceDesign?.defaultPaperFormat || 'a4',
    secondaryThermalFormat: invoice.designConfig?.secondaryThermalFormat || settings.defaultInvoiceDesign?.secondaryThermalFormat || 'thermal_80',
    headerTitle: invoice.designConfig?.headerTitle || settings.defaultInvoiceDesign?.headerTitle || '',
    notesTitle: (invoice.designConfig?.notesTitle || settings.defaultInvoiceDesign?.notesTitle || 'توضیحات:').replace(/و\s*شرایط\s*تسویه/g, '').trim() || 'توضیحات:',
    signatureSignerTitle: invoice.designConfig?.signatureSignerTitle || settings.defaultInvoiceDesign?.signatureSignerTitle || 'مهر و امضای مجاز صادرکننده'
  };

  useEffect(() => {
    if (previousPaperSizeRef.current === null && design.defaultPaperFormat) {
      setPaperSize(design.defaultPaperFormat);
    }
  }, [design.defaultPaperFormat]);

  useEffect(() => {
    if (isInline && design.defaultPaperFormat) {
      setPaperSize(design.defaultPaperFormat);
    }
  }, [isInline, design.defaultPaperFormat]);

  const resolvedNotes = (invoice.notes && invoice.notes.trim()) || (settings.invoiceNote && settings.invoiceNote.trim()) || '';
  const resolvedTerms = (invoice.terms && invoice.terms.trim()) || (settings.invoiceTerms && settings.invoiceTerms.trim()) || '';

  const financialSummary = resolveInvoiceFinancialSummary(invoice);
  const resolvedGrandTotal = financialSummary.grandTotal;
  const resolvedRemainingAmount = financialSummary.remainingAmount;
  const invoiceBalanceDelta = getInvoiceBalanceDelta(invoice.type, resolvedRemainingAmount);
  const invoiceForBalance = { ...invoice, ...financialSummary };
  const resolvedPreviousBalance = client
    ? getClientBalanceBeforeInvoice(
        accountingEntries,
        invoiceForBalance,
        invoice.previousBalance ?? client.balance ?? 0,
        client.name
      )
    : invoice.previousBalance ?? 0;

  const resolvedTotalDebt = resolvedPreviousBalance + invoiceBalanceDelta;

  const getBalanceStatusText = (val: number) => {
    if (val > 0) return '(بدهکار)';
    if (val < 0) return '(بستانکار)';
    return '(تسویه)';
  };

  const requestedTemplate = invoice.template || settings.defaultInvoiceTemplate || 'professional';
  const activeTemplate = isInvoiceTemplate(requestedTemplate) ? requestedTemplate : 'professional';
  const templatePresentation: Record<InvoiceTemplate, {
    label: string;
    frame: string;
    ribbon: string;
    tableHeader: string;
    partyCard: string;
    totalsCard: string;
    splitParties?: boolean;
    signatureLineOnly?: boolean;
  }> = {
    professional: {
      label: 'قالب حرفه‌ای',
      frame: 'border border-slate-200 rounded-2xl',
      ribbon: 'bg-blue-50 text-blue-800 border-blue-100 rounded-xl',
      tableHeader: 'bg-slate-100 text-slate-700 border-slate-200',
      partyCard: 'bg-slate-50 border-slate-200 rounded-xl',
      totalsCard: 'bg-slate-50 border-slate-200 rounded-xl',
      splitParties: true
    },
    modern: {
      label: 'طراحی مدرن',
      frame: 'border border-indigo-100 rounded-[2rem] shadow-sm',
      ribbon: 'bg-indigo-50 text-indigo-800 border-indigo-100 rounded-xl',
      tableHeader: 'bg-indigo-50 text-indigo-900 border-indigo-100',
      partyCard: 'bg-indigo-50/50 border-indigo-100 rounded-2xl',
      totalsCard: 'bg-indigo-50/50 border-indigo-100 rounded-2xl'
    },
    minimal: {
      label: 'طراحی مینیمال',
      frame: 'border-y border-slate-300 rounded-none shadow-none',
      ribbon: 'bg-slate-50 text-slate-700 border-slate-200 rounded-none',
      tableHeader: 'bg-white text-slate-700 border-slate-300 border-y-2',
      partyCard: 'bg-white border-y border-slate-200 rounded-none',
      totalsCard: 'bg-white border-t-2 border-slate-900 border-x-0 border-b-0 rounded-none',
      signatureLineOnly: true
    },
    classic: {
      label: 'قالب کلاسیک بازار',
      frame: 'border-[3px] border-double border-amber-700 rounded-none',
      ribbon: 'bg-amber-50 text-amber-900 border-amber-200 rounded-none',
      tableHeader: 'bg-amber-50 text-amber-950 border-amber-300 border-y-2',
      partyCard: 'bg-amber-50/50 border-amber-300 rounded-none',
      totalsCard: 'bg-amber-50/50 border-amber-400 rounded-none',
      splitParties: true
    },
    executive: {
      label: 'امپریال مدیریتی',
      frame: 'border border-slate-300 border-t-8 rounded-lg shadow-lg',
      ribbon: 'bg-slate-900 text-amber-200 border-slate-800 rounded-md',
      tableHeader: 'bg-slate-900 text-white border-slate-800',
      partyCard: 'bg-slate-50 border-slate-200 border-r-4 border-r-[#d4af37] rounded-lg',
      totalsCard: 'bg-slate-50 border-slate-300 border-r-4 border-r-[#d4af37] rounded-lg'
    },
    atelier: {
      label: 'آتلیه گرم',
      frame: 'border border-rose-200 rounded-[2rem] bg-[#fffdf8]',
      ribbon: 'bg-rose-50 text-rose-900 border-rose-100 rounded-xl',
      tableHeader: 'bg-rose-50 text-rose-900 border-rose-200',
      partyCard: 'bg-[#fff9f5] border-rose-200/80 rounded-2xl',
      totalsCard: 'bg-[#fff9f5] border-rose-200 rounded-2xl'
    },
    nordic: {
      label: 'نوردیک آرام',
      frame: 'border border-teal-100 rounded-[1.75rem] shadow-sm',
      ribbon: 'bg-teal-50 text-teal-900 border-teal-100 rounded-xl',
      tableHeader: 'bg-teal-50 text-teal-900 border-teal-100',
      partyCard: 'bg-teal-50/40 border-teal-100 rounded-2xl',
      totalsCard: 'bg-teal-50/40 border-teal-100 rounded-2xl',
      signatureLineOnly: true
    },
    ledger: {
      label: 'دفتر رسمی مالیاتی',
      frame: 'border border-slate-500 rounded-xs bg-white',
      ribbon: 'bg-slate-100 text-slate-900 border-slate-400 rounded-xs',
      tableHeader: 'bg-slate-800 text-white border-slate-600',
      partyCard: 'bg-white border-slate-400 rounded-xs',
      totalsCard: 'bg-slate-50 border-2 border-slate-400 rounded-xs',
      splitParties: true
    },
    studio: {
      label: 'استودیو معاصر',
      frame: 'border border-slate-200 rounded-2xl bg-white shadow-sm',
      ribbon: 'bg-slate-900 text-white border-slate-900 rounded-lg',
      tableHeader: 'bg-slate-50 text-slate-950 border-slate-900 border-b-2',
      partyCard: 'bg-transparent border-y border-slate-300 border-x-0 rounded-none',
      totalsCard: 'bg-slate-50 border-slate-200 rounded-xl',
      signatureLineOnly: true
    }
  };
  const presentation = templatePresentation[activeTemplate];

  const runPrintWithPaperFormat = useCallback((targetFormat: PaperFormat) => {
    const restoreFormat = targetFormat !== paperSize ? paperSize : null;
    if (restoreFormat) {
      previousPaperSizeRef.current = restoreFormat;
      setPaperSize(targetFormat);
    }
    const pageStyleId = 'habino-dynamic-thermal-page-style';
    const existingStyle = document.getElementById(pageStyleId);
    if (existingStyle) existingStyle.remove();
    const pageRule = targetFormat === 'thermal_80'
      ? 'size: 80mm auto; margin: 2mm 3mm;'
      : targetFormat === 'thermal_58'
        ? 'size: 58mm auto; margin: 2mm;'
        : targetFormat === 'a5_portrait'
          ? 'size: A5 portrait; margin: 5mm;'
          : targetFormat === 'a5_landscape'
            ? 'size: A5 landscape; margin: 5mm;'
            : 'size: A4 portrait; margin: 5mm;';
    const styleEl = document.createElement('style');
    styleEl.id = pageStyleId;
    styleEl.textContent = `@media print { @page { ${pageRule} } }`;
    document.head.appendChild(styleEl);
    printRef.current?.style.removeProperty('--invoice-print-fit-scale');
    document.body.classList.add('habino-print-active');
    document.body.classList.add('is-printing-invoice');
    document.body.classList.toggle('habino-print-thermal-80', targetFormat === 'thermal_80');
    document.body.classList.toggle('habino-print-thermal-58', targetFormat === 'thermal_58');
    setIsPrintPortalReady(true);

    let cleanedUp = false;
    const cleanupPrint = () => {
      if (cleanedUp) return;
      cleanedUp = true;
      setIsPrintPortalReady(false);
      document.body.classList.remove(
        'is-printing-invoice',
        'habino-print-active',
        'habino-print-thermal-80',
        'habino-print-thermal-58'
      );
      printRef.current?.style.removeProperty('--invoice-print-fit-scale');
      document.getElementById(pageStyleId)?.remove();
      if (previousPaperSizeRef.current) {
        const formatToRestore = previousPaperSizeRef.current;
        previousPaperSizeRef.current = null;
        setPaperSize(formatToRestore);
      }
    };

    window.addEventListener('afterprint', cleanupPrint, { once: true });
    setTimeout(() => {
      if (!targetFormat.startsWith('thermal_') && printRef.current) {
        const pageHeightMm = targetFormat === 'a4' ? 297 : targetFormat === 'a5_portrait' ? 210 : 148;
        const printableHeightPx = ((pageHeightMm - 10) * 96) / 25.4;
        const contentHeightPx = Math.max(printRef.current.scrollHeight, 1);
        const fitScale = Math.min(0.95, (printableHeightPx / contentHeightPx) * 0.95);
        printRef.current.style.setProperty('--invoice-print-fit-scale', String(fitScale));
      }
      window.print();
      setTimeout(cleanupPrint, 1200);
    }, 150);
  }, [paperSize]);

  const handlePrint = useCallback(() => {
    runPrintWithPaperFormat(paperSize);
  }, [paperSize, runPrintWithPaperFormat]);

  const handleSecondThermalPrint = useCallback(() => {
    const targetThermal: PaperFormat =
      design.secondaryThermalFormat === 'thermal_58' ? 'thermal_58' : 'thermal_80';
    runPrintWithPaperFormat(targetThermal);
  }, [design.secondaryThermalFormat, runPrintWithPaperFormat]);

  useEffect(() => {
    onPrintReady?.(handlePrint);
  }, [handlePrint, onPrintReady]);

  const captureFullInvoiceCanvas = async (element: HTMLElement): Promise<HTMLCanvasElement> => {
    if (typeof document !== 'undefined' && (document as any).fonts?.ready) {
      try {
        await (document as any).fonts.ready;
      } catch (e) {
        console.warn('Font loading wait skipped:', e);
      }
    }

    // Clone the printable invoice onto a completely unscaled, untransformed offscreen stage
    // so modal zoom/fit transforms never shrink or crop the exported PDF/PNG image.
    const exportWidth = Math.max(220, Number(resolvedSheetWidth) || element.offsetWidth || 794);
    const stage = document.createElement('div');
    stage.setAttribute('data-invoice-export-stage', 'true');
    stage.setAttribute('data-invoice-isolated', 'true');
    stage.setAttribute('dir', 'rtl');
    stage.style.cssText = [
      'position: fixed',
      'left: -12000px',
      'top: 0',
      `width: ${exportWidth}px`,
      'margin: 0',
      'padding: 0',
      'background: #ffffff',
      'color: #0f172a',
      'transform: none',
      'overflow: visible',
      'z-index: -1',
      'pointer-events: none'
    ].join(';');

    const clone = element.cloneNode(true) as HTMLElement;
    clone.querySelectorAll('.no-print').forEach(el => el.remove());
    clone.style.transform = 'none';
    clone.style.width = `${exportWidth}px`;
    clone.style.maxWidth = 'none';
    clone.style.height = 'auto';
    clone.style.maxHeight = 'none';
    clone.style.margin = '0';
    clone.style.boxShadow = 'none';
    clone.style.overflow = 'visible';
    clone.style.backgroundColor = '#ffffff';
    clone.style.color = '#0f172a';
    clone.style.fontFamily = "'Vazirmatn', system-ui, -apple-system, sans-serif";

    stage.appendChild(clone);
    document.body.appendChild(stage);

    try {
      const images = Array.from(clone.querySelectorAll('img'));
      await Promise.all(
        images.map(
          img =>
            new Promise<void>(resolve => {
              if (img.complete) return resolve();
              img.onload = () => resolve();
              img.onerror = () => resolve();
            })
        )
      );

      await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));

      const fullWidth = Math.max(exportWidth, Math.ceil(clone.scrollWidth));
      const targetHeight = Math.max(200, Math.ceil(Math.max(clone.scrollHeight, clone.offsetHeight)));

      return await html2canvas(clone, {
        scale: 2,
        useCORS: true,
        logging: false,
        backgroundColor: '#ffffff',
        width: fullWidth,
        height: targetHeight,
        windowWidth: fullWidth,
        windowHeight: targetHeight,
        x: 0,
        y: 0,
        scrollX: 0,
        scrollY: 0
      });
    } finally {
      if (stage.parentNode) {
        stage.parentNode.removeChild(stage);
      }
    }
  };

  const handleDownloadPdf = async () => {
    if (!printRef.current) return;
    setIsDownloadingPdf(true);
    setFeedbackMsg(null);
    try {
      const element = printRef.current;
      const canvas = await captureFullInvoiceCanvas(element);

      let pdf: jsPDF;
      let pdfWidth = 210;
      let pdfHeight = 297;

      if (paperSize === 'a4') {
        pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
        pdfWidth = 210;
        pdfHeight = 297;
      } else if (paperSize === 'a5_portrait') {
        pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a5', compress: true });
        pdfWidth = 148;
        pdfHeight = 210;
      } else if (paperSize === 'thermal_80') {
        pdfWidth = 80;
        const estimatedHeight = Math.max(100, Math.ceil((canvas.height * 76) / Math.max(1, canvas.width)) + 6);
        pdfHeight = estimatedHeight;
        pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: [80, estimatedHeight], compress: true });
      } else if (paperSize === 'thermal_58') {
        pdfWidth = 58;
        const estimatedHeight = Math.max(90, Math.ceil((canvas.height * 54) / Math.max(1, canvas.width)) + 6);
        pdfHeight = estimatedHeight;
        pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: [58, estimatedHeight], compress: true });
      } else {
        pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a5', compress: true });
        pdfWidth = 210;
        pdfHeight = 148;
      }

      const isThermalPdf = paperSize.startsWith('thermal_');
      const margin = isThermalPdf ? 2 : paperSize.startsWith('a5') ? 5 : 8;
      const printableWidth = pdfWidth - margin * 2;
      const printableHeight = pdfHeight - margin * 2;
      const totalRenderHeight = (canvas.height * printableWidth) / Math.max(1, canvas.width);

      if (isThermalPdf || totalRenderHeight <= printableHeight * 1.12) {
        // Fill full printable width (only nudge down slightly if barely taller than one page).
        const fitScale = isThermalPdf ? 1 : Math.min(1, printableHeight / Math.max(totalRenderHeight, 1));
        const finalWidth = printableWidth * fitScale;
        const finalHeight = totalRenderHeight * fitScale;
        const offsetX = margin + (printableWidth - finalWidth) / 2;
        const imgData = canvas.toDataURL('image/png', 1.0);
        pdf.addImage(imgData, 'PNG', offsetX, margin, finalWidth, finalHeight, undefined, 'FAST');
      } else {
        // Tall multi-page invoice: slice cleanly across full-width pages instead of shrinking to a tiny thumbnail.
        const pageSliceHeightPx = Math.max(1, Math.floor((printableHeight * canvas.width) / printableWidth));
        let renderedPx = 0;
        let pageIndex = 0;
        while (renderedPx < canvas.height) {
          const sliceHeightPx = Math.min(pageSliceHeightPx, canvas.height - renderedPx);
          const pageCanvas = document.createElement('canvas');
          pageCanvas.width = canvas.width;
          pageCanvas.height = sliceHeightPx;
          const ctx = pageCanvas.getContext('2d');
          if (ctx) {
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, pageCanvas.width, pageCanvas.height);
            ctx.drawImage(canvas, 0, renderedPx, canvas.width, sliceHeightPx, 0, 0, canvas.width, sliceHeightPx);
          }
          if (pageIndex > 0) pdf.addPage();
          const sliceHeightMm = (sliceHeightPx * printableWidth) / canvas.width;
          pdf.addImage(pageCanvas.toDataURL('image/png', 1.0), 'PNG', margin, margin, printableWidth, sliceHeightMm, undefined, 'FAST');
          renderedPx += sliceHeightPx;
          pageIndex += 1;
        }
      }

      const filename = buildSafeExportFilename(
        ['Habino', 'Invoice', invoice.invoiceNumber || 'factor'],
        'pdf',
        'Habino-Invoice'
      );
      downloadBlobFile(pdf.output('blob'), filename);

      setFeedbackMsg({
        type: 'success',
        text: `فایل PDF سند #${invoice.invoiceNumber} با کیفیت کامل دانلود شد.`
      });
      setTimeout(() => setFeedbackMsg(null), 4000);
    } catch (err) {
      console.error('Error generating PDF:', err);
      setFeedbackMsg({
        type: 'error',
        text: 'خطا در ایجاد و دانلود فایل PDF فاکتور.'
      });
      setTimeout(() => setFeedbackMsg(null), 5000);
    } finally {
      setIsDownloadingPdf(false);
    }
  };

  const handleDownloadImage = async () => {
    if (!printRef.current) return;
    setIsDownloadingImage(true);
    setFeedbackMsg(null);
    try {
      const element = printRef.current;
      const canvas = await captureFullInvoiceCanvas(element);

      const rawBlob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(result => {
          if (result && result.size > 0) resolve(result);
          else reject(new Error('Failed to encode invoice PNG blob.'));
        }, 'image/png');
      });
      const blob = rawBlob.type === 'image/png' ? rawBlob : new Blob([rawBlob], { type: 'image/png' });
      const filename = buildSafeExportFilename(
        ['Habino', 'Invoice', invoice.invoiceNumber || 'factor'],
        'png',
        'Habino-Invoice'
      );
      downloadBlobFile(blob, filename);

      setFeedbackMsg({
        type: 'success',
        text: `تصویر کامل فاکتور (${filename}) دانلود شد.`
      });
      setTimeout(() => setFeedbackMsg(null), 4000);
    } catch (err) {
      console.error('Error downloading image:', err);
      setFeedbackMsg({
        type: 'error',
        text: 'خطا در دانلود تصویر فاکتور.'
      });
      setTimeout(() => setFeedbackMsg(null), 5000);
    } finally {
      setIsDownloadingImage(false);
    }
  };

  const getInvoiceTypeTitle = (type: Invoice['type']) => {
    if (design.headerTitle && design.headerTitle.trim()) {
      return design.headerTitle;
    }
    switch (type) {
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
  };

  const isPurchaseType = invoice.type === 'purchase' || invoice.type === 'purchase_return' || invoice.type === 'proforma_purchase';
  const isProforma = invoice.type === 'proforma_sale' || invoice.type === 'proforma_purchase' || invoice.type === 'proforma';

  const fontClass =
    design.fontFamily === 'iranyekan' ? 'font-sans' :
    design.fontFamily === 'serif' ? 'font-serif' :
    design.fontFamily === 'mono' ? 'font-mono' : 'font-sans';

  const requestedPrimaryHex = design.primaryColor || design.accentColor || '#1e40af';
  const primaryHex = /^#[0-9a-f]{6}$/i.test(requestedPrimaryHex) ? requestedPrimaryHex : '#1e40af';
  const modernHeaderPalette = getModernInvoiceHeaderPalette(primaryHex);
  const headerTextColor = activeTemplate === 'modern'
    ? modernHeaderPalette.textColor
    : activeTemplate === 'executive'
      ? '#ffffff'
      : getInvoiceHeaderTextColor(primaryHex);
  const safeLogoUrl = sanitizeInvoiceImageUrl(settings.logoUrl);
  const safeStampUrl = sanitizeInvoiceImageUrl(settings.stampUrl);
  const safeSignatureUrl = sanitizeInvoiceImageUrl(invoice.signatureUrl) ||
    sanitizeInvoiceImageUrl(settings.signatureUrl);
  const isThermal80 = paperSize === 'thermal_80';
  const isThermal58 = paperSize === 'thermal_58';
  const isThermal = isThermal80 || isThermal58;
  const isA5Portrait = paperSize === 'a5_portrait';
  const isA5Landscape = paperSize === 'a5_landscape';
  const isCompact = isA5Portrait || isA5Landscape || isThermal;
  const containerMaxWidth = isThermal ? 'max-w-md' : isA5Portrait ? 'max-w-xl' : 'max-w-4xl';
  const baseSheetWidth = isA5Portrait ? 560 : 794;
  const resolvedSheetWidth = isThermal80 ? 302 : isThermal58 ? 220 : baseSheetWidth;
  const getPreviewPageHeight = (contentHeight: number) => {
    if (paperSize === 'a4') return resolvedSheetWidth * 297 / 210;
    if (paperSize === 'a5_portrait') return resolvedSheetWidth * 210 / 148;
    if (paperSize === 'a5_landscape') return resolvedSheetWidth * 148 / 210;
    return contentHeight;
  };
  const getPreviewPanBounds = (viewport: HTMLDivElement) => ({
    maxX: Math.max(0, (resolvedSheetWidth * previewScale * previewZoom - viewport.clientWidth) / 2),
    maxY: Math.max(0, (getPreviewPageHeight(previewSheetHeight) * previewScale * previewZoom - viewport.clientHeight) / 2)
  });
  const getHeaderFontSize = (text: string, maxSize: number, widthRatio = 0.43) =>
    Math.max(10, Math.min(maxSize, (resolvedSheetWidth * widthRatio) / (Math.max(text.trim().length, 1) * 0.58)));
  const hasVat = financialSummary.totalTax > 0;
  const invoiceTaxRates = Array.from(new Set(
    (invoice.items || [])
      .map(item => Number(item.taxRate || 0))
      .filter(rate => rate > 0)
  ));
  const vatSummaryLabel = invoiceTaxRates.length === 1
    ? `جمع مالیات بر ارزش افزوده (٪${toPersianDigits(invoiceTaxRates[0])}):`
    : 'جمع مالیات بر ارزش افزوده:';
  const documentTitle = getInvoiceTypeTitle(invoice.type);
  const itemColumnWidths = getInvoiceItemColumnWidths(design.showDiscountColumn, design.showTaxColumn);

  const handlePreviewPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    const viewport = previewViewportRef.current;
    if (!viewport || event.button !== 0) return;
    const { maxX, maxY } = getPreviewPanBounds(viewport);
    if (maxX === 0 && maxY === 0) return;
    event.preventDefault();
    previewDragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: previewOffset.x,
      originY: previewOffset.y
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    setIsPreviewDragging(true);
  };

  const handlePreviewPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = previewDragRef.current;
    const viewport = previewViewportRef.current;
    if (!drag || drag.pointerId !== event.pointerId || !viewport) return;

    const { maxX, maxY } = getPreviewPanBounds(viewport);
    const nextX = drag.originX + event.clientX - drag.startX;
    const nextY = drag.originY + event.clientY - drag.startY;
    setPreviewOffset({
      x: Math.max(-maxX, Math.min(maxX, nextX)),
      y: Math.max(-maxY, Math.min(maxY, nextY))
    });
  };

  const handlePreviewPointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    if (previewDragRef.current?.pointerId !== event.pointerId) return;
    previewDragRef.current = null;
    setIsPreviewDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  useEffect(() => {
    const viewport = previewViewportRef.current;
    const sheet = printRef.current;
    if (!viewport || !sheet || isPrintPortalReady) return;

    const updatePreviewScale = () => {
      const sheetHeight = Math.max(sheet.scrollHeight, sheet.offsetHeight);
      const pageHeight = getPreviewPageHeight(sheetHeight);
      const availableWidth = Math.max(0, viewport.clientWidth - 24);
      const controlsHeight = previewControlsRef.current?.offsetHeight ?? 56;
      const availableHeight = Math.max(0, viewport.clientHeight - controlsHeight - 32);
      if (!sheetHeight || !availableWidth || !availableHeight) return;

      const widthScale = Math.min(1, availableWidth / resolvedSheetWidth);
      const scale = previewFitMode === 'width'
        ? widthScale
        : Math.min(widthScale, availableHeight / pageHeight);
      setPreviewSheetHeight(sheetHeight);
      setPreviewScale(scale);
    };

    const observer = new ResizeObserver(updatePreviewScale);
    observer.observe(viewport);
    observer.observe(sheet);
    if (previewControlsRef.current) observer.observe(previewControlsRef.current);
    updatePreviewScale();

    return () => observer.disconnect();
  }, [isInline, isPrintPortalReady, invoice, paperSize, resolvedSheetWidth, previewFitMode, design.showLogo, design.showStamp, design.showSignature, resolvedNotes, resolvedTerms]);

  useEffect(() => {
    const viewport = previewViewportRef.current;
    if (!viewport) return;
    const { maxX, maxY } = getPreviewPanBounds(viewport);
    if (maxX === 0 && maxY === 0) {
      previewDragRef.current = null;
      setIsPreviewDragging(false);
      setPreviewOffset({ x: 0, y: 0 });
      return;
    }

    setPreviewOffset(current => ({
      x: Math.max(-maxX, Math.min(maxX, current.x)),
      y: Math.max(-maxY, Math.min(maxY, current.y))
    }));
  }, [isInline, paperSize, previewZoom, previewScale, previewSheetHeight, resolvedSheetWidth]);

  const paperContent = isThermal ? (
    <div
      ref={printRef}
      id="printable-invoice"
      data-invoice-isolated="true"
      className={`paper-${paperSize} bg-white text-slate-950 ${fontClass} relative select-text ${
        isThermal58 ? 'p-2.5 text-[10px]' : 'p-3.5 text-[11px]'
      } leading-relaxed`}
      style={{ width: resolvedSheetWidth, minHeight: 280 }}
      dir="rtl"
    >
      <div className="text-center border-b border-dashed border-slate-500 pb-2 mb-2 space-y-0.5">
        {design.showLogo && safeLogoUrl && (
          <img
            src={safeLogoUrl}
            alt=""
            aria-hidden="true"
            className="mx-auto max-h-12 max-w-[84px] object-contain opacity-80 grayscale"
          />
        )}
        <h1 className={`font-black text-slate-950 ${isThermal58 ? 'text-xs' : 'text-sm'}`}>
          {settings.name || 'فروشگاه'}
        </h1>
        {settings.phone && (
          <p className="text-[10px] text-slate-800 font-mono">تلفن: {toPersianDigits(settings.phone)}</p>
        )}
        {settings.address && (
          <p className="text-[9px] text-slate-700 leading-snug">{settings.address}</p>
        )}
      </div>

      <div className="border-b border-dashed border-slate-400 pb-2 mb-2 space-y-1">
        <div className="flex items-center justify-between font-bold text-slate-950">
          <span>{isProforma ? 'پیش‌فاکتور' : documentTitle}</span>
          <span className="font-mono">#{invoice.invoiceNumber}</span>
        </div>
        <div className="flex items-center justify-between text-[10px] text-slate-800">
          <span>تاریخ: {toPersianDigits(invoice.date)}</span>
          <span className="font-mono">{formatDocumentTime(invoice.created_at)}</span>
        </div>
        <div className="flex items-center justify-between text-[10px] text-slate-900">
          <span>مشتری:</span>
          <strong className="truncate max-w-[65%]">{invoice.clientName || 'مشتری عمومی'}</strong>
        </div>
      </div>

      <div className="border-b border-dashed border-slate-500 pb-2 mb-2 space-y-1.5">
        <div className="flex justify-between text-[9px] font-bold text-slate-700 border-b border-slate-300 pb-1">
          <span>کالا / شرح</span>
          <span>مبلغ کل</span>
        </div>
        {invoice.items.map((it, idx) => (
          <div key={it.id || idx} className="space-y-0.5 border-b border-dotted border-slate-300 pb-1 last:border-b-0 last:pb-0">
            <div className="font-bold text-slate-950 leading-snug">
              {toPersianDigits(idx + 1)}. {it.description}
            </div>
            <div className="flex items-center justify-between text-[10px] text-slate-800 font-mono">
              <span>
                {toPersianDigits(it.quantity)} × {formatCurrency(it.unitPrice, settings.currency)}
                {it.discount > 0 ? ` (تخفیف ${formatCurrency(it.discount, settings.currency)})` : ''}
              </span>
              <strong className="text-slate-950">{formatCurrency(calculateItemTotal(it), settings.currency)}</strong>
            </div>
          </div>
        ))}
      </div>

      <div className="space-y-1 border-b border-dashed border-slate-500 pb-2 mb-2 text-[10px]">
        <div className="flex justify-between text-slate-800">
          <span>جمع کل اقلام:</span>
          <span className="font-mono tabular-nums">{formatCurrency(financialSummary.subtotal, settings.currency)}</span>
        </div>
        {financialSummary.totalDiscount > 0 && (
          <div className="flex justify-between text-slate-800">
            <span>تخفیف:</span>
            <span className="font-mono tabular-nums">-{formatCurrency(financialSummary.totalDiscount, settings.currency)}</span>
          </div>
        )}
        {hasVat && (
          <div className="flex justify-between text-slate-800">
            <span>مالیات ارزش افزوده:</span>
            <span className="font-mono tabular-nums">{formatCurrency(financialSummary.totalTax, settings.currency)}</span>
          </div>
        )}
        <div className="flex justify-between font-black text-xs text-slate-950 border-t border-slate-400 pt-1">
          <span>مبلغ قابل پرداخت:</span>
          <span className="font-mono tabular-nums">{formatCurrency(resolvedGrandTotal, settings.currency)}</span>
        </div>
        {!isProforma && financialSummary.amountPaid > 0 && (
          <>
            <div className="flex justify-between text-slate-800">
              <span>پرداخت‌شده:</span>
              <span className="font-mono tabular-nums">{formatCurrency(financialSummary.amountPaid, settings.currency)}</span>
            </div>
            <div className="flex justify-between font-bold text-slate-950">
              <span>مانده فاکتور:</span>
              <span className="font-mono tabular-nums">{formatCurrency(resolvedRemainingAmount, settings.currency)}</span>
            </div>
          </>
        )}
        {design.showPreviousBalance && !isProforma && (
          <div className="flex justify-between text-slate-900 border-t border-dotted border-slate-300 pt-1">
            <span>جمع مانده حساب:</span>
            <span className="font-mono font-bold tabular-nums">
              {formatCurrency(Math.abs(resolvedTotalDebt), settings.currency)} {getBalanceStatusText(resolvedTotalDebt)}
            </span>
          </div>
        )}
      </div>

      {resolvedNotes && (
        <p className="text-[9px] text-slate-700 leading-snug mb-2 whitespace-pre-line">{resolvedNotes}</p>
      )}
      <div className="text-center text-[9px] font-semibold text-slate-700 pt-1">
        از خرید و اعتماد شما سپاسگزاریم
      </div>
    </div>
  ) : (
    <div
      ref={printRef}
      id="printable-invoice"
      data-invoice-isolated="true"
      className={`paper-${paperSize} ${isCompact ? 'p-4 sm:p-6 text-xs' : 'p-6 sm:p-10 md:p-12'} bg-white text-slate-900 ${fontClass} relative select-text`}
      style={{ width: resolvedSheetWidth, minHeight: isA5Portrait ? '480px' : isA5Landscape ? '380px' : '650px' }}
    >
      {design.showWatermark && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none opacity-[0.04] overflow-hidden">
          <span className="text-8xl md:text-9xl font-black rotate-[-25deg] uppercase tracking-widest text-slate-900 select-none">
            {isProforma ? 'PROFORMA' : (invoice.status === 'paid' ? 'PAID' : 'HABINO')}
          </span>
        </div>
      )}

      {isProforma && (
        <div className="mb-4 p-2.5 bg-indigo-50/80 border border-indigo-200 rounded-xl text-center text-xs font-bold text-indigo-900">
          پیش‌فاکتور برآورد قیمت (فاقد بار مالیاتی و اسنادی تا پیش از تایید و صدور فاکتور نهایی)
        </div>
      )}

      <div
        data-invoice-template={activeTemplate}
        className={`invoice-document-layout space-y-6 p-6 md:p-8 bg-white text-slate-900 ${templatePresentation[activeTemplate].frame}`}
        style={{ '--invoice-brand-color': primaryHex } as React.CSSProperties}
      >
          {isProforma && (
            <div className={`flex items-center justify-end border px-4 py-2 text-[10px] font-bold tracking-wide ${presentation.ribbon}`}>
              <span>پیش‌فاکتور</span>
            </div>
          )}
          <div
            className={`invoice-document-header flex gap-4 pb-6 ${
              activeTemplate === 'classic'
                ? 'flex-col items-center text-center'
                : activeTemplate === 'studio'
                  ? 'flex-row-reverse justify-between items-end'
                  : 'justify-between items-start'
            } border-b`}
            style={{
              borderColor: activeTemplate === 'ledger' || activeTemplate === 'studio' ? '#0f172a' : primaryHex,
              ...(activeTemplate === 'modern'
                ? {
                    background: `linear-gradient(120deg, ${modernHeaderPalette.startColor}, ${modernHeaderPalette.endColor})`,
                    color: modernHeaderPalette.textColor
                  }
                : {})
            }}
          >
            <div className={`flex flex-1 min-w-0 gap-3 ${activeTemplate === 'classic' ? 'flex-col items-center text-center' : 'items-start'}`}>
              {design.showLogo && (
                safeLogoUrl
                  ? <img src={safeLogoUrl} alt={settings.name || 'لوگوی شرکت'} className="w-16 h-16 object-contain rounded-xl border border-slate-200 bg-white p-1 shadow-2xs shrink-0" />
                  : <HabinoBrandLogo className="w-16 h-16 shrink-0" alt="لوگوی رسمی هابینو" />
              )}
              <div className="min-w-0 flex-1">
                <h1
                  className="font-black text-slate-900 whitespace-nowrap overflow-hidden text-ellipsis"
                  style={{
                    color: activeTemplate === 'modern' || activeTemplate === 'executive' ? headerTextColor : '#0f172a',
                    fontSize: `${getHeaderFontSize(settings.name || '', activeTemplate === 'studio' ? 22 : 24, 0.54)}px`
                  }}
                >
                  {settings.name}
                </h1>
                {settings.legalName && (
                  <p className={`text-xs font-semibold whitespace-nowrap overflow-hidden text-ellipsis ${activeTemplate === 'modern' || activeTemplate === 'executive' ? 'opacity-90' : 'text-slate-700'}`}>{settings.legalName}</p>
                )}
                <p className={`invoice-company-address text-xs mt-1 whitespace-nowrap overflow-hidden text-ellipsis ${activeTemplate === 'modern' || activeTemplate === 'executive' ? 'opacity-85' : 'text-slate-700'}`}>{settings.address}</p>
                <div className={`flex items-center gap-3 text-xs mt-0.5 whitespace-nowrap ${activeTemplate === 'classic' ? 'justify-center flex-wrap' : ''} ${activeTemplate === 'modern' || activeTemplate === 'executive' ? 'opacity-90' : 'text-slate-700'}`}>
                  <span>تلفن: {toPersianDigits(settings.phone)}</span>
                  {settings.economicCode && <span>کد اقتصادی: {toPersianDigits(settings.economicCode)}</span>}
                </div>
              </div>
            </div>

            <div className={`${activeTemplate === 'classic' ? 'w-full border-t border-amber-300/80 pt-3 text-center' : activeTemplate === 'studio' ? 'text-right shrink-0 max-w-[45%] border-l-4 pl-4' : activeTemplate === 'ledger' ? 'text-left shrink-0 max-w-[43%] border border-slate-400 p-2.5 bg-slate-50/70' : 'text-left shrink-0 max-w-[43%]'}`}
              style={activeTemplate === 'studio' ? { borderColor: primaryHex } : undefined}
            >
              {activeTemplate === 'studio' && (
                <div className="text-[11px] font-mono font-bold tracking-wider mb-0.5" style={{ color: primaryHex }}>
                  #{invoice.invoiceNumber}
                </div>
              )}
              <span
                className="font-bold block text-slate-950 whitespace-nowrap overflow-hidden text-ellipsis"
                style={{
                  color: activeTemplate === 'modern' || activeTemplate === 'executive' ? headerTextColor : '#0f172a',
                  fontSize: `${getHeaderFontSize(documentTitle, activeTemplate === 'studio' ? 22 : 20)}px`
                }}
              >
                {documentTitle}
              </span>
              <div
                className="invoice-document-meta text-xs text-slate-600 mt-2 space-y-1 shrink-0"
                style={activeTemplate === 'modern' || activeTemplate === 'executive'
                  ? { color: headerTextColor }
                  : undefined}
              >
                <p className="whitespace-nowrap">شماره سند: <span className={`font-mono font-bold ${activeTemplate === 'modern' || activeTemplate === 'executive' ? '' : 'text-slate-900'}`}>#{invoice.invoiceNumber}</span></p>
                <p className="whitespace-nowrap">تاریخ صدور: <span className={`font-semibold ${activeTemplate === 'modern' || activeTemplate === 'executive' ? '' : 'text-slate-800'}`}>{toPersianDigits(invoice.date)}</span></p>
                <p className="whitespace-nowrap">ساعت ثبت: <span className={`font-semibold ${activeTemplate === 'modern' || activeTemplate === 'executive' ? '' : 'text-slate-800'}`}>{formatDocumentTime(invoice.created_at)}</span></p>
                {invoice.dueDate && (
                  <p className="whitespace-nowrap">تاریخ سررسید: <span className={`font-semibold ${activeTemplate === 'modern' || activeTemplate === 'executive' ? '' : 'text-slate-800'}`}>{toPersianDigits(invoice.dueDate)}</span></p>
                )}
              </div>
            </div>
          </div>

          <div className={`invoice-document-parties p-4 text-xs border ${presentation.partyCard}`}>
            {presentation.splitParties ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:border-l sm:pl-4 border-slate-200/80 space-y-1">
                  <span className="font-bold block mb-1" style={{ color: primaryHex }}>
                    {isPurchaseType ? 'مشخصات خریدار / کارفرما:' : 'مشخصات فروشنده / صادرکننده:'}
                  </span>
                  <p className="font-bold text-slate-900 text-sm">{settings.name}</p>
                  {settings.phone && <p className="text-slate-600">تلفن: {toPersianDigits(settings.phone)}</p>}
                  {settings.economicCode && <p className="text-slate-500">کد اقتصادی: {toPersianDigits(settings.economicCode)}</p>}
                  {settings.address && <p className="text-slate-500 leading-relaxed">{settings.address}</p>}
                </div>
                <div className="space-y-1">
                  <span className="font-bold block mb-1" style={{ color: primaryHex }}>
                    {isPurchaseType ? 'مشخصات فروشنده / تأمین‌کننده:' : 'مشخصات خریدار / طرف‌حساب:'}
                  </span>
                  <p className="font-bold text-slate-900 text-sm">{invoice.clientName}</p>
                  {client?.companyName && <p className="text-slate-600">شرکت: {client.companyName}</p>}
                  {client?.phone && <p className="text-slate-500">شماره تماس: {toPersianDigits(client.phone)}</p>}
                  {client?.address && <p className="invoice-client-address text-slate-500">نشانی: {client.address}</p>}
                  {client?.economicCode && <p className="text-slate-500">کد اقتصادی: {toPersianDigits(client.economicCode)}</p>}
                  {client?.nationalCode && <p className="text-slate-500">کد ملی: {toPersianDigits(client.nationalCode)}</p>}
                </div>
              </div>
            ) : activeTemplate === 'studio' || activeTemplate === 'modern' ? (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-start">
                <div>
                  <span className="font-bold block mb-1 text-[11px]" style={{ color: primaryHex }}>
                    {isPurchaseType ? 'مشخصات فروشنده / تأمین‌کننده:' : 'مشخصات خریدار / کارفرما:'}
                  </span>
                  <p className="font-bold text-slate-900 text-sm">{invoice.clientName}</p>
                  {client?.companyName && <p className="text-slate-600">شرکت: {client.companyName}</p>}
                </div>
                <div className="space-y-0.5">
                  <span className="font-semibold text-slate-500 block text-[11px]">اطلاعات تماس و هویتی</span>
                  {client?.phone ? <p className="text-slate-700">تلفن: {toPersianDigits(client.phone)}</p> : <p className="text-slate-400">—</p>}
                  {client?.nationalCode && <p className="text-slate-500">کد ملی: {toPersianDigits(client.nationalCode)}</p>}
                  {client?.economicCode && <p className="text-slate-500">کد اقتصادی: {toPersianDigits(client.economicCode)}</p>}
                </div>
                <div>
                  <span className="font-semibold text-slate-500 block text-[11px]">نشانی تحویل / اقامتگاه</span>
                  {client?.address
                    ? <p className="invoice-client-address text-slate-600 leading-relaxed">{client.address}</p>
                    : <p className="invoice-client-address text-slate-400">ثبت نشده</p>}
                </div>
              </div>
            ) : (
              <div>
                <span className="font-bold block mb-1" style={{ color: primaryHex }}>
                  {isPurchaseType ? 'مشخصات فروشنده / تأمین‌کننده:' : 'مشخصات خریدار / کارفرما:'}
                </span>
                <p className="font-bold text-slate-900 text-sm">{invoice.clientName}</p>
                {client?.companyName && <p className="text-slate-600">شرکت: {client.companyName}</p>}
                {client?.phone && <p className="text-slate-500">شماره تماس: {toPersianDigits(client.phone)}</p>}
                {client?.address && <p className="invoice-client-address text-slate-500">نشانی: {client.address}</p>}
                {client?.economicCode && <p className="text-slate-500">کد اقتصادی: {toPersianDigits(client.economicCode)}</p>}
                {client?.nationalCode && <p className="text-slate-500">کد ملی: {toPersianDigits(client.nationalCode)}</p>}
              </div>
            )}
          </div>

          <table className="invoice-document-items w-full text-right text-xs border-collapse table-fixed">
            <colgroup>
              <col style={{ width: `${itemColumnWidths.index}%` }} />
              <col style={{ width: `${itemColumnWidths.description}%` }} />
              <col style={{ width: `${itemColumnWidths.quantity}%` }} />
              <col style={{ width: `${itemColumnWidths.unitPrice}%` }} />
              {design.showDiscountColumn && <col style={{ width: `${itemColumnWidths.discount}%` }} />}
              {design.showTaxColumn && <col style={{ width: `${itemColumnWidths.tax}%` }} />}
              <col style={{ width: `${itemColumnWidths.total}%` }} />
            </colgroup>
            <thead>
              <tr
                className={`${presentation.tableHeader} border-b font-bold`}
                style={activeTemplate === 'minimal'
                  ? { color: headerTextColor, borderColor: primaryHex }
                  : activeTemplate === 'studio'
                    ? { color: '#0f172a', backgroundColor: '#f8fafc', borderColor: '#0f172a' }
                    : activeTemplate === 'executive'
                      ? { color: '#ffffff', backgroundColor: '#0f172a', borderColor: '#d4af37' }
                      : activeTemplate === 'ledger'
                        ? { color: '#ffffff', backgroundColor: '#1e293b', borderColor: '#475569' }
                        : { color: '#ffffff', backgroundColor: primaryHex, borderColor: primaryHex }}
              >
                <th className="p-2 w-10 text-center">ردیف</th>
                <th className="p-2 invoice-item-description">شرح کالا یا خدمات</th>
                <th className="p-2 text-center">تعداد</th>
                <th className="p-2 text-left">مبلغ واحد</th>
                {design.showDiscountColumn && <th className="p-2 text-left">تخفیف</th>}
                {design.showTaxColumn && <th className="p-2 text-left">مالیات</th>}
                <th className="p-2 text-left">مبلغ کل</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {invoice.items.map((it, idx) => (
                <tr key={it.id} className="hover:bg-slate-50/50">
                  <td className="p-2 text-center font-mono text-slate-500"><span className="invoice-item-number">{toPersianDigits(idx + 1)}</span></td>
                  <td className="p-2 invoice-item-description font-medium text-slate-800">{it.description}</td>
                  <td className="p-2 text-center font-mono tabular-nums text-slate-700">{toPersianDigits(it.quantity)}</td>
                  <td className="p-2 text-left font-mono tabular-nums text-slate-800">{formatCurrency(it.unitPrice, settings.currency)}</td>
                  {design.showDiscountColumn && (
                    <td className="p-2 text-left font-mono text-slate-400">
                      {formatCurrency(it.discount, settings.currency)}
                    </td>
                  )}
                  {design.showTaxColumn && (
                    <td className="p-2 text-left font-mono text-slate-500">
                      %{toPersianDigits(it.taxRate)}
                    </td>
                  )}
                  <td className="p-2 text-left font-mono font-bold text-slate-900">
                    {formatCurrency(calculateItemTotal(it), settings.currency)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="flex flex-col sm:flex-row sm:justify-between items-end gap-4 pt-4 border-t border-slate-100">
            <div className="w-full sm:flex-1 space-y-3">
              {resolvedNotes && (
                <div className={`text-xs p-3.5 border ${
                  activeTemplate === 'minimal' || activeTemplate === 'studio'
                    ? 'bg-transparent border-r-2 border-y-0 border-l-0 rounded-none border-slate-400 text-slate-700'
                    : activeTemplate === 'ledger' || activeTemplate === 'classic'
                      ? 'bg-white border-slate-300 rounded-xs text-slate-700'
                      : 'bg-slate-50 rounded-xl border-slate-200 text-slate-700'
                }`}>
                  <span className="font-bold block mb-1 text-slate-900">{design.notesTitle}</span>
                  <p className="whitespace-pre-line leading-relaxed">{resolvedNotes}</p>
                </div>
              )}
              {resolvedTerms && (
                <div className={`text-xs p-3 border ${
                  activeTemplate === 'minimal'
                    ? 'bg-transparent border-slate-200 rounded-none text-slate-600'
                    : 'bg-amber-50/50 border-amber-200/80 rounded-xl text-slate-700'
                }`}>
                  <span className="font-bold block mb-1 text-slate-900">شرایط پرداخت و تسویه:</span>
                  <p className="whitespace-pre-line leading-relaxed">{resolvedTerms}</p>
                </div>
              )}
            </div>

            <div className={`invoice-document-total w-full sm:w-80 sm:shrink-0 space-y-2 text-xs p-4 border ${presentation.totalsCard}`}>
              <div className="flex justify-between gap-3 text-slate-600">
                <span>جمع اقلام:</span>
                <span className="font-mono font-medium tabular-nums">{formatCurrency(financialSummary.subtotal, settings.currency)}</span>
              </div>
              {financialSummary.totalDiscount > 0 && (
                <>
                <div className="flex justify-between gap-3 text-rose-600">
                  <span>تخفیف کل:</span>
                  <span className="font-mono font-medium tabular-nums">-{formatCurrency(financialSummary.totalDiscount, settings.currency)}</span>
                </div>
                <div className="flex justify-between gap-3 text-slate-600">
                  <span>جمع پس از تخفیف (مشمول مالیات):</span>
                  <span className="font-mono font-medium tabular-nums">{formatCurrency(financialSummary.netSubtotal, settings.currency)}</span>
                </div>
                </>
              )}
              <div className="flex justify-between gap-3 text-slate-600">
                <span>{vatSummaryLabel}</span>
                <span className="font-mono font-medium tabular-nums">
                  {hasVat
                    ? formatCurrency(financialSummary.totalTax, settings.currency)
                    : `${formatCurrency(0, settings.currency)} (بدون مالیات / معاف)`}
                </span>
              </div>
              <div
                className={`flex justify-between gap-3 text-base font-bold border-t pt-2 ${
                  activeTemplate === 'studio'
                    ? 'bg-slate-900 text-white px-3 py-2 rounded-lg border-t-0 mt-1'
                    : 'border-slate-200'
                }`}
                style={activeTemplate === 'studio' ? undefined : { color: primaryHex }}
              >
                <span>
                  {hasVat
                    ? isProforma ? 'جمع کل برآورد پیش‌فاکتور (با مالیات ارزش افزوده):' : 'جمع کل فاکتور (با مالیات ارزش افزوده):'
                    : isProforma ? 'جمع کل برآورد پیش‌فاکتور:' : 'جمع کل فاکتور:'}
                </span>
                <span className="font-mono tabular-nums">{formatCurrency(resolvedGrandTotal, settings.currency)}</span>
              </div>
              {!isProforma && financialSummary.amountPaid > 0 && (
                <div className="space-y-1.5 border-t border-slate-200 pt-2">
                  <div className="flex justify-between gap-3 text-emerald-700">
                    <span>مبلغ پرداخت‌شده / پیش‌پرداخت:</span>
                    <span className="font-mono font-medium tabular-nums">
                      {formatCurrency(financialSummary.amountPaid, settings.currency)}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3 text-amber-700">
                    <span>مانده قابل پرداخت این فاکتور:</span>
                    <span className="font-mono font-medium tabular-nums">
                      {formatCurrency(resolvedRemainingAmount, settings.currency)}
                    </span>
                  </div>
                </div>
              )}
              {design.showPreviousBalance && !isProforma && (
                <div className="space-y-1.5 border-t border-slate-200 pt-2">
                  <div className="flex justify-between gap-3 text-slate-600">
                    <span>مانده حساب از قبل:</span>
                    <span className="font-mono font-medium tabular-nums">
                      {formatCurrency(Math.abs(resolvedPreviousBalance), settings.currency)} {getBalanceStatusText(resolvedPreviousBalance)}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3 font-bold text-slate-800">
                    <span>{resolvedTotalDebt > 0 ? 'جمع کل بدهی طرف‌حساب:' : 'مانده نهایی حساب طرف‌حساب:'}</span>
                    <span className="font-mono tabular-nums">
                      {formatCurrency(Math.abs(resolvedTotalDebt), settings.currency)} {getBalanceStatusText(resolvedTotalDebt)}
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>

          {(design.showSignature || design.showStamp) && (
            <div className="flex justify-between items-center pt-8 border-t border-slate-200 mt-6">
              {design.showSignature && (
                <div className="text-center">
                  <p className="text-xs font-bold text-slate-700 mb-2">{design.signatureSignerTitle}</p>
                  {safeSignatureUrl ? (
                    <div className="relative inline-block">
                      <img
                        src={safeSignatureUrl}
                        alt="امضای سازمانی"
                        className="max-h-20 object-contain mx-auto"
                      />
                      {invoice.isSigned && (
                        <div className="text-[10px] text-emerald-600 font-bold mt-1 flex items-center justify-center gap-1">
                        <Check className="w-3 h-3" />
                        <span>تایید شده و امضا گردید</span>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className={`h-16 flex items-center justify-center text-slate-400 text-xs px-4 ${
                      presentation.signatureLineOnly
                        ? 'border-b border-slate-400 rounded-none'
                        : 'border border-dashed border-slate-300 rounded-xl'
                    }`}>
                      (فاقد امضا)
                    </div>
                  )}
                </div>
              )}

              {design.showStamp && (
                <div className="text-center">
                  <p className="text-xs font-bold text-slate-700 mb-2">مهر شرکت / واحد مالی</p>
                  {safeStampUrl ? (
                    <img src={safeStampUrl} alt="مهر شرکت" className="max-h-20 object-contain mx-auto opacity-90" />
                  ) : (
                    <div className={`h-16 flex items-center justify-center text-slate-400 text-xs px-4 ${
                      presentation.signatureLineOnly
                        ? 'border-b border-slate-400 rounded-none'
                        : 'border border-dashed border-slate-300 rounded-xl'
                    }`}>
                      (محل مهر)
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
      </div>
    </div>
  );

  const effectivePreviewZoom = previewZoom;
  const measuredSheetHeight = previewSheetHeight || (isThermal ? 380 : isA5Portrait ? 480 : isA5Landscape ? 380 : 650);
  const previewPageHeight = getPreviewPageHeight(measuredSheetHeight);
  const previewContentScale = Math.min(1, previewPageHeight / Math.max(measuredSheetHeight, 1));
  const previewPanBounds = previewViewportRef.current
    ? getPreviewPanBounds(previewViewportRef.current)
    : { maxX: 0, maxY: 0 };
  const isPreviewPannable = previewPanBounds.maxX > 0 || previewPanBounds.maxY > 0;

  const previewContent = (
    <>
    <div data-invoice-preview-frame className={isInline ? "flex w-full h-full min-h-0 min-w-0 flex-col overflow-hidden no-print" : `w-full h-full flex items-center justify-center overflow-hidden no-print ${isPreviewMaximized ? 'p-0 bg-[var(--habino-surface)]' : ''}`}>
      <div className={`relative bg-[var(--habino-surface)] text-[var(--habino-ink)] shadow-2xl w-full ${isPreviewMaximized ? 'max-w-none rounded-none border-0 shadow-none' : `${containerMaxWidth} rounded-3xl border border-[var(--habino-border)]`} overflow-hidden flex flex-col min-h-0 ${
        isInline ? 'h-full max-h-full' : isPreviewMaximized ? 'h-full max-h-none' : 'h-[92dvh] max-h-[92dvh]'
      }`} dir="rtl">
        {/* Top Control Bar */}
        {!isInline && (
          <div className="relative z-10 shrink-0 border-b border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] p-3 sm:px-4 sm:py-3 flex flex-col lg:flex-row lg:items-center gap-3 no-print">
            <div className="flex items-center gap-3 min-w-0">
              <HabinoBrandLogo className="w-9 h-9 shrink-0" alt="هابینو" />
              <div className="min-w-0">
                <h3 className="text-sm font-bold break-words text-[var(--habino-ink)]">پیش‌نمایش سند #{invoice.invoiceNumber}</h3>
                <p className="text-xs text-[var(--habino-ink-muted)]">قالب: {presentation.label}</p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-start lg:justify-end gap-2 w-full lg:w-auto lg:mr-auto">
              <button
                type="button"
                onClick={() => setIsPreviewMaximized(value => !value)}
                className="min-h-10 min-w-10 p-2 rounded-xl border border-[var(--habino-border)] text-[var(--habino-ink)] hover:bg-[var(--habino-brand-soft)] transition-colors cursor-pointer"
                title={isPreviewMaximized ? 'بازگشت به اندازه عادی' : 'نمایش پیش‌نمایش در تمام صفحه'}
                aria-label={isPreviewMaximized ? 'بازگشت به اندازه عادی' : 'نمایش پیش‌نمایش در تمام صفحه'}
              >
                {isPreviewMaximized
                  ? <Minimize2 className="w-4 h-4" aria-hidden="true" />
                  : <Maximize2 className="w-4 h-4" aria-hidden="true" />}
              </button>

              <select
                value={paperSize}
                onChange={e => setPaperSize(e.target.value as PaperFormat)}
                aria-label="انتخاب سایز کاغذ و چاپگر"
                id="invoice-paper-format-select"
                className="min-h-10 max-w-full rounded-xl bg-[var(--habino-surface)] border border-[var(--habino-border)] px-2.5 py-1.5 text-xs font-semibold text-[var(--habino-ink)] cursor-pointer"
              >
                <option value="a4">کاغذ A4 رسمی</option>
                <option value="a5_portrait">کاغذ A5 عمودی</option>
                <option value="a5_landscape">کاغذ A5 افقی</option>
                <option value="thermal_80">فیش حرارتی ۸۰mm</option>
                <option value="thermal_58">فیش حرارتی ۵۸mm</option>
              </select>

              <button
                type="button"
                onClick={handlePrint}
                className="min-h-10 px-3 py-1.5 bg-[var(--habino-brand)] hover:bg-[var(--habino-brand-hover)] text-[var(--habino-brand-ink)] rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>چاپ</span>
              </button>

              <button
                type="button"
                id="print-second-thermal-btn"
                onClick={handleSecondThermalPrint}
                className="min-h-10 px-3 py-1.5 bg-[var(--habino-brand)] hover:bg-[var(--habino-brand-hover)] text-[var(--habino-brand-ink)] rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                title={`چاپ دوم روی فیش حرارتی (${design.secondaryThermalFormat === 'thermal_58' ? '۵۸mm' : '۸۰mm'})`}
              >
                <Receipt className="w-3.5 h-3.5" />
                <span>چاپ دوم (فیش حرارتی)</span>
              </button>

              <button
                type="button"
                onClick={() => setShowDocumentNotes(true)}
                className="min-h-10 px-3 py-1.5 rounded-xl border border-[var(--habino-border)] text-xs font-bold flex items-center gap-1.5 hover:bg-[var(--habino-brand-soft)]"
              >
                <MessageSquareText className="h-4 w-4" />
                یادداشت داخلی
              </button>

              <div ref={exportMenuRef} className="relative">
                <button
                  type="button"
                  aria-haspopup="menu"
                  aria-expanded={isExportMenuOpen}
                  onClick={() => setIsExportMenuOpen(open => !open)}
                  className="min-h-10 px-3 py-2 rounded-xl bg-[var(--habino-brand)] text-[var(--habino-brand-ink)] text-xs font-bold flex items-center gap-2 cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>خروجی و اشتراک</span>
                </button>
                {isExportMenuOpen && (
                  <div
                    role="menu"
                    className="absolute left-0 top-full z-30 mt-2 w-52 p-1.5 rounded-xl border border-[var(--habino-border)] bg-[var(--habino-surface)] text-[var(--habino-ink)] shadow-xl"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setIsExportMenuOpen(false);
                        void handleDownloadPdf();
                      }}
                      disabled={isDownloadingPdf}
                      className="invoice-toolbar-menu-item"
                    >
                      {isDownloadingPdf ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileDown className="w-4 h-4" />}دانلود PDF
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setIsExportMenuOpen(false);
                        void handleDownloadImage();
                      }}
                      disabled={isDownloadingImage}
                      className="invoice-toolbar-menu-item"
                    >
                      {isDownloadingImage ? <Loader2 className="w-4 h-4 animate-spin" /> : <Image className="w-4 h-4" />}ذخیره تصویر
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setIsExportMenuOpen(false);
                        handleDownloadCsv();
                      }}
                      className="invoice-toolbar-menu-item"
                    >
                      <FileSpreadsheet className="w-4 h-4" />خروجی Excel / CSV
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setIsExportMenuOpen(false);
                        setShowSignatureCanvas(true);
                      }}
                      className="invoice-toolbar-menu-item"
                    >
                      <PenTool className="w-4 h-4" />{invoice.isSigned ? 'ویرایش امضای فیزیکی' : 'امضای فیزیکی'}
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setIsExportMenuOpen(false);
                        setShowShareModal(true);
                      }}
                      className="invoice-toolbar-menu-item"
                    >
                      <Share2 className="w-4 h-4" />اشتراک‌گذاری
                    </button>
                    {onOpenCustomizer && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setIsExportMenuOpen(false);
                          onOpenCustomizer();
                        }}
                        className="invoice-toolbar-menu-item"
                      >
                        <Sliders className="w-4 h-4" />تنظیمات قالب
                      </button>
                    )}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={onClose}
                className="min-h-10 min-w-10 p-2 text-[var(--habino-ink-muted)] hover:text-[var(--habino-ink)] hover:bg-[var(--habino-brand-soft)] rounded-xl transition-colors cursor-pointer"
                aria-label="بستن پیش‌نمایش"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>
        )}

        <div ref={previewControlsRef} className="absolute bottom-3 left-1/2 z-20 flex max-w-[calc(100%-1rem)] -translate-x-1/2 flex-wrap items-center justify-center gap-1 rounded-full border border-[var(--habino-border)] bg-[var(--habino-surface)]/95 px-2 py-1.5 text-[var(--habino-ink)] shadow-lg backdrop-blur no-print">
            <button
              type="button"
              onClick={() => setPreviewZoom(value => Math.max(0.5, Math.round((value - 0.1) * 100) / 100))}
              disabled={previewZoom <= 0.5}
              className="min-h-10 min-w-10 p-2 rounded-lg hover:bg-[var(--habino-brand-soft)] disabled:opacity-40 disabled:cursor-not-allowed"
              title="کوچک‌نمایی"
              aria-label="کوچک‌نمایی"
            >
              <ZoomOut className="w-4 h-4" />
            </button>
            <span className="w-12 text-center text-xs font-mono" aria-live="polite">
              {toPersianDigits(`${Math.round(previewZoom * 100)}٪`)}
            </span>
            <button
              type="button"
              onClick={() => setPreviewZoom(value => Math.min(2, Math.round((value + 0.1) * 100) / 100))}
              disabled={previewZoom >= 2}
              className="min-h-10 min-w-10 p-2 rounded-lg hover:bg-[var(--habino-brand-soft)] disabled:opacity-40 disabled:cursor-not-allowed"
              title="بزرگ‌نمایی"
              aria-label="بزرگ‌نمایی"
            >
              <ZoomIn className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setPreviewZoom(1);
                setPreviewFitMode('width');
                setPreviewOffset({ x: 0, y: 0 });
              }}
              className="min-h-10 px-2 py-1 rounded-lg bg-[var(--habino-brand-soft)] hover:bg-[var(--habino-border)] text-[10px] font-semibold"
              title="تناسب پیش‌نمایش با عرض"
              aria-label="تناسب پیش‌نمایش با عرض"
            >
              <span className={isInline ? 'hidden sm:inline' : ''}>تناسب با عرض</span>
              <RotateCcw className="w-3 h-3 inline-block mr-1" />
            </button>
            <button
              type="button"
              onClick={() => {
                setPreviewZoom(1);
                setPreviewFitMode('page');
                setPreviewOffset({ x: 0, y: 0 });
              }}
              className="min-h-10 px-2 py-1 rounded-lg bg-[var(--habino-brand-soft)] hover:bg-[var(--habino-border)] text-[10px] font-semibold"
              title="بازگشت به نمای کامل"
              aria-label="بازگشت به نمای کامل"
            >
              {isInline ? <Maximize2 className="w-3 h-3" aria-hidden="true" /> : 'نمای کامل'}
            </button>
        </div>

        {/* Feedback Alert */}
        {feedbackMsg && (
          <div className={`p-3 text-xs font-bold flex items-center gap-2 no-print ${feedbackMsg.type === 'success' ? 'bg-emerald-50 text-emerald-800 border-b border-emerald-200' : 'bg-rose-50 text-rose-800 border-b border-rose-200'}`}>
            {feedbackMsg.type === 'success' ? <Check className="w-4 h-4 text-emerald-600 shrink-0" /> : <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />}
            <span>{feedbackMsg.text}</span>
          </div>
        )}

        {/* Paper Container */}
        <div
          ref={previewViewportRef}
          className={`flex-1 min-h-0 overflow-hidden bg-[var(--habino-canvas)] printable-invoice-container flex items-center justify-center p-2 ${
            isPreviewPannable ? (isPreviewDragging ? 'cursor-grabbing' : 'cursor-grab') : ''
          }`}
          onPointerDown={handlePreviewPointerDown}
          onPointerMove={handlePreviewPointerMove}
          onPointerUp={handlePreviewPointerUp}
          onPointerCancel={handlePreviewPointerUp}
          style={{ touchAction: isPreviewPannable ? 'none' : 'manipulation' }}
        >
          <div
            className="relative mx-auto shrink-0"
            style={{
              width: resolvedSheetWidth * previewScale * effectivePreviewZoom,
              height: previewPageHeight * previewScale * effectivePreviewZoom,
              transform: `translate(${previewOffset.x}px, ${previewOffset.y}px)`
            }}
          >
            <div
              className="absolute top-0 left-0 shadow-lg rounded-2xl overflow-hidden bg-white"
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                width: resolvedSheetWidth,
                height: previewPageHeight,
                transform: `scale(${previewScale * effectivePreviewZoom})`,
                transformOrigin: 'top left'
              }}
            >
              <div
                style={{
                  width: resolvedSheetWidth,
                  transform: `scale(${previewContentScale})`,
                  transformOrigin: 'top left'
                }}
              >
                {!isPrintPortalReady && paperContent}
              </div>
            </div>
          </div>
        </div>
      </div>

    </div>
    {isPrintPortalReady && createPortal(
      <div id="habino-invoice-print-portal" dir="rtl" data-invoice-isolated="true">
        <div className="printable-invoice-container">
          {paperContent}
        </div>
      </div>,
      document.body
    )}

      {/* Signature Pad Modal */}
      {showSignatureCanvas && (
        <PhysicalSignatureCanvas
          invoiceNumber={invoice.invoiceNumber}
          defaultSignerName={invoice.clientName}
          onSave={handleSaveSignature}
          onCancel={() => setShowSignatureCanvas(false)}
          isSubmitting={isSavingSignature}
        />
      )}

      {/* Share Modal */}
      {showShareModal && (
        <ShareInvoiceModal
          invoice={invoice}
          settings={settings}
          onClose={() => setShowShareModal(false)}
        />
      )}
      {showDocumentNotes && (
        <DocumentNotesPanel
          documentType="invoice"
          documentId={invoice.id}
          tenantId={invoice.tenantId || activeTenantId}
          title={`فاکتور ${invoice.invoiceNumber}`}
          onClose={() => setShowDocumentNotes(false)}
          onOpenCrm={canAccessModule('crm').allowed ? () => {
            const tenantId = invoice.tenantId || activeTenantId;
            if (!tenantId || tenantId === 'all') return;
            window.dispatchEvent(new CustomEvent('habino:open-crm', {
              detail: {
                tenantId,
                invoiceRef: invoice.id,
                documentRef: invoice.id,
                snapshot: {
                  documentType: 'invoice',
                  invoiceNumber: invoice.invoiceNumber,
                  date: invoice.date,
                  amount: invoice.grandTotal,
                  counterparty: invoice.clientName || '',
                  status: invoice.status,
                  version: String(invoice.version || invoice.updated_at || 'v1')
                }
              }
            }));
            setShowDocumentNotes(false);
          } : undefined}
        />
      )}
    </>
  );
  return isInline
    ? previewContent
    : (
      <ModalPortal onClose={onClose}
        portalId="habino-invoice-preview-modal-portal"
        className={`fixed inset-0 z-[90] flex items-center justify-center overflow-hidden no-print ${
          isPreviewMaximized ? 'p-0 bg-[var(--habino-surface)]' : 'p-4 sm:p-6 bg-slate-950/60 backdrop-blur-xs'
        }`}
      >
        {previewContent}
      </ModalPortal>
    );
};