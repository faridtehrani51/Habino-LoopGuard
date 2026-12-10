import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';

const QUICK_MODULES = [
  { id: 'dashboard', label: 'داشبورد' },
  { id: 'invoices', label: 'فاکتورها و اسناد' },
  { id: 'checks', label: 'چک‌های صیادی' },
  { id: 'transactions', label: 'تراکنش‌ها' },
  { id: 'clients', label: 'طرف‌های حساب' },
  { id: 'inventory', label: 'انبار' },
  { id: 'banks', label: 'بانک‌ها و صندوق' },
  { id: 'ledger', label: 'دفتر کل و روزنامه' },
  { id: 'reports', label: 'گزارش‌ها و تراز' },
  { id: 'equity', label: 'سرمایه و شرکا' },
  { id: 'settings', label: 'تنظیمات سیستم' }
] as const;

export interface AccountingQuickLauncher {
  id: string;
  label: string;
  onSelect: () => void;
}

interface AccountingShortcutsOptions {
  enabled: boolean;
  onNavigate: (moduleId: string) => void;
  onToggleTheme: () => void;
  onNewInvoice: () => void;
  onEscape: () => void;
  onOpenStudios: () => void;
  quickLaunchers?: AccountingQuickLauncher[];
}

const isEditableTarget = (target: EventTarget | null): boolean => {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    Boolean(target.closest('input, textarea, select, [contenteditable="true"], [role="textbox"]'))
  );
};

const getVisibleAsideNavItems = (scope?: HTMLElement | null): HTMLElement[] => {
  const root: Document | HTMLElement = scope || document;
  const selector = scope ? '[data-accounting-nav]' : 'aside [data-accounting-nav]';
  return Array.from(root.querySelectorAll<HTMLElement>(selector)).filter(item => {
    if (item.hasAttribute('disabled') || item.getAttribute('aria-disabled') === 'true') {
      return false;
    }
    return item.getClientRects().length > 0;
  });
};

const scrollItemInsideSidebarOnly = (item: HTMLElement) => {
  const navContainer = item.closest<HTMLElement>('aside nav, aside');
  if (!navContainer || navContainer.scrollHeight <= navContainer.clientHeight + 2) {
    return;
  }
  const containerRect = navContainer.getBoundingClientRect();
  const itemRect = item.getBoundingClientRect();
  const padding = 8;

  if (itemRect.top < containerRect.top + padding) {
    navContainer.scrollTop -= containerRect.top + padding - itemRect.top;
  } else if (itemRect.bottom > containerRect.bottom - padding) {
    navContainer.scrollTop += itemRect.bottom - (containerRect.bottom - padding);
  }
};

const focusNavigationItem = (items: HTMLElement[], nextIndex: number) => {
  if (items.length === 0) return;
  const wrappedIndex = (nextIndex + items.length) % items.length;
  const next = items[wrappedIndex];
  next.focus({ preventScroll: true });
  scrollItemInsideSidebarOnly(next);
  if (next.dataset.studiosToggle === 'true') {
    next.dispatchEvent(new CustomEvent('habino:open-studios', { bubbles: true }));
  }
};

export const useAccountingShortcuts = ({
  enabled,
  onNavigate,
  onToggleTheme,
  onNewInvoice,
  onEscape,
  onOpenStudios,
  quickLaunchers
}: AccountingShortcutsOptions) => {
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [menuNavEngaged, setMenuNavEngaged] = useState(false);
  const paletteInputRef = useRef<HTMLInputElement>(null);
  const menuNavEngagedRef = useRef(false);
  const quickLaunchersRef = useRef<AccountingQuickLauncher[] | undefined>(quickLaunchers);
  quickLaunchersRef.current = quickLaunchers;

  const setMenuEngaged = useCallback((next: boolean) => {
    menuNavEngagedRef.current = next;
    setMenuNavEngaged(next);
  }, []);

  const filteredModules = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase();
    return QUICK_MODULES.filter(
      module => !normalizedQuery || module.label.toLocaleLowerCase().includes(normalizedQuery)
    );
  }, [query]);

  useEffect(() => {
    if (!paletteOpen) return;
    paletteInputRef.current?.focus();
  }, [paletteOpen]);

  useEffect(() => {
    const openStudios = () => onOpenStudios();
    document.addEventListener('habino:open-studios', openStudios);
    return () => document.removeEventListener('habino:open-studios', openStudios);
  }, [onOpenStudios]);

  // Keep menu engagement active when interacting inside the sidebar,
  // and cleanly unlock outer page scroll as soon as the user interacts outside.
  useEffect(() => {
    if (!enabled) {
      setMenuEngaged(false);
      return;
    }

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Element && target.closest('aside [data-accounting-nav], aside nav')) {
        setMenuEngaged(true);
      } else {
        setMenuEngaged(false);
      }
    };

    const handleFocusIn = (event: FocusEvent) => {
      const target = event.target;
      if (target instanceof Element && target.closest('aside [data-accounting-nav]')) {
        setMenuEngaged(true);
      } else if (menuNavEngagedRef.current) {
        setMenuEngaged(false);
      }
    };

    document.addEventListener('pointerdown', handlePointerDown, true);
    document.addEventListener('focusin', handleFocusIn, true);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('focusin', handleFocusIn, true);
    };
  }, [enabled, setMenuEngaged]);

  // Lock outer page scroll while sidebar menu keyboard navigation is engaged
  useEffect(() => {
    if (!enabled || !menuNavEngaged || paletteOpen || helpOpen) return;

    const handleWheel = (event: WheelEvent) => {
      const target = event.target;
      if (target instanceof Element) {
        const scrollableNav = target.closest<HTMLElement>('aside nav, aside');
        if (scrollableNav && scrollableNav.scrollHeight > scrollableNav.clientHeight + 2) {
          const atTop = scrollableNav.scrollTop <= 0 && event.deltaY < 0;
          const atBottom =
            scrollableNav.scrollTop + scrollableNav.clientHeight >= scrollableNav.scrollHeight - 1 &&
            event.deltaY > 0;
          if (!atTop && !atBottom) {
            return;
          }
        }
      }
      if (event.cancelable) {
        event.preventDefault();
      }
    };

    window.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      window.removeEventListener('wheel', handleWheel);
    };
  }, [enabled, menuNavEngaged, paletteOpen, helpOpen]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLElement && event.target.getAttribute('role') === 'tab') {
        const current = event.target;
        if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) {
          const tablist = current.closest('[role="tablist"]');
          const tabs = Array.from(tablist?.querySelectorAll<HTMLElement>('[role="tab"]') || []);
          const index = tabs.indexOf(current);
          if (index >= 0 && tabs.length > 0) {
            event.preventDefault();
            const rtl = getComputedStyle(current).direction === 'rtl';
            const delta =
              event.key === 'ArrowDown'
                ? 1
                : event.key === 'ArrowUp'
                  ? -1
                  : event.key === 'ArrowRight'
                    ? rtl
                      ? -1
                      : 1
                    : rtl
                      ? 1
                      : -1;
            const nextIndex =
              event.key === 'Home'
                ? 0
                : event.key === 'End'
                  ? tabs.length - 1
                  : (index + delta + tabs.length) % tabs.length;
            tabs[nextIndex].focus({ preventScroll: true });
            tabs[nextIndex].click();
          }
          return;
        }
      }

      const isPaletteShortcut =
        (event.ctrlKey || event.metaKey) &&
        (event.key.toLowerCase() === 'k' || event.code === 'KeyK');
      const isSpacePaletteShortcut = event.altKey && event.code === 'Space';

      if (event.key === 'Escape') {
        setMenuEngaged(false);
        if (paletteOpen) {
          event.preventDefault();
          setPaletteOpen(false);
          setQuery('');
          return;
        }
        if (helpOpen) {
          event.preventDefault();
          setHelpOpen(false);
          return;
        }
        if (enabled) onEscape();
        return;
      }

      if (isPaletteShortcut || isSpacePaletteShortcut) {
        if (!enabled) return;
        event.preventDefault();
        setMenuEngaged(false);
        setHelpOpen(false);
        setPaletteOpen(value => !value);
        setQuery('');
        return;
      }

      if (!enabled || isEditableTarget(event.target)) {
        if (isEditableTarget(event.target)) setMenuEngaged(false);
        return;
      }

      const activeModalOpen = Boolean(document.querySelector('[role="dialog"][aria-modal="true"]'));
      const activeNavFromDom =
        document.activeElement instanceof Element
          ? document.activeElement.closest<HTMLElement>('aside [data-accounting-nav]')
          : null;
      const isEngagedInMenu = menuNavEngagedRef.current || Boolean(activeNavFromDom);

      if (
        !activeModalOpen &&
        !paletteOpen &&
        !helpOpen &&
        isEngagedInMenu &&
        ['ArrowDown', 'ArrowUp', 'Home', 'End', 'PageDown', 'PageUp', 'Enter', ' '].includes(event.key)
      ) {
        const navItems = getVisibleAsideNavItems();
        if (navItems.length > 0) {
          let currentIndex = activeNavFromDom ? navItems.indexOf(activeNavFromDom) : -1;
          if (currentIndex < 0) {
            currentIndex = navItems.findIndex(
              item => item.getAttribute('aria-current') === 'page' || item.tabIndex === 0
            );
          }
          if (currentIndex < 0) currentIndex = 0;

          if (['ArrowDown', 'ArrowUp', 'Home', 'End', 'PageDown', 'PageUp'].includes(event.key)) {
            event.preventDefault();
            setMenuEngaged(true);
            const nextIndex =
              event.key === 'Home' || event.key === 'PageUp'
                ? 0
                : event.key === 'End' || event.key === 'PageDown'
                  ? navItems.length - 1
                  : currentIndex + (event.key === 'ArrowDown' ? 1 : -1);
            focusNavigationItem(navItems, nextIndex);
            return;
          }
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            setMenuEngaged(true);
            navItems[currentIndex].click();
            return;
          }
        }
      }

      const digitMatch = /^Digit([1-9])$/.exec(event.code);
      if (event.altKey && (/^[1-9]$/.test(event.key) || Boolean(digitMatch))) {
        event.preventDefault();
        const digit = /^[1-9]$/.test(event.key) ? Number(event.key) : Number(digitMatch![1]);
        const launcher = quickLaunchersRef.current?.[digit - 1];
        if (launcher) {
          launcher.onSelect();
        } else if (QUICK_MODULES[digit - 1]) {
          onNavigate(QUICK_MODULES[digit - 1].id);
        }
      } else if (event.altKey && (event.key.toLowerCase() === 'n' || event.code === 'KeyN')) {
        event.preventDefault();
        onNavigate('invoices');
        window.requestAnimationFrame(onNewInvoice);
      } else if (event.altKey && (event.key.toLowerCase() === 't' || event.code === 'KeyT')) {
        event.preventDefault();
        onToggleTheme();
      } else if (event.shiftKey && (event.key === '?' || event.key === '؟' || event.code === 'Slash')) {
        event.preventDefault();
        setHelpOpen(true);
      }
    };

    document.addEventListener('keydown', handleKeyDown, true);
    return () => document.removeEventListener('keydown', handleKeyDown, true);
  }, [enabled, helpOpen, onEscape, onNewInvoice, onNavigate, onToggleTheme, paletteOpen, setMenuEngaged]);

  const handleNavigationKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    const current = event.currentTarget;
    const asideRoot = current.closest('aside');
    const navItems = getVisibleAsideNavItems(asideRoot);
    const currentIndex = navItems.indexOf(current);

    if (currentIndex >= 0 && ['ArrowDown', 'ArrowUp', 'Home', 'End', 'PageDown', 'PageUp'].includes(event.key)) {
      event.preventDefault();
      event.stopPropagation();
      setMenuEngaged(true);
      const nextIndex =
        event.key === 'Home' || event.key === 'PageUp'
          ? 0
          : event.key === 'End' || event.key === 'PageDown'
            ? navItems.length - 1
            : currentIndex + (event.key === 'ArrowDown' ? 1 : -1);
      focusNavigationItem(navItems, nextIndex);
      return;
    }

    if (current.matches('[data-accounting-nav]') && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      event.stopPropagation();
      setMenuEngaged(true);
      current.click();
    }
  };

  const engageMenuNavigation = (element?: HTMLElement | null) => {
    setMenuEngaged(true);
    if (element) {
      element.focus({ preventScroll: true });
      scrollItemInsideSidebarOnly(element);
    }
  };

  const openPalette = () => {
    setMenuEngaged(false);
    setHelpOpen(false);
    setQuery('');
    setPaletteOpen(true);
  };

  const selectModule = (moduleId: string) => {
    onNavigate(moduleId);
    setPaletteOpen(false);
    setQuery('');
  };

  return {
    paletteOpen,
    helpOpen,
    query,
    menuNavEngaged,
    setQuery,
    setPaletteOpen,
    filteredModules,
    paletteInputRef,
    openPalette,
    setHelpOpen,
    engageMenuNavigation,
    handleNavigationKeyDown,
    selectModule
  };
};
