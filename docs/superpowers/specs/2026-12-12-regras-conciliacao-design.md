# Regras de conciliação bancária + correção do status "Conciliada"

Data: 2026-12-12 · Status: rascunho para aprovação

## Por que

Hoje a tela de Transações sugere categorias de dois jeitos que o dono do app não controla: comparando com o histórico e com uma lista fixa de padrões no código (`UNIVERSAL_PATTERNS` em `src/lib/categorizer.ts`). Não existe uma regra que a empresa crie, veja e ajuste. Além disso, o status "Conciliada" está frouxo: uma transação vira conciliada só por ter a categoria principal ou por estar vinculada, e as transferências entre contas aparecem como "Pendente" em parte das telas.

O trabalho tem duas partes independentes, feitas nesta ordem:

1. **Parte 1:** corrigir quando uma transação conta como conciliada (menor, vem primeiro).
2. **Parte 2:** regras de conciliação criadas pela empresa, numa subaba "Regras" dentro de Transações.

---

## Parte 1: quando uma transação é "Conciliada"

### Regra nova (decidida pelo dono)

Uma transação está conciliada quando:

- é **transferência entre contas** (`is_internal_transfer = true`); ou
- tem `category_id` apontando para uma categoria **sem filhas**. Isso cobre os dois casos: subcategoria escolhida, ou categoria principal que não tem subcategorias.

Em qualquer outro caso, ela fica **pendente**:

- sem categoria;
- só com a categoria principal, quando essa categoria tem subcategorias;
- vinculada a uma conta a pagar ou a receber, mas sem categoria completa.

Vínculo com conta a pagar ou a receber, ou com parcela de cartão, **não basta** sozinho.

Observação: o app grava em `category_id` a subcategoria, quando há uma escolhida. Então "categoria completa" é o mesmo que "a categoria gravada não tem filhas".

### Como (decisão minha: uma regra só, no banco)

- **Trigger no Postgres** (`BEFORE INSERT OR UPDATE` em `transactions`). Ele calcula `is_reconciled` sempre que mudar `category_id` ou `is_internal_transfer`, e ignora o valor que o cliente mandar.
  - Por quê: hoje há pelo menos 8 lugares que gravam `is_reconciled` na mão: a tela de transações e as rotas `cards/anticipate`, `cards/settle`, `cards/auto-reconcile-bank`, entre outros. Com a regra num lugar só, nenhum caminho escapa dela.
- **Trigger em `categories`:** quando uma categoria ganha ou perde a primeira subcategoria, recalcula as transações que apontam para ela.
  - Exemplo: a empresa cria uma subcategoria debaixo de "Aluguel". As transações classificadas só como "Aluguel" voltam a ficar pendentes.
- **Tela de Transações:**
  - a atualização otimista usa a mesma regra, por meio de uma função `isReconciled(trx, categories)` em `src/lib`;
  - todos os pontos que leem só `is_reconciled` passam a ler o campo do banco, que já inclui as transferências. São eles: o selo da linha, o export CSV e `reports/diagnostics.ts`.
  - A expressão `is_reconciled || is_internal_transfer`, que aparece espalhada pelo código, pode continuar. Ela fica redundante, mas não está errada.
- **Marcar como transferência:** hoje grava `is_reconciled: false`. Passa a deixar o trigger decidir, e o resultado é conciliada.
- **Rota `auto-reconcile-bank`:** hoje marca como conciliada sem categoria. Com o trigger, a transação fica pendente até receber uma categoria completa. Isso é o comportamento desejado.

### Dados que já existem

Uma migration recalcula `is_reconciled` nas transações existentes, **exceto nas de meses já fechados**. Decisão do dono: não mexer nos fechados.

"Mês fechado" quer dizer que existe uma linha em `bank_account_monthly_closures` com a mesma empresa, a mesma conta bancária e o mesmo `month_ref` da transação. Essas transações ficam com o status que têm hoje, para que a "foto" do fechamento continue batendo com os dados.

O trigger em `categories`, que roda quando uma categoria ganha ou perde a primeira subcategoria, também pula as transações de meses fechados.

O trigger em `transactions` continua valendo para qualquer edição feita à mão numa transação, mesmo em mês fechado. Se a pessoa mexer, vale a regra nova.

---

## Parte 2: regras de conciliação

### O que é uma regra

Cada regra pertence a **uma empresa** e tem:

| Campo | Opções |
|---|---|
| Sentido | Entrada ou Saída |
| Texto da descrição | **Exato** ou **Contém** + o texto |
| Valor | **Qualquer**, **Exato** (R$ X) ou **Faixa** (de R$ X a R$ Y) |
| Resultado | categoria, subcategoria e centro de custo |
| Situação | Ativa, Pausada ou Ignorada (sugestão recusada) |

O valor é comparado sempre **positivo**: o sentido já diz se é entrada ou saída.

A comparação de texto ignora maiúsculas e minúsculas, acentos e espaços repetidos. Decisão minha: **não** usar a remoção de "ruídos bancários" (PIX, TED...) que o motor atual usa. Numa regra feita pela pessoa, o texto que ela digitou é o que vale.

### Confiança (decisão minha: calculada pelo sistema)

A confiança é a soma de duas partes:

- **Texto:** exato = 85, contém = 70.
- **Valor:** exato = +10, faixa = +5, qualquer = +0.
- Limite máximo: 99.

| Texto | Valor | Confiança |
|---|---|---|
| Exato | Exato | 95 |
| Exato | Faixa | 90 |
| Exato | Qualquer | 85 |
| Contém | Exato | 80 |
| Contém | Faixa | 75 |
| Contém | Qualquer | 70 |

Quando mais de uma regra serve, vence a de maior confiança. Se empatar, vence a mais recente. A confiança aparece na tela, mas **não** é um campo editável.

### De onde vêm as sugestões

- As sugestões de categoria na tela de Transações passam a vir **só das regras ativas**.
- O histórico e a lista fixa (`UNIVERSAL_PATTERNS`) deixam de sugerir direto.
- O aviso azul "🪄 X sugestões automáticas" e os botões **Revisar Seleção** e **Aplicar Todas** continuam. A sugestão segue sendo **só sugestão**: nada é aplicado sem a pessoa clicar.
- Ao aceitar uma sugestão, grava `category_id` com a subcategoria, quando a regra tiver uma, e grava o centro de custo. Quem decide se a transação fica conciliada é o trigger da Parte 1.
  - Isso corrige um bug atual: aceitar uma sugestão grava `is_reconciled: true` direto, mesmo sem subcategoria.
- O motivo mostrado na sugestão passa a ser o nome da regra, por exemplo: "Regra: contém 'CEMIG' · 80%".

### O histórico sugere regras

Na subaba Regras, uma seção "Regras sugeridas" analisa as transações **conciliadas** da empresa.

**Agrupamento:** por sentido + categoria final + descrição "limpa". A limpeza usa a função que já existe, `cleanBankDescription`: ela tira PIX/TED, datas e números longos. Assim, "PIX JOAO 12/03" e "PIX JOAO 15/04" caem no mesmo grupo. A limpeza serve **só para agrupar**: o texto da regra sugerida sai das descrições originais, como explicado abaixo.

**Quando sugerir:** um grupo vira sugestão quando tem **3 ou mais** ocorrências (decisão minha) e nenhuma regra ativa, pausada ou ignorada já cobre esse texto e sentido.

**Como a sugestão é montada:**

- **Texto:**
  - se todas as descrições são iguais → "Exato";
  - senão → "Contém" com a parte comum mais longa, que precisa ter pelo menos 4 letras;
  - sem parte comum → o grupo não vira sugestão.
- **Valor:**
  - se todos os valores são iguais → "Exato";
  - se o maior não passa de 1,5× o menor → "Faixa", do menor −10% ao maior +10%, arredondado;
  - senão → "Qualquer".
- **Resultado:** categoria e centro de custo mais frequentes no grupo.

**Ações:** cada sugestão tem os botões **Criar regra** (abre o formulário já preenchido, para revisar) e **Ignorar** (grava a regra com situação "Ignorada", para não voltar a aparecer).

### Tela: subaba "Regras"

No topo da página de Transações entram duas abas: **Transações** (a tela de hoje, sem mudanças de layout) e **Regras**. A aba escolhida fica na URL (`?aba=regras`), para dar para voltar direto nela.

Sketch da aba Regras:

```
[ Transações ] [ Regras ]

Regras sugeridas (3)                                   
┌─────────────────────────────────────────────────────┐
│ Saída · contém "CEMIG" · R$ 180 a R$ 320            │
│ → Despesas Fixas / Energia · 75% · visto 6x          │
│                         [Ignorar] [Criar regra]      │
└─────────────────────────────────────────────────────┘

Minhas regras (12)                      [+ Nova regra]
 Sentido  Texto                 Valor          Resultado              Conf.  
 Saída    exato "ALUGUEL SALA"  R$ 2.500,00    Imóvel / Aluguel       95%  ⋯
 Entrada  contém "IFOOD"        qualquer       Vendas / Delivery      70%  ⋯
 ...                                          (⋯ = Editar, Pausar, Excluir)
```

- No celular, a tabela vira uma lista de cartões.
- **Formulário de regra** (modal seguindo `.agents/rules/mobile_modals.md`):
  - campos: sentido, tipo de texto + texto, tipo de valor + valor(es), categoria → subcategoria (só as do mesmo sentido), centro de custo;
  - embaixo, uma prévia: "Essa regra serve para N transações pendentes deste mês" e a confiança calculada.
- **Atalho na lista de transações:** decisão minha, para não aumentar o escopo **fica fora** nesta versão. Seria o botão "Criar regra a partir desta transação".

### Banco de dados

Uma tabela nova, `bank_rules`:

- `id`
- `company_id`
- `direction` (`income` / `expense`)
- `text_mode` (`exact` / `contains`)
- `text`
- `amount_mode` (`any` / `exact` / `range`)
- `amount_min` e `amount_max` (no modo exato, os dois são iguais)
- `category_id`, que referencia `categories` com `ON DELETE CASCADE`. Apagar a categoria apaga a regra.
- `cost_center`
- `status` (`active` / `paused` / `ignored`)
- `created_by`, `created_at`, `updated_at`

Segurança:

- **RLS:** `has_company_access(auth.uid(), company_id)` para todas as operações, igual a `payable_payments`. Uma empresa nunca vê as regras de outra.
- **Trigger:** confere que a categoria da regra é da mesma empresa. Se não for, a gravação é recusada.

Fica num arquivo de migration novo (`056_bank_rules.sql`, que pode ser o mesmo arquivo da Parte 1 ou separado), idempotente e rodado à mão no Supabase, como os outros.

### Código

- `src/lib/bankRules.ts` (novo), com funções puras: normalizar o texto, ver se uma regra serve para uma transação, calcular a confiança, escolher a melhor regra e gerar as regras sugeridas a partir do histórico.
- `src/lib/categorizer.ts`: as funções de sugestão por histórico e padrões deixam de ser usadas pela tela. Remover o que ficar sem uso.
- `src/app/transactions/page.tsx`: entram as abas e o carregamento das regras, e as sugestões passam a vir de `bankRules`. A aba Regras fica num componente novo (`src/components/BankRulesTab.tsx`) e o formulário em outro (`BankRuleModal.tsx`), para não inchar mais a página, que já tem 2.275 linhas.

### Testes

O projeto já usa o **Vitest** (`npm test`, com um teste existente em `src/lib/beauty/__tests__`). Os testes novos seguem o mesmo padrão e cobrem as funções puras:

- `isReconciled`;
- o casamento de regras;
- o cálculo da confiança;
- a geração de sugestões.

O trigger do banco é testado à mão no Supabase, com um roteiro de casos no plano.

---

## Abordagens consideradas

1. **Onde fica a regra do "Conciliada"**
   - **No banco (trigger) (escolhida).** É um lugar só e cobre as rotas de cartão e qualquer tela futura.
   - **Na tela.** Exige corrigir 8 lugares e qualquer código novo pode esquecer a regra.
2. **Onde as regras rodam**
   - **No navegador, como o motor atual (escolhida).** A tela já carrega as transações do mês e as categorias, e as regras são poucas dezenas.
   - **No banco ou numa rota da API.** Daria para aplicar as regras na importação do extrato, mas é mais trabalho e não foi pedido.
3. **Confiança**
   - **Calculada pelo sistema (escolhida).** É mais simples e as regras ficam comparáveis.
   - **Definida pela pessoa.** Daria mais controle, mas é mais um campo para preencher.

## Fora do escopo

- Aplicar regras sozinho, sem clique, ou já na importação do extrato.
- Regras que vinculam a contas a pagar ou a receber.
- Regras com mais condições (conta bancária, dia do mês, E/OU).
- Botão "criar regra a partir desta transação".

## O que deixaria isso um fracasso

- Uma empresa ver ou usar regras de outra.
- Uma transação aparecer como "Conciliada" sem categoria completa, ou uma transferência aparecer como "Pendente".
- Uma sugestão de regra ser aplicada sem a pessoa clicar.

## Decisões tomadas após a revisão (calls meus, para o dono conferir)

- **Rotas de cartão** (`cards/anticipate`, `cards/settle`, `cards/auto-reconcile-bank`): ficam como estão. As transações que elas criam ou vinculam seguem a regra geral, ou seja, ficam pendentes quando não têm uma categoria completa. Não vou mudar a escolha de categoria dessas rotas.
- **Quem recebe sugestão de regra:**
  - transação **sem categoria** → recebe;
  - transação **só com a categoria principal** → recebe apenas se a regra apontar para uma subcategoria **dessa mesma** categoria principal. Assim a sugestão só completa a escolha, nunca troca;
  - transações conciliadas e transferências → não recebem.
- **Permissão para mexer em regras:** segue o padrão atual de categorias e transações (`has_company_access`). Qualquer membro da empresa pode criar e editar regras. Se no futuro for preciso restringir por papel, isso vale para categorias também e fica fora deste trabalho.

## Perguntas em aberto

Nenhuma.
