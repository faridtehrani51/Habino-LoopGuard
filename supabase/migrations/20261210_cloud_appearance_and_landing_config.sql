BEGIN;

ALTER TABLE public.company_settings
    ADD COLUMN IF NOT EXISTS legal_name TEXT,
    ADD COLUMN IF NOT EXISTS economic_code TEXT,
    ADD COLUMN IF NOT EXISTS national_id TEXT,
    ADD COLUMN IF NOT EXISTS registration_number TEXT,
    ADD COLUMN IF NOT EXISTS postal_code TEXT,
    ADD COLUMN IF NOT EXISTS website TEXT,
    ADD COLUMN IF NOT EXISTS tax_rate NUMERIC,
    ADD COLUMN IF NOT EXISTS default_tax_rate NUMERIC,
    ADD COLUMN IF NOT EXISTS invoice_note TEXT,
    ADD COLUMN IF NOT EXISTS invoice_terms TEXT,
    ADD COLUMN IF NOT EXISTS default_template TEXT,
    ADD COLUMN IF NOT EXISTS template TEXT,
    ADD COLUMN IF NOT EXISTS logo_url TEXT,
    ADD COLUMN IF NOT EXISTS stamp_url TEXT,
    ADD COLUMN IF NOT EXISTS signature_url TEXT,
    ADD COLUMN IF NOT EXISTS default_invoice_design JSONB,
    ADD COLUMN IF NOT EXISTS design_config JSONB,
    ADD COLUMN IF NOT EXISTS theme_preset TEXT,
    ADD COLUMN IF NOT EXISTS theme_mode TEXT,
    ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'::JSONB,
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

ALTER TABLE public.tenant_users
    ADD COLUMN IF NOT EXISTS theme_preset TEXT,
    ADD COLUMN IF NOT EXISTS theme_mode TEXT;

ALTER TABLE public.company_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.company_settings FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "company_settings_permissive_access" ON public.company_settings;
DROP POLICY IF EXISTS "tenant_isolation_company_settings_select" ON public.company_settings;
DROP POLICY IF EXISTS "tenant_isolation_company_settings_insert" ON public.company_settings;
DROP POLICY IF EXISTS "tenant_isolation_company_settings_update" ON public.company_settings;
DROP POLICY IF EXISTS "tenant_isolation_company_settings_delete" ON public.company_settings;

CREATE POLICY "tenant_isolation_company_settings_select"
    ON public.company_settings FOR SELECT TO authenticated
    USING (
        auth.role() = 'authenticated'
        AND tenant_id::TEXT = public.current_tenant_id()
        AND COALESCE(auth.jwt() -> 'app_metadata' ->> 'role', '') NOT IN ('super_admin', 'hubino_support')
    );

CREATE POLICY "tenant_isolation_company_settings_insert"
    ON public.company_settings FOR INSERT TO authenticated
    WITH CHECK (
        auth.role() = 'authenticated'
        AND tenant_id::TEXT = public.current_tenant_id()
        AND COALESCE(auth.jwt() -> 'app_metadata' ->> 'role', '') NOT IN ('super_admin', 'hubino_support')
    );

CREATE POLICY "tenant_isolation_company_settings_update"
    ON public.company_settings FOR UPDATE TO authenticated
    USING (
        auth.role() = 'authenticated'
        AND tenant_id::TEXT = public.current_tenant_id()
        AND COALESCE(auth.jwt() -> 'app_metadata' ->> 'role', '') NOT IN ('super_admin', 'hubino_support')
    )
    WITH CHECK (
        auth.role() = 'authenticated'
        AND tenant_id::TEXT = public.current_tenant_id()
        AND COALESCE(auth.jwt() -> 'app_metadata' ->> 'role', '') NOT IN ('super_admin', 'hubino_support')
    );

CREATE POLICY "tenant_isolation_company_settings_delete"
    ON public.company_settings FOR DELETE TO authenticated
    USING (
        auth.role() = 'authenticated'
        AND tenant_id::TEXT = public.current_tenant_id()
        AND COALESCE(auth.jwt() -> 'app_metadata' ->> 'role', '') NOT IN ('super_admin', 'hubino_support')
    );

CREATE TABLE IF NOT EXISTS public.platform_landing_config (
    id TEXT PRIMARY KEY,
    config JSONB NOT NULL DEFAULT '{}'::JSONB,
    updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.platform_landing_config
    ADD COLUMN IF NOT EXISTS config JSONB NOT NULL DEFAULT '{}'::JSONB,
    ADD COLUMN IF NOT EXISTS updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

ALTER TABLE public.platform_landing_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_landing_config FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS platform_landing_config_public_read ON public.platform_landing_config;
DROP POLICY IF EXISTS platform_landing_config_founder_insert ON public.platform_landing_config;
DROP POLICY IF EXISTS platform_landing_config_founder_update ON public.platform_landing_config;
DROP POLICY IF EXISTS platform_landing_config_founder_delete ON public.platform_landing_config;

CREATE POLICY platform_landing_config_public_read
    ON public.platform_landing_config FOR SELECT TO anon, authenticated
    USING (TRUE);

CREATE POLICY platform_landing_config_founder_insert
    ON public.platform_landing_config FOR INSERT TO authenticated
    WITH CHECK (
        auth.role() = 'authenticated'
        AND auth.jwt() -> 'app_metadata' ->> 'role' = 'super_admin'
        AND public.current_platform_admin_tier() = 'founder'
    );

CREATE POLICY platform_landing_config_founder_update
    ON public.platform_landing_config FOR UPDATE TO authenticated
    USING (
        auth.role() = 'authenticated'
        AND auth.jwt() -> 'app_metadata' ->> 'role' = 'super_admin'
        AND public.current_platform_admin_tier() = 'founder'
    )
    WITH CHECK (
        auth.role() = 'authenticated'
        AND auth.jwt() -> 'app_metadata' ->> 'role' = 'super_admin'
        AND public.current_platform_admin_tier() = 'founder'
    );

CREATE POLICY platform_landing_config_founder_delete
    ON public.platform_landing_config FOR DELETE TO authenticated
    USING (
        auth.role() = 'authenticated'
        AND auth.jwt() -> 'app_metadata' ->> 'role' = 'super_admin'
        AND public.current_platform_admin_tier() = 'founder'
    );

REVOKE ALL ON TABLE public.platform_landing_config FROM PUBLIC, anon;
GRANT SELECT ON TABLE public.platform_landing_config TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON TABLE public.platform_landing_config TO authenticated;
GRANT ALL ON TABLE public.platform_landing_config TO service_role;

COMMIT;
