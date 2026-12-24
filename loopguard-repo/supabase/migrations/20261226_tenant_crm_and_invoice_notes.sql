BEGIN;

-- =============================================================================
-- Migration 20261226: Tenant Internal CRM, Safe Attachments, Audit Logs & Legacy Invoice Notes
-- Hardened RLS (ENABLE + FORCE) with tenant-scoped membership checks.
-- =============================================================================

-- Legacy invoice note tables (preserved non-destructively for migration/audit compatibility)
CREATE TABLE IF NOT EXISTS public.invoice_note_threads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id text NOT NULL,
  invoice_ref text,
  title text NOT NULL DEFAULT 'یادداشت فاکتور',
  created_by uuid NOT NULL DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_invoice_note_threads_tenant
  ON public.invoice_note_threads (tenant_id, created_at DESC);
ALTER TABLE public.invoice_note_threads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoice_note_threads FORCE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.invoice_note_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id text NOT NULL,
  thread_id uuid NOT NULL REFERENCES public.invoice_note_threads(id) ON DELETE CASCADE,
  author_id uuid NOT NULL DEFAULT auth.uid(),
  body text NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 8000),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_invoice_note_messages_tenant_thread
  ON public.invoice_note_messages (tenant_id, thread_id, created_at);
ALTER TABLE public.invoice_note_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoice_note_messages FORCE ROW LEVEL SECURITY;

-- Core CRM tables
CREATE TABLE IF NOT EXISTS public.crm_channels (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id text NOT NULL,
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  description text NOT NULL DEFAULT '',
  created_by uuid NOT NULL DEFAULT auth.uid(),
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id)
);
CREATE INDEX IF NOT EXISTS idx_crm_channels_tenant
  ON public.crm_channels (tenant_id, archived_at, name);

CREATE TABLE IF NOT EXISTS public.crm_threads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id text NOT NULL,
  thread_type text NOT NULL DEFAULT 'direct' CHECK (thread_type IN ('direct', 'channel', 'conference')),
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 240),
  invoice_ref text,
  channel_id uuid,
  created_by uuid NOT NULL DEFAULT auth.uid(),
  assigned_to uuid,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'resolved')),
  source_kind text NOT NULL DEFAULT 'crm',
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id)
);
CREATE INDEX IF NOT EXISTS idx_crm_threads_tenant_status
  ON public.crm_threads (tenant_id, archived_at, status, updated_at DESC);

CREATE TABLE IF NOT EXISTS public.crm_thread_participants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id text NOT NULL,
  thread_id uuid NOT NULL,
  user_id uuid NOT NULL,
  is_conference_member boolean NOT NULL DEFAULT false,
  last_read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, thread_id, user_id),
  FOREIGN KEY (tenant_id, thread_id) REFERENCES public.crm_threads(tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_crm_thread_participants_tenant_user
  ON public.crm_thread_participants (tenant_id, user_id, thread_id);

CREATE TABLE IF NOT EXISTS public.crm_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id text NOT NULL,
  thread_id uuid NOT NULL,
  author_id uuid NOT NULL DEFAULT auth.uid(),
  body text NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 8000),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, thread_id) REFERENCES public.crm_threads(tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_crm_messages_tenant_thread_created
  ON public.crm_messages (tenant_id, thread_id, created_at);

CREATE TABLE IF NOT EXISTS public.crm_external_file_blobs (
  tenant_id text NOT NULL,
  sha256 text NOT NULL CHECK (sha256 ~ '^[a-f0-9]{64}$'),
  storage_path text NOT NULL,
  mime_type text,
  file_size bigint CHECK (file_size IS NULL OR (file_size >= 1 AND file_size <= 15728640)),
  created_by uuid NOT NULL DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, sha256)
);
CREATE INDEX IF NOT EXISTS idx_crm_external_file_blobs_tenant
  ON public.crm_external_file_blobs (tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.crm_message_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id text NOT NULL,
  thread_id uuid NOT NULL,
  message_id uuid NOT NULL,
  attachment_type text NOT NULL CHECK (attachment_type IN ('habino_doc', 'external_file')),
  doc_type text,
  doc_ref text,
  invoice_ref text,
  doc_snapshot_json jsonb,
  doc_version text,
  file_name text,
  mime_type text,
  file_size bigint,
  storage_path text,
  sha256 text NOT NULL CHECK (sha256 ~ '^[a-f0-9]{64}$'),
  created_by uuid NOT NULL DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, thread_id) REFERENCES public.crm_threads(tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_crm_message_attachments_tenant_thread
  ON public.crm_message_attachments (tenant_id, thread_id, created_at);

CREATE TABLE IF NOT EXISTS public.tenant_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id text NOT NULL,
  actor_id uuid,
  event_type text NOT NULL,
  resource_type text NOT NULL,
  resource_id text,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_tenant_audit_logs_tenant_created
  ON public.tenant_audit_logs (tenant_id, created_at DESC);

-- Enable and FORCE RLS on every CRM & audit table
ALTER TABLE public.crm_threads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_threads FORCE ROW LEVEL SECURITY;
ALTER TABLE public.crm_thread_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_thread_participants FORCE ROW LEVEL SECURITY;
ALTER TABLE public.crm_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_messages FORCE ROW LEVEL SECURITY;
ALTER TABLE public.crm_channels ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_channels FORCE ROW LEVEL SECURITY;
ALTER TABLE public.crm_message_attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_message_attachments FORCE ROW LEVEL SECURITY;
ALTER TABLE public.crm_external_file_blobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_external_file_blobs FORCE ROW LEVEL SECURITY;
ALTER TABLE public.tenant_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tenant_audit_logs FORCE ROW LEVEL SECURITY;

-- Helper authorization functions (strictly active tenant members)
CREATE OR REPLACE FUNCTION public.crm_is_active_member(p_tenant_id text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.tenant_users tu
    WHERE tu.tenant_id::text = p_tenant_id
      AND tu.id::text = auth.uid()::text
      AND tu.status = 'active'
  );
$$;

CREATE OR REPLACE FUNCTION public.crm_is_tenant_owner(p_tenant_id text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.tenant_users tu
    WHERE tu.tenant_id::text = p_tenant_id
      AND tu.id::text = auth.uid()::text
      AND tu.status = 'active'
      AND tu.role = 'tenant_owner'
  );
$$;

CREATE OR REPLACE FUNCTION public.crm_can_write(p_tenant_id text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.tenant_users tu
    WHERE tu.tenant_id::text = p_tenant_id
      AND tu.id::text = auth.uid()::text
      AND tu.status = 'active'
      AND tu.role <> 'tenant_auditor'
  );
$$;

CREATE OR REPLACE FUNCTION public.crm_can_view_source_document(
  p_tenant_id text,
  p_doc_type text
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.tenant_users tu
    WHERE tu.tenant_id::text = p_tenant_id
      AND tu.id::text = auth.uid()::text
      AND tu.status = 'active'
      AND (
        tu.role = 'tenant_owner'
        OR p_doc_type IS NULL
        OR (p_doc_type IN ('invoice', 'proforma', 'receipt') AND (tu.permissions ? 'accounting:manage_invoices' OR tu.role IN ('tenant_accountant', 'tenant_cashier', 'tenant_auditor')))
        OR (p_doc_type IN ('voucher', 'report') AND (tu.permissions ? 'accounting:view_reports' OR tu.role IN ('tenant_accountant', 'tenant_auditor')))
        OR (p_doc_type = 'contract' AND (tu.permissions ? 'accounting:access_ledger' OR tu.role IN ('tenant_accountant', 'tenant_auditor')))
      )
  );
$$;

CREATE OR REPLACE FUNCTION public.crm_can_access_thread(
  p_tenant_id text,
  p_thread_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT public.crm_is_active_member(p_tenant_id)
    AND EXISTS (
      SELECT 1
      FROM public.crm_threads t
      WHERE t.tenant_id = p_tenant_id
        AND t.id = p_thread_id
        AND (
          public.crm_is_tenant_owner(p_tenant_id)
          OR t.created_by::text = auth.uid()::text
          OR t.assigned_to::text = auth.uid()::text
          OR t.thread_type = 'channel'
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

-- Touch updated_at helper
CREATE OR REPLACE FUNCTION public.crm_touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- Identity & immutability guards
CREATE OR REPLACE FUNCTION public.crm_guard_thread_identity()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.created_by := auth.uid();
  ELSIF TG_OP = 'UPDATE' THEN
    NEW.created_by := OLD.created_by;
    NEW.tenant_id := OLD.tenant_id;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.crm_add_creator_participant()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  INSERT INTO public.crm_thread_participants (tenant_id, thread_id, user_id, is_conference_member)
  VALUES (NEW.tenant_id, NEW.id, NEW.created_by, NEW.thread_type = 'conference')
  ON CONFLICT (tenant_id, thread_id, user_id) DO NOTHING;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.crm_write_audit_event()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_tenant_id text;
  v_resource_id text;
BEGIN
  v_tenant_id := COALESCE(NEW.tenant_id, OLD.tenant_id);
  v_resource_id := COALESCE(NEW.id::text, OLD.id::text);
  INSERT INTO public.tenant_audit_logs (tenant_id, actor_id, event_type, resource_type, resource_id, details)
  VALUES (
    v_tenant_id,
    auth.uid(),
    lower(TG_TABLE_NAME || '_' || TG_OP),
    TG_TABLE_NAME,
    v_resource_id,
    jsonb_build_object('op', TG_OP)
  );
  RETURN COALESCE(NEW, OLD);
END;
$$;

-- Document notes identity guard
CREATE OR REPLACE FUNCTION public.document_notes_guard_identity()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.author_id := auth.uid();
  ELSIF TG_OP = 'UPDATE' THEN
    NEW.author_id := OLD.author_id;
    NEW.tenant_id := OLD.tenant_id;
    NEW.document_type := OLD.document_type;
    NEW.document_id := OLD.document_id;
  END IF;
  RETURN NEW;
END;
$$;

-- Safe triggers
DROP TRIGGER IF EXISTS crm_channels_touch_updated_at ON public.crm_channels;
CREATE TRIGGER crm_channels_touch_updated_at
  BEFORE UPDATE ON public.crm_channels
  FOR EACH ROW EXECUTE FUNCTION public.crm_touch_updated_at();

DROP TRIGGER IF EXISTS crm_threads_touch_updated_at ON public.crm_threads;
CREATE TRIGGER crm_threads_touch_updated_at
  BEFORE UPDATE ON public.crm_threads
  FOR EACH ROW EXECUTE FUNCTION public.crm_touch_updated_at();

DROP TRIGGER IF EXISTS crm_threads_identity_guard ON public.crm_threads;
CREATE TRIGGER crm_threads_identity_guard
  BEFORE INSERT OR UPDATE ON public.crm_threads
  FOR EACH ROW EXECUTE FUNCTION public.crm_guard_thread_identity();

DROP TRIGGER IF EXISTS crm_threads_creator_participant ON public.crm_threads;
CREATE TRIGGER crm_threads_creator_participant
  AFTER INSERT ON public.crm_threads
  FOR EACH ROW EXECUTE FUNCTION public.crm_add_creator_participant();

DROP TRIGGER IF EXISTS crm_threads_audit ON public.crm_threads;
CREATE TRIGGER crm_threads_audit
  AFTER INSERT OR UPDATE ON public.crm_threads
  FOR EACH ROW EXECUTE FUNCTION public.crm_write_audit_event();

DROP TRIGGER IF EXISTS crm_channels_audit ON public.crm_channels;
CREATE TRIGGER crm_channels_audit
  AFTER INSERT OR UPDATE ON public.crm_channels
  FOR EACH ROW EXECUTE FUNCTION public.crm_write_audit_event();

DROP TRIGGER IF EXISTS crm_participants_audit ON public.crm_thread_participants;
CREATE TRIGGER crm_participants_audit
  AFTER INSERT OR DELETE ON public.crm_thread_participants
  FOR EACH ROW EXECUTE FUNCTION public.crm_write_audit_event();

DROP TRIGGER IF EXISTS crm_messages_audit ON public.crm_messages;
CREATE TRIGGER crm_messages_audit
  AFTER INSERT ON public.crm_messages
  FOR EACH ROW EXECUTE FUNCTION public.crm_write_audit_event();

DROP TRIGGER IF EXISTS crm_attachments_audit ON public.crm_message_attachments;
CREATE TRIGGER crm_attachments_audit
  AFTER INSERT ON public.crm_message_attachments
  FOR EACH ROW EXECUTE FUNCTION public.crm_write_audit_event();

DROP TRIGGER IF EXISTS document_notes_validate_identity ON public.document_notes;
CREATE TRIGGER document_notes_validate_identity
  BEFORE INSERT OR UPDATE ON public.document_notes
  FOR EACH ROW EXECUTE FUNCTION public.document_notes_guard_identity();

-- RLS Policies
DROP POLICY IF EXISTS crm_channels_select ON public.crm_channels;
CREATE POLICY crm_channels_select ON public.crm_channels
  FOR SELECT TO authenticated
  USING (public.crm_is_active_member(tenant_id));

DROP POLICY IF EXISTS crm_channels_insert ON public.crm_channels;
CREATE POLICY crm_channels_insert ON public.crm_channels
  FOR INSERT TO authenticated
  WITH CHECK (public.crm_can_write(tenant_id) AND created_by::text = auth.uid()::text);

DROP POLICY IF EXISTS crm_threads_select ON public.crm_threads;
CREATE POLICY crm_threads_select ON public.crm_threads
  FOR SELECT TO authenticated
  USING (public.crm_can_access_thread(tenant_id, id));

DROP POLICY IF EXISTS crm_threads_insert ON public.crm_threads;
CREATE POLICY crm_threads_insert ON public.crm_threads
  FOR INSERT TO authenticated
  WITH CHECK (public.crm_can_write(tenant_id) AND created_by::text = auth.uid()::text);

DROP POLICY IF EXISTS crm_threads_update ON public.crm_threads;
CREATE POLICY crm_threads_update ON public.crm_threads
  FOR UPDATE TO authenticated
  USING (public.crm_can_write(tenant_id) AND (public.crm_is_tenant_owner(tenant_id) OR created_by::text = auth.uid()::text))
  WITH CHECK (public.crm_can_write(tenant_id) AND (public.crm_is_tenant_owner(tenant_id) OR created_by::text = auth.uid()::text));

DROP POLICY IF EXISTS crm_thread_participants_select ON public.crm_thread_participants;
CREATE POLICY crm_thread_participants_select ON public.crm_thread_participants
  FOR SELECT TO authenticated
  USING (public.crm_can_access_thread(tenant_id, thread_id));

DROP POLICY IF EXISTS crm_thread_participants_insert ON public.crm_thread_participants;
CREATE POLICY crm_thread_participants_insert ON public.crm_thread_participants
  FOR INSERT TO authenticated
  WITH CHECK (public.crm_can_write(tenant_id) AND public.crm_can_access_thread(tenant_id, thread_id));

DROP POLICY IF EXISTS crm_messages_select ON public.crm_messages;
CREATE POLICY crm_messages_select ON public.crm_messages
  FOR SELECT TO authenticated
  USING (public.crm_can_access_thread(tenant_id, thread_id));

DROP POLICY IF EXISTS crm_messages_insert ON public.crm_messages;
CREATE POLICY crm_messages_insert ON public.crm_messages
  FOR INSERT TO authenticated
  WITH CHECK (
    public.crm_can_write(tenant_id)
    AND public.crm_can_access_thread(tenant_id, thread_id)
    AND author_id::text = auth.uid()::text
  );

DROP POLICY IF EXISTS crm_message_attachments_access ON public.crm_message_attachments;
CREATE POLICY crm_message_attachments_access ON public.crm_message_attachments
  FOR SELECT TO authenticated
  USING (public.crm_can_access_thread(tenant_id, thread_id));

DROP POLICY IF EXISTS crm_external_file_blobs_access ON public.crm_external_file_blobs;
CREATE POLICY crm_external_file_blobs_access ON public.crm_external_file_blobs
  FOR SELECT TO authenticated
  USING (public.crm_is_active_member(tenant_id));

DROP POLICY IF EXISTS tenant_audit_logs_owner_select ON public.tenant_audit_logs;
CREATE POLICY tenant_audit_logs_owner_select ON public.tenant_audit_logs
  FOR SELECT TO authenticated
  USING (public.crm_is_tenant_owner(tenant_id));

-- Tighten document_notes RLS policies to active tenant members & author-only edit
DROP POLICY IF EXISTS document_notes_tenant_select ON public.document_notes;
CREATE POLICY document_notes_tenant_select
  ON public.document_notes FOR SELECT TO authenticated
  USING (public.crm_is_active_member(tenant_id));

DROP POLICY IF EXISTS document_notes_tenant_insert ON public.document_notes;
CREATE POLICY document_notes_tenant_insert
  ON public.document_notes FOR INSERT TO authenticated
  WITH CHECK (
    public.crm_can_write(tenant_id)
    AND author_id::text = auth.uid()::text
  );

DROP POLICY IF EXISTS document_notes_tenant_update ON public.document_notes;
CREATE POLICY document_notes_tenant_update
  ON public.document_notes FOR UPDATE TO authenticated
  USING (public.crm_can_write(tenant_id) AND author_id::text = auth.uid()::text)
  WITH CHECK (public.crm_can_write(tenant_id) AND author_id::text = auth.uid()::text);

-- Table grants (attachments accessed safely via RPC, never raw direct grants)
REVOKE ALL ON public.crm_message_attachments FROM authenticated;
GRANT SELECT ON public.tenant_audit_logs TO authenticated;
GRANT SELECT, INSERT ON public.crm_channels, public.crm_messages, public.crm_thread_participants TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.crm_threads TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.document_notes TO authenticated;
GRANT ALL ON public.crm_threads, public.crm_thread_participants, public.crm_messages, public.crm_channels,
  public.crm_message_attachments, public.crm_external_file_blobs, public.tenant_audit_logs,
  public.invoice_note_threads, public.invoice_note_messages, public.document_notes TO service_role;

-- Safe attachment listing & storage access helpers
CREATE OR REPLACE FUNCTION public.crm_list_safe_attachments(
  p_tenant_id text,
  p_thread_id uuid
)
RETURNS TABLE (
  id uuid,
  message_id uuid,
  attachment_type text,
  doc_type text,
  doc_ref text,
  invoice_ref text,
  doc_snapshot_json jsonb,
  doc_version text,
  file_name text,
  mime_type text,
  file_size bigint,
  storage_path text,
  sha256 text,
  created_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    a.id,
    a.message_id,
    a.attachment_type,
    a.doc_type,
    a.doc_ref,
    a.invoice_ref,
    CASE
      WHEN a.attachment_type = 'habino_doc' AND NOT public.crm_can_view_source_document(p_tenant_id, a.doc_type)
        THEN jsonb_build_object('restricted', true, 'documentType', a.doc_type)
      ELSE a.doc_snapshot_json
    END AS doc_snapshot_json,
    a.doc_version,
    a.file_name,
    a.mime_type,
    a.file_size,
    a.storage_path,
    a.sha256,
    a.created_at
  FROM public.crm_message_attachments a
  WHERE a.tenant_id = p_tenant_id
    AND a.thread_id = p_thread_id
    AND public.crm_can_access_thread(p_tenant_id, p_thread_id)
  ORDER BY a.created_at ASC;
$$;

CREATE OR REPLACE FUNCTION public.crm_add_attachment(
  p_tenant_id text,
  p_thread_id uuid,
  p_message_id uuid,
  p_attachment_type text,
  p_doc_type text,
  p_doc_ref text,
  p_invoice_ref text,
  p_doc_snapshot_json jsonb,
  p_doc_version text,
  p_file_name text,
  p_mime_type text,
  p_file_size bigint,
  p_storage_path text,
  p_sha256 text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_id uuid;
  v_expected_path text;
BEGIN
  IF NOT public.crm_can_write(p_tenant_id) OR NOT public.crm_can_access_thread(p_tenant_id, p_thread_id) THEN
    RAISE EXCEPTION 'Not authorized to add attachment' USING ERRCODE = '42501';
  END IF;

  IF p_attachment_type = 'external_file' THEN
    v_expected_path := p_tenant_id || '/' || p_sha256;
    IF p_storage_path IS DISTINCT FROM v_expected_path THEN
      RAISE EXCEPTION 'Invalid attachment storage path' USING ERRCODE = '22023';
    END IF;
    INSERT INTO public.crm_external_file_blobs (tenant_id, sha256, storage_path, mime_type, file_size, created_by)
    VALUES (p_tenant_id, p_sha256, v_expected_path, p_mime_type, p_file_size, auth.uid())
    ON CONFLICT (tenant_id, sha256) DO NOTHING;
  END IF;

  INSERT INTO public.crm_message_attachments (
    tenant_id, thread_id, message_id, attachment_type,
    doc_type, doc_ref, invoice_ref, doc_snapshot_json, doc_version,
    file_name, mime_type, file_size, storage_path, sha256, created_by
  )
  VALUES (
    p_tenant_id, p_thread_id, p_message_id, p_attachment_type,
    p_doc_type, p_doc_ref, p_invoice_ref, p_doc_snapshot_json, p_doc_version,
    p_file_name, p_mime_type, p_file_size, p_storage_path, p_sha256, auth.uid()
  )
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.crm_log_document_access_request(
  p_tenant_id text,
  p_thread_id uuid,
  p_attachment_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT public.crm_can_access_thread(p_tenant_id, p_thread_id) THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.tenant_audit_logs (tenant_id, actor_id, event_type, resource_type, resource_id, details)
  VALUES (
    p_tenant_id,
    auth.uid(),
    'document_access_requested',
    'crm_message_attachment',
    p_attachment_id::text,
    jsonb_build_object('thread_id', p_thread_id, 'attachment_id', p_attachment_id)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.crm_log_failed_access(
  p_tenant_id text,
  p_resource_type text,
  p_resource_id text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO public.tenant_audit_logs (tenant_id, actor_id, event_type, resource_type, resource_id, details)
  VALUES (
    p_tenant_id,
    auth.uid(),
    'access_denied',
    p_resource_type,
    p_resource_id,
    jsonb_build_object('resource_type', p_resource_type, 'resource_id', p_resource_id)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.crm_log_audit_export(
  p_tenant_id text,
  p_format text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT public.crm_is_tenant_owner(p_tenant_id) THEN
    RAISE EXCEPTION 'Only tenant owner can export audit logs' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.tenant_audit_logs (tenant_id, actor_id, event_type, resource_type, resource_id, details)
  VALUES (
    p_tenant_id,
    auth.uid(),
    'audit_log_exported',
    'tenant_audit_logs',
    p_tenant_id,
    jsonb_build_object('format', p_format)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.crm_can_access_storage_object(
  p_storage_path text
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_tenant_id text;
BEGIN
  v_tenant_id := split_part(p_storage_path, '/', 1);
  RETURN EXISTS (
    SELECT 1
    FROM public.crm_message_attachments a
    WHERE a.tenant_id = v_tenant_id
      AND a.storage_path = p_storage_path
      AND public.crm_can_access_thread(v_tenant_id, a.thread_id)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.crm_can_upload_storage_object(
  p_storage_path text
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_tenant_id text;
BEGIN
  v_tenant_id := split_part(p_storage_path, '/', 1);
  RETURN v_tenant_id <> ''
    AND public.crm_can_write(v_tenant_id)
    AND p_storage_path ~ ('^' || regexp_replace(v_tenant_id, '([^a-zA-Z0-9_-])', '\\\1', 'g') || '/[a-f0-9]{64}$');
END;
$$;

-- Non-destructive backfill of legacy invoice note threads & messages into CRM
INSERT INTO public.crm_threads (id, tenant_id, thread_type, title, invoice_ref, created_by, status, source_kind, created_at)
SELECT t.id, t.tenant_id, 'direct', t.title, t.invoice_ref, t.created_by, 'open', 'legacy_invoice_note', t.created_at
FROM public.invoice_note_threads t
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.crm_messages (id, tenant_id, thread_id, author_id, body, created_at)
SELECT m.id, m.tenant_id, m.thread_id, m.author_id, m.body, m.created_at
FROM public.invoice_note_messages m
ON CONFLICT (id) DO NOTHING;

REVOKE ALL ON FUNCTION public.crm_list_safe_attachments(text, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.crm_add_attachment(text, uuid, uuid, text, text, text, text, jsonb, text, text, text, bigint, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.crm_log_document_access_request(text, uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.crm_log_failed_access(text, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.crm_log_audit_export(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_list_safe_attachments(text, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.crm_add_attachment(text, uuid, uuid, text, text, text, text, jsonb, text, text, text, bigint, text, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.crm_log_document_access_request(text, uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.crm_log_failed_access(text, text, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.crm_log_audit_export(text, text) TO authenticated, service_role;

COMMIT;
