CREATE TABLE IF NOT EXISTS public.warehouse_groups (
  id uuid PRIMARY KEY,
  tenant_id text NOT NULL,
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  parent_id uuid REFERENCES public.warehouse_groups(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, parent_id, name)
);

CREATE TABLE IF NOT EXISTS public.inventory_groups (
  id uuid PRIMARY KEY,
  tenant_id text NOT NULL,
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  parent_id uuid REFERENCES public.inventory_groups(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, parent_id, name)
);

CREATE OR REPLACE FUNCTION public.prevent_inventory_group_cycle()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_parent_exists boolean;
  v_cycle boolean;
BEGIN
  IF NEW.parent_id IS NULL THEN RETURN NEW; END IF;
  IF NEW.parent_id = NEW.id THEN
    RAISE EXCEPTION 'a group cannot be its own parent' USING ERRCODE = '23514';
  END IF;
  EXECUTE format('SELECT EXISTS (SELECT 1 FROM public.%I WHERE id = $1 AND tenant_id = $2)', TG_TABLE_NAME)
    INTO v_parent_exists USING NEW.parent_id, NEW.tenant_id;
  IF NOT v_parent_exists THEN
    RAISE EXCEPTION 'parent group must belong to the same tenant' USING ERRCODE = '23503';
  END IF;
  EXECUTE format(
    'WITH RECURSIVE ancestors(id, parent_id) AS (
       SELECT id, parent_id FROM public.%I WHERE id = $1 AND tenant_id = $2
       UNION ALL
       SELECT parent.id, parent.parent_id
         FROM public.%I parent
         JOIN ancestors child ON parent.id = child.parent_id
        WHERE parent.tenant_id = $2
     )
     SELECT EXISTS (SELECT 1 FROM ancestors WHERE id = $3)',
    TG_TABLE_NAME,
    TG_TABLE_NAME
  ) INTO v_cycle USING NEW.parent_id, NEW.tenant_id, NEW.id;
  IF v_cycle THEN
    RAISE EXCEPTION 'inventory group hierarchy cannot contain a cycle' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS warehouse_groups_prevent_cycle ON public.warehouse_groups;
CREATE TRIGGER warehouse_groups_prevent_cycle
  BEFORE INSERT OR UPDATE OF parent_id, tenant_id ON public.warehouse_groups
  FOR EACH ROW EXECUTE FUNCTION public.prevent_inventory_group_cycle();
DROP TRIGGER IF EXISTS inventory_groups_prevent_cycle ON public.inventory_groups;
CREATE TRIGGER inventory_groups_prevent_cycle
  BEFORE INSERT OR UPDATE OF parent_id, tenant_id ON public.inventory_groups
  FOR EACH ROW EXECUTE FUNCTION public.prevent_inventory_group_cycle();

ALTER TABLE public.warehouse_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.warehouse_groups FORCE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_groups FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS warehouse_groups_tenant_select ON public.warehouse_groups;
CREATE POLICY warehouse_groups_tenant_select ON public.warehouse_groups FOR SELECT TO authenticated
  USING (public.has_tenant_access(tenant_id));
DROP POLICY IF EXISTS warehouse_groups_tenant_insert ON public.warehouse_groups;
CREATE POLICY warehouse_groups_tenant_insert ON public.warehouse_groups FOR INSERT TO authenticated
  WITH CHECK (public.has_tenant_access(tenant_id));
DROP POLICY IF EXISTS warehouse_groups_tenant_update ON public.warehouse_groups;
CREATE POLICY warehouse_groups_tenant_update ON public.warehouse_groups FOR UPDATE TO authenticated
  USING (public.has_tenant_access(tenant_id)) WITH CHECK (public.has_tenant_access(tenant_id));
DROP POLICY IF EXISTS warehouse_groups_tenant_delete ON public.warehouse_groups;
CREATE POLICY warehouse_groups_tenant_delete ON public.warehouse_groups FOR DELETE TO authenticated
  USING (public.has_tenant_access(tenant_id));
DROP POLICY IF EXISTS inventory_groups_tenant_select ON public.inventory_groups;
CREATE POLICY inventory_groups_tenant_select ON public.inventory_groups FOR SELECT TO authenticated
  USING (public.has_tenant_access(tenant_id));
DROP POLICY IF EXISTS inventory_groups_tenant_insert ON public.inventory_groups;
CREATE POLICY inventory_groups_tenant_insert ON public.inventory_groups FOR INSERT TO authenticated
  WITH CHECK (public.has_tenant_access(tenant_id));
DROP POLICY IF EXISTS inventory_groups_tenant_update ON public.inventory_groups;
CREATE POLICY inventory_groups_tenant_update ON public.inventory_groups FOR UPDATE TO authenticated
  USING (public.has_tenant_access(tenant_id)) WITH CHECK (public.has_tenant_access(tenant_id));
DROP POLICY IF EXISTS inventory_groups_tenant_delete ON public.inventory_groups;
CREATE POLICY inventory_groups_tenant_delete ON public.inventory_groups FOR DELETE TO authenticated
  USING (public.has_tenant_access(tenant_id));
GRANT SELECT, INSERT, UPDATE, DELETE ON public.warehouse_groups, public.inventory_groups TO authenticated;
GRANT ALL ON public.warehouse_groups, public.inventory_groups TO service_role;

CREATE OR REPLACE FUNCTION public.validate_inventory_item_group_tenant()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_group_id uuid;
BEGIN
  v_group_id := NULLIF(to_jsonb(NEW)->'metadata'->>'inventoryGroupId', '')::uuid;
  IF v_group_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.inventory_groups g
    WHERE g.id = v_group_id AND g.tenant_id = to_jsonb(NEW)->>'tenant_id'
  ) THEN
    RAISE EXCEPTION 'inventory group must belong to the same tenant' USING ERRCODE = '23503';
  END IF;
  RETURN NEW;
END;
$$;
DO $$
BEGIN
  IF to_regclass('public.inventory_items') IS NOT NULL THEN
    EXECUTE 'DROP TRIGGER IF EXISTS inventory_items_validate_group_tenant ON public.inventory_items';
    EXECUTE 'CREATE TRIGGER inventory_items_validate_group_tenant
      BEFORE INSERT OR UPDATE OF metadata, tenant_id ON public.inventory_items
      FOR EACH ROW EXECUTE FUNCTION public.validate_inventory_item_group_tenant()';
  END IF;
END;
$$;

CREATE TABLE IF NOT EXISTS public.warehouses (
  id uuid PRIMARY KEY,
  tenant_id text NOT NULL,
  name text NOT NULL,
  is_default boolean NOT NULL DEFAULT false,
  stock_by_item jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(stock_by_item) = 'object'),
  group_id uuid REFERENCES public.warehouse_groups(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT warehouses_tenant_id_unique UNIQUE (tenant_id, id),
  CONSTRAINT warehouses_tenant_name_unique UNIQUE (tenant_id, name)
);

ALTER TABLE public.warehouses
  ADD COLUMN IF NOT EXISTS group_id uuid REFERENCES public.warehouse_groups(id) ON DELETE RESTRICT;

CREATE UNIQUE INDEX IF NOT EXISTS warehouse_groups_unique_root_name_idx
  ON public.warehouse_groups (tenant_id, lower(name))
  WHERE parent_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS inventory_groups_unique_root_name_idx
  ON public.inventory_groups (tenant_id, lower(name))
  WHERE parent_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS warehouses_one_default_per_tenant_idx
  ON public.warehouses (tenant_id)
  WHERE is_default;

DO $$
BEGIN
  IF to_regclass('public.inventory_items') IS NOT NULL THEN
    EXECUTE $backfill$
      INSERT INTO public.warehouses (id, tenant_id, name, is_default, stock_by_item)
      SELECT gen_random_uuid(),
             i.tenant_id::text,
             'انبار اصلی',
             true,
             jsonb_object_agg(i.id::text, to_jsonb(stock.quantity))
        FROM public.inventory_items i
        CROSS JOIN LATERAL (
          SELECT COALESCE(
            NULLIF(to_jsonb(i)->>'stock_quantity', '')::numeric,
            NULLIF(to_jsonb(i)->>'stock', '')::numeric,
            NULLIF(to_jsonb(i)->'metadata'->>'stock', '')::numeric,
            0
          ) AS quantity
        ) stock
       WHERE i.tenant_id IS NOT NULL
       GROUP BY i.tenant_id::text
      ON CONFLICT (tenant_id, name) DO NOTHING
    $backfill$;
  END IF;
END;
$$;

ALTER TABLE public.warehouses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.warehouses FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS warehouses_tenant_select ON public.warehouses;
CREATE POLICY warehouses_tenant_select
  ON public.warehouses FOR SELECT TO authenticated
  USING (public.has_tenant_access(tenant_id));

DROP POLICY IF EXISTS warehouses_tenant_insert ON public.warehouses;
CREATE POLICY warehouses_tenant_insert
  ON public.warehouses FOR INSERT TO authenticated
  WITH CHECK (public.has_tenant_access(tenant_id));

DROP POLICY IF EXISTS warehouses_tenant_update ON public.warehouses;
CREATE POLICY warehouses_tenant_update
  ON public.warehouses FOR UPDATE TO authenticated
  USING (public.has_tenant_access(tenant_id))
  WITH CHECK (public.has_tenant_access(tenant_id));

DROP POLICY IF EXISTS warehouses_tenant_delete ON public.warehouses;
CREATE POLICY warehouses_tenant_delete
  ON public.warehouses FOR DELETE TO authenticated
  USING (public.has_tenant_access(tenant_id));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.warehouses TO authenticated;
GRANT ALL ON public.warehouses TO service_role;

CREATE OR REPLACE FUNCTION public.validate_warehouse_group_tenant()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.group_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.warehouse_groups g
    WHERE g.id = NEW.group_id AND g.tenant_id = NEW.tenant_id
  ) THEN
    RAISE EXCEPTION 'warehouse group must belong to the same tenant' USING ERRCODE = '23503';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS warehouses_validate_group_tenant ON public.warehouses;
CREATE TRIGGER warehouses_validate_group_tenant
  BEFORE INSERT OR UPDATE OF group_id, tenant_id ON public.warehouses
  FOR EACH ROW EXECUTE FUNCTION public.validate_warehouse_group_tenant();

CREATE TABLE IF NOT EXISTS public.warehouse_inventory_operations (
  id uuid PRIMARY KEY,
  tenant_id text NOT NULL,
  operation_type text NOT NULL CHECK (operation_type IN ('count', 'transfer')),
  operation_payload jsonb NOT NULL,
  created_by uuid NOT NULL DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id)
);

ALTER TABLE public.warehouse_inventory_operations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.warehouse_inventory_operations FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS warehouse_inventory_operations_tenant_select ON public.warehouse_inventory_operations;
CREATE POLICY warehouse_inventory_operations_tenant_select
  ON public.warehouse_inventory_operations FOR SELECT TO authenticated
  USING (public.has_tenant_access(tenant_id));
GRANT SELECT ON public.warehouse_inventory_operations TO authenticated;
DROP POLICY IF EXISTS warehouse_inventory_operations_tenant_insert ON public.warehouse_inventory_operations;
CREATE POLICY warehouse_inventory_operations_tenant_insert
  ON public.warehouse_inventory_operations FOR INSERT TO authenticated
  WITH CHECK (public.has_tenant_access(tenant_id) AND created_by = auth.uid());
GRANT INSERT ON public.warehouse_inventory_operations TO authenticated;
GRANT ALL ON public.warehouse_inventory_operations TO service_role;

CREATE OR REPLACE FUNCTION public.rpc_apply_warehouse_inventory_operation(
  p_operation_id uuid,
  p_tenant_id text,
  p_operation jsonb,
  p_entries jsonb DEFAULT '[]'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_kind text := p_operation->>'kind';
  v_item_id uuid;
  v_item_json jsonb;
  v_unit_cost numeric(18, 4);
  v_stock_column text;
  v_set_clause text := '';
  v_total_stock numeric(18, 4);
  v_old_quantity numeric(18, 4);
  v_new_quantity numeric(18, 4);
  v_delta numeric(18, 4);
  v_amount numeric(18, 2);
  v_source_id uuid;
  v_target_id uuid;
  v_warehouse_id uuid;
  v_source_stock jsonb;
  v_target_stock jsonb;
  v_warehouse jsonb;
  v_entry jsonb;
  v_debit_code text;
  v_credit_code text;
  v_expected_amount numeric(18, 2);
  v_entry_count integer := 0;
  v_user_role text;
  v_now timestamptz := now();
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_tenant_access(p_tenant_id) THEN
    RAISE EXCEPTION 'tenant access denied' USING ERRCODE = '42501';
  END IF;
  IF auth.jwt()->'app_metadata'->>'role' = 'super_admin' THEN
    RAISE EXCEPTION 'platform administrators cannot post tenant warehouse operations' USING ERRCODE = '42501';
  END IF;
  SELECT tu.role INTO v_user_role
    FROM public.tenant_users tu
   WHERE tu.id::text = auth.uid()::text
     AND tu.tenant_id::text = p_tenant_id
     AND tu.status = 'active';
  IF v_user_role IS NULL
     OR (v_kind = 'count' AND v_user_role NOT IN ('tenant_owner', 'tenant_accountant'))
     OR (v_kind = 'transfer' AND v_user_role NOT IN ('tenant_owner', 'tenant_accountant', 'tenant_inventory')) THEN
    RAISE EXCEPTION 'tenant role cannot post this warehouse operation' USING ERRCODE = '42501';
  END IF;
  IF p_operation_id IS NULL OR p_operation->>'id' IS DISTINCT FROM p_operation_id::text THEN
    RAISE EXCEPTION 'operation id mismatch' USING ERRCODE = '22023';
  END IF;
  IF v_kind NOT IN ('count', 'transfer') THEN
    RAISE EXCEPTION 'unsupported warehouse operation' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_tenant_id || ':' || p_operation_id::text, 0));
  IF EXISTS (
    SELECT 1 FROM public.warehouse_inventory_operations
    WHERE tenant_id = p_tenant_id AND id = p_operation_id
  ) THEN
    RETURN jsonb_build_object('success', true, 'duplicate', true);
  END IF;

  IF jsonb_typeof(p_operation->'warehouses') <> 'array' THEN
    RAISE EXCEPTION 'warehouse references are required' USING ERRCODE = '22023';
  END IF;
  FOR v_warehouse IN SELECT value FROM jsonb_array_elements(p_operation->'warehouses')
  LOOP
    INSERT INTO public.warehouses (id, tenant_id, name, is_default, stock_by_item, group_id)
    VALUES (
      (v_warehouse->>'id')::uuid,
      p_tenant_id,
      btrim(v_warehouse->>'name'),
      COALESCE((v_warehouse->>'isDefault')::boolean, false),
      COALESCE(v_warehouse->'stockByItem', '{}'::jsonb),
      NULLIF(v_warehouse->>'groupId', '')::uuid
    )
    ON CONFLICT (tenant_id, id) DO NOTHING;
  END LOOP;

  v_item_id := (p_operation->>'itemId')::uuid;
  SELECT to_jsonb(i)
    INTO v_item_json
    FROM public.inventory_items i
   WHERE i.id = v_item_id
     AND i.tenant_id::text = p_tenant_id
   FOR UPDATE;
  IF v_item_json IS NULL THEN
    RAISE EXCEPTION 'inventory item not found for tenant' USING ERRCODE = '23503';
  END IF;
  v_unit_cost := COALESCE(
    NULLIF(v_item_json->>'buy_price', '')::numeric,
    NULLIF(v_item_json->>'buyPrice', '')::numeric,
    NULLIF(v_item_json->'metadata'->>'buyPrice', '')::numeric,
    0
  );
  IF v_unit_cost <= 0 THEN
    RAISE EXCEPTION 'inventory item has no valid purchase cost' USING ERRCODE = '22023';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.clients c
    WHERE c.id::text = p_operation->>'counterpartyId'
      AND c.tenant_id::text = p_tenant_id
  ) THEN
    RAISE EXCEPTION 'counterparty not found for tenant' USING ERRCODE = '23503';
  END IF;

  IF v_kind = 'count' THEN
    v_warehouse_id := (p_operation->>'warehouseId')::uuid;
    v_new_quantity := (p_operation->>'countedQuantity')::numeric;
    IF v_new_quantity < 0 OR v_new_quantity IS NULL THEN
      RAISE EXCEPTION 'counted quantity must be nonnegative' USING ERRCODE = '22023';
    END IF;
    SELECT stock_by_item INTO v_source_stock
      FROM public.warehouses
     WHERE id = v_warehouse_id AND tenant_id = p_tenant_id
     FOR UPDATE;
    IF v_source_stock IS NULL THEN
      RAISE EXCEPTION 'warehouse not found for tenant' USING ERRCODE = '23503';
    END IF;
    v_old_quantity := COALESCE(NULLIF(v_source_stock->>v_item_id::text, '')::numeric, 0);
    v_delta := v_new_quantity - v_old_quantity;
    UPDATE public.warehouses
       SET stock_by_item = jsonb_set(stock_by_item, ARRAY[v_item_id::text], to_jsonb(v_new_quantity), true),
           updated_at = v_now
     WHERE id = v_warehouse_id AND tenant_id = p_tenant_id;
  ELSE
    v_source_id := (p_operation->>'sourceWarehouseId')::uuid;
    v_target_id := (p_operation->>'targetWarehouseId')::uuid;
    v_new_quantity := (p_operation->>'quantity')::numeric;
    IF v_source_id = v_target_id OR v_new_quantity <= 0 OR v_new_quantity IS NULL THEN
      RAISE EXCEPTION 'invalid transfer source, target or quantity' USING ERRCODE = '22023';
    END IF;
    PERFORM 1 FROM public.warehouses
     WHERE tenant_id = p_tenant_id AND id IN (v_source_id, v_target_id)
     ORDER BY id FOR UPDATE;
    SELECT stock_by_item INTO v_source_stock FROM public.warehouses
     WHERE id = v_source_id AND tenant_id = p_tenant_id;
    SELECT stock_by_item INTO v_target_stock FROM public.warehouses
     WHERE id = v_target_id AND tenant_id = p_tenant_id;
    IF v_source_stock IS NULL OR v_target_stock IS NULL THEN
      RAISE EXCEPTION 'transfer warehouse not found for tenant' USING ERRCODE = '23503';
    END IF;
    v_old_quantity := COALESCE(NULLIF(v_source_stock->>v_item_id::text, '')::numeric, 0);
    IF v_old_quantity < v_new_quantity THEN
      RAISE EXCEPTION 'source warehouse stock is insufficient' USING ERRCODE = '22023';
    END IF;
    v_delta := 0;
    UPDATE public.warehouses
       SET stock_by_item = jsonb_set(stock_by_item, ARRAY[v_item_id::text], to_jsonb(v_old_quantity - v_new_quantity), true),
           updated_at = v_now
     WHERE id = v_source_id AND tenant_id = p_tenant_id;
    UPDATE public.warehouses
       SET stock_by_item = jsonb_set(
         stock_by_item,
         ARRAY[v_item_id::text],
         to_jsonb(COALESCE(NULLIF(v_target_stock->>v_item_id::text, '')::numeric, 0) + v_new_quantity),
         true
       ),
       updated_at = v_now
     WHERE id = v_target_id AND tenant_id = p_tenant_id;
  END IF;

  SELECT COALESCE(SUM(NULLIF(stock.stock_value, '')::numeric), 0)
    INTO v_total_stock
    FROM public.warehouses w
    CROSS JOIN LATERAL jsonb_each_text(w.stock_by_item) AS stock(item_id, stock_value)
   WHERE w.tenant_id = p_tenant_id AND stock.item_id = v_item_id::text;

  IF v_kind = 'count' AND abs(v_delta) > 0.000001 THEN
    v_amount := round(abs(v_delta * v_unit_cost), 2);
    v_debit_code := CASE WHEN v_delta < 0 THEN '50101' ELSE '10301' END;
    v_credit_code := CASE WHEN v_delta < 0 THEN '10301' ELSE '40101' END;
    IF jsonb_typeof(p_entries) <> 'array' OR jsonb_array_length(p_entries) <> 2 THEN
      RAISE EXCEPTION 'balanced inventory adjustment entries are required' USING ERRCODE = '22023';
    END IF;
    FOR v_entry IN SELECT value FROM jsonb_array_elements(p_entries)
    LOOP
      v_entry_count := v_entry_count + 1;
      IF v_entry->>'documentNumber' IS DISTINCT FROM p_operation->>'documentNumber'
         OR v_entry->>'clientId' IS DISTINCT FROM p_operation->>'counterpartyId'
         OR round(COALESCE((v_entry->>'debit')::numeric, 0), 2) +
            round(COALESCE((v_entry->>'credit')::numeric, 0), 2) <> v_amount THEN
        RAISE EXCEPTION 'inventory adjustment entry does not match the operation' USING ERRCODE = '22023';
      END IF;
      IF (v_entry_count = 1 AND (
            round(COALESCE((v_entry->>'debit')::numeric, 0), 2) <> v_amount OR
            round(COALESCE((v_entry->>'credit')::numeric, 0), 2) <> 0
          ))
         OR (v_entry_count = 2 AND (
            round(COALESCE((v_entry->>'debit')::numeric, 0), 2) <> 0 OR
            round(COALESCE((v_entry->>'credit')::numeric, 0), 2) <> v_amount
          )) THEN
        RAISE EXCEPTION 'inventory adjustment debit/credit side mismatch' USING ERRCODE = '22023';
      END IF;
      IF (v_entry_count = 1 AND v_entry->>'accountCode' IS DISTINCT FROM v_debit_code)
         OR (v_entry_count = 2 AND v_entry->>'accountCode' IS DISTINCT FROM v_credit_code) THEN
        RAISE EXCEPTION 'inventory adjustment account mismatch' USING ERRCODE = '22023';
      END IF;
      INSERT INTO public.accounting_entries (
        id, tenant_id, document_number, date, description, debit, credit, amount,
        debit_account, credit_account, account_code, account_title, client_id,
        reference_id, reference_type, metadata, created_at, updated_at
      ) VALUES (
        (v_entry->>'id')::uuid,
        p_tenant_id,
        p_operation->>'documentNumber',
        p_operation->>'date',
        COALESCE(p_operation->>'description', 'تعدیل صورت‌جلسه انبارگردانی'),
        COALESCE((v_entry->>'debit')::numeric, 0),
        COALESCE((v_entry->>'credit')::numeric, 0),
        v_amount,
        CASE WHEN COALESCE((v_entry->>'debit')::numeric, 0) > 0 THEN v_entry->>'accountTitle' ELSE 'سایر حساب‌ها' END,
        CASE WHEN COALESCE((v_entry->>'credit')::numeric, 0) > 0 THEN v_entry->>'accountTitle' ELSE 'سایر حساب‌ها' END,
        v_entry->>'accountCode',
        v_entry->>'accountTitle',
        (p_operation->>'counterpartyId')::uuid,
        p_operation_id::text,
        'WAREHOUSE_COUNT',
        jsonb_build_object('warehouseOperationId', p_operation_id, 'referenceType', 'WAREHOUSE_COUNT'),
        v_now,
        v_now
      ) ON CONFLICT (id) DO NOTHING;
    END LOOP;
    IF abs(
      COALESCE((p_entries->0->>'debit')::numeric, 0) +
      COALESCE((p_entries->1->>'debit')::numeric, 0) -
      COALESCE((p_entries->0->>'credit')::numeric, 0) -
      COALESCE((p_entries->1->>'credit')::numeric, 0)
    ) > 0.01 THEN
      RAISE EXCEPTION 'inventory adjustment journal is unbalanced' USING ERRCODE = '22023';
    END IF;
  ELSIF jsonb_typeof(p_entries) = 'array' AND jsonb_array_length(p_entries) > 0 THEN
    RAISE EXCEPTION 'transfer operations cannot post financial entries' USING ERRCODE = '22023';
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'inventory_items' AND column_name = 'stock_quantity') THEN
    v_stock_column := 'stock_quantity';
  ELSIF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'inventory_items' AND column_name = 'stock') THEN
    v_stock_column := 'stock';
  ELSE
    RAISE EXCEPTION 'inventory stock column is unavailable' USING ERRCODE = '42703';
  END IF;
  v_set_clause := format('%I = $1', v_stock_column);
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'inventory_items' AND column_name = 'metadata') THEN
    v_set_clause := v_set_clause || ', metadata = COALESCE(metadata, ''{}''::jsonb) || jsonb_build_object(''stock'', $1, ''stockUpdatedAt'', $4)';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'inventory_items' AND column_name = 'updated_at') THEN
    v_set_clause := v_set_clause || ', updated_at = $4';
  END IF;
  EXECUTE format('UPDATE public.inventory_items SET %s WHERE id = $2 AND tenant_id::text = $3', v_set_clause)
    USING v_total_stock, v_item_id, p_tenant_id, v_now;

  INSERT INTO public.warehouse_inventory_operations (id, tenant_id, operation_type, operation_payload)
  VALUES (p_operation_id, p_tenant_id, v_kind, p_operation);
  RETURN jsonb_build_object('success', true, 'operationId', p_operation_id, 'totalStock', v_total_stock);
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_apply_warehouse_inventory_operation(UUID, TEXT, JSONB, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_apply_warehouse_inventory_operation(UUID, TEXT, JSONB, JSONB) TO authenticated;

CREATE TABLE IF NOT EXISTS public.document_notes (
  id uuid PRIMARY KEY,
  tenant_id text NOT NULL,
  document_type text NOT NULL CHECK (document_type IN ('invoice', 'accounting_entry')),
  document_id text NOT NULL CHECK (length(btrim(document_id)) BETWEEN 1 AND 200),
  author_id uuid NOT NULL DEFAULT auth.uid(),
  author_name text NOT NULL,
  body text NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 4000),
  mentions uuid[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS document_notes_tenant_document_created_idx
  ON public.document_notes (tenant_id, document_type, document_id, created_at);

CREATE INDEX IF NOT EXISTS document_notes_mentions_gin_idx
  ON public.document_notes USING gin (mentions);

ALTER TABLE public.document_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.document_notes FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS document_notes_tenant_select ON public.document_notes;
CREATE POLICY document_notes_tenant_select
  ON public.document_notes FOR SELECT TO authenticated
  USING (public.has_tenant_access(tenant_id));

DROP POLICY IF EXISTS document_notes_tenant_insert ON public.document_notes;
CREATE POLICY document_notes_tenant_insert
  ON public.document_notes FOR INSERT TO authenticated
  WITH CHECK (
    public.has_tenant_access(tenant_id)
    AND author_id = auth.uid()
  );

REVOKE UPDATE, DELETE ON public.document_notes FROM authenticated;
GRANT SELECT, INSERT ON public.document_notes TO authenticated;
GRANT ALL ON public.document_notes TO service_role;
