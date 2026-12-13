-- Teste da migration 061. Rodar inteiro; tudo é desfeito no ROLLBACK.
-- Esperado: 'TODOS OS TESTES PASSARAM'.
BEGIN;

INSERT INTO companies (id, name, cnpj, is_active) VALUES
  ('a1000000-0000-4000-8000-00000000000a', 'TESTE Salão P', '00.000.000/0001-91', true),
  ('b1000000-0000-4000-8000-00000000000b', 'TESTE Outra P', '11.111.111/0001-91', true);

INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at) VALUES
  ('11000000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'teste.pub.dono@exemplo.test', '', now(), now()),
  ('11000000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'teste.pub.prof@exemplo.test', '', now(), now());

INSERT INTO user_companies (user_id, company_id, role) VALUES
  ('11000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-00000000000a', 'admin'),
  ('11000000-0000-4000-8000-000000000002', 'a1000000-0000-4000-8000-00000000000a', 'professional');

INSERT INTO beauty_professionals (id, company_id, name, cpf_cnpj, pix_key, phone, is_active) VALUES
  ('c1000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-00000000000a', 'TESTE Prof P', '123.456.789-00', 'pix@teste', '11999990000', true);

INSERT INTO beauty_services (id, company_id, name, price, duration_minutes, is_active) VALUES
  ('d1000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-00000000000a', 'TESTE Corte P', 50, 30, true);

-- 1. Visitante sem login: não lê as tabelas, mas o catálogo público funciona
SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claims', '{"role":"anon"}', true);
DO $$
DECLARE v JSONB;
BEGIN
  IF (SELECT count(*) FROM companies) <> 0 THEN RAISE EXCEPTION 'FALHOU: anon lê companies'; END IF;
  IF (SELECT count(*) FROM beauty_professionals) <> 0 THEN RAISE EXCEPTION 'FALHOU: anon lê beauty_professionals'; END IF;
  IF (SELECT count(*) FROM beauty_services) <> 0 THEN RAISE EXCEPTION 'FALHOU: anon lê beauty_services'; END IF;

  v := get_public_salon_catalog('a1000000-0000-4000-8000-00000000000a', NULL);
  IF v ? 'error' THEN RAISE EXCEPTION 'FALHOU: catálogo público deu erro %', v; END IF;
  IF NOT (v::text LIKE '%TESTE Prof P%' AND v::text LIKE '%TESTE Corte P%') THEN
    RAISE EXCEPTION 'FALHOU: catálogo público sem profissional/serviço: %', v;
  END IF;
  IF v::text LIKE '%123.456.789-00%' OR v::text LIKE '%pix@teste%' OR v::text LIKE '%11999990000%' THEN
    RAISE EXCEPTION 'FALHOU: catálogo público expõe dado pessoal';
  END IF;
END $$;
RESET ROLE;

-- 2. Dono (admin) da empresa A: vê a própria empresa, profissional e serviço; não vê a B
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"11000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM companies WHERE id = 'a1000000-0000-4000-8000-00000000000a') THEN RAISE EXCEPTION 'FALHOU: dono não vê a própria empresa'; END IF;
  IF EXISTS (SELECT 1 FROM companies WHERE id = 'b1000000-0000-4000-8000-00000000000b') THEN RAISE EXCEPTION 'FALHOU: dono vê empresa alheia'; END IF;
  IF (SELECT count(*) FROM companies) <> 1 THEN RAISE EXCEPTION 'FALHOU: dono vê outras empresas'; END IF;
  IF NOT EXISTS (SELECT 1 FROM beauty_professionals WHERE id = 'c1000000-0000-4000-8000-000000000001') THEN RAISE EXCEPTION 'FALHOU: dono não vê o profissional'; END IF;
  IF NOT EXISTS (SELECT 1 FROM beauty_services WHERE id = 'd1000000-0000-4000-8000-000000000001') THEN RAISE EXCEPTION 'FALHOU: dono não vê o serviço'; END IF;
END $$;
RESET ROLE;

-- 3. Profissional parceiro: vê o nome da própria empresa, mas não o cadastro dos profissionais
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"11000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM companies WHERE id = 'a1000000-0000-4000-8000-00000000000a') THEN RAISE EXCEPTION 'FALHOU: profissional não vê a própria empresa'; END IF;
  IF (SELECT count(*) FROM companies) <> 1 THEN RAISE EXCEPTION 'FALHOU: profissional vê outras empresas'; END IF;
  IF (SELECT count(*) FROM beauty_professionals) <> 0 THEN RAISE EXCEPTION 'FALHOU: profissional lê beauty_professionals'; END IF;
  IF (SELECT count(*) FROM beauty_services) <> 0 THEN RAISE EXCEPTION 'FALHOU: profissional lê beauty_services'; END IF;
END $$;
RESET ROLE;

SELECT 'TODOS OS TESTES PASSARAM' AS resultado;
ROLLBACK;
