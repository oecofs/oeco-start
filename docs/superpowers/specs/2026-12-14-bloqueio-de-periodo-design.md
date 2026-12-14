# Finalizar e bloquear o período — Desenho

Data: 14/12/2026 · Status: aguardando aprovação

## Por quê

O mesmo botão "Finalizar conciliação" hoje serve a duas visões diferentes:

- **Cliente que usa o sistema sem a Oeco:** finalizar é só uma informação para ele: "conferi e fechei este mês". Não deve impedir nada.
- **Oeco (o master):** fechar um período quer dizer "a Oeco revisou e o mês está totalmente fechado". A partir daí, **nada pode mudar** nas transações daquele mês até o master desbloquear, nem mesmo pelo próprio master.

Hoje nenhuma das duas visões funciona direito. Veja "Defeitos atuais".

## O que o dono decidiu

1. O botão **"Finalizar conciliação" continua aparecendo para todo mundo**, como hoje, e continua sendo só informativo.
2. Existe um **segundo botão, "🔒 Bloquear período"**. Ele **só aparece para o master** e **só depois que o mês foi finalizado**.
3. Com o período bloqueado, **ninguém altera transações daquele mês**, nem o master. Para mexer, o master precisa **desbloquear** antes.
4. A trava fica **no banco de dados** (opção 1), porque mais de 10 lugares alteram transações:
   - telas: Transações, Importação, Cartões, A Pagar, Recebíveis, Processos;
   - rotas de API de cartões;
   - a função que recalcula "Conciliada".

## Objetivos

- **Finalizar (todos):** grava que a empresa X finalizou o mês M, com quem finalizou e quando.
  - Não trava nada.
  - Continua gravando os saldos de fechamento de cada conta (`bank_account_monthly_closures`) e gerando os recebíveis recorrentes do mês seguinte, como hoje.
  - Continua mandando o webhook ao CFO, como hoje.
- **Bloquear (master):** só é possível com o mês finalizado. Grava quem bloqueou e quando.
- **Desbloquear (master):** volta o mês ao estado "finalizado". Grava quem desbloqueou e quando.
- **Histórico:** todo bloqueio e desbloqueio fica registrado, inclusive os anteriores, para saber quando um mês fechado voltou a mudar.
- **Na tela:** o estado do mês fica visível, e os controles de edição ficam desligados nos meses bloqueados.
- **Mensagem clara:** quem tentar alterar um mês bloqueado, por qualquer tela, recebe "Este mês está bloqueado pela Oeco. Peça ao master para desbloquear." O sistema nunca pode parecer que salvou.

## Fora deste trabalho

- Travar a edição de contas a pagar, recebíveis ou outros cadastros em si. A trava é nas **transações bancárias** do mês (apagar um cadastro usado nelas é impedido; ver "Pontos de atenção").
  - Exceção: uma ação que altera a transação, como vincular um pagamento ou recebimento, fica bloqueada porque mexe na transação.
- Botão do cliente para "desfazer a finalização". Não foi pedido; finalizar de novo continua possível, como hoje.
- Configurar por empresa se ela é "atendida pela Oeco". O tipo de fechamento é decidido **por quem clica**.

## O que não pode acontecer (seria falha mesmo "funcionando")

- Um mês bloqueado muda sem que um desbloqueio tenha sido registrado antes.
- Um cliente (admin ou operador) consegue bloquear ou desbloquear, por exemplo chamando o banco direto.
- Uma tela mostra a alteração como salva quando o banco recusou (atualização otimista sem conferir erro).
- Mudar a categoria de uma categoria-pai quebra porque o recálculo de "Conciliada" (migration 058) tenta mexer em transações de um mês bloqueado.

## Defeitos atuais que entram neste trabalho

1. **O "Finalizar" não diz de qual empresa é o mês.**
   - `FinalizeReconciliationModal` insere em `reconciliation_status` sem `company_id`.
   - Ele procura o registro existente só por `month_ref`, sem filtrar a empresa. Para o master, que vê 13 empresas, ele pode achar o mês de **outra** empresa.
   - Dos 8 registros que existem, 6 estão sem empresa.
   - Com o RLS atual (`has_company_access(auth.uid(), company_id)`), um insert sem empresa provavelmente nem passa mais.
2. **Os saldos de fechamento nunca foram salvos.** `bank_account_monthly_closures` está vazia: 0 linhas. O `upsert` em `src/lib/ledger/closures.ts` (`computeAndSaveMonthlyClosures`) falha ou nunca é alcançado, e o erro só vai para o console. Quem construir descobre a causa e corrige.
   - Atenção: a migration 058 já usa essa tabela para "mês fechado" ao recalcular "Conciliada". Ver "Pontos de atenção".

## Abordagens consideradas

1. **Trava no banco (escolhida).**
   - Um trigger em `transactions` recusa INSERT, UPDATE e DELETE em mês bloqueado.
   - Bloquear e desbloquear passam por funções que conferem o master.
   - As telas mostram o estado e traduzem o erro.
   - Não tem brecha: uma tela nova já nasce bloqueada.
2. **Bloqueio só nas telas.** Descartada: são mais de 10 caminhos de escrita, inclusive rotas de API, e basta um esquecido para o mês mudar.

## Desenho

### Dados (migration nova, `067_period_lock.sql`)

- **`reconciliation_status`** continua sendo "o estado do mês da empresa". Uma linha por `(company_id, month_ref)`.
  - Acrescentar `locked_at timestamptz`, `locked_by uuid` e `changed_after_finalize_at timestamptz`.
  - Acrescentar uma restrição única em `(company_id, month_ref)`, só para linhas com empresa.
  - Antes disso, os 2 registros duplicados de Nissi jan/2025 viram 1.
- **Os 6 registros sem empresa** ficam como estão, invisíveis pelo RLS. Não bloqueiam nada.
- **Os registros com empresa que já existem** (Nissi jan/2025) ficam **só finalizados**: `locked_at` vazio. Nenhum mês amanhece bloqueado.
- **`period_lock_events`** (nova): `id, company_id, month_ref, action ('lock'|'unlock'), user_id, created_at`.
  - RLS: leitura para quem tem acesso à empresa.
  - Escrita só pelas funções abaixo.

### Regras no banco

- **`lock_period(p_company_id, p_month_ref)`**
  - `SECURITY DEFINER`, `search_path = public`.
  - Exige `is_master(auth.uid())`.
  - Exige um registro finalizado (`status = 'sent_to_cfo'`) daquela empresa e mês, ainda sem bloqueio.
  - Grava `locked_at` e `locked_by`, e acrescenta um evento `lock`.
- **`unlock_period(p_company_id, p_month_ref)`**
  - Exige master.
  - Limpa `locked_at` e `locked_by` e acrescenta um evento `unlock`.
  - O mês volta a "finalizado".
- **Proteção da tabela `reconciliation_status`**
  - Um trigger impede mudar `locked_at` ou `locked_by` fora dessas funções. Um cliente não consegue bloquear nem desbloquear com um UPDATE direto.
  - O mesmo trigger impede apagar ou "re-finalizar" (voltar para `in_progress`) o registro de um mês bloqueado.
- **Trigger em `transactions` (BEFORE INSERT/UPDATE/DELETE)**
  - Recusa com o código `PERIODO_BLOQUEADO` quando o mês da linha antiga ou da linha nova está bloqueado para aquela empresa. O mês vem de `month_ref`, ou de `date` se faltar.
  - Assim também se impede **mover** uma transação para dentro ou para fora de um mês bloqueado.
  - Vale para todos, inclusive o master.
- **Aviso "alterado depois de finalizado"**
  - Um trigger AFTER em `transactions` preenche `changed_after_finalize_at` quando um mês finalizado (e não bloqueado) recebe criação, edição ou exclusão de transação.
  - Finalizar de novo limpa esse aviso.

### Telas

- **Transações, modo mês:** abaixo da lista, onde hoje aparece "Finalizar conciliação", entra uma faixa de estado:
  - mês aberto → nada muda; o botão "Finalizar conciliação" aparece como hoje, quando tudo está conciliado;
  - finalizado → "✅ Finalizado por {nome} em {data}". Se houve mudança depois: "⚠️ alterado depois de finalizado em {data}". Para o master, aparece o botão **"🔒 Bloquear período"**, com confirmação;
  - bloqueado → faixa no **topo** da lista: "🔒 Período bloqueado pela Oeco em {data}". Os selects, botões de editar, vincular e apagar ficam desligados. Para o master, aparece o botão **"Desbloquear"**, com confirmação.
- **Transações, modo período:** as linhas de meses bloqueados mostram 🔒 e ficam sem edição. Não aparece botão de bloquear nem de desbloquear, porque bloquear é por mês.
- **Importação de extrato:** antes de gravar, avisa quais transações caem em mês bloqueado e não as importa. O resto importa normalmente.
- **Outras telas** (A Pagar, Recebíveis, Cartões, Processos e rotas de API): toda escrita em `transactions` passa a conferir o erro. Quando o erro for `PERIODO_BLOQUEADO`, a tela mostra a mensagem acima e **desfaz a mudança otimista**.
  - Onde a ação mexe primeiro em outra tabela e depois na transação (por exemplo, a baixa de uma conta a pagar), conferir o bloqueio **antes** de começar, para não deixar meio salvo.
- **O modal "Finalizar"** passa a gravar e procurar o estado **sempre com `company_id`**.

## Pontos de atenção para quem constrói

- **Recálculo de "Conciliada" (058).** O trigger de categorias atualiza `is_reconciled` de transações em meses sem saldo de fechamento salvo. Com a trava nova, ele precisa **também pular os meses bloqueados**. Senão, mudar uma categoria-pai dá erro.
- **Saldos de fechamento.** Corrigir o salvamento (defeito 2) faz a 058 parar de recalcular os meses finalizados, porque ela usa essa tabela como "mês fechado". Isso é o comportamento esperado: o mês finalizado não muda de status sozinho.
- **Apagar cadastros usados num mês bloqueado (decisão do dono: impedir).**
  - Apagar categoria, conta bancária, conta a pagar, recebível, fatura ou parcela de cartão, ou processo **não é permitido** quando alguma transação de mês bloqueado aponta para ele. Os `ON DELETE SET NULL` cairiam no trigger e mudariam o mês.
  - A tela correspondente mostra: "Este cadastro é usado num mês bloqueado pela Oeco. Peça ao master para desbloquear."
  - Essas telas também conferem o erro e não podem parecer que apagaram.
- **Saldos de fechamento desatualizados (decisão do Claude).** Toda criação, edição ou exclusão de transação num mês sem bloqueio **apaga os saldos de fechamento salvos daquele mês e dos meses seguintes** da mesma conta. Com isso, Dashboard e KPIs voltam a calcular ao vivo, em vez de usar um saldo velho. Finalizar de novo grava os saldos outra vez. Não há preenchimento retroativo: os saldos só são salvos a partir dos próximos "Finalizar". O saldo da tela de Transações (066) já calcula sempre ao vivo.
- **Excluir a empresa inteira (decisão do Claude).** A exclusão em cascata de uma empresa apaga as transações dela mesmo com meses bloqueados. Excluir a empresa é uma ação do master, e travar isso impediria remover uma empresa. O trigger reconhece esse caso: a empresa já não existe mais na hora da exclusão.
- **Impersonação.** Quando o master está "vendo como" outro usuário, `isMaster` é falso na tela, então os botões de bloquear e desbloquear não aparecem. No banco vale o usuário real.

## Testes esperados

- **Script SQL de conferência:**
  - cliente não consegue bloquear, desbloquear nem mudar `locked_at` direto;
  - transação de mês bloqueado não pode ser criada, editada, apagada nem movida, nem pelo master;
  - desbloquear libera;
  - os eventos ficam registrados;
  - recalcular categoria-pai não quebra com mês bloqueado.
- **Vitest:** a lógica pura que decide o estado do mês e quais botões aparecem (aberto, finalizado, alterado, bloqueado; master ou não).
- **No navegador:** finalizar, bloquear (como master), tentar editar (ver a mensagem), desbloquear, editar, ver o aviso "alterado depois de finalizado".

## Fica a critério de quem constrói

- Texto exato das confirmações e o visual da faixa, seguindo o padrão de cards e faixas da tela.
- Como agrupar as escritas das outras telas para conferir o erro. Pode ser um helper comum.
