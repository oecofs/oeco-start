-- Teste da migration 066: admin de empresa não vira Master nem mexe em Master.
-- Rodar inteiro no SQL editor do Supabase; tudo é desfeito no ROLLBACK.
-- Esperado: 'TODOS OS TESTES PASSARAM'. Se algo der errado: erro 'FALHOU: ...'.
--
-- Personagens:
--   Empresa A | Empresa B
--   master_m = master em A
--   admin_a  = admin em A (o cliente)
--   membro_x = operator em A
--   novo_y   = logado, sem empresa
BEGIN;

INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at) VALUES
  ('12000000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'teste.mg.master@exemplo.test', '', now(), now()),
  ('12000000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'teste.mg.admin@exemplo.test',  '', now(), now()),
  ('12000000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'teste.mg.membro@exemplo.test', '', now(), now()),
  ('12000000-0000-4000-8000-000000000004', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'teste.mg.novo@exemplo.test',   '', now(), now());

INSERT INTO companies (id, name, is_active) VALUES
  ('a2000000-0000-4000-8000-00000000000a', 'TESTE MG Empresa A', true),
  ('b2000000-0000-4000-8000-00000000000b', 'TESTE MG Empresa B', true);

INSERT INTO user_companies (user_id, company_id, role) VALUES
  ('12000000-0000-4000-8000-000000000001', 'a2000000-0000-4000-8000-00000000000a', 'master'),
  ('12000000-0000-4000-8000-000000000002', 'a2000000-0000-4000-8000-00000000000a', 'admin'),
  ('12000000-0000-4000-8000-000000000003', 'a2000000-0000-4000-8000-00000000000a', 'operator');

-- -------------------------------------------------------------------------
-- 1. Como admin_a (cliente)
-- -------------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims',
  '{"sub":"12000000-0000-4000-8000-000000000002","role":"authenticated"}', true);

DO $$
DECLARE
  v_bloqueou BOOLEAN;
  v_n INT;
BEGIN
  -- 1a. Não pode se dar o papel master (UPDATE na própria linha)
  v_bloqueou := false;
  BEGIN
    UPDATE user_companies SET role = 'master'
    WHERE user_id = '12000000-0000-4000-8000-000000000002'
      AND company_id = 'a2000000-0000-4000-8000-00000000000a';
    GET DIAGNOSTICS v_n = ROW_COUNT;
    v_bloqueou := (v_n = 0);
  EXCEPTION WHEN insufficient_privilege THEN v_bloqueou := true;
  END;
  IF NOT v_bloqueou THEN RAISE EXCEPTION 'FALHOU: admin conseguiu virar master por UPDATE'; END IF;

  -- 1b. Não pode criar um vínculo master para si (INSERT)
  v_bloqueou := false;
  BEGIN
    INSERT INTO user_companies (user_id, company_id, role)
    VALUES ('12000000-0000-4000-8000-000000000004', 'a2000000-0000-4000-8000-00000000000a', 'master');
  EXCEPTION WHEN insufficient_privilege THEN v_bloqueou := true;
  END;
  IF NOT v_bloqueou THEN RAISE EXCEPTION 'FALHOU: admin conseguiu criar vínculo master'; END IF;

  -- 1c. Não pode rebaixar o master da empresa
  UPDATE user_companies SET role = 'viewer'
  WHERE user_id = '12000000-0000-4000-8000-000000000001'
    AND company_id = 'a2000000-0000-4000-8000-00000000000a';
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 0 THEN RAISE EXCEPTION 'FALHOU: admin conseguiu alterar o master'; END IF;

  -- 1d. Não pode remover o master da empresa
  DELETE FROM user_companies
  WHERE user_id = '12000000-0000-4000-8000-000000000001'
    AND company_id = 'a2000000-0000-4000-8000-00000000000a';
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 0 THEN RAISE EXCEPTION 'FALHOU: admin conseguiu remover o master'; END IF;

  -- 1e. Não pode se colocar em outra empresa
  v_bloqueou := false;
  BEGIN
    INSERT INTO user_companies (user_id, company_id, role)
    VALUES ('12000000-0000-4000-8000-000000000002', 'b2000000-0000-4000-8000-00000000000b', 'admin');
  EXCEPTION WHEN insufficient_privilege THEN v_bloqueou := true;
  END;
  IF NOT v_bloqueou THEN RAISE EXCEPTION 'FALHOU: admin entrou em outra empresa'; END IF;

  -- 1f. Não pode mudar a própria linha para outra empresa
  v_bloqueou := false;
  BEGIN
    UPDATE user_companies SET company_id = 'b2000000-0000-4000-8000-00000000000b'
    WHERE user_id = '12000000-0000-4000-8000-000000000002'
      AND company_id = 'a2000000-0000-4000-8000-00000000000a';
    GET DIAGNOSTICS v_n = ROW_COUNT;
    v_bloqueou := (v_n = 0);
  EXCEPTION WHEN insufficient_privilege THEN v_bloqueou := true;
  END;
  IF NOT v_bloqueou THEN RAISE EXCEPTION 'FALHOU: admin se moveu para outra empresa'; END IF;

  -- 1g. Continua podendo pôr um membro comum na própria empresa
  -- (trocar papel e remover membros o app faz pelas funções
  -- update_company_member_role e remove_company_member)
  INSERT INTO user_companies (user_id, company_id, role)
  VALUES ('12000000-0000-4000-8000-000000000004', 'a2000000-0000-4000-8000-00000000000a', 'operator');
END $$;

RESET ROLE;

-- Nada mudou de verdade: o admin continua admin e o master continua lá
DO $$
BEGIN
  IF is_master('12000000-0000-4000-8000-000000000002') THEN
    RAISE EXCEPTION 'FALHOU: admin virou master';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM user_companies
                 WHERE user_id = '12000000-0000-4000-8000-000000000001'
                   AND company_id = 'a2000000-0000-4000-8000-00000000000a' AND role = 'master') THEN
    RAISE EXCEPTION 'FALHOU: vínculo do master foi alterado ou removido';
  END IF;
  IF EXISTS (SELECT 1 FROM user_companies
             WHERE user_id = '12000000-0000-4000-8000-000000000002'
               AND company_id = 'b2000000-0000-4000-8000-00000000000b') THEN
    RAISE EXCEPTION 'FALHOU: admin ganhou vínculo na empresa B';
  END IF;
END $$;

RESET ROLE;

-- -------------------------------------------------------------------------
-- 2. Como master_m: continua podendo dar o papel master
-- -------------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims',
  '{"sub":"12000000-0000-4000-8000-000000000001","role":"authenticated"}', true);

DO $$
DECLARE v_n INT;
BEGIN
  INSERT INTO user_companies (user_id, company_id, role)
  VALUES ('12000000-0000-4000-8000-000000000004', 'b2000000-0000-4000-8000-00000000000b', 'master');

  UPDATE user_companies SET role = 'operator'
  WHERE user_id = '12000000-0000-4000-8000-000000000004'
    AND company_id = 'b2000000-0000-4000-8000-00000000000b';
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 1 THEN RAISE EXCEPTION 'FALHOU: master não conseguiu alterar vínculo'; END IF;
END $$;

RESET ROLE;

SELECT 'TODOS OS TESTES PASSARAM' AS resultado;

ROLLBACK;
