import React, { useMemo, useState } from 'react';
import { Check, Search, X } from 'lucide-react';

export type CrmPickerUser = {
  user_id: string;
  full_name: string;
  email: string;
  role: string;
  status: string;
};

interface CrmMemberPickerProps {
  users: CrmPickerUser[];
  selectedIds: string[];
  onChange: (ids: string[]) => void;
  disabled?: boolean;
  loading?: boolean;
  error?: string;
  excludeIds?: string[];
  roleLabels?: Record<string, string>;
}

const defaultRoleLabels: Record<string, string> = {
  tenant_owner: 'مالک مستأجر',
  tenant_accountant: 'حسابدار',
  tenant_cashier: 'صندوقدار',
  tenant_inventory: 'انباردار',
  tenant_auditor: 'حسابرس'
};

export const CrmMemberPicker: React.FC<CrmMemberPickerProps> = ({
  users,
  selectedIds,
  onChange,
  disabled = false,
  loading = false,
  error = '',
  excludeIds = [],
  roleLabels = defaultRoleLabels
}) => {
  const [query, setQuery] = useState('');
  const excluded = useMemo(() => new Set(excludeIds), [excludeIds]);
  const availableUsers = users.filter(user =>
    user.status === 'active' &&
    !excluded.has(user.user_id)
  );
  const filteredUsers = availableUsers.filter(user =>
    `${user.full_name} ${user.email} ${roleLabels[user.role] || user.role}`
      .toLocaleLowerCase()
      .includes(query.trim().toLocaleLowerCase())
  );
  const selected = availableUsers.filter(user => selectedIds.includes(user.user_id));

  const toggle = (userId: string) => {
    if (disabled) return;
    onChange(selectedIds.includes(userId)
      ? selectedIds.filter(id => id !== userId)
      : [...selectedIds, userId]);
  };

  return (
    <div className="space-y-2" data-testid="crm-member-picker">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={disabled || loading || availableUsers.length === 0}
          onClick={() => onChange(availableUsers.map(user => user.user_id))}
          className="rounded-lg border border-[var(--habino-card-border)] px-3.5 py-2 text-xs font-semibold text-[var(--habino-ink-body)] hover:bg-[var(--habino-surface-hover)] disabled:opacity-50"
        >
          انتخاب همه اعضای فعال
        </button>
        <button
          type="button"
          disabled={disabled || selectedIds.length === 0}
          onClick={() => onChange([])}
          className="rounded-lg px-3.5 py-2 text-xs font-semibold text-[var(--habino-ink-muted)] hover:bg-[var(--habino-surface-hover)] disabled:opacity-50"
        >
          پاک کردن انتخاب
        </button>
      </div>

      {selected.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {selected.map(user => (
            <span
              key={user.user_id}
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--habino-card-border)] bg-[var(--habino-accent-soft)] px-2 py-1 text-[11px] text-[var(--habino-ink-body)]"
            >
              {user.full_name || user.email}
              <button
                type="button"
                aria-label={`حذف ${user.full_name || user.email} از انتخاب`}
                disabled={disabled}
                onClick={() => toggle(user.user_id)}
                className="text-[var(--habino-ink-muted)] hover:text-[var(--habino-danger)] disabled:opacity-50"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      )}

      <label className="relative block">
        <Search className="pointer-events-none absolute right-3 top-2.5 h-4 w-4 text-[var(--habino-ink-muted)]" />
        <input
          value={query}
          onChange={event => setQuery(event.target.value)}
          disabled={disabled || loading}
          placeholder="جست‌وجو با نام، ایمیل یا نقش"
          className="w-full rounded-lg border border-[var(--habino-card-border)] bg-[var(--habino-surface)] py-2 pr-9 pl-3 text-xs text-[var(--habino-ink)] disabled:opacity-50"
        />
      </label>

      <div className="max-h-48 overflow-y-auto rounded-lg border border-[var(--habino-card-border)]">
        {filteredUsers.map(user => {
          const checked = selectedIds.includes(user.user_id);
          return (
            <button
              type="button"
              key={user.user_id}
              disabled={disabled}
              onClick={() => toggle(user.user_id)}
              className="flex w-full items-center gap-2 border-b border-[var(--habino-border)] px-3 py-2 text-right last:border-b-0 hover:bg-[var(--habino-surface-hover)] disabled:opacity-50"
            >
              <span className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${checked ? 'border-[var(--habino-accent)] bg-[var(--habino-accent)] text-[var(--habino-accent-contrast)]' : 'border-[var(--habino-card-border)]'}`}>
                {checked && <Check className="h-3 w-3" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs font-semibold text-[var(--habino-ink)]">{user.full_name || user.email}</span>
                <span className="block truncate text-[10px] text-[var(--habino-ink-muted)]">{user.email} · {roleLabels[user.role] || user.role} · فعال</span>
              </span>
            </button>
          );
        })}
        {filteredUsers.length === 0 && (
          <p className="p-4 text-center text-xs text-[var(--habino-ink-muted)]">
            {loading ? 'در حال به‌روزرسانی اعضا…' : 'عضوی پیدا نشد.'}
          </p>
        )}
      </div>
      {error && <p role="alert" className="text-xs text-[var(--habino-danger)]">{error}</p>}
    </div>
  );
};
