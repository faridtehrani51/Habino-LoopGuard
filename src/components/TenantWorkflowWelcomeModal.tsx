import React, { useState } from 'react';
import { useAccounting } from '../lib/store';
import {
  Sparkles,
  Users,
  Package,
  CheckCircle2,
  CreditCard,
  Building2,
  ArrowLeft,
  X,
  ShieldCheck,
  BookOpen,
  AlertTriangle
} from 'lucide-react';

interface TenantWorkflowWelcomeModalProps {
  isOpen: boolean;
  onClose: () => void;
  onNavigateToClients?: () => void;
  onNavigateToInventory?: () => void;
  onNavigateToBanks?: () => void;
  onNavigateToInvoices?: () => void;
  onNavigateToLedger?: () => void;
  openingPeriodStatus?: 'in_progress' | 'completed';
  onStartOpeningPeriod: () => Promise<void>;
  onFinishOpeningPeriod: () => Promise<void>;
  tenantName?: string;
  isPostReset?: boolean;
  isSuperAdminContext?: boolean;
}

export const TenantWorkflowWelcomeModal: React.FC<TenantWorkflowWelcomeModalProps> = ({
  isOpen,
  onClose,
  onNavigateToClients,
  onNavigateToInventory,
  onNavigateToBanks,
  onNavigateToInvoices,
  onNavigateToLedger,
  openingPeriodStatus,
  onStartOpeningPeriod,
  onFinishOpeningPeriod,
  tenantName = 'فضای کاری هابینو',
  isPostReset = false,
  isSuperAdminContext = false
}) => {
  const [isSaving, setIsSaving] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const { canAccessModule } = useAccounting();

  if (!isOpen) return null;

  const runOpeningAction = async (
    action: () => Promise<void>,
    navigate?: () => void,
    closeAfterSuccess = false
  ) => {
    setIsSaving(true);
    setActionError(null);
    try {
      await action();
      if (navigate) {
        navigate();
        onClose();
      } else if (closeAfterSuccess) {
        onClose();
      }
    } catch (error) {
      setActionError(error instanceof Error ? error.message : String(error));
    } finally {
      setIsSaving(false);
    }
  };

  const startAndNavigate = (navigate?: () => void, moduleId?: string) => {
    if (navigate) {
      if (moduleId) {
        const access = canAccessModule(moduleId);
        if (!access.allowed) {
          setActionError('دسترسی به بخش «' + moduleId + '» مسدود است. ' + (access.reasonFa || ''));
          return;
        }
      }
      navigate();
      onClose();
      if (openingPeriodStatus !== 'in_progress' && openingPeriodStatus !== 'completed') {
        void onStartOpeningPeriod();
      }
      return;
    }
    const action = openingPeriodStatus === 'in_progress' || openingPeriodStatus === 'completed'
      ? async () => {}
      : onStartOpeningPeriod;
    void runOpeningAction(action, navigate);
  };

  return (
    <div
      role='dialog'
      aria-modal='true'
      aria-label='راهنمای گردش عملیات مالی'
      className='fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-md animate-in fade-in duration-200'
    >
      <div className='bg-[var(--habino-surface)] border border-[var(--habino-border)] rounded-2xl max-w-2xl w-full shadow-2xl overflow-hidden text-right font-sans'>
        <div className='relative bg-[var(--habino-surface)] p-6 border-b border-[var(--habino-border)]'>
          <div className='flex items-center justify-between'>
            {(!isPostReset || openingPeriodStatus !== undefined) && (
              <button
                type='button'
                onClick={onClose}
                className='p-1.5 text-[var(--habino-ink-muted)] hover:text-[var(--habino-ink)] rounded-lg hover:bg-[var(--habino-accent-soft)] transition cursor-pointer'
                aria-label='بستن'
                title='بستن'
              >
                <X className='w-5 h-5' />
              </button>
            )}
            <div className='flex items-center gap-3'>
              <div>
                <h3 className='text-lg font-bold text-[var(--habino-ink)] flex items-center gap-2 justify-end'>
                  <span>{isPostReset ? 'آماده‌سازی نقطه صفر کارخانه' : 'خوش‌آمدید به هابینو حسابداری'}</span>
                  <Sparkles className='w-5 h-5 text-[var(--habino-accent)] animate-pulse' />
                </h3>
                <p className='text-xs text-[var(--habino-ink-muted)] mt-0.5'>
                  {tenantName} • راهنمای گردش عملیات مالی و قوانین ۹‌گانه
                </p>
              </div>
              <div className='p-3 bg-[var(--habino-surface-secondary)] border border-[var(--habino-border)] rounded-xl text-[var(--habino-accent)]'>
                <BookOpen className='w-6 h-6' />
              </div>
            </div>
          </div>
        </div>

        {/* محتوای گام‌های ۳ گانه گردش کار هابینو */}
        <div className='p-6 space-y-4 max-h-[70vh] overflow-y-auto'>
          <div className='bg-[var(--habino-surface-secondary)] border border-[var(--habino-border)] rounded-xl p-3.5 text-xs text-[var(--habino-ink-muted)] leading-relaxed'>
            {isPostReset ? (
              <p>
                ریست کارخانه انجام شد. بسته به روش انتخاب‌شده، اطلاعات پایهٔ اشخاص یا کالاها ممکن است حفظ شده باشد؛ مانده‌ها و موجودی باقی‌مانده را بررسی کنید و سپس عملیات اول دوره را ببندید:
              </p>
            ) : (
              <p>
                ابتدا مانده‌های ابتدای کار را ثبت و تطبیق کنید. پس از پایان عملیات اول دوره، افزایش موجودی و تغییر مانده‌ها باید از مسیر اسناد مالی انجام شود:
              </p>
            )}
          </div>

          {isSuperAdminContext && (
            <div className='p-3 bg-[var(--habino-surface-secondary)] border border-[var(--habino-border)] rounded-xl text-xs text-[var(--habino-ink-muted)] flex items-start gap-2'>
              <AlertTriangle className='w-4 h-4 shrink-0 mt-0.5' />
              <div>
                <p className='font-bold text-[var(--habino-ink-muted)]'>محدودیت دسترسی سوپرادمین</p>
                <p className='text-[var(--habino-ink-muted)] mt-0.5'>
                  این بخش فقط برای مدیریت پلتفرم است، دسترسی به داده‌های مالی مستأجر از طریق این پنل ممکن نیست.
                  دکمه‌های هدایت به دفتر کل، فاکتورها، بانک‌ها و چک‌ها در حالت سوپرادمین غیرفعال شده‌اند.
                </p>
              </div>
            </div>
          )}

          <div className='space-y-3'>
            {/* گام ۱: مخاطب اجباری (قانون ۱) */}
            <div className='flex items-start gap-3.5 p-3.5 bg-[var(--habino-surface-secondary)] hover:bg-[var(--habino-surface-secondary)] border border-[var(--habino-border)] rounded-xl transition'>
              <div className='p-2.5 bg-[var(--habino-surface-secondary)] text-[var(--habino-ink-muted)] rounded-lg shrink-0 mt-0.5'>
                <Users className='w-5 h-5' />
              </div>
              <div className='flex-1'>
                <div className='flex items-center justify-between'>
                  <span className='text-[11px] font-bold text-[var(--habino-ink-muted)] px-2 py-0.5 bg-[var(--habino-surface-secondary)] rounded-md'>
                    گام اول • قانون ۱ هابینو
                  </span>
                  <h4 className='text-sm font-bold text-[var(--habino-ink)]'>ثبت طرف‌حساب و مخاطب</h4>
                </div>
                <p className='text-xs text-[var(--habino-ink-muted)] mt-1.5 leading-relaxed'>
                  طرف‌حساب‌های مشتری و تأمین‌کننده را همراه با مانده بدهکار یا بستانکار ابتدای دوره ثبت کنید. پس از پایان این عملیات، مانده جدید اشخاص فقط از طریق فاکتور، دریافت، پرداخت یا سند اصلاحی تغییر می‌کند.
                </p>
                <div className='mt-2.5 p-2.5 bg-[var(--habino-surface-secondary)] border border-[var(--habino-border)] rounded-xl text-[var(--habino-ink-muted)] text-xs leading-relaxed'>
                  <span className='font-bold text-[var(--habino-ink-muted)]'>مانده افتتاحیه:</span> مانده قبلی هر شخص را فقط در همین مرحله وارد کنید؛ گردش‌های بعدی نباید دوباره به‌عنوان افتتاحیه ثبت شوند.
                </div>
                {onNavigateToClients && (
                  <button
                    onClick={() => startAndNavigate(onNavigateToClients, 'clients')}
                    className='mt-2.5 text-xs text-[var(--habino-ink-muted)] hover:text-[var(--habino-ink-muted)] flex items-center gap-1 font-medium transition'
                  >
                    <span>ورود به بخش مخاطبین و ثبت مانده اولیه</span>
                    <ArrowLeft className='w-3.5 h-3.5' />
                  </button>
                )}
              </div>
            </div>

            {/* گام ۲: تعریف کالا و انبار */}
            <div className='flex items-start gap-3.5 p-3.5 bg-[var(--habino-surface-secondary)] hover:bg-[var(--habino-surface-secondary)] border border-[var(--habino-border)] rounded-xl transition'>
              <div className='p-2.5 bg-[var(--habino-surface-secondary)] text-[var(--habino-ink-muted)] rounded-lg shrink-0 mt-0.5'>
                <Package className='w-5 h-5' />
              </div>
              <div className='flex-1'>
                <div className='flex items-center justify-between'>
                  <span className='text-[11px] font-bold text-[var(--habino-ink-muted)] px-2 py-0.5 bg-[var(--habino-surface-secondary)] rounded-md'>
                    گام دوم • انبار پایه
                  </span>
                  <h4 className='text-sm font-bold text-[var(--habino-ink)]'>تعریف کالاها و خدمات</h4>
                </div>
                <p className='text-xs text-[var(--habino-ink-muted)] mt-1 leading-relaxed'>
                  کالاها و خدمات را تعریف کنید و موجودی واقعی اول دوره را همین حالا ثبت کنید. پس از بستن دوره اول، افزایش موجودی فقط با ثبت فاکتور خرید انجام می‌شود؛ رسید بارکدی جایگزین فاکتور خرید نیست.
                </p>
                {onNavigateToInventory && (
                  <button
                    onClick={() => startAndNavigate(onNavigateToInventory, 'inventory')}
                    className='mt-2 text-xs text-[var(--habino-ink-muted)] hover:text-[var(--habino-ink-muted)] flex items-center gap-1 font-medium transition'
                  >
                    <span>ورود به انبار کالاها</span>
                    <ArrowLeft className='w-3.5 h-3.5' />
                  </button>
                )}
              </div>
            </div>

            {!isSuperAdminContext && (
              <>
                <div className='flex items-start gap-3.5 p-3.5 bg-[var(--habino-surface-secondary)] hover:bg-[var(--habino-surface-secondary)] border border-[var(--habino-border)] rounded-xl transition'>
                  <div className='p-2.5 bg-[var(--habino-surface-secondary)] text-[var(--habino-ink-muted)] rounded-lg shrink-0 mt-0.5'>
                    <CreditCard className='w-5 h-5' />
                  </div>
                  <div className='flex-1'>
                    <div className='flex items-center justify-between'>
                      <span className='text-[11px] font-bold text-[var(--habino-ink-muted)] px-2 py-0.5 bg-[var(--habino-surface-secondary)] rounded-md'>
                        مانده نقد و بانک
                      </span>
                      <h4 className='text-sm font-bold text-[var(--habino-ink)]'>ثبت حساب‌های بانکی و صندوق</h4>
                    </div>
                    <p className='text-xs text-[var(--habino-ink-muted)] mt-1 leading-relaxed'>
                      موجودی واقعی هر حساب را در تاریخ شروع ثبت کنید. حساب ۳۰۱۰۳ فقط حساب موقت تراز افتتاحیه است و به‌تنهایی آورده واقعی شریک نیست.
                    </p>
                    {onNavigateToBanks && (
                      <button
                        onClick={() => startAndNavigate(onNavigateToBanks, 'banks')}
                        className='mt-2 text-xs text-[var(--habino-ink-muted)] hover:text-[var(--habino-ink-muted)] flex items-center gap-1 font-medium transition'
                      >
                        <span>ثبت مانده بانک‌ها و صندوق</span>
                        <ArrowLeft className='w-3.5 h-3.5' />
                      </button>
                    )}
                  </div>
                </div>

                <div className='flex items-start gap-3.5 p-3.5 bg-[var(--habino-surface-secondary)] border border-[var(--habino-border)] rounded-xl'>
                  <div className='p-2.5 bg-[var(--habino-surface-secondary)] text-[var(--habino-ink-muted)] rounded-lg shrink-0 mt-0.5'>
                    <Users className='w-5 h-5' />
                  </div>
                  <div className='flex-1'>
                    <div className='flex items-center justify-between'>
                      <span className='text-[11px] font-bold text-[var(--habino-ink-muted)] px-2 py-0.5 bg-[var(--habino-surface-secondary)] rounded-md'>
                        گام چهارم • حقوق صاحبان سرمایه
                      </span>
                      <h4 className='text-sm font-bold text-[var(--habino-ink)]'>ثبت آورده مستند شرکا</h4>
                    </div>
                    <p className='text-xs text-[var(--habino-ink-muted)] mt-1.5 leading-relaxed'>
                      شریک را در تفصیلی‌های شناور تعریف کنید. آورده نقدی‌ای که قبلاً در صندوق یا بانک ثبت شده، با سند افتتاحیه از ۳۰۱۰۳ به ۳۰۱۰۱ و با تفصیلی همان شریک طبقه‌بندی شود؛ وجه را دوباره به صندوق یا بانک اضافه نکنید. آورده غیرنقدی باید در همان سند با دارایی تحویلی و ارزش مستند آن ثبت شود. سود یا زیان انباشته فقط با مدرک و در حساب ۳۰۲۰۱ ثبت می‌شود.
                    </p>
                    {onNavigateToLedger && (
                      <button
                        onClick={() => startAndNavigate(onNavigateToLedger, 'ledger')}
                        className='mt-2 text-xs text-[var(--habino-ink-muted)] hover:text-[var(--habino-ink-muted)] flex items-center gap-1 font-medium transition'
                      >
                        <span>ورود به تفصیلی شرکا و دفتر روزنامه</span>
                        <ArrowLeft className='w-3.5 h-3.5' />
                      </button>
                    )}
                  </div>
                </div>

                <div className='flex items-start gap-3.5 p-3.5 bg-[var(--habino-surface-secondary)] border border-[var(--habino-border)] rounded-xl'>
                  <div className='p-2.5 bg-[var(--habino-surface-secondary)] text-[var(--habino-ink-muted)] rounded-lg shrink-0 mt-0.5'>
                    <Building2 className='w-5 h-5' />
                  </div>
                  <div className='flex-1'>
                    <div className='flex items-center justify-between'>
                      <span className='text-[11px] font-bold text-[var(--habino-ink-muted)] px-2 py-0.5 bg-[var(--habino-surface-secondary)] rounded-md'>
                        گام پنجم • دارایی‌های ثابت
                      </span>
                      <h4 className='text-sm font-bold text-[var(--habino-ink)]'>ثبت اموال منقول و غیرمنقول</h4>
                    </div>
                    <p className='text-xs text-[var(--habino-ink-muted)] mt-1.5 leading-relaxed'>
                      برای هر قلم تحت کنترل کسب‌وکار یک سند جدا با شماره DOC-OPN- ثبت کنید: بهای ناخالص در حساب مناسب ۲۰۶۰۱ تا ۲۰۶۰۵ بدهکار و استهلاک انباشته تا تاریخ شروع در ۲۱۱۰۱ بستانکار شود. شرح باید هویت قلم و مبنای مبلغ را مشخص کند؛ زمین و ساختمان جدا هستند و زمین معمولاً مستهلک نمی‌شود. طرف بستانکار با مدرک تعیین شود؛ دارایی آورده‌شده توسط شریک به ۳۰۱۰۱ با تفصیلی شریک، بدهی خرید به ۲۰۱۰۱ با طرف‌حساب، و مانده موقت فقط به ۳۰۱۰۳ ثبت می‌شود. حساب ۳۰۱۰۳ باید پیش از بستن تعیین تکلیف و صفر شود.
                    </p>
                    {onNavigateToLedger && (
                      <button
                        onClick={() => startAndNavigate(onNavigateToLedger, 'ledger')}
                        className='mt-2 text-xs text-[var(--habino-ink-muted)] hover:text-[var(--habino-ink-muted)] flex items-center gap-1 font-medium transition'
                      >
                        <span>ثبت سند افتتاحیه دارایی ثابت</span>
                        <ArrowLeft className='w-3.5 h-3.5' />
                      </button>
                    )}
                  </div>
                </div>
              </>
            )}

            {isSuperAdminContext && (
              <div className='flex items-start gap-3.5 p-3.5 bg-[var(--habino-surface-secondary)] border border-[var(--habino-border)] rounded-xl opacity-50'>
                <div className='p-2.5 bg-[var(--habino-surface-secondary)] text-[var(--habino-ink-muted)] rounded-lg shrink-0 mt-0.5'>
                  <Building2 className='w-5 h-5' />
                </div>
                <div className='flex-1'>
                  <div className='flex items-center justify-between'>
                    <span className='text-[11px] font-bold text-[var(--habino-ink-muted)] px-2 py-0.5 bg-[var(--habino-surface-secondary)] rounded-md'>
                      نما • دارایی‌های ثابت (فقط‌خواندنی)
                    </span>
                    <h4 className='text-sm font-bold text-[var(--habino-ink-muted)]'>ثبت اموال منقول و غیرمنقول</h4>
                  </div>
                  <p className='text-xs text-[var(--habino-ink-muted)] mt-1.5 leading-relaxed'>
                    این بخش در حالت سوپeradمین فقط برای مطالعه راهنما قابل مشاهده است. ثبت سند افتتاحیه دارایی ثابت و مدیریت تفصیلی شرکا از طریق داشبورد مستأجر انجام می‌شود.
                  </p>
                </div>
              </div>
            )}

          </div>

          {actionError && (
            <div role='alert' className='p-3 bg-rose-500/10 border border-rose-500/30 rounded-xl text-xs text-[var(--habino-ink)]'>
              {actionError}
            </div>
          )}

          {/* نوار تضمین توازن */}
          <div className='flex items-center justify-between p-3 bg-[var(--habino-surface)] border border-[var(--habino-border)] rounded-xl text-[var(--habino-ink-muted)] text-xs'>
            <span className='text-[var(--habino-ink-muted)] text-[11px]'>موتور تراز دوبل فعال</span>
            <div className='flex items-center gap-1.5 font-medium'>
              <ShieldCheck className='w-4 h-4 text-[var(--habino-ink-muted)]' />
              <span>پایگاه داده ابری و صف آفلاین در وضعیت همگام قرار دارند</span>
            </div>
          </div>
        </div>

        {/* دکمه‌های اقدام نهایی */}
        <div className='p-4 bg-[var(--habino-surface)] border-t border-[var(--habino-border)] flex items-center justify-between gap-3'>
          <button
            onClick={() => {
              onClose();
            }}
            disabled={openingPeriodStatus === undefined || isSaving}
            className='text-xs text-[var(--habino-ink-muted)] hover:text-[var(--habino-ink-muted)] transition'
          >
            {openingPeriodStatus === 'completed' ? 'بستن راهنما' : 'ادامه بعداً'}
          </button>
          <div className='flex items-center gap-2'>
            {openingPeriodStatus === undefined && (
              <button
                onClick={() => startAndNavigate()}
                disabled={isSaving}
                className='px-4 py-2 bg-[var(--habino-accent)] hover:bg-[var(--habino-accent-hover)] disabled:opacity-50 text-[var(--habino-accent-contrast)] rounded-xl text-xs font-bold transition flex items-center gap-1.5 shadow-lg'
              >
                <span>{isSaving ? 'در حال شروع...' : 'شروع عملیات اول دوره'}</span>
                <ArrowLeft className='w-4 h-4' />
              </button>
            )}
            {openingPeriodStatus === 'in_progress' && (
              <button
                onClick={() => void runOpeningAction(onFinishOpeningPeriod, undefined, true)}
                disabled={isSaving}
                className='px-4 py-2 bg-[var(--habino-accent)] hover:bg-[var(--habino-accent-hover)] disabled:opacity-50 text-[var(--habino-accent-contrast)] rounded-xl text-xs font-bold transition flex items-center gap-1.5'
              >
                <span>{isSaving ? 'در حال تطبیق و ثبت...' : 'پایان عملیات اول دوره'}</span>
                <CheckCircle2 className='w-4 h-4' />
              </button>
            )}
            {openingPeriodStatus === 'completed' && (
              <button
                onClick={onClose}
                className='px-4 py-2 bg-[var(--habino-surface-secondary)] hover:bg-[var(--habino-surface-secondary)] text-[var(--habino-ink-muted)] rounded-xl text-xs font-medium transition'
              >
                ورود به داشبورد
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default TenantWorkflowWelcomeModal;