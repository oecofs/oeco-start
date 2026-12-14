# Período e saldo na tela de Transações — Desenho

Data: 14/12/2026 · Status: aguardando aprovação

## Por quê

O dono quer conferir se as transações importadas subiram certo e se batem com o extrato do banco. Hoje a tela só mostra o mês inteiro e não mostra saldo nenhum.

## Objetivos

1. **Período:** além do mês, ver um dia só ou um intervalo de datas ("de" / "até").
2. **Saldo, opção A (escolhida):**
   - No topo, um quadro por conta marcada: **Saldo inicial · Entradas · Saídas · Saldo final** do período mostrado.
   - Com mais de uma conta marcada, também aparece um quadro **Total**.
   - Com **uma conta só** marcada, a lista ganha uma linha **"Saldo ao fim de DD/MM: R$ X"** depois do último lançamento de cada dia, igual ao extrato do banco.

## Fora deste trabalho

- **Bloqueio do mês fechado.** O dono definiu: "Finalizar conciliação" = mês fechado; depois disso **nenhum usuário edita a conciliação daquele mês até um Master desbloquear**. Hoje isso não existe: o botão só grava os saldos em `bank_account_monthly_closures`, e nenhum mês foi fechado até agora. Vira um trabalho separado, logo depois deste.
- Não muda importação, regras, categorização nem relatórios.

## Como funciona hoje (o que foi olhado)

- `src/app/transactions/page.tsx` busca `transactions` por `month_ref = selectedMonth`, usando o `MonthSelector` (`YYYY-MM`).
- O filtro de contas (`selectedAccountIds`) é aplicado no navegador.
- O "Finalizar conciliação" aparece quando tudo está conciliado e abre o `FinalizeReconciliationModal(monthRef)`.
- As 11 contas ativas têm `initial_balance` e `initial_balance_date`. Nenhuma transação tem data anterior à data do saldo inicial.
- `src/lib/ledger/closures.ts` (usado no Dashboard e nos KPIs) calcula o saldo de abertura como `initial_balance` + soma das transações anteriores.

## Abordagens consideradas

1. **O banco calcula o saldo (escolhida).** Uma função no Supabase devolve o saldo de cada conta antes de uma data.
   - Rápida e certa com qualquer volume.
   - Respeita o RLS.
   - Custa uma migration (066).
2. **A tela soma tudo no navegador.** Fica mais lenta com o tempo, e o Supabase entrega no máximo 1.000 linhas por busca: o saldo poderia sair errado sem aviso.
   - Descartada: a tela serve justamente para conferir se o saldo bate.

## Desenho

### Banco: migration `066_account_balances_before.sql`

- Função `account_balances_before(p_company_id uuid, p_date date)`.
- Devolve `(bank_account_id, balance)` de cada conta ativa da empresa.
- `balance` = `initial_balance` + soma de `transactions.amount` com `date < p_date`.
- É a **mesma regra** do `closures.ts`, para os números baterem com o Dashboard.
- Roda como `SECURITY INVOKER`, sem `SECURITY DEFINER`: o RLS de `bank_accounts` e `transactions` decide o que a pessoa enxerga, e uma empresa nunca soma contas de outra.
- Tem `SET search_path = public` e `GRANT EXECUTE` para `authenticated`.
- Precisa estar no banco **antes** do código chegar à `main`. Claude roda a migration quando o dono autorizar.

### Tela

- **Seletor:** o `MonthSelector` continua sendo o padrão. Ao lado dele entra um botão **"Período"** com dois campos de data, "de" e "até".
  - Um dia só = a mesma data nos dois campos.
  - "Voltar ao mês" retorna ao modo mês.
  - O período fica na URL (`?de=AAAA-MM-DD&ate=AAAA-MM-DD`), como já acontece com `?aba=regras`.
- **Busca:** no modo período, a tela usa `date between de e ate` em vez de `month_ref`.
  - Usa paginação de 1.000 em 1.000, para períodos longos não cortarem linhas.
  - Os recebíveis do mês, que alimentam as sugestões de vínculo, passam a usar o mesmo intervalo.
- **Saldo:**
  - Saldo inicial = resultado da função na data "de" (no modo mês, dia 1).
  - Entradas, saídas e saldo final = soma das transações carregadas, por conta.
  - O saldo por dia é calculado em sequência a partir do saldo inicial.
  - Transferências internas **entram** no saldo, porque o dinheiro saiu ou entrou na conta de verdade, como no extrato.
  - Os filtros de status e de tipo da tela (pendentes, receitas…) **não mudam o saldo**. Eles só escondem linhas, e a linha de saldo do dia continua aparecendo. Assim o saldo sempre corresponde ao extrato.
- **Finalizar conciliação:**
  - Só aparece no modo mês.
  - No modo período ele some, porque o fechamento é mensal.
- **Exportar CSV:** no modo período, o arquivo sai com o intervalo no nome.
- **Celular:** os quadros de saldo empilham. A linha de saldo do dia ocupa a largura toda.

### Testes

- Função pura (TS) que, a partir do saldo inicial e das transações, monta os totais e o saldo ao fim de cada dia, com testes no Vitest. Casos:
  - dia sem movimento
  - várias contas
  - transferência interna
  - período de um dia só
- Script SQL de conferência em `supabase/tests/`. Ele compara o resultado da função com a soma direta, para uma conta.

## Fica a critério de quem constrói

- Visual exato dos quadros: seguir os cards já usados na tela e no Dashboard.
- Ícones e textos curtos, sempre em português.
