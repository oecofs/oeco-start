-- =========================================================================
-- Oeco Start — Migration 051: códigos de IBS/CBS no modelo de serviço
-- Sugeridos pelo Anexo VIII (correlação item LC 116 x NBS x cIndOp x cClassTrib).
-- Para Simples/MEI o grupo IBSCBS só passa a ser obrigatório em 2027; até lá
-- os códigos ficam guardados no modelo e não são enviados na DPS.
-- =========================================================================
ALTER TABLE service_templates ADD COLUMN IF NOT EXISTS ibscbs_operation_code VARCHAR(6);
ALTER TABLE service_templates ADD COLUMN IF NOT EXISTS ibscbs_class_code VARCHAR(6);
