# Regras de conciliação + status "Conciliada" — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A transaction is "Conciliada" only with a complete category (or as an internal transfer), enforced in the database. Category suggestions come only from company-defined bank rules, managed in a new "Regras" sub-tab of Transações, which also proposes rules learned from history.

**Architecture:** Part 1 is a Postgres trigger on `transactions` (plus one on `categories`) that computes `is_reconciled`, a one-off backfill that skips closed months, and a pure TS mirror `isReconciled()` for optimistic UI. Part 2 is a `bank_rules` table with RLS, a pure matching and suggestion module `src/lib/bankRules.ts`, and two new client components wired into `src/app/transactions/page.tsx`.

**Tech Stack:** Next.js 14 App Router (client components), Tailwind, Supabase (Postgres + RLS), Vitest (`npm test`).

**Spec:** `docs/superpowers/specs/2026-12-12-regras-conciliacao-design.md`

## Global Constraints

- All user-facing copy in Brazilian Portuguese.
- Migrations are idempotent, run by hand in Supabase SQL Editor, numbered `056_…` and `057_…`, and use the header style of `053_payable_payments.sql`.
- New tables: RLS `has_company_access(auth.uid(), company_id)` for ALL operations, `WITH CHECK` the same.
- Closed month = a row exists in `bank_account_monthly_closures` with the same `company_id`, `bank_account_id` and `month_ref`. Backfill and the category trigger never touch those transactions.
- Confidence: text exact = 85, contains = 70; value exact +10, range +5, any +0; max 99.
- History → rule suggestion needs ≥ 3 occurrences.
- Suggestions are never applied without a click.
- Modals follow `.agents/rules/mobile_modals.md`; use `@/components/ui/Modal`.
- Never read `.env.local`.
- Work on branch `feature/regras-conciliacao`, created from `feature/beauty`, because `transactions/page.tsx` depends on migration 053, which only exists there. The uncommitted changes in `CustomersManager.tsx` and `SuppliersManager.tsx` are not ours: never stage them.

## Review Focus

1. Descriptions that differ only in case, accents or repeated spaces ("Cemig  Distribuição" vs "CEMIG DISTRIBUICAO") must match an exact rule. Test in Task 3.
2. A transaction with only a parent category must never get a suggestion that swaps it to another parent's subcategory. Test in Task 3.
3. A zero amount or an internal transfer gets no suggestion. Test in Task 3.
4. A range typed backwards (min > max), a negative value, or rule text shorter than 3 characters is refused by the form, and also by the DB `CHECK` for min/max. Covered in Tasks 5 and 6.
5. A rule pointing to another company's category is refused by the DB, even if sent directly through the API. Manual SQL check in Task 5.

---

### Task 1: Pure `isReconciled` rule

**Files:**
- Create: `src/lib/reconciliation.ts`
- Test: `src/lib/__tests__/reconciliation.test.ts`

**Interfaces:**
- Produces: `export type CategoryNode = { id: string; parent_id: string | null }` and `export function isReconciled(trx: { category_id: string | null; is_internal_transfer?: boolean | null }, categories: CategoryNode[]): boolean`

- [ ] **Step 0: Branch and spec commit**

```bash
git switch -c feature/regras-conciliacao
git add docs/superpowers/specs/2026-12-12-regras-conciliacao-design.md docs/superpowers/plans/2026-12-12-regras-conciliacao.md
git commit -m "docs(conciliacao): desenho e plano das regras de conciliacao"
```

- [ ] **Step 1: Write failing tests**

Fixture: `Aluguel` (id `a`, parent null) with child `Sala` (id `s`, parent `a`); `Tarifas` (id `t`, parent null, no children).

```ts
it("sem categoria → pendente", () => expect(isReconciled({ category_id: null }, cats)).toBe(false));
it("categoria-pai com filhas → pendente", () => expect(isReconciled({ category_id: "a" }, cats)).toBe(false));
it("subcategoria → conciliada", () => expect(isReconciled({ category_id: "s" }, cats)).toBe(true));
it("categoria sem filhas → conciliada", () => expect(isReconciled({ category_id: "t" }, cats)).toBe(true));
it("transferência sem categoria → conciliada", () => expect(isReconciled({ category_id: null, is_internal_transfer: true }, cats)).toBe(true));
it("categoria desconhecida → pendente", () => expect(isReconciled({ category_id: "zz" }, cats)).toBe(false));
```

- [ ] **Step 2:** Run `npm test -- reconciliation`. Expected: FAIL (module not found).
- [ ] **Step 3:** Implement `isReconciled`. The category must exist in the list, and no category may have it as `parent_id`.
- [ ] **Step 4:** Run `npm test -- reconciliation`. Expected: 6 passed.
- [ ] **Step 5:** Commit: `feat(conciliacao): regra pura de transacao conciliada`.

---

### Task 2: Migration 056 — status computed in the database

**Files:**
- Create: `supabase/migrations/056_reconciled_status_rule.sql`

**Interfaces:**
- Produces: SQL function `transaction_is_reconciled(p_category_id UUID, p_is_transfer BOOLEAN) RETURNS BOOLEAN` (STABLE). It returns `COALESCE(p_is_transfer,false) OR (p_category_id IS NOT NULL AND EXISTS(category id = p_category_id) AND NOT EXISTS(category with parent_id = p_category_id))`.

- [ ] **Step 1: Write the migration** with three sections:
  1. The function above.
  2. Trigger `trg_transactions_reconciled`, `BEFORE INSERT OR UPDATE ON transactions`. On INSERT, or when `category_id`, `is_internal_transfer` or `is_reconciled` is `IS DISTINCT FROM` OLD, it sets `NEW.is_reconciled := transaction_is_reconciled(NEW.category_id, NEW.is_internal_transfer)`. Watching `is_reconciled` too means a client or route that tries to set it is overridden.
  3. Trigger `trg_categories_reconcile_children`, `AFTER INSERT OR DELETE OR UPDATE OF parent_id ON categories`. For each affected parent (`NEW.parent_id`, `OLD.parent_id`, whichever are non-null) it runs `UPDATE transactions SET is_reconciled = transaction_is_reconciled(category_id, is_internal_transfer) WHERE category_id = <parent> AND NOT EXISTS (closure for same company_id, bank_account_id, month_ref)`.
  4. Backfill: the same `UPDATE` over all transactions with the same closed-month exclusion, and `WHERE is_reconciled IS DISTINCT FROM <computed>` so unchanged rows are not touched.
- [ ] **Step 2: Manual check script.** Append a commented `-- TESTE MANUAL` block to the file. In a `BEGIN … ROLLBACK`, it inserts a transaction with a parent-with-children category (expect `false`), updates it to the subcategory (expect `true`), sets `is_internal_transfer = true, category_id = null` (expect `true`), and sets `is_reconciled = true` on one with no category (expect `false`).
- [ ] **Step 3: Ask the owner to run the migration and the test block in Supabase.** The memory says migrations are run by hand. Expected: every `SELECT` in the test block shows the expected value.
- [ ] **Step 4:** Commit: `feat(conciliacao): status conciliada calculado no banco (056)`.

---

### Task 3: `bankRules.ts` — matching, confidence, suggestions for transactions

**Files:**
- Create: `src/lib/bankRules.ts`
- Test: `src/lib/__tests__/bankRules.test.ts`

**Interfaces:**
- Consumes: `CategoryNode` from Task 1 (export `RuleCategory = CategoryNode & { name: string; type: "income" | "expense"; cost_center?: string | null }`).
- Produces:

```ts
export type BankRule = {
  id: string; direction: "income" | "expense";
  text_mode: "exact" | "contains"; text: string;
  amount_mode: "any" | "exact" | "range"; amount_min: number | null; amount_max: number | null;
  category_id: string; cost_center: string | null;
  status: "active" | "paused" | "ignored"; created_at: string;
};
export type SuggestionResult = { // same shape as categorizer's today, so the UI is unchanged
  transactionId: string; categoryId: string; categoryName: string;
  subcategoryId?: string | null; subcategoryName?: string | null;
  costCenter?: string | null; confidence: number; reason: string; ruleId: string;
};
export function normalizeRuleText(s: string): string;            // lowercase, NFD + strip diacritics, collapse whitespace, trim
export function ruleConfidence(r: Pick<BankRule,"text_mode"|"amount_mode">): number;
export function ruleMatches(r: BankRule, trx: { description: string; amount: number }): boolean;
export function buildRuleSuggestions(
  trxs: Array<{ id: string; description: string; amount: number; category_id: string | null; is_reconciled: boolean; is_internal_transfer: boolean }>,
  rules: BankRule[], categories: RuleCategory[]
): Map<string, SuggestionResult>;
```

- [ ] **Step 1: Write failing tests** (one `it` each):
  - `ruleConfidence` gives the 6 values in the spec table (95/90/85/80/75/70).
  - `normalizeRuleText("  Cemig   Distribuição ")` → `"cemig distribuicao"`.
  - An exact rule `"CEMIG DISTRIBUICAO"` matches `"cemig  distribuição"` and does not match `"CEMIG DISTRIBUICAO SA"`.
  - A contains rule `"ifood"` matches `"PIX IFOOD.COM 1234"`.
  - Direction: an expense rule does not match `amount: 50`; an income rule does not match `amount: -50`; nothing matches `amount: 0`.
  - Amount exact 1500 matches -1500.00 and not -1500.02. Range 100–200 matches -100 and -200 and not -200.01.
  - `buildRuleSuggestions`:
    - a paused or ignored rule gives no suggestion;
    - a transfer or reconciled transaction gives none;
    - with two matching rules, the higher confidence wins, and on a tie the newer `created_at` wins;
    - a trx with category `a` (parent) gets a suggestion from a rule pointing at `s` (child of `a`) and none from a rule pointing at a child of another parent;
    - a suggestion from a rule on subcategory `s` has `categoryId: "s"`, `categoryName: "Aluguel"`, `subcategoryName: "Sala"`;
    - `reason` is `Regra: contém "cemig" · 80%`, or `exato` for exact rules.
- [ ] **Step 2:** Run `npm test -- bankRules`. Expected: FAIL.
- [ ] **Step 3:** Implement. Direction comes from the sign of `amount` (>0 income, <0 expense, 0 none). Amounts are compared with `Math.abs`, with a tolerance of 0.005. `contains` uses `normalize(desc).includes(normalize(text))`.
- [ ] **Step 4:** Run `npm test -- bankRules`. Expected: all pass.
- [ ] **Step 5:** Commit: `feat(regras): motor de regras de conciliacao`.

---

### Task 4: Rule suggestions learned from history

**Files:**
- Modify: `src/lib/bankRules.ts`, `src/lib/categorizer.ts` (keep only `cleanBankDescription` and its `BANK_NOISE_TERMS`; delete everything else once Task 7 removes the last caller. In this task only import it.)
- Test: `src/lib/__tests__/bankRules.test.ts`

**Interfaces:**
- Produces:

```ts
export type HistoryRow = { description: string; amount: number; category_id: string | null; cost_center: string | null; is_reconciled: boolean; is_internal_transfer?: boolean | null };
export type SuggestedRule = Omit<BankRule, "id" | "status" | "created_at"> & { occurrences: number; key: string };
export function suggestRulesFromHistory(
  history: HistoryRow[],
  rules: BankRule[]
): SuggestedRule[]; // sorted by occurrences desc
```

- [ ] **Step 1: Write failing tests:**
  - 3× `"PIX JOAO 12/03"`, `"PIX JOAO 15/04"`, `"PIX JOAO 20/05"` → expense, category `s` → one suggestion, `text_mode: "contains"`, `text: "pix joao"`, `occurrences: 3`.
  - 3× identical `"ALUGUEL SALA"` → `text_mode: "exact"`.
  - Only 2 occurrences → no suggestion.
  - Unreconciled rows or transfers are ignored.
  - Amounts all −2500 → `amount_mode: "exact"`, min = max = 2500. Amounts 180, 250, 260 (max/min ≤ 1.5) → `range`, min = 162 (180 × 0.9, floor), max = 286 (260 × 1.1, ceil). Amounts 100 and 400 → `any`, nulls.
  - An existing rule (any status) with the same direction and the same normalized text → no suggestion.
  - Descriptions whose longest common substring, trimmed, is < 4 chars → no suggestion.
  - `cost_center` = the most frequent non-null value in the group.
- [ ] **Step 2:** Run `npm test -- bankRules`. Expected: new tests FAIL.
- [ ] **Step 3:** Implement. Group key = direction + `category_id` + `cleanBankDescription(description)`. Text: if all normalized descriptions are equal → exact; else the longest common substring of the normalized descriptions, trimmed. Rounding: min = `Math.floor(min*0.9)`, max = `Math.ceil(max*1.1)`.
- [ ] **Step 4:** Run `npm test`. Expected: all pass.
- [ ] **Step 5:** Commit: `feat(regras): sugestao de regras pelo historico`.

---

### Task 5: Migration 057 — `bank_rules` table

**Files:**
- Create: `supabase/migrations/057_bank_rules.sql`

- [ ] **Step 1: Write the migration.** Columns exactly as in the `BankRule` type, plus:
  - `company_id UUID NOT NULL REFERENCES companies ON DELETE CASCADE`;
  - `category_id UUID NOT NULL REFERENCES categories ON DELETE CASCADE`;
  - `created_by UUID DEFAULT auth.uid()`, `updated_at TIMESTAMPTZ DEFAULT now()`.

  CHECKs:
  - the enums;
  - `length(trim(text)) >= 3`;
  - `amount_mode='any'` ⇒ both amounts null; `exact` ⇒ min = max > 0; `range` ⇒ 0 < min ≤ max.

  Also:
  - index on `company_id`;
  - RLS policy `bank_rules_company_access` (pattern of 053);
  - trigger `bank_rules_check_category`, BEFORE INSERT/UPDATE, SECURITY DEFINER, `search_path = public`. It raises `CATEGORIA_DE_OUTRA_EMPRESA` unless `categories.company_id = NEW.company_id`, and sets `updated_at = now()`.
- [ ] **Step 2: Manual test block** (commented, `BEGIN … ROLLBACK`):
  - insert a valid rule → ok;
  - range 200–100 → fails on the CHECK;
  - category of another company → fails with `CATEGORIA_DE_OUTRA_EMPRESA`.
- [ ] **Step 3:** Owner runs it in Supabase. Expected: the outcomes above.
- [ ] **Step 4:** Commit: `feat(regras): tabela bank_rules com RLS (057)`.

---

### Task 6: Rules sub-tab and rule form

**Files:**
- Create: `src/components/BankRulesTab.tsx`, `src/components/BankRuleModal.tsx`

**Interfaces:**
- Consumes: `BankRule`, `SuggestedRule`, `ruleConfidence`, `ruleMatches`, `suggestRulesFromHistory` (Tasks 3–4).
- Produces:
  - `BankRulesTab` props: `{ companyId: string; rules: BankRule[]; categories: RuleCategory[]; costCenters: { id: string; name: string }[]; history: HistoryRow[]; pendingTransactions: { description: string; amount: number }[]; onChanged: () => void }`.
  - `BankRuleModal` props: `{ isOpen; onClose; companyId; initial?: Partial<BankRule> | null; categories; costCenters; pendingTransactions; onSaved: () => void }`.

- [ ] **Step 1: `BankRuleModal`** on `@/components/ui/Modal`. Fields:
  - direction (Entrada/Saída);
  - text mode + text;
  - value mode + value(s);
  - category (only `type === direction`, parents) → subcategory (children of the chosen parent; required when the parent has children);
  - cost center (select from `costCenters`, optional).

  Live preview line: `Essa regra serve para N transações pendentes deste mês · confiança X%`.

  Validation, with messages in Portuguese, shown before save:
  - text ≥ 3 chars;
  - values > 0;
  - range min ≤ max;
  - subcategory chosen when it exists.

  Saving does an insert or update on `bank_rules`, with `category_id` = the subcategory if chosen, else the parent. Inputs use `text-base sm:text-sm`.
- [ ] **Step 2: `BankRulesTab`.**
  - Section "Regras sugeridas (N)": cards with direction · text · value · → Category / Subcategory · confidence · "visto Nx", and the buttons **Ignorar** (insert the rule with `status: 'ignored'`) and **Criar regra** (opens the modal pre-filled).
  - Section "Minhas regras (N)" with **+ Nova regra**: a table on `md+` and cards below that, listing active and paused rules (ignored ones are hidden). Row menu: Editar, Pausar/Reativar, Excluir (with `confirm()`).
- [ ] **Step 3:** Run `npx tsc --noEmit`. Expected: no errors in the new files.
- [ ] **Step 4:** Commit: `feat(regras): subaba de regras e formulario`.

---

### Task 7: Wire everything into the Transações page

**Files:**
- Modify: `src/app/transactions/page.tsx` (imports 12-16, load 196-212, suggestions 270-279, handlers 474-622 and 640-660, 770-780, header ~975, badge ~1606, CSV ~873)
- Modify: `src/lib/reports/diagnostics.ts:148`
- Modify: `src/lib/categorizer.ts` (delete everything except `cleanBankDescription` + `BANK_NOISE_TERMS`)

- [ ] **Step 1: Part 1 on the page:**
  - Every place that writes `is_reconciled` stops sending it to Supabase. These are: accept single, bulk apply, category change, transfer toggle, link receivable, link payable.
  - Optimistic state uses `isReconciled({ ...t, ...changes }, categories)` instead.
  - Transfer toggle no longer forces `false`.
  - Badge and CSV export read `trx.is_reconciled`, which now includes transfers.
  - `diagnostics.ts:148` stays as is, since the DB field is now correct. Check that it compiles.
- [ ] **Step 2: Suggestions:**
  - Load `bank_rules` (`.eq("company_id", …)`) into `rules` state inside `fetchTransactions`.
  - Change the history query to `.eq("is_reconciled", true)`, add `is_internal_transfer` to the select, and use `.limit(2000)`.
  - Replace `generateBulkSuggestions(...)` with `buildRuleSuggestions(transactions, rules, categories)`.
  - Banner copy: `Categorias e centros de custo sugeridos pelas suas regras.`
  - Accept handlers save `category_id: sugg.categoryId` and `cost_center`.
- [ ] **Step 3: Tabs.**
  - Under the header: two tab buttons, **Transações** and **Regras**.
  - The active one comes from `searchParams.get("aba") === "regras"` and is switched with `router.replace` (`useRouter` from `next/navigation`), keeping other params.
  - The Regras tab renders `BankRulesTab`, and `onChanged` re-fetches the rules.
  - The Transações tab renders everything that exists today, unchanged.
- [ ] **Step 4:** Trim `categorizer.ts`. Run `npx tsc --noEmit && npm test && npm run build`. Expected: all green.
- [ ] **Step 5: Browser check** (dev server, test company, after the owner ran 056 and 057):
  - choosing only a parent category with children → badge "Pendente"; choosing the subcategory → "Conciliada";
  - marking as transfer → "Conciliada";
  - creating a rule in Regras → the banner in Transações shows the suggestion, and accepting it fills the category;
  - mobile width 375px: tabs, rule cards and modal footer are visible.
- [ ] **Step 6:** Commit: `feat(conciliacao): regras na tela de transacoes e status corrigido`.

---

### Task 8: Security review and branch wrap-up

- [ ] **Step 1:** Run `/security-review` on the branch (required by CLAUDE.md). Focus: RLS on `bank_rules`, the cross-company category trigger, and the fact that triggers 056 run as invoker and cannot touch another company's rows.
- [ ] **Step 2:** Fix any confirmed finding, then rerun `npm test && npm run build`.
- [ ] **Step 3:** Use superpowers:finishing-a-development-branch.
