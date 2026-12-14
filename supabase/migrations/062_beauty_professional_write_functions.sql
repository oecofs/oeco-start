-- =========================================================================
-- Oeco Start — Migration 062: funções de ESCRITA do "Profissional parceiro"
-- =========================================================================
-- Continuação da 060 (leituras). O profissional não grava nada pelas
-- políticas normais (has_company_access devolve "não" para ele). Estas
-- funções são a única porta para ele mexer na própria agenda, nos próprios
-- bloqueios e nos itens dele nas comandas.
--
-- Regras de todas as funções:
--   • descobrem quem é o profissional pelo login (pro_current_professional_id);
--     nunca recebem o id do profissional como parâmetro;
--   • só mexem no que é dele;
--   • nunca devolvem dados de cliente (só ids do que foi criado);
--   • "hoje" = data em America/Sao_Paulo.
--
-- Pré-requisito: 057 e 060 já aplicadas.
-- Idempotente (CREATE OR REPLACE).
-- =========================================================================

-- -------------------------------------------------------------------------
-- 1. Cliente do agendamento/comanda (interna, sem acesso pela API)
--    • p_customer_id informado: precisa ser da empresa e "dele" (mesma regra
--      da busca, item 9: agendamento ou item dele em comanda FECHADA, ou telefone
--      de um agendamento dele SEM cadastro). Senão CLIENTE_NAO_ENCONTRADO.
--    • senão: nome e telefone obrigatórios; procura cliente da empresa com
--      o mesmo telefone (só dígitos) E o mesmo nome (sem acento/maiúscula)
--      e liga; se não achar, cadastra.
-- -------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION pro_resolve_customer(
  p_company_id UUID,
  p_professional_id UUID,
  p_customer_id UUID,
  p_customer_name TEXT,
  p_customer_phone TEXT,
  OUT r_id UUID,
  OUT r_name TEXT,
  OUT r_phone TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_digits TEXT;
BEGIN
  IF p_customer_id IS NOT NULL THEN
    SELECT c.id, c.name, coalesce(c.phone, '')
      INTO r_id, r_name, r_phone
    FROM customers c
    WHERE c.id = p_customer_id
      AND c.company_id = p_company_id
      AND (
        EXISTS (
          SELECT 1 FROM beauty_appointments a
          WHERE a.company_id = p_company_id
            AND a.professional_id = p_professional_id
            AND a.customer_id = c.id
        )
        OR EXISTS (
          SELECT 1 FROM beauty_order_items oi
          JOIN beauty_orders o ON o.id = oi.order_id
          WHERE oi.company_id = p_company_id
            AND oi.professional_id = p_professional_id
            AND o.customer_id = c.id
            AND o.status = 'closed'
        )
        OR (regexp_replace(coalesce(c.phone, ''), '\D', '', 'g') <> '' AND EXISTS (
          SELECT 1 FROM beauty_appointments a
          WHERE a.company_id = p_company_id
            AND a.professional_id = p_professional_id
            AND a.customer_id IS NULL
            AND regexp_replace(a.customer_phone, '\D', '', 'g') = regexp_replace(c.phone, '\D', '', 'g')
        ))
      );

    IF r_id IS NULL THEN
      RAISE EXCEPTION 'CLIENTE_NAO_ENCONTRADO';
    END IF;
    RETURN;
  END IF;

  r_name := btrim(coalesce(p_customer_name, ''));
  r_phone := btrim(coalesce(p_customer_phone, ''));
  v_digits := regexp_replace(r_phone, '\D', '', 'g');

  IF r_name = '' THEN
    RAISE EXCEPTION 'CLIENTE_OBRIGATORIO';
  END IF;
  IF v_digits = '' THEN
    RAISE EXCEPTION 'TELEFONE_OBRIGATORIO';
  END IF;

  -- Só liga a um cliente existente se o telefone E o nome baterem
  -- (nome sem diferença de espaço nas pontas, maiúscula ou acento).
  -- Telefone igual com nome diferente: cadastra outro cliente, para o
  -- profissional não descobrir quem é o dono do telefone.
  SELECT c.id INTO r_id
  FROM customers c
  WHERE c.company_id = p_company_id
    AND regexp_replace(coalesce(c.phone, ''), '\D', '', 'g') = v_digits
    AND lower(translate(btrim(c.name),
          'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑáàâãäéèêëíìîïóòôõöúùûüçñ',
          'AAAAAEEEEIIIIOOOOOUUUUCNaaaaaeeeeiiiiooooouuuucn'))
      = lower(translate(r_name,
          'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑáàâãäéèêëíìîïóòôõöúùûüçñ',
          'AAAAAEEEEIIIIOOOOOUUUUCNaaaaaeeeeiiiiooooouuuucn'))
  LIMIT 1;

  IF r_id IS NULL THEN
    BEGIN
      INSERT INTO customers (company_id, name, phone, notes)
      VALUES (p_company_id, r_name, r_phone, 'Cadastrado pelo profissional parceiro')
      RETURNING id INTO r_id;
    EXCEPTION WHEN unique_violation THEN
      -- Já existe outro cliente com o mesmo nome (telefone diferente): diferencia pelo final do telefone
      INSERT INTO customers (company_id, name, phone, notes)
      VALUES (p_company_id, r_name || ' (' || right(v_digits, 4) || ')', r_phone,
              'Cadastrado pelo profissional parceiro')
      RETURNING id INTO r_id;
    END;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION pro_resolve_customer(UUID, UUID, UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;

-- -------------------------------------------------------------------------
-- 2. Recalcula os totais da comanda (interna, sem acesso pela API)
--    total_services = soma dos serviços; total_amount = serviços + produtos
--    − desconto (nunca negativo).
-- -------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION pro_recalc_order(p_order_id UUID)
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE beauty_orders o
  SET total_services = s.total,
      total_amount = greatest(0, s.total + o.total_products - o.total_discount),
      updated_at = now()
  FROM (
    SELECT coalesce(sum(oi.subtotal), 0) AS total
    FROM beauty_order_items oi
    WHERE oi.order_id = p_order_id AND oi.item_type = 'service'
  ) s
  WHERE o.id = p_order_id;
$$;

REVOKE ALL ON FUNCTION pro_recalc_order(UUID) FROM PUBLIC, anon, authenticated;

-- -------------------------------------------------------------------------
-- 3. Criar/editar agendamento dele
--    p_appointment_id NULL = novo (confirmado, origem "recepção").
--    Fim = início + duração + intervalo do serviço. Mesma trava e mesmas
--    checagens de horário da confirm_appointment_atomic (047), ignorando o
--    próprio agendamento quando é edição.
-- -------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION pro_save_appointment(
  p_company_id UUID,
  p_appointment_id UUID,
  p_service_id UUID,
  p_start_time TIMESTAMPTZ,
  p_customer_id UUID,
  p_customer_name TEXT,
  p_customer_phone TEXT,
  p_notes TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_prof UUID := pro_current_professional_id(p_company_id);
  v_service RECORD;
  v_end_time TIMESTAMPTZ;
  v_customer RECORD;
  v_current RECORD;
  v_id UUID;
BEGIN
  IF p_start_time IS NULL THEN
    RAISE EXCEPTION 'HORARIO_OBRIGATORIO';
  END IF;

  SELECT s.duration_minutes, s.buffer_minutes
    INTO v_service
  FROM beauty_services s
  WHERE s.id = p_service_id
    AND s.company_id = p_company_id
    AND s.is_active;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'SERVICO_NAO_ENCONTRADO';
  END IF;

  v_end_time := p_start_time + ((v_service.duration_minutes + coalesce(v_service.buffer_minutes, 0)) * interval '1 minute');

  -- Trava de concorrência e conferência do horário livre (igual à 047)
  PERFORM pg_advisory_xact_lock(hashtext(v_prof::text));

  IF p_appointment_id IS NOT NULL THEN
    SELECT a.service_id, a.order_id, a.customer_id, a.customer_name, a.customer_phone
      INTO v_current
    FROM beauty_appointments a
    WHERE a.id = p_appointment_id
      AND a.company_id = p_company_id
      AND a.professional_id = v_prof
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'AGENDAMENTO_NAO_ENCONTRADO';
    END IF;
    -- Com comanda, o serviço não muda (senão agenda e comanda ficam diferentes)
    IF v_current.order_id IS NOT NULL AND v_current.service_id IS DISTINCT FROM p_service_id THEN
      RAISE EXCEPTION 'AGENDAMENTO_JA_TEM_COMANDA';
    END IF;
  END IF;

  IF EXISTS (
    SELECT 1 FROM beauty_appointments a
    WHERE a.professional_id = v_prof
      AND a.status != 'canceled'
      AND a.id IS DISTINCT FROM p_appointment_id
      AND (a.start_time, a.end_time) OVERLAPS (p_start_time, v_end_time)
  ) THEN
    RAISE EXCEPTION 'HORARIO_INDISPONIVEL';
  END IF;

  IF EXISTS (
    SELECT 1 FROM beauty_schedule_blocks b
    WHERE b.professional_id = v_prof
      AND (b.start_time, b.end_time) OVERLAPS (p_start_time, v_end_time)
  ) THEN
    RAISE EXCEPTION 'HORARIO_BLOQUEADO';
  END IF;

  SELECT * INTO v_customer
  FROM pro_resolve_customer(p_company_id, v_prof, p_customer_id, p_customer_name, p_customer_phone);

  -- Com comanda, o cliente também não muda (cadastro, nome ou telefone).
  -- IFs aninhados: num agendamento novo v_current não foi preenchido, e o
  -- PL/pgSQL não garante pular o segundo lado de um AND.
  IF p_appointment_id IS NOT NULL THEN
    IF v_current.order_id IS NOT NULL THEN
      IF v_customer.r_id IS DISTINCT FROM v_current.customer_id
         OR (p_customer_id IS NULL AND (
               v_customer.r_name <> v_current.customer_name
               OR regexp_replace(v_customer.r_phone, '\D', '', 'g') <> regexp_replace(v_current.customer_phone, '\D', '', 'g')))
      THEN
        RAISE EXCEPTION 'AGENDAMENTO_JA_TEM_COMANDA';
      END IF;
      -- mesmo cliente: mantém o nome e o telefone gravados no agendamento
      v_customer.r_name := v_current.customer_name;
      v_customer.r_phone := v_current.customer_phone;
    END IF;
  END IF;

  IF p_appointment_id IS NULL THEN
    INSERT INTO beauty_appointments (
      company_id, customer_id, professional_id, service_id,
      start_time, end_time, status, source,
      customer_name, customer_phone, notes
    ) VALUES (
      p_company_id, v_customer.r_id, v_prof, p_service_id,
      p_start_time, v_end_time, 'confirmed', 'reception',
      v_customer.r_name, v_customer.r_phone, p_notes
    )
    RETURNING id INTO v_id;
  ELSE
    UPDATE beauty_appointments
    SET service_id = p_service_id,
        start_time = p_start_time,
        end_time = v_end_time,
        customer_id = v_customer.r_id,
        customer_name = v_customer.r_name,
        customer_phone = v_customer.r_phone,
        notes = p_notes,
        updated_at = now()
    WHERE id = p_appointment_id
      AND company_id = p_company_id
      AND professional_id = v_prof;
    v_id := p_appointment_id;
  END IF;

  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION pro_save_appointment(UUID, UUID, UUID, TIMESTAMPTZ, UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION pro_save_appointment(UUID, UUID, UUID, TIMESTAMPTZ, UUID, TEXT, TEXT, TEXT) TO authenticated;

-- -------------------------------------------------------------------------
-- 4. Mudar o status de um agendamento dele
--    Reativar um cancelado volta a ocupar o horário: mesma trava e mesmas
--    checagens do agendamento (ignorando ele mesmo).
-- -------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION pro_set_appointment_status(p_company_id UUID, p_appointment_id UUID, p_status TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_prof UUID := pro_current_professional_id(p_company_id);
  v_appt RECORD;
BEGIN
  IF p_status IS NULL OR p_status NOT IN ('confirmed', 'in_progress', 'completed', 'canceled', 'no_show') THEN
    RAISE EXCEPTION 'STATUS_INVALIDO';
  END IF;

  -- Trava antes de ler a linha (mesma ordem da pro_save_appointment)
  IF p_status <> 'canceled' THEN
    PERFORM pg_advisory_xact_lock(hashtext(v_prof::text));
  END IF;

  SELECT a.status, a.start_time, a.end_time INTO v_appt
  FROM beauty_appointments a
  WHERE a.id = p_appointment_id
    AND a.company_id = p_company_id
    AND a.professional_id = v_prof
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'AGENDAMENTO_NAO_ENCONTRADO';
  END IF;

  IF v_appt.status = 'canceled' AND p_status <> 'canceled' THEN
    IF EXISTS (
      SELECT 1 FROM beauty_appointments a
      WHERE a.professional_id = v_prof
        AND a.status != 'canceled'
        AND a.id <> p_appointment_id
        AND (a.start_time, a.end_time) OVERLAPS (v_appt.start_time, v_appt.end_time)
    ) THEN
      RAISE EXCEPTION 'HORARIO_INDISPONIVEL';
    END IF;

    IF EXISTS (
      SELECT 1 FROM beauty_schedule_blocks b
      WHERE b.professional_id = v_prof
        AND (b.start_time, b.end_time) OVERLAPS (v_appt.start_time, v_appt.end_time)
    ) THEN
      RAISE EXCEPTION 'HORARIO_BLOQUEADO';
    END IF;
  END IF;

  UPDATE beauty_appointments
  SET status = p_status,
      updated_at = now()
  WHERE id = p_appointment_id;
END;
$$;

REVOKE ALL ON FUNCTION pro_set_appointment_status(UUID, UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION pro_set_appointment_status(UUID, UUID, TEXT) TO authenticated;

-- -------------------------------------------------------------------------
-- 5. Criar/editar e apagar bloqueio dele
-- -------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION pro_save_block(
  p_company_id UUID,
  p_block_id UUID,
  p_title TEXT,
  p_start TIMESTAMPTZ,
  p_end TIMESTAMPTZ,
  p_notes TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_prof UUID := pro_current_professional_id(p_company_id);
  v_id UUID;
BEGIN
  IF btrim(coalesce(p_title, '')) = '' THEN
    RAISE EXCEPTION 'TITULO_OBRIGATORIO';
  END IF;
  IF p_start IS NULL OR p_end IS NULL OR p_end <= p_start THEN
    RAISE EXCEPTION 'PERIODO_INVALIDO';
  END IF;

  IF p_block_id IS NULL THEN
    INSERT INTO beauty_schedule_blocks (company_id, professional_id, title, start_time, end_time, notes)
    VALUES (p_company_id, v_prof, btrim(p_title), p_start, p_end, p_notes)
    RETURNING id INTO v_id;
  ELSE
    UPDATE beauty_schedule_blocks
    SET title = btrim(p_title),
        start_time = p_start,
        end_time = p_end,
        notes = p_notes
    WHERE id = p_block_id
      AND company_id = p_company_id
      AND professional_id = v_prof
    RETURNING id INTO v_id;

    IF v_id IS NULL THEN
      RAISE EXCEPTION 'BLOQUEIO_NAO_ENCONTRADO';
    END IF;
  END IF;

  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION pro_save_block(UUID, UUID, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION pro_save_block(UUID, UUID, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION pro_delete_block(p_company_id UUID, p_block_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_prof UUID := pro_current_professional_id(p_company_id);
BEGIN
  DELETE FROM beauty_schedule_blocks
  WHERE id = p_block_id
    AND company_id = p_company_id
    AND professional_id = v_prof;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'BLOQUEIO_NAO_ENCONTRADO';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION pro_delete_block(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION pro_delete_block(UUID, UUID) TO authenticated;

-- -------------------------------------------------------------------------
-- 6. Lançar serviço dele numa comanda
--    Só em comanda aberta E (aberta por ele OU aberta hoje).
--    Comissão pela regra única: % do serviço > % do profissional > 50.
--    Copia a ficha técnica (insumos ativos), como copyServiceMaterialsToOrderItem.
-- -------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION pro_add_service_item(p_company_id UUID, p_order_id UUID, p_service_id UUID)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_prof UUID := pro_current_professional_id(p_company_id);
  v_order_id UUID;
  v_service RECORD;
  v_pct NUMERIC;
  v_prof_amount NUMERIC;
  v_item_id UUID;
BEGIN
  SELECT o.id INTO v_order_id
  FROM beauty_orders o
  WHERE o.id = p_order_id
    AND o.company_id = p_company_id
    AND o.status = 'open'
    AND (
      o.opened_by_professional_id = v_prof
      OR (o.opened_at AT TIME ZONE 'America/Sao_Paulo')::date = (now() AT TIME ZONE 'America/Sao_Paulo')::date
    )
  FOR UPDATE;

  IF v_order_id IS NULL THEN
    RAISE EXCEPTION 'COMANDA_NAO_DISPONIVEL';
  END IF;

  SELECT s.name, s.price, s.default_commission_pct
    INTO v_service
  FROM beauty_services s
  WHERE s.id = p_service_id
    AND s.company_id = p_company_id
    AND s.is_active;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'SERVICO_NAO_ENCONTRADO';
  END IF;

  SELECT coalesce(v_service.default_commission_pct, bp.default_commission_pct, 50)
    INTO v_pct
  FROM beauty_professionals bp
  WHERE bp.id = v_prof;

  v_prof_amount := round(v_service.price * v_pct / 100, 2);

  INSERT INTO beauty_order_items (
    company_id, order_id, item_type, service_id, professional_id, item_name,
    quantity, unit_price, discount, subtotal,
    commission_pct, professional_amount, salon_amount, settlement_status
  ) VALUES (
    p_company_id, p_order_id, 'service', p_service_id, v_prof, v_service.name,
    1, v_service.price, 0, v_service.price,
    v_pct, v_prof_amount, v_service.price - v_prof_amount, 'pending'
  )
  RETURNING id INTO v_item_id;

  INSERT INTO beauty_order_item_materials (company_id, order_item_id, inventory_item_id, item_name, unit, quantity)
  SELECT p_company_id, v_item_id, m.inventory_item_id, i.name, coalesce(i.unit, 'un'), m.quantity
  FROM beauty_service_materials m
  JOIN inventory_items i ON i.id = m.inventory_item_id
  WHERE m.service_id = p_service_id
    AND m.company_id = p_company_id
    AND i.is_active;

  PERFORM pro_recalc_order(p_order_id);

  RETURN v_item_id;
END;
$$;

REVOKE ALL ON FUNCTION pro_add_service_item(UUID, UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION pro_add_service_item(UUID, UUID, UUID) TO authenticated;

-- -------------------------------------------------------------------------
-- 7. Abrir comanda
--    Com agendamento (dele, nem cancelado nem falta, ainda sem comanda):
--    usa o cliente do agendamento, lança o serviço dele, liga o agendamento
--    à comanda e, se estava confirmado, passa para "em atendimento".
--    Sem agendamento: cliente pela mesma regra do agendamento.
-- -------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION pro_open_order(
  p_company_id UUID,
  p_customer_id UUID,
  p_customer_name TEXT,
  p_customer_phone TEXT,
  p_appointment_id UUID DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_prof UUID := pro_current_professional_id(p_company_id);
  v_appt RECORD;
  v_customer RECORD;
  v_order_id UUID;
BEGIN
  IF p_appointment_id IS NOT NULL THEN
    SELECT a.customer_id, a.customer_name, a.customer_phone, a.service_id, a.order_id, a.status
      INTO v_appt
    FROM beauty_appointments a
    WHERE a.id = p_appointment_id
      AND a.company_id = p_company_id
      AND a.professional_id = v_prof
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'AGENDAMENTO_NAO_ENCONTRADO';
    END IF;
    IF v_appt.status IN ('canceled', 'no_show') THEN
      RAISE EXCEPTION 'AGENDAMENTO_INVALIDO';
    END IF;
    IF v_appt.order_id IS NOT NULL THEN
      RAISE EXCEPTION 'AGENDAMENTO_JA_TEM_COMANDA';
    END IF;

    INSERT INTO beauty_orders (company_id, customer_id, customer_name, customer_phone, status, opened_by_professional_id)
    VALUES (p_company_id, v_appt.customer_id, v_appt.customer_name, v_appt.customer_phone, 'open', v_prof)
    RETURNING id INTO v_order_id;

    PERFORM pro_add_service_item(p_company_id, v_order_id, v_appt.service_id);

    UPDATE beauty_appointments
    SET order_id = v_order_id,
        status = CASE WHEN status = 'confirmed' THEN 'in_progress' ELSE status END,
        updated_at = now()
    WHERE id = p_appointment_id;
  ELSE
    SELECT * INTO v_customer
    FROM pro_resolve_customer(p_company_id, v_prof, p_customer_id, p_customer_name, p_customer_phone);

    INSERT INTO beauty_orders (company_id, customer_id, customer_name, customer_phone, status, opened_by_professional_id)
    VALUES (p_company_id, v_customer.r_id, v_customer.r_name, nullif(v_customer.r_phone, ''), 'open', v_prof)
    RETURNING id INTO v_order_id;
  END IF;

  RETURN v_order_id;
END;
$$;

REVOKE ALL ON FUNCTION pro_open_order(UUID, UUID, TEXT, TEXT, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION pro_open_order(UUID, UUID, TEXT, TEXT, UUID) TO authenticated;

-- -------------------------------------------------------------------------
-- 8. Remover serviço dele (comanda aberta, item ainda não acertado)
-- -------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION pro_remove_item(p_company_id UUID, p_item_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_prof UUID := pro_current_professional_id(p_company_id);
  v_order_id UUID;
  v_order_status TEXT;
  v_settlement_status TEXT;
BEGIN
  SELECT oi.order_id INTO v_order_id
  FROM beauty_order_items oi
  WHERE oi.id = p_item_id
    AND oi.company_id = p_company_id
    AND oi.professional_id = v_prof
    AND oi.item_type = 'service';

  IF v_order_id IS NULL THEN
    RAISE EXCEPTION 'ITEM_NAO_ENCONTRADO';
  END IF;

  SELECT o.status INTO v_order_status
  FROM beauty_orders o
  WHERE o.id = v_order_id
  FOR UPDATE;

  IF v_order_status IS DISTINCT FROM 'open' THEN
    RAISE EXCEPTION 'COMANDA_NAO_DISPONIVEL';
  END IF;

  SELECT oi.settlement_status INTO v_settlement_status
  FROM beauty_order_items oi
  WHERE oi.id = p_item_id
  FOR UPDATE;

  IF v_settlement_status IS DISTINCT FROM 'pending' THEN
    RAISE EXCEPTION 'ITEM_JA_ACERTADO';
  END IF;

  DELETE FROM beauty_order_items WHERE id = p_item_id;

  PERFORM pro_recalc_order(v_order_id);
END;
$$;

REVOKE ALL ON FUNCTION pro_remove_item(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION pro_remove_item(UUID, UUID) TO authenticated;

-- =========================================================================
-- 9. Regra do telefone mais estreita (substitui as versões da 060)
--    Antes: qualquer cliente com o mesmo telefone de um agendamento dele
--    contava como "dele". Assim, bastava digitar o telefone de alguém num
--    agendamento para achar o nome (e talvez o telefone) dessa pessoa.
--    Agora o telefone só conta em agendamentos dele SEM cadastro
--    (customer_id NULL, casos antigos). Agendamentos da 062 sempre têm
--    cadastro. E item de comanda só conta em comanda FECHADA (senão bastaria
--    lançar um serviço na comanda aberta de qualquer cliente para "pegar" o
--    cliente e depois remover o item). O resto é igual à 060.
-- =========================================================================
CREATE OR REPLACE FUNCTION pro_phone_for(p_professional_id UUID, p_customer_id UUID, p_phone TEXT)
RETURNS TEXT
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT CASE
    WHEN EXISTS (
      SELECT 1 FROM beauty_professionals bp
      WHERE bp.id = p_professional_id
        AND bp.can_view_client_phone
        AND (
          (p_customer_id IS NOT NULL AND (
            EXISTS (
              SELECT 1 FROM beauty_appointments a
              WHERE a.company_id = bp.company_id
                AND a.professional_id = bp.id
                AND a.customer_id = p_customer_id
            )
            OR EXISTS (
              SELECT 1 FROM beauty_order_items oi
              JOIN beauty_orders o ON o.id = oi.order_id
              WHERE oi.company_id = bp.company_id
                AND oi.professional_id = bp.id
                AND o.customer_id = p_customer_id
                AND o.status = 'closed'
            )
          ))
          OR (regexp_replace(coalesce(p_phone, ''), '\D', '', 'g') <> '' AND EXISTS (
            SELECT 1 FROM beauty_appointments a
            WHERE a.company_id = bp.company_id
              AND a.professional_id = bp.id
              AND a.customer_id IS NULL
              AND regexp_replace(a.customer_phone, '\D', '', 'g') = regexp_replace(p_phone, '\D', '', 'g')
          ))
        )
    )
    THEN p_phone
    ELSE NULL
  END;
$$;

REVOKE ALL ON FUNCTION pro_phone_for(UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION pro_search_customers(p_company_id UUID, p_term TEXT)
RETURNS TABLE(customer_id UUID, name TEXT, phone TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
#variable_conflict use_column
DECLARE
  v_prof UUID := pro_current_professional_id(p_company_id);
  v_term TEXT := lower(translate(btrim(coalesce(p_term, '')),
    'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑáàâãäéèêëíìîïóòôõöúùûüçñ',
    'AAAAAEEEEIIIIOOOOOUUUUCNaaaaaeeeeiiiiooooouuuucn'));
BEGIN
  IF char_length(v_term) < 2 THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT c.id, c.name, pro_phone_for(v_prof, c.id, c.phone)
  FROM customers c
  WHERE c.company_id = p_company_id
    AND strpos(lower(translate(c.name,
          'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑáàâãäéèêëíìîïóòôõöúùûüçñ',
          'AAAAAEEEEIIIIOOOOOUUUUCNaaaaaeeeeiiiiooooouuuucn')), v_term) > 0
    AND (
      EXISTS (
        SELECT 1 FROM beauty_appointments a
        WHERE a.professional_id = v_prof AND a.customer_id = c.id
      )
      OR EXISTS (
        SELECT 1 FROM beauty_order_items oi
        JOIN beauty_orders o ON o.id = oi.order_id
        WHERE oi.professional_id = v_prof AND o.customer_id = c.id
          AND o.status = 'closed'
      )
      OR (regexp_replace(coalesce(c.phone, ''), '\D', '', 'g') <> '' AND EXISTS (
        SELECT 1 FROM beauty_appointments a
        WHERE a.company_id = p_company_id
          AND a.professional_id = v_prof
          AND a.customer_id IS NULL
          AND regexp_replace(a.customer_phone, '\D', '', 'g') = regexp_replace(c.phone, '\D', '', 'g')
      ))
    )
  ORDER BY c.name
  LIMIT 20;
END;
$$;

REVOKE ALL ON FUNCTION pro_search_customers(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION pro_search_customers(UUID, TEXT) TO authenticated;
