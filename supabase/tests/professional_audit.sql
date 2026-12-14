-- =========================================================================
-- Auditoria para o papel "Profissional parceiro" (só leitura, não muda nada)
-- =========================================================================
-- Rode no SQL editor do Supabase. Procura caminhos que dão dados da empresa
-- a QUALQUER membro sem passar por has_company_access (o profissional
-- passaria por eles). Cada achado que dê dados da empresa precisa excluir o
-- papel 'professional' numa migration.
-- No SQL editor do Supabase só aparece o resultado da última consulta: rode
-- cada bloco (a), (b), (c) separadamente.
-- =========================================================================

-- (a) Políticas que olham user_companies direto ou liberam company_id IS NULL
SELECT 'a_politica' AS item, schemaname, tablename, policyname, cmd,
       qual, with_check
FROM pg_policies
WHERE COALESCE(qual, '') || ' ' || COALESCE(with_check, '') ILIKE '%user_companies%'
   OR COALESCE(qual, '') || ' ' || COALESCE(with_check, '') ILIKE '%company_id IS NULL%'
ORDER BY schemaname, tablename, policyname;

-- (b) Funções SECURITY DEFINER que leem user_companies sem has_company_access
SELECT 'b_funcao' AS item, n.nspname AS schema, p.proname AS funcao,
       pg_get_function_identity_arguments(p.oid) AS argumentos
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE p.prosecdef
  AND n.nspname NOT IN ('pg_catalog', 'information_schema', 'auth', 'storage', 'extensions', 'graphql', 'graphql_public', 'realtime', 'vault', 'pgsodium')
  AND p.prosrc ILIKE '%user_companies%'
  AND p.prosrc NOT ILIKE '%has_company_access%'
ORDER BY 2, 3;

-- (c) Linhas sem empresa (company_id IS NULL): hoje visíveis a qualquer login
--     nas tabelas com política "company_id IS NULL OR ...".
--     Se alguma contagem for > 0, PARAR e avisar o dono.
DO $$
DECLARE
  v_table TEXT;
  v_count BIGINT;
BEGIN
  CREATE TEMP TABLE IF NOT EXISTS _audit_null_company (tabela TEXT, linhas_sem_empresa BIGINT);
  TRUNCATE _audit_null_company;

  FOR v_table IN
    SELECT DISTINCT c.table_name
    FROM information_schema.columns c
    WHERE c.table_schema = 'public'
      AND c.column_name = 'company_id'
      AND (
        c.table_name IN ('receivables', 'payables', 'transactions', 'bank_accounts', 'categories')
        OR c.table_name IN (
          SELECT tablename FROM pg_policies
          WHERE schemaname = 'public'
            AND COALESCE(qual, '') || ' ' || COALESCE(with_check, '') ILIKE '%company_id IS NULL%'
        )
      )
  LOOP
    EXECUTE format('SELECT count(*) FROM public.%I WHERE company_id IS NULL', v_table) INTO v_count;
    INSERT INTO _audit_null_company VALUES (v_table, v_count);
  END LOOP;
END $$;

SELECT 'c_sem_empresa' AS item, tabela, linhas_sem_empresa
FROM _audit_null_company
ORDER BY linhas_sem_empresa DESC, tabela;
