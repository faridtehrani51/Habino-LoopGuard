import React from 'react';
import { Landmark } from 'lucide-react';

export const BankLogo: React.FC<{ bankName?: string }> = ({ bankName }) => (
  <span
    data-bank-logo="fallback"
    role="img"
    aria-label={bankName ? `نشان عمومی ${bankName}` : 'نشان عمومی بانک'}
    title={bankName ? `نشان عمومی ${bankName}` : 'نشان عمومی بانک'}
    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] text-[var(--habino-ink-muted)]"
  >
    <Landmark className="h-5 w-5" aria-hidden="true" />
  </span>
);
