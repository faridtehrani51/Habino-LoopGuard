import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

const activeModals: symbol[] = [];
let activeScrollLocks = 0;
let previousHtmlOverflow = '';
let previousBodyOverflow = '';
let previousHtmlOverscrollBehaviorY = '';
let previousBodyOverscrollBehaviorY = '';

const lockDocumentScroll = () => {
  if (typeof document === 'undefined') return;
  if (activeScrollLocks === 0) {
    previousHtmlOverflow = document.documentElement.style.overflow;
    previousBodyOverflow = document.body.style.overflow;
    previousHtmlOverscrollBehaviorY = document.documentElement.style.overscrollBehaviorY;
    previousBodyOverscrollBehaviorY = document.body.style.overscrollBehaviorY;
  }
  activeScrollLocks += 1;
  document.documentElement.style.overflow = 'hidden';
  document.body.style.overflow = 'hidden';
  document.documentElement.style.overscrollBehaviorY = 'none';
  document.body.style.overscrollBehaviorY = 'none';
  document.documentElement.dataset.modalScrollLocked = 'true';
  document.body.classList.add('habino-modal-open');
};

const unlockDocumentScroll = () => {
  if (typeof document === 'undefined') return;
  activeScrollLocks = Math.max(0, activeScrollLocks - 1);
  if (activeScrollLocks === 0) {
    document.documentElement.style.overflow = previousHtmlOverflow;
    document.body.style.overflow = previousBodyOverflow;
    document.documentElement.style.overscrollBehaviorY = previousHtmlOverscrollBehaviorY;
    document.body.style.overscrollBehaviorY = previousBodyOverscrollBehaviorY;
    delete document.documentElement.dataset.modalScrollLocked;
    document.body.classList.remove('habino-modal-open');
  }
};

export const useModalScrollLock = (active = true) => {
  useEffect(() => {
    if (!active) return;
    lockDocumentScroll();
    return () => {
      unlockDocumentScroll();
    };
  }, [active]);
};

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not(:disabled)',
  'input:not([type="hidden"]):not(:disabled)',
  'select:not(:disabled)',
  'textarea:not(:disabled)',
  '[tabindex]:not([tabindex="-1"])'
].join(', ');

const getFocusableElements = (container: HTMLElement): HTMLElement[] =>
  Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(element => {
    const style = window.getComputedStyle(element);
    return style.display !== 'none' && style.visibility !== 'hidden' && element.getClientRects().length > 0;
  });

interface ModalPortalProps {
  children: React.ReactNode;
  onClose?: () => void;
  className?: string;
  portalId?: string;
  closeOnBackdrop?: boolean;
}

export const ModalPortal: React.FC<ModalPortalProps> = ({
  children,
  onClose,
  className = 'fixed inset-0 z-[90] flex items-center justify-center overflow-y-auto bg-slate-950/60 p-4 sm:p-6 backdrop-blur-xs',
  portalId,
  closeOnBackdrop = false
}) => {
  const modalId = useRef(Symbol('modal-portal'));
  const portalRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useModalScrollLock(true);

  useEffect(() => {
    const id = modalId.current;
    const previouslyFocused = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    activeModals.push(id);
    const focusInitialElement = () => {
      const portal = portalRef.current;
      if (!portal) return;
      const focusableElements = getFocusableElements(portal);
      const initialElement = focusableElements.find(element => element.hasAttribute('autofocus'))
        || focusableElements[0];
      if (initialElement) {
        initialElement.focus({ preventScroll: true });
        return;
      }
      portal.tabIndex = -1;
      portal.focus({ preventScroll: true });
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (activeModals[activeModals.length - 1] !== id) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseRef.current?.();
        return;
      }
      if (event.key !== 'Tab') return;

      const portal = portalRef.current;
      if (!portal) return;
      const focusableElements = getFocusableElements(portal);
      if (focusableElements.length === 0) {
        event.preventDefault();
        portal.focus({ preventScroll: true });
        return;
      }

      const firstElement = focusableElements[0];
      const lastElement = focusableElements[focusableElements.length - 1];
      const activeElement = document.activeElement;
      if (event.shiftKey && (activeElement === firstElement || !portal.contains(activeElement))) {
        event.preventDefault();
        lastElement.focus({ preventScroll: true });
      } else if (!event.shiftKey && (activeElement === lastElement || !portal.contains(activeElement))) {
        event.preventDefault();
        firstElement.focus({ preventScroll: true });
      }
    };
    focusInitialElement();
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      const index = activeModals.lastIndexOf(id);
      if (index >= 0) activeModals.splice(index, 1);
      if (previouslyFocused?.isConnected) previouslyFocused.focus({ preventScroll: true });
    };
  }, []);

  if (typeof document === 'undefined') return <>{children}</>;

  return createPortal(
    <div
      ref={portalRef}
      id={portalId}
      data-modal-portal="true"
      className={className}
      onMouseDown={event => {
        if (closeOnBackdrop && event.target === event.currentTarget) onCloseRef.current?.();
      }}
    >
      {children}
    </div>,
    document.body
  );
};
