import React, { useMemo, useState } from 'react';
import { Printer } from 'lucide-react';
import { CurrencyType, LoanContract, Client, BankAccount } from '../../types';
import { formatCurrency } from '../../lib/currencyUtils';
import { printElementInPortal } from '../../lib/printPortal';
import { downloadCsvWithBom } from './InstallmentPrintUtils';
import { LoanContractFormView } from './LoanContractFormView';

interface Props {
  contract: LoanContract;
  currency: CurrencyType;
  settingsName: string;
  client?: Client;
  bankAccount?: BankAccount;
  settings?: Record<string, any>;
  canManage: boolean;
  readOnlySupport: boolean;
  currentUserLabel?: string;
  onUpdateContractForm: (contract: LoanContract) => Promise<LoanContract>;
  onReceive: (contract: LoanContract, installmentId: string) => void;
  onDelete: (contract: LoanContract) => void;
  onClose: () => void;
}

const roundMoney = (val: number) => Math.round((val + Number.EPSILON) * 100) / 100;

export const LoanDossierView: React.FC<Props> = ({
  contract,
  currency,
  settingsName,
  client,
  bankAccount,
  settings,
  canManage,
  readOnlySupport,
  currentUserLabel,
  onUpdateContractForm,
  onReceive,
  onDelete,
  onClose
}) => {
  const [activeTab, setActiveTab] = useState<'schedule' | 'contract'>('schedule');

  const totals = useMemo(() => {
    const sorted = [...contract.installments].sort((a, b) => a.installmentNumber - b.installmentNumber);
    const totalPrincipal = roundMoney(sorted.reduce((sum, item) => sum + (Number(item.principalAmount) || 0), 0));
    const totalContractualInterest = roundMoney(sorted.reduce((sum, item) => sum + (Number(item.contractualInterestAmount) || 0), 0));
    const totalPaymentAmount = roundMoney(sorted.reduce((sum, item) => sum + (Number(item.paymentAmount) || 0), 0));
    const totalEffectiveInterest = roundMoney(sorted.reduce((sum, item) => sum + (Number(item.effectiveInterestAmount) || 0), 0));
    const totalPenalty = roundMoney(sorted.reduce((sum, item) => sum + (Number(item.penaltyAmount) || 0), 0));
    const totalPaid = roundMoney(sorted.reduce((sum, item) => sum + (Number(item.paidAmount) || 0), 0));
    const remainingPrincipal = roundMoney(
      sorted.filter(item => item.status !== 'paid').reduce((sum, item) => sum + (Number(item.principalAmount) || 0), 0)
    );
    // هم‌خوان با اوراکل loans_vs_gl: ارزش دفتری اولیه منهای کاهش ارزش دفتری اقساط پرداخت‌شده
    const paidCarryingReduction = sorted
      .filter(item => item.status === 'paid')
      .reduce((sum, item) => sum + Math.max(0, (Number(item.openingCarryingAmount) || 0) - (Number(item.closingCarryingAmount) || 0)), 0);
    const remainingCarrying = contract.status === 'settled'
      ? 0
      : Math.max(0, roundMoney((Number(contract.initialCarryingAmount) || 0) - paidCarryingReduction));
    const nextUnpaid = sorted.find(item => item.status !== 'paid');
    return {
      sorted,
      totalPrincipal,
      totalContractualInterest,
      totalPaymentAmount,
      totalEffectiveInterest,
      totalPenalty,
      totalPaid,
      remainingPrincipal,
      remainingCarrying,
      nextUnpaid
    };
  }, [contract]);

  const handleCsv = () => {
    downloadCsvWithBom(
      `loan-${contract.id}.csv`,
      [
        'شماره',
        'سررسید',
        'مانده اصل ابتدا',
        'اصل قسط',
        'سود قراردادی',
        'مبلغ قسط',
        'مانده دفتری ابتدا',
        'بهره مؤثر',
        'مانده دفتری پایان',
        'جریمه',
        'پرداخت‌شده',
        'وضعیت',
        'تاریخ پرداخت'
      ],
      totals.sorted.map(item => [
        item.installmentNumber,
        item.dueDate,
        item.openingPrincipal,
        item.principalAmount,
        item.contractualInterestAmount,
        item.paymentAmount,
        item.openingCarryingAmount,
        item.effectiveInterestAmount,
        item.closingCarryingAmount,
        item.penaltyAmount || 0,
        item.paidAmount,
        item.status === 'paid' ? 'تسویه‌شده' : item.status === 'overdue' ? 'معوق' : 'در انتظار',
        item.paidDate || ''
      ])
    );
  };

  return (
    <section className="space-y-4" aria-label="پرونده قرارداد وام">
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg border border-[var(--habino-border)] bg-[var(--habino-surface)] px-3 py-2 text-sm font-semibold text-[var(--habino-ink)] hover:bg-[var(--habino-surface-secondary)]"
        >
          بازگشت به فهرست وام‌ها
        </button>
        <div className="flex flex-wrap gap-2">
          {canManage && !readOnlySupport && (
            <button
              type="button"
              onClick={() => onDelete(contract)}
              className="rounded-lg border border-rose-300 px-3 py-2 text-sm font-bold text-rose-700 hover:bg-rose-50"
            >
              حذف اتمیک قرارداد وام
            </button>
          )}
          <button
            type="button"
            onClick={handleCsv}
            className="rounded-lg border border-[var(--habino-border)] bg-[var(--habino-surface)] px-3 py-2 text-sm font-semibold text-[var(--habino-ink)] hover:bg-[var(--habino-surface-secondary)]"
          >
            دانلود CSV
          </button>
          <button
            type="button"
            onClick={() => printElementInPortal('loan-dossier-print', ['habino-loan-print'])}
            className="inline-flex items-center gap-2 rounded-lg bg-[var(--habino-accent)] px-3 py-2 text-sm font-semibold text-[var(--habino-accent-contrast)]"
          >
            <Printer className="h-4 w-4" /> چاپ پرونده
          </button>
        </div>
      </div>

      <div className="no-print flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setActiveTab('schedule')}
          className={`rounded-xl px-4 py-2 text-xs font-bold ${
            activeTab === 'schedule'
              ? 'bg-[var(--habino-accent)] text-[var(--habino-accent-contrast)]'
              : 'border border-[var(--habino-border)] bg-[var(--habino-surface)] text-[var(--habino-ink)]'
          }`}
        >
          ریز اقساط و محاسبات
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('contract')}
          className={`rounded-xl px-4 py-2 text-xs font-bold ${
            activeTab === 'contract'
              ? 'bg-[var(--habino-accent)] text-[var(--habino-accent-contrast)]'
              : 'border border-[var(--habino-border)] bg-[var(--habino-surface)] text-[var(--habino-ink)]'
          }`}
        >
          فرم رسمی قرارداد
        </button>
      </div>

      {activeTab === 'schedule' ? (
        <div
          id="loan-dossier-print"
          className="space-y-4 rounded-2xl border border-[var(--habino-border)] bg-[var(--habino-surface)] p-5 text-[var(--habino-ink)]"
        >
          <header className="border-b border-[var(--habino-border)] pb-3 text-center">
            <h3 className="text-lg font-bold">{settingsName || 'هابینو'} — پرونده قرارداد وام</h3>
            <p className="text-sm text-[var(--habino-ink-muted)]">
              {contract.direction === 'received' ? 'وام دریافتی' : 'وام پرداختی'} · {contract.clientName} · مرجع: {contract.approvalReference}
            </p>
          </header>

          <div className="grid grid-cols-2 gap-3 rounded-xl border border-[var(--habino-border)] bg-[var(--habino-canvas)] p-3.5 text-sm sm:grid-cols-4">
            <p>اصل قرارداد: <strong>{formatCurrency(contract.principalAmount, currency)}</strong></p>
            <p>هزینه مستقیم: <strong>{formatCurrency(contract.directTransactionCosts, currency)}</strong></p>
            <p>ارزش دفتری اولیه: <strong>{formatCurrency(contract.initialCarryingAmount, currency)}</strong></p>
            <p>نرخ قراردادی سالانه: <strong>{contract.annualContractRatePercent}%</strong> ({(contract.annualContractRatePercent / 12).toFixed(2)}% ماهانه)</p>
            <p>نرخ مؤثر ماهانه: <strong>{(contract.effectiveMonthlyRate * 100).toFixed(4)}%</strong></p>
            <p>نرخ مؤثر سالانه: <strong>{(((1 + contract.effectiveMonthlyRate) ** 12 - 1) * 100).toFixed(4)}%</strong></p>
            <p>مانده اصل فعلی: <strong>{formatCurrency(totals.remainingPrincipal, currency)}</strong></p>
            <p>مانده ارزش دفتری: <strong>{formatCurrency(totals.remainingCarrying, currency)}</strong></p>
            <p>جمع سود قراردادی: <strong>{formatCurrency(totals.totalContractualInterest, currency)}</strong></p>
            <p>جمع بهره مؤثر دفتری: <strong>{formatCurrency(totals.totalEffectiveInterest, currency)}</strong></p>
            <p>جمع اقساط پرداختی: <strong>{formatCurrency(totals.totalPaymentAmount, currency)}</strong></p>
            <p>تصویب‌کننده: <strong>{contract.approvedBy || '—'}</strong></p>
          </div>

          <p className="rounded-lg border border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] p-3 text-xs leading-6 text-[var(--habino-ink-muted)]">
            سود قراردادی کاهشی مبنای اقساط برنامه است؛ سود مؤثر دفتری بر مبنای ارزش فعلی و هزینه مستقیم معامله محاسبه می‌شود. این جدول به‌تنهایی ادعای انطباق کامل IFRS 9 نیست.
          </p>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[1320px] border-collapse text-right text-xs">
              <thead>
                <tr className="border-b border-[var(--habino-border)] bg-[var(--habino-surface-secondary)]">
                  <th className="p-2.5">شماره</th>
                  <th className="p-2.5">سررسید</th>
                  <th className="p-2.5">مانده اصل ابتدا</th>
                  <th className="p-2.5">اصل قسط</th>
                  <th className="p-2.5">سود قراردادی</th>
                  <th className="p-2.5">مبلغ قسط</th>
                  <th className="p-2.5">مانده دفتری ابتدا</th>
                  <th className="p-2.5">بهره مؤثر</th>
                  <th className="p-2.5">مانده دفتری پایان</th>
                  <th className="p-2.5">جریمه</th>
                  <th className="p-2.5">پرداخت‌شده</th>
                  <th className="p-2.5">وضعیت / تاریخ</th>
                  <th className="no-print p-2.5">اقدام</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--habino-border)]">
                {totals.sorted.map(item => {
                  const isNextPayable = canManage && !readOnlySupport && totals.nextUnpaid?.id === item.id;
                  return (
                    <tr key={item.id}>
                      <td className="p-2.5 font-semibold">{item.installmentNumber}</td>
                      <td className="p-2.5 font-mono">{item.dueDate}</td>
                      <td className="p-2.5">{formatCurrency(item.openingPrincipal, currency)}</td>
                      <td className="p-2.5">{formatCurrency(item.principalAmount, currency)}</td>
                      <td className="p-2.5">{formatCurrency(item.contractualInterestAmount, currency)}</td>
                      <td className="p-2.5 font-semibold">{formatCurrency(item.paymentAmount, currency)}</td>
                      <td className="p-2.5">{formatCurrency(item.openingCarryingAmount, currency)}</td>
                      <td className="p-2.5">{formatCurrency(item.effectiveInterestAmount, currency)}</td>
                      <td className="p-2.5">{formatCurrency(item.closingCarryingAmount, currency)}</td>
                      <td className="p-2.5">{formatCurrency(item.penaltyAmount || 0, currency)}</td>
                      <td className="p-2.5">{formatCurrency(item.paidAmount, currency)}</td>
                      <td className="p-2.5">
                        {item.status === 'paid'
                          ? `تسویه ${item.paidDate || ''}`
                          : item.status === 'overdue'
                            ? 'معوق'
                            : 'در انتظار'}
                      </td>
                      <td className="no-print p-2.5">
                        {isNextPayable ? (
                          <button
                            type="button"
                            onClick={() => onReceive(contract, item.id)}
                            className="rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-700 whitespace-nowrap"
                          >
                            پرداخت قسط
                          </button>
                        ) : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] font-bold">
                  <td className="p-2.5" colSpan={3}>جمع کل</td>
                  <td className="p-2.5">{formatCurrency(totals.totalPrincipal, currency)}</td>
                  <td className="p-2.5">{formatCurrency(totals.totalContractualInterest, currency)}</td>
                  <td className="p-2.5">{formatCurrency(totals.totalPaymentAmount, currency)}</td>
                  <td className="p-2.5">—</td>
                  <td className="p-2.5">{formatCurrency(totals.totalEffectiveInterest, currency)}</td>
                  <td className="p-2.5">—</td>
                  <td className="p-2.5">{formatCurrency(totals.totalPenalty, currency)}</td>
                  <td className="p-2.5">{formatCurrency(totals.totalPaid, currency)}</td>
                  <td className="p-2.5" colSpan={2}></td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      ) : (
        <LoanContractFormView
          contract={contract}
          client={client}
          bankAccount={bankAccount}
          settings={settings}
          currency={currency}
          canManage={canManage}
          readOnlySupport={readOnlySupport}
          currentUserLabel={currentUserLabel}
          onSave={onUpdateContractForm}
        />
      )}
    </section>
  );
};
