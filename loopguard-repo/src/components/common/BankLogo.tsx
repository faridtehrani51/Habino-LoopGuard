import React from 'react';
import { Landmark } from 'lucide-react';
import { resolveBankLogoAsset } from '../../lib/bankLogos';

export const BankLogo: React.FC<{ bankName?: string }> = ({ bankName }) => {
  const logoAsset = bankName ? resolveBankLogoAsset(bankName) : undefined;
  const label = bankName ? `لوگوی ${bankName}` : 'لوگوی بانک';

  return (
    <span
      data-bank-logo={logoAsset ? 'official' : 'fallback'}
      data-allow-surface-override="true"
      role="img"
      aria-label={logoAsset ? label : `${label} (نشان عمومی)`}
      title={label}
      className={`inline-flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[var(--habino-border)] ${
        logoAsset ? 'bg-white p-1' : 'bg-[var(--habino-surface-secondary)] text-[var(--habino-ink-muted)]'
      }`}
    >
      {logoAsset
        ? <img src={logoAsset} alt="" aria-hidden="true" className="h-full w-full object-contain" />
        : <Landmark className="h-5 w-5" aria-hidden="true" />}
    </span>
  );
};
