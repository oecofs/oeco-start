-- =========================================================================
-- Oeco Start — Migration 045: CRM de Retenção — Registro de Contatos
-- =========================================================================
-- Rodar inteira no Supabase Dashboard → SQL Editor. É idempotente.
--
-- Registro de auditoria: cada contato feito pelo CRM (ex.: WhatsApp) grava
-- quem fez e quando. Autor e data são carimbados pelo BANCO (trigger), não
-- pelo navegador. Não há permissão de UPDATE nem DELETE: o registro é imutável.
-- =========================================================================

-- 1. TABELA: contatos feitos com clientes
CREATE TABLE IF NOT EXISTS beauty_crm_contacts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,

  -- Identidade do cliente no CRM:
  --   'c:<customer_id>' (cliente cadastrado) | 'p:<telefone>' (avulso com telefone) | 'n:<nome>' (só nome)
  customer_key TEXT NOT NULL,
  customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
  customer_name TEXT NOT NULL,
  customer_phone TEXT,

  channel TEXT NOT NULL DEFAULT 'whatsapp' CHECK (channel IN ('whatsapp', 'phone', 'other')),
  reason TEXT NOT NULL DEFAULT 'other' CHECK (reason IN ('at_risk', 'vip', 'other')),
  message TEXT, -- texto enviado (como estava no momento do contato)

  -- Preenchidos pelo trigger abaixo (o que vier do navegador é ignorado)
  contacted_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  contacted_by_label TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_beauty_crm_contacts_company_date
  ON beauty_crm_contacts(company_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_beauty_crm_contacts_customer
  ON beauty_crm_contacts(company_id, customer_key, created_at DESC);

-- 2. TRIGGER: carimba autor e data no banco
CREATE OR REPLACE FUNCTION beauty_crm_contacts_stamp()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.contacted_by := auth.uid();
  NEW.contacted_by_label := COALESCE(
    NULLIF(auth.jwt() -> 'user_metadata' ->> 'full_name', ''),
    NULLIF(auth.jwt() -> 'user_metadata' ->> 'name', ''),
    auth.jwt() ->> 'email'
  );
  NEW.created_at := timezone('utc'::text, now());
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_beauty_crm_contacts_stamp ON beauty_crm_contacts;
CREATE TRIGGER trg_beauty_crm_contacts_stamp
  BEFORE INSERT ON beauty_crm_contacts
  FOR EACH ROW
  EXECUTE FUNCTION beauty_crm_contacts_stamp();

-- 3. ROW LEVEL SECURITY (RLS)
--    Só consulta e inclusão, sempre restritas às empresas do usuário.
--    Sem políticas de UPDATE/DELETE = ninguém altera nem apaga contatos pelo app.
ALTER TABLE beauty_crm_contacts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "beauty_crm_contacts_select_policy" ON beauty_crm_contacts;
CREATE POLICY "beauty_crm_contacts_select_policy" ON beauty_crm_contacts
  FOR SELECT USING (has_company_access(auth.uid(), company_id));

DROP POLICY IF EXISTS "beauty_crm_contacts_insert_policy" ON beauty_crm_contacts;
CREATE POLICY "beauty_crm_contacts_insert_policy" ON beauty_crm_contacts
  FOR INSERT WITH CHECK (has_company_access(auth.uid(), company_id));
