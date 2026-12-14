-- =========================================================================
-- Oeco Start — Migration 065: link público de agendamento não entrega mais
-- dados de clientes
-- =========================================================================
-- Rodar inteira no Supabase Dashboard → SQL Editor. É idempotente.
--
-- Problema (revisão de segurança, 14/12/2026): a get_public_salon_catalog
-- (041), aberta a visitantes sem login, procurava o cliente por PEDAÇO do
-- telefone (ILIKE '%...%'). Um telefone como 'xxxxxxxx' virava busca vazia e
-- devolvia nome, telefone e último serviço de QUALQUER cliente da empresa.
--
-- Agora:
--   * nunca devolve nome nem telefone do cliente (a chave 'customer' some);
--   * a sugestão do "procedimento habitual" só aparece quando o telefone
--     COMPLETO (10+ dígitos) E o nome batem com o cadastro — mesma regra da
--     confirm_appointment_atomic (064);
--   * search_path fixo.
-- A assinatura ganha p_name, então a função antiga é apagada antes.
-- =========================================================================

DROP FUNCTION IF EXISTS get_public_salon_catalog(UUID, TEXT);

CREATE OR REPLACE FUNCTION get_public_salon_catalog(
  p_company_id UUID,
  p_phone TEXT DEFAULT NULL,
  p_name TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_company JSONB;
  v_professionals JSONB;
  v_services JSONB;
  v_smart_suggestion JSONB := NULL;
  v_clean_phone TEXT;
  v_customer_id UUID;
  v_last_appt RECORD;
BEGIN
  -- 1. Empresa
  SELECT jsonb_build_object('id', id, 'name', name, 'logo_url', logo_url)
    INTO v_company
  FROM companies
  WHERE id = p_company_id AND is_active = true;

  IF v_company IS NULL THEN
    RETURN jsonb_build_object('error', 'EMPRESA_NAO_ENCONTRADA');
  END IF;

  -- 2. Profissionais ativos
  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', id,
      'name', name,
      'color', COALESCE(color, '#4f46e5'),
      'working_hours', working_hours,
      'break_times', break_times
    ) ORDER BY name
  ), '[]'::jsonb)
    INTO v_professionals
  FROM beauty_professionals
  WHERE company_id = p_company_id AND is_active = true;

  -- 3. Serviços ativos
  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', id,
      'name', name,
      'category', category,
      'price', price,
      'duration_minutes', duration_minutes,
      'buffer_minutes', buffer_minutes,
      'description', description
    ) ORDER BY category NULLS LAST, name
  ), '[]'::jsonb)
    INTO v_services
  FROM beauty_services
  WHERE company_id = p_company_id AND is_active = true;

  -- 4. Procedimento habitual: só com telefone completo E nome iguais ao cadastro
  v_clean_phone := regexp_replace(COALESCE(p_phone, ''), '\D', '', 'g');

  IF length(v_clean_phone) >= 10 AND btrim(COALESCE(p_name, '')) <> '' THEN
    SELECT id INTO v_customer_id
    FROM customers
    WHERE company_id = p_company_id
      AND regexp_replace(COALESCE(phone, ''), '\D', '', 'g') = v_clean_phone
      AND lower(translate(btrim(name),
            'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑáàâãäéèêëíìîïóòôõöúùûüçñ',
            'AAAAAEEEEIIIIOOOOOUUUUCNaaaaaeeeeiiiiooooouuuucn'))
        = lower(translate(btrim(p_name),
            'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑáàâãäéèêëíìîïóòôõöúùûüçñ',
            'AAAAAEEEEIIIIOOOOOUUUUCNaaaaaeeeeiiiiooooouuuucn'))
    LIMIT 1;

    IF v_customer_id IS NOT NULL THEN
      SELECT a.service_id, a.professional_id, a.start_time,
             s.name AS service_name, s.price AS service_price, s.duration_minutes,
             p.name AS professional_name
        INTO v_last_appt
      FROM beauty_appointments a
      JOIN beauty_services s ON s.id = a.service_id
      JOIN beauty_professionals p ON p.id = a.professional_id
      WHERE a.company_id = p_company_id
        AND a.customer_id = v_customer_id
      ORDER BY a.start_time DESC
      LIMIT 1;

      IF v_last_appt.service_id IS NOT NULL THEN
        v_smart_suggestion := jsonb_build_object(
          'serviceId', v_last_appt.service_id,
          'serviceName', v_last_appt.service_name,
          'servicePrice', v_last_appt.service_price,
          'durationMinutes', v_last_appt.duration_minutes,
          'professionalId', v_last_appt.professional_id,
          'professionalName', v_last_appt.professional_name,
          'preferredHour', to_char(v_last_appt.start_time AT TIME ZONE 'America/Sao_Paulo', 'HH24:MI')
        );
      END IF;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'company', v_company,
    'professionals', v_professionals,
    'services', v_services,
    'smartSuggestion', v_smart_suggestion
  );
END;
$$;

REVOKE ALL ON FUNCTION get_public_salon_catalog(UUID, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION get_public_salon_catalog(UUID, TEXT, TEXT) TO anon, authenticated, service_role;
