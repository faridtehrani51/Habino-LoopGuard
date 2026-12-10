import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

const activeModals: symbol[] = [];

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
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const id = modalId.current;
    activeModals.push(id);
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || activeModals[activeModals.length - 1] !== id) return;
      event.preventDefault();
      onCloseRef.current?.();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      const index = activeModals.lastIndexOf(id);
      if (index >= 0) activeModals.splice(index, 1);
    };
  }, []);

  if (typeof document === 'undefined') return <>{children}</>;

  return createPortal(
    <div
      id={portalId}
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
