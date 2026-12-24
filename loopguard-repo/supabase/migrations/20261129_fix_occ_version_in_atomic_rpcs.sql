-- Fix P0001 OCC_VERSION_CONFLICT inside rpc_register_invoice_atomic and rpc_register_check_atomic
-- when updating/re-syncing an existing invoice or check on databases with trigger_enforce_optimistic_concurrency().
-- Both RPCs acquire row-level FOR UPDATE locks before upserting, so ON CONFLICT (id) DO UPDATE
-- safely increments version and sync_version from the locked row.

ALTER TABLE IF EXISTS public.invoices
    ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1,
    ADD COLUMN IF NOT EXISTS sync_version INTEGER NOT NULL DEFAULT 1;

ALTER TABLE IF EXISTS public.checks
    ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1,
    ADD COLUMN IF NOT EXISTS sync_version INTEGER NOT NULL DEFAULT 1;

ALTER TABLE IF EXISTS public.clients
    ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1,
    ADD COLUMN IF NOT EXISTS sync_version INTEGER NOT NULL DEFAULT 1;

CREATE OR REPLACE FUNCTION public.habino_to_pg_date(p_value TEXT)
RETURNS DATE
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
    v_trimmed TEXT;
    v_prefix TEXT;
BEGIN
    IF p_value IS NULL THEN
        RETURN NULL;
    END IF;
    v_trimmed := btrim(p_value);
    IF v_trimmed = '' THEN
        RETURN NULL;
    END IF;
    v_prefix := substring(v_trimmed from 1 for 10);
    IF v_prefix ~ '^\d{4}-\d{2}-\d{2}$' THEN
        RETURN v_prefix::DATE;
    END IF;
    RETURN NULL;
EXCEPTION WHEN OTHERS THEN
    RETURN NULL;
END;
$$;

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
        IF v_total_debit <= 0
           OR abs(v_total_debit - v_total_credit) > 0.01
           OR abs(v_total_debit - v_grand_total) > 0.01 THEN
            RETURN jsonb_build_object('success', false, 'errorCode', 'LEDGER_UNBALANCED', 'error', 'جمع بدهکار و بستانکار دفتر کل برابر نیست.');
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

CREATE OR REPLACE FUNCTION public.rpc_register_check_atomic(
    p_check JSONB,
    p_entries JSONB,
    p_tenant_id TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_check_id UUID;
    v_client_id UUID;
    v_old_client_id UUID;
    v_existing_tenant TEXT;
    v_client_tenant TEXT;
    v_caller_tenant TEXT;
    v_old_metadata JSONB;
    v_check_type TEXT;
    v_check_status TEXT;
    v_old_type TEXT;
    v_check_number TEXT;
    v_client_name TEXT;
    v_due_date DATE;
    v_issue_date DATE;
    v_entry_date DATE;
    v_amount NUMERIC(18, 2);
    v_old_amount NUMERIC(18, 2) := 0;
    v_old_balance_delta NUMERIC(18, 2) := 0;
    v_new_balance_delta NUMERIC(18, 2);
    v_total_debit NUMERIC(18, 2) := 0;
    v_total_credit NUMERIC(18, 2) := 0;
    v_entry JSONB;
    v_entry_id UUID;
    v_upsert_affected UUID;
BEGIN
    IF p_check IS NULL OR jsonb_typeof(p_check) <> 'object' THEN
        RETURN jsonb_build_object('success', false, 'errorCode', 'INVALID_CHECK', 'error', 'اطلاعات چک معتبر نیست.');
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
            RETURN jsonb_build_object('success', false, 'errorCode', 'TENANT_MISMATCH', 'error', 'ثبت چک برای این مستأجر مجاز نیست.');
        END IF;
    ELSIF auth.role() <> 'service_role' THEN
        RETURN jsonb_build_object('success', false, 'errorCode', 'UNAUTHENTICATED', 'error', 'ثبت چک نیازمند احراز هویت است.');
    END IF;

    v_check_id := COALESCE(NULLIF(p_check->>'id', '')::UUID, gen_random_uuid());
    v_check_type := COALESCE(NULLIF(p_check->>'type', ''), 'receivable');
    v_check_status := COALESCE(NULLIF(p_check->>'status', ''), 'pending');
    v_check_number := COALESCE(NULLIF(p_check->>'checkNumber', ''), v_check_id::TEXT);
    v_client_name := NULLIF(p_check->>'clientName', '');
    v_amount := COALESCE(NULLIF(p_check->>'amount', '')::NUMERIC, 0);
    v_due_date := COALESCE(public.habino_to_pg_date(p_check->>'dueDate'), CURRENT_DATE);
    v_issue_date := public.habino_to_pg_date(p_check->>'issueDate');

    IF v_check_type NOT IN ('receivable', 'payable') THEN
        RETURN jsonb_build_object('success', false, 'errorCode', 'INVALID_CHECK_TYPE', 'error', 'نوع چک معتبر نیست.');
    END IF;
    IF v_check_status NOT IN ('pending', 'cleared', 'bounced', 'cancelled') THEN
        RETURN jsonb_build_object('success', false, 'errorCode', 'INVALID_CHECK_STATUS', 'error', 'وضعیت چک معتبر نیست.');
    END IF;
    IF v_amount <= 0 THEN
        RETURN jsonb_build_object('success', false, 'errorCode', 'INVALID_AMOUNT', 'error', 'مبلغ چک نامعتبر است.');
    END IF;

    IF NULLIF(COALESCE(p_check->>'clientId', p_check->>'client_id'), '') IS NOT NULL
       AND COALESCE(p_check->>'clientId', p_check->>'client_id') NOT IN ('null', 'undefined') THEN
        v_client_id := COALESCE(p_check->>'clientId', p_check->>'client_id')::UUID;
    END IF;
    IF v_client_id IS NULL THEN
        RETURN jsonb_build_object(
            'success', false,
            'errorCode', 'RULE_1_MANDATORY_CONTACT_VIOLATION',
            'error', 'ثبت سند بدون انتخاب مخاطب مجاز نیست.'
        );
    END IF;

    IF p_entries IS NULL OR jsonb_typeof(p_entries) <> 'array' OR jsonb_array_length(p_entries) <> 2 THEN
        RETURN jsonb_build_object('success', false, 'errorCode', 'LEDGER_ENTRIES_REQUIRED', 'error', 'ثبت چک مالی بدون دو ردیف دفتر کل مجاز نیست.');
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

    IF v_total_debit <> v_amount
       OR v_total_credit <> v_amount
       OR v_total_debit <> v_total_credit
       OR NOT EXISTS (
           SELECT 1
           FROM jsonb_array_elements(p_entries) AS line(value)
           WHERE line.value->>'accountCode' = CASE WHEN v_check_type = 'receivable' THEN '10202' ELSE '20101' END
             AND COALESCE(NULLIF(line.value->>'debit', '')::NUMERIC, 0) = v_amount
             AND COALESCE(NULLIF(line.value->>'credit', '')::NUMERIC, 0) = 0
       )
       OR NOT EXISTS (
           SELECT 1
           FROM jsonb_array_elements(p_entries) AS line(value)
           WHERE line.value->>'accountCode' = CASE WHEN v_check_type = 'receivable' THEN '10201' ELSE '20102' END
             AND COALESCE(NULLIF(line.value->>'debit', '')::NUMERIC, 0) = 0
             AND COALESCE(NULLIF(line.value->>'credit', '')::NUMERIC, 0) = v_amount
       ) THEN
        RETURN jsonb_build_object('success', false, 'errorCode', 'LEDGER_UNBALANCED', 'error', 'ردیف‌های دفتر کل چک با مبلغ و نوع چک سازگار نیستند.');
    END IF;

    PERFORM pg_advisory_xact_lock(hashtext(v_check_id::TEXT));

    SELECT tenant_id, client_id, type, COALESCE(amount, 0), COALESCE(metadata, '{}'::JSONB)
      INTO v_existing_tenant, v_old_client_id, v_old_type, v_old_amount, v_old_metadata
      FROM public.checks
     WHERE id = v_check_id
     FOR UPDATE;

    IF FOUND AND v_existing_tenant IS DISTINCT FROM p_tenant_id THEN
        RETURN jsonb_build_object('success', false, 'errorCode', 'TENANT_OWNERSHIP_VIOLATION', 'error', 'این چک متعلق به مستأجر دیگری است.');
    END IF;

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

    IF v_old_client_id IS NOT NULL
       AND COALESCE(v_old_metadata->>'_habinoAtomicLedgerRegistered', 'false') = 'true' THEN
        IF v_old_type = 'receivable' THEN
            v_old_balance_delta := -v_old_amount;
        ELSE
            v_old_balance_delta := v_old_amount;
        END IF;
    END IF;
    IF v_check_type = 'receivable' THEN
        v_new_balance_delta := -v_amount;
    ELSE
        v_new_balance_delta := v_amount;
    END IF;

    INSERT INTO public.checks (
        id, tenant_id, check_number, sayad_number, bank_name, branch_name,
        amount, due_date, issue_date, type, status, client_id, client_name,
        drawer_name, account_number, description, invoice_id, version, sync_version,
        created_at, updated_at, metadata
    ) VALUES (
        v_check_id, p_tenant_id, v_check_number,
        NULLIF(p_check->>'sayadNumber', ''),
        COALESCE(NULLIF(p_check->>'bankName', ''), 'بانک'),
        NULLIF(p_check->>'branchName', ''),
        v_amount,
        v_due_date,
        v_issue_date,
        v_check_type, v_check_status, v_client_id, v_client_name,
        v_client_name, NULLIF(p_check->>'accountNumber', ''),
        COALESCE(NULLIF(p_check->>'description', ''), ''),
        NULLIF(COALESCE(p_check->>'invoiceId', p_check->>'invoice_id'), '')::UUID,
        1, 1,
        COALESCE(NULLIF(p_check->>'created_at', '')::TIMESTAMPTZ, NOW()), NOW(),
        COALESCE(p_check->'metadata', '{}'::JSONB) || jsonb_build_object('_habinoAtomicLedgerRegistered', true)
    )
    ON CONFLICT (id) DO UPDATE SET
        check_number = EXCLUDED.check_number,
        sayad_number = EXCLUDED.sayad_number,
        bank_name = EXCLUDED.bank_name,
        branch_name = EXCLUDED.branch_name,
        amount = EXCLUDED.amount,
        due_date = EXCLUDED.due_date,
        issue_date = EXCLUDED.issue_date,
        type = EXCLUDED.type,
        status = EXCLUDED.status,
        client_id = EXCLUDED.client_id,
        client_name = EXCLUDED.client_name,
        drawer_name = EXCLUDED.drawer_name,
        account_number = EXCLUDED.account_number,
        description = EXCLUDED.description,
        invoice_id = EXCLUDED.invoice_id,
        metadata = COALESCE(checks.metadata, '{}'::JSONB) || EXCLUDED.metadata,
        version = COALESCE(checks.version, 1) + 1,
        sync_version = COALESCE(checks.sync_version, 1) + 1,
        updated_at = NOW()
    WHERE checks.tenant_id = p_tenant_id
    RETURNING id INTO v_upsert_affected;

    IF v_upsert_affected IS NULL THEN
        RETURN jsonb_build_object('success', false, 'errorCode', 'TENANT_OWNERSHIP_VIOLATION', 'error', 'مالکیت چک برای مستأجر جاری تأیید نشد.');
    END IF;

    IF v_old_client_id IS NOT NULL AND v_old_client_id <> v_client_id AND v_old_balance_delta <> 0 THEN
        UPDATE public.clients
           SET balance = COALESCE(balance, 0) - v_old_balance_delta,
               version = COALESCE(version, 1) + 1,
               sync_version = COALESCE(sync_version, 1) + 1,
               updated_at = NOW()
         WHERE id = v_old_client_id AND tenant_id = p_tenant_id;
    END IF;
    UPDATE public.clients
       SET balance = COALESCE(balance, 0) + v_new_balance_delta
           - CASE WHEN v_old_client_id = v_client_id THEN v_old_balance_delta ELSE 0 END,
           version = COALESCE(version, 1) + 1,
           sync_version = COALESCE(sync_version, 1) + 1,
           updated_at = NOW()
     WHERE id = v_client_id AND tenant_id = p_tenant_id;

    DELETE FROM public.accounting_entries
     WHERE reference_id = v_check_id::TEXT
       AND tenant_id = p_tenant_id;

    FOR v_entry IN SELECT value FROM jsonb_array_elements(p_entries)
    LOOP
        v_entry_id := COALESCE(NULLIF(v_entry->>'id', '')::UUID, gen_random_uuid());
        v_entry_date := COALESCE(public.habino_to_pg_date(v_entry->>'date'), v_issue_date, CURRENT_DATE);
        INSERT INTO public.accounting_entries (
            id, tenant_id, document_number, date, description, debit, credit,
            amount, debit_account, credit_account, account_code, account_title,
            client_id, client_name, project_tag, reference_id, reference_type,
            metadata, created_at, updated_at
        ) VALUES (
            v_entry_id, p_tenant_id,
            COALESCE(NULLIF(v_entry->>'documentNumber', ''), 'DOC-CHK-' || v_check_number),
            v_entry_date,
            COALESCE(NULLIF(v_entry->>'description', ''), 'ثبت چک شماره ' || v_check_number),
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
            v_check_id::TEXT,
            'CHECK',
            jsonb_build_object('referenceType', 'CHECK', 'checkNumber', v_check_number),
            COALESCE(NULLIF(v_entry->>'created_at', '')::TIMESTAMPTZ, NOW()),
            NOW()
        );
    END LOOP;

    RETURN jsonb_build_object(
        'success', true,
        'checkId', v_check_id,
        'message', 'چک، مانده طرف‌حساب و ردیف‌های دفتر کل به‌صورت اتمیک ثبت شدند.'
    );
EXCEPTION WHEN OTHERS THEN
    RETURN jsonb_build_object(
        'success', false,
        'errorCode', 'DB_TRANSACTION_ROLLBACK',
        'error', 'خطا در ثبت اتمیک چک: ' || SQLERRM
    );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_register_invoice_atomic(JSONB, JSONB, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_register_invoice_atomic(JSONB, JSONB, TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.rpc_register_check_atomic(JSONB, JSONB, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_register_check_atomic(JSONB, JSONB, TEXT) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
