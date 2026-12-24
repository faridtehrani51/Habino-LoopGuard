import { getSupabaseClient, getSupabaseConfig } from './supabase';

export type SystemAuditOutcome = 'succeeded' | 'failed' | 'started' | 'observed';

export interface SystemAuditEventInput {
  action: string;
  logScope?: AuditLogScope;
  tenantId?: string | null;
  resourceType?: string | null;
  resourceId?: string | null;
  correlationId?: string | null;
  outcome?: SystemAuditOutcome;
  reasonCode?: string | null;
}

export interface SystemAuditEvent {
  id: string;
  tenantId: string | null;
  actorId: string | null;
  actorName?: string | null;
  actorEmail?: string | null;
  actorRole: string;
  action: string;
  resourceType: string | null;
  resourceId: string | null;
  correlationId: string | null;
  ip?: string | null;
  userAgent?: string | null;
  requestId?: string | null;
  ticketId?: string | null;
  changes?: Record<string, { before: unknown; after: unknown }> | null;
  summaryFa?: string | null;
  outcome: SystemAuditOutcome;
  reasonCode: string | null;
  eventSource: 'application' | 'database';
  createdAt: string;
  logScope?: AuditLogScope;
}

export type AuditCategoryFilter = 'all' | 'security' | 'financial' | 'settings_users' | 'platform_sync' | 'technical';
export type AuditView = 'security' | 'technical';
export type AuditLogScope = 'tenant_security' | 'habino_technical';

const HABINO_TECHNICAL_ACTIONS = new Set([
  'SUPABASE_PULL_REQUESTED',
  'SUPABASE_PULL_COMPLETED',
  'SUPABASE_PULL_FAILED',
  'SUPABASE_PUSH_REQUESTED',
  'SUPABASE_PUSH_COMPLETED',
  'SUPABASE_PUSH_FAILED',
  'OUTBOX_SYNC_FAILURE',
  'CLIENT_RUNTIME_ERROR',
  'CROSS_MODULE_DRIFT_DETECTED'
]);

export interface PaginatedAuditEventsParams {
  tenantId: string;
  page?: number;
  pageSize?: number;
  category?: AuditCategoryFilter;
  logScope?: AuditLogScope;
  view?: AuditView;
  outcome?: string;
  days?: string;
  search?: string;
}

export interface PaginatedAuditEventsResult {
  events: SystemAuditEvent[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

const AUDIT_ACTION_LABELS_FA: Record<string, string> = {
  APP_LOGIN: 'ورود موفق به سامانه',
  USER_LOGIN: 'ورود موفق کاربر',
  APP_LOGOUT: 'خروج از سامانه',
  USER_LOGOUT: 'خروج کاربر',
  EMERGENCY_DESKTOP_LOCKED: 'قفل اضطراری میز',
  EMERGENCY_DESKTOP_UNLOCKED: 'بازگشایی میز پس از قفل اضطراری',
  LOGIN_FAILED: 'تلاش ناموفق برای ورود',
  PASSWORD_CHANGED: 'تغییر رمز عبور حساب',
  QUICK_ROLE_SWITCH: 'تغییر سریع نقش آزمایشی',
  TENANT_SWITCHED: 'تغییر فضای کاری مستأجر',
  TENANT_SWITCH: 'تغییر فضای کاری مستأجر',
  SETTINGS_UPDATED: 'به‌روزرسانی تنظیمات و مشخصات کسب‌وکار',
  SUPPORT_ACCESS_GRANTED: 'فعال‌سازی مجوز دسترسی موقت پشتیبانی',
  SUPPORT_ACCESS_REVOKED: 'لغو مجوز دسترسی پشتیبانی',
  USER_CREATED: 'دعوت و ثبت کاربر جدید در سازمان',
  USER_UPDATED: 'تغییر وضعیت یا نقش کاربر سازمان',
  USER_PERMISSIONS_UPDATED: 'تغییر مجوزهای دسترسی کاربر سازمان',
  ROLE_PERMISSION_TEMPLATE_UPDATED: 'به‌روزرسانی الگوی مجوزهای نقش سازمانی',
  ROLE_DASHBOARD_TEMPLATE_UPDATED: 'به‌روزرسانی کاتالوگ داشبورد نقش سازمانی',
  USER_DELETED: 'حذف کاربر از سازمان',
  INVOICE_CREATED: 'ثبت فاکتور جدید',
  INVOICE_UPDATED: 'ویرایش فاکتور',
  INVOICE_DELETED: 'حذف فاکتور',
  CHECK_CREATED: 'ثبت چک صیادی',
  CHECK_STATUS_CHANGED: 'تغییر وضعیت چک صیادی',
  TRANSACTION_CREATED: 'ثبت تراکنش مالی',
  INSTALLMENT_CREATED: 'ایجاد برنامه اقساط',
  LEDGER_ENTRY_CREATED: 'ثبت سند دفتر کل',
  INVENTORY_UPDATED: 'تغییر اطلاعات یا موجودی کالا/خدمت',
  PAYROLL_RECORDED: 'ثبت محاسبه حقوق و دستمزد',
  AUDIT_LOG_READ: 'مشاهده گزارش ممیزی امنیتی',
  SUPPORT_NOTE_CREATED: 'ثبت یادداشت پشتیبانی',
  PLATFORM_LICENSE_ISSUED: 'صدور یا تمدید لایسنس پلتفرم',
  PLATFORM_ADDON_LICENSE_ISSUED: 'صدور لایسنس افزونه',
  TENANT_ACCOUNT_UPDATED: 'ویرایش حساب مستأجر توسط ادمین',
  TENANT_TRIAL_EXTENDED: 'تمدید دوره آزمایشی مستأجر',
  PLATFORM_IMPERSONATION_STARTED: 'شروع مشاهده فقط‌خواندنی پشتیبانی',
  PLATFORM_IMPERSONATION_ENDED: 'پایان مشاهده فقط‌خواندنی پشتیبانی',
  TENANT_FACTORY_RESET_REQUESTED: 'درخواست بازنشانی کارخانه مستأجر',
  TENANT_FACTORY_RESET_COMPLETED: 'اجرای بازنشانی کارخانه مستأجر',
  FACTORY_RESET_EXECUTED: 'اجرای بازنشانی کارخانه',
  TRIAL_EXTENDED: 'تمدید دوره آزمایشی',
  LICENSE_ACTIVATED: 'فعال‌سازی لایسنس',
  TENANT_BACKUP_EXPORTED: 'دریافت نسخه پشتیبان کامل',
  SUPABASE_PULL_REQUESTED: 'درخواست دریافت اطلاعات از ابر',
  SUPABASE_PULL_COMPLETED: 'دریافت موفق اطلاعات از ابر',
  SUPABASE_PULL_FAILED: 'خطا در دریافت اطلاعات از ابر',
  SUPABASE_PUSH_REQUESTED: 'درخواست ارسال اطلاعات به ابر',
  SUPABASE_PUSH_COMPLETED: 'ارسال موفق اطلاعات به ابر',
  SUPABASE_PUSH_FAILED: 'خطا در ارسال اطلاعات به ابر',
  OUTBOX_SYNC_FAILURE: 'خطای همگام‌سازی صف آفلاین',
  SUPER_ADMIN_ROLE_CHANGED: 'تغییر نقش اپراتور پلتفرم',
  CROSS_MODULE_DRIFT_DETECTED: 'کشف مغایرت تراز عرضی بین ماژول‌ها',
  CLIENT_RUNTIME_ERROR: 'خطای اجرایی کلاینت'
};

const AUDIT_ROLE_LABELS_FA: Record<string, string> = {
  super_admin: 'سوپرادمین پلتفرم',
  hubino_support: 'کارشناس پشتیبانی هابینو',
  tenant_owner: 'مدیر و مالک کسب‌وکار',
  tenant_accountant: 'حسابدار ارشد',
  tenant_cashier: 'صندوقدار و فروش',
  tenant_inventory: 'مسئول انبار',
  tenant_auditor: 'حسابرس و ناظر مالی',
  authenticated: 'کاربر احراز‌شده'
};

const AUDIT_RESOURCE_LABELS_FA: Record<string, string> = {
  session: 'نشست کاربری',
  settings: 'تنظیمات کسب‌وکار',
  support_consent: 'مجوز دسترسی پشتیبانی',
  user: 'کاربر سازمان',
  tenant: 'فضای کاری مستأجر',
  invoice: 'فاکتور',
  check: 'چک صیادی',
  transaction: 'تراکنش مالی',
  installment: 'قسط',
  ledger: 'سند حسابداری',
  inventory: 'انبار و کالا',
  payroll: 'حقوق و دستمزد',
  system_audit_events: 'گزارش ممیزی',
  platform_support_note: 'پرونده پشتیبانی'
};

export const getAuditActionLabelFa = (action: string): string =>
  AUDIT_ACTION_LABELS_FA[action] || action;

export const getAuditRoleLabelFa = (role: string): string =>
  AUDIT_ROLE_LABELS_FA[role] || role;

export const getAuditResourceLabelFa = (resourceType?: string | null): string =>
  (resourceType && AUDIT_RESOURCE_LABELS_FA[resourceType]) || resourceType || '—';

export const getAuditOutcomeLabelFa = (outcome: SystemAuditOutcome): string =>
  ({ succeeded: 'موفق', failed: 'ناموفق', started: 'شروع‌شده', observed: 'مشاهده‌شده' }[outcome] || outcome);

export interface InfraFailureSummary {
  action: string;
  reasonCode: string | null;
  eventCount: number;
  affectedTenantCount: number;
  lastOccurredAt: string;
}

const READABLE_AUDIT_SESSION_ERROR =
  'نشست امنیتی مدیریت هنوز فعال نشده یا زمان آن به پایان رسیده است؛ لطفاً از دکمه «ورود / تغییر حساب» دوباره با ایمیل و رمز عبور خود وارد شوید.';

export async function listInfraFailureSummary(): Promise<InfraFailureSummary[]> {
  const config = getSupabaseConfig();
  if (!config.isConfigured) throw new Error('اتصال ابری برای رصد خطاهای زیرساختی پیکربندی نشده است.');

  const client = getSupabaseClient();
  const { data: sessionData } = await client.auth.getSession();
  if (!sessionData.session?.access_token) {
    throw new Error(READABLE_AUDIT_SESSION_ERROR);
  }
  const { data: userData, error: userError } = await client.auth.getUser();
  if (userError) {
    if (/auth session missing|jwt|expired|invalid token/i.test(userError.message || '')) {
      throw new Error(READABLE_AUDIT_SESSION_ERROR);
    }
    throw new Error(`اعتبارسنجی نشست رصد زیرساخت ناموفق بود: ${userError.message}`);
  }
  const role = userData.user?.app_metadata?.role;
  if (!userData.user || (role !== 'super_admin' && role !== 'hubino_support')) {
    throw new Error('برای مشاهدهٔ خطاهای زیرساخت، نشست معتبر پلتفرمی لازم است.');
  }

  const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const { data, error } = await client
    .from('system_audit_events')
    .select('action, reason_code, tenant_id, created_at, outcome')
    .gte('created_at', cutoff)
    .or('outcome.eq.failed,action.in.(CLIENT_RUNTIME_ERROR,INVOICE_SYNC_FAILED,SUPABASE_PULL_FAILED,SUPABASE_PUSH_FAILED,CROSS_MODULE_DRIFT_DETECTED)')
    .order('created_at', { ascending: false })
    .limit(5000);
  if (error) throw new Error(`بارگذاری رصد خطاهای زیرساخت ناموفق بود: ${error.message}`);

  type AggregatedInfraFailure = InfraFailureSummary & { affectedTenants: Set<string> };
  const groups = new Map<string, AggregatedInfraFailure>();
  (data || []).forEach(row => {
    const key = `${row.action}:${row.reason_code || ''}`;
    const group = groups.get(key);
    if (group) {
      group.eventCount += 1;
      if (row.tenant_id) group.affectedTenants.add(row.tenant_id);
      if (row.created_at > group.lastOccurredAt) group.lastOccurredAt = row.created_at;
    } else {
      groups.set(key, {
        action: row.action,
        reasonCode: row.reason_code,
        eventCount: 1,
        affectedTenantCount: 0,
        lastOccurredAt: row.created_at,
        affectedTenants: new Set(row.tenant_id ? [row.tenant_id] : [])
      });
    }
  });

  return [...groups.values()]
    .map(group => {
      const { affectedTenants, ...summary } = group;
      return { ...summary, affectedTenantCount: affectedTenants.size };
    })
    .sort((left, right) => right.eventCount - left.eventCount);
}

export async function recordSystemAuditEvent(event: SystemAuditEventInput): Promise<void> {
  const config = getSupabaseConfig();
  if (!config.isConfigured) return;

  let timeout: number | undefined;
  try {
    const client = getSupabaseClient();
    const { data, error } = await client.auth.getSession();
    if (error) {
      console.warn('[SystemAudit] Could not inspect the current authenticated session.');
      return;
    }
    const session = data.session;
    const accessToken = session?.access_token;
    if (!accessToken) return;

    const controller = new AbortController();
    timeout = window.setTimeout(() => controller.abort(), 5000);
    const response = await fetch('/api/system-audit/events', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        ...event,
        logScope: HABINO_TECHNICAL_ACTIONS.has(event.action.toUpperCase()) ? 'habino_technical' : 'tenant_security',
        tenantId: event.tenantId ?? session.user.app_metadata?.tenant_id ?? null
      }),
      signal: controller.signal
    });
    if (!response.ok) {
      console.warn(`[SystemAudit] Event submission was rejected (HTTP ${response.status}).`);
    }
  } catch {
    console.warn('[SystemAudit] Event submission failed because the audit service is unavailable.');
  } finally {
    if (timeout !== undefined) window.clearTimeout(timeout);
  }
}

export async function listPaginatedAuditEvents(
  params: PaginatedAuditEventsParams
): Promise<PaginatedAuditEventsResult> {
  const config = getSupabaseConfig();
  if (!config.isConfigured) {
    throw new Error('اتصال ابری برای گزارش ممیزی پیکربندی نشده است.');
  }

  const client = getSupabaseClient();
  const { data: sessionData, error: sessionError } = await client.auth.getSession();
  if (sessionError || !sessionData.session?.access_token) {
    throw new Error(READABLE_AUDIT_SESSION_ERROR);
  }

  const searchParams = new URLSearchParams({
    tenantId: params.tenantId,
    page: String(params.page || 1),
    pageSize: String(params.pageSize || 50),
    category: params.category || 'all',
    logScope: params.logScope || (params.view === 'technical' ? 'habino_technical' : 'tenant_security'),
    outcome: params.outcome || 'all',
    days: params.days || '30'
  });
  if (params.search?.trim()) {
    searchParams.set('search', params.search.trim());
  }

  const response = await fetch(`/api/system-audit/events?${searchParams.toString()}`, {
    headers: { Authorization: `Bearer ${sessionData.session.access_token}` }
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || payload?.success !== true || !Array.isArray(payload.events)) {
    throw new Error(payload?.error || 'بارگذاری لاگ‌های ممیزی ناموفق بود.');
  }

  return {
    events: payload.events as SystemAuditEvent[],
    totalCount: Number(payload.totalCount || 0),
    page: Number(payload.page || 1),
    pageSize: Number(payload.pageSize || 50),
    totalPages: Number(payload.totalPages || 1)
  };
}

export async function listSystemAuditEvents(tenantId: string, view: AuditView = 'security'): Promise<SystemAuditEvent[]> {
  const config = getSupabaseConfig();
  if (!config.isConfigured) {
    throw new Error('اتصال ابری برای گزارش ممیزی پیکربندی نشده است.');
  }

  const client = getSupabaseClient();
  const { data: sessionData } = await client.auth.getSession();
  if (!sessionData.session?.access_token) {
    throw new Error(READABLE_AUDIT_SESSION_ERROR);
  }
  const { data: userData, error: userError } = await client.auth.getUser();
  if (userError) {
    if (/auth session missing|jwt|expired|invalid token/i.test(userError.message || '')) {
      throw new Error(READABLE_AUDIT_SESSION_ERROR);
    }
    throw new Error(`اعتبارسنجی نشست گزارش ممیزی ناموفق بود: ${userError.message}`);
  }
  const role = userData.user?.app_metadata?.role;
  if (!userData.user || !['super_admin', 'hubino_support', 'tenant_owner', 'tenant_auditor'].includes(role)) {
    throw new Error('برای مشاهده گزارش ممیزی، نشست معتبر لازم است.');
  }

  const result = await listPaginatedAuditEvents({ tenantId, page: 1, pageSize: 100, view });
  return result.events;
}
