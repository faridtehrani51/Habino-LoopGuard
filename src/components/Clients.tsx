import React, { useEffect, useState, useMemo } from 'react';
import { useAccounting } from '../lib/store';
import { Check, Client, ClientOpeningSource, Employee, Invoice } from '../types';
import { formatCurrency } from '../lib/currencyUtils';
import {
  Plus,
  Trash2,
  Edit3,
  UserCheck,
  Building,
  Phone,
  Search,
  ChevronDown,
  ChevronUp,
  FileText,
  CreditCard,
  X,
  Save,
  CheckCircle2,
  AlertCircle,
  FileSpreadsheet,
  Printer,
  RefreshCw,
  ShieldAlert,
  Scale,
  Cloud,
  Archive,
  RotateCcw
} from 'lucide-react';
import { ClientStatementModal } from './ClientStatementModal';
import { ClientProfilePrintModal } from './ClientProfilePrintModal';
import { ModalPortal } from './common/ModalPortal';
import { getClientAccountBalance } from '../lib/clientLedger';
import {
  evaluateClientDeletionEligibility,
  findDuplicateClientContact,
  isClientArchived
} from '../lib/clientLifecycle';
import { getStoredEmployees, PAYROLL_EDIT_EMPLOYEE_KEY } from '../lib/payrollEngine';
import { OnlineAddressMapPicker } from './common/OnlineAddressMapPicker';
import { FieldHelpTooltip } from './common/FieldHelpTooltip';
import { exportClientsDirectoryToCsv, ReportGenerationService } from '../lib/exportUtils';
import {
  generateNextTafsiliCode,
  getUnifiedFloatingTafsiliList,
  saveFloatingTafsili
} from '../lib/floatingTafsiliEngine';

type ClientSort = 'default' | 'highest_debt' | 'highest_credit' | 'top_buyers' | 'most_invoices' | 'name_asc';

interface ClientMetrics {
  salesTotal: number;
  salesCount: number;
  invoicesCount: number;
  checksCount: number;
  clientInvoices: Invoice[];
  clientChecks: Check[];
}

const CLIENT_GROUP_SUGGESTIONS = [
  'مشتریان VIP',
  'عمده‌فروشان',
  'همکاران پخش',
  'تأمین‌کنندگان',
  'مشتریان پروژه‌ای'
];

const normalizeClientSearch = (value: string) => value
  .toLocaleLowerCase('fa-IR')
  .replace(/[ي]/g, 'ی')
  .replace(/[ك]/g, 'ک')
  .replace(/[\u200c\u200f]/g, '')
  .replace(/[۰-۹]/g, digit => String(digit.charCodeAt(0) - 1776))
  .replace(/[٠-٩]/g, digit => String(digit.charCodeAt(0) - 1632))
  .trim();

export const Clients: React.FC<{ onNavigateToPayroll?: () => void }> = ({ onNavigateToPayroll }) => {
  const {
    clients,
    invoices,
    checks,
    transactions,
    installments,
    bankAccounts,
    accountingEntries,
    settings,
    currentUser,
    addClient,
    updateClient,
    deleteClient,
    reconcileLedgerAndOpeningBalances,
    syncFromSupabase,
    isSupabaseLive,
    activeTenantId,
    hasPermission
  } = useAccounting();
  const canViewFinancials = hasPermission('accounting:view_reports');
  const tenantId = (activeTenantId && activeTenantId !== 'all')
    ? activeTenantId
    : (currentUser?.tenantId && currentUser.tenantId !== 'all')
      ? currentUser.tenantId
      : 'tenant-main';

  const employees = useMemo<Employee[]>(
    () => getStoredEmployees(activeTenantId),
    [activeTenantId]
  );

  const openEmployeeEditor = (employee: Employee) => {
    localStorage.setItem(PAYROLL_EDIT_EMPLOYEE_KEY, employee.id);
    window.dispatchEvent(new CustomEvent('habino_edit_payroll_employee', {
      detail: { tenantId: activeTenantId, employeeId: employee.id }
    }));
    onNavigateToPayroll?.();
  };

  // Search & Filter
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'debtor' | 'creditor' | 'settled'>('all');
  const [lifecycleFilter, setLifecycleFilter] = useState<'active' | 'archived' | 'all'>('active');
  const [groupFilter, setGroupFilter] = useState('__all_groups__');
  const [sortBy, setSortBy] = useState<ClientSort>('default');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(30);
  const [isSyncingCloud, setIsSyncingCloud] = useState(false);
  const [syncStatusMsg, setSyncStatusMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Expanded client row IDs
  const [expandedId, setExpandedId] = useState<string | null>(null);

  // Modal State (Create / Edit)
  const [showModal, setShowModal] = useState(false);
  const [editingClient, setEditingClient] = useState<Client | null>(null);
  const [clientToDelete, setClientToDelete] = useState<Client | null>(null);
  const [deleteModalError, setDeleteModalError] = useState<string | null>(null);
  const [isDeletingClient, setIsDeletingClient] = useState(false);
  const [isArchivingClient, setIsArchivingClient] = useState(false);
  const [formStep, setFormStep] = useState<1 | 2 | 3>(1);
  const [clientFormError, setClientFormError] = useState<string | null>(null);
  const [confirmSimilarName, setConfirmSimilarName] = useState(false);

  // Detailed Statement Modal State
  const [statementClient, setStatementClient] = useState<Client | null>(null);
  const [profileClient, setProfileClient] = useState<Client | null>(null);
  const [showDirectoryPrint, setShowDirectoryPrint] = useState(false);

  // Reconcile State & Feedback Modal
  const [isReconciling, setIsReconciling] = useState(false);
  const [reconcileReport, setReconcileReport] = useState<any | null>(null);

  // Form fields
  const [name, setName] = useState('');
  const [clientGroup, setClientGroup] = useState('');
  const [priceTier, setPriceTier] = useState<'retail' | 'partner' | 'wholesale'>('retail');
  const [phone, setPhone] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [nationalCode, setNationalCode] = useState('');
  const [economicCode, setEconomicCode] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [latitude, setLatitude] = useState<number | undefined>();
  const [longitude, setLongitude] = useState<number | undefined>();
  const [type, setType] = useState<'individual' | 'corporate'>('individual');
  const [balance, setBalance] = useState<number>(0);
  const [balanceType, setBalanceType] = useState<'debtor' | 'creditor' | 'zero'>('zero');
  const [openingAccountMode, setOpeningAccountMode] = useState<'commercial' | 'partner_current'>('commercial');
  const [partnerTafsiliCode, setPartnerTafsiliCode] = useState<string>('');
  const [partnerVersion, setPartnerVersion] = useState(0);
  const [showQuickPartnerForm, setShowQuickPartnerForm] = useState(false);
  const [quickPartnerName, setQuickPartnerName] = useState('');
  const [quickPartnerError, setQuickPartnerError] = useState<string | null>(null);
  const [creditLimit, setCreditLimit] = useState<number>(0);
  const [isBlockedForCredit, setIsBlockedForCredit] = useState<boolean>(false);

  const partnerOptions = useMemo(
    () => getUnifiedFloatingTafsiliList(clients, tenantId, bankAccounts).filter(item => item.type === 'partner'),
    [clients, tenantId, bankAccounts, partnerVersion]
  );

  const clientBalances = useMemo(
    () => new Map(clients.map(client => [
      client.id,
      getClientAccountBalance(accountingEntries, client.id, client.balance || 0, client.name)
    ])),
    [clients, accountingEntries]
  );

  const clientMetricsMap = useMemo(() => {
    const metrics = new Map<string, ClientMetrics>();
    clients.forEach(client => metrics.set(client.id, {
      salesTotal: 0,
      salesCount: 0,
      invoicesCount: 0,
      checksCount: 0,
      clientInvoices: [],
      clientChecks: []
    }));

    invoices.forEach(invoice => {
      const metric = metrics.get(invoice.clientId || invoice.client_id || '');
      if (!metric) return;
      metric.clientInvoices.push(invoice);
      metric.invoicesCount += 1;
      if (invoice.status === 'cancelled') return;
      if (invoice.type === 'sale' || invoice.type === 'service') {
        metric.salesTotal += invoice.grandTotal || 0;
        metric.salesCount += 1;
      } else if (invoice.type === 'sale_return') {
        metric.salesTotal -= Math.abs(invoice.grandTotal || 0);
      }
    });

    checks.forEach(check => {
      const metric = metrics.get(check.clientId);
      if (!metric) return;
      metric.clientChecks.push(check);
      metric.checksCount += 1;
    });

    return metrics;
  }, [clients, invoices, checks]);

  const availableGroups = useMemo(() => {
    const groups = new Set<string>();
    clients.forEach(client => {
      const group = client.metadata?.group;
      if (typeof group === 'string' && group.trim()) groups.add(group.trim());
    });
    return Array.from(groups).sort((a, b) => a.localeCompare(b, 'fa'));
  }, [clients]);
  const groupOptions = useMemo(
    () => Array.from(new Set([...CLIENT_GROUP_SUGGESTIONS, ...availableGroups])),
    [availableGroups]
  );

  const clientSearchIndex = useMemo(() => {
    const index = new Map<string, string>();
    clients.forEach(client => {
      index.set(client.id, normalizeClientSearch([
        client.name,
        client.companyName,
        client.phone,
        client.nationalCode,
        client.economicCode,
        client.postalCode,
        client.address,
        client.notes,
        typeof client.metadata?.group === 'string' ? client.metadata.group : ''
      ].filter(Boolean).join(' ')));
    });
    return index;
  }, [clients]);

  useEffect(() => {
    const timeoutId = window.setTimeout(
      () => setDebouncedSearchQuery(normalizeClientSearch(searchQuery)),
      150
    );
    return () => window.clearTimeout(timeoutId);
  }, [searchQuery]);

  const lifecycleCounts = useMemo(() => {
    let active = 0;
    let archived = 0;
    for (const client of clients) {
      if (isClientArchived(client)) archived += 1;
      else active += 1;
    }
    return { active, archived, all: clients.length };
  }, [clients]);

  const lifecycleScopedClients = useMemo(() => {
    if (lifecycleFilter === 'all') return clients;
    if (lifecycleFilter === 'archived') return clients.filter(client => isClientArchived(client));
    return clients.filter(client => !isClientArchived(client));
  }, [clients, lifecycleFilter]);

  const statusCounts = useMemo(() => {
    const counts = { all: 0, debtor: 0, creditor: 0, settled: 0 };
    for (const client of lifecycleScopedClients) {
      counts.all += 1;
      const balance = clientBalances.get(client.id) || 0;
      if (balance > 0) counts.debtor += 1;
      else if (balance < 0) counts.creditor += 1;
      else counts.settled += 1;
    }
    return counts;
  }, [lifecycleScopedClients, clientBalances]);

  const isFinancialSort = sortBy === 'highest_debt' || sortBy === 'highest_credit' || sortBy === 'top_buyers';
  const effectiveSortBy: ClientSort = !canViewFinancials && isFinancialSort ? 'default' : sortBy;

  useEffect(() => {
    if (!canViewFinancials && isFinancialSort) setSortBy('default');
  }, [canViewFinancials, isFinancialSort]);

  // Filter and sort clients; full results remain available for exports and reports.
  const filteredClients = useMemo(() => {
    const filtered = lifecycleScopedClients.filter(client => {
      if (debouncedSearchQuery && !(clientSearchIndex.get(client.id) || '').includes(debouncedSearchQuery)) {
        return false;
      }

      const group = typeof client.metadata?.group === 'string' ? client.metadata.group.trim() : '';
      if (groupFilter === '__ungrouped__' && group) return false;
      if (groupFilter !== '__all_groups__' && groupFilter !== '__ungrouped__' && group !== groupFilter) return false;

      const bal = clientBalances.get(client.id) || 0;
      if (statusFilter === 'debtor' && bal <= 0) return false;
      if (statusFilter === 'creditor' && bal >= 0) return false;
      if (statusFilter === 'settled' && bal !== 0) return false;
      return true;
    });
    if (effectiveSortBy === 'highest_debt') {
      filtered.sort((a, b) => (clientBalances.get(b.id) || 0) - (clientBalances.get(a.id) || 0));
    } else if (effectiveSortBy === 'highest_credit') {
      filtered.sort((a, b) => (clientBalances.get(a.id) || 0) - (clientBalances.get(b.id) || 0));
    } else if (effectiveSortBy === 'top_buyers') {
      filtered.sort((a, b) =>
        (clientMetricsMap.get(b.id)?.salesTotal || 0) - (clientMetricsMap.get(a.id)?.salesTotal || 0)
      );
    } else if (effectiveSortBy === 'most_invoices') {
      filtered.sort((a, b) =>
        (clientMetricsMap.get(b.id)?.invoicesCount || 0) - (clientMetricsMap.get(a.id)?.invoicesCount || 0)
      );
    } else if (effectiveSortBy === 'name_asc') {
      filtered.sort((a, b) => a.name.localeCompare(b.name, 'fa'));
    }
    return filtered;
  }, [lifecycleScopedClients, clientBalances, clientMetricsMap, clientSearchIndex, debouncedSearchQuery, groupFilter, statusFilter, effectiveSortBy]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, statusFilter, lifecycleFilter, groupFilter, sortBy, pageSize]);

  const pageCount = Math.max(1, Math.ceil(filteredClients.length / pageSize));
  const safeCurrentPage = Math.min(currentPage, pageCount);
  const paginatedClients = useMemo(
    () => filteredClients.slice((safeCurrentPage - 1) * pageSize, safeCurrentPage * pageSize),
    [filteredClients, safeCurrentPage, pageSize]
  );
  useEffect(() => {
    if (currentPage > pageCount) setCurrentPage(pageCount);
  }, [currentPage, pageCount]);

  // Statistics
  const stats = useMemo(() => {
    const totalCount = clients.length;
    const balances = clients.map(client => clientBalances.get(client.id) || 0);
    const totalDebtor = balances.filter(balance => balance > 0).reduce((s, balance) => s + balance, 0);
    const totalCreditor = balances.filter(balance => balance < 0).reduce((s, balance) => s + Math.abs(balance), 0);
    return { totalCount, totalDebtor, totalCreditor };
  }, [clients, clientBalances]);

  const openCreateModal = () => {
    setEditingClient(null);
    setFormStep(1);
    setClientFormError(null);
    setConfirmSimilarName(false);
    setName('');
    setClientGroup('');
    setPriceTier('retail');
    setPhone('');
    setCompanyName('');
    setNationalCode('');
    setEconomicCode('');
    setEmail('');
    setAddress('');
    setPostalCode('');
    setLatitude(undefined);
    setLongitude(undefined);
    setType('individual');
    setBalance(0);
    setBalanceType('zero');
    setOpeningAccountMode('commercial');
    setPartnerTafsiliCode(partnerOptions[0]?.code || '');
    setShowQuickPartnerForm(false);
    setQuickPartnerName('');
    setQuickPartnerError(null);
    setCreditLimit(0);
    setIsBlockedForCredit(false);
    setShowModal(true);
  };

  const openEditModal = (client: Client, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setEditingClient(client);
    setFormStep(1);
    setClientFormError(null);
    setConfirmSimilarName(true);
    setName(client.name || '');
    setClientGroup(typeof client.metadata?.group === 'string' ? client.metadata.group : '');
    setPriceTier(
      client.metadata?.priceTier === 'partner' || client.metadata?.priceTier === 'wholesale'
        ? client.metadata.priceTier
        : 'retail'
    );
    setPhone(client.phone || '');
    setCompanyName(client.companyName || '');
    setNationalCode(client.nationalCode || '');
    setEconomicCode(client.economicCode || '');
    setEmail(client.email || '');
    setAddress(client.address || '');
    setPostalCode(client.postalCode || '');
    setLatitude(client.lat ?? client.latitude);
    setLongitude(client.lng ?? client.longitude);
    setType(client.type || 'individual');
    setCreditLimit(client.creditLimit || 0);
    setIsBlockedForCredit(client.isBlockedForCredit || false);
    setShowQuickPartnerForm(false);
    setQuickPartnerName('');
    setQuickPartnerError(null);

    const existingOpeningSource = client.metadata?.openingSource as ClientOpeningSource | undefined;
    const isPartnerOpening = existingOpeningSource?.mode === 'partner_current';
    setOpeningAccountMode(isPartnerOpening ? 'partner_current' : 'commercial');
    setPartnerTafsiliCode(existingOpeningSource?.partnerTafsiliCode || partnerOptions[0]?.code || '');

    const rawBal = isPartnerOpening
      ? (Number(existingOpeningSource?.amount) || 0)
      : (Number(client.balance) || 0);
    if (rawBal > 0) {
      setBalanceType('debtor');
      setBalance(rawBal);
    } else if (rawBal < 0) {
      setBalanceType('creditor');
      setBalance(Math.abs(rawBal));
    } else {
      setBalanceType('zero');
      setBalance(0);
    }
    setShowModal(true);
  };

  const deleteModalEligibility = useMemo(() => {
    if (!clientToDelete) return null;
    return evaluateClientDeletionEligibility(
      { clients, invoices, checks, transactions, installments, accountingEntries },
      clientToDelete.id,
      { openingPeriodStatus: settings.openingPeriodStatus, tenantId }
    );
  }, [clientToDelete, clients, invoices, checks, transactions, installments, accountingEntries, settings.openingPeriodStatus, tenantId]);

  const duplicateCheck = useMemo(
    () =>
      findDuplicateClientContact(
        clients,
        { name, phone, nationalCode, economicCode },
        tenantId,
        editingClient?.id
      ),
    [clients, name, phone, nationalCode, economicCode, tenantId, editingClient]
  );

  const handleDelete = (client: Client, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setDeleteModalError(null);
    setClientToDelete(client);
  };

  const confirmDeleteClient = async () => {
    if (!clientToDelete) return;
    setIsDeletingClient(true);
    setDeleteModalError(null);
    try {
      await deleteClient(clientToDelete.id);
      if (expandedId === clientToDelete.id) {
        setExpandedId(null);
      }
      setClientToDelete(null);
    } catch (err: any) {
      setDeleteModalError(err?.message || 'حذف فیزیکی این طرف‌حساب مجاز نیست.');
    } finally {
      setIsDeletingClient(false);
    }
  };

  const handleToggleArchiveClient = async (client: Client, archive: boolean, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setIsArchivingClient(true);
    setDeleteModalError(null);
    try {
      await updateClient(
        client.id,
        {
          isActive: !archive,
          status: archive ? 'inactive' : 'active',
          metadata: {
            ...(client.metadata || {}),
            habino_is_active: !archive,
            habino_status: archive ? 'inactive' : 'active'
          }
        },
        false
      );
      if (clientToDelete?.id === client.id) {
        setClientToDelete(null);
      }
      setSyncStatusMsg({
        type: 'success',
        text: archive
          ? `طرف‌حساب «${client.name}» با حفظ کامل سوابق مالی بایگانی (غیرفعال) شد.`
          : `طرف‌حساب «${client.name}» مجدداً فعال شد.`
      });
      setTimeout(() => setSyncStatusMsg(null), 4000);
    } catch (err: any) {
      setDeleteModalError(err?.message || 'خطا در تغییر وضعیت بایگانی طرف‌حساب');
    } finally {
      setIsArchivingClient(false);
    }
  };

  const handleInspectExistingDuplicate = async (existingClient: Client, reactivateFirst: boolean) => {
    if (reactivateFirst && isClientArchived(existingClient)) {
      await updateClient(
        existingClient.id,
        {
          isActive: true,
          status: 'active',
          metadata: {
            ...(existingClient.metadata || {}),
            habino_is_active: true,
            habino_status: 'active'
          }
        },
        false
      );
    }
    openEditModal({
      ...existingClient,
      ...(reactivateFirst ? { isActive: true, status: 'active' } : {})
    });
  };

  const toggleExpand = (id: string) => {
    setExpandedId(prev => (prev === id ? null : id));
  };

  const handleRunReconcile = async () => {
    setIsReconciling(true);
    try {
      const rep = await reconcileLedgerAndOpeningBalances();
      setReconcileReport(rep);
    } catch (err: any) {
      setSyncStatusMsg({
        type: 'error',
        text: 'خطا در اجرای تطبیق و بازسازی دفتر کل: ' + (err?.message || err)
      });
      setTimeout(() => setSyncStatusMsg(null), 5500);
    } finally {
      setIsReconciling(false);
    }
  };

  const handleSubmit = async (saveFromBasicInfo = false) => {
    if (formStep < 3 && !saveFromBasicInfo) {
      setClientFormError('برای ثبت طرف‌حساب، ابتدا مراحل را تا بخش «مانده و اعتبار» ادامه دهید.');
      return;
    }
    if (!name.trim()) {
      setClientFormError('نام طرف‌حساب را وارد کنید.');
      setFormStep(1);
      return;
    }
    if (duplicateCheck.hardMatches.length > 0) {
      const first = duplicateCheck.hardMatches[0];
      const archivedNote = isClientArchived(first.client) ? ' (بایگانی‌شده)' : '';
      setClientFormError(
        `${first.label} واردشده قبلاً برای «${first.client.name}»${archivedNote} ثبت شده است؛ لطفاً از پروفایل موجود استفاده کنید.`
      );
      setFormStep(first.field === 'phone' ? 1 : 2);
      return;
    }
    if (duplicateCheck.nameMatches.length > 0 && !confirmSimilarName) {
      setClientFormError('طرف‌حساب با این نام قبلاً ثبت شده است. لطفاً تیک تأیید شخص متفاوت را فعال کنید یا پروفایل قبلی را باز نمایید.');
      setFormStep(1);
      return;
    }

    const requestedBalance = balanceType === 'debtor'
      ? Math.abs(Number(balance) || 0)
      : balanceType === 'creditor'
      ? -Math.abs(Number(balance) || 0)
      : 0;
    const isOpeningPeriod = settings.openingPeriodStatus !== 'completed';
    const isPartnerMode = !saveFromBasicInfo && isOpeningPeriod && requestedBalance !== 0 && openingAccountMode === 'partner_current';
    const selectedPartner = partnerOptions.find(p => p.code === partnerTafsiliCode);
    if (isPartnerMode && !selectedPartner) {
      setClientFormError('برای ثبت مانده اول دوره جاری شرکا (۳۰۱۰۲)، انتخاب یا تعریف شریک الزامی است.');
      return;
    }

    const openingSource: ClientOpeningSource | undefined = !saveFromBasicInfo && isOpeningPeriod
      ? isPartnerMode && selectedPartner
        ? {
            mode: 'partner_current',
            partnerTafsiliCode: selectedPartner.code,
            partnerTafsiliTitle: selectedPartner.title,
            amount: requestedBalance
          }
        : { mode: 'commercial' }
      : undefined;

    const finalBalance = saveFromBasicInfo
      ? 0
      : isOpeningPeriod
        ? (isPartnerMode ? 0 : requestedBalance)
        : (editingClient?.balance || 0);

    const payload = {
      name,
      phone,
      companyName,
      nationalCode,
      economicCode,
      email,
      address,
      postalCode,
      lat: latitude,
      lng: longitude,
      latitude,
      longitude,
      type,
      balance: finalBalance,
      creditLimit: saveFromBasicInfo ? 0 : Number(creditLimit) || 0,
      isBlockedForCredit: saveFromBasicInfo ? false : isBlockedForCredit,
      metadata: {
        ...(editingClient?.metadata || {}),
        group: clientGroup.trim() || undefined,
        priceTier
      }
    };

    try {
      if (editingClient) {
        await updateClient(editingClient.id, payload, isOpeningPeriod, openingSource);
      } else {
        await addClient(payload, openingSource);
      }
      setShowModal(false);
    } catch (err: any) {
      setClientFormError(err?.message || 'خطا در ذخیره طرف‌حساب');
    }
  };

  const handleQuickAddPartner = () => {
    const trimmed = quickPartnerName.trim();
    if (!trimmed) {
      setQuickPartnerError('نام شریک یا سهامدار را وارد کنید.');
      return;
    }
    const existingByTitle = partnerOptions.find(p => p.title.trim() === trimmed);
    if (existingByTitle) {
      setPartnerTafsiliCode(existingByTitle.code);
      setShowQuickPartnerForm(false);
      setQuickPartnerName('');
      setQuickPartnerError(null);
      return;
    }
    const res = saveFloatingTafsili({
      code: generateNextTafsiliCode('partner', tenantId),
      title: trimmed,
      type: 'partner',
      isActive: true,
      tenantId
    });
    if (!res.success || !res.account) {
      setQuickPartnerError(res.message);
      return;
    }
    setPartnerVersion(v => v + 1);
    setPartnerTafsiliCode(res.account.code);
    setShowQuickPartnerForm(false);
    setQuickPartnerName('');
    setQuickPartnerError(null);
  };

  const goToClientFormStep = (step: 1 | 2 | 3) => {
    if (step > 1 && !name.trim()) {
      setClientFormError('برای ادامه، نام طرف‌حساب را وارد کنید.');
      return;
    }
    setClientFormError(null);
    setFormStep(step);
  };

  const advanceClientForm = () => {
    goToClientFormStep(Math.min(formStep + 1, 3) as 1 | 2 | 3);
  };

  const handleCloudSync = async () => {
    setIsSyncingCloud(true);
    setSyncStatusMsg(null);
    try {
      const res = await syncFromSupabase();
      if (res.success) {
        setSyncStatusMsg({
          type: 'success',
          text: res.message || 'همگام‌سازی ابری طرف‌های حساب با موفقیت انجام شد.'
        });
      } else {
        setSyncStatusMsg({
          type: 'error',
          text: res.message || 'خطا در دریافت اطلاعات از پایگاه ابری.'
        });
      }
    } catch (err: any) {
      setSyncStatusMsg({
        type: 'error',
        text: 'خطا در برقراری ارتباط با پایگاه ابری: ' + (err?.message || err)
      });
    } finally {
      setIsSyncingCloud(false);
      setTimeout(() => setSyncStatusMsg(null), 4500);
    }
  };

  const handleExportClientsDirectory = async () => {
    try {
      const reportMetadata = await ReportGenerationService.prepareValidatedReportMetadata(
        tenantId,
        settings,
        'دفترچه مخاطبین'
      );
      exportClientsDirectoryToCsv(
        filteredClients,
        clientBalances,
        settings.currency,
        canViewFinancials,
        clientMetricsMap,
        reportMetadata.companyName
      );
    } catch (err: any) {
      setSyncStatusMsg({
        type: 'error',
        text: 'خطا در اعتبارسنجی نام شرکت برای خروجی طرف‌حساب‌ها: ' + (err?.message || err)
      });
      setTimeout(() => setSyncStatusMsg(null), 4500);
    }
  };

  return (
    <div className="space-y-5" id="clients-module">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-800" id="clients-title">
            مدیریت طرف‌های حساب و مخاطبین
          </h2>
          {syncStatusMsg && (
            <div className={`mt-2 inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-medium ${
              syncStatusMsg.type === 'success' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-rose-50 text-rose-700 border border-rose-200'
            }`}>
              {syncStatusMsg.type === 'success' ? <CheckCircle2 className="w-3.5 h-3.5" /> : <AlertCircle className="w-3.5 h-3.5" />}
              <span>{syncStatusMsg.text}</span>
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setShowDirectoryPrint(true)}
            disabled={filteredClients.length === 0}
            className="flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-700 transition-colors hover:bg-blue-100 disabled:cursor-not-allowed disabled:opacity-50"
            title="چاپ دفترچه نشانی طرف‌حساب‌های فیلترشده"
          >
            <Printer className="h-3.5 w-3.5" />
            چاپ دفترچه نشانی
          </button>
          <button
            type="button"
            onClick={handleExportClientsDirectory}
            disabled={filteredClients.length === 0}
            className="flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700 transition-colors hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-50"
            title="دریافت CSV دفترچه مخاطبین با رعایت مجوز اطلاعات مالی"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            خروجی CSV
          </button>
          <button
            type="button"
            onClick={handleRunReconcile}
            disabled={isReconciling}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-semibold transition-colors cursor-pointer border border-slate-300/80 disabled:opacity-60"
            title="تطبیق و بازسازی اسناد افتتاحیه و پاکسازی رکوردهای یتیم"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-indigo-600 ${isReconciling ? 'animate-spin' : ''}`} />
            <span>{isReconciling ? 'در حال تطبیق...' : 'تطبیق اسناد دفتر کل (Reconcile)'}</span>
          </button>
          <button
            onClick={openCreateModal}
            className="flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold shadow-xs transition-colors cursor-pointer shrink-0"
            id="add-client-btn"
          >
            <Plus className="w-4 h-4" />
            افزودن طرف‌حساب جدید
          </button>
        </div>
      </div>

      <section className="bg-white rounded-2xl border border-indigo-100 shadow-2xs overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-slate-800">پرسنل و کارکنان</h3>
            <p className="text-[11px] text-slate-500 mt-0.5">فهرست کارکنان این واحد؛ ویرایش اطلاعات کامل در ماژول حقوق و دستمزد</p>
          </div>
          <span className="text-xs text-slate-500">{employees.length} نفر</span>
        </div>
        {employees.length > 0 ? (
          <div className="divide-y divide-slate-100">
            {employees.map(employee => (
              <div key={employee.id} className="px-4 py-3 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-800">{employee.firstName} {employee.lastName}</p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {[employee.jobTitle, employee.department].filter(Boolean).join(' · ') || 'عنوان شغلی ثبت نشده'}
                    {' · '}
                    {employee.status === 'active' ? 'فعال' : employee.status === 'leave' ? 'مرخصی' : 'قطع همکاری'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => openEmployeeEditor(employee)}
                  disabled={!onNavigateToPayroll}
                  className="shrink-0 px-3 py-1.5 text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 disabled:opacity-50 rounded-lg border border-indigo-100"
                >
                  ویرایش پرونده
                </button>
              </div>
            ))}
          </div>
        ) : (
          <p className="px-4 py-5 text-xs text-slate-500">برای این واحد پرونده پرسنلی ثبت نشده است.</p>
        )}
      </section>

      {/* Summary KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-2xs flex items-center justify-between">
          <div>
            <span className="text-[11px] font-semibold text-slate-500">کل طرف‌های حساب</span>
            <p className="text-base font-bold text-slate-900 mt-0.5">{stats.totalCount} مخاطب</p>
          </div>
          <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
            <UserCheck className="w-4 h-4" />
          </div>
        </div>

        <div className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-2xs flex items-center justify-between">
          <div>
            <span className="text-[11px] font-semibold text-slate-500">مجموع مطالبات (بدهکار به ما)</span>
            <p className="text-base font-bold text-rose-600 mt-0.5">
              {formatCurrency(stats.totalDebtor, settings.currency)}
            </p>
          </div>
          <div className="w-8 h-8 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center">
            <AlertCircle className="w-4 h-4" />
          </div>
        </div>

        <div className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-2xs flex items-center justify-between">
          <div>
            <span className="text-[11px] font-semibold text-slate-500">مجموع تعهدات (بستانکار از ما)</span>
            <p className="text-base font-bold text-emerald-600 mt-0.5">
              {formatCurrency(stats.totalCreditor, settings.currency)}
            </p>
          </div>
          <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
            <CheckCircle2 className="w-4 h-4" />
          </div>
        </div>
      </div>

      {/* Quick Search & Filter Controls */}
      <div className="flex flex-col sm:flex-row sm:flex-wrap items-center gap-3 bg-white p-3 rounded-2xl border border-slate-200 shadow-2xs">
        {/* Quick Search Input */}
        <div className="relative w-full sm:w-80">
          <input
            type="text"
            placeholder="جستجوی نام، شرکت، تماس، کدها، نشانی، یادداشت یا گروه..."
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            className="w-full pl-3 pr-8 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white focus:outline-hidden focus:ring-1 focus:ring-blue-500"
            id="clients-quick-search"
          />
          <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-3" />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery('')}
              className="absolute left-2.5 top-2.5 text-slate-400 hover:text-slate-600 p-0.5"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <select
          value={groupFilter}
          onChange={event => setGroupFilter(event.target.value)}
          aria-label="فیلتر گروه طرف‌حساب"
          className="w-full sm:w-auto rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
        >
          <option value="__all_groups__">همه گروه‌ها</option>
          <option value="__ungrouped__">بدون گروه</option>
          {availableGroups.map(group => <option key={group} value={group}>{group}</option>)}
        </select>

        <select
          value={effectiveSortBy}
          onChange={event => {
            const nextSort = event.target.value;
            if (nextSort === 'default' || nextSort === 'most_invoices' || nextSort === 'name_asc') {
              setSortBy(nextSort);
            } else if (canViewFinancials && (
              nextSort === 'highest_debt' || nextSort === 'highest_credit' || nextSort === 'top_buyers'
            )) {
              setSortBy(nextSort);
            }
          }}
          aria-label="مرتب‌سازی طرف‌حساب‌ها"
          className="w-full sm:w-auto rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
        >
          <option value="default">ترتیب پیش‌فرض</option>
          {canViewFinancials && <option value="highest_debt">بیشترین بدهی</option>}
          {canViewFinancials && <option value="highest_credit">بیشترین بستانکاری</option>}
          {canViewFinancials && <option value="top_buyers">بهترین خریداران</option>}
          <option value="most_invoices">بیشترین فاکتور</option>
          <option value="name_asc">نام (الفبایی)</option>
        </select>

        {/* Status Filter Chips */}
        <div className="flex items-center gap-1.5 w-full sm:w-auto overflow-x-auto pb-1 sm:pb-0">
          <button
            type="button"
            onClick={() => setStatusFilter('all')}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
              statusFilter === 'all'
                ? 'bg-slate-900 text-white shadow-xs'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            همه ({statusCounts.all})
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter('debtor')}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
              statusFilter === 'debtor'
                ? 'bg-rose-600 text-white shadow-xs'
                : 'bg-rose-50 text-rose-700 hover:bg-rose-100'
            }`}
          >
            بدهکاران ({statusCounts.debtor})
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter('creditor')}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
              statusFilter === 'creditor'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
            }`}
          >
            بستانکاران ({statusCounts.creditor})
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter('settled')}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
              statusFilter === 'settled'
                ? 'bg-slate-600 text-white shadow-xs'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            بی‌حساب ({statusCounts.settled})
          </button>
        </div>

        {/* Lifecycle / Archive Filter */}
        <div className="flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1 text-[11px]">
          <button
            type="button"
            onClick={() => setLifecycleFilter('active')}
            className={`px-2.5 py-1 rounded-lg font-semibold transition-colors ${
              lifecycleFilter === 'active'
                ? 'bg-white text-blue-700 shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            فعال ({lifecycleCounts.active})
          </button>
          <button
            type="button"
            onClick={() => setLifecycleFilter('archived')}
            className={`px-2.5 py-1 rounded-lg font-semibold transition-colors ${
              lifecycleFilter === 'archived'
                ? 'bg-white text-amber-700 shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            بایگانی ({lifecycleCounts.archived})
          </button>
          <button
            type="button"
            onClick={() => setLifecycleFilter('all')}
            className={`px-2.5 py-1 rounded-lg font-semibold transition-colors ${
              lifecycleFilter === 'all'
                ? 'bg-white text-slate-900 shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            کل ({lifecycleCounts.all})
          </button>
        </div>
      </div>

      {/* Accordion / Expandable List of Clients */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs divide-y divide-slate-100">
        {filteredClients.length === 0 ? (
          <div className="p-10 text-center text-slate-400 text-xs">
            هیچ مخاطبی مطابق با جستجوی شما یافت نشد.
            {(searchQuery || statusFilter !== 'all' || groupFilter !== '__all_groups__') && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setStatusFilter('all');
                  setGroupFilter('__all_groups__');
                }}
                className="block mx-auto mt-3 px-3 py-1.5 rounded-lg border border-slate-200 text-blue-700 hover:bg-blue-50 font-semibold"
              >
                پاک‌کردن جستجو و فیلترها
              </button>
            )}
          </div>
        ) : (
          paginatedClients.map(client => {
            const isExpanded = expandedId === client.id;
            const archived = isClientArchived(client);
            const bal = clientBalances.get(client.id) || 0;
            const clientMetric = clientMetricsMap.get(client.id);
            const clientInvoices = clientMetric?.clientInvoices || [];
            const clientChecks = clientMetric?.clientChecks || [];
            const clientGroupName = typeof client.metadata?.group === 'string' ? client.metadata.group.trim() : '';

            return (
              <div key={client.id} className={`transition-colors hover:bg-slate-50/50 ${archived ? 'bg-slate-50/70 opacity-85' : ''}`}>
                {/* Compact Row */}
                <div
                  onClick={() => toggleExpand(client.id)}
                  className="p-3.5 flex flex-col gap-2.5 cursor-pointer select-none sm:flex-row sm:items-center sm:justify-between sm:gap-3"
                >
                  <div className="flex items-start justify-between gap-2.5 w-full min-w-0 sm:w-auto sm:flex-1">
                    {/* Identity */}
                    <div className="flex items-start gap-2.5 min-w-0 flex-1">
                      <div className={`p-2 rounded-xl shrink-0 ${
                        client.type === 'corporate' ? 'bg-indigo-50 text-indigo-600' : 'bg-blue-50 text-blue-600'
                      }`}>
                        {client.type === 'corporate' ? (
                          <Building className="w-4 h-4" />
                        ) : (
                          <UserCheck className="w-4 h-4" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="block w-full min-w-0 font-bold text-sm sm:text-xs text-slate-900 leading-snug break-words sm:w-auto sm:truncate">{client.name}</span>
                          <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-600 font-medium">
                            {client.type === 'corporate' ? 'حقوقی' : 'حقیقی'}
                          </span>
                          {archived && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-amber-100 text-amber-800 font-semibold">
                              بایگانی‌شده
                            </span>
                          )}
                        </div>
                        {client.companyName && (
                          <p className="text-[11px] text-slate-400 break-words mt-0.5">{client.companyName}</p>
                        )}
                        {clientGroupName && (
                          <span className="mt-1 inline-flex max-w-full rounded-md bg-indigo-50 px-1.5 py-0.5 text-[10px] font-medium text-indigo-700 break-words">
                            {clientGroupName}
                          </span>
                        )}
                        {client.phone && (
                          <div className="md:hidden flex items-center gap-1.5 font-mono text-xs text-slate-500 mt-1">
                            <Phone className="w-3.5 h-3.5 text-slate-400" />
                            <span>{client.phone}</span>
                          </div>
                        )}
                    </div>
                  </div>

                  {/* Desktop: Phone & Counts */}
                  <div className="hidden md:flex items-center gap-6 text-xs text-slate-500">
                    {client.phone && (
                      <div className="flex items-center gap-1.5 font-mono">
                        <Phone className="w-3.5 h-3.5 text-slate-400" />
                        <span>{client.phone}</span>
                      </div>
                    )}
                    <div className="flex items-center gap-3 text-[11px] text-slate-400">
                      <span>{clientInvoices.length} فاکتور</span>
                      <span>•</span>
                      <span>{clientChecks.length} چک صیادی</span>
                    </div>
                  </div>

                  {/* Balance */}
                  <div className="shrink-0 text-left">
                    <div className={`text-xs font-bold font-mono ${
                      bal > 0 ? 'text-rose-600' : bal < 0 ? 'text-emerald-600' : 'text-slate-600'
                    }`}>
                      {formatCurrency(Math.abs(bal), settings.currency)}
                    </div>
                    <span className="text-[10px] text-slate-400">
                      {bal > 0 ? 'بدهکار به ما' : bal < 0 ? 'بستانکار از ما' : 'تسویه / بی‌حساب'}
                    </span>
                    {client.metadata?.openingSource?.mode === 'partner_current' &&
                      Math.abs(Number(client.metadata.openingSource.amount) || 0) > 0 && (
                      <div className="mt-0.5 text-[10px] font-bold text-purple-700">
                        جاری شریک (۳۰۱۰۲): {formatCurrency(Math.abs(Number(client.metadata.openingSource.amount)), settings.currency)}{' '}
                        {Number(client.metadata.openingSource.amount) > 0 ? 'بدهکار' : 'بستانکار'}
                      </div>
                    )}
                  </div>
                  </div>

                  {/* Action Buttons */}
                  <div className="flex items-center justify-end gap-1 pt-2 border-t border-slate-100 w-full sm:w-auto sm:pt-0 sm:border-t-0 shrink-0">
                      <button
                        type="button"
                        onClick={e => {
                          e.stopPropagation();
                          setStatementClient(client);
                        }}
                        className="p-2 sm:p-1.5 text-indigo-600 hover:text-indigo-800 hover:bg-indigo-50 rounded-lg transition-colors cursor-pointer"
                        title="کارت حساب تفصیلی و صورت ریز گردش اسناد"
                      >
                        <FileSpreadsheet className="w-4 h-4" />
                      </button>

                      <button
                        type="button"
                        onClick={e => {
                          e.stopPropagation();
                          setProfileClient(client);
                        }}
                        className="p-2 sm:p-1.5 text-sky-600 hover:text-sky-800 hover:bg-sky-50 rounded-lg transition-colors cursor-pointer"
                        title="مشاهده پروفایل کامل و پرینت انفرادی"
                        aria-label={`مشاهده پروفایل کامل و پرینت ${client.name}`}
                      >
                        <Printer className="w-4 h-4" />
                      </button>

                      <button
                        type="button"
                        onClick={e => openEditModal(client, e)}
                        className="p-2 sm:p-1.5 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors cursor-pointer"
                        title="ویرایش مشخصات طرف‌حساب"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>

                      <button
                        type="button"
                        disabled={isArchivingClient}
                        onClick={e => void handleToggleArchiveClient(client, !archived, e)}
                        className={`p-2 sm:p-1.5 rounded-lg transition-colors cursor-pointer ${
                          archived
                            ? 'text-emerald-600 hover:text-emerald-800 hover:bg-emerald-50'
                            : 'text-amber-600 hover:text-amber-800 hover:bg-amber-50'
                        }`}
                        title={archived ? 'فعال‌سازی مجدد طرف‌حساب' : 'بایگانی / غیرفعال‌سازی طرف‌حساب'}
                      >
                        {archived ? <RotateCcw className="w-4 h-4" /> : <Archive className="w-4 h-4" />}
                      </button>

                      <button
                        type="button"
                        onClick={e => handleDelete(client, e)}
                        className="p-2 sm:p-1.5 text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                        title="حذف یا بایگانی طرف‌حساب"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>

                      {/* Accordion Toggle */}
                      <button
                        type="button"
                        aria-label={isExpanded ? `بستن جزئیات ${client.name}` : `نمایش جزئیات ${client.name}`}
                        aria-expanded={isExpanded}
                        onClick={e => {
                          e.stopPropagation();
                          toggleExpand(client.id);
                        }}
                        className="p-2 sm:p-1.5 text-slate-400 hover:text-slate-700 rounded-lg"
                      >
                        {isExpanded ? (
                          <ChevronUp className="w-4 h-4 text-blue-600" />
                        ) : (
                          <ChevronDown className="w-4 h-4" />
                        )}
                      </button>
                  </div>
                </div>

                {/* Expanded Accordion Details */}
                {isExpanded && (
                  <div className="bg-slate-50/70 p-4 border-t border-slate-100 text-xs text-slate-600 space-y-4 animate-in fade-in duration-150">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-white p-3 rounded-xl border border-slate-200/80">
                      <div>
                        <span className="text-[10px] text-slate-400 block">شماره تماس:</span>
                        <span className="font-mono font-medium text-slate-800">{client.phone || 'ثبت نشده'}</span>
                      </div>
                      <div>
                        <span className="text-[10px] text-slate-400 block">کد ملی / شناسه ملی:</span>
                        <span className="font-mono font-medium text-slate-800">{client.nationalCode || 'ثبت نشده'}</span>
                      </div>
                      <div>
                        <span className="text-[10px] text-slate-400 block">کد اقتصادی:</span>
                        <span className="font-mono font-medium text-slate-800">{client.economicCode || 'ثبت نشده'}</span>
                      </div>
                      <div>
                        <span className="text-[10px] text-slate-400 block">ایمیل:</span>
                        <span className="font-mono font-medium text-slate-800">{client.email || 'ثبت نشده'}</span>
                      </div>
                      {client.address && (
                        <div className="col-span-2 sm:col-span-4 pt-1 border-t border-slate-100">
                          <span className="text-[10px] text-slate-400 block">نشانی:</span>
                          <span className="text-slate-700">{client.address}</span>
                        </div>
                      )}
                      {(client.postalCode || client.lat !== undefined || client.latitude !== undefined) && (
                        <div className="col-span-2 sm:col-span-4 flex flex-wrap gap-x-6 gap-y-2 border-t border-slate-100 pt-2">
                          {client.postalCode && (
                            <div>
                              <span className="text-[10px] text-slate-400 block">کد پستی:</span>
                              <span className="font-mono font-medium text-slate-800">{client.postalCode}</span>
                            </div>
                          )}
                          {(client.lat ?? client.latitude) !== undefined && (client.lng ?? client.longitude) !== undefined && (
                            <div>
                              <span className="text-[10px] text-slate-400 block">مختصات جغرافیایی:</span>
                              <span className="font-mono font-medium text-slate-800">
                                {client.lat ?? client.latitude}, {client.lng ?? client.longitude}
                              </span>
                              <a
                                href={`https://www.openstreetmap.org/?mlat=${client.lat ?? client.latitude}&mlon=${client.lng ?? client.longitude}#map=16/${client.lat ?? client.latitude}/${client.lng ?? client.longitude}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 hover:text-blue-900"
                              >
                                مسیریابی روی نقشه
                              </a>
                            </div>
                          )}
                        </div>
                      )}
                      {client.notes && (
                        <div className="col-span-2 sm:col-span-4 border-t border-slate-100 pt-2">
                          <span className="text-[10px] text-slate-400 block">یادداشت طرف‌حساب:</span>
                          <span className="whitespace-pre-wrap text-slate-700">{client.notes}</span>
                        </div>
                      )}
                    </div>

                    {/* Credit Status & Action Row */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 bg-white rounded-xl border border-slate-200/80">
                      <div className="flex flex-wrap items-center gap-2">
                        {client.creditLimit && client.creditLimit > 0 ? (
                          <span className="text-[11px] px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 font-mono font-semibold flex items-center gap-1">
                            <Scale className="w-3.5 h-3.5 text-amber-600" />
                            سقف اعتبار: {formatCurrency(client.creditLimit, settings.currency)}
                          </span>
                        ) : (
                          <span className="text-[11px] text-slate-400 px-2 py-0.5">
                            سقف اعتبار: نامحدود
                          </span>
                        )}
                        {client.isBlockedForCredit && (
                          <span className="text-[11px] px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 font-bold flex items-center gap-1">
                            <ShieldAlert className="w-3.5 h-3.5 text-rose-600" />
                            مسدودیت صدور فاکتور نسیه
                          </span>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => setProfileClient(client)}
                        className="flex items-center gap-1.5 px-3.5 py-1.5 bg-sky-50 hover:bg-sky-100 text-sky-700 rounded-xl text-xs font-bold border border-sky-200 transition-colors cursor-pointer shrink-0"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>مشاهده و چاپ پروفایل ۳۶۰ درجه</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setStatementClient(client)}
                        className="flex items-center gap-1.5 px-3.5 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-xl text-xs font-bold border border-indigo-200 transition-colors cursor-pointer shrink-0"
                      >
                        <FileSpreadsheet className="w-3.5 h-3.5" />
                        <span>مشاهده و چاپ کارت حساب تفصیلی</span>
                      </button>
                    </div>

                    {/* Related Invoices & Checks Quick View */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {/* Invoices */}
                      <div className="bg-white p-3 rounded-xl border border-slate-200/80">
                        <div className="flex items-center justify-between pb-2 border-b border-slate-100 mb-2">
                          <span className="font-bold text-slate-800 flex items-center gap-1.5">
                            <FileText className="w-3.5 h-3.5 text-blue-600" />
                            فاکتورهای ثبت‌شده ({clientInvoices.length})
                          </span>
                        </div>
                        {clientInvoices.length === 0 ? (
                          <p className="text-[11px] text-slate-400 py-1">فاکتوری برای این طرف‌حساب ثبت نشده است.</p>
                        ) : (
                          <div className="space-y-1.5 max-h-32 overflow-y-auto">
                            {clientInvoices.slice(0, 4).map(inv => (
                              <div key={inv.id} className="flex items-center justify-between text-[11px] p-1.5 bg-slate-50 rounded-lg">
                                <span className="font-mono font-bold">#{inv.invoiceNumber}</span>
                                <span className="text-slate-500 font-mono">{inv.date}</span>
                                <span className="font-bold text-slate-800 font-mono">
                                  {formatCurrency(inv.grandTotal, settings.currency)}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Checks */}
                      <div className="bg-white p-3 rounded-xl border border-slate-200/80">
                        <div className="flex items-center justify-between pb-2 border-b border-slate-100 mb-2">
                          <span className="font-bold text-slate-800 flex items-center gap-1.5">
                            <CreditCard className="w-3.5 h-3.5 text-purple-600" />
                            اسناد و چک‌های صیادی ({clientChecks.length})
                          </span>
                        </div>
                        {clientChecks.length === 0 ? (
                          <p className="text-[11px] text-slate-400 py-1">چکی برای این طرف‌حساب ثبت نشده است.</p>
                        ) : (
                          <div className="space-y-1.5 max-h-32 overflow-y-auto">
                            {clientChecks.slice(0, 4).map(chk => (
                              <div key={chk.id} className="flex items-center justify-between text-[11px] p-1.5 bg-slate-50 rounded-lg">
                                <span className="font-mono">صیاد: {chk.sayadNumber.slice(-6)}</span>
                                <span className="text-slate-500 font-mono">{chk.dueDate}</span>
                                <span className="font-bold text-slate-800 font-mono">
                                  {formatCurrency(chk.amount, settings.currency)}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {filteredClients.length > 0 && (
        <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs sm:flex-row sm:items-center sm:justify-between">
          <span className="text-slate-600">
            نمایش {(safeCurrentPage - 1) * pageSize + 1} تا {Math.min(safeCurrentPage * pageSize, filteredClients.length)} از {filteredClients.length} طرف‌حساب
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2 text-slate-600">
              تعداد در صفحه
              <select
                value={pageSize}
                onChange={event => {
                  const nextPageSize = Number(event.target.value);
                  if (nextPageSize === 30 || nextPageSize === 50 || nextPageSize === 100) {
                    setPageSize(nextPageSize);
                  }
                }}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5"
              >
                <option value={30}>۳۰</option>
                <option value={50}>۵۰</option>
                <option value={100}>۱۰۰</option>
              </select>
            </label>
            <button
              type="button"
              onClick={() => setCurrentPage(page => Math.max(1, page - 1))}
              disabled={safeCurrentPage <= 1}
              className="rounded-lg border border-slate-200 px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
            >
              صفحه قبل
            </button>
            <span className="min-w-20 text-center text-slate-600">صفحه {safeCurrentPage} از {pageCount}</span>
            <button
              type="button"
              onClick={() => setCurrentPage(page => Math.min(pageCount, page + 1))}
              disabled={safeCurrentPage >= pageCount}
              className="rounded-lg border border-slate-200 px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
            >
              صفحه بعد
            </button>
          </div>
        </div>
      )}

      {/* Modal: Add or Edit Client */}
      {showModal && (
        <ModalPortal onClose={() => setShowModal(false)}>
          <div className="bg-white rounded-3xl max-w-3xl w-full h-[min(90dvh,680px)] max-h-[90dvh] p-4 sm:p-6 shadow-2xl border border-slate-100 flex flex-col overflow-hidden">
            <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-100 shrink-0">
              <div>
                <h3 className="text-base sm:text-lg font-bold text-slate-900">
                  {editingClient ? 'ویرایش طرف‌حساب' : 'افزودن طرف‌حساب'}
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {editingClient ? 'اطلاعات اصلی، شناسه‌ها و اعتبار طرف‌حساب را تکمیل کنید.' : 'با نام کامل ثبت سریع کنید؛ اطلاعات تکمیلی اختیاری است.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="flex items-center gap-1.5 px-3 py-2 bg-slate-100 hover:bg-rose-50 text-slate-600 hover:text-rose-700 rounded-xl text-xs font-bold transition-colors"
                aria-label="بستن فرم طرف‌حساب"
              >
                <X className="w-4 h-4" />
                <span className="hidden sm:inline">بستن</span>
              </button>
            </div>

            {editingClient && (
            <div className="grid grid-cols-3 gap-2 py-3 shrink-0" aria-label="مراحل فرم">
              {[
                { step: 1 as const, label: 'اطلاعات اصلی' },
                { step: 2 as const, label: 'راه‌های ارتباطی' },
                { step: 3 as const, label: 'مانده و اعتبار' }
              ].map(({ step, label }) => (
                <button
                  key={step}
                  type="button"
                  onClick={() => goToClientFormStep(step)}
                  aria-current={formStep === step ? 'step' : undefined}
                  className={`rounded-xl px-2 py-2 text-[10px] sm:text-xs font-semibold transition-colors ${
                    formStep === step
                      ? 'bg-blue-600 text-white shadow-sm'
                      : formStep > step
                      ? 'bg-blue-50 text-blue-700 hover:bg-blue-100'
                      : 'bg-slate-50 text-slate-600 hover:bg-blue-50 hover:text-blue-700'
                  }`}
                >
                  <span className="ml-1">{step}.</span>{label}
                </button>
              ))}
            </div>
            )}

            <div className="flex-1 min-h-0 flex flex-col" data-enter-nav="true">
              <div className="flex-1 min-h-0 overflow-y-auto py-2">
                {formStep === 1 && (
                  <section className="space-y-4" aria-labelledby="client-form-step-1">
                    <div>
                      <h4 id="client-form-step-1" className="text-sm font-bold text-slate-800">اطلاعات اصلی</h4>
                      <p className="text-[11px] text-slate-500 mt-1">برای ثبت سریع، نام و نوع کافی است؛ اطلاعات دیگر را می‌توانید بعداً تکمیل کنید.</p>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="font-semibold text-slate-700 block mb-1">نام کامل یا عنوان *</label>
                        <input
                          type="text"
                          required
                          autoFocus
                          value={name}
                          onChange={e => {
                            setName(e.target.value);
                            setConfirmSimilarName(false);
                            setClientFormError(null);
                          }}
                          placeholder="مثال: شرکت فنی مهندسی هابینو"
                          className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-blue-100"
                        />
                      </div>
                      {editingClient && (
                        <>
                          <div>
                            <label className="font-semibold text-slate-700 block mb-1">نوع شخصیت</label>
                            <select
                              value={type}
                              onChange={e => setType(e.target.value as 'individual' | 'corporate')}
                              className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-blue-100"
                            >
                              <option value="individual">حقیقی (فردی / کارفرما)</option>
                              <option value="corporate">حقوقی (شرکت / سازمان)</option>
                            </select>
                          </div>
                          <div>
                            <label className="font-semibold text-slate-700 block mb-1">نام شرکت / برند</label>
                            <input
                              type="text"
                              value={companyName}
                              onChange={e => setCompanyName(e.target.value)}
                              placeholder="در صورت وجود"
                              className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white"
                            />
                          </div>
                          <div>
                            <label className="font-semibold text-slate-700 block mb-1">گروه / دسته‌بندی مخاطب</label>
                            <input
                              type="text"
                              list="habino-client-group-options"
                              value={clientGroup}
                              onChange={e => setClientGroup(e.target.value)}
                              placeholder="مثال: مشتریان VIP"
                              className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white"
                            />
                            <datalist id="habino-client-group-options">
                              {groupOptions.map(group => (
                                <option key={group} value={group} />
                              ))}
                            </datalist>
                          </div>
                          <div>
                            <label className="font-semibold text-slate-700 block mb-1">سطح قیمت فروش</label>
                            <select
                              value={priceTier}
                              onChange={event => setPriceTier(event.target.value as 'retail' | 'partner' | 'wholesale')}
                              className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-blue-100"
                            >
                              <option value="retail">مصرف‌کننده</option>
                              <option value="partner">همکار</option>
                              <option value="wholesale">عمده</option>
                            </select>
                          </div>
                        </>
                      )}
                      <div>
                        <label className="font-semibold text-slate-700 block mb-1">شماره تماس (اختیاری)</label>
                        <input
                          type="tel"
                          value={phone}
                          onChange={e => setPhone(e.target.value)}
                          placeholder="مثال: ۰۹۱۲۱۲۳۴۵۶۷"
                          className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white font-mono"
                        />
                      </div>
                    </div>
                    {!editingClient && (
                      <details className="rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2">
                        <summary className="flex cursor-pointer select-none items-center gap-1.5 text-xs font-bold text-slate-700">
                          <span>نام شرکت یا برند (اختیاری)</span>
                          <FieldHelpTooltip content="شناسه‌ها، نشانی، نقشه، مانده اول دوره و سقف اعتبار اختیاری‌اند و می‌توانند در ویرایش تکمیل شوند." />
                        </summary>
                        <div className="mt-3">
                          <div>
                            <label className="font-semibold text-slate-700 block mb-1">نام شرکت / برند</label>
                            <input
                              type="text"
                              value={companyName}
                              onChange={e => setCompanyName(e.target.value)}
                              placeholder="در صورت وجود"
                              className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl"
                            />
                          </div>
                        </div>
                      </details>
                    )}
                  </section>
                )}

                {(formStep === 2 || !editingClient) && (
                  <section className="space-y-2" aria-labelledby="client-form-step-2">
                    <details open={Boolean(editingClient) || undefined} className="rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2">
                      <summary id={editingClient ? 'client-form-step-2' : undefined} className="flex cursor-pointer select-none items-center gap-1 text-xs font-bold text-slate-700">
                        {editingClient ? 'شناسه‌ها و راه‌های ارتباطی' : 'تکمیل اطلاعات تکمیلی و شناسه‌ها (اختیاری)'}
                        <FieldHelpTooltip content="شناسه‌ها، گروه‌بندی، نشانی و موقعیت نقشه برای ثبت طرف‌حساب اجباری نیستند و بعداً نیز قابل تکمیل‌اند." />
                      </summary>
                      <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2">
                      {!editingClient && (
                        <div className="col-span-2 sm:col-span-1">
                          <label className="text-xs font-semibold text-slate-700 block mb-1">گروه / دسته‌بندی مخاطب</label>
                          <input
                            type="text"
                            list="habino-client-group-options"
                            value={clientGroup}
                            onChange={e => setClientGroup(e.target.value)}
                            placeholder="مثال: مشتریان VIP"
                            className="w-full min-w-0 p-2 bg-slate-50 border border-slate-200 rounded-xl text-xs"
                          />
                          <datalist id="habino-client-group-options">
                            {groupOptions.map(group => <option key={group} value={group} />)}
                          </datalist>
                        </div>
                      )}
                      <div>
                        <label className="text-xs font-semibold text-slate-700 flex items-center gap-1 mb-1">
                          کد ملی / شناسه ملی
                          <FieldHelpTooltip content="برای شخص حقیقی کد ملی و برای شخص حقوقی شناسه ملی را وارد کنید؛ مقدار فقط برای تکمیل پرونده است." />
                        </label>
                        <input
                          type="text"
                          value={nationalCode}
                          onChange={e => setNationalCode(e.target.value)}
                          placeholder="۱۰ یا ۱۱ رقم"
                          className="w-full min-w-0 p-2 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white font-mono text-xs"
                        />
                      </div>
                      <div>
                        <label className="text-xs font-semibold text-slate-700 block mb-1">کد اقتصادی</label>
                        <input
                          type="text"
                          value={economicCode}
                          onChange={e => setEconomicCode(e.target.value)}
                          placeholder="کد اقتصادی"
                          className="w-full min-w-0 p-2 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white font-mono text-xs"
                        />
                      </div>
                      <div className="col-span-2">
                        <label className="text-xs font-semibold text-slate-700 block mb-1">پست الکترونیکی</label>
                        <input
                          type="email"
                          dir="ltr"
                          value={email}
                          onChange={e => setEmail(e.target.value)}
                          placeholder="info@example.com"
                          className="w-full p-2 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white font-mono text-xs text-left"
                        />
                      </div>
                      <div className="col-span-2">
                        <label className="text-xs font-semibold text-slate-700 flex items-center gap-1 mb-1">
                          نشانی
                          <FieldHelpTooltip content="نشانی و کدپستی را می‌توانید دستی وارد کنید یا از انتخاب‌گر نقشه دریافت کنید." />
                        </label>
                        <textarea
                          rows={2}
                          value={address}
                          onChange={e => setAddress(e.target.value)}
                          placeholder="استان، شهر، خیابان، پلاک و کد پستی"
                          className="w-full resize-none p-2 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white text-xs"
                        />
                        <div className="grid grid-cols-1 sm:grid-cols-[1fr_11rem] gap-2 items-start">
                          <OnlineAddressMapPicker
                            value={address}
                            postalCode={postalCode}
                            lat={latitude}
                            lng={longitude}
                            onSelectAddress={payload => {
                              setAddress(payload.address);
                              if (payload.postalCode) {
                                setPostalCode(payload.postalCode);
                              }
                              setLatitude(payload.lat);
                              setLongitude(payload.lng);
                            }}
                          />
                          <input
                            type="text"
                            value={postalCode}
                            onChange={e => setPostalCode(e.target.value)}
                            placeholder="کد پستی (اختیاری)"
                            className="mt-2 w-full min-w-0 rounded-xl border border-slate-200 bg-slate-50 p-2 text-xs focus:bg-white"
                          />
                        </div>
                      </div>
                      </div>
                    </details>
                  </section>
                )}

                {(formStep === 3 || !editingClient) && (
                  <section className="space-y-3" aria-labelledby="client-form-step-3">
                    <details open={Boolean(editingClient) || undefined} className="rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2">
                      <summary id={editingClient ? 'client-form-step-3' : undefined} className="flex cursor-pointer select-none items-center gap-1 text-xs font-bold text-slate-700">
                        {editingClient ? 'مانده اول دوره و اعتبار' : 'مانده اول دوره و سقف اعتبار (اختیاری)'}
                        <FieldHelpTooltip content="ثبت مانده افتتاحیه اختیاری است؛ مانده تجاری با طرف‌حساب و حساب تراز افتتاحیه ۳۰۱۰۳ به‌صورت دوبل ثبت می‌شود." />
                      </summary>
                      <div className="mt-3 space-y-3">

                    <div className="rounded-2xl border border-blue-100 bg-blue-50/60 p-3 space-y-2.5">
                      {settings.openingPeriodStatus === 'completed' ? (
                        <p className="text-xs text-slate-700 leading-relaxed">
                          دوره افتتاحیه بسته شده است؛ مانده از طریق فاکتور، دریافت، پرداخت یا سند اصلاحی ثبت می‌شود.
                        </p>
                      ) : (
                        <>
                          <div className="flex items-center justify-between gap-2">
                            <label className="font-bold text-slate-800 text-xs flex items-center gap-1.5">
                              <CreditCard className="w-4 h-4 text-blue-600" />
                              مانده حساب اول دوره
                              <FieldHelpTooltip content="مانده اول دوره مربوط به پیش از نخستین سند جاری است و در صورت ثبت، سند افتتاحیه متوازن ایجاد می‌شود." />
                            </label>
                            <span className="text-[10px] text-blue-700">
                              {settings.currency === 'IRT' ? 'تومان' : settings.currency === 'USD' ? 'دلار' : 'ریال'}
                            </span>
                          </div>
                          <div className="grid grid-cols-3 gap-1 p-1 bg-white rounded-xl border border-slate-200">
                            <button
                              type="button"
                              onClick={() => { setBalanceType('zero'); setBalance(0); }}
                              className={`py-2 px-1 text-[10px] sm:text-xs font-bold rounded-lg ${
                                balanceType === 'zero' ? 'bg-slate-800 text-white' : 'text-slate-600 hover:bg-slate-50'
                              }`}
                            >
                              بی‌حساب
                            </button>
                            <button
                              type="button"
                              onClick={() => setBalanceType('debtor')}
                              className={`py-2 px-1 text-[10px] sm:text-xs font-bold rounded-lg ${
                                balanceType === 'debtor' ? 'bg-amber-600 text-white' : 'text-slate-600 hover:bg-slate-50'
                              }`}
                            >
                              بدهکار به ما
                            </button>
                            <button
                              type="button"
                              onClick={() => setBalanceType('creditor')}
                              className={`py-2 px-1 text-[10px] sm:text-xs font-bold rounded-lg ${
                                balanceType === 'creditor' ? 'bg-emerald-600 text-white' : 'text-slate-600 hover:bg-slate-50'
                              }`}
                            >
                              بستانکار از ما
                            </button>
                          </div>
                          {balanceType !== 'zero' && (
                            <div className="space-y-2.5">
                              <input
                                type="number"
                                min="0"
                                value={balance || ''}
                                onChange={e => setBalance(Math.max(0, Number(e.target.value)))}
                                placeholder={`مبلغ مانده به ${settings.currency === 'IRT' ? 'تومان' : settings.currency === 'USD' ? 'دلار' : 'ریال'}`}
                                aria-label="مبلغ مانده اول دوره"
                                className="w-full p-2.5 bg-white border border-blue-200 rounded-xl focus:ring-2 focus:ring-blue-500 font-mono text-sm font-bold text-slate-800"
                              />
                              <div className="space-y-1.5">
                                <span className="block text-[11px] font-bold text-slate-700">طبقه‌بندی حسابداری مانده اول دوره:</span>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => setOpeningAccountMode('commercial')}
                                    className={`py-2 px-2.5 rounded-xl border text-[11px] font-bold text-right transition-colors ${
                                      openingAccountMode === 'commercial'
                                        ? 'bg-blue-600 text-white border-blue-600'
                                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                                    }`}
                                  >
                                    طرف‌حساب تجاری (۱۰۲۰۱ / ۲۰۱۰۱)
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpeningAccountMode('partner_current');
                                      if (!partnerTafsiliCode && partnerOptions[0]?.code) {
                                        setPartnerTafsiliCode(partnerOptions[0].code);
                                      }
                                    }}
                                    className={`py-2 px-2.5 rounded-xl border text-[11px] font-bold text-right transition-colors ${
                                      openingAccountMode === 'partner_current'
                                        ? 'bg-purple-600 text-white border-purple-600'
                                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                                    }`}
                                  >
                                    جاری شرکا و سهامداران (۳۰۱۰۲)
                                  </button>
                                </div>
                              </div>
                              {openingAccountMode === 'partner_current' && (
                                <div className="rounded-xl border border-purple-200 bg-purple-50/70 p-2.5 space-y-2">
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-[11px] font-bold text-purple-900">انتخاب شریک / سهامدار (تفصیلی ۳۰۱۰۲)</span>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setShowQuickPartnerForm(v => !v);
                                        setQuickPartnerError(null);
                                      }}
                                      className="text-[11px] font-bold text-purple-700 hover:underline"
                                    >
                                      + افزودن شریک
                                    </button>
                                  </div>
                                  <select
                                    value={partnerTafsiliCode}
                                    onChange={e => setPartnerTafsiliCode(e.target.value)}
                                    className="w-full rounded-xl border border-purple-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-800"
                                  >
                                    <option value="">-- انتخاب شریک یا سهامدار --</option>
                                    {partnerOptions.map(partner => (
                                      <option key={partner.code} value={partner.code}>
                                        {partner.title} (کد {partner.code})
                                      </option>
                                    ))}
                                  </select>
                                  {showQuickPartnerForm && (
                                    <div className="flex flex-col sm:flex-row gap-1.5 pt-1">
                                      <input
                                        type="text"
                                        value={quickPartnerName}
                                        onChange={e => setQuickPartnerName(e.target.value)}
                                        placeholder="نام شریک یا سهامدار"
                                        className="flex-1 rounded-xl border border-purple-200 bg-white px-2.5 py-1.5 text-xs"
                                      />
                                      <button
                                        type="button"
                                        onClick={handleQuickAddPartner}
                                        className="rounded-xl bg-purple-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-purple-800"
                                      >
                                        ثبت شریک
                                      </button>
                                    </div>
                                  )}
                                  {quickPartnerError && (
                                    <p className="text-[11px] text-rose-700">{quickPartnerError}</p>
                                  )}
                                </div>
                              )}
                              <p className="text-[10px] leading-relaxed text-slate-600">
                                {openingAccountMode === 'partner_current'
                                  ? 'مانده در حساب جاری شرکا (۳۰۱۰۲) با تفصیلی شریک و در برابر حساب تراز افتتاحیه (۳۰۱۰۳) ثبت می‌شود و مانده‌های تجاری مشتری را مخدوش نمی‌کند.'
                                  : 'سند متوازن افتتاحیه در حساب‌های دریافتنی/پرداختنی تجاری (۱۰۲۰۱/۲۰۱۰۱) و در برابر تراز افتتاحیه (۳۰۱۰۳) ثبت می‌شود؛ تصفیه نهایی ۳۰۱۰۳ به سرمایه یا سود انباشته در بخش سهامداران انجام می‌گردد.'}
                              </p>
                            </div>
                          )}
                        </>
                      )}
                    </div>

                    <div className="rounded-2xl border border-amber-200/80 bg-amber-50/60 p-3 space-y-2">
                      <div className="flex items-center gap-1.5 font-bold text-slate-800 text-xs">
                        <ShieldAlert className="w-4 h-4 text-amber-600" />
                        سقف اعتبار و فروش نسیه
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                        <div>
                          <label className="text-[11px] text-slate-600 flex items-center gap-1 mb-1">
                            حداکثر بدهی مجاز (صفر = نامحدود)
                            <FieldHelpTooltip content="با رسیدن مانده بدهی به این سقف، ثبت فروش نسیه محدود می‌شود؛ صفر به معنای نامحدود است." />
                          </label>
                          <input
                            type="number"
                            min="0"
                            value={creditLimit || ''}
                            onChange={e => setCreditLimit(Math.max(0, Number(e.target.value)))}
                            placeholder="مثلاً ۵۰,۰۰۰,۰۰۰"
                            className="w-full p-2.5 bg-white border border-amber-200 rounded-xl focus:ring-2 focus:ring-amber-500 font-mono text-xs font-bold"
                          />
                        </div>
                        <label className="flex items-center gap-2 cursor-pointer select-none text-xs font-bold text-rose-700">
                          <input
                            type="checkbox"
                            checked={isBlockedForCredit}
                            onChange={e => setIsBlockedForCredit(e.target.checked)}
                            className="w-4 h-4 text-rose-600 rounded border-slate-300 focus:ring-rose-500"
                          />
                          مسدودکردن کامل صدور فاکتور نسیه
                        </label>
                      </div>
                    </div>
                      </div>
                    </details>
                  </section>
                )}
              </div>

              {duplicateCheck.hardMatches.length > 0 && (
                <div role="alert" className="mb-2 rounded-xl bg-rose-50 border border-rose-200 px-3 py-2.5 text-xs text-rose-800 space-y-1.5">
                  <div className="font-bold">
                    تداخل شناسه یکتا: {duplicateCheck.hardMatches[0].label} برای «{duplicateCheck.hardMatches[0].client.name}»
                    {isClientArchived(duplicateCheck.hardMatches[0].client) ? ' (بایگانی‌شده)' : ''} قبلاً ثبت شده است.
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleInspectExistingDuplicate(duplicateCheck.hardMatches[0].client, isClientArchived(duplicateCheck.hardMatches[0].client))}
                      className="rounded-lg bg-rose-700 hover:bg-rose-800 px-3 py-1 text-[11px] font-bold text-white"
                    >
                      {isClientArchived(duplicateCheck.hardMatches[0].client)
                        ? 'بازیابی از بایگانی و ویرایش پروفایل'
                        : 'باز کردن پروفایل موجود'}
                    </button>
                  </div>
                </div>
              )}

              {duplicateCheck.hardMatches.length === 0 && duplicateCheck.nameMatches.length > 0 && (
                <div className="mb-2 rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-900 space-y-1.5">
                  <div>
                    هشدار تشابه نام: طرف‌حساب با نام مشابه ({duplicateCheck.nameMatches.map(c => c.name + (isClientArchived(c) ? ' [بایگانی]' : '')).join('، ')}) از قبل در سامانه وجود دارد.
                  </div>
                  <label className="flex items-center gap-2 cursor-pointer font-semibold">
                    <input
                      type="checkbox"
                      checked={confirmSimilarName}
                      onChange={e => {
                        setConfirmSimilarName(e.target.checked);
                        setClientFormError(null);
                      }}
                      className="w-4 h-4 rounded border-amber-400 text-amber-600"
                    />
                    <span>تأیید می‌کنم شخص جدیدی است و با آگاهی قصد ثبت دارم.</span>
                  </label>
                </div>
              )}

              {clientFormError && (
                <p role="alert" className="mb-2 rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-700">
                  {clientFormError}
                </p>
              )}
              <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-100 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    if (formStep === 1) setShowModal(false);
                    else {
                      setClientFormError(null);
                      setFormStep(step => Math.max(step - 1, 1) as 1 | 2 | 3);
                    }
                  }}
                  className="px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-xl text-xs font-semibold"
                >
                  {formStep === 1 ? 'انصراف' : 'مرحله قبل'}
                </button>
                {editingClient && formStep < 3 ? (
                  <button
                    type="button"
                    data-enter-target="true"
                    onClick={advanceClientForm}
                    className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold shadow-sm"
                  >
                    ادامه
                  </button>
                ) : (
                  <div className="flex items-center gap-2">
                    {!editingClient && (
                      <button
                        type="button"
                        disabled={!name.trim()}
                        onClick={() => void handleSubmit(true)}
                        className="flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-4 py-2 text-xs font-bold text-blue-700 hover:bg-blue-100 disabled:cursor-not-allowed disabled:opacity-50"
                        title="ثبت سریع با نام؛ جزئیات تکمیلی و مانده افتتاحیه اعمال نمی‌شود"
                      >
                        <Save className="h-3.5 w-3.5" />
                        ثبت سریع
                      </button>
                    )}
                    <button
                      type="button"
                      data-enter-target="true"
                      disabled={!name.trim()}
                      onClick={() => void handleSubmit()}
                      className="flex items-center gap-1.5 px-5 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold shadow-sm"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>{editingClient ? 'ذخیره تغییرات' : 'ثبت طرف‌حساب'}</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Confirmation Modal for Client Deletion / Archiving */}
      {clientToDelete && (
        <ModalPortal onClose={() => {
          setDeleteModalError(null);
          setClientToDelete(null);
        }}>
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4" dir="rtl">
            <div className="flex items-start gap-4">
              <div className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 border ${
                deleteModalEligibility?.canHardDelete
                  ? 'bg-rose-50 text-rose-600 border-rose-100'
                  : 'bg-amber-50 text-amber-600 border-amber-100'
              }`}>
                <AlertCircle className="w-6 h-6" />
              </div>
              <div className="min-w-0">
                <h3 className="text-lg font-bold text-slate-900">
                  {deleteModalEligibility?.canHardDelete ? 'حذف طرف‌حساب' : 'بایگانی طرف‌حساب (غیرقابل حذف فیزیکی)'}
                </h3>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  {deleteModalEligibility?.canHardDelete ? (
                    <>
                      آیا از حذف دائمی طرف‌حساب «<span className="font-semibold text-slate-900">{clientToDelete.name}</span>» از سامانه حسابداری اطمینان دارید؟
                    </>
                  ) : (
                    deleteModalEligibility?.reason ||
                    'به دلیل وجود سابقه مالی، حذف فیزیکی مجاز نیست؛ می‌توانید این طرف‌حساب را بایگانی کنید.'
                  )}
                </p>
              </div>
            </div>

            {deleteModalEligibility?.canHardDelete && deleteModalEligibility.hasOpeningBalance && (
              <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-[11px] text-amber-900 leading-relaxed">
                این طرف‌حساب دارای مانده اول دوره است و چون دوره افتتاحیه هنوز بسته نشده، سند افتتاحیه متناظر آن نیز به‌صورت اتمیک از دفتر کل پاک خواهد شد.
              </div>
            )}

            {deleteModalError && (
              <div role="alert" className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs text-rose-700 leading-relaxed">
                {deleteModalError}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                disabled={isDeletingClient || isArchivingClient}
                onClick={() => {
                  setDeleteModalError(null);
                  setClientToDelete(null);
                }}
                className="px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-xl text-xs font-semibold"
              >
                انصراف
              </button>

              {!isClientArchived(clientToDelete) && (
                <button
                  type="button"
                  disabled={isDeletingClient || isArchivingClient}
                  onClick={() => void handleToggleArchiveClient(clientToDelete, true)}
                  className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold shadow-xs flex items-center gap-1.5 disabled:opacity-60"
                >
                  <Archive className="w-4 h-4" />
                  <span>{isArchivingClient ? 'در حال بایگانی...' : 'بایگانی / غیرفعال‌سازی'}</span>
                </button>
              )}

              {deleteModalEligibility?.canHardDelete && !deleteModalError && (
                <button
                  type="button"
                  disabled={isDeletingClient || isArchivingClient}
                  onClick={() => void confirmDeleteClient()}
                  className="px-5 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold shadow-xs flex items-center gap-1.5 disabled:opacity-60"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>{isDeletingClient ? 'در حال حذف...' : 'حذف دائمی'}</span>
                </button>
              )}
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Detailed Client Statement Modal */}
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

      {profileClient && (
        <ClientProfilePrintModal
          mode="profile"
          clients={[profileClient]}
          clientMetrics={canViewFinancials ? clientMetricsMap : undefined}
          selectedClient={profileClient}
          balances={canViewFinancials ? clientBalances : new Map()}
          canViewFinancials={canViewFinancials}
          settings={settings}
          invoices={invoices}
          checks={checks}
          onClose={() => setProfileClient(null)}
        />
      )}

      {showDirectoryPrint && (
        <ClientProfilePrintModal
          mode="directory"
          clients={filteredClients}
          clientMetrics={canViewFinancials ? clientMetricsMap : undefined}
          balances={canViewFinancials ? clientBalances : new Map()}
          canViewFinancials={canViewFinancials}
          settings={settings}
          invoices={invoices}
          checks={checks}
          onClose={() => setShowDirectoryPrint(false)}
        />
      )}

      {/* Reconcile Results Modal */}
      {reconcileReport && (
        <ModalPortal onClose={() => setReconcileReport(null)}>
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center border border-emerald-100">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  گزارش تطبیق و بازسازی اسناد (Reconciliation)
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  تطبیق تراز افتتاحیه، دفتر کل و حذف رکوردهای یتیم
                </p>
              </div>
            </div>

            <div className="space-y-2 text-xs bg-slate-50 p-4 rounded-2xl border border-slate-200">
              <div className="flex items-center justify-between py-1 border-b border-slate-200/60">
                <span className="text-slate-600">رکوردهای یتیم شناسایی و پاکسازی‌شده:</span>
                <span className="font-bold font-mono text-slate-900">{reconcileReport.purgedOrphansCount} ردیف</span>
              </div>
              <div className="flex items-center justify-between py-1 border-b border-slate-200/60">
                <span className="text-slate-600">اسناد افتتاحیه دفتر کل بازسازی‌شده:</span>
                <span className="font-bold font-mono text-slate-900">{reconcileReport.reconstructedOpeningEntriesCount} سند</span>
              </div>
              <div className="flex items-center justify-between py-1 border-b border-slate-200/60">
                <span className="text-slate-600">جمع کل بدهکار تراز افتتاحیه:</span>
                <span className="font-bold font-mono text-rose-600">
                  {formatCurrency(reconcileReport.openingBalanceSheet.totalDebit, settings.currency)}
                </span>
              </div>
              <div className="flex items-center justify-between py-1 border-b border-slate-200/60">
                <span className="text-slate-600">جمع کل بستانکار تراز افتتاحیه:</span>
                <span className="font-bold font-mono text-emerald-600">
                  {formatCurrency(reconcileReport.openingBalanceSheet.totalCredit, settings.currency)}
                </span>
              </div>
              <div className="flex items-center justify-between pt-1">
                <span className="text-slate-600">وضعیت تراز دفتر کل:</span>
                <span className={`font-bold px-2 py-0.5 rounded-md ${
                  reconcileReport.openingBalanceSheet.isBalanced
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-rose-100 text-rose-800'
                }`}>
                  {reconcileReport.openingBalanceSheet.isBalanced ? 'کاملاً تراز و منطبق ✓' : 'دارای اختلاف'}
                </span>
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setReconcileReport(null)}
                className="px-5 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer"
              >
                متوجه شدم
              </button>
            </div>
          </div>
        </ModalPortal>
      )}
    </div>
  );
};
