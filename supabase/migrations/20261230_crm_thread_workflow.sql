BEGIN;

-- =============================================================================
-- Migration 20261230: CRM Thread Workflow Events, Forwarding, Reports & Summaries
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.crm_thread_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id text NOT NULL,
  thread_id uuid NOT NULL,
  actor_id uuid NOT NULL DEFAULT auth.uid(),
  event_type text NOT NULL CHECK (event_type IN ('thread_forwarded', 'thread_report_logged')),
  source_message_id uuid NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, thread_id) REFERENCES public.crm_threads(tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_crm_thread_events_tenant_thread
  ON public.crm_thread_events (tenant_id, thread_id, created_at);

ALTER TABLE public.crm_thread_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_thread_events FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS crm_thread_events_select ON public.crm_thread_events;
CREATE POLICY crm_thread_events_select ON public.crm_thread_events
  FOR SELECT TO authenticated
  USING (public.crm_can_access_thread(tenant_id, thread_id));

GRANT SELECT ON public.crm_thread_events TO authenticated;
GRANT ALL ON public.crm_thread_events TO service_role;

CREATE OR REPLACE FUNCTION public.crm_audit_thread_event()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  INSERT INTO public.tenant_audit_logs (tenant_id, actor_id, event_type, resource_type, resource_id, details)
  VALUES (
    NEW.tenant_id,
    NEW.actor_id,
    NEW.event_type,
    'crm_thread_event',
    NEW.id::text,
    NEW.details
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS crm_thread_events_audit ON public.crm_thread_events;
CREATE TRIGGER crm_thread_events_audit
  AFTER INSERT ON public.crm_thread_events
  FOR EACH ROW EXECUTE FUNCTION public.crm_audit_thread_event();

CREATE OR REPLACE FUNCTION public.crm_forward_message(
  p_tenant_id text,
  p_thread_id uuid,
  p_message_id uuid,
  p_recipient_ids uuid[],
  p_note text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_recipient uuid;
  v_event_id uuid;
BEGIN
  IF NOT public.crm_can_write(p_tenant_id) OR NOT public.crm_can_access_thread(p_tenant_id, p_thread_id) THEN
    RAISE EXCEPTION 'Not authorized to forward message' USING ERRCODE = '42501';
  END IF;

  FOREACH v_recipient IN ARRAY COALESCE(p_recipient_ids, ARRAY[]::uuid[]) LOOP
    INSERT INTO public.crm_thread_participants (tenant_id, thread_id, user_id)
    VALUES (p_tenant_id, p_thread_id, v_recipient)
    ON CONFLICT (tenant_id, thread_id, user_id) DO NOTHING;
  END LOOP;

  INSERT INTO public.crm_thread_events (tenant_id, thread_id, actor_id, event_type, source_message_id, details)
  VALUES (
    p_tenant_id,
    p_thread_id,
    auth.uid(),
    'thread_forwarded',
    p_message_id,
    jsonb_build_object('recipient_ids', p_recipient_ids, 'note', p_note)
  )
  RETURNING id INTO v_event_id;

  RETURN v_event_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.crm_log_thread_report(
  p_tenant_id text,
  p_thread_id uuid,
  p_message_id uuid,
  p_report_type text,
  p_summary text,
  p_status text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_event_id uuid;
BEGIN
  IF NOT public.crm_can_write(p_tenant_id) OR NOT public.crm_can_access_thread(p_tenant_id, p_thread_id) THEN
    RAISE EXCEPTION 'Not authorized to log thread report' USING ERRCODE = '42501';
  END IF;

  IF p_status IS NOT NULL AND p_status IN ('open', 'in_progress', 'resolved') THEN
    UPDATE public.crm_threads
    SET status = p_status, updated_at = now()
    WHERE tenant_id = p_tenant_id AND id = p_thread_id;
  END IF;

  INSERT INTO public.crm_thread_events (tenant_id, thread_id, actor_id, event_type, source_message_id, details)
  VALUES (
    p_tenant_id,
    p_thread_id,
    auth.uid(),
    'thread_report_logged',
    p_message_id,
    jsonb_build_object('report_type', p_report_type, 'summary', p_summary, 'status', p_status)
  )
  RETURNING id INTO v_event_id;

  RETURN v_event_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.crm_list_thread_summaries(
  p_tenant_id text,
  p_include_archived boolean DEFAULT false
)
RETURNS TABLE (
  id uuid,
  title text,
  created_by uuid,
  creator_name text,
  assigned_to uuid,
  assignee_name text,
  has_attachments boolean,
  is_assigned_to_me boolean,
  thread_type text,
  invoice_ref text,
  channel_id uuid,
  status text,
  archived_at timestamptz,
  created_at timestamptz,
  updated_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    thread.id,
    thread.title,
    thread.created_by,
    COALESCE(NULLIF(btrim(creator.full_name), ''), creator.email, 'کاربر')::text AS creator_name,
    thread.assigned_to,
    COALESCE(NULLIF(btrim(assignee.full_name), ''), assignee.email)::text AS assignee_name,
    EXISTS (
      SELECT 1 FROM public.crm_message_attachments a
      WHERE a.tenant_id = thread.tenant_id AND a.thread_id = thread.id
    ) AS has_attachments,
    (thread.assigned_to::text = auth.uid()::text) AS is_assigned_to_me,
    thread.thread_type,
    thread.invoice_ref,
    thread.channel_id,
    thread.status,
    thread.archived_at,
    thread.created_at,
    thread.updated_at
  FROM public.crm_threads thread
  LEFT JOIN public.tenant_users creator
    ON creator.tenant_id::text = thread.tenant_id AND creator.id::text = thread.created_by::text
  LEFT JOIN public.tenant_users assignee
    ON assignee.tenant_id::text = thread.tenant_id AND assignee.id::text = thread.assigned_to::text
  WHERE thread.tenant_id = p_tenant_id
    AND public.crm_can_access_thread(p_tenant_id, thread.id)
    AND (p_include_archived OR thread.archived_at IS NULL)
  ORDER BY thread.updated_at DESC;
$$;

REVOKE ALL ON FUNCTION public.crm_forward_message(text, uuid, uuid, uuid[], text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.crm_log_thread_report(text, uuid, uuid, text, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.crm_list_thread_summaries(text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_forward_message(text, uuid, uuid, uuid[], text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.crm_log_thread_report(text, uuid, uuid, text, text, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.crm_list_thread_summaries(text, boolean) TO authenticated, service_role;

COMMIT;
