import React, { useEffect, useState } from 'react';
import {
  User,
  Building2,
  Briefcase,
  Shield,
  KeyRound,
  LogOut,
  ArrowRight,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Camera
} from 'lucide-react';
import { useAccounting } from '../lib/store';
import { ROLE_DETAILS_FA } from '../lib/authEngine';
import { supabase } from '../lib/supabase';
import { EmergencyLockPinCard } from './EmergencyLockPinCard';

interface UserProfilePageProps {
  onBack: () => void;
  onSwitchAccount: () => void;
  onLogout: () => void;
}

export const UserProfilePage: React.FC<UserProfilePageProps> = ({
  onBack,
  onSwitchAccount,
  onLogout
}) => {
  const { currentUser, activeTenant, impersonationSession } = useAccounting();
  const isReadOnlyImpersonation = Boolean(impersonationSession?.isActive && impersonationSession.readOnly);

  const [fullName, setFullName] = useState(currentUser?.fullName || '');
  const [phone, setPhone] = useState(currentUser?.phone || '');
  const [jobTitle, setJobTitle] = useState(currentUser?.jobTitle || '');
  const [nationalCode, setNationalCode] = useState(currentUser?.nationalCode || '');
  const [bio, setBio] = useState(currentUser?.bio || '');
  const [avatarPreview, setAvatarPreview] = useState<string>(currentUser?.avatarUrl || '');
  const [profileSaving, setProfileSaving] = useState(false);
  const [avatarUploading, setAvatarUploading] = useState(false);
  const [profileFeedback, setProfileFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [passwordFeedback, setPasswordFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    setFullName(currentUser?.fullName || '');
    setPhone(currentUser?.phone || '');
    setJobTitle(currentUser?.jobTitle || '');
    setNationalCode(currentUser?.nationalCode || '');
    setBio(currentUser?.bio || '');
    setAvatarPreview(currentUser?.avatarUrl || '');
  }, [currentUser]);

  if (!currentUser) {
    return (
      <div className="mx-auto max-w-2xl p-6" dir="rtl">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center dark:border-[#23454c] dark:bg-[#122329]">
          <p className="text-sm font-bold text-slate-800 dark:text-white">برای مشاهده پروفایل کاربری ابتدا وارد سامانه شوید.</p>
          <button
            type="button"
            onClick={onSwitchAccount}
            className="mt-4 rounded-xl bg-[var(--habino-accent)] px-5 py-2.5 text-xs font-bold text-[var(--habino-accent-contrast)]"
          >
            ورود به حساب
          </button>
        </div>
      </div>
    );
  }

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnlyImpersonation) {
      setProfileFeedback({ type: 'error', text: 'در حالت مشاهده فقط‌خواندنی امکان ویرایش پروفایل وجود ندارد.' });
      return;
    }
    setProfileSaving(true);
    setProfileFeedback(null);
    try {
      const { data: { session }, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !session?.access_token) throw new Error('نشست ورود معتبر نیست.');
      const response = await fetch('/api/auth/my-profile', {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
          'x-habino-readonly-impersonation': 'false'
        },
        body: JSON.stringify({
          fullName,
          phone,
          jobTitle,
          nationalCode,
          bio
        })
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || data?.success !== true) {
        throw new Error(data?.error || 'ذخیره پروفایل ناموفق بود.');
      }
      setProfileFeedback({ type: 'success', text: 'مشخصات حساب کاربری با موفقیت ذخیره شد.' });
    } catch (error) {
      setProfileFeedback({
        type: 'error',
        text: error instanceof Error ? error.message : 'ذخیره پروفایل ناموفق بود.'
      });
    } finally {
      setProfileSaving(false);
    }
  };

  const handleAvatarFile = async (file: File | undefined) => {
    if (!file || isReadOnlyImpersonation) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setProfileFeedback({ type: 'error', text: 'فرمت تصویر باید JPG، PNG یا WebP باشد.' });
      return;
    }
    setAvatarUploading(true);
    setProfileFeedback(null);
    try {
      const bitmap = await createImageBitmap(file);
      const size = 256;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('پردازش تصویر در مرورگر پشتیبانی نمی‌شود.');
      const sourceSize = Math.min(bitmap.width, bitmap.height);
      const sx = (bitmap.width - sourceSize) / 2;
      const sy = (bitmap.height - sourceSize) / 2;
      context.drawImage(bitmap, sx, sy, sourceSize, sourceSize, 0, 0, size, size);
      const dataUrl = canvas.toDataURL('image/webp', 0.82);
      setAvatarPreview(dataUrl);
      const { data: { session }, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !session?.access_token) throw new Error('نشست ورود معتبر نیست.');
      const response = await fetch('/api/auth/my-avatar', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
          'x-habino-readonly-impersonation': 'false'
        },
        body: JSON.stringify({ dataUrl })
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || data?.success !== true) {
        throw new Error(data?.error || 'بارگذاری آواتار ناموفق بود.');
      }
      setAvatarPreview(data.avatarUrl || dataUrl);
      setProfileFeedback({ type: 'success', text: 'تصویر پروفایل با موفقیت ذخیره شد.' });
    } catch (error) {
      setProfileFeedback({
        type: 'error',
        text: error instanceof Error ? error.message : 'بارگذاری آواتار ناموفق بود.'
      });
    } finally {
      setAvatarUploading(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnlyImpersonation) {
      setPasswordFeedback({ type: 'error', text: 'در حالت مشاهده فقط‌خواندنی امکان تغییر رمز وجود ندارد.' });
      return;
    }
    if (newPassword.length < 8) {
      setPasswordFeedback({ type: 'error', text: 'رمز عبور جدید باید حداقل ۸ کاراکتر باشد.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordFeedback({ type: 'error', text: 'تکرار رمز عبور با رمز جدید یکسان نیست.' });
      return;
    }
    setPasswordSaving(true);
    setPasswordFeedback(null);
    try {
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) {
        throw new Error(error.message);
      }
      setNewPassword('');
      setConfirmPassword('');
      setPasswordFeedback({ type: 'success', text: 'رمز عبور حساب با موفقیت به‌روزرسانی شد.' });
    } catch (error) {
      setPasswordFeedback({
        type: 'error',
        text: `تغییر رمز عبور انجام نشد: ${error instanceof Error ? error.message : String(error)}`
      });
    } finally {
      setPasswordSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-5 p-4 sm:p-6" dir="rtl" data-user-profile-page>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-black text-slate-900 dark:text-white">پروفایل و امنیت حساب من</h2>
          <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
            مدیریت مشخصات شخصی، تغییر رمز عبور و پین قفل اضطراری میز کار؛ کاملاً مجزا از تنظیمات سازمان.
          </p>
        </div>
        <button
          type="button"
          onClick={onBack}
          className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-bold text-slate-700 transition-colors hover:bg-slate-50 dark:border-[#23454c] dark:bg-[#122329] dark:text-slate-200 dark:hover:bg-[#193038]"
        >
          <ArrowRight className="h-4 w-4" />
          بازگشت به داشبورد
        </button>
      </div>

      {/* Identity Summary */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-[#23454c] dark:bg-[#122329]">
        <div className="flex flex-wrap items-center gap-4">
          <div className="relative">
            {avatarPreview ? (
              <img
                src={avatarPreview}
                alt={currentUser.fullName}
                className="h-20 w-20 rounded-2xl object-cover ring-2 ring-slate-200 dark:ring-[#23454c]"
              />
            ) : (
              <div className="grid h-20 w-20 place-items-center rounded-2xl bg-[var(--habino-accent)] text-2xl font-black text-[var(--habino-accent-contrast)]">
                {(fullName || currentUser.fullName || 'ک').trim().charAt(0)}
              </div>
            )}
            {!isReadOnlyImpersonation && (
              <label
                className="absolute -bottom-1.5 -left-1.5 grid h-8 w-8 cursor-pointer place-items-center rounded-xl border border-slate-200 bg-white text-slate-700 shadow-xs hover:bg-slate-50 dark:border-[#23454c] dark:bg-[#193038] dark:text-white"
                title="تغییر تصویر پروفایل"
              >
                {avatarUploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Camera className="h-3.5 w-3.5" />}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={event => void handleAvatarFile(event.target.files?.[0])}
                />
              </label>
            )}
          </div>
          <div className="min-w-0 flex-1 space-y-1">
            <h3 className="truncate text-base font-black text-slate-900 dark:text-white">{currentUser.fullName}</h3>
            <p className="truncate text-xs text-slate-600 dark:text-slate-300" dir="ltr">
              {currentUser.email || currentUser.phone}
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <span className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-[11px] font-bold text-sky-800 dark:border-sky-500/30 dark:bg-sky-500/15 dark:text-sky-200">
                <Shield className="h-3 w-3" />
                {ROLE_DETAILS_FA[currentUser.role]?.title || currentUser.role}
              </span>
              {activeTenant && (
                <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700 dark:border-[#23454c] dark:bg-[#0f1f24] dark:text-slate-200">
                  <Building2 className="h-3 w-3" />
                  {activeTenant.name}
                </span>
              )}
              {activeTenant?.subscription?.planNameFa && (
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-200">
                  <Briefcase className="h-3 w-3" />
                  {activeTenant.subscription.planNameFa}
                </span>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Personal Info Form */}
      <form
        onSubmit={e => void handleSaveProfile(e)}
        className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-[#23454c] dark:bg-[#122329]"
      >
        <div className="mb-4 flex items-center gap-2">
          <User className="h-4 w-4 text-[var(--habino-accent)]" />
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">مشخصات فردی</h3>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-xs font-semibold text-slate-700 dark:text-slate-200">
            <span>نام و نام خانوادگی</span>
            <input
              value={fullName}
              onChange={e => setFullName(e.target.value)}
              disabled={isReadOnlyImpersonation}
              className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs dark:border-[#23454c] dark:bg-[#0f1f24] dark:text-white disabled:opacity-60"
            />
          </label>
          <label className="space-y-1 text-xs font-semibold text-slate-700 dark:text-slate-200">
            <span>شماره تماس</span>
            <input
              value={phone}
              onChange={e => setPhone(e.target.value)}
              disabled={isReadOnlyImpersonation}
              dir="ltr"
              className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-left text-xs dark:border-[#23454c] dark:bg-[#0f1f24] dark:text-white disabled:opacity-60"
            />
          </label>
          <label className="space-y-1 text-xs font-semibold text-slate-700 dark:text-slate-200">
            <span>عنوان شغلی</span>
            <input
              value={jobTitle}
              onChange={e => setJobTitle(e.target.value)}
              disabled={isReadOnlyImpersonation}
              className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs dark:border-[#23454c] dark:bg-[#0f1f24] dark:text-white disabled:opacity-60"
            />
          </label>
          <label className="space-y-1 text-xs font-semibold text-slate-700 dark:text-slate-200">
            <span>کد ملی / پرسنلی</span>
            <input
              value={nationalCode}
              onChange={e => setNationalCode(e.target.value)}
              disabled={isReadOnlyImpersonation}
              dir="ltr"
              className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-left text-xs dark:border-[#23454c] dark:bg-[#0f1f24] dark:text-white disabled:opacity-60"
            />
          </label>
          <label className="space-y-1 text-xs font-semibold text-slate-700 dark:text-slate-200 sm:col-span-2">
            <span>شرح کوتاه شغلی</span>
            <textarea
              value={bio}
              onChange={e => setBio(e.target.value)}
              disabled={isReadOnlyImpersonation}
              rows={3}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-[#23454c] dark:bg-[#0f1f24] dark:text-white disabled:opacity-60"
            />
          </label>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={profileSaving || isReadOnlyImpersonation}
            className="inline-flex h-11 items-center gap-2 rounded-xl bg-blue-600 px-5 text-xs font-bold text-white transition-colors hover:bg-blue-700 disabled:opacity-60"
          >
            {profileSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {profileSaving ? 'در حال ذخیره...' : 'ذخیره مشخصات من'}
          </button>
          {profileFeedback && (
            <p
              role={profileFeedback.type === 'error' ? 'alert' : 'status'}
              className={`flex items-center gap-1.5 text-xs font-semibold ${profileFeedback.type === 'error' ? 'text-rose-700 dark:text-rose-300' : 'text-emerald-700 dark:text-emerald-300'}`}
            >
              {profileFeedback.type === 'error' ? <AlertCircle className="h-4 w-4 shrink-0" /> : <CheckCircle2 className="h-4 w-4 shrink-0" />}
              {profileFeedback.text}
            </p>
          )}
        </div>
      </form>

      {/* Password Change Form */}
      <form
        onSubmit={e => void handleChangePassword(e)}
        className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-[#23454c] dark:bg-[#122329]"
      >
        <div className="mb-4 flex items-center gap-2">
          <KeyRound className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">تغییر رمز عبور حساب</h3>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-xs font-semibold text-slate-700 dark:text-slate-200">
            <span>رمز عبور جدید</span>
            <input
              type="password"
              autoComplete="new-password"
              value={newPassword}
              onChange={e => setNewPassword(e.target.value)}
              disabled={isReadOnlyImpersonation}
              placeholder="حداقل ۸ کاراکتر"
              className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs dark:border-[#23454c] dark:bg-[#0f1f24] dark:text-white disabled:opacity-60"
            />
          </label>
          <label className="space-y-1 text-xs font-semibold text-slate-700 dark:text-slate-200">
            <span>تکرار رمز عبور جدید</span>
            <input
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={e => setConfirmPassword(e.target.value)}
              disabled={isReadOnlyImpersonation}
              placeholder="تکرار دقیق رمز جدید"
              className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs dark:border-[#23454c] dark:bg-[#0f1f24] dark:text-white disabled:opacity-60"
            />
          </label>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={passwordSaving || isReadOnlyImpersonation}
            className="inline-flex h-11 items-center gap-2 rounded-xl bg-emerald-600 px-5 text-xs font-bold text-white transition-colors hover:bg-emerald-700 disabled:opacity-60"
          >
            {passwordSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {passwordSaving ? 'در حال تغییر رمز...' : 'به‌روزرسانی رمز عبور'}
          </button>
          {passwordFeedback && (
            <p
              role={passwordFeedback.type === 'error' ? 'alert' : 'status'}
              className={`flex items-center gap-1.5 text-xs font-semibold ${passwordFeedback.type === 'error' ? 'text-rose-700 dark:text-rose-300' : 'text-emerald-700 dark:text-emerald-300'}`}
            >
              {passwordFeedback.type === 'error' ? <AlertCircle className="h-4 w-4 shrink-0" /> : <CheckCircle2 className="h-4 w-4 shrink-0" />}
              {passwordFeedback.text}
            </p>
          )}
        </div>
      </form>

      {/* Emergency Desktop Lock PIN (Reusable) */}
      <EmergencyLockPinCard />

      {/* Session Actions */}
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-[#23454c] dark:bg-[#122329]">
        <button
          type="button"
          onClick={onSwitchAccount}
          className="h-10 rounded-xl border border-slate-200 bg-slate-50 px-4 text-xs font-bold text-slate-700 transition-colors hover:bg-slate-100 dark:border-[#23454c] dark:bg-[#0f1f24] dark:text-slate-200 dark:hover:bg-[#193038]"
        >
          ورود با حساب کاربری دیگر
        </button>
        <button
          type="button"
          onClick={onLogout}
          className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-4 text-xs font-bold text-rose-700 transition-colors hover:bg-rose-100 dark:border-rose-500/30 dark:bg-rose-500/15 dark:text-rose-300"
        >
          <LogOut className="h-4 w-4" />
          خروج از حساب کاربری
        </button>
      </section>
    </div>
  );
};
