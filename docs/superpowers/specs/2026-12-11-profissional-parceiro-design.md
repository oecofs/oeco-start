# Desenho — Perfil "Profissional parceiro" no módulo Salão

Data: 11/12/2026 · Branch: `feature/beauty`

## Por que

O Oeco Start está entrando no mercado de salões (ainda sem clientes salão). O argumento de venda
para o dono é: **o parceiro usa o app, mas não vê o faturamento do salão nem os ganhos dos colegas**,
e o dono não perde a clientela quando um parceiro sai. Isso precisa ser garantido no **banco de dados**
(RLS/funções), não só escondendo telas, e continuar garantido quando novos módulos forem criados.

Visão de produto: o profissional pode, além disso, **comprar o Oeco Start para o MEI dele**. Isso é
uma empresa separada no sistema (o app já suporta um login com várias empresas e troca entre elas),
com financeiro completo e nada do salão.

## Objetivos

1. Novo papel na empresa: **`professional`** ("Profissional parceiro"), ligado a um cadastro de
   `beauty_professionals` (campo `user_id`, que já existe).
2. O profissional convidado pode:
   - ver e gerenciar **a própria agenda**: criar, remarcar, mudar status (em atendimento, concluído,
     faltou, cancelado) dos agendamentos **dele**;
   - criar **bloqueios** (folga/compromisso) na própria agenda;
   - **abrir comandas** e lançar **os próprios serviços** nelas, para os clientes dele;
   - ver o **próprio extrato de comissões** (somente leitura: acertos e itens dele).
3. O dono/recepção (admin/operator) **fecha e recebe** a comanda. O profissional nunca fecha,
   nunca recebe, nunca toca no financeiro.
4. **Telefone dos clientes:** escolha do dono **por profissional**; padrão = **esconder**.
   Com a permissão ligada, ele vê o telefone só dos clientes que atende (tem agendamento ou item de
   comanda com ele).
5. O perfil "Profissional parceiro" **só aparece** na tela de convite de empresas com o módulo
   Salão (`beauty`) habilitado.

## Não-objetivos (agora)

- Profissional fechar comanda ou registrar recebimento (decidido: opção A, o dono fecha).
- Calculadora de precificação na visão do profissional convidado. Ela fica para quando ele tiver
  a própria empresa (MEI), onde o módulo Salão funciona normalmente — nada a construir aqui.
- Integração automática entre o extrato do salão e o financeiro do MEI do profissional.
- CRM para o profissional (o CRM segue só do dono).
- Notificações (WhatsApp/e-mail) para o profissional.
- Produtos de revenda na comanda pelo profissional (o dono adiciona no fechamento).

## Anti-objetivos (seria fracasso mesmo "funcionando")

- O profissional conseguir ler, por qualquer caminho (tela, API do Supabase com o token dele),
  contas a receber/pagar, extratos, cartões, NFS-e, obras, estoque/custos, itens ou valores de
  comandas de colegas (além do nome do cliente das comandas abertas no dia), totais do salão, comissões de colegas, CRM, ou telefone de cliente sem permissão.
- O dono/admin/operador/visualizador perder qualquer acesso que tem hoje.
- Quebrar o agendamento público (`/agendar/...`).
- Um módulo/tabela novo no futuro nascer aberto para o profissional.

## Como funciona hoje (o que o desenho toca)

- Papéis em `user_companies.role`: `master | admin | operator | viewer` (CHECK em 005).
- Quase todas as tabelas usam a política `has_company_access(auth.uid(), company_id)` (definição
  mais recente nas migrations 008/009; ~24 migrations usam). Ela retorna TRUE para qualquer membro
  da empresa — e **também para registros com `company_id IS NULL`** (legado).
- Inserções sensíveis usam `has_company_role(uid, company, ARRAY[...])`.
- Módulos visíveis por usuário: `get_user_accessible_modules` (036) + `company_user_module_permissions`.
- Convite: `src/components/TeamManager.tsx` → `src/app/api/team/invite/route.ts`.
- Telas do salão (agenda, comandas, comissões) leem as tabelas diretamente pelo cliente Supabase.
- `CompanyContext` já carrega o papel **por empresa** (`matchingUc.role`).

## Abordagens consideradas

1. **Fechado por padrão** — *escolhida.* `has_company_access` passa a retornar FALSE quando o papel
   do usuário naquela empresa é `professional`. Assim ele perde acesso a tudo de uma vez (inclusive
   módulos futuros) e abrimos só o que é dele, por funções de banco dedicadas e telas próprias.
   Prós: o erro possível é "ele não vê", nunca "ele vê demais"; permite esconder telefone (coluna).
   Contras: telas do profissional são versões à parte, não as do dono com filtro.
2. **Aberto com exceções** — manter o acesso geral e acrescentar "menos o profissional" tabela por
   tabela. Rejeitada: toda tabela nova nasce aberta para ele; RLS não esconde coluna (telefone).
3. **Só esconder do menu** — rejeitada: não protege nada no banco.

## Desenho

### Banco (uma migration nova, `055_beauty_professional_role.sql`, idempotente, rodada à mão)

- Permitir `professional` no CHECK de `user_companies.role`.
- `beauty_professionals.can_view_client_phone BOOLEAN NOT NULL DEFAULT false`.
- Garantir **um login por cadastro** e **um cadastro por login por empresa** (índice único
  parcial em `(company_id, user_id) WHERE user_id IS NOT NULL`).
- `has_company_access`: se o usuário tem papel `professional` naquela empresa → FALSE.
  (master continua TRUE.) `has_company_role` não precisa mudar: listas atuais não incluem `professional`.
- **Leituras que precisam continuar funcionando para o profissional:** a própria linha em
  `user_companies`, a linha da empresa em `companies` (nome, módulos), e o que o `CompanyContext`/
  `Navigation` leem ao abrir o app. Auditar cada política que usa `has_company_access` em
  `companies`, `user_companies`, `company_modules`, `company_user_module_permissions`, `settings`.
- `get_user_accessible_modules`: para `professional`, só `beauty`, sem edição geral.
- **Funções dedicadas** (`SECURITY DEFINER`, `search_path = public`, checam
  `auth.uid()` → papel `professional` → `beauty_professionals.id` daquele usuário naquela empresa;
  nunca recebem o id do profissional como parâmetro confiável):
  - `pro_my_agenda(company, from, to)` → agendamentos e bloqueios **dele**; telefone só se
    `can_view_client_phone` e o cliente é dele, senão NULL.
  - `pro_save_appointment(...)`, `pro_set_appointment_status(id, status)` — só nos dele; mesmas
    validações de conflito/bloqueio do `confirm_appointment_atomic`. Status permitidos:
    `confirmed, in_progress, completed, canceled, no_show`.
  - `pro_save_block(...)`, `pro_delete_block(id)` — só nos dele.
  - `pro_search_customers(company, termo)` → nomes de clientes do salão (telefone pela regra acima),
    limite de resultados, para abrir comanda/agendamento para cliente existente.
  - `pro_open_order(company, customer...)` → cria comanda `open` com `opened_by_professional_id`.
  - `pro_open_orders_today(company)` → comandas `open` do dia: só número e **nome do cliente**
    (sem itens de colegas, sem valores), para ele lançar o serviço na comanda que já existe.
  - `pro_add_service_item(order, service)` / `pro_remove_item(item)` — só itens dele, em comanda
    `open` que ele abriu **ou** aberta hoje; preço vem do catálogo (`beauty_services.price`),
    comissão pela **regra única** (abaixo); copia a
    ficha técnica de insumos como o fluxo atual faz (`copyServiceMaterialsToOrderItem` — mover a
    lógica para o banco ou chamar o equivalente).
  - `pro_my_orders(company, period)` → comandas onde ele tem itens, mostrando **só os itens dele**
    e o subtotal dele; sem totais da comanda, sem forma de pagamento.
  - `pro_my_services(company)` → catálogo (nome, duração, preço), sem custo/ficha.
  - `pro_my_statement(company, period)` → acertos e itens **dele** (valores do repasse dele).
- Nenhuma dessas funções devolve dados financeiros do salão.

### Regra única de comissão (decidida em 11/12/2026)

`% do serviço` (`beauty_services.default_commission_pct`) se preenchida; senão `% do profissional`
(`beauty_professionals.default_commission_pct`); senão 50%. Hoje há duas regras diferentes
(`ComandaDetailsModal.tsx` prioriza o profissional; `agenda/page.tsx` prioriza o serviço). Corrigir as
telas do dono para a mesma regra, de preferência numa função só em `src/lib/beauty/commission.ts`,
e usar a mesma regra nas funções `pro_*` do banco. Comandas já gravadas não são recalculadas.

### App

- **Convite (TeamManager + rota de convite):** opção "Profissional parceiro" só quando o módulo
  `beauty` está habilitado na empresa. Ao escolher: selecionar o cadastro de profissional (só os sem
  login) e a caixa "Pode ver o telefone dos clientes que atende" (desmarcada). A rota grava o papel,
  liga `beauty_professionals.user_id` e o flag. A rota valida no servidor que o módulo está habilitado
  e que o cadastro é da mesma empresa e está livre.
- **Cadastro do profissional (ProfessionalModal):** mostra se tem login ligado e permite ao dono
  ligar/desligar "ver telefone". Desligar acesso = remover da equipe (fluxo atual); o histórico fica.
- **Telas do profissional** (rotas próprias, ex.: `/beauty/pro/agenda`, `/beauty/pro/comandas`,
  `/beauty/pro/extrato`), usando só as funções `pro_*`. Menu mostra apenas essas três quando o papel
  na empresa ativa é `professional`. Entrar em qualquer outra rota leva para `/beauty/pro/agenda`.
  Mobile-first; modais seguem `.agents/rules/mobile_modals.md`.
- **Telas do dono:** comanda aberta pelo profissional aparece normalmente para o dono fechar.

### Profissional que também é cliente (MEI)

Mesmo login, outra empresa onde ele é `admin`. Como o papel é por empresa, nada muda lá. Garantir
que trocar de empresa recalcula menu/rotas pelo papel da empresa ativa.

## Restrições

- Next.js 14 App Router, Supabase, Vercel. Migrations rodadas à mão no SQL Editor; precisam ser
  idempotentes e não podem quebrar o que já roda em produção.
- O projeto não tem testes automatizados. Verificação de segurança deve ser feita com usuários de
  teste reais no Supabase (um admin, um operador, dois profissionais de uma empresa, um usuário de
  outra empresa), testando as chamadas diretas à API com o token de cada um, não só as telas.
- Rodar `/security-review` antes de publicar (regra do projeto).

## Calls do construtor / decisões minhas (para o dono conferir)

- Telefone "dos clientes que atende" = cliente com agendamento ou item de comanda com ele.
- Profissional lança só serviços; produtos de revenda ficam com o dono.
- **Comandas (decidido):** ele lança serviço nas comandas que abriu e nas abertas no dia, vendo
  delas só o nome do cliente; uma visita = uma comanda, mesmo com vários profissionais.
- Profissional não vê nem ajusta insumos/custos da ficha técnica.
- Profissional pode criar agendamento para cliente novo digitando nome e telefone (ele já sabe o
  telefone; o sistema não o expõe depois se ele não tiver permissão).
- Telas próprias em `/beauty/pro/*` em vez de reaproveitar as do dono.
- **Extrato:** mostra linha a linha o que foi descontado **do repasse dele** (parte dele no desconto,
  taxa de cartão e insumos aplicados a ele), como a Lei 13.352 pede. Não mostra o faturamento do
  salão, a parte do salão, nem a ficha técnica/custo unitário dos insumos.
- **Busca de clientes** (`pro_search_customers`): só nos clientes que ele já atendeu. Para cliente
  que ele nunca atendeu, digita nome e telefone; o servidor liga ao cadastro existente se o telefone
  bater, sem revelar nada dele.
- **Agendamento concluído não abre comanda sozinho:** a agenda dele tem o botão "Abrir comanda"
  (como na do dono), que cria a comanda com o serviço do agendamento já lançado.

## Pontos para o construtor verificar antes de começar

- Definição **viva** de `has_company_access`/`has_company_role` no Supabase (pode diferir das
  migrations 008/009) e lista de todas as políticas que a usam.
- Registros com `company_id IS NULL` hoje visíveis a qualquer usuário logado: verificar se existem
  em tabelas financeiras; se existirem, o profissional (e qualquer login) os veria. Tratar antes de
  liberar convites de profissional.
