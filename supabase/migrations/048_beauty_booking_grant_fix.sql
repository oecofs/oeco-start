-- =========================================================================
-- Oeco Start — Migration 048: devolve a permissão do agendamento online
-- =========================================================================
-- A 047 limitou confirm_appointment_atomic ao service_role. Porém a rota
-- /api/public/schedule/confirm usa a chave pública (anon) quando a variável
-- SUPABASE_SERVICE_ROLE_KEY não está configurada no ambiente, e aí o
-- agendamento falha com "permission denied for function confirm_appointment_atomic".
-- Volta a permissão como era antes da 047. A função continua validando
-- serviço, profissional, conflito de horário e bloqueios.
-- =========================================================================

GRANT EXECUTE ON FUNCTION confirm_appointment_atomic(UUID, UUID, UUID, TIMESTAMPTZ, TEXT, TEXT, TEXT) TO anon, authenticated, service_role;
