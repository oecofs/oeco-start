-- =========================================================================
-- Teste do papel "Profissional parceiro" (roda tudo e desfaz no final)
-- =========================================================================
-- Rode o arquivo inteiro de uma vez no SQL editor do Supabase.
-- Nada fica gravado: começa com BEGIN e termina com ROLLBACK.
-- Resultado esperado: uma linha "TODOS OS TESTES PASSARAM".
-- Se algo der errado, aparece um erro "FALHOU: ...".
--
-- Pré-requisitos: migrations 056 e 057 aplicadas.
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

-- (Tasks 3 e 4: acrescentar novos blocos de teste acima desta linha)

SELECT 'TODOS OS TESTES PASSARAM' AS resultado;

ROLLBACK;
