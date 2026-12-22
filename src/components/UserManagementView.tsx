import React, { useEffect, useState } from 'react';
import { useAccounting } from '../lib/store';
import { supabase } from '../lib/supabase';
import {
  ROLE_DETAILS_FA,
  ROLE_DEFAULT_PERMISSIONS,
  PLAN_LIMITS
} from '../lib/authEngine';
import { UserRole, UserPermission, AppUser } from '../types';
import { ConfirmDialog } from './common/ConfirmDialog';
import { ModalPortal } from './common/ModalPortal';
import {
  Users,
  ShieldCheck,
  Building2,
  UserPlus,
  Crown,
  Briefcase,
  FileSpreadsheet,
  ScanBarcode,
  Package,
  Headphones,
  Eye,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Search,
  Lock,
  Check,
  Trash2,
  Sliders,
  Mail
} from 'lucide-react';

export const UserManagementView: React.FC = () => {
  const {
    currentUser,
    activeTenant,
    availableTenants,
    tenantUsers,
    createTenantUser,
    refreshTenantUsers,
    updateTenantUser,
    updateTenantUserPermissions,
    updateTenantRolePermissionTemplates,
    deleteTenantUser,
    loginAsPredefined
  } = useAccounting();

  type EditableRoleTemplate = 'tenant_accountant' | 'tenant_cashier' | 'tenant_inventory' | 'tenant_auditor';
  const editableTemplateRoles: EditableRoleTemplate[] = [
    'tenant_accountant',
    'tenant_cashier',
    'tenant_inventory',
    'tenant_auditor'
  ];
  const [activeSubTab, setActiveSubTab] = useState<'users' | 'matrix'>('users');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [roleFilter, setRoleFilter] = useState<string>('all');
  const [showAddModal, setShowAddModal] = useState<boolean>(false);
  const [feedbackMsg, setFeedbackMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // New User Form State
  const [newUserFullName, setNewUserFullName] = useState<string>('');
  const [newUserEmail, setNewUserEmail] = useState<string>('');
  const [newUserPhone, setNewUserPhone] = useState<string>('');
  const [newUserRole, setNewUserRole] = useState<UserRole>('tenant_cashier');
  const [newUserPermissions, setNewUserPermissions] = useState<UserPermission[]>(ROLE_DEFAULT_PERMISSIONS.tenant_cashier);
  const [newUserPermissionsCustomized, setNewUserPermissionsCustomized] = useState(false);
  const [newUserTenantId, setNewUserTenantId] = useState<string>(activeTenant.id);
  const [newUserNotes, setNewUserNotes] = useState<string>('');
  const [creationMode, setCreationMode] = useState<'invite' | 'manual'>('invite');
  const [manualPassword, setManualPassword] = useState<string>('');
  const [isInvitingUser, setIsInvitingUser] = useState<boolean>(false);
  const [resendingUserId, setResendingUserId] = useState<string | null>(null);
  const [confirmingUserId, setConfirmingUserId] = useState<string | null>(null);
  const [temporaryPassword, setTemporaryPassword] = useState<string | null>(null);
  const [fallbackInviteLink, setFallbackInviteLink] = useState<{ fullName: string; link: string } | null>(null);
  const [fallbackLinkCopied, setFallbackLinkCopied] = useState(false);
  const [editingProfileUser, setEditingProfileUser] = useState<AppUser | null>(null);
  const [profileDraft, setProfileDraft] = useState<{ fullName: string; phone: string; notes: string }>({
    fullName: '',
    phone: '',
    notes: ''
  });
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [permissionEditorUser, setPermissionEditorUser] = useState<AppUser | null>(null);
  const [permissionDraft, setPermissionDraft] = useState<UserPermission[]>([]);
  const [permissionDraftCustomized, setPermissionDraftCustomized] = useState(true);
  const [permissionSaving, setPermissionSaving] = useState(false);
  const [permissionRiskAcknowledged, setPermissionRiskAcknowledged] = useState(false);
  const initialRoleTemplates = activeTenant.metadata.rolePermissionTemplates || {};
  const [rolePermissionDrafts, setRolePermissionDrafts] = useState<Partial<Record<EditableRoleTemplate, UserPermission[]>>>({
    tenant_accountant: [...(initialRoleTemplates.tenant_accountant || ROLE_DEFAULT_PERMISSIONS.tenant_accountant)],
    tenant_cashier: [...(initialRoleTemplates.tenant_cashier || ROLE_DEFAULT_PERMISSIONS.tenant_cashier)],
    tenant_inventory: [...(initialRoleTemplates.tenant_inventory || ROLE_DEFAULT_PERMISSIONS.tenant_inventory)],
    tenant_auditor: [...(initialRoleTemplates.tenant_auditor || ROLE_DEFAULT_PERMISSIONS.tenant_auditor)]
  });
  const [roleTemplatesSaving, setRoleTemplatesSaving] = useState(false);
  const [roleTemplateRiskAcknowledged, setRoleTemplateRiskAcknowledged] = useState(false);

  const isSuperAdmin = currentUser?.role === 'super_admin';
  const isOwner = currentUser?.role === 'tenant_owner';

  const isRiskyPermissionSet = (permissions: UserPermission[]): boolean =>
    permissions.includes('accounting:delete_records') ||
    (permissions.includes('accounting:manage_invoices') && permissions.includes('inventory:manage_stock'));
  const getRoleTemplatePermissions = (role: EditableRoleTemplate): UserPermission[] =>
    rolePermissionDrafts[role] || activeTenant.metadata.rolePermissionTemplates?.[role] || ROLE_DEFAULT_PERMISSIONS[role];

  useEffect(() => {
    const templates = activeTenant.metadata.rolePermissionTemplates || {};
    setRolePermissionDrafts({
      tenant_accountant: [...(templates.tenant_accountant || ROLE_DEFAULT_PERMISSIONS.tenant_accountant)],
      tenant_cashier: [...(templates.tenant_cashier || ROLE_DEFAULT_PERMISSIONS.tenant_cashier)],
      tenant_inventory: [...(templates.tenant_inventory || ROLE_DEFAULT_PERMISSIONS.tenant_inventory)],
      tenant_auditor: [...(templates.tenant_auditor || ROLE_DEFAULT_PERMISSIONS.tenant_auditor)]
    });
  }, [activeTenant.id, activeTenant.metadata.rolePermissionTemplates]);

  useEffect(() => {
    let active = true;
    refreshTenantUsers(activeTenant.id).catch(error => {
      if (active) {
        const rawMessage = error instanceof Error ? error.message : '';
        const userFacingMessage = rawMessage && rawMessage !== 'Failed to fetch'
          ? rawMessage
          : 'ارتباط با سرور برای دریافت اعضای سازمان برقرار نشد. اتصال اینترنت و اجرای سامانه را بررسی کنید.';
        setFeedbackMsg({
          type: 'error',
          text: userFacingMessage
        });
      }
    });
    return () => {
      active = false;
    };
  }, [activeTenant.id]);

  // Filtered users strictly scoped to active tenant (no cross-tenant or platform operators)
  const filteredUsers = tenantUsers.filter(u => {
    if (u.role === 'super_admin' || u.role === 'hubino_support') return false;
    if (u.tenantId !== activeTenant.id) return false;
    if (roleFilter !== 'all' && u.role !== roleFilter) return false;
    if (searchTerm.trim()) {
      const q = searchTerm.toLowerCase();
      return (
        u.fullName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.phone.includes(q)
      );
    }
    return true;
  });

  const roleIcons: Record<UserRole, any> = {
    super_admin: Crown,
    hubino_support: Headphones,
    tenant_owner: Briefcase,
    tenant_accountant: FileSpreadsheet,
    tenant_cashier: ScanBarcode,
    tenant_inventory: Package,
    tenant_auditor: Eye
  };

  const permissionsList: { id: UserPermission; labelFa: string; category: string }[] = [
    { id: 'tenant:manage_users', labelFa: 'تعریف و مدیریت کاربران مستأجر', category: 'سازمانی' },
    { id: 'tenant:manage_settings', labelFa: 'تغییر تنظیمات و اطلاعات شرکت', category: 'سازمانی' },
    { id: 'tenant:manage_license', labelFa: 'ارتقای لایسنس و اشتراک', category: 'سازمانی' },
    { id: 'crm:access', labelFa: 'CRM و گفت‌وگوی داخلی (فعلاً فعال برای همه کاربران)', category: 'ارتباطات' },
    { id: 'accounting:access_ledger', labelFa: 'دسترسی به دفتر کل و ثبت سند دوبل', category: 'مالی و حسابداری' },
    { id: 'accounting:manage_invoices', labelFa: 'صدور، تایید و ویرایش فاکتورها', category: 'مالی و حسابداری' },
    { id: 'accounting:manage_checks', labelFa: 'ثبت و وصول چک‌های صیادی', category: 'مالی و حسابداری' },
    { id: 'accounting:manage_installments', labelFa: 'تأیید برنامه تقسیط و ثبت وصول اقساط', category: 'مالی و حسابداری' },
    { id: 'accounting:manage_payroll', labelFa: 'محاسبه حقوق، دستمزد و دیسکت بیمه', category: 'مالی و حسابداری' },
    { id: 'accounting:view_reports', labelFa: 'مشاهده صورت‌های مالی و ترازنامه', category: 'گزارش‌گیری' },
    { id: 'accounting:view_profit', labelFa: 'مشاهده ارقام سود خالص، حاشیه سود و بهای تمام‌شده', category: 'گزارش‌گیری' },
    { id: 'accounting:delete_records', labelFa: 'حذف دائمی اسناد، فاکتورها و چک‌ها', category: 'امنیتی' },
    { id: 'inventory:manage_stock', labelFa: 'مدیریت انبار، موجودی و خدمات', category: 'عملیات' },
    { id: 'tax:submit_mowadian', labelFa: 'ارسال اسناد به سامانه مودیان مالیاتی', category: 'مالیاتی' },
    { id: 'ai:use_synapse_cfo', labelFa: 'مشاوره صوتی و تحلیلی هوش مصنوعی سیناپس', category: 'هوشمند' }
  ];

  const currentPlan = activeTenant.subscription?.plan || 'starter';
  const planLimits = PLAN_LIMITS[currentPlan];
  const activeTenantUsersCount = tenantUsers.filter(u => u.tenantId === activeTenant.id).length;
  const isSeatLimitReached = activeTenantUsersCount >= planLimits.maxUsers && !isSuperAdmin;

  const togglePermission = (
    permissions: UserPermission[],
    permission: UserPermission,
    checked: boolean
  ): UserPermission[] => checked
    ? [...new Set([...permissions, permission])]
    : permissions.filter(item => item !== permission);

  const defaultPermissionsForRole = (role: UserRole): UserPermission[] =>
    editableTemplateRoles.includes(role as EditableRoleTemplate)
      ? getRoleTemplatePermissions(role as EditableRoleTemplate)
      : ROLE_DEFAULT_PERMISSIONS[role];

  const toggleRoleTemplatePermission = (
    role: EditableRoleTemplate,
    permission: UserPermission,
    checked: boolean
  ) => {
    setRolePermissionDrafts(current => ({
      ...current,
      [role]: togglePermission(
        current[role] || activeTenant.metadata.rolePermissionTemplates?.[role] || ROLE_DEFAULT_PERMISSIONS[role],
        permission,
        checked
      )
    }));
    setRoleTemplateRiskAcknowledged(false);
  };

  const openPermissionEditor = (user: AppUser) => {
    setPermissionEditorUser(user);
    setPermissionDraft([...user.permissions]);
    setPermissionDraftCustomized(user.permissionsCustomized === true);
    setPermissionRiskAcknowledged(false);
  };

  const handleSaveMemberPermissions = async () => {
    if (!permissionEditorUser) return;
    if (isRiskyPermissionSet(permissionDraft) && !permissionRiskAcknowledged) {
      setFeedbackMsg({ type: 'error', text: 'برای اعمال ترکیب مجوز پرریسک، تأیید آگاهانه مالک الزامی است.' });
      return;
    }

    setPermissionSaving(true);
    try {
      await updateTenantUserPermissions(
        permissionEditorUser.id,
        permissionDraft,
        permissionDraftCustomized
      );
      setFeedbackMsg({ type: 'success', text: `مجوزهای «${permissionEditorUser.fullName}» ذخیره شد.` });
      setPermissionEditorUser(null);
    } catch (error) {
      setFeedbackMsg({
        type: 'error',
        text: error instanceof Error ? error.message : 'ذخیره مجوزهای عضو ناموفق بود.'
      });
    } finally {
      setPermissionSaving(false);
    }
  };

  const handleSaveRoleTemplates = async () => {
    const hasRiskyTemplate = editableTemplateRoles.some(role =>
      isRiskyPermissionSet(rolePermissionDrafts[role] || [])
    );
    if (hasRiskyTemplate && !roleTemplateRiskAcknowledged) {
      setFeedbackMsg({ type: 'error', text: 'برای ذخیره الگوی پرریسک، تأیید آگاهانه مالک الزامی است.' });
      return;
    }

    setRoleTemplatesSaving(true);
    try {
      await updateTenantRolePermissionTemplates(rolePermissionDrafts);
      setFeedbackMsg({ type: 'success', text: 'الگوهای مجوز نقش‌ها در فضای ابری ذخیره شد.' });
      setRoleTemplateRiskAcknowledged(false);
    } catch (error) {
      setFeedbackMsg({
        type: 'error',
        text: error instanceof Error ? error.message : 'ذخیره الگوهای نقش ناموفق بود.'
      });
    } finally {
      setRoleTemplatesSaving(false);
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newUserFullName.trim() || !newUserEmail.trim()) {
      setFeedbackMsg({ type: 'error', text: 'نام کامل و ایمیل کاربر الزامی است.' });
      return;
    }
    if (creationMode === 'manual' && manualPassword.length < 8) {
      setFeedbackMsg({ type: 'error', text: 'رمز ورود دستی باید حداقل ۸ کاراکتر باشد.' });
      return;
    }

    if (isSeatLimitReached) {
      setFeedbackMsg({
        type: 'error',
        text: `سقف تعداد مجاز کاربران در ${planLimits.planNameFa} تکمیل است (${planLimits.maxUsers} کاربر). لطفاً جهت تعریف کاربر جدید، پکیج خود را ارتقا دهید.`
      });
      return;
    }
    if (isRiskyPermissionSet(newUserPermissions) && !permissionRiskAcknowledged) {
      setFeedbackMsg({ type: 'error', text: 'برای اعطای ترکیب مجوز پرریسک، تأیید آگاهانه مالک الزامی است.' });
      return;
    }

    setIsInvitingUser(true);
    try {
      await createTenantUser({
        tenantId: newUserTenantId,
        email: newUserEmail.trim(),
        phone: newUserPhone.trim() || '۰۹۱۲۰۰۰۰۰۰۰',
        fullName: newUserFullName.trim(),
        role: newUserRole,
        permissions: newUserPermissions,
        permissionsCustomized: newUserPermissionsCustomized,
        status: 'active',
        notes: newUserNotes.trim(),
        creationMode,
        password: creationMode === 'manual' ? manualPassword : undefined
      });

      setFeedbackMsg({
        type: 'success',
        text: creationMode === 'manual'
          ? `کاربر «${newUserFullName}» دستی تعریف شد و می‌تواند با رمز تعیین‌شده وارد شود.`
          : `دعوت‌نامه برای «${newUserFullName}» ارسال شد؛ پس از تعیین رمز با ایمیل خود وارد می‌شود.`
      });
      setShowAddModal(false);
      setNewUserFullName('');
      setNewUserEmail('');
      setNewUserPhone('');
      setNewUserNotes('');
      setNewUserPermissions(ROLE_DEFAULT_PERMISSIONS.tenant_cashier);
      setNewUserPermissionsCustomized(false);
      setManualPassword('');
      setCreationMode('invite');
      setPermissionRiskAcknowledged(false);
    } catch (error) {
      setFeedbackMsg({
        type: 'error',
        text: error instanceof Error ? error.message : 'ارسال دعوت‌نامه ناموفق بود.'
      });
    } finally {
      setIsInvitingUser(false);
    }
  };

  const handleResendInvitation = async (user: AppUser) => {
    setResendingUserId(user.id);
    try {
      const { data: { session }, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !session?.access_token) throw new Error('نشست مدیر معتبر نیست.');
      const response = await fetch(`/api/auth/tenant-users/${encodeURIComponent(user.id)}/resend-invitation`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ tenantId: activeTenant.id })
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || data?.success !== true) throw new Error(data?.error || data?.warning || 'ارسال مجدد دعوت‌نامه ناموفق بود.');
      if (data?.fallbackLink) {
        setFeedbackMsg({ type: 'error', text: `${data.warning || 'ارسال ایمیل با SMTP انجام نشد.'} لینک جایگزین امن آماده کپی است.` });
        setFallbackInviteLink({ fullName: user.fullName, link: data.fallbackLink });
        setFallbackLinkCopied(false);
        return;
      }
      setFeedbackMsg({
        type: 'success',
        text: data?.kind === 'recovery'
          ? `ایمیل بازیابی رمز برای «${user.fullName}» ارسال شد.`
          : `دعوت‌نامه جدید برای «${user.fullName}» ارسال شد.`
      });
    } catch (error) {
      setFeedbackMsg({ type: 'error', text: error instanceof Error ? error.message : 'ارسال مجدد دعوت‌نامه ناموفق بود.' });
    } finally {
      setResendingUserId(null);
    }
  };

  const handleToggleUserStatus = async (user: AppUser) => {
    const nextStatus = user.status === 'active' ? 'suspended' : 'active';
    try {
      await updateTenantUser(user.id, { status: nextStatus });
      setFeedbackMsg({
        type: 'success',
        text: `وضعیت ورود «${user.fullName}» به ${nextStatus === 'active' ? 'فعال' : 'غیرفعال'} تغییر یافت.`
      });
    } catch (error) {
      setFeedbackMsg({
        type: 'error',
        text: error instanceof Error ? error.message : 'تغییر وضعیت ورود عضو ناموفق بود.'
      });
    }
  };

  const handleChangeUserRole = async (user: AppUser, role: UserRole) => {
    if (!editableTemplateRoles.includes(role as EditableRoleTemplate) || role === user.role) return;
    try {
      await updateTenantUser(user.id, { role });
      setFeedbackMsg({ type: 'success', text: `نقش «${user.fullName}» به «${ROLE_DETAILS_FA[role]?.title.split('(')[0]}» تغییر یافت.` });
    } catch (error) {
      setFeedbackMsg({ type: 'error', text: error instanceof Error ? error.message : 'تغییر نقش عضو ناموفق بود.' });
    }
  };

  const handleConfirmUser = async (user: AppUser) => {
    setConfirmingUserId(user.id);
    try {
      const { data: { session }, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !session?.access_token) throw new Error('نشست مدیر معتبر نیست.');
      const response = await fetch(`/api/auth/tenant-users/${encodeURIComponent(user.id)}/confirm`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ tenantId: activeTenant.id })
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || data?.success !== true) throw new Error(data?.error || 'تأیید دستی حساب ناموفق بود.');
      await refreshTenantUsers(activeTenant.id);
      setTemporaryPassword(data.temporaryPassword || null);
      setFeedbackMsg({ type: 'success', text: `حساب «${user.fullName}» تأیید و فعال شد.` });
    } catch (error) {
      setFeedbackMsg({ type: 'error', text: error instanceof Error ? error.message : 'تأیید دستی حساب ناموفق بود.' });
    } finally {
      setConfirmingUserId(null);
    }
  };

  const openProfileEditor = (user: AppUser) => {
    setEditingProfileUser(user);
    setProfileDraft({
      fullName: user.fullName || '',
      phone: user.phone || '',
      notes: user.notes || ''
    });
  };

  const handleSaveProfile = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!editingProfileUser) return;
    const trimmedName = profileDraft.fullName.trim();
    if (!trimmedName) {
      setFeedbackMsg({ type: 'error', text: 'نام کامل عضو نمی‌تواند خالی باشد.' });
      return;
    }
    setIsSavingProfile(true);
    try {
      await updateTenantUser(editingProfileUser.id, {
        fullName: trimmedName,
        phone: profileDraft.phone.trim(),
        notes: profileDraft.notes.trim()
      });
      await refreshTenantUsers(activeTenant.id);
      setFeedbackMsg({ type: 'success', text: `پروفایل «${trimmedName}» ذخیره شد.` });
      setEditingProfileUser(null);
    } catch (error) {
      setFeedbackMsg({ type: 'error', text: error instanceof Error ? error.message : 'ویرایش پروفایل ناموفق بود.' });
    } finally {
      setIsSavingProfile(false);
    }
  };

  const [userToDelete, setUserToDelete] = useState<{ userId: string; fullName: string } | null>(null);
  const [isDeletingUser, setIsDeletingUser] = useState(false);

  const handleDeleteUser = (userId: string, fullName: string) => {
    setUserToDelete({ userId, fullName });
  };

  const confirmDeleteUser = async () => {
    if (!userToDelete) return;
    const { userId, fullName } = userToDelete;
    setIsDeletingUser(true);
    try {
      await deleteTenantUser(userId);
      setFeedbackMsg({ type: 'success', text: `حساب ورود و عضویت «${fullName}» حذف شد.` });
      setUserToDelete(null);
    } catch (error) {
      try {
        await refreshTenantUsers(activeTenant.id);
      } catch (refreshError) {
        console.error('Could not refresh tenant members after a failed deletion:', refreshError);
      }
      setFeedbackMsg({
        type: 'error',
        text: error instanceof Error ? error.message : 'حذف عضو سازمان ناموفق بود.'
      });
      setUserToDelete(null);
    } finally {
      setIsDeletingUser(false);
    }
  };

  return (
    <div className="space-y-6 animate-fadeIn pb-12 font-sans" dir="rtl">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-blue-900 rounded-3xl p-6 text-white shadow-xl flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-2">
            <span className="p-1.5 rounded-xl bg-blue-500/20 text-blue-300 border border-blue-400/30">
              <ShieldCheck className="w-5 h-5" />
            </span>
            <span className="text-xs text-blue-200 font-semibold">مدیریت دسترسی کارکنان</span>
          </div>
          <h1 className="text-xl font-black text-white">مدیریت کاربران و نقش‌های کسب‌وکار</h1>
          <p className="text-xs text-slate-300 mt-1 max-w-2xl leading-relaxed">
            تعریف اعضای تیم، مدیریت وضعیت ورود و بررسی ماتریس سطوح دسترسی نقش‌های سازمانی این کسب‌وکار.
          </p>
        </div>

        {/* Current User & Workspace Card */}
        <div className="bg-white/10 border border-white/15 rounded-2xl p-4 flex items-center gap-3 backdrop-blur-xs shrink-0">
          <div className="w-11 h-11 rounded-2xl bg-blue-600 flex items-center justify-center text-white font-bold text-base shadow-md">
            {(currentUser?.fullName || 'کاربر').trim().charAt(0)}
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <span className="font-bold text-xs text-white">{currentUser?.fullName}</span>
              <span className="text-[10px] bg-emerald-500/30 text-emerald-200 px-2 py-0.5 rounded-full border border-emerald-400/30">
                {currentUser?.role ? ROLE_DETAILS_FA[currentUser.role]?.title.split('(')[0] : 'کاربر'}
              </span>
            </div>
            <div className="text-[11px] text-blue-200/90 mt-0.5 flex items-center gap-1">
              <Building2 className="w-3 h-3 text-blue-300" />
              <span>مستأجر: <strong>{activeTenant.name}</strong></span>
            </div>
          </div>
        </div>
      </div>

      {/* Feedback Banner */}
      {feedbackMsg && (
        <div
          className={`p-3.5 rounded-2xl border flex items-center justify-between text-xs transition-all ${
            feedbackMsg.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedbackMsg.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span>{feedbackMsg.text}</span>
          </div>
          <button onClick={() => setFeedbackMsg(null)} className="text-slate-400 hover:text-slate-600 text-xs font-bold">
            بستن
          </button>
        </div>
      )}

      {temporaryPassword && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
          <div className="font-bold">رمز موقت قابل ورود:</div>
          <div className="mt-1 flex items-center gap-2">
            <code dir="ltr" className="rounded bg-white px-2 py-1 font-mono">{temporaryPassword}</code>
            <button type="button" onClick={() => void navigator.clipboard?.writeText(temporaryPassword)} className="font-bold">کپی</button>
            <button type="button" onClick={() => setTemporaryPassword(null)} className="mr-auto font-bold">بستن</button>
          </div>
        </div>
      )}

      {/* Navigation Sub-Tabs */}
      <div className="flex border-b border-slate-200 bg-white rounded-2xl p-1.5 shadow-xs gap-1 overflow-x-auto">
        <button
          type="button"
          onClick={() => setActiveSubTab('users')}
          className={`py-2 px-4 rounded-xl text-xs font-bold transition-all flex items-center gap-2 shrink-0 ${
            activeSubTab === 'users'
              ? 'bg-blue-600 text-white shadow-xs'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
          }`}
        >
          <Users className="w-4 h-4" />
          <span>کاربران و اعضای کسب‌وکار ({filteredUsers.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveSubTab('matrix')}
          className={`py-2 px-4 rounded-xl text-xs font-bold transition-all flex items-center gap-2 shrink-0 ${
            activeSubTab === 'matrix'
              ? 'bg-blue-600 text-white shadow-xs'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
          }`}
        >
          <Sliders className="w-4 h-4" />
          <span>ماتریس سطوح دسترسی نقش‌ها</span>
        </button>
      </div>

      {/* TAB 1: USERS LIST */}
      {activeSubTab === 'users' && (
        <div className="space-y-4">
          {/* Controls Bar */}
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex flex-col sm:flex-row items-center justify-between gap-3">
            <div className="flex items-center gap-2 w-full sm:w-auto">
              <div className="relative flex-1 sm:w-64">
                <input
                  type="text"
                  value={searchTerm}
                  onChange={e => setSearchTerm(e.target.value)}
                  placeholder="جستجو در اعضا (نام، ایمیل، موبایل)..."
                  className="w-full pl-3 pr-9 py-2 rounded-xl border border-slate-200 text-xs focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                />
                <Search className="w-4 h-4 text-slate-400 absolute right-3 top-2.5" />
              </div>

              <select
                value={roleFilter}
                onChange={e => setRoleFilter(e.target.value)}
                className="py-2 px-3 rounded-xl border border-slate-200 text-xs focus:ring-2 focus:ring-blue-500 focus:outline-hidden bg-white"
              >
                <option value="all">همه نقش‌های کسب‌وکار</option>
                <option value="tenant_owner">مالک کسب‌وکار</option>
                <option value="tenant_accountant">حسابدار ارشد</option>
                <option value="tenant_cashier">صندوق‌دار</option>
                <option value="tenant_inventory">انباردار و مجری خدمات</option>
                <option value="tenant_auditor">حسابرس مستقل</option>
              </select>
            </div>

            {isOwner && (
              <button
                onClick={() => {
                  setFeedbackMsg(null);
                  setShowAddModal(true);
                }}
                className="w-full sm:w-auto px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold shadow-xs flex items-center justify-center gap-2 transition-all cursor-pointer"
              >
                <UserPlus className="w-4 h-4" />
                <span>تعریف کاربر سازمانی جدید</span>
              </button>
            )}
          </div>

          {/* Seat & License Quota Banner (Level 2 Entitlement) */}
          <div className="bg-gradient-to-r from-blue-50 to-indigo-50 border border-blue-200/80 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-blue-600/10 text-blue-700 flex items-center justify-center font-bold">
                <Crown className="w-4 h-4" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-slate-800">سطح پکیج و لایسنس مستأجر:</span>
                  <span className={`text-[10px] px-2 py-0.5 rounded-md font-bold border ${planLimits.badgeColor}`}>
                    {planLimits.planNameFa}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  تعداد اعضای فعال: <strong className="text-slate-800">{activeTenantUsersCount}</strong> از{' '}
                  <strong className="text-slate-800">{planLimits.maxUsers >= 900 ? 'نامحدود' : `${planLimits.maxUsers} کاربر`}</strong>{' '}
                  مجاز در این پکیج
                </p>
              </div>
            </div>

            {isSeatLimitReached && (
              <div className="flex items-center gap-1.5 text-xs font-bold text-amber-800 bg-amber-100/90 px-3 py-1.5 rounded-xl border border-amber-300">
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                <span>ظرفیت کاربران تکمیل شده است (نیازمند ارتقای پکیج)</span>
              </div>
            )}
          </div>

          {/* Users Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredUsers.map(user => {
              const roleMeta = ROLE_DETAILS_FA[user.role];
              const RoleIcon = roleIcons[user.role] || Users;
              const isCurrent = currentUser?.id === user.id;
              const tenantObj = availableTenants.find(t => t.id === user.tenantId);

              return (
                <div
                  key={user.id}
                  className={`bg-white rounded-2xl border p-4 shadow-xs transition-all relative flex flex-col justify-between ${
                    isCurrent ? 'border-blue-500 ring-1 ring-blue-500/50' : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div>
                    {/* Top status */}
                    <div className="flex items-center justify-between mb-3">
                      {isOwner && user.role !== 'tenant_owner' ? (
                        <select
                          aria-label={`نقش ${user.fullName}`}
                          value={user.role}
                          onChange={event => void handleChangeUserRole(user, event.target.value as UserRole)}
                          className="max-w-36 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[10px] font-bold text-slate-700"
                        >
                          {editableTemplateRoles.map(role => (
                            <option key={role} value={role}>{ROLE_DETAILS_FA[role].title.split('(')[0]}</option>
                          ))}
                        </select>
                      ) : (
                        <span className={`text-[10px] px-2.5 py-0.5 rounded-full border font-bold ${roleMeta.badgeColor}`}>
                          {roleMeta.title.split('(')[0]}
                        </span>
                      )}

                      <div className="flex items-center gap-1.5">
                        {isCurrent && (
                          <span className="text-[10px] bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-md font-bold">
                            اکانت جاری
                          </span>
                        )}
                        <span
                          className={`w-2.5 h-2.5 rounded-full ${
                            user.status === 'active' ? 'bg-emerald-500' : 'bg-slate-300'
                          }`}
                          title={user.status === 'active' ? 'کاربر فعال' : 'غیرفعال'}
                        />
                      </div>
                    </div>

                    {/* User profile details */}
                    <div className="flex items-start gap-3 mb-3">
                      <div className="w-10 h-10 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-700 font-bold shrink-0">
                        <RoleIcon className="w-5 h-5 text-blue-600" />
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-sm font-bold text-slate-900 truncate">{user.fullName}</h3>
                        <p className="text-xs text-slate-500 truncate">{user.email}</p>
                        <p className="text-[11px] text-slate-400 mt-0.5 ltr text-right font-mono">{user.phone}</p>
                      </div>
                    </div>

                    {/* Metadata & Tenant info */}
                    <div className="bg-slate-50 rounded-xl p-2.5 border border-slate-100 text-[11px] space-y-1 mb-3">
                      <div className="flex items-center justify-between text-slate-500">
                        <span>مستأجر سازمانی:</span>
                        <span className="font-bold text-slate-700">{tenantObj?.name || user.tenantId}</span>
                      </div>
                      <div className="flex items-center justify-between text-slate-500">
                        <span>آخرین فعالیت:</span>
                        <span className="text-slate-600">{user.lastLoginAt || 'ثبت نشده'}</span>
                      </div>
                      {user.notes && (
                        <p className="text-[10px] text-slate-400 italic pt-1 border-t border-slate-200/60">
                          {user.notes}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-xs">
                    {import.meta.env.DEV && <button
                      onClick={() => loginAsPredefined(user.id)}
                      disabled={isCurrent}
                      className={`text-[11px] font-bold px-2.5 py-1 rounded-lg transition-colors ${
                        isCurrent
                          ? 'text-slate-400 bg-slate-100 cursor-default'
                          : 'text-blue-600 hover:bg-blue-50'
                      }`}
                    >
                      {isCurrent ? 'آنلاین' : 'ورود مستقیم'}
                    </button>}

                    {isOwner && !isCurrent && (
                      <div className="flex flex-wrap items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openProfileEditor(user)}
                          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
                          title="ویرایش پروفایل"
                        >
                          ویرایش
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleConfirmUser(user)}
                          disabled={confirmingUserId === user.id}
                          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold text-emerald-700 hover:bg-emerald-50 disabled:opacity-60"
                          title="تأیید دستی حساب"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          {confirmingUserId === user.id ? 'در حال تأیید...' : 'تأیید دستی'}
                        </button>
                        {user.role !== 'tenant_owner' && <button
                          type="button"
                          onClick={() => openPermissionEditor(user)}
                          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold text-[var(--habino-accent)] hover:bg-[var(--habino-surface-secondary)]"
                        >
                          <Sliders className="w-3.5 h-3.5" />
                          مجوزها
                        </button>}
                        <button
                          type="button"
                          onClick={() => void handleResendInvitation(user)}
                          disabled={resendingUserId === user.id}
                          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold text-blue-600 hover:bg-blue-50 disabled:opacity-60"
                          title="ارسال دوباره ایمیل"
                        >
                          <Mail className="w-3.5 h-3.5" />
                          {resendingUserId === user.id ? 'در حال ارسال...' : 'ارسال دوباره ایمیل'}
                        </button>
                        <button
                          onClick={() => handleToggleUserStatus(user)}
                          className={`p-1.5 rounded-lg text-xs transition-colors ${
                            user.status === 'active'
                              ? 'text-amber-600 hover:bg-amber-50'
                              : 'text-emerald-600 hover:bg-emerald-50'
                          }`}
                          title={user.status === 'active' ? 'غیرفعال‌سازی کاربر' : 'فعال‌سازی مجدد'}
                        >
                          {user.status === 'active' ? <Lock className="w-3.5 h-3.5" /> : <Check className="w-3.5 h-3.5" />}
                        </button>
                        <button
                          onClick={() => handleDeleteUser(user.id, user.fullName)}
                          className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 transition-colors"
                          title="حذف کاربر"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 2: TENANT STAFF RBAC PERMISSIONS MATRIX */}
      {activeSubTab === 'matrix' && (
        <div className="overflow-hidden rounded-2xl border border-[var(--habino-border)] bg-[var(--habino-surface)] text-[var(--habino-ink)] shadow-xs">
          <div className="flex items-center justify-between border-b border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] p-4">
            <div>
              <h2 className="text-sm font-bold text-[var(--habino-ink)]">ماتریس مجوزهای دسترسی نقش‌های داخلی کسب‌وکار</h2>
              <p className="mt-0.5 text-xs text-[var(--habino-ink-muted)]">
                حدود دسترسی هر یک از نقش‌های کارکنان برای تفکیک وظایف و کنترل‌های داخلی
              </p>
              <p className="mt-1 text-[11px] text-sky-700">دسترسی CRM فعلاً برای همه اعضای فعال مستأجر باز است و از این ماتریس محدود نمی‌شود.</p>
            </div>
            <span className="rounded-xl border border-[var(--habino-border)] bg-[var(--habino-surface)] px-3 py-1 text-xs font-bold">
              ۵ نقش سازمانی
            </span>
          </div>

          {isOwner && (
            <div className="space-y-3 border-b border-[var(--habino-border)] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-[var(--habino-ink-muted)]">مالک می‌تواند الگوی پیش‌فرض نقش‌های کارکنان را برای همین مستأجر تنظیم کند.</p>
                <button
                  type="button"
                  onClick={() => void handleSaveRoleTemplates()}
                  disabled={roleTemplatesSaving}
                  className="rounded-xl bg-[var(--habino-brand)] px-4 py-2 text-xs font-bold text-white disabled:opacity-60"
                >
                  {roleTemplatesSaving ? 'در حال ذخیره...' : 'ذخیره الگوهای نقش'}
                </button>
              </div>
              {editableTemplateRoles.some(role => isRiskyPermissionSet(getRoleTemplatePermissions(role))) && (
                <label role="alert" className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-[11px] leading-relaxed text-amber-900">
                  <input
                    type="checkbox"
                    checked={roleTemplateRiskAcknowledged}
                    onChange={event => setRoleTemplateRiskAcknowledged(event.target.checked)}
                    className="mt-0.5 accent-amber-600"
                  />
                  <span>حداقل یک الگوی نقش شامل مجوز پرریسک است. ریسک تفکیک وظایف را بررسی کرده‌ام و ذخیره آن را تأیید می‌کنم.</span>
                </label>
              )}
              <div className="flex flex-wrap gap-2">
                {editableTemplateRoles.map(role => (
                  <button
                    key={role}
                    type="button"
                    onClick={() => {
                      setRolePermissionDrafts(current => ({ ...current, [role]: [...ROLE_DEFAULT_PERMISSIONS[role]] }));
                      setRoleTemplateRiskAcknowledged(false);
                    }}
                    className="rounded-lg border border-[var(--habino-border)] px-3 py-1.5 text-[11px] font-semibold text-[var(--habino-ink)] hover:bg-[var(--habino-surface-secondary)]"
                  >
                    بازنشانی {ROLE_DETAILS_FA[role].title.split('(')[0].trim()} به پیش‌فرض استاندارد
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="border-b border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] font-bold text-[var(--habino-ink)]">
                <tr>
                  <th className="p-3.5">دسته‌بندی و عنوان دسترسی</th>
                  <th className="p-3.5 text-center">مالک کسب‌وکار</th>
                  <th className="p-3.5 text-center">حسابدار ارشد</th>
                  <th className="p-3.5 text-center">صندوق‌دار</th>
                  <th className="p-3.5 text-center">انباردار</th>
                  <th className="p-3.5 text-center">حسابرس مستقل</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--habino-border)]">
                {permissionsList.map(perm => {
                  const crmPermission = perm.id === 'crm:access';
                  const hasOwner = crmPermission || ROLE_DEFAULT_PERMISSIONS.tenant_owner.includes(perm.id);
                  const hasAccountant = crmPermission || getRoleTemplatePermissions('tenant_accountant').includes(perm.id);
                  const hasCashier = crmPermission || getRoleTemplatePermissions('tenant_cashier').includes(perm.id);
                  const hasInventory = crmPermission || getRoleTemplatePermissions('tenant_inventory').includes(perm.id);
                  const hasAuditor = crmPermission || getRoleTemplatePermissions('tenant_auditor').includes(perm.id);

                  return (
                    <tr key={perm.id} className="hover:bg-[var(--habino-surface-secondary)]">
                      <td className="p-3.5">
                        <div className="font-bold">{perm.labelFa}</div>
                        <div className="text-[10px] text-[var(--habino-ink-muted)]">{perm.category}</div>
                      </td>
                      <td className="p-3.5 text-center">
                        {hasOwner ? <Check className="mx-auto h-4 w-4 text-[var(--habino-positive)]" /> : <span className="text-[var(--habino-ink-muted)]">-</span>}
                      </td>
                      <td className="p-3.5 text-center">
                        {isOwner ? <input aria-label={`حسابدار: ${perm.labelFa}`} type="checkbox" checked={hasAccountant} disabled={crmPermission} onChange={event => toggleRoleTemplatePermission('tenant_accountant', perm.id, event.target.checked)} /> : hasAccountant ? <Check className="mx-auto h-4 w-4 text-[var(--habino-positive)]" /> : <span>-</span>}
                      </td>
                      <td className="p-3.5 text-center">
                        {isOwner ? <input aria-label={`صندوق‌دار: ${perm.labelFa}`} type="checkbox" checked={hasCashier} disabled={crmPermission} onChange={event => toggleRoleTemplatePermission('tenant_cashier', perm.id, event.target.checked)} /> : hasCashier ? <Check className="mx-auto h-4 w-4 text-[var(--habino-positive)]" /> : <span>-</span>}
                      </td>
                      <td className="p-3.5 text-center">
                        {isOwner ? <input aria-label={`انباردار: ${perm.labelFa}`} type="checkbox" checked={hasInventory} disabled={crmPermission} onChange={event => toggleRoleTemplatePermission('tenant_inventory', perm.id, event.target.checked)} /> : hasInventory ? <Check className="mx-auto h-4 w-4 text-[var(--habino-positive)]" /> : <span>-</span>}
                      </td>
                      <td className="p-3.5 text-center">
                        {isOwner ? <input aria-label={`حسابرس: ${perm.labelFa}`} type="checkbox" checked={hasAuditor} disabled={crmPermission} onChange={event => toggleRoleTemplatePermission('tenant_auditor', perm.id, event.target.checked)} /> : hasAuditor ? <Check className="mx-auto h-4 w-4 text-[var(--habino-positive)]" /> : <span>-</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* CREATE NEW USER MODAL */}
      {showAddModal && (
        <ModalPortal onClose={() => {
          setFeedbackMsg(null);
          setShowAddModal(false);
        }} className="fixed inset-0 z-[90] flex items-center justify-center overflow-y-auto bg-slate-950/70 p-4 backdrop-blur-xs font-sans">
          <div role="dialog" aria-modal="true" aria-labelledby="create-tenant-user-title" className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-3xl border border-[var(--habino-border)] bg-[var(--habino-surface)] text-[var(--habino-ink)] shadow-2xl" dir="rtl">
            <div className="bg-gradient-to-r from-slate-900 to-blue-900 p-5 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <UserPlus className="w-5 h-5 text-blue-300" />
                <h3 id="create-tenant-user-title" className="font-bold text-sm text-white">تعریف کاربر سازمانی جدید</h3>
              </div>
              <button onClick={() => {
                setFeedbackMsg(null);
                setShowAddModal(false);
              }} className="p-1 text-white/80 hover:text-white">
                <XCircle className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateUser} className="p-6 space-y-4">
              {feedbackMsg && (
                <div
                  role={feedbackMsg.type === 'error' ? 'alert' : 'status'}
                  className={`flex items-start gap-2 rounded-xl border p-3 text-[11px] leading-relaxed ${
                    feedbackMsg.type === 'success'
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      : 'border-rose-200 bg-rose-50 text-rose-800'
                  }`}
                >
                  {feedbackMsg.type === 'success'
                    ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                    : <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />}
                  <span>{feedbackMsg.text}</span>
                </div>
              )}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">نام و نام خانوادگی:</label>
                <input
                  type="text"
                  required
                  value={newUserFullName}
                  onChange={e => setNewUserFullName(e.target.value)}
                  placeholder="مثال: علی رضایی"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">پست الکترونیکی (ایمیل):</label>
                  <input
                    type="email"
                    required
                    value={newUserEmail}
                    onChange={e => setNewUserEmail(e.target.value)}
                    placeholder="user@company.ir"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs ltr text-left focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">شماره همراه:</label>
                  <input
                    type="tel"
                    value={newUserPhone}
                    onChange={e => setNewUserPhone(e.target.value)}
                    placeholder="۰۹۱۲۳۴۵۶۷۸۹"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs ltr text-left focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">نقش سازمانی و سطح دسترسی:</label>
                <select
                  value={newUserRole}
                  onChange={e => {
                    const role = e.target.value as UserRole;
                    setNewUserRole(role);
                    setNewUserPermissions(defaultPermissionsForRole(role));
                    setNewUserPermissionsCustomized(false);
                    setPermissionRiskAcknowledged(false);
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-blue-500 focus:outline-hidden bg-white"
                >
                  <option value="tenant_cashier">صندوق‌دار و متصدی فروش (ثبت سریع فاکتور و چک)</option>
                  <option value="tenant_inventory">انباردار و مجری خدمات (موجودی کالا، بارکد و فرم اصناف)</option>
                  <option value="tenant_accountant">حسابدار ارشد مستأجر (دفتر کل دوبل، تراز و حقوق)</option>
                  <option value="tenant_auditor">حسابرس و ناظر مالی (فقط‌خواندنی)</option>
                </select>
                <p className="text-[10px] text-slate-400 mt-1">
                  {ROLE_DETAILS_FA[newUserRole]?.description}
                </p>
              </div>

              <fieldset className="max-h-56 overflow-y-auto rounded-xl border border-[var(--habino-border)] bg-[var(--habino-surface)] p-3">
                <legend className="px-1 text-xs font-bold text-[var(--habino-ink)]">مجوزهای این عضو</legend>
                <p className="mb-2 text-[10px] text-sky-700">CRM فعلاً برای همه اعضای فعال مستأجر فعال است.</p>
                <div className="space-y-2">
                  {permissionsList.map(permission => (
                    <label key={permission.id} className="flex items-start gap-2 text-xs text-[var(--habino-ink)]">
                      <input
                        type="checkbox"
                        checked={permission.id === 'crm:access' || newUserPermissions.includes(permission.id)}
                        disabled={permission.id === 'crm:access'}
                        onChange={event => {
                          setNewUserPermissions(current => togglePermission(current, permission.id, event.target.checked));
                          setNewUserPermissionsCustomized(true);
                          setPermissionRiskAcknowledged(false);
                        }}
                        className="mt-0.5 accent-[var(--habino-brand)]"
                      />
                      <span>{permission.labelFa}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
              {isRiskyPermissionSet(newUserPermissions) && (
                <label role="alert" className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-[11px] leading-relaxed text-amber-900">
                  <input
                    type="checkbox"
                    checked={permissionRiskAcknowledged}
                    onChange={event => setPermissionRiskAcknowledged(event.target.checked)}
                    className="mt-0.5 accent-amber-600"
                  />
                  <span>این ترکیب مجوز می‌تواند تفکیک وظایف را تضعیف کند. ریسک آن را بررسی کرده‌ام و اعطای آن را تأیید می‌کنم.</span>
                </label>
              )}


              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">یادداشت سازمانی (اختیاری):</label>
                <textarea
                  value={newUserNotes}
                  onChange={e => setNewUserNotes(e.target.value)}
                  placeholder="مثال: متصدی شعبه ۲ فروشگاه"
                  rows={2}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                />
              </div>

              <fieldset className="rounded-xl border border-slate-200 p-3">
                <legend className="px-1 text-xs font-bold text-slate-700">روش تعریف حساب ورود</legend>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <label className={`rounded-xl border p-3 text-xs cursor-pointer ${creationMode === 'invite' ? 'border-blue-400 bg-blue-50' : 'border-slate-200'}`}>
                    <input type="radio" name="creationMode" value="invite" checked={creationMode === 'invite'} onChange={() => setCreationMode('invite')} className="ml-2" />
                    ارسال دعوت با ایمیل
                  </label>
                  <label className={`rounded-xl border p-3 text-xs cursor-pointer ${creationMode === 'manual' ? 'border-blue-400 bg-blue-50' : 'border-slate-200'}`}>
                    <input type="radio" name="creationMode" value="manual" checked={creationMode === 'manual'} onChange={() => setCreationMode('manual')} className="ml-2" />
                    تعریف دستی با رمز ورود
                  </label>
                </div>
                {creationMode === 'manual' && (
                  <div className="mt-3">
                    <label className="block text-xs font-bold text-slate-700 mb-1">رمز ورود اولیه (حداقل ۸ کاراکتر):</label>
                    <input
                      type="password"
                      value={manualPassword}
                      onChange={e => setManualPassword(e.target.value)}
                      minLength={8}
                      required
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs ltr text-left"
                    />
                  </div>
                )}
              </fieldset>
              <p className="rounded-xl border border-blue-100 bg-blue-50 p-3 text-[11px] leading-relaxed text-blue-800">
                {creationMode === 'manual'
                  ? 'حساب به صورت دستی و تأییدشده ایجاد می‌شود و کاربر با ایمیل و رمز تعیین‌شده وارد می‌شود.'
                  : 'پس از ثبت، پیوند دعوت به ایمیل عضو ارسال می‌شود. عضو خودش رمز ورود را تعیین می‌کند.'}
              </p>
              <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-[11px] leading-relaxed text-amber-900">
                ارسال ایمیل از تنظیمات مشترک پروژه Supabase انجام می‌شود، نه از تنظیمات مستأجر. مدیر فنی باید SMTP را در مسیر Authentication → SMTP Settings تنظیم کند؛ اطلاعات SMTP را در این فرم وارد نکنید.
              </p>

              <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    setFeedbackMsg(null);
                    setShowAddModal(false);
                  }}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  disabled={isInvitingUser}
                  className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold shadow-xs disabled:opacity-60"
                >
                  {isInvitingUser
                    ? 'در حال ثبت...'
                    : creationMode === 'manual'
                      ? 'تعریف دستی کاربر'
                      : 'ثبت عضو و ارسال دعوت‌نامه'}
                </button>
              </div>
            </form>
          </div>
        </ModalPortal>
      )}
      {permissionEditorUser && (
        <ModalPortal onClose={() => setPermissionEditorUser(null)} className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-slate-950/70 p-4 backdrop-blur-xs">
          <section role="dialog" aria-modal="true" aria-labelledby="member-permissions-title" dir="rtl" className="max-h-[92dvh] w-full max-w-xl space-y-4 overflow-y-auto rounded-2xl border border-[var(--habino-border)] bg-[var(--habino-surface)] p-5 text-[var(--habino-ink)] shadow-2xl">
            <header className="flex items-center justify-between gap-3 border-b border-[var(--habino-border)] pb-3">
              <div>
                <h2 id="member-permissions-title" className="text-sm font-bold">مجوزهای {permissionEditorUser.fullName}</h2>
                <p className="mt-1 text-[11px] text-[var(--habino-ink-muted)]">نقش: {ROLE_DETAILS_FA[permissionEditorUser.role]?.title.split('(')[0]}</p>
              </div>
              <button type="button" onClick={() => setPermissionEditorUser(null)} aria-label="بستن" className="rounded-lg p-1 text-[var(--habino-ink-muted)] hover:bg-[var(--habino-surface-secondary)]">
                <XCircle className="h-5 w-5" />
              </button>
            </header>
            <div className="max-h-[55dvh] space-y-2 overflow-y-auto">
              <p className="text-[10px] text-sky-700">CRM فعلاً برای همه اعضای فعال مستأجر فعال است و با این تنظیم محدود نمی‌شود.</p>
              {permissionsList.map(permission => (
                <label key={permission.id} className="flex items-start gap-2 rounded-lg px-2 py-1.5 text-xs">
                  <input
                    type="checkbox"
                    checked={permission.id === 'crm:access' || permissionDraft.includes(permission.id)}
                    disabled={permission.id === 'crm:access'}
                    onChange={event => {
                      setPermissionDraft(current => togglePermission(current, permission.id, event.target.checked));
                      setPermissionDraftCustomized(true);
                      setPermissionRiskAcknowledged(false);
                    }}
                    className="mt-0.5 accent-[var(--habino-brand)]"
                  />
                  <span>{permission.labelFa}</span>
                </label>
              ))}
            </div>
            {isRiskyPermissionSet(permissionDraft) && (
              <label role="alert" className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-[11px] leading-relaxed text-amber-900">
                <input
                  type="checkbox"
                  checked={permissionRiskAcknowledged}
                  onChange={event => setPermissionRiskAcknowledged(event.target.checked)}
                  className="mt-0.5 accent-amber-600"
                />
                <span>این مجوزها تفکیک وظایف را تضعیف می‌کنند. ریسک آن را بررسی کرده‌ام و اعطای آن را تأیید می‌کنم.</span>
              </label>
            )}
            <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--habino-border)] pt-3">
              <button
                type="button"
                onClick={() => {
                  const role = permissionEditorUser.role as EditableRoleTemplate;
                  setPermissionDraft([...getRoleTemplatePermissions(role)]);
                  setPermissionDraftCustomized(false);
                  setPermissionRiskAcknowledged(false);
                }}
                className="text-xs font-semibold text-[var(--habino-accent)] hover:underline"
              >
                بازنشانی به پیش‌فرض استاندارد نقش
              </button>
              <div className="flex gap-2">
                <button type="button" onClick={() => setPermissionEditorUser(null)} className="rounded-xl border border-[var(--habino-border)] px-4 py-2 text-xs font-bold">
                  انصراف
                </button>
                <button type="button" onClick={() => void handleSaveMemberPermissions()} disabled={permissionSaving} className="rounded-xl bg-[var(--habino-brand)] px-4 py-2 text-xs font-bold text-white disabled:opacity-60">
                  {permissionSaving ? 'در حال ذخیره...' : 'ذخیره مجوزها'}
                </button>
              </div>
            </footer>
          </section>
        </ModalPortal>
      )}
      {editingProfileUser && (
        <ModalPortal onClose={() => !isSavingProfile && setEditingProfileUser(null)} className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-slate-950/70 p-4 backdrop-blur-xs">
          <section role="dialog" aria-modal="true" aria-labelledby="edit-member-profile-title" dir="rtl" className="max-h-[92dvh] w-full max-w-md space-y-4 overflow-y-auto rounded-2xl border border-[var(--habino-border)] bg-[var(--habino-surface)] p-5 text-[var(--habino-ink)] shadow-2xl">
            <header className="flex items-center justify-between gap-3 border-b border-[var(--habino-border)] pb-3">
              <div>
                <h2 id="edit-member-profile-title" className="text-sm font-bold">ویرایش مشخصات عضو</h2>
                <p className="mt-1 text-[11px] text-[var(--habino-ink-muted)]">{editingProfileUser.email}</p>
              </div>
              <button type="button" onClick={() => !isSavingProfile && setEditingProfileUser(null)} aria-label="بستن" className="rounded-lg p-1 text-[var(--habino-ink-muted)] hover:bg-[var(--habino-surface-secondary)]">
                <XCircle className="h-5 w-5" />
              </button>
            </header>
            <form onSubmit={handleSaveProfile} className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-bold">نام و نام خانوادگی *</label>
                <input
                  type="text"
                  required
                  value={profileDraft.fullName}
                  onChange={event => setProfileDraft(current => ({ ...current, fullName: event.target.value }))}
                  className="w-full rounded-xl border border-[var(--habino-border)] bg-[var(--habino-canvas)] px-3 py-2 text-xs text-[var(--habino-ink)]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold">شماره تماس</label>
                <input
                  type="tel"
                  dir="ltr"
                  value={profileDraft.phone}
                  onChange={event => setProfileDraft(current => ({ ...current, phone: event.target.value }))}
                  className="w-full rounded-xl border border-[var(--habino-border)] bg-[var(--habino-canvas)] px-3 py-2 text-left text-xs text-[var(--habino-ink)]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold">یادداشت سازمانی</label>
                <textarea
                  rows={2}
                  value={profileDraft.notes}
                  onChange={event => setProfileDraft(current => ({ ...current, notes: event.target.value }))}
                  className="w-full rounded-xl border border-[var(--habino-border)] bg-[var(--habino-canvas)] px-3 py-2 text-xs text-[var(--habino-ink)]"
                />
              </div>
              <footer className="flex justify-end gap-2 border-t border-[var(--habino-border)] pt-3">
                <button type="button" disabled={isSavingProfile} onClick={() => setEditingProfileUser(null)} className="rounded-xl border border-[var(--habino-border)] px-4 py-2 text-xs font-bold">
                  انصراف
                </button>
                <button type="submit" disabled={isSavingProfile} className="rounded-xl bg-[var(--habino-brand)] px-4 py-2 text-xs font-bold text-white disabled:opacity-60">
                  {isSavingProfile ? 'در حال ذخیره...' : 'ذخیره تغییرات'}
                </button>
              </footer>
            </form>
          </section>
        </ModalPortal>
      )}
      {fallbackInviteLink && (
        <ModalPortal onClose={() => setFallbackInviteLink(null)} className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-slate-950/70 p-4 backdrop-blur-xs">
          <section role="dialog" aria-modal="true" aria-labelledby="fallback-invite-link-title" dir="rtl" className="w-full max-w-lg space-y-4 rounded-2xl border border-[var(--habino-border)] bg-[var(--habino-surface)] p-5 text-[var(--habino-ink)] shadow-2xl">
            <header className="flex items-center justify-between gap-3 border-b border-[var(--habino-border)] pb-3">
              <div>
                <h2 id="fallback-invite-link-title" className="text-sm font-bold">لینک امن دعوت / بازیابی ورود</h2>
                <p className="mt-1 text-[11px] text-[var(--habino-ink-muted)]">کاربر: {fallbackInviteLink.fullName}</p>
              </div>
              <button type="button" onClick={() => setFallbackInviteLink(null)} aria-label="بستن" className="rounded-lg p-1 text-[var(--habino-ink-muted)] hover:bg-[var(--habino-surface-secondary)]">
                <XCircle className="h-5 w-5" />
              </button>
            </header>
            <p className="text-xs leading-relaxed text-[var(--habino-ink-muted)]">
              ارسال ایمیل از مسیر SMTP انجام نشد. می‌توانید این لینک یک‌بارمصرف را کپی کرده و به‌صورت امن در اختیار همکار قرار دهید.
            </p>
            <input
              type="text"
              readOnly
              dir="ltr"
              value={fallbackInviteLink.link}
              onFocus={event => event.currentTarget.select()}
              className="w-full rounded-xl border border-[var(--habino-border)] bg-[var(--habino-canvas)] px-3 py-2 text-left font-mono text-[11px] text-[var(--habino-ink)]"
            />
            <footer className="flex items-center justify-end gap-2 border-t border-[var(--habino-border)] pt-3">
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(fallbackInviteLink.link).then(() => setFallbackLinkCopied(true)).catch(() => {});
                }}
                className="rounded-xl bg-[var(--habino-brand)] px-4 py-2 text-xs font-bold text-white"
              >
                {fallbackLinkCopied ? 'کپی شد ✓' : 'کپی لینک'}
              </button>
              <button type="button" onClick={() => setFallbackInviteLink(null)} className="rounded-xl border border-[var(--habino-border)] px-4 py-2 text-xs font-bold">
                بستن
              </button>
            </footer>
          </section>
        </ModalPortal>
      )}
      <ConfirmDialog
        isOpen={Boolean(userToDelete)}
        title="تایید حذف عضو سازمان"
        message={`آیا از حذف کاربر «${userToDelete?.fullName || ''}» از پایگاه داده اطمینان دارید؟`}
        confirmText="حذف کاربر"
        tone="danger"
        isLoading={isDeletingUser}
        onCancel={() => setUserToDelete(null)}
        onConfirm={confirmDeleteUser}
      />
    </div>
  );
};
