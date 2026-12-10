import React, { useMemo, useState } from 'react';
import { CalendarDays, CheckCircle2, Clock3, Plus, Search, X } from 'lucide-react';
import { useAccounting } from '../lib/store';
import { formatCurrency } from '../lib/currencyUtils';
import { getCurrentJalaliDate } from '../lib/dateUtils';
import { CalendarJalaliDateInput } from './CalendarJalaliDateInput';
import { Invoice, Installment } from '../types';
import { ModalPortal } from './common/ModalPortal';
import { normalizeLocalizedNumericInput } from '../lib/currencyUtils';
import { calculateInstallmentPlanAmounts } from '../lib/installmentCalculations';
import { BankLogo } from './common/BankLogo';

export const Installments: React.FC = () => {
  const {
    installments,
    invoices,
    settings,
    bankAccounts,
    currentUser,
    hasPermission,
    createInstallmentPlan,
    recordInstallmentPayment
  } = useAccounting();
  const canManageInstallments = hasPermission('accounting:manage_installments');
  const [searchQuery, setSearchQuery] = useState('');
  const [showPlanModal, setShowPlanModal] = useState(false);
  const [pendingPlanConfirm, setPendingPlanConfirm] = useState(false);
  const [selectedInvoiceId, setSelectedInvoiceId] = useState('');
  const [totalInstallments, setTotalInstallments] = useState('3');
  const [monthlyCommissionRate, setMonthlyCommissionRate] = useState('0');
  const [headInterest, setHeadInterest] = useState(false);
  const [operationCost, setOperationCost] = useState('0');
  const [firstDueDate, setFirstDueDate] = useState(getCurrentJalaliDate());
  const [isSavingPlan, setIsSavingPlan] = useState(false);
  const [planError, setPlanError] = useState('');
  const [notice, setNotice] = useState('');
  const [paymentInstallment, setPaymentInstallment] = useState<Installment | null>(null);
  const [paymentAmount, setPaymentAmount] = useState('');
  const [paymentDate, setPaymentDate] = useState(getCurrentJalaliDate());
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'bank'>('cash');
  const [bankAccountId, setBankAccountId] = useState('');
  const [paymentError, setPaymentError] = useState('');
  const [isSavingPayment, setIsSavingPayment] = useState(false);

  const invoiceById = useMemo(() => new Map(invoices.map(invoice => [invoice.id, invoice])), [invoices]);
  const eligibleInvoices = useMemo(() => invoices.filter(invoice =>
    ['sale', 'service'].includes(invoice.type) &&
    !['draft', 'cancelled'].includes(invoice.status) &&
    !invoice.is_deleted &&
    Number(invoice.remainingAmount) > 0 &&
    !invoice.metadata?.installmentPlan &&
    !installments.some(installment => installment.invoiceId === invoice.id)
  ), [invoices, installments]);
  const selectedInvoice = eligibleInvoices.find(invoice => invoice.id === selectedInvoiceId);
  const parsedInstallmentCount = Number(normalizeLocalizedNumericInput(totalInstallments));
  const parsedMonthlyCommissionRate = Number(normalizeLocalizedNumericInput(monthlyCommissionRate));
  const parsedOperationCost = Number(normalizeLocalizedNumericInput(operationCost));
  const planAmounts = selectedInvoice && Number.isInteger(parsedInstallmentCount) &&
    parsedInstallmentCount > 0 && Number.isFinite(parsedMonthlyCommissionRate) &&
    Number.isFinite(parsedOperationCost)
    ? calculateInstallmentPlanAmounts(Number(selectedInvoice.remainingAmount), {
        monthlyCommissionRate: parsedMonthlyCommissionRate,
        installmentCount: parsedInstallmentCount,
        headInterest,
        operationCost: parsedOperationCost
      })
    : null;
  const filteredInstallments = installments.filter(installment => {
    const invoice = invoiceById.get(installment.invoiceId);
    const query = searchQuery.trim().toLowerCase();
    return !query || [
      installment.clientName,
      installment.dueDate,
      invoice?.invoiceNumber,
      String(installment.installmentNumber),
      String(installment.totalInstallments),
      String(installment.amount)
    ].some(value => String(value || '').toLowerCase().includes(query));
  });

  const openPlanModal = () => {
    setSelectedInvoiceId('');
    setTotalInstallments('3');
    setMonthlyCommissionRate('0');
    setHeadInterest(false);
    setOperationCost('0');
    setFirstDueDate(getCurrentJalaliDate());
    setPlanError('');
    setPendingPlanConfirm(false);
    setShowPlanModal(true);
  };

  const handleCreatePlan = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedInvoice) {
      setPlanError('یک فاکتور قطعی فروش یا خدمات دارای مانده را انتخاب کنید.');
      return;
    }
    const installmentCount = Number(normalizeLocalizedNumericInput(totalInstallments));
    const commissionRate = Number(normalizeLocalizedNumericInput(monthlyCommissionRate));
    const operationFee = Number(normalizeLocalizedNumericInput(operationCost));
    if (!Number.isInteger(installmentCount) || installmentCount < 1 || installmentCount > 60 ||
      !Number.isFinite(commissionRate) || commissionRate < 0 ||
      !Number.isFinite(operationFee) || operationFee < 0) {
      setPlanError('تعداد اقساط، درصد کارمزد و هزینه عملیات را به‌صورت عدد معتبر وارد کنید.');
      return;
    }
    const amounts = calculateInstallmentPlanAmounts(Number(selectedInvoice.remainingAmount), {
      monthlyCommissionRate: commissionRate,
      installmentCount,
      headInterest,
      operationCost: operationFee
    });

    if (!pendingPlanConfirm) {
      setPlanError('');
      setPendingPlanConfirm(true);
      return;
    }

    setIsSavingPlan(true);
    setPlanError('');
    try {
      await createInstallmentPlan({
        invoiceId: selectedInvoice.id,
        totalInstallments: installmentCount,
        firstDueDate,
        totalInterest: amounts.commission,
        totalServiceFee: amounts.operationCost,
        approvedBy: currentUser?.id || currentUser?.email || ''
      });
      setPendingPlanConfirm(false);
      setShowPlanModal(false);
      setNotice(`برنامه ${installmentCount} قسطی برای فاکتور ${selectedInvoice.invoiceNumber} ثبت و تأیید شد.`);
    } catch (error) {
      setPlanError(error instanceof Error ? error.message : String(error));
    } finally {
      setIsSavingPlan(false);
    }
  };

  const openPaymentModal = (installment: Installment) => {
    setPaymentInstallment(installment);
    setPaymentAmount(String(Math.max(0, installment.amount - installment.paidAmount)));
    setPaymentDate(getCurrentJalaliDate());
    setPaymentMethod('cash');
    setBankAccountId('');
    setPaymentError('');
  };

  const handleRecordPayment = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!paymentInstallment) return;
    const amount = Number(normalizeLocalizedNumericInput(paymentAmount));
    if (!Number.isFinite(amount) || amount <= 0 ||
      amount > paymentInstallment.amount - paymentInstallment.paidAmount) {
      setPaymentError('مبلغ دریافتی را به‌صورت عدد معتبر و حداکثر تا مانده قسط وارد کنید.');
      return;
    }
    setIsSavingPayment(true);
    setPaymentError('');
    try {
      await recordInstallmentPayment({
        installmentId: paymentInstallment.id,
        amount,
        paymentMethod,
        bankAccountId: paymentMethod === 'bank' ? bankAccountId : undefined,
        date: paymentDate,
        idempotencyKey: crypto.randomUUID()
      });
      setPaymentInstallment(null);
      setNotice(`دریافت قسط ${paymentInstallment.installmentNumber} در دفتر کل ثبت شد.`);
    } catch (error) {
      setPaymentError(error instanceof Error ? error.message : String(error));
    } finally {
      setIsSavingPayment(false);
    }
  };

  return (
    <div className="space-y-6" id="installments-module">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-800">مدیریت اقساط و تعهدات تقسیط‌شده</h2>
          <p className="text-sm text-slate-500">برنامه اقساط فقط برای فاکتور قطعی فروش یا خدمات ثبت می‌شود و هر وصول در دفتر کل درج خواهد شد.</p>
        </div>
        {canManageInstallments && (
          <button
            type="button"
            onClick={openPlanModal}
            disabled={eligibleInvoices.length === 0}
            className="flex items-center gap-2 px-4 py-2.5 bg-[#76539b] hover:bg-[#60417f] disabled:bg-slate-300 text-white rounded-xl text-sm font-medium shadow-xs"
          >
            <Plus className="w-4 h-4" />
            ایجاد برنامه تقسیط
          </button>
        )}
      </div>

      {notice && (
        <div role="status" className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice('')} aria-label="بستن پیام"><X className="h-4 w-4" /></button>
        </div>
      )}
      {canManageInstallments && eligibleInvoices.length === 0 && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          فاکتور قطعی فروش یا خدماتِ دارای مانده و بدون برنامه اقساط برای تقسیط موجود نیست.
        </p>
      )}

      <div className="relative w-full sm:max-w-sm">
        <input
          type="text"
          value={searchQuery}
          onChange={event => setSearchQuery(event.target.value)}
          placeholder="جستجو بر اساس فاکتور، طرف‌حساب یا سررسید..."
          aria-label="جستجو در اقساط"
          className="w-full pl-9 pr-9 py-2 bg-white border border-[#bde5de] rounded-xl text-xs focus:outline-hidden focus:ring-1 focus:ring-[#76539b]"
        />
        <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-2.5" />
        {searchQuery && (
          <button type="button" onClick={() => setSearchQuery('')} className="absolute left-2.5 top-2 p-0.5 text-slate-400 hover:text-slate-600" aria-label="پاک‌کردن جستجو">
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto shadow-xs">
        <table className="w-full min-w-[880px] text-right border-collapse text-sm">
          <thead>
            <tr className="bg-slate-50 text-slate-600 text-xs font-semibold border-b border-slate-200">
              <th className="p-4">قسط / فاکتور</th>
              <th className="p-4">طرف‌حساب</th>
              <th className="p-4">سررسید</th>
              <th className="p-4">مبلغ قسط</th>
              <th className="p-4">وصول‌شده</th>
              <th className="p-4">وضعیت</th>
              <th className="p-4 text-center">عملیات</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filteredInstallments.length === 0 ? (
              <tr><td colSpan={7} className="p-8 text-center text-slate-400">برنامه یا قسطی برای نمایش وجود ندارد.</td></tr>
            ) : filteredInstallments.map(installment => {
              const remaining = Math.max(0, installment.amount - installment.paidAmount);
              const invoice = invoiceById.get(installment.invoiceId);
              return (
                <tr key={installment.id} className="hover:bg-slate-50/70 transition-colors">
                  <td className="p-4 font-medium text-slate-700">
                    قسط {installment.installmentNumber} از {installment.totalInstallments}
                    <span className="block text-xs text-slate-400">{invoice ? `فاکتور ${invoice.invoiceNumber}` : 'فاکتور مرتبط یافت نشد'}</span>
                  </td>
                  <td className="p-4 font-bold text-slate-800">{installment.clientName}</td>
                  <td className="p-4 text-xs font-mono text-slate-600">{installment.dueDate}</td>
                  <td className="p-4 font-bold text-slate-900">{formatCurrency(installment.amount, settings.currency)}</td>
                  <td className="p-4 text-slate-700">{formatCurrency(installment.paidAmount, settings.currency)}</td>
                  <td className="p-4">
                    <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium ${
                      installment.status === 'paid' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-amber-50 text-amber-700 border border-amber-200'
                    }`}>
                      {installment.status === 'paid' ? <CheckCircle2 className="w-3 h-3" /> : <Clock3 className="w-3 h-3 text-amber-500" />}
                      {installment.status === 'paid' ? `تسویه (${installment.paidDate || ''})` : `مانده ${formatCurrency(remaining, settings.currency)}`}
                    </span>
                  </td>
                  <td className="p-4 text-center">
                    {canManageInstallments && remaining > 0 && (
                      <button type="button" onClick={() => openPaymentModal(installment)} className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-semibold">
                        ثبت دریافت
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {showPlanModal && (
        <Modal title="تأیید و ایجاد برنامه اقساط" onClose={() => setShowPlanModal(false)}>
          <form onSubmit={handleCreatePlan} data-enter-nav="true" className="space-y-4 text-sm">
            <label className="block">
              <span className="block mb-1 font-semibold text-slate-700">فاکتور قطعی فروش یا خدمات *</span>
              <select required value={selectedInvoiceId} onChange={event => {
                setSelectedInvoiceId(event.target.value);
                setPendingPlanConfirm(false);
              }} className="w-full rounded-xl border border-slate-200 bg-white p-2.5">
                <option value="">انتخاب فاکتور دارای مانده</option>
                {eligibleInvoices.map(invoice => (
                  <option key={invoice.id} value={invoice.id}>
                    {invoice.invoiceNumber} — {invoice.clientName || 'طرف‌حساب'} — مانده: {formatCurrency(invoice.remainingAmount, settings.currency)}
                  </option>
                ))}
              </select>
            </label>
            {selectedInvoice && <InvoicePlanSummary invoice={selectedInvoice} settings={settings} />}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label>
                <span className="block mb-1 font-semibold text-slate-700">تعداد اقساط (۱ تا ۶۰) *</span>
                <input type="text" inputMode="numeric" required value={totalInstallments} onChange={event => {
                  setTotalInstallments(event.target.value);
                  setPendingPlanConfirm(false);
                }} className="w-full rounded-xl border border-slate-200 p-2.5" />
              </label>
              <label>
                <span className="block mb-1 font-semibold text-slate-700">اولین سررسید *</span>
                <CalendarJalaliDateInput required value={firstDueDate} onChange={value => {
                  setFirstDueDate(value);
                  setPendingPlanConfirm(false);
                }} />
              </label>
              <label>
                <span className="block mb-1 font-semibold text-slate-700">درصد کارمزد ماهیانه</span>
                <input type="text" inputMode="decimal" value={monthlyCommissionRate} onChange={event => {
                  setMonthlyCommissionRate(event.target.value);
                  setPendingPlanConfirm(false);
                }} className="w-full rounded-xl border border-slate-200 p-2.5" />
              </label>
              <label>
                <span className="block mb-1 font-semibold text-slate-700">هزینه عملیات (اختیاری)</span>
                <input type="text" inputMode="numeric" value={operationCost} onChange={event => {
                  setOperationCost(event.target.value);
                  setPendingPlanConfirm(false);
                }} className="w-full rounded-xl border border-slate-200 p-2.5" />
              </label>
            </div>
            <label className="flex items-start gap-2 rounded-xl border border-slate-200 p-3 text-xs leading-6 text-slate-700">
              <input type="checkbox" checked={headInterest} onChange={event => {
                setHeadInterest(event.target.checked);
                setPendingPlanConfirm(false);
              }} className="mt-1" />
              <span>محاسبه بر اساس بهره رأس (نصف تعداد ماه + ۱)</span>
            </label>
            <p className="rounded-lg bg-amber-50 p-3 text-xs leading-6 text-amber-800">
              ثبت این فرم به‌منزله تأیید مدیر مجاز است.
            </p>
            {planAmounts && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900 space-y-1">
                <p className="font-bold">{pendingPlanConfirm ? 'خلاصه تأیید نهایی' : 'برآورد برنامه'} تقسیط فاکتور {selectedInvoice?.invoiceNumber}:</p>
                <p>اصل بدهی: {formatCurrency(selectedInvoice?.remainingAmount, settings.currency)} | کارمزد: {formatCurrency(planAmounts.commission, settings.currency)} | هزینه عملیات: {formatCurrency(planAmounts.operationCost, settings.currency)}</p>
                <p>مبلغ هر قسط: {formatCurrency(planAmounts.totalPayable / parsedInstallmentCount, settings.currency)}؛ خرده‌مبلغ احتمالی در قسط آخر سرشکن می‌شود.</p>
                <p className="font-bold">جمع کل قابل تقسیط: {formatCurrency(planAmounts.totalPayable, settings.currency)}</p>
              </div>
            )}
            {planError && <p role="alert" className="text-sm text-rose-700">{planError}</p>}
            <ModalActions
              onCancel={() => {
                if (pendingPlanConfirm) setPendingPlanConfirm(false);
                else setShowPlanModal(false);
              }}
              submitting={isSavingPlan}
              submitText={pendingPlanConfirm ? 'تأیید نهایی و ثبت در دفتر کل' : 'بررسی و ادامه'}
            />
          </form>
        </Modal>
      )}

      {paymentInstallment && (
        <Modal title={`ثبت دریافت قسط ${paymentInstallment.installmentNumber}`} onClose={() => setPaymentInstallment(null)}>
          <form onSubmit={handleRecordPayment} data-enter-nav="true" className="space-y-4 text-sm">
            <div className="rounded-xl bg-slate-50 p-3 text-slate-700">
              مانده قسط: <strong>{formatCurrency(paymentInstallment.amount - paymentInstallment.paidAmount, settings.currency)}</strong>
            </div>
            <label className="block">
              <span className="block mb-1 font-semibold text-slate-700">مبلغ دریافتی *</span>
              <input type="text" inputMode="decimal" required value={paymentAmount} onChange={event => setPaymentAmount(event.target.value)} className="w-full rounded-xl border border-slate-200 p-2.5" />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label>
                <span className="block mb-1 font-semibold text-slate-700">روش دریافت *</span>
                <select value={paymentMethod} onChange={event => setPaymentMethod(event.target.value as 'cash' | 'bank')} className="w-full rounded-xl border border-slate-200 bg-white p-2.5">
                  <option value="cash">صندوق</option>
                  <option value="bank">بانک</option>
                </select>
              </label>
              <label>
                <span className="block mb-1 font-semibold text-slate-700">تاریخ دریافت *</span>
                <CalendarJalaliDateInput required value={paymentDate} onChange={setPaymentDate} />
              </label>
            </div>
            {paymentMethod === 'bank' && (
              <label className="block">
                <span className="block mb-1 font-semibold text-slate-700">حساب بانکی *</span>
                <select required value={bankAccountId} onChange={event => setBankAccountId(event.target.value)} className="w-full rounded-xl border border-slate-200 bg-white p-2.5">
                  <option value="">انتخاب حساب</option>
                  {bankAccounts.filter(account => account.accountType !== 'cash').map(account => (
                    <option key={account.id} value={account.id}>{account.bankName} — {account.accountNumber}</option>
                  ))}
                </select>
                {bankAccounts.filter(account => account.id === bankAccountId && account.accountType !== 'cash').map(account => (
                  <span key={account.id} className="mt-1 flex items-center gap-2 text-xs text-slate-500">
                    <BankLogo bankName={account.bankName} />
                    <span>{account.bankName} — {account.accountNumber || 'بدون شماره'}</span>
                  </span>
                ))}
              </label>
            )}
            {paymentError && <p role="alert" className="text-sm text-rose-700">{paymentError}</p>}
            <p className="rounded-lg bg-[#f1eafa] p-3 text-xs text-[#60417f]">وصول جزئی پشتیبانی می‌شود؛ سند دریافت و شناسایی متناسب بهره/کارمزد به‌صورت دوبل در دفتر کل ثبت خواهد شد.</p>
            <ModalActions onCancel={() => setPaymentInstallment(null)} submitting={isSavingPayment} submitText="ثبت دریافت و سند حسابداری" />
          </form>
        </Modal>
      )}
    </div>
  );
};

const InvoicePlanSummary: React.FC<{ invoice: Invoice; settings: ReturnType<typeof useAccounting>['settings'] }> = ({ invoice, settings }) => (
  <div className="grid grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
    <span>مبلغ اصل بدهی</span><strong>{formatCurrency(invoice.remainingAmount, settings.currency)}</strong>
    <span>فاکتور</span><strong>{invoice.invoiceNumber}</strong>
  </div>
);

const Modal: React.FC<{ title: string; onClose: () => void; children: React.ReactNode }> = ({ title, onClose, children }) => (
  <ModalPortal onClose={onClose}>
    <div className="max-h-[90vh] w-full max-w-2xl space-y-4 overflow-y-auto rounded-3xl bg-white p-4 shadow-2xl sm:p-6">
      <div className="flex items-center justify-between border-b pb-3">
        <h3 className="text-lg font-bold text-slate-900">{title}</h3>
        <CalendarDays className="h-5 w-5 text-[#76539b]" />
        <button type="button" onClick={onClose} aria-label="بستن" className="text-slate-400 hover:text-slate-700"><X className="h-4 w-4" /></button>
      </div>
      {children}
    </div>
  </ModalPortal>
);

const ModalActions: React.FC<{ onCancel: () => void; submitting: boolean; submitText: string }> = ({ onCancel, submitting, submitText }) => (
  <div className="flex justify-end gap-2 border-t pt-4">
    <button type="button" disabled={submitting} onClick={onCancel} className="rounded-xl px-4 py-2 text-slate-500 hover:bg-slate-100">انصراف</button>
    <button type="submit" disabled={submitting} className="rounded-xl bg-[#76539b] px-5 py-2 font-semibold text-white hover:bg-[#60417f] disabled:opacity-60">
      {submitting ? 'در حال ثبت...' : submitText}
    </button>
  </div>
);
