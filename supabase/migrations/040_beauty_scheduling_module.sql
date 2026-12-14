-- =========================================================================
-- Oeco Start — Migration 040: Módulo de Agendamento Online & Salões/Clínicas
-- =========================================================================

-- 1. ATUALIZAÇÃO DA MATRIZ DE MÓDULOS (Adiciona 'beauty')
ALTER TABLE company_modules DROP CONSTRAINT IF EXISTS valid_module_key;
ALTER TABLE company_user_module_permissions DROP CONSTRAINT IF EXISTS valid_user_module_key;

ALTER TABLE company_modules ADD CONSTRAINT valid_module_key CHECK (module_key IN (
  'transactions', 
  'payables', 
  'receivables', 
  'invoices',
  'cards', 
  'inventory',
  'beauty',
  'obras', 
  'legal_cases', 
  'reports', 
  'kpis'
));

ALTER TABLE company_user_module_permissions ADD CONSTRAINT valid_user_module_key CHECK (module_key IN (
  'transactions', 
  'payables', 
  'receivables', 
  'invoices',
  'cards', 
  'inventory',
  'beauty',
  'obras', 
  'legal_cases', 
  'reports', 
  'kpis'
));

-- 2. TABELA: Profissionais Parceiros & Grade de Expediente
CREATE TABLE IF NOT EXISTS beauty_professionals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL, -- Vínculo opcional para login do profissional
  name TEXT NOT NULL,
  cpf_cnpj TEXT,
  phone TEXT,
  pix_key TEXT,
  color TEXT DEFAULT '#4f46e5', -- Cor na agenda do FullCalendar
  default_commission_pct NUMERIC(5,2) NOT NULL DEFAULT 50.00,
  deduct_card_fee BOOLEAN NOT NULL DEFAULT true,
  deduct_product_cost BOOLEAN NOT NULL DEFAULT false,
  
  -- Grade Semanal de Expediente (0 = Dom, 1 = Seg, ..., 6 = Sab)
  -- Formato: { "0": {"active": false}, "1": {"active": true, "start": "09:00", "end": "19:00"}, ... }
  working_hours JSONB NOT NULL DEFAULT '{
    "0": {"active": false, "start": "09:00", "end": "18:00"},
    "1": {"active": true, "start": "09:00", "end": "19:00"},
    "2": {"active": true, "start": "09:00", "end": "19:00"},
    "3": {"active": true, "start": "09:00", "end": "19:00"},
    "4": {"active": true, "start": "09:00", "end": "19:00"},
    "5": {"active": true, "start": "09:00", "end": "19:00"},
    "6": {"active": true, "start": "09:00", "end": "18:00"}
  }'::jsonb,
  
  -- Pausa de Almoço / Intervalo padrão
  break_times JSONB NOT NULL DEFAULT '{"active": true, "start": "12:00", "end": "13:00"}'::jsonb,
  
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_beauty_professionals_company ON beauty_professionals(company_id);
CREATE INDEX IF NOT EXISTS idx_beauty_professionals_user ON beauty_professionals(user_id);

-- 3. TABELA: Bloqueios e Exceções de Agenda (Folgas, Consultas, Pausas)
CREATE TABLE IF NOT EXISTS beauty_schedule_blocks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  professional_id UUID NOT NULL REFERENCES beauty_professionals(id) ON DELETE CASCADE,
  title TEXT NOT NULL, -- Ex: "Consulta Médica", "Folga", "Almoço Estendido"
  start_time TIMESTAMPTZ NOT NULL,
  end_time TIMESTAMPTZ NOT NULL,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_beauty_schedule_blocks_prof_time ON beauty_schedule_blocks(professional_id, start_time, end_time);

-- 4. TABELA: Catálogo de Serviços & Procedimentos
CREATE TABLE IF NOT EXISTS beauty_services (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  category TEXT, -- Ex: Cabelo, Barba, Unha, Estética Facial, Consulta
  price NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  default_commission_pct NUMERIC(5,2),
  duration_minutes INTEGER NOT NULL DEFAULT 30, -- Duração para a grade do FullCalendar
  buffer_minutes INTEGER NOT NULL DEFAULT 0,    -- Tempo de higienização/preparo
  description TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_beauty_services_company ON beauty_services(company_id);

-- 5. TABELA: Agendamentos
CREATE TABLE IF NOT EXISTS beauty_appointments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
  professional_id UUID NOT NULL REFERENCES beauty_professionals(id) ON DELETE CASCADE,
  service_id UUID NOT NULL REFERENCES beauty_services(id) ON DELETE RESTRICT,
  
  start_time TIMESTAMPTZ NOT NULL,
  end_time TIMESTAMPTZ NOT NULL,
  
  status TEXT NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed', 'in_progress', 'completed', 'canceled', 'no_show')),
  source TEXT NOT NULL DEFAULT 'online' CHECK (source IN ('online', 'whatsapp', 'reception')),
  
  customer_name TEXT NOT NULL,
  customer_phone TEXT NOT NULL,
  notes TEXT,
  
  -- Vínculo Financeiro Nativo com Contas a Receber
  receivable_id UUID REFERENCES receivables(id) ON DELETE SET NULL,
  
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_beauty_appointments_company ON beauty_appointments(company_id);
CREATE INDEX IF NOT EXISTS idx_beauty_appointments_prof_time ON beauty_appointments(professional_id, start_time, end_time);
CREATE INDEX IF NOT EXISTS idx_beauty_appointments_phone ON beauty_appointments(company_id, customer_phone);

-- 6. ROW LEVEL SECURITY (RLS)
ALTER TABLE beauty_professionals ENABLE ROW LEVEL SECURITY;
ALTER TABLE beauty_schedule_blocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE beauty_services ENABLE ROW LEVEL SECURITY;
ALTER TABLE beauty_appointments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "beauty_professionals_access_policy" ON beauty_professionals;
CREATE POLICY "beauty_professionals_access_policy" ON beauty_professionals
  FOR ALL USING (has_company_access(auth.uid(), company_id));

DROP POLICY IF EXISTS "beauty_schedule_blocks_access_policy" ON beauty_schedule_blocks;
CREATE POLICY "beauty_schedule_blocks_access_policy" ON beauty_schedule_blocks
  FOR ALL USING (has_company_access(auth.uid(), company_id));

DROP POLICY IF EXISTS "beauty_services_access_policy" ON beauty_services;
CREATE POLICY "beauty_services_access_policy" ON beauty_services
  FOR ALL USING (has_company_access(auth.uid(), company_id));

DROP POLICY IF EXISTS "beauty_appointments_access_policy" ON beauty_appointments;
CREATE POLICY "beauty_appointments_access_policy" ON beauty_appointments
  FOR ALL USING (has_company_access(auth.uid(), company_id));

-- 7. RPC 1: get_available_appointment_slots
-- Retorna slots livres (HH:MI) considerando o expediente, pausa de almoço, agendamentos e bloqueios
CREATE OR REPLACE FUNCTION get_available_appointment_slots(
  p_company_id UUID,
  p_professional_id UUID,
  p_date DATE,
  p_duration_minutes INTEGER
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
  v_slots JSONB := '[]'::jsonb;
  v_conflict BOOLEAN;
BEGIN
  -- 1. Busca configurações do profissional
  SELECT working_hours, break_times
    INTO v_working_hours, v_break_times
  FROM beauty_professionals
  WHERE id = p_professional_id
    AND company_id = p_company_id
    AND is_active = true;

  IF NOT FOUND THEN
    RETURN '[]'::jsonb;
  END IF;

  -- 2. Identifica dia da semana (0 = Domingo .. 6 = Sábado)
  v_dow := EXTRACT(DOW FROM p_date);
  v_dow_key := v_dow::text;
  v_day_config := v_working_hours -> v_dow_key;

  IF v_day_config IS NULL OR NOT (v_day_config ->> 'active')::boolean THEN
    RETURN '[]'::jsonb;
  END IF;

  v_start_time := (v_day_config ->> 'start')::time;
  v_end_time   := (v_day_config ->> 'end')::time;

  -- Pausa de almoço
  v_break_active := COALESCE((v_break_times ->> 'active')::boolean, false);
  IF v_break_active THEN
    v_break_start := (v_break_times ->> 'start')::time;
    v_break_end   := (v_break_times ->> 'end')::time;
  END IF;

  -- 3. Itera em intervalos de 15 em 15 minutos ao longo do expediente
  v_curr_slot := (p_date || ' ' || v_start_time)::timestamptz;
  v_day_end_ts := (p_date || ' ' || v_end_time)::timestamptz;

  WHILE v_curr_slot + (p_duration_minutes * interval '1 minute') <= v_day_end_ts LOOP
    v_curr_slot_end := v_curr_slot + (p_duration_minutes * interval '1 minute');
    v_conflict := false;

    -- Conflito com a pausa de almoço
    IF v_break_active THEN
      IF (v_curr_slot::time, v_curr_slot_end::time) OVERLAPS (v_break_start, v_break_end) THEN
        v_conflict := true;
      END IF;
    END IF;

    -- Conflito com agendamentos ativos existentes
    IF NOT v_conflict THEN
      IF EXISTS (
        SELECT 1 FROM beauty_appointments
        WHERE professional_id = p_professional_id
          AND status != 'canceled'
          AND (start_time, end_time) OVERLAPS (v_curr_slot, v_curr_slot_end)
      ) THEN
        v_conflict := true;
      END IF;
    END IF;

    -- Conflito com bloqueios manuais de grade
    IF NOT v_conflict THEN
      IF EXISTS (
        SELECT 1 FROM beauty_schedule_blocks
        WHERE professional_id = p_professional_id
          AND (start_time, end_time) OVERLAPS (v_curr_slot, v_curr_slot_end)
      ) THEN
        v_conflict := true;
      END IF;
    END IF;

    -- Se livre, adiciona ao array de horários livres
    IF NOT v_conflict THEN
      v_slots := v_slots || to_jsonb(to_char(v_curr_slot AT TIME ZONE 'UTC', 'HH24:MI'));
    END IF;

    -- Avança 15 minutos para o próximo slot
    v_curr_slot := v_curr_slot + interval '15 minutes';
  END LOOP;

  RETURN v_slots;
END;
$$;

-- 8. RPC 2: confirm_appointment_atomic
-- Transação atômica: trava concorrência, valida slot, insere cliente, agendamento e recebível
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
AS $$
DECLARE
  v_service RECORD;
  v_end_time TIMESTAMPTZ;
  v_customer_id UUID;
  v_appointment_id UUID;
  v_receivable_id UUID;
  v_clean_phone TEXT;
BEGIN
  -- 1. Busca dados do serviço e duração
  SELECT id, name, price, duration_minutes, buffer_minutes
    INTO v_service
  FROM beauty_services
  WHERE id = p_service_id
    AND company_id = p_company_id
    AND is_active = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'SERVICO_NAO_ENCONTRADO';
  END IF;

  v_end_time := p_start_time + ((v_service.duration_minutes + COALESCE(v_service.buffer_minutes, 0)) * interval '1 minute');

  -- 2. TRAVA DE CONCORRÊNCIA E AUDITORIA DE SLOT LIVRE
  -- Bloqueio exclusivo para evitar agendamento duplo simultâneo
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

  -- 3. Limpeza do telefone e busca/cadastro de cliente
  v_clean_phone := regexp_replace(p_customer_phone, '\D', '', 'g');

  SELECT id INTO v_customer_id
  FROM customers
  WHERE company_id = p_company_id
    AND regexp_replace(phone, '\D', '', 'g') = v_clean_phone
  LIMIT 1;

  IF v_customer_id IS NULL THEN
    INSERT INTO customers (
      company_id,
      name,
      phone,
      notes
    ) VALUES (
      p_company_id,
      p_customer_name,
      p_customer_phone,
      'Cadastrado automaticamente via Agendamento Online'
    )
    RETURNING id INTO v_customer_id;
  END IF;

  -- 4. Cria lançamento financeiro no Contas a Receber (receivables)
  INSERT INTO receivables (
    company_id,
    customer_id,
    client_name,
    description,
    amount,
    due_date,
    status,
    month_ref,
    user_id
  ) VALUES (
    p_company_id,
    v_customer_id,
    p_customer_name,
    'Agendamento: ' || v_service.name,
    v_service.price,
    p_start_time::date,
    'pending',
    to_char(p_start_time, 'YYYY-MM'),
    auth.uid()
  )
  RETURNING id INTO v_receivable_id;

  -- 5. Cria o registro oficial do agendamento
  INSERT INTO beauty_appointments (
    company_id,
    customer_id,
    professional_id,
    service_id,
    start_time,
    end_time,
    status,
    source,
    customer_name,
    customer_phone,
    notes,
    receivable_id
  ) VALUES (
    p_company_id,
    v_customer_id,
    p_professional_id,
    p_service_id,
    p_start_time,
    v_end_time,
    'confirmed',
    'online',
    p_customer_name,
    p_customer_phone,
    p_notes,
    v_receivable_id
  )
  RETURNING id INTO v_appointment_id;

  RETURN jsonb_build_object(
    'success', true,
    'appointment_id', v_appointment_id,
    'receivable_id', v_receivable_id,
    'customer_id', v_customer_id,
    'start_time', p_start_time,
    'end_time', v_end_time,
    'service_name', v_service.name,
    'price', v_service.price
  );
END;
$$;

