-- =========================================================================
-- Teste da migration 064: o agendamento online só liga a um cliente
-- existente quando o telefone E o nome batem.
--   1. mesmo telefone + nome diferente → cliente novo; o cliente original
--      fica intacto e NÃO vira "do" profissional;
--   2. mesmo telefone + mesmo nome (maiúsculas/acentos/espaços diferentes)
--      → liga ao cliente existente;
--   3. telefone novo → cadastra cliente novo.
-- Roda tudo dentro de BEGIN ... ROLLBACK: nada fica gravado.
-- =========================================================================
BEGIN;

SELECT set_config('request.jwt.claims',
  json_build_object('sub', '10000000-0000-4000-8000-000000000001', 'role', 'authenticated')::text, true);

INSERT INTO auth.users (id, email, aud, role, instance_id) VALUES
  ('10000000-0000-4000-8000-000000000001', 'teste.admin_a@exemplo.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('10000000-0000-4000-8000-000000000003', 'teste.prof1@exemplo.test',   'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000');

INSERT INTO companies (id, name, is_active) VALUES
  ('a0000000-0000-4000-8000-00000000000a', 'TESTE Salão A', true);

INSERT INTO user_companies (user_id, company_id, role) VALUES
  ('10000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000a', 'admin'),
  ('10000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-00000000000a', 'professional');

INSERT INTO beauty_professionals (id, company_id, user_id, name) VALUES
  ('c0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000a', '10000000-0000-4000-8000-000000000003', 'TESTE Prof 1');

INSERT INTO beauty_services (id, company_id, name, price, duration_minutes) VALUES
  ('d0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000a', 'TESTE Corte', 100.00, 30);

-- V: cliente do salão, nunca atendida pelo prof1
INSERT INTO customers (id, company_id, name, phone) VALUES
  ('e0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000a', 'TESTE Vera Silva', '11977770000');

-- 1. Mesmo telefone (outra formatação) + nome diferente: o prof1 agenda a si mesmo
DO $$
DECLARE
  v_res JSONB;
  v_cust UUID;
  v_count INT;
BEGIN
  v_res := confirm_appointment_atomic(
    p_company_id      := 'a0000000-0000-4000-8000-00000000000a',
    p_professional_id := 'c0000000-0000-4000-8000-000000000001',
    p_service_id      := 'd0000000-0000-4000-8000-000000000001',
    p_start_time      := '2030-01-15 10:00:00-03',
    p_customer_name   := 'TESTE Fulano',
    p_customer_phone  := '(11) 97777-0000',
    p_notes           := NULL
  );
  v_cust := (v_res ->> 'customer_id')::uuid;

  IF v_cust = 'e0000000-0000-4000-8000-000000000001' THEN
    RAISE EXCEPTION 'FALHOU: telefone igual + nome diferente ligou ao cliente V';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM customers WHERE id = v_cust AND name = 'TESTE Fulano'
                 AND company_id = 'a0000000-0000-4000-8000-00000000000a') THEN
    RAISE EXCEPTION 'FALHOU: não cadastrou o cliente novo "TESTE Fulano"';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM beauty_appointments
                 WHERE id = (v_res ->> 'appointment_id')::uuid AND customer_id = v_cust) THEN
    RAISE EXCEPTION 'FALHOU: agendamento não ficou com o cliente novo';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM customers WHERE id = 'e0000000-0000-4000-8000-000000000001'
                 AND name = 'TESTE Vera Silva' AND phone = '11977770000') THEN
    RAISE EXCEPTION 'FALHOU: cliente V foi alterada';
  END IF;
  SELECT count(*) INTO v_count FROM beauty_appointments
  WHERE customer_id = 'e0000000-0000-4000-8000-000000000001';
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'FALHOU: cliente V ganhou agendamento (%)', v_count;
  END IF;
END $$;

-- 1b. Como o prof1: V não é "dele"
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims',
  json_build_object('sub', '10000000-0000-4000-8000-000000000003', 'role', 'authenticated')::text, true);

DO $$
DECLARE
  v_count INT;
  v_erro TEXT := NULL;
BEGIN
  SELECT count(*) INTO v_count
  FROM pro_search_customers('a0000000-0000-4000-8000-00000000000a', 'vera');
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'FALHOU: prof1 acha a cliente V depois de agendar com o telefone dela';
  END IF;

  BEGIN
    PERFORM pro_open_order(
      p_company_id     := 'a0000000-0000-4000-8000-00000000000a',
      p_customer_id    := 'e0000000-0000-4000-8000-000000000001',
      p_customer_name  := NULL,
      p_customer_phone := NULL
    );
  EXCEPTION WHEN OTHERS THEN
    v_erro := SQLERRM;
  END;
  IF v_erro IS NULL OR v_erro NOT LIKE '%CLIENTE_NAO_ENCONTRADO%' THEN
    RAISE EXCEPTION 'FALHOU: prof1 abriu comanda para V (erro: %)', coalesce(v_erro, 'nenhum');
  END IF;
END $$;

RESET ROLE;

-- 2. Mesmo telefone + mesmo nome (maiúsculas, acento e espaços diferentes) → liga a V
-- 3. Telefone novo → cliente novo
DO $$
DECLARE
  v_res JSONB;
  v_cust UUID;
BEGIN
  v_res := confirm_appointment_atomic(
    p_company_id      := 'a0000000-0000-4000-8000-00000000000a',
    p_professional_id := 'c0000000-0000-4000-8000-000000000001',
    p_service_id      := 'd0000000-0000-4000-8000-000000000001',
    p_start_time      := '2030-01-15 11:00:00-03',
    p_customer_name   := '  teste VÉRA silva ',
    p_customer_phone  := '11 97777 0000',
    p_notes           := NULL
  );
  IF (v_res ->> 'customer_id')::uuid IS DISTINCT FROM 'e0000000-0000-4000-8000-000000000001'::uuid THEN
    RAISE EXCEPTION 'FALHOU: telefone e nome iguais (sem acento/maiúscula) não ligaram a V';
  END IF;

  v_res := confirm_appointment_atomic(
    p_company_id      := 'a0000000-0000-4000-8000-00000000000a',
    p_professional_id := 'c0000000-0000-4000-8000-000000000001',
    p_service_id      := 'd0000000-0000-4000-8000-000000000001',
    p_start_time      := '2030-01-15 12:00:00-03',
    p_customer_name   := 'TESTE Nova Cliente',
    p_customer_phone  := '11966660000',
    p_notes           := NULL
  );
  v_cust := (v_res ->> 'customer_id')::uuid;
  IF NOT EXISTS (SELECT 1 FROM customers WHERE id = v_cust
                 AND company_id = 'a0000000-0000-4000-8000-00000000000a'
                 AND name = 'TESTE Nova Cliente' AND phone = '11966660000') THEN
    RAISE EXCEPTION 'FALHOU: telefone novo não cadastrou cliente novo';
  END IF;
END $$;

SELECT 'TODOS OS TESTES PASSARAM' AS resultado;

ROLLBACK;
