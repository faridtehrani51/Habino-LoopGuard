import React from 'react';

interface SkeletonProps {
  className?: string;
  label?: string;
}

const SkeletonBlock: React.FC<{ className?: string }> = ({ className = '' }) => (
  <div aria-hidden="true" className={`habino-skeleton rounded-md ${className}`} />
);

const SkeletonStatus: React.FC<SkeletonProps & { children: React.ReactNode }> = ({
  children,
  className = '',
  label = 'در حال بارگذاری اطلاعات...'
}) => (
  <div
    dir="rtl"
    role="status"
    aria-live="polite"
    aria-busy="true"
    aria-label={label}
    className={`w-full space-y-4 p-4 ${className}`}
  >
    <span className="sr-only">{label}</span>
    {children}
  </div>
);

export const TableSkeleton: React.FC<SkeletonProps & { rows?: number; columns?: number; embedded?: boolean }> = ({
  rows = 5,
  columns = 5,
  className,
  label,
  embedded = false
}) => {
  const content = (
    <>
      <div className="habino-skeleton h-9 rounded-lg" aria-hidden="true" />
      <div className="overflow-x-auto rounded-xl border border-[var(--habino-border)]">
        {Array.from({ length: rows }, (_, row) => (
          <div
            key={row}
            aria-hidden="true"
            className="grid min-w-[700px] gap-3 border-b border-[var(--habino-border)] p-3 last:border-b-0"
            style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
          >
            {Array.from({ length: columns }, (_, column) => (
              <SkeletonBlock
                key={column}
                className={`h-4 ${column === 0 ? 'w-3/4' : column === columns - 1 ? 'w-1/2' : 'w-full'}`}
              />
            ))}
          </div>
        ))}
      </div>
    </>
  );

  if (embedded) {
    return <div className={`w-full space-y-4 ${className || ''}`}>{content}</div>;
  }

  return (
    <SkeletonStatus className={className} label={label}>
      {content}
    </SkeletonStatus>
  );
};

export const ListSkeleton: React.FC<SkeletonProps & { rows?: number }> = ({
  rows = 4,
  className,
  label
}) => (
  <SkeletonStatus className={className} label={label}>
    {Array.from({ length: rows }, (_, index) => (
      <div
        key={index}
        aria-hidden="true"
        className="flex items-start gap-3 rounded-xl border border-[var(--habino-border)] p-3"
      >
        <SkeletonBlock className="h-10 w-10 shrink-0 rounded-full" />
        <div className="min-w-0 flex-1 space-y-2">
          <SkeletonBlock className="h-4 w-2/5" />
          <SkeletonBlock className="h-3 w-4/5" />
        </div>
        <SkeletonBlock className="h-3 w-12 shrink-0" />
      </div>
    ))}
  </SkeletonStatus>
);

export const PageSkeleton: React.FC<SkeletonProps> = ({ className, label }) => (
  <SkeletonStatus className={`mx-auto min-h-[50vh] max-w-7xl ${className || ''}`} label={label}>
    <div className="flex items-center justify-between gap-4">
      <div className="min-w-0 flex-1 space-y-2">
        <SkeletonBlock className="h-6 w-1/3" />
        <SkeletonBlock className="h-3 w-1/2" />
      </div>
      <SkeletonBlock className="h-9 w-28 shrink-0 rounded-lg" />
    </div>
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {Array.from({ length: 4 }, (_, index) => (
        <div key={index} aria-hidden="true" className="space-y-3 rounded-xl border border-[var(--habino-border)] p-4">
          <SkeletonBlock className="h-3 w-1/3" />
          <SkeletonBlock className="h-6 w-2/3" />
        </div>
      ))}
    </div>
    <div className="rounded-xl border border-[var(--habino-border)] p-2">
      <TableSkeleton rows={4} columns={4} className="p-2" embedded />
    </div>
  </SkeletonStatus>
);
