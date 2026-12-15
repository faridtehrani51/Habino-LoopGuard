import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, Camera, FlipHorizontal, Laptop, RefreshCw, ScanLine, Smartphone, X, Zap } from 'lucide-react';
import { CompositeBarcodeScanner } from '../lib/scannerStrategy';
import { playScanBeep } from '../lib/barcodeEngine';
import { ModalPortal } from './common/ModalPortal';

interface BarcodeCameraScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onScan: (code: string) => void;
  title?: string;
  description?: string;
  continuous?: boolean;
}

export const BarcodeCameraScannerModal: React.FC<BarcodeCameraScannerModalProps> = ({
  isOpen,
  onClose,
  onScan,
  title = 'اسکن بارکد با دوربین',
  description = 'بارکد کالا را مقابل دوربین بگیرید',
  continuous = false
}) => {
  const isMobileDevice = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
  const [videoDevices, setVideoDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState(() => localStorage.getItem('habino_invoice_camera') || '');
  const [cameraMode, setCameraMode] = useState<'environment' | 'user'>(() => isMobileDevice ? 'environment' : 'user');
  const [isMirrored, setIsMirrored] = useState(() => !isMobileDevice);
  const [isTorchSupported, setIsTorchSupported] = useState(false);
  const [torchEnabled, setTorchEnabled] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraRetryCount, setCameraRetryCount] = useState(0);
  const [lastScanned, setLastScanned] = useState('');
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scannerRef = useRef<CompositeBarcodeScanner | null>(null);
  const scanLoopRef = useRef<number | null>(null);
  const scanningRef = useRef(false);
  const onScanRef = useRef(onScan);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onScanRef.current = onScan;
    onCloseRef.current = onClose;
  }, [onScan, onClose]);

  useEffect(() => {
    try {
      if (selectedDeviceId) localStorage.setItem('habino_invoice_camera', selectedDeviceId);
      else localStorage.removeItem('habino_invoice_camera');
    } catch (error) {
      console.warn('Could not persist invoice camera selection:', error);
    }
  }, [selectedDeviceId]);

  const stopCamera = () => {
    scanningRef.current = false;
    if (scanLoopRef.current !== null) {
      cancelAnimationFrame(scanLoopRef.current);
      scanLoopRef.current = null;
    }
    scannerRef.current?.reset();
    scannerRef.current = null;
    streamRef.current?.getTracks().forEach(track => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setTorchEnabled(false);
    setIsTorchSupported(false);
  };

  const refreshVideoDevices = async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      setVideoDevices(devices.filter(device => device.kind === 'videoinput'));
    } catch (error) {
      console.error('Could not enumerate invoice cameras:', error);
      setCameraError('فهرست دوربین‌ها دریافت نشد؛ مجوز دوربین را بررسی و دوباره تلاش کنید.');
    }
  };

  useEffect(() => {
    if (!isOpen) {
      stopCamera();
      return;
    }
    let active = true;
    let lastCode = '';
    let lastScanAt = 0;
    setCameraError(null);
    setLastScanned('');

    const startCamera = async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('مرورگر از دوربین پشتیبانی نمی‌کند.');
        }
        const video: MediaTrackConstraints = selectedDeviceId
          ? { deviceId: { exact: selectedDeviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }
          : isMobileDevice || cameraMode === 'environment'
            ? { facingMode: { ideal: cameraMode }, width: { ideal: 1280 }, height: { ideal: 720 } }
            : { width: { ideal: 1280 }, height: { ideal: 720 } };
        const stream = await navigator.mediaDevices.getUserMedia({ video });
        if (!active) {
          stream.getTracks().forEach(track => track.stop());
          return;
        }
        streamRef.current = stream;
        const track = stream.getVideoTracks()[0];
        const capabilities = track?.getCapabilities?.() as MediaTrackCapabilities & { torch?: boolean } | undefined;
        setIsTorchSupported(Boolean(capabilities?.torch));
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }

        const scanner = new CompositeBarcodeScanner();
        scannerRef.current = scanner;
        await scanner.getBestStrategy();
        if (!active) {
          scanner.reset();
          if (scannerRef.current === scanner) scannerRef.current = null;
          return;
        }
        await refreshVideoDevices();
        if (!active) return;
        scanningRef.current = true;

        const scanFrame = async () => {
          const videoElement = videoRef.current;
          if (!active || !scanningRef.current || !videoElement || videoElement.readyState < 2) {
            if (active && scanningRef.current) scanLoopRef.current = requestAnimationFrame(scanFrame);
            return;
          }
          try {
            const result = await scannerRef.current?.scanFrame(videoElement);
            if (result?.text) {
              const now = Date.now();
              if (result.text !== lastCode || now - lastScanAt >= 2200) {
                lastCode = result.text;
                lastScanAt = now;
                setLastScanned(result.text);
                playScanBeep();
                onScanRef.current(result.text);
                if (!continuous) {
                  stopCamera();
                  onCloseRef.current();
                  return;
                }
              }
            }
          } catch (error) {
            console.warn('Invoice barcode frame decode failed:', error);
          }
          if (active && scanningRef.current) scanLoopRef.current = requestAnimationFrame(scanFrame);
        };
        scanLoopRef.current = requestAnimationFrame(scanFrame);
      } catch (error) {
        if (!active) return;
        console.error('Could not start invoice camera scanner:', error);
        const cameraErrorValue = error as DOMException;
        setCameraError(cameraErrorValue.name === 'NotAllowedError'
          ? 'دسترسی به دوربین رد شد؛ اجازه دسترسی دوربین را در مرورگر فعال کنید.'
          : cameraErrorValue.name === 'NotReadableError'
            ? 'دوربین توسط برنامه دیگری استفاده می‌شود یا قابل شروع نیست.'
            : cameraErrorValue.message || 'شروع دوربین ناموفق بود.');
      }
    };

    void startCamera();
    return () => {
      active = false;
      stopCamera();
    };
  }, [isOpen, selectedDeviceId, cameraMode, continuous, cameraRetryCount]);

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    const next = !torchEnabled;
    try {
      await track.applyConstraints({ advanced: [{ torch: next } as MediaTrackConstraintSet] });
      setTorchEnabled(next);
    } catch (error) {
      console.warn('Could not toggle invoice camera torch:', error);
      setCameraError('چراغ‌قوه این دوربین قابل تغییر نیست.');
    }
  };

  if (!isOpen) return null;

  return (
    <ModalPortal onClose={() => {
      stopCamera();
      onCloseRef.current();
    }}>
      <section role="dialog" aria-modal="true" aria-label="اسکن بارکد فاکتور" className="w-full max-w-lg overflow-hidden rounded-3xl border border-[var(--habino-border)] bg-[var(--habino-surface)] text-[var(--habino-ink)] shadow-2xl">
        <header className="flex items-center justify-between gap-3 border-b border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] p-4">
          <div className="flex min-w-0 items-center gap-2">
            <ScanLine className="h-5 w-5 shrink-0 text-[var(--habino-brand)]" />
            <div className="min-w-0">
              <h2 className="text-sm font-bold">{title}</h2>
                  <p className="text-[11px] text-[var(--habino-ink-muted)]">{description}</p>
            </div>
          </div>
          <button type="button" onClick={() => { stopCamera(); onCloseRef.current(); }} aria-label="بستن" className="rounded-lg p-2 text-[var(--habino-ink-muted)] hover:bg-[var(--habino-brand-soft)]">
            <X className="h-5 w-5" />
          </button>
        </header>

        <div className="relative aspect-video bg-black">
          <video ref={videoRef} className={`h-full w-full object-contain ${isMirrored ? 'scale-x-[-1]' : ''}`} playsInline autoPlay muted />
          <div className="pointer-events-none absolute inset-[12%] rounded-2xl border-2 border-emerald-400/90" />
          {lastScanned && <div role="status" className="absolute inset-x-3 bottom-3 rounded-xl bg-emerald-950/90 p-2 text-center font-mono text-sm text-white">{lastScanned}</div>}
          <div className="absolute left-3 top-3 flex gap-1">
            <button type="button" onClick={() => setIsMirrored(value => !value)} className="rounded-lg bg-black/60 p-2 text-white" aria-label="تغییر حالت آینه‌ای">
              <FlipHorizontal className="h-4 w-4" />
            </button>
            {isTorchSupported && <button type="button" onClick={() => void toggleTorch()} className={`rounded-lg p-2 ${torchEnabled ? 'bg-amber-400 text-black' : 'bg-black/60 text-white'}`} aria-label="چراغ‌قوه">
              <Zap className="h-4 w-4" />
            </button>}
          </div>
        </div>

        {cameraError && (
          <div role="alert" className="flex items-center justify-between gap-2 border-t border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
            <span className="flex items-center gap-2"><AlertCircle className="h-4 w-4 shrink-0" />{cameraError}</span>
            <button type="button" onClick={() => setCameraRetryCount(count => count + 1)} className="shrink-0 rounded-lg bg-rose-700 px-3 py-1.5 font-bold text-white">تلاش مجدد</button>
          </div>
        )}

        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] p-3">
          <div className="flex min-w-0 items-center gap-1">
            <select value={selectedDeviceId} onChange={event => setSelectedDeviceId(event.target.value)} aria-label="انتخاب دوربین" className="min-w-0 max-w-48 rounded-lg border border-[var(--habino-border)] bg-[var(--habino-surface)] px-2 py-2 text-xs">
              <option value="">انتخاب خودکار دوربین</option>
              {videoDevices.map((device, index) => <option key={device.deviceId || index} value={device.deviceId}>{device.label || `دوربین ${index + 1}`}</option>)}
            </select>
            <button type="button" onClick={() => void refreshVideoDevices()} aria-label="بازخوانی فهرست دوربین‌ها" className="rounded-lg p-2 text-[var(--habino-ink-muted)] hover:bg-[var(--habino-brand-soft)]">
              <RefreshCw className="h-4 w-4" />
            </button>
          </div>
          <div className="flex items-center gap-1">
            <button type="button" onClick={() => { setCameraMode('environment'); setSelectedDeviceId(''); setIsMirrored(false); }} aria-pressed={cameraMode === 'environment'} className={`rounded-lg p-2 ${cameraMode === 'environment' ? 'bg-[var(--habino-brand)] text-[var(--habino-brand-ink)]' : 'text-[var(--habino-ink-muted)]'}`} title="دوربین پشت">
              <Smartphone className="h-4 w-4" />
            </button>
            <button type="button" onClick={() => { setCameraMode('user'); setSelectedDeviceId(''); setIsMirrored(true); }} aria-pressed={cameraMode === 'user'} className={`rounded-lg p-2 ${cameraMode === 'user' ? 'bg-[var(--habino-brand)] text-[var(--habino-brand-ink)]' : 'text-[var(--habino-ink-muted)]'}`} title="وب‌کم یا دوربین جلو">
              <Laptop className="h-4 w-4" />
            </button>
            <button type="button" onClick={() => { stopCamera(); onCloseRef.current(); }} className="rounded-lg bg-[var(--habino-brand)] px-4 py-2 text-xs font-bold text-[var(--habino-brand-ink)]">
              بستن
            </button>
          </div>
        </footer>
      </section>
    </ModalPortal>
  );
};
