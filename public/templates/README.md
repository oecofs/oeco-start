# Modelos e Templates Financeiros | Oeco Start

Esta pasta armazena os modelos oficiais de planilhas e relatórios executivos para gestão de projetos, obras e terceirização financeira (BPO).

---

## 📁 Estrutura de Arquivos

* **`Modelo - Relatorio Financeiro de Obras.xlsx`**
  Template mestre em branco, padronizado para relatórios executivos de diretoria (*C-Level*), com layout limpo e gráficos originais.
* **`exemplos/Analise Obra VIVO - SP - Executiva.xlsx`**
  Caso de referência real preenchido e conciliado (Obra Telefônica Brasil / VIVO), com 172 lançamentos reais, cards de KPI, gráficos nativos preservados e DRE sintética completa (Saldo positivo de +R$ 63,4k / +7,13%).

---

## 🏗️ Estrutura das Abas do Modelo

1. **`Dashboard Executivo`**:
   - Linhas de grade ocultas (*clean software look*).
   - 5 Cards de KPI destacados (Receita Contratada, Custo Executado, Resultado Líquido, Custos Diretos e Indiretos).
   - DRE Sintética clássica de 36 linhas com fórmulas dinâmicas nativas (`SUM`, `SUMIFS`, `SUBTOTAL`).
   - 4 Gráficos Nativos originais em alta resolução:
     - Distribuição Macro dos Custos (Gráfico de Rosca).
     - Ranking de Subcategorias (Pareto / Barras Horizontais).
     - Top Fornecedores Homologados (Colunas / Barras).
     - Comparativo Receita vs. Custos.
2. **`Despesas Detalhadas`**:
   - Base de dados analítica com as 172 despesas operacionais da obra.
   - Cabeçalho padronizado em Azul Marinho Corporativo (`#1B365D`) com texto branco e linha congelada.
   - Filtros automáticos (*AutoFilter*) ativos.
   - Linha de subtotal dinâmico com `=SUBTOTAL(9, B2:B173)`.
3. **`Parâmetros Tributários`**:
   - Detalhamento de alíquotas de impostos (ISS, IRPJ, CSLL, PIS, COFINS) e taxa administrativa realizada.
4. **`Categorias`**:
   - Plano de contas oficial de receitas e despesas.
5. **`Dados_Graficos`**:
   - Aba de apoio técnica oculta (`worksheet.hide()`) que alimenta dinamicamente os gráficos do Dashboard.

---

## 🌐 Acesso via Web no Oeco Start

Por estar localizado em `public/templates/`, o arquivo pode ser referenciado diretamente no frontend do Next.js para download:
* **URL de Download direto:** `/templates/Modelo%20-%20Relatorio%20Financeiro%20de%20Obras.xlsx`
