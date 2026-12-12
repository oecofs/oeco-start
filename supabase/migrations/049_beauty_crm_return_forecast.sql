-- =========================================================================
-- Oeco Start — Migration 049: CRM — Retorno previsto por serviço
-- =========================================================================
-- Rodar inteira no Supabase Dashboard → SQL Editor. É idempotente.
--
--   • beauty_services.return_mode        → 'auto' | 'fixed' | 'off'
--       auto  = só acompanha clientes com ritmo próprio (3+ vezes, intervalos regulares)
--       fixed = usa o ritmo do cliente quando existir; senão o ciclo do salão
--       off   = nunca cobra retorno (noiva, evento, adicionais...)
--   • beauty_services.return_cycle_days  → ciclo do salão em dias (usado no modo 'fixed')
--   • beauty_crm_settings.template_return → mensagem do WhatsApp para retorno
--     (vazio = usa a mensagem padrão do sistema) + histórico
--   • beauty_crm_contacts.reason ganha o motivo 'return'
-- =========================================================================

-- -------------------------------------------------------------------------
-- 1. CICLO DE RETORNO NO SERVIÇO
-- -------------------------------------------------------------------------
ALTER TABLE beauty_services
  ADD COLUMN IF NOT EXISTS return_mode TEXT NOT NULL DEFAULT 'auto',
  ADD COLUMN IF NOT EXISTS return_cycle_days INTEGER;

ALTER TABLE beauty_services DROP CONSTRAINT IF EXISTS beauty_services_return_mode_check;
ALTER TABLE beauty_services
  ADD CONSTRAINT beauty_services_return_mode_check
  CHECK (return_mode IN ('auto', 'fixed', 'off'));

ALTER TABLE beauty_services DROP CONSTRAINT IF EXISTS beauty_services_return_cycle_check;
ALTER TABLE beauty_services
  ADD CONSTRAINT beauty_services_return_cycle_check
  CHECK (
    (return_mode = 'fixed' AND return_cycle_days BETWEEN 1 AND 730)
    OR (return_mode <> 'fixed' AND return_cycle_days IS NULL)
  );

-- -------------------------------------------------------------------------
-- 2. MENSAGEM DE RETORNO (por empresa) + HISTÓRICO
-- -------------------------------------------------------------------------
ALTER TABLE beauty_crm_settings ADD COLUMN IF NOT EXISTS template_return TEXT;
ALTER TABLE beauty_crm_settings_history ADD COLUMN IF NOT EXISTS template_return TEXT;

CREATE OR REPLACE FUNCTION beauty_crm_settings_log()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO beauty_crm_settings_history
    (company_id, template_at_risk, template_vip, template_return, changed_by, changed_by_label, changed_at)
  VALUES
    (NEW.company_id, NEW.template_at_risk, NEW.template_vip, NEW.template_return,
     NEW.updated_by, NEW.updated_by_label, NEW.updated_at);
  RETURN NEW;
END;
$$;

-- -------------------------------------------------------------------------
-- 3. NOVO MOTIVO DE CONTATO: 'return' (retorno previsto)
-- -------------------------------------------------------------------------
-- Remove a regra antiga do motivo (o nome foi gerado automaticamente na 045)
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    WHERE rel.relname = 'beauty_crm_contacts'
      AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) ILIKE '%reason%'
  LOOP
    EXECUTE format('ALTER TABLE beauty_crm_contacts DROP CONSTRAINT %I', r.conname);
  END LOOP;
END;
$$;

ALTER TABLE beauty_crm_contacts
  ADD CONSTRAINT beauty_crm_contacts_reason_check
  CHECK (reason IN ('at_risk', 'vip', 'return', 'other'));
