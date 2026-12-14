# Finalizar e bloquear o período — Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Objetivo:** "Finalizar conciliação" continua informativo para todos. O master ganha "Bloquear período" e "Desbloquear". Mês bloqueado não aceita nenhuma mudança em transações, e nenhum cadastro usado nelas pode ser apagado. A regra vale para todos, inclusive o master.

**Arquitetura:**
- **Banco** (migration 067):
  - colunas de estado em `reconciliation_status` e uma tabela de eventos;
  - funções `lock_period` e `unlock_period`, só para o master;
  - um trigger em `transactions` que recusa mudanças em mês bloqueado;
  - triggers auxiliares: aviso "alterado depois de finalizado", descarte de saldos velhos, ajuste da 058.
- **Tela:** um módulo puro decide o estado e os botões. As telas leem o estado e traduzem o erro `PERIODO_BLOQUEADO`.

**Tecnologia:** Next.js 14 App Router (componentes cliente), Tailwind, Supabase (Postgres + RLS), Vitest (`npm test`).

**Desenho:** `docs/superpowers/specs/2026-12-14-bloqueio-de-periodo-design.md`

## Regras gerais

- Todo texto visível em português do Brasil.
- Mensagens exatas:
  - transação: **"Este mês está bloqueado pela Oeco. Peça ao master para desbloquear."**
  - cadastro: **"Este cadastro é usado num mês bloqueado pela Oeco. Peça ao master para desbloquear."**
- Código do erro no banco: `RAISE EXCEPTION 'PERIODO_BLOQUEADO' USING ERRCODE = 'P0001'`.
- O mês de uma transação é `month_ref` (`YYYY-MM`). Se faltar, vale `to_char(date, 'YYYY-MM')`.
- Migration `067_period_lock.sql`:
  - idempotente, no estilo da 059;
  - funções com `SET search_path = public`;
  - `lock_period` e `unlock_period` são `SECURITY DEFINER` e conferem `is_master(auth.uid())`;
  - roda em produção **só depois do ok do dono no chat**, e antes de o código chegar à `main`.
- Nada amanhece bloqueado: os registros existentes ficam com `locked_at` vazio.
- Exclusão em cascata da empresa inteira continua permitida.
- Modais seguem `.agents/rules/mobile_modals.md`. As confirmações podem usar `confirm()`, como o resto da tela já faz.
- Nenhuma tela pode parecer que salvou quando o banco recusou.

## Pontos de revisão

1. **Mudar a categoria-pai de uma categoria usada num mês bloqueado:** a operação continua funcionando, e o mês bloqueado não muda. Teste: tarefa 2, caso `categoria-pai com mes bloqueado`.
2. **Mover a data de uma transação para dentro ou para fora de um mês bloqueado:** é recusado. Teste: tarefa 1, caso `mover para/de mes bloqueado`.
3. **Master finalizando o mês de uma empresa quando outra empresa tem o mesmo mês finalizado:** só a empresa selecionada é afetada. Teste: tarefa 4, `finalizeLookup filtra por empresa`.
4. **Importar um extrato que cobre um mês bloqueado e um aberto:** só o mês aberto entra, e a tela diz quantas transações ficaram de fora. Teste: tarefa 6, `splitByLockedMonths`.
5. **Rotas de API de cartões batendo num mês bloqueado:** a resposta é um erro com a mensagem, nunca "ok". Teste: tarefa 7, verificação manual pela tela de Cartões, com o mês bloqueado.

---

### Tarefa 1: Banco — estado do mês, bloqueio e trava das transações

**Arquivos:**
- Criar: `supabase/migrations/067_period_lock.sql`
- Criar: `supabase/tests/period_lock_check.sql`

**Interfaces:**
- **Produz em `reconciliation_status`:**
  - colunas novas: `finalized_by_email text`, `locked_at timestamptz`, `locked_by uuid`, `locked_by_email text` e `changed_after_finalize_at timestamptz`;
  - índice único parcial `(company_id, month_ref) WHERE company_id IS NOT NULL`;
  - antes de criar o índice, apagar a duplicata da Nissi 2025-01 e manter a mais recente.
- **Produz a tabela `period_lock_events`:**
  - colunas: `id uuid pk`, `company_id uuid not null → companies on delete cascade`, `month_ref text not null`, `action text check in ('lock','unlock')`, `user_id uuid`, `user_email text` e `created_at timestamptz default now()`;
  - RLS de SELECT com `has_company_access(auth.uid(), company_id)`;
  - nenhuma policy de escrita.
- **Produz as funções:**
  - `lock_period(p_company_id uuid, p_month_ref text) returns void`;
  - `unlock_period(p_company_id uuid, p_month_ref text) returns void`;
  - `GRANT EXECUTE` só para `authenticated`.
- **Produz um trigger BEFORE INSERT/UPDATE em `reconciliation_status`:**
  - preenche `finalized_by_email` com `auth.jwt() ->> 'email'` quando `status` vira `sent_to_cfo`;
  - recusa mudança em `locked_at` ou `locked_by` quando a variável de sessão `oeco.period_lock_rpc` não vale `'on'`; as duas funções ligam essa variável com `set_config(..., true)`;
  - recusa DELETE, ou status diferente de `sent_to_cfo`, em linha bloqueada.
- **Produz `period_is_locked(p_company_id uuid, p_month_ref text) returns boolean`** (STABLE). Ela é usada pelos triggers.
- **Produz um trigger BEFORE INSERT/UPDATE/DELETE em `transactions`:**
  - recusa com `PERIODO_BLOQUEADO` se o mês do OLD ou do NEW estiver bloqueado;
  - exceção: em DELETE, quando `NOT EXISTS (companies.id = OLD.company_id)`, ou seja, na cascata de exclusão da empresa.

- [ ] **Passo 1: Escrever `period_lock_check.sql`.** Cada caso devolve `caso, ok`, roda dentro de `BEGIN ... ROLLBACK` e simula o usuário com `set local role authenticated` e `set local request.jwt.claims`. Casos:
  - `cliente nao bloqueia` (admin chama `lock_period` → erro);
  - `cliente nao muda locked_at direto`;
  - `bloquear exige finalizado`;
  - `master bloqueia` (evento `lock` gravado);
  - `master nao edita mes bloqueado`;
  - `cliente nao insere em mes bloqueado`;
  - `nao apaga em mes bloqueado`;
  - `mover para/de mes bloqueado`;
  - `apagar categoria usada em mes bloqueado falha`;
  - `desbloquear libera` (evento `unlock` e edição aceita);
  - `excluir empresa com mes bloqueado funciona`.
- [ ] **Passo 2: Escrever a migration.** Seguir as Interfaces na ordem: colunas, deduplicação, índice, tabela de eventos, `period_is_locked`, funções, triggers.
- [ ] **Passo 3: Pedir no chat o ok do dono** para aplicar a 067 em produção (`snedfkllvhpzmawacskl`). Aplicar só depois do sim.
- [ ] **Passo 4: Rodar `period_lock_check.sql` com `execute_sql`.** Esperado: todas as linhas `ok = true` e nada gravado (tudo em ROLLBACK).
- [ ] **Passo 5: Commit** `feat(fechamento): bloqueio de periodo no banco (067)`.

### Tarefa 2: Banco — aviso de mudança, saldos velhos e ajuste da 058

**Arquivos:**
- Alterar: `supabase/migrations/067_period_lock.sql` (acrescentar no fim, antes de aplicar; se a 067 já estiver aplicada, criar a `068_period_lock_side_effects.sql`)
- Alterar: `supabase/tests/period_lock_check.sql`

**Interfaces:**
- **Consome:** `period_is_locked` (tarefa 1).
- **Produz um trigger AFTER INSERT/UPDATE/DELETE em `transactions`:**
  - quando o mês da linha tem `reconciliation_status` finalizado e não bloqueado, preenche `changed_after_finalize_at = now()`;
  - sempre apaga de `bank_account_monthly_closures` as linhas daquela `bank_account_id` com `month_ref >=` o mês alterado. Na troca de conta, vale para as duas contas.
- **Produz:** quando `status` vira `sent_to_cfo` de novo, o trigger da tarefa 1 limpa `changed_after_finalize_at`.
- **Altera:** `trg_categories_reconcile_children_fn` (058) passa a pular também `period_is_locked(t.company_id, t.month_ref)`.

- [ ] **Passo 1: Acrescentar casos ao script:**
  - `edicao em mes finalizado marca aviso`;
  - `refinalizar limpa aviso`;
  - `edicao apaga saldos do mes e seguintes` (inserir 2 saldos falsos de meses seguidos, editar o primeiro mês, os 2 somem);
  - `categoria-pai com mes bloqueado` (criar uma subcategoria sob uma categoria usada num mês bloqueado: não dá erro, e a transação bloqueada continua igual).
- [ ] **Passo 2: Escrever os triggers e o `CREATE OR REPLACE` da função da 058.**
- [ ] **Passo 3: Aplicar** (no mesmo ok da tarefa 1, se ainda não aplicada) **e rodar o script.** Esperado: todas as linhas `ok = true`.
- [ ] **Passo 4: Commit** `feat(fechamento): aviso de alteracao, saldos velhos e 058 respeita bloqueio`.

### Tarefa 3: Lógica pura do estado do mês

**Arquivos:**
- Criar: `src/lib/ledger/periodLock.ts`
- Teste: `src/lib/__tests__/periodLock.test.ts`

**Interfaces:**
- **Produz:**
  - `type PeriodStatusRow = { status: string | null; finalized_at: string | null; finalized_by_email: string | null; locked_at: string | null; locked_by_email: string | null; changed_after_finalize_at: string | null }`;
  - `type PeriodState = { kind: "open" | "finalized" | "locked"; finalizedAt: string | null; finalizedBy: string | null; lockedAt: string | null; lockedBy: string | null; changedAfterFinalizeAt: string | null }`.
- **`periodStateFromRow(row: PeriodStatusRow | null): PeriodState`:**
  - `locked` se houver `locked_at`;
  - `finalized` se `status === "sent_to_cfo"`;
  - `open` nos outros casos.
- **`periodActions(state: PeriodState, opts: { isMaster: boolean; allReconciled: boolean; isPeriodMode: boolean }): { showFinalize: boolean; showLock: boolean; showUnlock: boolean; editable: boolean }`:**
  - `showFinalize`: estado diferente de `locked`, `allReconciled` verdadeiro e fora do modo período;
  - `showLock`: master, estado `finalized` e fora do modo período;
  - `showUnlock`: master, estado `locked` e fora do modo período;
  - `editable`: estado diferente de `locked`.
- **`isPeriodLockedError(err: { message?: string } | null | undefined): boolean`**: verdadeiro quando `message` contém `PERIODO_BLOQUEADO`.
- **Constantes:** `PERIOD_LOCKED_MESSAGE` e `RECORD_LOCKED_MESSAGE`, com os textos exatos das Regras gerais.

- [ ] **Passo 1: Testes:**
  - `estado vazio e aberto`;
  - `sent_to_cfo e finalizado`;
  - `locked_at vence status`;
  - `master ve Bloquear so com finalizado`;
  - `cliente nunca ve Bloquear nem Desbloquear`;
  - `mes bloqueado nao e editavel e nao mostra Finalizar`;
  - `modo periodo esconde os tres botoes`;
  - `isPeriodLockedError reconhece a mensagem do banco` (`"PERIODO_BLOQUEADO"` → true; `"outra coisa"`, `null` → false).
- [ ] **Passo 2: Rodar** `npx vitest run src/lib/__tests__/periodLock.test.ts`. Esperado: FAIL.
- [ ] **Passo 3: Implementar.** Rodar de novo. Esperado: PASS.
- [ ] **Passo 4: Commit** `feat(fechamento): estado do mes e botoes`.

### Tarefa 4: Corrigir o "Finalizar" (empresa e saldos de fechamento)

**Arquivos:**
- Alterar: `src/components/FinalizeReconciliationModal.tsx` (por volta das linhas 286–350)
- Alterar: `src/lib/ledger/closures.ts` (`computeAndSaveMonthlyClosures`, linhas 166–240)
- Teste: `src/lib/__tests__/periodLock.test.ts`

**Interfaces:**
- **Produz em `periodLock.ts`:** `finalizeLookup(companyId: string, monthRef: string): { company_id: string; month_ref: string }`. É o filtro único usado no select, no update e no insert do modal.

- [ ] **Passo 1: Teste** `finalizeLookup filtra por empresa`: `finalizeLookup("c1", "2026-07")` → `{ company_id: "c1", month_ref: "2026-07" }`. Ver falhar, implementar, ver passar.
- [ ] **Passo 2: No modal:**
  - o select usa `.match(finalizeLookup(...))`, e o insert inclui `company_id`;
  - o update usa `.match(finalizeLookup(...))`;
  - a pergunta "reabrir e reenviar" continua, mas num mês bloqueado o modal nem abre (tarefa 5);
  - conferir o `error` de cada chamada e mostrar a falha, em vez de seguir em frente.
- [ ] **Passo 3: Achar por que `bank_account_monthly_closures` nunca recebeu linhas** (superpowers:systematic-debugging):
  - finalizar um mês de teste da "Empresa Teste" no navegador;
  - ler o console e a resposta do `upsert`;
  - corrigir a causa;
  - fazer `computeAndSaveMonthlyClosures` devolver o erro, e o modal mostrar esse erro.
- [ ] **Passo 4: Verificar.** Finalizar "Empresa Teste" set/2026 no navegador:
  - `reconciliation_status` ganha uma linha com `company_id` e `finalized_by_email`;
  - `bank_account_monthly_closures` ganha uma linha por conta ativa;
  - conferir pelo `execute_sql`.
- [ ] **Passo 5: Commit** `fix(fechamento): finalizar grava a empresa e os saldos de fechamento`.

### Tarefa 5: Tela de Transações — faixa de estado, bloquear/desbloquear e edição travada

**Arquivos:**
- Criar: `src/components/PeriodStatusBar.tsx`
- Alterar: `src/app/transactions/page.tsx` (busca do estado em `fetchTransactions`; bloco `allReconciled && !isPeriodMode` perto da linha 1340; controles de edição de cada linha; todas as escritas em `transactions`, `payable_payments` e `receivables` feitas na tela)

**Interfaces:**
- **Consome:** `periodStateFromRow`, `periodActions`, `isPeriodLockedError`, `PERIOD_LOCKED_MESSAGE` e `finalizeLookup` (tarefa 3), e as RPCs `lock_period` e `unlock_period` (tarefa 1).
- **Produz o componente `PeriodStatusBar`.** Props:
  - `state: PeriodState`;
  - `actions: ReturnType<typeof periodActions>`;
  - `onFinalize(): void`, `onLock(): Promise<void>` e `onUnlock(): Promise<void>`.
- **Na página:**
  - `lockedMonths: Set<string>` guarda os meses bloqueados dentro de `activePeriod`, vindos de `reconciliation_status` com `locked_at` não nulo;
  - `isRowEditable(trx) = !lockedMonths.has(trx.month_ref)`.

- [ ] **Passo 1: Carregar o estado.** Em `fetchTransactions`, junto do `Promise.all` já existente:
  - buscar `reconciliation_status` da empresa com `month_ref in monthsInRange(activePeriod)`;
  - montar `periodState` (modo mês) e `lockedMonths`;
  - respeitar o guarda `latestFetch`.
- [ ] **Passo 2: `PeriodStatusBar` substitui o bloco de "Finalizar conciliação".**
  - Textos: "✅ Finalizado por {email} em {DD/MM/AAAA}", "⚠️ alterado depois de finalizado em {DD/MM/AAAA}" e "🔒 Período bloqueado pela Oeco em {DD/MM/AAAA}".
  - Os botões "🔒 Bloquear período" e "Desbloquear" pedem confirmação com `confirm()`.
  - Com o mês bloqueado, a faixa vai para o **topo**, antes dos quadros de saldo.
- [ ] **Passo 3: Travar a edição.** Para linhas com `!isRowEditable(trx)`:
  - desligar (`disabled`) os selects de categoria, subcategoria e centro de custo e os botões de vincular, transferência, editar descrição e apagar;
  - mostrar 🔒 no lugar das ações.
- [ ] **Passo 4: Conferir o erro em toda escrita da página.**
  - Com `isPeriodLockedError(error)`: `alert(PERIOD_LOCKED_MESSAGE)` e chamar `fetchTransactions()` para desfazer o otimista.
  - Onde a ação mexe antes em outra tabela (baixa em `payable_payments`, recebível), conferir `lockedMonths.has(trx.month_ref)` **antes** de começar.
- [ ] **Passo 5: Verificar no navegador** (Empresa Teste, mês finalizado na tarefa 4, logado como master):
  - Bloquear: a faixa vira 🔒 e os controles ficam desligados.
  - Forçar uma edição pelo console (`supabase.from("transactions").update(...)`): o erro tem `PERIODO_BLOQUEADO`.
  - Desbloquear: editar funciona, e aparece "⚠️ alterado depois de finalizado".
  - Modo período cobrindo o mês: aparecem as linhas com 🔒 e nenhum botão de bloquear.
  - Celular: a faixa não estoura a tela.
- [ ] **Passo 6: Rodar** `npx tsc --noEmit` e `npx vitest run`. Esperado: tudo passando. **Commit** `feat(fechamento): bloquear e desbloquear na tela de transacoes`.

### Tarefa 6: Importação de extrato pula meses bloqueados

**Arquivos:**
- Alterar: `src/app/upload/page.tsx` (gravação perto das linhas 179 e 219)
- Alterar: `src/lib/ledger/periodLock.ts` e o teste dele

**Interfaces:**
- **Produz `splitByLockedMonths<T extends { month_ref: string }>(rows: T[], locked: Set<string>): { allowed: T[]; blocked: T[] }`.**

- [ ] **Passo 1: Teste** `splitByLockedMonths`: linhas de 2026-06 e 2026-07 com `locked = {"2026-06"}` → `allowed` só 07, `blocked` só 06. Ver falhar, implementar, ver passar.
- [ ] **Passo 2: Na importação:**
  - antes de gravar, buscar os meses bloqueados da empresa entre os `month_ref` do arquivo;
  - gravar só `allowed`;
  - se `blocked.length > 0`, mostrar na tela de resultado: "{n} transações de {meses} não foram importadas: mês bloqueado pela Oeco.";
  - conferir o erro do insert com `isPeriodLockedError`.
- [ ] **Passo 3: Verificar no navegador.** Importar um OFX de teste da Empresa Teste que cobre um mês bloqueado e um aberto. Esperado: só o aberto entra, e aparece a mensagem.
- [ ] **Passo 4: Commit** `feat(fechamento): importacao pula meses bloqueados`.

### Tarefa 7: Outras telas e rotas respeitam o bloqueio

**Arquivos (escritas em `transactions` e exclusões de cadastros ligados a elas):**
- `src/app/bank-accounts/page.tsx:163` (apagar conta)
- `src/components/CategoriesManager.tsx` (apagar categoria, perto da linha 176)
- `src/app/payables/page.tsx:345, 863, 918, 923` (baixa, estorno, apagar)
- `src/app/receivables/page.tsx:632, 745, 750, 963` (apagar e vincular)
- `src/app/legal-cases/page.tsx:672, 726, 1032, 1155, 1163, 1175`
- `src/app/cards/page.tsx:967`
- `src/app/api/cards/anticipate/route.ts`, `settle/route.ts` e `auto-reconcile-bank/route.ts` (escritas em `transactions`)

**Interfaces:**
- **Consome:** `isPeriodLockedError`, `PERIOD_LOCKED_MESSAGE` e `RECORD_LOCKED_MESSAGE` (tarefa 3).
- **Produz:** nas rotas de API, um erro de bloqueio responde `409 { error: PERIOD_LOCKED_MESSAGE }`. As telas que chamam essas rotas já mostram `error`. Conferir isso e ajustar onde não mostram.

- [ ] **Passo 1: Em cada exclusão de cadastro,** conferir o `error`. Com `isPeriodLockedError`: `alert(RECORD_LOCKED_MESSAGE)`, sem remover o item da lista.
- [ ] **Passo 2: Em cada escrita em `transactions` dessas telas:**
  - com o erro de bloqueio, `alert(PERIOD_LOCKED_MESSAGE)` e recarregar;
  - onde a ação mexe antes em outra tabela, deixar a escrita em `transactions` **primeiro**, quando a ordem não importa para o resto;
  - se a ordem importar, conferir o mês antes de começar.
- [ ] **Passo 3: Rotas de API:** trocar `await supabase.from("transactions")...` sem checagem por uma checagem que devolve 409 no erro de bloqueio.
- [ ] **Passo 4: Verificar no navegador,** com a Empresa Teste e o mês bloqueado:
  - apagar uma categoria usada no mês: aparece a mensagem e a categoria continua na lista;
  - apagar a conta bancária: mesma coisa;
  - na tela de Cartões, liquidar uma parcela que cai no mês bloqueado: aparece a mensagem.
  - Desbloquear e desfazer tudo que foi criado para teste.
- [ ] **Passo 5: Rodar** `npx tsc --noEmit`, `npx vitest run` e `npx next build`. Esperado: tudo passando. **Commit** `feat(fechamento): telas e rotas respeitam o periodo bloqueado`.

### Tarefa 8: Revisão e publicação

- [ ] **Passo 1:** Rodar `/security-review` e corrigir o que tiver confiança ≥ 8.
- [ ] **Passo 2:** Fazer push de `feature/bloqueio-periodo` e abrir o PR em português. O PR diz que a 067 já está aplicada e como cada regra foi conferida.
- [ ] **Passo 3:** Esperar o preview da Vercel ficar `success`. Fazer o merge só com o ok do dono e conferir o deploy de produção.
