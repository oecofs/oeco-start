-- =========================================================================
-- Teste do papel "Profissional parceiro" (roda tudo e desfaz no final)
-- =========================================================================
-- Rode o arquivo inteiro de uma vez no SQL editor do Supabase.
-- Nada fica gravado: começa com BEGIN e termina com ROLLBACK.
-- Resultado esperado: uma linha "TODOS OS TESTES PASSARAM".
-- Se algo der errado, aparece um erro "FALHOU: ...".
--
-- Pré-requisitos: migrations 056, 057, 060 e 062 aplicadas.
--
-- Personagens:
--   Salão A  (empresa A)   | MEI B (empresa B)
--   admin_a    = admin no Salão A
--   operador_a = operator no Salão A
--   prof1      = professional no Salão A e admin no MEI B
--   prof2      = professional no Salão A
--   outsider   = logado, sem empresa nenhuma
-- =========================================================================

BEGIN;

-- -------------------------------------------------------------------------
-- FIXTURES (como postgres)
-- -------------------------------------------------------------------------
-- Gatilhos de algumas tabelas preenchem user_id com auth.uid(): finge admin_a.
SELECT set_config('request.jwt.claims',
  json_build_object('sub', '10000000-0000-4000-8000-000000000001', 'role', 'authenticated')::text, true);

INSERT INTO auth.users (id, email, aud, role, instance_id) VALUES
  ('10000000-0000-4000-8000-000000000001', 'teste.admin_a@exemplo.test',    'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('10000000-0000-4000-8000-000000000002', 'teste.operador_a@exemplo.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('10000000-0000-4000-8000-000000000003', 'teste.prof1@exemplo.test',      'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('10000000-0000-4000-8000-000000000004', 'teste.prof2@exemplo.test',      'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('10000000-0000-4000-8000-000000000005', 'teste.outsider@exemplo.test',   'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000');

INSERT INTO companies (id, name, is_active) VALUES
  ('a0000000-0000-4000-8000-00000000000a', 'TESTE Salão A', true),
  ('b0000000-0000-4000-8000-00000000000b', 'TESTE MEI B',   true);

INSERT INTO user_companies (user_id, company_id, role) VALUES
  ('10000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000a', 'admin'),
  ('10000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-00000000000a', 'operator'),
  ('10000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-00000000000a', 'professional'),
  ('10000000-0000-4000-8000-000000000003', 'b0000000-0000-4000-8000-00000000000b', 'admin'),
  ('10000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-00000000000a', 'professional');

INSERT INTO beauty_professionals (id, company_id, user_id, name) VALUES
  ('c0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000a', '10000000-0000-4000-8000-000000000003', 'TESTE Prof 1'),
  ('c0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-00000000000a', '10000000-0000-4000-8000-000000000004', 'TESTE Prof 2');

INSERT INTO beauty_services (id, company_id, name, price) VALUES
  ('d0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000a', 'TESTE Corte', 100.00);

INSERT INTO customers (id, company_id, name, phone) VALUES
  ('e0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000a', 'TESTE Cliente', '11999990000');

INSERT INTO receivables (company_id, client_name, description, amount, due_date, month_ref) VALUES
  ('a0000000-0000-4000-8000-00000000000a', 'TESTE Cliente', 'TESTE receber A', 100.00, '2026-12-15', '2026-12'),
  ('b0000000-0000-4000-8000-00000000000b', 'TESTE Cliente', 'TESTE receber B', 200.00, '2026-12-15', '2026-12');

INSERT INTO payables (company_id, supplier_name, description, amount, due_date, month_ref) VALUES
  ('a0000000-0000-4000-8000-00000000000a', 'TESTE Fornecedor', 'TESTE pagar A', 50.00, '2026-12-15', '2026-12');

INSERT INTO transactions (company_id, date, description, amount, month_ref) VALUES
  ('a0000000-0000-4000-8000-00000000000a', '2026-12-10', 'TESTE extrato A', 100.00, '2026-12');

INSERT INTO beauty_orders (id, company_id, customer_id, customer_name) VALUES
  ('f0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000a', 'e0000000-0000-4000-8000-000000000001', 'TESTE Cliente');

INSERT INTO beauty_order_items (company_id, order_id, item_type, service_id, professional_id, item_name, unit_price, subtotal) VALUES
  ('a0000000-0000-4000-8000-00000000000a', 'f0000000-0000-4000-8000-000000000001', 'service',
   'd0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'TESTE Corte', 100.00, 100.00);

INSERT INTO beauty_appointments (company_id, customer_id, professional_id, service_id, start_time, end_time, customer_name, customer_phone) VALUES
  ('a0000000-0000-4000-8000-00000000000a', 'e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001',
   'd0000000-0000-4000-8000-000000000001', '2026-12-20 10:00-03', '2026-12-20 10:30-03', 'TESTE Cliente', '11999990000');

INSERT INTO beauty_commission_settlements (company_id, professional_id, period_start, period_end) VALUES
  ('a0000000-0000-4000-8000-00000000000a', 'c0000000-0000-4000-8000-000000000001', '2026-12-01', '2026-12-15');

INSERT INTO beauty_crm_contacts (company_id, customer_key, customer_id, customer_name) VALUES
  ('a0000000-0000-4000-8000-00000000000a', 'c:e0000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000001', 'TESTE Cliente');

INSERT INTO inventory_items (company_id, name) VALUES
  ('a0000000-0000-4000-8000-00000000000a', 'TESTE Shampoo');

INSERT INTO ops_client_vault (company_id, title, username, encrypted_password) VALUES
  ('a0000000-0000-4000-8000-00000000000a', 'TESTE Banco', 'teste', 'TESTE-cifrado');

INSERT INTO ops_tasks (company_id, title) VALUES
  ('a0000000-0000-4000-8000-00000000000a', 'TESTE tarefa');

INSERT INTO ops_company_contracts (company_id) VALUES
  ('a0000000-0000-4000-8000-00000000000a');

INSERT INTO storage.buckets (id, name, public) VALUES ('financial_docs', 'financial_docs', false)
  ON CONFLICT (id) DO NOTHING;
INSERT INTO storage.objects (bucket_id, name) VALUES
  ('financial_docs', 'a0000000-0000-4000-8000-00000000000a/x');

-- -------------------------------------------------------------------------
-- TESTE 1: prof1 no Salão A não vê NADA da empresa
-- -------------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims',
  json_build_object('sub', '10000000-0000-4000-8000-000000000003', 'role', 'authenticated')::text, true);

DO $$
DECLARE
  v_table TEXT;
  v_count BIGINT;
BEGIN
  FOREACH v_table IN ARRAY ARRAY['receivables', 'payables', 'transactions', 'beauty_orders',
    'beauty_order_items', 'beauty_appointments', 'beauty_commission_settlements',
    'customers', 'beauty_crm_contacts', 'inventory_items',
    'ops_client_vault', 'ops_tasks', 'ops_company_contracts']
  LOOP
    EXECUTE format('SELECT count(*) FROM %I WHERE company_id = $1', v_table)
      INTO v_count USING 'a0000000-0000-4000-8000-00000000000a'::uuid;
    IF v_count <> 0 THEN
      RAISE EXCEPTION 'FALHOU: prof1 (profissional) vê % linha(s) de % do Salão A', v_count, v_table;
    END IF;
  END LOOP;
END $$;

DO $$
BEGIN
  IF (SELECT count(*) FROM storage.objects
      WHERE bucket_id = 'financial_docs' AND name = 'a0000000-0000-4000-8000-00000000000a/x') <> 0 THEN
    RAISE EXCEPTION 'FALHOU: prof1 (profissional) vê arquivo do Salão A no storage';
  END IF;
  IF storage_company_access('a0000000-0000-4000-8000-00000000000a/x') THEN
    RAISE EXCEPTION 'FALHOU: storage_company_access libera arquivo do Salão A para prof1';
  END IF;
END $$;

-- -------------------------------------------------------------------------
-- TESTE 2: prof1 lê o próprio vínculo e a linha da empresa A
-- -------------------------------------------------------------------------
DO $$
BEGIN
  IF (SELECT count(*) FROM user_companies
      WHERE user_id = '10000000-0000-4000-8000-000000000003'
        AND company_id = 'a0000000-0000-4000-8000-00000000000a') <> 1 THEN
    RAISE EXCEPTION 'FALHOU: prof1 não lê o próprio vínculo com o Salão A';
  END IF;
  IF (SELECT count(*) FROM companies WHERE id = 'a0000000-0000-4000-8000-00000000000a') <> 1 THEN
    RAISE EXCEPTION 'FALHOU: prof1 não lê a linha do Salão A em companies';
  END IF;
END $$;

-- -------------------------------------------------------------------------
-- TESTE 3: prof1 não consegue criar conta a receber no Salão A
-- -------------------------------------------------------------------------
DO $$
DECLARE
  v_inseriu BOOLEAN := false;
  v_linhas BIGINT;
BEGIN
  UPDATE receivables SET description = 'TESTE invasão'
  WHERE company_id = 'a0000000-0000-4000-8000-00000000000a';
  GET DIAGNOSTICS v_linhas = ROW_COUNT;
  IF v_linhas > 0 THEN
    RAISE EXCEPTION 'FALHOU: prof1 (profissional) alterou % conta(s) a receber do Salão A', v_linhas;
  END IF;

  DELETE FROM payables WHERE company_id = 'a0000000-0000-4000-8000-00000000000a';
  GET DIAGNOSTICS v_linhas = ROW_COUNT;
  IF v_linhas > 0 THEN
    RAISE EXCEPTION 'FALHOU: prof1 (profissional) apagou % conta(s) a pagar do Salão A', v_linhas;
  END IF;

  BEGIN
    INSERT INTO receivables (company_id, client_name, description, amount, due_date, month_ref)
    VALUES ('a0000000-0000-4000-8000-00000000000a', 'TESTE', 'TESTE invasão', 1.00, '2026-12-15', '2026-12');
    v_inseriu := true;
  EXCEPTION WHEN insufficient_privilege THEN
    v_inseriu := false;
  END;
  IF v_inseriu THEN
    RAISE EXCEPTION 'FALHOU: prof1 (profissional) conseguiu criar conta a receber no Salão A';
  END IF;
END $$;

-- -------------------------------------------------------------------------
-- TESTE 4: prof1 como admin do MEI B continua vendo os dados de B
-- -------------------------------------------------------------------------
DO $$
BEGIN
  IF (SELECT count(*) FROM receivables WHERE company_id = 'b0000000-0000-4000-8000-00000000000b') <> 1 THEN
    RAISE EXCEPTION 'FALHOU: prof1 não vê o contas a receber do próprio MEI B';
  END IF;
END $$;

-- -------------------------------------------------------------------------
-- TESTE 5: prof2 (só profissional no Salão A) também não vê nada
-- -------------------------------------------------------------------------
SELECT set_config('request.jwt.claims',
  json_build_object('sub', '10000000-0000-4000-8000-000000000004', 'role', 'authenticated')::text, true);

DO $$
BEGIN
  IF (SELECT count(*) FROM receivables WHERE company_id = 'a0000000-0000-4000-8000-00000000000a') <> 0 THEN
    RAISE EXCEPTION 'FALHOU: prof2 (profissional) vê contas a receber do Salão A';
  END IF;
END $$;

-- -------------------------------------------------------------------------
-- TESTE 6: admin_a e operador_a continuam vendo tudo do Salão A
-- -------------------------------------------------------------------------
SELECT set_config('request.jwt.claims',
  json_build_object('sub', '10000000-0000-4000-8000-000000000001', 'role', 'authenticated')::text, true);

DO $$
DECLARE
  v_table TEXT;
  v_count BIGINT;
BEGIN
  FOREACH v_table IN ARRAY ARRAY['receivables', 'payables', 'transactions', 'beauty_orders',
    'beauty_order_items', 'beauty_appointments', 'beauty_commission_settlements',
    'customers', 'beauty_crm_contacts', 'inventory_items',
    'ops_client_vault', 'ops_tasks', 'ops_company_contracts']
  LOOP
    EXECUTE format('SELECT count(*) FROM %I WHERE company_id = $1', v_table)
      INTO v_count USING 'a0000000-0000-4000-8000-00000000000a'::uuid;
    IF v_count = 0 THEN
      RAISE EXCEPTION 'FALHOU: admin_a não vê % do Salão A', v_table;
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM storage.objects
      WHERE bucket_id = 'financial_docs' AND name = 'a0000000-0000-4000-8000-00000000000a/x') <> 1 THEN
    RAISE EXCEPTION 'FALHOU: admin_a não vê o arquivo do Salão A no storage';
  END IF;
  IF (SELECT count(*) FROM receivables WHERE company_id = 'b0000000-0000-4000-8000-00000000000b') <> 0 THEN
    RAISE EXCEPTION 'FALHOU: admin_a vê contas a receber do MEI B';
  END IF;
END $$;

SELECT set_config('request.jwt.claims',
  json_build_object('sub', '10000000-0000-4000-8000-000000000002', 'role', 'authenticated')::text, true);

DO $$
DECLARE
  v_table TEXT;
  v_count BIGINT;
BEGIN
  FOREACH v_table IN ARRAY ARRAY['receivables', 'payables', 'transactions', 'beauty_orders',
    'beauty_order_items', 'beauty_appointments', 'beauty_commission_settlements',
    'customers', 'beauty_crm_contacts', 'inventory_items',
    'ops_client_vault', 'ops_tasks', 'ops_company_contracts']
  LOOP
    EXECUTE format('SELECT count(*) FROM %I WHERE company_id = $1', v_table)
      INTO v_count USING 'a0000000-0000-4000-8000-00000000000a'::uuid;
    IF v_count = 0 THEN
      RAISE EXCEPTION 'FALHOU: operador_a não vê % do Salão A', v_table;
    END IF;
  END LOOP;
END $$;

-- -------------------------------------------------------------------------
-- TESTE 7: outsider (sem empresa) não vê nada de A nem de B
-- -------------------------------------------------------------------------
SELECT set_config('request.jwt.claims',
  json_build_object('sub', '10000000-0000-4000-8000-000000000005', 'role', 'authenticated')::text, true);

DO $$
DECLARE
  v_table TEXT;
  v_count BIGINT;
BEGIN
  FOREACH v_table IN ARRAY ARRAY['receivables', 'payables', 'transactions', 'beauty_orders',
    'beauty_order_items', 'beauty_appointments', 'beauty_commission_settlements',
    'customers', 'beauty_crm_contacts', 'inventory_items',
    'ops_client_vault', 'ops_tasks', 'ops_company_contracts']
  LOOP
    EXECUTE format('SELECT count(*) FROM %I WHERE company_id = ANY($1)', v_table)
      INTO v_count USING ARRAY['a0000000-0000-4000-8000-00000000000a', 'b0000000-0000-4000-8000-00000000000b']::uuid[];
    IF v_count <> 0 THEN
      RAISE EXCEPTION 'FALHOU: outsider vê % linha(s) de %', v_count, v_table;
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM storage.objects
      WHERE bucket_id = 'financial_docs' AND name = 'a0000000-0000-4000-8000-00000000000a/x') <> 0 THEN
    RAISE EXCEPTION 'FALHOU: outsider vê arquivo do Salão A no storage';
  END IF;
END $$;

RESET ROLE;

-- =========================================================================
-- TASK 3: funções de leitura do profissional (migration 060)
-- =========================================================================
-- Mais personagens:
--   cliente X  = só atendido por prof2
--   cliente Y  = atendido por prof1 (agendamento e comanda fechada)
-- -------------------------------------------------------------------------
-- FIXTURES 060 (como postgres)
-- -------------------------------------------------------------------------
SELECT set_config('request.jwt.claims',
  json_build_object('sub', '10000000-0000-4000-8000-000000000001', 'role', 'authenticated')::text, true);

-- A comanda f...01 (aberta) passa a ter sido aberta agora, para contar como "de hoje"
UPDATE beauty_orders SET opened_at = now() WHERE id = 'f0000000-0000-4000-8000-000000000001';

INSERT INTO beauty_services (id, company_id, name, price, is_active) VALUES
  ('d0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-00000000000a', 'TESTE Coloração', 200.00, false);

INSERT INTO customers (id, company_id, name, phone) VALUES
  ('e0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-00000000000a', 'TESTE Xênia Prado', '11922220000'),
  ('e0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-00000000000a', 'TESTE Júlia Yara',  '11933330000'),
  -- W: ligado a prof1 só pelo telefone (agendamento sem cadastro, telefone com outra formatação)
  ('e0000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-00000000000a', 'TESTE Wagner Fone', '11944440000'),
  -- Z: ligado a prof2 só pelo telefone
  ('e0000000-0000-4000-8000-000000000005', 'a0000000-0000-4000-8000-00000000000a', 'TESTE Zélia Outra', '11955550000');

INSERT INTO beauty_appointments (id, company_id, customer_id, professional_id, service_id, start_time, end_time, customer_name, customer_phone) VALUES
  ('90000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000a', 'e0000000-0000-4000-8000-000000000003',
   'c0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001',
   '2026-12-21 10:00-03', '2026-12-21 10:30-03', 'TESTE Júlia Yara', '11933330000'),
  ('90000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-00000000000a', 'e0000000-0000-4000-8000-000000000002',
   'c0000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000000001',
   '2026-12-21 11:00-03', '2026-12-21 11:30-03', 'TESTE Xênia Prado', '11922220000'),
  -- de prof1, sem cadastro do cliente (customer_id NULL)
  ('90000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-00000000000a', NULL,
   'c0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001',
   '2026-12-22 09:00-03', '2026-12-22 09:30-03', 'TESTE Wagner Fone', '(11) 94444-0000'),
  -- de prof2, sem cadastro do cliente (customer_id NULL)
  ('90000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-00000000000a', NULL,
   'c0000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000000001',
   '2026-12-21 15:00-03', '2026-12-21 15:30-03', 'TESTE Zélia Outra', '11 95555-0000');

INSERT INTO beauty_schedule_blocks (id, company_id, professional_id, title, start_time, end_time) VALUES
  ('91000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000a', 'c0000000-0000-4000-8000-000000000001',
   'TESTE Almoço P1', '2026-12-21 12:00-03', '2026-12-21 13:00-03'),
  ('91000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-00000000000a', 'c0000000-0000-4000-8000-000000000002',
   'TESTE Folga P2', '2026-12-21 14:00-03', '2026-12-21 18:00-03');

INSERT INTO beauty_orders (id, company_id, customer_id, customer_name, status, opened_at, closed_at, opened_by_professional_id) VALUES
  -- fechada, com item de prof1 e de prof2
  ('f0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-00000000000a', 'e0000000-0000-4000-8000-000000000003',
   'TESTE Júlia Yara', 'closed', '2026-12-10 09:00-03', '2026-12-10 10:00-03', NULL),
  -- aberta em outro dia, aberta por prof1
  ('f0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-00000000000a', 'e0000000-0000-4000-8000-000000000003',
   'TESTE Júlia Yara', 'open', '2026-11-01 09:00-03', NULL, 'c0000000-0000-4000-8000-000000000001'),
  -- aberta em outro dia, não foi prof1 quem abriu
  ('f0000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-00000000000a', 'e0000000-0000-4000-8000-000000000002',
   'TESTE Xênia Prado', 'open', '2026-11-01 09:00-03', NULL, NULL);

INSERT INTO beauty_commission_settlements (id, company_id, professional_id, period_start, period_end) VALUES
  ('80000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-00000000000a', 'c0000000-0000-4000-8000-000000000002',
   '2026-12-01', '2026-12-15');

INSERT INTO beauty_order_items (id, company_id, order_id, item_type, service_id, professional_id, item_name,
                                unit_price, subtotal, commission_pct, salon_amount, professional_amount,
                                settlement_status, settlement_id) VALUES
  ('70000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000a', 'f0000000-0000-4000-8000-000000000002',
   'service', 'd0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'TESTE Corte',
   100.00, 100.00, 50.00, 50.00, 50.00, 'pending', NULL),
  ('70000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-00000000000a', 'f0000000-0000-4000-8000-000000000002',
   'service', 'd0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', 'TESTE Escova P2',
   80.00, 80.00, 40.00, 48.00, 32.00, 'settled', '80000000-0000-4000-8000-000000000002');

-- -------------------------------------------------------------------------
-- TESTE 8: prof1 lê só o que é dele (telefone escondido por padrão)
-- -------------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims',
  json_build_object('sub', '10000000-0000-4000-8000-000000000003', 'role', 'authenticated')::text, true);

DO $$
DECLARE
  v_a UUID := 'a0000000-0000-4000-8000-00000000000a';
  v_count BIGINT;
  v_json JSONB;
BEGIN
  -- Quem sou eu
  IF pro_current_professional_id(v_a) <> 'c0000000-0000-4000-8000-000000000001' THEN
    RAISE EXCEPTION 'FALHOU: pro_current_professional_id não devolve o cadastro de prof1';
  END IF;

  -- Agenda: 3 agendamentos + 1 bloqueio dele; nada de prof2
  SELECT count(*) INTO v_count FROM pro_my_agenda(v_a, '2026-12-19 00:00-03', '2026-12-23 00:00-03');
  IF v_count <> 4 THEN
    RAISE EXCEPTION 'FALHOU: agenda de prof1 deveria ter 4 linhas, veio %', v_count;
  END IF;
  IF EXISTS (SELECT 1 FROM pro_my_agenda(v_a, '2026-12-19 00:00-03', '2026-12-23 00:00-03')
             WHERE id IN ('90000000-0000-4000-8000-000000000002', '90000000-0000-4000-8000-000000000004',
                          '91000000-0000-4000-8000-000000000002')) THEN
    RAISE EXCEPTION 'FALHOU: agenda de prof1 traz agendamento ou bloqueio de prof2';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pro_my_agenda(v_a, '2026-12-19 00:00-03', '2026-12-23 00:00-03')
                 WHERE id = '90000000-0000-4000-8000-000000000001' AND kind = 'appointment'
                   AND title = 'TESTE Corte' AND customer_phone IS NULL) THEN
    RAISE EXCEPTION 'FALHOU: agendamento de Y na agenda de prof1 sem título do serviço ou com telefone visível';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pro_my_agenda(v_a, '2026-12-19 00:00-03', '2026-12-23 00:00-03')
                 WHERE id = '90000000-0000-4000-8000-000000000003' AND customer_phone IS NULL) THEN
    RAISE EXCEPTION 'FALHOU: agendamento sem cadastro de prof1 mostra telefone sem permissão';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pro_my_agenda(v_a, '2026-12-19 00:00-03', '2026-12-23 00:00-03')
                 WHERE id = '91000000-0000-4000-8000-000000000001' AND kind = 'block') THEN
    RAISE EXCEPTION 'FALHOU: bloqueio de prof1 não aparece na agenda dele';
  END IF;

  -- Catálogo: só serviços ativos
  IF EXISTS (SELECT 1 FROM pro_my_services(v_a) WHERE id = 'd0000000-0000-4000-8000-000000000002') THEN
    RAISE EXCEPTION 'FALHOU: catálogo de prof1 traz serviço inativo';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pro_my_services(v_a) WHERE id = 'd0000000-0000-4000-8000-000000000001') THEN
    RAISE EXCEPTION 'FALHOU: catálogo de prof1 não traz serviço ativo';
  END IF;

  -- Busca de clientes: só os dele, sem acento/maiúscula, 2+ letras
  SELECT count(*) INTO v_count FROM pro_search_customers(v_a, 'xenia');
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'FALHOU: prof1 acha o cliente X (só atendido por prof2)';
  END IF;
  SELECT count(*) INTO v_count FROM pro_search_customers(v_a, 'teste');
  IF v_count <> 3 THEN
    RAISE EXCEPTION 'FALHOU: busca "teste" de prof1 deveria achar 3 clientes dele, achou %', v_count;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pro_search_customers(v_a, 'wagner')
                 WHERE customer_id = 'e0000000-0000-4000-8000-000000000004' AND phone IS NULL) THEN
    RAISE EXCEPTION 'FALHOU: busca não acha cliente ligado a prof1 só pelo telefone (ou mostra telefone sem permissão)';
  END IF;
  SELECT count(*) INTO v_count FROM pro_search_customers(v_a, 'zelia');
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'FALHOU: prof1 acha cliente ligado só a prof2 pelo telefone';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pro_search_customers(v_a, 'JULIA')
                 WHERE customer_id = 'e0000000-0000-4000-8000-000000000003' AND phone IS NULL) THEN
    RAISE EXCEPTION 'FALHOU: busca "JULIA" não acha Júlia (sem acento) ou mostra telefone sem permissão';
  END IF;
  SELECT count(*) INTO v_count FROM pro_search_customers(v_a, 'j');
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'FALHOU: busca com 1 letra deveria voltar vazia';
  END IF;

  -- Comandas abertas: a de hoje (não é dele) + a que ele abriu em outro dia
  IF (SELECT count(*) FROM pro_open_orders_today(v_a)
      WHERE (order_id = 'f0000000-0000-4000-8000-000000000001' AND NOT is_mine)
         OR (order_id = 'f0000000-0000-4000-8000-000000000003' AND is_mine)) <> 2 THEN
    RAISE EXCEPTION 'FALHOU: comandas abertas de prof1 não trazem a de hoje e a aberta por ele';
  END IF;
  IF EXISTS (SELECT 1 FROM pro_open_orders_today(v_a)
             WHERE order_id IN ('f0000000-0000-4000-8000-000000000002', 'f0000000-0000-4000-8000-000000000004')) THEN
    RAISE EXCEPTION 'FALHOU: comandas abertas de prof1 trazem comanda fechada ou aberta em outro dia por outra pessoa';
  END IF;

  -- Comandas dele: só os itens dele
  IF NOT EXISTS (SELECT 1 FROM pro_my_orders(v_a, '2026-12-01', '2026-12-31')
                 WHERE item_id = '70000000-0000-4000-8000-000000000001') THEN
    RAISE EXCEPTION 'FALHOU: comandas de prof1 não trazem o item dele';
  END IF;
  IF EXISTS (SELECT 1 FROM pro_my_orders(v_a, '2026-12-01', '2026-12-31')
             WHERE item_id = '70000000-0000-4000-8000-000000000002') THEN
    RAISE EXCEPTION 'FALHOU: comandas de prof1 trazem item de prof2';
  END IF;

  -- Extrato: acertos e itens só dele, sem "policies"
  v_json := pro_my_statement(v_a, '2026-12-01', '2026-12-31');
  IF jsonb_array_length(v_json->'settlements') < 1 THEN
    RAISE EXCEPTION 'FALHOU: extrato de prof1 não traz o acerto dele';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_json->'settlements') e
             WHERE e->>'id' = '80000000-0000-4000-8000-000000000002' OR e ? 'policies') THEN
    RAISE EXCEPTION 'FALHOU: extrato de prof1 traz acerto de prof2 ou as políticas do salão';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_json->'items') e
                 WHERE e->>'item_id' = '70000000-0000-4000-8000-000000000001') THEN
    RAISE EXCEPTION 'FALHOU: extrato de prof1 não traz o item dele';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_json->'items') e
             WHERE e->>'item_id' = '70000000-0000-4000-8000-000000000002') THEN
    RAISE EXCEPTION 'FALHOU: extrato de prof1 traz item de prof2';
  END IF;
END $$;

-- -------------------------------------------------------------------------
-- TESTE 9: pro_phone_for não pode ser chamada direto; prof1 não é
--          profissional no MEI B
-- -------------------------------------------------------------------------
DO $$
DECLARE
  v_bloqueou BOOLEAN := false;
BEGIN
  BEGIN
    PERFORM pro_phone_for('c0000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000003', 'x');
  EXCEPTION WHEN insufficient_privilege THEN
    v_bloqueou := true;
  END;
  IF NOT v_bloqueou THEN
    RAISE EXCEPTION 'FALHOU: usuário logado consegue chamar pro_phone_for direto';
  END IF;

  v_bloqueou := false;
  BEGIN
    PERFORM pro_my_services('b0000000-0000-4000-8000-00000000000b');
  EXCEPTION WHEN OTHERS THEN
    v_bloqueou := SQLERRM LIKE '%NAO_E_PROFISSIONAL%';
  END;
  IF NOT v_bloqueou THEN
    RAISE EXCEPTION 'FALHOU: prof1 (admin no MEI B) passa como profissional no MEI B';
  END IF;
END $$;

-- -------------------------------------------------------------------------
-- TESTE 10: com "pode ver telefone" ligado, prof1 vê o telefone de Y
-- -------------------------------------------------------------------------
RESET ROLE;
UPDATE beauty_professionals SET can_view_client_phone = true WHERE id = 'c0000000-0000-4000-8000-000000000001';
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims',
  json_build_object('sub', '10000000-0000-4000-8000-000000000003', 'role', 'authenticated')::text, true);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pro_my_agenda('a0000000-0000-4000-8000-00000000000a', '2026-12-19 00:00-03', '2026-12-23 00:00-03')
                 WHERE id = '90000000-0000-4000-8000-000000000001' AND customer_phone = '11933330000') THEN
    RAISE EXCEPTION 'FALHOU: com permissão, prof1 não vê o telefone de Y na agenda';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pro_search_customers('a0000000-0000-4000-8000-00000000000a', 'júlia')
                 WHERE customer_id = 'e0000000-0000-4000-8000-000000000003' AND phone = '11933330000') THEN
    RAISE EXCEPTION 'FALHOU: com permissão, prof1 não vê o telefone de Y na busca';
  END IF;
  -- (a) agendamento dele sem cadastro do cliente: telefone aparece
  IF NOT EXISTS (SELECT 1 FROM pro_my_agenda('a0000000-0000-4000-8000-00000000000a', '2026-12-19 00:00-03', '2026-12-23 00:00-03')
                 WHERE id = '90000000-0000-4000-8000-000000000003' AND customer_phone = '(11) 94444-0000') THEN
    RAISE EXCEPTION 'FALHOU: com permissão, prof1 não vê o telefone do agendamento dele sem cadastro';
  END IF;
  -- (b) cliente ligado a ele só pelo telefone: aparece na busca, com telefone
  IF NOT EXISTS (SELECT 1 FROM pro_search_customers('a0000000-0000-4000-8000-00000000000a', 'wagner')
                 WHERE customer_id = 'e0000000-0000-4000-8000-000000000004' AND phone = '11944440000') THEN
    RAISE EXCEPTION 'FALHOU: com permissão, prof1 não acha (com telefone) o cliente ligado a ele só pelo telefone';
  END IF;
  -- (c) clientes só de prof2 (por cadastro ou por telefone): continuam fora
  IF EXISTS (SELECT 1 FROM pro_search_customers('a0000000-0000-4000-8000-00000000000a', 'xenia'))
     OR EXISTS (SELECT 1 FROM pro_search_customers('a0000000-0000-4000-8000-00000000000a', 'zelia')) THEN
    RAISE EXCEPTION 'FALHOU: com permissão, prof1 acha cliente que é só de prof2';
  END IF;
  IF EXISTS (SELECT 1 FROM pro_my_agenda('a0000000-0000-4000-8000-00000000000a', '2026-12-19 00:00-03', '2026-12-23 00:00-03')
             WHERE customer_phone IN ('11922220000', '11 95555-0000')) THEN
    RAISE EXCEPTION 'FALHOU: com permissão, prof1 vê telefone de cliente que é só de prof2';
  END IF;
END $$;

-- -------------------------------------------------------------------------
-- TESTE 11: operador_a (não é profissional) é barrado em todas as pro_*
-- -------------------------------------------------------------------------
SELECT set_config('request.jwt.claims',
  json_build_object('sub', '10000000-0000-4000-8000-000000000002', 'role', 'authenticated')::text, true);

DO $$
DECLARE
  v_call TEXT;
  v_bloqueou BOOLEAN;
BEGIN
  FOREACH v_call IN ARRAY ARRAY[
    'SELECT pro_current_professional_id(%L)',
    'SELECT * FROM pro_my_services(%L)',
    'SELECT * FROM pro_my_agenda(%L, now(), now() + interval ''7 days'')',
    'SELECT * FROM pro_search_customers(%L, ''teste'')',
    'SELECT * FROM pro_open_orders_today(%L)',
    'SELECT * FROM pro_my_orders(%L, ''2026-12-01'', ''2026-12-31'')',
    'SELECT pro_my_statement(%L, ''2026-12-01'', ''2026-12-31'')']
  LOOP
    v_bloqueou := false;
    BEGIN
      EXECUTE format(v_call, 'a0000000-0000-4000-8000-00000000000a');
    EXCEPTION WHEN OTHERS THEN
      v_bloqueou := SQLERRM LIKE '%NAO_E_PROFISSIONAL%';
    END;
    IF NOT v_bloqueou THEN
      RAISE EXCEPTION 'FALHOU: operador_a não foi barrado com NAO_E_PROFISSIONAL em: %', v_call;
    END IF;
  END LOOP;
END $$;

-- -------------------------------------------------------------------------
-- TESTE 12: prof1 com cadastro inativo é barrado
-- -------------------------------------------------------------------------
RESET ROLE;
UPDATE beauty_professionals SET is_active = false WHERE id = 'c0000000-0000-4000-8000-000000000001';
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims',
  json_build_object('sub', '10000000-0000-4000-8000-000000000003', 'role', 'authenticated')::text, true);

DO $$
DECLARE
  v_bloqueou BOOLEAN := false;
BEGIN
  BEGIN
    PERFORM pro_my_services('a0000000-0000-4000-8000-00000000000a');
  EXCEPTION WHEN OTHERS THEN
    v_bloqueou := SQLERRM LIKE '%NAO_E_PROFISSIONAL%';
  END;
  IF NOT v_bloqueou THEN
    RAISE EXCEPTION 'FALHOU: prof1 com cadastro inativo não foi barrado';
  END IF;
END $$;

-- -------------------------------------------------------------------------
-- TESTE 13: prof1 removido da equipe (sem linha em user_companies) é barrado
-- -------------------------------------------------------------------------
RESET ROLE;
UPDATE beauty_professionals SET is_active = true WHERE id = 'c0000000-0000-4000-8000-000000000001';
DELETE FROM user_companies
WHERE user_id = '10000000-0000-4000-8000-000000000003' AND company_id = 'a0000000-0000-4000-8000-00000000000a';
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims',
  json_build_object('sub', '10000000-0000-4000-8000-000000000003', 'role', 'authenticated')::text, true);

DO $$
DECLARE
  v_bloqueou BOOLEAN := false;
BEGIN
  BEGIN
    PERFORM pro_my_services('a0000000-0000-4000-8000-00000000000a');
  EXCEPTION WHEN OTHERS THEN
    v_bloqueou := SQLERRM LIKE '%NAO_E_PROFISSIONAL%';
  END;
  IF NOT v_bloqueou THEN
    RAISE EXCEPTION 'FALHOU: prof1 removido da equipe não foi barrado';
  END IF;
END $$;

-- Devolve prof1 à equipe (para os próximos blocos de teste)
RESET ROLE;
INSERT INTO user_companies (user_id, company_id, role) VALUES
  ('10000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-00000000000a', 'professional');

-- =========================================================================
-- TASK 4: funções de escrita do profissional (migration 062)
-- =========================================================================
-- Ids criados pelas funções passam de um bloco para o outro em
-- configurações da transação (teste.*).
-- -------------------------------------------------------------------------
-- FIXTURES 062 (como postgres)
-- -------------------------------------------------------------------------
SELECT set_config('request.jwt.claims',
  json_build_object('sub', '10000000-0000-4000-8000-000000000001', 'role', 'authenticated')::text, true);

-- prof1 com 60% de comissão própria
UPDATE beauty_professionals SET default_commission_pct = 60.00 WHERE id = 'c0000000-0000-4000-8000-000000000001';

-- Comanda de hoje da recepção (f...01) com produto e desconto, para conferir a conta do total
UPDATE beauty_orders SET total_products = 20.00, total_discount = 10.00 WHERE id = 'f0000000-0000-4000-8000-000000000001';

-- Serviço com 30% próprio, 45 min + 15 de intervalo, com ficha técnica
INSERT INTO beauty_services (id, company_id, name, price, default_commission_pct, duration_minutes, buffer_minutes) VALUES
  ('d0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-00000000000a', 'TESTE Escova', 80.00, 30.00, 45, 15);

INSERT INTO inventory_items (id, company_id, name, unit, is_active) VALUES
  ('60000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000a', 'TESTE Tinta',       'g',  true),
  ('60000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-00000000000a', 'TESTE Tinta Velha', 'ml', false);

INSERT INTO beauty_service_materials (company_id, service_id, inventory_item_id, quantity) VALUES
  ('a0000000-0000-4000-8000-00000000000a', 'd0000000-0000-4000-8000-000000000003', '60000000-0000-4000-8000-000000000001', 12.5),
  ('a0000000-0000-4000-8000-00000000000a', 'd0000000-0000-4000-8000-000000000003', '60000000-0000-4000-8000-000000000002', 3);

-- V: cliente de ninguém (para o teste de telefone igual com nome diferente)
INSERT INTO customers (id, company_id, name, phone) VALUES
  ('e0000000-0000-4000-8000-000000000006', 'a0000000-0000-4000-8000-00000000000a', 'TESTE Vera Lúcia', '11966660000');

-- U: ligado a prof1 SÓ por item dele em comanda FECHADA (controle positivo da regra)
INSERT INTO customers (id, company_id, name, phone) VALUES
  ('e0000000-0000-4000-8000-000000000007', 'a0000000-0000-4000-8000-00000000000a', 'TESTE Ulisses Fecha', '11977775555');

INSERT INTO beauty_orders (id, company_id, customer_id, customer_name, status, opened_at, closed_at) VALUES
  -- fechada, cliente U, com item de prof1 (abaixo)
  ('f0000000-0000-4000-8000-000000000007', 'a0000000-0000-4000-8000-00000000000a', 'e0000000-0000-4000-8000-000000000007',
   'TESTE Ulisses Fecha', 'closed', '2026-12-05 09:00-03', '2026-12-05 10:00-03'),
  -- aberta HOJE pela recepção, cliente X (que prof1 nunca atendeu)
  ('f0000000-0000-4000-8000-000000000006', 'a0000000-0000-4000-8000-00000000000a', 'e0000000-0000-4000-8000-000000000002',
   'TESTE Xênia Prado', 'open', now(), NULL);

INSERT INTO beauty_order_items (id, company_id, order_id, item_type, service_id, professional_id, item_name,
                                unit_price, subtotal, commission_pct, salon_amount, professional_amount) VALUES
  ('70000000-0000-4000-8000-000000000006', 'a0000000-0000-4000-8000-00000000000a', 'f0000000-0000-4000-8000-000000000007',
   'service', 'd0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'TESTE Corte U',
   100.00, 100.00, 60.00, 40.00, 60.00);

-- Comanda aberta ONTEM pela recepção
INSERT INTO beauty_orders (id, company_id, customer_id, customer_name, status, opened_at) VALUES
  ('f0000000-0000-4000-8000-000000000005', 'a0000000-0000-4000-8000-00000000000a', 'e0000000-0000-4000-8000-000000000003',
   'TESTE Júlia Yara', 'open', now() - interval '1 day');

INSERT INTO beauty_commission_settlements (id, company_id, professional_id, period_start, period_end) VALUES
  ('80000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000a', 'c0000000-0000-4000-8000-000000000001',
   '2026-11-01', '2026-11-15');

INSERT INTO beauty_order_items (id, company_id, order_id, item_type, service_id, professional_id, item_name,
                                unit_price, subtotal, commission_pct, salon_amount, professional_amount,
                                settlement_status, settlement_id) VALUES
  -- de prof2, pendente, na comanda de hoje
  ('70000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-00000000000a', 'f0000000-0000-4000-8000-000000000001',
   'service', 'd0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', 'TESTE Corte P2',
   100.00, 100.00, 50.00, 50.00, 50.00, 'pending', NULL),
  -- de prof1, já acertado, na comanda aberta por ele
  ('70000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-00000000000a', 'f0000000-0000-4000-8000-000000000003',
   'service', 'd0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'TESTE Corte acertado',
   100.00, 100.00, 50.00, 50.00, 50.00, 'settled', '80000000-0000-4000-8000-000000000001'),
  -- PRODUTO marcado com prof1, pendente, na comanda aberta por ele (não é serviço: não pode remover)
  ('70000000-0000-4000-8000-000000000005', 'a0000000-0000-4000-8000-00000000000a', 'f0000000-0000-4000-8000-000000000003',
   'product', NULL, 'c0000000-0000-4000-8000-000000000001', 'TESTE Produto',
   30.00, 30.00, 0.00, 30.00, 0.00, 'pending', NULL);

-- -------------------------------------------------------------------------
-- TESTE 14: prof1 mexe na própria agenda e nos próprios bloqueios
-- -------------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims',
  json_build_object('sub', '10000000-0000-4000-8000-000000000003', 'role', 'authenticated')::text, true);

DO $$
DECLARE
  v_a UUID := 'a0000000-0000-4000-8000-00000000000a';
  v_escova UUID := 'd0000000-0000-4000-8000-000000000003';
  v_corte UUID := 'd0000000-0000-4000-8000-000000000001';
  v_appt1 UUID;
  v_id UUID;
  v_cliente UUID;
  v_rea UUID;
  v_err TEXT;
BEGIN
  -- Horário livre: cria (fim = início + 45 + 15)
  v_appt1 := pro_save_appointment(v_a, NULL, v_escova, '2026-12-28 10:00-03', NULL, 'TESTE Nova Ana', '11977770000', 'TESTE obs');
  PERFORM set_config('teste.appt1', v_appt1::text, true);
  IF NOT EXISTS (SELECT 1 FROM pro_my_agenda(v_a, '2026-12-28 00:00-03', '2026-12-29 00:00-03')
                 WHERE id = v_appt1 AND kind = 'appointment' AND status = 'confirmed'
                   AND start_time = '2026-12-28 10:00-03' AND end_time = '2026-12-28 11:00-03') THEN
    RAISE EXCEPTION 'FALHOU: agendamento novo de prof1 não aparece certo na agenda (status/fim)';
  END IF;

  -- Em cima de outro agendamento dele: HORARIO_INDISPONIVEL
  v_err := NULL;
  BEGIN
    PERFORM pro_save_appointment(v_a, NULL, v_corte, '2026-12-28 10:30-03', NULL, 'TESTE Encaixe', '11977771111', NULL);
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM;
  END;
  IF coalesce(v_err, '') NOT LIKE '%HORARIO_INDISPONIVEL%' THEN
    RAISE EXCEPTION 'FALHOU: agendamento em cima de outro de prof1 não deu HORARIO_INDISPONIVEL (veio: %)', coalesce(v_err, 'sem erro');
  END IF;

  -- Encostado no fim do outro (11:00) é livre
  PERFORM pro_save_appointment(v_a, NULL, v_corte, '2026-12-28 11:00-03', NULL, 'TESTE Encaixe', '11977771111', NULL);

  -- Bloqueio dele: cria e aparece na agenda
  v_id := pro_save_block(v_a, NULL, 'TESTE Médico', '2026-12-28 14:00-03', '2026-12-28 15:00-03', NULL);
  PERFORM set_config('teste.block1', v_id::text, true);
  IF NOT EXISTS (SELECT 1 FROM pro_my_agenda(v_a, '2026-12-28 00:00-03', '2026-12-29 00:00-03')
                 WHERE id = v_id AND kind = 'block' AND title = 'TESTE Médico') THEN
    RAISE EXCEPTION 'FALHOU: bloqueio criado por prof1 não aparece na agenda dele';
  END IF;

  -- Em cima do bloqueio: HORARIO_BLOQUEADO
  v_err := NULL;
  BEGIN
    PERFORM pro_save_appointment(v_a, NULL, v_corte, '2026-12-28 14:30-03', NULL, 'TESTE Encaixe', '11977771111', NULL);
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM;
  END;
  IF coalesce(v_err, '') NOT LIKE '%HORARIO_BLOQUEADO%' THEN
    RAISE EXCEPTION 'FALHOU: agendamento em cima de bloqueio de prof1 não deu HORARIO_BLOQUEADO (veio: %)', coalesce(v_err, 'sem erro');
  END IF;

  -- Editar o próprio agendamento para um horário que cruza o antigo: ignora ele mesmo.
  -- Cliente escolhido pela busca (o cadastro novo já é "dele").
  SELECT customer_id INTO v_cliente FROM pro_search_customers(v_a, 'nova ana');
  IF v_cliente IS NULL THEN
    RAISE EXCEPTION 'FALHOU: cliente cadastrado pelo agendamento de prof1 não aparece na busca dele';
  END IF;
  PERFORM pro_save_appointment(v_a, v_appt1, v_escova, '2026-12-28 09:45-03', v_cliente, NULL, NULL, 'TESTE obs 2');
  IF NOT EXISTS (SELECT 1 FROM pro_my_agenda(v_a, '2026-12-28 00:00-03', '2026-12-29 00:00-03')
                 WHERE id = v_appt1 AND start_time = '2026-12-28 09:45-03' AND end_time = '2026-12-28 10:45-03'
                   AND customer_id = v_cliente AND notes = 'TESTE obs 2') THEN
    RAISE EXCEPTION 'FALHOU: edição do agendamento de prof1 não foi gravada';
  END IF;

  -- Editar agendamento de prof2: AGENDAMENTO_NAO_ENCONTRADO
  v_err := NULL;
  BEGIN
    PERFORM pro_save_appointment(v_a, '90000000-0000-4000-8000-000000000002', v_corte, '2026-12-30 10:00-03',
                                 NULL, 'TESTE Invasão', '11900000000', NULL);
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM;
  END;
  IF coalesce(v_err, '') NOT LIKE '%AGENDAMENTO_NAO_ENCONTRADO%' THEN
    RAISE EXCEPTION 'FALHOU: prof1 editou agendamento de prof2 (veio: %)', coalesce(v_err, 'sem erro');
  END IF;

  -- Status: o dele muda; o de prof2 dá AGENDAMENTO_NAO_ENCONTRADO; status inválido é recusado
  PERFORM pro_set_appointment_status(v_a, v_appt1, 'in_progress');
  IF NOT EXISTS (SELECT 1 FROM pro_my_agenda(v_a, '2026-12-28 00:00-03', '2026-12-29 00:00-03')
                 WHERE id = v_appt1 AND status = 'in_progress') THEN
    RAISE EXCEPTION 'FALHOU: prof1 não conseguiu mudar o status do próprio agendamento';
  END IF;

  v_err := NULL;
  BEGIN
    PERFORM pro_set_appointment_status(v_a, '90000000-0000-4000-8000-000000000002', 'canceled');
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM;
  END;
  IF coalesce(v_err, '') NOT LIKE '%AGENDAMENTO_NAO_ENCONTRADO%' THEN
    RAISE EXCEPTION 'FALHOU: prof1 mudou status de agendamento de prof2 (veio: %)', coalesce(v_err, 'sem erro');
  END IF;

  v_err := NULL;
  BEGIN
    PERFORM pro_set_appointment_status(v_a, v_appt1, 'qualquer');
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM;
  END;
  IF coalesce(v_err, '') NOT LIKE '%STATUS_INVALIDO%' THEN
    RAISE EXCEPTION 'FALHOU: status inválido não foi recusado (veio: %)', coalesce(v_err, 'sem erro');
  END IF;

  -- Bloqueio de prof2: não edita nem apaga
  v_err := NULL;
  BEGIN
    PERFORM pro_save_block(v_a, '91000000-0000-4000-8000-000000000002', 'TESTE Invasão', '2026-12-21 14:00-03', '2026-12-21 15:00-03', NULL);
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM;
  END;
  IF coalesce(v_err, '') NOT LIKE '%BLOQUEIO_NAO_ENCONTRADO%' THEN
    RAISE EXCEPTION 'FALHOU: prof1 editou bloqueio de prof2 (veio: %)', coalesce(v_err, 'sem erro');
  END IF;

  v_err := NULL;
  BEGIN
    PERFORM pro_delete_block(v_a, '91000000-0000-4000-8000-000000000002');
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM;
  END;
  IF coalesce(v_err, '') NOT LIKE '%BLOQUEIO_NAO_ENCONTRADO%' THEN
    RAISE EXCEPTION 'FALHOU: prof1 apagou bloqueio de prof2 (veio: %)', coalesce(v_err, 'sem erro');
  END IF;

  -- Bloqueio dele: apaga e some da agenda
  PERFORM pro_delete_block(v_a, current_setting('teste.block1')::uuid);
  IF EXISTS (SELECT 1 FROM pro_my_agenda(v_a, '2026-12-28 00:00-03', '2026-12-29 00:00-03')
             WHERE id = current_setting('teste.block1')::uuid) THEN
    RAISE EXCEPTION 'FALHOU: bloqueio apagado por prof1 continua na agenda';
  END IF;

  -- Cliente que não é dele (X, só de prof2): CLIENTE_NAO_ENCONTRADO (horário livre)
  v_err := NULL;
  BEGIN
    PERFORM pro_save_appointment(v_a, NULL, v_corte, '2026-12-29 15:00-03', 'e0000000-0000-4000-8000-000000000002', NULL, NULL, NULL);
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM;
  END;
  IF coalesce(v_err, '') NOT LIKE '%CLIENTE_NAO_ENCONTRADO%' THEN
    RAISE EXCEPTION 'FALHOU: prof1 agendou cliente que não é dele (veio: %)', coalesce(v_err, 'sem erro');
  END IF;

  -- Telefone de Y (outra formatação) e nome de Y (outra caixa/acento): liga a Y
  v_id := pro_save_appointment(v_a, NULL, v_corte, '2026-12-29 10:00-03', NULL, 'teste JULIA yára', '(11) 93333-0000', NULL);
  PERFORM set_config('teste.appt2', v_id::text, true);

  -- Telefone de V (cliente de ninguém) com OUTRO nome: não liga a V, cadastra outro
  -- (conferido no TESTE 15). E V não vira "dele": a busca pelo nome de V não acha
  -- nada e nenhuma linha da agenda aponta para V (regra de telefone da 062, item 9).
  v_id := pro_save_appointment(v_a, NULL, v_corte, '2026-12-29 11:00-03', NULL, 'TESTE Outra Pessoa', '11 96666-0000', NULL);
  PERFORM set_config('teste.appt3', v_id::text, true);
  IF EXISTS (SELECT 1 FROM pro_search_customers(v_a, 'vera')) THEN
    RAISE EXCEPTION 'FALHOU: depois de agendar com o telefone de V, a busca de prof1 por "vera" acha V';
  END IF;
  IF EXISTS (SELECT 1 FROM pro_my_agenda(v_a, '2026-12-01 00:00-03', '2027-01-31 00:00-03')
             WHERE customer_id = 'e0000000-0000-4000-8000-000000000006') THEN
    RAISE EXCEPTION 'FALHOU: agenda de prof1 tem linha ligada a V';
  END IF;
  -- O cliente novo (nome digitado) é dele: aparece na busca
  IF NOT EXISTS (SELECT 1 FROM pro_search_customers(v_a, 'outra pessoa')
                 WHERE customer_id <> 'e0000000-0000-4000-8000-000000000006') THEN
    RAISE EXCEPTION 'FALHOU: cliente novo cadastrado com o telefone de V não aparece na busca de prof1';
  END IF;
  -- Controle positivo do caso antigo: W (agendamento SEM cadastro, só pelo telefone)
  -- continua achado na busca, com telefone (prof1 tem permissão desde o TESTE 10)
  IF NOT EXISTS (SELECT 1 FROM pro_search_customers(v_a, 'wagner')
                 WHERE customer_id = 'e0000000-0000-4000-8000-000000000004' AND phone = '11944440000') THEN
    RAISE EXCEPTION 'FALHOU: com a regra nova, prof1 deixou de achar W (caso antigo, só pelo telefone)';
  END IF;

  -- Sem horário: HORARIO_OBRIGATORIO
  v_err := NULL;
  BEGIN
    PERFORM pro_save_appointment(v_a, NULL, v_corte, NULL, NULL, 'TESTE Sem Hora', '11977773333', NULL);
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM;
  END;
  IF coalesce(v_err, '') NOT LIKE '%HORARIO_OBRIGATORIO%' THEN
    RAISE EXCEPTION 'FALHOU: agendamento sem horário não deu HORARIO_OBRIGATORIO (veio: %)', coalesce(v_err, 'sem erro');
  END IF;

  -- Reativar cancelado: A cancelado, B no mesmo horário (só cruza um cancelado: pode),
  -- reconfirmar A dá HORARIO_INDISPONIVEL; com B cancelado, A volta.
  v_rea := pro_save_appointment(v_a, NULL, v_corte, '2026-12-30 10:00-03', NULL, 'TESTE Reativa', '11977772222', NULL);
  PERFORM pro_set_appointment_status(v_a, v_rea, 'canceled');
  v_id := pro_save_appointment(v_a, NULL, v_corte, '2026-12-30 10:00-03', NULL, 'TESTE Reativa', '11977772222', NULL);
  PERFORM set_config('teste.appt_b', v_id::text, true);

  v_err := NULL;
  BEGIN
    PERFORM pro_set_appointment_status(v_a, v_rea, 'confirmed');
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM;
  END;
  IF coalesce(v_err, '') NOT LIKE '%HORARIO_INDISPONIVEL%' THEN
    RAISE EXCEPTION 'FALHOU: reativar agendamento cancelado em cima de outro não deu HORARIO_INDISPONIVEL (veio: %)', coalesce(v_err, 'sem erro');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pro_my_agenda(v_a, '2026-12-30 00:00-03', '2026-12-31 00:00-03')
                 WHERE id = v_rea AND status = 'canceled') THEN
    RAISE EXCEPTION 'FALHOU: reativação recusada mudou o status do agendamento';
  END IF;

  PERFORM pro_set_appointment_status(v_a, v_id, 'canceled');
  PERFORM pro_set_appointment_status(v_a, v_rea, 'confirmed');
  IF NOT EXISTS (SELECT 1 FROM pro_my_agenda(v_a, '2026-12-30 00:00-03', '2026-12-31 00:00-03')
                 WHERE id = v_rea AND status = 'confirmed') THEN
    RAISE EXCEPTION 'FALHOU: reativar agendamento cancelado em horário livre não funcionou';
  END IF;
END $$;

-- -------------------------------------------------------------------------
-- TESTE 15: conferência da agenda no banco (como postgres)
-- -------------------------------------------------------------------------
RESET ROLE;

DO $$
DECLARE
  v_appt1 UUID := current_setting('teste.appt1')::uuid;
  v_appt2 UUID := current_setting('teste.appt2')::uuid;
BEGIN
  -- Agendamento novo: confirmado, recepção, com cliente cadastrado na empresa A
  IF NOT EXISTS (
    SELECT 1 FROM beauty_appointments a
    JOIN customers c ON c.id = a.customer_id
    WHERE a.id = v_appt1
      AND a.professional_id = 'c0000000-0000-4000-8000-000000000001'
      AND a.source = 'reception'
      AND a.status = 'in_progress'
      AND c.company_id = 'a0000000-0000-4000-8000-00000000000a'
      AND c.name = 'TESTE Nova Ana'
      AND regexp_replace(c.phone, '\D', '', 'g') = '11977770000'
  ) THEN
    RAISE EXCEPTION 'FALHOU: agendamento de prof1 sem cliente novo cadastrado na empresa A (ou origem/status errados)';
  END IF;

  -- Telefone de Y: ligou a Y, sem criar outro cliente
  IF (SELECT customer_id FROM beauty_appointments WHERE id = v_appt2) IS DISTINCT FROM 'e0000000-0000-4000-8000-000000000003' THEN
    RAISE EXCEPTION 'FALHOU: agendamento com o telefone de Y não foi ligado ao cadastro de Y';
  END IF;
  IF (SELECT count(*) FROM customers
      WHERE company_id = 'a0000000-0000-4000-8000-00000000000a'
        AND regexp_replace(coalesce(phone, ''), '\D', '', 'g') = '11933330000') <> 1 THEN
    RAISE EXCEPTION 'FALHOU: agendamento com o telefone de Y criou outro cliente';
  END IF;

  -- Telefone de V com outro nome: não ligou a V; cadastrou cliente novo com o nome digitado
  IF NOT EXISTS (
    SELECT 1 FROM beauty_appointments a
    JOIN customers c ON c.id = a.customer_id
    WHERE a.id = current_setting('teste.appt3')::uuid
      AND c.id <> 'e0000000-0000-4000-8000-000000000006'
      AND c.company_id = 'a0000000-0000-4000-8000-00000000000a'
      AND c.name = 'TESTE Outra Pessoa'
      AND regexp_replace(c.phone, '\D', '', 'g') = '11966660000'
  ) THEN
    RAISE EXCEPTION 'FALHOU: telefone de V com outro nome foi ligado a V (ou não cadastrou cliente novo)';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM customers WHERE id = 'e0000000-0000-4000-8000-000000000006'
                 AND name = 'TESTE Vera Lúcia' AND phone = '11966660000') THEN
    RAISE EXCEPTION 'FALHOU: cadastro de V foi alterado';
  END IF;

  -- Tentativas recusadas não deixaram rastro
  IF EXISTS (SELECT 1 FROM beauty_appointments
             WHERE professional_id = 'c0000000-0000-4000-8000-000000000001'
               AND start_time IN ('2026-12-28 10:30-03', '2026-12-28 14:30-03', '2026-12-29 15:00-03')) THEN
    RAISE EXCEPTION 'FALHOU: agendamento recusado ficou gravado';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM beauty_appointments
                 WHERE id = '90000000-0000-4000-8000-000000000002'
                   AND status = 'confirmed' AND start_time = '2026-12-21 11:00-03') THEN
    RAISE EXCEPTION 'FALHOU: agendamento de prof2 foi alterado por prof1';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM beauty_schedule_blocks
                 WHERE id = '91000000-0000-4000-8000-000000000002' AND title = 'TESTE Folga P2') THEN
    RAISE EXCEPTION 'FALHOU: bloqueio de prof2 foi alterado ou apagado por prof1';
  END IF;
END $$;

-- -------------------------------------------------------------------------
-- TESTE 16: prof1 abre comanda e lança serviços
-- -------------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims',
  json_build_object('sub', '10000000-0000-4000-8000-000000000003', 'role', 'authenticated')::text, true);

DO $$
DECLARE
  v_a UUID := 'a0000000-0000-4000-8000-00000000000a';
  v_corte UUID := 'd0000000-0000-4000-8000-000000000001';
  v_hoje DATE := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  v_o1 UUID;
  v_id UUID;
  v_order UUID;
  v_err TEXT;
BEGIN
  -- A partir do agendamento dele: serviço com 30% próprio => 30
  v_o1 := pro_open_order(v_a, NULL, NULL, NULL, current_setting('teste.appt1')::uuid);
  PERFORM set_config('teste.order1', v_o1::text, true);
  IF NOT EXISTS (SELECT 1 FROM pro_my_orders(v_a, v_hoje, v_hoje)
                 WHERE order_id = v_o1 AND service_name = 'TESTE Escova'
                   AND subtotal = 80 AND commission_pct = 30 AND professional_amount = 24) THEN
    RAISE EXCEPTION 'FALHOU: comanda aberta do agendamento sem o serviço com comissão de 30%%';
  END IF;

  -- Mesmo agendamento de novo: já tem comanda
  v_err := NULL;
  BEGIN
    PERFORM pro_open_order(v_a, NULL, NULL, NULL, current_setting('teste.appt1')::uuid);
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM;
  END;
  IF coalesce(v_err, '') NOT LIKE '%AGENDAMENTO_JA_TEM_COMANDA%' THEN
    RAISE EXCEPTION 'FALHOU: abriu segunda comanda para o mesmo agendamento (veio: %)', coalesce(v_err, 'sem erro');
  END IF;

  -- Agendamento de prof2: AGENDAMENTO_NAO_ENCONTRADO
  v_err := NULL;
  BEGIN
    PERFORM pro_open_order(v_a, NULL, NULL, NULL, '90000000-0000-4000-8000-000000000002');
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM;
  END;
  IF coalesce(v_err, '') NOT LIKE '%AGENDAMENTO_NAO_ENCONTRADO%' THEN
    RAISE EXCEPTION 'FALHOU: prof1 abriu comanda de agendamento de prof2 (veio: %)', coalesce(v_err, 'sem erro');
  END IF;

  -- Agendamento cancelado: AGENDAMENTO_INVALIDO
  v_err := NULL;
  BEGIN
    PERFORM pro_open_order(v_a, NULL, NULL, NULL, current_setting('teste.appt_b')::uuid);
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM;
  END;
  IF coalesce(v_err, '') NOT LIKE '%AGENDAMENTO_INVALIDO%' THEN
    RAISE EXCEPTION 'FALHOU: prof1 abriu comanda de agendamento cancelado (veio: %)', coalesce(v_err, 'sem erro');
  END IF;

  -- Agendamento confirmado (appt2, de Y): nome/telefone digitados são ignorados;
  -- o agendamento passa a "em atendimento" (conferido no TESTE 17)
  v_id := pro_open_order(v_a, NULL, 'TESTE Nome Digitado', '11900001111', current_setting('teste.appt2')::uuid);
  PERFORM set_config('teste.order2', v_id::text, true);

  -- Agendamento com comanda: trocar o serviço é recusado; manter o serviço pode
  v_err := NULL;
  BEGIN
    PERFORM pro_save_appointment(v_a, current_setting('teste.appt1')::uuid, v_corte, '2026-12-28 09:45-03',
                                 NULL, 'TESTE Nova Ana', '11977770000', NULL);
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM;
  END;
  IF coalesce(v_err, '') NOT LIKE '%AGENDAMENTO_JA_TEM_COMANDA%' THEN
    RAISE EXCEPTION 'FALHOU: trocou o serviço de agendamento que já tem comanda (veio: %)', coalesce(v_err, 'sem erro');
  END IF;
  -- Agendamento com comanda: trocar o cliente também é recusado
  -- (a) outro nome/telefone digitados
  v_err := NULL;
  BEGIN
    PERFORM pro_save_appointment(v_a, current_setting('teste.appt1')::uuid, 'd0000000-0000-4000-8000-000000000003',
                                 '2026-12-28 09:45-03', NULL, 'TESTE Outra Cliente', '11977774444', NULL);
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM;
  END;
  IF coalesce(v_err, '') NOT LIKE '%AGENDAMENTO_JA_TEM_COMANDA%' THEN
    RAISE EXCEPTION 'FALHOU: trocou o cliente (digitado) de agendamento que já tem comanda (veio: %)', coalesce(v_err, 'sem erro');
  END IF;
  -- (b) outro cadastro (Y, que é dele)
  v_err := NULL;
  BEGIN
    PERFORM pro_save_appointment(v_a, current_setting('teste.appt1')::uuid, 'd0000000-0000-4000-8000-000000000003',
                                 '2026-12-28 09:45-03', 'e0000000-0000-4000-8000-000000000003', NULL, NULL, NULL);
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM;
  END;
  IF coalesce(v_err, '') NOT LIKE '%AGENDAMENTO_JA_TEM_COMANDA%' THEN
    RAISE EXCEPTION 'FALHOU: trocou o cadastro do cliente de agendamento que já tem comanda (veio: %)', coalesce(v_err, 'sem erro');
  END IF;

  -- Controle positivo: mesmo serviço e mesmo cliente, mudando horário e observação, grava
  PERFORM pro_save_appointment(v_a, current_setting('teste.appt1')::uuid, 'd0000000-0000-4000-8000-000000000003',
                               '2026-12-28 09:30-03', NULL, 'TESTE Nova Ana', '11977770000', 'TESTE obs 3');
  IF NOT EXISTS (SELECT 1 FROM pro_my_agenda(v_a, '2026-12-28 00:00-03', '2026-12-29 00:00-03')
                 WHERE id = current_setting('teste.appt1')::uuid AND notes = 'TESTE obs 3'
                   AND start_time = '2026-12-28 09:30-03' AND customer_name = 'TESTE Nova Ana') THEN
    RAISE EXCEPTION 'FALHOU: edição de horário/observação de agendamento com comanda não foi gravada';
  END IF;

  -- Serviço sem % próprio, prof1 com 60% => 60
  v_id := pro_add_service_item(v_a, v_o1, v_corte);
  PERFORM set_config('teste.item_o1', v_id::text, true);
  IF NOT EXISTS (SELECT 1 FROM pro_my_orders(v_a, v_hoje, v_hoje)
                 WHERE item_id = v_id AND subtotal = 100 AND commission_pct = 60 AND professional_amount = 60) THEN
    RAISE EXCEPTION 'FALHOU: serviço sem %% próprio não usou os 60%% de prof1';
  END IF;

  -- Comanda aberta hoje pela recepção: pode lançar
  v_id := pro_add_service_item(v_a, 'f0000000-0000-4000-8000-000000000001', v_corte);
  PERFORM set_config('teste.item_f01', v_id::text, true);

  -- Comanda aberta por ele em outro dia: pode lançar
  PERFORM pro_add_service_item(v_a, 'f0000000-0000-4000-8000-000000000003', v_corte);

  -- Fechada, de ontem da recepção, ou de outro dia da recepção: COMANDA_NAO_DISPONIVEL
  FOREACH v_order IN ARRAY ARRAY['f0000000-0000-4000-8000-000000000002',
                                 'f0000000-0000-4000-8000-000000000005',
                                 'f0000000-0000-4000-8000-000000000004']::uuid[]
  LOOP
    v_err := NULL;
    BEGIN
      PERFORM pro_add_service_item(v_a, v_order, v_corte);
    EXCEPTION WHEN OTHERS THEN v_err := SQLERRM;
    END;
    IF coalesce(v_err, '') NOT LIKE '%COMANDA_NAO_DISPONIVEL%' THEN
      RAISE EXCEPTION 'FALHOU: prof1 lançou na comanda % (veio: %)', v_order, coalesce(v_err, 'sem erro');
    END IF;
  END LOOP;

  -- Serviço inativo: SERVICO_NAO_ENCONTRADO
  v_err := NULL;
  BEGIN
    PERFORM pro_add_service_item(v_a, v_o1, 'd0000000-0000-4000-8000-000000000002');
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM;
  END;
  IF coalesce(v_err, '') NOT LIKE '%SERVICO_NAO_ENCONTRADO%' THEN
    RAISE EXCEPTION 'FALHOU: prof1 lançou serviço inativo (veio: %)', coalesce(v_err, 'sem erro');
  END IF;

  -- Comanda sem agendamento: cliente dele (Y) entra; cliente de prof2 (X) não
  v_id := pro_open_order(v_a, 'e0000000-0000-4000-8000-000000000003', NULL, NULL);
  IF NOT EXISTS (SELECT 1 FROM pro_open_orders_today(v_a) WHERE order_id = v_id AND is_mine) THEN
    RAISE EXCEPTION 'FALHOU: comanda avulsa aberta por prof1 não aparece como dele';
  END IF;

  v_err := NULL;
  BEGIN
    PERFORM pro_open_order(v_a, 'e0000000-0000-4000-8000-000000000002', NULL, NULL);
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM;
  END;
  IF coalesce(v_err, '') NOT LIKE '%CLIENTE_NAO_ENCONTRADO%' THEN
    RAISE EXCEPTION 'FALHOU: prof1 abriu comanda para cliente que não é dele (veio: %)', coalesce(v_err, 'sem erro');
  END IF;

  -- Lançar na comanda aberta hoje de X (nunca atendido por ele) NÃO faz X virar "dele":
  -- a busca não acha X (nem o telefone); depois ele tira o item
  v_id := pro_add_service_item(v_a, 'f0000000-0000-4000-8000-000000000006', v_corte);
  IF EXISTS (SELECT 1 FROM pro_search_customers(v_a, 'xenia')) THEN
    RAISE EXCEPTION 'FALHOU: lançar serviço na comanda aberta de X fez prof1 achar X na busca';
  END IF;
  v_err := NULL;
  BEGIN
    PERFORM pro_open_order(v_a, 'e0000000-0000-4000-8000-000000000002', NULL, NULL);
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM;
  END;
  IF coalesce(v_err, '') NOT LIKE '%CLIENTE_NAO_ENCONTRADO%' THEN
    RAISE EXCEPTION 'FALHOU: item em comanda aberta de X fez X passar como cliente dele (veio: %)', coalesce(v_err, 'sem erro');
  END IF;
  PERFORM pro_remove_item(v_a, v_id);

  -- Controle positivo: item dele em comanda FECHADA faz U ser "dele" (com telefone, há permissão)
  IF NOT EXISTS (SELECT 1 FROM pro_search_customers(v_a, 'ulisses')
                 WHERE customer_id = 'e0000000-0000-4000-8000-000000000007' AND phone = '11977775555') THEN
    RAISE EXCEPTION 'FALHOU: cliente atendido por prof1 em comanda fechada não aparece (com telefone) na busca';
  END IF;
END $$;

-- -------------------------------------------------------------------------
-- TESTE 17: conferência das comandas no banco (como postgres)
-- -------------------------------------------------------------------------
RESET ROLE;

DO $$
DECLARE
  v_o1 UUID := current_setting('teste.order1')::uuid;
  v_appt1 UUID := current_setting('teste.appt1')::uuid;
  v_escova_item UUID;
BEGIN
  -- Comanda do agendamento: aberta por prof1, cliente do agendamento, agendamento ligado
  IF NOT EXISTS (
    SELECT 1 FROM beauty_orders o
    JOIN beauty_appointments a ON a.id = v_appt1
    WHERE o.id = v_o1
      AND o.company_id = 'a0000000-0000-4000-8000-00000000000a'
      AND o.status = 'open'
      AND o.opened_by_professional_id = 'c0000000-0000-4000-8000-000000000001'
      AND o.customer_id = a.customer_id
      AND a.order_id = v_o1
  ) THEN
    RAISE EXCEPTION 'FALHOU: comanda do agendamento sem prof1 como quem abriu, sem o cliente ou sem ligar o agendamento';
  END IF;

  -- Item do serviço com 30%: valores e parte do salão
  SELECT id INTO v_escova_item FROM beauty_order_items
  WHERE order_id = v_o1 AND service_id = 'd0000000-0000-4000-8000-000000000003'
    AND professional_id = 'c0000000-0000-4000-8000-000000000001'
    AND quantity = 1 AND unit_price = 80 AND subtotal = 80
    AND professional_amount = 24 AND salon_amount = 56 AND settlement_status = 'pending';
  IF v_escova_item IS NULL THEN
    RAISE EXCEPTION 'FALHOU: item do agendamento com valores errados';
  END IF;

  -- Ficha técnica: só o insumo ativo, com nome, unidade e quantidade
  IF (SELECT count(*) FROM beauty_order_item_materials WHERE order_item_id = v_escova_item) <> 1
     OR NOT EXISTS (SELECT 1 FROM beauty_order_item_materials
                    WHERE order_item_id = v_escova_item
                      AND company_id = 'a0000000-0000-4000-8000-00000000000a'
                      AND inventory_item_id = '60000000-0000-4000-8000-000000000001'
                      AND item_name = 'TESTE Tinta' AND unit = 'g' AND quantity = 12.5) THEN
    RAISE EXCEPTION 'FALHOU: ficha técnica não foi copiada certa (só o insumo ativo)';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM beauty_order_items
                 WHERE id = current_setting('teste.item_o1')::uuid AND salon_amount = 40) THEN
    RAISE EXCEPTION 'FALHOU: parte do salão do serviço com 60%% está errada';
  END IF;

  -- Totais depois de lançar: 80 + 100
  IF NOT EXISTS (SELECT 1 FROM beauty_orders WHERE id = v_o1 AND total_services = 180 AND total_amount = 180) THEN
    RAISE EXCEPTION 'FALHOU: total da comanda do agendamento depois de lançar deveria ser 180';
  END IF;
  -- f...01: serviços 100 + 100 (prof2) + 100 (prof1) = 300; total = 300 + 20 - 10 = 310
  IF NOT EXISTS (SELECT 1 FROM beauty_orders WHERE id = 'f0000000-0000-4000-8000-000000000001'
                 AND total_services = 300 AND total_amount = 310) THEN
    RAISE EXCEPTION 'FALHOU: total da comanda de hoje da recepção depois de lançar deveria ser 310';
  END IF;

  -- Comanda do appt2: cliente do agendamento (Y), não o nome/telefone digitados;
  -- agendamento confirmado passou a "em atendimento" e ficou ligado
  IF NOT EXISTS (
    SELECT 1 FROM beauty_orders o
    JOIN beauty_appointments a ON a.order_id = o.id
    WHERE o.id = current_setting('teste.order2')::uuid
      AND a.id = current_setting('teste.appt2')::uuid
      AND a.status = 'in_progress'
      AND o.customer_id = 'e0000000-0000-4000-8000-000000000003'
      AND o.customer_name = 'teste JULIA yára'
      AND o.customer_phone = '(11) 93333-0000'
  ) THEN
    RAISE EXCEPTION 'FALHOU: comanda do agendamento usou o nome/telefone digitados ou o agendamento não passou a em atendimento';
  END IF;
  IF EXISTS (SELECT 1 FROM customers
             WHERE company_id = 'a0000000-0000-4000-8000-00000000000a'
               AND (regexp_replace(coalesce(phone, ''), '\D', '', 'g') = '11900001111' OR name = 'TESTE Nome Digitado')) THEN
    RAISE EXCEPTION 'FALHOU: abrir comanda do agendamento cadastrou o cliente digitado';
  END IF;
  -- O agendamento cancelado continua sem comanda
  IF (SELECT order_id FROM beauty_appointments WHERE id = current_setting('teste.appt_b')::uuid) IS NOT NULL THEN
    RAISE EXCEPTION 'FALHOU: agendamento cancelado ficou ligado a uma comanda';
  END IF;

  -- Lançamentos recusados não deixaram item
  IF EXISTS (SELECT 1 FROM beauty_order_items
             WHERE professional_id = 'c0000000-0000-4000-8000-000000000001'
               AND order_id IN ('f0000000-0000-4000-8000-000000000004', 'f0000000-0000-4000-8000-000000000005')) THEN
    RAISE EXCEPTION 'FALHOU: lançamento recusado deixou item na comanda';
  END IF;
END $$;

-- -------------------------------------------------------------------------
-- TESTE 18: prof1 remove itens
-- -------------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims',
  json_build_object('sub', '10000000-0000-4000-8000-000000000003', 'role', 'authenticated')::text, true);

DO $$
DECLARE
  v_a UUID := 'a0000000-0000-4000-8000-00000000000a';
  v_err TEXT;
BEGIN
  -- Item de prof2: ITEM_NAO_ENCONTRADO
  v_err := NULL;
  BEGIN
    PERFORM pro_remove_item(v_a, '70000000-0000-4000-8000-000000000003');
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM;
  END;
  IF coalesce(v_err, '') NOT LIKE '%ITEM_NAO_ENCONTRADO%' THEN
    RAISE EXCEPTION 'FALHOU: prof1 removeu item de prof2 (veio: %)', coalesce(v_err, 'sem erro');
  END IF;

  -- Produto (não é serviço), mesmo marcado com ele: ITEM_NAO_ENCONTRADO
  v_err := NULL;
  BEGIN
    PERFORM pro_remove_item(v_a, '70000000-0000-4000-8000-000000000005');
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM;
  END;
  IF coalesce(v_err, '') NOT LIKE '%ITEM_NAO_ENCONTRADO%' THEN
    RAISE EXCEPTION 'FALHOU: prof1 removeu item de produto (veio: %)', coalesce(v_err, 'sem erro');
  END IF;

  -- Item dele já acertado (comanda aberta): recusado
  v_err := NULL;
  BEGIN
    PERFORM pro_remove_item(v_a, '70000000-0000-4000-8000-000000000004');
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM;
  END;
  IF coalesce(v_err, '') NOT LIKE '%ITEM_JA_ACERTADO%' THEN
    RAISE EXCEPTION 'FALHOU: prof1 removeu item já acertado (veio: %)', coalesce(v_err, 'sem erro');
  END IF;

  -- Item dele em comanda fechada: recusado
  v_err := NULL;
  BEGIN
    PERFORM pro_remove_item(v_a, '70000000-0000-4000-8000-000000000001');
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM;
  END;
  IF coalesce(v_err, '') NOT LIKE '%COMANDA_NAO_DISPONIVEL%' THEN
    RAISE EXCEPTION 'FALHOU: prof1 removeu item de comanda fechada (veio: %)', coalesce(v_err, 'sem erro');
  END IF;

  -- Itens dele, pendentes, em comanda aberta: remove
  PERFORM pro_remove_item(v_a, current_setting('teste.item_o1')::uuid);
  PERFORM pro_remove_item(v_a, current_setting('teste.item_f01')::uuid);
  IF EXISTS (SELECT 1 FROM pro_my_orders(v_a, '2000-01-01', '2100-12-31')
             WHERE item_id IN (current_setting('teste.item_o1')::uuid, current_setting('teste.item_f01')::uuid)) THEN
    RAISE EXCEPTION 'FALHOU: item removido por prof1 continua nas comandas dele';
  END IF;
END $$;

-- -------------------------------------------------------------------------
-- TESTE 19: conferência das remoções no banco (como postgres)
-- -------------------------------------------------------------------------
RESET ROLE;

DO $$
BEGIN
  IF (SELECT count(*) FROM beauty_order_items
      WHERE id IN ('70000000-0000-4000-8000-000000000001', '70000000-0000-4000-8000-000000000003',
                   '70000000-0000-4000-8000-000000000004', '70000000-0000-4000-8000-000000000005')) <> 4 THEN
    RAISE EXCEPTION 'FALHOU: remoção recusada apagou item';
  END IF;
  -- Depois de remover: comanda do agendamento volta a 80; f...01 a 200 + 20 - 10 = 210
  IF NOT EXISTS (SELECT 1 FROM beauty_orders WHERE id = current_setting('teste.order1')::uuid
                 AND total_services = 80 AND total_amount = 80) THEN
    RAISE EXCEPTION 'FALHOU: total da comanda do agendamento depois de remover deveria ser 80';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM beauty_orders WHERE id = 'f0000000-0000-4000-8000-000000000001'
                 AND total_services = 200 AND total_amount = 210) THEN
    RAISE EXCEPTION 'FALHOU: total da comanda de hoje da recepção depois de remover deveria ser 210';
  END IF;
END $$;

-- -------------------------------------------------------------------------
-- TESTE 20: operador_a é barrado nas funções de escrita; ninguém chama as
--           internas direto
-- -------------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims',
  json_build_object('sub', '10000000-0000-4000-8000-000000000002', 'role', 'authenticated')::text, true);

DO $$
DECLARE
  v_call TEXT;
  v_bloqueou BOOLEAN;
BEGIN
  FOREACH v_call IN ARRAY ARRAY[
    'SELECT pro_save_appointment(%L, NULL, ''d0000000-0000-4000-8000-000000000001'', ''2026-12-31 10:00-03'', NULL, ''TESTE'', ''11900000000'', NULL)',
    'SELECT pro_set_appointment_status(%L, ''90000000-0000-4000-8000-000000000001'', ''canceled'')',
    'SELECT pro_save_block(%L, NULL, ''TESTE'', ''2026-12-31 10:00-03'', ''2026-12-31 11:00-03'', NULL)',
    'SELECT pro_delete_block(%L, ''91000000-0000-4000-8000-000000000001'')',
    'SELECT pro_open_order(%L, ''e0000000-0000-4000-8000-000000000003'', NULL, NULL)',
    'SELECT pro_add_service_item(%L, ''f0000000-0000-4000-8000-000000000001'', ''d0000000-0000-4000-8000-000000000001'')',
    'SELECT pro_remove_item(%L, ''70000000-0000-4000-8000-000000000003'')']
  LOOP
    v_bloqueou := false;
    BEGIN
      EXECUTE format(v_call, 'a0000000-0000-4000-8000-00000000000a');
    EXCEPTION WHEN OTHERS THEN
      v_bloqueou := SQLERRM LIKE '%NAO_E_PROFISSIONAL%';
    END;
    IF NOT v_bloqueou THEN
      RAISE EXCEPTION 'FALHOU: operador_a não foi barrado com NAO_E_PROFISSIONAL em: %', v_call;
    END IF;
  END LOOP;

  FOREACH v_call IN ARRAY ARRAY[
    'SELECT pro_recalc_order(''f0000000-0000-4000-8000-000000000001'')',
    'SELECT * FROM pro_resolve_customer(''a0000000-0000-4000-8000-00000000000a'', ''c0000000-0000-4000-8000-000000000001'', NULL, ''TESTE'', ''11900000000'')']
  LOOP
    v_bloqueou := false;
    BEGIN
      EXECUTE v_call;
    EXCEPTION WHEN insufficient_privilege THEN
      v_bloqueou := true;
    END;
    IF NOT v_bloqueou THEN
      RAISE EXCEPTION 'FALHOU: usuário logado consegue chamar função interna direto: %', v_call;
    END IF;
  END LOOP;
END $$;

RESET ROLE;

-- (Tasks 3 e 4: acrescentar novos blocos de teste acima desta linha)

SELECT 'TODOS OS TESTES PASSARAM' AS resultado;

ROLLBACK;
