import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CircleHelp } from 'lucide-react';

export interface FieldHelpTooltipProps {
  content: React.ReactNode;
  ariaLabel?: string;
  className?: string;
}

export const FieldHelpTooltip: React.FC<FieldHelpTooltipProps> = ({
  content,
  ariaLabel = 'راهنمای این فیلد',
  className = ''
}) => {
  const id = useId();
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const tooltipRef = useRef<HTMLDivElement | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ left: 8, top: 8 });

  const cancelClose = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const scheduleClose = () => {
    cancelClose();
    closeTimerRef.current = window.setTimeout(() => setOpen(false), 120);
  };

  useEffect(() => {
    if (!open) return;
    const updatePosition = () => {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const width = 320;
      const viewportPadding = 8;
      const left = Math.max(
        viewportPadding,
        Math.min(rect.left + rect.width / 2 - width / 2, window.innerWidth - width - viewportPadding)
      );
      const estimatedHeight = 96;
      const top = rect.top - estimatedHeight - 8 >= viewportPadding
        ? rect.top - estimatedHeight - 8
        : Math.min(window.innerHeight - estimatedHeight - viewportPadding, rect.bottom + 8);
      setPosition({ left, top: Math.max(viewportPadding, top) });
    };
    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!triggerRef.current?.contains(target) && !tooltipRef.current?.contains(target)) {
        setOpen(false);
      }
    };
    const closeWithEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus({ preventScroll: true });
      }
    };
    document.addEventListener('pointerdown', closeOutside, true);
    document.addEventListener('keydown', closeWithEscape, true);
    return () => {
      document.removeEventListener('pointerdown', closeOutside, true);
      document.removeEventListener('keydown', closeWithEscape, true);
    };
  }, [open]);

  useEffect(() => () => {
    if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
  }, []);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label={ariaLabel}
        aria-describedby={open ? id : undefined}
        onPointerDown={event => event.stopPropagation()}
        onMouseEnter={() => {
          cancelClose();
          setOpen(true);
        }}
        onMouseLeave={scheduleClose}
        onFocus={() => {
          cancelClose();
          setOpen(true);
        }}
        onBlur={scheduleClose}
        onClick={event => {
          event.stopPropagation();
          setOpen(current => !current);
        }}
        className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[var(--habino-ink-muted)] transition-colors hover:text-[var(--habino-accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--habino-accent)] ${className}`}
      >
        <CircleHelp className="h-3.5 w-3.5" />
      </button>
      {open && createPortal(
        <div
          ref={tooltipRef}
          id={id}
          role="tooltip"
          dir="rtl"
          onMouseEnter={cancelClose}
          onMouseLeave={scheduleClose}
          className="fixed z-[100] max-w-xs rounded-xl border border-[var(--habino-border)] bg-[var(--habino-surface)] px-3 py-2 text-xs leading-6 text-[var(--habino-ink)] shadow-xl"
          style={{ left: position.left, top: position.top, width: 'min(20rem, calc(100vw - 16px))' }}
        >
          {content}
        </div>,
        document.body
      )}
    </>
  );
};
