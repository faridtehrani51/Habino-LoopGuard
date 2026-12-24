-- Allow one-time installment plan fee attachment on posted invoices while
-- preserving immutability for all other posted invoice financial fields.

CREATE OR REPLACE FUNCTION public.prevent_posted_invoice_financial_edits()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
    v_old_plan JSONB := OLD.metadata -> 'installmentPlan';
    v_new_plan JSONB := NEW.metadata -> 'installmentPlan';
    v_plan_fee NUMERIC := 0;
    v_subtotal_delta NUMERIC := 0;
    v_grand_delta NUMERIC := 0;
    v_is_valid_installment_plan_attach BOOLEAN := false;
BEGIN
    IF COALESCE(OLD.type, '') NOT IN ('proforma', 'proforma_sale', 'proforma_purchase', 'pre_invoice')
       AND COALESCE(OLD.status, '') <> 'draft' THEN
        IF v_old_plan IS NULL AND v_new_plan IS NOT NULL THEN
            v_plan_fee := ROUND(
                COALESCE(NULLIF(v_new_plan->>'interestAmount', '')::NUMERIC, 0) +
                COALESCE(NULLIF(v_new_plan->>'serviceFeeAmount', '')::NUMERIC, 0),
                2
            );
            v_subtotal_delta := ROUND(COALESCE(NEW.subtotal, 0) - COALESCE(OLD.subtotal, 0), 2);
            v_grand_delta := ROUND(COALESCE(NEW.grand_total, 0) - COALESCE(OLD.grand_total, 0), 2);

            v_is_valid_installment_plan_attach :=
                v_plan_fee >= 0
                AND abs(v_subtotal_delta - v_plan_fee) <= 0.01
                AND abs(v_grand_delta - v_plan_fee) <= 0.01
                AND ROW(
                    NEW.invoice_number,
                    NEW.type,
                    NEW.date,
                    NEW.due_date,
                    NEW.client_id,
                    NEW.client_name,
                    NEW.total_discount,
                    NEW.total_tax,
                    NEW.notes,
                    NEW.terms,
                    NEW.project_id
                ) IS NOT DISTINCT FROM ROW(
                    OLD.invoice_number,
                    OLD.type,
                    OLD.date,
                    OLD.due_date,
                    OLD.client_id,
                    OLD.client_name,
                    OLD.total_discount,
                    OLD.total_tax,
                    OLD.notes,
                    OLD.terms,
                    OLD.project_id
                );
        END IF;

        IF NOT v_is_valid_installment_plan_attach AND ROW(
            NEW.invoice_number,
            NEW.type,
            NEW.date,
            NEW.due_date,
            NEW.client_id,
            NEW.client_name,
            NEW.items,
            NEW.subtotal,
            NEW.total_discount,
            NEW.total_tax,
            NEW.grand_total,
            NEW.notes,
            NEW.terms,
            NEW.project_id
        ) IS DISTINCT FROM ROW(
            OLD.invoice_number,
            OLD.type,
            OLD.date,
            OLD.due_date,
            OLD.client_id,
            OLD.client_name,
            OLD.items,
            OLD.subtotal,
            OLD.total_discount,
            OLD.total_tax,
            OLD.grand_total,
            OLD.notes,
            OLD.terms,
            OLD.project_id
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
