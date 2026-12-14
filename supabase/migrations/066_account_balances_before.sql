-- =========================================================================
-- Oeco Start — Migration 066: Saldo de cada conta antes de uma data
-- =========================================================================
-- Rodar inteira no Supabase Dashboard → SQL Editor. É idempotente.
--
-- Usada na tela de Transações para mostrar o saldo inicial do dia/período.
-- Regra (a mesma de src/lib/ledger/closures.ts, usada no Dashboard):
--   saldo = saldo inicial da conta + soma das transações com data < p_date
--
-- Segurança:
--   • SECURITY INVOKER (padrão): roda com as permissões de quem chama, então
--     o RLS de bank_accounts e transactions decide o que entra na soma.
--     Uma empresa nunca soma contas de outra.
-- =========================================================================

CREATE OR REPLACE FUNCTION account_balances_before(
  p_company_id UUID,
  p_date DATE
) RETURNS TABLE (bank_account_id UUID, balance NUMERIC)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT b.id AS bank_account_id,
         COALESCE(b.initial_balance, 0) + COALESCE(SUM(t.amount), 0) AS balance
    FROM bank_accounts b
    LEFT JOIN transactions t
      ON t.bank_account_id = b.id
     AND t.date < p_date
   WHERE b.company_id = p_company_id
     AND b.is_active
   GROUP BY b.id, b.initial_balance;
$$;

REVOKE ALL ON FUNCTION account_balances_before(UUID, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION account_balances_before(UUID, DATE) TO authenticated;
