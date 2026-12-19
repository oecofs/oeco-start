-- =========================================================================
-- Teste do controle de lote e validade do estoque (roda tudo e desfaz no final)
-- =========================================================================
-- Rode o arquivo inteiro de uma vez no SQL editor do Supabase.
-- Nada fica gravado: começa com BEGIN e termina com ROLLBACK.
-- Resultado esperado: uma linha "TODOS OS TESTES PASSARAM".
-- Se algo der errado, aparece um erro "FALHOU: ...".
--
-- Pré-requisitos: migrations 039 e 070 aplicadas.
--
-- Personagens:
--   Clínica A (empresa A)  | Clínica B (empresa B)
--   admin_a = admin na Clínica A
--   admin_b = admin na Clínica B
--
-- Itens da Clínica A:
--   X = item com saldo 10 e custo médio 5 (vai ligar lote)
--   Z = item com saldo 5 (tentativa de ligar lote sem informar o lote)
--   Y = item sem saldo (liga lote sem lote inicial; usado como "outro item")
--   N = item comum, sem lote
--   W = item com saldo negativo (-2)
-- =========================================================================

BEGIN;

-- -------------------------------------------------------------------------
-- FIXTURES (como postgres)
-- -------------------------------------------------------------------------
SELECT set_config('request.jwt.claims',
  json_build_object('sub', '20000000-0000-4000-8000-000000000001', 'role', 'authenticated')::text, true);

INSERT INTO auth.users (id, email, aud, role, instance_id) VALUES
  ('20000000-0000-4000-8000-000000000001', 'teste.lote_admin_a@exemplo.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('20000000-0000-4000-8000-000000000002', 'teste.lote_admin_b@exemplo.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000');

INSERT INTO companies (id, name, is_active) VALUES
  ('a1000000-0000-4000-8000-00000000000a', 'TESTE Clínica A', true),
  ('b1000000-0000-4000-8000-00000000000b', 'TESTE Clínica B', true);

INSERT INTO user_companies (user_id, company_id, role) VALUES
  ('20000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-00000000000a', 'admin'),
  ('20000000-0000-4000-8000-000000000002', 'b1000000-0000-4000-8000-00000000000b', 'admin');

INSERT INTO inventory_items (id, company_id, name, current_stock, average_cost) VALUES
  ('11000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-00000000000a', 'TESTE Item X', 10, 5),
  ('11000000-0000-4000-8000-000000000002', 'a1000000-0000-4000-8000-00000000000a', 'TESTE Item Z', 5, 3),
  ('11000000-0000-4000-8000-000000000003', 'a1000000-0000-4000-8000-00000000000a', 'TESTE Item Y', 0, 0),
  ('11000000-0000-4000-8000-000000000004', 'a1000000-0000-4000-8000-00000000000a', 'TESTE Item N', 3, 2),
  ('11000000-0000-4000-8000-000000000005', 'a1000000-0000-4000-8000-00000000000a', 'TESTE Item W', -2, 4);

-- A partir daqui, tudo como admin_a logado (usuário comum, com RLS)
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims',
  json_build_object('sub', '20000000-0000-4000-8000-000000000001', 'role', 'authenticated')::text, true);

-- -------------------------------------------------------------------------
-- TESTE: ligar lote com saldo
-- -------------------------------------------------------------------------
DO $$
DECLARE
  v_lot inventory_lots%ROWTYPE;
  v_item inventory_items%ROWTYPE;
BEGIN
  PERFORM inventory_enable_lots('11000000-0000-4000-8000-000000000001', 'L1', '2027-03-01');

  IF (SELECT count(*) FROM inventory_lots WHERE item_id = '11000000-0000-4000-8000-000000000001') <> 1 THEN
    RAISE EXCEPTION 'FALHOU: ligar lote com saldo (esperava 1 lote)';
  END IF;

  SELECT * INTO v_lot FROM inventory_lots WHERE item_id = '11000000-0000-4000-8000-000000000001';
  IF v_lot.lot_number <> 'L1' OR v_lot.expiration_date <> '2027-03-01'
     OR v_lot.quantity <> 10 OR v_lot.unit_cost <> 5 THEN
    RAISE EXCEPTION 'FALHOU: ligar lote com saldo (lote % validade % qtd % custo %)',
      v_lot.lot_number, v_lot.expiration_date, v_lot.quantity, v_lot.unit_cost;
  END IF;

  SELECT * INTO v_item FROM inventory_items WHERE id = '11000000-0000-4000-8000-000000000001';
  IF NOT v_item.track_lots OR v_item.current_stock <> 10 THEN
    RAISE EXCEPTION 'FALHOU: ligar lote com saldo (track_lots % saldo %)', v_item.track_lots, v_item.current_stock;
  END IF;
END $$;

-- -------------------------------------------------------------------------
-- TESTE: ligar lote com saldo exige lote
-- -------------------------------------------------------------------------
DO $$
DECLARE
  v_recusou BOOLEAN := false;
BEGIN
  BEGIN
    PERFORM inventory_enable_lots('11000000-0000-4000-8000-000000000002', NULL, '2027-03-01');
  EXCEPTION WHEN raise_exception THEN
    v_recusou := true;
  END;
  IF NOT v_recusou THEN
    RAISE EXCEPTION 'FALHOU: ligar lote com saldo exige lote (aceitou sem número de lote)';
  END IF;

  IF (SELECT track_lots FROM inventory_items WHERE id = '11000000-0000-4000-8000-000000000002')
     OR (SELECT count(*) FROM inventory_lots WHERE item_id = '11000000-0000-4000-8000-000000000002') <> 0 THEN
    RAISE EXCEPTION 'FALHOU: ligar lote com saldo exige lote (item ficou alterado)';
  END IF;
END $$;

-- -------------------------------------------------------------------------
-- TESTE: ligar lote com saldo negativo recusado
-- -------------------------------------------------------------------------
DO $$
DECLARE
  v_recusou BOOLEAN := false;
BEGIN
  BEGIN
    PERFORM inventory_enable_lots('11000000-0000-4000-8000-000000000005', 'LW', '2027-03-01');
  EXCEPTION WHEN raise_exception THEN
    v_recusou := true;
  END;
  IF NOT v_recusou THEN
    RAISE EXCEPTION 'FALHOU: ligar lote com saldo negativo recusado (aceitou saldo negativo)';
  END IF;

  IF (SELECT track_lots FROM inventory_items WHERE id = '11000000-0000-4000-8000-000000000005')
     OR (SELECT current_stock FROM inventory_items WHERE id = '11000000-0000-4000-8000-000000000005') <> -2
     OR (SELECT count(*) FROM inventory_lots WHERE item_id = '11000000-0000-4000-8000-000000000005') <> 0 THEN
    RAISE EXCEPTION 'FALHOU: ligar lote com saldo negativo recusado (item ficou alterado)';
  END IF;
END $$;

-- -------------------------------------------------------------------------
-- TESTE: entrada cria lote
-- -------------------------------------------------------------------------
DO $$
DECLARE
  v_tx_id UUID;
  v_tx inventory_transactions%ROWTYPE;
  v_lot inventory_lots%ROWTYPE;
  v_item inventory_items%ROWTYPE;
BEGIN
  v_tx_id := inventory_lot_movement('11000000-0000-4000-8000-000000000001', 'in_purchase', 4, 8,
    NULL, 'L2', '2027-01-15', 'NF TESTE 1', NULL, NULL, NULL);

  SELECT * INTO v_lot FROM inventory_lots
  WHERE item_id = '11000000-0000-4000-8000-000000000001' AND lot_number = 'L2';
  IF NOT FOUND OR v_lot.expiration_date <> '2027-01-15' OR v_lot.quantity <> 4 OR v_lot.unit_cost <> 8 THEN
    RAISE EXCEPTION 'FALHOU: entrada cria lote (lote L2 qtd % custo %)', v_lot.quantity, v_lot.unit_cost;
  END IF;

  SELECT * INTO v_item FROM inventory_items WHERE id = '11000000-0000-4000-8000-000000000001';
  IF v_item.current_stock <> 14 THEN
    RAISE EXCEPTION 'FALHOU: entrada cria lote (saldo % em vez de 14)', v_item.current_stock;
  END IF;
  IF v_item.average_cost <> round((10 * 5 + 4 * 8) / 14.0, 2) THEN
    RAISE EXCEPTION 'FALHOU: entrada cria lote (custo médio % em vez de %)',
      v_item.average_cost, round((10 * 5 + 4 * 8) / 14.0, 2);
  END IF;
  IF v_item.last_purchase_cost <> 8 THEN
    RAISE EXCEPTION 'FALHOU: entrada cria lote (último custo % em vez de 8)', v_item.last_purchase_cost;
  END IF;

  SELECT * INTO v_tx FROM inventory_transactions WHERE id = v_tx_id;
  IF NOT FOUND OR v_tx.lot_id IS DISTINCT FROM v_lot.id
     OR v_tx.stock_before <> 10 OR v_tx.stock_after <> 14 THEN
    RAISE EXCEPTION 'FALHOU: entrada cria lote (movimentação lote % antes % depois %)',
      v_tx.lot_id, v_tx.stock_before, v_tx.stock_after;
  END IF;
END $$;

-- -------------------------------------------------------------------------
-- TESTE: entrada no mesmo lote soma
-- -------------------------------------------------------------------------
DO $$
BEGIN
  PERFORM inventory_lot_movement('11000000-0000-4000-8000-000000000001', 'in_purchase', 2, 8,
    NULL, 'L2', '2027-01-15', NULL, NULL, NULL, NULL);

  IF (SELECT count(*) FROM inventory_lots WHERE item_id = '11000000-0000-4000-8000-000000000001') <> 2 THEN
    RAISE EXCEPTION 'FALHOU: entrada no mesmo lote soma (criou outro lote)';
  END IF;
  IF (SELECT quantity FROM inventory_lots
      WHERE item_id = '11000000-0000-4000-8000-000000000001' AND lot_number = 'L2') <> 6 THEN
    RAISE EXCEPTION 'FALHOU: entrada no mesmo lote soma (L2 não ficou com 6)';
  END IF;
END $$;

-- -------------------------------------------------------------------------
-- TESTE: entrada sem validade recusada
-- -------------------------------------------------------------------------
DO $$
DECLARE
  v_recusou BOOLEAN := false;
BEGIN
  BEGIN
    PERFORM inventory_lot_movement('11000000-0000-4000-8000-000000000001', 'in_purchase', 1, 8,
      NULL, 'L3', NULL, NULL, NULL, NULL, NULL);
  EXCEPTION WHEN raise_exception THEN
    v_recusou := true;
  END;
  IF NOT v_recusou THEN
    RAISE EXCEPTION 'FALHOU: entrada sem validade recusada';
  END IF;
END $$;

-- -------------------------------------------------------------------------
-- TESTE: saida baixa o lote
-- -------------------------------------------------------------------------
DO $$
DECLARE
  v_lot_id UUID;
  v_tx_id UUID;
  v_item inventory_items%ROWTYPE;
BEGIN
  SELECT id INTO v_lot_id FROM inventory_lots
  WHERE item_id = '11000000-0000-4000-8000-000000000001' AND lot_number = 'L2';

  v_tx_id := inventory_lot_movement('11000000-0000-4000-8000-000000000001', 'out_consumption', 3, NULL,
    v_lot_id, NULL, NULL, NULL, NULL, NULL, NULL);

  IF (SELECT quantity FROM inventory_lots WHERE id = v_lot_id) <> 3 THEN
    RAISE EXCEPTION 'FALHOU: saida baixa o lote (L2 não ficou com 3)';
  END IF;

  SELECT * INTO v_item FROM inventory_items WHERE id = '11000000-0000-4000-8000-000000000001';
  IF v_item.current_stock <> (SELECT sum(quantity) FROM inventory_lots
                              WHERE item_id = '11000000-0000-4000-8000-000000000001') THEN
    RAISE EXCEPTION 'FALHOU: saida baixa o lote (saldo % diferente da soma dos lotes)', v_item.current_stock;
  END IF;

  IF (SELECT unit_cost FROM inventory_transactions WHERE id = v_tx_id) <> v_item.average_cost THEN
    RAISE EXCEPTION 'FALHOU: saida baixa o lote (custo da saída diferente do custo médio do item)';
  END IF;
END $$;

-- -------------------------------------------------------------------------
-- TESTE: saida maior que o lote
-- -------------------------------------------------------------------------
DO $$
DECLARE
  v_lot_id UUID;
  v_recusou BOOLEAN := false;
  v_msg TEXT;
  v_saldo_antes NUMERIC;
  v_tx_antes BIGINT;
BEGIN
  SELECT id INTO v_lot_id FROM inventory_lots
  WHERE item_id = '11000000-0000-4000-8000-000000000001' AND lot_number = 'L2';
  SELECT current_stock INTO v_saldo_antes FROM inventory_items WHERE id = '11000000-0000-4000-8000-000000000001';
  SELECT count(*) INTO v_tx_antes FROM inventory_transactions WHERE item_id = '11000000-0000-4000-8000-000000000001';

  BEGIN
    PERFORM inventory_lot_movement('11000000-0000-4000-8000-000000000001', 'out_consumption', 99, NULL,
      v_lot_id, NULL, NULL, NULL, NULL, NULL, NULL);
  EXCEPTION WHEN raise_exception THEN
    v_recusou := true;
    v_msg := SQLERRM;
  END;
  IF NOT v_recusou THEN
    RAISE EXCEPTION 'FALHOU: saida maior que o lote (aceitou)';
  END IF;
  IF v_msg NOT LIKE '%L2%' THEN
    RAISE EXCEPTION 'FALHOU: saida maior que o lote (mensagem não cita o lote: %)', v_msg;
  END IF;

  IF (SELECT quantity FROM inventory_lots WHERE id = v_lot_id) <> 3
     OR (SELECT current_stock FROM inventory_items WHERE id = '11000000-0000-4000-8000-000000000001') <> v_saldo_antes
     OR (SELECT count(*) FROM inventory_transactions WHERE item_id = '11000000-0000-4000-8000-000000000001') <> v_tx_antes THEN
    RAISE EXCEPTION 'FALHOU: saida maior que o lote (algo mudou mesmo recusando)';
  END IF;
END $$;

-- -------------------------------------------------------------------------
-- TESTE: saida sem lote recusada
-- -------------------------------------------------------------------------
DO $$
DECLARE
  v_recusou BOOLEAN := false;
BEGIN
  BEGIN
    PERFORM inventory_lot_movement('11000000-0000-4000-8000-000000000001', 'out_consumption', 1, NULL,
      NULL, NULL, NULL, NULL, NULL, NULL, NULL);
  EXCEPTION WHEN raise_exception THEN
    v_recusou := true;
  END;
  IF NOT v_recusou THEN
    RAISE EXCEPTION 'FALHOU: saida sem lote recusada';
  END IF;
END $$;

-- -------------------------------------------------------------------------
-- TESTE: lote de outro item recusado
-- -------------------------------------------------------------------------
DO $$
DECLARE
  v_lot_y UUID;
  v_recusou BOOLEAN := false;
BEGIN
  -- Y não tem saldo: liga lote sem lote inicial e recebe uma entrada
  PERFORM inventory_enable_lots('11000000-0000-4000-8000-000000000003', NULL, NULL);
  PERFORM inventory_lot_movement('11000000-0000-4000-8000-000000000003', 'in_purchase', 5, 2,
    NULL, 'LY', '2027-06-30', NULL, NULL, NULL, NULL);
  SELECT id INTO v_lot_y FROM inventory_lots
  WHERE item_id = '11000000-0000-4000-8000-000000000003' AND lot_number = 'LY';

  BEGIN
    -- saída do item X apontando o lote do item Y
    PERFORM inventory_lot_movement('11000000-0000-4000-8000-000000000001', 'out_consumption', 1, NULL,
      v_lot_y, NULL, NULL, NULL, NULL, NULL, NULL);
  EXCEPTION WHEN raise_exception THEN
    v_recusou := true;
  END;
  IF NOT v_recusou THEN
    RAISE EXCEPTION 'FALHOU: lote de outro item recusado (aceitou)';
  END IF;
  IF (SELECT quantity FROM inventory_lots WHERE id = v_lot_y) <> 5 THEN
    RAISE EXCEPTION 'FALHOU: lote de outro item recusado (lote LY mudou)';
  END IF;
END $$;

-- -------------------------------------------------------------------------
-- TESTE: historico direto em item com lote recusado
--   (ex.: comanda do Salão gravando no Kardex de um item com lote)
-- -------------------------------------------------------------------------
DO $$
DECLARE
  v_lot_l2 UUID;
  v_tx_antes BIGINT;
  v_recusou BOOLEAN;
BEGIN
  SELECT id INTO v_lot_l2 FROM inventory_lots
  WHERE item_id = '11000000-0000-4000-8000-000000000001' AND lot_number = 'L2';
  SELECT count(*) INTO v_tx_antes FROM inventory_transactions WHERE item_id = '11000000-0000-4000-8000-000000000001';

  -- sem lote
  v_recusou := false;
  BEGIN
    INSERT INTO inventory_transactions (company_id, item_id, type, quantity)
    VALUES ('a1000000-0000-4000-8000-00000000000a', '11000000-0000-4000-8000-000000000001', 'out_sale', 1);
  EXCEPTION WHEN raise_exception THEN
    v_recusou := true;
  END;
  IF NOT v_recusou THEN
    RAISE EXCEPTION 'FALHOU: historico direto em item com lote recusado (aceitou sem lote)';
  END IF;

  -- com um lote do próprio item, mas fora da função
  v_recusou := false;
  BEGIN
    INSERT INTO inventory_transactions (company_id, item_id, type, quantity, lot_id)
    VALUES ('a1000000-0000-4000-8000-00000000000a', '11000000-0000-4000-8000-000000000001', 'out_sale', 1, v_lot_l2);
  EXCEPTION WHEN raise_exception THEN
    v_recusou := true;
  END;
  IF NOT v_recusou THEN
    RAISE EXCEPTION 'FALHOU: historico direto em item com lote recusado (aceitou fora da função)';
  END IF;

  IF (SELECT count(*) FROM inventory_transactions WHERE item_id = '11000000-0000-4000-8000-000000000001') <> v_tx_antes THEN
    RAISE EXCEPTION 'FALHOU: historico direto em item com lote recusado (linha ficou gravada)';
  END IF;
END $$;

-- -------------------------------------------------------------------------
-- TESTE: historico com lote de outro item recusado
-- -------------------------------------------------------------------------
DO $$
DECLARE
  v_lot_y UUID;
  v_recusou BOOLEAN := false;
BEGIN
  SELECT id INTO v_lot_y FROM inventory_lots
  WHERE item_id = '11000000-0000-4000-8000-000000000003' AND lot_number = 'LY';

  -- item comum (N) apontando o lote do item Y
  BEGIN
    INSERT INTO inventory_transactions (company_id, item_id, type, quantity, lot_id)
    VALUES ('a1000000-0000-4000-8000-00000000000a', '11000000-0000-4000-8000-000000000004', 'out_sale', 1, v_lot_y);
  EXCEPTION WHEN raise_exception THEN
    v_recusou := true;
  END;
  IF NOT v_recusou THEN
    RAISE EXCEPTION 'FALHOU: historico com lote de outro item recusado (aceitou)';
  END IF;
END $$;

-- -------------------------------------------------------------------------
-- TESTE: historico direto em item sem lote continua funcionando
-- -------------------------------------------------------------------------
DO $$
DECLARE
  v_linhas BIGINT;
BEGIN
  INSERT INTO inventory_transactions (company_id, item_id, type, quantity, stock_before, stock_after)
  VALUES ('a1000000-0000-4000-8000-00000000000a', '11000000-0000-4000-8000-000000000004', 'out_sale', 1, 3, 2);
  GET DIAGNOSTICS v_linhas = ROW_COUNT;
  IF v_linhas <> 1 THEN
    RAISE EXCEPTION 'FALHOU: historico direto em item sem lote continua funcionando';
  END IF;
END $$;

-- -------------------------------------------------------------------------
-- TESTE: update direto bloqueado
-- -------------------------------------------------------------------------
DO $$
DECLARE
  v_recusou BOOLEAN := false;
  v_linhas BIGINT;
BEGIN
  BEGIN
    UPDATE inventory_items SET current_stock = 0 WHERE id = '11000000-0000-4000-8000-000000000001';
  EXCEPTION WHEN raise_exception THEN
    v_recusou := true;
  END;
  IF NOT v_recusou THEN
    RAISE EXCEPTION 'FALHOU: update direto bloqueado (alterou o saldo do item com lote)';
  END IF;

  -- item comum, sem lote: continua funcionando como antes
  UPDATE inventory_items SET current_stock = 0 WHERE id = '11000000-0000-4000-8000-000000000004';
  GET DIAGNOSTICS v_linhas = ROW_COUNT;
  IF v_linhas <> 1
     OR (SELECT current_stock FROM inventory_items WHERE id = '11000000-0000-4000-8000-000000000004') <> 0 THEN
    RAISE EXCEPTION 'FALHOU: update direto bloqueado (item sem lote não pôde ser alterado)';
  END IF;
END $$;

-- -------------------------------------------------------------------------
-- TESTE: ligar lote direto bloqueado
-- -------------------------------------------------------------------------
DO $$
DECLARE
  v_recusou BOOLEAN;
BEGIN
  -- ligar direto (sem a função) num item comum
  v_recusou := false;
  BEGIN
    UPDATE inventory_items SET track_lots = true WHERE id = '11000000-0000-4000-8000-000000000004';
  EXCEPTION WHEN raise_exception THEN
    v_recusou := true;
  END;
  IF NOT v_recusou THEN
    RAISE EXCEPTION 'FALHOU: ligar lote direto bloqueado (ligou sem a função)';
  END IF;

  -- desligar direto num item com lote
  v_recusou := false;
  BEGIN
    UPDATE inventory_items SET track_lots = false WHERE id = '11000000-0000-4000-8000-000000000001';
  EXCEPTION WHEN raise_exception THEN
    v_recusou := true;
  END;
  IF NOT v_recusou THEN
    RAISE EXCEPTION 'FALHOU: ligar lote direto bloqueado (desligou direto)';
  END IF;
END $$;

-- -------------------------------------------------------------------------
-- TESTE: inserir item com lote direto bloqueado
-- -------------------------------------------------------------------------
DO $$
DECLARE
  v_recusou BOOLEAN := false;
BEGIN
  BEGIN
    INSERT INTO inventory_items (company_id, name, current_stock, track_lots)
    VALUES ('a1000000-0000-4000-8000-00000000000a', 'TESTE Item direto', 5, true);
  EXCEPTION WHEN raise_exception THEN
    v_recusou := true;
  END;
  IF NOT v_recusou THEN
    RAISE EXCEPTION 'FALHOU: inserir item com lote direto bloqueado (criou item já com lote)';
  END IF;

  IF (SELECT count(*) FROM inventory_items WHERE name = 'TESTE Item direto') <> 0 THEN
    RAISE EXCEPTION 'FALHOU: inserir item com lote direto bloqueado (item ficou gravado)';
  END IF;

  -- item comum novo (sem lote) continua sendo criado normalmente
  INSERT INTO inventory_items (company_id, name, current_stock)
  VALUES ('a1000000-0000-4000-8000-00000000000a', 'TESTE Item comum novo', 1);
  IF (SELECT count(*) FROM inventory_items WHERE name = 'TESTE Item comum novo') <> 1 THEN
    RAISE EXCEPTION 'FALHOU: inserir item com lote direto bloqueado (item comum não foi criado)';
  END IF;
END $$;

-- -------------------------------------------------------------------------
-- TESTE: outra empresa recusada (admin_b mexendo nos itens da Clínica A)
-- -------------------------------------------------------------------------
SELECT set_config('request.jwt.claims',
  json_build_object('sub', '20000000-0000-4000-8000-000000000002', 'role', 'authenticated')::text, true);

DO $$
DECLARE
  v_recusou BOOLEAN;
BEGIN
  v_recusou := false;
  BEGIN
    PERFORM inventory_enable_lots('11000000-0000-4000-8000-000000000002', 'L9', '2027-01-01');
  EXCEPTION WHEN raise_exception THEN
    v_recusou := true;
  END;
  IF NOT v_recusou THEN
    RAISE EXCEPTION 'FALHOU: outra empresa recusada (ligou lote em item da Clínica A)';
  END IF;

  v_recusou := false;
  BEGIN
    PERFORM inventory_lot_movement('11000000-0000-4000-8000-000000000001', 'in_purchase', 1, 1,
      NULL, 'L9', '2027-01-01', NULL, NULL, NULL, NULL);
  EXCEPTION WHEN raise_exception THEN
    v_recusou := true;
  END;
  IF NOT v_recusou THEN
    RAISE EXCEPTION 'FALHOU: outra empresa recusada (movimentou item da Clínica A)';
  END IF;

  IF (SELECT count(*) FROM inventory_lots WHERE company_id = 'a1000000-0000-4000-8000-00000000000a') <> 0 THEN
    RAISE EXCEPTION 'FALHOU: outra empresa recusada (Clínica B vê lotes da Clínica A)';
  END IF;
END $$;

-- -------------------------------------------------------------------------
-- TESTE: escrita direta na tabela recusada (admin_a, na própria empresa)
-- -------------------------------------------------------------------------
SELECT set_config('request.jwt.claims',
  json_build_object('sub', '20000000-0000-4000-8000-000000000001', 'role', 'authenticated')::text, true);

DO $$
DECLARE
  v_inseriu BOOLEAN := false;
  v_linhas BIGINT;
BEGIN
  BEGIN
    INSERT INTO inventory_lots (company_id, item_id, lot_number, expiration_date, quantity)
    VALUES ('a1000000-0000-4000-8000-00000000000a', '11000000-0000-4000-8000-000000000001', 'LX', '2027-01-01', 1);
    v_inseriu := true;
  EXCEPTION WHEN insufficient_privilege THEN
    v_inseriu := false;
  END;
  IF v_inseriu THEN
    RAISE EXCEPTION 'FALHOU: escrita direta na tabela recusada (inseriu lote direto)';
  END IF;

  BEGIN
    UPDATE inventory_lots SET quantity = 999 WHERE company_id = 'a1000000-0000-4000-8000-00000000000a';
    GET DIAGNOSTICS v_linhas = ROW_COUNT;
  EXCEPTION WHEN insufficient_privilege THEN
    v_linhas := 0;
  END;
  IF v_linhas > 0 THEN
    RAISE EXCEPTION 'FALHOU: escrita direta na tabela recusada (alterou % lote(s) direto)', v_linhas;
  END IF;

  BEGIN
    DELETE FROM inventory_lots WHERE company_id = 'a1000000-0000-4000-8000-00000000000a';
    GET DIAGNOSTICS v_linhas = ROW_COUNT;
  EXCEPTION WHEN insufficient_privilege THEN
    v_linhas := 0;
  END;
  IF v_linhas > 0 THEN
    RAISE EXCEPTION 'FALHOU: escrita direta na tabela recusada (apagou % lote(s) direto)', v_linhas;
  END IF;
END $$;

RESET ROLE;

SELECT 'TODOS OS TESTES PASSARAM' AS resultado;

ROLLBACK;
