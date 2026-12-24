BEGIN;

-- =============================================================================
-- Migration 20261227: CRM Referral User Access & Permission-Aware Participant Guards
-- =============================================================================

CREATE OR REPLACE FUNCTION public.crm_user_has_crm_access(
  p_tenant_id text,
  p_user_id uuid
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
    WHERE tu.id::text = p_user_id::text
      AND tu.tenant_id::text = p_tenant_id
      AND tu.status = 'active'
      AND (
        tu.role = 'tenant_owner'
        OR COALESCE(tu.permissions, '[]'::jsonb) ? 'crm:access'
      )
  );
$$;

CREATE OR REPLACE FUNCTION public.crm_user_can_view_source_document(
  p_tenant_id text,
  p_doc_type text,
  p_user_id uuid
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
    WHERE tu.id::text = p_user_id::text
      AND tu.tenant_id::text = p_tenant_id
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

CREATE OR REPLACE FUNCTION public.crm_can_add_participant(
  p_tenant_id text,
  p_thread_id uuid,
  p_user_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT public.crm_can_write(p_tenant_id)
    AND public.crm_can_access_thread(p_tenant_id, p_thread_id)
    AND public.crm_user_has_crm_access(p_tenant_id, p_user_id);
$$;

CREATE OR REPLACE FUNCTION public.crm_list_referral_users(
  p_tenant_id text,
  p_doc_type text DEFAULT NULL
)
RETURNS TABLE (
  user_id uuid,
  full_name text,
  email text,
  role text,
  status text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    tu.id::uuid AS user_id,
    COALESCE(NULLIF(btrim(tu.full_name), ''), tu.email)::text,
    tu.email::text,
    tu.role::text,
    tu.status::text
  FROM public.tenant_users tu
  WHERE tu.tenant_id::text = p_tenant_id
    AND public.crm_is_active_member(p_tenant_id)
    AND tu.status = 'active'
    AND public.crm_user_has_crm_access(p_tenant_id, tu.id::uuid)
    AND public.crm_user_can_view_source_document(p_tenant_id, p_doc_type, tu.id::uuid)
  ORDER BY tu.full_name ASC, tu.email ASC;
$$;

DROP POLICY IF EXISTS crm_thread_participants_insert ON public.crm_thread_participants;
CREATE POLICY crm_thread_participants_insert ON public.crm_thread_participants
  FOR INSERT TO authenticated
  WITH CHECK (public.crm_can_add_participant(tenant_id, thread_id, user_id));

REVOKE ALL ON FUNCTION public.crm_list_referral_users(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_list_referral_users(text, text) TO authenticated, service_role;

COMMIT;
