-- Competência padrão do modelo de serviço:
--   'current'  = mês da emissão (data de hoje)
--   'previous' = mês anterior (último dia do mês anterior), para serviços
--                recorrentes faturados no mês seguinte ao da prestação.
ALTER TABLE service_templates
  ADD COLUMN IF NOT EXISTS competence_mode VARCHAR(10) NOT NULL DEFAULT 'current';

ALTER TABLE service_templates DROP CONSTRAINT IF EXISTS service_templates_competence_mode_check;
ALTER TABLE service_templates
  ADD CONSTRAINT service_templates_competence_mode_check
  CHECK (competence_mode IN ('current', 'previous'));
