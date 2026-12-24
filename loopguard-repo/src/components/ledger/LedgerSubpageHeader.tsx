import React from 'react';
import { ArrowRight } from 'lucide-react';
import { LEDGER_VIEW_LABELS_FA, type LedgerViewId } from './types';

interface LedgerSubpageHeaderProps {
  view: Exclude<LedgerViewId, 'overview'>;
  description: string;
  onBack: () => void;
  actions?: React.ReactNode;
}

export const LedgerSubpageHeader: React.FC<LedgerSubpageHeaderProps> = ({
  view,
  description,
  onBack,
  actions
}) => (
  <header className="mb-3 flex flex-col gap-3 rounded-2xl border border-[var(--habino-border)] bg-[var(--habino-surface)] p-4 sm:flex-row sm:items-center sm:justify-between">
    <div>
      <h2 className="text-lg font-black text-[var(--habino-ink)]">{LEDGER_VIEW_LABELS_FA[view]}</h2>
      <p className="mt-1 text-xs leading-5 text-[var(--habino-ink-muted)]">{description}</p>
    </div>
    <div className="flex flex-wrap items-center gap-2">
      {actions}
      <button
        type="button"
        onClick={onBack}
        className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-xl border border-[var(--habino-border)] bg-[var(--habino-canvas)] px-3 py-2 text-xs font-bold text-[var(--habino-ink)] transition-colors hover:border-[var(--habino-brand)]"
      >
        <ArrowRight className="h-4 w-4" />
        بازگشت به مالی و حسابداری
      </button>
    </div>
  </header>
);
