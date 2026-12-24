BEGIN;

-- =============================================================================
-- Migration 20261228: Enable default crm:access permission on uncustomized tenant roles
-- =============================================================================

UPDATE public.tenant_users
SET permissions = permissions || '["crm:access"]'::jsonb
WHERE permissions_customized IS FALSE
  AND role IN (
    'tenant_accountant',
    'tenant_cashier',
    'tenant_inventory',
    'tenant_auditor'
  )
  AND NOT (COALESCE(permissions, '[]'::jsonb) ? 'crm:access');

COMMIT;
