-- Conferência da migration 066 (account_balances_before).
-- Rodar no SQL Editor depois da 066. Só lê; não altera nada.
-- Toda linha do resultado deve ter ok = true.

WITH conta AS (
  -- conta ativa com mais transações
  SELECT b.id, b.company_id, b.initial_balance, b.initial_balance_date
    FROM bank_accounts b
    JOIN transactions t ON t.bank_account_id = b.id
   WHERE b.is_active
   GROUP BY b.id
   ORDER BY count(*) DESC
   LIMIT 1
),
meio AS (
  -- uma data no meio do histórico dessa conta
  SELECT percentile_disc(0.5) WITHIN GROUP (ORDER BY t.date) AS d
    FROM transactions t JOIN conta c ON t.bank_account_id = c.id
),
casos AS (
  SELECT 'data no meio do historico' AS caso, (SELECT d FROM meio) AS d
  UNION ALL
  SELECT 'data antes do saldo inicial', (SELECT initial_balance_date - 1 FROM conta)
)
SELECT casos.caso,
       casos.d,
       f.balance AS pela_funcao,
       COALESCE(c.initial_balance, 0)
         + COALESCE((SELECT SUM(amount) FROM transactions t
                      WHERE t.bank_account_id = c.id AND t.date < casos.d), 0) AS soma_direta,
       f.balance = COALESCE(c.initial_balance, 0)
         + COALESCE((SELECT SUM(amount) FROM transactions t
                      WHERE t.bank_account_id = c.id AND t.date < casos.d), 0) AS ok
  FROM casos
  CROSS JOIN conta c
  JOIN LATERAL account_balances_before(c.company_id, casos.d) f
    ON f.bank_account_id = c.id;
