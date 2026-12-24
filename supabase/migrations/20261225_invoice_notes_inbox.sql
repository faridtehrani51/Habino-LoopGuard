BEGIN;

CREATE TABLE IF NOT EXISTS public.invoice_note_threads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id text NOT NULL,
  invoice_number text NOT NULL CHECK (length(btrim(invoice_number)) BETWEEN 1 AND 120),
  invoice_date date,
  amount numeric(18, 2) CHECK (amount IS NULL OR amount >= 0),
  description text NOT NULL CHECK (length(btrim(description)) BETWEEN 1 AND 4000),
  created_by uuid NOT NULL DEFAULT auth.uid(),
  recipient_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id)
);

CREATE TABLE IF NOT EXISTS public.invoice_note_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id text NOT NULL,
  thread_id uuid NOT NULL,
  author_id uuid NOT NULL DEFAULT auth.uid(),
  body text NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 4000),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT invoice_note_messages_thread_fk
    FOREIGN KEY (tenant_id, thread_id)
    REFERENCES public.invoice_note_threads (tenant_id, id)
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS invoice_note_threads_tenant_created_idx
  ON public.invoice_note_threads (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS invoice_note_threads_creator_idx
  ON public.invoice_note_threads (tenant_id, created_by, created_at DESC);
CREATE INDEX IF NOT EXISTS invoice_note_threads_recipient_idx
  ON public.invoice_note_threads (tenant_id, recipient_id, created_at DESC)
  WHERE recipient_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS invoice_note_messages_tenant_thread_created_idx
  ON public.invoice_note_messages (tenant_id, thread_id, created_at);

CREATE OR REPLACE FUNCTION public.invoice_note_user_is_active_member(
  p_tenant_id text,
  p_user_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
SELECT auth.role() = 'authenticated'
   AND auth.uid() IS NOT NULL
   AND p_tenant_id IS NOT NULL
     AND p_user_id IS NOT NULL
   AND EXISTS (
     SELECT 1
       FROM public.tenant_users requester
      WHERE requester.id::text = auth.uid()::text
        AND requester.tenant_id::text = p_tenant_id
        AND requester.status = 'active'
   )
     AND EXISTS (
       SELECT 1
         FROM public.tenant_users tu
        WHERE tu.id::text = p_user_id::text
          AND tu.tenant_id::text = p_tenant_id
          AND tu.status = 'active'
     );
$$;

CREATE OR REPLACE FUNCTION public.invoice_note_can_access_thread(
  p_tenant_id text,
  p_thread_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT auth.role() = 'authenticated'
     AND auth.uid() IS NOT NULL
     AND EXISTS (
       SELECT 1
         FROM public.invoice_note_threads thread
         JOIN public.tenant_users member
           ON member.id::text = auth.uid()::text
          AND member.tenant_id::text = thread.tenant_id
          AND member.status = 'active'
        WHERE thread.id = p_thread_id
          AND thread.tenant_id = p_tenant_id
          AND (
            thread.created_by = auth.uid()
            OR thread.recipient_id = auth.uid()
            OR member.role = 'tenant_owner'
          )
     );
$$;

CREATE OR REPLACE FUNCTION public.prevent_invoice_note_thread_identity_change()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.created_by IS DISTINCT FROM OLD.created_by
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'invoice note thread ownership and tenant are immutable.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS invoice_note_thread_identity_guard ON public.invoice_note_threads;
CREATE TRIGGER invoice_note_thread_identity_guard
  BEFORE UPDATE ON public.invoice_note_threads
  FOR EACH ROW EXECUTE FUNCTION public.prevent_invoice_note_thread_identity_change();

CREATE OR REPLACE FUNCTION public.touch_invoice_note_thread_on_message()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  UPDATE public.invoice_note_threads
     SET updated_at = NEW.created_at
   WHERE tenant_id = NEW.tenant_id
     AND id = NEW.thread_id;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS invoice_note_message_touch_thread ON public.invoice_note_messages;
CREATE TRIGGER invoice_note_message_touch_thread
  AFTER INSERT ON public.invoice_note_messages
  FOR EACH ROW EXECUTE FUNCTION public.touch_invoice_note_thread_on_message();

ALTER TABLE public.invoice_note_threads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoice_note_threads FORCE ROW LEVEL SECURITY;
ALTER TABLE public.invoice_note_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoice_note_messages FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS invoice_note_threads_select ON public.invoice_note_threads;
CREATE POLICY invoice_note_threads_select
  ON public.invoice_note_threads FOR SELECT TO authenticated
  USING (public.invoice_note_can_access_thread(tenant_id, id));

DROP POLICY IF EXISTS invoice_note_threads_insert ON public.invoice_note_threads;
CREATE POLICY invoice_note_threads_insert
  ON public.invoice_note_threads FOR INSERT TO authenticated
  WITH CHECK (
    auth.role() = 'authenticated'
    AND created_by = auth.uid()
    AND public.invoice_note_user_is_active_member(tenant_id, auth.uid())
    AND (
      recipient_id IS NULL
      OR public.invoice_note_user_is_active_member(tenant_id, recipient_id)
    )
  );

DROP POLICY IF EXISTS invoice_note_threads_update ON public.invoice_note_threads;
CREATE POLICY invoice_note_threads_update
  ON public.invoice_note_threads FOR UPDATE TO authenticated
  USING (
    auth.role() = 'authenticated'
    AND created_by = auth.uid()
    AND public.invoice_note_user_is_active_member(tenant_id, auth.uid())
  )
  WITH CHECK (
    auth.role() = 'authenticated'
    AND created_by = auth.uid()
    AND public.invoice_note_user_is_active_member(tenant_id, auth.uid())
    AND (
      recipient_id IS NULL
      OR public.invoice_note_user_is_active_member(tenant_id, recipient_id)
    )
  );

DROP POLICY IF EXISTS invoice_note_messages_select ON public.invoice_note_messages;
CREATE POLICY invoice_note_messages_select
  ON public.invoice_note_messages FOR SELECT TO authenticated
  USING (public.invoice_note_can_access_thread(tenant_id, thread_id));

DROP POLICY IF EXISTS invoice_note_messages_insert ON public.invoice_note_messages;
CREATE POLICY invoice_note_messages_insert
  ON public.invoice_note_messages FOR INSERT TO authenticated
  WITH CHECK (
    auth.role() = 'authenticated'
    AND author_id = auth.uid()
    AND public.invoice_note_can_access_thread(tenant_id, thread_id)
  );

REVOKE ALL ON FUNCTION public.invoice_note_user_is_active_member(text, uuid)
  FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.invoice_note_can_access_thread(text, uuid)
  FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.prevent_invoice_note_thread_identity_change()
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.touch_invoice_note_thread_on_message()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.invoice_note_user_is_active_member(text, uuid)
  TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.invoice_note_can_access_thread(text, uuid)
  TO authenticated, service_role;

REVOKE ALL ON public.invoice_note_threads, public.invoice_note_messages FROM anon;
GRANT SELECT, INSERT, UPDATE ON public.invoice_note_threads TO authenticated;
GRANT SELECT, INSERT ON public.invoice_note_messages TO authenticated;
GRANT ALL ON public.invoice_note_threads, public.invoice_note_messages TO service_role;

COMMIT;
