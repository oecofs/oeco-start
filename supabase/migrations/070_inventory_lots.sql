-- =========================================================================
-- Oeco Start — Migration 070: Lote e validade por item do estoque
-- =========================================================================
-- Rodar inteira no Supabase Dashboard → SQL Editor. É idempotente.
--
-- O controle por lote é ligado item por item (inventory_items.track_lots).
-- Itens sem a opção (os do Salão, por exemplo) continuam exatamente como
-- estão. Num item com lote:
--   • cada lote tem número, validade, quantidade e custo próprios;
--   • o saldo do item (current_stock) passa a ser SEMPRE a soma dos lotes;
--   • entradas e saídas só acontecem pelas funções inventory_lot_movement e
--     inventory_enable_lots (a tabela inventory_lots só tem política de
--     leitura).
--
-- Segurança:
--   • RLS: a empresa só enxerga os próprios lotes; ninguém grava direto.
--   • As duas funções conferem has_company_access antes de qualquer coisa.
--   • Trigger de guarda: num item com lote, ninguém altera current_stock
--     direto, e ninguém liga/desliga track_lots direto. Só as funções e o
--     trigger de sincronia, que ligam a marca app.inventory_lot_sync
--     durante a própria transação.
--   • Trigger de guarda do histórico: num item com lote, só a função
--     inventory_lot_movement grava em inventory_transactions (marca
--     app.inventory_lot_tx), sempre com um lote do próprio item. Em qualquer
--     item, um lot_id precisa ser de um lote daquele item.
-- =========================================================================

-- -------------------------------------------------------------------------
-- 1. COLUNAS E TABELA
-- -------------------------------------------------------------------------
ALTER TABLE inventory_items
  ADD COLUMN IF NOT EXISTS track_lots BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS inventory_lots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  item_id UUID NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
  lot_number TEXT NOT NULL,
  expiration_date DATE NOT NULL,
  quantity NUMERIC(12,3) NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  unit_cost NUMERIC(12,2) NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT inventory_lots_item_lot_expiry_key UNIQUE (item_id, lot_number, expiration_date)
);

CREATE INDEX IF NOT EXISTS idx_inventory_lots_company_expiration ON inventory_lots(company_id, expiration_date);
CREATE INDEX IF NOT EXISTS idx_inventory_lots_item ON inventory_lots(item_id);

ALTER TABLE inventory_transactions
  ADD COLUMN IF NOT EXISTS lot_id UUID REFERENCES inventory_lots(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_inventory_transactions_lot ON inventory_transactions(lot_id);

ALTER TABLE inventory_lots ENABLE ROW LEVEL SECURITY;

-- Só leitura: as gravações passam pelas funções abaixo (SECURITY DEFINER).
DROP POLICY IF EXISTS "inventory_lots_select_policy" ON inventory_lots;
CREATE POLICY "inventory_lots_select_policy" ON inventory_lots
  FOR SELECT USING (has_company_access(auth.uid(), company_id));

-- -------------------------------------------------------------------------
-- 2. TRIGGER DE GUARDA (inventory_items)
--    Num item com lote, o saldo só muda pela soma dos lotes; e a opção
--    track_lots só muda (ou já nasce ligada) pela função inventory_enable_lots.
-- -------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION inventory_items_lot_guard()
RETURNS TRIGGER
SET search_path = public
AS $$
BEGIN
  -- Item novo já nascendo com lote: só pela função (senão fica saldo sem lote)
  IF TG_OP = 'INSERT' THEN
    IF NEW.track_lots
       AND current_setting('app.inventory_lot_sync', true) IS DISTINCT FROM 'on' THEN
      RAISE EXCEPTION 'O controle de lote e validade do item "%" só pode ser ligado pelo Estoque.', NEW.name;
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.track_lots IS DISTINCT FROM OLD.track_lots
     AND current_setting('app.inventory_lot_sync', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'O controle de lote e validade do item "%" só pode ser alterado pelo Estoque.', OLD.name;
  END IF;

  IF OLD.track_lots
     AND NEW.current_stock IS DISTINCT FROM OLD.current_stock
     AND current_setting('app.inventory_lot_sync', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'O item "%" controla lote e validade: registre a movimentação pelo Estoque escolhendo o lote.', OLD.name;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_inventory_items_lot_guard ON inventory_items;
CREATE TRIGGER trg_inventory_items_lot_guard
  BEFORE INSERT OR UPDATE OF current_stock, track_lots ON inventory_items
  FOR EACH ROW EXECUTE FUNCTION inventory_items_lot_guard();

-- -------------------------------------------------------------------------
-- 3. TRIGGER DE SINCRONIA (inventory_lots → inventory_items.current_stock)
-- -------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION inventory_lots_sync_stock()
RETURNS TRIGGER
SET search_path = public
AS $$
DECLARE
  v_item_ids UUID[] := ARRAY[]::UUID[];
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    v_item_ids := v_item_ids || OLD.item_id;
  END IF;
  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    v_item_ids := v_item_ids || NEW.item_id;
  END IF;

  PERFORM set_config('app.inventory_lot_sync', 'on', true);

  UPDATE inventory_items i
  SET current_stock = (
        SELECT COALESCE(SUM(l.quantity), 0)
        FROM inventory_lots l
        WHERE l.item_id = i.id
      ),
      updated_at = now()
  WHERE i.id = ANY(v_item_ids);

  PERFORM set_config('app.inventory_lot_sync', 'off', true);

  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_inventory_lots_sync ON inventory_lots;
CREATE TRIGGER trg_inventory_lots_sync
  AFTER INSERT OR UPDATE OR DELETE ON inventory_lots
  FOR EACH ROW EXECUTE FUNCTION inventory_lots_sync_stock();

-- -------------------------------------------------------------------------
-- 4. LIGAR O CONTROLE POR LOTE NUM ITEM
--    Se o item já tem saldo, esse saldo vira um lote (número e validade
--    obrigatórios), com o custo médio atual do item.
-- -------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION inventory_enable_lots(
  p_item_id UUID,
  p_lot_number TEXT,
  p_expiration_date DATE
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_item inventory_items%ROWTYPE;
BEGIN
  SELECT * INTO v_item
  FROM inventory_items
  WHERE id = p_item_id
  FOR UPDATE;

  IF NOT FOUND OR NOT has_company_access(auth.uid(), v_item.company_id) THEN
    RAISE EXCEPTION 'Sem acesso a este item.';
  END IF;

  IF v_item.track_lots THEN
    RAISE EXCEPTION 'O item "%" já controla lote e validade.', v_item.name;
  END IF;

  IF v_item.current_stock < 0 THEN
    RAISE EXCEPTION 'O saldo atual de "%" está negativo; ajuste o estoque antes de ligar o controle de lote.', v_item.name;
  END IF;

  IF v_item.current_stock > 0
     AND (p_lot_number IS NULL OR btrim(p_lot_number) = '' OR p_expiration_date IS NULL) THEN
    RAISE EXCEPTION 'Informe lote e validade do saldo atual.';
  END IF;

  PERFORM set_config('app.inventory_lot_sync', 'on', true);
  UPDATE inventory_items
  SET track_lots = true,
      updated_at = now()
  WHERE id = v_item.id;
  PERFORM set_config('app.inventory_lot_sync', 'off', true);

  IF v_item.current_stock > 0 THEN
    INSERT INTO inventory_lots (company_id, item_id, lot_number, expiration_date, quantity, unit_cost)
    VALUES (v_item.company_id, v_item.id, btrim(p_lot_number), p_expiration_date,
            v_item.current_stock, v_item.average_cost);
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION inventory_enable_lots(UUID, TEXT, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION inventory_enable_lots(UUID, TEXT, DATE) TO authenticated;

-- -------------------------------------------------------------------------
-- 5. MOVIMENTAR UM ITEM COM LOTE (entrada ou saída), tudo de uma vez:
--    lote + saldo do item + custo médio + linha no histórico.
--    Devolve o id da linha criada em inventory_transactions.
-- -------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION inventory_lot_movement(
  p_item_id UUID,
  p_type TEXT,
  p_quantity NUMERIC,
  p_unit_cost NUMERIC,
  p_lot_id UUID,
  p_lot_number TEXT,
  p_expiration_date DATE,
  p_document_ref TEXT,
  p_notes TEXT,
  p_loss_reason TEXT,
  p_payable_id UUID
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_item inventory_items%ROWTYPE;
  v_lot inventory_lots%ROWTYPE;
  v_lot_id UUID;
  v_cost NUMERIC(12,2);
  v_unit_cost NUMERIC(12,2);
  v_stock_before NUMERIC(12,3);
  v_stock_after NUMERIC(12,3);
  v_tx_id UUID;
BEGIN
  SELECT * INTO v_item
  FROM inventory_items
  WHERE id = p_item_id
  FOR UPDATE;

  IF NOT FOUND OR NOT has_company_access(auth.uid(), v_item.company_id) THEN
    RAISE EXCEPTION 'Sem acesso a este item.';
  END IF;

  IF NOT v_item.track_lots THEN
    RAISE EXCEPTION 'O item "%" não controla lote e validade.', v_item.name;
  END IF;

  IF p_quantity IS NULL OR p_quantity <= 0 THEN
    RAISE EXCEPTION 'A quantidade precisa ser maior que zero.';
  END IF;

  -- A conta a pagar vinculada precisa ser da mesma empresa do item
  -- (a função ignora o RLS, então a conferência é feita aqui).
  IF p_payable_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM payables WHERE id = p_payable_id AND company_id = v_item.company_id
  ) THEN
    RAISE EXCEPTION 'Conta a pagar não encontrada nesta empresa.';
  END IF;

  v_stock_before := v_item.current_stock;

  IF p_type IN ('in_purchase', 'in_adjustment', 'in_return') THEN
    IF p_lot_number IS NULL OR btrim(p_lot_number) = '' OR p_expiration_date IS NULL THEN
      RAISE EXCEPTION 'Informe o lote e a validade da entrada.';
    END IF;

    v_cost := round(COALESCE(p_unit_cost, 0), 2);
    IF v_cost < 0 THEN
      RAISE EXCEPTION 'O custo não pode ser negativo.';
    END IF;

    -- Mesmo item + mesmo lote + mesma validade: soma no lote existente,
    -- com o custo do lote virando a média ponderada do antigo com o novo.
    INSERT INTO inventory_lots (company_id, item_id, lot_number, expiration_date, quantity, unit_cost)
    VALUES (v_item.company_id, v_item.id, btrim(p_lot_number), p_expiration_date, p_quantity, v_cost)
    ON CONFLICT (item_id, lot_number, expiration_date) DO UPDATE
    SET unit_cost = round(
          (inventory_lots.quantity * inventory_lots.unit_cost + EXCLUDED.quantity * EXCLUDED.unit_cost)
          / (inventory_lots.quantity + EXCLUDED.quantity), 2),
        quantity = inventory_lots.quantity + EXCLUDED.quantity,
        updated_at = now()
    RETURNING id INTO v_lot_id;

    v_unit_cost := v_cost;

  ELSIF p_type IN ('out_consumption', 'out_sale', 'out_loss', 'out_adjustment') THEN
    IF p_lot_id IS NULL THEN
      RAISE EXCEPTION 'Escolha de qual lote sai o item "%".', v_item.name;
    END IF;

    SELECT * INTO v_lot
    FROM inventory_lots
    WHERE id = p_lot_id
      AND item_id = v_item.id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Lote não encontrado para o item "%".', v_item.name;
    END IF;

    IF v_lot.quantity < p_quantity THEN
      RAISE EXCEPTION 'O lote % só tem % em estoque.', v_lot.lot_number, v_lot.quantity;
    END IF;

    UPDATE inventory_lots
    SET quantity = quantity - p_quantity,
        updated_at = now()
    WHERE id = v_lot.id;

    v_lot_id := v_lot.id;
    v_unit_cost := v_item.average_cost;

  ELSE
    RAISE EXCEPTION 'Tipo de movimentação inválido: %', p_type;
  END IF;

  -- Saldo depois da mudança no lote (o trigger de sincronia já somou os lotes)
  SELECT current_stock INTO v_stock_after
  FROM inventory_items
  WHERE id = v_item.id;

  -- Compra: custo médio ponderado do item (mesma fórmula da tela de Estoque).
  -- Não mexe em current_stock, então o trigger de guarda não dispara.
  IF p_type = 'in_purchase' AND v_stock_after > 0 THEN
    UPDATE inventory_items
    SET average_cost = round((v_stock_before * v_item.average_cost + p_quantity * v_cost) / v_stock_after, 2),
        last_purchase_cost = v_cost,
        updated_at = now()
    WHERE id = v_item.id;
  END IF;

  -- Marca que libera a linha no histórico (ver trigger de guarda do histórico)
  PERFORM set_config('app.inventory_lot_tx', 'on', true);

  INSERT INTO inventory_transactions (
    company_id, item_id, type, quantity, unit_cost, total_cost,
    stock_before, stock_after, lot_id, document_ref, notes, loss_reason,
    payable_id, created_by
  ) VALUES (
    v_item.company_id, v_item.id, p_type, p_quantity, v_unit_cost, round(p_quantity * v_unit_cost, 2),
    v_stock_before, v_stock_after, v_lot_id, p_document_ref, p_notes, p_loss_reason,
    p_payable_id, auth.uid()
  )
  RETURNING id INTO v_tx_id;

  PERFORM set_config('app.inventory_lot_tx', 'off', true);

  RETURN v_tx_id;
END;
$$;

REVOKE ALL ON FUNCTION inventory_lot_movement(UUID, TEXT, NUMERIC, NUMERIC, UUID, TEXT, DATE, TEXT, TEXT, TEXT, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION inventory_lot_movement(UUID, TEXT, NUMERIC, NUMERIC, UUID, TEXT, DATE, TEXT, TEXT, TEXT, UUID) TO authenticated;

-- -------------------------------------------------------------------------
-- 6. TRIGGER DE GUARDA DO HISTÓRICO (inventory_transactions)
--    Num item com lote, a linha do histórico só entra pela função
--    inventory_lot_movement, com um lote do próprio item. Assim o Kardex
--    nunca mostra uma movimentação que não aconteceu (ex.: comanda do Salão
--    tentando baixar um item com lote).
--    Em qualquer item, o lot_id (se vier) precisa ser de um lote do item.
--    SECURITY DEFINER para conferir os dados reais, sem depender do RLS.
-- -------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION inventory_transactions_lot_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_item inventory_items%ROWTYPE;
BEGIN
  IF NEW.lot_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM inventory_lots WHERE id = NEW.lot_id AND item_id = NEW.item_id
  ) THEN
    RAISE EXCEPTION 'O lote informado não pertence a este item.';
  END IF;

  SELECT * INTO v_item FROM inventory_items WHERE id = NEW.item_id;

  IF FOUND AND v_item.track_lots
     AND (NEW.lot_id IS NULL
          OR current_setting('app.inventory_lot_tx', true) IS DISTINCT FROM 'on') THEN
    RAISE EXCEPTION 'O item "%" controla lote e validade: registre a movimentação pelo Estoque escolhendo o lote.', v_item.name;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_inventory_transactions_lot_guard ON inventory_transactions;
CREATE TRIGGER trg_inventory_transactions_lot_guard
  BEFORE INSERT ON inventory_transactions
  FOR EACH ROW EXECUTE FUNCTION inventory_transactions_lot_guard();
