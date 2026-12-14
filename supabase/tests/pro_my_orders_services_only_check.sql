-- =========================================================================
-- Teste da migration 063: "Minhas comandas" do profissional só mostra
-- SERVIÇOS dele (nunca produtos) e traz a situação do acerto.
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

INSERT INTO beauty_services (id, company_id, name, price) VALUES
  ('d0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000a', 'TESTE Corte', 100.00);

INSERT INTO beauty_orders (id, company_id, customer_name) VALUES
  ('f0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000a', 'TESTE Cliente');

INSERT INTO beauty_order_items (company_id, order_id, item_type, service_id, professional_id, item_name, unit_price, subtotal) VALUES
  ('a0000000-0000-4000-8000-00000000000a', 'f0000000-0000-4000-8000-000000000001', 'service',
   'd0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'TESTE Corte', 100.00, 100.00),
  ('a0000000-0000-4000-8000-00000000000a', 'f0000000-0000-4000-8000-000000000001', 'product',
   NULL, 'c0000000-0000-4000-8000-000000000001', 'TESTE Produto', 30.00, 30.00);

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims',
  json_build_object('sub', '10000000-0000-4000-8000-000000000003', 'role', 'authenticated')::text, true);

DO $$
DECLARE
  v_hoje DATE := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  v_total INT;
BEGIN
  SELECT count(*) INTO v_total
  FROM pro_my_orders('a0000000-0000-4000-8000-00000000000a', v_hoje, v_hoje);
  IF v_total <> 1 THEN
    RAISE EXCEPTION 'FALHOU: esperava 1 linha (só o serviço), veio %', v_total;
  END IF;

  IF EXISTS (SELECT 1 FROM pro_my_orders('a0000000-0000-4000-8000-00000000000a', v_hoje, v_hoje)
             WHERE service_name = 'TESTE Produto') THEN
    RAISE EXCEPTION 'FALHOU: produto apareceu para o profissional';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pro_my_orders('a0000000-0000-4000-8000-00000000000a', v_hoje, v_hoje)
                 WHERE service_name = 'TESTE Corte' AND settlement_status = 'pending') THEN
    RAISE EXCEPTION 'FALHOU: serviço sem settlement_status = pending';
  END IF;
END $$;

SELECT 'TODOS OS TESTES PASSARAM' AS resultado;

ROLLBACK;
