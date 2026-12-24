BEGIN;

ALTER TABLE public.system_audit_events
  ADD COLUMN IF NOT EXISTS ip TEXT,
  ADD COLUMN IF NOT EXISTS user_agent TEXT,
  ADD COLUMN IF NOT EXISTS request_id TEXT,
  ADD COLUMN IF NOT EXISTS ticket_id TEXT,
  ADD COLUMN IF NOT EXISTS changes JSONB,
  ADD COLUMN IF NOT EXISTS summary_fa TEXT;

CREATE INDEX IF NOT EXISTS idx_system_audit_request_id
  ON public.system_audit_events (request_id)
  WHERE request_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_system_audit_ticket_id
  ON public.system_audit_events (ticket_id)
  WHERE ticket_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.capture_system_audit_row_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_row JSONB;
    v_old_row JSONB;
    v_tenant_id TEXT;
    v_resource_id TEXT;
    v_correlation_id TEXT;
    v_action TEXT;
    v_headers JSONB;
    v_changes JSONB := '{}'::jsonb;
    v_key TEXT;
    v_before JSONB;
    v_after JSONB;
    v_sensitive_re TEXT := '(password|passcode|token|secret|api_?key|private_?key|service_?role|hash|pin|shaba|iban|card_?number|cvv|otp|cookie|authorization|license_?key|serial_?key)';
BEGIN
    IF TG_OP = 'UPDATE' AND to_jsonb(NEW) IS NOT DISTINCT FROM to_jsonb(OLD) THEN
        RETURN NEW;
    END IF;

    v_row := CASE WHEN TG_OP = 'DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END;
    v_old_row := CASE WHEN TG_OP = 'INSERT' THEN '{}'::jsonb ELSE to_jsonb(OLD) END;
    v_tenant_id := NULLIF(v_row ->> 'tenant_id', '');
    IF v_tenant_id IS NULL AND TG_TABLE_NAME = 'tenants' THEN
        v_tenant_id := NULLIF(v_row ->> 'id', '');
    END IF;
    v_resource_id := NULLIF(v_row ->> 'id', '');

    IF TG_OP = 'UPDATE' THEN
        FOR v_key IN SELECT DISTINCT key FROM (
            SELECT jsonb_object_keys(v_old_row) AS key
            UNION
            SELECT jsonb_object_keys(v_row) AS key
        ) keys
        LOOP
            v_before := v_old_row -> v_key;
            v_after := v_row -> v_key;
            IF v_before IS DISTINCT FROM v_after THEN
                IF v_key ~* v_sensitive_re THEN
                    v_before := '"[REDACTED]"'::jsonb;
                    v_after := '"[REDACTED]"'::jsonb;
                END IF;
                v_changes := v_changes || jsonb_build_object(
                    v_key,
                    jsonb_build_object('before', COALESCE(v_before, 'null'::jsonb), 'after', COALESCE(v_after, 'null'::jsonb))
                );
            END IF;
        END LOOP;
    ELSE
        FOR v_key IN SELECT jsonb_object_keys(v_row)
        LOOP
            IF v_key ~* v_sensitive_re THEN
                v_changes := v_changes || jsonb_build_object(
                    v_key,
                    CASE WHEN TG_OP = 'INSERT'
                        THEN jsonb_build_object('before', 'null'::jsonb, 'after', '"[REDACTED]"'::jsonb)
                        ELSE jsonb_build_object('before', '"[REDACTED]"'::jsonb, 'after', 'null'::jsonb)
                    END
                );
            ELSE
                v_changes := v_changes || jsonb_build_object(
                    v_key,
                    CASE WHEN TG_OP = 'INSERT'
                        THEN jsonb_build_object('before', 'null'::jsonb, 'after', COALESCE(v_row -> v_key, 'null'::jsonb))
                        ELSE jsonb_build_object('before', COALESCE(v_row -> v_key, 'null'::jsonb), 'after', 'null'::jsonb)
                    END
                );
            END IF;
        END LOOP;
    END IF;

    BEGIN
        v_headers := NULLIF(current_setting('request.headers', true), '')::JSONB;
        v_correlation_id := v_headers ->> 'x-correlation-id';
    EXCEPTION WHEN OTHERS THEN
        v_correlation_id := NULL;
        v_headers := '{}'::jsonb;
    END;

    IF v_correlation_id IS NOT NULL AND v_correlation_id !~ '^[A-Za-z0-9_-]{1,64}$' THEN
        v_correlation_id := NULL;
    END IF;

    v_action := CASE TG_OP
        WHEN 'INSERT' THEN 'DB_ROW_INSERT'
        WHEN 'UPDATE' THEN 'DB_ROW_UPDATE'
        WHEN 'DELETE' THEN 'DB_ROW_DELETE'
    END;

    INSERT INTO public.system_audit_events (
        tenant_id,
        actor_id,
        actor_role,
        action,
        resource_type,
        resource_id,
        correlation_id,
        request_id,
        user_agent,
        ip,
        changes,
        summary_fa,
        outcome,
        event_source
    ) VALUES (
        v_tenant_id,
        auth.uid(),
        COALESCE(auth.jwt() -> 'app_metadata' ->> 'role', auth.role(), 'unknown'),
        v_action,
        TG_TABLE_NAME,
        v_resource_id,
        v_correlation_id,
        NULLIF(v_headers ->> 'x-request-id', ''),
        NULLIF(v_headers ->> 'user-agent', ''),
        NULLIF(split_part(COALESCE(v_headers ->> 'x-forwarded-for', ''), ',', 1), ''),
        v_changes,
        CASE TG_OP
            WHEN 'INSERT' THEN 'ایجاد رکورد در جدول ' || TG_TABLE_NAME
            WHEN 'UPDATE' THEN 'ویرایش فیلدهای رکورد در جدول ' || TG_TABLE_NAME
            WHEN 'DELETE' THEN 'حذف رکورد از جدول ' || TG_TABLE_NAME
        END,
        'succeeded',
        'database'
    );

    IF TG_OP = 'DELETE' THEN
        RETURN OLD;
    END IF;
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.capture_system_audit_row_change() FROM PUBLIC, anon, authenticated;

COMMIT;
