-- =========================================================================
-- Oeco Start — Migration 039: Módulo de Materiais e Estoque (Inventory)
-- =========================================================================

-- 1. ATUALIZAÇÃO DA MATRIZ DE MÓDULOS (Adiciona 'inventory')
ALTER TABLE company_modules DROP CONSTRAINT IF EXISTS valid_module_key;
ALTER TABLE company_user_module_permissions DROP CONSTRAINT IF EXISTS valid_user_module_key;

ALTER TABLE company_modules ADD CONSTRAINT valid_module_key CHECK (module_key IN (
  'transactions', 
  'payables', 
  'receivables', 
  'invoices',
  'cards', 
  'inventory',
  'obras', 
  'legal_cases', 
  'reports', 
  'kpis'
));

ALTER TABLE company_user_module_permissions ADD CONSTRAINT valid_user_module_key CHECK (module_key IN (
  'transactions', 
  'payables', 
  'receivables', 
  'invoices',
  'cards', 
  'inventory',
  'obras', 
  'legal_cases', 
  'reports', 
  'kpis'
));

-- 2. TABELA: Categorias de Materiais / Estoque
CREATE TABLE IF NOT EXISTS inventory_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  CONSTRAINT unique_inventory_category_per_company UNIQUE (company_id, name)
);

CREATE INDEX IF NOT EXISTS idx_inventory_categories_company ON inventory_categories(company_id);

-- 3. TABELA: Itens / Produtos do Estoque
CREATE TABLE IF NOT EXISTS inventory_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  category_id UUID REFERENCES inventory_categories(id) ON DELETE SET NULL,
  preferred_supplier_id UUID REFERENCES suppliers(id) ON DELETE SET NULL,
  sku TEXT,
  barcode TEXT,
  name TEXT NOT NULL,
  brand TEXT, -- Marca / Fabricante (ex: Wella, Truss, L'Oréal, 3M)
  description TEXT,
  purpose TEXT NOT NULL DEFAULT 'hybrid' CHECK (purpose IN ('internal_consumption', 'resale', 'hybrid')),
  unit TEXT NOT NULL DEFAULT 'un', -- un, cx, pct, kg, g, l, ml, m, cm
  
  -- Granularidade e Conteúdo Líquido por Frasco/Embalagem
  net_content NUMERIC(10,2), -- Conteúdo líquido (ex: 500 para frasco de 500ml, 60 para tubo de 60g)
  net_unit TEXT,             -- Unidade do conteúdo líquido (ml, g, etc.)
  conversion_factor NUMERIC(10,2) DEFAULT 1.00, -- Fator de conversão compra -> estoque (ex: cx c/ 12)
  
  -- Controle de Lote e Validade (Anvisa / Cosméticos / Químicos)
  batch_number TEXT,
  expiration_date DATE,
  
  -- Dados Fiscais para Venda no Balcão
  ncm TEXT, -- Nomenclatura Comum do Mercosul (8 dígitos)
  
  -- Ponto de Pedido e Saldo com Precisão Decimal (3 casas: gramas 0,035 ou ml 0,050)
  min_stock NUMERIC(12,3) NOT NULL DEFAULT 0.000, -- Ponto de pedido / estoque mínimo
  max_stock NUMERIC(12,3),
  current_stock NUMERIC(12,3) NOT NULL DEFAULT 0.000,
  
  -- Custos e Precificação
  last_purchase_cost NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  average_cost NUMERIC(12,2) NOT NULL DEFAULT 0.00, -- Custo Médio Ponderado (CMP)
  sale_price NUMERIC(12,2) NOT NULL DEFAULT 0.00,   -- Preço de venda no balcão
  markup_pct NUMERIC(6,2) DEFAULT 0.00,
  
  location TEXT, -- Prateleira, depósito, gaveta, armário
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_inventory_items_company ON inventory_items(company_id);
CREATE INDEX IF NOT EXISTS idx_inventory_items_category ON inventory_items(category_id);
CREATE INDEX IF NOT EXISTS idx_inventory_items_brand ON inventory_items(company_id, brand);
CREATE INDEX IF NOT EXISTS idx_inventory_items_preferred_supplier ON inventory_items(preferred_supplier_id);
CREATE INDEX IF NOT EXISTS idx_inventory_items_sku ON inventory_items(company_id, sku);
CREATE INDEX IF NOT EXISTS idx_inventory_items_barcode ON inventory_items(company_id, barcode);
CREATE INDEX IF NOT EXISTS idx_inventory_items_purpose ON inventory_items(purpose);

-- 4. TABELA: Movimentações de Estoque (Ledger / Kardex)
CREATE TABLE IF NOT EXISTS inventory_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  item_id UUID NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN (
    'in_purchase',      -- Entrada por compra
    'in_adjustment',    -- Entrada por ajuste de inventário
    'in_return',        -- Entrada por devolução
    'out_consumption',   -- Saída por consumo interno / uso
    'out_sale',         -- Saída por venda balcão
    'out_loss',         -- Saída por avaria / quebra / vencimento
    'out_adjustment'    -- Saída por ajuste de inventário
  )),
  quantity NUMERIC(12,3) NOT NULL, -- Suporta frações decimais (ex: 0,035 kg ou 0,060 l)
  unit_cost NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  total_cost NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  stock_before NUMERIC(12,3) NOT NULL DEFAULT 0.000,
  stock_after NUMERIC(12,3) NOT NULL DEFAULT 0.000,
  
  -- Vínculos com o Núcleo Financeiro (Extrato e Contas a Pagar)
  transaction_id UUID REFERENCES transactions(id) ON DELETE SET NULL, -- Transação do extrato bancário
  payable_id UUID REFERENCES payables(id) ON DELETE SET NULL,         -- Conta a pagar correspondente
  supplier_id UUID REFERENCES suppliers(id) ON DELETE SET NULL,
  cost_center TEXT,
  document_ref TEXT, -- Número de NF-e, pedido, comanda ou requisição
  
  -- Motivo de Perda / Desperdício
  loss_reason TEXT CHECK (loss_reason IS NULL OR loss_reason IN ('expired', 'breakage', 'waste', 'theft', 'other')),
  
  -- Variação de Atendimento (P/M/G para salões e procedimentos)
  service_variation TEXT CHECK (service_variation IS NULL OR service_variation IN ('small', 'medium', 'large', 'custom')),
  
  notes TEXT,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_inventory_transactions_company ON inventory_transactions(company_id);
CREATE INDEX IF NOT EXISTS idx_inventory_transactions_item ON inventory_transactions(item_id);
CREATE INDEX IF NOT EXISTS idx_inventory_transactions_type ON inventory_transactions(type);
CREATE INDEX IF NOT EXISTS idx_inventory_transactions_transaction_id ON inventory_transactions(transaction_id);
CREATE INDEX IF NOT EXISTS idx_inventory_transactions_payable_id ON inventory_transactions(payable_id);
CREATE INDEX IF NOT EXISTS idx_inventory_transactions_created_at ON inventory_transactions(created_at DESC);

-- 5. ROW LEVEL SECURITY (RLS)
ALTER TABLE inventory_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_transactions ENABLE ROW LEVEL SECURITY;

-- Políticas de Acesso
DROP POLICY IF EXISTS "inventory_categories_access_policy" ON inventory_categories;
CREATE POLICY "inventory_categories_access_policy" ON inventory_categories
  FOR ALL USING (has_company_access(auth.uid(), company_id));

DROP POLICY IF EXISTS "inventory_items_access_policy" ON inventory_items;
CREATE POLICY "inventory_items_access_policy" ON inventory_items
  FOR ALL USING (has_company_access(auth.uid(), company_id));

DROP POLICY IF EXISTS "inventory_transactions_access_policy" ON inventory_transactions;
CREATE POLICY "inventory_transactions_access_policy" ON inventory_transactions
  FOR ALL USING (has_company_access(auth.uid(), company_id));
