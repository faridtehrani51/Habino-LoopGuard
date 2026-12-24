import { supabase } from './supabase';

export interface UserPersonalSettings {
  tableDensity: 'comfortable' | 'compact';
  shortcutHints: boolean;
  notifications: {
    crmMessages: boolean;
    roleDeadlines: boolean;
    inventoryAlerts: boolean;
  };
}

export const DEFAULT_USER_PERSONAL_SETTINGS: UserPersonalSettings = {
  tableDensity: 'comfortable',
  shortcutHints: true,
  notifications: {
    crmMessages: true,
    roleDeadlines: true,
    inventoryAlerts: true
  }
};

export const USER_PERSONAL_SETTINGS_UPDATED_EVENT = 'habino:user-personal-settings-updated';

export const parseUserPersonalSettings = (value: unknown): UserPersonalSettings | null => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const settings = value as Record<string, unknown>;
  const notifications = settings.notifications;
  if (typeof notifications !== 'object' || notifications === null || Array.isArray(notifications)) return null;
  const notificationSettings = notifications as Record<string, unknown>;
  if (
    (settings.tableDensity !== 'comfortable' && settings.tableDensity !== 'compact') ||
    typeof settings.shortcutHints !== 'boolean' ||
    typeof notificationSettings.crmMessages !== 'boolean' ||
    typeof notificationSettings.roleDeadlines !== 'boolean' ||
    typeof notificationSettings.inventoryAlerts !== 'boolean'
  ) return null;
  return {
    tableDensity: settings.tableDensity,
    shortcutHints: settings.shortcutHints,
    notifications: {
      crmMessages: notificationSettings.crmMessages,
      roleDeadlines: notificationSettings.roleDeadlines,
      inventoryAlerts: notificationSettings.inventoryAlerts
    }
  };
};

const requestMySettings = async (
  method: 'GET' | 'PUT',
  settings?: UserPersonalSettings
): Promise<UserPersonalSettings> => {
  const { data: { session }, error: sessionError } = await supabase.auth.getSession();
  if (sessionError || !session?.access_token) {
    throw new Error('نشست ورود معتبر نیست؛ دوباره وارد حساب شوید.');
  }

  const response = await fetch('/api/auth/my-preferences', {
    method,
    headers: {
      Authorization: `Bearer ${session.access_token}`,
      ...(settings ? { 'Content-Type': 'application/json' } : {})
    },
    body: settings ? JSON.stringify({ preferences: settings }) : undefined
  });
  const result = await response.json().catch(() => null);
  const parsed = parseUserPersonalSettings(result?.preferences);
  if (!response.ok || result?.success !== true || !parsed) {
    throw new Error(result?.error || 'دریافت یا ذخیره ترجیحات شخصی ناموفق بود.');
  }
  return parsed;
};

export const loadUserPersonalSettings = (): Promise<UserPersonalSettings> =>
  requestMySettings('GET');

export const saveUserPersonalSettings = async (
  settings: UserPersonalSettings
): Promise<UserPersonalSettings> => {
  const saved = await requestMySettings('PUT', settings);
  window.dispatchEvent(new CustomEvent(USER_PERSONAL_SETTINGS_UPDATED_EVENT, { detail: saved }));
  return saved;
};

export const getPersonalThemeKey = (userId: string): string =>
  `habino_personal_theme_${userId}`;
