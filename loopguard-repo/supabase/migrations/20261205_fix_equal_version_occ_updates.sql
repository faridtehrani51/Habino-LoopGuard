-- Equal client versions are accepted as a fresh serialized write and advanced;
-- only versions older than the locked database row are rejected as stale.
CREATE OR REPLACE FUNCTION public.trigger_enforce_optimistic_concurrency()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF NEW.version IS NOT NULL
           AND OLD.version IS NOT NULL
           AND NEW.version < OLD.version THEN
            RAISE EXCEPTION 'OCC_VERSION_CONFLICT: Record (%) has been modified concurrently by another session. Database version is %, attempted overwrite with version %.',
                OLD.id, OLD.version, NEW.version;
        END IF;

        IF NEW.version IS NULL OR NEW.version = OLD.version THEN
            NEW.version := COALESCE(OLD.version, 0) + 1;
        END IF;
        NEW.updated_at := NOW();
    END IF;

    RETURN NEW;
END;
$$;
