# Lote e validade no Estoque (Etapa 1 do Módulo Clínica) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Inventory items can opt in to lot control: each item then holds several lots (number, expiry, quantity, cost), every movement points to a lot (default: earliest expiry with stock), item stock is always the sum of its lots, and a panel shows lots expiring in 30/60/90 days.

**Architecture:**
- Migration `070_inventory_lots.sql`: `inventory_items.track_lots`, table `inventory_lots`, `inventory_transactions.lot_id`, a trigger that keeps `current_stock` = sum of lots and refuses any other change to it, and two `SECURITY DEFINER` functions (`inventory_enable_lots`, `inventory_lot_movement`) that do each operation atomically.
- Pure TS module `src/lib/inventory/lots.ts` for lot suggestion (FEFO) and expiry bucketing, unit-tested with Vitest.
- UI: `ItemModal` gets the "Controlar lote e validade" switch, `MovementModal` asks for lot on entry and picks the lot on exit, new `ExpiryPanel` on the inventory page, Kardex and KPI read lots.

**Tech Stack:** Next.js 14 App Router (client components), Tailwind, Supabase (Postgres + RLS), Vitest (`npm test`).

**Spec:** `docs/superpowers/specs/2026-12-17-modulo-clinica-design.md` (section 7; section 12 step 1). Stages 2–5 get their own plans later.

## Global Constraints

- All user-facing copy in Brazilian Portuguese.
- Lot control is **opt-in per item** (`track_lots`, default `false`). Items with `track_lots = false` behave exactly as today, in the Estoque screens and in the Salão comanda. No change to `src/components/beauty/*` or `src/lib/beauty/*`.
- For `track_lots = true` items: `inventory_items.current_stock` must always equal `SUM(inventory_lots.quantity)`; it is changed only by the lot trigger.
- Every entry into a lot item requires lot number **and** expiry date. Every exit from a lot item names one lot.
- Default lot on exit: earliest expiry with quantity > 0 that is not expired; for "perda/descarte" expired lots are also eligible. The user can change it.
- Migration file `supabase/migrations/070_inventory_lots.sql`: idempotent (`IF NOT EXISTS`, `CREATE OR REPLACE`), header style of `059_bank_rules.sql`, functions with `SET search_path = public`, `GRANT EXECUTE ... TO authenticated`. Migrations run by hand in Supabase; Claude applies it only after the user says so in chat. It must be in production before this code reaches `main`. Assumes 067–069 (`feature/bloqueio-periodo`) reach `main` first.
- Every new table has `company_id` and RLS via `has_company_access(auth.uid(), company_id)`. Every `SECURITY DEFINER` function checks `has_company_access` for the item's company before doing anything.
- Modals follow `.agents/rules/mobile_modals.md` for anything this plan adds or changes inside them (inputs `text-base sm:text-sm`, touch targets ≥ 44px).
- Turning lot control **off** is not offered (not in spec).
- Turning it on puts the whole existing balance into **one** lot (spec allows "one or more"; my call to keep v1 simple — a new clinic's stock enters through purchases with lots anyway). Splitting an old balance into several lots is out of scope.
- Run `/security-review` before the PR.

## Review Focus

1. **Salão comanda or old code updating `current_stock` of a lot item directly:** must fail loudly with a Portuguese message, never desync stock. Test: Task 1 SQL check "update direto bloqueado".
2. **Exit larger than the chosen lot's balance:** refused with message naming the lot and its balance; nothing written. Test: Task 1 SQL check "saida maior que o lote".
3. **Entry with a lot number + expiry that already exists for the item:** adds to that lot instead of creating a duplicate. Test: Task 1 SQL check "entrada no mesmo lote soma".
4. **Turning lot control on for an item that already has stock:** the existing stock becomes one lot with the given number/expiry and the item's average cost; stock unchanged. Test: Task 1 SQL check "ligar lote com saldo".
5. **All lots expired or empty when registering consumption:** no default lot suggested; the user must pick, and the form says why. Test: Task 2 `suggestLot returns null when every lot is expired or empty`.

---

### Task 1: Database — lots table, guard trigger, atomic functions

**Files:**
- Create: `supabase/migrations/070_inventory_lots.sql`
- Create: `supabase/tests/inventory_lots_check.sql`

**Interfaces:**
- Produces (SQL):
  - `inventory_items.track_lots BOOLEAN NOT NULL DEFAULT false`
  - table `inventory_lots(id uuid pk, company_id uuid not null → companies on delete cascade, item_id uuid not null → inventory_items on delete cascade, lot_number text not null, expiration_date date not null, quantity numeric(12,3) not null default 0 check (quantity >= 0), unit_cost numeric(12,2) not null default 0, created_at timestamptz, updated_at timestamptz, unique (item_id, lot_number, expiration_date))`; indexes on `(company_id, expiration_date)` and `item_id`; RLS **SELECT only** for `has_company_access` (writes go only through the functions below).
  - `inventory_transactions.lot_id uuid references inventory_lots(id) on delete set null` + index.
  - `inventory_enable_lots(p_item_id uuid, p_lot_number text, p_expiration_date date) RETURNS void`
  - `inventory_lot_movement(p_item_id uuid, p_type text, p_quantity numeric, p_unit_cost numeric, p_lot_id uuid, p_lot_number text, p_expiration_date date, p_document_ref text, p_notes text, p_loss_reason text, p_payable_id uuid) RETURNS uuid` (the new `inventory_transactions.id`)

- [ ] **Step 1: Write the SQL check script `supabase/tests/inventory_lots_check.sql`**

Same shape as `supabase/tests/professional_role_check.sql` (BEGIN … ROLLBACK, fixtures for empresa A and empresa B, `set_config('request.jwt.claims', …)` to act as a user, each check raises `FALHOU: <nome>` on failure, ends with `SELECT 'TODOS OS TESTES PASSARAM'`). Checks, by name:
- `ligar lote com saldo`: item with `current_stock = 10`, `average_cost = 5` → `inventory_enable_lots(item, 'L1', '2027-03-01')` → one lot `L1` qty 10 cost 5; item `track_lots = true`, `current_stock = 10`.
- `ligar lote com saldo exige lote`: same with `p_lot_number = NULL` → raises.
- `entrada cria lote`: `inventory_lot_movement(item, 'in_purchase', 4, 8, NULL, 'L2', '2027-01-15', …)` → lot L2 qty 4 cost 8; item `current_stock = 14`; `average_cost = (10*5 + 4*8)/14` rounded to 2; `last_purchase_cost = 8`; transaction has `lot_id` = L2, `stock_before = 10`, `stock_after = 14`.
- `entrada no mesmo lote soma`: another `in_purchase` 2 into `'L2', '2027-01-15'` → still 2 lots, L2 qty 6.
- `entrada sem validade recusada`: `in_purchase` with `p_expiration_date = NULL` → raises.
- `saida baixa o lote`: `out_consumption` 3 with `p_lot_id` = L2 → L2 qty 3; item `current_stock` = sum; transaction `unit_cost` = item `average_cost`.
- `saida maior que o lote`: `out_consumption` 99 from L2 → raises with message containing `L2`; nothing changed.
- `saida sem lote recusada`: `out_consumption` with `p_lot_id = NULL` → raises.
- `lote de outro item recusado`: exit from item X naming a lot of item Y → raises.
- `update direto bloqueado`: `UPDATE inventory_items SET current_stock = 0` on the lot item → raises; on a non-lot item → works.
- `outra empresa recusada`: acting as a user of empresa B, both functions on empresa A's item → raise; `SELECT` on A's lots returns 0 rows.
- `escrita direta na tabela recusada`: as authenticated user of A, `INSERT INTO inventory_lots` → denied.

- [ ] **Step 2: Write migration `070_inventory_lots.sql`**

Contents, in this order:
1. Columns and table from Interfaces; RLS enabled; one `FOR SELECT` policy.
2. Guard trigger `trg_inventory_items_lot_guard` (`BEFORE UPDATE OF current_stock ON inventory_items`): if `OLD.track_lots` and `NEW.current_stock IS DISTINCT FROM OLD.current_stock` and `current_setting('app.inventory_lot_sync', true) IS DISTINCT FROM 'on'` → `RAISE EXCEPTION 'O item "%" controla lote e validade: registre a movimentação pelo Estoque escolhendo o lote.', OLD.name`.
3. Sync trigger `trg_inventory_lots_sync` (`AFTER INSERT OR UPDATE OR DELETE ON inventory_lots`): `PERFORM set_config('app.inventory_lot_sync','on',true)`, set the item's `current_stock` to `COALESCE(SUM(quantity),0)` of its lots, then `set_config(…,'off',true)`.
4. `inventory_enable_lots`: `SECURITY DEFINER`; load item `FOR UPDATE`; `has_company_access` check (else raise `Sem acesso a este item.`); if already `track_lots` → raise; if `current_stock > 0` and (lot number blank or expiry null) → raise `Informe lote e validade do saldo atual.`; set `track_lots = true`; if `current_stock > 0` insert one lot with that quantity and `unit_cost = average_cost`.
5. `inventory_lot_movement`: `SECURITY DEFINER`; load item `FOR UPDATE`; access check; item must have `track_lots` (else raise); `p_quantity > 0`.
   - `p_type IN ('in_purchase','in_adjustment','in_return')`: lot number and expiry required; upsert lot on `(item_id, lot_number, expiration_date)` adding quantity; lot `unit_cost` = weighted average of old and new on that lot. For `in_purchase` only: item `average_cost` = `(stock_before*average_cost + qty*p_unit_cost)/stock_after` (same formula as `src/app/inventory/page.tsx` `handleSaveMovement`) and `last_purchase_cost = p_unit_cost`. Other entry types use `p_unit_cost` only for the transaction row.
   - `p_type IN ('out_consumption','out_sale','out_loss','out_adjustment')`: `p_lot_id` required, lot must belong to the item, lock it `FOR UPDATE`; if `lot.quantity < p_quantity` → `RAISE EXCEPTION 'O lote % só tem % em estoque.', lot_number, quantity`; subtract. Transaction `unit_cost` = item `average_cost`.
   - Insert `inventory_transactions` with `company_id`, `item_id`, `type`, `quantity`, `unit_cost`, `total_cost` (rounded 2), `stock_before`, `stock_after` (read after the lot change), `lot_id`, `document_ref`, `notes`, `loss_reason`, `payable_id`, `created_by = auth.uid()`. Return its id.
   - Item `average_cost`/`last_purchase_cost` updates must not touch `current_stock` (the guard trigger only fires on `current_stock`).

- [ ] **Step 3: Ask the user to run the migration and then the check script in the Supabase SQL editor (or apply via the Supabase connector only if they say so in chat)**

Expected: migration runs without error; check script returns one row `TODOS OS TESTES PASSARAM`. Fix and repeat until it does.

- [ ] **Step 4: Commit**

```bash
git add supabase/migrations/070_inventory_lots.sql supabase/tests/inventory_lots_check.sql
git commit -m "feat(estoque): lotes com validade por item (070)"
```

---

### Task 2: Pure lot helpers + types

**Files:**
- Create: `src/lib/inventory/lots.ts`
- Create: `src/lib/inventory/__tests__/lots.test.ts`
- Modify: `src/types/inventory.ts` (add `track_lots: boolean` to `InventoryItem`, `lot_id?: string | null` and `lot?: InventoryLot | null` to `InventoryTransaction`, new `InventoryLot`)

**Interfaces:**
- Produces:
  - `interface InventoryLot { id: string; company_id: string; item_id: string; lot_number: string; expiration_date: string /* YYYY-MM-DD */; quantity: number; unit_cost: number; created_at: string; updated_at: string }`
  - `suggestLot(lots: InventoryLot[], today: string, opts?: { includeExpired?: boolean }): InventoryLot | null`
  - `type ExpiryBucket = "expired" | "d30" | "d60" | "d90"`
  - `expiryBucket(expirationDate: string, today: string): ExpiryBucket | null` (null = more than 90 days)
  - `groupLotsByExpiry(lots: InventoryLot[], today: string): Record<ExpiryBucket, InventoryLot[]>` (only lots with quantity > 0; each bucket sorted by expiry ascending)
  - Dates are compared as `YYYY-MM-DD` strings (no `Date` timezone shifts).

- [ ] **Step 1: Write failing tests in `lots.test.ts`**

```ts
const lot = (lot_number: string, expiration_date: string, quantity: number) =>
  ({ id: lot_number, company_id: "c", item_id: "i", lot_number, expiration_date, quantity, unit_cost: 1, created_at: "", updated_at: "" });

test("suggestLot picks earliest expiry with stock, skipping expired", () => {
  const lots = [lot("A", "2027-05-01", 5), lot("B", "2026-12-01", 5), lot("C", "2027-01-10", 0), lot("D", "2027-02-01", 2)];
  expect(suggestLot(lots, "2026-12-18")?.lot_number).toBe("D");
});
test("suggestLot includes expired lots when includeExpired", () => {
  const lots = [lot("A", "2027-05-01", 5), lot("B", "2026-12-01", 5)];
  expect(suggestLot(lots, "2026-12-18", { includeExpired: true })?.lot_number).toBe("B");
});
test("suggestLot returns null when every lot is expired or empty", () => {
  expect(suggestLot([lot("B", "2026-12-01", 5), lot("C", "2027-01-10", 0)], "2026-12-18")).toBeNull();
});
test("a lot expiring today is not expired", () => {
  expect(expiryBucket("2026-12-18", "2026-12-18")).toBe("d30");
});
test("expiryBucket boundaries", () => {
  expect(expiryBucket("2026-12-17", "2026-12-18")).toBe("expired");
  expect(expiryBucket("2027-01-17", "2026-12-18")).toBe("d30");   // +30 days
  expect(expiryBucket("2027-01-18", "2026-12-18")).toBe("d60");   // +31
  expect(expiryBucket("2027-02-16", "2026-12-18")).toBe("d60");   // +60
  expect(expiryBucket("2027-03-18", "2026-12-18")).toBe("d90");   // +90
  expect(expiryBucket("2027-03-19", "2026-12-18")).toBeNull();    // +91
});
test("groupLotsByExpiry ignores empty lots and sorts", () => {
  const g = groupLotsByExpiry([lot("X", "2027-01-05", 1), lot("Y", "2026-12-20", 3), lot("Z", "2026-12-25", 0)], "2026-12-18");
  expect(g.d30.map((l) => l.lot_number)).toEqual(["Y", "X"]);
  expect(g.expired).toEqual([]);
});
```

- [ ] **Step 2: Run and see them fail**

Run: `npm test -- src/lib/inventory`
Expected: FAIL (module not found).

- [ ] **Step 3: Implement `src/lib/inventory/lots.ts` and the type changes**

Day differences computed from `YYYY-MM-DD` via `Date.UTC` so no timezone drift.

- [ ] **Step 4: Run tests**

Run: `npm test`
Expected: all pass (old suites included).

- [ ] **Step 5: Commit**

```bash
git add src/lib/inventory src/types/inventory.ts
git commit -m "feat(estoque): sugestao de lote e faixas de validade"
```

---

### Task 3: Item registration — switch "Controlar lote e validade"

**Files:**
- Modify: `src/components/inventory/ItemModal.tsx`
- Modify: `src/app/inventory/page.tsx` (`handleSaveItem`)

**Interfaces:**
- Consumes: `inventory_enable_lots` (Task 1), `InventoryItem.track_lots` (Task 2).
- Produces: `ItemModal` `onSave(payload, opts?: { enableLots?: { lotNumber: string; expirationDate: string } })`.

- [ ] **Step 1: Add the switch in `ItemModal`**

Checkbox "Controlar lote e validade" with help text "Cada entrada pede lote e validade; as saídas escolhem o lote. Não dá para desligar depois." in the existing lote/validade block.
- Item already with `track_lots`: switch shown checked and disabled; the old lote/validade inputs are hidden (lots live in the lot list).
- Switch turned on (new item, or existing item without lots): the existing lote and validade inputs become required when the item has stock (new: initial stock > 0; existing: `current_stock > 0`), labelled "Lote do saldo atual" / "Validade do saldo atual". Validation message: "Informe lote e validade do saldo atual."
- When the switch is on, `batch_number`/`expiration_date` are not sent in the payload (left as they were).

- [ ] **Step 2: In `handleSaveItem`, after insert/update succeeds, call `supabase.rpc("inventory_enable_lots", { p_item_id, p_lot_number, p_expiration_date })` when `opts.enableLots` is given or the switch is on and stock is 0 (pass nulls)**

For a new item this runs after the existing "saldo inicial" `in_adjustment` insert. On RPC error, show the error and leave the item saved without lots (message: "Item salvo, mas não foi possível ligar o controle de lote: <erro>").

- [ ] **Step 3: Verify in the browser (dev server)**

Create item with stock 10 + lot L1/validade → item list shows stock 10; reopen item: switch checked and disabled. Try with lot blank → validation message, nothing saved. Item without the switch → saves as today.

- [ ] **Step 4: Commit**

```bash
git add src/components/inventory/ItemModal.tsx src/app/inventory/page.tsx
git commit -m "feat(estoque): ligar controle de lote no cadastro do item"
```

---

### Task 4: Movements on lot items

**Files:**
- Modify: `src/components/inventory/MovementModal.tsx`
- Modify: `src/app/inventory/page.tsx` (`handleSaveMovement`, fetch lots)

**Interfaces:**
- Consumes: `inventory_lot_movement` (Task 1); `suggestLot`, `InventoryLot` (Task 2).
- Produces: `onSaveMovement` data gains `lotId?: string; lotNumber?: string; expirationDate?: string`. Page loads lots of the company: `supabase.from("inventory_lots").select("*").eq("company_id", id).gt("quantity", 0)` (plus, for the modal, all lots of the selected item including empty ones for the entry datalist) and passes `lots: InventoryLot[]` to `MovementModal`.

- [ ] **Step 1: `MovementModal`, when the selected item has `track_lots`**

- Entry (`in_purchase`): required fields "Lote" (text with `<datalist>` of the item's existing lot numbers) and "Validade" (date). Choosing an existing lot number fills its expiry.
- Exit (`out_consumption`, `out_loss`): required select "Lote", options `L1 — vence 01/03/2027 — saldo 10 un`, preselected with `suggestLot(lots, today, { includeExpired: type === "out_loss" })`; expired lots labelled "VENCIDO". If the suggestion is null: no preselection and hint "Nenhum lote dentro da validade com saldo. Escolha o lote manualmente." Quantity above the chosen lot's balance → inline error "O lote <n> só tem <saldo> <un>." and submit blocked (replaces the current "continuar mesmo assim" confirm for lot items only).
- Projected stock shown as today.

- [ ] **Step 2: `handleSaveMovement` for lot items**

Keep the optional payable creation exactly as today, then call `supabase.rpc("inventory_lot_movement", { p_item_id, p_type, p_quantity, p_unit_cost, p_lot_id, p_lot_number, p_expiration_date, p_document_ref, p_notes, p_loss_reason, p_payable_id })` instead of the two direct writes. Non-lot items keep the current code path untouched.

- [ ] **Step 3: Verify in the browser**

Entry into new lot L2 → stock and lot list update; entry into existing L2 → same lot grows; consumption preselects the earliest valid lot; quantity above lot balance blocked; perda allows the expired lot; non-lot item movement works as before.

- [ ] **Step 4: Commit**

```bash
git add src/components/inventory/MovementModal.tsx src/app/inventory/page.tsx
git commit -m "feat(estoque): entradas e saidas por lote"
```

---

### Task 5: Expiry panel, KPI and Kardex

**Files:**
- Create: `src/components/inventory/ExpiryPanel.tsx`
- Modify: `src/components/inventory/InventoryKPIs.tsx` (expiring count)
- Modify: `src/components/inventory/KardexDrawer.tsx` (lot column)
- Modify: `src/components/inventory/InventoryItemsTable.tsx` (lot items: show "N lotes · próx. venc. dd/mm/aaaa" instead of the single batch/expiry)
- Modify: `src/app/inventory/page.tsx` (render panel, pass lots)

**Interfaces:**
- Consumes: `groupLotsByExpiry`, `expiryBucket`, `InventoryLot` (Task 2); lots already loaded by the page (Task 4).
- Produces: `ExpiryPanel({ lots, items, today }: { lots: InventoryLot[]; items: InventoryItem[]; today: string })`.

- [ ] **Step 1: `ExpiryPanel`**

Four tabs/sections: "Vencidos", "Até 30 dias", "31 a 60 dias", "61 a 90 dias", each with count. Rows: item name, marca, lote, validade (dd/mm/aaaa), quantidade + unidade, valor parado (`quantity × lot.unit_cost`, BRL). Section totals of valor parado. Empty state: "Nenhum lote nesta faixa." Hidden entirely when the company has no lot items.

- [ ] **Step 2: KPI "Lotes próximos do vencimento"**

Count = non-lot items using today's `expiration_date` rule + lots in bucket `d30` (and keep the 30-day definition).

- [ ] **Step 3: Kardex**

Query `inventory_transactions` with `select("*, lot:inventory_lots(lot_number, expiration_date)")`; show "Lote L1 (val. 01/03/2027)" on rows that have one.

- [ ] **Step 4: Verify in the browser + `npm test` + `npm run build`**

Expected: panel lists lots in the right buckets with the test data from Task 4; KPI count matches; Kardex shows lots; build passes with no type errors.

- [ ] **Step 5: Commit**

```bash
git add src/components/inventory src/app/inventory/page.tsx
git commit -m "feat(estoque): painel de vencimentos por lote"
```

---

### Task 6: Security review and PR

- [ ] **Step 1:** Run `/security-review` on the branch; fix findings (focus: functions check company access; `inventory_lots` has no write policy; no cross-company lot use).
- [ ] **Step 2:** Confirm with the user that `070` is applied in production, then open the PR to `main` describing: what changed, that salons are unaffected (opt-in), migration 070 must be applied first, and how it was tested.
