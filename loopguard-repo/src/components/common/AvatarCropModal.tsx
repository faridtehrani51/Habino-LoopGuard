import React, { useEffect, useRef, useState } from 'react';
import { Camera, RotateCw, RotateCcw, X } from 'lucide-react';
import { toPersianDigits } from '../../lib/currencyUtils';
import { ModalPortal } from './ModalPortal';

const PREVIEW_SIZE = 288;
const MAX_SOURCE_DIMENSION = 4000;
const MAX_UPLOAD_DATA_URL_LENGTH = 215_000;
const WEBP_TARGET_LENGTH = 195_000;

interface CropOffset {
  x: number;
  y: number;
}

interface AvatarCropModalProps {
  file: File;
  isUploading: boolean;
  onCancel: () => void;
  onConfirm: (dataUrl: string) => Promise<void>;
}

const clampCropOffset = (
  bitmap: ImageBitmap,
  rotation: number,
  zoom: number,
  offset: CropOffset,
  frameSize: number
): CropOffset => {
  const swapsDimensions = Math.abs(rotation % 180) === 90;
  const rotatedWidth = swapsDimensions ? bitmap.height : bitmap.width;
  const rotatedHeight = swapsDimensions ? bitmap.width : bitmap.height;
  const baseScale = Math.max(frameSize / rotatedWidth, frameSize / rotatedHeight);
  const scale = baseScale * zoom;
  const maxX = Math.max(0, (rotatedWidth * scale - frameSize) / 2);
  const maxY = Math.max(0, (rotatedHeight * scale - frameSize) / 2);

  return {
    x: Math.max(-maxX, Math.min(maxX, offset.x)),
    y: Math.max(-maxY, Math.min(maxY, offset.y))
  };
};

const getCropGeometry = (
  bitmap: ImageBitmap,
  rotation: number,
  zoom: number,
  offset: CropOffset,
  frameSize: number
) => {
  const swapsDimensions = Math.abs(rotation % 180) === 90;
  const rotatedWidth = swapsDimensions ? bitmap.height : bitmap.width;
  const rotatedHeight = swapsDimensions ? bitmap.width : bitmap.height;
  const baseScale = Math.max(frameSize / rotatedWidth, frameSize / rotatedHeight);
  const scale = baseScale * zoom;

  return {
    scale,
    offset: clampCropOffset(bitmap, rotation, zoom, offset, frameSize)
  };
};

const drawCrop = (
  canvas: HTMLCanvasElement,
  bitmap: ImageBitmap,
  rotation: number,
  zoom: number,
  offset: CropOffset,
  background?: string
) => {
  const context = canvas.getContext('2d');
  if (!context) throw new Error('پردازش تصویر در مرورگر پشتیبانی نمی‌شود.');

  const { scale, offset: cropOffset } = getCropGeometry(bitmap, rotation, zoom, offset, canvas.width);
  context.clearRect(0, 0, canvas.width, canvas.height);
  if (background) {
    context.fillStyle = background;
    context.fillRect(0, 0, canvas.width, canvas.height);
  }
  context.save();
  context.translate(canvas.width / 2 + cropOffset.x, canvas.height / 2 + cropOffset.y);
  context.rotate((rotation * Math.PI) / 180);
  context.scale(scale, scale);
  context.drawImage(bitmap, -bitmap.width / 2, -bitmap.height / 2);
  context.restore();
};

const makeUploadDataUrl = (
  bitmap: ImageBitmap,
  rotation: number,
  zoom: number,
  offset: CropOffset
): string => {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const outputOffset = {
    x: offset.x * (canvas.width / PREVIEW_SIZE),
    y: offset.y * (canvas.height / PREVIEW_SIZE)
  };
  drawCrop(canvas, bitmap, rotation, zoom, outputOffset);

  const webp = canvas.toDataURL('image/webp', 0.82);
  if (webp.startsWith('data:image/webp;base64,') && webp.length <= WEBP_TARGET_LENGTH) {
    return webp;
  }

  const context = canvas.getContext('2d');
  if (!context) throw new Error('پردازش تصویر در مرورگر پشتیبانی نمی‌شود.');
  drawCrop(canvas, bitmap, rotation, zoom, outputOffset, '#ffffff');
  for (const quality of [0.84, 0.72, 0.58]) {
    const jpeg = canvas.toDataURL('image/jpeg', quality);
    if (jpeg.length <= WEBP_TARGET_LENGTH) return jpeg;
    if (quality === 0.58 && jpeg.length <= MAX_UPLOAD_DATA_URL_LENGTH) return jpeg;
  }

  throw new Error('حجم تصویر پس از فشرده‌سازی هنوز بیشتر از حد مجاز است؛ لطفاً تصویر کوچک‌تری انتخاب کنید.');
};

const loadOrientedBitmap = async (file: File): Promise<ImageBitmap> => {
  if (file.size > 20 * 1024 * 1024) {
    throw new Error('حجم تصویر بیش از ۲۰ مگابایت است؛ لطفاً فایل کوچک‌تری انتخاب کنید.');
  }
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    bitmap = await createImageBitmap(file);
  }

  if (!bitmap.width || !bitmap.height) {
    bitmap.close();
    throw new Error('ابعاد تصویر معتبر نیست.');
  }

  const longestSide = Math.max(bitmap.width, bitmap.height);
  if (longestSide <= MAX_SOURCE_DIMENSION) return bitmap;

  const ratio = MAX_SOURCE_DIMENSION / longestSide;
  const resizedCanvas = document.createElement('canvas');
  resizedCanvas.width = Math.max(1, Math.round(bitmap.width * ratio));
  resizedCanvas.height = Math.max(1, Math.round(bitmap.height * ratio));
  try {
    const context = resizedCanvas.getContext('2d');
    if (!context) throw new Error('آماده‌سازی تصویر در مرورگر ممکن نیست.');
    context.drawImage(bitmap, 0, 0, resizedCanvas.width, resizedCanvas.height);
    return await createImageBitmap(resizedCanvas);
  } finally {
    bitmap.close();
  }
};

export const AvatarCropModal: React.FC<AvatarCropModalProps> = ({
  file,
  isUploading,
  onCancel,
  onConfirm
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const bitmapRef = useRef<ImageBitmap | null>(null);
  const dragRef = useRef<{ pointerId: number; x: number; y: number } | null>(null);
  const [bitmap, setBitmap] = useState<ImageBitmap | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [submitError, setSubmitError] = useState('');
  const [rotation, setRotation] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState<CropOffset>({ x: 0, y: 0 });

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError('');
    setSubmitError('');
    setBitmap(null);
    void loadOrientedBitmap(file)
      .then(loadedBitmap => {
        if (!active) {
          loadedBitmap.close();
          return;
        }
        bitmapRef.current = loadedBitmap;
        setBitmap(loadedBitmap);
        setRotation(0);
        setZoom(1);
        setOffset({ x: 0, y: 0 });
      })
      .catch(err => {
        if (active) {
          setBitmap(null);
          setLoadError(err instanceof Error ? err.message : 'خواندن تصویر ناموفق بود.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      bitmapRef.current?.close();
      bitmapRef.current = null;
    };
  }, [file]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !bitmap) return;
    drawCrop(canvas, bitmap, rotation, zoom, offset);
  }, [bitmap, rotation, zoom, offset]);

  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const handleWheel = (event: WheelEvent) => {
      event.preventDefault();
      if (!bitmap || isUploading) return;
      setSubmitError('');
      const nextZoom = Number(Math.max(1, Math.min(3, zoomRef.current + (event.deltaY < 0 ? 0.05 : -0.05))).toFixed(2));
      setZoom(nextZoom);
      setOffset(prev => clampCropOffset(bitmap, rotation, nextZoom, prev, PREVIEW_SIZE));
    };
    canvas.addEventListener('wheel', handleWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', handleWheel);
  }, [bitmap, isUploading, rotation]);

  const handlePointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (isUploading || !bitmap) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId || !bitmap) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const scaleX = PREVIEW_SIZE / Math.max(1, rect.width);
    const scaleY = PREVIEW_SIZE / Math.max(1, rect.height);
    const deltaX = (event.clientX - drag.x) * scaleX;
    const deltaY = (event.clientY - drag.y) * scaleY;
    dragRef.current = { ...drag, x: event.clientX, y: event.clientY };
    setOffset(current => clampCropOffset(bitmap, rotation, zoom, { x: current.x + deltaX, y: current.y + deltaY }, PREVIEW_SIZE));
  };

  const handleConfirm = async () => {
    if (!bitmap || isUploading || loading) return;
    setSubmitError('');
    try {
      await onConfirm(makeUploadDataUrl(bitmap, rotation, zoom, offset));
    } catch (confirmError) {
      setSubmitError(confirmError instanceof Error ? confirmError.message : 'آماده‌سازی تصویر ناموفق بود.');
    }
  };

  return (
    <ModalPortal
      onClose={onCancel}
      closeOnBackdrop
      className="fixed inset-0 z-[90] flex items-center justify-center overflow-y-auto bg-[var(--habino-ink)]/60 p-4"
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="avatar-crop-title"
        dir="rtl"
        className="w-full max-w-md space-y-4 rounded-2xl border border-[var(--habino-border)] bg-[var(--habino-surface)] p-4 text-[var(--habino-ink-body)] sm:p-5"
      >
        <header className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Camera className="h-4 w-4 text-[var(--habino-accent)]" />
            <h2 id="avatar-crop-title" className="text-sm font-bold text-[var(--habino-ink)]">
              تنظیم تصویر پروفایل
            </h2>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="بستن و انصراف از برش تصویر"
            className="rounded-lg p-2 text-[var(--habino-ink-muted)] hover:bg-[var(--habino-surface-hover)] disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <p className="text-xs text-[var(--habino-ink-muted)]">
          تصویر را بکشید تا جابه‌جا شود؛ بزرگ‌نمایی را با اسلایدر یا چرخ ماوس روی قاب تنظیم کنید.
        </p>

        <div className="relative mx-auto aspect-square w-full max-w-[288px] overflow-hidden rounded-xl border border-[var(--habino-border)] bg-[var(--habino-surface-secondary)]">
          <canvas
            ref={canvasRef}
            width={PREVIEW_SIZE}
            height={PREVIEW_SIZE}
            aria-label="پیش‌نمایش برش تصویر پروفایل"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={event => {
              if (dragRef.current?.pointerId === event.pointerId) dragRef.current = null;
            }}
            onPointerCancel={() => { dragRef.current = null; }}
            className="block h-full w-full touch-none cursor-grab active:cursor-grabbing"
          />
          <div
            data-avatar-crop-frame
            aria-hidden="true"
            className="pointer-events-none absolute inset-[1%] rounded-2xl border-2 border-[var(--habino-accent-contrast)]/80"
          />
          {(loading || loadError) && (
            <div className="absolute inset-0 grid place-items-center bg-[var(--habino-surface)]/90 p-4 text-center text-xs">
              {loading ? 'در حال آماده‌سازی تصویر...' : loadError}
            </div>
          )}
        </div>

        <label className="block space-y-2 text-xs font-semibold text-[var(--habino-ink-body)]">
          <span className="flex items-center justify-between">
            <span>بزرگ‌نمایی</span>
            <span dir="ltr">{toPersianDigits(Math.round(zoom * 100))}٪</span>
          </span>
          <input
            type="range"
            min="1"
            max="3"
            step="0.05"
            value={zoom}
            disabled={!bitmap || isUploading}
            aria-label="تنظیم بزرگ‌نمایی تصویر پروفایل"
            onChange={event => {
              const nextZoom = Number(event.target.value);
              setSubmitError('');
              setZoom(nextZoom);
              if (bitmap) setOffset(prev => clampCropOffset(bitmap, rotation, nextZoom, prev, PREVIEW_SIZE));
            }}
            className="w-full accent-[var(--habino-accent)]"
          />
        </label>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              const nextRotation = (rotation + 90) % 360;
              setSubmitError('');
              setRotation(nextRotation);
              if (bitmap) setOffset(prev => clampCropOffset(bitmap, nextRotation, zoom, prev, PREVIEW_SIZE));
            }}
            disabled={!bitmap || isUploading}
            aria-label="چرخش ۹۰ درجه ساعت‌گرد"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] px-3.5 py-2 text-xs font-semibold text-[var(--habino-ink-body)] hover:bg-[var(--habino-surface-hover)] disabled:opacity-50"
          >
            <RotateCw className="h-3.5 w-3.5" />
            چرخش ۹۰ درجه
          </button>
          <button
            type="button"
            onClick={() => {
              setSubmitError('');
              setRotation(0);
              setZoom(1);
              setOffset({ x: 0, y: 0 });
            }}
            disabled={!bitmap || isUploading}
            aria-label="بازنشانی تنظیمات برش تصویر"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] px-3.5 py-2 text-xs font-semibold text-[var(--habino-ink-body)] hover:bg-[var(--habino-surface-hover)] disabled:opacity-50"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            بازنشانی
          </button>
        </div>

        {(submitError || (loadError && !loading)) && (
          <p role="alert" className="text-xs font-semibold text-[var(--habino-danger)]">{submitError || loadError}</p>
        )}

        <footer className="flex flex-wrap justify-end gap-2 border-t border-[var(--habino-border)] pt-3">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg border border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] px-3.5 py-2 text-xs font-semibold text-[var(--habino-ink-body)] hover:bg-[var(--habino-surface-hover)] disabled:opacity-50"
          >
            انصراف
          </button>
          <button
            type="button"
            onClick={() => void handleConfirm()}
            disabled={!bitmap || loading || Boolean(loadError) || isUploading}
            className="rounded-lg bg-[var(--habino-accent)] px-3.5 py-2 text-xs font-bold text-[var(--habino-accent-contrast)] hover:bg-[var(--habino-accent-hover)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isUploading ? 'در حال آماده‌سازی...' : 'تأیید و بارگذاری تصویر'}
          </button>
        </footer>
      </section>
    </ModalPortal>
  );
};
