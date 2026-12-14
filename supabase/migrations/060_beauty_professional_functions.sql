-- =========================================================================
-- Oeco Start — Migration 060: funções do "Profissional parceiro" (beauty)
-- =========================================================================
-- Depois da 057, o profissional não lê nada da empresa pelas políticas
-- normais. Estas funções são a ÚNICA porta: cada uma descobre quem é o
-- profissional pelo login (auth.uid()) e devolve só o que é dele.
-- Nunca recebem o id do profissional como parâmetro confiável.
--
-- Parte 1 (Task 3): leituras.
-- "Hoje" = data em America/Sao_Paulo.
--
-- Pré-requisito: 057_beauty_professional_role.sql já aplicada.
-- Idempotente.
-- =========================================================================

-- -------------------------------------------------------------------------
-- 1. Quem é o profissional logado nesta empresa?
--    Exige papel 'professional' em user_companies + cadastro ativo ligado
--    ao login. Senão: erro NAO_E_PROFISSIONAL.
-- -------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION pro_current_professional_id(p_company_id UUID)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
DECLARE
  v_id UUID;
BEGIN
  SELECT bp.id INTO v_id
  FROM beauty_professionals bp
  JOIN user_companies uc
    ON uc.user_id = bp.user_id
   AND uc.company_id = bp.company_id
   AND uc.role = 'professional'
  WHERE bp.company_id = p_company_id
    AND bp.user_id = auth.uid()
    AND bp.is_active;

  IF v_id IS NULL THEN
    RAISE EXCEPTION 'NAO_E_PROFISSIONAL';
  END IF;

  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION pro_current_professional_id(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION pro_current_professional_id(UUID) TO authenticated;

-- -------------------------------------------------------------------------
-- 2. Regra do telefone (interna, sem acesso direto pela API)
--    Devolve o telefone só se o profissional pode ver telefones E o cliente
--    é dele: tem agendamento com ele (pelo cadastro do cliente OU pelo
--    telefone, comparando só os dígitos) ou item de comanda com ele.
--    Senão NULL.
-- -------------------------------------------------------------------------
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
            )
          ))
          OR (regexp_replace(coalesce(p_phone, ''), '\D', '', 'g') <> '' AND EXISTS (
            SELECT 1 FROM beauty_appointments a
            WHERE a.company_id = bp.company_id
              AND a.professional_id = bp.id
              AND regexp_replace(a.customer_phone, '\D', '', 'g') = regexp_replace(p_phone, '\D', '', 'g')
          ))
        )
    )
    THEN p_phone
    ELSE NULL
  END;
$$;

REVOKE ALL ON FUNCTION pro_phone_for(UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;

-- -------------------------------------------------------------------------
-- 3. Catálogo de serviços ativos (sem custo nem ficha técnica)
-- -------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION pro_my_services(p_company_id UUID)
RETURNS TABLE(id UUID, name TEXT, category TEXT, price NUMERIC, duration_minutes INT, buffer_minutes INT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
#variable_conflict use_column
BEGIN
  PERFORM pro_current_professional_id(p_company_id);

  RETURN QUERY
  SELECT s.id, s.name, s.category, s.price, s.duration_minutes, s.buffer_minutes
  FROM beauty_services s
  WHERE s.company_id = p_company_id AND s.is_active
  ORDER BY s.category NULLS LAST, s.name;
END;
$$;

REVOKE ALL ON FUNCTION pro_my_services(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION pro_my_services(UUID) TO authenticated;

-- -------------------------------------------------------------------------
-- 4. Agenda dele: agendamentos (title = nome do serviço) e bloqueios
-- -------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION pro_my_agenda(p_company_id UUID, p_from TIMESTAMPTZ, p_to TIMESTAMPTZ)
RETURNS TABLE(
  kind TEXT, id UUID, start_time TIMESTAMPTZ, end_time TIMESTAMPTZ, title TEXT,
  service_id UUID, customer_id UUID, customer_name TEXT, customer_phone TEXT,
  status TEXT, notes TEXT, order_id UUID
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
#variable_conflict use_column
DECLARE
  v_prof UUID := pro_current_professional_id(p_company_id);
BEGIN
  RETURN QUERY
  SELECT * FROM (
    SELECT 'appointment'::TEXT, a.id, a.start_time, a.end_time, s.name,
           a.service_id, a.customer_id, a.customer_name,
           pro_phone_for(v_prof, a.customer_id, a.customer_phone),
           a.status, a.notes, a.order_id
    FROM beauty_appointments a
    JOIN beauty_services s ON s.id = a.service_id
    WHERE a.company_id = p_company_id
      AND a.professional_id = v_prof
      AND a.start_time < p_to
      AND a.end_time > p_from
    UNION ALL
    SELECT 'block'::TEXT, b.id, b.start_time, b.end_time, b.title,
           NULL::UUID, NULL::UUID, NULL::TEXT, NULL::TEXT,
           NULL::TEXT, b.notes, NULL::UUID
    FROM beauty_schedule_blocks b
    WHERE b.company_id = p_company_id
      AND b.professional_id = v_prof
      AND b.start_time < p_to
      AND b.end_time > p_from
  ) t
  ORDER BY 3;
END;
$$;

REVOKE ALL ON FUNCTION pro_my_agenda(UUID, TIMESTAMPTZ, TIMESTAMPTZ) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION pro_my_agenda(UUID, TIMESTAMPTZ, TIMESTAMPTZ) TO authenticated;

-- -------------------------------------------------------------------------
-- 5. Busca de clientes: só os que ele já atendeu (agendamento, pelo cadastro
--    ou pelo telefone, ou item de
--    comanda com ele). Termo com 2+ letras, sem diferença de acento ou
--    maiúscula. Até 20 resultados.
-- -------------------------------------------------------------------------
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
      )
      OR (regexp_replace(coalesce(c.phone, ''), '\D', '', 'g') <> '' AND EXISTS (
        SELECT 1 FROM beauty_appointments a
        WHERE a.company_id = p_company_id
          AND a.professional_id = v_prof
          AND regexp_replace(a.customer_phone, '\D', '', 'g') = regexp_replace(c.phone, '\D', '', 'g')
      ))
    )
  ORDER BY c.name
  LIMIT 20;
END;
$$;

REVOKE ALL ON FUNCTION pro_search_customers(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION pro_search_customers(UUID, TEXT) TO authenticated;

-- -------------------------------------------------------------------------
-- 6. Comandas abertas: as abertas hoje (qualquer um abriu) + as abertas
--    por ele em qualquer data. Só número e nome do cliente.
-- -------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION pro_open_orders_today(p_company_id UUID)
RETURNS TABLE(order_id UUID, order_number INT, customer_name TEXT, opened_at TIMESTAMPTZ, is_mine BOOLEAN)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
#variable_conflict use_column
DECLARE
  v_prof UUID := pro_current_professional_id(p_company_id);
BEGIN
  RETURN QUERY
  SELECT o.id, o.order_number, o.customer_name, o.opened_at,
         coalesce(o.opened_by_professional_id = v_prof, false)
  FROM beauty_orders o
  WHERE o.company_id = p_company_id
    AND o.status = 'open'
    AND (
      (o.opened_at AT TIME ZONE 'America/Sao_Paulo')::date = (now() AT TIME ZONE 'America/Sao_Paulo')::date
      OR o.opened_by_professional_id = v_prof
    )
  ORDER BY o.opened_at;
END;
$$;

REVOKE ALL ON FUNCTION pro_open_orders_today(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION pro_open_orders_today(UUID) TO authenticated;

-- -------------------------------------------------------------------------
-- 7. Comandas dele: uma linha por item DELE (sem itens de colegas, sem
--    totais da comanda, sem forma de pagamento). Período pela data de
--    abertura da comanda.
-- -------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION pro_my_orders(p_company_id UUID, p_from DATE, p_to DATE)
RETURNS TABLE(
  order_id UUID, order_number INT, status TEXT, customer_name TEXT,
  opened_at TIMESTAMPTZ, closed_at TIMESTAMPTZ, item_id UUID, service_name TEXT,
  unit_price NUMERIC, quantity NUMERIC, subtotal NUMERIC,
  commission_pct NUMERIC, professional_amount NUMERIC
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
#variable_conflict use_column
DECLARE
  v_prof UUID := pro_current_professional_id(p_company_id);
BEGIN
  RETURN QUERY
  SELECT o.id, o.order_number, o.status, o.customer_name,
         o.opened_at, o.closed_at, oi.id, oi.item_name,
         oi.unit_price, oi.quantity, oi.subtotal,
         oi.commission_pct, oi.professional_amount
  FROM beauty_order_items oi
  JOIN beauty_orders o ON o.id = oi.order_id
  WHERE oi.company_id = p_company_id
    AND o.company_id = p_company_id
    AND oi.professional_id = v_prof
    AND (o.opened_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to
  ORDER BY o.opened_at DESC, oi.created_at;
END;
$$;

REVOKE ALL ON FUNCTION pro_my_orders(UUID, DATE, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION pro_my_orders(UUID, DATE, DATE) TO authenticated;

-- -------------------------------------------------------------------------
-- 8. Extrato de comissões dele (somente leitura)
--    settlements: acertos dele cujo período encosta no período pedido.
--    items: serviços dele em comandas FECHADAS no período (mesma regra da
--    tela de comissões do dono: data de fechamento da comanda).
--    Sem "policies" e sem nada da parte do salão.
-- -------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION pro_my_statement(p_company_id UUID, p_from DATE, p_to DATE)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
DECLARE
  v_prof UUID := pro_current_professional_id(p_company_id);
  v_settlements JSONB;
  v_items JSONB;
BEGIN
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'id', s.id,
           'period_start', s.period_start,
           'period_end', s.period_end,
           'items_count', s.items_count,
           'total_services_amount', s.total_services_amount,
           'total_gross', s.total_gross,
           'total_discount_share', s.total_discount_share,
           'total_card_fees', s.total_card_fees,
           'total_material_costs', s.total_material_costs,
           'total_adjustments', s.total_adjustments,
           'adjustments', s.adjustments,
           'total_net', s.total_net,
           'status', s.status,
           'paid', coalesce(p.status = 'paid', false),
           'created_at', s.created_at
         ) ORDER BY s.period_start DESC, s.created_at DESC), '[]'::jsonb)
  INTO v_settlements
  FROM beauty_commission_settlements s
  LEFT JOIN payables p ON p.id = s.payable_id
  WHERE s.company_id = p_company_id
    AND s.professional_id = v_prof
    AND s.period_start <= p_to
    AND s.period_end >= p_from;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'item_id', oi.id,
           'order_number', o.order_number,
           'closed_at', o.closed_at,
           'service_name', oi.item_name,
           'subtotal', oi.subtotal,
           'commission_pct', oi.commission_pct,
           'professional_amount', oi.professional_amount,
           'settled_discount_share', oi.settled_discount_share,
           'settled_card_fee', oi.settled_card_fee,
           'settled_material_cost', oi.settled_material_cost,
           'settled_net_amount', oi.settled_net_amount,
           'settlement_status', oi.settlement_status,
           'settlement_id', oi.settlement_id
         ) ORDER BY o.closed_at, oi.created_at), '[]'::jsonb)
  INTO v_items
  FROM beauty_order_items oi
  JOIN beauty_orders o ON o.id = oi.order_id
  WHERE oi.company_id = p_company_id
    AND o.company_id = p_company_id
    AND oi.professional_id = v_prof
    AND oi.item_type = 'service'
    AND o.status = 'closed'
    AND (o.closed_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to;

  RETURN jsonb_build_object('settlements', v_settlements, 'items', v_items);
END;
$$;

REVOKE ALL ON FUNCTION pro_my_statement(UUID, DATE, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION pro_my_statement(UUID, DATE, DATE) TO authenticated;
