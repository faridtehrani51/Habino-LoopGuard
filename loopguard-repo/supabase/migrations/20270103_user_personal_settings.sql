BEGIN;

CREATE TABLE IF NOT EXISTS public.user_personal_settings (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  tenant_id TEXT NOT NULL,
  preferences JSONB NOT NULL DEFAULT '{
    "tableDensity": "comfortable",
    "shortcutHints": true,
    "notifications": {
      "crmMessages": true,
      "roleDeadlines": true,
      "inventoryAlerts": true
    }
  }'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, tenant_id),
  CONSTRAINT user_personal_settings_preferences_object
    CHECK (jsonb_typeof(preferences) = 'object')
);

ALTER TABLE public.user_personal_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_personal_settings FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS user_personal_settings_owner_only ON public.user_personal_settings;
CREATE POLICY user_personal_settings_owner_only
ON public.user_personal_settings
FOR ALL
TO authenticated
USING (
  user_id::text = auth.uid()::text
  AND tenant_id = COALESCE(auth.jwt() -> 'app_metadata' ->> 'tenant_id', '')
)
WITH CHECK (
  user_id::text = auth.uid()::text
  AND tenant_id = COALESCE(auth.jwt() -> 'app_metadata' ->> 'tenant_id', '')
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_personal_settings TO authenticated, service_role;

COMMIT;
