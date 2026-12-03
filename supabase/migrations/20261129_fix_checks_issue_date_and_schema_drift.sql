-- Ensure public.checks (and accounting_entries columns used by rpc_register_check_atomic)
-- have all required columns on pre-existing databases so atomic check registration
-- never rolls back with SQLSTATE 42703 (e.g. missing issue_date column).

DO $$
BEGIN
    IF to_regclass('public.checks') IS NULL THEN
        RAISE EXCEPTION 'Required table public.checks is missing; apply the core schema migration first.';
    END IF;
    IF to_regclass('public.accounting_entries') IS NULL THEN
        RAISE EXCEPTION 'Required table public.accounting_entries is missing; apply the accounting schema migration first.';
    END IF;
END;
$$;

ALTER TABLE IF EXISTS public.checks
    ADD COLUMN IF NOT EXISTS check_number VARCHAR(100),
    ADD COLUMN IF NOT EXISTS sayad_number VARCHAR(100),
    ADD COLUMN IF NOT EXISTS bank_name VARCHAR(100) DEFAULT 'بانک',
    ADD COLUMN IF NOT EXISTS branch_name VARCHAR(100),
    ADD COLUMN IF NOT EXISTS amount NUMERIC(18, 2) NOT NULL DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS due_date VARCHAR(50) NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS issue_date VARCHAR(50),
    ADD COLUMN IF NOT EXISTS type VARCHAR(50) NOT NULL DEFAULT 'receivable',
    ADD COLUMN IF NOT EXISTS status VARCHAR(50) NOT NULL DEFAULT 'pending',
    ADD COLUMN IF NOT EXISTS client_id UUID,
    ADD COLUMN IF NOT EXISTS client_name VARCHAR(255),
    ADD COLUMN IF NOT EXISTS drawer_name VARCHAR(255),
    ADD COLUMN IF NOT EXISTS account_number VARCHAR(100),
    ADD COLUMN IF NOT EXISTS description TEXT,
    ADD COLUMN IF NOT EXISTS invoice_id UUID,
    ADD COLUMN IF NOT EXISTS related_installment_id UUID,
    ADD COLUMN IF NOT EXISTS bank_account_id UUID,
    ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW(),
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW(),
    ADD COLUMN IF NOT EXISTS sync_version INT DEFAULT 1,
    ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN DEFAULT FALSE;

ALTER TABLE IF EXISTS public.accounting_entries
    ADD COLUMN IF NOT EXISTS project_tag VARCHAR(255),
    ADD COLUMN IF NOT EXISTS reference_id VARCHAR(100),
    ADD COLUMN IF NOT EXISTS reference_type VARCHAR(50),
    ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW(),
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

NOTIFY pgrst, 'reload schema';
