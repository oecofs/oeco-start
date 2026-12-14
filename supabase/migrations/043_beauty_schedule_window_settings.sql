-- =========================================================================
-- Oeco Start — Migration 043: Configurações de Janela & Abertura de Agenda Pública
-- =========================================================================

CREATE TABLE IF NOT EXISTS beauty_schedule_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE UNIQUE,
  
  -- Modos de Disponibilidade:
  -- 'unlimited': Padrão contínuo (ex: até 14 ou 30 dias à frente)
  -- 'current_week': Apenas horários da semana atual (Segunda a Domingo corrente)
  -- 'today_only': Agenda relâmpago de hoje (ou próximas 24h)
  -- 'custom_days': Próximos X dias (ex: 3, 5, 7 dias corridos)
  -- 'specific_dates': Apenas datas pontuais selecionadas pelo gestor
  availability_mode TEXT NOT NULL DEFAULT 'unlimited' 
    CHECK (availability_mode IN ('unlimited', 'current_week', 'today_only', 'custom_days', 'specific_dates')),
  
  -- Configuração para 'custom_days'
  max_days_ahead INTEGER NOT NULL DEFAULT 7,
  
  -- Configuração para 'specific_dates' (lista de datas YYYY-MM-DD liberadas)
  allowed_specific_dates DATE[] NOT NULL DEFAULT ARRAY[]::DATE[],
  
  -- Antecedência mínima em horas para agendamento online (ex: 1h, 2h)
  min_notice_hours INTEGER NOT NULL DEFAULT 1,
  
  -- Mensagem personalizada pré-formatada para divulgação no WhatsApp/Instagram
  share_text_template TEXT,
  
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Trigger de updated_at
CREATE OR REPLACE FUNCTION update_beauty_schedule_settings_timestamp()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_beauty_schedule_settings_updated_at ON beauty_schedule_settings;
CREATE TRIGGER trigger_beauty_schedule_settings_updated_at
  BEFORE UPDATE ON beauty_schedule_settings
  FOR EACH ROW
  EXECUTE FUNCTION update_beauty_schedule_settings_timestamp();

-- Habilitar RLS
ALTER TABLE beauty_schedule_settings ENABLE ROW LEVEL SECURITY;

-- 1. Leitura pública para página de agendamento (anon & authenticated)
DROP POLICY IF EXISTS "beauty_schedule_settings_public_read" ON beauty_schedule_settings;
CREATE POLICY "beauty_schedule_settings_public_read" ON beauty_schedule_settings
  FOR SELECT TO anon, authenticated
  USING (true);

-- 2. Gestão pelos membros autorizados da empresa
DROP POLICY IF EXISTS "beauty_schedule_settings_manage" ON beauty_schedule_settings;
CREATE POLICY "beauty_schedule_settings_manage" ON beauty_schedule_settings
  FOR ALL TO authenticated
  USING (has_company_access(auth.uid(), company_id))
  WITH CHECK (has_company_access(auth.uid(), company_id));
