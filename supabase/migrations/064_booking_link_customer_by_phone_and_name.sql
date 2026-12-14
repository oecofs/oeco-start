-- =========================================================================
-- Oeco Start — Migration 064: agendamento online liga o cliente só por
-- telefone E nome
-- =========================================================================
-- Rodar inteira no Supabase Dashboard → SQL Editor. É idempotente.
--
-- Problema (revisão final, I1): a confirm_appointment_atomic (047) ligava o
-- agendamento ao cliente que tivesse o MESMO TELEFONE, sem olhar o nome.
-- Um profissional parceiro podia agendar a si mesmo pelo link público com o
-- telefone de alguém e esse cliente passava a ser "dele" (regras da 062),
-- revelando o nome real.
--
-- Agora: só liga ao cliente existente se telefone (só dígitos) E nome
-- (sem espaço nas pontas, maiúscula ou acento) baterem. Senão cadastra um
-- cliente novo (com o mesmo tratamento de nome repetido da 047).
-- Efeito colateral aceito: uma cliente real que digitar o nome diferente do
-- cadastro vira um cadastro duplicado (o dono pode juntar depois).
--
-- Mesma assinatura, mesmo retorno e mesmas permissões da 047 + 048.
-- =========================================================================

CREATE OR REPLACE FUNCTION confirm_appointment_atomic(
  p_company_id UUID,
  p_professional_id UUID,
  p_service_id UUID,
  p_start_time TIMESTAMPTZ,
  p_customer_name TEXT,
  p_customer_phone TEXT,
  p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_service RECORD;
  v_end_time TIMESTAMPTZ;
  v_customer_id UUID;
  v_appointment_id UUID;
  v_clean_phone TEXT;
BEGIN
  -- 1. Serviço e duração
  SELECT id, name, price, duration_minutes, buffer_minutes
    INTO v_service
  FROM beauty_services
  WHERE id = p_service_id
    AND company_id = p_company_id
    AND is_active = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'SERVICO_NAO_ENCONTRADO';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM beauty_professionals
    WHERE id = p_professional_id AND company_id = p_company_id AND is_active = true
  ) THEN
    RAISE EXCEPTION 'PROFISSIONAL_NAO_ENCONTRADO';
  END IF;

  v_end_time := p_start_time + ((v_service.duration_minutes + COALESCE(v_service.buffer_minutes, 0)) * interval '1 minute');

  -- 2. Trava de concorrência e conferência do horário livre
  PERFORM pg_advisory_xact_lock(hashtext(p_professional_id::text));

  IF EXISTS (
    SELECT 1 FROM beauty_appointments
    WHERE professional_id = p_professional_id
      AND status != 'canceled'
      AND (start_time, end_time) OVERLAPS (p_start_time, v_end_time)
  ) THEN
    RAISE EXCEPTION 'HORARIO_INDISPONIVEL';
  END IF;

  IF EXISTS (
    SELECT 1 FROM beauty_schedule_blocks
    WHERE professional_id = p_professional_id
      AND (start_time, end_time) OVERLAPS (p_start_time, v_end_time)
  ) THEN
    RAISE EXCEPTION 'HORARIO_BLOQUEADO';
  END IF;

  -- 3. Cliente: só liga a um cliente existente se o telefone E o nome baterem
  --    (nome sem diferença de espaço nas pontas, maiúscula ou acento — mesma
  --    regra da pro_resolve_customer, 062). Telefone igual com nome diferente:
  --    cadastra outro cliente, para ninguém "pegar" um cliente alheio
  --    agendando online com o telefone dele.
  v_clean_phone := regexp_replace(p_customer_phone, '\D', '', 'g');

  SELECT id INTO v_customer_id
  FROM customers
  WHERE company_id = p_company_id
    AND regexp_replace(COALESCE(phone, ''), '\D', '', 'g') = v_clean_phone
    AND lower(translate(btrim(name),
          'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑáàâãäéèêëíìîïóòôõöúùûüçñ',
          'AAAAAEEEEIIIIOOOOOUUUUCNaaaaaeeeeiiiiooooouuuucn'))
      = lower(translate(btrim(COALESCE(p_customer_name, '')),
          'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑáàâãäéèêëíìîïóòôõöúùûüçñ',
          'AAAAAEEEEIIIIOOOOOUUUUCNaaaaaeeeeiiiiooooouuuucn'))
  LIMIT 1;

  IF v_customer_id IS NULL THEN
    BEGIN
      INSERT INTO customers (company_id, name, phone, notes)
      VALUES (p_company_id, p_customer_name, p_customer_phone, 'Cadastrado automaticamente via Agendamento Online')
      RETURNING id INTO v_customer_id;
    EXCEPTION WHEN unique_violation THEN
      -- Já existe outro cliente com o mesmo nome (telefone diferente): diferencia pelo final do telefone
      INSERT INTO customers (company_id, name, phone, notes)
      VALUES (
        p_company_id,
        p_customer_name || ' (' || right(v_clean_phone, 4) || ')',
        p_customer_phone,
        'Cadastrado automaticamente via Agendamento Online'
      )
      RETURNING id INTO v_customer_id;
    END;
  END IF;

  -- 4. Agendamento (sem conta a receber: o financeiro nasce no fechamento da comanda)
  INSERT INTO beauty_appointments (
    company_id, customer_id, professional_id, service_id,
    start_time, end_time, status, source,
    customer_name, customer_phone, notes, receivable_id
  ) VALUES (
    p_company_id, v_customer_id, p_professional_id, p_service_id,
    p_start_time, v_end_time, 'confirmed', 'online',
    p_customer_name, p_customer_phone, p_notes, NULL
  )
  RETURNING id INTO v_appointment_id;

  RETURN jsonb_build_object(
    'success', true,
    'appointment_id', v_appointment_id,
    'receivable_id', NULL,
    'customer_id', v_customer_id,
    'start_time', p_start_time,
    'end_time', v_end_time,
    'service_name', v_service.name,
    'price', v_service.price
  );
END;
$$;

-- Mesmas permissões que a 047 + 048 deixaram
REVOKE EXECUTE ON FUNCTION confirm_appointment_atomic(UUID, UUID, UUID, TIMESTAMPTZ, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION confirm_appointment_atomic(UUID, UUID, UUID, TIMESTAMPTZ, TEXT, TEXT, TEXT) TO anon, authenticated, service_role;
