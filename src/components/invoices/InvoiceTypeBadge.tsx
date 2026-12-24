import React from 'react';

export interface InvoiceTypeBadgeProps {
  label: string;
  textColor: string;
  compact?: boolean;
}

export const InvoiceTypeBadge: React.FC<InvoiceTypeBadgeProps> = ({
  label,
  textColor,
  compact = false
}) => (
  <span
    className={`${compact ? 'text-[10px]' : 'text-xs'} font-semibold whitespace-nowrap ${textColor}`}
  >
    {label}
  </span>
);
