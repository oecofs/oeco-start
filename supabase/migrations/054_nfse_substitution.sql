-- Substituição de NFS-e: a nota nova aponta para a nota que ela substitui.
-- Quando a substituta é autorizada, a Sefin cancela a original e o sistema
-- marca a original como cancelada, com o vínculo para a nova.
ALTER TABLE nfse_invoices
  ADD COLUMN IF NOT EXISTS replaces_invoice_id UUID REFERENCES nfse_invoices(id) ON DELETE SET NULL;
ALTER TABLE nfse_invoices
  ADD COLUMN IF NOT EXISTS replaced_by_invoice_id UUID REFERENCES nfse_invoices(id) ON DELETE SET NULL;
ALTER TABLE nfse_invoices
  ADD COLUMN IF NOT EXISTS substitution_reason TEXT;

CREATE INDEX IF NOT EXISTS idx_nfse_invoices_replaces ON nfse_invoices(replaces_invoice_id);
