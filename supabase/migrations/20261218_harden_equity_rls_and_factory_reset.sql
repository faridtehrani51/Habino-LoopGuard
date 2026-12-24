BEGIN;

-- 1. Upgrade Equity & Fixed Asset RLS policies to use public.has_tenant_access(tenant_id::text)
--    so multi-tenant members/device sessions with tenant memberships never trip 42501 RLS rejections.
REVOKE ALL ON public.equity_company_profiles FROM PUBLIC, anon;
REVOKE ALL ON public.equity_ownership_positions FROM PUBLIC, anon;
REVOKE ALL ON public.equity_events FROM PUBLIC, anon;
REVOKE ALL ON public.fixed_assets FROM PUBLIC, anon;

DROP POLICY IF EXISTS equity_company_profiles_select ON public.equity_company_profiles;
DROP POLICY IF EXISTS equity_company_profiles_insert ON public.equity_company_profiles;
DROP POLICY IF EXISTS equity_company_profiles_update ON public.equity_company_profiles;
CREATE POLICY equity_company_profiles_select
    ON public.equity_company_profiles FOR SELECT TO authenticated
    USING (public.has_tenant_access(tenant_id::text));
CREATE POLICY equity_company_profiles_insert
    ON public.equity_company_profiles FOR INSERT TO authenticated
    WITH CHECK (public.has_tenant_access(tenant_id::text));
CREATE POLICY equity_company_profiles_update
    ON public.equity_company_profiles FOR UPDATE TO authenticated
    USING (public.has_tenant_access(tenant_id::text))
    WITH CHECK (public.has_tenant_access(tenant_id::text));

DROP POLICY IF EXISTS equity_ownership_positions_select ON public.equity_ownership_positions;
DROP POLICY IF EXISTS equity_ownership_positions_insert ON public.equity_ownership_positions;
DROP POLICY IF EXISTS equity_ownership_positions_update ON public.equity_ownership_positions;
CREATE POLICY equity_ownership_positions_select
    ON public.equity_ownership_positions FOR SELECT TO authenticated
    USING (public.has_tenant_access(tenant_id::text));
CREATE POLICY equity_ownership_positions_insert
    ON public.equity_ownership_positions FOR INSERT TO authenticated
    WITH CHECK (public.has_tenant_access(tenant_id::text));
CREATE POLICY equity_ownership_positions_update
    ON public.equity_ownership_positions FOR UPDATE TO authenticated
    USING (public.has_tenant_access(tenant_id::text))
    WITH CHECK (public.has_tenant_access(tenant_id::text));

DROP POLICY IF EXISTS equity_events_select ON public.equity_events;
DROP POLICY IF EXISTS equity_events_insert ON public.equity_events;
DROP POLICY IF EXISTS equity_events_update ON public.equity_events;
CREATE POLICY equity_events_select
    ON public.equity_events FOR SELECT TO authenticated
    USING (public.has_tenant_access(tenant_id::text));
CREATE POLICY equity_events_insert
    ON public.equity_events FOR INSERT TO authenticated
    WITH CHECK (public.has_tenant_access(tenant_id::text));
CREATE POLICY equity_events_update
    ON public.equity_events FOR UPDATE TO authenticated
    USING (
        (public.has_tenant_access(tenant_id::text) AND status NOT IN ('posted', 'voided'))
        OR auth.jwt() -> 'app_metadata' ->> 'role' = 'super_admin'
    )
    WITH CHECK (public.has_tenant_access(tenant_id::text));

DROP POLICY IF EXISTS fixed_assets_select ON public.fixed_assets;
DROP POLICY IF EXISTS fixed_assets_insert ON public.fixed_assets;
DROP POLICY IF EXISTS fixed_assets_update ON public.fixed_assets;
CREATE POLICY fixed_assets_select
    ON public.fixed_assets FOR SELECT TO authenticated
    USING (public.has_tenant_access(tenant_id::text));
CREATE POLICY fixed_assets_insert
    ON public.fixed_assets FOR INSERT TO authenticated
    WITH CHECK (public.has_tenant_access(tenant_id::text));
CREATE POLICY fixed_assets_update
    ON public.fixed_assets FOR UPDATE TO authenticated
    USING (public.has_tenant_access(tenant_id::text))
    WITH CHECK (public.has_tenant_access(tenant_id::text));

-- 2. Extend rpc_factory_reset_tenant to cleanly purge Prompt 4 tables
--    (document_notes, warehouse_inventory_operations, loan_contracts, warehouses, groups, equity/fixed_assets)
CREATE OR REPLACE FUNCTION public.rpc_factory_reset_tenant(
    p_tenant_id TEXT,
    p_preserve_inventory BOOLEAN DEFAULT TRUE,
    p_preserve_clients BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_result JSONB;
    v_table TEXT;
    v_column RECORD;
    v_deleted_count BIGINT;
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role' THEN
        RAISE EXCEPTION 'Factory reset requires a trusted server request.';
    END IF;

    v_result := public.rpc_factory_reset_tenant_core(
        p_tenant_id,
        p_preserve_inventory,
        p_preserve_clients
    );

    FOREACH v_table IN ARRAY ARRAY[
        'document_notes',
        'warehouse_inventory_operations',
        'loan_contracts'
    ]
    LOOP
        IF to_regclass(format('public.%I', v_table)) IS NOT NULL
           AND EXISTS (
                SELECT 1
                FROM information_schema.columns
                WHERE table_schema = 'public'
                  AND table_name = v_table
                  AND column_name = 'tenant_id'
           ) THEN
            EXECUTE format(
                'DELETE FROM public.%I WHERE tenant_id::text = $1',
                v_table
            ) USING p_tenant_id;
            GET DIAGNOSTICS v_deleted_count = ROW_COUNT;
            v_result := jsonb_set(
                v_result,
                ARRAY['deleted_counts', v_table],
                to_jsonb(v_deleted_count),
                TRUE
            );
        END IF;
    END LOOP;

    IF NOT p_preserve_inventory AND NOT p_preserve_clients THEN
        IF to_regclass('public.company_settings') IS NOT NULL THEN
            FOR v_column IN
                SELECT column_name, is_nullable, column_default
                FROM information_schema.columns
                WHERE table_schema = 'public'
                  AND table_name = 'company_settings'
                  AND column_name NOT IN ('id', 'tenant_id', 'created_at', 'updated_at')
                ORDER BY ordinal_position
            LOOP
                IF v_column.column_default IS NOT NULL THEN
                    EXECUTE format(
                        'UPDATE public.company_settings SET %I = DEFAULT WHERE tenant_id::text = $1',
                        v_column.column_name
                    ) USING p_tenant_id;
                ELSIF v_column.is_nullable = 'YES' THEN
                    EXECUTE format(
                        'UPDATE public.company_settings SET %I = NULL WHERE tenant_id::text = $1',
                        v_column.column_name
                    ) USING p_tenant_id;
                END IF;
            END LOOP;

            UPDATE public.company_settings
            SET updated_at = NOW()
            WHERE tenant_id::text = p_tenant_id;
            GET DIAGNOSTICS v_deleted_count = ROW_COUNT;
            v_result := jsonb_set(
                v_result,
                '{deleted_counts,company_settings_reset}',
                to_jsonb(v_deleted_count),
                TRUE
            );
        END IF;

        FOREACH v_table IN ARRAY ARRAY[
            'warehouses',
            'warehouse_groups',
            'inventory_groups',
            'equity_events',
            'equity_ownership_positions',
            'equity_company_profiles',
            'fixed_assets',
            'platform_support_notes',
            'human_uat_results',
            'document_diagnostic_events',
            'agent_idea_proposals',
            'agent_roadmap_items',
            'agent_system_needs',
            'agent_convergence_gaps',
            'agent_event_logs',
            'agent_roadmap_ingestion_reports',
            'system_audit_events'
        ]
        LOOP
            IF to_regclass(format('public.%I', v_table)) IS NOT NULL
               AND EXISTS (
                    SELECT 1
                    FROM information_schema.columns
                    WHERE table_schema = 'public'
                      AND table_name = v_table
                      AND column_name = 'tenant_id'
               ) THEN
                EXECUTE format(
                    'DELETE FROM public.%I WHERE tenant_id::text = $1',
                    v_table
                ) USING p_tenant_id;
                GET DIAGNOSTICS v_deleted_count = ROW_COUNT;
                v_result := jsonb_set(
                    v_result,
                    ARRAY['deleted_counts', v_table],
                    to_jsonb(v_deleted_count),
                    TRUE
                );
            END IF;
        END LOOP;

        v_result := jsonb_set(v_result, '{full_reset_cleanup}', 'true'::jsonb, TRUE);
    END IF;

    RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_factory_reset_tenant(TEXT, BOOLEAN, BOOLEAN)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_factory_reset_tenant(TEXT, BOOLEAN, BOOLEAN)
    TO service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
