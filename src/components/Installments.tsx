import React, { useMemo, useState } from 'react';
import { CalendarDays, CheckCircle2, Clock3, Plus, Printer, Search, X } from 'lucide-react';
import { useAccounting } from '../lib/store';
import { formatCurrency } from '../lib/currencyUtils';
import { getCurrentJalaliDate } from '../lib/dateUtils';
import { CalendarJalaliDateInput } from './CalendarJalaliDateInput';
import { Invoice, Installment, LoanContract, LoanInstallment } from '../types';
import type { CreateLoanContractInput } from '../lib/atomicTransactionWrapper';
import { ModalPortal } from './common/ModalPortal';
import { normalizeLocalizedNumericInput } from '../lib/currencyUtils';
import { calculateInstallmentPlanAmounts } from '../lib/installmentCalculations';
import { BankLogo } from './common/BankLogo';
import { printElementInPortal } from '../lib/printPortal';
import { FieldHelpTooltip } from './common/FieldHelpTooltip';
import { InstallmentDossierView } from './installments/InstallmentDossierView';
import { LoanDossierView } from './installments/LoanDossierView';
import { ConfirmDialog } from './common/ConfirmDialog';
import { numberToPersianWords } from '../lib/persianWords';
import { calculateLoanSchedule } from '../lib/loanScheduleEngine';

export const Installments: React.FC = () => {
  const {
    installments,
    loanContracts,
    invoices,
    clients,
    settings,
    bankAccounts,
    currentUser,
    hasPermission,
    createInstallmentPlan,
    recordInstallmentPayment,
    createLoanContract,
    deleteLoanContract,
    recordLoanInstallmentPayment,
    impersonationSession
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
  const [selectedContractInvoiceId, setSelectedContractInvoiceId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'sales' | 'loans'>('sales');
  const [showLoanModal, setShowLoanModal] = useState(false);
  const [loanDirection, setLoanDirection] = useState<'received' | 'granted'>('received');
  const [loanClientId, setLoanClientId] = useState('');
  const [loanBankAccountId, setLoanBankAccountId] = useState('');
  const [loanPrincipal, setLoanPrincipal] = useState('');
  const [loanAnnualRate, setLoanAnnualRate] = useState('0');
  const [loanInstallmentCount, setLoanInstallmentCount] = useState('12');
  const [loanDirectCosts, setLoanDirectCosts] = useState('0');
  const [loanContractDate, setLoanContractDate] = useState(getCurrentJalaliDate());
  const [loanFirstDueDate, setLoanFirstDueDate] = useState(getCurrentJalaliDate());
  const [loanApprovalReference, setLoanApprovalReference] = useState('');
  const [pendingLoanConfirm, setPendingLoanConfirm] = useState(false);
  const [loanFormError, setLoanFormError] = useState('');
  const [isSavingLoan, setIsSavingLoan] = useState(false);
  const [loanPayment, setLoanPayment] = useState<{ contract: LoanContract; installment: LoanInstallment } | null>(null);
  const [loanPaymentDate, setLoanPaymentDate] = useState(getCurrentJalaliDate());
  const [loanPaymentError, setLoanPaymentError] = useState('');
  const [isSavingLoanPayment, setIsSavingLoanPayment] = useState(false);
  const [loanPendingDelete, setLoanPendingDelete] = useState<LoanContract | null>(null);
  const [selectedLoanContractId, setSelectedLoanContractId] = useState<string | null>(null);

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
  const installmentContracts = useMemo(() => {
    const contracts = new Map<string, Installment[]>();
    installments.forEach(installment => {
      const contract = contracts.get(installment.invoiceId) || [];
      contract.push(installment);
      contracts.set(installment.invoiceId, contract);
    });
    const query = searchQuery.trim().toLowerCase();
    return Array.from(contracts, ([invoiceId, contractInstallments]) => {
      const invoice = invoiceById.get(invoiceId);
      const sorted = [...contractInstallments].sort((a, b) => a.installmentNumber - b.installmentNumber);
      const unpaid = sorted.filter(item => item.amount > item.paidAmount);
      const totalAmount = sorted.reduce((sum, item) => sum + item.amount, 0);
      const remainingAmount = sorted.reduce((sum, item) => sum + Math.max(0, item.amount - item.paidAmount), 0);
      const clientName = invoice?.clientName || sorted[0]?.clientName || 'طرف‌حساب';
      const nextDueDate = unpaid.map(item => item.dueDate).sort((a, b) => a.localeCompare(b))[0] || '—';
      const matches = !query || [
        clientName,
        invoice?.invoiceNumber,
        nextDueDate,
        String(totalAmount),
        String(remainingAmount)
      ].some(value => String(value || '').toLowerCase().includes(query));
      return {
        invoiceId,
        invoice,
        installments: sorted,
        clientName,
        totalAmount,
        remainingAmount,
        paidCount: sorted.length - unpaid.length,
        nextDueDate,
        isOverdue: unpaid.some(item => item.status === 'overdue'),
        matches
      };
    }).filter(contract => contract.matches);
  }, [installments, invoiceById, searchQuery]);
  const selectedContract = installmentContracts.find(contract => contract.invoiceId === selectedContractInvoiceId);
  const activeLoanContracts = useMemo(() =>
    loanContracts
      .filter(contract => contract.status !== 'cancelled')
      .filter(contract => !searchQuery.trim() || [
        contract.clientName,
        contract.approvalReference,
        contract.direction === 'received' ? 'دریافتی' : 'پرداختی',
        String(contract.principalAmount)
      ].some(value => String(value || '').toLowerCase().includes(searchQuery.trim().toLowerCase())))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
  [loanContracts, searchQuery]);
  const selectedLoanContract = useMemo(
    () => loanContracts.find(contract => contract.id === selectedLoanContractId) || null,
    [loanContracts, selectedLoanContractId]
  );
  const loanPreviewSchedule = useMemo(() => {
    const principalAmount = Number(normalizeLocalizedNumericInput(loanPrincipal));
    const annualContractRatePercent = Number(normalizeLocalizedNumericInput(loanAnnualRate));
    const installmentCount = Number(normalizeLocalizedNumericInput(loanInstallmentCount));
    const directTransactionCosts = Number(normalizeLocalizedNumericInput(loanDirectCosts));
    if (
      !Number.isFinite(principalAmount) || principalAmount <= 0 ||
      !Number.isFinite(annualContractRatePercent) || annualContractRatePercent < 0 ||
      !Number.isInteger(installmentCount) || installmentCount < 1 || installmentCount > 360 ||
      !Number.isFinite(directTransactionCosts) || directTransactionCosts < 0
    ) {
      return null;
    }
    try {
      return calculateLoanSchedule({
        direction: loanDirection,
        principalAmount,
        annualContractRatePercent,
        installmentCount,
        firstDueDate: loanFirstDueDate,
        directTransactionCosts
      });
    } catch {
      return null;
    }
  }, [loanDirection, loanPrincipal, loanAnnualRate, loanInstallmentCount, loanFirstDueDate, loanDirectCosts]);
  const isLoanFirstDueBeforeContract = Boolean(
    loanContractDate && loanFirstDueDate && loanFirstDueDate.localeCompare(loanContractDate) <= 0
  );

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

  const handleDeleteLoan = async () => {
    if (!loanPendingDelete) return;
    if (impersonationSession?.isActive && impersonationSession.readOnly) {
      setLoanFormError('حذف قرارداد وام در نشست فقط‌خواندنی پشتیبان ممنوع است.');
      setLoanPendingDelete(null);
      return;
    }
    try {
      await deleteLoanContract(loanPendingDelete.id);
      setNotice('قرارداد وام و تمام اقساط/اسناد مرتبط اتمیک حذف شدند.');
    } catch (error) {
      setLoanFormError(error instanceof Error ? error.message : String(error));
    } finally {
      setLoanPendingDelete(null);
    }
  };

  const handleCreateLoan = async (event: React.FormEvent) => {
    event.preventDefault();
    const principalAmount = Number(normalizeLocalizedNumericInput(loanPrincipal));
    const annualContractRatePercent = Number(normalizeLocalizedNumericInput(loanAnnualRate));
    const installmentCount = Number(normalizeLocalizedNumericInput(loanInstallmentCount));
    const directTransactionCosts = Number(normalizeLocalizedNumericInput(loanDirectCosts));
    if (!loanClientId || !loanBankAccountId || !loanApprovalReference.trim() ||
      !Number.isFinite(principalAmount) || principalAmount <= 0 ||
      !Number.isFinite(annualContractRatePercent) || annualContractRatePercent < 0 ||
      !Number.isInteger(installmentCount) || installmentCount < 1 || installmentCount > 360 ||
      !Number.isFinite(directTransactionCosts) || directTransactionCosts < 0) {
      setLoanFormError('طرف‌حساب، بانک، مرجع قرارداد و مبالغ معتبر را وارد کنید؛ تعداد اقساط باید بین ۱ تا ۳۶۰ باشد.');
      return;
    }
    if (!pendingLoanConfirm) {
      setLoanFormError('');
      setPendingLoanConfirm(true);
      return;
    }
    const input: CreateLoanContractInput = {
      direction: loanDirection,
      clientId: loanClientId,
      bankAccountId: loanBankAccountId,
      principalAmount,
      annualContractRatePercent,
      installmentCount,
      directTransactionCosts,
      contractDate: loanContractDate,
      firstDueDate: loanFirstDueDate,
      approvalReference: loanApprovalReference.trim(),
      approvedBy: currentUser?.id || currentUser?.email || ''
    };
    setIsSavingLoan(true);
    setLoanFormError('');
    try {
      await createLoanContract(input);
      setShowLoanModal(false);
      setNotice('قرارداد وام با سند حسابداری دوبل ثبت شد.');
    } catch (error) {
      setLoanFormError(error instanceof Error ? error.message : String(error));
    } finally {
      setIsSavingLoan(false);
    }
  };

  const handleLoanPayment = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!loanPayment) return;
    setIsSavingLoanPayment(true);
    setLoanPaymentError('');
    try {
      await recordLoanInstallmentPayment({
        loanContractId: loanPayment.contract.id,
        installmentId: loanPayment.installment.id,
        paymentDate: loanPaymentDate,
        idempotencyKey: crypto.randomUUID()
      });
      setLoanPayment(null);
      setNotice(`پرداخت قسط ${loanPayment.installment.installmentNumber} و سند دفتر کل ثبت شد.`);
    } catch (error) {
      setLoanPaymentError(error instanceof Error ? error.message : String(error));
    } finally {
      setIsSavingLoanPayment(false);
    }
  };

  return (
    <div className="space-y-6" id="installments-module">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-800">مدیریت اقساط و تعهدات تقسیط‌شده</h2>
          <p className="text-sm text-slate-500">فروش اقساطی و قراردادهای مستقل وام، همراه با ثبت دوبل در دفتر کل.</p>
        </div>
        {canManageInstallments && activeTab === 'sales' && (
          <button
            type="button"
            onClick={openPlanModal}
            disabled={eligibleInvoices.length === 0}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-[#76539b] hover:bg-[#60417f] disabled:bg-slate-300 text-white rounded-lg text-xs font-semibold shadow-xs whitespace-nowrap"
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
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1" role="tablist" aria-label="نوع اقساط">
          <button type="button" role="tab" aria-selected={activeTab === 'sales'} onClick={() => {
            setActiveTab('sales');
            setSelectedContractInvoiceId(null);
          }} className={`rounded-lg px-3 py-2 text-sm font-semibold ${activeTab === 'sales' ? 'bg-[#76539b] text-white' : 'text-slate-600'}`}>
            فروش اقساطی
          </button>
          <button type="button" role="tab" aria-selected={activeTab === 'loans'} onClick={() => {
            setActiveTab('loans');
            setSelectedContractInvoiceId(null);
          }} className={`rounded-lg px-3 py-2 text-sm font-semibold ${activeTab === 'loans' ? 'bg-[#76539b] text-white' : 'text-slate-600'}`}>
            وام و تسهیلات مستقل
          </button>
        </div>
        {canManageInstallments && activeTab === 'loans' && (
          <button type="button" onClick={() => {
            setLoanClientId('');
            setLoanBankAccountId('');
            setLoanPrincipal('');
            setLoanAnnualRate('0');
            setLoanInstallmentCount('12');
            setLoanDirectCosts('0');
            setLoanContractDate(getCurrentJalaliDate());
            setLoanFirstDueDate(getCurrentJalaliDate());
            setLoanApprovalReference('');
            setLoanFormError('');
            setPendingLoanConfirm(false);
            setShowLoanModal(true);
          }} className="inline-flex items-center gap-1.5 rounded-lg bg-[#76539b] px-3.5 py-2 text-xs font-semibold text-white whitespace-nowrap">
            <Plus className="h-3.5 w-3.5" />
            ثبت قرارداد وام
          </button>
        )}
      </div>
      {canManageInstallments && activeTab === 'sales' && eligibleInvoices.length === 0 && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          فاکتور قطعی فروش یا خدماتِ دارای مانده و بدون برنامه اقساط برای تقسیط موجود نیست.
        </p>
      )}

      {activeTab === 'sales' && (selectedContract ? (
        <section className="space-y-4" aria-label="ریز اقساط فاکتور">
          <div className="no-print flex flex-wrap items-center justify-between gap-3">
            <button type="button" onClick={() => setSelectedContractInvoiceId(null)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700">
              بازگشت به فهرست قراردادها
            </button>
            <button
              type="button"
              onClick={() => printElementInPortal('installment-detail-print', ['habino-installment-print'])}
              className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-3 py-2 text-sm font-semibold text-white"
            >
              <Printer className="h-4 w-4" />
              چاپ برنامه و سوابق اقساط
            </button>
          </div>
          <div id="installment-detail-print" className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
            <header className="border-b border-slate-200 pb-3 text-center">
              <h3 className="text-lg font-bold text-slate-900">{settings.name || 'هابینو'} — برنامه و سوابق پرداخت اقساط</h3>
              <p className="mt-1 text-sm text-slate-600">
                خریدار: {selectedContract.clientName} · فاکتور: {selectedContract.invoice?.invoiceNumber || '—'}
              </p>
            </header>
            <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
              <p>مبلغ کل: <strong>{formatCurrency(selectedContract.totalAmount, settings.currency)}</strong></p>
              <p>مانده: <strong>{formatCurrency(selectedContract.remainingAmount, settings.currency)}</strong></p>
              <p>اقساط: <strong>{selectedContract.paidCount} از {selectedContract.installments.length} پرداخت‌شده</strong></p>
              <p>سررسید بعدی: <strong>{selectedContract.nextDueDate}</strong></p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-right text-sm">
                <thead><tr className="border-b bg-slate-50 text-slate-700">
                  <th className="p-3">شماره قسط</th><th className="p-3">سررسید</th><th className="p-3">مبلغ</th><th className="p-3">وصول‌شده</th><th className="p-3">مانده</th><th className="p-3">وضعیت</th>
                </tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {selectedContract.installments.map(installment => (
                    <tr key={installment.id}>
                      <td className="p-3">{installment.installmentNumber} از {installment.totalInstallments}</td>
                      <td className="p-3">{installment.dueDate}</td>
                      <td className="p-3">{formatCurrency(installment.amount, settings.currency)}</td>
                      <td className="p-3">{formatCurrency(installment.paidAmount, settings.currency)}</td>
                      <td className="p-3">{formatCurrency(Math.max(0, installment.amount - installment.paidAmount), settings.currency)}</td>
                      <td className="p-3">{installment.status === 'paid' ? `تسویه ${installment.paidDate || ''}` : installment.status === 'overdue' ? 'معوق' : 'در انتظار'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <div className="no-print flex flex-wrap gap-2">
            {canManageInstallments && selectedContract.installments.filter(item => item.amount > item.paidAmount).map(installment => (
              <button key={installment.id} type="button" onClick={() => openPaymentModal(installment)} className="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white">
                دریافت قسط {installment.installmentNumber}
              </button>
            ))}
          </div>
        </section>
      ) : (
      <>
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
              <th className="p-4">فاکتور</th>
              <th className="p-4">خریدار</th>
              <th className="p-4">مبلغ کل / مانده</th>
              <th className="p-4">اقساط پرداخت‌شده</th>
              <th className="p-4">سررسید بعدی</th>
              <th className="p-4">وضعیت</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {installmentContracts.length === 0 ? (
              <tr><td colSpan={6} className="p-8 text-center text-slate-400">برنامه یا قسطی برای نمایش وجود ندارد.</td></tr>
            ) : installmentContracts.map(contract => {
              return (
                <tr key={contract.invoiceId} className="cursor-pointer hover:bg-slate-50/70 transition-colors" onClick={() => setSelectedContractInvoiceId(contract.invoiceId)}>
                  <td className="p-4 font-medium text-slate-700">
                    <button type="button" className="text-left font-semibold text-[#60417f] underline-offset-2 hover:underline" onClick={() => setSelectedContractInvoiceId(contract.invoiceId)}>
                      {contract.invoice?.invoiceNumber || 'فاکتور مرتبط یافت نشد'}
                    </button>
                  </td>
                  <td className="p-4 font-bold text-slate-800">{contract.clientName}</td>
                  <td className="p-4 text-xs">کل {formatCurrency(contract.totalAmount, settings.currency)}<span className="block font-semibold text-rose-700">مانده {formatCurrency(contract.remainingAmount, settings.currency)}</span></td>
                  <td className="p-4">{contract.paidCount} از {contract.installments.length}</td>
                  <td className="p-4 text-xs font-mono text-slate-600">{contract.nextDueDate}</td>
                  <td className="p-4">
                    <span className={`inline-flex items-center gap-1 text-xs font-semibold whitespace-nowrap ${
                      contract.remainingAmount === 0 ? 'text-emerald-700' : contract.isOverdue ? 'text-rose-700' : 'text-amber-700'
                    }`}>
                      {contract.remainingAmount === 0 ? <CheckCircle2 className="w-3 h-3" /> : <Clock3 className="w-3 h-3" />}
                      {contract.remainingAmount === 0 ? 'تسویه‌شده' : contract.isOverdue ? 'معوق' : 'در جریان'}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      </>
      ))}

      {activeTab === 'loans' && (
        <section className="space-y-4" aria-label="قراردادهای مستقل وام">
          <p className="rounded-xl border border-sky-200 bg-sky-50 p-3 text-xs leading-6 text-sky-900">
            برنامه بر مبنای اصل مساوی و سود قراردادی کاهشی محاسبه می‌شود؛ بهره مؤثر برای محاسبه دفتری جداست و این محاسبه به‌تنهایی ادعای انطباق کامل IFRS 9 نیست.
          </p>
          <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-xs">
            <table className="w-full min-w-[900px] border-collapse text-right text-sm">
              <thead><tr className="border-b bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="p-4">نوع / طرف‌حساب</th><th className="p-4">اصل قرارداد</th><th className="p-4">نرخ سالانه</th><th className="p-4">پرداخت‌ها</th><th className="p-4">سررسید بعدی</th><th className="p-4">وضعیت / اقدام</th>
              </tr></thead>
              <tbody className="divide-y divide-slate-100">
                {activeLoanContracts.length === 0 ? (
                  <tr><td colSpan={6} className="p-8 text-center text-slate-400">قرارداد وام مستقلی برای نمایش وجود ندارد.</td></tr>
                ) : activeLoanContracts.map(contract => {
                  const unpaid = contract.installments.find(item => item.status !== 'paid');
                  const paidCount = contract.installments.filter(item => item.status === 'paid').length;
                  const remaining = contract.installments.filter(item => item.status !== 'paid').reduce((sum, item) => sum + item.paymentAmount, 0);
                  return (
                    <tr key={contract.id}>
                      <td className="p-4"><strong className="block text-slate-800">{contract.clientName}</strong><span className="text-xs text-slate-500">{contract.direction === 'received' ? 'وام دریافتی' : 'وام پرداختی'} · {contract.approvalReference}</span></td>
                      <td className="p-4">{formatCurrency(contract.principalAmount, settings.currency)}<span className="block text-xs text-slate-500">مانده اقساط: {formatCurrency(remaining, settings.currency)}</span></td>
                      <td className="p-4">{contract.annualContractRatePercent}%</td>
                      <td className="p-4">{paidCount} از {contract.installments.length}</td>
                      <td className="p-4 font-mono text-xs">{unpaid?.dueDate || '—'}</td>
                      <td className="p-4">
                        {contract.status === 'settled'
                          ? <span className="text-emerald-700">تسویه‌شده</span>
                          : unpaid && canManageInstallments
                            ? <button type="button" onClick={() => {
                              setLoanPayment({ contract, installment: unpaid });
                              setLoanPaymentDate(getCurrentJalaliDate());
                              setLoanPaymentError('');
                            }} className="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white">ثبت پرداخت قسط</button>
                            : <span className="text-amber-700">در جریان</span>}
                        {canManageInstallments && !(impersonationSession?.isActive && impersonationSession.readOnly) && (
                          <button type="button" onClick={() => setLoanPendingDelete(contract)} className="mt-2 block rounded-lg border border-rose-300 px-3 py-2 text-xs font-bold text-rose-700">
                            حذف اتمیک وام
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {showLoanModal && (
        <Modal title="ثبت قرارداد مستقل وام و تسهیلات" onClose={() => setShowLoanModal(false)}>
          <form onSubmit={handleCreateLoan} onChange={() => setPendingLoanConfirm(false)} data-enter-nav="true" className="space-y-4 text-sm">
            <label className="block">
              <span className="mb-1 block font-semibold text-slate-700">جهت قرارداد *</span>
              <select value={loanDirection} onChange={event => setLoanDirection(event.target.value as 'received' | 'granted')} className="w-full rounded-xl border border-slate-200 bg-white p-2.5">
                <option value="received">وام دریافتی</option>
                <option value="granted">وام پرداختی به طرف‌حساب</option>
              </select>
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label>
                <span className="mb-1 block font-semibold text-slate-700">طرف‌حساب *</span>
                <select required value={loanClientId} onChange={event => setLoanClientId(event.target.value)} className="w-full rounded-xl border border-slate-200 bg-white p-2.5">
                  <option value="">انتخاب طرف‌حساب</option>
                  {clients.filter(client => !client.is_deleted).map(client => <option key={client.id} value={client.id}>{client.name}</option>)}
                </select>
              </label>
              <label>
                <span className="mb-1 block font-semibold text-slate-700">حساب بانک/صندوق *</span>
                <select required value={loanBankAccountId} onChange={event => setLoanBankAccountId(event.target.value)} className="w-full rounded-xl border border-slate-200 bg-white p-2.5">
                  <option value="">انتخاب حساب</option>
                  {bankAccounts.map(account => <option key={account.id} value={account.id}>{account.bankName} — {account.accountNumber || (account.accountType === 'cash' ? 'صندوق' : 'بدون شماره')}</option>)}
                </select>
              </label>
              <label>
                <span className="mb-1 block font-semibold text-slate-700">اصل قرارداد *</span>
                <input required inputMode="decimal" value={loanPrincipal} onChange={event => setLoanPrincipal(event.target.value)} className="w-full rounded-xl border border-slate-200 p-2.5" />
              </label>
              <label>
                <span className="mb-1 block font-semibold text-slate-700">نرخ قراردادی سالانه (%) *</span>
                <input required inputMode="decimal" value={loanAnnualRate} onChange={event => setLoanAnnualRate(event.target.value)} className="w-full rounded-xl border border-slate-200 p-2.5" />
              </label>
              <label>
                <span className="mb-1 block font-semibold text-slate-700">تعداد اقساط (۱ تا ۳۶۰) *</span>
                <input required inputMode="numeric" value={loanInstallmentCount} onChange={event => setLoanInstallmentCount(event.target.value)} className="w-full rounded-xl border border-slate-200 p-2.5" />
              </label>
              <label>
                <span className="mb-1 block font-semibold text-slate-700">هزینه مستقیم معامله</span>
                <input inputMode="decimal" value={loanDirectCosts} onChange={event => setLoanDirectCosts(event.target.value)} className="w-full rounded-xl border border-slate-200 p-2.5" />
              </label>
              <label>
                <span className="mb-1 block font-semibold text-slate-700">تاریخ قرارداد *</span>
                <CalendarJalaliDateInput required value={loanContractDate} onChange={setLoanContractDate} />
              </label>
              <label>
                <span className="mb-1 block font-semibold text-slate-700">اولین سررسید *</span>
                <CalendarJalaliDateInput required value={loanFirstDueDate} onChange={setLoanFirstDueDate} />
              </label>
            </div>
            <label className="block">
              <span className="mb-1 block font-semibold text-slate-700">مرجع قرارداد / مصوبه *</span>
              <input required value={loanApprovalReference} onChange={event => setLoanApprovalReference(event.target.value)} className="w-full rounded-xl border border-slate-200 p-2.5" />
            </label>
            <p className="rounded-lg bg-sky-50 p-3 text-xs leading-6 text-sky-900">
              موتور، اصل مساوی و سود کاهشی را برای برنامه قراردادی محاسبه می‌کند و نرخ مؤثر جداگانه را برای محاسبات دفتری به‌کار می‌برد.
            </p>
            {pendingLoanConfirm && <p className="rounded-lg bg-amber-50 p-3 text-xs leading-6 text-amber-900">ثبت قرارداد، گردش بانک و مانده طرف‌حساب را تغییر می‌دهد. اطلاعات را بازبینی و برای تأیید نهایی دوباره ثبت را بزنید.</p>}
            {loanFormError && <p role="alert" className="text-sm text-rose-700">{loanFormError}</p>}
            <ModalActions onCancel={() => {
              if (pendingLoanConfirm) setPendingLoanConfirm(false);
              else setShowLoanModal(false);
            }} submitting={isSavingLoan} submitText={pendingLoanConfirm ? 'تأیید نهایی و ثبت سند' : 'بازبینی و ادامه'} />
          </form>
        </Modal>
      )}

      {loanPayment && (
        <Modal title={`تأیید پرداخت قسط ${loanPayment.installment.installmentNumber}`} onClose={() => setLoanPayment(null)}>
          <form onSubmit={handleLoanPayment} data-enter-nav="true" className="space-y-4 text-sm">
            <div className="rounded-xl bg-slate-50 p-3 leading-7 text-slate-700">
              <p>طرف‌حساب: <strong>{loanPayment.contract.clientName}</strong></p>
              <p>مبلغ قسط: <strong>{formatCurrency(loanPayment.installment.paymentAmount, settings.currency)}</strong></p>
              <p>اصل: {formatCurrency(loanPayment.installment.principalAmount, settings.currency)} · بهره مؤثر دفتری: {formatCurrency(loanPayment.installment.effectiveInterestAmount, settings.currency)}</p>
              <p>سررسید: {loanPayment.installment.dueDate} · حساب: {bankAccounts.find(account => account.id === loanPayment.contract.bankAccountId)?.bankName || 'حساب قرارداد'}</p>
            </div>
            <label className="block">
              <span className="mb-1 block font-semibold text-slate-700">تاریخ پرداخت *</span>
              <CalendarJalaliDateInput required value={loanPaymentDate} onChange={setLoanPaymentDate} />
            </label>
            <p className="text-xs leading-6 text-slate-600">پرداخت کامل و به ترتیب سررسید ثبت می‌شود؛ سند حسابداری، مانده طرف‌حساب و کاردکس بانک هم‌زمان در وضعیت محلی به‌روزرسانی می‌شوند.</p>
            {loanPaymentError && <p role="alert" className="text-sm text-rose-700">{loanPaymentError}</p>}
            <ModalActions onCancel={() => setLoanPayment(null)} submitting={isSavingLoanPayment} submitText="ثبت پرداخت و سند حسابداری" />
          </form>
        </Modal>
      )}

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
                <span className="mb-1 flex items-center gap-1 font-semibold text-slate-700">
                  درصد کارمزد ماهیانه
                  <FieldHelpTooltip content="درصد ماهیانه برای برآورد کارمزد برنامه اقساط اعمال می‌شود؛ مبلغ نهایی پیش از ثبت در خلاصه قابل بررسی است." />
                </span>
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
              <span>محاسبه بر اساس بهره رأس</span>
              <FieldHelpTooltip content="در روش بهره رأس، تعداد ماه برای محاسبه برابر با نصف تعداد ماه‌های تقسیط به‌علاوه یک در نظر گرفته می‌شود." />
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
            <div className="flex justify-end">
              <FieldHelpTooltip content="وصول جزئی پشتیبانی می‌شود؛ سند دریافت و شناسایی متناسب بهره یا کارمزد به‌صورت دوبل در دفتر کل ثبت خواهد شد." />
            </div>
            <ModalActions onCancel={() => setPaymentInstallment(null)} submitting={isSavingPayment} submitText="ثبت دریافت و سند حسابداری" />
          </form>
        </Modal>
      )}
      {loanPendingDelete && (
        <ConfirmDialog
          open
          title="حذف اتمیک قرارداد وام"
          description={`قرارداد وام ${loanPendingDelete.approvalReference || loanPendingDelete.id} و اقساط، تراکنش‌ها و آرتیکل‌های مرتبط حذف می‌شوند. این عملیات فقط با تأیید صریح قابل اجرا است.`}
          confirmText="حذف اتمیک"
          cancelText="انصراف"
          danger
          onConfirm={() => void handleDeleteLoan()}
          onCancel={() => setLoanPendingDelete(null)}
        />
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
