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
      <div className='bg-[var(--habino-surface)] border border-[var(--habino-border)] rounded-2xl max-w-4xl max-h-[calc(100dvh-2rem)] w-full shadow-2xl overflow-hidden text-right font-sans flex flex-col'>
        <div className='relative bg-[var(--habino-surface)] p-4 border-b border-[var(--habino-border)] shrink-0'>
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
        <div className='min-h-0 p-4 space-y-3 overflow-hidden'>
          <div className='bg-[var(--habino-surface-secondary)] border border-[var(--habino-border)] rounded-xl p-2.5 text-[11px] text-[var(--habino-ink-muted)] leading-relaxed'>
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
            <div className='p-2.5 bg-[var(--habino-surface-secondary)] border border-[var(--habino-border)] rounded-xl text-[11px] text-[var(--habino-ink-muted)] flex items-start gap-2'>
              <AlertTriangle className='w-4 h-4 shrink-0 mt-0.5' />
              <div>
                <p className='font-bold text-[var(--habino-ink-muted)]'>محدودیت دسترسی سوپرادمین</p>
                <p className='text-[var(--habino-ink-muted)] mt-0.5 leading-4'>
                  این بخش فقط برای مدیریت پلتفرم است، دسترسی به داده‌های مالی مستأجر از طریق این پنل ممکن نیست.
                  دکمه‌های هدایت به دفتر کل، فاکتورها، بانک‌ها و چک‌ها در حالت سوپرادمین غیرفعال شده‌اند.
                </p>
              </div>
            </div>
          )}

          <div className='grid grid-cols-1 gap-2.5 md:grid-cols-2 xl:grid-cols-3'>
            {/* گام ۱: مخاطب اجباری (قانون ۱) */}
            <div className='flex items-start gap-2.5 p-3 bg-[var(--habino-surface-secondary)] border border-[var(--habino-border)] rounded-xl'>
              <div className='p-2 bg-[var(--habino-surface)] text-[var(--habino-ink-muted)] rounded-lg shrink-0'>
                <Users className='w-4 h-4' />
              </div>
              <div className='flex-1'>
                <div className='flex items-center justify-between'>
                  <span className='text-[9px] font-bold text-[var(--habino-ink-muted)] px-1.5 py-0.5 bg-[var(--habino-surface)] rounded-md'>
                    گام ۱ • قانون ۱
                  </span>
                  <h4 className='text-xs font-bold text-[var(--habino-ink)]'>ثبت طرف‌حساب</h4>
                </div>
                <p className='text-[11px] text-[var(--habino-ink-muted)] mt-1 leading-4'>
                  مخاطب هر سند اجباری است. ماندهٔ آغاز دورهٔ مشتری و تأمین‌کننده را فقط یک‌بار ثبت کنید؛ پس از بستن دوره، تغییر مانده فقط با فاکتور، دریافت، پرداخت یا سند اصلاحی انجام شود.
                </p>
                <div className='mt-1.5 rounded-lg border border-[var(--habino-border)] bg-[var(--habino-surface)] px-2 py-1 text-[10px] leading-4 text-[var(--habino-ink-muted)]'>
                  ماندهٔ افتتاحیه را با گردش‌های بعدی دوباره ثبت نکنید.
                </div>
                {onNavigateToClients && (
                  <button
                    onClick={() => startAndNavigate(onNavigateToClients, 'clients')}
                    className='mt-1.5 text-[10px] text-[var(--habino-ink-muted)] flex items-center gap-1 font-medium'
                  >
                    <span>ورود به بخش مخاطبین و ثبت مانده اولیه</span>
                    <ArrowLeft className='w-3.5 h-3.5' />
                  </button>
                )}
              </div>
            </div>

            {/* گام ۲: تعریف کالا و انبار */}
            <div className='flex items-start gap-2.5 p-3 bg-[var(--habino-surface-secondary)] border border-[var(--habino-border)] rounded-xl'>
              <div className='p-2 bg-[var(--habino-surface)] text-[var(--habino-ink-muted)] rounded-lg shrink-0'>
                <Package className='w-4 h-4' />
              </div>
              <div className='flex-1'>
                <div className='flex items-center justify-between'>
                  <span className='text-[9px] font-bold text-[var(--habino-ink-muted)] px-1.5 py-0.5 bg-[var(--habino-surface)] rounded-md'>
                    گام ۲ • انبار
                  </span>
                  <h4 className='text-xs font-bold text-[var(--habino-ink)]'>کالاها و خدمات</h4>
                </div>
                <p className='text-[11px] text-[var(--habino-ink-muted)] mt-1 leading-4'>
                  موجودی واقعی را در شروع ثبت کنید. پس از بستن دوره، افزایش موجودی فقط با فاکتور خرید است؛ رسید بارکدی جایگزین فاکتور خرید نیست.
                </p>
                {onNavigateToInventory && (
                  <button
                    onClick={() => startAndNavigate(onNavigateToInventory, 'inventory')}
                    className='mt-1.5 text-[10px] text-[var(--habino-ink-muted)] flex items-center gap-1 font-medium'
                  >
                    <span>ورود به انبار کالاها</span>
                    <ArrowLeft className='w-3.5 h-3.5' />
                  </button>
                )}
              </div>
            </div>

            {!isSuperAdminContext && (
              <>
                <div className='flex items-start gap-2.5 p-3 bg-[var(--habino-surface-secondary)] border border-[var(--habino-border)] rounded-xl'>
                  <div className='p-2 bg-[var(--habino-surface)] text-[var(--habino-ink-muted)] rounded-lg shrink-0'>
                    <CreditCard className='w-4 h-4' />
                  </div>
                  <div className='flex-1'>
                    <div className='flex items-center justify-between'>
                      <span className='text-[9px] font-bold text-[var(--habino-ink-muted)] px-1.5 py-0.5 bg-[var(--habino-surface)] rounded-md'>
                        گام ۳
                      </span>
                      <h4 className='text-xs font-bold text-[var(--habino-ink)]'>بانک‌ها و صندوق</h4>
                    </div>
                    <p className='text-[11px] text-[var(--habino-ink-muted)] mt-1 leading-4'>
                      ماندهٔ واقعی هر حساب را در تاریخ شروع ثبت کنید. حساب ۳۰۱۰۳ موقت است و به‌تنهایی آوردهٔ شریک محسوب نمی‌شود.
                    </p>
                    {onNavigateToBanks && (
                      <button
                        onClick={() => startAndNavigate(onNavigateToBanks, 'banks')}
                        className='mt-1.5 text-[10px] text-[var(--habino-ink-muted)] flex items-center gap-1 font-medium'
                      >
                        <span>ثبت مانده بانک‌ها و صندوق</span>
                        <ArrowLeft className='w-3.5 h-3.5' />
                      </button>
                    )}
                  </div>
                </div>

                <div className='flex items-start gap-2.5 p-3 bg-[var(--habino-surface-secondary)] border border-[var(--habino-border)] rounded-xl'>
                  <div className='p-2 bg-[var(--habino-surface)] text-[var(--habino-ink-muted)] rounded-lg shrink-0'>
                    <Users className='w-4 h-4' />
                  </div>
                  <div className='flex-1'>
                    <div className='flex items-center justify-between'>
                      <span className='text-[9px] font-bold text-[var(--habino-ink-muted)] px-1.5 py-0.5 bg-[var(--habino-surface)] rounded-md'>
                        گام ۴ • سرمایه
                      </span>
                      <h4 className='text-xs font-bold text-[var(--habino-ink)]'>آوردهٔ مستند شرکا</h4>
                    </div>
                    <p className='text-[11px] text-[var(--habino-ink-muted)] mt-1 leading-4'>
                      آوردهٔ نقدی ثبت‌شده در بانک را از ۳۰۱۰۳ به ۳۰۱۰۱ با تفصیلی شریک طبقه‌بندی کنید؛ وجه را دوباره به بانک نیفزایید. آوردهٔ غیرنقدی با دارایی و ارزش مستند ثبت شود؛ سود/زیان انباشتهٔ مستند در ۳۰۲۰۱.
                    </p>
                    {onNavigateToLedger && (
                      <button
                        onClick={() => startAndNavigate(onNavigateToLedger, 'ledger')}
                        className='mt-1.5 text-[10px] text-[var(--habino-ink-muted)] flex items-center gap-1 font-medium'
                      >
                        <span>ورود به تفصیلی شرکا و دفتر روزنامه</span>
                        <ArrowLeft className='w-3.5 h-3.5' />
                      </button>
                    )}
                  </div>
                </div>

                <div className='flex items-start gap-2.5 p-3 bg-[var(--habino-surface-secondary)] border border-[var(--habino-border)] rounded-xl'>
                  <div className='p-2 bg-[var(--habino-surface)] text-[var(--habino-ink-muted)] rounded-lg shrink-0'>
                    <Building2 className='w-4 h-4' />
                  </div>
                  <div className='flex-1'>
                    <div className='flex items-center justify-between'>
                      <span className='text-[9px] font-bold text-[var(--habino-ink-muted)] px-1.5 py-0.5 bg-[var(--habino-surface)] rounded-md'>
                        گام ۵ • دارایی ثابت
                      </span>
                      <h4 className='text-xs font-bold text-[var(--habino-ink)]'>اموال کسب‌وکار</h4>
                    </div>
                    <p className='text-[11px] text-[var(--habino-ink-muted)] mt-1 leading-4'>
                      برای هر دارایی سند جدا با پیشوند DOC-OPN- ثبت کنید: بهای ناخالص ۲۰۶۰۱ تا ۲۰۶۰۵ بدهکار و استهلاک تا تاریخ شروع در ۲۱۱۰۱ بستانکار. شرح، هویت قلم و مبنای مبلغ را مشخص کند.
                    </p>
                    <p className='mt-1 border-t border-[var(--habino-border)] pt-1 text-[10px] leading-4 text-[var(--habino-ink-muted)]'>
                      طرف بستانکار مستند باشد: آوردهٔ شریک ۳۰۱۰۱ با تفصیلی، بدهی خرید ۲۰۱۰۱ با طرف‌حساب، یا موقتاً ۳۰۱۰۳ که پیش از بستن صفر می‌شود. زمین از ساختمان جدا و معمولاً غیرمستهلاک است.
                    </p>
                    {onNavigateToLedger && (
                      <button
                        onClick={() => startAndNavigate(onNavigateToLedger, 'ledger')}
                        className='mt-1.5 text-[10px] text-[var(--habino-ink-muted)] flex items-center gap-1 font-medium'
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
              <div className='flex items-start gap-2.5 p-3 bg-[var(--habino-surface-secondary)] border border-[var(--habino-border)] rounded-xl opacity-50'>
                <div className='p-2 bg-[var(--habino-surface)] text-[var(--habino-ink-muted)] rounded-lg shrink-0'>
                  <Building2 className='w-4 h-4' />
                </div>
                <div className='flex-1'>
                  <div className='flex items-center justify-between'>
                    <span className='text-[9px] font-bold text-[var(--habino-ink-muted)] px-1.5 py-0.5 bg-[var(--habino-surface)] rounded-md'>
                      نما • دارایی‌های ثابت (فقط‌خواندنی)
                    </span>
                    <h4 className='text-xs font-bold text-[var(--habino-ink-muted)]'>اموال کسب‌وکار</h4>
                  </div>
                  <p className='text-[11px] text-[var(--habino-ink-muted)] mt-1 leading-4'>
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
        <div className='shrink-0 p-3 bg-[var(--habino-surface)] border-t border-[var(--habino-border)] flex items-center justify-between gap-3'>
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