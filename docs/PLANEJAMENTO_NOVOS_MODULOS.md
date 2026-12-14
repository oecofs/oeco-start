# 🚀 Planejamento Estratégico & Arquitetura de Novos Módulos — Oeco Start

Este documento consolida o estudo completo de viabilidade, modelagem de dados, regras de negócio e o roadmap de implementação dos novos módulos para a plataforma **Oeco Start**:

1. **Gestão de Materiais e Estoque (`inventory`)** — Duplo propósito: insumos de consumo interno vs. mercadorias para revenda balcão, CMP (Custo Médio Ponderado), granularidade métrica (kg, g, l, ml), marcas, lotes/validade e ponto de pedido.
2. **Gestão de Salão de Beleza, Estética & Clínicas (`beauty`)** — Agendamento Online Nativo, FullCalendar React, Stored Procedures atômicas, Sugestão Inteligente (One-Click Booking), Bloqueios de Grade, Governança por Profissional, Comandas Multiprofissionais, Comissões (Lei do Salão Parceiro nº 13.352/2016) e Centro de Campanhas de Retenção (CRM Seguro).
3. **Gestão de Ativos e Patrimônio (`assets`)** — Tombamento, etiquetas com QR Code, depreciação linear acumulada e ordens de manutenção preventiva/corretiva.

---

## 🗺️ Visão Panorâmica & Interconexão no Ecossistema

O grande diferencial do Oeco Start é a **sinergia nativa** entre seus módulos financeiros, operacionais e de vendas:

```mermaid
graph TD
    subgraph "Captação & Agendamento (Vendas)"
        PUB["📱 Agendamento Online Público<br/>(Link WhatsApp / Instagram)"]
        CRM["🎯 Campanhas & Retenção<br/>(Reengajamento WhatsApp / CRM)"]
    end

    subgraph "Módulos Operacionais Especializados"
        BEAUTY["✂️ Salão & Clínicas<br/>(Agenda FullCalendar / Comandas / Comissões)"]
        INV["📦 Materiais & Estoque<br/>(Insumos / Consumo / Revenda Balcão)"]
        ASSETS["🏢 Ativos & Patrimônio<br/>(Equipamentos / Manutenções / QR Code)"]
    end

    subgraph "Núcleo Financeiro & Fiscal Oeco Start"
        REC["💰 Contas a Receber<br/>(receivables)"]
        PAY["💸 Contas a Pagar<br/>(payables)"]
        CARDS["💳 Cartões & MDR<br/>(cards)"]
        NFSE["🧾 NFS-e & Fiscal<br/>(invoices)"]
        EXTR["📋 Conciliação & Bancos<br/>(transactions / bank_accounts)"]
        REP["📑 Relatórios & DRE<br/>(reports / kpis)"]
    end

    %% Fluxo de Agendamento
    PUB -->|"RPC Atômica + Cria Recebível Futuro"| BEAUTY
    PUB -->|"Lançamento Direto"| REC
    CRM -->|"Resgate de Clientes Inativos"| PUB

    %% Operação do Salão
    BEAUTY -->|"Venda de Produtos & Baixa de Insumos"| INV
    BEAUTY -->|"Fechamento de Comanda"| REC
    BEAUTY -->|"Recebimento em Maquininha"| CARDS
    BEAUTY -->|"Repasse de Comissão Parceiro (Lei 13.352)"| PAY
    BEAUTY -->|"NFS-e Cota-Salão"| NFSE

    %% Estoque e Ativos
    INV -->|"Compra de Insumos e Produtos"| PAY
    INV -->|"Peças de Reposição em Máquinas"| ASSETS
    ASSETS -->|"Ordens de Manutenção & Reparos"| PAY
    ASSETS -->|"Depreciação Contábil Mensal"| REP

    %% Financeiro Global
    REC --> EXTR
    PAY --> EXTR
    CARDS --> EXTR
    EXTR --> REP
```

---

# 1. ✂️ Módulo: Gestão de Salão de Beleza, Estética & Clínicas (`beauty`)

### 1.1. Contexto & Dores do Nicho
Os negócios de beleza, estética e saúde (salões, barbearias, clínicas de estética, spas, consultórios) possuem particularidades operacionais e fiscais críticas:
* **Gargalo no Agendamento:** Clientes perdem tempo trocando mensagens manuais no WhatsApp para saber horários livres.
* **Risco de Agendamento Duplo (*Double-Booking*):** Duas pessoas marcarem o mesmo horário simultaneamente.
* **Governança de Equipe:** Profissionais parceiros (cabeleireiros, manicures, esteticistas, médicos) precisam gerenciar seus horários e ver seus próprios clientes, mas **não podem** ter acesso ao faturamento total da empresa nem aos ganhos dos colegas.
* **Lei do Salão Parceiro (Lei Federal nº 13.352/2016):** O salão **não pode** pagar imposto sobre 100% da receita! Deve tributar apenas a **cota-parte do salão** (ex: 50% ou 60%). A cota do parceiro é mero repasse/intermediação.
* **Retenção & Clientes Sumidos:** A maioria dos estabelecimentos não sabe quais clientes pararam de frequentar há mais de 30 ou 60 dias.

---

### 1.2. Recursos Principais

#### A. Motor de Agendamento Online Nativo & Inteligência de Agenda
1. **Grade de Expediente & Horários de Trabalho:**
   * Configuração semanal por profissional: dias trabalhados, horário de entrada/saída e intervalo de almoço/descanso.
   * Duração personalizada por serviço (`duration_minutes`) com tempo de higienização/buffer entre atendimentos.
2. **Cálculo de Disponibilidade no Banco (RPC Supabase `get_available_appointment_slots`):**
   * Processamento em PL/pgSQL: cruza o expediente semanal, subtrai os bloqueios e os agendamentos ativos, e retorna exclusivamente os slots livres em formato JSON. Zero cálculo no front-end, zero vazamento de dados de outros clientes e imune a erros de fuso horário.
3. **Transação Atômica de Agendamento (RPC Supabase `confirm_appointment_atomic`):**
   * Trava com advisory lock no PostgreSQL: confere se o horário ainda está livre, cadastra o cliente em `customers`, cria o agendamento em `beauty_appointments` e simultaneamente insere o lançamento financeiro em `receivables` (`status: 'pending'`).
4. **Sugestão Inteligente (One-Click Booking):**
   * Na página de agendamento, ao digitar o WhatsApp, o sistema reconhece o cliente recorrente, identifica o último procedimento realizado e projeta o próximo horário habitual com botão de confirmação em 1 clique.

#### B. Governança & Níveis de Acesso da Equipe
1. **Visão do Dono / Gerente (`admin` / `master`):**
   * Visão multi-profissional (colunas lado a lado no FullCalendar).
   * Controle total: preços, comissões de todos, agendamentos cruzados e financeiro global.
2. **Visão do Profissional Parceiro (`operator` / `partner`):**
   * O FullCalendar abre **automaticamente travado** na cadeira dele.
   * Pode criar **Bloqueios de Horário / Folgas** (`beauty_schedule_blocks`) para compromissos pessoais ou consultas.
   * Pode alterar status de atendimento (`in_progress`, `completed`).
   * Acompanha seu próprio extrato de comissões/produção. Acesso **zero** ao faturamento geral da empresa.

#### C. Gestão de Comandas & Baixa Automática de Estoque
1. **Comandas Digitais Multiprofissionais (`beauty_orders`):**
   * Adição de serviços executados por múltiplos profissionais e produtos de revenda balcão.
   * Baixa imediata dos produtos no estoque (`inventory_transactions`).
2. **Acerto de Comissões & Repasse (Lei 13.352):**
   * Cálculo líquido deduzindo taxas de maquininha (`cards`) e produtos químicos utilizados.
   * Geração automática de lançamento no **Contas a Pagar (`payables`)** com a chave Pix do profissional parceiro.

#### D. Centro de Campanhas & Retenção de Clientes (CRM Seguro)
1. **Segmentação Inteligente com 1 Clique:**
   * 🧊 **Clientes Inativos:** Clientes que não agendam há mais de 30 ou 60 dias.
   * 🏆 **Clientes VIPs:** Top faturamento dos últimos 90 dias.
   * ✂️ **Por Especialidade:** Clientes de mechas, barba, estética corporal, etc.
   * 🎂 **Aniversariantes do Mês.**
2. **Reengajamento Rápido via WhatsApp (Risco ZERO de Ban):**
   * Botão nativo `wa.me` para contato 1-a-1 humano com mensagem personalizada pré-formatada.
3. **Exportação Segmentada (Excel / CSV):**
   * Planilha formatada para disparo em lote através de plataformas oficiais (Meta Cloud API, RD Station, ManyChat, Z-envios).

---

### 1.3. Modelagem de Dados no Supabase (PostgreSQL)

```sql
-- 1. Profissionais Parceiros & Horários de Expediente
CREATE TABLE beauty_professionals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL, -- Vínculo para login individual no app
  name TEXT NOT NULL,
  cpf_cnpj TEXT,
  phone TEXT,
  pix_key TEXT,
  default_commission_pct NUMERIC(5,2) NOT NULL DEFAULT 50.00,
  deduct_card_fee BOOLEAN NOT NULL DEFAULT true,
  deduct_product_cost BOOLEAN NOT NULL DEFAULT false,
  
  -- Grade de Expediente Semanal (JSONB: { mon: { start: "09:00", end: "18:00", active: true }, ... })
  working_hours JSONB NOT NULL DEFAULT '{"mon":{"active":true,"start":"09:00","end":"18:00"},"tue":{"active":true,"start":"09:00","end":"18:00"},"wed":{"active":true,"start":"09:00","end":"18:00"},"thu":{"active":true,"start":"09:00","end":"18:00"},"fri":{"active":true,"start":"09:00","end":"18:00"},"sat":{"active":true,"start":"09:00","end":"17:00"},"sun":{"active":false}}'::jsonb,
  
  -- Pausa de Almoço / Descanso (JSONB: { start: "12:00", end: "13:00" })
  break_times JSONB NOT NULL DEFAULT '{"start":"12:00","end":"13:00"}'::jsonb,
  
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- 2. Bloqueios e Exceções de Agenda (Folgas, Consultas, Ausências)
CREATE TABLE beauty_schedule_blocks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  professional_id UUID NOT NULL REFERENCES beauty_professionals(id) ON DELETE CASCADE,
  title TEXT NOT NULL, -- ex: "Consulta Médica", "Folga", "Almoço Estendido"
  start_time TIMESTAMPTZ NOT NULL,
  end_time TIMESTAMPTZ NOT NULL,
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- 3. Catálogo de Procedimentos & Serviços
CREATE TABLE beauty_services (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  category TEXT, -- Cabelo, Barba, Unha, Estética, Sobrancelha, etc.
  price NUMERIC(12,2) NOT NULL,
  default_commission_pct NUMERIC(5,2),
  duration_minutes INTEGER NOT NULL DEFAULT 30, -- Duração para a grade do FullCalendar
  buffer_minutes INTEGER NOT NULL DEFAULT 0,    -- Tempo de higienização/preparo
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- 4. Agendamentos Online & Balcão
CREATE TABLE beauty_appointments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
  professional_id UUID NOT NULL REFERENCES beauty_professionals(id) ON DELETE CASCADE,
  service_id UUID NOT NULL REFERENCES beauty_services(id) ON DELETE RESTRICT,
  
  start_time TIMESTAMPTZ NOT NULL,
  end_time TIMESTAMPTZ NOT NULL,
  
  status TEXT NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed', 'in_progress', 'completed', 'canceled', 'no_show')),
  source TEXT NOT NULL DEFAULT 'online' CHECK (source IN ('online', 'whatsapp', 'reception')),
  
  customer_name TEXT NOT NULL,
  customer_phone TEXT NOT NULL,
  notes TEXT,
  
  receivable_id UUID REFERENCES receivables(id) ON DELETE SET NULL, -- Lançamento financeiro automático
  order_id UUID, -- Vínculo opcional se convertido em comanda
  
  created_at TIMESTAMPTZ DEFAULT now()
);

-- 5. Comandas de Atendimento
CREATE TABLE beauty_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  order_number SERIAL,
  customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
  customer_name TEXT NOT NULL,
  customer_phone TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed', 'canceled')),
  total_services NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  total_products NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  total_discount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  total_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  payment_method TEXT,
  receivable_id UUID REFERENCES receivables(id) ON DELETE SET NULL,
  notes TEXT,
  opened_at TIMESTAMPTZ DEFAULT now(),
  closed_at TIMESTAMPTZ
);

-- 6. Itens da Comanda (Procedimentos e Produtos de Balcão)
CREATE TABLE beauty_order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES beauty_orders(id) ON DELETE CASCADE,
  item_type TEXT NOT NULL CHECK (item_type IN ('service', 'product')),
  service_id UUID REFERENCES beauty_services(id) ON DELETE SET NULL,
  material_id UUID REFERENCES inventory_items(id) ON DELETE SET NULL, -- Baixa no estoque
  professional_id UUID REFERENCES beauty_professionals(id) ON DELETE SET NULL,
  item_name TEXT NOT NULL,
  quantity NUMERIC(10,2) NOT NULL DEFAULT 1.00,
  unit_price NUMERIC(12,2) NOT NULL,
  discount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  subtotal NUMERIC(12,2) NOT NULL,
  commission_pct NUMERIC(5,2) DEFAULT 0.00,
  salon_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  professional_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  settlement_status TEXT NOT NULL DEFAULT 'pending' CHECK (settlement_status IN ('pending', 'settled', 'canceled')),
  created_at TIMESTAMPTZ DEFAULT now()
);

-- 7. Acerto Periódico de Repasse ao Parceiro (Lei 13.352)
CREATE TABLE beauty_settlements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  professional_id UUID NOT NULL REFERENCES beauty_professionals(id) ON DELETE CASCADE,
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  gross_service_amount NUMERIC(12,2) NOT NULL,
  total_commission_amount NUMERIC(12,2) NOT NULL,
  card_fee_deductions NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  product_cost_deductions NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  other_deductions NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  net_payable_amount NUMERIC(12,2) NOT NULL,
  payable_id UUID REFERENCES payables(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'paid')),
  created_at TIMESTAMPTZ DEFAULT now()
);
```

---

# 2. 📦 Módulo Geral: Gestão de Materiais & Estoque (`inventory`)

### 2.1. Contexto & Dores dos Negócios
Toda empresa lida com materiais sob duas óticas fundamentais que não podem ser misturadas no DRE:
1. **Insumos / Consumo Interno:** Materiais utilizados na prestação do serviço (shampoos de lavatório, colorações, luvas, EPIs na obra, papel).
2. **Mercadorias de Revenda (Balcão):** Produtos acabados adquiridos para comercialização direta aos clientes finais (pomadas, cremes, ferramentas).

### 2.2. Recursos Principais
1. **Granularidade e Unidades Métricas:**
   * Controle fracionado de precisão: `NUMERIC(12,3)` para peso (kg, g) e volume (l, ml).
   * Conteúdo líquido do frasco/tubo (ex: 500ml, 60g) e fator de conversão de compra (ex: caixa com 12 tubos).
2. **Gestão de Lotes, Validade e Fabricante (Anvisa / Normas):**
   * Número de Lote (`batch_number`) e Data de Validade (`expiration_date`).
   * Marca / Fabricante (`brand`) para busca rápida (ex: Wella, Truss, L'Oréal, 3M).
3. **Custo Médio Ponderado (CMP) & Kardex:**
   * Recálculo automático a cada entrada de mercadoria.
   * Extrato histórico de movimentações (compras, vendas balcão, baixas de consumo, avarias e vencimento).
4. **Vínculo Financeiro Nativo:**
   * Entradas vinculadas ao Contas a Pagar (`payable_id`) ou Conciliação Bancária (`transaction_id`).
   * Vendas na comanda integradas ao Contas a Receber (`receivables`).

---

# 3. 🏢 Módulo Geral: Gestão de Ativos & Patrimônio (`assets`)

### 3.1. Contexto & Dores dos Negócios
Empresas em crescimento compram computadores, móveis, ferramentas pesadas, lavatórios de salão, máquinas de café e equipamentos sem controle patrimonial:
* **Falta de inventário físico:** Bens somem e ninguém sabe com quem estão.
* **Falta de controle de manutenção:** Máquinas quebram por falta de revisão periódica preventiva, paralisando a operação.
* **Cegueira Contábil:** Falta de controle da depreciação contábil acumulada para balanço.

### 3.2. Recursos Principais
1. **Tombamento com Plaqueta QR Code:**
   * Código de patrimônio único (`PAT-0001`), descrição, valor de aquisição e fotos.
   * QR Code escaneável por celular que abre a ficha do bem e o botão de solicitação de manutenção.
2. **Cálculo de Depreciação Linear Automática:**
   * Valor residual e taxa de vida útil mensal.
3. **Ordens de Manutenção Preventiva & Corretiva:**
   * Agendamento de revisões periódicas com vínculo a fornecedores e geração de despesa no Contas a Pagar (`payables`).

---

# 📅 ROADMAP DE IMPLEMENTAÇÃO ATUALIZADO

O plano foi estruturado em **fases modulares, incrementais e sem retrabalho**:

```mermaid
timeline
    title Roadmap Oficial de Implementação Oeco Start
    Fase 1 : Módulo Materiais & Estoque (inventory)
           : Migration 039 (Execução no Supabase)
           : Interface Web (/inventory)
           : Kardex & Ponto de Pedido
    Fase 2 : Motor de Agendamento & Banco (beauty)
           : Migration 040 (Expediente / Bloqueios / Appointments)
           : RPC get_available_appointment_slots
           : RPC confirm_appointment_atomic
    Fase 3 : Interface de Agenda & Governança (/beauty/agenda)
           : FullCalendar React
           : Visão do Dono (Multi-Profissional)
           : Visão Restrita do Parceiro (Agenda Própria + Bloqueios)
    Fase 4 : Agendamento Online Público & WhatsApp
           : Página Pública (/agendar/[slug])
           : Reconhecimento por WhatsApp
           : Sugestão One-Click Booking
    Fase 5 : Comandas, Repasses (Lei 13.352) & Campanhas CRM
           : Comandas Integradas ao Estoque
           : Extrato de Repasse do Parceiro
           : Filtro de Clientes Sumidos (30/60 dias) & Reengajamento
    Fase 6 : Gestão de Ativos & Patrimônio (assets)
           : Tombamento & Etiquetas QR Code
           : Depreciação Contábil & Manutenções
```

---

### Detalhamento das Próximas Entregas:

| Fase | Foco | Entregáveis Principais | Status |
| :---: | :--- | :--- | :---: |
| **1.1** | **Banco Estoque** | Execução da `039_inventory_module.sql` no Supabase (Lotes, Marcas, Unidades Métricas, Kardex). | ⏳ **Pronto para rodar** |
| **1.2** | **Tela Estoque** | Construção da interface `/inventory` (Cadastro de itens, entradas de compra e kardex). | A seguir |
| **2.1** | **Banco Agendamento** | Migration `040_beauty_scheduling_module.sql` com tabelas de expediente, bloqueios e as 2 RPCs atômicas. | ✅ **Concluído** |
| **2.2** | **Tela da Agenda** | Criação do painel `/beauty/agenda` com FullCalendar React e regras de visualização do parceiro vs dono. | ✅ **Concluído** |
| **2.3** | **Agendamento Público** | Página web responsiva para cliente final agendar via link do WhatsApp / Instagram com One-Click Booking. | ✅ **Concluído** |
| **3.1** | **Comandas & Comissões** | Sistema de comandas integradas ao estoque e fechamento do extrato da Lei do Salão Parceiro. | ✅ **Concluído** |
| **3.2** | **CRM & Retenção** | Painel de clientes sumidos (30/60 dias), reengajamento 1-a-1 e exportação de listas segmentadas. | ✅ **Concluído** |
| **3.3** | **Profissional Parceiro** | Login restrito do profissional (só a própria agenda, comandas e extrato; sem faturamento), convite ligado ao cadastro e telefone do cliente oculto por padrão (migrations 056–064). | ✅ **Concluído** (testado com login real em 13/12/2026) |
| **4.0** | **Ativos & Patrimônio** | Tombamento, QR Code, depreciação linear e ordens de manutenção preventiva. | Futuro |

---

> 💡 **Nota Técnica de Segurança:** O arquivo `docs/PLANEJAMENTO_NOVOS_MODULOS.md` é mantido como documento estratégico local no workspace e serve de bússola para cada sprint de desenvolvimento.
