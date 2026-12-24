BEGIN;

CREATE INDEX IF NOT EXISTS idx_agent_roadmap_ingestion_reports_tenant
  ON public.agent_roadmap_ingestion_reports (tenant_id);

ALTER TABLE public.agent_roadmap_ingestion_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tenants ENABLE ROW LEVEL SECURITY;

NOTIFY pgrst, 'reload schema';
COMMIT;
