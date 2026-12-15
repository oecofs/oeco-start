-- 068: ajustes do bloqueio de período (achados da revisão final da 067)
--
-- 1. O mês de uma transação vem do month_ref E da data. Se qualquer um dos
--    dois cair num mês bloqueado, a mudança é recusada (antes, uma data de
--    setembro com month_ref de outubro passava com setembro bloqueado).
-- 2. Ao mexer numa transação, os saldos de fechamento salvos apagados são só
--    os da MESMA empresa (antes bastava o id da conta: uma transação apontando
--    para a conta de outra empresa apagava os saldos dela).
-- 3. Mês bloqueado guarda o seu saldo salvo: mexer num mês aberto anterior
--    não apaga mais o saldo de fechamento salvo de um mês bloqueado.

-- -------------------------------------------------------------------------
-- 1. ANTES DE MEXER: month_ref e data
-- -------------------------------------------------------------------------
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
     AND (period_is_locked(OLD.company_id, COALESCE(OLD.month_ref, to_char(OLD.date, 'YYYY-MM')))
          OR period_is_locked(OLD.company_id, to_char(OLD.date, 'YYYY-MM'))) THEN
    RAISE EXCEPTION 'PERIODO_BLOQUEADO'
      USING ERRCODE = 'P0001',
            HINT = 'Este mês está bloqueado pela Oeco. Peça ao master para desbloquear.';
  END IF;

  IF TG_OP IN ('INSERT', 'UPDATE')
     AND (period_is_locked(NEW.company_id, COALESCE(NEW.month_ref, to_char(NEW.date, 'YYYY-MM')))
          OR period_is_locked(NEW.company_id, to_char(NEW.date, 'YYYY-MM'))) THEN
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

-- -------------------------------------------------------------------------
-- 2 e 3. DEPOIS DE MEXER: aviso e saldos velhos
-- -------------------------------------------------------------------------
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
  v_from TEXT;
  i INT;
BEGIN
  PERFORM set_config('oeco.period_flag', 'on', true);

  FOR i IN 1..2 LOOP
    IF i = 1 AND TG_OP IN ('UPDATE', 'DELETE') THEN
      v_company := OLD.company_id;
      v_account := OLD.bank_account_id;
      v_month := COALESCE(OLD.month_ref, to_char(OLD.date, 'YYYY-MM'));
      v_from := LEAST(v_month, to_char(OLD.date, 'YYYY-MM'));
    ELSIF i = 2 AND TG_OP IN ('INSERT', 'UPDATE') THEN
      v_company := NEW.company_id;
      v_account := NEW.bank_account_id;
      v_month := COALESCE(NEW.month_ref, to_char(NEW.date, 'YYYY-MM'));
      v_from := LEAST(v_month, to_char(NEW.date, 'YYYY-MM'));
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

    IF v_company IS NOT NULL AND v_account IS NOT NULL AND v_from IS NOT NULL THEN
      DELETE FROM bank_account_monthly_closures c
       WHERE c.company_id = v_company
         AND c.bank_account_id = v_account
         AND c.month_ref >= v_from
         AND NOT period_is_locked(c.company_id, c.month_ref);
    END IF;
  END LOOP;

  PERFORM set_config('oeco.period_flag', 'off', true);
  RETURN NULL; -- trigger AFTER: o retorno é ignorado
END;
$$;
