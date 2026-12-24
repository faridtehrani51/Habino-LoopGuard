-- Habino P0: strict tenant-scoped RLS for public.clients

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE OR REPLACE FUNCTION public.has_tenant_access(p_tenant_id TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    auth.role() = 'authenticated'
    AND p_tenant_id IS NOT NULL
    AND (
      auth.jwt()->'app_metadata'->>'role' = 'super_admin'
      OR p_tenant_id = public.current_tenant_id()
      OR EXISTS (
        SELECT 1
        FROM public.tenant_users tu
        WHERE tu.id::text = auth.uid()::text
          AND tu.tenant_id::text = p_tenant_id
          AND tu.status = 'active'
      )
      OR EXISTS (
        SELECT 1
        FROM public.tenant_users tu
        WHERE tu.tenant_id::text = p_tenant_id
          AND tu.status = 'active'
          AND lower(coalesce(tu.email, '')) = lower(coalesce(auth.jwt()->>'email', ''))
      )
      OR EXISTS (
        SELECT 1
        FROM public.tenants t
        WHERE t.id::text = p_tenant_id
          AND lower(coalesce(t.owner_email, '')) = lower(coalesce(auth.jwt()->>'email', ''))
      )
    );
$$;

REVOKE ALL ON FUNCTION public.has_tenant_access(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.has_tenant_access(TEXT) TO authenticated, service_role;

ALTER TABLE public.clients
    ADD COLUMN IF NOT EXISTS tenant_id TEXT,
    ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1,
    ADD COLUMN IF NOT EXISTS sync_version INTEGER NOT NULL DEFAULT 1;

DROP POLICY IF EXISTS "Public access policy on clients" ON public.clients;
DROP POLICY IF EXISTS "Tenant isolation policy on clients" ON public.clients;
DROP POLICY IF EXISTS "allow_anon_clients" ON public.clients;
DROP POLICY IF EXISTS "tenant_isolation_clients_select" ON public.clients;
DROP POLICY IF EXISTS "tenant_isolation_clients_insert" ON public.clients;
DROP POLICY IF EXISTS "tenant_isolation_clients_update" ON public.clients;
DROP POLICY IF EXISTS "tenant_isolation_clients_delete" ON public.clients;

ALTER TABLE public.clients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clients FORCE ROW LEVEL SECURITY;

CREATE POLICY "tenant_isolation_clients_select"
    ON public.clients FOR SELECT TO authenticated
    USING (public.has_tenant_access(tenant_id::text));

CREATE POLICY "tenant_isolation_clients_insert"
    ON public.clients FOR INSERT TO authenticated
    WITH CHECK (public.has_tenant_access(tenant_id::text));

CREATE POLICY "tenant_isolation_clients_update"
    ON public.clients FOR UPDATE TO authenticated
    USING (public.has_tenant_access(tenant_id::text))
    WITH CHECK (public.has_tenant_access(tenant_id::text));

CREATE POLICY "tenant_isolation_clients_delete"
    ON public.clients FOR DELETE TO authenticated
    USING (public.has_tenant_access(tenant_id::text));
