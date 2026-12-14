-- =========================================================================
-- Oeco Start — Migration 044: Acerto de Comissões (Lei 13.352) + Ficha Técnica
-- =========================================================================
-- Rodar inteira no Supabase Dashboard → SQL Editor. É idempotente
-- (pode ser executada mais de uma vez sem erro).
-- =========================================================================

-- 1. CONFIGURAÇÕES DE COMISSÃO POR EMPRESA
--    Taxas da maquininha + regras de rateio escolhidas pelo salão.
CREATE TABLE IF NOT EXISTS beauty_commission_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL UNIQUE REFERENCES companies(id) ON DELETE CASCADE,

  -- Taxas (MDR) em % por forma de pagamento
  debit_fee_pct NUMERIC(5,2) NOT NULL DEFAULT 0.00 CHECK (debit_fee_pct BETWEEN 0 AND 100),
  credit_fee_pct NUMERIC(5,2) NOT NULL DEFAULT 0.00 CHECK (credit_fee_pct BETWEEN 0 AND 100),
  credit_installment_fee_pct NUMERIC(5,2) NOT NULL DEFAULT 0.00 CHECK (credit_installment_fee_pct BETWEEN 0 AND 100),
  pix_fee_pct NUMERIC(5,2) NOT NULL DEFAULT 0.00 CHECK (pix_fee_pct BETWEEN 0 AND 100),

  -- Regras de rateio
  --   discount_policy:      'proportional' = profissional divide o desconto da comanda | 'salon_absorbs' = salão absorve
  --   card_fee_policy:      'proportional' = taxa sobre a cota do profissional | 'full' = taxa sobre o valor inteiro do serviço
  --   material_cost_policy: 'proportional' = custo dos insumos × % comissão | 'full' = custo integral para o profissional
  discount_policy TEXT NOT NULL DEFAULT 'proportional' CHECK (discount_policy IN ('proportional', 'salon_absorbs')),
  card_fee_policy TEXT NOT NULL DEFAULT 'proportional' CHECK (card_fee_policy IN ('proportional', 'full')),
  material_cost_policy TEXT NOT NULL DEFAULT 'proportional' CHECK (material_cost_policy IN ('proportional', 'full')),

  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- 2. FICHA TÉCNICA: insumos de estoque gastos em cada serviço
CREATE TABLE IF NOT EXISTS beauty_service_materials (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  service_id UUID NOT NULL REFERENCES beauty_services(id) ON DELETE CASCADE,
  inventory_item_id UUID NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
  quantity NUMERIC(12,3) NOT NULL CHECK (quantity > 0), -- na unidade de estoque do item
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  CONSTRAINT unique_beauty_service_material UNIQUE (service_id, inventory_item_id)
);

CREATE INDEX IF NOT EXISTS idx_beauty_service_materials_service ON beauty_service_materials(service_id);

-- 3. INSUMOS EFETIVAMENTE GASTOS EM CADA SERVIÇO DA COMANDA
--    Copiados da ficha técnica ao lançar o serviço; quantidade ajustável enquanto a comanda está aberta.
--    unit_cost / total_cost são gravados no fechamento (custo médio do estoque naquele momento).
CREATE TABLE IF NOT EXISTS beauty_order_item_materials (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  order_item_id UUID NOT NULL REFERENCES beauty_order_items(id) ON DELETE CASCADE,
  inventory_item_id UUID REFERENCES inventory_items(id) ON DELETE SET NULL,
  item_name TEXT NOT NULL,
  unit TEXT NOT NULL DEFAULT 'un',
  quantity NUMERIC(12,3) NOT NULL CHECK (quantity >= 0),
  unit_cost NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  total_cost NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  inventory_transaction_id UUID REFERENCES inventory_transactions(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_beauty_order_item_materials_item ON beauty_order_item_materials(order_item_id);

-- 4. PARCELAS NA COMANDA (define a taxa de crédito à vista x parcelado)
ALTER TABLE beauty_orders ADD COLUMN IF NOT EXISTS installments INTEGER NOT NULL DEFAULT 1;

-- 5. CUSTO DE INSUMOS + "FOTO" DO ACERTO EM CADA ITEM
ALTER TABLE beauty_order_items ADD COLUMN IF NOT EXISTS material_cost NUMERIC(12,2) NOT NULL DEFAULT 0.00;
ALTER TABLE beauty_order_items ADD COLUMN IF NOT EXISTS settled_discount_share NUMERIC(12,2);
ALTER TABLE beauty_order_items ADD COLUMN IF NOT EXISTS settled_card_fee NUMERIC(12,2);
ALTER TABLE beauty_order_items ADD COLUMN IF NOT EXISTS settled_material_cost NUMERIC(12,2);
ALTER TABLE beauty_order_items ADD COLUMN IF NOT EXISTS settled_net_amount NUMERIC(12,2);

-- 6. ACERTOS DE COMISSÃO FECHADOS
CREATE TABLE IF NOT EXISTS beauty_commission_settlements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  professional_id UUID NOT NULL REFERENCES beauty_professionals(id) ON DELETE RESTRICT,
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,

  items_count INTEGER NOT NULL DEFAULT 0,
  total_services_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00, -- valor faturado nos serviços do profissional
  total_gross NUMERIC(12,2) NOT NULL DEFAULT 0.00,           -- comissão bruta
  total_discount_share NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  total_card_fees NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  total_material_costs NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  total_adjustments NUMERIC(12,2) NOT NULL DEFAULT 0.00,     -- soma dos ajustes manuais (negativo = desconto)
  total_net NUMERIC(12,2) NOT NULL DEFAULT 0.00,             -- valor a repassar

  adjustments JSONB NOT NULL DEFAULT '[]'::jsonb,            -- [{ "description": "...", "amount": -50.00 }]
  policies JSONB NOT NULL DEFAULT '{}'::jsonb,               -- regras e taxas vigentes no fechamento

  payable_id UUID REFERENCES payables(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'closed' CHECK (status IN ('closed', 'canceled')),
  notes TEXT,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  canceled_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),

  CONSTRAINT valid_settlement_period CHECK (period_end >= period_start)
);

CREATE INDEX IF NOT EXISTS idx_beauty_settlements_company ON beauty_commission_settlements(company_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_beauty_settlements_prof ON beauty_commission_settlements(professional_id);
CREATE INDEX IF NOT EXISTS idx_beauty_order_items_settlement_id ON beauty_order_items(settlement_id);

-- Chave estrangeira do item para o acerto (a coluna já existia desde a migration 042)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'beauty_order_items_settlement_fk'
  ) THEN
    ALTER TABLE beauty_order_items
      ADD CONSTRAINT beauty_order_items_settlement_fk
      FOREIGN KEY (settlement_id) REFERENCES beauty_commission_settlements(id) ON DELETE SET NULL;
  END IF;
END $$;

-- 7. ROW LEVEL SECURITY (RLS)
ALTER TABLE beauty_commission_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE beauty_service_materials ENABLE ROW LEVEL SECURITY;
ALTER TABLE beauty_order_item_materials ENABLE ROW LEVEL SECURITY;
ALTER TABLE beauty_commission_settlements ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "beauty_commission_settings_access_policy" ON beauty_commission_settings;
CREATE POLICY "beauty_commission_settings_access_policy" ON beauty_commission_settings
  FOR ALL USING (has_company_access(auth.uid(), company_id));

DROP POLICY IF EXISTS "beauty_service_materials_access_policy" ON beauty_service_materials;
CREATE POLICY "beauty_service_materials_access_policy" ON beauty_service_materials
  FOR ALL USING (has_company_access(auth.uid(), company_id));

DROP POLICY IF EXISTS "beauty_order_item_materials_access_policy" ON beauty_order_item_materials;
CREATE POLICY "beauty_order_item_materials_access_policy" ON beauty_order_item_materials
  FOR ALL USING (has_company_access(auth.uid(), company_id));

DROP POLICY IF EXISTS "beauty_commission_settlements_access_policy" ON beauty_commission_settlements;
CREATE POLICY "beauty_commission_settlements_access_policy" ON beauty_commission_settlements
  FOR ALL USING (has_company_access(auth.uid(), company_id));

-- 8. RPC: close_commission_settlement
--    Fecha o acerto numa única transação: trava os itens, confere que ainda estão pendentes,
--    cria o acerto e a conta a pagar e marca os itens como 'settled'.
--    Roda com a permissão do usuário logado (SECURITY INVOKER), então o RLS continua valendo.
--    p_items:       [{ "id": uuid, "discount_share": n, "card_fee": n, "material_cost": n }]
--    p_adjustments: [{ "description": text, "amount": n }]  (negativo = desconto, positivo = acréscimo)
CREATE OR REPLACE FUNCTION close_commission_settlement(
  p_company_id UUID,
  p_professional_id UUID,
  p_period_start DATE,
  p_period_end DATE,
  p_items JSONB,
  p_adjustments JSONB DEFAULT '[]'::jsonb,
  p_policies JSONB DEFAULT '{}'::jsonb,
  p_due_date DATE DEFAULT CURRENT_DATE,
  p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_prof RECORD;
  v_item_ids UUID[];
  v_requested INTEGER;
  v_valid INTEGER;
  v_settlement_id UUID;
  v_payable_id UUID;
  v_total_services NUMERIC(12,2);
  v_total_gross NUMERIC(12,2);
  v_total_discount NUMERIC(12,2);
  v_total_fees NUMERIC(12,2);
  v_total_materials NUMERIC(12,2);
  v_total_adjust NUMERIC(12,2);
  v_total_net NUMERIC(12,2);
  v_period_label TEXT;
BEGIN
  IF NOT has_company_access(auth.uid(), p_company_id) THEN
    RAISE EXCEPTION 'SEM_ACESSO_EMPRESA';
  END IF;

  IF p_period_end < p_period_start THEN
    RAISE EXCEPTION 'PERIODO_INVALIDO';
  END IF;

  SELECT id, name, pix_key INTO v_prof
  FROM beauty_professionals
  WHERE id = p_professional_id AND company_id = p_company_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'PROFISSIONAL_NAO_ENCONTRADO';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'NENHUM_ITEM_SELECIONADO';
  END IF;

  SELECT array_agg(DISTINCT x.id), count(*)
    INTO v_item_ids, v_requested
  FROM jsonb_to_recordset(p_items) AS x(id UUID);

  IF v_item_ids IS NULL OR array_length(v_item_ids, 1) <> v_requested THEN
    RAISE EXCEPTION 'ITENS_DUPLICADOS';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(p_items) AS x(id UUID, discount_share NUMERIC, card_fee NUMERIC, material_cost NUMERIC)
    WHERE COALESCE(x.discount_share, 0) < 0
       OR COALESCE(x.card_fee, 0) < 0
       OR COALESCE(x.material_cost, 0) < 0
  ) THEN
    RAISE EXCEPTION 'DESCONTOS_INVALIDOS';
  END IF;

  -- Trava os itens: duas pessoas não conseguem acertar a mesma comissão ao mesmo tempo
  PERFORM 1 FROM beauty_order_items WHERE id = ANY(v_item_ids) FOR UPDATE;

  SELECT count(*) INTO v_valid
  FROM beauty_order_items i
  JOIN beauty_orders o ON o.id = i.order_id
  WHERE i.id = ANY(v_item_ids)
    AND i.company_id = p_company_id
    AND i.professional_id = p_professional_id
    AND i.item_type = 'service'
    AND i.settlement_status = 'pending'
    AND o.status = 'closed';

  IF v_valid <> v_requested THEN
    RAISE EXCEPTION 'ITENS_INVALIDOS_OU_JA_ACERTADOS';
  END IF;

  -- Totais (comissão bruta vem do banco; descontos vêm do cálculo da tela)
  SELECT
    COALESCE(SUM(i.subtotal), 0),
    COALESCE(SUM(i.professional_amount), 0),
    COALESCE(SUM(ROUND(COALESCE(x.discount_share, 0), 2)), 0),
    COALESCE(SUM(ROUND(COALESCE(x.card_fee, 0), 2)), 0),
    COALESCE(SUM(ROUND(COALESCE(x.material_cost, 0), 2)), 0)
  INTO v_total_services, v_total_gross, v_total_discount, v_total_fees, v_total_materials
  FROM beauty_order_items i
  JOIN jsonb_to_recordset(p_items) AS x(id UUID, discount_share NUMERIC, card_fee NUMERIC, material_cost NUMERIC)
    ON x.id = i.id;

  SELECT COALESCE(SUM(ROUND((a ->> 'amount')::NUMERIC, 2)), 0)
    INTO v_total_adjust
  FROM jsonb_array_elements(COALESCE(p_adjustments, '[]'::jsonb)) AS a;

  v_total_net := v_total_gross - v_total_discount - v_total_fees - v_total_materials + v_total_adjust;

  IF v_total_net < 0 THEN
    RAISE EXCEPTION 'VALOR_LIQUIDO_NEGATIVO';
  END IF;

  v_period_label := to_char(p_period_start, 'DD/MM/YYYY') || ' a ' || to_char(p_period_end, 'DD/MM/YYYY');

  -- Conta a pagar do repasse (só se houver valor a repassar)
  IF v_total_net > 0 THEN
    INSERT INTO payables (
      company_id,
      supplier_name,
      description,
      amount,
      due_date,
      month_ref,
      status,
      barcode_or_pix,
      notes,
      is_active,
      user_id
    ) VALUES (
      p_company_id,
      v_prof.name,
      'Repasse comissão ' || v_prof.name || ' - ' || v_period_label,
      v_total_net,
      p_due_date,
      to_char(p_due_date, 'YYYY-MM'),
      'open',
      v_prof.pix_key,
      p_notes,
      true,
      auth.uid()
    )
    RETURNING id INTO v_payable_id;
  END IF;

  INSERT INTO beauty_commission_settlements (
    company_id,
    professional_id,
    period_start,
    period_end,
    items_count,
    total_services_amount,
    total_gross,
    total_discount_share,
    total_card_fees,
    total_material_costs,
    total_adjustments,
    total_net,
    adjustments,
    policies,
    payable_id,
    status,
    notes,
    created_by
  ) VALUES (
    p_company_id,
    p_professional_id,
    p_period_start,
    p_period_end,
    v_requested,
    v_total_services,
    v_total_gross,
    v_total_discount,
    v_total_fees,
    v_total_materials,
    v_total_adjust,
    v_total_net,
    COALESCE(p_adjustments, '[]'::jsonb),
    COALESCE(p_policies, '{}'::jsonb),
    v_payable_id,
    'closed',
    p_notes,
    auth.uid()
  )
  RETURNING id INTO v_settlement_id;

  UPDATE beauty_order_items i
  SET
    settlement_status = 'settled',
    settlement_id = v_settlement_id,
    settled_discount_share = ROUND(COALESCE(x.discount_share, 0), 2),
    settled_card_fee = ROUND(COALESCE(x.card_fee, 0), 2),
    settled_material_cost = ROUND(COALESCE(x.material_cost, 0), 2),
    settled_net_amount = i.professional_amount
      - ROUND(COALESCE(x.discount_share, 0), 2)
      - ROUND(COALESCE(x.card_fee, 0), 2)
      - ROUND(COALESCE(x.material_cost, 0), 2)
  FROM jsonb_to_recordset(p_items) AS x(id UUID, discount_share NUMERIC, card_fee NUMERIC, material_cost NUMERIC)
  WHERE i.id = x.id;

  RETURN jsonb_build_object(
    'success', true,
    'settlement_id', v_settlement_id,
    'payable_id', v_payable_id,
    'total_net', v_total_net
  );
END;
$$;

-- 9. RPC: cancel_commission_settlement
--    Estorna um acerto: cancela a conta a pagar e devolve os itens para pendente.
--    Bloqueado se o repasse já foi pago (total ou parcialmente).
CREATE OR REPLACE FUNCTION cancel_commission_settlement(p_settlement_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_settlement RECORD;
  v_payable RECORD;
BEGIN
  SELECT * INTO v_settlement
  FROM beauty_commission_settlements
  WHERE id = p_settlement_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'ACERTO_NAO_ENCONTRADO';
  END IF;

  IF NOT has_company_access(auth.uid(), v_settlement.company_id) THEN
    RAISE EXCEPTION 'SEM_ACESSO_EMPRESA';
  END IF;

  IF v_settlement.status <> 'closed' THEN
    RAISE EXCEPTION 'ACERTO_JA_ESTORNADO';
  END IF;

  IF v_settlement.payable_id IS NOT NULL THEN
    SELECT id, status, paid_amount INTO v_payable
    FROM payables
    WHERE id = v_settlement.payable_id
    FOR UPDATE;

    IF FOUND THEN
      IF v_payable.status IN ('paid', 'partial') OR COALESCE(v_payable.paid_amount, 0) > 0 THEN
        RAISE EXCEPTION 'REPASSE_JA_PAGO';
      END IF;

      UPDATE payables
      SET status = 'cancelled', is_active = false
      WHERE id = v_settlement.payable_id;
    END IF;
  END IF;

  UPDATE beauty_order_items
  SET
    settlement_status = 'pending',
    settlement_id = NULL,
    settled_discount_share = NULL,
    settled_card_fee = NULL,
    settled_material_cost = NULL,
    settled_net_amount = NULL
  WHERE settlement_id = p_settlement_id;

  UPDATE beauty_commission_settlements
  SET status = 'canceled',
      canceled_at = timezone('utc'::text, now()),
      updated_at = timezone('utc'::text, now())
  WHERE id = p_settlement_id;

  RETURN jsonb_build_object('success', true, 'settlement_id', p_settlement_id);
END;
$$;
