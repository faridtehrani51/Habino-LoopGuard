CREATE TABLE IF NOT EXISTS public.loan_contracts (
  id uuid PRIMARY KEY,
  tenant_id text NOT NULL,
  direction text NOT NULL CHECK (direction IN ('received', 'granted')),
  client_id uuid NOT NULL,
  client_name text NOT NULL DEFAULT '',
  bank_account_id uuid NOT NULL,
  principal_amount numeric(18, 2) NOT NULL CHECK (principal_amount > 0),
  annual_contract_rate_percent numeric(12, 8) NOT NULL CHECK (annual_contract_rate_percent >= 0),
  direct_transaction_costs numeric(18, 2) NOT NULL DEFAULT 0 CHECK (direct_transaction_costs >= 0),
  initial_carrying_amount numeric(18, 2) NOT NULL CHECK (initial_carrying_amount > 0),
  effective_monthly_rate numeric(18, 12) NOT NULL CHECK (effective_monthly_rate >= 0),
  contract_date date NOT NULL,
  first_due_date date NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'settled', 'cancelled')),
  approval_reference text NOT NULL,
  approved_by text NOT NULL,
  issuance_transaction_id uuid NOT NULL,
  installments jsonb NOT NULL CHECK (jsonb_typeof(installments) = 'array'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT loan_contracts_tenant_contract_id_unique UNIQUE (tenant_id, id)
);

CREATE INDEX IF NOT EXISTS loan_contracts_tenant_status_idx
  ON public.loan_contracts (tenant_id, status);

ALTER TABLE public.loan_contracts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.loan_contracts FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS loan_contracts_tenant_select ON public.loan_contracts;
CREATE POLICY loan_contracts_tenant_select
  ON public.loan_contracts FOR SELECT TO authenticated
  USING (public.has_tenant_access(tenant_id));

DROP POLICY IF EXISTS loan_contracts_tenant_insert ON public.loan_contracts;
CREATE POLICY loan_contracts_tenant_insert
  ON public.loan_contracts FOR INSERT TO authenticated
  WITH CHECK (public.has_tenant_access(tenant_id));

DROP POLICY IF EXISTS loan_contracts_tenant_update ON public.loan_contracts;
CREATE POLICY loan_contracts_tenant_update
  ON public.loan_contracts FOR UPDATE TO authenticated
  USING (public.has_tenant_access(tenant_id))
  WITH CHECK (public.has_tenant_access(tenant_id));

DROP POLICY IF EXISTS loan_contracts_tenant_delete ON public.loan_contracts;
CREATE POLICY loan_contracts_tenant_delete
  ON public.loan_contracts FOR DELETE TO authenticated
  USING (public.has_tenant_access(tenant_id));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.loan_contracts TO authenticated;
GRANT ALL ON public.loan_contracts TO service_role;
