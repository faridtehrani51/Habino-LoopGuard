import React, { useEffect, useId, useState } from 'react';
import amberOrangeDayLogo from '../../assets/images/APP_ICON_Orange Day.jpeg';
import amberOrangeNightLogo from '../../assets/images/APP_ICON_Amber orange night.jpeg';
import turquoiseGoldDayLogo from '../../assets/images/APP_ICON_Golden turquoise day.jpeg';
import turquoiseGoldNightLogo from '../../assets/images/AOO_ICON_Golden turquoise night.jpeg';
import royalNavyDayLogo from '../../assets/images/APP_ICON_Surmeh_Day.jpeg';
import royalNavyNightLogo from '../../assets/images/APP_ICON_Surmeh Bank Night.jpeg';
import monochromeSlateDayLogo from '../../assets/images/APP_ICON_Minimal charcoal day.jpeg';
import monochromeSlateNightLogo from '../../assets/images/APP_ICON_Minimal charcoal.jpeg';
import { getStoredThemePreset, isThemePresetId, ThemePresetId } from '../../lib/themePresets';

const THEME_LOGOS: Record<ThemePresetId, { day: string; night: string }> = {
  'midnight-amber': { day: amberOrangeDayLogo, night: amberOrangeNightLogo },
  'turquoise-gold': { day: turquoiseGoldDayLogo, night: turquoiseGoldNightLogo },
  'royal-navy': { day: royalNavyDayLogo, night: royalNavyNightLogo },
  'monochrome-slate': { day: monochromeSlateDayLogo, night: monochromeSlateNightLogo }
};

interface BrandVectorPalette {
  hStart: string;
  hEnd: string;
  cloudFill: string;
  cloudStroke: string;
  arrowStart: string;
  arrowEnd: string;
  wordmark: string;
  subtitle: string;
}

const VECTOR_PALETTES: Record<ThemePresetId, { day: BrandVectorPalette; night: BrandVectorPalette }> = {
  'midnight-amber': {
    day: {
      hStart: '#C2410C',
      hEnd: '#F97316',
      cloudFill: '#FFFFFF',
      cloudStroke: '#EA580C',
      arrowStart: '#EA580C',
      arrowEnd: '#F59E0B',
      wordmark: '#1E293B',
      subtitle: '#475569'
    },
    night: {
      hStart: '#EA580C',
      hEnd: '#F59E0B',
      cloudFill: '#111827',
      cloudStroke: '#FBBF24',
      arrowStart: '#F59E0B',
      arrowEnd: '#FDE047',
      wordmark: '#F8FAFC',
      subtitle: '#FCD34D'
    }
  },
  'turquoise-gold': {
    day: {
      hStart: '#0F766E',
      hEnd: '#14B8A6',
      cloudFill: '#FFFFFF',
      cloudStroke: '#0D9488',
      arrowStart: '#0F766E',
      arrowEnd: '#2DD4BF',
      wordmark: '#134E4A',
      subtitle: '#475569'
    },
    night: {
      hStart: '#0284C7',
      hEnd: '#2DD4BF',
      cloudFill: '#0B1D24',
      cloudStroke: '#EAB308',
      arrowStart: '#D4AF37',
      arrowEnd: '#FDE047',
      wordmark: '#FFFFFF',
      subtitle: '#EAB308'
    }
  },
  'royal-navy': {
    day: {
      hStart: '#1E3A8A',
      hEnd: '#2563EB',
      cloudFill: '#FFFFFF',
      cloudStroke: '#38BDF8',
      arrowStart: '#1D4ED8',
      arrowEnd: '#38BDF8',
      wordmark: '#0F172A',
      subtitle: '#475569'
    },
    night: {
      hStart: '#1D4ED8',
      hEnd: '#60A5FA',
      cloudFill: '#0F172A',
      cloudStroke: '#60A5FA',
      arrowStart: '#3B82F6',
      arrowEnd: '#93C5FD',
      wordmark: '#F8FAFC',
      subtitle: '#93C5FD'
    }
  },
  'monochrome-slate': {
    day: {
      hStart: '#1E293B',
      hEnd: '#475569',
      cloudFill: '#FFFFFF',
      cloudStroke: '#334155',
      arrowStart: '#1E293B',
      arrowEnd: '#64748B',
      wordmark: '#0F172A',
      subtitle: '#475569'
    },
    night: {
      hStart: '#94A3B8',
      hEnd: '#F1F5F9',
      cloudFill: '#0F172A',
      cloudStroke: '#CBD5E1',
      arrowStart: '#CBD5E1',
      arrowEnd: '#FFFFFF',
      wordmark: '#F8FAFC',
      subtitle: '#CBD5E1'
    }
  }
};

const CLOUD_PATH =
  'M 42 74 C 31.5 74, 27 65, 29.5 56 C 31.5 48.5, 38.5 45, 45 46.8 C 47.5 35.5, 56.5 30.5, 65.5 32.8 C 73 34.7, 78 40.5, 79.2 47.5 C 87.2 48.5, 91.5 55.5, 90.2 63.5 C 89 70.2, 83.8 74, 76.5 74 Z';

interface HabinoBrandLogoProps {
  className?: string;
  alt?: string;
  variant?: 'mark' | 'lockup' | 'raster';
}

export const HabinoBrandLogo: React.FC<HabinoBrandLogoProps> = ({
  className = 'h-12 w-12',
  alt = 'لوگوی هابینو',
  variant = 'mark'
}) => {
  const uid = useId().replace(/:/g, '');
  const [themeState, setThemeState] = useState(() => {
    if (typeof document === 'undefined') return { preset: getStoredThemePreset(), isDark: false };
    const root = document.documentElement;
    return {
      preset: isThemePresetId(root.dataset.themePreset) ? root.dataset.themePreset : getStoredThemePreset(),
      isDark: root.dataset.theme === 'dark' || root.classList.contains('dark')
    };
  });

  useEffect(() => {
    const syncTheme = () => {
      const root = document.documentElement;
      setThemeState({
        preset: isThemePresetId(root.dataset.themePreset) ? root.dataset.themePreset : getStoredThemePreset(),
        isDark: root.dataset.theme === 'dark' || root.classList.contains('dark')
      });
    };

    const root = document.documentElement;
    const observer = new MutationObserver(syncTheme);
    observer.observe(root, { attributes: true, attributeFilter: ['class', 'data-theme', 'data-theme-preset'] });
    window.addEventListener('habino-theme-change', syncTheme);
    window.addEventListener('habino-theme-preset-change', syncTheme);
    syncTheme();

    return () => {
      observer.disconnect();
      window.removeEventListener('habino-theme-change', syncTheme);
      window.removeEventListener('habino-theme-preset-change', syncTheme);
    };
  }, []);

  const modeKey = themeState.isDark ? 'night' : 'day';
  const rasterLogo = THEME_LOGOS[themeState.preset][themeState.isDark ? 'night' : 'day'];
  const palette = VECTOR_PALETTES[themeState.preset][modeKey];

  if (variant === 'raster') {
    return <img src={rasterLogo} alt={alt} className={`object-contain ${className}`} />;
  }

  const hGradId = `habino-h-${uid}`;
  const arrowGradId = `habino-arrow-${uid}`;
  const clipHId = `habino-clip-${uid}`;
  const isLockup = variant === 'lockup';

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={isLockup ? '0 0 180 164' : '0 0 120 120'}
      role={alt ? 'img' : undefined}
      aria-label={alt || undefined}
      aria-hidden={alt ? undefined : true}
      className={`object-contain select-none ${className}`}
    >
      <defs>
        <linearGradient id={hGradId} x1="12%" y1="8%" x2="88%" y2="92%">
          <stop offset="0%" stopColor={palette.hStart} />
          <stop offset="100%" stopColor={palette.hEnd} />
        </linearGradient>
        <linearGradient id={arrowGradId} x1="0%" y1="100%" x2="100%" y2="0%">
          <stop offset="0%" stopColor={palette.arrowStart} />
          <stop offset="100%" stopColor={palette.arrowEnd} />
        </linearGradient>
        <clipPath id={clipHId}>
          <rect x="16" y="14" width="26" height="92" rx="9" />
          <rect x="78" y="14" width="26" height="92" rx="9" />
          <rect x="34" y="49" width="52" height="22" />
        </clipPath>
      </defs>

      <g transform={isLockup ? 'translate(30, 4)' : undefined}>
        {/* Letter H pillars + bridge with subtle architectural gloss */}
        <g clipPath={`url(#${clipHId})`}>
          <rect x="16" y="14" width="88" height="92" fill={`url(#${hGradId})`} />
          <path
            d="M 76 14 L 104 14 L 104 50 C 90 48, 82 36, 76 14 Z"
            fill="#FFFFFF"
            opacity="0.14"
          />
          <path
            d="M 16 106 L 44 106 C 36 88, 28 78, 16 74 Z"
            fill="#000000"
            opacity="0.12"
          />
        </g>

        {/* Unified cloud cutout with consistent outline across all themes */}
        <path
          d={CLOUD_PATH}
          fill={palette.cloudFill}
          stroke={palette.cloudStroke}
          strokeWidth="3.2"
          strokeLinejoin="round"
        />

        {/* Halo break on cloud edge where growth arrow sweeps in */}
        <path
          d="M 35 77 Q 53 71 63 53"
          fill="none"
          stroke={palette.cloudFill}
          strokeWidth="8.5"
          strokeLinecap="round"
        />

        {/* Upward financial growth arrow */}
        <path
          d="M 35 77 Q 53 71 63 53"
          fill="none"
          stroke={`url(#${arrowGradId})`}
          strokeWidth="4.8"
          strokeLinecap="round"
        />
        <path
          d="M 55.2 51.4 L 69.8 43.2 L 66.8 59.6 L 62.1 53.6 Z"
          fill={`url(#${arrowGradId})`}
        />
      </g>

      {isLockup && (
        <g textAnchor="middle">
          <text
            x="90"
            y="141"
            fill={palette.wordmark}
            fontSize="30"
            fontWeight="800"
            letterSpacing="-0.6"
            fontFamily="Vazirmatn, ui-sans-serif, system-ui, -apple-system, sans-serif"
          >
            habino
          </text>
          <text
            x="90"
            y="157"
            fill={palette.subtitle}
            fontSize="7.6"
            fontWeight="600"
            letterSpacing="1.2"
            fontFamily="Vazirmatn, ui-sans-serif, system-ui, -apple-system, sans-serif"
          >
            CLOUD FINANCIAL SOFTWARE
          </text>
        </g>
      )}
    </svg>
  );
};

export default HabinoBrandLogo;
