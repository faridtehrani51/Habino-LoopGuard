import React from 'react';
import {
  ArrowLeft,
  BookOpen,
  Calendar,
  FolderTree,
  Layers,
  Receipt,
  Scale,
  ShieldCheck,
  UserCheck,
  Users
} from 'lucide-react';
import { formatCurrency } from '../../lib/currencyUtils';
import type { CurrencyType } from '../../types';
import { LEDGER_VIEW_LABELS_FA, type LedgerViewId } from './types';

interface LedgerHubViewProps {
  accountingEntryCount: number;
  grandDebit: number;
  grandCredit: number;
  isBalanced: boolean;
  currency: CurrencyType;
  isPlatformAdmin: boolean;
  canWrite: boolean;
  onNavigate: (view: LedgerViewId) => void;
  banner?: React.ReactNode;
}

const shortcutIcons: Partial<Record<LedgerViewId, React.ComponentType<{ className?: string }>>> = {
  manual: Receipt,
  journal: Layers,
  ledger: BookOpen,
  tafsili: Users,
  trial: Scale,
  contacts: UserCheck,
  chart: FolderTree,
  closing: Calendar,
  ocr: Receipt,
  verification: ShieldCheck
};

const shortcutDescriptions: Partial<Record<LedgerViewId, string>> = {
  manual: 'فرم مستقل ثبت سند دوبل ساده یا مرکب',
  journal: 'فهرست ترتیبی اسناد ثبت‌شده و یادداشت‌ها',
  ledger: 'کارت حساب‌ها، مانده در گردش و فیلتر معین',
  tafsili: 'مدیریت اشخاص، شرکا و مراکز هزینه (سطح ۴)',
  trial: 'گزارش تراز ۲، ۴ و ۶ ستونی با خروجی اکسل',
  contacts: 'کارنامه مانده، مطالبات، تعهدات و یادآور',
  chart: 'درخت حساب‌های گروه، کل، معین و تعریف معین',
  closing: 'صدور سند اختتامیه و افتتاحیه سال مالی',
  ocr: 'استخراج و آماده‌سازی اسناد مالی با OCR',
  verification: 'آزمون خودکار توازن دفاتر و سلامت اسناد'
};

export const LedgerHubView: React.FC<LedgerHubViewProps> = ({
  accountingEntryCount,
  grandDebit,
  grandCredit,
  isBalanced,
  currency,
  isPlatformAdmin,
  canWrite,
  onNavigate,
  banner
}) => {
  const views: LedgerViewId[] = ([
    'manual',
    'journal',
    'ledger',
    'tafsili',
    'trial',
    'contacts',
    'chart',
    'closing',
    ...(isPlatformAdmin ? ['ocr', 'verification'] as LedgerViewId[] : [])
  ] as LedgerViewId[]).filter(view => (view !== 'manual' && view !== 'closing') || canWrite);

  return (
    <div id="ledger-hub" className="space-y-4">
      <header>
        <h1 className="text-xl font-black text-[var(--habino-ink)]">مالی و حسابداری</h1>
        <p className="mt-1 text-xs text-[var(--habino-ink-muted)]">داشبورد مالی و دسترسی مستقیم به هر بخش مستقل حسابداری.</p>
      </header>

      {banner}

      <section aria-label="خلاصه مالی" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          ['تعداد آرتیکل‌های ثبتی', accountingEntryCount.toLocaleString('fa-IR')],
          ['گردش بدهکار کل', formatCurrency(grandDebit, currency)],
          ['گردش بستانکار کل', formatCurrency(grandCredit, currency)],
          ['وضعیت توازن دفاتر', isBalanced ? 'تراز' : 'دارای ناترازی']
        ].map(([label, value]) => (
          <div key={label} className="rounded-2xl border border-[var(--habino-border)] bg-[var(--habino-surface)] p-4">
            <p className="text-[11px] font-semibold text-[var(--habino-ink-muted)]">{label}</p>
            <strong className="mt-2 block text-sm font-mono tabular-nums text-[var(--habino-ink)]">{value}</strong>
          </div>
        ))}
      </section>

      <section aria-label="میانبرهای مالی" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {views.map(view => {
          const Icon = shortcutIcons[view] || BookOpen;
          return (
            <button
              type="button"
              id={`ledger-hub-card-${view}`}
              key={view}
              onClick={() => onNavigate(view)}
              className="group flex min-h-24 cursor-pointer items-center justify-between gap-3 rounded-2xl border border-[var(--habino-border)] bg-[var(--habino-surface)] p-4 text-start transition-colors hover:border-[var(--habino-brand)]"
            >
              <span className="flex items-center gap-3 min-w-0">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-[var(--habino-border)] bg-[var(--habino-canvas)] text-[var(--habino-brand)]">
                  <Icon className="h-5 w-5" />
                </span>
                <span className="min-w-0">
                  <strong className="block text-sm text-[var(--habino-ink)]">{LEDGER_VIEW_LABELS_FA[view]}</strong>
                  <span className="mt-1 block text-[11px] text-[var(--habino-ink-muted)]">
                    {shortcutDescriptions[view] || 'باز کردن بخش'}
                  </span>
                </span>
              </span>
              <ArrowLeft className="h-4 w-4 shrink-0 text-[var(--habino-ink-muted)] transition-transform group-hover:-translate-x-1" />
            </button>
          );
        })}
      </section>
    </div>
  );
};
