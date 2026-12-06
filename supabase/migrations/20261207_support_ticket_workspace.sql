BEGIN;

ALTER TABLE public.support_conversations
    ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'general',
    ADD COLUMN IF NOT EXISTS priority TEXT NOT NULL DEFAULT 'normal',
    ADD COLUMN IF NOT EXISTS assigned_to UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS assigned_to_name TEXT,
    ADD COLUMN IF NOT EXISTS escalated_to_manager BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS escalation_reason TEXT,
    ADD COLUMN IF NOT EXISTS escalated_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS archived_by UUID REFERENCES auth.users(id) ON DELETE SET NULL;

DO $migration$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'public.support_conversations'::regclass
          AND conname = 'support_conversations_category_check'
    ) THEN
        ALTER TABLE public.support_conversations
            ADD CONSTRAINT support_conversations_category_check
            CHECK (category IN ('general', 'technical', 'accounting', 'license', 'bug_report'));
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'public.support_conversations'::regclass
          AND conname = 'support_conversations_priority_check'
    ) THEN
        ALTER TABLE public.support_conversations
            ADD CONSTRAINT support_conversations_priority_check
            CHECK (priority IN ('normal', 'high', 'urgent'));
    END IF;
END;
$migration$;

CREATE INDEX IF NOT EXISTS idx_support_conversations_inbox_updated
    ON public.support_conversations (status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_support_conversations_assigned_updated
    ON public.support_conversations (assigned_to, updated_at DESC)
    WHERE assigned_to IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_support_conversations_escalated_updated
    ON public.support_conversations (escalated_to_manager, updated_at DESC)
    WHERE escalated_to_manager = TRUE;
CREATE INDEX IF NOT EXISTS idx_support_conversations_category_updated
    ON public.support_conversations (category, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_support_conversations_open_activity
    ON public.support_conversations ((COALESCE(last_message_at, updated_at)) DESC, id DESC)
    WHERE status <> 'closed';
CREATE INDEX IF NOT EXISTS idx_support_conversations_assigned_activity
    ON public.support_conversations (assigned_to, (COALESCE(last_message_at, updated_at)) DESC, id DESC)
    WHERE assigned_to IS NOT NULL AND status <> 'closed';
CREATE INDEX IF NOT EXISTS idx_support_conversations_escalated_activity
    ON public.support_conversations ((COALESCE(last_message_at, updated_at)) DESC, id DESC)
    WHERE escalated_to_manager = TRUE AND status <> 'closed';
CREATE INDEX IF NOT EXISTS idx_support_conversations_category_activity
    ON public.support_conversations (category, (COALESCE(last_message_at, updated_at)) DESC, id DESC)
    WHERE status <> 'closed';
CREATE INDEX IF NOT EXISTS idx_support_messages_unread_by_conversation
    ON public.support_messages (conversation_id, created_at)
    WHERE sender_type = 'tenant';

CREATE TABLE IF NOT EXISTS public.support_ticket_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    conversation_id UUID NOT NULL REFERENCES public.support_conversations(id) ON DELETE CASCADE,
    actor_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    actor_name TEXT NOT NULL DEFAULT 'کارشناس پشتیبانی',
    event_type TEXT NOT NULL CHECK (event_type IN (
        'archived',
        'reopened',
        'support_requested',
        'assigned',
        'unassigned',
        'escalated',
        'escalation_cleared',
        'category_changed',
        'priority_changed'
    )),
    details JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_support_ticket_events_conversation_created
    ON public.support_ticket_events (conversation_id, created_at ASC);

ALTER TABLE public.support_ticket_events REPLICA IDENTITY FULL;

DO $publication$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
       AND NOT EXISTS (
           SELECT 1
           FROM pg_publication_tables
           WHERE pubname = 'supabase_realtime'
             AND schemaname = 'public'
             AND tablename = 'support_ticket_events'
       ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.support_ticket_events;
    END IF;
END;
$publication$;

ALTER TABLE public.support_ticket_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_ticket_events FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.support_ticket_events FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.support_ticket_events TO authenticated;

DROP POLICY IF EXISTS support_ticket_events_select ON public.support_ticket_events;
CREATE POLICY support_ticket_events_select
    ON public.support_ticket_events FOR SELECT TO authenticated
    USING (public.current_platform_admin_tier() IN ('founder', 'support'));

-- All conversation mutations must go through audited RPCs or existing definer triggers.
REVOKE UPDATE ON TABLE public.support_conversations FROM authenticated;
DROP FUNCTION IF EXISTS public.rpc_list_support_inbox();

CREATE OR REPLACE FUNCTION public.rpc_request_support_handoff(p_conversation_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth, pg_temp
AS $function$
DECLARE
    v_tenant_id TEXT;
BEGIN
    IF auth.role() IS DISTINCT FROM 'authenticated'
       OR auth.uid() IS NULL
       OR COALESCE(auth.jwt() -> 'app_metadata' ->> 'role', '') IN ('super_admin', 'hubino_support') THEN
        RAISE EXCEPTION 'Support handoff requires an authenticated tenant user.';
    END IF;

    v_tenant_id := public.current_tenant_id();
    IF v_tenant_id IS NULL THEN
        RAISE EXCEPTION 'Tenant context is required.';
    END IF;

    UPDATE public.support_conversations
    SET status = 'waiting_human', updated_at = NOW()
    WHERE id = p_conversation_id
      AND tenant_id = v_tenant_id
      AND status IN ('open', 'answered');

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Conversation is not available for support handoff.';
    END IF;

    INSERT INTO public.support_ticket_events (conversation_id, actor_id, actor_name, event_type, details)
    VALUES (
        p_conversation_id,
        auth.uid(),
        COALESCE(auth.jwt() -> 'user_metadata' ->> 'full_name', 'کاربر مستأجر'),
        'support_requested',
        jsonb_build_object('status', 'waiting_human')
    );
END;
$function$;

CREATE OR REPLACE FUNCTION public.rpc_list_support_inbox(
    p_view TEXT DEFAULT 'all',
    p_search TEXT DEFAULT '',
    p_category TEXT DEFAULT NULL,
    p_limit INTEGER DEFAULT 25,
    p_offset INTEGER DEFAULT 0
)
RETURNS TABLE (
    id UUID,
    tenant_id TEXT,
    tenant_name TEXT,
    created_by UUID,
    subject TEXT,
    status TEXT,
    category TEXT,
    priority TEXT,
    assigned_to UUID,
    assigned_to_name TEXT,
    escalated_to_manager BOOLEAN,
    escalation_reason TEXT,
    created_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ,
    archived_at TIMESTAMPTZ,
    archived_by UUID,
    last_message_at TIMESTAMPTZ,
    last_message_sender_type TEXT,
    last_message_preview TEXT,
    last_read_at TIMESTAMPTZ,
    is_unread BOOLEAN,
    is_answered BOOLEAN,
    total_count BIGINT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, auth, pg_temp
AS $function$
DECLARE
    v_limit INTEGER := LEAST(GREATEST(COALESCE(p_limit, 25), 1), 100);
    v_offset INTEGER := GREATEST(COALESCE(p_offset, 0), 0);
    v_search TEXT := NULLIF(LEFT(BTRIM(COALESCE(p_search, '')), 120), '');
BEGIN
    IF auth.role() IS DISTINCT FROM 'authenticated'
       OR auth.uid() IS NULL
       OR COALESCE(public.current_platform_admin_tier(), '') NOT IN ('founder', 'support') THEN
        RAISE EXCEPTION 'Support inbox is restricted to platform support staff.';
    END IF;

    IF p_view IS NULL OR p_view NOT IN ('all', 'urgent', 'assigned', 'escalated', 'archived') THEN
        RAISE EXCEPTION 'Unsupported support inbox view.';
    END IF;
    IF p_category IS NOT NULL
       AND p_category NOT IN ('general', 'technical', 'accounting', 'license', 'bug_report') THEN
        RAISE EXCEPTION 'Unsupported support ticket category.';
    END IF;

    RETURN QUERY
    WITH filtered AS (
        SELECT
            conversation.id,
            conversation.tenant_id,
            COALESCE(tenant.name, conversation.tenant_id) AS tenant_name,
            conversation.created_by,
            conversation.subject,
            conversation.status,
            conversation.category,
            conversation.priority,
            conversation.assigned_to,
            conversation.assigned_to_name,
            conversation.escalated_to_manager,
            conversation.escalation_reason,
            conversation.created_at,
            conversation.updated_at,
            conversation.archived_at,
            conversation.archived_by,
            conversation.last_message_at,
            conversation.last_message_sender_type,
            conversation.last_message_preview,
            read_state.last_read_at,
            EXISTS (
                SELECT 1
                FROM public.support_messages AS unread_message
                WHERE unread_message.conversation_id = conversation.id
                  AND unread_message.tenant_id = conversation.tenant_id
                  AND unread_message.sender_type = 'tenant'
                  AND (
                      read_state.last_read_at IS NULL
                      OR unread_message.created_at > read_state.last_read_at
                  )
            ) AS is_unread,
            COALESCE(conversation.last_message_sender_type = 'support', FALSE) AS is_answered,
            COUNT(*) OVER () AS total_count
        FROM public.support_conversations AS conversation
        LEFT JOIN public.tenants AS tenant
          ON tenant.id::TEXT = conversation.tenant_id
        LEFT JOIN public.support_conversation_reads AS read_state
          ON read_state.conversation_id = conversation.id
         AND read_state.user_id = auth.uid()
        WHERE
            (p_category IS NULL OR conversation.category = p_category)
            AND (
                v_search IS NULL
                OR conversation.subject ILIKE '%' || v_search || '%'
                OR conversation.tenant_id ILIKE '%' || v_search || '%'
                OR tenant.name ILIKE '%' || v_search || '%'
            )
            AND CASE p_view
                WHEN 'all' THEN conversation.status <> 'closed'
                WHEN 'urgent' THEN conversation.status <> 'closed'
                    AND (conversation.priority = 'urgent' OR conversation.status = 'waiting_human')
                WHEN 'assigned' THEN conversation.status <> 'closed'
                    AND conversation.assigned_to = auth.uid()
                WHEN 'escalated' THEN conversation.status <> 'closed'
                    AND conversation.escalated_to_manager = TRUE
                WHEN 'archived' THEN conversation.status = 'closed'
            END
    )
    SELECT
        filtered.id,
        filtered.tenant_id,
        filtered.tenant_name,
        filtered.created_by,
        filtered.subject,
        filtered.status,
        filtered.category,
        filtered.priority,
        filtered.assigned_to,
        filtered.assigned_to_name,
        filtered.escalated_to_manager,
        filtered.escalation_reason,
        filtered.created_at,
        filtered.updated_at,
        filtered.archived_at,
        filtered.archived_by,
        filtered.last_message_at,
        filtered.last_message_sender_type,
        filtered.last_message_preview,
        filtered.last_read_at,
        filtered.is_unread,
        filtered.is_answered,
        filtered.total_count
    FROM filtered
    ORDER BY COALESCE(filtered.last_message_at, filtered.updated_at) DESC, filtered.id DESC
    LIMIT v_limit OFFSET v_offset;
END;
$function$;

CREATE OR REPLACE FUNCTION public.rpc_archive_support_conversation(p_conversation_id UUID)
RETURNS public.support_conversations
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth, pg_temp
AS $function$
DECLARE
    v_conversation public.support_conversations;
BEGIN
    IF auth.role() IS DISTINCT FROM 'authenticated'
       OR auth.uid() IS NULL
       OR COALESCE(public.current_platform_admin_tier(), '') NOT IN ('founder', 'support') THEN
        RAISE EXCEPTION 'Only platform support staff can archive support conversations.';
    END IF;

    UPDATE public.support_conversations AS conversation
    SET status = 'closed',
        archived_at = NOW(),
        archived_by = auth.uid(),
        updated_at = NOW()
    WHERE conversation.id = p_conversation_id
      AND conversation.status <> 'closed'
    RETURNING conversation.* INTO v_conversation;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Support conversation was not found or is already archived.';
    END IF;

    INSERT INTO public.support_ticket_events (conversation_id, actor_id, actor_name, event_type, details)
    VALUES (
        v_conversation.id,
        auth.uid(),
        COALESCE(auth.jwt() -> 'user_metadata' ->> 'full_name', 'کارشناس پشتیبانی'),
        'archived',
        jsonb_build_object('status', 'closed')
    );

    RETURN v_conversation;
END;
$function$;

CREATE OR REPLACE FUNCTION public.rpc_reopen_support_conversation(p_conversation_id UUID)
RETURNS public.support_conversations
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth, pg_temp
AS $function$
DECLARE
    v_conversation public.support_conversations;
BEGIN
    IF auth.role() IS DISTINCT FROM 'authenticated'
       OR auth.uid() IS NULL
       OR COALESCE(public.current_platform_admin_tier(), '') NOT IN ('founder', 'support') THEN
        RAISE EXCEPTION 'Only platform support staff can reopen support conversations.';
    END IF;

    UPDATE public.support_conversations AS conversation
    SET status = 'waiting_human',
        archived_at = NULL,
        archived_by = NULL,
        updated_at = NOW()
    WHERE conversation.id = p_conversation_id
      AND conversation.status = 'closed'
    RETURNING conversation.* INTO v_conversation;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Archived support conversation was not found.';
    END IF;

    INSERT INTO public.support_ticket_events (conversation_id, actor_id, actor_name, event_type, details)
    VALUES (
        v_conversation.id,
        auth.uid(),
        COALESCE(auth.jwt() -> 'user_metadata' ->> 'full_name', 'کارشناس پشتیبانی'),
        'reopened',
        jsonb_build_object('status', 'waiting_human')
    );

    RETURN v_conversation;
END;
$function$;

CREATE OR REPLACE FUNCTION public.rpc_update_support_ticket_triage(
    p_conversation_id UUID,
    p_category TEXT,
    p_priority TEXT,
    p_assigned_to UUID,
    p_assignment_reason TEXT,
    p_escalated_to_manager BOOLEAN,
    p_escalation_reason TEXT
)
RETURNS public.support_conversations
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth, pg_temp
AS $function$
DECLARE
    v_previous public.support_conversations;
    v_updated public.support_conversations;
    v_assigned_to_name TEXT;
    v_actor_name TEXT := COALESCE(auth.jwt() -> 'user_metadata' ->> 'full_name', 'کارشناس پشتیبانی');
BEGIN
    IF auth.role() IS DISTINCT FROM 'authenticated'
       OR auth.uid() IS NULL
       OR COALESCE(public.current_platform_admin_tier(), '') NOT IN ('founder', 'support') THEN
        RAISE EXCEPTION 'Only platform support staff can update support ticket triage.';
    END IF;
    IF p_category NOT IN ('general', 'technical', 'accounting', 'license', 'bug_report')
       OR p_priority NOT IN ('normal', 'high', 'urgent') THEN
        RAISE EXCEPTION 'Unsupported support ticket category or priority.';
    END IF;
    IF COALESCE(p_escalated_to_manager, FALSE)
       AND length(BTRIM(COALESCE(p_escalation_reason, ''))) < 3 THEN
        RAISE EXCEPTION 'A reason is required to escalate a support ticket.';
    END IF;
    IF length(COALESCE(p_assignment_reason, '')) > 500
       OR length(COALESCE(p_escalation_reason, '')) > 500 THEN
        RAISE EXCEPTION 'Support ticket triage notes must not exceed 500 characters.';
    END IF;

    SELECT conversation.*
    INTO v_previous
    FROM public.support_conversations AS conversation
    WHERE conversation.id = p_conversation_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Support conversation was not found.';
    END IF;

    IF p_assigned_to IS NOT NULL THEN
        SELECT COALESCE(
            NULLIF(BTRIM(user_row.raw_user_meta_data ->> 'full_name'), ''),
            NULLIF(BTRIM(user_row.email), ''),
            'کارشناس پشتیبانی'
        )
        INTO v_assigned_to_name
        FROM auth.users AS user_row
        WHERE user_row.id = p_assigned_to
          AND user_row.raw_app_meta_data ->> 'role' = 'hubino_support'
          AND COALESCE(user_row.raw_app_meta_data ->> 'admin_tier', 'support') = 'support';

        IF NOT FOUND THEN
            RAISE EXCEPTION 'The selected assignee is not an active support operator.';
        END IF;
    END IF;

    UPDATE public.support_conversations AS conversation
    SET category = p_category,
        priority = CASE WHEN p_escalated_to_manager THEN 'urgent' ELSE p_priority END,
        assigned_to = p_assigned_to,
        assigned_to_name = v_assigned_to_name,
        escalated_to_manager = COALESCE(p_escalated_to_manager, FALSE),
        escalation_reason = CASE
            WHEN p_escalated_to_manager THEN NULLIF(BTRIM(p_escalation_reason), '')
            ELSE NULL
        END,
        escalated_at = CASE
            WHEN p_escalated_to_manager AND NOT v_previous.escalated_to_manager THEN NOW()
            WHEN p_escalated_to_manager THEN v_previous.escalated_at
            ELSE NULL
        END,
        updated_at = NOW()
    WHERE conversation.id = p_conversation_id
    RETURNING conversation.* INTO v_updated;

    IF v_previous.category IS DISTINCT FROM v_updated.category THEN
        INSERT INTO public.support_ticket_events (conversation_id, actor_id, actor_name, event_type, details)
        VALUES (
            p_conversation_id, auth.uid(), v_actor_name, 'category_changed',
            jsonb_build_object('from', v_previous.category, 'to', v_updated.category)
        );
    END IF;
    IF v_previous.priority IS DISTINCT FROM v_updated.priority THEN
        INSERT INTO public.support_ticket_events (conversation_id, actor_id, actor_name, event_type, details)
        VALUES (
            p_conversation_id, auth.uid(), v_actor_name, 'priority_changed',
            jsonb_build_object('from', v_previous.priority, 'to', v_updated.priority)
        );
    END IF;
    IF v_previous.assigned_to IS DISTINCT FROM v_updated.assigned_to THEN
        INSERT INTO public.support_ticket_events (conversation_id, actor_id, actor_name, event_type, details)
        VALUES (
            p_conversation_id, auth.uid(), v_actor_name,
            CASE WHEN v_updated.assigned_to IS NULL THEN 'unassigned' ELSE 'assigned' END,
            jsonb_build_object(
                'from', v_previous.assigned_to_name,
                'to', v_updated.assigned_to_name,
                'reason', NULLIF(BTRIM(p_assignment_reason), '')
            )
        );
    END IF;
    IF v_previous.escalated_to_manager IS DISTINCT FROM v_updated.escalated_to_manager
       OR v_previous.escalation_reason IS DISTINCT FROM v_updated.escalation_reason THEN
        INSERT INTO public.support_ticket_events (conversation_id, actor_id, actor_name, event_type, details)
        VALUES (
            p_conversation_id, auth.uid(), v_actor_name,
            CASE WHEN v_updated.escalated_to_manager THEN 'escalated' ELSE 'escalation_cleared' END,
            jsonb_build_object('reason', v_updated.escalation_reason)
        );
    END IF;

    RETURN v_updated;
END;
$function$;

CREATE OR REPLACE FUNCTION public.rpc_list_support_ticket_events(p_conversation_id UUID)
RETURNS TABLE (
    id UUID,
    conversation_id UUID,
    actor_id UUID,
    actor_name TEXT,
    event_type TEXT,
    details JSONB,
    created_at TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, auth, pg_temp
AS $function$
BEGIN
    IF auth.role() IS DISTINCT FROM 'authenticated'
       OR auth.uid() IS NULL
       OR COALESCE(public.current_platform_admin_tier(), '') NOT IN ('founder', 'support') THEN
        RAISE EXCEPTION 'Only platform support staff can read support ticket events.';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.support_conversations AS conversation
        WHERE conversation.id = p_conversation_id
    ) THEN
        RAISE EXCEPTION 'Support conversation was not found.';
    END IF;

    RETURN QUERY
    SELECT event.id, event.conversation_id, event.actor_id, event.actor_name,
           event.event_type, event.details, event.created_at
    FROM public.support_ticket_events AS event
    WHERE event.conversation_id = p_conversation_id
    ORDER BY event.created_at ASC, event.id ASC;
END;
$function$;

CREATE OR REPLACE FUNCTION public.rpc_list_support_agents()
RETURNS TABLE (id UUID, full_name TEXT)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, auth, pg_temp
AS $function$
BEGIN
    IF auth.role() IS DISTINCT FROM 'authenticated'
       OR auth.uid() IS NULL
       OR COALESCE(public.current_platform_admin_tier(), '') NOT IN ('founder', 'support') THEN
        RAISE EXCEPTION 'Only platform support staff can list support operators.';
    END IF;

    RETURN QUERY
    SELECT user_row.id,
           COALESCE(
               NULLIF(BTRIM(user_row.raw_user_meta_data ->> 'full_name'), ''),
               NULLIF(BTRIM(user_row.email), ''),
               'کارشناس پشتیبانی'
           )
    FROM auth.users AS user_row
    WHERE user_row.raw_app_meta_data ->> 'role' = 'hubino_support'
      AND COALESCE(user_row.raw_app_meta_data ->> 'admin_tier', 'support') = 'support'
      AND user_row.id <> auth.uid()
    ORDER BY 2;
END;
$function$;

REVOKE ALL ON FUNCTION public.rpc_list_support_inbox(TEXT, TEXT, TEXT, INTEGER, INTEGER) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_request_support_handoff(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_archive_support_conversation(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_reopen_support_conversation(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_update_support_ticket_triage(UUID, TEXT, TEXT, UUID, TEXT, BOOLEAN, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_list_support_ticket_events(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_list_support_agents() FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.rpc_list_support_inbox(TEXT, TEXT, TEXT, INTEGER, INTEGER) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_request_support_handoff(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_archive_support_conversation(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_reopen_support_conversation(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_update_support_ticket_triage(UUID, TEXT, TEXT, UUID, TEXT, BOOLEAN, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_list_support_ticket_events(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_list_support_agents() TO authenticated;

COMMIT;
