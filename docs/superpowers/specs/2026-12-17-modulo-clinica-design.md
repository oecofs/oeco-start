# Módulo Clínica — Desenho

Data: 2026-12-17 · Primeiro cliente: RC Clinic (nutrição e medicina; acompanhamento nutricional e aplicação de medicamentos para performance de atletas)

## 1. Intenção e porquê

A RC Clinic compra materiais e medicamentos e os consome ao prestar serviços. O dono quer que, ao registrar "o paciente V recebeu o serviço Y", o sistema:

1. puxe os materiais que aquele serviço usa (ficha técnica), permitindo ajustar;
2. tire esses materiais do estoque, sabendo **de qual lote** saíram;
3. gere a cobrança no **contas a receber**, aceitando qualquer forma de pagamento (PIX, cartão, pagar depois, pacote);
4. sirva de base para a **emissão da nota fiscal**.

Quem registra no dia a dia é uma **recepcionista/secretária**, que precisa de uma visão enxuta do sistema.

Hoje essa lógica existe só dentro do módulo Salão (`beauty`): ficha técnica (`beauty_service_materials`), comanda (`beauty_orders`), baixa de insumos ao fechar (`src/lib/beauty/materials.ts`). Mas a comanda tem cara e regras de salão, e ao fechar cria **um único recebível já liquidado**, o que não serve para uma clínica.

## 2. Objetivos, não-objetivos e anti-objetivos

**Objetivos (primeira versão)**
- Módulo novo `clinic`, separado do Salão, com linguagem de clínica (Atendimentos, Pacientes, Serviços).
- Catálogo de serviços com ficha técnica de materiais.
- Atendimento: paciente + serviços prestados → materiais puxados da ficha, ajustáveis → baixa de estoque por lote ao concluir.
- Cobrança flexível no contas a receber: pago agora, cartão de crédito parcelado, a receber depois (com parcelas), usar pacote.
- Pacotes flexíveis (ver §6).
- Controle de lote e validade no estoque, ligado item a item (ver §7).
- Precificação de serviços a partir do custo real dos materiais (o dono classificou como **primordial**).
- Acesso enxuto para a recepcionista.
- Nota fiscal emitida a partir dos lançamentos do contas a receber gerados pelo módulo.

**Não-objetivos (agora)**
- Comissões de profissional: não existem em clínica. Não copiar.
- Agenda: segunda etapa.
- Link público de agendamento: depois, sem compromisso.
- Área do profissional (cada médico vê só o seu): depois, quando houver clínica com vários profissionais.
- CRM / aviso de retorno: backlog, sem prioridade.
- Automação de disparos, pré-agendamento e agendamento por IA: ficam com o parceiro externo da RC Clinic. Fora de escopo.
- Plano mensal recorrente (cobrança automática todo mês até cancelar): o desenho de pacotes não deve impedi-lo, mas não será construído agora.

**Anti-objetivos (seria fracasso mesmo funcionando)**
- Quebrar ou mudar o comportamento do módulo Salão ou do Estoque para os salões que já usam.
- Uma cliente (empresa) ver dados de outra.
- A recepcionista precisar mexer no contas a receber à mão para corrigir a forma de pagamento.
- Estoque que não bate: baixa em dobro, baixa sem lote quando o item controla lote, saldo do item diferente da soma dos lotes.

## 3. Restrições

- Next.js 14 App Router, Tailwind, Supabase (Postgres + RLS), deploy na Vercel. Migrations rodadas à mão no Supabase; numeração segue a sequência existente.
- Todo modal/gaveta segue `.agents/rules/mobile_modals.md` (header/body/footer, `max-h-[90dvh]`, bottom sheet no mobile, `text-base sm:text-sm` em inputs, alvos de toque ≥ 44px).
- Toda tabela nova tem `company_id` e RLS. Rodar `/security-review` antes de publicar.
- O módulo Estoque é **compartilhado** com os salões. Mudanças nele devem ser opt-in por item e não alterar o comportamento de itens sem lote.
- A trava de período (migrations 067–069, branch `feature/bloqueio-periodo`, ainda não na `main`) bloqueia lançamentos em meses fechados. **Confirmado pelo dono:** ela chega à `main` antes deste módulo; as migrations novas começam em **070**. Cancelar um atendimento de mês bloqueado é **impedido**, com mensagem dizendo para desbloquear o mês primeiro.
- Permissões por módulo (`company_modules`, `company_user_module_permissions`) hoje só escondem telas; no banco, um usuário `operator` enxerga todos os dados da empresa (`has_company_access` não olha módulo). Ver §9.

## 4. Abordagens consideradas

| Abordagem | Vantagem | Custo |
|---|---|---|
| A. Adaptar a comanda do Salão (nomes por tipo de empresa + cobrança flexível na mesma tela) | Reaproveita código testado; salão também ganharia cobrança flexível | Mexe em tela que salões usam em produção |
| **B. Módulo Clínica separado** | Zero risco para os salões; liberdade para regras de clínica | Lógica parecida em dois lugares; correções não se propagam sozinhas |
| C. Só renomear o Salão | Rápido | Fechamento continua "recebido na hora"; recepcionista corrige pagamentos à mão. Descartada |

**Escolhida pelo dono: B.** Recomendação original era A; o dono preferiu isolar os salões.

Consequência aceita: o módulo Clínica pode **copiar ideias e trechos** do Salão, mas não deve importar componentes de `src/components/beauty` nem depender de tabelas `beauty_*`. Funções puras e genéricas (ex.: arredondamento) podem ir para `src/lib` compartilhado se já não estiverem lá.

## 5. Atendimento (o coração do módulo)

**Fluxo da recepcionista**
1. Abre um atendimento escolhendo o paciente (cadastro de `customers`, criando na hora se não existir).
2. Adiciona os serviços prestados. Cada serviço puxa sua ficha técnica (materiais e quantidades).
3. Ajusta materiais: muda quantidade, remove, adiciona outro material do estoque.
4. Para itens com lote, o sistema sugere o **lote que vence primeiro (com saldo)**; ela pode trocar.
5. Conclui escolhendo a cobrança (§6). Ao concluir:
   - materiais saem do estoque (por lote quando aplicável), com registro no histórico (Kardex);
   - fica gravado qual lote foi usado em qual paciente/atendimento (rastreabilidade);
   - o custo de material de cada serviço é gravado no atendimento;
   - nasce(m) o(s) lançamento(s) no contas a receber, ou é descontada a sessão do pacote.

**Estados:** aberto → concluído; cancelado. Um atendimento concluído não é editado livremente; corrigir é cancelar (estorna estoque, devolve sessão do pacote e cancela/estorna recebíveis ainda não pagos) e refazer. Detalhe do estorno fica para o construtor, respeitando a trava de período.

**Decisão do construtor, com recomendação:** a conclusão (baixa de estoque + recebíveis + pacote) deve ser **atômica**, numa função do banco (RPC `security definer` checando acesso à empresa), e não em várias chamadas do navegador como na comanda do Salão (`materials.ts`), que pode deixar estoque e financeiro pela metade se cair no meio.

**Estoque insuficiente:** avisar e permitir concluir mesmo assim (a aplicação já aconteceu); o lote/item fica sinalizado para ajuste. Não deixar saldo negativo escondido: ou permite negativo explícito, ou registra a diferença — escolha do construtor, desde que visível no painel de estoque.

## 6. Cobrança e pacotes

**Formas de cobrança ao concluir um atendimento**
- **Dinheiro:** um recebível já recebido na data.
- **PIX ou débito na hora:** um recebível **em aberto com vencimento no dia**; vira recebido quando a conciliação o casa com o extrato (a conciliação só casa recebíveis em aberto — `src/app/transactions/page.tsx`). Decidido pelo dono: é assim que eles conciliam.
- **Cartão (crédito, à vista ou parcelado, vendido na maquininha):** decidido pelo dono — a venda vai para o **módulo de Cartões** (`card_sales` / `card_installments`, migration 032), que controla parcelas e taxas; a receita só é reconhecida quando a parcela liquida e passa para o caixa. O módulo Clínica **não** cria recebíveis para cartão quando o módulo de Cartões está habilitado, para não duplicar. Mesmo que a RC Clinic não use Cartões hoje, essa integração precisa funcionar. **Decisão minha:** se a empresa não tiver o módulo de Cartões habilitado, a venda no cartão vira recebíveis em aberto, um por parcela, com datas previstas (30, 60, 90… dias).
- **A receber depois** (PIX/boleto futuro): um ou mais recebíveis em aberto com vencimentos escolhidos.
- **Entrada + parcelas:** combinação das anteriores.
- **Usar pacote:** nenhum recebível novo; desconta sessão(ões) do pacote do paciente.
- Um atendimento pode misturar: serviço A pelo pacote, serviço B cobrado avulso.

Recebíveis usam as colunas já existentes de `receivables` (`customer_id`, `installment_number`, `total_installments`, `contract_id`, `nfse_invoice_id`) e devem guardar a forma de pagamento e o vínculo de volta ao atendimento ou pacote.

**Pacotes (o dono pediu máxima flexibilidade)**
- **Modelo de pacote** (opcional) no catálogo: nome, lista de serviços com quantidade de sessões ou "sem limite no período", prazo opcional, preço sugerido.
- **Pacote vendido** a um paciente: copia do modelo ou é montado do zero; tudo editável na venda. Guarda itens (serviço + sessões contratadas + usadas, ou ilimitado), data de início, validade opcional, preço total, status (ativo, encerrado, vencido, cancelado).
- **Pagamento do pacote:** na venda, com as mesmas formas da tabela acima; os recebíveis nascem na venda, não no uso.
- **Uso:** no atendimento, "usar pacote" lista os pacotes ativos do paciente que cobrem aquele serviço e mostra o saldo. Materiais saem do estoque normalmente.
- **Paciente:** tela/gaveta mostra pacotes, saldo por serviço e validade.
- Pacote vencido com saldo: não bloqueia por padrão; avisa. O que fazer com o saldo é decisão manual.
- O desenho das tabelas não deve impedir um futuro "plano recorrente" (ex.: um tipo de pacote com periodicidade), mas isso não é construído agora.

## 7. Lote e validade (mudança no Estoque compartilhado)

- Nova opção por item: **"controlar lote"**. Desligada por padrão; itens atuais e salões ficam como estão.
- Item com lote ligado tem **vários lotes**: número, validade, quantidade em saldo, custo de entrada.
- `inventory_items.current_stock` continua existindo e deve ser **sempre a soma dos lotes** para itens com lote (manter por gatilho ou função no banco, não pelo navegador).
- Toda **entrada** em item com lote exige número de lote e validade. Ligar a opção num item que já tem saldo exige distribuir o saldo atual em um ou mais lotes (ou um lote "sem identificação" que a clínica corrige).
- **Saída** (atendimento, perda, ajuste) em item com lote sempre aponta o lote. Padrão: o que vence primeiro com saldo; o usuário pode trocar.
- **Painel de vencimentos:** lotes vencendo em 30/60/90 dias e já vencidos, por item e marca, com quantidade e valor parado.
- Movimentações (`inventory_transactions`) passam a guardar o lote quando houver.
- Os campos antigos `batch_number` e `expiration_date` em `inventory_items` ficam como estão para itens sem lote; o construtor decide se migram para o primeiro lote quando a opção é ligada.

## 8. Precificação

A calculadora do Salão (`src/app/beauty/calculadora`) é toda manual e centrada em modelos de salão (comissão, cadeira). A da clínica deve partir do **custo real**: para cada serviço, somar a ficha técnica ao custo médio atual dos materiais (ou do lote mais caro, se o construtor achar mais seguro), e permitir somar taxa de cartão, impostos sobre nota, custo fixo rateado e margem desejada, mostrando preço sugerido vs preço atual. Também ajudar a precificar pacotes (preço do pacote vs soma avulsa). Detalhe de telas e fórmula fica para o construtor; deve ficar claro de onde vem cada número.

## 9. Acesso da recepcionista

O dono ainda vai alinhar hoje o que ela faz. Proposta:
- Ela vê: Atendimentos, Pacientes, Pacotes (vender e consultar), consulta de estoque (saldo e lotes, sem custo), e talvez os recebíveis gerados por ela.
- Ela não vê: extrato bancário, conciliação, contas a pagar, relatórios, KPIs, custos e margens.

**Ponto de segurança:** com as permissões por módulo de hoje, isso só esconde telas; um `operator` consegue ler qualquer tabela da empresa pelo banco.

**Decidido pelo dono: restrição de verdade, no banco.** Seguir o padrão do papel `professional` (migrations 057/060/062): papel novo `receptionist` em `user_companies`, bloqueado em `has_company_access`, que opera só por funções `security definer` específicas (atendimentos, pacientes, pacotes, consulta de estoque sem custo, e o que mais a lista final dela exigir). O convite de usuário e a navegação precisam conhecer o papel novo. O dono ainda vai fechar com a clínica a lista exata do que ela faz; o construtor deve deixar fácil incluir ou tirar uma tela dessa lista.

## 10. Nota fiscal

O módulo de NFS-e já emite a partir de um recebível (`EmitNfseDrawer` aceita `receivableId`; `receivables.nfse_invoice_id`). A primeira versão: no atendimento concluído e no pacote vendido, um atalho "emitir nota" que abre a emissão já preenchida com paciente, serviços e valor. Emissão automática não entra agora.

**Confirmado pelo dono:** a nota acompanha o **dinheiro**, não a sessão.
- Atendimento avulso: uma nota pelo valor do atendimento, ligada ao seu recebível (no parcelado, ao primeiro recebível; os demais ficam marcados como cobertos pela mesma nota).
- Pacote: uma nota pelo valor total na venda, ligada ao primeiro recebível do pacote, da mesma forma.
- Sessão usada de um pacote não gera nota.

O vínculo nota ↔ atendimento/pacote deve permitir saber, a partir do atendimento ou do pacote, se a nota já saiu. Pagamentos no cartão que forem para o módulo de Cartões não têm recebível: a nota deles precisa de vínculo direto com o atendimento/pacote (o construtor define como).

## 11. Habilitação do módulo

- Nova `module_key` `clinic` nas restrições de `company_modules` e `company_user_module_permissions`.
- Menu "Clínica" com: Atendimentos, Pacientes, Pacotes, Serviços, Precificação. Lote/validade aparece dentro do Estoque.

## 12. Etapas sugeridas

1. Lote e validade no Estoque (beneficia a clínica mesmo antes do resto).
2. Módulo `clinic`: serviços com ficha técnica, pacientes, atendimento com baixa por lote e cobrança "pago agora" / "a receber" / cartão parcelado.
3. Pacotes.
4. Precificação.
5. Atalho de nota fiscal.
6. (Segunda etapa) Agenda.

O acesso da recepcionista entra junto da etapa 2.

## 13. O que fica para o construtor

Nomes de tabelas e colunas, telas e componentes, como estornar um atendimento, como tratar estoque insuficiente (desde que visível), integração com `card_sales`, fórmula exata da precificação, testes. Itens marcados como "recomendação" acima são escolhas minhas, não do dono.
