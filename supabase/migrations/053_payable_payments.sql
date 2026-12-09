-- =========================================================================
-- Oeco Start — Migration 053: Baixas de Contas a Pagar (payable_payments)
-- =========================================================================
-- Rodar inteira no Supabase Dashboard → SQL Editor. É idempotente.
--
-- Antes: cada conta guardava um único paid_amount, sobrescrito a cada baixa
-- (dois depósitos de R$ 500 numa conta de R$ 1.000 ficavam como "pago R$ 500").
--
-- Agora o valor pago é a SOMA de:
--   • transações do extrato vinculadas (transactions.payable_id)   → banco
--   • baixas em payable_payments com kind = 'cash'                 → espécie
-- e a conta considera também:
--   • kind = 'discount'  → desconto obtido (abate do que falta pagar)
--   • kind = 'interest'  → juros/multa (aumenta o que é devido)
--
-- payables.status / paid_amount / paid_at / is_manual_paid continuam
-- existindo, mas passam a ser CALCULADOS por trigger (recalc_payable).
-- Quem só lê essas colunas (comissões beauty, jurídico, perfil do
-- fornecedor) segue funcionando sem mudança.
-- =========================================================================

-- -------------------------------------------------------------------------
-- 1. TABELA DE BAIXAS
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS payable_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID REFERENCES companies(id) ON DELETE CASCADE NOT NULL,
  payable_id UUID REFERENCES payables(id) ON DELETE CASCADE NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('cash', 'discount', 'interest')),
  amount DECIMAL(12,2) NOT NULL CHECK (amount > 0),
  paid_at DATE NOT NULL DEFAULT CURRENT_DATE,
  transaction_id UUID REFERENCES transactions(id) ON DELETE CASCADE,
  notes TEXT,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL DEFAULT auth.uid(),
  created_at TIMESTAMPTZ DEFAULT now()
);
-- transaction_id: preenchido quando o desconto/juros nasceu da conciliação de
-- uma transação. Se a transação for desvinculada ou excluída, o ajuste some junto.

CREATE INDEX IF NOT EXISTS idx_payable_payments_payable_id ON payable_payments(payable_id);
CREATE INDEX IF NOT EXISTS idx_payable_payments_company_id ON payable_payments(company_id);
CREATE INDEX IF NOT EXISTS idx_payable_payments_transaction_id ON payable_payments(transaction_id);

ALTER TABLE payable_payments ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'payable_payments' AND policyname = 'payable_payments_company_access'
  ) THEN
    CREATE POLICY "payable_payments_company_access" ON payable_payments
      FOR ALL USING (has_company_access(auth.uid(), company_id))
      WITH CHECK (has_company_access(auth.uid(), company_id));
  END IF;
END $$;

-- company_id sempre igual ao da conta (não confia no que o cliente mandou)
CREATE OR REPLACE FUNCTION payable_payments_set_company()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  SELECT company_id INTO NEW.company_id FROM payables WHERE id = NEW.payable_id;
  IF NEW.company_id IS NULL THEN
    RAISE EXCEPTION 'CONTA_A_PAGAR_NAO_ENCONTRADA';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_payable_payments_set_company ON payable_payments;
CREATE TRIGGER trg_payable_payments_set_company
  BEFORE INSERT OR UPDATE OF payable_id ON payable_payments
  FOR EACH ROW EXECUTE FUNCTION payable_payments_set_company();

-- -------------------------------------------------------------------------
-- 2. RECÁLCULO DA CONTA
-- -------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION recalc_payable(p_payable_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_amount DECIMAL(12,2);
  v_status TEXT;
  v_bank DECIMAL(12,2);
  v_bank_last DATE;
  v_cash DECIMAL(12,2);
  v_discount DECIMAL(12,2);
  v_interest DECIMAL(12,2);
  v_pay_last DATE;
  v_paid DECIMAL(12,2);
  v_new_status TEXT;
  v_last DATE;
BEGIN
  IF p_payable_id IS NULL THEN
    RETURN;
  END IF;

  SELECT amount, status INTO v_amount, v_status
  FROM payables WHERE id = p_payable_id;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  SELECT COALESCE(SUM(ABS(amount)), 0), MAX(date)
    INTO v_bank, v_bank_last
  FROM transactions WHERE payable_id = p_payable_id;

  SELECT
    COALESCE(SUM(amount) FILTER (WHERE kind = 'cash'), 0),
    COALESCE(SUM(amount) FILTER (WHERE kind = 'discount'), 0),
    COALESCE(SUM(amount) FILTER (WHERE kind = 'interest'), 0),
    MAX(paid_at)
    INTO v_cash, v_discount, v_interest, v_pay_last
  FROM payable_payments WHERE payable_id = p_payable_id;

  v_paid := v_bank + v_cash;

  IF v_status = 'cancelled' THEN
    v_new_status := 'cancelled';
  ELSIF v_amount > 0 AND (v_paid + v_discount) >= (v_amount + v_interest) THEN
    v_new_status := 'paid';
  ELSIF v_paid > 0 OR v_discount > 0 THEN
    v_new_status := 'partial';
  ELSE
    v_new_status := 'open';
  END IF;

  v_last := CASE
    WHEN v_paid > 0 OR v_discount > 0 THEN GREATEST(v_bank_last, v_pay_last)
    ELSE NULL
  END;

  UPDATE payables
  SET status = v_new_status,
      paid_amount = v_paid,
      paid_at = v_last,
      is_manual_paid = (v_cash > 0)
  WHERE id = p_payable_id
    AND (status IS DISTINCT FROM v_new_status
      OR paid_amount IS DISTINCT FROM v_paid
      OR paid_at IS DISTINCT FROM v_last
      OR is_manual_paid IS DISTINCT FROM (v_cash > 0));
END;
$$;

-- Baixas entram/saem/mudam
CREATE OR REPLACE FUNCTION trg_recalc_from_payable_payments()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM recalc_payable(OLD.payable_id);
  ELSIF TG_OP = 'INSERT' THEN
    PERFORM recalc_payable(NEW.payable_id);
  ELSE
    IF NEW.payable_id IS DISTINCT FROM OLD.payable_id THEN
      PERFORM recalc_payable(OLD.payable_id);
    END IF;
    PERFORM recalc_payable(NEW.payable_id);
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_payable_payments_recalc ON payable_payments;
CREATE TRIGGER trg_payable_payments_recalc
  AFTER INSERT OR UPDATE OR DELETE ON payable_payments
  FOR EACH ROW EXECUTE FUNCTION trg_recalc_from_payable_payments();

-- Transação do extrato vinculada/desvinculada/alterada/excluída
CREATE OR REPLACE FUNCTION trg_recalc_from_transactions()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.payable_id IS NOT NULL THEN
      PERFORM recalc_payable(OLD.payable_id);
    END IF;
  ELSIF TG_OP = 'INSERT' THEN
    IF NEW.payable_id IS NOT NULL THEN
      PERFORM recalc_payable(NEW.payable_id);
    END IF;
  ELSE
    IF OLD.payable_id IS NOT NULL AND NEW.payable_id IS DISTINCT FROM OLD.payable_id THEN
      -- Desvinculou: ajustes (desconto/juros) criados por esta transação saem junto
      DELETE FROM payable_payments
      WHERE transaction_id = OLD.id AND payable_id = OLD.payable_id;
      PERFORM recalc_payable(OLD.payable_id);
    END IF;
    IF NEW.payable_id IS NOT NULL THEN
      PERFORM recalc_payable(NEW.payable_id);
    END IF;
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_transactions_recalc_payable ON transactions;
CREATE TRIGGER trg_transactions_recalc_payable
  AFTER INSERT OR UPDATE OF payable_id, amount, date OR DELETE ON transactions
  FOR EACH ROW EXECUTE FUNCTION trg_recalc_from_transactions();

-- Valor da conta editado → status pode mudar (ex.: virou parcial)
CREATE OR REPLACE FUNCTION trg_recalc_from_payables()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM recalc_payable(NEW.id);
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_payables_recalc_on_amount ON payables;
CREATE TRIGGER trg_payables_recalc_on_amount
  AFTER UPDATE OF amount ON payables
  FOR EACH ROW
  WHEN (OLD.amount IS DISTINCT FROM NEW.amount)
  EXECUTE FUNCTION trg_recalc_from_payables();

-- -------------------------------------------------------------------------
-- 3. MIGRAÇÃO DOS DADOS ATUAIS
-- -------------------------------------------------------------------------
-- Tudo o que hoje consta como pago e NÃO vem do extrato vira uma baixa em
-- espécie, para nenhuma conta mudar de situação com esta migration.
-- (Só para contas que ainda não têm nenhuma baixa → rodar de novo não duplica.)
INSERT INTO payable_payments (company_id, payable_id, kind, amount, paid_at, notes, created_by)
SELECT
  p.company_id,
  p.id,
  'cash',
  ROUND(legacy.paid - COALESCE(bank.total, 0), 2),
  COALESCE(p.paid_at, p.due_date),
  'Baixa manual anterior à migration 053',
  NULL
FROM payables p
CROSS JOIN LATERAL (
  SELECT CASE
    WHEN COALESCE(p.paid_amount, 0) > 0 THEN p.paid_amount
    WHEN p.status = 'paid' THEN p.amount
    ELSE 0
  END AS paid
) legacy
LEFT JOIN LATERAL (
  SELECT SUM(ABS(t.amount)) AS total FROM transactions t WHERE t.payable_id = p.id
) bank ON TRUE
WHERE p.status IS DISTINCT FROM 'cancelled'
  AND legacy.paid - COALESCE(bank.total, 0) >= 0.01
  AND NOT EXISTS (SELECT 1 FROM payable_payments pp WHERE pp.payable_id = p.id);

-- Recalcula todas as contas (corrige, p.ex., dois depósitos que não somavam)
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN SELECT id FROM payables WHERE status IS DISTINCT FROM 'cancelled' LOOP
    PERFORM recalc_payable(r.id);
  END LOOP;
END $$;
