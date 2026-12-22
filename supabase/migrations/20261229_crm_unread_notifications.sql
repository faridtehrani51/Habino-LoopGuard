BEGIN;

-- =============================================================================
-- Migration 20261229: CRM Unread Notifications & Mark-Thread-Read RPCs
-- =============================================================================

ALTER TABLE public.crm_thread_participants
  ADD COLUMN IF NOT EXISTS last_read_at timestamptz;

CREATE OR REPLACE FUNCTION public.crm_list_unread_notifications(
  p_tenant_id text,
  p_limit integer DEFAULT 30
)
RETURNS TABLE (
  message_id uuid,
  thread_id uuid,
  thread_title text,
  author_name text,
  body text,
  created_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    crm_message.id AS message_id,
    thread.id AS thread_id,
    thread.title AS thread_title,
    COALESCE(NULLIF(btrim(author.full_name), ''), author.email, 'همکار')::text AS author_name,
    crm_message.body,
    crm_message.created_at
  FROM public.crm_messages crm_message
  JOIN public.crm_threads thread
    ON thread.tenant_id = crm_message.tenant_id
   AND thread.id = crm_message.thread_id
  LEFT JOIN public.crm_thread_participants participant
    ON participant.tenant_id = thread.tenant_id
   AND participant.thread_id = thread.id
   AND participant.user_id::text = auth.uid()::text
  LEFT JOIN public.tenant_users author
    ON author.tenant_id::text = crm_message.tenant_id
   AND author.id::text = crm_message.author_id::text
  WHERE thread.tenant_id = p_tenant_id
    AND thread.archived_at IS NULL
    AND public.crm_can_access_thread(p_tenant_id, thread.id)
    AND crm_message.author_id::text <> auth.uid()::text
    AND (thread.thread_type = 'channel' OR participant.user_id IS NOT NULL)
    AND crm_message.created_at > COALESCE(participant.last_read_at, participant.created_at, thread.created_at)
  ORDER BY crm_message.created_at DESC
  LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 30), 100));
$$;

CREATE OR REPLACE FUNCTION public.crm_mark_thread_read(
  p_tenant_id text,
  p_thread_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_thread_type text;
BEGIN
  IF NOT public.crm_can_access_thread(p_tenant_id, p_thread_id) THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;

  SELECT thread_type INTO v_thread_type
  FROM public.crm_threads
  WHERE tenant_id = p_tenant_id AND id = p_thread_id;

  IF v_thread_type = 'channel' THEN
    INSERT INTO public.crm_thread_participants (tenant_id, thread_id, user_id, last_read_at)
    VALUES (p_tenant_id, p_thread_id, auth.uid(), now())
    ON CONFLICT (tenant_id, thread_id, user_id)
    DO UPDATE SET last_read_at = now();
  ELSE
    UPDATE public.crm_thread_participants
    SET last_read_at = now()
    WHERE tenant_id = p_tenant_id
      AND thread_id = p_thread_id
      AND user_id::text = auth.uid()::text;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.crm_list_unread_notifications(text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_list_unread_notifications(text, integer) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.crm_mark_thread_read(text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_mark_thread_read(text, uuid) TO authenticated, service_role;

COMMIT;
