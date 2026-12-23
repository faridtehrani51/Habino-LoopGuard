import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Archive,
  ClipboardList,
  Download,
  FileText,
  Paperclip,
  Plus,
  Search,
  Send,
  Users,
  X
} from 'lucide-react';
import { useAccounting } from '../lib/store';
import { getSupabaseClient } from '../lib/supabase';
import { CrmMemberPicker, type CrmPickerUser } from './CrmMemberPicker';
import { ModalPortal } from './common/ModalPortal';
import { ConfirmDialog } from './common/ConfirmDialog';
import { ListSkeleton, TableSkeleton } from './common/SkeletonUI';

type CrmThreadType = 'direct' | 'channel' | 'conference';
type CrmDocumentType = 'invoice' | 'proforma' | 'receipt' | 'voucher' | 'contract' | 'report';
type CrmThread = {
  id: string;
  title: string;
  created_by: string;
  creator_name: string;
  assigned_to: string | null;
  assignee_name: string | null;
  has_attachments: boolean;
  is_assigned_to_me: boolean;
  thread_type: CrmThreadType;
  invoice_ref: string | null;
  channel_id: string | null;
  channel_name?: string | null;
  member_count?: number;
  member_preview?: Array<{ user_id: string; full_name: string }>;
  status: 'open' | 'in_progress' | 'resolved';
  archived_at: string | null;
  created_at: string;
  updated_at: string;
};
type CrmMessage = {
  id: string;
  author_id: string;
  body: string;
  created_at: string;
};
type CrmThreadEvent = {
  id: string;
  actor_id: string;
  event_type: 'thread_forwarded' | 'thread_report_logged' | 'member_added' | 'member_removed';
  source_message_id: string | null;
  details: Record<string, unknown>;
  created_at: string;
};
type CrmThreadFilter = 'all' | 'open' | 'assigned' | 'archived';
type CrmReportType = 'call' | 'agreement' | 'financial_followup' | 'approved' | 'rejected' | 'other';
type CrmChannel = { id: string; name: string; description: string; created_by: string };
type CrmThreadMember = {
  user_id: string;
  full_name: string;
  email: string;
  role: string;
  status: string;
  joined_at: string;
  added_by: string | null;
  last_read_at: string | null;
  is_creator: boolean;
  is_owner_oversight: boolean;
};
type CrmReferralUser = {
  user_id: string;
  full_name: string;
  email: string;
  role: string;
  status: string;
};
type CrmAttachment = {
  id: string;
  message_id: string;
  attachment_type: 'habino_doc' | 'external_file';
  doc_type: string | null;
  doc_ref: string | null;
  invoice_ref: string | null;
  doc_snapshot_json: Record<string, unknown> | null;
  doc_version: string | null;
  file_name: string | null;
  mime_type: string | null;
  file_size: number | null;
  storage_path: string | null;
  sha256: string;
  created_at: string;
};

export interface CrmInitialReference {
  tenantId: string;
  invoiceRef: string;
  documentRef: string;
  snapshot: {
    documentType: CrmDocumentType;
    invoiceNumber?: string;
    documentNumber?: string;
    date: string;
    amount: number;
    counterparty: string;
    status: string;
    version: string;
  };
}

interface TenantCrmProps {
  tenantId: string;
  initialReference?: CrmInitialReference | null;
  initialThreadId?: string | null;
  onInitialReferenceConsumed?: () => void;
  onThreadRead?: () => void;
}

const errorText = (error: { message?: string } | null | undefined, fallback: string) =>
  error?.message ? `${fallback}: ${error.message}` : fallback;

const sha256 = async (content: ArrayBuffer | string) => {
  const bytes = typeof content === 'string' ? new TextEncoder().encode(content) : content;
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
};

const downloadFile = (name: string, content: Blob) => {
  const url = URL.createObjectURL(content);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 120_000);
};

const roleLabels: Record<string, string> = {
  tenant_owner: 'مالک مستأجر',
  tenant_accountant: 'حسابدار',
  tenant_cashier: 'صندوق‌دار',
  tenant_inventory: 'انباردار',
  tenant_auditor: 'حسابرس'
};

const userStatusLabels: Record<string, string> = {
  active: 'فعال',
  disabled: 'غیرفعال',
  suspended: 'معلق'
};

const getCrmThreadIdFromPath = () => {
  if (typeof window === 'undefined') return '';
  return window.location.pathname.match(/^\/crm\/threads\/([^/]+)\/?$/)?.[1] || '';
};

const shortDateTime = (value: string) => {
  const date = new Date(value);
  const now = new Date();
  return date.toDateString() === now.toDateString()
    ? date.toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' })
    : date.toLocaleDateString('fa-IR', { month: 'numeric', day: 'numeric' });
};

export const TenantCrm: React.FC<TenantCrmProps> = ({
  tenantId,
  initialReference,
  initialThreadId,
  onInitialReferenceConsumed,
  onThreadRead
}) => {
  const {
    activeTenant,
    currentUser,
    tenantUsers,
    canMutateData,
    impersonationSession
  } = useAccounting();
  const supabase = getSupabaseClient();
  const [threads, setThreads] = useState<CrmThread[]>([]);
  const [channels, setChannels] = useState<CrmChannel[]>([]);
  const [referralUsers, setReferralUsers] = useState<CrmReferralUser[]>([]);
  const [referralUsersLoading, setReferralUsersLoading] = useState(false);
  const [referralUsersError, setReferralUsersError] = useState('');
  const referralRequestId = useRef(0);
  const [threadFilter, setThreadFilter] = useState<CrmThreadFilter>('all');
  const [threadSearch, setThreadSearch] = useState('');
  const [showThreadComposer, setShowThreadComposer] = useState(false);
  const [showChannelComposer, setShowChannelComposer] = useState(false);
  const [pendingReference, setPendingReference] = useState<CrmInitialReference | null>(initialReference || null);
  const [selectedThreadId, setSelectedThreadId] = useState(getCrmThreadIdFromPath);
  const [messages, setMessages] = useState<CrmMessage[]>([]);
  const [threadEvents, setThreadEvents] = useState<CrmThreadEvent[]>([]);
  const [attachments, setAttachments] = useState<CrmAttachment[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [threadDetailsLoading, setThreadDetailsLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [threadType, setThreadType] = useState<CrmThreadType>('direct');
  const [threadTitle, setThreadTitle] = useState('');
  const [firstMessage, setFirstMessage] = useState('');
  const [recipientIds, setRecipientIds] = useState<string[]>([]);
  const [channelId, setChannelId] = useState('');
  const [reply, setReply] = useState('');
  const [channelName, setChannelName] = useState('');
  const [channelDescription, setChannelDescription] = useState('');
  const [channelMemberIds, setChannelMemberIds] = useState<string[]>([]);
  const [selectedChannelId, setSelectedChannelId] = useState('');
  const [threadMembers, setThreadMembers] = useState<CrmThreadMember[]>([]);
  const [showMemberPanel, setShowMemberPanel] = useState(false);
  const [showAddMemberPicker, setShowAddMemberPicker] = useState(false);
  const [memberIdsToAdd, setMemberIdsToAdd] = useState<string[]>([]);
  const [confirmRemoveMemberId, setConfirmRemoveMemberId] = useState('');
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [threadDetailRefresh, setThreadDetailRefresh] = useState(0);
  const [forwardMessage, setForwardMessage] = useState<CrmMessage | null>(null);
  const [forwardRecipientIds, setForwardRecipientIds] = useState<string[]>([]);
  const [forwardNote, setForwardNote] = useState('');
  const [showForwardModal, setShowForwardModal] = useState(false);
  const [reportMessage, setReportMessage] = useState<CrmMessage | null>(null);
  const [showReportModal, setShowReportModal] = useState(false);
  const [reportType, setReportType] = useState<CrmReportType>('call');
  const [reportSummary, setReportSummary] = useState('');
  const [reportStatus, setReportStatus] = useState<CrmThread['status'] | ''>('');
  const canWrite = canMutateData('create').allowed && impersonationSession?.readOnly !== true;
  const isPlatformUser = currentUser?.role === 'super_admin' || currentUser?.role === 'hubino_support';
  const isTenantMember = Boolean(
    currentUser &&
    !isPlatformUser &&
    tenantId !== 'all' &&
    activeTenant?.id === tenantId &&
    currentUser.tenantId === tenantId
  );
  const selectedThread = threads.find(thread => thread.id === selectedThreadId) || null;
  const visibleThreads = threads.filter(thread => {
    const matchesSearch = thread.title.toLocaleLowerCase().includes(threadSearch.trim().toLocaleLowerCase());
    const matchesChannel = !selectedChannelId || thread.channel_id === selectedChannelId;
    const matchesFilter = threadFilter === 'archived'
      ? Boolean(thread.archived_at)
      : !thread.archived_at && (
        threadFilter === 'all' ||
        (threadFilter === 'open' && thread.status === 'open') ||
        (threadFilter === 'assigned' && thread.is_assigned_to_me)
      );
    return matchesSearch && matchesChannel && matchesFilter;
  });
  const timelineItems = useMemo(() => [
    ...messages.map(message => ({ kind: 'message' as const, id: message.id, createdAt: message.created_at, message })),
    ...threadEvents.map(threadEvent => ({ kind: 'event' as const, id: threadEvent.id, createdAt: threadEvent.created_at, threadEvent }))
  ].sort((left, right) => Date.parse(left.createdAt) - Date.parse(right.createdAt)), [messages, threadEvents]);
  const selectableReferralUsers = referralUsers.filter(user => user.user_id !== currentUser?.id);
  const canManageSelectedThread = Boolean(
    selectedThread &&
    canWrite &&
    (currentUser?.role === 'tenant_owner' || selectedThread.created_by === currentUser?.id)
  );

  const logDenied = useCallback(async (resourceType: 'crm_thread' | 'crm_channel' | 'habino_doc', resourceId: string) => {
    const { error: logError } = await supabase.rpc('crm_log_failed_access', {
      p_tenant_id: tenantId,
      p_resource_type: resourceType,
      p_resource_id: resourceId
    });
    if (logError) setError(`ثبت تلاش ناموفق دسترسی نیز انجام نشد: ${logError.message}`);
  }, [supabase, tenantId]);

  const requiredDocType = pendingReference?.tenantId === tenantId
    ? pendingReference.snapshot.documentType
    : selectedThread?.invoice_ref ? 'invoice' : null;

  const openThread = useCallback((threadId: string) => {
    if (typeof window !== 'undefined') {
      const path = `/crm/threads/${encodeURIComponent(threadId)}`;
      if (window.location.pathname !== path) {
        window.history.pushState({ crmDetail: true }, '', path);
      }
    }
    setSelectedThreadId(threadId);
  }, []);

  const returnToThreadList = useCallback(() => {
    if (typeof window !== 'undefined' && getCrmThreadIdFromPath()) {
      if (window.history.state?.crmDetail) {
        window.history.back();
      } else {
        window.history.replaceState({ crmList: true }, '', '/crm');
        setSelectedThreadId('');
      }
      return;
    }
    setSelectedThreadId('');
  }, []);

  useEffect(() => {
    if (!window.location.pathname.match(/^\/crm(?:\/|$)/)) {
      window.history.pushState({ crmList: true }, '', '/crm');
    }
    const syncThreadRoute = () => setSelectedThreadId(getCrmThreadIdFromPath());
    window.addEventListener('popstate', syncThreadRoute);
    return () => window.removeEventListener('popstate', syncThreadRoute);
  }, []);
  const refreshReferralUsers = useCallback(async () => {
    const requestId = ++referralRequestId.current;
    if (!isTenantMember) {
      setReferralUsers([]);
      setReferralUsersError('');
      setReferralUsersLoading(false);
      return;
    }

    setReferralUsersLoading(true);
    setReferralUsersError('');
    const { data, error: requestError } = await supabase.rpc('crm_list_referral_users', {
      p_tenant_id: tenantId,
      p_doc_type: requiredDocType
    });
    if (requestId !== referralRequestId.current) return;
    if (requestError) {
      setReferralUsers([]);
      setReferralUsersError(errorText(requestError, 'به‌روزرسانی فهرست کاربران مجاز ناموفق بود'));
    } else {
      setReferralUsers((data || []) as CrmReferralUser[]);
    }
    setReferralUsersLoading(false);
  }, [isTenantMember, requiredDocType, supabase, tenantId]);

  useEffect(() => {
    void refreshReferralUsers();
    const intervalId = window.setInterval(() => void refreshReferralUsers(), 30_000);
    window.addEventListener('focus', refreshReferralUsers);
    return () => {
      referralRequestId.current += 1;
      window.clearInterval(intervalId);
      window.removeEventListener('focus', refreshReferralUsers);
    };
  }, [refreshReferralUsers, tenantUsers]);

  useEffect(() => {
    const eligibleIds = new Set(referralUsers.map(user => user.user_id));
    setRecipientIds(current => current.filter(userId => eligibleIds.has(userId)));
    setForwardRecipientIds(current => current.filter(userId => eligibleIds.has(userId)));
  }, [referralUsers]);

  const loadWorkspace = useCallback(async () => {
    if (!isTenantMember) {
      setThreads([]);
      setChannels([]);
      setSelectedThreadId('');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    const [threadResult, channelResult] = await Promise.all([
      supabase.rpc('crm_list_thread_summaries', {
        p_tenant_id: tenantId,
        p_include_archived: threadFilter === 'archived'
      }),
      supabase
        .from('crm_channels')
        .select('id, name, description, created_by')
        .eq('tenant_id', tenantId)
        .is('archived_at', null)
        .order('name', { ascending: true })
    ]);
    if (threadResult.error || channelResult.error) {
      const requestError = threadResult.error || channelResult.error;
      if (requestError?.code === '42501') await logDenied('crm_thread', 'workspace');
      setError(errorText(requestError, 'بارگذاری CRM ناموفق بود'));
      setThreads([]);
      setChannels([]);
      setLoading(false);
      return;
    }
    const nextThreads = (threadResult.data || []) as CrmThread[];
    setThreads(nextThreads);
    setChannels((channelResult.data || []) as CrmChannel[]);
    setSelectedThreadId(current =>
      current && nextThreads.some(thread => thread.id === current) ? current : ''
    );
    setLoading(false);
  }, [isTenantMember, logDenied, supabase, tenantId, threadFilter]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  useEffect(() => {
    if (initialThreadId && threads.some(thread => thread.id === initialThreadId)) {
      openThread(initialThreadId);
    }
  }, [initialThreadId, openThread, threads]);

  useEffect(() => {
    if (loading || !selectedThreadId || threads.some(thread => thread.id === selectedThreadId)) return;
    setSelectedThreadId('');
    if (getCrmThreadIdFromPath()) {
      window.history.replaceState({ crmList: true }, '', '/crm');
    }
  }, [loading, selectedThreadId, threads]);

  useEffect(() => {
    if (!initialReference || initialReference.tenantId !== tenantId) return;
    setPendingReference(initialReference);
    setThreadType('direct');
    setThreadTitle(`پیگیری ${initialReference.snapshot.documentType === 'invoice' ? 'فاکتور' : 'سند'} ${initialReference.snapshot.invoiceNumber || initialReference.snapshot.documentNumber || ''}`.trim());
    setFirstMessage('');
    setNotice('مرجع فاکتور برای پیوست به پروندهٔ جدید آماده است.');
    setShowThreadComposer(true);
    setShowChannelComposer(false);
    onInitialReferenceConsumed?.();
  }, [initialReference, onInitialReferenceConsumed, tenantId]);

  useEffect(() => {
    let active = true;
    const loadThreadDetails = async () => {
      if (!selectedThreadId || !isTenantMember) {
        setMessages([]);
        setThreadEvents([]);
        setAttachments([]);
        setThreadDetailsLoading(false);
        return;
      }
      setThreadDetailsLoading(true);
      const [messageResult, eventResult, attachmentResult, memberResult] = await Promise.all([
        supabase
          .from('crm_messages')
          .select('id, author_id, body, created_at')
          .eq('tenant_id', tenantId)
          .eq('thread_id', selectedThreadId)
          .order('created_at', { ascending: true }),
        supabase
          .from('crm_thread_events')
          .select('id, actor_id, event_type, source_message_id, details, created_at')
          .eq('tenant_id', tenantId)
          .eq('thread_id', selectedThreadId)
          .order('created_at', { ascending: true }),
        supabase.rpc('crm_list_safe_attachments', {
          p_tenant_id: tenantId,
          p_thread_id: selectedThreadId
        }),
        supabase.rpc('crm_list_thread_members', {
          p_tenant_id: tenantId,
          p_thread_id: selectedThreadId
        })
      ]);
      if (!active) return;
      const requestError = messageResult.error || eventResult.error || attachmentResult.error || memberResult.error;
      if (requestError) {
        if (requestError.code === '42501') await logDenied('crm_thread', selectedThreadId);
        if (active) {
          setError(errorText(requestError, 'دریافت پرونده ناموفق بود'));
          setThreadDetailsLoading(false);
        }
        return;
      }
      setMessages((messageResult.data || []) as CrmMessage[]);
      setThreadEvents((eventResult.data || []) as CrmThreadEvent[]);
      setAttachments((attachmentResult.data || []) as CrmAttachment[]);
      setThreadMembers((memberResult.data || []) as CrmThreadMember[]);
      if (impersonationSession?.readOnly) {
        setThreadDetailsLoading(false);
        return;
      }
      const { error: readError } = await supabase.rpc('crm_mark_thread_read', {
        p_tenant_id: tenantId,
        p_thread_id: selectedThreadId
      });
      if (readError) {
        setError(errorText(readError, 'علامت‌گذاری پیام‌ها به‌عنوان خوانده‌شده ناموفق بود'));
        setThreadDetailsLoading(false);
        return;
      }
      setThreadDetailsLoading(false);
      onThreadRead?.();
    };
    void loadThreadDetails();
    return () => { active = false; };
  }, [impersonationSession?.readOnly, isTenantMember, logDenied, onThreadRead, selectedThreadId, supabase, threadDetailRefresh, tenantId]);

  const createChannel = async (event: React.FormEvent) => {
    event.preventDefault();
    const name = channelName.trim();
    if (!name || !currentUser || !canWrite) return;
    if (channelMemberIds.length === 0) {
      setError('برای کانال خصوصی دست‌کم یک عضو را انتخاب کنید.');
      return;
    }
    setSending(true);
    setError('');
    const { data, error: insertError } = await supabase.rpc('crm_create_channel_atomic', {
      p_tenant_id: tenantId,
      p_name: name,
      p_description: channelDescription.trim(),
      p_member_ids: channelMemberIds
    });
    if (insertError) {
      setError(errorText(insertError, 'ساخت کانال ناموفق بود'));
    } else {
      const channelIdCreated = data as string | null;
      setChannelName('');
      setChannelDescription('');
      setChannelMemberIds([]);
      setShowChannelComposer(false);
      setNotice(channelIdCreated ? 'کانال داخلی خصوصی ساخته شد.' : 'کانال داخلی ساخته شد.');
      await loadWorkspace();
    }
    setSending(false);
  };

  const createThread = async (event: React.FormEvent) => {
    event.preventDefault();
    const title = threadTitle.trim();
    const body = firstMessage.trim();
    if (!title || !body || !currentUser || !canWrite) return;
    if (threadType === 'channel' && !channelId) {
      setError('برای گفت‌وگوی کانالی، یک کانال را انتخاب کنید.');
      return;
    }
    if (threadType === 'conference' && recipientIds.length === 0) {
      setError('برای اتاق کنفرانس دست‌کم یک عضو را انتخاب کنید.');
      return;
    }
    if (threadType === 'direct' && recipientIds.length === 0) {
      setError('برای ارجاع مستقیم دست‌کم یک عضو را انتخاب کنید.');
      return;
    }
    if (recipientIds.some(userId => !referralUsers.some(user => user.user_id === userId))) {
      setError('دسترسی یکی از کاربران انتخاب‌شده تغییر کرده است؛ فهرست را تازه‌سازی و دوباره انتخاب کنید.');
      await refreshReferralUsers();
      return;
    }
    setSending(true);
    setError('');
    setNotice('');
    const reference = pendingReference?.tenantId === tenantId ? pendingReference : null;
    const { data: threadId, error: threadError } = await supabase.rpc('crm_create_thread_atomic', {
      p_tenant_id: tenantId,
      p_thread_type: threadType,
      p_title: title,
      p_channel_id: threadType === 'channel' ? channelId : null,
      p_invoice_ref: reference?.snapshot.documentType === 'invoice' ? reference.invoiceRef : null,
      p_recipient_ids: threadType === 'channel' ? [] : recipientIds,
      p_first_message: body
    });
    if (threadError || !threadId) {
      if (threadError?.code === '42501') await logDenied('crm_thread', 'new');
      setError(errorText(threadError, 'ساخت اتمیک پرونده ناموفق بود'));
      setSending(false);
      return;
    }
    const threadIdValue = threadId as string;
    const { data: messageRows, error: messageLookupError } = await supabase
      .from('crm_messages')
      .select('id')
      .eq('tenant_id', tenantId)
      .eq('thread_id', threadIdValue)
      .order('created_at', { ascending: true })
      .limit(1);
    const message = messageRows?.[0];
    if (messageLookupError || !message) {
      setError(errorText(messageLookupError, 'پرونده اتمیک ساخته شد اما پیام آغازین پیدا نشد'));
      setSending(false);
      await loadWorkspace();
      return;
    }
    if (reference) {
      const snapshotJson = JSON.stringify(reference.snapshot);
      const docHash = await sha256(snapshotJson);
      const { error: attachmentError } = await supabase.rpc('crm_add_attachment', {
        p_tenant_id: tenantId,
        p_thread_id: threadIdValue,
        p_message_id: message.id,
        p_attachment_type: 'habino_doc',
        p_doc_type: reference.snapshot.documentType,
        p_doc_ref: reference.documentRef,
        p_invoice_ref: reference.snapshot.documentType === 'invoice' ? reference.invoiceRef : null,
        p_doc_snapshot_json: reference.snapshot,
        p_doc_version: reference.snapshot.version,
        p_file_name: null,
        p_mime_type: null,
        p_file_size: null,
        p_storage_path: null,
        p_sha256: docHash
      });
      if (attachmentError) {
        setError(errorText(attachmentError, 'پرونده و پیام ذخیره شدند، اما ارجاع سند ثبت نشد'));
        setSending(false);
        await loadWorkspace();
        return;
      }
    }

    if (reference) setPendingReference(null);
    setThreadTitle('');
    setFirstMessage('');
    setRecipientIds([]);
    setChannelId('');
    setShowThreadComposer(false);
    setSelectedThreadId(threadIdValue);
    setNotice('پرونده و پیام با موفقیت ثبت شد.');
    await loadWorkspace();
    setSelectedThreadId(threadIdValue);
    setSending(false);
  };

  const sendReply = async (event: React.FormEvent) => {
    event.preventDefault();
    const body = reply.trim();
    if (!selectedThread || !body || !currentUser || !canWrite) return;
    setSending(true);
    setError('');
    const { error: insertError } = await supabase.from('crm_messages').insert({
      tenant_id: tenantId,
      thread_id: selectedThread.id,
      body
    });
    if (insertError) {
      if (insertError.code === '42501') await logDenied('crm_thread', selectedThread.id);
      setError(errorText(insertError, 'ارسال پاسخ ناموفق بود'));
    } else {
      setReply('');
      setNotice('پاسخ ارسال شد.');
      await loadWorkspace();
      setThreadDetailRefresh(current => current + 1);
    }
    setSending(false);
  };

  const forwardReceivedMessage = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedThread || !forwardMessage || !canWrite || forwardRecipientIds.length === 0) return;
    if (forwardRecipientIds.some(userId => !selectableReferralUsers.some(user => user.user_id === userId))) {
      setError('دسترسی یکی از کاربران انتخاب‌شده تغییر کرده است؛ فهرست را تازه‌سازی و دوباره انتخاب کنید.');
      await refreshReferralUsers();
      return;
    }

    setSending(true);
    setError('');
    setNotice('');
    const { error: forwardError } = await supabase.rpc('crm_forward_message', {
      p_tenant_id: tenantId,
      p_thread_id: selectedThread.id,
      p_message_id: forwardMessage.id,
      p_recipient_ids: forwardRecipientIds,
      p_note: forwardNote.trim() || null
    });
    if (forwardError) {
      if (forwardError.code === '42501') await logDenied('crm_thread', selectedThread.id);
      setError(errorText(forwardError, 'ارجاع پیام ناموفق بود'));
    } else {
      setForwardMessage(null);
      setShowForwardModal(false);
      setForwardRecipientIds([]);
      setForwardNote('');
      setNotice('پیام به اعضای انتخاب‌شده ارجاع شد و رویداد آن در ممیزی ثبت شد.');
      await loadWorkspace();
      setThreadDetailRefresh(current => current + 1);
    }
    setSending(false);
  };

  const logReceivedMessageReport = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedThread || !reportMessage || !canWrite || !reportSummary.trim()) return;

    setSending(true);
    setError('');
    setNotice('');
    const { error: reportError } = await supabase.rpc('crm_log_thread_report', {
      p_tenant_id: tenantId,
      p_thread_id: selectedThread.id,
      p_message_id: reportMessage.id,
      p_report_type: reportType,
      p_summary: reportSummary.trim(),
      p_status: reportStatus || null
    });
    if (reportError) {
      if (reportError.code === '42501') await logDenied('crm_thread', selectedThread.id);
      setError(errorText(reportError, 'ثبت گزارش ناموفق بود'));
    } else {
      setReportMessage(null);
      setShowReportModal(false);
      setReportSummary('');
      setReportStatus('');
      setNotice('گزارش فعالیت در تایم‌لاین و لاگ ممیزی مالک ثبت شد.');
      await loadWorkspace();
      setThreadDetailRefresh(current => current + 1);
    }
    setSending(false);
  };

  const addSelectedThreadMembers = async () => {
    if (!selectedThread || !canWrite || memberIdsToAdd.length === 0) return;
    setSending(true);
    setError('');
    const rpcName = selectedThread.thread_type === 'channel'
      ? 'crm_add_channel_members'
      : 'crm_add_thread_members';
    const { error: addError } = await supabase.rpc(rpcName, selectedThread.thread_type === 'channel'
      ? {
          p_tenant_id: tenantId,
          p_channel_id: selectedThread.channel_id,
          p_user_ids: memberIdsToAdd
        }
      : {
          p_tenant_id: tenantId,
          p_thread_id: selectedThread.id,
          p_user_ids: memberIdsToAdd
        });
    if (addError) {
      setError(errorText(addError, 'افزودن عضو ناموفق بود'));
    } else {
      setMemberIdsToAdd([]);
      setShowAddMemberPicker(false);
      setNotice('عضوهای انتخاب‌شده افزوده شدند و رویداد ممیزی ثبت شد.');
      setThreadDetailRefresh(current => current + 1);
      await loadWorkspace();
    }
    setSending(false);
  };

  const removeThreadMember = async (memberId: string) => {
    if (!selectedThread || !memberId) return;
    setSending(true);
    setError('');
    const rpcName = selectedThread.thread_type === 'channel'
      ? 'crm_remove_channel_member'
      : 'crm_remove_thread_member';
    const { error: removeError } = await supabase.rpc(rpcName, selectedThread.thread_type === 'channel'
      ? {
          p_tenant_id: tenantId,
          p_channel_id: selectedThread.channel_id,
          p_user_id: memberId
        }
      : {
          p_tenant_id: tenantId,
          p_thread_id: selectedThread.id,
          p_user_id: memberId
        });
    if (removeError) {
      setError(errorText(removeError, 'حذف عضو ناموفق بود'));
    } else {
      setNotice(memberId === currentUser?.id ? 'شما از گفت‌وگو خارج شدید.' : 'عضو حذف شد و رویداد ممیزی ثبت شد.');
      setConfirmRemoveMemberId('');
      setConfirmLeave(false);
      setThreadDetailRefresh(current => current + 1);
      await loadWorkspace();
      if (memberId === currentUser?.id) returnToThreadList();
    }
    setSending(false);
  };

  const archiveThread = async () => {
    if (!selectedThread || !canManageSelectedThread) return;
    const restoring = Boolean(selectedThread.archived_at);
    const { error: updateError } = await supabase
      .from('crm_threads')
      .update({ archived_at: restoring ? null : new Date().toISOString() })
      .eq('tenant_id', tenantId)
      .eq('id', selectedThread.id);
    if (updateError) {
      setError(errorText(updateError, restoring ? 'بازیابی پرونده ناموفق بود' : 'بایگانی پرونده ناموفق بود'));
      return;
    }
    returnToThreadList();
    setNotice(restoring ? 'پرونده از بایگانی بازیابی شد.' : 'پرونده بدون حذف سوابق بایگانی شد.');
    await loadWorkspace();
  };

  const changeThreadStatus = async (status: CrmThread['status']) => {
    if (!selectedThread || selectedThread.archived_at || !canManageSelectedThread) return;
    const { error: updateError } = await supabase
      .from('crm_threads')
      .update({ status })
      .eq('tenant_id', tenantId)
      .eq('id', selectedThread.id);
    if (updateError) {
      setError(errorText(updateError, 'تغییر وضعیت پرونده ناموفق بود'));
      return;
    }
    await loadWorkspace();
  };

  const uploadExternalFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !selectedThread || !currentUser || !canWrite) return;
    if (file.size < 1 || file.size > 15 * 1024 * 1024) {
      setError('حداکثر اندازهٔ پیوست خارجی ۱۵ مگابایت است.');
      return;
    }
    setUploadingFile(true);
    setError('');
    const fileHash = await sha256(await file.arrayBuffer());
    const storagePath = `${tenantId}/${fileHash}`;
    const { error: uploadError } = await supabase.storage
      .from('crm-attachments')
      .upload(storagePath, file, { upsert: false, contentType: file.type || 'application/octet-stream' });
    if (uploadError && uploadError.statusCode !== '409') {
      setError(errorText(uploadError, 'بارگذاری فایل خارجی ناموفق بود'));
      setUploadingFile(false);
      return;
    }
    const { data: message, error: messageError } = await supabase
      .from('crm_messages')
      .insert({
        tenant_id: tenantId,
        thread_id: selectedThread.id,
        body: `پیوست شد: ${file.name}`
      })
      .select('id')
      .single();
    if (messageError || !message) {
      setError(errorText(messageError, 'فایل بارگذاری شد اما پیام پیوست ساخته نشد'));
      setUploadingFile(false);
      return;
    }
    const safeName = file.name.replace(/[\\/:*?"<>|]/g, '-').slice(0, 255);
    const { error: attachmentError } = await supabase.rpc('crm_add_attachment', {
      p_tenant_id: tenantId,
      p_thread_id: selectedThread.id,
      p_message_id: message.id,
      p_attachment_type: 'external_file',
      p_doc_type: null,
      p_doc_ref: null,
      p_invoice_ref: null,
      p_doc_snapshot_json: null,
      p_doc_version: null,
      p_file_name: safeName,
      p_mime_type: file.type || 'application/octet-stream',
      p_file_size: file.size,
      p_storage_path: storagePath,
      p_sha256: fileHash
    });
    if (attachmentError) {
      setError(errorText(attachmentError, 'فایل بارگذاری شد اما فرادادهٔ پیوست ثبت نشد'));
    } else {
      setNotice('پیوست خارجی با هش محتوا ثبت شد.');
      await loadWorkspace();
      setThreadDetailRefresh(current => current + 1);
    }
    setUploadingFile(false);
  };

  const requestDocumentAccess = async (attachment: CrmAttachment) => {
    if (!selectedThread) return;
    const { error: requestError } = await supabase.rpc('crm_log_document_access_request', {
      p_tenant_id: tenantId,
      p_thread_id: selectedThread.id,
      p_attachment_id: attachment.id
    });
    if (requestError) {
      setError(errorText(requestError, 'ثبت درخواست دسترسی ناموفق بود'));
      return;
    }
    setNotice('درخواست دسترسی ثبت شد و برای مالک در گزارش فعالیت مستأجر قابل مشاهده است.');
  };

  const downloadAttachment = async (attachment: CrmAttachment) => {
    if (!attachment.storage_path) return;
    const { data, error: downloadError } = await supabase.storage
      .from('crm-attachments')
      .download(attachment.storage_path);
    if (downloadError || !data) {
      if (downloadError?.statusCode === '403') await logDenied('crm_thread', selectedThreadId);
      setError(errorText(downloadError, 'دریافت پیوست ناموفق بود'));
      return;
    }
    downloadFile(attachment.file_name || 'crm-attachment', data);
  };

  if (!isTenantMember) {
    return <p role="alert" className="m-4 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">CRM فقط برای اعضای فعال همان مستأجر قابل دسترسی است.</p>;
  }

  return (
    <section dir="rtl" data-testid="tenant-crm" className="space-y-4 p-4 sm:p-6">
      {pendingReference?.tenantId === tenantId && (
        <div className="flex items-start gap-2 rounded-xl border border-sky-200 bg-sky-50 p-3 text-xs text-sky-900">
          <FileText className="mt-0.5 h-4 w-4 shrink-0" />
          <p>ارجاع آماده از پیش‌نمایش سند {pendingReference.snapshot.invoiceNumber || pendingReference.snapshot.documentNumber || ''} است؛ مشخصات در snapshot همان لحظه ثبت می‌شوند.</p>
        </div>
      )}
      {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">{error}</p>}
      {notice && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">{notice}</p>}

      {selectedThread ? (
        <main data-testid="crm-thread-detail" className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <header className="space-y-4 border-b border-slate-100 p-4">
            <button type="button" onClick={returnToThreadList} className="inline-flex items-center gap-2 text-xs font-semibold text-slate-600 hover:text-slate-950">
              <ArrowRight className="h-4 w-4" /> بازگشت به فهرست پرونده‌ها
            </button>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h1 className="text-lg font-bold text-slate-950">{selectedThread.title}</h1>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <span className="text-[11px] text-[var(--habino-ink-muted)]">
                    {selectedThread.thread_type === 'channel'
                      ? `کانال داخلی · ${selectedThread.channel_name || 'خصوصی'}`
                      : selectedThread.thread_type === 'conference'
                        ? 'اتاق کنفرانس خصوصی'
                        : 'ارجاع مستقیم'}
                  </span>
                  <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${selectedThread.status === 'resolved' ? 'bg-emerald-50 text-emerald-800' : selectedThread.status === 'in_progress' ? 'bg-amber-50 text-amber-800' : 'bg-slate-100 text-slate-700'}`}>
                    {selectedThread.status === 'resolved' ? 'حل‌شده' : selectedThread.status === 'in_progress' ? 'در پیگیری' : 'باز'}
                  </span>
                  {selectedThread.invoice_ref && <span className="text-[11px] text-slate-500">مرجع فاکتور: <code dir="ltr">{selectedThread.invoice_ref}</code></span>}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowMemberPanel(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--habino-card-border)] px-3.5 py-2 text-xs font-semibold text-[var(--habino-ink-body)] hover:bg-[var(--habino-surface-hover)]"
                >
                  <Users className="h-3.5 w-3.5" /> اعضا ({threadMembers.length})
                </button>
                <select aria-label="وضعیت پرونده" value={selectedThread.status} disabled={!canManageSelectedThread || Boolean(selectedThread.archived_at)} onChange={event => void changeThreadStatus(event.target.value as CrmThread['status'])} className="rounded-lg border border-slate-200 px-2 py-1.5 text-xs">
                  <option value="open">باز</option>
                  <option value="in_progress">در پیگیری</option>
                  <option value="resolved">حل‌شده</option>
                </select>
                <button type="button" disabled={!canManageSelectedThread} onClick={() => void archiveThread()} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 disabled:opacity-50">
                  <Archive className="h-3.5 w-3.5" /> {selectedThread.archived_at ? 'بازیابی' : 'بایگانی'}
                </button>
              </div>
            </div>
          </header>

          <div className="max-h-[60vh] min-h-[300px] space-y-3 overflow-y-auto p-4 sm:p-6">
            {threadDetailsLoading ? <ListSkeleton rows={3} className="p-0" label="در حال دریافت پیام‌ها و رخدادهای پرونده..." /> : (
            <>
            {timelineItems.map(item => {
              if (item.kind === 'event') {
                const event = item.threadEvent;
                const sourceMessage = messages.find(message => message.id === event.source_message_id);
                const actorName = tenantUsers.find(user => user.id === event.actor_id)?.fullName || event.actor_id;
                if (event.event_type === 'member_added' || event.event_type === 'member_removed') {
                  const memberId = typeof event.details.user_id === 'string' ? event.details.user_id : '';
                  const memberName = tenantUsers.find(user => user.id === memberId)?.fullName || referralUsers.find(user => user.user_id === memberId)?.full_name || 'عضو';
                  return (
                    <article key={event.id} className="mx-auto max-w-2xl rounded-xl border border-[var(--habino-card-border)] bg-[var(--habino-surface-secondary)] p-3 text-xs text-[var(--habino-ink-body)]">
                      <p>{event.event_type === 'member_added' ? `عضو «${memberName}» افزوده شد` : `عضو «${memberName}» حذف شد`} توسط {actorName}</p>
                      <time className="mt-1 block text-[10px] text-[var(--habino-ink-muted)]">{new Date(event.created_at).toLocaleString('fa-IR')}</time>
                    </article>
                  );
                }
                if (event.event_type === 'thread_forwarded') {
                  const rawRecipients = event.details.recipient_ids;
                  const ids = Array.isArray(rawRecipients) ? rawRecipients.filter((id): id is string => typeof id === 'string') : [];
                  const names = ids.map(id => tenantUsers.find(user => user.id === id)?.fullName || referralUsers.find(user => user.user_id === id)?.full_name || id);
                  return (
                    <article key={event.id} className="mx-auto max-w-2xl rounded-xl border border-sky-100 bg-sky-50/60 p-3 text-xs">
                      <p className="font-semibold text-sky-950">ارجاع‌شده به {names.join('، ') || 'اعضای انتخاب‌شده'} توسط {actorName}</p>
                      {typeof event.details.note === 'string' && event.details.note && <p className="mt-1 whitespace-pre-wrap text-slate-700">{event.details.note}</p>}
                      {sourceMessage && <p className="mt-1 truncate text-slate-500">پیام ارجاع‌شده: {sourceMessage.body}</p>}
                      <time className="mt-2 block text-[10px] text-slate-500">{new Date(event.created_at).toLocaleString('fa-IR')}</time>
                    </article>
                  );
                }
                const reportLabels: Record<CrmReportType, string> = {
                  call: 'تماس تلفنی',
                  agreement: 'توافق',
                  financial_followup: 'پیگیری مالی',
                  approved: 'تأیید',
                  rejected: 'رد',
                  other: 'سایر اقدامات'
                };
                const reportKind = typeof event.details.report_type === 'string' && event.details.report_type in reportLabels
                  ? event.details.report_type as CrmReportType
                  : 'other';
                return (
                  <article key={event.id} className="mx-auto max-w-2xl rounded-xl border border-violet-100 bg-violet-50/50 p-3 text-xs">
                    <p className="flex items-center gap-2 font-semibold text-violet-950"><ClipboardList className="h-4 w-4" /> گزارش {reportLabels[reportKind]} · ثبت‌شده توسط {actorName}</p>
                    <p className="mt-2 whitespace-pre-wrap text-slate-800">{String(event.details.summary || '')}</p>
                    {sourceMessage && <p className="mt-1 truncate text-slate-500">مرتبط با پیام: {sourceMessage.body}</p>}
                    <div className="mt-2 flex items-center justify-between gap-3 text-[10px] text-slate-500">
                      <time>{new Date(event.created_at).toLocaleString('fa-IR')}</time>
                      {typeof event.details.status === 'string' && <span>وضعیت: {event.details.status === 'resolved' ? 'حل‌شده' : event.details.status === 'in_progress' ? 'در پیگیری' : 'باز'}</span>}
                    </div>
                  </article>
                );
              }

              const { message } = item;
              const incoming = message.author_id !== currentUser?.id;
              return (
                <article key={message.id} className={`mx-auto max-w-3xl rounded-xl border p-3 ${incoming ? 'border-slate-200 bg-white' : 'border-indigo-100 bg-indigo-50/40'}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-500">
                    <strong className="text-slate-700">{tenantUsers.find(user => user.id === message.author_id)?.fullName || message.author_id}</strong>
                    <time>{new Date(message.created_at).toLocaleString('fa-IR')}</time>
                  </div>
                  <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-7 text-slate-800">{message.body}</p>
                  {attachments.filter(attachment => attachment.message_id === message.id).map(attachment => {
                    const restricted = attachment.doc_snapshot_json?.restricted === true;
                    return (
                      <div key={attachment.id} className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
                        {attachment.attachment_type === 'habino_doc' ? (
                          <>
                            <p className="font-bold text-slate-800">ارجاع سند تولیدی هابینو · {attachment.doc_type}</p>
                            {restricted ? (
                              <>
                                <p className="mt-1 text-slate-600">نمایش جزئیات سند محدود است؛ فقط نوع سند و مرجع مجاز نمایش داده می‌شود.</p>
                                <button type="button" onClick={() => void requestDocumentAccess(attachment)} className="mt-2 rounded-lg border border-sky-300 px-2 py-1 font-semibold text-sky-800">درخواست دسترسی به سند</button>
                              </>
                            ) : (
                              <dl className="mt-2 grid grid-cols-2 gap-2 text-[11px] text-slate-600">
                                <dt>شماره</dt><dd>{String(attachment.doc_snapshot_json?.invoiceNumber || attachment.doc_snapshot_json?.documentNumber || '—')}</dd>
                                <dt>تاریخ</dt><dd>{String(attachment.doc_snapshot_json?.date || '—')}</dd>
                                <dt>مبلغ</dt><dd>{typeof attachment.doc_snapshot_json?.amount === 'number' ? attachment.doc_snapshot_json.amount.toLocaleString('fa-IR') : '—'}</dd>
                                <dt>طرف حساب</dt><dd>{String(attachment.doc_snapshot_json?.counterparty || '—')}</dd>
                                <dt>وضعیت</dt><dd>{String(attachment.doc_snapshot_json?.status || '—')}</dd>
                                <dt>نسخه</dt><dd>{attachment.doc_version || '—'}</dd>
                              </dl>
                            )}
                          </>
                        ) : (
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="break-all font-semibold">{attachment.file_name} · {(attachment.file_size || 0).toLocaleString('fa-IR')} بایت</span>
                            <button type="button" onClick={() => void downloadAttachment(attachment)} className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-2 py-1 text-white"><Download className="h-3 w-3" /> دریافت فایل</button>
                          </div>
                        )}
                        <p className="mt-2 break-all font-mono text-[9px] text-slate-400">SHA-256: {attachment.sha256}</p>
                      </div>
                    );
                  })}
                  {incoming && canWrite && !selectedThread.archived_at && (
                    <div className="mt-3 flex flex-wrap gap-2 border-t border-slate-100 pt-2">
                      <button type="button" onClick={() => {
                        setForwardMessage(message);
                        setShowForwardModal(true);
                        setForwardRecipientIds([]);
                        setForwardNote('');
                        void refreshReferralUsers();
                      }} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50">
                        <ArrowLeft className="h-3.5 w-3.5" /> ارجاع
                      </button>
                      <button type="button" onClick={() => {
                        setReportMessage(message);
                        setShowReportModal(true);
                        setReportType('call');
                        setReportSummary('');
                        setReportStatus('');
                      }} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50">
                        <ClipboardList className="h-3.5 w-3.5" /> ثبت گزارش
                      </button>
                    </div>
                  )}
                </article>
              );
            })}
            {timelineItems.length === 0 && <p className="py-12 text-center text-sm text-slate-500">هنوز پیامی در این پرونده ثبت نشده است.</p>}
            </>
            )}
          </div>

          <form onSubmit={sendReply} className="space-y-2 border-t border-slate-100 bg-white p-4">
            <label htmlFor="crm-reply" className="text-xs font-semibold text-slate-700">پاسخ</label>
            <textarea id="crm-reply" value={reply} onChange={event => setReply(event.target.value)} disabled={Boolean(selectedThread.archived_at)} rows={3} maxLength={4000} className="w-full rounded-xl border border-slate-200 p-3 text-sm disabled:bg-slate-50" />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button type="submit" disabled={!canWrite || Boolean(selectedThread.archived_at) || sending || !reply.trim()} className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-3 py-2 text-xs font-bold text-white disabled:opacity-50"><Send className="h-3.5 w-3.5" /> ارسال پاسخ</button>
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700">
                <FileText className="h-3.5 w-3.5" /> پیوست فایل خارجی
                <input type="file" className="sr-only" onChange={event => void uploadExternalFile(event)} disabled={!canWrite || Boolean(selectedThread.archived_at) || uploadingFile} />
              </label>
            </div>
            {uploadingFile && <p role="status" className="text-xs text-slate-500">در حال هش‌گیری و بارگذاری فایل…</p>}
          </form>
        </main>
      ) : (
        <section data-testid="crm-thread-list" className="mx-auto max-w-5xl space-y-4">
          <header className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-xl font-bold text-slate-950">پرونده‌ها و پیام‌ها</h1>
              <p className="mt-1 text-xs text-slate-500">{activeTenant?.name} · CRM و گفت‌وگوی داخلی</p>
            </div>
            <div className="flex gap-2">
              <button type="button" disabled={!canWrite} onClick={() => {
                setShowThreadComposer(current => !current);
                setShowChannelComposer(false);
              }} className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">
                <Plus className="h-3.5 w-3.5" /> پروندهٔ جدید
              </button>
              <button type="button" disabled={!canWrite} onClick={() => {
                setShowChannelComposer(current => !current);
                setShowThreadComposer(false);
              }} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 disabled:opacity-50">
                <Users className="h-3.5 w-3.5" /> کانال
              </button>
            </div>
          </header>

          {showThreadComposer && <form onSubmit={createThread} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
            <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900"><Plus className="h-4 w-4" /> پروندهٔ جدید</h2>
            <fieldset className="grid gap-2 sm:grid-cols-3">
              <legend className="mb-2 text-xs font-semibold text-[var(--habino-ink-body)]">نوع گفت‌وگو</legend>
              {([
                ['direct', 'ارجاع مستقیم', 'پیگیری متمرکز با فرد یا افراد انتخاب‌شده'],
                ['channel', 'کانال داخلی خصوصی', 'گفت‌وگوی موضوعی پایدار برای اعضای کانال'],
                ['conference', 'اتاق کنفرانس خصوصی', 'جلسهٔ موردی با دست‌کم یک مدعو']
              ] as Array<[CrmThreadType, string, string]>).map(([value, label, description]) => (
                <label key={value} className={`cursor-pointer rounded-lg border p-3 ${threadType === value ? 'border-[var(--habino-accent)] bg-[var(--habino-accent-soft)]' : 'border-[var(--habino-card-border)] bg-[var(--habino-surface)]'}`}>
                  <input type="radio" name="crm-thread-type" value={value} checked={threadType === value} onChange={() => setThreadType(value)} className="ml-2" />
                  <span className="text-xs font-bold text-[var(--habino-ink)]">{label}</span>
                  <span className="mt-1 block text-[10px] leading-5 text-[var(--habino-ink-muted)]">{description}</span>
                </label>
              ))}
            </fieldset>
            <label className="block text-xs font-semibold text-slate-700">عنوان پرونده
              <input value={threadTitle} onChange={event => setThreadTitle(event.target.value)} maxLength={200} required className="mt-1 w-full rounded-lg border border-slate-200 p-2" />
            </label>
            {threadType === 'channel' && (
              <label className="block text-xs font-semibold text-slate-700">کانال
                <select value={channelId} onChange={event => setChannelId(event.target.value)} required className="mt-1 w-full rounded-lg border border-slate-200 p-2">
                  <option value="">انتخاب کنید</option>
                  {channels.map(channel => <option key={channel.id} value={channel.id}>{channel.name}</option>)}
                </select>
              </label>
            )}
            {threadType !== 'channel' && (
              <div className="text-xs font-semibold text-slate-700">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="crm-referral-users">ارجاع به اعضای مجاز مستأجر</label>
                  <button type="button" disabled={referralUsersLoading} onClick={() => void refreshReferralUsers()} className="shrink-0 text-[10px] font-semibold text-indigo-700 disabled:opacity-50">
                    {referralUsersLoading ? 'در حال به‌روزرسانی…' : 'تازه‌سازی فهرست'}
                  </button>
                </div>
                <CrmMemberPicker
                  users={selectableReferralUsers as CrmPickerUser[]}
                  selectedIds={recipientIds}
                  onChange={setRecipientIds}
                  disabled={!canWrite}
                  loading={referralUsersLoading}
                  error={referralUsersError}
                  excludeIds={[currentUser?.id || '']}
                  roleLabels={roleLabels}
                />
                {!referralUsersError && <span className="mt-1 block font-normal text-[var(--habino-ink-muted)]">فقط اعضای فعال همین مستأجر نمایش داده می‌شوند؛ ارجاع سند مالی به مجوز مشاهدهٔ همان سند نیاز دارد.</span>}
              </div>
            )}
            <label className="block text-xs font-semibold text-slate-700">پیام آغازین
              <textarea value={firstMessage} onChange={event => setFirstMessage(event.target.value)} maxLength={4000} rows={3} required className="mt-1 w-full rounded-lg border border-slate-200 p-2" />
            </label>
            <button type="submit" disabled={!canWrite || sending || !threadTitle.trim() || !firstMessage.trim()} className="rounded-lg bg-slate-900 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">
              {sending ? 'در حال ثبت…' : 'ساخت پرونده و ارسال'}
            </button>
          </form>}

          {showChannelComposer && <form onSubmit={createChannel} className="space-y-2 rounded-xl border border-slate-200 bg-white p-4">
            <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900"><Users className="h-4 w-4" /> کانال داخلی</h2>
            <input value={channelName} onChange={event => setChannelName(event.target.value)} maxLength={120} required placeholder="نام کانال" className="w-full rounded-lg border border-slate-200 p-2 text-xs" />
            <input value={channelDescription} onChange={event => setChannelDescription(event.target.value)} maxLength={1000} placeholder="توضیح (اختیاری)" className="w-full rounded-lg border border-slate-200 p-2 text-xs" />
            <CrmMemberPicker
              users={selectableReferralUsers as CrmPickerUser[]}
              selectedIds={channelMemberIds}
              onChange={setChannelMemberIds}
              disabled={!canWrite}
              loading={referralUsersLoading}
              error={referralUsersError}
              excludeIds={[currentUser?.id || '']}
              roleLabels={roleLabels}
            />
            <p className="text-[11px] text-[var(--habino-ink-muted)]">فقط اعضای انتخاب‌شده و مالک این کانال را می‌بینند.</p>
            <button type="submit" disabled={!canWrite || sending || !channelName.trim() || channelMemberIds.length === 0} className="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-bold text-slate-700 disabled:opacity-50">ساخت کانال</button>
          </form>}

          {channels.length > 0 && (
            <section aria-label="کانال‌های من" className="rounded-xl border border-[var(--habino-card-border)] bg-[var(--habino-surface)] p-3">
              <div className="mb-2 flex items-center justify-between">
                <h2 className="text-xs font-bold text-[var(--habino-ink)]">کانال‌های من</h2>
                {selectedChannelId && (
                  <button type="button" onClick={() => setSelectedChannelId('')} className="text-[11px] text-[var(--habino-accent)]">نمایش همهٔ پرونده‌ها</button>
                )}
              </div>
              <div className="flex gap-2 overflow-x-auto">
                {channels.map(channel => {
                  const openCount = threads.filter(thread => thread.channel_id === channel.id && !thread.archived_at).length;
                  return (
                    <button
                      type="button"
                      key={channel.id}
                      aria-pressed={selectedChannelId === channel.id}
                      onClick={() => setSelectedChannelId(current => current === channel.id ? '' : channel.id)}
                      className={`min-w-[180px] rounded-lg border px-3 py-2 text-right ${selectedChannelId === channel.id ? 'border-[var(--habino-accent)] bg-[var(--habino-accent-soft)]' : 'border-[var(--habino-card-border)] bg-[var(--habino-canvas)] hover:bg-[var(--habino-surface-hover)]'}`}
                    >
                      <span className="block truncate text-xs font-bold text-[var(--habino-ink)]">{channel.name}</span>
                      <span className="mt-1 block text-[10px] text-[var(--habino-ink-muted)]">{openCount.toLocaleString('fa-IR')} پروندهٔ باز</span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {showMemberPanel && selectedThread && (
            <ModalPortal portalId="crm-member-panel" closeOnBackdrop onClose={() => setShowMemberPanel(false)}>
              <aside dir="rtl" className="ml-auto h-full w-full max-w-md space-y-4 overflow-y-auto rounded-r-2xl border border-[var(--habino-card-border)] bg-[var(--habino-surface)] p-4 shadow-xl">
                <header className="flex items-center justify-between">
                  <div>
                    <h2 className="text-sm font-bold text-[var(--habino-ink)]">اعضای گفت‌وگو</h2>
                    <p className="mt-1 text-[10px] text-[var(--habino-ink-muted)]">مالک کسب‌وکار برای ممیزی دسترسی دارد</p>
                  </div>
                  <button type="button" aria-label="بستن اعضا" onClick={() => setShowMemberPanel(false)} className="rounded-lg p-2 text-[var(--habino-ink-muted)] hover:bg-[var(--habino-surface-hover)]"><X className="h-4 w-4" /></button>
                </header>

                <div className="space-y-2">
                  {threadMembers.map(member => {
                    const canRemove = Boolean(canWrite && (currentUser?.role === 'tenant_owner' || selectedThread.created_by === currentUser?.id));
                    const canLeave = member.user_id === currentUser?.id &&
                      member.user_id !== selectedThread.created_by &&
                      currentUser?.role !== 'tenant_owner';
                    return (
                      <article key={member.user_id} className="flex items-center justify-between gap-2 rounded-lg border border-[var(--habino-card-border)] p-3">
                        <div className="min-w-0">
                          <p className="truncate text-xs font-bold text-[var(--habino-ink)]">
                            {member.full_name || member.email}
                            {member.is_creator ? ' · سازنده' : ''}
                            {member.role === 'tenant_owner' ? ' · مالک' : ''}
                          </p>
                          <p className="mt-1 text-[10px] text-[var(--habino-ink-muted)]">
                            {roleLabels[member.role] || member.role} · فعال · آخرین مشاهده: {member.last_read_at ? new Date(member.last_read_at).toLocaleString('fa-IR') : 'هنوز ثبت نشده'}
                          </p>
                        </div>
                        {canRemove && member.user_id !== selectedThread.created_by && (
                          <button type="button" onClick={() => setConfirmRemoveMemberId(member.user_id)} className="rounded-lg px-2.5 py-1.5 text-[11px] text-[var(--habino-danger)] hover:bg-[var(--habino-surface-hover)]">حذف</button>
                        )}
                        {canLeave && (
                          <button type="button" onClick={() => setConfirmLeave(true)} className="rounded-lg px-2.5 py-1.5 text-[11px] text-[var(--habino-danger)] hover:bg-[var(--habino-surface-hover)]">خروج</button>
                        )}
                      </article>
                    );
                  })}
                </div>

                {canWrite && (
                  <div className="space-y-2 border-t border-[var(--habino-border)] pt-3">
                    <button type="button" onClick={() => setShowAddMemberPicker(current => !current)} className="rounded-lg border border-[var(--habino-card-border)] px-3.5 py-2 text-xs font-semibold text-[var(--habino-ink-body)]">+ افزودن عضو</button>
                    {showAddMemberPicker && (
                      <div className="space-y-2">
                        <CrmMemberPicker
                          users={selectableReferralUsers as CrmPickerUser[]}
                          selectedIds={memberIdsToAdd}
                          onChange={setMemberIdsToAdd}
                          disabled={!canWrite}
                          loading={referralUsersLoading}
                          error={referralUsersError}
                          excludeIds={[currentUser?.id || '', ...threadMembers.map(member => member.user_id)]}
                          roleLabels={roleLabels}
                        />
                        <button type="button" disabled={sending || memberIdsToAdd.length === 0} onClick={() => void addSelectedThreadMembers()} className="rounded-lg bg-[var(--habino-accent)] px-3.5 py-2 text-xs font-bold text-[var(--habino-accent-contrast)] disabled:opacity-50">افزودن اعضای انتخاب‌شده</button>
                      </div>
                    )}
                  </div>
                )}
              </aside>
            </ModalPortal>
          )}

          {confirmRemoveMemberId && selectedThread && (
            <ConfirmDialog
              isOpen
              title="حذف عضو از گفت‌وگو"
              message="این عضو دیگر به این گفت‌وگو یا کانال دسترسی ندارد؛ این اقدام ثبت ممیزی می‌شود."
              confirmText="حذف عضو"
              tone="danger"
              isLoading={sending}
              onCancel={() => setConfirmRemoveMemberId('')}
              onConfirm={() => void removeThreadMember(confirmRemoveMemberId)}
            />
          )}
          {confirmLeave && selectedThread && (
            <ConfirmDialog
              isOpen
              title="خروج از گفت‌وگو"
              message="با تأیید، دسترسی خودتان به این گفت‌وگو حذف می‌شود."
              confirmText="خروج"
              tone="danger"
              isLoading={sending}
              onCancel={() => setConfirmLeave(false)}
              onConfirm={() => void removeThreadMember(currentUser?.id || '')}
            />
          )}

          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-3">
              <label className="relative min-w-[220px] flex-1">
                <Search className="pointer-events-none absolute right-3 top-2.5 h-4 w-4 text-slate-400" />
                <input value={threadSearch} onChange={event => setThreadSearch(event.target.value)} aria-label="جست‌وجوی پرونده‌ها" placeholder="جست‌وجو در عنوان پرونده‌ها" className="w-full rounded-lg border border-slate-200 py-2 pl-3 pr-9 text-xs outline-none focus:border-slate-400" />
              </label>
              <button type="button" onClick={() => void loadWorkspace()} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600">تازه‌سازی</button>
            </div>
            <nav aria-label="فیلتر پرونده‌ها" className="flex flex-wrap gap-1 border-b border-slate-100 px-3 py-2">
              {([
                ['all', 'همه'],
                ['open', 'باز'],
                ['assigned', 'ارجاع‌شده به من'],
                ['archived', 'بایگانی']
              ] as Array<[CrmThreadFilter, string]>).map(([filter, label]) => (
                <button key={filter} type="button" aria-pressed={threadFilter === filter} onClick={() => {
                  setThreadFilter(filter);
                  returnToThreadList();
                }} className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${threadFilter === filter ? 'bg-slate-900 text-white' : 'text-slate-500 hover:bg-slate-100'}`}>
                  {label}
                </button>
              ))}
            </nav>
            {loading && visibleThreads.length === 0 ? <ListSkeleton rows={5} label="در حال بارگذاری پرونده‌ها..." /> : visibleThreads.length === 0 ? (
              <p className="p-8 text-center text-xs text-slate-500">{threadSearch ? 'پرونده‌ای با این عنوان پیدا نشد.' : 'پرونده‌ای برای این فیلتر وجود ندارد.'}</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {visibleThreads.map(thread => (
                  <li key={thread.id}>
                    <button type="button" onClick={() => openThread(thread.id)} className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-3 py-2 text-right transition-colors hover:bg-slate-50 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-semibold text-slate-900">{thread.title}</span>
                        <span className="mt-1 block truncate text-[11px] text-[var(--habino-ink-muted)]">
                          {thread.thread_type === 'channel'
                            ? `کانال: ${thread.channel_name || 'کانال داخلی'}`
                            : thread.thread_type === 'conference'
                              ? 'اتاق کنفرانس'
                              : 'ارجاع مستقیم'}
                          {' · '}اعضا: {(thread.member_count || 1).toLocaleString('fa-IR')}
                          {' · '}{thread.assigned_to ? `مسئول: ${thread.assignee_name || 'کاربر'}` : `فرستنده: ${thread.creator_name}`}
                        </span>
                      </span>
                      <span className={`justify-self-start rounded-full px-2.5 py-1 text-[10px] font-semibold ${thread.status === 'resolved' ? 'bg-emerald-50 text-emerald-800' : thread.status === 'in_progress' ? 'bg-amber-50 text-amber-800' : 'bg-slate-100 text-slate-700'}`}>
                        {thread.status === 'resolved' ? 'حل‌شده' : thread.status === 'in_progress' ? 'در پیگیری' : 'باز'}
                      </span>
                      <span className="flex items-center gap-3 text-[10px] text-slate-400">
                        {thread.has_attachments && <Paperclip aria-label="دارای پیوست" className="h-3.5 w-3.5" />}
                        <time>{shortDateTime(thread.updated_at)}</time>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      )}

      {showForwardModal && forwardMessage && selectedThread && (
        <ModalPortal portalId="crm-forward-modal" closeOnBackdrop onClose={() => { setShowForwardModal(false); setForwardMessage(null); }}>
          <form onSubmit={forwardReceivedMessage} className="w-full max-w-lg space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xl">
            <header className="flex items-center justify-between gap-3">
              <h2 id="crm-forward-title" className="text-sm font-bold text-slate-950">ارجاع پیام دریافتی</h2>
              <button type="button" aria-label="بستن" onClick={() => { setShowForwardModal(false); setForwardMessage(null); }} className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"><X className="h-4 w-4" /></button>
            </header>
            <p className="line-clamp-2 rounded-lg bg-slate-50 p-3 text-xs text-slate-600">{forwardMessage.body}</p>
            <label className="block text-xs font-semibold text-slate-700">کاربران مجاز مستأجر
              <CrmMemberPicker
                users={selectableReferralUsers as CrmPickerUser[]}
                selectedIds={forwardRecipientIds}
                onChange={setForwardRecipientIds}
                disabled={!canWrite}
                loading={referralUsersLoading}
                error={referralUsersError}
                excludeIds={[currentUser?.id || '']}
                roleLabels={roleLabels}
              />
            </label>
            {referralUsersError && <p role="alert" className="text-xs text-rose-700">{referralUsersError}</p>}
            <label className="block text-xs font-semibold text-slate-700">یادداشت انتقال
              <textarea value={forwardNote} onChange={event => setForwardNote(event.target.value)} maxLength={500} rows={2} placeholder="توضیح کوتاه برای گیرندگان (اختیاری)" className="mt-1 w-full rounded-lg border border-slate-200 p-2 text-sm" />
            </label>
            <p className="text-[11px] text-slate-500">پیوست‌های پیام با همان snapshot و کنترل دسترسی سند در پرونده قابل مشاهده خواهند بود.</p>
            <footer className="flex justify-end gap-2">
              <button type="button" onClick={() => { setShowForwardModal(false); setForwardMessage(null); }} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600">انصراف</button>
              <button type="submit" disabled={!canWrite || sending || !forwardRecipientIds.length || referralUsersLoading || Boolean(referralUsersError)} className="rounded-lg bg-slate-900 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">{sending ? 'در حال ارجاع…' : 'ارجاع پیام'}</button>
            </footer>
          </form>
        </ModalPortal>
      )}

      {showReportModal && reportMessage && selectedThread && (
        <ModalPortal portalId="crm-report-modal" closeOnBackdrop onClose={() => { setShowReportModal(false); setReportMessage(null); }}>
          <form onSubmit={logReceivedMessageReport} className="w-full max-w-lg space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xl">
            <header className="flex items-center justify-between gap-3">
              <h2 id="crm-report-title" className="text-sm font-bold text-slate-950">ثبت گزارش فعالیت</h2>
              <button type="button" aria-label="بستن" onClick={() => { setShowReportModal(false); setReportMessage(null); }} className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"><X className="h-4 w-4" /></button>
            </header>
            <label className="block text-xs font-semibold text-slate-700">نوع گزارش
              <select value={reportType} onChange={event => setReportType(event.target.value as CrmReportType)} className="mt-1 w-full rounded-lg border border-slate-200 p-2">
                <option value="call">تماس تلفنی</option>
                <option value="agreement">توافق</option>
                <option value="financial_followup">پیگیری مالی</option>
                <option value="approved">تأیید</option>
                <option value="rejected">رد</option>
                <option value="other">سایر اقدامات</option>
              </select>
            </label>
            <label className="block text-xs font-semibold text-slate-700">شرح کوتاه
              <textarea value={reportSummary} onChange={event => setReportSummary(event.target.value)} maxLength={1000} rows={4} required className="mt-1 w-full rounded-lg border border-slate-200 p-2 text-sm" />
            </label>
            <label className="block text-xs font-semibold text-slate-700">تغییر وضعیت (اختیاری)
              <select value={reportStatus} onChange={event => setReportStatus(event.target.value as CrmThread['status'] | '')} className="mt-1 w-full rounded-lg border border-slate-200 p-2">
                <option value="">بدون تغییر</option>
                <option value="open">باز</option>
                <option value="in_progress">در پیگیری</option>
                <option value="resolved">حل‌شده</option>
              </select>
            </label>
            <footer className="flex justify-end gap-2">
              <button type="button" onClick={() => { setShowReportModal(false); setReportMessage(null); }} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600">انصراف</button>
              <button type="submit" disabled={!canWrite || sending || !reportSummary.trim()} className="rounded-lg bg-slate-900 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">{sending ? 'در حال ثبت…' : 'ثبت گزارش'}</button>
            </footer>
          </form>
        </ModalPortal>
      )}
    </section>
  );
};

interface TenantCrmAuditLogsProps {
  tenantId: string;
}

type AuditLog = {
  id: string;
  actor_id: string | null;
  event_type: string;
  resource_type: string;
  resource_id: string | null;
  details: Record<string, unknown>;
  created_at: string;
};

export const TenantCrmAuditLogs: React.FC<TenantCrmAuditLogsProps> = ({ tenantId }) => {
  const { currentUser, tenantUsers } = useAccounting();
  const supabase = getSupabaseClient();
  const [rows, setRows] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [actorId, setActorId] = useState('');
  const [eventType, setEventType] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [page, setPage] = useState(0);
  const [total, setTotal] = useState(0);
  const pageSize = 50;

  const filteredQuery = useCallback(() => {
    let query = supabase
      .from('tenant_audit_logs')
      .select('id, actor_id, event_type, resource_type, resource_id, details, created_at', { count: 'exact' })
      .eq('tenant_id', tenantId)
      .order('created_at', { ascending: false });
    if (actorId) query = query.eq('actor_id', actorId);
    if (eventType.trim()) query = query.ilike('event_type', `%${eventType.trim()}%`);
    if (fromDate) query = query.gte('created_at', `${fromDate}T00:00:00.000Z`);
    if (toDate) query = query.lte('created_at', `${toDate}T23:59:59.999Z`);
    return query;
  }, [actorId, eventType, fromDate, supabase, tenantId, toDate]);

  const loadPage = useCallback(async () => {
    if (currentUser?.role !== 'tenant_owner' || currentUser.tenantId !== tenantId) {
      setRows([]);
      setError('گزارش CRM فقط برای مالک همین مستأجر در دسترس است.');
      return;
    }
    setLoading(true);
    setError('');
    const { data, error: queryError, count } = await filteredQuery().range(page * pageSize, page * pageSize + pageSize - 1);
    if (queryError) {
      setRows([]);
      setTotal(0);
      setError(errorText(queryError, 'دریافت لاگ‌های CRM ناموفق بود'));
    } else {
      setRows((data || []) as AuditLog[]);
      setTotal(count || 0);
    }
    setLoading(false);
  }, [currentUser?.role, currentUser?.tenantId, filteredQuery, page, tenantId]);

  useEffect(() => {
    setPage(0);
  }, [tenantId, actorId, eventType, fromDate, toDate]);

  useEffect(() => {
    void loadPage();
  }, [loadPage]);

  const exportLogs = async (format: 'csv' | 'json') => {
    if (currentUser?.role !== 'tenant_owner' || currentUser.tenantId !== tenantId) {
      setError('فقط مالک همین مستأجر می‌تواند لاگ‌ها را صادر کند.');
      return;
    }
    setError('');
    const { error: auditError } = await supabase.rpc('crm_log_audit_export', {
      p_tenant_id: tenantId,
      p_format: format
    });
    if (auditError) {
      setError(errorText(auditError, 'ثبت خروجی ممیزی ناموفق بود'));
      return;
    }
    const allRows: AuditLog[] = [];
    for (let offset = 0; ; offset += 1000) {
      const { data, error: queryError } = await filteredQuery().range(offset, offset + 999);
      if (queryError) {
        setError(errorText(queryError, 'تهیه خروجی لاگ‌ها ناموفق بود'));
        return;
      }
      const batch = (data || []) as AuditLog[];
      allRows.push(...batch);
      if (batch.length < 1000) break;
    }
    if (format === 'json') {
      downloadFile(`habino-tenant-audit-${tenantId}-${Date.now()}.json`, new Blob([JSON.stringify(allRows, null, 2)], { type: 'application/json' }));
    } else {
      const columns: Array<keyof AuditLog> = ['created_at', 'actor_id', 'event_type', 'resource_type', 'resource_id', 'details'];
      const escape = (value: unknown) => `"${String(typeof value === 'object' && value !== null ? JSON.stringify(value) : value ?? '').replace(/"/g, '""')}"`;
      const csv = [columns.join(','), ...allRows.map(row => columns.map(column => escape(row[column])).join(','))].join('\r\n');
      downloadFile(`habino-tenant-audit-${tenantId}-${Date.now()}.csv`, new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }));
    }
  };

  if (currentUser?.role !== 'tenant_owner' || currentUser.tenantId !== tenantId) return null;

  return (
    <section dir="rtl" data-testid="tenant-crm-audit" className="mt-6 space-y-4 rounded-2xl border border-indigo-200 bg-indigo-50/40 p-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-slate-900">گزارش ممیزی CRM این مستأجر</h3>
          <p className="mt-1 text-xs text-slate-600">ارجاع‌ها، پاسخ‌ها، تغییر وضعیت، بایگانی، عضویت کنفرانس، پیوست‌ها، تلاش ناموفق دسترسی و خروجی‌ها.</p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => void exportLogs('csv')} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold">خروجی CSV</button>
          <button type="button" onClick={() => void exportLogs('json')} className="rounded-lg bg-indigo-700 px-3 py-2 text-xs font-bold text-white">خروجی JSON</button>
        </div>
      </header>
      <div className="grid gap-2 sm:grid-cols-4">
        <select value={actorId} onChange={event => setActorId(event.target.value)} className="rounded-lg border border-slate-200 bg-white p-2 text-xs">
          <option value="">همه کاربران</option>
          {tenantUsers.filter(user => user.tenantId === tenantId).map(user => <option key={user.id} value={user.id}>{user.fullName || user.email}</option>)}
        </select>
        <input value={eventType} onChange={event => setEventType(event.target.value)} placeholder="نوع رویداد" className="rounded-lg border border-slate-200 bg-white p-2 text-xs" />
        <input type="date" aria-label="از تاریخ" value={fromDate} onChange={event => setFromDate(event.target.value)} className="rounded-lg border border-slate-200 bg-white p-2 text-xs" />
        <input type="date" aria-label="تا تاریخ" value={toDate} onChange={event => setToDate(event.target.value)} className="rounded-lg border border-slate-200 bg-white p-2 text-xs" />
      </div>
      {error && <p role="alert" className="rounded-lg bg-rose-50 p-2 text-xs text-rose-800">{error}</p>}
      {loading && rows.length === 0 ? <TableSkeleton rows={5} columns={5} label="در حال دریافت رخدادها..." /> : (
        <>
          {loading && <span role="status" aria-live="polite" className="sr-only">در حال دریافت رخدادها…</span>}
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full min-w-[700px] text-right text-xs">
              <thead className="bg-slate-100 text-slate-700"><tr><th className="p-2">زمان</th><th className="p-2">کاربر</th><th className="p-2">رویداد</th><th className="p-2">منبع</th><th className="p-2">جزئیات</th></tr></thead>
              <tbody>
                {rows.map(row => (
                  <tr key={row.id} className="border-t border-slate-100 align-top">
                    <td className="whitespace-nowrap p-2">{new Date(row.created_at).toLocaleString('fa-IR')}</td>
                    <td className="break-all p-2">{tenantUsers.find(user => user.id === row.actor_id)?.fullName || row.actor_id || 'سامانه'}</td>
                    <td className="p-2 font-semibold">{row.event_type}</td>
                    <td className="break-all p-2">{row.resource_type}{row.resource_id ? ` · ${row.resource_id}` : ''}</td>
                    <td className="max-w-[280px] break-all p-2 font-mono text-[10px]">{JSON.stringify(row.details)}</td>
                  </tr>
                ))}
                {!loading && rows.length === 0 && <tr><td colSpan={5} className="p-6 text-center text-slate-500">رویدادی برای این فیلتر نیست.</td></tr>}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-between text-xs text-slate-600">
            <span>مجموع {total.toLocaleString('fa-IR')} رخداد</span>
            <div className="flex gap-2">
              <button type="button" disabled={page === 0 || loading} onClick={() => setPage(current => current - 1)} className="rounded-lg border border-slate-300 bg-white px-3 py-1 disabled:opacity-40">قبلی</button>
              <button type="button" disabled={(page + 1) * pageSize >= total || loading} onClick={() => setPage(current => current + 1)} className="rounded-lg border border-slate-300 bg-white px-3 py-1 disabled:opacity-40">بعدی</button>
            </div>
          </div>
        </>
      )}
    </section>
  );
};
