-- =========================================================================
-- Oeco Start — Migration 041: RPCs Públicas & Políticas de Auto-Agendamento
-- =========================================================================

-- 1. POLÍTICAS DE LEITURA PÚBLICA (ANON & AUTHENTICATED) PARA DADOS NÃO-SENSÍVEIS
-- Permite que a página pública de agendamento leia o nome da empresa, profissionais ativos e serviços ativos

DROP POLICY IF EXISTS "companies_public_read" ON companies;
CREATE POLICY "companies_public_read" ON companies
  FOR SELECT TO anon, authenticated
  USING (is_active = true);

DROP POLICY IF EXISTS "beauty_professionals_public_read" ON beauty_professionals;
CREATE POLICY "beauty_professionals_public_read" ON beauty_professionals
  FOR SELECT TO anon, authenticated
  USING (is_active = true);

DROP POLICY IF EXISTS "beauty_services_public_read" ON beauty_services;
CREATE POLICY "beauty_services_public_read" ON beauty_services
  FOR SELECT TO anon, authenticated
  USING (is_active = true);

-- 2. RPC: get_public_salon_catalog
-- Retorna os dados da empresa, catálogo de serviços e profissionais ativos com SECURITY DEFINER
CREATE OR REPLACE FUNCTION get_public_salon_catalog(
  p_company_id UUID,
  p_phone TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_company JSONB;
  v_professionals JSONB;
  v_services JSONB;
  v_customer JSONB := NULL;
  v_smart_suggestion JSONB := NULL;
  v_clean_phone TEXT;
  v_customer_record RECORD;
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

  -- 4. Histórico do cliente se informou telefone
  IF p_phone IS NOT NULL AND length(trim(p_phone)) >= 8 THEN
    v_clean_phone := regexp_replace(p_phone, '\D', '', 'g');
    
    SELECT id, name, phone INTO v_customer_record
    FROM customers
    WHERE company_id = p_company_id
      AND phone ILIKE '%' || right(v_clean_phone, 8) || '%'
    LIMIT 1;

    IF v_customer_record.id IS NOT NULL THEN
      v_customer := jsonb_build_object(
        'id', v_customer_record.id,
        'name', v_customer_record.name,
        'phone', v_customer_record.phone
      );

      -- Projeta última visita para smart suggestion
      SELECT a.service_id, a.professional_id, a.start_time,
             s.name as service_name, s.price as service_price, s.duration_minutes,
             p.name as professional_name
        INTO v_last_appt
      FROM beauty_appointments a
      JOIN beauty_services s ON s.id = a.service_id
      JOIN beauty_professionals p ON p.id = a.professional_id
      WHERE a.company_id = p_company_id
        AND a.customer_id = v_customer_record.id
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
    'customer', v_customer,
    'smartSuggestion', v_smart_suggestion
  );
END;
$$;

-- 3. RPC: get_public_salon_day_agenda
-- Retorna a grade completa de horários do dia do profissional (com slots livres e ocupados)
-- Preserva 100% o sigilo: os horários de outros clientes aparecem apenas como "booked" ou "blocked"
CREATE OR REPLACE FUNCTION get_public_salon_day_agenda(
  p_company_id UUID,
  p_professional_id UUID,
  p_date DATE,
  p_duration_minutes INTEGER DEFAULT 30
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_working_hours JSONB;
  v_break_times JSONB;
  v_dow INTEGER;
  v_dow_key TEXT;
  v_day_config JSONB;
  v_is_active BOOLEAN;
  v_start_time TIME;
  v_end_time TIME;
  v_break_active BOOLEAN;
  v_break_start TIME;
  v_break_end TIME;
  v_curr_slot TIMESTAMPTZ;
  v_curr_slot_end TIMESTAMPTZ;
  v_day_end_ts TIMESTAMPTZ;
  v_time_str TEXT;
  v_time_end_str TEXT;
  v_status TEXT;
  v_label TEXT;
  v_can_fit BOOLEAN;
  v_slots JSONB := '[]'::jsonb;
BEGIN
  -- 1. Busca configurações do profissional
  SELECT working_hours, break_times
    INTO v_working_hours, v_break_times
  FROM beauty_professionals
  WHERE id = p_professional_id
    AND company_id = p_company_id
    AND is_active = true;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'isOpen', false,
      'reason', 'Profissional não encontrado ou inativo',
      'slots', '[]'::jsonb
    );
  END IF;

  -- 2. Identifica dia da semana (0 = Domingo .. 6 = Sábado)
  v_dow := EXTRACT(DOW FROM p_date);
  v_dow_key := v_dow::text;
  v_day_config := v_working_hours -> v_dow_key;

  IF v_day_config IS NULL OR NOT COALESCE((v_day_config ->> 'active')::boolean, false) THEN
    RETURN jsonb_build_object(
      'isOpen', false,
      'reason', 'Profissional de folga neste dia da semana',
      'slots', '[]'::jsonb
    );
  END IF;

  v_start_time := (v_day_config ->> 'start')::time;
  v_end_time   := (v_day_config ->> 'end')::time;

  -- Pausa de almoço / intervalo
  v_break_active := COALESCE((v_break_times ->> 'active')::boolean, false);
  IF v_break_active THEN
    v_break_start := (v_break_times ->> 'start')::time;
    v_break_end   := (v_break_times ->> 'end')::time;
  END IF;

  -- 3. Itera de 30 em 30 minutos (ou 15 min) ao longo do expediente
  v_curr_slot := (p_date || ' ' || v_start_time)::timestamptz;
  v_day_end_ts := (p_date || ' ' || v_end_time)::timestamptz;

  WHILE v_curr_slot < v_day_end_ts LOOP
    v_time_str := to_char(v_curr_slot, 'HH24:MI');
    v_status := 'available';
    v_label := 'Horário Livre';

    -- Checa se está dentro da pausa de almoço
    IF v_break_active AND (v_curr_slot::time >= v_break_start AND v_curr_slot::time < v_break_end) THEN
      v_status := 'break';
      v_label := 'Pausa / Almoço';
    END IF;

    -- Checa se tem agendamento ativo que colida
    IF v_status = 'available' THEN
      IF EXISTS (
        SELECT 1 FROM beauty_appointments
        WHERE professional_id = p_professional_id
          AND status != 'canceled'
          AND start_time <= v_curr_slot
          AND end_time > v_curr_slot
      ) THEN
        v_status := 'booked';
        v_label := 'Horário Reservado';
      END IF;
    END IF;

    -- Checa se tem bloqueio manual de agenda
    IF v_status = 'available' THEN
      IF EXISTS (
        SELECT 1 FROM beauty_schedule_blocks
        WHERE professional_id = p_professional_id
          AND start_time <= v_curr_slot
          AND end_time > v_curr_slot
      ) THEN
        v_status := 'blocked';
        v_label := 'Horário Bloqueado';
      END IF;
    END IF;

    -- Checa se o serviço cabe a partir deste slot sem ultrapassar o expediente nem colidir
    v_curr_slot_end := v_curr_slot + (p_duration_minutes * interval '1 minute');
    v_can_fit := false;

    IF v_status = 'available' AND v_curr_slot_end <= v_day_end_ts THEN
      -- Valida colisão do bloco inteiro da duração
      v_can_fit := true;

      -- Não pode invadir pausa de almoço
      IF v_break_active AND (v_curr_slot::time, v_curr_slot_end::time) OVERLAPS (v_break_start, v_break_end) THEN
        v_can_fit := false;
      END IF;

      -- Não pode invadir outro agendamento
      IF v_can_fit AND EXISTS (
        SELECT 1 FROM beauty_appointments
        WHERE professional_id = p_professional_id
          AND status != 'canceled'
          AND (start_time, end_time) OVERLAPS (v_curr_slot, v_curr_slot_end)
      ) THEN
        v_can_fit := false;
      END IF;

      -- Não pode invadir bloqueio
      IF v_can_fit AND EXISTS (
        SELECT 1 FROM beauty_schedule_blocks
        WHERE professional_id = p_professional_id
          AND (start_time, end_time) OVERLAPS (v_curr_slot, v_curr_slot_end)
      ) THEN
        v_can_fit := false;
      END IF;
    END IF;

    v_time_end_str := to_char(v_curr_slot_end, 'HH24:MI');

    v_slots := v_slots || jsonb_build_object(
      'time', v_time_str,
      'endTime', v_time_end_str,
      'status', v_status,
      'label', v_label,
      'canFit', v_can_fit
    );

    -- Avança em intervalos de 30 minutos (ou 15 min se preferir)
    v_curr_slot := v_curr_slot + interval '30 minutes';
  END LOOP;

  RETURN jsonb_build_object(
    'isOpen', true,
    'date', p_date,
    'workingHours', jsonb_build_object('start', v_start_time, 'end', v_end_time),
    'slots', v_slots
  );
END;
$$;

-- Concede execução pública
GRANT EXECUTE ON FUNCTION get_public_salon_catalog(UUID, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION get_public_salon_day_agenda(UUID, UUID, DATE, INTEGER) TO anon, authenticated;

