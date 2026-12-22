BEGIN;

ALTER TABLE public.crm_messages REPLICA IDENTITY FULL;
ALTER TABLE public.crm_thread_events REPLICA IDENTITY FULL;

DO $publication$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'crm_messages'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.crm_messages;
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'crm_thread_events'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.crm_thread_events;
    END IF;
  END IF;
END;
$publication$;

DROP FUNCTION IF EXISTS public.crm_list_unread_notifications(text, integer);
CREATE FUNCTION public.crm_list_unread_notifications(
  p_tenant_id text,
  p_limit integer DEFAULT 30
)
RETURNS TABLE (
  notification_id text,
  message_id uuid,
  thread_id uuid,
  thread_title text,
  author_name text,
  body text,
  created_at timestamptz,
  notification_type text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH unread_messages AS (
    SELECT
      ('message:' || message.id::text)::text AS notification_id,
      message.id AS message_id,
      thread.id AS thread_id,
      thread.title::text AS thread_title,
      COALESCE(NULLIF(btrim(author.full_name), ''), author.email, 'همکار')::text AS author_name,
      message.body::text AS body,
      message.created_at,
      'message'::text AS notification_type
    FROM public.crm_messages message
    JOIN public.crm_threads thread
      ON thread.tenant_id = message.tenant_id
     AND thread.id = message.thread_id
    LEFT JOIN public.crm_thread_participants participant
      ON participant.tenant_id = thread.tenant_id
     AND participant.thread_id = thread.id
     AND participant.user_id::text = auth.uid()::text
    LEFT JOIN public.crm_channel_members channel_member
      ON channel_member.tenant_id = thread.tenant_id
     AND channel_member.channel_id = thread.channel_id
     AND channel_member.user_id::text = auth.uid()::text
    LEFT JOIN public.tenant_users author
      ON author.tenant_id::text = message.tenant_id
     AND author.id::text = message.author_id::text
    WHERE thread.tenant_id = p_tenant_id
      AND thread.archived_at IS NULL
      AND public.crm_can_access_thread(p_tenant_id, thread.id)
      AND message.author_id::text <> auth.uid()::text
      AND (
        (thread.thread_type = 'channel' AND channel_member.user_id IS NOT NULL)
        OR (thread.thread_type <> 'channel' AND participant.user_id IS NOT NULL)
      )
      AND CASE
        WHEN participant.last_read_at IS NOT NULL
          THEN message.created_at > participant.last_read_at
        ELSE message.created_at >= COALESCE(
          channel_member.created_at,
          participant.created_at,
          thread.created_at
        )
      END
  ),
  unread_referrals AS (
    SELECT
      ('forward:' || referral.id::text)::text AS notification_id,
      message.id AS message_id,
      thread.id AS thread_id,
      thread.title::text AS thread_title,
      COALESCE(NULLIF(btrim(author.full_name), ''), author.email, 'همکار')::text AS author_name,
      CASE
        WHEN NULLIF(btrim(referral.details->>'note'), '') IS NULL THEN message.body
        ELSE message.body || E'\n' || 'یادداشت ارجاع: ' || btrim(referral.details->>'note')
      END::text AS body,
      referral.created_at,
      'thread_forwarded'::text AS notification_type
    FROM public.crm_thread_events referral
    JOIN public.crm_threads thread
      ON thread.tenant_id = referral.tenant_id
     AND thread.id = referral.thread_id
    JOIN public.crm_messages message
      ON message.tenant_id = referral.tenant_id
     AND message.thread_id = referral.thread_id
     AND message.id = referral.source_message_id
    LEFT JOIN public.crm_thread_participants participant
      ON participant.tenant_id = thread.tenant_id
     AND participant.thread_id = thread.id
     AND participant.user_id::text = auth.uid()::text
    LEFT JOIN public.crm_channel_members channel_member
      ON channel_member.tenant_id = thread.tenant_id
     AND channel_member.channel_id = thread.channel_id
     AND channel_member.user_id::text = auth.uid()::text
    LEFT JOIN public.tenant_users author
      ON author.tenant_id::text = message.tenant_id
     AND author.id::text = message.author_id::text
    WHERE referral.tenant_id = p_tenant_id
      AND referral.event_type = 'thread_forwarded'
      AND thread.archived_at IS NULL
      AND public.crm_can_access_thread(p_tenant_id, thread.id)
      AND COALESCE(referral.details->'recipient_ids', '[]'::jsonb)
        @> jsonb_build_array(auth.uid()::text)
      AND (
        (thread.thread_type = 'channel' AND channel_member.user_id IS NOT NULL)
        OR (thread.thread_type <> 'channel' AND participant.user_id IS NOT NULL)
      )
      AND CASE
        WHEN participant.last_read_at IS NOT NULL
          THEN referral.created_at > participant.last_read_at
        ELSE referral.created_at >= COALESCE(
          channel_member.created_at,
          participant.created_at,
          thread.created_at
        )
      END
  )
  SELECT notification.notification_id,
         notification.message_id,
         notification.thread_id,
         notification.thread_title,
         notification.author_name,
         notification.body,
         notification.created_at,
         notification.notification_type
  FROM (
    SELECT * FROM unread_messages
    UNION ALL
    SELECT * FROM unread_referrals
  ) notification
  ORDER BY notification.created_at DESC
  LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 30), 100));
$$;

REVOKE ALL ON FUNCTION public.crm_list_unread_notifications(text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_list_unread_notifications(text, integer) TO authenticated, service_role;

COMMIT;
