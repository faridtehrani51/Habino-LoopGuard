import React from 'react';

export interface SettingsSectionHeaderProps {
  icon: React.ReactNode;
  title: string;
  description?: string;
}

export const SettingsSectionHeader: React.FC<SettingsSectionHeaderProps> = ({
  icon,
  title,
  description
}) => (
  <div dir="rtl">
    <div className="flex items-center gap-3">
      <div className="w-10 h-10 rounded-xl bg-[var(--habino-accent-soft)] text-[var(--habino-accent)] flex items-center justify-center">
        {icon}
      </div>
      <h2 className="text-xl font-bold text-[var(--habino-ink)]">{title}</h2>
    </div>
    {description && (
      <p className="text-sm text-[var(--habino-ink-muted)] mt-1">{description}</p>
    )}
  </div>
);
