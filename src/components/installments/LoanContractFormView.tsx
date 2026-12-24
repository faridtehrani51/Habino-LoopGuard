import React, { useMemo, useState } from 'react';
import { Plus, Printer, Save, Trash2 } from 'lucide-react';
import { BankAccount, Client, LoanContract, LoanContractFormDocument, LoanContractFormWitness } from '../../types';
import { formatCurrency } from '../../lib/currencyUtils';
import { numberToPersianWords } from '../../lib/persianWords';
import { printElementInPortal } from '../../lib/printPortal';
import { PhysicalSignatureCanvas, SignatureDataPayload } from '../PhysicalSignatureCanvas';

interface Props {
  contract: LoanContract;
  client?: Client;
  bankAccount?: BankAccount;
  settings?: Record<string, any>;
  currency: string;
  canManage: boolean;
  readOnlySupport: boolean;
  currentUserLabel?: string;
  onSave: (contract: LoanContract) => Promise<LoanContract>;
}

export const LoanContractFormView: React.FC<Props> = ({
  contract,
  client,
  bankAccount,
  settings,
  currency,
  canManage,
  readOnlySupport,
  currentUserLabel,
  onSave
}) => {
  const currencyLabel = currency === 'IRR' ? 'ریال' : 'تومان';
  const autoWords = `${numberToPersianWords(contract.principalAmount)} ${currencyLabel}`;
  const initial = contract.contractForm;
  const initialForm = useMemo<LoanContractFormDocument>(() => ({
    contractNumber: initial?.contractNumber || contract.approvalReference || contract.id.slice(0, 8),
    contractPlace: initial?.contractPlace || settings?.address || '',
    contractDate: initial?.contractDate || contract.contractDate,
    firstDueDate: initial?.firstDueDate || contract.firstDueDate,
    firstPartyName: initial?.firstPartyName || settings?.name || 'هابینو',
    firstPartyNationalId: initial?.firstPartyNationalId || settings?.nationalId,
    firstPartyEconomicId: initial?.firstPartyEconomicId || settings?.economicCode,
    firstPartyPhone: initial?.firstPartyPhone || settings?.phone,
    firstPartyAddress: initial?.firstPartyAddress || settings?.address,
    secondPartyName: initial?.secondPartyName || contract.clientName,
    secondPartyNationalId: initial?.secondPartyNationalId || client?.nationalCode,
    secondPartyEconomicId: initial?.secondPartyEconomicId || client?.economicCode,
    secondPartyPhone: initial?.secondPartyPhone || client?.phone,
    secondPartyAddress: initial?.secondPartyAddress || client?.address,
    subjectSummary: initial?.subjectSummary || `قرارداد ${contract.direction === 'received' ? 'دریافت' : 'پرداخت'} تسهیلات مالی`,
    amountInWords: initial?.amountInWords || autoWords,
    repaymentMethodNote: initial?.repaymentMethodNote || 'اصل وام به اقساط مساوی اصل و سود قراردادی کاهشی پرداخت می‌شود؛ تفاوت سود مؤثر دفتری جداگانه گزارش می‌شود.',
    collateralDescription: initial?.collateralDescription || '',
    latePenaltyClause: initial?.latePenaltyClause || 'جریمه دیرکرد طبق شرط مصوب و پایه اصل معوق محاسبه می‌شود و بر اصل وام ثبت نمی‌گردد.',
    earlySettlementClause: initial?.earlySettlementClause || 'تسویه زودهنگام با بازمحاسبه مانده اقساط و تأیید طرفین انجام می‌شود.',
    customClauses: initial?.customClauses || [],
    witnesses: initial?.witnesses || [],
    lenderSignatureDataUrl: initial?.lenderSignatureDataUrl,
    borrowerSignatureDataUrl: initial?.borrowerSignatureDataUrl,
    status: initial?.status || 'draft',
    updatedAt: initial?.updatedAt || '',
    updatedBy: initial?.updatedBy || ''
  }), [initial, contract, client, settings, autoWords]);

  const [form, setForm] = useState<LoanContractFormDocument>(initialForm);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [signatureType, setSignatureType] = useState<'lender' | 'borrower' | null>(null);
  const [newClause, setNewClause] = useState('');
  const [newWitness, setNewWitness] = useState<LoanContractFormWitness>({ name: '', nationalId: '', phone: '' });
  const disabled = !canManage || readOnlySupport;

  const update = (patch: Partial<LoanContractFormDocument>) => setForm(previous => ({ ...previous, ...patch }));

  const save = async (status: 'draft' | 'signed' = form.status) => {
    if (disabled) return;
    setSaving(true);
    setSaveMessage(null);
    const updatedAt = new Date().toISOString();
    const updatedBy = currentUserLabel || contract.approvedBy || 'authorized-user';
    try {
      await onSave({
        ...contract,
        contractForm: { ...form, status, updatedAt, updatedBy }
      });
      setForm(previous => ({ ...previous, status, updatedAt, updatedBy }));
      setSaveMessage({
        type: 'ok',
        text: status === 'signed' ? 'فرم امضاشده قرارداد در پرونده ذخیره شد.' : 'پیش‌نویس فرم قرارداد در پرونده ذخیره شد.'
      });
    } catch (error) {
      setSaveMessage({
        type: 'err',
        text: error instanceof Error ? error.message : 'ذخیره فرم قرارداد ناموفق بود.'
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSignature = async (payload: SignatureDataPayload) => {
    if (signatureType === 'lender') update({ lenderSignatureDataUrl: payload.dataUrl });
    if (signatureType === 'borrower') update({ borrowerSignatureDataUrl: payload.dataUrl });
    setSignatureType(null);
  };

  const addClause = () => {
    const trimmed = newClause.trim();
    if (!trimmed || disabled) return;
    update({ customClauses: [...form.customClauses, trimmed] });
    setNewClause('');
  };

  const addWitness = () => {
    if (!newWitness.name.trim() || disabled) return;
    update({
      witnesses: [
        ...form.witnesses,
        {
          name: newWitness.name.trim(),
          nationalId: newWitness.nationalId?.trim() || undefined,
          phone: newWitness.phone?.trim() || undefined
        }
      ]
    });
    setNewWitness({ name: '', nationalId: '', phone: '' });
  };

  return (
    <div className="space-y-4">
      <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
        الگوی قراردادی درون‌برنامه‌ای — پیش از استناد حقوقی نهایی توسط مشاور حقوقی/وکیل مجموعه بازبینی شود.
      </p>

      {saveMessage && (
        <p
          role={saveMessage.type === 'err' ? 'alert' : 'status'}
          className={`rounded-lg border p-3 text-xs font-semibold ${
            saveMessage.type === 'err'
              ? 'border-rose-300 bg-rose-50 text-rose-800'
              : 'border-emerald-300 bg-emerald-50 text-emerald-800'
          }`}
        >
          {saveMessage.text}
        </p>
      )}

      <div
        id="loan-contract-print"
        className="space-y-5 rounded-2xl border border-[var(--habino-border)] bg-[var(--habino-surface)] p-5 text-[var(--habino-ink)]"
      >
        <header className="border-b border-[var(--habino-border)] pb-3 text-center">
          <h3 className="text-lg font-bold">قرارداد وام و تسهیلات مالی</h3>
          <p className="mt-1 text-xs text-[var(--habino-ink-muted)]">
            شماره: {form.contractNumber} · تاریخ: {form.contractDate} · وضعیت: {form.status === 'signed' ? 'امضاشده' : 'پیش‌نویس'}
          </p>
        </header>

        <div className="grid gap-3 text-sm sm:grid-cols-2">
          <label>
            <span className="text-xs font-semibold text-[var(--habino-ink-muted)]">شماره قرارداد</span>
            <input disabled={disabled} className="mt-1 w-full rounded-lg border border-[var(--habino-border)] bg-[var(--habino-canvas)] p-2" value={form.contractNumber} onChange={e => update({ contractNumber: e.target.value })} />
          </label>
          <label>
            <span className="text-xs font-semibold text-[var(--habino-ink-muted)]">محل تنظیم</span>
            <input disabled={disabled} className="mt-1 w-full rounded-lg border border-[var(--habino-border)] bg-[var(--habino-canvas)] p-2" value={form.contractPlace} onChange={e => update({ contractPlace: e.target.value })} />
          </label>
          <label>
            <span className="text-xs font-semibold text-[var(--habino-ink-muted)]">طرف اول — نام مجموعه</span>
            <input disabled={disabled} className="mt-1 w-full rounded-lg border border-[var(--habino-border)] bg-[var(--habino-canvas)] p-2" value={form.firstPartyName} onChange={e => update({ firstPartyName: e.target.value })} />
          </label>
          <label>
            <span className="text-xs font-semibold text-[var(--habino-ink-muted)]">طرف دوم — طرف‌حساب</span>
            <input disabled={disabled} className="mt-1 w-full rounded-lg border border-[var(--habino-border)] bg-[var(--habino-canvas)] p-2" value={form.secondPartyName} onChange={e => update({ secondPartyName: e.target.value })} />
          </label>
          <label>
            <span className="text-xs font-semibold text-[var(--habino-ink-muted)]">کد/شناسه ملی طرف دوم</span>
            <input disabled={disabled} className="mt-1 w-full rounded-lg border border-[var(--habino-border)] bg-[var(--habino-canvas)] p-2" value={form.secondPartyNationalId || ''} onChange={e => update({ secondPartyNationalId: e.target.value })} />
          </label>
          <label>
            <span className="text-xs font-semibold text-[var(--habino-ink-muted)]">کد اقتصادی طرف دوم</span>
            <input disabled={disabled} className="mt-1 w-full rounded-lg border border-[var(--habino-border)] bg-[var(--habino-canvas)] p-2" value={form.secondPartyEconomicId || ''} onChange={e => update({ secondPartyEconomicId: e.target.value })} />
          </label>
          <label className="sm:col-span-2">
            <span className="text-xs font-semibold text-[var(--habino-ink-muted)]">موضوع قرارداد</span>
            <textarea disabled={disabled} className="mt-1 w-full rounded-lg border border-[var(--habino-border)] bg-[var(--habino-canvas)] p-2" value={form.subjectSummary} onChange={e => update({ subjectSummary: e.target.value })} />
          </label>
          <label className="sm:col-span-2">
            <span className="flex items-center justify-between text-xs font-semibold text-[var(--habino-ink-muted)]">
              <span>مبلغ به حروف ({formatCurrency(contract.principalAmount, currency as any)})</span>
              {!disabled && (
                <button type="button" onClick={() => update({ amountInWords: autoWords })} className="no-print text-[var(--habino-accent)] hover:underline">
                  بازتولید خودکار
                </button>
              )}
            </span>
            <textarea disabled={disabled} className="mt-1 w-full rounded-lg border border-[var(--habino-border)] bg-[var(--habino-canvas)] p-2" value={form.amountInWords} onChange={e => update({ amountInWords: e.target.value })} />
          </label>
          <label className="sm:col-span-2">
            <span className="text-xs font-semibold text-[var(--habino-ink-muted)]">روش بازپرداخت</span>
            <textarea disabled={disabled} className="mt-1 w-full rounded-lg border border-[var(--habino-border)] bg-[var(--habino-canvas)] p-2" value={form.repaymentMethodNote} onChange={e => update({ repaymentMethodNote: e.target.value })} />
          </label>
          <label className="sm:col-span-2">
            <span className="text-xs font-semibold text-[var(--habino-ink-muted)]">شرح وثیقه/سفته/چک/ضامن</span>
            <textarea disabled={disabled} className="mt-1 w-full rounded-lg border border-[var(--habino-border)] bg-[var(--habino-canvas)] p-2" value={form.collateralDescription} onChange={e => update({ collateralDescription: e.target.value })} />
          </label>
          <label className="sm:col-span-2">
            <span className="text-xs font-semibold text-[var(--habino-ink-muted)]">شرط جریمه دیرکرد</span>
            <textarea disabled={disabled} className="mt-1 w-full rounded-lg border border-[var(--habino-border)] bg-[var(--habino-canvas)] p-2" value={form.latePenaltyClause} onChange={e => update({ latePenaltyClause: e.target.value })} />
          </label>
          <label className="sm:col-span-2">
            <span className="text-xs font-semibold text-[var(--habino-ink-muted)]">شرط تسویه زودهنگام</span>
            <textarea disabled={disabled} className="mt-1 w-full rounded-lg border border-[var(--habino-border)] bg-[var(--habino-canvas)] p-2" value={form.earlySettlementClause} onChange={e => update({ earlySettlementClause: e.target.value })} />
          </label>
        </div>

        <div className="space-y-2 border-t border-[var(--habino-border)] pt-3 text-xs">
          <h4 className="font-bold">خلاصه حساب بانکی و جدول اقساط پیوست</h4>
          <p className="text-[var(--habino-ink-muted)]">
            حساب بانکی/صندوق: {bankAccount ? `${bankAccount.bankName} — ${bankAccount.accountNumber || 'بدون شماره'}` : 'ثبت‌شده در قرارداد'} ·
            تعداد اقساط: {contract.installments.length} · نرخ قراردادی سالانه: {contract.annualContractRatePercent}%
          </p>
        </div>

        <div className="space-y-2 border-t border-[var(--habino-border)] pt-3 text-xs">
          <h4 className="font-bold">بندهای اختصاصی</h4>
          {form.customClauses.length === 0 ? (
            <p className="text-[var(--habino-ink-muted)]">بند اختصاصی ثبت نشده است.</p>
          ) : (
            <ul className="space-y-1.5 list-decimal pr-5">
              {form.customClauses.map((clause, index) => (
                <li key={`${index}-${clause.slice(0, 12)}`} className="flex items-start justify-between gap-2">
                  <span>{clause}</span>
                  {!disabled && (
                    <button
                      type="button"
                      onClick={() => update({ customClauses: form.customClauses.filter((_, i) => i !== index) })}
                      className="no-print text-rose-600 hover:text-rose-800"
                      aria-label="حذف بند"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {!disabled && (
            <div className="no-print flex gap-2 pt-1">
              <input
                value={newClause}
                onChange={e => setNewClause(e.target.value)}
                placeholder="افزودن بند اختصاصی جدید..."
                className="flex-1 rounded-lg border border-[var(--habino-border)] bg-[var(--habino-canvas)] p-2"
              />
              <button type="button" onClick={addClause} className="inline-flex items-center gap-1 rounded-lg border border-[var(--habino-border)] px-3 py-2 font-semibold">
                <Plus className="h-3.5 w-3.5" /> افزودن
              </button>
            </div>
          )}
        </div>

        <div className="space-y-2 border-t border-[var(--habino-border)] pt-3 text-xs">
          <h4 className="font-bold">شهود</h4>
          {form.witnesses.length === 0 ? (
            <p className="text-[var(--habino-ink-muted)]">شاهدی ثبت نشده است.</p>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2">
              {form.witnesses.map((witness, index) => (
                <div key={`${witness.name}-${index}`} className="flex items-center justify-between rounded-lg border border-[var(--habino-border)] p-2">
                  <span>{witness.name}{witness.nationalId ? ` · کد ملی: ${witness.nationalId}` : ''}{witness.phone ? ` · ${witness.phone}` : ''}</span>
                  {!disabled && (
                    <button
                      type="button"
                      onClick={() => update({ witnesses: form.witnesses.filter((_, i) => i !== index) })}
                      className="no-print text-rose-600"
                      aria-label="حذف شاهد"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
          {!disabled && (
            <div className="no-print grid gap-2 pt-1 sm:grid-cols-4">
              <input placeholder="نام شاهد" value={newWitness.name} onChange={e => setNewWitness(w => ({ ...w, name: e.target.value }))} className="rounded-lg border border-[var(--habino-border)] bg-[var(--habino-canvas)] p-2" />
              <input placeholder="کد ملی (اختیاری)" value={newWitness.nationalId || ''} onChange={e => setNewWitness(w => ({ ...w, nationalId: e.target.value }))} className="rounded-lg border border-[var(--habino-border)] bg-[var(--habino-canvas)] p-2" />
              <input placeholder="تلفن (اختیاری)" value={newWitness.phone || ''} onChange={e => setNewWitness(w => ({ ...w, phone: e.target.value }))} className="rounded-lg border border-[var(--habino-border)] bg-[var(--habino-canvas)] p-2" />
              <button type="button" onClick={addWitness} className="inline-flex items-center justify-center gap-1 rounded-lg border border-[var(--habino-border)] px-3 py-2 font-semibold">
                <Plus className="h-3.5 w-3.5" /> افزودن شاهد
              </button>
            </div>
          )}
        </div>

        <div className="grid gap-4 border-t border-[var(--habino-border)] pt-4 sm:grid-cols-2">
          <div className="rounded-xl border border-[var(--habino-border)] p-3 text-center text-xs">
            <p className="font-bold">امضای طرف اول ({form.firstPartyName})</p>
            {form.lenderSignatureDataUrl ? (
              <img src={form.lenderSignatureDataUrl} alt="امضای طرف اول" className="mx-auto mt-2 max-h-24 object-contain" />
            ) : (
              <p className="mt-4 text-[var(--habino-ink-muted)]">امضا ثبت نشده است</p>
            )}
          </div>
          <div className="rounded-xl border border-[var(--habino-border)] p-3 text-center text-xs">
            <p className="font-bold">امضای طرف دوم ({form.secondPartyName})</p>
            {form.borrowerSignatureDataUrl ? (
              <img src={form.borrowerSignatureDataUrl} alt="امضای طرف دوم" className="mx-auto mt-2 max-h-24 object-contain" />
            ) : (
              <p className="mt-4 text-[var(--habino-ink-muted)]">امضا ثبت نشده است</p>
            )}
          </div>
        </div>
      </div>

      <div className="no-print flex flex-wrap gap-2">
        <button type="button" disabled={disabled} aria-disabled={disabled} onClick={() => setSignatureType('lender')} className="rounded-lg border border-[var(--habino-border)] px-3 py-2 text-xs font-bold disabled:opacity-50">امضای طرف اول</button>
        <button type="button" disabled={disabled} aria-disabled={disabled} onClick={() => setSignatureType('borrower')} className="rounded-lg border border-[var(--habino-border)] px-3 py-2 text-xs font-bold disabled:opacity-50">امضای طرف دوم</button>
        <button type="button" disabled={disabled || saving} onClick={() => void save('draft')} className="inline-flex items-center gap-2 rounded-lg bg-[var(--habino-accent)] px-3 py-2 text-xs font-bold text-[var(--habino-accent-contrast)] disabled:opacity-50"><Save className="h-4 w-4" /> ذخیره پیش‌نویس</button>
        <button type="button" disabled={disabled || saving} onClick={() => void save('signed')} className="rounded-lg border border-emerald-500 px-3 py-2 text-xs font-bold text-emerald-700 disabled:opacity-50">ذخیره امضا‌شده</button>
        <button type="button" onClick={() => printElementInPortal('loan-contract-print', ['habino-loan-contract-print'])} className="inline-flex items-center gap-2 rounded-lg border border-[var(--habino-border)] px-3 py-2 text-xs font-bold"><Printer className="h-4 w-4" /> چاپ قرارداد</button>
      </div>

      {signatureType && (
        <PhysicalSignatureCanvas
          invoiceNumber={form.contractNumber}
          defaultSignerName={signatureType === 'lender' ? form.firstPartyName : form.secondPartyName}
          defaultSignerRole={signatureType === 'lender' ? 'vendor' : 'client'}
          onSave={handleSignature}
          onCancel={() => setSignatureType(null)}
          title={signatureType === 'lender' ? 'امضای طرف اول قرارداد' : 'امضای طرف دوم قرارداد'}
        />
      )}
    </div>
  );
};
