import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, HelpCircle, Info, X } from 'lucide-react';
import { useModalScrollLock } from './ModalPortal';

export interface ConfirmDialogProps {
  isOpen: boolean;
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  tone?: 'danger' | 'warning' | 'info';
  isLoading?: boolean;
  inputLabel?: string;
  inputPlaceholder?: string;
  inputRequired?: boolean;
  initialInputValue?: string;
  onConfirm: (inputValue?: string) => void | Promise<void>;
  onCancel: () => void;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  isOpen,
  title,
  message,
  confirmText = 'تایید',
  cancelText = 'انصراف',
  tone = 'warning',
  isLoading = false,
  inputLabel,
  inputPlaceholder,
  inputRequired = false,
  initialInputValue = '',
  onConfirm,
  onCancel
}) => {
  const [inputValue, setInputValue] = useState(initialInputValue);
  const [inputError, setInputError] = useState('');

  useModalScrollLock(isOpen);

  useEffect(() => {
    if (isOpen) {
      setInputValue(initialInputValue);
      setInputError('');
    }
  }, [isOpen, initialInputValue]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isLoading) {
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isLoading, onCancel]);

  if (!isOpen || typeof document === 'undefined') return null;

  const toneStyles =
    tone === 'danger'
      ? {
          iconWrap: 'bg-rose-50 text-rose-600 border-rose-200',
          confirmBtn: 'bg-rose-600 hover:bg-rose-700 text-white shadow-rose-500/20',
          Icon: AlertTriangle
        }
      : tone === 'info'
        ? {
            iconWrap: 'bg-indigo-50 text-indigo-600 border-indigo-200',
            confirmBtn: 'bg-indigo-600 hover:bg-indigo-700 text-white shadow-indigo-500/20',
            Icon: Info
          }
        : {
            iconWrap: 'bg-amber-50 text-amber-600 border-amber-200',
            confirmBtn: 'bg-amber-600 hover:bg-amber-700 text-white shadow-amber-500/20',
            Icon: HelpCircle
          };

  const ToneIcon = toneStyles.Icon;

  const handleConfirmClick = () => {
    if (inputLabel && inputRequired && !inputValue.trim()) {
      setInputError('تکمیل این بخش برای ادامه الزامی است.');
      return;
    }
    setInputError('');
    void onConfirm(inputLabel ? inputValue.trim() : undefined);
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[95] flex items-center justify-center p-4 bg-slate-900/65 backdrop-blur-xs animate-in fade-in duration-150"
      role="dialog"
      aria-modal="true"
      aria-labelledby="habino-confirm-dialog-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isLoading) {
          onCancel();
        }
      }}
    >
      <div
        className="bg-white rounded-2xl max-w-md w-full p-5 sm:p-6 shadow-2xl border border-slate-200 space-y-4"
        dir="rtl"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className={`w-11 h-11 rounded-2xl border flex items-center justify-center shrink-0 ${toneStyles.iconWrap}`}>
              <ToneIcon className="w-5 h-5" />
            </div>
            <div>
              <h3 id="habino-confirm-dialog-title" className="text-base font-bold text-slate-900 leading-snug">
                {title}
              </h3>
              <p className="text-xs text-slate-600 mt-1.5 leading-relaxed whitespace-pre-line">
                {message}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isLoading}
            onClick={onCancel}
            aria-label="بستن پنجره تایید"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {inputLabel && (
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-700">
              {inputLabel}
              {inputRequired ? ' *' : ''}
            </label>
            <textarea
              rows={3}
              value={inputValue}
              onChange={(e) => {
                setInputValue(e.target.value);
                if (inputError) setInputError('');
              }}
              placeholder={inputPlaceholder}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-800 focus:outline-hidden focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
            />
            {inputError && <p className="text-[11px] font-medium text-rose-600">{inputError}</p>}
          </div>
        )}

        <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
          <button
            type="button"
            disabled={isLoading}
            onClick={onCancel}
            className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
          >
            {cancelText}
          </button>
          <button
            type="button"
            disabled={isLoading}
            onClick={handleConfirmClick}
            className={`px-4 py-2 rounded-xl text-xs font-bold shadow-sm transition-colors cursor-pointer disabled:opacity-50 ${toneStyles.confirmBtn}`}
          >
            {isLoading ? 'در حال انجام...' : confirmText}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
