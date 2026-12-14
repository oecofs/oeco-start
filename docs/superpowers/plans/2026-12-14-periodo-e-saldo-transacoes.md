# Período e saldo na tela de Transações — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On the Transactions screen, let the user view a single day or a date range besides the month, and show the balance per account (summary cards plus an end-of-day balance row) so it can be compared with the bank statement.

**Architecture:**
- A Postgres function (`SECURITY INVOKER`, so RLS applies) returns each account's balance before a date.
- A pure TS module turns that opening balance plus the loaded transactions into per-account totals and end-of-day balances.
- `src/app/transactions/page.tsx` gains a period mode (URL `?de=&ate=`), fetches by date range with pagination, and renders the cards and the daily rows.

**Tech Stack:** Next.js 14 App Router (client component), Tailwind, Supabase (Postgres + RLS), Vitest (`npm test`).

**Spec:** `docs/superpowers/specs/2026-12-14-periodo-e-saldo-transacoes-design.md`

## Global Constraints

- All user-facing copy in Brazilian Portuguese.
- Migration `066_account_balances_before.sql`:
  - idempotent (`CREATE OR REPLACE`), header style of `059_bank_rules.sql`;
  - `SECURITY INVOKER`, `SET search_path = public`, `GRANT EXECUTE ... TO authenticated`;
  - it must be in the production DB before the code reaches `main`. Claude applies it only after the user says so in chat.
- Balance rule (same as `src/lib/ledger/closures.ts`): `initial_balance + sum(amount) of transactions with date < start`.
- Internal transfers count in the balance. Status, type, category and search filters never change balances; they only hide rows.
- "Finalizar conciliação" only in month mode.
- Mobile-first: inputs `text-base sm:text-sm`, touch targets ≥ 44px on mobile.
- Do not touch month-closure locking (separate project).

## Review Focus

1. **Period longer than 1,000 transactions:** every row is loaded (paginated) and the totals match the bank. Test: Task 3 `fetchAllTransactionsInRange` pages until a short page.
2. **Day with no transactions inside the period:** no balance row is invented for it; the next day's row carries the right balance. Test: Task 2 `skips days without movement`.
3. **`de` after `ate`, or an invalid date in the URL:** falls back to month mode, nothing breaks. Test: Task 2 `parsePeriodParams rejects inverted or invalid dates`.
4. **Period crossing months** (e.g. 25/11 to 05/12): receivables of both months load for link suggestions. Test: Task 2 `monthsInRange spans months and years`.
5. **Account whose `initial_balance_date` is after `de`:** the opening balance is `initial_balance` (no earlier transactions exist; confirmed in the DB: 0 rows). Covered by the rule; checked in Task 1's SQL check script.

---

### Task 1: Database function `account_balances_before`

**Files:**
- Create: `supabase/migrations/066_account_balances_before.sql`
- Create: `supabase/tests/account_balances_before_check.sql`

**Interfaces:**
- Produces: RPC `account_balances_before(p_company_id uuid, p_date date) returns table(bank_account_id uuid, balance numeric)`, one row per active account of the company. Called as `supabase.rpc("account_balances_before", { p_company_id, p_date })`.

- [ ] **Step 1: Write the check script.** `account_balances_before_check.sql` picks the active account with the most transactions and a date in the middle of its history. It returns `ok = true` when the function's balance equals `initial_balance + sum(amount) where date < that date`, computed directly. A second row checks a date before `initial_balance_date`: the expected balance is `initial_balance`.
- [ ] **Step 2: Write the migration.** Use `LANGUAGE sql STABLE`. `LEFT JOIN` the transactions so an account without movement returns `initial_balance`. Filter `bank_accounts.company_id = p_company_id AND is_active`.
- [ ] **Step 3: Ask the user in chat for permission to apply 066 to production** (project `snedfkllvhpzmawacskl`). Apply only on their yes.
- [ ] **Step 4: Run the check script with `execute_sql`.** Expected: every row `ok = true`.
- [ ] **Step 5: Commit**
  ```bash
  git add supabase/migrations/066_account_balances_before.sql supabase/tests/account_balances_before_check.sql
  git commit -m "feat(transacoes): funcao de saldo por conta antes de uma data (066)"
  ```

### Task 2: Pure period and balance logic

**Files:**
- Create: `src/lib/ledger/periodBalance.ts`
- Test: `src/lib/__tests__/periodBalance.test.ts`

**Interfaces:**
- Produces:
  - `type Period = { from: string; to: string }` (dates `YYYY-MM-DD`, inclusive).
  - `monthPeriod(monthRef: string): Period`: `"2026-02"` → `{from:"2026-02-01", to:"2026-02-28"}`.
  - `parsePeriodParams(de: string | null, ate: string | null): Period | null`: returns `null` when either is missing, invalid, or `de > ate`.
  - `monthsInRange(p: Period): string[]`: list of `YYYY-MM`.
  - `type BalanceTrx = { date: string; amount: number; bank_account_id: string | null }`
  - `type AccountBalance = { opening: number; income: number; expense: number; closing: number }` (`expense` is ≤ 0, as summed).
  - `computePeriodBalances(openings: Record<string, number>, trxs: BalanceTrx[]): { byAccount: Record<string, AccountBalance>; total: AccountBalance; endOfDay: Record<string, Record<string, number>> }`.
    - `endOfDay[accountId][date]` is the balance after the last transaction of that date.
    - Accounts in `openings` with no transactions get `opening = closing`.
    - Transactions whose account is not in `openings` are ignored.

- [ ] **Step 1: Write the failing tests:**
  - `monthPeriod handles February and leap years` (`2028-02` → to `2028-02-29`)
  - `parsePeriodParams accepts one day` (`de = ate`)
  - `parsePeriodParams rejects inverted or invalid dates` (`"2026-12-10","2026-12-01"` → null; `"2026-13-01"` → null; null input → null)
  - `monthsInRange spans months and years` (`2026-11-25..2027-01-05` → `["2026-11","2026-12","2027-01"]`)
  - `computes opening, income, expense and closing per account and total` (A opening 1000, +500, -200 → closing 1300; B opening 50, no trx → closing 50; total opening 1050, closing 1350)
  - `endOfDay accumulates across days in date order regardless of input order`
  - `skips days without movement` (trx on 01 and 03 only → keys `01` and `03` only)
  - `internal transfers count like any amount`
- [ ] **Step 2: Run** `npx vitest run src/lib/__tests__/periodBalance.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement** in `src/lib/ledger/periodBalance.ts`.
  - Validate dates with a `YYYY-MM-DD` regex plus a `Date` round-trip.
  - Sort a copy of `trxs` by `date` before accumulating.
  - Round sums to cents with `Math.round(x * 100) / 100` at each step, to avoid float drift.
- [ ] **Step 4: Run the tests.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(transacoes): calculo puro de periodo e saldo por conta`.

### Task 3: Period mode on the page (selector, URL, fetching)

**Files:**
- Create: `src/components/PeriodPicker.tsx`
- Modify: `src/app/transactions/page.tsx` (header around line 998; `fetchTransactions` lines 195–254; `switchTab` URL helper lines 73–79; export line 913)
- Test: `src/lib/__tests__/periodBalance.test.ts` (pagination helper)

**Interfaces:**
- Consumes: `Period`, `monthPeriod`, `parsePeriodParams`, `monthsInRange` from Task 2.
- Produces:
  - `PeriodPicker` component: `{ value: Period | null; onChange: (p: Period | null) => void }`.
    - `null` means month mode. The button "📅 Período" opens two `type="date"` inputs ("De", "Até") plus "Aplicar" and "Voltar ao mês".
    - While a period is active, the button shows `DD/MM/AAAA – DD/MM/AAAA` (one date if equal).
  - In `page.tsx`: `activePeriod: Period` (the custom period, or `monthPeriod(selectedMonth)`) and `isPeriodMode: boolean`.
  - In `periodBalance.ts`: `fetchAllTransactionsInRange<T>(fetchPage: (from: number, to: number) => Promise<T[]>, pageSize = 1000): Promise<T[]>`.

- [ ] **Step 1: Write the failing test** `fetchAllTransactionsInRange pages until a short page`. A fake `fetchPage` returns 1000, 1000, then 3 rows; assert 2003 rows and 3 calls.
- [ ] **Step 2: Run it.** Expected: FAIL.
- [ ] **Step 3: Implement `fetchAllTransactionsInRange`.** Run the test. Expected: PASS.
- [ ] **Step 4: Build `PeriodPicker`.** Follow `MonthSelector`'s look. Inputs use `text-base sm:text-sm`, buttons `min-h-[44px] sm:min-h-0`. "Aplicar" stays disabled while `de > ate` and shows the hint "A data inicial é depois da final".
- [ ] **Step 5: Wire it into the page.**
  - Read `de`/`ate` with `parsePeriodParams(searchParams.get("de"), searchParams.get("ate"))`.
  - Write them to the URL with the same `router.replace` pattern as `switchTab`. The pattern keeps `aba` and drops `de`/`ate` on "Voltar ao mês".
  - Render `PeriodPicker` next to `MonthSelector`, and hide `MonthSelector` while in period mode.
- [ ] **Step 6: Change `fetchTransactions`.**
  - The transactions query becomes `.gte("date", activePeriod.from).lte("date", activePeriod.to)` through `fetchAllTransactionsInRange` with `.range()`. Keep `.order("date", { ascending: false })`.
  - In both modes it uses dates (month mode = `monthPeriod`).
  - The month receivables query becomes `.in("month_ref", monthsInRange(activePeriod))`.
  - Add `activePeriod.from`/`to` to the dependency list.
- [ ] **Step 7: Export file name.**
  - Month mode: unchanged.
  - Period mode: `transacoes_conciliadas_${from}_a_${to}.csv`.
- [ ] **Step 8: Hide "Finalizar conciliação"** (the `allReconciled` block) when `isPeriodMode`.
- [ ] **Step 9: Verify.** `npx tsc --noEmit` and `npx vitest run` pass. In the browser (`next-dev`):
  - `/transactions?de=2026-12-01&ate=2026-12-01` lists only that day;
  - "Voltar ao mês" restores the month;
  - an inverted URL falls back to month mode.
- [ ] **Step 10: Commit** `feat(transacoes): ver transacoes por dia ou periodo`.

### Task 4: Balance cards and end-of-day rows

**Files:**
- Create: `src/components/PeriodBalanceCards.tsx`
- Modify: `src/app/transactions/page.tsx` (state and fetch; table body at line 1327; 11 columns)

**Interfaces:**
- Consumes:
  - `account_balances_before` (Task 1);
  - `computePeriodBalances`, `AccountBalance` (Task 2);
  - `activePeriod` (Task 3).
- Produces: `PeriodBalanceCards` component:
  - props `{ accounts: { id: string; name: string }[]; byAccount: Record<string, AccountBalance>; total: AccountBalance | null }`;
  - `total` is shown only when non-null.

- [ ] **Step 1: Load the opening balances.**
  - In `fetchTransactions`, call `supabase.rpc("account_balances_before", { p_company_id: selectedCompany.id, p_date: activePeriod.from })`.
  - Keep the result as `openings: Record<string, number>` in state.
  - On RPC error, set `openings` to `null`. The cards then show "Não foi possível calcular o saldo" instead of wrong numbers.
- [ ] **Step 2: Compute the balances.**
  - `useMemo` → `computePeriodBalances(openingsForSelected, transactions)`.
  - `openingsForSelected` keeps only `selectedAccountIds`. It uses the **unfiltered** `transactions`, not `filteredTransactions`.
- [ ] **Step 3: Build `PeriodBalanceCards`.**
  - One card per selected account: name, then four labelled values ("Saldo inicial", "Entradas", "Saídas", "Saldo final") formatted with the page's `formatCurrency`.
  - Grid `grid-cols-1 sm:grid-cols-2 lg:grid-cols-3`, white rounded cards like the existing ones.
  - A "Total" card appears when more than one account is selected.
  - Render the cards between the subtabs and the status filters, on the "transacoes" tab only.
- [ ] **Step 4: Add the end-of-day rows.**
  - Only when exactly one account is selected.
  - In the `filteredTransactions.map`, wrap each `<tr>` in a `Fragment`.
  - The list is newest-first, so put the balance row **before** the first visible row of each date: `<tr><td colSpan={11}>Saldo ao fim de DD/MM: R$ X</td></tr>`, with the value from `endOfDay[accountId][date]`.
  - Grey background, right-aligned value, full width on mobile.
  - The row still shows when filters hide some of that day's transactions. It shows only for dates that have at least one visible row.
- [ ] **Step 5: Verify in the browser.**
  - One account, month mode: the last day's balance equals the card's "Saldo final", and the first day's balance minus that day's movement equals "Saldo inicial".
  - Two accounts: per-account cards plus "Total", and no daily rows.
  - Mobile preset: cards stack, nothing overflows.
- [ ] **Step 6: Run** `npx tsc --noEmit`, `npx vitest run` and `npx next build`. Expected: all pass.
- [ ] **Step 7: Commit** `feat(transacoes): saldo por conta e saldo ao fim de cada dia`.

### Task 5: Review and publish

- [ ] **Step 1:** Run `/security-review`. Fix anything with confidence ≥ 8.
- [ ] **Step 2:** Push `feature/periodo-saldo-transacoes` and open the PR in Portuguese. The PR says:
  - migration 066 is already applied;
  - how it was checked.
- [ ] **Step 3:** Wait for the Vercel preview (`success`). Merge only after the user says so, then confirm the production deploy succeeded.
