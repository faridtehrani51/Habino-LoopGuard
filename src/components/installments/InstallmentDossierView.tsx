import React, { useMemo } from 'react';
import { Printer } from 'lucide-react';
import { formatCurrency } from '../../lib/currencyUtils';
import { printElementInPortal } from '../../lib/printPortal';
import { CurrencyType, Invoice, Installment } from '../../types';
import { downloadCsvWithBom } from './InstallmentPrintUtils';

interface Props {
  invoice?: Invoice;
  installments: Installment[];
  currency: CurrencyType;
  settingsName: string;
  clientName: string;
  canManage: boolean;
  onReceive: (installment: Installment) => void;
  onBack: () => void;
}

const roundMoney = (val: number) => Math.round((val + Number.EPSILON) * 100) / 100;

export const InstallmentDossierView: React.FC<Props> = ({
  invoice,
  installments,
  currency,
  settingsName,
  clientName,
  canManage,
  onReceive,
  onBack
}) => {
  const plan = (invoice?.metadata?.installmentPlan || {}) as Record<string, any>;
  const sortedInstallments = useMemo(
    () => [...installments].sort((a, b) => a.installmentNumber - b.installmentNumber),
    [installments]
  );

  const sumPrincipal = useMemo(
    () => roundMoney(sortedInstallments.reduce((sum, item) => sum + (Number(item.principalAmount) || 0), 0)),
    [sortedInstallments]
  );
  const sumInterest = useMemo(
    () => roundMoney(sortedInstallments.reduce((sum, item) => sum + (Number(item.interestAmount) || 0), 0)),
    [sortedInstallments]
  );
  const sumService = useMemo(
    () => roundMoney(sortedInstallments.reduce((sum, item) => sum + (Number(item.serviceFeeAmount) || 0), 0)),
    [sortedInstallments]
  );
  const sumAmount = useMemo(
    () => roundMoney(sortedInstallments.reduce((sum, item) => sum + (Number(item.amount) || 0), 0)),
    [sortedInstallments]
  );
  const sumPaid = useMemo(
    () => roundMoney(sortedInstallments.reduce((sum, item) => sum + (Number(item.paidAmount) || 0), 0)),
    [sortedInstallments]
  );
  const sumPenalty = useMemo(
    () => roundMoney(sortedInstallments.reduce((sum, item) => sum + (Number(item.penaltyAmount) || 0), 0)),
    [sortedInstallments]
  );
  const sumRemaining = useMemo(
    () => roundMoney(sortedInstallments.reduce((sum, item) => sum + Math.max(0, (Number(item.amount) || 0) - (Number(item.paidAmount) || 0)), 0)),
    [sortedInstallments]
  );

  const principal = Number(plan.principalAmount || sumPrincipal);
  const interest = Number(plan.interestAmount ?? sumInterest);
  const service = Number(plan.serviceFeeAmount ?? sumService);
  const total = roundMoney(principal + interest + service);
  const legacyMetadata = !plan.totalInstallments && plan.monthlyCommissionRate === undefined;
  const baseInstallmentAmount = sortedInstallments[0]?.amount ?? 0;
  const lastInstallmentAmount = sortedInstallments[sortedInstallments.length - 1]?.amount ?? 0;
  const hasRoundingAdjustment = sortedInstallments.length > 1 && Math.abs(lastInstallmentAmount - baseInstallmentAmount) > 0.01;

  const scheduleRows = useMemo(() => {
    let runningPrincipal = principal;
    return sortedInstallments.map(item => {
      const openingPrincipal = roundMoney(Math.max(0, runningPrincipal));
      const itemPrincipal = Number(item.principalAmount) || 0;
      const closingPrincipal = roundMoney(Math.max(0, openingPrincipal - itemPrincipal));
      runningPrincipal = closingPrincipal;
      return { item, openingPrincipal, closingPrincipal };
    });
  }, [sortedInstallments, principal]);

  const handleCsv = () => {
    downloadCsvWithBom(
      `installments-${invoice?.invoiceNumber || 'contract'}.csv`,
      [
        'شماره قسط',
        'سررسید',
        'مانده اصل ابتدا',
        'اصل قسط',
        'بهره',
        'خدمات',
        'جمع قسط',
        'وصول‌شده کل',
        'اصل وصول‌شده',
        'بهره وصول‌شده',
        'خدمات وصول‌شده',
        'جریمه',
        'مانده قسط',
        'مانده اصل پایان',
        'وضعیت',
        'تاریخ تسویه'
      ],
      scheduleRows.map(({ item, openingPrincipal, closingPrincipal }) => [
        item.installmentNumber,
        item.dueDate,
        openingPrincipal,
        item.principalAmount,
        item.interestAmount,
        item.serviceFeeAmount,
        item.amount,
        item.paidAmount,
        item.paidPrincipalAmount || 0,
        item.paidInterestAmount || 0,
        item.paidServiceFeeAmount || 0,
        item.penaltyAmount || 0,
        Math.max(0, item.amount - item.paidAmount),
        closingPrincipal,
        item.status === 'paid' ? 'تسویه‌شده' : item.status === 'overdue' ? 'معوق' : 'در انتظار',
        item.paidDate || ''
      ])
    );
  };

  return (
    <section className="space-y-4" aria-label="پرونده اقساط فاکتور">
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="rounded-lg border border-[var(--habino-border)] bg-[var(--habino-surface)] px-3 py-2 text-sm font-semibold text-[var(--habino-ink)] hover:bg-[var(--habino-surface-secondary)]"
        >
          بازگشت به فهرست قراردادها
        </button>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleCsv}
            className="rounded-lg border border-[var(--habino-border)] bg-[var(--habino-surface)] px-3 py-2 text-sm font-semibold text-[var(--habino-ink)] hover:bg-[var(--habino-surface-secondary)]"
          >
            دانلود CSV
          </button>
          <button
            type="button"
            onClick={() => printElementInPortal('installment-detail-print', ['habino-installment-print'])}
            className="inline-flex items-center gap-2 rounded-lg bg-[var(--habino-accent)] px-3 py-2 text-sm font-semibold text-[var(--habino-accent-contrast)]"
          >
            <Printer className="h-4 w-4" /> چاپ پرونده اقساط
          </button>
        </div>
      </div>

      <div
        id="installment-detail-print"
        className="space-y-4 rounded-2xl border border-[var(--habino-border)] bg-[var(--habino-surface)] p-5 text-[var(--habino-ink)]"
      >
        <header className="border-b border-[var(--habino-border)] pb-3 text-center">
          <h3 className="text-lg font-bold">{settingsName || 'هابینو'} — برنامه و سوابق اقساط</h3>
          <p className="mt-1 text-sm text-[var(--habino-ink-muted)]">
            خریدار: {clientName} · فاکتور: {invoice?.invoiceNumber || '—'}
          </p>
        </header>

        {legacyMetadata && (
          <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
            مبانی نرخ در زمان ثبت ذخیره نشده بود؛ مقادیر از جدول اقساط ثبت‌شده استخراج شده‌اند.
          </p>
        )}

        <div className="grid grid-cols-2 gap-3 rounded-xl border border-[var(--habino-border)] bg-[var(--habino-canvas)] p-3.5 text-sm sm:grid-cols-4">
          <p>اصل بدهی: <strong>{formatCurrency(principal, currency)}</strong></p>
          <p>تعداد اقساط: <strong>{plan.totalInstallments || sortedInstallments.length}</strong></p>
          <p>اولین سررسید: <strong className="font-mono">{plan.firstDueDate || sortedInstallments[0]?.dueDate || '—'}</strong></p>
          <p>نرخ کارمزد ماهیانه: <strong>{plan.monthlyCommissionRate !== undefined ? `${plan.monthlyCommissionRate}%` : 'نامشخص'}</strong></p>
          <p>کارمزد کل (20501): <strong>{formatCurrency(interest, currency)}</strong></p>
          <p>هزینه عملیات (20502): <strong>{formatCurrency(service, currency)}</strong></p>
          <p>جمع قابل تقسیط: <strong>{formatCurrency(total, currency)}</strong></p>
          <p>
            روش محاسبه:{' '}
            <strong>
              {plan.headInterest
                ? 'بهره رأس'
                : plan.amortizationMode === 'equal_installment_pmt'
                  ? 'قسط مساوی PMT'
                  : 'مبنای ثبت‌شده'}
            </strong>
          </p>
          <p>مبلغ پایه قسط: <strong>{formatCurrency(baseInstallmentAmount, currency)}</strong></p>
          <p>
            قسط آخر: <strong>{formatCurrency(lastInstallmentAmount, currency)}</strong>
            {hasRoundingAdjustment ? ' (تعدیل گردکردن)' : ''}
          </p>
          <p>تأییدکننده: <strong>{plan.approvedBy || 'ثبت‌شده قبلی'}</strong></p>
          <p>تاریخ تأیید: <strong className="font-mono text-xs">{plan.approvedAt || '—'}</strong></p>
        </div>

        {(plan.headInterest || plan.formulaDescriptionFa || plan.roundingPolicyFa) && (
          <div className="space-y-1 rounded-lg border border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] p-3 text-xs text-[var(--habino-ink-muted)]">
            {plan.headInterest && (
              <p>
                ضریب ماه‌های مؤثر بهره رأس: <strong>{plan.effectiveMonths ?? ((sortedInstallments.length + 1) / 2)}</strong> ماه
                {' '}(فرمول: (تعداد اقساط + ۱) ÷ ۲)
              </p>
            )}
            {plan.formulaDescriptionFa && <p>{plan.formulaDescriptionFa}</p>}
            {plan.roundingPolicyFa && <p>{plan.roundingPolicyFa}</p>}
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full min-w-[1260px] border-collapse text-right text-xs">
            <thead>
              <tr className="border-b border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] text-[var(--habino-ink)]">
                <th className="p-2.5">شماره قسط</th>
                <th className="p-2.5">سررسید</th>
                <th className="p-2.5">مانده اصل ابتدا</th>
                <th className="p-2.5">اصل قسط</th>
                <th className="p-2.5">بهره/کارمزد</th>
                <th className="p-2.5">خدمات</th>
                <th className="p-2.5">جمع قسط</th>
                <th className="p-2.5">وصول‌شده (تفکیک)</th>
                <th className="p-2.5">جریمه</th>
                <th className="p-2.5">مانده قسط</th>
                <th className="p-2.5">مانده اصل پایان</th>
                <th className="p-2.5">وضعیت / تسویه</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--habino-border)]">
              {scheduleRows.map(({ item, openingPrincipal, closingPrincipal }) => (
                <tr key={item.id}>
                  <td className="p-2.5 font-semibold">{item.installmentNumber} از {item.totalInstallments}</td>
                  <td className="p-2.5 font-mono">{item.dueDate}</td>
                  <td className="p-2.5">{formatCurrency(openingPrincipal, currency)}</td>
                  <td className="p-2.5">{formatCurrency(item.principalAmount, currency)}</td>
                  <td className="p-2.5">{formatCurrency(item.interestAmount, currency)}</td>
                  <td className="p-2.5">{formatCurrency(item.serviceFeeAmount, currency)}</td>
                  <td className="p-2.5 font-semibold">{formatCurrency(item.amount, currency)}</td>
                  <td className="p-2.5">
                    <span className="font-semibold">{formatCurrency(item.paidAmount, currency)}</span>
                    {item.paidAmount > 0 && (
                      <span className="mt-0.5 block text-[11px] text-[var(--habino-ink-muted)]">
                        اصل: {formatCurrency(item.paidPrincipalAmount || 0, currency)} · بهره: {formatCurrency(item.paidInterestAmount || 0, currency)} · خدمات: {formatCurrency(item.paidServiceFeeAmount || 0, currency)}
                      </span>
                    )}
                  </td>
                  <td className="p-2.5">{formatCurrency(item.penaltyAmount || 0, currency)}</td>
                  <td className="p-2.5 font-semibold">{formatCurrency(Math.max(0, item.amount - item.paidAmount), currency)}</td>
                  <td className="p-2.5">{formatCurrency(closingPrincipal, currency)}</td>
                  <td className="p-2.5">
                    {item.status === 'paid'
                      ? `تسویه ${item.paidDate || ''}`
                      : item.status === 'overdue'
                        ? 'معوق'
                        : 'در انتظار'}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] font-bold">
                <td className="p-2.5" colSpan={3}>جمع کل</td>
                <td className="p-2.5">{formatCurrency(sumPrincipal, currency)}</td>
                <td className="p-2.5">{formatCurrency(sumInterest, currency)}</td>
                <td className="p-2.5">{formatCurrency(sumService, currency)}</td>
                <td className="p-2.5">{formatCurrency(sumAmount, currency)}</td>
                <td className="p-2.5">{formatCurrency(sumPaid, currency)}</td>
                <td className="p-2.5">{formatCurrency(sumPenalty, currency)}</td>
                <td className="p-2.5">{formatCurrency(sumRemaining, currency)}</td>
                <td className="p-2.5" colSpan={2}></td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {canManage && (
        <div className="no-print flex flex-wrap gap-2">
          {sortedInstallments
            .filter(item => item.amount > item.paidAmount)
            .map(item => (
              <button
                key={item.id}
                type="button"
                onClick={() => onReceive(item)}
                className="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                دریافت قسط {item.installmentNumber}
              </button>
            ))}
        </div>
      )}
    </section>
  );
};
