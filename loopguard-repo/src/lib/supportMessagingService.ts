import { getSupabaseClient } from './supabase';

export type SupportConversationStatus = 'open' | 'waiting_human' | 'answered' | 'closed';
export type SupportMessageSender = 'tenant' | 'support' | 'assistant';
export type SupportTicketCategory = 'general' | 'technical' | 'accounting' | 'license' | 'bug_report';
export type SupportTicketPriority = 'normal' | 'high' | 'urgent';
export type SupportInboxView = 'all' | 'urgent' | 'assigned' | 'escalated' | 'archived';

export interface SupportConversation {
  id: string;
  tenant_id: string;
  tenant_name?: string;
  created_by: string;
  subject: string;
  status: SupportConversationStatus;
  category?: SupportTicketCategory;
  priority?: SupportTicketPriority;
  assigned_to?: string | null;
  assigned_to_name?: string | null;
  escalated_to_manager?: boolean;
  escalation_reason?: string | null;
  created_at: string;
  updated_at: string;
  archived_at?: string | null;
  archived_by?: string | null;
  last_message_at?: string | null;
  last_message_sender_type?: SupportMessageSender | null;
  last_message_preview?: string | null;
  last_read_at?: string | null;
  is_unread?: boolean;
  is_answered?: boolean;
  total_count?: number;
}

export interface SupportMessage {
  id: string;
  conversation_id: string;
  tenant_id: string;
  sender_type: SupportMessageSender;
  sender_id: string | null;
  content: string;
  created_at: string;
}

export interface SupportSenderProfile {
  id: string;
  fullName: string;
  avatarUrl: string | null;
}

export interface SupportTicketEvent {
  id: string;
  conversation_id: string;
  actor_id: string | null;
  actor_name: string;
  event_type: 'archived' | 'reopened' | 'support_requested' | 'assigned' | 'unassigned' | 'escalated' | 'escalation_cleared' | 'category_changed' | 'priority_changed';
  details: Record<string, string | null>;
  created_at: string;
}

export interface SupportAgent {
  id: string;
  full_name: string;
}

export interface SupportCopilotSuggestion {
  summaryFa: string;
  suggestedCategory: SupportTicketCategory;
  suggestedPriority: SupportTicketPriority;
  suggestedReply: string;
}

export interface SupportInboxFilters {
  view?: SupportInboxView;
  search?: string;
  category?: SupportTicketCategory | '';
  limit?: number;
  offset?: number;
}

export interface SupportInboxPage {
  conversations: SupportConversation[];
  totalCount: number;
}

const messagesSelection = 'id,conversation_id,tenant_id,sender_type,sender_id,content,created_at';
const SUPPORT_SESSION_ERROR =
  'نشست معتبر پشتیبانی پیدا نشد یا منقضی شده است؛ لطفاً از دکمه «ورود / تغییر حساب» دوباره وارد شوید.';

function throwIfError(error: { message: string } | null): void {
  if (error) {
    throw new Error(error.message);
  }
}

async function ensureSupportSession() {
  const client = getSupabaseClient();
  const { data, error } = await client.auth.getSession();
  if (error) throw new Error(SUPPORT_SESSION_ERROR);
  if (!data.session?.access_token) throw new Error(SUPPORT_SESSION_ERROR);
  return client;
}

export async function listSupportConversations(asSupport = false): Promise<SupportConversation[]> {
  if (asSupport) {
    const page = await listSupportInbox();
    return page.conversations;
  }
  const client = await ensureSupportSession();
  const { data, error } = await client.rpc('rpc_list_my_support_conversations');
  throwIfError(error);
  return (data || []) as SupportConversation[];
}

export async function listSupportInbox(filters: SupportInboxFilters = {}): Promise<SupportInboxPage> {
  const client = await ensureSupportSession();
  const { data, error } = await client.rpc('rpc_list_support_inbox', {
    p_view: filters.view || 'all',
    p_search: filters.search?.trim() || '',
    p_category: filters.category || null,
    p_limit: filters.limit || 25,
    p_offset: filters.offset || 0
  });
  throwIfError(error);
  const conversations = (data || []) as SupportConversation[];
  return {
    conversations,
    totalCount: Number(conversations[0]?.total_count || 0)
  };
}

export async function listSupportMessages(conversationId: string, asSupport = false): Promise<SupportMessage[]> {
  const client = await ensureSupportSession();
  const { data, error } = asSupport
    ? await client
      .from('support_messages')
      .select(messagesSelection)
      .eq('conversation_id', conversationId)
      .order('created_at', { ascending: true })
    : await client.rpc('rpc_list_my_support_messages', {
      p_conversation_id: conversationId
    });
  throwIfError(error);
  return (data || []) as SupportMessage[];
}

export async function getSupportSenderProfiles(
  conversationId: string,
  senderIds: string[]
): Promise<SupportSenderProfile[]> {
  if (senderIds.length === 0) return [];

  const client = getSupabaseClient();
  const { data: sessionData, error: sessionError } = await client.auth.getSession();
  if (sessionError) throw new Error(SUPPORT_SESSION_ERROR);
  const accessToken = sessionData.session?.access_token;
  if (!accessToken) throw new Error(SUPPORT_SESSION_ERROR);

  const response = await fetch('/api/support/sender-profiles', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`
    },
    body: JSON.stringify({ conversationId, senderIds })
  });
  const result = await response.json().catch(() => null) as {
    error?: string;
    profiles?: SupportSenderProfile[];
  } | null;
  if (!response.ok || !Array.isArray(result?.profiles)) {
    throw new Error(result?.error || 'بازیابی نام اعضای گفتگو ناموفق بود.');
  }
  return result.profiles;
}

export async function createSupportConversation(
  subject: string,
  content: string
): Promise<SupportConversation> {
  const client = getSupabaseClient();
  const { data, error } = await client.rpc('rpc_create_support_conversation', {
    p_subject: subject.trim(),
    p_content: content.trim()
  });
  throwIfError(error);
  return data as SupportConversation;
}

export async function sendSupportMessage(
  conversation: SupportConversation,
  senderType: Extract<SupportMessageSender, 'tenant' | 'support'>,
  senderId: string,
  content: string
): Promise<SupportMessage> {
  const client = senderType === 'support' ? await ensureSupportSession() : getSupabaseClient();
  const { data: sessionData } = await client.auth.getSession();
  const verifiedSenderId = sessionData.session?.user?.id || senderId;

  const { data, error } = await client
    .from('support_messages')
    .insert({
      conversation_id: conversation.id,
      tenant_id: conversation.tenant_id,
      sender_type: senderType,
      sender_id: verifiedSenderId,
      content: content.trim()
    })
    .select(messagesSelection)
    .single();
  throwIfError(error);
  return data as SupportMessage;
}

export async function handoffSupportConversation(conversationId: string): Promise<void> {
  const { error } = await getSupabaseClient().rpc('rpc_request_support_handoff', {
    p_conversation_id: conversationId
  });
  throwIfError(error);
}

export async function closeSupportConversation(conversationId: string): Promise<SupportConversation> {
  const client = await ensureSupportSession();
  const { data, error } = await client.rpc('rpc_archive_support_conversation', {
    p_conversation_id: conversationId
  });
  throwIfError(error);
  return data as SupportConversation;
}

export async function reopenSupportConversation(conversationId: string): Promise<SupportConversation> {
  const client = await ensureSupportSession();
  const { data, error } = await client.rpc('rpc_reopen_support_conversation', {
    p_conversation_id: conversationId
  });
  throwIfError(error);
  return data as SupportConversation;
}

export async function updateSupportTicketTriage(input: {
  conversationId: string;
  category: SupportTicketCategory;
  priority: SupportTicketPriority;
  assignedTo: string | null;
  assignmentReason?: string;
  escalatedToManager: boolean;
  escalationReason?: string;
}): Promise<SupportConversation> {
  const client = await ensureSupportSession();
  const { data, error } = await client.rpc('rpc_update_support_ticket_triage', {
    p_conversation_id: input.conversationId,
    p_category: input.category,
    p_priority: input.priority,
    p_assigned_to: input.assignedTo,
    p_assignment_reason: input.assignmentReason?.trim() || null,
    p_escalated_to_manager: input.escalatedToManager,
    p_escalation_reason: input.escalationReason?.trim() || null
  });
  throwIfError(error);
  return data as SupportConversation;
}

export async function listSupportTicketEvents(conversationId: string): Promise<SupportTicketEvent[]> {
  const client = await ensureSupportSession();
  const { data, error } = await client.rpc('rpc_list_support_ticket_events', {
    p_conversation_id: conversationId
  });
  throwIfError(error);
  return (data || []) as SupportTicketEvent[];
}

export async function listSupportAgents(): Promise<SupportAgent[]> {
  const client = await ensureSupportSession();
  const { data, error } = await client.rpc('rpc_list_support_agents');
  throwIfError(error);
  return (data || []) as SupportAgent[];
}

export async function markSupportConversationRead(conversationId: string): Promise<void> {
  const client = await ensureSupportSession();
  const { error } = await client.rpc('rpc_mark_support_conversation_read', {
    p_conversation_id: conversationId
  });
  throwIfError(error);
}

export async function requestSupportAssistantReply(
  conversationId: string,
  messageId: string
): Promise<void> {
  const client = getSupabaseClient();
  const { data: sessionData, error: sessionError } = await client.auth.getSession();
  throwIfError(sessionError);
  const accessToken = sessionData.session?.access_token;
  if (!accessToken) throw new Error('نشست معتبر برای دستیار پشتیبانی پیدا نشد.');

  const response = await fetch('/api/support/ai-reply', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`
    },
    body: JSON.stringify({ conversationId, messageId })
  });
  const result = await response.json().catch(() => null) as { error?: string } | null;
  if (!response.ok) {
    throw new Error(result?.error || 'دستیار پشتیبانی نتوانست پاسخ را آماده کند.');
  }
}

export async function requestSupportCopilot(conversationId: string): Promise<SupportCopilotSuggestion> {
  const client = await ensureSupportSession();
  const { data: sessionData, error: sessionError } = await client.auth.getSession();
  throwIfError(sessionError);
  const accessToken = sessionData.session?.access_token;
  if (!accessToken) throw new Error('نشست معتبر برای دستیار کمکی پشتیبانی پیدا نشد.');

  const response = await fetch('/api/support/ai-assist', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`
    },
    body: JSON.stringify({ conversationId })
  });
  const result = await response.json().catch(() => null) as {
    error?: string;
    suggestion?: SupportCopilotSuggestion;
  } | null;
  if (!response.ok || !result?.suggestion) {
    throw new Error(result?.error || 'پیشنهاد دستیار پشتیبانی آماده نشد.');
  }
  return result.suggestion;
}
