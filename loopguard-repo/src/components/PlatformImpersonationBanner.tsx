import React, { useEffect, useState } from 'react';
import { ArrowRight, Eye, LogOut, ShieldAlert } from 'lucide-react';
import { useAccounting } from '../lib/store';

interface PlatformImpersonationBannerProps {
  onShowTenantPreview?: () => void;
  onBackToAdmin?: () => void;
}

export const PlatformImpersonationBanner: React.FC<PlatformImpersonationBannerProps> = ({
  onShowTenantPreview,
  onBackToAdmin
}) => {
  const { activeTenant, impersonationSession, exitImpersonation } = useAccounting();
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    if (!impersonationSession?.isActive) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [impersonationSession?.isActive]);

  if (!impersonationSession?.isActive || !impersonationSession.expiresAt) return null;

  const remainingMs = Math.max(0, new Date(impersonationSession.expiresAt).getTime() - now);
  const remainingMinutes = Math.floor(remainingMs / 60_000);
  const remainingSeconds = Math.floor((remainingMs % 60_000) / 1000);
  const isAdminRoute = typeof window !== 'undefined' && window.location.pathname.startsWith('/admin');

  const navigateBackToAdmin = () => {
    if (onBackToAdmin) {
      onBackToAdmin();
      return;
    }
    if (typeof window !== 'undefined') {
      window.history.pushState({}, '', '/admin');
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
  };

  const handleExitImpersonation = async () => {
    await exitImpersonation();
    if (!isAdminRoute) {
      navigateBackToAdmin();
    }
  };

  return (
    <div className="habino-impersonation-banner sticky top-0 z-[60] flex flex-wrap items-center justify-between gap-3 border-b px-4 py-2" dir="rtl">
      <div className="flex items-center gap-2 text-xs font-bold">
        <ShieldAlert className="h-4 w-4 shrink-0 text-orange-700 dark:text-amber-400" />
        <span>مشاهده پشتیبانی فقط‌خواندنی: {activeTenant?.name || 'مستأجر'}</span>
        <span aria-hidden="true" className="habino-impersonation-banner__separator">·</span>
        <span className="tabular-nums">
          زمان باقی‌مانده: {String(remainingMinutes).padStart(2, '0')}:{String(remainingSeconds).padStart(2, '0')}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {isAdminRoute && onShowTenantPreview && (
          <button
            type="button"
            onClick={onShowTenantPreview}
            className="habino-brand-button inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[11px] font-bold cursor-pointer"
          >
            <Eye className="h-3.5 w-3.5" />
            نمایش صفحه مستأجر
          </button>
        )}
        {!isAdminRoute && (
          <button
            type="button"
            onClick={navigateBackToAdmin}
            className="habino-brand-button inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[11px] font-bold cursor-pointer"
          >
            <ArrowRight className="h-3.5 w-3.5" />
            بازگشت به پنل پشتیبانی
          </button>
        )}
        <button
          type="button"
          onClick={() => void handleExitImpersonation()}
          className="habino-neutral-button inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[11px] font-bold cursor-pointer"
        >
          <LogOut className="h-3.5 w-3.5" />
          خروج از حالت پشتیبانی
        </button>
      </div>
    </div>
  );
};

export default PlatformImpersonationBanner;
