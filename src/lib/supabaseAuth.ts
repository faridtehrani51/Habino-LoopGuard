import type { Session, SupabaseClient } from '@supabase/supabase-js';

export type SupabaseAuthStatus = 'authenticated' | 'unauthenticated' | 'expired' | 'not_configured';

export interface FreshSupabaseAccessToken {
  accessToken?: string;
  session?: Session;
  error?: string;
}

export const getSupabaseAuthStatus = (session?: Session | null): SupabaseAuthStatus => {
  if (!session?.access_token || !session.user) return 'unauthenticated';
  const expiresAtMs = Number(session.expires_at || 0) * 1000;
  return expiresAtMs > 0 && expiresAtMs <= Date.now() ? 'expired' : 'authenticated';
};

export const getFreshSupabaseAccessToken = async (
  client: SupabaseClient<any, 'public', any>,
  forceRefresh = false
): Promise<FreshSupabaseAccessToken> => {
  let sessionError = '';

  if (!forceRefresh) {
    try {
      const { data, error } = await client.auth.getSession();
      sessionError = error?.message || '';
      const session = data?.session;
      const expiresAtMs = Number(session?.expires_at || 0) * 1000;
      const isExpiringSoon = expiresAtMs > 0 && expiresAtMs < Date.now() + 30_000;
      if (session?.access_token && session.user && !isExpiringSoon) {
        return { accessToken: session.access_token, session };
      }
    } catch (error) {
      sessionError = error instanceof Error ? error.message : String(error);
    }
  }

  try {
    const { data, error } = await client.auth.refreshSession();
    if (error) {
      return {
        error: [sessionError, error.message].filter(Boolean).join('؛ ')
      };
    }
    const session = data?.session;
    if (!session?.access_token || !session.user) {
      return {
        error: sessionError || 'نشست احراز هویت‌شده Supabase پیدا نشد یا قابل تمدید نیست.'
      };
    }
    return { accessToken: session.access_token, session };
  } catch (error) {
    return {
      error: [sessionError, error instanceof Error ? error.message : String(error)]
        .filter(Boolean)
        .join('؛ ')
    };
  }
};

export const isLocalSupabaseBridgeAllowed = (): boolean => {
  const isViteDev = typeof import.meta !== 'undefined' && Boolean(import.meta.env.DEV);
  const isLoopbackHost = typeof window !== 'undefined' &&
    ['localhost', '127.0.0.1', '::1'].includes(window.location.hostname);
  return isViteDev && isLoopbackHost;
};

export const SUPABASE_LOGIN_REQUEST_EVENT = 'habino:open-supabase-login';
export const SUPABASE_LOGIN_SUCCEEDED_EVENT = 'habino:supabase-login-succeeded';

export const requestSupabaseLogin = (): void => {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(SUPABASE_LOGIN_REQUEST_EVENT));
  }
};
