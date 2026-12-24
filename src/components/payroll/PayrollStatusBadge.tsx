import React from 'react';

export interface PayrollStatusBadgeProps {
  status: 'draft' | 'calculated' | 'approved' | 'posted_to_ledger';
  compact?: boolean;
}

export const PayrollStatusBadge: React.FC<PayrollStatusBadgeProps> = ({
  status,
  compact = false
}) => {
  const label =
    status === 'posted_to_ledger'
      ? 'ثبت در دفتر کل'
      : status === 'approved'
        ? 'تأییدشده'
        : status === 'calculated'
          ? 'محاسبه‌شده'
          : 'پیش‌نویس';
  const tone =
    status === 'posted_to_ledger'
      ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
      : status === 'approved'
        ? 'bg-[var(--habino-accent-soft)] text-[var(--habino-accent)] border-[var(--habino-border)]'
        : 'bg-[var(--habino-surface-secondary)] text-[var(--habino-ink-muted)] border-[var(--habino-border)]';

  return (
    <span className={`inline-flex items-center rounded-full border ${compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2.5 py-1 text-xs'} font-bold ${tone}`}>
      {label}
    </span>
  );
};
