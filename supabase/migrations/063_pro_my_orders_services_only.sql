-- =========================================================================
-- Oeco Start — Migration 063: "Minhas comandas" do profissional só com
-- SERVIÇOS dele, e com a situação do acerto de cada item
-- =========================================================================
-- A pro_my_orders (060) devolvia todo item com o professional_id dele,
-- inclusive produto. Regra do módulo: o profissional nunca vê produtos.
-- Agora só item_type = 'service'. Também devolve settlement_status, para a
-- tela esconder "Remover" em serviço já acertado.
-- Muda o formato do retorno, por isso DROP + CREATE.
-- Pré-requisito: 060 aplicada.
-- =========================================================================

DROP FUNCTION IF EXISTS pro_my_orders(UUID, DATE, DATE);

CREATE FUNCTION pro_my_orders(p_company_id UUID, p_from DATE, p_to DATE)
RETURNS TABLE(
  order_id UUID, order_number INT, status TEXT, customer_name TEXT,
  opened_at TIMESTAMPTZ, closed_at TIMESTAMPTZ, item_id UUID, service_name TEXT,
  unit_price NUMERIC, quantity NUMERIC, subtotal NUMERIC,
  commission_pct NUMERIC, professional_amount NUMERIC, settlement_status TEXT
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
         oi.commission_pct, oi.professional_amount, oi.settlement_status
  FROM beauty_order_items oi
  JOIN beauty_orders o ON o.id = oi.order_id
  WHERE oi.company_id = p_company_id
    AND o.company_id = p_company_id
    AND oi.professional_id = v_prof
    AND oi.item_type = 'service'
    AND (o.opened_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to
  ORDER BY o.opened_at DESC, oi.created_at;
END;
$$;

REVOKE ALL ON FUNCTION pro_my_orders(UUID, DATE, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION pro_my_orders(UUID, DATE, DATE) TO authenticated;
