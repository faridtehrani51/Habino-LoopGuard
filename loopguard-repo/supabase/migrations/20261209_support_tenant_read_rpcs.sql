BEGIN;

DROP POLICY IF EXISTS support_conversations_select ON public.support_conversations;
CREATE POLICY support_conversations_select
    ON public.support_conversations FOR SELECT TO authenticated
    USING (
        tenant_id = public.current_tenant_id()
        OR public.current_platform_admin_tier() IN ('founder', 'support')
    );

DROP POLICY IF EXISTS support_messages_select ON public.support_messages;
CREATE POLICY support_messages_select
    ON public.support_messages FOR SELECT TO authenticated
    USING (
        tenant_id = public.current_tenant_id()
        OR public.current_platform_admin_tier() IN ('founder', 'support')
    );

GRANT SELECT ON public.support_conversations, public.support_messages TO authenticated;

CREATE OR REPLACE FUNCTION public.rpc_list_my_support_conversations()
RETURNS SETOF public.support_conversations
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, auth, pg_temp
AS $$
DECLARE
    v_tenant_id TEXT;
BEGIN
    IF auth.role() IS DISTINCT FROM 'authenticated' OR auth.uid() IS NULL THEN
        RAISE EXCEPTION 'authenticated tenant session required';
    END IF;
    IF COALESCE(auth.jwt() -> 'app_metadata' ->> 'role', '') IN ('super_admin', 'hubino_support') THEN
        RAISE EXCEPTION 'tenant session required';
    END IF;

    v_tenant_id := public.current_tenant_id();
    IF v_tenant_id IS NULL THEN
        RAISE EXCEPTION 'current tenant is unavailable for this session';
    END IF;

    RETURN QUERY
    SELECT conversation.*
    FROM public.support_conversations AS conversation
    WHERE conversation.tenant_id = v_tenant_id
    ORDER BY COALESCE(conversation.last_message_at, conversation.updated_at, conversation.created_at) DESC,
             conversation.id DESC;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_list_my_support_messages(p_conversation_id UUID)
RETURNS SETOF public.support_messages
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, auth, pg_temp
AS $$
DECLARE
    v_tenant_id TEXT;
BEGIN
    IF auth.role() IS DISTINCT FROM 'authenticated' OR auth.uid() IS NULL THEN
        RAISE EXCEPTION 'authenticated tenant session required';
    END IF;
    IF COALESCE(auth.jwt() -> 'app_metadata' ->> 'role', '') IN ('super_admin', 'hubino_support') THEN
        RAISE EXCEPTION 'tenant session required';
    END IF;
    IF p_conversation_id IS NULL THEN
        RAISE EXCEPTION 'conversation id is required';
    END IF;

    v_tenant_id := public.current_tenant_id();
    IF v_tenant_id IS NULL THEN
        RAISE EXCEPTION 'current tenant is unavailable for this session';
    END IF;
    IF NOT EXISTS (
        SELECT 1
        FROM public.support_conversations AS conversation
        WHERE conversation.id = p_conversation_id
          AND conversation.tenant_id = v_tenant_id
    ) THEN
        RAISE EXCEPTION 'conversation not found in current tenant';
    END IF;

    RETURN QUERY
    SELECT message.*
    FROM public.support_messages AS message
    WHERE message.conversation_id = p_conversation_id
      AND message.tenant_id = v_tenant_id
    ORDER BY message.created_at ASC, message.id ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_list_my_support_conversations() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_list_my_support_messages(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_list_my_support_conversations() TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_list_my_support_messages(UUID) TO authenticated;

ALTER TABLE public.support_conversations REPLICA IDENTITY FULL;
ALTER TABLE public.support_messages REPLICA IDENTITY FULL;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = 'support_conversations'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.support_conversations;
    END IF;
    IF NOT EXISTS (
        SELECT 1
        FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = 'support_messages'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.support_messages;
    END IF;
END;
$$;

COMMIT;
