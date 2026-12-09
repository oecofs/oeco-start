-- =========================================================================
-- Oeco Start — Migration 050: NFS-e Padrão Nacional (Sefin Nacional / ADN)
-- Integração direta com a API do Sistema Nacional da NFS-e
-- (DPS assinada + mTLS com certificado A1) e remoção do provedor anterior.
-- =========================================================================

-- 1. CONFIGURAÇÃO FISCAL DA EMPRESA (dados do prestador)
ALTER TABLE company_fiscal_settings ADD COLUMN IF NOT EXISTS provider TEXT DEFAULT 'nacional';
ALTER TABLE company_fiscal_settings ADD COLUMN IF NOT EXISTS cnpj VARCHAR(14);
ALTER TABLE company_fiscal_settings ADD COLUMN IF NOT EXISTS city_ibge_code VARCHAR(7);
ALTER TABLE company_fiscal_settings ADD COLUMN IF NOT EXISTS city_name TEXT;
ALTER TABLE company_fiscal_settings ADD COLUMN IF NOT EXISTS city_state VARCHAR(2);
-- Alíquota efetiva total do Simples Nacional (%), exigida em pTotTribSN para ME/EPP
ALTER TABLE company_fiscal_settings ADD COLUMN IF NOT EXISTS simples_nacional_rate NUMERIC(5,2);
ALTER TABLE company_fiscal_settings ADD COLUMN IF NOT EXISTS dps_series VARCHAR(5) DEFAULT '1';
ALTER TABLE company_fiscal_settings ADD COLUMN IF NOT EXISTS dps_next_number BIGINT DEFAULT 1;
ALTER TABLE company_fiscal_settings ADD COLUMN IF NOT EXISTS certificate_subject TEXT;
ALTER TABLE company_fiscal_settings ADD COLUMN IF NOT EXISTS certificate_cnpj VARCHAR(14);

-- 2. CERTIFICADO A1 CRIPTOGRAFADO (AES-256-GCM, chave só no servidor)
-- RLS ativo e SEM policies: apenas a service role (rotas do servidor) lê/escreve.
CREATE TABLE IF NOT EXISTS company_fiscal_certificates (
  company_id UUID PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
  pfx_encrypted TEXT NOT NULL,
  password_encrypted TEXT NOT NULL,
  subject TEXT,
  cnpj VARCHAR(14),
  not_after TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);
ALTER TABLE company_fiscal_certificates ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON company_fiscal_certificates FROM anon, authenticated;

-- 3. MODELOS: códigos exigidos pelo leiaute nacional
-- cTribNac: 6 dígitos (item LC 116 + subitem + desdobro). Ex: 17.01 -> 170101
ALTER TABLE service_templates ADD COLUMN IF NOT EXISTS national_tax_code VARCHAR(6);
-- cNBS: Nomenclatura Brasileira de Serviços (9 dígitos)
ALTER TABLE service_templates ADD COLUMN IF NOT EXISTS nbs_code VARCHAR(9);

-- 4. NOTAS: identificação nacional (DPS / chave de acesso) e XMLs oficiais
-- Sem default no ADD: notas já existentes ficam com provider NULL (provedor anterior, legado)
ALTER TABLE nfse_invoices ADD COLUMN IF NOT EXISTS provider TEXT;
ALTER TABLE nfse_invoices ALTER COLUMN provider SET DEFAULT 'nacional';
ALTER TABLE nfse_invoices ADD COLUMN IF NOT EXISTS environment TEXT DEFAULT 'sandbox';
ALTER TABLE nfse_invoices ADD COLUMN IF NOT EXISTS access_key VARCHAR(50);
ALTER TABLE nfse_invoices ADD COLUMN IF NOT EXISTS dps_id VARCHAR(45);
ALTER TABLE nfse_invoices ADD COLUMN IF NOT EXISTS dps_series VARCHAR(5);
ALTER TABLE nfse_invoices ADD COLUMN IF NOT EXISTS dps_number BIGINT;
ALTER TABLE nfse_invoices ADD COLUMN IF NOT EXISTS national_tax_code VARCHAR(6);
ALTER TABLE nfse_invoices ADD COLUMN IF NOT EXISTS nbs_code VARCHAR(9);
ALTER TABLE nfse_invoices ADD COLUMN IF NOT EXISTS dps_xml TEXT;
ALTER TABLE nfse_invoices ADD COLUMN IF NOT EXISTS nfse_xml TEXT;
ALTER TABLE nfse_invoices ADD COLUMN IF NOT EXISTS cancel_event_xml TEXT;
ALTER TABLE nfse_invoices ADD COLUMN IF NOT EXISTS cancel_reason TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS uq_nfse_invoices_dps_id_env
  ON nfse_invoices(dps_id, environment) WHERE dps_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_nfse_invoices_access_key ON nfse_invoices(access_key);

-- 5. NUMERAÇÃO DA DPS (atômica por empresa; nunca reutiliza número)
CREATE OR REPLACE FUNCTION nfse_reserve_dps_number(p_company_id UUID)
RETURNS TABLE (series VARCHAR, number BIGINT)
LANGUAGE plpgsql
SECURITY INVOKER
AS $$
BEGIN
  RETURN QUERY
  UPDATE company_fiscal_settings s
     SET dps_next_number = COALESCE(s.dps_next_number, 1) + 1,
         updated_at = now()
   WHERE s.company_id = p_company_id
  RETURNING COALESCE(s.dps_series, '1')::VARCHAR, (s.dps_next_number - 1)::BIGINT;
END;
$$;

GRANT EXECUTE ON FUNCTION nfse_reserve_dps_number(UUID) TO authenticated;

-- 6. REMOÇÃO DO PROVEDOR ANTERIOR (credenciais e identificadores que não são mais usados)
DROP INDEX IF EXISTS idx_nfse_invoices_spedy_id;
ALTER TABLE nfse_invoices DROP COLUMN IF EXISTS spedy_id;
ALTER TABLE nfse_invoices DROP COLUMN IF EXISTS spedy_protocol;
ALTER TABLE company_fiscal_settings DROP COLUMN IF EXISTS spedy_company_id;
ALTER TABLE company_fiscal_settings DROP COLUMN IF EXISTS spedy_api_key;
