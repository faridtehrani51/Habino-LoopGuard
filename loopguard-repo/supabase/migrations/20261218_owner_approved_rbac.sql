BEGIN;

ALTER TABLE public.tenant_users
    ADD COLUMN IF NOT EXISTS permissions_customized BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.tenant_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tenant_users FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Tenant users isolation" ON public.tenant_users;
DROP POLICY IF EXISTS "Tenant users management" ON public.tenant_users;
DROP POLICY IF EXISTS "Tenant users select policy" ON public.tenant_users;
DROP POLICY IF EXISTS "Tenant users insert policy" ON public.tenant_users;
DROP POLICY IF EXISTS "Tenant users update policy" ON public.tenant_users;
DROP POLICY IF EXISTS "Tenant users delete policy" ON public.tenant_users;
DROP POLICY IF EXISTS "tenant_users_owner_manage" ON public.tenant_users;

REVOKE ALL ON TABLE public.tenant_users FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.tenant_users TO service_role;

CREATE OR REPLACE FUNCTION public.rpc_create_tenant_member(
    p_tenant_id TEXT,
    p_auth_user_id UUID,
    p_email TEXT,
    p_phone TEXT,
    p_full_name TEXT,
    p_role TEXT,
    p_permissions JSONB,
    p_notes TEXT,
    p_permissions_customized BOOLEAN
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_tenant public.tenants%ROWTYPE;
    v_member JSONB;
    v_member_count INTEGER;
    v_max_users INTEGER;
    v_plan TEXT;
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role' THEN
        RAISE EXCEPTION 'Tenant member invitations require a trusted server request.';
    END IF;

    IF p_tenant_id IS NULL
       OR p_auth_user_id IS NULL
       OR p_email IS NULL
       OR p_email !~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
       OR p_full_name IS NULL
       OR btrim(p_full_name) = ''
       OR p_role IS NULL
       OR p_role NOT IN ('tenant_owner', 'tenant_accountant', 'tenant_cashier', 'tenant_inventory', 'tenant_auditor')
       OR jsonb_typeof(p_permissions) IS DISTINCT FROM 'array'
       OR p_permissions_customized IS NULL
       OR EXISTS (
           SELECT 1
           FROM jsonb_array_elements_text(p_permissions) AS permission(value)
           WHERE permission.value NOT IN (
               'tenant:manage_users',
               'tenant:manage_settings',
               'tenant:manage_license',
               'accounting:access_ledger',
               'accounting:manage_invoices',
               'accounting:manage_checks',
               'accounting:manage_installments',
               'accounting:manage_payroll',
               'accounting:view_reports',
               'accounting:view_profit',
               'accounting:delete_records',
               'inventory:manage_stock',
               'tax:submit_mowadian',
               'ai:use_synapse_cfo'
           )
       ) THEN
        RAISE EXCEPTION 'Tenant member details or permissions are invalid.';
    END IF;

    SELECT *
    INTO v_tenant
    FROM public.tenants
    WHERE id::TEXT = p_tenant_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'TENANT_NOT_FOUND';
    END IF;
    IF v_tenant.status IS DISTINCT FROM 'active' THEN
        RAISE EXCEPTION 'TENANT_NOT_ACTIVE';
    END IF;

    v_plan := COALESCE(v_tenant.metadata #>> '{subscription,plan}', 'starter');
    v_max_users := CASE v_plan
        WHEN 'professional' THEN 5
        WHEN 'enterprise' THEN 999
        ELSE 1
    END;

    SELECT COUNT(*)
    INTO v_member_count
    FROM public.tenant_users
    WHERE tenant_id = v_tenant.id;

    IF v_member_count >= v_max_users THEN
        RAISE EXCEPTION 'TENANT_SEAT_LIMIT';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM public.tenant_users
        WHERE tenant_id = v_tenant.id
          AND lower(email) = lower(btrim(p_email))
    ) THEN
        RAISE EXCEPTION 'TENANT_MEMBER_EMAIL_EXISTS';
    END IF;

    INSERT INTO public.tenant_users (
        id,
        tenant_id,
        email,
        phone,
        full_name,
        role,
        permissions,
        permissions_customized,
        status,
        notes,
        created_at,
        updated_at
    )
    VALUES (
        p_auth_user_id::TEXT,
        v_tenant.id,
        lower(btrim(p_email)),
        COALESCE(btrim(p_phone), ''),
        btrim(p_full_name),
        p_role,
        p_permissions,
        p_permissions_customized,
        'active',
        NULLIF(btrim(COALESCE(p_notes, '')), ''),
        NOW(),
        NOW()
    )
    RETURNING jsonb_build_object(
        'id', id,
        'tenant_id', tenant_id,
        'email', email,
        'phone', phone,
        'full_name', full_name,
        'role', role,
        'permissions', permissions,
        'permissions_customized', permissions_customized,
        'status', status,
        'notes', notes,
        'created_at', created_at
    )
    INTO v_member;

    RETURN v_member;
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_create_tenant_member(
    TEXT, UUID, TEXT, TEXT, TEXT, TEXT, JSONB, TEXT, BOOLEAN
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_create_tenant_member(
    TEXT, UUID, TEXT, TEXT, TEXT, TEXT, JSONB, TEXT, BOOLEAN
) TO service_role;

DO $$
BEGIN
    IF has_function_privilege(
        'anon',
        'public.rpc_create_tenant_member(text,uuid,text,text,text,text,jsonb,text,boolean)',
        'EXECUTE'
    ) OR has_function_privilege(
        'authenticated',
        'public.rpc_create_tenant_member(text,uuid,text,text,text,text,jsonb,text,boolean)',
        'EXECUTE'
    ) THEN
        RAISE EXCEPTION 'Client roles can still execute the tenant member invitation RPC.';
    END IF;
    IF has_table_privilege('authenticated', 'public.tenant_users', 'UPDATE')
       OR has_table_privilege('anon', 'public.tenant_users', 'UPDATE') THEN
        RAISE EXCEPTION 'Untrusted client roles can still update tenant member permissions.';
    END IF;
    IF NOT has_function_privilege(
        'service_role',
        'public.rpc_create_tenant_member(text,uuid,text,text,text,text,jsonb,text,boolean)',
        'EXECUTE'
    ) THEN
        RAISE EXCEPTION 'The trusted service role cannot execute the tenant member invitation RPC.';
    END IF;
END;
$$;

NOTIFY pgrst, 'reload schema';

COMMIT;
