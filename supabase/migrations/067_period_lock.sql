-- =========================================================================
-- Oeco Start — Migration 067: Finalizar e bloquear o período
-- =========================================================================
-- Rodar inteira no Supabase Dashboard → SQL Editor. É idempotente.
--
-- "Finalizar conciliação" continua só informativo, para todos.
-- O master pode BLOQUEAR um mês já finalizado. Com o mês bloqueado,
-- ninguém (nem o master) cria, altera, move ou apaga transações daquele
-- mês, até o master DESBLOQUEAR. A trava fica aqui no banco, então vale
-- para todas as telas e rotas de API.
--
-- Conferência: supabase/tests/period_lock_check.sql (toda linha ok = true).
-- =========================================================================

-- -------------------------------------------------------------------------
-- 1. COLUNAS DE ESTADO DO MÊS
-- -------------------------------------------------------------------------
ALTER TABLE reconciliation_status ADD COLUMN IF NOT EXISTS finalized_by_email TEXT;
ALTER TABLE reconciliation_status ADD COLUMN IF NOT EXISTS locked_at TIMESTAMPTZ;
ALTER TABLE reconciliation_status ADD COLUMN IF NOT EXISTS locked_by UUID;
ALTER TABLE reconciliation_status ADD COLUMN IF NOT EXISTS locked_by_email TEXT;
ALTER TABLE reconciliation_status ADD COLUMN IF NOT EXISTS changed_after_finalize_at TIMESTAMPTZ;

-- -------------------------------------------------------------------------
-- 2. UM REGISTRO POR (EMPRESA, MÊS)
-- -------------------------------------------------------------------------
-- Remove duplicatas da mesma empresa e mês, mantendo a mais recente.
DELETE FROM reconciliation_status a
 USING reconciliation_status b
 WHERE a.company_id IS NOT NULL
   AND a.company_id = b.company_id
   AND a.month_ref = b.month_ref
   AND (COALESCE(a.finalized_at, a.created_at), a.id)
     < (COALESCE(b.finalized_at, b.created_at), b.id);

-- A regra antiga (um registro por usuário e mês) impedia o master de
-- finalizar o mesmo mês em duas empresas. A regra certa é por empresa.
ALTER TABLE reconciliation_status DROP CONSTRAINT IF EXISTS reconciliation_status_month_ref_user_id_key;

CREATE UNIQUE INDEX IF NOT EXISTS reconciliation_status_company_month_key
  ON reconciliation_status (company_id, month_ref)
  WHERE company_id IS NOT NULL;

-- -------------------------------------------------------------------------
-- 3. HISTÓRICO DE BLOQUEIOS E DESBLOQUEIOS
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS period_lock_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  month_ref TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('lock', 'unlock')),
  user_id UUID,
  user_email TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_period_lock_events_company_month
  ON period_lock_events (company_id, month_ref);

ALTER TABLE period_lock_events ENABLE ROW LEVEL SECURITY;

-- Só leitura, para quem tem acesso à empresa. Não há policy de escrita:
-- só as funções lock_period/unlock_period (SECURITY DEFINER) gravam aqui.
DROP POLICY IF EXISTS "period_lock_events_read" ON period_lock_events;
CREATE POLICY "period_lock_events_read" ON period_lock_events
  FOR SELECT USING (has_company_access(auth.uid(), company_id));

-- -------------------------------------------------------------------------
-- 4. O MÊS ESTÁ BLOQUEADO?
-- -------------------------------------------------------------------------
-- SECURITY DEFINER: a resposta não pode depender do que o RLS deixa ver.
CREATE OR REPLACE FUNCTION period_is_locked(p_company_id UUID, p_month_ref TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p_company_id IS NOT NULL AND p_month_ref IS NOT NULL AND EXISTS (
    SELECT 1 FROM reconciliation_status r
     WHERE r.company_id = p_company_id
       AND r.month_ref = p_month_ref
       AND r.locked_at IS NOT NULL
  );
$$;

REVOKE EXECUTE ON FUNCTION period_is_locked(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION period_is_locked(UUID, TEXT) TO authenticated;

-- -------------------------------------------------------------------------
-- 5. BLOQUEAR E DESBLOQUEAR (só o master)
-- -------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION lock_period(p_company_id UUID, p_month_ref TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_email TEXT := auth.jwt() ->> 'email';
  v_n INT;
BEGIN
  IF NOT is_master(auth.uid()) THEN
    RAISE EXCEPTION 'Só o master pode bloquear o período.' USING ERRCODE = '42501';
  END IF;

  PERFORM set_config('oeco.period_lock_rpc', 'on', true);

  UPDATE reconciliation_status
     SET locked_at = now(),
         locked_by = auth.uid(),
         locked_by_email = v_email
   WHERE company_id = p_company_id
     AND month_ref = p_month_ref
     AND status = 'sent_to_cfo'
     AND locked_at IS NULL;
  GET DIAGNOSTICS v_n = ROW_COUNT;

  PERFORM set_config('oeco.period_lock_rpc', 'off', true);

  IF v_n = 0 THEN
    RAISE EXCEPTION 'Só dá para bloquear um mês finalizado e ainda não bloqueado.' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO period_lock_events (company_id, month_ref, action, user_id, user_email)
  VALUES (p_company_id, p_month_ref, 'lock', auth.uid(), v_email);
END;
$$;

CREATE OR REPLACE FUNCTION unlock_period(p_company_id UUID, p_month_ref TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_email TEXT := auth.jwt() ->> 'email';
  v_n INT;
BEGIN
  IF NOT is_master(auth.uid()) THEN
    RAISE EXCEPTION 'Só o master pode desbloquear o período.' USING ERRCODE = '42501';
  END IF;

  PERFORM set_config('oeco.period_lock_rpc', 'on', true);

  UPDATE reconciliation_status
     SET locked_at = NULL,
         locked_by = NULL,
         locked_by_email = NULL
   WHERE company_id = p_company_id
     AND month_ref = p_month_ref
     AND locked_at IS NOT NULL;
  GET DIAGNOSTICS v_n = ROW_COUNT;

  PERFORM set_config('oeco.period_lock_rpc', 'off', true);

  IF v_n = 0 THEN
    RAISE EXCEPTION 'Este mês não está bloqueado.' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO period_lock_events (company_id, month_ref, action, user_id, user_email)
  VALUES (p_company_id, p_month_ref, 'unlock', auth.uid(), v_email);
END;
$$;

REVOKE EXECUTE ON FUNCTION lock_period(UUID, TEXT) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION unlock_period(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION lock_period(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION unlock_period(UUID, TEXT) TO authenticated;

-- -------------------------------------------------------------------------
-- 6. PROTEÇÃO DO REGISTRO DO MÊS (reconciliation_status)
-- -------------------------------------------------------------------------
-- • locked_at/locked_by/locked_by_email só mudam pelas funções acima.
-- • Registro bloqueado não pode ser alterado nem apagado (exceto na
--   exclusão da empresa inteira).
-- • Ao finalizar: grava o e-mail de quem finalizou e limpa o aviso
--   "alterado depois de finalizado".
-- • changed_after_finalize_at só é preenchido pelo trigger da seção 8.
CREATE OR REPLACE FUNCTION trg_reconciliation_status_guard_fn()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_rpc BOOLEAN := COALESCE(current_setting('oeco.period_lock_rpc', true), '') = 'on';
  v_flag BOOLEAN := COALESCE(current_setting('oeco.period_flag', true), '') = 'on';
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.locked_at IS NOT NULL
       AND EXISTS (SELECT 1 FROM companies WHERE id = OLD.company_id) THEN
      RAISE EXCEPTION 'PERIODO_BLOQUEADO' USING ERRCODE = 'P0001';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NOT v_rpc AND (NEW.locked_at IS NOT NULL OR NEW.locked_by IS NOT NULL OR NEW.locked_by_email IS NOT NULL) THEN
      RAISE EXCEPTION 'Só o master pode bloquear o período.' USING ERRCODE = '42501';
    END IF;
    NEW.changed_after_finalize_at := NULL;
    IF NEW.status = 'sent_to_cfo' THEN
      NEW.finalized_by_email := auth.jwt() ->> 'email';
    ELSE
      NEW.finalized_by_email := NULL;
    END IF;
    RETURN NEW;
  END IF;

  -- UPDATE
  IF NOT v_rpc AND (
       NEW.locked_at IS DISTINCT FROM OLD.locked_at
    OR NEW.locked_by IS DISTINCT FROM OLD.locked_by
    OR NEW.locked_by_email IS DISTINCT FROM OLD.locked_by_email) THEN
    RAISE EXCEPTION 'Só o master pode bloquear ou desbloquear o período.' USING ERRCODE = '42501';
  END IF;

  IF NOT v_rpc AND OLD.locked_at IS NOT NULL THEN
    RAISE EXCEPTION 'PERIODO_BLOQUEADO' USING ERRCODE = 'P0001';
  END IF;

  IF NEW.status = 'sent_to_cfo'
     AND (OLD.status IS DISTINCT FROM 'sent_to_cfo' OR NEW.finalized_at IS DISTINCT FROM OLD.finalized_at) THEN
    -- finalizou (de novo)
    NEW.finalized_by_email := auth.jwt() ->> 'email';
    NEW.changed_after_finalize_at := NULL;
  ELSE
    NEW.finalized_by_email := OLD.finalized_by_email;
    IF NOT v_flag THEN
      NEW.changed_after_finalize_at := OLD.changed_after_finalize_at;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_reconciliation_status_guard ON reconciliation_status;
CREATE TRIGGER trg_reconciliation_status_guard
  BEFORE INSERT OR UPDATE OR DELETE ON reconciliation_status
  FOR EACH ROW
  EXECUTE FUNCTION trg_reconciliation_status_guard_fn();

-- -------------------------------------------------------------------------
-- 7. TRAVA DAS TRANSAÇÕES
-- -------------------------------------------------------------------------
-- Recusa criar, alterar, mover ou apagar transação de mês bloqueado,
-- para todos (inclusive o master). Também barra o ON DELETE SET NULL de
-- cadastros (categoria, conta, conta a pagar...) usados no mês bloqueado.
-- Exceção: exclusão da empresa inteira (a empresa já não existe mais).
CREATE OR REPLACE FUNCTION trg_transactions_period_lock_fn()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Exclusão da empresa inteira: a cascata apaga as transações e limpa
  -- (SET NULL) os cadastros apagados junto. A empresa já não existe.
  IF TG_OP IN ('UPDATE', 'DELETE')
     AND OLD.company_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM companies WHERE id = OLD.company_id) THEN
    IF TG_OP = 'DELETE' THEN
      RETURN OLD;
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP IN ('UPDATE', 'DELETE')
     AND period_is_locked(OLD.company_id, COALESCE(OLD.month_ref, to_char(OLD.date, 'YYYY-MM'))) THEN
    RAISE EXCEPTION 'PERIODO_BLOQUEADO'
      USING ERRCODE = 'P0001',
            HINT = 'Este mês está bloqueado pela Oeco. Peça ao master para desbloquear.';
  END IF;

  IF TG_OP IN ('INSERT', 'UPDATE')
     AND period_is_locked(NEW.company_id, COALESCE(NEW.month_ref, to_char(NEW.date, 'YYYY-MM'))) THEN
    RAISE EXCEPTION 'PERIODO_BLOQUEADO'
      USING ERRCODE = 'P0001',
            HINT = 'Este mês está bloqueado pela Oeco. Peça ao master para desbloquear.';
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_transactions_period_lock ON transactions;
CREATE TRIGGER trg_transactions_period_lock
  BEFORE INSERT OR UPDATE OR DELETE ON transactions
  FOR EACH ROW
  EXECUTE FUNCTION trg_transactions_period_lock_fn();

-- -------------------------------------------------------------------------
-- 8. DEPOIS DE MEXER NUMA TRANSAÇÃO: AVISO E SALDOS VELHOS
-- -------------------------------------------------------------------------
-- • Mês finalizado (e não bloqueado) que recebe criação, edição ou exclusão
--   de transação ganha o aviso "alterado depois de finalizado".
-- • Os saldos de fechamento salvos daquela conta, do mês alterado em
--   diante, são apagados (ficaram velhos). Finalizar de novo grava outra vez.
-- Vale para a linha antiga e a nova (transação movida de mês ou de conta).
CREATE OR REPLACE FUNCTION trg_transactions_after_change_fn()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_company UUID;
  v_account UUID;
  v_month TEXT;
  i INT;
BEGIN
  PERFORM set_config('oeco.period_flag', 'on', true);

  FOR i IN 1..2 LOOP
    IF i = 1 AND TG_OP IN ('UPDATE', 'DELETE') THEN
      v_company := OLD.company_id;
      v_account := OLD.bank_account_id;
      v_month := COALESCE(OLD.month_ref, to_char(OLD.date, 'YYYY-MM'));
    ELSIF i = 2 AND TG_OP IN ('INSERT', 'UPDATE') THEN
      v_company := NEW.company_id;
      v_account := NEW.bank_account_id;
      v_month := COALESCE(NEW.month_ref, to_char(NEW.date, 'YYYY-MM'));
    ELSE
      CONTINUE;
    END IF;

    IF v_company IS NOT NULL AND v_month IS NOT NULL THEN
      UPDATE reconciliation_status
         SET changed_after_finalize_at = now()
       WHERE company_id = v_company
         AND month_ref = v_month
         AND status = 'sent_to_cfo'
         AND locked_at IS NULL;
    END IF;

    IF v_account IS NOT NULL AND v_month IS NOT NULL THEN
      DELETE FROM bank_account_monthly_closures
       WHERE bank_account_id = v_account
         AND month_ref >= v_month;
    END IF;
  END LOOP;

  PERFORM set_config('oeco.period_flag', 'off', true);
  RETURN NULL; -- trigger AFTER: o retorno é ignorado
END;
$$;

DROP TRIGGER IF EXISTS trg_transactions_after_change ON transactions;
CREATE TRIGGER trg_transactions_after_change
  AFTER INSERT OR UPDATE OR DELETE ON transactions
  FOR EACH ROW
  EXECUTE FUNCTION trg_transactions_after_change_fn();

-- -------------------------------------------------------------------------
-- 9. AJUSTE DA 058: o recálculo de "Conciliada" pula meses bloqueados
-- -------------------------------------------------------------------------
-- Igual à 058, com uma condição a mais (NOT period_is_locked). Sem isso,
-- criar uma subcategoria sob uma categoria usada num mês bloqueado daria erro.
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
       AND NOT period_is_locked(t.company_id, t.month_ref)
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
