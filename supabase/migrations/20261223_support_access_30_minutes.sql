BEGIN;

CREATE OR REPLACE FUNCTION public.rpc_sync_support_access_consent(
    p_tenant_id TEXT,
    p_allow_support_read_only_access BOOLEAN,
    p_support_access_granted_until TIMESTAMPTZ,
    p_support_access_updated_at TIMESTAMPTZ
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_tenant_metadata JSONB;
    v_tenant_name TEXT;
    v_settings_metadata JSONB;
    v_tenant_timestamp TIMESTAMPTZ;
    v_settings_timestamp TIMESTAMPTZ;
    v_current_timestamp TIMESTAMPTZ;
    v_current_allow BOOLEAN;
    v_current_until TIMESTAMPTZ;
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role' THEN
        RAISE EXCEPTION 'service role required';
    END IF;
    IF p_tenant_id IS NULL OR length(p_tenant_id) > 100 OR p_support_access_updated_at IS NULL THEN
        RAISE EXCEPTION 'invalid consent update';
    END IF;
    IF p_allow_support_read_only_access THEN
        IF p_support_access_granted_until IS NULL THEN
            RAISE EXCEPTION 'active consent requires an expiry';
        END IF;
        IF p_support_access_granted_until <= p_support_access_updated_at
           OR p_support_access_granted_until > p_support_access_updated_at + INTERVAL '30 minutes'
           OR p_support_access_granted_until > clock_timestamp() + INTERVAL '30 minutes'
        THEN
            RAISE EXCEPTION 'support access must expire within 30 minutes';
        END IF;
    ELSE
        IF p_support_access_granted_until IS NOT NULL THEN
            RAISE EXCEPTION 'revoked consent cannot have an expiry';
        END IF;
    END IF;

    SELECT COALESCE(metadata, '{}'::jsonb), name
    INTO v_tenant_metadata, v_tenant_name
    FROM public.tenants
    WHERE id::text = p_tenant_id
    FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'tenant not found';
    END IF;

    SELECT COALESCE(metadata, '{}'::jsonb)
    INTO v_settings_metadata
    FROM public.company_settings
    WHERE tenant_id = p_tenant_id;

    BEGIN
        v_tenant_timestamp := NULLIF(v_tenant_metadata ->> 'supportAccessUpdatedAt', '')::TIMESTAMPTZ;
    EXCEPTION WHEN OTHERS THEN
        v_tenant_timestamp := NULL;
    END;
    BEGIN
        v_settings_timestamp := NULLIF(v_settings_metadata ->> 'supportAccessUpdatedAt', '')::TIMESTAMPTZ;
    EXCEPTION WHEN OTHERS THEN
        v_settings_timestamp := NULL;
    END;

    v_current_timestamp := GREATEST(v_tenant_timestamp, v_settings_timestamp);
    IF v_current_timestamp IS NOT NULL AND p_support_access_updated_at < v_current_timestamp THEN
        RAISE EXCEPTION 'stale consent update';
    END IF;
    IF v_current_timestamp = p_support_access_updated_at THEN
        BEGIN
            v_current_allow := COALESCE(v_tenant_metadata ->> 'allowSupportReadOnlyAccess', 'false')::BOOLEAN;
        EXCEPTION WHEN OTHERS THEN
            v_current_allow := false;
        END;
        BEGIN
            v_current_until := NULLIF(v_tenant_metadata ->> 'supportAccessGrantedUntil', '')::TIMESTAMPTZ;
        EXCEPTION WHEN OTHERS THEN
            v_current_until := NULL;
        END;
        IF v_current_allow IS DISTINCT FROM p_allow_support_read_only_access
           OR v_current_until IS DISTINCT FROM p_support_access_granted_until THEN
            RAISE EXCEPTION 'conflicting consent update';
        END IF;
        RETURN TRUE;
    END IF;

    UPDATE public.tenants
    SET metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object(
        'allowSupportReadOnlyAccess', p_allow_support_read_only_access,
        'supportAccessGrantedUntil', p_support_access_granted_until,
        'supportAccessUpdatedAt', p_support_access_updated_at
    ),
    updated_at = p_support_access_updated_at
    WHERE id::text = p_tenant_id;

    INSERT INTO public.company_settings AS current_settings (tenant_id, name, metadata, updated_at)
    VALUES (
        p_tenant_id,
        COALESCE(NULLIF(v_tenant_name, ''), 'شرکت هابینو'),
        jsonb_build_object(
            'allowSupportReadOnlyAccess', p_allow_support_read_only_access,
            'supportAccessGrantedUntil', p_support_access_granted_until,
            'supportAccessUpdatedAt', p_support_access_updated_at
        ),
        p_support_access_updated_at
    )
    ON CONFLICT (tenant_id) DO UPDATE
    SET metadata = COALESCE(current_settings.metadata, '{}'::jsonb) || jsonb_build_object(
        'allowSupportReadOnlyAccess', p_allow_support_read_only_access,
        'supportAccessGrantedUntil', p_support_access_granted_until,
        'supportAccessUpdatedAt', p_support_access_updated_at
    ),
    updated_at = p_support_access_updated_at;

    RETURN TRUE;
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_sync_support_access_consent(TEXT, BOOLEAN, TIMESTAMPTZ, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_sync_support_access_consent(TEXT, BOOLEAN, TIMESTAMPTZ, TIMESTAMPTZ) TO service_role;

COMMIT;
