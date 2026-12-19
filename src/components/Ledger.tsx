import React, { useState, useMemo, useEffect, useRef } from 'react';
import { useAccounting } from '../lib/store';
import { AccountingEntry, Client, TafsiliType } from '../types';
import { formatCurrency, toPersianDigits } from '../lib/currencyUtils';
import { printElementInPortal } from '../lib/printPortal';
import { getCurrentJalaliDate } from '../lib/dateUtils';
import { CalendarJalaliDateInput } from './CalendarJalaliDateInput';
import { validateDocumentEntries } from '../lib/accountingEngine';
import { exportContactsLedgerToCsv, buildClientBalanceReminderMessage } from '../lib/exportUtils';
import { BankLogo } from './common/BankLogo';
import { FieldHelpTooltip } from './common/FieldHelpTooltip';
import {
  Plus,
  BookOpen,
  CheckCircle2,
  AlertCircle,
  Scale,
  Search,
  Filter,
  ArrowUpDown,
  FileSpreadsheet,
  Layers,
  Building2,
  Calendar,
  Printer,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Users,
  Eye,
  UserCheck,
  ShieldAlert,
  CreditCard,
  ArrowUpRight,
  ArrowDownLeft,
  ArrowLeftRight,
  FileText,
  TrendingUp,
  TrendingDown,
  ExternalLink,
  Phone,
  Building,
  Download,
  MessageSquare,
  Copy,
  Check,
  Share2,
  X,
  FolderTree,
  Receipt,
  ShieldCheck
} from 'lucide-react';
import { DocumentNotesPanel } from './DocumentNotesPanel';
import { ClientStatementModal } from './ClientStatementModal';
import { ChartOfAccountsView } from './ChartOfAccountsView';
import { FloatingTafsiliView } from './FloatingTafsiliView';
import { MultiColumnTrialBalanceView } from './MultiColumnTrialBalanceView';
import { DocumentOcrStudio } from './DocumentOcrStudio';
import { getUnifiedFloatingTafsiliList } from '../lib/floatingTafsiliEngine';
import { AccountingVerificationStudio } from './AccountingVerificationStudio';
import { getClientLedgerSummary } from '../lib/clientLedger';
import { getEntriesWithRunningBalance } from '../lib/ledgerBalances';
import { formatDocumentTime } from '../lib/documentTime';
import { getAllAccountMoeins } from '../lib/chartOfAccountsData';

export const STANDARD_CHART_OF_ACCOUNTS = [
  { code: '10101', title: 'صندوق و موجودی نقد', category: 'دارایی‌های جاری', nature: 'debit' },
  { code: '10102', title: 'بانک‌ها و حساب‌های جاری', category: 'دارایی‌های جاری', nature: 'debit' },
  { code: '10201', title: 'حساب‌ها و اسناد دریافتنی تجاری (مشتریان)', category: 'دارایی‌های جاری', nature: 'debit' },
  { code: '10202', title: 'اسناد دریافتنی نزد صندوق (چک‌ها)', category: 'دارایی‌های جاری', nature: 'debit' },
  { code: '10301', title: 'موجودی کالا و ملزومات مصرفی', category: 'دارایی‌های جاری', nature: 'debit' },
  { code: '10401', title: 'پیش‌پرداخت پروژه‌ها و علی‌الحساب', category: 'دارایی‌های جاری', nature: 'debit' },
  { code: '20101', title: 'حساب‌ها و اسناد پرداختنی تجاری (تأمین‌کنندگان)', category: 'بدهی‌های جاری', nature: 'credit' },
  { code: '20102', title: 'اسناد پرداختنی صیادی (چک‌های صادره)', category: 'بدهی‌های جاری', nature: 'credit' },
  { code: '20201', title: 'پیش‌دریافت پروژه‌ها از کارفرمایان', category: 'بدهی‌های جاری', nature: 'credit' },
  { code: '20301', title: 'مالیات و عوارض بر ارزش افزوده پرداختنی', category: 'بدهی‌های جاری', nature: 'credit' },
  { code: '20402', title: 'سود سهام پرداختنی', category: 'بدهی‌های جاری', nature: 'credit' },
  { code: '30101', title: 'سرمایه شرکا و حقوق صاحبان سهام', category: 'حقوق صاحبان سهام', nature: 'credit' },
  { code: '30102', title: 'جاری شرکا و سهامداران', category: 'حقوق صاحبان سهام', nature: 'both' },
  { code: '30103', title: 'حساب تراز افتتاحیه', category: 'حقوق صاحبان سهام', nature: 'both' },
  { code: '30104', title: 'سرمایه تعهدشده پرداخت‌نشده', category: 'حقوق صاحبان سهام', nature: 'debit' },
  { code: '30105', title: 'صرف سهام', category: 'حقوق صاحبان سهام', nature: 'credit' },
  { code: '30201', title: 'سود (زیان) انباشته', category: 'حقوق صاحبان سهام', nature: 'credit' },
  { code: '30301', title: 'مازاد تجدید ارزیابی', category: 'حقوق صاحبان سهام', nature: 'credit' },
  { code: '30401', title: 'اندوخته قانونی', category: 'حقوق صاحبان سهام', nature: 'credit' },
  { code: '30402', title: 'اندوخته اختیاری', category: 'حقوق صاحبان سهام', nature: 'credit' },
  { code: '20601', title: 'زمین', category: 'دارایی‌های غیرجاری', nature: 'debit' },
  { code: '20602', title: 'ساختمان و بنا', category: 'دارایی‌های غیرجاری', nature: 'debit' },
  { code: '20603', title: 'ماشین‌آلات و تجهیزات', category: 'دارایی‌های غیرجاری', nature: 'debit' },
  { code: '20604', title: 'اثاثه و تجهیزات اداری', category: 'دارایی‌های غیرجاری', nature: 'debit' },
  { code: '20605', title: 'وسایط نقلیه', category: 'دارایی‌های غیرجاری', nature: 'debit' },
  { code: '21101', title: 'استهلاک انباشته دارایی‌های ثابت', category: 'دارایی‌های غیرجاری', nature: 'credit' },
  { code: '40101', title: 'درآمد فروش کالا و تجهیزات', category: 'درآمدها', nature: 'credit' },
  { code: '40102', title: 'درآمد ارائه خدمات فنی و مهندسی', category: 'درآمدها', nature: 'credit' },
  { code: '50101', title: 'بهای تمام‌شده کالای فروش‌رفته و خدمات ارائه شده', category: 'بهای تمام‌شده', nature: 'debit' },
  { code: '60101', title: 'هزینه‌های حقوق و دستمزد پرسنلی', category: 'هزینه‌های عملیاتی', nature: 'debit' },
  { code: '60102', title: 'هزینه‌های اجاره، قبوض و سربار اداری', category: 'هزینه‌های عملیاتی', nature: 'debit' },
  { code: '60103', title: 'هزینه‌های بازاریابی، سفر و توسعه بازار', category: 'هزینه‌های عملیاتی', nature: 'debit' }
];

export interface LedgerProps {
  initialSubTab?: 'chart' | 'journal' | 'ledger' | 'tafsili' | 'trial' | 'contacts' | 'closing' | 'ocr' | 'verification';
  openJournalModalNonce?: number;
}

export const Ledger: React.FC<LedgerProps> = ({ initialSubTab, openJournalModalNonce }) => {
  const {
    accountingEntries,
    clients,
    invoices,
    checks,
    transactions,
    bankAccounts,
    settings,
    postAccountingEntriesWithTreasurySync,
    closeFiscalYear,
    hasPermission,
    impersonationSession,
    activeTenant,
    currentUser
  } = useAccounting();
  const [documentNoteEntry, setDocumentNoteEntry] = useState<AccountingEntry | null>(null);
  const effectiveTenantId = activeTenant?.id && activeTenant.id !== 'all'
    ? activeTenant.id
    : currentUser?.tenantId || 'tenant-main';
  const tenantBankAccounts = useMemo(
    () => bankAccounts.filter(account => (account.tenantId || 'tenant-main') === effectiveTenantId),
    [bankAccounts, effectiveTenantId]
  );
  const isPlatformAdmin = currentUser?.role === 'super_admin';

  // Mode: 'chart' (سرفصل‌های ۳ سطحی), 'journal' (دفتر روزنامه ترتیبی), 'ledger' (دفتر کل حساب‌ها), 'tafsili' (تفصیلی شناور), 'trial' (تراز آزمایشی ۲، ۴، ۶ ستونی), 'contacts' (مرور مخاطبین), 'ocr' (اتوماسیون و OCR اسناد), 'verification' (آزمون خودکار تراز و دفتر کل)
  const [activeTab, setActiveTabState] = useState<'chart' | 'journal' | 'ledger' | 'tafsili' | 'trial' | 'contacts' | 'closing' | 'ocr' | 'verification'>(() => {
    if (initialSubTab && (!['ocr', 'verification'].includes(initialSubTab) || isPlatformAdmin)) return initialSubTab;
    const saved = localStorage.getItem('habino_ledger_subtab');
    if (saved && ['chart', 'journal', 'ledger', 'tafsili', 'trial', 'contacts', 'closing', 'ocr', 'verification'].includes(saved)) {
      if (['ocr', 'verification'].includes(saved) && !isPlatformAdmin) return 'chart';
      return saved as any;
    }
    return 'chart';
  });

  const scrollLedgerPageToTop = () => {
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    const main = document.querySelector<HTMLElement>('main');
    if (main && main.scrollHeight > main.clientHeight) main.scrollTop = 0;
  };

  const revealGeneralLedgerView = () => {
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        document.getElementById('general-ledger-view')?.scrollIntoView({
          behavior: 'auto',
          block: 'start'
        });
      });
    });
  };

  const setActiveTab = (tab: 'chart' | 'journal' | 'ledger' | 'tafsili' | 'trial' | 'contacts' | 'closing' | 'ocr' | 'verification') => {
    if (['ocr', 'verification'].includes(tab) && !isPlatformAdmin) return;
    setActiveTabState(tab);
    localStorage.setItem('habino_ledger_subtab', tab);
    if (tab === 'ledger') {
      revealGeneralLedgerView();
    } else {
      scrollLedgerPageToTop();
    }
  };

  React.useEffect(() => {
    if (!initialSubTab || (['ocr', 'verification'].includes(initialSubTab) && !isPlatformAdmin)) return;
    setActiveTabState(initialSubTab);
    localStorage.setItem('habino_ledger_subtab', initialSubTab);
    if (initialSubTab === 'ledger') {
      revealGeneralLedgerView();
    } else {
      scrollLedgerPageToTop();
    }
  }, [initialSubTab, isPlatformAdmin]);

  React.useEffect(() => {
    if (['ocr', 'verification'].includes(activeTab) && !isPlatformAdmin) {
      setActiveTabState('chart');
      localStorage.setItem('habino_ledger_subtab', 'chart');
    }
  }, [activeTab, isPlatformAdmin]);
  const handlePrintReport = () => {
    printElementInPortal('ledger-print-content', ['habino-ledger-print']);
  };
  const [selectedAccountCode, setSelectedAccountCode] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const ledgerHorizontalScrollRef = useRef<HTMLDivElement>(null);
  const [ledgerHorizontalScroll, setLedgerHorizontalScroll] = useState({ position: 0, max: 0 });
  const [isManualJournalPageOpen, setManualJournalPageOpen] = useState<boolean>(false);
  const [showFiscalClosingModal, setShowFiscalClosingModal] = useState<boolean>(false);
  const [fiscalYear, setFiscalYear] = useState<number>(() => {
    const current = getCurrentJalaliDate().match(/^(\d{4})/);
    return current ? Number(current[1]) : 1405;
  });
  const [closingDate, setClosingDate] = useState<string>(() => getCurrentJalaliDate());
  const [retainedEarningsAccountCode, setRetainedEarningsAccountCode] = useState<string>('30201');
  const [closingCounterpartyId, setClosingCounterpartyId] = useState<string>('');
  const [closingConfirmed, setClosingConfirmed] = useState<boolean>(false);
  const [closingError, setClosingError] = useState<string | null>(null);
  const [closingBusy, setClosingBusy] = useState<boolean>(false);
  const [closingResult, setClosingResult] = useState<{ fiscalYear: number; netProfitOrLoss: number; closingEntriesCount: number; openingEntriesCount: number } | null>(null);

  React.useEffect(() => {
    if (openJournalModalNonce === undefined || openJournalModalNonce < 1) return;
    setActiveTab('journal');
    setManualJournalPageOpen(true);
    scrollLedgerPageToTop();
  }, [openJournalModalNonce]);

  const fiscalClosingPreview = useMemo(() => {
    const totalRevenue = accountingEntries
      .filter(entry => entry.accountCode?.startsWith('4'))
      .reduce((sum, entry) => sum + ((Number(entry.credit) || 0) - (Number(entry.debit) || 0)), 0);
    const totalExpense = accountingEntries
      .filter(entry => entry.accountCode?.startsWith('5') || entry.accountCode?.startsWith('6'))
      .reduce((sum, entry) => sum + ((Number(entry.debit) || 0) - (Number(entry.credit) || 0)), 0);
    return {
      totalRevenue: Math.max(0, totalRevenue),
      totalExpense: Math.max(0, totalExpense),
      netProfitOrLoss: totalRevenue - totalExpense
    };
  }, [accountingEntries]);

  const canCloseFiscalYear = (
    (hasPermission('accounting:access_ledger') ||
      currentUser?.role === 'tenant_owner' ||
    currentUser?.role === 'tenant_accountant') &&
    impersonationSession?.isActive !== true &&
    !impersonationSession?.readOnly
  );

  const handleCloseFiscalYear = async () => {
    setClosingError(null);
    setClosingResult(null);
    if (!canCloseFiscalYear) {
      setClosingError('این عملیات فقط برای مالک یا حسابدار مجاز و خارج از نشست فقط‌خواندنی پشتیبان است.');
      return;
    }
    if (!closingCounterpartyId) {
      setClosingError('انتخاب طرف‌حساب سیستمی/مالک برای سندهای اختتامیه و افتتاحیه الزامی است.');
      return;
    }
    if (!closingConfirmed) {
      setClosingError('برای ادامه، تأیید غیرقابل بازگشت بودن سند اختتامیه/افتتاحیه الزامی است.');
      return;
    }
    setClosingBusy(true);
    try {
      const result = await closeFiscalYear({
        fiscalYear,
        closingDate,
        retainedEarningsAccountCode,
        counterpartyClientId: closingCounterpartyId
      });
      setClosingResult(result);
      setClosingConfirmed(false);
    } catch (error: any) {
      setClosingError(error?.message || 'بستن سال مالی با خطا مواجه شد.');
    } finally {
      setClosingBusy(false);
    }
  };

  // State for Contacts Account Review (مرور حساب اشخاص و طرف‌حساب‌ها)
  const [contactSearchQuery, setContactSearchQuery] = useState<string>('');
  const [contactStatusFilter, setContactStatusFilter] = useState<'all' | 'debtor' | 'creditor' | 'settled'>('all');
  const [contactTypeFilter, setContactTypeFilter] = useState<'all' | 'individual' | 'corporate'>('all');
  const [contactSortBy, setContactSortBy] = useState<'highest_debt' | 'highest_credit' | 'highest_turnover' | 'name'>('highest_debt');
  const [statementClient, setStatementClient] = useState<Client | null>(null);

  // Pagination for contacts review
  const [contactCurrentPage, setContactCurrentPage] = useState<number>(1);
  const [contactPageSize, setContactPageSize] = useState<number>(10);

  // Quick SMS/WhatsApp Reminder Modal from contact row
  const [reminderTarget, setReminderTarget] = useState<{ client: Client; balance: number } | null>(null);
  const [copiedReminderText, setCopiedReminderText] = useState<boolean>(false);

  // Form State for new journal entry
  const [entryMode, setEntryMode] = useState<'guided' | 'compound'>('guided');
  const [documentNumber, setDocumentNumber] = useState<string>(() => `${100 + accountingEntries.length + 1}`);
  const [date, setDate] = useState<string>(getCurrentJalaliDate);
  const [clientId, setClientId] = useState<string>('');
  const [journalError, setJournalError] = useState<string | null>(null);
  const [rows, setRows] = useState<{
    accountCode: string;
    accountTitle: string;
    debit: number;
    credit: number;
    description: string;
    tafsiliCode?: string;
    tafsiliTitle?: string;
    tafsiliType?: TafsiliType;
  }[]>([
    { accountCode: '10102', accountTitle: 'بانک‌ها و حساب‌های جاری', debit: 0, credit: 0, description: '' },
    { accountCode: '40102', accountTitle: 'درآمد ارائه خدمات فنی و مهندسی', debit: 0, credit: 0, description: '' }
  ]);

  const validation = validateDocumentEntries(rows);
  const guidedAmount = rows[0]?.debit || rows[1]?.credit || 0;
  const guidedDescription = rows[0]?.description || rows[1]?.description || '';

  // Distinct account list present in standard/custom chart of accounts or entries
  const accountList = useMemo(() => {
    const map = new Map<string, { code: string; title: string }>();
    STANDARD_CHART_OF_ACCOUNTS.forEach(a => map.set(a.code, { code: a.code, title: a.title }));
    getAllAccountMoeins().forEach(m => {
      map.set(m.code, { code: m.code, title: m.title });
    });
    accountingEntries.forEach(e => {
      if (e.accountCode && !map.has(e.accountCode)) {
        map.set(e.accountCode, { code: e.accountCode, title: e.accountTitle });
      }
    });
    return Array.from(map.values()).sort((a, b) => a.code.localeCompare(b.code));
  }, [accountingEntries]);

  // Ledger calculation with running balance
  const ledgerEntriesWithBalance = useMemo(() => {
    // Filter by selected account if not 'all'
    let list = accountingEntries;
    if (selectedAccountCode !== 'all') {
      list = list.filter(e => e.accountCode === selectedAccountCode);
    }

    const withBalances = getEntriesWithRunningBalance(list);

    if (!searchQuery.trim()) return withBalances;
    const q = searchQuery.toLowerCase();
    return withBalances.filter(item =>
      item.description.toLowerCase().includes(q) ||
      item.accountTitle.toLowerCase().includes(q) ||
      item.accountCode.includes(q) ||
      item.documentNumber.includes(q)
    );
  }, [accountingEntries, selectedAccountCode, searchQuery]);

  useEffect(() => {
    const scrollElement = ledgerHorizontalScrollRef.current;
    if (!scrollElement || activeTab !== 'ledger') {
      setLedgerHorizontalScroll({ position: 0, max: 0 });
      return;
    }

    const updateScrollControl = () => {
      const max = Math.max(0, scrollElement.scrollWidth - scrollElement.clientWidth);
      const position = Math.min(max, Math.max(0, scrollElement.scrollLeft));
      setLedgerHorizontalScroll(current =>
        current.max === max && current.position === position
          ? current
          : { position, max }
      );
    };

    scrollElement.addEventListener('scroll', updateScrollControl, { passive: true });
    window.addEventListener('resize', updateScrollControl);
    const resizeObserver = typeof ResizeObserver === 'undefined'
      ? null
      : new ResizeObserver(updateScrollControl);
    resizeObserver?.observe(scrollElement);
    const table = scrollElement.querySelector('table');
    if (table) resizeObserver?.observe(table);
    updateScrollControl();

    const initialScrollFrame = window.requestAnimationFrame(() => {
      if (scrollElement.scrollWidth > scrollElement.clientWidth && scrollElement.scrollLeft === 0) {
        scrollElement.scrollLeft = scrollElement.scrollWidth - scrollElement.clientWidth;
      }
    });

    return () => {
      window.cancelAnimationFrame(initialScrollFrame);
      scrollElement.removeEventListener('scroll', updateScrollControl);
      window.removeEventListener('resize', updateScrollControl);
      resizeObserver?.disconnect();
    };
  }, [activeTab, ledgerEntriesWithBalance]);

  const selectedAccountSummary = useMemo(() => {
    if (selectedAccountCode === 'all') return null;

    const accountEntries = searchQuery.trim()
      ? ledgerEntriesWithBalance
      : accountingEntries.filter(entry => entry.accountCode === selectedAccountCode);
    const totalDebit = accountEntries.reduce((total, entry) => total + (Number(entry.debit) || 0), 0);
    const totalCredit = accountEntries.reduce((total, entry) => total + (Number(entry.credit) || 0), 0);
    const balance = totalDebit - totalCredit;

    return { totalDebit, totalCredit, balance, isSearchFiltered: Boolean(searchQuery.trim()) };
  }, [accountingEntries, selectedAccountCode, searchQuery, ledgerEntriesWithBalance]);

  // Trial balance calculations (تراز آزمایشی سرفصل‌های دفتر کل)
  const trialBalance = useMemo(() => {
    const accMap = new Map<string, { code: string; title: string; totalDebit: number; totalCredit: number }>();

    accountingEntries.forEach(e => {
      const existing = accMap.get(e.accountCode) || {
        code: e.accountCode,
        title: e.accountTitle,
        totalDebit: 0,
        totalCredit: 0
      };
      existing.totalDebit += e.debit;
      existing.totalCredit += e.credit;
      accMap.set(e.accountCode, existing);
    });

    const rows = Array.from(accMap.values()).map(acc => {
      const diff = acc.totalDebit - acc.totalCredit;
      return {
        ...acc,
        balanceDebit: diff > 0 ? diff : 0,
        balanceCredit: diff < 0 ? Math.abs(diff) : 0
      };
    }).sort((a, b) => a.code.localeCompare(b.code));

    const grandDebit = rows.reduce((s, r) => s + r.totalDebit, 0);
    const grandCredit = rows.reduce((s, r) => s + r.totalCredit, 0);
    const grandBalDebit = rows.reduce((s, r) => s + r.balanceDebit, 0);
    const grandBalCredit = rows.reduce((s, r) => s + r.balanceCredit, 0);

    return { rows, grandDebit, grandCredit, grandBalDebit, grandBalCredit, isBalanced: grandDebit === grandCredit };
  }, [accountingEntries]);

  // Contacts Review Calculations (مرور حساب‌های معین و تفصیلی اشخاص)
  const contactReviews = useMemo(() => {
    return clients.map(client => {
      const clientLedger = getClientLedgerSummary(accountingEntries, client.id, client.name);
      const clientEntries = clientLedger.entries;
      let totalDebit = clientLedger.totalDebit;
      let totalCredit = clientLedger.totalCredit;

      const clientInvoices = (invoices || []).filter(
        inv => inv.clientId === client.id && inv.type !== 'proforma' && inv.type !== 'proforma_sale' && inv.type !== 'proforma_purchase'
      );
      const clientChecks = (checks || []).filter(c => c.clientId === client.id);
      const clientTxns = (transactions || []).filter(t => t.clientId === client.id);

      // Current balance: either direct from client record or from debit - credit
      const currentBalance = clientEntries.length > 0
        ? clientLedger.balance
        : (client.balance !== undefined ? Number(client.balance) : 0);

      // If accounting entries were not generated for initial balance or prior records
      if (totalDebit === 0 && totalCredit === 0 && currentBalance !== 0) {
        if (currentBalance > 0) totalDebit = currentBalance;
        else totalCredit = Math.abs(currentBalance);
      }

      const totalTurnover = totalDebit + totalCredit;

      const diagnosis: 'بدهکار' | 'بستانکار' | 'تسویه' =
        currentBalance > 0 ? 'بدهکار' : currentBalance < 0 ? 'بستانکار' : 'تسویه';
      const diagnosisShort: 'بد' | 'بس' | '—' =
        currentBalance > 0 ? 'بد' : currentBalance < 0 ? 'بس' : '—';

      const creditLimit = client.creditLimit || 0;
      const creditUsagePercent = (creditLimit > 0 && currentBalance > 0)
        ? Math.min(100, Math.round((currentBalance / creditLimit) * 100))
        : 0;
      const isCreditExceeded = creditLimit > 0 && currentBalance > creditLimit;

      const allDates = [
        ...clientEntries.map(e => e.date),
        ...clientInvoices.map(i => i.date),
        ...clientTxns.map(t => t.date),
        ...clientChecks.map(c => c.issueDate)
      ].filter(Boolean);
      const lastActivityDate = allDates.sort().reverse()[0] || '—';

      return {
        client,
        clientEntries,
        totalDebit,
        totalCredit,
        totalTurnover,
        currentBalance,
        diagnosis,
        diagnosisShort,
        invoiceCount: clientInvoices.length,
        checkCount: clientChecks.length,
        txnCount: clientTxns.length,
        totalRecords: clientEntries.length + clientInvoices.length + clientChecks.length + clientTxns.length,
        creditLimit,
        creditUsagePercent,
        isCreditExceeded,
        lastActivityDate
      };
    });
  }, [clients, accountingEntries, invoices, checks, transactions]);

  // Filtered and sorted contacts
  const filteredContacts = useMemo(() => {
    let list = contactReviews;

    // Search
    if (contactSearchQuery.trim()) {
      const q = contactSearchQuery.trim().toLowerCase();
      list = list.filter(item => {
        const c = item.client;
        return (
          (c.name || '').toLowerCase().includes(q) ||
          (c.companyName || '').toLowerCase().includes(q) ||
          (c.phone || '').toLowerCase().includes(q) ||
          (c.nationalCode || '').toLowerCase().includes(q) ||
          (c.economicCode || '').toLowerCase().includes(q) ||
          (c.id || '').toLowerCase().includes(q)
        );
      });
    }

    // Status filter
    if (contactStatusFilter === 'debtor') {
      list = list.filter(item => item.currentBalance > 0);
    } else if (contactStatusFilter === 'creditor') {
      list = list.filter(item => item.currentBalance < 0);
    } else if (contactStatusFilter === 'settled') {
      list = list.filter(item => item.currentBalance === 0);
    }

    // Type filter
    if (contactTypeFilter !== 'all') {
      list = list.filter(item => (item.client.type || 'individual') === contactTypeFilter);
    }

    // Sort
    return [...list].sort((a, b) => {
      if (contactSortBy === 'highest_debt') {
        return b.currentBalance - a.currentBalance;
      }
      if (contactSortBy === 'highest_credit') {
        return a.currentBalance - b.currentBalance;
      }
      if (contactSortBy === 'highest_turnover') {
        return b.totalTurnover - a.totalTurnover;
      }
      if (contactSortBy === 'name') {
        return (a.client.name || '').localeCompare(b.client.name || '', 'fa');
      }
      return 0;
    });
  }, [contactReviews, contactSearchQuery, contactStatusFilter, contactTypeFilter, contactSortBy]);

  // Paginated contacts slice
  const contactTotalPages = Math.max(1, Math.ceil(filteredContacts.length / contactPageSize));
  const effectiveContactPage = Math.min(contactCurrentPage, contactTotalPages);
  const paginatedContacts = useMemo(() => {
    const startIndex = (effectiveContactPage - 1) * contactPageSize;
    return filteredContacts.slice(startIndex, startIndex + contactPageSize);
  }, [filteredContacts, effectiveContactPage, contactPageSize]);

  // Overall Contact Ledger Stats
  const contactStats = useMemo(() => {
    const totalCount = clients.length;
    const debtorContacts = contactReviews.filter(r => r.currentBalance > 0);
    const creditorContacts = contactReviews.filter(r => r.currentBalance < 0);
    const settledContacts = contactReviews.filter(r => r.currentBalance === 0);

    const totalDebtorsBalance = debtorContacts.reduce((s, r) => s + r.currentBalance, 0);
    const totalCreditorsBalance = creditorContacts.reduce((s, r) => s + Math.abs(r.currentBalance), 0);
    const netBalance = totalDebtorsBalance - totalCreditorsBalance;
    const totalDebitTurnover = contactReviews.reduce((s, r) => s + r.totalDebit, 0);
    const totalCreditTurnover = contactReviews.reduce((s, r) => s + r.totalCredit, 0);

    return {
      totalCount,
      debtorsCount: debtorContacts.length,
      creditorsCount: creditorContacts.length,
      settledCount: settledContacts.length,
      totalDebtorsBalance,
      totalCreditorsBalance,
      netBalance,
      totalDebitTurnover,
      totalCreditTurnover
    };
  }, [clients, contactReviews]);

  const viewClientInLedger = (client: Client) => {
    setSelectedAccountCode('all');
    setSearchQuery(client.name);
    setActiveTab('ledger');
  };

  const getSoftNatureHint = (accountCode: string, side: 'debit' | 'credit'): string | null => {
    if (side === 'debit' && accountCode.startsWith('401')) {
      return 'ماهیت عادی حساب‌های درآمد «بستانکار» است؛ ثبت بدهکار معمولاً برای اصلاح یا برگشت درآمد کاربرد دارد.';
    }
    if (side === 'credit' && (accountCode.startsWith('501') || accountCode.startsWith('601'))) {
      return 'ماهیت عادی حساب‌های هزینه و بهای تمام‌شده «بدهکار» است؛ ثبت بستانکار معمولاً برای اصلاح یا برگشت سند است.';
    }
    return null;
  };

  const handleRowChange = (index: number, field: string, value: any) => {
    setJournalError(null);
    const updated = [...rows];
    updated[index] = { ...updated[index], [field]: value };

    if (field === 'accountCode') {
      const standard = STANDARD_CHART_OF_ACCOUNTS.find(a => a.code === value);
      if (standard) {
        updated[index].accountTitle = standard.title;
      }
      updated[index].tafsiliCode = undefined;
      updated[index].tafsiliTitle = undefined;
      updated[index].tafsiliType = undefined;
    } else if (field === 'debit' && Number(value) > 0) {
      updated[index].credit = 0;
    } else if (field === 'credit' && Number(value) > 0) {
      updated[index].debit = 0;
    }

    setRows(updated);
  };

  const updateGuidedAmount = (rawAmount: number) => {
    const safeAmount = Math.max(0, Number.isFinite(rawAmount) ? rawAmount : 0);
    setJournalError(null);
    setRows(prev => {
      const debitSide = prev[0] || { accountCode: '10102', accountTitle: 'بانک‌ها و حساب‌های جاری', debit: 0, credit: 0, description: '' };
      const creditSide = prev[1] || { accountCode: '40102', accountTitle: 'درآمد ارائه خدمات فنی و مهندسی', debit: 0, credit: 0, description: '' };
      return [
        { ...debitSide, debit: safeAmount, credit: 0 },
        { ...creditSide, debit: 0, credit: safeAmount }
      ];
    });
  };

  const updateGuidedDescription = (desc: string) => {
    setJournalError(null);
    setRows(prev => {
      const debitSide = prev[0] || { accountCode: '10102', accountTitle: 'بانک‌ها و حساب‌های جاری', debit: 0, credit: 0, description: '' };
      const creditSide = prev[1] || { accountCode: '40102', accountTitle: 'درآمد ارائه خدمات فنی و مهندسی', debit: 0, credit: 0, description: '' };
      return [
        { ...debitSide, description: desc },
        { ...creditSide, description: desc }
      ];
    });
  };

  const swapGuidedSides = () => {
    setJournalError(null);
    setRows(prev => {
      if (prev.length < 2) return prev;
      const amount = prev[0].debit || prev[1].credit || 0;
      const newDebit = { ...prev[1], debit: amount, credit: 0 };
      const newCredit = { ...prev[0], debit: 0, credit: amount };
      return [newDebit, newCredit];
    });
  };

  const applyGuidedPreset = (debitCode: string, creditCode: string, presetDescription: string) => {
    setJournalError(null);
    const debitAccount = STANDARD_CHART_OF_ACCOUNTS.find(a => a.code === debitCode);
    const creditAccount = STANDARD_CHART_OF_ACCOUNTS.find(a => a.code === creditCode);
    if (!debitAccount || !creditAccount) return;
    const currentAmount = rows[0]?.debit || rows[1]?.credit || 0;
    const nextDesc = guidedDescription.trim() ? guidedDescription : presetDescription;
    setRows([
      {
        accountCode: debitAccount.code,
        accountTitle: debitAccount.title,
        debit: currentAmount,
        credit: 0,
        description: nextDesc
      },
      {
        accountCode: creditAccount.code,
        accountTitle: creditAccount.title,
        debit: 0,
        credit: currentAmount,
        description: nextDesc
      }
    ]);
  };

  const switchEntryMode = (nextMode: 'guided' | 'compound') => {
    setJournalError(null);
    if (nextMode === 'guided') {
      const active = rows.filter(r => r.debit > 0 || r.credit > 0);
      if (active.length > 2) {
        setJournalError('این سند بیش از ۲ ردیف فعال دارد و برای حفظ ساختار مرکب باید در حالت چندردیفه ثبت شود.');
        return;
      }
      const firstDebit = rows.find(r => r.debit > 0) || rows[0];
      const firstCredit = rows.find(r => r.credit > 0 && r !== firstDebit) || rows[1] || {
        accountCode: '40102', accountTitle: 'درآمد ارائه خدمات فنی و مهندسی', debit: 0, credit: 0, description: ''
      };
      const amount = firstDebit.debit || firstCredit.credit || 0;
      const sharedDesc = firstDebit.description || firstCredit.description || '';
      setRows([
        { ...firstDebit, debit: amount, credit: 0, description: sharedDesc },
        { ...firstCredit, debit: 0, credit: amount, description: sharedDesc }
      ]);
    }
    setEntryMode(nextMode);
  };

  const autoBalanceRow = (index: number) => {
    setJournalError(null);
    const otherDebit = rows.reduce((sum, r, i) => (i === index ? sum : sum + (Number(r.debit) || 0)), 0);
    const otherCredit = rows.reduce((sum, r, i) => (i === index ? sum : sum + (Number(r.credit) || 0)), 0);
    const net = otherDebit - otherCredit;
    const updated = [...rows];
    if (net > 0.009) {
      updated[index] = { ...updated[index], debit: 0, credit: Number(net.toFixed(2)) };
    } else if (net < -0.009) {
      updated[index] = { ...updated[index], debit: Number(Math.abs(net).toFixed(2)), credit: 0 };
    }
    setRows(updated);
  };

  const renderRowTafsiliControl = (row: (typeof rows)[number], idx: number) => {
    if (['10101', '10102'].includes(row.accountCode)) {
      const wantCash = row.accountCode === '10101';
      const matchingAccounts = tenantBankAccounts.filter(account => {
        const isCash = account.accountType === 'cash' || (!account.accountType && account.accountCode === '10101');
        return wantCash ? isCash : !isCash;
      });
      const selectedAccount = matchingAccounts.find(account => account.id === row.tafsiliCode);
      return (
        <div className="space-y-1">
          <select
            value={row.tafsiliCode || ''}
            onChange={event => {
              setJournalError(null);
              const bank = matchingAccounts.find(item => item.id === event.target.value);
              const updated = [...rows];
              updated[idx] = {
                ...updated[idx],
                tafsiliCode: bank?.id,
                tafsiliTitle: bank?.bankName,
                tafsiliType: bank ? 'bank_fund' : undefined
              };
              setRows(updated);
            }}
            className="w-full p-2 bg-white border border-blue-200 rounded-lg text-xs"
          >
            <option value="">
              {matchingAccounts.length === 0
                ? (wantCash ? 'ابتدا یک صندوق در بخش بانک‌ها و صندوق تعریف کنید' : 'ابتدا یک حساب بانکی در بخش بانک‌ها و صندوق تعریف کنید')
                : (wantCash ? 'انتخاب صندوق مشخص *' : 'انتخاب حساب بانکی مشخص *')}
            </option>
            {matchingAccounts.map(account => (
              <option key={account.id} value={account.id}>
                {account.bankName}{account.accountNumber ? ` (${account.accountNumber})` : ''} — موجودی: {formatCurrency(account.balance, settings.currency)}
              </option>
            ))}
          </select>
          {!wantCash && selectedAccount && (
            <span className="flex items-center gap-2 text-[10px] text-slate-500">
              <BankLogo bankName={selectedAccount.bankName} />
              <span>{selectedAccount.bankName} — {selectedAccount.accountNumber || 'بدون شماره'}</span>
            </span>
          )}
        </div>
      );
    }

    if (['30101', '30102'].includes(row.accountCode)) {
      return (
        <select
          value={row.tafsiliCode || ''}
          onChange={event => {
            setJournalError(null);
            const partner = getUnifiedFloatingTafsiliList(clients).find(item =>
              item.type === 'partner' && item.code === event.target.value &&
              item.tenantId === effectiveTenantId
            );
            const updated = [...rows];
            updated[idx] = {
              ...updated[idx],
              tafsiliCode: partner?.code,
              tafsiliTitle: partner?.title,
              tafsiliType: partner ? 'partner' : undefined
            };
            setRows(updated);
          }}
          className="w-full p-2 bg-white border border-slate-200 rounded-lg text-xs"
        >
          <option value="">انتخاب شریک یا سهامدار برای تفصیلی</option>
          {getUnifiedFloatingTafsiliList(clients)
            .filter(item => item.type === 'partner' && item.isActive !== false && item.tenantId === effectiveTenantId)
            .map(partner => (
              <option key={partner.id} value={partner.code}>{partner.code} - {partner.title}</option>
            ))}
        </select>
      );
    }

    return null;
  };

  const handleAddRow = () => {
    setRows([...rows, { accountCode: '10101', accountTitle: 'صندوق و موجودی نقد', debit: 0, credit: 0, description: '' }]);
  };

  const handleRemoveRow = (index: number) => {
    if (rows.length <= 2) return;
    setRows(rows.filter((_, i) => i !== index));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setJournalError(null);
    const activeRows = rows.filter(row => row.debit > 0 || row.credit > 0);
    if (activeRows.length < 2) {
      setJournalError('مبلغ سند باید بزرگ‌تر از صفر باشد تا هر دو طرف سند ثبت شوند.');
      return;
    }
    if (entryMode === 'guided' && rows[0] && rows[1]) {
      const sameAccount = rows[0].accountCode === rows[1].accountCode;
      const sameTafsili = (rows[0].tafsiliCode || '') === (rows[1].tafsiliCode || '');
      if (sameAccount && sameTafsili) {
        setJournalError('حساب بدهکار و بستانکار نمی‌توانند کاملاً یکسان باشند (در انتقال بین دو بانک، دو حساب متفاوت انتخاب کنید).');
        return;
      }
    }
    const openingSpecificCodes = new Set(['30101', '30102', '30103', '30201', '20601', '20602', '20603', '20604', '20605', '21101']);
    const openingSpecificRows = activeRows.filter(row => openingSpecificCodes.has(row.accountCode));
    if (settings.openingPeriodStatus === 'in_progress' && openingSpecificRows.length > 0) {
      if (!documentNumber.trim().startsWith('DOC-OPN-')) {
        setJournalError('شماره سند افتتاحیه باید با DOC-OPN- آغاز شود.');
        return;
      }
      if (openingSpecificRows.some(row => !row.description.trim())) {
        setJournalError('شرح هر آرتیکل افتتاحیه سرمایه یا دارایی ثابت الزامی است.');
        return;
      }
      if (activeRows.some(row => ['30101', '30102'].includes(row.accountCode) && (!row.tafsiliCode || row.tafsiliType !== 'partner'))) {
        setJournalError('برای سرمایه و حساب جاری شرکا، تفصیلی نوع «شریک/سهامدار» را انتخاب کنید.');
        return;
      }
    }
    if (activeRows.some(row => ['10101', '10102'].includes(row.accountCode) && (!row.tafsiliCode || row.tafsiliType !== 'bank_fund'))) {
      setJournalError('برای ردیف‌های صندوق (۱۰۱۰۱) یا بانک (۱۰۱۰۲)، انتخاب حساب صندوق یا بانکی مشخص الزامی است تا مقصد واریز/برداشت در خزانه مشخص شود.');
      return;
    }
    const requiresCounterparty = activeRows.some(row => row.accountCode?.startsWith('102') || row.accountCode?.startsWith('201'));
    if (requiresCounterparty && !clientId.trim()) {
      setJournalError('ثبت سند بدون انتخاب مخاطب مجاز نیست. برای حساب‌های دریافتنی (۱۰۲) و پرداختنی (۲۰۱) انتخاب طرف‌حساب الزامی است.');
      return;
    }
    if (!validation.isValid) {
      setJournalError(`سند ناتراز است! اختلاف بدهکار و بستانکار: ${validation.discrepancy.toLocaleString('fa-IR')} ${settings.currency}`);
      return;
    }

    const entriesToAdd = activeRows.map(row => ({
      documentNumber,
      date,
      description: row.description || `سند شماره ${documentNumber}`,
      accountCode: row.accountCode,
      accountTitle: row.accountTitle,
      debit: Number(row.debit) || 0,
      credit: Number(row.credit) || 0,
      clientId: clientId || undefined,
      tafsiliCode: row.tafsiliCode,
      tafsiliTitle: row.tafsiliTitle,
      tafsiliType: row.tafsiliType
    }));
    try {
      await postAccountingEntriesWithTreasurySync(entriesToAdd);
    } catch (submitError: any) {
      setJournalError(submitError?.message || 'خطا در ثبت سند در دفتر کل و خزانه.');
      return;
    }

    setManualJournalPageOpen(false);
    setJournalError(null);
    setEntryMode('guided');
    setClientId('');
    setDocumentNumber(`${100 + accountingEntries.length + 2}`);
    setRows([
      { accountCode: '10102', accountTitle: 'بانک‌ها و حساب‌های جاری', debit: 0, credit: 0, description: '' },
      { accountCode: '40102', accountTitle: 'درآمد ارائه خدمات فنی و مهندسی', debit: 0, credit: 0, description: '' }
    ]);
  };

  return (
    <div className="space-y-4" id="ledger-module">
      {!isManualJournalPageOpen && (
      <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-[var(--habino-ink)]" id="ledger-title">دفتر کل و دفتر روزنامه حسابداری</h2>
          <p className="text-xs text-[var(--habino-ink-muted)] mt-0.5">مشاهده کارت حساب‌های دفتر کل، مانده در گردش، دفتر روزنامه ترتیبی و تراز آزمایشی</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={handlePrintReport}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-[var(--habino-surface)] hover:bg-slate-200 text-[var(--habino-ink)] border border-[var(--habino-border)] rounded-xl text-xs font-semibold transition-colors cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            چاپ گزارش
          </button>
          <button
            onClick={() => {
              setJournalError(null);
              setDate(getCurrentJalaliDate());
              setManualJournalPageOpen(true);
              scrollLedgerPageToTop();
            }}
            className="flex items-center gap-2 px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-semibold shadow-xs transition-colors cursor-pointer"
            id="create-journal-entry-btn"
          >
            <Plus className="w-4 h-4" />
            ثبت سند حسابداری دستی
          </button>
        </div>
      </div>

      {/* KPI Cards (only on summary views; Chart of Accounts, Tafsili, Closing, OCR & Verification render their own compact summary) */}
      {activeTab === 'contacts' ? (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div className="bg-[var(--habino-surface)] p-4 rounded-2xl border border-[var(--habino-border)] shadow-2xs">
            <span className="text-xs font-semibold text-[var(--habino-ink-muted)]">کل طرف‌حساب‌های تجاری</span>
            <p className="text-lg font-bold text-[var(--habino-ink)] mt-1 font-mono">{contactStats.totalCount} مخاطب</p>
            <div className="flex items-center gap-1.5 mt-1 text-[11px] text-[var(--habino-ink-muted)]">
              <span className="text-emerald-700 dark:text-emerald-400 font-bold">{contactStats.debtorsCount} بد</span>
              <span>•</span>
              <span className="text-rose-700 dark:text-rose-400 font-bold">{contactStats.creditorsCount} بس</span>
              <span>•</span>
              <span>{contactStats.settledCount} تسویه</span>
            </div>
          </div>

          <div className="bg-[var(--habino-surface)] p-4 rounded-2xl border border-[var(--habino-border)] shadow-2xs">
            <span className="text-xs font-semibold text-[var(--habino-ink-muted)]">مجموع مطالبات (بدهکاران تجاری)</span>
            <p className="text-lg font-bold text-emerald-700 dark:text-emerald-400 mt-1">
              {formatCurrency(contactStats.totalDebtorsBalance, settings.currency)}
            </p>
            <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium">طلب قطعی از مشتریان و خریداران</span>
          </div>

          <div className="bg-[var(--habino-surface)] p-4 rounded-2xl border border-[var(--habino-border)] shadow-2xs">
            <span className="text-xs font-semibold text-[var(--habino-ink-muted)]">مجموع تعهدات (بستانکاران تجاری)</span>
            <p className="text-lg font-bold text-rose-700 dark:text-rose-400 mt-1">
              {formatCurrency(contactStats.totalCreditorsBalance, settings.currency)}
            </p>
            <span className="text-[11px] text-rose-600 dark:text-rose-400 font-medium">بدهی قطعی به تأمین‌کنندگان و طلبکاران</span>
          </div>

          <div className="bg-[var(--habino-surface)] p-4 rounded-2xl border border-[var(--habino-border)] shadow-2xs">
            <span className="text-xs font-semibold text-[var(--habino-ink-muted)]">خالص موازنه طرف‌حساب‌ها</span>
            <p className={`text-lg font-bold mt-1 ${
              contactStats.netBalance > 0 ? 'text-emerald-700 dark:text-emerald-400' :
              contactStats.netBalance < 0 ? 'text-rose-700 dark:text-rose-400' :
              'text-[var(--habino-ink)]'
            }`}>
              {formatCurrency(Math.abs(contactStats.netBalance), settings.currency)}
            </p>
            <span className={`text-[11px] font-medium ${
              contactStats.netBalance > 0 ? 'text-emerald-600 dark:text-emerald-400' :
              contactStats.netBalance < 0 ? 'text-rose-600 dark:text-rose-400' :
              'text-[var(--habino-ink-muted)]'
            }`}>
              {contactStats.netBalance > 0 ? 'مازاد مطالبات (بدهکار خالص)' :
               contactStats.netBalance < 0 ? 'مازاد تعهدات (بستانکار خالص)' :
               'تراز دقیق حساب‌های اشخاص'}
            </span>
          </div>
        </div>
      ) : (activeTab === 'journal' || activeTab === 'ledger' || activeTab === 'trial') ? (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div className="bg-[var(--habino-surface)] p-4 rounded-2xl border border-[var(--habino-border)] shadow-2xs">
            <span className="text-xs font-semibold text-[var(--habino-ink-muted)]">تعداد رکوردهای ثبتی</span>
            <p className="text-lg font-bold text-[var(--habino-ink)] mt-1 font-mono">{accountingEntries.length} آرتیکل</p>
            <span className="text-[11px] text-[var(--habino-brand)] font-medium">سند رسمی دوطرفه</span>
          </div>

          <div className="bg-[var(--habino-surface)] p-4 rounded-2xl border border-[var(--habino-border)] shadow-2xs">
            <span className="text-xs font-semibold text-[var(--habino-ink-muted)]">گردش بدهکار کل</span>
            <p className="text-lg font-bold text-emerald-700 dark:text-emerald-400 mt-1">
              {formatCurrency(trialBalance.grandDebit, settings.currency)}
            </p>
            <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium">دفاتر مالی هابینو</span>
          </div>

          <div className="bg-[var(--habino-surface)] p-4 rounded-2xl border border-[var(--habino-border)] shadow-2xs">
            <span className="text-xs font-semibold text-[var(--habino-ink-muted)]">گردش بستانکار کل</span>
            <p className="text-lg font-bold text-rose-700 dark:text-rose-400 mt-1">
              {formatCurrency(trialBalance.grandCredit, settings.currency)}
            </p>
            <span className="text-[11px] text-rose-600 dark:text-rose-400 font-medium">طرف بستانکار اسناد</span>
          </div>

          <div className="bg-[var(--habino-surface)] p-4 rounded-2xl border border-[var(--habino-border)] shadow-2xs">
            <span className="text-xs font-semibold text-[var(--habino-ink-muted)]">وضعیت توازن دفاتر</span>
            <div className="flex items-center gap-1.5 mt-2">
              {trialBalance.isBalanced ? (
                <>
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  <span className="text-sm font-bold text-emerald-700 dark:text-emerald-400">کاملاً متوازن (تراز)</span>
                </>
              ) : (
                <>
                  <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                  <span className="text-sm font-bold text-rose-700 dark:text-rose-400">دارای ناترازی اسناد</span>
                </>
              )}
            </div>
            <span className="text-[11px] text-[var(--habino-ink-muted)] font-medium">مبتنی بر منطق سه‌سطحی</span>
          </div>
        </div>
      ) : null}

      {/* Navigation Tabs between Chart / Journal / Ledger / Tafsili / Trial Balance / Contacts */}
      <div className="bg-[var(--habino-surface)] p-3 rounded-2xl border border-[var(--habino-border)] shadow-2xs flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            onClick={() => setActiveTab('chart')}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'chart'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
            id="ledger-tab-chart"
          >
            <FolderTree className="w-3.5 h-3.5" />
            سرفصل‌های ۳ سطحی (گروه، کل، معین)
          </button>
          <button
            onClick={() => setActiveTab('journal')}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'journal'
                ? 'bg-slate-900 text-white shadow-xs'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
            id="ledger-tab-journal"
          >
            <Layers className="w-3.5 h-3.5" />
            دفتر روزنامه ترتیبی (Journal)
          </button>
          <button
            onClick={() => setActiveTab('ledger')}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'ledger'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
            id="ledger-tab-ledger"
          >
            <BookOpen className="w-3.5 h-3.5" />
            دفتر کل و معین حساب‌ها
          </button>
          <button
            onClick={() => setActiveTab('tafsili')}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'tafsili'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
            id="ledger-tab-tafsili"
          >
            <Users className="w-3.5 h-3.5" />
            تفصیلی شناور (اشخاص و شرکا)
          </button>
          <button
            onClick={() => setActiveTab('trial')}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'trial'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
            id="ledger-tab-trial"
          >
            <Scale className="w-3.5 h-3.5" />
            تراز آزمایشی ۲، ۴ و ۶ ستونی
          </button>
          <button
            onClick={() => setActiveTab('contacts')}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'contacts'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
            id="ledger-tab-contacts"
          >
            <UserCheck className="w-3.5 h-3.5" />
            مرور مخاطبین و مشتریان
          </button>
          <button
            onClick={() => setActiveTab('closing')}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'closing'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
            id="ledger-tab-closing"
          >
            <Calendar className="w-3.5 h-3.5" />
            بستن حساب‌ها و سال مالی
          </button>
          {isPlatformAdmin && <button
            onClick={() => setActiveTab('ocr')}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'ocr'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
            id="ledger-tab-ocr"
          >
            <Receipt className="w-3.5 h-3.5" />
            اتوماسیون و OCR اسناد
          </button>}
          {isPlatformAdmin && <button
            onClick={() => setActiveTab('verification')}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'verification'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
            id="ledger-tab-verification"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            آزمون خودکار تراز و دفتر کل
          </button>}
        </div>

        {/* Filter controls */}
        <div className="flex items-center gap-2 flex-wrap">
          {activeTab === 'ledger' && (
            <div className="relative">
              <select
                value={selectedAccountCode}
                onChange={e => setSelectedAccountCode(e.target.value)}
                className="pl-3 pr-7 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white text-slate-700 font-medium cursor-pointer"
              >
                <option value="all">همه حساب‌های کل و معین</option>
                {accountList.map(acc => (
                  <option key={acc.code} value={acc.code}>
                    {acc.code} - {acc.title}
                  </option>
                ))}
              </select>
            </div>
          )}

          {activeTab !== 'contacts' && (
            <div className="relative w-48 sm:w-60">
              <input
                type="text"
                placeholder="جستجو در شرح یا حساب..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                className="w-full pl-3 pr-8 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white"
              />
              <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-2.5" />
            </div>
          )}

          {activeTab === 'contacts' && (
            <div className="relative w-52 sm:w-72">
              <input
                type="text"
                placeholder="جستجو در نام، کد ملی، شماره تماس..."
                value={contactSearchQuery}
                onChange={e => setContactSearchQuery(e.target.value)}
                className="w-full pl-3 pr-8 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white font-medium"
              />
              <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-2.5" />
            </div>
          )}
        </div>
      </div>

      <div id="ledger-print-content">
      {/* VIEW: 3-Level Chart of Accounts (سرفصل‌های ۳ سطحی حسابداری) */}
      {activeTab === 'chart' && (
        <ChartOfAccountsView
          accountingEntries={accountingEntries}
          currency={settings.currency}
          onSelectMoein={(moeinCode) => {
            setSelectedAccountCode(moeinCode);
            setActiveTab('ledger');
          }}
        />
      )}

      {/* VIEW: Floating Tafsili (تفصیلی شناور اشخاص و شرکا) */}
      {activeTab === 'tafsili' && (
        <FloatingTafsiliView
          clients={clients}
          accountingEntries={accountingEntries}
          currency={settings.currency}
          onNavigateToEntry={(docNum) => {
            setSearchQuery(docNum);
            setActiveTab('journal');
          }}
        />
      )}

      {/* Fiscal year closing */}
      {activeTab === 'closing' && (
        <div className="space-y-4" id="fiscal-year-closing">
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-black text-amber-900">بستن حساب‌ها و سال مالی</h2>
                <p className="mt-1 text-xs leading-6 text-amber-800">صدور سند اختتامیه دوره و سند افتتاحیه سال بعد با استفاده از موتور اتمیک هابینو.</p>
              </div>
              <ShieldAlert className="h-5 w-5 shrink-0 text-amber-700" />
            </div>
          </div>

          <div className="grid gap-4 rounded-2xl border border-slate-200 bg-white p-4 lg:grid-cols-2">
            <label className="space-y-1 text-xs font-bold text-slate-700">
              سال مالی
              <input
                type="text"
                inputMode="numeric"
                value={fiscalYear}
                onChange={event => setFiscalYear(Number(event.target.value.replace(/\D/g,'')) || fiscalYear)}
                className="block w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </label>
            <label className="space-y-1 text-xs font-bold text-slate-700">
              تاریخ بستن حساب
              <CalendarJalaliDateInput value={closingDate} onChange={setClosingDate} className="block w-full" />
            </label>
            <label className="space-y-1 text-xs font-bold text-slate-700">
              حساب سود/زیان انباشته
              <select
                value={retainedEarningsAccountCode}
                onChange={event => setRetainedEarningsAccountCode(event.target.value)}
                className="block w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              >
                <option value="30201">30201 - سود (زیان) انباشته</option>
                <option value="30301">30301 - مازاد تجدید ارزیابی</option>
              </select>
            </label>
            <label className="space-y-1 text-xs font-bold text-slate-700">
              طرف‌حساب سیستمی/مالک *
              <select
                value={closingCounterpartyId}
                onChange={event => setClosingCounterpartyId(event.target.value)}
                className="block w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              >
                <option value="">انتخاب طرف‌حساب الزامی است</option>
                {clients.map(client => (
                  <option key={client.id} value={client.id}>{client.name}</option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid gap-3 rounded-2xl border border-[var(--habino-border)] bg-[var(--habino-surface)] p-4 sm:grid-cols-3">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-bold text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-100">
              جمع درآمدها: <strong className="text-emerald-800 dark:text-emerald-200">{formatCurrency(fiscalClosingPreview.totalRevenue, settings.currency)}</strong>
            </div>
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-bold text-rose-950 dark:border-rose-800 dark:bg-rose-950/70 dark:text-rose-100">
              جمع هزینه‌ها: <strong className="text-rose-800 dark:text-rose-200">{formatCurrency(fiscalClosingPreview.totalExpense, settings.currency)}</strong>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs font-bold text-slate-950 dark:border-slate-700 dark:bg-slate-900/70 dark:text-slate-100">
              سود/زیان خالص: <strong className="text-slate-900 dark:text-white">{formatCurrency(fiscalClosingPreview.netProfitOrLoss, settings.currency)}</strong>
            </div>
          </div>

          {closingError && (
            <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-bold text-rose-700">{closingError}</div>
          )}
          {closingResult && (
            <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-bold text-emerald-700">
              بستن سال {closingResult.fiscalYear} انجام شد؛ سود/زیان {formatCurrency(closingResult.netProfitOrLoss, settings.currency)}، {closingResult.closingEntriesCount} آرتیکل اختتامیه و {closingResult.openingEntriesCount} آرتیکل افتتاحیه ثبت شد.
            </div>
          )}

          <label className="flex items-start gap-2 rounded-xl border border-amber-200 bg-white p-3 text-xs leading-6">
            <input
              type="checkbox"
              checked={closingConfirmed}
              onChange={event => setClosingConfirmed(event.target.checked)}
              className="mt-1"
              disabled={!canCloseFiscalYear}
            />
            می‌دانم سند اختتامیه و افتتاحیه این عملیات قابل بازگشت نیست و فقط با تأیید نهایی صادر می‌شود.
          </label>
          <button
            type="button"
            onClick={handleCloseFiscalYear}
            disabled={!canCloseFiscalYear || closingBusy}
            className="rounded-xl bg-amber-600 px-4 py-2.5 text-xs font-bold text-white disabled:cursor-not-allowed disabled:opacity-50"
          >
            {closingBusy ? 'در حال بستن سال مالی...' : 'تأیید و بستن حساب‌ها'}
          </button>
        </div>
      )}

      {/* VIEW: Intelligent Document OCR & Automation Studio (اتوماسیون و اسکن اسناد مالی) */}
      {isPlatformAdmin && activeTab === 'ocr' && (
        <DocumentOcrStudio
          onNavigateToLedger={() => setActiveTab('journal')}
        />
      )}

      {/* VIEW: Automated Accounting Verification & Trial Balance Studio (آزمون خودکار تراز و دفتر کل) */}
      {isPlatformAdmin && activeTab === 'verification' && (
        <AccountingVerificationStudio
          onBack={() => setActiveTab('ledger')}
        />
      )}

      {/* VIEW 1: General Ledger (دفتر کل با مانده در گردش) */}
      {activeTab === 'ledger' && (
        <div id="general-ledger-view" className="scroll-mt-20 bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
          <div className="p-4 bg-slate-50/70 border-b border-slate-200 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-blue-600" />
              <span className="text-xs font-bold text-slate-800">
                {selectedAccountCode === 'all'
                  ? 'نمایش ترکیبی اقلام دفتر کل'
                  : `کارت دفتر کل حساب ${selectedAccountCode} - ${accountList.find(a => a.code === selectedAccountCode)?.title || ''}`}
              </span>
            </div>
            <span className="text-xs text-slate-500 font-mono">
              {ledgerEntriesWithBalance.length} گردش
            </span>
          </div>

          {selectedAccountSummary ? (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 bg-white border-b border-slate-200 text-xs">
              <div className="rounded-xl bg-emerald-50 p-3 text-emerald-800">
                <span className="block text-[10px]">{selectedAccountSummary.isSearchFiltered ? 'جمع بدهکار نتایج جست‌وجو' : 'جمع گردش بدهکار این حساب'}</span>
                <strong className="block mt-1 font-mono">{formatCurrency(selectedAccountSummary.totalDebit, settings.currency)}</strong>
              </div>
              <div className="rounded-xl bg-rose-50 p-3 text-rose-800">
                <span className="block text-[10px]">{selectedAccountSummary.isSearchFiltered ? 'جمع بستانکار نتایج جست‌وجو' : 'جمع گردش بستانکار این حساب'}</span>
                <strong className="block mt-1 font-mono">{formatCurrency(selectedAccountSummary.totalCredit, settings.currency)}</strong>
              </div>
              <div className="rounded-xl bg-blue-50 p-3 text-blue-900">
                <span className="block text-[10px]">{selectedAccountSummary.isSearchFiltered ? 'مانده نتایج جست‌وجو' : 'مانده نهایی این حساب'}</span>
                <strong className="block mt-1 font-mono">
                  {formatCurrency(Math.abs(selectedAccountSummary.balance), settings.currency)}
                  {' '}
                  {selectedAccountSummary.balance > 0 ? 'بدهکار' : selectedAccountSummary.balance < 0 ? 'بستانکار' : 'تسویه'}
                </strong>
              </div>
            </div>
          ) : (
            <div className="px-4 py-2.5 bg-blue-50 border-b border-blue-100 text-[11px] text-blue-900">
              مانده در این نمای ترکیبی برای هر حساب جداگانه است؛ ردیف درآمد و مالیات ماندهٔ همان حساب را نشان می‌دهد، نه بدهی مشتری. برای ماندهٔ فرید مقدم حساب دریافتنی ۱۰۲۰۱ را انتخاب کنید یا کارت حساب او را در «مرور مخاطبین» ببینید.
            </div>
          )}

          <div
            ref={ledgerHorizontalScrollRef}
            className="ledger-horizontal-scroll overflow-x-auto"
            role="region"
            aria-label="جدول دفتر کل؛ برای دیدن ستون‌های بیشتر، افقی پیمایش کنید"
            tabIndex={0}
            dir="ltr"
          >
            <table dir="rtl" className="w-full text-right border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
                  <th className="p-3 w-16 text-center">ردیف</th>
                  <th className="p-3 w-28 whitespace-nowrap">شماره سند</th>
                  <th className="p-3 w-28">تاریخ</th>
                  <th className="p-3 w-48 whitespace-nowrap">کد و عنوان حساب</th>
                  <th className="p-3 min-w-[18rem] whitespace-nowrap">شرح آرتیکل مالی</th>
                  <th className="p-3 text-left w-36">بدهکار</th>
                  <th className="p-3 text-left w-36">بستانکار</th>
                  <th className="p-3 w-24 text-center">پیگیری</th>
                  <th className="p-3 text-left w-36 bg-slate-100/60">مانده در گردش</th>
                  <th className="p-3 text-center w-16 bg-slate-100/60">تشخیص</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono">
                {ledgerEntriesWithBalance.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="p-8 text-center text-slate-400 font-sans">
                      هیچ تراکنش یا سندی برای این حساب در بازه جاری یافت نشد.
                    </td>
                  </tr>
                ) : (
                  ledgerEntriesWithBalance.map((item, idx) => (
                    <tr key={`${item.id || 'ledger'}-${idx}`} className="hover:bg-slate-50/60 transition-colors font-mono">
                      <td className="p-3 text-center text-slate-400 font-sans">{idx + 1}</td>
                      <td className="p-3 font-bold text-slate-800 whitespace-nowrap">#{item.documentNumber}</td>
                      <td className="p-3 text-slate-500">
                        <div>{item.date}</div>
                        <div className="mt-1 text-[10px] text-slate-400">ساعت {formatDocumentTime(item.created_at)}</div>
                      </td>
                      <td className="p-3 font-sans text-slate-800 whitespace-nowrap">
                        <span className="font-mono text-blue-600 font-bold ml-1">{item.accountCode}</span>
                        <span>{item.accountTitle}</span>
                      </td>
                      <td className="p-3 font-sans text-slate-700 whitespace-nowrap">{item.description}</td>
                      <td className="p-3 text-left font-bold text-emerald-700">
                        {item.debit > 0 ? formatCurrency(item.debit, settings.currency) : '—'}
                      </td>
                      <td className="p-3 text-left font-bold text-rose-700">
                        {item.credit > 0 ? formatCurrency(item.credit, settings.currency) : '—'}
                      </td>
                      <td className="p-3 text-left font-bold text-slate-900 bg-slate-50/40">
                        {formatCurrency(item.runningBalance, settings.currency)}
                      </td>
                      <td className="p-3 text-center font-sans font-bold bg-slate-50/40">
                        <span className={`px-1.5 py-0.5 rounded text-[10px] ${
                          item.balanceType === 'بد' ? 'bg-emerald-100 text-emerald-800' :
                          item.balanceType === 'بس' ? 'bg-rose-100 text-rose-800' :
                          'text-slate-400'
                        }`}>
                          {item.balanceType}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <div className="flex items-center gap-3 border-t border-slate-200 px-3 py-2" dir="ltr">
            <label
              htmlFor="ledger-horizontal-scroll-control"
              dir="rtl"
              className="shrink-0 text-[11px] font-semibold text-slate-500"
            >
              پیمایش افقی
            </label>
            <input
              id="ledger-horizontal-scroll-control"
              type="range"
              min={0}
              max={ledgerHorizontalScroll.max}
              value={Math.min(ledgerHorizontalScroll.position, ledgerHorizontalScroll.max)}
              disabled={ledgerHorizontalScroll.max === 0}
              onChange={event => {
                if (ledgerHorizontalScrollRef.current) {
                  ledgerHorizontalScrollRef.current.scrollLeft = Number(event.target.value);
                }
              }}
              aria-label="پیمایش افقی جدول دفتر کل"
              className="ledger-scroll-range min-w-0 flex-1"
            />
          </div>
        </div>
      )}

      {/* VIEW 2: General Journal (دفتر روزنامه ترتیبی) */}
      {activeTab === 'journal' && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
          <div className="p-4 bg-slate-50/70 border-b border-slate-200 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Layers className="w-4 h-4 text-slate-700" />
              <span className="text-xs font-bold text-slate-800">دفتر روزنامه ثبت تاریخی اسناد دوبل</span>
            </div>
            <span className="text-xs text-slate-500 font-mono">{accountingEntries.length} ردیف سند</span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
                  <th className="p-3 w-28">شماره سند</th>
                  <th className="p-3 w-28">تاریخ</th>
                  <th className="p-3 w-44">کد و عنوان حساب</th>
                  <th className="p-3">شرح آرتیکل سند</th>
                  <th className="p-3 text-left w-36">بدهکار</th>
                  <th className="p-3 text-left w-36">بستانکار</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono">
                {accountingEntries.map((e, idx) => (
                  <tr key={`${e.id || 'entry'}-${idx}`} className="hover:bg-slate-50/60 transition-colors">
                    <td className="p-3 font-bold text-slate-800">#{e.documentNumber}</td>
                    <td className="p-3 text-slate-500">
                      <div>{e.date}</div>
                      <div className="mt-1 text-[10px] text-slate-400">ساعت {formatDocumentTime(e.created_at)}</div>
                    </td>
                    <td className="p-3 font-sans text-slate-800">
                      <span className="text-blue-600 font-mono font-bold ml-1">{e.accountCode}</span> - {e.accountTitle}
                    </td>
                    <td className="p-3 font-sans text-slate-600">{e.description}</td>
                    <td className="p-3 text-left font-bold text-emerald-700">
                      {e.debit > 0 ? formatCurrency(e.debit, settings.currency) : '—'}
                    </td>
                    <td className="p-3 text-left font-bold text-rose-700">
                      {e.credit > 0 ? formatCurrency(e.credit, settings.currency) : '—'}
                    </td>
                    <td className="p-2 text-center">
                      <button
                        type="button"
                        onClick={() => setDocumentNoteEntry(e)}
                        className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-50"
                        aria-label={`یادداشت‌های سند ${e.documentNumber}`}
                      >
                        <MessageSquare className="h-4 w-4" />
                        یادداشت
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* VIEW 3: Multi-Column Trial Balance (تراز آزمایشی ۲، ۴ و ۶ ستونی) */}
      {activeTab === 'trial' && (
        <MultiColumnTrialBalanceView
          accountingEntries={accountingEntries}
          currency={settings.currency}
          tafsiliAccounts={getUnifiedFloatingTafsiliList(clients, effectiveTenantId, tenantBankAccounts)}
        />
      )}
      {documentNoteEntry && (
        <DocumentNotesPanel
          documentType="accounting_entry"
          documentId={documentNoteEntry.id}
          tenantId={documentNoteEntry.tenantId || activeTenant.id}
          title={`سند حسابداری ${documentNoteEntry.documentNumber}`}
          onClose={() => setDocumentNoteEntry(null)}
        />
      )}

      {/* VIEW 4: Contacts Account Review (مرور حساب اشخاص و طرف‌حساب‌ها در دفتر کل) */}
      {activeTab === 'contacts' && (
        <div className="space-y-4" id="contacts-ledger-review">
          {/* Contacts Sub-Toolbar */}
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            {/* Quick Status Filters */}
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-xs font-bold text-slate-500 ml-1">فیلتر وضعیت:</span>
              <button
                onClick={() => setContactStatusFilter('all')}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1 ${
                  contactStatusFilter === 'all'
                    ? 'bg-slate-900 text-white shadow-2xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                <span>همه طرف‌حساب‌ها</span>
                <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-white/20">
                  {toPersianDigits(contactStats.totalCount)}
                </span>
              </button>

              <button
                onClick={() => setContactStatusFilter('debtor')}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1 ${
                  contactStatusFilter === 'debtor'
                    ? 'bg-emerald-600 text-white shadow-2xs'
                    : 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                }`}
              >
                <ArrowUpRight className="w-3.5 h-3.5" />
                <span>بدهکاران تجاری (طلب شرکت)</span>
                <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-black/10">
                  {toPersianDigits(contactStats.debtorsCount)}
                </span>
              </button>

              <button
                onClick={() => setContactStatusFilter('creditor')}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1 ${
                  contactStatusFilter === 'creditor'
                    ? 'bg-rose-600 text-white shadow-2xs'
                    : 'bg-rose-50 text-rose-800 hover:bg-rose-100'
                }`}
              >
                <ArrowDownLeft className="w-3.5 h-3.5" />
                <span>بستانکاران تجاری (بدهی شرکت)</span>
                <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-black/10">
                  {toPersianDigits(contactStats.creditorsCount)}
                </span>
              </button>

              <button
                onClick={() => setContactStatusFilter('settled')}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1 ${
                  contactStatusFilter === 'settled'
                    ? 'bg-slate-700 text-white shadow-2xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                <CheckCircle2 className="w-3.5 h-3.5 text-slate-400" />
                <span>حساب‌های تسویه‌شده</span>
                <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-black/10">
                  {toPersianDigits(contactStats.settledCount)}
                </span>
              </button>
            </div>

            {/* Additional Type and Sorting controls */}
            <div className="flex items-center gap-2 flex-wrap">
              <div className="flex items-center gap-1.5 text-xs text-slate-500">
                <Filter className="w-3.5 h-3.5" />
                <select
                  value={contactTypeFilter}
                  onChange={e => setContactTypeFilter(e.target.value as any)}
                  className="bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:bg-white cursor-pointer"
                >
                  <option value="all">تمام ماهیت‌ها (حقیقی و حقوقی)</option>
                  <option value="individual">اشخاص حقیقی</option>
                  <option value="corporate">اشخاص حقوقی و شرکت‌ها</option>
                </select>
              </div>

              <div className="flex items-center gap-1.5 text-xs text-slate-500">
                <ArrowUpDown className="w-3.5 h-3.5" />
                <select
                  value={contactSortBy}
                  onChange={e => setContactSortBy(e.target.value as any)}
                  className="bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:bg-white cursor-pointer"
                >
                  <option value="highest_debt">بیشترین طلب (بدهکارترین)</option>
                  <option value="highest_credit">بیشترین تعهد (بستانکارترین)</option>
                  <option value="highest_turnover">بیشترین گردش مالی</option>
                  <option value="name">مرتب‌سازی الفبایی نام</option>
                </select>
              </div>
            </div>
          </div>

          {/* Contacts Table */}
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
            <div className="p-4 bg-slate-50/70 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2">
                  <BookOpen className="w-4 h-4 text-indigo-600" />
                  جدول کارنامه و مرور مانده حساب‌های معین و تفصیلی اشخاص
                  <FieldHelpTooltip content="این نمایه مانده‌ها را مستقیماً از دفاتر کل، فاکتورها، چک‌ها و تراکنش‌ها استخراج می‌کند." />
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  ارتباط مستقیم دفاتر کل، فاکتورهای فروش و خرید، اسناد دریافتنی/پرداختنی و ریز تراکنش‌ها
                </p>
              </div>
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-600">
                <button
                  type="button"
                  onClick={() => exportContactsLedgerToCsv(filteredContacts, settings.currency, settings.name)}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer shadow-2xs"
                  title="دانلود فایل اکسل (CSV) مرور حساب‌های تفصیلی طرف‌حساب‌ها"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>خروجی اکسل کارنامه</span>
                </button>
                <span className="px-2.5 py-1.5 bg-white rounded-xl border border-slate-200 shadow-2xs">
                  نمایش {toPersianDigits(paginatedContacts.length)} از {toPersianDigits(filteredContacts.length)} طرف‌حساب
                </span>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs" id="contacts-ledger-table">
                <thead className="bg-slate-100/90 text-slate-700 font-bold border-b border-slate-200 select-none">
                  <tr>
                    <th className="p-3 w-12 text-center">ردیف</th>
                    <th className="p-3 min-w-[200px]">طرف‌حساب و مشخصات تجاری</th>
                    <th className="p-3 w-28 text-center font-mono">کد تفصیلی</th>
                    <th className="p-3 text-left font-mono">گردش بدهکار (بد)</th>
                    <th className="p-3 text-left font-mono">گردش بستانکار (بس)</th>
                    <th className="p-3 text-left font-mono">مانده حساب در دفاتر</th>
                    <th className="p-3 text-center w-24">تشخیص</th>
                    <th className="p-3 min-w-[140px]">سقف اعتبار و ریسک</th>
                    <th className="p-3 text-center w-24">پرونده مالی</th>
                    <th className="p-3 text-center w-24">آخرین گردش</th>
                    <th className="p-3 text-center w-40">عملیات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {paginatedContacts.length === 0 ? (
                    <tr>
                      <td colSpan={11} className="p-8 text-center text-slate-400">
                        <Users className="w-8 h-8 mx-auto mb-2 text-slate-300 stroke-1" />
                        هیچ طرف‌حسابی با فیلترهای انتخابی یافت نشد.
                      </td>
                    </tr>
                  ) : (
                    paginatedContacts.map((item, idx) => {
                      const c = item.client;
                      const globalRowIdx = (effectiveContactPage - 1) * contactPageSize + idx + 1;
                      return (
                        <tr
                          key={c.id}
                          className="hover:bg-indigo-50/30 transition-colors group cursor-pointer"
                          onClick={() => setStatementClient(c)}
                        >
                          {/* Row Number */}
                          <td className="p-3 text-center font-mono text-slate-400 text-[11px]">
                            {toPersianDigits(globalRowIdx)}
                          </td>

                          {/* Contact Info */}
                          <td className="p-3">
                            <div className="flex items-start gap-2.5">
                              <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${
                                c.type === 'corporate'
                                  ? 'bg-blue-50 text-blue-600 border border-blue-100'
                                  : 'bg-indigo-50 text-indigo-600 border border-indigo-100'
                              }`}>
                                {c.type === 'corporate' ? (
                                  <Building className="w-4 h-4" />
                                ) : (
                                  <Users className="w-4 h-4" />
                                )}
                              </div>
                              <div className="min-w-0">
                                <div className="font-bold text-slate-900 group-hover:text-indigo-600 transition-colors flex items-center gap-1.5">
                                  <span>{c.name}</span>
                                  {c.type === 'corporate' && (
                                    <span className="text-[10px] px-1.5 py-0.2 rounded-md bg-blue-50 text-blue-700 font-normal">
                                      حقوقی
                                    </span>
                                  )}
                                </div>
                                {c.companyName && c.companyName !== c.name && (
                                  <p className="text-[11px] text-slate-500 truncate">{c.companyName}</p>
                                )}
                                <div className="flex items-center gap-2 mt-0.5 text-[11px] text-slate-400">
                                  {c.phone && (
                                    <span className="flex items-center gap-0.5 font-mono">
                                      <Phone className="w-3 h-3 text-slate-400" />
                                      {toPersianDigits(c.phone)}
                                    </span>
                                  )}
                                  {c.nationalCode && (
                                    <span className="font-mono">
                                      ش.م: {toPersianDigits(c.nationalCode)}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>
                          </td>

                          {/* Detail / Account Code */}
                          <td className="p-3 text-center font-mono text-xs font-semibold text-slate-600">
                            {c.id.length > 8 ? `ACC-${c.id.substring(0, 6)}` : c.id}
                          </td>

                          {/* Debit Turnover */}
                          <td className="p-3 text-left font-mono font-medium text-slate-700 bg-slate-50/40">
                            {item.totalDebit > 0 ? formatCurrency(item.totalDebit, settings.currency) : '—'}
                          </td>

                          {/* Credit Turnover */}
                          <td className="p-3 text-left font-mono font-medium text-slate-700 bg-slate-50/40">
                            {item.totalCredit > 0 ? formatCurrency(item.totalCredit, settings.currency) : '—'}
                          </td>

                          {/* Current Balance */}
                          <td className="p-3 text-left font-mono font-bold">
                            <span className={
                              item.currentBalance > 0
                                ? 'text-emerald-700'
                                : item.currentBalance < 0
                                ? 'text-rose-700'
                                : 'text-slate-500'
                            }>
                              {formatCurrency(Math.abs(item.currentBalance), settings.currency)}
                            </span>
                          </td>

                          {/* Balance Diagnosis */}
                          <td className="p-3 text-center">
                            <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold ${
                              item.diagnosis === 'بدهکار'
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/60'
                                : item.diagnosis === 'بستانکار'
                                ? 'bg-rose-50 text-rose-700 border border-rose-200/60'
                                : 'bg-slate-100 text-slate-600 border border-slate-200'
                            }`}>
                              {item.diagnosis}
                              <span className="font-mono text-[10px]">[{item.diagnosisShort}]</span>
                            </span>
                          </td>

                          {/* Credit Limit & Risk */}
                          <td className="p-3">
                            {item.creditLimit > 0 ? (
                              <div className="space-y-1">
                                <div className="flex items-center justify-between text-[10px] text-slate-500">
                                  <span>سقف: {formatCurrency(item.creditLimit, settings.currency)}</span>
                                  <span className={`font-bold ${item.isCreditExceeded ? 'text-rose-600' : 'text-slate-600'}`}>
                                    {toPersianDigits(item.creditUsagePercent)}٪
                                  </span>
                                </div>
                                <div className="w-full bg-slate-100 h-1.5 rounded-full overflow-hidden">
                                  <div
                                    className={`h-full rounded-full transition-all ${
                                      item.isCreditExceeded
                                        ? 'bg-rose-600'
                                        : item.creditUsagePercent > 80
                                        ? 'bg-amber-500'
                                        : 'bg-emerald-500'
                                    }`}
                                    style={{ width: `${Math.min(100, item.creditUsagePercent)}%` }}
                                  />
                                </div>
                                {item.isCreditExceeded && (
                                  <span className="inline-flex items-center gap-0.5 text-[9px] font-bold text-rose-700 bg-rose-50 px-1.5 py-0.2 rounded">
                                    <ShieldAlert className="w-2.5 h-2.5" />
                                    تجاوز از سقف
                                  </span>
                                )}
                              </div>
                            ) : (
                              <span className="text-[11px] text-slate-400">نامحدود / تعریف‌نشده</span>
                            )}
                          </td>

                          {/* File records count */}
                          <td className="p-3 text-center">
                            <div className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 bg-slate-100/70 px-2 py-0.5 rounded-lg font-mono">
                              <FileText className="w-3 h-3 text-slate-400" />
                              <span>{toPersianDigits(item.totalRecords)} سند</span>
                            </div>
                          </td>

                          {/* Last Activity */}
                          <td className="p-3 text-center font-mono text-[11px] text-slate-500">
                            {toPersianDigits(item.lastActivityDate)}
                          </td>

                          {/* Actions */}
                          <td className="p-3 text-center" onClick={e => e.stopPropagation()}>
                            <div className="flex items-center justify-center gap-1">
                              <button
                                type="button"
                                onClick={() => setStatementClient(c)}
                                className="px-2 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-lg text-[11px] font-bold transition-colors cursor-pointer flex items-center gap-1"
                                title="مشاهده کارت حساب، ریز گردش و چاپ صورتحساب"
                              >
                                <Eye className="w-3 h-3" />
                                <span>کارت حساب</span>
                              </button>
                              {/* Quick SMS / WhatsApp Reminder */}
                              <button
                                type="button"
                                onClick={() => setReminderTarget({ client: c, balance: item.currentBalance })}
                                className="p-1 text-slate-400 hover:text-emerald-700 hover:bg-emerald-50 rounded-lg transition-colors cursor-pointer"
                                title="ارسال یادآور بدهی یا صورتحساب با پیامک/واتساپ"
                              >
                                <MessageSquare className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => viewClientInLedger(c)}
                                className="p-1 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                                title="مشاهده رکوردهای این شخص در دفتر کل"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>

                {/* Table Footer Totals */}
                <tfoot className="bg-slate-100 font-bold text-xs text-slate-900 border-t-2 border-slate-300">
                  <tr>
                    <td colSpan={3} className="p-3 text-center font-sans">
                      جمع کل مطالبات و تعهدات طرف‌حساب‌ها:
                    </td>
                    <td className="p-3 text-left font-mono bg-blue-100/40 text-slate-900">
                      {formatCurrency(contactStats.totalDebitTurnover, settings.currency)}
                    </td>
                    <td className="p-3 text-left font-mono bg-blue-100/40 text-slate-900">
                      {formatCurrency(contactStats.totalCreditTurnover, settings.currency)}
                    </td>
                    <td className="p-3 text-left font-mono bg-emerald-100/40 text-slate-900">
                      {formatCurrency(Math.abs(contactStats.netBalance), settings.currency)}
                    </td>
                    <td className="p-3 text-center font-sans text-[11px]">
                      {contactStats.netBalance > 0 ? (
                        <span className="text-emerald-700">طلبکار کل (بد)</span>
                      ) : contactStats.netBalance < 0 ? (
                        <span className="text-rose-700">بدهکار کل (بس)</span>
                      ) : (
                        <span className="text-slate-600">تسویه کامل</span>
                      )}
                    </td>
                    <td colSpan={4} className="p-3 text-left text-slate-500 font-normal font-sans text-[11px]">
                      مبتنی بر استانداردهای حسابداری دوطرفه و دفاتر تفصیلی هابینو
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>

            {/* Pagination Controls */}
            {filteredContacts.length > 0 && (
              <div className="p-3.5 bg-slate-50/80 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-2 text-slate-600">
                  <span>تعداد در صفحه:</span>
                  <select
                    value={contactPageSize}
                    onChange={e => {
                      setContactPageSize(Number(e.target.value));
                      setContactCurrentPage(1);
                    }}
                    className="bg-white border border-slate-200 rounded-lg px-2 py-1 font-mono text-xs cursor-pointer focus:outline-hidden"
                  >
                    <option value={5}>۵</option>
                    <option value={10}>۱۰</option>
                    <option value={20}>۲۰</option>
                    <option value={50}>۵۰</option>
                  </select>
                  <span className="text-slate-400">|</span>
                  <span>
                    صفحه {toPersianDigits(effectiveContactPage)} از {toPersianDigits(contactTotalPages)}
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setContactCurrentPage(prev => Math.max(1, prev - 1))}
                    disabled={effectiveContactPage <= 1}
                    className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
                    title="صفحه قبلی"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>

                  <div className="flex items-center gap-1">
                    {Array.from({ length: contactTotalPages }, (_, i) => i + 1)
                      .filter(p => p === 1 || p === contactTotalPages || Math.abs(p - effectiveContactPage) <= 1)
                      .map((p, i, arr) => {
                        const prevPage = arr[i - 1];
                        const showEllipsis = prevPage && p - prevPage > 1;
                        return (
                          <React.Fragment key={p}>
                            {showEllipsis && <span className="px-1 text-slate-400">...</span>}
                            <button
                              type="button"
                              onClick={() => setContactCurrentPage(p)}
                              className={`w-7 h-7 rounded-lg text-xs font-mono font-bold cursor-pointer transition-colors ${
                                effectiveContactPage === p
                                  ? 'bg-indigo-600 text-white shadow-2xs'
                                  : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                              }`}
                            >
                              {toPersianDigits(p)}
                            </button>
                          </React.Fragment>
                        );
                      })}
                  </div>

                  <button
                    type="button"
                    onClick={() => setContactCurrentPage(prev => Math.min(contactTotalPages, prev + 1))}
                    disabled={effectiveContactPage >= contactTotalPages}
                    className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
                    title="صفحه بعدی"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
      </div>
      </div>
      )}

      {/* Manual Journal Entry Page */}
      {isManualJournalPageOpen && (
        <section
          aria-labelledby="manual-journal-title"
          className="flex w-full min-h-0 items-start justify-center p-1 sm:p-2"
        >
          <div
            dir="rtl"
            className="flex w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-[var(--habino-border)] bg-[var(--habino-surface)] p-3 shadow-sm sm:p-4"
          >
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--habino-border)] pb-2">
              <h3 id="manual-journal-title" className="flex items-center gap-2 text-base font-bold text-[var(--habino-ink)]">
                <Scale className="w-5 h-5 text-[var(--habino-brand)]" />
                ثبت سند دوبل حسابداری (دفتر روزنامه و کل)
              </h3>
              <div className="flex items-center gap-2">
                <span className={`text-xs font-semibold flex items-center gap-1 ${
                  validation.isValid ? 'text-emerald-700' : 'text-rose-700'
                }`}>
                  {validation.isValid ? <CheckCircle2 className="w-3.5 h-3.5" /> : <AlertCircle className="w-3.5 h-3.5" />}
                  {validation.message}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setJournalError(null);
                    setManualJournalPageOpen(false);
                  }}
                  aria-label="بازگشت به دفتر کل"
                  className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[10px] font-semibold text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 cursor-pointer"
                >
                  <span>بازگشت به دفتر</span>
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex shrink-0 flex-col justify-between gap-2 border-b border-slate-100 py-2 sm:flex-row sm:items-center">
              <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-xl w-fit">
                <button
                  type="button"
                  onClick={() => switchEntryMode('guided')}
                  className={`shrink-0 whitespace-nowrap rounded-lg px-3 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                    entryMode === 'guided' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  ثبت ساده دوسطری (تراز خودکار)
                </button>
                <button
                  type="button"
                  onClick={() => switchEntryMode('compound')}
                  className={`shrink-0 whitespace-nowrap rounded-lg px-3 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                    entryMode === 'compound' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  سند مرکب چندردیفه
                </button>
              </div>
              <p className="text-[10px] text-slate-500">
                برای آورده نقدی شرکا می‌توانید مستقیم از «دریافت و پرداخت» یا «سرمایه و حقوق صاحبان سهام» استفاده کنید.
              </p>
            </div>

            {journalError && (
              <div role="alert" className="shrink-0 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-[11px] font-medium text-rose-800">
                {journalError}
              </div>
            )}

            <form
              onSubmit={handleSubmit}
              className="flex min-h-0 flex-1 flex-col gap-2 text-xs"
            >
              <div className="grid shrink-0 grid-cols-2 gap-2 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-[10px] font-semibold text-slate-600">شماره سند مالی</label>
                  <input
                    type="text"
                    value={documentNumber}
                    onChange={e => setDocumentNumber(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[10px] font-semibold text-slate-600">تاریخ ثبت</label>
                  <CalendarJalaliDateInput value={date} onChange={setDate} />
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <label className="mb-1 block text-[10px] font-semibold text-slate-600">
                    {rows.some(r => r.accountCode?.startsWith('102') || r.accountCode?.startsWith('201'))
                      ? 'طرف‌حساب معین (الزامی برای ۱۰۲/۲۰۱) *'
                      : 'طرف‌حساب معین (اختیاری)'}
                  </label>
                  <select
                    value={clientId}
                    onChange={e => setClientId(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs"
                  >
                    <option value="">انتخاب طرف‌حساب...</option>
                    {clients.map(c => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>
              </div>

              {settings.openingPeriodStatus === 'in_progress' && (
                <p className="shrink-0 text-[10px] text-slate-500">
                  برای سرمایه و دارایی ثابت در اول دوره، شماره سند را با DOC-OPN- آغاز کنید؛ سرمایه ۳۰۱۰۱ باید تفصیلی شریک داشته باشد.
                </p>
              )}

              {entryMode === 'guided' ? (
                <div className="grid min-h-0 flex-1 grid-cols-1 content-start gap-2 overflow-hidden sm:grid-cols-12">
                  {/* Quick Operation Templates */}
                  <div className="flex flex-wrap items-center gap-1 sm:col-span-12">
                    <span className="text-[11px] font-semibold text-slate-500 me-1">الگوی سریع:</span>
                    <button
                      type="button"
                      onClick={() => applyGuidedPreset('10102', '10101', 'انتقال وجه بین صندوق و بانک')}
                      className="shrink-0 whitespace-nowrap rounded-lg bg-slate-100 px-2.5 py-1 text-[10px] font-medium text-slate-700 transition-colors hover:bg-slate-200 cursor-pointer"
                    >
                      انتقال صندوق / بانک
                    </button>
                    <button
                      type="button"
                      onClick={() => applyGuidedPreset('60102', '10102', 'پرداخت هزینه عملیاتی از بانک')}
                      className="shrink-0 whitespace-nowrap rounded-lg bg-slate-100 px-2.5 py-1 text-[10px] font-medium text-slate-700 transition-colors hover:bg-slate-200 cursor-pointer"
                    >
                      ثبت هزینه بانکی
                    </button>
                    <button
                      type="button"
                      onClick={() => applyGuidedPreset('10102', '40102', 'دریافت درآمد خدمات به حساب بانکی')}
                      className="shrink-0 whitespace-nowrap rounded-lg bg-slate-100 px-2.5 py-1 text-[10px] font-medium text-slate-700 transition-colors hover:bg-slate-200 cursor-pointer"
                    >
                      دریافت درآمد
                    </button>
                    <button
                      type="button"
                      onClick={() => applyGuidedPreset('20101', '10102', 'تسویه و تعدیل حساب')}
                      className="shrink-0 whitespace-nowrap rounded-lg bg-slate-100 px-2.5 py-1 text-[10px] font-medium text-slate-700 transition-colors hover:bg-slate-200 cursor-pointer"
                    >
                      تسویه حساب
                    </button>
                  </div>

                  <div className="grid content-start gap-2 rounded-xl border border-slate-200 bg-slate-50 p-2 sm:col-span-4">
                    <div>
                      <label className="mb-1 block text-[10px] font-semibold text-slate-700">
                        مبلغ سند ({settings.currency}) — اعمال خودکار در هر دو طرف *
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        placeholder="مبلغ را یک‌بار وارد کنید..."
                        value={guidedAmount || ''}
                        onChange={e => updateGuidedAmount(Number(e.target.value))}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-bold font-mono tabular-nums text-slate-900"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[10px] font-semibold text-slate-700">
                        شرح مشترک سند (اعمال در بدهکار و بستانکار)
                      </label>
                      <input
                        type="text"
                        placeholder="شرح عملیات مالی..."
                        value={guidedDescription}
                        onChange={e => updateGuidedDescription(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={swapGuidedSides}
                      className="inline-flex w-fit items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[10px] font-semibold text-slate-700 transition-colors hover:bg-slate-50 cursor-pointer"
                    >
                      <ArrowLeftRight className="w-3.5 h-3.5" />
                      جابه‌جایی بدهکار و بستانکار
                    </button>
                  </div>

                  <div className="grid content-start grid-cols-1 gap-2 sm:col-span-8 md:grid-cols-2">
                    {/* Debit Card */}
                    <div className="space-y-1.5 rounded-xl border border-emerald-200 bg-emerald-50/40 p-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-bold text-emerald-800">طرف اول: بدهکار (دریافت‌کننده / افزایش دارایی یا هزینه)</span>
                        <span className="shrink-0 font-mono tabular-nums text-[10px] font-bold text-emerald-700">
                          {formatCurrency(rows[0]?.debit || 0, settings.currency)}
                        </span>
                      </div>
                      <select
                        value={rows[0]?.accountCode || '10102'}
                        onChange={e => handleRowChange(0, 'accountCode', e.target.value)}
                        className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[10px] font-mono"
                      >
                        {STANDARD_CHART_OF_ACCOUNTS.map(a => (
                          <option key={a.code} value={a.code}>
                            {a.code} - {a.title}
                          </option>
                        ))}
                      </select>
                      {rows[0] && renderRowTafsiliControl(rows[0], 0)}
                      {rows[0] && getSoftNatureHint(rows[0].accountCode, 'debit') && (
                        <p className="rounded-lg border border-amber-200 bg-amber-50 px-2 py-1 text-[10px] leading-4 text-amber-800">
                          {getSoftNatureHint(rows[0].accountCode, 'debit')}
                        </p>
                      )}
                    </div>

                    {/* Credit Card */}
                    <div className="space-y-1.5 rounded-xl border border-rose-200 bg-rose-50/40 p-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-bold text-rose-800">طرف دوم: بستانکار (تأمین‌کننده / پرداخت یا درآمد)</span>
                        <span className="shrink-0 font-mono tabular-nums text-[10px] font-bold text-rose-700">
                          {formatCurrency(rows[1]?.credit || 0, settings.currency)}
                        </span>
                      </div>
                      <select
                        value={rows[1]?.accountCode || '40102'}
                        onChange={e => handleRowChange(1, 'accountCode', e.target.value)}
                        className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[10px] font-mono"
                      >
                        {STANDARD_CHART_OF_ACCOUNTS.map(a => (
                          <option key={a.code} value={a.code}>
                            {a.code} - {a.title}
                          </option>
                        ))}
                      </select>
                      {rows[1] && renderRowTafsiliControl(rows[1], 1)}
                      {rows[1] && getSoftNatureHint(rows[1].accountCode, 'credit') && (
                        <p className="rounded-lg border border-amber-200 bg-amber-50 px-2 py-1 text-[10px] leading-4 text-amber-800">
                          {getSoftNatureHint(rows[1].accountCode, 'credit')}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Auto-Generated Double-Entry Preview */}
                  <div className="grid grid-cols-1 gap-x-4 gap-y-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-[10px] sm:col-span-12 sm:grid-cols-2">
                    <div className="font-semibold text-slate-600 sm:col-span-2">پیش‌نمایش آرتیکل‌های سند دوبل</div>
                    <div className="flex items-center justify-between gap-2 text-slate-700">
                      <span>
                        بدهکار: <strong className="font-mono">{rows[0]?.accountCode}</strong> {rows[0]?.accountTitle}
                        {rows[0]?.tafsiliTitle ? ` (${rows[0].tafsiliTitle})` : ''}
                      </span>
                      <span className="shrink-0 font-mono tabular-nums font-bold text-emerald-700">
                        {formatCurrency(rows[0]?.debit || 0, settings.currency)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-slate-700">
                      <span>
                        بستانکار: <strong className="font-mono">{rows[1]?.accountCode}</strong> {rows[1]?.accountTitle}
                        {rows[1]?.tafsiliTitle ? ` (${rows[1].tafsiliTitle})` : ''}
                      </span>
                      <span className="shrink-0 font-mono tabular-nums font-bold text-rose-700">
                        {formatCurrency(rows[1]?.credit || 0, settings.currency)}
                      </span>
                    </div>
                  </div>
                </div>
              ) : (
                /* Compound Multi-Row Mode */
                <div className="space-y-2">
                  <div className="flex flex-wrap justify-between items-center gap-2">
                    <span className="font-bold text-slate-700">ردیف‌های آرتیکل سند (حالت مرکب بدهکار / بستانکار)</span>
                    <div className="flex items-center gap-3">
                      {!validation.isValid && rows.length > 0 && (
                        <button
                          type="button"
                          onClick={() => autoBalanceRow(rows.length - 1)}
                          className="text-emerald-700 hover:underline cursor-pointer font-semibold"
                        >
                          تکمیل خودکار مانده تراز در آخرین ردیف
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={handleAddRow}
                        className="text-blue-600 hover:underline cursor-pointer font-semibold"
                      >
                        + افزودن آرتیکل
                      </button>
                    </div>
                  </div>

                  {rows.map((row, idx) => {
                    const debitHint = row.debit > 0 ? getSoftNatureHint(row.accountCode, 'debit') : null;
                    const creditHint = row.credit > 0 ? getSoftNatureHint(row.accountCode, 'credit') : null;
                    const tafsiliControl = renderRowTafsiliControl(row, idx);
                    return (
                      <div key={idx} className="grid grid-cols-12 gap-2 bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                        <div className="col-span-12 sm:col-span-3">
                          <select
                            value={row.accountCode}
                            onChange={e => handleRowChange(idx, 'accountCode', e.target.value)}
                            className="w-full p-1.5 bg-white border rounded text-xs font-mono"
                          >
                            {STANDARD_CHART_OF_ACCOUNTS.map(a => (
                              <option key={a.code} value={a.code}>
                                {a.code} - {a.title}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="col-span-12 sm:col-span-3">
                          <input
                            type="text"
                            placeholder="شرح آرتیکل..."
                            value={row.description}
                            onChange={e => handleRowChange(idx, 'description', e.target.value)}
                            className="w-full p-1.5 bg-white border rounded text-xs"
                          />
                        </div>
                        <div className="col-span-5 sm:col-span-3">
                          <input
                            type="number"
                            min="0"
                            step="any"
                            placeholder="مبلغ بدهکار"
                            value={row.debit || ''}
                            onChange={e => handleRowChange(idx, 'debit', Number(e.target.value))}
                            className="w-full p-1.5 bg-white border rounded text-xs font-mono tabular-nums"
                          />
                        </div>
                        <div className="col-span-5 sm:col-span-2">
                          <input
                            type="number"
                            min="0"
                            step="any"
                            placeholder="مبلغ بستانکار"
                            value={row.credit || ''}
                            onChange={e => handleRowChange(idx, 'credit', Number(e.target.value))}
                            className="w-full p-1.5 bg-white border rounded text-xs font-mono tabular-nums"
                          />
                        </div>
                        <div className="col-span-2 sm:col-span-1 text-center">
                          <button
                            type="button"
                            onClick={() => handleRemoveRow(idx)}
                            className="text-rose-500 hover:text-rose-700 p-1 cursor-pointer"
                          >
                            ✕
                          </button>
                        </div>
                        {tafsiliControl && <div className="col-span-12">{tafsiliControl}</div>}
                        {(debitHint || creditHint) && (
                          <div className="col-span-12 text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1">
                            {debitHint || creditHint}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="flex shrink-0 items-center justify-between rounded-xl bg-slate-100 px-3 py-2 font-mono font-bold tabular-nums">
                <span>جمع بدهکار: {formatCurrency(validation.totalDebit, settings.currency)}</span>
                <span>جمع بستانکار: {formatCurrency(validation.totalCredit, settings.currency)}</span>
              </div>

              <div className="flex shrink-0 justify-end gap-2 border-t border-slate-200 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setJournalError(null);
                    setManualJournalPageOpen(false);
                  }}
                  className="rounded-xl px-3 py-1.5 text-slate-500 hover:bg-slate-100 cursor-pointer"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  disabled={!validation.isValid}
                  className={`rounded-xl px-4 py-1.5 font-semibold text-white cursor-pointer ${
                    validation.isValid ? 'bg-blue-600 hover:bg-blue-700' : 'bg-slate-400 cursor-not-allowed'
                  }`}
                >
                  ثبت قطعی در دفتر روزنامه و کل
                </button>
              </div>
            </form>
          </div>
        </section>
      )}

      {/* Client Financial Statement & Account Card Modal (کارت حساب و ریز گردش تفصیلی مخاطب) */}
      {statementClient && (
        <ClientStatementModal
          client={statementClient}
          onClose={() => setStatementClient(null)}
          invoices={invoices}
          transactions={transactions}
          accountingEntries={accountingEntries}
          checks={checks}
          settings={settings}
        />
      )}

      {/* Quick SMS / WhatsApp Reminder Modal for Contact */}
      {reminderTarget && (
        <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-lg w-full p-5 shadow-2xl border border-slate-200 space-y-4" dir="rtl">
            <div className="flex items-center justify-between border-b pb-3">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center">
                  <MessageSquare className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-slate-900">ارسال یادآور بدهی یا اعلام مانده به مخاطب</h4>
                  <p className="text-[11px] text-slate-500">
                    {reminderTarget.client.name} | شماره تماس: {reminderTarget.client.phone || 'ثبت‌نشده'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setReminderTarget(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Message preview */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700 block">
                متن پیش‌فرض جهت ارسال از طریق پیامک یا واتساپ:
              </label>
              <textarea
                readOnly
                rows={5}
                value={buildClientBalanceReminderMessage(
                  reminderTarget.client,
                  reminderTarget.balance,
                  settings.name || 'مجموعه اقتصادی',
                  settings.currency
                )}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs leading-relaxed text-slate-800 resize-none font-sans select-all focus:outline-hidden"
              />
            </div>

            <div className="flex items-center justify-between text-[11px] text-slate-600 bg-emerald-50/70 p-2.5 rounded-xl border border-emerald-100">
              <span>
                وضعیت فعلی: <strong className="text-slate-900 font-mono">{formatCurrency(Math.abs(reminderTarget.balance), settings.currency)}</strong> ({reminderTarget.balance > 0 ? 'بدهکار/طلب شرکت' : reminderTarget.balance < 0 ? 'بستانکار/طلب مشتری' : 'تسویه کامل'})
              </span>
              {copiedReminderText && (
                <span className="text-emerald-700 font-bold flex items-center gap-1">
                  <Check className="w-3.5 h-3.5" /> متن کپی شد
                </span>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={async () => {
                  try {
                    const text = buildClientBalanceReminderMessage(
                      reminderTarget.client,
                      reminderTarget.balance,
                      settings.name || 'مجموعه اقتصادی',
                      settings.currency
                    );
                    await navigator.clipboard.writeText(text);
                    setCopiedReminderText(true);
                    setTimeout(() => setCopiedReminderText(false), 2500);
                  } catch {}
                }}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>کپی متن پیام</span>
              </button>

              <a
                href={(() => {
                  const text = buildClientBalanceReminderMessage(
                    reminderTarget.client,
                    reminderTarget.balance,
                    settings.name || 'مجموعه اقتصادی',
                    settings.currency
                  );
                  const rawPhone = (reminderTarget.client.phone || '').replace(/[^0-9+]/g, '');
                  let formattedPhone = rawPhone;
                  if (formattedPhone.startsWith('09')) {
                    formattedPhone = '98' + formattedPhone.substring(1);
                  } else if (formattedPhone.startsWith('+98')) {
                    formattedPhone = formattedPhone.substring(1);
                  }
                  const encoded = encodeURIComponent(text);
                  return formattedPhone ? `https://wa.me/${formattedPhone}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
                })()}
                target="_blank"
                rel="noopener noreferrer"
                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer shadow-xs"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>ارسال در واتساپ</span>
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
