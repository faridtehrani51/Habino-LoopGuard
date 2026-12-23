BEGIN;

CREATE TABLE IF NOT EXISTS public.crm_channel_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id text NOT NULL,
  channel_id uuid NOT NULL,
  user_id uuid NOT NULL,
  added_by uuid NOT NULL DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, channel_id, user_id),
  FOREIGN KEY (tenant_id, channel_id) REFERENCES public.crm_channels(tenant_id, id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_crm_channel_members_tenant_channel
  ON public.crm_channel_members (tenant_id, channel_id, user_id);
CREATE INDEX IF NOT EXISTS idx_crm_channel_members_tenant_user
  ON public.crm_channel_members (tenant_id, user_id);

ALTER TABLE public.crm_channel_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_channel_members FORCE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.crm_can_access_channel(p_tenant_id text, p_channel_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT public.crm_user_has_crm_access(p_tenant_id, auth.uid())
    AND EXISTS (
      SELECT 1
      FROM public.crm_channels c
      WHERE c.tenant_id = p_tenant_id
        AND c.id = p_channel_id
        AND (
          public.crm_is_tenant_owner(p_tenant_id)
          OR c.created_by::text = auth.uid()::text
          OR EXISTS (
            SELECT 1 FROM public.crm_channel_members m
            WHERE m.tenant_id = p_tenant_id
              AND m.channel_id = p_channel_id
              AND m.user_id::text = auth.uid()::text
          )
        )
    );
$$;

CREATE OR REPLACE FUNCTION public.crm_can_access_thread(p_tenant_id text, p_thread_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT public.crm_user_has_crm_access(p_tenant_id, auth.uid())
    AND EXISTS (
      SELECT 1
      FROM public.crm_threads t
      WHERE t.tenant_id = p_tenant_id
        AND t.id = p_thread_id
        AND (
          public.crm_is_tenant_owner(p_tenant_id)
          OR t.created_by::text = auth.uid()::text
          OR t.assigned_to::text = auth.uid()::text
          OR (
            t.thread_type = 'channel'
            AND t.channel_id IS NOT NULL
            AND public.crm_can_access_channel(p_tenant_id, t.channel_id)
          )
          OR EXISTS (
            SELECT 1
            FROM public.crm_thread_participants p
            WHERE p.tenant_id = p_tenant_id
              AND p.thread_id = p_thread_id
              AND p.user_id::text = auth.uid()::text
          )
        )
    );
$$;

DROP POLICY IF EXISTS crm_channels_select ON public.crm_channels;
CREATE POLICY crm_channels_select ON public.crm_channels
  FOR SELECT TO authenticated
  USING (public.crm_can_access_channel(tenant_id, id));

DROP POLICY IF EXISTS crm_channel_members_select ON public.crm_channel_members;
CREATE POLICY crm_channel_members_select ON public.crm_channel_members
  FOR SELECT TO authenticated
  USING (public.crm_can_access_channel(tenant_id, channel_id));

DROP POLICY IF EXISTS crm_channel_members_insert ON public.crm_channel_members;
CREATE POLICY crm_channel_members_insert ON public.crm_channel_members
  FOR INSERT TO authenticated
  WITH CHECK (
    public.crm_can_write(tenant_id)
    AND public.crm_can_access_channel(tenant_id, channel_id)
  );

DROP POLICY IF EXISTS crm_channel_members_delete ON public.crm_channel_members;
CREATE POLICY crm_channel_members_delete ON public.crm_channel_members
  FOR DELETE TO authenticated
  USING (
    public.crm_is_tenant_owner(tenant_id)
    OR EXISTS (
      SELECT 1 FROM public.crm_channels c
      WHERE c.tenant_id = tenant_id
        AND c.id = channel_id
        AND c.created_by::text = auth.uid()::text
    )
    OR user_id::text = auth.uid()::text
  );

CREATE OR REPLACE FUNCTION public.crm_channel_member_audit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_member_id uuid;
BEGIN
  v_member_id := COALESCE(NEW.user_id, OLD.user_id);
  INSERT INTO public.tenant_audit_logs (tenant_id, actor_id, event_type, resource_type, resource_id, details)
  VALUES (
    COALESCE(NEW.tenant_id, OLD.tenant_id),
    auth.uid(),
    CASE WHEN TG_OP = 'INSERT' THEN 'channel_member_added' ELSE 'channel_member_removed' END,
    'crm_channel_member',
    v_member_id::text,
    jsonb_build_object('channel_id', COALESCE(NEW.channel_id, OLD.channel_id), 'user_id', v_member_id)
  );
  RETURN COALESCE(NEW, OLD);
END;
$$;

CREATE OR REPLACE FUNCTION public.crm_add_channel_creator()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  INSERT INTO public.crm_channel_members (tenant_id, channel_id, user_id, added_by)
  VALUES (NEW.tenant_id, NEW.id, NEW.created_by, NEW.created_by)
  ON CONFLICT (tenant_id, channel_id, user_id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS crm_channel_creator_member ON public.crm_channels;
CREATE TRIGGER crm_channel_creator_member
  AFTER INSERT ON public.crm_channels
  FOR EACH ROW EXECUTE FUNCTION public.crm_add_channel_creator();

DROP TRIGGER IF EXISTS crm_channel_members_audit ON public.crm_channel_members;
CREATE TRIGGER crm_channel_members_audit
  AFTER INSERT OR DELETE ON public.crm_channel_members
  FOR EACH ROW EXECUTE FUNCTION public.crm_channel_member_audit();

-- Existing channel backfill: creator and active tenant owner only.
INSERT INTO public.crm_channel_members (tenant_id, channel_id, user_id, added_by)
SELECT c.tenant_id, c.id, c.created_by, c.created_by
FROM public.crm_channels c
ON CONFLICT (tenant_id, channel_id, user_id) DO NOTHING;

INSERT INTO public.crm_channel_members (tenant_id, channel_id, user_id, added_by)
SELECT c.tenant_id, c.id, tu.id::uuid, c.created_by::uuid
FROM public.crm_channels c
JOIN public.tenant_users tu
  ON tu.tenant_id::text = c.tenant_id
 AND tu.role = 'tenant_owner'
 AND tu.status = 'active'
ON CONFLICT (tenant_id, channel_id, user_id) DO NOTHING;

CREATE OR REPLACE FUNCTION public.crm_create_channel_atomic(
  p_tenant_id text,
  p_name text,
  p_description text,
  p_member_ids uuid[]
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_channel_id uuid;
  v_member_id uuid;
BEGIN
  IF NOT public.crm_can_write(p_tenant_id) THEN
    RAISE EXCEPTION 'Not authorized to create private channel' USING ERRCODE = '42501';
  END IF;
  IF length(btrim(COALESCE(p_name, ''))) NOT BETWEEN 1 AND 120 THEN
    RAISE EXCEPTION 'نام کانال نامعتبر است';
  END IF;

  INSERT INTO public.crm_channels (tenant_id, name, description, created_by)
  VALUES (p_tenant_id, btrim(p_name), COALESCE(p_description, ''), auth.uid())
  RETURNING id INTO v_channel_id;

  FOREACH v_member_id IN ARRAY COALESCE(p_member_ids, ARRAY[]::uuid[]) LOOP
    IF v_member_id IS NULL THEN
      CONTINUE;
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.tenant_users tu
      WHERE tu.tenant_id::text = p_tenant_id
        AND tu.id::text = v_member_id::text
        AND tu.status = 'active'
        AND tu.role <> 'tenant_auditor'
    ) THEN
      RAISE EXCEPTION 'کاربر انتخاب‌شده فعال و مجاز نیست';
    END IF;
    INSERT INTO public.crm_channel_members (tenant_id, channel_id, user_id, added_by)
    VALUES (p_tenant_id, v_channel_id, v_member_id, auth.uid())
    ON CONFLICT (tenant_id, channel_id, user_id) DO NOTHING;
  END LOOP;

  RETURN v_channel_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.crm_create_thread_atomic(
  p_tenant_id text,
  p_thread_type text,
  p_title text,
  p_channel_id uuid,
  p_invoice_ref text,
  p_recipient_ids uuid[],
  p_first_message text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_thread_id uuid;
  v_recipient_id uuid;
  v_recipient_count integer;
BEGIN
  IF NOT public.crm_can_write(p_tenant_id) THEN
    RAISE EXCEPTION 'Not authorized to create thread' USING ERRCODE = '42501';
  END IF;
  IF p_thread_type NOT IN ('direct', 'channel', 'conference') THEN
    RAISE EXCEPTION 'نوع گفت‌وگو نامعتبر است';
  END IF;
  IF length(btrim(COALESCE(p_title, ''))) NOT BETWEEN 1 AND 240 THEN
    RAISE EXCEPTION 'عنوان پرونده نامعتبر است';
  END IF;
  IF length(btrim(COALESCE(p_first_message, ''))) NOT BETWEEN 1 AND 8000 THEN
    RAISE EXCEPTION 'پیام آغازین نامعتبر است';
  END IF;

  IF p_thread_type = 'channel' THEN
    IF p_channel_id IS NULL OR NOT public.crm_can_access_channel(p_tenant_id, p_channel_id) THEN
      RAISE EXCEPTION 'شما عضو این کانال خصوصی نیستید';
    END IF;
  ELSE
    v_recipient_count := (
      SELECT count(*)
      FROM unnest(COALESCE(p_recipient_ids, ARRAY[]::uuid[])) r
      WHERE r IS NOT NULL AND r::text <> auth.uid()::text
    );
    IF p_thread_type = 'conference' AND v_recipient_count < 1 THEN
      RAISE EXCEPTION 'برای اتاق کنفرانس دست‌کم یک عضو انتخاب کنید';
    END IF;
  END IF;

  INSERT INTO public.crm_threads (tenant_id, thread_type, title, invoice_ref, channel_id, created_by)
  VALUES (
    p_tenant_id,
    p_thread_type,
    btrim(p_title),
    p_invoice_ref,
    CASE WHEN p_thread_type = 'channel' THEN p_channel_id ELSE NULL END,
    auth.uid()
  )
  RETURNING id INTO v_thread_id;

  FOREACH v_recipient_id IN ARRAY COALESCE(p_recipient_ids, ARRAY[]::uuid[]) LOOP
    IF v_recipient_id IS NULL OR v_recipient_id::text = auth.uid()::text THEN
      CONTINUE;
    END IF;
    IF p_thread_type = 'channel' THEN
      IF NOT EXISTS (
        SELECT 1 FROM public.crm_channel_members m
        WHERE m.tenant_id = p_tenant_id
          AND m.channel_id = p_channel_id
          AND m.user_id = v_recipient_id
      ) THEN
        RAISE EXCEPTION 'افزودن غیرعضو به گفت‌وگوی کانال خصوصی مجاز نیست' USING ERRCODE = '42501';
      END IF;
      CONTINUE;
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.tenant_users tu
      WHERE tu.tenant_id::text = p_tenant_id
        AND tu.id::text = v_recipient_id::text
        AND tu.status = 'active'
        AND tu.role <> 'tenant_auditor'
    ) THEN
      RAISE EXCEPTION 'عضو انتخاب‌شده فعال نیست';
    END IF;
    INSERT INTO public.crm_thread_participants (tenant_id, thread_id, user_id, is_conference_member)
    VALUES (p_tenant_id, v_thread_id, v_recipient_id, p_thread_type = 'conference')
    ON CONFLICT (tenant_id, thread_id, user_id) DO NOTHING;
  END LOOP;

  INSERT INTO public.crm_messages (tenant_id, thread_id, author_id, body)
  VALUES (p_tenant_id, v_thread_id, auth.uid(), btrim(p_first_message));

  RETURN v_thread_id;
END;
$$;

ALTER TABLE public.crm_thread_events
  ALTER COLUMN source_message_id DROP NOT NULL;

ALTER TABLE public.crm_thread_events
  DROP CONSTRAINT IF EXISTS crm_thread_events_event_type_check;
ALTER TABLE public.crm_thread_events
  ADD CONSTRAINT crm_thread_events_event_type_check
  CHECK (event_type IN (
    'thread_forwarded',
    'thread_report_logged',
    'member_added',
    'member_removed'
  ));

CREATE OR REPLACE FUNCTION public.crm_list_thread_members(p_tenant_id text, p_thread_id uuid)
RETURNS TABLE (
  user_id uuid,
  full_name text,
  email text,
  role text,
  status text,
  joined_at timestamptz,
  added_by uuid,
  last_read_at timestamptz,
  is_creator boolean,
  is_owner_oversight boolean
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH thread AS (
    SELECT t.*
    FROM public.crm_threads t
    WHERE t.tenant_id = p_tenant_id AND t.id = p_thread_id
  ),
  effective_members AS (
    SELECT
      p.user_id,
      p.created_at AS joined_at,
      NULL::uuid AS member_added_by,
      p.last_read_at
    FROM public.crm_thread_participants p
    WHERE p.tenant_id = p_tenant_id
      AND p.thread_id = p_thread_id
    UNION
    SELECT t.created_by, t.created_at, NULL::uuid, NULL::timestamptz
    FROM thread t
    UNION
    SELECT m.user_id, m.created_at, m.added_by, NULL::timestamptz
    FROM public.crm_channel_members m
    JOIN thread t ON t.thread_type = 'channel' AND t.channel_id = m.channel_id
    WHERE m.tenant_id = p_tenant_id
  )
  SELECT
    em.user_id,
    COALESCE(NULLIF(btrim(tu.full_name), ''), tu.email, 'کاربر')::text,
    tu.email::text,
    tu.role::text,
    tu.status::text,
    em.joined_at,
    em.member_added_by,
    em.last_read_at,
    (t.created_by = em.user_id) AS is_creator,
    (tu.role = 'tenant_owner')
  FROM effective_members em
  JOIN thread t ON true
  JOIN public.tenant_users tu
    ON tu.tenant_id::text = p_tenant_id
   AND tu.id::text = em.user_id::text
  WHERE public.crm_can_access_thread(p_tenant_id, p_thread_id)
  ORDER BY
    CASE WHEN t.created_by = em.user_id THEN 0 ELSE 1 END,
    tu.full_name ASC NULLS LAST,
    tu.email ASC;
$$;

CREATE OR REPLACE FUNCTION public.crm_add_thread_members(
  p_tenant_id text,
  p_thread_id uuid,
  p_user_ids uuid[]
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id uuid;
  v_thread record;
BEGIN
  IF NOT public.crm_can_write(p_tenant_id) OR NOT public.crm_can_access_thread(p_tenant_id, p_thread_id) THEN
    RAISE EXCEPTION 'Not authorized to add thread members' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_thread FROM public.crm_threads
  WHERE tenant_id = p_tenant_id AND id = p_thread_id;
  IF v_thread.thread_type = 'channel' AND v_thread.channel_id IS NOT NULL THEN
    RAISE EXCEPTION 'عضویت کانال از طریق این گفت‌وگو قابل‌افزودن نیست';
  END IF;

  FOREACH v_user_id IN ARRAY COALESCE(p_user_ids, ARRAY[]::uuid[]) LOOP
    IF v_user_id IS NULL OR v_user_id::text = auth.uid()::text THEN CONTINUE; END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.tenant_users tu
      WHERE tu.tenant_id::text = p_tenant_id
        AND tu.id::text = v_user_id::text
        AND tu.status = 'active'
        AND tu.role <> 'tenant_auditor'
    ) THEN
      RAISE EXCEPTION 'کاربر انتخاب‌شده فعال نیست';
    END IF;
    INSERT INTO public.crm_thread_participants (
      tenant_id, thread_id, user_id, is_conference_member
    )
    VALUES (
      p_tenant_id, p_thread_id, v_user_id, v_thread.thread_type = 'conference'
    )
    ON CONFLICT (tenant_id, thread_id, user_id) DO NOTHING;

    IF FOUND THEN
      INSERT INTO public.crm_thread_events (
        tenant_id, thread_id, actor_id, event_type, source_message_id, details
      )
      VALUES (
        p_tenant_id, p_thread_id, auth.uid(), 'member_added', NULL,
        jsonb_build_object('user_id', v_user_id)
      );
    END IF;
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.crm_add_channel_members(
  p_tenant_id text,
  p_channel_id uuid,
  p_user_ids uuid[]
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id uuid;
BEGIN
  IF NOT public.crm_can_write(p_tenant_id) OR NOT public.crm_can_access_channel(p_tenant_id, p_channel_id) THEN
    RAISE EXCEPTION 'Not authorized to add channel members' USING ERRCODE = '42501';
  END IF;
  FOREACH v_user_id IN ARRAY COALESCE(p_user_ids, ARRAY[]::uuid[]) LOOP
    IF v_user_id IS NULL THEN CONTINUE; END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.tenant_users tu
      WHERE tu.tenant_id::text = p_tenant_id
        AND tu.id::text = v_user_id::text
        AND tu.status = 'active'
        AND tu.role <> 'tenant_auditor'
    ) THEN
      RAISE EXCEPTION 'کاربر انتخاب‌شده فعال و مجاز نیست';
    END IF;
    INSERT INTO public.crm_channel_members (tenant_id, channel_id, user_id, added_by)
    VALUES (p_tenant_id, p_channel_id, v_user_id, auth.uid())
    ON CONFLICT (tenant_id, channel_id, user_id) DO NOTHING;
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.crm_remove_thread_member(
  p_tenant_id text,
  p_thread_id uuid,
  p_user_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_creator uuid;
BEGIN
  SELECT created_by INTO v_creator FROM public.crm_threads
  WHERE tenant_id = p_tenant_id AND id = p_thread_id;
  IF v_creator IS NULL THEN RAISE EXCEPTION 'پرونده پیدا نشد'; END IF;
  IF NOT (
    public.crm_is_tenant_owner(p_tenant_id)
    OR v_creator::text = auth.uid()::text
    OR p_user_id::text = auth.uid()::text
  ) THEN
    RAISE EXCEPTION 'Not authorized to remove thread member' USING ERRCODE = '42501';
  END IF;
  IF p_user_id::text = v_creator::text
     AND v_creator::text <> auth.uid()::text
     AND NOT public.crm_is_tenant_owner(p_tenant_id) THEN
    RAISE EXCEPTION 'سازندهٔ گفت‌وگو قابل حذف توسط کاربران دیگر نیست';
  END IF;

  DELETE FROM public.crm_thread_participants
  WHERE tenant_id = p_tenant_id AND thread_id = p_thread_id AND user_id = p_user_id;

  INSERT INTO public.crm_thread_events (
    tenant_id, thread_id, actor_id, event_type, source_message_id, details
  )
  VALUES (
    p_tenant_id, p_thread_id, auth.uid(), 'member_removed', NULL,
    jsonb_build_object('user_id', p_user_id)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.crm_remove_channel_member(
  p_tenant_id text,
  p_channel_id uuid,
  p_user_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_creator uuid;
BEGIN
  SELECT created_by INTO v_creator FROM public.crm_channels
  WHERE tenant_id = p_tenant_id AND id = p_channel_id;
  IF v_creator IS NULL THEN RAISE EXCEPTION 'کانال پیدا نشد'; END IF;
  IF NOT (
    public.crm_is_tenant_owner(p_tenant_id)
    OR v_creator::text = auth.uid()::text
    OR p_user_id::text = auth.uid()::text
  ) THEN
    RAISE EXCEPTION 'Not authorized to remove channel member' USING ERRCODE = '42501';
  END IF;
  IF p_user_id::text = v_creator::text
     AND v_creator::text <> auth.uid()::text
     AND NOT public.crm_is_tenant_owner(p_tenant_id) THEN
    RAISE EXCEPTION 'سازندهٔ کانال قابل حذف نیست';
  END IF;

  DELETE FROM public.crm_channel_members
  WHERE tenant_id = p_tenant_id AND channel_id = p_channel_id AND user_id = p_user_id;
END;
$$;

DROP FUNCTION IF EXISTS public.crm_list_thread_summaries(text, boolean);
CREATE FUNCTION public.crm_list_thread_summaries(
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
  channel_name text,
  status text,
  archived_at timestamptz,
  created_at timestamptz,
  updated_at timestamptz,
  member_count integer,
  member_preview jsonb
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH members AS (
    SELECT
      thread.id AS thread_id,
      count(DISTINCT member.user_id)::integer AS member_count,
      jsonb_agg(
        DISTINCT jsonb_build_object(
          'user_id', member.user_id,
          'full_name', COALESCE(NULLIF(btrim(tu.full_name), ''), tu.email)
        )
      ) FILTER (WHERE member.user_id IS NOT NULL) AS member_preview
    FROM public.crm_threads thread
    LEFT JOIN (
      SELECT p.tenant_id, p.thread_id, p.user_id
      FROM public.crm_thread_participants p
      UNION ALL
      SELECT t.tenant_id, t.id, t.created_by
      FROM public.crm_threads t
      UNION ALL
      SELECT cm.tenant_id, t.id, cm.user_id
      FROM public.crm_threads t
      JOIN public.crm_channel_members cm
        ON cm.tenant_id = t.tenant_id
       AND cm.channel_id = t.channel_id
      WHERE t.thread_type = 'channel'
    ) member ON member.tenant_id = thread.tenant_id
      AND member.thread_id = thread.id
    LEFT JOIN public.tenant_users tu
      ON tu.tenant_id::text = thread.tenant_id
     AND tu.id::text = member.user_id::text
    GROUP BY thread.id
  )
  SELECT
    thread.id,
    thread.title,
    thread.created_by,
    COALESCE(NULLIF(btrim(creator.full_name), ''), creator.email, 'کاربر')::text,
    thread.assigned_to,
    COALESCE(NULLIF(btrim(assignee.full_name), ''), assignee.email)::text,
    EXISTS (
      SELECT 1 FROM public.crm_message_attachments a
      WHERE a.tenant_id = thread.tenant_id AND a.thread_id = thread.id
    ),
    (thread.assigned_to::text = auth.uid()::text),
    thread.thread_type,
    thread.invoice_ref,
    thread.channel_id,
    channel.name,
    thread.status,
    thread.archived_at,
    thread.created_at,
    thread.updated_at,
    COALESCE(members.member_count, 1),
    COALESCE(members.member_preview, '[]'::jsonb)
  FROM public.crm_threads thread
  LEFT JOIN public.tenant_users creator
    ON creator.tenant_id::text = thread.tenant_id
   AND creator.id::text = thread.created_by::text
  LEFT JOIN public.tenant_users assignee
    ON assignee.tenant_id::text = thread.tenant_id
   AND assignee.id::text = thread.assigned_to::text
  LEFT JOIN public.crm_channels channel
    ON channel.tenant_id = thread.tenant_id AND channel.id = thread.channel_id
  LEFT JOIN members ON members.thread_id = thread.id
  WHERE thread.tenant_id = p_tenant_id
    AND public.crm_can_access_thread(p_tenant_id, thread.id)
    AND (p_include_archived OR thread.archived_at IS NULL)
  ORDER BY thread.updated_at DESC;
$$;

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
  v_thread record;
  v_recipient uuid;
  v_event_id uuid;
BEGIN
  IF NOT public.crm_can_write(p_tenant_id) OR NOT public.crm_can_access_thread(p_tenant_id, p_thread_id) THEN
    RAISE EXCEPTION 'Not authorized to forward message' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_thread FROM public.crm_threads
  WHERE tenant_id = p_tenant_id AND id = p_thread_id;

  IF NOT EXISTS (
    SELECT 1 FROM public.crm_messages m
    WHERE m.tenant_id = p_tenant_id
      AND m.thread_id = p_thread_id
      AND m.id = p_message_id
  ) THEN
    RAISE EXCEPTION 'پیام موردنظر در این پرونده یافت نشد';
  END IF;

  FOREACH v_recipient IN ARRAY COALESCE(p_recipient_ids, ARRAY[]::uuid[]) LOOP
    IF v_recipient IS NULL THEN
      CONTINUE;
    END IF;
    IF v_thread.thread_type = 'channel' THEN
      IF NOT EXISTS (
        SELECT 1 FROM public.crm_channel_members m
        WHERE m.tenant_id = p_tenant_id
          AND m.channel_id = v_thread.channel_id
          AND m.user_id = v_recipient
      ) THEN
        RAISE EXCEPTION 'ارجاع در کانال بدون عضویت گیرنده مجاز نیست';
      END IF;
    ELSE
      IF NOT EXISTS (
        SELECT 1 FROM public.tenant_users tu
        WHERE tu.tenant_id::text = p_tenant_id
          AND tu.id::text = v_recipient::text
          AND tu.status = 'active'
          AND tu.role <> 'tenant_auditor'
      ) THEN
        RAISE EXCEPTION 'گیرنده ارجاع فعال و مجاز نیست';
      END IF;
      INSERT INTO public.crm_thread_participants (
        tenant_id, thread_id, user_id, is_conference_member
      )
      VALUES (
        p_tenant_id, p_thread_id, v_recipient,
        v_thread.thread_type = 'conference'
      )
      ON CONFLICT (tenant_id, thread_id, user_id) DO NOTHING;
    END IF;
  END LOOP;

  INSERT INTO public.crm_thread_events (
    tenant_id, thread_id, actor_id, event_type, source_message_id, details
  )
  VALUES (
    p_tenant_id, p_thread_id, auth.uid(), 'thread_forwarded', p_message_id,
    jsonb_build_object('recipient_ids', p_recipient_ids, 'note', p_note)
  )
  RETURNING id INTO v_event_id;
  RETURN v_event_id;
END;
$$;

REVOKE ALL ON FUNCTION public.crm_create_channel_atomic(text, text, text, uuid[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.crm_create_thread_atomic(text, text, text, uuid, text, uuid[], text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.crm_list_thread_members(text, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.crm_add_thread_members(text, uuid, uuid[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.crm_add_channel_members(text, uuid, uuid[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.crm_remove_thread_member(text, uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.crm_remove_channel_member(text, uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.crm_can_access_channel(text, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.crm_list_thread_summaries(text, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.crm_forward_message(text, uuid, uuid, uuid[], text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.crm_create_channel_atomic(text, text, text, uuid[]) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.crm_create_thread_atomic(text, text, text, uuid, text, uuid[], text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.crm_list_thread_members(text, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.crm_add_thread_members(text, uuid, uuid[]) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.crm_add_channel_members(text, uuid, uuid[]) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.crm_remove_thread_member(text, uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.crm_remove_channel_member(text, uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.crm_can_access_channel(text, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.crm_list_thread_summaries(text, boolean) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.crm_forward_message(text, uuid, uuid, uuid[], text) TO authenticated, service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.crm_channel_members TO service_role;
GRANT SELECT ON public.crm_channel_members TO authenticated;

COMMIT;
