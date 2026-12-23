import React, { useState } from 'react';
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
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const sanitize = (value: string) => value.replace(/\D/g, '').slice(0, 8);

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
    setNewPin('');
    setConfirmPin('');
    setFeedback({ type: 'success', text: 'پین حذف شد؛ هنگام قفل اضطراری ورود مجدد با رمز عبور الزامی است.' });
  };

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-[#23454c] dark:bg-[#122329]" dir="rtl">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="grid h-9 w-9 place-items-center rounded-xl bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300">
            <Lock className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">پین قفل اضطراری میز (`Alt+L`)</h3>
            <p className="text-[11px] text-slate-600 dark:text-slate-300">
              {hasPin
                ? 'پین فعال است؛ پس از ۵ تلاش اشتباه، نشست خودکار خارج می‌شود.'
                : 'پین تنظیم نشده است؛ با زدن قفل اضطراری، ورود مجدد با رمز عبور حساب الزامی خواهد بود.'}
            </p>
          </div>
        </div>
        <span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${hasPin ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300' : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'}`}>
          {hasPin ? 'فعال در این نشست' : 'غیرفعال'}
        </span>
      </div>

      {readOnly ? (
        <p className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
          در نشست مشاهده فقط‌خواندنی، تنظیم یا حذف پین مجاز نیست.
        </p>
      ) : (
      <>
      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        {hasPin && (
          <input
            type="password"
            inputMode="numeric"
            value={currentPin}
            onChange={e => setCurrentPin(sanitize(e.target.value))}
            placeholder="پین فعلی"
            aria-label="پین فعلی"
            className="h-11 rounded-xl border border-slate-200 bg-slate-50 px-3 text-center text-sm tracking-[0.25em] dark:border-[#23454c] dark:bg-[#0f1f24] dark:text-white"
          />
        )}
        <input
          type="password"
          inputMode="numeric"
          value={newPin}
          onChange={e => setNewPin(sanitize(e.target.value))}
          placeholder="پین جدید (۴ تا ۸ رقم)"
          aria-label="پین جدید"
          className="h-11 rounded-xl border border-slate-200 bg-slate-50 px-3 text-center text-sm tracking-[0.25em] dark:border-[#23454c] dark:bg-[#0f1f24] dark:text-white"
        />
        <input
          type="password"
          inputMode="numeric"
          value={confirmPin}
          onChange={e => setConfirmPin(sanitize(e.target.value))}
          placeholder="تکرار پین جدید"
          aria-label="تکرار پین جدید"
          className="h-11 rounded-xl border border-slate-200 bg-slate-50 px-3 text-center text-sm tracking-[0.25em] dark:border-[#23454c] dark:bg-[#0f1f24] dark:text-white"
        />
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => void handleSave()}
          className="h-10 rounded-xl bg-emerald-600 px-4 text-xs font-bold text-white transition-colors hover:bg-emerald-700"
        >
          {hasPin ? 'تغییر پین' : 'ثبت پین قفل اضطراری'}
        </button>
        {hasPin && (
          <button
            type="button"
            onClick={() => void handleRemove()}
            className="h-10 rounded-xl border border-rose-200 bg-rose-50 px-4 text-xs font-bold text-rose-700 transition-colors hover:bg-rose-100 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300"
          >
            حذف پین
          </button>
        )}
      </div>

      {feedback && (
        <p
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`mt-3 flex items-center gap-1.5 text-xs font-semibold ${feedback.type === 'error' ? 'text-rose-700 dark:text-rose-300' : 'text-emerald-700 dark:text-emerald-300'}`}
        >
          {feedback.type === 'error' ? <AlertCircle className="h-4 w-4 shrink-0" /> : <CheckCircle2 className="h-4 w-4 shrink-0" />}
          {feedback.text}
        </p>
      )}
      </>
      )}
    </section>
  );
};
