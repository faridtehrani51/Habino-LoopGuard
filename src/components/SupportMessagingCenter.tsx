import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, Archive, ArchiveRestore, ArrowRight, Bot, CheckCircle2, ChevronLeft, ChevronRight, Flag, Headphones, Loader2, Mail, MailOpen, MessageCircle, Plus, RefreshCw, Search, Send, Sparkles, UserRound, Users, Wrench, X } from 'lucide-react';
import { useAccounting } from '../lib/store';
import { getSupabaseClient } from '../lib/supabase';
import { collectSanitizedDiagnosticsBundle, formatDiagnosticBundleForSupport } from '../lib/clientDiagnosticsBundle';
import { SUPPORT_MACROS } from '../lib/supportMacros';
import { listSupportNotes, SupportNote, SupportNoteCategory } from '../lib/platformSupportService';
import { listSystemAuditEvents, SystemAuditEvent } from '../lib/systemAuditService';
import SystemAuditLogPanel from './SystemAuditLogPanel';
import {
  closeSupportConversation,
  createSupportConversation,
  getSupportSenderProfiles,
  handoffSupportConversation,
  listSupportAgents,
  listSupportConversations,
  listSupportInbox,
  listSupportMessages,
  listSupportTicketEvents,
  markSupportConversationRead,
  requestSupportAssistantReply,
  requestSupportCopilot,
  reopenSupportConversation,
  sendSupportMessage,
  SupportAgent,
  SupportConversation,
  SupportInboxView,
  SupportMessage,
  SupportSenderProfile,
  SupportTicketCategory,
  SupportTicketEvent,
  SupportTicketPriority,
  updateSupportTicketTriage
} from '../lib/supportMessagingService';
import { Tenant } from '../types';

interface SupportMessagingCenterProps {
  mode: 'tenant' | 'support';
  tenants?: Tenant[];
  selectedTenantId?: string;
  tenantsLoading?: boolean;
  onSelectTenant?: (tenantId: string) => void;
  onEditTenant?: (tenantId: string) => void;
  onOpenTenantLicense?: (tenantId: string) => void;
  onRefreshTenants?: () => void | Promise<void>;
  onRequestReadOnlyPreview?: (tenantId: string, reason: string) => void | Promise<void>;
  onQuickCreateSupportNote?: (
    tenantId: string,
    category: SupportNoteCategory,
    content: string
  ) => Promise<SupportNote>;
}

const statusLabels: Record<SupportConversation['status'], string> = {
  open: 'در انتظار پاسخ',
  waiting_human: 'ارجاع به کارشناس',
  answered: 'پاسخ داده‌شده',
  closed: 'بسته‌شده'
};

const categoryLabels: Record<SupportTicketCategory, string> = {
  general: 'عمومی',
  technical: 'فنی',
  accounting: 'حسابداری',
  license: 'لایسنس',
  bug_report: 'گزارش خطا'
};

const supportNoteCategoryLabels: Record<SupportNoteCategory, string> = {
  onboarding: 'راهنمایی اولیه',
  license: 'لایسنس',
  accounting_fix: 'اصلاح حسابداری',
  bug_report: 'گزارش خطا'
};

const inboxViewLabels: Record<SupportInboxView, string> = {
  all: 'همه تیکت‌های باز',
  urgent: 'نیاز به پاسخ فوری',
  assigned: 'ارجاع‌شده به من',
  escalated: 'گزارش‌شده به مدیر',
  archived: 'بایگانی‌شده'
};

const ticketStatusClass = (conversation: SupportConversation): string => {
  if (conversation.status === 'closed') return 'border-r-slate-400 bg-slate-50 text-slate-600';
  if (conversation.escalated_to_manager) return 'border-r-rose-500 bg-rose-50 text-rose-800';
  if (conversation.assigned_to) return 'border-r-indigo-500 bg-indigo-50 text-indigo-800';
  if (conversation.is_unread) return 'border-r-blue-500 bg-blue-50 text-blue-800';
  if (conversation.status === 'waiting_human') return 'border-r-amber-500 bg-amber-50 text-amber-800';
  if (conversation.status === 'answered') return 'border-r-emerald-500 bg-emerald-50 text-emerald-800';
  return 'border-r-sky-500 bg-sky-50 text-sky-800';
};

const ticketStatusText = (conversation: SupportConversation): string => {
  if (conversation.status === 'closed') return statusLabels.closed;
  if (conversation.escalated_to_manager) return 'گزارش به مدیر';
  if (conversation.assigned_to) return 'ارجاع‌شده';
  if (conversation.is_unread) return 'جدید / خوانده‌نشده';
  return statusLabels[conversation.status];
};

const ticketEventPresentation = (event: SupportTicketEvent): { label: string; color: string; detail: string } => {
  const details = event.details || {};
  switch (event.event_type) {
    case 'archived':
      return { label: 'گفتگو بایگانی شد', color: 'border-slate-200 bg-slate-100 text-slate-700', detail: '' };
    case 'reopened':
      return { label: 'گفتگو از بایگانی بازگردانی شد', color: 'border-sky-200 bg-sky-50 text-sky-800', detail: '' };
    case 'support_requested':
      return { label: 'درخواست به صف پشتیبانی ارجاع شد', color: 'border-amber-200 bg-amber-50 text-amber-900', detail: '' };
    case 'assigned':
      return {
        label: 'ارجاع به پشتیبان',
        color: 'border-indigo-200 bg-indigo-50 text-indigo-800',
        detail: [details.to, details.reason].filter(Boolean).join(' · ')
      };
    case 'unassigned':
      return { label: 'ارجاع پشتیبان برداشته شد', color: 'border-slate-200 bg-slate-50 text-slate-700', detail: '' };
    case 'escalated':
      return { label: 'گزارش به مدیر', color: 'border-rose-200 bg-rose-50 text-rose-800', detail: details.reason || '' };
    case 'escalation_cleared':
      return { label: 'گزارش مدیریتی بسته شد', color: 'border-slate-200 bg-slate-50 text-slate-700', detail: '' };
    case 'category_changed':
      return {
        label: 'دسته‌بندی تغییر کرد',
        color: 'border-cyan-200 bg-cyan-50 text-cyan-800',
        detail: `${categoryLabels[details.to as SupportTicketCategory] || details.to || '—'}${details.from ? ` ← ${categoryLabels[details.from as SupportTicketCategory] || details.from}` : ''}`
      };
    case 'priority_changed':
      return { label: 'اولویت تغییر کرد', color: 'border-amber-200 bg-amber-50 text-amber-900', detail: `${details.from || '—'} ← ${details.to || '—'}` };
  }
};

type SupportTimelineItem =
  | { kind: 'message'; timestamp: string; message: SupportMessage }
  | { kind: 'event'; timestamp: string; event: SupportTicketEvent };

const getWaitLabel = (timestamp: string): string => {
  const elapsedMinutes = Math.max(0, Math.floor((Date.now() - new Date(timestamp).getTime()) / 60_000));
  if (elapsedMinutes < 60) return `در انتظار پاسخ: ${elapsedMinutes.toLocaleString('fa-IR')} دقیقه`;
  const elapsedHours = Math.floor(elapsedMinutes / 60);
  if (elapsedHours < 24) return `در انتظار پاسخ: ${elapsedHours.toLocaleString('fa-IR')} ساعت`;
  return `در انتظار پاسخ: ${Math.floor(elapsedHours / 24).toLocaleString('fa-IR')} روز`;
};

const SupportMessagingCenter: React.FC<SupportMessagingCenterProps> = ({
  mode,
  tenants = [],
  selectedTenantId,
  tenantsLoading = false,
  onSelectTenant,
  onEditTenant,
  onOpenTenantLicense,
  onRefreshTenants,
  onRequestReadOnlyPreview,
  onQuickCreateSupportNote
}) => {
  const { activeTenant, currentUser } = useAccounting();
  const isSupport = mode === 'support';
  const activeTenantId = activeTenant?.id && activeTenant.id !== 'all' ? activeTenant.id : undefined;
  const tenantId = isSupport ? undefined : activeTenantId || currentUser?.tenantId;
  const [conversations, setConversations] = useState<SupportConversation[]>([]);
  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const [senderProfiles, setSenderProfiles] = useState<Record<string, SupportSenderProfile>>({});
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [isSending, setIsSending] = useState(false);
  const [isAssistantWorking, setIsAssistantWorking] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [isHandoffLoading, setIsHandoffLoading] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isNewConversation, setIsNewConversation] = useState(false);
  const [inboxView, setInboxView] = useState<SupportInboxView>('all');
  const [tenantSearch, setTenantSearch] = useState('');
  const [inboxSearch, setInboxSearch] = useState('');
  const [inboxCategory, setInboxCategory] = useState<SupportTicketCategory | ''>('');
  const [inboxPage, setInboxPage] = useState(0);
  const [inboxTotal, setInboxTotal] = useState(0);
  const [needsExpertOnly, setNeedsExpertOnly] = useState(false);
  const [ticketEvents, setTicketEvents] = useState<SupportTicketEvent[]>([]);
  const [supportAgents, setSupportAgents] = useState<SupportAgent[]>([]);
  const [selectedAgentId, setSelectedAgentId] = useState('');
  const [assignmentReason, setAssignmentReason] = useState('');
  const [escalationReason, setEscalationReason] = useState('');
  const [isAssignDialogOpen, setIsAssignDialogOpen] = useState(false);
  const [isEscalationFormOpen, setIsEscalationFormOpen] = useState(false);
  const [isTenantDrawerOpen, setIsTenantDrawerOpen] = useState(false);
  const [auditReviewView, setAuditReviewView] = useState<'security' | 'technical' | null>(null);
  const [isArchiveLoading, setIsArchiveLoading] = useState(false);
  const [isTriageLoading, setIsTriageLoading] = useState(false);
  const [isAgentsLoading, setIsAgentsLoading] = useState(false);
  const [previewReason, setPreviewReason] = useState('');
  const [previewLoading, setPreviewLoading] = useState(false);
  const [quickNoteCategory, setQuickNoteCategory] = useState<SupportNoteCategory>('onboarding');
  const [quickNoteContent, setQuickNoteContent] = useState('');
  const [quickNoteSaving, setQuickNoteSaving] = useState(false);
  const [supportWorkspaceView, setSupportWorkspaceView] = useState<'inbox' | 'notes' | 'directory'>('inbox');
  const [directorySearch, setDirectorySearch] = useState('');
  const [directoryPage, setDirectoryPage] = useState(0);
  const [supportNotesTenantId, setSupportNotesTenantId] = useState('');
  const [supportNotesSearch, setSupportNotesSearch] = useState('');
  const [supportNotesCategory, setSupportNotesCategory] = useState<SupportNoteCategory | ''>('');
  const [supportNotesLoading, setSupportNotesLoading] = useState(false);
  const [supportNotesError, setSupportNotesError] = useState('');
  const [isCopilotWorking, setIsCopilotWorking] = useState(false);
  const [copilotSummary, setCopilotSummary] = useState('');
  const [subject, setSubject] = useState('');
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const [handoffNotice, setHandoffNotice] = useState('');
  const [diagnosticLoading, setDiagnosticLoading] = useState(false);
  const [supportNotes, setSupportNotes] = useState<SupportNote[]>([]);
  const [supportEvents, setSupportEvents] = useState<SystemAuditEvent[]>([]);
  const [contextError, setContextError] = useState('');
  const resolvedSenderIds = useRef(new Set<string>());
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const lastLoadedMessageCountRef = useRef(0);

  const selectedConversation = useMemo(
    () => conversations.find(conversation => conversation.id === selectedId) || null,
    [conversations, selectedId]
  );
  const tenantNames = useMemo(
    () => new Map(tenants.map(tenant => [tenant.id, tenant.name])),
    [tenants]
  );
  const tenantsById = useMemo(
    () => new Map(tenants.map(tenant => [tenant.id, tenant])),
    [tenants]
  );
  const previewTenant = selectedConversation ? tenantsById.get(selectedConversation.tenant_id) : undefined;
  const previewConsentUntil = previewTenant?.metadata.supportAccessGrantedUntil;
  const previewConsentActive = previewTenant?.metadata.allowSupportReadOnlyAccess === true &&
    !!previewConsentUntil &&
    new Date(previewConsentUntil).getTime() > Date.now();
  const filteredSupportNoteTenants = useMemo(() => {
    const query = supportNotesSearch.trim().toLocaleLowerCase();
    return tenants.filter(tenant =>
      !query || [tenant.name, tenant.ownerName, tenant.ownerPhone]
        .some(value => value?.toLocaleLowerCase().includes(query))
    );
  }, [tenants, supportNotesSearch]);
  const visibleSupportNotes = useMemo(
    () => supportNotes.filter(note => !supportNotesCategory || note.category === supportNotesCategory),
    [supportNotes, supportNotesCategory]
  );
  const filteredDirectoryTenants = useMemo(() => {
    const query = directorySearch.trim().toLocaleLowerCase();
    return tenants.filter(tenant =>
      !query || [tenant.name, tenant.ownerName, tenant.ownerPhone, tenant.ownerEmail]
        .some(value => value?.toLocaleLowerCase().includes(query))
    );
  }, [tenants, directorySearch]);
  const directoryPageCount = Math.max(1, Math.ceil(filteredDirectoryTenants.length / 25));
  const visibleDirectoryTenants = useMemo(
    () => filteredDirectoryTenants.slice(directoryPage * 25, directoryPage * 25 + 25),
    [filteredDirectoryTenants, directoryPage]
  );

  useEffect(() => {
    setDirectoryPage(page => Math.min(page, directoryPageCount - 1));
  }, [directoryPageCount]);

  useEffect(() => {
    const timer = window.setTimeout(() => setInboxSearch(tenantSearch.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [tenantSearch]);
  const timelineItems = useMemo<SupportTimelineItem[]>(() => [
    ...messages.map(message => ({ kind: 'message' as const, timestamp: message.created_at, message })),
    ...ticketEvents.map(event => ({ kind: 'event' as const, timestamp: event.created_at, event }))
  ].sort((left, right) => new Date(left.timestamp).getTime() - new Date(right.timestamp).getTime()), [messages, ticketEvents]);

  const visibleConversations = useMemo(() => {
    const query = tenantSearch.trim().toLocaleLowerCase();
    if (isSupport) return conversations;
    return conversations.filter(conversation => {
      if (!query) return true;
      const tenant = tenantsById.get(conversation.tenant_id);
      return [tenant?.name, conversation.subject].some(value => value?.toLocaleLowerCase().includes(query));
    });
  }, [conversations, isSupport, tenantSearch, tenantsById]);

  const refreshConversations = useCallback(async () => {
    if (isSupport) {
      const page = await listSupportInbox({
        view: inboxView,
        search: inboxSearch,
        category: inboxCategory,
        limit: 25,
        offset: inboxPage * 25
      });
      setConversations(page.conversations);
      setInboxTotal(page.totalCount);
      setSelectedId(current => current && page.conversations.some(row => row.id === current) ? current : null);
      return;
    }

    const rows = await listSupportConversations(false);
    setConversations(rows);
    setSelectedId(current => current && rows.some(row => row.id === current) ? current : rows[0]?.id || null);
  }, [tenantId, isSupport, inboxView, inboxSearch, inboxCategory, inboxPage]);

  const refreshConversationsSafely = useCallback(async () => {
    try {
      await refreshConversations();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'به‌روزرسانی فهرست درخواست‌های پشتیبانی ناموفق بود.');
    }
  }, [refreshConversations]);

  const refreshMessages = useCallback(async (conversationId: string) => {
    const rows = await listSupportMessages(conversationId, isSupport);
    setMessages(rows);
  }, [isSupport]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    refreshConversations()
      .catch(cause => {
        if (!cancelled) setError(cause instanceof Error ? cause.message : 'بارگذاری درخواست‌های پشتیبانی ناموفق بود.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    const conversationsChannel = getSupabaseClient()
      .channel(`support-conversations-${isSupport ? 'inbox' : tenantId || 'none'}`)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'support_conversations'
      }, () => {
        void refreshConversationsSafely();
      })
      .subscribe();
    const conversationsTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refreshConversationsSafely();
      }
    }, 5_000);
    const handleFocusRefresh = () => {
      if (document.visibilityState === 'visible') {
        void refreshConversationsSafely();
      }
    };
    window.addEventListener('focus', handleFocusRefresh);
    document.addEventListener('visibilitychange', handleFocusRefresh);
    return () => {
      cancelled = true;
      window.clearInterval(conversationsTimer);
      window.removeEventListener('focus', handleFocusRefresh);
      document.removeEventListener('visibilitychange', handleFocusRefresh);
      void getSupabaseClient().removeChannel(conversationsChannel);
    };
  }, [tenantId, isSupport, refreshConversations, refreshConversationsSafely]);

  useEffect(() => {
    if (!selectedId) {
      setMessages([]);
      setTicketEvents([]);
      lastLoadedMessageCountRef.current = 0;
      return;
    }

    let cancelled = false;
    lastLoadedMessageCountRef.current = 0;
    const load = async (markRead = false) => {
      try {
        const rows = await listSupportMessages(selectedId, isSupport);
        if (cancelled) return;
        const previousCount = lastLoadedMessageCountRef.current;
        lastLoadedMessageCountRef.current = rows.length;
        setMessages(rows);

        if (isSupport) {
          const senderIds = [...new Set(rows
            .filter(message => message.sender_type === 'tenant' && message.sender_id)
            .map(message => message.sender_id)
            .filter((id): id is string => typeof id === 'string' && !resolvedSenderIds.current.has(id)))];
          if (senderIds.length > 0) {
            const profiles = await getSupportSenderProfiles(selectedId, senderIds);
            if (cancelled) return;
            setSenderProfiles(current => {
              const next = { ...current };
              profiles.forEach(profile => { next[profile.id] = profile; });
              return next;
            });
            profiles.forEach(profile => resolvedSenderIds.current.add(profile.id));
            senderIds.forEach(id => resolvedSenderIds.current.add(id));
          }
          const hasNewMessage = rows.length > previousCount;
          if (markRead || hasNewMessage) {
            await markSupportConversationRead(selectedId);
            await refreshConversations();
          }
        }
      } catch (cause) {
        if (!cancelled) setError(cause instanceof Error ? cause.message : 'بارگذاری پیام‌ها یا نام فرستنده‌ها ناموفق بود.');
      }
    };

    void load(true);
    const channel = getSupabaseClient()
      .channel(`support-messages-${selectedId}`)
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'support_messages',
        filter: `conversation_id=eq.${selectedId}`
      }, () => {
        void Promise.all([load(true), refreshConversationsSafely()]);
      })
      .subscribe();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void load(false);
      }
    }, 5_000);
    const handleFocusMessages = () => {
      if (document.visibilityState === 'visible') {
        void Promise.all([load(false), refreshConversationsSafely()]);
      }
    };
    window.addEventListener('focus', handleFocusMessages);
    document.addEventListener('visibilitychange', handleFocusMessages);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener('focus', handleFocusMessages);
      document.removeEventListener('visibilitychange', handleFocusMessages);
      void getSupabaseClient().removeChannel(channel);
    };
  }, [selectedId, refreshConversations, refreshConversationsSafely, isSupport]);

  useEffect(() => {
    if (!isSupport || !selectedId) {
      setTicketEvents([]);
      return;
    }

    let cancelled = false;
    const loadEvents = async () => {
      try {
        const rows = await listSupportTicketEvents(selectedId);
        if (!cancelled) setTicketEvents(rows);
      } catch (cause) {
        if (!cancelled) setError(cause instanceof Error ? cause.message : 'بارگذاری تاریخچه تیکت ناموفق بود.');
      }
    };
    void loadEvents();
    const channel = getSupabaseClient()
      .channel(`support-ticket-events-${selectedId}`)
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'support_ticket_events',
        filter: `conversation_id=eq.${selectedId}`
      }, () => { void loadEvents(); })
      .subscribe();

    return () => {
      cancelled = true;
      void getSupabaseClient().removeChannel(channel);
    };
  }, [isSupport, selectedId]);

  useEffect(() => {
    if (messages.length > 0) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [messages.length, selectedId]);

  useEffect(() => {
    if (!isSupport || !selectedConversation?.tenant_id) {
      setSupportNotes([]);
      setSupportEvents([]);
      setContextError('');
      return;
    }

    let cancelled = false;
    setContextError('');
    Promise.all([
      listSupportNotes(selectedConversation.tenant_id),
      listSystemAuditEvents(selectedConversation.tenant_id, 'technical')
    ]).then(([notes, events]) => {
      if (cancelled) return;
      setSupportNotes(notes);
      setSupportEvents(events.filter(event =>
        event.outcome === 'failed' ||
        /ERROR|FAILED|SYNC/i.test(event.action)
      ).slice(0, 5));
    }).catch(cause => {
      if (!cancelled) {
        setContextError(cause instanceof Error ? cause.message : 'بارگذاری پرونده فنی مستأجر ناموفق بود.');
        setSupportNotes([]);
        setSupportEvents([]);
      }
    });
    return () => { cancelled = true; };
  }, [isSupport, selectedConversation?.tenant_id]);

  useEffect(() => {
    if (!isSupport || selectedConversation || !supportNotesTenantId) {
      if (!selectedConversation) setSupportNotes([]);
      setSupportNotesError('');
      setSupportNotesLoading(false);
      return;
    }

    let cancelled = false;
    setSupportNotesLoading(true);
    setSupportNotesError('');
    listSupportNotes(supportNotesTenantId)
      .then(notes => {
        if (!cancelled) setSupportNotes(notes);
      })
      .catch(cause => {
        if (!cancelled) {
          setSupportNotes([]);
          setSupportNotesError(cause instanceof Error ? cause.message : 'بارگذاری سوابق تماس ناموفق بود.');
        }
      })
      .finally(() => {
        if (!cancelled) setSupportNotesLoading(false);
      });
    return () => { cancelled = true; };
  }, [isSupport, selectedConversation?.tenant_id, supportNotesTenantId]);

  useEffect(() => {
    if (!isTenantDrawerOpen) return;
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsTenantDrawerOpen(false);
    };
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [isTenantDrawerOpen]);

  const handleAssistantReply = async (conversationId: string, messageId: string) => {
    setIsAssistantWorking(true);
    try {
      await requestSupportAssistantReply(conversationId, messageId);
      await Promise.all([refreshMessages(conversationId), refreshConversations()]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'پاسخ دستیار آماده نشد؛ می‌توانید گفتگو را به کارشناس ارجاع دهید.');
    } finally {
      setIsAssistantWorking(false);
    }
  };

  const handleSupportCopilot = async () => {
    if (!isSupport || !selectedConversation || isCopilotWorking) return;
    setIsCopilotWorking(true);
    setError('');
    try {
      const suggestion = await requestSupportCopilot(selectedConversation.id);
      setCopilotSummary(
        `${suggestion.summaryFa}\n\nپیشنهاد دسته‌بندی: ${categoryLabels[suggestion.suggestedCategory]} · اولویت: ${
          suggestion.suggestedPriority === 'urgent' ? 'فوری' : suggestion.suggestedPriority === 'high' ? 'بالا' : 'عادی'
        }`
      );
      setDraft(suggestion.suggestedReply);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'پیشنهاد دستیار پشتیبانی آماده نشد.');
    } finally {
      setIsCopilotWorking(false);
    }
  };

  const createNewTicket = async (directToHuman = false) => {
    if (!currentUser?.id || !subject.trim() || !draft.trim() || isCreating) return;

    setIsCreating(true);
    setError('');
    setHandoffNotice('');
    try {
      const conversation = await createSupportConversation(subject, draft);
      setSubject('');
      setDraft('');
      setIsNewConversation(false);
      setSelectedId(conversation.id);
      if (directToHuman) {
        await handoffSupportConversation(conversation.id);
        setHandoffNotice('درخواست شما مستقیماً به کارشناس پشتیبانی ارجاع شد و در صف بررسی قرار گرفت.');
      }
      await Promise.all([refreshConversations(), refreshMessages(conversation.id)]);
      if (!directToHuman) {
        const firstMessage = (await listSupportMessages(conversation.id))[0];
        if (firstMessage) await handleAssistantReply(conversation.id, firstMessage.id);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'ایجاد درخواست پشتیبانی ناموفق بود.');
    } finally {
      setIsCreating(false);
    }
  };

  const handleNewConversation = async (event: React.FormEvent) => {
    event.preventDefault();
    await createNewTicket(false);
  };

  const handleAttachDiagnostics = async (diagnosticTenantId = tenantId) => {
    if (!diagnosticTenantId || diagnosticLoading) return;
    setDiagnosticLoading(true);
    setError('');
    try {
      const bundle = await collectSanitizedDiagnosticsBundle(diagnosticTenantId);
      const diagnosticText = formatDiagnosticBundleForSupport(bundle);
      const marker = '--- گزارش فنی هابینو (بدون اطلاعات مالی) ---';
      const message = draft.split(marker)[0].trim();
      setDraft(`${message ? `${message}\n\n` : ''}${diagnosticText}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تهیهٔ بستهٔ عیب‌یابی فنی ناموفق بود.');
    } finally {
      setDiagnosticLoading(false);
    }
  };

  const handleQuickCreateNote = async (event: React.FormEvent) => {
    event.preventDefault();
    const targetTenantId = selectedConversation?.tenant_id || supportNotesTenantId;
    if (!targetTenantId || !onQuickCreateSupportNote || !quickNoteContent.trim() || quickNoteSaving) return;
    setQuickNoteSaving(true);
    setError('');
    try {
      const note = await onQuickCreateSupportNote(targetTenantId, quickNoteCategory, quickNoteContent.trim());
      setSupportNotes(notes => [note, ...notes.filter(item => item.id !== note.id)]);
      setQuickNoteContent('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'ثبت یادداشت تماس ناموفق بود.');
    } finally {
      setQuickNoteSaving(false);
    }
  };

  const appendReferralMarker = () => {
    const marker = '[ارجاع به تیم فنی/لایسنس]';
    setDraft(current => current.includes(marker) ? current : `${current.trim()}${current.trim() ? '\n\n' : ''}${marker}`);
  };

  const handleSend = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedConversation || !currentUser?.id || !draft.trim() || isSending) return;

    const messageContent = draft.trim();
    setDraft('');
    setIsSending(true);
    setError('');
    try {
      const message = await sendSupportMessage(
        selectedConversation,
        isSupport ? 'support' : 'tenant',
        currentUser.id,
        messageContent
      );
      await Promise.all([refreshMessages(selectedConversation.id), refreshConversations()]);
      if (!isSupport && selectedConversation.status === 'open') {
        await handleAssistantReply(selectedConversation.id, message.id);
      }
    } catch (cause) {
      setDraft(messageContent);
      setError(cause instanceof Error ? cause.message : 'ارسال پیام ناموفق بود.');
    } finally {
      setIsSending(false);
    }
  };

  const handleHandoff = async (targetConversationId?: string) => {
    const conversationId = targetConversationId || selectedConversation?.id;
    if (!conversationId || isHandoffLoading) return;
    setIsHandoffLoading(true);
    setError('');
    setHandoffNotice('');
    try {
      await handoffSupportConversation(conversationId);
      await Promise.all([refreshConversations(), refreshMessages(conversationId)]);
      setHandoffNotice('درخواست شما با موفقیت به کارشناس پشتیبانی ارجاع شد و در صف بررسی قرار گرفت.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'ارجاع گفتگو به کارشناس ناموفق بود.');
    } finally {
      setIsHandoffLoading(false);
    }
  };

  const handleManualRefresh = async () => {
    if (isRefreshing) return;
    setIsRefreshing(true);
    setError('');
    try {
      await Promise.all([refreshConversations(), onRefreshTenants?.()]);
      if (selectedId) {
        await refreshMessages(selectedId);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'به‌روزرسانی گفتگو و پیام‌ها ناموفق بود.');
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleSelectConversation = async (conversationId: string) => {
    setSelectedId(conversationId);
    setIsNewConversation(false);
    setPreviewReason('');
    setCopilotSummary('');
    setError('');
    setHandoffNotice('');
    if (!isSupport) return;

    try {
      await markSupportConversationRead(conversationId);
      await refreshConversations();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'ثبت وضعیت خوانده‌شدن گفتگو ناموفق بود.');
    }
  };

  const handleReadOnlyPreview = async () => {
    if (!selectedConversation || !onRequestReadOnlyPreview || previewLoading) return;
    setPreviewLoading(true);
    setError('');
    try {
      await onRequestReadOnlyPreview(selectedConversation.tenant_id, previewReason.trim());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'شروع مشاهدهٔ فقط‌خواندنی ناموفق بود.');
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleClose = async () => {
    if (!selectedConversation || isArchiveLoading) return;
    setIsArchiveLoading(true);
    setError('');
    try {
      await closeSupportConversation(selectedConversation.id);
      setSelectedId(null);
      setHandoffNotice('گفتگو با موفقیت بایگانی شد؛ سوابق آن در تب «بایگانی‌شده» باقی می‌ماند.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'بایگانی گفتگو ناموفق بود.');
      return;
    } finally {
      setIsArchiveLoading(false);
    }
    try {
      await refreshConversations();
    } catch (cause) {
      setError(`گفتگو بایگانی شد، اما تازه‌سازی فهرست ناموفق بود: ${cause instanceof Error ? cause.message : 'خطای نامشخص'}`);
    }
  };

  const handleReopen = async () => {
    if (!selectedConversation || isArchiveLoading) return;
    setIsArchiveLoading(true);
    setError('');
    try {
      await reopenSupportConversation(selectedConversation.id);
      setSelectedId(null);
      setInboxView('all');
      setInboxPage(0);
      setHandoffNotice('گفتگو با موفقیت از بایگانی بازگردانی شد.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'بازگردانی درخواست از بایگانی ناموفق بود.');
    }
    setIsArchiveLoading(false);
  };

  const persistTriage = async (
    conversation: SupportConversation,
    values: {
      category: SupportTicketCategory;
      priority: SupportTicketPriority;
      assignedTo: string | null;
      assignmentReason?: string;
      escalatedToManager: boolean;
      escalationReason?: string;
    }
  ) => {
    if (isTriageLoading) return;
    setIsTriageLoading(true);
    setError('');
    try {
      const updatedConversation = await updateSupportTicketTriage({
        conversationId: conversation.id,
        ...values
      });
      setConversations(current => current.map(item => item.id === conversation.id ? updatedConversation : item));
      try {
        await refreshConversations();
      } catch (cause) {
        setError(`تغییر تیکت ثبت شد، اما تازه‌سازی فهرست ناموفق بود: ${cause instanceof Error ? cause.message : 'خطای نامشخص'}`);
      }
      try {
        setTicketEvents(await listSupportTicketEvents(conversation.id));
      } catch (cause) {
        setError(`تغییر تیکت ثبت شد، اما تاریخچه به‌روزرسانی نشد: ${cause instanceof Error ? cause.message : 'خطای نامشخص'}`);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'ذخیره تغییرات تیکت ناموفق بود.');
      throw cause;
    } finally {
      setIsTriageLoading(false);
    }
  };

  const handleCategoryChange = async (category: SupportTicketCategory) => {
    if (!selectedConversation) return;
    try {
      await persistTriage(selectedConversation, {
        category,
        priority: selectedConversation.priority || 'normal',
        assignedTo: selectedConversation.assigned_to || null,
        escalatedToManager: Boolean(selectedConversation.escalated_to_manager),
        escalationReason: selectedConversation.escalation_reason || ''
      });
      setHandoffNotice('دسته‌بندی تیکت به‌روزرسانی شد.');
    } catch {
      // The shared handler has already surfaced the error.
    }
  };

  const handlePriorityChange = async (priority: SupportTicketPriority) => {
    if (!selectedConversation) return;
    try {
      await persistTriage(selectedConversation, {
        category: selectedConversation.category || 'general',
        priority,
        assignedTo: selectedConversation.assigned_to || null,
        escalatedToManager: Boolean(selectedConversation.escalated_to_manager),
        escalationReason: selectedConversation.escalation_reason || ''
      });
      setHandoffNotice('اولویت تیکت به‌روزرسانی شد.');
    } catch {
      // The shared handler has already surfaced the error.
    }
  };

  const openAssignmentDialog = async () => {
    if (isAgentsLoading) return;
    setIsAssignDialogOpen(true);
    setIsAgentsLoading(true);
    setError('');
    try {
      const agents = await listSupportAgents();
      setSupportAgents(agents);
      setSelectedAgentId(agents[0]?.id || '');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'فهرست پشتیبان‌ها بارگذاری نشد.');
    } finally {
      setIsAgentsLoading(false);
    }
  };

  const handleAssign = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedConversation || !selectedAgentId || !assignmentReason.trim()) return;
    try {
      await persistTriage(selectedConversation, {
        category: selectedConversation.category || 'general',
        priority: selectedConversation.priority || 'normal',
        assignedTo: selectedAgentId,
        assignmentReason: assignmentReason.trim(),
        escalatedToManager: Boolean(selectedConversation.escalated_to_manager),
        escalationReason: selectedConversation.escalation_reason || ''
      });
      setIsAssignDialogOpen(false);
      setAssignmentReason('');
      setHandoffNotice('تیکت با موفقیت به پشتیبان انتخاب‌شده ارجاع شد.');
    } catch {
      // The shared handler has already surfaced the error.
    }
  };

  const handleEscalate = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedConversation || escalationReason.trim().length < 3) return;
    try {
      await persistTriage(selectedConversation, {
        category: selectedConversation.category || 'general',
        priority: 'urgent',
        assignedTo: selectedConversation.assigned_to || null,
        escalatedToManager: true,
        escalationReason: escalationReason.trim()
      });
      setIsEscalationFormOpen(false);
      setEscalationReason('');
      setHandoffNotice('تیکت با اولویت فوری به مدیر گزارش شد.');
    } catch {
      // The shared handler has already surfaced the error.
    }
  };

  const canSend = Boolean(selectedConversation && selectedConversation.status !== 'closed' && draft.trim());
  const canHandoff = !isSupport && selectedConversation &&
    (selectedConversation.status === 'open' || selectedConversation.status === 'answered');
  const activeInboxCount = conversations.filter(conversation => conversation.status !== 'closed').length;
  const archivedInboxCount = conversations.filter(conversation => conversation.status === 'closed').length;
  const unreadInboxCount = conversations.filter(conversation => conversation.status !== 'closed' && conversation.is_unread).length;
  const pageCount = Math.max(1, Math.ceil(inboxTotal / 25));

  return (
    <section
      id={isSupport ? 'support-workspace-fullscreen' : undefined}
      className={isSupport
        ? 'flex min-h-[65vh] flex-col rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:p-4 lg:h-[calc(100vh-6.5rem)]'
        : 'rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6'}
      dir="rtl"
    >
      {!isSupport && (
        <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-black text-slate-800">
              <MessageCircle className="h-5 w-5 text-teal-600" />
              پشتیبانی هابینو
            </h2>
            <p className="mt-1 text-xs text-slate-500">پرسش خود را مطرح کنید؛ در صورت نیاز آن را به کارشناس ارجاع دهید.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleManualRefresh()}
              disabled={isRefreshing}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw className={`h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`} />
              تازه‌سازی گفتگوها
            </button>
            <button
              type="button"
              onClick={() => { setIsNewConversation(value => !value); setDraft(''); setError(''); }}
              className="inline-flex items-center gap-2 rounded-xl bg-teal-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-teal-700"
            >
              <Plus className="h-4 w-4" />
              درخواست جدید
            </button>
          </div>
        </header>
      )}

      {error && (
        <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
          {canHandoff && selectedConversation && (
            <button
              type="button"
              disabled={isHandoffLoading}
              onClick={() => void handleHandoff(selectedConversation.id)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-amber-700 disabled:opacity-50"
            >
              {isHandoffLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Headphones className="h-3.5 w-3.5" />}
              ارجاع فوری به کارشناس پشتیبانی
            </button>
          )}
        </div>
      )}

      {handoffNotice && (
        <div role="status" className="mb-4 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          <span>{handoffNotice}</span>
        </div>
      )}

      {!isSupport && (
        <p className="mb-4 rounded-xl bg-amber-50 px-3 py-2 text-[11px] leading-5 text-amber-800">
          دستیار هوشمند فقط راهنمایی می‌کند و به اسناد یا عملیات مالی دسترسی ندارد. پیام‌های درخواست به سرویس هوش مصنوعی پیکربندی‌شده برای هابینو ارسال می‌شوند؛ رمز، کد یک‌بارمصرف یا اطلاعات محرمانهٔ بانکی را وارد نکنید.
        </p>
      )}

      {isSupport ? (
        selectedConversation ? (
          <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white">
            <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
              <div className="flex min-w-0 items-center gap-3">
                <button
                  type="button"
                  onClick={() => { setSelectedId(null); setError(''); setHandoffNotice(''); }}
                  className="inline-flex shrink-0 items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
                >
                  <ArrowRight className="h-4 w-4" />
                  بازگشت به لیست تیکت‌ها
                </button>
                <div className="min-w-0">
                  <h2 className="truncate text-sm font-black text-slate-900">{selectedConversation.subject}</h2>
                  <p className="mt-1 truncate text-[11px] text-slate-500">
                    {selectedConversation.tenant_name || tenantNames.get(selectedConversation.tenant_id) || selectedConversation.tenant_id}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className={`rounded-lg border-r-4 px-3 py-1.5 text-[11px] font-bold ${ticketStatusClass(selectedConversation)}`}>
                  {ticketStatusText(selectedConversation)}
                </span>
                <button
                  type="button"
                  onClick={() => setIsTenantDrawerOpen(true)}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-[11px] font-bold text-slate-700 hover:bg-slate-50"
                >
                  <Users className="h-4 w-4" />
                  پرونده مستأجر
                </button>
              </div>
            </header>

            <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 bg-slate-50/70 px-4 py-3">
              <button
                type="button"
                disabled={isArchiveLoading}
                onClick={() => selectedConversation.status === 'closed' ? void handleReopen() : void handleClose()}
                className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-[11px] font-bold disabled:opacity-50 ${
                  selectedConversation.status === 'closed'
                    ? 'bg-sky-100 text-sky-800 hover:bg-sky-200'
                    : 'bg-slate-800 text-white hover:bg-slate-700'
                }`}
              >
                {isArchiveLoading
                  ? <Loader2 className="h-4 w-4 animate-spin" />
                  : selectedConversation.status === 'closed'
                    ? <ArchiveRestore className="h-4 w-4" />
                    : <Archive className="h-4 w-4" />}
                {selectedConversation.status === 'closed' ? 'بازگردانی از بایگانی' : 'بایگانی گفتگو'}
              </button>
              <label className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-bold text-slate-600">
                دسته‌بندی تیکت
                <select
                  aria-label="دسته‌بندی تیکت"
                  value={selectedConversation.category || 'general'}
                  disabled={isTriageLoading || selectedConversation.status === 'closed'}
                  onChange={event => void handleCategoryChange(event.target.value as SupportTicketCategory)}
                  className="rounded-md border-0 bg-transparent py-1 text-[11px] font-semibold text-slate-800 outline-none"
                >
                  {Object.entries(categoryLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </label>
              <label className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-bold text-slate-600">
                اولویت
                <select
                  aria-label="اولویت تیکت"
                  value={selectedConversation.priority || 'normal'}
                  disabled={isTriageLoading || selectedConversation.status === 'closed' || selectedConversation.escalated_to_manager}
                  onChange={event => void handlePriorityChange(event.target.value as SupportTicketPriority)}
                  className="rounded-md border-0 bg-transparent py-1 text-[11px] font-semibold text-slate-800 outline-none"
                >
                  <option value="normal">عادی</option>
                  <option value="high">بالا</option>
                  <option value="urgent">فوری</option>
                </select>
              </label>
              <button
                type="button"
                disabled={isTriageLoading || selectedConversation.status === 'closed'}
                onClick={() => void openAssignmentDialog()}
                className="inline-flex items-center gap-2 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-[11px] font-bold text-indigo-800 hover:bg-indigo-100 disabled:opacity-50"
              >
                {isTriageLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Users className="h-4 w-4" />}
                ارجاع به پشتیبان دیگر
              </button>
              <button
                type="button"
                disabled={isTriageLoading || selectedConversation.status === 'closed'}
                onClick={() => setIsEscalationFormOpen(value => !value)}
                className="inline-flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] font-bold text-rose-800 hover:bg-rose-100 disabled:opacity-50"
              >
                <Flag className="h-4 w-4" />
                {selectedConversation.escalated_to_manager ? 'ویرایش گزارش مدیر' : 'گزارش به مدیر'}
              </button>
              <button
                type="button"
                disabled={isCopilotWorking || selectedConversation.status === 'closed'}
                onClick={() => void handleSupportCopilot()}
                className="inline-flex items-center gap-2 rounded-lg border border-violet-200 bg-violet-50 px-3 py-2 text-[11px] font-bold text-violet-800 hover:bg-violet-100 disabled:opacity-50"
              >
                {isCopilotWorking ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                پیشنهاد پاسخ و خلاصه هوشمند
              </button>
              <span className="mr-auto text-[10px] font-semibold text-slate-500">
                اولویت: {selectedConversation.priority === 'urgent' ? 'فوری' : selectedConversation.priority === 'high' ? 'بالا' : 'عادی'}
              </span>
            </div>

            {copilotSummary && (
              <p role="status" className="whitespace-pre-wrap border-b border-violet-100 bg-violet-50 px-4 py-3 text-xs leading-6 text-violet-900">
                {copilotSummary}
              </p>
            )}

            {isEscalationFormOpen && (
              <form onSubmit={handleEscalate} className="flex flex-wrap items-end gap-2 border-b border-rose-100 bg-rose-50/70 px-4 py-3">
                <label className="min-w-[220px] flex-1 text-[11px] font-bold text-rose-900">
                  دلیل گزارش به مدیر
                  <textarea
                    value={escalationReason}
                    onChange={event => setEscalationReason(event.target.value)}
                    maxLength={500}
                    minLength={3}
                    required
                    rows={2}
                    placeholder="دلیل کوتاه و روشن گزارش را بنویسید"
                    className="mt-1 w-full resize-y rounded-lg border border-rose-200 bg-white px-3 py-2 text-xs font-normal text-slate-800"
                  />
                </label>
                <button type="submit" disabled={isTriageLoading || escalationReason.trim().length < 3} className="rounded-lg bg-rose-700 px-4 py-2.5 text-[11px] font-bold text-white disabled:opacity-50">
                  {isTriageLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : 'ثبت گزارش فوری'}
                </button>
                <button type="button" onClick={() => setIsEscalationFormOpen(false)} className="rounded-lg px-3 py-2.5 text-[11px] font-bold text-slate-600 hover:bg-white">انصراف</button>
              </form>
            )}

            <div className="flex-1 space-y-3 overflow-y-auto bg-slate-50/70 p-4">
              {timelineItems.map(item => item.kind === 'event' ? (() => {
                const presentation = ticketEventPresentation(item.event);
                return (
                  <article key={`event-${item.event.id}`} className="mx-auto max-w-2xl rounded-xl border px-4 py-3 text-center shadow-sm">
                    <div className={`inline-flex rounded-lg border px-3 py-1.5 text-[11px] font-black ${presentation.color}`}>
                      {presentation.label}
                    </div>
                    {presentation.detail && <p className="mt-2 whitespace-pre-wrap text-xs text-slate-700">{presentation.detail}</p>}
                    <p className="mt-2 text-[10px] text-slate-500">
                      {item.event.actor_name} · {new Date(item.event.created_at).toLocaleString('fa-IR')}
                    </p>
                  </article>
                );
              })() : (() => {
                const message = item.message;
                const isOwn = message.sender_type === 'support';
                const senderProfile = message.sender_id ? senderProfiles[message.sender_id] : undefined;
                const name = message.sender_type === 'assistant'
                  ? 'دستیار هابینو'
                  : isOwn
                    ? (message.sender_id === currentUser?.id ? currentUser.fullName : 'کارشناس هابینو')
                    : senderProfile?.fullName || 'مستأجر';
                return (
                  <div key={`message-${message.id}`} className={`flex ${isOwn ? 'justify-start' : 'justify-end'}`}>
                    <div className={`max-w-[88%] rounded-2xl px-3.5 py-3 text-sm leading-6 ${
                      isOwn ? 'rounded-tr-sm bg-teal-600 text-white' :
                        message.sender_type === 'assistant' ? 'rounded-tl-sm border border-violet-100 bg-violet-50 text-slate-800' :
                          'rounded-tl-sm border border-slate-200 bg-white text-slate-800'
                    }`}>
                      <div className={`mb-1 flex items-center gap-1.5 text-[10px] font-bold ${isOwn ? 'text-teal-50' : 'text-slate-500'}`}>
                        {message.sender_type === 'assistant' ? <Bot className="h-3.5 w-3.5" /> : message.sender_type === 'support' ? <Headphones className="h-3.5 w-3.5" /> : <UserRound className="h-3.5 w-3.5" />}
                        {name}
                      </div>
                      <p className="whitespace-pre-wrap break-words">{message.content}</p>
                      <time className={`mt-1 block text-left text-[9px] ${isOwn ? 'text-teal-100' : 'text-slate-400'}`}>
                        {new Date(message.created_at).toLocaleString('fa-IR')}
                      </time>
                    </div>
                  </div>
                );
              })())}
              {messages.length === 0 && ticketEvents.length === 0 && !loading && (
                <p className="py-8 text-center text-xs text-slate-400">هنوز پیامی در این گفتگو ثبت نشده است.</p>
              )}
              {isAssistantWorking && <p className="flex items-center gap-2 text-xs text-violet-700"><Loader2 className="h-4 w-4 animate-spin" />دستیار در حال آماده‌سازی پاسخ است...</p>}
              <div ref={messagesEndRef} />
            </div>

            <footer className="border-t border-slate-100 p-3">
              {selectedConversation.status === 'closed' ? (
                <p className="py-2 text-center text-xs text-slate-500">این گفتگو بایگانی شده و فقط قابل مشاهده است.</p>
              ) : (
                <>
                  <div className="mb-2 flex flex-wrap items-center gap-1.5">
                    <span className="text-[10px] font-bold text-slate-600">پاسخ آماده:</span>
                    {SUPPORT_MACROS.map(macro => (
                      <button key={macro.id} type="button" onClick={() => setDraft(macro.content)} className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[9px] font-semibold text-slate-700 hover:bg-teal-50">
                        {macro.title}
                      </button>
                    ))}
                  </div>
                  <form onSubmit={handleSend} className="flex items-end gap-2">
                    <textarea
                      value={draft}
                      onChange={event => setDraft(event.target.value)}
                      maxLength={4000}
                      rows={3}
                      placeholder="پاسخ کارشناس..."
                      className="min-h-[64px] flex-1 resize-y rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-teal-500"
                    />
                    <button type="submit" disabled={!canSend || isSending} aria-label="ارسال پیام" className="rounded-xl bg-teal-600 p-3 text-white hover:bg-teal-700 disabled:opacity-50">
                      {isSending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                    </button>
                  </form>
                </>
              )}
            </footer>

            {isAssignDialogOpen && (
              <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/40 p-4" role="presentation">
                <form onSubmit={handleAssign} role="dialog" aria-modal="true" aria-labelledby="support-assignment-title" className="w-full max-w-md space-y-4 rounded-2xl bg-white p-5 shadow-2xl">
                  <div className="flex items-center justify-between">
                    <h3 id="support-assignment-title" className="font-black text-slate-900">ارجاع به پشتیبان دیگر</h3>
                    <button type="button" onClick={() => setIsAssignDialogOpen(false)} aria-label="بستن" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><X className="h-4 w-4" /></button>
                  </div>
                  <label className="block text-xs font-bold text-slate-700">
                    پشتیبان مقصد
                    <select
                      value={selectedAgentId}
                      onChange={event => setSelectedAgentId(event.target.value)}
                      disabled={isAgentsLoading || supportAgents.length === 0}
                      required
                      className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm"
                    >
                      {isAgentsLoading && <option value="">در حال بارگذاری...</option>}
                      {!isAgentsLoading && supportAgents.length === 0 && <option value="">پشتیبان دیگری در دسترس نیست</option>}
                      {supportAgents.map(agent => <option key={agent.id} value={agent.id}>{agent.full_name}</option>)}
                    </select>
                  </label>
                  <label className="block text-xs font-bold text-slate-700">
                    علت ارجاع
                    <textarea
                      value={assignmentReason}
                      onChange={event => setAssignmentReason(event.target.value)}
                      maxLength={500}
                      required
                      rows={3}
                      placeholder="یادداشت کوتاه برای پشتیبان مقصد"
                      className="mt-1.5 w-full resize-y rounded-lg border border-slate-200 px-3 py-2 text-sm font-normal"
                    />
                  </label>
                  <div className="flex justify-end gap-2">
                    <button type="button" onClick={() => setIsAssignDialogOpen(false)} className="rounded-lg px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100">انصراف</button>
                    <button type="submit" disabled={isTriageLoading || isAgentsLoading || !selectedAgentId || !assignmentReason.trim()} className="rounded-lg bg-indigo-700 px-4 py-2 text-xs font-bold text-white disabled:opacity-50">
                      {isTriageLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : 'ثبت ارجاع'}
                    </button>
                  </div>
                </form>
              </div>
            )}

            {isTenantDrawerOpen && createPortal(
              <div dir="rtl" className="fixed inset-0 z-[70] bg-slate-950/40 backdrop-blur-[1px]" onClick={() => setIsTenantDrawerOpen(false)}>
                <aside
                  role="dialog"
                  aria-modal="true"
                  aria-label="پرونده ۳۶۰ درجه مستأجر"
                  onClick={event => event.stopPropagation()}
                  className="absolute inset-y-0 right-0 w-full max-w-[94vw] space-y-4 overflow-y-auto bg-white p-5 shadow-2xl sm:w-[440px] md:w-[480px]"
                >
                  {(() => {
                    const tenant = tenantsById.get(selectedConversation.tenant_id);
                    const subscription = tenant?.subscription;
                    return (
                      <>
                        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                          <div>
                            <h3 className="font-black text-slate-900">پرونده ۳۶۰ درجه مستأجر</h3>
                            <p className="mt-1 text-xs text-slate-500">{selectedConversation.tenant_name || tenant?.name || selectedConversation.tenant_id}</p>
                          </div>
                          <button type="button" onClick={() => setIsTenantDrawerOpen(false)} className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-100" aria-label="بستن پرونده">
                            <X className="h-4 w-4" />
                            بستن پرونده
                          </button>
                        </div>
                        <section className="space-y-1.5 rounded-xl bg-slate-50 p-3 text-xs">
                          <p className="font-bold text-slate-800">مالک: {tenant?.ownerName || 'ثبت‌نشده'}</p>
                          <p className="text-slate-600">موبایل: {tenant?.ownerPhone || 'ثبت‌نشده'}</p>
                          <p className="text-slate-600">پلن: {subscription?.planNameFa || 'نامشخص'}</p>
                          <p className="text-slate-600">وضعیت: {tenant?.status === 'suspended' || subscription?.isSuspended ? 'تعلیق‌شده' : subscription?.status || 'نامشخص'}</p>
                          <p className="text-slate-600">مشاهدهٔ فقط‌خواندنی: {previewConsentActive ? 'مجاز با رضایت مستأجر' : 'نیازمند ثبت دلیل'}</p>
                        </section>
                        {mode === 'support' && (
                          <section className="grid gap-2 rounded-xl border border-indigo-100 bg-indigo-50/40 p-3">
                            <h4 className="text-xs font-black text-indigo-950">بازبینی لاگ‌های همین مستأجر</h4>
                            <button
                              type="button"
                              onClick={() => setAuditReviewView('security')}
                              className="w-full rounded-lg bg-indigo-700 px-3 py-2 text-xs font-bold text-white hover:bg-indigo-800"
                            >
                              بازبینی و دانلود لاگ امنیتی (کی/چه کاری)
                            </button>
                            <button
                              type="button"
                              onClick={() => setAuditReviewView('technical')}
                              className="w-full rounded-lg border border-indigo-200 bg-white px-3 py-2 text-xs font-bold text-indigo-800 hover:bg-indigo-50"
                            >
                              لاگ فنی و همگام‌سازی
                            </button>
                          </section>
                        )}
                        {onRequestReadOnlyPreview && (
                          <form onSubmit={event => { event.preventDefault(); void handleReadOnlyPreview(); }} className="space-y-2 rounded-xl border border-sky-100 p-3">
                            <h4 className="text-xs font-black text-slate-800">مشاهده فقط‌خواندنی صفحه کاربر</h4>
                            <input value={previewReason} onChange={event => setPreviewReason(event.target.value)} maxLength={180} placeholder="دلیل مشاهده" className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs" />
                            <button type="submit" disabled={previewLoading || (!previewConsentActive && previewReason.trim().length < 8)} className="w-full rounded-lg bg-indigo-700 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">
                              {previewLoading ? 'در حال آماده‌سازی...' : 'شروع مشاهده زمان‌دار'}
                            </button>
                          </form>
                        )}
                        <button type="button" disabled={diagnosticLoading} onClick={() => void handleAttachDiagnostics(selectedConversation.tenant_id)} className="w-full rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-bold text-sky-800 disabled:opacity-50">
                          {diagnosticLoading ? 'در حال دریافت...' : 'دریافت خطاهای اخیر مستأجر'}
                        </button>
                        {onQuickCreateSupportNote && (
                          <form onSubmit={handleQuickCreateNote} className="space-y-2 rounded-xl border border-indigo-100 p-3">
                            <h4 className="text-xs font-black text-slate-800">ثبت یادداشت تماس</h4>
                            <select value={quickNoteCategory} onChange={event => setQuickNoteCategory(event.target.value as SupportNoteCategory)} className="w-full rounded-lg border border-slate-200 bg-white px-2 py-2 text-xs" aria-label="دسته‌بندی یادداشت پشتیبانی">
                              <option value="onboarding">راهنمایی اولیه</option>
                              <option value="license">لایسنس</option>
                              <option value="accounting_fix">اصلاح حسابداری</option>
                              <option value="bug_report">گزارش خطا</option>
                            </select>
                            <textarea value={quickNoteContent} onChange={event => setQuickNoteContent(event.target.value)} maxLength={2000} rows={3} required placeholder="نتیجه تماس یا اقدام انجام‌شده..." className="w-full resize-y rounded-lg border border-slate-200 p-2 text-xs" />
                            <button type="submit" disabled={quickNoteSaving || !quickNoteContent.trim()} className="w-full rounded-lg bg-indigo-700 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">{quickNoteSaving ? 'در حال ثبت...' : 'ثبت یادداشت تماس'}</button>
                          </form>
                        )}
                        {contextError && <p role="alert" className="rounded-lg bg-rose-50 p-2 text-xs text-rose-700">{contextError}</p>}
                        <section>
                          <h4 className="mb-2 text-xs font-bold text-slate-700">تاریخچه کامل تماس‌ها و یادداشت‌ها</h4>
                          {supportNotes.length ? supportNotes.map(note => <article key={note.id} className="mb-2 rounded-lg bg-slate-50 p-3">
                            <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-500">
                              <span className="font-bold text-slate-700">{note.authorId === currentUser?.id ? currentUser.fullName : `کارشناس ${note.authorId.slice(0, 8)}`}</span>
                              <span className="rounded bg-indigo-50 px-2 py-0.5 font-semibold text-indigo-700">{supportNoteCategoryLabels[note.category]}</span>
                            </div>
                            <p className="mt-2 whitespace-pre-wrap break-words text-xs leading-5 text-slate-700">{note.content}</p>
                            <time className="mt-2 block text-[10px] text-slate-400">{new Date(note.timestamp).toLocaleString('fa-IR')}</time>
                          </article>) : !contextError && <p className="text-xs text-slate-400">یادداشتی ثبت نشده است.</p>}
                        </section>
                        <section>
                          <h4 className="mb-2 text-xs font-bold text-slate-700">خطاها و همگام‌سازی اخیر</h4>
                          {supportEvents.length ? supportEvents.map(event => <article key={event.id} className="mb-2 rounded-lg border border-amber-100 bg-amber-50 p-3">
                            <p className="text-xs font-bold text-amber-900">{event.action}</p>
                            <p className="mt-1 text-[10px] text-amber-800">{event.outcome} · {event.reasonCode || 'بدون کد علت'}</p>
                            <time className="mt-1 block text-[10px] text-amber-700">{new Date(event.createdAt).toLocaleString('fa-IR')}</time>
                          </article>) : !contextError && <p className="text-xs text-slate-400">خطای اخیری ثبت نشده است.</p>}
                        </section>
                      </>
                    );
                  })()}
                </aside>
              </div>,
              document.body
            )}
            {auditReviewView && mode === 'support' && createPortal(
              <div
                dir="rtl"
                className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-sm"
                onClick={() => setAuditReviewView(null)}
              >
                <section
                  role="dialog"
                  aria-modal="true"
                  aria-label="بازبینی لاگ‌های مستأجر"
                  onClick={event => event.stopPropagation()}
                  className="flex max-h-[94vh] w-full max-w-7xl flex-col overflow-hidden rounded-2xl bg-slate-50 shadow-2xl"
                >
                  <header className="flex items-center justify-between gap-3 border-b border-slate-200 bg-white p-4">
                    <div>
                      <h3 className="text-sm font-black text-slate-900">لاگ‌های مستأجر «{selectedConversation.tenant_name || tenantsById.get(selectedConversation.tenant_id)?.name || selectedConversation.tenant_id}»</h3>
                      <p className="mt-1 text-[11px] text-slate-500">میز کار پشتیبانی بدون تغییر انتخاب مستأجر باز می‌ماند.</p>
                    </div>
                    <button type="button" onClick={() => setAuditReviewView(null)} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50">
                      بستن
                    </button>
                  </header>
                  <div className="min-h-0 overflow-y-auto p-4">
                    <SystemAuditLogPanel
                      tenantId={selectedConversation.tenant_id}
                      tenantName={selectedConversation.tenant_name || tenantsById.get(selectedConversation.tenant_id)?.name}
                      consentActive={previewConsentActive}
                      initialView={auditReviewView}
                    />
                  </div>
                </section>
              </div>,
              document.body
            )}
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white">
            <header className="space-y-3 border-b border-slate-200 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-black text-slate-900">
                    {supportWorkspaceView === 'notes'
                      ? 'تماس‌ها و یادداشت‌های پشتیبانی'
                      : supportWorkspaceView === 'directory'
                        ? 'فهرست مستأجران'
                        : 'میز کار پشتیبانی'}
                  </h2>
                  <p className="mt-1 text-[11px] text-slate-500">
                    {supportWorkspaceView === 'notes'
                      ? 'جستجو، ثبت و مرور کامل سوابق تماس مستأجران'
                      : supportWorkspaceView === 'directory'
                        ? `${filteredDirectoryTenants.length.toLocaleString('fa-IR')} مستأجر`
                        : `${inboxTotal.toLocaleString('fa-IR')} تیکت مطابق فیلتر`}
                  </p>
                </div>
                <button type="button" disabled={isRefreshing || tenantsLoading} onClick={() => void handleManualRefresh()} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-[11px] font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-50">
                  <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
                  تازه‌سازی
                </button>
              </div>
              <div className="flex flex-wrap gap-2" role="tablist" aria-label="نمای میز کار پشتیبانی">
                <button
                  type="button"
                  role="tab"
                  aria-selected={supportWorkspaceView === 'inbox'}
                  onClick={() => setSupportWorkspaceView('inbox')}
                  className={`rounded-lg px-3 py-2 text-[11px] font-bold transition-colors ${supportWorkspaceView === 'inbox' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
                >
                  صف تیکت‌ها
                </button>
                <button
                  type="button"
                  role="tab"
                  data-support-tab="directory"
                  aria-selected={supportWorkspaceView === 'directory'}
                  onClick={() => { setSupportWorkspaceView('directory'); setSelectedId(null); }}
                  className={`rounded-lg px-3 py-2 text-[11px] font-bold transition-colors ${supportWorkspaceView === 'directory' ? 'bg-teal-700 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
                >
                  فهرست مستأجران
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={supportWorkspaceView === 'notes'}
                  onClick={() => { setSupportWorkspaceView('notes'); setSelectedId(null); }}
                  className={`rounded-lg px-3 py-2 text-[11px] font-bold transition-colors ${supportWorkspaceView === 'notes' ? 'bg-indigo-700 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
                >
                  تماس‌ها و یادداشت‌های پشتیبانی
                </button>
              </div>
              {supportWorkspaceView === 'inbox' && (
                <>
                  <div className="flex flex-wrap gap-2" role="tablist" aria-label="فیلتر تیکت‌ها">
                    {(Object.keys(inboxViewLabels) as SupportInboxView[]).map(view => (
                      <button
                        key={view}
                        type="button"
                        role="tab"
                        aria-selected={inboxView === view}
                        onClick={() => { setInboxView(view); setInboxPage(0); setSelectedId(null); setHandoffNotice(''); }}
                        className={`rounded-lg px-3 py-2 text-[11px] font-bold transition-colors ${inboxView === view ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
                      >
                        {inboxViewLabels[view]}
                      </button>
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <label className="relative min-w-[220px] flex-1">
                      <Search className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <input
                        value={tenantSearch}
                        onChange={event => { setTenantSearch(event.target.value); setInboxPage(0); }}
                        placeholder="جستجوی موضوع یا نام مستأجر"
                        aria-label="جستجوی تیکت‌ها"
                        className="w-full rounded-lg border border-slate-200 py-2.5 pr-9 pl-3 text-xs outline-none focus:border-teal-500"
                      />
                    </label>
                    <select
                      aria-label="فیلتر دسته‌بندی تیکت"
                      value={inboxCategory}
                      onChange={event => { setInboxCategory(event.target.value as SupportTicketCategory | ''); setInboxPage(0); }}
                      className="min-w-[150px] rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-xs text-slate-700"
                    >
                      <option value="">همه دسته‌بندی‌ها</option>
                      {Object.entries(categoryLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                    </select>
                  </div>
                </>
              )}
            </header>
            {supportWorkspaceView === 'inbox' ? (
              <>
            <div className="min-h-0 flex-1 overflow-y-auto">
              {conversations.map(conversation => (
                <button
                  key={conversation.id}
                  type="button"
                  onClick={() => void handleSelectConversation(conversation.id)}
                  className={`flex w-full items-center gap-3 border-b border-slate-100 border-r-4 px-4 py-3 text-right transition-colors hover:bg-slate-50 ${ticketStatusClass(conversation)}`}
                >
                  {conversation.is_unread ? <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-blue-600" title="خوانده‌نشده" /> : <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-transparent" />}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs font-black text-slate-800">{conversation.subject}</span>
                    <span className="mt-1 block truncate text-[11px] text-slate-500">{conversation.tenant_name || tenantNames.get(conversation.tenant_id) || conversation.tenant_id}</span>
                  </span>
                  <span className="hidden max-w-[190px] truncate text-[10px] font-semibold text-slate-600 sm:block">
                    {conversation.escalated_to_manager ? 'گزارش‌شده به مدیر' : conversation.assigned_to_name || 'بدون مسئول'}
                  </span>
                  <span className={`shrink-0 rounded-full px-2 py-1 text-[9px] font-bold ${ticketStatusClass(conversation).split(' ').filter(token => token.startsWith('bg-') || token.startsWith('text-')).join(' ')}`}>
                    {ticketStatusText(conversation)}
                  </span>
                  <time className="w-[82px] shrink-0 text-left text-[9px] text-slate-400">
                    {new Date(conversation.last_message_at || conversation.updated_at).toLocaleString('fa-IR', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                  </time>
                </button>
              ))}
              {!loading && conversations.length === 0 && <p className="p-8 text-center text-xs text-slate-400">تیکتی مطابق فیلترهای انتخاب‌شده پیدا نشد.</p>}
              {loading && conversations.length === 0 && <p className="flex items-center justify-center gap-2 p-8 text-xs text-slate-500"><Loader2 className="h-4 w-4 animate-spin" />در حال بارگذاری تیکت‌ها...</p>}
            </div>
            <footer className="flex items-center justify-between border-t border-slate-100 px-4 py-3">
              <span className="text-[10px] text-slate-500">صفحه {(inboxPage + 1).toLocaleString('fa-IR')} از {pageCount.toLocaleString('fa-IR')}</span>
              <div className="flex gap-2">
                <button type="button" disabled={inboxPage <= 0 || loading} onClick={() => setInboxPage(page => Math.max(0, page - 1))} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-2 text-[10px] font-bold text-slate-600 disabled:opacity-40"><ChevronRight className="h-3.5 w-3.5" />صفحه قبل</button>
                <button type="button" disabled={inboxPage + 1 >= pageCount || loading} onClick={() => setInboxPage(page => Math.min(pageCount - 1, page + 1))} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-2 text-[10px] font-bold text-slate-600 disabled:opacity-40">صفحه بعد<ChevronLeft className="h-3.5 w-3.5" /></button>
              </div>
            </footer>
              </>
            ) : supportWorkspaceView === 'directory' ? (
              <div id="support-integrated-tenant-directory" className="min-h-0 flex-1 overflow-y-auto p-4">
                <div className="mb-4 flex flex-wrap items-center gap-2">
                  <label className="relative min-w-[220px] flex-1">
                    <Search className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type="search"
                      value={directorySearch}
                      onChange={event => { setDirectorySearch(event.target.value); setDirectoryPage(0); }}
                      placeholder="جستجوی نام مستأجر یا راه تماس"
                      aria-label="جستجوی فهرست مستأجران"
                      className="w-full rounded-lg border border-slate-200 py-2.5 pr-9 pl-3 text-xs outline-none focus:border-teal-500"
                    />
                  </label>
                  {tenantsLoading && <span role="status" className="text-[11px] text-slate-500">در حال دریافت فهرست...</span>}
                </div>
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {visibleDirectoryTenants.map(tenant => {
                    const isSelected = tenant.id === selectedTenantId;
                    return (
                      <article
                        key={tenant.id}
                        className={`min-w-0 rounded-xl border p-3 ${isSelected ? 'border-teal-500 bg-teal-50/60' : 'border-slate-200 bg-white'}`}
                      >
                        <button
                          type="button"
                          onClick={() => onSelectTenant?.(tenant.id)}
                          aria-pressed={isSelected}
                          className="w-full min-w-0 text-right"
                        >
                          <span className="block truncate text-xs font-black text-slate-900">{tenant.name}</span>
                          <span className="mt-1 block truncate text-[11px] text-slate-600">
                            {tenant.ownerName || 'مالک ثبت نشده'}
                          </span>
                          <span className="mt-1 block truncate text-[10px] text-slate-500" dir="ltr">
                            {tenant.ownerPhone || tenant.ownerEmail || 'راه تماس ثبت نشده'}
                          </span>
                        </button>
                        <div className="mt-3 flex flex-wrap gap-2 border-t border-slate-100 pt-2">
                          <button
                            type="button"
                            onClick={() => onSelectTenant?.(tenant.id)}
                            className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-[10px] font-bold text-slate-700 hover:bg-slate-50"
                          >
                            انتخاب
                          </button>
                          {onEditTenant && (
                            <button
                              type="button"
                              onClick={() => onEditTenant(tenant.id)}
                              className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-[10px] font-bold text-slate-700 hover:bg-slate-50"
                            >
                              ویرایش
                            </button>
                          )}
                          {onOpenTenantLicense && (
                            <button
                              type="button"
                              onClick={() => onOpenTenantLicense(tenant.id)}
                              className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-[10px] font-bold text-slate-700 hover:bg-slate-50"
                            >
                              لایسنس
                            </button>
                          )}
                        </div>
                      </article>
                    );
                  })}
                  {!tenantsLoading && filteredDirectoryTenants.length === 0 && (
                    <p className="col-span-full rounded-xl border border-dashed border-slate-200 p-8 text-center text-xs text-slate-500">
                      مستأجری مطابق جستجو پیدا نشد.
                    </p>
                  )}
                </div>
                <footer className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3">
                  <span className="text-[10px] text-slate-500">
                    صفحه {(directoryPage + 1).toLocaleString('fa-IR')} از {directoryPageCount.toLocaleString('fa-IR')}
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={directoryPage <= 0}
                      onClick={() => setDirectoryPage(page => Math.max(0, page - 1))}
                      className="rounded-lg border border-slate-200 px-3 py-2 text-[10px] font-bold text-slate-600 disabled:opacity-40"
                    >
                      صفحه قبل
                    </button>
                    <button
                      type="button"
                      disabled={directoryPage + 1 >= directoryPageCount}
                      onClick={() => setDirectoryPage(page => Math.min(directoryPageCount - 1, page + 1))}
                      className="rounded-lg border border-slate-200 px-3 py-2 text-[10px] font-bold text-slate-600 disabled:opacity-40"
                    >
                      صفحه بعد
                    </button>
                  </div>
                </footer>
              </div>
            ) : (
              <div className="min-h-0 flex-1 overflow-y-auto space-y-5 p-4">
                <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
                  <section className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
                    <h3 className="text-sm font-black text-slate-800">انتخاب تماس‌گیرنده</h3>
                    <label className="block text-xs font-bold text-slate-700">
                      جستجو بر اساس نام کسب‌وکار یا موبایل مالک
                      <input
                        value={supportNotesSearch}
                        onChange={event => setSupportNotesSearch(event.target.value)}
                        placeholder="نام یا شماره موبایل"
                        className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-xs font-normal"
                      />
                    </label>
                    <label className="block text-xs font-bold text-slate-700">
                      مستأجر
                      <select
                        value={supportNotesTenantId}
                        onChange={event => setSupportNotesTenantId(event.target.value)}
                        className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-xs"
                      >
                        <option value="">انتخاب مستأجر</option>
                        {supportNotesTenantId && tenantsById.has(supportNotesTenantId) &&
                          !filteredSupportNoteTenants.some(tenant => tenant.id === supportNotesTenantId) && (
                            <option value={supportNotesTenantId}>
                              {tenantsById.get(supportNotesTenantId)?.name || supportNotesTenantId}
                            </option>
                          )}
                        {filteredSupportNoteTenants.map(tenant => (
                          <option key={tenant.id} value={tenant.id}>
                            {tenant.name} · {tenant.ownerPhone || tenant.ownerName || tenant.id}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="block text-xs font-bold text-slate-700">
                      فیلتر دسته‌بندی تماس
                      <select
                        value={supportNotesCategory}
                        onChange={event => setSupportNotesCategory(event.target.value as SupportNoteCategory | '')}
                        className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-xs"
                      >
                        <option value="">همه دسته‌بندی‌ها</option>
                        {Object.entries(supportNoteCategoryLabels).map(([value, label]) => (
                          <option key={value} value={value}>{label}</option>
                        ))}
                      </select>
                    </label>
                  </section>

                  {onQuickCreateSupportNote && supportNotesTenantId && (
                    <form onSubmit={handleQuickCreateNote} className="space-y-3 rounded-xl border border-indigo-100 bg-indigo-50/40 p-4">
                      <h3 className="text-sm font-black text-slate-800">
                        ثبت یادداشت برای {tenantsById.get(supportNotesTenantId)?.name || 'مستأجر انتخاب‌شده'}
                      </h3>
                      <label className="block text-xs font-bold text-slate-700">
                        دسته‌بندی تماس
                        <select
                          value={quickNoteCategory}
                          onChange={event => setQuickNoteCategory(event.target.value as SupportNoteCategory)}
                          className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-xs"
                        >
                          {Object.entries(supportNoteCategoryLabels).map(([value, label]) => (
                            <option key={value} value={value}>{label}</option>
                          ))}
                        </select>
                      </label>
                      <label className="block text-xs font-bold text-slate-700">
                        شرح تماس و اقدام انجام‌شده
                        <textarea
                          value={quickNoteContent}
                          onChange={event => setQuickNoteContent(event.target.value)}
                          maxLength={2000}
                          rows={4}
                          required
                          placeholder="نتیجه تماس یا اقدام انجام‌شده را ثبت کنید..."
                          className="mt-1.5 w-full resize-y rounded-lg border border-slate-200 bg-white p-3 text-xs font-normal"
                        />
                      </label>
                      <button
                        type="submit"
                        disabled={quickNoteSaving || !quickNoteContent.trim()}
                        className="inline-flex items-center gap-2 rounded-lg bg-indigo-700 px-4 py-2.5 text-xs font-bold text-white disabled:opacity-50"
                      >
                        {quickNoteSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                        ثبت یادداشت تماس
                      </button>
                    </form>
                  )}
                </div>

                <section className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-black text-slate-800">تاریخچه تماس‌ها و یادداشت‌ها</h3>
                    {supportNotesTenantId && <span className="text-[11px] text-slate-500">{visibleSupportNotes.length.toLocaleString('fa-IR')} یادداشت</span>}
                  </div>
                  {supportNotesError && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-xs text-rose-700">{supportNotesError}</p>}
                  {supportNotesLoading ? (
                    <p className="flex items-center justify-center gap-2 py-8 text-xs text-slate-500"><Loader2 className="h-4 w-4 animate-spin" />در حال بارگذاری سوابق تماس...</p>
                  ) : !supportNotesTenantId ? (
                    <p className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-xs text-slate-500">برای مشاهده یا ثبت سوابق، ابتدا یک مستأجر را جستجو و انتخاب کنید.</p>
                  ) : visibleSupportNotes.length ? (
                    <div className="space-y-3">
                      {visibleSupportNotes.map(note => (
                        <article key={note.id} className="rounded-xl border border-slate-200 bg-white p-4">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs font-bold text-slate-800">{note.authorId === currentUser?.id ? currentUser.fullName : `کارشناس ${note.authorId.slice(0, 8)}`}</span>
                            <span className="rounded-full bg-indigo-50 px-2.5 py-1 text-[10px] font-bold text-indigo-700">{supportNoteCategoryLabels[note.category]}</span>
                          </div>
                          <p className="mt-2 whitespace-pre-wrap break-words text-xs leading-6 text-slate-700">{note.content}</p>
                          <time className="mt-2 block text-[10px] text-slate-400">{new Date(note.timestamp).toLocaleString('fa-IR')}</time>
                        </article>
                      ))}
                    </div>
                  ) : !supportNotesError && (
                    <p className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-xs text-slate-500">برای این مستأجر یادداشتی در این دسته‌بندی ثبت نشده است.</p>
                  )}
                </section>
              </div>
            )}
          </div>
        )
      ) : (
      <div className="grid min-h-[440px] gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className={`${isSupport ? 'flex min-h-0 flex-col' : 'flex min-h-[440px] flex-col'} overflow-hidden rounded-2xl border border-slate-200`}>
          {isNewConversation && !isSupport ? (
            <form onSubmit={handleNewConversation} className="flex flex-1 flex-col gap-3 p-4">
              <h3 className="font-bold text-slate-800">ثبت درخواست پشتیبانی</h3>
              <input
                value={subject}
                onChange={event => setSubject(event.target.value)}
                maxLength={160}
                required
                placeholder="موضوع درخواست"
                className="rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-teal-500"
              />
              <textarea
                value={draft}
                onChange={event => setDraft(event.target.value)}
                maxLength={4000}
                required
                rows={7}
                placeholder="شرح پرسش یا مشکلی که با آن روبه‌رو شده‌اید..."
                className="flex-1 resize-none rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-teal-500"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => void handleAttachDiagnostics()}
                  disabled={diagnosticLoading || isCreating}
                  className="inline-flex items-center gap-2 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-[11px] font-bold text-sky-800 disabled:opacity-50"
                >
                  {diagnosticLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Wrench className="h-3.5 w-3.5" />}
                  پیوست وضعیت فنی سیستم (بدون اطلاعات مالی)
                </button>
                <div className="flex flex-wrap justify-end gap-2">
                <button type="button" onClick={() => setIsNewConversation(false)} className="rounded-xl px-4 py-2 text-xs font-bold text-slate-500 hover:bg-slate-100">انصراف</button>
                <button
                  type="button"
                  disabled={isCreating || !subject.trim() || !draft.trim()}
                  onClick={() => void createNewTicket(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-bold text-amber-800 hover:bg-amber-100 disabled:opacity-50"
                >
                  {isCreating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Headphones className="h-4 w-4" />}
                  ارسال مستقیم به کارشناس
                </button>
                <button type="submit" disabled={isCreating || !subject.trim() || !draft.trim()} className="inline-flex items-center gap-2 rounded-xl bg-teal-600 px-4 py-2 text-xs font-bold text-white disabled:opacity-50">
                  {isCreating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                  ارسال درخواست
                </button>
                </div>
              </div>
            </form>
          ) : selectedConversation ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 p-4">
                <div>
                  <h3 className="font-bold text-slate-800">{selectedConversation.subject}</h3>
                  {isSupport && <p className="mt-1 text-[10px] text-slate-500">مستأجر: {tenantNames.get(selectedConversation.tenant_id) || selectedConversation.tenant_id}</p>}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {canHandoff && (
                    <button
                      type="button"
                      disabled={isHandoffLoading}
                      onClick={() => void handleHandoff(selectedConversation.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-800 hover:bg-amber-100 disabled:opacity-50"
                    >
                      {isHandoffLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Headphones className="h-3.5 w-3.5" />}
                      ارجاع به کارشناس
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={isRefreshing}
                    onClick={() => void handleManualRefresh()}
                    title="به‌روزرسانی پیام‌ها"
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[10px] font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3 w-3 ${isRefreshing ? 'animate-spin' : ''}`} />
                    به‌روزرسانی
                  </button>
                  <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${
                    selectedConversation.status === 'waiting_human'
                      ? 'bg-amber-100 text-amber-800'
                      : selectedConversation.status === 'answered'
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-slate-100 text-slate-600'
                  }`}>
                    {statusLabels[selectedConversation.status]}
                  </span>
                </div>
              </div>
              {isSupport && (
                <div className="space-y-2 border-b border-slate-100 bg-slate-50 p-3">
                  <p className="text-[10px] font-black text-slate-600">گام ۲ · اقدام سریع</p>
                  <div className="flex flex-wrap gap-2">
                    {onRequestReadOnlyPreview && (
                      <div className="flex min-w-[220px] flex-1 gap-2">
                        <input
                          value={previewReason}
                          onChange={event => setPreviewReason(event.target.value)}
                          maxLength={180}
                          placeholder="دلیل مشاهدهٔ فقط‌خواندنی"
                          className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2 py-2 text-[10px]"
                          aria-label="دلیل مشاهده فقط‌خواندنی"
                        />
                        <button
                          type="button"
                          disabled={previewLoading || (!previewConsentActive && previewReason.trim().length < 8)}
                          onClick={() => void handleReadOnlyPreview()}
                          className="rounded-lg bg-indigo-700 px-3 py-2 text-[10px] font-bold text-white disabled:opacity-50"
                        >
                          {previewLoading ? 'در حال مشاهده...' : '۱. مشاهده صفحه کاربر (فقط‌خواندنی)'}
                        </button>
                      </div>
                    )}
                    <button
                      type="button"
                      disabled={diagnosticLoading}
                      onClick={() => void handleAttachDiagnostics(selectedConversation.tenant_id)}
                      className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-[10px] font-bold text-sky-800 disabled:opacity-50"
                    >
                      {diagnosticLoading ? 'در حال دریافت...' : '۲. دریافت وضعیت فنی'}
                    </button>
                    <button
                      type="button"
                      onClick={appendReferralMarker}
                      className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[10px] font-bold text-amber-800"
                    >
                      ۳. ارجاع به فنی / لایسنس
                    </button>
                  </div>
                  <p className="text-[9px] text-slate-500">برای مشاهده، دلیل کوتاه ثبت کنید؛ گزارش فنی بدون اطلاعات مالی به متن پاسخ افزوده می‌شود.</p>
                </div>
              )}
              <div className="flex-1 space-y-3 overflow-y-auto bg-slate-50/70 p-4">
                {messages.map(message => {
                  const isOwn = isSupport ? message.sender_type === 'support' : message.sender_type === 'tenant';
                  const senderProfile = message.sender_id ? senderProfiles[message.sender_id] : undefined;
                  const name = message.sender_type === 'assistant'
                    ? 'دستیار هابینو'
                    : message.sender_type === 'support'
                      ? (isOwn && message.sender_id === currentUser?.id ? currentUser.fullName : 'کارشناس هابینو')
                      : isSupport
                        ? senderProfile?.fullName || 'مستأجر'
                        : 'شما';
                  return (
                    <div key={message.id} className={`flex ${isOwn ? 'justify-start' : 'justify-end'}`}>
                      <div className={`max-w-[88%] rounded-2xl px-3.5 py-3 text-sm leading-6 ${
                        isOwn ? 'rounded-tr-sm bg-teal-600 text-white' :
                          message.sender_type === 'assistant' ? 'rounded-tl-sm border border-violet-100 bg-violet-50 text-slate-800' :
                            'rounded-tl-sm border border-slate-200 bg-white text-slate-800'
                      }`}>
                        <div className={`mb-1 flex items-center gap-1.5 text-[10px] font-bold ${isOwn ? 'text-teal-50' : 'text-slate-500'}`}>
                          {senderProfile?.avatarUrl && message.sender_type === 'tenant' && isSupport ? (
                            <img src={senderProfile.avatarUrl} alt="" className="h-5 w-5 rounded-full object-cover" />
                          ) : message.sender_type === 'assistant' ? <Bot className="h-3.5 w-3.5" /> : message.sender_type === 'support' ? <Headphones className="h-3.5 w-3.5" /> : <UserRound className="h-3.5 w-3.5" />}
                          {name}
                        </div>
                        <p className="whitespace-pre-wrap break-words">{message.content}</p>
                        <time className={`mt-1 block text-left text-[9px] ${isOwn ? 'text-teal-100' : 'text-slate-400'}`}>
                          {new Date(message.created_at).toLocaleString('fa-IR')}
                        </time>
                      </div>
                    </div>
                  );
                })}
                {isAssistantWorking && (
                  <div className="flex items-center gap-2 text-xs text-violet-700">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    دستیار در حال آماده‌سازی پاسخ است...
                  </div>
                )}
                <div ref={messagesEndRef} />
              </div>
              <div className="border-t border-slate-100 p-3">
                {selectedConversation.status === 'closed' ? (
                  <div className="flex items-center justify-between gap-3">
                    <p className="py-2 text-xs text-slate-500">این گفتگو بایگانی شده و سوابق آن حفظ شده است.</p>
                    {isSupport && (
                      <button type="button" onClick={() => void handleReopen()} className="inline-flex items-center gap-1 rounded-lg bg-teal-50 px-3 py-2 text-[10px] font-bold text-teal-700 hover:bg-teal-100">
                        <ArchiveRestore className="h-3.5 w-3.5" />
                        بازگردانی
                      </button>
                    )}
                  </div>
                ) : (
                  <>
                    {isSupport && (
                      <div className="mb-2 flex flex-wrap items-center gap-1.5">
                        <span className="text-[10px] font-bold text-slate-600">پاسخ آماده:</span>
                        {SUPPORT_MACROS.map(macro => (
                          <button
                            key={macro.id}
                            type="button"
                            onClick={() => setDraft(macro.content)}
                            className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[9px] font-semibold text-slate-700 hover:bg-teal-50"
                          >
                            {macro.title}
                          </button>
                        ))}
                      </div>
                    )}
                    <form onSubmit={handleSend} className="flex items-end gap-2">
                      <textarea
                        value={draft}
                        onChange={event => setDraft(event.target.value)}
                        maxLength={4000}
                        rows={2}
                        placeholder={isSupport ? 'پاسخ کارشناس...' : selectedConversation.status === 'waiting_human' ? 'پیام برای کارشناس...' : 'پیام خود را بنویسید...'}
                        className="min-h-[48px] flex-1 resize-y rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-teal-500"
                      />
                      <button type="submit" disabled={!canSend || isSending} aria-label="ارسال پیام" className="rounded-xl bg-teal-600 p-3 text-white hover:bg-teal-700 disabled:opacity-50">
                        {isSending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                      </button>
                    </form>
                  </>
                )}
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                  {canHandoff ? (
                    <button
                      type="button"
                      disabled={isHandoffLoading}
                      onClick={() => void handleHandoff(selectedConversation?.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-[11px] font-bold text-amber-800 hover:bg-amber-100 disabled:opacity-50"
                    >
                      {isHandoffLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Headphones className="h-3.5 w-3.5" />}
                      ارجاع به کارشناس پشتیبانی
                    </button>
                  ) : !isSupport && selectedConversation?.status === 'waiting_human' ? (
                    <span className="inline-flex items-center gap-1.5 rounded-lg bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-800">
                      <Headphones className="h-3.5 w-3.5" />
                      در صف بررسی کارشناس پشتیبانی
                    </span>
                  ) : <span />}
                  {isSupport && selectedConversation.status !== 'closed' && (
                    <button type="button" onClick={() => void handleClose()} className="inline-flex items-center gap-1 text-[10px] font-bold text-slate-500 hover:text-rose-600">
                      <Archive className="h-3.5 w-3.5" />
                      بایگانی گفتگو
                    </button>
                  )}
                </div>
              </div>
            </>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center text-slate-400">
              <MessageCircle className="h-10 w-10" />
              <p className="text-sm">{loading ? 'در حال بارگذاری...' : 'گفتگویی انتخاب نشده است.'}</p>
              {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            </div>
          )}
        </div>

        <aside className={`${isSupport ? 'flex min-h-0 flex-col' : ''} overflow-hidden rounded-2xl border border-slate-200`}>
          {isSupport ? (
            <div className="border-b border-slate-100 p-2">
              <p className="mb-2 px-1 text-[10px] font-black text-slate-600">گام ۱ · صف و جستجوی تماس‌گیرنده</p>
              <input
                value={tenantSearch}
                onChange={event => setTenantSearch(event.target.value)}
                placeholder="نام کسب‌وکار یا موبایل مالک"
                aria-label="جستجوی مستأجر بر اساس نام یا موبایل مالک"
                className="mb-2 w-full rounded-lg border border-slate-200 px-2.5 py-2 text-[10px] outline-none focus:border-teal-500"
              />
              <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => { setInboxView('all'); setNeedsExpertOnly(false); setSelectedId(null); }}
                  className={`rounded-lg px-2 py-2 text-[10px] font-bold transition-colors ${inboxView === 'all' ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500'}`}
                >
                  همه تیکت‌های باز ({activeInboxCount})
                  {unreadInboxCount > 0 && <span className="mr-1 rounded-full bg-rose-100 px-1.5 py-0.5 text-rose-700">{unreadInboxCount} خوانده‌نشده</span>}
                </button>
                <button
                  type="button"
                  onClick={() => { setInboxView('archived'); setNeedsExpertOnly(false); setSelectedId(null); }}
                  className={`rounded-lg px-2 py-2 text-[10px] font-bold transition-colors ${inboxView === 'archived' ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500'}`}
                >
                  بایگانی ({archivedInboxCount})
                </button>
              </div>
              {inboxView === 'all' && (
                <button
                  type="button"
                  aria-pressed={needsExpertOnly}
                  onClick={() => setNeedsExpertOnly(value => !value)}
                  className={`mt-2 w-full rounded-lg px-2 py-2 text-[10px] font-bold ${needsExpertOnly ? 'bg-amber-100 text-amber-900' : 'bg-white text-slate-600'}`}
                >
                  نیاز به پاسخ پشتیبان ({conversations.filter(conversation => conversation.status === 'waiting_human').length})
                </button>
              )}
            </div>
          ) : (
            <div className="border-b border-slate-100 px-4 py-3 text-xs font-bold text-slate-700">گفتگوهای من</div>
          )}
          <div className={isSupport ? 'min-h-0 flex-1 overflow-y-auto' : 'max-h-[440px] overflow-y-auto'}>
            {visibleConversations.map(conversation => (
              <button
                key={conversation.id}
                type="button"
                onClick={() => void handleSelectConversation(conversation.id)}
                className={`w-full border-b border-slate-100 px-4 py-3 text-right transition-colors hover:bg-teal-50 ${
                  selectedId === conversation.id ? 'bg-teal-50' : 'bg-white'
                }`}
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="block truncate text-xs font-bold text-slate-700">{conversation.subject}</span>
                  {isSupport && conversation.is_unread && <span className="h-2 w-2 shrink-0 rounded-full bg-blue-600" title="خوانده‌نشده" />}
                </span>
                {isSupport && <span className="mt-1 block truncate text-[10px] text-slate-500">{tenantNames.get(conversation.tenant_id) || conversation.tenant_id}</span>}
                {isSupport && (conversation.status === 'open' || conversation.status === 'waiting_human') && (
                  <span className="mt-1 block text-[9px] font-semibold text-amber-700">
                    {getWaitLabel(conversation.last_message_at || conversation.updated_at)}
                  </span>
                )}
                {conversation.last_message_preview && (
                  <span className="mt-1 block truncate text-[10px] text-slate-400">{conversation.last_message_preview}</span>
                )}
                <span className="mt-2 flex items-center justify-between gap-2">
                  <span className="flex flex-wrap items-center gap-1">
                    <span className={`rounded-full px-2 py-0.5 text-[9px] font-bold ${isSupport && conversation.is_answered ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>
                      {isSupport ? conversation.is_answered ? 'پاسخ داده‌شده' : 'پاسخ داده‌نشده' : statusLabels[conversation.status]}
                    </span>
                    {isSupport && (
                      <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[9px] font-bold ${conversation.is_unread ? 'bg-blue-50 text-blue-700' : 'bg-slate-100 text-slate-500'}`}>
                        {conversation.is_unread ? <Mail className="h-3 w-3" /> : <MailOpen className="h-3 w-3" />}
                        {conversation.is_unread ? 'خوانده‌نشده' : 'خوانده‌شده'}
                      </span>
                    )}
                  </span>
                  <time className="shrink-0 text-[9px] text-slate-400">{new Date(conversation.last_message_at || conversation.updated_at).toLocaleDateString('fa-IR')}</time>
                </span>
              </button>
            ))}
            {!loading && visibleConversations.length === 0 && (
              <p className="p-5 text-center text-xs text-slate-400">
                {isSupport ? inboxView === 'archived' ? 'درخواستی در بایگانی نیست.' : 'درخواست فعالی وجود ندارد.' : 'هنوز درخواستی ثبت نشده است.'}
              </p>
            )}
          </div>
        </aside>
      </div>
      )}
    </section>
  );
};

export default SupportMessagingCenter;
