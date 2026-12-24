import { useEffect } from 'react';

const FOCUSABLE_FORM_FIELDS_SELECTOR = [
  'input:not([type="hidden"]):not([type="file"]):not(:disabled):not([readonly]):not([tabindex="-1"]):not([data-enter-skip="true"])',
  'select:not(:disabled):not([tabindex="-1"]):not([data-enter-skip="true"])',
  'textarea:not(:disabled):not([tabindex="-1"]):not([data-enter-skip="true"])',
  'button[type="submit"]:not(:disabled):not([data-enter-skip="true"])',
  'button[data-enter-target="true"]:not(:disabled):not([data-enter-skip="true"])'
].join(', ');

const isElementVisible = (element: HTMLElement): boolean => {
  if (element.closest('[aria-hidden="true"], [hidden]')) return false;
  const style = window.getComputedStyle(element);
  if (style.display === 'none' || style.visibility === 'hidden') return false;
  return element.getClientRects().length > 0;
};

export const useGlobalFormEnterNavigation = (enabled: boolean = true) => {
  useEffect(() => {
    if (!enabled) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.altKey) return;
      if (event.key !== 'Enter') return;

      const target = event.target as HTMLElement | null;
      if (!target) return;

      const navContainer = target.closest<HTMLElement>('[data-enter-nav="true"]');
      if (!navContainer) return;

      if (event.ctrlKey || event.metaKey) {
        const form = target.closest('form');
        if (form && form.getAttribute('data-no-ctrl-submit') !== 'true') {
          event.preventDefault();
          form.requestSubmit();
        } else {
          const primaryBtn = navContainer.querySelector<HTMLButtonElement>(
            'button[data-enter-target="true"]:not(:disabled), button[type="submit"]:not(:disabled)'
          );
          if (primaryBtn && isElementVisible(primaryBtn)) {
            event.preventDefault();
            primaryBtn.click();
          }
        }
        return;
      }

      if (
        target.closest('[data-enter-ignore="true"]') ||
        target.getAttribute('data-enter-ignore') === 'true' ||
        target.getAttribute('aria-expanded') === 'true' ||
        target.getAttribute('role') === 'option' ||
        target.isContentEditable
      ) {
        return;
      }

      const tagName = target.tagName;
      if (tagName === 'TEXTAREA' || tagName === 'BUTTON' || tagName === 'A') {
        return;
      }

      if (target instanceof HTMLInputElement) {
        const type = target.type.toLowerCase();
        if (type === 'submit' || type === 'button' || type === 'reset' || type === 'file') {
          return;
        }
      } else if (tagName !== 'SELECT') {
        return;
      }

      const focusables = Array.from(
        navContainer.querySelectorAll<HTMLElement>(FOCUSABLE_FORM_FIELDS_SELECTOR)
      ).filter(isElementVisible);

      const currentIndex = focusables.indexOf(target);
      if (currentIndex === -1) return;

      const nextIndex = currentIndex + (event.shiftKey ? -1 : 1);
      if (nextIndex < 0 || nextIndex >= focusables.length) {
        // Prevent accidental Enter submit at the last input before review
        event.preventDefault();
        return;
      }

      event.preventDefault();
      const nextElement = focusables[nextIndex];
      nextElement.focus();
      if (typeof nextElement.scrollIntoView === 'function') {
        nextElement.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [enabled]);
};
