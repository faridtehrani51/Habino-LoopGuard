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
  Camera,
  SlidersHorizontal,
  Settings2,
  ShieldCheck,
  Bell,
  MessageSquare,
  Package,
  Monitor
} from 'lucide-react';
import { useAccounting } from '../lib/store';
import { ROLE_DETAILS_FA } from '../lib/authEngine';
import { supabase } from '../lib/supabase';
import { EmergencyLockPinCard } from './EmergencyLockPinCard';
import { ConfirmDialog } from './common/ConfirmDialog';
import { recordSystemAuditEvent } from '../lib/systemAuditService';
import {
  DEFAULT_USER_PERSONAL_SETTINGS,
  getPersonalThemeKey,
  loadUserPersonalSettings,
  saveUserPersonalSettings,
  UserPersonalSettings
} from '../lib/userPersonalSettings';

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
  const [currentPassword, setCurrentPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [passwordFeedback, setPasswordFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [activeSection, setActiveSection] = useState<'profile' | 'security' | 'preferences' | 'sessions'>('profile');
  const [mfaFactorId, setMfaFactorId] = useState<string | null>(null);
  const [mfaEnrollment, setMfaEnrollment] = useState<{ id: string; qrCode: string; secret: string } | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [mfaLoading, setMfaLoading] = useState(false);
  const [mfaAvailable, setMfaAvailable] = useState<boolean | null>(null);
  const [mfaFeedback, setMfaFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [settings, setSettings] = useState<UserPersonalSettings>(DEFAULT_USER_PERSONAL_SETTINGS);
  const [settingsLoading, setSettingsLoading] = useState(true);
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [themePreference, setThemePreference] = useState<'system' | 'light' | 'dark'>('system');
  const [settingsFeedback, setSettingsFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [confirmSignOutOthers, setConfirmSignOutOthers] = useState(false);
  const [sessionFeedback, setSessionFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [signingOutOthers, setSigningOutOthers] = useState(false);

  useEffect(() => {
    setFullName(currentUser?.fullName || '');
    setPhone(currentUser?.phone || '');
    setJobTitle(currentUser?.jobTitle || '');
    setNationalCode(currentUser?.nationalCode || '');
    setBio(currentUser?.bio || '');
    setAvatarPreview(currentUser?.avatarUrl || '');
  }, [currentUser]);

  useEffect(() => {
    if (!currentUser) return;
    let active = true;
    setSettingsLoading(true);
    loadUserPersonalSettings()
      .then(saved => {
        if (active) setSettings(saved);
      })
      .catch(error => {
        if (active) {
          setSettingsFeedback({
            type: 'error',
            text: error instanceof Error ? error.message : 'دریافت ترجیحات شخصی ناموفق بود.'
          });
        }
      })
      .finally(() => {
        if (active) setSettingsLoading(false);
      });
    const storedTheme = localStorage.getItem(getPersonalThemeKey(currentUser.id));
    if (storedTheme === 'light' || storedTheme === 'dark') setThemePreference(storedTheme);
    else setThemePreference('system');
    return () => {
      active = false;
    };
  }, [currentUser?.id]);

  useEffect(() => {
    if (!currentUser) {
      setMfaAvailable(false);
      return;
    }
    let active = true;
    Promise.resolve()
      .then(() => supabase.auth.mfa.listFactors())
      .then(({ data, error }) => {
        if (!active) return;
        if (error) {
          setMfaAvailable(false);
          setMfaFeedback({ type: 'error', text: 'وضعیت احراز هویت دومرحله‌ای از سرویس احراز هویت قابل دریافت نیست.' });
          return;
        }
        setMfaAvailable(true);
        setMfaFactorId(data.totp.find(factor => factor.status === 'verified')?.id || null);
      })
      .catch(() => {
        if (active) {
          setMfaAvailable(false);
          setMfaFeedback({ type: 'error', text: 'سرویس احراز هویت دومرحله‌ای در دسترس نیست.' });
        }
      });
    return () => {
      active = false;
    };
  }, [currentUser?.id, isReadOnlyImpersonation]);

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
    if (!currentPassword) {
      setPasswordFeedback({ type: 'error', text: 'برای تغییر رمز، ابتدا رمز فعلی را وارد کنید.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordFeedback({ type: 'error', text: 'تکرار رمز عبور با رمز جدید یکسان نیست.' });
      return;
    }
    setPasswordSaving(true);
    setPasswordFeedback(null);
    try {
      const { data: { session }, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !session?.user) throw new Error('نشست احراز هویت فعال نیست.');
      const credentials = session.user.email
        ? { email: session.user.email, password: currentPassword }
        : session.user.phone
          ? { phone: session.user.phone, password: currentPassword }
          : null;
      if (!credentials) throw new Error('برای تایید رمز فعلی، ایمیل یا شماره تلفن ثبت‌شده لازم است.');
      const { error: verifyError } = await supabase.auth.signInWithPassword(credentials);
      if (verifyError) throw new Error('رمز فعلی صحیح نیست.');
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) {
        throw new Error(error.message);
      }
      void recordSystemAuditEvent({
        action: 'PASSWORD_CHANGED',
        tenantId: currentUser.tenantId || activeTenant?.id || null,
        resourceType: 'auth_account',
        resourceId: currentUser.id,
        outcome: 'succeeded'
      });
      setCurrentPassword('');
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

  const handleSavePreferences = async () => {
    if (isReadOnlyImpersonation) return;
    setSettingsSaving(true);
    setSettingsFeedback(null);
    try {
      const saved = await saveUserPersonalSettings(settings);
      setSettings(saved);
      localStorage.setItem(getPersonalThemeKey(currentUser.id), themePreference);
      window.dispatchEvent(new Event('habino-theme-change'));
      setSettingsFeedback({ type: 'success', text: 'ترجیحات شخصی شما ذخیره شد.' });
    } catch (error) {
      setSettingsFeedback({
        type: 'error',
        text: error instanceof Error ? error.message : 'ذخیره ترجیحات شخصی ناموفق بود.'
      });
    } finally {
      setSettingsSaving(false);
    }
  };

  const handleStartMfaEnrollment = async () => {
    if (isReadOnlyImpersonation) return;
    setMfaLoading(true);
    setMfaFeedback(null);
    try {
      const { data, error } = await supabase.auth.mfa.enroll({
        factorType: 'totp',
        friendlyName: 'Hubino account'
      });
      if (error || !data.totp) throw new Error(error?.message || 'سرویس TOTP داده‌ای برنگرداند.');
      setMfaEnrollment({
        id: data.id,
        qrCode: data.totp.qr_code,
        secret: data.totp.secret
      });
      setMfaCode('');
      setMfaAvailable(true);
    } catch (error) {
      setMfaFeedback({
        type: 'error',
        text: error instanceof Error ? error.message : 'آغاز ثبت احراز هویت دومرحله‌ای ناموفق بود.'
      });
    } finally {
      setMfaLoading(false);
    }
  };

  const handleVerifyMfaEnrollment = async () => {
    if (isReadOnlyImpersonation) return;
    if (!mfaEnrollment || !/^\d{6}$/.test(mfaCode)) {
      setMfaFeedback({ type: 'error', text: 'کد شش‌رقمی برنامه احراز هویت را وارد کنید.' });
      return;
    }
    setMfaLoading(true);
    setMfaFeedback(null);
    try {
      const { data: challenge, error: challengeError } = await supabase.auth.mfa.challenge({
        factorId: mfaEnrollment.id
      });
      if (challengeError) throw new Error(challengeError.message);
      const { error: verifyError } = await supabase.auth.mfa.verify({
        factorId: mfaEnrollment.id,
        challengeId: challenge.id,
        code: mfaCode
      });
      if (verifyError) throw new Error('کد تایید معتبر نیست.');
      setMfaFactorId(mfaEnrollment.id);
      setMfaEnrollment(null);
      setMfaCode('');
      setMfaFeedback({ type: 'success', text: 'احراز هویت دومرحله‌ای TOTP فعال شد.' });
    } catch (error) {
      setMfaFeedback({
        type: 'error',
        text: error instanceof Error ? error.message : 'تایید کد دومرحله‌ای ناموفق بود.'
      });
    } finally {
      setMfaLoading(false);
    }
  };

  const handleDisableMfa = async () => {
    if (isReadOnlyImpersonation) return;
    if (!mfaFactorId || !/^\d{6}$/.test(mfaCode)) {
      setMfaFeedback({ type: 'error', text: 'برای غیرفعال‌سازی، کد فعلی برنامه احراز هویت را وارد کنید.' });
      return;
    }
    setMfaLoading(true);
    setMfaFeedback(null);
    try {
      const { data: challenge, error: challengeError } = await supabase.auth.mfa.challenge({
        factorId: mfaFactorId
      });
      if (challengeError) throw new Error(challengeError.message);
      const { error: verifyError } = await supabase.auth.mfa.verify({
        factorId: mfaFactorId,
        challengeId: challenge.id,
        code: mfaCode
      });
      if (verifyError) throw new Error('کد فعلی معتبر نیست.');
      const { error: unenrollError } = await supabase.auth.mfa.unenroll({ factorId: mfaFactorId });
      if (unenrollError) throw new Error(unenrollError.message);
      setMfaFactorId(null);
      setMfaCode('');
      setMfaFeedback({ type: 'success', text: 'احراز هویت دومرحله‌ای غیرفعال شد.' });
    } catch (error) {
      setMfaFeedback({
        type: 'error',
        text: error instanceof Error ? error.message : 'غیرفعال‌سازی احراز هویت دومرحله‌ای ناموفق بود.'
      });
    } finally {
      setMfaLoading(false);
    }
  };

  const handleSignOutOtherSessions = async () => {
    if (isReadOnlyImpersonation) return;
    setSigningOutOthers(true);
    setSessionFeedback(null);
    try {
      const { error } = await supabase.auth.signOut({ scope: 'others' });
      if (error) throw new Error(error.message);
      setSessionFeedback({ type: 'success', text: 'نشست‌های دیگر از حساب خارج شدند؛ نشست فعلی فعال باقی ماند.' });
      setConfirmSignOutOthers(false);
    } catch (error) {
      setSessionFeedback({
        type: 'error',
        text: error instanceof Error ? error.message : 'خروج از نشست‌های دیگر ناموفق بود.'
      });
    } finally {
      setSigningOutOthers(false);
    }
  };

  const passwordStrength = newPassword.length === 0 ? 0
    : Math.min(100,
      (newPassword.length >= 8 ? 25 : 0) +
      (newPassword.length >= 12 ? 15 : 0) +
      (/[A-Z]/.test(newPassword) ? 20 : 0) +
      (/[0-9]/.test(newPassword) ? 20 : 0) +
      (/[^A-Za-z0-9]/.test(newPassword) ? 20 : 0));
  const passwordStrengthLabel = passwordStrength <= 25 ? 'ضعیف'
    : passwordStrength <= 50 ? 'متوسط'
      : passwordStrength <= 75 ? 'خوب' : 'قوی';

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

      <nav className="grid grid-cols-2 gap-2 sm:grid-cols-4" aria-label="تنظیمات حساب من">
        {([
          ['profile', 'پروفایل', User],
          ['security', 'امنیت', ShieldCheck],
          ['preferences', 'ترجیحات', SlidersHorizontal],
          ['sessions', 'نشست‌ها', Monitor]
        ] as const).map(([section, label, Icon]) => (
          <button
            key={section}
            type="button"
            aria-current={activeSection === section ? 'page' : undefined}
            onClick={() => setActiveSection(section)}
            className={`inline-flex h-11 items-center justify-center gap-2 rounded-xl border px-3 text-xs font-bold transition-colors ${
              activeSection === section
                ? 'border-[var(--habino-accent)] bg-[var(--habino-accent)] text-[var(--habino-accent-contrast)]'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-[#23454c] dark:bg-[#122329] dark:text-slate-200 dark:hover:bg-[#193038]'
            }`}
          >
            <Icon className="h-4 w-4" />
            {label}
          </button>
        ))}
      </nav>

      {activeSection === 'profile' && (
      <div className="space-y-5">
      {isReadOnlyImpersonation && (
        <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
          این نشست پشتیبانی فقط‌خواندنی است؛ تغییر مشخصات، تنظیمات امنیتی و ترجیحات غیرفعال هستند.
        </p>
      )}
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
      </div>
      )}

      {activeSection === 'security' && (
      <div className="space-y-5">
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
            <span>رمز عبور فعلی (برای تایید هویت)</span>
            <input
              type="password"
              autoComplete="current-password"
              value={currentPassword}
              onChange={e => setCurrentPassword(e.target.value)}
              disabled={isReadOnlyImpersonation}
              required
              className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs dark:border-[#23454c] dark:bg-[#0f1f24] dark:text-white disabled:opacity-60"
            />
          </label>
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
        {newPassword && (
          <div className="mt-3" aria-label={`قدرت رمز: ${passwordStrengthLabel}`}>
            <div className="flex justify-between text-[11px] text-slate-600 dark:text-slate-300">
              <span>قدرت رمز عبور</span><span>{passwordStrengthLabel}</span>
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
              <div
                className={`h-full transition-all ${passwordStrength <= 25 ? 'bg-rose-500' : passwordStrength <= 50 ? 'bg-amber-500' : passwordStrength <= 75 ? 'bg-sky-500' : 'bg-emerald-500'}`}
                style={{ width: `${passwordStrength}%` }}
              />
            </div>
          </div>
        )}
      </form>

      <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 dark:border-[#23454c] dark:bg-[#122329]">
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">احراز هویت دومرحله‌ای با TOTP</h3>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
            اتصال واقعی به احراز هویت Supabase؛ وضعیت محلی یا کلید نمایشی استفاده نمی‌شود.
          </p>
        </div>
        {mfaAvailable === false ? (
          <p role="status" className="rounded-xl bg-amber-50 p-3 text-xs text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
            وضعیت MFA قابل تایید نیست یا سرویس آن در دسترس نیست؛ این صفحه فعال‌بودن آن را فرض نمی‌کند.
          </p>
        ) : mfaFactorId ? (
          <div className="space-y-3">
            <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">برنامه احراز هویت متصل و تایید شده است.</p>
            <label className="block space-y-1 text-xs font-semibold text-slate-700 dark:text-slate-200">
              <span>کد فعلی برای غیرفعال‌سازی</span>
              <input
                value={mfaCode}
                onChange={event => setMfaCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
                inputMode="numeric"
                autoComplete="one-time-code"
                disabled={isReadOnlyImpersonation || mfaLoading}
                className="h-11 w-full max-w-xs rounded-xl border border-slate-200 bg-slate-50 px-3 text-center tracking-[0.3em] dark:border-[#23454c] dark:bg-[#0f1f24] dark:text-white"
                aria-label="کد فعلی احراز هویت"
              />
            </label>
            <button type="button" onClick={() => void handleDisableMfa()} disabled={isReadOnlyImpersonation || mfaLoading}
              className="h-10 rounded-xl border border-rose-200 bg-rose-50 px-4 text-xs font-bold text-rose-700 disabled:opacity-50 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">
              غیرفعال‌سازی با تایید کد
            </button>
          </div>
        ) : mfaEnrollment ? (
          <div className="space-y-3">
            <p className="text-xs text-slate-700 dark:text-slate-200">کد QR را با برنامه احراز هویت اسکن کنید و کد شش‌رقمی آن را وارد کنید.</p>
            <img src={mfaEnrollment.qrCode} alt="کد QR برای احراز هویت TOTP" className="h-44 w-44 rounded-xl border border-slate-200 bg-white p-2" />
            <p className="break-all font-mono text-xs text-slate-600 dark:text-slate-300" dir="ltr">کلید دستی: {mfaEnrollment.secret}</p>
            <div className="flex flex-wrap gap-2">
              <input value={mfaCode} onChange={event => setMfaCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
                inputMode="numeric" autoComplete="one-time-code" aria-label="کد شش‌رقمی برنامه احراز هویت"
                disabled={isReadOnlyImpersonation || mfaLoading}
                className="h-11 w-full max-w-xs rounded-xl border border-slate-200 bg-slate-50 px-3 text-center tracking-[0.3em] dark:border-[#23454c] dark:bg-[#0f1f24] dark:text-white" />
              <button type="button" onClick={() => void handleVerifyMfaEnrollment()} disabled={isReadOnlyImpersonation || mfaLoading}
                className="h-11 rounded-xl bg-emerald-600 px-4 text-xs font-bold text-white disabled:opacity-50">
                تایید و فعال‌سازی
              </button>
            </div>
          </div>
        ) : (
          <button type="button" onClick={() => void handleStartMfaEnrollment()} disabled={isReadOnlyImpersonation || mfaLoading || mfaAvailable === null}
            className="h-10 rounded-xl bg-[var(--habino-accent)] px-4 text-xs font-bold text-[var(--habino-accent-contrast)] disabled:opacity-50">
            {mfaLoading ? 'در حال اتصال...' : 'اتصال برنامه احراز هویت'}
          </button>
        )}
        {mfaFeedback && (
          <p role={mfaFeedback.type === 'error' ? 'alert' : 'status'}
            className={`text-xs ${mfaFeedback.type === 'error' ? 'text-rose-700 dark:text-rose-300' : 'text-emerald-700 dark:text-emerald-300'}`}>
            {mfaFeedback.text}
          </p>
        )}
      </section>

      <EmergencyLockPinCard readOnly={isReadOnlyImpersonation} />
      </div>
      )}

      {activeSection === 'preferences' && (
      <section className="space-y-5 rounded-2xl border border-slate-200 bg-white p-5 dark:border-[#23454c] dark:bg-[#122329]">
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">نمایش و اعلان‌های شخصی</h3>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">این انتخاب‌ها به حساب کاربری شما تعلق دارند، نه تنظیمات کل سازمان.</p>
        </div>
        {settingsLoading ? (
          <p role="status" className="text-xs text-slate-600 dark:text-slate-300">در حال بارگذاری ترجیحات...</p>
        ) : (
          <>
            <label className="block space-y-1 text-xs font-semibold text-slate-700 dark:text-slate-200">
              <span>تم نمایش</span>
              <select value={themePreference} disabled={isReadOnlyImpersonation}
                onChange={event => setThemePreference(event.target.value as 'system' | 'light' | 'dark')}
                className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs dark:border-[#23454c] dark:bg-[#0f1f24] dark:text-white">
                <option value="system">مطابق تنظیم دستگاه</option>
                <option value="light">روشن</option>
                <option value="dark">تیره</option>
              </select>
            </label>
            <label className="flex items-center justify-between gap-4 rounded-xl border border-slate-200 p-3 text-xs font-semibold text-slate-700 dark:border-[#23454c] dark:text-slate-200">
              <span>تراکم جدول‌ها</span>
              <select value={settings.tableDensity} disabled={isReadOnlyImpersonation}
                onChange={event => setSettings(current => ({ ...current, tableDensity: event.target.value as UserPersonalSettings['tableDensity'] }))}
                className="h-10 rounded-lg border border-slate-200 bg-slate-50 px-3 dark:border-[#23454c] dark:bg-[#0f1f24] dark:text-white">
                <option value="comfortable">راحت</option>
                <option value="compact">فشرده</option>
              </select>
            </label>
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
              <input type="checkbox" checked={settings.shortcutHints} disabled={isReadOnlyImpersonation}
                onChange={event => setSettings(current => ({ ...current, shortcutHints: event.target.checked }))}
                className="h-4 w-4 accent-[var(--habino-accent)]" />
              نمایش راهنماهای میانبر صفحه‌کلید
            </label>
            <div className="space-y-2 border-t border-slate-200 pt-4 dark:border-[#23454c]">
              <h4 className="text-xs font-bold text-slate-900 dark:text-white">اعلان‌ها</h4>
              {([
                ['crmMessages', 'پیام‌ها و ارجاع‌های CRM', MessageSquare],
                ['roleDeadlines', 'یادآور چک‌ها و اقساط', Bell],
                ['inventoryAlerts', 'هشدارهای موجودی انبار', Package]
              ] as const).map(([key, label, Icon]) => (
                <label key={key} className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200">
                  <input type="checkbox" checked={settings.notifications[key]} disabled={isReadOnlyImpersonation}
                    onChange={event => setSettings(current => ({
                      ...current,
                      notifications: { ...current.notifications, [key]: event.target.checked }
                    }))}
                    className="h-4 w-4 accent-[var(--habino-accent)]" />
                  <Icon className="h-4 w-4 text-slate-500" />
                  {label}
                </label>
              ))}
            </div>
            <button type="button" onClick={() => void handleSavePreferences()} disabled={settingsSaving || isReadOnlyImpersonation}
              className="h-11 rounded-xl bg-[var(--habino-accent)] px-5 text-xs font-bold text-[var(--habino-accent-contrast)] disabled:opacity-50">
              {settingsSaving ? 'در حال ذخیره...' : 'ذخیره ترجیحات'}
            </button>
          </>
        )}
        {settingsFeedback && (
          <p role={settingsFeedback.type === 'error' ? 'alert' : 'status'}
            className={`text-xs ${settingsFeedback.type === 'error' ? 'text-rose-700 dark:text-rose-300' : 'text-emerald-700 dark:text-emerald-300'}`}>
            {settingsFeedback.text}
          </p>
        )}
      </section>
      )}

      {activeSection === 'sessions' && (
      <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 dark:border-[#23454c] dark:bg-[#122329]">
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">نشست‌های ورود</h3>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
            سابقه دستگاه‌ها در این سامانه برای حساب شما در دسترس نیست. می‌توانید نشست‌های دیگر را از حساب خارج کنید.
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 p-3 text-xs text-slate-700 dark:border-[#23454c] dark:text-slate-200">
          نشست فعلی: <span className="font-semibold">فعال</span> · {currentUser.email || currentUser.phone}
        </div>
        <button type="button" onClick={() => setConfirmSignOutOthers(true)} disabled={isReadOnlyImpersonation}
          className="h-10 rounded-xl border border-rose-200 bg-rose-50 px-4 text-xs font-bold text-rose-700 disabled:opacity-50 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">
          خروج از نشست‌های دیگر
        </button>
        {sessionFeedback && (
          <p role={sessionFeedback.type === 'error' ? 'alert' : 'status'}
            className={`text-xs ${sessionFeedback.type === 'error' ? 'text-rose-700 dark:text-rose-300' : 'text-emerald-700 dark:text-emerald-300'}`}>
            {sessionFeedback.text}
          </p>
        )}
      </section>
      )}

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
      <ConfirmDialog
        isOpen={confirmSignOutOthers}
        title="خروج از نشست‌های دیگر"
        message="همه نشست‌های دیگر این حساب بسته می‌شوند. نشست فعلی شما فعال می‌ماند."
        confirmText="خروج از نشست‌های دیگر"
        tone="danger"
        isLoading={signingOutOthers}
        onConfirm={() => handleSignOutOtherSessions()}
        onCancel={() => {
          if (!signingOutOthers) setConfirmSignOutOthers(false);
        }}
      />
    </div>
  );
};
