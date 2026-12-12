-- =========================================================================
-- Oeco Start — Migration 056: fecha políticas abertas a qualquer login
-- =========================================================================
-- Auditoria de 12/12/2026 encontrou, no banco de produção, políticas criadas
-- fora das migrations com USING (true) para o papel "authenticated" em:
--   receivables, transactions, bank_accounts, settings, categories,
--   cost_centers, receivable_transactions.
-- Como políticas permissivas se somam (OR), QUALQUER usuário logado, de
-- QUALQUER empresa, podia ler, criar, alterar e apagar esses dados de todas
-- as empresas. As tabelas (menos receivable_transactions) já têm a política
-- correta por empresa (has_company_access), então basta remover as abertas.
-- Nenhuma linha dessas tabelas está sem empresa (company_id IS NULL = 0).
-- Idempotente.
-- =========================================================================

DROP POLICY IF EXISTS "Authenticated can view receivables"   ON receivables;
DROP POLICY IF EXISTS "Authenticated can insert receivables" ON receivables;
DROP POLICY IF EXISTS "Authenticated can update receivables" ON receivables;
DROP POLICY IF EXISTS "Authenticated can delete receivables" ON receivables;

DROP POLICY IF EXISTS "Authenticated can view transactions"   ON transactions;
DROP POLICY IF EXISTS "Authenticated can insert transactions" ON transactions;
DROP POLICY IF EXISTS "Authenticated can update transactions" ON transactions;
DROP POLICY IF EXISTS "Authenticated can delete transactions" ON transactions;

DROP POLICY IF EXISTS "Authenticated can view settings"   ON settings;
DROP POLICY IF EXISTS "Authenticated can insert settings" ON settings;
DROP POLICY IF EXISTS "Authenticated can update settings" ON settings;
DROP POLICY IF EXISTS "Authenticated can delete settings" ON settings;

DROP POLICY IF EXISTS "Authenticated can view categories"   ON categories;
DROP POLICY IF EXISTS "Authenticated can insert categories" ON categories;
DROP POLICY IF EXISTS "Authenticated can update categories" ON categories;
DROP POLICY IF EXISTS "Authenticated can delete categories" ON categories;

DROP POLICY IF EXISTS "Authenticated can view cost_centers"   ON cost_centers;
DROP POLICY IF EXISTS "Authenticated can insert cost_centers" ON cost_centers;
DROP POLICY IF EXISTS "Authenticated can update cost_centers" ON cost_centers;
DROP POLICY IF EXISTS "Authenticated can delete cost_centers" ON cost_centers;

DROP POLICY IF EXISTS "Enable all for authenticated users" ON bank_accounts;

-- receivable_transactions não tem company_id: acesso segue o recebível ligado
DROP POLICY IF EXISTS "Enable all for authenticated users" ON receivable_transactions;
DROP POLICY IF EXISTS "receivable_transactions_company_access" ON receivable_transactions;
CREATE POLICY "receivable_transactions_company_access" ON receivable_transactions
  FOR ALL USING (
    EXISTS (
      SELECT 1 FROM receivables r
      WHERE r.id = receivable_transactions.receivable_id
        AND has_company_access(auth.uid(), r.company_id)
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM receivables r
      WHERE r.id = receivable_transactions.receivable_id
        AND has_company_access(auth.uid(), r.company_id)
    )
  );
