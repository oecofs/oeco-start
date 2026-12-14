-- =========================================================================
-- Oeco Start — Migration 061: fecha leituras públicas abertas na 041
-- =========================================================================
-- A 041 abriu leitura para qualquer visitante (sem login) e para qualquer
-- usuário logado de outras empresas:
--   companies             -> nome e CNPJ de todas as empresas ativas
--   beauty_professionals  -> CPF/CNPJ, chave Pix, telefone dos profissionais
--   beauty_services       -> serviços de todos os salões
-- A página pública de agendamento não depende disso: ela lê pelas rotas
-- /api/public/schedule/* e pelas funções get_public_salon_catalog /
-- get_public_salon_day_agenda (SECURITY DEFINER), que devolvem só nome,
-- cor, horários e catálogo.
-- beauty_schedule_settings_public_read fica: só regras de abertura da agenda.
-- Idempotente.
-- =========================================================================

DROP POLICY IF EXISTS "companies_public_read" ON companies;
DROP POLICY IF EXISTS "beauty_professionals_public_read" ON beauty_professionals;
DROP POLICY IF EXISTS "beauty_services_public_read" ON beauty_services;
