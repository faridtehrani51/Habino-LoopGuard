-- Add tenant_id indexes required by pre-launch schema drift checks.
-- This migration is intentionally idempotent and safe on databases with varying
-- legacy table/column availability.

DO $$
BEGIN
  IF to_regclass('public.company_settings') IS NOT NULL AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'company_settings' AND column_name = 'tenant_id') THEN
    EXECUTE 'CREATE INDEX IF NOT EXISTS idx_company_settings_tenant_id ON public.company_settings (tenant_id)';
  END IF;
  IF to_regclass('public.clients') IS NOT NULL AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'clients' AND column_name = 'tenant_id') THEN
    EXECUTE 'CREATE INDEX IF NOT EXISTS idx_clients_tenant_id ON public.clients (tenant_id)';
  END IF;
  IF to_regclass('public.bank_accounts') IS NOT NULL AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'bank_accounts' AND column_name = 'tenant_id') THEN
    EXECUTE 'CREATE INDEX IF NOT EXISTS idx_bank_accounts_tenant_id ON public.bank_accounts (tenant_id)';
  END IF;
  IF to_regclass('public.inventory_items') IS NOT NULL AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'inventory_items' AND column_name = 'tenant_id') THEN
    EXECUTE 'CREATE INDEX IF NOT EXISTS idx_inventory_items_tenant_id ON public.inventory_items (tenant_id)';
  END IF;
  IF to_regclass('public.projects') IS NOT NULL AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'projects' AND column_name = 'tenant_id') THEN
    EXECUTE 'CREATE INDEX IF NOT EXISTS idx_projects_tenant_id ON public.projects (tenant_id)';
  END IF;
  IF to_regclass('public.installments') IS NOT NULL AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'installments' AND column_name = 'tenant_id') THEN
    EXECUTE 'CREATE INDEX IF NOT EXISTS idx_installments_tenant_id ON public.installments (tenant_id)';
  END IF;
  IF to_regclass('public.licenses') IS NOT NULL AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'licenses' AND column_name = 'tenant_id') THEN
    EXECUTE 'CREATE INDEX IF NOT EXISTS idx_licenses_tenant_id ON public.licenses (tenant_id)';
  END IF;
  IF to_regclass('public.backups') IS NOT NULL AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'backups' AND column_name = 'tenant_id') THEN
    EXECUTE 'CREATE INDEX IF NOT EXISTS idx_backups_tenant_id ON public.backups (tenant_id)';
  END IF;
  IF to_regclass('public.platform_licenses') IS NOT NULL AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'platform_licenses' AND column_name = 'tenant_id') THEN
    EXECUTE 'CREATE INDEX IF NOT EXISTS idx_platform_licenses_tenant_id ON public.platform_licenses (tenant_id)';
  END IF;
  IF to_regclass('public.support_messages') IS NOT NULL AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'support_messages' AND column_name = 'tenant_id') THEN
    EXECUTE 'CREATE INDEX IF NOT EXISTS idx_support_messages_tenant_id ON public.support_messages (tenant_id)';
  END IF;
  IF to_regclass('public.support_conversation_reads') IS NOT NULL AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'support_conversation_reads' AND column_name = 'tenant_id') THEN
    EXECUTE 'CREATE INDEX IF NOT EXISTS idx_support_conversation_reads_tenant_id ON public.support_conversation_reads (tenant_id)';
  END IF;
  IF to_regclass('public.equity_company_profiles') IS NOT NULL AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'equity_company_profiles' AND column_name = 'tenant_id') THEN
    EXECUTE 'CREATE INDEX IF NOT EXISTS idx_equity_company_profiles_tenant_id ON public.equity_company_profiles (tenant_id)';
  END IF;
  IF to_regclass('public.warehouse_inventory_operations') IS NOT NULL AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'warehouse_inventory_operations' AND column_name = 'tenant_id') THEN
    EXECUTE 'CREATE INDEX IF NOT EXISTS idx_warehouse_inventory_operations_tenant_id ON public.warehouse_inventory_operations (tenant_id)';
  END IF;
END $$;
