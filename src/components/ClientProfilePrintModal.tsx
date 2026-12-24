import React, { useState } from 'react';
import { Check, Client, CompanySettings, Invoice } from '../types';
import { formatCurrency } from '../lib/currencyUtils';
import { AlertTriangle, ExternalLink, MapPin, Printer, X } from 'lucide-react';
import { ModalPortal } from './common/ModalPortal';

interface ClientProfilePrintModalProps {
  mode: 'profile' | 'directory';
  clients: Client[];
  clientMetrics?: ReadonlyMap<string, { salesTotal: number; invoicesCount: number; checksCount: number }>;
  selectedClient?: Client;
  balances: ReadonlyMap<string, number>;
  canViewFinancials: boolean;
  settings: CompanySettings;
  invoices: Invoice[];
  checks: Check[];
  onClose: () => void;
}

type DirectoryTemplate = 'management' | 'delivery';

const formatDate = (value?: string) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString('fa-IR');
};

const getClientCoordinates = (client: Client) => ({
  lat: client.lat ?? client.latitude,
  lng: client.lng ?? client.longitude
});

const invoiceStatusLabels: Record<string, string> = {
  draft: 'پیش‌نویس',
  pending: 'در انتظار',
  paid: 'پرداخت‌شده',
  cancelled: 'لغو شده',
  overdue: 'سررسید گذشته'
};
const invoiceStatusLabel = (status: string) => invoiceStatusLabels[status] || status;

const checkStatusLabels: Record<string, string> = {
  pending: 'در جریان',
  cleared: 'پاس‌شده',
  endorsed: 'واگذارشده',
  bounced: 'برگشتی',
  cancelled: 'ابطال‌شده'
};
const checkStatusLabel = (status: string) => checkStatusLabels[status] || status;

export const ClientProfilePrintModal: React.FC<ClientProfilePrintModalProps> = ({
  mode,
  clients,
  clientMetrics,
  selectedClient,
  balances,
  canViewFinancials,
  settings,
  invoices,
  checks,
  onClose
}) => {
  const [template, setTemplate] = useState<DirectoryTemplate>(
    canViewFinancials ? 'management' : 'delivery'
  );
  const [printError, setPrintError] = useState<string | null>(null);
  const [directoryProfileClient, setDirectoryProfileClient] = useState<Client | null>(null);
  const [showIdentity, setShowIdentity] = useState(true);
  const [showContactLocation, setShowContactLocation] = useState(true);
  const [showCreditAndNotes, setShowCreditAndNotes] = useState(true);
  const [showBalance, setShowBalance] = useState(canViewFinancials);
  const [showInvoices, setShowInvoices] = useState(true);
  const [showChecks, setShowChecks] = useState(true);
  const [showFooterSignature, setShowFooterSignature] = useState(true);
  const [showDirectoryPhone, setShowDirectoryPhone] = useState(true);
  const [showDirectoryAddress, setShowDirectoryAddress] = useState(true);
  const [showDirectoryPostalCode, setShowDirectoryPostalCode] = useState(true);
  const [showDirectoryCoordinates, setShowDirectoryCoordinates] = useState(true);
  const [showDirectoryIdentity, setShowDirectoryIdentity] = useState(true);
  const [showDirectoryBalance, setShowDirectoryBalance] = useState(canViewFinancials);
  const [showDirectoryGroup, setShowDirectoryGroup] = useState(true);
  const [showDirectorySales, setShowDirectorySales] = useState(canViewFinancials);
  const [showDirectorySignature, setShowDirectorySignature] = useState(true);
  const [printLimit, setPrintLimit] = useState<'all' | '20' | '50' | '100'>('all');

  const activeTemplate = canViewFinancials ? template : 'delivery';
  const isDirectoryProfile = mode === 'directory' && directoryProfileClient !== null;
  const activeClient = mode === 'profile' ? selectedClient : directoryProfileClient || undefined;
  const isProfile = Boolean(activeClient);
  const directoryClients = printLimit === 'all' ? clients : clients.slice(0, Number(printLimit));
  const applyManagementPreset = () => {
    setTemplate('management');
    setShowDirectoryPhone(true);
    setShowDirectoryAddress(true);
    setShowDirectoryPostalCode(true);
    setShowDirectoryCoordinates(true);
    setShowDirectoryIdentity(true);
    setShowDirectoryBalance(canViewFinancials);
    setShowDirectoryGroup(true);
    setShowDirectorySales(canViewFinancials);
    setShowDirectorySignature(true);
  };
  const applyDeliveryPreset = () => {
    setTemplate('delivery');
    setShowDirectoryPhone(true);
    setShowDirectoryAddress(true);
    setShowDirectoryPostalCode(true);
    setShowDirectoryCoordinates(true);
    setShowDirectoryIdentity(false);
    setShowDirectoryBalance(false);
    setShowDirectoryGroup(true);
    setShowDirectorySales(false);
    setShowDirectorySignature(true);
  };
  const clientInvoices = isProfile
    ? invoices
      .filter(invoice => invoice.clientId === activeClient?.id || invoice.client_id === activeClient?.id)
      .slice()
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
      .slice(0, 5)
    : [];
  const clientChecks = isProfile
    ? checks
      .filter(check => check.clientId === activeClient?.id)
      .slice()
      .sort((a, b) => new Date(b.dueDate).getTime() - new Date(a.dueDate).getTime())
      .slice(0, 5)
    : [];

  const handlePrint = () => {
    const printable = document.getElementById('client-profile-printable');
    if (!printable) {
      setPrintError('محتوای آماده چاپ پیدا نشد.');
      console.error('[ClientProfilePrintModal] Printable client content was not found.');
      return;
    }

    const printPortal = document.createElement('div');
    printPortal.id = 'habino-client-profile-print-portal';
    printPortal.appendChild(printable.cloneNode(true));
    document.body.appendChild(printPortal);
    document.body.classList.add('habino-client-profile-print');

    let cleanupTimer: number | undefined;
    const cleanup = () => {
      if (cleanupTimer !== undefined) window.clearTimeout(cleanupTimer);
      printPortal.remove();
      document.body.classList.remove('habino-client-profile-print');
      window.removeEventListener('afterprint', cleanup);
    };

    window.addEventListener('afterprint', cleanup, { once: true });
    cleanupTimer = window.setTimeout(cleanup, 60_000);
    window.print();
  };

  const renderClientProfile = (client: Client) => {
    const coordinates = getClientCoordinates(client);
    const hasCoordinates = coordinates.lat !== undefined && coordinates.lng !== undefined;
    const balance = balances.get(client.id) ?? client.balance ?? 0;
    const balanceNature = balance > 0 ? 'بدهکار' : balance < 0 ? 'بستانکار' : 'تسویه';
    const creditLimit = client.creditLimit && client.creditLimit > 0
      ? formatCurrency(client.creditLimit, settings.currency)
      : 'نامحدود';
    const recentInvoices = clientInvoices;
    const recentChecks = clientChecks;
    const clientStatus = client.isActive === false || client.status === 'inactive' ? 'غیرفعال' : 'فعال';

    return (
      <>
        <table className="client-profile-print-table mb-4 w-full border-collapse text-xs">
          <thead>
            <tr>
              <Th>ردیف</Th>
              <Th>نام / مجموعه</Th>
              {showContactLocation && <Th>شماره تماس</Th>}
              {showContactLocation && <Th>نشانی</Th>}
              {showContactLocation && hasCoordinates && <Th>مختصات</Th>}
              {showIdentity && <Th>کد ملی / شناسه</Th>}
              {showContactLocation && <Th>کد پستی</Th>}
              {canViewFinancials && showBalance && <Th>مانده حساب</Th>}
            </tr>
          </thead>
          <tbody>
            <tr>
              <Td>۱</Td>
              <Td>
                <strong>{client.name}</strong>
                {client.companyName && <span className="block text-slate-500">{client.companyName}</span>}
                <span className="mt-1 flex flex-wrap gap-1">
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px]">
                    {client.type === 'corporate' ? 'حقوقی' : 'حقیقی'}
                  </span>
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px]">{clientStatus}</span>
                </span>
              </Td>
              {showContactLocation && <Td>{client.phone || '—'}</Td>}
              {showContactLocation && <Td className="max-w-[45mm] break-words">{client.address || '—'}</Td>}
              {showContactLocation && hasCoordinates && (
                <Td className="max-w-[35mm] break-words">
                  <span>{coordinates.lat}, {coordinates.lng}</span>
                  <a
                    href={`https://www.openstreetmap.org/?mlat=${coordinates.lat}&mlon=${coordinates.lng}#map=16/${coordinates.lat}/${coordinates.lng}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="print:hidden mt-1 flex max-w-full flex-wrap items-center gap-1 text-[10px] font-semibold text-blue-700 hover:text-blue-900"
                  >
                    <MapPin className="h-3.5 w-3.5" />
                    مسیریابی روی نقشه
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </Td>
              )}
              {showIdentity && <Td>{client.nationalCode || '—'}</Td>}
              {showContactLocation && <Td>{client.postalCode || '—'}</Td>}
              {canViewFinancials && showBalance && (
                <Td>
                  <span>{formatCurrency(Math.abs(balance), settings.currency)}</span>
                  <span className="mt-1 block text-[10px] text-slate-500">{balanceNature}</span>
                </Td>
              )}
            </tr>
          </tbody>
        </table>

        {(showIdentity || showCreditAndNotes) && (
          <table className="client-profile-print-table mb-4 w-full border-collapse text-xs">
            <tbody>
              {showIdentity && (
                <>
                  <tr><Th>کد اقتصادی</Th><Td>{client.economicCode || '—'}</Td></tr>
                  <tr><Th>تاریخ ثبت</Th><Td>{formatDate(client.createdAt ?? client.created_at)}</Td></tr>
                </>
              )}
              {showIdentity && showContactLocation && <tr><Th>ایمیل</Th><Td>{client.email || '—'}</Td></tr>}
              {showCreditAndNotes && (
                <>
                  {canViewFinancials && <tr><Th>سقف اعتبار</Th><Td>{creditLimit}</Td></tr>}
                  <tr>
                    <Th>وضعیت اعتبار</Th>
                    <Td>
                      {client.isBlockedForCredit ? (
                        <span className="inline-flex items-center gap-1 font-semibold text-rose-700">
                          <AlertTriangle className="h-3.5 w-3.5" />
                          مسدودیت صدور نسیه
                        </span>
                      ) : 'فعال'}
                    </Td>
                  </tr>
                  <tr>
                    <Td colSpan={2}>
                      <strong>یادداشت‌ها:</strong>
                      <span className="ms-2 whitespace-pre-wrap">{client.notes || 'یادداشتی ثبت نشده است.'}</span>
                    </Td>
                  </tr>
                </>
              )}
            </tbody>
          </table>
        )}

        {showInvoices && <section className="mt-6">
          <h3 className="mb-2 border-b border-slate-300 pb-2 text-sm font-bold">آخرین فاکتورها</h3>
          {recentInvoices.length ? (
            <table className="client-profile-print-table w-full border-collapse text-xs">
              <thead>
                <tr>
                  <Th>شماره</Th>
                  <Th>تاریخ</Th>
                  <Th>وضعیت</Th>
                  {canViewFinancials && <Th>مبلغ</Th>}
                </tr>
              </thead>
              <tbody>
                {recentInvoices.map(invoice => (
                  <tr key={invoice.id}>
                    <Td>{invoice.invoiceNumber}</Td>
                    <Td>{formatDate(invoice.date)}</Td>
                    <Td>{invoiceStatusLabel(invoice.status)}</Td>
                    {canViewFinancials && <Td>{formatCurrency(invoice.grandTotal, settings.currency)}</Td>}
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <p className="text-xs text-slate-500">فاکتوری ثبت نشده است.</p>}
        </section>}

        {showChecks && <section className="mt-6">
          <h3 className="mb-2 border-b border-slate-300 pb-2 text-sm font-bold">آخرین چک‌ها</h3>
          {recentChecks.length ? (
            <table className="client-profile-print-table w-full border-collapse text-xs">
              <thead>
                <tr>
                  <Th>شماره چک</Th>
                  <Th>بانک</Th>
                  <Th>سررسید</Th>
                  <Th>وضعیت</Th>
                  {canViewFinancials && <Th>مبلغ</Th>}
                </tr>
              </thead>
              <tbody>
                {recentChecks.map(check => (
                  <tr key={check.id}>
                    <Td>{check.checkNumber}</Td>
                    <Td>{check.bankName}</Td>
                    <Td>{formatDate(check.dueDate)}</Td>
                    <Td>{checkStatusLabel(check.status)}</Td>
                    {canViewFinancials && <Td>{formatCurrency(check.amount, settings.currency)}</Td>}
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <p className="text-xs text-slate-500">چکی ثبت نشده است.</p>}
        </section>}
      </>
    );
  };

  return (
    <ModalPortal
      portalId="habino-client-profile-print-portal"
      onClose={onClose}
      className="fixed inset-0 z-[90] flex items-center justify-center overflow-y-auto bg-slate-900/60 p-4 backdrop-blur-xs sm:p-6"
    >
      <div dir="rtl" className="my-auto w-full max-w-5xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="client-profile-print-actions flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              {isProfile ? 'پروفایل کامل طرف‌حساب' : 'چاپ دفترچه مخاطبین'}
            </h2>
            <p className="mt-1 text-xs text-slate-500">{isProfile ? activeClient?.name : `${clients.length} مخاطب`}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {isDirectoryProfile && (
              <button type="button" onClick={() => setDirectoryProfileClient(null)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100">
                بازگشت به لیست
              </button>
            )}
            <button type="button" onClick={handlePrint} className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-xs font-bold text-white hover:bg-blue-700">
              <Printer className="h-4 w-4" />
              چاپ / ذخیره PDF
            </button>
            <button type="button" onClick={onClose} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" aria-label="بستن">
              <X className="h-4 w-4" />
            </button>
          </div>
          {printError && <p role="alert" className="w-full text-xs text-rose-700">{printError}</p>}
          {isProfile ? (
            <div className="grid w-full grid-cols-2 gap-2 border-t border-slate-100 pt-3 sm:grid-cols-4">
              <PrintToggle label="کدهای هویتی" checked={showIdentity} onChange={setShowIdentity} />
              <PrintToggle label="تماس و نشانی" checked={showContactLocation} onChange={setShowContactLocation} />
              <PrintToggle label="مسدودی و یادداشت" checked={showCreditAndNotes} onChange={setShowCreditAndNotes} />
              <PrintToggle label="سوابق فاکتور" checked={showInvoices} onChange={setShowInvoices} />
              <PrintToggle label="سوابق چک" checked={showChecks} onChange={setShowChecks} />
              <PrintToggle
                label="مانده حساب"
                checked={canViewFinancials && showBalance}
                onChange={setShowBalance}
                disabled={!canViewFinancials}
              />
              <PrintToggle label="امضا و مهر" checked={showFooterSignature} onChange={setShowFooterSignature} />
            </div>
          ) : !isDirectoryProfile && (
            <div className="grid w-full gap-3 border-t border-slate-100 pt-3">
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                محدوده چاپ
                <select
                  value={printLimit}
                  onChange={event => {
                    if (event.target.value === 'all' || event.target.value === '20' || event.target.value === '50' || event.target.value === '100') {
                      setPrintLimit(event.target.value);
                    }
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                >
                  <option value="all">کل لیست فیلترشده</option>
                  <option value="20">۲۰ نفر اول</option>
                  <option value="50">۵۰ نفر اول</option>
                  <option value="100">۱۰۰ نفر اول</option>
                </select>
              </label>
              <div className="flex flex-wrap gap-2">
                {canViewFinancials && (
                  <button type="button" onClick={applyManagementPreset} className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-800">
                    مدیریتی کامل
                  </button>
                )}
                <button type="button" onClick={applyDeliveryPreset} className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800">
                  برگه ارسال/پیک (بدون ارقام مالی)
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <PrintToggle label="شماره تماس" checked={showDirectoryPhone} onChange={setShowDirectoryPhone} />
                <PrintToggle label="نشانی" checked={showDirectoryAddress} onChange={setShowDirectoryAddress} />
                <PrintToggle label="کد پستی" checked={showDirectoryPostalCode} onChange={setShowDirectoryPostalCode} />
                <PrintToggle label="مختصات" checked={showDirectoryCoordinates} onChange={setShowDirectoryCoordinates} />
                <PrintToggle label="کد ملی/شناسه" checked={showDirectoryIdentity} onChange={setShowDirectoryIdentity} />
                <PrintToggle label="گروه مخاطب" checked={showDirectoryGroup} onChange={setShowDirectoryGroup} />
                {canViewFinancials && (
                  <PrintToggle label="جمع فروش و تعداد فاکتور" checked={showDirectorySales} onChange={setShowDirectorySales} />
                )}
                {canViewFinancials && (
                  <PrintToggle label="مانده حساب" checked={showDirectoryBalance} onChange={setShowDirectoryBalance} />
                )}
                <PrintToggle label="امضا و مهر" checked={showDirectorySignature} onChange={setShowDirectorySignature} />
              </div>
            </div>
          )}
        </div>

        <div className="max-h-[75vh] overflow-auto p-4 sm:p-6">
          <article id="client-profile-printable" className="mx-auto max-w-[190mm] bg-white text-slate-900">
            <style>{`
              @media print {
                body.habino-client-profile-print > *:not(#habino-client-profile-print-portal) { display: none !important; }
                #habino-client-profile-print-portal { position: fixed !important; inset: 0 !important; z-index: 99999 !important; width: 100% !important; background: #fff !important; }
                #habino-client-profile-print-portal, #habino-client-profile-print-portal * { visibility: visible !important; }
                #habino-client-profile-print-portal #client-profile-printable { width: 100% !important; max-width: none !important; min-height: 0 !important; margin: 0 !important; padding: 0 !important; overflow: visible !important; }
                .client-profile-print-actions { display: none !important; }
                .client-profile-print-section { break-inside: avoid; }
                .client-profile-print-table thead { display: table-header-group; }
                .client-profile-print-table tr { break-inside: avoid; }
                @page { size: A4; margin: 12mm; }
              }
            `}</style>
            <header className="mb-5 flex items-center justify-between gap-4 border-b-2 border-slate-800 pb-4">
              <div className="flex items-center gap-3">
                {settings.logoUrl && <img src={settings.logoUrl} alt="" className="h-14 w-14 object-contain" />}
                <div>
                  <h1 className="text-lg font-bold">{settings.name || 'مجموعه اقتصادی'}</h1>
                  <p className="mt-1 text-xs text-slate-600">
                    {isProfile ? 'کارت شناسایی و اطلاعات طرف‌حساب' : activeTemplate === 'management' ? 'دفترچه مدیریتی مخاطبین' : 'دفترچه نشانی ارسال کالا'}
                  </p>
                </div>
              </div>
              <div className="text-left text-xs text-slate-600">
                <div>تاریخ چاپ: {new Date().toLocaleDateString('fa-IR')}</div>
                <div>تعداد مخاطبین: {isProfile ? 1 : directoryClients.length}</div>
              </div>
            </header>

            {isProfile && activeClient ? renderClientProfile(activeClient) : (
              <table className="client-profile-print-table w-full border-collapse text-xs">
                <thead>
                  <tr>
                    <Th>ردیف</Th>
                    <Th>نام / مجموعه</Th>
                    {showDirectoryPhone && <Th>شماره تماس</Th>}
                    {showDirectoryAddress && <Th>نشانی</Th>}
                    {showDirectoryCoordinates && <Th>مختصات</Th>}
                    {showDirectoryIdentity && <Th>کد ملی / شناسه</Th>}
                    {showDirectoryPostalCode && <Th>کد پستی</Th>}
                    {showDirectoryGroup && <Th>گروه</Th>}
                    {canViewFinancials && showDirectoryBalance && <Th>مانده حساب</Th>}
                    {canViewFinancials && showDirectorySales && <Th>تعداد فاکتور</Th>}
                    {canViewFinancials && showDirectorySales && <Th>جمع فروش</Th>}
                    <Th className="print:hidden">عملیات</Th>
                  </tr>
                </thead>
                <tbody>
                  {directoryClients.map((client, index) => {
                    const balance = canViewFinancials
                      ? balances.get(client.id) ?? client.balance ?? 0
                      : 0;
                    const coordinates = getClientCoordinates(client);
                    const metrics = clientMetrics?.get(client.id);
                    const group = typeof client.metadata?.group === 'string' ? client.metadata.group.trim() : '';
                    return (
                      <tr key={client.id}>
                        <Td>{index + 1}</Td>
                        <Td>
                          <strong>{client.name}</strong>
                          {client.companyName && <span className="block text-slate-500">{client.companyName}</span>}
                        </Td>
                        {showDirectoryPhone && <Td>{client.phone || '—'}</Td>}
                        {showDirectoryAddress && <Td>{client.address || '—'}</Td>}
                        {showDirectoryCoordinates && (
                          <Td>{coordinates.lat !== undefined && coordinates.lng !== undefined ? `${coordinates.lat}, ${coordinates.lng}` : '—'}</Td>
                        )}
                        {showDirectoryIdentity && <Td>{client.nationalCode || client.economicCode || '—'}</Td>}
                        {showDirectoryPostalCode && <Td>{client.postalCode || '—'}</Td>}
                        {showDirectoryGroup && <Td>{group || '—'}</Td>}
                        {canViewFinancials && showDirectoryBalance && (
                          <Td>{formatCurrency(balance, settings.currency)}</Td>
                        )}
                        {canViewFinancials && showDirectorySales && <Td>{metrics?.invoicesCount || 0}</Td>}
                        {canViewFinancials && showDirectorySales && (
                          <Td>{formatCurrency(metrics?.salesTotal || 0, settings.currency)}</Td>
                        )}
                        <Td className="print:hidden">
                          <button
                            type="button"
                            onClick={() => setDirectoryProfileClient(client)}
                            className="rounded-md border border-blue-200 bg-blue-50 px-2 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-100 print:hidden"
                          >
                            چاپ تکی
                          </button>
                        </Td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}

            {((isProfile && showFooterSignature) || (!isProfile && showDirectorySignature)) && (
              <footer className="client-profile-print-section mt-10 flex min-h-24 items-end justify-between gap-8 border-t border-slate-300 pt-4 text-xs">
                <div className="text-center">
                  <div>امضا و مهر مجموعه</div>
                  <div className="mt-2 flex items-center gap-3">
                    {settings.signatureUrl && <img src={settings.signatureUrl} alt="امضا" className="h-14 max-w-28 object-contain" />}
                    {settings.stampUrl && <img src={settings.stampUrl} alt="مهر" className="h-14 max-w-28 object-contain" />}
                  </div>
                </div>
                <div className="text-left text-slate-500">گزارش تولیدشده توسط هابینو</div>
              </footer>
            )}
          </article>
        </div>
      </div>
    </ModalPortal>
  );
};

const PrintToggle: React.FC<{
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}> = ({ label, checked, onChange, disabled = false }) => (
  <label className={`inline-flex items-center gap-2 text-xs ${disabled ? 'cursor-not-allowed text-slate-400' : 'cursor-pointer text-slate-700'}`}>
    <input
      type="checkbox"
      checked={checked}
      disabled={disabled}
      onChange={event => onChange(event.target.checked)}
      className="h-4 w-4 accent-blue-600 disabled:cursor-not-allowed"
    />
    {label}
  </label>
);

const Th: React.FC<React.PropsWithChildren<{ className?: string }>> = ({ children, className = '' }) => (
  <th className={`border border-slate-400 bg-slate-100 p-2 text-right font-bold ${className}`}>{children}</th>
);

const Td: React.FC<React.PropsWithChildren<{ className?: string; colSpan?: number }>> = ({ children, className = '', colSpan }) => (
  <td colSpan={colSpan} className={`border border-slate-300 p-2 align-top ${className}`}>{children}</td>
);
