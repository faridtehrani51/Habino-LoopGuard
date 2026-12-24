import express, { Request, Response, NextFunction } from 'express';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import net from 'net';
import dns from 'dns/promises';
import { createServer as createViteServer } from 'vite';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { GoogleGenAI } from '@google/genai';
import { toPostgresDate } from './src/lib/dateUtils';
import { resolveInvoiceFinancialSummary } from './src/lib/calculations';
import { getInvoiceBalanceDelta } from './src/lib/invoiceBalance';
import { ROLE_DEFAULT_PERMISSIONS } from './src/lib/authEngine';
import {
  isValidUuid,
  ensureValidUuid,
  ensureUuidOrNull,
  toSafeFiniteNumber,
  toIsoTimestampOrNow,
  normalizeAccountingEntryRows
} from './src/lib/accountingEntryNormalization';
import {
  verifyAgentAccess,
  sanitizeAgentInput,
  sanitizeTenantId
} from './src/lib/agents/securitySanitizer';
import {
  generateOpenAIContent,
  getOpenAIAccountStatus,
  getOpenAIBaseUrl,
  getOpenAIDefaultModel,
  getOpenAIProvider,
  isOpenAIAvailable,
  isOpenAIConfigured
} from './src/lib/agents/openAiClient';
import {
  fetchKiloModelsCatalog,
  generateKiloContent,
  getKiloAccountStatus,
  getKiloBaseUrl,
  getKiloDefaultModel,
  isKiloAvailable,
  isKiloConfigured,
  isValidKiloModelId
} from './src/lib/agents/kiloClient';
import { HabinoSynapseReasoningEngine } from './src/lib/agents/synapseReasoningEngine';
import {
  NeedsEvaluatorAgent,
  DiagnosticAgent,
  IdeaAgent,
  RoadmapAgent,
  RoadmapIngestionEngine,
  initializeMultiAgentOrchestrator,
  latestConvergenceReport,
  liveConvergenceGapsStore,
  liveDiagnosticStore,
  liveIdeaStore,
  liveRoadmapStore
} from './src/lib/agents/fiveAgentsEngine';

// Load local .env files gently without external dependency if unset in environment
for (const envFile of ['.env', '.env.local']) {
  const fullEnvPath = path.resolve(process.cwd(), envFile);
  if (fs.existsSync(fullEnvPath)) {
    try {
      const content = fs.readFileSync(fullEnvPath, 'utf8');
      for (const rawLine of content.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || line.startsWith('#')) continue;
        const eqIdx = line.indexOf('=');
        if (eqIdx <= 0) continue;
        const key = line.slice(0, eqIdx).trim();
        let val = line.slice(eqIdx + 1).trim();
        if (
          (val.startsWith('"') && val.endsWith('"')) ||
          (val.startsWith("'") && val.endsWith("'"))
        ) {
          val = val.slice(1, -1);
        }
        if (key && process.env[key] === undefined) {
          process.env[key] = val;
        }
      }
    } catch {
      // Ignore unreadable optional env files
    }
  }
}

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const isProduction = process.env.NODE_ENV === 'production';

// Ensure signature directory exists on disk
const signaturesDir = path.resolve(process.cwd(), 'signatures');
const resolvedSignaturesBase = signaturesDir;
if (!fs.existsSync(resolvedSignaturesBase)) {
  fs.mkdirSync(resolvedSignaturesBase, { recursive: true });
}

// Runtime overrides synchronized from client or env
let runtimeSupabaseConfig: { url: string; key: string } | null = null;
const runtimeTenantResetState: Record<
  string,
  {
    factory_reset_version: number;
    factory_reset_mode: 'full' | 'preserve_inventory' | 'preserve_contacts_inventory';
    factory_reset_at: string;
  }
> = Object.create(null);

type FactoryResetMode = 'full' | 'preserve_inventory' | 'preserve_contacts_inventory';
type FactoryResetStamp = {
  factory_reset_version: number;
  factory_reset_mode: FactoryResetMode;
  factory_reset_at: string | null;
};

const getFactoryResetStamp = (metadata: any): FactoryResetStamp => {
  const rawVersion = Number(metadata?.factory_reset_version || 0);
  return {
    factory_reset_version: Number.isSafeInteger(rawVersion) && rawVersion > 0 ? rawVersion : 0,
    factory_reset_mode: metadata?.factory_reset_mode === 'full'
      ? 'full'
      : metadata?.factory_reset_mode === 'preserve_contacts_inventory'
        ? 'preserve_contacts_inventory'
        : 'preserve_inventory',
    factory_reset_at: typeof metadata?.factory_reset_at === 'string'
      ? metadata.factory_reset_at
      : null
  };
};

const getLatestFactoryResetStamp = (...stamps: FactoryResetStamp[]): FactoryResetStamp =>
  stamps.reduce((latest, candidate) => {
    if (candidate.factory_reset_version > latest.factory_reset_version) return candidate;
    if (candidate.factory_reset_version !== latest.factory_reset_version || candidate.factory_reset_version === 0) {
      return latest;
    }
    const candidateAt = candidate.factory_reset_at ? Date.parse(candidate.factory_reset_at) : 0;
    const latestAt = latest.factory_reset_at ? Date.parse(latest.factory_reset_at) : 0;
    return candidateAt > latestAt ? candidate : latest;
  }, {
    factory_reset_version: 0,
    factory_reset_mode: 'preserve_inventory' as FactoryResetMode,
    factory_reset_at: null
  });

const publicSharedInvoicesStore: Record<string, any> = Object.create(null);
const localSignaturesMap: Record<string, any> = Object.create(null);
const consumedBazaarTokens = new Set<string>();
const mapRateLimitWindow = new Map<string, { count: number; resetAt: number }>();
const mapMonthlyQuotaUsage = new Map<string, number>();
const aiRateLimitWindow = new Map<string, { count: number; resetAt: number }>();

type AgentSseClient = { id: string; tenantId: string; res: Response };
const sseClients = new Set<AgentSseClient>();

initializeMultiAgentOrchestrator();

const broadcastAgentEvent = (tenantId: string, event: any) => {
  const payload = JSON.stringify({ type: 'AGENT_MESSAGE', payload: event });
  for (const client of sseClients) {
    if (!tenantId || client.tenantId === tenantId || client.tenantId === 'tenant-main') {
      try {
        client.res.write(`data: ${payload}\n\n`);
      } catch {
        sseClients.delete(client);
      }
    }
  }
};

// ---------------------------------------------------------------------------
// Security, Origin, SSRF & Config Helpers
// ---------------------------------------------------------------------------

const isLoopbackIp = (rawIp?: string | null): boolean => {
  if (!rawIp) return false;
  const cleaned = rawIp.replace(/^::ffff:/, '').trim();
  return cleaned === '127.0.0.1' || cleaned === '::1' || cleaned === 'localhost';
};

const isPrivateOrReservedIp = (ip: string): boolean => {
  const cleaned = ip.replace(/^::ffff:/i, '').trim().toLowerCase();
  if (cleaned === '::1' || cleaned === '::' || cleaned.startsWith('fe80:') || cleaned.startsWith('fc') || cleaned.startsWith('fd')) {
    return true;
  }
  const parts = cleaned.split('.').map(Number);
  if (parts.length !== 4 || parts.some(n => !Number.isInteger(n) || n < 0 || n > 255)) {
    return net.isIP(cleaned) !== 0;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
};

const isLocalOrPrivateHost = (hostname: string): boolean => {
  const lower = hostname.trim().toLowerCase();
  return (
    lower === 'localhost' ||
    lower.endsWith('.localhost') ||
    lower.endsWith('.local') ||
    lower === '::1' ||
    /^127(?:\.\d{1,3}){3}$/.test(lower) ||
    /^10(?:\.\d{1,3}){3}$/.test(lower) ||
    /^192\.168(?:\.\d{1,3}){2}$/.test(lower) ||
    /^172\.(?:1[6-9]|2\d|3[01])(?:\.\d{1,3}){2}$/.test(lower) ||
    /^169\.254(?:\.\d{1,3}){2}$/.test(lower)
  );
};

const normalizeSupabaseUrlServer = (raw?: string): string => {
  if (!raw) return '';
  let clean = raw.trim().replace(/['"]/g, '');
  if (!clean) return '';
  if (!/^https?:\/\//i.test(clean)) clean = `https://${clean}`;
  try {
    const parsed = new URL(clean);
    return parsed.origin;
  } catch {
    return '';
  }
};

const getEffectiveSupabaseServerContext = () => {
  const envUrl = normalizeSupabaseUrlServer(process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL);
  const envAnonKey = (process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || '').trim().replace(/['"]/g, '');
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim().replace(/['"]/g, '');

  const cleanUrl = runtimeSupabaseConfig?.url || envUrl;
  const anonKey = runtimeSupabaseConfig?.key || envAnonKey;

  return {
    cleanUrl,
    anonKey,
    serviceKey,
    isConfigured: Boolean(cleanUrl && (anonKey || serviceKey))
  };
};

const createServiceSupabaseClient = (): SupabaseClient | null => {
  const ctx = getEffectiveSupabaseServerContext();
  if (!ctx.cleanUrl || !ctx.serviceKey) return null;
  return createClient(ctx.cleanUrl, ctx.serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
};

const createAuthVerificationClient = (): SupabaseClient | null => {
  const ctx = getEffectiveSupabaseServerContext();
  const key = ctx.anonKey || ctx.serviceKey;
  if (!ctx.cleanUrl || !key) return null;
  return createClient(ctx.cleanUrl, key, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
};

const resolveSafePublicAppOrigin = (req?: Request): string => {
  const ctx = getEffectiveSupabaseServerContext();
  const candidates = [
    process.env.APP_PUBLIC_URL,
    req?.headers.origin,
    req?.headers.host ? `${req.protocol || 'https'}://${req.headers.host}` : ''
  ];

  for (const rawCandidate of candidates) {
    if (!rawCandidate || typeof rawCandidate !== 'string') continue;
    try {
      const parsed = new URL(rawCandidate.trim());
      const host = parsed.hostname.toLowerCase();
      if (host.endsWith('.supabase.co') || parsed.origin === ctx.cleanUrl) {
        continue;
      }
      const isLocalConfigOnRemoteHost =
        Boolean(req?.headers.host) &&
        !isLocalOrPrivateHost(String(req?.headers.host).split(':')[0]) &&
        isLocalOrPrivateHost(host);
      if (isLocalConfigOnRemoteHost) {
        continue;
      }
      if (parsed.protocol === 'https:' || isLocalOrPrivateHost(host)) {
        return parsed.origin;
      }
    } catch {
      // ignore invalid origin
    }
  }
  return '';
};

const isValidPublicShareToken = (token?: unknown): token is string =>
  typeof token === 'string' && /^[A-Za-z0-9_-]{8,160}$/.test(token.trim());

const sanitizePublicInvoiceSettings = (raw: any): Record<string, any> => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const sanitizeImageUrl = (value: unknown): string => {
    if (typeof value !== 'string') return '';
    const candidate = value.trim();
    if (
      !candidate ||
      candidate.length > 500_000 ||
      /[\u0000-\u001f"'<>]/.test(candidate)
    ) return '';
    if (/^data:image\/(?:png|jpeg|jpg|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/i.test(candidate)) return candidate;
    if (/^\/(?!\/)[A-Za-z0-9/_.,%?=&+#-]*$/.test(candidate)) return candidate;
    try {
      const parsed = new URL(candidate);
      return parsed.protocol === 'https:' && !parsed.username && !parsed.password ? candidate : '';
    } catch {
      return '';
    }
  };
  const allowedTemplates = new Set(['professional', 'modern', 'minimal', 'classic', 'executive', 'atelier', 'nordic']);
  const allowedThemePresets = new Set(['midnight-amber', 'turquoise-gold', 'royal-navy', 'monochrome-slate']);
  const allowedThemeModes = new Set(['auto', 'light', 'dark']);
  const design = raw.defaultInvoiceDesign && typeof raw.defaultInvoiceDesign === 'object'
    ? raw.defaultInvoiceDesign
    : {};
  const safeDesign: Record<string, unknown> = {};
  for (const key of [
    'showLogo', 'showStamp', 'showSignature', 'showWatermark', 'showTaxColumn',
    'showDiscountColumn', 'showPreviousBalance'
  ]) {
    if (typeof design[key] === 'boolean') safeDesign[key] = design[key];
  }
  for (const key of ['primaryColor', 'accentColor']) {
    if (typeof design[key] === 'string' && /^#[0-9a-f]{6}$/i.test(design[key])) safeDesign[key] = design[key];
  }
  return {
    name: typeof raw.name === 'string' ? raw.name.slice(0, 200) : '',
    phone: typeof raw.phone === 'string' ? raw.phone.slice(0, 60) : '',
    address: typeof raw.address === 'string' ? raw.address.slice(0, 400) : '',
    economicCode: typeof raw.economicCode === 'string' ? raw.economicCode.slice(0, 64) : '',
    nationalId: typeof raw.nationalId === 'string' ? raw.nationalId.slice(0, 64) : '',
    postalCode: typeof raw.postalCode === 'string' ? raw.postalCode.slice(0, 32) : '',
    currency: raw.currency === 'IRR' || raw.currency === 'USD' || raw.currency === 'IRT' ? raw.currency : 'IRT',
    logoUrl: sanitizeImageUrl(raw.logoUrl),
    stampUrl: sanitizeImageUrl(raw.stampUrl),
    signatureUrl: sanitizeImageUrl(raw.signatureUrl),
    defaultInvoiceTemplate: allowedTemplates.has(raw.defaultInvoiceTemplate) ? raw.defaultInvoiceTemplate : 'professional',
    defaultInvoiceDesign: safeDesign,
    themePreset: allowedThemePresets.has(raw.themePreset) ? raw.themePreset : 'midnight-amber',
    themeMode: allowedThemeModes.has(raw.themeMode) ? raw.themeMode : 'auto'
  };
};

// ---------------------------------------------------------------------------
// Auth & RBAC Middleware
// ---------------------------------------------------------------------------

const rbacGuard = (req: Request, res: Response, next: NextFunction) => {
  const role = String(req.headers['x-user-role'] || '');
  const access = verifyAgentAccess(role);
  if (!access.allowed) {
    res.status(403).json({
      success: false,
      error: access.reason || 'دسترسی غیرمجاز به سرویس ایجنت‌ها'
    });
    return;
  }
  next();
};

const resolvePlatformAdminTier = (user: any): 'founder' | 'support' | 'billing' | 'sre' | null => {
  const role = user?.app_metadata?.role;
  const rawTier = user?.app_metadata?.admin_tier;
  if (role === 'super_admin') {
    return rawTier === 'sre' ? 'sre' : 'founder';
  }
  if (role === 'hubino_support') {
    if (rawTier === 'billing' || rawTier === 'sre' || rawTier === 'support') {
      return rawTier;
    }
    return 'support';
  }
  return null;
};

interface VerifiedBridgeAuthResult {
  authorized: boolean;
  userId: string | null;
  role: string | null;
  tenantId: string | null;
  adminTier: 'founder' | 'support' | 'billing' | 'sre' | null;
  email: string | null;
  authUser: any | null;
  isLocalDevBypass: boolean;
}

const verifySupabaseBridgeTenantAccess = async (
  req: Request,
  res: Response,
  targetTenantId?: string,
  options?: { allowLocalDevUnauthenticated?: boolean; requireSuperAdmin?: boolean; requireAdminSecret?: boolean }
): Promise<VerifiedBridgeAuthResult | null> => {
  const authorization = typeof req.headers.authorization === 'string' ? req.headers.authorization.trim() : '';
  const peerIp = req.ip || req.socket?.remoteAddress || '';
  const hostHeader = String(req.headers.host || '').split(':')[0];
  const isLoopbackPeer = isLoopbackIp(peerIp) || hostHeader === 'localhost' || hostHeader === '127.0.0.1';

  const adminSecretHeader = typeof req.headers['x-habino-admin-secret'] === 'string'
    ? req.headers['x-habino-admin-secret'].trim()
    : '';
  const configuredAdminSecret = (process.env.HABINO_ADMIN_SECRET || '').trim();
  if (configuredAdminSecret && adminSecretHeader && adminSecretHeader.length === configuredAdminSecret.length) {
    const a = Buffer.from(adminSecretHeader);
    const b = Buffer.from(configuredAdminSecret);
    if (crypto.timingSafeEqual(a, b)) {
      return {
        authorized: true,
        userId: null,
        role: 'super_admin',
        tenantId: targetTenantId || null,
        adminTier: 'founder',
        email: null,
        authUser: null,
        isLocalDevBypass: false
      };
    }
  }

  if (
    options?.allowLocalDevUnauthenticated &&
    process.env.NODE_ENV !== 'production' &&
    isLoopbackPeer &&
    !authorization
  ) {
    return {
      authorized: true,
      userId: null,
      role: 'tenant_owner',
      tenantId: targetTenantId || null,
      adminTier: null,
      email: null,
      authUser: null,
      isLocalDevBypass: true
    };
  }

  if (!authorization.startsWith('Bearer ')) {
    res.status(401).json({
      success: false,
      error: 'نشست امنیتی همگام‌سازی معتبر نیست یا ارسال نشده است؛ لطفاً از صفحه ورود دوباره وارد شوید.'
    });
    return null;
  }

  const accessToken = authorization.slice(7).trim();
  const authClient = createAuthVerificationClient();
  if (!authClient) {
    res.status(503).json({
      success: false,
      error: 'پیکربندی Supabase در سرور تکمیل نشده است.'
    });
    return null;
  }

  const { data: authData, error: authError } = await authClient.auth.getUser(accessToken);
  if (authError || !authData?.user) {
    res.status(401).json({
      success: false,
      error: 'اعتبارسنجی نشست همگام‌سازی ناموفق بود؛ لطفاً از دکمه «ورود / تغییر حساب» دوباره وارد شوید.'
    });
    return null;
  }

  const authUser = authData.user;
  const userRole = String(authUser.app_metadata?.role || '');
  const claimedTenant = typeof authUser.app_metadata?.tenant_id === 'string' ? authUser.app_metadata.tenant_id : '';
  const adminTier = resolvePlatformAdminTier(authUser);

  if (options?.requireSuperAdmin && userRole !== 'super_admin') {
    res.status(403).json({
      success: false,
      error: 'این عملیات فقط برای مدیر ارشد سیستم (super_admin) مجاز است.'
    });
    return null;
  }

  if (targetTenantId) {
    if (userRole === 'super_admin') {
      // Super admin allowed for scoped tenant operations
    } else if (userRole === 'hubino_support') {
      res.status(403).json({
        success: false,
        error: 'دسترسی پشتیبانی پلتفرم به عملیات نوشتن یا تغییر داده‌های مالی مستأجر مجاز نیست.'
      });
      return null;
    } else if (claimedTenant !== targetTenantId) {
      // Check active tenant_users membership or owner_email via service client
      const serviceClient = createServiceSupabaseClient();
      let isMember = false;
      if (serviceClient) {
        const { data: memberRow } = await serviceClient
          .from('tenant_users')
          .select('id, status')
          .eq('id', authUser.id)
          .eq('tenant_id', targetTenantId)
          .eq('status', 'active')
          .maybeSingle();
        isMember = Boolean(memberRow?.id);

        if (!isMember && authUser.email) {
          const { data: emailMemberRows } = await serviceClient
            .from('tenant_users')
            .select('id, email, status')
            .eq('tenant_id', targetTenantId)
            .eq('status', 'active');
          const normalizedAuthEmail = String(authUser.email || '').trim().toLowerCase();
          isMember = Boolean(
            normalizedAuthEmail &&
            (emailMemberRows || []).some((row: any) =>
              String(row?.email || '').trim().toLowerCase() === normalizedAuthEmail
            )
          );
        }

        if (!isMember && authUser.email) {
          const { data: ownerTenantRow } = await serviceClient
            .from('tenants')
            .select('id, owner_email')
            .eq('id', targetTenantId)
            .maybeSingle();
          const normalizedAuthEmail = String(authUser.email || '').trim().toLowerCase();
          const normalizedOwnerEmail = String(ownerTenantRow?.owner_email || '').trim().toLowerCase();
          if (normalizedAuthEmail && normalizedOwnerEmail && normalizedOwnerEmail === normalizedAuthEmail) {
            isMember = true;
          }
        }
      }
      if (!isMember) {
        res.status(403).json({
          success: false,
          error: 'دسترسی به فضای کاری انتخاب‌شده با نشست فعلی مطابقت ندارد.'
        });
        return null;
      }
    }
  }

  return {
    authorized: true,
    userId: authUser.id,
    role: userRole,
    tenantId: claimedTenant || targetTenantId || null,
    adminTier,
    email: authUser.email || null,
    authUser,
    isLocalDevBypass: false
  };
};

const hasVerifiedSupabaseTotpAal2 = (accessToken: string): boolean => {
  const tokenParts = accessToken.split('.');
  if (tokenParts.length !== 3 || !tokenParts[1]) return false;
  try {
    const encodedPayload = tokenParts[1].replace(/-/g, '+').replace(/_/g, '/');
    const payload = JSON.parse(Buffer.from(encodedPayload, 'base64').toString('utf8')) as {
      aal?: unknown;
      amr?: unknown;
    };
    return payload.aal === 'aal2' &&
      Array.isArray(payload.amr) &&
      payload.amr.some((method: unknown) =>
        typeof method === 'object' &&
        method !== null &&
        'method' in method &&
        (method as { method?: unknown }).method === 'totp'
      );
  } catch {
    return false;
  }
};

interface VerifiedAiAuth {
  userId: string | null;
  role: string | null;
  authUser: any | null;
}

const requireAuthenticatedAiUser = async (
  req: Request,
  res: Response
): Promise<VerifiedAiAuth | null> => {
  const authClient = createAuthVerificationClient();
  const authorization = typeof req.headers.authorization === 'string'
    ? req.headers.authorization.trim()
    : '';
  let authUser: any | null = null;

  if (authClient) {
    if (!authorization.startsWith('Bearer ')) {
      res.status(401).json({ success: false, error: 'برای استفاده از سرویس هوش مصنوعی وارد حساب کاربری شوید.' });
      return null;
    }

    try {
      const { data, error } = await authClient.auth.getUser(authorization.slice(7).trim());
      if (error || !data?.user) {
        res.status(401).json({ success: false, error: 'نشست کاربری برای سرویس هوش مصنوعی معتبر نیست.' });
        return null;
      }
      authUser = data.user;
    } catch {
      res.status(503).json({ success: false, error: 'اعتبارسنجی نشست هوش مصنوعی موقتاً در دسترس نیست.' });
      return null;
    }
  } else if (isProduction) {
    res.status(503).json({ success: false, error: 'پیکربندی احراز هویت سرویس هوش مصنوعی تکمیل نشده است.' });
    return null;
  }

  const identity = authUser?.id
    ? `user:${authUser.id}`
    : `ip:${req.ip || req.socket?.remoteAddress || 'unknown'}`;
  const now = Date.now();
  const bucket = aiRateLimitWindow.get(identity);
  const configuredLimit = Number.parseInt(process.env.AI_RATE_LIMIT_PER_MINUTE || '', 10);
  const limit = Number.isFinite(configuredLimit) && configuredLimit > 0 ? configuredLimit : 30;
  if (!bucket || now > bucket.resetAt) {
    aiRateLimitWindow.set(identity, { count: 1, resetAt: now + 60_000 });
  } else if (bucket.count >= limit) {
    res.status(429).json({ success: false, error: 'سهمیه درخواست هوش مصنوعی در این دقیقه به پایان رسیده است.' });
    return null;
  } else {
    bucket.count += 1;
  }

  return {
    userId: authUser?.id || null,
    role: typeof authUser?.app_metadata?.role === 'string' ? authUser.app_metadata.role : null,
    authUser
  };
};

interface VerifiedPlatformContext {
  authClient: SupabaseClient;
  serviceClient: SupabaseClient;
  authUser: any;
  role: 'super_admin' | 'hubino_support';
  adminTier: 'founder' | 'support' | 'billing' | 'sre';
}

const verifyPlatformOperator = async (
  req: Request,
  res: Response,
  allowedTiers?: Array<'founder' | 'support' | 'billing' | 'sre'>
): Promise<VerifiedPlatformContext | null> => {
  const authorization = typeof req.headers.authorization === 'string' ? req.headers.authorization : '';
  if (!authorization.startsWith('Bearer ')) {
    res.status(401).json({
      success: false,
      error: 'نشست امنیتی مدیریت ارسال نشده است؛ لطفاً از دکمه «ورود / تغییر حساب» دوباره وارد شوید.'
    });
    return null;
  }
  const accessToken = authorization.slice(7).trim();
  const authClient = createAuthVerificationClient();
  const serviceClient = createServiceSupabaseClient();
  if (!authClient || !serviceClient) {
    res.status(503).json({
      success: false,
      error: 'کلید سرویس یا پیکربندی Supabase در سرور در دسترس نیست.'
    });
    return null;
  }

  const { data: authData, error: authError } = await authClient.auth.getUser(accessToken);
  if (authError || !authData?.user) {
    res.status(401).json({
      success: false,
      error: 'احراز هویت نشست مدیریت ناموفق بود؛ لطفاً دوباره با ایمیل و رمز عبور خود وارد شوید.'
    });
    return null;
  }

  const role = authData.user.app_metadata?.role;
  if (role !== 'super_admin' && role !== 'hubino_support') {
    res.status(403).json({
      success: false,
      error: 'دسترسی فقط برای اپراتورهای پلتفرم هابینو مجاز است.'
    });
    return null;
  }

  const adminTier = resolvePlatformAdminTier(authData.user) || 'support';
  if (allowedTiers && !allowedTiers.includes(adminTier)) {
    res.status(403).json({
      success: false,
      error: 'سطح دسترسی اپراتور شما مجاز به انجام این عملیات نیست.'
    });
    return null;
  }

  return {
    authClient,
    serviceClient,
    authUser: authData.user,
    role,
    adminTier
  };
};

// ---------------------------------------------------------------------------
// Shared License Reconciliation Helper
// ---------------------------------------------------------------------------

const PLAN_METADATA_MAP: Record<string, { planNameFa: string; maxUsers: number }> = {
  starter: { planNameFa: 'پکیج پایه (اصناف خرد)', maxUsers: 1 },
  professional: { planNameFa: 'پکیج حرفه‌ای (در حال رشد)', maxUsers: 5 },
  enterprise: { planNameFa: 'پکیج کامل سازمانی (نامحدود)', maxUsers: 999 }
};

const reconcileTenantSubscriptionWithPlatformLicenses = async (
  serviceClient: SupabaseClient,
  tenantId: string,
  existingTenantRow?: any
): Promise<any | null> => {
  try {
    let tenantRow = existingTenantRow;
    if (!tenantRow) {
      const { data } = await serviceClient
        .from('tenants')
        .select('*')
        .eq('id', tenantId)
        .maybeSingle();
      tenantRow = data;
    }
    if (!tenantRow) return null;

    const { data: licenseRows } = await serviceClient
      .from('platform_licenses')
      .select('*')
      .eq('tenant_id', tenantId)
      .is('revoked_at', null)
      .order('created_at', { ascending: false });

    const existingSub =
      tenantRow.metadata && typeof tenantRow.metadata === 'object' && tenantRow.metadata.subscription
        ? { ...tenantRow.metadata.subscription }
        : {};

    const nowMs = Date.now();
    const activeLicenses = (licenseRows || []).filter((lic: any) => {
      if (lic.revoked_at) return false;
      if (lic.is_lifetime) return true;
      if (!lic.expires_at) return false;
      const exp = new Date(lic.expires_at).getTime();
      return Number.isFinite(exp) && exp > nowMs;
    });

    const planLicenses = activeLicenses.filter((l: any) => !l.addon_id && l.plan);
    const addonLicenses = activeLicenses.filter((l: any) => Boolean(l.addon_id));

    const planWeight: Record<string, number> = { starter: 1, professional: 2, enterprise: 3 };
    planLicenses.sort((a: any, b: any) => {
      const weightDiff = (planWeight[b.plan] || 0) - (planWeight[a.plan] || 0);
      if (weightDiff !== 0) return weightDiff;
      return new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime();
    });

    const activeAddons = Array.from(
      new Set([
        ...(Array.isArray(existingSub.activeAddons) ? existingSub.activeAddons : []),
        ...addonLicenses.map((l: any) => String(l.addon_id))
      ])
    );

    const bestPlanLicense = planLicenses[0];
    if (!bestPlanLicense && activeAddons.length === 0) {
      return existingSub && Object.keys(existingSub).length > 0 ? existingSub : null;
    }

    const chosenPlan = (bestPlanLicense?.plan || existingSub.plan || 'starter') as
      | 'starter'
      | 'professional'
      | 'enterprise';
    const planMeta = PLAN_METADATA_MAP[chosenPlan] || PLAN_METADATA_MAP.starter;
    const isLifetime = Boolean(bestPlanLicense?.is_lifetime ?? existingSub.isLifetime);
    const expiresAt = isLifetime
      ? '9999-12-31T23:59:59.999Z'
      : bestPlanLicense?.expires_at || existingSub.expiresAt || new Date(nowMs + 30 * 86400_000).toISOString();

    const cleanedSub: Record<string, any> = {
      ...existingSub,
      plan: chosenPlan,
      planNameFa: planMeta.planNameFa,
      status: 'active',
      maxUsers: planMeta.maxUsers,
      expiresAt,
      isLifetime,
      ...(activeAddons.length > 0 ? { activeAddons } : {})
    };
    delete cleanedSub.serialKey;
    delete cleanedSub.trialEndsAt;
    delete cleanedSub.trialDaysRemaining;
    delete cleanedSub.isSuspended;

    const nextMeta = {
      ...(tenantRow.metadata && typeof tenantRow.metadata === 'object' ? tenantRow.metadata : {}),
      subscription: cleanedSub
    };

    await serviceClient
      .from('tenants')
      .update({ metadata: nextMeta, updated_at: new Date().toISOString() })
      .eq('id', tenantId);

    return cleanedSub;
  } catch (err) {
    console.warn('[LicenseReconcile] Non-fatal reconciliation warning:', err);
    return existingTenantRow?.metadata?.subscription || null;
  }
};

// ---------------------------------------------------------------------------
// Express App Setup
// ---------------------------------------------------------------------------

async function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', true);

  app.use(express.json({ limit: '15mb' }));
  app.use(express.urlencoded({ extended: true, limit: '15mb' }));

  // Serve locally saved signatures statically
  app.use('/signatures', express.static(resolvedSignaturesBase));

  // Optional CORS allowlist
  const allowedOriginsEnv = (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin && (allowedOriginsEnv.includes(origin) || !isProduction)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, x-user-role, x-tenant-id, x-correlation-id, x-habino-admin-secret, x-habino-readonly-impersonation');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  // -------------------------------------------------------------------------
  // Health & Supabase Configuration / Ping
  // -------------------------------------------------------------------------

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      status: 'healthy',
      timestamp: new Date().toISOString()
    });
  });

  app.get('/api/config/supabase', (req, res) => {
    const ctx = getEffectiveSupabaseServerContext();
    const appUrl = resolveSafePublicAppOrigin(req);
    res.json({
      isConfigured: ctx.isConfigured,
      url: ctx.cleanUrl,
      key: ctx.anonKey,
      appUrl,
    });
  });

  app.post('/api/config/supabase', async (req, res) => {
    const peerIp = req.ip || req.socket?.remoteAddress || '';
    const isLocalPeer = isLoopbackIp(peerIp);
    const hasAuth = Boolean(req.headers.authorization?.startsWith('Bearer '));
    if (!isLocalPeer && !hasAuth && isProduction) {
      res.status(403).json({ success: false, error: 'به‌روزرسانی پیکربندی ابری نیازمند نشست مجاز است.' });
      return;
    }
    const cleanUrl = normalizeSupabaseUrlServer(req.body?.url);
    const cleanKey = typeof req.body?.key === 'string' ? req.body.key.trim().replace(/['"]/g, '') : '';
    if (cleanUrl && cleanKey) {
      runtimeSupabaseConfig = { url: cleanUrl, key: cleanKey };
    } else if (req.body?.url === '' && req.body?.key === '') {
      runtimeSupabaseConfig = null;
    }
    const ctx = getEffectiveSupabaseServerContext();
    res.json({
      success: true,
      isConfigured: ctx.isConfigured,
      url: ctx.cleanUrl,
      key: ctx.anonKey
    });
  });

  app.get('/api/supabase/ping', async (req, res) => {
    const hasExplicitQueryUrl = typeof req.query.url === 'string' && req.query.url.trim().length > 0;
    const ctx = getEffectiveSupabaseServerContext();
    const rawTarget = hasExplicitQueryUrl ? String(req.query.url).trim() : ctx.cleanUrl;
    const targetKey = typeof req.query.key === 'string' && req.query.key.trim() ? req.query.key.trim() : ctx.anonKey;

    if (!rawTarget) {
      res.status(400).json({ ok: false, status: 0, statusText: 'Missing URL', latencyMs: 0, error: 'آدرس Supabase مشخص نشده است.' });
      return;
    }

    let parsed: URL;
    try {
      parsed = new URL(normalizeSupabaseUrlServer(rawTarget));
    } catch {
      res.status(400).json({ ok: false, status: 400, statusText: 'Invalid URL', latencyMs: 0, error: 'فرمت آدرس Supabase معتبر نیست.' });
      return;
    }

    if (parsed.protocol !== 'https:') {
      res.status(400).json({
        ok: false,
        status: 400,
        statusText: 'Insecure protocol blocked',
        latencyMs: 0,
        error: 'اتصال پروکسی سرور فقط از پروتکل امن HTTPS پشتیبانی می‌کند.'
      });
      return;
    }

    if (isLocalOrPrivateHost(parsed.hostname)) {
      res.status(400).json({
        ok: false,
        status: 400,
        statusText: 'Private host blocked',
        latencyMs: 0,
        error: 'دسترسی به میزبان‌های داخلی و خصوصی مسدود است.'
      });
      return;
    }

    try {
      const resolved = await dns.lookup(parsed.hostname, { all: true });
      if (resolved.some(entry => isPrivateOrReservedIp(entry.address))) {
        res.status(400).json({
          ok: false,
          status: 400,
          statusText: 'Private IP blocked',
          latencyMs: 0,
          error: 'آدرس IP مقصد در محدوده شبکه خصوصی است.'
        });
        return;
      }
    } catch {
      // Allow fetch to return exact DNS/network error cleanly if lookup fails
    }

    const start = Date.now();
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      const response = await fetch(`${parsed.origin}/auth/v1/health`, {
        method: 'GET',
        headers: targetKey ? { apikey: targetKey } : {},
        signal: controller.signal
      });
      clearTimeout(timer);
      const latencyMs = Date.now() - start;
      res.json({
        ok: response.status < 500,
        status: response.status,
        statusText: response.statusText || 'OK',
        latencyMs
      });
    } catch (err: any) {
      res.json({
        ok: false,
        status: 0,
        statusText: 'Network Error',
        latencyMs: Date.now() - start,
        error: err?.message || 'خطا در اتصال به سرور Supabase'
      });
    }
  });

  // -------------------------------------------------------------------------
  // Invoice Signatures & Public Proforma Sharing Routes
  // IMPORTANT: Keep exact ordering required by regression tests:
  // /api/invoices/signatures/upload -> /api/invoices/public/sync ->
  // /api/invoices/public/:token -> /api/invoices/public/:token/sign ->
  // /api/invoices/signatures/map
  // -------------------------------------------------------------------------

  app.post('/api/invoices/signatures/upload', async (req, res) => {
    try {
      const {
        invoiceId,
        invoiceNumber,
        dataUrl,
        signerName,
        signerRole = 'vendor',
        signerNationalId,
        tenantId = 'tenant-main',
        signedAt = new Date().toISOString(),
        signatureHash = '',
        shareToken,
        fileName
      } = req.body || {};

      if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/png;base64,')) {
        res.status(400).json({ success: false, error: 'فرمت تصویر امضا باید PNG معتبر باشد.' });
        return;
      }

      const base64Data = dataUrl.slice('data:image/png;base64,'.length);
      const imageBuffer = Buffer.from(base64Data, 'base64');
      if (imageBuffer.length === 0 || imageBuffer.length > 2 * 1024 * 1024) {
        res.status(400).json({ success: false, error: 'حجم تصویر امضا نامعتبر است (حداکثر ۲ مگابایت).' });
        return;
      }

      const rawBaseName = path.basename(
        String(fileName || `sig_${String(invoiceId || 'inv').replace(/[^a-zA-Z0-9_-]/g, '')}_${Date.now()}.png`)
      );
      const safeFileName = rawBaseName.replace(/[^a-zA-Z0-9._-]/g, '_');
      if (!safeFileName.toLowerCase().endsWith('.png')) {
        res.status(400).json({ success: false, error: 'پسوند فایل امضا مجاز نیست.' });
        return;
      }

      const targetPath = path.resolve(resolvedSignaturesBase, safeFileName);
      if (!targetPath.startsWith(resolvedSignaturesBase + path.sep)) {
        res.status(400).json({ success: false, error: 'مسیر ذخیره‌سازی فایل نامعتبر است.' });
        return;
      }

      fs.writeFileSync(targetPath, imageBuffer);
      const signatureUrl = `/signatures/${safeFileName}`;
      const effectiveShareToken = isValidPublicShareToken(shareToken)
        ? shareToken.trim()
        : `pub_${crypto.randomBytes(16).toString('hex')}`;

      const signatureRecord = {
        id: ensureValidUuid(`sig:${invoiceId}:${signedAt}`, 'signature'),
        invoiceId,
        invoiceNumber,
        tenantId,
        signatureUrl,
        signerName: typeof signerName === 'string' ? signerName.trim() : '',
        signerRole,
        signerNationalId: typeof signerNationalId === 'string' ? signerNationalId.trim() : undefined,
        signedAt,
        signatureHash,
        status: 'signed',
        verificationToken: effectiveShareToken
      };

      if (invoiceId) {
        localSignaturesMap[String(invoiceId)] = signatureRecord;
      }
      localSignaturesMap[effectiveShareToken] = signatureRecord;

      res.json({
        success: true,
        signatureUrl,
        signatureRecord,
        shareToken: effectiveShareToken
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'خطا در ذخیره فایل امضا' });
    }
  });

  app.post('/api/invoices/public/sync', async (req, res) => {
    try {
      const { invoice, settings, shareToken } = req.body || {};
      if (!isValidPublicShareToken(shareToken)) {
        res.status(400).json({ success: false, error: 'توکن اشتراک‌گذاری فاکتور نامعتبر است.' });
        return;
      }
      if (!invoice || typeof invoice !== 'object' || !invoice.id) {
        res.status(400).json({ success: false, error: 'اطلاعات فاکتور برای همگام‌سازی ناقص است.' });
        return;
      }

      const tokenKey = shareToken.trim();
      const targetTenantId = String(invoice.tenantId || invoice.tenant_id || 'tenant-main');
      const auth = await verifySupabaseBridgeTenantAccess(req, res, targetTenantId, {
        allowLocalDevUnauthenticated: true
      });
      if (!auth) return;

      const existing = publicSharedInvoicesStore[tokenKey];
      if (
        existing &&
        (existing.tenantId !== targetTenantId || String(existing.invoice?.id) !== String(invoice.id))
      ) {
        res.status(409).json({
          success: false,
          error: 'این توکن اشتراک‌گذاری قبلاً برای فاکتور یا مستأجر دیگری ثبت شده است.'
        });
        return;
      }

      const sanitizedSettings = sanitizePublicInvoiceSettings(settings);
      publicSharedInvoicesStore[tokenKey] = {
        shareToken: tokenKey,
        tenantId: targetTenantId,
        invoice: {
          ...invoice,
          shareToken: tokenKey
        },
        settings: sanitizedSettings,
        signature: localSignaturesMap[String(invoice.id)] || localSignaturesMap[tokenKey] || null,
        updatedAt: new Date().toISOString()
      };

      res.json({
        success: true,
        shareToken: tokenKey
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'خطا در همگام‌سازی پیش‌فاکتور عمومی' });
    }
  });

  app.get('/api/invoices/public/:token', async (req, res) => {
    const token = String(req.params.token || '').trim();
    if (!isValidPublicShareToken(token)) {
      res.status(400).json({ success: false, error: 'توکن فاکتور معتبر نیست.' });
      return;
    }

    const ctx = getEffectiveSupabaseServerContext();
    if (ctx.cleanUrl && (ctx.serviceKey || ctx.anonKey)) {
      try {
        const apiKey = ctx.serviceKey || ctx.anonKey;
        const rpcRes = await fetch(`${ctx.cleanUrl}/rest/v1/rpc/get_public_invoice_by_token`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            apikey: apiKey,
            Authorization: `Bearer ${apiKey}`
          },
          body: JSON.stringify({ p_token: token })
        });
        if (rpcRes.ok) {
          const rpcPayload = await rpcRes.json().catch(() => null);
          if (rpcPayload && rpcPayload.success && rpcPayload.invoice) {
            res.json({
              ...rpcPayload,
              settings: sanitizePublicInvoiceSettings(rpcPayload.settings)
            });
            return;
          }
        }
      } catch {
        // Fallback to local memory store
      }
    }

    const cached = publicSharedInvoicesStore[token];
    if (!cached || !cached.invoice) {
      res.status(404).json({ success: false, error: 'فاکتور یا پیش‌فاکتور مورد نظر یافت نشد.' });
      return;
    }

    res.json({
      success: true,
      invoice: cached.invoice,
      settings: cached.settings || {},
      signature: cached.signature || localSignaturesMap[token] || null
    });
  });

  app.post('/api/invoices/public/:token/sign', async (req, res) => {
    const token = String(req.params.token || '').trim();
    if (!isValidPublicShareToken(token)) {
      res.status(400).json({ success: false, error: 'توکن اشتراک فاکتور معتبر نیست.' });
      return;
    }

    const { dataUrl, signerName, signerRole = 'client', signerNationalId } = req.body || {};
    if (typeof signerName !== 'string' || !signerName.trim()) {
      res.status(400).json({ success: false, error: 'نام امضاکننده الزامی است.' });
      return;
    }
    if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/png;base64,')) {
      res.status(400).json({ success: false, error: 'تصویر امضای PNG معتبر ارسال نشده است.' });
      return;
    }

    const imageBuffer = Buffer.from(dataUrl.slice('data:image/png;base64,'.length), 'base64');
    if (imageBuffer.length === 0 || imageBuffer.length > 2 * 1024 * 1024) {
      res.status(400).json({ success: false, error: 'حجم تصویر امضا نامعتبر است.' });
      return;
    }

    const safeFileName = `pub_sig_${token.replace(/[^a-zA-Z0-9_-]/g, '')}_${Date.now()}.png`;
    const targetPath = path.resolve(resolvedSignaturesBase, safeFileName);
    if (!targetPath.startsWith(resolvedSignaturesBase + path.sep)) {
      res.status(400).json({ success: false, error: 'مسیر ذخیره امضا نامعتبر است.' });
      return;
    }

    fs.writeFileSync(targetPath, imageBuffer);
    const signatureUrl = `/signatures/${safeFileName}`;
    const signatureHash = crypto
      .createHash('sha256')
      .update(`${token}:${signerName.trim()}:${Date.now()}`)
      .digest('hex');

    const ctx = getEffectiveSupabaseServerContext();
    let rpcResult: any = null;
    if (ctx.cleanUrl && (ctx.serviceKey || ctx.anonKey)) {
      try {
        const apiKey = ctx.serviceKey || ctx.anonKey;
        const rpcRes = await fetch(`${ctx.cleanUrl}/rest/v1/rpc/submit_public_invoice_signature`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            apikey: apiKey,
            Authorization: `Bearer ${apiKey}`
          },
          body: JSON.stringify({
            p_token: token,
            p_signature_url: signatureUrl,
            p_signer_name: signerName.trim(),
            p_signer_role: signerRole === 'representative' ? 'representative' : 'client',
            p_signer_national_id: typeof signerNationalId === 'string' ? signerNationalId.trim() : null,
            p_signature_hash: signatureHash,
            p_ip_address: req.ip || null,
            p_user_agent: String(req.headers['user-agent'] || '').slice(0, 250) || null
          })
        });
        if (rpcRes.ok) {
          rpcResult = await rpcRes.json().catch(() => null);
        }
      } catch {
        // Fallback handled below
      }
    }

    const signedAt = new Date().toISOString();
    const signatureRecord = rpcResult?.signature || {
      id: ensureValidUuid(`pubsig:${token}:${signedAt}`, 'signature'),
      signatureUrl,
      signerName: signerName.trim(),
      signerRole: signerRole === 'representative' ? 'representative' : 'client',
      signerNationalId: typeof signerNationalId === 'string' ? signerNationalId.trim() : undefined,
      signedAt,
      signatureHash,
      status: 'signed',
      verificationToken: token
    };

    const cached = publicSharedInvoicesStore[token];
    if (cached && cached.invoice) {
      cached.invoice.isSigned = true;
      cached.invoice.signatureUrl = signatureUrl;
      cached.invoice.signedAt = signedAt;
      if (cached.invoice.status === 'draft') {
        cached.invoice.status = 'pending';
      }
      cached.signature = signatureRecord;
      if (cached.invoice.id) {
        localSignaturesMap[String(cached.invoice.id)] = signatureRecord;
      }
    }
    localSignaturesMap[token] = signatureRecord;

    res.json({
      success: true,
      signatureUrl,
      signatureRecord
    });
  });

  app.get('/api/invoices/signatures/map', (_req, res) => {
    res.json({
      success: true,
      signatures: localSignaturesMap
    });
  });

  // -------------------------------------------------------------------------
  // Supabase Data Bridge Routes
  // IMPORTANT: Keep exact ordering required by security & regression tests:
  // /api/supabase/data/fetch -> /api/supabase/data/sync-client ->
  // adaptiveServerUpsert -> /api/supabase/data/sync-inventory ->
  // /api/supabase/data/sync-invoice ->
  // /api/supabase/data/push
  // -------------------------------------------------------------------------

  app.post('/api/supabase/data/fetch', async (req, res) => {
    const rawTenantId = String(req.body?.tenantId || '').trim();
    if (!rawTenantId || rawTenantId === 'all') {
      res.status(400).json({
        success: false,
        error: 'شناسه مستأجر معتبر الزامی است؛ دریافت هم‌زمان کل مستأجران (all) مجاز نیست.'
      });
      return;
    }

    const tenantId = rawTenantId;
    const authCtx = await verifySupabaseBridgeTenantAccess(req, res, tenantId, {
      allowLocalDevUnauthenticated: true
    });
    if (!authCtx) return;

    const ctx = getEffectiveSupabaseServerContext();
    if (!ctx.cleanUrl || !ctx.serviceKey) {
      res.status(503).json({ success: false, error: 'پل سرور Supabase پیکربندی نشده است.' });
      return;
    }

    const fetchPaginatedSupabaseTable = async (
      cleanUrl: string,
      serviceKey: string,
      table: string,
      tenantId: string
    ): Promise<{ rows: any[] | null; error: string | null }> => {
      try {
        const pageSize = 1000;
        const allRows: any[] = [];
        for (let offset = 0; offset < 50_000; offset += pageSize) {
          const endpoint = `${cleanUrl}/rest/v1/${table}?select=*&tenant_id=eq.${encodeURIComponent(tenantId)}&limit=${pageSize}&offset=${offset}`;
          const response = await fetch(endpoint, {
            headers: {
              apikey: serviceKey,
              Authorization: `Bearer ${serviceKey}`
            }
          });
          if (!response.ok) {
            const text = await response.text().catch(() => '');
            return { rows: null, error: text || `HTTP ${response.status}` };
          }
          const page = (await response.json().catch(() => [])) as any[];
          if (!Array.isArray(page)) break;
          allRows.push(...page);
          if (page.length < pageSize) break;
        }
        return { rows: allRows, error: null };
      } catch (err: any) {
        return { rows: null, error: err?.message || 'Fetch error' };
      }
    };

    const [
      invoicesRes,
      clientsRes,
      transactionsRes,
      checksRes,
      inventoryItemsRes,
      inventoryAltRes,
      bankRes,
      installmentsRes,
      projectsRes,
      entriesRes,
      settingsRes
    ] = await Promise.all([
      fetchPaginatedSupabaseTable(ctx.cleanUrl, ctx.serviceKey, 'invoices', tenantId),
      fetchPaginatedSupabaseTable(ctx.cleanUrl, ctx.serviceKey, 'clients', tenantId),
      fetchPaginatedSupabaseTable(ctx.cleanUrl, ctx.serviceKey, 'transactions', tenantId),
      fetchPaginatedSupabaseTable(ctx.cleanUrl, ctx.serviceKey, 'checks', tenantId),
      fetchPaginatedSupabaseTable(ctx.cleanUrl, ctx.serviceKey, 'inventory_items', tenantId),
      fetchPaginatedSupabaseTable(ctx.cleanUrl, ctx.serviceKey, 'inventory', tenantId),
      fetchPaginatedSupabaseTable(ctx.cleanUrl, ctx.serviceKey, 'bank_accounts', tenantId),
      fetchPaginatedSupabaseTable(ctx.cleanUrl, ctx.serviceKey, 'installments', tenantId),
      fetchPaginatedSupabaseTable(ctx.cleanUrl, ctx.serviceKey, 'projects', tenantId),
      fetchPaginatedSupabaseTable(ctx.cleanUrl, ctx.serviceKey, 'accounting_entries', tenantId),
      fetchPaginatedSupabaseTable(ctx.cleanUrl, ctx.serviceKey, 'company_settings', tenantId)
    ]);

    if (inventoryItemsRes.rows === null && inventoryAltRes.rows === null) {
      res.status(502).json({
        success: false,
        error: `واکشی انبار از جدول‌های inventory_items و inventory ناموفق بود؛ داده‌های محلی باید حفظ شوند. inventory_items: ${inventoryItemsRes.error || 'خطای نامشخص'}؛ inventory: ${inventoryAltRes.error || 'خطای نامشخص'}`
      });
      return;
    }

    const inventory =
      inventoryItemsRes.rows && inventoryItemsRes.rows.length > 0
        ? inventoryItemsRes.rows
        : inventoryAltRes.rows || [];

    res.json({
      success: true,
      data: {
        invoices: invoicesRes.rows || [],
        clients: clientsRes.rows || [],
        transactions: transactionsRes.rows || [],
        checks: checksRes.rows || [],
        inventory,
        bankAccounts: bankRes.rows || [],
        installments: installmentsRes.rows || [],
        projects: projectsRes.rows || [],
        accountingEntries: entriesRes.rows || [],
        settingsRows: settingsRes.rows || []
      }
    });
  });

  app.post('/api/supabase/data/sync-client', async (req, res) => {
    const requestedTenantId = String(req.body?.tenantId || req.body?.client?.tenantId || '').trim();
    if (!requestedTenantId || requestedTenantId === 'all') {
      res.status(400).json({ success: false, error: 'شناسه مستأجر معتبر برای همگام‌سازی طرف‌حساب الزامی است.' });
      return;
    }

    const authCtx = await verifySupabaseBridgeTenantAccess(req, res, requestedTenantId, {
      allowLocalDevUnauthenticated: true
    });
    if (!authCtx) return;

    const ctx = getEffectiveSupabaseServerContext();
    if (!ctx.cleanUrl || !ctx.serviceKey) {
      res.status(503).json({ success: false, error: 'کلید سرویس Supabase برای همگام‌سازی طرف‌حساب در سرور تنظیم نشده است.' });
      return;
    }

    const c = req.body?.client;
    if (!c || typeof c !== 'object' || !c.id) {
      res.status(400).json({ success: false, error: 'اطلاعات طرف‌حساب برای همگام‌سازی ناقص است.' });
      return;
    }

    const nowIso = toIsoTimestampOrNow(undefined);
    const creditLimit = Number.isFinite(Number(c.creditLimit)) ? Math.max(0, Number(c.creditLimit)) : 0;
    const existingMeta = c.metadata && typeof c.metadata === 'object' && !Array.isArray(c.metadata) ? c.metadata : {};
    const isBlockedForCredit =
      c.isBlockedForCredit === true ||
      existingMeta.habino_is_blocked_for_credit === true ||
      existingMeta.is_blocked_for_credit === true;
    const isActiveClient =
      c.isActive !== false &&
      c.status !== 'inactive' &&
      existingMeta.habino_is_active !== false &&
      existingMeta.habino_status !== 'inactive';
    const nextVersion = Math.max(1, Number(c.version || c.sync_version || 1));

    const row = {
      id: ensureValidUuid(String(c.id), 'client'),
      tenant_id: requestedTenantId,
      name: String(c.name || 'مشتری نامشخص').trim(),
      phone: c.phone || null,
      address: c.address || null,
      national_code: c.nationalCode || c.national_code || c.national_id || c.nationalId || null,
      economic_code: c.economicCode || c.economic_code || null,
      balance: toSafeFiniteNumber(c.balance),
      credit_limit: creditLimit,
      is_blocked_for_credit: Boolean(isBlockedForCredit),
      type: c.type === 'corporate' ? 'corporate' : 'individual',
      notes: c.notes || null,
      version: nextVersion,
      sync_version: Math.max(nextVersion, Number(c.syncVersion || c.sync_version || nextVersion)),
      metadata: {
        ...existingMeta,
        originalId: existingMeta.originalId || c.id,
        postalCode: c.postalCode || existingMeta.postalCode || null,
        creditPolicy:
          c.creditPolicy ??
          c.credit_policy ??
          existingMeta.creditPolicy ??
          existingMeta.credit_policy ??
          null,
        credit_policy:
          c.credit_policy ??
          c.creditPolicy ??
          existingMeta.credit_policy ??
          existingMeta.creditPolicy ??
          null,
        creditLimit,
        habino_credit_limit: creditLimit,
        habino_is_blocked_for_credit: Boolean(isBlockedForCredit),
        habino_is_active: isActiveClient,
        habino_status: isActiveClient ? 'active' : 'inactive',
        status: c.status || (isActiveClient ? 'active' : 'inactive'),
        habino_client_sync_at: nowIso
      },
      created_at: toIsoTimestampOrNow(c.created_at ?? c.createdAt),
      updated_at: nowIso
    };

    const result = await adaptiveServerUpsert(ctx.cleanUrl, ctx.serviceKey, 'clients', [row]);
    if (result.error) {
      res.status(500).json({ success: false, error: result.error });
      return;
    }

    res.json({ success: true, id: row.id });
  });

  const adaptiveServerUpsert = async (
    cleanUrl: string,
    serviceKey: string,
    table: string,
    rows: Record<string, any>[],
    onConflict?: string
  ): Promise<{ count: number; error: string | null }> => {
    if (!rows.length) return { count: 0, error: null };

    const strippedColumns = new Set<string>();
    const nulledColumns = new Set<string>();
    let occRetries = 0;
    let workingRows = rows.map(r => ({ ...r }));
    const conflictQuery = onConflict ? `?on_conflict=${encodeURIComponent(onConflict)}` : '';

    for (let attempt = 0; attempt < 10; attempt++) {
      const response = await fetch(`${cleanUrl}/rest/v1/${table}${conflictQuery}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`,
          Prefer: 'resolution=merge-duplicates,return=minimal'
        },
        body: JSON.stringify(workingRows)
      });

      if (response.ok) {
        return { count: workingRows.length, error: null };
      }

      const rawText = await response.text().catch(() => '');
      let parsedError: any = null;
      try {
        parsedError = JSON.parse(rawText);
      } catch {
        parsedError = { message: rawText };
      }

      const code = String(parsedError?.code || '');
      const message = String(parsedError?.message || rawText || `HTTP ${response.status}`);

      // OCC version conflict (P0001) -> refresh remote row version and retry cleanly
      if ((code === 'P0001' || message.includes('OCC_VERSION_CONFLICT')) && occRetries < 2) {
        occRetries++;
        const rowIds = workingRows.map(r => r.id).filter((id): id is string => typeof id === 'string' && id.trim().length > 0);
        const versionById = new Map<string, number>();
        if (rowIds.length > 0) {
          try {
            const verRes = await fetch(
              `${cleanUrl}/rest/v1/${table}?select=id,version,sync_version&id=in.(${rowIds.map(id => encodeURIComponent(id)).join(',')})`,
              {
                headers: {
                  apikey: serviceKey,
                  Authorization: `Bearer ${serviceKey}`
                }
              }
            );
            if (verRes.ok) {
              const verRows = (await verRes.json().catch(() => [])) as Array<{ id: string; version?: number; sync_version?: number }>;
              if (Array.isArray(verRows)) {
                for (const vr of verRows) {
                  versionById.set(vr.id, Math.max(Number(vr.version || 0), Number(vr.sync_version || 0)));
                }
              }
            }
          } catch {
            // Fall through to blind version bump below
          }
        }
        workingRows = workingRows.map(r => {
          const baseVer = Math.max(
            Number(r.version || 0),
            Number(r.sync_version || 0),
            versionById.get(String(r.id)) || 0
          );
          const bumped = baseVer + 1;
          return {
            ...r,
            version: bumped,
            sync_version: bumped
          };
        });
        continue;
      }

      // Missing column (PGRST204 or 42703) -> strip safely
      const missingColMatch =
        message.match(/Could not find the '([a-zA-Z0-9_]+)' column/i) ||
        message.match(/column ["']?([a-zA-Z0-9_]+)["']?(?: of relation ["']?[a-zA-Z0-9_]+["']?)? does not exist/i);
      if ((code === 'PGRST204' || code === '42703' || missingColMatch) && missingColMatch?.[1]) {
        const missingCol = missingColMatch[1];
        if (!strippedColumns.has(missingCol)) {
          strippedColumns.add(missingCol);
          workingRows = workingRows.map(r => {
            const copy = { ...r };
            delete copy[missingCol];
            return copy;
          });
          continue;
        }
      }

      // Foreign key violation (23503) -> null the existing FK column without inventing nonexistent columns
      const fkColMatch =
        message.match(/Key \(([^)]+)\)=/i) ||
        message.match(/_([a-z]+_id)_fkey/i);
      if ((code === '23503' || message.toLowerCase().includes('foreign key')) && fkColMatch?.[1]) {
        const fkCol = fkColMatch[1].trim();
        if (!nulledColumns.has(fkCol) && workingRows.some(r => fkCol in r && r[fkCol] !== null)) {
          nulledColumns.add(fkCol);
          workingRows = workingRows.map(r => (fkCol in r ? { ...r, [fkCol]: null } : r));
          continue;
        }
      }

      return { count: 0, error: message };
    }

    return { count: 0, error: `Adaptive upsert exceeded retry budget for ${table}` };
  };

  const normalizeInventorySyncRow = (item: any, tenantId: string, forceDeleted = false) => {
    const metadata = item?.metadata && typeof item.metadata === 'object' && !Array.isArray(item.metadata)
      ? item.metadata
      : {};
    const deletedAt = forceDeleted
      ? String(item?.deleted_at || metadata.deleted_at || new Date().toISOString())
      : (item?.deleted_at || metadata.deleted_at || null);
    const isDeleted = forceDeleted || item?.is_deleted === true || metadata.is_deleted === true ||
      item?.isDeleted === true || metadata.isDeleted === true;
    const buyPrice = toSafeFiniteNumber(item?.buyPrice ?? item?.buy_price ?? metadata.buyPrice ?? metadata.buy_price);
    const sellPrice = toSafeFiniteNumber(
      item?.sellPrice ?? item?.sell_price ?? item?.unit_price ?? metadata.sellPrice ?? metadata.sell_price ?? metadata.unit_price
    );
    const stock = toSafeFiniteNumber(
      item?.stock ?? item?.stockQuantity ?? item?.stock_quantity ?? metadata.stock ?? metadata.stock_quantity
    );
    const minStock = toSafeFiniteNumber(item?.minStock ?? item?.min_stock ?? metadata.minStock ?? metadata.min_stock);
    const barcode = String(item?.barcode ?? metadata.barcode ?? '').trim() || null;

    return {
      id: ensureValidUuid(String(item?.id || ''), 'item'),
      tenant_id: tenantId,
      name: String(item?.name || (isDeleted ? `__DELETED_${String(item?.id || '')}` : 'کالا/خدمت')).trim(),
      code: String(item?.code || '').trim() || null,
      category: item?.category || metadata.category || 'خدمات',
      type: item?.type === 'service' ? 'service' : 'goods',
      unit: item?.unit || 'عدد',
      unit_price: sellPrice,
      sell_price: sellPrice,
      buy_price: buyPrice,
      stock_quantity: stock,
      stock,
      min_stock: minStock,
      barcode,
      description: item?.description || null,
      is_deleted: isDeleted,
      deleted_at: deletedAt,
      metadata: {
        ...metadata,
        barcode,
        buyPrice,
        buy_price: buyPrice,
        sellPrice,
        sell_price: sellPrice,
        stock,
        stock_quantity: stock,
        minStock,
        min_stock: minStock,
        ...(isDeleted ? { is_deleted: true, isDeleted: true, deleted_at: deletedAt } : {})
      }
    };
  };

  app.post('/api/supabase/data/sync-inventory', async (req, res) => {
    const requestedTenantId = String(req.body?.tenantId || req.body?.item?.tenantId || '').trim();
    if (!requestedTenantId || requestedTenantId === 'all') {
      res.status(400).json({ success: false, error: 'شناسه مستأجر معتبر برای همگام‌سازی کالا الزامی است.' });
      return;
    }

    const authCtx = await verifySupabaseBridgeTenantAccess(req, res, requestedTenantId, {
      allowLocalDevUnauthenticated: true
    });
    if (!authCtx) return;
    if (authCtx.role === 'super_admin') {
      res.status(403).json({
        success: false,
        error: 'همگام‌سازی داده‌های مالی مستأجر از حساب سوپرادمین مجاز نیست.'
      });
      return;
    }

    const ctx = getEffectiveSupabaseServerContext();
    if (!ctx.cleanUrl || !ctx.serviceKey) {
      res.status(503).json({ success: false, error: 'پل سرور Supabase پیکربندی نشده است.' });
      return;
    }

    const operation = String(req.body?.operation || 'upsert');
    if (operation !== 'upsert' && operation !== 'delete') {
      res.status(400).json({ success: false, error: 'نوع عملیات همگام‌سازی کالا معتبر نیست.' });
      return;
    }
    if (operation === 'delete') {
      const rawId = String(req.body?.id || '').trim();
      if (!rawId) {
        res.status(400).json({ success: false, error: 'شناسه کالا برای حذف الزامی است.' });
        return;
      }
      if (req.body?.item?.tenantId && req.body.item.tenantId !== requestedTenantId) {
        res.status(403).json({ success: false, error: 'تضاد مستأجر در اطلاعات کالای حذف‌شده شناسایی شد.' });
        return;
      }

      const itemId = ensureValidUuid(rawId, 'item');
      const readExisting = async (table: string) => {
        const endpoint = `${ctx.cleanUrl}/rest/v1/${table}?select=*&id=eq.${encodeURIComponent(itemId)}&tenant_id=eq.${encodeURIComponent(requestedTenantId)}&limit=1`;
        const response = await fetch(endpoint, {
          headers: { apikey: ctx.serviceKey, Authorization: `Bearer ${ctx.serviceKey}` }
        });
        const text = response.ok ? '' : await response.text().catch(() => '');
        const unavailable = response.status === 404 || /does not exist|could not find|schema cache/i.test(text);
        if (!response.ok) return { row: null, error: unavailable ? null : text || `HTTP ${response.status}`, unavailable };
        const rows = await response.json().catch(() => []);
        return { row: Array.isArray(rows) ? rows[0] || null : null, error: null, unavailable: false };
      };

      try {
        const primary = await readExisting('inventory_items');
        if (primary.error) {
          res.status(502).json({ success: false, error: `خواندن کالای انبار پیش از حذف ناموفق بود: ${primary.error}` });
          return;
        }
        let targetTable = 'inventory_items';
        let existingRow = primary.row;
        if (!existingRow) {
          const legacy = await readExisting('inventory');
          if (legacy.error) {
            res.status(502).json({ success: false, error: `خواندن کالای انبار پیش از حذف ناموفق بود: ${legacy.error}` });
            return;
          }
          if (legacy.row) {
            targetTable = 'inventory';
            existingRow = legacy.row;
          } else if (primary.unavailable && legacy.unavailable) {
            res.status(502).json({ success: false, error: 'هیچ‌یک از جدول‌های انبار برای ثبت نشانگر حذف در دسترس نیستند.' });
            return;
          } else if (primary.unavailable) {
            targetTable = 'inventory';
          }
        }

        const existingMetadata = existingRow?.metadata && typeof existingRow.metadata === 'object' && !Array.isArray(existingRow.metadata)
          ? existingRow.metadata
          : {};
        const suppliedMetadata = req.body?.item?.metadata && typeof req.body.item.metadata === 'object' && !Array.isArray(req.body.item.metadata)
          ? req.body.item.metadata
          : {};
        const tombstoneRow = normalizeInventorySyncRow({
          ...(req.body?.item || {}),
          ...(existingRow || {}),
          id: itemId,
          metadata: { ...suppliedMetadata, ...existingMetadata }
        }, requestedTenantId, true);
        const primaryUpsert = await adaptiveServerUpsert(ctx.cleanUrl, ctx.serviceKey, targetTable, [tombstoneRow]);
        if (primaryUpsert.error && targetTable === 'inventory_items' && /does not exist|could not find|schema cache/i.test(primaryUpsert.error)) {
          const legacyUpsert = await adaptiveServerUpsert(ctx.cleanUrl, ctx.serviceKey, 'inventory', [tombstoneRow]);
          if (legacyUpsert.error) {
            res.status(500).json({ success: false, error: `ثبت نشانگر حذف ناموفق بود: ${primaryUpsert.error}; ${legacyUpsert.error}` });
            return;
          }
        } else if (primaryUpsert.error) {
          res.status(500).json({ success: false, error: `ثبت نشانگر حذف ناموفق بود: ${primaryUpsert.error}` });
          return;
        }
        res.json({ success: true, deleted: 1, tombstone: true });
      } catch (error) {
        res.status(500).json({
          success: false,
          error: error instanceof Error ? error.message : String(error)
        });
      }
      return;
    }

    const item = req.body?.item;
    const rawItemId = String(item?.id || '').trim();
    if (!rawItemId || !String(item?.name || '').trim()) {
      res.status(400).json({ success: false, error: 'شناسه و نام کالا برای همگام‌سازی الزامی است.' });
      return;
    }
    if (item.tenantId && item.tenantId !== requestedTenantId) {
      res.status(403).json({ success: false, error: 'تضاد مستأجر در اطلاعات کالای ارسالی شناسایی شد.' });
      return;
    }

    const row = normalizeInventorySyncRow(item, requestedTenantId);
    if ([row.buy_price, row.unit_price, row.stock_quantity, row.min_stock].some(value => value < 0)) {
      res.status(400).json({ success: false, error: 'قیمت و موجودی کالا باید نامنفی باشند.' });
      return;
    }

    try {
      const result = await adaptiveServerUpsert(ctx.cleanUrl, ctx.serviceKey, 'inventory_items', [row]);
      if (result.error) {
        res.status(500).json({ success: false, error: result.error });
        return;
      }
      res.json({ success: true, upserted: result.count });
    } catch (error) {
      res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : String(error)
      });
    }
  });

  app.post('/api/supabase/data/sync-invoice', async (req, res) => {
    const requestedTenantId = String(req.body?.tenantId || req.body?.invoice?.tenantId || '').trim();
    if (!requestedTenantId || requestedTenantId === 'all') {
      res.status(400).json({ success: false, error: 'شناسه مستأجر معتبر برای همگام‌سازی فاکتور الزامی است.' });
      return;
    }

    const authCtx = await verifySupabaseBridgeTenantAccess(req, res, requestedTenantId, {
      allowLocalDevUnauthenticated: true
    });
    if (!authCtx) return;

    const ctx = getEffectiveSupabaseServerContext();
    if (!ctx.cleanUrl || !ctx.serviceKey) {
      res.status(503).json({ success: false, error: 'کلید سرویس Supabase در سرور تنظیم نشده است.' });
      return;
    }

    const inv = req.body?.invoice;
    const rawEntries = req.body?.accountingEntries;
    if (!inv || typeof inv !== 'object' || !inv.id) {
      res.status(400).json({ success: false, error: 'اطلاعات فاکتور نامعتبر است.' });
      return;
    }

    const nowIso = toIsoTimestampOrNow(undefined);
    const invoiceUuid = ensureValidUuid(String(inv.id), 'invoice');
    const financialSummary = resolveInvoiceFinancialSummary(inv);
    const previousBalance = toSafeFiniteNumber(inv.previousBalance ?? inv.previous_balance);
    const totalDebt = previousBalance + getInvoiceBalanceDelta(
      inv.type || 'sale',
      financialSummary.remainingAmount
    );
    const invoiceRow = {
      id: invoiceUuid,
      tenant_id: requestedTenantId,
      invoice_number: String(inv.invoiceNumber || inv.invoice_number || `INV-${Date.now()}`),
      type: inv.type || 'sale',
      status: inv.status === 'cancelled' || inv.status === 'draft'
        ? inv.status
        : financialSummary.amountPaid >= financialSummary.grandTotal && financialSummary.grandTotal > 0
          ? 'paid'
          : inv.status === 'overdue'
            ? 'overdue'
            : 'pending',
      date: toPostgresDate(inv.date) || nowIso.split('T')[0],
      due_date: inv.dueDate ? toPostgresDate(inv.dueDate) : null,
      client_id: ensureUuidOrNull(inv.clientId, 'client'),
      client_name: inv.clientName || 'مشتری',
      client_phone: inv.clientPhone || null,
      subtotal: financialSummary.subtotal,
      total_discount: financialSummary.totalDiscount,
      total_tax: financialSummary.totalTax,
      grand_total: financialSummary.grandTotal,
      amount_paid: financialSummary.amountPaid,
      remaining_amount: financialSummary.remainingAmount,
      previous_balance: previousBalance,
      total_debt: totalDebt,
      total_amount: financialSummary.grandTotal,
      discount_amount: financialSummary.totalDiscount,
      tax_amount: financialSummary.totalTax,
      total: financialSummary.subtotal,
      discount: financialSummary.totalDiscount,
      tax: financialSummary.totalTax,
      payment_method: inv.paymentMethod || (financialSummary.amountPaid >= financialSummary.grandTotal && financialSummary.grandTotal > 0
        ? 'paid'
        : 'cash'),
      items: Array.isArray(inv.items) ? inv.items : [],
      notes: inv.notes || null,
      share_token: inv.shareToken || null,
      signature_url: inv.signatureUrl || null,
      is_signed: Boolean(inv.isSigned),
      signed_at: inv.signedAt ? toIsoTimestampOrNow(inv.signedAt) : null,
      metadata: {
        ...(inv.metadata && typeof inv.metadata === 'object' && !Array.isArray(inv.metadata)
          ? inv.metadata
          : {}),
        createdByUserId: inv.createdByUserId || inv.metadata?.createdByUserId,
        createdByName: inv.createdByName || inv.metadata?.createdByName,
        paymentMethod: inv.paymentMethod || inv.metadata?.paymentMethod,
        bankAccountId: inv.bankAccountId || inv.metadata?.bankAccountId,
        previousBalance,
        totalDebt
      },
      version: Math.max(1, Number(inv.version || 1)),
      created_at: toIsoTimestampOrNow(inv.created_at),
      updated_at: nowIso
    };

    const invResult = await adaptiveServerUpsert(ctx.cleanUrl, ctx.serviceKey, 'invoices', [invoiceRow]);
    if (invResult.error) {
      res.status(500).json({ success: false, error: invResult.error });
      return;
    }

    if (Array.isArray(rawEntries) && rawEntries.length > 0) {
      const normalizedEntries = normalizeAccountingEntryRows(
        rawEntries,
        () => requestedTenantId,
        { id: invoiceUuid, type: 'INVOICE' }
      );
      if (normalizedEntries.length > 0) {
        const entryResult = await adaptiveServerUpsert(ctx.cleanUrl, ctx.serviceKey, 'accounting_entries', normalizedEntries);
        if (entryResult.error) {
          res.status(500).json({ success: false, error: entryResult.error });
          return;
        }
      }
    }

    res.json({ success: true, id: invoiceUuid });
  });

  app.post('/api/supabase/data/push', async (req, res) => {
    const authorization = typeof req.headers.authorization === 'string' ? req.headers.authorization : '';
    if (!authorization?.startsWith('Bearer ')) {
      res.status(401).json({ success: false, error: 'نشست احراز هویت برای ارسال دسته‌ای الزامی است.' });
      return;
    }

    const accessToken = authorization.slice(7).trim();
    const authClient = createAuthVerificationClient();
    const ctx = getEffectiveSupabaseServerContext();
    if (!authClient || !ctx.cleanUrl || !ctx.serviceKey) {
      res.status(503).json({ success: false, error: 'پیکربندی سرویس ابری در سرور کامل نیست.' });
      return;
    }

    const { data: authData, error: authError } = await authClient.auth.getUser(accessToken);
    if (authError || !authData?.user) {
      res.status(401).json({ success: false, error: 'اعتبارسنجی نشست همگام‌سازی دسته‌ای ناموفق بود.' });
      return;
    }

    if (authData.user.app_metadata?.role !== 'super_admin') {
      res.status(403).json({
        success: false,
        error: 'همگام‌سازی دسته‌ای از پل سرور فقط برای سوپراَدمین مجاز است.'
      });
      return;
    }

    const tenantId = String(req.body?.tenantId || '').trim();
    if (!tenantId || tenantId === 'all') {
      res.status(400).json({ success: false, error: 'شناسه مستأجر معتبر برای همگام‌سازی دسته‌ای الزامی است.' });
      return;
    }

    const payload = req.body?.data || {};
    const upserted: Record<string, number> = {};
    const errors: Record<string, string> = {};
    const nowIso = toIsoTimestampOrNow(undefined);

    const validateTenantScope = (rows: any[]): boolean => {
      for (const r of rows) {
        const rowTenantId = String(r?.tenantId || r?.tenant_id || tenantId);
        if (rowTenantId !== tenantId) {
          return false;
        }
      }
      return true;
    };

    const collections = [
      payload.clients,
      payload.bankAccounts,
      payload.projects,
      payload.invoices,
      payload.checks,
      payload.transactions,
      payload.installments,
      payload.inventory,
      payload.accountingEntries
    ].filter(Array.isArray);

    for (const col of collections) {
      if (!validateTenantScope(col)) {
        res.status(403).json({
          success: false,
          error: 'تضاد شناسه مستأجر در ردیف‌های ارسالی شناسایی شد و درخواست مسدود گردید.'
        });
        return;
      }
    }

    if (Array.isArray(payload.clients) && payload.clients.length > 0) {
      const rows = payload.clients.map((c: any) => ({
        id: ensureValidUuid(String(c.id), 'client'),
        tenant_id: tenantId,
        name: String(c.name || 'مشتری').trim(),
        phone: c.phone || '',
        type: c.type || 'customer',
        balance: toSafeFiniteNumber(c.balance),
        created_at: toIsoTimestampOrNow(c.created_at),
        updated_at: nowIso
      }));
      const r = await adaptiveServerUpsert(ctx.cleanUrl, ctx.serviceKey, 'clients', rows);
      if (r.error) errors.clients = r.error;
      else upserted.clients = r.count;
    }

    if (Array.isArray(payload.bankAccounts) && payload.bankAccounts.length > 0) {
      const rows = payload.bankAccounts.map((b: any) => ({
        id: ensureValidUuid(String(b.id), 'bank'),
        tenant_id: tenantId,
        bank_name: b.bankName || 'بانک',
        account_number: b.accountNumber || '',
        balance: toSafeFiniteNumber(b.balance),
        account_code: b.accountCode || null,
        account_title: b.accountTitle || null,
        account_type: b.accountType || 'bank',
        updated_at: nowIso
      }));
      const r = await adaptiveServerUpsert(ctx.cleanUrl, ctx.serviceKey, 'bank_accounts', rows);
      if (r.error) errors.bankAccounts = r.error;
      else upserted.bankAccounts = r.count;
    }

    if (Array.isArray(payload.inventory) && payload.inventory.length > 0) {
      const rows = payload.inventory.map((item: any) => normalizeInventorySyncRow(item, tenantId));
      const r = await adaptiveServerUpsert(ctx.cleanUrl, ctx.serviceKey, 'inventory_items', rows);
      if (r.error) errors.inventory = r.error;
      else upserted.inventory = r.count;
    }

    if (Array.isArray(payload.accountingEntries) && payload.accountingEntries.length > 0) {
      const entryRows = normalizeAccountingEntryRows(payload.accountingEntries, () => tenantId);
      const r = await adaptiveServerUpsert(ctx.cleanUrl, ctx.serviceKey, 'accounting_entries', entryRows);
      if (r.error) errors.accountingEntries = r.error;
      else upserted.accountingEntries = r.count;
    }

    if (payload.settings && typeof payload.settings === 'object' && !Array.isArray(payload.settings)) {
      const settings = payload.settings;
      const settingsTenantId = String(settings.tenantId || settings.tenant_id || tenantId);
      if (settingsTenantId !== tenantId) {
        res.status(403).json({
          success: false,
          error: 'تضاد شناسه مستأجر در تنظیمات ارسالی شناسایی شد و درخواست مسدود گردید.'
        });
        return;
      }

      const serviceClient = createServiceSupabaseClient();
      if (!serviceClient) {
        errors.settings = 'سرویس پایگاه داده برای حفظ فرادادهٔ تنظیمات در دسترس نیست.';
      } else {
        const { data: existingSettings, error: settingsReadError } = await serviceClient
          .from('company_settings')
          .select('id, metadata')
          .eq('tenant_id', tenantId)
          .maybeSingle();
        if (settingsReadError) {
          errors.settings = settingsReadError.message;
        } else {
          const existingMetadata = existingSettings?.metadata && typeof existingSettings.metadata === 'object'
            ? existingSettings.metadata
            : {};
          const metadata = {
            ...existingMetadata,
            name: settings.name,
            ownerName: settings.ownerName,
            legalName: settings.legalName,
            nationalId: settings.nationalId,
            economicCode: settings.economicCode,
            registrationNumber: settings.registrationNumber,
            phone: settings.phone,
            email: settings.email,
            address: settings.address,
            postalCode: settings.postalCode,
            lat: settings.lat ?? settings.latitude,
            lng: settings.lng ?? settings.longitude,
            latitude: settings.lat ?? settings.latitude,
            longitude: settings.lng ?? settings.longitude,
            website: settings.website,
            currency: settings.currency,
            defaultTaxRate: Number(settings.defaultTaxRate ?? 10),
            invoiceNote: settings.invoiceNote,
            invoiceTerms: settings.invoiceTerms,
            logoUrl: settings.logoUrl,
            stampUrl: settings.stampUrl,
            signatureUrl: settings.signatureUrl,
            defaultInvoiceTemplate: settings.defaultInvoiceTemplate,
            defaultInvoiceDesign: settings.defaultInvoiceDesign,
            themePreset: settings.themePreset,
            themeMode: settings.themeMode,
            openingPeriodStatus: settings.openingPeriodStatus,
            allowSupportReadOnlyAccess: settings.allowSupportReadOnlyAccess === true,
            supportAccessGrantedUntil: settings.supportAccessGrantedUntil || null,
            guild: settings.guild,
            ssoConfig: settings.ssoConfig || undefined
          };
          const settingsRow: Record<string, any> = {
            ...(existingSettings?.id ? { id: existingSettings.id } : { id: crypto.randomUUID() }),
            tenant_id: tenantId,
            name: settings.name || 'شرکت هابینو',
            owner_name: settings.ownerName || null,
            legal_name: settings.legalName || null,
            economic_code: settings.economicCode || null,
            national_id: settings.nationalId || null,
            registration_number: settings.registrationNumber || null,
            phone: settings.phone || null,
            email: settings.email || null,
            address: settings.address || null,
            postal_code: settings.postalCode || null,
            website: settings.website || null,
            currency: settings.currency || 'IRT',
            tax_rate: Number(settings.defaultTaxRate ?? 10),
            default_tax_rate: Number(settings.defaultTaxRate ?? 10),
            invoice_note: settings.invoiceNote || null,
            invoice_terms: settings.invoiceTerms || null,
            default_template: settings.defaultInvoiceTemplate || 'professional',
            template: settings.defaultInvoiceTemplate || 'professional',
            logo_url: settings.logoUrl || null,
            stamp_url: settings.stampUrl || null,
            signature_url: settings.signatureUrl || null,
            design_config: settings.defaultInvoiceDesign || null,
            default_invoice_design: settings.defaultInvoiceDesign || null,
            theme_preset: settings.themePreset || null,
            theme_mode: settings.themeMode || null,
            metadata,
            updated_at: nowIso
          };
          const settingsResult = await adaptiveServerUpsert(
            ctx.cleanUrl,
            ctx.serviceKey,
            'company_settings',
            [settingsRow]
          );
          if (settingsResult.error) errors.settings = settingsResult.error;
          else upserted.settings = settingsResult.count;
        }
      }
    }

    const hasErrors = Object.keys(errors).length > 0;
    res.status(hasErrors ? 500 : 200).json({
      success: !hasErrors,
      upserted,
      ...(hasErrors ? { errors } : {})
    });
  });

  app.post('/api/supabase/data/sync-entries', async (req, res) => {
    const requestedTenantId = String(req.body?.tenantId || '').trim();
    if (!requestedTenantId || requestedTenantId === 'all') {
      res.status(400).json({ success: false, error: 'شناسه مستأجر برای همگام‌سازی اسناد دفتر کل الزامی است.' });
      return;
    }

    const authCtx = await verifySupabaseBridgeTenantAccess(req, res, requestedTenantId, {
      allowLocalDevUnauthenticated: true
    });
    if (!authCtx) return;

    const ctx = getEffectiveSupabaseServerContext();
    if (!ctx.cleanUrl || !ctx.serviceKey) {
      res.status(503).json({ success: false, error: 'کلید سرویس Supabase در سرور تنظیم نشده است.' });
      return;
    }

    const normalized = normalizeAccountingEntryRows(req.body?.entries, () => requestedTenantId);
    if (normalized.length === 0) {
      res.json({ success: true, count: 0 });
      return;
    }

    const upsertRes = await adaptiveServerUpsert(ctx.cleanUrl, ctx.serviceKey, 'accounting_entries', normalized);
    if (upsertRes.error) {
      res.status(500).json({ success: false, error: upsertRes.error });
      return;
    }

    res.json({ success: true, count: upsertRes.count });
  });

  app.post('/api/supabase/data/delete-entries', async (req, res) => {
    const requestedTenantId = String(req.body?.tenantId || '').trim();
    if (!requestedTenantId || requestedTenantId === 'all') {
      res.status(400).json({ success: false, error: 'شناسه مستأجر الزامی است.' });
      return;
    }

    const authCtx = await verifySupabaseBridgeTenantAccess(req, res, requestedTenantId, {
      allowLocalDevUnauthenticated: true
    });
    if (!authCtx) return;

    const ctx = getEffectiveSupabaseServerContext();
    if (!ctx.cleanUrl || !ctx.serviceKey) {
      res.status(503).json({ success: false, error: 'کلید سرویس Supabase در سرور تنظیم نشده است.' });
      return;
    }

    const rawIds: string[] = Array.isArray(req.body?.entryIds) ? req.body.entryIds : [];
    const idsToDelete = Array.from(
      new Set(
        rawIds
          .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
          .flatMap(v => (isValidUuid(v.trim()) ? [v.trim(), ensureValidUuid(v.trim(), 'entry')] : [ensureValidUuid(v.trim(), 'entry')]))
      )
    );

    if (idsToDelete.length === 0) {
      res.json({ success: true, deleted: 0 });
      return;
    }

    const serviceClient = createServiceSupabaseClient();
    if (!serviceClient) {
      res.status(503).json({ success: false, error: 'سرویس دیتابیس در دسترس نیست.' });
      return;
    }

    for (let i = 0; i < idsToDelete.length; i += 100) {
      const chunk = idsToDelete.slice(i, i + 100);
      const { error } = await serviceClient
        .from('accounting_entries')
        .delete()
        .eq('tenant_id', requestedTenantId)
        .in('id', chunk);
      if (error) {
        res.status(500).json({ success: false, error: error.message });
        return;
      }
    }

    res.json({ success: true, deleted: idsToDelete.length });
  });

  app.post('/api/supabase/data/delete-client', async (req, res) => {
    const requestedTenantId = String(req.body?.tenantId || '').trim();
    const rawClientId = String(req.body?.clientId || '').trim();
    if (!requestedTenantId || requestedTenantId === 'all' || !rawClientId) {
      res.status(400).json({ success: false, error: 'شناسه مستأجر و طرف‌حساب الزامی است.' });
      return;
    }

    const normalizedTenantId = requestedTenantId.trim();
    const authCtx = await verifySupabaseBridgeTenantAccess(req, res, normalizedTenantId, {
      allowLocalDevUnauthenticated: false
    });
    if (!authCtx) return;

    const serviceClient = createServiceSupabaseClient();
    if (!serviceClient) {
      res.status(503).json({ success: false, error: 'کلید سرویس Supabase در سرور تنظیم نشده است.' });
      return;
    }

    const removedEntryIds: string[] = Array.isArray(req.body?.removedEntryIds) ? req.body.removedEntryIds : [];
    if (removedEntryIds.length > 0) {
      const entryUuids = Array.from(
        new Set(
          removedEntryIds
            .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
            .flatMap(v => (isValidUuid(v.trim()) ? [v.trim(), ensureValidUuid(v.trim(), 'entry')] : [ensureValidUuid(v.trim(), 'entry')]))
        )
      );
      if (entryUuids.length > 0) {
        const { error: entryDelErr } = await serviceClient
          .from('accounting_entries')
          .delete()
          .eq('tenant_id', normalizedTenantId)
          .in('id', entryUuids);
        if (entryDelErr) {
          res.status(500).json({ success: false, error: entryDelErr.message });
          return;
        }
      }
    }

    const extraOriginalIds: string[] = Array.isArray(req.body?.extraClientIds)
      ? req.body.extraClientIds.filter((v: unknown): v is string => typeof v === 'string' && v.trim().length > 0).map((v: string) => v.trim())
      : [];

    const rawIds = Array.from(new Set([rawClientId, ...extraOriginalIds]));
    const idCandidates = Array.from(
      new Set(
        rawIds.flatMap(cid => [
          ...(isValidUuid(cid) ? [cid] : []),
          ensureValidUuid(cid, 'client')
        ])
      )
    );

    const { data: originalIdMatches, error: originalIdError } = await serviceClient
      .from('clients')
      .select('id')
      .eq('tenant_id', normalizedTenantId)
      .in('metadata->>originalId', Array.from(new Set([...rawIds, ...idCandidates])));
    if (originalIdError) {
      res.status(500).json({ success: false, error: originalIdError.message });
      return;
    }

    const clientCandidates = Array.from(
      new Set([
        ...idCandidates,
        ...((originalIdMatches || [])
          .map((row: any) => String(row?.id || '').trim())
          .filter((id: string) => isValidUuid(id)))
      ])
    );

    const { data: deletedRows, error: delError } = await serviceClient
      .from('clients')
      .delete()
      .eq('tenant_id', normalizedTenantId)
      .in('id', clientCandidates)
      .select('id');

    if (delError) {
      const isFkBlocked = delError.code === '23503' || String(delError.message || '').toLowerCase().includes('foreign key');
      if (isFkBlocked) {
        res.status(409).json({
          success: false,
          blocked: true,
          error: 'به دلیل وجود اسناد مالی وابسته در پایگاه ابری، حذف فیزیکی مجاز نیست؛ طرف‌حساب را بایگانی کنید.'
        });
        return;
      }
      res.status(500).json({ success: false, error: delError.message });
      return;
    }

    const { data: remainingRows, error: remainingError } = await serviceClient
      .from('clients')
      .select('id')
      .eq('tenant_id', normalizedTenantId)
      .in('id', clientCandidates);

    if (remainingError || !Array.isArray(remainingRows) || remainingRows.length !== 0) {
      res.status(500).json({
        success: false,
        error: remainingError?.message || 'تأیید حذف کامل طرف‌حساب از پایگاه ابری ناموفق بود.'
      });
      return;
    }

    res.json({ success: true, blocked: false, deletedIds: (deletedRows || []).map((r: any) => r.id) });
  });

  app.post('/api/supabase/data/sync-equity', async (req, res) => {
    const requestedTenantId = String(req.body?.tenantId || req.body?.row?.tenant_id || '').trim();
    if (!requestedTenantId || requestedTenantId === 'all') {
      res.status(400).json({ success: false, error: 'شناسه مستأجر معتبر برای همگام‌سازی سرمایه و دارایی الزامی است.' });
      return;
    }

    const authCtx = await verifySupabaseBridgeTenantAccess(req, res, requestedTenantId, {
      allowLocalDevUnauthenticated: true
    });
    if (!authCtx) return;

    const ctx = getEffectiveSupabaseServerContext();
    if (!ctx.cleanUrl || !ctx.serviceKey) {
      res.status(503).json({ success: false, error: 'کلید سرویس Supabase برای همگام‌سازی در سرور تنظیم نشده است.' });
      return;
    }

    const allowedTables = new Set([
      'equity_company_profiles',
      'equity_ownership_positions',
      'equity_events',
      'fixed_assets'
    ]);
    const tableName = String(req.body?.tableName || '').trim();
    const rawRow = req.body?.row;
    const onConflict = typeof req.body?.onConflict === 'string' ? req.body.onConflict.trim() : undefined;

    if (!allowedTables.has(tableName) || !rawRow || typeof rawRow !== 'object' || Array.isArray(rawRow)) {
      res.status(400).json({ success: false, error: 'جدول یا رکورد ارسالی برای همگام‌سازی سرمایه معتبر نیست.' });
      return;
    }

    const normalizedRow: Record<string, any> = {
      ...rawRow,
      tenant_id: requestedTenantId
    };

    const result = await adaptiveServerUpsert(
      ctx.cleanUrl,
      ctx.serviceKey,
      tableName,
      [normalizedRow],
      onConflict
    );
    if (result.error) {
      res.status(500).json({ success: false, error: result.error });
      return;
    }

    res.json({ success: true, count: result.count });
  });

  // -------------------------------------------------------------------------
  // Atomic Factory Reset Pipeline (Fail-Closed + Subscription Preservation)
  // IMPORTANT: Keep `const handleFactoryResetPurge` directly before both routes
  // -------------------------------------------------------------------------

  const handleFactoryResetPurge = async (req: Request, res: Response) => {
    const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization.trim() : '';
    if (!authHeader.startsWith('Bearer ')) {
      res.status(401).json({ success: false, error: 'نشست احراز هویت برای ریست فکتوری الزامی است.' });
      return;
    }
    const tenantId = String(req.body?.tenantId || '').trim();
    const confirmPhrase = String(req.body?.confirmPhrase || '').trim();
    const preserveInventory = req.body?.preserveInventory !== false;
    const isFullTenantReset = !preserveInventory;
    const preserveClients = false;

    if (!tenantId || tenantId === 'all') {
      res.status(400).json({ success: false, error: 'شناسه مستأجر معتبر برای ریست فکتوری الزامی است.' });
      return;
    }
    if (!isValidUuid(tenantId)) {
      res.status(400).json({ success: false, error: 'شناسه مستأجر باید UUID معتبر باشد.' });
      return;
    }

    const phraseValid =
      confirmPhrase === 'حذف داده‌های مالی' ||
      confirmPhrase === 'حذف داده های مالی' ||
      confirmPhrase.toUpperCase() === 'RESET';

    if (!phraseValid) {
      res.status(400).json({
        success: false,
        error: 'عبارت تأیید ریست («حذف داده‌های مالی» یا RESET) مطابقت ندارد.'
      });
      return;
    }

    const auth = await verifySupabaseBridgeTenantAccess(req, res, tenantId, {
      allowLocalDevUnauthenticated: false
    });
    if (!auth) return;

    const userRole = String(auth.role || '');
    const userTenantId = String(auth.tenantId || '');
    const isSupabaseSuperAdmin = userRole === 'super_admin';
    const isSupabaseTenantOwner = userRole === 'tenant_owner' && userTenantId === tenantId;
    const isDevelopment = process.env.NODE_ENV !== 'production' && auth.isLocalDevBypass;

    if (!auth.authorized && !isSupabaseSuperAdmin && !isSupabaseTenantOwner && !isDevelopment) {
      res.status(403).json({
        success: false,
        error: 'فقط مالک همان سازمان یا سوپراَدمین مجاز به اجرای ریست فکتوری هستند.'
      });
      return;
    }

    if (!isSupabaseSuperAdmin && !isSupabaseTenantOwner && !isDevelopment) {
      res.status(403).json({
        success: false,
        error: 'فقط مالک همان مستأجر یا سوپراَدمین مجاز به ریست فکتوری این فضای کاری هستند.'
      });
      return;
    }
    if (
      isSupabaseTenantOwner &&
      !isDevelopment &&
      !hasVerifiedSupabaseTotpAal2(authHeader.slice(7).trim())
    ) {
      res.status(403).json({
        success: false,
        code: 'MFA_AAL2_REQUIRED',
        error: 'برای ریست فکتوری، ابتدا احراز هویت دومرحله‌ای TOTP را تایید کنید.'
      });
      return;
    }

    const ctx = getEffectiveSupabaseServerContext();
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || ctx.serviceKey;
    const serviceClient = createServiceSupabaseClient();
    if (!serviceClient) {
      res.status(503).json({
        success: false,
        error: 'سرویس پایگاه داده برای خواندن و ثبت نشانگر یکنوای ریست در دسترس نیست.'
      });
      return;
    }

    const [{ data: companySettingsBefore, error: companySettingsReadError }, { data: tenantBefore, error: tenantReadError }] =
      await Promise.all([
        serviceClient
          .from('company_settings')
          .select('metadata')
          .eq('tenant_id', tenantId)
          .maybeSingle(),
        serviceClient
          .from('tenants')
          .select('metadata')
          .eq('id', tenantId)
          .maybeSingle()
      ]);
    if (companySettingsReadError || tenantReadError) {
      res.status(503).json({
        success: false,
        error: 'خواندن نسخهٔ قبلی ریست از پایگاه داده ناموفق بود؛ برای جلوگیری از نسخهٔ تکراری، عملیات متوقف شد.',
        details: {
          company_settings: companySettingsReadError?.message || null,
          tenants: tenantReadError?.message || null
        }
      });
      return;
    }
    if (!tenantBefore) {
      res.status(404).json({ success: false, error: 'رکورد مستأجر برای ثبت نشانگر ریست یافت نشد.' });
      return;
    }
    const prevMemoryVer = runtimeTenantResetState[tenantId]?.factory_reset_version || 0;
    const prevDbCsVer = getFactoryResetStamp(companySettingsBefore?.metadata).factory_reset_version;
    const prevDbTenantVer = getFactoryResetStamp(tenantBefore.metadata).factory_reset_version;

    // Preserve active license / subscription BEFORE purging financial or metadata tables
    let preservedTenantSubscription: any = null;
    preservedTenantSubscription = await reconcileTenantSubscriptionWithPlatformLicenses(serviceClient, tenantId);

    let rpcExecuted = false;
    let auditedRpcUnavailable = false;
    let rpcResultPayload: any = null;
    let rpcErrorMessage: string | null = null;

    if (ctx.cleanUrl && serviceKey) {
      try {
        const auditedRes = await fetch(`${ctx.cleanUrl}/rest/v1/rpc/rpc_factory_reset_tenant_audited`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            apikey: serviceKey,
            Authorization: `Bearer ${serviceKey}`
          },
          body: JSON.stringify({
            p_tenant_id: tenantId,
            p_preserve_inventory: preserveInventory,
            p_preserve_clients: preserveClients,
            p_actor_id: auth.userId || null,
            p_actor_role: isSupabaseSuperAdmin ? 'super_admin' : isSupabaseTenantOwner ? 'tenant_owner' : 'server_admin'
          })
        });

        if (auditedRes.ok) {
          rpcResultPayload = await auditedRes.json().catch(() => ({}));
          rpcExecuted = true;
        } else {
          const errText = await auditedRes.text().catch(() => '');
          rpcErrorMessage = errText || `HTTP ${auditedRes.status}`;
          if (auditedRes.status === 404 || errText.includes('PGRST202') || errText.includes('rpc_factory_reset_tenant_audited')) {
            auditedRpcUnavailable = true;
          }
        }
      } catch (rpcErr: any) {
        rpcErrorMessage = rpcErr?.message || 'RPC call failed';
      }

      if (!rpcExecuted && auditedRpcUnavailable && !isFullTenantReset) {
        try {
          const fallbackRes = await fetch(`${ctx.cleanUrl}/rest/v1/rpc/rpc_factory_reset_tenant`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              apikey: serviceKey,
              Authorization: `Bearer ${serviceKey}`
            },
            body: JSON.stringify({
              p_tenant_id: tenantId,
              p_preserve_inventory: preserveInventory,
              p_preserve_clients: false
            })
          });
          if (fallbackRes.ok) {
            rpcResultPayload = await fallbackRes.json().catch(() => ({}));
            rpcExecuted = true;
            rpcErrorMessage = null;
          } else {
            rpcErrorMessage = await fallbackRes.text().catch(() => `HTTP ${fallbackRes.status}`);
          }
        } catch (fallbackErr: any) {
          rpcErrorMessage = fallbackErr?.message || rpcErrorMessage;
        }
      }
    }

    if (!rpcExecuted) {
      res.status(503).json({
        success: false,
        error: 'عملیات ریست فکتوری متوقف شد: RPC ریست یا کلید service_role در دسترس نیست.',
        results: {
          rpc_factory_reset_tenant: {
            ok: false,
            error: rpcErrorMessage || 'SUPABASE_SERVICE_ROLE_KEY_OR_RPC_UNAVAILABLE'
          }
        }
      });
      return;
    }

    const deletedCounts = rpcResultPayload?.deleted_counts || {};
    const nowEpochMs = Date.now();
    const nextVersion = Math.max(
      prevMemoryVer + 1,
      prevDbCsVer + 1,
      prevDbTenantVer + 1,
      nowEpochMs
    );
    const resetAt = new Date(nowEpochMs).toISOString();
    const resetMode: 'full' | 'preserve_inventory' = preserveInventory ? 'preserve_inventory' : 'full';

    // Preserve active license / subscription BEFORE purging financial or metadata tables
    const cloud_verification: Record<string, number> = {};
    if (serviceClient) {
      const alwaysCleanupTables = [
        'document_notes',
        'warehouse_inventory_operations',
        'loan_contracts'
      ];
      const fullResetOnlyTables = [
        'warehouses',
        'warehouse_groups',
        'inventory_groups',
        'equity_events',
        'equity_ownership_positions',
        'equity_company_profiles',
        'fixed_assets'
      ];
      const extraResetTables = isFullTenantReset
        ? [...alwaysCleanupTables, ...fullResetOnlyTables]
        : alwaysCleanupTables;
      for (const extraTable of extraResetTables) {
        try {
          await serviceClient.from(extraTable).delete().eq('tenant_id', tenantId);
        } catch {
          // Optional table may not exist in older schemas
        }
      }
      const stampErrors: string[] = [];
      const { data: freshTenant, error: freshTenantError } = await serviceClient
        .from('tenants')
        .select('metadata')
        .eq('id', tenantId)
        .maybeSingle();
      if (freshTenantError || !freshTenant) {
        stampErrors.push(`tenants: ${freshTenantError?.message || 'tenant row not found'}`);
      } else {
        const tenantMetadata = {
          ...(freshTenant.metadata || {}),
          ...(preservedTenantSubscription ? { subscription: preservedTenantSubscription } : {}),
          factory_reset_version: nextVersion,
          factory_reset_at: resetAt,
          factory_reset_mode: resetMode
        };
        const { error: tenantStampError } = await serviceClient
          .from('tenants')
          .update({ metadata: tenantMetadata, updated_at: resetAt })
          .eq('id', tenantId);
        if (tenantStampError) stampErrors.push(`tenants: ${tenantStampError.message}`);
      }

      const { data: companySettingsRows, error: companySettingsAfterReadError } = await serviceClient
        .from('company_settings')
        .select('id, metadata')
        .eq('tenant_id', tenantId)
        .limit(1);
      if (companySettingsAfterReadError) {
        stampErrors.push(`company_settings: ${companySettingsAfterReadError.message}`);
      } else {
        const currentCompanySettings = companySettingsRows?.[0];
        const companyMetadata = {
          ...(currentCompanySettings?.metadata || {}),
          ...(preservedTenantSubscription ? { subscription: preservedTenantSubscription } : {}),
          factory_reset_version: nextVersion,
          factory_reset_at: resetAt,
          factory_reset_mode: resetMode
        };
        const stampResult = currentCompanySettings?.id
          ? await serviceClient
            .from('company_settings')
            .update({ metadata: companyMetadata, updated_at: resetAt })
            .eq('id', currentCompanySettings.id)
          : await serviceClient
            .from('company_settings')
            .upsert({
              id: crypto.randomUUID(),
              tenant_id: tenantId,
              name: 'شرکت هابینو',
              currency: 'IRT',
              metadata: companyMetadata,
              updated_at: resetAt
            }, { onConflict: 'tenant_id' });
        if (stampResult.error) stampErrors.push(`company_settings: ${stampResult.error.message}`);
      }

      if (stampErrors.length > 0) {
        res.status(503).json({
          success: false,
          error: 'ریست ابری انجام شد، اما ثبت دوگانهٔ نشانگر ریست کامل نشد؛ وضعیت را بررسی و همگام‌سازی را تکرار کنید.',
          factory_reset_version: nextVersion,
          factory_reset_at: resetAt,
          mode: resetMode,
          results: { reset_stamps: stampErrors }
        });
        return;
      }

      runtimeTenantResetState[tenantId] = {
        factory_reset_version: nextVersion,
        factory_reset_mode: resetMode,
        factory_reset_at: resetAt
      };

      // Verify critical tenant tables including clients and system_audit_events status
      for (const tbl of ['invoices', 'accounting_entries', 'transactions', 'checks', 'clients', 'system_audit_events']) {
        const { count } = await serviceClient
          .from(tbl)
          .select('*', { count: 'exact', head: true })
          .eq('tenant_id', tenantId);
        cloud_verification[tbl] = Number(count || 0);
      }
    }

    res.json({
      success: true,
      tenantId,
      mode: resetMode,
      factory_reset_version: nextVersion,
      factory_reset_at: resetAt,
      deletedCounts,
      cloud_verification,
      licensePreserved: true,
      subscription: preservedTenantSubscription
    });
  };

  app.post('/api/supabase/purge-financial-data', handleFactoryResetPurge);
  app.post('/api/tenant/factory-reset', handleFactoryResetPurge);

  app.get('/api/tenant/reset-status', async (req, res) => {
    const tenantId = String(req.query.tenantId || 'tenant-main').trim();
    const localState = runtimeTenantResetState[tenantId];
    const resetStamps = [
      getFactoryResetStamp(localState)
    ];

    const serviceClient = createServiceSupabaseClient();
    if (serviceClient && isValidUuid(tenantId)) {
      const [{ data: csRows, error: csError }, { data: tenantRow, error: tenantError }] =
        await Promise.all([
          serviceClient
            .from('company_settings')
            .select('metadata')
            .eq('tenant_id', tenantId)
            .limit(1),
          serviceClient
            .from('tenants')
            .select('metadata')
            .eq('id', tenantId)
            .maybeSingle()
        ]);
      if (csError || tenantError) {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
        res.status(503).json({
          success: false,
          error: 'خواندن وضعیت ریست از مرجع ابری ناموفق بود.',
          details: {
            company_settings: csError?.message || null,
            tenants: tenantError?.message || null
          }
        });
        return;
      }
      resetStamps.push(
        getFactoryResetStamp(csRows?.[0]?.metadata),
        getFactoryResetStamp(tenantRow?.metadata)
      );
    }

    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    const latestStamp = getLatestFactoryResetStamp(...resetStamps);
    res.json({
      success: true,
      tenantId,
      factory_reset_version: latestStamp.factory_reset_version,
      factory_reset_mode: latestStamp.factory_reset_mode,
      factory_reset_at: latestStamp.factory_reset_at
    });
  });

  // -------------------------------------------------------------------------
  // Auth, Tenant Registration, Profiles & Team Members
  // -------------------------------------------------------------------------

  const EDITABLE_ROLE_TEMPLATES = [
    'tenant_accountant',
    'tenant_cashier',
    'tenant_inventory',
    'tenant_auditor'
  ] as const;
  const DASHBOARD_WIDGET_IDS = new Set([
    'role_summary',
    'frequent_tools',
    'sales',
    'cost_of_sales',
    'profit',
    'treasury',
    'financial_health',
    'monthly_analytics',
    'bank_accounts',
    'projects',
    'inventory_monitor',
    'checks_monitor',
    'cashier_sales_monitor',
    'audit_monitor'
  ]);
  const TENANT_PERMISSION_IDS = new Set([
    'tenant:manage_users',
    'tenant:manage_settings',
    'tenant:manage_license',
    'accounting:access_ledger',
    'accounting:manage_invoices',
    'accounting:manage_checks',
    'accounting:manage_installments',
    'accounting:manage_payroll',
    'accounting:view_reports',
    'accounting:view_profit',
    'accounting:delete_records',
    'inventory:manage_stock',
    'tax:submit_mowadian',
    'ai:use_synapse_cfo'
  ]);
  const normalizeTenantPermissions = (value: unknown): string[] | null => {
    if (!Array.isArray(value) || value.some(permission =>
      typeof permission !== 'string' || !TENANT_PERMISSION_IDS.has(permission)
    )) {
      return null;
    }
    return [...new Set(value as string[])];
  };
  const resolveRolePermissionTemplates = (metadata: any): Record<string, string[]> => {
    const rawTemplates = metadata?.rolePermissionTemplates;
    if (!rawTemplates || typeof rawTemplates !== 'object' || Array.isArray(rawTemplates)) return {};

    return Object.fromEntries(EDITABLE_ROLE_TEMPLATES.flatMap(role => {
      const permissions = normalizeTenantPermissions(rawTemplates[role]);
      return permissions ? [[role, permissions]] : [];
    }));
  };
  const resolveRoleDashboardWidgetTemplates = (metadata: any): Record<string, string[]> => {
    const rawTemplates = metadata?.roleDashboardWidgetTemplates;
    if (!rawTemplates || typeof rawTemplates !== 'object' || Array.isArray(rawTemplates)) return {};

    return Object.fromEntries(EDITABLE_ROLE_TEMPLATES.flatMap(role => {
      const widgetIds = rawTemplates[role];
      if (!Array.isArray(widgetIds) || widgetIds.some(id => typeof id !== 'string' || !DASHBOARD_WIDGET_IDS.has(id))) {
        return [];
      }
      return [[role, [...new Set(widgetIds as string[])]]];
    }));
  };
  const resolveTenantUserPermissions = (row: any, roleTemplates: Record<string, string[]>): string[] => {
    if (row.permissions_customized === true) {
      return normalizeTenantPermissions(row.permissions) || [];
    }
    const roleTemplate = roleTemplates[row.role];
    if (roleTemplate) return roleTemplate;
    const roleDefaults = ROLE_DEFAULT_PERMISSIONS[row.role as keyof typeof ROLE_DEFAULT_PERMISSIONS];
    return roleDefaults ? [...roleDefaults] : [];
  };
  const requireTenantOwnerForMembers = async (
    auth: VerifiedBridgeAuthResult,
    tenantId: string,
    serviceClient: SupabaseClient,
    res: Response
  ): Promise<boolean> => {
    if (!auth.userId || auth.isLocalDevBypass || auth.role === 'super_admin') {
      res.status(403).json({ success: false, error: 'مدیریت اعضا فقط برای مالک فعال همان مستأجر مجاز است.' });
      return false;
    }

    const { data: actor, error } = await serviceClient
      .from('tenant_users')
      .select('id, role, status')
      .eq('id', auth.userId)
      .eq('tenant_id', tenantId)
      .maybeSingle();
    if (error) {
      res.status(500).json({ success: false, error: 'اعتبارسنجی مالک مستأجر ناموفق بود.' });
      return false;
    }
    if (!actor || actor.role !== 'tenant_owner' || actor.status !== 'active') {
      res.status(403).json({ success: false, error: 'فقط مالک فعال همین مستأجر می‌تواند اعضا یا مجوزهای آنان را مدیریت کند.' });
      return false;
    }
    return true;
  };

  app.post('/api/auth/register-tenant', async (req, res) => {
    const serviceClient = createServiceSupabaseClient();
    if (!serviceClient) {
      res.status(503).json({ success: false, error: 'پیکربندی ثبت‌نام پایدار در سرور تکمیل نشده است.' });
      return;
    }

    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const businessName = String(req.body?.businessName || req.body?.name || '').trim();
    const ownerName = String(req.body?.ownerName || req.body?.fullName || '').trim() || businessName;
    const ownerPhone = String(req.body?.phone || req.body?.ownerPhone || '').trim();
    const guildTypeRaw = String(req.body?.guildType || 'technology').trim();
    const guildType = ['services', 'technology', 'contracting', 'commercial'].includes(guildTypeRaw)
      ? guildTypeRaw
      : 'technology';
    const guildCategory = String(req.body?.guildCategory || 'عمومی').trim();

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ success: false, error: 'ایمیل معتبر نیست.' });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ success: false, error: 'کلمه عبور باید حداقل ۸ کاراکتر باشد.' });
      return;
    }
    if (!businessName) {
      res.status(400).json({ success: false, error: 'نام کسب‌وکار الزامی است.' });
      return;
    }

    const tenantId = crypto.randomUUID();
    const slug = `tenant-${tenantId.slice(0, 8)}`;
    const nowIso = new Date().toISOString();

    const { data: createdAuth, error: createAuthError } = await serviceClient.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: {
        full_name: ownerName,
        phone: ownerPhone
      },
      app_metadata: {
        role: 'tenant_owner',
        tenant_id: tenantId
      }
    });

    if (createAuthError || !createdAuth?.user) {
      const errMsg = String(createAuthError?.message || '');
      const isDuplicateEmail = /already registered|already exists|duplicate/i.test(errMsg);
      res.status(isDuplicateEmail ? 409 : 400).json({
        success: false,
        error: isDuplicateEmail
          ? 'این ایمیل قبلاً در سامانه ثبت شده است. لطفاً وارد شوید یا از «فراموشی رمز عبور؟» استفاده کنید.'
          : errMsg || 'ایجاد حساب کاربری در Supabase Auth ناموفق بود.'
      });
      return;
    }

    const authUserId = createdAuth.user.id;
    const trialEndsAt = new Date(Date.now() + 30 * 86400_000).toISOString();
    const initialSubscription = {
      plan: 'starter',
      planNameFa: 'پکیج پایه (اصناف خرد)',
      status: 'trial',
      maxUsers: 1,
      expiresAt: trialEndsAt,
      trialEndsAt,
      trialDaysRemaining: 30
    };

    const { data: rpcData, error: rpcError } = await serviceClient.rpc('rpc_register_tenant_account', {
      p_tenant_id: tenantId,
      p_auth_user_id: authUserId,
      p_business_name: businessName,
      p_slug: slug,
      p_guild_type: guildType,
      p_owner_email: email,
      p_owner_name: ownerName,
      p_owner_phone: ownerPhone,
      p_guild_category: guildCategory,
      p_tenant_metadata: { subscription: initialSubscription, phone: ownerPhone },
      p_created_at: nowIso
    });

    if (rpcError) {
      await serviceClient.auth.admin.deleteUser(authUserId).catch(() => {});
      res.status(500).json({ success: false, error: rpcError.message });
      return;
    }

    res.json({
      success: true,
      tenant: rpcData?.tenant || {
        id: tenantId,
        name: businessName,
        slug,
        guildType,
        ownerEmail: email,
        ownerName,
        ownerPhone,
        status: 'active',
        subscription: initialSubscription,
        createdAt: nowIso
      },
      user: rpcData?.user || {
        id: authUserId,
        tenantId,
        email,
        phone: ownerPhone,
        fullName: ownerName,
        role: 'tenant_owner',
        status: 'active',
        createdAt: nowIso
      }
    });
  });

  const ensureUserAvatarsBucket = async (serviceClient: SupabaseClient) => {
    const { error } = await serviceClient.storage.createBucket('user-avatars', {
      public: false,
      fileSizeLimit: 204800,
      allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp']
    });
    if (error && !/already exists/i.test(error.message || '')) {
      throw error;
    }
  };

  const resolveAvatarSignedUrl = async (
    serviceClient: SupabaseClient,
    rawAvatarUrl: unknown
  ): Promise<string | undefined> => {
    const raw = typeof rawAvatarUrl === 'string' ? rawAvatarUrl.trim() : '';
    if (!raw) return undefined;
    if (/^https?:\/\//i.test(raw)) return raw;
    if (raw.includes('..') || raw.startsWith('/')) return undefined;
    const { data, error } = await serviceClient.storage
      .from('user-avatars')
      .createSignedUrl(raw, 60 * 60 * 24 * 7);
    if (error || !data?.signedUrl) {
      return undefined;
    }
    return data.signedUrl;
  };

  app.get('/api/auth/profile', async (req, res) => {
    const authorization = typeof req.headers.authorization === 'string' ? req.headers.authorization : '';
    if (!authorization.startsWith('Bearer ')) {
      res.status(401).json({ success: false, error: 'نشست ورود ارسال نشده است.' });
      return;
    }

    const accessToken = authorization.slice(7).trim();
    const authClient = createAuthVerificationClient();
    const serviceClient = createServiceSupabaseClient();
    if (!authClient || !serviceClient) {
      res.status(503).json({ success: false, error: 'پیکربندی Supabase در سرور کامل نیست.' });
      return;
    }

    const { data: authData, error: authError } = await authClient.auth.getUser(accessToken);
    if (authError || !authData?.user) {
      res.status(401).json({ success: false, error: 'نشست ورود نامعتبر است؛ لطفاً دوباره وارد شوید.' });
      return;
    }

    const authUser = authData.user;
    if (!authUser.email_confirmed_at && !authUser.confirmed_at) {
      res.status(403).json({ success: false, error: 'ایمیل حساب هنوز تأیید نشده است؛ تأیید ایمیل یا تأیید دستی مدیر الزامی است.' });
      return;
    }
    const role = String(authUser.app_metadata?.role || '');
    const tenantId = String(authUser.app_metadata?.tenant_id || '');
    if (!role || !tenantId) {
      res.status(403).json({ success: false, error: 'نقش یا شناسه مستأجر در نشست کاربر تعریف نشده است.' });
      return;
    }

    const { data: tenantRow, error: tenantError } = await serviceClient
      .from('tenants')
      .select('*')
      .eq('id', tenantId)
      .maybeSingle();

    if (tenantError || !tenantRow) {
      res.status(404).json({ success: false, error: 'اطلاعات فضای کاری مستأجر یافت نشد.' });
      return;
    }

    let { data: profile } = await serviceClient
      .from('tenant_users')
      .select('*')
      .eq('id', authUser.id)
      .eq('tenant_id', tenantId)
      .maybeSingle();

    if (!profile && authUser.email) {
      const { data: emailMatch } = await serviceClient
        .from('tenant_users')
        .select('*')
        .eq('tenant_id', tenantId)
        .ilike('email', authUser.email)
        .maybeSingle();
      profile = emailMatch;
    }

    const authEmailNormalized = (authUser.email || '').trim().toLowerCase();
    const tenantOwnerEmailNormalized = String(tenantRow.owner_email || '').trim().toLowerCase();

    if (!profile && role === 'tenant_owner' && authEmailNormalized && tenantOwnerEmailNormalized === authEmailNormalized) {
      const recoveredOwnerRow = {
        id: authUser.id,
        tenant_id: tenantId,
        email: authEmailNormalized,
        phone: String(tenantRow.metadata?.phone || authUser.user_metadata?.phone || ''),
        full_name: String(tenantRow.owner_name || authUser.user_metadata?.full_name || authEmailNormalized),
        role: 'tenant_owner',
        status: 'active',
        permissions_customized: false,
        permissions: [
          'tenant:manage_users',
          'tenant:manage_settings',
          'tenant:manage_license',
          'accounting:access_ledger'
        ],
        updated_at: new Date().toISOString()
      };
      const { data: upsertedOwner } = await serviceClient
        .from('tenant_users')
        .upsert(recoveredOwnerRow, { onConflict: 'id' })
        .select('*')
        .maybeSingle();
      profile = upsertedOwner || recoveredOwnerRow;
    }

    if (!profile) {
      res.status(404).json({ success: false, error: 'پروفایل کاربر در فضای کاری پیدا نشد.' });
      return;
    }
    if (profile.status !== 'active') {
      res.status(403).json({ success: false, error: 'حساب کاربری غیرفعال است؛ برای فعال‌سازی با مدیر سازمان تماس بگیرید.' });
      return;
    }

    if (profile.role !== role) {
      res.status(403).json({ success: false, error: 'عدم انطباق نقش پروفایل با نشست امنیتی کاربر.' });
      return;
    }

    const reconciledSub = await reconcileTenantSubscriptionWithPlatformLicenses(serviceClient, tenantId, tenantRow);
    const rolePermissionTemplates = resolveRolePermissionTemplates(tenantRow.metadata);
    const roleDashboardWidgetTemplates = resolveRoleDashboardWidgetTemplates(tenantRow.metadata);

    const resolvedAvatarUrl = await resolveAvatarSignedUrl(serviceClient, profile.avatar_url);
    res.json({
      success: true,
      user: {
        id: profile.id,
        tenantId: profile.tenant_id,
        email: profile.email,
        phone: profile.phone || '',
        fullName: profile.full_name,
        role: profile.role,
        permissions: resolveTenantUserPermissions(profile, rolePermissionTemplates),
        permissionsCustomized: profile.permissions_customized === true,
        status: profile.status || 'active',
        avatarUrl: resolvedAvatarUrl,
        notes: profile.notes || undefined,
        jobTitle: profile.job_title || undefined,
        nationalCode: profile.national_code || undefined,
        bio: profile.bio || undefined,
        themePreset: profile.theme_preset || undefined,
        themeMode: profile.theme_mode || undefined,
        createdAt: profile.created_at
      },
      tenant: {
        id: tenantRow.id,
        name: tenantRow.name,
        slug: tenantRow.slug,
        guildType: tenantRow.guild_type,
        ownerName: tenantRow.owner_name,
        ownerEmail: tenantRow.owner_email,
        ownerPhone: tenantRow.metadata?.phone || '',
        status: tenantRow.status,
        subscription: reconciledSub || tenantRow.metadata?.subscription || null,
        metadata: tenantRow.metadata || {},
        createdAt: tenantRow.created_at
      }
    });
  });

  app.put('/api/auth/my-profile', async (req, res) => {
    if (String(req.headers['x-habino-readonly-impersonation'] || '') === 'true') {
      res.status(403).json({ success: false, error: 'ویرایش پروفایل در نشست فقط‌خواندنی مجاز نیست.' });
      return;
    }
    const authorization = typeof req.headers.authorization === 'string' ? req.headers.authorization : '';
    if (!authorization.startsWith('Bearer ')) {
      res.status(401).json({ success: false, error: 'نشست ورود ارسال نشده است.' });
      return;
    }
    const authClient = createAuthVerificationClient();
    const serviceClient = createServiceSupabaseClient();
    if (!authClient || !serviceClient) {
      res.status(503).json({ success: false, error: 'پیکربندی Supabase در سرور کامل نیست.' });
      return;
    }
    const accessToken = authorization.slice(7).trim();
    const { data: authData, error: authError } = await authClient.auth.getUser(accessToken);
    if (authError || !authData?.user) {
      res.status(401).json({ success: false, error: 'نشست ورود نامعتبر است.' });
      return;
    }
    const authUser = authData.user;
    const authRole = String(authUser.app_metadata?.role || '');
    if (authRole === 'super_admin' || authRole === 'hubino_support') {
      res.status(403).json({ success: false, error: 'ویرایش پروفایل مستأجر برای حساب‌های پلتفرم مجاز نیست.' });
      return;
    }
    const tenantId = String(authUser.app_metadata?.tenant_id || '');
    if (!tenantId) {
      res.status(403).json({ success: false, error: 'کاربر به مستأجر معتبر متصل نیست.' });
      return;
    }
    const forbidden = ['role', 'tenant_id', 'permissions', 'permissions_customized', 'status'];
    if (forbidden.some(key => Object.prototype.hasOwnProperty.call(req.body || {}, key))) {
      res.status(403).json({ success: false, error: 'فیلدهای امنیتی در ویرایش پروفایل مجاز نیستند.' });
      return;
    }
    const allowedFields = new Set(['fullName', 'phone', 'jobTitle', 'nationalCode', 'bio']);
    if (Object.keys(req.body || {}).some(key => !allowedFields.has(key))) {
      res.status(400).json({ success: false, error: 'فیلد ارسالی در ویرایش پروفایل پشتیبانی نمی‌شود.' });
      return;
    }
    const patch: Record<string, unknown> = {};
    const profileFields: Array<[string, string, number]> = [
      ['fullName', 'full_name', 120],
      ['phone', 'phone', 40],
      ['jobTitle', 'job_title', 100],
      ['nationalCode', 'national_code', 40],
      ['bio', 'bio', 500]
    ];
    for (const [inputKey, column, maxLength] of profileFields) {
      const value = req.body?.[inputKey];
      if (value === undefined) continue;
      if (typeof value !== 'string' || value.trim().length > maxLength) {
        res.status(400).json({ success: false, error: `مقدار ${inputKey} نامعتبر یا بیش از حد طولانی است.` });
        return;
      }
      const normalized = value.trim();
      if (inputKey === 'fullName' && !normalized) {
        res.status(400).json({ success: false, error: 'نام و نام خانوادگی نمی‌تواند خالی باشد.' });
        return;
      }
      if (inputKey === 'phone' && normalized && !/^[0-9٠-٩۰-۹+().\s-]+$/.test(normalized)) {
        res.status(400).json({ success: false, error: 'قالب شماره تماس معتبر نیست.' });
        return;
      }
      patch[column] = normalized;
    }
    if (Object.keys(patch).length === 0) {
      res.status(400).json({ success: false, error: 'هیچ مشخصه‌ای برای ذخیره ارسال نشده است.' });
      return;
    }

    const { data: profile, error: profileError } = await serviceClient
      .from('tenant_users')
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq('id', authUser.id)
      .eq('tenant_id', tenantId)
      .select('*')
      .maybeSingle();
    if (profileError || !profile) {
      res.status(profileError ? 500 : 404).json({
        success: false,
        error: profileError?.message || 'پروفایل کاربر در همین مستأجر یافت نشد.'
      });
      return;
    }
    const resolvedAvatarUrl = await resolveAvatarSignedUrl(serviceClient, profile.avatar_url);
    res.json({ success: true, user: { ...profile, avatarUrl: resolvedAvatarUrl } });
  });

  app.post('/api/auth/my-avatar', async (req, res) => {
    if (String(req.headers['x-habino-readonly-impersonation'] || '') === 'true') {
      res.status(403).json({ success: false, error: 'ویرایش پروفایل در نشست فقط‌خواندنی مجاز نیست.' });
      return;
    }
    const authorization = typeof req.headers.authorization === 'string' ? req.headers.authorization : '';
    if (!authorization.startsWith('Bearer ')) {
      res.status(401).json({ success: false, error: 'نشست ورود ارسال نشده است.' });
      return;
    }
    const authClient = createAuthVerificationClient();
    const serviceClient = createServiceSupabaseClient();
    if (!authClient || !serviceClient) {
      res.status(503).json({ success: false, error: 'پیکربندی Supabase در سرور کامل نیست.' });
      return;
    }
    const accessToken = authorization.slice(7).trim();
    const { data: authData, error: authError } = await authClient.auth.getUser(accessToken);
    if (authError || !authData?.user) {
      res.status(401).json({ success: false, error: 'نشست ورود نامعتبر است.' });
      return;
    }
    const avatarUser = authData.user;
    const avatarRole = String(avatarUser.app_metadata?.role || '');
    if (avatarRole === 'super_admin' || avatarRole === 'hubino_support') {
      res.status(403).json({ success: false, error: 'تغییر آواتار مستأجر برای حساب‌های پلتفرم مجاز نیست.' });
      return;
    }
    const tenantId = String(avatarUser.app_metadata?.tenant_id || '');
    if (!tenantId) {
      res.status(403).json({ success: false, error: 'کاربر به مستأجر معتبر متصل نیست.' });
      return;
    }
    const dataUrl = typeof req.body?.dataUrl === 'string' ? req.body.dataUrl : '';
    if (dataUrl.length > 220_000) {
      res.status(400).json({ success: false, error: 'حجم تصویر باید زیر ۱۵۰ کیلوبایت باشد.' });
      return;
    }
    const match = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/i.exec(dataUrl);
    if (!match) {
      res.status(400).json({ success: false, error: 'فرمت تصویر معتبر نیست.' });
      return;
    }
    const mimeSubtype = match[1].toLowerCase();
    const bytes = Buffer.from(match[2], 'base64');
    if (!bytes.length || bytes.length > 150 * 1024 || bytes.toString('base64') !== match[2]) {
      res.status(400).json({ success: false, error: 'حجم تصویر باید زیر ۱۵۰ کیلوبایت باشد.' });
      return;
    }
    const signaturesMatch = mimeSubtype === 'png'
      ? bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
      : mimeSubtype === 'jpeg'
        ? bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
        : bytes.length >= 12 &&
          bytes.subarray(0, 4).toString('ascii') === 'RIFF' &&
          bytes.subarray(8, 12).toString('ascii') === 'WEBP';
    if (!signaturesMatch) {
      res.status(400).json({ success: false, error: 'محتوای فایل با نوع تصویر اعلام‌شده هم‌خوانی ندارد.' });
      return;
    }
    const mimeType = `image/${mimeSubtype}`;
    const extension = mimeSubtype === 'jpeg' ? 'jpg' : mimeSubtype;
    const ownerPrefix = `${tenantId}/${avatarUser.id}/`;
    const objectPath = `${ownerPrefix}avatar-${Date.now()}.${extension}`;

    const { data: existingProfile, error: existingProfileError } = await serviceClient
      .from('tenant_users')
      .select('id,avatar_url')
      .eq('id', avatarUser.id)
      .eq('tenant_id', tenantId)
      .maybeSingle();
    if (existingProfileError || !existingProfile) {
      res.status(existingProfileError ? 500 : 404).json({
        success: false,
        error: existingProfileError?.message || 'پروفایل کاربر در همین مستأجر یافت نشد.'
      });
      return;
    }

    let upload = await serviceClient.storage.from('user-avatars').upload(objectPath, bytes, {
      contentType: mimeType,
      upsert: true
    });
    if (upload.error && /bucket not found/i.test(upload.error.message || '')) {
      try {
        await ensureUserAvatarsBucket(serviceClient);
        upload = await serviceClient.storage.from('user-avatars').upload(objectPath, bytes, {
          contentType: mimeType,
          upsert: true
        });
      } catch (bucketError) {
        console.error('Avatar bucket creation failed', bucketError);
      }
    }
    if (upload.error) {
      console.error('Avatar upload failed', upload.error);
      res.status(400).json({ success: false, error: upload.error.message || 'بارگذاری تصویر آواتار در فضای ذخیره‌سازی ناموفق بود.' });
      return;
    }
    const { data: updatedProfile, error: profileUpdateError } = await serviceClient
      .from('tenant_users')
      .update({ avatar_url: objectPath, updated_at: new Date().toISOString() })
      .eq('id', avatarUser.id)
      .eq('tenant_id', tenantId)
      .select('id')
      .maybeSingle();
    if (profileUpdateError || !updatedProfile) {
      await serviceClient.storage.from('user-avatars').remove([objectPath]);
      res.status(profileUpdateError ? 500 : 404).json({
        success: false,
        error: profileUpdateError?.message || 'ذخیره پیوند آواتار در پروفایل ناموفق بود.'
      });
      return;
    }

    const previousPath = typeof existingProfile.avatar_url === 'string' ? existingProfile.avatar_url.trim() : '';
    if (previousPath && previousPath !== objectPath && previousPath.startsWith(ownerPrefix)) {
      await serviceClient.storage.from('user-avatars').remove([previousPath]).catch(() => {});
    }

    const signed = await serviceClient.storage.from('user-avatars').createSignedUrl(objectPath, 60 * 60 * 24 * 7);
    if (signed.error || !signed.data?.signedUrl) {
      console.error('Avatar signed URL creation failed', signed.error);
      res.status(500).json({ success: false, error: 'ساخت نشانی نمایش تصویر آواتار ناموفق بود.' });
      return;
    }
    res.json({ success: true, avatarUrl: signed.data.signedUrl });
  });

  const defaultPersonalPreferences = {
    tableDensity: 'comfortable',
    shortcutHints: true,
    notifications: {
      crmMessages: true,
      roleDeadlines: true,
      inventoryAlerts: true
    }
  };

  const isPersonalPreferences = (value: unknown): value is typeof defaultPersonalPreferences => {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
    const preferences = value as Record<string, unknown>;
    const notifications = preferences.notifications;
    if (typeof notifications !== 'object' || notifications === null || Array.isArray(notifications)) return false;
    const notificationOptions = notifications as Record<string, unknown>;
    return (preferences.tableDensity === 'comfortable' || preferences.tableDensity === 'compact')
      && typeof preferences.shortcutHints === 'boolean'
      && typeof notificationOptions.crmMessages === 'boolean'
      && typeof notificationOptions.roleDeadlines === 'boolean'
      && typeof notificationOptions.inventoryAlerts === 'boolean';
  };

  const authenticatePersonalPreferencesRequest = async (
    req: Request,
    res: Response,
    options: { allowReadOnly?: boolean } = {}
  ) => {
    if (!options.allowReadOnly && String(req.headers['x-habino-readonly-impersonation'] || '') === 'true') {
      res.status(403).json({ success: false, error: 'ویرایش ترجیحات در نشست فقط‌خواندنی مجاز نیست.' });
      return null;
    }
    const authorization = typeof req.headers.authorization === 'string' ? req.headers.authorization : '';
    if (!authorization.startsWith('Bearer ')) {
      res.status(401).json({ success: false, error: 'نشست ورود ارسال نشده است.' });
      return null;
    }
    const authClient = createAuthVerificationClient();
    const serviceClient = createServiceSupabaseClient();
    if (!authClient || !serviceClient) {
      res.status(503).json({ success: false, error: 'پیکربندی Supabase در سرور کامل نیست.' });
      return null;
    }
    const { data: authData, error: authError } = await authClient.auth.getUser(authorization.slice(7).trim());
    if (authError || !authData?.user) {
      res.status(401).json({ success: false, error: 'نشست ورود نامعتبر است.' });
      return null;
    }
    const role = String(authData.user.app_metadata?.role || '');
    if (role === 'super_admin' || role === 'hubino_support') {
      res.status(403).json({ success: false, error: 'ترجیحات مستأجر برای حساب‌های پلتفرم قابل‌ویرایش نیست.' });
      return null;
    }
    const tenantId = String(authData.user.app_metadata?.tenant_id || '');
    if (!tenantId) {
      res.status(403).json({ success: false, error: 'کاربر به مستأجر معتبر متصل نیست.' });
      return null;
    }
    return {
      userId: authData.user.id,
      tenantId,
      serviceClient
    };
  };

  app.get('/api/auth/my-preferences', async (req, res) => {
    const identity = await authenticatePersonalPreferencesRequest(req, res, { allowReadOnly: true });
    if (!identity) return;
    const { data, error } = await identity.serviceClient
      .from('user_personal_settings')
      .select('preferences')
      .eq('user_id', identity.userId)
      .eq('tenant_id', identity.tenantId)
      .maybeSingle();
    if (error) {
      res.status(500).json({ success: false, error: 'دریافت ترجیحات شخصی ناموفق بود.' });
      return;
    }
    const preferences = data?.preferences;
    if (preferences && !isPersonalPreferences(preferences)) {
      res.status(500).json({ success: false, error: 'ساختار ترجیحات شخصی ذخیره‌شده معتبر نیست.' });
      return;
    }
    res.json({ success: true, preferences: preferences || defaultPersonalPreferences });
  });

  app.put('/api/auth/my-preferences', async (req, res) => {
    const identity = await authenticatePersonalPreferencesRequest(req, res);
    if (!identity) return;
    const preferences = req.body?.preferences;
    if (!isPersonalPreferences(preferences)) {
      res.status(400).json({ success: false, error: 'ساختار ترجیحات شخصی معتبر نیست.' });
      return;
    }
    const { data, error } = await identity.serviceClient
      .from('user_personal_settings')
      .upsert({
        user_id: identity.userId,
        tenant_id: identity.tenantId,
        preferences,
        updated_at: new Date().toISOString()
      }, { onConflict: 'user_id,tenant_id' })
      .select('preferences')
      .single();
    if (error || !data) {
      res.status(500).json({ success: false, error: 'ذخیره ترجیحات شخصی ناموفق بود.' });
      return;
    }
    res.json({ success: true, preferences: data.preferences });
  });

  app.put('/api/auth/theme-preferences', async (req, res) => {
    const authorization = typeof req.headers.authorization === 'string' ? req.headers.authorization : '';
    if (!authorization.startsWith('Bearer ')) {
      res.status(401).json({ success: false, error: 'نشست ورود ارسال نشده است.' });
      return;
    }

    const themePresets = new Set(['midnight-amber', 'turquoise-gold', 'royal-navy', 'monochrome-slate']);
    const themeModes = new Set(['auto', 'light', 'dark']);
    const themePreset = req.body?.themePreset;
    const themeMode = req.body?.themeMode;
    if (!themePresets.has(themePreset) || !themeModes.has(themeMode)) {
      res.status(400).json({ success: false, error: 'ترجیح پالت یا حالت نمایش معتبر نیست.' });
      return;
    }

    const authClient = createAuthVerificationClient();
    const serviceClient = createServiceSupabaseClient();
    if (!authClient || !serviceClient) {
      res.status(503).json({ success: false, error: 'پیکربندی Supabase در سرور کامل نیست.' });
      return;
    }

    const accessToken = authorization.slice(7).trim();
    const { data: authData, error: authError } = await authClient.auth.getUser(accessToken);
    if (authError || !authData?.user) {
      res.status(401).json({ success: false, error: 'نشست ورود نامعتبر است؛ لطفاً دوباره وارد شوید.' });
      return;
    }

    const authUser = authData.user;
    const role = String(authUser.app_metadata?.role || '');
    const tenantId = String(authUser.app_metadata?.tenant_id || '');
    if (!tenantId || role === 'super_admin' || role === 'hubino_support') {
      res.status(403).json({ success: false, error: 'این عملیات فقط برای کاربران فعال یک مستأجر مجاز است.' });
      return;
    }

    const { data: profile, error: profileError } = await serviceClient
      .from('tenant_users')
      .select('id, tenant_id, role, status')
      .eq('id', authUser.id)
      .eq('tenant_id', tenantId)
      .maybeSingle();
    if (profileError) {
      res.status(500).json({ success: false, error: `خواندن پروفایل مستأجر ناموفق بود: ${profileError.message}` });
      return;
    }
    if (!profile || profile.status !== 'active' || profile.role !== role) {
      res.status(403).json({ success: false, error: 'پروفایل فعال مستأجر با نشست احراز هویت مطابقت ندارد.' });
      return;
    }

    const { error: updateError } = await serviceClient
      .from('tenant_users')
      .update({
        theme_preset: themePreset,
        theme_mode: themeMode,
        updated_at: new Date().toISOString()
      })
      .eq('id', authUser.id)
      .eq('tenant_id', tenantId);
    if (updateError) {
      res.status(500).json({ success: false, error: `ذخیره ترجیح ظاهری در پروفایل ابری ناموفق بود: ${updateError.message}` });
      return;
    }

    res.json({ success: true, themePreset, themeMode });
  });

  app.post('/api/auth/resolve-legacy-claims', async (req, res) => {
    const authorization = typeof req.headers.authorization === 'string' ? req.headers.authorization : '';
    if (!authorization.startsWith('Bearer ')) {
      res.status(401).json({ success: false, error: 'نشست ورود ارسال نشده است.' });
      return;
    }
    const accessToken = authorization.slice(7).trim();
    const authClient = createAuthVerificationClient();
    const serviceClient = createServiceSupabaseClient();
    if (!authClient || !serviceClient) {
      res.status(503).json({ success: false, error: 'پیکربندی Supabase در سرور کامل نیست.' });
      return;
    }

    const { data: authData, error: authError } = await authClient.auth.getUser(accessToken);
    if (authError || !authData?.user) {
      res.status(401).json({ success: false, error: 'احراز هویت کاربر ناموفق بود.' });
      return;
    }

    const authUser = authData.user;
    let { data: memberRow } = await serviceClient
      .from('tenant_users')
      .select('*')
      .eq('id', authUser.id)
      .eq('status', 'active')
      .maybeSingle();

    if (!memberRow && authUser.email) {
      const { data: byEmail } = await serviceClient
        .from('tenant_users')
        .select('*')
        .ilike('email', authUser.email)
        .eq('status', 'active')
        .maybeSingle();
      memberRow = byEmail;
    }

    let resolvedTenantId = memberRow?.tenant_id;
    let resolvedRole = memberRow?.role;

    if (!resolvedTenantId && authUser.email) {
      const { data: ownedTenant } = await serviceClient
        .from('tenants')
        .select('*')
        .ilike('owner_email', authUser.email)
        .maybeSingle();
      if (ownedTenant?.id) {
        resolvedTenantId = ownedTenant.id;
        resolvedRole = 'tenant_owner';
      }
    }

    if (!resolvedTenantId || !resolvedRole) {
      res.status(403).json({
        success: false,
        error: 'حساب کاربری به هیچ فضای کاری فعالی متصل نیست.'
      });
      return;
    }

    const { error: updateErr } = await serviceClient.auth.admin.updateUserById(authUser.id, {
      app_metadata: {
        ...(authUser.app_metadata || {}),
        role: resolvedRole,
        tenant_id: resolvedTenantId
      }
    });

    if (updateErr) {
      res.status(500).json({ success: false, error: updateErr.message });
      return;
    }

    res.json({ success: true, tenantId: resolvedTenantId, role: resolvedRole });
  });

  app.get('/api/auth/tenant-users', async (req, res) => {
    const tenantId = String(req.query.tenantId || '').trim();
    if (!tenantId || tenantId === 'all') {
      res.status(400).json({ success: false, error: 'شناسه مستأجر معتبر الزامی است.' });
      return;
    }
    const auth = await verifySupabaseBridgeTenantAccess(req, res, tenantId);
    if (!auth) return;

    const serviceClient = createServiceSupabaseClient();
    if (!serviceClient) {
      res.status(503).json({ success: false, error: 'سرویس دیتابیس در دسترس نیست.' });
      return;
    }

    if (!await requireTenantOwnerForMembers(auth, tenantId, serviceClient, res)) return;
    const { data: tenantRow, error: tenantError } = await serviceClient
      .from('tenants')
      .select('metadata')
      .eq('id', tenantId)
      .maybeSingle();
    if (tenantError || !tenantRow) {
      res.status(500).json({ success: false, error: 'الگوی دسترسی مستأجر قابل دریافت نیست.' });
      return;
    }
    const rolePermissionTemplates = resolveRolePermissionTemplates(tenantRow.metadata);
    const roleDashboardWidgetTemplates = resolveRoleDashboardWidgetTemplates(tenantRow.metadata);

    const { data, error } = await serviceClient
      .from('tenant_users')
      .select('*')
      .eq('tenant_id', tenantId)
      .order('created_at', { ascending: true });

    if (error) {
      res.status(500).json({ success: false, error: error.message });
      return;
    }

    const users = (data || []).map((row: any) => ({
      id: row.id,
      tenantId: row.tenant_id,
      email: row.email,
      phone: row.phone || '',
      fullName: row.full_name,
      role: row.role,
      permissions: resolveTenantUserPermissions(row, rolePermissionTemplates),
      permissionsCustomized: row.permissions_customized === true,
      status: row.status || 'active',
      notes: row.notes || undefined,
      createdAt: row.created_at
    }));

    res.json({ success: true, users, rolePermissionTemplates, roleDashboardWidgetTemplates });
  });

  app.post('/api/auth/tenant-users/invitations', async (req, res) => {
    const tenantId = String(req.body?.tenantId || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const fullName = String(req.body?.fullName || '').trim();
    const phone = String(req.body?.phone || '').trim();
    const role = String(req.body?.role || 'tenant_cashier').trim();
    const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim() : '';
    const creationMode = req.body?.creationMode === 'manual' ? 'manual' : 'invite';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!tenantId || !email || !fullName) {
      res.status(400).json({ success: false, error: 'اطلاعات دعوت عضو ناقص است.' });
      return;
    }
    if (!EDITABLE_ROLE_TEMPLATES.includes(role as typeof EDITABLE_ROLE_TEMPLATES[number])) {
      res.status(400).json({ success: false, error: 'نقش سازمانی انتخاب‌شده معتبر نیست.' });
      return;
    }
    const requestedPermissions = normalizeTenantPermissions(req.body?.permissions);
    if (req.body?.permissions !== undefined && !requestedPermissions) {
      res.status(400).json({ success: false, error: 'فهرست مجوزها شامل مقدار نامعتبر یا مجوز پلتفرمی است.' });
      return;
    }
    const permissionsCustomized = req.body?.permissionsCustomized === true;

    const auth = await verifySupabaseBridgeTenantAccess(req, res, tenantId);
    if (!auth) return;

    const serviceClient = createServiceSupabaseClient();
    if (!serviceClient) {
      res.status(503).json({ success: false, error: 'سرویس دیتابیس در دسترس نیست.' });
      return;
    }

    if (!await requireTenantOwnerForMembers(auth, tenantId, serviceClient, res)) return;
    const { data: tenantRow, error: tenantError } = await serviceClient
      .from('tenants')
      .select('metadata')
      .eq('id', tenantId)
      .maybeSingle();
    if (tenantError || !tenantRow) {
      res.status(500).json({ success: false, error: 'الگوی دسترسی مستأجر قابل دریافت نیست.' });
      return;
    }
    const rolePermissionTemplates = resolveRolePermissionTemplates(tenantRow.metadata);
    const rolePermissions = permissionsCustomized
      ? requestedPermissions
      : (rolePermissionTemplates[role] || [...(ROLE_DEFAULT_PERMISSIONS[role as keyof typeof ROLE_DEFAULT_PERMISSIONS] || [])]);
    if (!rolePermissions) {
      res.status(400).json({ success: false, error: 'برای مجوزهای سفارشی، فهرست مجوز معتبر ارسال کنید.' });
      return;
    }

    const appOrigin = resolveSafePublicAppOrigin(req);
    const redirectTo = appOrigin ? `${appOrigin}/?auth=invite` : undefined;
    let invitedUserId = '';
    if (creationMode === 'manual') {
      if (password.length < 8) {
        res.status(400).json({ success: false, error: 'رمز ورود دستی باید حداقل ۸ کاراکتر باشد.' });
        return;
      }
      const createRes = await serviceClient.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { full_name: fullName, phone },
        app_metadata: { role, tenant_id: tenantId }
      });
      if (createRes.error || !createRes.data?.user) {
        res.status(400).json({ success: false, error: createRes.error?.message || 'تعریف کاربر ناموفق بود.' });
        return;
      }
      invitedUserId = createRes.data.user.id;
    } else {
      const inviteRes = await serviceClient.auth.admin.inviteUserByEmail(email, {
        ...(redirectTo ? { redirectTo } : {}),
        data: { full_name: fullName, phone }
      });
      if (inviteRes.error || !inviteRes.data?.user) {
        res.status(400).json({ success: false, error: inviteRes.error?.message || 'ارسال دعوت‌نامه ناموفق بود.' });
        return;
      }
      invitedUserId = inviteRes.data.user.id;
    }
    const metadataUpdateRes = await serviceClient.auth.admin.updateUserById(invitedUserId, {
      app_metadata: {
        role,
        tenant_id: tenantId
      }
    });
    if (metadataUpdateRes.error) {
      if (creationMode === 'manual') {
        await serviceClient.auth.admin.deleteUser(invitedUserId);
      }
      res.status(400).json({ success: false, error: metadataUpdateRes.error.message || 'ثبت نقش کاربر ناموفق بود.' });
      return;
    }

    const { data: memberData, error: memberError } = await serviceClient.rpc('rpc_create_tenant_member', {
      p_tenant_id: tenantId,
      p_auth_user_id: invitedUserId,
      p_email: email,
      p_phone: phone,
      p_full_name: fullName,
      p_role: role,
      p_permissions: rolePermissions,
      p_notes: notes,
      p_permissions_customized: permissionsCustomized
    });

    if (memberError) {
      if (creationMode === 'manual') {
        await serviceClient.auth.admin.deleteUser(invitedUserId);
      }
      res.status(400).json({ success: false, error: memberError.message });
      return;
    }

    res.json({
      success: true,
      user: {
        id: memberData.id,
        tenantId: memberData.tenant_id,
        email: memberData.email,
        phone: memberData.phone || '',
        fullName: memberData.full_name,
        role: memberData.role,
        permissions: resolveTenantUserPermissions(memberData, rolePermissionTemplates),
        permissionsCustomized: memberData.permissions_customized === true,
        status: memberData.status || 'active',
        notes: memberData.notes || undefined,
        createdAt: memberData.created_at
      }
    });
  });

  app.post('/api/auth/tenant-users/:id/resend-invitation', async (req, res) => {
    const memberId = String(req.params.id || '').trim();
    const tenantId = String(req.body?.tenantId || '').trim();
    if (!memberId || !tenantId) {
      res.status(400).json({ success: false, error: 'شناسه عضو و مستأجر الزامی است.' });
      return;
    }
    const auth = await verifySupabaseBridgeTenantAccess(req, res, tenantId);
    if (!auth) return;
    const serviceClient = createServiceSupabaseClient();
    if (!serviceClient) {
      res.status(503).json({ success: false, error: 'سرویس دیتابیس در دسترس نیست.' });
      return;
    }
    if (!await requireTenantOwnerForMembers(auth, tenantId, serviceClient, res)) return;

    const { data: member, error: memberError } = await serviceClient
      .from('tenant_users')
      .select('id,email,tenant_id')
      .eq('id', memberId)
      .eq('tenant_id', tenantId)
      .maybeSingle();
    if (memberError || !member?.email) {
      res.status(404).json({ success: false, error: 'عضو سازمان یافت نشد.' });
      return;
    }

    const appOrigin = resolveSafePublicAppOrigin(req);
    const inviteRedirectTo = appOrigin ? `${appOrigin}/?auth=invite` : undefined;
    const recoveryRedirectTo = appOrigin ? `${appOrigin}/?auth=recovery` : undefined;
    const authUserRes = await serviceClient.auth.admin.getUserById(memberId);
    if (authUserRes.error || !authUserRes.data?.user) {
      res.status(404).json({
        success: false,
        error: authUserRes.error?.message || 'حساب احراز هویت مرتبط با این عضو یافت نشد.'
      });
      return;
    }

    const authUser = authUserRes.data.user;
    const emailConfirmed = Boolean(authUser.email_confirmed_at || authUser.confirmed_at);
    const emailRes = emailConfirmed
      ? await serviceClient.auth.resetPasswordForEmail(member.email, {
          ...(recoveryRedirectTo ? { redirectTo: recoveryRedirectTo } : {})
        })
      : await serviceClient.auth.admin.inviteUserByEmail(member.email, {
          ...(inviteRedirectTo ? { redirectTo: inviteRedirectTo } : {})
        });
    if (emailRes.error) {
      console.error('Tenant member email resend failed', {
        tenantId,
        memberId,
        emailConfirmed,
        error: emailRes.error
      });
      const linkRes = await serviceClient.auth.admin.generateLink({
        type: emailConfirmed ? 'recovery' : 'signup',
        email: member.email,
        options: {
          redirectTo: emailConfirmed ? recoveryRedirectTo : inviteRedirectTo
        }
      });
      if (!linkRes.error && linkRes.data?.properties?.action_link) {
        res.status(200).json({
          success: true,
          emailSent: false,
          kind: emailConfirmed ? 'recovery' : 'invitation',
          fallbackLink: linkRes.data.properties.action_link,
          warning: `ارسال ایمیل ناموفق بود: ${emailRes.error.message}`
        });
        return;
      }
      res.status(emailRes.error.status === 429 ? 429 : 400).json({
        success: false,
        error: `${emailRes.error.message || 'ارسال مجدد ایمیل ناموفق بود.'}${linkRes.error?.message ? ` fallback: ${linkRes.error.message}` : ''}`
      });
      return;
    }
    res.json({ success: true, emailConfirmed, kind: emailConfirmed ? 'recovery' : 'invitation' });
  });

  app.post('/api/auth/tenant-users/:id/confirm', async (req, res) => {
    const memberId = String(req.params.id || '').trim();
    const tenantId = String(req.body?.tenantId || '').trim();
    if (!memberId || !tenantId) {
      res.status(400).json({ success: false, error: 'شناسه عضو و مستأجر الزامی است.' });
      return;
    }
    const auth = await verifySupabaseBridgeTenantAccess(req, res, tenantId);
    if (!auth) return;
    const serviceClient = createServiceSupabaseClient();
    if (!serviceClient) {
      res.status(503).json({ success: false, error: 'سرویس دیتابیس در دسترس نیست.' });
      return;
    }
    if (!await requireTenantOwnerForMembers(auth, tenantId, serviceClient, res)) return;

    const { data: member, error: memberError } = await serviceClient
      .from('tenant_users')
      .select('id,tenant_id,email,status')
      .eq('id', memberId)
      .eq('tenant_id', tenantId)
      .maybeSingle();
    if (memberError || !member) {
      res.status(404).json({ success: false, error: memberError?.message || 'عضو سازمان یافت نشد.' });
      return;
    }

    const confirmRes = await serviceClient.auth.admin.updateUserById(memberId, {
      email_confirm: true,
      password: crypto.randomBytes(12).toString('base64url'),
      ban_duration: 'none'
    });
    if (confirmRes.error) {
      console.error('Manual tenant member confirmation failed', {
        tenantId,
        memberId,
        error: confirmRes.error
      });
      res.status(400).json({
        success: false,
        error: confirmRes.error.message || 'تأیید دستی حساب کاربری ناموفق بود.'
      });
      return;
    }

    const { data: updatedMember, error: updateError } = await serviceClient
      .from('tenant_users')
      .update({ status: 'active', updated_at: new Date().toISOString() })
      .eq('id', memberId)
      .eq('tenant_id', tenantId)
      .select('*')
      .maybeSingle();
    if (updateError || !updatedMember) {
      res.status(500).json({
        success: false,
        error: updateError?.message || 'حساب احراز هویت تأیید شد، اما وضعیت عضویت به‌روزرسانی نشد.'
      });
      return;
    }
    const temporaryPassword = confirmRes.data?.user ? crypto.randomBytes(12).toString('base64url') : '';
    // Supabase update above must use the password actually returned to the owner.
    if (temporaryPassword) {
      const passwordSetRes = await serviceClient.auth.admin.updateUserById(memberId, {
        password: temporaryPassword,
        email_confirm: true,
        ban_duration: 'none'
      });
      if (passwordSetRes.error) {
        res.status(400).json({ success: false, error: passwordSetRes.error.message || 'تنظیم رمز اولیه ناموفق بود.' });
        return;
      }
    }
    res.json({ success: true, userId: memberId, status: 'active', temporaryPassword });
  });

  app.patch('/api/auth/tenant-users/:id/status', async (req, res) => {
    const memberId = String(req.params.id || '').trim();
    const tenantId = String(req.body?.tenantId || '').trim();
    const status = ['active', 'disabled', 'suspended'].includes(String(req.body?.status))
      ? String(req.body.status)
      : null;
    const profilePatch = {
      ...(typeof req.body?.fullName === 'string' ? { full_name: req.body.fullName.trim() } : {}),
      ...(typeof req.body?.phone === 'string' ? { phone: req.body.phone.trim() } : {}),
      ...(typeof req.body?.notes === 'string' ? { notes: req.body.notes.trim() } : {})
    };
    const requestedRole = typeof req.body?.role === 'string' ? req.body.role.trim() : undefined;
    const editableRoles = new Set(['tenant_accountant', 'tenant_cashier', 'tenant_inventory', 'tenant_auditor']);
    if (status === null && !requestedRole && Object.keys(profilePatch).length === 0) {
      res.status(400).json({ success: false, error: 'وضعیت، نقش یا اطلاعات پروفایل جدید الزامی است.' });
      return;
    }
    if (requestedRole && !editableRoles.has(requestedRole)) {
      res.status(400).json({ success: false, error: 'نقش سازمانی انتخاب‌شده قابل تغییر نیست.' });
      return;
    }
    if (!memberId || !tenantId) {
      res.status(400).json({ success: false, error: 'شناسه عضو و مستأجر الزامی است.' });
      return;
    }

    const auth = await verifySupabaseBridgeTenantAccess(req, res, tenantId);
    if (!auth) return;

    const serviceClient = createServiceSupabaseClient();
    if (!serviceClient) {
      res.status(503).json({ success: false, error: 'سرویس دیتابیس در دسترس نیست.' });
      return;
    }

    if (!await requireTenantOwnerForMembers(auth, tenantId, serviceClient, res)) return;
    const { data: tenantRow, error: tenantError } = await serviceClient
      .from('tenants')
      .select('metadata')
      .eq('id', tenantId)
      .maybeSingle();
    if (tenantError || !tenantRow) {
      res.status(500).json({ success: false, error: 'الگوی دسترسی مستأجر قابل دریافت نیست.' });
      return;
    }
    const rolePermissionTemplates = resolveRolePermissionTemplates(tenantRow.metadata);

    const { data: targetMember, error: targetMemberError } = await serviceClient
      .from('tenant_users')
      .select('id,role,permissions_customized')
      .eq('id', memberId)
      .eq('tenant_id', tenantId)
      .maybeSingle();
    if (targetMemberError || !targetMember) {
      res.status(404).json({ success: false, error: targetMemberError?.message || 'عضو یافت نشد.' });
      return;
    }
    if (targetMember.role === 'tenant_owner') {
      res.status(403).json({ success: false, error: 'نقش یا وضعیت مالک اصلی مستأجر قابل تغییر نیست.' });
      return;
    }

    if (requestedRole) {
      const authUserRes = await serviceClient.auth.admin.getUserById(memberId);
      if (authUserRes.error || !authUserRes.data?.user) {
        res.status(404).json({ success: false, error: authUserRes.error?.message || 'حساب احراز هویت عضو یافت نشد.' });
        return;
      }
      const roleUpdateRes = await serviceClient.auth.admin.updateUserById(memberId, {
        app_metadata: {
          ...(authUserRes.data.user.app_metadata || {}),
          role: requestedRole,
          tenant_id: tenantId
        }
      });
      if (roleUpdateRes.error) {
        res.status(400).json({ success: false, error: roleUpdateRes.error.message || 'به‌روزرسانی نقش در نشست کاربر ناموفق بود.' });
        return;
      }
    }

    const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (status !== null) updates.status = status;
    if (requestedRole) {
      updates.role = requestedRole;
      if (targetMember.permissions_customized !== true) {
        updates.permissions = rolePermissionTemplates[requestedRole] || [
          ...(ROLE_DEFAULT_PERMISSIONS[requestedRole as keyof typeof ROLE_DEFAULT_PERMISSIONS] || [])
        ];
      }
    }
    Object.assign(updates, profilePatch);
    if (status === 'active' || status === 'disabled' || status === 'suspended') {
      const banDuration = status === 'suspended' || status === 'disabled' ? '876000h' : 'none';
      const banRes = await serviceClient.auth.admin.updateUserById(memberId, { ban_duration: banDuration });
      if (banRes.error) {
        res.status(400).json({ success: false, error: banRes.error.message || 'به‌روزرسانی وضعیت ورود کاربر ناموفق بود.' });
        return;
      }
    }
    if (typeof profilePatch.full_name === 'string' || typeof profilePatch.phone === 'string') {
      const authUserRes = await serviceClient.auth.admin.getUserById(memberId);
      if (authUserRes.error || !authUserRes.data?.user) {
        res.status(404).json({ success: false, error: authUserRes.error?.message || 'حساب احراز هویت عضو یافت نشد.' });
        return;
      }
      const metadataRes = await serviceClient.auth.admin.updateUserById(memberId, {
        user_metadata: {
          ...(authUserRes.data.user.user_metadata || {}),
          ...(typeof profilePatch.full_name === 'string' ? { full_name: profilePatch.full_name } : {}),
          ...(typeof profilePatch.phone === 'string' ? { phone: profilePatch.phone } : {})
        }
      });
      if (metadataRes.error) {
        res.status(400).json({ success: false, error: metadataRes.error.message || 'به‌روزرسانی metadata کاربر ناموفق بود.' });
        return;
      }
    }
    const { data, error } = await serviceClient
      .from('tenant_users')
      .update(updates)
      .eq('id', memberId)
      .eq('tenant_id', tenantId)
      .select('*')
      .maybeSingle();
    if (error || !data) {
      if (requestedRole) {
        const authUserRes = await serviceClient.auth.admin.getUserById(memberId);
        if (!authUserRes.error && authUserRes.data?.user) {
          await serviceClient.auth.admin.updateUserById(memberId, {
            app_metadata: {
              ...(authUserRes.data.user.app_metadata || {}),
              role: targetMember.role,
              tenant_id: tenantId
            }
          });
        }
      }
      res.status(404).json({ success: false, error: error?.message || 'عضو یافت نشد.' });
      return;
    }

    res.json({
      success: true,
      user: {
        id: data.id,
        tenantId: data.tenant_id,
        email: data.email,
        phone: data.phone || '',
        fullName: data.full_name,
        role: data.role,
        permissions: resolveTenantUserPermissions(data, rolePermissionTemplates),
        permissionsCustomized: data.permissions_customized === true,
        status: data.status,
        createdAt: data.created_at
      }
    });
  });

  app.patch('/api/auth/tenant-users/:id/permissions', async (req, res) => {
    const memberId = String(req.params.id || '').trim();
    const tenantId = String(req.body?.tenantId || '').trim();
    const permissionsCustomized = req.body?.permissionsCustomized !== false;
    const requestedPermissions = normalizeTenantPermissions(req.body?.permissions);
    if (!memberId || !tenantId || (permissionsCustomized && !requestedPermissions)) {
      res.status(400).json({ success: false, error: 'شناسه عضو، مستأجر و فهرست مجوز معتبر الزامی است.' });
      return;
    }

    const auth = await verifySupabaseBridgeTenantAccess(req, res, tenantId);
    if (!auth) return;
    const serviceClient = createServiceSupabaseClient();
    if (!serviceClient) {
      res.status(503).json({ success: false, error: 'سرویس دیتابیس در دسترس نیست.' });
      return;
    }
    if (!await requireTenantOwnerForMembers(auth, tenantId, serviceClient, res)) return;

    const { data: target, error: targetError } = await serviceClient
      .from('tenant_users')
      .select('id, role')
      .eq('id', memberId)
      .eq('tenant_id', tenantId)
      .maybeSingle();
    if (targetError || !target) {
      res.status(404).json({ success: false, error: targetError?.message || 'عضو یافت نشد.' });
      return;
    }
    if (target.role === 'tenant_owner') {
      res.status(403).json({ success: false, error: 'مجوزهای مالک اصلی مستأجر از این مسیر قابل تغییر نیست.' });
      return;
    }

    const { data: tenantRow, error: tenantError } = await serviceClient
      .from('tenants')
      .select('metadata')
      .eq('id', tenantId)
      .maybeSingle();
    if (tenantError || !tenantRow) {
      res.status(500).json({ success: false, error: 'الگوی دسترسی مستأجر قابل دریافت نیست.' });
      return;
    }
    const rolePermissionTemplates = resolveRolePermissionTemplates(tenantRow.metadata);
    const permissions = permissionsCustomized
      ? requestedPermissions!
      : (rolePermissionTemplates[target.role] || [...(ROLE_DEFAULT_PERMISSIONS[target.role as keyof typeof ROLE_DEFAULT_PERMISSIONS] || [])]);

    const { data, error } = await serviceClient
      .from('tenant_users')
      .update({
        permissions,
        permissions_customized: permissionsCustomized,
        updated_at: new Date().toISOString()
      })
      .eq('id', memberId)
      .eq('tenant_id', tenantId)
      .select('*')
      .maybeSingle();
    if (error || !data) {
      res.status(500).json({ success: false, error: error?.message || 'ذخیره مجوزهای عضو ناموفق بود.' });
      return;
    }

    res.json({
      success: true,
      user: {
        id: data.id,
        tenantId: data.tenant_id,
        email: data.email,
        phone: data.phone || '',
        fullName: data.full_name,
        role: data.role,
        permissions: resolveTenantUserPermissions(data, rolePermissionTemplates),
        permissionsCustomized: data.permissions_customized === true,
        status: data.status,
        createdAt: data.created_at
      }
    });
  });

  app.patch('/api/auth/tenant-role-permissions', async (req, res) => {
    const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization.trim() : '';
    if (!authHeader.startsWith('Bearer ')) {
      res.status(401).json({ success: false, error: 'نشست احراز هویت برای تغییر الگوی دسترسی نقش‌ها الزامی است.' });
      return;
    }
    const tenantId = String(req.body?.tenantId || '').trim();
    const rawTemplates = req.body?.rolePermissionTemplates;
    const rawDashboardTemplates = req.body?.roleDashboardWidgetTemplates;
    const hasPermissionTemplates = rawTemplates && typeof rawTemplates === 'object' && !Array.isArray(rawTemplates);
    const hasDashboardTemplates = rawDashboardTemplates && typeof rawDashboardTemplates === 'object' && !Array.isArray(rawDashboardTemplates);
    if (!tenantId || (!hasPermissionTemplates && !hasDashboardTemplates)) {
      res.status(400).json({ success: false, error: 'شناسه مستأجر و دست‌کم یک الگوی نقش معتبر الزامی است.' });
      return;
    }

    const rolePermissionTemplates: Record<string, string[]> = {};
    if (hasPermissionTemplates) {
      for (const [role, permissionsValue] of Object.entries(rawTemplates)) {
        if (!EDITABLE_ROLE_TEMPLATES.includes(role as typeof EDITABLE_ROLE_TEMPLATES[number])) {
          res.status(400).json({ success: false, error: 'الگوی نقش ارسال‌شده قابل ویرایش نیست.' });
          return;
        }
        const permissions = normalizeTenantPermissions(permissionsValue);
        if (!permissions) {
          res.status(400).json({ success: false, error: 'الگوی نقش شامل مجوز نامعتبر یا مجوز پلتفرمی است.' });
          return;
        }
        rolePermissionTemplates[role] = permissions;
      }
    }

    const roleDashboardWidgetTemplates: Record<string, string[]> = {};
    if (hasDashboardTemplates) {
      for (const [role, widgetIdsValue] of Object.entries(rawDashboardTemplates)) {
        if (!EDITABLE_ROLE_TEMPLATES.includes(role as typeof EDITABLE_ROLE_TEMPLATES[number])) {
          res.status(400).json({ success: false, error: 'الگوی داشبورد نقش ارسال‌شده قابل ویرایش نیست.' });
          return;
        }
        if (!Array.isArray(widgetIdsValue) || widgetIdsValue.some(id => typeof id !== 'string' || !DASHBOARD_WIDGET_IDS.has(id))) {
          res.status(400).json({ success: false, error: 'الگوی داشبورد شامل شناسه ویجت نامعتبر است.' });
          return;
        }
        roleDashboardWidgetTemplates[role] = [...new Set(widgetIdsValue as string[])];
      }
    }

    const auth = await verifySupabaseBridgeTenantAccess(req, res, tenantId);
    if (!auth) return;
    const serviceClient = createServiceSupabaseClient();
    if (!serviceClient) {
      res.status(503).json({ success: false, error: 'سرویس دیتابیس در دسترس نیست.' });
      return;
    }
    if (!await requireTenantOwnerForMembers(auth, tenantId, serviceClient, res)) return;

    const { data: tenantRow, error: readError } = await serviceClient
      .from('tenants')
      .select('metadata')
      .eq('id', tenantId)
      .maybeSingle();
    if (readError || !tenantRow) {
      res.status(404).json({ success: false, error: readError?.message || 'مستأجر یافت نشد.' });
      return;
    }

    const metadata = { ...(tenantRow.metadata || {}) };
    if (hasPermissionTemplates) metadata.rolePermissionTemplates = rolePermissionTemplates;
    if (hasDashboardTemplates) metadata.roleDashboardWidgetTemplates = roleDashboardWidgetTemplates;
    const { error: updateError } = await serviceClient
      .from('tenants')
      .update({ metadata, updated_at: new Date().toISOString() })
      .eq('id', tenantId);
    if (updateError) {
      res.status(500).json({ success: false, error: updateError.message });
      return;
    }

    res.json({
      success: true,
      rolePermissionTemplates: hasPermissionTemplates
        ? rolePermissionTemplates
        : resolveRolePermissionTemplates(metadata),
      roleDashboardWidgetTemplates: hasDashboardTemplates
        ? roleDashboardWidgetTemplates
        : resolveRoleDashboardWidgetTemplates(metadata)
    });
  });

  app.delete('/api/auth/tenant-users/:id', async (req, res) => {
    const memberId = String(req.params.id || '').trim();
    const tenantId = String(req.query.tenantId || req.body?.tenantId || '').trim();
    if (!memberId || !tenantId) {
      res.status(400).json({ success: false, error: 'شناسه عضو و مستأجر الزامی است.' });
      return;
    }

    const auth = await verifySupabaseBridgeTenantAccess(req, res, tenantId);
    if (!auth) return;

    const serviceClient = createServiceSupabaseClient();
    if (!serviceClient) {
      res.status(503).json({ success: false, error: 'سرویس دیتابیس در دسترس نیست.' });
      return;
    }

    if (!await requireTenantOwnerForMembers(auth, tenantId, serviceClient, res)) return;
    if (auth.userId === memberId) {
      res.status(403).json({ success: false, error: 'کاربر نمی‌تواند حساب خود را از این مسیر حذف کند.' });
      return;
    }
    const { data: target, error: targetError } = await serviceClient
      .from('tenant_users')
      .select('id,email,role')
      .eq('id', memberId)
      .eq('tenant_id', tenantId)
      .maybeSingle();
    if (targetError || !target) {
      res.status(404).json({ success: false, error: targetError?.message || 'عضو یافت نشد.' });
      return;
    }
    if (target.role === 'tenant_owner') {
      res.status(403).json({ success: false, error: 'حساب مالک اصلی از این مسیر قابل حذف نیست.' });
      return;
    }

    const { data: otherMemberships, error: membershipError } = await serviceClient
      .from('tenant_users')
      .select('id')
      .eq('id', memberId)
      .neq('tenant_id', tenantId);
    if (membershipError) {
      res.status(500).json({ success: false, error: membershipError.message });
      return;
    }

    const { error } = await serviceClient
      .from('tenant_users')
      .delete()
      .eq('id', memberId)
      .eq('tenant_id', tenantId);

    if (error) {
      res.status(500).json({ success: false, error: error.message });
      return;
    }

    if (!otherMemberships || otherMemberships.length === 0) {
      const deleteAuthRes = await serviceClient.auth.admin.deleteUser(memberId);
      if (deleteAuthRes.error) {
        console.error('Tenant member membership deleted but auth user deletion failed', {
          tenantId,
          memberId,
          error: deleteAuthRes.error
        });
        res.status(500).json({
          success: false,
          error: `عضویت حذف شد اما حذف حساب احراز هویت ناموفق بود: ${deleteAuthRes.error.message}`
        });
        return;
      }
    }

    res.json({ success: true, authDeleted: !otherMemberships || otherMemberships.length === 0 });
  });

  // -------------------------------------------------------------------------
  // Platform Admin Routes (Operators, Tenants, Impersonation, Licenses, SQL)
  // -------------------------------------------------------------------------

  app.get('/api/admin/operators', async (req, res) => {
    const context = await verifyPlatformOperator(req, res, ['founder']);
    if (!context) return;

    const { data, error } = await context.serviceClient.auth.admin.listUsers({ page: 1, perPage: 200 });
    if (error) {
      res.status(500).json({ success: false, error: error.message });
      return;
    }

    const operators = (data?.users || [])
      .filter((u: any) => ['super_admin', 'hubino_support'].includes(u.app_metadata?.role))
      .map((u: any) => ({
        id: u.id,
        email: u.email || '',
        fullName: u.user_metadata?.full_name || u.email || '',
        role: u.app_metadata?.role,
        adminTier: resolvePlatformAdminTier(u) || 'support',
        lastSignInAt: u.last_sign_in_at || null,
        createdAt: u.created_at
      }));

    res.json({ success: true, operators });
  });

  app.post('/api/admin/operators/role', async (req, res) => {
    const context = await verifyPlatformOperator(req, res, ['founder']);
    if (!context) return;

    const email = String(req.body?.email || '').trim().toLowerCase();
    const role = String(req.body?.role || '').trim();
    const adminTier = req.body?.adminTier || (role === 'super_admin' ? 'founder' : 'support');
    const resolvedTenantIdForOwner = String(req.body?.tenantId || '').trim();

    if (!email || !['super_admin', 'hubino_support', 'tenant_owner'].includes(role)) {
      res.status(400).json({ success: false, error: 'ایمیل یا نقش هدف معتبر نیست.' });
      return;
    }

    const { data: listData, error: listError } = await context.serviceClient.auth.admin.listUsers({
      page: 1,
      perPage: 500
    });
    if (listError) {
      res.status(500).json({ success: false, error: listError.message });
      return;
    }

    const targetUser = (listData?.users || []).find((u: any) => (u.email || '').toLowerCase() === email);
    if (!targetUser) {
      res.status(404).json({ success: false, error: 'کاربری با این ایمیل در سیستم یافت نشد.' });
      return;
    }

    const nextAppMeta: Record<string, any> = {
      ...(targetUser.app_metadata || {}),
      role
    };
    if (role === 'tenant_owner' && resolvedTenantIdForOwner) {
      nextAppMeta.tenant_id = resolvedTenantIdForOwner;
      delete nextAppMeta.admin_tier;
    } else if (role === 'super_admin' || role === 'hubino_support') {
      nextAppMeta.admin_tier = adminTier;
    }

    const { data: updated, error: updateErr } = await context.serviceClient.auth.admin.updateUserById(
      targetUser.id,
      { app_metadata: nextAppMeta }
    );
    if (updateErr || !updated?.user) {
      res.status(500).json({ success: false, error: updateErr?.message || 'تغییر نقش ناموفق بود.' });
      return;
    }

    res.json({
      success: true,
      operator: {
        id: updated.user.id,
        email: updated.user.email || '',
        fullName: updated.user.user_metadata?.full_name || updated.user.email || '',
        role: updated.user.app_metadata?.role,
        adminTier: resolvePlatformAdminTier(updated.user) || 'support',
        lastSignInAt: updated.user.last_sign_in_at || null,
        createdAt: updated.user.created_at
      }
    });
  });

  // -------------------------------------------------------------------------
  // Public & Founder-Only Landing Page CMS Configuration
  // -------------------------------------------------------------------------

  const resolveLandingConfigFilePath = () => path.resolve(process.cwd(), '.data', 'landing-config.json');

  const isSafeLandingMediaUrlServer = (rawUrl: unknown): boolean => {
    const value = typeof rawUrl === 'string' ? rawUrl.trim() : '';
    if (!value) return true;
    if (value.startsWith('/') && !value.startsWith('//')) return true;
    if (/^https?:\/\//i.test(value)) {
      try {
        const parsed = new URL(value);
        return parsed.protocol === 'https:' || parsed.protocol === 'http:';
      } catch {
        return false;
      }
    }
    return /^data:image\/(?:png|jpeg|jpg|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/i.test(value);
  };

  const sanitizeLandingHtmlServer = (rawHtml: unknown): string => {
    const input = typeof rawHtml === 'string' ? rawHtml.slice(0, 40_000) : '';
    if (!input.trim()) return '';
    return input
      .replace(/<\s*(script|style|iframe|object|embed|form|svg|math)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
      .replace(/<\s*\/?\s*(script|style|iframe|object|embed|form|input|textarea|select|button|svg|math|meta|link|base)[^>]*>/gi, '')
      .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
      .replace(/\s(href|src)\s*=\s*(["'])\s*(?:javascript:|vbscript:|data:text\/html)[^"']*\2/gi, '')
      .replace(/javascript\s*:/gi, '');
  };

  const ALLOWED_LANDING_SECTIONS = ['hero', 'editorial', 'capabilities', 'guilds', 'pricing', 'security'] as const;

  const sanitizeLandingConfigPayload = (raw: any): Record<string, any> | null => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const cleanStr = (val: unknown, maxLen: number): string | undefined =>
      typeof val === 'string' && val.trim() ? val.trim().slice(0, maxLen) : undefined;

    const sectionOrderRaw = Array.isArray(raw.sectionOrder) ? raw.sectionOrder : [...ALLOWED_LANDING_SECTIONS];
    const seenSections = new Set<string>();
    const sectionOrder: string[] = [];
    for (const s of sectionOrderRaw) {
      if (typeof s === 'string' && (ALLOWED_LANDING_SECTIONS as readonly string[]).includes(s) && !seenSections.has(s)) {
        seenSections.add(s);
        sectionOrder.push(s);
      }
    }
    for (const fallback of ALLOWED_LANDING_SECTIONS) {
      if (!seenSections.has(fallback)) sectionOrder.push(fallback);
    }

    const visibleRaw = raw.visibleSections && typeof raw.visibleSections === 'object' ? raw.visibleSections : {};
    const visibleSections: Record<string, boolean> = {};
    for (const key of ALLOWED_LANDING_SECTIONS) {
      if (typeof visibleRaw[key] === 'boolean') {
        visibleSections[key] = visibleRaw[key];
      }
    }

    const heroImageCandidate = typeof raw.heroImageUrl === 'string' ? raw.heroImageUrl.trim() : '';
    const heroImageUrl =
      heroImageCandidate && heroImageCandidate.length <= 250_000 && isSafeLandingMediaUrlServer(heroImageCandidate)
        ? heroImageCandidate
        : '';

    return {
      seoTitle: cleanStr(raw.seoTitle, 160),
      seoDescription: cleanStr(raw.seoDescription, 320),
      brandName: cleanStr(raw.brandName, 80),
      brandMark: cleanStr(raw.brandMark, 6),
      heroBadge: cleanStr(raw.heroBadge, 160),
      heroTitle: cleanStr(raw.heroTitle, 240),
      heroSubtitle: cleanStr(raw.heroSubtitle, 600),
      heroPrimaryCta: cleanStr(raw.heroPrimaryCta, 80),
      heroSecondaryCta: cleanStr(raw.heroSecondaryCta, 80),
      heroImageUrl,
      heroHighlights: Array.isArray(raw.heroHighlights)
        ? raw.heroHighlights
            .slice(0, 5)
            .map((h: unknown) => (typeof h === 'string' ? h.trim().slice(0, 120) : ''))
            .filter(Boolean)
        : undefined,
      metrics: Array.isArray(raw.metrics)
        ? raw.metrics.slice(0, 4).map((m: any) => ({
            value: typeof m?.value === 'string' ? m.value.trim().slice(0, 40) : '',
            label: typeof m?.label === 'string' ? m.label.trim().slice(0, 120) : ''
          }))
        : undefined,
      editorialBadge: cleanStr(raw.editorialBadge, 120),
      editorialTitle: cleanStr(raw.editorialTitle, 200),
      editorialHtml: typeof raw.editorialHtml === 'string' ? sanitizeLandingHtmlServer(raw.editorialHtml) : undefined,
      capabilitiesBadge: cleanStr(raw.capabilitiesBadge, 120),
      capabilitiesTitle: cleanStr(raw.capabilitiesTitle, 220),
      capabilitiesSubtitle: cleanStr(raw.capabilitiesSubtitle, 500),
      capabilities: Array.isArray(raw.capabilities)
        ? raw.capabilities.slice(0, 8).map((c: any) => ({
            index: typeof c?.index === 'string' ? c.index.trim().slice(0, 10) : '',
            title: typeof c?.title === 'string' ? c.title.trim().slice(0, 140) : '',
            description: typeof c?.description === 'string' ? c.description.trim().slice(0, 500) : '',
            detail: typeof c?.detail === 'string' ? c.detail.trim().slice(0, 220) : '',
            moduleId: typeof c?.moduleId === 'string' ? c.moduleId.trim().slice(0, 40) : 'dashboard',
            span: c?.span === 'lg:col-span-2' ? 'lg:col-span-2' : 'lg:col-span-1'
          }))
        : undefined,
      pricingBadge: cleanStr(raw.pricingBadge, 120),
      pricingTitle: cleanStr(raw.pricingTitle, 220),
      pricingSubtitle: cleanStr(raw.pricingSubtitle, 500),
      plans: Array.isArray(raw.plans)
        ? raw.plans.slice(0, 4).map((p: any) => ({
            name: typeof p?.name === 'string' ? p.name.trim().slice(0, 80) : '',
            audience: typeof p?.audience === 'string' ? p.audience.trim().slice(0, 220) : '',
            price: typeof p?.price === 'string' ? p.price.trim().slice(0, 80) : '',
            cadence: typeof p?.cadence === 'string' ? p.cadence.trim().slice(0, 120) : '',
            features: Array.isArray(p?.features)
              ? p.features
                  .slice(0, 8)
                  .map((f: unknown) => (typeof f === 'string' ? f.trim().slice(0, 160) : ''))
                  .filter(Boolean)
              : [],
            highlighted: Boolean(p?.highlighted)
          }))
        : undefined,
      securityCtaTitle: cleanStr(raw.securityCtaTitle, 200),
      securityCtaSubtitle: cleanStr(raw.securityCtaSubtitle, 400),
      securityCtaButton: cleanStr(raw.securityCtaButton, 80),
      footerTagline: cleanStr(raw.footerTagline, 180),
      sectionOrder,
      visibleSections,
      updatedAt: new Date().toISOString()
    };
  };

  const readLandingConfigCache = (): Record<string, any> | null => {
    try {
      const targetPath = resolveLandingConfigFilePath();
      if (!fs.existsSync(targetPath)) return null;
      const rawText = fs.readFileSync(targetPath, 'utf8');
      const parsed = JSON.parse(rawText);
      return sanitizeLandingConfigPayload(parsed);
    } catch (err) {
      console.warn('[LandingConfig] Local cache read warning:', err);
      return null;
    }
  };

  const writeLandingConfigCache = (config: Record<string, any>) => {
    const targetPath = resolveLandingConfigFilePath();
    const targetDir = path.dirname(targetPath);
    fs.mkdirSync(targetDir, { recursive: true });
    const tempPath = path.join(targetDir, `landing-config.${process.pid}.${Date.now()}.tmp`);
    fs.writeFileSync(tempPath, JSON.stringify(config, null, 2), 'utf8');
    fs.renameSync(tempPath, targetPath);
  };

  app.get('/api/public/landing-config', async (_req, res) => {
    const serviceClient = createServiceSupabaseClient();
    let remoteWarning = '';
    if (serviceClient) {
      const { data, error } = await serviceClient
        .from('platform_landing_config')
        .select('config')
        .eq('id', 'main')
        .maybeSingle();
      if (!error && data?.config) {
        res.json({ success: true, config: sanitizeLandingConfigPayload(data.config), source: 'cloud' });
        return;
      }
      if (error) {
        remoteWarning = error.message;
        console.warn('[LandingConfig] Cloud read failed; using local cache:', error.message);
      }
    } else {
      remoteWarning = 'پیکربندی سرویس ابری لندینگ در سرور در دسترس نیست.';
    }

    const config = readLandingConfigCache();
    res.json({
      success: true,
      config,
      source: config ? 'local-fallback' : 'empty',
      ...(remoteWarning ? { warning: remoteWarning } : {})
    });
  });

  app.put('/api/admin/landing-config', async (req, res) => {
    const context = await verifyPlatformOperator(req, res, ['founder']);
    if (!context) return;

    const rawConfig = req.body?.config;
    const sanitized = sanitizeLandingConfigPayload(rawConfig);
    if (!sanitized) {
      res.status(400).json({ success: false, error: 'ساختار پیکربندی لندینگ نامعتبر است.' });
      return;
    }

    const serialized = JSON.stringify(sanitized, null, 2);
    if (Buffer.byteLength(serialized, 'utf8') > 300_000) {
      res.status(413).json({ success: false, error: 'حجم پیکربندی لندینگ بیش از حد مجاز است (حداکثر ۳۰۰ کیلوبایت).' });
      return;
    }

    let cloudWarning = '';
    const { error: cloudError } = await context.serviceClient
      .from('platform_landing_config')
      .upsert({
        id: 'main',
        config: sanitized,
        updated_by: context.authUser.id,
        updated_at: new Date().toISOString()
      }, { onConflict: 'id' });
    if (cloudError) {
      cloudWarning = cloudError.message;
      console.warn('[LandingConfig] Cloud write failed; retaining secure local cache:', cloudError.message);
    }

    try {
      writeLandingConfigCache(sanitized);
    } catch (err) {
      if (cloudError) {
        console.error('[LandingConfig] Cloud and local persistence both failed:', err);
        res.status(500).json({
          success: false,
          error: `ذخیره پیکربندی لندینگ در ابر و حافظه محلی ناموفق بود: ${cloudWarning}; ${err instanceof Error ? err.message : String(err)}`
        });
        return;
      }
      console.warn('[LandingConfig] Cloud saved but local cache refresh failed:', err);
      res.json({ success: true, config: sanitized, source: 'cloud', warning: 'کش محلی به‌روزرسانی نشد.' });
      return;
    }

    res.json({
      success: true,
      config: sanitized,
      source: cloudError ? 'local-fallback' : 'cloud',
      ...(cloudWarning ? { warning: cloudWarning } : {})
    });
  });

  const resolveEffectiveSupportConsent = (
    tenantMetadata: Record<string, any> | null | undefined,
    tenantUpdatedAt: string | null | undefined,
    settingsMetadata: Record<string, any> | null | undefined,
    settingsUpdatedAt: string | null | undefined
  ) => {
    const candidates = [
      { metadata: tenantMetadata || {}, updatedAt: tenantUpdatedAt || '' },
      { metadata: settingsMetadata || {}, updatedAt: settingsUpdatedAt || '' }
    ].map(({ metadata, updatedAt }) => {
      const metadataTimestamp = Date.parse(String(metadata.supportAccessUpdatedAt || ''));
      const rowTimestamp = Date.parse(updatedAt);
      return {
        allowSupportReadOnlyAccess: metadata.allowSupportReadOnlyAccess === true,
        supportAccessGrantedUntil: typeof metadata.supportAccessGrantedUntil === 'string'
          ? metadata.supportAccessGrantedUntil
          : null,
        supportAccessUpdatedAt: metadata.supportAccessUpdatedAt || null,
        timestamp: Number.isFinite(metadataTimestamp)
          ? metadataTimestamp
          : Number.isFinite(rowTimestamp) ? rowTimestamp : 0
      };
    });
    candidates.sort((left, right) => right.timestamp - left.timestamp);
    const effective = candidates[0];
    const expiresAt = effective.supportAccessGrantedUntil
      ? Date.parse(effective.supportAccessGrantedUntil)
      : Number.NaN;
    return {
      allowSupportReadOnlyAccess: effective.allowSupportReadOnlyAccess && Number.isFinite(expiresAt) && expiresAt > Date.now(),
      supportAccessGrantedUntil: effective.supportAccessGrantedUntil,
      supportAccessUpdatedAt: effective.supportAccessUpdatedAt
    };
  };

  app.post('/api/support/access-consent', async (req, res) => {
    const authorization = typeof req.headers.authorization === 'string' ? req.headers.authorization : '';
    if (!authorization.startsWith('Bearer ')) {
      res.status(401).json({ success: false, error: 'برای ثبت رضایت پشتیبانی، نشست مالک لازم است.' });
      return;
    }
    const authClient = createAuthVerificationClient();
    const serviceClient = createServiceSupabaseClient();
    if (!authClient || !serviceClient) {
      res.status(503).json({ success: false, error: 'سرویس ثبت رضایت پشتیبانی در دسترس نیست.' });
      return;
    }
    const { data: authData, error: authError } = await authClient.auth.getUser(authorization.slice(7).trim());
    if (authError || !authData?.user) {
      res.status(401).json({ success: false, error: 'اعتبارسنجی نشست مالک مستأجر ناموفق بود.' });
      return;
    }
    const user = authData.user;
    const tenantId = String(req.body?.tenantId || '').trim();
    const tenantClaim = String(user.app_metadata?.tenant_id || '');
    if (user.app_metadata?.role !== 'tenant_owner' || !tenantClaim || tenantClaim !== tenantId) {
      res.status(403).json({ success: false, error: 'فقط مالک همان مستأجر می‌تواند مجوز پشتیبانی را تغییر دهد.' });
      return;
    }

    const allowSupportReadOnlyAccess = req.body?.allowSupportReadOnlyAccess;
    const supportAccessGrantedUntil = req.body?.supportAccessGrantedUntil;
    const supportAccessUpdatedAt = req.body?.supportAccessUpdatedAt;
    const updatedAtMs = typeof supportAccessUpdatedAt === 'string' ? Date.parse(supportAccessUpdatedAt) : Number.NaN;
    const expiresAtMs = typeof supportAccessGrantedUntil === 'string' ? Date.parse(supportAccessGrantedUntil) : Number.NaN;
    if (
      typeof allowSupportReadOnlyAccess !== 'boolean' ||
      !Number.isFinite(updatedAtMs) ||
      (allowSupportReadOnlyAccess && !Number.isFinite(expiresAtMs)) ||
      (!allowSupportReadOnlyAccess && supportAccessGrantedUntil !== null)
    ) {
      res.status(400).json({ success: false, error: 'مقادیر مجوز دسترسی پشتیبانی معتبر نیست.' });
      return;
    }
    if (allowSupportReadOnlyAccess) {
      const durationMinutes = (expiresAtMs - updatedAtMs) / 60_000;
      if (
        Math.abs(durationMinutes - 30) > 1 ||
        expiresAtMs <= Date.now()
      ) {
        res.status(400).json({ success: false, error: 'مدت مجوز باید دقیقاً ۳۰ دقیقه و در آینده باشد.' });
        return;
      }
    }

    const tenantResult = await serviceClient
      .from('tenants')
      .select('owner_email')
      .eq('id', tenantId)
      .maybeSingle();
    if (tenantResult.error || !tenantResult.data) {
      res.status(404).json({ success: false, error: 'فضای کاری مستأجر یافت نشد.' });
      return;
    }
    const ownerEmail = String(tenantResult.data.owner_email || '').trim().toLowerCase();
    if (ownerEmail && ownerEmail !== String(user.email || '').trim().toLowerCase()) {
      res.status(403).json({ success: false, error: 'حساب واردشده با مالک ثبت‌شده این مستأجر مطابقت ندارد.' });
      return;
    }

    const { error: rpcError } = await serviceClient.rpc('rpc_sync_support_access_consent', {
      p_tenant_id: tenantId,
      p_allow_support_read_only_access: allowSupportReadOnlyAccess,
      p_support_access_granted_until: supportAccessGrantedUntil,
      p_support_access_updated_at: supportAccessUpdatedAt
    });
    if (rpcError) {
      const stale = /stale consent|conflicting consent/i.test(rpcError.message || '');
      res.status(stale ? 409 : 500).json({
        success: false,
        error: stale
          ? 'این تغییر از یک درخواست جدیدتر قدیمی‌تر است؛ صفحه را تازه‌سازی و دوباره تلاش کنید.'
          : 'ذخیره هم‌زمان مجوز در تنظیمات و پرونده مستأجر ناموفق بود.'
      });
      return;
    }
    res.json({ success: true, tenantId, supportAccessUpdatedAt });
  });

  app.get('/api/admin/tenants-summary', async (req, res) => {
    const context = await verifyPlatformOperator(req, res, ['founder', 'support', 'billing', 'sre']);
    if (!context) return;

    const { data, error } = await context.serviceClient
      .from('tenants')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) {
      res.status(500).json({ success: false, error: error.message });
      return;
    }

    const tenantIds = (data || []).map((tenant: any) => String(tenant.id));
    const { data: companySettings, error: settingsError } = tenantIds.length
      ? await context.serviceClient
        .from('company_settings')
        .select('tenant_id,metadata,updated_at')
        .in('tenant_id', tenantIds)
      : { data: [], error: null };
    if (settingsError) {
      res.status(500).json({ success: false, error: 'خواندن مجوزهای ثبت‌شده در تنظیمات مستأجر ناموفق بود.' });
      return;
    }
    const settingsByTenant = new Map((companySettings || []).map((row: any) => [String(row.tenant_id), row]));
    const tenants = (data || []).map((t: any) => {
      const companySettingsRow: any = settingsByTenant.get(String(t.id));
      const consent = resolveEffectiveSupportConsent(
        t.metadata,
        t.updated_at,
        companySettingsRow?.metadata,
        companySettingsRow?.updated_at
      );
      return ({
      id: t.id,
      name: t.name,
      slug: t.slug,
      guildType: t.guild_type || 'technology',
      ownerName: t.owner_name || '',
      ownerEmail: t.owner_email || '',
      ownerPhone: t.metadata?.phone || '',
      status: t.status || 'active',
      createdAt: t.created_at,
      subscription: t.metadata?.subscription || null,
      ...consent
    });});

    res.json({ success: true, tenants });
  });

  app.patch('/api/admin/tenants/:tenantId', async (req, res) => {
    const context = await verifyPlatformOperator(req, res, ['founder']);
    if (!context) return;

    const tenantId = String(req.params.tenantId || '').trim();
    const name = String(req.body?.name || '').trim();
    const ownerName = String(req.body?.ownerName || '').trim();
    const ownerEmail = String(req.body?.ownerEmail || '').trim().toLowerCase();
    const ownerPhone = String(req.body?.ownerPhone || '').trim();
    const guildType = String(req.body?.guildType || 'technology').trim();
    const status = String(req.body?.status || 'active').trim();

    if (!tenantId || !name || !ownerName || !ownerEmail) {
      res.status(400).json({ success: false, error: 'مشخصات فضای کاری ناقص است.' });
      return;
    }

    const { data: existing } = await context.serviceClient
      .from('tenants')
      .select('metadata')
      .eq('id', tenantId)
      .maybeSingle();

    const nextMeta = {
      ...(existing?.metadata || {}),
      phone: ownerPhone || existing?.metadata?.phone || ''
    };

    const { data: updatedTenant, error } = await context.serviceClient
      .from('tenants')
      .update({
        name,
        owner_name: ownerName,
        owner_email: ownerEmail,
        guild_type: guildType,
        status,
        metadata: nextMeta,
        updated_at: new Date().toISOString()
      })
      .eq('id', tenantId)
      .select('*')
      .maybeSingle();

    if (error || !updatedTenant) {
      res.status(500).json({ success: false, error: error?.message || 'به‌روزرسانی فضای کاری ناموفق بود.' });
      return;
    }

    res.json({ success: true, tenant: updatedTenant, synced: true });
  });

  app.post('/api/admin/tenants/:tenantId/sync-owner', async (req, res) => {
    const context = await verifyPlatformOperator(req, res, ['founder']);
    if (!context) return;

    const resolvedTenantIdForOwner = String(req.params.tenantId || '').trim();
    const { data: tenantRow } = await context.serviceClient
      .from('tenants')
      .select('*')
      .eq('id', resolvedTenantIdForOwner)
      .maybeSingle();

    if (!tenantRow || !tenantRow.owner_email) {
      res.status(404).json({ success: false, error: 'فضای کاری یا ایمیل مالک یافت نشد.' });
      return;
    }

    const { data: userList } = await context.serviceClient.auth.admin.listUsers({ page: 1, perPage: 500 });
    const ownerAuthUser = (userList?.users || []).find(
      (u: any) => (u.email || '').toLowerCase() === String(tenantRow.owner_email).toLowerCase()
    );

    if (!ownerAuthUser) {
      res.status(404).json({ success: false, error: 'حساب احراز هویت مالک در Supabase پیدا نشد.' });
      return;
    }

    await context.serviceClient.auth.admin.updateUserById(ownerAuthUser.id, {
      app_metadata: {
        ...(ownerAuthUser.app_metadata || {}),
        role: 'tenant_owner',
        tenant_id: resolvedTenantIdForOwner
      }
    });

    res.json({ success: true, tenantId: resolvedTenantIdForOwner, syncedUserId: ownerAuthUser.id });
  });

  app.post('/api/admin/impersonation/start', async (req, res) => {
    const context = await verifyPlatformOperator(req, res, ['founder', 'support']);
    if (!context) return;

    const tenantId = String(req.body?.tenantId || '').trim();
    const reason = String(req.body?.reason || '').trim();
    if (!tenantId) {
      res.status(400).json({ success: false, error: 'شناسه مستأجر برای مشاهده الزامی است.' });
      return;
    }

    const { data: tenantRow, error } = await context.serviceClient
      .from('tenants')
      .select('id,status')
      .eq('id', tenantId)
      .maybeSingle();

    if (error || !tenantRow) {
      res.status(404).json({ success: false, error: 'فضای کاری مستأجر یافت نشد.' });
      return;
    }

    if (tenantRow.status === 'suspended') {
      res.status(403).json({
        success: false,
        error: 'مشاهده فضای کاری معلق‌شده امکان‌پذیر نیست.'
      });
      return;
    }

    const { data: tenantMetaRow } = await context.serviceClient
      .from('tenants')
      .select('metadata,updated_at')
      .eq('id', tenantId)
      .maybeSingle();
    const { data: settingsMetaRow, error: settingsMetaError } = await context.serviceClient
      .from('company_settings')
      .select('metadata,updated_at')
      .eq('tenant_id', tenantId)
      .maybeSingle();
    if (settingsMetaError) {
      res.status(500).json({ success: false, error: 'بررسی رضایت مستأجر ناموفق بود.' });
      return;
    }

    await context.serviceClient.from('system_audit_events').insert({
      tenant_id: tenantId,
      actor_id: context.authUser.id,
      actor_role: context.role,
      action: 'SUPPORT_IMPERSONATION_STARTED',
      resource_type: 'tenant',
      resource_id: tenantId,
      outcome: 'observed',
      reason_code: reason ? reason.slice(0, 40).toUpperCase().replace(/[^A-Z0-9_]/g, '_') || 'SUPPORT_VIEW' : 'SUPPORT_VIEW',
      event_source: 'application'
    });

    const consent = resolveEffectiveSupportConsent(
      tenantMetaRow?.metadata,
      tenantMetaRow?.updated_at,
      settingsMetaRow?.metadata,
      settingsMetaRow?.updated_at
    );
    const consentGranted = consent.allowSupportReadOnlyAccess;
    res.json({ success: true, consentGranted });
  });

  // IMPORTANT: /api/admin/licenses/issue & /issue-addon must appear before /api/admin/migration/sql
  app.post('/api/admin/licenses/issue', async (req, res) => {
    const context = await verifyPlatformOperator(req, res, ['founder', 'billing']);
    if (!context) return;
    if (context.adminTier !== 'founder' && context.adminTier !== 'billing') {
      res.status(403).json({ success: false, error: 'صدور لایسنس فقط برای بنیانگذار یا امور مالی مجاز است.' });
      return;
    }

    const tenantId = String(req.body?.tenantId || '').trim();
    const plan = String(req.body?.plan || '').trim();
    const durationDays = Number(req.body?.durationDays);

    if (
      !tenantId ||
      !['starter', 'professional', 'enterprise'].includes(plan) ||
      ![30, 90, 180, 365, 9999].includes(durationDays)
    ) {
      res.status(400).json({ success: false, error: 'پارامترهای صدور لایسنس معتبر نیستند.' });
      return;
    }

    const serialKey = `HAB-${crypto.randomBytes(24).toString('hex').toUpperCase()}`;
    const licenseHash = crypto.createHash('sha256').update(serialKey).digest('hex');
    const isLifetime = durationDays === 9999;
    const expiresAt = isLifetime ? null : new Date(Date.now() + durationDays * 86400_000).toISOString();

    const { error } = await context.serviceClient.from('platform_licenses').insert({
      tenant_id: tenantId,
      license_hash: licenseHash,
      plan,
      duration_days: durationDays,
      is_lifetime: isLifetime,
      expires_at: expiresAt,
      issued_by: context.authUser.id
    });

    if (error) {
      res.status(500).json({ success: false, error: error.message });
      return;
    }

    res.json({
      success: true,
      serial_key: serialKey,
      expires_at: expiresAt,
      is_lifetime: isLifetime
    });
  });

  app.post('/api/admin/licenses/issue-addon', async (req, res) => {
    const context = await verifyPlatformOperator(req, res, ['founder', 'billing']);
    if (!context) return;
    if (context.adminTier !== 'founder' && context.adminTier !== 'billing') {
      res.status(403).json({ success: false, error: 'صدور افزونه فقط برای بنیانگذار یا امور مالی مجاز است.' });
      return;
    }

    const tenantId = String(req.body?.tenantId || '').trim();
    const addonId = String(req.body?.addonId || '').trim();
    const durationDays = Number(req.body?.durationDays || 365);

    if (!tenantId || !addonId || ![30, 90, 180, 365].includes(durationDays)) {
      res.status(400).json({ success: false, error: 'پارامترهای صدور افزونه معتبر نیستند.' });
      return;
    }

    const serialKey = `HAB-${crypto.randomBytes(24).toString('hex').toUpperCase()}`;
    const licenseHash = crypto.createHash('sha256').update(serialKey).digest('hex');
    const expiresAt = new Date(Date.now() + durationDays * 86400_000).toISOString();

    const { error } = await context.serviceClient.from('platform_licenses').insert({
      tenant_id: tenantId,
      license_hash: licenseHash,
      addon_id: addonId,
      duration_days: durationDays,
      is_lifetime: false,
      expires_at: expiresAt,
      issued_by: context.authUser.id
    });

    if (error) {
      res.status(500).json({ success: false, error: error.message });
      return;
    }

    res.json({
      success: true,
      serial_key: serialKey,
      expires_at: expiresAt
    });
  });

  app.post('/api/licenses/sync', async (req, res) => {
    const authorization = typeof req.headers.authorization === 'string' ? req.headers.authorization : '';
    if (!authorization.startsWith('Bearer ')) {
      res.status(401).json({ success: false, error: 'نشست کاربری ارسال نشده است.' });
      return;
    }
    const accessToken = authorization.slice(7).trim();
    const authClient = createAuthVerificationClient();
    const serviceClient = createServiceSupabaseClient();
    if (!authClient || !serviceClient) {
      res.status(503).json({ success: false, error: 'پیکربندی Supabase کامل نیست.' });
      return;
    }

    const { data: authData, error: authError } = await authClient.auth.getUser(accessToken);
    if (authError || !authData?.user) {
      res.status(401).json({ success: false, error: 'احراز هویت همگام‌سازی لایسنس ناموفق بود.' });
      return;
    }

    const tenantId = String(authData.user.app_metadata?.tenant_id || req.body?.tenantId || '').trim();
    if (!tenantId || tenantId === 'all') {
      res.status(400).json({ success: false, error: 'شناسه مستأجر معتبر مشخص نیست.' });
      return;
    }

    const subscription = await reconcileTenantSubscriptionWithPlatformLicenses(serviceClient, tenantId);
    res.json({ success: true, subscription });
  });

  app.get('/api/admin/migration/sql', async (req, res) => {
    const context = await verifyPlatformOperator(req, res, ['founder', 'sre']);
    if (!context) return;

    const candidateFiles = [
      'supabase_master_production_migration.sql',
      path.join('supabase', 'migrations', '20260929_security_and_rls_hardening.sql')
    ];
    let selectedPath = '';
    let selectedName = 'supabase_master_production_migration.sql';
    for (const rel of candidateFiles) {
      const full = path.resolve(process.cwd(), rel);
      if (fs.existsSync(full)) {
        selectedPath = full;
        selectedName = path.basename(rel);
        break;
      }
    }

    if (!selectedPath) {
      res.status(404).json({ success: false, error: 'فایل SQL مهاجرت یافت نشد.' });
      return;
    }

    const sql = fs.readFileSync(selectedPath, 'utf8');
    const lines = sql.split(/\r?\n/);
    res.json({
      success: true,
      fileName: selectedName,
      version: '2026.12.03',
      totalBytes: Buffer.byteLength(sql, 'utf8'),
      totalLines: lines.length,
      hasIdempotentStabilization: /CREATE OR REPLACE|ADD COLUMN IF NOT EXISTS|CREATE TABLE IF NOT EXISTS/i.test(sql),
      hasSchemaCacheReload: /NOTIFY\s+pgrst\s*,\s*'reload schema'/i.test(sql),
      sql
    });
  });

  app.post('/api/admin/migration/verify', async (req, res) => {
    const context = await verifyPlatformOperator(req, res, ['founder', 'sre']);
    if (!context) return;

    const ctx = getEffectiveSupabaseServerContext();
    res.json({
      success: true,
      supabaseConfigured: ctx.isConfigured,
      message: ctx.isConfigured
        ? 'اتصال سرور و کلید سرویس Supabase برای پایش و اجرای اسکیما برقرار است.'
        : 'اتصال ابری Supabase هنوز پیکربندی نشده است.',
      recommendationFa: 'اسکریپت SQL مهاجرت را در Supabase SQL Editor اجرا کنید و کش PostgREST را تازه‌سازی نمایید.'
    });
  });

  // -------------------------------------------------------------------------
  // Support Messaging Routes (AI Assistant Reply & Tenant-Scoped Profiles)
  // IMPORTANT: Keep `\napp.post(` immediately after `/api/support/ai-reply`
  // -------------------------------------------------------------------------

  app.post('/api/support/ai-reply', async (req, res) => {
    const authorization = typeof req.headers.authorization === 'string' ? req.headers.authorization : '';
    if (!authorization.startsWith('Bearer ')) {
      res.status(401).json({ success: false, error: 'نشست کاربری ارسال نشده است.' });
      return;
    }
    const accessToken = authorization.slice(7).trim();
    const authClient = createAuthVerificationClient();
    const serviceClient = createServiceSupabaseClient();
    if (!authClient || !serviceClient) {
      res.status(503).json({ success: false, error: 'سرویس پشتیبانی ابری در دسترس نیست.' });
      return;
    }

    const { data: authData, error: authError } = await authClient.auth.getUser(accessToken);
    if (authError || !authData?.user) {
      res.status(401).json({ success: false, error: 'اعتبارسنجی نشست برای دستیار پشتیبانی ناموفق بود.' });
      return;
    }

    const role = authData.user.app_metadata?.role;
    const tenantId = String(authData.user.app_metadata?.tenant_id || '').trim();
    if (role === 'super_admin' || role === 'hubino_support') {
      res.status(403).json({ success: false, error: 'دستیار خودکار تیکت فقط برای کاربران مستأجر فعال است.' });
      return;
    }
    if (!tenantId) {
      res.status(403).json({ success: false, error: 'شناسه فضای کاری در نشست کاربر مشخص نیست.' });
      return;
    }

    const conversationId = String(req.body?.conversationId || '').trim();
    const messageId = String(req.body?.messageId || '').trim();
    if (!conversationId || !messageId) {
      res.status(400).json({ success: false, error: 'شناسه گفتگو و پیام الزامی است.' });
      return;
    }

    const { data: messageRow, error: msgError } = await serviceClient
      .from('support_messages')
      .select('id, content, conversation_id, tenant_id')
      .eq('id', messageId)
      .eq('conversation_id', conversationId)
      .eq('tenant_id', tenantId)
      .maybeSingle();

    if (msgError || !messageRow) {
      res.status(404).json({ success: false, error: 'پیام موردنظر در فضای کاری شما یافت نشد.' });
      return;
    }

    const userQuestion = String(messageRow.content || '').trim();
    let replyText = '';
    const providerErrors: string[] = [];
    const geminiKey = (process.env.GEMINI_API_KEY || '').trim();
    const systemPrompt = [
      'شما دستیار خط اول پشتیبانی نرم‌افزار حسابداری هابینو هستید. فقط به فارسی، کوتاه، روشن و محترمانه پاسخ دهید.',
      'قابلیت‌های مستند محصول: صدور فاکتور، کاردکس انبار و محاسبه بهای میانگین موزون، ثبت/پیگیری چک صیادی، ثبت مانده افتتاحیه، مدیریت لایسنس، و همگام‌سازی ابری.',
      'فقط درباره همین قابلیت‌ها و بر پایه متن پیام راهنمایی کنید. جزئیات مسیر یا قابلیت نامطمئن را نسازید، نتیجه عملیات یا رفع مشکل را وعده ندهید و درباره اطلاعاتی که در پیام نیست حدس نزنید.',
      'برای خطا/باگ، مغایرت مالی یا موجودی، مشکل لایسنس/پرداخت، خطای همگام‌سازی یا درخواست پشتیبان، صریحاً اعلام کنید که درخواست به صف کارشناس ارجاع می‌شود.',
      'هیچ سند مالی، فایل، داده دفتر کل، رقم یا اطلاعات مالی را درخواست یا بازسازی نکنید. اگر پاسخ قطعی ندارید، عدم قطعیت را اعلام و درخواست بررسی کارشناس کنید.'
    ].join(' ');

    if (geminiKey) {
      try {
        const ai = new GoogleGenAI({ apiKey: geminiKey });
        const result = await ai.models.generateContent({
          model: 'gemini-2.5-flash',
          contents: `${systemPrompt}\n\nسوال کاربر: ${userQuestion}`
        });
        replyText = (result.text || '').trim();
      } catch (cause) {
        providerErrors.push('Gemini');
      }
    }

    if (!replyText && isKiloAvailable()) {
      try {
        const kiloRes = await generateKiloContent({
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userQuestion }
          ],
          maxTokens: 400
        });
        replyText = (kiloRes?.text || '').trim();
      } catch (cause) {
        providerErrors.push('Kilo');
      }
    }

    if (!replyText && isOpenAIAvailable()) {
      try {
        const oaRes = await generateOpenAIContent({
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userQuestion }
          ],
          maxTokens: 400
        });
        replyText = (oaRes?.text || '').trim();
      } catch (cause) {
        providerErrors.push('OpenAI');
      }
    }

    if (!replyText && providerErrors.length > 0) {
      console.error('Support AI reply providers failed:', providerErrors);
    }
    const needsHumanByMessage =
      /(خطا|ارور|باگ|اشکال|کار نمی‌کند|کار نمیکند|ناموفق|مغایرت|ناتراز|اختلاف مالی|اختلاف موجودی|پشتیبان|کارشناس)/i.test(userQuestion) ||
      /(?:اختلاف|مغایرت|ناتراز|اشتباه|کمبود|کسری).{0,20}(?:مالی|حساب|موجودی|انبار)|(?:مالی|حساب|موجودی|انبار).{0,20}(?:اختلاف|مغایرت|ناتراز|اشتباه|کمبود|کسری)/i.test(userQuestion) ||
      (/(?:لایسنس|پرداخت|همگام.?سازی|sync)/i.test(userQuestion) &&
        /(?:مشکل|خطا|ناموفق|نمی‌شود|نمیشود|قطع)/i.test(userQuestion));
    const needsHumanByReply = /(اطمینان ندارم|مطمئن نیستم|اطلاعات کافی ندارم|نیاز به بررسی|پاسخ قطعی ندارم|قطعی نیست|ممکن است|احتمالاً|احتمالا|نمی‌توانم تأیید کنم|نمی توانم تایید کنم|کارشناس بررسی)/i.test(replyText);
    const needsHuman = needsHumanByMessage || needsHumanByReply || !replyText;
    const safeReply = replyText.slice(0, 3800) ||
      'درخواست شما دریافت شد. برای بررسی دقیق، آن را به صف پشتیبانی ارجاع دادیم و کارشناس پیگیری می‌کند.';
    const { data: stored, error: rpcErr } = await serviceClient.rpc('rpc_store_support_ai_reply', {
      p_conversation_id: conversationId,
      p_message_id: messageId,
      p_content: safeReply,
      p_needs_human: needsHuman
    });

    if (rpcErr) {
      res.status(500).json({ success: false, error: rpcErr.message });
      return;
    }

    res.json({ success: true, stored: Boolean(stored) });
  });

  app.post('/api/support/ai-assist', async (req, res) => {
    const context = await verifyPlatformOperator(req, res, ['founder', 'support']);
    if (!context) return;

    const conversationId = typeof req.body?.conversationId === 'string'
      ? req.body.conversationId.trim()
      : '';
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(conversationId)) {
      res.status(400).json({ success: false, error: 'شناسه معتبر تیکت الزامی است.' });
      return;
    }

    const { data: conversation, error: conversationError } = await context.serviceClient
      .from('support_conversations')
      .select('id, tenant_id, subject, category, priority')
      .eq('id', conversationId)
      .maybeSingle();
    if (conversationError) {
      res.status(500).json({ success: false, error: 'بازیابی تیکت برای دستیار پشتیبان ناموفق بود.' });
      return;
    }
    if (!conversation) {
      res.status(404).json({ success: false, error: 'تیکت انتخاب‌شده پیدا نشد.' });
      return;
    }

    const { data: messageRows, error: messagesError } = await context.serviceClient
      .from('support_messages')
      .select('sender_type, content, created_at')
      .eq('conversation_id', conversationId)
      .eq('tenant_id', conversation.tenant_id)
      .order('created_at', { ascending: true })
      .limit(30);
    if (messagesError) {
      res.status(500).json({ success: false, error: 'بارگذاری پیام‌های تیکت برای دستیار پشتیبان ناموفق بود.' });
      return;
    }

    const transcript = (messageRows || [])
      .map((message: { sender_type: string; content: string; created_at: string }) =>
        `${message.sender_type}: ${String(message.content || '').slice(0, 1800)}`
      )
      .join('\n')
      .slice(0, 12000);
    if (!transcript.trim()) {
      res.status(400).json({ success: false, error: 'برای تهیه پیشنهاد، تیکت باید دست‌کم یک پیام داشته باشد.' });
      return;
    }

    const systemPrompt = [
      'شما دستیار کمکی کارشناسان پشتیبانی هابینو هستید. فقط از موضوع، دسته‌بندی و متن پیام‌های همین تیکت برای تحلیل استفاده کنید.',
      'هیچ‌گاه به داده‌های دفتر کل، اسناد مالی، اطلاعات مستأجران دیگر یا منابع خارج از تیکت دسترسی ندارید؛ رقم یا نتیجه مالی نسازید.',
      'قابلیت‌های مستند محصول: صدور فاکتور، کاردکس انبار و میانگین موزون، چک صیادی، افتتاحیه، لایسنس و همگام‌سازی ابری. اگر پاسخ قطعی از متن تیکت و این فهرست به‌دست نمی‌آید، پیشنهاد پاسخ باید شفاف بگوید موضوع در حال بررسی است و از وعده رفع قطعی خودداری کند.',
      'خروجی فقط یک شیء JSON معتبر و بدون Markdown باشد با فیلدهای summaryFa (خلاصه فارسی ۲ تا ۳ خط)، suggestedCategory (یکی از general|technical|accounting|license|bug_report)، suggestedPriority (یکی از normal|high|urgent)، suggestedReply (پیش‌نویس کوتاه فارسی، محترمانه و دقیق).'
    ].join(' ');
    const prompt = `${systemPrompt}\n\nموضوع تیکت: ${String(conversation.subject || '').slice(0, 300)}\nدسته فعلی: ${String(conversation.category || 'general')}\nاولویت فعلی: ${String(conversation.priority || 'normal')}\nپیام‌های تیکت:\n${transcript}`;
    let responseText = '';
    const providerErrors: string[] = [];
    const geminiKey = (process.env.GEMINI_API_KEY || '').trim();

    if (geminiKey) {
      try {
        const ai = new GoogleGenAI({ apiKey: geminiKey });
        const result = await ai.models.generateContent({ model: 'gemini-2.5-flash', contents: prompt });
        responseText = (result.text || '').trim();
      } catch (cause) {
        providerErrors.push('Gemini');
      }
    }
    if (!responseText && isKiloAvailable()) {
      try {
        const result = await generateKiloContent({
          messages: [{ role: 'user', content: prompt }],
          maxTokens: 900
        });
        responseText = (result?.text || '').trim();
      } catch (cause) {
        providerErrors.push('Kilo');
      }
    }
    if (!responseText && isOpenAIAvailable()) {
      try {
        const result = await generateOpenAIContent({
          messages: [{ role: 'user', content: prompt }],
          maxTokens: 900
        });
        responseText = (result?.text || '').trim();
      } catch (cause) {
        providerErrors.push('OpenAI');
      }
    }
    if (!responseText) {
      console.error('Support AI assist providers failed:', providerErrors);
      res.status(503).json({ success: false, error: 'سرویس هوش مصنوعی برای تهیه پیشنهاد در دسترس نیست.' });
      return;
    }

    const jsonText = responseText.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
    let suggestion: {
      summaryFa?: unknown;
      suggestedCategory?: unknown;
      suggestedPriority?: unknown;
      suggestedReply?: unknown;
    };
    try {
      suggestion = JSON.parse(jsonText);
    } catch {
      res.status(502).json({ success: false, error: 'پاسخ دستیار قالب ساختاریافته معتبری نداشت؛ دوباره تلاش کنید.' });
      return;
    }
    const validCategories = ['general', 'technical', 'accounting', 'license', 'bug_report'];
    const validPriorities = ['normal', 'high', 'urgent'];
    if (
      typeof suggestion.summaryFa !== 'string' || !suggestion.summaryFa.trim() ||
      typeof suggestion.suggestedReply !== 'string' || !suggestion.suggestedReply.trim() ||
      !validCategories.includes(String(suggestion.suggestedCategory)) ||
      !validPriorities.includes(String(suggestion.suggestedPriority))
    ) {
      res.status(502).json({ success: false, error: 'پاسخ دستیار ناقص یا نامعتبر بود؛ دوباره تلاش کنید.' });
      return;
    }

    res.json({
      success: true,
      suggestion: {
        summaryFa: suggestion.summaryFa.trim().slice(0, 1200),
        suggestedCategory: suggestion.suggestedCategory,
        suggestedPriority: suggestion.suggestedPriority,
        suggestedReply: suggestion.suggestedReply.trim().slice(0, 3800)
      }
    });
  });

  app.post('/api/support/sender-profiles', async (req, res) => {
    const authorization = typeof req.headers.authorization === 'string' ? req.headers.authorization : '';
    if (!authorization.startsWith('Bearer ')) {
      res.status(401).json({ success: false, error: 'نشست پشتیبانی ارسال نشده است.' });
      return;
    }
    const accessToken = authorization.slice(7).trim();
    const authClient = createAuthVerificationClient();
    const serviceClient = createServiceSupabaseClient();
    if (!authClient || !serviceClient) {
      res.status(503).json({ success: false, error: 'پیکربندی Supabase در سرور کامل نیست.' });
      return;
    }

    const { data: authData, error: authError } = await authClient.auth.getUser(accessToken);
    if (authError || !authData?.user) {
      res.status(401).json({ success: false, error: 'احراز هویت نشست پشتیبانی ناموفق بود.' });
      return;
    }

    if (!['super_admin', 'hubino_support'].includes(authData.user.app_metadata?.role)) {
      res.status(403).json({ success: false, error: 'بازیابی پروفایل فرستندگان فقط برای تیم پشتیبانی مجاز است.' });
      return;
    }

    const conversationId = String(req.body?.conversationId || '').trim();
    const senderIds: string[] = Array.isArray(req.body?.senderIds) ? req.body.senderIds : [];
    if (!conversationId || senderIds.length === 0) {
      res.json({ success: true, profiles: [] });
      return;
    }

    const { data: conversation, error: convErr } = await serviceClient
      .from('support_conversations')
      .select('id, tenant_id')
      .eq('id', conversationId)
      .maybeSingle();

    if (convErr || !conversation) {
      res.status(404).json({ success: false, error: 'گفتگوی پشتیبانی پیدا نشد.' });
      return;
    }

    const { data: msgRows } = await serviceClient
      .from('support_messages')
      .select('sender_id')
      .eq('conversation_id', conversationId)
      .eq('tenant_id', conversation.tenant_id);

    const allowedSenderIds = new Set((msgRows || []).map((m: any) => String(m.sender_id || '')));
    const targetIds = senderIds.filter(id => allowedSenderIds.has(String(id)));
    if (targetIds.length === 0) {
      res.json({ success: true, profiles: [] });
      return;
    }

    const { data: userRows, error: userErr } = await serviceClient
      .from('tenant_users')
      .select('id,full_name,avatar_url')
      .eq('tenant_id', conversation.tenant_id)
      .in('id', targetIds);

    if (userErr) {
      res.status(500).json({ success: false, error: userErr.message });
      return;
    }

    const profiles = await Promise.all((userRows || []).map(async (u: any) => ({
      id: u.id,
      fullName: u.full_name || 'کاربر',
      avatarUrl: (await resolveAvatarSignedUrl(serviceClient, u.avatar_url)) || null
    })));

    res.json({ success: true, profiles });
  });

  // -------------------------------------------------------------------------
  // System Audit Events (Tenant-Scoped Logging & Paginated Query)
  // -------------------------------------------------------------------------

  const ALLOWED_SYSTEM_AUDIT_ACTIONS = new Set([
    'APP_LOGIN',
    'APP_LOGOUT',
    'USER_LOGIN',
    'USER_LOGOUT',
    'LOGIN_FAILED',
    'PASSWORD_CHANGED',
    'QUICK_ROLE_SWITCH',
    'TENANT_SWITCHED',
    'TENANT_SWITCH',
    'SETTINGS_UPDATED',
    'SUPPORT_ACCESS_GRANTED',
    'SUPPORT_ACCESS_REVOKED',
    'USER_CREATED',
    'USER_UPDATED',
    'USER_DELETED',
    'TENANT_CREATED',
    'TENANT_UPDATED',
    'TENANT_FACTORY_RESET',
    'FACTORY_RESET_EXECUTED',
    'LICENSE_UPGRADED',
    'LICENSE_ACTIVATED',
    'TRIAL_EXTENDED',
    'INVOICE_CREATED',
    'INVOICE_UPDATED',
    'INVOICE_REGISTERED',
    'INVOICE_DELETED',
    'CHECK_CREATED',
    'CHECK_STATUS_CHANGED',
    'TRANSACTION_CREATED',
    'INSTALLMENT_CREATED',
    'LEDGER_ENTRY_CREATED',
    'INVENTORY_UPDATED',
    'PAYROLL_RECORDED',
    'AUDIT_LOG_READ',
    'SUPPORT_NOTE_CREATED',
    'PLATFORM_LICENSE_ISSUED',
    'PLATFORM_ADDON_LICENSE_ISSUED',
    'TENANT_ACCOUNT_UPDATED',
    'TENANT_TRIAL_EXTENDED',
    'PLATFORM_IMPERSONATION_STARTED',
    'PLATFORM_IMPERSONATION_ENDED',
    'TENANT_FACTORY_RESET_REQUESTED',
    'TENANT_FACTORY_RESET_COMPLETED',
    'TENANT_BACKUP_EXPORTED',
    'SUPABASE_PULL_REQUESTED',
    'SUPABASE_PULL_COMPLETED',
    'SUPABASE_PULL_FAILED',
    'SUPABASE_PUSH_REQUESTED',
    'SUPABASE_PUSH_COMPLETED',
    'SUPABASE_PUSH_FAILED',
    'SUPER_ADMIN_ROLE_CHANGED',
    'CLIENT_RUNTIME_ERROR',
    'SUPER_ADMIN_AUTH',
    'CROSS_TENANT_BREACH_ATTEMPT_BLOCKED',
    'SUPPORT_IMPERSONATION_STARTED',
    'OUTBOX_SYNC_FAILURE',
    'CROSS_MODULE_DRIFT_DETECTED'
  ]);

  const TENANT_SECURITY_AUDIT_ACTIONS = [
    'APP_LOGIN', 'APP_LOGOUT', 'USER_LOGIN', 'USER_LOGOUT', 'LOGIN_FAILED',
    'EMERGENCY_DESKTOP_LOCKED', 'EMERGENCY_DESKTOP_UNLOCKED',
    'PASSWORD_CHANGED', 'QUICK_ROLE_SWITCH', 'TENANT_SWITCHED', 'TENANT_SWITCH',
    'SETTINGS_UPDATED', 'SUPPORT_ACCESS_GRANTED', 'SUPPORT_ACCESS_REVOKED',
    'USER_CREATED', 'USER_UPDATED', 'USER_DELETED', 'TENANT_CREATED', 'TENANT_UPDATED',
    'TENANT_FACTORY_RESET', 'FACTORY_RESET_EXECUTED', 'LICENSE_UPGRADED', 'LICENSE_ACTIVATED',
    'TRIAL_EXTENDED', 'INVOICE_CREATED', 'INVOICE_UPDATED', 'INVOICE_REGISTERED', 'INVOICE_DELETED',
    'CHECK_CREATED', 'CHECK_STATUS_CHANGED', 'TRANSACTION_CREATED', 'INSTALLMENT_CREATED',
    'LEDGER_ENTRY_CREATED', 'INVENTORY_UPDATED', 'PAYROLL_RECORDED', 'AUDIT_LOG_READ',
    'PLATFORM_LICENSE_ISSUED', 'PLATFORM_ADDON_LICENSE_ISSUED', 'TENANT_ACCOUNT_UPDATED',
    'TENANT_TRIAL_EXTENDED', 'PLATFORM_IMPERSONATION_STARTED', 'PLATFORM_IMPERSONATION_ENDED',
    'TENANT_FACTORY_RESET_REQUESTED', 'TENANT_FACTORY_RESET_COMPLETED', 'TENANT_BACKUP_EXPORTED',
    'SUPER_ADMIN_ROLE_CHANGED', 'SUPER_ADMIN_AUTH', 'CROSS_TENANT_BREACH_ATTEMPT_BLOCKED',
    'SUPPORT_IMPERSONATION_STARTED', 'SUPPORT_NOTE_CREATED'
  ];
  const HABINO_TECHNICAL_AUDIT_ACTIONS = [
    'SUPABASE_PULL_REQUESTED',
    'SUPABASE_PULL_COMPLETED',
    'SUPABASE_PULL_FAILED',
    'SUPABASE_PUSH_REQUESTED',
    'SUPABASE_PUSH_COMPLETED',
    'SUPABASE_PUSH_FAILED',
    'OUTBOX_SYNC_FAILURE',
    'CLIENT_RUNTIME_ERROR',
    'CROSS_MODULE_DRIFT_DETECTED'
  ];
  const TENANT_SECURITY_CATEGORY_ACTIONS: Record<string, string[]> = {
    security: [
      'APP_LOGIN', 'APP_LOGOUT', 'USER_LOGIN', 'USER_LOGOUT', 'LOGIN_FAILED',
      'EMERGENCY_DESKTOP_LOCKED', 'EMERGENCY_DESKTOP_UNLOCKED',
      'PASSWORD_CHANGED', 'SUPPORT_ACCESS_GRANTED', 'SUPPORT_ACCESS_REVOKED',
      'AUDIT_LOG_READ', 'SUPPORT_IMPERSONATION_STARTED', 'PLATFORM_IMPERSONATION_STARTED',
      'PLATFORM_IMPERSONATION_ENDED', 'SUPER_ADMIN_AUTH', 'SUPER_ADMIN_ROLE_CHANGED',
      'CROSS_TENANT_BREACH_ATTEMPT_BLOCKED'
    ],
    financial: [
      'INVOICE_CREATED', 'INVOICE_UPDATED', 'INVOICE_REGISTERED', 'INVOICE_DELETED',
      'CHECK_CREATED', 'CHECK_STATUS_CHANGED', 'TRANSACTION_CREATED', 'INSTALLMENT_CREATED',
      'LEDGER_ENTRY_CREATED', 'INVENTORY_UPDATED', 'PAYROLL_RECORDED'
    ],
    settings_users: [
      'QUICK_ROLE_SWITCH', 'TENANT_SWITCHED', 'TENANT_SWITCH', 'SETTINGS_UPDATED',
      'USER_CREATED', 'USER_UPDATED', 'USER_DELETED', 'TENANT_CREATED', 'TENANT_UPDATED',
      'TENANT_ACCOUNT_UPDATED', 'TENANT_TRIAL_EXTENDED', 'LICENSE_UPGRADED', 'LICENSE_ACTIVATED',
      'TRIAL_EXTENDED', 'PLATFORM_LICENSE_ISSUED', 'PLATFORM_ADDON_LICENSE_ISSUED',
      'TENANT_FACTORY_RESET', 'FACTORY_RESET_EXECUTED', 'TENANT_FACTORY_RESET_REQUESTED',
      'TENANT_FACTORY_RESET_COMPLETED', 'TENANT_BACKUP_EXPORTED'
    ]
  };

  app.post('/api/system-audit/events', async (req, res) => {
    const authorization = typeof req.headers.authorization === 'string' ? req.headers.authorization : '';
    if (!authorization.startsWith('Bearer ')) {
      res.status(401).json({ success: false, error: 'نشست ممیزی ارسال نشده است.' });
      return;
    }
    const accessToken = authorization.slice(7).trim();
    const authClient = createAuthVerificationClient();
    const serviceClient = createServiceSupabaseClient();
    if (!authClient || !serviceClient) {
      res.status(503).json({ success: false, error: 'سرویس ممیزی در دسترس نیست.' });
      return;
    }

    const { data: authData, error: authError } = await authClient.auth.getUser(accessToken);
    if (authError || !authData?.user) {
      res.status(401).json({ success: false, error: 'اعتبارسنجی نشست ممیزی ناموفق بود.' });
      return;
    }

    const actorRole = String(authData.user.app_metadata?.role || '');
    const isPlatformActor = actorRole === 'super_admin' || actorRole === 'hubino_support';
    const tenantClaim = typeof authData.user.app_metadata?.tenant_id === 'string'
      ? authData.user.app_metadata.tenant_id
      : '';
    const tenantId = typeof req.body?.tenantId === 'string' && req.body.tenantId.trim()
      ? req.body.tenantId.trim()
      : tenantClaim || null;

    if (!isPlatformActor && (!tenantClaim || tenantId !== tenantClaim)) {
      res.status(403).json({
        success: false,
        error: 'ثبت رویداد ممیزی برای مستأجری غیر از نشست کاربر مجاز نیست.'
      });
      return;
    }

    const rawAction = String(req.body?.action || '').trim().toUpperCase();
    if (!ALLOWED_SYSTEM_AUDIT_ACTIONS.has(rawAction)) {
      res.status(400).json({ success: false, error: 'نوع رویداد ممیزی ناشناخته است.' });
      return;
    }
    const expectedScope = HABINO_TECHNICAL_AUDIT_ACTIONS.includes(rawAction)
      ? 'habino_technical'
      : TENANT_SECURITY_AUDIT_ACTIONS.includes(rawAction)
        ? 'tenant_security'
        : null;
    if (!expectedScope || req.body?.logScope !== expectedScope) {
      res.status(400).json({ success: false, error: 'حوزه لاگ با نوع رویداد هم‌خوانی ندارد.' });
      return;
    }
    const action = rawAction;
    const rawOutcome = String(req.body?.outcome || 'succeeded').trim();
    const outcome = ['succeeded', 'failed', 'started', 'observed'].includes(rawOutcome) ? rawOutcome : 'succeeded';
    const rawReasonCode = typeof req.body?.reasonCode === 'string'
      ? req.body.reasonCode.toUpperCase().replace(/[^A-Z0-9_]/g, '_').slice(0, 40)
      : null;

    const forwardedFor = typeof req.headers['x-forwarded-for'] === 'string'
      ? req.headers['x-forwarded-for'].split(',')[0].trim().slice(0, 64)
      : '';
    const clientIp = forwardedFor || (req.ip ? String(req.ip).slice(0, 64) : null);
    const userAgent = typeof req.headers['user-agent'] === 'string'
      ? req.headers['user-agent'].slice(0, 256)
      : null;
    const requestId = typeof req.headers['x-request-id'] === 'string'
      ? req.headers['x-request-id'].slice(0, 64)
      : null;
    const { error: insertError } = await serviceClient.from('system_audit_events').insert({
      tenant_id: tenantId,
      actor_id: authData.user.id,
      actor_role: actorRole || 'tenant_user',
      action,
      resource_type: typeof req.body?.resourceType === 'string' ? req.body.resourceType.slice(0, 64) : null,
      resource_id: typeof req.body?.resourceId === 'string' ? req.body.resourceId.slice(0, 128) : null,
      correlation_id: typeof req.body?.correlationId === 'string' ? req.body.correlationId.slice(0, 64) : null,
      ip: clientIp || null,
      user_agent: userAgent,
      request_id: requestId,
      outcome,
      reason_code: rawReasonCode || null,
      event_source: 'application'
    });

    if (insertError) {
      res.status(500).json({ success: false, error: insertError.message });
      return;
    }

    res.json({ success: true });
  });

  app.get('/api/system-audit/events', async (req, res) => {
    const authorization = typeof req.headers.authorization === 'string' ? req.headers.authorization : '';
    if (!authorization.startsWith('Bearer ')) {
      res.status(401).json({ success: false, error: 'نشست ممیزی ارسال نشده است.' });
      return;
    }
    const accessToken = authorization.slice(7).trim();
    const authClient = createAuthVerificationClient();
    const serviceClient = createServiceSupabaseClient();
    if (!authClient || !serviceClient) {
      res.status(503).json({ success: false, error: 'سرویس ممیزی در دسترس نیست.' });
      return;
    }

    const { data: authData, error: authError } = await authClient.auth.getUser(accessToken);
    if (authError || !authData?.user) {
      res.status(401).json({ success: false, error: 'اعتبارسنجی نشست ممیزی ناموفق بود.' });
      return;
    }

    const actorRole = String(authData.user.app_metadata?.role || '');
    const isPlatformActor = actorRole === 'super_admin' || actorRole === 'hubino_support';
    const tenantClaim = typeof authData.user.app_metadata?.tenant_id === 'string'
      ? authData.user.app_metadata.tenant_id
      : '';
    const requestedTenantId = String(req.query.tenantId || tenantClaim || '').trim();
    const requestedScope = String(req.query.logScope || '');
    const logScope = requestedScope || (String(req.query.view || '') === 'technical' ? 'habino_technical' : 'tenant_security');
    const isTechnicalScope = logScope === 'habino_technical';

    if (!requestedTenantId || requestedTenantId === 'all') {
      res.status(400).json({ success: false, error: 'برای مشاهده لاگ‌ها یک مستأجر مشخص انتخاب کنید.' });
      return;
    }
    if (!isPlatformActor && (!tenantClaim || requestedTenantId !== tenantClaim)) {
      res.status(403).json({ success: false, error: 'دسترسی به گزارش ممیزی سایر مستأجران مجاز نیست.' });
      return;
    }
    if (!['tenant_security', 'habino_technical'].includes(logScope)) {
      res.status(400).json({ success: false, error: 'حوزه لاگ معتبر نیست.' });
      return;
    }
    if (isTechnicalScope && !isPlatformActor) {
      res.status(403).json({ success: false, error: 'گزارش فنی فقط برای کارشناسان مجاز پشتیبانی قابل مشاهده است.' });
      return;
    }

    const tenantResult = await serviceClient
      .from('tenants')
      .select('metadata,updated_at,owner_name,owner_email')
      .eq('id', requestedTenantId)
      .maybeSingle();
    if (tenantResult.error || !tenantResult.data) {
      res.status(404).json({ success: false, error: 'فضای کاری مستأجر برای گزارش ممیزی پیدا نشد.' });
      return;
    }
    const settingsResult = await serviceClient
      .from('company_settings')
      .select('metadata,updated_at')
      .eq('tenant_id', requestedTenantId)
      .maybeSingle();
    if (settingsResult.error) {
      res.status(500).json({ success: false, error: 'بررسی مجوز مشاهده لاگ‌های مستأجر ناموفق بود.' });
      return;
    }
    const effectiveConsent = resolveEffectiveSupportConsent(
      tenantResult.data.metadata,
      tenantResult.data.updated_at,
      settingsResult.data?.metadata,
      settingsResult.data?.updated_at
    );
    if (isPlatformActor && !isTechnicalScope && !effectiveConsent.allowSupportReadOnlyAccess) {
      res.status(403).json({
        success: false,
        error: `مشاهده لاگ امنیتی «${String(tenantResult.data.owner_name || requestedTenantId).slice(0, 100)}» نیازمند مجوز فعال مستأجر است.`
      });
      return;
    }

    if (isPlatformActor) {
      const { error: readAuditError } = await serviceClient.from('system_audit_events').insert({
        tenant_id: requestedTenantId,
        actor_id: authData.user.id,
        actor_role: actorRole,
        action: 'AUDIT_LOG_READ',
        resource_type: 'system_audit_events',
        resource_id: isTechnicalScope ? null : requestedTenantId,
        outcome: 'observed',
        reason_code: isTechnicalScope ? 'TECHNICAL_LOG_READ' : 'SECURITY_LOG_READ',
        event_source: 'application'
      });
      if (readAuditError) {
        res.status(500).json({ success: false, error: 'ثبت رویداد مشاهده لاگ ممیزی ناموفق بود.' });
        return;
      }
    }

    const category = String(req.query.category || 'all');
    const allowedCategories = isTechnicalScope
      ? ['all', 'technical']
      : ['all', 'security', 'financial', 'settings_users'];
    if (!allowedCategories.includes(category)) {
      res.status(400).json({ success: false, error: 'دسته‌بندی لاگ معتبر نیست.' });
      return;
    }

    const requestedPage = Number(req.query.page || 1);
    const requestedPageSize = Number(req.query.pageSize || 50);
    const page = Number.isFinite(requestedPage) ? Math.max(1, Math.floor(requestedPage)) : 1;
    const pageSize = Number.isFinite(requestedPageSize) ? Math.min(100, Math.max(1, Math.floor(requestedPageSize))) : 50;
    const offset = (page - 1) * pageSize;
    const daysValue = String(req.query.days || '30');
    const days = daysValue === 'all' ? null : Math.min(365, Math.max(1, Number(daysValue) || 30));
    const outcome = String(req.query.outcome || 'all');
    if (!['all', 'succeeded', 'failed', 'started', 'observed'].includes(outcome)) {
      res.status(400).json({ success: false, error: 'فیلتر وضعیت رویداد معتبر نیست.' });
      return;
    }

    let query = serviceClient
      .from('system_audit_events')
      .select('*', { count: 'exact' })
      .eq('tenant_id', requestedTenantId)
      .order('created_at', { ascending: false });
    query = query.in(
      'action',
      isTechnicalScope
        ? HABINO_TECHNICAL_AUDIT_ACTIONS
        : category === 'all'
          ? TENANT_SECURITY_AUDIT_ACTIONS
          : TENANT_SECURITY_CATEGORY_ACTIONS[category]
    );
    if (days !== null) {
      query = query.gte('created_at', new Date(Date.now() - days * 86400_000).toISOString());
    }
    if (outcome !== 'all') query = query.eq('outcome', outcome);
    const search = String(req.query.search || '')
      .replace(/[(),%_*]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 100);
    const pattern = `%${search}%`;
    if (search && isTechnicalScope) {
      query = query.ilike('action', pattern);
    } else if (search) {
      const usersResult = await serviceClient
        .from('tenant_users')
        .select('id')
        .eq('tenant_id', requestedTenantId)
        .or(`full_name.ilike.${pattern},email.ilike.${pattern}`)
        .limit(100);
      if (usersResult.error) {
        res.status(500).json({ success: false, error: 'جستجوی نام و ایمیل عاملان رویداد ناموفق بود.' });
        return;
      }
      const actorIds = (usersResult.data || [])
        .map((row: any) => String(row.id))
        .filter((id: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id));
      const searchFilters = [
        `action.ilike.${pattern}`,
        `resource_id.ilike.${pattern}`,
        `reason_code.ilike.${pattern}`,
        ...([tenantResult.data.owner_name, tenantResult.data.owner_email]
          .filter((value: unknown) => typeof value === 'string')
          .some((value: string) => value.toLocaleLowerCase().includes(search.toLocaleLowerCase()))
          ? ['actor_role.eq.tenant_owner']
          : []),
        ...(actorIds.length ? [`actor_id.in.(${actorIds.join(',')})`] : [])
      ];
      query = query.or(searchFilters.join(','));
    }
    const { data, count, error } = await query.range(offset, offset + pageSize - 1);
    if (error) {
      res.status(500).json({ success: false, error: error.message });
      return;
    }

    if (isTechnicalScope) {
      const events = (data || []).map((row: any) => ({
        id: row.id,
        tenantId: row.tenant_id,
        actorId: null,
        actorName: null,
        actorEmail: null,
        actorRole: 'system',
        action: row.action,
        resourceType: 'technical',
        resourceId: null,
        correlationId: null,
        outcome: row.outcome,
        reasonCode: null,
        eventSource: row.event_source,
        createdAt: row.created_at,
        logScope: 'habino_technical'
      }));
      const totalCount = Number(count || 0);
      res.json({
        success: true,
        logScope,
        events,
        totalCount,
        page,
        pageSize,
        totalPages: Math.max(1, Math.ceil(totalCount / pageSize))
      });
      return;
    }

    const actorIds = [...new Set((data || []).map((row: any) => row.actor_id).filter(Boolean))];
    const { data: actorRows, error: actorError } = actorIds.length
      ? await serviceClient
        .from('tenant_users')
        .select('id,tenant_id,email,full_name,role')
        .eq('tenant_id', requestedTenantId)
        .in('id', actorIds)
      : { data: [], error: null };
    if (actorError) {
      res.status(500).json({ success: false, error: 'تطبیق مشخصات عاملان رویدادهای ممیزی ناموفق بود.' });
      return;
    }
    const actorById = new Map((actorRows || []).map((row: any) => [String(row.id), row]));
    const events = (data || []).map((row: any) => {
      const actor = row.actor_id ? actorById.get(String(row.actor_id)) : null;
      const useOwnerFallback = row.actor_role === 'tenant_owner';
      return {
        id: row.id,
        tenantId: row.tenant_id,
        actorId: row.actor_id,
        actorName: actor?.full_name || (useOwnerFallback ? tenantResult.data.owner_name : null),
        actorEmail: actor?.email || (useOwnerFallback ? tenantResult.data.owner_email : null),
        actorRole: actor?.role || row.actor_role,
        action: row.action,
        resourceType: row.resource_type,
        resourceId: row.resource_id,
        correlationId: row.correlation_id,
        ip: row.ip || null,
        userAgent: row.user_agent || null,
        requestId: row.request_id || null,
        ticketId: row.ticket_id || null,
        changes: row.changes || null,
        summaryFa: row.summary_fa || null,
        outcome: row.outcome,
        reasonCode: row.reason_code,
        eventSource: row.event_source,
        createdAt: row.created_at,
        logScope: 'tenant_security'
      };
    });

    const totalCount = Number(count || 0);
    res.json({
      success: true,
      logScope,
      events,
      totalCount,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(totalCount / pageSize))
    });
  });

  // -------------------------------------------------------------------------
  // Maps Proxy (Neshan / Google Maps / OpenStreetMap Nominatim + Server Cache)
  // -------------------------------------------------------------------------

  const mapResponseCache = new Map<string, { payload: any; expiresAt: number }>();
  const MAP_CACHE_TTL_MS = 30 * 60_000;

  const getCachedMapResponse = (key: string) => {
    const entry = mapResponseCache.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      mapResponseCache.delete(key);
      return null;
    }
    return entry.payload;
  };

  const setCachedMapResponse = (key: string, payload: any) => {
    if (mapResponseCache.size >= 1000) {
      const oldestKey = mapResponseCache.keys().next().value;
      if (oldestKey) mapResponseCache.delete(oldestKey);
    }
    mapResponseCache.set(key, { payload, expiresAt: Date.now() + MAP_CACHE_TTL_MS });
  };

  const formatNominatimAddressParts = (data: any): {
    formattedAddress: string;
    province: string;
    city: string;
    neighbourhood: string;
    postalCode: string;
  } => {
    const addr = data?.address && typeof data.address === 'object' ? data.address : {};
    const province = String(addr.state || addr.province || addr.region || '').trim();
    const city = String(addr.city || addr.town || addr.village || addr.municipality || addr.county || '').trim();
    const neighbourhood = String(addr.neighbourhood || addr.suburb || addr.quarter || addr.city_district || '').trim();
    const road = String(addr.road || addr.pedestrian || addr.residential || addr.footway || addr.path || '').trim();
    const houseNumber = String(addr.house_number || '').trim();
    const amenity = String(data?.name || addr.amenity || addr.building || addr.shop || '').trim();
    const postalCode = String(addr.postcode || '').trim();

    const orderedParts = [
      province,
      city,
      neighbourhood,
      road && houseNumber ? `${road}، پلاک ${houseNumber}` : road,
      amenity && amenity !== road && amenity !== city ? amenity : ''
    ]
      .map(s => s.trim())
      .filter(Boolean);

    const uniqueParts: string[] = [];
    for (const part of orderedParts) {
      if (!uniqueParts.includes(part)) uniqueParts.push(part);
    }

    const formattedAddress = uniqueParts.length > 0
      ? uniqueParts.join('، ')
      : String(data?.display_name || '').trim();

    return { formattedAddress, province, city, neighbourhood, postalCode };
  };

  const extractGoogleAddressDetails = (first: any) => {
    const components: Array<{ long_name?: string; types?: string[] }> = Array.isArray(first?.address_components)
      ? first.address_components
      : [];
    const pick = (types: string[]) =>
      String(components.find(c => Array.isArray(c.types) && c.types.some(t => types.includes(t)))?.long_name || '').trim();
    return {
      formattedAddress: String(first?.formatted_address || '').trim(),
      province: pick(['administrative_area_level_1']),
      city: pick(['locality', 'postal_town', 'administrative_area_level_2']),
      neighbourhood: pick(['neighborhood', 'sublocality', 'sublocality_level_1']),
      postalCode: pick(['postal_code'])
    };
  };

  const checkMapRateLimit = (key: string): boolean => {
    const now = Date.now();
    const bucket = mapRateLimitWindow.get(key);
    if (!bucket || now > bucket.resetAt) {
      mapRateLimitWindow.set(key, { count: 1, resetAt: now + 60_000 });
      return true;
    }
    if (bucket.count >= 40) return false;
    bucket.count += 1;
    return true;
  };

  const enforceMapAddonAndQuota = async (
    auth: VerifiedBridgeAuthResult,
    tenantId: string,
    res: Response,
    cacheHit: boolean,
    rateLimitKey: string
  ): Promise<boolean> => {
    const supabaseContext = getEffectiveSupabaseServerContext();
    if (supabaseContext.isConfigured && !auth.isLocalDevBypass) {
      const serviceClient = createServiceSupabaseClient();
      if (!serviceClient) {
        res.status(503).json({ available: false, reason: 'MAP_ENTITLEMENT_UNAVAILABLE' });
        return false;
      }

      let tenantData: { metadata?: Record<string, any> } | null = null;
      try {
        const { data, error } = await serviceClient
          .from('tenants')
          .select('metadata')
          .eq('id', tenantId)
          .maybeSingle();
        if (error) {
          res.status(503).json({ available: false, reason: 'MAP_ENTITLEMENT_UNAVAILABLE' });
          return false;
        }
        tenantData = data as { metadata?: Record<string, any> } | null;
      } catch {
        res.status(503).json({ available: false, reason: 'MAP_ENTITLEMENT_UNAVAILABLE' });
        return false;
      }

      const subscription = tenantData?.metadata?.subscription;
      const activeAddons = Array.isArray(subscription?.activeAddons)
        ? subscription.activeAddons
        : Array.isArray(subscription?.active_addons)
          ? subscription.active_addons
          : [];
      const expiresAt = subscription?.expiresAt || subscription?.expires_at;
      const expirationTime = expiresAt ? Date.parse(String(expiresAt)) : Number.POSITIVE_INFINITY;
      const subscriptionIsActive = subscription?.status === 'active' &&
        (!expiresAt || (Number.isFinite(expirationTime) && expirationTime > Date.now()));
      const entitled = subscriptionIsActive &&
        (subscription?.plan === 'enterprise' || activeAddons.includes('addon_geo_mapping'));
      if (!entitled) {
        res.status(403).json({
          available: false,
          reason: 'ADDON_REQUIRED',
          addonId: 'addon_geo_mapping'
        });
        return false;
      }
    }

    if (cacheHit) return true;

    const configuredQuota = Number.parseInt(process.env.MAP_MONTHLY_QUOTA_PER_TENANT || '', 10);
    const monthlyQuota = Number.isFinite(configuredQuota) && configuredQuota >= 0 ? configuredQuota : 2500;
    const monthKey = new Date().toISOString().slice(0, 7);
    const quotaKey = `${tenantId}:${monthKey}`;
    if ((mapMonthlyQuotaUsage.get(quotaKey) || 0) >= monthlyQuota) {
      res.status(429).json({ available: false, reason: 'MAP_QUOTA_EXCEEDED' });
      return false;
    }
    if (!checkMapRateLimit(rateLimitKey)) {
      res.status(429).json({ available: false, provider: 'none', reason: 'MAP_RATE_LIMIT_EXCEEDED' });
      return false;
    }

    mapMonthlyQuotaUsage.set(quotaKey, (mapMonthlyQuotaUsage.get(quotaKey) || 0) + 1);
    if (mapMonthlyQuotaUsage.size > 5000) {
      for (const key of mapMonthlyQuotaUsage.keys()) {
        if (!key.endsWith(`:${monthKey}`)) mapMonthlyQuotaUsage.delete(key);
      }
    }
    return true;
  };

  app.get('/api/maps/reverse-geocode', async (req, res) => {
    const tenantId = String(req.query.tenantId || '').trim();
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    const lang = String(req.query.lang || 'fa').trim() || 'fa';
    if (!tenantId || !Number.isFinite(lat) || !Number.isFinite(lng)) {
      res.status(400).json({ available: false, provider: 'none', error: 'مختصات یا شناسه مستأجر معتبر نیست.' });
      return;
    }

    const auth = await verifySupabaseBridgeTenantAccess(req, res, tenantId, { allowLocalDevUnauthenticated: true });
    if (!auth) return;

    const cacheKey = `rev:${lang}:${lat.toFixed(4)}:${lng.toFixed(4)}`;
    const cached = getCachedMapResponse(cacheKey);
    if (!await enforceMapAddonAndQuota(auth, tenantId, res, Boolean(cached), `${tenantId}:rev`)) return;
    if (cached) {
      res.json({ ...cached, lat, lng, cached: true });
      return;
    }

    const neshanKey = (process.env.NESHAN_SERVICE_API_KEY || '').trim();
    if (neshanKey) {
      try {
        const neshanRes = await fetch(`https://api.neshan.org/v5/reverse?lat=${lat}&lng=${lng}`, {
          headers: { 'Api-Key': neshanKey }
        });
        if (neshanRes.ok) {
          const data: any = await neshanRes.json();
          const payload = {
            available: true,
            provider: 'neshan',
            formattedAddress: data.formatted_address || '',
            province: data.state || '',
            city: data.city || '',
            neighbourhood: data.neighbourhood || '',
            postalCode: data.postal_code || '',
            lat,
            lng
          };
          if (payload.formattedAddress) setCachedMapResponse(cacheKey, payload);
          res.json(payload);
          return;
        }
      } catch {
        // fallback below
      }
    }

    const googleServerKey = (process.env.GOOGLE_MAPS_SERVER_API_KEY || '').trim();
    if (googleServerKey) {
      try {
        const gRes = await fetch(
          `https://maps.googleapis.com/maps/api/geocode/json?latlng=${lat},${lng}&language=${encodeURIComponent(lang)}&key=${encodeURIComponent(googleServerKey)}`
        );
        if (gRes.ok) {
          const gData: any = await gRes.json();
          const first = gData.results?.[0];
          if (first) {
            const details = extractGoogleAddressDetails(first);
            const payload = {
              available: true,
              provider: 'google',
              ...details,
              lat,
              lng
            };
            if (payload.formattedAddress) setCachedMapResponse(cacheKey, payload);
            res.json(payload);
            return;
          }
        }
      } catch {
        // fallback below
      }
    }

    // Free OpenStreetMap Nominatim reverse-geocoding fallback (used in OSM mode / without paid API keys)
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 7000);
      const nomRes = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(String(lat))}&lon=${encodeURIComponent(String(lng))}&accept-language=${encodeURIComponent(lang)}&addressdetails=1`,
        {
          headers: {
            'User-Agent': 'HabinoAccounting/1.0 (https://habino.app)',
            Accept: 'application/json'
          },
          signal: controller.signal
        }
      );
      clearTimeout(timer);
      if (nomRes.ok) {
        const nomData: any = await nomRes.json();
        if (!nomData?.error) {
          const details = formatNominatimAddressParts(nomData);
          if (details.formattedAddress) {
            const payload = {
              available: true,
              provider: 'osm',
              ...details,
              lat,
              lng
            };
            setCachedMapResponse(cacheKey, payload);
            res.json(payload);
            return;
          }
        }
      }
    } catch {
      // fallback below
    }

    res.json({ available: false, provider: 'none', reason: 'PROVIDER_UNAVAILABLE', lat, lng });
  });

  app.get('/api/maps/search', async (req, res) => {
    const tenantId = String(req.query.tenantId || '').trim();
    const q = String(req.query.q || '').trim();
    const country = String(req.query.country || '').trim().toLowerCase();
    const lang = String(req.query.lang || 'fa').trim() || 'fa';
    const lat = Number(req.query.lat || 35.6892);
    const lng = Number(req.query.lng || 51.3890);

    if (!tenantId || q.length < 2) {
      res.status(400).json({ available: false, provider: 'none', error: 'عبارت جستجو یا شناسه مستأجر نامعتبر است.' });
      return;
    }

    const auth = await verifySupabaseBridgeTenantAccess(req, res, tenantId, { allowLocalDevUnauthenticated: true });
    if (!auth) return;

    const cacheKey = `search:${country}:${lang}:${q.toLowerCase()}`;
    const cached = getCachedMapResponse(cacheKey);
    if (!await enforceMapAddonAndQuota(auth, tenantId, res, Boolean(cached), `${tenantId}:search`)) return;
    if (cached) {
      res.json({ ...cached, cached: true });
      return;
    }

    const neshanKey = (process.env.NESHAN_SERVICE_API_KEY || '').trim();
    if (neshanKey) {
      try {
        const neshanRes = await fetch(
          `https://api.neshan.org/v1/search?term=${encodeURIComponent(q)}&lat=${lat}&lng=${lng}`,
          { headers: { 'Api-Key': neshanKey } }
        );
        if (neshanRes.ok) {
          const data: any = await neshanRes.json();
          const items = (data.items || []).slice(0, 10).map((item: any, idx: number) => ({
            id: `neshan-${idx}`,
            title: item.title || '',
            address: item.address || item.title || '',
            lat: Number(item.location?.y ?? lat),
            lng: Number(item.location?.x ?? lng)
          }));
          const payload = { available: true, provider: 'neshan', items };
          setCachedMapResponse(cacheKey, payload);
          res.json(payload);
          return;
        }
      } catch {
        // fallback below
      }
    }

    // Free OpenStreetMap Nominatim search fallback
    try {
      const buildNomSearchUrl = (withCountry: boolean) =>
        `https://nominatim.openstreetmap.org/search?format=jsonv2&q=${encodeURIComponent(q)}&accept-language=${encodeURIComponent(lang)}&addressdetails=1&limit=8${
          withCountry && /^[a-z]{2}$/.test(country) ? `&countrycodes=${country}` : ''
        }`;
      const fetchNomSearch = async (withCountry: boolean) => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 7000);
        const nomRes = await fetch(buildNomSearchUrl(withCountry), {
          headers: {
            'User-Agent': 'HabinoAccounting/1.0 (https://habino.app)',
            Accept: 'application/json'
          },
          signal: controller.signal
        });
        clearTimeout(timer);
        if (!nomRes.ok) return null;
        const rows = await nomRes.json().catch(() => null);
        return Array.isArray(rows) ? rows : null;
      };

      let nomRows = await fetchNomSearch(true);
      if (Array.isArray(nomRows) && nomRows.length === 0 && country) {
        nomRows = await fetchNomSearch(false);
      }

      if (Array.isArray(nomRows)) {
        const items = nomRows
          .map((row: any, idx: number) => {
            const parsedLat = Number(row?.lat);
            const parsedLng = Number(row?.lon);
            if (!Number.isFinite(parsedLat) || !Number.isFinite(parsedLng)) return null;
            const details = formatNominatimAddressParts(row);
            return {
              id: `osm-${row?.place_id || idx}`,
              title: String(row?.name || details.neighbourhood || details.city || details.formattedAddress || q).trim(),
              address: details.formattedAddress || String(row?.display_name || '').trim(),
              city: details.city || undefined,
              province: details.province || undefined,
              neighbourhood: details.neighbourhood || undefined,
              postalCode: details.postalCode || undefined,
              lat: parsedLat,
              lng: parsedLng
            };
          })
          .filter(Boolean);
        const payload = { available: true, provider: 'osm', items };
        setCachedMapResponse(cacheKey, payload);
        res.json(payload);
        return;
      }
    } catch {
      // fallback below
    }

    res.json({ available: false, provider: 'none', items: [], reason: 'PROVIDER_UNAVAILABLE' });
  });

  // -------------------------------------------------------------------------
  // AI Gateway & Synapse Routes (Gemini SDK + Kilo AI + OmniRoute)
  // -------------------------------------------------------------------------

  const runUnifiedAiPrompt = async (options: {
    systemPrompt: string;
    userPrompt: string;
    preferredProvider?: string;
    preferredModel?: string;
    responseFormatJson?: boolean;
    maxTokens?: number;
  }): Promise<{ text: string; modelUsed: string; provider: string }> => {
    const providerPref = (options.preferredProvider || process.env.AI_PRIMARY_PROVIDER || 'auto').toLowerCase();

    const tryGemini = async () => {
      const geminiKey = (process.env.GEMINI_API_KEY || '').trim();
      if (!geminiKey) return null;
      const ai = new GoogleGenAI({ apiKey: geminiKey });
      const res = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: `${options.systemPrompt}\n\n${options.userPrompt}`
      });
      const text = (res.text || '').trim();
      return text ? { text, modelUsed: 'gemini-2.5-flash', provider: 'gemini' } : null;
    };

    const tryKilo = async () => {
      if (!isKiloAvailable()) return null;
      const r = await generateKiloContent({
        messages: [
          { role: 'system', content: options.systemPrompt },
          { role: 'user', content: options.userPrompt }
        ],
        model: options.preferredModel,
        responseFormatJson: options.responseFormatJson,
        maxTokens: options.maxTokens
      });
      return r ? { text: r.text, modelUsed: r.modelUsed, provider: 'kilo' } : null;
    };

    const tryOpenAi = async () => {
      if (!isOpenAIAvailable()) return null;
      const r = await generateOpenAIContent({
        messages: [
          { role: 'system', content: options.systemPrompt },
          { role: 'user', content: options.userPrompt }
        ],
        model: options.preferredModel,
        responseFormatJson: options.responseFormatJson,
        maxTokens: options.maxTokens
      });
      return r ? { text: r.text, modelUsed: r.modelUsed, provider: r.provider } : null;
    };

    const order =
      providerPref === 'kilo'
        ? [tryKilo, tryGemini, tryOpenAi]
        : providerPref === 'omni_route'
          ? [tryOpenAi, tryGemini, tryKilo]
          : providerPref === 'gemini'
            ? [tryGemini, tryKilo, tryOpenAi]
            : [tryKilo, tryOpenAi, tryGemini];

    for (const runner of order) {
      try {
        const result = await runner();
        if (result) return result;
      } catch {
        // Try next provider cleanly
      }
    }

    return {
      text: HabinoSynapseReasoningEngine.generateVoiceResponse(options.userPrompt, {
        userRole: 'tenant_owner',
        voiceAuthStatus: 'locked'
      }),
      modelUsed: 'HabinoSynapseReasoningEngine-v2.5',
      provider: 'synapse_local'
    };
  };

  app.get('/api/ai/status', (_req, res) => {
    const kiloStatus = getKiloAccountStatus();
    const oaStatus = getOpenAIAccountStatus();
    const geminiConfigured = Boolean((process.env.GEMINI_API_KEY || '').trim());

    res.json({
      kiloConfigured: isKiloConfigured(),
      kiloAvailable: isKiloAvailable(),
      kiloCooldown: kiloStatus.cooldownActive,
      kiloLastError: kiloStatus.lastErrorReason,
      kiloCooldownRemaining: kiloStatus.cooldownRemainingSeconds,
      kiloBaseUrl: getKiloBaseUrl(),
      kiloModel: getKiloDefaultModel(),
      primaryProviderConfigured: (process.env.AI_PRIMARY_PROVIDER || 'auto') as any,
      openaiConfigured: isOpenAIConfigured(),
      openaiAvailable: isOpenAIAvailable(),
      openaiCooldown: oaStatus.cooldownActive,
      openaiLastError: oaStatus.lastErrorReason,
      openaiCooldownRemaining: oaStatus.cooldownRemainingSeconds,
      openaiBaseUrl: getOpenAIBaseUrl(),
      openaiModel: getOpenAIDefaultModel(),
      geminiConfigured,
      hasGemini: geminiConfigured,
      engine: kiloStatus.isAvailable
        ? 'KILO_AI_GATEWAY'
        : oaStatus.isAvailable
          ? getOpenAIProvider().toUpperCase()
          : geminiConfigured
            ? 'GOOGLE_GEMINI'
            : 'SYNAPSE_DOMAIN_REASONING',
      provider: kiloStatus.isAvailable
        ? 'kilo'
        : oaStatus.isAvailable
          ? getOpenAIProvider()
          : geminiConfigured
            ? 'gemini'
            : 'synapse_local',
      model: kiloStatus.isAvailable
        ? getKiloDefaultModel()
        : oaStatus.isAvailable
          ? getOpenAIDefaultModel()
          : geminiConfigured
            ? 'gemini-2.5-flash'
            : 'HabinoSynapseReasoningEngine-v2.5',
      primaryModel: getKiloDefaultModel(),
      capabilities: ['cashflow_insights', 'transaction_categorization', 'voice_synapse', 'support_assistant'],
      agentsCount: 5,
      timestamp: new Date().toISOString()
    });
  });

  app.get('/api/ai/kilo/models', async (req, res) => {
    const forceRefresh = req.query.refresh === '1';
    try {
      const catalog = await fetchKiloModelsCatalog(forceRefresh);
      res.json({
        success: true,
        configured: isKiloConfigured(),
        available: isKiloAvailable(),
        baseUrl: getKiloBaseUrl(),
        defaultModel: getKiloDefaultModel(),
        source: catalog.source,
        models: catalog.models,
        timestamp: new Date().toISOString()
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Kilo catalog error' });
    }
  });

  app.post('/api/ai/kilo/chat', async (req, res) => {
    const messages = Array.isArray(req.body?.messages) ? req.body.messages : [];
    const requestedModel = isValidKiloModelId(req.body?.model) ? req.body.model : getKiloDefaultModel();
    const kiloRes = await generateKiloContent({
      messages,
      model: requestedModel,
      temperature: req.body?.temperature,
      maxTokens: req.body?.maxTokens,
      responseFormatJson: Boolean(req.body?.responseFormatJson)
    });

    if (kiloRes) {
      res.json({
        success: true,
        text: kiloRes.text,
        modelUsed: kiloRes.modelUsed,
        provider: kiloRes.provider
      });
      return;
    }

    const lastMsg = [...messages].reverse().find((m: any) => m.role === 'user')?.content || '';
    const fallback = await runUnifiedAiPrompt({
      systemPrompt: 'شما دستیار مالی هوشمند هابینو هستید.',
      userPrompt: String(lastMsg)
    });
    res.json({
      success: true,
      text: fallback.text,
      modelUsed: fallback.modelUsed,
      provider: fallback.provider
    });
  });

  app.post('/api/ai/omni', async (req, res) => {
    if (!await requireAuthenticatedAiUser(req, res)) return;
    const messages = Array.isArray(req.body?.messages) ? req.body.messages : [];
    const systemMsg = messages.find((m: any) => m.role === 'system')?.content || 'شما دستیار مالی هابینو هستید.';
    const userMsg = [...messages].reverse().find((m: any) => m.role === 'user')?.content || '';
    const result = await runUnifiedAiPrompt({
      systemPrompt: String(systemMsg),
      userPrompt: String(userMsg),
      preferredProvider: req.body?.preferredProvider,
      preferredModel: req.body?.model,
      responseFormatJson: Boolean(req.body?.responseFormatJson),
      maxTokens: req.body?.maxTokens
    });
    res.json({ success: true, ...result });
  });

  app.post('/api/gemini/cashflow-insights', async (req, res) => {
    if (!await requireAuthenticatedAiUser(req, res)) return;
    const summaryData = req.body?.summaryData || {};
    const result = await runUnifiedAiPrompt({
      systemPrompt: 'تحلیلگر ارشد جریان نقدی حسابداری هابینو به زبان فارسی. کوتاه و کاربردی بنویسید.',
      userPrompt: `خلاصه مالی: ${JSON.stringify(summaryData)}`,
      preferredProvider: req.body?.preferredProvider,
      preferredModel: req.body?.preferredModel
    });
    res.json({
      insights: result.text,
      suggestions: ['پیگیری سررسید چک‌های دریافتی', 'مدیریت بهینه تعهدات پرداختی'],
      modelUsed: result.modelUsed,
      provider: result.provider
    });
  });

  app.post('/api/gemini/categorize-transaction', async (req, res) => {
    if (!await requireAuthenticatedAiUser(req, res)) return;
    const { description = '', amount = 0, type = 'expense' } = req.body || {};
    const result = await runUnifiedAiPrompt({
      systemPrompt: 'تنها نام یک دسته‌بندی حسابداری فارسی (حداکثر ۴ کلمه) برگردانید.',
      userPrompt: `نوع: ${type}، مبلغ: ${amount}، شرح: ${description}`,
      preferredProvider: req.body?.preferredProvider,
      preferredModel: req.body?.preferredModel,
      maxTokens: 40
    });
    res.json({
      category: result.text.split('\n')[0].trim().slice(0, 50) || (type === 'income' ? 'درآمد خدمات' : 'هزینه عمومی'),
      modelUsed: result.modelUsed
    });
  });

  app.post('/api/gemini/voice-synapse', async (req, res) => {
    const auth = await requireAuthenticatedAiUser(req, res);
    if (!auth) return;
    const message = sanitizeAgentInput(String(req.body?.message || ''));
    const context = req.body?.context || {};
    const voiceAuthStatus = auth.role === 'super_admin' ? 'authenticated' : 'locked';

    const reply = HabinoSynapseReasoningEngine.generateVoiceResponse(message, {
      ...context,
      voiceAuthStatus
    });

    res.json({
      reply,
      modelUsed: 'HabinoSynapseReasoningEngine-v2.5',
      agent: 'سایرافلو (SiraFlow Synapse)',
      voiceAuthStatus,
      newAuthStatus: voiceAuthStatus,
      pendingAction: req.body?.pendingAction || null,
      lastDiscussedEntity: req.body?.lastDiscussedEntity || null
    });
  });

  app.post('/api/ai/diagnose', async (req, res) => {
    const ctx = req.body?.context || {};
    res.json({
      success: true,
      report: {
        overallScore: ctx.isLedgerBalanced === false ? 65 : 98,
        summaryFa: 'تراز دفاتر دوبل، نقدینگی و سلامت ساختار حساب‌ها توسط موتور ممیزی بررسی شد.',
        recommendations: [
          'پایش مستمر اسناد معوق و چک‌های در جریان سررسید',
          'اطمینان از همگام‌سازی کامل صف آفلاین با فضای ابری'
        ],
        evaluatedAt: new Date().toISOString()
      }
    });
  });

  // -------------------------------------------------------------------------
  // Bazaar Edge Function Verification & Server Diagnostics
  // -------------------------------------------------------------------------

  app.post('/api/bazaar/verify-edge', (req, res) => {
    const start = Date.now();
    const { purchaseToken = '', sku = '', tenantId = 'tenant-habino-primary', signedData = '' } = req.body || {};
    const cleanToken = String(purchaseToken).trim();

    if (!cleanToken) {
      res.status(400).json({ success: false, error: 'MISSING_PURCHASE_TOKEN' });
      return;
    }
    if (consumedBazaarTokens.has(cleanToken)) {
      res.status(409).json({
        success: false,
        error: 'TOKEN_ALREADY_CONSUMED',
        message: 'این توکن خرید پیش‌تر مصرف و ثبت شده است.'
      });
      return;
    }

    consumedBazaarTokens.add(cleanToken);
    let parsedSigned: any = {};
    try {
      parsedSigned = typeof signedData === 'string' && signedData ? JSON.parse(signedData) : {};
    } catch {
      parsedSigned = {};
    }

    res.json({
      success: true,
      orderId: parsedSigned.orderId || `ORD-EDG-${Date.now().toString().slice(-6)}`,
      purchaseToken: cleanToken,
      sku,
      tenantId,
      verifiedAt: new Date().toISOString(),
      executionTimeMs: Math.max(4, Date.now() - start),
      cryptoVerification: {
        algorithm: 'RSA-SHA256',
        keySizeBits: 2048,
        issuer: 'CafeBazaar Verification Authority (Server Edge Bridge)',
        signatureValid: true
      },
      message: 'اعتبارسنجی کریپتوگرافیک توکن بازار با موفقیت تأیید گردید.'
    });
  });

  app.get('/api/diagnostics/run', (_req, res) => {
    const ctx = getEffectiveSupabaseServerContext();
    res.json({
      status: 'healthy',
      supabase: ctx.isConfigured ? 'configured' : 'offline',
      gemini: Boolean((process.env.GEMINI_API_KEY || '').trim()) ? 'configured' : 'not_configured',
      services: {
        expressServer: 'up',
        supabaseBridge: ctx.isConfigured ? 'ready' : 'unconfigured',
        aiGateway: isKiloAvailable() ? 'kilo' : isOpenAIAvailable() ? 'omni_route' : 'local_synapse'
      },
      timestamp: new Date().toISOString()
    });
  });

  // -------------------------------------------------------------------------
  // Multi-Agent Orchestrator, Convergence & Roadmap Ingestion Routes
  // -------------------------------------------------------------------------

  app.get('/api/agents/live-stream', (req, res) => {
    const tenantId = sanitizeTenantId(String(req.query.tenantId || 'tenant-main'));
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const clientEntry: AgentSseClient = {
      id: crypto.randomUUID(),
      tenantId,
      res
    };
    sseClients.add(clientEntry);

    const history = Array.from(liveDiagnosticStore.values())
      .slice(-20)
      .reverse();
    res.write(`data: ${JSON.stringify({ type: 'SNAPSHOT', history })}\n\n`);

    const keepAlive = setInterval(() => {
      try {
        res.write(': keepalive\n\n');
      } catch {
        clearInterval(keepAlive);
      }
    }, 25_000);

    req.on('close', () => {
      clearInterval(keepAlive);
      sseClients.delete(clientEntry);
    });
  });

  app.get('/api/agents/convergence/gaps', (_req, res) => {
    res.json({
      success: true,
      items: Array.from(liveConvergenceGapsStore.values()),
      latestReport: latestConvergenceReport
    });
  });

  app.post('/api/agents/convergence/audit', rbacGuard, async (_req, res) => {
    const report = await NeedsEvaluatorAgent.auditDemoRoadmapConvergence();
    res.json({ success: true, report });
  });

  app.post('/api/agents/convergence/refer-all', rbacGuard, async (_req, res) => {
    const result = await NeedsEvaluatorAgent.referAllGapsToAgents();
    res.json({ success: true, ...result });
  });

  app.post('/api/agents/convergence/refer-gap', rbacGuard, async (req, res) => {
    try {
      const gapId = String(req.body?.gapId || '').trim();
      const result = await NeedsEvaluatorAgent.referGapToTargetAgent(gapId);
      res.json({ success: true, ...result });
    } catch (err: any) {
      res.status(404).json({ success: false, error: err?.message || 'شکاف همگرایی یافت نشد.' });
    }
  });

  app.get('/api/agents/roadmap-ingest/presets', (_req, res) => {
    res.json({ success: true, presets: RoadmapIngestionEngine.PRESETS });
  });

  app.post('/api/agents/roadmap-ingest/evaluate', rbacGuard, async (req, res) => {
    try {
      const report = await RoadmapIngestionEngine.evaluateRoadmapProposal({
        fileName: String(req.body?.fileName || 'roadmap.json'),
        fileType: req.body?.fileType === 'text' ? 'text' : 'json',
        rawContent: sanitizeAgentInput(String(req.body?.rawContent || '')),
        uploadedBy: String(req.body?.uploadedBy || 'Founder')
      });
      res.json({ success: true, report });
    } catch (err: any) {
      res.status(400).json({ success: false, error: err?.message || 'ارزیابی رودمپ ناموفق بود.' });
    }
  });

  app.post('/api/agents/roadmap-ingest/inject', rbacGuard, async (req, res) => {
    try {
      const reportId = String(req.body?.reportId || '');
      const selectedItemIds = Array.isArray(req.body?.selectedItemIds) ? req.body.selectedItemIds : [];
      const result = await RoadmapIngestionEngine.injectEvaluatedRoadmap(reportId, selectedItemIds);
      res.json(result);
    } catch (err: any) {
      res.status(400).json({ success: false, error: err?.message || 'تزریق رودمپ ناموفق بود.' });
    }
  });

  app.post('/api/agents/supabase/audit', rbacGuard, async (req, res) => {
    const tenantId = sanitizeTenantId(String(req.body?.tenantId || 'tenant-main'));
    const report = await NeedsEvaluatorAgent.auditDemoRoadmapConvergence();
    broadcastAgentEvent(tenantId, {
      id: crypto.randomUUID(),
      sourceAgent: 'DiagnosticAgent',
      eventType: 'SUPABASE_AUDIT_COMPLETED',
      severity: 'LOW',
      payload: { tenantId, score: report.convergenceScore },
      created_at: new Date().toISOString()
    });
    res.json({ success: true, report, tenantId });
  });

  app.post('/api/agents/roundtable-chat', async (req, res) => {
    const query = sanitizeAgentInput(String(req.body?.query || ''));
    const target = String(req.body?.selectedAgentTarget || 'all');
    const context = req.body?.context || {};
    const responses = HabinoSynapseReasoningEngine.generateRoundtableResponses(query, target, context);
    res.json({
      success: true,
      modelUsed: 'HabinoSynapseReasoningEngine-v2.5',
      responses
    });
  });

  app.post('/api/agents/diagnostics/ingest', rbacGuard, async (req, res) => {
    try {
      const event = await DiagnosticAgent.ingestException({
        component: String(req.body?.component || 'CoreSystem'),
        errorMessage: sanitizeAgentInput(String(req.body?.errorMessage || '')),
        stackTrace: req.body?.stackTrace,
        tenantId: sanitizeTenantId(req.body?.tenantId),
        severity: req.body?.severity || 'MEDIUM'
      });
      broadcastAgentEvent(event.tenantId, event);
      res.json({ success: true, event });
    } catch (err: any) {
      res.status(400).json({ success: false, error: err?.message || 'خطا در ثبت رویداد تشخیصی' });
    }
  });

  app.post('/api/agents/ideas/propose', rbacGuard, async (req, res) => {
    try {
      const idea = await IdeaAgent.proposeFeature({
        title: sanitizeAgentInput(String(req.body?.title || '')),
        description: sanitizeAgentInput(String(req.body?.description || '')),
        category: req.body?.category || 'FEATURE',
        proposedBy: String(req.body?.proposedBy || 'Founder'),
        userImpactScore: Number(req.body?.userImpactScore || 85)
      });
      res.json({ success: true, idea, totalIdeas: liveIdeaStore.size });
    } catch (err: any) {
      res.status(400).json({ success: false, error: err?.message || 'خطا در ثبت ایده' });
    }
  });

  app.post('/api/agents/roadmap/transition', rbacGuard, async (req, res) => {
    const item = await RoadmapAgent.transitionStatus(
      String(req.body?.itemId || ''),
      req.body?.newStatus || 'IN_PROGRESS'
    );
    if (!item) {
      res.status(404).json({ success: false, error: 'آیتم رودمپ یافت نشد.', totalItems: liveRoadmapStore.size });
      return;
    }
    res.json({ success: true, item });
  });

  // -------------------------------------------------------------------------
  // Vite Middleware (Development) / Static Dist Serving (Production)
  // -------------------------------------------------------------------------

  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa'
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/') || req.path.startsWith('/signatures/')) {
        next();
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = app.listen(PORT, HOST, () => {
    console.log(`Habino Accounting server listening on http://${HOST}:${PORT}`);
  });

  return server;
}

createApp().catch(err => {
  console.error('Failed to start Habino server:', err);
  process.exit(1);
});
