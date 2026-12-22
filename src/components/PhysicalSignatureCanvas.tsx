import React, { useRef, useState, useEffect, useCallback } from 'react';
import {
  PenTool,
  RotateCcw,
  Trash2,
  Check,
  X,
  FileCheck2,
  AlertCircle
} from 'lucide-react';
import { toPersianDigits } from '../lib/currencyUtils';
import { ModalPortal } from './common/ModalPortal';

export interface SignatureDataPayload {
  dataUrl: string;
  blob: Blob;
  signerName: string;
  signerRole: 'vendor' | 'client' | 'representative';
  signerNationalId?: string;
  signedAt: string;
  signatureHash: string;
  width: number;
  height: number;
}

interface PhysicalSignatureCanvasProps {
  invoiceNumber: string;
  defaultSignerName?: string;
  lockSignerName?: boolean;
  defaultSignerRole?: 'vendor' | 'client' | 'representative';
  onSave: (payload: SignatureDataPayload) => Promise<void> | void;
  onCancel: () => void;
  isSubmitting?: boolean;
  title?: string;
}

interface Point {
  x: number;
  y: number;
}

interface Stroke {
  points: Point[];
  color: string;
  lineWidth: number;
}

export const PhysicalSignatureCanvas: React.FC<PhysicalSignatureCanvasProps> = ({
  invoiceNumber,
  defaultSignerName = '',
  lockSignerName = false,
  defaultSignerRole = 'vendor',
  onSave,
  onCancel,
  isSubmitting = false,
  title = 'امضای فیزیکی و تایید رسمی سند'
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  // Drawing state
  const [isDrawing, setIsDrawing] = useState<boolean>(false);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [currentStroke, setCurrentStroke] = useState<Point[]>([]);
  
  // Customization
  const [penColor, setPenColor] = useState<string>('#0f2756'); // Default Royal Navy
  const [penWidth, setPenWidth] = useState<number>(3.5);
  
  // Signer metadata
  const [signerName, setSignerName] = useState<string>(defaultSignerName);
  const [signerRole, setSignerRole] = useState<'vendor' | 'client' | 'representative'>(defaultSignerRole);
  const [signerNationalId, setSignerNationalId] = useState<string>('');
  const [validationError, setValidationError] = useState<string | null>(null);

  // Time & Hash preview
  const [signedTimestamp] = useState<string>(() => new Date().toISOString());
  const [mockHash, setMockHash] = useState<string>('');

  // Setup canvas high-DPI scaling with compact viewport-friendly height
  const setupCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const rect = container.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const displayWidth = Math.max(260, Math.floor(rect.width));
    const displayHeight = window.innerWidth < 640 ? 140 : 168;

    canvas.width = displayWidth * dpr;
    canvas.height = displayHeight * dpr;
    canvas.style.width = `${displayWidth}px`;
    canvas.style.height = `${displayHeight}px`;

    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.scale(dpr, dpr);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      redrawAllStrokes(strokes, ctx);
    }
  }, [strokes]);

  useEffect(() => {
    setupCanvas();
    const handleResize = () => setupCanvas();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Compute live verification hash
  useEffect(() => {
    const raw = `${invoiceNumber}:${signerName}:${signerRole}:${signedTimestamp}:${strokes.length}`;
    let hash = 0;
    for (let i = 0; i < raw.length; i++) {
      hash = (hash << 5) - hash + raw.charCodeAt(i);
      hash |= 0;
    }
    const hex = Math.abs(hash).toString(16).padStart(8, '0');
    setMockHash(`HAB-SIG-${hex.toUpperCase()}-${toPersianDigits(new Date().getFullYear())}`);
  }, [invoiceNumber, signerName, signerRole, signedTimestamp, strokes.length]);

  // Redraw all strokes onto canvas with smooth quadratic curve interpolation
  const redrawAllStrokes = (strokeList: Stroke[], ctx?: CanvasRenderingContext2D | null) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const activeCtx = ctx || canvas.getContext('2d');
    if (!activeCtx) return;

    const dpr = window.devicePixelRatio || 1;
    activeCtx.save();
    activeCtx.setTransform(1, 0, 0, 1, 0, 0);
    activeCtx.clearRect(0, 0, canvas.width, canvas.height);
    activeCtx.restore();

    strokeList.forEach((stroke) => {
      if (stroke.points.length < 1) return;
      activeCtx.beginPath();
      activeCtx.strokeStyle = stroke.color;
      activeCtx.lineWidth = stroke.lineWidth;
      activeCtx.lineCap = 'round';
      activeCtx.lineJoin = 'round';

      if (stroke.points.length === 1) {
        activeCtx.arc(stroke.points[0].x, stroke.points[0].y, stroke.lineWidth / 2, 0, Math.PI * 2);
        activeCtx.fillStyle = stroke.color;
        activeCtx.fill();
        return;
      }

      activeCtx.moveTo(stroke.points[0].x, stroke.points[0].y);

      for (let i = 1; i < stroke.points.length - 1; i++) {
        const xc = (stroke.points[i].x + stroke.points[i + 1].x) / 2;
        const yc = (stroke.points[i].y + stroke.points[i + 1].y) / 2;
        activeCtx.quadraticCurveTo(stroke.points[i].x, stroke.points[i].y, xc, yc);
      }

      if (stroke.points.length > 1) {
        const last = stroke.points[stroke.points.length - 1];
        const prev = stroke.points[stroke.points.length - 2];
        activeCtx.quadraticCurveTo(prev.x, prev.y, last.x, last.y);
      }

      activeCtx.stroke();
    });
  };

  const getCanvasCoords = (e: React.PointerEvent<HTMLCanvasElement>): Point => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top
    };
  };

  // Pointer event handlers with rock-solid touch and stylus tracking
  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    if (isSubmitting) return;
    setValidationError(null);
    const canvas = canvasRef.current;
    if (canvas) {
      canvas.setPointerCapture(e.pointerId);
    }
    const pt = getCanvasCoords(e);
    setIsDrawing(true);
    setCurrentStroke([pt]);

    const ctx = canvas?.getContext('2d');
    if (ctx) {
      ctx.beginPath();
      ctx.strokeStyle = penColor;
      ctx.lineWidth = penWidth;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.arc(pt.x, pt.y, penWidth / 2, 0, Math.PI * 2);
      ctx.fillStyle = penColor;
      ctx.fill();
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    if (!isDrawing || isSubmitting) return;

    const pt = getCanvasCoords(e);
    const updated = [...currentStroke, pt];
    setCurrentStroke(updated);

    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (ctx && updated.length >= 2) {
      ctx.beginPath();
      ctx.strokeStyle = penColor;
      ctx.lineWidth = penWidth;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      const prev = updated[updated.length - 2];
      ctx.moveTo(prev.x, prev.y);
      ctx.lineTo(pt.x, pt.y);
      ctx.stroke();
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    if (!isDrawing) return;
    setIsDrawing(false);

    const canvas = canvasRef.current;
    if (canvas && canvas.hasPointerCapture(e.pointerId)) {
      canvas.releasePointerCapture(e.pointerId);
    }

    if (currentStroke.length > 0) {
      const newStroke: Stroke = {
        points: currentStroke,
        color: penColor,
        lineWidth: penWidth
      };
      const updatedStrokes = [...strokes, newStroke];
      setStrokes(updatedStrokes);
      setCurrentStroke([]);
      redrawAllStrokes(updatedStrokes);
    }
  };

  const handleUndo = () => {
    if (strokes.length === 0 || isSubmitting) return;
    const nextStrokes = strokes.slice(0, -1);
    setStrokes(nextStrokes);
    redrawAllStrokes(nextStrokes);
  };

  const handleClear = () => {
    if (isSubmitting) return;
    setStrokes([]);
    setCurrentStroke([]);
    const canvas = canvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.restore();
      }
    }
  };

  // Smart transparent bounds cropping to eliminate excessive padding
  const getCroppedCanvas = (canvas: HTMLCanvasElement): HTMLCanvasElement => {
    const ctx = canvas.getContext('2d');
    if (!ctx) return canvas;

    const w = canvas.width;
    const h = canvas.height;
    const imgData = ctx.getImageData(0, 0, w, h);
    const data = imgData.data;

    let minX = w;
    let minY = h;
    let maxX = 0;
    let maxY = 0;
    let hasPixels = false;

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const alpha = data[(y * w + x) * 4 + 3];
        if (alpha > 10) {
          hasPixels = true;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }

    if (!hasPixels) return canvas;

    // Add safe padding
    const padding = Math.floor(16 * (window.devicePixelRatio || 1));
    minX = Math.max(0, minX - padding);
    minY = Math.max(0, minY - padding);
    maxX = Math.min(w, maxX + padding);
    maxY = Math.min(h, maxY + padding);

    const cropW = Math.max(1, maxX - minX);
    const cropH = Math.max(1, maxY - minY);

    const cropped = document.createElement('canvas');
    cropped.width = cropW;
    cropped.height = cropH;
    const croppedCtx = cropped.getContext('2d');
    if (croppedCtx) {
      croppedCtx.drawImage(canvas, minX, minY, cropW, cropH, 0, 0, cropW, cropH);
    }
    return cropped;
  };

  const handleSaveSignature = async () => {
    if (strokes.length === 0) {
      setValidationError('لطفاً پیش از ثبت، امضای خود را در کادر رسم نمایید.');
      return;
    }

    if (!signerName.trim()) {
      setValidationError('وارد کردن نام و نام خانوادگی امضاکننده الزامی است.');
      return;
    }

    const canvas = canvasRef.current;
    if (!canvas) return;

    try {
      const croppedCanvas = getCroppedCanvas(canvas);
      const dataUrl = croppedCanvas.toDataURL('image/png');

      // Convert dataURL to Blob for reliable Supabase Storage upload
      const res = await fetch(dataUrl);
      const blob = await res.blob();

      const payload: SignatureDataPayload = {
        dataUrl,
        blob,
        signerName: signerName.trim(),
        signerRole,
        signerNationalId: signerNationalId.trim() || undefined,
        signedAt: signedTimestamp,
        signatureHash: mockHash,
        width: croppedCanvas.width,
        height: croppedCanvas.height
      };

      await onSave(payload);
    } catch (err: any) {
      setValidationError(err?.message || 'خطا در استخراج و فشرده‌سازی تصویر امضا.');
    }
  };

  return (
    <ModalPortal onClose={onCancel} className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/60 p-2.5 sm:p-4 backdrop-blur-xs">
      <div
        className="flex w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl"
        dir="rtl"
      >
        {/* Minimal Header */}
        <header className="flex items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-2.5">
          <div className="min-w-0 flex items-baseline gap-2">
            <h3 className="truncate text-sm font-bold text-slate-900">{title}</h3>
            <span className="shrink-0 text-xs text-slate-500">· سند #{invoiceNumber}</span>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={isSubmitting}
            aria-label="بستن فرم امضا"
            className="shrink-0 rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 cursor-pointer disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        {/* Compact Single-Screen Body */}
        <div className="space-y-2.5 p-3 sm:p-4">
          {/* Signer Metadata Row (1 row on desktop, 2 compact rows on mobile) */}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-2.5">
            <div className="col-span-2 sm:col-span-1">
              <label htmlFor="sig-signer-name" className="mb-1 block text-[11px] font-semibold text-slate-700">
                نام امضاکننده <span className="text-rose-500">*</span>
              </label>
              <input
                id="sig-signer-name"
                type="text"
                value={signerName}
                onChange={(e) => setSignerName(e.target.value)}
                placeholder="نام و نام خانوادگی"
                readOnly={lockSignerName}
                disabled={isSubmitting}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:outline-hidden focus:ring-2 focus:ring-blue-500 disabled:bg-slate-50"
              />
            </div>

            <div>
              <label htmlFor="sig-signer-role" className="mb-1 block text-[11px] font-semibold text-slate-700">
                سمت حقوقی
              </label>
              <select
                id="sig-signer-role"
                value={signerRole}
                onChange={(e) => setSignerRole(e.target.value as any)}
                disabled={isSubmitting}
                className="w-full cursor-pointer rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:outline-hidden focus:ring-2 focus:ring-blue-500 disabled:bg-slate-50"
              >
                <option value="vendor">صادرکننده</option>
                <option value="client">خریدار / کارفرما</option>
                <option value="representative">نماینده مجاز</option>
              </select>
            </div>

            <div>
              <label htmlFor="sig-national-id" className="mb-1 block text-[11px] font-medium text-slate-600">
                کد ملی (اختیاری)
              </label>
              <input
                id="sig-national-id"
                type="text"
                inputMode="numeric"
                value={signerNationalId}
                onChange={(e) => setSignerNationalId(e.target.value)}
                placeholder="۱۰ رقم"
                disabled={isSubmitting}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:outline-hidden focus:ring-2 focus:ring-blue-500 disabled:bg-slate-50"
              />
            </div>
          </div>

          {/* Slim Pen Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2">
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-1.5" aria-label="رنگ جوهر">
                {[
                  { color: '#0f2756', name: 'سرمه‌ای' },
                  { color: '#111827', name: 'مشکی' },
                  { color: '#1d4ed8', name: 'آبی' }
                ].map((item) => (
                  <button
                    key={item.color}
                    type="button"
                    onClick={() => setPenColor(item.color)}
                    title={item.name}
                    aria-label={`جوهر ${item.name}`}
                    className={`flex h-5 w-5 cursor-pointer items-center justify-center rounded-full border transition-transform ${
                      penColor === item.color ? 'scale-110 border-slate-900 ring-1 ring-slate-300' : 'border-transparent hover:scale-105'
                    }`}
                    style={{ backgroundColor: item.color }}
                  >
                    {penColor === item.color && <Check className="h-3 w-3 text-white" />}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-0.5 rounded-lg border border-slate-200 bg-slate-100 p-0.5">
                {[
                  { width: 2, label: 'نازک' },
                  { width: 3.5, label: 'متوسط' },
                  { width: 5.5, label: 'ضخیم' }
                ].map((item) => (
                  <button
                    key={item.width}
                    type="button"
                    onClick={() => setPenWidth(item.width)}
                    className={`cursor-pointer rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors ${
                      penWidth === item.width
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handleUndo}
                disabled={strokes.length === 0 || isSubmitting}
                className="cursor-pointer rounded-lg p-1.5 text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40"
                title="بازگشت خط قبلی"
                aria-label="بازگشت خط قبلی"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={handleClear}
                disabled={strokes.length === 0 || isSubmitting}
                className="cursor-pointer rounded-lg p-1.5 text-rose-600 transition-colors hover:bg-rose-50 hover:text-rose-800 disabled:opacity-40"
                title="پاک کردن امضا"
                aria-label="پاک کردن امضا"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Touch-Enabled Signature Pad */}
          <div
            ref={containerRef}
            className="relative flex min-h-[140px] flex-col items-center justify-center overflow-hidden rounded-xl border border-dashed border-slate-300 bg-slate-50/60 sm:min-h-[168px]"
            style={{ touchAction: 'none' }}
          >
            <canvas
              ref={canvasRef}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              className="block w-full cursor-crosshair"
              style={{ touchAction: 'none' }}
            />

            {strokes.length === 0 && !isDrawing && (
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1 text-slate-400">
                <PenTool className="h-5 w-5 stroke-[1.5] text-slate-300" />
                <p className="text-xs font-medium text-slate-500">با انگشت، قلم یا ماوس اینجا امضا کنید</p>
              </div>
            )}
          </div>

          {validationError && (
            <div role="alert" className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-800">
              <AlertCircle className="h-3.5 w-3.5 shrink-0 text-rose-600" />
              <span>{validationError}</span>
            </div>
          )}
        </div>

        {/* Minimal Footer: Quiet Verification Code + Compact Action Buttons */}
        <footer className="flex items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-4 py-2.5">
          <span className="hidden truncate font-mono text-[11px] text-slate-500 sm:inline">
            {mockHash} · {toPersianDigits(new Date().toLocaleTimeString('fa-IR'))}
          </span>
          <div className="flex w-full items-center justify-end gap-2 sm:w-auto">
            <button
              type="button"
              onClick={onCancel}
              disabled={isSubmitting}
              className="cursor-pointer rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-600 transition-colors hover:bg-slate-200/80 hover:text-slate-900 disabled:opacity-50"
            >
              انصراف
            </button>
            <button
              type="button"
              onClick={handleSaveSignature}
              disabled={isSubmitting}
              className="habino-brand-button inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3.5 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50"
            >
              {isSubmitting ? (
                <>
                  <div className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
                  <span>در حال ثبت…</span>
                </>
              ) : (
                <>
                  <FileCheck2 className="h-3.5 w-3.5" />
                  <span>تایید و ثبت امضا</span>
                </>
              )}
            </button>
          </div>
        </footer>
      </div>
    </ModalPortal>
  );
};
