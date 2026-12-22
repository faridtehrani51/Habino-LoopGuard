BEGIN;

-- =============================================================================
-- Migration 20261231: Enable CRM Access for All Active Tenant Members (Auditor stays read-only)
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
    WHERE tu.tenant_id::text = p_tenant_id
      AND tu.id::text = p_user_id::text
      AND tu.status = 'active'
  );
$$;

CREATE OR REPLACE FUNCTION public.crm_can_write(p_tenant_id text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT public.crm_is_active_member(p_tenant_id)
    AND EXISTS (
      SELECT 1
      FROM public.tenant_users tu
      WHERE tu.tenant_id::text = p_tenant_id
        AND tu.id::text = auth.uid()::text
        AND tu.status = 'active'
        AND tu.role <> 'tenant_auditor'
    );
$$;

COMMIT;
