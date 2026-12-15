-- Conferência da migration 067 (bloqueio de período).
-- Rodar inteiro no SQL Editor do Supabase (ou pelo execute_sql).
-- Tudo acontece dentro de BEGIN ... ROLLBACK: nada fica gravado.
-- Esperado: toda linha do resultado com ok = true.
--
-- Personagens (todos de mentira, apagados no ROLLBACK):
--   Empresa A (TESTE PL)
--   master_m = master em A
--   admin_c  = admin em A (o cliente)
-- Meses: 2099-01 finalizado (vai ser bloqueado), 2099-02 aberto,
--        2099-03 em andamento (não finalizado).
BEGIN;

CREATE TEMP TABLE _r (n serial, caso text, ok boolean) ON COMMIT DROP;
GRANT ALL ON _r TO authenticated;
GRANT USAGE ON SEQUENCE _r_n_seq TO authenticated;

-- O preparo roda "como" master_m: os triggers set_user_id usam auth.uid().
SELECT set_config('request.jwt.claims',
  '{"sub":"13000000-0000-4000-8000-000000000001","role":"authenticated","email":"teste.pl.master@exemplo.test"}', true);

INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at) VALUES
  ('13000000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'teste.pl.master@exemplo.test', '', now(), now()),
  ('13000000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'teste.pl.admin@exemplo.test',  '', now(), now());

INSERT INTO companies (id, name, is_active) VALUES
  ('a3000000-0000-4000-8000-00000000000a', 'TESTE PL Empresa A', true);

INSERT INTO user_companies (user_id, company_id, role) VALUES
  ('13000000-0000-4000-8000-000000000001', 'a3000000-0000-4000-8000-00000000000a', 'master'),
  ('13000000-0000-4000-8000-000000000002', 'a3000000-0000-4000-8000-00000000000a', 'admin');

INSERT INTO bank_accounts (id, company_id, name, initial_balance_date) VALUES
  ('b3000000-0000-4000-8000-0000000000b1', 'a3000000-0000-4000-8000-00000000000a', 'TESTE PL Conta', '2098-12-01');

INSERT INTO categories (id, company_id, user_id, name, type) VALUES
  ('c3000000-0000-4000-8000-0000000000c1', 'a3000000-0000-4000-8000-00000000000a', '13000000-0000-4000-8000-000000000001', 'TESTE PL Categoria', 'expense');

INSERT INTO transactions (id, user_id, company_id, bank_account_id, category_id, month_ref, date, description, amount) VALUES
  ('d3000000-0000-4000-8000-0000000000d1', '13000000-0000-4000-8000-000000000001', 'a3000000-0000-4000-8000-00000000000a', 'b3000000-0000-4000-8000-0000000000b1', 'c3000000-0000-4000-8000-0000000000c1', '2099-01', '2099-01-10', 'TESTE PL jan', -10),
  ('d3000000-0000-4000-8000-0000000000d2', '13000000-0000-4000-8000-000000000001', 'a3000000-0000-4000-8000-00000000000a', 'b3000000-0000-4000-8000-0000000000b1', NULL, '2099-02', '2099-02-10', 'TESTE PL fev', -20);

INSERT INTO reconciliation_status (company_id, user_id, month_ref, status, finalized_at) VALUES
  ('a3000000-0000-4000-8000-00000000000a', '13000000-0000-4000-8000-000000000001', '2099-01', 'sent_to_cfo', now()),
  ('a3000000-0000-4000-8000-00000000000a', '13000000-0000-4000-8000-000000000001', '2099-03', 'in_progress', NULL);

SET LOCAL ROLE authenticated;

-- -------------------------------------------------------------------------
-- 1. Como admin_c (cliente)
-- -------------------------------------------------------------------------
SELECT set_config('request.jwt.claims',
  '{"sub":"13000000-0000-4000-8000-000000000002","role":"authenticated","email":"teste.pl.admin@exemplo.test"}', true);

DO $$
DECLARE v_ok boolean;
BEGIN
  v_ok := false;
  BEGIN
    PERFORM lock_period('a3000000-0000-4000-8000-00000000000a', '2099-01');
  EXCEPTION WHEN others THEN v_ok := true;
  END;
  INSERT INTO _r (caso, ok) VALUES ('cliente nao bloqueia', v_ok);

  BEGIN
    UPDATE reconciliation_status SET locked_at = now(), locked_by = auth.uid()
     WHERE company_id = 'a3000000-0000-4000-8000-00000000000a' AND month_ref = '2099-01';
  EXCEPTION WHEN others THEN NULL;
  END;
  SELECT locked_at IS NULL INTO v_ok FROM reconciliation_status
   WHERE company_id = 'a3000000-0000-4000-8000-00000000000a' AND month_ref = '2099-01';
  INSERT INTO _r (caso, ok) VALUES ('cliente nao muda locked_at direto', v_ok);
END $$;

-- -------------------------------------------------------------------------
-- 2. Como master_m: bloquear
-- -------------------------------------------------------------------------
SELECT set_config('request.jwt.claims',
  '{"sub":"13000000-0000-4000-8000-000000000001","role":"authenticated","email":"teste.pl.master@exemplo.test"}', true);

DO $$
DECLARE v_ok boolean;
BEGIN
  v_ok := false;
  BEGIN
    PERFORM lock_period('a3000000-0000-4000-8000-00000000000a', '2099-03');
  EXCEPTION WHEN others THEN v_ok := true;
  END;
  INSERT INTO _r (caso, ok) VALUES ('bloquear exige finalizado', v_ok);

  PERFORM lock_period('a3000000-0000-4000-8000-00000000000a', '2099-01');
  SELECT r.locked_at IS NOT NULL
         AND r.locked_by = '13000000-0000-4000-8000-000000000001'
         AND r.locked_by_email = 'teste.pl.master@exemplo.test'
         AND EXISTS (SELECT 1 FROM period_lock_events e
                      WHERE e.company_id = r.company_id AND e.month_ref = '2099-01'
                        AND e.action = 'lock' AND e.user_id = '13000000-0000-4000-8000-000000000001')
    INTO v_ok
    FROM reconciliation_status r
   WHERE r.company_id = 'a3000000-0000-4000-8000-00000000000a' AND r.month_ref = '2099-01';
  INSERT INTO _r (caso, ok) VALUES ('master bloqueia', COALESCE(v_ok, false));

  v_ok := false;
  BEGIN
    UPDATE transactions SET description = 'mudou' WHERE id = 'd3000000-0000-4000-8000-0000000000d1';
  EXCEPTION WHEN others THEN v_ok := SQLERRM LIKE '%PERIODO_BLOQUEADO%';
  END;
  INSERT INTO _r (caso, ok) VALUES ('master nao edita mes bloqueado', v_ok);

  v_ok := false;
  BEGIN
    DELETE FROM transactions WHERE id = 'd3000000-0000-4000-8000-0000000000d1';
  EXCEPTION WHEN others THEN v_ok := SQLERRM LIKE '%PERIODO_BLOQUEADO%';
  END;
  INSERT INTO _r (caso, ok) VALUES ('nao apaga em mes bloqueado', v_ok);

  -- mover de fevereiro (aberto) para janeiro (bloqueado) e de janeiro para fevereiro
  v_ok := false;
  BEGIN
    UPDATE transactions SET month_ref = '2099-01', date = '2099-01-15' WHERE id = 'd3000000-0000-4000-8000-0000000000d2';
  EXCEPTION WHEN others THEN v_ok := SQLERRM LIKE '%PERIODO_BLOQUEADO%';
  END;
  IF v_ok THEN
    v_ok := false;
    BEGIN
      UPDATE transactions SET month_ref = '2099-02', date = '2099-02-15' WHERE id = 'd3000000-0000-4000-8000-0000000000d1';
    EXCEPTION WHEN others THEN v_ok := SQLERRM LIKE '%PERIODO_BLOQUEADO%';
    END;
  END IF;
  INSERT INTO _r (caso, ok) VALUES ('mover para/de mes bloqueado', v_ok);

  -- o mês aberto continua editável
  v_ok := true;
  BEGIN
    UPDATE transactions SET description = 'TESTE PL fev editada' WHERE id = 'd3000000-0000-4000-8000-0000000000d2';
  EXCEPTION WHEN others THEN v_ok := false;
  END;
  INSERT INTO _r (caso, ok) VALUES ('mes aberto continua editavel', v_ok);
END $$;

-- -------------------------------------------------------------------------
-- 3. Como admin_c, com o mês bloqueado
-- -------------------------------------------------------------------------
SELECT set_config('request.jwt.claims',
  '{"sub":"13000000-0000-4000-8000-000000000002","role":"authenticated","email":"teste.pl.admin@exemplo.test"}', true);

DO $$
DECLARE v_ok boolean;
BEGIN
  v_ok := false;
  BEGIN
    INSERT INTO transactions (user_id, company_id, bank_account_id, month_ref, date, description, amount)
    VALUES ('13000000-0000-4000-8000-000000000002', 'a3000000-0000-4000-8000-00000000000a', 'b3000000-0000-4000-8000-0000000000b1', '2099-01', '2099-01-20', 'TESTE PL nova', -5);
  EXCEPTION WHEN others THEN v_ok := SQLERRM LIKE '%PERIODO_BLOQUEADO%';
  END;
  INSERT INTO _r (caso, ok) VALUES ('cliente nao insere em mes bloqueado', v_ok);

  v_ok := false;
  BEGIN
    DELETE FROM categories WHERE id = 'c3000000-0000-4000-8000-0000000000c1';
  EXCEPTION WHEN others THEN v_ok := SQLERRM LIKE '%PERIODO_BLOQUEADO%';
  END;
  INSERT INTO _r (caso, ok) VALUES ('apagar categoria usada em mes bloqueado falha', v_ok);

  v_ok := false;
  BEGIN
    PERFORM unlock_period('a3000000-0000-4000-8000-00000000000a', '2099-01');
  EXCEPTION WHEN others THEN v_ok := true;
  END;
  INSERT INTO _r (caso, ok) VALUES ('cliente nao desbloqueia', v_ok);

  BEGIN
    UPDATE reconciliation_status SET status = 'in_progress'
     WHERE company_id = 'a3000000-0000-4000-8000-00000000000a' AND month_ref = '2099-01';
  EXCEPTION WHEN others THEN NULL;
  END;
  BEGIN
    DELETE FROM reconciliation_status
     WHERE company_id = 'a3000000-0000-4000-8000-00000000000a' AND month_ref = '2099-01';
  EXCEPTION WHEN others THEN NULL;
  END;
  SELECT status = 'sent_to_cfo' AND locked_at IS NOT NULL INTO v_ok FROM reconciliation_status
   WHERE company_id = 'a3000000-0000-4000-8000-00000000000a' AND month_ref = '2099-01';
  INSERT INTO _r (caso, ok) VALUES ('cliente nao reabre nem apaga mes bloqueado', COALESCE(v_ok, false));

  -- A categoria da transação de janeiro ganha uma subcategoria: a 058 tentaria
  -- recalcular "Conciliada" da transação bloqueada. Não pode dar erro, e a
  -- transação bloqueada não muda.
  v_ok := true;
  BEGIN
    INSERT INTO categories (id, company_id, user_id, name, type, parent_id)
    VALUES ('c3000000-0000-4000-8000-0000000000c2', 'a3000000-0000-4000-8000-00000000000a',
            '13000000-0000-4000-8000-000000000002', 'TESTE PL Subcategoria', 'expense',
            'c3000000-0000-4000-8000-0000000000c1');
  EXCEPTION WHEN others THEN v_ok := false;
  END;
  SELECT v_ok AND is_reconciled = true INTO v_ok FROM transactions WHERE id = 'd3000000-0000-4000-8000-0000000000d1';
  INSERT INTO _r (caso, ok) VALUES ('categoria-pai com mes bloqueado', COALESCE(v_ok, false));
END $$;

-- -------------------------------------------------------------------------
-- 4. Como master_m: desbloquear
-- -------------------------------------------------------------------------
SELECT set_config('request.jwt.claims',
  '{"sub":"13000000-0000-4000-8000-000000000001","role":"authenticated","email":"teste.pl.master@exemplo.test"}', true);

DO $$
DECLARE v_ok boolean;
BEGIN
  PERFORM unlock_period('a3000000-0000-4000-8000-00000000000a', '2099-01');

  -- saldos de fechamento salvos de janeiro e fevereiro (vão ficar velhos)
  INSERT INTO bank_account_monthly_closures (company_id, bank_account_id, month_ref, closing_balance)
  VALUES ('a3000000-0000-4000-8000-00000000000a', 'b3000000-0000-4000-8000-0000000000b1', '2099-01', -10),
         ('a3000000-0000-4000-8000-00000000000a', 'b3000000-0000-4000-8000-0000000000b1', '2099-02', -30);

  v_ok := true;
  BEGIN
    UPDATE transactions SET description = 'TESTE PL jan editada' WHERE id = 'd3000000-0000-4000-8000-0000000000d1';
  EXCEPTION WHEN others THEN v_ok := false;
  END;
  SELECT v_ok
         AND r.locked_at IS NULL AND r.locked_by IS NULL
         AND r.status = 'sent_to_cfo'
         AND EXISTS (SELECT 1 FROM period_lock_events e
                      WHERE e.company_id = r.company_id AND e.month_ref = '2099-01' AND e.action = 'unlock')
    INTO v_ok
    FROM reconciliation_status r
   WHERE r.company_id = 'a3000000-0000-4000-8000-00000000000a' AND r.month_ref = '2099-01';
  INSERT INTO _r (caso, ok) VALUES ('desbloquear libera', COALESCE(v_ok, false));

  SELECT changed_after_finalize_at IS NOT NULL INTO v_ok FROM reconciliation_status
   WHERE company_id = 'a3000000-0000-4000-8000-00000000000a' AND month_ref = '2099-01';
  INSERT INTO _r (caso, ok) VALUES ('edicao em mes finalizado marca aviso', COALESCE(v_ok, false));

  v_ok := NOT EXISTS (SELECT 1 FROM bank_account_monthly_closures
                       WHERE bank_account_id = 'b3000000-0000-4000-8000-0000000000b1');
  INSERT INTO _r (caso, ok) VALUES ('edicao apaga saldos do mes e seguintes', v_ok);

  -- o cliente (ou qualquer um) não limpa o aviso na mão, sem finalizar
  UPDATE reconciliation_status SET changed_after_finalize_at = NULL
   WHERE company_id = 'a3000000-0000-4000-8000-00000000000a' AND month_ref = '2099-01';
  SELECT changed_after_finalize_at IS NOT NULL INTO v_ok FROM reconciliation_status
   WHERE company_id = 'a3000000-0000-4000-8000-00000000000a' AND month_ref = '2099-01';
  INSERT INTO _r (caso, ok) VALUES ('aviso nao e apagado na mao', COALESCE(v_ok, false));

  -- mês alterado depois de finalizado não pode ser bloqueado: finalizar de novo antes
  v_ok := false;
  BEGIN
    PERFORM lock_period('a3000000-0000-4000-8000-00000000000a', '2099-01');
  EXCEPTION WHEN others THEN v_ok := SQLERRM LIKE '%Finalize de novo%';
  END;
  INSERT INTO _r (caso, ok) VALUES ('nao bloqueia mes alterado depois de finalizado', v_ok);

  UPDATE reconciliation_status SET status = 'sent_to_cfo', finalized_at = clock_timestamp()
   WHERE company_id = 'a3000000-0000-4000-8000-00000000000a' AND month_ref = '2099-01';
  SELECT changed_after_finalize_at IS NULL AND finalized_by_email = 'teste.pl.master@exemplo.test'
    INTO v_ok FROM reconciliation_status
   WHERE company_id = 'a3000000-0000-4000-8000-00000000000a' AND month_ref = '2099-01';
  INSERT INTO _r (caso, ok) VALUES ('refinalizar limpa aviso', COALESCE(v_ok, false));

  -- bloqueia de novo para o teste da exclusão da empresa
  PERFORM lock_period('a3000000-0000-4000-8000-00000000000a', '2099-01');
END $$;

-- -------------------------------------------------------------------------
-- 4b. Achados da revisão final (068)
-- -------------------------------------------------------------------------
-- Preparo como dono do banco: empresa B com conta e saldos salvos, e
-- saldos salvos da conta de A em 2099-01 (bloqueado) e 2099-02 (aberto).
RESET ROLE;

INSERT INTO companies (id, name, is_active) VALUES
  ('a3000000-0000-4000-8000-00000000000b', 'TESTE PL Empresa B', true);
INSERT INTO bank_accounts (id, company_id, name, initial_balance_date) VALUES
  ('b3000000-0000-4000-8000-0000000000b2', 'a3000000-0000-4000-8000-00000000000b', 'TESTE PL Conta B', '1999-12-01');
INSERT INTO bank_account_monthly_closures (company_id, bank_account_id, month_ref) VALUES
  ('a3000000-0000-4000-8000-00000000000b', 'b3000000-0000-4000-8000-0000000000b2', '2026-01'),
  ('a3000000-0000-4000-8000-00000000000a', 'b3000000-0000-4000-8000-0000000000b1', '2099-01'),
  ('a3000000-0000-4000-8000-00000000000a', 'b3000000-0000-4000-8000-0000000000b1', '2099-02');

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims',
  '{"sub":"13000000-0000-4000-8000-000000000002","role":"authenticated","email":"teste.pl.admin@exemplo.test"}', true);

DO $$
DECLARE v_ok boolean;
BEGIN
  -- data num mês bloqueado (2099-01) com month_ref de um mês aberto
  v_ok := false;
  BEGIN
    INSERT INTO transactions (user_id, company_id, bank_account_id, month_ref, date, description, amount)
    VALUES (auth.uid(), 'a3000000-0000-4000-8000-00000000000a', 'b3000000-0000-4000-8000-0000000000b1',
            '2099-02', '2099-01-15', 'TESTE PL data trocada', -1);
  EXCEPTION WHEN others THEN v_ok := SQLERRM LIKE '%PERIODO_BLOQUEADO%';
  END;
  INSERT INTO _r (caso, ok) VALUES ('data em mes bloqueado com month_ref aberto', v_ok);

  v_ok := false;
  BEGIN
    UPDATE transactions SET date = '2099-01-20'
     WHERE id = 'd3000000-0000-4000-8000-0000000000d2';
  EXCEPTION WHEN others THEN v_ok := SQLERRM LIKE '%PERIODO_BLOQUEADO%';
  END;
  INSERT INTO _r (caso, ok) VALUES ('mudar a data para mes bloqueado', v_ok);

  -- transação de A apontando para a conta de B não apaga os saldos de B
  BEGIN
    INSERT INTO transactions (user_id, company_id, bank_account_id, month_ref, date, description, amount)
    VALUES (auth.uid(), 'a3000000-0000-4000-8000-00000000000a', 'b3000000-0000-4000-8000-0000000000b2',
            '2000-01', '2000-01-15', 'TESTE PL conta alheia', -1);
  EXCEPTION WHEN others THEN NULL;
  END;

  -- editar mês aberto anterior não apaga o saldo salvo do mês bloqueado
  INSERT INTO transactions (user_id, company_id, bank_account_id, month_ref, date, description, amount)
  VALUES (auth.uid(), 'a3000000-0000-4000-8000-00000000000a', 'b3000000-0000-4000-8000-0000000000b1',
          '2098-12', '2098-12-15', 'TESTE PL dezembro', -1);
END $$;

-- conferido como dono do banco (o cliente não enxerga a empresa B)
RESET ROLE;
INSERT INTO _r (caso, ok)
SELECT 'nao apaga saldos de outra empresa',
       EXISTS (SELECT 1 FROM bank_account_monthly_closures
                WHERE bank_account_id = 'b3000000-0000-4000-8000-0000000000b2' AND month_ref = '2026-01');
INSERT INTO _r (caso, ok)
SELECT 'mes bloqueado guarda seu saldo salvo',
       EXISTS (SELECT 1 FROM bank_account_monthly_closures
                WHERE bank_account_id = 'b3000000-0000-4000-8000-0000000000b1' AND month_ref = '2099-01')
   AND NOT EXISTS (SELECT 1 FROM bank_account_monthly_closures
                WHERE bank_account_id = 'b3000000-0000-4000-8000-0000000000b1' AND month_ref = '2099-02');

-- -------------------------------------------------------------------------
-- 4c. Bloquear em ordem e nada sobre outras empresas (069)
-- -------------------------------------------------------------------------
-- Agora: 2099-01 bloqueado. Finaliza 2098-11, 2099-02 e 2099-03.
UPDATE reconciliation_status SET status = 'sent_to_cfo', finalized_at = now()
 WHERE company_id = 'a3000000-0000-4000-8000-00000000000a' AND month_ref = '2099-03';
INSERT INTO reconciliation_status (company_id, user_id, month_ref, status, finalized_at) VALUES
  ('a3000000-0000-4000-8000-00000000000a', '13000000-0000-4000-8000-000000000001', '2098-11', 'sent_to_cfo', now()),
  ('a3000000-0000-4000-8000-00000000000a', '13000000-0000-4000-8000-000000000001', '2099-02', 'sent_to_cfo', now());

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims',
  '{"sub":"13000000-0000-4000-8000-000000000001","role":"authenticated","email":"teste.pl.master@exemplo.test"}', true);

DO $$
DECLARE v_ok boolean;
BEGIN
  -- 2099-03 com 2099-02 aberto no meio: recusa e diz qual mês falta
  v_ok := false;
  BEGIN
    PERFORM lock_period('a3000000-0000-4000-8000-00000000000a', '2099-03');
  EXCEPTION WHEN others THEN v_ok := SQLERRM LIKE '%02/2099%';
  END;
  INSERT INTO _r (caso, ok) VALUES ('nao pula mes ao bloquear (depois)', v_ok);

  -- 2098-11 com 2098-12 aberto antes de 2099-01 bloqueado: recusa
  v_ok := false;
  BEGIN
    PERFORM lock_period('a3000000-0000-4000-8000-00000000000a', '2098-11');
  EXCEPTION WHEN others THEN v_ok := SQLERRM LIKE '%12/2098%';
  END;
  INSERT INTO _r (caso, ok) VALUES ('nao pula mes ao bloquear (antes)', v_ok);

  -- em ordem funciona
  v_ok := true;
  BEGIN
    PERFORM lock_period('a3000000-0000-4000-8000-00000000000a', '2099-02');
    PERFORM lock_period('a3000000-0000-4000-8000-00000000000a', '2099-03');
  EXCEPTION WHEN others THEN v_ok := false;
  END;
  INSERT INTO _r (caso, ok) VALUES ('bloquear em ordem funciona', v_ok);

  -- desbloquear o meio deixaria um buraco: recusa e aponta o último bloqueado
  v_ok := false;
  BEGIN
    PERFORM unlock_period('a3000000-0000-4000-8000-00000000000a', '2099-02');
  EXCEPTION WHEN others THEN v_ok := SQLERRM LIKE '%03/2099%';
  END;
  INSERT INTO _r (caso, ok) VALUES ('nao desbloqueia o meio', v_ok);

  v_ok := true;
  BEGIN
    PERFORM unlock_period('a3000000-0000-4000-8000-00000000000a', '2099-03');
  EXCEPTION WHEN others THEN v_ok := false;
  END;
  INSERT INTO _r (caso, ok) VALUES ('desbloquear a ponta funciona', v_ok);
END $$;

-- o cliente de A não descobre nada sobre a empresa B
SELECT set_config('request.jwt.claims',
  '{"sub":"13000000-0000-4000-8000-000000000002","role":"authenticated","email":"teste.pl.admin@exemplo.test"}', true);

DO $$
DECLARE v_ok boolean;
BEGIN
  v_ok := false;
  BEGIN
    PERFORM period_is_locked('a3000000-0000-4000-8000-00000000000b', '2026-01');
  EXCEPTION WHEN others THEN v_ok := true;
  END;
  INSERT INTO _r (caso, ok) VALUES ('nao responde sobre outra empresa', v_ok);

  v_ok := false;
  BEGIN
    v_ok := period_is_locked('a3000000-0000-4000-8000-00000000000a', '2099-01');
  EXCEPTION WHEN others THEN v_ok := false;
  END;
  INSERT INTO _r (caso, ok) VALUES ('responde sobre a propria empresa', v_ok);
END $$;

RESET ROLE;

-- -------------------------------------------------------------------------
-- 5. Exclusão da empresa inteira (ação do master, aqui como dono do banco)
-- -------------------------------------------------------------------------
RESET ROLE;

DO $$
DECLARE v_ok boolean := true;
BEGIN
  BEGIN
    DELETE FROM companies WHERE id = 'a3000000-0000-4000-8000-00000000000a';
  EXCEPTION WHEN others THEN v_ok := false;
  END;
  v_ok := v_ok AND NOT EXISTS (SELECT 1 FROM transactions WHERE company_id = 'a3000000-0000-4000-8000-00000000000a');
  INSERT INTO _r (caso, ok) VALUES ('excluir empresa com mes bloqueado funciona', v_ok);
END $$;

SELECT caso, ok FROM _r ORDER BY n;

ROLLBACK;
