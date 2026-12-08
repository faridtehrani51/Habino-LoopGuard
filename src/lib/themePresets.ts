export type ThemePresetId = 'midnight-amber' | 'turquoise-gold' | 'royal-navy' | 'monochrome-slate';

export const THEME_PRESET_STORAGE_KEY = 'habino_theme_preset';

export const THEME_PRESETS: Array<{
  id: ThemePresetId;
  label: string;
  dayAccent: string;
  nightAccent: string;
  chart: string;
}> = [
  { id: 'midnight-amber', label: 'شب کهربایی و روز نارنجی', dayAccent: '#EA580C', nightAccent: '#F59E0B', chart: '#0F172A' },
  { id: 'turquoise-gold', label: 'فیروزه‌ای و طلایی', dayAccent: '#0F766E', nightAccent: '#D4AF37', chart: '#D4AF37' },
  { id: 'royal-navy', label: 'سرمه‌ای بانکی', dayAccent: '#1D4ED8', nightAccent: '#60A5FA', chart: '#D97706' },
  { id: 'monochrome-slate', label: 'ذغالی مینیمال', dayAccent: '#334155', nightAccent: '#F8FAFC', chart: '#94A3B8' }
];

export const isThemePresetId = (value: string | null | undefined): value is ThemePresetId =>
  THEME_PRESETS.some(preset => preset.id === value);

export const getStoredThemePreset = (): ThemePresetId => {
  if (typeof window === 'undefined') return 'midnight-amber';
  const stored = localStorage.getItem(THEME_PRESET_STORAGE_KEY);
  return isThemePresetId(stored) ? stored : 'midnight-amber';
};

export const applyThemePreset = (preset: ThemePresetId): void => {
  document.documentElement.dataset.themePreset = preset;
  localStorage.setItem(THEME_PRESET_STORAGE_KEY, preset);
  window.dispatchEvent(new CustomEvent('habino-theme-preset-change', { detail: preset }));
  window.dispatchEvent(new CustomEvent('habino-theme-change'));
};
