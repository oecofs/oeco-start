-- =========================================================================
-- Oeco Start — Migration 058: Status "conciliada" calculado no banco
-- =========================================================================
-- Rodar inteira no Supabase Dashboard → SQL Editor. É idempotente.
--
-- Regra (a mesma de src/lib/reconciliation.ts → isReconciled):
--   uma transação está CONCILIADA se
--     • é transferência interna (is_internal_transfer = true), OU
--     • tem categoria (category_id) que existe e NÃO tem subcategoria
--       (nenhuma categoria com parent_id = essa categoria).
--   Categoria "pai" (que tem filhas) NÃO concilia: precisa da subcategoria.
--
-- Antes: o app decidia is_reconciled em cada tela, e cada tela podia
-- decidir diferente. Agora o banco calcula sozinho, em dois momentos:
--   1. Ao inserir/alterar uma transação  → trigger trg_transactions_reconciled
--   2. Ao criar/apagar/mover uma categoria (muda quem é "pai") →
--      trigger trg_categories_reconcile_children
-- Qualquer tentativa de gravar is_reconciled "na mão" é sobrescrita.
--
-- Meses FECHADOS (linha em bank_account_monthly_closures com a mesma
-- empresa, conta bancária e mês) nunca são tocados pelo trigger de
-- categorias nem pelo ajuste em massa (backfill) desta migration.
--
-- Os triggers rodam como quem está usando o app (sem SECURITY DEFINER),
-- então só alteram linhas que a pessoa já pode acessar pelo RLS.
-- Possível efeito: se uma categoria for mexida por alguém que não enxerga
-- todas as transações que a usam, essas transações não são atualizadas.
-- Na prática categorias e transações são da mesma empresa, então não
-- deve ocorrer; o backfill (rodado no SQL Editor, sem RLS) corrige
-- qualquer resíduo.
-- =========================================================================

-- -------------------------------------------------------------------------
-- 0. COLUNAS USADAS PELA REGRA
-- -------------------------------------------------------------------------
-- No banco de produção estas colunas já existem (o app as usa), mas nenhuma
-- migration anterior as declara. Os IF NOT EXISTS abaixo não fazem nada
-- onde já existem; só garantem que um banco novo também funcione.
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS is_internal_transfer BOOLEAN DEFAULT false;
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS bank_account_id UUID REFERENCES bank_accounts(id) ON DELETE SET NULL;
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS company_id UUID REFERENCES companies(id) ON DELETE CASCADE;

-- -------------------------------------------------------------------------
-- 1. FUNÇÃO DA REGRA
-- -------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION transaction_is_reconciled(
  p_category_id UUID,
  p_is_transfer BOOLEAN
) RETURNS BOOLEAN
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT COALESCE(p_is_transfer, false)
    OR (
      p_category_id IS NOT NULL
      AND EXISTS (SELECT 1 FROM categories c WHERE c.id = p_category_id)
      AND NOT EXISTS (SELECT 1 FROM categories ch WHERE ch.parent_id = p_category_id)
    );
$$;

-- -------------------------------------------------------------------------
-- 2. TRIGGER NA TRANSAÇÃO (BEFORE: grava o valor certo na própria linha)
-- -------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION trg_transactions_reconciled_fn()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT'
     OR NEW.category_id IS DISTINCT FROM OLD.category_id
     OR NEW.is_internal_transfer IS DISTINCT FROM OLD.is_internal_transfer
     OR NEW.is_reconciled IS DISTINCT FROM OLD.is_reconciled THEN
    NEW.is_reconciled := transaction_is_reconciled(NEW.category_id, NEW.is_internal_transfer);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_transactions_reconciled ON transactions;
CREATE TRIGGER trg_transactions_reconciled
  BEFORE INSERT OR UPDATE ON transactions
  FOR EACH ROW
  EXECUTE FUNCTION trg_transactions_reconciled_fn();

-- -------------------------------------------------------------------------
-- 3. TRIGGER NA CATEGORIA (AFTER: quando uma categoria ganha/perde filhas,
--    reavalia as transações dela — exceto em meses fechados)
-- -------------------------------------------------------------------------
-- Sem loop infinito: este trigger só faz UPDATE em transactions; o trigger
-- de transactions não mexe em categories.
CREATE OR REPLACE FUNCTION trg_categories_reconcile_children_fn()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_parent UUID;
  v_parents UUID[] := ARRAY[]::UUID[];
BEGIN
  IF TG_OP IN ('INSERT', 'UPDATE') AND NEW.parent_id IS NOT NULL THEN
    v_parents := v_parents || NEW.parent_id;
  END IF;
  IF TG_OP IN ('DELETE', 'UPDATE') AND OLD.parent_id IS NOT NULL THEN
    v_parents := v_parents || OLD.parent_id;
  END IF;

  FOR v_parent IN SELECT DISTINCT p FROM unnest(v_parents) AS p LOOP
    UPDATE transactions t
       SET is_reconciled = transaction_is_reconciled(t.category_id, t.is_internal_transfer)
     WHERE t.category_id = v_parent
       AND t.is_reconciled IS DISTINCT FROM transaction_is_reconciled(t.category_id, t.is_internal_transfer)
       AND NOT EXISTS (
         SELECT 1 FROM bank_account_monthly_closures cl
          WHERE cl.company_id = t.company_id
            AND cl.bank_account_id = t.bank_account_id
            AND cl.month_ref = t.month_ref
       );
  END LOOP;

  RETURN NULL; -- trigger AFTER: o retorno é ignorado
END;
$$;

DROP TRIGGER IF EXISTS trg_categories_reconcile_children ON categories;
CREATE TRIGGER trg_categories_reconcile_children
  AFTER INSERT OR DELETE OR UPDATE OF parent_id ON categories
  FOR EACH ROW
  EXECUTE FUNCTION trg_categories_reconcile_children_fn();

-- -------------------------------------------------------------------------
-- 4. AJUSTE EM MASSA (BACKFILL) — só linhas que mudam, só meses abertos
-- -------------------------------------------------------------------------
UPDATE transactions t
   SET is_reconciled = transaction_is_reconciled(t.category_id, t.is_internal_transfer)
 WHERE t.is_reconciled IS DISTINCT FROM transaction_is_reconciled(t.category_id, t.is_internal_transfer)
   AND NOT EXISTS (
     SELECT 1 FROM bank_account_monthly_closures cl
      WHERE cl.company_id = t.company_id
        AND cl.bank_account_id = t.bank_account_id
        AND cl.month_ref = t.month_ref
   );

-- =========================================================================
-- TESTE MANUAL (tudo comentado: rodar a migration inteira NÃO executa isto)
-- =========================================================================
-- Para testar: tire os "-- " das linhas do bloco, troque os 6 valores
-- abaixo e rode SÓ o bloco. Ele termina em ROLLBACK, então nada é gravado.
--
--   USUARIO_ID     → id de um usuário seu (Authentication → Users)
--   EMPRESA_ID     → id de uma empresa sua (tabela companies)
--   MES_ABERTO     → um mês que NÃO esteja fechado, ex.: '2099-01'
--   PAI_ID         → id de uma categoria que TEM subcategorias
--   FILHA_ID       → id de uma subcategoria dessa mesma categoria PAI
--   FOLHA_ID       → id de uma categoria SEM subcategorias (para o teste 5)
--
-- Esperado: 1) false  2) true  3) true  4) false  5) false
--
-- BEGIN;
--
-- INSERT INTO transactions (id, user_id, company_id, category_id, month_ref, date, description, amount)
-- VALUES ('00000000-0000-0000-0000-0000000000a1', 'USUARIO_ID', 'EMPRESA_ID', 'PAI_ID', 'MES_ABERTO', '2099-01-10', 'teste 058', -10);
-- SELECT is_reconciled AS "1) categoria pai (esperado false)"
--   FROM transactions WHERE id = '00000000-0000-0000-0000-0000000000a1';
--
-- UPDATE transactions SET category_id = 'FILHA_ID'
--  WHERE id = '00000000-0000-0000-0000-0000000000a1';
-- SELECT is_reconciled AS "2) subcategoria (esperado true)"
--   FROM transactions WHERE id = '00000000-0000-0000-0000-0000000000a1';
--
-- UPDATE transactions SET is_internal_transfer = true, category_id = NULL
--  WHERE id = '00000000-0000-0000-0000-0000000000a1';
-- SELECT is_reconciled AS "3) transferencia interna (esperado true)"
--   FROM transactions WHERE id = '00000000-0000-0000-0000-0000000000a1';
--
-- INSERT INTO transactions (id, user_id, company_id, category_id, month_ref, date, description, amount, is_reconciled)
-- VALUES ('00000000-0000-0000-0000-0000000000a2', 'USUARIO_ID', 'EMPRESA_ID', NULL, 'MES_ABERTO', '2099-01-10', 'teste 058 sem categoria', -10, true);
-- SELECT is_reconciled AS "4) sem categoria, tentou true (esperado false)"
--   FROM transactions WHERE id = '00000000-0000-0000-0000-0000000000a2';
--
-- -- 5) Gatilho das categorias: uma categoria que era "folha" (sem filhas) e tinha
-- --    transação conciliada ganha uma subcategoria. A transação (mês aberto)
-- --    deve voltar a NÃO conciliada, porque agora precisa da subcategoria.
-- INSERT INTO transactions (id, user_id, company_id, category_id, month_ref, date, description, amount)
-- VALUES ('00000000-0000-0000-0000-0000000000a3', 'USUARIO_ID', 'EMPRESA_ID', 'FOLHA_ID', 'MES_ABERTO', '2099-01-10', 'teste 058 gatilho categoria', -10);
-- SELECT is_reconciled AS "5a) categoria folha (esperado true)"
--   FROM transactions WHERE id = '00000000-0000-0000-0000-0000000000a3';
--
-- INSERT INTO categories (id, company_id, name, type, parent_id)
-- VALUES ('00000000-0000-0000-0000-0000000000b1', 'EMPRESA_ID', 'teste 058 filha', 'expense', 'FOLHA_ID');
-- SELECT is_reconciled AS "5b) depois de criar filha (esperado false)"
--   FROM transactions WHERE id = '00000000-0000-0000-0000-0000000000a3';
--
-- ROLLBACK;
--
-- Se o INSERT reclamar de alguma coluna obrigatória a mais, preencha-a.
