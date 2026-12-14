# Perfil "Profissional parceiro" — Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Profissional parceiro convidado pelo salão usa o app vendo só a própria agenda, as próprias comandas (itens dele) e o próprio extrato, com isso garantido no banco.

**Architecture:** Papel novo `professional` em `user_companies`. `has_company_access` passa a negar tudo a esse papel (fechado por padrão); o profissional lê e grava só por funções `pro_*` (`SECURITY DEFINER`) que descobrem quem ele é por `auth.uid()`. Telas próprias em `/beauty/pro/*`. Regra única de comissão no TypeScript e no banco.

**Tech Stack:** Next.js 14 App Router, TypeScript, Tailwind, Supabase (Postgres + RLS), Vitest (novo, só para regras puras).

**Spec:** `docs/superpowers/specs/2026-12-11-profissional-parceiro-design.md`

## Global Constraints

- Respostas e textos de tela em português do Brasil, linguagem simples.
- Migrations: idempotentes, rodadas **à mão** pelo dono no Supabase → SQL Editor. O executor **não** tem acesso ao banco: entrega o SQL e pede ao dono para rodar e colar o resultado. Nunca ler `.env.local`.
- Numeração: `056_fix_open_rls_policies.sql` (correção de segurança achada na auditoria), `057_beauty_professional_role.sql` e `060_beauty_professional_functions.sql`. A 055 já está no ar. Há trabalho de outras pessoas não commitado na pasta (storage/`signedUrl`/obras/payables/specs de 12/12): **não editar nem commitar**; sempre `git add` com caminhos explícitos.
- Toda função `pro_*`: `SECURITY DEFINER`, `SET search_path = public`, `REVOKE ALL ... FROM PUBLIC, anon`, `GRANT EXECUTE ... TO authenticated`; nunca aceita `professional_id` como parâmetro.
- Erros de função: `RAISE EXCEPTION` com códigos em MAIÚSCULAS (`NAO_E_PROFISSIONAL`, `HORARIO_INDISPONIVEL`, `HORARIO_BLOQUEADO`, `SERVICO_NAO_ENCONTRADO`, `AGENDAMENTO_NAO_ENCONTRADO`, `COMANDA_NAO_DISPONIVEL`, `ITEM_NAO_ENCONTRADO`, `CLIENTE_NAO_ENCONTRADO`, `STATUS_INVALIDO`), traduzidos na tela em `translateRpcError` (`src/lib/beauty/commission.ts:299`).
- "Hoje" = data em `America/Sao_Paulo`.
- Regra de comissão: `% do serviço` se não for nula; senão `% do profissional` se não for nula; senão 50. Zero digitado conta como preenchido. Comandas já gravadas não são recalculadas.
- Telefone de cliente só sai de uma função `pro_*` se `beauty_professionals.can_view_client_phone` e o cliente é dele (agendamento com ele por `customer_id` ou telefone, ou item de comanda dele numa comanda desse `customer_id`); senão `NULL`.
- Modais seguem `.agents/rules/mobile_modals.md`; telas do profissional são mobile-first.
- Commits terminam com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. Profissional chamando a API do Supabase direto (fora das telas) em tabelas financeiras/salão → zero linhas; testado no script SQL (Task 2).
2. Profissional que também é **admin de outra empresa** (o MEI dele) → acesso completo lá, nada no salão; testado no script SQL (Task 2) e na troca de empresa (Task 5).
3. Cadastro de profissional **inativo** ou membro **removido da equipe** com `user_id` ainda preenchido → nenhuma função `pro_*` funciona (`NAO_E_PROFISSIONAL`); testado no script SQL (Task 3).
4. Lançar serviço em comanda **fechada**, de **ontem** aberta por outro, ou remover item **já acertado** → recusado; testado no script SQL (Task 4).
5. Convite de profissional em empresa **sem módulo Salão**, com cadastro de **outra empresa** ou já **ligado a outro login** → recusado pela rota no servidor; testado na Task 6.

---

### Task 1: Regra única de comissão

**Files:**
- Modify: `package.json` (devDependency `vitest`, script `"test": "vitest run"`)
- Modify: `src/lib/beauty/commission.ts`
- Modify: `src/components/beauty/ComandaDetailsModal.tsx:148-151`
- Modify: `src/app/beauty/agenda/page.tsx:274-278`
- Test: `src/lib/beauty/__tests__/commission.test.ts`

**Interfaces:**
- Produces: `resolveCommissionPct(servicePct: number | null | undefined, professionalPct: number | null | undefined): number`

- [ ] **Step 1: Instalar vitest** — `npm i -D vitest`; script `test`.
- [ ] **Step 2: Teste que falha**

```ts
import { describe, it, expect } from "vitest";
import { resolveCommissionPct } from "../commission";
describe("resolveCommissionPct", () => {
  it("usa a % do serviço quando preenchida", () => expect(resolveCommissionPct(30, 60)).toBe(30));
  it("zero no serviço conta como preenchido", () => expect(resolveCommissionPct(0, 60)).toBe(0));
  it("sem % no serviço usa a do profissional", () => expect(resolveCommissionPct(null, 60)).toBe(60));
  it("sem nenhuma usa 50", () => expect(resolveCommissionPct(undefined, null)).toBe(50));
});
```

- [ ] **Step 3:** `npm test` → FAIL (função não existe).
- [ ] **Step 4:** Implementar em `commission.ts`; trocar as duas telas para usá-la (comanda: `resolveCommissionPct(serv.default_commission_pct, prof?.default_commission_pct)`; agenda: `resolveCommissionPct(appt.service?.default_commission_pct, appt.professional?.default_commission_pct)`).
- [ ] **Step 5:** `npm test` → PASS; `npx tsc --noEmit` → sem erros.
- [ ] **Step 6: Commit** `fix(beauty): regra unica de comissao (servico > profissional > 50%)`.

---

### Task 2: Banco fechado por padrão para o profissional (migration 057)

**Files:**
- Create: `supabase/migrations/057_beauty_professional_role.sql`
- Create: `supabase/tests/professional_role_check.sql`
- Create: `supabase/tests/professional_audit.sql`

**Interfaces:**
- Produces (banco): papel `'professional'`; `beauty_professionals.can_view_client_phone BOOLEAN NOT NULL DEFAULT false`; `beauty_orders.opened_by_professional_id UUID REFERENCES beauty_professionals(id) ON DELETE SET NULL`; índice único `ux_beauty_professionals_company_user ON beauty_professionals(company_id, user_id) WHERE user_id IS NOT NULL`; `has_company_access` nega quando o papel do usuário na empresa é `professional`; `storage_company_access(TEXT)` idem.
- Produces (teste): `supabase/tests/professional_role_check.sql` roda tudo em `BEGIN … ROLLBACK`, cria fixtures (2 empresas: Salão A e MEI B; usuários admin_a, operador_a, prof1 (professional em A e admin em B), prof2 (professional em A), outsider), e termina com `SELECT 'TODOS OS TESTES PASSARAM'`. Cada verificação é um bloco `DO` que faz `RAISE EXCEPTION 'FALHOU: <descrição>'`. Personificação: `SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claims', json_build_object('sub', <uid>, 'role', 'authenticated')::text, true);` e `RESET ROLE` para voltar a criar fixtures. Tasks 3 e 4 acrescentam blocos a este arquivo.

- [ ] **Step 1: Auditoria** — escrever `professional_audit.sql` com: (a) `pg_policies` cujo `qual`/`with_check` cita `user_companies` ou `company_id IS NULL`; (b) funções `prosecdef` cujo `prosrc` cita `user_companies` sem `has_company_access`; (c) contagem de linhas com `company_id IS NULL` em `receivables, payables, transactions, bank_accounts, categories` e nas tabelas de obras/cartões/NFS-e com política `company_id IS NULL OR`. Dono roda e cola o resultado. **Se (c) tiver linhas > 0, parar e perguntar ao dono** (são visíveis a qualquer login hoje). Cada item de (a)/(b) que dê acesso a dados da empresa a qualquer membro entra na 057 com exclusão do papel `professional`.
- [ ] **Step 2: Teste que falha** — no script: como prof1 no Salão A, `SELECT count(*)` em `receivables, payables, transactions, beauty_orders, beauty_order_items, beauty_appointments, beauty_commission_settlements, customers, beauty_crm_contacts, inventory_items` = 0; como prof1 no MEI B, vê o `receivables` de B; como admin_a e operador_a, veem os dados de A; como outsider, nada; prof1 lê a própria linha de `user_companies` e a linha da empresa A em `companies`; prof1 **não** consegue `INSERT` em `receivables` de A.
- [ ] **Step 3:** Dono roda o script **antes** da 057 → falha no CHECK de papel (ou em "prof1 vê receivables").
- [ ] **Step 4: Escrever a 057** — CHECK de papel com `professional`; colunas e índice; `has_company_access` = definição atual de 008/009 com, logo após o ramo `is_master`, `IF EXISTS (SELECT 1 FROM user_companies WHERE user_id = p_user_id AND company_id = p_company_id AND role = 'professional') THEN RETURN FALSE; END IF;` (o ramo `p_company_id IS NULL` fica como está; ver Step 1); `storage_company_access` exclui `role = 'professional'`; correções vindas da auditoria.
- [ ] **Step 5:** Dono roda a 057 e depois o script → `TODOS OS TESTES PASSARAM`.
- [ ] **Step 6: Commit** `feat(beauty): papel profissional parceiro fechado por padrao no banco (057)`.

---

### Task 3: Funções de leitura do profissional (migration 060, parte 1)

**Files:**
- Create: `supabase/migrations/060_beauty_professional_functions.sql`
- Modify: `supabase/tests/professional_role_check.sql`
- Modify: `src/types/beauty.ts` (tipos de retorno abaixo)

**Interfaces:**
- Produces (todas com `p_company_id UUID` primeiro):
  - `pro_current_professional_id(p_company_id) → UUID` — exige linha `professional` em `user_companies` + `beauty_professionals` ativo com `user_id = auth.uid()`; senão `NAO_E_PROFISSIONAL`.
  - `pro_phone_for(p_professional_id UUID, p_customer_id UUID, p_phone TEXT) → TEXT` — interna (sem GRANT a `authenticated`); aplica a regra de telefone.
  - `pro_my_services(p_company_id) → TABLE(id UUID, name TEXT, category TEXT, price NUMERIC, duration_minutes INT, buffer_minutes INT)` — só ativos.
  - `pro_my_agenda(p_company_id, p_from TIMESTAMPTZ, p_to TIMESTAMPTZ) → TABLE(kind TEXT, id UUID, start_time TIMESTAMPTZ, end_time TIMESTAMPTZ, title TEXT, service_id UUID, customer_id UUID, customer_name TEXT, customer_phone TEXT, status TEXT, notes TEXT, order_id UUID)` — `kind` = `'appointment'` (title = nome do serviço) ou `'block'`.
  - `pro_search_customers(p_company_id, p_term TEXT) → TABLE(customer_id UUID, name TEXT, phone TEXT)` — só clientes dele, termo ≥ 2 letras, sem acento/maiúscula, até 20.
  - `pro_open_orders_today(p_company_id) → TABLE(order_id UUID, order_number INT, customer_name TEXT, opened_at TIMESTAMPTZ, is_mine BOOLEAN)` — `open` abertas hoje, mais as `open` abertas por ele em qualquer data.
  - `pro_my_orders(p_company_id, p_from DATE, p_to DATE) → TABLE(order_id UUID, order_number INT, status TEXT, customer_name TEXT, opened_at TIMESTAMPTZ, closed_at TIMESTAMPTZ, item_id UUID, service_name TEXT, unit_price NUMERIC, quantity NUMERIC, subtotal NUMERIC, commission_pct NUMERIC, professional_amount NUMERIC)` — uma linha por item **dele**.
  - `pro_my_statement(p_company_id, p_from DATE, p_to DATE) → JSONB` `{ settlements: [{id, period_start, period_end, items_count, total_services_amount, total_gross, total_discount_share, total_card_fees, total_material_costs, total_adjustments, adjustments, total_net, status, paid, created_at}], items: [{item_id, order_number, closed_at, service_name, subtotal, commission_pct, professional_amount, settled_discount_share, settled_card_fee, settled_material_cost, settled_net_amount, settlement_status, settlement_id}] }` — `paid` = `payables.status = 'paid'`; sem `policies`, sem dados da parte do salão.
- TS: `ProAgendaEntry`, `ProService`, `ProCustomerHit`, `ProOpenOrder`, `ProOrderItemRow`, `ProStatement` espelhando os retornos acima.

- [ ] **Step 1: Testes que falham** — fixtures: serviços, cliente X atendido só por prof2, cliente Y atendido por prof1, agendamentos/bloqueios de prof1 e prof2, comanda fechada com item de prof1 e de prof2, acerto de prof1. Asserções: `pro_my_agenda` de prof1 não traz nada de prof2; telefone de Y = `NULL` com `can_view_client_phone=false` e preenchido com `true`; `pro_search_customers('X')` de prof1 = 0 linhas; `pro_my_orders` de prof1 não traz item de prof2; `pro_my_statement` de prof1 não traz acerto de prof2; operador_a chamando qualquer `pro_*` → `NAO_E_PROFISSIONAL`; prof1 com cadastro `is_active=false` → `NAO_E_PROFISSIONAL`; prof1 sem linha em `user_companies` (removido) → `NAO_E_PROFISSIONAL`.
- [ ] **Step 2:** Dono roda → falha (funções não existem).
- [ ] **Step 3:** Escrever as funções na 060 e os tipos TS.
- [ ] **Step 4:** Dono roda a 060 e o script → `TODOS OS TESTES PASSARAM`.
- [ ] **Step 5: Commit** `feat(beauty): funcoes de leitura do profissional parceiro (060)`.

---

### Task 4: Funções de escrita do profissional (migration 060, parte 2)

**Files:**
- Modify: `supabase/migrations/060_beauty_professional_functions.sql`
- Modify: `supabase/tests/professional_role_check.sql`

**Interfaces:**
- Produces:
  - `pro_save_appointment(p_company_id, p_appointment_id UUID, p_service_id UUID, p_start_time TIMESTAMPTZ, p_customer_id UUID, p_customer_name TEXT, p_customer_phone TEXT, p_notes TEXT) → UUID` — `p_appointment_id NULL` = novo (`status 'confirmed'`, `source 'reception'`). Fim = início + `duration_minutes + buffer_minutes`. Mesmo `pg_advisory_xact_lock(hashtext(prof_id::text))` e checagens de conflito/bloqueio da `confirm_appointment_atomic` (047), ignorando o próprio agendamento. Cliente: `p_customer_id` precisa ser dele; senão procura em `customers` da empresa pelo telefone (só dígitos) e liga; senão cria. Nunca devolve dados do cliente.
  - `pro_set_appointment_status(p_company_id, p_appointment_id UUID, p_status TEXT) → VOID` — só dele; status em `confirmed, in_progress, completed, canceled, no_show`.
  - `pro_save_block(p_company_id, p_block_id UUID, p_title TEXT, p_start TIMESTAMPTZ, p_end TIMESTAMPTZ, p_notes TEXT) → UUID`; `pro_delete_block(p_company_id, p_block_id UUID) → VOID` — só dele.
  - `pro_open_order(p_company_id, p_customer_id UUID, p_customer_name TEXT, p_customer_phone TEXT, p_appointment_id UUID DEFAULT NULL) → UUID` — grava `opened_by_professional_id`; com agendamento (dele, sem `order_id`): usa o cliente do agendamento, lança o serviço via `pro_add_service_item` e grava `beauty_appointments.order_id`.
  - `pro_add_service_item(p_company_id, p_order_id UUID, p_service_id UUID) → UUID` — comanda `open` e (aberta por ele **ou** aberta hoje); senão `COMANDA_NAO_DISPONIVEL`. `unit_price = subtotal = price`, `quantity 1`, `commission_pct` pela regra única, `professional_amount = round(subtotal*pct/100, 2)`, `salon_amount = subtotal - professional_amount`. Copia a ficha técnica como `copyServiceMaterialsToOrderItem` (`src/lib/beauty/materials.ts:15`): insumos ativos de `beauty_service_materials` → `beauty_order_item_materials` (nome, unidade, quantidade). Recalcula a comanda: `total_services = soma dos subtotais de serviço`, `total_amount = greatest(0, total_services + total_products - total_discount)`, `updated_at = now()`.
  - `pro_remove_item(p_company_id, p_item_id UUID) → VOID` — item dele, comanda `open`, `settlement_status = 'pending'`; recalcula como acima.

- [ ] **Step 1: Testes que falham** — prof1: cria agendamento em horário livre (ok), em cima de outro dele (`HORARIO_INDISPONIVEL`), em cima de bloqueio (`HORARIO_BLOQUEADO`); muda status de agendamento de prof2 (`AGENDAMENTO_NAO_ENCONTRADO`); cria cliente novo com telefone de Y existente → agendamento liga a Y sem criar outro cliente; abre comanda a partir de agendamento → item com comissão pela regra (serviço com 30% → 30; sem % e prof com 60 → 60); lança em comanda aberta hoje pela recepção (ok); em comanda fechada e em comanda `open` de ontem aberta pela recepção (`COMANDA_NAO_DISPONIVEL`); remove item de prof2 (`ITEM_NAO_ENCONTRADO`); remove item dele já `settled` (recusado); `total_amount` da comanda confere após lançar e remover.
- [ ] **Step 2:** Dono roda → falha.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** Dono roda a 060 (é idempotente, `CREATE OR REPLACE`) e o script → `TODOS OS TESTES PASSARAM`.
- [ ] **Step 5: Commit** `feat(beauty): agenda, bloqueios e comandas do profissional parceiro (060)`.

---

### Task 5: App reconhece o papel (contexto, menu, rotas)

**Files:**
- Modify: `src/contexts/CompanyContext.tsx` (tipos de papel nas linhas 15, 22, 30; `fetchModulesData` ~133; efeito de redirecionamento)
- Modify: `src/components/Navigation.tsx`
- Create: `src/lib/beauty/proRoutes.ts`
- Test: `src/lib/beauty/__tests__/proRoutes.test.ts`

**Interfaces:**
- Produces: `PRO_HOME = "/beauty/pro/agenda"`; `PRO_NAV_ITEMS: { href: string; label: string; icon: string }[]` = Minha agenda (`/beauty/pro/agenda`, 📅), Minhas comandas (`/beauty/pro/comandas`, 📝), Meu extrato (`/beauty/pro/extrato`, 💈); `isProAllowedPath(pathname: string): boolean` (true só para `/beauty/pro` e subrotas, e rotas públicas/auth: `/login`, `/auth/*`, `/agendar/*`).
- `userRole` passa a aceitar `"professional"`.

- [ ] **Step 1: Teste que falha** — `isProAllowedPath`: `/beauty/pro/agenda` → true; `/beauty/pro` → true; `/beauty/agenda` → false; `/dashboard` → false; `/receivables` → false; `/agendar/abc` → true; `/beauty/profissionais` → false (não confundir prefixo).
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3:** Implementar `proRoutes.ts`; em `fetchModulesData`, papel `professional` → acessíveis `['beauty']`, edição só em `beauty`; no `CompanyProvider`, efeito: papel da empresa ativa `professional` e `!isProAllowedPath(pathname)` → `router.replace(PRO_HOME)`; `Navigation` mostra só `PRO_NAV_ITEMS` (e o seletor de empresa) quando papel = `professional`.
- [ ] **Step 4:** `npm test` → PASS; `npx tsc --noEmit` → limpo.
- [ ] **Step 5:** Verificação manual (preview): com login de teste profissional, abrir `/dashboard` → vai para `/beauty/pro/agenda`; trocar para a empresa MEI → menu completo volta.
- [ ] **Step 6: Commit** `feat(beauty): menu e rotas do profissional parceiro`.

---

### Task 6: Convite e cadastro

**Files:**
- Modify: `src/components/TeamManager.tsx` (tipo de papel :12, opções :513-515, `inviteRole` :73, envio :340)
- Modify: `src/app/api/team/invite/route.ts`
- Modify: `src/components/beauty/ProfessionalModal.tsx`
- Create: `src/lib/beauty/proInvite.ts`
- Test: `src/lib/beauty/__tests__/proInvite.test.ts`

**Interfaces:**
- Produces: `validateProfessionalInvite(input: { beautyEnabled: boolean; professional: { company_id: string; user_id: string | null; is_active: boolean } | null; companyId: string }): string | null` — devolve a mensagem de erro ou `null`.
- Body da rota ganha `professionalId?: string`, `canViewClientPhone?: boolean` (obrigatório `professionalId` quando `role === "professional"`).

- [ ] **Step 1: Teste que falha** — `validateProfessionalInvite`: módulo desligado → "O módulo Salão não está habilitado nesta empresa."; cadastro `null` → "Escolha o cadastro do profissional."; de outra empresa → mesma mensagem de cadastro inválido; `user_id` preenchido → "Este profissional já tem acesso ao app."; inativo → "Este profissional está inativo."; válido → `null`.
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3:** Implementar. Rota: com `role === "professional"`, lê `company_modules` (`beauty`) e o cadastro com o `adminClient`, valida com `validateProfessionalInvite` (400 com a mensagem) **antes** de vincular/convidar; depois de obter o `userId`, `update beauty_professionals set user_id, can_view_client_phone`. TeamManager: opção "Profissional parceiro" só se `companyEnabledModules.beauty`; ao escolher, select dos cadastros ativos sem `user_id` e caixa "Pode ver o telefone dos clientes que atende" (desmarcada); não grava `company_user_module_permissions` para esse papel; lista mostra o rótulo "Profissional parceiro" e não oferece trocar papel de/para `professional`. ProfessionalModal: mostra "Com acesso ao app" / "Sem acesso ao app" e o interruptor de telefone (grava `can_view_client_phone`).
- [ ] **Step 4:** `npm test` → PASS; `npx tsc --noEmit` → limpo.
- [ ] **Step 5:** Verificação manual (preview): empresa sem Salão não mostra a opção; convite com cadastro já ligado mostra o erro; convite válido liga o cadastro.
- [ ] **Step 6: Commit** `feat(beauty): convite de profissional parceiro ligado ao cadastro`.

---

### Task 7: Tela "Minha agenda"

**Files:**
- Create: `src/app/beauty/pro/agenda/page.tsx`
- Create: `src/components/beauty/pro/ProAppointmentModal.tsx`, `src/components/beauty/pro/ProBlockModal.tsx`

**Interfaces:**
- Consumes: `pro_my_agenda`, `pro_my_services`, `pro_search_customers`, `pro_save_appointment`, `pro_set_appointment_status`, `pro_save_block`, `pro_delete_block`, `pro_open_order` (Tasks 3–4); `PRO_HOME` (Task 5).

- [ ] **Step 1:** Página: lista do dia com navegação de dias (sem FullCalendar; uma coluna, toque grande), cada agendamento com cliente, serviço, horário, telefone só se vier preenchido, botões de status e "Abrir comanda" (some quando `order_id` existe → vira "Ver comanda", leva a `/beauty/pro/comandas`). Botões "Novo agendamento" e "Bloquear horário". Erros pelos códigos via `translateRpcError` (acrescentar os códigos novos lá).
- [ ] **Step 2:** `npx tsc --noEmit` → limpo.
- [ ] **Step 3:** Verificação manual (preview, 375px e desktop): criar, remarcar, mudar status, bloquear, abrir comanda; conferir que nenhum dado de colega aparece.
- [ ] **Step 4: Commit** `feat(beauty): tela Minha agenda do profissional`.

---

### Task 8: Telas "Minhas comandas" e "Meu extrato"

**Files:**
- Create: `src/app/beauty/pro/comandas/page.tsx`, `src/app/beauty/pro/extrato/page.tsx`
- Create: `src/components/beauty/pro/ProAddServiceModal.tsx`

**Interfaces:**
- Consumes: `pro_open_orders_today`, `pro_my_orders`, `pro_open_order`, `pro_add_service_item`, `pro_remove_item`, `pro_my_statement`, `pro_search_customers`, `pro_my_services`; `periodFromPreset`/`formatBRL`/`formatDateBR` (`src/lib/beauty/commission.ts`).

- [ ] **Step 1:** Comandas: aba "Abertas hoje" (`pro_open_orders_today`, mostra nº e nome do cliente, "Lançar meu serviço"), botão "Nova comanda", aba "Meus atendimentos" (`pro_my_orders` por período: itens dele, subtotal dele, comissão dele; nunca total da comanda).
- [ ] **Step 2:** Extrato: período (presets existentes), cartão "A acertar" (soma de `professional_amount` dos itens `pending` de comandas fechadas), lista de acertos com detalhe linha a linha dos descontos e selo "Pago"/"A pagar".
- [ ] **Step 3:** `npx tsc --noEmit` → limpo.
- [ ] **Step 4:** Verificação manual (preview, 375px e desktop) com prof1 e prof2 na mesma comanda: cada um vê só o próprio item; dono fecha a comanda e ela aparece fechada para os dois.
- [ ] **Step 5: Commit** `feat(beauty): telas Minhas comandas e Meu extrato do profissional`.

---

### Task 9: Verificação final

- [ ] **Step 1:** Dono roda `supabase/tests/professional_role_check.sql` completo → `TODOS OS TESTES PASSARAM`.
- [ ] **Step 2:** Teste com logins reais de teste (admin, operador, prof1 com MEI, prof2, outsider): telas do dono intactas; agendamento público `/agendar/...` funciona; prof1 chamando `fetch` direto na API REST do Supabase com o próprio token em `receivables`, `beauty_orders` e `customers` → `[]`.
- [ ] **Step 3:** `npm test`, `npx tsc --noEmit`, `npm run build` → sem erros.
- [ ] **Step 4:** Rodar `/security-review`; corrigir achados.
- [ ] **Step 5:** Atualizar a tabela de status em `docs/PLANEJAMENTO_NOVOS_MODULOS.md` (fases do salão). Commit `docs: status do modulo salao`.
