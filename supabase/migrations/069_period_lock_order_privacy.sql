-- 069: bloquear em ordem e nada sobre outras empresas (decisões do dono)
--
-- 1. Os meses bloqueados de uma empresa ficam sempre em sequência, sem mês
--    aberto no meio. Ex.: novembro bloqueado e dezembro aberto → janeiro não
--    pode ser bloqueado ("Bloqueie 12/2026 antes de bloquear 01/2027.").
--    Desbloquear também: não dá para desbloquear um mês do meio da sequência.
--    O primeiro bloqueio de uma empresa pode ser em qualquer mês.
--    Mês alterado depois de finalizado não pode ser bloqueado: é preciso
--    finalizar de novo antes (os saldos de fechamento dele foram apagados).
-- 2. "O mês está bloqueado?" só responde para quem tem acesso à empresa.
--    Para os outros, dá erro (não diz nem sim nem não).

-- -------------------------------------------------------------------------
-- 1. O MÊS ESTÁ BLOQUEADO? (agora conferindo o acesso)
-- -------------------------------------------------------------------------
-- auth.uid() vazio = o próprio banco ou o servidor (sem usuário): responde.
-- Com usuário sem acesso à empresa: erro. Os triggers só perguntam sobre a
-- empresa da linha que o usuário já pôde mexer, então nada muda para eles.
CREATE OR REPLACE FUNCTION period_is_locked(p_company_id UUID, p_month_ref TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_company_id IS NULL OR p_month_ref IS NULL THEN
    RETURN FALSE;
  END IF;

  IF auth.uid() IS NOT NULL AND NOT has_company_access(auth.uid(), p_company_id) THEN
    RAISE EXCEPTION 'Sem acesso a esta empresa.' USING ERRCODE = '42501';
  END IF;

  RETURN EXISTS (
    SELECT 1 FROM reconciliation_status r
     WHERE r.company_id = p_company_id
       AND r.month_ref = p_month_ref
       AND r.locked_at IS NOT NULL
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION period_is_locked(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION period_is_locked(UUID, TEXT) TO authenticated;

-- -------------------------------------------------------------------------
-- 2. BLOQUEAR EM ORDEM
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
  v_prev TEXT := to_char(to_date(p_month_ref || '-01', 'YYYY-MM-DD') - INTERVAL '1 month', 'YYYY-MM');
  v_next TEXT := to_char(to_date(p_month_ref || '-01', 'YYYY-MM-DD') + INTERVAL '1 month', 'YYYY-MM');
BEGIN
  IF NOT is_master(auth.uid()) THEN
    RAISE EXCEPTION 'Só o master pode bloquear o período.' USING ERRCODE = '42501';
  END IF;

  IF EXISTS (SELECT 1 FROM reconciliation_status
              WHERE company_id = p_company_id AND month_ref = p_month_ref
                AND changed_after_finalize_at IS NOT NULL) THEN
    RAISE EXCEPTION 'Este mês foi alterado depois de finalizado. Finalize de novo antes de bloquear.'
      USING ERRCODE = 'P0001';
  END IF;

  -- Há mês bloqueado antes e o mês anterior está aberto: falta ele.
  IF EXISTS (SELECT 1 FROM reconciliation_status
              WHERE company_id = p_company_id AND month_ref < p_month_ref AND locked_at IS NOT NULL)
     AND NOT period_is_locked(p_company_id, v_prev) THEN
    RAISE EXCEPTION 'Bloqueie %/% antes de bloquear %/%.',
      substr(v_prev, 6, 2), substr(v_prev, 1, 4), substr(p_month_ref, 6, 2), substr(p_month_ref, 1, 4)
      USING ERRCODE = 'P0001';
  END IF;

  -- Há mês bloqueado depois e o mês seguinte está aberto: falta ele.
  IF EXISTS (SELECT 1 FROM reconciliation_status
              WHERE company_id = p_company_id AND month_ref > p_month_ref AND locked_at IS NOT NULL)
     AND NOT period_is_locked(p_company_id, v_next) THEN
    RAISE EXCEPTION 'Bloqueie %/% antes de bloquear %/%.',
      substr(v_next, 6, 2), substr(v_next, 1, 4), substr(p_month_ref, 6, 2), substr(p_month_ref, 1, 4)
      USING ERRCODE = 'P0001';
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

-- -------------------------------------------------------------------------
-- 3. DESBLOQUEAR SEM DEIXAR BURACO
-- -------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION unlock_period(p_company_id UUID, p_month_ref TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_email TEXT := auth.jwt() ->> 'email';
  v_n INT;
  v_last TEXT;
BEGIN
  IF NOT is_master(auth.uid()) THEN
    RAISE EXCEPTION 'Só o master pode desbloquear o período.' USING ERRCODE = '42501';
  END IF;

  -- Mês do meio da sequência (bloqueado antes E depois): desbloquear antes
  -- o último bloqueado.
  IF EXISTS (SELECT 1 FROM reconciliation_status
              WHERE company_id = p_company_id AND month_ref < p_month_ref AND locked_at IS NOT NULL)
     AND EXISTS (SELECT 1 FROM reconciliation_status
              WHERE company_id = p_company_id AND month_ref > p_month_ref AND locked_at IS NOT NULL) THEN
    SELECT max(month_ref) INTO v_last FROM reconciliation_status
     WHERE company_id = p_company_id AND locked_at IS NOT NULL;
    RAISE EXCEPTION 'Desbloqueie antes %/% (o último mês bloqueado), para não ficar mês aberto entre meses bloqueados.',
      substr(v_last, 6, 2), substr(v_last, 1, 4)
      USING ERRCODE = 'P0001';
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
