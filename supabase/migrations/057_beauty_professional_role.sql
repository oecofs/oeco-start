-- =========================================================================
-- Oeco Start — Migration 057: papel "Profissional parceiro" (beauty)
-- =========================================================================
-- Cria o papel 'professional' em user_companies. Esse papel é FECHADO POR
-- PADRÃO: o profissional não lê nenhum dado da empresa pelas políticas
-- normais (has_company_access, storage e ops_* devolvem "não"). Ele só verá
-- o que funções próprias (tasks seguintes) liberarem.
--
-- Pode continuar lendo: a própria linha em user_companies e a linha da
-- empresa em companies (para o app saber onde ele está).
--
-- Pré-requisito: 056_fix_open_rls_policies.sql já aplicada.
-- Idempotente.
-- =========================================================================

-- 1. Papel 'professional' permitido em user_companies
--    (remove qualquer CHECK antigo sobre "role", seja qual for o nome dele)
DO $$
DECLARE
  v_name TEXT;
BEGIN
  FOR v_name IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'public.user_companies'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%role%'
  LOOP
    EXECUTE format('ALTER TABLE public.user_companies DROP CONSTRAINT %I', v_name);
  END LOOP;
END $$;

ALTER TABLE user_companies ADD CONSTRAINT user_companies_role_check
  CHECK (role IN ('master', 'admin', 'operator', 'viewer', 'professional'));

-- 2. Colunas e índice do profissional
ALTER TABLE beauty_professionals
  ADD COLUMN IF NOT EXISTS can_view_client_phone BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE beauty_orders
  ADD COLUMN IF NOT EXISTS opened_by_professional_id UUID
    REFERENCES beauty_professionals(id) ON DELETE SET NULL;

CREATE UNIQUE INDEX IF NOT EXISTS ux_beauty_professionals_company_user
  ON beauty_professionals(company_id, user_id)
  WHERE user_id IS NOT NULL;

-- 3. has_company_access: profissional da empresa => sem acesso
--    (mesma definição de hoje, com o bloqueio logo após o ramo master)
CREATE OR REPLACE FUNCTION has_company_access(p_user_id UUID, p_company_id UUID)
RETURNS BOOLEAN
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
BEGIN
  IF p_user_id IS NULL THEN
    RETURN FALSE;
  END IF;

  IF is_master(p_user_id) THEN
    RETURN TRUE;
  END IF;

  IF EXISTS (
    SELECT 1 FROM user_companies
    WHERE user_id = p_user_id AND company_id = p_company_id AND role = 'professional'
  ) THEN
    RETURN FALSE;
  END IF;

  IF p_company_id IS NULL THEN
    RETURN TRUE; -- Permite acesso a registros legados sem empresa
  END IF;

  RETURN EXISTS (
    SELECT 1 FROM user_companies
    WHERE user_id = p_user_id AND company_id = p_company_id
  );
END;
$$ LANGUAGE plpgsql;

-- 4. Arquivos (storage): profissional não abre comprovantes da empresa
CREATE OR REPLACE FUNCTION storage_company_access(p_object_name TEXT)
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT auth.uid() IS NOT NULL AND (
    is_master(auth.uid())
    OR EXISTS (
      SELECT 1 FROM user_companies uc
      WHERE uc.user_id = auth.uid()
        AND uc.company_id::text = split_part(p_object_name, '/', 1)
        AND uc.role <> 'professional'
    )
  );
$$;

REVOKE ALL ON FUNCTION storage_company_access(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION storage_company_access(TEXT) TO authenticated;

-- 5. Tabelas ops_* liberadas a "qualquer membro": tira o profissional
--    (mesma regra de antes, só sem o papel 'professional')
DROP POLICY IF EXISTS "ops_vault_secure" ON ops_client_vault;
CREATE POLICY "ops_vault_secure" ON ops_client_vault
  FOR ALL USING (
    company_id IN (
      SELECT company_id FROM user_companies
      WHERE user_id = auth.uid() AND role <> 'professional'
    )
  );

DROP POLICY IF EXISTS "ops_contracts_secure" ON ops_company_contracts;
CREATE POLICY "ops_contracts_secure" ON ops_company_contracts
  FOR ALL USING (
    company_id IN (
      SELECT company_id FROM user_companies
      WHERE user_id = auth.uid() AND role <> 'professional'
    )
  );

DROP POLICY IF EXISTS "ops_tasks_secure" ON ops_tasks;
CREATE POLICY "ops_tasks_secure" ON ops_tasks
  FOR ALL USING (
    company_id IN (
      SELECT company_id FROM user_companies
      WHERE user_id = auth.uid() AND role <> 'professional'
    )
  );
