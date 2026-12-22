import React, { useEffect, useRef, useState } from 'react';
import { Bell, CheckCircle2, MessageSquare, Package, ReceiptText } from 'lucide-react';

export interface SmartNotification {
  id: string;
  kind: 'check' | 'installment' | 'inventory' | 'mention' | 'crm_message';
  title: string;
  detail: string;
  overdue: boolean;
  moduleId: 'checks' | 'installments' | 'inventory' | 'invoices' | 'ledger' | 'crm';
  threadId?: string;
}

export const NotificationBellPopover: React.FC<{
  notifications: SmartNotification[];
  onNavigate: (notification: SmartNotification) => void;
  seenKey: string;
}> = ({ notifications, onNavigate, seenKey }) => {
  const [open, setOpen] = useState(false);
  const [seenToday, setSeenToday] = useState(false);
  const panelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setSeenToday(localStorage.getItem(seenKey) === new Date().toISOString().slice(0, 10));
  }, [seenKey]);

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: PointerEvent) => {
      if (!panelRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const closeEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', closeOutside, true);
    document.addEventListener('keydown', closeEscape, true);
    return () => {
      document.removeEventListener('pointerdown', closeOutside, true);
      document.removeEventListener('keydown', closeEscape, true);
    };
  }, [open]);

  const markSeen = () => {
    localStorage.setItem(seenKey, new Date().toISOString().slice(0, 10));
    setSeenToday(true);
  };

  const crmUnreadCount = notifications.filter(notification => notification.kind === 'crm_message').length;
  const otherNotificationCount = notifications.length - crmUnreadCount;
  const badgeCount = crmUnreadCount + (seenToday ? 0 : otherNotificationCount);

  return (
    <div ref={panelRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen(current => !current)}
        aria-expanded={open}
        className="relative flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--habino-border)] bg-[var(--habino-surface)] text-[var(--habino-ink-muted)] transition-colors hover:text-[var(--habino-accent)]"
      >
        <Bell className="h-4 w-4" aria-hidden="true" />
        <span className="sr-only">اعلان‌ها و یادآورها</span>
        {badgeCount > 0 && (
          <span className="absolute -left-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[9px] font-bold text-white">
            {badgeCount > 99 ? '99+' : badgeCount}
          </span>
        )}
      </button>
      {open && (
        <div
          role="dialog"
          aria-label="اعلان‌ها و یادآورها"
          className="fixed left-3 right-3 top-16 z-[70] max-h-[calc(100dvh-5rem)] overflow-y-auto rounded-2xl border border-[var(--habino-border)] bg-[var(--habino-surface)] p-3 shadow-2xl sm:absolute sm:left-0 sm:right-auto sm:top-11 sm:w-80"
        >
          <div className="mb-2 flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-[var(--habino-ink)]">اعلان‌ها و یادآورها</h2>
            {otherNotificationCount > 0 && (
              <button type="button" onClick={markSeen} className="text-[11px] font-bold text-[var(--habino-accent)]">
                یادآورها دیده شد
              </button>
            )}
          </div>
          {notifications.length === 0 ? (
            <p className="py-5 text-center text-xs text-[var(--habino-ink-muted)]">یادآور فوری وجود ندارد.</p>
          ) : (
            <div className="space-y-1">
              {notifications.map(notification => {
                const Icon = notification.kind === 'inventory'
                  ? Package
                  : notification.kind === 'installment'
                    ? ReceiptText
                    : notification.kind === 'crm_message'
                      ? MessageSquare
                      : notification.kind === 'mention'
                      ? Bell
                      : CheckCircle2;
                return (
                  <button
                    key={notification.id}
                    type="button"
                    onClick={() => {
                      onNavigate(notification);
                      setOpen(false);
                    }}
                    className={`w-full rounded-xl px-3 py-2 text-right transition-colors hover:bg-[var(--habino-surface-hover)] ${
                      notification.kind === 'crm_message' ? 'bg-[var(--habino-surface-hover)]/60' : ''
                    }`}
                  >
                    <span className="flex items-start gap-2">
                      <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${
                        notification.overdue ? 'text-red-500' :
                          notification.kind === 'crm_message' ? 'text-indigo-600' : 'text-amber-500'
                      }`} />
                      <span className="min-w-0">
                        <span className="block text-xs font-bold text-[var(--habino-ink)]">{notification.title}</span>
                        <span className="mt-0.5 block text-[11px] leading-5 text-[var(--habino-ink-muted)]">{notification.detail}</span>
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
