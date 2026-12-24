import React, { useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronDown, Search } from 'lucide-react';
import { InventoryItem } from '../types';
import { toPersianDigits } from '../lib/currencyUtils';

interface SearchableInventorySelectProps {
  inventory: InventoryItem[];
  value: string;
  onChange: (itemId: string) => void;
  className?: string;
}

export const SearchableInventorySelect: React.FC<SearchableInventorySelectProps> = ({
  inventory,
  value,
  onChange,
  className = ''
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const selectId = useId();
  const selectedItem = inventory.find(item => item.id === value);
  const query = search.trim().toLocaleLowerCase();
  const filteredItems = inventory.filter(item =>
    !query || item.name.toLocaleLowerCase().includes(query)
  );

  useEffect(() => {
    const handleClickOutside = (event: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('pointerdown', handleClickOutside);
    return () => document.removeEventListener('pointerdown', handleClickOutside);
  }, []);

  const handleSelect = (itemId: string) => {
    onChange(itemId);
    setIsOpen(false);
    setSearch('');
    triggerRef.current?.focus();
  };

  return (
    <div className={`relative w-full sm:w-40 lg:w-44 min-w-0 shrink-0 ${className}`} ref={containerRef}>
      <button
        ref={triggerRef}
        id={`${selectId}-trigger`}
        type="button"
        data-enter-skip="true"
        aria-label={selectedItem ? `کالای انتخاب‌شده: ${selectedItem.name}` : 'جستجو و انتخاب از انبار'}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={`${selectId}-listbox`}
        onClick={() => {
          setSearch('');
          setIsOpen(open => !open);
        }}
        className={`w-full min-h-9 px-2 py-1.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-700 flex items-center justify-between gap-1 cursor-pointer hover:bg-slate-50 ${
          isOpen ? 'ring-2 ring-blue-500/20 border-blue-500' : ''
        }`}
        title="جستجو و انتخاب سریع از انبار"
      >
        <span className={`min-w-0 truncate text-right ${selectedItem ? 'font-medium' : 'text-slate-400'}`}>
          {selectedItem?.name || 'جستجو از انبار...'}
        </span>
        <ChevronDown className={`w-3.5 h-3.5 shrink-0 text-slate-400 transition-transform ${isOpen ? 'rotate-180 text-blue-600' : ''}`} />
      </button>

      {isOpen && (
        <div className="absolute left-0 top-full z-50 mt-1.5 w-[min(22rem,90vw)] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
          <div className="border-b border-slate-100 bg-slate-50/70 p-2">
            <div className="relative">
              <Search className="absolute right-2.5 top-2 w-3.5 h-3.5 text-slate-400" />
              <input
                type="text"
                autoFocus
                data-enter-skip="true"
                aria-label="جستجوی کالا یا خدمت در انبار"
                placeholder="جستجوی سریع نام کالا یا خدمت..."
                value={search}
                onChange={event => setSearch(event.target.value)}
                onClick={event => event.stopPropagation()}
                onKeyDown={event => {
                  if (event.key === 'Escape') {
                    setIsOpen(false);
                    setSearch('');
                    triggerRef.current?.focus();
                  } else if (event.key === 'Enter') {
                    event.preventDefault();
                    if (filteredItems[0]) handleSelect(filteredItems[0].id);
                  }
                }}
                className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pl-2 pr-8 text-xs focus:border-blue-500 focus:outline-hidden focus:ring-1 focus:ring-blue-500"
              />
            </div>
          </div>

          <div
            id={`${selectId}-listbox`}
            role="listbox"
            aria-label="کالاها و خدمات انبار"
            className="max-h-56 overflow-y-auto p-1"
          >
            {filteredItems.length > 0 ? filteredItems.map(item => (
              <button
                key={item.id}
                type="button"
                role="option"
                aria-selected={item.id === value}
                onClick={() => handleSelect(item.id)}
                className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-right text-[11px] ${
                  item.id === value ? 'bg-blue-50 text-blue-900' : 'text-slate-700 hover:bg-slate-50'
                }`}
              >
                <span className="min-w-0 break-words font-medium">{item.name}</span>
                <span className="flex shrink-0 items-center gap-1.5">
                  {item.type === 'service'
                    ? <span className="text-slate-500">خدمت</span>
                    : <span className="text-slate-500">موجودی {toPersianDigits(item.stock)} {item.unit}</span>}
                  {item.id === value && <Check className="h-3.5 w-3.5 text-blue-600" />}
                </span>
              </button>
            )) : (
              <p className="p-3 text-center text-[11px] text-slate-500">کالا یا خدمتی با این نام پیدا نشد.</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
