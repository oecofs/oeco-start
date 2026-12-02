-- =========================================================================
-- Oeco Start — Migration 042: Comandas Digitais & Itens Multiprofissionais
-- =========================================================================

-- 1. TABELA: Comandas de Atendimento (beauty_orders)
CREATE TABLE IF NOT EXISTS beauty_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  order_number SERIAL,
  customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
  customer_name TEXT NOT NULL,
  customer_phone TEXT,
  
  -- Status da Comanda
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed', 'canceled')),
  
  -- Totais Financeiros
  total_services NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  total_products NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  total_discount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  total_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  
  -- Forma de Pagamento e Vínculo Financeiro
  payment_method TEXT, -- 'pix', 'credit_card', 'debit_card', 'cash', etc.
  receivable_id UUID REFERENCES receivables(id) ON DELETE SET NULL,
  notes TEXT,
  
  -- Controle de Horário
  opened_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  closed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_beauty_orders_company_status ON beauty_orders(company_id, status);
CREATE INDEX IF NOT EXISTS idx_beauty_orders_customer ON beauty_orders(customer_id);

-- 2. TABELA: Itens da Comanda (beauty_order_items)
CREATE TABLE IF NOT EXISTS beauty_order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  order_id UUID NOT NULL REFERENCES beauty_orders(id) ON DELETE CASCADE,
  
  -- Tipo do Item: Procedimento de Serviço ou Produto de Revenda (Balcão)
  item_type TEXT NOT NULL CHECK (item_type IN ('service', 'product')),
  
  -- Vínculos Estratégicos
  service_id UUID REFERENCES beauty_services(id) ON DELETE SET NULL,
  material_id UUID REFERENCES inventory_items(id) ON DELETE SET NULL, -- Baixa de estoque
  professional_id UUID REFERENCES beauty_professionals(id) ON DELETE SET NULL, -- Profissional executor
  
  item_name TEXT NOT NULL,
  quantity NUMERIC(10,2) NOT NULL DEFAULT 1.00,
  unit_price NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  discount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  subtotal NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  
  -- Divisão de Comissões (Salão vs Profissional Parceiro)
  commission_pct NUMERIC(5,2) DEFAULT 0.00,
  salon_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  professional_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  
  -- Status de Acerto do Repasse (Lei 13.352)
  settlement_status TEXT NOT NULL DEFAULT 'pending' CHECK (settlement_status IN ('pending', 'settled', 'canceled')),
  settlement_id UUID,
  
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_beauty_order_items_order ON beauty_order_items(order_id);
CREATE INDEX IF NOT EXISTS idx_beauty_order_items_prof ON beauty_order_items(professional_id);
CREATE INDEX IF NOT EXISTS idx_beauty_order_items_material ON beauty_order_items(material_id);
CREATE INDEX IF NOT EXISTS idx_beauty_order_items_settlement ON beauty_order_items(settlement_status);

-- 3. VÍNCULO EM beauty_appointments (Se gerado a partir de um agendamento da agenda)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns 
    WHERE table_name = 'beauty_appointments' AND column_name = 'order_id'
  ) THEN
    ALTER TABLE beauty_appointments ADD COLUMN order_id UUID REFERENCES beauty_orders(id) ON DELETE SET NULL;
  END IF;
END $$;

-- 4. ROW LEVEL SECURITY (RLS)
ALTER TABLE beauty_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE beauty_order_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "beauty_orders_access_policy" ON beauty_orders;
CREATE POLICY "beauty_orders_access_policy" ON beauty_orders
  FOR ALL USING (has_company_access(auth.uid(), company_id));

DROP POLICY IF EXISTS "beauty_order_items_access_policy" ON beauty_order_items;
CREATE POLICY "beauty_order_items_access_policy" ON beauty_order_items
  FOR ALL USING (has_company_access(auth.uid(), company_id));

