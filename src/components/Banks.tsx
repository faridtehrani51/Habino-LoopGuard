import React, { useMemo, useRef, useState } from 'react';
import { ModalPortal } from './common/ModalPortal';
import { useAccounting } from '../lib/store';
import { formatCurrency } from '../lib/currencyUtils';
import { getAllAccountMoeins } from '../lib/chartOfAccountsData';
import { normalizeClientName } from '../lib/clientLifecycle';
import { BankAccount, BankOpeningSource } from '../types';
import {
  generateNextTafsiliCode,
  getUnifiedFloatingTafsiliList,
  saveFloatingTafsili
} from '../lib/floatingTafsiliEngine';
import {
  Plus,
  Trash2,
  Pencil,
  Landmark,
  Wallet,
  AlertCircle,
  BookOpen,
  X,
  Search,
  Printer,
  ArrowDownLeft,
  ArrowUpRight,
  UserPlus
} from 'lucide-react';
import { BankLogo } from './common/BankLogo';

interface BankCardexRow {
  id: string;
  date: string;
  sortKey: string;
  documentNumber: string;
  eventType: string;
  description: string;
  partyName: string;
  debit: number;
  credit: number;
  runningBalance: number;
}

export const Banks: React.FC = () => {
  const {
    bankAccounts,
    transactions,
    accountingEntries,
    checks,
    clients,
    settings,
    activeTenant,
    currentUser,
    addBankAccount,
    updateBankAccount,
    deleteBankAccount
  } = useAccounting();
  const resolvedTenantId = activeTenant?.id && activeTenant.id !== 'all'
    ? activeTenant.id
    : currentUser?.tenantId;
  const tenantId = resolvedTenantId && resolvedTenantId !== 'all' ? resolvedTenantId : 'tenant-main';
  const cashAndBankAccounts = getAllAccountMoeins().filter(account => account.kolCode === '10');
  const isOpeningPeriod = settings.openingPeriodStatus !== 'completed';
  const [showModal, setShowModal] = useState(false);
  const [editingAccount, setEditingAccount] = useState<BankAccount | null>(null);
  const [accountType, setAccountType] = useState<'cash' | 'bank'>('cash');
  const [bankName, setBankName] = useState('صندوق اصلی');
  const [accountNumber, setAccountNumber] = useState('');
  const [cardNumber, setCardNumber] = useState('');
  const [accountCode, setAccountCode] = useState('10101');
  const [balance, setBalance] = useState<number>(0);
  const [holderName, setHolderName] = useState(settings.ownerName || '');
  const [openingSourceMode, setOpeningSourceMode] = useState<BankOpeningSource['mode']>('opening_balance');
  const [selectedPartnerCode, setSelectedPartnerCode] = useState('');
  const [newPartnerName, setNewPartnerName] = useState('');
  const newPartnerInputRef = useRef<HTMLInputElement>(null);
  const [partnerRefresh, setPartnerRefresh] = useState(0);
  const [partnerQuickError, setPartnerQuickError] = useState<string | null>(null);
  const [partnerQuickSuccess, setPartnerQuickSuccess] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [selectedCardexAccount, setSelectedCardexAccount] = useState<BankAccount | null>(null);
  const [cardexSearch, setCardexSearch] = useState('');
  const [cardexDirection, setCardexDirection] = useState<'all' | 'debit' | 'credit'>('all');

  const tenantPartners = useMemo(() => (
    getUnifiedFloatingTafsiliList(clients, tenantId, bankAccounts)
      .filter(item => item.type === 'partner' && item.isActive !== false && item.tenantId === tenantId)
  ), [clients, bankAccounts, tenantId, partnerRefresh]);

  const handleQuickAddPartner = () => {
    const title = newPartnerName.trim();
    setPartnerQuickError(null);
    setPartnerQuickSuccess(null);
    if (!title) {
      setPartnerQuickError('ابتدا نام شریک یا مالک را در کادر بالا وارد کنید.');
      newPartnerInputRef.current?.focus();
      return;
    }

    const normalizedTitle = normalizeClientName(title);
    const existingPartner = tenantPartners.find(
      partner => normalizeClientName(partner.title) === normalizedTitle
    );
    if (existingPartner) {
      setSelectedPartnerCode(existingPartner.code);
      setNewPartnerName('');
      setFormError(null);
      setPartnerQuickSuccess(`شریک «${existingPartner.title}» با کد ${existingPartner.code} انتخاب شد.`);
      return;
    }

    const usedCodes = new Set(
      getUnifiedFloatingTafsiliList(clients, tenantId, bankAccounts).map(account => account.code)
    );
    const generatedCode = generateNextTafsiliCode('partner', tenantId);
    let nextCode = Number(generatedCode);
    if (!Number.isSafeInteger(nextCode) || nextCode < 0) {
      setPartnerQuickError('تولید کد تفصیلی معتبر برای این مستأجر ناموفق بود.');
      return;
    }
    while (usedCodes.has(String(nextCode))) nextCode += 1;

    const res = saveFloatingTafsili({
      code: String(nextCode),
      title,
      type: 'partner',
      tenantId,
      isActive: true
    });
    if (!res.success || !res.account) {
      setPartnerQuickError(res.message || 'ایجاد شریک ناموفق بود.');
      return;
    }
    setPartnerRefresh(v => v + 1);
    setSelectedPartnerCode(res.account.code);
    setNewPartnerName('');
    setFormError(null);
    setPartnerQuickError(null);
    setPartnerQuickSuccess(`شریک «${res.account.title}» با کد ${res.account.code} اضافه و انتخاب شد.`);
  };

  const resetModalState = (type: 'cash' | 'bank') => {
    setEditingAccount(null);
    setAccountType(type);
    setBankName(type === 'cash' ? 'صندوق اصلی' : 'بانک سامان');
    setAccountNumber('');
    setCardNumber('');
    setBalance(0);
    setAccountCode(type === 'cash' ? '10101' : '10102');
    setHolderName(settings.ownerName || '');
    setOpeningSourceMode('opening_balance');
    setSelectedPartnerCode(tenantPartners[0]?.code || '');
    setNewPartnerName('');
    setPartnerQuickError(null);
    setPartnerQuickSuccess(null);
    setFormError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bankName.trim() || (accountType === 'bank' && !accountNumber.trim())) return;

    const numericBalance = isOpeningPeriod ? (Number(balance) || 0) : 0;
    let openingSource: BankOpeningSource | undefined;
    if (isOpeningPeriod && numericBalance > 0) {
      if (openingSourceMode === 'partner_capital' || openingSourceMode === 'partner_current') {
        const partner = tenantPartners.find(p => p.code === selectedPartnerCode);
        if (!partner) {
          setFormError('لطفاً شریک یا مالک مربوطه را انتخاب کنید یا شریک جدید تعریف نمایید.');
          return;
        }
        openingSource = {
          mode: openingSourceMode,
          partnerTafsiliCode: partner.code,
          partnerTafsiliTitle: partner.title
        };
      } else {
        openingSource = { mode: 'opening_balance' };
      }
    }

    try {
      const resolvedTitle = cashAndBankAccounts.find(account => account.code === accountCode)?.title;
      if (editingAccount) {
        await updateBankAccount(
          editingAccount.id,
          {
            accountType,
            accountCode,
            accountTitle: resolvedTitle,
            bankName: bankName.trim(),
            accountNumber: accountType === 'bank' ? accountNumber.trim() : '',
            cardNumber: accountType === 'bank' ? cardNumber.trim() : '',
            ...(isOpeningPeriod ? { balance: numericBalance } : {}),
            holderName: (holderName || settings.ownerName || '').trim()
          },
          isOpeningPeriod ? openingSource : undefined,
          isOpeningPeriod
        );
      } else {
        await addBankAccount({
          accountType,
          accountCode,
          accountTitle: resolvedTitle,
          bankName: bankName.trim(),
          accountNumber: accountType === 'bank' ? accountNumber.trim() : '',
          cardNumber: accountType === 'bank' ? cardNumber.trim() : '',
          balance: numericBalance,
          holderName: (holderName || settings.ownerName || '').trim()
        }, openingSource);
      }
      setShowModal(false);
      resetModalState(accountType);
    } catch (error) {
      setFormError(error instanceof Error ? error.message : String(error));
    }
  };

  const cashAccounts = bankAccounts.filter(account => account.accountType === 'cash');
  const bankAccountsList = bankAccounts.filter(account => account.accountType !== 'cash');
  const totalCash = cashAccounts.reduce((total, account) => total + (Number(account.balance) || 0), 0);
  const totalBank = bankAccountsList.reduce((total, account) => total + (Number(account.balance) || 0), 0);

  const openAccountModal = (type: 'cash' | 'bank') => {
    resetModalState(type);
    setActionError(null);
    setShowModal(true);
  };

  const openEditModal = (account: BankAccount) => {
    const type: 'cash' | 'bank' = account.accountType === 'cash' ? 'cash' : 'bank';
    setEditingAccount(account);
    setAccountType(type);
    setBankName(account.bankName || '');
    setAccountNumber(account.accountNumber || '');
    setCardNumber(account.cardNumber || '');
    setAccountCode(account.accountCode || (type === 'cash' ? '10101' : '10102'));
    setBalance(Number(account.balance) || 0);
    setHolderName(account.holderName || settings.ownerName || '');

    const expectedDocNum = `DOC-OPN-BNK-${account.id.substring(0, 8).toUpperCase()}`;
    const creditEntry = accountingEntries.find(entry =>
      ((entry.referenceId === account.id && entry.documentNumber?.startsWith('DOC-OPN-BNK')) ||
        entry.documentNumber === expectedDocNum) &&
      (Number(entry.credit) || 0) > 0
    );
    if (creditEntry?.accountCode === '30101') {
      setOpeningSourceMode('partner_capital');
      setSelectedPartnerCode(creditEntry.tafsiliCode || tenantPartners[0]?.code || '');
    } else if (creditEntry?.accountCode === '30102') {
      setOpeningSourceMode('partner_current');
      setSelectedPartnerCode(creditEntry.tafsiliCode || tenantPartners[0]?.code || '');
    } else {
      setOpeningSourceMode('opening_balance');
      setSelectedPartnerCode(tenantPartners[0]?.code || '');
    }
    setNewPartnerName('');
    setPartnerQuickError(null);
    setPartnerQuickSuccess(null);
    setFormError(null);
    setActionError(null);
    setShowModal(true);
  };

  const handleDeleteAccount = async (id: string) => {
    setActionError(null);
    try {
      await deleteBankAccount(id);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : String(error));
    }
  };

  const clientNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of clients) {
      if (c.id) map.set(c.id, c.name);
    }
    return map;
  }, [clients]);

  const cardexData = useMemo(() => {
    if (!selectedCardexAccount) {
      return {
        rows: [] as BankCardexRow[],
        totalDebit: 0,
        totalCredit: 0,
        computedBalance: 0,
        openingDiff: 0
      };
    }

    const account = selectedCardexAccount;
    const rawMovements: Omit<BankCardexRow, 'runningBalance'>[] = [];
    const expectedCode = account.accountCode || (account.accountType === 'cash' ? '10101' : '10102');
    const coveredInvoiceTxIds = new Set<string>();

    // 1. Opening balance entries linked to this bank/cash account
    for (const entry of accountingEntries) {
      if (
        entry.documentNumber?.startsWith('DOC-OPN-BNK-') &&
        entry.referenceId === account.id &&
        entry.accountCode === expectedCode
      ) {
        rawMovements.push({
          id: `opn-${entry.id}`,
          date: entry.date,
          sortKey: `0000-${entry.created_at || entry.date}`,
          documentNumber: entry.documentNumber,
          eventType: 'افتتاحیه اول دوره',
          description: entry.description,
          partyName: account.holderName || 'تراز افتتاحیه',
          debit: Number(entry.debit) || 0,
          credit: Number(entry.credit) || 0
        });
      }
    }

    // 2. Transactions affecting this cash/bank account (including transfers in/out, receipts, payments, invoice cash, installments)
    for (const tx of transactions) {
      const isSource = tx.cashAccountId === account.id;
      const isDestination = tx.type === 'transfer' && tx.destinationAccountId === account.id;
      if (!isSource && !isDestination) continue;

      if (tx.relatedInvoiceId) {
        coveredInvoiceTxIds.add(tx.relatedInvoiceId);
      }

      const partyName =
        tx.clientName ||
        (tx.clientId ? clientNameMap.get(tx.clientId) : undefined) ||
        tx.partnerTafsiliTitle ||
        '—';

      if (isSource) {
        const debit = tx.type === 'income' ? Number(tx.amount) || 0 : 0;
        const credit = tx.type !== 'income' ? Number(tx.amount) || 0 : 0;
        const eventType =
          tx.type === 'transfer'
            ? 'انتقال خروجی به حساب دیگر'
            : tx.relatedInvoiceId
            ? tx.type === 'income'
              ? 'دریافت نقدی فاکتور'
              : 'پرداخت نقدی فاکتور'
            : tx.metadata?.installmentId
            ? 'وصول قسط'
            : tx.type === 'income'
            ? 'دریافت وجه'
            : 'پرداخت وجه';

        rawMovements.push({
          id: `tx-src-${tx.id}`,
          date: tx.date,
          sortKey: `1000-${tx.created_at || tx.date}-${tx.id}`,
          documentNumber: `DOC-TX-${tx.id.slice(0, 8)}`,
          eventType,
          description: tx.description || tx.category || eventType,
          partyName,
          debit,
          credit
        });
      }

      if (isDestination) {
        const sourceAcc = bankAccounts.find(b => b.id === tx.cashAccountId);
        rawMovements.push({
          id: `tx-dst-${tx.id}`,
          date: tx.date,
          sortKey: `1000-${tx.created_at || tx.date}-${tx.id}-dst`,
          documentNumber: `DOC-TX-${tx.id.slice(0, 8)}`,
          eventType: 'انتقال ورودی از حساب دیگر',
          description: sourceAcc
            ? `انتقال از ${sourceAcc.bankName}: ${tx.description || ''}`.trim()
            : tx.description || 'انتقال وجه ورودی',
          partyName,
          debit: Number(tx.amount) || 0,
          credit: 0
        });
      }
    }

    // 3. Check clearing and post-clearing bounce entries tied to this bank/cash account
    for (const chk of checks) {
      const targetBankId = chk.bankAccountId || chk.metadata?.bankAccountId;
      if (targetBankId !== account.id) continue;

      const checkRef = chk.checkNumber || chk.id.slice(0, 8);
      const clrEntries = accountingEntries.filter(
        entry =>
          entry.referenceId === chk.id &&
          entry.documentNumber?.startsWith('DOC-CHK-CLR-') &&
          entry.accountCode?.startsWith('101')
      );

      if (clrEntries.length > 0) {
        for (const entry of clrEntries) {
          rawMovements.push({
            id: `chk-clr-${entry.id}`,
            date: entry.date,
            sortKey: `1000-${entry.created_at || entry.date}-${entry.id}`,
            documentNumber: entry.documentNumber,
            eventType: chk.type === 'receivable' ? 'وصول چک دریافتی' : 'پاس شدن چک پرداختی',
            description: entry.description,
            partyName: chk.clientName || (chk.clientId ? clientNameMap.get(chk.clientId) : undefined) || '—',
            debit: Number(entry.debit) || 0,
            credit: Number(entry.credit) || 0
          });
        }
      } else if (chk.status === 'cleared') {
        rawMovements.push({
          id: `chk-clr-fallback-${chk.id}`,
          date: chk.dueDate || chk.issueDate,
          sortKey: `1000-${chk.dueDate || chk.issueDate}-${chk.id}`,
          documentNumber: `DOC-CHK-CLR-${checkRef}`,
          eventType: chk.type === 'receivable' ? 'وصول چک دریافتی' : 'پاس شدن چک پرداختی',
          description: `چک شماره ${chk.checkNumber} (${chk.bankName})`,
          partyName: chk.clientName || (chk.clientId ? clientNameMap.get(chk.clientId) : undefined) || '—',
          debit: chk.type === 'receivable' ? Number(chk.amount) || 0 : 0,
          credit: chk.type === 'payable' ? Number(chk.amount) || 0 : 0
        });
      }

      const bounceAfterClrEntries = accountingEntries.filter(
        entry =>
          entry.referenceId === chk.id &&
          entry.documentNumber?.startsWith('DOC-CHK-RETURN-CLR-') &&
          entry.accountCode?.startsWith('101')
      );
      for (const entry of bounceAfterClrEntries) {
        rawMovements.push({
          id: `chk-ret-${entry.id}`,
          date: entry.date,
          sortKey: `1000-${entry.created_at || entry.date}-${entry.id}`,
          documentNumber: entry.documentNumber,
          eventType: 'برگشت چک پس از وصول',
          description: entry.description,
          partyName: chk.clientName || (chk.clientId ? clientNameMap.get(chk.clientId) : undefined) || '—',
          debit: Number(entry.debit) || 0,
          credit: Number(entry.credit) || 0
        });
      }
    }

    // 4. Direct tafsili ledger entries tagged to this bank/fund not already covered by transactions/opening/checks
    for (const entry of accountingEntries) {
      if (
        entry.tafsiliCode === account.id &&
        entry.tafsiliType === 'bank_fund' &&
        !entry.documentNumber?.startsWith('DOC-OPN-BNK-') &&
        !entry.documentNumber?.startsWith('DOC-TX-') &&
        !entry.documentNumber?.startsWith('DOC-CHK-') &&
        !(entry.documentNumber?.startsWith('DOC-INV-') && entry.referenceId && coveredInvoiceTxIds.has(entry.referenceId))
      ) {
        rawMovements.push({
          id: `gl-${entry.id}`,
          date: entry.date,
          sortKey: `1000-${entry.created_at || entry.date}-${entry.id}`,
          documentNumber: entry.documentNumber,
          eventType: 'سند حسابداری تفصیلی',
          description: entry.description,
          partyName: entry.clientName || (entry.clientId ? clientNameMap.get(entry.clientId) : undefined) || '—',
          debit: Number(entry.debit) || 0,
          credit: Number(entry.credit) || 0
        });
      }
    }

    rawMovements.sort((a, b) => a.sortKey.localeCompare(b.sortKey));

    let running = 0;
    let totalDebit = 0;
    let totalCredit = 0;
    const rows: BankCardexRow[] = rawMovements.map(item => {
      totalDebit += item.debit;
      totalCredit += item.credit;
      running += item.debit - item.credit;
      return {
        ...item,
        runningBalance: running
      };
    });

    const recordedBalance = Number(account.balance) || 0;
    const openingDiff = recordedBalance - running;

    return {
      rows,
      totalDebit,
      totalCredit,
      computedBalance: running,
      openingDiff
    };
  }, [selectedCardexAccount, accountingEntries, transactions, checks, bankAccounts, clientNameMap]);

  const filteredCardexRows = useMemo(() => {
    const query = cardexSearch.trim().toLowerCase();
    return cardexData.rows.filter(row => {
      if (cardexDirection === 'debit' && row.debit <= 0) return false;
      if (cardexDirection === 'credit' && row.credit <= 0) return false;
      if (!query) return true;
      return (
        row.description.toLowerCase().includes(query) ||
        row.documentNumber.toLowerCase().includes(query) ||
        row.eventType.toLowerCase().includes(query) ||
        row.partyName.toLowerCase().includes(query) ||
        row.date.toLowerCase().includes(query)
      );
    });
  }, [cardexData.rows, cardexSearch, cardexDirection]);

  const openCardex = (account: BankAccount) => {
    setSelectedCardexAccount(account);
    setCardexSearch('');
    setCardexDirection('all');
  };

  return (
    <div className="space-y-6" id="banks-module">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-[var(--habino-ink)]">صندوق و حساب‌های بانکی</h2>
          <p className="text-sm text-[var(--habino-ink-muted)]">مدیریت موجودی نقد صندوق‌ها و مانده حساب‌های بانکی به همراه کارتکس تفصیلی</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => openAccountModal('cash')}
            className="flex items-center gap-2 px-4 py-2.5 bg-[var(--habino-accent)] hover:bg-[var(--habino-accent-hover)] text-[var(--habino-accent-contrast)] rounded-xl text-sm font-medium shadow-xs cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            افزودن صندوق
          </button>
          <button
            type="button"
            onClick={() => openAccountModal('bank')}
            className="flex items-center gap-2 px-4 py-2.5 bg-[var(--habino-accent)] hover:bg-[var(--habino-accent-hover)] text-[var(--habino-accent-contrast)] rounded-xl text-sm font-medium shadow-xs cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            افزودن حساب بانکی
          </button>
        </div>
      </div>

      {actionError && (
        <div role="alert" className="flex items-center justify-between gap-2 text-xs text-rose-800 bg-rose-50 border border-rose-200 rounded-2xl p-3">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{actionError}</span>
          </div>
          <button type="button" onClick={() => setActionError(null)} className="text-rose-500 hover:text-rose-700 p-1">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-bold text-[var(--habino-ink)] flex items-center gap-2"><Wallet className="w-4 h-4 text-[var(--habino-accent)]" />صندوق‌ها</h3>
          <span className="text-xs font-bold text-[var(--habino-accent)] tabular-nums">جمع موجودی: {formatCurrency(totalCash, settings.currency)}</span>
        </div>
        {cashAccounts.length === 0 ? (
          <div className="p-5 bg-[var(--habino-surface)] border border-[var(--habino-border)] rounded-2xl text-sm text-[var(--habino-ink-muted)]">
            هنوز صندوقی ثبت نشده است. برای ثبت وجه نقد در دسترس، «افزودن صندوق» را انتخاب کنید.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {cashAccounts.map(account => (
              <div key={account.id} className="habino-cash-card relative space-y-4 overflow-hidden rounded-3xl p-6">
                <div className="flex justify-between items-start">
                  <div className="flex items-center gap-2">
                    <Wallet className="w-6 h-6 text-[var(--habino-accent)]" />
                    <span className="bank-card-ink font-bold text-base">{account.bankName}</span>
                  </div>
                  <div className="flex items-center gap-1">
                    <button type="button" onClick={() => openEditModal(account)} className="bank-card-muted hover:opacity-70 p-1 cursor-pointer" title="ویرایش صندوق">
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button type="button" onClick={() => handleDeleteAccount(account.id)} className="bank-card-muted hover:text-rose-600 p-1 cursor-pointer" title="حذف صندوق">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                <div className="pt-2">
                  <p className="bank-card-muted text-xs">نوع دارایی</p>
                  <p className="bank-card-ink font-bold text-lg">وجه نقد صندوق</p>
                  <p className="bank-card-muted mt-1 text-[11px]">
                    حساب دفتر کل: {account.accountCode || '10101'} - {account.accountTitle || 'صندوق ریالی و وجوه نقد'}
                  </p>
                </div>
                <div className="flex justify-between items-end pt-2 border-t border-black/10 text-xs">
                  <div>
                    <span className="bank-card-muted block">مسئول صندوق:</span>
                    <span className="bank-card-ink font-medium">{account.holderName || '—'}</span>
                  </div>
                  <div className="text-left">
                    <span className="bank-card-muted block">موجودی:</span>
                    <span className="bank-card-balance font-bold text-sm tabular-nums">{formatCurrency(account.balance, settings.currency)}</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => openCardex(account)}
                  className="bank-card-action w-full py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer border"
                >
                  <BookOpen className="w-3.5 h-3.5 text-[var(--habino-accent)]" />
                  <span>مشاهده کارتکس و گردش حساب</span>
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-bold text-[var(--habino-ink)] flex items-center gap-2"><Landmark className="w-4 h-4 text-[var(--habino-accent)]" />حساب‌های بانکی</h3>
          <span className="text-xs font-bold text-[var(--habino-accent)] tabular-nums">جمع مانده: {formatCurrency(totalBank, settings.currency)}</span>
        </div>
        {bankAccountsList.length === 0 ? (
          <div className="p-5 bg-[var(--habino-surface)] border border-[var(--habino-border)] rounded-2xl text-sm text-[var(--habino-ink-muted)]">
            هنوز حساب بانکی ثبت نشده است. حساب‌های بانکی و کارتخوان‌ها را از «افزودن حساب بانکی» اضافه کنید.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {bankAccountsList.map(account => (
              <div key={account.id} className="habino-bank-card relative space-y-4 overflow-hidden rounded-3xl p-6">
                <div className="flex justify-between items-start">
                  <div className="flex items-center gap-2">
                    <BankLogo bankName={account.bankName} />
                    <span className="bank-card-ink font-bold text-base">{account.bankName}</span>
                  </div>
                  <div className="flex items-center gap-1">
                    <button type="button" onClick={() => openEditModal(account)} className="bank-card-muted hover:opacity-70 p-1 cursor-pointer" title="ویرایش حساب">
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button type="button" onClick={() => handleDeleteAccount(account.id)} className="bank-card-muted hover:text-rose-600 p-1 cursor-pointer" title="حذف حساب">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                <div className="pt-2">
                  <p className="bank-card-muted text-xs">شماره کارت / حساب</p>
                  <p className="bank-card-ink font-mono text-lg tracking-widest font-bold tabular-nums">{account.cardNumber || account.accountNumber || '—'}</p>
                  <p className="bank-card-muted mt-1 text-[11px]">
                    حساب دفتر کل: {account.accountCode || '10102'} - {account.accountTitle || 'بانک‌ها و حساب‌های جاری ریالی'}
                  </p>
                </div>
                <div className="flex justify-between items-end pt-2 border-t border-black/10 text-xs">
                  <div>
                    <span className="bank-card-muted block">صاحب حساب:</span>
                    <span className="bank-card-ink font-medium">{account.holderName || '—'}</span>
                  </div>
                  <div className="text-left">
                    <span className="bank-card-muted block">موجودی:</span>
                    <span className="bank-card-balance font-bold text-sm tabular-nums">{formatCurrency(account.balance, settings.currency)}</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => openCardex(account)}
                  className="bank-card-action w-full py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer border"
                >
                  <BookOpen className="w-3.5 h-3.5 text-[var(--habino-accent)]" />
                  <span>مشاهده کارتکس و گردش حساب</span>
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Bank & Cash Tafsili Cardex Modal */}
      {selectedCardexAccount && (
        <ModalPortal onClose={() => setSelectedCardexAccount(null)}>
          <div role="dialog" aria-modal="true" aria-labelledby="banks-cardex-title" className="habino-cardex-modal w-full max-w-5xl max-h-[90vh] flex flex-col overflow-hidden rounded-3xl border border-[var(--habino-border)] bg-[var(--habino-surface)] text-[var(--habino-ink)] shadow-2xl">
            <div className="habino-cardex-header bg-[var(--habino-surface-secondary)] p-5 border-b flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                {selectedCardexAccount.accountType === 'cash'
                  ? <div className="p-2.5 rounded-2xl bg-[var(--habino-accent-soft)] text-[var(--habino-accent)]"><Wallet className="w-5 h-5" /></div>
                  : <BankLogo bankName={selectedCardexAccount.bankName} />}
                <div>
                  <h3 id="banks-cardex-title" className="font-bold text-base text-[var(--habino-ink)]">
                    کارتکس حساب تفصیلی: {selectedCardexAccount.bankName}
                  </h3>
                  <p className="text-xs text-[var(--habino-ink-muted)] mt-0.5">
                    کد معین:                     <span className="font-mono font-bold text-[var(--habino-ink)]">{selectedCardexAccount.accountCode || (selectedCardexAccount.accountType === 'cash' ? '10101' : '10102')}</span>
                    {selectedCardexAccount.accountNumber ? ` | شماره حساب: ${selectedCardexAccount.accountNumber}` : ''}
                    {selectedCardexAccount.holderName ? ` | دارنده: ${selectedCardexAccount.holderName}` : ''}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 self-end sm:self-auto">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-3 py-2 rounded-xl border border-[var(--habino-border)] bg-[var(--habino-surface)] hover:bg-[var(--habino-accent-soft)] text-[var(--habino-ink)] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>چاپ کارتکس</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedCardexAccount(null)}
                  className="p-2 rounded-xl hover:bg-[var(--habino-accent-soft)] text-[var(--habino-ink-muted)] cursor-pointer"
                  aria-label="بستن کارتکس"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Summary KPI Strip */}
            <div className="habino-cardex-kpis bg-[var(--habino-surface-secondary)] grid grid-cols-2 lg:grid-cols-4 gap-3 p-4 border-b">
              <div className="habino-cardex-kpi bg-[var(--habino-surface)] p-3 rounded-2xl border">
                <span className="text-[11px] text-[var(--habino-ink-muted)] block">جمع واریزی‌ها (بدهکار)</span>
                <span className="text-sm font-bold text-[var(--habino-accent)] tabular-nums mt-1 block">
                  {formatCurrency(cardexData.totalDebit, settings.currency)}
                </span>
              </div>
              <div className="habino-cardex-kpi bg-[var(--habino-surface)] p-3 rounded-2xl border">
                <span className="text-[11px] text-[var(--habino-ink-muted)] block">جمع برداشت‌ها (بستانکار)</span>
                <span className="text-sm font-bold text-[var(--habino-chart-secondary)] tabular-nums mt-1 block">
                  {formatCurrency(cardexData.totalCredit, settings.currency)}
                </span>
              </div>
              <div className="habino-cardex-kpi bg-[var(--habino-surface)] p-3 rounded-2xl border">
                <span className="text-[11px] text-[var(--habino-ink-muted)] block">مانده فعلی حساب</span>
                <span className="text-sm font-bold text-[var(--habino-ink)] tabular-nums mt-1 block">
                  {formatCurrency(selectedCardexAccount.balance, settings.currency)}
                </span>
              </div>
              <div className="habino-cardex-kpi bg-[var(--habino-surface)] p-3 rounded-2xl border">
                <span className="text-[11px] text-[var(--habino-ink-muted)] block">تعداد ردیف‌های گردش</span>
                <span className="text-sm font-bold text-[var(--habino-accent)] tabular-nums mt-1 block">
                  {cardexData.rows.length.toLocaleString('fa-IR')} گردش
                </span>
              </div>
            </div>

            {/* Search & Direction Filter Bar */}
            <div className="habino-cardex-filters bg-[var(--habino-surface-secondary)] px-4 py-3 border-b flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="relative flex-1 max-w-md">
                <Search className="w-4 h-4 text-slate-400 absolute right-3 top-2.5" />
                <input
                  type="text"
                  value={cardexSearch}
                  onChange={e => setCardexSearch(e.target.value)}
                  placeholder="جستجو بر اساس شرح، شماره سند، طرف حساب یا تاریخ..."
                  className="w-full pr-9 pl-3 py-2 bg-white border border-slate-200 rounded-xl text-xs focus:outline-hidden focus:border-blue-500"
                />
              </div>

              <div className="flex items-center gap-1.5 text-xs">
                <button
                  type="button"
                  onClick={() => setCardexDirection('all')}
                  aria-pressed={cardexDirection === 'all'}
                  className={`habino-cardex-filter px-3 py-1.5 rounded-xl font-semibold border cursor-pointer ${
                    cardexDirection === 'all'
                      ? ''
                      : 'bg-[var(--habino-surface)] text-[var(--habino-ink-muted)] border-[var(--habino-border)] hover:bg-[var(--habino-accent-soft)]'
                  }`}
                >
                  همه گردش‌ها
                </button>
                <button
                  type="button"
                  onClick={() => setCardexDirection('debit')}
                  aria-pressed={cardexDirection === 'debit'}
                  className={`habino-cardex-filter px-3 py-1.5 rounded-xl font-semibold border flex items-center gap-1 cursor-pointer ${
                    cardexDirection === 'debit'
                      ? ''
                      : 'bg-[var(--habino-surface)] text-[var(--habino-ink-muted)] border-[var(--habino-border)] hover:bg-[var(--habino-accent-soft)]'
                  }`}
                >
                  <ArrowDownLeft className="w-3.5 h-3.5" />
                  <span>واریز</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCardexDirection('credit')}
                  aria-pressed={cardexDirection === 'credit'}
                  className={`habino-cardex-filter px-3 py-1.5 rounded-xl font-semibold border flex items-center gap-1 cursor-pointer ${
                    cardexDirection === 'credit'
                      ? ''
                      : 'bg-[var(--habino-surface)] text-[var(--habino-ink-muted)] border-[var(--habino-border)] hover:bg-[var(--habino-accent-soft)]'
                  }`}
                >
                  <ArrowUpRight className="w-3.5 h-3.5" />
                  <span>برداشت</span>
                </button>
              </div>
            </div>

            {/* Cardex Ledger Table */}
            <div className="flex-1 overflow-auto p-4">
              {Math.abs(cardexData.openingDiff) > 0.01 && (
                <div className="mb-3 p-3 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>
                    اختلاف مانده پایه ثبت‌نشده در ردیف‌ها: <strong className="tabular-nums">{formatCurrency(cardexData.openingDiff, settings.currency)}</strong> (ناشی از مانده اولیه پیشین یا ویرایش دستی خارج از سند).
                  </span>
                </div>
              )}

              {filteredCardexRows.length === 0 ? (
                <div className="p-10 text-center text-slate-500 text-sm bg-slate-50 rounded-2xl border border-slate-200">
                  گردش مالی منطبق با فیلتر برای این حساب ثبت نشده است.
                </div>
              ) : (
                <div className="overflow-x-auto border border-slate-200 rounded-2xl">
                  <table className="w-full text-right text-xs">
                    <thead className="bg-slate-100 text-slate-700 border-b border-slate-200">
                      <tr>
                        <th className="p-3 font-bold">#</th>
                        <th className="p-3 font-bold">تاریخ</th>
                        <th className="p-3 font-bold">شماره سند</th>
                        <th className="p-3 font-bold">نوع رویداد</th>
                        <th className="p-3 font-bold">شرح / طرف حساب</th>
                        <th className="p-3 font-bold text-left">واریز (بدهکار)</th>
                        <th className="p-3 font-bold text-left">برداشت (بستانکار)</th>
                        <th className="p-3 font-bold text-left">مانده لحظه‌ای</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredCardexRows.map((row, idx) => (
                        <tr key={row.id} className="hover:bg-slate-50/80">
                          <td className="p-3 text-slate-400 tabular-nums">{(idx + 1).toLocaleString('fa-IR')}</td>
                          <td className="p-3 font-mono text-slate-700 whitespace-nowrap">{row.date}</td>
                          <td className="p-3 font-mono text-[11px] text-slate-600 whitespace-nowrap">{row.documentNumber}</td>
                          <td className="p-3 whitespace-nowrap">
                            <span className={`inline-block px-2 py-0.5 rounded-md text-[11px] font-semibold border ${
                              row.debit > 0
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : 'bg-rose-50 text-rose-800 border-rose-200'
                            }`}>
                              {row.eventType}
                            </span>
                          </td>
                          <td className="p-3 text-slate-800">
                            <div className="font-medium">{row.description}</div>
                            {row.partyName !== '—' && (
                              <div className="text-[11px] text-slate-500 mt-0.5">طرف حساب: {row.partyName}</div>
                            )}
                          </td>
                          <td className="p-3 text-left font-mono font-bold text-emerald-700 tabular-nums whitespace-nowrap">
                            {row.debit > 0 ? formatCurrency(row.debit, settings.currency) : '—'}
                          </td>
                          <td className="p-3 text-left font-mono font-bold text-rose-700 tabular-nums whitespace-nowrap">
                            {row.credit > 0 ? formatCurrency(row.credit, settings.currency) : '—'}
                          </td>
                          <td className="p-3 text-left font-mono font-bold text-slate-900 tabular-nums whitespace-nowrap">
                            {formatCurrency(row.runningBalance, settings.currency)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </ModalPortal>
      )}

      {showModal && (
        <ModalPortal onClose={() => setShowModal(false)} className="fixed inset-0 z-[90] flex items-center justify-center overflow-hidden bg-slate-900/50 p-3 sm:p-5 backdrop-blur-xs">
          <div role="dialog" aria-modal="true" aria-labelledby="bank-account-form-title" className="habino-cardex-modal rounded-2xl max-w-xl w-full max-h-[92dvh] overflow-y-auto overflow-x-hidden overscroll-contain p-4 sm:p-5 space-y-3 shadow-2xl my-auto">
            <h3 id="bank-account-form-title" className="text-base font-bold text-[var(--habino-ink)] border-b border-[var(--habino-border)] pb-2.5">
              {editingAccount
                ? `ویرایش ${accountType === 'cash' ? 'صندوق' : 'حساب بانکی'}`
                : `افزودن ${accountType === 'cash' ? 'صندوق جدید' : 'حساب بانکی جدید'}`}
            </h3>
            <form onSubmit={handleSubmit} className="space-y-2.5 text-xs">
              {!editingAccount && (
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" onClick={() => { setAccountType('cash'); setAccountCode('10101'); setBankName('صندوق اصلی'); }} aria-pressed={accountType === 'cash'} className={`p-2 rounded-xl border font-bold ${accountType === 'cash' ? 'border-[var(--habino-accent)] bg-[var(--habino-accent-soft)] text-[var(--habino-accent)]' : 'border-[var(--habino-border)] text-[var(--habino-ink-muted)]'}`}>صندوق نقدی</button>
                  <button type="button" onClick={() => { setAccountType('bank'); setAccountCode('10102'); setBankName('بانک سامان'); }} aria-pressed={accountType === 'bank'} className={`p-2 rounded-xl border font-bold ${accountType === 'bank' ? 'border-[var(--habino-accent)] bg-[var(--habino-accent-soft)] text-[var(--habino-accent)]' : 'border-[var(--habino-border)] text-[var(--habino-ink-muted)]'}`}>حساب بانکی</button>
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="font-semibold text-slate-600 block mb-1">{accountType === 'cash' ? 'نام صندوق *' : 'نام بانک *'}</label>
                  <input
                    type="text"
                    required
                    value={bankName}
                    onChange={e => setBankName(e.target.value)}
                    className="w-full p-2 bg-slate-50 border rounded-xl"
                  />
                </div>

                <div>
                  <label className="font-semibold text-slate-600 block mb-1">حساب معین دفتر کل *</label>
                  <select
                    required
                    value={accountCode}
                    onChange={event => setAccountCode(event.target.value)}
                    className="w-full p-2 bg-slate-50 border rounded-xl"
                  >
                    {cashAndBankAccounts
                      .filter(account =>
                        accountType === 'cash'
                          ? account.code !== '10102' && account.code !== '10104'
                          : account.code !== '10101'
                      )
                      .map(account => (
                      <option key={account.code} value={account.code}>
                        {account.code} - {account.title}
                      </option>
                      ))}
                  </select>
                </div>
              </div>

              {accountType === 'bank' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="font-semibold text-slate-600 block mb-1">شماره حساب *</label>
                    <input type="text" required value={accountNumber} onChange={e => setAccountNumber(e.target.value)} className="w-full p-2 bg-slate-50 border rounded-xl font-mono" />
                  </div>
                  <div>
                    <label className="font-semibold text-slate-600 block mb-1">شماره کارت (۱۶ رقم)</label>
                    <input type="text" value={cardNumber} onChange={e => setCardNumber(e.target.value)} placeholder="6037-...." className="w-full p-2 bg-slate-50 border rounded-xl font-mono" />
                  </div>
                </div>
              )}

              <div>
                <label className="font-semibold text-slate-600 block mb-1">{accountType === 'cash' ? 'مسئول صندوق' : 'صاحب حساب'}</label>
                <input
                  type="text"
                  value={holderName}
                  onChange={e => setHolderName(e.target.value)}
                  required
                  className="w-full p-2.5 bg-slate-50 border rounded-xl"
                />
                <p className="text-[10px] text-slate-500 mt-1">
                  نام مسئول / دارنده را ثبت کنید (فارسی یا انگلیسی). به صورت پیش‌فرض نام صاحب کسب‌وکار از تنظیمات وارد می‌شود و قابل تغییر است.
                </p>
              </div>

              {isOpeningPeriod ? (
                <div className="space-y-3 pt-1">
                  <div>
                    <label className="font-semibold text-slate-600 block mb-1">مانده {accountType === 'cash' ? 'صندوق' : 'حساب'} در اول دوره</label>
                    <input type="number" min="0" value={balance || ''} onChange={e => setBalance(Number(e.target.value))} placeholder="۰" className="w-full p-2.5 bg-slate-50 border rounded-xl" />
                  </div>

                  {Number(balance) > 0 && (
                    <div className="p-3 rounded-2xl bg-[var(--habino-surface-secondary)] border border-[var(--habino-border)] space-y-2.5">
                      <label className="font-bold text-slate-800 block">منشأ موجودی اول دوره در دفتر کل:</label>
                      <div className="space-y-1.5">
                        <label className={`flex items-start gap-2 p-2 rounded-xl border cursor-pointer ${openingSourceMode === 'partner_capital' ? 'border-emerald-500 bg-emerald-50/70' : 'border-slate-200 bg-white'}`}>
                          <input
                            type="radio"
                            name="openingSourceMode"
                            checked={openingSourceMode === 'partner_capital'}
                            onChange={() => setOpeningSourceMode('partner_capital')}
                            className="mt-0.5"
                          />
                          <div>
                            <span className="font-bold text-slate-900 block">آورده مستقیم سرمایه شریک / مالک (۳۰۱۰۱)</span>
                            <span className="text-[10px] text-slate-500">برای کسب‌وکار تازه تأسیس؛ هم‌زمان حساب سرمایه شریک بستانکار و دفتر سهامداران/شرکا به‌روز می‌شود.</span>
                          </div>
                        </label>
                        <label className={`flex items-start gap-2 p-2 rounded-xl border cursor-pointer ${openingSourceMode === 'partner_current' ? 'border-blue-500 bg-blue-50/70' : 'border-slate-200 bg-white'}`}>
                          <input
                            type="radio"
                            name="openingSourceMode"
                            checked={openingSourceMode === 'partner_current'}
                            onChange={() => setOpeningSourceMode('partner_current')}
                            className="mt-0.5"
                          />
                          <div>
                            <span className="font-bold text-slate-900 block">واریز اولیه به حساب جاری شرکا (۳۰۱۰۲)</span>
                            <span className="text-[10px] text-slate-500">مبلغ به عنوان طلب شریک در حساب جاری شرکا ثبت می‌شود و جزء سرمایه ثبتی نیست.</span>
                          </div>
                        </label>
                        <label className={`flex items-start gap-2 p-2 rounded-xl border cursor-pointer ${openingSourceMode === 'opening_balance' ? 'border-amber-500 bg-amber-50/70' : 'border-slate-200 bg-white'}`}>
                          <input
                            type="radio"
                            name="openingSourceMode"
                            checked={openingSourceMode === 'opening_balance'}
                            onChange={() => setOpeningSourceMode('opening_balance')}
                            className="mt-0.5"
                          />
                          <div>
                            <span className="font-bold text-slate-900 block">مانده انتقالی از دوره قبل (تراز افتتاحیه ۳۰۱۰۳)</span>
                            <span className="text-[10px] text-slate-500">حساب واسط دوره قبل؛ پیش از اتمام عملیات اول دوره از بخش «سرمایه شرکا» طبقه‌بندی می‌شود.</span>
                          </div>
                        </label>
                      </div>

                      {(openingSourceMode === 'partner_capital' || openingSourceMode === 'partner_current') && (
                        <div className="pt-1 space-y-2 border-t border-slate-200">
                          <div>
                            <label className="font-semibold text-slate-700 block mb-1">انتخاب شریک / مالک *</label>
                            <select
                              value={selectedPartnerCode}
                              onChange={e => setSelectedPartnerCode(e.target.value)}
                              className="w-full p-2 bg-white border border-slate-300 rounded-xl"
                            >
                              <option value="">
                                {tenantPartners.length === 0
                                  ? 'هنوز شریکی تعریف نشده است — از کادر زیر شریک را اضافه کنید'
                                  : '-- انتخاب شریک --'}
                              </option>
                              {tenantPartners.map(partner => (
                                <option key={partner.code} value={partner.code}>
                                  {partner.code} - {partner.title}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className={`flex flex-col sm:flex-row gap-2 rounded-xl ${tenantPartners.length === 0 ? 'p-2 border border-amber-300 bg-amber-50/60' : ''}`}>
                            <input
                              ref={newPartnerInputRef}
                              type="text"
                              value={newPartnerName}
                              onChange={e => {
                                setNewPartnerName(e.target.value);
                                setPartnerQuickError(null);
                                setPartnerQuickSuccess(null);
                              }}
                              onKeyDown={e => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  handleQuickAddPartner();
                                }
                              }}
                              placeholder="نام شریک جدید برای افزودن سریع..."
                              className="flex-1 min-h-[42px] p-2 bg-white border border-slate-300 rounded-xl"
                            />
                            <button
                              type="button"
                              onClick={handleQuickAddPartner}
                              className="min-h-[42px] px-3 py-2 bg-[var(--habino-accent)] hover:bg-[var(--habino-accent-hover)] text-[var(--habino-accent-contrast)] rounded-xl font-medium flex items-center justify-center gap-1 shrink-0 cursor-pointer"
                            >
                              <UserPlus className="w-3.5 h-3.5" />
                              افزودن شریک
                            </button>
                          </div>
                          {partnerQuickError && (
                            <p role="alert" className="text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
                              {partnerQuickError}
                            </p>
                          )}
                          {partnerQuickSuccess && (
                            <p role="status" className="text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2">
                              {partnerQuickSuccess}
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-xs leading-relaxed text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-3">
                  مانده اولیه پس از اتمام اول دوره قابل تغییر نیست؛ گردش جدید {accountType === 'cash' ? 'صندوق' : 'بانک'} باید با سند دریافت، پرداخت یا انتقال ثبت شود.
                </p>
              )}

              {formError && (
                <div role="alert" className="flex items-start gap-2 text-rose-700 bg-rose-50 border border-rose-200 rounded-xl p-2.5">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-4 border-t">
                <button
                  type="button"
                  data-modal-close
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2 text-slate-500 hover:bg-slate-100 rounded-xl"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-[var(--habino-accent)] hover:bg-[var(--habino-accent-hover)] text-[var(--habino-accent-contrast)] rounded-xl font-medium"
                >
                  {editingAccount ? 'ذخیره تغییرات' : 'افزودن حساب'}
                </button>
              </div>
            </form>
          </div>
        </ModalPortal>
      )}
    </div>
  );
};
