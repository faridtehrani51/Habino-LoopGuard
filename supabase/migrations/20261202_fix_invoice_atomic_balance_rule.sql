-- Root-cause fix for false-positive LEDGER_UNBALANCED rejections in rpc_register_invoice_atomic.
-- Compound double-entry journals (e.g. Sales + COGS/Inventory reduction, immediate cash/bank
-- settlement lines, or multi-line tax/discount entries) legitimately have total_debit = total_credit
-- strictly greater than grand_total. Enforcing total_debit = grand_total rejects valid balanced books.
-- Real double-entry invariant: total_debit > 0 AND abs(total_debit - total_credit) <= 0.01.

CREATE OR REPLACE FUNCTION public.rpc_register_invoice_atomic(
    p_invoice JSONB,
    p_entries JSONB DEFAULT '[]'::jsonb,
    p_tenant_id TEXT DEFAULT 'tenant-main'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_inv_id UUID;
    v_client_id UUID;
    v_old_client_id UUID;
    v_existing_tenant TEXT;
    v_client_tenant TEXT;
    v_caller_tenant TEXT;
    v_inv_type TEXT;
    v_old_type TEXT;
    v_old_metadata JSONB;
    v_invoice_number TEXT;
    v_client_name TEXT;
    v_created_at TIMESTAMPTZ;
    v_inv_date DATE;
    v_inv_due_date DATE;
    v_entry_date DATE;
    v_grand_total NUMERIC(18, 2);
    v_remaining NUMERIC(18, 2);
    v_amount_paid NUMERIC(18, 2);
    v_old_grand_total NUMERIC(18, 2);
    v_old_remaining NUMERIC(18, 2);
    v_old_amount_paid NUMERIC(18, 2);
    v_new_balance_delta NUMERIC(18, 2) := 0;
    v_old_balance_delta NUMERIC(18, 2) := 0;
    v_total_debit NUMERIC(18, 2) := 0;
    v_total_credit NUMERIC(18, 2) := 0;
    v_entry JSONB;
    v_entry_id UUID;
    v_upsert_affected UUID;
    v_is_proforma BOOLEAN;
BEGIN
    IF p_invoice IS NULL OR jsonb_typeof(p_invoice) <> 'object' THEN
        RETURN jsonb_build_object('success', false, 'errorCode', 'INVALID_INVOICE', 'error', 'اطلاعات فاکتور معتبر نیست.');
    END IF;
    IF p_tenant_id IS NULL OR btrim(p_tenant_id) = '' THEN
        RETURN jsonb_build_object('success', false, 'errorCode', 'INVALID_TENANT', 'error', 'شناسه مستأجر معتبر نیست.');
    END IF;

    IF auth.role() = 'authenticated' THEN
        v_caller_tenant := COALESCE(
            auth.jwt() -> 'app_metadata' ->> 'tenant_id',
            auth.jwt() ->> 'tenant_id'
        );
        IF v_caller_tenant IS NULL THEN
            RETURN jsonb_build_object('success', false, 'errorCode', 'AUTH_TENANT_MISSING', 'error', 'شناسه مستأجر در توکن احراز هویت وجود ندارد.');
        END IF;
        IF v_caller_tenant NOT IN ('all', 'tenant-master-admin') AND v_caller_tenant <> p_tenant_id THEN
            RETURN jsonb_build_object('success', false, 'errorCode', 'TENANT_MISMATCH', 'error', 'ثبت فاکتور برای این مستأجر مجاز نیست.');
        END IF;
    ELSIF auth.role() <> 'service_role' THEN
        RETURN jsonb_build_object('success', false, 'errorCode', 'UNAUTHENTICATED', 'error', 'ثبت سند نیازمند احراز هویت است.');
    END IF;

    v_inv_id := COALESCE(NULLIF(p_invoice->>'id', '')::UUID, gen_random_uuid());
    v_inv_type := COALESCE(NULLIF(p_invoice->>'type', ''), 'sale');
    v_is_proforma := v_inv_type IN ('proforma', 'proforma_sale', 'proforma_purchase', 'pre_invoice');
    v_invoice_number := COALESCE(NULLIF(p_invoice->>'invoiceNumber', ''), v_inv_id::TEXT);
    v_client_name := NULLIF(p_invoice->>'clientName', '');
    v_grand_total := COALESCE(NULLIF(p_invoice->>'grandTotal', '')::NUMERIC, 0);
    v_remaining := COALESCE(NULLIF(p_invoice->>'remainingAmount', '')::NUMERIC, 0);
    v_amount_paid := COALESCE(NULLIF(p_invoice->>'amountPaid', '')::NUMERIC, 0);
    v_created_at := COALESCE(NULLIF(p_invoice->>'created_at', '')::TIMESTAMPTZ, NOW());
    v_inv_date := COALESCE(public.habino_to_pg_date(p_invoice->>'date'), CURRENT_DATE);
    v_inv_due_date := public.habino_to_pg_date(p_invoice->>'dueDate');

    IF v_grand_total < 0 OR v_remaining < 0 OR v_amount_paid < 0 THEN
        RETURN jsonb_build_object('success', false, 'errorCode', 'INVALID_AMOUNT', 'error', 'مبالغ فاکتور نمی‌توانند منفی باشند.');
    END IF;

    IF NULLIF(COALESCE(p_invoice->>'clientId', p_invoice->>'client_id'), '') IS NOT NULL
       AND COALESCE(p_invoice->>'clientId', p_invoice->>'client_id') NOT IN ('null', 'undefined') THEN
        v_client_id := COALESCE(p_invoice->>'clientId', p_invoice->>'client_id')::UUID;
    END IF;

    IF NOT v_is_proforma AND v_client_id IS NULL THEN
        RETURN jsonb_build_object(
            'success', false,
            'errorCode', 'RULE_1_MANDATORY_CONTACT_VIOLATION',
            'error', 'ثبت سند بدون انتخاب مخاطب مجاز نیست.'
        );
    END IF;

    IF NOT v_is_proforma THEN
        IF p_entries IS NULL OR jsonb_typeof(p_entries) <> 'array' OR jsonb_array_length(p_entries) = 0 THEN
            RETURN jsonb_build_object('success', false, 'errorCode', 'LEDGER_ENTRIES_REQUIRED', 'error', 'ثبت فاکتور مالی بدون ردیف‌های دفتر کل مجاز نیست.');
        END IF;
        FOR v_entry IN SELECT value FROM jsonb_array_elements(p_entries)
        LOOP
            IF NULLIF(v_entry->>'accountCode', '') IS NULL THEN
                RETURN jsonb_build_object('success', false, 'errorCode', 'MISSING_ACCOUNT_CODE', 'error', 'کد حساب در یکی از ردیف‌های دفتر کل مشخص نشده است.');
            END IF;
            IF COALESCE(NULLIF(v_entry->>'debit', '')::NUMERIC, 0) < 0
               OR COALESCE(NULLIF(v_entry->>'credit', '')::NUMERIC, 0) < 0 THEN
                RETURN jsonb_build_object('success', false, 'errorCode', 'INVALID_LEDGER_AMOUNT', 'error', 'مبلغ بدهکار یا بستانکار نمی‌تواند منفی باشد.');
            END IF;
            IF (COALESCE(NULLIF(v_entry->>'debit', '')::NUMERIC, 0) = 0
                AND COALESCE(NULLIF(v_entry->>'credit', '')::NUMERIC, 0) = 0)
               OR (COALESCE(NULLIF(v_entry->>'debit', '')::NUMERIC, 0) > 0
                   AND COALESCE(NULLIF(v_entry->>'credit', '')::NUMERIC, 0) > 0) THEN
                RETURN jsonb_build_object('success', false, 'errorCode', 'INVALID_LEDGER_LINE', 'error', 'هر ردیف دفتر کل باید فقط یک سمت بدهکار یا بستانکار داشته باشد.');
            END IF;
            v_total_debit := v_total_debit + COALESCE(NULLIF(v_entry->>'debit', '')::NUMERIC, 0);
            v_total_credit := v_total_credit + COALESCE(NULLIF(v_entry->>'credit', '')::NUMERIC, 0);
        END LOOP;
        IF v_total_debit <= 0 OR abs(v_total_debit - v_total_credit) > 0.01 THEN
            RETURN jsonb_build_object(
                'success', false,
                'errorCode', 'LEDGER_UNBALANCED',
                'error', format('جمع بدهکار (%s) و بستانکار (%s) دفتر کل برابر نیست.', v_total_debit, v_total_credit)
            );
        END IF;
    END IF;

    SELECT tenant_id, client_id, type, metadata,
           COALESCE(grand_total, 0), COALESCE(remaining_amount, 0), COALESCE(amount_paid, 0)
      INTO v_existing_tenant, v_old_client_id, v_old_type, v_old_metadata,
           v_old_grand_total, v_old_remaining, v_old_amount_paid
      FROM public.invoices
     WHERE id = v_inv_id
     FOR UPDATE;

    IF FOUND AND v_existing_tenant IS DISTINCT FROM p_tenant_id THEN
        RETURN jsonb_build_object('success', false, 'errorCode', 'TENANT_OWNERSHIP_VIOLATION', 'error', 'این فاکتور متعلق به مستأجر دیگری است.');
    END IF;

    IF v_client_id IS NOT NULL THEN
        PERFORM 1
          FROM public.clients
         WHERE id IN (v_client_id, v_old_client_id)
         ORDER BY id
         FOR UPDATE;

        SELECT tenant_id INTO v_client_tenant
          FROM public.clients
         WHERE id = v_client_id;
        IF NOT FOUND OR v_client_tenant IS DISTINCT FROM p_tenant_id THEN
            RETURN jsonb_build_object('success', false, 'errorCode', 'CLIENT_TENANT_MISMATCH', 'error', 'طرف‌حساب وجود ندارد یا متعلق به مستأجر دیگری است.');
        END IF;
    ELSIF v_old_client_id IS NOT NULL THEN
        PERFORM 1 FROM public.clients WHERE id = v_old_client_id FOR UPDATE;
    END IF;

    IF v_old_type NOT IN ('proforma', 'proforma_sale', 'proforma_purchase', 'pre_invoice') THEN
        CASE v_old_type
            WHEN 'sale' THEN v_old_balance_delta := v_old_remaining;
            WHEN 'service' THEN v_old_balance_delta := v_old_remaining;
            WHEN 'purchase' THEN v_old_balance_delta := -v_old_remaining;
            WHEN 'sale_return' THEN
                IF COALESCE(v_old_metadata->>'returnSettlementMethod', '') = 'account'
                   OR (
                       COALESCE(v_old_metadata->>'returnSettlementMethod', '') <> 'cash'
                       AND (COALESCE(v_old_remaining, 0) > 0 OR v_old_amount_paid < v_old_grand_total)
                   ) THEN
                    v_old_balance_delta := -v_old_grand_total;
                END IF;
            WHEN 'purchase_return' THEN
                IF COALESCE(v_old_metadata->>'returnSettlementMethod', '') = 'account'
                   OR (
                       COALESCE(v_old_metadata->>'returnSettlementMethod', '') <> 'cash'
                       AND (COALESCE(v_old_remaining, 0) > 0 OR v_old_amount_paid < v_old_grand_total)
                   ) THEN
                    v_old_balance_delta := v_old_grand_total;
                END IF;
            ELSE v_old_balance_delta := 0;
        END CASE;
    END IF;

    IF NOT v_is_proforma THEN
        CASE v_inv_type
            WHEN 'sale' THEN v_new_balance_delta := v_remaining;
            WHEN 'service' THEN v_new_balance_delta := v_remaining;
            WHEN 'purchase' THEN v_new_balance_delta := -v_remaining;
            WHEN 'sale_return' THEN
                IF COALESCE(p_invoice->'metadata'->>'returnSettlementMethod', '') = 'account'
                   OR (
                       COALESCE(p_invoice->'metadata'->>'returnSettlementMethod', '') <> 'cash'
                       AND v_amount_paid < v_grand_total
                   ) THEN
                    v_new_balance_delta := -v_grand_total;
                END IF;
            WHEN 'purchase_return' THEN
                IF COALESCE(p_invoice->'metadata'->>'returnSettlementMethod', '') = 'account'
                   OR (
                       COALESCE(p_invoice->'metadata'->>'returnSettlementMethod', '') <> 'cash'
                       AND v_amount_paid < v_grand_total
                   ) THEN
                    v_new_balance_delta := v_grand_total;
                END IF;
            ELSE
                RETURN jsonb_build_object('success', false, 'errorCode', 'UNSUPPORTED_INVOICE_TYPE', 'error', 'نوع فاکتور برای ثبت مالی پشتیبانی نمی‌شود.');
        END CASE;
    END IF;

    INSERT INTO public.invoices (
        id, tenant_id, invoice_number, type, status, template, date, due_date,
        client_id, client_name, items, subtotal, total_discount, total_tax,
        grand_total, amount_paid, remaining_amount, notes, terms, project_id,
        metadata, version, sync_version, created_at, updated_at
    ) VALUES (
        v_inv_id, p_tenant_id, v_invoice_number, v_inv_type,
        COALESCE(NULLIF(p_invoice->>'status', ''), 'pending'),
        COALESCE(NULLIF(p_invoice->>'template', ''), 'professional'),
        v_inv_date, v_inv_due_date, v_client_id,
        v_client_name, COALESCE(p_invoice->'items', '[]'::jsonb),
        COALESCE(NULLIF(p_invoice->>'subtotal', '')::NUMERIC, 0),
        COALESCE(NULLIF(p_invoice->>'totalDiscount', '')::NUMERIC, 0),
        COALESCE(NULLIF(p_invoice->>'totalTax', '')::NUMERIC, 0),
        v_grand_total, v_amount_paid, v_remaining,
        p_invoice->>'notes', p_invoice->>'terms',
        NULLIF(p_invoice->>'projectId', '')::UUID,
        COALESCE(p_invoice->'metadata', '{}'::jsonb),
        1, 1, v_created_at, NOW()
    )
    ON CONFLICT (id) DO UPDATE SET
        invoice_number = EXCLUDED.invoice_number,
        type = EXCLUDED.type,
        status = EXCLUDED.status,
        template = EXCLUDED.template,
        date = EXCLUDED.date,
        due_date = EXCLUDED.due_date,
        client_id = EXCLUDED.client_id,
        client_name = EXCLUDED.client_name,
        items = EXCLUDED.items,
        subtotal = EXCLUDED.subtotal,
        total_discount = EXCLUDED.total_discount,
        total_tax = EXCLUDED.total_tax,
        grand_total = EXCLUDED.grand_total,
        amount_paid = EXCLUDED.amount_paid,
        remaining_amount = EXCLUDED.remaining_amount,
        notes = EXCLUDED.notes,
        terms = EXCLUDED.terms,
        project_id = EXCLUDED.project_id,
        metadata = EXCLUDED.metadata,
        version = COALESCE(invoices.version, 1) + 1,
        sync_version = COALESCE(invoices.sync_version, 1) + 1,
        updated_at = NOW()
    WHERE invoices.tenant_id = p_tenant_id
    RETURNING id INTO v_upsert_affected;

    IF v_upsert_affected IS NULL THEN
        RETURN jsonb_build_object('success', false, 'errorCode', 'TENANT_OWNERSHIP_VIOLATION', 'error', 'مالکیت فاکتور برای مستأجر جاری تأیید نشد.');
    END IF;

    IF v_old_client_id IS NOT NULL AND v_old_balance_delta <> 0 THEN
        UPDATE public.clients
           SET balance = COALESCE(balance, 0) - v_old_balance_delta,
               version = COALESCE(version, 1) + 1,
               sync_version = COALESCE(sync_version, 1) + 1,
               updated_at = NOW()
         WHERE id = v_old_client_id AND tenant_id = p_tenant_id;
    END IF;
    IF v_client_id IS NOT NULL AND v_new_balance_delta <> 0 THEN
        UPDATE public.clients
           SET balance = COALESCE(balance, 0) + v_new_balance_delta,
               version = COALESCE(version, 1) + 1,
               sync_version = COALESCE(sync_version, 1) + 1,
               updated_at = NOW()
         WHERE id = v_client_id AND tenant_id = p_tenant_id;
    END IF;

    DELETE FROM public.accounting_entries
     WHERE reference_id = v_inv_id::TEXT
       AND tenant_id = p_tenant_id;

    IF NOT v_is_proforma THEN
        FOR v_entry IN SELECT value FROM jsonb_array_elements(p_entries)
        LOOP
            v_entry_id := COALESCE(NULLIF(v_entry->>'id', '')::UUID, gen_random_uuid());
            v_entry_date := COALESCE(public.habino_to_pg_date(v_entry->>'date'), v_inv_date, CURRENT_DATE);
            INSERT INTO public.accounting_entries (
                id, tenant_id, document_number, date, description, debit, credit,
                amount, debit_account, credit_account, account_code, account_title,
                client_id, client_name, project_tag, reference_id, reference_type,
                metadata, created_at, updated_at
            ) VALUES (
                v_entry_id, p_tenant_id,
                COALESCE(NULLIF(v_entry->>'documentNumber', ''), v_invoice_number),
                v_entry_date,
                COALESCE(NULLIF(v_entry->>'description', ''), 'ثبت سند فاکتور شماره ' || v_invoice_number),
                COALESCE(NULLIF(v_entry->>'debit', '')::NUMERIC, 0),
                COALESCE(NULLIF(v_entry->>'credit', '')::NUMERIC, 0),
                GREATEST(COALESCE(NULLIF(v_entry->>'debit', '')::NUMERIC, 0), COALESCE(NULLIF(v_entry->>'credit', '')::NUMERIC, 0)),
                CASE WHEN COALESCE(NULLIF(v_entry->>'debit', '')::NUMERIC, 0) > 0
                     THEN COALESCE(NULLIF(v_entry->>'accountTitle', ''), 'سایر حساب‌ها')
                     ELSE 'سایر حساب‌ها' END,
                CASE WHEN COALESCE(NULLIF(v_entry->>'credit', '')::NUMERIC, 0) > 0
                     THEN COALESCE(NULLIF(v_entry->>'accountTitle', ''), 'سایر حساب‌ها')
                     ELSE 'سایر حساب‌ها' END,
                v_entry->>'accountCode',
                NULLIF(v_entry->>'accountTitle', ''),
                COALESCE(NULLIF(v_entry->>'clientId', '')::UUID, v_client_id),
                COALESCE(NULLIF(v_entry->>'clientName', ''), v_client_name),
                NULLIF(v_entry->>'projectTag', ''),
                v_inv_id::TEXT,
                'INVOICE',
                jsonb_build_object('referenceType', 'INVOICE', 'invoiceNumber', v_invoice_number),
                COALESCE(NULLIF(v_entry->>'created_at', '')::TIMESTAMPTZ, v_created_at),
                NOW()
            );
        END LOOP;
    END IF;

    RETURN jsonb_build_object(
        'success', true,
        'invoiceId', v_inv_id,
        'message', 'فاکتور، مانده طرف‌حساب و ردیف‌های دفتر کل به‌صورت اتمیک ثبت شدند.'
    );
EXCEPTION WHEN OTHERS THEN
    RETURN jsonb_build_object(
        'success', false,
        'errorCode', 'DB_TRANSACTION_ROLLBACK',
        'error', 'خطا در ثبت اتمیک سند: ' || SQLERRM
    );
END;
$$;

NOTIFY pgrst, 'reload schema';
