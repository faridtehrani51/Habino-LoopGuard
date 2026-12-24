import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ModalPortal } from './common/ModalPortal';
import { ConfirmDialog } from './common/ConfirmDialog';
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
import { buildBankAccountCardex } from '../lib/bankCardexEngine';
import {
  Plus,
  Trash2,
  Pencil,
  Copy,
  Check,
  Landmark,
  Wallet,
  AlertCircle,
  BookOpen,
  X,
  Search,
  Printer,
  ArrowDownLeft,
  ArrowUpRight,
  UserPlus,
  List,
  LayoutGrid,
  ArrowUpDown
} from 'lucide-react';
import { BankLogo } from './common/BankLogo';
import { FieldHelpTooltip } from './common/FieldHelpTooltip';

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
    impersonationSession,
    canAccessModule,
    canMutateData,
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
  const [accountPendingDelete, setAccountPendingDelete] = useState<BankAccount | null>(null);
  const [isDeletingAccount, setIsDeletingAccount] = useState(false);
  const [isSavingAccount, setIsSavingAccount] = useState(false);
  const [copiedAccountId, setCopiedAccountId] = useState<string | null>(null);
  const [accountTypeFilter, setAccountTypeFilter] = useState<'all' | 'cash' | 'bank'>('all');
  const [accountSearch, setAccountSearch] = useState('');
  const [sortBy, setSortBy] = useState<'balance_desc' | 'balance_asc' | 'name_asc' | 'code_asc'>('balance_desc');
  const [viewMode, setViewMode] = useState<'list' | 'cards'>(() => {
    try {
      const saved = window.localStorage.getItem('habino_banks_view_mode');
      return saved === 'cards' ? 'cards' : 'list';
    } catch {
      return 'list';
    }
  });

  useEffect(() => {
    try {
      window.localStorage.setItem('habino_banks_view_mode', viewMode);
    } catch {
      // ignore storage quota or privacy restrictions
    }
  }, [viewMode]);

  const [selectedCardexAccount, setSelectedCardexAccount] = useState<BankAccount | null>(null);
  const [cardexSearch, setCardexSearch] = useState('');
  const [cardexDirection, setCardexDirection] = useState<'all' | 'debit' | 'credit'>('all');
  const bankModuleAccess = canAccessModule('banks');
  const canCreateAccounts = bankModuleAccess.allowed && canMutateData('create').allowed;
  const canUpdateAccounts = bankModuleAccess.allowed && canMutateData('update').allowed;
  const canDeleteAccounts = bankModuleAccess.allowed && canMutateData('delete').allowed;

  useEffect(() => {
    if (!copiedAccountId) return;
    const timeoutId = window.setTimeout(() => setCopiedAccountId(null), 1800);
    return () => window.clearTimeout(timeoutId);
  }, [copiedAccountId]);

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
    if (isSavingAccount) return;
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

    setIsSavingAccount(true);
    setFormError(null);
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
    } finally {
      setIsSavingAccount(false);
    }
  };

  const cashAccounts = bankAccounts.filter(account => account.accountType === 'cash');
  const bankAccountsList = bankAccounts.filter(account => account.accountType !== 'cash');
  const totalCash = cashAccounts.reduce((total, account) => total + (Number(account.balance) || 0), 0);
  const totalBank = bankAccountsList.reduce((total, account) => total + (Number(account.balance) || 0), 0);
  const normalizedAccountSearch = accountSearch.trim().toLocaleLowerCase();
  const matchesAccountSearch = (account: BankAccount) => !normalizedAccountSearch || [
    account.bankName,
    account.accountCode,
    account.accountNumber,
    account.cardNumber,
    account.holderName
  ].some(value => value?.toLocaleLowerCase().includes(normalizedAccountSearch));
  const visibleCashAccounts = accountTypeFilter === 'bank' ? [] : cashAccounts.filter(matchesAccountSearch);
  const visibleBankAccounts = accountTypeFilter === 'cash' ? [] : bankAccountsList.filter(matchesAccountSearch);
  const visibleAccounts = useMemo(() => {
    const list = [...visibleCashAccounts, ...visibleBankAccounts];
    list.sort((a, b) => {
      switch (sortBy) {
        case 'balance_asc':
          return (Number(a.balance) || 0) - (Number(b.balance) || 0);
        case 'name_asc':
          return (a.bankName || '').localeCompare(b.bankName || '', 'fa');
        case 'code_asc':
          return (a.accountCode || '').localeCompare(b.accountCode || '', 'en');
        case 'balance_desc':
        default:
          return (Number(b.balance) || 0) - (Number(a.balance) || 0);
      }
    });
    return list;
  }, [visibleCashAccounts, visibleBankAccounts, sortBy]);
  const hasAnyAccounts = cashAccounts.length + bankAccountsList.length > 0;
  const isFiltered = accountTypeFilter !== 'all' || normalizedAccountSearch.length > 0;
  const visibleTotalBalance = visibleAccounts.reduce((total, account) => total + (Number(account.balance) || 0), 0);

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

  const handleDeleteAccount = async () => {
    if (!accountPendingDelete) return;
    if (!canDeleteAccounts || impersonationSession?.readOnly) {
      setActionError(canMutateData('delete').reasonFa || 'حذف حساب در این نشست مجاز نیست.');
      return;
    }
    setActionError(null);
    setIsDeletingAccount(true);
    try {
      await deleteBankAccount(accountPendingDelete.id);
      setAccountPendingDelete(null);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : String(error));
    } finally {
      setIsDeletingAccount(false);
    }
  };

  const handleCopyAccountNumber = async (account: BankAccount) => {
    const value = account.cardNumber || account.accountNumber;
    if (!value) return;
    if (!navigator.clipboard?.writeText) {
      setActionError('امکان کپی شماره در این مرورگر فراهم نیست.');
      return;
    }
    try {
      await navigator.clipboard.writeText(value);
      setActionError(null);
      setCopiedAccountId(account.id);
    } catch (error) {
      setActionError(`کپی شماره انجام نشد: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  const cardexData = useMemo(() => {
    if (!selectedCardexAccount) {
      return {
        rows: [],
        totalDebit: 0,
        totalCredit: 0,
        computedBalance: 0,
        openingDiff: 0
      };
    }
    return buildBankAccountCardex(selectedCardexAccount, {
      transactions,
      accountingEntries,
      checks,
      bankAccounts,
      clients
    });
  }, [selectedCardexAccount, accountingEntries, transactions, checks, bankAccounts, clients]);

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

  const accountInputClass = 'w-full rounded-lg border border-[var(--habino-border)] bg-[var(--habino-surface)] px-3 py-2 text-xs text-[var(--habino-ink)] placeholder:text-[var(--habino-ink-muted)] focus:outline-hidden focus:border-[var(--habino-accent)] focus:ring-2 focus:ring-[var(--habino-accent-soft)]';
  const openingSourceOptionClass = (isSelected: boolean) => `flex items-start gap-2 rounded-lg border p-2 cursor-pointer ${
    isSelected
      ? 'border-[var(--habino-accent)] bg-[var(--habino-accent-soft)] text-[var(--habino-ink)]'
      : 'border-[var(--habino-border)] bg-[var(--habino-surface)] text-[var(--habino-ink-body)]'
  }`;

  if (!bankModuleAccess.allowed) {
    return (
      <div role="alert" className="rounded-2xl border border-[var(--habino-border)] bg-[var(--habino-surface)] p-4 text-sm text-[var(--habino-ink-muted)]" dir="rtl">
        {bankModuleAccess.reasonFa || 'دسترسی به اطلاعات صندوق و بانک برای این حساب مجاز نیست.'}
      </div>
    );
  }

  const renderAccountIdentityIcon = (account: BankAccount) => (
    account.accountType === 'cash' ? (
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] text-[var(--habino-ink-muted)]">
        <Wallet className="h-4 w-4" aria-hidden="true" />
      </span>
    ) : (
      <BankLogo bankName={account.bankName} />
    )
  );

  const renderCopyControl = (account: BankAccount) => {
    const numberValue = account.cardNumber || account.accountNumber;
    if (!numberValue) {
      return <span className="bank-card-muted text-xs">—</span>;
    }
    const isCopied = copiedAccountId === account.id;
    return (
      <div className="flex min-w-0 items-center gap-1">
        <span dir="ltr" className="bank-card-ink truncate font-mono text-xs tabular-nums">
          {numberValue}
        </span>
        <button
          type="button"
          onClick={() => void handleCopyAccountNumber(account)}
          aria-label={copiedAccountId === account.id ? 'شماره حساب کپی شد' : `کپی شماره کارت یا حساب ${account.bankName}`}
          title={isCopied ? 'کپی شد' : 'کپی شماره'}
          className="bank-card-muted shrink-0 rounded-md p-1 transition-colors hover:bg-[var(--habino-surface-secondary)] hover:text-[var(--habino-ink)] cursor-pointer"
        >
          {isCopied ? <Check className="h-3.5 w-3.5 text-[var(--habino-positive)]" /> : <Copy className="h-3.5 w-3.5" />}
        </button>
        {isCopied && (
          <span role="status" className="shrink-0 text-[11px] font-medium text-[var(--habino-positive)]">
            کپی شد
          </span>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4" id="banks-module">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-[var(--habino-ink)]">صندوق و حساب‌های بانکی</h2>
          <p className="mt-0.5 text-xs text-[var(--habino-ink-muted)]">مدیریت یکپارچه صندوق‌ها، حساب‌های بانکی و کارتکس تفصیلی</p>
        </div>
        {canCreateAccounts && (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => openAccountModal('cash')}
              className="flex items-center gap-1.5 rounded-lg border border-[var(--habino-border)] bg-[var(--habino-surface)] px-3 py-2 text-xs font-semibold text-[var(--habino-ink)] transition-colors hover:bg-[var(--habino-surface-secondary)] cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              افزودن صندوق
            </button>
            <button
              type="button"
              onClick={() => openAccountModal('bank')}
              className="flex items-center gap-1.5 rounded-lg bg-[var(--habino-accent)] px-3 py-2 text-xs font-semibold text-[var(--habino-accent-contrast)] transition-colors hover:bg-[var(--habino-accent-hover)] cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              افزودن حساب بانکی
            </button>
          </div>
        )}
      </div>

      <section
        aria-label="خلاصه نقدینگی"
        className="grid grid-cols-1 divide-y divide-[var(--habino-border)] rounded-xl border border-[var(--habino-border)] bg-[var(--habino-surface)] sm:grid-cols-3 sm:divide-y-0 sm:divide-x sm:divide-x-reverse"
      >
        <div className="px-4 py-3">
          <span className="block text-[11px] font-medium text-[var(--habino-ink-muted)]">کل نقدینگی</span>
          <strong className="mt-0.5 block text-lg font-bold tabular-nums text-[var(--habino-ink)]">
            {formatCurrency(totalCash + totalBank, settings.currency)}
          </strong>
        </div>
        <div className="px-4 py-3">
          <span className="block text-[11px] font-medium text-[var(--habino-ink-muted)]">
            صندوق‌ها · {cashAccounts.length.toLocaleString('fa-IR')}
          </span>
          <strong className="mt-0.5 block text-base font-semibold tabular-nums text-[var(--habino-ink)]">
            {formatCurrency(totalCash, settings.currency)}
          </strong>
        </div>
        <div className="px-4 py-3">
          <span className="block text-[11px] font-medium text-[var(--habino-ink-muted)]">
            بانک‌ها · {bankAccountsList.length.toLocaleString('fa-IR')}
          </span>
          <strong className="mt-0.5 block text-base font-semibold tabular-nums text-[var(--habino-ink)]">
            {formatCurrency(totalBank, settings.currency)}
          </strong>
        </div>
      </section>

      <section aria-label="فیلتر حساب‌ها" className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
        <div className="inline-flex w-fit rounded-lg border border-[var(--habino-border)] bg-[var(--habino-surface)] p-0.5" role="group" aria-label="نوع حساب">
          {([
            ['all', 'همه', bankAccounts.length],
            ['cash', 'صندوق‌ها', cashAccounts.length],
            ['bank', 'بانک‌ها', bankAccountsList.length]
          ] as const).map(([filter, label, count]) => (
            <button
              key={filter}
              type="button"
              aria-pressed={accountTypeFilter === filter}
              onClick={() => setAccountTypeFilter(filter)}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                accountTypeFilter === filter
                  ? 'bg-[var(--habino-accent)] text-[var(--habino-accent-contrast)]'
                  : 'text-[var(--habino-ink-muted)] hover:bg-[var(--habino-surface-secondary)] hover:text-[var(--habino-ink)]'
              }`}
            >
              <span>{label}</span>
              <span className={`tabular-nums text-[11px] ${
                accountTypeFilter === filter ? 'opacity-85' : 'text-[var(--habino-ink-muted)]'
              }`}>
                {count.toLocaleString('fa-IR')}
              </span>
            </button>
          ))}
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center lg:justify-end">
          <label className="relative block w-full sm:w-64 lg:w-72">
            <Search className="pointer-events-none absolute right-2.5 top-2.5 h-3.5 w-3.5 text-[var(--habino-ink-muted)]" aria-hidden="true" />
            <input
              type="search"
              value={accountSearch}
              onChange={event => setAccountSearch(event.target.value)}
              aria-label="جستجوی نام، کد معین یا شماره حساب"
              placeholder="جستجوی نام، کد معین یا شماره..."
              className="w-full rounded-lg border border-[var(--habino-border)] bg-[var(--habino-surface)] py-2 pr-8 pl-3 text-xs text-[var(--habino-ink)] placeholder:text-[var(--habino-ink-muted)] focus:outline-hidden focus:border-[var(--habino-accent)] focus:ring-2 focus:ring-[var(--habino-accent-soft)]"
            />
          </label>

          <div className="flex items-center gap-2">
            <label className="relative flex-1 sm:flex-initial">
              <ArrowUpDown className="pointer-events-none absolute right-2.5 top-2.5 h-3.5 w-3.5 text-[var(--habino-ink-muted)]" aria-hidden="true" />
              <select
                value={sortBy}
                onChange={event => setSortBy(event.target.value as 'balance_desc' | 'balance_asc' | 'name_asc' | 'code_asc')}
                aria-label="مرتب‌سازی حساب‌ها"
                className="w-full appearance-none rounded-lg border border-[var(--habino-border)] bg-[var(--habino-surface)] py-2 pr-8 pl-3 text-xs font-medium text-[var(--habino-ink)] focus:outline-hidden focus:border-[var(--habino-accent)] focus:ring-2 focus:ring-[var(--habino-accent-soft)] cursor-pointer"
              >
                <option value="balance_desc">بیشترین مانده</option>
                <option value="balance_asc">کمترین مانده</option>
                <option value="name_asc">نام حساب</option>
                <option value="code_asc">کد معین</option>
              </select>
            </label>

            <div className="inline-flex shrink-0 rounded-lg border border-[var(--habino-border)] bg-[var(--habino-surface)] p-0.5" role="group" aria-label="حالت نمایش حساب‌ها">
              <button
                type="button"
                aria-pressed={viewMode === 'list'}
                aria-label="نمایش لیستی"
                title="نمایش لیستی"
                onClick={() => setViewMode('list')}
                className={`rounded-md p-1.5 transition-colors cursor-pointer ${
                  viewMode === 'list'
                    ? 'bg-[var(--habino-surface-secondary)] text-[var(--habino-ink)]'
                    : 'text-[var(--habino-ink-muted)] hover:text-[var(--habino-ink)]'
                }`}
              >
                <List className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-pressed={viewMode === 'cards'}
                aria-label="نمایش کارتی فشرده"
                title="نمایش کارتی فشرده"
                onClick={() => setViewMode('cards')}
                className={`rounded-md p-1.5 transition-colors cursor-pointer ${
                  viewMode === 'cards'
                    ? 'bg-[var(--habino-surface-secondary)] text-[var(--habino-ink)]'
                    : 'text-[var(--habino-ink-muted)] hover:text-[var(--habino-ink)]'
                }`}
              >
                <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      </section>

      {actionError && (
        <div role="alert" className="habino-bank-danger-surface flex items-center justify-between gap-2 rounded-xl border p-3 text-xs">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-[var(--habino-danger)]" />
            <span>{actionError}</span>
          </div>
          <button type="button" aria-label="بستن پیام خطا" onClick={() => setActionError(null)} className="rounded-lg p-1 text-[var(--habino-danger)] hover:bg-[var(--habino-surface-secondary)] cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {!hasAnyAccounts ? (
        <section className="rounded-xl border border-dashed border-[var(--habino-border)] bg-[var(--habino-surface)] px-5 py-10 text-center">
          <Landmark className="mx-auto h-7 w-7 text-[var(--habino-ink-muted)]" aria-hidden="true" />
          <p className="mt-2.5 text-sm font-semibold text-[var(--habino-ink)]">هنوز صندوق یا حساب بانکی ثبت نشده است</p>
          <p className="mt-1 text-xs text-[var(--habino-ink-muted)]">برای مدیریت موجودی نقد و مشاهده کارتکس، اولین صندوق یا حساب بانکی خود را اضافه کنید.</p>
          {canCreateAccounts && (
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => openAccountModal('cash')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--habino-border)] bg-[var(--habino-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--habino-ink)] hover:bg-[var(--habino-surface-secondary)] cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                افزودن صندوق
              </button>
              <button
                type="button"
                onClick={() => openAccountModal('bank')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--habino-accent)] px-3.5 py-2 text-xs font-semibold text-[var(--habino-accent-contrast)] hover:bg-[var(--habino-accent-hover)] cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                افزودن حساب بانکی
              </button>
            </div>
          )}
        </section>
      ) : visibleAccounts.length === 0 ? (
        <section className="rounded-xl border border-dashed border-[var(--habino-border)] bg-[var(--habino-surface)] px-5 py-8 text-center">
          <p className="text-sm font-medium text-[var(--habino-ink-muted)]">حسابی با فیلتر فعلی پیدا نشد.</p>
          <button
            type="button"
            onClick={() => {
              setAccountTypeFilter('all');
              setAccountSearch('');
            }}
            className="mt-3 rounded-lg border border-[var(--habino-border)] bg-[var(--habino-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--habino-ink)] hover:bg-[var(--habino-surface-secondary)] cursor-pointer"
          >
            پاک‌کردن فیلتر
          </button>
        </section>
      ) : viewMode === 'list' ? (
        <section
          aria-label="فهرست صندوق‌ها و حساب‌های بانکی"
          data-banks-view="list"
          className="overflow-hidden rounded-xl border border-[var(--habino-border)] bg-[var(--habino-surface)]"
        >
          <div className="hidden border-b border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] px-4 py-2 text-[11px] font-semibold text-[var(--habino-ink-muted)] md:grid md:grid-cols-[minmax(0,1.4fr)_minmax(0,1.15fr)_minmax(0,0.8fr)_minmax(140px,0.9fr)_auto] md:items-center md:gap-4">
            <span>حساب</span>
            <span>شماره کارت / حساب</span>
            <span>مسئول / صاحب حساب</span>
            <span className="text-left">مانده</span>
            <span className="text-left">عملیات</span>
          </div>
          <div className="divide-y divide-[var(--habino-border)]">
            {visibleAccounts.map(account => {
              const isCash = account.accountType === 'cash';
              const cardClass = isCash ? 'habino-cash-card' : 'habino-bank-card';
              const typeLabel = isCash ? 'صندوق' : 'بانک';
              const codeValue = account.accountCode || (isCash ? '10101' : '10102');
              const isNegative = (Number(account.balance) || 0) < 0;
              return (
                <article
                  key={account.id}
                  className={`${cardClass} px-4 py-3`}
                >
                  <div className="grid grid-cols-1 gap-2.5 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1.15fr)_minmax(0,0.8fr)_minmax(140px,0.9fr)_auto] md:items-center md:gap-4">
                    <div className="flex items-start justify-between gap-3 md:block">
                      <div className="flex min-w-0 items-center gap-2.5">
                        {renderAccountIdentityIcon(account)}
                        <div className="min-w-0">
                          <span className="bank-card-ink block truncate text-sm font-semibold">
                            {account.bankName}
                          </span>
                          <span className="bank-card-muted mt-0.5 flex items-center gap-1.5 text-[11px]">
                            <span>{typeLabel}</span>
                            <span aria-hidden="true">·</span>
                            <span dir="ltr" className="font-mono tabular-nums">{codeValue}</span>
                          </span>
                        </div>
                      </div>
                      <p className={`bank-card-balance shrink-0 text-left text-sm font-bold tabular-nums md:hidden ${isNegative ? 'text-[var(--habino-danger)]' : ''}`}>
                        {formatCurrency(account.balance, settings.currency)}
                      </p>
                    </div>

                    <div className="hidden min-w-0 md:block">
                      {isCash ? (
                        <span className="bank-card-muted text-xs">وجه نقد صندوق</span>
                      ) : (
                        renderCopyControl(account)
                      )}
                    </div>

                    <div className="hidden min-w-0 md:block">
                      <span className="bank-card-ink block truncate text-xs font-medium">
                        {account.holderName || '—'}
                      </span>
                    </div>

                    <p className={`bank-card-balance hidden text-left text-sm font-bold tabular-nums md:block ${isNegative ? 'text-[var(--habino-danger)]' : ''}`}>
                      {formatCurrency(account.balance, settings.currency)}
                    </p>

                    <div className="flex items-center justify-between gap-2 md:justify-end">
                      <div className="min-w-0 md:hidden">
                        {isCash ? (
                          <span className="bank-card-muted text-xs">{account.holderName || 'وجه نقد صندوق'}</span>
                        ) : (
                          renderCopyControl(account)
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openCardex(account)}
                          className="bank-card-action inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <BookOpen className="h-3.5 w-3.5 text-[var(--habino-accent)]" aria-hidden="true" />
                          <span>کارتکس</span>
                        </button>
                        {canUpdateAccounts && (
                          <button
                            type="button"
                            onClick={() => openEditModal(account)}
                            className="bank-card-muted rounded-lg p-1.5 transition-colors hover:bg-[var(--habino-surface-secondary)] hover:text-[var(--habino-ink)] cursor-pointer"
                            aria-label={isCash ? `ویرایش صندوق ${account.bankName}` : `ویرایش حساب ${account.bankName}`}
                            title={isCash ? 'ویرایش صندوق' : 'ویرایش حساب'}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {canDeleteAccounts && (
                          <button
                            type="button"
                            onClick={() => setAccountPendingDelete(account)}
                            className="bank-card-muted rounded-lg p-1.5 transition-colors hover:bg-[var(--habino-surface-secondary)] hover:text-[var(--habino-danger)] cursor-pointer"
                            aria-label={isCash ? `حذف صندوق ${account.bankName}` : `حذف حساب ${account.bankName}`}
                            title={isCash ? 'حذف صندوق' : 'حذف حساب'}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] px-4 py-2 text-[11px] text-[var(--habino-ink-muted)]">
            <span role="status">
              نمایش {visibleAccounts.length.toLocaleString('fa-IR')} از {bankAccounts.length.toLocaleString('fa-IR')} حساب
              {isFiltered ? ' (فیلترشده)' : ''}
            </span>
            <span className="font-semibold tabular-nums text-[var(--habino-ink)]">
              جمع لیست: {formatCurrency(visibleTotalBalance, settings.currency)}
            </span>
          </div>
        </section>
      ) : (
        <section aria-label="نمای کارتی صندوق‌ها و حساب‌های بانکی" data-banks-view="cards" className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {visibleAccounts.map(account => {
              const isCash = account.accountType === 'cash';
              const cardClass = isCash ? 'habino-cash-card' : 'habino-bank-card';
              const typeLabel = isCash ? 'صندوق' : 'بانک';
              const codeValue = account.accountCode || (isCash ? '10101' : '10102');
              const isNegative = (Number(account.balance) || 0) < 0;
              return (
                <article key={account.id} className={`${cardClass} flex flex-col gap-3 rounded-xl p-3.5`}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      {renderAccountIdentityIcon(account)}
                      <div className="min-w-0">
                        <span className="bank-card-ink block truncate text-sm font-semibold">{account.bankName}</span>
                        <span className="bank-card-muted mt-0.5 flex items-center gap-1 text-[11px]">
                          <span>{typeLabel}</span>
                          <span aria-hidden="true">·</span>
                          <span dir="ltr" className="font-mono tabular-nums">{codeValue}</span>
                        </span>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-0.5">
                      {canUpdateAccounts && (
                        <button
                          type="button"
                          onClick={() => openEditModal(account)}
                          className="bank-card-muted rounded-md p-1.5 hover:bg-[var(--habino-surface-secondary)] hover:text-[var(--habino-ink)] cursor-pointer"
                          aria-label={isCash ? `ویرایش صندوق ${account.bankName}` : `ویرایش حساب ${account.bankName}`}
                          title={isCash ? 'ویرایش صندوق' : 'ویرایش حساب'}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                      )}
                      {canDeleteAccounts && (
                        <button
                          type="button"
                          onClick={() => setAccountPendingDelete(account)}
                          className="bank-card-muted rounded-md p-1.5 hover:bg-[var(--habino-surface-secondary)] hover:text-[var(--habino-danger)] cursor-pointer"
                          aria-label={isCash ? `حذف صندوق ${account.bankName}` : `حذف حساب ${account.bankName}`}
                          title={isCash ? 'حذف صندوق' : 'حذف حساب'}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  <p className={`bank-card-balance text-lg font-bold tabular-nums ${isNegative ? 'text-[var(--habino-danger)]' : ''}`}>
                    {formatCurrency(account.balance, settings.currency)}
                  </p>

                  <div className="flex items-center justify-between gap-2 border-t border-[var(--habino-border)] pt-2.5 text-xs">
                    <div className="min-w-0">
                      {isCash ? (
                        <span className="bank-card-muted text-[11px]">وجه نقد صندوق</span>
                      ) : (
                        renderCopyControl(account)
                      )}
                    </div>
                    <span className="bank-card-muted shrink-0 truncate max-w-[40%] text-[11px]">
                      {account.holderName || '—'}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => openCardex(account)}
                    className="bank-card-action mt-auto inline-flex w-full items-center justify-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer"
                  >
                    <BookOpen className="h-3.5 w-3.5 text-[var(--habino-accent)]" aria-hidden="true" />
                    <span>کارتکس</span>
                  </button>
                </article>
              );
            })}
          </div>
          <p role="status" className="text-[11px] text-[var(--habino-ink-muted)]">
            نمایش {visibleAccounts.length.toLocaleString('fa-IR')} از {bankAccounts.length.toLocaleString('fa-IR')} حساب
            {isFiltered ? ' (فیلترشده)' : ''} · جمع لیست: <span className="font-semibold tabular-nums text-[var(--habino-ink)]">{formatCurrency(visibleTotalBalance, settings.currency)}</span>
          </p>
        </section>
      )}

      {/* Bank & Cash Tafsili Cardex Modal */}
      {selectedCardexAccount && (
        <ModalPortal onClose={() => setSelectedCardexAccount(null)}>
          <div id="banks-cardex-printable" data-allow-surface-override="true" role="dialog" aria-modal="true" aria-labelledby="banks-cardex-title" className="habino-cardex-modal w-full max-w-5xl max-h-[90vh] flex flex-col overflow-hidden rounded-2xl border border-[var(--habino-border)] bg-[var(--habino-surface)] text-[var(--habino-ink)]">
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
                  data-print-hidden="true"
                  className="rounded-lg border border-[var(--habino-border)] bg-[var(--habino-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--habino-ink)] hover:bg-[var(--habino-surface-secondary)] flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>چاپ کارتکس</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedCardexAccount(null)}
                  data-print-hidden="true"
                  className="rounded-lg p-2 text-[var(--habino-ink-muted)] hover:bg-[var(--habino-surface-secondary)] cursor-pointer"
                  aria-label="بستن کارتکس"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Summary KPI Strip */}
            <div className="habino-cardex-kpis bg-[var(--habino-surface-secondary)] grid grid-cols-2 lg:grid-cols-4 gap-3 p-4 border-b">
              <div className="habino-cardex-kpi bg-[var(--habino-surface)] p-3 rounded-xl border">
                <span className="text-[11px] text-[var(--habino-ink-muted)] block">جمع واریزی‌ها (بدهکار)</span>
                <span className="text-sm font-bold text-[var(--habino-accent)] tabular-nums mt-1 block">
                  {formatCurrency(cardexData.totalDebit, settings.currency)}
                </span>
              </div>
              <div className="habino-cardex-kpi bg-[var(--habino-surface)] p-3 rounded-xl border">
                <span className="text-[11px] text-[var(--habino-ink-muted)] block">جمع برداشت‌ها (بستانکار)</span>
                <span className="text-sm font-bold text-[var(--habino-chart-secondary)] tabular-nums mt-1 block">
                  {formatCurrency(cardexData.totalCredit, settings.currency)}
                </span>
              </div>
              <div className="habino-cardex-kpi bg-[var(--habino-surface)] p-3 rounded-xl border">
                <span className="text-[11px] text-[var(--habino-ink-muted)] block">مانده فعلی حساب</span>
                <span className="text-sm font-bold text-[var(--habino-ink)] tabular-nums mt-1 block">
                  {formatCurrency(selectedCardexAccount.balance, settings.currency)}
                </span>
              </div>
              <div className="habino-cardex-kpi bg-[var(--habino-surface)] p-3 rounded-xl border">
                <span className="text-[11px] text-[var(--habino-ink-muted)] block">تعداد ردیف‌های گردش</span>
                <span className="text-sm font-bold text-[var(--habino-accent)] tabular-nums mt-1 block">
                  {cardexData.rows.length.toLocaleString('fa-IR')} گردش
                </span>
              </div>
            </div>

            {/* Search & Direction Filter Bar */}
            <div className="habino-cardex-filters habino-cardex-print-hide bg-[var(--habino-surface-secondary)] px-4 py-3 border-b flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="relative flex-1 max-w-md">
                <Search className="w-4 h-4 text-[var(--habino-ink-muted)] absolute right-3 top-2.5" />
                <input
                  type="text"
                  value={cardexSearch}
                  onChange={e => setCardexSearch(e.target.value)}
                  placeholder="جستجو بر اساس شرح، شماره سند، طرف حساب یا تاریخ..."
                  className="w-full rounded-lg border border-[var(--habino-border)] bg-[var(--habino-surface)] py-2 pr-9 pl-3 text-xs text-[var(--habino-ink)] placeholder:text-[var(--habino-ink-muted)] focus:outline-hidden focus:border-[var(--habino-accent)] focus:ring-2 focus:ring-[var(--habino-accent-soft)]"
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
                <div className="habino-bank-warning-surface mb-3 flex items-center gap-2 rounded-xl border p-3 text-xs">
                  <AlertCircle className="w-4 h-4 shrink-0 text-[var(--habino-accent)]" />
                  <span>
                    اختلاف مانده پایه ثبت‌نشده در ردیف‌ها: <strong className="tabular-nums">{formatCurrency(cardexData.openingDiff, settings.currency)}</strong> (ناشی از مانده اولیه پیشین یا ویرایش دستی خارج از سند).
                  </span>
                </div>
              )}

              {filteredCardexRows.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] p-10 text-center text-sm text-[var(--habino-ink-muted)]">
                  گردش مالی منطبق با فیلتر برای این حساب ثبت نشده است.
                </div>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-[var(--habino-border)]">
                  <table className="w-full min-w-[900px] text-right text-xs">
                    <thead className="border-b border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] text-[var(--habino-ink-body)]">
                      <tr>
                        <th className="p-3 font-bold">#</th>
                        <th className="p-3 font-bold">تاریخ</th>
                        <th className="p-3 font-bold">شماره سند</th>
                        <th className="p-3 font-bold">نوع رویداد</th>
                        <th className="p-3 font-bold min-w-[240px] whitespace-nowrap">شرح / طرف حساب</th>
                        <th className="p-3 font-bold text-left">واریز (بدهکار)</th>
                        <th className="p-3 font-bold text-left">برداشت (بستانکار)</th>
                        <th className="p-3 font-bold text-left">مانده لحظه‌ای</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--habino-border)]">
                      {filteredCardexRows.map((row, idx) => (
                        <tr key={row.id} className="hover:bg-[var(--habino-surface-secondary)]">
                          <td className="p-3 text-[var(--habino-ink-muted)] tabular-nums">{(idx + 1).toLocaleString('fa-IR')}</td>
                          <td className="p-3 font-mono text-[var(--habino-ink-body)] whitespace-nowrap">{row.date}</td>
                          <td className="p-3 font-mono text-[11px] text-[var(--habino-ink-muted)] whitespace-nowrap">{row.documentNumber}</td>
                          <td className="p-3 whitespace-nowrap">
                            <span className={`text-[11px] font-semibold whitespace-nowrap ${
                              row.debit > 0
                                ? 'text-[var(--habino-positive)]'
                                : 'text-[var(--habino-danger)]'
                            }`}>
                              {row.eventType}
                            </span>
                          </td>
                          <td className="p-3 text-[var(--habino-ink-body)] min-w-[240px] leading-relaxed">
                            <div className="font-medium">{row.description}</div>
                            {row.partyName !== '—' && (
                              <div className="text-[11px] text-[var(--habino-ink-muted)] mt-0.5">طرف حساب: {row.partyName}</div>
                            )}
                          </td>
                          <td className="p-3 text-left font-mono font-bold text-[var(--habino-positive)] tabular-nums whitespace-nowrap">
                            {row.debit > 0 ? formatCurrency(row.debit, settings.currency) : '—'}
                          </td>
                          <td className="p-3 text-left font-mono font-bold text-[var(--habino-danger)] tabular-nums whitespace-nowrap">
                            {row.credit > 0 ? formatCurrency(row.credit, settings.currency) : '—'}
                          </td>
                          <td className="p-3 text-left font-mono font-bold text-[var(--habino-ink)] tabular-nums whitespace-nowrap">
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
        <ModalPortal onClose={() => setShowModal(false)} className="habino-bank-modal-backdrop fixed inset-0 z-[90] flex items-center justify-center overflow-hidden bg-[var(--habino-canvas)] p-3 sm:p-5 backdrop-blur-xs">
          <div role="dialog" aria-modal="true" aria-labelledby="bank-account-form-title" className="habino-cardex-modal my-auto max-h-[92dvh] w-full max-w-xl space-y-3 overflow-x-hidden overflow-y-auto overscroll-contain rounded-2xl bg-[var(--habino-surface)] p-4 text-[var(--habino-ink)] sm:p-5">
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
                  <label className="mb-1 block font-semibold text-[var(--habino-ink-body)]">{accountType === 'cash' ? 'نام صندوق *' : 'نام بانک *'}</label>
                  <input
                    type="text"
                    required
                    value={bankName}
                    onChange={e => setBankName(e.target.value)}
                    className={accountInputClass}
                  />
                </div>

                <div>
                  <label className="mb-1 block font-semibold text-[var(--habino-ink-body)]">حساب معین دفتر کل *</label>
                  <select
                    required
                    value={accountCode}
                    onChange={event => setAccountCode(event.target.value)}
                    className={accountInputClass}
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
                    <label className="mb-1 block font-semibold text-[var(--habino-ink-body)]">شماره حساب *</label>
                    <input type="text" dir="ltr" required value={accountNumber} onChange={e => setAccountNumber(e.target.value)} className={`${accountInputClass} font-mono`} />
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold text-[var(--habino-ink-body)]">شماره کارت (۱۶ رقم)</label>
                    <input type="text" dir="ltr" value={cardNumber} onChange={e => setCardNumber(e.target.value)} placeholder="6037-...." className={`${accountInputClass} font-mono`} />
                  </div>
                </div>
              )}

              <div>
                <div className="mb-1 flex items-center gap-1">
                  <label className="font-semibold text-[var(--habino-ink-body)]">{accountType === 'cash' ? 'مسئول صندوق' : 'صاحب حساب'}</label>
                  <FieldHelpTooltip content="نام مسئول یا دارنده حساب را به فارسی یا انگلیسی وارد کنید؛ مقدار پیش‌فرض از تنظیمات کسب‌وکار می‌آید و قابل تغییر است." />
                </div>
                <input
                  type="text"
                  value={holderName}
                  onChange={e => setHolderName(e.target.value)}
                  required
                  className={accountInputClass}
                />
              </div>

              {isOpeningPeriod ? (
                <div className="space-y-3 pt-1">
                  <div>
                    <label className="mb-1 block font-semibold text-[var(--habino-ink-body)]">مانده {accountType === 'cash' ? 'صندوق' : 'حساب'} در اول دوره</label>
                    <input type="number" min="0" value={balance || ''} onChange={e => setBalance(Number(e.target.value))} placeholder="۰" className={accountInputClass} />
                  </div>

                  {Number(balance) > 0 && (
                    <div className="p-3 rounded-2xl bg-[var(--habino-surface-secondary)] border border-[var(--habino-border)] space-y-2.5">
                      <label className="block font-bold text-[var(--habino-ink)]">منشأ موجودی اول دوره در دفتر کل:</label>
                      <div className="space-y-1.5">
                        <label className={openingSourceOptionClass(openingSourceMode === 'partner_capital')}>
                          <input
                            type="radio"
                            name="openingSourceMode"
                            checked={openingSourceMode === 'partner_capital'}
                            onChange={() => setOpeningSourceMode('partner_capital')}
                            className="mt-0.5"
                          />
                          <div>
                            <span className="flex items-center gap-1 font-bold text-[var(--habino-ink)]">آورده مستقیم سرمایه شریک / مالک (۳۰۱۰۱)
                              <FieldHelpTooltip content="برای کسب‌وکار تازه‌تأسیس؛ هم‌زمان حساب سرمایه شریک بستانکار و دفتر سهامداران یا شرکا به‌روز می‌شود." />
                            </span>
                          </div>
                        </label>
                        <label className={openingSourceOptionClass(openingSourceMode === 'partner_current')}>
                          <input
                            type="radio"
                            name="openingSourceMode"
                            checked={openingSourceMode === 'partner_current'}
                            onChange={() => setOpeningSourceMode('partner_current')}
                            className="mt-0.5"
                          />
                          <div>
                            <span className="flex items-center gap-1 font-bold text-[var(--habino-ink)]">واریز اولیه به حساب جاری شرکا (۳۰۱۰۲)
                              <FieldHelpTooltip content="مبلغ به عنوان طلب شریک در حساب جاری شرکا ثبت می‌شود و جزو سرمایه ثبتی نیست." />
                            </span>
                          </div>
                        </label>
                        <label className={openingSourceOptionClass(openingSourceMode === 'opening_balance')}>
                          <input
                            type="radio"
                            name="openingSourceMode"
                            checked={openingSourceMode === 'opening_balance'}
                            onChange={() => setOpeningSourceMode('opening_balance')}
                            className="mt-0.5"
                          />
                          <div>
                            <span className="flex items-center gap-1 font-bold text-[var(--habino-ink)]">مانده انتقالی از دوره قبل (تراز افتتاحیه ۳۰۱۰۳)
                              <FieldHelpTooltip content="حساب واسط دوره قبل است؛ پیش از پایان عملیات اول دوره از بخش سرمایه شرکا طبقه‌بندی می‌شود." />
                            </span>
                          </div>
                        </label>
                      </div>

                      {(openingSourceMode === 'partner_capital' || openingSourceMode === 'partner_current') && (
                        <div className="pt-1 space-y-2 border-t border-[var(--habino-border)]">
                          <div>
                            <label className="mb-1 block font-semibold text-[var(--habino-ink-body)]">انتخاب شریک / مالک *</label>
                            <select
                              value={selectedPartnerCode}
                              onChange={e => setSelectedPartnerCode(e.target.value)}
                              className={accountInputClass}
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
                          <div className={`flex flex-col gap-2 rounded-xl sm:flex-row ${tenantPartners.length === 0 ? 'habino-bank-warning-surface border p-2' : ''}`}>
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
                              className={`min-w-0 flex-1 ${accountInputClass}`}
                            />
                            <button
                              type="button"
                              onClick={handleQuickAddPartner}
                              className="flex shrink-0 items-center justify-center gap-1 rounded-lg bg-[var(--habino-accent)] px-3.5 py-2 text-xs font-semibold text-[var(--habino-accent-contrast)] hover:bg-[var(--habino-accent-hover)] cursor-pointer"
                            >
                              <UserPlus className="w-3.5 h-3.5" />
                              افزودن شریک
                            </button>
                          </div>
                          {partnerQuickError && (
                            <p role="alert" className="habino-bank-danger-surface rounded-lg border px-3 py-2">
                              {partnerQuickError}
                            </p>
                          )}
                          {partnerQuickSuccess && (
                            <p role="status" className="habino-bank-success-surface rounded-lg border px-3 py-2">
                              {partnerQuickSuccess}
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <p className="habino-bank-warning-surface rounded-lg border p-3 text-xs leading-relaxed">
                  مانده اولیه پس از اتمام اول دوره قابل تغییر نیست؛ گردش جدید {accountType === 'cash' ? 'صندوق' : 'بانک'} باید با سند دریافت، پرداخت یا انتقال ثبت شود.
                </p>
              )}

              {formError && (
                <div role="alert" className="habino-bank-danger-surface flex items-start gap-2 rounded-lg border p-2.5">
                  <AlertCircle className="h-4 w-4 shrink-0 text-[var(--habino-danger)]" />
                  <span>{formError}</span>
                </div>
              )}

              <div className="flex justify-end gap-2 border-t border-[var(--habino-border)] pt-4">
                <button
                  type="button"
                  data-modal-close
                  disabled={isSavingAccount}
                  onClick={() => setShowModal(false)}
                  className="rounded-lg border border-[var(--habino-border)] px-3.5 py-2 text-xs font-semibold text-[var(--habino-ink-muted)] hover:bg-[var(--habino-surface-secondary)] disabled:opacity-50"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  disabled={isSavingAccount}
                  className="rounded-lg bg-[var(--habino-accent)] px-3.5 py-2 text-xs font-semibold text-[var(--habino-accent-contrast)] hover:bg-[var(--habino-accent-hover)] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isSavingAccount
                    ? 'در حال ذخیره...'
                    : editingAccount ? 'ذخیره تغییرات' : 'افزودن حساب'}
                </button>
              </div>
            </form>
          </div>
        </ModalPortal>
      )}
      <ConfirmDialog
        isOpen={Boolean(accountPendingDelete)}
        title={`حذف ${accountPendingDelete?.accountType === 'cash' ? 'صندوق' : 'حساب بانکی'}`}
        message={`آیا از حذف «${accountPendingDelete?.bankName || ''}» مطمئن هستید؟ این عملیات گردش‌ها و اسناد وابسته را نیز طبق قوانین حسابداری حذف می‌کند.`}
        confirmText="حذف حساب"
        tone="danger"
        isLoading={isDeletingAccount}
        onConfirm={handleDeleteAccount}
        onCancel={() => {
          if (!isDeletingAccount) setAccountPendingDelete(null);
        }}
      />
    </div>
  );
};
