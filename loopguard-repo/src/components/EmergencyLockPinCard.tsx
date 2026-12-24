import React, { useEffect, useRef, useState } from 'react';
import { Lock, CheckCircle2, AlertCircle } from 'lucide-react';

const PIN_HASH_KEY = 'habino_emergency_pin_hash';

const hashPin = async (pin: string): Promise<string> => {
  const bytes = new TextEncoder().encode(pin);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map(value => value.toString(16).padStart(2, '0'))
    .join('');
};

export const EmergencyLockPinCard: React.FC<{ readOnly?: boolean }> = ({ readOnly = false }) => {
  const [hasPin, setHasPin] = useState<boolean>(() => Boolean(sessionStorage.getItem(PIN_HASH_KEY)));
  const [currentPin, setCurrentPin] = useState('');
  const [currentPinVerified, setCurrentPinVerified] = useState(false);
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const newPinInputRef = useRef<HTMLInputElement | null>(null);
  const autoFocusedCurrentRef = useRef(false);

  const sanitize = (value: string) => value.replace(/\D/g, '').slice(0, 8);

  useEffect(() => {
    const stored = sessionStorage.getItem(PIN_HASH_KEY);
    if (!hasPin || !stored || currentPin.length < 4) {
      setCurrentPinVerified(false);
      autoFocusedCurrentRef.current = false;
      return;
    }
    let active = true;
    void hashPin(currentPin).then(hashed => {
      if (!active) return;
      const matched = hashed === stored;
      setCurrentPinVerified(matched);
      if (matched && !autoFocusedCurrentRef.current) {
        autoFocusedCurrentRef.current = true;
        newPinInputRef.current?.focus();
      } else if (!matched) {
        autoFocusedCurrentRef.current = false;
      }
    });
    return () => {
      active = false;
    };
  }, [currentPin, hasPin]);

  const handleSave = async () => {
    setFeedback(null);
    const stored = sessionStorage.getItem(PIN_HASH_KEY);
    if (stored) {
      const currentHash = await hashPin(currentPin);
      if (currentHash !== stored) {
        setFeedback({ type: 'error', text: 'پین فعلی صحیح نیست.' });
        return;
      }
    }
    if (!/^\d{4,8}$/.test(newPin)) {
      setFeedback({ type: 'error', text: 'پین جدید باید ۴ تا ۸ رقم عددی باشد.' });
      return;
    }
    if (newPin !== confirmPin) {
      setFeedback({ type: 'error', text: 'پین جدید و تکرار آن یکسان نیستند.' });
      return;
    }
    sessionStorage.setItem(PIN_HASH_KEY, await hashPin(newPin));
    setHasPin(true);
    setCurrentPin('');
    setCurrentPinVerified(false);
    setNewPin('');
    setConfirmPin('');
    setFeedback({ type: 'success', text: 'پین قفل اضطراری برای این نشست ذخیره شد.' });
  };

  const handleRemove = async () => {
    setFeedback(null);
    const stored = sessionStorage.getItem(PIN_HASH_KEY);
    if (!stored) return;
    const currentHash = await hashPin(currentPin);
    if (currentHash !== stored) {
      setFeedback({ type: 'error', text: 'برای حذف پین، ابتدا پین فعلی را صحیح وارد کنید.' });
      return;
    }
    sessionStorage.removeItem(PIN_HASH_KEY);
    setHasPin(false);
    setCurrentPin('');
    setCurrentPinVerified(false);
    setNewPin('');
    setConfirmPin('');
    setFeedback({ type: 'success', text: 'پین حذف شد؛ هنگام قفل اضطراری ورود مجدد با رمز عبور الزامی است.' });
  };

  const handleEnterSubmit = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      void handleSave();
    }
  };

  return (
    <section
      className="rounded-2xl border border-[var(--habino-border)] bg-[var(--habino-surface)] p-4"
      dir="rtl"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="grid h-9 w-9 place-items-center rounded-xl border border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] text-[var(--habino-danger)]">
            <Lock className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-[var(--habino-ink)]">پین قفل اضطراری میز (`Alt+L`)</h3>
            <p className="text-[11px] text-[var(--habino-ink-muted)]">
              {hasPin
                ? 'پین فعال است؛ مشابه پین ویندوز بلافاصله پس از وارد کردن رقم آخر بدون نیاز به تایید باز می‌شود (پس از ۵ تلاش اشتباه، خروج خودکار).'
                : 'پین تنظیم نشده است؛ با زدن قفل اضطراری، ورود مجدد با رمز عبور حساب الزامی خواهد بود.'}
            </p>
          </div>
        </div>
        <span
          className={`text-[11px] font-bold ${
            hasPin ? 'text-[var(--habino-positive)]' : 'text-[var(--habino-ink-muted)]'
          }`}
        >
          {hasPin ? 'فعال در این نشست' : 'غیرفعال'}
        </span>
      </div>

      {readOnly ? (
        <p className="mt-4 rounded-xl border border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] px-3 py-2 text-xs text-[var(--habino-warning)]">
          در نشست مشاهده فقط‌خواندنی، تنظیم یا حذف پین مجاز نیست.
        </p>
      ) : (
        <>
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            {hasPin && (
              <div className="relative">
                <input
                  type="password"
                  inputMode="numeric"
                  value={currentPin}
                  onChange={e => setCurrentPin(sanitize(e.target.value))}
                  onKeyDown={handleEnterSubmit}
                  placeholder="پین فعلی"
                  aria-label="پین فعلی"
                  className={`h-10 w-full rounded-xl border bg-[var(--habino-surface-secondary)] px-3 text-center text-sm tracking-[0.25em] text-[var(--habino-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--habino-accent)]/25 ${
                    currentPinVerified
                      ? 'border-[var(--habino-positive)]'
                      : 'border-[var(--habino-border)]'
                  }`}
                />
                {currentPinVerified && (
                  <CheckCircle2
                    aria-label="پین فعلی تایید شد"
                    className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--habino-positive)]"
                  />
                )}
              </div>
            )}
            <input
              ref={newPinInputRef}
              type="password"
              inputMode="numeric"
              value={newPin}
              onChange={e => setNewPin(sanitize(e.target.value))}
              onKeyDown={handleEnterSubmit}
              placeholder="پین جدید (۴ تا ۸ رقم)"
              aria-label="پین جدید"
              className="h-10 rounded-xl border border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] px-3 text-center text-sm tracking-[0.25em] text-[var(--habino-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--habino-accent)]/25"
            />
            <input
              type="password"
              inputMode="numeric"
              value={confirmPin}
              onChange={e => setConfirmPin(sanitize(e.target.value))}
              onKeyDown={handleEnterSubmit}
              placeholder="تکرار پین جدید"
              aria-label="تکرار پین جدید"
              className="h-10 rounded-xl border border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] px-3 text-center text-sm tracking-[0.25em] text-[var(--habino-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--habino-accent)]/25"
            />
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleSave()}
              className="cursor-pointer rounded-lg bg-[var(--habino-accent)] px-3.5 py-2 text-xs font-bold text-[var(--habino-accent-contrast)] transition-colors hover:bg-[var(--habino-accent-hover)]"
            >
              {hasPin ? 'تغییر پین' : 'ثبت پین قفل اضطراری'}
            </button>
            {hasPin && (
              <button
                type="button"
                onClick={() => void handleRemove()}
                className="cursor-pointer rounded-lg border border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] px-3.5 py-2 text-xs font-bold text-[var(--habino-danger)] transition-colors hover:bg-[var(--habino-surface-hover)]"
              >
                حذف پین
              </button>
            )}
          </div>

          {feedback && (
            <p
              role={feedback.type === 'error' ? 'alert' : 'status'}
              className={`mt-3 flex items-center gap-1.5 text-xs font-semibold ${
                feedback.type === 'error'
                  ? 'text-[var(--habino-danger)]'
                  : 'text-[var(--habino-positive)]'
              }`}
            >
              {feedback.type === 'error' ? (
                <AlertCircle className="h-4 w-4 shrink-0" />
              ) : (
                <CheckCircle2 className="h-4 w-4 shrink-0" />
              )}
              {feedback.text}
            </p>
          )}
        </>
      )}
    </section>
  );
};
