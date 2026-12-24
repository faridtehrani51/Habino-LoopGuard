-- Harden posted-invoice immutability trigger for installment plan attachment,
-- outbox retries, and post-plan installment payment updates.

CREATE OR REPLACE FUNCTION public.prevent_posted_invoice_financial_edits()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
    v_has_old_plan BOOLEAN := COALESCE(jsonb_typeof(OLD.metadata -> 'installmentPlan') = 'object', false);
    v_has_new_plan BOOLEAN := COALESCE(jsonb_typeof(NEW.metadata -> 'installmentPlan') = 'object', false);
    v_old_plan JSONB := CASE WHEN v_has_old_plan THEN OLD.metadata -> 'installmentPlan' ELSE NULL END;
    v_new_plan JSONB := CASE WHEN v_has_new_plan THEN NEW.metadata -> 'installmentPlan' ELSE NULL END;
    v_plan_fee NUMERIC := 0;
    v_subtotal_delta NUMERIC := 0;
    v_grand_delta NUMERIC := 0;
    v_header_unchanged BOOLEAN := false;
    v_is_valid_installment_plan_sync BOOLEAN := false;
BEGIN
    IF COALESCE(OLD.type, '') NOT IN ('proforma', 'proforma_sale', 'proforma_purchase', 'pre_invoice')
       AND COALESCE(OLD.status, '') <> 'draft' THEN
        v_header_unchanged := ROW(
            NEW.invoice_number,
            NEW.type,
            NEW.date,
            NEW.due_date,
            NEW.client_id,
            NEW.client_name,
            ROUND(COALESCE(NEW.total_discount, 0), 2),
            ROUND(COALESCE(NEW.total_tax, 0), 2),
            NULLIF(btrim(COALESCE(NEW.notes, '')), ''),
            NULLIF(btrim(COALESCE(NEW.terms, '')), ''),
            NEW.project_id
        ) IS NOT DISTINCT FROM ROW(
            OLD.invoice_number,
            OLD.type,
            OLD.date,
            OLD.due_date,
            OLD.client_id,
            OLD.client_name,
            ROUND(COALESCE(OLD.total_discount, 0), 2),
            ROUND(COALESCE(OLD.total_tax, 0), 2),
            NULLIF(btrim(COALESCE(OLD.notes, '')), ''),
            NULLIF(btrim(COALESCE(OLD.terms, '')), ''),
            OLD.project_id
        );

        IF NOT v_has_old_plan AND v_has_new_plan THEN
            v_plan_fee := ROUND(
                COALESCE(NULLIF(v_new_plan->>'interestAmount', '')::NUMERIC, 0) +
                COALESCE(NULLIF(v_new_plan->>'serviceFeeAmount', '')::NUMERIC, 0),
                2
            );
            v_subtotal_delta := ROUND(COALESCE(NEW.subtotal, 0) - COALESCE(OLD.subtotal, 0), 2);
            v_grand_delta := ROUND(COALESCE(NEW.grand_total, 0) - COALESCE(OLD.grand_total, 0), 2);

            v_is_valid_installment_plan_sync :=
                v_header_unchanged
                AND v_plan_fee >= 0
                AND abs(v_subtotal_delta - v_plan_fee) <= 0.01
                AND abs(v_grand_delta - v_plan_fee) <= 0.01;
        ELSIF v_has_old_plan AND v_has_new_plan THEN
            v_is_valid_installment_plan_sync :=
                v_header_unchanged
                AND v_new_plan IS NOT DISTINCT FROM v_old_plan
                AND ROUND(COALESCE(NEW.subtotal, 0), 2) = ROUND(COALESCE(OLD.subtotal, 0), 2)
                AND ROUND(COALESCE(NEW.grand_total, 0), 2) = ROUND(COALESCE(OLD.grand_total, 0), 2)
                AND jsonb_array_length(COALESCE(NEW.items, '[]'::jsonb)) = jsonb_array_length(COALESCE(OLD.items, '[]'::jsonb));
        END IF;

        IF NOT v_is_valid_installment_plan_sync AND (
            NOT v_header_unchanged
            OR ROW(
                NEW.items,
                ROUND(COALESCE(NEW.subtotal, 0), 2),
                ROUND(COALESCE(NEW.grand_total, 0), 2)
            ) IS DISTINCT FROM ROW(
                OLD.items,
                ROUND(COALESCE(OLD.subtotal, 0), 2),
                ROUND(COALESCE(OLD.grand_total, 0), 2)
            )
        ) THEN
            RAISE EXCEPTION 'اطلاعات مالی سند ثبت‌شده قفل است؛ برای اصلاح، سند اصلاحی ثبت کنید.'
                USING ERRCODE = 'check_violation';
        END IF;

        IF NEW.status IS DISTINCT FROM OLD.status
           AND (
               OLD.status = 'cancelled'
               OR NEW.status IS NULL
               OR NEW.status NOT IN ('pending', 'paid', 'overdue')
           ) THEN
            RAISE EXCEPTION 'وضعیت سند ثبت‌شده فقط از مسیر عملیاتی مجاز قابل تغییر است.'
                USING ERRCODE = 'check_violation';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS prevent_posted_invoice_financial_edits
    ON public.invoices;

CREATE TRIGGER prevent_posted_invoice_financial_edits
    BEFORE UPDATE ON public.invoices
    FOR EACH ROW
    EXECUTE FUNCTION public.prevent_posted_invoice_financial_edits();

NOTIFY pgrst, 'reload schema';
