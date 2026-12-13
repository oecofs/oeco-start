-- =========================================================================
-- Teste do papel "Profissional parceiro" (roda tudo e desfaz no final)
-- =========================================================================
-- Rode o arquivo inteiro de uma vez no SQL editor do Supabase.
-- Nada fica gravado: começa com BEGIN e termina com ROLLBACK.
-- Resultado esperado: uma linha "TODOS OS TESTES PASSARAM".
-- Se algo der errado, aparece um erro "FALHOU: ...".
--
-- Pré-requisitos: migrations 056, 057 e 060 aplicadas.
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

-- (Tasks 3 e 4: acrescentar novos blocos de teste acima desta linha)

SELECT 'TODOS OS TESTES PASSARAM' AS resultado;

ROLLBACK;
