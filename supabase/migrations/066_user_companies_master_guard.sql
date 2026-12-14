-- 066: admin de empresa não pode virar Master nem mexer em vínculo de Master.
-- Antes, as regras de user_companies deixavam o admin de uma empresa gravar
-- role = 'master' direto na tabela (na própria linha ou numa nova). Como
-- is_master() vale para o sistema todo, ele passava a ver todas as empresas.
-- A 061 já barrava isso na função "Adicionar membro"; aqui fecha a tabela.
--
-- Regra nova: só Master cria, altera ou remove vínculo com papel 'master'.
-- Admin continua gerenciando os demais papéis, só na própria empresa.
-- Teste: supabase/tests/master_guard_check.sql

DROP POLICY IF EXISTS "user_companies_insert_policy" ON user_companies;
DROP POLICY IF EXISTS "user_companies_update_policy" ON user_companies;
DROP POLICY IF EXISTS "user_companies_delete_policy" ON user_companies;

CREATE POLICY "user_companies_insert_policy" ON user_companies
  FOR INSERT WITH CHECK (
    is_master(auth.uid())
    OR (has_company_role(auth.uid(), company_id, ARRAY['admin']) AND role <> 'master')
  );

CREATE POLICY "user_companies_update_policy" ON user_companies
  FOR UPDATE
  USING (
    is_master(auth.uid())
    OR (has_company_role(auth.uid(), company_id, ARRAY['admin']) AND role <> 'master')
  )
  WITH CHECK (
    is_master(auth.uid())
    OR (has_company_role(auth.uid(), company_id, ARRAY['admin']) AND role <> 'master')
  );

CREATE POLICY "user_companies_delete_policy" ON user_companies
  FOR DELETE USING (
    user_id = auth.uid()
    OR is_master(auth.uid())
    OR (has_company_role(auth.uid(), company_id, ARRAY['admin']) AND role <> 'master')
  );
