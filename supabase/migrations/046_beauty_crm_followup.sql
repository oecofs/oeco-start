-- =========================================================================
-- Oeco Start — Migration 046: CRM — Mensagens da empresa, Resultado do
-- contato, Observações e "Não contatar"
-- =========================================================================
-- Rodar inteira no Supabase Dashboard → SQL Editor. É idempotente.
--
-- Tudo aqui é auditável: autor e data são carimbados pelo BANCO (trigger).
--   • beauty_crm_settings         → textos do WhatsApp por empresa (só admin edita)
--   • beauty_crm_settings_history → cada alteração dos textos (somente leitura)
--   • beauty_crm_outcomes         → resultado do contato / não contatar (imutável)
--   • beauty_crm_notes            → observações sobre o cliente (imutável)
-- =========================================================================

-- -------------------------------------------------------------------------
-- 0. FUNÇÃO GENÉRICA: carimba autor e data (created_by / created_by_label / created_at)
-- -------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION beauty_crm_stamp_author()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.created_by := auth.uid();
  NEW.created_by_label := COALESCE(
    NULLIF(auth.jwt() -> 'user_metadata' ->> 'full_name', ''),
    NULLIF(auth.jwt() -> 'user_metadata' ->> 'name', ''),
    auth.jwt() ->> 'email'
  );
  NEW.created_at := timezone('utc'::text, now());
  RETURN NEW;
END;
$$;

-- -------------------------------------------------------------------------
-- 1. MENSAGENS DO WHATSAPP POR EMPRESA
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS beauty_crm_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL UNIQUE REFERENCES companies(id) ON DELETE CASCADE,
  template_at_risk TEXT NOT NULL,
  template_vip TEXT NOT NULL,
  -- Preenchidos pelo trigger
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by_label TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE TABLE IF NOT EXISTS beauty_crm_settings_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  template_at_risk TEXT NOT NULL,
  template_vip TEXT NOT NULL,
  changed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  changed_by_label TEXT,
  changed_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_beauty_crm_settings_history_company
  ON beauty_crm_settings_history(company_id, changed_at DESC);

-- Carimba quem alterou (antes de gravar)
CREATE OR REPLACE FUNCTION beauty_crm_settings_stamp()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_by := auth.uid();
  NEW.updated_by_label := COALESCE(
    NULLIF(auth.jwt() -> 'user_metadata' ->> 'full_name', ''),
    NULLIF(auth.jwt() -> 'user_metadata' ->> 'name', ''),
    auth.jwt() ->> 'email'
  );
  NEW.updated_at := timezone('utc'::text, now());
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_beauty_crm_settings_stamp ON beauty_crm_settings;
CREATE TRIGGER trg_beauty_crm_settings_stamp
  BEFORE INSERT OR UPDATE ON beauty_crm_settings
  FOR EACH ROW
  EXECUTE FUNCTION beauty_crm_settings_stamp();

-- Guarda uma cópia de cada versão no histórico (depois de gravar).
-- SECURITY DEFINER: o histórico não tem política de INSERT para o app; só este trigger grava.
CREATE OR REPLACE FUNCTION beauty_crm_settings_log()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO beauty_crm_settings_history
    (company_id, template_at_risk, template_vip, changed_by, changed_by_label, changed_at)
  VALUES
    (NEW.company_id, NEW.template_at_risk, NEW.template_vip, NEW.updated_by, NEW.updated_by_label, NEW.updated_at);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_beauty_crm_settings_log ON beauty_crm_settings;
CREATE TRIGGER trg_beauty_crm_settings_log
  AFTER INSERT OR UPDATE ON beauty_crm_settings
  FOR EACH ROW
  EXECUTE FUNCTION beauty_crm_settings_log();

-- -------------------------------------------------------------------------
-- 2. RESULTADO DO CONTATO E "NÃO CONTATAR"
-- -------------------------------------------------------------------------
--   scheduled = agendou | replied = respondeu | no_answer = não respondeu
--   opt_out   = pediu para não receber contato | opt_in = voltou a aceitar contato
CREATE TABLE IF NOT EXISTS beauty_crm_outcomes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  customer_key TEXT NOT NULL, -- mesma chave do CRM: 'c:<id>' | 'p:<telefone>' | 'n:<nome>'
  customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
  customer_name TEXT NOT NULL,
  customer_phone TEXT,
  contact_id UUID REFERENCES beauty_crm_contacts(id) ON DELETE SET NULL, -- contato a que se refere (opcional)
  outcome TEXT NOT NULL CHECK (outcome IN ('scheduled', 'replied', 'no_answer', 'opt_out', 'opt_in')),
  note TEXT,
  -- Preenchidos pelo trigger
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_by_label TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_beauty_crm_outcomes_company_date
  ON beauty_crm_outcomes(company_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_beauty_crm_outcomes_customer
  ON beauty_crm_outcomes(company_id, customer_key, created_at DESC);

DROP TRIGGER IF EXISTS trg_beauty_crm_outcomes_stamp ON beauty_crm_outcomes;
CREATE TRIGGER trg_beauty_crm_outcomes_stamp
  BEFORE INSERT ON beauty_crm_outcomes
  FOR EACH ROW
  EXECUTE FUNCTION beauty_crm_stamp_author();

-- O contato referenciado precisa ser da mesma empresa
CREATE OR REPLACE FUNCTION beauty_crm_outcomes_check_contact()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.contact_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM beauty_crm_contacts WHERE id = NEW.contact_id AND company_id = NEW.company_id
  ) THEN
    RAISE EXCEPTION 'CONTATO_INVALIDO';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_beauty_crm_outcomes_check_contact ON beauty_crm_outcomes;
CREATE TRIGGER trg_beauty_crm_outcomes_check_contact
  BEFORE INSERT ON beauty_crm_outcomes
  FOR EACH ROW
  EXECUTE FUNCTION beauty_crm_outcomes_check_contact();

-- -------------------------------------------------------------------------
-- 3. OBSERVAÇÕES SOBRE O CLIENTE
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS beauty_crm_notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  customer_key TEXT NOT NULL,
  customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
  customer_name TEXT NOT NULL,
  customer_phone TEXT,
  note TEXT NOT NULL CHECK (char_length(btrim(note)) BETWEEN 1 AND 1000),
  -- Preenchidos pelo trigger
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_by_label TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_beauty_crm_notes_customer
  ON beauty_crm_notes(company_id, customer_key, created_at DESC);

DROP TRIGGER IF EXISTS trg_beauty_crm_notes_stamp ON beauty_crm_notes;
CREATE TRIGGER trg_beauty_crm_notes_stamp
  BEFORE INSERT ON beauty_crm_notes
  FOR EACH ROW
  EXECUTE FUNCTION beauty_crm_stamp_author();

-- -------------------------------------------------------------------------
-- 4. ROW LEVEL SECURITY (RLS)
-- -------------------------------------------------------------------------
ALTER TABLE beauty_crm_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE beauty_crm_settings_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE beauty_crm_outcomes ENABLE ROW LEVEL SECURITY;
ALTER TABLE beauty_crm_notes ENABLE ROW LEVEL SECURITY;

-- Mensagens: todos da empresa leem; só master/admin criam ou alteram; ninguém apaga
DROP POLICY IF EXISTS "beauty_crm_settings_select_policy" ON beauty_crm_settings;
CREATE POLICY "beauty_crm_settings_select_policy" ON beauty_crm_settings
  FOR SELECT USING (has_company_access(auth.uid(), company_id));

DROP POLICY IF EXISTS "beauty_crm_settings_insert_policy" ON beauty_crm_settings;
CREATE POLICY "beauty_crm_settings_insert_policy" ON beauty_crm_settings
  FOR INSERT WITH CHECK (has_company_role(auth.uid(), company_id, ARRAY['master', 'admin']));

DROP POLICY IF EXISTS "beauty_crm_settings_update_policy" ON beauty_crm_settings;
CREATE POLICY "beauty_crm_settings_update_policy" ON beauty_crm_settings
  FOR UPDATE USING (has_company_role(auth.uid(), company_id, ARRAY['master', 'admin']))
  WITH CHECK (has_company_role(auth.uid(), company_id, ARRAY['master', 'admin']));

-- Histórico das mensagens: só leitura
DROP POLICY IF EXISTS "beauty_crm_settings_history_select_policy" ON beauty_crm_settings_history;
CREATE POLICY "beauty_crm_settings_history_select_policy" ON beauty_crm_settings_history
  FOR SELECT USING (has_company_access(auth.uid(), company_id));

-- Resultados e observações: consulta e inclusão; sem UPDATE/DELETE (imutáveis)
DROP POLICY IF EXISTS "beauty_crm_outcomes_select_policy" ON beauty_crm_outcomes;
CREATE POLICY "beauty_crm_outcomes_select_policy" ON beauty_crm_outcomes
  FOR SELECT USING (has_company_access(auth.uid(), company_id));

DROP POLICY IF EXISTS "beauty_crm_outcomes_insert_policy" ON beauty_crm_outcomes;
CREATE POLICY "beauty_crm_outcomes_insert_policy" ON beauty_crm_outcomes
  FOR INSERT WITH CHECK (has_company_access(auth.uid(), company_id));

DROP POLICY IF EXISTS "beauty_crm_notes_select_policy" ON beauty_crm_notes;
CREATE POLICY "beauty_crm_notes_select_policy" ON beauty_crm_notes
  FOR SELECT USING (has_company_access(auth.uid(), company_id));

DROP POLICY IF EXISTS "beauty_crm_notes_insert_policy" ON beauty_crm_notes;
CREATE POLICY "beauty_crm_notes_insert_policy" ON beauty_crm_notes
  FOR INSERT WITH CHECK (has_company_access(auth.uid(), company_id));
