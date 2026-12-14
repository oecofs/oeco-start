-- =========================================================================
-- Oeco Start — Migration 059: Regras de conciliação (bank_rules)
-- =========================================================================
-- Rodar inteira no Supabase Dashboard → SQL Editor. É idempotente.
--
-- Cada empresa cadastra regras do tipo "se o texto do extrato contém/é igual
-- a X (e o valor bate), sugerir a categoria Y". As regras só SUGEREM: nada é
-- aplicado sem o clique do usuário.
--
-- Segurança:
--   • RLS: a empresa só enxerga e altera as próprias regras.
--   • Trigger: a categoria da regra precisa pertencer à MESMA empresa da
--     regra (impede apontar para a categoria de outra empresa).
-- =========================================================================

-- -------------------------------------------------------------------------
-- 1. TABELA
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS bank_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  direction TEXT NOT NULL CHECK (direction IN ('income', 'expense')),
  text_mode TEXT NOT NULL CHECK (text_mode IN ('exact', 'contains')),
  text TEXT NOT NULL CHECK (length(trim(text)) >= 3),
  amount_mode TEXT NOT NULL DEFAULT 'any' CHECK (amount_mode IN ('any', 'exact', 'range')),
  amount_min DECIMAL(12,2),
  amount_max DECIMAL(12,2),
  category_id UUID NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  cost_center TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'ignored')),
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL DEFAULT auth.uid(),
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now(),
  CONSTRAINT bank_rules_amount_check CHECK (
    (amount_mode = 'any' AND amount_min IS NULL AND amount_max IS NULL)
    OR (amount_mode = 'exact' AND amount_min IS NOT NULL AND amount_max IS NOT NULL
        AND amount_min = amount_max AND amount_min > 0)
    OR (amount_mode = 'range' AND amount_min IS NOT NULL AND amount_max IS NOT NULL
        AND amount_min > 0 AND amount_min <= amount_max)
  )
);
-- amount_mode: 'any' = qualquer valor (min e max vazios);
--              'exact' = valor exato (min = max, maior que zero);
--              'range' = faixa (0 < min <= max).

CREATE INDEX IF NOT EXISTS idx_bank_rules_company_id ON bank_rules(company_id);

-- -------------------------------------------------------------------------
-- 2. RLS
-- -------------------------------------------------------------------------
ALTER TABLE bank_rules ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'bank_rules' AND policyname = 'bank_rules_company_access'
  ) THEN
    CREATE POLICY "bank_rules_company_access" ON bank_rules
      FOR ALL USING (has_company_access(auth.uid(), company_id))
      WITH CHECK (has_company_access(auth.uid(), company_id));
  END IF;
END $$;

-- -------------------------------------------------------------------------
-- 3. TRIGGER: categoria precisa ser da mesma empresa + updated_at
-- -------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION bank_rules_check_category()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_category_company UUID;
BEGIN
  SELECT company_id INTO v_category_company
  FROM categories WHERE id = NEW.category_id;

  -- Categoria inexistente (v_category_company nulo) ou de outra empresa
  IF v_category_company IS DISTINCT FROM NEW.company_id THEN
    RAISE EXCEPTION 'CATEGORIA_DE_OUTRA_EMPRESA';
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS bank_rules_check_category ON bank_rules;
CREATE TRIGGER bank_rules_check_category
  BEFORE INSERT OR UPDATE ON bank_rules
  FOR EACH ROW EXECUTE FUNCTION bank_rules_check_category();

-- -------------------------------------------------------------------------
-- 4. TESTE MANUAL (opcional) — tudo comentado; nada roda sem você querer
-- -------------------------------------------------------------------------
-- Para testar: tire os "-- " do bloco abaixo, troque os valores de exemplo
-- e rode no SQL Editor. O ROLLBACK no fim desfaz tudo (nada fica salvo).
--
--   <ID_EMPRESA_A>        = id (uuid) de uma empresa sua (tabela companies)
--   <ID_CATEGORIA_DA_A>   = id de uma categoria DESSA mesma empresa
--   <ID_CATEGORIA_DE_B>   = id de uma categoria de OUTRA empresa
--
-- Obs.: o SQL Editor roda como administrador (ignora RLS); este teste cobre
-- as CHECKs e o trigger, não a política de RLS.
--
-- BEGIN;
--
-- -- 1) Regra válida → deve funcionar
-- INSERT INTO bank_rules (company_id, direction, text_mode, text, amount_mode, category_id)
-- VALUES ('<ID_EMPRESA_A>', 'expense', 'contains', 'cemig', 'any', '<ID_CATEGORIA_DA_A>');
--
-- -- 2) Faixa invertida (200 a 100) → deve FALHAR na CHECK bank_rules_amount_check
-- INSERT INTO bank_rules (company_id, direction, text_mode, text, amount_mode, amount_min, amount_max, category_id)
-- VALUES ('<ID_EMPRESA_A>', 'expense', 'contains', 'cemig', 'range', 200, 100, '<ID_CATEGORIA_DA_A>');
--
-- -- (Se o passo 2 der erro, a transação aborta: rode ROLLBACK; e comece o
-- --  passo 3 com um novo BEGIN;)
--
-- -- 3) Categoria de outra empresa → deve FALHAR com CATEGORIA_DE_OUTRA_EMPRESA
-- INSERT INTO bank_rules (company_id, direction, text_mode, text, amount_mode, category_id)
-- VALUES ('<ID_EMPRESA_A>', 'expense', 'contains', 'cemig', 'any', '<ID_CATEGORIA_DE_B>');
--
-- ROLLBACK;
