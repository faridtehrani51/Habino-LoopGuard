-- Prompt 22-D: tenant-scoped commercial cloud persistence

CREATE TABLE IF NOT EXISTS public.payroll_employees (
  id text NOT NULL,
  tenant_id text NOT NULL,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id)
);

CREATE TABLE IF NOT EXISTS public.payroll_periods (
  id text NOT NULL,
  tenant_id text NOT NULL,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id)
);

CREATE TABLE IF NOT EXISTS public.payroll_slips (
  id text NOT NULL,
  tenant_id text NOT NULL,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id)
);

CREATE TABLE IF NOT EXISTS public.payroll_sso_configs (
  tenant_id text PRIMARY KEY,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.tenant_custom_moeins (
  code text NOT NULL,
  tenant_id text NOT NULL,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, code)
);

CREATE INDEX IF NOT EXISTS idx_payroll_employees_tenant ON public.payroll_employees (tenant_id, id);
CREATE INDEX IF NOT EXISTS idx_payroll_periods_tenant ON public.payroll_periods (tenant_id, id);
CREATE INDEX IF NOT EXISTS idx_payroll_slips_tenant ON public.payroll_slips (tenant_id, id);
CREATE INDEX IF NOT EXISTS idx_payroll_sso_configs_tenant ON public.payroll_sso_configs (tenant_id);
CREATE INDEX IF NOT EXISTS idx_tenant_custom_moeins_tenant ON public.tenant_custom_moeins (tenant_id, code);

ALTER TABLE public.payroll_employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payroll_periods ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payroll_slips ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payroll_sso_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tenant_custom_moeins ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'payroll_employees',
    'payroll_periods',
    'payroll_slips',
    'payroll_sso_configs',
    'tenant_custom_moeins'
  ]
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', table_name);

    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', table_name || '_tenant_select', table_name);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (tenant_id = public.current_tenant_id())',
      table_name || '_tenant_select',
      table_name
    );

    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', table_name || '_tenant_insert', table_name);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK (tenant_id = public.current_tenant_id() AND COALESCE(auth.jwt() -> ''app_metadata'' ->> ''role'', '''') NOT IN (''super_admin'', ''hubino_support''))',
      table_name || '_tenant_insert',
      table_name
    );

    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', table_name || '_tenant_update', table_name);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING (tenant_id = public.current_tenant_id()) WITH CHECK (tenant_id = public.current_tenant_id() AND COALESCE(auth.jwt() -> ''app_metadata'' ->> ''role'', '''') NOT IN (''super_admin'', ''hubino_support''))',
      table_name || '_tenant_update',
      table_name
    );

    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', table_name || '_tenant_delete', table_name);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR DELETE TO authenticated USING (tenant_id = public.current_tenant_id() AND COALESCE(auth.jwt() -> ''app_metadata'' ->> ''role'', '''') NOT IN (''super_admin'', ''hubino_support''))',
      table_name || '_tenant_delete',
      table_name
    );
  END LOOP;
END;
$$;
