-- Fix SQLSTATE 23502 ("null value in column \"number\" of relation \"invoices\" / \"checks\" violates not-null constraint")
-- on pre-existing schemas where legacy `number` columns remained NOT NULL alongside `invoice_number` / `check_number`.

DO $$
DECLARE
    v_inv_occ_set TEXT := '';
    v_chk_occ_set TEXT := '';
BEGIN
    IF to_regclass('public.invoices') IS NOT NULL AND EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'invoices' AND column_name = 'number'
    ) THEN
        IF EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'invoices' AND column_name = 'version'
        ) THEN
            v_inv_occ_set := v_inv_occ_set || ', version = COALESCE(version, 1) + 1';
        END IF;
        IF EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'invoices' AND column_name = 'sync_version'
        ) THEN
            v_inv_occ_set := v_inv_occ_set || ', sync_version = COALESCE(sync_version, 1) + 1';
        END IF;

        EXECUTE $sql$UPDATE public.invoices SET invoice_number = number::text$sql$
            || v_inv_occ_set
            || $sql$ WHERE (invoice_number IS NULL OR btrim(invoice_number) = '') AND number IS NOT NULL$sql$;
        IF EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'invoices' AND column_name = 'number'
              AND data_type IN ('text', 'character varying', 'character')
        ) THEN
            EXECUTE $sql$UPDATE public.invoices SET number = COALESCE(NULLIF(invoice_number, ''), id::text)$sql$
                || v_inv_occ_set
                || $sql$ WHERE number IS NULL OR btrim(number::text) = ''$sql$;
            EXECUTE $sql$ALTER TABLE public.invoices ALTER COLUMN number SET DEFAULT ''$sql$;
        END IF;
        EXECUTE $sql$ALTER TABLE public.invoices ALTER COLUMN number DROP NOT NULL$sql$;
    END IF;

    IF to_regclass('public.invoices') IS NOT NULL AND EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'invoices' AND column_name = 'template_type'
    ) THEN
        EXECUTE $sql$ALTER TABLE public.invoices ALTER COLUMN template_type DROP NOT NULL$sql$;
    END IF;

    IF to_regclass('public.invoices') IS NOT NULL AND EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'invoices' AND column_name = 'discount'
    ) THEN
        EXECUTE $sql$ALTER TABLE public.invoices ALTER COLUMN discount DROP NOT NULL$sql$;
    END IF;

    IF to_regclass('public.invoices') IS NOT NULL AND EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'invoices' AND column_name = 'tax'
    ) THEN
        EXECUTE $sql$ALTER TABLE public.invoices ALTER COLUMN tax DROP NOT NULL$sql$;
    END IF;

    IF to_regclass('public.checks') IS NOT NULL AND EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'checks' AND column_name = 'number'
    ) THEN
        IF EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'checks' AND column_name = 'version'
        ) THEN
            v_chk_occ_set := v_chk_occ_set || ', version = COALESCE(version, 1) + 1';
        END IF;
        IF EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'checks' AND column_name = 'sync_version'
        ) THEN
            v_chk_occ_set := v_chk_occ_set || ', sync_version = COALESCE(sync_version, 1) + 1';
        END IF;

        EXECUTE $sql$UPDATE public.checks SET check_number = number::text$sql$
            || v_chk_occ_set
            || $sql$ WHERE (check_number IS NULL OR btrim(check_number) = '') AND number IS NOT NULL$sql$;
        IF EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'checks' AND column_name = 'number'
              AND data_type IN ('text', 'character varying', 'character')
        ) THEN
            EXECUTE $sql$UPDATE public.checks SET number = COALESCE(NULLIF(check_number, ''), id::text)$sql$
                || v_chk_occ_set
                || $sql$ WHERE number IS NULL OR btrim(number::text) = ''$sql$;
            EXECUTE $sql$ALTER TABLE public.checks ALTER COLUMN number SET DEFAULT ''$sql$;
        END IF;
        EXECUTE $sql$ALTER TABLE public.checks ALTER COLUMN number DROP NOT NULL$sql$;
    END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.habino_sync_invoices_legacy_number()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
    v_record JSONB;
    v_inv_num TEXT;
    v_legacy_num TEXT;
BEGIN
    v_record := to_jsonb(NEW);
    IF v_record ? 'number' THEN
        v_inv_num := NULLIF(btrim(COALESCE(v_record->>'invoice_number', '')), '');
        v_legacy_num := NULLIF(btrim(COALESCE(v_record->>'number', '')), '');
        IF v_legacy_num IS NULL AND v_inv_num IS NOT NULL THEN
            NEW := jsonb_populate_record(NEW, jsonb_build_object('number', v_inv_num));
        ELSIF v_inv_num IS NULL AND v_legacy_num IS NOT NULL THEN
            NEW.invoice_number := v_legacy_num;
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.habino_sync_checks_legacy_number()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
    v_record JSONB;
    v_chk_num TEXT;
    v_legacy_num TEXT;
BEGIN
    v_record := to_jsonb(NEW);
    IF v_record ? 'number' THEN
        v_chk_num := NULLIF(btrim(COALESCE(v_record->>'check_number', '')), '');
        v_legacy_num := NULLIF(btrim(COALESCE(v_record->>'number', '')), '');
        IF v_legacy_num IS NULL AND v_chk_num IS NOT NULL THEN
            NEW := jsonb_populate_record(NEW, jsonb_build_object('number', v_chk_num));
        ELSIF v_chk_num IS NULL AND v_legacy_num IS NOT NULL THEN
            NEW.check_number := v_legacy_num;
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

DO $$
BEGIN
    IF to_regclass('public.invoices') IS NOT NULL THEN
        DROP TRIGGER IF EXISTS trg_habino_sync_invoices_legacy_number ON public.invoices;
        CREATE TRIGGER trg_habino_sync_invoices_legacy_number
            BEFORE INSERT OR UPDATE ON public.invoices
            FOR EACH ROW
            EXECUTE FUNCTION public.habino_sync_invoices_legacy_number();
    END IF;

    IF to_regclass('public.checks') IS NOT NULL THEN
        DROP TRIGGER IF EXISTS trg_habino_sync_checks_legacy_number ON public.checks;
        CREATE TRIGGER trg_habino_sync_checks_legacy_number
            BEFORE INSERT OR UPDATE ON public.checks
            FOR EACH ROW
            EXECUTE FUNCTION public.habino_sync_checks_legacy_number();
    END IF;
END;
$$;

NOTIFY pgrst, 'reload schema';
